import 'dotenv/config';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { execFile } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { promisify } from 'node:util';
import { parseBuffer } from 'music-metadata';
import MP3TagManager from './index.js';
import { toCamelotKey } from './public/key-format.js';

const PORT = process.env.PORT || 3000;
const ROOT_DIR = process.cwd();
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const execFileAsync = promisify(execFile);
let activeLibraryRoot = '';

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function sendFile(res, filePath, contentType) {
  fs.readFile(filePath, (error, data) => {
    if (error) {
      sendJson(res, 500, { error: 'Failed to load static file' });
      return;
    }

    res.writeHead(200, { 'Content-Type': contentType });
    res.end(data);
  });
}

function parseJsonBody(req, maxSizeBytes = 80 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bodySizeBytes = 0;
    let settled = false;

    req.on('data', (chunk) => {
      bodySizeBytes += chunk.length;
      if (bodySizeBytes > maxSizeBytes) {
        settled = true;
        reject(new Error('Payload too large'));
        return;
      }

      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;

      try {
        const body = Buffer.concat(chunks).toString('utf8');
        const parsed = JSON.parse(body || '{}');
        settled = true;
        resolve(parsed);
      } catch (error) {
        settled = true;
        reject(new Error('Invalid JSON body'));
      }
    });

    req.on('error', () => {
      if (!settled) {
        settled = true;
        reject(new Error('Failed to read request body'));
      }
    });
  });
}

function readBinaryBody(req, maxSizeBytes = 32 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > maxSizeBytes) {
        settled = true;
        reject(new Error('Audio sample payload is too large for quality analysis.'));
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });

    req.on('error', (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });
  });
}

function runQualityWorker(samples, sampleRate, fileInfo) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./quality-analysis-worker.js', import.meta.url), {
      workerData: { samplesBuffer: samples.buffer, sampleRate, fileInfo },
      transferList: [samples.buffer],
    });

    worker.once('message', (message) => {
      if (message.error) reject(new Error(message.error));
      else resolve(message.report);
    });
    worker.once('error', reject);
    worker.once('exit', (code) => {
      if (code !== 0) reject(new Error(`Quality analysis worker exited with code ${code}.`));
    });
  });
}

function normalizeEditableTags(inputTags = {}) {
  const allowedFields = [
    'title',
    'artist',
    'album',
    'performerInfo',
    'publisher',
    'label',
    'year',
    'bpm',
    'key',
    'genre',
    'trackNumber',
    'composer',
    'comment',
  ];

  const tags = {};

  for (const field of allowedFields) {
    if (!(field in inputTags)) {
      continue;
    }

    const value = inputTags[field];

    if (typeof value !== 'string') {
      continue;
    }

    const normalized = value.trim();

    if (field === 'comment') {
      tags.comment = {
        language: 'eng',
        text: normalized,
      };
      continue;
    }

    if (field === 'performerInfo') {
      tags.performerInfo = normalized;
      tags.albumArtist = normalized;
      continue;
    }

    if (field === 'label') {
      tags.publisher = normalized;
      continue;
    }

    if (field === 'publisher') {
      tags.publisher = normalized;
      continue;
    }

    if (field === 'bpm') {
      const bpmMatch = normalized.match(/^(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:bpm)?$/i);
      if (bpmMatch) {
        tags.bpm = bpmMatch[1].replace(',', '.');
      }
      continue;
    }

    if (field === 'key') {
      tags.initialKey = toCamelotKey(normalized);
      continue;
    }

    if (field === 'genre' && normalized.includes(' / ')) {
      tags.genre = normalized;
      continue;
    }

    tags[field] = normalized;
  }

  return tags;
}

