// In a React Native application
import Parse from 'parse/react-native.js';
import { Platform } from 'react-native';
// Get your favorite AsyncStorage handler with import (ES6) or require
import AsyncStorage from '@react-native-async-storage/async-storage';
import { configureParseMobx } from '../lib/parse-mobx';
import { APP_CONFIG } from '../../config/appConfig';

// Get config from multiple sources (in priority order):
// 1. appConfig.ts (set by editor API before publish)
// 2. Environment variables (EXPO_PUBLIC_*)
// 3. Defaults for local development
const defaultParseUrl = !__DEV__ && Platform.OS === 'web' && typeof window !== 'undefined'
  ? new URL('/be/api', window.location.origin).toString()
  : 'http://localhost:3000/be/api';

const PARSE_CONFIG = {
  serverURL: APP_CONFIG.parseServerUrl || process.env.EXPO_PUBLIC_PARSE_SERVER_URL || defaultParseUrl,
  appId: APP_CONFIG.parseAppId || process.env.EXPO_PUBLIC_PARSE_APP_ID || 'ordox-app',
  javascriptKey: APP_CONFIG.parseJsKey || process.env.EXPO_PUBLIC_PARSE_JS_KEY,
};

// Initialize Parse
export const initializeParse = () => {
  // Before using the SDK...
  Parse.setAsyncStorage(AsyncStorage);
  
  // Initialize Parse-Server with Javascript
  Parse.initialize(PARSE_CONFIG.appId, PARSE_CONFIG.javascriptKey || '');
  // javascriptKey is required only if you have it on server.
  
  Parse.serverURL = PARSE_CONFIG.serverURL;
  
  console.log('Parse initialized with server:', PARSE_CONFIG.serverURL);
};

configureParseMobx(Parse);

export default Parse;

