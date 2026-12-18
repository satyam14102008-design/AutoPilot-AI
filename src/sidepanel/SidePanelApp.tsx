import { useEffect, useState } from 'react';
import {
  Check,
  Pause,
  Play,
  ShieldAlert,
  SkipForward,
  Sparkles,
  Square,
} from 'lucide-react';
import { useExtensionState } from '@/lib/client';
import { Logo } from '@/components/Logo';
import {
  Badge,
  Button,
  CollapsibleSection,
  ProgressBar,
  StatusPill,
} from '@/components/ui';
import { StatusEmptyState } from '@/components/StatusEmptyState';
import { ActivityTimeline } from '@/components/ActivityTimeline';

export function SidePanelApp() {
  const { snapshot, settings, logs, ready, sendCommand } = useExtensionState();
  const [selectedOverride, setSelectedOverride] = useState<number | null>(null);
  const [choosingOther, setChoosingOther] = useState(false);

  useEffect(() => {
    setSelectedOverride(null);
    setChoosingOther(false);
  }, [snapshot?.currentQuestion?.id]);

  if (!ready || !snapshot || !settings) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg)] text-[var(--text-2)] text-[12.5px]">
        Loading workspace…
      </div>
    );
  }

  const sections = settings.collapsibleSections;
  const toggleSection = (key: string) => {
    void sendCommand({
      type: 'SETTINGS_UPDATE',
      patch: {
        collapsibleSections: {
          ...sections,
          [key]: !sections[key],
        },
      },
    });
  };

  const q = snapshot.currentQuestion;
  const rec = snapshot.currentRecommendation;
  const needsReview = snapshot.status === 'AwaitingReview';
  const confidencePct = rec ? Math.round(rec.confidence * 100) : 0;
  const thresholdPct = Math.round(settings.reviewConfidenceThreshold * 100);
  const lowConfidence = rec ? rec.confidence < settings.reviewConfidenceThreshold : false;

  const activeUrl = snapshot.activeTabUrl ?? '';
  const normalizedUrl = activeUrl.split('?')[0].split('#')[0];
  const isManuallyGraded = Boolean(
    normalizedUrl && snapshot.manuallyGradedUrls.includes(normalizedUrl)
  );

  const chosenOptionIndex =
    selectedOverride !== null ? selectedOverride : rec?.matchedOptionIndex ?? null;

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--text)]">
      {/* Sticky Workspace Header */}
      <header className="sticky top-0 z-20 bg-[var(--bg-secondary)] border-b border-[var(--border)] px-3.5 py-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Logo size={22} />
            <StatusPill status={snapshot.status} />
            {q ? (
              <span className="font-mono text-[11px] text-[var(--text-2)] truncate">
                Q {q.currentIndex}/{q.totalQuestions}
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {snapshot.status === 'Running' || snapshot.status === 'AwaitingReview' ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void sendCommand({ type: 'AGENT_PAUSE' })}
                title="Pause agent"
              >
                <Pause size={12} />
                Pause
              </Button>
            ) : snapshot.status === 'Paused' ? (
              <Button
                size="sm"
                variant="primary"
                onClick={() => void sendCommand({ type: 'AGENT_RESUME' })}
                title="Resume agent"
              >
                <Play size={12} />
                Resume
              </Button>
            ) : (
              <Button
                size="sm"
                variant="primary"
                disabled={!snapshot.rateedTabDetected || !settings.geminiApiKey.trim()}
                onClick={() => void sendCommand({ type: 'AGENT_ANALYZE_CURRENT' })}
              >
                <Sparkles size={12} />
                Analyze
              </Button>
            )}
            <Button
              size="sm"
              variant="danger"
              disabled={snapshot.status === 'Idle'}
              onClick={() => void sendCommand({ type: 'AGENT_EMERGENCY_STOP' })}
              title="Emergency Stop"
            >
              <Square size={11} />
              Stop
            </Button>
          </div>
        </div>
        <ProgressBar
          value={q ? q.currentIndex : snapshot.session.completed}
          max={q ? q.totalQuestions : Math.max(snapshot.session.detected, 1)}
          tone={
            needsReview
              ? 'warning'
              : snapshot.status === 'Completed'
                ? 'success'
                : snapshot.status === 'Error'
                  ? 'error'
                  : 'accent'
          }
        />
      </header>

      {/* Collapsible Workspace Sections */}
      <main className="flex-1 p-3 space-y-3 overflow-y-auto">
        {!settings.geminiApiKey.trim() ? (
          <StatusEmptyState
            compact
            variant="api_key_missing"
            onAction={() => void sendCommand({ type: 'OPEN_OPTIONS' })}
          />
        ) : !snapshot.rateedTabDetected ? (
          <StatusEmptyState
            compact
            variant="tab_not_found"
            onAction={() => void sendCommand({ type: 'OPEN_RATEED' })}
          />
        ) : snapshot.status === 'Error' && snapshot.lastError ? (
          <StatusEmptyState
            compact
            variant={
              snapshot.lastError.code === 'INVALID_KEY'
                ? 'invalid_key'
                : snapshot.lastError.code === 'NO_QUESTION'
                  ? 'no_question'
                  : 'network_failure'
            }
            causeOverride={snapshot.lastError.message}
            onAction={() =>
              void sendCommand({
                type:
                  snapshot.lastError?.code === 'INVALID_KEY'
                    ? 'OPEN_OPTIONS'
                    : 'AGENT_RETRY',
              })
            }
          />
        ) : null}

        {/* 1. Site Info */}
        <CollapsibleSection
          title="Site Info"
          open={sections.siteInfo ?? true}
          onToggle={() => toggleSection('siteInfo')}
          rightSlot={
            snapshot.page?.safeguard.isGradedOrProctored || isManuallyGraded ? (
              <Badge tone="warning">
                <ShieldAlert size={11} />
                Locked
              </Badge>
            ) : snapshot.rateedTabDetected ? (
              <Badge tone="success">Connected</Badge>
            ) : null
          }
        >
          <div className="space-y-2 text-[12px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-2)]">Page</span>
              <span className="font-medium text-[var(--text)] capitalize">
                {snapshot.page?.pageKind ?? 'Unknown'}
              </span>
            </div>
            {snapshot.page?.chapterTitle ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-2)]">Chapter</span>
                <span className="text-[var(--text)] truncate max-w-[190px]">
                  {snapshot.page.chapterTitle}
                </span>
              </div>
            ) : null}
            {snapshot.page?.pageKind === 'dashboard' ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[var(--text-2)]">Topics</span>
                <span className="font-mono text-[11.5px] text-[var(--text)]">
                  {snapshot.page.completedTopicsCount} done · {snapshot.page.pendingTopicsCount} pending
                </span>
              </div>
            ) : null}
            {activeUrl ? (
              <div className="font-mono text-[10.5px] text-[var(--text-3)] break-all rounded-md bg-[var(--bg)] border border-[var(--border)] px-2 py-1">
                {activeUrl}
              </div>
            ) : null}
            {normalizedUrl ? (
              <Button
                size="sm"
                variant={isManuallyGraded ? 'warning' : 'ghost'}
                fullWidth
                onClick={() =>
                  void sendCommand({
                    type: 'SECTION_MARK_GRADED',
                    url: normalizedUrl,
                    marked: !isManuallyGraded,
                  })
                }
              >
                <ShieldAlert size={12} />
                {isManuallyGraded
                  ? 'Unmark section as graded'
                  : 'Mark this section as graded'}
              </Button>
            ) : null}
          </div>
        </CollapsibleSection>

        {/* 2. Current Question */}
        <CollapsibleSection
          title="Current Question"
          open={sections.question ?? true}
          onToggle={() => toggleSection('question')}
          rightSlot={
            q ? (
              <Badge tone="neutral">
                {q.source === 'vision' ? 'Vision' : 'DOM'} · {q.options.length} opts
              </Badge>
            ) : null
          }
        >
          {q ? (
            <div className="space-y-2.5">
              <div className="rounded-lg bg-[var(--bg)] border border-[var(--border)] p-2.5 text-[12.5px] text-[var(--text)] leading-relaxed">
                {q.text}
              </div>
              <div className="space-y-1.5">
                {q.options.map((opt) => {
                  const isAiPick = rec?.matchedOptionIndex === opt.index;
                  const isSelected = chosenOptionIndex === opt.index;
                  return (
                    <button
                      key={opt.index}
                      type="button"
                      onClick={() => setSelectedOverride(opt.index)}
                      className={`w-full flex items-start gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-ui ${
                        isAiPick
                          ? 'border-[var(--border)] border-l-[3px] border-l-[var(--accent)] bg-[var(--accent-soft)]/50'
                          : isSelected
                            ? 'border-[var(--accent-2)] bg-[var(--bg-elevated)]'
                            : 'border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--bg-elevated)]/60'
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[10.5px] font-semibold ${
                          isSelected
                            ? 'bg-[var(--accent)] text-white'
                            : 'bg-[var(--bg-elevated)] text-[var(--text-2)]'
                        }`}
                      >
                        {opt.label}
                      </span>
                      <span className="flex-1 text-[12px] text-[var(--text)] leading-snug">
                        {opt.text}
                      </span>
                      {isAiPick ? <Badge tone="accent">AI pick</Badge> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="py-3 text-center text-[12px] text-[var(--text-2)]">
              No active Concept Check question detected yet.
            </div>
          )}
        </CollapsibleSection>

        {/* 3. AI Recommendation */}
        <CollapsibleSection
          title="AI Recommendation"
          open={sections.recommendation ?? true}
          onToggle={() => toggleSection('recommendation')}
          accentBorder={needsReview ? 'warning' : rec ? 'accent' : undefined}
          rightSlot={
            rec ? (
              <span className="font-mono text-[10.5px] text-[var(--text-3)]">
                {rec.latencyMs}ms
              </span>
            ) : null
          }
        >
          {rec ? (
            <div className="space-y-3">
              {needsReview && snapshot.review ? (
                <div className="rounded-lg bg-[var(--warning-soft)] border border-[var(--warning)]/30 px-2.5 py-2 text-[11.5px] text-[var(--warning)]">
                  {snapshot.review.detail}
                </div>
              ) : null}

              <div className="flex items-center justify-between gap-2">
                <div className="text-[12.5px] font-semibold text-[var(--text)]">
                  Pick:{' '}
                  <span className="font-mono text-[var(--accent-2)]">
                    {rec.matchedOptionLabel ?? rec.answer}
                  </span>
                  {selectedOverride !== null && selectedOverride !== rec.matchedOptionIndex ? (
                    <span className="ml-2 text-[11px] font-normal text-[var(--warning)]">
                      (override: {q?.options[selectedOverride]?.label})
                    </span>
                  ) : null}
                </div>
                <span
                  className={`font-mono text-[11.5px] font-semibold ${
                    lowConfidence ? 'text-[var(--warning)]' : 'text-[var(--success)]'
                  }`}
                >
                  {confidencePct}%
                </span>
              </div>

              <div className="space-y-1">
                <ProgressBar
                  value={confidencePct}
                  max={100}
                  tone={lowConfidence ? 'warning' : 'accent'}
                />
                <div className="flex justify-between text-[10.5px] text-[var(--text-3)]">
                  <span>Confidence</span>
                  <span>Review threshold: {thresholdPct}%</span>
                </div>
              </div>

              <p className="text-[12px] text-[var(--text-2)] leading-relaxed rounded-lg bg-[var(--bg)] border border-[var(--border)] p-2.5">
                {rec.explanation}
              </p>

              {choosingOther && q ? (
                <div className="space-y-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5 animate-fade-in">
                  <div className="text-[11px] font-medium text-[var(--text-2)]">
                    Choose an option to click:
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {q.options.map((opt) => (
                      <Button
                        key={opt.index}
                        size="sm"
                        variant={chosenOptionIndex === opt.index ? 'primary' : 'secondary'}
                        onClick={() => {
                          setChoosingOther(false);
                          void sendCommand({
                            type: 'REVIEW_CHOOSE_OTHER',
                            optionIndex: opt.index,
                          });
                        }}
                      >
                        Option {opt.label}
                      </Button>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                <Button
                  size="sm"
                  variant={needsReview ? 'primary' : 'secondary'}
                  disabled={chosenOptionIndex === null}
                  onClick={() =>
                    void sendCommand({
                      type: 'REVIEW_APPROVE',
                      optionIndex: chosenOptionIndex ?? undefined,
                    })
                  }
                >
                  <Check size={13} />
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={!q || q.options.length === 0}
                  onClick={() => setChoosingOther((v) => !v)}
                >
                  Choose other
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void sendCommand({ type: 'REVIEW_SKIP' })}
                >
                  <SkipForward size={13} />
                  Skip
                </Button>
              </div>
            </div>
          ) : (
            <div className="py-3 text-center text-[12px] text-[var(--text-2)]">
              Run <strong className="text-[var(--text)]">Analyze</strong> to get a real Gemini recommendation.
            </div>
          )}
        </CollapsibleSection>

        {/* 4. Recent Activity (latest 5) */}
        <CollapsibleSection
          title="Recent Activity"
          open={sections.recentActivity ?? true}
          onToggle={() => toggleSection('recentActivity')}
          rightSlot={<span className="font-mono text-[10.5px] text-[var(--text-3)]">{logs.length}</span>}
        >
          <ActivityTimeline logs={logs} limit={5} compact />
        </CollapsibleSection>
      </main>
    </div>
  );
}
