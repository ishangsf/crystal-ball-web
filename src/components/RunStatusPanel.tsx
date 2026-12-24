import { Activity, Check, ChevronDown, CircleAlert, Clock3, Link2, Pause, Play, RotateCcw, Settings, Square, StepForward } from 'lucide-react';
import { type ReactNode, useMemo } from 'react';
import './RunStatusPanel.css';

export type RunStatus = 'queued' | 'running' | 'paused' | 'stopped' | 'completed' | 'failed';

export type RunStatusPanelProps = {
  status: RunStatus;
  trial: number;
  requestedTrials: number;
  errors: number;
  seed: string | number;
  samplingMethod: string;
  engineVersion: string;
  actions?: {
    primary: RunStatusAction;
    singleStep: RunStatusAction;
    stop: RunStatusAction;
    reset: RunStatusAction;
  };
  metrics?: readonly RunStatusMetric[];
  moreOpen?: boolean;
  onMoreToggle?: () => void;
  onOpenPreferences?: () => void;
};

export type RunStatusAction = {
  label: string;
  onClick: () => void;
  disabled?: boolean;
};

export type RunStatusMetric = {
  label: string;
  value: ReactNode;
};

const statusLabels: Record<RunStatus, string> = {
  queued: '就绪',
  running: '运行中',
  paused: '已暂停 / 单步',
  stopped: '已停止',
  completed: '计算完成',
  failed: '失败',
};

const statusDescriptions: Record<RunStatus, string> = {
  queued: '可在当前浏览器开始计算。',
  running: '任务正在执行。',
  paused: '任务已暂停，可继续运行。',
  stopped: '任务已停止，保留当前进度。',
  completed: '任务已完成请求的试验数。',
  failed: '任务执行失败，请查看错误数和日志。',
};

const statusHints: Record<RunStatus, string> = {
  queued: '就绪',
  running: '计算中',
  paused: '已暂停 / 单步',
  stopped: '已停止',
  completed: '计算完成',
  failed: '执行失败',
};

const clampProgress = (trial: number, requestedTrials: number) => {
  if (!Number.isFinite(trial) || !Number.isFinite(requestedTrials) || requestedTrials <= 0) return 0;
  return Math.min(100, Math.max(0, (trial / requestedTrials) * 100));
};

const formatCount = (value: number) => (Number.isFinite(value) ? Math.max(0, value).toLocaleString('en-US') : '—');

const statusIcon = (status: RunStatus) => {
  switch (status) {
    case 'completed':
      return <Check size={42} strokeWidth={2.8} />;
    case 'running':
      return <Activity size={38} strokeWidth={2.5} />;
    case 'paused':
      return <Pause size={36} strokeWidth={2.5} />;
    case 'stopped':
      return <Square size={32} strokeWidth={2.5} />;
    case 'failed':
      return <CircleAlert size={38} strokeWidth={2.4} />;
    case 'queued':
    default:
      return <Clock3 size={36} strokeWidth={2.4} />;
  }
};

