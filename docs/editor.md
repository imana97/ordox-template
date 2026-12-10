# Editor API Documentation

The Editor API handles all editor-related endpoints for the Ordox app builder, including file operations, Expo control, package management, app configuration, and git snapshots.

**Base URL:** `/be/editor`

**Authentication:** All endpoints require the `x-api-key` header matching the app's `editorApiKey`.

---

## Expo Control

### Start Expo Server

Start the Expo development server.

```
POST /editor/expo/start
```

**Process:**
1. Check if Expo process is already running
2. If running, return error "Expo server is already running"
3. Set status to "starting"
4. Spawn `npx expo start --web --port 19007` in frontend directory
5. Attach stdout/stderr listeners for logging
6. Attach close/error event handlers
7. Wait 5 seconds for server to initialize
8. Set status to "running"
9. Return success response

**Response:**
```json
{
  "status": "started",
  "message": "Expo server started successfully"
}
```

---

### Stop Expo Server

Stop the Expo development server.

```
POST /editor/expo/stop
```

**Process:**
1. Check if Expo process exists
2. If not running, set status to "stopped" and return
3. Set status to "stopping"
4. Send SIGTERM signal to process
5. Wait 3 seconds for graceful shutdown
6. If still running, send SIGKILL signal
7. Set process to null
8. Set status to "stopped"
9. Return success response

**Response:**
```json
{
  "status": "stopped",
  "message": "Expo server stopped successfully"
}
```

---

### Restart Expo Server

Restart the Expo development server.

```
POST /editor/expo/restart
```

**Process:**
1. Call stop Expo server (steps above)
2. Wait 1 second
3. Call start Expo server (steps above)
4. Return success response

**Response:**
```json
{
  "status": "restarted",
  "message": "Expo server restarted successfully"
}
```

---

### Get Expo Status

Get the current status of the Expo development server.

```
GET /editor/expo/status
```

**Process:**
1. Read current expoStatus variable
2. Check if expoProcess is not null
3. Get process PID if running
4. Return status object

**Response:**
```json
{
  "status": "running",
  "running": true,
  "pid": 12345
}
```

**Status values:** `stopped`, `starting`, `running`, `stopping`, `error`

---

### Build Production App

Build the Expo app for production web deployment.

```
POST /editor/publish
```

**Process:**
1. Check if build is already in progress
2. If yes, return 409 error "Build already in progress"
3. Set isBuildInProgress to true
4. Stop Expo dev server
5. Check if `dist/` folder exists
6. If exists, backup to `dist.backup/`
7. Run `npx expo export --platform web`
8. Verify `dist/` folder was created
9. If build failed, restore from `dist.backup/`
10. Remove backup on success
11. Restart Expo dev server
12. Set isBuildInProgress to false
13. Return success response

**Response:**
```json
{
  "status": "success",
  "message": "Production build completed successfully",
  "buildPath": "/dist"
}
```

---

### Get Build Status

Check if a production build is in progress.

```
GET /editor/publish/status
```

**Process:**
1. Read isBuildInProgress variable
2. Return status object

**Response:**
```json
{
  "building": false
}
```

---

## File Operations

All file operations are **restricted to the `src/` directory** for security.

### List Files

List files and directories in the frontend folder.

```
GET /editor/files?path=src/screens
```

**Process:**
1. Get path from query parameter (default: "")
2. Join path with frontend directory
3. Validate path is within frontend directory
4. Get file stats for the path
5. If directory, read all items
6. For each item, get stats (name, path, type, size, modified)
7. Return items array

**Response:**
```json
{
  "items": [
    {
      "name": "HomeScreen.tsx",
      "path": "src/screens/HomeScreen.tsx",
      "type": "file",
      "size": 2048,
      "modified": "2025-01-15T10:30:00.000Z"
    }
  ]
}
```

---

### Read File

Read the content of a file.

```
GET /editor/file?path=src/screens/HomeScreen.tsx
```

**Process:**
1. Get path from query parameter
2. Validate path starts with "src/"
3. Join path with frontend directory
4. Verify resolved path is within src/ directory (prevent traversal)
5. Read file content as UTF-8
6. Return path and content

