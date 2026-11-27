# Audio Helper - MP3 ID3 Tag Manager

A Node.js utility for reading and updating ID3 tags in MP3 files.

## Features

- ✅ Read ID3 tags from MP3 files
- ✅ Update/write ID3 tags
- ✅ Remove ID3 tags
- ✅ Batch process multiple MP3 files
- ✅ **Import tags from CSV files**
- ✅ Detect BPM and musical key in the browser UI
- ✅ Detect musical key with Essentia.js KeyExtractor (EDMA profile)
- ✅ Screen audio for quality/transcode indicators (PASS, SUSPICIOUS, LOW QUALITY, UNKNOWN)
- ✅ Save BPM and key to MP3/FLAC tags
- ✅ Format and display tags
- ✅ Support for ID3v2.3 and ID3v2.4

## Installation

```bash
cd audio_helper
npm install
```

## Quick Start

### Detect BPM and Key in the Web UI

Run `npm run ui`, open the local address printed in the terminal, and select an MP3 or FLAC file. Choose **Detect BPM & key** to analyze it locally in the browser; review the estimated values and save them with the other tags. DSP calculations run in a Web Worker; up to six 15-second sections spread across longer tracks are analyzed. Unclear BPM/key estimates may be omitted rather than presented as certain. Detection remains an estimate and works best with clear, rhythmically stable tracks.

### Edit Files in a Local Music Folder

In the UI, choose **Choose folder…** to open the macOS folder picker, or enter a full path (for example, `/Users/you/Music`) and choose **Open folder**. Select a track from the folder list; reading, tag updates, and optional key/BPM filename renaming are performed directly by the local Node.js server. Audio is sent to the browser only when you request BPM/key analysis.

Key detection uses Essentia.js KeyExtractor with the EDMA profile; BPM detection uses the local onset/autocorrelation implementation. Essentia.js is licensed under AGPL-3.0; review its license obligations before distributing the application.

### Analyze Audio Quality

Select a track and choose **Analyze quality** in the Tags header. The browser decodes the track and prepares up to 120 seconds from sections distributed across its duration; a Node.js worker runs `@audio/measure-lossy` against the PCM and `music-metadata` supplies container/bitrate details for files in the local library. The report screens for clipping, very low estimated/declared lossy bitrate, spectral cutoffs, upsampling, and codec artifacts. It returns PASS, SUSPICIOUS, LOW QUALITY, or UNKNOWN with evidence. These are heuristic screening labels—not an audibility test, calibrated probabilities, or proof that a file is an original master. Naturally band-limited recordings can resemble a lossy transcode.

### Read Tags from an MP3 File

```bash
npm run read -- ./path/to/song.mp3
```

### Update Tags in an MP3 File

```bash
npm run update -- ./path/to/song.mp3
```

### Batch Process a Directory

```bash
node examples/batch-process.js ./path/to/music/folder
```

### Import Tags from CSV File

```bash
npm run import-csv -- ./Track.csv ./path/to/music/folder
```

The CSV file should have columns: `filename`, `title`, `artist`, `album`, `genre`, `year`, `composer`, `label`, `comment`

## API Usage

### Import the Module

```javascript
import MP3TagManager from "./index.js";

// Read tags
const tags = await MP3TagManager.readTags("./song.mp3");
console.log(tags);

// Update tags
await MP3TagManager.updateTags("./song.mp3", {
  title: "New Title",
  artist: "Artist Name",
  album: "Album Name",
  year: "2024",
});

// Remove tags
await MP3TagManager.removeTags("./song.mp3");
```

## Supported ID3 Tags

The following common ID3 tags are supported:

- **title** - Song title
- **artist** - Artist name
- **album** - Album name
- **albumArtist** - Album artist
- **year** - Release year
- **bpm** - Beats per minute
- **initialKey** - Musical key (ID3 TKEY)
- **genre** - Music genre
- **trackNumber** - Track number
- **composer** - Composer name
- **comment** - Comments/notes

## API Reference

### `readTags(filePath)`

Reads all ID3 tags from an MP3 file.

**Parameters:**

- `filePath` (string): Path to the MP3 file

**Returns:** Promise<object> - Object containing all ID3 tags

**Example:**

```javascript
const tags = await MP3TagManager.readTags("./song.mp3");
```

### `updateTags(filePath, tags)`

Updates ID3 tags in an MP3 file.

**Parameters:**

- `filePath` (string): Path to the MP3 file
- `tags` (object): Object containing tags to update

**Returns:** Promise<boolean> - True if successful

**Example:**

```javascript
await MP3TagManager.updateTags("./song.mp3", {
  title: "Song Title",
  artist: "Artist Name",
  album: "Album Name",
  year: "2024",
  genre: "Pop",
});
```

### `removeTags(filePath)`

Removes all ID3 tags from an MP3 file.

**Parameters:**

- `filePath` (string): Path to the MP3 file

**Returns:** Promise<boolean> - True if successful

**Example:**

```javascript
await MP3TagManager.removeTags("./song.mp3");
```

### `formatTags(tags)`

Formats tags object for display (extracts common tags).

