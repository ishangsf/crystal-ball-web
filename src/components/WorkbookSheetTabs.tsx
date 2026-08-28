import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';

type WorkbookSheetTabsProps = {
  sheets: string[];
  activeSheet: string;
  onSelectSheet: (sheet: string) => void;
};

export default function WorkbookSheetTabs({ sheets, activeSheet, onSelectSheet }: WorkbookSheetTabsProps) {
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
      <button className="icon-button" type="button" aria-label="新建工作表" title="新建工作表" disabled><Plus size={14} /></button>
      <span className="sheet-tabs__spacer" />
      <span className="legend"><i className="object-badge assumption">假</i>假设 <i className="object-badge decision">决</i>决策变量 <i className="object-badge forecast">预</i>预测</span>
    </div>
  );
}