**Response:**
```json
{
  "path": "src/screens/HomeScreen.tsx",
  "content": "import React from 'react';\n..."
}
```

---

### Create/Update File

Create or update a file.

```
POST /editor/file
```

**Process:**
1. Get path and content from request body
2. Validate content is provided
3. Validate path starts with "src/"
4. Join path with frontend directory
5. Verify resolved path is within src/ directory
6. Create parent directories if needed (ensureDir)
7. Write content to file as UTF-8
8. Return success response

**Request Body:**
```json
{
  "path": "src/screens/NewScreen.tsx",
  "content": "import React from 'react';\n..."
}
```

**Response:**
```json
{
  "success": true,
  "path": "src/screens/NewScreen.tsx",
  "message": "File saved successfully. Manual browser refresh required to see changes."
}
```

---

### Delete File

Delete a file.

```
DELETE /editor/file
```

**Process:**
1. Get path from request body
2. Validate path starts with "src/"
3. Join path with frontend directory
4. Verify resolved path is within src/ directory
5. Remove file
6. Return success response

**Request Body:**
```json
{
  "path": "src/screens/OldScreen.tsx"
}
```

**Response:**
```json
{
  "success": true,
  "message": "File deleted successfully"
}
```

---

### Batch Create/Update Files

Create or update multiple files in a single request.

```
POST /editor/files/batch
```

**Process:**
1. Get files array from request body
2. Validate files is non-empty array
3. Initialize results and errors arrays
4. For each file in array:
   - Validate path and content exist
   - Validate path starts with "src/"
   - Join path with frontend directory
   - Verify resolved path is within src/ directory
   - Create parent directories if needed
   - Write content to file
   - Add to results or errors array
5. If all files failed, return 400 error
6. Return success with partial errors if applicable

**Request Body:**
```json
{
  "files": [
    { "path": "src/screens/Screen1.tsx", "content": "..." },
    { "path": "src/screens/Screen2.tsx", "content": "..." }
  ]
}
```

**Response:**
```json
{
  "success": true,
  "message": "Successfully wrote 2 of 2 files",
  "filesWritten": 2,
  "paths": ["src/screens/Screen1.tsx", "src/screens/Screen2.tsx"]
}
```

---

### Create Directory

Create a new directory.

```
POST /editor/directory
```

**Process:**
1. Get path from request body
2. Validate path starts with "src/"
3. Join path with frontend directory
4. Verify resolved path is within src/ directory
5. Create directory and all parent directories (ensureDir)
6. Return success response

**Request Body:**
```json
{
  "path": "src/components/new-folder"
}
```

**Response:**
```json
{
  "success": true,
  "message": "Directory created successfully"
}
```

---

### Delete Directory

Delete a directory and its contents.

```
DELETE /editor/directory
```

**Process:**
1. Get path from request body
2. Validate path starts with "src/"
3. Join path with frontend directory
4. Verify resolved path is within src/ directory
5. Remove directory recursively
6. Return success response

**Request Body:**
```json
{
  "path": "src/components/old-folder"
}
```

**Response:**
```json
{
  "success": true,
  "message": "Directory deleted successfully"
}
```

---

## App Configuration

### Get App Configuration

Get the `app.json` configuration.

```
GET /editor/app-config
```

**Process:**
1. Build path to app.json in frontend directory
2. Read file content as UTF-8
3. Parse JSON content
4. Return parsed config object

**Response:**
```json
{
  "content": {
    "expo": {
      "name": "My App",
      "slug": "my-app",
      "version": "1.0.0"
    }
  }
}
```

---

### Update App Configuration

Update the `app.json` configuration.

```
POST /editor/app-config
```

**Process:**
1. Get config from request body
2. Validate config is provided
3. Build path to app.json in frontend directory
4. Stringify config with 2-space indentation
5. Write to app.json file
6. Check if Expo process is running
7. If running, restart Expo server
8. Return success response

**Request Body:**
```json
{
  "config": {
    "expo": {
      "name": "Updated App Name",
      "slug": "my-app",
      "version": "1.0.1"
    }
  }
}
```

