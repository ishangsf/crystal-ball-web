/** @vitest-environment jsdom */

import './setup';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { workbooks } from '../src/fixtures';
import { buildRuntimeModel } from '../src/model/runtimeModels';
import type { OracleConformanceMapping, OracleTrialMatrix } from '../src/engine/oracleConformance';

const graphical = JSON.parse(readFileSync(
  resolve(process.cwd(), 'artifacts/gjb5000b-oracle-gfx-run.json'),
  'utf8',
)) as {
  graphicalAnalysis: {
    worksheets: Array<{ rows: Array<{ rowOffset: number; values: unknown[] }> }>;
    screenshots: Array<{ path: string; source: string }>;
  };
};
const conformance = JSON.parse(readFileSync(
  resolve(process.cwd(), 'artifacts/gjb5000b-oracle-conformance.json'),
  'utf8',
)) as { trialMatrix: OracleTrialMatrix; mapping: OracleConformanceMapping };

afterEach(() => {
  cleanup();
  vi.doUnmock('../src/engine/simulation');
  vi.resetModules();
});

function numericGeometryIsFinite(svg: SVGSVGElement) {
  return Array.from(svg.querySelectorAll('*')).flatMap((element) =>
    ['x', 'y', 'x1', 'x2', 'y1', 'y2', 'width', 'height', 'points', 'd']
      .map((attribute) => element.getAttribute(attribute))
      .filter((value): value is string => Boolean(value)),
  ).every((value) => !/NaN|Infinity/.test(value));
}

