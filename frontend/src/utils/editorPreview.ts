import { Platform } from 'react-native';

export function getEditorParentOrigin(): string | undefined {
  if (!__DEV__ || Platform.OS !== 'web' || typeof window === 'undefined' || window.parent === window) {
    return;
  }

  const configuredOrigin = process.env.EXPO_PUBLIC_ORDOX_EDITOR_ORIGIN;
  if (!configuredOrigin || !document.referrer) return;

  try {
    const editor = new URL(configuredOrigin);
    if (
      ['http:', 'https:'].includes(editor.protocol) &&
      editor.origin === configuredOrigin &&
      new URL(document.referrer).origin === editor.origin
    ) {
      return editor.origin;
    }
  } catch {
    // No bridge is installed for malformed configuration or missing referrer.
  }
}
