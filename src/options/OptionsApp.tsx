import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  RotateCcw,
  Save,
  Shield,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useExtensionState } from '@/lib/client';
import {
  GEMINI_MODELS,
  type TestConnectionResult,
  type ThemePreference,
} from '@/lib/protocol';
import { Logo } from '@/components/Logo';
import { Badge, Button, Card, Modal, Toggle } from '@/components/ui';
import { ActivityTimeline } from '@/components/ActivityTimeline';

type NavSection = 'ai' | 'agent' | 'appearance' | 'privacy' | 'activity';

export function OptionsApp() {
  const { snapshot, settings, logs, history, ready, sendCommand } = useExtensionState();
  const [section, setSection] = useState<NavSection>('ai');

  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [model, setModel] = useState('gemini-3.5-flash-lite');
  const [timeoutSec, setTimeoutSec] = useState(20);
  const [retryLimit, setRetryLimit] = useState(2);
  const [thresholdPct, setThresholdPct] = useState(75);
  const [actionDelayMs, setActionDelayMs] = useState(900);
  const [indicatorsText, setIndicatorsText] = useState('');

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestConnectionResult | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<'history' | 'logs' | 'reset' | null>(null);

  useEffect(() => {
    if (!settings) return;
    setApiKey(settings.geminiApiKey);
    setModel(settings.geminiModel);
    setTimeoutSec(Math.round(settings.requestTimeoutMs / 1000));
    setRetryLimit(settings.retryLimit);
    setThresholdPct(Math.round(settings.reviewConfidenceThreshold * 100));
    setActionDelayMs(settings.actionDelayMs);
    setIndicatorsText(settings.gradedIndicators.join('\n'));
  }, [settings?.geminiApiKey, settings?.geminiModel, ready]);

  if (!ready || !settings || !snapshot) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg)] text-[var(--text-2)]">
        Loading settings…
      </div>
    );
  }

  async function handleSaveAi() {
    const res = await sendCommand({
      type: 'SETTINGS_UPDATE',
      patch: {
        geminiApiKey: apiKey.trim(),
        geminiModel: model,
      },
    });
    if (res.ok) {
      setSavedNotice('AI settings saved locally.');
      window.setTimeout(() => setSavedNotice(null), 2400);
    }
  }

  async function handleTestConnection() {
    setTesting(true);
    setTestResult(null);
    const res = await sendCommand<TestConnectionResult>({
      type: 'GEMINI_TEST_CONNECTION',
      apiKey: apiKey.trim(),
      model,
    });
    setTesting(false);
    if (res.data) {
      setTestResult(res.data);
    } else {
      setTestResult({
        ok: false,
        latencyMs: 0,
        model,
        error: res.error ?? 'Connection test failed.',
      });
    }
  }

  async function handleSaveAgent() {
    const indicators = indicatorsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    const res = await sendCommand({
      type: 'SETTINGS_UPDATE',
      patch: {
        requestTimeoutMs: Math.min(60, Math.max(5, timeoutSec)) * 1000,
        retryLimit: Math.min(3, Math.max(0, retryLimit)),
        reviewConfidenceThreshold: Math.min(0.99, Math.max(0.3, thresholdPct / 100)),
        actionDelayMs: Math.min(5000, Math.max(300, actionDelayMs)),
        gradedIndicators: indicators,
      },
    });
    if (res.ok) {
      setSavedNotice('Agent preferences saved.');
      window.setTimeout(() => setSavedNotice(null), 2400);
    }
  }

  async function executeConfirmedAction() {
    const action = confirmAction;
    setConfirmAction(null);
    if (action === 'history') {
      await sendCommand({ type: 'HISTORY_CLEAR' });
      setSavedNotice('Session history cleared.');
    } else if (action === 'logs') {
      await sendCommand({ type: 'LOGS_CLEAR' });
      setSavedNotice('Activity logs cleared.');
    } else if (action === 'reset') {
      await sendCommand({ type: 'SETTINGS_RESET' });
      setTestResult(null);
      setSavedNotice('All settings reset to defaults.');
    }
    window.setTimeout(() => setSavedNotice(null), 2400);
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <div className="mx-auto max-w-[920px] px-5 py-7 grid grid-cols-1 md:grid-cols-[210px_1fr] gap-6">
        {/* Sidebar Nav */}
        <aside className="space-y-5">
          <div className="flex items-center gap-2.5">
            <Logo size={32} />
            <div>
              <h1 className="text-[14.5px] font-semibold leading-tight">AutoPilot AI</h1>
              <p className="text-[11.5px] text-[var(--text-2)]">Settings</p>
            </div>
          </div>

          <nav className="space-y-1">
            {(
              [
                { id: 'ai', label: 'AI Provider' },
                { id: 'agent', label: 'Agent & Safeguards' },
                { id: 'appearance', label: 'Appearance' },
                { id: 'privacy', label: 'Privacy & Data' },
                { id: 'activity', label: 'Activity Logs' },
              ] as const
            ).map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  className={`w-full text-left px-3 py-2 rounded-lg text-[12.5px] font-medium transition-ui ${
                    active
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-2)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--bg-secondary)]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="pt-2 border-t border-[var(--border)]">
            <Button
              size="sm"
              variant="ghost"
              fullWidth
              onClick={() => void sendCommand({ type: 'OPEN_ONBOARDING' })}
            >
              Run Setup Wizard
            </Button>
          </div>
        </aside>

        {/* Main Content */}
        <main className="space-y-4">
          {savedNotice ? (
            <div className="rounded-lg border border-[var(--success)]/35 bg-[var(--success-soft)] px-3 py-2 text-[12px] text-[var(--success)] flex items-center gap-2 animate-fade-in">
              <CheckCircle2 size={14} />
              {savedNotice}
            </div>
          ) : null}

          {section === 'ai' ? (
            <Card className="p-5 space-y-5 animate-fade-in">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-[15px] font-semibold">AI Provider</h2>
                  <p className="text-[12px] text-[var(--text-2)] mt-0.5">
                    Your key is stored locally in <code className="font-mono text-[11px]">chrome.storage.local</code> and sent only to Google&apos;s Gemini API.
                  </p>
                </div>
                <Badge tone="accent">
                  <Sparkles size={11} />
                  Google Gemini
                </Badge>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[12px] font-medium text-[var(--text)]">
                  Model
                </label>
                <select
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className="w-full h-9 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-[12px] text-[var(--text)]"
                >
                  {GEMINI_MODELS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label} ({opt.id})
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-[var(--text-3)]">
                  {GEMINI_MODELS.find((m) => m.id === model)?.description}
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[12px] font-medium text-[var(--text)]">
                  Gemini API Key
                </label>
                <div className="relative">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="AIza..."
                    autoComplete="off"
                    spellCheck={false}
                    className="w-full h-9 rounded-lg border border-[var(--border)] bg-[var(--bg)] pl-3 pr-10 font-mono text-[12px] text-[var(--text)] placeholder:text-[var(--text-3)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((v) => !v)}
                    aria-label={showKey ? 'Hide API key' : 'Show API key'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-[var(--text-2)] hover:text-[var(--text)]"
                  >
                    {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
                <p className="text-[11px] text-[var(--text-3)]">
                  Get a free-tier key at{' '}
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noreferrer"
                    className="text-[var(--accent-2)] hover:underline"
                  >
                    aistudio.google.com/apikey
                  </a>
                  . Never share or commit your key.
                </p>
              </div>

              {testResult ? (
                <div
                  className={`rounded-lg border px-3 py-2.5 text-[12px] flex items-start gap-2.5 ${
                    testResult.ok
                      ? 'border-[var(--success)]/35 bg-[var(--success-soft)] text-[var(--success)]'
                      : 'border-[var(--error)]/35 bg-[var(--error-soft)] text-[var(--error)]'
                  }`}
                >
                  {testResult.ok ? (
                    <CheckCircle2 size={15} className="mt-0.5 shrink-0" />
                  ) : (
                    <XCircle size={15} className="mt-0.5 shrink-0" />
                  )}
                  <div className="space-y-0.5">
                    <div className="font-medium">
                      {testResult.ok
                        ? `Connected to ${testResult.model}`
                        : `Connection failed (${testResult.errorKind ?? 'error'})`}
                    </div>
                    <div className="font-mono text-[11px] opacity-90">
                      {testResult.ok
                        ? `Latency: ${testResult.latencyMs}ms`
                        : testResult.error}
                    </div>
                  </div>
                </div>
              ) : null}

              <div className="flex items-center gap-2 pt-1">
                <Button variant="primary" onClick={() => void handleSaveAi()}>
                  <Save size={14} />
                  Save AI Settings
                </Button>
                <Button
                  variant="secondary"
                  disabled={testing || !apiKey.trim()}
                  onClick={() => void handleTestConnection()}
                >
                  {testing ? <Loader2 size={14} className="animate-spin" /> : null}
                  Test Connection
                </Button>
              </div>
            </Card>
          ) : section === 'agent' ? (
            <Card className="p-5 space-y-5 animate-fade-in">
              <div>
                <h2 className="text-[15px] font-semibold">Agent &amp; Safeguards</h2>
                <p className="text-[12px] text-[var(--text-2)] mt-0.5">
                  Tune detection, review thresholds, and graded/proctored safety rules.
                </p>
              </div>

              <div className="space-y-3.5">
                <Toggle
                  checked={settings.domDetectionEnabled}
                  onChange={(next) =>
                    void sendCommand({
                      type: 'SETTINGS_UPDATE',
                      patch: { domDetectionEnabled: next },
                    })
                  }
                  label="DOM question detection"
                  description="Extract Concept Check questions and options directly from student.rateed.ai."
                />
                <Toggle
                  checked={settings.highlightEnabled}
                  onChange={(next) =>
                    void sendCommand({
                      type: 'SETTINGS_UPDATE',
                      patch: { highlightEnabled: next },
                    })
                  }
                  label="Highlight recommended option on page"
                  description="Adds a removable purple left border and AI pick badge."
                />
                <Toggle
                  checked={settings.inPageOverlayEnabled}
                  onChange={(next) =>
                    void sendCommand({
                      type: 'SETTINGS_UPDATE',
                      patch: { inPageOverlayEnabled: next },
                    })
                  }
                  label="Show floating control panel on Rateed AI"
                  description="Keeps AutoPilot AI visible and usable even when Rateed AI runs in fullscreen mode (toggle anytime with Alt+Shift+A)."
                />
                <Toggle
                  checked={settings.autoAdvanceNextModule}
                  onChange={(next) =>
                    void sendCommand({
                      type: 'SETTINGS_UPDATE',
                      patch: { autoAdvanceNextModule: next },
                    })
                  }
                  label="Auto-advance to next module after submission"
                  description="In Authorized Practice Auto Mode, opens the next pending Topic/Chapter/Module after submitting."
                />
                <Toggle
                  checked={settings.visionFallbackEnabled}
                  onChange={(next) =>
                    void sendCommand({
                      type: 'SETTINGS_UPDATE',
                      patch: { visionFallbackEnabled: next },
                    })
                  }
                  label="Vision screenshot fallback (optional)"
                  description="Off by default. Captures the visible Rateed AI tab via captureVisibleTab only when DOM parsing fails, and sends the image to Google Gemini."
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[var(--border)]">
                <div className="space-y-1.5">
                  <label className="text-[12px] font-medium flex justify-between">
                    <span>Review confidence threshold</span>
                    <span className="font-mono text-[var(--accent-2)]">{thresholdPct}%</span>
                  </label>
                  <input
                    type="range"
                    min={30}
                    max={99}
                    value={thresholdPct}
                    onChange={(e) => setThresholdPct(Number(e.target.value))}
                    className="w-full accent-[#7C3AED]"
                  />
                  <p className="text-[11px] text-[var(--text-3)]">
                    Auto Mode falls back to manual review below this certainty.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[12px] font-medium">Request timeout (seconds)</label>
                  <input
                    type="number"
                    min={5}
                    max={60}
                    value={timeoutSec}
                    onChange={(e) => setTimeoutSec(Number(e.target.value))}
                    className="w-full h-9 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-[12px]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[12px] font-medium">Retry limit</label>
                  <input
                    type="number"
                    min={0}
                    max={3}
                    value={retryLimit}
                    onChange={(e) => setRetryLimit(Number(e.target.value))}
                    className="w-full h-9 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-[12px]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[12px] font-medium">Action delay (ms)</label>
                  <input
                    type="number"
                    min={300}
                    max={5000}
                    step={100}
                    value={actionDelayMs}
                    onChange={(e) => setActionDelayMs(Number(e.target.value))}
                    className="w-full h-9 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-[12px]"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[12px] font-medium">
                  Graded / proctored indicator keywords (one per line)
                </label>
                <textarea
                  rows={5}
                  value={indicatorsText}
                  onChange={(e) => setIndicatorsText(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5 font-mono text-[11.5px] text-[var(--text)]"
                />
                <p className="text-[11px] text-[var(--text-3)]">
                  If any visible indicator or countdown timer is detected, Authorized Auto Mode immediately falls back to manual review.
                </p>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-[var(--border)]">
                <div className="text-[11.5px] text-[var(--text-2)]">
                  Auto Mode status:{' '}
                  <span className="font-medium text-[var(--text)]">
                    {settings.mode === 'authorized-auto'
                      ? 'Enabled (practice confirmed)'
                      : 'Off (Assistance Mode)'}
                  </span>
                </div>
                <Button variant="primary" onClick={() => void handleSaveAgent()}>
                  <Save size={14} />
                  Save Preferences
                </Button>
              </div>
            </Card>
          ) : section === 'appearance' ? (
            <Card className="p-5 space-y-5 animate-fade-in">
              <div>
                <h2 className="text-[15px] font-semibold">Appearance</h2>
                <p className="text-[12px] text-[var(--text-2)] mt-0.5">
                  Choose a calm theme and motion preference.
                </p>
              </div>

              <div className="space-y-2">
                <label className="text-[12px] font-medium">Theme</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['dark', 'light', 'system'] as ThemePreference[]).map((pref) => {
                    const active = settings.theme === pref;
                    return (
                      <button
                        key={pref}
                        type="button"
                        onClick={() =>
                          void sendCommand({ type: 'SETTINGS_UPDATE', patch: { theme: pref } })
                        }
                        className={`rounded-lg border px-3 py-2.5 text-[12.5px] font-medium capitalize transition-ui ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-2)]'
                            : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-2)] hover:text-[var(--text)]'
                        }`}
                      >
                        {pref}
                      </button>
                    );
                  })}
                </div>
              </div>

              <Toggle
                checked={settings.reducedMotion}
                onChange={(next) =>
                  void sendCommand({ type: 'SETTINGS_UPDATE', patch: { reducedMotion: next } })
                }
                label="Reduce motion"
                description="Minimize transitions and disable pulsing indicators."
              />
            </Card>
          ) : section === 'privacy' ? (
            <Card className="p-5 space-y-5 animate-fade-in">
              <div className="flex items-start gap-3">
                <div className="rounded-lg bg-[var(--accent-soft)] p-2 text-[var(--accent-2)]">
                  <Shield size={18} />
                </div>
                <div>
                  <h2 className="text-[15px] font-semibold">Privacy &amp; Local Data</h2>
                  <p className="text-[12px] text-[var(--text-2)] mt-1 leading-relaxed">
                    AutoPilot AI has no backend, database, analytics, or account system. When you analyze a question, the extracted question text (and a screenshot <strong className="text-[var(--text)]">only if you enable Vision fallback</strong>) is sent directly from your browser to Google&apos;s Gemini API using your own API key. All settings, logs, and session history stay in local Chrome storage.
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3 grid grid-cols-3 gap-3 text-center">
                <div>
                  <div className="font-mono text-[15px] font-semibold">{history.length}</div>
                  <div className="text-[11px] text-[var(--text-2)]">Sessions</div>
                </div>
                <div>
                  <div className="font-mono text-[15px] font-semibold">{logs.length}</div>
                  <div className="text-[11px] text-[var(--text-2)]">Log entries</div>
                </div>
                <div>
                  <div className="font-mono text-[15px] font-semibold">
                    {snapshot.manuallyGradedUrls.length}
                  </div>
                  <div className="text-[11px] text-[var(--text-2)]">Graded locks</div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => setConfirmAction('history')}>
                  <Trash2 size={13} />
                  Clear Session History
                </Button>
                <Button variant="secondary" onClick={() => setConfirmAction('logs')}>
                  <Trash2 size={13} />
                  Clear Logs
                </Button>
                <Button variant="danger" onClick={() => setConfirmAction('reset')}>
                  <RotateCcw size={13} />
                  Reset All Settings
                </Button>
              </div>
            </Card>
          ) : (
            <Card className="p-5 space-y-4 animate-fade-in">
              <div>
                <h2 className="text-[15px] font-semibold">Activity Logs</h2>
                <p className="text-[12px] text-[var(--text-2)] mt-0.5">
                  Real runtime events recorded locally. Export as JSON or clear at any time.
                </p>
              </div>
              <ActivityTimeline
                logs={logs}
                onClear={() => setConfirmAction('logs')}
                onRetry={() => void sendCommand({ type: 'AGENT_RETRY' })}
                onOpenSettings={() => setSection('ai')}
              />
            </Card>
          )}
        </main>
      </div>

      <Modal
        open={confirmAction !== null}
        title={
          confirmAction === 'history'
            ? 'Clear session history?'
            : confirmAction === 'logs'
              ? 'Clear activity logs?'
              : 'Reset all settings?'
        }
        onClose={() => setConfirmAction(null)}
        footer={
          <>
            <Button size="sm" variant="ghost" onClick={() => setConfirmAction(null)}>
              Cancel
            </Button>
            <Button size="sm" variant="danger" onClick={() => void executeConfirmedAction()}>
              Confirm
            </Button>
          </>
        }
      >
        {confirmAction === 'history'
          ? 'This removes all stored session summaries from Chrome local storage.'
          : confirmAction === 'logs'
            ? 'This permanently deletes all recorded log entries.'
            : 'This resets your API key, model, mode, thresholds, and preferences back to defaults.'}
      </Modal>
    </div>
  );
}
