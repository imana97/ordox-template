// Editor API Router
// Handles all editor-related endpoints including file operations,
// Expo control, package management, app configuration, and git snapshots.

const express = require('express');
const path = require('path');
const { execFile, spawn } = require('child_process');
const { promisify } = require('util');
const fs = require('fs-extra');
const { git, githubRemote, githubPushEnv } = require('../utils/git');

const execFileAsync = promisify(execFile);
const router = express.Router();

// Path to frontend directory
const FRONTEND_PATH = path.join(__dirname, '../../frontend');
// Path to src directory (restricted access)
const SRC_PATH = path.join(FRONTEND_PATH, 'src');
// Path to config directory (for app configuration)
const CONFIG_PATH = path.join(FRONTEND_PATH, 'config');
// Path to assets directory (for app branding)
const ASSETS_PATH = path.join(FRONTEND_PATH, 'assets/images');
// Path to Parse Cloud Code
const CLOUD_CODE_PATH = path.join(__dirname, '../cloud/main.js');

// Expo server state
let expoProcess = null;
let expoStatus = 'stopped';
const EXPO_PORT = 19007;

// Build state
let isBuildInProgress = false;

/**
 * Validate that a path is within the allowed src/ directory
 * @param {string} relativePath - Relative path from frontend root
 * @returns {string} Full path if valid
 * @throws {Error} If path is outside src/ directory
 */
function validateSrcPath(relativePath) {
  if (typeof relativePath !== 'string' || !relativePath) {
    throw new Error('Path is required');
  }
  
  // Ensure path starts with 'src/'
  const normalizedPath = relativePath.replace(/\\/g, '/');
  if (!normalizedPath.startsWith('src/')) {
    throw new Error('Access denied: Only files in src/ directory can be modified');
  }
  
  const fullPath = path.resolve(FRONTEND_PATH, normalizedPath);
  
  // Security: Ensure the resolved path is within SRC_PATH
  if (!fullPath.startsWith(SRC_PATH + path.sep)) {
    throw new Error('Access denied: Path traversal detected');
  }
  
  return fullPath;
}

/**
 * Validate that a filename is within the assets/images directory
 * @param {string} filename - Just the filename (e.g., 'icon.png')
 * @returns {string} Full path if valid
 * @throws {Error} If filename is invalid or contains path traversal
 */
function validateAssetPath(filename) {
  if (!filename) {
    throw new Error('Filename is required');
  }
  
  // Ensure no path separators (only filename allowed)
  if (filename.includes('/') || filename.includes('\\') || filename.includes('..')) {
    throw new Error('Access denied: Only filenames are allowed, no paths');
  }
  
  // Ensure it's a valid image file
  const validExtensions = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'];
  const ext = path.extname(filename).toLowerCase();
  if (!validExtensions.includes(ext)) {
    throw new Error(`Invalid file type. Allowed: ${validExtensions.join(', ')}`);
  }
  
  const fullPath = path.join(ASSETS_PATH, filename);
  
  // Security: Ensure the resolved path is within ASSETS_PATH
  if (!fullPath.startsWith(ASSETS_PATH)) {
    throw new Error('Access denied: Path traversal detected');
  }
  
  return fullPath;
}

// Start the Expo development server
async function startExpoServer() {
  return new Promise((resolve, reject) => {
    if (expoProcess) {
      return reject(new Error('Expo server is already running'));
    }

    try {
      expoStatus = 'starting';
      
      const expoCli = path.join(FRONTEND_PATH, 'node_modules', 'expo', 'bin', 'cli');
      const child = spawn(process.execPath, [expoCli, 'start', '--web', '--port', String(EXPO_PORT)], {
        cwd: FRONTEND_PATH,
        env: {
          ...process.env,
          NODE_ENV: 'development',
          EXPO_PUBLIC_PARSE_SERVER_URL: process.env.EXPO_PUBLIC_PARSE_SERVER_URL || process.env.PARSE_SERVER_URL ||
            `http://localhost:${process.env.PORT || 3000}/be/api`,
          EXPO_PUBLIC_PARSE_APP_ID: process.env.EXPO_PUBLIC_PARSE_APP_ID || process.env.PARSE_APP_ID || 'ordox-app',
        },
      });
      expoProcess = child;

      // Stream output to console
      child.stdout.on('data', (data) => {
        const message = data.toString();
        console.log('[Expo]', message);
      });

      child.stderr.on('data', (data) => {
        const message = data.toString();
        console.error('[Expo Error]', message);
      });

      const startupTimer = setTimeout(() => {
        if (expoProcess === child) {
          expoStatus = 'running';
          resolve();
        }
      }, 5000);

      child.once('close', (code) => {
        console.log(`[Expo] Process exited with code ${code}`);
        clearTimeout(startupTimer);
        if (expoProcess === child) {
          expoStatus = 'stopped';
          expoProcess = null;
        }
        reject(new Error('Expo exited before the preview started'));
      });

      child.once('error', (error) => {
        console.error('[Expo] Error:', error);
        clearTimeout(startupTimer);
        if (expoProcess === child) {
          expoStatus = 'error';
          expoProcess = null;
        }
        reject(error);
      });
    } catch (error) {
      expoStatus = 'error';
      reject(error);
    }
  });
}

// Stop the Expo development server
async function stopExpoServer() {
  return new Promise((resolve) => {
    if (!expoProcess) {
      expoStatus = 'stopped';
      return resolve();
    }

    expoStatus = 'stopping';
    expoProcess.kill('SIGTERM');
    
    setTimeout(() => {
      if (expoProcess) {
        expoProcess.kill('SIGKILL');
      }
      expoProcess = null;
      expoStatus = 'stopped';
      resolve();
    }, 3000);
  });
}

// Restart the Expo development server
async function restartExpoServer() {
  await stopExpoServer();
  await new Promise(resolve => setTimeout(resolve, 1000));
  await startExpoServer();
}

// Check if Expo server is healthy and responding
async function checkExpoHealth(maxRetries = 5, delayMs = 2000) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      const http = require('http');
      const result = await new Promise((resolve) => {
        const req = http.get(`http://localhost:${EXPO_PORT}`, (res) => {
          resolve(res.statusCode >= 200 && res.statusCode < 500);
        });
        req.on('error', () => resolve(false));
        req.setTimeout(3000, () => {
          req.destroy();
          resolve(false);
        });
      });
      if (result) return true;
    } catch {
      // Ignore errors, will retry
    }
    if (i < maxRetries - 1) {
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  }
  return false;
}

// Repair node_modules by running npm install
async function repairNodeModules() {
  console.log('[Package] Running npm install to repair node_modules...');
  try {
    // Create env without NODE_ENV=production to include devDependencies
    const npmEnv = { ...process.env };
    delete npmEnv.NODE_ENV;
    
    await execFileAsync('npm', ['install'], { cwd: FRONTEND_PATH, timeout: 120000, env: npmEnv });
    console.log('[Package] npm install completed');
    return true;
  } catch (error) {
    console.error('[Package] npm install failed:', error.message);
    return false;
  }
}

// Initialize git repository if it doesn't exist
async function ensureGitRepo() {
  const gitDir = path.join(FRONTEND_PATH, '.git');
  const exists = await fs.pathExists(gitDir);
  
  if (!exists) {
    await git(FRONTEND_PATH, ['init']);
    await git(FRONTEND_PATH, ['config', 'user.email', 'editor@ordox.dev']);
    await git(FRONTEND_PATH, ['config', 'user.name', 'Ordox App Builder']);
    await git(FRONTEND_PATH, ['add', '-A']);
    await git(FRONTEND_PATH, ['commit', '-m', 'Initial snapshot', '--allow-empty']);
  }
}

// ==================== App Config ====================

/**
 * @api {get} /editor/parse-config Get Parse Config
 * @apiName GetParseConfig
 * @apiGroup AppConfig
 * @apiDescription Get the current Parse configuration from appConfig.ts
 * 
 * @apiSuccess {Object} config Parse configuration
 * @apiSuccess {String} config.parseServerUrl Parse Server URL
 * @apiSuccess {String} config.parseAppId Parse App ID
 * @apiSuccess {String} config.parseJsKey Parse JavaScript Key
 */
