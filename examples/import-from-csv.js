import MP3TagManager from '../index.js';
import fs from 'fs';
import path from 'path';
import csv from 'csv-parser';

/**
 * Example: Update ID3 tags from a CSV file
 * The CSV file should have columns: filename, title, artist, album, genre, year, composer, label, comment
 * Usage: node examples/import-from-csv.js <csv-file-path> <music-directory>
 */

const csvFilePath = process.argv[2];
const musicDir = process.argv[3];

if (!csvFilePath || !musicDir) {
  console.error('Usage: node import-from-csv.js <csv-file-path> <music-directory>');
  console.error('Example: node import-from-csv.js ./Track.csv ./music');
  process.exit(1);
}

if (!fs.existsSync(csvFilePath)) {
  console.error(`❌ CSV file not found: ${csvFilePath}`);
  process.exit(1);
}

if (!fs.existsSync(musicDir)) {
  console.error(`❌ Music directory not found: ${musicDir}`);
  process.exit(1);
}

/**
 * Map CSV column names to ID3 tag names
 */
function csvRowToTags(row) {
  const tags = {};

  // Direct mappings from CSV columns to ID3 tags
  const mappings = {
    title: 'title',
    artist: 'artist',
    album: 'album',
    genre: 'genre',
    year: 'year',
    composer: 'composer',
    label: 'label',
    comment: 'comment',
  };

  Object.entries(mappings).forEach(([csvCol, tagName]) => {
    if (row[csvCol] && row[csvCol].trim()) {
      tags[tagName] = row[csvCol].trim();
    }
  });

  return tags;
}

/**
 * Find an MP3 file in the directory by filename
 */
function findMp3File(dirPath, filename) {
  const files = fs.readdirSync(dirPath);
  return files.find((file) => file.toLowerCase() === filename.toLowerCase());
}

async function main() {
  const results = [];
  let processed = 0;
  let updated = 0;
  let skipped = 0;
  let failed = 0;

  console.log(`\n📊 Importing ID3 tags from CSV`);
  console.log(`CSV File: ${csvFilePath}`);
  console.log(`Music Directory: ${musicDir}\n`);

  return new Promise((resolve, reject) => {
    fs.createReadStream(csvFilePath)
      .pipe(csv())
      .on('data', async (row) => {
        processed++;

        // Skip rows without filename or title
        if (!row.filename || !row.title) {
          skipped++;
          console.log(`⏭️  Skipped: ${row.filename || 'Unknown'} (missing required fields)`);
          return;
        }

        const mp3Filename = row.filename.trim();
        const tags = csvRowToTags(row);

        // Find the MP3 file
        const foundFile = findMp3File(musicDir, mp3Filename);

        if (!foundFile) {
          failed++;
          console.log(`❌ Not found: ${mp3Filename}`);
          results.push({
            filename: mp3Filename,
            status: 'error',
            error: 'File not found in directory',
          });
          return;
        }

        const filePath = path.join(musicDir, foundFile);

        try {
          await MP3TagManager.updateTags(filePath, tags);
          updated++;
          console.log(`✅ Updated: ${mp3Filename}`);
          console.log(`   Artist: ${tags.artist || 'N/A'}`);
          console.log(`   Title: ${tags.title || 'N/A'}`);
          console.log(`   Album: ${tags.album || 'N/A'}\n`);
          results.push({
            filename: mp3Filename,
            status: 'success',
            tags,
          });
        } catch (error) {
          failed++;
          console.error(`❌ Error updating ${mp3Filename}: ${error.message}`);
          results.push({
            filename: mp3Filename,
            status: 'error',
            error: error.message,
          });
        }
      })
      .on('end', () => {
        console.log('\n' + '='.repeat(60));
        console.log('📊 Import Summary');
        console.log('='.repeat(60));
        console.log(`Total processed: ${processed}`);
        console.log(`✅ Successfully updated: ${updated}`);
        console.log(`⏭️  Skipped: ${skipped}`);
        console.log(`❌ Failed: ${failed}`);
        console.log('='.repeat(60) + '\n');

        resolve(results);
      })
      .on('error', reject);
  });
}

main().catch((error) => {
  console.error(`❌ Fatal error: ${error.message}`);
  process.exit(1);
});
