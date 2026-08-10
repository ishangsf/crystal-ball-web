import {
  Activity,
  BarChart3,
  BookOpen,
  Box,
  Calculator,
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  CircleHelp,
  ClipboardList,
  Clock3,
  Copy,
  Database,
  FileBarChart,
  FileDown,
  FolderOpen,
  Gauge,
  Grid2X2,
  HelpCircle,
  Info,
  Layers3,
  LineChart,
  Minus,
  MoreHorizontal,
  MousePointer2,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Play,
  Plus,
  Redo2,
  RefreshCcw,
  RotateCcw,
  Save,
  Search,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Square,
  StepForward,
  Table2,
  Target,
  Trash2,
  TrendingUp,
  Undo2,
  Variable,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';
import { chartSeries, colLabels, distributions, trendSeries, workbooks } from './fixtures';
import type { CellKind, DemoCell, DialogId, ModelObject, SimulationStatus } from './types';

type WorkbookSession = {
  cells: Record<string, DemoCell>;
  objects: ModelObject[];
};

type Toast = { id: number; message: string; tone: 'info' | 'success' | 'warning' | 'error' };
type ChartType = 'Forecast' | 'Assumption' | 'Overlay' | 'Trend' | 'Sensitivity' | 'Scatter' | 'Comparison';
type ForecastPrefs = {
  view: string;
  position: string;
  openAfterRun: boolean;
  deterministicMarker: boolean;
  precisionEnabled: boolean;
  confidence: string;
  precision: string;
  filterEnabled: boolean;
  minimum: string;
  maximum: string;
  autoExtract: boolean;
  extractMetric: string;
};

const kindLabels: Record<Exclude<CellKind, 'normal'>, string> = {
  assumption: '假设',
  decision: '决策变量',
  forecast: '预测',
};

const kindShort: Record<Exclude<CellKind, 'normal'>, string> = {
  assumption: '假',
  decision: '决',
  forecast: '预',
};

const chartTypes: ChartType[] = ['Forecast', 'Assumption', 'Overlay', 'Trend', 'Sensitivity', 'Scatter', 'Comparison'];

const chartTypeLabels: Record<ChartType, string> = {
  Forecast: '预测',
  Assumption: '假设',
  Overlay: '叠加',
  Trend: '趋势',
  Sensitivity: '敏感性',
  Scatter: '散点',
  Comparison: '对比',
};

const ribbonTabLabels: Record<string, string> = {
  File: '文件',
  Home: '主页',
  'Crystal Ball': '水晶球',
  Data: '数据',
  View: '视图',
  Tools: '工具',
  Help: '帮助',
};

const reportTypeLabels: Record<string, string> = {
  Assumptions: '假设',
  'Decision Variables': '决策变量',
  Forecasts: '预测',
  Full: '完整报告',
  Index: '索引',
  Custom: '自定义',
  OptQuest: '优化求解',
  Predictor: '时间序列预测',
};

const reportSectionLabels: Record<string, string> = {
  'Model summary': '模型摘要',
  Assumptions: '假设',
  'Decision variables': '决策变量',
  Forecasts: '预测',
  Charts: '图表',
  Statistics: '统计量',
  Percentiles: '百分位数',
};

const extractTypeLabels: Record<string, string> = {
  Statistics: '统计量',
  Percentiles: '百分位数',
  'Chart Bins': '图表分箱',
  Sensitivity: '敏感性',
  Values: '数值',
};

const toolLabels: Record<string, string> = {
  'Batch Fit': '批量拟合',
  Bootstrap: '自助法',
  'Decision Table': '决策表',
  'Scenario Analysis': '情景分析',
  Tornado: '龙卷风图',
  'Data Analysis': '数据分析',
  EPM: '企业绩效管理',
};

const wizardTabLabels: Record<string, string> = {
  Welcome: '欢迎',
  'Decision Variables': '决策变量',
  Objectives: '目标',
  Constraints: '约束',
  Options: '选项',
  Results: '结果',
  'Input Data': '输入数据',
  Methods: '方法',
};

const helpTabLabels: Record<string, string> = {
  About: '关于',
  'Quick reference': '快速参考',
  Keyboard: '键盘快捷键',
  License: '许可说明',
};

const runTabLabels: Record<string, string> = {
  Trials: '试验',
  Sampling: '抽样',
  Speed: '速度',
  Options: '选项',
  Statistics: '统计量',
};

const forecastTabLabels: Record<string, string> = {
  Window: '窗口',
  Precision: '精度',
  Filter: '筛选',
  'Auto Extract': '自动提取',
};

const fitTabLabels: Record<string, string> = {
  Data: '数据源',
  Candidates: '候选分布',
  Options: '排序设置',
  Results: '结果预览',
};

const cellPrefTabLabels: Record<string, string> = {
  Assumptions: '假设',
  'Decision Variables': '决策变量',
  Forecasts: '预测',
};

const tabLabels: Record<string, string> = {
  Basic: '基础',
  All: '全部',
  Favorites: '收藏',
  List: '列表',
  Matrix: '矩阵',
  ...runTabLabels,
  ...forecastTabLabels,
  ...fitTabLabels,
  ...cellPrefTabLabels,
};

const distributionAriaLabels: Record<string, string> = {
  normal: '正态分布',
  triangular: '三角分布',
  uniform: '均匀分布',
  lognormal: '对数正态分布',
  'yes-no': '是-否分布',
  'discrete-uniform': '离散均匀分布',
  beta: '贝塔分布',
  weibull: '威布尔分布',
  poisson: '泊松分布',
};

const distributionDefaults: Record<string, string[]> = {
  normal: ['0', '1'],
  triangular: ['0', '0.5', '1'],
  uniform: ['0', '1'],
  lognormal: ['0', '1', '0.25'],
  'yes-no': ['0.5'],
  'discrete-uniform': ['0', '10', '1'],
  beta: ['0', '1', '2', '2'],
  weibull: ['0', '1', '1.5'],
  poisson: ['1'],
};

const defaultForecastPrefs: ForecastPrefs = {
  view: '概率',
  position: '自动',
  openAfterRun: true,
  deterministicMarker: true,
  precisionEnabled: false,
  confidence: '95%',
  precision: '0.05',
  filterEnabled: false,
  minimum: '',
  maximum: '',
  autoExtract: false,
  extractMetric: '统计量和百分位数',
};

const fitResults = [
  { id: 'normal', score: '0.214', probability: '0.037', error: '0.041' },
  { id: 'lognormal', score: '0.286', probability: '0.052', error: '0.048' },
  { id: 'weibull', score: '0.341', probability: '0.064', error: '0.057' },
  { id: 'triangular', score: '0.478', probability: '0.091', error: '0.073' },
  { id: 'beta', score: '0.536', probability: '0.108', error: '0.081' },
  { id: 'uniform', score: '0.604', probability: '0.126', error: '0.089' },
  { id: 'poisson', score: '0.672', probability: '0.142', error: '0.097' },
  { id: 'discrete-uniform', score: '0.741', probability: '0.164', error: '0.108' },
  { id: 'yes-no', score: '0.893', probability: '0.201', error: '0.126' },
];

const cx = (...names: Array<string | false | undefined>) => names.filter(Boolean).join(' ');

function RibbonButton({
  icon,
  label,
  sublabel,
  onClick,
  disabled,
  split,
  compact,
}: {
  icon: ReactNode;
  label: string;
  sublabel?: string;
  onClick: () => void;
  disabled?: boolean;
  split?: boolean;
  compact?: boolean;
}) {
  return (
    <button
      className={cx('ribbon-command', compact && 'ribbon-command--compact')}
      onClick={onClick}
      disabled={disabled}
      title={`${label}${sublabel ? ` - ${sublabel}` : ''}`}
      aria-label={`${label}${sublabel ? `，${sublabel}` : ''}`}
    >
      <span className="ribbon-command__icon">{icon}</span>
      <span className="ribbon-command__label">{label}</span>
      {sublabel && <span className="ribbon-command__sub">{sublabel}</span>}
      {split && <ChevronDown size={12} aria-hidden="true" />}
    </button>
  );
}

function IconButton({
  label,
  children,
  onClick,
  disabled,
  active,
}: {
  label: string;
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  active?: boolean;
}) {
  return (
    <button
      className={cx('icon-button', active && 'is-active')}
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      type="button"
    >
      {children}
    </button>
  );
}

function Modal({
  title,
  subtitle,
  icon,
  children,
  footer,
  onClose,
  size = 'medium',
}: {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  size?: 'small' | 'medium' | 'wide' | 'large';
}) {
  const modalRef = useRef<HTMLElement>(null);
  const closeHandlerRef = useRef(onClose);
  closeHandlerRef.current = onClose;
  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const modal = modalRef.current;
    const focusableSelector = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex="-1"])';
    modal?.querySelector<HTMLElement>(focusableSelector)?.focus();
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeHandlerRef.current();
        return;
      }
      if (event.key !== 'Tab' || !modal) return;
      const focusable = Array.from(modal.querySelectorAll<HTMLElement>(focusableSelector));
      if (focusable.length === 0) {
        event.preventDefault();
        modal.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      previouslyFocused?.focus();
    };
  }, []);

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section ref={modalRef} className={cx('modal', `modal--${size}`)} role="dialog" aria-modal="true" aria-labelledby="dialog-title" tabIndex={-1}>
        <header className="modal__header">
          <div className="modal__identity">
            {icon && <span className="modal__icon">{icon}</span>}
            <div>
              <h2 id="dialog-title">{title}</h2>
              {subtitle && <p>{subtitle}</p>}
            </div>
          </div>
          <IconButton label="关闭窗口" onClick={onClose}><X size={18} /></IconButton>
        </header>
        <div className="modal__body">{children}</div>
        {footer && <footer className="modal__footer">{footer}</footer>}
      </section>
    </div>
  );
}

function Button({
  children,
  onClick,
  variant = 'secondary',
  disabled,
  type = 'button',
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  disabled?: boolean;
  type?: 'button' | 'submit';
}) {
  return <button className={cx('button', `button--${variant}`)} onClick={onClick} disabled={disabled} type={type}>{children}</button>;
}

function Tabs({ items, value, onChange, label }: { items: string[]; value: string; onChange: (value: string) => void; label: string }) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {items.map((item) => (
        <button key={item} role="tab" aria-selected={value === item} className={cx('tab', value === item && 'is-active')} onClick={() => onChange(item)}>
          {tabLabels[item] ?? item}
        </button>
      ))}
    </div>
  );
}

function Field({ label, children, error, hint, wide }: { label: string; children: ReactNode; error?: string; hint?: string; wide?: boolean }) {
  return (
    <label className={cx('field', wide && 'field--wide')}>
      <span className="field__label">{label}</span>
      {children}
      {hint && !error && <span className="field__hint">{hint}</span>}
      {error && <span className="field__error" role="alert">{error}</span>}
    </label>
  );
}

function DemoBadge() {
  return <span className="demo-badge">演示结果 · 静态示例</span>;
}

function DistributionCurve({ type, large = false }: { type: string; large?: boolean }) {
  const path = type === 'uniform'
    ? 'M10 78 L28 78 L28 32 L132 32 L132 78 L150 78'
    : type === 'triangular'
      ? 'M10 78 L35 78 L91 20 L136 78 L150 78'
      : type === 'lognormal'
        ? 'M10 78 C35 78 35 23 63 21 C91 20 91 65 150 78'
        : type === 'yes-no'
          ? 'M10 78 L35 78 L35 40 L48 40 L48 78 M108 78 L108 24 L121 24 L121 78 L150 78'
          : type === 'discrete-uniform'
            ? 'M20 78 L20 45 M45 78 L45 45 M70 78 L70 45 M95 78 L95 45 M120 78 L120 45 M145 78 L145 45'
            : 'M10 78 C28 78 43 69 54 49 C65 27 76 18 85 18 C98 18 109 33 120 54 C130 71 141 78 150 78';
  return (
    <svg className={cx('distribution-curve', large && 'distribution-curve--large')} viewBox="0 0 160 90" role="img" aria-label={`${distributionAriaLabels[type] ?? '概率分布'}静态曲线示意`}>
      <path className="curve-axis" d="M8 78 H152" />
      <path className="curve-fill" d={`${path} L150 78 L10 78 Z`} />
      <path className="curve-line" d={path} />
    </svg>
  );
}

function FitPreview({ type }: { type: string }) {
  const curve = type === 'lognormal'
    ? 'M44 185 C92 184 105 95 178 52 C246 13 292 80 325 130 C360 181 427 185 530 185'
    : type === 'weibull'
      ? 'M44 185 C76 183 92 139 128 92 C171 37 227 24 280 58 C332 91 367 157 530 185'
      : type === 'triangular'
        ? 'M44 185 L128 185 L286 38 L474 185 L530 185'
        : type === 'beta'
          ? 'M44 185 C83 184 98 127 151 72 C211 11 297 29 342 87 C386 143 419 184 530 185'
          : 'M44 185 C109 184 136 158 181 91 C214 42 245 31 286 31 C327 31 358 42 391 91 C436 158 463 184 530 185';
  return <svg className="fit-chart" viewBox="0 0 570 225" role="img" aria-label={`${distributionAriaLabels[type] ?? '概率分布'}拟合静态预览`}><path className="fit-chart__grid" d="M44 38 H535 M44 87 H535 M44 136 H535 M44 185 H535" /><path className="fit-chart__axis" d="M44 22 V185 H538" />{[34, 58, 82, 116, 154, 188, 213, 229, 210, 179, 137, 98, 67, 44].map((height, index) => <rect key={index} x={55 + index * 33} y={185 - height * .62} width="25" height={height * .62} />)}<path className="fit-chart__curve" d={curve} /><text x="252" y="213">演示样本值</text><text x="5" y="32">频率</text></svg>;
}

