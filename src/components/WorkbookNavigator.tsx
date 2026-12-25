import { ChevronLeft, Grid2X2, Pencil, Table2, Trash2, Variable } from 'lucide-react';
import type { CellData, CellKind, ModelObject, WorkbookModel } from '../types';

type WorkbookNavigatorProps = {
  workbooks: WorkbookModel[];
  workbook: WorkbookModel;
  activeSheet: string;
  selectedAddress: string;
  selectedCell?: CellData;
  kindLabels: Record<Exclude<CellKind, 'normal'>, string>;
  kindShort: Record<Exclude<CellKind, 'normal'>, string>;
  onCollapse: () => void;
  onSelectWorkbook: (id: string) => void;
  onSelectSheet: (sheet: string) => void;
  onSelectObject: (object: ModelObject) => void;
  onRenameObject: (object: ModelObject) => void;
  onDeleteObject: (object: ModelObject) => void;
};

export default function WorkbookNavigator({
  workbooks,
  workbook,
  activeSheet,
  selectedAddress,
  selectedCell,
  kindLabels,
  kindShort,
  onCollapse,
  onSelectWorkbook,
  onSelectSheet,
  onSelectObject,
  onRenameObject,
  onDeleteObject,
}: WorkbookNavigatorProps) {
  const selectedType = selectedCell?.kind && selectedCell.kind !== 'normal'
    ? kindLabels[selectedCell.kind]
    : selectedCell?.formula
      ? '公式单元格'
      : '普通单元格';

  return (
    <aside className="navigator" aria-label="工作簿导航器">
      <div className="navigator__header">
        <div><span>工作簿导航器</span><strong>{workbook.name}</strong></div>
        <button className="icon-button" type="button" aria-label="收起导航器" title="收起导航器" onClick={onCollapse}><ChevronLeft size={16} /></button>
      </div>
      <label className="workbook-select">
        <span>项目模型</span>
        <select aria-label="项目模型" value={workbook.id} onChange={(event) => onSelectWorkbook(event.target.value)}>
          {workbooks.map((book) => <option value={book.id} key={book.id}>{book.name}</option>)}
        </select>
      </label>
      <section className="nav-section">
        <h2><Table2 size={15} /> 工作表</h2>
        {workbook.sheets.map((sheet) => <button type="button" key={sheet} className={activeSheet === sheet ? 'is-active' : ''} onClick={() => onSelectSheet(sheet)}><Grid2X2 size={14} />{sheet}</button>)}
      </section>
      <section className="nav-section nav-section--objects">
        <h2><Variable size={15} /> 模型对象 <span>{workbook.objects.length}</span></h2>
        <div className="object-list">
          {workbook.objects.map((item) => (
            <div className={`object-row${selectedAddress === item.address ? ' is-selected' : ''}`} key={item.id}>
              <button type="button" className="object-row__main" onClick={() => onSelectObject(item)}><i className={`object-badge ${item.kind}`}>{kindShort[item.kind]}</i><span><strong>{item.name}</strong><small>{item.address} · {kindLabels[item.kind]}</small></span></button>
              <span className="object-row__actions">
                <button className="icon-button" type="button" aria-label={`重命名 ${item.name}`} title={`重命名 ${item.name}`} onClick={() => onRenameObject(item)}><Pencil size={13} /></button>
                <button className="icon-button" type="button" aria-label={`删除 ${item.name}`} title={`删除 ${item.name}`} onClick={() => onDeleteObject(item)}><Trash2 size={13} /></button>
              </span>
            </div>
          ))}
        </div>
      </section>
      <section className="selection-details"><h2>当前选区</h2><dl><dt>地址</dt><dd>{selectedAddress}</dd><dt>类型</dt><dd>{selectedType}</dd><dt>工作表</dt><dd>{activeSheet}</dd>{selectedCell?.comment && <><dt>批注</dt><dd title={selectedCell.comment}>{selectedCell.comment}</dd></>}</dl></section>
    </aside>
  );
}
