const HIGHLIGHT_ATTR = 'data-autopilot-ai-highlight';
const TAG_CLASS = 'autopilot-ai-pick-tag';
const STYLE_ID = 'autopilot-ai-highlight-style';

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    [${HIGHLIGHT_ATTR}="true"] {
      border-left: 4px solid #7C3AED !important;
      position: relative !important;
      background-color: rgba(124, 58, 237, 0.06) !important;
      transition: border-color 160ms ease, background-color 160ms ease;
    }
    .${TAG_CLASS} {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      position: absolute;
      top: 8px;
      right: 10px;
      padding: 2px 7px;
      border-radius: 6px;
      background: #7C3AED;
      color: #F8FAFC;
      font-family: Inter, system-ui, sans-serif;
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 0.02em;
      line-height: 1.4;
      pointer-events: none;
      z-index: 2147483000;
    }
  `;
  document.head.appendChild(style);
}

export function clearOptionHighlights(): void {
  document.querySelectorAll(`[${HIGHLIGHT_ATTR}="true"]`).forEach((el) => {
    el.removeAttribute(HIGHLIGHT_ATTR);
  });
  document.querySelectorAll(`.${TAG_CLASS}`).forEach((el) => el.remove());
}

export function highlightOptionElement(el: HTMLElement | null, enabled: boolean): void {
  clearOptionHighlights();
  if (!enabled || !el) return;
  ensureStyles();
  el.setAttribute(HIGHLIGHT_ATTR, 'true');
  const tag = document.createElement('span');
  tag.className = TAG_CLASS;
  tag.textContent = 'AI pick';
  tag.setAttribute('data-autopilot-ui', 'true');
  el.appendChild(tag);
}
