import { analyzeAudioFile, getQualityAudioSamples } from './audio-analysis.js';
import { toCamelotKey } from './key-format.js';

const fileInput = document.getElementById('mp3File');
const openSourceBtn = document.getElementById('openSourceBtn');
const openSourceSaveBtn = document.getElementById('openSourceSaveBtn');
const fileNameEl = document.getElementById('fileName');
const saveBtn = document.getElementById('saveBtn');
const saveTagsTopBtn = document.getElementById('saveTagsTopBtn');
const statusEl = document.getElementById('status');
const tagForm = document.getElementById('tagForm');
const genreSelect = document.getElementById('genreSelect');
const genreCustomWrap = document.getElementById('genreCustomWrap');
const genreCustomInput = document.getElementById('genreCustomInput');
const lookupMetadataBtn = document.getElementById('lookupMetadataBtn');
const bulkFillBtn = document.getElementById('bulkFillBtn');
const bulkFilesInput = document.getElementById('bulkFilesInput');
const analyzeAudioBtn = document.getElementById('analyzeAudioBtn');
const analyzeQualityBtn = document.getElementById('analyzeQualityBtn');
const qualityReportEl = document.getElementById('qualityReport');
const qualityStatusEl = document.getElementById('qualityStatus');
const qualitySummaryEl = document.getElementById('qualitySummary');
const qualityMetricsEl = document.getElementById('qualityMetrics');
const qualityReasonsEl = document.getElementById('qualityReasons');
const libraryPathInput = document.getElementById('libraryPath');
const chooseLibraryBtn = document.getElementById('chooseLibraryBtn');
const loadLibraryBtn = document.getElementById('loadLibraryBtn');
const refreshLibraryBtn = document.getElementById('refreshLibraryBtn');
const libraryRootEl = document.getElementById('libraryRoot');
const libraryFilesEl = document.getElementById('libraryFiles');

const KNOWN_GENRES = new Set([
  'Deep House',
  'Tech House',
  'Melodic House/Techno',
  'Minimal/Deep Tech',
  'Progressive House',
  'House',
  'Techno',
  'Indie Dance',
  'Organic House',
  'Bass House',
  'Nu Disco / Disco',
  'Electronica',
]);
const OTHER_GENRE_VALUE = '__other__';

const fields = [
  'title',
  'artist',
  'album',
  'performerInfo',
  'label',
  'year',
  'bpm',
  'key',
  'genre',
  'trackNumber',
  'composer',
  'comment',
];

let loadedFile = null;
let loadedFileBase64 = '';
let sourceFileHandle = null;
let loadedFileBaseName = '';
let loadedLibraryPath = '';
let libraryFiles = [];
const editedFields = new Set();

function setStatus(message, isError = false) {
  statusEl.textContent = message;
  statusEl.style.color = isError ? '#992e23' : '';
}

function base64FromArrayBuffer(arrayBuffer) {
  let binary = '';
  const bytes = new Uint8Array(arrayBuffer);
  const chunkSize = 0x8000;

  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }

  return btoa(binary);
}

function downloadBase64File(base64, fileName, mimeType) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }

  const blob = new Blob([bytes], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function uint8ArrayFromBase64(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }

  return bytes;
}

function getFileNameParts(fileName) {
  const extensionIndex = fileName.lastIndexOf('.');
  if (extensionIndex <= 0) return { baseName: fileName, extension: '' };
  return {
    baseName: fileName.slice(0, extensionIndex),
    extension: fileName.slice(extensionIndex),
  };
}

function normalizeBpmForFileName(value) {
  const bpm = String(value ?? '').trim().replace(/\s*bpm$/i, '').trim();
  return /^\d{1,3}(?:\.\d+)?$/.test(bpm) ? bpm : '';
}

function stripExistingTagSuffix(fileName, bpmValue = '') {
  const { baseName, extension } = getFileNameParts(fileName);
  const camelotSuffix = /_(?:1[0-2]|[1-9])[AB]\??(?:_\d{1,3}(?:\.\d+)?)?$/i;
  let cleanBaseName = baseName.replace(camelotSuffix, '');
  const bpm = normalizeBpmForFileName(bpmValue);

  if (bpm && cleanBaseName.endsWith(`_${bpm}`)) {
    cleanBaseName = cleanBaseName.slice(0, -(bpm.length + 1));
  }

  return `${cleanBaseName}${extension}`;
}