**Response:**
```json
{
  "success": true,
  "message": "App config updated and Expo restarted"
}
```

---

## Package Management

### List Packages

List installed npm packages.

```
GET /editor/packages
```

**Process:**
1. Build path to package.json in frontend directory
2. Read file content as UTF-8
3. Parse JSON content
4. Extract dependencies object (default: {})
5. Extract devDependencies object (default: {})
6. Return both objects

**Response:**
```json
{
  "dependencies": {
    "react": "19.1.0",
    "react-native": "0.81.5"
  },
  "devDependencies": {
    "typescript": "~5.9.2"
  }
}
```

---

### Install Package

Install a package using `npx expo install` (handles both Expo and npm packages correctly).

```
POST /editor/package/install
```

**Process:**
1. Get package name and dev flag from request body
2. Validate package name is provided
3. Check if Expo server is running, save state
4. If running, stop Expo server
5. Run `npx expo install {package}` (adds `-- --save-dev` if dev flag is true)
6. Capture stdout and stderr output
7. Wait for process to complete
8. If Expo was running, restart Expo server (regardless of install success/failure)
9. Return install result (success or error)

**Why `npx expo install`?**
- Automatically resolves compatible versions for Expo packages
- Handles peer dependencies correctly
- Falls back to npm install for non-Expo packages

**Request Body:**
```json
{
  "package": "lodash",
  "dev": false
}
```

**Response:**
```json
{
  "success": true,
  "message": "Package lodash installed successfully",
  "output": "..."
}
```

---

### Remove Package

Remove a package.

```
DELETE /editor/package/remove
```

**Process:**
1. Get package name from request body
2. Validate package name is provided
3. Check if Expo server is running, save state
4. If running, stop Expo server
5. Run `npm uninstall {package}`
6. Capture stdout and stderr output
7. Wait for process to complete
8. If Expo was running, restart Expo server (regardless of uninstall success/failure)
9. Return uninstall result (success or error)

**Request Body:**
```json
{
  "package": "lodash"
}
```

**Response:**
```json
{
  "success": true,
  "message": "Package lodash removed successfully",
  "output": "..."
}
```

---

## Git Snapshots

### Create Snapshot

Create a git snapshot (commit) of the current state.

```
POST /editor/snapshot/create
```

**Process:**
1. Get message and author from request body
2. Validate message is provided
3. Ensure git repo exists (init if needed)
4. Configure safe.directory for Docker
5. Escape message for shell (quotes, newlines)
6. Build author flag if provided
7. Stage all changes with `git add -A`
8. Check if there are staged changes with `git status --porcelain`
9. If no changes, create empty commit with --allow-empty
10. If changes exist, create normal commit
11. Get commit hash with `git rev-parse HEAD`
12. Return success with snapshot details

**Request Body:**
```json
{
  "message": "Added new home screen",
  "author": "John Doe <john@example.com>"
}
```

**Response:**
```json
{
  "success": true,
  "message": "Snapshot created successfully",
  "snapshot": {
    "hash": "abc123def456...",
    "message": "Added new home screen",
    "author": "John Doe <john@example.com>",
    "timestamp": "2025-01-15T10:30:00.000Z"
  }
}
```

---

### List Snapshots

List git snapshots with pagination.

```
GET /editor/snapshots?limit=50&offset=0
```

**Process:**
1. Get limit (default: 50) and offset (default: 0) from query
2. Ensure git repo exists
3. Run `git log` with format "%H|%an|%ae|%at|%s" (hash, author, email, timestamp, subject)
4. Apply --skip and -n flags for pagination
5. If no output, return empty array
6. Split output by newlines
7. Parse each line into snapshot object
8. Convert Unix timestamp to ISO string
9. Get total commit count with `git rev-list --count HEAD`
10. Return snapshots array with pagination info

**Response:**
```json
{
  "snapshots": [
    {
      "hash": "abc123def456789...",
      "shortHash": "abc123d",
      "author": "John Doe",
      "email": "john@example.com",
      "timestamp": "2025-01-15T10:30:00.000Z",
      "message": "Added new home screen"
    }
  ],
  "total": 25,
  "limit": 50,
  "offset": 0
}
```

