import { getEditorParentOrigin } from './editorPreview';

/**
 * Send navigation state to parent window (Ordox editor)
 */
export function sendNavigationState(route: string) {
  const editorOrigin = getEditorParentOrigin();
  if (!editorOrigin) return;

  try {
    window.parent.postMessage(
      {
        type: 'navigation',
        route,
      },
      editorOrigin
    );
  } catch {
    // Ignore errors from postMessage
  }
}