function buildTaggedFileName(fileName, keyValue, bpmValue) {
  const { baseName, extension } = getFileNameParts(fileName);
  const rawKey = toCamelotKey(keyValue);
  const key = /^(?:1[0-2]|[1-9])[AB]\??$/i.test(rawKey) ? rawKey.toUpperCase() : '';
  const bpm = normalizeBpmForFileName(bpmValue);
  const suffix = [key, bpm].filter(Boolean).join('_');
  return suffix ? `${baseName}_${suffix}${extension}` : fileName;
}

async function writeToSourceAndRename(fileHandle, base64Data, targetFileName) {
  if (!fileHandle) {
    return { saved: false, renamed: false };
  }

  const writable = await fileHandle.createWritable();
  await writable.write(uint8ArrayFromBase64(base64Data));
  await writable.close();

  if (fileHandle.name === targetFileName) {
    return { saved: true, renamed: true };
  }

  if (typeof fileHandle.move === 'function') {
    try {
      await fileHandle.move(targetFileName);
      return { saved: true, renamed: true };
    } catch (error) {
      console.warn('Direct source rename unavailable:', error);
    }
  }

  return { saved: true, renamed: false };
}

async function requestSourceWritePermission(fileHandle) {
  if (!fileHandle || typeof fileHandle.requestPermission !== 'function') {
    return false;
  }

  const permission = await fileHandle.requestPermission({ mode: 'readwrite' });

  if (permission !== 'granted') {
    return false;
  }

  return true;
}

function readFormTags(includeUneditedFields = false) {
  const data = {};

  const fieldsToRead = includeUneditedFields ? fields : editedFields;
  for (const field of fieldsToRead) {
    if (field === 'genre') {
      const selectedGenre = genreSelect?.value ?? '';
      if (selectedGenre === OTHER_GENRE_VALUE) {
        data.genre = (genreCustomInput?.value ?? '').trim();
      } else {
        data.genre = selectedGenre.trim();
      }
      continue;
    }

    const input = tagForm.elements.namedItem(field);
    const value = input?.value ?? '';

    if (field === 'label') {
      data.publisher = value.trim();
      continue;
    }

    data[field] = value.trim();
  }

  return data;
}

function isSupportedAudioFile(file) {
  if (!file || !file.name) {
    return false;
  }

  const name = file.name.toLowerCase();
  return name.endsWith('.mp3') || name.endsWith('.flac');
}

function shouldFillLookupField(fieldName, value) {
  if (!value || String(value).trim() === '') {
    return true;
  }

  const input = tagForm.elements.namedItem(fieldName);
  const current = (input?.value ?? '').trim();

  if (fieldName === 'genre') {
    const currentGenre = (genreSelect?.value ?? '').trim();
    return currentGenre === '' || currentGenre === 'Deep House' || currentGenre === OTHER_GENRE_VALUE && !genreCustomInput?.value?.trim();
  }

  return current === '';
}

function syncGenreCustomVisibility() {
  const isOther = genreSelect?.value === OTHER_GENRE_VALUE;
  genreCustomWrap?.classList.toggle('hidden', !isOther);
}

function parseArtistAndTitleFromFilename(fileName) {
  if (!fileName || typeof fileName !== 'string') {
    return null;
  }

  const withoutExtension = fileName.replace(/\.[^/.]+$/, '').trim();
  const normalized = withoutExtension
    // Remove leading track number formats: "01 ", "01. ", "01 - ", "01_".
    .replace(/^\s*\d{1,3}\s*[._-]?\s+/, '')
    .trim();
  const parts = normalized.split(/\s[-–—]\s/);

  if (parts.length < 2) {
    return null;
  }

  const artist = parts[0].trim();
  const title = parts.slice(1).join(' - ').trim();

  if (!artist || !title) {
    return null;
  }

  return { artist, title };
}

function fillMissingArtistTitleFromFilename(fileName, tags) {
  const parsed = parseArtistAndTitleFromFilename(fileName);
  if (!parsed) return false;

  let filled = false;
  if (!String(tags.artist ?? '').trim()) {
    tags.artist = parsed.artist;
    editedFields.add('artist');
    filled = true;
  }
  if (!String(tags.title ?? '').trim()) {
    tags.title = parsed.title;
    editedFields.add('title');
    filled = true;
  }

  return filled;
}

