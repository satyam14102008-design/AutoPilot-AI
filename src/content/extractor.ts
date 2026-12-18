import type { ExtractedOption, ExtractedQuestion, PageInspection } from '@/lib/protocol';
import { detectSafeguards } from './safeguard';

function isVisible(el: Element | null): el is HTMLElement {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (el.hasAttribute('data-autopilot-ui')) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 12 && rect.height > 12;
}

function cleanText(text: string | null | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

function hashQuestion(text: string, options: ExtractedOption[]): string {
  const raw = `${text}||${options.map((o) => `${o.label}:${o.text}`).join('|')}`;
  let h = 2166136261;
  for (let i = 0; i < raw.length; i += 1) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `q-${(h >>> 0).toString(36)}`;
}

function isCompletionText(txt: string): boolean {
  return (
    /you have completed this concept check/i.test(txt) ||
    /\b\d+\s*\/\s*\d+\s*correct\b/i.test(txt) ||
    /concept check complete/i.test(txt) ||
    /perfect score/i.test(txt)
  );
}

/**
 * Finds a Rateed AI Concept Check completion / score summary modal
 * (e.g. "5/5 Correct — You have completed this concept check").
 */
export function findCompletionModal(): HTMLElement | null {
  const dialogs = Array.from(
    document.querySelectorAll('[role="dialog"], [aria-modal="true"]')
  )
    .filter(isVisible)
    .reverse();

  for (const dialog of dialogs) {
    const txt = cleanText(dialog.textContent);
    if (isCompletionText(txt) && !/question\s+\d+\s+of\s+\d+/i.test(txt)) {
      return dialog;
    }
  }

  const allEls = Array.from(document.querySelectorAll('h1, h2, h3, h4, div, p, span'));
  for (let i = allEls.length - 1; i >= 0; i -= 1) {
    const el = allEls[i];
    if (!isVisible(el)) continue;
    const text = cleanText(el.textContent);
    if (!text || text.length > 220 || !isCompletionText(text)) continue;
    let current: HTMLElement | null = el;
    for (let depth = 0; depth < 8 && current && current !== document.body; depth += 1) {
      const rect = current.getBoundingClientRect();
      const ct = cleanText(current.textContent);
      if (
        rect.width >= 260 &&
        rect.height >= 140 &&
        isCompletionText(ct) &&
        !/question\s+\d+\s+of\s+\d+/i.test(ct)
      ) {
        return current;
      }
      current = current.parentElement;
    }
  }

  return null;
}

/**
 * Dismisses the Concept Check completion / score modal so navigation can
 * continue cleanly to the next pending Topic or Module.
 */
export function dismissCompletionModal(): { dismissed: boolean; label?: string } {
  const modal = findCompletionModal();
  if (!modal) return { dismissed: false };

  const buttons = Array.from(modal.querySelectorAll('button, [role="button"]')).filter(isVisible);
  const preferred = buttons.find((btn) =>
    /\b(continue|next|done|close|ok|okay|got it|finish|back to|proceed|return)\b/i.test(
      cleanText(btn.textContent)
    )
  );
  if (preferred) {
    const label = cleanText(preferred.textContent);
    preferred.click();
    return { dismissed: true, label };
  }

  // Fallback: close icon button with aria-label or single X glyph
  const closeIcon = buttons.find((btn) => {
    const aria = (btn.getAttribute('aria-label') ?? '').toLowerCase();
    const t = cleanText(btn.textContent);
    return aria.includes('close') || aria.includes('dismiss') || t === '×' || t === '✕' || t === 'x';
  });
  if (closeIcon) {
    closeIcon.click();
    return { dismissed: true, label: 'Close' };
  }

  // Fallback: Escape key to close standard modals cleanly
  document.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true })
  );
  return { dismissed: true, label: 'Escape' };
}

function isReviewModalText(txt: string): boolean {
  return /\breview\s+\d+\s+of\s+\d+\b/i.test(txt);
}

/**
 * Finds a Rateed AI Concept Check *review* modal (e.g. "REVIEW 1 OF 5" showing
 * green "CORRECT" badge and "CLOSE" button for an already-completed topic).
 */
