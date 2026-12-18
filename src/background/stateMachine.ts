import type {
  AgentSnapshot,
  AiRecommendation,
  ExtractedQuestion,
  GeminiConnectionState,
  OperatingMode,
  PageInspection,
  ReviewContext,
  SafeguardStatus,
  SessionError,
} from '@/lib/protocol';

export type MachineEvent =
  | { type: 'START'; now: number }
  | { type: 'TAB_UPDATED'; tabId: number | null; url: string | null; detected: boolean; page: PageInspection | null }
  | { type: 'GEMINI_STATUS'; gemini: GeminiConnectionState }
  | { type: 'MODE_CHANGED'; mode: OperatingMode }
  | { type: 'QUESTION_DETECTED'; question: ExtractedQuestion; isNewQuestion: boolean }
  | {
      type: 'RECOMMENDATION_READY';
      recommendation: AiRecommendation;
      review: ReviewContext | null;
    }
  | { type: 'REVIEW_REQUIRED'; review: ReviewContext }
  | { type: 'QUESTION_RESOLVED'; skipped?: boolean; now: number }
  | { type: 'MODULE_ADVANCED' }
  | { type: 'PAUSE'; now: number }
  | { type: 'RESUME'; now: number }
  | { type: 'EMERGENCY_STOP'; now: number }
  | { type: 'COMPLETE'; now: number }
  | { type: 'FAIL'; error: SessionError; now: number }
  | { type: 'DISMISS_ERROR' }
  | { type: 'RESET_SESSION' }
  | { type: 'SET_AUTO_BANNER'; active: boolean }
  | { type: 'SET_MANUALLY_GRADED_URLS'; urls: string[] };

export function evaluateReviewRequirement(params: {
  mode: OperatingMode;
  question: ExtractedQuestion | null;
  recommendation: AiRecommendation | null;
  safeguard: SafeguardStatus | null;
  confidenceThreshold: number;
}): ReviewContext | null {
  if (params.safeguard?.manuallyMarkedGraded) {
    return {
      reason: 'manually_marked_graded',
      detail: 'You marked this section as graded, so automatic actions are disabled.',
    };
  }

  if (params.safeguard?.isGradedOrProctored) {
    return {
      reason: 'graded_detected',
      detail: `Possible graded or proctored indicator detected (${params.safeguard.reasons.join(', ')}).`,
    };
  }

  if (!params.question || !params.question.text.trim() || params.question.options.length === 0) {
    return {
      reason: 'unparseable_question',
      detail: 'The question or options could not be parsed cleanly from the page.',
    };
  }

  if (params.mode === 'assistance') {
    return {
      reason: 'assistance_mode',
      detail: 'Assistance Mode is active. Review and approve before clicking.',
    };
  }

  if (!params.recommendation) {
    return {
      reason: 'unparseable_question',
      detail: 'No validated AI recommendation is available.',
    };
  }

  if (params.recommendation.matchedOptionIndex === null) {
    return {
      reason: 'option_mismatch',
      detail: `AI returned "${params.recommendation.answer}" which could not be unambiguously matched to an option.`,
    };
  }

  if (params.recommendation.confidence < params.confidenceThreshold) {
    const pct = Math.round(params.recommendation.confidence * 100);
    const thresh = Math.round(params.confidenceThreshold * 100);
    return {
      reason: 'low_confidence',
      detail: `Confidence (${pct}%) is below your review threshold (${thresh}%).`,
    };
  }

  return null;
}

