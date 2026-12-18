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
let pendingActionError: string | null = null;
let isBusy = false;
let contextInvalidated = false;
let isPointerDown = false;
let deferredRender = false;
let initialized = false;

function getMountParent(): HTMLElement {
  const fsEl = document.fullscreenElement;
  if (fsEl instanceof HTMLElement) return fsEl;
  return document.body;
}

function ensureMounted(): void {
  // Remove any orphaned duplicate overlays left behind after an extension reload
  document.querySelectorAll(`[id="${HOST_ID}"]`).forEach((node) => {
    if (node !== hostEl) node.remove();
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
    hostEl.style.setProperty('position', 'fixed', 'important');
    hostEl.style.setProperty('right', '16px', 'important');
    hostEl.style.setProperty('bottom', '58px', 'important');
    hostEl.style.setProperty('z-index', '2147483647', 'important');
    hostEl.style.setProperty('pointer-events', 'auto', 'important');
    hostEl.style.setProperty('display', 'block', 'important');

    shadowRoot = hostEl.attachShadow({ mode: 'open' });

    const stopPropagation = (e: Event) => e.stopPropagation();
    hostEl.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      isPointerDown = true;
    });
    hostEl.addEventListener('pointerup', (e) => {
      e.stopPropagation();
      isPointerDown = false;
      if (deferredRender) {
        deferredRender = false;
        window.setTimeout(render, 0);
      }
    });
    hostEl.addEventListener('pointercancel', () => {
      isPointerDown = false;
      if (deferredRender) {
        deferredRender = false;
        window.setTimeout(render, 0);
      }
    });
    hostEl.addEventListener('mousedown', stopPropagation);
    hostEl.addEventListener('mouseup', stopPropagation);
    hostEl.addEventListener('click', stopPropagation);

    shadowRoot.addEventListener('click', handleShadowClick);
    parent.appendChild(hostEl);
  } else if (hostEl.parentElement !== parent) {
    parent.appendChild(hostEl);
  }
}

