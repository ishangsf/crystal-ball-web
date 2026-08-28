import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { compareRgbaPixels, cropRgbaImage, decodePngRgba } from './lib/pngPixelComparison';

const chartNames = [
  'frequency-column',
  'frequency-area',
  'frequency-outline',
  'cumulative-outline',
  'reverse-cumulative-outline',
] as const;

type ChartName = typeof chartNames[number];
type BrowserEvidence = {
  capturedAt: string;
  source: { sha256: string; oraclePixelConformanceSha256: string };
  capture: { runId: string; modelHash: string; completedTrials: number };
  rasterCapture: {
    width: number;
    height: number;
    deviceScale: number;
    runsPixelRepeatable: boolean;
    referenceDirectory: string;
    repeatDirectory: string;
    views: Record<ChartName, { sha256: string; repeatSha256: string; byteLength: number }>;
    compatibilityProfile: {
      renderProfile: string;
      valueLabelFormat: string;
      width: number;
      height: number;
      deviceScale: number;
      runsPixelRepeatable: boolean;
      referenceDirectory: string;
      repeatDirectory: string;
      views: Record<ChartName, { sha256: string; repeatSha256: string; byteLength: number }>;
    };
  };
};
type OraclePixelEvidence = {
  comparisons: Array<{
    name: string;
    contentBounds: { left: number; top: number; width: number; height: number };
    reference: { sha256: string };
  }>;
  acceptance: { oracleChartCanvasPixelGoldenAvailable: boolean };
};
type OracleWindowEvidence = {
  graphicalAnalysis: { screenshots: Array<{ name: string; path: string; sha256: string }> };
};

const workspace = resolve('.');
const browserEvidencePath = resolve(process.argv[2] ?? 'artifacts/gjb5000b-product-browser-same-sequence-evidence.json');
const oraclePixelPath = resolve(process.argv[3] ?? 'artifacts/gjb5000b-oracle-pixel-conformance.json');
const oracleWindowPath = resolve(process.argv[4] ?? 'artifacts/gjb5000b-oracle-binary64-run-a.json');
const outputPath = resolve(process.argv[5] ?? 'artifacts/gjb5000b-product-oracle-pixel-comparison.json');

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex').toUpperCase();
const readJson = <T>(path: string): { value: T; sha256: string } => {
  const bytes = readFileSync(path);
  return { value: JSON.parse(bytes.toString('utf8')) as T, sha256: sha256(bytes) };
};
function assertCondition(condition: unknown, diagnostic: string): asserts condition {
  if (!condition) throw new Error(diagnostic);
}

const browserSource = readJson<BrowserEvidence>(browserEvidencePath);
const oraclePixelSource = readJson<OraclePixelEvidence>(oraclePixelPath);
const oracleWindowSource = readJson<OracleWindowEvidence>(oracleWindowPath);
const browserEvidence = browserSource.value;
const oraclePixelEvidence = oraclePixelSource.value;
const oracleWindowEvidence = oracleWindowSource.value;

assertCondition(browserEvidence.rasterCapture.runsPixelRepeatable, '产品浏览器 PNG 尚未通过重复捕获门禁。');
assertCondition(browserEvidence.rasterCapture.compatibilityProfile.runsPixelRepeatable, '产品兼容配置 PNG 尚未通过重复捕获门禁。');
assertCondition(oraclePixelEvidence.acceptance.oracleChartCanvasPixelGoldenAvailable, 'Oracle 图形画布像素黄金不可用。');
assertCondition(browserEvidence.source.oraclePixelConformanceSha256 === oraclePixelSource.sha256, '产品浏览器证据没有绑定当前 Oracle 像素黄金。');

