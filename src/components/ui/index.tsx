import { type ButtonHTMLAttributes, type ReactNode } from 'react';
import { ChevronDown, X } from 'lucide-react';
import type { AgentStatus } from '@/lib/protocol';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'warning';
type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  children: ReactNode;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--accent)] text-white hover:bg-[#6D28D9] border border-transparent',
  secondary:
    'bg-[var(--bg-elevated)] text-[var(--text)] hover:bg-[var(--border)] border border-[var(--border)]',
  ghost:
    'bg-transparent text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--bg-elevated)] border border-transparent',
  danger:
    'bg-[var(--error-soft)] text-[var(--error)] hover:bg-[var(--error)] hover:text-white border border-[var(--error)]/30',
  warning:
    'bg-[var(--warning-soft)] text-[var(--warning)] hover:bg-[var(--warning)] hover:text-[#09090F] border border-[var(--warning)]/35',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'h-7 px-2.5 text-[12px] gap-1.5 rounded-md',
  md: 'h-8.5 px-3 text-[12.5px] gap-1.5 rounded-lg',
  lg: 'h-10 px-4 text-[13px] gap-2 rounded-lg',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  fullWidth = false,
  className = '',
  type = 'button',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center font-medium transition-ui whitespace-nowrap select-none ${variantClasses[variant]} ${sizeClasses[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Card({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-xl bg-[var(--bg-secondary)] border border-[var(--border)] ${className}`}
    >
      {children}
    </div>
  );
}

export function StatusPill({ status }: { status: AgentStatus }) {
  const styles: Record<AgentStatus, { dot: string; text: string; bg: string; label: string }> = {
    Idle: {
      dot: 'bg-[var(--text-3)]',
      text: 'text-[var(--text-2)]',
      bg: 'bg-[var(--bg-elevated)] border-[var(--border)]',
      label: 'Idle',
    },
    Running: {
      dot: 'bg-[var(--accent-2)] animate-pulse-slow',
      text: 'text-[var(--accent-2)]',
      bg: 'bg-[var(--accent-soft)] border-[var(--accent)]/35',
      label: 'Running',
    },
    Paused: {
      dot: 'bg-[var(--warning)]',
      text: 'text-[var(--warning)]',
      bg: 'bg-[var(--warning-soft)] border-[var(--warning)]/35',
      label: 'Paused',
    },
    AwaitingReview: {
      dot: 'bg-[var(--warning)]',
      text: 'text-[var(--warning)]',
      bg: 'bg-[var(--warning-soft)] border-[var(--warning)]/35',
      label: 'Review',
    },
    Error: {
      dot: 'bg-[var(--error)]',
      text: 'text-[var(--error)]',
      bg: 'bg-[var(--error-soft)] border-[var(--error)]/35',
      label: 'Error',
    },
    Completed: {
      dot: 'bg-[var(--success)]',
      text: 'text-[var(--success)]',
      bg: 'bg-[var(--success-soft)] border-[var(--success)]/35',
      label: 'Completed',
    },
  };

  const s = styles[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${s.bg} ${s.text}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  );
}

export function StatusDot({
  tone,
}: {
  tone: 'green' | 'amber' | 'red' | 'gray' | 'purple';
}) {
  const color = {
    green: 'bg-[var(--success)]',
    amber: 'bg-[var(--warning)]',
    red: 'bg-[var(--error)]',
    gray: 'bg-[var(--text-3)]',
    purple: 'bg-[var(--accent-2)]',
  }[tone];
  return <span className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${color}`} />;
}

interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  disabled = false,
}: {
  options: [SegmentedOption<T>, SegmentedOption<T>];
  value: T;
  onChange: (next: T) => void;
  disabled?: boolean;
}) {
  const activeIndex = options[0].value === value ? 0 : 1;
  return (
    <div
      role="tablist"
      className={`relative grid grid-cols-2 rounded-lg bg-[var(--bg)] border border-[var(--border)] p-0.5 ${disabled ? 'opacity-60' : ''}`}
    >
      <div
        aria-hidden="true"
        className="absolute top-0.5 bottom-0.5 w-[calc(50%-2px)] rounded-md bg-[var(--bg-elevated)] border border-[var(--border)] transition-ui"
        style={{
          transform: activeIndex === 0 ? 'translateX(2px)' : 'translateX(calc(100% + 2px))',
        }}
      />
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            disabled={disabled}
            onClick={() => onChange(opt.value)}
            className={`relative z-10 h-7 px-2 text-[12px] font-medium rounded-md transition-ui truncate ${
              active ? 'text-[var(--text)]' : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export function ProgressBar({
  value,
  max,
  tone = 'accent',
  className = '',
}: {
  value: number;
  max: number;
  tone?: 'accent' | 'warning' | 'success' | 'error';
  className?: string;
}) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  const fill = {
    accent: 'bg-[var(--accent)]',
    warning: 'bg-[var(--warning)]',
    success: 'bg-[var(--success)]',
    error: 'bg-[var(--error)]',
  }[tone];

  return (
    <div
      className={`h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)] ${className}`}
      role="progressbar"
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className={`h-full rounded-full transition-ui ${fill}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  description,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}) {
  return (
    <label
      className={`flex items-start justify-between gap-3 ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
    >
      <div className="min-w-0">
        <div className="text-[12.5px] font-medium text-[var(--text)]">{label}</div>
        {description ? (
          <div className="text-[11.5px] text-[var(--text-2)] mt-0.5">{description}</div>
        ) : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-ui ${
          checked
            ? 'bg-[var(--accent)] border-[var(--accent)]'
            : 'bg-[var(--bg-elevated)] border-[var(--border)]'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-ui ${
            checked ? 'translate-x-[18px]' : 'translate-x-[2px]'
          }`}
        />
      </button>
    </label>
  );
}

