import {
  AlertTriangle,
  CheckCircle2,
  Globe,
  Hand,
  HelpCircle,
  KeyRound,
  PauseCircle,
  ShieldAlert,
  Unplug,
  WifiOff,
  type LucideIcon,
} from 'lucide-react';
import { Button } from './ui';

export type EmptyStateVariant =
  | 'tab_not_found'
  | 'api_key_missing'
  | 'invalid_key'
  | 'provider_disconnected'
  | 'no_question'
  | 'network_failure'
  | 'agent_paused'
  | 'unsupported_interface'
  | 'awaiting_approval'
  | 'session_completed';

interface VariantConfig {
  icon: LucideIcon;
  tone: string;
  title: string;
  cause: string;
  actionLabel: string;
}

const VARIANT_MAP: Record<EmptyStateVariant, VariantConfig> = {
  tab_not_found: {
    icon: Globe,
    tone: 'text-[var(--text-2)] bg-[var(--bg-elevated)] border-[var(--border)]',
    title: 'Rateed AI tab not found',
    cause: 'Open student.rateed.ai in Chrome so AutoPilot AI can connect to your active session.',
    actionLabel: 'Open Rateed AI',
  },
  api_key_missing: {
    icon: KeyRound,
    tone: 'text-[var(--warning)] bg-[var(--warning-soft)] border-[var(--warning)]/30',
    title: 'Gemini API key missing',
    cause: 'Add your Google Gemini API key in Settings to enable real AI analysis.',
    actionLabel: 'Open Settings',
  },
  invalid_key: {
    icon: ShieldAlert,
    tone: 'text-[var(--error)] bg-[var(--error-soft)] border-[var(--error)]/30',
    title: 'Invalid Gemini API key',
    cause: 'Google rejected the configured API key. Replace it and run Test Connection.',
    actionLabel: 'Fix API Key',
  },
  provider_disconnected: {
    icon: Unplug,
    tone: 'text-[var(--error)] bg-[var(--error-soft)] border-[var(--error)]/30',
    title: 'AI provider disconnected',
    cause: 'Could not verify a live Gemini connection. Run a connection test in Settings.',
    actionLabel: 'Test Connection',
  },
  no_question: {
    icon: HelpCircle,
    tone: 'text-[var(--text-2)] bg-[var(--bg-elevated)] border-[var(--border)]',
    title: 'No question detected',
    cause: 'Open a Concept Check modal on Rateed AI, or launch from the dashboard to open the next topic.',
    actionLabel: 'Analyze Again',
  },
  network_failure: {
    icon: WifiOff,
    tone: 'text-[var(--error)] bg-[var(--error-soft)] border-[var(--error)]/30',
    title: 'Network failure',
    cause: 'Unable to reach Google Gemini right now. Check your connection and retry.',
    actionLabel: 'Retry',
  },
  agent_paused: {
    icon: PauseCircle,
    tone: 'text-[var(--warning)] bg-[var(--warning-soft)] border-[var(--warning)]/30',
    title: 'Agent paused',
    cause: 'All automated actions are halted until you resume.',
    actionLabel: 'Resume Agent',
  },
  unsupported_interface: {
    icon: AlertTriangle,
    tone: 'text-[var(--warning)] bg-[var(--warning-soft)] border-[var(--warning)]/30',
    title: 'Unsupported interface',
    cause: 'This page does not match a recognized Rateed AI dashboard or Concept Check layout.',
    actionLabel: 'Refresh Page Check',
  },
  awaiting_approval: {
    icon: Hand,
    tone: 'text-[var(--warning)] bg-[var(--warning-soft)] border-[var(--warning)]/30',
    title: 'Awaiting your approval',
    cause: 'Review the AI recommendation in the side panel before any option is clicked.',
    actionLabel: 'Open Side Panel',
  },
  session_completed: {
    icon: CheckCircle2,
    tone: 'text-[var(--success)] bg-[var(--success-soft)] border-[var(--success)]/30',
    title: 'Session completed',
    cause: 'All available questions in the current run have been processed.',
    actionLabel: 'Start New Session',
  },
};

export function StatusEmptyState({
  variant,
  causeOverride,
  actionLabelOverride,
  onAction,
  compact = false,
}: {
  variant: EmptyStateVariant;
  causeOverride?: string;
  actionLabelOverride?: string;
  onAction?: () => void;
  compact?: boolean;
}) {
  const cfg = VARIANT_MAP[variant];
  const Icon = cfg.icon;

  return (
    <div
      className={`rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] flex flex-col items-center text-center ${
        compact ? 'px-3.5 py-4 gap-2.5' : 'px-5 py-7 gap-3'
      }`}
    >
      <div
        className={`flex items-center justify-center rounded-lg border ${cfg.tone} ${
          compact ? 'h-8 w-8' : 'h-10 w-10'
        }`}
      >
        <Icon size={compact ? 16 : 18} />
      </div>
      <div className="space-y-1 max-w-[300px]">
        <h3 className="text-[13px] font-semibold text-[var(--text)]">{cfg.title}</h3>
        <p className="text-[12px] text-[var(--text-2)] leading-relaxed">
          {causeOverride ?? cfg.cause}
        </p>
      </div>
      {onAction ? (
        <Button size="sm" variant="secondary" onClick={onAction}>
          {actionLabelOverride ?? cfg.actionLabel}
        </Button>
      ) : null}
    </div>
  );
}