function mergeTagsPreservingNonEditable(existingTags = {}, editableTags = {}) {
  const safeKeys = [
    'title',
    'artist',
    'album',
    'year',
    'bpm',
    'initialKey',
    'key',
    'genre',
    'trackNumber',
    'composer',
    'performerInfo',
    'albumArtist',
    'publisher',
    'comment',
  ];

  const merged = {};

  for (const key of safeKeys) {
    if (existingTags[key] !== undefined) {
      merged[key] = existingTags[key];
    }
  }

  for (const [key, value] of Object.entries(editableTags)) {
    merged[key] = value;
  }

  // Preserve cover art only when its payload is valid for node-id3.
  if (existingTags.image && editableTags.image === undefined) {
    const image = existingTags.image;
    const hasValidBuffer = image && Buffer.isBuffer(image.imageBuffer);
    const isStringImage = typeof image === 'string';

    if (hasValidBuffer || isStringImage) {
      merged.image = image;
    }
  }

  if (!Object.prototype.hasOwnProperty.call(editableTags, 'comment')) {
    delete merged.comment;
  }

  // Keep album artist aliases in sync so readers relying on either key see the same value.
  if (editableTags.albumArtist || editableTags.performerInfo) {
    const value = editableTags.albumArtist || editableTags.performerInfo;
    merged.albumArtist = value;
    merged.performerInfo = value;
  }

  return merged;
}

function toBase64(buffer) {
  return buffer.toString('base64');
}

function fromBase64(value) {
  return Buffer.from(value, 'base64');
}

const SUPPORTED_AUDIO_EXTENSIONS = new Set(['.mp3', '.flac']);

async function listAudioFiles(directory, relativeDirectory = '') {
  const entries = await fs.promises.readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const relativePath = path.posix.join(relativeDirectory, entry.name);
    const absolutePath = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      files.push(...await listAudioFiles(absolutePath, relativePath));
      continue;
    }

    if (!entry.isFile() || !SUPPORTED_AUDIO_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;
    const stats = await fs.promises.stat(absolutePath);
    files.push({ path: relativePath, name: entry.name, size: stats.size });
  }

  return files;
}

async function openLibraryDirectory(directoryPath) {
  if (!directoryPath || typeof directoryPath !== 'string') {
    throw new Error('Enter the full path to a music folder.');
  }

  const directory = await fs.promises.realpath(path.resolve(directoryPath.trim()));
  const stats = await fs.promises.stat(directory);
  if (!stats.isDirectory()) throw new Error('The path is not a folder.');

  activeLibraryRoot = directory;
  const files = await listAudioFiles(activeLibraryRoot);
  return { directory: activeLibraryRoot, files };
}

async function resolveLibraryFile(relativePath) {
  if (!activeLibraryRoot || typeof relativePath !== 'string' || !relativePath.trim()) {
    throw new Error('Open a local music folder and choose a file first.');
  }

  const normalizedRelativePath = relativePath.replace(/\\/g, '/');
  if (path.posix.isAbsolute(normalizedRelativePath) || normalizedRelativePath.split('/').includes('..')) {
    throw new Error('Invalid library file path.');
  }

  const root = await fs.promises.realpath(activeLibraryRoot);
  const candidate = path.resolve(root, ...normalizedRelativePath.split('/'));
  const resolvedFile = await fs.promises.realpath(candidate);
  const relativeToRoot = path.relative(root, resolvedFile);

  if (!relativeToRoot || relativeToRoot.startsWith(`..${path.sep}`) || relativeToRoot === '..' || path.isAbsolute(relativeToRoot)) {
    throw new Error('The requested file is outside the selected folder.');
  }

  const stats = await fs.promises.stat(resolvedFile);
  if (!stats.isFile() || !SUPPORTED_AUDIO_EXTENSIONS.has(path.extname(resolvedFile).toLowerCase())) {
    throw new Error('Choose an MP3 or FLAC audio file.');
  }

  return resolvedFile;
}

