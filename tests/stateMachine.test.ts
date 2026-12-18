import { describe, expect, it } from 'vitest';
import {
  evaluateReviewRequirement,
  isModeSwitchToAutoAllowed,
  transitionSnapshot,
} from '@/background/stateMachine';
import {
  INITIAL_SNAPSHOT,
  type AiRecommendation,
  type ExtractedQuestion,
} from '@/lib/protocol';

const SAMPLE_QUESTION: ExtractedQuestion = {
  id: 'q-test-1',
  text: 'Which parameter encourages varied outputs?',
  options: [
    { index: 0, label: 'A', text: 'Low temperature' },
    { index: 1, label: 'B', text: 'High temperature' },
  ],
  currentIndex: 1,
  totalQuestions: 5,
  hasNextButton: true,
  isSubmitStep: false,
  nextButtonLabel: 'NEXT',
  chapterTitle: 'Decoding, Training and Limits',
  topicTitle: 'Model Limitations',
  source: 'dom',
  extractedAt: 1000,
};

const HIGH_REC: AiRecommendation = {
  questionId: 'q-test-1',
  answer: 'B',
  matchedOptionIndex: 1,
  matchedOptionLabel: 'B',
  confidence: 0.92,
  explanation: 'High temperature flattens token probabilities.',
  model: 'gemini-3.5-flash-lite',
  latencyMs: 380,
  tokensUsed: 95,
  usedVision: false,
  createdAt: 1500,
};

describe('State machine transitions', () => {
  it('starts cleanly and resets stats on fresh run', () => {
    const running = transitionSnapshot(INITIAL_SNAPSHOT, { type: 'START', now: 1000 });
    expect(running.status).toBe('Running');
    expect(running.session.startedAt).toBe(1000);
    expect(running.session.detected).toBe(0);
  });

  it('transitions to AwaitingReview when recommendation needs review', () => {
    const running = transitionSnapshot(INITIAL_SNAPSHOT, { type: 'START', now: 1000 });
    const detected = transitionSnapshot(running, {
      type: 'QUESTION_DETECTED',
      question: SAMPLE_QUESTION,
      isNewQuestion: true,
    });
    const waiting = transitionSnapshot(detected, {
      type: 'RECOMMENDATION_READY',
      recommendation: HIGH_REC,
      review: { reason: 'assistance_mode', detail: 'Review required.' },
    });
    expect(waiting.status).toBe('AwaitingReview');
    expect(waiting.session.detected).toBe(1);
    expect(waiting.session.analyzed).toBe(1);
    expect(waiting.autoBannerActive).toBe(false);
  });

  it('pauses and resumes cleanly preserving review state', () => {
    let s = transitionSnapshot(INITIAL_SNAPSHOT, { type: 'START', now: 1000 });
    s = transitionSnapshot(s, {
      type: 'REVIEW_REQUIRED',
      review: { reason: 'low_confidence', detail: 'Below threshold' },
    });
    s = transitionSnapshot(s, { type: 'PAUSE', now: 2000 });
    expect(s.status).toBe('Paused');
    s = transitionSnapshot(s, { type: 'RESUME', now: 3000 });
    expect(s.status).toBe('AwaitingReview');
  });

  it('Emergency Stop immediately halts auto banner and returns Idle', () => {
    let s = transitionSnapshot(INITIAL_SNAPSHOT, {
      type: 'MODE_CHANGED',
      mode: 'authorized-auto',
    });
    s = transitionSnapshot(s, { type: 'START', now: 1000 });
    expect(s.autoBannerActive).toBe(true);
    s = transitionSnapshot(s, { type: 'EMERGENCY_STOP', now: 4500 });
    expect(s.status).toBe('Idle');
    expect(s.autoBannerActive).toBe(false);
    expect(s.currentQuestion).toBeNull();
    expect(s.currentRecommendation).toBeNull();
    expect(s.session.elapsedMs).toBe(3500);
  });

  it('tracks completed and skipped counts and module advances', () => {
    let s = transitionSnapshot(INITIAL_SNAPSHOT, { type: 'START', now: 1000 });
    s = transitionSnapshot(s, { type: 'QUESTION_RESOLVED', skipped: false, now: 2000 });
    s = transitionSnapshot(s, { type: 'QUESTION_RESOLVED', skipped: true, now: 3000 });
    s = transitionSnapshot(s, { type: 'MODULE_ADVANCED' });
    s = transitionSnapshot(s, { type: 'COMPLETE', now: 5000 });
    expect(s.status).toBe('Completed');
    expect(s.session.completed).toBe(1);
    expect(s.session.skipped).toBe(1);
    expect(s.session.modulesAdvanced).toBe(1);
  });
});

