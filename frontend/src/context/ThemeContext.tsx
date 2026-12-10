import React, { createContext, useState, useContext, ReactNode } from 'react';
import { MD3Theme } from 'react-native-paper';
import { lightTheme, darkTheme } from '../themes';

interface ThemeContextType {
  isDark: boolean;
  theme: MD3Theme;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export const ThemeProvider = ({ children }: { children: ReactNode }) => {
  const [isDark, setIsDark] = useState(false);

  const toggleTheme = () => {
    setIsDark((prev) => !prev);
  };

  const theme = isDark ? darkTheme : lightTheme;

  return (
    <ThemeContext.Provider value={{ isDark, theme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const usePaperTheme = () => {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    throw new Error('usePaperTheme must be used within a ThemeProvider');
  }
  return context;
};

