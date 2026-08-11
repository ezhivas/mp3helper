import MP3TagManager from '../index.js';

/**
 * Example: Read ID3 tags from an MP3 file
 * Usage: node examples/read-tags.js <path-to-mp3-file>
 */

const filePath = process.argv[2];

if (!filePath) {
  console.error('Usage: node read-tags.js <path-to-mp3-file>');
  console.error('Example: node read-tags.js ./song.mp3');
  process.exit(1);
}

try {
  const tags = await MP3TagManager.readTags(filePath);
  const formatted = MP3TagManager.formatTags(tags);

  console.log(`\n📻 ID3 Tags for: ${filePath}\n`);
  console.log(JSON.stringify(formatted, null, 2));
  console.log('\n✅ Tags read successfully!\n');
} catch (error) {
  console.error(`❌ Error: ${error.message}`);
  process.exit(1);
}