export function findReviewModal(): HTMLElement | null {
  const dialogs = Array.from(
    document.querySelectorAll('[role="dialog"], [aria-modal="true"]')
  )
    .filter(isVisible)
    .reverse();

  for (const dialog of dialogs) {
    const txt = cleanText(dialog.textContent);
    if (isReviewModalText(txt)) {
      return dialog;
    }
  }

  const allEls = Array.from(document.querySelectorAll('h1, h2, h3, h4, div, p, span'));
  for (let i = allEls.length - 1; i >= 0; i -= 1) {
    const el = allEls[i];
    if (!isVisible(el)) continue;
    const text = cleanText(el.textContent);
    if (!/^review\s+\d+\s+of\s+\d+$/i.test(text)) continue;
    let current: HTMLElement | null = el;
    for (let depth = 0; depth < 12 && current && current !== document.body; depth += 1) {
      const rect = current.getBoundingClientRect();
      const ct = cleanText(current.textContent);
      if (
        rect.width >= 320 &&
        rect.height >= 260 &&
        isReviewModalText(ct) &&
        (/\bclose\b/i.test(ct) || /\bnext\b/i.test(ct))
      ) {
        return current;
      }
      current = current.parentElement;
    }
  }

  return null;
}

export function closeReviewModal(): { closed: boolean; label?: string } {
  const modal = findReviewModal();
  if (!modal) return { closed: false };

  const buttons = Array.from(modal.querySelectorAll('button, [role="button"]')).filter(isVisible);
  const closeBtn = buttons.find((btn) =>
    /^(close|done|exit|cancel)$/i.test(cleanText(btn.textContent))
  );
  if (closeBtn) {
    const label = cleanText(closeBtn.textContent);
    closeBtn.click();
    return { closed: true, label };
  }

  document.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true })
  );
  return { closed: true, label: 'Escape' };
}

/**
 * Finds the active Rateed AI Concept Check question modal based on the visible
 * "Concept Check" heading and "QUESTION X OF Y" badge shown on student.rateed.ai.
 * Explicitly skips completion/score summary modals and review modals.
 */
export function findConceptCheckModal(): HTMLElement | null {
  // 1. Explicit ARIA dialogs — prefer the topmost (last) visible dialog containing QUESTION X OF Y
  const dialogs = Array.from(
    document.querySelectorAll('[role="dialog"], [aria-modal="true"]')
  )
    .filter(isVisible)
    .reverse();

  for (const dialog of dialogs) {
    const txt = cleanText(dialog.textContent);
    if (isCompletionText(txt) || isReviewModalText(txt)) continue;
    if (/question\s+\d+\s+of\s+\d+/i.test(txt)) {
      return dialog;
    }
  }

  // 2. Semantic fallback: walk up from visible "QUESTION X OF Y" badge (topmost first)
  const allEls = Array.from(document.querySelectorAll('h1, h2, h3, h4, div, span, p'));
  for (let i = allEls.length - 1; i >= 0; i -= 1) {
    const el = allEls[i];
    if (!isVisible(el)) continue;
    const text = cleanText(el.textContent);
    if (!/^question\s+\d+\s+of\s+\d+$/i.test(text)) {
      continue;
    }
    let current: HTMLElement | null = el;
    for (let depth = 0; depth < 12 && current && current !== document.body; depth += 1) {
      const rect = current.getBoundingClientRect();
      const ct = cleanText(current.textContent);
      if (isCompletionText(ct) || isReviewModalText(ct)) break;
      if (
        rect.width >= 320 &&
        rect.height >= 260 &&
        /question\s+\d+\s+of\s+\d+/i.test(ct) &&
        (/cancel/i.test(ct) || /next|submit|finish|back/i.test(ct))
      ) {
        return current;
      }
      current = current.parentElement;
    }
  }

  return null;
}

export interface OptionDomMatch {
  option: ExtractedOption;
  element: HTMLElement;
}

/**
 * Extracts clickable MCQ option cards from the Rateed AI Concept Check modal.
 * Rateed AI renders options as rows with a single letter badge (A/B/C/D) and text.
 */
