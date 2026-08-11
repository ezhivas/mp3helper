#!/usr/bin/env node

import MP3TagManager from '../index.js';
import fs from 'fs';
import path from 'path';

/**
 * MP3 ID3 Tag Manager - Main Executable
 * 
 * Usage:
 *   mp3helper read <mp3-file>                    # Read tags from MP3
 *   mp3helper update <mp3-file>                  # Update tags interactively
 *   mp3helper batch <directory>                  # Batch process directory
 *   mp3helper import-csv <csv-file> <directory>  # Import tags from CSV
 *   mp3helper tag-filename <directory>           # Tag from filenames
 *   mp3helper help                               # Show help
 */

const args = process.argv.slice(2);
const command = args[0]?.toLowerCase();

/**
 * Display help message
 */
function showHelp() {
  console.log(`
╔════════════════════════════════════════════════════════════╗
║          MP3 ID3 Tag Manager - Main Executable            ║
╚════════════════════════════════════════════════════════════╝

Usage:
  mp3helper <command> [options]

Commands:
  read <mp3-file>                  Read ID3 tags from an MP3 file
  update <mp3-file>                Update tags in an MP3 file (interactive)
  batch <directory>                Batch process all MP3s in directory
  import-csv <csv> <directory>     Import tags from CSV file
  tag-filename <directory>         Auto-tag from filenames (Artist - Title.mp3)
  help                             Show this help message

Examples:
  mp3helper read ./song.mp3
  mp3helper update ./song.mp3
  mp3helper batch ./music/
  mp3helper import-csv ./Track.csv ./music/
  mp3helper tag-filename ./music/
  mp3helper help

Configuration:
  - CSV file should have columns: filename, title, artist, album, genre, year, composer, label, comment
  - Filename tagging expects format: "Artist - Title.mp3"
  - All operations support ID3v2.3 and ID3v2.4 tags
  `);
}

/**
 * Read and display tags from an MP3 file
 */
async function handleRead(filePath) {
  if (!filePath) {
    console.error('❌ Error: MP3 file path required');
    console.error('Usage: mp3helper read <mp3-file>');
    process.exit(1);
  }

  try {
    const tags = await MP3TagManager.readTags(filePath);
    const formatted = MP3TagManager.formatTags(tags);
    console.log(`\n📻 ID3 Tags: ${filePath}\n`);
    console.log(JSON.stringify(formatted, null, 2));
    console.log('\n✅ Tags read successfully!\n');
  } catch (error) {
    console.error(`❌ Error: ${error.message}`);
    process.exit(1);
  }
}

/**
 * Interactively update tags in an MP3 file
 */
async function handleUpdate(filePath) {
  if (!filePath) {
    console.error('❌ Error: MP3 file path required');
    console.error('Usage: mp3helper update <mp3-file>');
    process.exit(1);
  }

  const readline = require('readline');
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  const question = (prompt) =>
    new Promise((resolve) => {
      rl.question(prompt, (answer) => {
        resolve(answer);
      });
    });

  try {
    // Read current tags
    try {
      const currentTags = await MP3TagManager.readTags(filePath);
      const formatted = MP3TagManager.formatTags(currentTags);
      console.log('\nCurrent tags:');
      console.log(JSON.stringify(formatted, null, 2));
    } catch (error) {
      console.log('No existing tags found.');
    }

    const tags = {};
    console.log('\nEnter new tag values (press Enter to skip):');

    const title = await question('Title: ');
    if (title) tags.title = title;

    const artist = await question('Artist: ');
    if (artist) tags.artist = artist;

    const album = await question('Album: ');
    if (album) tags.album = album;

    const albumArtist = await question('Album Artist: ');
    if (albumArtist) tags.albumArtist = albumArtist;

    const year = await question('Year: ');
    if (year) tags.year = year;

    const genre = await question('Genre: ');
    if (genre) tags.genre = genre;

    const trackNumber = await question('Track Number: ');
    if (trackNumber) tags.trackNumber = trackNumber;

    const composer = await question('Composer: ');
    if (composer) tags.composer = composer;

    await MP3TagManager.updateTags(filePath, tags);
    console.log('\n✅ Tags updated successfully!\n');

    rl.close();
  } catch (error) {
    console.error(`❌ Error: ${error.message}`);
    rl.close();
    process.exit(1);
  }
}

/**
 * Batch process directory
 */
async function handleBatch(dirPath) {
  if (!dirPath) {
    console.error('❌ Error: Directory path required');
    console.error('Usage: mp3helper batch <directory>');
    process.exit(1);
  }

  try {
    console.log(`\n📂 Processing MP3 files in: ${dirPath}\n`);

    const results = await MP3TagManager.processDirectory(dirPath, async (filePath) => {
      const tags = await MP3TagManager.readTags(filePath);
      return MP3TagManager.formatTags(tags);
    });

    console.log(`Found ${results.length} MP3 file(s):\n`);

    results.forEach((result, index) => {
      console.log(`${index + 1}. ${result.file}`);
      if (result.status === 'success') {
        console.log(JSON.stringify(result.result, null, 2));
      } else {
        console.error(`   ❌ Error: ${result.error}`);
      }
      console.log();
    });

    const successful = results.filter((r) => r.status === 'success').length;
    console.log(`✅ Successfully processed ${successful}/${results.length} files\n`);
  } catch (error) {
    console.error(`❌ Error: ${error.message}`);
    process.exit(1);
  }
}

