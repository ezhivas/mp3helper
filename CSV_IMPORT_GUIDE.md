# CSV Import Guide

## Overview

The audio helper script now supports importing ID3 tags directly from a CSV file. This is useful for bulk-updating metadata for your music collection.

## CSV File Format

Your CSV file should include the following columns:

| Column | ID3 Tag | Required | Example |
|--------|---------|----------|---------|
| `filename` | (matched to MP3) | ✅ | `"Song Title.mp3"` |
| `title` | title | ❌ | `"Song Name"` |
| `artist` | artist | ❌ | `"Artist Name"` |
| `album` | album | ❌ | `"Album Name"` |
| `genre` | genre | ❌ | `"House"` |
| `year` | year | ❌ | `"2024"` |
| `composer` | composer | ❌ | `"Composer Name"` |
| `label` | label | ❌ | `"Record Label"` |
| `comment` | comment | ❌ | `"Comments/Notes"` |

### CSV Example

```csv
filename,title,artist,album,genre,year,composer,label,comment
"Song1.mp3","Track Title","Artist Name","Album Name","House","2024","Composer","Label","Notes"
"Song2.mp3","Another Song","Another Artist","Album 2","Deep House","2023","","Label 2",""
```

## Usage

### Command Line

```bash
# Using npm script
npm run import-csv -- ./Track.csv ./path/to/music/folder

# Or directly with node
node examples/import-from-csv.js ./Track.csv ./path/to/music/folder
```

### In Your Code

```javascript
import MP3TagManager from './index.js';

// Import with default column mapping
const results = await MP3TagManager.importFromCSV(
  './Track.csv',
  './music'
);

// Log results
results.forEach(result => {
  console.log(`${result.filename}: ${result.status}`);
});
```

### Custom Column Mapping

If your CSV uses different column names, provide a custom mapping:

```javascript
const customMapping = {
  'Song Name': 'title',
  'Song Artist': 'artist',
  'Album Title': 'album',
  'Genre': 'genre',
  'Release Year': 'year'
};

const results = await MP3TagManager.importFromCSV(
  './Track.csv',
  './music',
  customMapping
);
```

## Result Format

The import returns an array of results:

```javascript
[
  {
    filename: "song1.mp3",
    status: "success",
    tags: {
      title: "Song Title",
      artist: "Artist Name",
      album: "Album Name",
      genre: "House",
      year: "2024"
    }
  },
  {
    filename: "song2.mp3",
    status: "error",
    error: "File not found in directory"
  },
  {
    filename: "song3.mp3",
    status: "skipped",
    reason: "No tags to update"
  }
]
```

### Status Values

- **success** - Tags were successfully updated
- **error** - An error occurred (file not found, permission denied, etc.)
- **skipped** - File was skipped (missing required data, no tags to update, etc.)

## Features

✅ **Case-insensitive filename matching** - Finds `Song.mp3` even if CSV has `song.mp3`

✅ **Flexible column mapping** - Use any column names with custom mapping

✅ **Batch processing** - Update hundreds of files at once

✅ **Error handling** - Continues processing even if individual files fail

✅ **Detailed reporting** - Get status for each file

## Example with Your Track.csv

The project includes a `Track.csv` file with your music metadata. To use it:

```bash
# Assuming your MP3 files are in ~/Music/
npm run import-csv -- ./examples/Track.csv ~/Music/

# Or with explicit paths
node examples/import-from-csv.js /path/to/Track.csv /path/to/music/folder
```

## Tips

1. **Backup first** - Always backup your MP3 files before running bulk updates
2. **Test with a small sample** - Try with a few files first to verify the mapping
3. **Export from DJ software** - Most DJ software (Rekordbox, Serato, etc.) can export playlists as CSV
4. **Column names must match exactly** - If CSV column is "Title" but you map to "title", it should work with custom mapping
5. **Empty cells are skipped** - Tags with empty CSV values won't be updated (preserving existing tags)

## Troubleshooting

**"File not found in directory"**
- Check that the filename in CSV exactly matches the actual MP3 filename (case-insensitive matching is automatic)
- Ensure the music directory path is correct

**"No tags to update"**
- All mapped CSV columns for this row were empty
- At least one tag value must be non-empty

**No output or hanging**
- Large CSV files may take time to process
- The script reads all CSV data before processing files

**Special characters in filenames**
- Works with accented characters, spaces, and most special characters
- Very rare characters might cause issues depending on your file system
