import MP3TagManager from '../index.js';

/**
 * Example: Process multiple MP3 files in a directory
 * Usage: node examples/batch-process.js <directory-path>
 */

const dirPath = process.argv[2];

if (!dirPath) {
  console.error('Usage: node batch-process.js <directory-path>');
  console.error('Example: node batch-process.js ./music');
  process.exit(1);
}

try {
  console.log(`\n📂 Processing MP3 files in: ${dirPath}\n`);

  // Read tags from all MP3 files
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
