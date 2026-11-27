import NodeID3 from 'node-id3';
import { parseBuffer } from 'music-metadata';
import flac from 'flac-metadata';
import fs from 'fs';
import path from 'path';
import csv from 'csv-parser';
import { toCamelotKey } from './public/key-format.js';

const FLAC_MAGIC = 'fLaC';

/**
 * MP3 ID3 Tag Manager
 * Provides methods to read and update ID3 tags in MP3 files
 */
class MP3TagManager {
  static normalizeKeyTags(tags = {}) {
    const normalized = { ...tags };
    if (normalized.initialKey !== undefined) {
      normalized.initialKey = toCamelotKey(normalized.initialKey);
    }
    if (normalized.key !== undefined) {
      normalized.key = toCamelotKey(normalized.key);
    }
    return normalized;
  }

  static isFlacBuffer(fileBuffer) {
    if (!Buffer.isBuffer(fileBuffer) || fileBuffer.length < 4) {
      return false;
    }

    return fileBuffer.subarray(0, 4).toString('ascii') === FLAC_MAGIC;
  }

  static isFlacFile(filePath) {
    try {
      const buffer = fs.readFileSync(filePath);
      return this.isFlacBuffer(buffer);
    } catch (error) {
      return false;
    }
  }

  static normalizeStringArray(value) {
    if (Array.isArray(value)) {
      const cleaned = value
        .map((entry) => (typeof entry === 'string' ? entry.trim() : String(entry || '').trim()))
        .filter(Boolean);
      return cleaned.length > 0 ? cleaned.join(' / ') : '';
    }

    if (typeof value === 'string') {
      return value.trim();
    }

    if (value !== undefined && value !== null) {
      return String(value).trim();
    }

    return '';
  }

  static normalizeComment(value) {
    if (value === undefined || value === null) {
      return '';
    }

    if (typeof value === 'string') {
      return value.trim();
    }

    if (Array.isArray(value)) {
      return value.map((entry) => this.normalizeComment(entry)).filter(Boolean).join(' / ');
    }

    if (typeof value === 'object') {
      const text = value.text ?? value.actualText ?? value.value;
      return text === undefined || text === null ? '' : this.normalizeComment(text);
    }

    return String(value).trim();
  }

  static formatFlacTags(common = {}) {
    const formatted = {};

    const title = this.normalizeStringArray(common.title);
    if (title) formatted.title = title;

    const artist = this.normalizeStringArray(common.artists || common.artist);
    if (artist) formatted.artist = artist;

    const album = this.normalizeStringArray(common.album);
    if (album) formatted.album = album;

    const year = this.normalizeStringArray(common.year);
    if (year) formatted.year = year;

    const genre = this.normalizeStringArray(common.genre);
    if (genre) formatted.genre = genre;

    const bpm = common.bpm !== undefined && common.bpm !== null ? String(common.bpm).trim() : '';
    if (bpm) formatted.bpm = bpm;

    const key = toCamelotKey(this.normalizeStringArray(common.key));
    if (key) formatted.key = key;

    const trackNumber = common.track && (common.track.no !== undefined || common.track.of !== undefined)
      ? String(common.track.no ?? common.track.of ?? '').trim()
      : '';
    if (trackNumber) formatted.trackNumber = trackNumber;

    const composer = this.normalizeStringArray(common.composer);
    if (composer) formatted.composer = composer;

    const comment = this.normalizeComment(common.comment);
    if (comment) formatted.comment = comment;

    const albumArtist = this.normalizeStringArray(common.albumartist || common.albumArtist);
    if (albumArtist) {
      formatted.albumArtist = albumArtist;
      formatted.performerInfo = albumArtist;
    }

    const publisher = this.normalizeStringArray(common.publisher || common.label);
    if (publisher) {
      formatted.publisher = publisher;
      formatted.label = publisher;
    }

    return formatted;
  }