export function CollapsibleSection({
  title,
  open,
  onToggle,
  rightSlot,
  children,
  accentBorder,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  rightSlot?: ReactNode;
  children: ReactNode;
  accentBorder?: 'warning' | 'accent';
}) {
  const borderTop =
    accentBorder === 'warning'
      ? 'border-t-2 border-t-[var(--warning)]'
      : accentBorder === 'accent'
        ? 'border-t-2 border-t-[var(--accent)]'
        : '';

  return (
    <section
      className={`rounded-xl bg-[var(--bg-secondary)] border border-[var(--border)] overflow-hidden ${borderTop}`}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-[var(--bg-elevated)]/50 transition-ui"
      >
        <div className="flex items-center gap-2 min-w-0">
          <ChevronDown
            size={14}
            className={`shrink-0 text-[var(--text-2)] transition-ui ${open ? 'rotate-0' : '-rotate-90'}`}
          />
          <span className="text-[12px] font-semibold tracking-wide uppercase text-[var(--text-2)] truncate">
            {title}
          </span>
        </div>
        {rightSlot ? (
          <div
            onClick={(e) => e.stopPropagation()}
            className="shrink-0"
          >
            {rightSlot}
          </div>
        ) : null}
      </button>
      {open ? <div className="px-3 pb-3 pt-0.5 animate-fade-in">{children}</div> : null}
    </section>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer: ReactNode;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
    >
      <div className="w-full max-w-[380px] rounded-xl bg-[var(--bg-secondary)] border border-[var(--border)] overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border)]">
          <h2 id="modal-title" className="text-[13.5px] font-semibold text-[var(--text)]">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-md p-1 text-[var(--text-2)] hover:text-[var(--text)] hover:bg-[var(--bg-elevated)] transition-ui"
          >
            <X size={15} />
          </button>
        </div>
        <div className="p-4 text-[12.5px] text-[var(--text-2)]">{children}</div>
        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-[var(--border)] bg-[var(--bg)]/50">
          {footer}
        </div>
      </div>
    </div>
  );
}

export function Badge({
  children,
  tone = 'neutral',
}: {
  children: ReactNode;
  tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'error';
}) {
  const cls = {
    neutral: 'bg-[var(--bg-elevated)] text-[var(--text-2)] border-[var(--border)]',
    accent: 'bg-[var(--accent-soft)] text-[var(--accent-2)] border-[var(--accent)]/35',
    success: 'bg-[var(--success-soft)] text-[var(--success)] border-[var(--success)]/35',
    warning: 'bg-[var(--warning-soft)] text-[var(--warning)] border-[var(--warning)]/35',
    error: 'bg-[var(--error-soft)] text-[var(--error)] border-[var(--error)]/35',
  }[tone];

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] font-medium ${cls}`}
    >
      {children}
    </span>
  );
}
