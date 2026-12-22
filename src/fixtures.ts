import type { CellData, ModelObject, WorkbookModel } from './types';

const asMap = (rows: Array<[string, string | number, string?, CellData['kind']?]>) =>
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

/**
 * 内置业务模型均面向 GJB 5000B 研制质量管理活动。
 * 这些模型是可编辑、可计算的正式工作簿夹具，不绑定外部商业程序或
 * 私有文件结构；用户导入的标准 Excel/.cbw.json 仍由各自的导入链处理。
 */
export const workbooks: WorkbookModel[] = [
  {
    id: 'gjb-requirement-change',
    name: 'GJB 5000B 需求变更影响评估',
    file: 'GJB5000B_需求变更影响评估.xlsx',
    category: 'GJB 5000B / 需求管理',
    description: '评估需求变更率、单项变更工作量与变更控制覆盖率对返工和进度的影响。',
    sheets: ['需求影响模型', '需求基线', '变更审计'],
    activeSheet: '需求影响模型',
    cells: asMap([
      ['B2', '需求变更影响评估'],
      ['B4', '需求变更率（占基线需求）'], ['C5', 0.16, undefined, 'assumption'],
      ['B5', '单项变更工作量（人日）'], ['C6', 12, undefined, 'assumption'],
      ['B6', '变更控制覆盖率'], ['C7', 0.85, undefined, 'decision'],
      ['B8', '基线需求数量'], ['C8', 240],
      ['B10', '变更返工工作量（人日）'], ['C10', 69.12, '=C5*C8*C6*(1-C7)', 'forecast'],
      ['B11', '变更导致的进度影响（天）'], ['C11', 3.4560000000000004, '=C10/20', 'forecast'],
      ['I4', '变量说明'], ['I5', '蓝色单元格为不确定性假设'], ['I6', '琥珀色单元格为管理决策'], ['I7', '绿色单元格为计算预测'],
    ]),
    objects: [
      object('gjb-rc-a1', 'C5', '需求变更率', 'assumption', '需求影响模型'),
      object('gjb-rc-a2', 'C6', '单项变更工作量', 'assumption', '需求影响模型'),
      object('gjb-rc-d1', 'C7', '变更控制覆盖率', 'decision', '需求影响模型'),
      object('gjb-rc-f1', 'C10', '变更返工工作量', 'forecast', '需求影响模型'),
      object('gjb-rc-f2', 'C11', '变更进度影响', 'forecast', '需求影响模型'),
    ],
  },
  {
    id: 'gjb-schedule-risk',
    name: 'GJB 5000B 软件研制进度风险',
    file: 'GJB5000B_软件研制进度风险.xlsx',
    category: 'GJB 5000B / 项目策划',
    description: '量化需求变更和集成返工对研制周期的影响，评估计划缓冲的风险吸收效果。',
    sheets: ['进度风险模型', '里程碑计划', '风险处置'],
    activeSheet: '进度风险模型',
    cells: asMap([
      ['B2', '软件研制进度风险'],
      ['B4', '需求变更率'], ['C5', 0.12, undefined, 'assumption'],
      ['B5', '集成返工比例'], ['C6', 0.18, undefined, 'assumption'],
      ['B6', '计划缓冲率'], ['C7', 0.15, undefined, 'decision'],
      ['B8', '基准研制周期（天）'], ['C8', 360],
      ['B9', '承诺工期（天）'], ['C9', 450], ['D9', '可编辑初始值，请按项目承诺调整'],
      ['B10', '预计进度延误（天）'], ['C10', 91.8, '=C8*(C5+C6)*(1-C7)', 'forecast'],
      ['B11', '预计完成工期（天）'], ['C11', 451.8, '=C8+C10', 'forecast'],
    ]),
    objects: [
      object('gjb-sr-a1', 'C5', '需求变更率', 'assumption', '进度风险模型'),
      object('gjb-sr-a2', 'C6', '集成返工比例', 'assumption', '进度风险模型'),
      object('gjb-sr-d1', 'C7', '计划缓冲率', 'decision', '进度风险模型'),
      object('gjb-sr-f1', 'C10', '预计进度延误', 'forecast', '进度风险模型'),
      object('gjb-sr-f2', 'C11', '预计完成工期（天）', 'forecast', '进度风险模型'),
    ],
  },
  {
    id: 'gjb-quality-defects',
    name: 'GJB 5000B 缺陷清零与测试质量',
    file: 'GJB5000B_缺陷清零与测试质量.xlsx',
    category: 'GJB 5000B / 软件质量',
    description: '评估缺陷注入率、单轮测试发现率和测试轮次对遗留缺陷与验证通过度的影响。',
    sheets: ['质量模型', '缺陷统计', '测试验证'],
    activeSheet: '质量模型',
    cells: asMap([
      ['B2', '缺陷清零与测试质量'],
      ['B4', '缺陷注入率（每千行）'], ['C5', 0.75, undefined, 'assumption'],
      ['B5', '单轮测试发现率'], ['C6', 0.82, undefined, 'assumption'],
      ['B6', '计划测试轮次'], ['C7', 3, undefined, 'decision'],
      ['B8', '软件规模（千行）'], ['C8', 80],
      ['B10', '预计遗留缺陷数'], ['C10', 0.3499200000000003, '=C5*C8*(1-C6)^C7', 'forecast'],
      ['B11', '缺陷清零完成度'], ['C11', 0.9941679999999999, '=MIN(1,1-C10/(C5*C8))', 'forecast'],
    ]),
    objects: [
      object('gjb-qd-a1', 'C5', '缺陷注入率', 'assumption', '质量模型'),
      object('gjb-qd-a2', 'C6', '单轮测试发现率', 'assumption', '质量模型'),
      object('gjb-qd-d1', 'C7', '计划测试轮次', 'decision', '质量模型'),
      object('gjb-qd-f1', 'C10', '预计遗留缺陷数', 'forecast', '质量模型'),
      object('gjb-qd-f2', 'C11', '缺陷清零完成度', 'forecast', '质量模型'),
    ],
  },
  {
    id: 'gjb-effort-cost',
    name: 'GJB 5000B 工作量与成本估算',
    file: 'GJB5000B_工作量与成本估算.xlsx',
    category: 'GJB 5000B / 项目管理',
    description: '基于软件规模、生产率和管理储备估算研制工作量与成本，支持计划基线评审。',
    sheets: ['工作量模型', '工作包分解', '成本基线'],
    activeSheet: '工作量模型',
    cells: asMap([
      ['B2', '工作量与成本估算'],
      ['B4', '软件规模（千行）'], ['C5', 85, undefined, 'assumption'],
      ['B5', '生产率（人日/千行）'], ['C6', 22, undefined, 'assumption'],
      ['B6', '管理储备率'], ['C7', 0.15, undefined, 'decision'],
      ['B8', '单人日成本（元）'], ['C8', 1800],
      ['B10', '总工作量（人日）'], ['C10', 2150.5, '=C5*C6*(1+C7)', 'forecast'],
      ['B11', '估算成本（元）'], ['C11', 3870900, '=C10*C8', 'forecast'],
    ]),
    objects: [
      object('gjb-ec-a1', 'C5', '软件规模', 'assumption', '工作量模型'),
      object('gjb-ec-a2', 'C6', '生产率', 'assumption', '工作量模型'),
      object('gjb-ec-d1', 'C7', '管理储备率', 'decision', '工作量模型'),
      object('gjb-ec-f1', 'C10', '总工作量', 'forecast', '工作量模型'),
      object('gjb-ec-f2', 'C11', '估算成本', 'forecast', '工作量模型'),
    ],
  },
  {
    id: 'gjb-baseline-integrity',
    name: 'GJB 5000B 配置基线完整性',
    file: 'GJB5000B_配置基线完整性.xlsx',
    category: 'GJB 5000B / 配置管理',
    description: '评估配置项规模、变更记录完备率与审计覆盖率对配置基线完整性的影响。',
    sheets: ['配置基线模型', '配置项清单', '变更审计'],
    activeSheet: '配置基线模型',
    cells: asMap([
      ['B2', '配置基线完整性'],
      ['B4', '基线配置项数量'], ['C5', 260, undefined, 'assumption'],
      ['B5', '变更记录完备率'], ['C6', 0.96, undefined, 'assumption'],
      ['B6', '审计覆盖率'], ['C7', 0.9, undefined, 'decision'],
      ['B8', '受控变更数量'], ['C8', 18],
      ['B10', '缺失审计记录数'], ['C10', 35.36, '=MAX(0,C5*(1-C6*C7))', 'forecast'],
      ['B11', '基线完整性指数'], ['C11', 0.864, '=MIN(1,1-C10/MAX(1,C5))', 'forecast'],
    ]),
    objects: [
      object('gjb-bi-a1', 'C5', '基线配置项数量', 'assumption', '配置基线模型'),
      object('gjb-bi-a2', 'C6', '变更记录完备率', 'assumption', '配置基线模型'),
      object('gjb-bi-d1', 'C7', '审计覆盖率', 'decision', '配置基线模型'),
      object('gjb-bi-f1', 'C10', '缺失审计记录数', 'forecast', '配置基线模型'),
      object('gjb-bi-f2', 'C11', '基线完整性指数', 'forecast', '配置基线模型'),
    ],
  },
  {
    id: 'gjb-review-vv',
    name: 'GJB 5000B 技术评审与验证确认',
    file: 'GJB5000B_技术评审与验证确认.xlsx',
    category: 'GJB 5000B / 评审与验证',
    description: '评估技术评审覆盖率、验证发现率与评审轮次对未关闭问题和确认成熟度的影响。',
    sheets: ['评审验证模型', '评审记录', '确认测试'],
    activeSheet: '评审验证模型',
    cells: asMap([
      ['B2', '技术评审与验证确认'],
      ['B4', '技术评审覆盖率'], ['C5', 0.92, undefined, 'assumption'],
      ['B5', '验证缺陷发现率'], ['C6', 0.86, undefined, 'assumption'],
      ['B6', '计划评审轮次'], ['C7', 3, undefined, 'decision'],
      ['B8', '待验证条目数量'], ['C8', 120],
      ['B10', '未关闭验证问题数'], ['C10', 0.02634239999999999, '=C8*(1-C5)*(1-C6)^C7', 'forecast'],
      ['B11', '评审确认成熟度'], ['C11', 0.99978048, '=MIN(1,1-C10/MAX(1,C8))', 'forecast'],
    ]),
    objects: [
      object('gjb-vv-a1', 'C5', '技术评审覆盖率', 'assumption', '评审验证模型'),
      object('gjb-vv-a2', 'C6', '验证缺陷发现率', 'assumption', '评审验证模型'),
      object('gjb-vv-d1', 'C7', '计划评审轮次', 'decision', '评审验证模型'),
      object('gjb-vv-f1', 'C10', '未关闭验证问题数', 'forecast', '评审验证模型'),
      object('gjb-vv-f2', 'C11', '评审确认成熟度', 'forecast', '评审验证模型'),
    ],
  },
  {
    id: 'gjb-defect-density-quantification',
    name: 'GJB 5000B 质量目标与缺陷密度量化',
    file: 'GJB5000B_质量目标与缺陷密度量化.xlsx',
    category: 'GJB 5000B / 质量量化',
    description: '以需求评审、配置项发现和三方测试发现的缺陷数量为可编辑初始基线，量化文档、软件规模和测试用例口径下的缺陷密度目标。',
    sheets: ['目标设置', '项目策划模拟', '阶段评审模拟', '研制总结'],
    activeSheet: '项目策划模拟',
    cells: asMap([
      ['B2', 'GJB 5000B 质量目标与缺陷密度量化'],
      ['B4', '初始基线说明'], ['C4', '以下数值为可编辑初始基线，不代表真实项目测量结果。'],
      ['B5', '需求评审有效缺陷数'], ['C5', 18, undefined, 'assumption'],
      ['B6', '配置项发现缺陷数'], ['C6', 24, undefined, 'assumption'],
      ['B7', '三方测试发现缺陷数'], ['C7', 12, undefined, 'assumption'],
      ['B8', '预防与验证措施有效度'], ['C8', 0.2, undefined, 'decision'],
      ['B9', '文档页数'], ['C9', 240],
      ['B10', '软件规模（千行）'], ['C10', 60],
      ['B11', '三方测试用例'], ['C11', 500],
      ['B13', '需求评审缺陷密度（每页）'], ['C13', 0.06, '=C5*(1-C8)/C9', 'forecast'],
      ['B14', '配置项缺陷密度（每千行）'], ['C14', 0.32000000000000006, '=C6*(1-C8)/C10', 'forecast'],
      ['B15', '三方测试缺陷密度（每用例）'], ['C15', 0.019200000000000002, '=C7*(1-C8)/C11', 'forecast'],
      ['E4', '指标'], ['F4', '目标上限'], ['G4', '目标均值'], ['H4', '目标下限'],
      ['E5', '需求评审缺陷密度'], ['F5', 0.1], ['G5', 0.06], ['H5', 0.02],
      ['E6', '配置项缺陷密度'], ['F6', 0.5], ['G6', 0.32], ['H6', 0.1],
      ['E7', '三方测试缺陷密度'], ['F7', 0.04], ['G7', 0.0192], ['H7', 0.005],
      ['J4', '量化说明'], ['J5', '预测值按初始基线与有效度计算；请结合项目实际数据更新。'],
      ['J6', '0.06 为需求评审缺陷密度的初始基线参考值，不是合规结论。'],
    ]),
    sheetCells: {
      '目标设置': asMap([
        ['B2', '质量目标设置（初始模板）'],
        ['B4', '指标'], ['C4', '上限'], ['D4', '均值'], ['E4', '下限'], ['F4', '分布'], ['G4', '标准差'], ['H4', '当前阶段'], ['I4', '日期'],
        ['B5', '需求评审缺陷密度'], ['C5', 0.1], ['D5', 0.06], ['E5', 0.02], ['F5', 'Normal'], ['G5', 0.015], ['H5', '项目策划模拟'], ['I5', '日期：待填写'],
        ['B6', '配置项缺陷密度'], ['C6', 0.5], ['D6', 0.32], ['E6', 0.1], ['F6', 'Normal'], ['G6', 0.08], ['H6', '项目策划模拟'], ['I6', '日期：待填写'],
        ['B7', '三方测试缺陷密度'], ['C7', 0.04], ['D7', 0.0192], ['E7', 0.005], ['F7', 'Normal'], ['G7', 0.008], ['H7', '项目策划模拟'], ['I7', '日期：待填写'],
        ['B10', '说明'], ['C10', '编辑初始目标上限、均值、下限和标准差，形成项目质量目标基线；不代表真实项目测量结果。'],
      ]),
      '项目策划模拟': asMap([
        ['B2', '项目策划模拟（初始模板）'],
        ['B4', '质量量化输入'], ['B5', '需求评审有效缺陷数'], ['C5', 18, undefined, 'assumption'],
        ['B6', '配置项发现缺陷数'], ['C6', 24, undefined, 'assumption'],
        ['B7', '三方测试发现缺陷数'], ['C7', 12, undefined, 'assumption'],
        ['B8', '预防与验证措施有效度'], ['C8', 0.2, undefined, 'decision'],
        ['B9', '文档页数'], ['C9', 240], ['B10', '软件规模（千行）'], ['C10', 60], ['B11', '三方测试用例'], ['C11', 500],
        ['B13', '需求评审缺陷密度（每页）'], ['C13', 0.06, '=C5*(1-C8)/C9', 'forecast'],
        ['B14', '配置项缺陷密度（每千行）'], ['C14', 0.32000000000000006, '=C6*(1-C8)/C10', 'forecast'],
        ['B15', '三方测试缺陷密度（每用例）'], ['C15', 0.019200000000000002, '=C7*(1-C8)/C11', 'forecast'],
        ['E4', '指标'], ['F4', '目标上限'], ['G4', '目标均值'], ['H4', '目标下限'], ['I4', '分布'], ['J4', '标准差'],
        ['E5', '需求评审缺陷密度'], ['F5', 0.1], ['G5', 0.06], ['H5', 0.02], ['I5', 'Normal'], ['J5', 0.015],
        ['E6', '配置项缺陷密度'], ['F6', 0.5], ['G6', 0.32], ['H6', 0.1], ['I6', 'Normal'], ['J6', 0.08],
        ['E7', '三方测试缺陷密度'], ['F7', 0.04], ['G7', 0.0192], ['H7', 0.005], ['I7', 'Normal'], ['J7', 0.008],
        ['E10', '软件配置项'], ['F10', 'Software 1'], ['G10', '需求与设计基线'], ['H10', '待填写配置'],
        ['E11', '软件配置项'], ['F11', 'Software 2'], ['G11', '实现与集成基线'], ['H11', '待填写配置'],
        ['E12', '软件配置项'], ['F12', 'Software 3'], ['G12', '测试与交付基线'], ['H12', '待填写配置'],
        ['E15', '措施记录'], ['F15', '预防与验证措施有效度'], ['G15', 0.2], ['H15', '可编辑初始基线'],
        ['E17', '汇总备注'], ['F17', '当前页用于项目策划阶段的质量推演；请替换为真实度量数据后再作项目判断。'],
      ]),
      '阶段评审模拟': asMap([
        ['B2', '阶段评审模拟（初始模板）'],
        ['B4', '阶段'], ['C4', '日期'], ['D4', '措施'], ['E4', '预测值'], ['F4', '目标'], ['G4', '偏差'], ['H4', '评审结论'],
        ['B5', '需求评审'], ['C5', '日期：待填写'], ['D5', '评审清单与缺陷预防'], ['E5', 0.06], ['F5', 0.06], ['G5', 0], ['H5', '待评审'],
        ['B6', '配置项评审'], ['C6', '日期：待填写'], ['D6', '配置审计与验证'], ['E6', 0.32], ['F6', 0.32], ['G6', 0], ['H6', '待评审'],
        ['B7', '三方测试评审'], ['C7', '日期：待填写'], ['D7', '测试用例复核与缺陷闭环'], ['E7', 0.0192], ['F7', 0.0192], ['G7', 0], ['H7', '待评审'],
        ['B10', '软件配置项'], ['C10', 'Software 1'], ['D10', '当前阶段：策划'],
        ['B11', '软件配置项'], ['C11', 'Software 2'], ['D11', '当前阶段：策划'],
        ['B12', '软件配置项'], ['C12', 'Software 3'], ['D12', '当前阶段：策划'],
        ['B15', '总结备注'], ['C15', '本页为阶段评审模拟模板，结论和日期均需由项目团队填写；不代表真实项目数据。'],
      ]),
      '研制总结': asMap([
        ['B2', '研制总结（初始模板）'],
        ['B4', '质量指标'], ['C4', '预测值'], ['D4', '目标'], ['E4', '偏差'], ['F4', '上限'], ['G4', '均值'], ['H4', '下限'], ['I4', '总结状态'],
        ['B5', '需求评审缺陷密度'], ['C5', 0.06], ['D5', 0.06], ['E5', 0], ['F5', 0.1], ['G5', 0.06], ['H5', 0.02], ['I5', '待确认'],
        ['B6', '配置项缺陷密度'], ['C6', 0.32], ['D6', 0.32], ['E6', 0], ['F6', 0.5], ['G6', 0.32], ['H6', 0.1], ['I6', '待确认'],
        ['B7', '三方测试缺陷密度'], ['C7', 0.0192], ['D7', 0.0192], ['E7', 0], ['F7', 0.04], ['G7', 0.0192], ['H7', 0.005], ['I7', '待确认'],
        ['B10', '软件配置项'], ['C10', 'Software 1'], ['D10', '待填写总结记录'],
        ['B11', '软件配置项'], ['C11', 'Software 2'], ['D11', '待填写总结记录'],
        ['B12', '软件配置项'], ['C12', 'Software 3'], ['D12', '待填写总结记录'],
        ['B15', '总结说明'], ['C15', '0.06 是需求评审缺陷密度初始基线参考值；所有记录均为可编辑初始基线，不宣称真实项目测量。'],
      ]),
    },
    objects: [
      object('gjb-dd-a1', 'C5', '需求评审有效缺陷数', 'assumption', '项目策划模拟'),
      object('gjb-dd-a2', 'C6', '配置项发现缺陷数', 'assumption', '项目策划模拟'),
      object('gjb-dd-a3', 'C7', '三方测试发现缺陷数', 'assumption', '项目策划模拟'),
      object('gjb-dd-d1', 'C8', '预防与验证措施有效度', 'decision', '项目策划模拟'),
      object('gjb-dd-f1', 'C13', '需求评审缺陷密度', 'forecast', '项目策划模拟'),
      object('gjb-dd-f2', 'C14', '配置项缺陷密度', 'forecast', '项目策划模拟'),
      object('gjb-dd-f3', 'C15', '三方测试缺陷密度', 'forecast', '项目策划模拟'),
    ],
  },
];