function fillForm(tags) {
  for (const field of fields) {
    if (field === 'genre') {
      const rawGenre = (tags.genre ?? '').trim();

      if (!rawGenre) {
        if (genreSelect) genreSelect.value = 'Deep House';
        if (genreCustomInput) genreCustomInput.value = '';
      } else if (KNOWN_GENRES.has(rawGenre)) {
        if (genreSelect) genreSelect.value = rawGenre;
        if (genreCustomInput) genreCustomInput.value = '';
      } else {
        if (genreSelect) genreSelect.value = OTHER_GENRE_VALUE;
        if (genreCustomInput) genreCustomInput.value = rawGenre;
      }

      syncGenreCustomVisibility();
      continue;
    }

    const input = tagForm.elements.namedItem(field);
    if (input) {
      let value = tags[field];
      if (field === 'label') {
        value = tags.label ?? tags.publisher ?? '';
      }
      if (field === 'bpm') {
        value = tags.bpm ?? tags.TBPM ?? '';
      }
      if (field === 'key') {
        value = tags.key ?? tags.initialKey ?? '';
      }
      input.value = value ?? '';
    }
  }
}

async function readTagsFromServer(fileData) {
  const response = await fetch('/api/read-tags', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileData }),
  });

  const payload = await response.json();

  if (!response.ok) {
    throw new Error(payload.error || 'Failed to read tags');
  }

  return payload.tags || {};
}

async function writeTagsToServer(fileData, tags) {
  const response = await fetch('/api/write-tags', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileData, tags }),
  });

  const payload = await response.json();

  if (!response.ok) {
    throw new Error(payload.error || 'Failed to save tags');
  }

  return payload;
}

async function lookupMetadataFromServer() {
  if (!loadedFile) {
    setStatus('Choose an audio file first', true);
    return;
  }

  lookupMetadataBtn.disabled = true;
  setStatus('Looking up metadata...');

  try {
    const response = await fetch('/api/lookup-metadata', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileName: loadedFile.name,
        tags: {
          title: tagForm.elements.namedItem('title')?.value ?? '',
          artist: tagForm.elements.namedItem('artist')?.value ?? '',
          album: tagForm.elements.namedItem('album')?.value ?? '',
        },
      }),
    });

    const payload = await response.json();

    if (!response.ok) {
      throw new Error(payload.error || 'Metadata lookup failed');
    }

    if (!payload.metadata || Object.keys(payload.metadata).length === 0) {
      setStatus(payload.message || 'No metadata found in MusicBrainz, Discogs, or Last.fm', true);
      return;
    }

    for (const [field, value] of Object.entries(payload.metadata)) {
      if (!value) continue;
      if (!shouldFillLookupField(field, value)) continue;

      if (field === 'genre') {
        const selectValue = KNOWN_GENRES.has(value) ? value : OTHER_GENRE_VALUE;
        if (genreSelect) genreSelect.value = selectValue;
        if (genreCustomInput) genreCustomInput.value = selectValue === OTHER_GENRE_VALUE ? String(value) : '';
        editedFields.add('genre');
        syncGenreCustomVisibility();
        continue;
      }

      const input = tagForm.elements.namedItem(field);
      if (!input) continue;
      input.value = String(value);
      editedFields.add(field);
    }

    setStatus(
      payload.source
        ? `Metadata found from ${payload.source}. Review and save to apply.`
        : 'Metadata found. Review and save to apply.'
    );
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    lookupMetadataBtn.disabled = false;
  }
}

async function analyzeLoadedAudio() {
  if (!loadedFile) {
    setStatus('Choose an audio file first', true);
    return;
  }

  analyzeAudioBtn.disabled = true;
  setStatus('Analyzing audio locally…');

  try {
    let fileToAnalyze = loadedFile;
    if (loadedLibraryPath) {
      const response = await fetch(`/api/library/audio?path=${encodeURIComponent(loadedLibraryPath)}`);
      if (!response.ok) {
        const payload = await response.json();
        throw new Error(payload.error || 'Could not load audio from the server.');
      }
      const audioBlob = await response.blob();
      fileToAnalyze = new File([audioBlob], loadedFile.name, { type: audioBlob.type });
    }

    const detected = await analyzeAudioFile(fileToAnalyze);
    for (const field of ['bpm', 'key']) {
      if (!detected[field]) continue;
      const input = tagForm.elements.namedItem(field);
      if (input) input.value = detected[field];
      editedFields.add(field);
    }

    const results = [
      detected.bpm ? `${detected.bpm} BPM` : '',
      detected.key || '',
    ].filter(Boolean).join(' · ');
    setStatus(
      detected.keyUncertain
        ? `Detected ${results}. Key is uncertain (?); review and save to write the tags.`
        : `Detected ${results}. Review and save to write the tags.`
    );
  } catch (error) {
    setStatus(error.message || 'Audio analysis failed', true);
  } finally {
    analyzeAudioBtn.disabled = !loadedFile;
  }
}

