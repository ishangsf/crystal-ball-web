import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

function readPersistenceScript(): string {
  return readFileSync(
    fileURLToPath(new URL('../scripts/persist-gjb5000b-oracle-model.ps1', import.meta.url)),
    'utf8',
  ).replace(/\r\n/g, '\n');
}

function executableSource(source: string): string {
  return source
    .split('\n')
    .map((line) => line.replace(/(^|\s)#.*$/g, '$1'))
    .join('\n')
    .replace(/'(?:''|[^'])*'/g, "''")
    .replace(/"(?:`.|[^"])*"/g, '""');
}

describe('GJB5000B Oracle 公共 DevKit 持久化脚本安全合同', () => {
  it('只绑定当前活动的精确 .xlsx，拒绝只读工作簿、VBA 工作簿和替代目标', () => {
    const source = readPersistenceScript();

    expect(source).toMatch(/\[Parameter\(Mandatory\)\][\s\S]{0,160}\[string\]\$WorkbookPath/);
    expect(source).toMatch(/\$resolvedWorkbook\s*=\s*\(Resolve-Path\s+-LiteralPath\s+\$WorkbookPath\)\.Path/);
    expect(source).toMatch(/\$workbook\s*=\s*Invoke-ComRetry\s*\{\s*\$excel\.ActiveWorkbook\s*\}/);
    expect(source).toMatch(/\$activeFullName\s*=\s*\[string\]\(Invoke-ComRetry\s*\{\s*\$workbook\.FullName\s*\}\)/);
    expect(source).toMatch(/Equals\(\$activeFullName\s*,\s*\$resolvedWorkbook\s*,\s*\[StringComparison\]::OrdinalIgnoreCase\)/);
    expect(source).toMatch(/\$evidence\.source\.workbookReadOnly\s*=\s*\[bool\]\(Invoke-ComRetry\s*\{\s*\$workbook\.ReadOnly\s*\}\)/);
    expect(source).toMatch(/if\s*\(\$evidence\.source\.workbookReadOnly\)\s*\{\s*throw/);
    expect(source).toMatch(/GetExtension\(\$resolvedWorkbook\)[\s\S]{0,120}'\.xlsx'/i);
    expect(source).toMatch(/持久化脚本仅接受不包含 VBA 工程的 \.xlsx/);
    expect(source).not.toMatch(/Workbooks\.Open\(\$resolvedWorkbook/i);
    expect(source).not.toMatch(/Workbooks\.Add\s*\(/i);
  });

  it('在任何 Oracle 定义前创建 SaveCopyAs 备份，并只定义 GJB C5:C7 正态假设与 C13:C15 预测', () => {
    const source = readPersistenceScript();
    const backup = source.indexOf('$workbook.SaveCopyAs($backupPath)');
    const firstAssumption = source.indexOf("-Macro 'DefineAssumND'");
    const firstForecast = source.indexOf("-Macro 'DefineForeND'");
    expect(backup).toBeGreaterThanOrEqual(0);
    expect(firstAssumption).toBeGreaterThan(backup);
    expect(firstForecast).toBeGreaterThan(backup);
    expect(source).toMatch(/\$backupPath\s*=\s*Join-Path\s+\$resolvedBackupDirectory/);
    expect(source).toMatch(/if\s*\(-not\s*\(Test-Path\s+-LiteralPath\s+\$backupPath\s+-PathType\s+Leaf\)\)/);

    const assumptions = source.slice(source.indexOf('$assumptions = @('), firstForecast);
    expect(assumptions).toMatch(/address\s*=\s*'C5';\s*name\s*=\s*'需求评审有效缺陷数';\s*mean\s*=\s*18\.0;\s*standardDeviation\s*=\s*3\.0/);
    expect(assumptions).toMatch(/address\s*=\s*'C6';\s*name\s*=\s*'配置项发现缺陷数';\s*mean\s*=\s*24\.0;\s*standardDeviation\s*=\s*4\.8/);
    expect(assumptions).toMatch(/address\s*=\s*'C7';\s*name\s*=\s*'三方测试发现缺陷数';\s*mean\s*=\s*12\.0;\s*standardDeviation\s*=\s*2\.4/);
    expect(assumptions).toMatch(/DefineAssumND'\s+-Arguments\s+@\(0,\s*\$item\.mean,\s*\$item\.standardDeviation/);

    const forecasts = source.slice(source.indexOf('$forecasts = @('));
    expect(forecasts).toMatch(/address\s*=\s*'C13';\s*name\s*=\s*'需求评审缺陷密度'/);
    expect(forecasts).toMatch(/address\s*=\s*'C14';\s*name\s*=\s*'配置项缺陷密度'/);
    expect(forecasts).toMatch(/address\s*=\s*'C15';\s*name\s*=\s*'三方测试缺陷密度'/);
    expect(source).toMatch(/\$expectedFormulas\s*=\s*\[ordered\]@\{[\s\S]*C13\s*=\s*'=C5\*\(1-C8\)\/C9'[\s\S]*C14\s*=\s*'=C6\*\(1-C8\)\/C10'[\s\S]*C15\s*=\s*'=C7\*\(1-C8\)\/C11'/);
  });

  it('只调用公开 CBDevKit 宏，并固定 1000 次、seed 999、Monte Carlo、同随机数和用户宏关闭', () => {
    const source = readPersistenceScript();
    const executable = executableSource(source);
    const macroNames = [...source.matchAll(/-Macro\s+'([^']+)'/g)].map((match) => match[1]);
    const allowed = new Set([
      'CBLoaded', 'DefineAssumND', 'GetAssum', 'DefineForeND', 'GetFore',
      'RunPrefsND', 'ResetND', 'RunRun', 'GetForeStat', 'GetForePercent',
    ]);
    expect(macroNames.length).toBeGreaterThan(0);
    expect(macroNames.every((name) => allowed.has(name!))).toBe(true);
    expect(executable).not.toMatch(/CB_DATA_|CBCR_|_XLL\.CB\.|VBProject|VBComponents|ExecuteExcel4Macro/i);
    expect(source).toMatch(/\[int\]\$Trials\s*=\s*1000/);
    expect(source).toMatch(/\[int\]\$Seed\s*=\s*999/);
    expect(source).toMatch(/samplingMethod\s*=\s*'monte-carlo'/i);
    expect(source).toMatch(/useSameRandomNumbers\s*=\s*\$true/i);
    expect(source).toMatch(/precisionControl\s*=\s*\$false/i);
    expect(source).toMatch(/runUserMacros\s*=\s*\$false/i);
    const preferencesStart = source.indexOf('foreach ($preference in @(');
    const preferencesEnd = source.indexOf("-Macro 'RunPrefsND'", preferencesStart);
    expect(preferencesStart).toBeGreaterThanOrEqual(0);
    expect(preferencesEnd).toBeGreaterThan(preferencesStart);
    const preferences = source.slice(preferencesStart, preferencesEnd);
    expect(preferences).toMatch(/@\(1,\s*\$Trials,\s*\$null\)/);
    expect(preferences).toMatch(/@\(31,\s*\$Seed,\s*\$null\)/);
    expect(preferences).toMatch(/@\(40,\s*\$false,\s*\$null\)/);
    expect(preferences).toMatch(/@\(47,\s*\$false,\s*\$null\)/);
    expect(preferences).toMatch(/@\(51,\s*\$false,\s*\$null\)/);
  });

  it('仿真完成后显式开启 Excel 事件保存当前工作簿，再创建验证副本；不关闭当前工作簿或 Excel', () => {
    const source = readPersistenceScript();
    const run = source.indexOf("-Macro 'RunRun'");
    const enableEvents = source.indexOf('$excel.EnableEvents = $true');
    const save = source.indexOf('$workbook.Save()');
    const verificationCopy = source.indexOf('$workbook.SaveCopyAs($verificationCopyPath)');
    expect(run).toBeGreaterThanOrEqual(0);
    expect(enableEvents).toBeGreaterThan(run);
    expect(save).toBeGreaterThan(enableEvents);
    expect(verificationCopy).toBeGreaterThan(save);
    expect(source).toMatch(/workbookSavedAfter\s*=\s*\[bool\]\(Invoke-ComRetry\s*\{\s*\$workbook\.Saved\s*\}\)/);
    expect(source).toMatch(/Oracle 写入前备份未生成/);
    expect(source).toMatch(/Oracle 持久化验证副本未生成/);
    expect(source).not.toMatch(/\$workbook\.Close\s*\(/i);
    expect(source).not.toMatch(/\$excel\.Quit\s*\(/i);
    const closeCalls = [...source.matchAll(/\$[A-Za-z][A-Za-z0-9]*\.Close\s*\(/g)].map((match) => match[0]);
    expect(closeCalls.every((call) => call.startsWith('$devKit.'))).toBe(true);
  });

  it('失败路径保持 blocked 并写出可恢复证据，记录源前后摘要、备份哈希和验证副本', () => {
    const source = readPersistenceScript();
    const evidenceStart = source.indexOf('$evidence = [ordered]@{');
    const catchStart = source.indexOf('} catch {', evidenceStart);
    const finallyStart = source.indexOf('} finally {', catchStart);
    expect(evidenceStart).toBeGreaterThanOrEqual(0);
    expect(catchStart).toBeGreaterThan(evidenceStart);
    expect(finallyStart).toBeGreaterThan(catchStart);

    const evidence = source.slice(evidenceStart, finallyStart);
    expect(evidence).toMatch(/status\s*=\s*'blocked'/);
    expect(evidence).toMatch(/workbookSha256Before\s*=\s*Get-SharedFileSha256/);
    expect(evidence).toMatch(/workbookBytesBefore\s*=\s*\(Get-Item[^\n]+\)\.Length/);
    expect(evidence).toMatch(/sourceWorkbookVbaExecuted\s*=\s*\$false/);
    expect(evidence).toMatch(/externalLinksUpdated\s*=\s*\$false/);
    expect(evidence).toMatch(/publicOracleDevKitOnly\s*=\s*\$true/);
    expect(evidence).toMatch(/privatePayloadPersisted\s*=\s*\$false/);
    expect(evidence).toMatch(/backupPath\s*=\s*\$backupPath/);
    expect(evidence).toMatch(/recovery\s*=\s*'[^']*(?:backupPath|备份)[^']*'/);
    expect(evidence).toMatch(/verificationCopyPath\s*=\s*\$verificationCopyPath/);
    expect(evidence).toMatch(/workbookSha256After\s*=\s*\$null/);
    expect(evidence).toMatch(/verificationCopySha256\s*=\s*\$null/);
    expect(source).toMatch(/\$evidence\.status\s*=\s*'blocked'/);
    expect(source).toMatch(/\$evidence\.diagnostics\s*\+=\s*\$_\.Exception\.ToString\(\)/);
    expect(source).toMatch(/\$evidence\s*\|\s*ConvertTo-Json\s+-Depth\s+12\s*\|\s*Set-Content\s+-LiteralPath\s+\$resolvedOutput/);
    expect(source).toMatch(/if\s*\(\$evidence\.status\s*-ne\s*'completed'\)\s*\{\s*throw/);
  });
});
