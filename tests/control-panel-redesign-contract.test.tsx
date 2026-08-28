/** @vitest-environment jsdom */

import './setup';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RunStatusPanel, { type RunStatusPanelProps } from '../src/components/RunStatusPanel';

const runStatusStyles = readFileSync(resolve(process.cwd(), 'src/components/RunStatusPanel.css'), 'utf8');
const runStatusSource = readFileSync(resolve(process.cwd(), 'src/components/RunStatusPanel.tsx'), 'utf8');
const appSource = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8');
const appStyles = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8');

afterEach(() => {
  cleanup();
});

const baseProps: Omit<RunStatusPanelProps, 'actions' | 'metrics' | 'moreOpen' | 'onMoreToggle' | 'onOpenPreferences'> = {
  status: 'running',
  trial: 25,
  requestedTrials: 50,
  errors: 0,
  seed: 'seed-42',
  samplingMethod: '蒙特卡洛',
  engineVersion: '0.1.0',
};

function renderPanel(overrides: Partial<RunStatusPanelProps> = {}) {
  return render(<RunStatusPanel {...baseProps} {...overrides} />);
}

function cssRuleBody(source: string, selector: string) {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = source.match(new RegExp(`${escapedSelector}\\s*\\{([^{}]*)\\}`, 's'));
  expect(match, `missing CSS rule for ${selector}`).not.toBeNull();
  return match?.[1] ?? '';
}

function cssPxValue(body: string, property: string) {
  const match = body.match(new RegExp(`${property}\\s*:\\s*(\\d+(?:\\.\\d+)?)px\\b`));
  expect(match, `missing pixel ${property} declaration`).not.toBeNull();
  return Number(match?.[1]);
}

function cssPxValueForSelector(source: string, selector: string, property: string) {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rulePattern = new RegExp(`${escapedSelector}\\s*\\{([^{}]*)\\}`, 'gs');
  let ruleMatch = rulePattern.exec(source);
  while (ruleMatch && !new RegExp(`${property}\\s*:`).test(ruleMatch[1])) {
    ruleMatch = rulePattern.exec(source);
  }
  expect(ruleMatch, `missing ${property} declaration for ${selector}`).not.toBeNull();
  return cssPxValue(ruleMatch?.[1] ?? '', property);
}

