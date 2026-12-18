const HOST_ID = 'autopilot-ai-auto-banner';

export function setAutoBanner(active: boolean, statusText: string, reason?: string): void {
  // Remove any orphaned duplicate banners left after extension reload
  document.querySelectorAll(`[id="${HOST_ID}"]`).forEach((node, idx) => {
    if (idx > 0) node.remove();
  });
  const existing = document.getElementById(HOST_ID);
  if (!active) {
    existing?.remove();
    return;
  }

  const parent =
    document.fullscreenElement instanceof HTMLElement
      ? document.fullscreenElement
      : document.body;

  let host = existing;
  let shadow: ShadowRoot;
  if (!host) {
    host = document.createElement('div');
    host.id = HOST_ID;
    host.setAttribute('data-autopilot-ui', 'true');
    shadow = host.attachShadow({ mode: 'open' });
    parent.appendChild(host);
  } else {
    if (host.parentElement !== parent) {
      parent.appendChild(host);
    }
    shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
  }

  shadow.innerHTML = `
    <style>
      :host {
        all: initial;
        position: fixed;
        top: 12px;
        left: 50%;
        transform: translateX(-50%);
        z-index: 2147483640;
        pointer-events: none;
        font-family: Inter, system-ui, -apple-system, sans-serif;
      }
      .banner {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 7px 12px;
        border-radius: 999px;
        background: #09090F;
        border: 1px solid #7C3AED;
        color: #F8FAFC;
        font-size: 12px;
        font-weight: 500;
        box-shadow: 0 6px 24px rgba(0, 0, 0, 0.35);
      }
      .dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: #A78BFA;
      }
      .sub {
        color: #A1A1AA;
        font-size: 11px;
        font-weight: 400;
      }
    </style>
    <div class="banner" role="status" aria-live="polite">
      <span class="dot"></span>
      <span>AutoPilot AI</span>
      <span class="sub">· ${escapeHtml(statusText || 'Authorized Practice Auto Mode')}${reason ? ` (${escapeHtml(reason)})` : ''}</span>
    </div>
  `;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
