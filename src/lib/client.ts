import type {
  AgentSnapshot,
  BroadcastEvent,
  CommandResponse,
  ExtensionCommand,
  LogEntry,
  SessionHistoryItem,
  Settings,
} from './protocol';
import { getHistory, getLogs, getSettings, getSnapshot } from './storage';
import { applyTheme, subscribeSystemTheme } from './theme';
import { useEffect, useState } from 'react';

export async function sendCommand<T = unknown>(
  command: ExtensionCommand
): Promise<CommandResponse<T>> {
  try {
    const response = (await chrome.runtime.sendMessage(command)) as
      | CommandResponse<T>
      | undefined;
    if (!response) {
      return { ok: false, error: 'No response from background service worker.' };
    }
    return response;
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Failed to reach background worker.',
    };
  }
}

export function useExtensionState() {
  const [snapshot, setSnapshot] = useState<AgentSnapshot | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [history, setHistory] = useState<SessionHistoryItem[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let mounted = true;

    async function hydrate() {
      const [snap, cfg, logList, histList] = await Promise.all([
        getSnapshot(),
        getSettings(),
        getLogs(),
        getHistory(),
      ]);
      if (!mounted) return;
      applyTheme(cfg.theme, cfg.reducedMotion);
      setSnapshot(snap);
      setSettings(cfg);
      setLogs(logList);
      setHistory(histList);
      setReady(true);

      // Ask background to refresh active Rateed AI tab detection immediately
      void sendCommand({ type: 'REFRESH_TAB' });
    }

    void hydrate();

    const onMessage = (message: BroadcastEvent) => {
      if (!mounted || !message || typeof message !== 'object') return;
      if (message.type === 'STATE_UPDATED') {
        setSnapshot(message.snapshot);
      } else if (message.type === 'LOG_ADDED') {
        setLogs((prev) => [message.entry, ...prev].slice(0, 500));
      } else if (message.type === 'LOGS_CLEARED') {
        setLogs([]);
      }
    };

    const onStorageChanged = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string
    ) => {
      if (!mounted || areaName !== 'local') return;
      if (changes['autopilot.settings']?.newValue) {
        const nextCfg = changes['autopilot.settings'].newValue as Settings;
        applyTheme(nextCfg.theme, nextCfg.reducedMotion);
        setSettings(nextCfg);
      }
      if (changes['autopilot.snapshot']?.newValue) {
        setSnapshot(changes['autopilot.snapshot'].newValue as AgentSnapshot);
      }
      if (changes['autopilot.logs']?.newValue) {
        setLogs(changes['autopilot.logs'].newValue as LogEntry[]);
      }
      if (changes['autopilot.history']?.newValue) {
        setHistory(changes['autopilot.history'].newValue as SessionHistoryItem[]);
      }
    };

    chrome.runtime.onMessage.addListener(onMessage);
    chrome.storage.onChanged.addListener(onStorageChanged);

    return () => {
      mounted = false;
      chrome.runtime.onMessage.removeListener(onMessage);
      chrome.storage.onChanged.removeListener(onStorageChanged);
    };
  }, []);

  useEffect(() => {
    if (!settings) return;
    applyTheme(settings.theme, settings.reducedMotion);
    if (settings.theme !== 'system') return;
    return subscribeSystemTheme(() => applyTheme(settings.theme, settings.reducedMotion));
  }, [settings?.theme, settings?.reducedMotion]);

  return { snapshot, settings, logs, history, ready, sendCommand };
}

export function useCountUp(target: number, durationMs = 260): number {
  const [display, setDisplay] = useState(target);

  useEffect(() => {
    if (display === target) return;
    const reduced =
      document.documentElement.getAttribute('data-reduced-motion') === 'true' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setDisplay(target);
      return;
    }

    const start = display;
    const delta = target - start;
    const startedAt = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - startedAt) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(start + delta * eased));
      if (t < 1) {
        raf = requestAnimationFrame(tick);
      }
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, durationMs]);

  return display;
}

export function useElapsedMs(
  startedAt: number | null,
  endedAt: number | null,
  baseElapsedMs: number,
  running: boolean
): number {
  const [elapsed, setElapsed] = useState(baseElapsedMs);

  useEffect(() => {
    if (!startedAt) {
      setElapsed(0);
      return;
    }
    if (endedAt || !running) {
      setElapsed(baseElapsedMs || Math.max(0, (endedAt ?? Date.now()) - startedAt));
      return;
    }

    const update = () => setElapsed(Math.max(0, Date.now() - startedAt));
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [startedAt, endedAt, baseElapsedMs, running]);

  return elapsed;
}
