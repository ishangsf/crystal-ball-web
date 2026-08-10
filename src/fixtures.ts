import type { DemoCell, DemoWorkbook, ModelObject } from './types';

const asMap = (rows: Array<[string, string | number, string?, DemoCell['kind']?]>) =>
  Object.fromEntries(
    rows.map(([address, value, formula, kind]) => [address, { value, formula, kind }]),
  );

const object = (
  id: string,
  address: string,
  name: string,
  kind: ModelObject['kind'],
  sheet: string,
): ModelObject => ({ id, address, name, kind, sheet });

export const workbooks: DemoWorkbook[] = [
  {
    id: 'dcf',
    name: '现金流分析',
    file: '现金流分析.xlsx',
    category: '现金流 / 投资',
    description: '用折现现金流评估项目价值，包含收入增长、成本和净现值演示对象。',
    sheets: ['现金流模型', '假设', '摘要'],
    activeSheet: '现金流模型',
    cells: asMap([
      ['B2', '折现现金流分析'],
      ['B4', '关键假设'],
      ['B5', '收入增长率'], ['C5', 0.08, undefined, 'assumption'],
      ['B6', '营业利润率'], ['C6', 0.24, undefined, 'assumption'],
      ['B7', '折现率'], ['C7', 0.095, undefined, 'decision'],
      ['B9', '预测年度'], ['C9', 2026], ['D9', 2027], ['E9', 2028], ['F9', 2029], ['G9', 2030],
      ['B10', '收入'], ['C10', 1250], ['D10', 1350], ['E10', 1458], ['F10', 1575], ['G10', 1701],
      ['B11', '经营现金流'], ['C11', 300], ['D11', 324], ['E11', 350], ['F11', 378], ['G11', 408],
      ['B13', '企业价值'], ['C13', 3842, '=NPV(C7,C11:G11)', 'forecast'],
      ['B14', '净现值'], ['C14', 1218, '=C13-C16', 'forecast'],
      ['B16', '初始投资'], ['C16', 2624],
      ['I4', '模型说明'], ['I5', '蓝色单元格为假设'], ['I6', '琥珀色单元格为决策变量'], ['I7', '绿色单元格为预测'],
    ]),
    objects: [
      object('dcf-a1', 'C5', '收入增长率', 'assumption', '现金流模型'),
      object('dcf-a2', 'C6', '营业利润率', 'assumption', '现金流模型'),
      object('dcf-d1', 'C7', '折现率', 'decision', '现金流模型'),
      object('dcf-f1', 'C13', '企业价值', 'forecast', '现金流模型'),
      object('dcf-f2', 'C14', '净现值', 'forecast', '现金流模型'),
    ],
  },
  {
    id: 'futura',
    name: '未来公寓',
    file: '未来公寓.xlsx',
    category: '房地产 / 运营',
    description: '公寓开发的租金、入住率、成本和投资回报情景。',
    sheets: ['公寓模型', '输入', '控制面板'],
    activeSheet: '公寓模型',
    cells: asMap([
      ['B2', '未来公寓'], ['B4', '月租金'], ['C4', 1850, undefined, 'assumption'],
      ['B5', '入住率'], ['C5', 0.91, undefined, 'assumption'], ['B6', '单元数'], ['C6', 140, undefined, 'decision'],
      ['B8', '年度收入'], ['C8', 2828280, '=C4*C5*C6*12', 'forecast'], ['B9', '运营成本'], ['C9', 1240000],
      ['B10', '净运营收入'], ['C10', 1588280, '=C8-C9', 'forecast'],
    ]),
    objects: [object('fa-a1', 'C4', '月租金', 'assumption', '公寓模型'), object('fa-a2', 'C5', '入住率', 'assumption', '公寓模型'), object('fa-d1', 'C6', '单元数', 'decision', '公寓模型'), object('fa-f1', 'C8', '年度收入', 'forecast', '公寓模型'), object('fa-f2', 'C10', '净运营收入', 'forecast', '公寓模型')],
  },
  {
    id: 'portfolio',
    name: '组合配置',
    file: '组合配置.xlsx',
    category: '组合 / 优化',
    description: '在多资产权重、预期回报和风险之间进行组合配置。',
    sheets: ['投资组合', '市场数据', '约束'],
    activeSheet: '投资组合',
    cells: asMap([
      ['B2', '投资组合配置'], ['B4', '资产'], ['C4', '权重'], ['D4', '预期收益'], ['E4', '波动率'],
      ['B5', '股票'], ['C5', 0.45, undefined, 'decision'], ['D5', 0.105, undefined, 'assumption'], ['E5', 0.18],
      ['B6', '债券'], ['C6', 0.35, undefined, 'decision'], ['D6', 0.048, undefined, 'assumption'], ['E6', 0.07],
      ['B7', '另类资产'], ['C7', 0.2, undefined, 'decision'], ['D7', 0.075, undefined, 'assumption'], ['E7', 0.13],
      ['B9', '组合收益'], ['C9', 0.0791, '=SUMPRODUCT(C5:C7,D5:D7)', 'forecast'], ['B10', '组合风险'], ['C10', 0.112, '=PORTFOLIO_RISK()', 'forecast'],
    ]),
    objects: [object('pa-d1', 'C5', '股票权重', 'decision', '投资组合'), object('pa-d2', 'C6', '债券权重', 'decision', '投资组合'), object('pa-a1', 'D5', '股票收益', 'assumption', '投资组合'), object('pa-a2', 'D6', '债券收益', 'assumption', '投资组合'), object('pa-a3', 'D7', '另类资产收益', 'assumption', '投资组合'), object('pa-f1', 'C9', '组合收益', 'forecast', '投资组合'), object('pa-f2', 'C10', '组合风险', 'forecast', '投资组合')],
  },
  {
    id: 'oilfield',
    name: '油田开发',
    file: '油田开发.xlsx',
    category: '能源 / 工程',
    description: '油田开发决策，包含储量、油价、井数和项目净现值。',
    sheets: ['开发', '生产', '经济性'],
    activeSheet: '开发',
    cells: asMap([
      ['B2', '油田开发'], ['B4', '可采储量（百万桶）'], ['C4', 82, undefined, 'assumption'],
      ['B5', '油价（美元/桶）'], ['C5', 76, undefined, 'assumption'], ['B6', '开发井数'], ['C6', 12, undefined, 'decision'],
      ['B8', '资本成本（百万元）'], ['C8', 410], ['B9', '项目净现值（百万元）'], ['C9', 268, '=PROJECT_NPV()', 'forecast'],
      ['B10', '峰值产量'], ['C10', 34000, '=PEAK_RATE()', 'forecast'],
    ]),
    objects: [object('of-a1', 'C4', '可采储量', 'assumption', '开发'), object('of-a2', 'C5', '油价', 'assumption', '开发'), object('of-d1', 'C6', '开发井数', 'decision', '开发'), object('of-f1', 'C9', '项目净现值', 'forecast', '开发'), object('of-f2', 'C10', '峰值产量', 'forecast', '开发')],
  },
  {
    id: 'product',
    name: '产品预测',
    file: '产品预测.xlsx',
    category: '销售 / 需求',
    description: '多期产品销量与市场增长预测场景，提供时间序列预测配置入口。',
    sheets: ['预测', '历史', '季节性'],
    activeSheet: '预测',
    cells: asMap([
      ['B2', '产品预测'], ['B4', '季度'], ['C4', '第一季度'], ['D4', '第二季度'], ['E4', '第三季度'], ['F4', '第四季度'],
      ['B5', '基础需求'], ['C5', 18400], ['D5', 19600], ['E5', 21100], ['F5', 23800],
      ['B6', '市场增长率'], ['C6', 0.065, undefined, 'assumption'], ['B7', '季节性因子'], ['C7', 1.12, undefined, 'assumption'],
      ['B8', '促销投入'], ['C8', 450000, undefined, 'decision'], ['B10', '年度销量'], ['C10', 89500, '=SUM(C5:F5)*(1+C6)', 'forecast'],
      ['B11', '收入'], ['C11', 6712500, '=C10*75', 'forecast'],
    ]),
    objects: [object('pf-a1', 'C6', '市场增长率', 'assumption', '预测'), object('pf-a2', 'C7', '季节性因子', 'assumption', '预测'), object('pf-d1', 'C8', '促销投入', 'decision', '预测'), object('pf-f1', 'C10', '年度销量', 'forecast', '预测'), object('pf-f2', 'C11', '收入', 'forecast', '预测')],
  },
  {
    id: 'project',
    name: '项目成本估算',
    file: '项目成本估算.xlsx',
    category: '项目 / 工程',
    description: '从人工、材料和工期不确定性汇总项目成本与完工日期。',
    sheets: ['成本模型', '工作包', '摘要'],
    activeSheet: '成本模型',
    cells: asMap([
      ['B2', '项目成本估算'], ['B4', '工程人工成本'], ['C4', 920000, undefined, 'assumption'],
      ['B5', '材料成本'], ['C5', 1480000, undefined, 'assumption'], ['B6', '预备费率'], ['C6', 0.12, undefined, 'decision'],
      ['B8', '基础估算'], ['C8', 2400000], ['B9', '项目总成本'], ['C9', 2688000, '=SUM(C4:C5)*(1+C6)', 'forecast'],
      ['B10', '完工天数'], ['C10', 286, '=CRITICAL_PATH()', 'forecast'],
    ]),
    objects: [object('pc-a1', 'C4', '工程人工成本', 'assumption', '成本模型'), object('pc-a2', 'C5', '材料成本', 'assumption', '成本模型'), object('pc-d1', 'C6', '预备费率', 'decision', '成本模型'), object('pc-f1', 'C9', '项目总成本', 'forecast', '成本模型'), object('pc-f2', 'C10', '完工天数', 'forecast', '成本模型')],
  },
];