  static buildFlacCommentList(tags = {}) {
    const comments = [];

    const pushComment = (fieldName, value) => {
      if (value === undefined || value === null) {
        return;
      }

      const normalized = typeof value === 'string' ? value.trim() : String(value).trim();
      if (!normalized) {
        return;
      }

      comments.push(`${fieldName}=${normalized}`);
    };

    pushComment('TITLE', tags.title);
    pushComment('ARTIST', tags.artist || tags.performerInfo);
    pushComment('ALBUM', tags.album);
    pushComment('DATE', tags.year);
    pushComment('GENRE', tags.genre);
    pushComment('TRACKNUMBER', tags.trackNumber);
    pushComment('COMPOSER', tags.composer);
    pushComment('BPM', tags.bpm);
    const key = Object.prototype.hasOwnProperty.call(tags, 'initialKey') ? tags.initialKey : tags.key;
    pushComment('INITIALKEY', toCamelotKey(key));
    pushComment('ALBUMARTIST', tags.albumArtist || tags.performerInfo);
    pushComment('LABEL', tags.publisher || tags.label);

    if (tags.comment) {
      if (typeof tags.comment === 'object' && tags.comment.text) {
        pushComment('COMMENT', tags.comment.text);
      } else {
        pushComment('COMMENT', tags.comment);
      }
    }

    return comments;
  }

  static async updateFlacTagsInBuffer(fileBuffer, tags = {}) {
    const comments = this.buildFlacCommentList(tags);
    const vendor = 'mp3helper';
    const processor = new flac.Processor();
    let vorbisBlock = null;
    const chunks = [];
    const { Readable } = await import('node:stream');

    return new Promise((resolve, reject) => {
      processor.on('preprocess', (mdb) => {
        if (mdb.type === flac.Processor.MDB_TYPE_VORBIS_COMMENT) {
          mdb.remove();
        }

        if (mdb.isLast) {
          mdb.isLast = false;
          vorbisBlock = flac.data.MetaDataBlockVorbisComment.create(true, vendor, comments);
        }
      });

      processor.on('postprocess', function handlePostprocess(mdb) {
        if (vorbisBlock) {
          this.push(vorbisBlock.publish());
          vorbisBlock = null;
        }
      });

      processor.on('data', (chunk) => {
        chunks.push(Buffer.from(chunk));
      });

      processor.on('error', (error) => {
        reject(new Error(`Failed to update FLAC tags: ${error.message}`));
      });

      processor.on('end', () => {
        if (comments.length === 0) {
          resolve(Buffer.concat(chunks));
          return;
        }

        resolve(Buffer.concat(chunks));
      });

      const stream = Readable.from([fileBuffer]);
      stream.pipe(processor);
    });
  }

  /**
   * Read ID3 tags from an MP3 buffer
   * @param {Buffer} fileBuffer - MP3 file buffer
   * @returns {Promise<object>} Object containing all ID3 tags
   */
  static async readTagsFromBuffer(fileBuffer) {
    if (this.isFlacBuffer(fileBuffer)) {
      const metadata = await parseBuffer(fileBuffer);
      return this.formatFlacTags(metadata.common || {});
    }

    return new Promise((resolve, reject) => {
      try {
        const tags = NodeID3.read(fileBuffer);
        resolve(tags || {});
      } catch (error) {
        reject(new Error(`Failed to read tags from buffer: ${error.message}`));
      }
    });
  }

  /**
   * Update ID3 tags in an MP3 buffer
   * @param {Buffer} fileBuffer - MP3 file buffer
   * @param {object} tags - Object containing tags to update
   * @returns {Promise<Buffer>} Updated MP3 buffer
   */
  static async updateTagsInBuffer(fileBuffer, tags) {
    const normalizedTags = this.normalizeKeyTags(tags);

    if (this.isFlacBuffer(fileBuffer)) {
      return this.updateFlacTagsInBuffer(fileBuffer, normalizedTags);
    }

    return new Promise((resolve, reject) => {
      try {
        const updatedBuffer = NodeID3.write(normalizedTags, fileBuffer);
        if (!updatedBuffer) {
          reject(new Error('Failed to write tags to buffer'));
          return;
        }

        resolve(updatedBuffer);
      } catch (error) {
        reject(new Error(`Failed to update tags in buffer: ${error.message}`));
      }
    });
  }

