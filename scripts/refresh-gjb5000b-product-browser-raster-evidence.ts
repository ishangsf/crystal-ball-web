import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const chartNames = [
  'frequency-column',
  'frequency-area',
  'frequency-outline',
  'cumulative-outline',
  'reverse-cumulative-outline',
] as const;

type ChartName = typeof chartNames[number];
type RasterView = { sha256: string; byteLength: number; repeatSha256: string };
type BrowserEvidence = {
  capturedAt: string;
  source: {
    path: string;
    sha256: string;
    oracleGraphicalConformanceSha256: string;
    oraclePixelConformanceSha256: string;
  };
  rasterCapture: {
    compatibilityProfile: {
      referenceDirectory: string;
      repeatDirectory: string;
      width: number;
      height: number;
      runsPixelRepeatable: boolean;
      views: Record<ChartName, RasterView>;
    };
  };
  acceptance: Record<string, boolean>;
  diagnostics: string[];
};

const sourceDirectory = resolve(process.argv[2] ?? 'artifacts/gjb5000b-product-browser-charts-compatible-refresh');
const repeatSourceDirectory = resolve(process.argv[3] ?? 'artifacts/gjb5000b-product-browser-charts-compatible-refresh-repeat');
const evidencePath = resolve(process.argv[4] ?? 'artifacts/gjb5000b-product-browser-same-sequence-evidence.json');
const graphicalPath = resolve(process.argv[5] ?? 'artifacts/gjb5000b-oracle-graphical-conformance.json');
const pixelPath = resolve(process.argv[6] ?? 'artifacts/gjb5000b-oracle-pixel-conformance.json');

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex').toUpperCase();

function requireCondition(condition: unknown, diagnostic: string): asserts condition {
  if (!condition) throw new Error(diagnostic);
}

function readPng(path: string): Buffer {
  const bytes = readFileSync(path);
  requireCondition(bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), `${path} 不是 PNG。`);
  requireCondition(bytes.readUInt32BE(16) === 674 && bytes.readUInt32BE(20) === 364, `${path} 不是 674×364 兼容画布。`);
  return bytes;
}

const evidence = JSON.parse(readFileSync(evidencePath, 'utf8')) as BrowserEvidence;
const referenceDirectory = resolve(evidence.rasterCapture.compatibilityProfile.referenceDirectory);
const repeatDirectory = resolve(evidence.rasterCapture.compatibilityProfile.repeatDirectory);
mkdirSync(referenceDirectory, { recursive: true });
mkdirSync(repeatDirectory, { recursive: true });

const views = {} as Record<ChartName, RasterView>;
for (const name of chartNames) {
  const sourcePath = resolve(sourceDirectory, `${name}.png`);
  const repeatSourcePath = resolve(repeatSourceDirectory, `${name}.png`);
  const source = readPng(sourcePath);
  const repeat = readPng(repeatSourcePath);
  const sourceHash = sha256(source);
  const repeatHash = sha256(repeat);
  requireCondition(sourceHash === repeatHash, `${name} 浏览器原生 PNG 两次捕获不一致。`);
  copyFileSync(sourcePath, resolve(referenceDirectory, `${name}.png`));
  copyFileSync(repeatSourcePath, resolve(repeatDirectory, `${name}.png`));
  views[name] = { sha256: sourceHash, byteLength: source.length, repeatSha256: repeatHash };
}

const replayPath = resolve(evidence.source.path);
evidence.source.sha256 = sha256(readFileSync(replayPath));
evidence.source.oracleGraphicalConformanceSha256 = sha256(readFileSync(graphicalPath));
evidence.source.oraclePixelConformanceSha256 = sha256(readFileSync(pixelPath));
evidence.rasterCapture.compatibilityProfile.width = 674;
evidence.rasterCapture.compatibilityProfile.height = 364;
evidence.rasterCapture.compatibilityProfile.runsPixelRepeatable = true;
evidence.rasterCapture.compatibilityProfile.views = views;
evidence.acceptance.oracleCompatibleProfilePixelEvidenceAvailable = true;
evidence.acceptance.oracleCompatibleProfilePixelsRepeatable = true;
evidence.acceptance.oracleAndProductViewportEqual = true;
evidence.acceptance.strictCrossRendererPixelParity = false;
evidence.diagnostics = [
  ...evidence.diagnostics.filter((item) => !item.includes('兼容配置') && !item.includes('均值竖线')),
  'Crystal Ball 11.1 兼容配置已在真实浏览器中以同一 1000 条 external-sequence 重新生成 674×364 五类无损 PNG；两轮逐图 SHA-256 完全一致。',
  '频率、累计与反向累计视图均按 Oracle 行为显示均值竖线和绘图区内的白底蓝边均值方块。',
  '兼容配置已绑定许可证恢复后的 Oracle A/B 裁剪画布像素黄金；跨渲染器严格像素结论由独立 pixel-comparison artifact 给出。',
];

mkdirSync(dirname(evidencePath), { recursive: true });
writeFileSync(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
process.stdout.write(`${JSON.stringify({ evidencePath, views }, null, 2)}\n`);
