const MAX_LOGS = 250;
const entries = [];

export function logInfo(scope, message, data = null) {
  pushEntry('INFO', scope, message, data);
}

export function logWarn(scope, message, data = null) {
  pushEntry('WARN', scope, message, data);
}

export function logError(scope, message, data = null) {
  pushEntry('ERROR', scope, message, data);
}

function pushEntry(level, scope, message, data) {
  const stamp = new Date().toISOString().slice(11, 23);
  const extra = data ? ` ${safeSerialize(data)}` : '';
  entries.push(`[${stamp}] [${level}] [${scope}] ${message}${extra}`);
  if (entries.length > MAX_LOGS) {
    entries.splice(0, entries.length - MAX_LOGS);
  }
}

function safeSerialize(obj) {
  try {
    if (obj instanceof Error) return obj.message;
    const text = typeof obj === 'string' ? obj : JSON.stringify(obj);
    return text.slice(0, 220);
  } catch {
    return '';
  }
}

export function getDiagnosticLogs() {
  return entries.slice();
}

export function clearDiagnosticLogs() {
  entries.length = 0;
}
