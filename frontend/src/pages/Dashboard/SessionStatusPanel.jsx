import React from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Database,
  FileStack,
  Sparkles,
} from 'lucide-react';

const ACTIVE_STATUSES = new Set(['queued', 'processing']);

const STATUS_META = {
  queued: {
    label: 'Queued',
    icon: Clock3,
    pillClass: 'border-amber-400/20 bg-amber-400/10 text-amber-200',
    progressClass: 'bg-amber-300',
  },
  processing: {
    label: 'Processing',
    icon: Activity,
    pillClass: 'border-cyan-400/20 bg-cyan-400/10 text-cyan-100',
    progressClass: 'bg-cyan-300',
  },
  completed: {
    label: 'Completed',
    icon: CheckCircle2,
    pillClass: 'border-emerald-400/20 bg-emerald-400/10 text-emerald-100',
    progressClass: 'bg-emerald-300',
  },
  failed: {
    label: 'Failed',
    icon: AlertTriangle,
    pillClass: 'border-red-400/20 bg-red-400/10 text-red-100',
    progressClass: 'bg-red-300',
  },
};

const STAGE_LABELS = {
  files_stored: 'Files stored',
  queued: 'Queued',
  worker_started: 'Worker started',
  classification: 'Classification',
  classification_reviewed: 'Profiled',
  extraction: 'Extraction',
  parsing: 'Parsing',
  parse_json_attempt: 'JSON parse',
  parse_tsv_retry: 'Retry TSV',
  parse_ast_retry: 'Retry AST',
  fallback_profile: 'Safe fallback',
  normalization: 'Normalization',
  fhir_generation: 'FHIR build',
  fhir_validation: 'FHIR check',
  persisting: 'Persisting',
  completed: 'Completed',
  failed: 'Failed',
};

const STAGE_FLOW = [
  'files_stored',
  'queued',
  'worker_started',
  'classification',
  'classification_reviewed',
  'extraction',
  'parsing',
  'parse_json_attempt',
  'parse_tsv_retry',
  'parse_ast_retry',
  'fallback_profile',
  'normalization',
  'fhir_generation',
  'fhir_validation',
  'persisting',
  'completed',
];

const formatTimeAgo = (value) => {
  if (!value) return 'Pending update';
  const date = new Date(value.endsWith('Z') ? value : `${value}Z`);
  const diffSeconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));

  if (diffSeconds < 60) return 'Just now';
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  return date.toLocaleDateString();
};

const formatDuration = (seconds) => {
  if (seconds == null || Number.isNaN(seconds)) return null;
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    const remainder = seconds % 60;
    return remainder > 0 ? `${minutes}m ${remainder}s` : `${minutes}m`;
  }
  const hours = Math.floor(minutes / 60);
  const minuteRemainder = minutes % 60;
  return minuteRemainder > 0 ? `${hours}h ${minuteRemainder}m` : `${hours}h`;
};

const parseTimestamp = (value) => {
  if (!value) return null;
  return new Date(value.endsWith('Z') ? value : `${value}Z`);
};

const getSessionSortScore = (session) => {
  if (session.status === 'processing') return 3;
  if (session.status === 'queued') return 2;
  if (session.status === 'failed') return 1;
  return 0;
};

const getStageLabel = (session) => {
  const history = Array.isArray(session.status_history) ? session.status_history : [];
  if (history.length > 0) {
    return history[history.length - 1].label || session.processing_stage || 'Awaiting worker';
  }
  if (!session.processing_stage) return 'Awaiting worker';
  return session.processing_stage
    .split('_')
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
};

const getVisibleHistory = (session) => {
  const history = Array.isArray(session.status_history) ? session.status_history : [];
  const collapsed = history.reduce((acc, item) => {
    if (acc.length === 0 || acc[acc.length - 1].stage !== item.stage) {
      acc.push(item);
      return acc;
    }
    acc[acc.length - 1] = item;
    return acc;
  }, []);
  return collapsed.slice(-5);
};

const getRetryCount = (session) => {
  const history = Array.isArray(session.status_history) ? session.status_history : [];
  return history.filter(item => String(item.stage || '').includes('retry')).length;
};

const getWorkerStartedAt = (session) => {
  const history = Array.isArray(session.status_history) ? session.status_history : [];
  const workerEvent = history.find(item => item.stage === 'worker_started');
  if (workerEvent?.timestamp) {
    return parseTimestamp(workerEvent.timestamp);
  }
  return parseTimestamp(session.created_at);
};