  /**
   * Read all ID3 tags from an MP3 file
   * @param {string} filePath - Path to the MP3 file
   * @returns {Promise<object>} Object containing all ID3 tags
   */
  static async readTags(filePath) {
    if (this.isFlacFile(filePath)) {
      const fileBuffer = fs.readFileSync(filePath);
      return this.readTagsFromBuffer(fileBuffer);
    }

    return new Promise((resolve, reject) => {
      if (!fs.existsSync(filePath)) {
        reject(new Error(`File not found: ${filePath}`));
        return;
      }

      try {
        const tags = NodeID3.read(filePath);
        resolve(tags);
      } catch (error) {
        reject(new Error(`Failed to read tags: ${error.message}`));
      }
    });
  }

  /**
   * Update ID3 tags in an MP3 file
   * @param {string} filePath - Path to the MP3 file
   * @param {object} tags - Object containing tags to update
   * @returns {Promise<boolean>} True if update was successful
   */
  static async updateTags(filePath, tags) {
    if (this.isFlacFile(filePath)) {
      const fileBuffer = fs.readFileSync(filePath);
      const updatedBuffer = await this.updateTagsInBuffer(fileBuffer, tags);
      fs.writeFileSync(filePath, updatedBuffer);
      return true;
    }

    return new Promise((resolve, reject) => {
      if (!fs.existsSync(filePath)) {
        reject(new Error(`File not found: ${filePath}`));
        return;
      }

      try {
        const success = NodeID3.write(this.normalizeKeyTags(tags), filePath);
        if (success) {
          resolve(true);
        } else {
          reject(new Error('Failed to write tags'));
        }
      } catch (error) {
        reject(new Error(`Failed to update tags: ${error.message}`));
      }
    });
  }

  /**
   * Remove ID3 tags from an MP3 file
   * @param {string} filePath - Path to the MP3 file
   * @returns {Promise<boolean>} True if removal was successful
   */
  static async removeTags(filePath) {
    return new Promise((resolve, reject) => {
      if (!fs.existsSync(filePath)) {
        reject(new Error(`File not found: ${filePath}`));
        return;
      }

      try {
        const success = NodeID3.remove(filePath);
        if (success) {
          resolve(true);
        } else {
          reject(new Error('Failed to remove tags'));
        }
      } catch (error) {
        reject(new Error(`Failed to remove tags: ${error.message}`));
      }
    });
  }

  /**
   * Format tags for display
   * @param {object} tags - ID3 tags object
   * @returns {object} Formatted tags
   */
  static formatTags(tags) {
    if (!tags || tags.title === undefined && tags.artist === undefined && tags.album === undefined && Object.keys(tags).length === 0) {
      return {};
    }

    if (Array.isArray(tags.genre) || tags.common || tags.track || tags.bpm !== undefined || tags.albumartist !== undefined || tags.artist !== undefined && Array.isArray(tags.artist)) {
      if (tags.common) {
        return this.formatFlacTags(tags.common);
      }
    }

    const formatted = {};
    const commonTags = [
      'title',
      'artist',
      'album',
      'year',
      'genre',
      'trackNumber',
      'composer',
    ];

    commonTags.forEach((tag) => {
      if (tags[tag]) {
        formatted[tag] = tags[tag];
      }
    });

    const comment = this.normalizeComment(tags.comment);
    if (comment) formatted.comment = comment;

    if (tags.bpm !== undefined && tags.bpm !== null && String(tags.bpm).trim() !== '') {
      formatted.bpm = String(tags.bpm);
    } else if (tags.TBPM !== undefined && tags.TBPM !== null && String(tags.TBPM).trim() !== '') {
      formatted.bpm = String(tags.TBPM);
    }

    if (tags.initialKey !== undefined && tags.initialKey !== null && String(tags.initialKey).trim() !== '') {
      formatted.key = toCamelotKey(tags.initialKey);
    } else if (tags.key !== undefined && tags.key !== null && String(tags.key).trim() !== '') {
      formatted.key = toCamelotKey(tags.key);
    }

    if (tags.performerInfo) {
      formatted.performerInfo = tags.performerInfo;
    } else if (tags.albumArtist) {
      formatted.performerInfo = tags.albumArtist;
    }

    if (tags.albumArtist && !formatted.albumArtist) {
      formatted.albumArtist = tags.albumArtist;
    }

    if (tags.publisher) {
      formatted.publisher = tags.publisher;
      formatted.label = tags.publisher;
    }

    if (tags.albumArtist && !formatted.albumArtist) {
      formatted.albumArtist = tags.albumArtist;
      formatted.performerInfo = tags.albumArtist;
    }

    return formatted;
  }

