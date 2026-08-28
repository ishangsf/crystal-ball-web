import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const script = readFileSync('scripts/probe-gjb-oracle-controlled-sequence.ps1', 'utf8');
const evidenceText = readFileSync('artifacts/gjb5000b-oracle-controlled-sequence-probe.json', 'utf8');
const evidence = JSON.parse(evidenceText) as any;

describe('GJB5000B Oracle 公开受控序列探针', () => {
  it('使用隐藏独立Excel、AutomationSecurity=3、禁事件和禁外链', () => {
    expect(script).toMatch(/New-Object\s+-ComObject\s+Excel\.Application/);
    expect(script).toMatch(/\$excel\.Visible\s*=\s*\$false/);
    expect(script).toMatch(/\$excel\.DisplayAlerts\s*=\s*\$false/);
    expect(script).toMatch(/\$excel\.AskToUpdateLinks\s*=\s*\$false/);
    expect(script).toMatch(/\$excel\.EnableEvents\s*=\s*\$false/);
    expect(script).toMatch(/\$excel\.AutomationSecurity\s*=\s*3/);
    expect(script).not.toMatch(/AutomationSecurity\s*=\s*[012]|Connect\s*=\s*\$true/);
  });

  it('DevKit与源只读，派生工作簿仅内存使用且全部Close(false)', () => {
    expect(script).toMatch(/Workbooks\.Open\([^\n]+devKitPath[^\n]+,\s*0,\s*\$true\)/);
    expect(script).toMatch(/\$devKit\.ReadOnly/);
    expect(script).toMatch(/Workbooks\.Open\(\$resolvedWorkbook,\s*0,\s*\$true\)/);
    expect(script).toMatch(/\$workbook\.ReadOnly/);
    for (const name of ['derivedWorkbook', 'workbook', 'devKit']) expect(script).toMatch(new RegExp(`\\$${name}\\.Close\\(\\$false\\)`));
    expect(script).not.toMatch(/\.Save(?:As)?\s*\(/);
  });

  it('CBLoaded readiness有界轮询并记录每次观测，失败时源打开和定义前闭合', () => {
    expect(script).toMatch(/\$overallDeadline\s*=\s*\(Get-Date\)\.AddSeconds\(\$TimeoutSeconds\)/);
    expect(script).toMatch(/\$cbLoadedDeadline\s*=\s*\(Get-Date\)\.AddSeconds/);
    expect(script).toMatch(/cbLoadedObservations\s*=\s*@\(\)/);
    expect(script).toMatch(/cbLoadedObservations\s*\+=.*loaded\s*=\s*\$loaded/);
    expect(script).toMatch(/Start-Sleep\s+-Milliseconds\s+500/);
    expect(script).toMatch(/if\s*\(\$loaded\s+-or\s+\(Get-Date\)\s+-ge\s+\$cbLoadedDeadline/);
    const loadedGuard = script.indexOf("if (-not $loaded)");
    expect(loadedGuard).toBeGreaterThan(0);
    expect(script.indexOf('Workbooks.Open($resolvedWorkbook')).toBeGreaterThan(loadedGuard);
    expect(script).not.toMatch(/-Macro\s+'(?:DefineAssumND|DefineForeND|SetAssum|SetForeData)'/);
  });

  it('绑定Hwnd派生PID和StartTime，Quit/GC/有界等待后才允许精确终止自己的Excel', () => {
    expect(script).toMatch(/GetWindowThreadProcessId/);
    expect(script).toMatch(/\$excel\.Hwnd/);
    expect(script).toMatch(/ProcessName[^\n]+EXCEL/);
    expect(script).toMatch(/StartTime\.ToUniversalTime\(\)\.Ticks/);
    expect(script).toMatch(/isolatedExcelProcessStartTimeTicks/);
    expect(script).toMatch(/\$excel\.Quit\(\)/);
    expect(script).toMatch(/\[GC\]::Collect\(\)/);
    expect(script).toMatch(/\$processExitDeadline\s*=\s*\(Get-Date\)\.AddSeconds\(10\)/);
    expect(script).toMatch(/\$remainingTicks\s+-eq\s+\$excelStartTicks/);
    expect(script).toMatch(/Stop-Process\s+-Id\s+\$excelProcessId/);
    expect(script).not.toMatch(/Stop-Process\s+-Name|Get-Process\s+EXCEL/);
  });

  it('复核源SHA before/after，禁止源VBA、私有载荷、保存和持久化受控输入', () => {
    expect(script).toMatch(/workbookSha256\s*=\s*\(Get-FileHash[^\n]+\)\.Hash/);
    expect(script).toMatch(/sourceWorkbookSha256After\s*=\s*\$afterHash/);
    expect(script).toMatch(/sourceWorkbookModified\s*=\s*\$afterHash\s+-ne\s+\$evidence\.source\.workbookSha256/);
    expect(script).toMatch(/sourceWorkbookVbaExecuted\s*=\s*\$false/);
    expect(script).toMatch(/privatePayloadRead\s*=\s*\$false/);
    expect(script).not.toMatch(/CB_DATA_|CBCR_|_XLL\.CB|VBProject|VBE|\.Save(?:As)?\s*\(/i);
  });

  it('当前真实证据诚实blocked，安全清理完整且没有伪造统计、试验序列或parity', () => {
    expect(evidence).toMatchObject({
      schemaVersion: '1.0.0', evidenceType: 'gjb5000b-oracle-controlled-sequence-probe', status: 'blocked',
      source: {
        workbookSha256: '0E1B0FF23F11CABE806EE8F59FE30F532437C857A6065E0EEE9C160D2B81764D',
        sourceWorkbookSha256After: '0E1B0FF23F11CABE806EE8F59FE30F532437C857A6065E0EEE9C160D2B81764D',
        sourceWorkbookModified: false, workbookReadOnly: true, sourceWorkbookVbaExecuted: false,
        automationSecurity: 3, externalLinksUpdated: false, privatePayloadPersisted: false,
      },
      controlledSequence: {
        status: 'blocked-before-definition', permutationPlan: ['original', 'reverse', 'middle-out'],
        applicationMethod: 'public-DevKit-SetAssum-or-SetForeData-only',
      },
      publicApi: { privatePayloadRead: false, sourceVbaExecuted: false },
      execution: { overallTimeoutSeconds: 30 },
      cleanup: { quitRequested: true, forcedTermination: false, processExited: true },
    });
    expect(evidence.execution.cbLoadedObservations.length).toBeGreaterThan(0);
    for (const observation of evidence.execution.cbLoadedObservations) {
      expect(Number.isFinite(Date.parse(observation.utc))).toBe(true);
      expect(typeof observation.loaded).toBe('boolean');
      expect(typeof observation.diagnostic).toBe('string');
    }
    expect(evidence.cleanup.isolatedExcelProcessId).toBeGreaterThan(0);
    expect(evidence.cleanup.isolatedExcelProcessStartTimeTicks).toBeGreaterThan(0);
    expect(Number.isFinite(Date.parse(evidence.cleanup.isolatedExcelProcessStartTime))).toBe(true);
    expect(evidence.diagnostics.join('\n')).toMatch(/SetAssum\/SetForeData.*未确认|fail-closed/);
    expect(evidenceText).not.toMatch(/"(?:results|statistics|trialValues|parity)"\s*:/i);
  });

  it('stat-order派生审计移除旧CBLoaded blocker，恢复条件精确绑定版本化公开注入合同', () => {
    const orderAudit = JSON.parse(readFileSync('artifacts/gjb5000b-oracle-stat-order-candidates.json', 'utf8')) as {
      oracleControlledPermutationRun: string; oracleControlledPermutationBlocker: string;
    };
    expect(orderAudit.oracleControlledPermutationRun).toBe('blocked');
    expect(orderAudit.oracleControlledPermutationBlocker).toMatch(/SetAssum\/SetForeData.*版本化注入合同未确认/);
    expect(orderAudit.oracleControlledPermutationBlocker).toMatch(/CBLoaded 已确认/);
    expect(orderAudit.oracleControlledPermutationBlocker).not.toMatch(/CBLoaded.*不可执行|宏.*禁用/);
  });

  it('后续只有完整三排列公开结果、有限值和binary64位型可升级captured', () => {
    if (evidence.status === 'blocked') {
      expect(evidence.controlledSequence.status).not.toBe('captured');
      return;
    }
    expect(evidence.status).toBe('captured');
    expect(evidence.runs).toHaveLength(3);
    expect(evidence.runs.map((run: any) => run.permutation)).toEqual(['original', 'reverse', 'middle-out']);
    for (const run of evidence.runs) {
      expect(run.completedTrials).toBe(run.requestedTrials);
      for (const series of Object.values(run.series) as any[]) {
        expect(series.values).toHaveLength(run.completedTrials);
        expect(series.binary64Hex).toHaveLength(run.completedTrials);
        series.values.forEach((value: number) => expect(Number.isFinite(value)).toBe(true));
        series.binary64Hex.forEach((bits: string) => expect(bits).toMatch(/^[0-9A-F]{16}$/));
      }
    }
    expect(evidence.repeatability).toMatchObject({ trialValuesExact: true, statisticsExact: true });
  });
});