function renderQualityReport(report) {
  qualityStatusEl.textContent = report.status;
  qualityStatusEl.dataset.status = report.status;
  qualitySummaryEl.textContent = report.summary;
  qualityMetricsEl.replaceChildren();
  qualityReasonsEl.replaceChildren();

  const bitrate = report.bitrate ? `${Math.round(report.bitrate / 1000)} kbps` : 'Unavailable';
  const duration = Number.isFinite(report.duration) ? `${report.duration.toFixed(1)} s` : 'Unavailable';
  const sampleRate = report.sampleRate ? `${(report.sampleRate / 1000).toFixed(1)} kHz` : 'Unavailable';
  const cutoff = report.cutoff ? `${(report.cutoff / 1000).toFixed(1)} kHz` : 'Unavailable';
  const clipped = Number.isFinite(report.clippedRatio) ? `${(report.clippedRatio * 100).toFixed(3)}%` : 'Unavailable';
  const confidence = Number.isFinite(report.confidence) ? `${report.confidence}% (heuristic)` : 'Unavailable';
  const metrics = [
    ['Format', report.format || 'Unknown'],
    ['Estimated bitrate', bitrate],
    ['Sample rate', sampleRate],
    ['Duration', duration],
    ['Spectral cutoff', cutoff],
    ['Clipped samples', clipped],
    ['Detector score', confidence],
    ['Likely source', report.sourceGuess || 'Unknown'],
  ];

  for (const [label, value] of metrics) {
    const item = document.createElement('div');
    const term = document.createElement('dt');
    const description = document.createElement('dd');
    term.textContent = label;
    description.textContent = value;
    item.append(term, description);
    qualityMetricsEl.append(item);
  }

  for (const reason of report.reasons || []) {
    const item = document.createElement('li');
    item.textContent = reason;
    qualityReasonsEl.append(item);
  }

  qualityReportEl.classList.remove('hidden');
}

