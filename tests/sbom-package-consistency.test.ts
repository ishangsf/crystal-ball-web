import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

type PackageManifest = {
  dependencies?: Record<string, string>;
};

type Sbom = {
  components?: Array<{ group?: string; name?: string; version?: string; 'bom-ref'?: string }>;
};

const root = process.cwd();
const readJson = <T>(file: string): T => JSON.parse(readFileSync(resolve(root, file), 'utf8')) as T;

describe('SBOM 与生产依赖版本一致性', () => {
  it('每个生产依赖都存在同版本 pkg:npm bom-ref，避免交付物漂移', () => {
    const manifest = readJson<PackageManifest>('package.json');
    const sbom = readJson<Sbom>('artifacts/sbom.json');
    const components = sbom.components ?? [];
    for (const [name, requested] of Object.entries(manifest.dependencies ?? {})) {
      const component = components.find((item) => `${item.group ? `${item.group}/` : ''}${item.name ?? ''}` === name);
      expect(component, `SBOM 缺少生产依赖 ${name}`).toBeDefined();
      expect(component?.version, `SBOM 中 ${name} 版本缺失`).toBeTruthy();
      expect(component?.['bom-ref'], `SBOM 中 ${name} 缺少 npm bom-ref`).toBe(`pkg:npm/${name}@${component?.version}`);
      expect(component?.version, `SBOM 中 ${name} 版本必须可追溯（声明：${requested}）`).toBeTruthy();
    }
  });
});