export function RunStatusPanel({
  status,
  trial,
  requestedTrials,
  errors,
  seed,
  samplingMethod,
  engineVersion,
  actions,
  metrics,
  moreOpen = false,
  onMoreToggle,
  onOpenPreferences,
}: RunStatusPanelProps) {
  const progress = useMemo(() => clampProgress(trial, requestedTrials), [trial, requestedTrials]);
  const progressText = requestedTrials > 0
    ? `${formatCount(trial)} / ${formatCount(requestedTrials)}`
    : '未设置目标试验数';
  const progressLabel = requestedTrials > 0
    ? `试验进度 ${Math.round(progress)}%，${progressText}`
    : '试验进度，未设置目标试验数';
  const seedText = String(seed).trim() || '—';
  const hasEnhancedDetails = Boolean(metrics);

  return (
    <section className="cb-run-status" aria-label="运行状态面板">
      <header className="cb-run-status__header">
        <div className="cb-run-status__hero">
          <span className={`cb-run-status__status-mark cb-run-status__status-mark--${status}`} aria-hidden="true">
            {statusIcon(status)}
          </span>
          <div className="cb-run-status__hero-copy">
            <h2>{statusLabels[status]}</h2>
            <p><span>种子值：{seedText}</span><span aria-hidden="true">·</span><span>结果：{progressText}</span></p>
          </div>
        </div>
        <div className="cb-run-status__header-meta">
          <div className={`cb-run-status__badge cb-run-status__badge--${status}`} role="status" aria-live="polite">
            <Link2 size={21} aria-hidden="true" />
            <strong>Seed: {seedText}</strong>
            <span className="cb-run-status__visually-hidden">{statusLabels[status]}</span>
          </div>
          {(status === 'paused' || status === 'completed') && <span className="cb-run-status__result-note cb-run-status__visually-hidden">计算结果 · 种子 {String(seed)}</span>}
        </div>
      </header>

      <div className="cb-run-status__summary" aria-live="polite">
        <strong className="cb-run-status__visually-hidden">{statusLabels[status]}</strong>
        <span className="cb-run-status__visually-hidden">{statusDescriptions[status]}</span>
        <span className="cb-run-status__state-hint cb-run-status__visually-hidden">{statusHints[status]}</span>
      </div>

      <section className="cb-run-status__progress" aria-label="试验进度">
        <div className="cb-run-status__progress-heading">
          <span>试验进度</span>
          <strong>{progressText}</strong>
        </div>
        <div
          className="cb-run-status__progress-track"
          role="progressbar"
          aria-label={progressLabel}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={requestedTrials > 0 ? Math.round(progress) : undefined}
          aria-valuetext={progressLabel}
        >
          <span style={{ width: `${progress}%` }} />
        </div>
        <span className="cb-run-status__progress-percent">{requestedTrials > 0 ? `${Math.round(progress)}%` : '—'}</span>
      </section>

      {hasEnhancedDetails ? (
        <dl className="cb-run-status__details cb-run-status__details--enhanced">
          <div><dt>运行状态</dt><dd>{statusLabels[status]}</dd></div>
          <div><dt>计算结果</dt><dd>{progressText}</dd></div>
          <div><dt>试验进度</dt><dd>{requestedTrials > 0 ? `${Math.round(progress)}%` : '—'}</dd></div>
          <div><dt>抽样方法</dt><dd>{samplingMethod.trim() || '—'}</dd></div>
          <div><dt>引擎版本</dt><dd>{engineVersion.trim() || '—'}</dd></div>
          <div><dt>随机种子</dt><dd>{seedText}</dd></div>
        </dl>
      ) : (
        <dl className="cb-run-status__details">
          <div>
            <dt>错误数</dt>
            <dd className={errors > 0 ? 'has-errors' : ''}>{formatCount(errors)}</dd>
          </div>
          <div>
            <dt>随机种子</dt>
            <dd>{seedText}</dd>
          </div>
          <div>
            <dt>抽样方法</dt>
            <dd>{samplingMethod.trim() || '—'}</dd>
          </div>
          <div>
            <dt>引擎版本</dt>
            <dd>{engineVersion.trim() || '—'}</dd>
          </div>
        </dl>
      )}

      {actions && (
        <div className="control-buttons" aria-label="运行控制">
          <button type="button" className="button button--primary" onClick={actions.primary.onClick} disabled={actions.primary.disabled}><Play size={21} aria-hidden="true" /> {actions.primary.label}</button>
          <button type="button" className="button" onClick={actions.singleStep.onClick} disabled={actions.singleStep.disabled}><StepForward size={21} aria-hidden="true" /> {actions.singleStep.label}</button>
          <button type="button" className="button" onClick={actions.stop.onClick} disabled={actions.stop.disabled}><Square size={19} aria-hidden="true" /> {actions.stop.label}</button>
          <button type="button" className="button" onClick={actions.reset.onClick} disabled={actions.reset.disabled}><RotateCcw size={21} aria-hidden="true" /> {actions.reset.label}</button>
        </div>
      )}

      {metrics && onMoreToggle && (
        <>
          <button type="button" className={`more-toggle${moreOpen ? ' is-open' : ''}`} aria-expanded={moreOpen} onClick={onMoreToggle}>
            <ChevronDown size={22} aria-hidden="true" />
            <span>更多统计</span>
          </button>
          {moreOpen && <div className="control-metrics" role="group" aria-label="更多统计">{metrics.map((metric) => <div key={metric.label}><span>{metric.label}</span><strong>{metric.value}</strong></div>)}</div>}
        </>
      )}

      {onOpenPreferences && (
        <div className="panel-footer-link">
          <button type="button" className="text-button" onClick={onOpenPreferences}><Settings size={22} aria-hidden="true" /> <span>运行偏好</span></button>
          <span className="cb-run-status__visually-hidden">分批计算 · 可复现种子</span>
          <ChevronDown size={22} aria-hidden="true" />
        </div>
      )}
    </section>
  );
}

export default RunStatusPanel;