export function extractOptionElements(modal: HTMLElement): OptionDomMatch[] {
  const candidates: Array<{ el: HTMLElement; label: string; text: string; top: number }> = [];
  const seenElements = new Set<HTMLElement>();

  // Strategy 1: direct button/role=radio/role=option/label elements inside modal
  const interactive = Array.from(
    modal.querySelectorAll('button, [role="radio"], [role="option"], label, li, div')
  );

  for (const node of interactive) {
    if (!isVisible(node)) continue;
    if (node.closest('[data-autopilot-ui]')) continue;
    const rect = node.getBoundingClientRect();
    // Option rows are wide horizontal cards, not huge wrappers or tiny badges
    if (rect.width < 220 || rect.height < 34 || rect.height > 180) continue;

    const fullText = cleanText(node.textContent);
    if (!fullText || fullText.length > 600) continue;

    // Exclude footer buttons / modal header / question prompt
    if (/^(cancel|back|next|submit|finish|close|concept check)$/i.test(fullText)) continue;
    if (/^question\s+\d+\s+of\s+\d+$/i.test(fullText)) continue;
    if (/\b(cancel|back)\b.*\b(next|submit)\b/i.test(fullText)) continue;

    // Look for a leading single-letter badge (A-F) as a distinct child element
    const badgeEl = Array.from(node.querySelectorAll('span, div, p, b, strong')).find((child) => {
      if (!isVisible(child)) return false;
      const t = cleanText(child.textContent);
      const r = child.getBoundingClientRect();
      return /^[A-F]$/.test(t) && r.width <= 60 && r.height <= 60 && r.left - rect.left < 100;
    });

    if (!badgeEl) continue;
    const label = cleanText(badgeEl.textContent).toUpperCase();
    const withoutLabel = cleanText(
      fullText.replace(new RegExp(`^${label}[.):\\s]*`), '')
    );
    if (!withoutLabel || withoutLabel.length < 2) continue;

    // Avoid matching both an outer container and inner container for the same option:
    // prefer the most compact element that still wraps both badge and full text.
    candidates.push({ el: node, label, text: withoutLabel, top: rect.top });
  }

  // Deduplicate by label, picking the smallest-area (tightest card) matching element
  const byLabel = new Map<string, { el: HTMLElement; label: string; text: string; top: number; area: number }>();
  for (const c of candidates) {
    const r = c.el.getBoundingClientRect();
    const area = r.width * r.height;
    const existing = byLabel.get(c.label);
    if (!existing || area < existing.area) {
      byLabel.set(c.label, { ...c, area });
    }
  }

  const sorted = Array.from(byLabel.values()).sort((a, b) => a.label.localeCompare(b.label));

  // Verify no chosen element is an ancestor of another chosen element
  const finalMatches: OptionDomMatch[] = [];
  for (let i = 0; i < sorted.length; i += 1) {
    const item = sorted[i];
    if (seenElements.has(item.el)) continue;
    seenElements.add(item.el);
    finalMatches.push({
      option: {
        index: i,
        label: item.label,
        text: item.text,
      },
      element: item.el,
    });
  }

  return finalMatches;
}

export function findActionButton(
  modal: HTMLElement,
  kind: 'next_or_submit' | 'cancel' | 'back'
): { element: HTMLElement; label: string; isSubmit: boolean } | null {
  const modalRect = modal.getBoundingClientRect();
  const buttons = Array.from(
    modal.querySelectorAll('button, [role="button"]')
  ).filter(isVisible);

  // Prefer buttons in the modal footer (lower half) so option text can never collide.
  const ordered = [...buttons].sort((a, b) => {
    const aFooter = a.getBoundingClientRect().top >= modalRect.top + modalRect.height * 0.5 ? 0 : 1;
    const bFooter = b.getBoundingClientRect().top >= modalRect.top + modalRect.height * 0.5 ? 0 : 1;
    if (aFooter !== bFooter) return aFooter - bFooter;
    return b.getBoundingClientRect().top - a.getBoundingClientRect().top;
  });

  for (const btn of ordered) {
    const label = cleanText(btn.textContent);
    if (!label || label.length > 40) continue;
    if (kind === 'cancel' && /^cancel$/i.test(label)) {
      return { element: btn, label, isSubmit: false };
    }
    if (kind === 'back' && /^back$/i.test(label)) {
      return { element: btn, label, isSubmit: false };
    }
    if (
      kind === 'next_or_submit' &&
      /\b(submit|finish|complete|next|continue)\b/i.test(label) &&
      !/back|cancel|close/i.test(label)
    ) {
      const isSubmit = /\b(submit|finish|complete)\b/i.test(label);
      return { element: btn, label, isSubmit };
    }
  }
  return null;
}

