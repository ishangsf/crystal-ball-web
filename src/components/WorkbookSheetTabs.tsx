import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';

type WorkbookSheetTabsProps = {
  sheets: string[];
  activeSheet: string;
  onSelectSheet: (sheet: string) => void;
  onAddSheet?: () => void;
  onRenameSheet?: () => void;
  onDeleteSheet?: () => void;
  onFreezeStage?: () => void;
};

export default function WorkbookSheetTabs({ sheets, activeSheet, onSelectSheet, onAddSheet, onRenameSheet, onDeleteSheet, onFreezeStage }: WorkbookSheetTabsProps) {
  const activeIndex = sheets.indexOf(activeSheet);
  const selectRelative = (offset: number) => {
    if (!sheets.length) return;
    const nextIndex = (Math.max(0, activeIndex) + offset + sheets.length) % sheets.length;
    onSelectSheet(sheets[nextIndex]);
  };

  return (
    <div className="sheet-tabs">
      <button className="icon-button" type="button" aria-label="上一工作表" title="上一工作表" onClick={() => selectRelative(-1)}><ChevronLeft size={14} /></button>
      <button className="icon-button" type="button" aria-label="下一工作表" title="下一工作表" onClick={() => selectRelative(1)}><ChevronRight size={14} /></button>
      {sheets.map((sheet) => <button type="button" key={sheet} className={activeSheet === sheet ? 'is-active' : ''} onClick={() => onSelectSheet(sheet)}>{sheet}</button>)}
      <button className="icon-button" type="button" aria-label="新建工作表" title="新建工作表" disabled={!onAddSheet} onClick={onAddSheet}><Plus size={14} /></button>
      {onRenameSheet && <button type="button" onClick={onRenameSheet}>重命名工作表</button>}
      {onDeleteSheet && <button type="button" disabled={sheets.length <= 1} onClick={onDeleteSheet}>删除工作表</button>}
      {onFreezeStage && <button type="button" onClick={onFreezeStage}>冻结阶段快照</button>}
      <span className="sheet-tabs__spacer" />
      <span className="legend"><i className="object-badge assumption">假</i>假设 <i className="object-badge decision">决</i>决策变量 <i className="object-badge forecast">预</i>预测</span>
    </div>
  );
}
