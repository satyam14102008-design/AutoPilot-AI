import {
  RATEED_ORIGIN,
  type CommandResponse,
  type ExtensionCommand,
} from '@/lib/protocol';
import {
  clearHistory,
  clearLogs,
  getHistory,
  getLogs,
  getSettings,
  resetSettings,
  updateSettings,
} from '@/lib/storage';
import { recordLog } from '@/lib/logger';
import { AgentController } from './controller';

const controller = new AgentController();

chrome.runtime.onInstalled.addListener(async (details) => {
  await controller.ensureHydrated();
  const settings = await getSettings();
  if (details.reason === 'install' && !settings.onboardingComplete) {
    await chrome.tabs.create({ url: chrome.runtime.getURL('onboarding.html') });
  }
  await recordLog('info', 'agent_initialized', `AutoPilot AI ${details.reason} completed.`);
});

chrome.tabs.onActivated.addListener(() => {
  void controller.refreshTab();
});

chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && tab.url?.startsWith(RATEED_ORIGIN)) {
    void controller.refreshTab();
  }
});

chrome.runtime.onMessage.addListener(
  (
    message: ExtensionCommand,
    sender,
    sendResponse: (response: CommandResponse) => void
  ) => {
    if (!message || typeof message !== 'object' || !('type' in message)) {
      return false;
    }

    const senderTabId = sender.tab?.id ?? null;
    if (senderTabId) {
      controller.setPreferredTabId(senderTabId);
    }

    (async () => {
      try {
        switch (message.type) {
          case 'STATE_GET':
            sendResponse({ ok: true, data: await controller.ensureHydrated() });
            break;

          case 'REFRESH_TAB':
            sendResponse({ ok: true, data: await controller.refreshTab() });
            break;

          case 'AGENT_START':
            sendResponse({ ok: true, data: await controller.startAgent(false) });
            break;

          case 'AGENT_ANALYZE_CURRENT':
            sendResponse({ ok: true, data: await controller.startAgent(true) });
            break;

          case 'AGENT_PAUSE':
            sendResponse({ ok: true, data: await controller.pause() });
            break;

          case 'AGENT_RESUME':
            sendResponse({ ok: true, data: await controller.resume() });
            break;

          case 'AGENT_EMERGENCY_STOP':
            sendResponse({ ok: true, data: await controller.emergencyStop() });
            break;

          case 'AGENT_RETRY':
            sendResponse({ ok: true, data: await controller.startAgent(false) });
            break;

          case 'AGENT_RESET_SESSION':
            sendResponse({ ok: true, data: await controller.resetSession() });
            break;

          case 'AGENT_RESET_AND_START':
            await controller.resetSession(true);
            sendResponse({ ok: true, data: await controller.startAgent(false) });
            break;

          case 'REVIEW_APPROVE':
            sendResponse({ ok: true, data: await controller.approveReview(message.optionIndex) });
            break;

          case 'REVIEW_CHOOSE_OTHER':
            sendResponse({ ok: true, data: await controller.approveReview(message.optionIndex) });
            break;

          case 'REVIEW_SKIP':
            sendResponse({ ok: true, data: await controller.skipReview() });
            break;

          case 'MODE_SET': {
            const res = await controller.setMode(message.mode, message.confirmedPracticeAndTerms);
            sendResponse(res);
            break;
          }

          case 'SECTION_MARK_GRADED':
            sendResponse({
              ok: true,
              data: await controller.toggleManualGraded(message.url, message.marked),
            });
            break;

          case 'GEMINI_TEST_CONNECTION': {
            const result = await controller.testConnection(message.apiKey, message.model);
            sendResponse({ ok: result.ok, data: result, error: result.error });
            break;
          }

          case 'SETTINGS_UPDATE':
            sendResponse({ ok: true, data: await controller.applySettingsPatch(message.patch) });
            break;

          case 'SETTINGS_RESET':
            await resetSettings();
            await controller.resetSession();
            await recordLog('info', 'settings_reset', 'Settings reset to defaults.');
            sendResponse({ ok: true, data: await getSettings() });
            break;

          case 'LOGS_GET':
            sendResponse({ ok: true, data: await getLogs() });
            break;

          case 'LOGS_CLEAR':
            await clearLogs();
            try {
              await chrome.runtime.sendMessage({ type: 'LOGS_CLEARED' });
            } catch {
              // Ignore if no listeners open
            }
            sendResponse({ ok: true });
            break;

          case 'HISTORY_GET':
            sendResponse({ ok: true, data: await getHistory() });
            break;

          case 'HISTORY_CLEAR':
            await clearHistory();
            sendResponse({ ok: true });
            break;

          case 'OPEN_SIDEPANEL': {
            const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
            if (active?.windowId !== undefined) {
              await chrome.sidePanel.open({ windowId: active.windowId });
            }
            sendResponse({ ok: true });
            break;
          }

          case 'OPEN_OPTIONS':
            await chrome.runtime.openOptionsPage();
            sendResponse({ ok: true });
            break;

          case 'OPEN_ONBOARDING':
            await chrome.tabs.create({ url: chrome.runtime.getURL('onboarding.html') });
            sendResponse({ ok: true });
            break;

          case 'OPEN_RATEED': {
            const existing = await chrome.tabs.query({ url: `${RATEED_ORIGIN}/*` });
            if (existing[0]?.id) {
              await chrome.tabs.update(existing[0].id, { active: true });
              if (existing[0].windowId) {
                await chrome.windows.update(existing[0].windowId, { focused: true });
              }
            } else {
              await chrome.tabs.create({ url: `${RATEED_ORIGIN}/dashboard` });
            }
            sendResponse({ ok: true });
            break;
          }

          case 'ONBOARDING_COMPLETE':
            await updateSettings({ onboardingComplete: true });
            sendResponse({ ok: true });
            break;

          default:
            sendResponse({ ok: false, error: 'Unsupported command.' });
        }
      } catch (err) {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : 'Unexpected background error.',
        });
      }
    })();

    return true;
  }
);