function buildTaggedFileName(fileName, tags, previousTags = {}) {
  const extension = path.extname(fileName);
  let baseName = fileName.slice(0, -extension.length);
  const existingKeySuffix = /_(?:1[0-2]|[1-9])[AB]\??(?:_\d{1,3}(?:\.\d+)?)?$/i;
  const oldSuffix = baseName.match(existingKeySuffix);

  if (oldSuffix) {
    baseName = baseName.slice(0, -oldSuffix[0].length);
  } else {
    const oldBpm = String(previousTags.bpm ?? '').trim();
    if (oldBpm && baseName.endsWith(`_${oldBpm}`)) {
      baseName = baseName.slice(0, -(oldBpm.length + 1));
    }
  }

  const keyValue = toCamelotKey(tags.key ?? tags.initialKey ?? '');
  const key = /^(?:1[0-2]|[1-9])[AB]\??$/i.test(keyValue) ? keyValue.toUpperCase() : '';
  const bpmValue = String(tags.bpm ?? '').trim().replace(/\s*bpm$/i, '');
  const bpm = /^\d{1,3}(?:\.\d+)?$/.test(bpmValue) ? bpmValue : '';
  const suffix = [key, bpm].filter(Boolean).join('_');

  return suffix ? `${baseName}_${suffix}${extension}` : `${baseName}${extension}`;
}

async function readFileTags(filePath) {
  const fileBuffer = await fs.promises.readFile(filePath);
  const rawTags = await MP3TagManager.readTagsFromBuffer(fileBuffer);
  return { fileBuffer, rawTags, tags: MP3TagManager.formatTags(rawTags) };
}

async function writeLibraryTags(relativePath, inputTags = {}) {
  const sourcePath = await resolveLibraryFile(relativePath);
  const { fileBuffer: sourceBuffer, rawTags: existingRawTags, tags: existingTags } = await readFileTags(sourcePath);
  const normalizedTags = normalizeEditableTags(inputTags);
  const mergedTags = mergeTagsPreservingNonEditable(existingRawTags, normalizedTags);
  const updatedBuffer = await MP3TagManager.updateTagsInBuffer(sourceBuffer, mergedTags);
  const updatedRawTags = await MP3TagManager.readTagsFromBuffer(updatedBuffer);
  const updatedTags = MP3TagManager.formatTags(updatedRawTags);
  const currentName = path.basename(sourcePath);
  const targetName = buildTaggedFileName(currentName, updatedTags, existingTags);
  const targetPath = path.join(path.dirname(sourcePath), targetName);

  if (targetPath !== sourcePath && fs.existsSync(targetPath)) {
    throw new Error(`Cannot rename: a file named "${targetName}" already exists.`);
  }

  const temporaryPath = path.join(path.dirname(sourcePath), `.${targetName}.${process.pid}.${Date.now()}.tmp`);
  try {
    await fs.promises.writeFile(temporaryPath, updatedBuffer, { flag: 'wx' });
    await fs.promises.rename(temporaryPath, targetPath);
    if (targetPath !== sourcePath) await fs.promises.unlink(sourcePath);
  } catch (error) {
    await fs.promises.rm(temporaryPath, { force: true }).catch(() => {});
    throw error;
  }

  const updatedRelativePath = path.relative(activeLibraryRoot, targetPath).split(path.sep).join('/');
  return { path: updatedRelativePath, name: targetName, tags: updatedTags };
}

function parseArtistAndTitleFromFilename(fileName) {
  if (!fileName || typeof fileName !== 'string') {
    return null;
  }

  const withoutExtension = fileName.replace(/\.[^/.]+$/, '').trim();
  const normalized = withoutExtension
    .replace(/^\s*\d{1,3}\s*[._-]?\s+/, '')
    .trim();

  const parts = normalized.split(/\s[-–—]\s/);
  if (parts.length < 2) {
    return null;
  }

  const artist = parts[0].trim();
  const title = parts.slice(1).join(' - ').trim();

  return artist && title ? { artist, title } : null;
}

function normalizeLookupResult(rawMetadata = {}) {
  const metadata = {};

  if (rawMetadata.album) metadata.album = String(rawMetadata.album).trim();
  if (rawMetadata.genre) {
    const genreValue = Array.isArray(rawMetadata.genre)
      ? rawMetadata.genre.map((entry) => String(entry).trim()).filter(Boolean).join(' / ')
      : String(rawMetadata.genre).trim();
    metadata.genre = genreValue;
  }
  if (rawMetadata.bpm) metadata.bpm = String(rawMetadata.bpm).trim();
  if (rawMetadata.year) metadata.year = String(rawMetadata.year).trim();
  if (rawMetadata.trackNumber) metadata.trackNumber = String(rawMetadata.trackNumber).trim();
  if (rawMetadata.composer) metadata.composer = String(rawMetadata.composer).trim();
  if (rawMetadata.label) {
    const labelValue = Array.isArray(rawMetadata.label)
      ? rawMetadata.label.map((entry) => String(entry).trim()).filter(Boolean).join(' / ')
      : String(rawMetadata.label).trim();
    metadata.label = labelValue;
  }

  return metadata;
}