function extractQuestionPrompt(modal: HTMLElement, options: OptionDomMatch[]): string {
  const optionElements = new Set(options.map((o) => o.element));
  const firstOptionTop = options.length
    ? Math.min(...options.map((o) => o.element.getBoundingClientRect().top))
    : Number.POSITIVE_INFINITY;

  const candidates = Array.from(modal.querySelectorAll('div, p, h2, h3, h4')).filter((el) => {
    if (!isVisible(el)) return false;
    if (optionElements.has(el)) return false;
    for (const optEl of optionElements) {
      if (el.contains(optEl) || optEl.contains(el)) return false;
    }
    const rect = el.getBoundingClientRect();
    if (rect.bottom > firstOptionTop + 8) return false;
    if (rect.height < 24 || rect.width < 180) return false;

    const text = cleanText(el.textContent);
    if (text.length < 12) return false;
    if (/^concept check$/i.test(text)) return false;
    if (/^question\s+\d+\s+of\s+\d+$/i.test(text)) return false;
    if (/concept check/i.test(text) && /question\s+\d+\s+of\s+\d+/i.test(text)) return false;
    return true;
  });

  // Choose the most specific (smallest text length >= 12 that isn't truncated, or deepest element)
  // preferring the innermost container closest above the options.
  candidates.sort((a, b) => {
    const aDepth = getDepth(a);
    const bDepth = getDepth(b);
    if (bDepth !== aDepth) return bDepth - aDepth;
    return cleanText(b.textContent).length - cleanText(a.textContent).length;
  });

  // Prefer the best candidate containing a question mark or longest standalone sentence block
  const withQuestion = candidates.find((el) => cleanText(el.textContent).includes('?'));
  return cleanText((withQuestion ?? candidates[0])?.textContent);
}

function getDepth(el: Element): number {
  let depth = 0;
  let cur: Element | null = el;
  while (cur) {
    depth += 1;
    cur = cur.parentElement;
  }
  return depth;
}

export function extractDashboardContext(): {
  isDashboard: boolean;
  chapterTitle: string | null;
  topicTitle: string | null;
  pendingTopicsCount: number;
  completedTopicsCount: number;
  moduleCount: number;
} {
  const bodyText = cleanText(document.body.textContent);
  const isDashboard =
    /my subjects/i.test(bodyText) ||
    /unlocked topics/i.test(bodyText) ||
    (/chapter/i.test(bodyText) && /start learning/i.test(bodyText));

  // Count module rows matching "UNLOCKED TOPICS - X/Y"
  const moduleMatches = bodyText.match(/unlocked topics\s*-\s*\d+\s*\/\s*\d+/gi) ?? [];

  // Count Topic cards by checking visible "CHECK" badges
  const checkBadges = Array.from(document.querySelectorAll('button, div, span'))
    .filter(isVisible)
    .filter((el) => /^check$/i.test(cleanText(el.textContent)));

  let completedTopicsCount = 0;
  let pendingTopicsCount = 0;
  for (const badge of checkBadges) {
    if (isCheckBadgeCompleted(badge)) completedTopicsCount += 1;
    else pendingTopicsCount += 1;
  }

  // Active chapter title (best effort from bordered/highlighted chapter card)
  let chapterTitle: string | null = null;
  const chapterCards = Array.from(document.querySelectorAll('div, button')).filter((el) => {
    if (!isVisible(el)) return false;
    const t = cleanText(el.textContent);
    return /concept checks/i.test(t) && /\d+\s+of\s+\d+/i.test(t) && t.length < 180;
  });
  for (const card of chapterCards) {
    const match = cleanText(card.textContent).match(/(\d+)\s+of\s+(\d+)/i);
    if (match && Number(match[1]) < Number(match[2])) {
      const heading = cleanText(card.textContent).replace(/concept checks.*$/i, '').trim();
      if (heading) {
        chapterTitle = heading;
        break;
      }
    }
  }

  return {
    isDashboard,
    chapterTitle,
    topicTitle: null,
    pendingTopicsCount,
    completedTopicsCount,
    moduleCount: moduleMatches.length,
  };
}

function findBadgeRootWithIcon(badge: HTMLElement): HTMLElement {
  // Walk up until we find the clickable CHECK badge container that holds its icon (<svg> or <img>)
  let current: HTMLElement | null = badge;
  for (let depth = 0; depth < 5 && current && current !== document.body; depth += 1) {
    const rect = current.getBoundingClientRect();
    if (rect.width > 120 || rect.height > 110) break;
    if (current.querySelector('svg, img')) {
      return current;
    }
    current = current.parentElement;
  }
  return badge.closest('button, [role="button"]') as HTMLElement ?? badge;
}