describe('Review safeguards', () => {
  it('always requires explicit confirmation to enable Authorized Auto Mode', () => {
    expect(isModeSwitchToAutoAllowed(false)).toBe(false);
    expect(isModeSwitchToAutoAllowed(undefined)).toBe(false);
    expect(isModeSwitchToAutoAllowed(true)).toBe(true);
  });

  it('always requires review in Assistance Mode', () => {
    const review = evaluateReviewRequirement({
      mode: 'assistance',
      question: SAMPLE_QUESTION,
      recommendation: HIGH_REC,
      safeguard: { isGradedOrProctored: false, manuallyMarkedGraded: false, reasons: [] },
      confidenceThreshold: 0.75,
    });
    expect(review?.reason).toBe('assistance_mode');
  });

  it('allows auto execution when all checks pass in Authorized Auto Mode', () => {
    const review = evaluateReviewRequirement({
      mode: 'authorized-auto',
      question: SAMPLE_QUESTION,
      recommendation: HIGH_REC,
      safeguard: { isGradedOrProctored: false, manuallyMarkedGraded: false, reasons: [] },
      confidenceThreshold: 0.75,
    });
    expect(review).toBeNull();
  });

  it('falls back to review on low confidence', () => {
    const review = evaluateReviewRequirement({
      mode: 'authorized-auto',
      question: SAMPLE_QUESTION,
      recommendation: { ...HIGH_REC, confidence: 0.62 },
      safeguard: { isGradedOrProctored: false, manuallyMarkedGraded: false, reasons: [] },
      confidenceThreshold: 0.75,
    });
    expect(review?.reason).toBe('low_confidence');
  });

  it('falls back to review when graded/proctored indicator is present', () => {
    const review = evaluateReviewRequirement({
      mode: 'authorized-auto',
      question: SAMPLE_QUESTION,
      recommendation: HIGH_REC,
      safeguard: {
        isGradedOrProctored: true,
        manuallyMarkedGraded: false,
        reasons: ['countdown timer detected (14:52)'],
      },
      confidenceThreshold: 0.75,
    });
    expect(review?.reason).toBe('graded_detected');
  });

  it('falls back to review when manually marked graded', () => {
    const review = evaluateReviewRequirement({
      mode: 'authorized-auto',
      question: SAMPLE_QUESTION,
      recommendation: HIGH_REC,
      safeguard: {
        isGradedOrProctored: false,
        manuallyMarkedGraded: true,
        reasons: ['manually marked graded'],
      },
      confidenceThreshold: 0.75,
    });
    expect(review?.reason).toBe('manually_marked_graded');
  });

  it('falls back to review when option cannot be matched', () => {
    const review = evaluateReviewRequirement({
      mode: 'authorized-auto',
      question: SAMPLE_QUESTION,
      recommendation: { ...HIGH_REC, matchedOptionIndex: null, matchedOptionLabel: null },
      safeguard: { isGradedOrProctored: false, manuallyMarkedGraded: false, reasons: [] },
      confidenceThreshold: 0.75,
    });
    expect(review?.reason).toBe('option_mismatch');
  });
});
