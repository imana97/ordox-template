// Console interceptor for Ordox editor
// This intercepts console methods and sends logs to the parent window (web only)

import { getEditorParentOrigin } from './editorPreview';

let isInitialized = false;

// Safely serialize any value, handling circular references and special objects
function safeSerialize(value: any, seen = new WeakSet()): string {
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  
  const type = typeof value;
  
  if (type === 'string') return value;
  if (type === 'number' || type === 'boolean') return String(value);
  if (type === 'function') return `[Function: ${value.name || 'anonymous'}]`;
  if (type === 'symbol') return value.toString();
  
  if (type === 'object') {
    // Handle circular references
    if (seen.has(value)) return '[Circular]';
    seen.add(value);
    
    // Handle special object types
    if (value instanceof Error) {
      return `${value.name}: ${value.message}${value.stack ? '\n' + value.stack : ''}`;
    }
    
    if (value instanceof Date) {
      return value.toISOString();
    }
    
    // Handle Event objects (including SyntheticEvent)
    if (value.nativeEvent || value.target || value.type) {
      const eventInfo: Record<string, any> = {
        type: value.type,
      };
      if (value.target?.tagName) eventInfo.target = value.target.tagName;
      if (value.key) eventInfo.key = value.key;
      if (value.keyCode) eventInfo.keyCode = value.keyCode;
      return `[Event: ${JSON.stringify(eventInfo)}]`;
    }
    
    if (Array.isArray(value)) {
      const items = value.slice(0, 100).map(item => safeSerialize(item, seen));
      return `[${items.join(', ')}${value.length > 100 ? ', ...' : ''}]`;
    }
    
    // Regular object - try to serialize safely
    try {
      const keys = Object.keys(value).slice(0, 50);
      const pairs = keys.map(key => {
        try {
          return `${key}: ${safeSerialize(value[key], seen)}`;
        } catch {
          return `${key}: [Error]`;
        }
      });
      return `{${pairs.join(', ')}${Object.keys(value).length > 50 ? ', ...' : ''}}`;
    } catch {
      return '[Object]';
    }
  }
  
  return String(value);
}

export function initializeConsoleInterceptor() {
  const editorOrigin = getEditorParentOrigin();
  if (!editorOrigin || isInitialized) return;
  isInitialized = true;

  const sendToParent = (level: string, args: any[], timestamp: number) => {
    if (typeof window !== 'undefined' && window.parent !== window) {
      try {
        window.parent.postMessage(
          {
            type: 'console',
            level,
            args: args.map((a) => safeSerialize(a)),
            timestamp,
          },
          editorOrigin
        );
      } catch {
        // Ignore errors from postMessage
      }
    }
  };

  ['log', 'info', 'warn', 'error'].forEach((level) => {
    const original = (console as any)[level];
    (console as any)[level] = (...args: any[]) => {
      // Always call original console method
      original(...args);

      const timestamp = Date.now();

      // Send to parent window (Ordox will persist it)
      sendToParent(level, args, timestamp);
    };
  });
}

