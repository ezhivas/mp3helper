# Audio Helper - Quick Reference

Your Node.js MP3 ID3 Tag Manager is now ready to use!

## 🎯 What You Can Do

### 1. Read Tags from a Single MP3
```bash
npm run read -- ./path/to/song.mp3
```
Displays all ID3 tags from an MP3 file in JSON format.

### 2. Update Tags in a Single MP3
```bash
npm run update -- ./path/to/song.mp3
```
Interactive prompt to update title, artist, album, genre, track number, etc.

### 3. Batch Process a Directory
```bash
npm run batch ./path/to/music/folder
```
Reads tags from all MP3 files in a directory and displays them.

### 4. **Import Tags from CSV** ⭐ (NEW)
```bash
npm run import-csv -- ./Track.csv ./path/to/music/folder
```
Update all MP3 files using metadata from a CSV file (like your Track.csv).

### 5. Auto-Tag from Filenames
```bash
node examples/tag-from-filename.js ./path/to/music/folder
```
Automatically tags files based on filename pattern: "Artist - Title.mp3"

### 6. Interactive CLI Menu
```bash
npm start
```
Interactive menu to choose any operation above.

## 📋 CSV Import Format

Your `Track.csv` file structure:
```
filename,title,artist,album,genre,year,composer,label,comment
Song1.mp3,Track Title,Artist Name,Album Name,House,2024,Composer,Label,Notes
Song2.mp3,Another Song,Another Artist,Album 2,Deep House,2023,,Label 2,
```

The script will:
1. ✅ Read the CSV file
2. ✅ Find matching MP3 files (case-insensitive)
3. ✅ Update ID3 tags with CSV data
4. ✅ Report success/error for each file

## 🔧 API Usage in Code

```javascript
import MP3TagManager from './index.js';

// Read tags
const tags = await MP3TagManager.readTags('./song.mp3');

// Update tags
await MP3TagManager.updateTags('./song.mp3', {
  title: 'New Title',
  artist: 'Artist Name',
  album: 'Album Name'
});

// Remove tags
await MP3TagManager.removeTags('./song.mp3');

// Import from CSV (NEW!)
const results = await MP3TagManager.importFromCSV(
  './Track.csv',
  './music'
);

// Process directory with custom logic
const results = await MP3TagManager.processDirectory('./music', async (filePath) => {
  return await MP3TagManager.readTags(filePath);
});
```

## 📁 Project Files

```
audio_helper/
├── index.js                    # Main library
├── cli.js                      # Interactive CLI
├── package.json                # Dependencies: node-id3, csv-parser
├── Track.csv                   # Your CSV file
├── README.md                   # Full documentation
├── CSV_IMPORT_GUIDE.md        # CSV import details
└── examples/
    ├── read-tags.js
    ├── update-tags.js
    ├── batch-process.js
    ├── import-from-csv.js      # CSV import (NEW!)
    ├── tag-from-filename.js
    └── Track.csv              # Copy of your CSV
```

## 🚀 Installation & Setup

```bash
cd /Users/svasyle/Desktop/WORK_SCRIPTS/audio_helper
npm install
```

This installs:
- `node-id3` - ID3 tag reading/writing
- `csv-parser` - CSV file parsing

## 💡 Common Workflows

### Bulk Update from DJ Software Export
```bash
# Export playlist from Rekordbox/Serato as CSV
# Then update your local MP3 files:
npm run import-csv -- ./exported_playlist.csv ./local/music/folder
```

### Tag Everything in a Folder
```bash
# Option 1: From CSV
npm run import-csv -- ./Track.csv ./music

# Option 2: From filenames (if named "Artist - Title.mp3")
node examples/tag-from-filename.js ./music

# Option 3: Interactive menu
npm start
```

### Verify Tags Before Bulk Update
```bash
# Check current tags
npm run batch ./music

# Then update with CSV
npm run import-csv -- ./Track.csv ./music
```

## 🎵 Supported ID3 Tags

All standard ID3v2 tags are supported:
- Title, Artist, Album, Genre, Year
- Composer, Album Artist, Track Number
- Comment, Label, and more...

## ✅ Features

✅ Read ID3 tags from MP3 files
✅ Update/write ID3 tags
✅ Remove ID3 tags
✅ Batch process directories
✅ **Import tags from CSV files** (NEW!)
✅ Auto-tag from filenames
✅ Interactive CLI menu
✅ Custom API for programmatic use
✅ Error handling & detailed reporting
✅ Case-insensitive filename matching

## 📖 More Info

- See [README.md](README.md) for detailed API documentation
- See [CSV_IMPORT_GUIDE.md](CSV_IMPORT_GUIDE.md) for CSV import details
- Check [examples/](examples/) for code examples

## 🎬 Quick Start Example

```bash
# 1. Install dependencies
npm install

# 2. Try reading tags from a file
npm run read -- ~/Music/mysong.mp3

# 3. Try importing from your Track.csv
npm run import-csv -- ./Track.csv ~/Music/

# 4. Or use interactive menu
npm start
```

That's it! Your audio helper is ready to go! 🚀
