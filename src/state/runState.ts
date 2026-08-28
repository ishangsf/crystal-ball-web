import type { SamplingMethod, SimulationResult } from '../engine/types';
import type { SimulationStatus } from '../types';

export type RunLifecycleStatus = SimulationStatus | 'completed' | 'failed';

export type RunState = {
  status: RunLifecycleStatus;
  modelId: string | null;
  trial: number;
  requestedTrials: number;
  errors: number;
  seed: number | null;
  samplingMethod: SamplingMethod | null;
  engineVersion: string | null;
  result: SimulationResult | null;
  failureMessage: string | null;
  transitionError: string | null;
};

export type RunAction =
  | { type: 'start'; modelId: string; requestedTrials: number; seed: number; samplingMethod: SamplingMethod; engineVersion: string; completedTrials?: number; errors?: number; result?: SimulationResult | null }
  | { type: 'progress'; trial: number; errors?: number }
  | { type: 'pause' }
  | { type: 'continue' }
  | { type: 'stop'; result?: SimulationResult | null }
  | { type: 'complete'; result: SimulationResult }
  | { type: 'fail'; message: string; result?: SimulationResult | null }
  | { type: 'bind-result'; result: SimulationResult }
  | { type: 'restore-completed'; modelId: string; result: SimulationResult }
  | { type: 'reset' }
  | { type: 'clear-error' };

const transitionRules: Record<RunLifecycleStatus, RunLifecycleStatus[]> = {
  idle: ['running'],
  running: ['paused', 'stopped', 'completed', 'failed'],
  paused: ['running', 'stopped', 'completed', 'failed'],
  stopped: ['running', 'idle'],
  completed: ['running', 'idle'],
  failed: ['running', 'idle'],
};

const statusLabels: Record<RunLifecycleStatus, string> = {
  idle: '空闲',
  running: '运行中',
  paused: '已暂停',
  stopped: '已停止',
  completed: '已完成',
  failed: '失败',
};

export function createRunState(): RunState {
  return {
    status: 'idle',
    modelId: null,
    trial: 0,
    requestedTrials: 0,
    errors: 0,
    seed: null,
    samplingMethod: null,
    engineVersion: null,
    result: null,
    failureMessage: null,
    transitionError: null,
  };
}

const failTransition = (state: RunState, message: string): RunState => ({ ...state, transitionError: message });

const transition = (state: RunState, status: RunLifecycleStatus): RunState => {
  if (!transitionRules[state.status].includes(status)) {
    return failTransition(state, `不能从“${statusLabels[state.status]}”转换为“${statusLabels[status]}”。`);
  }
  return { ...state, status, transitionError: null };
};

export function getRunProgress(state: RunState): number {
  if (state.requestedTrials <= 0) return 0;
  return Math.min(1, Math.max(0, state.trial / state.requestedTrials));
}

const validateResult = (state: RunState, result: SimulationResult) => {
  if (state.modelId && result.modelId !== state.modelId) return '计算结果与当前模型不匹配。';
  if (result.completedTrials > result.requestedTrials) return '计算结果的完成试验数超过请求试验数。';
  if (result.completedTrials < 0 || result.requestedTrials <= 0) return '计算结果包含无效的试验数。';
  return null;
};

export function bindRunResult(state: RunState, result: SimulationResult): RunState {
  const error = validateResult(state, result);
  if (error) return failTransition(state, error);
  return {
    ...state,
    modelId: result.modelId,
    trial: result.completedTrials,
    requestedTrials: result.requestedTrials,
    errors: result.calculationErrors,
    seed: result.seed,
    samplingMethod: result.samplingMethod,
    engineVersion: result.engineVersion,
    result,
    transitionError: null,
  };
}

