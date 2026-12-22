import { TaskApiError, type TaskApiAuthHeaders } from './taskApi';
import type { BusinessContext, BusinessPrediction } from '../businessIntegration';

declare global {
  interface Window {
    /** Installed by the same-origin host before mounting the plugin. Tokens stay in host memory. */
    cbwHost?: {
      /** Stable user + organization scope; remount the plugin when this changes. */
      workspaceScope?: string;
      getAccessToken: () => string | null | Promise<string | null>;
      refreshAccessToken?: () => string | null | Promise<string | null>;
      onAuthenticationRequired?: () => void;
      /** Pinned business scope; remount on project, stage, baseline or target changes. */
      businessContext?: BusinessContext;
      archiveBusinessResult?: (prediction: BusinessPrediction) => Promise<{ idempotencyKey: string; archiveId: string }>;
    };
  }
}

export async function hostAuthHeaders(refresh = false): Promise<TaskApiAuthHeaders> {
  const host = window.cbwHost;
  if (!host) return {};
  const token = await (refresh && host.refreshAccessToken ? host.refreshAccessToken() : host.getAccessToken());
  if (!token || /[\r\n]/.test(token)) {
    host.onAuthenticationRequired?.();
    throw new TaskApiError('请在主平台登录后重新运行。', { code: 'AUTHENTICATION_REQUIRED', status: 401 });
  }
  return { authorization: `Bearer ${token}` };
}