function isCheckBadgeCompleted(badge: HTMLElement): boolean {
  const container = findBadgeRootWithIcon(badge);
  const cls = `${badge.className ?? ''} ${container.className ?? ''}`.toLowerCase();
  if (/green|emerald|complete|done|success/.test(cls)) return true;

  // Check container HTML for checkmark icon names vs brain icon names
  const innerHtml = container.innerHTML.toLowerCase();
  if (/brain/.test(innerHtml)) return false;
  if (/check-circle|circle-check|badge-check/.test(innerHtml)) return true;

  // Check SVG/icon colors (green checkmark = completed, blue brain = pending)
  const nodes: Element[] = [
    container,
    badge,
    ...Array.from(container.querySelectorAll('svg, svg path, svg circle, svg polyline, svg line, span, i')),
  ];

  let sawGreen = false;
  let sawBlue = false;

  for (const node of nodes) {
    const stroke = (node.getAttribute('stroke') ?? '').toLowerCase();
    const fill = (node.getAttribute('fill') ?? '').toLowerCase();
    const cs = window.getComputedStyle(node);
    const colors = [stroke, fill, cs.color, cs.fill, cs.stroke, cs.backgroundColor];
    for (const c of colors) {
      if (!c || c === 'none' || c === 'transparent' || c === 'rgba(0, 0, 0, 0)') continue;
      if (/16a34a|22c55e|10b981|34d399|059669|15803d|4ade80|166534|2ecc71/.test(c)) {
        sawGreen = true;
      } else if (/2563eb|3b82f6|1d4ed8|0284c7|0ea5e9|60a5fa/.test(c)) {
        sawBlue = true;
      } else if (isGreenishRgb(c)) {
        sawGreen = true;
      } else if (isBluishRgb(c)) {
        sawBlue = true;
      }
    }
  }

  if (sawGreen && !sawBlue) return true;
  if (sawBlue && !sawGreen) return false;
  return sawGreen;
}

function isGreenishRgb(rgb: string): boolean {
  const match = rgb.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!match) return false;
  const r = Number(match[1]);
  const g = Number(match[2]);
  const b = Number(match[3]);
  return g >= 110 && g > r * 1.18 && g > b * 1.1;
}

function isBluishRgb(rgb: string): boolean {
  const match = rgb.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!match) return false;
  const r = Number(match[1]);
  const g = Number(match[2]);
  const b = Number(match[3]);
  return b >= 140 && b > r * 1.35 && b > g * 1.05;
}

export function inspectCurrentPage(
  gradedIndicators: string[],
  manuallyMarkedGraded: boolean
): PageInspection {
  const modal = findConceptCheckModal();
  const completionModal = modal ? null : findCompletionModal();
  const reviewModal = modal || completionModal ? null : findReviewModal();
  const dash = extractDashboardContext();
  const safeguard = detectSafeguards(
    gradedIndicators,
    manuallyMarkedGraded,
    modal ?? completionModal ?? reviewModal
  );

  let pageKind: PageInspection['pageKind'] = 'unsupported';
  if (modal) pageKind = 'concept-check';
  else if (completionModal) pageKind = 'completion';
  else if (reviewModal) pageKind = 'review';
  else if (dash.isDashboard) pageKind = 'dashboard';

  return {
    pageKind,
    url: window.location.href,
    title: document.title || 'Rateed AI',
    chapterTitle: dash.chapterTitle,
    topicTitle: dash.topicTitle,
    pendingTopicsCount: dash.pendingTopicsCount,
    completedTopicsCount: dash.completedTopicsCount,
    moduleCount: dash.moduleCount,
    hasOpenConceptCheck: Boolean(modal),
    hasCompletionScreen: Boolean(completionModal),
    hasReviewScreen: Boolean(reviewModal),
    safeguard,
    inspectedAt: Date.now(),
  };
}

