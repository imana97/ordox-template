// Screenshot handler for Ordox editor
// Listens for screenshot requests from parent window and captures the current view (web only)

import { getEditorParentOrigin } from './editorPreview';

let isInitialized = false;

/**
 * Capture the current screen as a base64 image
 * Uses html2canvas for web platform
 */
async function captureScreenshot(width: number, height: number): Promise<string> {
  // Dynamically import html2canvas (only available on web)
  const html2canvas = (await import('html2canvas')).default;
  
  // Find the root element to capture
  const rootElement = document.getElementById('root') || document.body;
  
  const canvas = await html2canvas(rootElement, {
    width,
    height,
    useCORS: true,
    allowTaint: true,
    logging: false,
  });
  
  // Convert to base64 PNG
  return canvas.toDataURL('image/png');
}

/**
 * Initialize the screenshot handler
 * Listens for 'screenshot-request' messages from parent window
 */
export function initializeScreenshotHandler() {
  const editorOrigin = getEditorParentOrigin();
  if (!editorOrigin || isInitialized) return;
  isInitialized = true;

  window.addEventListener('message', async (event) => {
    if (
      event.source !== window.parent ||
      event.origin !== editorOrigin ||
      event.data?.type !== 'screenshot-request'
    ) return;

    const { requestId, width, height } = event.data;
    if (
      typeof requestId !== 'string' || requestId.length > 128 ||
      !Number.isInteger(width) || width < 1 || width > 4096 ||
      !Number.isInteger(height) || height < 1 || height > 4096
    ) return;
    
    try {
      console.log(`[Screenshot] Capturing ${width}x${height}...`);
      const imageData = await captureScreenshot(width, height);
      
      window.parent.postMessage({
        type: 'screenshot-response',
        requestId,
        success: true,
        imageData,
        width,
        height,
      }, editorOrigin);
      
      console.log('[Screenshot] Capture complete');
    } catch (error) {
      console.error('[Screenshot] Capture failed:', error);
      
      window.parent.postMessage({
        type: 'screenshot-response',
        requestId,
        success: false,
        error: 'Screenshot capture failed',
      }, editorOrigin);
    }
  });
  
  console.log('[Screenshot] Handler initialized');
}