**Parameters:**

- `tags` (object): Raw tags object

**Returns:** object - Formatted tags

**Example:**

```javascript
const formatted = MP3TagManager.formatTags(tags);
console.log(formatted);
```

### `processDirectory(dirPath, callback)`

Processes all MP3 files in a directory.

**Parameters:**

- `dirPath` (string): Directory path
- `callback` (function): Async function to call for each file

**Returns:** Promise<array> - Array of results

**Example:**

```javascript
const results = await MP3TagManager.processDirectory(
  "./music",
  async (filePath) => {
    return await MP3TagManager.readTags(filePath);
  },
);
```

### `importFromCSV(csvFilePath, musicDirPath, columnMapping)`

Imports and updates ID3 tags from a CSV file.

**Parameters:**

- `csvFilePath` (string): Path to the CSV file
- `musicDirPath` (string): Directory containing MP3 files
- `columnMapping` (object, optional): Custom mapping of CSV columns to ID3 tags

**Returns:** Promise<array> - Array of results with status for each file

**Default Column Mapping:**

- CSV `title` → ID3 `title`
- CSV `artist` → ID3 `artist`
- CSV `album` → ID3 `album`
- CSV `genre` → ID3 `genre`
- CSV `year` → ID3 `year`
- CSV `composer` → ID3 `composer`
- CSV `label` → ID3 `label`
- CSV `comment` → ID3 `comment`

**Example:**

```javascript
// Using default column mapping
const results = await MP3TagManager.importFromCSV("./Track.csv", "./music");

// Using custom column mapping
const results = await MP3TagManager.importFromCSV("./Track.csv", "./music", {
  "Song Name": "title",
  "Artist Name": "artist",
  "Album Name": "album",
  "Music Genre": "genre",
  "Release Year": "year",
});

console.log(results);
// [
//   { filename: 'song.mp3', status: 'success', tags: {...} },
//   { filename: 'unknown.mp3', status: 'error', error: 'File not found' },
//   { filename: 'empty.mp3', status: 'skipped', reason: 'No tags to update' }
// ]
```

## Examples

### Example 1: Read Tags

See [examples/read-tags.js](examples/read-tags.js)

```bash
node examples/read-tags.js ./song.mp3
```

### Example 2: Update Tags

See [examples/update-tags.js](examples/update-tags.js)

```bash
node examples/update-tags.js ./song.mp3
```

### Example 3: Batch Process

See [examples/batch-process.js](examples/batch-process.js)

```bash
node examples/batch-process.js ./music-folder
```

### Example 4: Import from CSV

See [examples/import-from-csv.js](examples/import-from-csv.js)

```bash
npm run import-csv -- ./Track.csv ./music-folder
```

This script reads a CSV file and updates all matching MP3 files with ID3 tags based on the CSV data.

### Example 5: Tag from Filename

See [examples/tag-from-filename.js](examples/tag-from-filename.js)

```bash
node examples/tag-from-filename.js ./music-folder
```

This script automatically tags MP3 files based on their filenames (expected format: "Artist - Title.mp3").

## Advanced Usage

### Update Multiple Files with Custom Logic

```javascript
import MP3TagManager from "./index.js";

const results = await MP3TagManager.processDirectory(
  "./music",
  async (filePath) => {
    const tags = await MP3TagManager.readTags(filePath);

    // Custom logic: capitalize artist name
    const updatedTags = {
      ...tags,
      artist: tags.artist?.toUpperCase(),
    };

    await MP3TagManager.updateTags(filePath, updatedTags);
    return updatedTags;
  },
);
```

### Import Tags from CSV File

```javascript
import MP3TagManager from "./index.js";

// Import with default column mapping
const results = await MP3TagManager.importFromCSV("./Track.csv", "./music");

// Import with custom column mapping
const customMapping = {
  "Song Name": "title",
  "Song Artist": "artist",
  "Album Title": "album",
  Genre: "genre",
  "Year Released": "year",
};

const results = await MP3TagManager.importFromCSV(
  "./Track.csv",
  "./music",
  customMapping,
);

// Handle results
results.forEach((result) => {
  if (result.status === "success") {
    console.log(`✅ Updated: ${result.filename}`);
  } else if (result.status === "skipped") {
    console.log(`⏭️  Skipped: ${result.filename} - ${result.reason}`);
  } else {
    console.error(`❌ Error: ${result.filename} - ${result.error}`);
  }
});
```

### Error Handling

```javascript
try {
  await MP3TagManager.updateTags("./song.mp3", { title: "New Title" });
} catch (error) {
  console.error("Failed to update tags:", error.message);
}
```

## Tag Structure Details

### Comment Tag Format

Comments can include additional metadata:

```javascript
{
  comment: {
    language: 'eng',              // Language code (ISO 639-2)
    shortDescription: 'Short',    // Short description
    actualText: 'Full comment text'
  }
}
```

## Dependencies

- **node-id3** - ID3 tag reading/writing library
- **csv-parser** - CSV file parsing library

## License

MIT

## Contributing

Feel free to modify and extend this utility for your needs!