export function extractCurrentQuestion(): {
  question: ExtractedQuestion | null;
  options: OptionDomMatch[];
  modal: HTMLElement | null;
} {
  const modal = findConceptCheckModal();
  if (!modal) {
    return { question: null, options: [], modal: null };
  }

  const options = extractOptionElements(modal);
  const text = extractQuestionPrompt(modal, options);
  const headerText = cleanText(modal.textContent);
  const progressMatch = headerText.match(/question\s+(\d+)\s+of\s+(\d+)/i);
  const currentIndex = progressMatch ? Number(progressMatch[1]) : 1;
  const totalQuestions = progressMatch ? Number(progressMatch[2]) : Math.max(1, currentIndex);

  const nextBtn = findActionButton(modal, 'next_or_submit');
  const dash = extractDashboardContext();

  if (!text) {
    return { question: null, options, modal };
  }

  const question: ExtractedQuestion = {
    id: hashQuestion(text, options.map((o) => o.option)),
    text,
    options: options.map((o) => o.option),
    currentIndex,
    totalQuestions,
    hasNextButton: Boolean(nextBtn),
    isSubmitStep: Boolean(nextBtn?.isSubmit) || currentIndex >= totalQuestions,
    nextButtonLabel: nextBtn?.label ?? null,
    chapterTitle: dash.chapterTitle,
    topicTitle: dash.topicTitle,
    source: 'dom',
    extractedAt: Date.now(),
  };

  return { question, options, modal };
}

function findSingleTopicCard(el: HTMLElement): HTMLElement {
  // Walk up strictly until we find the single Topic card containing this badge
  // (width >= 200, height 60..240) — NEVER walk up into the full Topics list!
  let current: HTMLElement | null = el;
  for (let depth = 0; depth < 6 && current && current !== document.body; depth += 1) {
    const rect = current.getBoundingClientRect();
    const startCount = (current.textContent ?? '').match(/start learning/gi)?.length ?? 0;
    if (startCount === 1 && rect.width >= 200 && rect.height >= 60 && rect.height <= 260) {
      return current;
    }
    if (startCount > 1) break;
    current = current.parentElement;
  }
  return el;
}

function isTopicCardLocked(el: HTMLElement): boolean {
  const card = findSingleTopicCard(el);
  if (card === el) return false;
  const html = card.innerHTML.toLowerCase();
  if (
    card.hasAttribute('disabled') ||
    card.getAttribute('aria-disabled') === 'true' ||
    /lucide-lock|icon-lock|data-icon="lock"|fa-lock/.test(html)
  ) {
    return true;
  }
  // Also check if this card's own "START LEARNING" button is disabled/greyed out
  const startBtn = Array.from(card.querySelectorAll('button, [role="button"], div')).find((n) =>
    /^start learning$/i.test(cleanText(n.textContent))
  );
  if (startBtn instanceof HTMLButtonElement && startBtn.disabled) return true;
  if (startBtn?.getAttribute('aria-disabled') === 'true') return true;
  return false;
}

function getTopicCardTitle(badge: HTMLElement): string | undefined {
  const card = findSingleTopicCard(badge);
  if (card !== badge) {
    const text = cleanText(card.textContent)
      .replace(/\bstart learning\b/gi, '')
      .replace(/\bcheck\b/gi, '')
      .trim();
    if (text.length >= 3) return text.slice(0, 100);
  }
  return undefined;
}

