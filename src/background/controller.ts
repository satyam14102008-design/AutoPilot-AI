import {
  RATEED_ORIGIN,
  type AgentSnapshot,
  type ContentCommand,
  type ErrorCode,
  type ExtractedQuestion,
  type GeminiErrorKind,
  type PageInspection,
  type SessionError,
  type Settings,
} from '@/lib/protocol';
import {
  appendHistory,
  getSettings,
  getSnapshot,
  saveSnapshot,
  updateSettings,
} from '@/lib/storage';
import { recordLog } from '@/lib/logger';
import {
  GeminiError,
  analyzeQuestionWithGemini,
  testGeminiConnection,
} from '@/lib/gemini';
import { captureRateedTabScreenshot } from '@/lib/vision';
import {
  evaluateReviewRequirement,
  isModeSwitchToAutoAllowed,
  transitionSnapshot,
  type MachineEvent,
} from './stateMachine';

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true }
    );
  });
}

function mapGeminiErrorCode(kind: GeminiErrorKind): ErrorCode {
  switch (kind) {
    case 'invalid_key':
      return 'INVALID_KEY';
    case 'quota_exceeded':
      return 'QUOTA_EXCEEDED';
    case 'network':
      return 'NETWORK_FAILURE';
    case 'safety_block':
      return 'SAFETY_BLOCK';
    case 'malformed_json':
      return 'MALFORMED_RESPONSE';
    case 'timeout':
      return 'TIMEOUT';
    default:
      return 'UNKNOWN';
  }
}

function makeError(
  code: ErrorCode,
  title: string,
  message: string,
  recoverable = true,
  kind?: GeminiErrorKind
): SessionError {
  return { code, title, message, kind, recoverable, timestamp: Date.now() };
}

export class AgentController {
  private snapshot: AgentSnapshot | null = null;
  private abortController: AbortController | null = null;
  private preferredTabId: number | null = null;
  private runLoopActive = false;

  setPreferredTabId(tabId: number): void {
    this.preferredTabId = tabId;
  }
  private activeRunToken = 0;
  private singleShotMode = false;
  private processedQuestionIds = new Set<string>();
  private visitedTopicTitles = new Set<string>();
  private lastOpenedTopicTitle: string | null = null;
  private consecutiveReviewCloses = 0;
  private unlockWaitAttempts = 0;

  async ensureHydrated(): Promise<AgentSnapshot> {
    if (!this.snapshot) {
      this.snapshot = await getSnapshot();
      const settings = await getSettings();
      if (!settings.geminiApiKey.trim()) {
        this.snapshot = transitionSnapshot(this.snapshot, {
          type: 'GEMINI_STATUS',
          gemini: {
            status: 'unconfigured',
            lastCheckedAt: null,
            lastLatencyMs: null,
            lastError: null,
            lastErrorKind: null,
          },
        });
      }
      this.snapshot = transitionSnapshot(this.snapshot, {
        type: 'MODE_CHANGED',
        mode: settings.mode,
      });
      // If the MV3 service worker restarted while status was left as Running,
      // recover cleanly to Paused instead of showing a frozen Running pill.
      if (this.snapshot.status === 'Running' && !this.runLoopActive) {
        this.snapshot = transitionSnapshot(this.snapshot, {
          type: 'PAUSE',
          now: Date.now(),
        });
      }
      await this.persistAndBroadcast();
    }
    return this.snapshot;
  }

  private async dispatch(event: MachineEvent): Promise<AgentSnapshot> {
    const current = await this.ensureHydrated();
    this.snapshot = transitionSnapshot(current, event);
    await this.persistAndBroadcast();
    return this.snapshot;
  }

  private async persistAndBroadcast(): Promise<void> {
    if (!this.snapshot) return;
    await saveSnapshot(this.snapshot);
    try {
      await chrome.runtime.sendMessage({
        type: 'STATE_UPDATED',
        snapshot: this.snapshot,
      });
    } catch {
      // No UI listener open; storage change will keep future views synced.
    }
  }

  private async findRateedTab(): Promise<chrome.tabs.Tab | null> {
    try {
      // Prefer the exact tab the user clicked inside (even in multi-window / fullscreen setups)
      if (this.preferredTabId !== null) {
        try {
          const tab = await chrome.tabs.get(this.preferredTabId);
          if (tab?.id && tab.url?.startsWith(RATEED_ORIGIN)) {
            return tab;
          }
        } catch {
          this.preferredTabId = null;
        }
      }

      const activeTabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const active = activeTabs[0];
      if (active?.id && active.url?.startsWith(RATEED_ORIGIN)) {
        return active;
      }

      const matching = await chrome.tabs.query({ url: `${RATEED_ORIGIN}/*` });
      return matching[0] ?? null;
    } catch {
      return null;
    }
  }

