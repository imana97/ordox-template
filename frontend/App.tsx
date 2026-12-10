// Must be first import - polyfills crypto.getRandomValues() for Parse SDK
import 'react-native-get-random-values';

import React from 'react';
import { NavigationContainer, DefaultTheme as NavigationDefaultTheme, DarkTheme as NavigationDarkTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StatusBar } from 'expo-status-bar';
import { ThemeProvider, usePaperTheme } from './src/context/ThemeContext';
import { StoreProvider } from './src/context/StoreContext';
import { PaperProvider } from 'react-native-paper';
import { initializeParse } from './src/config/parse';
import { initializeConsoleInterceptor } from './src/utils/consoleInterceptor';
import { initializeScreenshotHandler } from './src/utils/screenshotHandler';
import { sendNavigationState } from './src/utils/navigationInterceptor';
import { screens } from './src/navigation/screens';
import AppErrorBoundary from './src/components/AppErrorBoundary';
import ScreenErrorBoundary from './src/components/ScreenErrorBoundary';
import { navigationRef } from './src/services/NavigationService';

// Track initialization errors to display in error boundary
const initErrors: Error[] = [];

// Initialize Parse (wrapped in try-catch to prevent blank screen on error)
try {
  initializeParse();
} catch (e) {
  const error = e instanceof Error ? e : new Error(String(e));
  error.message = `[Parse Init] ${error.message}`;
  initErrors.push(error);
  console.error('[Init Error] Failed to initialize Parse:', e);
}

// Initialize console interceptor
try {
  initializeConsoleInterceptor();
} catch (e) {
  const error = e instanceof Error ? e : new Error(String(e));
  error.message = `[Console Interceptor Init] ${error.message}`;
  initErrors.push(error);
  console.error('[Init Error] Failed to initialize console interceptor:', e);
}

// Initialize screenshot handler (web only, for Ordox editor)
try {
  initializeScreenshotHandler();
} catch (e) {
  const error = e instanceof Error ? e : new Error(String(e));
  error.message = `[Screenshot Handler Init] ${error.message}`;
  initErrors.push(error);
  console.error('[Init Error] Failed to initialize screenshot handler:', e);
}

// Export for AppErrorBoundary to check
export { initErrors };

const Stack = createNativeStackNavigator();

/**
 * Wrap a screen component with an error boundary
 * This catches runtime errors in the screen and shows a fallback UI
 */
function withErrorBoundary(ScreenComponent: React.ComponentType<any>, screenName: string) {
  return function WrappedScreen(props: any) {
    return (
      <ScreenErrorBoundary screenName={screenName}>
        <ScreenComponent {...props} />
      </ScreenErrorBoundary>
    );
  };
}

function AppNavigator() {
  const { theme, isDark } = usePaperTheme();
  
  // Use separate navigation theme
  const navigationTheme = isDark ? NavigationDarkTheme : NavigationDefaultTheme;

  // Auto-generate linking config from screens array
  const linking = {
    prefixes: [],
    config: {
      screens: screens.reduce((acc, s) => ({ ...acc, [s.name]: s.route }), {} as Record<string, string>)
    }
  };

  // Handle navigation state changes - notify parent (Ordox editor)
  const handleStateChange = () => {
    const state = navigationRef.current?.getCurrentRoute();
    if (state) {
      const screenConfig = screens.find(s => s.name === state.name);
      if (screenConfig) {
        sendNavigationState(screenConfig.route);
      }
    }
  };

  return (
    <PaperProvider theme={theme}>
      <NavigationContainer ref={navigationRef} theme={navigationTheme} linking={linking} onStateChange={handleStateChange}>
        <Stack.Navigator 
          screenOptions={{ headerShown: false }}
          initialRouteName={screens.find(s => s.route === '/')?.name || screens[0]?.name}
        >
          {screens.map(s => (
            <Stack.Screen 
              key={s.name} 
              name={s.name} 
              component={withErrorBoundary(s.component, s.name)} 
            />
          ))}
        </Stack.Navigator>
        <StatusBar style={isDark ? 'light' : 'dark'} />
      </NavigationContainer>
    </PaperProvider>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <StoreProvider>
        <ThemeProvider>
          <AppNavigator />
        </ThemeProvider>
      </StoreProvider>
    </AppErrorBoundary>
  );
}

