import { hashModelDocument } from '../engine/lineage';
import type { CellData, SheetCellMap } from '../types';

const MARKER = 'CBW_STAGE_SNAPSHOT_V1';
const PREFIX = 'XFA';

export function isFrozenStage(cells: Record<string, CellData>): boolean {
  return cells[`${PREFIX}1`]?.value === MARKER;
}

export function createStageSnapshot(source: SheetCellMap, sheet: string, modelVersion: string, responsible: string, now = new Date()): Record<string, CellData> {
  if (!responsible.trim()) throw new Error('阶段快照必须填写记录责任人。');
  if (!source[sheet] || isFrozenStage(source[sheet])) throw new Error('请选择可冻结的阶段草稿。');
  const snapshot = Object.fromEntries(Object.entries(source[sheet]).map(([address, cell]) => [address, { value: cell.value, kind: cell.kind }]));
  const metadata: Record<string, CellData> = {
    [`${PREFIX}1`]: { value: MARKER }, [`${PREFIX}2`]: { value: sheet },
    [`${PREFIX}3`]: { value: modelVersion }, [`${PREFIX}4`]: { value: now.toISOString() },
    [`${PREFIX}5`]: { value: responsible.trim() }, [`${PREFIX}6`]: { value: hashModelDocument(source) },
    [`${PREFIX}7`]: { value: '阶段数据快照，审批与签署由主平台完成。' },
  };
  const cells = { ...snapshot, ...metadata };
  cells[`${PREFIX}8`] = { value: hashModelDocument(cells) };
  return cells;
}

export function auditStageSnapshot(cells: Record<string, CellData>): boolean {
  if (!isFrozenStage(cells)) return false;
  const content = { ...cells };
  delete content[`${PREFIX}8`];
  return cells[`${PREFIX}8`]?.value === hashModelDocument(content);
}