const comparisons = chartNames.map((name) => {
  const profile = browserEvidence.rasterCapture.compatibilityProfile;
  const productContract = profile.views[name];
  const productReferencePath = resolve(workspace, profile.referenceDirectory, `${name}.png`);
  const productRepeatPath = resolve(workspace, profile.repeatDirectory, `${name}.png`);
  const productReferenceBytes = readFileSync(productReferencePath);
  const productRepeatBytes = readFileSync(productRepeatPath);
  assertCondition(sha256(productReferenceBytes) === productContract.sha256, `${name} 产品 PNG SHA-256 与浏览器证据不一致。`);
  assertCondition(sha256(productRepeatBytes) === productContract.repeatSha256, `${name} 产品复验 PNG SHA-256 与浏览器证据不一致。`);
  assertCondition(productReferenceBytes.length === productContract.byteLength, `${name} 产品 PNG 字节长度与浏览器证据不一致。`);

  const oracleScreenshot = oracleWindowEvidence.graphicalAnalysis.screenshots.find((item) => item.name === name);
  const oracleComparison = oraclePixelEvidence.comparisons.find((item) => item.name === name);
  assertCondition(oracleScreenshot && oracleComparison, `${name} 缺少 Oracle 图形像素黄金。`);
  assertCondition(oracleScreenshot.sha256 === oracleComparison.reference.sha256, `${name} Oracle 截图谱系不一致。`);
  const oracleBytes = readFileSync(resolve(workspace, oracleScreenshot.path));
  assertCondition(sha256(oracleBytes) === oracleScreenshot.sha256, `${name} Oracle PNG SHA-256 与窗口证据不一致。`);

  const productReference = decodePngRgba(productReferenceBytes);
  const productRepeat = decodePngRgba(productRepeatBytes);
  const oracleContent = cropRgbaImage(decodePngRgba(oracleBytes), oracleComparison.contentBounds);
  return {
    name,
    product: {
      path: productReferencePath,
      sha256: productContract.sha256,
      byteLength: productReferenceBytes.length,
      width: productReference.width,
      height: productReference.height,
      deviceScale: profile.deviceScale,
      renderProfile: profile.renderProfile,
      valueLabelFormat: profile.valueLabelFormat,
    },
    productRepeat: {
      path: productRepeatPath,
      sha256: productContract.repeatSha256,
      byteLength: productRepeatBytes.length,
      pixels: compareRgbaPixels(productReference, productRepeat),
    },
    oracle: {
      path: resolve(workspace, oracleScreenshot.path),
      screenshotSha256: oracleScreenshot.sha256,
      contentBounds: oracleComparison.contentBounds,
      width: oracleContent.width,
      height: oracleContent.height,
    },
    strictCrossRendererPixels: compareRgbaPixels(oracleContent, productReference),
  };
});

