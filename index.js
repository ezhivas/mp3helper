import NodeID3 from 'node-id3';
import fs from 'fs';
import path from 'path';
import csv from 'csv-parser';

/**
 * MP3 ID3 Tag Manager
 * Provides methods to read and update ID3 tags in MP3 files
 */
class MP3TagManager {
  /**
   * Read all ID3 tags from an MP3 file
   * @param {string} filePath - Path to the MP3 file
   * @returns {Promise<object>} Object containing all ID3 tags
   */
  static async readTags(filePath) {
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
    return new Promise((resolve, reject) => {
      if (!fs.existsSync(filePath)) {
        reject(new Error(`File not found: ${filePath}`));
        return;
      }

      try {
        const success = NodeID3.write(tags, filePath);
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
    const formatted = {};
    const commonTags = [
      'title',
      'artist',
      'album',
      'albumArtist',
      'year',
      'genre',
      'trackNumber',
      'comment',
      'composer',
    ];

    commonTags.forEach((tag) => {
      if (tags[tag]) {
        formatted[tag] = tags[tag];
      }
    });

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
