import { useState } from 'react';
import {
  Activity,
  ExternalLink,
  LayoutDashboard,
  Pause,
  Play,
  RotateCcw,
  Settings as SettingsIcon,
  ShieldCheck,
  Sparkles,
  Square,
} from 'lucide-react';
import { useCountUp, useElapsedMs, useExtensionState } from '@/lib/client';
import { formatDuration } from '@/lib/logger';
import { GEMINI_MODELS, type OperatingMode } from '@/lib/protocol';
import { Logo } from '@/components/Logo';
import {
  Button,
  Card,
  Modal,
  ProgressBar,
  SegmentedControl,
  StatusDot,
  StatusPill,
  Toggle,
} from '@/components/ui';
import { StatusEmptyState, type EmptyStateVariant } from '@/components/StatusEmptyState';
import { ActivityTimeline } from '@/components/ActivityTimeline';

type BottomTab = 'dashboard' | 'activity' | 'settings';

export function PopupApp() {
  const { snapshot, settings, logs, ready, sendCommand } = useExtensionState();
  const [activeTab, setActiveTab] = useState<BottomTab>('dashboard');
  const [autoConfirmOpen, setAutoConfirmOpen] = useState(false);
  const [autoConfirmChecked, setAutoConfirmChecked] = useState(false);

  const detectedCount = useCountUp(snapshot?.session.detected ?? 0);
  const analyzedCount = useCountUp(snapshot?.session.analyzed ?? 0);
  const completedCount = useCountUp(snapshot?.session.completed ?? 0);
  const elapsedMs = useElapsedMs(
    snapshot?.session.startedAt ?? null,
    snapshot?.session.endedAt ?? null,
    snapshot?.session.elapsedMs ?? 0,
    snapshot?.status === 'Running' || snapshot?.status === 'AwaitingReview'
  );

  if (!ready || !snapshot || !settings) {
    return (
      <div className="w-[390px] min-h-[520px] flex items-center justify-center bg-[var(--bg)] text-[var(--text-2)] text-[12.5px]">
        Loading AutoPilot AI…
      </div>
    );
  }

  const hasApiKey = settings.geminiApiKey.trim().length > 0;
  const modelLabel =
    GEMINI_MODELS.find((m) => m.id === settings.geminiModel)?.id ?? settings.geminiModel;

  const blocker: {
    variant: EmptyStateVariant;
    cause?: string;
    onAction: () => void;
    actionLabel?: string;
  } | null = !hasApiKey
    ? {
        variant: 'api_key_missing',
        onAction: () => void sendCommand({ type: 'OPEN_OPTIONS' }),
      }
    : !snapshot.rateedTabDetected
      ? {
          variant: 'tab_not_found',
          onAction: () => void sendCommand({ type: 'OPEN_RATEED' }),
        }
      : snapshot.page?.pageKind === 'unsupported'
        ? {
            variant: 'unsupported_interface',
            onAction: () => void sendCommand({ type: 'REFRESH_TAB' }),
          }
        : null;

  const sessionTone: 'green' | 'amber' | 'red' | 'gray' =
    snapshot.status === 'Running' || snapshot.status === 'Completed'
      ? 'green'
      : snapshot.status === 'Paused' || snapshot.status === 'AwaitingReview'
        ? 'amber'
        : snapshot.status === 'Error'
          ? 'red'
          : 'gray';

  const geminiTone: 'green' | 'amber' | 'red' | 'gray' = !hasApiKey
    ? 'gray'
    : snapshot.gemini.status === 'connected'
      ? 'green'
      : snapshot.gemini.status === 'error'
        ? 'red'
        : 'amber';

  const geminiValue = !hasApiKey
    ? 'No key'
    : snapshot.gemini.status === 'connected'
      ? snapshot.gemini.lastLatencyMs
        ? `Connected · ${snapshot.gemini.lastLatencyMs}ms`
        : 'Connected'
      : snapshot.gemini.status === 'error'
        ? 'Error'
        : 'Untested';

  function handleModeChange(next: OperatingMode) {
    if (next === settings!.mode) return;
    if (next === 'authorized-auto') {
      setAutoConfirmChecked(false);
      setAutoConfirmOpen(true);
    } else {
      void sendCommand({ type: 'MODE_SET', mode: 'assistance' });
    }
  }

  function confirmAutoMode() {
    if (!autoConfirmChecked) return;
    setAutoConfirmOpen(false);
    void sendCommand({
      type: 'MODE_SET',
      mode: 'authorized-auto',
      confirmedPracticeAndTerms: true,
    });
  }

  const progressCurrent = snapshot.currentQuestion?.currentIndex ?? snapshot.session.completed;
  const progressTotal =
    snapshot.currentQuestion?.totalQuestions ??
    Math.max(snapshot.session.detected, snapshot.session.completed, 1);

  return (
    <div className="w-[390px] min-h-[520px] flex flex-col bg-[var(--bg)] text-[var(--text)]">
      {/* Header */}
      <header className="flex items-center justify-between px-4 py-3 border-b border-[var(--border)] bg-[var(--bg-secondary)]">
        <div className="flex items-center gap-2.5 min-w-0">
          <Logo size={28} />
          <div className="min-w-0">
            <h1 className="text-[13.5px] font-semibold leading-tight tracking-tight truncate">
              AutoPilot AI
            </h1>
            <p className="text-[11px] text-[var(--text-2)] leading-tight truncate">
              Intelligent Browser Agent
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <StatusPill status={snapshot.status} />
          <button
            type="button"
            onClick={() => void sendCommand({ type: 'OPEN_OPTIONS' })}
            aria-label="Open full settings"
            className="rounded-lg p-1.5 text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--bg-elevated)] transition-ui"
          >
            <SettingsIcon size={15} />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto p-3.5 space-y-3">
        {activeTab === 'dashboard' ? (
          <div className="space-y-3 animate-fade-in">
            {/* Connection Rows */}
            <Card className="px-3 py-2 divide-y divide-[var(--border)]">
              <div className="flex items-center justify-between py-1.5 text-[12px]">
                <span className="flex items-center gap-2 text-[var(--text-2)]">
                  <StatusDot tone={snapshot.rateedTabDetected ? 'green' : 'gray'} />
                  Rateed AI tab
                </span>
                <span className="font-medium text-[var(--text)] truncate max-w-[165px]">
                  {snapshot.rateedTabDetected
                    ? snapshot.page?.pageKind === 'concept-check'
                      ? 'Concept Check'
                      : snapshot.page?.pageKind === 'dashboard'
                        ? 'Dashboard'
                        : 'Detected'
                    : 'Not open'}
                </span>
              </div>
              <div className="flex items-center justify-between py-1.5 text-[12px]">
                <span className="flex items-center gap-2 text-[var(--text-2)]">
                  <StatusDot tone={geminiTone} />
                  Gemini API
                </span>
                <span className="font-medium text-[var(--text)]">{geminiValue}</span>
              </div>
              <div className="flex items-center justify-between py-1.5 text-[12px]">
                <span className="flex items-center gap-2 text-[var(--text-2)]">
                  <StatusDot tone={hasApiKey ? 'purple' : 'gray'} />
                  Model
                </span>
                <span className="font-mono text-[11.5px] text-[var(--text)]">{modelLabel}</span>
              </div>
              <div className="flex items-center justify-between py-1.5 text-[12px]">
                <span className="flex items-center gap-2 text-[var(--text-2)]">
                  <StatusDot tone={sessionTone} />
                  Session
                </span>
                <span className="font-medium text-[var(--text)]">{snapshot.status}</span>
              </div>
            </Card>

            {/* Operating Mode Segmented Control */}
            <div className="space-y-1.5">
              <SegmentedControl<OperatingMode>
                options={[
                  { value: 'assistance', label: 'Assistance' },
                  { value: 'authorized-auto', label: 'Authorized Auto' },
                ]}
                value={settings.mode}
                onChange={handleModeChange}
              />
              <p className="text-[11px] text-[var(--text-2)] px-0.5">
                {settings.mode === 'assistance'
                  ? 'Recommends answers in the side panel. Nothing is clicked without your approval.'
                  : 'Authorized practice checks only. Falls back to review below threshold or on graded pages.'}
              </p>
            </div>

            {/* Blocker Banner OR Session Stats */}
            {blocker ? (
              <StatusEmptyState
                compact
                variant={blocker.variant}
                causeOverride={blocker.cause}
                actionLabelOverride={blocker.actionLabel}
                onAction={blocker.onAction}
              />
            ) : snapshot.status === 'Error' && snapshot.lastError ? (
              <StatusEmptyState
                compact
                variant={
                  snapshot.lastError.code === 'INVALID_KEY'
                    ? 'invalid_key'
                    : snapshot.lastError.code === 'NO_QUESTION'
                      ? 'no_question'
                      : snapshot.lastError.code === 'TAB_NOT_FOUND'
                        ? 'tab_not_found'
                        : snapshot.lastError.code === 'API_KEY_MISSING'
                          ? 'api_key_missing'
                          : 'network_failure'
                }
                causeOverride={snapshot.lastError.message}
                actionLabelOverride={
                  snapshot.lastError.code === 'INVALID_KEY' ? 'Fix API Key' : 'Retry'
                }
                onAction={() =>
                  void sendCommand({
                    type:
                      snapshot.lastError?.code === 'INVALID_KEY'
                        ? 'OPEN_OPTIONS'
                        : 'AGENT_RETRY',
                  })
                }
              />
            ) : (
              <Card className="p-3 space-y-2.5">
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { label: 'Detected', value: detectedCount },
                    { label: 'Analyzed', value: analyzedCount },
                    { label: 'Completed', value: completedCount },
                  ].map((stat) => (
                    <div
                      key={stat.label}
                      className="rounded-lg bg-[var(--bg)] border border-[var(--border)] px-2.5 py-2 text-center"
                    >
                      <div className="font-mono text-[17px] font-semibold text-[var(--text)] leading-none">
                        {stat.value}
                      </div>
                      <div className="mt-1 text-[10.5px] text-[var(--text-2)]">{stat.label}</div>
                    </div>
                  ))}
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-[var(--text-2)]">
                    <span>
                      {snapshot.currentQuestion
                        ? `Question ${snapshot.currentQuestion.currentIndex} of ${snapshot.currentQuestion.totalQuestions}`
                        : snapshot.page?.pageKind === 'dashboard'
                          ? `${snapshot.page.pendingTopicsCount} pending topic(s)`
                          : 'Ready'}
                    </span>
                    <span className="font-mono">{formatDuration(elapsedMs)}</span>
                  </div>
                  <ProgressBar
                    value={snapshot.session.startedAt ? progressCurrent : 0}
                    max={progressTotal}
                    tone={
                      snapshot.status === 'Completed'
                        ? 'success'
                        : snapshot.status === 'AwaitingReview'
                          ? 'warning'
                          : 'accent'
                    }
                  />
                </div>
              </Card>
            )}

            {/* State-specific Controls */}
            <div className="space-y-2">
              {snapshot.status === 'Idle' ? (
                <>
                  <Button
                    variant="primary"
                    size="lg"
                    fullWidth
                    disabled={Boolean(blocker)}
                    onClick={() => void sendCommand({ type: 'AGENT_START' })}
                  >
                    <Play size={14} />
                    Launch Agent
                  </Button>
                  <Button
                    variant="secondary"
                    size="md"
                    fullWidth
                    disabled={Boolean(blocker)}
                    onClick={() => void sendCommand({ type: 'AGENT_ANALYZE_CURRENT' })}
                  >
                    <Sparkles size={14} />
                    Analyze Current Question
                  </Button>
                </>
              ) : snapshot.status === 'Running' ? (
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="warning"
                    size="md"
                    onClick={() => void sendCommand({ type: 'AGENT_PAUSE' })}
                  >
                    <Pause size={14} />
                    Pause
                  </Button>
                  <Button
                    variant="danger"
                    size="md"
                    onClick={() => void sendCommand({ type: 'AGENT_EMERGENCY_STOP' })}
                  >
                    <Square size={13} />
                    Emergency Stop
                  </Button>
                </div>
              ) : snapshot.status === 'Paused' ? (
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() => void sendCommand({ type: 'AGENT_RESUME' })}
                  >
                    <Play size={14} />
                    Resume
                  </Button>
                  <Button
                    variant="danger"
                    size="md"
                    onClick={() => void sendCommand({ type: 'AGENT_EMERGENCY_STOP' })}
                  >
                    <Square size={13} />
                    Emergency Stop
                  </Button>
                </div>
              ) : snapshot.status === 'AwaitingReview' ? (
                <Button
                  variant="warning"
                  size="lg"
                  fullWidth
                  onClick={() => void sendCommand({ type: 'OPEN_SIDEPANEL' })}
                >
                  <ExternalLink size={14} />
                  Open side panel to review
                </Button>
              ) : snapshot.status === 'Completed' ? (
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() => void sendCommand({ type: 'AGENT_RESET_SESSION' })}
                  >
                    <RotateCcw size={13} />
                    New Session
                  </Button>
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={() => void sendCommand({ type: 'OPEN_SIDEPANEL' })}
                  >
                    Side Panel
                  </Button>
                </div>
              ) : null}

              {snapshot.status !== 'AwaitingReview' && snapshot.status !== 'Completed' ? (
                <Button
                  variant="ghost"
                  size="sm"
                  fullWidth
                  onClick={() => void sendCommand({ type: 'OPEN_SIDEPANEL' })}
                >
                  <ExternalLink size={12} />
                  Open Side Panel Workspace
                </Button>
              ) : null}
            </div>
          </div>
        ) : activeTab === 'activity' ? (
          <div className="animate-fade-in">
            <ActivityTimeline
              logs={logs}
              onClear={() => void sendCommand({ type: 'LOGS_CLEAR' })}
              onRetry={() => void sendCommand({ type: 'AGENT_RETRY' })}
              onOpenSettings={() => void sendCommand({ type: 'OPEN_OPTIONS' })}
            />
          </div>
        ) : (
          <div className="space-y-3 animate-fade-in">
            <Card className="p-3 space-y-3">
              <Toggle
                checked={settings.highlightEnabled}
                onChange={(next) =>
                  void sendCommand({ type: 'SETTINGS_UPDATE', patch: { highlightEnabled: next } })
                }
                label="Highlight recommended option"
                description="Show a thin purple border and AI pick tag on Rateed AI."
              />
              <Toggle
                checked={settings.inPageOverlayEnabled}
                onChange={(next) =>
                  void sendCommand({
                    type: 'SETTINGS_UPDATE',
                    patch: { inPageOverlayEnabled: next },
                  })
                }
                label="Floating panel in fullscreen"
                description="Keep a visible AutoPilot AI control pill on student.rateed.ai (Alt+Shift+A)."
              />
              <Toggle
                checked={settings.autoAdvanceNextModule}
                onChange={(next) =>
                  void sendCommand({
                    type: 'SETTINGS_UPDATE',
                    patch: { autoAdvanceNextModule: next },
                  })
                }
                label="Advance to next module after submit"
                description="Open the next pending Concept Check topic automatically in Authorized Auto Mode."
              />
              <Toggle
                checked={settings.visionFallbackEnabled}
                onChange={(next) =>
                  void sendCommand({
                    type: 'SETTINGS_UPDATE',
                    patch: { visionFallbackEnabled: next },
                  })
                }
                label="Vision screenshot fallback"
                description="Captures the visible tab only if DOM parsing fails. Sent to Gemini API."
              />
            </Card>
            <Button
              variant="secondary"
              size="md"
              fullWidth
              onClick={() => void sendCommand({ type: 'OPEN_OPTIONS' })}
            >
              <SettingsIcon size={14} />
              Open Full Settings
            </Button>
            {!settings.onboardingComplete ? (
              <Button
                variant="ghost"
                size="sm"
                fullWidth
                onClick={() => void sendCommand({ type: 'OPEN_ONBOARDING' })}
              >
                <ShieldCheck size={13} />
                Run Setup Onboarding
              </Button>
            ) : null}
          </div>
        )}
      </main>

      {/* Bottom Tabs */}
      <nav
        aria-label="Popup views"
        className="grid grid-cols-3 border-t border-[var(--border)] bg-[var(--bg-secondary)] px-1.5 py-1"
      >
        {(
          [
            { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
            { id: 'activity', label: 'Activity', icon: Activity },
            { id: 'settings', label: 'Settings', icon: SettingsIcon },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-lg text-[10.5px] font-medium transition-ui ${
                active
                  ? 'text-[var(--accent-2)] bg-[var(--accent-soft)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--bg-elevated)]/50'
              }`}
            >
              <Icon size={14} />
              {tab.label}
            </button>
          );
        })}
      </nav>

      {/* Explicit Confirmation Modal for Authorized Practice Auto Mode */}
      <Modal
        open={autoConfirmOpen}
        title="Enable Authorized Practice Auto Mode?"
        onClose={() => setAutoConfirmOpen(false)}
        footer={
          <>
            <Button size="sm" variant="ghost" onClick={() => setAutoConfirmOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={!autoConfirmChecked}
              onClick={confirmAutoMode}
            >
              Enable Auto Mode
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="leading-relaxed">
            Auto Mode is restricted strictly to <strong className="text-[var(--text)]">ungraded practice content</strong> on{' '}
            <code className="font-mono text-[11px] text-[var(--accent-2)]">student.rateed.ai</code>. It always displays a visible banner and falls back to manual review when confidence is low, parsing fails, or a graded/proctored indicator is detected.
          </p>
          <label className="flex items-start gap-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={autoConfirmChecked}
              onChange={(e) => setAutoConfirmChecked(e.target.checked)}
              className="mt-0.5 accent-[#7C3AED]"
            />
            <span className="text-[12px] text-[var(--text)]">
              I have verified that this content is practice material and automation is permitted by the platform&apos;s rules.
            </span>
          </label>
        </div>
      </Modal>
    </div>
  );
}