function getFileStemSearchTerms(fileName) {
  if (!fileName || typeof fileName !== 'string') {
    return [];
  }

  const stem = fileName.replace(/\.[^/.]+$/, '').trim();
  if (!stem) {
    return [];
  }

  const cleaned = stem
    .replace(/[_]+/g, ' ')
    .replace(/\s*[-–—]\s*/g, ' - ')
    .trim();

  const parts = cleaned.split(/\s+-\s+/);
  const terms = new Set();

  if (cleaned) terms.add(cleaned);

  if (parts.length > 1) {
    terms.add(parts[0].trim());
    terms.add(parts.slice(1).join(' - ').trim());
  }

  return [...terms].filter(Boolean);
}

async function fetchJson(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    const contentType = response.headers.get('content-type') || '';
    const payload = contentType.includes('application/json') ? await response.json() : await response.text();
    return { response, payload };
  } finally {
    clearTimeout(timer);
  }
}

async function lookupMusicBrainz({ artist, title, album, fileName }) {
  const queryParts = [];
  const filenameTerms = getFileStemSearchTerms(fileName);

  if (artist) queryParts.push(`artist:"${artist}"`);
  if (title) queryParts.push(`recording:"${title}"`);
  if (album) queryParts.push(`release:"${album}"`);

  const parsedFromFilename = parseArtistAndTitleFromFilename(fileName);
  if (parsedFromFilename) {
    if (parsedFromFilename.artist) queryParts.push(`artist:"${parsedFromFilename.artist}"`);
    if (parsedFromFilename.title) queryParts.push(`recording:"${parsedFromFilename.title}"`);
  }

  if (filenameTerms.length > 0) {
    queryParts.push(`recording:"${filenameTerms[0]}"`);
  }

  const query = queryParts.join(' AND ');
  if (!query) {
    console.log('[metadata] MusicBrainz skipped: no search query');
    return null;
  }

  console.log(`[metadata] MusicBrainz query: ${query}`);

  try {
    const { response, payload } = await fetchJson(
      `https://musicbrainz.org/ws/2/recording?query=${encodeURIComponent(query)}&limit=5&fmt=json`,
      {
        headers: {
          'Accept': 'application/json',
          'User-Agent': 'mp3helper/1.0 (+https://example.com)',
        },
      }
    );

    if (!response.ok) {
      console.log(`[metadata] MusicBrainz failed: HTTP ${response.status}`);
      return null;
    }

    const recordings = payload?.recordings || [];
    if (!recordings.length) {
      console.log('[metadata] MusicBrainz: no recordings found');
      return null;
    }

    const first = recordings[0];
    const metadata = {
      album: first.releases?.[0]?.title || album || '',
      year: first.releases?.[0]?.date ? String(first.releases[0].date).slice(0, 4) : '',
    };

    if (first.releases?.[0]?.country) {
      metadata.label = first.releases[0].country || '';
    }

    console.log('[metadata] MusicBrainz match found');
    return normalizeLookupResult(metadata);
  } catch (error) {
    console.log('[metadata] MusicBrainz exception:', error.message);
    return null;
  }
}