const getNextStageLabel = (session) => {
  if (session.status === 'completed') return 'Ready for review';
  if (session.status === 'failed') return 'Retry recommended';
  const currentIndex = STAGE_FLOW.indexOf(session.processing_stage);
  if (currentIndex < 0 || currentIndex === STAGE_FLOW.length - 1) return 'Processing';
  return STAGE_LABELS[STAGE_FLOW[currentIndex + 1]] || 'Processing';
};

const buildHeaderNarrative = (sessions) => {
  const activeSessions = sessions.filter(session => ACTIVE_STATUSES.has(session.status));
  const failedSessions = sessions.filter(session => session.status === 'failed');
  const completedSessions = sessions.filter(session => session.status === 'completed');
  const latestCompleted = [...completedSessions].sort((left, right) => {
    const leftTime = parseTimestamp(left.processing_completed_at || left.updated_at || left.created_at)?.getTime() || 0;
    const rightTime = parseTimestamp(right.processing_completed_at || right.updated_at || right.created_at)?.getTime() || 0;
    return rightTime - leftTime;
  })[0];

  if (failedSessions.length > 0) {
    return `${failedSessions.length} session${failedSessions.length === 1 ? ' needs' : 's need'} attention.${activeSessions.length > 0 ? ` ${activeSessions.length} still running.` : ''}`;
  }

  if (activeSessions.length > 0) {
    const lead = activeSessions[0];
    return `${activeSessions.length} session${activeSessions.length === 1 ? ' is' : 's are'} in progress. ${lead.patient_id} is currently at ${getStageLabel(lead).toLowerCase()}.`;
  }

  if (latestCompleted) {
    const duration = formatDuration(latestCompleted.processing_duration_seconds);
    return `All clear. The latest session finished${duration ? ` in ${duration}` : ''} and is ready for review.`;
  }

  return 'Waiting for the next upload session.';
};

const buildHeaderBadge = (sessions) => {
  const activeSessions = sessions.filter(session => ACTIVE_STATUSES.has(session.status));
  const failedSessions = sessions.filter(session => session.status === 'failed');
  if (failedSessions.length > 0) {
    return {
      label: `${failedSessions.length} needs attention`,
      className: 'border-red-400/20 bg-red-400/10 text-red-100',
    };
  }
  if (activeSessions.length > 0) {
    return {
      label: `${activeSessions.length} running now`,
      className: 'border-primary/20 bg-primary/10 text-primary',
    };
  }
  return {
    label: 'Ready for next upload',
    className: 'border-emerald-400/20 bg-emerald-400/10 text-emerald-100',
  };
};

