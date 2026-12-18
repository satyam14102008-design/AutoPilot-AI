import type { AgentSnapshot, ExtensionCommand, Settings } from '@/lib/protocol';

const HOST_ID = 'autopilot-ai-overlay';
const SNAPSHOT_KEY = 'autopilot.snapshot';
const SETTINGS_KEY = 'autopilot.settings';

let hostEl: HTMLElement | null = null;
let shadowRoot: ShadowRoot | null = null;
let isExpanded = false;
let currentSnapshot: AgentSnapshot | null = null;
let currentSettings: Settings | null = null;
let selectedOverride: number | null = null;
let lastQuestionId: string | null = null;
let showAutoConfirm = false;
let autoConfirmChecked = false;
let lastRenderKey = '';
let contextInvalidated = false;
let initialized = false;

function getMountParent(): HTMLElement {
  // Stay visible inside whatever element is currently fullscreen without
  // altering or interfering with the site's fullscreen behavior.
  const fsEl = document.fullscreenElement;
  if (fsEl instanceof HTMLElement) return fsEl;
  return document.body;
}

function ensureMounted(): void {
  // Always clean up any orphaned overlays left behind after an extension reload
  document.querySelectorAll(`[id="${HOST_ID}"]`).forEach((node) => {
    if (node !== hostEl) {
      node.remove();
    }
  });

  const enabled = currentSettings?.inPageOverlayEnabled ?? true;
  if (!enabled) {
    hostEl?.remove();
    hostEl = null;
    shadowRoot = null;
    return;
  }

  const parent = getMountParent();
  if (!hostEl) {
    hostEl = document.createElement('div');
    hostEl.id = HOST_ID;
    hostEl.setAttribute('data-autopilot-ui', 'true');
    // Force maximum stacking and clickability even when a modal sets body pointer-events: none
    hostEl.style.setProperty('position', 'fixed', 'important');
    hostEl.style.setProperty('right', '16px', 'important');
    hostEl.style.setProperty('bottom', '58px', 'important');
    hostEl.style.setProperty('z-index', '2147483647', 'important');
    hostEl.style.setProperty('pointer-events', 'auto', 'important');
    hostEl.style.setProperty('display', 'block', 'important');
    shadowRoot = hostEl.attachShadow({ mode: 'open' });
    // Prevent Rateed AI modal focus/outside-click handlers from swallowing our clicks
    const stopHostPropagation = (e: Event) => {
      e.stopPropagation();
    };
    hostEl.addEventListener('pointerdown', stopHostPropagation);
    hostEl.addEventListener('mousedown', stopHostPropagation);
    hostEl.addEventListener('mouseup', stopHostPropagation);
    hostEl.addEventListener('click', stopHostPropagation);
    shadowRoot.addEventListener('click', handleShadowClick);
    parent.appendChild(hostEl);
  } else if (hostEl.parentElement !== parent) {
    parent.appendChild(hostEl);
  }
}

