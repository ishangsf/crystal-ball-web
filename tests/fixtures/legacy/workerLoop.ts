import type { TaskWorkerRunResult } from './index';
import type { StructuredLogger } from '../../../server/observability';

export type WorkerLoopOptions = {
  workerId: string;
  pollIntervalMs: number;
  runOnce: (workerId: string) => Promise<TaskWorkerRunResult>;
  logger: StructuredLogger;
  sleep?: (milliseconds: number) => Promise<void>;
};

export type WorkerLoopHandle = {
  stop(): Promise<void>;
};

/**
 * Runs one queue lease at a time. A failed cycle is isolated so a transient
 * executor or database error cannot silently terminate the API process.
 */
export function startWorkerLoop(options: WorkerLoopOptions): WorkerLoopHandle {
  assertWorkerLoopOptions(options);
  const sleep = options.sleep ?? defaultSleep;
  let stopped = false;
  let resolveDone: (() => void) | undefined;
  const done = new Promise<void>((resolve) => { resolveDone = resolve; });

  options.logger.write({
    time: new Date().toISOString(),
    level: '信息',
    event: 'worker.started',
    message: '计算工作节点已启动队列轮询。',
  });

  const loop = async () => {
    while (!stopped) {
      try {
        const result = await options.runOnce(options.workerId);
        if (result.status !== 'idle') {
          options.logger.write({
            time: new Date().toISOString(),
            level: result.status === 'failed' || result.status === 'lease-lost' ? '警告' : '信息',
            event: 'worker.cycle.completed',
            message: '计算工作节点完成一次队列任务处理。',
          });
        }
      } catch {
        options.logger.write({
          time: new Date().toISOString(),
          level: '警告',
          event: 'worker.cycle.failed',
          message: '计算工作节点轮询失败，将在下一轮重试。',
          errorCode: 'WORKER_CYCLE_FAILED',
        });
      }
      if (!stopped) await sleep(options.pollIntervalMs);
    }
    resolveDone?.();
  };

  void loop();
  return {
    stop: async () => {
      stopped = true;
      await done;
    },
  };
}

function assertWorkerLoopOptions(options: WorkerLoopOptions): void {
  if (!options.workerId.trim()) throw new Error('CBW_WORKER_ID 必须是非空字符串。');
  if (!Number.isSafeInteger(options.pollIntervalMs) || options.pollIntervalMs < 1) {
    throw new Error('CBW_WORKER_POLL_MS 必须是大于 0 的安全整数。');
  }
}

function defaultSleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