describe('GJB 5000B Oracle 外部序列产品 SVG 机器几何门禁', () => {
  it('以 external-sequence 完成态渲染确定性 2.8σ SVG 几何，并与完整范围 Oracle Chart Bins/PNG 像素黄金保持隔离', async () => {
    // Import and execute the conformance replay before mocking App's timer-driven
    // simulation facade, so the replay itself continues to exercise the real core.
    const { runOracleConformanceReplay } = await import('../src/engine/oracleConformance');
    const workbook = workbooks.find((item) => item.id === 'gjb-defect-density-quantification');
    expect(workbook).toBeDefined();
    const runtime = buildRuntimeModel(workbook!, workbook!.cells);
    const replay = runOracleConformanceReplay(runtime, conformance.trialMatrix, conformance.mapping);
    expect(replay.simulation).toBeDefined();
    const simulationResult = replay.simulation!;

    vi.doMock('../src/engine/simulation', async () => {
      const actual = await vi.importActual<typeof import('../src/engine/simulation')>('../src/engine/simulation');
      return {
        ...actual,
        createSimulationRun: (model: typeof runtime) => ({
          model,
          requestedTrials: simulationResult.requestedTrials,
          completedTrials: 0,
          calculationErrors: 0,
          seed: simulationResult.seed,
          samplingMethod: simulationResult.samplingMethod,
          percentileDirection: simulationResult.percentileDirection,
          useSameRandomNumbers: simulationResult.runConfiguration?.useSameRandomNumbers ?? true,
        }),
        advanceSimulation: (run: { requestedTrials: number; completedTrials: number }) => {
          run.completedTrials = run.requestedTrials;
        },
        snapshotSimulation: () => structuredClone(simulationResult),
      };
    });
    const { default: App } = await import('../src/App');
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole('button', { name: /GJB 5000B 质量目标与缺陷密度量化/ }));
    await user.click(screen.getByRole('button', { name: '打开模型' }));
    await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
    const control = await screen.findByRole('dialog', { name: '水晶球控制面板' });
    await waitFor(() => expect(control).toHaveTextContent('计算完成'), { timeout: 8_000 });
    await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
    await user.click(screen.getByRole('button', { name: /查看图表/ }));
    const chart = screen.getByRole('dialog', { name: '图表' });
    await user.click(within(chart).getByRole('button', { name: '频数' }));

    const svg = within(chart).getByRole('img', { name: /预测 频数计算结果/ }) as unknown as SVGSVGElement;
    expect(svg).toHaveAttribute('data-result-origin', 'simulation');
    expect(svg).toHaveAttribute('data-evidence-provenance', 'product-derived');
    expect(svg).toHaveAttribute('data-chart-contract', 'simulation-forecast');
    expect(svg).toHaveAttribute('data-geometry-contract-version', 'distribution-svg-1.0.0');
    expect(svg).toHaveAttribute('data-render-profile', 'oracle-crystal-ball-11.1');
    expect(svg).toHaveAttribute('data-value-label-format', 'percentage');
    expect(svg).toHaveAttribute('data-render-data-source', 'oracle-external-replay');
    expect(svg).toHaveAttribute('data-oracle-replay-available', 'true');
    expect(svg).toHaveAttribute('data-view-box', '0 0 674 364');
    expect(svg).toHaveAttribute('data-plot-x', '72');
    expect(svg).toHaveAttribute('data-plot-y', '41');
    expect(svg).toHaveAttribute('data-plot-width', '540');
    expect(svg).toHaveAttribute('data-plot-height', '291');
    expect(svg).toHaveAttribute('data-plot-baseline', '332');
    expect(svg).toHaveAttribute('data-mean-marker-visible', 'true');
    const meanMarker = svg.querySelector<SVGGElement>('g.distribution-mean-marker')!;
    expect(meanMarker).not.toBeNull();
    expect(meanMarker.querySelector('line')).not.toBeNull();
    expect(meanMarker.querySelector('rect[data-mean-label-box="true"]')).not.toBeNull();
    expect(meanMarker.querySelector('text[data-mean-label-text="true"]')).toHaveTextContent('平均值 = 6.07%');
    const meanLabelGeometry = ['data-label-x', 'data-label-y', 'data-label-width', 'data-label-height'].map((name) => Number(meanMarker.getAttribute(name)));
    expect(meanLabelGeometry.every(Number.isFinite)).toBe(true);
    const [labelX, labelY, labelWidth, labelHeight] = meanLabelGeometry;
    expect(labelX).toBeGreaterThanOrEqual(72);
    expect(labelY).toBeGreaterThanOrEqual(41);
    expect(labelX + labelWidth).toBeLessThanOrEqual(612);
    expect(labelY + labelHeight).toBeLessThanOrEqual(332);
    expect(svg).toHaveAttribute('data-run-id', simulationResult.runId);
    expect(svg).toHaveAttribute('data-model-hash', simulationResult.modelHash);
    expect(svg).toHaveAttribute('data-result-version', simulationResult.resultVersion);
    expect(svg).toHaveAttribute('data-seed', '999');
    expect(svg).toHaveAttribute('data-requested-trials', '1000');
    expect(svg).toHaveAttribute('data-completed-trials', '1000');
    expect(svg).toHaveAttribute('data-calculation-errors', '0');
    expect(svg).toHaveAttribute('data-trial-index-status', 'provided');
    expect(svg).toHaveAttribute('data-trial-index-count', '1000');
    expect(svg).toHaveAttribute('data-bin-count', '50');
    expect(svg).toHaveAttribute('data-display-standard-deviations', '2.8');
    expect(svg).toHaveAttribute('data-displayed-trials', '997');
    expect(svg).toHaveAttribute('data-below-range', '3');
    expect(svg).toHaveAttribute('data-above-range', '0');
    expect(numericGeometryIsFinite(svg)).toBe(true);

    const bars = Array.from(svg.querySelectorAll<SVGRectElement>('rect.chart-bar'));
    const { buildDisplayDistributionView } = await import('../src/engine/statistics');
    const expectedFrequency = buildDisplayDistributionView(
      simulationResult.forecasts['gjb-dd-f1']!.values,
      'frequency',
      50,
      2.8,
    );
    expect(bars).toHaveLength(50);
    expect(bars.map((bar) => ({
      minimum: Number(bar.getAttribute('data-bin-minimum')),
      maximum: Number(bar.getAttribute('data-bin-maximum')),
      count: Number(bar.getAttribute('data-bin-count')),
    }))).toEqual(expectedFrequency.bins.map((bin) => ({ minimum: bin.minimum, maximum: bin.maximum, count: bin.count })));
    expect(bars.reduce((sum, bar) => sum + Number(bar.getAttribute('data-bin-count')), 0)).toBe(997);
    expect(bars.every((bar) => [
      'data-bin-index', 'data-bin-minimum', 'data-bin-maximum', 'data-bin-count', 'data-bin-probability',
      'data-bin-density', 'data-bin-value', 'data-point-x', 'data-point-y',
      'data-bar-x', 'data-bar-y', 'data-bar-width', 'data-bar-height',
    ].every((attribute) => Number.isFinite(Number(bar.getAttribute(attribute)))))).toBe(true);
    expect(bars.every((bar) => bar.getAttribute('x') === bar.getAttribute('data-bar-x')
      && bar.getAttribute('y') === bar.getAttribute('data-bar-y')
      && bar.getAttribute('width') === bar.getAttribute('data-bar-width')
      && bar.getAttribute('height') === bar.getAttribute('data-bar-height'))).toBe(true);
    const frequencyMetadata = Array.from(svg.querySelectorAll<SVGMetadataElement>('metadata.distribution-geometry-point'));
    expect(frequencyMetadata).toHaveLength(50);
    expect(frequencyMetadata.every((point, index) => point.getAttribute('data-point-kind') === 'bin-center'
      && Number(point.getAttribute('data-point-index')) === index
      && Number(point.getAttribute('data-bin-index')) === index
      && Number(point.getAttribute('data-point-count')) === Number(bars[index]!.getAttribute('data-bin-count'))
      && Number.isFinite(Number(point.getAttribute('data-point-x')))
      && Number.isFinite(Number(point.getAttribute('data-point-y'))))).toBe(true);

    await user.click(within(chart).getByRole('button', { name: '累积' }));
    const cumulativeSvg = within(chart).getByRole('img', { name: /预测 累积计算结果/ }) as unknown as SVGSVGElement;
    expect(cumulativeSvg).toHaveAttribute('data-render-profile', 'oracle-crystal-ball-11.1');
    expect(cumulativeSvg).toHaveAttribute('data-value-label-format', 'percentage');
    expect(cumulativeSvg).toHaveAttribute('data-render-data-source', 'oracle-external-replay');
    expect(cumulativeSvg).toHaveAttribute('data-oracle-replay-available', 'true');
    expect(cumulativeSvg).toHaveAttribute('data-view-box', '0 0 674 364');
    expect(cumulativeSvg).toHaveAttribute('data-plot-x', '72');
    expect(cumulativeSvg).toHaveAttribute('data-plot-y', '46');
    expect(cumulativeSvg).toHaveAttribute('data-plot-width', '540');
    expect(cumulativeSvg).toHaveAttribute('data-plot-height', '287');
    expect(cumulativeSvg).toHaveAttribute('data-plot-baseline', '333');
    const cumulativeLine = cumulativeSvg.querySelector('polyline.distribution-line')!;
    expect(cumulativeLine).toHaveAttribute('data-point-count', '51');
    expect(cumulativeSvg.querySelectorAll('metadata.distribution-geometry-point')).toHaveLength(51);
    const cumulativePoints = cumulativeLine.getAttribute('points')!
      .split(' ').map((point) => point.split(',').map(Number) as [number, number]);
    await user.click(within(chart).getByRole('button', { name: '反向累积' }));
    const reverseSvg = within(chart).getByRole('img', { name: /预测 反向累积计算结果/ }) as unknown as SVGSVGElement;
    const reverseLine = reverseSvg.querySelector('polyline.distribution-line')!;
    expect(reverseLine).toHaveAttribute('data-point-count', '51');
    expect(reverseSvg.querySelectorAll('metadata.distribution-geometry-point')).toHaveLength(51);
    const reversePoints = reverseLine.getAttribute('points')!
      .split(' ').map((point) => point.split(',').map(Number) as [number, number]);
    expect(cumulativePoints).toHaveLength(51);
    expect(reversePoints).toHaveLength(51);
    expect(cumulativePoints.flat().every(Number.isFinite)).toBe(true);
    expect(reversePoints.flat().every(Number.isFinite)).toBe(true);
    cumulativePoints.forEach(([x, y], index) => {
      expect(reversePoints[index]![0]).toBeCloseTo(x, 12);
      const cumulativeProbability = (333 - y) / 287;
      const reverseProbability = (333 - reversePoints[index]![1]) / 287;
      expect(cumulativeProbability + reverseProbability).toBeCloseTo(1, 12);
    });
    expect((333 - cumulativePoints[0]![1]) / 287).toBeCloseTo(3 / 1000, 12);
    expect((333 - cumulativePoints.at(-1)![1]) / 287).toBeCloseTo(1, 12);
    expect((333 - reversePoints[0]![1]) / 287).toBeCloseTo(997 / 1000, 12);
    expect((333 - reversePoints.at(-1)![1]) / 287).toBeCloseTo(0, 12);

    // Machine geometry is auditable product SVG. Oracle evidence is PNG only,
    // so this test intentionally does not compare DOM coordinates to screenshot pixels.
    expect(svg.outerHTML).not.toMatch(/oracle-gold|pixel-parity/i);
    expect(graphical.graphicalAnalysis).not.toHaveProperty('displayedBins');
    expect(graphical.graphicalAnalysis).not.toHaveProperty('svg');
    expect(graphical.graphicalAnalysis.screenshots.every((item) => item.path.endsWith('.png')
      && item.source.includes('Oracle Crystal Ball'))).toBe(true);
  });
});
