function loadConfig(env) {
  const required = {
    PARSE_MASTER_KEY: 32,
    PARSE_DASHBOARD_USER: 1,
    PARSE_DASHBOARD_PASS: 16,
    EDITOR_API_KEY: 32,
    COOKIE_SESSION_SECRET: 32,
  };
  for (const [name, minimumLength] of Object.entries(required)) {
    const value = env[name];
    if (!value || value !== value.trim() || value.length < minimumLength) {
      throw new Error(`${name} is required and must contain at least ${minimumLength} characters`);
    }
  }

  const secrets = Object.keys(required).filter(name => name !== 'PARSE_DASHBOARD_USER');
  for (const name of secrets) {
    const value = env[name];
    if (/^(default|example|replace|change)(?:[-_ ]|$)/i.test(value) || new Set(value).size < 8) {
      throw new Error(`${name} must be a randomly generated secret`);
    }
  }
  if (new Set(secrets.map(name => env[name])).size !== secrets.length) {
    throw new Error('Configure a different random value for each secret');
  }

  const databaseUrl = env.MONGO_URL || env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('MONGO_URL or DATABASE_URL is required');
  }

  const editorOrigin = env.EXPO_PUBLIC_ORDOX_EDITOR_ORIGIN;
  if (editorOrigin) {
    let validOrigin = false;
    try {
      const url = new URL(editorOrigin);
      validOrigin = ['http:', 'https:'].includes(url.protocol) && url.origin === editorOrigin;
    } catch {
      // Report configuration mistakes without echoing environment values.
    }
    if (!validOrigin) {
      throw new Error('EXPO_PUBLIC_ORDOX_EDITOR_ORIGIN must be an HTTP(S) origin without a path');
    }
  }

  const trustProxy = Number(env.PARSE_DASHBOARD_TRUST_PROXY || 0);
  if (!Number.isSafeInteger(trustProxy) || trustProxy < 0) {
    throw new Error('PARSE_DASHBOARD_TRUST_PROXY must be the number of trusted proxy hops');
  }

  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be a valid TCP port number');
  }

  const operatorMasterKeyIps = (env.PARSE_MASTER_KEY_IPS || '').split(',').map(ip => ip.trim()).filter(Boolean);
  if (operatorMasterKeyIps.some(ip => /\/0+$/.test(ip))) {
    throw new Error('PARSE_MASTER_KEY_IPS cannot include every address');
  }
  return {
    port,
    host: env.HOST || '127.0.0.1',
    databaseUrl,
    parseAppId: env.PARSE_APP_ID || 'ordox-app',
    parseMasterKey: env.PARSE_MASTER_KEY,
    parseServerUrl: env.PARSE_SERVER_URL || `http://localhost:${port}/be/api`,
    parseDashboardAppName: env.PARSE_DASHBOARD_APP_NAME || 'Ordox App',
    dashboardUser: env.PARSE_DASHBOARD_USER,
    dashboardPassword: env.PARSE_DASHBOARD_PASS,
    dashboardAllowHttp: env.PARSE_DASHBOARD_ALLOW_HTTP === 'true',
    cookieSecret: env.COOKIE_SESSION_SECRET,
    editorApiKey: env.EDITOR_API_KEY,
    trustProxy,
    editorOrigin,
    masterKeyIps: ['127.0.0.1', '::1', ...operatorMasterKeyIps],
    allowClientClassCreation: env.PARSE_ALLOW_CLIENT_CLASS_CREATION === 'true',
  };
}

module.exports = { loadConfig };
