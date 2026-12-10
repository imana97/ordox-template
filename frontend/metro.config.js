const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

config.resolver.unstable_enablePackageExports = false;

const { resolveRequest } = config.resolver;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  // Parse's React Native UUID module expects Node's crypto.randomUUID.
  const requestedByParseUuid = context.originModulePath
    .replaceAll('\\', '/')
    .endsWith('/node_modules/parse/lib/react-native/uuid.js');
  const target = moduleName === 'crypto' && requestedByParseUuid ? 'expo-crypto' : moduleName;
  return (resolveRequest || context.resolveRequest)(context, target, platform);
};

module.exports = config;

