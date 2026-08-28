import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

type SurfaceEvidence = {
  status: string;
  parityStatus: string;
  scope: {
    oracleExampleWorkbooksOpened: boolean;
    oracleExampleWorkbooksWritten: boolean;
    macrosExecuted: boolean;
    privateOraclePayloadRead: boolean;
    predictorReportTemplatesReadAsBytes: boolean;
    predictorReportLegacyOleDecoded: boolean;
    predictorNetMethodsInvoked: boolean;
  };
  templates: {
    predictorReportXLTM: {
      container: {
        workbookSheetNames: string[];
        worksheetDimension: string;
        worksheetCellReferences: string[];
        worksheetFormulaCount: number;
        hasVbaProjectEntry: boolean;
      };
    };
    reportXLTM: {
      container: {
        workbookSheetNames: string[];
        worksheetDimension: string;
        worksheetCellReferences: string[];
        worksheetFormulaCount: number;
        hasVbaProjectEntry: boolean;
      };
    };
  };
  publicDocumentation: {
    documents: Array<{ contractChecks: Record<string, boolean> }>;
  };
  blockers: Array<{ id: string }>;
  recoveryConditions: string[];
};

const evidencePath = resolve(process.cwd(), 'artifacts/ana-005-predictor-ui-report-svg-reflection-audit.json');

describe('ANA-005 Predictor UI/报告/SVG Oracle 表面隔离门禁', () => {
  it('保留只读范围、空模板结构和完整阻塞证据', () => {
    expect(existsSync(evidencePath)).toBe(true);
    const evidence = JSON.parse(readFileSync(evidencePath, 'utf8').replace(/^\uFEFF/, '')) as SurfaceEvidence;

    expect(evidence).toMatchObject({
      status: 'blocked',
      parityStatus: 'oracle-predictor-ui-best-report-svg-golden-missing',
      scope: {
        oracleExampleWorkbooksOpened: false,
        oracleExampleWorkbooksWritten: false,
        macrosExecuted: false,
        privateOraclePayloadRead: false,
        predictorReportTemplatesReadAsBytes: true,
        predictorReportLegacyOleDecoded: false,
        predictorNetMethodsInvoked: false,
      },
    });

    for (const template of [evidence.templates.predictorReportXLTM, evidence.templates.reportXLTM]) {
      expect(template.container.workbookSheetNames).toEqual(['REPORT']);
      expect(template.container.worksheetDimension).toBe('E1:J1');
      expect(template.container.worksheetCellReferences).toEqual(['E1']);
      expect(template.container.worksheetFormulaCount).toBe(0);
      expect(template.container.hasVbaProjectEntry).toBe(false);
    }

    expect(evidence.publicDocumentation.documents).toHaveLength(6);
    expect(evidence.publicDocumentation.documents.every((document) => Object.values(document.contractChecks).some(Boolean))).toBe(true);
    expect(evidence.blockers.map((blocker) => blocker.id)).toEqual(expect.arrayContaining(['PREDICTOR-UI-001', 'PREDICTOR-REPORT-001', 'PREDICTOR-RENDER-001', 'PREDICTOR-API-001']));
    expect(evidence.recoveryConditions.length).toBeGreaterThanOrEqual(4);
  });
});