async function lookupDiscogs({ artist, title, album, fileName }) {
  const filenameTerms = getFileStemSearchTerms(fileName);
  const query = [title, artist, album, ...(filenameTerms || [])].filter(Boolean).join(' ');
  if (!query) {
    console.log('[metadata] Discogs skipped: no search query');
    return null;
  }

  console.log(`[metadata] Discogs query: ${query}`);

  try {
    const { response, payload } = await fetchJson(
      `https://api.discogs.com/database/search?q=${encodeURIComponent(query)}&type=release&per_page=3`,
      {
        headers: {
          'Accept': 'application/json',
          'User-Agent': 'mp3helper/1.0 (+https://example.com)',
        },
      }
    );

    if (!response.ok) {
      console.log(`[metadata] Discogs failed: HTTP ${response.status}`);
      return null;
    }

    const results = payload?.results || [];
    const result = results.find((item) => item.title) || results[0];
    if (!result) {
      console.log('[metadata] Discogs: no results found');
      return null;
    }

    const metadata = {
      album: result.title || album || '',
    };

    if (Array.isArray(result.style) && result.style.length > 0) {
      metadata.genre = result.style;
    } else if (result.genre) {
      metadata.genre = result.genre;
    }

    if (result.label) {
      metadata.label = result.label;
    }

    console.log('[metadata] Discogs match found');
    return normalizeLookupResult(metadata);
  } catch (error) {
    console.log('[metadata] Discogs exception:', error.message);
    return null;
  }
}

async function lookupSpotify({ artist, title, album, fileName }) {
  const clientId = process.env.SPOTIFY_CLIENT_ID;
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    console.log('[metadata] Spotify skipped: missing SPOTIFY_CLIENT_ID or SPOTIFY_CLIENT_SECRET');
    return null;
  }

  const query = [title, artist, album].filter(Boolean).join(' ');
  if (!query) {
    console.log('[metadata] Spotify skipped: no search query');
    return null;
  }

  console.log(`[metadata] Spotify query: ${query}`);

  try {
    const authResponse = await fetchJson(
      'https://accounts.spotify.com/api/token',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
        },
        body: 'grant_type=client_credentials',
      }
    );

    if (!authResponse.response.ok || !authResponse.payload?.access_token) {
      console.log(`[metadata] Spotify auth failed: HTTP ${authResponse.response.status || 'unknown'}`);
      return null;
    }

    const searchResponse = await fetchJson(
      `https://api.spotify.com/v1/search?q=${encodeURIComponent(query)}&type=track&limit=3`,
      {
        headers: {
          Authorization: `Bearer ${authResponse.payload.access_token}`,
          Accept: 'application/json',
        },
      }
    );

    if (!searchResponse.response.ok) {
      console.log(`[metadata] Spotify search failed: HTTP ${searchResponse.response.status}`);
      return null;
    }

    const track = searchResponse.payload?.tracks?.items?.[0];
    if (!track) {
      console.log('[metadata] Spotify: no tracks found');
      return null;
    }

    const artistId = track.artists?.[0]?.id;
    let artistGenres = [];

    if (artistId) {
      const artistResponse = await fetchJson(
        `https://api.spotify.com/v1/artists/${artistId}`,
        {
          headers: {
            Authorization: `Bearer ${authResponse.payload.access_token}`,
            Accept: 'application/json',
          },
        }
      );

      if (artistResponse.response.ok) {
        artistGenres = artistResponse.payload?.genres || [];
      }
    }

    const metadata = {
      album: track.album?.name || album || '',
    };

    const releaseYear = track.album?.release_date ? String(track.album.release_date).slice(0, 4) : '';
    if (releaseYear) {
      metadata.year = releaseYear;
    }

    if (artistGenres.length > 0) {
      metadata.genre = artistGenres;
    }

    console.log('[metadata] Spotify match found');
    return normalizeLookupResult(metadata);
  } catch (error) {
    console.log('[metadata] Spotify exception:', error.message);
    return null;
  }
}

