import snapshot from '../fixtures/oracle-gjb-quality-reference.json';
import type { WorkbookModel } from '../../src/types';

/** Historical evidence is replayed against its own pinned model version. */
export function oracleGjbReference(): WorkbookModel {
  return structuredClone(snapshot.workbook) as WorkbookModel;
}