  /**
   * Process multiple MP3 files
   * @param {string} dirPath - Directory containing MP3 files
   * @param {function} callback - Callback function for each file
   * @returns {Promise<array>} Array of results
   */
  static async processDirectory(dirPath, callback) {
    if (!fs.existsSync(dirPath)) {
      throw new Error(`Directory not found: ${dirPath}`);
    }

    const files = fs.readdirSync(dirPath);
    const mp3Files = files.filter((file) => file.endsWith('.mp3'));
    const results = [];

    for (const file of mp3Files) {
      const filePath = path.join(dirPath, file);
      try {
        const result = await callback(filePath);
        results.push({ file, status: 'success', result });
      } catch (error) {
        results.push({ file, status: 'error', error: error.message });
      }
    }

    return results;
  }

  /**
   * Import and update tags from a CSV file
   * @param {string} csvFilePath - Path to the CSV file
   * @param {string} musicDirPath - Directory containing MP3 files
   * @param {object} columnMapping - Optional mapping of CSV columns to ID3 tags
   * @returns {Promise<array>} Array of results
   */
  static async importFromCSV(csvFilePath, musicDirPath, columnMapping = null) {
    if (!fs.existsSync(csvFilePath)) {
      throw new Error(`CSV file not found: ${csvFilePath}`);
    }

    if (!fs.existsSync(musicDirPath)) {
      throw new Error(`Music directory not found: ${musicDirPath}`);
    }

    // Default column mappings
    const defaultMapping = {
      title: 'title',
      artist: 'artist',
      album: 'album',
      genre: 'genre',
      year: 'year',
      composer: 'composer',
      label: 'label',
      comment: 'comment',
    };

    const mapping = columnMapping || defaultMapping;

    return new Promise((resolve, reject) => {
      const results = [];
      const rows = [];

      // First pass: read all CSV data
      fs.createReadStream(csvFilePath)
        .pipe(csv())
        .on('data', (row) => {
          rows.push(row);
        })
        .on('end', async () => {
          // Second pass: process all rows
          for (const row of rows) {
            // Skip rows without filename
            if (!row.filename) {
              results.push({
                filename: 'Unknown',
                status: 'skipped',
                reason: 'No filename column',
              });
              continue;
            }

            const mp3Filename = row.filename.trim();
            const tags = {};

            // Build tags from CSV row using mapping
            Object.entries(mapping).forEach(([csvCol, tagName]) => {
              if (row[csvCol] && row[csvCol].toString().trim()) {
                tags[tagName] = row[csvCol].toString().trim();
              }
            });

            // Skip if no tags to update
            if (Object.keys(tags).length === 0) {
              results.push({
                filename: mp3Filename,
                status: 'skipped',
                reason: 'No tags to update',
              });
              continue;
            }

            // Find the MP3 file (case-insensitive)
            const files = fs.readdirSync(musicDirPath);
            const foundFile = files.find((f) => f.toLowerCase() === mp3Filename.toLowerCase());

            if (!foundFile) {
              results.push({
                filename: mp3Filename,
                status: 'error',
                error: 'File not found in directory',
              });
              continue;
            }

            const filePath = path.join(musicDirPath, foundFile);

            try {
              await this.updateTags(filePath, tags);
              results.push({
                filename: mp3Filename,
                status: 'success',
                tags,
              });
            } catch (error) {
              results.push({
                filename: mp3Filename,
                status: 'error',
                error: error.message,
              });
            }
          }

          resolve(results);
        })
        .on('error', reject);
    });
  }
}

export default MP3TagManager;