router.get('/parse-config', async (req, res) => {
  try {
    const configPath = path.join(CONFIG_PATH, 'appConfig.ts');
    const content = await fs.readFile(configPath, 'utf-8');
    
    // Parse the config values from the file
    const serverUrlMatch = content.match(/parseServerUrl:\s*['"]([^'"]*)['"]/);
    const appIdMatch = content.match(/parseAppId:\s*['"]([^'"]*)['"]/);
    const jsKeyMatch = content.match(/parseJsKey:\s*['"]([^'"]*)['"]/);
    
    res.json({
      config: {
        parseServerUrl: serverUrlMatch ? serverUrlMatch[1] : '',
        parseAppId: appIdMatch ? appIdMatch[1] : '',
        parseJsKey: jsKeyMatch ? jsKeyMatch[1] : '',
      }
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * @api {post} /editor/parse-config Set Parse Config
 * @apiName SetParseConfig
 * @apiGroup AppConfig
 * @apiDescription Update the Parse configuration in appConfig.ts (call before publish)
 * 
 * @apiBody {String} parseServerUrl Parse Server URL
 * @apiBody {String} parseAppId Parse App ID
 * @apiBody {String} [parseJsKey] Parse JavaScript Key (optional)
 * 
 * @apiSuccess {Boolean} success Success flag
 * @apiSuccess {String} message Success message
 */
router.post('/parse-config', async (req, res) => {
  try {
    const { parseServerUrl, parseAppId, parseJsKey } = req.body;
    
    if (!parseServerUrl || !parseAppId) {
      return res.status(400).json({ error: 'parseServerUrl and parseAppId are required' });
    }
    
    const configPath = path.join(CONFIG_PATH, 'appConfig.ts');
    
    const configContent = `// App Configuration
// This file is automatically updated by the editor API before publishing
// DO NOT EDIT MANUALLY - changes will be overwritten

export const APP_CONFIG = {
  // Parse Server Configuration
  parseServerUrl: '${parseServerUrl}',
  parseAppId: '${parseAppId}',
  parseJsKey: '${parseJsKey || ''}',
};
`;
    
    await fs.writeFile(configPath, configContent, 'utf-8');
    
    console.log('[Parse Config] Updated:', { parseServerUrl, parseAppId, hasJsKey: !!parseJsKey });
    
    res.json({
      success: true,
      message: 'Parse config updated successfully. Run publish to apply changes.',
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==================== Expo Control Endpoints ====================

/**
 * @api {post} /editor/expo/start Start Expo Server
 * @apiName StartExpo
 * @apiGroup ExpoControl
 * @apiDescription Start the Expo development server
 * 
 * @apiSuccess {String} status Status "started"
 * @apiSuccess {String} message Success message
 * 
 * @apiError {String} error Error message if server fails to start
 */
router.post('/expo/start', async (req, res) => {
  try {
    await startExpoServer();
    res.json({ status: 'started', message: 'Expo server started successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * @api {post} /editor/expo/stop Stop Expo Server
 * @apiName StopExpo
 * @apiGroup ExpoControl
 * @apiDescription Stop the Expo development server
 * 
 * @apiSuccess {String} status Status "stopped"
 * @apiSuccess {String} message Success message
 */
router.post('/expo/stop', async (req, res) => {
  try {
    await stopExpoServer();
    res.json({ status: 'stopped', message: 'Expo server stopped successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * @api {post} /editor/expo/restart Restart Expo Server
 * @apiName RestartExpo
 * @apiGroup ExpoControl
 * @apiDescription Restart the Expo development server
 * 
 * @apiSuccess {String} status Status "restarted"
 * @apiSuccess {String} message Success message
 */
router.post('/expo/restart', async (req, res) => {
  try {
    await restartExpoServer();
    res.json({ status: 'restarted', message: 'Expo server restarted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * @api {get} /editor/expo/status Get Expo Server Status
 * @apiName GetExpoStatus
 * @apiGroup ExpoControl
 * @apiDescription Get the current status of the Expo development server
 * 
 * @apiSuccess {String} status Current status (stopped, starting, running, stopping, error)
 * @apiSuccess {Boolean} running Whether the server is running
 * @apiSuccess {Number} pid Process ID if running, null otherwise
 */
router.get('/expo/status', (req, res) => {
  res.json({ 
    status: expoStatus,
    running: expoProcess !== null,
    pid: expoProcess?.pid || null
  });
});

/**
 * @api {post} /editor/publish Build Production App
 * @apiName PublishApp
 * @apiGroup ExpoControl
 * @apiDescription Build the Expo app for production web deployment
 * 
 * @apiBody {String} [parseServerUrl] Parse Server URL (overrides env var)
 * @apiBody {String} [parseAppId] Parse App ID (overrides env var)
 * @apiBody {String} [parseJsKey] Parse JavaScript Key (overrides env var)
 * 
 * @apiSuccess {String} status Status "success"
 * @apiSuccess {String} message Success message
 * @apiSuccess {String} buildPath Path to built files
 * 
 * @apiError {String} error Error message if build fails
 */
router.post('/publish', async (req, res) => {
  try {
    // Check if build is already in progress
    if (isBuildInProgress) {
      return res.status(409).json({ error: 'Build already in progress' });
    }

    isBuildInProgress = true;
    const distPath = path.join(FRONTEND_PATH, 'dist');
    const distBackupPath = path.join(FRONTEND_PATH, 'dist.backup');
    const shouldRestartPreview = Boolean(expoProcess);

    try {
      // Step 1: Stop Expo dev server
      console.log('[Publish] Stopping Expo dev server...');
      await stopExpoServer();

      // Step 2: Backup current dist if it exists
      const distExists = await fs.pathExists(distPath);
      if (distExists) {
        console.log('[Publish] Backing up current production build...');
        await fs.remove(distBackupPath); // Remove old backup
        await fs.move(distPath, distBackupPath);
      }

      // Step 3: Update appConfig.ts with Parse config (request body overrides env vars)
      console.log('[Publish] Setting Parse config in appConfig.ts...');
      const parseServerUrl = req.body.parseServerUrl || process.env.EXPO_PUBLIC_PARSE_SERVER_URL || process.env.PARSE_SERVER_URL;
      const parseAppId = req.body.parseAppId || process.env.EXPO_PUBLIC_PARSE_APP_ID || process.env.PARSE_APP_ID;
      const parseJsKey = req.body.parseJsKey || process.env.EXPO_PUBLIC_PARSE_JS_KEY || process.env.PARSE_JS_KEY || '';
      
      const appConfigPath = path.join(CONFIG_PATH, 'appConfig.ts');
      const appConfigContent = `// App Configuration
// This file is automatically updated by the editor API before publishing
// DO NOT EDIT MANUALLY - changes will be overwritten

export const APP_CONFIG = ${JSON.stringify({
  parseServerUrl: String(parseServerUrl || ''),
  parseAppId: String(parseAppId || ''),
  parseJsKey: String(parseJsKey || ''),
}, null, 2)};
`;
      await fs.writeFile(appConfigPath, appConfigContent, 'utf-8');
      console.log('[Publish] Parse config set:', {
        serverUrl: parseServerUrl,
        appId: parseAppId,
        hasJsKey: !!parseJsKey,
      });

      // Step 4: Build the app
      console.log('[Publish] Building production app...');
      const { stdout, stderr } = await execFileAsync('npx', ['--no-install', 'expo', 'export', '--platform', 'web'], {
        cwd: FRONTEND_PATH,
        env: { ...process.env, EXPO_PUBLIC_ORDOX_EDITOR_ORIGIN: '' },
      });

      console.log('[Publish] Build output:', stdout);
      if (stderr) {
        console.error('[Publish] Build stderr:', stderr);
      }

      // Step 5: Verify build succeeded
      const newDistExists = await fs.pathExists(distPath);
      if (!newDistExists) {
        throw new Error('Build completed but dist folder not found');
      }

      // Step 6: Remove backup on success
      if (distExists) {
        console.log('[Publish] Removing backup...');
        await fs.remove(distBackupPath);
      }

      console.log('[Publish] Build successful!');
      
      // Step 7: Restart Expo dev server
      if (shouldRestartPreview) {
        console.log('[Publish] Restarting Expo dev server...');
        await startExpoServer();
      }

      res.json({
        status: 'success',
        message: 'Production build completed successfully',
        buildPath: '/dist'
      });
    } catch (buildError) {
      console.error('[Publish] Build failed:', buildError.message);

      // Restore backup if build failed
      const backupExists = await fs.pathExists(distBackupPath);
      if (backupExists) {
        console.log('[Publish] Restoring previous build...');
        await fs.remove(distPath);
        await fs.move(distBackupPath, distPath);
      }

      if (shouldRestartPreview && !expoProcess) {
        console.log('[Publish] Restarting Expo dev server...');
        await startExpoServer();
      }

      throw buildError;
    }
  } catch (error) {
    res.status(500).json({ 
      error: error.message,
      stderr: error.stderr || undefined
    });
  } finally {
    isBuildInProgress = false;
  }
});

/**
 * @api {get} /editor/publish/status Get Build Status
 * @apiName GetBuildStatus
 * @apiGroup ExpoControl
 * @apiDescription Check if a production build is in progress
 * 
 * @apiSuccess {Boolean} building Whether a build is in progress
 */
router.get('/publish/status', (req, res) => {
  res.json({ building: isBuildInProgress });
});

/**
 * @api {post} /editor/lint Run ESLint
 * @apiName Lint
 * @apiGroup ExpoControl
 * @apiDescription Run ESLint on the frontend codebase to check for code quality issues and React Native best practices.
 * 
 * @apiBody {String} [path] Optional relative path to lint (e.g., "src/screens/HomeScreen.tsx" or "src/components/"). Defaults to entire codebase.
 * 
 * @apiSuccess {Boolean} success Whether lint passed without errors
 * @apiSuccess {String} output Lint output (warnings and info)
 * @apiSuccess {Number} errorCount Number of errors found
 * @apiSuccess {Number} warningCount Number of warnings found
 * @apiSuccess {String} [path] The path that was linted (if specific path was requested)
 * 
 * @apiError {Boolean} success false
 * @apiError {String} output Lint output including errors
 * @apiError {Number} errorCount Number of errors found
 * @apiError {Number} warningCount Number of warnings found
 */
router.post('/lint', async (req, res) => {
  try {
    const { path: targetPath } = req.body;
    
    // Build the lint command - use ESLint directly since expo lint doesn't support --format
    let lintTarget = '.';
    
    // If a specific path is provided, validate and add it
    if (targetPath) {
      // Security: ensure path doesn't escape frontend directory
      const normalizedPath = targetPath.replace(/\\/g, '/');
      if (normalizedPath.includes('..') || normalizedPath.startsWith('/') || path.isAbsolute(normalizedPath)) {
        return res.status(400).json({
          success: false,
          output: 'Invalid path: must be a relative path within the frontend directory',
          errorCount: 1,
          warningCount: 0
        });
      }
      
      // Check if path exists
      const fullPath = path.join(FRONTEND_PATH, normalizedPath);
      const exists = await fs.pathExists(fullPath);
      if (!exists) {
        return res.status(404).json({
          success: false,
          output: `Path not found: ${normalizedPath}`,
          errorCount: 1,
          warningCount: 0
        });
      }
      
      lintTarget = normalizedPath;
      console.log(`[Lint] Running ESLint on: ${normalizedPath}`);
    } else {
      console.log('[Lint] Running ESLint on entire codebase...');
    }
    
    // Use ESLint directly with JSON format (expo lint doesn't support --format)
    // Run via node directly to avoid broken npx symlinks in Docker
    const eslintJsPath = path.join(FRONTEND_PATH, 'node_modules', 'eslint', 'bin', 'eslint.js');
    const { stdout, stderr } = await execFileAsync(process.execPath, [eslintJsPath, '--format', 'json', '--', lintTarget], {
      cwd: FRONTEND_PATH,
      env: process.env,
      timeout: 60000 // 1 minute timeout
    });
    
    // Parse JSON output
    let results = [];
    let errorCount = 0;
    let warningCount = 0;
    
    try {
      results = JSON.parse(stdout);
      for (const file of results) {
        errorCount += file.errorCount || 0;
        warningCount += file.warningCount || 0;
      }
    } catch (parseError) {
      // If JSON parsing fails, return raw output
      console.log('[Lint] Could not parse JSON output, returning raw');
      return res.json({
        success: true,
        output: stdout + stderr,
        errorCount: 0,
        warningCount: 0
      });
    }
    
    // Format output for readability
    let formattedOutput = '';
    for (const file of results) {
      if (file.messages && file.messages.length > 0) {
        const relativePath = file.filePath.replace(FRONTEND_PATH + '/', '');
        formattedOutput += `\n${relativePath}:\n`;
        for (const msg of file.messages) {
          const severity = msg.severity === 2 ? 'error' : 'warning';
          formattedOutput += `  ${msg.line}:${msg.column}  ${severity}  ${msg.message}  ${msg.ruleId || ''}\n`;
        }
      }
    }
    
    if (!formattedOutput) {
      formattedOutput = 'No issues found.';
    }
    
    console.log(`[Lint] Completed: ${errorCount} errors, ${warningCount} warnings`);
    
    const response = {
      success: errorCount === 0,
      output: formattedOutput.trim(),
      errorCount,
      warningCount
    };
    if (targetPath) response.path = targetPath;
    
    res.json(response);
  } catch (error) {
    // ESLint exits with non-zero when there are errors
    const stdout = error.stdout || '';
    const stderr = error.stderr || '';
    
    let results = [];
    let errorCount = 0;
    let warningCount = 0;
    let formattedOutput = '';
    
    try {
      results = JSON.parse(stdout);
      for (const file of results) {
        errorCount += file.errorCount || 0;
        warningCount += file.warningCount || 0;
        
        if (file.messages && file.messages.length > 0) {
          const relativePath = file.filePath.replace(FRONTEND_PATH + '/', '');
          formattedOutput += `\n${relativePath}:\n`;
          for (const msg of file.messages) {
            const severity = msg.severity === 2 ? 'error' : 'warning';
            formattedOutput += `  ${msg.line}:${msg.column}  ${severity}  ${msg.message}  ${msg.ruleId || ''}\n`;
          }
        }
      }
    } catch (parseError) {
      // Return raw output if JSON parsing fails
      formattedOutput = stdout + stderr;
      errorCount = 1; // Assume at least one error since command failed
    }
    
    console.log(`[Lint] Completed with issues: ${errorCount} errors, ${warningCount} warnings`);
    
    const response = {
      success: false,
      output: formattedOutput.trim() || error.message,
      errorCount,
      warningCount
    };
    if (req.body.path) response.path = req.body.path;
    
    res.json(response);
  }
});

/**
 * @api {post} /editor/build-check Build Check (Validation Only)
 * @apiName BuildCheck
 * @apiGroup ExpoControl
 * @apiDescription Run a full Expo build to /tmp to check for compilation errors.
 * Does not affect /dist or stop the Expo dev server.
 * 
 * @apiSuccess {Boolean} success Whether build succeeded
 * @apiSuccess {String} output Build output
 * 
 * @apiError {Boolean} success false
 * @apiError {String} error Error message
 * @apiError {String} stderr Build stderr output
 */
router.post('/build-check', async (req, res) => {
  const tmpDir = '/tmp/ordox-build-check';
  
  try {
    await fs.remove(tmpDir);
    console.log('[Build Check] Running Expo build to /tmp...');
    
    const { stdout, stderr } = await execFileAsync(
      'npx', ['--no-install', 'expo', 'export', '--platform', 'web', '--output-dir', tmpDir],
      { cwd: FRONTEND_PATH, env: { ...process.env, EXPO_PUBLIC_ORDOX_EDITOR_ORIGIN: '' }, timeout: 120000 }
    );
    
    console.log('[Build Check] Build successful');
    await fs.remove(tmpDir);
    
    res.json({ success: true, output: stdout, stderr: stderr || undefined });
  } catch (error) {
    console.error('[Build Check] Build failed:', error.message);
    await fs.remove(tmpDir).catch(() => {});
    
    res.status(400).json({ 
      success: false, 
      error: error.message,
      stderr: error.stderr || undefined
    });
  }
});

// ==================== File Operations ====================

/**
 * @api {get} /editor/files List Files
 * @apiName ListFiles
 * @apiGroup FileOperations
 * @apiDescription List files and directories in the frontend folder
 * 
 * @apiQuery {String} [path] Relative path to list (default: root)
 * 
 * @apiSuccess {Object[]} items Array of file/directory objects
 * @apiSuccess {String} items.name File/directory name
 * @apiSuccess {String} items.path Relative path
 * @apiSuccess {String} items.type Type (file or directory)
 * @apiSuccess {Number} items.size Size in bytes
 * @apiSuccess {Date} items.modified Last modified date
 * 
 * @apiError {String} error Error message
 */
router.get('/files', async (req, res) => {
  try {
    const relativePath = req.query.path || '';
    const fullPath = path.join(FRONTEND_PATH, relativePath);
    
    if (!fullPath.startsWith(FRONTEND_PATH)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    
    const stats = await fs.stat(fullPath);
    
    if (stats.isDirectory()) {
      const items = await fs.readdir(fullPath);
      const itemsWithStats = await Promise.all(
        items.map(async (item) => {
          const itemPath = path.join(fullPath, item);
          const itemStats = await fs.stat(itemPath);
          return {
            name: item,
            path: path.relative(FRONTEND_PATH, itemPath),
            type: itemStats.isDirectory() ? 'directory' : 'file',
            size: itemStats.size,
            modified: itemStats.mtime
          };
        })
      );
      
      res.json({ items: itemsWithStats });
    } else {
      res.json({ 
        name: path.basename(fullPath),
        path: relativePath,
        type: 'file',
        size: stats.size,
        modified: stats.mtime
      });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * @api {get} /editor/file Read File
 * @apiName ReadFile
 * @apiGroup FileOperations
 * @apiDescription Read the content of a file (restricted to src/ directory)
 * 
 * @apiQuery {String} path Relative path to the file (must start with 'src/')
 * 
 * @apiSuccess {String} path File path
 * @apiSuccess {String} content File content
 * 
 * @apiError {String} error Error message
 */
router.get('/file', async (req, res) => {
  try {
    const relativePath = req.query.path;
    const fullPath = validateSrcPath(relativePath);
    
    const content = await fs.readFile(fullPath, 'utf-8');
    res.json({ path: relativePath, content });
  } catch (error) {
    const statusCode = error.message.includes('Access denied') ? 403 : 500;
    res.status(statusCode).json({ error: error.message });
  }
});

/**
 * @api {post} /editor/file Create/Update File
 * @apiName WriteFile
 * @apiGroup FileOperations
 * @apiDescription Create or update a file (restricted to src/ directory)
 * 
 * @apiBody {String} path Relative path to the file (must start with 'src/')
 * @apiBody {String} content File content
 * 
 * @apiSuccess {Boolean} success Success flag
 * @apiSuccess {String} path File path
 * @apiSuccess {String} message Success message
 * 
 * @apiError {String} error Error message
 */
router.post('/file', async (req, res) => {
  try {
    const { path: relativePath, content } = req.body;
    
    if (content === undefined) {
      return res.status(400).json({ error: 'Path and content are required' });
    }
    
    const fullPath = validateSrcPath(relativePath);
    
    await fs.ensureDir(path.dirname(fullPath));
    await fs.writeFile(fullPath, content, 'utf-8');
    
    res.json({ 
      success: true, 
      path: relativePath, 
      message: 'File saved successfully. Manual browser refresh required to see changes.' 
    });
  } catch (error) {
    const statusCode = error.message.includes('Access denied') ? 403 : 500;
    res.status(statusCode).json({ error: error.message });
  }
});

/**
 * @api {delete} /editor/file Delete File
 * @apiName DeleteFile
 * @apiGroup FileOperations
 * @apiDescription Delete a file (restricted to src/ directory)
 * 
 * @apiBody {String} path Relative path to the file (must start with 'src/')
 * 
 * @apiSuccess {Boolean} success Success flag
 * @apiSuccess {String} message Success message
 * 
 * @apiError {String} error Error message
 */
router.delete('/file', async (req, res) => {
  try {
    const { path: relativePath } = req.body;
    const fullPath = validateSrcPath(relativePath);
    
    await fs.remove(fullPath);
    res.json({ success: true, message: 'File deleted successfully' });
  } catch (error) {
    const statusCode = error.message.includes('Access denied') ? 403 : 500;
    res.status(statusCode).json({ error: error.message });
  }
});

/**
 * @api {post} /editor/files/batch Batch Create/Update Files
 * @apiName BatchWriteFiles
 * @apiGroup FileOperations
 * @apiDescription Create or update multiple files in a single request (restricted to src/ directory)
 * 
 * @apiBody {Object[]} files Array of file objects
 * @apiBody {String} files.path Relative path to the file (must start with 'src/')
 * @apiBody {String} files.content File content
 * 
 * @apiSuccess {Boolean} success Success flag
 * @apiSuccess {String} message Success message
 * @apiSuccess {Number} filesWritten Number of files written
 * @apiSuccess {String[]} paths Array of file paths written
 * 
 * @apiError {String} error Error message
 * @apiError {Object[]} [errors] Array of per-file errors if partial failure
 */
router.post('/files/batch', async (req, res) => {
  try {
    const { files } = req.body;
    
    if (!Array.isArray(files) || files.length === 0) {
      return res.status(400).json({ error: 'Files array is required and must not be empty' });
    }
    
    const results = [];
    const errors = [];
    
    // Process all files
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      
      try {
        if (!file.path || file.content === undefined) {
          errors.push({
            index: i,
            path: file.path || 'unknown',
            error: 'Path and content are required'
          });
          continue;
        }
        
        const fullPath = validateSrcPath(file.path);
        await fs.ensureDir(path.dirname(fullPath));
        await fs.writeFile(fullPath, file.content, 'utf-8');
        
        results.push(file.path);
      } catch (fileError) {
        errors.push({
          index: i,
          path: file.path,
          error: fileError.message
        });
      }
    }
    
    // If all files failed, return error
    if (results.length === 0) {
      return res.status(400).json({
        error: 'Failed to write any files',
        errors
      });
    }
    
    // Return success with partial errors if applicable
    const response = {
      success: true,
      message: `Successfully wrote ${results.length} of ${files.length} files`,
      filesWritten: results.length,
      paths: results
    };
    
    if (errors.length > 0) {
      response.partialFailure = true;
      response.errors = errors;
    }
    
    res.json(response);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * @api {post} /editor/directory Create Directory
 * @apiName CreateDirectory
 * @apiGroup FileOperations
 * @apiDescription Create a new directory (restricted to src/ directory)
 * 
 * @apiBody {String} path Relative path to the directory (must start with 'src/')
 * 
 * @apiSuccess {Boolean} success Success flag
 * @apiSuccess {String} message Success message
 */
router.post('/directory', async (req, res) => {
  try {
    const { path: relativePath } = req.body;
    const fullPath = validateSrcPath(relativePath);
    
    await fs.ensureDir(fullPath);
    res.json({ success: true, message: 'Directory created successfully' });
  } catch (error) {
    const statusCode = error.message.includes('Access denied') ? 403 : 500;
    res.status(statusCode).json({ error: error.message });
  }
});

/**
 * @api {delete} /editor/directory Delete Directory
 * @apiName DeleteDirectory
 * @apiGroup FileOperations
 * @apiDescription Delete a directory (restricted to src/ directory)
 * 
 * @apiBody {String} path Relative path to the directory (must start with 'src/')
 * 
 * @apiSuccess {Boolean} success Success flag
 * @apiSuccess {String} message Success message
 */
router.delete('/directory', async (req, res) => {
  try {
    const { path: relativePath } = req.body;
    const fullPath = validateSrcPath(relativePath);
    
    await fs.remove(fullPath);
    res.json({ success: true, message: 'Directory deleted successfully' });
  } catch (error) {
    const statusCode = error.message.includes('Access denied') ? 403 : 500;
    res.status(statusCode).json({ error: error.message });
  }
});

// ==================== App Configuration ====================

/**
 * @api {get} /editor/app-config Get App Configuration
 * @apiName GetAppConfig
 * @apiGroup AppConfiguration
 * @apiDescription Get the app.json configuration
 * 
 * @apiSuccess {Object} content App configuration object
 */
router.get('/app-config', async (req, res) => {
  try {
    const configPath = path.join(FRONTEND_PATH, 'app.json');
    const content = await fs.readFile(configPath, 'utf-8');
    res.json({ content: JSON.parse(content) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * @api {post} /editor/app-config Update App Configuration
 * @apiName UpdateAppConfig
 * @apiGroup AppConfiguration
 * @apiDescription Update the app.json configuration (triggers Expo restart)
 * 
 * @apiBody {Object} config New configuration object
 * 
 * @apiSuccess {Boolean} success Success flag
 * @apiSuccess {String} message Success message
 */
router.post('/app-config', async (req, res) => {
  try {
    const { config } = req.body;
    
    if (!config) {
      return res.status(400).json({ error: 'Config is required' });
    }
    
    const configPath = path.join(FRONTEND_PATH, 'app.json');
    await fs.writeFile(configPath, JSON.stringify(config, null, 2), 'utf-8');
    
    if (expoProcess) {
      await restartExpoServer();
    }
    
    res.json({ success: true, message: 'App config updated and Expo restarted' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==================== Package Management ====================

/**
 * @api {get} /editor/packages List Packages
 * @apiName ListPackages
 * @apiGroup PackageManagement
 * @apiDescription List installed npm packages
 * 
 * @apiSuccess {Object} dependencies Production dependencies
 * @apiSuccess {Object} devDependencies Development dependencies
 */
router.get('/packages', async (req, res) => {
  try {
    const packageJsonPath = path.join(FRONTEND_PATH, 'package.json');
    const content = await fs.readFile(packageJsonPath, 'utf-8');
    const packageJson = JSON.parse(content);
    
    res.json({
      dependencies: packageJson.dependencies || {},
      devDependencies: packageJson.devDependencies || {}
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * @api {post} /editor/package/install Install Package
 * @apiName InstallPackage
 * @apiGroup PackageManagement
 * @apiDescription Install a package using npx expo install (handles Expo and npm packages)
 * 
 * @apiBody {String} package Package name
 * @apiBody {Boolean} [dev=false] Install as dev dependency
 * 
 * @apiSuccess {Boolean} success Success flag
 * @apiSuccess {String} message Success message
 * @apiSuccess {String} output Installation output
 */
router.post('/package/install', async (req, res) => {
  try {
    const { package: packageName, dev } = req.body;
    
    if (typeof packageName !== 'string' || !packageName || packageName.startsWith('-')) {
      return res.status(400).json({ error: 'Package name is required' });
    }
    
    // Step 1: Stop Expo server
    const wasRunning = expoProcess !== null;
    if (wasRunning) {
      console.log('[Package] Stopping Expo server before install...');
      await stopExpoServer();
    }
    
    // Step 2: Install package using npx expo install with --legacy-peer-deps
    let installSuccess = false;
    let output = '';
    let errorOutput = '';
    
    try {
      // Build command args - expo install handles both expo and npm packages
      // Use --legacy-peer-deps to prevent npm from removing existing packages
      const args = ['--no-install', 'expo', 'install', packageName, '--', '--legacy-peer-deps'];
      if (dev) {
        args.push('--save-dev');
      }
      
      // Create env without NODE_ENV=production to preserve devDependencies
      const npmEnv = { ...process.env };
      delete npmEnv.NODE_ENV;
      
      const result = await new Promise((resolve, reject) => {
        const installProcess = spawn('npx', args, { 
          cwd: FRONTEND_PATH, 
          env: npmEnv
        });
        
        installProcess.stdout.on('data', (data) => {
          output += data.toString();
          console.log('[Package Install]', data.toString());
        });
        
        installProcess.stderr.on('data', (data) => {
          errorOutput += data.toString();
          console.error('[Package Install Error]', data.toString());
        });
        
        installProcess.on('close', (code) => {
          resolve({ code, output, errorOutput });
        });
        
        installProcess.on('error', (error) => {
          reject(error);
        });
      });
      
      installSuccess = result.code === 0;
    } catch (installError) {
      errorOutput = installError.message;
      installSuccess = false;
    }
    
    // Step 3: Restart Expo server with health check and recovery (if it was running)
    let expoHealthy = true;
    let recoveryAttempted = false;
    
    if (wasRunning) {
      console.log('[Package] Restarting Expo server after install...');
      await startExpoServer();
      
      // Wait and check if Expo is healthy
      console.log('[Package] Checking Expo health...');
      expoHealthy = await checkExpoHealth(5, 2000);
      
      if (!expoHealthy) {
        console.log('[Package] Expo failed to start, attempting recovery...');
        recoveryAttempted = true;
        
        // Stop the failed Expo process
        await stopExpoServer();
        
        // Repair node_modules
        const repaired = await repairNodeModules();
        
        if (repaired) {
          // Try starting Expo again
          console.log('[Package] Retrying Expo start after repair...');
          await startExpoServer();
          expoHealthy = await checkExpoHealth(5, 2000);
        }
      }
    }
    
    // Step 4: Return result with Expo status
    if (installSuccess) {
      const response = { 
        success: true, 
        message: `Package ${packageName} installed successfully`,
        output,
        expoStatus: expoHealthy ? 'running' : 'failed'
      };
      
      if (!expoHealthy) {
        response.warning = 'Package installed but Expo dev server failed to start. Try running repair.';
        response.recoveryAttempted = recoveryAttempted;
      }
      
      res.json(response);
    } else {
      res.status(500).json({ 
        error: 'Failed to install package', 
        details: errorOutput || output
      });
    }
  } catch (error) {
    // Make sure Expo is restarted even on unexpected errors
    if (expoStatus === 'stopped' && expoProcess === null) {
      try {
        await startExpoServer();
      } catch (startError) {
        console.error('[Package] Failed to restart Expo:', startError);
      }
    }
    res.status(500).json({ error: error.message });
  }
});

/**
 * @api {delete} /editor/package/remove Remove Package
 * @apiName RemovePackage
 * @apiGroup PackageManagement
 * @apiDescription Remove a package (stops Expo, uninstalls, restarts Expo)
 * 
 * @apiBody {String} package Package name
 * 
 * @apiSuccess {Boolean} success Success flag
 * @apiSuccess {String} message Success message
 * @apiSuccess {String} output Uninstall output
 */
router.delete('/package/remove', async (req, res) => {
  try {
    const { package: packageName } = req.body;
    
    if (typeof packageName !== 'string' || !packageName || packageName.startsWith('-')) {
      return res.status(400).json({ error: 'Package name is required' });
    }
    
    // Step 1: Stop Expo server
    const wasRunning = expoProcess !== null;
    if (wasRunning) {
      console.log('[Package] Stopping Expo server before uninstall...');
      await stopExpoServer();
    }
    
    // Step 2: Uninstall package
    let uninstallSuccess = false;
    let output = '';
    let errorOutput = '';
    
    // Create env without NODE_ENV=production to preserve devDependencies
    const npmEnv = { ...process.env };
    delete npmEnv.NODE_ENV;
    
    try {
      const result = await new Promise((resolve, reject) => {
        const uninstallProcess = spawn('npm', ['uninstall', '--', packageName], {
          cwd: FRONTEND_PATH, 
          env: npmEnv
        });
        
        uninstallProcess.stdout.on('data', (data) => {
          output += data.toString();
          console.log('[Package Uninstall]', data.toString());
        });
        
        uninstallProcess.stderr.on('data', (data) => {
          errorOutput += data.toString();
          console.error('[Package Uninstall Error]', data.toString());
        });
        
        uninstallProcess.on('close', (code) => {
          resolve({ code, output, errorOutput });
        });
        
        uninstallProcess.on('error', (error) => {
          reject(error);
        });
      });
      
      uninstallSuccess = result.code === 0;
    } catch (uninstallError) {
      errorOutput = uninstallError.message;
      uninstallSuccess = false;
    }
    
    // Step 3: Restart Expo server with health check (if it was running)
    let expoHealthy = true;
    
    if (wasRunning) {
      console.log('[Package] Restarting Expo server after uninstall...');
      await startExpoServer();
      
      // Wait and check if Expo is healthy
      console.log('[Package] Checking Expo health...');
      expoHealthy = await checkExpoHealth(5, 2000);
      
      if (!expoHealthy) {
        console.log('[Package] Expo failed to start after uninstall, attempting recovery...');
        await stopExpoServer();
        const repaired = await repairNodeModules();
        if (repaired) {
          await startExpoServer();
          expoHealthy = await checkExpoHealth(5, 2000);
        }
      }
    }
    
    // Step 4: Return result
    if (uninstallSuccess) {
      const response = { 
        success: true, 
        message: `Package ${packageName} removed successfully`,
        output,
        expoStatus: expoHealthy ? 'running' : 'failed'
      };
      
      if (!expoHealthy) {
        response.warning = 'Package removed but Expo dev server failed to start. Try running repair.';
      }
      
      res.json(response);
    } else {
      res.status(500).json({ 
        error: 'Failed to remove package', 
        details: errorOutput || output
      });
    }
  } catch (error) {
    // Make sure Expo is restarted even on unexpected errors
    if (expoStatus === 'stopped' && expoProcess === null) {
      try {
        await startExpoServer();
      } catch (startError) {
        console.error('[Package] Failed to restart Expo:', startError);
      }
    }
    res.status(500).json({ error: error.message });
  }
});

/**
 * @api {post} /editor/package/repair Repair Packages
 * @apiName RepairPackages
 * @apiGroup PackageManagement
 * @apiDescription Repair corrupted node_modules by running npm install (use after failed package installs)
 * 
 * @apiSuccess {Boolean} success Success flag
 * @apiSuccess {String} message Success message
 * @apiSuccess {Boolean} expoRunning Whether Expo is running after repair
 * 
 * @apiError {String} error Error message
 */
router.post('/package/repair', async (req, res) => {
  try {
    console.log('[Package Repair] Starting repair process...');
    
    // Step 1: Stop Expo server
    const wasRunning = expoProcess !== null;
    if (wasRunning || expoStatus !== 'stopped') {
      console.log('[Package Repair] Stopping Expo server...');
      await stopExpoServer();
    }
    
    // Step 2: Run npm install to restore all packages
    // Create env without NODE_ENV=production to include devDependencies
    const npmEnv = { ...process.env };
    delete npmEnv.NODE_ENV;
    
    console.log('[Package Repair] Running npm install...');
    const { stdout, stderr } = await execFileAsync('npm', ['install'], {
      cwd: FRONTEND_PATH, 
      timeout: 180000, // 3 minute timeout
      env: npmEnv
    });
    
    console.log('[Package Repair] npm install output:', stdout);
    if (stderr) {
      console.log('[Package Repair] npm install stderr:', stderr);
    }
    
    // Step 3: Start Expo server
    console.log('[Package Repair] Starting Expo server...');
    await startExpoServer();
    
    // Step 4: Verify Expo is healthy
    const expoHealthy = await checkExpoHealth(5, 2000);
    
    res.json({
      success: true,
      message: 'Package repair completed',
      expoRunning: expoHealthy,
      output: stdout.substring(0, 1000) // Limit output size
    });
  } catch (error) {
    console.error('[Package Repair] Failed:', error.message);
    
    // Try to restart Expo even if repair failed
    try {
      await startExpoServer();
    } catch (startError) {
      console.error('[Package Repair] Failed to restart Expo:', startError);
    }
    
    res.status(500).json({ 
      error: 'Repair failed: ' + error.message,
      stderr: error.stderr || undefined
    });
  }
});

// ==================== Git Snapshots ====================

/**
 * @api {post} /editor/snapshot/create Create Snapshot
 * @apiName CreateSnapshot
 * @apiGroup GitSnapshots
 * @apiDescription Create a git snapshot of the current state
 * 
 * @apiBody {String} message Commit message
 * @apiBody {String} [author] Commit author (format: "Name <email>")
 * 
 * @apiSuccess {Boolean} success Success flag
 * @apiSuccess {String} message Success message
 * @apiSuccess {Object} snapshot Snapshot details
 * @apiSuccess {String} snapshot.hash Full commit hash
 * @apiSuccess {String} snapshot.message Commit message
 * @apiSuccess {String} snapshot.author Author name
 * @apiSuccess {String} snapshot.timestamp ISO timestamp
 */
router.post('/snapshot/create', async (req, res) => {
  try {
    const { message, author } = req.body;
    
    if (typeof message !== 'string' || !message.trim() || (author !== undefined && typeof author !== 'string')) {
      return res.status(400).json({ error: 'A snapshot message and a valid optional author are required' });
    }
    
    await ensureGitRepo();
    
    await git(FRONTEND_PATH, ['add', '-A']);
    const commitArgs = ['commit', '--allow-empty', '-m', message];
    if (author) commitArgs.push('--author', author);
    await git(FRONTEND_PATH, commitArgs);

    const hashResult = await git(FRONTEND_PATH, ['rev-parse', 'HEAD']);
    const hash = hashResult.stdout.trim();
    
    res.json({ 
      success: true, 
      message: 'Snapshot created successfully',
      snapshot: {
        hash,
        message,
        author: author || 'Ordox App Builder',
        timestamp: new Date().toISOString()
      }
    });
  } catch {
    res.status(500).json({ error: 'Could not create the snapshot' });
  }
});

/**
 * @api {get} /editor/snapshots List Snapshots
 * @apiName ListSnapshots
 * @apiGroup GitSnapshots
 * @apiDescription List git snapshots with pagination
 * 
 * @apiQuery {Number} [limit=50] Number of snapshots to return
 * @apiQuery {Number} [offset=0] Number of snapshots to skip
 * 
 * @apiSuccess {Object[]} snapshots Array of snapshot objects
 * @apiSuccess {String} snapshots.hash Full commit hash
 * @apiSuccess {String} snapshots.shortHash Short commit hash (7 chars)
 * @apiSuccess {String} snapshots.author Author name
 * @apiSuccess {String} snapshots.email Author email
 * @apiSuccess {String} snapshots.timestamp ISO timestamp
 * @apiSuccess {String} snapshots.message Commit message
 * @apiSuccess {Number} total Total number of snapshots
 * @apiSuccess {Number} limit Requested limit
 * @apiSuccess {Number} offset Requested offset
 */
router.get('/snapshots', async (req, res) => {
  try {
    const limit = Number(req.query.limit ?? 50);
    const offset = Number(req.query.offset ?? 0);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000 || !Number.isSafeInteger(offset) || offset < 0) {
      return res.status(400).json({ error: 'Expected a limit of 1–1000 and a nonnegative offset' });
    }
    
    await ensureGitRepo();
    
    const result = await git(FRONTEND_PATH, [
      'log', '--format=%H%x00%an%x00%ae%x00%at%x00%s', `--skip=${offset}`, '-n', String(limit),
    ]);
    
    if (!result.stdout.trim()) {
      return res.json({ snapshots: [], total: 0 });
    }
    
    const snapshots = result.stdout
      .split('\n')
      .filter(line => line.trim())
      .map(line => {
        const [hash, author, email, timestamp, message] = line.split('\0');
        return {
          hash,
          shortHash: hash.substring(0, 7),
          author,
          email,
          timestamp: new Date(parseInt(timestamp) * 1000).toISOString(),
          message
        };
      });
    
    const countResult = await git(FRONTEND_PATH, ['rev-list', '--count', 'HEAD']);
    const total = parseInt(countResult.stdout.trim());
    
    res.json({ 
      snapshots,
      total,
      limit,
      offset
    });
  } catch {
    res.status(500).json({ error: 'Could not list snapshots' });
  }
});

/**
 * @api {post} /editor/snapshot/revert Revert to Snapshot
 * @apiName RevertSnapshot
 * @apiGroup GitSnapshots
 * @apiDescription Revert to a previous snapshot (triggers Expo restart)
 * 
 * @apiBody {String} hash Commit hash to revert to
 * @apiBody {Boolean} [hard=false] Hard reset (discards changes) or soft reset (keeps changes)
 * 
 * @apiSuccess {Boolean} success Success flag
 * @apiSuccess {String} message Success message
 * @apiSuccess {Object} snapshot Snapshot details
 * @apiSuccess {Boolean} restarted Whether Expo was restarted
 */
router.post('/snapshot/revert', async (req, res) => {
  try {
    const { hash, hard = false } = req.body;
    
    if (typeof hash !== 'string' || !/^[a-f\d]{7,64}$/i.test(hash) || typeof hard !== 'boolean') {
      return res.status(400).json({ error: 'A valid snapshot hash and a boolean reset option are required' });
    }
    
    await ensureGitRepo();
    
    let target;
    try {
      const result = await git(FRONTEND_PATH, ['rev-parse', '--verify', `${hash}^{commit}`]);
      target = result.stdout.trim();
    } catch {
      return res.status(404).json({ error: 'Snapshot not found' });
    }
    
    await git(FRONTEND_PATH, ['add', '-A']);
    await git(FRONTEND_PATH, ['commit', '-m', 'Auto-backup before revert', '--allow-empty']);
    
    if (hard) {
      await git(FRONTEND_PATH, ['reset', '--hard', target]);
    } else {
      await git(FRONTEND_PATH, ['reset', '--soft', target]);
      await git(FRONTEND_PATH, ['reset', 'HEAD', '--', '.']);
    }
    
    const infoResult = await git(FRONTEND_PATH, ['log', '-1', '--format=%H%x00%an%x00%ae%x00%at%x00%s', target]);
    const [commitHash, author, email, timestamp, message] = infoResult.stdout.split('\0');
    
    if (expoProcess) {
      await restartExpoServer();
    }
    
    res.json({ 
      success: true, 
      message: 'Reverted to snapshot successfully',
      snapshot: {
        hash: commitHash,
        shortHash: commitHash.substring(0, 7),
        author,
        email,
        timestamp: new Date(parseInt(timestamp) * 1000).toISOString(),
        message
      },
      restarted: expoProcess !== null
    });
  } catch {
    res.status(500).json({ error: 'Could not revert to the snapshot' });
  }
});

/**
 * @api {post} /editor/git/remote Set Git Remote
 * @apiName SetGitRemote
 * @apiGroup GitSnapshots
 * @apiDescription Set or update the git remote URL
 * 
 * @apiBody {String} url Git remote URL (e.g., https://github.com/user/repo.git)
 * 
 * @apiSuccess {Boolean} success Success flag
 * @apiSuccess {String} message Success message
 * @apiSuccess {String} remote Remote name ("origin")
 * @apiSuccess {String} url Remote URL
 * 
 * @apiError {String} error Error message
 */
router.post('/git/remote', async (req, res) => {
  const url = githubRemote(req.body.url);
  if (!url) {
    return res.status(400).json({ error: 'Enter an HTTPS github.com repository URL without credentials' });
  }

  try {
    await ensureGitRepo();
    const remotes = await git(FRONTEND_PATH, ['remote']);
    const remoteExists = remotes.stdout.split(/\s+/).includes('origin');
    const operation = remoteExists ? 'set-url' : 'add';
    await git(FRONTEND_PATH, ['remote', operation, 'origin', url]);

    res.json({
      success: true,
      message: remoteExists ? 'Remote URL updated successfully' : 'Remote added successfully',
      remote: 'origin',
      url,
    });
  } catch {
    res.status(500).json({ error: 'Could not configure the Git remote' });
  }
});

/**
 * @api {post} /editor/git/push Push to Remote
 * @apiName PushToRemote
 * @apiGroup GitSnapshots
 * @apiDescription Push the current state to the remote ordox branch as a fast-forward update.
 *
 * @apiBody {String} token GitHub personal access token
 *
 * @apiSuccess {Boolean} success Success flag
 * @apiSuccess {String} message Success message
 * @apiSuccess {String} branch Branch name ("ordox")
 * @apiSuccess {Boolean} forced Whether force push was used
 * @apiError {String} error Error message
 */
router.post('/git/push', async (req, res) => {
  const { token } = req.body;
  if (typeof token !== 'string' || !/^[a-z0-9_]{1,512}$/i.test(token)) {
    return res.status(400).json({ error: 'A valid GitHub token is required' });
  }

  try {
    await ensureGitRepo();

    let remoteUrl;
    try {
      const result = await git(FRONTEND_PATH, ['remote', 'get-url', 'origin']);
      remoteUrl = githubRemote(result.stdout.trim());
    } catch {
      return res.status(400).json({ error: 'Configure a GitHub remote first' });
    }
    if (!remoteUrl) {
      return res.status(400).json({ error: 'The configured remote must be an HTTPS github.com repository' });
    }

    await git(FRONTEND_PATH, ['add', '-A']);
    const status = await git(FRONTEND_PATH, ['status', '--porcelain']);
    if (status.stdout.trim()) {
      await git(FRONTEND_PATH, ['commit', '-m', 'Auto-commit before push to ordox']);
    }

    try {
      await git(FRONTEND_PATH, [
        'push', '--porcelain', '--', remoteUrl, 'HEAD:refs/heads/ordox',
      ], githubPushEnv(token));
    } catch (error) {
      if (/\[rejected\].*\((?:non-fast-forward|fetch first)\)/.test(error.stdout || '')) {
        return res.status(409).json({ error: 'The remote ordox branch has divergent changes. Reconcile them before pushing.' });
      }
      return res.status(502).json({ error: 'GitHub push failed. Check repository access and the supplied token.' });
    }

    res.json({
      success: true,
      message: 'Pushed to ordox branch successfully',
      branch: 'ordox',
      forced: false,
    });
  } catch {
    res.status(500).json({ error: 'Could not prepare the app for GitHub push' });
  }
});

// ==================== Parse Cloud Code ====================

/**
 * @api {get} /editor/cloud-code Read Cloud Code
 * @apiName ReadCloudCode
 * @apiGroup ParseCloudCode
 * @apiDescription Read the Parse Cloud Code main.js file
 * 
 * @apiSuccess {String} content Cloud code file content
 * @apiSuccess {String} path File path
 * 
 * @apiError {String} error Error message
 */
router.get('/cloud-code', async (req, res) => {
  try {
    const content = await fs.readFile(CLOUD_CODE_PATH, 'utf-8');
    res.json({ 
      content,
      path: 'backend/cloud/main.js'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * @api {post} /editor/cloud-code Update Cloud Code
 * @apiName UpdateCloudCode
 * @apiGroup ParseCloudCode
 * @apiDescription Update the Parse Cloud Code main.js file with syntax validation
 * 
 * @apiBody {String} content New cloud code content
 * 
 * @apiSuccess {Boolean} success Success flag
 * @apiSuccess {String} message Success message
 * @apiSuccess {Boolean} requiresRestart Whether manual server restart is required
 * @apiSuccess {String} note Note about manual restart requirement
 * 
 * @apiError {String} error Error message
 * @apiError {String} [syntaxError] Syntax validation error details
 */
router.post('/cloud-code', async (req, res) => {
  try {
    const { content } = req.body;
    
    if (content === undefined) {
      return res.status(400).json({ error: 'Content is required' });
    }
    
    // Validate JavaScript syntax
    try {
      // Use Node's VM module to check syntax without executing
      const vm = require('vm');
      new vm.Script(content);
    } catch (syntaxError) {
      return res.status(400).json({ 
        error: 'JavaScript syntax error',
        syntaxError: syntaxError.message,
        line: syntaxError.lineNumber,
        column: syntaxError.columnNumber
      });
    }
    
    // Backup current file before updating
    const backupPath = `${CLOUD_CODE_PATH}.backup`;
    await fs.copy(CLOUD_CODE_PATH, backupPath);
    
    // Write the new content
    await fs.writeFile(CLOUD_CODE_PATH, content, 'utf-8');
    
    res.json({ 
      success: true,
      message: 'Cloud code updated successfully.',
      requiresRestart: true,
      note: 'You must manually restart the backend server for changes to take effect.'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==================== Assets Management ====================

/**
 * @api {get} /editor/assets List Asset Files
 * @apiName ListAssets
 * @apiGroup AssetsManagement
 * @apiDescription List all files in the assets/images directory
 * 
 * @apiSuccess {Object[]} assets Array of asset file objects
 * @apiSuccess {String} assets.filename File name
 * @apiSuccess {Number} assets.size File size in bytes
 * @apiSuccess {Date} assets.modified Last modified date
 * @apiSuccess {String} assets.extension File extension
 * 
 * @apiError {String} error Error message
 */
router.get('/assets', async (req, res) => {
  try {
    const files = await fs.readdir(ASSETS_PATH);
    
    const assets = await Promise.all(
      files
        .filter(file => {
          const ext = path.extname(file).toLowerCase();
          return ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'].includes(ext);
        })
        .map(async (file) => {
          const filePath = path.join(ASSETS_PATH, file);
          const stats = await fs.stat(filePath);
          return {
            filename: file,
            size: stats.size,
            modified: stats.mtime,
            extension: path.extname(file).toLowerCase()
          };
        })
    );
    
    res.json({ assets });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * @api {get} /editor/asset Get Asset File
 * @apiName GetAsset
 * @apiGroup AssetsManagement
 * @apiDescription Get a specific asset file as base64
 * 
 * @apiQuery {String} filename Asset filename (e.g., 'icon.png')
 * 
 * @apiSuccess {String} filename File name
 * @apiSuccess {String} content Base64 encoded file content
 * @apiSuccess {String} mimeType MIME type of the file
 * @apiSuccess {Number} size File size in bytes
 * 
 * @apiError {String} error Error message
 */
router.get('/asset', async (req, res) => {
  try {
    const { filename } = req.query;
    const fullPath = validateAssetPath(filename);
    
    // Check if file exists
    const exists = await fs.pathExists(fullPath);
    if (!exists) {
      return res.status(404).json({ error: 'Asset not found' });
    }
    
    // Read file as base64
    const buffer = await fs.readFile(fullPath);
    const base64 = buffer.toString('base64');
    const stats = await fs.stat(fullPath);
    
    // Determine MIME type
    const ext = path.extname(filename).toLowerCase();
    const mimeTypes = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.gif': 'image/gif',
      '.webp': 'image/webp',
      '.svg': 'image/svg+xml'
    };
    
    res.json({
      filename,
      content: base64,
      mimeType: mimeTypes[ext] || 'application/octet-stream',
      size: stats.size
    });
  } catch (error) {
    const statusCode = error.message.includes('Access denied') ? 403 : 500;
    res.status(statusCode).json({ error: error.message });
  }
});

/**
 * @api {post} /editor/asset Upload/Update Asset File
 * @apiName UploadAsset
 * @apiGroup AssetsManagement
 * @apiDescription Upload or update an asset file (base64 encoded)
 * 
 * @apiBody {String} filename Asset filename (e.g., 'icon.png')
 * @apiBody {String} content Base64 encoded file content
 * 
 * @apiSuccess {Boolean} success Success flag
 * @apiSuccess {String} filename File name
 * @apiSuccess {String} message Success message
 * @apiSuccess {Number} size File size in bytes
 * 
 * @apiError {String} error Error message
 */
router.post('/asset', async (req, res) => {
  try {
    const { filename, content } = req.body;
    
    if (!content) {
      return res.status(400).json({ error: 'Filename and content are required' });
    }
    
    const fullPath = validateAssetPath(filename);
    
    // Decode base64 content
    let buffer;
    try {
      buffer = Buffer.from(content, 'base64');
    } catch (decodeError) {
      return res.status(400).json({ error: 'Invalid base64 content' });
    }
    
    // Backup existing file if it exists
    const exists = await fs.pathExists(fullPath);
    if (exists) {
      const backupPath = `${fullPath}.backup`;
      await fs.copy(fullPath, backupPath);
    }
    
    // Write the new file
    await fs.writeFile(fullPath, buffer);
    const stats = await fs.stat(fullPath);
    
    res.json({
      success: true,
      filename,
      message: `Asset ${exists ? 'updated' : 'created'} successfully`,
      size: stats.size
    });
  } catch (error) {
    const statusCode = error.message.includes('Access denied') || error.message.includes('Invalid file type') ? 403 : 500;
    res.status(statusCode).json({ error: error.message });
  }
});

/**
 * @api {delete} /editor/asset Delete Asset File
 * @apiName DeleteAsset
 * @apiGroup AssetsManagement
 * @apiDescription Delete an asset file
 * 
 * @apiBody {String} filename Asset filename (e.g., 'custom-icon.png')
 * 
 * @apiSuccess {Boolean} success Success flag
 * @apiSuccess {String} message Success message
 * 
 * @apiError {String} error Error message
 */
router.delete('/asset', async (req, res) => {
  try {
    const { filename } = req.body;
    const fullPath = validateAssetPath(filename);
    
    // Check if file exists
    const exists = await fs.pathExists(fullPath);
    if (!exists) {
      return res.status(404).json({ error: 'Asset not found' });
    }
    
    // Backup before deleting
    const backupPath = `${fullPath}.backup`;
    await fs.copy(fullPath, backupPath);
    
    // Delete the file
    await fs.remove(fullPath);
    
    res.json({ 
      success: true, 
      message: 'Asset deleted successfully' 
    });
  } catch (error) {
    const statusCode = error.message.includes('Access denied') ? 403 : 500;
    res.status(statusCode).json({ error: error.message });
  }
});

// ==================== Component Validation ====================

/**
 * Parse props interface from TypeScript component code
 * @param {string} code - Component source code
 * @returns {Object} { props: Array<{name, type, required, tsType}>, acceptsChildren: boolean }
 */
function parsePropsInterface(code) {
  const props = [];
  let acceptsChildren = false;
  
  // Match interface that ends with Props (allow empty interface with [^}]*)
  const interfaceMatch = code.match(/interface\s+(\w+Props)\s*\{([^}]*)\}/s);
  
  if (!interfaceMatch) {
    return { props, acceptsChildren, error: 'No Props interface found. Component must have an interface ending with "Props".' };
  }
  
  const interfaceBody = interfaceMatch[2];
  
  // Parse each property line
  const propLines = interfaceBody.split('\n').filter(line => line.trim() && !line.trim().startsWith('//'));
  
  for (const line of propLines) {
    // Match: propName?: Type; or propName: Type;
    const propMatch = line.match(/^\s*(\w+)(\?)?:\s*([^;]+);?\s*$/);
    
    if (propMatch) {
      const [, name, optional, tsType] = propMatch;
      const trimmedType = tsType.trim();
      const required = !optional;
      
      // Check if this is the children prop
      if (name === 'children') {
        acceptsChildren = true;
        continue; // Don't add children to props array - it's handled by structure
      }
      
      // Map TypeScript type to simple type
      let type = 'object';
      if (trimmedType === 'string') {
        type = 'string';
      } else if (trimmedType === 'number') {
        type = 'number';
      } else if (trimmedType === 'boolean') {
        type = 'boolean';
      } else if (trimmedType === 'Date') {
        type = 'date';
      } else if (trimmedType.includes('[]') || trimmedType.startsWith('Array<')) {
        type = 'array';
      } else if (trimmedType.includes('=>') || trimmedType.startsWith('(')) {
        type = 'function';
      } else if (trimmedType === 'ViewStyle' || trimmedType === 'TextStyle' || trimmedType === 'ImageStyle') {
        type = 'style';
      }
      
      props.push({
        name,
        type,
        required,
        tsType: trimmedType
      });
    }
  }
  
  return { props, acceptsChildren };
}

/**
 * Generate sample value for a prop type
 * Uses 'null as any' to bypass TypeScript type checking for prop values
 * while still validating the component's internal code, imports, and JSX structure
 * @param {string} type - Simple type (string, number, etc.)
 * @param {string} tsType - Original TypeScript type
 * @returns {string} Sample value as code string
 */
function getSampleValue(type, tsType) {
  return 'null as any';
}

/**
 * @api {post} /editor/validate-component Validate Custom Component
 * @apiName ValidateComponent
 * @apiGroup ComponentValidation
 * @apiDescription Validate a custom component by compiling a test file that imports and renders it
 * 
 * @apiBody {String} componentPath Relative path to component (e.g., "src/components/TodoItem.tsx")
 * 
 * @apiSuccess {Boolean} valid Whether the component is valid
 * @apiSuccess {Object[]} props Extracted props from interface
 * @apiSuccess {String} props.name Property name
 * @apiSuccess {String} props.type Simple type (string, number, boolean, etc.)
 * @apiSuccess {Boolean} props.required Whether the prop is required
 * @apiSuccess {String} props.tsType Original TypeScript type
 * @apiSuccess {Boolean} acceptsChildren Whether component accepts children
 * 
 * @apiError {Boolean} valid false
 * @apiError {String[]} errors Array of error messages
 */
router.post('/validate-component', async (req, res) => {
  const testFilePath = path.join(SRC_PATH, '__test_component__.tsx');
  
  try {
    const { componentPath } = req.body;
    
    if (!componentPath) {
      return res.status(400).json({ 
        valid: false, 
        errors: ['componentPath is required'] 
      });
    }
    
    // Validate path is in src/components/
    if (!componentPath.startsWith('src/components/')) {
      return res.status(400).json({ 
        valid: false, 
        errors: ['Component must be in src/components/ directory'] 
      });
    }
    
    const fullPath = path.join(FRONTEND_PATH, componentPath);
    
    // 1. Verify component file exists
    const exists = await fs.pathExists(fullPath);
    if (!exists) {
      return res.status(404).json({ 
        valid: false, 
        errors: ['Component file not found'] 
      });
    }
    
    // 2. Read and parse the component
    const code = await fs.readFile(fullPath, 'utf-8');
    const { props, acceptsChildren, error: parseError } = parsePropsInterface(code);
    
    if (parseError) {
      return res.json({ 
        valid: false, 
        errors: [parseError] 
      });
    }
    
    // 3. Extract component name from file path
    const componentFileName = path.basename(componentPath, '.tsx');
    const componentImportPath = './' + path.relative(SRC_PATH, fullPath).replace(/\.tsx$/, '').replace(/\\/g, '/');
    
    // 4. Generate test file content
    const sampleProps = props.map(prop => {
      const value = getSampleValue(prop.type, prop.tsType);
      return `      ${prop.name}={${value}}`;
    }).join('\n');
    
    const testFileContent = `import React from 'react';
import Component from '${componentImportPath}';

const TestComponent = () => (
  <Component
${sampleProps}
  ${acceptsChildren ? '>{null}</Component>' : '/>'}
);

export default TestComponent;
`;
    
    // 5. Write test file
    await fs.writeFile(testFilePath, testFileContent, 'utf-8');
    
    // 6. Run TypeScript compilation
    let tscOutput = '';
    let tscError = '';
    let exitCode = 0;
    
    try {
      const result = await new Promise((resolve, reject) => {
        // Use node to run tsc.js directly (npx symlink is broken in Docker)
        // Pass necessary flags for React/JSX compilation
        const tscJsPath = path.join(FRONTEND_PATH, 'node_modules', 'typescript', 'lib', 'tsc.js');
        const tscProcess = spawn('node', [
          tscJsPath, 
          '--noEmit', 
          '--jsx', 'react-jsx',
          '--esModuleInterop',
          '--skipLibCheck',
          '--moduleResolution', 'node',
          testFilePath
        ], {
          cwd: FRONTEND_PATH,
          env: process.env
        });
        
        tscProcess.stdout.on('data', (data) => {
          tscOutput += data.toString();
        });
        
        tscProcess.stderr.on('data', (data) => {
          tscError += data.toString();
        });
        
        tscProcess.on('close', (code) => {
          resolve({ code, output: tscOutput, error: tscError });
        });
        
        tscProcess.on('error', (err) => {
          reject(err);
        });
      });
      
      exitCode = result.code;
      tscOutput = result.output;
      tscError = result.error;
    } catch (tscErr) {
      exitCode = 1;
      tscError = tscErr.message;
    }
    
    // 7. Delete test file
    await fs.remove(testFilePath);
    
    // 8. Return result
    if (exitCode === 0) {
      res.json({
        valid: true,
        props,
        acceptsChildren
      });
    } else {
      // Parse TypeScript errors
      const combinedOutput = tscOutput + tscError;
      const errors = combinedOutput
        .split('\n')
        .filter(line => line.includes('error TS'))
        .map(line => {
          // Remove the test file path from errors for cleaner output
          return line.replace(/__test_component__\.tsx/, 'component').trim();
        });
      
      res.json({
        valid: false,
        errors: errors.length > 0 ? errors : ['TypeScript compilation failed: ' + combinedOutput.substring(0, 500)]
      });
    }
  } catch (error) {
    // Ensure test file is deleted even on error
    try {
      await fs.remove(testFilePath);
    } catch (cleanupError) {
      // Ignore cleanup errors
    }
    
    res.status(500).json({ 
      valid: false, 
      errors: [error.message] 
    });
  }
});

/**
 * @api {post} /editor/validate-datastore Validate Data Store
 * @apiName ValidateDataStore
 * @apiGroup DataStoreValidation
 * @apiDescription Validate a MobX data store by compiling and extracting type information
 * 
 * @apiBody {String} storePath Relative path to store (e.g., "src/stores/UserStore.ts")
 * 
 * @apiSuccess {Boolean} valid Whether the store is valid
 * @apiSuccess {Object} typeMap Extracted type information
 * @apiSuccess {Object[]} typeMap.properties Store properties
 * @apiSuccess {String} typeMap.properties.name Property name
 * @apiSuccess {String} typeMap.properties.type Property type
 * @apiSuccess {Object[]} typeMap.methods Store methods
 * @apiSuccess {String} typeMap.methods.name Method name
 * @apiSuccess {String[]} typeMap.methods.parameters Parameter names
 * @apiSuccess {String} typeMap.methods.returnType Return type
 * 
 * @apiError {Boolean} valid false
 * @apiError {String[]} errors Array of error messages
 */
router.post('/validate-datastore', async (req, res) => {
  try {
    const { storePath } = req.body;
    
    if (!storePath) {
      return res.status(400).json({ 
        valid: false, 
        errors: ['storePath is required'] 
      });
    }
    
    // Validate path is in src/stores/
    if (!storePath.startsWith('src/stores/')) {
      return res.status(400).json({ 
        valid: false, 
        errors: ['Store must be in src/stores/ directory'] 
      });
    }
    
    const fullPath = path.join(FRONTEND_PATH, storePath);
    
    // 1. Verify store file exists
    const exists = await fs.pathExists(fullPath);
    if (!exists) {
      return res.status(404).json({ 
        valid: false, 
        errors: ['Store file not found'] 
      });
    }
    
    // 2. Read the store code
    const code = await fs.readFile(fullPath, 'utf-8');
    
    // 3. Run TypeScript compilation to check for errors
    let tscOutput = '';
    let tscError = '';
    let exitCode = 0;
    
    try {
      const result = await new Promise((resolve, reject) => {
        const tscJsPath = path.join(FRONTEND_PATH, 'node_modules', 'typescript', 'lib', 'tsc.js');
        const tscProcess = spawn('node', [
          tscJsPath, 
          '--noEmit', 
          '--esModuleInterop',
          '--skipLibCheck',
          '--moduleResolution', 'node',
          fullPath
        ], {
          cwd: FRONTEND_PATH,
          env: process.env
        });
        
        tscProcess.stdout.on('data', (data) => {
          tscOutput += data.toString();
        });
        
        tscProcess.stderr.on('data', (data) => {
          tscError += data.toString();
        });
        
        tscProcess.on('close', (code) => {
          resolve({ code, output: tscOutput, error: tscError });
        });
        
        tscProcess.on('error', (err) => {
          reject(err);
        });
      });
      
      exitCode = result.code;
      tscOutput = result.output;
      tscError = result.error;
    } catch (tscErr) {
      exitCode = 1;
      tscError = tscErr.message;
    }
    
    // 4. If compilation failed, return errors
    if (exitCode !== 0) {
      const combinedOutput = tscOutput + tscError;
      const errors = combinedOutput
        .split('\n')
        .filter(line => line.includes('error TS'))
        .map(line => line.trim());
      
      return res.json({
        valid: false,
        errors: errors.length > 0 ? errors : ['TypeScript compilation failed: ' + combinedOutput.substring(0, 500)]
      });
    }
    
    // 5. Validate that it looks like a MobX store
    const hasMakeAutoObservable = code.includes('makeAutoObservable');
    if (!hasMakeAutoObservable) {
      return res.json({
        valid: false,
        errors: ['Store must use makeAutoObservable from mobx']
      });
    }
    
    res.json({
      valid: true
    });
  } catch (error) {
    res.status(500).json({ 
      valid: false, 
      errors: [error.message] 
    });
  }
});

// Export router and utility functions
module.exports = {
  router,
  startExpoServer,
  stopExpoServer,
  getExpoStatus: () => ({ status: expoStatus, running: expoProcess !== null, pid: expoProcess?.pid || null })
};