/**
 * Import tags from CSV file
 */
async function handleImportCSV(csvPath, dirPath) {
  if (!csvPath || !dirPath) {
    console.error('❌ Error: CSV file and directory path required');
    console.error('Usage: mp3helper import-csv <csv-file> <directory>');
    process.exit(1);
  }

  try {
    console.log(`\n📊 Importing ID3 tags from CSV`);
    console.log(`CSV File: ${csvPath}`);
    console.log(`Music Directory: ${dirPath}\n`);

    const results = await MP3TagManager.importFromCSV(csvPath, dirPath);

    let updated = 0;
    let skipped = 0;
    let failed = 0;

    results.forEach((result, index) => {
      console.log(`${index + 1}. ${result.filename}`);

      if (result.status === 'success') {
        updated++;
        console.log(`   ✅ Updated`);
        if (result.tags.artist) console.log(`      Artist: ${result.tags.artist}`);
        if (result.tags.title) console.log(`      Title: ${result.tags.title}`);
        if (result.tags.album) console.log(`      Album: ${result.tags.album}`);
      } else if (result.status === 'skipped') {
        skipped++;
        console.log(`   ⏭️  Skipped: ${result.reason}`);
      } else {
        failed++;
        console.error(`   ❌ Error: ${result.error}`);
      }
      console.log();
    });

    console.log('='.repeat(60));
    console.log('📊 Import Summary');
    console.log('='.repeat(60));
    console.log(`Total: ${results.length}`);
    console.log(`✅ Successfully updated: ${updated}`);
    console.log(`⏭️  Skipped: ${skipped}`);
    console.log(`❌ Failed: ${failed}`);
    console.log('='.repeat(60) + '\n');
  } catch (error) {
    console.error(`❌ Error: ${error.message}`);
    process.exit(1);
  }
}

/**
 * Tag files based on their filenames
 */
async function handleTagFilename(dirPath) {
  if (!dirPath) {
    console.error('❌ Error: Directory path required');
    console.error('Usage: mp3helper tag-filename <directory>');
    process.exit(1);
  }

  function parseFilename(filename) {
    const nameWithoutExt = path.parse(filename).name;
    const parts = nameWithoutExt.split(' - ');

    if (parts.length === 2) {
      return {
        artist: parts[0].trim(),
        title: parts[1].trim(),
      };
    }

    return null;
  }

  try {
    console.log(`\n🎵 Tagging MP3 files from filenames in: ${dirPath}\n`);

    const results = await MP3TagManager.processDirectory(dirPath, async (filePath) => {
      const filename = path.basename(filePath);
      const parsed = parseFilename(filename);

      if (!parsed) {
        return { skipped: true, reason: 'Filename format not recognized' };
      }

      await MP3TagManager.updateTags(filePath, {
        artist: parsed.artist,
        title: parsed.title,
      });

      const tags = await MP3TagManager.readTags(filePath);
      return {
        updated: true,
        tags: MP3TagManager.formatTags(tags),
      };
    });

    console.log(`Results for ${results.length} file(s):\n`);

    let updated = 0;
    let skipped = 0;
    let failed = 0;

    results.forEach((result, index) => {
      console.log(`${index + 1}. ${result.file}`);

      if (result.status === 'error') {
        failed++;
        console.error(`   ❌ Error: ${result.error}`);
      } else if (result.result?.skipped) {
        skipped++;
        console.log(`   ⏭️  Skipped: ${result.result.reason}`);
      } else if (result.result?.updated) {
        updated++;
        console.log(`   ✅ Updated:`);
        console.log(`      Artist: ${result.result.tags.artist || 'N/A'}`);
        console.log(`      Title: ${result.result.tags.title || 'N/A'}`);
      }
      console.log();
    });

    console.log(`📊 Summary:`);
    console.log(`   ✅ Updated: ${updated}`);
    console.log(`   ⏭️  Skipped: ${skipped}`);
    console.log(`   ❌ Failed: ${failed}\n`);
  } catch (error) {
    console.error(`❌ Error: ${error.message}`);
    process.exit(1);
  }
}

/**
 * Main entry point
 */
async function main() {
  if (!command || command === 'help' || command === '--help' || command === '-h') {
    showHelp();
    return;
  }

  switch (command) {
    case 'read':
      await handleRead(args[1]);
      break;

    case 'update':
      await handleUpdate(args[1]);
      break;

    case 'batch':
      await handleBatch(args[1]);
      break;

    case 'import-csv':
      await handleImportCSV(args[1], args[2]);
      break;

    case 'tag-filename':
      await handleTagFilename(args[1]);
      break;

    default:
      console.error(`❌ Unknown command: ${command}`);
      console.error('Use "mp3helper help" to see available commands.\n');
      process.exit(1);
  }
}

main().catch((error) => {
  console.error(`❌ Fatal error: ${error.message}`);
  process.exit(1);
});
