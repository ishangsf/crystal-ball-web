import { once } from 'node:events';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative as relativePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { TrustedHeaderAuthenticator } from '../server/authentication';
import { closeAppServer, createAppServer } from '../server/appServer';
import { createTaskRuntime, type TaskRuntime } from '../server/taskRuntime';

const rootPath = fileURLToPath(new URL('../', import.meta.url));
const readRootFile = (pathOrRelativePath: string): string => readFileSync(
  isAbsolute(pathOrRelativePath)
    ? pathOrRelativePath
    : fileURLToPath(new URL(`../${pathOrRelativePath}`, import.meta.url)),
  'utf8',
);
const packageJson = JSON.parse(readRootFile('package.json')) as {
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};

const openServers: Array<{ server: ReturnType<typeof createAppServer>; runtime: TaskRuntime }> = [];

afterEach(async () => {
  await Promise.all(openServers.splice(0).map(({ server, runtime }) => closeAppServer(server, runtime)));
});

async function startProbeServer(runtime?: TaskRuntime) {
  const actualRuntime = runtime ?? await createTaskRuntime({});
  const server = createAppServer({
    runtime: actualRuntime,
    authenticator: new TrustedHeaderAuthenticator(),
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  openServers.push({ server, runtime: actualRuntime });
  const address = server.address() as AddressInfo;
  return `http://127.0.0.1:${address.port}`;
}

describe('国产化发布绑定与健康探针门禁', () => {
  it('Vite、API 启动脚本和 API 默认监听地址均绑定 0.0.0.0', () => {
    expect(packageJson.scripts).toMatchObject({
      dev: expect.stringContaining('--host 0.0.0.0'),
      preview: expect.stringContaining('--host 0.0.0.0'),
      'dev:api': 'tsx server/dev.ts',
      'start:api': 'tsx server/index.ts',
    });

    const viteConfig = readRootFile('vite.config.ts');
    expect(viteConfig).toMatch(/server:\s*\{[^}]*host:\s*['"]0\.0\.0\.0['"]/s);
    expect(viteConfig).toMatch(/preview:\s*\{[^}]*host:\s*['"]0\.0\.0\.0['"]/s);

    const apiIndex = readRootFile('server/index.ts');
    expect(apiIndex).toMatch(/process\.env\.CBW_API_HOST\?\.trim\(\)\s*\|\|\s*['"]0\.0\.0\.0['"]/);
    expect(readRootFile('server/dev.ts')).toContain("await import('./index')");
  });

  it('健康、就绪和指标端点返回稳定的正式探针合同', async () => {
    const baseUrl = await startProbeServer();

    const health = await fetch(`${baseUrl}/health`);
    expect(health.status).toBe(200);
    expect(health.headers.get('content-type')).toContain('application/json');
    await expect(health.json()).resolves.toMatchObject({ status: 'healthy', apiVersion: 'v1' });

    const ready = await fetch(`${baseUrl}/ready`);
    expect(ready.status).toBe(200);
    await expect(ready.json()).resolves.toMatchObject({ status: 'ready', persistence: { status: 'healthy' } });

    const metrics = await fetch(`${baseUrl}/metrics`);
    expect(metrics.status).toBe(200);
    expect(metrics.headers.get('content-type')).toContain('text/plain');
    const metricsText = await metrics.text();
    expect(metricsText).toContain('# TYPE cbw_http_requests_total counter');
    expect(metricsText).toContain('# TYPE cbw_http_request_duration_milliseconds_sum counter');
    expect(metricsText).not.toContain('cbw_sse_connections');
  });

  it('持久化不可用时就绪端点返回 503 和诊断，而健康端点仍可用', async () => {
    const runtime = await createTaskRuntime({});
    const unhealthyRuntime: TaskRuntime = {
      ...runtime,
      getHealth: async () => ({
        ...(await runtime.getHealth()),
        status: 'unavailable',
        details: { durable: false, reason: 'release-gate-test' },
      }),
    };
    const baseUrl = await startProbeServer(unhealthyRuntime);

    const ready = await fetch(`${baseUrl}/ready`);
    expect(ready.status).toBe(503);
    await expect(ready.json()).resolves.toMatchObject({
      status: 'not-ready',
      persistence: { status: 'unavailable', details: { reason: 'release-gate-test' } },
    });

    const health = await fetch(`${baseUrl}/health`);
    expect(health.status).toBe(200);
  });
});

describe('国产化部署与许可证文档门禁', () => {
  it('部署文档覆盖国产 CPU/OS、Podman/Kubernetes/systemd、离线安装和探针', () => {
    const deployment = readRootFile('docs/DEPLOYMENT_CN.md');
    for (const term of [
      '海光', '兆芯', '鲲鹏', '飞腾', '银河麒麟', '统信 UOS', 'openEuler',
      'Podman', 'Kubernetes', 'KubeSphere', 'systemd', '离线', '0.0.0.0',
      '/health', '/ready', '/metrics', 'SBOM', '镜像签名', '漏洞扫描',
    ]) expect(deployment).toContain(term);
  });

  it('第三方许可证基线声明 SBOM/NOTICE、白名单、条件准入和未知许可证阻断', () => {
    const licenses = readRootFile('docs/THIRD_PARTY_LICENSES.md');
    for (const term of [
      'SBOM', 'NOTICE', '自动准入', '条件准入', '人工评审', '禁止',
      'AGPL', 'SSPL', '未知或无许可', '锁文件变化', '漏洞扫描',
    ]) expect(licenses).toContain(term);
    expect(existsSync(fileURLToPath(new URL('../pnpm-lock.yaml', import.meta.url)))).toBe(true);
    expect(packageJson.dependencies).toBeTruthy();
    expect(Object.keys(packageJson.dependencies ?? {})).toEqual(expect.arrayContaining([
      '@embedpdf/fonts-sc', 'fflate', 'lucide-react', 'react', 'react-dom', 'vite',
    ]));
  });

  it('正式发布输入必须包含可审计 SBOM 文件', () => {
    const sbomCandidates = [
      'sbom.json', 'sbom.cdx.json', 'sbom.spdx.json', 'artifacts/sbom.json',
      'artifacts/sbom.cdx.json', 'artifacts/sbom.spdx.json', 'dist/sbom.json',
    ];
    expect(
      sbomCandidates.filter((relativePath) => existsSync(fileURLToPath(new URL(`../${relativePath}`, import.meta.url)))),
      '缺少 CycloneDX/SPDX SBOM 交付物；仅在文档中声明 SBOM 不能作为正式发布证据。',
    ).not.toHaveLength(0);
  });

  it('直接运行时字体许可证必须进入白名单策略表', () => {
    const policySection = readRootFile('docs/THIRD_PARTY_LICENSES.md').split('## 当前锁文件审计')[0];
    expect(policySection, '运行时 @embedpdf/fonts-sc 使用 OFL-1.1，但许可证策略表未纳入该许可证。').toContain('OFL-1.1');
  });
});

const chineseTextPattern = /[\u4e00-\u9fff]/;
const technicalTextPattern = /^(?:R²|[A-Z][A-Z0-9]*(?:\([^)]*\))?|[A-Za-z]+(?:[A-Z][A-Za-z0-9]*)+|[A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+)*|C\d+)$/;

function visibleTextNodes(source: string): string[] {
  return [...source.matchAll(/>\s*([A-Za-z][^<>{}\r\n]*?)\s*</g)]
    .map((match) => match[1].trim())
    .filter((text) => text.length > 0 && !text.includes(')') && !text.includes('.') && !/[|?:=]/.test(text));
}

describe('生产界面中文文案与无演示结果入口门禁', () => {
  it('直接渲染的英文文本仅保留 Crystal Ball/技术标识，配置页面文案保持中文', () => {
    const violations: string[] = [];
    for (const file of findProductionFiles('src', /\.tsx$/)) {
      const displayPath = relativePath(rootPath, file).replaceAll('\\', '/');
      for (const text of visibleTextNodes(readRootFile(file))) {
        if (!chineseTextPattern.test(text) && text !== 'Crystal Ball' && !technicalTextPattern.test(text)) {
          violations.push(`${displayPath}: ${text}`);
        }
      }
    }
    expect(violations, '发现未本地化的用户可见文本').toEqual([]);
  });

  it('演示/mock/伪结果词只允许出现在明确阻断或否定诊断中', () => {
    const violations: string[] = [];
    for (const file of ['index.html', ...findProductionFiles('src', /\.(?:ts|tsx)$/), ...findProductionFiles('server', /\.ts$/)]) {
      const displayPath = relativePath(rootPath, file).replaceAll('\\', '/');
      const lines = readRootFile(file).split(/\r?\n/);
      lines.forEach((line, index) => {
        if (!/demo|mock|演示|伪造|静态示例|伪结果/i.test(line)) return;
        if (/className|placeholder|const placeholder|placeholders|data-testid|matchingTrialPairs/i.test(line)) {
          return;
        }
        if (!/(?:不|无|未|不能|避免|不得|禁止|不会|阻断|失败|缺少)/.test(line)) {
          violations.push(`${displayPath}:${index + 1}`);
        }
      });
    }
    expect(violations, '发现可能将演示或伪结果作为生产入口/文案的代码').toEqual([]);
  });
});

function findProductionFiles(relativeDirectory: string, extension: RegExp): string[] {
  const directory = fileURLToPath(new URL(`../${relativeDirectory}/`, import.meta.url));
  return requireDirectoryEntries(directory).flatMap((entry) => {
    const absolutePath = join(directory, entry.name);
    if (entry.isDirectory()) {
      return findProductionFiles(`${relativeDirectory}/${entry.name}`, extension);
    }
    return extension.test(entry.name) ? [absolutePath] : [];
  });
}

function requireDirectoryEntries(directory: string): ReturnType<typeof readdirSync> {
  return readdirSync(directory, { withFileTypes: true });
}
