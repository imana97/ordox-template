// Ordox Template Backend Server
// Main server file for the app builder template

// Load environment variables from .env file (only in development)
if (process.env.NODE_ENV !== 'production') {
  require('dotenv').config({ path: require('path').join(__dirname, '../.env'), quiet: true });
}

const express = require('express');
const { ParseServer } = require('parse-server');
const ParseDashboard = require('parse-dashboard');

const bodyParser = require('body-parser');
const cors = require('cors');
const path = require('path');
const http = require('http');
const { createHash, timingSafeEqual } = require('crypto');

// Import utilities
const { initializeVolumes } = require('./utils/volumeInit');
const { loadConfig } = require('./utils/runtimeConfig');

let config;
try {
  config = loadConfig(process.env);
} catch (error) {
  console.error('Invalid server configuration:', error.message);
  process.exit(1);
}

const editorRouter = require('./routes/editor');

// Initialize persistent volumes with template files
initializeVolumes();

// Initialize Express application
const app = express();

// HTTP server instance
const server = http.createServer(app);

// Middleware setup
app.use(cors());
app.use(bodyParser.json({ limit: '50mb' })); // Allow large file uploads
app.use(bodyParser.urlencoded({ extended: true, limit: '50mb' }));

// Parse Server configuration
const parseServerConfig = {
  allowCustomObjectId: false,
  enableInsecureAuthAdapters:false,
  databaseURI: config.databaseUrl,
  cloud: path.join(__dirname, 'cloud/main.js'),
  appId: config.parseAppId,
  masterKey: config.parseMasterKey,
  javascriptKey: process.env.PARSE_JS_KEY || undefined,
  serverURL: config.parseServerUrl,
  allowClientClassCreation: config.allowClientClassCreation,
  masterKeyIps: config.masterKeyIps,
  trustProxy: config.trustProxy || false,
  liveQuery: {
    classNames: ['Todo', 'User', '_User'] // Add your Parse classes here for real-time updates
  },
};

// Initialize Parse Server (will be started in async function below)
const parseServer = new ParseServer(parseServerConfig);

// Parse Dashboard configuration
const parseDashboard = new ParseDashboard({
  apps: [
    {
      serverURL: config.parseServerUrl,
      appId: config.parseAppId,
      masterKey: config.parseMasterKey,
      appName: config.parseDashboardAppName,
      production: process.env.NODE_ENV === 'production'
    }
  ],
  users: [
    {
      user: config.dashboardUser,
      pass: config.dashboardPassword,
    }
  ],
  trustProxy: config.trustProxy || false,
}, {
  allowInsecureHTTP: config.dashboardAllowHttp,
  cookieSessionSecret: config.cookieSecret,
});
parseDashboard.set('trust proxy', config.trustProxy || false);

// Editor API authentication middleware
// Verifies X-API-Key header against configured EDITOR_API_KEY
const editorKeyHash = createHash('sha256').update(config.editorApiKey).digest();
function requireEditorApiKey(req, res, next) {
  const apiKey = req.headers['x-api-key'];
  if (typeof apiKey !== 'string' || !timingSafeEqual(
    createHash('sha256').update(apiKey).digest(),
    editorKeyHash,
  )) {
    return res.status(401).json({ error: 'Invalid or missing API key' });
  }
  next();
}

// Async initialization function
async function initializeServer() {
  console.log('Starting Parse Server...');
  await parseServer.start();
  console.log('✓ Parse Server started successfully');

  // Mount Parse Server API
  app.use('/be/api', parseServer.app);
  console.log('✓ Parse Server API mounted');

  // Mount Parse Dashboard
  app.use('/be/dashboard', parseDashboard);
  console.log('✓ Parse Dashboard mounted');

  // Initialize LiveQuery server
  ParseServer.createLiveQueryServer(server);
  console.log('✓ Parse LiveQuery server initialized');

  // Apply authentication and mount editor router
  app.use('/be/editor', requireEditorApiKey, editorRouter.router);
  console.log('✓ Editor API mounted');

  // Health check endpoint
  app.get('/be/health', (req, res) => {
    const expoStatus = editorRouter.getExpoStatus();
    res.json({
      status: 'ok',
      expo: expoStatus.status,
      timestamp: new Date().toISOString()
    });
  });
  console.log('✓ Health check endpoint mounted');

  // Serve API documentation at /be/docs
  app.use('/be/docs', express.static(path.join(__dirname, 'docs')));

  // Backend landing page at /be/
  app.get('/be', (req, res) => {
    res.sendFile(path.join(__dirname, 'public/be.html'));
  });
  console.log('✓ Backend landing page mounted');

  // Serve production Expo app at root
  const distPath = path.join(__dirname, '../frontend/dist');
  app.use(express.static(distPath));
  
  // Fallback to index.html for SPA routing
  app.get('*', (req, res, next) => {
    // Skip API routes
    if (req.path.startsWith('/be/')) {
      return next();
    }
    res.sendFile(path.join(distPath, 'index.html'));
  });
  console.log('✓ Production Expo app mounted at root');

  // Start the HTTP server and Expo dev server
  server.listen(config.port, config.host, async () => {
    console.log(`Server listening on ${config.host}:${config.port}`);
    if (!config.editorOrigin) return;

    try {
      console.log('Starting Expo dev server...');
      await editorRouter.startExpoServer();
      console.log('✓ Expo dev server started successfully\n');
    } catch (error) {
      console.error('✗ Failed to start Expo dev server:', error.message);
      console.error('The backend is running but Expo preview may not be available\n');
    }
  });
}

// Start server initialization
initializeServer().catch(() => {
  console.error('Failed to initialize server. Check the database connection and Parse configuration.');
  process.exit(1);
});

// Graceful shutdown handler for SIGTERM
process.on('SIGTERM', async () => {
  console.log('SIGTERM received, shutting down gracefully...');
  await editorRouter.stopExpoServer();
  server.close(() => {
    console.log('Server closed');
    process.exit(0);
  });
});

// Graceful shutdown handler for SIGINT (Ctrl+C)
process.on('SIGINT', async () => {
  console.log('SIGINT received, shutting down gracefully...');
  await editorRouter.stopExpoServer();
  server.close(() => {
    console.log('Server closed');
    process.exit(0);
  });
});
