import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const artifactPath = 'artifacts/roi-visible-formula-excel-probe.json';
const artifactSha = '2F2BB9856151DA65D7C1B5D48F39FDB7EA98740C6AED1F6C4D62FAB559A4E021';
const workbookSha = 'A4A0997608A7EE4AEF3913191D32454C25561A7372B62D9DDD8AE0C1C4DAE398';
const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();
const load = () => JSON.parse(readFileSync(artifactPath, 'utf8')) as any;

function audit(candidate: any) {
  if (candidate.schemaVersion !== '1.0.0' || candidate.evidenceType !== 'roi-visible-formula-excel-probe'
    || candidate.status !== 'blocked' || candidate.comparison !== null || candidate.execution.completed !== 0
    || !Array.isArray(candidate.results) || candidate.results.length !== 0) throw new Error('ROI Excel probe 必须保持 blocked 且无数值结论。');
  const source = candidate.source;
  if (source.workbookSha256Before !== workbookSha || source.workbookSha256After !== workbookSha
    || source.sourceWorkbookModified || !source.workbookOpenedReadOnly || source.workbookSaved
    || source.sourceVbaExecuted || source.externalLinksUpdated || !source.macrosDisabled || source.privateOraclePayloadRead) throw new Error('ROI 源工作簿安全谱系无效。');
  const context = candidate.execution.workbookContext;
  if (context.sourceSheetCount !== 3 || context.derivedSheetCount !== 3
    || context.sourceDefinedNameCount !== 156 || context.derivedDefinedNameCount !== 156 || !context.completeWorkbookCopy
    || !candidate.execution.derivedWorkbookUnsaved) throw new Error('必须是完整 3 sheets/156 names 的未保存工作簿上下文。');
  const cleanup = candidate.cleanup;
  if (!(cleanup.isolatedExcelProcessId > 0) || cleanup.isolatedExcelProcessStartTimeTicks !== 0
    || !cleanup.sourceCloseWithoutSaveRequested || !cleanup.derivedCloseWithoutSaveRequested || !cleanup.quitRequested
    || cleanup.forcedTermination || !cleanup.processExited) throw new Error('本次 cleanup 仅证明安全退出，不得虚构 PID+ticks 精确身份验证。');
  const diagnostics = candidate.diagnostics.join('\n');
  if (!/CalculateFull.*有界.*未完成/.test(diagnostics) || !/未进入 trial 0/.test(diagnostics)
    || !/拒绝导出任何现金流\/D15 对比结果/.test(diagnostics)) throw new Error('blocked 原因必须是完整工作簿 CalculateFull 超时。');
  if (/"(?:parityClaimed|bitExact|upstreamFormulaReplayCompleted)"\s*:\s*true|IRR 已对齐/i.test(JSON.stringify(candidate))) throw new Error('blocked probe 不得保留旧单表上游/IRR 结论。');
}

describe('ROI 完整工作簿可见公式 Excel probe', () => {
  it('绑定 blocked artifact、完整工作簿上下文与只读安全谱系', () => {
    expect(sha256(artifactPath)).toBe(artifactSha);
    const evidence = load();
    audit(evidence);
    expect(evidence.source).toMatchObject({ sheetName: 'ROI Model', forecastReference: 'D15' });
    expect(evidence.source.assumptionReferences).toHaveLength(25);
    expect(evidence.source.cashFlowReferences).toEqual(['C53', 'D53', 'E53', 'F53', 'G53', 'H53']);
    expect(evidence.execution).toMatchObject({ engine: 'Microsoft Excel visible formula calculation', calculationMode: 'manual', completed: 0, inputReadbackExactCount: 0, trialZeroInputChanged: null, trialZeroOutputsChanged: null });
  });

  it('仅记录 CalculateFull 超时 blocker，不输出 comparison/results/parity', () => {
    const evidence = load();
    expect(evidence).toMatchObject({ status: 'blocked', comparison: null, results: [] });
    expect(evidence.diagnostics).toEqual(expect.arrayContaining([
      expect.stringMatching(/3 张工作表.*156 个 defined names/),
      expect.stringMatching(/CalculateFull.*未完成/),
      expect.stringMatching(/未执行 VBA.*未读取私有载荷.*未保存/),
    ]));
  });

  it('状态、结果、安全与精确身份 overclaim 篡改全部 fail closed', () => {
    const original = load();
    for (const mutate of [
      (value: any) => { value.status = 'completed'; },
      (value: any) => { value.execution.completed = 1; },
      (value: any) => { value.comparison = { exactMatchCount: 1 }; },
      (value: any) => { value.results.push({ trialIndex: 0 }); },
      (value: any) => { value.source.workbookSha256After = '0'.repeat(64); },
      (value: any) => { value.cleanup.isolatedExcelProcessStartTimeTicks = 123; },
      (value: any) => { value.cleanup.forcedTermination = true; },
    ]) { const copy = structuredClone(original); mutate(copy); expect(() => audit(copy)).toThrow(); }
  });
});
