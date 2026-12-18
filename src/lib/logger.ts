import type { LogEntry, LogLevel } from './protocol';
import { appendLog } from './storage';

let counter = 0;

function createId(): string {
  counter += 1;
  return `${Date.now()}-${counter}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createLogEntry(
  level: LogLevel,
  event: string,
  description: string,
  extra?: Pick<LogEntry, 'latencyMs' | 'model' | 'tokens' | 'errorText' | 'details'>
): LogEntry {
  return {
    id: createId(),
    timestamp: Date.now(),
    level,
    event,
    description,
    ...extra,
  };
}

export async function recordLog(
  level: LogLevel,
  event: string,
  description: string,
  extra?: Pick<LogEntry, 'latencyMs' | 'model' | 'tokens' | 'errorText' | 'details'>
): Promise<LogEntry> {
  const entry = createLogEntry(level, event, description, extra);
  await appendLog(entry);
  try {
    await chrome.runtime.sendMessage({ type: 'LOG_ADDED', entry });
  } catch {
    // No listeners open; persisted in storage.
  }
  return entry;
}

export function formatTimeMono(timestamp: number): string {
  const d = new Date(timestamp);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