describe('水晶球控制面板第 3 版回归合同', () => {
  it('增强模式渲染四个控制按钮并准确透传 disabled 状态', async () => {
    const user = userEvent.setup();
    const primary = vi.fn();
    const singleStep = vi.fn();
    const stop = vi.fn();
    const reset = vi.fn();

    renderPanel({
      actions: {
        primary: { label: '开始', onClick: primary, disabled: false },
        singleStep: { label: '单步', onClick: singleStep, disabled: true },
        stop: { label: '停止', onClick: stop, disabled: true },
        reset: { label: '重置', onClick: reset, disabled: false },
      },
      metrics: [{ label: '假设', value: 3 }],
      onMoreToggle: vi.fn(),
      onOpenPreferences: vi.fn(),
    });

    const panel = screen.getByRole('region', { name: '运行状态面板' });
    expect(panel.querySelector('.cb-run-status__details--enhanced')).not.toBeNull();
    const controls = panel.querySelector<HTMLElement>('[aria-label="运行控制"]');
    expect(controls).not.toBeNull();
    if (!controls) return;
    expect(within(controls).getAllByRole('button')).toHaveLength(4);
    expect(within(controls).getByRole('button', { name: '开始' })).toBeEnabled();
    expect(within(controls).getByRole('button', { name: '单步' })).toBeDisabled();
    expect(within(controls).getByRole('button', { name: '停止' })).toBeDisabled();
    expect(within(controls).getByRole('button', { name: '重置' })).toBeEnabled();

    await user.click(within(controls).getByRole('button', { name: '开始' }));
    await user.click(within(controls).getByRole('button', { name: '重置' }));
    expect(primary).toHaveBeenCalledTimes(1);
    expect(reset).toHaveBeenCalledTimes(1);
    expect(singleStep).not.toHaveBeenCalled();
    expect(stop).not.toHaveBeenCalled();
  });

  it('更多统计按钮保持 aria-expanded，并按受控状态显示或隐藏指标', async () => {
    const user = userEvent.setup();
    const onMoreToggle = vi.fn();
    const metrics = [
      { label: '假设', value: 3 },
      { label: '计算错误', value: 0 },
    ];
    const { rerender } = renderPanel({ metrics, moreOpen: false, onMoreToggle });
    const panel = screen.getByRole('region', { name: '运行状态面板' });
    const toggle = within(panel).getByRole('button', { name: '更多统计' });

    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(within(panel).queryByRole('group', { name: '更多统计' })).not.toBeInTheDocument();

    await user.click(toggle);
    expect(onMoreToggle).toHaveBeenCalledTimes(1);

    rerender(<RunStatusPanel {...baseProps} metrics={metrics} moreOpen onMoreToggle={onMoreToggle} />);
    expect(within(panel).getByRole('button', { name: '更多统计' })).toHaveAttribute('aria-expanded', 'true');
    const metricsGroup = within(panel).getByRole('group', { name: '更多统计' });
    expect(metricsGroup).toHaveTextContent('假设');
    expect(metricsGroup).toHaveTextContent('3');
    expect(metricsGroup).toHaveTextContent('计算错误');
    expect(metricsGroup).toHaveTextContent('0');

    rerender(<RunStatusPanel {...baseProps} metrics={metrics} moreOpen={false} onMoreToggle={onMoreToggle} />);
    expect(within(panel).getByRole('button', { name: '更多统计' })).toHaveAttribute('aria-expanded', 'false');
    expect(within(panel).queryByRole('group', { name: '更多统计' })).not.toBeInTheDocument();
  });

  it('运行偏好入口调用 onOpenPreferences', async () => {
    const user = userEvent.setup();
    const onOpenPreferences = vi.fn();
    renderPanel({ onOpenPreferences });

    await user.click(screen.getByRole('button', { name: '运行偏好' }));
    expect(onOpenPreferences).toHaveBeenCalledTimes(1);
  });

  it('保留进度 progressbar 的可访问属性和可读进度文案', () => {
    renderPanel({ trial: 25, requestedTrials: 50, metrics: [] });
    const panel = screen.getByRole('region', { name: '运行状态面板' });
    const progress = within(panel).getByRole('progressbar', { name: '试验进度 50%，25 / 50' });

    expect(progress).toHaveAttribute('aria-valuemin', '0');
    expect(progress).toHaveAttribute('aria-valuemax', '100');
    expect(progress).toHaveAttribute('aria-valuenow', '50');
    expect(progress).toHaveAttribute('aria-valuetext', '试验进度 50%，25 / 50');
  });

  it('移除旧伪菜单并保留控制面板紧凑、响应式和 reduced-motion CSS 合同', () => {
    const controlPanelStart = appSource.indexOf("if (dialog === 'control-panel')");
    const nextDialogStart = appSource.indexOf("if (dialog === 'charts')", controlPanelStart + 1);
    expect(controlPanelStart).toBeGreaterThanOrEqual(0);
    expect(nextDialogStart).toBeGreaterThan(controlPanelStart);
    const controlPanelSource = appSource.slice(controlPanelStart, nextDialogStart);

    expect(controlPanelSource).toMatch(/<RunStatusPanel\b/);
    expect(controlPanelSource).not.toMatch(/\bRun\s+Analyze\s+Help\b/);
    expect(controlPanelSource).not.toMatch(/(?:control-status|trial-display|status-orb|demo-badge)/);

    for (const legacyToken of [
      /\bRun\s+Analyze\s+Help\b/,
      /\.control-status\b/,
      /\.trial-display\b/,
      /\.status-orb\b/,
      /\.demo-badge\b/,
    ]) {
      expect(runStatusSource).not.toMatch(legacyToken);
      expect(runStatusStyles).not.toMatch(legacyToken);
    }

    const shell = cssRuleBody(appStyles, '.modal--small:has(.cb-run-status)');
    const shellWidth = shell.match(/width\s*:\s*min\(\s*(\d+(?:\.\d+)?)px\b/);
    expect(shellWidth, 'compact control panel shell width').not.toBeNull();
    expect(Number(shellWidth?.[1])).toBeGreaterThanOrEqual(600);
    expect(Number(shellWidth?.[1])).toBeLessThanOrEqual(660);

    const body = cssRuleBody(runStatusStyles, '.cb-run-status');
    expect(cssPxValue(body, 'font-size'), 'control panel body font-size').toBe(12);

    const heroTitleSize = cssPxValue(cssRuleBody(runStatusStyles, '.cb-run-status__hero-copy h2'), 'font-size');
    expect(heroTitleSize, 'control panel hero title font-size').toBeGreaterThanOrEqual(20);
    expect(heroTitleSize, 'control panel hero title font-size').toBeLessThanOrEqual(22);

    for (const [selector, maximum] of [
      ['.cb-run-status__details dt', 12],
      ['.cb-run-status__details dd', 13],
      ['.cb-run-status .control-buttons .button', 13],
      ['.cb-run-status .more-toggle', 13],
      ['.cb-run-status .panel-footer-link .text-button', 13],
      ['.cb-run-status .control-metrics span', 11],
      ['.cb-run-status .control-metrics strong', 16],
    ] as const) {
      expect(
        cssPxValueForSelector(runStatusStyles, selector, 'font-size'),
        `${selector} font-size`,
      ).toBeLessThanOrEqual(maximum);
    }

    // Keep the redesigned panel below the previous oversized 78px hero and
    // 52px action controls without prescribing exact spacing.
    expect(cssPxValue(cssRuleBody(runStatusStyles, '.cb-run-status__status-mark'), 'width')).toBeLessThan(78);
    expect(cssPxValue(cssRuleBody(runStatusStyles, '.cb-run-status .control-buttons .button'), 'min-height')).toBeLessThan(52);

    expect(runStatusStyles).toMatch(/@media\s*\(\s*max-width\s*:\s*480px\s*\)/);
    const reducedMotion = runStatusStyles.match(
      /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)\s*\{([\s\S]*?)\}/,
    );
    expect(reducedMotion, 'reduced-motion media query').not.toBeNull();
    expect(reducedMotion?.[1]).toMatch(/transition\s*:\s*none/);
    expect(reducedMotion?.[1]).toMatch(/\.cb-run-status/);
  });
});
