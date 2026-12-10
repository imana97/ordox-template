import { useWindowDimensions } from 'react-native';

export type Breakpoint = 
  | 'mobile-portrait' 
  | 'mobile-landscape' 
  | 'tablet-portrait' 
  | 'tablet-landscape';

export const useBreakpoint = (): Breakpoint => {
  const { width, height } = useWindowDimensions();
  const isPortrait = height >= width;
  const isTablet = width >= 768 || height >= 768; // Tablet threshold

  if (isTablet) {
    return isPortrait ? 'tablet-portrait' : 'tablet-landscape';
  }
  return isPortrait ? 'mobile-portrait' : 'mobile-landscape';
};

