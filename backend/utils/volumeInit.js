// Volume Initialization Utility
// Copies template files to mounted volumes on first run

const fs = require('fs');
const path = require('path');

/**
 * Recursively copy directory contents
 */
function copyDirectorySync(src, dest) {
  if (!fs.existsSync(src)) {
    return;
  }
  
  fs.cpSync(src, dest, { recursive: true, verbatimSymlinks: true });
}

/**
 * Check if directory is empty or doesn't exist
 */
function isDirectoryEmpty(dirPath) {
  if (!fs.existsSync(dirPath)) {
    return true;
  }
  const files = fs.readdirSync(dirPath);
  return files.length === 0;
}

/**
 * Initialize persistent volumes with template files
 * Copies templates only if volumes are empty (first run)
 */
function initializeVolumes() {
  console.log('\n🔧 Initializing persistent volumes...');

  // 1. Initialize frontend volume
  const frontendDir = path.join(__dirname, '../../frontend');
  const frontendTemplateDir = path.join(__dirname, '../../frontend-template');

  if (isDirectoryEmpty(frontendDir)) {
    console.log('📁 Frontend volume is empty, copying template files...');
    if (fs.existsSync(frontendTemplateDir)) {
      copyDirectorySync(frontendTemplateDir, frontendDir);
      console.log('✓ Frontend template copied successfully');
    } else {
      console.log('⚠️  No frontend template found, creating empty directory');
      fs.mkdirSync(frontendDir, { recursive: true });
    }
  } else {
    console.log('✓ Frontend volume already initialized');
  }

  // 2. Initialize cloud code volume
  const cloudDir = path.join(__dirname, '../cloud');
  const cloudMainFile = path.join(cloudDir, 'main.js');
  const cloudTemplateDir = path.join(__dirname, '../cloud-template');

  if (!fs.existsSync(cloudMainFile)) {
    console.log('📁 Cloud code volume is empty, copying template files...');
    if (fs.existsSync(cloudTemplateDir)) {
      copyDirectorySync(cloudTemplateDir, cloudDir);
      console.log('✓ Cloud code template copied successfully');
    } else {
      // Fallback: create a minimal main.js
      console.log('⚠️  No cloud template found, creating default main.js');
      fs.mkdirSync(cloudDir, { recursive: true });
      fs.writeFileSync(cloudMainFile, `// Parse Cloud Code
// Add your cloud functions here

Parse.Cloud.define('hello', async (request) => {
  return 'Hello from Parse Cloud Code!';
});
`);
      console.log('✓ Default cloud code created');
    }
  } else {
    console.log('✓ Cloud code already exists');
  }

  console.log('✓ Volume initialization complete\n');
}

module.exports = { initializeVolumes };

