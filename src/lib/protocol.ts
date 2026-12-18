export type AgentStatus =
  | 'Idle'
  | 'Running'
  | 'Paused'
  | 'AwaitingReview'
  | 'Error'
  | 'Completed';

export type OperatingMode = 'assistance' | 'authorized-auto';

export type ThemePreference = 'dark' | 'light' | 'system';

export type LogLevel = 'info' | 'success' | 'warning' | 'error';

export type GeminiErrorKind =
  | 'invalid_key'
  | 'quota_exceeded'
  | 'network'
  | 'safety_block'
  | 'malformed_json'
  | 'timeout'
  | 'unknown';

export type ErrorCode =
  | 'TAB_NOT_FOUND'
  | 'API_KEY_MISSING'
  | 'INVALID_KEY'
  | 'PROVIDER_DISCONNECTED'
  | 'NO_QUESTION'
  | 'NETWORK_FAILURE'
  | 'UNSUPPORTED_PAGE'
  | 'QUOTA_EXCEEDED'
  | 'SAFETY_BLOCK'
  | 'MALFORMED_RESPONSE'
  | 'TIMEOUT'
  | 'UNKNOWN';

export type PageKind =
  | 'dashboard'
  | 'concept-check'
  | 'completion'
  | 'review'
  | 'unsupported'
  | 'none';

export interface GeminiModelOption {
  id: string;
  label: string;
  description: string;
}

export const GEMINI_MODELS: GeminiModelOption[] = [
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite',
    description: 'Recommended — fast, low-latency, multimodal for concept checks',
  },
  {
    id: 'gemini-3-flash-preview',
    label: 'Gemini 3 Flash Preview',
    description: 'Balanced speed and reasoning for complex questions',
  },
  {
    id: 'gemini-3.1-pro-preview',
    label: 'Gemini 3.1 Pro Preview',
    description: 'Deeper reasoning for challenging technical topics',
  },
];

export const RATEED_ORIGIN = 'https://student.rateed.ai';
export const RATEED_MATCH_PATTERN = 'https://student.rateed.ai/*';

export interface Settings {
  geminiApiKey: string;
  geminiModel: string;
  mode: OperatingMode;
  autoModeConfirmedAt: number | null;
  highlightEnabled: boolean;
  inPageOverlayEnabled: boolean;
  domDetectionEnabled: boolean;
  visionFallbackEnabled: boolean;
  autoAdvanceNextModule: boolean;
  requestTimeoutMs: number;
  retryLimit: number;
  reviewConfidenceThreshold: number;
  actionDelayMs: number;
  gradedIndicators: string[];
  theme: ThemePreference;
  reducedMotion: boolean;
  onboardingComplete: boolean;
  rateedAccessConfirmed: boolean;
  practiceTermsConfirmed: boolean;
  collapsibleSections: Record<string, boolean>;
}

export const DEFAULT_SETTINGS: Settings = {
  geminiApiKey: '',
  geminiModel: 'gemini-3.5-flash-lite',
  mode: 'assistance',
  autoModeConfirmedAt: null,
  highlightEnabled: true,
  inPageOverlayEnabled: true,
  domDetectionEnabled: true,
  visionFallbackEnabled: false,
  autoAdvanceNextModule: true,
  requestTimeoutMs: 20000,
  retryLimit: 2,
  reviewConfidenceThreshold: 0.75,
  actionDelayMs: 900,
  gradedIndicators: [
    'proctor',
    'proctored',
    'lockdown',
    'full screen required',
    'fullscreen required',
    'tab switch detected',
    'exam mode',
    'graded assessment',
    'final exam',
    'midterm exam',
    'time remaining',
  ],
  theme: 'dark',
  reducedMotion: false,
  onboardingComplete: false,
  rateedAccessConfirmed: false,
  practiceTermsConfirmed: false,
  collapsibleSections: {
    siteInfo: true,
    question: true,
    recommendation: true,
    recentActivity: true,
  },
};

export interface ExtractedOption {
  index: number;
  label: string; // e.g., "A", "B", "C", "D"
  text: string;
}

export interface ExtractedQuestion {
  id: string;
  text: string;
  options: ExtractedOption[];
  currentIndex: number; // 1-based
  totalQuestions: number;
  hasNextButton: boolean;
  isSubmitStep: boolean;
  nextButtonLabel: string | null;
  chapterTitle: string | null;
  topicTitle: string | null;
  source: 'dom' | 'vision';
  extractedAt: number;
}

export interface AiRecommendation {
  questionId: string;
  answer: string;
  matchedOptionIndex: number | null;
  matchedOptionLabel: string | null;
  confidence: number; // 0..1
  explanation: string;
  model: string;
  latencyMs: number;
  tokensUsed: number | null;
  usedVision: boolean;
  createdAt: number;
}

export interface SafeguardStatus {
  isGradedOrProctored: boolean;
  manuallyMarkedGraded: boolean;
  reasons: string[];
}

export interface PageInspection {
  pageKind: PageKind;
  url: string;
  title: string;
  chapterTitle: string | null;
  topicTitle: string | null;
  pendingTopicsCount: number;
  completedTopicsCount: number;
  moduleCount: number;
  hasOpenConceptCheck: boolean;
  hasCompletionScreen: boolean;
  hasReviewScreen: boolean;
  safeguard: SafeguardStatus;
  inspectedAt: number;
}

export interface SessionStats {
  detected: number;
  analyzed: number;
  completed: number;
  skipped: number;
  modulesAdvanced: number;
  startedAt: number | null;
  endedAt: number | null;
  elapsedMs: number;
}

