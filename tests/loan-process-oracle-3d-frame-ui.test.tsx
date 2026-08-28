/** @vitest-environment jsdom */

import './setup';
import { readFileSync } from 'node:fs';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import App from '../src/App';

const LOAN_REPLAY = 'artifacts/loan-process-oracle-external-sequence-replay.cbw.json';
const CELL_PHONE_REPLAY = 'artifacts/cell-phone-oracle-external-sequence-replay.cbw.json';

afterEach(cleanup);

async function openImportedReplay(path: string, modelId: string) {
  const user = userEvent.setup();
  render(<App />);
  await user.upload(screen.getByLabelText('导入开放模型'), new File([readFileSync(path, 'utf8')], 'oracle-replay.cbw.json', { type: 'application/json' }));
  await waitFor(() => expect(screen.getByRole('combobox', { name: '项目模型' })).toHaveValue(modelId));
  await user.click(screen.getByRole('button', { name: /查看图表/ }));
  const chart = screen.getByRole('dialog', { name: '图表' });
  await user.click(within(chart).getByRole('button', { name: '频数' }));
  return chart.querySelector<SVGSVGElement>('svg.result-chart')!;
}

describe('Loan Process Oracle 841×406 3D frame', () => {
  it('使用稳定 11px perspective frame，且 50 根柱均具有 front/top/right 三面', async () => {
    const svg = await openImportedReplay(LOAN_REPLAY, 'loan-process');
    expect(svg).toHaveAttribute('viewBox', '0 0 841 406');
    const outer = svg.querySelector('.oracle-content-frame')!;
    expect(outer).toHaveAttribute('x', '16');
    expect(outer).toHaveAttribute('y', '32');
    expect(outer).toHaveAttribute('width', '807');
    expect(outer).toHaveAttribute('height', '368');

    const frame = svg.querySelector('.oracle-distribution-3d-frame')!;
    expect(frame).toHaveAttribute('data-perspective-depth-x', '11');
    expect(frame).toHaveAttribute('data-perspective-depth-y', '-11');
    expect(frame.querySelector('.oracle-plot-wall--left')).toHaveAttribute('data-wall-points', '74,71 85,60 85,291 74,302');
    expect(frame.querySelector('.oracle-plot-wall--bottom')).toHaveAttribute('data-wall-points', '74,302 85,291 777,291 766,302');

    const bars = Array.from(svg.querySelectorAll<SVGGElement>('g.oracle-histogram-bar-3d'));
    expect(bars).toHaveLength(50);
    const faceFills: Array<{ front: string | null; top: string | null; right: string | null }> = [];
    const frontTopCoordinates: number[] = [];
    for (const bar of bars) {
      const front = bar.querySelector<SVGRectElement>('.oracle-histogram-bar-front');
      const top = bar.querySelector<SVGPolygonElement>('.oracle-histogram-bar-top');
      const right = bar.querySelector<SVGPolygonElement>('.oracle-histogram-bar-right');
      expect(front).not.toBeNull();
      expect(top).not.toBeNull();
      expect(right).not.toBeNull();
      frontTopCoordinates.push(Number(front!.getAttribute('y')));
      faceFills.push({
        front: front!.getAttribute('fill')?.toLowerCase() ?? null,
        top: top!.getAttribute('fill')?.toLowerCase() ?? null,
        right: right!.getAttribute('fill')?.toLowerCase() ?? null,
      });
      const coordinates = Array.from(bar.querySelectorAll('[data-points]'), (face) => face.getAttribute('data-points')!.split(/[ ,]/).map(Number)).flat();
      expect(coordinates.length).toBeGreaterThan(0);
      expect(coordinates.every(Number.isFinite)).toBe(true);
    }
    expect(frontTopCoordinates.every(Number.isFinite)).toBe(true);
    expect.soft(Math.min(...frontTopCoordinates)).toBeGreaterThanOrEqual(60);
    expect.soft(faceFills).toContainEqual({ front: '#1932eb', top: '#162cce', right: '#1326b1' });
    expect.soft(faceFills).toContainEqual({ front: '#fa8072', top: '#db7064', right: '#84443c' });
  });

  it('底部 boxed legend 与 Oracle title typography 使用可审计几何，不声明像素 parity', async () => {
    const svg = await openImportedReplay(LOAN_REPLAY, 'loan-process');
    const title = svg.querySelector('.distribution-profile-title')!;
    expect(title).toHaveTextContent('Cycle Time');
    expect(title).toHaveAttribute('x', '420.5');
    expect(title).toHaveAttribute('fill', '#000000');
    expect(title).toHaveAttribute('data-font-family', 'Arial');
    expect(title).toHaveAttribute('data-font-size', '16');
    expect(title).toHaveAttribute('data-font-weight', '700');

    const legend = svg.querySelector('.oracle-distribution-legend-box')!;
    expect(legend).toHaveAttribute('data-legend-x', '392');
    expect(legend).toHaveAttribute('data-legend-y', '364');
    expect(legend).toHaveAttribute('data-legend-width', '66');
    expect(legend).toHaveAttribute('data-legend-height', '24');
    const swatch = legend.querySelector('.oracle-distribution-legend-swatch')!;
    expect(swatch).toHaveAttribute('x', '400');
    expect(swatch).toHaveAttribute('y', '370');
    expect(swatch).toHaveAttribute('width', '13');
    expect(swatch).toHaveAttribute('height', '13');
    expect(swatch).toHaveAttribute('fill', '#1f3fea');
    expect(legend.querySelector('.oracle-distribution-legend-label')).toHaveTextContent('预测值');

    const unit = svg.querySelector('.distribution-unit-label')!;
    expect(unit).toHaveTextContent('hours');
    expect(unit).toHaveAttribute('x', '420.5');
    expect(unit).toHaveAttribute('text-anchor', 'middle');
    expect(svg.outerHTML).not.toMatch(/strict-pixel-parity|full-parity|oracle-pixel-gold/i);
  });

  it('700 profile 与普通 default renderer 不启用 Loan 专属 3D frame', async () => {
    const cellPhone = await openImportedReplay(CELL_PHONE_REPLAY, 'cell-phone');
    expect(cellPhone).toHaveAttribute('data-oracle-chart-layout-profile', 'oracle-cb-11.1-forecast-content-700x385-v1');
    expect(cellPhone.querySelector('.oracle-distribution-3d-frame')).toBeNull();
    expect(cellPhone.querySelector('.oracle-content-frame')).toBeNull();
    cleanup();

    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: /开始，蒙特卡洛计算/ }));
    const control = await screen.findByRole('dialog', { name: '水晶球控制面板' });
    await waitFor(() => expect(control).toHaveTextContent('计算完成'), { timeout: 8_000 });
    await user.click(within(control).getByRole('button', { name: '关闭窗口' }));
    await user.click(screen.getByRole('button', { name: /查看图表/ }));
    const chart = screen.getByRole('dialog', { name: '图表' });
    const defaultSvg = chart.querySelector<SVGSVGElement>('svg.result-chart')!;
    expect(defaultSvg).toHaveAttribute('data-render-profile', 'default');
    expect(defaultSvg.querySelector('.oracle-distribution-3d-frame')).toBeNull();
    expect(defaultSvg.querySelector('.oracle-content-frame')).toBeNull();
  });
});
