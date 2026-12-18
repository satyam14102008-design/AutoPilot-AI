import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  appendLog,
  clearLogs,
  getLogs,
  getSettings,
  maskApiKey,
  resetSettings,
  updateSettings,
} from '@/lib/storage';
import { DEFAULT_SETTINGS } from '@/lib/protocol';

const memoryStore = new Map<string, unknown>();

beforeEach(() => {
  memoryStore.clear();
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: vi.fn(async (key: string) => ({ [key]: memoryStore.get(key) })),
        set: vi.fn(async (items: Record<string, unknown>) => {
          for (const [k, v] of Object.entries(items)) {
            memoryStore.set(k, v);
          }
        }),
      },
    },
  });
});

describe('Storage wrapper', () => {
  it('returns default settings when storage is empty', async () => {
    const cfg = await getSettings();
    expect(cfg.mode).toBe('assistance');
    expect(cfg.geminiModel).toBe(DEFAULT_SETTINGS.geminiModel);
    expect(cfg.visionFallbackEnabled).toBe(false);
    expect(cfg.autoAdvanceNextModule).toBe(true);
  });

  it('updates nested collapsibleSections without losing other keys', async () => {
    await updateSettings({
      collapsibleSections: { siteInfo: false },
    });
    const cfg = await getSettings();
    expect(cfg.collapsibleSections.siteInfo).toBe(false);
    expect(cfg.collapsibleSections.question).toBe(true);
    expect(cfg.collapsibleSections.recommendation).toBe(true);
  });

  it('resets settings back to clean defaults', async () => {
    await updateSettings({ geminiApiKey: 'secret-test', mode: 'authorized-auto' });
    const reset = await resetSettings();
    expect(reset.geminiApiKey).toBe('');
    expect(reset.mode).toBe('assistance');
  });

  it('appends and clears real log entries', async () => {
    await appendLog({
      id: '1',
      timestamp: Date.now(),
      level: 'info',
      event: 'tab_detected',
      description: 'Connected to student.rateed.ai',
    });
    const logs = await getLogs();
    expect(logs).toHaveLength(1);
    expect(logs[0].event).toBe('tab_detected');

    await clearLogs();
    expect(await getLogs()).toEqual([]);
  });

  it('masks API keys safely', () => {
    expect(maskApiKey('')).toBe('');
    expect(maskApiKey('short')).toBe('••••••••');
    expect(maskApiKey('AIzaSy1234567890abcd')).toBe('AIza••••abcd');
  });
});
