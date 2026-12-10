import React, { Component, ErrorInfo, ReactNode } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Platform } from 'react-native';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
  copied: boolean;
}

/**
 * App-level Error Boundary - catches any unhandled errors in the app
 * and displays a fallback UI instead of crashing.
 * 
 * This wraps the entire app and catches errors that escape screen-level boundaries.
 */
class AppErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
      copied: false,
    };
  }

  componentDidMount() {
    // Add global error handlers on web to catch errors that escape React
    if (Platform.OS === 'web') {
      window.addEventListener('error', this.handleGlobalError);
      window.addEventListener('unhandledrejection', this.handleUnhandledRejection);
    }

    // Check for initialization errors from App.tsx
    this.checkInitErrors();
  }

  checkInitErrors = async () => {
    try {
      // Dynamic import to avoid circular dependency
      const { initErrors } = await import('../../App');
      if (initErrors && initErrors.length > 0) {
        const combinedError = new Error(
          initErrors.map(e => e.message).join('\n\n')
        );
        combinedError.stack = initErrors.map(e => e.stack).filter(Boolean).join('\n\n---\n\n');
        
        console.error('[Init Errors]', combinedError.message);
        this.setState({
          hasError: true,
          error: combinedError,
          errorInfo: null,
        });
      }
    } catch {
      // Ignore import errors
    }
  };

  componentWillUnmount() {
    if (Platform.OS === 'web') {
      window.removeEventListener('error', this.handleGlobalError);
      window.removeEventListener('unhandledrejection', this.handleUnhandledRejection);
    }
  }

  handleGlobalError = (event: ErrorEvent) => {
    console.error('[Global Error]', event.message, event.error?.stack);
    this.setState({
      hasError: true,
      error: event.error || new Error(event.message),
      errorInfo: null,
    });
  };

  handleUnhandledRejection = (event: PromiseRejectionEvent) => {
    const error = event.reason instanceof Error 
      ? event.reason 
      : new Error(String(event.reason));
    console.error('[Unhandled Promise Rejection]', error.message, error.stack);
    this.setState({
      hasError: true,
      error,
      errorInfo: null,
    });
  };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    // Log error to console (gets intercepted and sent to ordox console panel)
    console.error(
      '[App Error] Critical error caught at app level:',
      error.message,
      '\n\nStack:',
      error.stack,
      '\n\nComponent Stack:',
      errorInfo.componentStack
    );

    this.setState({ errorInfo });
  }

  handleRestart = () => {
    this.setState({
      hasError: false,
      error: null,
      errorInfo: null,
      copied: false,
    });
  };

  handleCopy = async () => {
    const { error, errorInfo } = this.state;

    const errorText = [
      'App Error - Critical error caught at app level',
      '',
      `Error: ${error?.message || 'Unknown error'}`,
      '',
      error?.stack ? `Stack Trace:\n${error.stack}` : '',
      '',
      errorInfo?.componentStack ? `Component Stack:${errorInfo.componentStack}` : '',
    ].filter(Boolean).join('\n');

    if (Platform.OS !== 'web') return;

    try {
      // Try modern clipboard API first
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(errorText);
        this.setState({ copied: true });
        setTimeout(() => this.setState({ copied: false }), 2000);
        return;
      }
    } catch {
      // Clipboard API failed (likely iframe restriction), use fallback
    }

    // Fallback for iframes: use execCommand with textarea
    try {
      const textarea = document.createElement('textarea');
      textarea.value = errorText;
      textarea.style.position = 'fixed';
      textarea.style.left = '-9999px';
      textarea.style.top = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      const success = document.execCommand('copy');
      document.body.removeChild(textarea);
      if (success) {
        this.setState({ copied: true });
        setTimeout(() => this.setState({ copied: false }), 2000);
      }
    } catch (e) {
      console.error('Failed to copy error:', e);
    }
  };

  render() {
    if (this.state.hasError) {
      const { error, errorInfo } = this.state;

      return (
        <View style={styles.container}>
          <View style={styles.errorBox}>
            <Text style={styles.icon}>!</Text>
            <Text style={styles.title}>Something Went Wrong</Text>
            <Text style={styles.subtitle}>The app encountered an unexpected error</Text>
            
            <ScrollView style={styles.scrollContainer} contentContainerStyle={styles.scrollContent}>
              <Text style={styles.errorMessage}>
                {error?.message || 'An unknown error occurred'}
              </Text>
              
              {error?.stack && (
                <View style={styles.stackContainer}>
                  <Text style={styles.stackTitle}>Stack Trace:</Text>
                  <Text style={styles.stackText}>{error.stack}</Text>
                </View>
              )}
              
              {errorInfo?.componentStack && (
                <View style={styles.stackContainer}>
                  <Text style={styles.stackTitle}>Component Stack:</Text>
                  <Text style={styles.stackText}>{errorInfo.componentStack}</Text>
                </View>
              )}
            </ScrollView>

            <View style={styles.buttonRow}>
              <TouchableOpacity style={styles.restartButton} onPress={this.handleRestart}>
                <Text style={styles.restartButtonText}>Restart App</Text>
              </TouchableOpacity>
              
              {Platform.OS === 'web' && (
                <TouchableOpacity 
                  style={[styles.copyButton, this.state.copied && styles.copyButtonSuccess]} 
                  onPress={this.handleCopy}
                >
                  <Text style={styles.copyButtonText}>
                    {this.state.copied ? 'Copied!' : 'Copy Error'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
            
            <Text style={styles.hint}>
              Check the console for full error details
            </Text>
          </View>
        </View>
      );
    }

    return this.props.children;
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0d0d0d',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  errorBox: {
    backgroundColor: '#1a1a1a',
    borderRadius: 16,
    borderWidth: 2,
    borderColor: '#ff4444',
    padding: 24,
    maxWidth: 500,
    width: '100%',
    maxHeight: '90%',
    alignItems: 'center',
  },
  icon: {
    fontSize: 48,
    fontWeight: 'bold',
    color: '#ff4444',
    marginBottom: 16,
    width: 64,
    height: 64,
    lineHeight: 64,
    textAlign: 'center',
    backgroundColor: '#2d1f1f',
    borderRadius: 32,
    overflow: 'hidden',
  },
  title: {
    color: '#ff4444',
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 8,
    textAlign: 'center',
  },
  subtitle: {
    color: '#999999',
    fontSize: 14,
    marginBottom: 20,
    textAlign: 'center',
  },
  scrollContainer: {
    maxHeight: 280,
    width: '100%',
    marginBottom: 20,
  },
  scrollContent: {
    paddingBottom: 10,
  },
  errorMessage: {
    color: '#ffffff',
    fontSize: 15,
    lineHeight: 22,
    marginBottom: 16,
    textAlign: 'center',
  },
  stackContainer: {
    backgroundColor: '#0d0d0d',
    borderRadius: 8,
    padding: 12,
    marginTop: 12,
    width: '100%',
  },
  stackTitle: {
    color: '#666666',
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 8,
    textTransform: 'uppercase',
  },
  stackText: {
    color: '#aaaaaa',
    fontSize: 10,
    fontFamily: 'monospace',
    lineHeight: 14,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 16,
    width: '100%',
  },
  restartButton: {
    flex: 1,
    backgroundColor: '#ff4444',
    paddingVertical: 14,
    paddingHorizontal: 32,
    borderRadius: 8,
    alignItems: 'center',
  },
  restartButtonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
  },
  copyButton: {
    flex: 1,
    backgroundColor: '#444444',
    paddingVertical: 14,
    paddingHorizontal: 32,
    borderRadius: 8,
    alignItems: 'center',
  },
  copyButtonSuccess: {
    backgroundColor: '#28a745',
  },
  copyButtonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
  },
  hint: {
    color: '#555555',
    fontSize: 12,
    textAlign: 'center',
  },
});

export default AppErrorBoundary;