async function sendBg(command: ExtensionCommand): Promise<void> {
  pendingActionError = null;
  try {
    if (!chrome.runtime?.id) {
      contextInvalidated = true;
      forceRender();
      return;
    }
    const res = (await chrome.runtime.sendMessage(command)) as
      | { ok?: boolean; error?: string }
      | undefined;
    if (res && res.ok === false && res.error) {
      pendingActionError = res.error;
      forceRender();
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Connection error.';
    if (!chrome.runtime?.id || msg.toLowerCase().includes('context invalidated')) {
      contextInvalidated = true;
    } else {
      pendingActionError = msg;
    }
    forceRender();
  } finally {
    if (isBusy) {
      isBusy = false;
      forceRender();
    }
  }
}

function forceRender(): void {
  lastRenderKey = '';
  render();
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
  // Never replace the Shadow DOM while the user's pointer is pressed down on a button
  if (isPointerDown) {
    deferredRender = true;
    return;
  }

  ensureMounted();
  if (!shadowRoot) return;

  const snap = currentSnapshot;
  const cfg = currentSettings;
  const status = snap?.status ?? 'Idle';
  const meta = statusMeta(status);
  const q = snap?.currentQuestion ?? null;
  const rec = snap?.currentRecommendation ?? null;

  const renderKey = JSON.stringify([
    isExpanded,
    isBusy,
    contextInvalidated,
    pendingActionError,
    status,
    cfg?.mode,
    cfg?.highlightEnabled,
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
    cfg?.mode === 'authorized-auto' ? 'Authorized Auto' : 'Assistance';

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
        <strong>Extension reloaded.</strong> Refresh this tab to reconnect buttons.
      </div>
      <button type="button" class="btn primary full" data-action="reload-page">Refresh Page (F5)</button>
    `;
  } else if (!hasKey) {
    bodyHtml = `
      <div class="notice warn">
        <strong>Gemini API key missing.</strong> Open AutoPilot AI Settings to add your key.
      </div>
    `;
  } else if (showAutoConfirm) {
    bodyHtml = `
      <div class="notice warn">
        <strong>Enable Authorized Auto Mode?</strong>
        <div class="notice-sub">For ungraded practice checks only. Falls back to review when confidence is low or a graded indicator is detected.</div>
      </div>
      <label class="confirm-box">
        <input type="checkbox" data-action="toggle-confirm-check" ${autoConfirmChecked ? 'checked' : ''} />
        <span>I have verified this content is practice material and automation is permitted by the platform's rules.</span>
      </label>
      <div class="row">
        <button type="button" class="btn secondary" data-action="cancel-auto">Cancel</button>
        <button type="button" class="btn primary" data-action="confirm-auto" ${autoConfirmChecked ? '' : 'disabled'}>Enable Auto</button>
      </div>
    `;
  } else if (status === 'Error' && snap?.lastError) {
    bodyHtml = `
      <div class="notice err">
        <strong>${escapeHtml(snap.lastError.title)}</strong>
        <div class="notice-sub">${escapeHtml(snap.lastError.message)}</div>
      </div>
      <button type="button" class="btn primary full" data-action="reset-and-start" ${isBusy ? 'disabled' : ''}>
        ${isBusy ? 'Starting…' : 'Reset & Start'}
      </button>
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
            ${isPick ? '<span class="tag">AI</span>' : ''}
          </button>
        `;
      })
      .join('');

    bodyHtml = `
      ${status === 'AwaitingReview' && snap?.review ? `<div class="notice warn">${escapeHtml(snap.review.detail)}</div>` : ''}
      <div class="opts">${optsHtml}</div>
      <div class="conf-row">
        <span>Pick: <strong class="mono">${escapeHtml(rec.matchedOptionLabel ?? rec.answer)}</strong></span>
        <span class="mono" style="color:${isLowConf ? '#F59E0B' : '#34D399'}">${confPct}%</span>
      </div>
      <div class="bar"><div class="bar-fill" style="width:${confPct}%;background:${isLowConf ? '#F59E0B' : '#7C3AED'}"></div></div>
      ${
        status === 'Running' && cfg?.mode === 'authorized-auto'
          ? `<div class="row">
              <button type="button" class="btn warn" data-action="pause">Pause</button>
              <button type="button" class="btn danger" data-action="stop">Stop</button>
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
      <div class="info-line">Running… analyzing with Gemini</div>
      <div class="row">
        <button type="button" class="btn warn" data-action="pause">Pause</button>
        <button type="button" class="btn danger" data-action="stop">Stop</button>
      </div>
    `;
  } else if (status === 'Paused') {
    bodyHtml = `
      <div class="info-line">Paused</div>
      <div class="row">
        <button type="button" class="btn primary" data-action="resume">Resume</button>
        <button type="button" class="btn danger" data-action="stop">Stop</button>
      </div>
    `;
  } else {
    bodyHtml = `
      <div class="stats">
        <div class="stat"><div class="stat-v">${snap?.session.detected ?? 0}</div><div class="stat-l">Detected</div></div>
        <div class="stat"><div class="stat-v">${snap?.session.completed ?? 0}</div><div class="stat-l">Done</div></div>
      </div>
      ${status === 'Completed' ? '<div class="notice ok">Completed.</div>' : ''}
      <button type="button" class="btn primary full" data-action="reset-and-start" ${isBusy ? 'disabled' : ''}>
        ${isBusy ? 'Starting…' : `Start (${escapeHtml(modeLabel)})`}
      </button>
    `;
  }

  const hlChecked = cfg?.highlightEnabled !== false;

  shadowRoot.innerHTML = `
    <style>${baseStyles()}</style>
    <div class="panel ${status === 'AwaitingReview' ? 'review-border' : ''}" role="region" aria-label="AutoPilot AI overlay">
      <div class="header">
        <div class="h-left">
          ${logoSvg}
          <div class="title">AutoPilot AI</div>
        </div>
        <div class="h-right">
          <span class="pill-status" style="color:${meta.color};background:${meta.bg};border-color:${meta.border}">
            <span class="dot" style="background:${meta.color}"></span>
            ${escapeHtml(meta.label)}
          </span>
          <button type="button" class="icon-btn" data-action="toggle" aria-label="Minimize">–</button>
        </div>
      </div>
      <div class="body">
        ${
          hasKey && !showAutoConfirm && !contextInvalidated
            ? `<div class="mode-bar">
                <button type="button" class="mode-btn ${cfg?.mode !== 'authorized-auto' ? 'active' : ''}" data-action="mode-assistance">Assistance</button>
                <button type="button" class="mode-btn ${cfg?.mode === 'authorized-auto' ? 'active' : ''}" data-action="mode-auto">Authorized Auto</button>
              </div>`
            : ''
        }
        ${pendingActionError ? `<div class="notice err">${escapeHtml(pendingActionError)}</div>` : ''}
        ${bodyHtml}
      </div>
      <div class="footer">
        <button type="button" class="link-btn" data-action="toggle-highlight">
          ${hlChecked ? 'Highlight: ON' : 'Highlight: OFF'}
        </button>
        <button type="button" class="link-btn muted" data-action="reset">Reset</button>
      </div>
    </div>
  `;
}

function handleShadowClick(event: Event): void {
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
      forceRender();
      break;
    case 'pause':
      void sendBg({ type: 'AGENT_PAUSE' });
      break;
    case 'resume':
      void sendBg({ type: 'AGENT_RESUME' });
      break;
    case 'stop':
      selectedOverride = null;
      void sendBg({ type: 'AGENT_EMERGENCY_STOP' });
      break;
    case 'reset':
      selectedOverride = null;
      pendingActionError = null;
      void sendBg({ type: 'AGENT_RESET_SESSION' });
      break;
    case 'reset-and-start':
      selectedOverride = null;
      isBusy = true;
      forceRender();
      void sendBg({ type: 'AGENT_RESET_AND_START' });
      break;
    case 'approve': {
      const idx =
        selectedOverride !== null
          ? selectedOverride
          : currentSnapshot?.currentRecommendation?.matchedOptionIndex ?? undefined;
      void sendBg({ type: 'REVIEW_APPROVE', optionIndex: idx });
      break;
    }
    case 'skip':
      void sendBg({ type: 'REVIEW_SKIP' });
      break;
    case 'select-override': {
      const raw = actionEl.getAttribute('data-index');
      if (raw !== null) {
        selectedOverride = Number(raw);
        forceRender();
      }
      break;
    }
    case 'toggle-highlight':
      void sendBg({
        type: 'SETTINGS_UPDATE',
        patch: { highlightEnabled: !(currentSettings?.highlightEnabled ?? true) },
      });
      break;
    case 'mode-assistance':
      showAutoConfirm = false;
      void sendBg({ type: 'MODE_SET', mode: 'assistance' });
      break;
    case 'mode-auto':
      if (currentSettings?.mode === 'authorized-auto') break;
      autoConfirmChecked = false;
      showAutoConfirm = true;
      forceRender();
      break;
    case 'toggle-confirm-check':
      autoConfirmChecked = (actionEl as HTMLInputElement).checked;
      forceRender();
      break;
    case 'cancel-auto':
      showAutoConfirm = false;
      autoConfirmChecked = false;
      forceRender();
      break;
    case 'confirm-auto':
      if (!autoConfirmChecked) break;
      showAutoConfirm = false;
      autoConfirmChecked = false;
      void sendBg({
        type: 'MODE_SET',
        mode: 'authorized-auto',
        confirmedPracticeAndTerms: true,
      });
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
      line-height: 1.4;
    }
    * { box-sizing: border-box; }
    button { font-family: inherit; cursor: pointer; pointer-events: auto !important; }
    button:disabled { opacity: 0.45; cursor: not-allowed; }
    .pill, .panel { pointer-events: auto !important; }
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
      width: 288px;
      max-height: calc(100vh - 96px);
      display: flex;
      flex-direction: column;
      background: #09090F;
      border: 1px solid #292936;
      border-radius: 12px;
      overflow: hidden;
      box-shadow: 0 14px 40px rgba(0, 0, 0, 0.5);
    }
    .review-border { border-top: 2px solid #F59E0B; }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 9px 11px;
      background: #13131D;
      border-bottom: 1px solid #292936;
    }
    .h-left, .h-right { display: flex; align-items: center; gap: 7px; }
    .title { font-weight: 600; font-size: 12.5px; }
    .icon-btn {
      width: 22px;
      height: 22px;
      border-radius: 6px;
      border: 1px solid #292936;
      background: #1C1C28;
      color: #F8FAFC;
      font-size: 14px;
      line-height: 1;
    }
    .body {
      padding: 10px 11px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      overflow-y: auto;
    }
    .opts { display: flex; flex-direction: column; gap: 4px; max-height: 185px; overflow-y: auto; }
    .opt {
      display: flex;
      align-items: flex-start;
      gap: 7px;
      width: 100%;
      padding: 6px 8px;
      border-radius: 7px;
      border: 1px solid #292936;
      background: #13131D;
      color: #F8FAFC;
      text-align: left;
      font-size: 11px;
    }
    .opt.pick { border-left: 3px solid #7C3AED; background: rgba(124,58,237,0.12); }
    .opt.sel { border-color: #A78BFA; }
    .opt-label {
      width: 17px;
      height: 17px;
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
    .opt-text { flex: 1; line-height: 1.3; }
    .tag {
      flex-shrink: 0;
      padding: 1px 5px;
      border-radius: 4px;
      background: rgba(124,58,237,0.25);
      color: #A78BFA;
      font-size: 9px;
      font-weight: 600;
    }
    .conf-row { display: flex; justify-content: space-between; font-size: 11px; }
    .bar { height: 4px; width: 100%; border-radius: 999px; background: #1C1C28; overflow: hidden; }
    .bar-fill { height: 100%; border-radius: 999px; }
    .notice {
      padding: 7px 9px;
      border-radius: 7px;
      font-size: 11px;
      border: 1px solid transparent;
    }
    .notice.warn { background: rgba(245,158,11,0.12); border-color: rgba(245,158,11,0.35); color: #FBBF24; }
    .notice.err { background: rgba(239,68,68,0.12); border-color: rgba(239,68,68,0.35); color: #F87171; }
    .notice.ok { background: rgba(52,211,153,0.12); border-color: rgba(52,211,153,0.35); color: #34D399; }
    .notice-sub { margin-top: 2px; opacity: 0.9; }
    .stats { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
    .stat {
      padding: 7px 6px;
      border-radius: 8px;
      background: #13131D;
      border: 1px solid #292936;
      text-align: center;
    }
    .stat-v { font-family: "JetBrains Mono", ui-monospace, monospace; font-size: 15px; font-weight: 600; }
    .stat-l { font-size: 10px; color: #A1A1AA; }
    .info-line { color: #A1A1AA; font-size: 11.5px; text-align: center; padding: 4px 0; }
    .row { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
    .row-3 { display: grid; grid-template-columns: 1.2fr 0.9fr 0.9fr; gap: 6px; }
    .btn {
      height: 31px;
      padding: 0 10px;
      border-radius: 7px;
      border: 1px solid transparent;
      font-size: 11.5px;
      font-weight: 500;
    }
    .full { width: 100%; }
    .primary { background: #7C3AED; color: #FFFFFF; }
    .primary:hover:not(:disabled) { background: #6D28D9; }
    .secondary { background: #1C1C28; color: #F8FAFC; border-color: #292936; }
    .warn { background: rgba(245,158,11,0.16); color: #FBBF24; border-color: rgba(245,158,11,0.35); }
    .danger { background: rgba(239,68,68,0.15); color: #F87171; border-color: rgba(239,68,68,0.35); }
    .mode-bar {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 3px;
      padding: 2px;
      border-radius: 7px;
      background: #13131D;
      border: 1px solid #292936;
    }
    .mode-btn {
      height: 24px;
      border: none;
      border-radius: 5px;
      background: transparent;
      color: #A1A1AA;
      font-size: 10.5px;
      font-weight: 500;
    }
    .mode-btn.active { background: #1C1C28; color: #F8FAFC; border: 1px solid #292936; }
    .confirm-box {
      display: flex;
      align-items: flex-start;
      gap: 7px;
      padding: 7px 9px;
      border-radius: 7px;
      background: #13131D;
      border: 1px solid #292936;
      font-size: 10.5px;
      cursor: pointer;
    }
    .confirm-box input { margin-top: 2px; accent-color: #7C3AED; }
    .footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 6px 11px;
      background: #13131D;
      border-top: 1px solid #292936;
    }
    .link-btn {
      background: none;
      border: none;
      padding: 0;
      color: #A78BFA;
      font-size: 10.5px;
      font-weight: 500;
    }
    .link-btn.muted { color: #A1A1AA; }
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
    forceRender();
  });

  document.addEventListener('keydown', (event) => {
    if (event.altKey && event.shiftKey && event.key.toLowerCase() === 'a') {
      event.preventDefault();
      isExpanded = !isExpanded;
      forceRender();
    }
  });
}