export const distributions = [
  { id: 'normal', name: '正态分布', zh: '正态分布', group: 'Basic', description: '围绕均值对称分布，适用于多种独立影响共同作用的变量。', params: ['均值', '标准差'] },
  { id: 'triangular', name: '三角分布', zh: '三角分布', group: 'Basic', description: '通过最小值、最可能值与最大值描述有界估计。', params: ['最小值', '最可能值', '最大值'] },
  { id: 'uniform', name: '均匀分布', zh: '均匀分布', group: 'Basic', description: '指定区间内所有值具有相同可能性。', params: ['最小值', '最大值'] },
  { id: 'lognormal', name: '对数正态分布', zh: '对数正态分布', group: 'Basic', description: '仅取正值且具有右侧长尾的连续分布。', params: ['位置', '均值', '标准差'] },
  { id: 'yes-no', name: '是-否分布', zh: '是-否分布', group: 'Basic', description: '用成功概率描述两个离散结果。', params: ['“是”的概率'] },
  { id: 'discrete-uniform', name: '离散均匀分布', zh: '离散均匀分布', group: 'All', description: '给定整数区间内每个值具有相同可能性。', params: ['最小值', '最大值', '步长'] },
];

// Templates expose live draft links. Historical values are frozen explicitly into a new sheet.
const quality = workbooks.find((book) => book.id === 'gjb-defect-density-quantification')!;
const qualitySheets = quality.sheetCells!;
for (const row of [5, 6, 7]) {
  for (const [column, targetColumn] of [['F', 'C'], ['G', 'D'], ['H', 'E'], ['I', 'F'], ['J', 'G']]) qualitySheets['项目策划模拟'][`${column}${row}`].formula = `='目标设置'!${targetColumn}${row}`;
  qualitySheets['阶段评审模拟'][`E${row}`].formula = `='项目策划模拟'!C${row + 8}`;
  qualitySheets['阶段评审模拟'][`F${row}`].formula = `='目标设置'!D${row}`;
  qualitySheets['阶段评审模拟'][`G${row}`].formula = `=E${row}-F${row}`;
  for (const [column, sourceColumn] of [['C', 'E'], ['D', 'F'], ['E', 'G']]) qualitySheets['研制总结'][`${column}${row}`].formula = `='阶段评审模拟'!${sourceColumn}${row}`;
  for (const [column, sourceColumn] of [['F', 'C'], ['G', 'D'], ['H', 'E']]) qualitySheets['研制总结'][`${column}${row}`].formula = `='目标设置'!${sourceColumn}${row}`;
}
qualitySheets['阶段评审模拟'].C15 = { value: '本页实时引用策划预测与目标；使用“冻结阶段快照”保留评审时的数据，结论与日期需人工填写。' };
qualitySheets['研制总结'].C15 = { value: '本页是实时汇总草稿；使用“冻结阶段快照”保留总结时的数据，审批与签署由主平台完成。' };

export const colLabels = Array.from({ length: 100 }, (_, index) => {
  let value = index + 1;
  let label = '';
  while (value > 0) { value -= 1; label = String.fromCharCode(65 + value % 26) + label; value = Math.floor(value / 26); }
  return label;
});