/** Binds only an already-audited persisted snapshot; it never upgrades an active run. */
function restoreCompletedResult(state: RunState, modelId: string, result: SimulationResult): RunState {
  if (state.status !== 'idle' && state.status !== 'stopped' && state.status !== 'completed') return failTransition(state, '仅空闲、已停止或已完成的任务可以恢复已完成结果。');
  if (!modelId.trim()) return failTransition(state, '恢复模型标识不能为空。');
  if (state.modelId && state.modelId !== modelId) return failTransition(state, '恢复模型与当前运行模型不匹配。');
  if (result.modelId !== modelId) return failTransition(state, '恢复结果与当前模型不匹配。');
  if (!Number.isSafeInteger(result.requestedTrials) || result.requestedTrials < 1
    || !Number.isSafeInteger(result.completedTrials) || result.completedTrials !== result.requestedTrials) {
    return failTransition(state, '恢复结果必须已完成全部请求试验。');
  }
  if (!Number.isSafeInteger(result.calculationErrors) || result.calculationErrors < 0 || result.calculationErrors > result.completedTrials) {
    return failTransition(state, '恢复结果包含无效的计算错误数。');
  }
  if (!Number.isSafeInteger(result.seed) || (result.samplingMethod !== 'monte-carlo' && result.samplingMethod !== 'latin-hypercube') || !result.engineVersion.trim()) {
    return failTransition(state, '恢复结果缺少有效的运行配置。');
  }
  return {
    ...state,
    status: 'completed',
    modelId: result.modelId,
    trial: result.completedTrials,
    requestedTrials: result.requestedTrials,
    errors: result.calculationErrors,
    seed: result.seed,
    samplingMethod: result.samplingMethod,
    engineVersion: result.engineVersion,
    result,
    failureMessage: null,
    transitionError: null,
  };
}

export function resetRunState<TDefinitions>(definitions: TDefinitions): { runState: RunState; definitions: TDefinitions } {
  return { runState: createRunState(), definitions };
}

export function runStateReducer(state: RunState, action: RunAction): RunState {
  switch (action.type) {
    case 'start': {
      if (!action.modelId.trim()) return failTransition(state, '运行模型标识不能为空。');
      if (!Number.isInteger(action.requestedTrials) || action.requestedTrials <= 0) {
        return failTransition(state, '请求试验数必须是大于 0 的整数。');
      }
      const completedTrials = action.completedTrials ?? 0;
      const errors = action.errors ?? 0;
      if (!Number.isInteger(completedTrials) || completedTrials < 0 || completedTrials > action.requestedTrials) {
        return failTransition(state, '初始完成试验数必须介于 0 与请求试验数之间。');
      }
      if (!Number.isInteger(errors) || errors < 0 || errors > completedTrials) {
        return failTransition(state, '初始错误数必须介于 0 与完成试验数之间。');
      }
      const started = transition(state, 'running');
      if (started.transitionError) return started;
      return {
        ...started,
        modelId: action.modelId,
        trial: completedTrials,
        requestedTrials: action.requestedTrials,
        errors,
        seed: Math.trunc(action.seed),
        samplingMethod: action.samplingMethod,
        engineVersion: action.engineVersion,
        result: action.result ?? null,
        failureMessage: null,
      };
    }
    case 'progress': {
      if (state.status !== 'running') return failTransition(state, '只有运行中的任务可以更新进度。');
      if (!Number.isInteger(action.trial) || action.trial < state.trial || action.trial > state.requestedTrials) {
        return failTransition(state, '试验进度必须递增且不能超过请求试验数。');
      }
      if (action.errors !== undefined && (!Number.isInteger(action.errors) || action.errors < 0)) {
        return failTransition(state, '错误数必须是非负整数。');
      }
      return { ...state, trial: action.trial, errors: action.errors ?? state.errors, transitionError: null };
    }
    case 'pause': return transition(state, 'paused');
    case 'continue': return transition(state, 'running');
    case 'stop': {
      const stopped = transition(state, 'stopped');
      if (stopped.transitionError || !action.result) return stopped;
      return bindRunResult(stopped, action.result);
    }
    case 'complete': {
      const completed = transition(state, 'completed');
      if (completed.transitionError) return completed;
      const bound = bindRunResult(completed, action.result);
      if (bound.transitionError) return bound;
      if (bound.trial !== bound.requestedTrials) return failTransition(state, '完成状态要求全部试验执行完毕。');
      return bound;
    }
    case 'fail': {
      if (!action.message.trim()) return failTransition(state, '失败原因不能为空。');
      const failed = transition(state, 'failed');
      if (failed.transitionError) return failed;
      const bound = action.result ? bindRunResult(failed, action.result) : failed;
      return bound.transitionError ? bound : { ...bound, failureMessage: action.message };
    }
    case 'bind-result': return bindRunResult(state, action.result);
    case 'restore-completed': return restoreCompletedResult(state, action.modelId, action.result);
    case 'reset': return createRunState();
    case 'clear-error': return { ...state, transitionError: null };
  }
}