async function lookupLastFm({ artist, title, album, fileName }) {
  const apiKey = process.env.LASTFM_API_KEY;
  if (!apiKey) {
    console.log('[metadata] Last.fm skipped: missing LASTFM_API_KEY');
    return null;
  }

  const filenameTerms = getFileStemSearchTerms(fileName);
  const query = [title, artist, album, ...(filenameTerms || [])].filter(Boolean).join(' ');
  if (!query) {
    console.log('[metadata] Last.fm skipped: no search query');
    return null;
  }

  console.log(`[metadata] Last.fm query: ${query}`);

  try {
    const { response, payload } = await fetchJson(
      `https://ws.audioscrobbler.com/2.0/?method=track.search&track=${encodeURIComponent(title || query)}&artist=${encodeURIComponent(artist || '')}&api_key=${encodeURIComponent(apiKey)}&format=json&limit=3`,
      {
        headers: { 'Accept': 'application/json' },
      }
    );

    if (!response.ok) {
      console.log(`[metadata] Last.fm failed: HTTP ${response.status}`);
      return null;
    }

    const track = payload?.results?.trackmatches?.track?.[0] || payload?.results?.trackmatches?.track;
    if (!track) {
      console.log('[metadata] Last.fm: no tracks found');
      return null;
    }

    const metadata = {
      album: track.album || album || '',
    };

    if (track.genre) {
      metadata.genre = track.genre;
    }

    console.log('[metadata] Last.fm match found');
    return normalizeLookupResult(metadata);
  } catch (error) {
    console.log('[metadata] Last.fm exception:', error.message);
    return null;
  }
}

async function tryMetadataLookup(fileName, inputTags = {}) {
  const candidate = {
    title: inputTags.title || '',
    artist: inputTags.artist || '',
    album: inputTags.album || '',
    fileName,
  };

  const parsed = parseArtistAndTitleFromFilename(fileName);
  if (!candidate.title && parsed?.title) candidate.title = parsed.title;
  if (!candidate.artist && parsed?.artist) candidate.artist = parsed.artist;

  console.log('[metadata] Starting lookup for file:', fileName);
  console.log('[metadata] Candidate:', candidate);

  const musicBrainzMatch = await lookupMusicBrainz(candidate);
  if (musicBrainzMatch && Object.keys(musicBrainzMatch).length > 0) {
    return { source: 'MusicBrainz', metadata: musicBrainzMatch };
  }

  const discogsMatch = await lookupDiscogs(candidate);
  if (discogsMatch && Object.keys(discogsMatch).length > 0) {
    return { source: 'Discogs', metadata: discogsMatch };
  }

  const spotifyMatch = await lookupSpotify(candidate);
  if (spotifyMatch && Object.keys(spotifyMatch).length > 0) {
    return { source: 'Spotify', metadata: spotifyMatch };
  }

  const lastFmMatch = await lookupLastFm(candidate);
  if (lastFmMatch && Object.keys(lastFmMatch).length > 0) {
    return { source: 'Last.fm', metadata: lastFmMatch };
  }

  console.log('[metadata] No metadata match found in any provider');
  return { source: null, metadata: {}, message: 'No metadata match found in MusicBrainz, Discogs, Spotify, or Last.fm.' };
}