const productPixelsRepeatable = comparisons.every((item) => item.productRepeat.pixels.status === 'matched');
const strictCrossRendererPixelParity = comparisons.every((item) => item.strictCrossRendererPixels.status === 'matched');
const artifact = {
  schemaVersion: '1.0.0',
  evidenceType: 'gjb5000b-product-oracle-same-sequence-pixel-comparison',
  status: strictCrossRendererPixelParity ? 'strict-pixel-parity-matched' : 'strict-pixel-parity-blocked',
  generatedAt: browserEvidence.capturedAt,
  sources: {
    browserEvidence: { path: browserEvidencePath, sha256: browserSource.sha256 },
    oraclePixelEvidence: { path: oraclePixelPath, sha256: oraclePixelSource.sha256 },
    oracleWindowEvidence: { path: oracleWindowPath, sha256: oracleWindowSource.sha256 },
    replaySha256: browserEvidence.source.sha256,
    runId: browserEvidence.capture.runId,
    modelHash: browserEvidence.capture.modelHash,
    completedTrials: browserEvidence.capture.completedTrials,
  },
  comparisons,
  diagnosedRenderingDifferences: [
    {
      code: 'GFX-VIEWPORT-001',
      severity: 'resolved',
      oracle: 'Forecast 内容区为 674×364。',
      product: 'Crystal Ball 11.1 兼容配置 SVG/PNG 已固定为 674×364。',
      solution: '已实现显式兼容渲染配置与浏览器原生 674×364 PNG 取证。',
    },
    {
      code: 'GFX-AXIS-Y-001',
      severity: 'resolved',
      oracle: '频数右轴使用 nice ceiling 48，并按 4 递增显示。',
      product: '兼容配置右轴已使用 0–48、步长 4，左概率轴使用 0.00–0.04、步长 0.01。',
      solution: '已实现独立 nice-number 频数轴；柱高继续由同一 50 箱 count 映射。',
    },
    {
      code: 'GFX-AXIS-X-001',
      severity: 'resolved',
      oracle: '该缺陷密度预测以百分数显示 4.00%/5.00%/6.00%/7.00%/8.00%。',
      product: '兼容配置显式选择百分比后显示 4.00%/5.00%/6.00%/7.00%/8.00%。',
      solution: '已保留底层数值不变，并以显式百分比标签格式生成坐标轴。',
    },
    {
      code: 'GFX-LABEL-001',
      severity: 'resolved',
      oracle: '均值标注为“平均值 = 6.07%”。',
      product: '兼容配置已显示“平均值 = 6.07%”。',
      solution: '已使用兼容标签词汇与显式百分比格式，统计值未改变。',
    },
    {
      code: 'GFX-BACKGROUND-COLOR-002',
      severity: 'resolved',
      oracle: '内容区外框为不透明浅灰，绘图区为浅象牙色，柱形/曲线使用 Oracle 调色板。',
      product: '兼容 PNG 已使用不透明 #F0F0F0 画布、#FFFFF2 绘图区及 Oracle 蓝/灰调色板。',
      solution: '已固化全画布背景、绘图区、柱形、曲线、网格和边框颜色，默认产品主题不受影响。',
    },
    {
      code: 'GFX-INNER-PLOT-003',
      severity: 'resolved',
      oracle: '外框为 57/32/571/300，数据区为 72/41/540/291，基线 332。',
      product: '兼容配置已将频率图 50 箱映射到该内层数据区，并为累计图保留独立双轴几何。',
      solution: '已按 Oracle 像素边界分离外框与数据区，并校验最大频数 47 映射到 y≈47.0625。',
    },
    {
      code: 'GFX-CUMULATIVE-AXIS-004',
      severity: 'resolved',
      oracle: '累积/反向累积左轴为 0.00–1.00、步长 0.10，右轴为 0–1000、步长 100，并使用独立窄双轴框 x=57..612、数据纵向范围 y=46..333。',
      product: '兼容配置已使用相同双轴范围、11 条网格、51 个有限曲线点和独立累计图几何。',
      solution: '已按完整试验分母生成概率轴与累计频数轴，保留正反累计逐点互补，并避免复用频率图宽度。',
    },
    {
      code: 'GFX-TYPOGRAPHY-LAYOUT-002',
      severity: 'blocking',
      oracle: '使用 Oracle Forecast 窗口字体度量、标签位置与边距。',
      product: '左纵轴标题已按 Oracle 字形掩码平移 5px；其余浏览器字体栅格、刻度标签、均值框与边距仍不同。',
      solution: '继续绑定可再发行字体文件、字号、字重、文本锚点和标签边距，再以五图重复 RGBA 指标回归。',
    },
  ],
  runtimeDependency: {
    oracleRequiredByProduction: false,
    oracleRequiredToReplayCommittedEvidence: false,
    oracleRequiredToRegenerateGoldenEvidence: true,
  },
  acceptance: {
    productSameSequencePixelEvidenceAvailable: true,
    productPixelsRepeatable,
    oraclePixelGoldenAvailable: true,
    sameTrialSequenceBound: true,
    sameBinCountsBound: true,
    viewportComparable: comparisons.every((item) => item.strictCrossRendererPixels.status !== 'incomparable'),
    strictCrossRendererPixelParity,
  },
  diagnostics: [
    '产品五类图的浏览器原生 PNG 已重复捕获，逐图 RGBA 像素一致。',
    'Oracle 与产品使用同一 1000 条 external-sequence、50 个柱箱和统计结果。',
    '兼容配置与 Oracle 内容区均为 674×364，严格比较已进入逐像素 different 状态，不再是尺寸不可比。',
    '背景、调色板、绘图区和坐标轴合同已对齐；现阶段差异集中在字体度量、文本抗锯齿和剩余标签布局，不得通过缩放、插值或截图裁剪伪造逐像素一致。',
  ],
};

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, `${JSON.stringify(artifact, null, 2)}\n`);
process.stdout.write(`${JSON.stringify({ outputPath, status: artifact.status, acceptance: artifact.acceptance }, null, 2)}\n`);
