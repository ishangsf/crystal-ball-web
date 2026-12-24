// @vitest-environment jsdom
import './setup';
import { SAMPLING_VERSION } from '../src/engine/samplingPlan';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import BusinessResultPanel from '../src/components/BusinessResultPanel';
import { hashModelDocument } from '../src/engine/lineage';
import type { BusinessContext, BusinessPrediction } from '../src/platform/businessIntegration';
import { archiveBusinessResult } from '../src/platform/client/hostBusiness';

function prediction(current = true): BusinessPrediction {
  const context: BusinessContext = { schemaVersion: '1.0', project: { id: 'p', version: '1' }, stage: { id: 'review', name: '阶段评审' }, baseline: { id: 'measurements', version: '2' }, indicators: [{ id: 'defect', name: '缺陷密度', forecastId: 'f', unit: '缺陷/KLOC', target: { operator: 'lte', value: 2 } }], sourceRecords: [] };
  const content = { schemaVersion: '1.0' as const, context, source: { ...(current ? {samplingVersion:SAMPLING_VERSION} : {}), taskId: 'task', model: { id: 'm', version: '1' }, documentHash: 'doc', modelHash: 'model', runId: 'run', engineVersion: '1', samplingMethod: 'monte-carlo', seed: 12, completedTrials: 4, finishedAt: new Date(0).toISOString() }, indicators: [{ id: 'defect', forecastId: 'f', unit: '缺陷/KLOC', sampleCount: 4, mean: 2.5, p10: 1.3, p50: 2.5, p90: 3.7, target: context.indicators[0].target, attainedCount: 2, attainmentProbability: 0.5 }] };
  const checksum = hashModelDocument(content);
  return { ...content, checksum, idempotencyKey: `cbw-business:task:${checksum}` };
}

afterEach(() => { cleanup(); delete window.cbwHost; vi.restoreAllMocks(); });

describe('业务结果审阅与主平台回存', () => {
  it('没有抽样版本的历史结果仍可审阅，界面与主平台适配器均拒绝归档', async () => {
    const value = prediction(false);
    const archive = vi.fn();
    window.cbwHost = {workspaceScope:'test',businessContext:value.context,getAccessToken:()=> 'token',archiveBusinessResult:archive};
    render(<BusinessResultPanel prediction={value}/>);
    expect(screen.getByRole('alert')).toHaveTextContent('仅供审阅');
    expect(screen.queryByRole('button',{name:'回存主平台'})).toBeNull();
    await expect(archiveBusinessResult(value)).rejects.toThrow('重新计算');
    expect(archive).not.toHaveBeenCalled();
  });
  it('用户审阅后显式回存，显示匹配的归档回执', async () => {
    const value = prediction(); const archive = vi.fn(async () => ({ idempotencyKey: value.idempotencyKey, archiveId: 'host-archive-1' }));
    window.cbwHost = { workspaceScope: 'org:user', businessContext: value.context, getAccessToken: () => 'token', archiveBusinessResult: archive };
    const user = userEvent.setup(); render(<BusinessResultPanel prediction={value} />);
    expect(screen.getByText(/50.00%/)).toBeInTheDocument();
    expect(screen.getByText(/measurements@2/)).toBeInTheDocument();
    expect(archive).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: '回存主平台' }));
    expect(await screen.findByRole('status')).toHaveTextContent('host-archive-1');
    expect(archive).toHaveBeenCalledWith(value);
  });

  it('范围不匹配时阻止回存，无效回执保留失败状态，重试复用幂等键', async () => {
    const value = prediction(); const archive = vi.fn(async () => ({ idempotencyKey: 'another', archiveId: 'not-current' }));
    window.cbwHost = { workspaceScope: 'org:user', businessContext: { ...value.context, baseline: { id: 'measurements', version: '3' } }, getAccessToken: () => 'token', archiveBusinessResult: archive };
    await expect(archiveBusinessResult(value)).rejects.toThrow('基线不一致');
    expect(archive).not.toHaveBeenCalled();
    window.cbwHost.businessContext = value.context;
    const user = userEvent.setup(); render(<BusinessResultPanel prediction={value} />);
    await user.click(screen.getByRole('button', { name: '回存主平台' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('归档回执');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    archive.mockResolvedValue({ idempotencyKey: value.idempotencyKey, archiveId: 'confirmed' });
    await user.click(screen.getByRole('button', { name: '回存主平台' }));
    expect(await screen.findByRole('status')).toHaveTextContent('confirmed');
    expect(archive.mock.calls.map((call) => (call as unknown as [BusinessPrediction])[0].idempotencyKey)).toEqual([value.idempotencyKey, value.idempotencyKey]);
  });

  it('回存等待期间身份范围改变，不显示成功回执', async () => {
    const value = prediction();
    let resolve!: (value: { idempotencyKey: string; archiveId: string }) => void;
    window.cbwHost = { workspaceScope: 'org:user', businessContext: value.context, getAccessToken: () => 'token', archiveBusinessResult: () => new Promise((callback) => { resolve = callback; }) };
    const result = archiveBusinessResult(value);
    window.cbwHost.workspaceScope = 'org:other';
    resolve({ idempotencyKey: value.idempotencyKey, archiveId: 'late-receipt' });
    await expect(result).rejects.toThrow('范围已变化');
  });
});
