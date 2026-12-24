import { AuthenticationError, createAuthenticatorFromEnvironment } from './authentication';
import { closeAppServer, createAppServer } from './appServer';
import { JsonLineLogger } from './observability';
import { createTaskRuntime } from './taskRuntime';

const logger = new JsonLineLogger();

try {
  const host = process.env.CBW_API_HOST?.trim() || '0.0.0.0';
  const configuredPort = Number(process.env.CBW_API_PORT ?? 8787);
  const port = Number.isSafeInteger(configuredPort) && configuredPort > 0 && configuredPort < 65_536 ? configuredPort : 8787;
  const authenticator = await createAuthenticatorFromEnvironment(process.env);
  const runtime = await createTaskRuntime(process.env);
  const server = createAppServer({ runtime, authenticator, logger });
  server.listen(port, host, () => {
    logger.write({ time: new Date().toISOString(), level: '信息', event: 'service.started', message: `模型与历史记录 API 已监听 ${host}:${port}。` });
  });

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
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
      : '模型与历史记录 API 启动失败，请检查受控服务日志和部署配置。',
    errorCode: error instanceof AuthenticationError ? error.code : 'SERVICE_START_FAILED',
  });
  process.exitCode = 1;
}