export function transitionSnapshot(
  state: AgentSnapshot,
  event: MachineEvent
): AgentSnapshot {
  switch (event.type) {
    case 'TAB_UPDATED':
      return {
        ...state,
        activeTabId: event.tabId,
        activeTabUrl: event.url,
        rateedTabDetected: event.detected,
        page: event.page,
      };

    case 'GEMINI_STATUS':
      return {
        ...state,
        gemini: event.gemini,
      };

    case 'MODE_CHANGED':
      return {
        ...state,
        mode: event.mode,
        autoBannerActive: event.mode === 'authorized-auto' && state.status === 'Running',
      };

    case 'SET_AUTO_BANNER':
      return {
        ...state,
        autoBannerActive: event.active,
      };

    case 'SET_MANUALLY_GRADED_URLS':
      return {
        ...state,
        manuallyGradedUrls: [...event.urls],
      };

    case 'START': {
      const freshSession =
        state.status === 'Idle' || state.status === 'Completed' || state.status === 'Error';
      return {
        ...state,
        status: 'Running',
        autoBannerActive: state.mode === 'authorized-auto',
        lastError: null,
        review: null,
        session: freshSession
          ? {
              detected: 0,
              analyzed: 0,
              completed: 0,
              skipped: 0,
              modulesAdvanced: 0,
              startedAt: event.now,
              endedAt: null,
              elapsedMs: 0,
            }
          : {
              ...state.session,
              endedAt: null,
            },
      };
    }

    case 'QUESTION_DETECTED':
      return {
        ...state,
        currentQuestion: event.question,
        currentRecommendation: event.isNewQuestion ? null : state.currentRecommendation,
        session: {
          ...state.session,
          detected: state.session.detected + (event.isNewQuestion ? 1 : 0),
        },
      };

    case 'RECOMMENDATION_READY': {
      const needsReview = event.review !== null;
      return {
        ...state,
        currentRecommendation: event.recommendation,
        status: needsReview ? 'AwaitingReview' : 'Running',
        review: event.review,
        autoBannerActive: state.mode === 'authorized-auto' && !needsReview,
        session: {
          ...state.session,
          analyzed: state.session.analyzed + 1,
        },
      };
    }

    case 'REVIEW_REQUIRED':
      return {
        ...state,
        status: 'AwaitingReview',
        review: event.review,
        autoBannerActive: false,
      };

    case 'QUESTION_RESOLVED':
      return {
        ...state,
        review: null,
        status: state.status === 'AwaitingReview' ? 'Running' : state.status,
        autoBannerActive: state.mode === 'authorized-auto',
        session: {
          ...state.session,
          completed: state.session.completed + (event.skipped ? 0 : 1),
          skipped: state.session.skipped + (event.skipped ? 1 : 0),
          elapsedMs: state.session.startedAt
            ? Math.max(0, event.now - state.session.startedAt)
            : state.session.elapsedMs,
        },
      };

    case 'MODULE_ADVANCED':
      return {
        ...state,
        currentQuestion: null,
        currentRecommendation: null,
        session: {
          ...state.session,
          modulesAdvanced: state.session.modulesAdvanced + 1,
        },
      };

    case 'PAUSE':
      if (state.status !== 'Running' && state.status !== 'AwaitingReview') {
        return state;
      }
      return {
        ...state,
        status: 'Paused',
        autoBannerActive: false,
        session: {
          ...state.session,
          elapsedMs: state.session.startedAt
            ? Math.max(0, event.now - state.session.startedAt)
            : state.session.elapsedMs,
        },
      };

    case 'RESUME':
      if (state.status !== 'Paused') return state;
      return {
        ...state,
        status: state.review ? 'AwaitingReview' : 'Running',
        autoBannerActive: state.mode === 'authorized-auto' && !state.review,
        lastError: null,
      };

    case 'EMERGENCY_STOP':
      return {
        ...state,
        status: 'Idle',
        autoBannerActive: false,
        currentQuestion: null,
        currentRecommendation: null,
        review: null,
        lastError: null,
        session: {
          ...state.session,
          endedAt: state.session.startedAt ? event.now : null,
          elapsedMs: state.session.startedAt
            ? Math.max(0, event.now - state.session.startedAt)
            : state.session.elapsedMs,
        },
      };

    case 'COMPLETE':
      return {
        ...state,
        status: 'Completed',
        autoBannerActive: false,
        review: null,
        lastError: null,
        session: {
          ...state.session,
          endedAt: event.now,
          elapsedMs: state.session.startedAt
            ? Math.max(0, event.now - state.session.startedAt)
            : state.session.elapsedMs,
        },
      };

    case 'FAIL':
      return {
        ...state,
        status: 'Error',
        autoBannerActive: false,
        review: null,
        lastError: event.error,
        session: {
          ...state.session,
          endedAt: state.session.startedAt ? event.now : null,
          elapsedMs: state.session.startedAt
            ? Math.max(0, event.now - state.session.startedAt)
            : state.session.elapsedMs,
        },
      };

    case 'DISMISS_ERROR':
      if (state.status !== 'Error') return state;
      return {
        ...state,
        status: 'Idle',
        lastError: null,
      };

    case 'RESET_SESSION':
      return {
        ...state,
        status: 'Idle',
        autoBannerActive: false,
        currentQuestion: null,
        currentRecommendation: null,
        review: null,
        lastError: null,
        session: {
          detected: 0,
          analyzed: 0,
          completed: 0,
          skipped: 0,
          modulesAdvanced: 0,
          startedAt: null,
          endedAt: null,
          elapsedMs: 0,
        },
      };

    default:
      return state;
  }
}

export function isModeSwitchToAutoAllowed(confirmedPracticeAndTerms?: boolean): boolean {
  return confirmedPracticeAndTerms === true;
}