function formatCell(cell?: DemoCell) {
  if (!cell) return '';
  if (typeof cell.value === 'number') {
    if (cell.value > 0 && cell.value < 1) return `${(cell.value * 100).toFixed(1)}%`;
    return cell.value.toLocaleString('zh-CN');
  }
  return cell.value;
}

function parseAddress(address: string) {
  const match = /^([A-Z])(\d{1,3})$/.exec(address.toUpperCase());
  if (!match) return null;
  const col = match[1].charCodeAt(0) - 65;
  const row = Number(match[2]) - 1;
  if (col < 0 || col > 25 || row < 0 || row > 99) return null;
  return { col, row, address: `${match[1]}${row + 1}` };
}

function App() {
  const [sessions, setSessions] = useState<Record<string, WorkbookSession>>(() =>
    Object.fromEntries(workbooks.map((book) => [book.id, { cells: { ...book.cells }, objects: [...book.objects] }])),
  );
  const [workbookId, setWorkbookId] = useState(workbooks[0].id);
  const workbook = workbooks.find((book) => book.id === workbookId) ?? workbooks[0];
  const session = sessions[workbook.id];
  const [activeSheet, setActiveSheet] = useState(workbook.activeSheet);
  const [selectedAddress, setSelectedAddress] = useState('C5');
  const [dialog, setDialog] = useState<DialogId>('welcome');
  const [ribbonTab, setRibbonTab] = useState('Crystal Ball');
  const [sideOpen, setSideOpen] = useState(true);
  const [toast, setToast] = useState<Toast | null>(null);
  const [simulation, setSimulation] = useState<{ status: SimulationStatus; trial: number; maxTrials: number; hasResults: boolean }>({ status: 'idle', trial: 0, maxTrials: 5000, hasResults: false });
  const [chartType, setChartType] = useState<ChartType>('Forecast');
  const [zoom, setZoom] = useState(100);
  const [distributionId, setDistributionId] = useState('normal');
  const [galleryCategory, setGalleryCategory] = useState('Basic');
  const [gallerySearch, setGallerySearch] = useState('');
  const [favorites, setFavorites] = useState<string[]>(['normal', 'triangular']);
  const [fitTab, setFitTab] = useState('Data');
  const [fitRange, setFitRange] = useState('现金流模型!C5:C24');
  const [fitOrientation, setFitOrientation] = useState('列');
  const [fitHasHeader, setFitHasHeader] = useState(false);
  const [fitCandidates, setFitCandidates] = useState<string[]>(['normal', 'triangular', 'uniform', 'lognormal', 'beta', 'weibull']);
  const [fitMetric, setFitMetric] = useState('安德森-达令');
  const [fitParameterMode, setFitParameterMode] = useState('自动估计');
  const [fitBinCount, setFitBinCount] = useState('12');
  const [fitExcludeOutliers, setFitExcludeOutliers] = useState(false);
  const [fitPreviewReady, setFitPreviewReady] = useState(false);
  const [fitResultId, setFitResultId] = useState('normal');
  const [assumptionName, setAssumptionName] = useState('新建假设');
  const [assumptionParams, setAssumptionParams] = useState<Record<string, string[]>>(() => ({ ...distributionDefaults }));
  const [definitionMore, setDefinitionMore] = useState(false);
  const [decisionName, setDecisionName] = useState('新建决策变量');
  const [decisionLower, setDecisionLower] = useState('0');
  const [decisionUpper, setDecisionUpper] = useState('100');
  const [decisionType, setDecisionType] = useState<'Continuous' | 'Discrete'>('Continuous');
  const [decisionStep, setDecisionStep] = useState('1');
  const [forecastName, setForecastName] = useState('新建预测');
  const [forecastUnits, setForecastUnits] = useState('数值');
  const [forecastTab, setForecastTab] = useState('Window');
  const [forecastPrefs, setForecastPrefs] = useState<ForecastPrefs>(defaultForecastPrefs);
  const [correlationView, setCorrelationView] = useState('List');
  const [correlationValue, setCorrelationValue] = useState('0.50');
  const [runTab, setRunTab] = useState('Trials');
  const [runPrefs, setRunPrefs] = useState({
    trials: '5000', seed: '999', sampleSize: '500', method: 'Monte Carlo', speed: 'Normal',
    stopErrors: true, precision: false, sameSequence: true, storeValues: true, correlations: true,
    assumeZeroes: false, macros: false, showPanel: true, leaveOpen: false, percentile: 'Above a value', format: 'Percentile', capability: false,
  });
  const [controlMore, setControlMore] = useState(true);
  const [cellPrefTab, setCellPrefTab] = useState('Assumptions');
  const [cellColor, setCellColor] = useState('#dbeafe');
  const [cellPattern, setCellPattern] = useState('Solid');
  const [addComment, setAddComment] = useState(true);
  const [reportType, setReportType] = useState('Full');
  const [reportSections, setReportSections] = useState(['Model summary', 'Assumptions', 'Decision variables', 'Forecasts', 'Charts', 'Statistics', 'Percentiles']);
  const [extractTypes, setExtractTypes] = useState(['Statistics', 'Percentiles']);
  const [percentiles, setPercentiles] = useState('10, 25, 50, 75, 90');
  const [toolSelection, setToolSelection] = useState('Batch Fit');
  const [optTab, setOptTab] = useState('Welcome');
  const [predictorTab, setPredictorTab] = useState('Welcome');
  const [formulaDraft, setFormulaDraft] = useState('');
  const dialogRef = useRef<DialogId>(dialog);
  const ownsHistoryEntry = useRef(false);

  const selectedCell = session.cells[selectedAddress];
  const assumptions = session.objects.filter((item) => item.kind === 'assumption');
  const decisions = session.objects.filter((item) => item.kind === 'decision');
  const forecasts = session.objects.filter((item) => item.kind === 'forecast');

  const notify = (message: string, tone: Toast['tone'] = 'info') => setToast({ id: Date.now(), message, tone });

  useEffect(() => {
    setFormulaDraft(selectedCell?.formula ?? String(selectedCell?.value ?? ''));
  }, [selectedAddress, selectedCell?.formula, selectedCell?.value]);

  useEffect(() => {
    if (simulation.status !== 'running') return;
    const timer = window.setInterval(() => {
      setSimulation((current) => {
        const next = Math.min(current.maxTrials, current.trial + 85);
        if (next >= current.maxTrials) {
          window.clearInterval(timer);
          setToast({ id: Date.now(), message: '演示运行已到达预置试验上限，静态结果已可查看。', tone: 'success' });
          return { ...current, trial: next, status: 'stopped', hasResults: true };
        }
        return { ...current, trial: next };
      });
    }, 120);
    return () => window.clearInterval(timer);
  }, [simulation.status]);

  useEffect(() => {
    dialogRef.current = dialog;
    if (dialog && !ownsHistoryEntry.current) {
      window.history.pushState({ ...window.history.state, crystalBallDialog: true }, '');
      ownsHistoryEntry.current = true;
    } else if (!dialog && ownsHistoryEntry.current && window.history.state?.crystalBallDialog) {
      ownsHistoryEntry.current = false;
      window.history.back();
    }
  }, [dialog]);

  useEffect(() => {
    const closeOnBack = () => {
      if (!dialogRef.current) return;
      ownsHistoryEntry.current = false;
      dialogRef.current = null;
      setDialog(null);
    };
    window.addEventListener('popstate', closeOnBack);
    return () => window.removeEventListener('popstate', closeOnBack);
  }, []);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dialog && dialog !== 'welcome' && dialog !== 'control-panel') event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dialog]);

  const updateSession = (mutator: (current: WorkbookSession) => WorkbookSession) => {
    setSessions((current) => ({ ...current, [workbook.id]: mutator(current[workbook.id]) }));
  };

  const switchWorkbook = (id: string) => {
    const next = workbooks.find((book) => book.id === id);
    if (!next) return;
    setWorkbookId(id);
    setActiveSheet(next.activeSheet);
    setSelectedAddress(next.objects[0]?.address ?? 'A1');
    setSimulation({ status: 'idle', trial: 0, maxTrials: Number(runPrefs.trials) || 5000, hasResults: false });
    notify(`已打开 ${next.file} 的临时演示会话。`, 'success');
  };

  const selectObject = (item: ModelObject) => {
    setActiveSheet(item.sheet);
    setSelectedAddress(item.address);
    notify(`已定位到 ${item.address} · ${item.name}`);
  };

  const renameObject = (item: ModelObject) => {
    const next = window.prompt('输入新的对象名称', item.name)?.trim();
    if (!next || next === item.name) return;
    updateSession((current) => ({ ...current, objects: current.objects.map((candidate) => candidate.id === item.id ? { ...candidate, name: next } : candidate) }));
    notify(`对象已重命名为 ${next}。`, 'success');
  };

  const deleteObject = (item: ModelObject) => {
    if (!window.confirm(`删除 ${item.name} 的 ${kindLabels[item.kind]} 定义？单元格值将保留。`)) return;
    updateSession((current) => ({
      cells: { ...current.cells, [item.address]: { ...current.cells[item.address], kind: 'normal' } },
      objects: current.objects.filter((candidate) => candidate.id !== item.id),
    }));
    notify(`${item.name} 定义已删除。`, 'success');
  };

  const selectedCanBeInput = !selectedCell?.formula && (selectedCell === undefined || selectedCell.value === '' || typeof selectedCell.value === 'number');
  const openInputDefinition = (kind: 'assumption' | 'decision') => {
    if (!selectedCanBeInput) {
      notify(`${selectedAddress} 是文本或公式单元格，不能定义为 ${kindLabels[kind]}。`, 'error');
      return;
    }
    const existing = session.objects.find((item) => item.address === selectedAddress && item.kind === kind);
    if (kind === 'assumption') {
      setAssumptionName(existing?.name ?? `${workbook.name} 假设`);
      setDialog('gallery');
    } else {
      setDecisionName(existing?.name ?? `${workbook.name} 决策变量`);
      setDialog('decision');
    }
  };

  const openForecast = () => {
    if (!selectedCell?.formula && selectedCell?.kind !== 'forecast') {
      notify(`${selectedAddress} 没有公式。预测需要公式或演示结果单元格。`, 'error');
      return;
    }
    const existing = session.objects.find((item) => item.address === selectedAddress && item.kind === 'forecast');
    setForecastName(existing?.name ?? `${workbook.name} 预测`);
    setDialog('forecast');
  };

  const saveDefinition = (kind: ModelObject['kind'], name: string) => {
    updateSession((current) => {
      const existing = current.objects.find((item) => item.address === selectedAddress && item.kind === kind);
      const nextObject: ModelObject = existing
        ? { ...existing, name }
        : { id: `${workbook.id}-${kind}-${Date.now()}`, address: selectedAddress, name, kind, sheet: activeSheet };
      return {
        cells: { ...current.cells, [selectedAddress]: { value: current.cells[selectedAddress]?.value ?? 0, formula: current.cells[selectedAddress]?.formula, kind } },
        objects: [...current.objects.filter((item) => !(item.address === selectedAddress && item.kind === kind)), nextObject],
      };
    });
    notify(`${selectedAddress} 已保存为 ${kindLabels[kind]}；仅更新会话配置。`, 'success');
  };

  const startDemo = () => {
    const max = Math.max(1, Number(runPrefs.trials) || 5000);
    setSimulation((current) => ({ ...current, maxTrials: max, status: 'running', hasResults: false }));
    setDialog('control-panel');
    notify('演示运行已启动；计数器不执行真实模拟。');
  };

  const stopDemo = () => {
    setSimulation((current) => ({ ...current, status: 'stopped', hasResults: current.trial > 0 }));
    notify('演示已停止，当前静态快照已保留。', 'warning');
  };

  const singleStep = () => {
    setSimulation((current) => ({ ...current, status: 'paused', trial: Math.min(current.maxTrials, current.trial + 1), hasResults: true }));
    setDialog('control-panel');
    notify('已执行 1 个演示单步；未进行公式求值。');
  };

  const resetDemo = () => {
    if ((simulation.trial > 0 || simulation.hasResults) && !window.confirm('重置将清除演示试验和结果快照，但保留所有模型定义。继续吗？')) return;
    setSimulation((current) => ({ ...current, status: 'idle', trial: 0, hasResults: false }));
    notify('演示运行状态已重置；模型定义仍保留。', 'success');
  };

  const loadSnapshot = () => {
    setSimulation((current) => ({ ...current, status: 'stopped', trial: current.maxTrials, hasResults: true }));
    notify('已加载内置静态结果快照。', 'success');
  };

  const updateSelectedCell = () => {
    const value = formulaDraft.trim();
    updateSession((current) => ({
      ...current,
      cells: {
        ...current.cells,
        [selectedAddress]: value.startsWith('=')
          ? { ...current.cells[selectedAddress], value: '演示公式', formula: value }
          : { ...current.cells[selectedAddress], value },
      },
    }));
    notify(`${selectedAddress} 的演示内容已更新。`, 'success');
  };

  const gridKeyDown = (event: KeyboardEvent<HTMLTableCellElement>, address: string) => {
    const parsed = parseAddress(address);
    if (!parsed) return;
    let { col, row } = parsed;
    if (event.key === 'ArrowUp') row--;
    else if (event.key === 'ArrowDown') row++;
    else if (event.key === 'ArrowLeft') col--;
    else if (event.key === 'ArrowRight') col++;
    else return;
    event.preventDefault();
    col = Math.min(25, Math.max(0, col));
    row = Math.min(99, Math.max(0, row));
    const next = `${colLabels[col]}${row + 1}`;
    setSelectedAddress(next);
    window.requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-address="${next}"]`)?.focus());
  };

  const handleAddressInput = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    const parsed = parseAddress(event.currentTarget.value);
    if (!parsed) {
      notify('请输入 A1 到 Z100 范围内的单元格地址。', 'error');
      event.currentTarget.value = selectedAddress;
      return;
    }
    setSelectedAddress(parsed.address);
  };

  const renderRibbon = () => {
    if (ribbonTab !== 'Crystal Ball') {
      const placeholder = ribbonTab === 'Help' ? '帮助与产品信息' : `${ribbonTabLabels[ribbonTab] ?? ribbonTab}工作表工具`;
      return (
        <div className="ribbon-placeholder">
          <RibbonButton icon={<FolderOpen size={25} />} label="示例" sublabel="示例工作簿" onClick={() => setDialog('welcome')} />
          <RibbonButton icon={<Settings2 size={25} />} label="偏好设置" sublabel="界面设置" onClick={() => setDialog('cell-preferences')} />
          <RibbonButton icon={<CircleHelp size={25} />} label={placeholder} sublabel="查看说明" onClick={() => setDialog('help')} />
        </div>
      );
    }
    return (
        <div className="ribbon-groups" aria-label="水晶球命令">
        <div className="ribbon-group">
          <div className="ribbon-group__commands">
            <RibbonButton icon={<Sparkles size={25} />} label="定义假设" sublabel="配置概率分布" onClick={() => openInputDefinition('assumption')} />
            <RibbonButton icon={<SlidersHorizontal size={25} />} label="定义决策变量" sublabel="设置上下限" onClick={() => openInputDefinition('decision')} />
            <RibbonButton icon={<Target size={25} />} label="定义预测" sublabel="配置预测对象" onClick={openForecast} />
            <RibbonButton icon={<Layers3 size={25} />} label="相关性" sublabel="设置相关系数" onClick={() => setDialog('correlations')} compact />
          </div>
          <span className="ribbon-group__name">定义</span>
        </div>
        <div className="ribbon-group">
          <div className="ribbon-group__commands">
            <RibbonButton icon={<Play size={26} />} label={simulation.status === 'paused' || simulation.status === 'stopped' ? '继续' : '开始'} sublabel="演示运行" onClick={startDemo} disabled={simulation.status === 'running'} />
            <RibbonButton icon={<StepForward size={25} />} label="单步" sublabel="逐步运行" onClick={singleStep} disabled={simulation.status === 'running'} />
            <RibbonButton icon={<Square size={25} />} label="停止" sublabel="停止运行" onClick={stopDemo} disabled={simulation.status !== 'running'} />
            <RibbonButton icon={<RotateCcw size={24} />} label="重置" sublabel="重置运行" onClick={resetDemo} disabled={simulation.trial === 0 && !simulation.hasResults} compact />
            <RibbonButton icon={<Gauge size={24} />} label="运行偏好" sublabel="运行设置" onClick={() => setDialog('run-preferences')} compact />
          </div>
          <span className="ribbon-group__name">运行</span>
        </div>
        <div className="ribbon-group">
          <div className="ribbon-group__commands">
            <RibbonButton icon={<BarChart3 size={26} />} label="查看图表" sublabel="查看结果图表" split onClick={() => setDialog('charts')} />
            <RibbonButton icon={<FileBarChart size={25} />} label="创建报告" sublabel="生成结果报告" onClick={() => setDialog('report')} />
            <RibbonButton icon={<FileDown size={25} />} label="提取数据" sublabel="提取结果数据" onClick={() => setDialog('extract-data')} />
          </div>
          <span className="ribbon-group__name">分析</span>
        </div>
        <div className="ribbon-group ribbon-group--tools">
          <div className="ribbon-group__commands">
            <RibbonButton icon={<Target size={25} />} label="优化求解" sublabel="优化工作流" onClick={() => setDialog('optquest')} />
            <RibbonButton icon={<TrendingUp size={25} />} label="时间序列预测" sublabel="预测工作流" onClick={() => setDialog('predictor')} />
            <RibbonButton icon={<Box size={24} />} label="更多工具" sublabel="扩展工具" onClick={() => setDialog('more-tools')} compact />
            <RibbonButton icon={<Settings2 size={24} />} label="单元格偏好" sublabel="对象显示设置" onClick={() => setDialog('cell-preferences')} compact />
          </div>
          <span className="ribbon-group__name">工具</span>
        </div>
        <div className="ribbon-group ribbon-group--help">
          <div className="ribbon-group__commands">
            <RibbonButton icon={<CircleHelp size={25} />} label="帮助" sublabel="帮助与关于" onClick={() => setDialog('help')} />
          </div>
          <span className="ribbon-group__name">帮助</span>
        </div>
      </div>
    );
  };

  const decisionErrors = {
    bounds: Number(decisionLower) > Number(decisionUpper) ? '下界不能大于上界。' : '',
    lower: decisionLower.trim() === '' || !Number.isFinite(Number(decisionLower)) ? '请输入有效下界。' : '',
    upper: decisionUpper.trim() === '' || !Number.isFinite(Number(decisionUpper)) ? '请输入有效上界。' : '',
    step: decisionType === 'Discrete' && (!(Number(decisionStep) > 0)) ? '离散步长必须大于 0。' : '',
  };
  const decisionValid = decisionName.trim() !== '' && !Object.values(decisionErrors).some(Boolean);
  const corrNumber = Number(correlationValue);
  const correlationError = correlationValue.trim() === '' || !Number.isFinite(corrNumber) || corrNumber < -1 || corrNumber > 1 ? '系数必须介于 -1.0 与 1.0。' : '';
  const percentileError = percentiles.split(',').some((item) => item.trim() === '' || !Number.isFinite(Number(item.trim())) || Number(item.trim()) < 0 || Number(item.trim()) > 100)
    ? '使用逗号分隔 0 到 100 的数字。'
    : '';
  const fitRangeError = /^[^!]+![A-Z]+\d+:[A-Z]+\d+$/i.test(fitRange.trim()) ? '' : '请输入“工作表!A1:A100”格式的连续区域。';
  const fitTabs = Object.keys(fitTabLabels);
  const fitTabIndex = fitTabs.indexOf(fitTab);
  const eligibleFitResults = fitResults.filter((result) => fitCandidates.includes(result.id));
  const bestFit = eligibleFitResults[0];
  const selectedDistribution = distributions.find((item) => item.id === distributionId) ?? distributions[0];
  const currentAssumptionParams = assumptionParams[selectedDistribution.id] ?? distributionDefaults[selectedDistribution.id] ?? selectedDistribution.params.map(() => '0');
  const assumptionParamErrors = selectedDistribution.params.map((parameter, index) => {
    const value = currentAssumptionParams[index];
    if (value?.trim() === '' || !Number.isFinite(Number(value))) return `请输入有效的${parameter}。`;
    if ((parameter === '标准差' || parameter === '尺度' || parameter === '形状' || parameter === '阿尔法参数' || parameter === '贝塔参数' || parameter === '步长' || parameter === '发生率') && Number(value) <= 0) return `${parameter}必须大于 0。`;
    if (parameter === '“是”的概率' && (Number(value) < 0 || Number(value) > 1)) return '概率必须介于 0 与 1。';
    return '';
  });
  if (['triangular', 'uniform', 'discrete-uniform', 'beta'].includes(selectedDistribution.id) && Number(currentAssumptionParams[0]) > Number(currentAssumptionParams[1])) {
    assumptionParamErrors[0] = '最小值不能大于最大值。';
  }
  if (selectedDistribution.id === 'triangular' && (Number(currentAssumptionParams[1]) < Number(currentAssumptionParams[0]) || Number(currentAssumptionParams[1]) > Number(currentAssumptionParams[2]))) {
    assumptionParamErrors[1] = '最可能值必须位于最小值与最大值之间。';
  }
  const assumptionValid = assumptionName.trim() !== '' && !assumptionParamErrors.some(Boolean);
  const forecastPrecisionError = forecastPrefs.precision.trim() === '' || !(Number(forecastPrefs.precision) > 0) ? '精度必须大于 0。' : '';
  const forecastFilterError = forecastPrefs.filterEnabled && forecastPrefs.minimum !== '' && forecastPrefs.maximum !== '' && Number(forecastPrefs.minimum) > Number(forecastPrefs.maximum)
    ? '最小值不能大于最大值。'
    : '';
  const forecastValid = forecastName.trim() !== '' && (!forecastPrefs.precisionEnabled || !forecastPrecisionError) && !forecastFilterError;

  const footer = (onApply: () => void, valid = true, defaults?: () => void) => (
    <>
      {defaults && <Button variant="ghost" onClick={defaults}>默认值</Button>}
      <span className="footer-spacer" />
      <Button onClick={() => setDialog(null)}>取消</Button>
      <Button onClick={onApply} disabled={!valid}>应用</Button>
      <Button variant="primary" disabled={!valid} onClick={() => { onApply(); setDialog(null); }}>确定</Button>
    </>
  );

  const renderDialog = () => {
    if (!dialog) return null;
    if (dialog === 'welcome') {
      return (
        <Modal title="水晶球网页版" subtitle="选择内置示例开始临时演示会话" icon={<Sparkles size={20} />} onClose={() => setDialog(null)} size="large">
          <Welcome workbooks={workbooks} selected={workbookId} onOpen={(id) => { switchWorkbook(id); setDialog(null); }} onSelect={setWorkbookId} />
        </Modal>
      );
    }
    if (dialog === 'gallery') {
      const filtered = distributions.filter((item) => {
        const inCategory = galleryCategory === 'All' || (galleryCategory === 'Favorites' ? favorites.includes(item.id) : item.group === 'Basic');
        return inCategory && `${item.name} ${item.zh}`.toLowerCase().includes(gallerySearch.toLowerCase());
      });
      const selected = distributions.find((item) => item.id === distributionId) ?? distributions[0];
      return (
         <Modal title="分布库" subtitle={`为 ${activeSheet}!${selectedAddress} 选择概率分布`} icon={<Sparkles size={20} />} onClose={() => setDialog(null)} size="large" footer={<><Button onClick={() => { const column = selectedAddress.replace(/\d+$/, ''); const startRow = Number(selectedAddress.match(/\d+$/)?.[0] ?? 1); setFitRange(`${activeSheet}!${selectedAddress}:${column}${Math.max(startRow + 19, 24)}`); setFitTab('Data'); setFitPreviewReady(false); setDialog('distribution-fit'); }}><Activity size={14} /> 拟合…</Button><span className="footer-spacer" /><Button onClick={() => setDialog(null)}>取消</Button><Button variant="primary" onClick={() => setDialog('assumption')}>继续</Button></>}>
          <div className="gallery-layout">
            <aside className="gallery-sidebar">
              <Tabs items={['Basic', 'All', 'Favorites']} value={galleryCategory} onChange={setGalleryCategory} label="分布分类" />
              <label className="search-box"><Search size={15} /><input value={gallerySearch} onChange={(event) => setGallerySearch(event.target.value)} placeholder="搜索概率分布" aria-label="搜索分布" /></label>
              <div className="distribution-grid">
                {filtered.map((item) => (
                  <button key={item.id} className={cx('distribution-card', distributionId === item.id && 'is-selected')} onClick={() => setDistributionId(item.id)}>
                    <DistributionCurve type={item.id} />
                    <strong>{item.name}</strong><span>{item.zh}</span>
                  </button>
                ))}
              </div>
            </aside>
            <section className="gallery-detail">
              <div className="section-heading"><div><span className="eyebrow">已选分布</span><h3>{selected.name}</h3></div><IconButton label={favorites.includes(selected.id) ? '从收藏移除' : '添加到收藏'} active={favorites.includes(selected.id)} onClick={() => setFavorites((current) => current.includes(selected.id) ? current.filter((id) => id !== selected.id) : [...current, selected.id])}><Sparkles size={17} /></IconButton></div>
              <DistributionCurve type={selected.id} large />
              <p className="detail-copy">{selected.description}</p>
              <div className="parameter-list"><strong>参数</strong>{selected.params.map((param, index) => <div key={param}><span>{param}</span><code>{index === 0 ? '0.00' : '1.00'}</code></div>)}</div>
              <div className="notice notice--info"><Info size={16} /><span>选择分布只配置界面元数据，不进行拟合或随机抽样。</span></div>
            </section>
          </div>
        </Modal>
      );
    }
    if (dialog === 'distribution-fit') {
      const selectedFitResult = eligibleFitResults.find((result) => result.id === fitResultId) ?? bestFit;
      const selectedFitDistribution = distributions.find((item) => item.id === selectedFitResult?.id) ?? distributions[0];
      const canContinueFit = fitTab === 'Data' ? !fitRangeError : fitTab === 'Candidates' ? fitCandidates.length > 0 : true;
      return (
        <Modal
          title="分布拟合"
          subtitle={`${fitRange || '尚未选择数据'} · 配置与静态预览`}
          icon={<Activity size={20} />}
          onClose={() => setDialog(null)}
          size="large"
          footer={<>
            <Button onClick={() => setDialog('gallery')}><ChevronLeft size={14} /> 返回分布库</Button>
            <span className="footer-spacer" />
            <Button disabled={fitTabIndex <= 0} onClick={() => setFitTab(fitTabs[Math.max(0, fitTabIndex - 1)])}>上一步</Button>
            {fitTabIndex < fitTabs.length - 2 && <Button variant="primary" disabled={!canContinueFit} onClick={() => setFitTab(fitTabs[fitTabIndex + 1])}>下一步 <ChevronRight size={14} /></Button>}
            {fitTab === 'Options' && <Button variant="primary" disabled={!canContinueFit} onClick={() => { setFitPreviewReady(true); setFitResultId(bestFit?.id ?? 'normal'); setFitTab('Results'); notify('已生成固定的分布拟合预览；未执行真实拟合算法。', 'success'); }}><ChartNoAxesCombined size={14} /> 生成静态预览</Button>}
            {fitTab === 'Results' && <Button variant="primary" disabled={!fitPreviewReady || !bestFit} onClick={() => { setDistributionId(bestFit.id); setDialog('assumption'); notify(`已将${distributions.find((item) => item.id === bestFit.id)?.name ?? '排名第一的分布'}带入假设配置。`, 'success'); }}><Check size={14} /> 采用排名第一</Button>}
          </>}
        >
          <div className="fit-layout">
            <aside className="fit-steps" role="tablist" aria-label="分布拟合步骤">
              {fitTabs.map((item, index) => <button key={item} role="tab" aria-selected={fitTab === item} disabled={item === 'Results' && !fitPreviewReady} className={fitTab === item ? 'is-active' : ''} onClick={() => setFitTab(item)}><span>{index + 1}</span><div><strong>{fitTabLabels[item]}</strong><small>{item === 'Data' ? '选择工作表区域' : item === 'Candidates' ? '设置比较范围' : item === 'Options' ? '选择排序方法' : '查看固定结果'}</small></div></button>)}
            </aside>
            <section className="fit-page">
              {fitTab === 'Data' && <>
                <div className="section-heading"><div><span className="eyebrow">步骤 1</span><h3>选择数据源</h3></div><span className="fit-sample-count">演示识别：20 个数值</span></div>
                <div className="form-grid form-grid--2"><Field label="工作表数据区域" error={fitRangeError} hint="仅保存区域引用，不读取真实工作簿"><input value={fitRange} onChange={(event) => { setFitRange(event.target.value); setFitPreviewReady(false); }} /></Field><Field label="数据排列"><select value={fitOrientation} onChange={(event) => setFitOrientation(event.target.value)}><option>列</option><option>行</option></select></Field></div>
                <label className="check-row"><input type="checkbox" checked={fitHasHeader} onChange={(event) => setFitHasHeader(event.target.checked)} /> 数据区域包含标题</label>
                <div className="fit-data-preview"><div className="fit-data-preview__heading"><strong>数据预览</strong><span>{fitOrientation === '列' ? '按列读取' : '按行读取'} · {fitHasHeader ? '首项作为标题' : '无标题'}</span></div><div className="fit-values">{['1,042', '1,107', '1,156', '1,194', '1,218', '1,267', '1,331', '1,408'].map((value, index) => <span key={value}><i>{index + 1}</i>{value}</span>)}</div></div>
                <div className="notice notice--neutral"><Info size={16} /><span>第一版不会从安装目录或 Excel 读取数据。这里展示固定样本，用于验证配置流程。</span></div>
              </>}
              {fitTab === 'Candidates' && <>
                <div className="section-heading"><div><span className="eyebrow">步骤 2</span><h3>选择候选分布</h3></div><span className="fit-sample-count">已选择 {fitCandidates.length} 个</span></div>
                <div className="fit-candidate-actions"><Button variant="ghost" onClick={() => setFitCandidates(distributions.map((item) => item.id))}>全选</Button><Button variant="ghost" onClick={() => setFitCandidates(distributions.filter((item) => !['yes-no', 'discrete-uniform', 'poisson'].includes(item.id)).map((item) => item.id))}>仅连续分布</Button><Button variant="ghost" onClick={() => setFitCandidates([])}>清除</Button></div>
                <div className="fit-candidates">{distributions.map((item) => <label key={item.id} className={fitCandidates.includes(item.id) ? 'is-selected' : ''}><input type="checkbox" checked={fitCandidates.includes(item.id)} onChange={(event) => { setFitCandidates((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id)); setFitPreviewReady(false); }} /><DistributionCurve type={item.id} /><span><strong>{item.name}</strong><small>{item.params.length} 个参数 · {item.group === 'Basic' ? '基础分布' : '扩展分布'}</small></span></label>)}</div>
                {fitCandidates.length === 0 && <p className="field__error" role="alert">至少选择一个候选分布。</p>}
              </>}
              {fitTab === 'Options' && <>
                <div className="section-heading"><div><span className="eyebrow">步骤 3</span><h3>设置拟合排序</h3></div><DemoBadge /></div>
                <div className="form-grid form-grid--2"><Field label="排序检验"><select value={fitMetric} onChange={(event) => { setFitMetric(event.target.value); setFitPreviewReady(false); }}><option>安德森-达令</option><option>卡方检验</option><option>柯尔莫哥洛夫-斯米尔诺夫</option></select></Field><Field label="参数处理"><select value={fitParameterMode} onChange={(event) => setFitParameterMode(event.target.value)}><option>自动估计</option><option>锁定位置参数</option><option>使用当前假设参数</option></select></Field><Field label="直方图分箱数" error={Number(fitBinCount) < 5 || Number(fitBinCount) > 50 ? '请输入 5 到 50。' : undefined}><input type="number" min="5" max="50" value={fitBinCount} onChange={(event) => setFitBinCount(event.target.value)} /></Field></div>
                <label className="toggle-row"><span><strong>排除极端值</strong><small>仅保存筛选开关，静态预览不会改变</small></span><input type="checkbox" checked={fitExcludeOutliers} onChange={(event) => setFitExcludeOutliers(event.target.checked)} /></label>
                <div className="fit-method-summary"><div><span>排序标准</span><strong>{fitMetric}</strong></div><div><span>候选分布</span><strong>{fitCandidates.length}</strong></div><div><span>参数方式</span><strong>{fitParameterMode}</strong></div><div><span>异常值</span><strong>{fitExcludeOutliers ? '排除' : '保留'}</strong></div></div>
                <div className="notice notice--warning"><Info size={16} /><span>下一个页面显示固定排名和曲线，不代表对所选区域执行了统计拟合。</span></div>
              </>}
              {fitTab === 'Results' && (fitPreviewReady ? <>
                <div className="section-heading"><div><span className="eyebrow">步骤 4</span><h3>拟合结果预览</h3></div><DemoBadge /></div>
                <div className="fit-results"><div className="fit-ranking"><div className="fit-ranking__header"><span>排名</span><span>分布</span><span>拟合统计量</span></div>{eligibleFitResults.map((result, index) => { const item = distributions.find((distribution) => distribution.id === result.id); return <button key={result.id} className={selectedFitDistribution.id === result.id ? 'is-active' : ''} onClick={() => setFitResultId(result.id)}><b>{index + 1}</b><span><strong>{item?.name}</strong><small>{fitMetric}</small></span><code>{result.score}</code></button>; })}</div><div className="fit-preview"><div className="fit-preview__heading"><div><span className="eyebrow">曲线预览</span><h4>{selectedFitDistribution.name}</h4></div><span>静态示例</span></div><FitPreview type={selectedFitDistribution.id} /><dl><dt>检验统计量</dt><dd>{selectedFitResult?.score}</dd><dt>演示概率值</dt><dd>{selectedFitResult?.probability}</dd><dt>均方根误差</dt><dd>{selectedFitResult?.error}</dd></dl></div></div>
                <div className="notice notice--info"><Info size={16} /><span>采用排名第一只会选择分布并返回假设配置，不会写入拟合参数或生成样本。</span></div>
              </> : <EmptyState icon={<Activity size={29} />} title="尚未生成拟合预览" text="完成前三步后生成固定的演示排名。第一版不执行真实统计拟合。" />)}
            </section>
          </div>
        </Modal>
      );
    }
    if (dialog === 'assumption') {
      const selected = selectedDistribution;
      return (
        <Modal title="定义假设" subtitle={`${activeSheet}!${selectedAddress} · ${selected.name}`} icon={<Sparkles size={20} />} onClose={() => setDialog(null)} size="wide" footer={footer(() => saveDefinition('assumption', assumptionName), assumptionValid, () => { setAssumptionName('新建假设'); setAssumptionParams((current) => ({ ...current, [selected.id]: [...(distributionDefaults[selected.id] ?? selected.params.map(() => '0'))] })); })}>
          <div className="definition-layout">
            <section>
              <Field label="名称" error={!assumptionName.trim() ? '名称不能为空。' : undefined}><input value={assumptionName} onChange={(event) => setAssumptionName(event.target.value)} /></Field>
              <div className="distribution-selection"><DistributionCurve type={selected.id} large /><div><span className="eyebrow">概率分布</span><h3>{selected.name}</h3><button className="text-button" onClick={() => setDialog('gallery')}>更改分布</button></div></div>
              <div className="form-grid form-grid--2">
                {selected.params.map((parameter, index) => <Field key={parameter} label={parameter} hint="数值参数" error={assumptionParamErrors[index]}><input type="number" value={currentAssumptionParams[index] ?? ''} onChange={(event) => setAssumptionParams((current) => { const next = [...(current[selected.id] ?? distributionDefaults[selected.id] ?? [])]; next[index] = event.target.value; return { ...current, [selected.id]: next }; })} /></Field>)}
              </div>
              <button className="more-toggle" onClick={() => setDefinitionMore((value) => !value)}><ChevronRight size={15} className={definitionMore ? 'rotate-90' : ''} /> 更多设置</button>
              {definitionMore && <div className="advanced-panel"><Field label="备用参数"><select><option>标准参数</option><option>百分位数</option></select></Field><label className="check-row"><input type="checkbox" /> 编辑时锁定参数</label><label className="check-row"><input type="checkbox" defaultChecked /> 在单元格中显示分布标记</label></div>}
            </section>
            <aside className="dialog-summary"><h3>假设摘要</h3><dl><dt>单元格</dt><dd>{selectedAddress}</dd><dt>工作表</dt><dd>{activeSheet}</dd><dt>分布</dt><dd>{selected.name}</dd><dt>抽样</dt><dd>在运行偏好中配置</dd></dl><div className="notice notice--neutral"><Info size={16} /><span>应用只保存配置，不会生成样本。</span></div></aside>
          </div>
        </Modal>
      );
    }
    if (dialog === 'decision') {
      return (
        <Modal title="定义决策变量" subtitle={`${activeSheet}!${selectedAddress}`} icon={<SlidersHorizontal size={20} />} onClose={() => setDialog(null)} size="wide" footer={footer(() => saveDefinition('decision', decisionName), decisionValid, () => { setDecisionLower('0'); setDecisionUpper('100'); setDecisionStep('1'); setDecisionType('Continuous'); })}>
          <div className="definition-layout">
            <section>
              <Field label="名称" error={!decisionName.trim() ? '名称不能为空。' : undefined}><input value={decisionName} onChange={(event) => setDecisionName(event.target.value)} /></Field>
              <fieldset className="segmented-field"><legend>类型</legend><div className="segmented"><button className={decisionType === 'Continuous' ? 'is-active' : ''} onClick={() => setDecisionType('Continuous')}>连续</button><button className={decisionType === 'Discrete' ? 'is-active' : ''} onClick={() => setDecisionType('Discrete')}>离散</button></div></fieldset>
              <div className="form-grid form-grid--2">
                <Field label="下限" error={decisionErrors.lower || decisionErrors.bounds}><input type="number" value={decisionLower} onChange={(event) => setDecisionLower(event.target.value)} /></Field>
                <Field label="上限" error={decisionErrors.upper}><input type="number" value={decisionUpper} onChange={(event) => setDecisionUpper(event.target.value)} /></Field>
                {decisionType === 'Discrete' && <Field label="步长" error={decisionErrors.step} hint="必须大于 0"><input type="number" value={decisionStep} onChange={(event) => setDecisionStep(event.target.value)} /></Field>}
                <Field label="初始值" hint="当前单元格值"><input type="number" defaultValue={typeof selectedCell?.value === 'number' ? selectedCell.value : 0} /></Field>
              </div>
              <button className="more-toggle" onClick={() => setDefinitionMore((value) => !value)}><ChevronRight size={15} className={definitionMore ? 'rotate-90' : ''} /> 更多设置</button>
              {definitionMore && <div className="advanced-panel"><label className="check-row"><input type="checkbox" defaultChecked /> 包含下限</label><label className="check-row"><input type="checkbox" defaultChecked /> 包含上限</label><Field label="分类"><input placeholder="可选分组" /></Field></div>}
            </section>
            <aside className="dialog-summary"><h3>范围预览</h3><div className="range-preview"><span>{decisionLower || '—'}</span><div><i style={{ left: '42%' }} /></div><span>{decisionUpper || '—'}</span></div><dl><dt>单元格</dt><dd>{selectedAddress}</dd><dt>变量类型</dt><dd>{decisionType === 'Continuous' ? '连续' : '离散'}</dd><dt>优化</dt><dd>第一版未运行</dd></dl><div className="notice notice--warning"><Info size={16} /><span>优化求解器可读取此配置壳，但不会求解。</span></div></aside>
          </div>
        </Modal>
      );
    }
    if (dialog === 'forecast') {
      return (
        <Modal title="定义预测" subtitle={`${activeSheet}!${selectedAddress}`} icon={<Target size={20} />} onClose={() => setDialog(null)} size="wide" footer={footer(() => saveDefinition('forecast', forecastName), forecastValid, () => { setForecastName('新建预测'); setForecastUnits('数值'); setForecastPrefs(defaultForecastPrefs); })}>
          <div className="forecast-head form-grid form-grid--2"><Field label="名称" error={!forecastName.trim() ? '名称不能为空。' : undefined}><input value={forecastName} onChange={(event) => setForecastName(event.target.value)} /></Field><Field label="单位"><input value={forecastUnits} onChange={(event) => setForecastUnits(event.target.value)} /></Field></div>
          <Tabs items={Object.keys(forecastTabLabels)} value={forecastTab} onChange={setForecastTab} label="预测偏好" />
          <div className="tab-page">
            {forecastTab === 'Window' && <div className="form-grid form-grid--2"><Field label="显示视图"><select value={forecastPrefs.view} onChange={(event) => setForecastPrefs((current) => ({ ...current, view: event.target.value }))}><option>概率</option><option>累积</option><option>统计量</option></select></Field><Field label="窗口位置"><select value={forecastPrefs.position} onChange={(event) => setForecastPrefs((current) => ({ ...current, position: event.target.value }))}><option>自动</option><option>右上角</option><option>记住上次位置</option></select></Field><label className="check-row"><input type="checkbox" checked={forecastPrefs.openAfterRun} onChange={(event) => setForecastPrefs((current) => ({ ...current, openAfterRun: event.target.checked }))} /> 运行后打开预测图表</label><label className="check-row"><input type="checkbox" checked={forecastPrefs.deterministicMarker} onChange={(event) => setForecastPrefs((current) => ({ ...current, deterministicMarker: event.target.checked }))} /> 显示确定性标记</label></div>}
            {forecastTab === 'Precision' && <div className="form-stack"><label className="check-row"><input type="checkbox" checked={forecastPrefs.precisionEnabled} onChange={(event) => setForecastPrefs((current) => ({ ...current, precisionEnabled: event.target.checked }))} /> 为此预测启用精度控制</label><div className="form-grid form-grid--2"><Field label="置信水平"><select value={forecastPrefs.confidence} onChange={(event) => setForecastPrefs((current) => ({ ...current, confidence: event.target.value }))}><option>95%</option><option>90%</option><option>99%</option></select></Field><Field label="精度" error={forecastPrefs.precisionEnabled ? forecastPrecisionError : undefined}><input type="number" value={forecastPrefs.precision} disabled={!forecastPrefs.precisionEnabled} onChange={(event) => setForecastPrefs((current) => ({ ...current, precision: event.target.value }))} /></Field></div><p className="muted">仅保存显示配置，不计算真实精度。</p></div>}
            {forecastTab === 'Filter' && <div className="form-stack"><label className="check-row"><input type="checkbox" checked={forecastPrefs.filterEnabled} onChange={(event) => setForecastPrefs((current) => ({ ...current, filterEnabled: event.target.checked }))} /> 启用预测值筛选</label><div className="form-grid form-grid--2"><Field label="最小值" error={forecastFilterError}><input type="number" value={forecastPrefs.minimum} disabled={!forecastPrefs.filterEnabled} placeholder="无最小值" onChange={(event) => setForecastPrefs((current) => ({ ...current, minimum: event.target.value }))} /></Field><Field label="最大值"><input type="number" value={forecastPrefs.maximum} disabled={!forecastPrefs.filterEnabled} placeholder="无最大值" onChange={(event) => setForecastPrefs((current) => ({ ...current, maximum: event.target.value }))} /></Field></div></div>}
             {forecastTab === 'Auto Extract' && <div className="form-stack"><label className="check-row"><input type="checkbox" checked={forecastPrefs.autoExtract} onChange={(event) => setForecastPrefs((current) => ({ ...current, autoExtract: event.target.checked }))} /> 将此预测加入自动提取</label><Field label="提取指标"><select value={forecastPrefs.extractMetric} disabled={!forecastPrefs.autoExtract} onChange={(event) => setForecastPrefs((current) => ({ ...current, extractMetric: event.target.value }))}><option>统计量和百分位数</option><option>仅统计量</option><option>数值</option></select></Field><div className="notice notice--neutral"><Info size={16} /><span>第一版仅生成浏览器预览，不写入工作簿。</span></div></div>}
          </div>
        </Modal>
      );
    }
    if (dialog === 'correlations') {
      return (
        <Modal title="定义相关性" subtitle="配置假设对象之间的相关系数" icon={<Layers3 size={20} />} onClose={() => setDialog(null)} size="large" footer={footer(() => notify('相关性配置已保存；不会参与第一版计算。', 'success'), assumptions.length >= 2 && !correlationError)}>
          {assumptions.length < 2 ? <EmptyState icon={<Layers3 size={30} />} title="至少需要两个假设" text="请先在数值单元格上定义假设，然后返回配置相关性。" action={<Button variant="primary" onClick={() => { setDialog(null); notify('请在网格中选择数值单元格。'); }}>返回工作区</Button>} /> : <>
            <div className="dialog-toolbar"><Tabs items={['List', 'Matrix']} value={correlationView} onChange={setCorrelationView} label="相关性视图" /><span className="toolbar-spacer" /><Button variant="ghost" onClick={() => setCorrelationValue('0')}>清除</Button><Button onClick={() => setCorrelationValue('0.50')}>全选</Button></div>
            {correlationView === 'List' ? <div className="correlation-list"><div className="data-row data-row--header"><span>假设 A</span><span>假设 B</span><span>相关系数</span></div>{assumptions.slice(0, 4).map((item, index) => { const peer = assumptions[(index + 1) % assumptions.length]; return <div className="data-row" key={`${item.id}-${peer.id}`}><span><i className="object-dot assumption" />{item.name}</span><span><i className="object-dot assumption" />{peer.name}</span><label><input aria-label={`${item.name} 和 ${peer.name} 的相关系数`} value={index === 0 ? correlationValue : '0.000'} onChange={index === 0 ? (event) => setCorrelationValue(event.target.value) : undefined} readOnly={index !== 0} className={index === 0 && correlationError ? 'input-error' : ''} />{index === 0 && correlationError && <small className="field__error">{correlationError}</small>}</label></div>; })}</div> : <CorrelationMatrix assumptions={assumptions} value={correlationValue} onChange={setCorrelationValue} error={correlationError} />}
            <div className="notice notice--info"><Info size={16} /><span>对角线固定为 1.000。第一版验证输入但不生成相关样本。</span></div>
          </>}
        </Modal>
      );
    }
    if (dialog === 'run-preferences') {
      return (
        <Modal title="运行偏好" subtitle="设置下一次演示运行的界面参数" icon={<Gauge size={20} />} onClose={() => setDialog(null)} size="large" footer={footer(() => { const max = Math.max(1, Number(runPrefs.trials) || 5000); setSimulation((current) => ({ ...current, maxTrials: max })); notify('运行偏好已应用到下一次演示。', 'success'); }, Number(runPrefs.trials) > 0, () => setRunPrefs((current) => ({ ...current, trials: '5000', seed: '999', sampleSize: '500', method: 'Monte Carlo', speed: 'Normal' })))}>
          <Tabs items={Object.keys(runTabLabels)} value={runTab} onChange={setRunTab} label="运行偏好页面" />
          <div className="tab-page run-preferences-page">
            {runTab === 'Trials' && <PreferenceTrials prefs={runPrefs} setPrefs={setRunPrefs} />}
            {runTab === 'Sampling' && <PreferenceSampling prefs={runPrefs} setPrefs={setRunPrefs} />}
            {runTab === 'Speed' && <PreferenceSpeed prefs={runPrefs} setPrefs={setRunPrefs} />}
            {runTab === 'Options' && <PreferenceOptions prefs={runPrefs} setPrefs={setRunPrefs} />}
            {runTab === 'Statistics' && <PreferenceStatistics prefs={runPrefs} setPrefs={setRunPrefs} />}
          </div>
        </Modal>
      );
    }
    if (dialog === 'control-panel') {
      const progress = Math.min(100, (simulation.trial / Math.max(1, simulation.maxTrials)) * 100);
      return (
        <Modal title="水晶球控制面板" subtitle={`${workbook.name} · 演示计数器`} icon={<Activity size={20} />} onClose={() => setDialog(null)} size="small">
          <div className="control-status"><span className={cx('status-orb', simulation.status)} /><div><span>状态</span><strong>{simulation.status === 'idle' ? '就绪' : simulation.status === 'running' ? '演示运行中' : simulation.status === 'paused' ? '已暂停 / 单步' : '已停止'}</strong></div><DemoBadge /></div>
          <div className="trial-display"><div><span>试验</span><strong>{simulation.trial.toLocaleString()}</strong></div><span>/</span><div><span>上限</span><strong>{simulation.maxTrials.toLocaleString()}</strong></div></div>
          <div className="progress-track" aria-label={`进度 ${Math.round(progress)}%`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)}><i style={{ width: `${progress}%` }} /></div>
          <div className="control-buttons"><Button variant="primary" onClick={startDemo} disabled={simulation.status === 'running'}><Play size={15} /> {simulation.trial ? '继续' : '开始'}</Button><Button onClick={singleStep} disabled={simulation.status === 'running'}><StepForward size={15} /> 单步</Button><Button onClick={stopDemo} disabled={simulation.status !== 'running'}><Square size={14} /> 停止</Button><Button onClick={resetDemo} disabled={simulation.trial === 0 && !simulation.hasResults}><RotateCcw size={14} /> 重置</Button></div>
          <button className="more-toggle" onClick={() => setControlMore((value) => !value)}><ChevronRight size={15} className={controlMore ? 'rotate-90' : ''} /> 更多统计</button>
          {controlMore && <div className="control-metrics"><div><span>假设</span><strong>{assumptions.length}</strong></div><div><span>决策变量</span><strong>{decisions.length}</strong></div><div><span>预测</span><strong>{forecasts.length}</strong></div><div><span>已用时间</span><strong>{simulation.trial ? '00:00:07' : '00:00:00'}</strong></div></div>}
          <div className="panel-footer-link"><button className="text-button" onClick={() => setDialog('run-preferences')}><Settings2 size={14} /> 运行偏好</button><span>无算法 · 固定计数器</span></div>
        </Modal>
      );
    }
    if (dialog === 'charts') {
      return (
        <Modal title="图表" subtitle={`${workbook.name} · ${chartTypeLabels[chartType]}`} icon={<BarChart3 size={20} />} onClose={() => setDialog(null)} size="large" footer={<><Button onClick={() => notify('复制图表在第一版中仅为占位。', 'warning')}><Copy size={14} /> 复制</Button><span className="footer-spacer" /><Button onClick={() => setDialog(null)}>关闭</Button></>}>
          {!simulation.hasResults ? <ResultsGate onStart={startDemo} onLoad={loadSnapshot} /> : <ChartWorkspace type={chartType} setType={setChartType} forecasts={forecasts} assumptions={assumptions} />}
        </Modal>
      );
    }
    if (dialog === 'report') {
      return (
        <Modal title="创建报告" subtitle="选择报告结构并预览演示内容" icon={<FileBarChart size={20} />} onClose={() => setDialog(null)} size="large" footer={<><span className="footer-spacer" /><Button onClick={() => setDialog(null)}>取消</Button><Button variant="primary" disabled={!simulation.hasResults} onClick={() => notify('报告预览已更新；文件导出未实现（第一版）。', 'success')}>创建预览</Button></>}>
          {!simulation.hasResults ? <ResultsGate onStart={startDemo} onLoad={loadSnapshot} /> : <ReportBuilder type={reportType} setType={setReportType} sections={reportSections} setSections={setReportSections} workbook={workbook.name} />}
        </Modal>
      );
    }
    if (dialog === 'extract-data') {
      return (
        <Modal title="提取数据" subtitle="配置浏览器内的数据提取预览" icon={<FileDown size={20} />} onClose={() => setDialog(null)} size="large" footer={<><span className="footer-spacer" /><Button onClick={() => setDialog(null)}>取消</Button><Button variant="primary" disabled={!simulation.hasResults || Boolean(percentileError)} onClick={() => notify('提取预览已生成；未写入电子表格。', 'success')}>预览提取结果</Button></>}>
          {!simulation.hasResults ? <ResultsGate onStart={startDemo} onLoad={loadSnapshot} /> : <ExtractBuilder types={extractTypes} setTypes={setExtractTypes} percentiles={percentiles} setPercentiles={setPercentiles} error={percentileError} forecasts={forecasts} />}
        </Modal>
      );
    }
    if (dialog === 'cell-preferences') {
      return (
        <Modal title="单元格偏好" subtitle="设置工作表中的对象标记外观" icon={<Settings2 size={20} />} onClose={() => setDialog(null)} size="wide" footer={footer(() => notify('单元格显示偏好已保存到当前会话。', 'success'), true, () => { setCellColor('#dbeafe'); setCellPattern('Solid'); setAddComment(true); })}>
          <Tabs items={Object.keys(cellPrefTabLabels)} value={cellPrefTab} onChange={setCellPrefTab} label="单元格偏好类型" />
          <div className="cell-pref-layout"><section className="form-stack"><Field label="颜色"><div className="swatches">{['#dbeafe', '#ffedd5', '#dcfce7', '#fef3c7', '#f3e8ff', '#f1f5f9'].map((color) => <button key={color} className={cx('swatch', cellColor === color && 'is-selected')} style={{ background: color }} aria-label={`选择颜色 ${color}`} onClick={() => setCellColor(color)} />)}</div></Field><Field label="图案"><select value={cellPattern} onChange={(event) => setCellPattern(event.target.value)}><option value="Solid">纯色</option><option value="Diagonal hatch">斜线</option><option value="Dots">点状</option><option value="None">无</option></select></Field><label className="toggle-row"><span><strong>为单元格添加批注</strong><small>保存对象名称和类型的演示批注</small></span><input type="checkbox" checked={addComment} onChange={(event) => setAddComment(event.target.checked)} /></label></section><aside className="cell-preview"><span>预览</span><div className="preview-cell" style={{ background: cellColor }}><b>{cellPrefTab === 'Assumptions' ? '假' : cellPrefTab === 'Forecasts' ? '预' : '决'}</b><strong>C5</strong><span>{cellPrefTabLabels[cellPrefTab]}</span></div><p>颜色与字母标记共同区分对象类型。</p></aside></div>
        </Modal>
      );
    }
    if (dialog === 'more-tools') {
      return <Modal title="更多工具" subtitle="水晶球扩展工具入口" icon={<Box size={20} />} onClose={() => setDialog(null)} size="large"><ToolsGallery selection={toolSelection} setSelection={setToolSelection} notify={notify} onBack={() => setDialog(null)} /></Modal>;
    }
    if (dialog === 'optquest') {
       return <Modal title="优化求解器" subtitle="优化工作流界面原型" icon={<Target size={20} />} onClose={() => setDialog(null)} size="large" footer={<><span className="footer-spacer" /><Button onClick={() => setDialog(null)}>返回工作区</Button><Button variant="primary" onClick={() => notify('优化求解算法未实现（第一版）。', 'warning')}>运行优化</Button></>}><ToolWizard kind="optquest" tab={optTab} setTab={setOptTab} decisions={decisions} forecasts={forecasts} /></Modal>;
    }
    if (dialog === 'predictor') {
       return <Modal title="时间序列预测器" subtitle="时间序列预测界面原型" icon={<TrendingUp size={20} />} onClose={() => setDialog(null)} size="large" footer={<><span className="footer-spacer" /><Button onClick={() => setDialog(null)}>返回工作区</Button><Button variant="primary" onClick={() => notify('时间序列预测算法未实现（第一版）。', 'warning')}>开始预测</Button></>}><ToolWizard kind="predictor" tab={predictorTab} setTab={setPredictorTab} decisions={decisions} forecasts={forecasts} /></Modal>;
    }
    return (
      <Modal title="帮助与关于" subtitle="水晶球网页版界面原型" icon={<CircleHelp size={20} />} onClose={() => setDialog(null)} size="wide" footer={<><span className="footer-spacer" /><Button variant="primary" onClick={() => setDialog(null)}>关闭</Button></>}>
        <HelpContent />
      </Modal>
    );
  };

  return (
    <div className="app-shell">
      <header className="titlebar">
        <button className="app-mark" onClick={() => setDialog('welcome')} title="打开示例选择"><Sparkles size={16} /><strong>水晶球网页版</strong><span>界面原型</span></button>
        <div className="quick-access" aria-label="快速访问工具栏"><IconButton label="保存演示（无文件写入）" onClick={() => notify('当前会话仅保存在内存中。')}><Save size={14} /></IconButton><IconButton label="撤销（演示）" onClick={() => notify('撤销在第一版中仅为界面占位。')}><Undo2 size={14} /></IconButton><IconButton label="重做（演示）" onClick={() => notify('重做在第一版中仅为界面占位。')}><Redo2 size={14} /></IconButton></div>
        <div className="document-title"><strong>{workbook.file}</strong><span>演示数据 · 临时会话</span></div>
        <div className="window-actions"><IconButton label="帮助" onClick={() => setDialog('help')}><HelpCircle size={15} /></IconButton><IconButton label="最小化（浏览器占位）" onClick={() => notify('浏览器窗口控制仅作视觉演示。')}><Minus size={15} /></IconButton><IconButton label="最大化（浏览器占位）" onClick={() => notify('浏览器窗口控制仅作视觉演示。')}><Square size={13} /></IconButton><IconButton label="关闭（浏览器占位）" onClick={() => notify('请使用浏览器关闭标签页。')}><X size={15} /></IconButton></div>
      </header>
      <nav className="ribbon-tabs" aria-label="功能区选项卡">
        <button className="file-tab" onClick={() => setDialog('welcome')}>文件</button>
        {['Home', 'Crystal Ball', 'Data', 'View', 'Tools', 'Help'].map((tab) => <button key={tab} className={ribbonTab === tab ? 'is-active' : ''} onClick={() => setRibbonTab(tab)}>{ribbonTabLabels[tab]}</button>)}
        <span className="ribbon-tabs__context"><i className={cx('status-dot', simulation.status)} />{simulation.status === 'running' ? `运行中 ${simulation.trial.toLocaleString()}` : '演示模式'}</span>
      </nav>
      <section className="ribbon">{renderRibbon()}</section>
      <div className="formula-bar">
        <IconButton label={sideOpen ? '收起工作簿导航器' : '展开工作簿导航器'} onClick={() => setSideOpen((value) => !value)}>{sideOpen ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}</IconButton>
        <input className="name-box" aria-label="单元格地址" defaultValue={selectedAddress} key={selectedAddress} onKeyDown={handleAddressInput} />
        <span className="formula-fx">公式</span>
        <input className="formula-input" aria-label="公式栏" value={formulaDraft} onChange={(event) => setFormulaDraft(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && updateSelectedCell()} />
        <IconButton label="应用公式栏内容" onClick={updateSelectedCell}><ChevronsRight size={16} /></IconButton>
      </div>
      <main className={cx('workspace', !sideOpen && 'workspace--collapsed')}>
        <aside className="navigator" aria-label="工作簿导航器">
          <div className="navigator__header"><div><span>工作簿导航器</span><strong>{workbook.name}</strong></div><IconButton label="收起导航器" onClick={() => setSideOpen(false)}><ChevronLeft size={16} /></IconButton></div>
          <label className="workbook-select"><span>示例工作簿</span><select aria-label="示例工作簿" value={workbookId} onChange={(event) => switchWorkbook(event.target.value)}>{workbooks.map((book) => <option value={book.id} key={book.id}>{book.name}</option>)}</select></label>
          <section className="nav-section"><h2><Table2 size={15} /> 工作表</h2>{workbook.sheets.map((sheet) => <button key={sheet} className={activeSheet === sheet ? 'is-active' : ''} onClick={() => setActiveSheet(sheet)}><Grid2X2 size={14} />{sheet}</button>)}</section>
          <section className="nav-section nav-section--objects"><h2><Variable size={15} /> 模型对象 <span>{session.objects.length}</span></h2><div className="object-list">{session.objects.map((item) => <div className={cx('object-row', selectedAddress === item.address && 'is-selected')} key={item.id}><button className="object-row__main" onClick={() => selectObject(item)}><i className={cx('object-badge', item.kind)}>{kindShort[item.kind]}</i><span><strong>{item.name}</strong><small>{item.address} · {kindLabels[item.kind]}</small></span></button><span className="object-row__actions"><IconButton label={`重命名 ${item.name}`} onClick={() => renameObject(item)}><Pencil size={13} /></IconButton><IconButton label={`删除 ${item.name}`} onClick={() => deleteObject(item)}><Trash2 size={13} /></IconButton></span></div>)}</div></section>
          <section className="selection-details"><h2>当前选区</h2><dl><dt>地址</dt><dd>{selectedAddress}</dd><dt>类型</dt><dd>{selectedCell?.kind ? kindLabels[selectedCell.kind as Exclude<CellKind, 'normal'>] : selectedCell?.formula ? '公式单元格' : '普通单元格'}</dd><dt>工作表</dt><dd>{activeSheet}</dd></dl></section>
        </aside>
        <section className="sheet-area" aria-label={`${activeSheet} 工作表`}>
          <div className="grid-scroll">
            <table className="sheet-grid" role="grid" aria-label={`${workbook.name} ${activeSheet}`} style={{ fontSize: `${Math.max(80, zoom) / 100 * 12}px` }}>
              <thead />
              <tbody>
                <tr className="column-heading-row"><th className="corner-cell" />{colLabels.map((col) => <th key={col} scope="col">{col}</th>)}</tr>
                {Array.from({ length: 100 }, (_, rowIndex) => <tr key={rowIndex + 1}><th scope="row" className="row-heading">{rowIndex + 1}</th>{colLabels.map((col) => { const address = `${col}${rowIndex + 1}`; const cell = session.cells[address]; const selected = address === selectedAddress; return <td key={address} data-address={address} tabIndex={selected ? 0 : -1} role="gridcell" aria-selected={selected} className={cx(selected && 'is-selected', cell?.kind && cell.kind !== 'normal' && `cell--${cell.kind}`)} onClick={() => setSelectedAddress(address)} onKeyDown={(event) => gridKeyDown(event, address)} title={cell?.formula ?? String(cell?.value ?? '')}>{cell?.kind && cell.kind !== 'normal' && <i className="cell-marker" aria-label={kindLabels[cell.kind]}>{kindShort[cell.kind]}</i>}<span>{formatCell(cell)}</span></td>; })}</tr>)}
              </tbody>
            </table>
          </div>
          <div className="sheet-tabs"><IconButton label="上一工作表"><ChevronLeft size={14} /></IconButton><IconButton label="下一工作表"><ChevronRight size={14} /></IconButton>{workbook.sheets.map((sheet) => <button key={sheet} className={activeSheet === sheet ? 'is-active' : ''} onClick={() => setActiveSheet(sheet)}>{sheet}</button>)}<IconButton label="新工作表（演示）" onClick={() => notify('新增工作表未实现（第一版）。')}><Plus size={14} /></IconButton><span className="sheet-tabs__spacer" /><span className="legend"><i className="object-badge assumption">假</i>假设 <i className="object-badge decision">决</i>决策变量 <i className="object-badge forecast">预</i>预测</span></div>
        </section>
      </main>
      <footer className="statusbar" aria-live="polite"><div><span className={cx('status-dot', simulation.status)} />{simulation.status === 'idle' ? '就绪' : simulation.status === 'running' ? '演示运行中' : simulation.status === 'paused' ? '已暂停 / 单步' : '已停止'}<span className="status-divider" />试验 {simulation.trial.toLocaleString()} / {simulation.maxTrials.toLocaleString()}<span className="status-divider" />假设 {assumptions.length} · 决策 {decisions.length} · 预测 {forecasts.length}</div><div className="status-demo">仅演示 · 不执行模拟算法</div><div className="zoom-control"><IconButton label="缩小" onClick={() => setZoom((value) => Math.max(80, value - 10))}><ZoomOut size={14} /></IconButton><input type="range" min="80" max="130" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} aria-label="工作表缩放" /><span>{zoom}%</span><IconButton label="放大" onClick={() => setZoom((value) => Math.min(130, value + 10))}><ZoomIn size={14} /></IconButton></div></footer>
      {toast && <div className={cx('toast', `toast--${toast.tone}`)} role="status" key={toast.id}><span>{toast.message}</span><IconButton label="关闭通知" onClick={() => setToast(null)}><X size={14} /></IconButton></div>}
      {renderDialog()}
    </div>
  );
}

function Welcome({ workbooks: books, selected, onOpen, onSelect }: { workbooks: typeof workbooks; selected: string; onOpen: (id: string) => void; onSelect: (id: string) => void }) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const categories = ['All', ...Array.from(new Set(books.map((book) => book.category.split(' / ')[0])))];
  const visible = books.filter((book) => (category === 'All' || book.category.startsWith(category)) && `${book.name} ${book.description}`.toLowerCase().includes(search.toLowerCase()));
  const active = books.find((book) => book.id === selected) ?? books[0];
  return <div className="welcome-layout"><aside className="welcome-sidebar"><span className="eyebrow">示例</span><h3>内置业务场景</h3><p>浏览器内的轻量演示数据，用于复刻配置流程。</p><label className="search-box"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="搜索示例" /></label><div className="category-list">{categories.map((item) => <button key={item} onClick={() => setCategory(item)} className={category === item ? 'is-active' : ''}>{item === 'All' ? '全部' : item}</button>)}</div><div className="welcome-legal"><Info size={15} /><span>非官方产品。未读取或复制安装包内容。</span></div></aside><section className="welcome-main"><div className="welcome-heading"><div><span className="eyebrow">开始演示会话</span><h3>示例工作簿</h3></div><span>{visible.length} 个示例</span></div><div className="workbook-cards">{visible.map((book) => <button className={cx('workbook-card', selected === book.id && 'is-selected')} key={book.id} onClick={() => onSelect(book.id)} onDoubleClick={() => onOpen(book.id)}><span className="workbook-card__icon"><Table2 size={23} /></span><strong>{book.name}</strong><small>{book.category}</small><p>{book.description}</p><span>{book.sheets.length} 个工作表 · {book.objects.filter((o) => o.kind === 'assumption').length} 个假设 · {book.objects.filter((o) => o.kind === 'decision').length} 个决策 · {book.objects.filter((o) => o.kind === 'forecast').length} 个预测</span></button>)}</div><div className="welcome-preview"><div><span className="eyebrow">已选工作簿</span><h3>{active.file}</h3><p>{active.description}</p></div><Button variant="primary" onClick={() => onOpen(active.id)}><FolderOpen size={15} /> 打开演示</Button></div></section></div>;
}

function EmptyState({ icon, title, text, action }: { icon: ReactNode; title: string; text: string; action?: ReactNode }) {
  return <div className="empty-state"><span>{icon}</span><h3>{title}</h3><p>{text}</p>{action && <div>{action}</div>}</div>;
}

function ResultsGate({ onStart, onLoad }: { onStart: () => void; onLoad: () => void }) {
  return <EmptyState icon={<ChartNoAxesCombined size={32} />} title="尚无演示结果" text="先运行演示计数器，或加载可复现的内置静态快照。两种方式都不会执行真实算法。" action={<><Button variant="primary" onClick={onStart}><Play size={15} /> 开始演示</Button><Button onClick={onLoad}><Database size={15} /> 加载快照</Button></>} />;
}

function CorrelationMatrix({ assumptions, value, onChange, error }: { assumptions: ModelObject[]; value: string; onChange: (value: string) => void; error: string }) {
  return <div className="matrix-wrap"><table className="matrix-table"><thead><tr><th>假设</th>{assumptions.map((item) => <th key={item.id}>{item.address}</th>)}</tr></thead><tbody>{assumptions.map((row, rowIndex) => <tr key={row.id}><th title={row.name}>{row.address}</th>{assumptions.map((col, colIndex) => <td key={col.id}>{rowIndex === colIndex ? <span className="matrix-lock">1.000</span> : rowIndex === 0 && colIndex === 1 ? <input aria-label={`${row.name} 和 ${col.name} 的相关系数`} value={value} onChange={(event) => onChange(event.target.value)} className={error ? 'input-error' : ''} /> : <input value="0.000" readOnly aria-label={`${row.name} 和 ${col.name} 的相关系数`} />}</td>)}</tr>)}</tbody></table>{error && <p className="field__error">{error}</p>}</div>;
}

type RunPrefs = {
  trials: string; seed: string; sampleSize: string; method: string; speed: string; stopErrors: boolean; precision: boolean; sameSequence: boolean; storeValues: boolean; correlations: boolean; assumeZeroes: boolean; macros: boolean; showPanel: boolean; leaveOpen: boolean; percentile: string; format: string; capability: boolean;
};
type SetRunPrefs = React.Dispatch<React.SetStateAction<RunPrefs>>;

function PreferenceSection({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return <section className="preference-section"><div><h3>{title}</h3><p>{description}</p></div><div className="preference-section__content">{children}</div></section>;
}
function PreferenceTrials({ prefs, setPrefs }: { prefs: RunPrefs; setPrefs: SetRunPrefs }) {
  return <><PreferenceSection title="试验控制" description="设置演示计数器停止位置。"><Field label="最大试验次数" error={Number(prefs.trials) <= 0 ? '必须大于 0。' : undefined}><input type="number" value={prefs.trials} onChange={(e) => setPrefs((p) => ({ ...p, trials: e.target.value }))} /></Field></PreferenceSection><PreferenceSection title="停止条件" description="这些开关仅保留界面设置。"><label className="check-row"><input type="checkbox" checked={prefs.stopErrors} onChange={(e) => setPrefs((p) => ({ ...p, stopErrors: e.target.checked }))} /> 计算错误时停止</label><label className="check-row"><input type="checkbox" checked={prefs.precision} onChange={(e) => setPrefs((p) => ({ ...p, precision: e.target.checked }))} /> 精度控制</label></PreferenceSection></>;
}
function PreferenceSampling({ prefs, setPrefs }: { prefs: RunPrefs; setPrefs: SetRunPrefs }) {
  return <><PreferenceSection title="抽样方法" description="第一版不执行抽样。"><fieldset className="radio-list"><label><input type="radio" name="sampling" checked={prefs.method === 'Monte Carlo'} onChange={() => setPrefs((p) => ({ ...p, method: 'Monte Carlo' }))} /> 蒙特卡洛</label><label><input type="radio" name="sampling" checked={prefs.method === 'Latin Hypercube'} onChange={() => setPrefs((p) => ({ ...p, method: 'Latin Hypercube' }))} /> 拉丁超立方</label></fieldset></PreferenceSection><PreferenceSection title="序列" description="固定随机种子使演示标签可复现。"><div className="form-grid form-grid--2"><Field label="随机种子"><input type="number" value={prefs.seed} onChange={(e) => setPrefs((p) => ({ ...p, seed: e.target.value }))} /></Field><Field label="样本数量"><input type="number" value={prefs.sampleSize} onChange={(e) => setPrefs((p) => ({ ...p, sampleSize: e.target.value }))} /></Field></div><label className="check-row"><input type="checkbox" checked={prefs.sameSequence} onChange={(e) => setPrefs((p) => ({ ...p, sameSequence: e.target.checked }))} /> 使用相同随机数序列</label></PreferenceSection></>;
}
function PreferenceSpeed({ prefs, setPrefs }: { prefs: RunPrefs; setPrefs: SetRunPrefs }) {
  return <PreferenceSection title="运行模式" description="选择控制面板的视觉节奏。"><div className="option-cards">{['Extreme Speed', 'Normal', 'Demo'].map((speed) => <button key={speed} className={prefs.speed === speed ? 'is-selected' : ''} onClick={() => setPrefs((p) => ({ ...p, speed }))}><Gauge size={21} /><strong>{speed === 'Extreme Speed' ? '极速' : speed === 'Normal' ? '正常' : '演示'}</strong><span>{speed === 'Extreme Speed' ? '第一版不可用' : speed === 'Normal' ? '推荐显示速度' : '较慢的展示节奏'}</span></button>)}</div><div className="notice notice--warning"><Info size={16} /><span>极速模式需要桌面运行引擎，第一版不可用。</span></div></PreferenceSection>;
}
function PreferenceOptions({ prefs, setPrefs }: { prefs: RunPrefs; setPrefs: SetRunPrefs }) {
  const options: Array<[keyof RunPrefs, string, string]> = [['storeValues', '保留假设值', '保留静态预览值'], ['correlations', '启用相关性', '读取相关性配置标签'], ['assumeZeroes', '空白视为零', '空白单元格显示为零'], ['macros', '运行宏', '第一版不运行宏'], ['showPanel', '显示控制面板', '开始后打开控制面板'], ['leaveOpen', '重置后保持打开', '重置后保留结果窗口']];
  return <PreferenceSection title="常规选项" description="这些设置只影响界面标签和窗口行为。"><div className="toggle-list">{options.map(([key, label, hint]) => <label className="toggle-row" key={key}><span><strong>{label}</strong><small>{hint}</small></span><input type="checkbox" checked={Boolean(prefs[key])} onChange={(e) => setPrefs((p) => ({ ...p, [key]: e.target.checked }))} /></label>)}</div></PreferenceSection>;
}
function PreferenceStatistics({ prefs, setPrefs }: { prefs: RunPrefs; setPrefs: SetRunPrefs }) {
  return <><PreferenceSection title="百分位数" description="设置结果窗口中的标签方向。"><div className="form-grid form-grid--2"><Field label="方向"><select value={prefs.percentile} onChange={(e) => setPrefs((p) => ({ ...p, percentile: e.target.value }))}><option value="Above a value">高于某个值</option><option value="Below a value">低于某个值</option></select></Field><Field label="格式"><select value={prefs.format} onChange={(e) => setPrefs((p) => ({ ...p, format: e.target.value }))}><option value="Percentile">百分位数</option><option value="Probability">概率</option></select></Field></div></PreferenceSection><PreferenceSection title="过程能力指标" description="仅显示配置，不计算过程能力。"><label className="check-row"><input type="checkbox" checked={prefs.capability} onChange={(e) => setPrefs((p) => ({ ...p, capability: e.target.checked }))} /> 计算过程能力指标</label></PreferenceSection></>;
}

function ChartWorkspace({ type, setType, forecasts, assumptions }: { type: ChartType; setType: (type: ChartType) => void; forecasts: ModelObject[]; assumptions: ModelObject[] }) {
  const [view, setView] = useState('Probability');
  const [cursor, setCursor] = useState(true);
  const [chartZoom, setChartZoom] = useState(100);
  const [primaryId, setPrimaryId] = useState(forecasts[0]?.id ?? assumptions[0]?.id ?? '');
  const [selectedForecastIds, setSelectedForecastIds] = useState(() => forecasts.slice(0, 2).map((item) => item.id));
  const [sensitivityTargetId, setSensitivityTargetId] = useState(forecasts[0]?.id ?? '');
  const [scatterXId, setScatterXId] = useState(assumptions[0]?.id ?? forecasts[0]?.id ?? '');
  const [scatterYId, setScatterYId] = useState(forecasts[0]?.id ?? assumptions[1]?.id ?? '');
  const [comparisonBaseId, setComparisonBaseId] = useState(forecasts[0]?.id ?? '');
  const [comparisonScenarioId, setComparisonScenarioId] = useState(forecasts[1]?.id ?? forecasts[0]?.id ?? '');
  const variables = type === 'Assumption' ? assumptions : forecasts;
  const allVariables = [...assumptions, ...forecasts];
  const viewLabels: Record<string, string> = { Probability: '概率', Cumulative: '累积', 'Reverse Cumulative': '反向累积', Statistics: '统计量' };
  const selectedPrimary = allVariables.find((item) => item.id === primaryId) ?? variables[0] ?? allVariables[0];
  const chartTitle = type === 'Sensitivity'
    ? forecasts.find((item) => item.id === sensitivityTargetId)?.name
    : type === 'Scatter'
      ? `${allVariables.find((item) => item.id === scatterXId)?.name ?? '横轴'} 与 ${allVariables.find((item) => item.id === scatterYId)?.name ?? '纵轴'}`
      : type === 'Comparison'
        ? `${forecasts.find((item) => item.id === comparisonBaseId)?.name ?? '基准'} 对比 ${forecasts.find((item) => item.id === comparisonScenarioId)?.name ?? '情景'}`
        : selectedPrimary?.name;
  const toggleForecast = (id: string, checked: boolean) => setSelectedForecastIds((current) => checked ? [...new Set([...current, id])] : current.filter((item) => item !== id));

  return (
    <div className="chart-workspace">
      <aside className="chart-sidebar"><span className="eyebrow">图表类型</span>{chartTypes.map((item) => <button key={item} className={type === item ? 'is-active' : ''} onClick={() => setType(item)}>{item === 'Forecast' ? <BarChart3 size={15} /> : item === 'Trend' ? <LineChart size={15} /> : item === 'Scatter' ? <MousePointer2 size={15} /> : <ChartNoAxesCombined size={15} />}{chartTypeLabels[item]}</button>)}</aside>
      <section className="chart-main">
        <div className="chart-config" aria-label={`${chartTypeLabels[type]}图表配置`}>
          {(type === 'Forecast' || type === 'Assumption') && <Field label={type === 'Forecast' ? '预测变量' : '假设变量'}><select value={selectedPrimary?.id ?? ''} onChange={(event) => setPrimaryId(event.target.value)}>{variables.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field>}
          {(type === 'Overlay' || type === 'Trend') && <fieldset className="chart-multi"><legend>选择多个预测</legend>{forecasts.map((item) => <label key={item.id}><input type="checkbox" checked={selectedForecastIds.includes(item.id)} onChange={(event) => toggleForecast(item.id, event.target.checked)} /> {item.name}</label>)}{selectedForecastIds.length < 2 && <small role="alert">至少选择两个预测以形成对比。</small>}</fieldset>}
          {type === 'Sensitivity' && <Field label="目标预测"><select value={sensitivityTargetId} onChange={(event) => setSensitivityTargetId(event.target.value)}>{forecasts.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field>}
          {type === 'Scatter' && <><Field label="横轴变量"><select value={scatterXId} onChange={(event) => setScatterXId(event.target.value)}>{allVariables.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field><Field label="纵轴变量"><select value={scatterYId} onChange={(event) => setScatterYId(event.target.value)}>{allVariables.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field></>}
          {type === 'Comparison' && <><Field label="基准预测"><select value={comparisonBaseId} onChange={(event) => setComparisonBaseId(event.target.value)}>{forecasts.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field><Field label="情景预测"><select value={comparisonScenarioId} onChange={(event) => setComparisonScenarioId(event.target.value)}>{forecasts.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field></>}
        </div>
        <div className="chart-toolbar">
          {(type === 'Forecast' || type === 'Assumption') && <div className="segmented compact">{['Probability', 'Cumulative', 'Reverse Cumulative', 'Statistics'].map((item) => <button key={item} className={view === item ? 'is-active' : ''} onClick={() => setView(item)}>{viewLabels[item]}</button>)}</div>}
          <span className="toolbar-spacer" />
          <IconButton label="切换游标" active={cursor} onClick={() => setCursor((value) => !value)}><MousePointer2 size={15} /></IconButton>
          <IconButton label="缩小图表" onClick={() => setChartZoom((value) => Math.max(80, value - 10))}><ZoomOut size={15} /></IconButton><span>{chartZoom}%</span>
          <IconButton label="放大图表" onClick={() => setChartZoom((value) => Math.min(130, value + 10))}><ZoomIn size={15} /></IconButton>
          <IconButton label="还原图表" onClick={() => setChartZoom(100)}><RefreshCcw size={15} /></IconButton>
        </div>
        {((type === 'Overlay' || type === 'Trend') && selectedForecastIds.length < 2) ? <EmptyState icon={<ChartNoAxesCombined size={28} />} title="至少选择两个预测" text="请在上方勾选两个或更多预测变量以显示演示图表。" /> : <div className="chart-frame"><div className="chart-title"><div><span className="eyebrow">{chartTypeLabels[type]}图表</span><h3>{chartTitle ?? '演示输出'}</h3></div><DemoBadge /></div><ChartSvg type={type} view={view} zoom={chartZoom} cursor={cursor} /><div className="chart-legend"><span><i className="legend-color one" />基准</span>{['Overlay', 'Trend', 'Comparison', 'Scatter'].includes(type) && <span><i className="legend-color two" />情景 B</span>}<span className="chart-summary">均值 1,218 · 中位数 1,194 · 标准差 184</span></div></div>}
        <p className="chart-a11y">图表替代摘要：固定演示序列呈中间集中分布，均值 1,218，10% 至 90% 区间为 982 至 1,461。该数据不是算法输出。</p>
      </section>
    </div>
  );
}

function ChartSvg({ type, view, zoom, cursor }: { type: ChartType; view: string; zoom: number; cursor: boolean }) {
  const scale = zoom / 100;
  const points = trendSeries.map((value, index) => `${58 + index * 43},${238 - value * 1.22}`).join(' ');
  const viewLabels: Record<string, string> = { Probability: '概率', Cumulative: '累积', 'Reverse Cumulative': '反向累积', Statistics: '统计量' };
  return <svg className="result-chart" viewBox="0 0 640 290" role="img" aria-label={`${chartTypeLabels[type]} ${viewLabels[view] ?? view} 演示结果`}><g transform={`translate(${(1 - scale) * 320} ${(1 - scale) * 145}) scale(${scale})`}><path className="chart-gridline" d="M56 38 H610 M56 88 H610 M56 138 H610 M56 188 H610 M56 238 H610" /><path className="chart-axis" d="M56 26 V238 H615" /><text x="12" y="42">高</text><text x="17" y="141">中</text><text x="18" y="240">低</text>{type === 'Forecast' || type === 'Assumption' ? chartSeries.map((value, index) => <rect className="chart-bar" key={index} x={65 + index * 31} y={235 - value * 0.7} width="23" height={value * 0.7} />) : type === 'Sensitivity' ? [82, 67, 51, 38, 25].map((value, index) => <g key={index}><text x="58" y={62 + index * 39}>{['收入', '利润率', '折现率', '成本', '税费'][index]}</text><rect className="sensitivity-bar" x="138" y={45 + index * 39} width={value * 4.6} height="19" /><text x={146 + value * 4.6} y={60 + index * 39}>{value}%</text></g>) : type === 'Scatter' ? Array.from({ length: 36 }, (_, index) => <circle className={index % 3 === 0 ? 'scatter-point alt' : 'scatter-point'} key={index} cx={85 + ((index * 67) % 500)} cy={210 - ((index * 43) % 155)} r="4" />) : type === 'Comparison' ? [0, 1, 2].map((series) => <polyline key={series} className={`chart-line series-${series}`} points={trendSeries.map((value, index) => `${58 + index * 43},${238 - (value + series * 11 - (index % 3) * 5) * 1.22}`).join(' ')} />) : <><polyline className="chart-line" points={points} />{type === 'Overlay' && <polyline className="chart-line series-1" points={trendSeries.map((value, index) => `${58 + index * 43},${238 - (value + 13 - (index % 4) * 4) * 1.22}`).join(' ')} />}</>}{cursor && <g className="chart-cursor"><path d="M356 32 V238" /><circle cx="356" cy="122" r="5" /><rect x="368" y="84" width="105" height="48" rx="3" /><text x="378" y="103">试验：2,500</text><text x="378" y="121">数值：1,218</text></g>}<text className="axis-title" x="292" y="278">演示数值 / 周期</text></g></svg>;
}

function ReportBuilder({ type, setType, sections, setSections, workbook }: { type: string; setType: (value: string) => void; sections: string[]; setSections: React.Dispatch<React.SetStateAction<string[]>>; workbook: string }) {
  const types = ['Assumptions', 'Decision Variables', 'Forecasts', 'Full', 'Index', 'Custom', 'OptQuest', 'Predictor'];
  return <div className="builder-layout"><aside className="report-types">{types.map((item) => <button key={item} className={type === item ? 'is-active' : ''} disabled={item === 'OptQuest' || item === 'Predictor'} onClick={() => setType(item)}><FileBarChart size={16} /><span><strong>{reportTypeLabels[item]}</strong><small>{item === 'OptQuest' || item === 'Predictor' ? '暂无结果' : item === 'Custom' ? '选择报告章节' : '内置报告布局'}</small></span></button>)}</aside><section className="builder-options"><div className="section-heading"><div><span className="eyebrow">报告类型</span><h3>{reportTypeLabels[type]}</h3></div><DemoBadge /></div><h4>包含章节</h4><div className="section-checks">{['Model summary', 'Assumptions', 'Decision variables', 'Forecasts', 'Charts', 'Statistics', 'Percentiles'].map((section) => <label key={section}><input type="checkbox" checked={sections.includes(section)} onChange={(event) => setSections((current) => event.target.checked ? [...current, section] : current.filter((item) => item !== section))} /> <span>{reportSectionLabels[section]}</span><MoreHorizontal size={14} /></label>)}</div></section><aside className="report-preview"><div className="paper-preview"><span>水晶球网页版</span><h3>{workbook}</h3><small>演示结果报告</small><hr />{sections.slice(0, 5).map((section, index) => <div className="paper-section" key={section}><strong>{reportSectionLabels[section]}</strong><i style={{ width: `${82 - index * 7}%` }} /><i style={{ width: `${66 + index * 4}%` }} /></div>)}</div><p>浏览器预览 · 未创建文件</p></aside></div>;
}

function ExtractBuilder({ types, setTypes, percentiles, setPercentiles, error, forecasts }: { types: string[]; setTypes: React.Dispatch<React.SetStateAction<string[]>>; percentiles: string; setPercentiles: (value: string) => void; error: string; forecasts: ModelObject[] }) {
  const options = ['Statistics', 'Percentiles', 'Chart Bins', 'Sensitivity', 'Values'];
  return <div className="builder-layout extract-layout"><section className="builder-options"><span className="eyebrow">提取数据类型</span><div className="extract-options">{options.map((item) => <label key={item}><input type="checkbox" checked={types.includes(item)} onChange={(event) => setTypes((current) => event.target.checked ? [...current, item] : current.filter((value) => value !== item))} /><span><strong>{extractTypeLabels[item]}</strong><small>{item === 'Values' ? '固定演示数值' : `预览${extractTypeLabels[item]}`}</small></span></label>)}</div>{types.includes('Percentiles') && <Field label="自定义百分位数" error={error} hint="使用逗号分隔"><input value={percentiles} onChange={(event) => setPercentiles(event.target.value)} /></Field>}<Field label="目标工作表"><select><option>新工作表：演示提取</option><option>摘要</option></select></Field></section><aside className="extract-preview"><div className="section-heading"><div><span className="eyebrow">范围预览</span><h3>演示提取!A1:F12</h3></div><DemoBadge /></div><table><thead><tr><th>预测</th><th>均值</th><th>第50百分位</th><th>第90百分位</th></tr></thead><tbody>{forecasts.slice(0, 3).map((item, index) => <tr key={item.id}><td>{item.name}</td><td>{(1218 + index * 187).toLocaleString('zh-CN')}</td><td>{(1194 + index * 166).toLocaleString('zh-CN')}</td><td>{(1461 + index * 215).toLocaleString('zh-CN')}</td></tr>)}</tbody></table><div className="notice notice--neutral"><Info size={16} /><span>仅预览，不会写入电子表格区域。</span></div></aside></div>;
}

function ToolsGallery({ selection, setSelection, notify, onBack }: { selection: string; setSelection: (value: string) => void; notify: (message: string, tone?: Toast['tone']) => void; onBack: () => void }) {
  const tools = ['Batch Fit', 'Bootstrap', 'Decision Table', 'Scenario Analysis', 'Tornado', 'Data Analysis', 'EPM'];
  const descriptions: Record<string, string> = { 'Batch Fit': '比较多个概率分布的拟合配置壳。', Bootstrap: '查看重采样分析配置壳。', 'Decision Table': '枚举决策变量组合的界面入口。', 'Scenario Analysis': '筛选满足条件的演示场景。', Tornado: '展示输入影响排序配置。', 'Data Analysis': '统计分析与数据预览工具。', EPM: '企业绩效管理连接入口。' };
  return <div className="tools-layout"><aside>{tools.map((tool) => <button key={tool} className={selection === tool ? 'is-active' : ''} onClick={() => setSelection(tool)}><Calculator size={17} />{toolLabels[tool]}</button>)}</aside><section><span className="unimplemented-label">第一版未实现</span><h3>{toolLabels[selection]}</h3><p>{descriptions[selection]}</p><div className="tool-wireframe"><div><span>输入范围</span><code>{selection === 'EPM' ? '无外部连接' : '当前工作簿选区'}</code></div><div><span>配置</span><code>仅界面配置壳</code></div><div><span>输出</span><code>不会生成结果</code></div></div><div className="notice notice--warning"><Info size={16} /><span>此工具缺少第一版算法或外部连接，运行不会生成结果。</span></div><div className="tool-actions"><Button onClick={onBack}>返回工作区</Button><Button variant="primary" onClick={() => notify(`${toolLabels[selection]} 未实现（第一版），当前仅展示配置界面。`, 'warning')}>打开配置</Button></div></section></div>;
}

function ToolWizard({ kind, tab, setTab, decisions, forecasts }: { kind: 'optquest' | 'predictor'; tab: string; setTab: (value: string) => void; decisions: ModelObject[]; forecasts: ModelObject[] }) {
  const tabs = kind === 'optquest' ? ['Welcome', 'Decision Variables', 'Objectives', 'Constraints', 'Options', 'Results'] : ['Welcome', 'Input Data', 'Methods', 'Options', 'Results'];
  return <div className="wizard"><div className="wizard-steps" role="tablist">{tabs.map((item, index) => <button role="tab" aria-selected={tab === item} className={tab === item ? 'is-active' : ''} key={item} onClick={() => setTab(item)}><span>{index + 1}</span>{wizardTabLabels[item]}</button>)}</div><div className="wizard-page"><span className="unimplemented-label">第一版未实现 · 仅界面</span><h3>{wizardTabLabels[tab]}</h3>{tab === 'Welcome' && <EmptyState icon={kind === 'optquest' ? <Target size={29} /> : <TrendingUp size={29} />} title={kind === 'optquest' ? '配置优化模型' : '配置时间序列预测'} text={kind === 'optquest' ? '浏览决策变量、目标、约束和选项。第一版不搜索最优解。' : '浏览输入数据、方法和选项。第一版不拟合或外推时间序列。'} />}{tab === 'Decision Variables' && <div className="wizard-table"><div><strong>变量</strong><strong>单元格</strong><strong>边界</strong></div>{decisions.map((item) => <div key={item.id}><span>{item.name}</span><code>{item.address}</code><span>0 – 100</span></div>)}</div>}{tab === 'Objectives' && <div className="form-stack"><Field label="目标预测"><select>{forecasts.map((item) => <option key={item.id}>{item.name}</option>)}</select></Field><Field label="目标方向"><select><option>最大化</option><option>最小化</option><option>目标值</option></select></Field></div>}{tab === 'Constraints' && <div className="form-stack"><div className="data-row data-row--header"><span>表达式</span><span>运算符</span><span>限制</span></div><div className="data-row"><input defaultValue="总配置比例" /><select><option>&lt;=</option><option>=</option></select><input defaultValue="100" /></div><Button><Plus size={14} /> 添加约束</Button></div>}{tab === 'Input Data' && <div className="form-stack"><Field label="历史数据范围"><input defaultValue="历史!B2:M24" /></Field><label className="check-row"><input type="checkbox" defaultChecked /> 数据包含标题</label><label className="check-row"><input type="checkbox" defaultChecked /> 检测季节性</label></div>}{tab === 'Methods' && <div className="option-cards"><button className="is-selected"><LineChart size={20} /><strong>自动</strong><span>比较支持的方法</span></button><button><TrendingUp size={20} /><strong>指数平滑</strong><span>配置水平和趋势</span></button><button><Clock3 size={20} /><strong>季节性</strong><span>配置周期</span></button></div>}{tab === 'Options' && <div className="form-stack"><Field label={kind === 'optquest' ? '最大迭代次数' : '预测周期数'}><input type="number" defaultValue={kind === 'optquest' ? '1000' : '12'} /></Field><label className="check-row"><input type="checkbox" defaultChecked /> 显示进度窗口</label><label className="check-row"><input type="checkbox" /> 创建结果工作表</label></div>}{tab === 'Results' && <EmptyState icon={<ClipboardList size={28} />} title="尚未生成结果" text={`${kind === 'optquest' ? '优化' : '预测'}算法未包含在第一版中。请返回配置或关闭窗口。`} />}</div></div>;
}

function HelpContent() {
  const [tab, setTab] = useState('About');
  return <div className="help-layout"><aside>{['About', 'Quick reference', 'Keyboard', 'License'].map((item) => <button className={tab === item ? 'is-active' : ''} key={item} onClick={() => setTab(item)}>{item === 'About' ? <Info size={16} /> : item === 'Keyboard' ? <Grid2X2 size={16} /> : <BookOpen size={16} />}{helpTabLabels[item]}</button>)}</aside><section>{tab === 'About' && <><div className="about-brand"><span><Sparkles size={26} /></span><div><h3>水晶球网页版界面原型</h3><p>版本 0.1 · 第一版界面复刻</p></div></div><div className="notice notice--warning"><Info size={16} /><span>非官方产品，仅为内部界面评估原型。相关商标归各自权利人所有。</span></div><dl className="about-list"><dt>运行环境</dt><dd>仅浏览器运行的界面演示</dd><dt>算法</dt><dd>未包含</dd><dt>工作簿读写</dt><dd>未包含</dd><dt>数据处理</dt><dd>内存中的静态示例数据</dd></dl></>}{tab === 'Quick reference' && <div className="help-articles"><article><Sparkles size={18} /><div><h4>定义</h4><p>选择单元格后配置假设、决策变量或预测。</p></div></article><article><Play size={18} /><div><h4>运行</h4><p>启动可复现的演示计数器，或加载内置静态快照。</p></div></article><article><BarChart3 size={18} /><div><h4>分析</h4><p>查看静态图表、报告和提取预览。</p></div></article></div>}{tab === 'Keyboard' && <div className="shortcut-table"><div><kbd>方向键</kbd><span>移动当前单元格</span></div><div><kbd>回车键</kbd><span>应用公式栏或地址</span></div><div><kbd>制表键</kbd><span>在控件之间移动</span></div><div><kbd>退出键</kbd><span>关闭当前窗口</span></div></div>}{tab === 'License' && <div className="form-stack"><h3>原型范围</h3><p className="detail-copy">此实现使用自绘样式、网页图表和开源图标，不包含安装目录中的截图、程序文件或图标资源。示例名称仅作为兼容性研究标签。</p><div className="notice notice--neutral"><Info size={16} /><span>公开发布前应进行商标、示例数据和视觉内容许可审查。</span></div></div>}</section></div>;
}

export default App;