export const distributions = [
  { id: 'normal', name: '正态分布', zh: '正态分布', group: 'Basic', description: '围绕均值对称分布，适用于多种独立影响共同作用的变量。', params: ['均值', '标准差'] },
  { id: 'triangular', name: '三角分布', zh: '三角分布', group: 'Basic', description: '通过最小值、最可能值与最大值描述有界估计。', params: ['最小值', '最可能值', '最大值'] },
  { id: 'uniform', name: '均匀分布', zh: '均匀分布', group: 'Basic', description: '指定区间内所有值具有相同可能性。', params: ['最小值', '最大值'] },
  { id: 'lognormal', name: '对数正态分布', zh: '对数正态分布', group: 'Basic', description: '仅取正值且具有右侧长尾的连续分布。', params: ['位置', '均值', '标准差'] },
  { id: 'yes-no', name: '是-否分布', zh: '是-否分布', group: 'Basic', description: '用成功概率描述两个离散结果。', params: ['“是”的概率'] },
  { id: 'discrete-uniform', name: '离散均匀分布', zh: '离散均匀分布', group: 'All', description: '给定整数区间内每个值具有相同可能性。', params: ['最小值', '最大值', '步长'] },
  { id: 'beta', name: '贝塔分布', zh: '贝塔分布', group: 'All', description: '用于描述有限区间内的多种偏斜形状。', params: ['最小值', '最大值', '阿尔法参数', '贝塔参数'] },
  { id: 'weibull', name: '威布尔分布', zh: '威布尔分布', group: 'All', description: '常用于寿命、可靠性和失效时间建模。', params: ['位置', '尺度', '形状'] },
  { id: 'poisson', name: '泊松分布', zh: '泊松分布', group: 'All', description: '描述固定区间内事件发生次数。', params: ['发生率'] },
];

export const colLabels = Array.from({ length: 26 }, (_, index) => String.fromCharCode(65 + index));

export const chartSeries = [42, 58, 76, 94, 121, 154, 188, 216, 242, 268, 245, 221, 181, 137, 98, 69, 46];
export const trendSeries = [64, 71, 68, 82, 88, 96, 103, 111, 118, 126, 133, 141];
