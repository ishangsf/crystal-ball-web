import { executeMigrationJob, type MigrationJob } from './migrationJob';

self.onmessage = async (event: MessageEvent<MigrationJob>) => {
  try {
    self.postMessage(await executeMigrationJob(event.data));
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : '工作簿处理失败。' });
  }
};
