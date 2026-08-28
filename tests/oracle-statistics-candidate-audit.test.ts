import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const artifact = JSON.parse(readFileSync('artifacts/oracle-statistics-candidate-audit.json', 'utf8')) as any;
const candidates = ['current-summarize', 'welford', 'two-pass-original', 'two-pass-ascending', 'two-pass-descending', 'kahan-two-pass', 'neumaier-two-pass', 'pairwise-two-pass'];
const fields = ['mean', 'variance', 'standardDeviation', 'coefficientOfVariation', 'meanStandardError', 'skewness', 'kurtosis'];
const sha256 = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase();

function ulpDistance(left: number, right: number): string {
  const view = new DataView(new ArrayBuffer(8));
  const ordered = (value: number) => {
    view.setFloat64(0, value, false);
    const bits = view.getBigInt64(0, false);
    return bits < 0n ? 0x8000000000000000n - bits : bits + 0x8000000000000000n;
  };
  const distance = ordered(left) - ordered(right);
  return (distance < 0n ? -distance : distance).toString();
}

describe('Oracle statistics candidate 离线审计', () => {
  it('绑定4项主证据及 GJB1000 repeat SHA，输入配置与10条序列身份完整', () => {
    expect(artifact.sources).toEqual(expect.objectContaining({
      'gjb5000b-oracle-stat-probe-10': expect.any(Object),
      'gjb5000b-oracle-stat-probe-100': expect.any(Object),
      'gjb5000b-oracle-binary64-run-a': expect.any(Object),
      cellPhone: expect.any(Object),
    }));
    for (const source of Object.values(artifact.sources) as any[]) {
      expect(source.sha256).toBe(sha256(source.path));
      if (source.repeat) expect(source.repeat.sha256).toBe(sha256(source.repeat.path));
    }
    expect(artifact.sequenceCount).toBe(10);
    expect(artifact.comparisons.map((item: any) => item.id)).toEqual([
      'gjb5000b-oracle-stat-probe-10:项目策划模拟!C13', 'gjb5000b-oracle-stat-probe-10:项目策划模拟!C14', 'gjb5000b-oracle-stat-probe-10:项目策划模拟!C15',
      'gjb5000b-oracle-stat-probe-100:项目策划模拟!C13', 'gjb5000b-oracle-stat-probe-100:项目策划模拟!C14', 'gjb5000b-oracle-stat-probe-100:项目策划模拟!C15',
      'gjb5000b-oracle-binary64-run-a:项目策划模拟!C13', 'gjb5000b-oracle-binary64-run-a:项目策划模拟!C14', 'gjb5000b-oracle-binary64-run-a:项目策划模拟!C15',
      'cell-phone:Model!D15',
    ]);
    expect(artifact.comparisons.map((item: any) => item.trials)).toEqual([10, 10, 10, 100, 100, 100, 1000, 1000, 1000, 1000]);
    for (const [key, source] of Object.entries(artifact.sources) as Array<[string, any]>) {
      const raw = JSON.parse(readFileSync(source.path, 'utf8'));
      expect(raw).toMatchObject({ status: 'completed', runConfiguration: { trials: source.trials, seed: 999, useSameRandomNumbers: true, samplingMethod: 'monte-carlo', percentileDirection: 'below' } });
      if (key.startsWith('gjb5000b')) expect(Object.values(raw.forecasts).every((forecast: any) => forecast.trialValues.length === source.trials)).toBe(true);
    }
  });

  it('8候选×10序列×7字段的 product/oracle/delta/ULP 可独立复算', () => {
    expect(artifact.candidateAlgorithms).toEqual(candidates);
    expect(artifact.fields).toEqual(fields);
    for (const sequence of artifact.comparisons) {
      expect(Object.keys(sequence.candidates)).toEqual(candidates);
      for (const candidate of candidates) {
        const result = sequence.candidates[candidate];
        expect(Object.keys(result.fields)).toEqual(fields);
        for (const field of fields) {
          const comparison = result.fields[field];
          expect(Number.isFinite(comparison.product) && Number.isFinite(comparison.oracle)).toBe(true);
          expect(comparison.binaryExact).toBe(Object.is(comparison.product, comparison.oracle));
          expect(comparison.absoluteDelta).toBe(Math.abs(comparison.product - comparison.oracle));
          expect(comparison.ulpDistance).toBe(ulpDistance(comparison.product, comparison.oracle));
        }
        expect(result.allFieldsBitExact).toBe(fields.every((field) => result.fields[field].binaryExact));
      }
    }
  });

  it('aggregate exactMatches/maxUlp 与逐序列比较自洽', () => {
    for (const candidate of candidates) for (const field of fields) {
      const items = artifact.comparisons.map((sequence: any) => sequence.candidates[candidate].fields[field]);
      const summary = artifact.summary[candidate][field];
      expect(summary).toEqual({
        exactMatches: items.filter((item: any) => item.binaryExact).length,
        totalComparisons: 10,
        maxUlpDistance: items.reduce((max: bigint, item: any) => BigInt(item.ulpDistance) > max ? BigInt(item.ulpDistance) : max, 0n).toString(),
        allSequencesBitExact: items.every((item: any) => item.binaryExact),
      });
    }
  });

  it('没有候选达到全部10×7位级一致，禁止生产变更', () => {
    expect(artifact).toMatchObject({ schemaVersion: '1.0.0', evidenceType: 'oracle-statistics-candidate-audit', status: 'no-general-bit-exact-candidate' });
    expect(candidates.every((candidate) => artifact.comparisons.some((sequence: any) => !sequence.candidates[candidate].allFieldsBitExact))).toBe(true);
    expect(artifact.recommendation).toMatchObject({ candidate: null, productionChangeAllowed: false });
    expect(artifact.recommendation.rationale).toContain('没有单一通用候选');
  });

  it('脚本无数据集分支、硬编码输出或 Oracle/private runtime 读取，构建时间确定', () => {
    const script = readFileSync('scripts/analyze-oracle-statistics-candidates.ts', 'utf8');
    const candidateFunction = script.slice(script.indexOf('function candidateStatistics'), script.indexOf('function validateRun'));
    expect(candidateFunction).not.toMatch(/GJB|Cell Phone|cell-phone|workbookSha|sourceEvidence/i);
    expect(script).not.toMatch(/CBCOMDevKit|CBDevKit\.xla|CBAddIn\.dll|ActiveXObject|child_process|execSync|spawnSync/i);
    expect(script.match(/CB_DATA_/g)).toHaveLength(1);
    expect(script).toMatch(/未读取 Oracle DLL、CB_DATA_ 或私有载荷/);
    expect(script).toMatch(/generatedAt:\s*latestCapturedAt/);
    expect(script).not.toMatch(/Date\.now|new Date|Math\.random/);
    expect(script).toMatch(/writeFileSync[^\n]+JSON\.stringify\(output, null, 2\)/);
    const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
    expect(pkg.scripts['audit:oracle-statistics-candidates']).toBe('tsx scripts/analyze-oracle-statistics-candidates.ts');
  });
});