const SessionStatusPanel = ({ sessions = [], loading = false }) => {
  const orderedSessions = [...sessions]
    .sort((left, right) => {
      const scoreDelta = getSessionSortScore(right) - getSessionSortScore(left);
      if (scoreDelta !== 0) return scoreDelta;

      const leftTime = new Date(left.updated_at || left.created_at || 0).getTime();
      const rightTime = new Date(right.updated_at || right.created_at || 0).getTime();
      return rightTime - leftTime;
    })
    .slice(0, 8);

  const activeCount = sessions.filter(session => ACTIVE_STATUSES.has(session.status)).length;
  const completedCount = sessions.filter(session => session.status === 'completed').length;
  const failedCount = sessions.filter(session => session.status === 'failed').length;
  const headerBadge = buildHeaderBadge(sessions);
  const headerNarrative = buildHeaderNarrative(sessions);

  return (
    <div className="glass-card rounded-3xl border border-white/5 bg-[radial-gradient(circle_at_top_left,rgba(98,255,183,0.08),transparent_55%),rgba(8,12,18,0.76)] flex flex-col overflow-hidden h-full min-h-0">
      <div className="px-6 py-5 border-b border-white/5 bg-white/5 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
        <div>
          <h3 className="font-semibold text-white flex items-center gap-2">
            <Database size={18} className="text-primary" />
            Session status
          </h3>
          <p className="text-sm text-muted-foreground mt-1">
            {headerNarrative}
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs flex-wrap">
          <span className={`rounded-full border px-3 py-1.5 whitespace-nowrap ${headerBadge.className}`}>
            {headerBadge.label}
          </span>
          {completedCount > 1 && activeCount === 0 && failedCount === 0 && (
            <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-white whitespace-nowrap">
              {completedCount} recent completion{completedCount === 1 ? '' : 's'}
            </span>
          )}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-auto p-4 custom-scrollbar">
        {loading && orderedSessions.length === 0 ? (
          <div className="h-full flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <Activity size={16} className="animate-spin" />
            Loading session status...
          </div>
        ) : orderedSessions.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center text-muted-foreground/60 gap-3 px-8">
            <Database size={40} className="text-primary/40" />
            <p>No upload sessions yet. New sessions will appear here with live progress updates.</p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {orderedSessions.map((session) => {
              const meta = STATUS_META[session.status] || STATUS_META.processing;
              const StatusIcon = meta.icon;
              const progress = Math.max(0, Math.min(session.progress_percent ?? 0, 100));
              const timestamp = session.updated_at || session.created_at;
              const visibleHistory = getVisibleHistory(session);
              const stageLabel = getStageLabel(session);
              const retryCount = getRetryCount(session);
              const durationLabel = formatDuration(session.processing_duration_seconds);
              const startedAt = getWorkerStartedAt(session);
              const liveDurationSeconds = startedAt
                ? Math.max(
                    1,
                    Math.floor((Date.now() - startedAt.getTime()) / 1000),
                  )
                : null;
              const runtimeLabel = durationLabel || formatDuration(liveDurationSeconds);
              const nextStageLabel = getNextStageLabel(session);
              const compactHistory = visibleHistory.slice(-4);

              return (
                <div
                  key={session.id}
                  className="rounded-2xl border border-white/8 bg-black/25 px-4 py-2.5 shadow-[0_16px_36px_rgba(0,0,0,0.14)]"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                        <span className="rounded-full border border-primary/20 bg-primary/10 px-2.5 py-1 text-[11px] font-mono text-primary">
                          {session.patient_id}
                        </span>
                        <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] ${meta.pillClass}`}>
                          <StatusIcon size={12} className={session.status === 'processing' ? 'animate-spin' : ''} />
                          {meta.label}
                        </span>
                        {retryCount > 0 && (
                          <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-muted-foreground">
                            {retryCount} retr{retryCount === 1 ? 'y' : 'ies'}
                          </span>
                        )}
                        <span className="text-xs text-muted-foreground truncate">
                          {session.status === 'processing' || session.status === 'queued'
                            ? `Now: ${stageLabel}`
                            : stageLabel}
                        </span>
                      </div>

                      <div className="mt-1.5 flex items-center gap-3 min-w-0">
                        <h4 className="text-sm font-semibold text-white truncate min-w-0">
                          {session.filename || 'Unnamed session'}
                        </h4>
                        <span className="text-xs text-muted-foreground shrink-0">
                          {formatTimeAgo(timestamp)}
                        </span>
                      </div>

                      <p className="mt-1 text-sm text-muted-foreground leading-snug line-clamp-1">
                        {session.status_message || session.error_message || 'Waiting for the next status update.'}
                      </p>
                    </div>

                    <div className="shrink-0 text-right min-w-[120px]">
                      <div className="text-lg font-semibold text-white leading-none">{progress}%</div>
                      <div className="mt-1 text-[11px] text-muted-foreground">
                        {session.status === 'completed'
                          ? `Finished in ${runtimeLabel || 'n/a'}`
                          : session.status === 'failed'
                            ? `Ended after ${runtimeLabel || 'n/a'}`
                            : `Running for ${runtimeLabel || 'n/a'}`}
                      </div>
                    </div>
                  </div>

                  <div className="mt-2 h-1.5 rounded-full bg-white/6 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${meta.progressClass}`}
                      style={{ width: `${progress}%` }}
                    />
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1 overflow-hidden">
                      <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto whitespace-nowrap pr-2 custom-scrollbar">
                        {compactHistory.map((item, index) => {
                          const isCurrent = index === compactHistory.length - 1;
                          const isFailed = item.status === 'failed';
                          const chipClass = isFailed
                            ? 'border-red-400/20 bg-red-400/10 text-red-100'
                            : isCurrent
                              ? 'border-primary/30 bg-primary/10 text-primary'
                              : 'border-white/10 bg-white/5 text-muted-foreground';

                          return (
                            <span
                              key={`${session.id}-${item.stage}-${index}`}
                              className={`rounded-full border px-2 py-0.5 text-[11px] ${chipClass}`}
                              title={item.status_message}
                            >
                              {item.label}
                            </span>
                          );
                        })}
                      </div>

                      {(session.status === 'processing' || session.status === 'queued') && (
                        <div className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
                          <Sparkles size={11} className="text-primary" />
                          Next: {nextStageLabel}
                        </div>
                      )}
                    </div>

                    <div className="inline-flex items-center gap-3 text-xs text-muted-foreground shrink-0">
                      <span>{visibleHistory.length} step{visibleHistory.length === 1 ? '' : 's'}</span>
                      <span className="inline-flex items-center gap-1">
                        <FileStack size={12} />
                        {session.session_file_count || 1}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default SessionStatusPanel;
