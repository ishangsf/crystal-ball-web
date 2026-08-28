import { readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(process.cwd(), 'deploy');
const read = (relative: string) => readFileSync(resolve(root, relative), 'utf8');

describe('国产化部署清单合同', () => {
  it('提供容器、Compose、Kubernetes 和 systemd 入口', () => {
    for (const relative of [
      'Containerfile',
      'Web.Containerfile',
      'compose.yaml',
      'static-server.mjs',
      'kubernetes/namespace.yaml',
      'kubernetes/api.yaml',
      'kubernetes/web.yaml',
      'systemd/cbw-api.service',
      'systemd/cbw-web.service',
    ]) {
      expect(statSync(resolve(root, relative)).isFile(), relative).toBe(true);
    }
  });

  it('生产模板强制 JWT、持久化和非 root 安全上下文', () => {
    const containerfile = read('Containerfile');
    const compose = read('compose.yaml');
    const api = read('kubernetes/api.yaml');
    const web = read('kubernetes/web.yaml');
    const systemd = `${read('systemd/cbw-api.service')}\n${read('systemd/cbw-web.service')}`;
    expect(compose).toContain('CBW_AUTH_MODE: jwt');
    expect(compose).toContain('CBW_DATABASE_URL: ${CBW_DATABASE_URL:?');
    expect(compose).toContain('CBW_REQUIRE_DURABLE_PERSISTENCE: "true"');
    expect(containerfile).toContain('pnpm install --frozen-lockfile');
    expect(containerfile).not.toContain('pnpm install --frozen-lockfile --prod');
    expect(compose).not.toContain('trusted-headers');
    expect(api).toContain('runAsNonRoot: true');
    expect(api).toContain("name: CBW_REQUIRE_DURABLE_PERSISTENCE, value: 'true'");
    expect(web).toContain('runAsNonRoot: true');
    expect(systemd).toContain('NoNewPrivileges=true');
    expect(systemd).not.toMatch(/CBW_DATABASE_URL=.*(?:password|secret)/i);
  });

  it('静态服务只接受 GET/HEAD，提供健康端点并禁止路径逃逸', () => {
    const source = read('static-server.mjs');
    expect(source).toContain("request.method !== 'GET' && request.method !== 'HEAD'");
    expect(source).toContain("request.url?.split('?')[0] === '/health'");
    expect(source).toContain('candidate.startsWith(`${root}${sep}`)');
    expect(source).toContain("filePath = join(root, 'index.html')");
  });
});