function findModuleAccordionRows(): Array<{
  row: HTMLElement;
  toggleBtn: HTMLElement;
  title: string;
  unlocked: number;
  total: number;
  expanded: boolean;
}> {
  const results: Array<{
    row: HTMLElement;
    toggleBtn: HTMLElement;
    title: string;
    unlocked: number;
    total: number;
    expanded: boolean;
  }> = [];

  const candidates = Array.from(document.querySelectorAll('button, [role="button"], div, span')).filter(
    (el) => {
      if (!isVisible(el)) return false;
      const t = cleanText(el.textContent);
      return /unlocked topics\s*-\s*\d+\s*\/\s*\d+/i.test(t) && t.length < 180;
    }
  );

  const seenRows = new Set<HTMLElement>();
  for (const acc of candidates) {
    const t = cleanText(acc.textContent);
    const match = t.match(/unlocked topics\s*-\s*(\d+)\s*\/\s*(\d+)/i);
    if (!match) continue;
    const unlocked = Number(match[1]);
    const total = Number(match[2]);

    // Walk up strictly to the single module header row containing BOTH the title,
    // "UNLOCKED TOPICS - X/Y", and the right-side chevron arrow button.
    let row: HTMLElement = acc as HTMLElement;
    for (let d = 0; d < 6 && row.parentElement && row.parentElement !== document.body; d += 1) {
      const rect = row.getBoundingClientRect();
      const moduleCount =
        (row.textContent ?? '').match(/unlocked topics\s*-\s*\d+\s*\/\s*\d+/gi)?.length ?? 0;
      if (moduleCount > 1) break;
      if (rect.width >= 480 && rect.height >= 44 && rect.height <= 125) {
        if (row.querySelector('button, [role="button"]')) {
          break;
        }
      }
      const parentRect = row.parentElement.getBoundingClientRect();
      const parentCount =
        (row.parentElement.textContent ?? '').match(/unlocked topics\s*-\s*\d+\s*\/\s*\d+/gi)
          ?.length ?? 0;
      if (parentCount > 1 || parentRect.height > 150) break;
      row = row.parentElement;
    }

    if (seenRows.has(row)) continue;
    seenRows.add(row);

    const rowRect = row.getBoundingClientRect();
    // Pick the RIGHTMOST button (the orange/blue chevron arrow button on Rateed AI!)
    const rowButtons = Array.from(row.querySelectorAll('button, [role="button"]')).filter(isVisible);
    rowButtons.sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right);

    const chevronBtn =
      rowButtons[0] ??
      (row.closest('button, [role="button"]') as HTMLElement | null) ??
      row;

    const btnCs = window.getComputedStyle(chevronBtn);
    const isBlueExpanded = isBluishRgb(btnCs.backgroundColor);
    const ariaExpanded = chevronBtn.getAttribute('aria-expanded') === 'true';
    const nextSiblingText = cleanText(row.parentElement?.nextElementSibling?.textContent);
    const siblingIsOpen =
      /chapter/i.test(nextSiblingText) && /topics/i.test(nextSiblingText) && rowRect.height < 130;

    const expanded = ariaExpanded || isBlueExpanded || siblingIsOpen;
    const title = cleanText(row.textContent)
      .replace(/unlocked topics.*$/i, '')
      .replace(/^\d+\s*/, '')
      .trim()
      .slice(0, 80);

    results.push({ row, toggleBtn: chevronBtn, title, unlocked, total, expanded });
  }

  return results;
}

interface ChapterCardInfo {
  element: HTMLElement;
  title: string;
  done: number;
  total: number;
  active: boolean;
}

function findChapterCards(): ChapterCardInfo[] {
  const candidates = Array.from(document.querySelectorAll('button, [role="button"], div')).filter(
    (el) => {
      if (!isVisible(el)) return false;
      const t = cleanText(el.textContent);
      if (!/concept checks/i.test(t) || !/\d+\s+of\s+\d+/i.test(t)) return false;
      if (t.length > 220) return false;
      const ccCount = (t.match(/concept checks/gi) ?? []).length;
      if (ccCount !== 1) return false;
      const rect = el.getBoundingClientRect();
      return rect.width >= 160 && rect.height >= 58 && rect.height <= 170;
    }
  ) as HTMLElement[];

  // Keep only the smallest (tightest) card matching each chapter title
  const byTitle = new Map<string, { info: ChapterCardInfo; area: number }>();
  for (const card of candidates) {
    const t = cleanText(card.textContent);
    const match = t.match(/(\d+)\s+of\s+(\d+)/i);
    if (!match) continue;
    const done = Number(match[1]);
    const total = Number(match[2]);
    const title = t.replace(/concept checks.*$/i, '').trim().slice(0, 90);
    if (title.length < 3) continue;

    const cs = window.getComputedStyle(card);
    const rect = card.getBoundingClientRect();
    const area = rect.width * rect.height;

    // On Rateed AI, the currently selected Chapter card has a blue border and light blue tint
    const cls = (card.className ?? '').toString().toLowerCase();
    const active =
      isBluishRgb(cs.borderTopColor) ||
      isBluishRgb(cs.borderLeftColor) ||
      isBluishRgb(cs.borderColor) ||
      isBluishRgb(cs.outlineColor) ||
      /border-blue|ring-blue|border-sky|border-primary/.test(cls) ||
      card.getAttribute('aria-selected') === 'true' ||
      card.getAttribute('aria-current') === 'true';

    const existing = byTitle.get(title.toLowerCase());
    if (!existing) {
      byTitle.set(title.toLowerCase(), {
        info: { element: card, title, done, total, active },
        area,
      });
    } else if (area < existing.area) {
      byTitle.set(title.toLowerCase(), {
        info: {
          element: card,
          title,
          done,
          total,
          active: active || existing.info.active,
        },
        area,
      });
    } else if (active && !existing.info.active) {
      existing.info.active = true;
    }
  }

  return Array.from(byTitle.values()).map((entry) => entry.info);
}

