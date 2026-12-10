/**
 * NavigationService - Singleton for programmatic navigation from stores
 * 
 * Usage in stores:
 *   import { NavigationService } from '../services/NavigationService';
 *   
 *   class AuthStore {
 *     async login() {
 *       // ... login logic
 *       NavigationService.navigate('Home');
 *     }
 *     
 *     goToProfile(userId: string) {
 *       NavigationService.navigate('Profile', { userId });
 *     }
 *   }
 */

import { createNavigationContainerRef, StackActions, CommonActions } from '@react-navigation/native';

// Create a navigation ref that can be used outside of React components
export const navigationRef = createNavigationContainerRef<any>();

/**
 * NavigationService provides navigation methods accessible from anywhere in the app,
 * including MobX stores that don't have direct access to the navigation prop.
 */
export const NavigationService = {
  /**
   * Navigate to a screen
   * @param name - Screen name (must match a screen registered in the navigator)
   * @param params - Optional route parameters
   * 
   * @example
   * NavigationService.navigate('Home');
   * NavigationService.navigate('Profile', { userId: '123' });
   * NavigationService.navigate('Details', { itemId: item.id, title: item.title });
   */
  navigate(name: string, params?: Record<string, any>) {
    if (navigationRef.isReady()) {
      // Skip if already on this screen with same params
      const currentRoute = navigationRef.getCurrentRoute();
      if (currentRoute?.name === name) {
        const currentParams = currentRoute.params || {};
        const newParams = params || {};
        if (JSON.stringify(currentParams) === JSON.stringify(newParams)) {
          return;
        }
      }
      navigationRef.navigate(name, params);
    } else {
      console.warn('[NavigationService] Navigation not ready. Queuing navigation to:', name);
      // Queue navigation for when it's ready
      setTimeout(() => {
        if (navigationRef.isReady()) {
          navigationRef.navigate(name, params);
        }
      }, 100);
    }
  },

  /**
   * Go back to the previous screen
   * 
   * @example
   * NavigationService.goBack();
   */
  goBack() {
    if (navigationRef.isReady() && navigationRef.canGoBack()) {
      navigationRef.goBack();
    }
  },

  /**
   * Check if we can go back
   * @returns true if there's a screen to go back to
   */
  canGoBack(): boolean {
    return navigationRef.isReady() && navigationRef.canGoBack();
  },

  /**
   * Push a new screen onto the stack (even if already on that screen)
   * @param name - Screen name
   * @param params - Optional route parameters
   * 
   * @example
   * NavigationService.push('Profile', { userId: '456' });
   */
  push(name: string, params?: Record<string, any>) {
    if (navigationRef.isReady()) {
      navigationRef.dispatch(StackActions.push(name, params));
    }
  },

  /**
   * Replace the current screen with a new one
   * @param name - Screen name
   * @param params - Optional route parameters
   * 
   * @example
   * NavigationService.replace('Login'); // After logout
   */
  replace(name: string, params?: Record<string, any>) {
    if (navigationRef.isReady()) {
      navigationRef.dispatch(StackActions.replace(name, params));
    }
  },

  /**
   * Reset the navigation state to a specific screen
   * Useful for auth flows (e.g., after login, reset to Home)
   * @param name - Screen name to reset to
   * @param params - Optional route parameters
   * 
   * @example
   * NavigationService.reset('Home'); // After successful login
   */
  reset(name: string, params?: Record<string, any>) {
    if (navigationRef.isReady()) {
      // Skip if already on this screen with same params
      const currentRoute = navigationRef.getCurrentRoute();
      if (currentRoute?.name === name) {
        const currentParams = currentRoute.params || {};
        const newParams = params || {};
        if (JSON.stringify(currentParams) === JSON.stringify(newParams)) {
          return;
        }
      }
      navigationRef.dispatch(
        CommonActions.reset({
          index: 0,
          routes: [{ name, params }],
        })
      );
    }
  },

  /**
   * Pop screens from the stack
   * @param count - Number of screens to pop (default: 1)
   * 
   * @example
   * NavigationService.pop(); // Go back one screen
   * NavigationService.pop(2); // Go back two screens
   */
  pop(count: number = 1) {
    if (navigationRef.isReady()) {
      navigationRef.dispatch(StackActions.pop(count));
    }
  },

  /**
   * Pop to the first screen in the stack
   * 
   * @example
   * NavigationService.popToTop();
   */
  popToTop() {
    if (navigationRef.isReady()) {
      navigationRef.dispatch(StackActions.popToTop());
    }
  },

  /**
   * Get the current route name
   * @returns Current route name or undefined if not ready
   */
  getCurrentRoute(): string | undefined {
    if (navigationRef.isReady()) {
      return navigationRef.getCurrentRoute()?.name;
    }
    return undefined;
  },

  /**
   * Get the current route parameters
   * @returns Current route params or undefined
   */
  getCurrentParams(): Record<string, any> | undefined {
    if (navigationRef.isReady()) {
      return navigationRef.getCurrentRoute()?.params as Record<string, any> | undefined;
    }
    return undefined;
  },

  /**
   * Check if navigation is ready
   * @returns true if navigation container is mounted and ready
   */
  isReady(): boolean {
    return navigationRef.isReady();
  },
};

export default NavigationService;