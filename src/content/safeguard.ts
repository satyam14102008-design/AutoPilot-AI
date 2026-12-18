import type { SafeguardStatus } from '@/lib/protocol';

const GRADED_URL_PATTERNS = [
  /\/exam\b/i,
  /\/proctor/i,
  /\/assessment\b/i,
  /\/midterm\b/i,
  /\/final\b/i,
  /\/lockdown\b/i,
];

function isVisible(el: Element): boolean {
  const htmlEl = el as HTMLElement;
  const style = window.getComputedStyle(htmlEl);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false;
  }
  const rect = htmlEl.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

export function detectSafeguards(
  indicators: string[],
  manuallyMarkedGraded: boolean,
  activeRoot: Element | null
): SafeguardStatus {
  const reasons: string[] = [];

  if (manuallyMarkedGraded) {
    reasons.push('manually marked graded');
  }

  const pathname = window.location.pathname;
  for (const pattern of GRADED_URL_PATTERNS) {
    if (pattern.test(pathname)) {
      reasons.push(`url matches ${pattern.source}`);
    }
  }

  // Scan the active Concept Check modal (preferred) or visible top header/alerts
  const scanTarget = activeRoot ?? document.body;
  const visibleText = (scanTarget?.textContent ?? '').toLowerCase();

  for (const raw of indicators) {
    const keyword = raw.trim().toLowerCase();
    if (!keyword) continue;
    if (visibleText.includes(keyword)) {
      reasons.push(`page text contains "${raw.trim()}"`);
    }
  }

  // Detect live countdown timer elements inside an active modal/dialog
  if (activeRoot) {
    const candidates = activeRoot.querySelectorAll(
      '[class*="timer" i], [class*="countdown" i], [data-timer], [aria-label*="time remaining" i], [aria-label*="timer" i]'
    );
    for (const el of candidates) {
      if (!isVisible(el)) continue;
      const text = (el.textContent ?? '').trim();
      if (/\b\d{1,2}:\d{2}(?::\d{2})?\b/.test(text)) {
        reasons.push(`countdown timer detected (${text.slice(0, 12)})`);
        break;
      }
    }
  }

  const uniqueReasons = [...new Set(reasons)];
  return {
    isGradedOrProctored: uniqueReasons.some((r) => r !== 'manually marked graded'),
    manuallyMarkedGraded,
    reasons: uniqueReasons,
  };
}
