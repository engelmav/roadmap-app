const { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand } = require('@aws-sdk/client-s3');
const fs = require('fs');
const path = require('path');

// Configure AWS SDK v3
const s3Client = new S3Client({
  region: 'us-east-1'
});

const BUCKET_NAME = 'roadmap-app-sqlite-sync';
const DB_FILE = path.join(__dirname, 'roadmap.db');
const S3_KEY = 'roadmap.db';

// Debounce function to avoid too many uploads
function debounce(func, wait) {
  let timeout;
  return function executedFunction(...args) {
    const later = () => {
      clearTimeout(timeout);
      func(...args);
    };
    clearTimeout(timeout);
    timeout = setTimeout(later, wait);
  };
}

// Upload database to S3
async function syncToS3() {
  try {
    console.log('📤 Syncing database to S3...');
    
    if (!fs.existsSync(DB_FILE)) {
      console.log('⚠️  Database file not found, skipping sync');
      return;
    }

    const dbBuffer = fs.readFileSync(DB_FILE);
    
    const command = new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: S3_KEY,
      Body: dbBuffer,
      Metadata: {
        'last-modified': new Date().toISOString(),
        'size': dbBuffer.length.toString()
      }
    });
    
    await s3Client.send(command);
    console.log('✅ Database synced to S3 successfully');
  } catch (error) {
    console.error('❌ Failed to sync to S3:', error.message);
  }
}

// Download database from S3
async function syncFromS3() {
  try {
    console.log('📥 Downloading database from S3...');
    
    const command = new GetObjectCommand({
      Bucket: BUCKET_NAME,
      Key: S3_KEY
    });
    
    const result = await s3Client.send(command);
    
    // Convert stream to buffer for v3
    const chunks = [];
    for await (const chunk of result.Body) {
      chunks.push(chunk);
    }
    const buffer = Buffer.concat(chunks);
    
    fs.writeFileSync(DB_FILE, buffer);
    console.log('✅ Database downloaded from S3 successfully');
    return true;
  } catch (error) {
    if (error.name === 'NoSuchKey') {
      console.log('ℹ️  No database found in S3, will create new one');
    } else {
      console.error('❌ Failed to download from S3:', error.message);
    }
    return false;
  }
}

// Check if S3 version is newer than local
async function checkS3Version() {
  try {
    const command = new HeadObjectCommand({
      Bucket: BUCKET_NAME,
      Key: S3_KEY
    });
    
    const head = await s3Client.send(command);
    
    if (!fs.existsSync(DB_FILE)) {
      return true; // No local file, S3 is newer
    }
    
    const localStats = fs.statSync(DB_FILE);
    const s3Modified = new Date(head.LastModified);
    const localModified = new Date(localStats.mtime);
    
    return s3Modified > localModified;
  } catch (error) {
    return false; // S3 file doesn't exist or error
  }
}

// Debounced sync function (wait 2 seconds after last change)
const debouncedSync = debounce(syncToS3, 2000);

module.exports = {
  syncToS3,
  syncFromS3,
  checkS3Version,
  debouncedSync
};
