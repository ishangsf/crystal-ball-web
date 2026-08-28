import { AuthenticationError, createAuthenticatorFromEnvironment } from './authentication';
import { closeAppServer, createAppServer } from './appServer';
import { JsonLineLogger } from './observability';
import { createTaskRuntime } from './taskRuntime';
import { startWorkerLoop, type WorkerLoopHandle } from './workerLoop';

const logger = new JsonLineLogger();

try {
  const host = process.env.CBW_API_HOST?.trim() || '0.0.0.0';
  const configuredPort = Number(process.env.CBW_API_PORT ?? 8787);
  const port = Number.isSafeInteger(configuredPort) && configuredPort > 0 && configuredPort < 65_536 ? configuredPort : 8787;
  const authenticator = await createAuthenticatorFromEnvironment(process.env);
  const runtime = await createTaskRuntime(process.env);
  const server = createAppServer({ runtime, authenticator, logger });
  const workerLoop = parseWorkerEnabled(process.env)
    ? startWorkerLoop({
      workerId: process.env.CBW_WORKER_ID?.trim() || 'cbw-worker',
      pollIntervalMs: parsePositiveInteger(process.env.CBW_WORKER_POLL_MS, 1_000, 'CBW_WORKER_POLL_MS'),
      runOnce: runtime.runWorkerOnce,
      logger,
    })
    : undefined;

  server.listen(port, host, () => {
    logger.write({ time: new Date().toISOString(), level: '信息', event: 'service.started', message: `任务 API 已监听 ${host}:${port}。${workerLoop ? '后台计算工作节点已启用。' : '后台计算工作节点已禁用。'}` });
  });

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    await stopWorkerLoop(workerLoop);
    await closeAppServer(server, runtime);
  };

  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());
} catch (error) {
  logger.write({
    time: new Date().toISOString(),
    level: '错误',
    event: 'service.start.failed',
    message: error instanceof AuthenticationError && error.code === 'AUTHENTICATION_CONFIGURATION_INVALID'
      ? error.message
      : '任务 API 启动失败，请检查受控服务日志和部署配置。',
    errorCode: error instanceof AuthenticationError ? error.code : 'SERVICE_START_FAILED',
  });
  process.exitCode = 1;
}

function parseWorkerEnabled(environment: NodeJS.ProcessEnv): boolean {
  const value = environment.CBW_WORKER_ENABLED?.trim().toLowerCase();
  if (value === undefined || value === '') return true;
  if (value === '1' || value === 'true' || value === 'yes') return true;
  if (value === '0' || value === 'false' || value === 'no') return false;
  throw new Error('CBW_WORKER_ENABLED 只能是 true 或 false。');
}

function parsePositiveInteger(value: string | undefined, fallback: number, field: string): number {
  if (value === undefined || value.trim() === '') return fallback;
  if (!/^\d+$/.test(value.trim())) throw new Error(`${field} 必须是大于 0 的整数。`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw new Error(`${field} 必须是大于 0 的安全整数。`);
  return parsed;
}

async function stopWorkerLoop(workerLoop: WorkerLoopHandle | undefined): Promise<void> {
  if (workerLoop) await workerLoop.stop();
}
