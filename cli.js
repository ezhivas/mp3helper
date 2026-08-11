#!/usr/bin/env node

import MP3TagManager from './index.js';
import fs from 'fs';
import path from 'path';
import readline from 'readline';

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

const showMenu = () => {
  console.log('\n🎵 MP3 ID3 Tag Manager');
  console.log('======================');
  console.log('1. Read tags from MP3');
  console.log('2. Update tags in MP3');
  console.log('3. Remove tags from MP3');
  console.log('4. Batch process directory');
  console.log('5. Exit');
  console.log('======================\n');
};

const readTagsMenu = async () => {
  const filePath = await question('Enter MP3 file path: ');

  try {
    const tags = await MP3TagManager.readTags(filePath);
    const formatted = MP3TagManager.formatTags(tags);
    console.log('\n📻 Tags:\n');
    console.log(JSON.stringify(formatted, null, 2));
  } catch (error) {
    console.error(`\n❌ Error: ${error.message}`);
  }
};

const updateTagsMenu = async () => {
  const filePath = await question('Enter MP3 file path: ');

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

  try {
    await MP3TagManager.updateTags(filePath, tags);
    console.log('\n✅ Tags updated successfully!');
  } catch (error) {
    console.error(`\n❌ Error: ${error.message}`);
  }
};

const removeTagsMenu = async () => {
  const filePath = await question('Enter MP3 file path: ');
  const confirm = await question('Are you sure? (yes/no): ');

  if (confirm.toLowerCase() === 'yes') {
    try {
      await MP3TagManager.removeTags(filePath);
      console.log('\n✅ Tags removed successfully!');
    } catch (error) {
      console.error(`\n❌ Error: ${error.message}`);
    }
  } else {
    console.log('\n❌ Operation cancelled.');
  }
};

const batchProcessMenu = async () => {
  const dirPath = await question('Enter directory path: ');

  try {
    const results = await MP3TagManager.processDirectory(dirPath, async (filePath) => {
      const tags = await MP3TagManager.readTags(filePath);
      return MP3TagManager.formatTags(tags);
    });

    console.log(`\n📂 Found ${results.length} MP3 file(s):\n`);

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
    console.log(`✅ Successfully processed ${successful}/${results.length} files`);
  } catch (error) {
    console.error(`❌ Error: ${error.message}`);
  }
};

const main = async () => {
  let running = true;

  while (running) {
    showMenu();
    const choice = await question('Enter your choice (1-5): ');

    switch (choice) {
      case '1':
        await readTagsMenu();
        break;
      case '2':
        await updateTagsMenu();
        break;
      case '3':
        await removeTagsMenu();
        break;
      case '4':
        await batchProcessMenu();
        break;
      case '5':
        console.log('\n👋 Goodbye!\n');
        running = false;
        break;
      default:
        console.log('\n❌ Invalid choice. Please enter 1-5.');
    }
  }

  rl.close();
};

// Start the CLI
main().catch(console.error);