---

### Revert to Snapshot

Revert to a previous snapshot.

```
POST /editor/snapshot/revert
```

**Process:**
1. Get hash and hard flag (default: false) from request body
2. Validate hash is provided
3. Ensure git repo exists
4. Verify commit exists with `git cat-file -t {hash}`
5. If not a commit, return 404 error
6. Stage all current changes with `git add -A`
7. Create auto-backup commit (allow empty)
8. If hard revert:
   - Run `git reset --hard {hash}`
9. If soft revert:
   - Run `git reset --soft {hash}`
   - Run `git reset HEAD .` to unstage files
10. Get snapshot info with `git log -1`
11. Check if Expo is running
12. If running, restart Expo server
13. Return success with snapshot details

**Request Body:**
```json
{
  "hash": "abc123def456789...",
  "hard": false
}
```

**Response:**
```json
{
  "success": true,
  "message": "Reverted to snapshot successfully",
  "snapshot": {
    "hash": "abc123def456789...",
    "shortHash": "abc123d",
    "author": "John Doe",
    "email": "john@example.com",
    "timestamp": "2025-01-15T10:30:00.000Z",
    "message": "Added new home screen"
  },
  "restarted": true
}
```

---

### Set Git Remote

Set or update the git remote URL.

```
POST /editor/git/remote
```

**Process:**
1. Get URL from request body
2. Validate URL is provided
3. Ensure git repo exists
4. Try `git remote get-url origin` to check if remote exists
5. If remote exists:
   - Run `git remote set-url origin "{url}"`
6. If remote doesn't exist:
   - Run `git remote add origin "{url}"`
7. Return success with remote info

**Request Body:**
```json
{
  "url": "https://github.com/username/repo.git"
}
```

**Response:**
```json
{
  "success": true,
  "message": "Remote URL updated successfully",
  "remote": "origin",
  "url": "https://github.com/username/repo.git"
}
```

---

### Push to Remote

Push current state to remote "ordox" branch.

```
POST /editor/git/push
```

**Process:**
1. Get token from request body
2. Validate token is provided
3. Ensure git repo exists
4. Get remote URL with `git remote get-url origin`
5. If no remote configured, return 400 error
6. Validate URL starts with "https://"
7. Inject token into URL: replace "https://" with "https://{token}@"
8. Stage all changes with `git add -A`
9. Check for uncommitted changes with `git status --porcelain`
10. If changes exist, create auto-commit
11. Try normal push: `git push "{authenticatedUrl}" HEAD:ordox`
12. If push fails (rejected):
    - Try force push: `git push --force "{authenticatedUrl}" HEAD:ordox`
    - Set forced flag to true
13. If both fail, return 500 error
14. Return success with branch and forced flag

**Request Body:**
```json
{
  "token": "ghp_xxxxxxxxxxxx"
}
```

**Response:**
```json
{
  "success": true,
  "message": "Pushed to ordox branch successfully",
  "branch": "ordox",
  "output": "To https://github.com/...",
  "forced": false
}
```

---

## Parse Cloud Code

### Read Cloud Code

Read the Parse Cloud Code `main.js` file.

```
GET /editor/cloud-code
```

**Process:**
1. Build path to backend/cloud/main.js
2. Read file content as UTF-8
3. Return content and path

**Response:**
```json
{
  "content": "Parse.Cloud.define('hello', ...",
  "path": "backend/cloud/main.js"
}
```

---

### Update Cloud Code

Update the Parse Cloud Code file with syntax validation.

```
POST /editor/cloud-code
```

**Process:**
1. Get content from request body
2. Validate content is provided
3. Validate JavaScript syntax using Node's VM module
4. Create new vm.Script(content) to check syntax
5. If syntax error, return 400 with error details
6. Backup current file to main.js.backup
7. Write new content to main.js
8. Return success with restart note

**Request Body:**
```json
{
  "content": "Parse.Cloud.define('hello', (request) => {\n  return 'Hello!';\n});"
}
```

