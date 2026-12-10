import React, { Component, ErrorInfo, ReactNode } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Platform } from 'react-native';

interface Props {
  children: ReactNode;
  screenName?: string;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
  copied: boolean;
}

/**
 * Error Boundary for screens - catches runtime errors and displays
 * a fallback UI instead of crashing the entire app.
 * 
 * Errors are logged to console (which gets intercepted and sent to ordox).
 */
class ScreenErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
      copied: false,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    // Log error to console (gets intercepted and sent to ordox console panel)
    console.error(
      `[Screen Error] ${this.props.screenName || 'Unknown Screen'}:`,
      error.message,
      '\n\nStack:',
      error.stack,
      '\n\nComponent Stack:',
      errorInfo.componentStack
    );

    this.setState({ errorInfo });
  }

  handleRetry = () => {
    this.setState({
      hasError: false,
      error: null,
      errorInfo: null,
      copied: false,
    });
  };

  handleCopy = async () => {
    const { error, errorInfo } = this.state;
    const { screenName } = this.props;

    const errorText = [
      `Screen Error${screenName ? ` in ${screenName}` : ''}`,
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
      const { screenName } = this.props;

      return (
        <View style={styles.container}>
          <View style={styles.errorBox}>
            <Text style={styles.title}>Screen Error</Text>
            {screenName && (
              <Text style={styles.screenName}>in {screenName}</Text>
            )}
            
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
              <TouchableOpacity style={styles.retryButton} onPress={this.handleRetry}>
                <Text style={styles.retryButtonText}>Retry</Text>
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
    backgroundColor: '#1a1a1a',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  errorBox: {
    backgroundColor: '#2d1f1f',
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#dc3545',
    padding: 20,
    maxWidth: 500,
    width: '100%',
    maxHeight: '80%',
  },
  title: {
    color: '#dc3545',
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 4,
  },
  screenName: {
    color: '#ff6b6b',
    fontSize: 14,
    marginBottom: 16,
  },
  scrollContainer: {
    maxHeight: 300,
    marginBottom: 16,
  },
  scrollContent: {
    paddingBottom: 10,
  },
  errorMessage: {
    color: '#ffffff',
    fontSize: 16,
    lineHeight: 24,
    marginBottom: 16,
  },
  stackContainer: {
    backgroundColor: '#1a1a1a',
    borderRadius: 8,
    padding: 12,
    marginTop: 12,
  },
  stackTitle: {
    color: '#888888',
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 8,
    textTransform: 'uppercase',
  },
  stackText: {
    color: '#cccccc',
    fontSize: 11,
    fontFamily: 'monospace',
    lineHeight: 16,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 12,
  },
  retryButton: {
    flex: 1,
    backgroundColor: '#dc3545',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 8,
    alignItems: 'center',
  },
  retryButtonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
  },
  copyButton: {
    flex: 1,
    backgroundColor: '#444444',
    paddingVertical: 12,
    paddingHorizontal: 24,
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
    color: '#666666',
    fontSize: 12,
    textAlign: 'center',
  },
});

export default ScreenErrorBoundary;