export interface SessionError {
  code: ErrorCode;
  title: string;
  message: string;
  kind?: GeminiErrorKind;
  recoverable: boolean;
  timestamp: number;
}

export interface ReviewContext {
  reason:
    | 'assistance_mode'
    | 'low_confidence'
    | 'unparseable_question'
    | 'graded_detected'
    | 'manually_marked_graded'
    | 'option_mismatch';
  detail: string;
}

export interface GeminiConnectionState {
  status: 'unconfigured' | 'unknown' | 'connected' | 'error';
  lastCheckedAt: number | null;
  lastLatencyMs: number | null;
  lastError: string | null;
  lastErrorKind: GeminiErrorKind | null;
}

export interface LogEntry {
  id: string;
  timestamp: number;
  level: LogLevel;
  event: string;
  description: string;
  latencyMs?: number;
  model?: string;
  tokens?: number | null;
  errorText?: string;
  details?: Record<string, string | number | boolean | null>;
}

export interface SessionHistoryItem {
  id: string;
  startedAt: number;
  endedAt: number;
  mode: OperatingMode;
  detected: number;
  analyzed: number;
  completed: number;
  skipped: number;
  modulesAdvanced: number;
  finalStatus: AgentStatus;
}

export interface AgentSnapshot {
  status: AgentStatus;
  mode: OperatingMode;
  autoBannerActive: boolean;
  activeTabId: number | null;
  activeTabUrl: string | null;
  rateedTabDetected: boolean;
  page: PageInspection | null;
  gemini: GeminiConnectionState;
  currentQuestion: ExtractedQuestion | null;
  currentRecommendation: AiRecommendation | null;
  review: ReviewContext | null;
  session: SessionStats;
  lastError: SessionError | null;
  manuallyGradedUrls: string[];
  settingsVersion: number;
}

export const INITIAL_SNAPSHOT: AgentSnapshot = {
  status: 'Idle',
  mode: 'assistance',
  autoBannerActive: false,
  activeTabId: null,
  activeTabUrl: null,
  rateedTabDetected: false,
  page: null,
  gemini: {
    status: 'unconfigured',
    lastCheckedAt: null,
    lastLatencyMs: null,
    lastError: null,
    lastErrorKind: null,
  },
  currentQuestion: null,
  currentRecommendation: null,
  review: null,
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
  lastError: null,
  manuallyGradedUrls: [],
  settingsVersion: 1,
};

export type ExtensionCommand =
  | { type: 'STATE_GET' }
  | { type: 'REFRESH_TAB' }
  | { type: 'AGENT_START' }
  | { type: 'AGENT_ANALYZE_CURRENT' }
  | { type: 'AGENT_PAUSE' }
  | { type: 'AGENT_RESUME' }
  | { type: 'AGENT_EMERGENCY_STOP' }
  | { type: 'AGENT_RETRY' }
  | { type: 'AGENT_RESET_SESSION' }
  | { type: 'AGENT_RESET_AND_START' }
  | { type: 'REVIEW_APPROVE'; optionIndex?: number }
  | { type: 'REVIEW_CHOOSE_OTHER'; optionIndex: number }
  | { type: 'REVIEW_SKIP' }
  | { type: 'MODE_SET'; mode: OperatingMode; confirmedPracticeAndTerms?: boolean }
  | { type: 'SECTION_MARK_GRADED'; url: string; marked: boolean }
  | { type: 'GEMINI_TEST_CONNECTION'; apiKey?: string; model?: string }
  | { type: 'SETTINGS_UPDATE'; patch: Partial<Settings> }
  | { type: 'SETTINGS_RESET' }
  | { type: 'LOGS_GET' }
  | { type: 'LOGS_CLEAR' }
  | { type: 'HISTORY_GET' }
  | { type: 'HISTORY_CLEAR' }
  | { type: 'OPEN_SIDEPANEL' }
  | { type: 'OPEN_OPTIONS' }
  | { type: 'OPEN_ONBOARDING' }
  | { type: 'OPEN_RATEED' }
  | { type: 'ONBOARDING_COMPLETE' };

export type ContentCommand =
  | { type: 'PAGE_INSPECT'; gradedIndicators: string[]; manuallyMarkedGraded: boolean }
  | { type: 'QUESTION_EXTRACT'; gradedIndicators: string[]; manuallyMarkedGraded: boolean }
  | { type: 'OPTION_HIGHLIGHT'; optionIndex: number; enabled: boolean }
  | { type: 'HIGHLIGHT_CLEAR' }
  | { type: 'ACTION_SELECT_OPTION'; optionIndex: number }
  | { type: 'ACTION_CLICK_NEXT_OR_SUBMIT' }
  | { type: 'ACTION_DISMISS_COMPLETION' }
  | { type: 'ACTION_CLOSE_REVIEW' }
  | { type: 'ACTION_OPEN_NEXT_TOPIC'; skipTopicTitles?: string[]; forceNextContainer?: boolean }
  | { type: 'AUTO_BANNER_SET'; active: boolean; statusText: string; reason?: string };

export type BroadcastEvent =
  | { type: 'STATE_UPDATED'; snapshot: AgentSnapshot }
  | { type: 'LOG_ADDED'; entry: LogEntry }
  | { type: 'LOGS_CLEARED' };

export interface CommandResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface TestConnectionResult {
  ok: boolean;
  latencyMs: number;
  model: string;
  error?: string;
  errorKind?: GeminiErrorKind;
}