async function analyzeLoadedQuality() {
  if (!loadedFile) {
    setStatus('Choose an audio file first', true);
    return;
  }

  analyzeQualityBtn.disabled = true;
  setStatus('Checking audio quality…');
  qualityReportEl.classList.add('hidden');
  try {
    let fileToAnalyze = loadedFile;
    if (loadedLibraryPath) {
      const response = await fetch(`/api/library/audio?path=${encodeURIComponent(loadedLibraryPath)}`);
      if (!response.ok) {
        const payload = await response.json();
        throw new Error(payload.error || 'Could not load audio from the server.');
      }
      const audioBlob = await response.blob();
      fileToAnalyze = new File([audioBlob], loadedFile.name, { type: audioBlob.type });
    }

    const audio = await getQualityAudioSamples(fileToAnalyze);
    const query = new URLSearchParams({
      sampleRate: String(audio.sampleRate),
      originalSampleRate: String(audio.sampleRate),
      duration: String(audio.duration),
      channels: String(audio.channels),
      fileName: loadedFile.name,
      fileSize: String(loadedFile.size || 0),
    });
    if (loadedLibraryPath) query.set('path', loadedLibraryPath);

    const response = await fetch(`/api/quality-analysis?${query}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: audio.samples.buffer,
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Audio quality analysis failed.');

    renderQualityReport(payload.report);
    setStatus(`Audio quality result: ${payload.report.status}. See the report in Tags.`);
  } catch (error) {
    setStatus(error.message || 'Audio quality analysis failed.', true);
  } finally {
    analyzeQualityBtn.disabled = !loadedFile;
  }
}

function renderLibraryFiles() {
  libraryFilesEl.replaceChildren();
  if (!libraryFiles.length) {
    const empty = document.createElement('p');
    empty.className = 'muted tiny';
    empty.textContent = 'No MP3 or FLAC files found in this folder.';
    libraryFilesEl.append(empty);
    return;
  }

  for (const file of libraryFiles) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'library-track ghost';
    button.setAttribute('aria-current', String(file.path === loadedLibraryPath));

    const name = document.createElement('span');
    name.textContent = file.path;
    const size = document.createElement('small');
    size.textContent = `${(file.size / (1024 * 1024)).toFixed(1)} MB`;
    button.append(name, size);
    button.addEventListener('click', () => loadLibraryTrack(file.path));
    libraryFilesEl.append(button);
  }
}

async function openLibraryDirectory(directory) {
  loadLibraryBtn.disabled = true;
  chooseLibraryBtn.disabled = true;
  refreshLibraryBtn.disabled = true;
  setStatus('Opening folder on the local server…');
  try {
    const response = await fetch('/api/library/open', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ directory }),
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Could not open folder.');

    libraryPathInput.value = payload.directory;
    libraryRootEl.textContent = `Opened: ${payload.directory}`;
    libraryFiles = payload.files || [];
    loadedFile = null;
    loadedFileBase64 = '';
    loadedLibraryPath = '';
    sourceFileHandle = null;
    editedFields.clear();
    fileNameEl.textContent = 'No file selected';
    fillForm({});
    saveBtn.disabled = true;
    saveTagsTopBtn.disabled = true;
    saveBtn.textContent = 'Save and download audio';
    analyzeAudioBtn.disabled = true;
    analyzeQualityBtn.disabled = true;
    qualityReportEl.classList.add('hidden');
    refreshLibraryBtn.disabled = false;
    renderLibraryFiles();
    setStatus(`Found ${libraryFiles.length} audio file${libraryFiles.length === 1 ? '' : 's'}. Choose a track.`);
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    loadLibraryBtn.disabled = false;
    chooseLibraryBtn.disabled = false;
    refreshLibraryBtn.disabled = !libraryPathInput.value.trim();
  }
}

async function refreshLibraryFiles() {
  if (!libraryPathInput.value.trim()) {
    setStatus('Open a folder before refreshing the file list.', true);
    return;
  }

  refreshLibraryBtn.disabled = true;
  setStatus('Refreshing the local folder list…');
  try {
    const response = await fetch('/api/library/files');
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Could not refresh the folder list.');

    libraryFiles = payload.files || [];
    libraryPathInput.value = payload.directory || libraryPathInput.value;
    libraryRootEl.textContent = `Opened: ${libraryPathInput.value}`;

    if (loadedLibraryPath && !libraryFiles.some((file) => file.path === loadedLibraryPath)) {
      loadedFile = null;
      loadedFileBase64 = '';
      loadedLibraryPath = '';
      fillForm({});
      fileNameEl.textContent = 'No file selected';
      saveBtn.disabled = true;
      saveTagsTopBtn.disabled = true;
      analyzeAudioBtn.disabled = true;
      analyzeQualityBtn.disabled = true;
      qualityReportEl.classList.add('hidden');
    }

    renderLibraryFiles();
    setStatus(`Folder list refreshed: ${libraryFiles.length} audio file${libraryFiles.length === 1 ? '' : 's'}.`);
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    refreshLibraryBtn.disabled = false;
  }
}

async function openLibraryFolder() {
  const directory = libraryPathInput.value.trim();
  if (!directory) {
    setStatus('Enter a folder path or choose a folder.', true);
    libraryPathInput.focus();
    return;
  }

  await openLibraryDirectory(directory);
}

async function chooseLibraryFolder() {
  chooseLibraryBtn.disabled = true;
  loadLibraryBtn.disabled = true;
  setStatus('Choose a folder in the macOS dialog…');
  try {
    const response = await fetch('/api/library/pick-folder', { method: 'POST' });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Could not open the folder picker.');
    if (payload.cancelled) {
      setStatus('Folder selection cancelled.');
      return;
    }

    libraryPathInput.value = payload.directory;
    await openLibraryDirectory(payload.directory);
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    chooseLibraryBtn.disabled = false;
    loadLibraryBtn.disabled = false;
  }
}

async function loadLibraryTrack(relativePath) {
  const selectedTrack = libraryFiles.find((entry) => entry.path === relativePath);
  if (!selectedTrack) return;

  setStatus('Reading tags directly from the local file…');
  saveBtn.disabled = true;
  analyzeAudioBtn.disabled = true;
  analyzeQualityBtn.disabled = true;
  try {
    const response = await fetch(`/api/library/tags?path=${encodeURIComponent(relativePath)}`);
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Could not read file tags.');

    loadedFile = { name: selectedTrack.name, size: selectedTrack.size };
    loadedFileBase64 = '';
    sourceFileHandle = null;
    loadedFileBaseName = stripExistingTagSuffix(selectedTrack.name, payload.tags?.bpm);
    loadedLibraryPath = relativePath;
    editedFields.clear();
    const tags = payload.tags || {};
    const autofilledFromFilename = fillMissingArtistTitleFromFilename(selectedTrack.name, tags);
    fillForm(tags);
    fileNameEl.textContent = `File: ${relativePath}`;
    saveBtn.disabled = false;
    saveTagsTopBtn.disabled = false;
    saveBtn.textContent = 'Save file on this computer';
    analyzeAudioBtn.disabled = false;
    analyzeQualityBtn.disabled = false;
    qualityReportEl.classList.add('hidden');
    renderLibraryFiles();

    if (!(tags.title || tags.artist || tags.album)) {
      await lookupMetadataFromServer();
    } else if (autofilledFromFilename) {
      setStatus('Artist/title autofilled from filename. Review and save to apply.');
    } else {
      setStatus('Tags loaded from the local file. Saving will update it directly on disk.');
    }
  } catch (error) {
    setStatus(error.message, true);
  }
}

async function saveLibraryTrack(tags) {
  const response = await fetch('/api/library/write-tags', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: loadedLibraryPath, tags }),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || 'Could not save local file.');

  loadedLibraryPath = payload.path;
  loadedFile = { name: payload.name, size: payload.size || 0 };
  loadedFileBaseName = stripExistingTagSuffix(payload.name, payload.tags?.bpm);
  fillForm(payload.tags || tags);
  fileNameEl.textContent = `File: ${payload.path}`;

  const listResponse = await fetch('/api/library/files');
  const listPayload = await listResponse.json();
  if (!listResponse.ok) throw new Error(listPayload.error || 'Saved, but could not refresh the folder list.');
  libraryFiles = listPayload.files || [];
  renderLibraryFiles();
  setStatus(`Tags saved on the server. File: ${payload.path}`);
}

async function processBulkFile(file, sourceFileHandle = null) {
  const fileBuffer = await file.arrayBuffer();
  const fileData = base64FromArrayBuffer(fileBuffer);
  const tags = await readTagsFromServer(fileData);

  const parsed = parseArtistAndTitleFromFilename(file.name);
  if (!tags.artist && parsed?.artist) {
    tags.artist = parsed.artist;
  }
  if (!tags.title && parsed?.title) {
    tags.title = parsed.title;
  }

  const lookupResponse = await fetch('/api/lookup-metadata', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: file.name,
      tags: {
        title: tags.title ?? '',
        artist: tags.artist ?? '',
        album: tags.album ?? '',
      },
    }),
  });

  const lookupPayload = await lookupResponse.json();
  if (!lookupResponse.ok) {
    throw new Error(lookupPayload.error || 'Metadata lookup failed');
  }

  if (lookupPayload.metadata && Object.keys(lookupPayload.metadata).length > 0) {
    for (const [field, value] of Object.entries(lookupPayload.metadata)) {
      if (!value || String(value).trim() === '') continue;
      if (field === 'genre') {
        if (!tags.genre || String(tags.genre).trim() === '') {
          tags.genre = String(value);
        }
        continue;
      }

      if (!tags[field] || String(tags[field]).trim() === '') {
        tags[field] = String(value);
      }
    }
  }

  const writePayload = await writeTagsToServer(fileData, tags);
  const baseFileName = stripExistingTagSuffix(file.name, tags.bpm);
  const outputFileName = buildTaggedFileName(baseFileName, tags.key, tags.bpm);
  let sourceResult = { saved: false, renamed: false };

  if (sourceFileHandle) {
    sourceResult = await writeToSourceAndRename(sourceFileHandle, writePayload.fileData, outputFileName);
  }

  if (!sourceResult.saved || !sourceResult.renamed) {
    downloadBase64File(writePayload.fileData, outputFileName, file.type || 'audio/mpeg');
  }

  return { fileName: outputFileName, source: lookupPayload.source || 'local', processed: true };
}

async function processBulkFill(files, sourceHandles = []) {
  if (!files || files.length === 0) {
    setStatus('Select at least one .mp3 or .flac file', true);
    return;
  }

  bulkFillBtn.disabled = true;
  bulkFilesInput.disabled = true;
  setStatus('Processing files...');

  try {
    const validFiles = Array.from(files).filter((file) => isSupportedAudioFile(file));
    if (!validFiles.length) {
      setStatus('Please select only .mp3 or .flac files', true);
      return;
    }

    const fileHandles = Array.isArray(sourceHandles) ? sourceHandles : [];
    let processed = 0;

    for (let index = 0; index < validFiles.length; index += 1) {
      const file = validFiles[index];
      const sourceHandle = fileHandles[index] || null;

      try {
        await processBulkFile(file, sourceHandle);
        processed += 1;
      } catch (error) {
        console.warn(`Bulk fill failed for ${file.name}:`, error);
      }
    }

    setStatus(
      processed > 0
        ? `Bulk fill completed for ${processed}/${validFiles.length} files.`
        : 'Bulk fill finished with no successful updates.',
      processed === 0
    );
  } finally {
    bulkFillBtn.disabled = false;
    bulkFilesInput.disabled = false;
    bulkFilesInput.value = '';
  }
}

async function loadMp3File(file, fileHandle = null) {
  if (!file) {
    loadedFile = null;
    loadedFileBase64 = '';
    sourceFileHandle = null;
    loadedLibraryPath = '';
    loadedFileBaseName = '';
    fileNameEl.textContent = 'No file selected';
    saveBtn.disabled = true;
    saveTagsTopBtn.disabled = true;
    analyzeAudioBtn.disabled = true;
    analyzeQualityBtn.disabled = true;
    qualityReportEl.classList.add('hidden');
    setStatus('Choose a file to begin');
    fillForm({});
    return;
  }

  if (!isSupportedAudioFile(file)) {
    setStatus('Please choose a .mp3 or .flac file', true);
    return;
  }

  loadedFile = file;
  sourceFileHandle = fileHandle;
  loadedLibraryPath = '';
  saveBtn.textContent = 'Save and download audio';
  editedFields.clear();
  fileNameEl.textContent = `File: ${file.name}`;
  setStatus('Reading tags...');
  saveBtn.disabled = true;
  saveTagsTopBtn.disabled = true;
  analyzeAudioBtn.disabled = true;
  analyzeQualityBtn.disabled = true;
  qualityReportEl.classList.add('hidden');

  const buffer = await file.arrayBuffer();
  loadedFileBase64 = base64FromArrayBuffer(buffer);
  const tags = await readTagsFromServer(loadedFileBase64);
  loadedFileBaseName = stripExistingTagSuffix(file.name, tags.bpm);
  const hasAutofilledFromFilename = fillMissingArtistTitleFromFilename(file.name, tags);
  if (hasAutofilledFromFilename) {
    setStatus('Artist/title autofilled from filename. Review and save to apply.');
  }

  fillForm(tags);
  saveBtn.disabled = false;
  saveTagsTopBtn.disabled = false;
  analyzeAudioBtn.disabled = false;
  analyzeQualityBtn.disabled = false;

  const shouldTryLookup = !hasAutofilledFromFilename && !(tags.title || tags.artist || tags.album);

  if (shouldTryLookup) {
    await lookupMetadataFromServer();
    return;
  }

  if (hasAutofilledFromFilename) {
    return;
  }

  if (sourceFileHandle) {
    setStatus('Tags loaded. Changes will be saved directly to the source file.');
  } else {
    const isFlac = loadedFile.name.toLowerCase().endsWith('.flac');
    setStatus(
      isFlac
        ? 'Tags loaded. Without direct access, a new FLAC copy will be downloaded.'
        : 'Tags loaded. Without direct access, a new MP3 copy will be downloaded.'
    );
  }
}

if (!window.showOpenFilePicker) {
  openSourceBtn.disabled = true;
  openSourceBtn.title = 'This browser does not support direct file writes';
  openSourceSaveBtn.disabled = true;
  openSourceSaveBtn.title = 'This browser does not support direct file writes';
}

genreSelect?.addEventListener('change', () => {
  editedFields.add('genre');
  syncGenreCustomVisibility();
});

genreCustomInput?.addEventListener('input', () => {
  editedFields.add('genre');
});

syncGenreCustomVisibility();

for (const field of fields) {
  const input = tagForm.elements.namedItem(field);
  if (!input) continue;
  input.addEventListener('input', () => {
    editedFields.add(field);
  });
}

lookupMetadataBtn?.addEventListener('click', async () => {
  await lookupMetadataFromServer();
});

loadLibraryBtn?.addEventListener('click', openLibraryFolder);
refreshLibraryBtn?.addEventListener('click', refreshLibraryFiles);
chooseLibraryBtn?.addEventListener('click', chooseLibraryFolder);
libraryPathInput?.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') openLibraryFolder();
});

analyzeAudioBtn?.addEventListener('click', analyzeLoadedAudio);
analyzeQualityBtn?.addEventListener('click', analyzeLoadedQuality);

bulkFillBtn?.addEventListener('click', async () => {
  if (window.showOpenFilePicker) {
    try {
      const handles = await window.showOpenFilePicker({
        multiple: true,
        types: [
          {
            description: 'Audio files',
            accept: {
              'audio/mpeg': ['.mp3'],
              'audio/flac': ['.flac'],
            },
          },
        ],
      });

      const fileList = [];
      for (const handle of handles) {
        const hasWritePermission = await requestSourceWritePermission(handle);
        const file = await handle.getFile();
        fileList.push({ file, handle: hasWritePermission ? handle : null });
      }

      await processBulkFill(
        fileList.map((entry) => entry.file),
        fileList.map((entry) => entry.handle)
      );
      return;
    } catch (error) {
      if (error?.name !== 'AbortError') {
        setStatus('Failed to open files for bulk update', true);
      }
    }
  }

  bulkFilesInput.multiple = true;
  bulkFilesInput?.click();
});

bulkFilesInput?.addEventListener('change', async (event) => {
  const files = event.target.files || [];
  await processBulkFill(files);
});

async function openSourceFile() {
  if (!window.showOpenFilePicker) {
    setStatus('Your browser does not support direct writing to the source file', true);
    return;
  }

  try {
    const [fileHandle] = await window.showOpenFilePicker({
      multiple: false,
      types: [
        {
            description: 'Audio files',
          accept: {
            'audio/mpeg': ['.mp3'],
              'audio/flac': ['.flac'],
          },
        },
      ],
      excludeAcceptAllOption: false,
    });

    await requestSourceWritePermission(fileHandle);
    const file = await fileHandle.getFile();
    await loadMp3File(file, fileHandle);
  } catch (error) {
    if (error?.name !== 'AbortError') {
      setStatus('Failed to open file', true);
    }
  }
}

openSourceBtn.addEventListener('click', openSourceFile);
openSourceSaveBtn.addEventListener('click', openSourceFile);

fileInput.addEventListener('change', async (event) => {
  const [file] = event.target.files || [];
  try {
    await loadMp3File(file, null);
  } catch (error) {
    fillForm({});
    sourceFileHandle = null;
    saveBtn.disabled = true;
    saveTagsTopBtn.disabled = true;
    setStatus(error.message, true);
    event.target.value = '';
  }
});

saveBtn.addEventListener('click', async () => {
  if (!loadedFile || !loadedFileBase64 && !loadedLibraryPath) {
    setStatus('Choose an audio file first', true);
    return;
  }

  // Request write access before the first network await while the click is active.
  const sourceHandleForSave = sourceFileHandle;
  if (sourceHandleForSave && !loadedLibraryPath) {
    await requestSourceWritePermission(sourceHandleForSave);
  }

  saveBtn.disabled = true;
  saveTagsTopBtn.disabled = true;
  setStatus('Saving tags...');

  try {
    const tags = readFormTags(Boolean(loadedLibraryPath));
    if (loadedLibraryPath) {
      await saveLibraryTrack(tags);
      return;
    }

    const payload = await writeTagsToServer(loadedFileBase64, tags);
    loadedFileBase64 = payload.fileData;
    fillForm(payload.tags || tags);

    const keyValue = tagForm.elements.namedItem('key')?.value ?? '';
    const bpmValue = tagForm.elements.namedItem('bpm')?.value ?? '';
    const outputFileName = buildTaggedFileName(
      loadedFileBaseName || loadedFile.name,
      keyValue,
      bpmValue
    );

    let sourceResult = { saved: false, renamed: false };
    if (sourceFileHandle) {
      try {
        sourceResult = await writeToSourceAndRename(sourceFileHandle, payload.fileData, outputFileName);
        if (sourceResult.saved) {
          loadedFile = await sourceFileHandle.getFile();
        }
      } catch (error) {
        console.warn('Direct source save unavailable:', error);
      }
    }

    if (sourceResult.saved && sourceResult.renamed) {
      fileNameEl.textContent = `File: ${outputFileName}`;
      setStatus('Done: tags saved and the source file renamed.');
    } else {
      const mimeType = loadedFile.name.toLowerCase().endsWith('.flac') ? 'audio/flac' : (loadedFile.type || 'audio/mpeg');
      downloadBase64File(payload.fileData, outputFileName, mimeType);
      setStatus(
        sourceResult.saved
          ? `Tags saved to the source. Renamed copy downloaded as ${outputFileName} because this browser cannot rename the original.`
          : `Updated file downloaded as ${outputFileName}.`
      );
    }
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    saveBtn.disabled = false;
    saveTagsTopBtn.disabled = false;
  }
});

saveTagsTopBtn?.addEventListener('click', () => saveBtn.click());
