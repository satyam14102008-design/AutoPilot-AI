# AutoPilot AI

A personal-use **Manifest V3** Chrome extension built for learning and authorized practice assistance on **Rateed AI** (`https://student.rateed.ai/*`).

No backend, database, account system, dummy data, hardcoded API keys, or stealth/evasion behavior. All AI requests go directly from your browser to Google's Gemini API using your own key stored in `chrome.storage.local`.

---

## Features

- **Assistance Mode (default):** Extracts the active Concept Check question, calls Gemini for a strict JSON recommendation (`answer`, `confidence`, `explanation`), highlights the recommended option with a removable purple left border and `"AI pick"` tag, and waits for you to **Approve**, **Choose other**, or **Skip**.
- **Authorized Practice Auto Mode:** Off by default. Requires an explicit confirmation dialog verifying the content is ungraded practice material permitted by platform rules. Shows a persistent visible banner while active, auto-advances to the next pending Topic/Chapter/Module after submission (toggleable), and immediately falls back to manual review when:
  - confidence drops below your configured review threshold,
  - the question or options cannot be parsed cleanly,
  - a graded/proctored indicator or countdown timer is detected, or
  - you manually marked the current section as graded.
- **One-click Emergency Stop** from Popup and Side Panel.
- **Synchronized surfaces:** Compact Popup (`~390px`), persistent Side Panel workspace, full Settings page, 5-step Onboarding wizard, and filterable/exportable Activity Timeline.
- **Local assets & strict CSP:** Inter and JetBrains Mono fonts bundled locally (`@fontsource`), generated SVG→PNG icons (`16/32/48/128px`), dark/light/system themes, and `prefers-reduced-motion` support.

---

## Build & Install in Chrome

### Prerequisites
- Node.js **18+** (`node -v`)
- Google Chrome (Desktop)

### 1. Clone and build the extension
```bash
git clone https://github.com/satyam14102008-design/AutoPilot-AI.git
cd AutoPilot-AI
npm install
npm run build
```
This generates icons (`public/icons/icon-*.png`), compiles the React UI pages, background service worker, and self-contained content script into `dist/`, and runs TypeScript type checking.

> **Using on Rateed AI fullscreen mode?** Open the visible **AutoPilot AI** floating pill in the bottom-right corner (or press **`Alt+Shift+A`**). You can switch to **Authorized Auto** after confirming the practice/rules checkbox, use **Stop** or **Reset & Start** to clear stale state instantly, and turn the overlay off anytime in Settings.

### 2. Load unpacked in Chrome Developer Mode
1. Open `chrome://extensions` in Chrome.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked**.
4. Select the `dist/` folder inside this repository.
5. Pin **AutoPilot AI** from the Extensions toolbar menu.

---

## How to Get & Configure Your Google Gemini API Key

1. Visit **[Google AI Studio — API Keys](https://aistudio.google.com/apikey)**.
2. Sign in with your Google account.
3. Click **Create API key** (choose or create a project if prompted).
4. Copy the generated key (`AIza...`). **Do not share it or commit it to git.**
5. Open **AutoPilot AI Onboarding** (opens automatically on install) or **Settings → AI Provider**.
6. Select a model (default: `gemini-3.5-flash-lite`), paste your key, and click **Save AI Settings**.
7. Click **Test Connection** — it sends a live request to Gemini and reports the real latency or exact classified error (`invalid_key`, `quota_exceeded`, `network`, `timeout`, `safety_block`, `malformed_json`).

**Cost note:** Google AI Studio provides a **free tier** with rate limits. No payment or billing account is required to get started.

---

## Permissions Explained

| Permission | Why it is required |
|---|---|
| `activeTab` | Inspect the active tab when you interact with AutoPilot AI (and optional `captureVisibleTab` only if you enable Vision fallback). |
| `storage` | Store your Gemini API key, preferences, state snapshot, real logs, and session history locally in `chrome.storage.local`. |
| `sidePanel` | Display the persistent AutoPilot AI workspace alongside Rateed AI. |
| `scripting` | Re-inject `content.js` into an already-open `student.rateed.ai` tab after installing or reloading the extension. |
| `https://student.rateed.ai/*` | Restrict content script injection and host access strictly to Rateed AI. |

CSP (`connect-src`) allows outbound network requests **only** to `https://generativelanguage.googleapis.com`.

---

## Running Unit Tests

```bash
npm test
```

Covers:
- Strict JSON Gemini response parser, fence stripping, bounds validation, option matcher, and HTTP error classification (`tests/gemini.test.ts`).
- Background state machine transitions, Emergency Stop, and Authorized Auto Mode safeguard fallbacks (`tests/stateMachine.test.ts`).
- Typed storage wrapper, partial updates, resets, logs, and API key masking (`tests/storage.test.ts`).

---

## How to Verify Each Feature Works

1. **Onboarding & Connection Test:** Run through all 5 steps; confirm **Next** on Step 3 stays disabled until a live Gemini test passes.
2. **Dashboard Detection:** Open `https://student.rateed.ai/dashboard` and open the popup — verify the **Rateed AI tab** row shows green (`Dashboard`), and the Side Panel lists pending/completed topic counts.
3. **Assistance Mode Extraction:** Open a **Concept Check** modal, click **Analyze Current Question**, confirm the real question/options appear in the Side Panel, the recommended option gets a thin purple left border + `"AI pick"` tag on the page, and nothing is clicked until you press **Approve**.
4. **Manual Graded Lock:** Click **Mark this section as graded** in the Side Panel → Site Info, and verify Auto Mode refuses to click automatically on that URL.
5. **Activity Logs & Export:** Check Popup → **Activity** (or Settings → **Activity Logs**), expand an entry to inspect model/latency/tokens, filter by status, and click **Export** to download real JSON logs.
6. **Authorized Practice Auto Mode & Emergency Stop:** Switch the segmented control to **Authorized Auto**, confirm the explicit dialog appears, verify the visible banner renders on `student.rateed.ai`, and test **Pause** and **Emergency Stop**.

---

## Known Limitations

- **Selector matching without raw `outerHTML`:** DOM extraction in `src/content/extractor.ts` was built from your live screenshots of `student.rateed.ai` using semantic heading/badge/ARIA heuristics (`"Concept Check"`, `"QUESTION X OF Y"`, circular `A`–`D` option cards, `CHECK` badges, `UNLOCKED TOPICS`). If Rateed AI updates its markup or uses non-standard custom components, sharing the element's `outerHTML` lets selectors be tightened directly.
- **Google Gemini only:** Ollama is intentionally omitted from the UI because no local Ollama server was running/verified during setup.
- **Single-choice Concept Checks:** Current extraction focuses on single-choice multiple-choice Concept Check modals (`A`–`F`). Free-text, multi-select checkboxes, or coding editor prompts are not auto-filled and fall back to manual review.
- **Vision fallback:** Uses `chrome.tabs.captureVisibleTab` only when explicitly enabled in Settings and DOM parsing fails; it captures the visible viewport, not a cropped element.
- **Live Chrome verification:** Because automated shell verification cannot access your personal logged-in Rateed AI session or your private Gemini API key, final end-to-end verification requires loading `dist/` in Chrome with your own key.