/**
 * Clicks the next unlocked uncompleted Topic CHECK badge in the ACTIVE incomplete
 * chapter, switches to the next incomplete Chapter once the active chapter hits X/X,
 * or expands the next collapsed Module (e.g. Module 5 -> Module 6) once all chapters finish.
 */
export function openNextPendingTopic(
  skipTopicTitles: string[] = [],
  forceNextContainer = false
): {
  opened: boolean;
  topicTitle?: string;
  expandedModule?: boolean;
  switchedChapter?: boolean;
  waitingForUnlock?: boolean;
} {
  const skipSet = new Set(skipTopicTitles.map((t) => t.toLowerCase().trim()));
  const modules = findModuleAccordionRows();
  const expandedModule = modules.find((m) => m.expanded) ?? null;
  const chapters = findChapterCards();
  const incompleteChapters = chapters.filter((c) => c.done < c.total);
  const activeChapter = chapters.find((c) => c.active) ?? null;
  const activeChapterIsComplete = Boolean(activeChapter && activeChapter.done >= activeChapter.total);

  // A module is ONLY complete when its own X/Y hits X===Y AND zero chapters remain incomplete.
  const openModuleIsComplete = Boolean(
    expandedModule &&
      expandedModule.unlocked >= expandedModule.total &&
      incompleteChapters.length === 0
  );

  // 1. Inside an open incomplete module + incomplete active chapter:
  //    ALWAYS click the next unlocked pending blue-brain CHECK badge first!
  if (!openModuleIsComplete && !activeChapterIsComplete && !forceNextContainer) {
    const checkBadges = Array.from(document.querySelectorAll('button, div, span'))
      .filter(isVisible)
      .filter((el) => /^check$/i.test(cleanText(el.textContent)));

    const pendingRoots: Array<{ root: HTMLElement; title?: string; skipped: boolean }> = [];
    const seenRoots = new Set<HTMLElement>();
    for (const badge of checkBadges) {
      const root = findBadgeRootWithIcon(badge);
      if (seenRoots.has(root)) continue;
      seenRoots.add(root);

      if (isCheckBadgeCompleted(badge)) continue;
      if (isTopicCardLocked(badge)) continue;

      const cardTitle = getTopicCardTitle(badge);
      const skipped = Boolean(cardTitle && skipSet.has(cardTitle.toLowerCase().trim()));
      pendingRoots.push({ root, title: cardTitle, skipped });
    }

    // Prefer an unskipped pending topic; never leave an unfinished chapter empty-handed
    const target = pendingRoots.find((p) => !p.skipped);
    if (target) {
      target.root.scrollIntoView({ behavior: 'auto', block: 'center' });
      target.root.click();
      return { opened: true, topicTitle: target.title };
    }

    // If the active chapter is still incomplete (e.g. "1 OF 5") and no unlocked badge
    // is visible yet, wait briefly for Rateed AI to unlock the next topic before switching!
    if (activeChapter && activeChapter.done < activeChapter.total) {
      return { opened: false, waitingForUnlock: true };
    }
  }

  // 2. Active chapter is complete (e.g. "4 OF 4") OR forced advance:
  //    switch strictly to the next incomplete Chapter INSIDE THIS SAME MODULE!
  if (!openModuleIsComplete && incompleteChapters.length > 0) {
    const nextChapter = incompleteChapters.find((c) => !c.active) ?? incompleteChapters[0];
    if (nextChapter && (!nextChapter.active || forceNextContainer)) {
      nextChapter.element.scrollIntoView({ behavior: 'auto', block: 'center' });
      nextChapter.element.click();
      return { opened: true, topicTitle: nextChapter.title, switchedChapter: true };
    }
    return { opened: false, waitingForUnlock: true };
  }

  // 3. STRICT GATE: ONLY expand the next module (e.g. Module 6) once the open module
  //    is genuinely COMPLETE (or no module is currently expanded)!
  if (!expandedModule || openModuleIsComplete) {
    for (const mod of modules) {
      if (mod.expanded) continue;
      if (mod.unlocked >= mod.total) continue;
      if (mod.title && skipSet.has(mod.title.toLowerCase().trim()) && !forceNextContainer) continue;

      mod.toggleBtn.scrollIntoView({ behavior: 'auto', block: 'center' });
      mod.toggleBtn.click();
      return { opened: true, topicTitle: mod.title, expandedModule: true };
    }
  }

  return { opened: false };
}
