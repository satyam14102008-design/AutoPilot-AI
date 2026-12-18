import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Download,
  Info,
  RotateCcw,
  Settings,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { LogEntry, LogLevel } from '@/lib/protocol';
import { formatTimeMono } from '@/lib/logger';
import { Badge, Button, Modal } from './ui';

type FilterKind = 'all' | 'success' | 'warning' | 'error';

const LEVEL_ICON: Record<LogLevel, typeof Info> = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: XCircle,
};

const LEVEL_COLOR: Record<LogLevel, string> = {
  info: 'text-[var(--text-2)]',
  success: 'text-[var(--success)]',
  warning: 'text-[var(--warning)]',
  error: 'text-[var(--error)]',
};

const LEVEL_BADGE: Record<LogLevel, 'neutral' | 'success' | 'warning' | 'error'> = {
  info: 'neutral',
  success: 'success',
  warning: 'warning',
  error: 'error',
};

export function ActivityTimeline({
  logs,
  limit,
  compact = false,
  onClear,
  onRetry,
  onOpenSettings,
}: {
  logs: LogEntry[];
  limit?: number;
  compact?: boolean;
  onClear?: () => void;
  onRetry?: () => void;
  onOpenSettings?: () => void;
}) {
  const [filter, setFilter] = useState<FilterKind>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = useMemo(() => {
    const base =
      filter === 'all' ? logs : logs.filter((entry) => entry.level === filter);
    return typeof limit === 'number' ? base.slice(0, limit) : base;
  }, [logs, filter, limit]);

  function handleExport() {
    const blob = new Blob([JSON.stringify(logs, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `autopilot-ai-logs-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-2.5">
      {!compact ? (
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1 rounded-lg bg-[var(--bg)] border border-[var(--border)] p-0.5">
            {(['all', 'success', 'warning', 'error'] as FilterKind[]).map((kind) => {
              const active = filter === kind;
              return (
                <button
                  key={kind}
                  type="button"
                  onClick={() => setFilter(kind)}
                  className={`px-2 py-1 text-[11px] font-medium rounded-md capitalize transition-ui ${
                    active
                      ? 'bg-[var(--bg-elevated)] text-[var(--text)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  {kind}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="ghost"
              disabled={logs.length === 0}
              onClick={handleExport}
              title="Export logs as JSON"
            >
              <Download size={13} />
              Export
            </Button>
            {onClear ? (
              <Button
                size="sm"
                variant="ghost"
                disabled={logs.length === 0}
                onClick={() => setConfirmClear(true)}
                title="Clear activity logs"
              >
                <Trash2 size={13} />
                Clear
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {filtered.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[var(--border)] px-3 py-6 text-center text-[12px] text-[var(--text-2)]">
          No activity yet
        </div>
      ) : (
        <div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] overflow-hidden">
          {filtered.map((entry) => {
            const Icon = LEVEL_ICON[entry.level];
            const expanded = expandedId === entry.id;
            const isKeyError =
              entry.level === 'error' &&
              entry.errorText?.toLowerCase().includes('key');

            return (
              <div key={entry.id} className="transition-ui">
                <button
                  type="button"
                  onClick={() => setExpandedId(expanded ? null : entry.id)}
                  className="w-full flex items-start gap-2.5 px-3 py-2 text-left hover:bg-[var(--bg-elevated)]/45 transition-ui"
                >
                  <Icon size={14} className={`mt-0.5 shrink-0 ${LEVEL_COLOR[entry.level]}`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10.5px] text-[var(--text-3)]">
                        {formatTimeMono(entry.timestamp)}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {typeof entry.latencyMs === 'number' ? (
                          <span className="font-mono text-[10.5px] text-[var(--text-3)]">
                            {entry.latencyMs}ms
                          </span>
                        ) : null}
                        <Badge tone={LEVEL_BADGE[entry.level]}>{entry.event}</Badge>
                        <ChevronDown
                          size={12}
                          className={`text-[var(--text-3)] transition-ui ${
                            expanded ? 'rotate-0' : '-rotate-90'
                          }`}
                        />
                      </div>
                    </div>
                    <p className="mt-0.5 text-[12px] text-[var(--text)] break-words">
                      {entry.description}
                    </p>
                  </div>
                </button>

                {expanded ? (
                  <div className="px-3 pb-2.5 pt-1 bg-[var(--bg)]/60 border-t border-[var(--border)]/60 space-y-2 animate-fade-in">
                    <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                      {entry.model ? (
                        <div>
                          <span className="text-[var(--text-3)]">Model: </span>
                          <span className="font-mono text-[var(--text)]">{entry.model}</span>
                        </div>
                      ) : null}
                      {typeof entry.latencyMs === 'number' ? (
                        <div>
                          <span className="text-[var(--text-3)]">Latency: </span>
                          <span className="font-mono text-[var(--text)]">{entry.latencyMs}ms</span>
                        </div>
                      ) : null}
                      {typeof entry.tokens === 'number' ? (
                        <div>
                          <span className="text-[var(--text-3)]">Tokens: </span>
                          <span className="font-mono text-[var(--text)]">{entry.tokens}</span>
                        </div>
                      ) : null}
                    </div>
                    {entry.details ? (
                      <pre className="rounded-md bg-[var(--bg-secondary)] border border-[var(--border)] p-2 text-[10.5px] font-mono text-[var(--text-2)] overflow-x-auto whitespace-pre-wrap break-all">
                        {JSON.stringify(entry.details, null, 2)}
                      </pre>
                    ) : null}
                    {entry.errorText ? (
                      <div className="rounded-md bg-[var(--error-soft)] border border-[var(--error)]/30 p-2 text-[11px] font-mono text-[var(--error)] break-words">
                        {entry.errorText}
                      </div>
                    ) : null}
                    {entry.level === 'error' ? (
                      <div className="flex items-center gap-1.5 pt-0.5">
                        {onRetry && !isKeyError ? (
                          <Button size="sm" variant="secondary" onClick={onRetry}>
                            <RotateCcw size={12} />
                            Retry
                          </Button>
                        ) : null}
                        {onOpenSettings ? (
                          <Button size="sm" variant="secondary" onClick={onOpenSettings}>
                            <Settings size={12} />
                            Fix in Settings
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={confirmClear}
        title="Clear activity logs?"
        onClose={() => setConfirmClear(false)}
        footer={
          <>
            <Button size="sm" variant="ghost" onClick={() => setConfirmClear(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                setConfirmClear(false);
                onClear?.();
              }}
            >
              Clear Logs
            </Button>
          </>
        }
      >
        This permanently deletes all recorded activity entries from local extension storage.
      </Modal>
    </div>
  );
}
