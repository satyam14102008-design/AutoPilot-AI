import { RATEED_ORIGIN } from './protocol';

export async function captureRateedTabScreenshot(
  windowId: number,
  tabUrl: string | undefined
): Promise<string | null> {
  if (!tabUrl || !tabUrl.startsWith(RATEED_ORIGIN)) {
    return null;
  }

  try {
    const dataUrl = await chrome.tabs.captureVisibleTab(windowId, {
      format: 'png',
    });
    if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')) {
      return dataUrl;
    }
    return null;
  } catch {
    return null;
  }
}