function sendBg(command: ExtensionCommand): void {
  try {
    if (!chrome.runtime?.id) {
      contextInvalidated = true;
      lastRenderKey = '';
      render();
      return;
    }
    void chrome.runtime.sendMessage(command).catch((err) => {
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (!chrome.runtime?.id || msg.includes('context invalidated')) {
        contextInvalidated = true;
        lastRenderKey = '';
        render();
      }
    });
  } catch {
    contextInvalidated = true;
    lastRenderKey = '';
    render();
  }
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function statusMeta(status: AgentSnapshot['status']): {
  label: string;
  color: string;
  bg: string;
  border: string;
} {
  switch (status) {
    case 'Running':
      return {
        label: 'Running',
        color: '#A78BFA',
        bg: 'rgba(124,58,237,0.16)',
        border: 'rgba(124,58,237,0.45)',
      };
    case 'Paused':
      return {
        label: 'Paused',
        color: '#F59E0B',
        bg: 'rgba(245,158,11,0.14)',
        border: 'rgba(245,158,11,0.4)',
      };
    case 'AwaitingReview':
      return {
        label: 'Review',
        color: '#F59E0B',
        bg: 'rgba(245,158,11,0.14)',
        border: 'rgba(245,158,11,0.45)',
      };
    case 'Error':
      return {
        label: 'Error',
        color: '#EF4444',
        bg: 'rgba(239,68,68,0.14)',
        border: 'rgba(239,68,68,0.4)',
      };
    case 'Completed':
      return {
        label: 'Done',
        color: '#34D399',
        bg: 'rgba(52,211,153,0.14)',
        border: 'rgba(52,211,153,0.4)',
      };
    default:
      return {
        label: 'Idle',
        color: '#A1A1AA',
        bg: 'rgba(255,255,255,0.05)',
        border: '#292936',
      };
  }
}

function render(): void {
  ensureMounted();
  if (!shadowRoot) return;

  const snap = currentSnapshot;
  const cfg = currentSettings;
  const status = snap?.status ?? 'Idle';
  const meta = statusMeta(status);
  const q = snap?.currentQuestion ?? null;
  const rec = snap?.currentRecommendation ?? null;

  // Skip redundant Shadow DOM re-renders to eliminate lag/flicker
  const renderKey = JSON.stringify([
    isExpanded,
    contextInvalidated,
    status,
    cfg?.mode,
    cfg?.highlightEnabled,
    cfg?.inPageOverlayEnabled,
    Boolean(cfg?.geminiApiKey?.trim()),
    showAutoConfirm,
    autoConfirmChecked,
    q?.id,
    q?.currentIndex,
    q?.totalQuestions,
    rec?.matchedOptionIndex,
    rec?.confidence,
    selectedOverride,
    snap?.session.detected,
    snap?.session.analyzed,
    snap?.session.completed,
    snap?.lastError?.message,
  ]);
  if (renderKey === lastRenderKey && shadowRoot.childNodes.length > 0) {
    return;
  }
  lastRenderKey = renderKey;

  if (q?.id !== lastQuestionId) {
    lastQuestionId = q?.id ?? null;
    selectedOverride = null;
  }

  const chosenIndex =
    selectedOverride !== null ? selectedOverride : rec?.matchedOptionIndex ?? null;
  const threshold = cfg?.reviewConfidenceThreshold ?? 0.75;
  const confPct = rec ? Math.round(rec.confidence * 100) : 0;
  const isLowConf = rec ? rec.confidence < threshold : false;
  const hasKey = Boolean(cfg?.geminiApiKey?.trim());
  const modeLabel =
    cfg?.mode === 'authorized-auto' ? 'Authorized Auto' : 'Assistance Mode';

  const logoSvg = `
    <svg width="18" height="18" viewBox="0 0 128 128" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect width="128" height="128" rx="28" fill="#09090F"/>
      <path d="M32 98 L58 34 L64 46 L70 34 L96 98" stroke="#7C3AED" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="64" cy="74" r="7.5" fill="#7C3AED"/>
      <line x1="48" y1="74" x2="55" y2="74" stroke="#A78BFA" stroke-width="4" stroke-linecap="round"/>
      <line x1="73" y1="74" x2="80" y2="74" stroke="#A78BFA" stroke-width="4" stroke-linecap="round"/>
    </svg>`;

  if (!isExpanded) {
    shadowRoot.innerHTML = `
      <style>${baseStyles()}</style>
      <button type="button" class="pill" data-action="toggle" title="Open AutoPilot AI (Alt+Shift+A)">
        ${logoSvg}
        <span class="pill-name">AutoPilot AI</span>
        <span class="pill-status" style="color:${meta.color};background:${meta.bg};border-color:${meta.border}">
          <span class="dot" style="background:${meta.color}"></span>
          ${escapeHtml(meta.label)}
        </span>
        ${q ? `<span class="mono-dim">Q${q.currentIndex}/${q.totalQuestions}</span>` : ''}
      </button>
    `;
    return;
  }

  let bodyHtml = '';

  if (contextInvalidated) {
    bodyHtml = `
      <div class="notice warn">
        <strong>Extension was reloaded.</strong>
        <div class="notice-sub">Refresh this Rateed AI tab (press F5) to reconnect all buttons.</div>
      </div>
      <button type="button" class="btn primary full" data-action="reload-page">Refresh Page (F5)</button>
    `;
  } else if (!hasKey) {
    bodyHtml = `
      <div class="notice warn">
        <strong>Gemini API key missing.</strong> Open AutoPilot AI Settings (or Onboarding) outside fullscreen to enter your key.
      </div>
    `;
  } else if (showAutoConfirm) {
    bodyHtml = `
      <div class="notice warn">
        <strong>Enable Authorized Practice Auto Mode?</strong>
        <div class="notice-sub">Runs only on ungraded practice checks with a visible banner. Falls back to review when confidence is low, parsing fails, or a graded/proctored indicator is detected.</div>
      </div>
      <label class="confirm-box">
        <input type="checkbox" data-action="toggle-confirm-check" ${autoConfirmChecked ? 'checked' : ''} />
        <span>I have verified this content is practice material and automation is permitted by the platform's rules.</span>
      </label>
      <div class="row">
        <button type="button" class="btn ghost" data-action="cancel-auto">Cancel</button>
        <button type="button" class="btn primary" data-action="confirm-auto" ${autoConfirmChecked ? '' : 'disabled'}>Enable Auto</button>
      </div>
    `;
  } else if (status === 'Error' && snap?.lastError) {
    bodyHtml = `
      <div class="notice err">
        <strong>${escapeHtml(snap.lastError.title)}</strong>
        <div class="notice-sub">${escapeHtml(snap.lastError.message)}</div>
      </div>
      <div class="row">
        <button type="button" class="btn primary" data-action="retry">Retry</button>
        <button type="button" class="btn ghost" data-action="reset">Reset</button>
      </div>
    `;
  } else if (q && rec && (status === 'AwaitingReview' || status === 'Running' || status === 'Paused')) {
    const optsHtml = q.options
      .map((opt) => {
        const isPick = rec.matchedOptionIndex === opt.index;
        const isSel = chosenIndex === opt.index;
        return `
          <button type="button" class="opt ${isPick ? 'pick' : ''} ${isSel ? 'sel' : ''}" data-action="select-override" data-index="${opt.index}">
            <span class="opt-label">${escapeHtml(opt.label)}</span>
            <span class="opt-text">${escapeHtml(opt.text)}</span>
            ${isPick ? '<span class="tag">AI pick</span>' : ''}
          </button>
        `;
      })
      .join('');

    bodyHtml = `
      ${
        status === 'AwaitingReview' && snap?.review
          ? `<div class="notice warn">${escapeHtml(snap.review.detail)}</div>`
          : ''
      }
      <div class="q-text">${escapeHtml(q.text)}</div>
      <div class="opts">${optsHtml}</div>
      <div class="conf-row">
        <span>Pick: <strong class="mono">${escapeHtml(rec.matchedOptionLabel ?? rec.answer)}</strong></span>
        <span class="mono" style="color:${isLowConf ? '#F59E0B' : '#34D399'}">${confPct}%</span>
      </div>
      <div class="bar"><div class="bar-fill" style="width:${confPct}%;background:${isLowConf ? '#F59E0B' : '#7C3AED'}"></div></div>
      <div class="expl">${escapeHtml(rec.explanation)}</div>
      ${
        status === 'Running' && cfg?.mode === 'authorized-auto'
          ? `<div class="row">
              <button type="button" class="btn warn" data-action="pause">Pause</button>
              <button type="button" class="btn danger" data-action="stop">Emergency Stop</button>
            </div>`
          : `<div class="row-3">
              <button type="button" class="btn primary" data-action="approve" ${chosenIndex === null ? 'disabled' : ''}>Approve</button>
              <button type="button" class="btn secondary" data-action="skip">Skip</button>
              <button type="button" class="btn danger" data-action="stop">Stop</button>
            </div>`
      }
    `;
  } else if (status === 'Running') {
    bodyHtml = `
      <div class="info-line">Scanning page &amp; analyzing with Gemini…</div>
      <div class="row">
        <button type="button" class="btn warn" data-action="pause">Pause</button>
        <button type="button" class="btn danger" data-action="stop">Emergency Stop</button>
      </div>
    `;
  } else if (status === 'Paused') {
    bodyHtml = `
      <div class="info-line">Agent paused. All clicks are halted.</div>
      <div class="row">
        <button type="button" class="btn primary" data-action="resume">Resume</button>
        <button type="button" class="btn danger" data-action="stop">Emergency Stop</button>
      </div>
    `;
  } else if (status === 'Completed') {
    bodyHtml = `
      <div class="stats">
        <div class="stat"><div class="stat-v">${snap?.session.detected ?? 0}</div><div class="stat-l">Detected</div></div>
        <div class="stat"><div class="stat-v">${snap?.session.analyzed ?? 0}</div><div class="stat-l">Analyzed</div></div>
        <div class="stat"><div class="stat-v">${snap?.session.completed ?? 0}</div><div class="stat-l">Done</div></div>
      </div>
      <div class="notice ok">Session completed cleanly.</div>
      <button type="button" class="btn primary full" data-action="reset-and-start">Reset &amp; Start Next</button>
    `;
  } else {
    bodyHtml = `
      <div class="stats">
        <div class="stat"><div class="stat-v">${snap?.session.detected ?? 0}</div><div class="stat-l">Detected</div></div>
        <div class="stat"><div class="stat-v">${snap?.session.analyzed ?? 0}</div><div class="stat-l">Analyzed</div></div>
        <div class="stat"><div class="stat-v">${snap?.session.completed ?? 0}</div><div class="stat-l">Done</div></div>
      </div>
      <button type="button" class="btn primary full" data-action="reset-and-start">Reset &amp; Start (${escapeHtml(modeLabel)})</button>
      <button type="button" class="btn secondary full" data-action="analyze">Analyze Current Question</button>
    `;
  }

  const hlChecked = cfg?.highlightEnabled !== false;

  shadowRoot.innerHTML = `
    <style>${baseStyles()}</style>
    <div class="panel ${status === 'AwaitingReview' ? 'review-border' : ''}" role="region" aria-label="AutoPilot AI overlay">
      <div class="header">
        <div class="h-left">
          ${logoSvg}
          <div>
            <div class="title">AutoPilot AI</div>
            <div class="sub">${escapeHtml(modeLabel)}${q ? ` · Q ${q.currentIndex}/${q.totalQuestions}` : ''}</div>
          </div>
        </div>
        <div class="h-right">
          <span class="pill-status" style="color:${meta.color};background:${meta.bg};border-color:${meta.border}">
            <span class="dot" style="background:${meta.color}"></span>
            ${escapeHtml(meta.label)}
          </span>
          <button type="button" class="icon-btn" data-action="toggle" aria-label="Collapse panel" title="Minimize (Alt+Shift+A)">–</button>
        </div>
      </div>
      <div class="body">
        ${
          hasKey && !showAutoConfirm
            ? `<div class="mode-bar">
                <button type="button" class="mode-btn ${cfg?.mode !== 'authorized-auto' ? 'active' : ''}" data-action="mode-assistance">Assistance</button>
                <button type="button" class="mode-btn ${cfg?.mode === 'authorized-auto' ? 'active' : ''}" data-action="mode-auto">Authorized Auto</button>
              </div>`
            : ''
        }
        ${bodyHtml}
      </div>
      <div class="footer">
        <button type="button" class="link-btn" data-action="toggle-highlight">
          ${hlChecked ? 'Highlight: ON' : 'Highlight: OFF'}
        </button>
        <button type="button" class="link-btn muted" data-action="reset" title="Clear state & re-detect page">
          Reset
        </button>
        <span class="mono-dim">Alt+Shift+A</span>
      </div>
    </div>
  `;
}

function handleShadowClick(event: Event): void {
  // Always use composedPath() for reliable hit detection inside Shadow DOM
  const path = event.composedPath();
  let actionEl: HTMLElement | null = null;
  for (const node of path) {
    if (node instanceof HTMLElement && node.hasAttribute('data-action')) {
      actionEl = node;
      break;
    }
  }
  if (!actionEl) return;

  const action = actionEl.getAttribute('data-action');
  switch (action) {
    case 'reload-page':
      window.location.reload();
      break;
    case 'toggle':
      isExpanded = !isExpanded;
      render();
      break;
    case 'analyze':
      sendBg({ type: 'AGENT_ANALYZE_CURRENT' });
      break;
    case 'start':
      sendBg({ type: 'AGENT_START' });
      break;
    case 'pause':
      sendBg({ type: 'AGENT_PAUSE' });
      break;
    case 'resume':
      sendBg({ type: 'AGENT_RESUME' });
      break;
    case 'stop':
      sendBg({ type: 'AGENT_EMERGENCY_STOP' });
      break;
    case 'retry':
      sendBg({ type: 'AGENT_RETRY' });
      break;
    case 'reset':
      selectedOverride = null;
      lastRenderKey = '';
      sendBg({ type: 'AGENT_RESET_SESSION' });
      break;
    case 'reset-and-start':
      selectedOverride = null;
      lastRenderKey = '';
      sendBg({ type: 'AGENT_RESET_AND_START' });
      break;
    case 'approve': {
      const idx =
        selectedOverride !== null
          ? selectedOverride
          : currentSnapshot?.currentRecommendation?.matchedOptionIndex ?? undefined;
      sendBg({ type: 'REVIEW_APPROVE', optionIndex: idx });
      break;
    }
    case 'skip':
      sendBg({ type: 'REVIEW_SKIP' });
      break;
    case 'select-override': {
      const raw = actionEl.getAttribute('data-index');
      if (raw !== null) {
        selectedOverride = Number(raw);
        render();
      }
      break;
    }
    case 'toggle-highlight':
      sendBg({
        type: 'SETTINGS_UPDATE',
        patch: { highlightEnabled: !(currentSettings?.highlightEnabled ?? true) },
      });
      break;
    case 'mode-assistance':
      showAutoConfirm = false;
      sendBg({ type: 'MODE_SET', mode: 'assistance' });
      break;
    case 'mode-auto':
      if (currentSettings?.mode === 'authorized-auto') break;
      autoConfirmChecked = false;
      showAutoConfirm = true;
      render();
      break;
    case 'toggle-confirm-check':
      autoConfirmChecked = (actionEl as HTMLInputElement).checked;
      render();
      break;
    case 'cancel-auto':
      showAutoConfirm = false;
      autoConfirmChecked = false;
      render();
      break;
    case 'confirm-auto':
      if (!autoConfirmChecked) break;
      showAutoConfirm = false;
      autoConfirmChecked = false;
      sendBg({
        type: 'MODE_SET',
        mode: 'authorized-auto',
        confirmedPracticeAndTerms: true,
      });
      render();
      break;
    default:
      break;
  }
}

function baseStyles(): string {
  return `
    :host {
      all: initial;
      position: fixed !important;
      right: 16px !important;
      bottom: 58px !important;
      z-index: 2147483647 !important;
      pointer-events: auto !important;
      font-family: Inter, system-ui, -apple-system, sans-serif;
      color: #F8FAFC;
      font-size: 12px;
      line-height: 1.45;
    }
    * { box-sizing: border-box; }
    button { font-family: inherit; cursor: pointer; pointer-events: auto !important; }
    .pill, .panel { pointer-events: auto !important; }
    button:disabled { opacity: 0.45; cursor: not-allowed; }
    .pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 7px 11px;
      border-radius: 999px;
      background: #09090F;
      border: 1px solid #292936;
      color: #F8FAFC;
      box-shadow: 0 8px 28px rgba(0, 0, 0, 0.45);
      transition: border-color 160ms ease, transform 160ms ease;
    }
    .pill:hover { border-color: #7C3AED; }
    .pill-name { font-weight: 600; font-size: 12px; }
    .pill-status {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 2px 7px;
      border-radius: 999px;
      border: 1px solid transparent;
      font-size: 10.5px;
      font-weight: 500;
    }
    .dot { width: 6px; height: 6px; border-radius: 50%; display: inline-block; }
    .mono { font-family: "JetBrains Mono", ui-monospace, monospace; }
    .mono-dim { font-family: "JetBrains Mono", ui-monospace, monospace; font-size: 10.5px; color: #71717A; }
    .panel {
      width: 332px;
      max-height: calc(100vh - 90px);
      display: flex;
      flex-direction: column;
      background: #09090F;
      border: 1px solid #292936;
      border-radius: 14px;
      overflow: hidden;
      box-shadow: 0 16px 48px rgba(0, 0, 0, 0.55);
    }
    .review-border { border-top: 2px solid #F59E0B; }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 10px 12px;
      background: #13131D;
      border-bottom: 1px solid #292936;
    }
    .h-left, .h-right { display: flex; align-items: center; gap: 8px; }
    .title { font-weight: 600; font-size: 12.5px; line-height: 1.2; }
    .sub { font-size: 10.5px; color: #A1A1AA; }
    .icon-btn {
      width: 24px;
      height: 24px;
      border-radius: 6px;
      border: 1px solid #292936;
      background: #1C1C28;
      color: #F8FAFC;
      font-size: 14px;
      line-height: 1;
    }
    .icon-btn:hover { background: #292936; }
    .body {
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 9px;
      overflow-y: auto;
    }
    .q-text {
      padding: 8px 10px;
      border-radius: 8px;
      background: #13131D;
      border: 1px solid #292936;
      font-size: 11.5px;
      max-height: 92px;
      overflow-y: auto;
    }
    .opts { display: flex; flex-direction: column; gap: 5px; }
    .opt {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      width: 100%;
      padding: 7px 9px;
      border-radius: 8px;
      border: 1px solid #292936;
      background: #13131D;
      color: #F8FAFC;
      text-align: left;
      font-size: 11.5px;
    }
    .opt:hover { background: #1C1C28; }
    .opt.pick { border-left: 3px solid #7C3AED; background: rgba(124,58,237,0.12); }
    .opt.sel { border-color: #A78BFA; }
    .opt-label {
      width: 18px;
      height: 18px;
      flex-shrink: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: 999px;
      background: #1C1C28;
      font-family: "JetBrains Mono", ui-monospace, monospace;
      font-size: 10px;
      font-weight: 600;
    }
    .opt.sel .opt-label { background: #7C3AED; color: #fff; }
    .opt-text { flex: 1; line-height: 1.35; }
    .tag {
      flex-shrink: 0;
      padding: 1px 6px;
      border-radius: 5px;
      background: rgba(124,58,237,0.22);
      color: #A78BFA;
      font-size: 9.5px;
      font-weight: 600;
    }
    .conf-row { display: flex; justify-content: space-between; align-items: center; font-size: 11.5px; }
    .bar { height: 5px; width: 100%; border-radius: 999px; background: #1C1C28; overflow: hidden; }
    .bar-fill { height: 100%; border-radius: 999px; transition: width 180ms ease; }
    .expl {
      padding: 7px 9px;
      border-radius: 8px;
      background: #13131D;
      border: 1px solid #292936;
      font-size: 11px;
      color: #A1A1AA;
      line-height: 1.4;
    }
    .notice {
      padding: 8px 10px;
      border-radius: 8px;
      font-size: 11.5px;
      border: 1px solid transparent;
    }
    .notice.warn { background: rgba(245,158,11,0.12); border-color: rgba(245,158,11,0.35); color: #FBBF24; }
    .notice.err { background: rgba(239,68,68,0.12); border-color: rgba(239,68,68,0.35); color: #F87171; }
    .notice.ok { background: rgba(52,211,153,0.12); border-color: rgba(52,211,153,0.35); color: #34D399; }
    .link-btn.muted { color: #A1A1AA; }
    .link-btn.muted:hover { color: #F8FAFC; }
    .notice-sub { margin-top: 2px; font-size: 11px; opacity: 0.9; }
    .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
    .stat {
      padding: 8px 6px;
      border-radius: 8px;
      background: #13131D;
      border: 1px solid #292936;
      text-align: center;
    }
    .stat-v { font-family: "JetBrains Mono", ui-monospace, monospace; font-size: 15px; font-weight: 600; }
    .stat-l { font-size: 10px; color: #A1A1AA; margin-top: 2px; }
    .info-line { color: #A1A1AA; font-size: 11.5px; text-align: center; padding: 6px 0; }
    .row { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
    .row-3 { display: grid; grid-template-columns: 1.2fr 0.9fr 0.9fr; gap: 6px; }
    .btn {
      height: 31px;
      padding: 0 10px;
      border-radius: 8px;
      border: 1px solid transparent;
      font-size: 11.5px;
      font-weight: 500;
      transition: background-color 150ms ease, opacity 150ms ease;
    }
    .full { width: 100%; }
    .primary { background: #7C3AED; color: #FFFFFF; }
    .primary:hover:not(:disabled) { background: #6D28D9; }
    .secondary { background: #1C1C28; color: #F8FAFC; border-color: #292936; }
    .secondary:hover:not(:disabled) { background: #292936; }
    .ghost { background: transparent; color: #A1A1AA; border-color: #292936; }
    .warn { background: rgba(245,158,11,0.16); color: #FBBF24; border-color: rgba(245,158,11,0.35); }
    .danger { background: rgba(239,68,68,0.15); color: #F87171; border-color: rgba(239,68,68,0.35); }
    .danger:hover:not(:disabled) { background: #EF4444; color: #fff; }
    .footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 7px 12px;
      background: #13131D;
      border-top: 1px solid #292936;
    }
    .link-btn {
      background: none;
      border: none;
      padding: 0;
      color: #A78BFA;
      font-size: 11px;
      font-weight: 500;
    }
    .link-btn:hover { text-decoration: underline; }
    .mode-bar {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 4px;
      padding: 3px;
      border-radius: 8px;
      background: #13131D;
      border: 1px solid #292936;
    }
    .mode-btn {
      height: 25px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: #A1A1AA;
      font-size: 11px;
      font-weight: 500;
    }
    .mode-btn.active {
      background: #1C1C28;
      color: #F8FAFC;
      border: 1px solid #292936;
    }
    .confirm-box {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      padding: 8px 10px;
      border-radius: 8px;
      background: #13131D;
      border: 1px solid #292936;
      font-size: 11px;
      color: #F8FAFC;
      cursor: pointer;
    }
    .confirm-box input { margin-top: 2px; accent-color: #7C3AED; }
  `;
}

export function initInPageOverlay(): void {
  if (initialized) return;
  initialized = true;

  void chrome.storage.local.get([SNAPSHOT_KEY, SETTINGS_KEY]).then((res) => {
    currentSnapshot = (res[SNAPSHOT_KEY] as AgentSnapshot | undefined) ?? null;
    currentSettings = (res[SETTINGS_KEY] as Settings | undefined) ?? null;
    render();
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    let changed = false;
    if (changes[SNAPSHOT_KEY]) {
      currentSnapshot = (changes[SNAPSHOT_KEY].newValue as AgentSnapshot | undefined) ?? null;
      changed = true;
    }
    if (changes[SETTINGS_KEY]) {
      currentSettings = (changes[SETTINGS_KEY].newValue as Settings | undefined) ?? null;
      changed = true;
    }
    if (changed) render();
  });

  document.addEventListener('fullscreenchange', () => {
    lastRenderKey = '';
    render();
  });

  document.addEventListener('keydown', (event) => {
    if (event.altKey && event.shiftKey && event.key.toLowerCase() === 'a') {
      event.preventDefault();
      isExpanded = !isExpanded;
      render();
    }
  });
}