const server = http.createServer(async (req, res) => {
  const requestUrl = new URL(req.url, `http://${req.headers.host}`);

  if (req.method === 'GET' && requestUrl.pathname === '/') {
    sendFile(res, path.join(PUBLIC_DIR, 'index.html'), 'text/html; charset=utf-8');
    return;
  }

  if (req.method === 'GET' && requestUrl.pathname === '/styles.css') {
    sendFile(res, path.join(PUBLIC_DIR, 'styles.css'), 'text/css; charset=utf-8');
    return;
  }

  if (req.method === 'GET' && requestUrl.pathname === '/app.js') {
    sendFile(res, path.join(PUBLIC_DIR, 'app.js'), 'application/javascript; charset=utf-8');
    return;
  }

  if (req.method === 'GET' && requestUrl.pathname === '/audio-analysis.js') {
    sendFile(res, path.join(PUBLIC_DIR, 'audio-analysis.js'), 'application/javascript; charset=utf-8');
    return;
  }

  if (req.method === 'GET' && requestUrl.pathname === '/audio-analysis-worker.js') {
    sendFile(res, path.join(PUBLIC_DIR, 'audio-analysis-worker.js'), 'application/javascript; charset=utf-8');
    return;
  }

  if (req.method === 'GET' && requestUrl.pathname === '/essentia-assets/essentia.js-core.es.js') {
    sendFile(res, path.join(ROOT_DIR, 'node_modules/essentia.js/dist/essentia.js-core.es.js'), 'application/javascript; charset=utf-8');
    return;
  }

  if (req.method === 'GET' && requestUrl.pathname === '/essentia-assets/essentia-wasm.es.js') {
    sendFile(res, path.join(ROOT_DIR, 'node_modules/essentia.js/dist/essentia-wasm.es.js'), 'application/javascript; charset=utf-8');
    return;
  }

  if (req.method === 'GET' && requestUrl.pathname === '/key-format.js') {
    sendFile(res, path.join(PUBLIC_DIR, 'key-format.js'), 'application/javascript; charset=utf-8');
    return;
  }

  if (req.method === 'POST' && requestUrl.pathname === '/api/library/open') {
    try {
      const body = await parseJsonBody(req, 64 * 1024);
      sendJson(res, 200, await openLibraryDirectory(body.directory));
    } catch (error) {
      sendJson(res, 400, { error: `Cannot open folder: ${error.message}` });
    }
    return;
  }

  if (req.method === 'POST' && requestUrl.pathname === '/api/library/pick-folder') {
    if (process.platform !== 'darwin') {
      sendJson(res, 501, { error: 'The native folder picker is currently available on macOS only. Enter the folder path instead.' });
      return;
    }

    try {
      const { stdout } = await execFileAsync('osascript', [
        '-e',
        'POSIX path of (choose folder with prompt "Choose a music folder")',
      ]);
      const result = await openLibraryDirectory(stdout.trim());
      sendJson(res, 200, result);
    } catch (error) {
      if (error.code === 1 || /user canceled|cancelled|-128/i.test(error.message || '')) {
        sendJson(res, 200, { cancelled: true });
        return;
      }
      sendJson(res, 500, { error: `Could not choose folder: ${error.message}` });
    }
    return;
  }

  if (req.method === 'GET' && requestUrl.pathname === '/api/library/files') {
    try {
      if (!activeLibraryRoot) {
        sendJson(res, 400, { error: 'Open a local music folder first.' });
        return;
      }
      const files = await listAudioFiles(activeLibraryRoot);
      sendJson(res, 200, { directory: activeLibraryRoot, files });
    } catch (error) {
      sendJson(res, 400, { error: error.message });
    }
    return;
  }

  if (req.method === 'GET' && requestUrl.pathname === '/api/library/tags') {
    try {
      const filePath = await resolveLibraryFile(requestUrl.searchParams.get('path'));
      const { tags } = await readFileTags(filePath);
      sendJson(res, 200, { tags });
    } catch (error) {
      sendJson(res, 400, { error: error.message });
    }
    return;
  }

  if (req.method === 'GET' && requestUrl.pathname === '/api/library/audio') {
    try {
      const filePath = await resolveLibraryFile(requestUrl.searchParams.get('path'));
      const contentType = path.extname(filePath).toLowerCase() === '.flac' ? 'audio/flac' : 'audio/mpeg';
      res.writeHead(200, { 'Content-Type': contentType, 'Content-Length': (await fs.promises.stat(filePath)).size });
      fs.createReadStream(filePath).pipe(res);
    } catch (error) {
      sendJson(res, 400, { error: error.message });
    }
    return;
  }

  if (req.method === 'POST' && requestUrl.pathname === '/api/quality-analysis') {
    try {
      const sampleRate = Number(requestUrl.searchParams.get('sampleRate'));
      if (!Number.isFinite(sampleRate) || sampleRate < 8000 || sampleRate > 192000) {
        sendJson(res, 400, { error: 'Invalid audio sample rate.' });
        return;
      }

      const pcmBuffer = await readBinaryBody(req);
      if (pcmBuffer.length < 4096 * 4 || pcmBuffer.length % 4 !== 0) {
        sendJson(res, 400, { error: 'Not enough valid PCM samples for quality analysis.' });
        return;
      }

      const samples = new Float32Array(pcmBuffer.length / 4);
      for (let index = 0; index < samples.length; index += 1) {
        samples[index] = pcmBuffer.readFloatLE(index * 4);
      }

      const fileName = requestUrl.searchParams.get('fileName') || '';
      const duration = Number(requestUrl.searchParams.get('duration')) || samples.length / sampleRate;
      const fileSize = Number(requestUrl.searchParams.get('fileSize')) || 0;
      const fileInfo = {
        fileName,
        fileSize,
        duration,
        channels: Number(requestUrl.searchParams.get('channels')) || 1,
        originalSampleRate: Number(requestUrl.searchParams.get('originalSampleRate')) || sampleRate,
      };

      const libraryRelativePath = requestUrl.searchParams.get('path');
      if (libraryRelativePath) {
        const sourcePath = await resolveLibraryFile(libraryRelativePath);
        const sourceBuffer = await fs.promises.readFile(sourcePath);
        try {
          const metadata = await parseBuffer(sourceBuffer);
          fileInfo.mediaFormat = metadata.format || {};
        } catch {
          fileInfo.mediaFormat = {};
        }
        fileInfo.fileSize = sourceBuffer.length;
        fileInfo.duration = fileInfo.mediaFormat.duration || duration;
        fileInfo.fileName = path.basename(sourcePath);
      }

      const report = await runQualityWorker(samples, sampleRate, fileInfo);
      sendJson(res, 200, { report });
    } catch (error) {
      sendJson(res, 400, { error: error.message || 'Audio quality analysis failed.' });
    }
    return;
  }

  if (req.method === 'POST' && requestUrl.pathname === '/api/library/write-tags') {
    try {
      const body = await parseJsonBody(req, 1024 * 1024);
      const result = await writeLibraryTags(body.path, body.tags);
      sendJson(res, 200, result);
    } catch (error) {
      sendJson(res, 400, { error: error.message });
    }
    return;
  }

  if (req.method === 'POST' && requestUrl.pathname === '/api/read-tags') {
    try {
      const body = await parseJsonBody(req);
      const { fileData } = body;

      if (!fileData || typeof fileData !== 'string') {
        sendJson(res, 400, { error: 'fileData is required' });
        return;
      }

      const fileBuffer = fromBase64(fileData);
      const rawTags = await MP3TagManager.readTagsFromBuffer(fileBuffer);
      const tags = MP3TagManager.formatTags(rawTags);

      sendJson(res, 200, { tags });
    } catch (error) {
      sendJson(res, 400, { error: error.message });
    }
    return;
  }

  if (req.method === 'POST' && requestUrl.pathname === '/api/lookup-metadata') {
    try {
      const body = await parseJsonBody(req);
      const { fileName, tags = {} } = body;

      if (!fileName || typeof fileName !== 'string') {
        sendJson(res, 400, { error: 'fileName is required' });
        return;
      }

      const lookupResult = await tryMetadataLookup(fileName, tags);
      sendJson(res, 200, lookupResult);
    } catch (error) {
      sendJson(res, 400, { error: error.message });
    }
    return;
  }

  if (req.method === 'POST' && requestUrl.pathname === '/api/write-tags') {
    try {
      const body = await parseJsonBody(req);
      const { fileData, tags } = body;

      if (!fileData || typeof fileData !== 'string') {
        sendJson(res, 400, { error: 'fileData is required' });
        return;
      }

      const sourceBuffer = fromBase64(fileData);
      const normalizedTags = normalizeEditableTags(tags);
      const existingRawTags = await MP3TagManager.readTagsFromBuffer(sourceBuffer);
      const mergedTags = mergeTagsPreservingNonEditable(existingRawTags, normalizedTags);

      if (Object.keys(normalizedTags).length === 0 && Object.keys(existingRawTags).length > 0) {
        sendJson(res, 200, { fileData, tags: MP3TagManager.formatTags(existingRawTags) });
        return;
      }

      const updatedBuffer = await MP3TagManager.updateTagsInBuffer(sourceBuffer, mergedTags);
      const updatedRawTags = await MP3TagManager.readTagsFromBuffer(updatedBuffer);
      const updatedTags = MP3TagManager.formatTags(updatedRawTags);

      sendJson(res, 200, {
        fileData: toBase64(updatedBuffer),
        tags: updatedTags,
      });
    } catch (error) {
      sendJson(res, 400, { error: error.message });
    }
    return;
  }

  sendJson(res, 404, { error: 'Not found' });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`MP3 ID3 UI server running at http://127.0.0.1:${PORT}`);
});
