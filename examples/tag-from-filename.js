import MP3TagManager from '../index.js';
import path from 'path';

/**
 * Example: Extract tags from filename and update MP3
 * Assumes filename format: "Artist - Song Title.mp3"
 * Usage: node examples/tag-from-filename.js <directory>
 */

const dirPath = process.argv[2];

if (!dirPath) {
  console.error('Usage: node tag-from-filename.js <directory>');
  console.error('Example: node tag-from-filename.js ./music');
  process.exit(1);
}

/**
 * Parse filename into artist and title
 * Expected format: "Artist - Title.mp3"
 */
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

    // Update tags based on parsed filename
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
      console.error(`   ❌ Error: ${result.error}`);
      failed++;
    } else if (result.result?.skipped) {
      console.log(`   ⏭️  Skipped: ${result.result.reason}`);
      skipped++;
    } else if (result.result?.updated) {
      console.log(`   ✅ Updated:`);
      console.log(`      Artist: ${result.result.tags.artist || 'N/A'}`);
      console.log(`      Title: ${result.result.tags.title || 'N/A'}`);
      updated++;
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