  private async sendToTab<T = unknown>(
    tabId: number,
    command: ContentCommand,
    timeoutMs = 8000
  ): Promise<{ ok: boolean; data?: T; error?: string }> {
    const withTimeout = <R,>(promise: Promise<R>): Promise<R> =>
      new Promise<R>((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`Tab message timed out (${command.type})`)),
          timeoutMs
        );
        promise.then(
          (val) => {
            clearTimeout(timer);
            resolve(val);
          },
          (err) => {
            clearTimeout(timer);
            reject(err);
          }
        );
      });

    try {
      const res = (await withTimeout(chrome.tabs.sendMessage(tabId, command))) as
        | { ok: boolean; data?: T; error?: string }
        | undefined;
      if (!res) return { ok: false, error: 'Content script returned no response.' };
      return res;
    } catch {
      // Attempt one programmatic injection if the tab was open before extension reload.
      try {
        await chrome.scripting.executeScript({
          target: { tabId },
          files: ['content.js'],
        });
        const retry = (await withTimeout(chrome.tabs.sendMessage(tabId, command))) as
          | { ok: boolean; data?: T; error?: string }
          | undefined;
        if (!retry) return { ok: false, error: 'Content script still unresponsive.' };
        return retry;
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Could not communicate with the Rateed AI tab.',
        };
      }
    }
  }

  private isManuallyGraded(url: string | null | undefined): boolean {
    if (!url || !this.snapshot) return false;
    const normalized = url.split('?')[0].split('#')[0];
    return this.snapshot.manuallyGradedUrls.includes(normalized);
  }

  async refreshTab(): Promise<AgentSnapshot> {
    await this.ensureHydrated();
    const settings = await getSettings();
    const tab = await this.findRateedTab();

    if (!tab?.id || !tab.url) {
      return this.dispatch({
        type: 'TAB_UPDATED',
        tabId: null,
        url: null,
        detected: false,
        page: null,
      });
    }

    const inspectRes = await this.sendToTab<PageInspection>(tab.id, {
      type: 'PAGE_INSPECT',
      gradedIndicators: settings.gradedIndicators,
      manuallyMarkedGraded: this.isManuallyGraded(tab.url),
    });

    const page = inspectRes.ok ? inspectRes.data ?? null : null;
    const prevDetected = this.snapshot?.rateedTabDetected ?? false;
    const next = await this.dispatch({
      type: 'TAB_UPDATED',
      tabId: tab.id,
      url: tab.url,
      detected: true,
      page,
    });

    if (!prevDetected) {
      await recordLog('info', 'tab_detected', `Connected to ${tab.url}`, {
        details: {
          pageKind: page?.pageKind ?? 'unknown',
          pendingTopics: page?.pendingTopicsCount ?? 0,
        },
      });
    }
    return next;
  }

  async syncBanner(
    tabId: number | null,
    active: boolean,
    statusText: string,
    reason?: string
  ): Promise<void> {
    if (!tabId) return;
    await this.sendToTab(tabId, {
      type: 'AUTO_BANNER_SET',
      active,
      statusText,
      reason,
    });
  }

  async startAgent(singleShot = false): Promise<AgentSnapshot> {
    await this.ensureHydrated();
    const settings = await getSettings();

    if (!settings.geminiApiKey.trim()) {
      const error = makeError(
        'API_KEY_MISSING',
        'Gemini API key missing',
        'Add your Google Gemini API key in Settings before running AutoPilot AI.',
        true
      );
      await recordLog('error', 'error', error.message, { errorText: error.message });
      return this.dispatch({ type: 'FAIL', error, now: Date.now() });
    }

    const refreshed = await this.refreshTab();
    if (!refreshed.rateedTabDetected || !refreshed.activeTabId) {
      const error = makeError(
        'TAB_NOT_FOUND',
        'Rateed AI tab not found',
        'Open https://student.rateed.ai/dashboard in Chrome and try again.',
        true
      );
      await recordLog('error', 'error', error.message, { errorText: error.message });
      return this.dispatch({ type: 'FAIL', error, now: Date.now() });
    }

    this.singleShotMode = singleShot;
    if (!singleShot) {
      this.processedQuestionIds.clear();
      this.visitedTopicTitles.clear();
      this.lastOpenedTopicTitle = null;
      this.consecutiveReviewCloses = 0;
      this.unlockWaitAttempts = 0;
    }

    this.abortController?.abort();
    this.abortController = new AbortController();
    const token = ++this.activeRunToken;

    await this.dispatch({ type: 'START', now: Date.now() });
    await recordLog(
      'info',
      'agent_initialized',
      singleShot
        ? 'Analyzing current question on Rateed AI'
        : `Session started in ${settings.mode === 'authorized-auto' ? 'Authorized Practice Auto' : 'Assistance'} Mode`,
      {
        model: settings.geminiModel,
        details: { mode: settings.mode, singleShot },
      }
    );

    if (settings.mode === 'authorized-auto' && !singleShot) {
      await this.syncBanner(
        refreshed.activeTabId,
        true,
        'Authorized Practice Auto Mode active'
      );
    }

    void this.runLoop(token);
    return this.snapshot!;
  }

  private async runLoop(token: number): Promise<void> {
    if (this.runLoopActive && token !== this.activeRunToken) return;
    this.runLoopActive = true;

    const isStale = () => token !== this.activeRunToken || this.snapshot?.status !== 'Running';

    try {
      while (!isStale()) {
        const signal = this.abortController?.signal;
        if (signal?.aborted || isStale()) break;

        const settings = await getSettings();
        const tab = await this.findRateedTab();
        if (!tab?.id || !tab.url) {
          const error = makeError(
            'TAB_NOT_FOUND',
            'Rateed AI tab closed',
            'The Rateed AI tab is no longer open.',
            true
          );
          await recordLog('error', 'error', error.message, { errorText: error.message });
          await this.dispatch({ type: 'FAIL', error, now: Date.now() });
          break;
        }

        const manuallyMarked = this.isManuallyGraded(tab.url);
        const inspectRes = await this.sendToTab<PageInspection>(tab.id, {
          type: 'PAGE_INSPECT',
          gradedIndicators: settings.gradedIndicators,
          manuallyMarkedGraded: manuallyMarked,
        });

        if (!inspectRes.ok || !inspectRes.data) {
          const error = makeError(
            'UNSUPPORTED_PAGE',
            'Could not read page',
            inspectRes.error ?? 'Content script could not inspect this page.',
            true
          );
          await recordLog('error', 'error', error.message, { errorText: error.message });
          await this.dispatch({ type: 'FAIL', error, now: Date.now() });
          break;
        }

        const page = inspectRes.data;
        await this.dispatch({
          type: 'TAB_UPDATED',
          tabId: tab.id,
          url: tab.url,
          detected: true,
          page,
        });

        // Handle Concept Check completion summary modal cleanly (never send score text to Gemini)
        if (page.hasCompletionScreen) {
          if (settings.mode === 'authorized-auto' && settings.autoAdvanceNextModule && !this.singleShotMode) {
            if (page.safeguard.isGradedOrProctored || page.safeguard.manuallyMarkedGraded) {
              await this.dispatch({
                type: 'REVIEW_REQUIRED',
                review: {
                  reason: page.safeguard.manuallyMarkedGraded
                    ? 'manually_marked_graded'
                    : 'graded_detected',
                  detail: 'Auto advance paused because this section appears graded or manually locked.',
                },
              });
              await this.syncBanner(tab.id, false, '');
              break;
            }

            const dismissRes = await this.sendToTab<{ dismissed: boolean; label?: string }>(
              tab.id,
              { type: 'ACTION_DISMISS_COMPLETION' }
            );
            if (this.lastOpenedTopicTitle) {
              this.visitedTopicTitles.add(this.lastOpenedTopicTitle);
              this.lastOpenedTopicTitle = null;
            }
            await recordLog(
              'success',
              'concept_check_completed',
              `Dismissed Concept Check summary${dismissRes.data?.label ? ` ("${dismissRes.data.label}")` : ''} — advancing to next topic.`
            );
            this.processedQuestionIds.clear();
            await delay(Math.max(900, settings.actionDelayMs), signal);
            continue;
          }

          await this.finalizeSession('Completed', 'Concept Check completed.');
          break;
        }

        // Handle already-completed "REVIEW X OF Y" modal (close it and skip that topic!)
        if (page.hasReviewScreen) {
          this.consecutiveReviewCloses += 1;
          if (this.lastOpenedTopicTitle) {
            this.visitedTopicTitles.add(this.lastOpenedTopicTitle);
            this.lastOpenedTopicTitle = null;
          }
          if (settings.mode === 'authorized-auto' && !this.singleShotMode) {
            const closeRes = await this.sendToTab<{ closed: boolean; label?: string }>(
              tab.id,
              { type: 'ACTION_CLOSE_REVIEW' }
            );
            await recordLog(
              'info',
              'skipped_completed_review',
              `Closed completed Review modal${closeRes.data?.label ? ` ("${closeRes.data.label}")` : ''} — moving to next pending topic.`
            );
            await delay(Math.max(600, Math.round(settings.actionDelayMs * 0.7)), signal);
            continue;
          }
          await this.finalizeSession('Completed', 'Topic is already completed (Review mode).');
          break;
        }

        // If on dashboard without an open Concept Check:
        if (!page.hasOpenConceptCheck) {
          if (this.singleShotMode) {
            const error = makeError(
              'NO_QUESTION',
              'No question detected',
              'Open a Concept Check on Rateed AI to analyze a question.',
              true
            );
            await recordLog('warning', 'no_question', error.message);
            await this.dispatch({ type: 'FAIL', error, now: Date.now() });
            break;
          }

          if (page.pageKind === 'dashboard' && settings.mode === 'authorized-auto' && settings.autoAdvanceNextModule) {
            if (page.safeguard.isGradedOrProctored || page.safeguard.manuallyMarkedGraded) {
              await this.dispatch({
                type: 'REVIEW_REQUIRED',
                review: {
                  reason: page.safeguard.manuallyMarkedGraded
                    ? 'manually_marked_graded'
                    : 'graded_detected',
                  detail: 'Automatic navigation halted because this section appears graded or manually locked.',
                },
              });
              await this.syncBanner(tab.id, false, '');
              await recordLog('warning', 'awaiting_approval', 'Auto navigation halted by graded/proctored safeguard');
              break;
            }

            const forceNextContainer = this.consecutiveReviewCloses >= 2;
            const openRes = await this.sendToTab<{
              opened: boolean;
              topicTitle?: string;
              expandedModule?: boolean;
              switchedChapter?: boolean;
              waitingForUnlock?: boolean;
            }>(tab.id, {
              type: 'ACTION_OPEN_NEXT_TOPIC',
              skipTopicTitles: [...this.visitedTopicTitles],
              forceNextContainer,
            });

            if (openRes.ok && openRes.data?.opened) {
              this.unlockWaitAttempts = 0;
              if (openRes.data.expandedModule || openRes.data.switchedChapter) {
                this.consecutiveReviewCloses = 0;
                this.lastOpenedTopicTitle = null;
              } else if (openRes.data.topicTitle) {
                this.lastOpenedTopicTitle = openRes.data.topicTitle;
              }
              await this.dispatch({ type: 'MODULE_ADVANCED' });
              await recordLog(
                'success',
                'authorized_action_verified',
                openRes.data.expandedModule
                  ? `Expanded next module${openRes.data.topicTitle ? `: ${openRes.data.topicTitle}` : ''}`
                  : openRes.data.switchedChapter
                    ? `Switched to next chapter${openRes.data.topicTitle ? `: ${openRes.data.topicTitle}` : ''}`
                    : `Opened next pending topic${openRes.data.topicTitle ? `: ${openRes.data.topicTitle}` : ''}`
              );
              await delay(Math.max(800, settings.actionDelayMs), signal);
              continue;
            }

            if (openRes.ok && openRes.data?.waitingForUnlock && this.unlockWaitAttempts < 4) {
              this.unlockWaitAttempts += 1;
              await recordLog(
                'info',
                'waiting_for_unlock',
                `Waiting for next topic to unlock in current chapter (attempt ${this.unlockWaitAttempts}/4)…`
              );
              // Clear visited list on retry 3 in case a topic was momentarily stale
              if (this.unlockWaitAttempts === 3) {
                this.visitedTopicTitles.clear();
              }
              await delay(900, signal);
              continue;
            }

            this.unlockWaitAttempts = 0;
            await this.finalizeSession('Completed', 'All unlocked Concept Checks appear complete.');
            break;
          }

          // In Assistance Mode on dashboard, explain cleanly that user should open a Concept Check
          const error = makeError(
            'NO_QUESTION',
            'No Concept Check open',
            'Click a Topic / Concept Check on Rateed AI, then analyze again.',
            true
          );
          await recordLog('warning', 'no_question', error.message);
          await this.dispatch({ type: 'FAIL', error, now: Date.now() });
          break;
        }

        // Extract question from Concept Check modal (retry briefly during React question transitions)
        let question: ExtractedQuestion | null = null;
        for (let attempt = 0; attempt < 3; attempt += 1) {
          const extractRes = await this.sendToTab<ExtractedQuestion | null>(tab.id, {
            type: 'QUESTION_EXTRACT',
            gradedIndicators: settings.gradedIndicators,
            manuallyMarkedGraded: manuallyMarked,
          });
          question = extractRes.ok ? extractRes.data ?? null : null;
          if (question && question.text.trim() && question.options.length > 0) {
            break;
          }
          await delay(350, signal);
          if (signal?.aborted) break;
        }
        let visionDataUrl: string | null = null;

        if ((!question || !question.text.trim() || question.options.length === 0) && settings.visionFallbackEnabled) {
          visionDataUrl = await captureRateedTabScreenshot(tab.windowId, tab.url);
          if (visionDataUrl) {
            await recordLog(
              'info',
              'vision_fallback',
              'Captured visible tab screenshot because DOM question parsing was incomplete'
            );
          }
        }

        if (!question && !visionDataUrl) {
          await this.dispatch({
            type: 'REVIEW_REQUIRED',
            review: {
              reason: 'unparseable_question',
              detail: 'Concept Check is open, but the question container could not be parsed cleanly.',
            },
          });
          await this.syncBanner(tab.id, false, '');
          await recordLog('warning', 'awaiting_approval', 'Manual review required: unparseable question');
          break;
        }

        const effectiveQuestion: ExtractedQuestion =
          question ?? {
            id: `vision-${Date.now()}`,
            text: '(Extracted via optional Vision screenshot fallback)',
            options: [],
            currentIndex: 1,
            totalQuestions: 1,
            hasNextButton: false,
            isSubmitStep: false,
            nextButtonLabel: null,
            chapterTitle: page.chapterTitle,
            topicTitle: page.topicTitle,
            source: 'vision',
            extractedAt: Date.now(),
          };

        const isNew = !this.processedQuestionIds.has(effectiveQuestion.id);
        this.processedQuestionIds.add(effectiveQuestion.id);
        this.consecutiveReviewCloses = 0;

        await this.dispatch({
          type: 'QUESTION_DETECTED',
          question: effectiveQuestion,
          isNewQuestion: isNew,
        });

        if (isNew) {
          await recordLog(
            'info',
            'question_extracted',
            `Question ${effectiveQuestion.currentIndex}/${effectiveQuestion.totalQuestions}: ${effectiveQuestion.text.slice(0, 90)}${effectiveQuestion.text.length > 90 ? '…' : ''}`,
            {
              details: {
                source: effectiveQuestion.source,
                optionsCount: effectiveQuestion.options.length,
                isSubmitStep: effectiveQuestion.isSubmitStep,
              },
            }
          );
        }

        // If safeguard triggered, send to manual review without even risking auto click
        if (page.safeguard.isGradedOrProctored || page.safeguard.manuallyMarkedGraded) {
          await this.syncBanner(tab.id, false, '');
        }

        // Query Gemini API
        let recommendation;
        try {
          recommendation = await analyzeQuestionWithGemini({
            apiKey: settings.geminiApiKey,
            model: settings.geminiModel,
            question: effectiveQuestion,
            timeoutMs: settings.requestTimeoutMs,
            retryLimit: settings.retryLimit,
            visionDataUrl,
            signal,
          });
        } catch (err) {
          if (signal?.aborted) break;
          const geminiErr =
            err instanceof GeminiError
              ? err
              : new GeminiError(
                  'unknown',
                  err instanceof Error ? err.message : 'Unexpected Gemini error.'
                );
          await this.dispatch({
            type: 'GEMINI_STATUS',
            gemini: {
              status: 'error',
              lastCheckedAt: Date.now(),
              lastLatencyMs: null,
              lastError: geminiErr.message,
              lastErrorKind: geminiErr.kind,
            },
          });
          await recordLog('error', 'error', `Gemini error: ${geminiErr.message}`, {
            model: settings.geminiModel,
            errorText: geminiErr.message,
            details: { kind: geminiErr.kind },
          });
          await this.dispatch({
            type: 'FAIL',
            error: makeError(
              mapGeminiErrorCode(geminiErr.kind),
              geminiErr.kind === 'invalid_key'
                ? 'Invalid Gemini API key'
                : geminiErr.kind === 'quota_exceeded'
                  ? 'Gemini quota exceeded'
                  : geminiErr.kind === 'timeout'
                    ? 'Request timed out'
                    : geminiErr.kind === 'safety_block'
                      ? 'Blocked by safety filter'
                      : geminiErr.kind === 'malformed_json'
                        ? 'Malformed AI response'
                        : 'Network failure',
              geminiErr.message,
              true,
              geminiErr.kind
            ),
            now: Date.now(),
          });
          await this.syncBanner(tab.id, false, '');
          break;
        }

        if (signal?.aborted || this.snapshot?.status !== 'Running') break;

        await this.dispatch({
          type: 'GEMINI_STATUS',
          gemini: {
            status: 'connected',
            lastCheckedAt: Date.now(),
            lastLatencyMs: recommendation.latencyMs,
            lastError: null,
            lastErrorKind: null,
          },
        });

        await recordLog(
          'success',
          'ai_response_received',
          `Recommended ${recommendation.matchedOptionLabel ?? recommendation.answer} (${Math.round(recommendation.confidence * 100)}% confidence)`,
          {
            model: recommendation.model,
            latencyMs: recommendation.latencyMs,
            tokens: recommendation.tokensUsed,
            details: {
              answer: recommendation.answer,
              confidence: recommendation.confidence,
              usedVision: recommendation.usedVision,
            },
          }
        );

        // Highlight option on Rateed AI if enabled
        if (settings.highlightEnabled && recommendation.matchedOptionIndex !== null) {
          await this.sendToTab(tab.id, {
            type: 'OPTION_HIGHLIGHT',
            optionIndex: recommendation.matchedOptionIndex,
            enabled: true,
          });
        }

        const review = evaluateReviewRequirement({
          mode: this.singleShotMode ? 'assistance' : settings.mode,
          question: effectiveQuestion,
          recommendation,
          safeguard: page.safeguard,
          confidenceThreshold: settings.reviewConfidenceThreshold,
        });

        await this.dispatch({
          type: 'RECOMMENDATION_READY',
          recommendation,
          review,
        });

        if (review) {
          await this.syncBanner(tab.id, false, '');
          await recordLog('warning', 'awaiting_approval', review.detail, {
            details: { reason: review.reason },
          });
          break;
        }

        // Authorized Practice Auto Mode execution (verified above)
        await this.executeSelectionAndAdvance(
          tab.id,
          effectiveQuestion,
          recommendation.matchedOptionIndex!,
          settings,
          signal
        );

        if (isStale()) break;
        await delay(Math.max(400, Math.round(settings.actionDelayMs * 0.75)), signal);
      }
    } finally {
      if (token === this.activeRunToken) {
        this.runLoopActive = false;
      }
    }
  }

  private isAbortedOrStopped(signal?: AbortSignal): boolean {
    return Boolean(
      signal?.aborted ||
        this.snapshot?.status === 'Paused' ||
        this.snapshot?.status === 'Idle'
    );
  }

  private async clickNextWithRetry(
    tabId: number,
    signal?: AbortSignal
  ): Promise<{ ok: boolean; clicked: boolean; label?: string; wasSubmit?: boolean; error?: string }> {
    let lastError: string | undefined;
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      if (signal?.aborted || this.snapshot?.status === 'Paused' || this.snapshot?.status === 'Idle') {
        return { ok: false, clicked: false, error: 'Stopped by user.' };
      }
      const nextRes = await this.sendToTab<{
        clicked: boolean;
        label?: string;
        wasSubmit?: boolean;
      }>(tabId, { type: 'ACTION_CLICK_NEXT_OR_SUBMIT' });

      if (nextRes.ok && nextRes.data?.clicked) {
        return {
          ok: true,
          clicked: true,
          label: nextRes.data.label,
          wasSubmit: nextRes.data.wasSubmit,
        };
      }
      lastError = nextRes.error ?? 'Next/Submit button not clickable yet.';
      await delay(350, signal);
    }
    return { ok: false, clicked: false, error: lastError };
  }

  private async waitForQuestionTransition(
    tabId: number,
    previousQuestionId: string,
    settings: Settings,
    signal?: AbortSignal
  ): Promise<boolean> {
    const manuallyMarked = this.isManuallyGraded(this.snapshot?.activeTabUrl);
    for (let attempt = 0; attempt < 8; attempt += 1) {
      if (signal?.aborted || this.snapshot?.status !== 'Running') return true;
      await delay(350, signal);
      const inspectRes = await this.sendToTab<PageInspection>(tabId, {
        type: 'PAGE_INSPECT',
        gradedIndicators: settings.gradedIndicators,
        manuallyMarkedGraded: manuallyMarked,
      });
      if (!inspectRes.ok || !inspectRes.data) continue;
      if (
        !inspectRes.data.hasOpenConceptCheck ||
        inspectRes.data.hasCompletionScreen ||
        inspectRes.data.hasReviewScreen
      ) {
        return true;
      }
      const extractRes = await this.sendToTab<ExtractedQuestion | null>(tabId, {
        type: 'QUESTION_EXTRACT',
        gradedIndicators: settings.gradedIndicators,
        manuallyMarkedGraded: manuallyMarked,
      });
      if (extractRes.ok && extractRes.data && extractRes.data.id !== previousQuestionId) {
        return true;
      }
    }
    return false;
  }

  private async executeSelectionAndAdvance(
    tabId: number,
    question: ExtractedQuestion,
    optionIndex: number,
    settings: Settings,
    signal?: AbortSignal
  ): Promise<void> {
    const selectRes = await this.sendToTab(tabId, {
      type: 'ACTION_SELECT_OPTION',
      optionIndex,
    });
    if (!selectRes.ok) {
      await recordLog('error', 'error', selectRes.error ?? 'Failed to select option.', {
        errorText: selectRes.error,
      });
      await this.dispatch({
        type: 'FAIL',
        error: makeError(
          'UNSUPPORTED_PAGE',
          'Could not select option',
          selectRes.error ?? 'The option button could not be clicked.',
          true
        ),
        now: Date.now(),
      });
      return;
    }

    await recordLog(
      'success',
      'authorized_action_verified',
      `Selected option ${question.options[optionIndex]?.label ?? optionIndex + 1}`
    );

    await delay(Math.max(300, Math.round(settings.actionDelayMs / 2)), signal);
    if (signal?.aborted || this.snapshot?.status === 'Paused' || this.snapshot?.status === 'Idle') {
      return;
    }

    let nextRes = await this.clickNextWithRetry(tabId, signal);
    if (this.isAbortedOrStopped(signal)) {
      return;
    }

    // If Next didn't fire, re-select option once and retry clicking Next
    if (!nextRes.ok || !nextRes.clicked) {
      await this.sendToTab(tabId, { type: 'ACTION_SELECT_OPTION', optionIndex });
      await delay(400, signal);
      nextRes = await this.clickNextWithRetry(tabId, signal);
    }

    if (!nextRes.ok || !nextRes.clicked) {
      const msg = nextRes.error ?? `Could not click Next/Submit on Question ${question.currentIndex}/${question.totalQuestions}.`;
      await recordLog('error', 'error', msg, { errorText: msg });
      await this.dispatch({
        type: 'FAIL',
        error: makeError('UNSUPPORTED_PAGE', 'Could not advance question', msg, true),
        now: Date.now(),
      });
      await this.syncBanner(tabId, false, '');
      return;
    }

    await this.dispatch({ type: 'QUESTION_RESOLVED', skipped: false, now: Date.now() });
    await recordLog(
      'info',
      'authorized_action_verified',
      `Clicked "${nextRes.label ?? (question.isSubmitStep ? 'Submit' : 'Next')}"`
    );

    const isFinal = Boolean(nextRes.wasSubmit || question.isSubmitStep);
    if (isFinal && !settings.autoAdvanceNextModule) {
      await this.finalizeSession('Completed', 'Concept Check submitted.');
      return;
    }

    // Wait for DOM to actually move to the next question or completion screen
    let transitioned = await this.waitForQuestionTransition(tabId, question.id, settings, signal);
    if (!transitioned && this.snapshot?.status === 'Running' && !signal?.aborted) {
      // One automatic recovery click if the first click was ignored by the page
      await recordLog(
        'warning',
        'retry_advance',
        `Question ${question.currentIndex}/${question.totalQuestions} did not advance — retrying click.`
      );
      await this.sendToTab(tabId, { type: 'ACTION_CLICK_NEXT_OR_SUBMIT' });
      transitioned = await this.waitForQuestionTransition(tabId, question.id, settings, signal);
    }

    if (isFinal) {
      this.processedQuestionIds.clear();
      await delay(Math.max(700, Math.round(settings.actionDelayMs * 0.7)), signal);
      return;
    }

    if (!transitioned && this.snapshot?.status === 'Running' && !signal?.aborted) {
      const msg = `Question ${question.currentIndex}/${question.totalQuestions} stayed on screen after retrying Next.`;
      await recordLog('error', 'error', msg, { errorText: msg });
      await this.dispatch({
        type: 'FAIL',
        error: makeError('UNSUPPORTED_PAGE', 'Question did not advance', msg, true),
        now: Date.now(),
      });
      await this.syncBanner(tabId, false, '');
    }
  }

  async approveReview(overrideIndex?: number): Promise<AgentSnapshot> {
    await this.ensureHydrated();
    const settings = await getSettings();
    const q = this.snapshot?.currentQuestion;
    const rec = this.snapshot?.currentRecommendation;
    const tabId = this.snapshot?.activeTabId;

    if (!q || !tabId) {
      return this.snapshot!;
    }

    const chosenIndex =
      typeof overrideIndex === 'number'
        ? overrideIndex
        : rec?.matchedOptionIndex ?? null;

    if (chosenIndex === null) {
      await recordLog('warning', 'awaiting_approval', 'Select an option before approving.');
      return this.snapshot!;
    }

    await this.dispatch({ type: 'QUESTION_RESOLVED', skipped: false, now: Date.now() });
    await this.sendToTab(tabId, {
      type: 'ACTION_SELECT_OPTION',
      optionIndex: chosenIndex,
    });
    await recordLog(
      'success',
      'authorized_action_verified',
      `User approved option ${q.options[chosenIndex]?.label ?? chosenIndex + 1}`
    );

    await delay(250);
    const nextRes = await this.sendToTab<{ clicked: boolean; label?: string; wasSubmit?: boolean }>(
      tabId,
      { type: 'ACTION_CLICK_NEXT_OR_SUBMIT' }
    );
    if (nextRes.ok && nextRes.data?.clicked) {
      await recordLog(
        'info',
        'authorized_action_verified',
        `Advanced with "${nextRes.data.label ?? 'Next'}"`
      );
    }

    // If this was the final question of the Concept Check and auto-advance isn't active in single-shot mode
    if (nextRes.data?.wasSubmit && (!settings.autoAdvanceNextModule || this.singleShotMode)) {
      await this.finalizeSession('Completed', 'Concept Check submitted.');
      return this.snapshot!;
    }

    // Clear highlight for next question
    await this.sendToTab(tabId, { type: 'HIGHLIGHT_CLEAR' });
    await delay(500);

    // Resume loop to inspect next question (or next module if enabled in auto mode)
    if (!this.singleShotMode || !nextRes.data?.wasSubmit) {
      this.abortController = new AbortController();
      const token = ++this.activeRunToken;
      if (settings.mode === 'authorized-auto' && !this.singleShotMode) {
        await this.syncBanner(tabId, true, 'Authorized Practice Auto Mode active');
      }
      void this.runLoop(token);
    }
    return this.snapshot!;
  }

  async skipReview(): Promise<AgentSnapshot> {
    await this.ensureHydrated();
    const tabId = this.snapshot?.activeTabId;
    if (tabId) {
      await this.sendToTab(tabId, { type: 'HIGHLIGHT_CLEAR' });
    }
    await this.dispatch({ type: 'QUESTION_RESOLVED', skipped: true, now: Date.now() });
    await recordLog('info', 'question_skipped', 'User skipped the current question.');
    if (this.singleShotMode) {
      await this.finalizeSession('Completed', 'Current question skipped.');
    } else if (tabId) {
      await this.sendToTab(tabId, { type: 'ACTION_CLICK_NEXT_OR_SUBMIT' });
      await delay(500);
      this.abortController = new AbortController();
      const token = ++this.activeRunToken;
      void this.runLoop(token);
    }
    return this.snapshot!;
  }

  async pause(): Promise<AgentSnapshot> {
    await this.ensureHydrated();
    this.activeRunToken += 1;
    this.runLoopActive = false;
    this.abortController?.abort();
    await this.syncBanner(this.snapshot?.activeTabId ?? null, false, '');
    await recordLog('warning', 'paused', 'Agent paused by user.');
    return this.dispatch({ type: 'PAUSE', now: Date.now() });
  }

  async resume(): Promise<AgentSnapshot> {
    await this.ensureHydrated();
    const next = await this.dispatch({ type: 'RESUME', now: Date.now() });
    await recordLog('info', 'resumed', 'Agent resumed.');
    if (next.status === 'Running') {
      const settings = await getSettings();
      if (settings.mode === 'authorized-auto') {
        await this.syncBanner(next.activeTabId, true, 'Authorized Practice Auto Mode active');
      }
      this.abortController = new AbortController();
      const token = ++this.activeRunToken;
      void this.runLoop(token);
    }
    return next;
  }

  async emergencyStop(): Promise<AgentSnapshot> {
    await this.ensureHydrated();
    this.activeRunToken += 1;
    this.runLoopActive = false;
    this.abortController?.abort();
    this.processedQuestionIds.clear();
    this.visitedTopicTitles.clear();
    this.lastOpenedTopicTitle = null;
    this.consecutiveReviewCloses = 0;
    this.unlockWaitAttempts = 0;
    const tabId = this.snapshot?.activeTabId ?? null;
    if (tabId) {
      await this.sendToTab(tabId, { type: 'HIGHLIGHT_CLEAR' });
      await this.syncBanner(tabId, false, '');
    }
    const prev = this.snapshot!;
    const next = await this.dispatch({ type: 'EMERGENCY_STOP', now: Date.now() });
    if (prev.session.startedAt) {
      await appendHistory({
        id: `${Date.now()}`,
        startedAt: prev.session.startedAt,
        endedAt: Date.now(),
        mode: prev.mode,
        detected: prev.session.detected,
        analyzed: prev.session.analyzed,
        completed: prev.session.completed,
        skipped: prev.session.skipped,
        modulesAdvanced: prev.session.modulesAdvanced,
        finalStatus: 'Idle',
      });
    }
    await recordLog('warning', 'emergency_stop', 'Emergency Stop triggered — all actions halted.');
    return next;
  }

  private async finalizeSession(status: 'Completed', message: string): Promise<void> {
    const prev = this.snapshot!;
    await this.syncBanner(prev.activeTabId, false, '');
    if (prev.activeTabId) {
      await this.sendToTab(prev.activeTabId, { type: 'HIGHLIGHT_CLEAR' });
    }
    const now = Date.now();
    await this.dispatch({ type: 'COMPLETE', now });
    if (prev.session.startedAt) {
      await appendHistory({
        id: `${now}`,
        startedAt: prev.session.startedAt,
        endedAt: now,
        mode: prev.mode,
        detected: prev.session.detected,
        analyzed: prev.session.analyzed,
        completed: prev.session.completed,
        skipped: prev.session.skipped,
        modulesAdvanced: prev.session.modulesAdvanced,
        finalStatus: status,
      });
    }
    await recordLog('success', 'session_completed', message, {
      details: {
        detected: prev.session.detected,
        analyzed: prev.session.analyzed,
        completed: prev.session.completed,
        modulesAdvanced: prev.session.modulesAdvanced,
      },
    });
  }

  async setMode(mode: 'assistance' | 'authorized-auto', confirmedPracticeAndTerms?: boolean) {
    await this.ensureHydrated();
    if (mode === 'authorized-auto' && !isModeSwitchToAutoAllowed(confirmedPracticeAndTerms)) {
      return {
        ok: false,
        error: 'Explicit confirmation of practice content and permitted rules is required.',
      };
    }

    const patch: Partial<Settings> = {
      mode,
      ...(mode === 'authorized-auto' ? { autoModeConfirmedAt: Date.now() } : {}),
    };
    await updateSettings(patch);
    const next = await this.dispatch({ type: 'MODE_CHANGED', mode });
    await this.syncBanner(
      next.activeTabId,
      mode === 'authorized-auto' && next.status === 'Running',
      'Authorized Practice Auto Mode active'
    );
    await recordLog(
      'info',
      'mode_changed',
      mode === 'authorized-auto'
        ? 'Switched to Authorized Practice Auto Mode (user confirmed practice & rules).'
        : 'Switched to Assistance Mode.'
    );
    return { ok: true, data: next };
  }

  async toggleManualGraded(url: string, marked: boolean): Promise<AgentSnapshot> {
    await this.ensureHydrated();
    const normalized = url.split('?')[0].split('#')[0];
    const current = new Set(this.snapshot!.manuallyGradedUrls);
    if (marked) current.add(normalized);
    else current.delete(normalized);

    const next = await this.dispatch({
      type: 'SET_MANUALLY_GRADED_URLS',
      urls: [...current],
    });
    await recordLog(
      marked ? 'warning' : 'info',
      'section_graded_flag',
      marked
        ? 'Marked current section as graded — auto actions disabled here.'
        : 'Removed manual graded lock from current section.'
    );
    await this.refreshTab();
    return next;
  }

  async testConnection(overrideKey?: string, overrideModel?: string) {
    await this.ensureHydrated();
    const settings = await getSettings();
    const apiKey = (overrideKey ?? settings.geminiApiKey).trim();
    const model = overrideModel ?? settings.geminiModel;

    const result = await testGeminiConnection(apiKey, model, settings.requestTimeoutMs);

    await this.dispatch({
      type: 'GEMINI_STATUS',
      gemini: result.ok
        ? {
            status: 'connected',
            lastCheckedAt: Date.now(),
            lastLatencyMs: result.latencyMs,
            lastError: null,
            lastErrorKind: null,
          }
        : {
            status: 'error',
            lastCheckedAt: Date.now(),
            lastLatencyMs: result.latencyMs,
            lastError: result.error ?? 'Connection failed.',
            lastErrorKind: result.errorKind ?? 'unknown',
          },
    });

    await recordLog(
      result.ok ? 'success' : 'error',
      result.ok ? 'connection_verified' : 'error',
      result.ok
        ? `Gemini connection verified (${model})`
        : `Gemini connection failed: ${result.error}`,
      {
        model,
        latencyMs: result.latencyMs,
        errorText: result.ok ? undefined : result.error,
      }
    );

    return result;
  }

  async resetSession(skipRefresh = false): Promise<AgentSnapshot> {
    await this.ensureHydrated();
    this.activeRunToken += 1;
    this.runLoopActive = false;
    this.abortController?.abort();
    this.processedQuestionIds.clear();
    this.visitedTopicTitles.clear();
    this.lastOpenedTopicTitle = null;
    this.consecutiveReviewCloses = 0;
    this.unlockWaitAttempts = 0;
    if (this.snapshot?.activeTabId) {
      await this.sendToTab(this.snapshot.activeTabId, { type: 'HIGHLIGHT_CLEAR' });
      await this.syncBanner(this.snapshot.activeTabId, false, '');
    }
    const next = await this.dispatch({ type: 'RESET_SESSION' });
    if (!skipRefresh) {
      await this.refreshTab();
    }
    return next;
  }

  async applySettingsPatch(patch: Partial<Settings>): Promise<Settings> {
    const next = await updateSettings(patch);
    await this.ensureHydrated();
    if (patch.geminiApiKey !== undefined && !next.geminiApiKey.trim()) {
      await this.dispatch({
        type: 'GEMINI_STATUS',
        gemini: {
          status: 'unconfigured',
          lastCheckedAt: null,
          lastLatencyMs: null,
          lastError: null,
          lastErrorKind: null,
        },
      });
    } else if (patch.geminiApiKey !== undefined) {
      await this.dispatch({
        type: 'GEMINI_STATUS',
        gemini: {
          status: 'unknown',
          lastCheckedAt: null,
          lastLatencyMs: null,
          lastError: null,
          lastErrorKind: null,
        },
      });
    }
    if (patch.highlightEnabled === false && this.snapshot?.activeTabId) {
      await this.sendToTab(this.snapshot.activeTabId, { type: 'HIGHLIGHT_CLEAR' });
    }
    return next;
  }
}