**Response:**
```json
{
  "success": true,
  "message": "Cloud code updated successfully.",
  "requiresRestart": true,
  "note": "You must manually restart the backend server for changes to take effect."
}
```

**Error (syntax error):**
```json
{
  "error": "JavaScript syntax error",
  "syntaxError": "Unexpected token )",
  "line": 5,
  "column": 10
}
```

---

## Assets Management

Manage app branding assets in `assets/images/` directory.

**Allowed file types:** `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`

### List Assets

List all asset files.

```
GET /editor/assets
```

**Process:**
1. Build path to assets/images directory
2. Read all files in directory
3. Filter to allowed image extensions
4. For each file:
   - Get file stats (size, modified time)
   - Extract extension
5. Return assets array

**Response:**
```json
{
  "assets": [
    {
      "filename": "icon.png",
      "size": 15360,
      "modified": "2025-01-15T10:30:00.000Z",
      "extension": ".png"
    }
  ]
}
```

---

### Get Asset

Get a specific asset file as base64.

```
GET /editor/asset?filename=icon.png
```

**Process:**
1. Get filename from query parameter
2. Validate filename (no path separators, no "..")
3. Validate file extension is allowed
4. Build full path in assets/images directory
5. Verify path doesn't escape assets directory
6. Check if file exists
7. If not exists, return 404 error
8. Read file as buffer
9. Convert buffer to base64 string
10. Get file stats for size
11. Determine MIME type from extension
12. Return filename, content, mimeType, size

**Response:**
```json
{
  "filename": "icon.png",
  "content": "iVBORw0KGgoAAAANSUhEUg...",
  "mimeType": "image/png",
  "size": 15360
}
```

---

### Upload/Update Asset

Upload or update an asset file (base64 encoded).

```
POST /editor/asset
```

**Process:**
1. Get filename and content from request body
2. Validate content is provided
3. Validate filename (no path separators, no "..")
4. Validate file extension is allowed
5. Build full path in assets/images directory
6. Verify path doesn't escape assets directory
7. Decode base64 content to buffer
8. If decode fails, return 400 error
9. Check if file already exists
10. If exists, create backup at filename.backup
11. Write buffer to file
12. Get file stats for size
13. Return success with size

**Request Body:**
```json
{
  "filename": "custom-icon.png",
  "content": "iVBORw0KGgoAAAANSUhEUg..."
}
```

**Response:**
```json
{
  "success": true,
  "filename": "custom-icon.png",
  "message": "Asset created successfully",
  "size": 15360
}
```

---

### Delete Asset

Delete an asset file.

```
DELETE /editor/asset
```

**Process:**
1. Get filename from request body
2. Validate filename (no path separators, no "..")
3. Validate file extension is allowed
4. Build full path in assets/images directory
5. Verify path doesn't escape assets directory
6. Check if file exists
7. If not exists, return 404 error
8. Create backup at filename.backup
9. Remove original file
10. Return success response

**Request Body:**
```json
{
  "filename": "custom-icon.png"
}
```

**Response:**
```json
{
  "success": true,
  "message": "Asset deleted successfully"
}
```

---

## Error Responses

All endpoints return errors in a consistent format:

```json
{
  "error": "Error message describing what went wrong"
}
```

**Common HTTP Status Codes:**

| Code | Description |
|------|-------------|
| 400 | Bad Request - Missing or invalid parameters |
| 403 | Forbidden - Access denied (path traversal, invalid file type) |
| 404 | Not Found - Resource doesn't exist |
| 409 | Conflict - Operation already in progress |
| 500 | Internal Server Error - Server-side error |

---

## Security Notes

1. **Path Restrictions:** File operations are restricted to `src/` directory. Asset operations are restricted to `assets/images/` directory.

2. **Path Traversal Protection:** All paths are validated to prevent directory traversal attacks (`../`).

3. **API Key Authentication:** All requests must include valid `x-api-key` header.

4. **Automatic Backups:** Critical operations (cloud code updates, asset updates) create `.backup` files automatically.

5. **Git Safe Directory:** Configured automatically to handle Docker ownership issues.
