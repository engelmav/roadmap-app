# S3 Sync for Roadmap App

The roadmap app now automatically syncs your SQLite database to S3!

## Features

- **Auto-sync on changes**: Database changes are automatically uploaded to S3
- **Startup sync**: Downloads latest version from S3 when app starts
- **Debounced uploads**: Waits 2 seconds after last change to avoid spam
- **Cross-computer sync**: Run the app on multiple computers, they'll stay in sync

## S3 Bucket

- **Bucket**: `roadmap-app-sqlite-sync`
- **File**: `roadmap.db`
- **Region**: `us-east-1`

## Cost

Practically free! Even with aggressive syncing:
- **Storage**: ~$0.000023/month (1MB database)
- **Requests**: ~$0.002/month (thousands of sync operations)
- **Total**: Less than 1 penny per month

## How It Works

1. **File Watcher**: Monitors `roadmap.db` for changes
2. **Debounced Sync**: Waits 2 seconds after last change, then uploads to S3
3. **Startup Check**: Downloads from S3 if cloud version is newer
4. **Automatic**: No manual intervention needed

## Usage

Just use the roadmap app normally! Changes are synced automatically.

## Logs

Watch the console for sync status:
- 📤 Syncing database to S3...
- ✅ Database synced to S3 successfully
- 📥 Downloading database from S3...
- 👀 File watcher active

## AWS Credentials

The app uses your default AWS credentials (IAM role, AWS CLI profile, or environment variables).
