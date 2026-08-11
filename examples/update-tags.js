import MP3TagManager from '../index.js';

/**
 * Example: Update ID3 tags in an MP3 file
 * Usage: node examples/update-tags.js <path-to-mp3-file>
 */

const filePath = process.argv[2];

if (!filePath) {
  console.error('Usage: node update-tags.js <path-to-mp3-file>');
  console.error('Example: node update-tags.js ./song.mp3');
  process.exit(1);
}

try {
  // Example tags to update
  const newTags = {
    title: 'My Awesome Song',
    artist: 'Artist Name',
    album: 'Album Title',
    albumArtist: 'Album Artist',
    year: '2024',
    genre: 'Pop',
    trackNumber: '1',
    comment: {
      language: 'eng',
      shortDescription: 'My Comment',
      actualText: 'This is a great song!',
    },
  };

  console.log(`\n📝 Updating ID3 tags for: ${filePath}\n`);
  console.log('New tags:');
  console.log(JSON.stringify(newTags, null, 2));

  await MP3TagManager.updateTags(filePath, newTags);

  console.log('\n✅ Tags updated successfully!\n');

  // Read back the updated tags
  const updatedTags = await MP3TagManager.readTags(filePath);
  const formatted = MP3TagManager.formatTags(updatedTags);

  console.log('Updated tags:');
  console.log(JSON.stringify(formatted, null, 2));
  console.log();
} catch (error) {
  console.error(`❌ Error: ${error.message}`);
  process.exit(1);
}
