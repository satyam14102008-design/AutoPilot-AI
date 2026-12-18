import {
  DEFAULT_SETTINGS,
  INITIAL_SNAPSHOT,
  type AgentSnapshot,
  type LogEntry,
  type SessionHistoryItem,
  type Settings,
} from './protocol';

export const STORAGE_KEYS = {
  settings: 'autopilot.settings',
  snapshot: 'autopilot.snapshot',
  logs: 'autopilot.logs',
  history: 'autopilot.history',
} as const;

const MAX_LOGS = 500;
const MAX_HISTORY = 100;

function getStorageArea(): chrome.storage.LocalStorageArea {
  return chrome.storage.local;
}

const DEPRECATED_MODELS = new Set([
  'gemini-2.5-flash',
  'gemini-2.0-flash',
  'gemini-2.5-pro',
]);

export async function getSettings(): Promise<Settings> {
  const result = await getStorageArea().get(STORAGE_KEYS.settings);
  const stored = result[STORAGE_KEYS.settings] as Partial<Settings> | undefined;
  const resolvedModel =
    stored?.geminiModel && !DEPRECATED_MODELS.has(stored.geminiModel)
      ? stored.geminiModel
      : DEFAULT_SETTINGS.geminiModel;

  return {
    ...DEFAULT_SETTINGS,
    ...(stored ?? {}),
    geminiModel: resolvedModel,
    collapsibleSections: {
      ...DEFAULT_SETTINGS.collapsibleSections,
      ...(stored?.collapsibleSections ?? {}),
    },
    gradedIndicators: Array.isArray(stored?.gradedIndicators)
      ? stored.gradedIndicators
      : [...DEFAULT_SETTINGS.gradedIndicators],
  };
}

export async function saveSettings(settings: Settings): Promise<Settings> {
  await getStorageArea().set({ [STORAGE_KEYS.settings]: settings });
  return settings;
}

export async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  const current = await getSettings();
  const next: Settings = {
    ...current,
    ...patch,
    collapsibleSections: patch.collapsibleSections
      ? { ...current.collapsibleSections, ...patch.collapsibleSections }
      : current.collapsibleSections,
    gradedIndicators: patch.gradedIndicators
      ? [...patch.gradedIndicators]
      : current.gradedIndicators,
  };
  await saveSettings(next);
  return next;
}

export async function resetSettings(): Promise<Settings> {
  const fresh: Settings = {
    ...DEFAULT_SETTINGS,
    collapsibleSections: { ...DEFAULT_SETTINGS.collapsibleSections },
    gradedIndicators: [...DEFAULT_SETTINGS.gradedIndicators],
  };
  await saveSettings(fresh);
  return fresh;
}

export async function getSnapshot(): Promise<AgentSnapshot> {
  const result = await getStorageArea().get(STORAGE_KEYS.snapshot);
  const stored = result[STORAGE_KEYS.snapshot] as Partial<AgentSnapshot> | undefined;
  if (!stored) {
    return structuredClone(INITIAL_SNAPSHOT);
  }
  return {
    ...structuredClone(INITIAL_SNAPSHOT),
    ...stored,
    gemini: {
      ...INITIAL_SNAPSHOT.gemini,
      ...(stored.gemini ?? {}),
    },
    session: {
      ...INITIAL_SNAPSHOT.session,
      ...(stored.session ?? {}),
    },
    manuallyGradedUrls: Array.isArray(stored.manuallyGradedUrls)
      ? stored.manuallyGradedUrls
      : [],
  };
}

export async function saveSnapshot(snapshot: AgentSnapshot): Promise<void> {
  await getStorageArea().set({ [STORAGE_KEYS.snapshot]: snapshot });
}

export async function getLogs(): Promise<LogEntry[]> {
  const result = await getStorageArea().get(STORAGE_KEYS.logs);
  const raw = result[STORAGE_KEYS.logs];
  return Array.isArray(raw) ? (raw as LogEntry[]) : [];
}

export async function appendLog(entry: LogEntry): Promise<LogEntry[]> {
  const current = await getLogs();
  const next = [entry, ...current].slice(0, MAX_LOGS);
  await getStorageArea().set({ [STORAGE_KEYS.logs]: next });
  return next;
}

export async function clearLogs(): Promise<void> {
  await getStorageArea().set({ [STORAGE_KEYS.logs]: [] });
}

export async function getHistory(): Promise<SessionHistoryItem[]> {
  const result = await getStorageArea().get(STORAGE_KEYS.history);
  const raw = result[STORAGE_KEYS.history];
  return Array.isArray(raw) ? (raw as SessionHistoryItem[]) : [];
}

export async function appendHistory(item: SessionHistoryItem): Promise<SessionHistoryItem[]> {
  const current = await getHistory();
  const next = [item, ...current].slice(0, MAX_HISTORY);
  await getStorageArea().set({ [STORAGE_KEYS.history]: next });
  return next;
}

export async function clearHistory(): Promise<void> {
  await getStorageArea().set({ [STORAGE_KEYS.history]: [] });
}

export function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}
