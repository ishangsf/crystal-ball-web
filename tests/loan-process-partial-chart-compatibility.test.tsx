/** @vitest-environment jsdom */

import './setup';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import App from '../src/App';
import { parseOpenModelDocument } from '../src/model/openModel';

const REPLAY_PATH = 'artifacts/loan-process-oracle-external-sequence-replay.cbw.json';
const RENDERER_PATH = 'artifacts/loan-process-oracle-sequence-renderer-conformance.json';
const PROFILE = 'oracle-cb-11.1-forecast-content-841x406-v1';
const EVIDENCE_ID = 'EX-LOAN-PROCESS-GFX-BASELINE-MODEL-C26-1000-SEED-999-BELOW';
const EXPECTED_RENDERER_SHA256 = '72DAC3AC7111BB81BE3F79FFE1BDDB89E90E33A4FB1FB203B65D3B9A908F6D82';

afterEach(cleanup);

function rendererSha256(): string {
  if (!existsSync(RENDERER_PATH)) return 'A'.repeat(64);
  return createHash('sha256').update(readFileSync(RENDERER_PATH)).digest('hex').toUpperCase();
}

function partialCompatibility() {
  return {
    status: 'partial',
    reason: 'oracle-chart-endpoint-policy-unresolved',
    sourceEvidenceId: EVIDENCE_ID,
    rendererEvidenceSha256: rendererSha256(),
    layout: {
      version: '1.0.0',
      layoutProfileId: PROFILE,
      nativeContentCrop: { width: 841, height: 406 },
    },
    automaticDisplay: {
      standardDeviations: 2.8,
      includeMaximumCandidates: [false, true],
      renderingFallback: true,
    },
  } as const;
}

function loanWithPartial(): any {
  const raw = JSON.parse(readFileSync(REPLAY_PATH, 'utf8')) as any;
  const simulation = raw.results.simulation;
  delete simulation.oracleChartContract;
  simulation.chartCompatibility = partialCompatibility();
  return raw;
}

describe('Loan Process partial Oracle chart compatibility', () => {
  it('OpenModel 接受严格 partial schema 并保持往返深拷贝，旧 unbound/full 合同继续兼容', () => {
    const parsed = parseOpenModelDocument(JSON.stringify(loanWithPartial()));
    expect(rendererSha256()).toBe(EXPECTED_RENDERER_SHA256);
    expect(parsed.results.simulation?.oracleChartContract).toBeUndefined();
    expect(parsed.results.simulation?.chartCompatibility).toEqual(partialCompatibility());
    const second = parseOpenModelDocument(JSON.stringify(loanWithPartial()));
    (parsed.results.simulation!.chartCompatibility as any).layout.nativeContentCrop.width = 1;
    expect((second.results.simulation!.chartCompatibility as any).layout.nativeContentCrop.width).toBe(841);

    const legacyRaw = loanWithPartial();
    legacyRaw.results.simulation.chartCompatibility = { status: 'unbound', reason: 'oracle-chart-golden-missing' };
    const legacy = parseOpenModelDocument(JSON.stringify(legacyRaw));
    expect(legacy.results.simulation?.chartCompatibility).toEqual({ status: 'unbound', reason: 'oracle-chart-golden-missing' });
    const full = parseOpenModelDocument(readFileSync('artifacts/cell-phone-oracle-external-sequence-replay.cbw.json', 'utf8'));
    expect(full.results.simulation?.oracleChartContract?.version).toBe('1.1.0');
    expect(full.results.simulation?.chartCompatibility).toBeUndefined();
  });

  it('unknown key、SHA、profile/crop、候选顺序、fallback 与 full+partial 混用均失败闭合', () => {
    const mutations: Array<(raw: any) => void> = [
      (raw) => { raw.results.simulation.chartCompatibility.extra = true; },
      (raw) => { raw.results.simulation.chartCompatibility.rendererEvidenceSha256 = 'xyz'; },
      (raw) => { raw.results.simulation.chartCompatibility.sourceEvidenceId = ''; },
      (raw) => { raw.results.simulation.chartCompatibility.layout.version = '1.1.0'; },
      (raw) => { raw.results.simulation.chartCompatibility.layout.layoutProfileId = 'oracle-cb-11.1-forecast-content-708x385-v1'; },
      (raw) => { raw.results.simulation.chartCompatibility.layout.nativeContentCrop.width = 708; },
      (raw) => { raw.results.simulation.chartCompatibility.automaticDisplay.standardDeviations = 2.6; },
      (raw) => { raw.results.simulation.chartCompatibility.automaticDisplay.includeMaximumCandidates = [true, false]; },
      (raw) => { raw.results.simulation.chartCompatibility.automaticDisplay.includeMaximumCandidates = [false]; },
      (raw) => { raw.results.simulation.chartCompatibility.automaticDisplay.renderingFallback = false; },
      (raw) => { raw.results.simulation.oracleChartContract = JSON.parse(readFileSync('artifacts/cell-phone-oracle-external-sequence-replay.cbw.json', 'utf8')).results.simulation.oracleChartContract; },
    ];
    for (const mutate of mutations) {
      const raw = loanWithPartial();
      mutate(raw);
      expect(() => parseOpenModelDocument(JSON.stringify(raw))).toThrow(/chartCompatibility|图形|布局|端点|合同|Oracle external/);
    }
  });

  it('普通 simulation 不得夹带 partial Oracle 图形兼容合同', () => {
    const raw = loanWithPartial();
    delete raw.results.simulation.executionMode;
    delete raw.results.simulation.source;
    delete raw.results.simulation.mapping;
    expect(() => parseOpenModelDocument(JSON.stringify(raw))).toThrow(/普通仿真结果不得夹带.*chartCompatibility/);
  });

  it('App 导入后使用 841×406 partial layout，但明确不声明完整图形证据已绑定', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.upload(screen.getByLabelText('导入开放模型'), new File([JSON.stringify(loanWithPartial())], 'loan-partial.cbw.json', { type: 'application/json' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveValue('loan-process'));
    await user.click(screen.getByRole('button', { name: /查看图表/ }));
    const chart = screen.getByRole('dialog', { name: '图表' });
    await user.click(within(chart).getByRole('button', { name: '频数' }));
    const svg = chart.querySelector<SVGSVGElement>('svg.result-chart')!;
    expect(svg).toHaveAttribute('viewBox', '0 0 841 406');
    expect(svg).toHaveAttribute('data-view-box', '0 0 841 406');
    expect(svg).toHaveAttribute('data-bin-count', '50');
    expect(svg).toHaveAttribute('data-display-standard-deviations', '2.8');
    expect(svg).toHaveAttribute('data-oracle-chart-evidence-bound', 'false');
    expect(svg).toHaveAttribute('data-oracle-layout-evidence-bound', 'true');
    expect(svg).toHaveAttribute('data-oracle-chart-endpoint-status', 'unresolved');
    expect(svg).toHaveAttribute('data-oracle-chart-layout-profile', PROFILE);
    expect(svg).toHaveAttribute('data-oracle-native-crop-width', '841');
    expect(svg).toHaveAttribute('data-oracle-native-crop-height', '406');
    expect(svg).toHaveAttribute('data-rendering-fallback', 'true');
    expect(chart).toHaveTextContent('布局已绑定 · 端点策略待识别');
    expect(chart).not.toHaveTextContent('Oracle 回放 · 已绑定图形合同');
  });
});
