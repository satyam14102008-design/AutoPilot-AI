import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useExtensionState } from '@/lib/client';
import {
  GEMINI_MODELS,
  RATEED_MATCH_PATTERN,
  type TestConnectionResult,
} from '@/lib/protocol';
import { Logo } from '@/components/Logo';
import { Badge, Button, Card } from '@/components/ui';

const TOTAL_STEPS = 5;

export function OnboardingApp() {
  const { snapshot, settings, ready, sendCommand } = useExtensionState();
  const [step, setStep] = useState(1);

  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [model, setModel] = useState('gemini-3.5-flash-lite');

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestConnectionResult | null>(null);
  const [hostGranted, setHostGranted] = useState(false);
  const [practiceConfirmed, setPracticeConfirmed] = useState(false);

  useEffect(() => {
    if (!settings) return;
    if (settings.geminiApiKey && !apiKey) setApiKey(settings.geminiApiKey);
    if (settings.geminiModel) setModel(settings.geminiModel);
    if (settings.practiceTermsConfirmed) setPracticeConfirmed(true);
  }, [settings, ready]);

  useEffect(() => {
    if (typeof chrome !== 'undefined' && chrome.permissions?.contains) {
      chrome.permissions.contains({ origins: [RATEED_MATCH_PATTERN] }, (granted) => {
        setHostGranted(Boolean(granted));
      });
    }
  }, [step]);

  if (!ready || !settings || !snapshot) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg)] text-[var(--text-2)]">
        Loading setup…
      </div>
    );
  }

  async function saveKeyAndContinue() {
    await sendCommand({
      type: 'SETTINGS_UPDATE',
      patch: {
        geminiApiKey: apiKey.trim(),
        geminiModel: model,
      },
    });
    setTestResult(null);
    setStep(3);
  }

  async function runLiveTest() {
    setTesting(true);
    setTestResult(null);
    const res = await sendCommand<TestConnectionResult>({
      type: 'GEMINI_TEST_CONNECTION',
      apiKey: apiKey.trim(),
      model,
    });
    setTesting(false);
    setTestResult(
      res.data ?? {
        ok: false,
        latencyMs: 0,
        model,
        error: res.error ?? 'Connection test failed.',
      }
    );
  }

  async function requestHostPermission() {
    try {
      const granted = await chrome.permissions.request({
        origins: [RATEED_MATCH_PATTERN],
      });
      setHostGranted(granted);
      await sendCommand({ type: 'REFRESH_TAB' });
    } catch {
      setHostGranted(false);
    }
  }

  async function finishOnboarding(openRateed: boolean) {
    await sendCommand({
      type: 'SETTINGS_UPDATE',
      patch: {
        onboardingComplete: true,
        rateedAccessConfirmed: hostGranted,
        practiceTermsConfirmed: practiceConfirmed,
      },
    });
    await sendCommand({ type: 'ONBOARDING_COMPLETE' });
    if (openRateed) {
      await sendCommand({ type: 'OPEN_RATEED' });
    }
    window.close();
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex items-center justify-center p-6">
      <div className="w-full max-w-[540px] space-y-5">
        {/* Progress Indicator */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Logo size={28} />
            <span className="text-[14px] font-semibold">AutoPilot AI</span>
          </div>
          <span className="font-mono text-[11.5px] text-[var(--text-2)]">
            Step {step} of {TOTAL_STEPS}
          </span>
        </div>

        <div className="grid grid-cols-5 gap-1.5">
          {Array.from({ length: TOTAL_STEPS }).map((_, idx) => (
            <div
              key={idx}
              className={`h-1 rounded-full transition-ui ${
                idx + 1 <= step ? 'bg-[var(--accent)]' : 'bg-[var(--bg-elevated)]'
              }`}
            />
          ))}
        </div>

        <Card className="p-6 space-y-5 animate-fade-in">
          {step === 1 ? (
            <div className="space-y-4">
              <Badge tone="accent">Personal-Use Extension</Badge>
              <div className="space-y-2">
                <h1 className="text-[20px] font-semibold tracking-tight">
                  Welcome to AutoPilot AI
                </h1>
                <p className="text-[13px] text-[var(--text-2)] leading-relaxed">
                  A calm, transparent Chrome learning assistant for Rateed AI. It reads Concept Check questions, asks Google Gemini using your own API key, and explains recommendations right beside the page.
                </p>
              </div>
              <ul className="space-y-2 text-[12.5px] text-[var(--text-2)]">
                <li className="flex items-center gap-2">
                  <ShieldCheck size={15} className="text-[var(--success)] shrink-0" />
                  Assistance Mode is the default — nothing is clicked without your approval.
                </li>
                <li className="flex items-center gap-2">
                  <ShieldCheck size={15} className="text-[var(--success)] shrink-0" />
                  Zero backend, database, login, or hidden/stealth behavior.
                </li>
                <li className="flex items-center gap-2">
                  <ShieldCheck size={15} className="text-[var(--success)] shrink-0" />
                  Restricted solely to <code className="font-mono text-[11px] text-[var(--text)]">student.rateed.ai</code>.
                </li>
              </ul>
            </div>
          ) : step === 2 ? (
            <div className="space-y-4">
              <div className="space-y-1">
                <h1 className="text-[18px] font-semibold">Enter your Gemini API key</h1>
                <p className="text-[12.5px] text-[var(--text-2)]">
                  Create a free-tier key at{' '}
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noreferrer"
                    className="text-[var(--accent-2)] hover:underline"
                  >
                    aistudio.google.com/apikey
                  </a>
                  . It stays strictly in your browser&apos;s local storage.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="text-[12px] font-medium">Model</label>
                <select
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className="w-full h-9 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-[12px]"
                >
                  {GEMINI_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label} ({m.id})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-[12px] font-medium">Google Gemini API Key</label>
                <div className="relative">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="AIza..."
                    autoComplete="off"
                    spellCheck={false}
                    className="w-full h-10 rounded-lg border border-[var(--border)] bg-[var(--bg)] pl-3 pr-10 font-mono text-[12.5px]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((v) => !v)}
                    aria-label={showKey ? 'Hide API key' : 'Show API key'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-2)] hover:text-[var(--text)]"
                  >
                    {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>
            </div>
          ) : step === 3 ? (
            <div className="space-y-4">
              <div className="space-y-1">
                <h1 className="text-[18px] font-semibold">Test live Gemini connection</h1>
                <p className="text-[12.5px] text-[var(--text-2)]">
                  Before continuing, run a real request to verify your key and selected model (<code className="font-mono text-[11px] text-[var(--accent-2)]">{model}</code>).
                </p>
              </div>

              <Button
                variant="primary"
                size="lg"
                fullWidth
                disabled={testing || !apiKey.trim()}
                onClick={() => void runLiveTest()}
              >
                {testing ? <Loader2 size={15} className="animate-spin" /> : null}
                {testing ? 'Testing connection…' : 'Run Live Connection Test'}
              </Button>

              {testResult ? (
                <div
                  className={`rounded-xl border p-3.5 text-[12.5px] flex items-start gap-2.5 ${
                    testResult.ok
                      ? 'border-[var(--success)]/35 bg-[var(--success-soft)] text-[var(--success)]'
                      : 'border-[var(--error)]/35 bg-[var(--error-soft)] text-[var(--error)]'
                  }`}
                >
                  {testResult.ok ? (
                    <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
                  ) : (
                    <XCircle size={16} className="mt-0.5 shrink-0" />
                  )}
                  <div className="space-y-1">
                    <div className="font-semibold">
                      {testResult.ok
                        ? `Connected cleanly in ${testResult.latencyMs}ms`
                        : `Test failed (${testResult.errorKind ?? 'error'})`}
                    </div>
                    {!testResult.ok ? (
                      <div className="text-[12px] opacity-90 space-y-1">
                        <p className="font-mono text-[11px]">{testResult.error}</p>
                        <p className="text-[var(--text-2)]">
                          Go back to double-check your API key, verify quota limits in Google AI Studio, or try another model.
                        </p>
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          ) : step === 4 ? (
            <div className="space-y-4">
              <div className="space-y-1">
                <h1 className="text-[18px] font-semibold">Authorize Rateed AI access</h1>
                <p className="text-[12.5px] text-[var(--text-2)]">
                  Grant access exclusively to <code className="font-mono text-[11px] text-[var(--accent-2)]">https://student.rateed.ai/*</code> and confirm how you will use it.
                </p>
              </div>

              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-medium">Host permission</span>
                  <Badge tone={hostGranted ? 'success' : 'warning'}>
                    {hostGranted ? 'Granted' : 'Not granted'}
                  </Badge>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-medium">Rateed AI tab</span>
                  <Badge tone={snapshot.rateedTabDetected ? 'success' : 'neutral'}>
                    {snapshot.rateedTabDetected ? 'Detected' : 'Not open yet'}
                  </Badge>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" onClick={() => void requestHostPermission()}>
                    {hostGranted ? 'Re-check Permission' : 'Grant Host Permission'}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void sendCommand({ type: 'OPEN_RATEED' })}
                  >
                    Open Rateed AI
                  </Button>
                </div>
              </div>

              <label className="flex items-start gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={practiceConfirmed}
                  onChange={(e) => setPracticeConfirmed(e.target.checked)}
                  className="mt-0.5 accent-[#7C3AED]"
                />
                <span className="text-[12px] text-[var(--text)] leading-relaxed">
                  I will use AutoPilot AI only on practice/learning content where AI assistance (and automation, if I later enable Authorized Practice Auto Mode) is permitted by platform and institutional rules.
                </span>
              </label>
            </div>
          ) : (
            <div className="space-y-4 text-center py-2">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--success-soft)] border border-[var(--success)]/35 text-[var(--success)]">
                <CheckCircle2 size={24} />
              </div>
              <div className="space-y-1.5">
                <h1 className="text-[20px] font-semibold">AutoPilot AI is ready</h1>
                <p className="text-[12.5px] text-[var(--text-2)] max-w-[380px] mx-auto">
                  Pin AutoPilot AI in your Chrome toolbar, open <code className="font-mono text-[11px] text-[var(--text)]">student.rateed.ai/dashboard</code>, and launch in Assistance Mode.
                </p>
              </div>
              <div className="flex justify-center gap-2 pt-2">
                <Button variant="primary" size="lg" onClick={() => void finishOnboarding(true)}>
                  Open Rateed AI &amp; Finish
                </Button>
                <Button variant="secondary" size="lg" onClick={() => void finishOnboarding(false)}>
                  Finish
                </Button>
              </div>
            </div>
          )}

          {/* Footer Navigation */}
          {step < 5 ? (
            <div className="flex items-center justify-between pt-3 border-t border-[var(--border)]">
              <Button
                variant="ghost"
                size="md"
                disabled={step === 1}
                onClick={() => setStep((s) => Math.max(1, s - 1))}
              >
                <ArrowLeft size={14} />
                Back
              </Button>
              {step === 1 ? (
                <Button variant="primary" size="md" onClick={() => setStep(2)}>
                  Get Started
                  <ArrowRight size={14} />
                </Button>
              ) : step === 2 ? (
                <Button
                  variant="primary"
                  size="md"
                  disabled={!apiKey.trim()}
                  onClick={() => void saveKeyAndContinue()}
                >
                  Next
                  <ArrowRight size={14} />
                </Button>
              ) : step === 3 ? (
                <Button
                  variant="primary"
                  size="md"
                  disabled={!testResult?.ok}
                  onClick={() => setStep(4)}
                >
                  Next
                  <ArrowRight size={14} />
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="md"
                  disabled={!practiceConfirmed}
                  onClick={() => setStep(5)}
                >
                  Next
                  <ArrowRight size={14} />
                </Button>
              )}
            </div>
          ) : null}
        </Card>
      </div>
    </div>
  );
}
