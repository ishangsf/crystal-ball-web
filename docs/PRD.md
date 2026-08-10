# Oracle Crystal Ball Web UI 复刻（V1）产品需求文档

## 1. 文档信息

| 项目 | 内容 |
| --- | --- |
| 文档版本 | V1.0 |
| 编写日期 | 2026-08-10 |
| 目标交付 | 可在浏览器中运行的 Crystal Ball 桌面式界面复刻 |
| 版本定位 | 高保真界面、配置流程和演示状态；不实现真实模拟、优化或预测算法 |
| 语言 | 简体中文为主，保留 Oracle Crystal Ball 命令的英文原名作为对照 |

### 1.1 目标

在浏览器内复刻 Oracle Crystal Ball（与 Microsoft Excel 集成时）的主要工作区、功能区、控制面板、配置页面、图表/报告/数据提取页面和导航关系。用户应能使用示例工作簿完成“选择单元格 -> 定义变量 -> 设置偏好 -> 启动/停止/重置演示 -> 查看演示结果”的完整界面流程，视觉和交互密度接近桌面产品。

### 1.2 非目标

- 不实现 Monte Carlo、Latin Hypercube、预测、拟合、敏感性计算、OptQuest 优化或任何真实算法。
- 不承诺读取/写回真实 `.xlsx`、`.xlsm`、`.mpj` 文件，不替代 Microsoft Excel 或 Oracle Crystal Ball 加载项。
- 不实现用户宏、Smart View/EPM、Dev Kit、网络协同、许可证服务、文件系统权限和企业身份认证。
- 不新增 Oracle 未在参考资料中体现的产品能力。任何“结果”必须标注为演示数据或占位数据。

## 2. 参考依据与可追溯性

实现和验收以本机安装文件为参考快照，不能把 Oracle 安装包中的图片、二进制或代码直接打包到产品中。

### 2.1 示例工作簿

根目录：`C:\Program Files\Oracle\Crystal Ball\Examples`。

首批用于界面验收的工作簿场景：

| 场景 | 参考文件 | 在 Web V1 中的用途 |
| --- | --- | --- |
| 现金流/投资 | `DCF Analysis.xlsx`、`Return on Investment.xlsx` | 默认工作簿、Assumption/Forecast 标签示例 |
| 销售与需求 | `Sales Projection.xlsx`、`Magazine Sales.xlsx`、`Product Forecasting.xlsx` | 多期表格、Forecast 图表示例 |
| 供应链/库存 | `Inventory System.xlsx`、`Gasoline Supply Chain.xlsx`、`Manufacturing Supply Chain.xlsx` | 决策变量、相关性和结果表示例 |
| 项目/工程 | `Critical Path.xlsx`、`Project Cost Estimation.xlsx`、`Tolerance Analysis.xlsx` | 变量类型、范围和配置边界示例 |
| 组合/优化 | `Portfolio Allocation.xlsx`、`Futura with OptQuest.xlsx`、`Project Selection.xlsx` | OptQuest 入口及“无算法/无结果”状态 |
| Predictor | `CB Predictor Examples\Bakery.xlsx`、`Shampoo Sales.xlsx`、`Toledo Gas.xlsm` | Predictor 入口及配置页面演示 |

其余安装示例（例如 `Cell Phone.xlsx`、`Cost Estimation.xlsm`、`DFSS Fluid Pump.xlsx`、`Product Launch.xlsm`、`Workforce with Queuing.xlsx` 等）可作为后续内容，不作为 V1 的新增功能承诺。

### 2.2 安装文档和截图

根目录：`C:\Program Files\Oracle\Crystal Ball\Docs\en\crystal_ball_users_guide`；Predictor 和 OptQuest 文档分别位于 `predictor_users_guide`、`optquest_users_guide`。

本 PRD 直接引用下列页面的结构和字段描述：

- `define_assumption_dialog.htm`、`distribution_gallery.htm`、`define_decision_dialog.htm`、`define_forecast_dialog.htm`、`define_correlation_dialog.htm`。
- `control_panel.htm`、`run_preferences.htm`、`rp_trials_tab.htm`、`rp_sampling_tab.htm`、`rp_speed_tab.htm`、`rp_options_tab.htm`、`rp_statistics_tab.htm`。
- `trend_charts_dialog.htm`、`sensitivity_charts_dialog.htm`、`scatter_charts_dialog.htm`、`overlay_charts_dialog.htm`。
- `create_report_dialog.htm`、`extract_data_dialog.htm`、`cell_preferences_dialog.htm`、`assumption_preferences_dialog.htm`、`forecast_preferences_dialog.htm`。
- `images/graphics/cbwelcomescreen.gif`、`cbcontrolpanel.gif`、`entire2007ribbon.gif`、`distgallery_basic.gif`、`corr_db_list.gif`、`corr_matrix1.gif`、`deffore1.gif` 等，用于视觉比对；不得直接复制受许可限制的资源。

### 2.3 术语

| 术语 | 本产品含义 |
| --- | --- |
| 工作簿（Workbook） | Web 中的模拟表格容器，包含工作表、网格和 Crystal Ball 标记元数据。 |
| 假设（Assumption） | 带概率分布的输入单元格；V1 只编辑配置并显示静态示例分布。 |
| 决策变量（Decision Variable） | 可控输入单元格；V1 只编辑名称、边界、类型和步长等配置。 |
| 预测（Forecast） | 结果/公式单元格；V1 只编辑名称、单位和显示偏好并显示演示结果。 |
| 试验（Trial） | 模拟的一次迭代；V1 仅显示计数器和状态动画，不计算。 |
| 结果快照 | 预置的图表、统计和报告数据，明确标记为 Demo。 |

## 3. 用户、角色与权限

### 3.1 角色

| 角色 | 目标 | V1 权限 |
| --- | --- | --- |
| 模型构建者 | 定义假设、决策变量、预测并设置偏好 | 读写当前会话的工作簿模型元数据 |
| 分析查看者 | 查看图表、统计、报告和提取预览 | 只读配置和演示结果，可改变视图偏好 |
| 演示/评审者 | 快速浏览完整产品界面 | 可加载内置示例、触发模拟状态，不产生真实计算 |

V1 不区分登录用户；所有数据为浏览器当前会话内的本地演示状态。禁用按钮应显示原因或所需前置状态。

## 4. 产品范围

### 4.1 In scope

1. 桌面式应用外壳：标题栏、快速访问工具、功能区、选项卡、状态栏和多窗格工作区。
2. 示例工作簿选择与预览：示例名称、场景说明、工作表标签、网格内容、变量高亮。
3. Crystal Ball 功能区命令和菜单：Define、Run、Analyze、Tools 分组及其下拉项。
4. 假设、决策变量、预测、相关性定义页面及字段校验。
5. Distribution Gallery（分布库）浏览、分类、详情、搜索/收藏演示。
6. Run Preferences 五个配置页：Trials、Sampling、Speed、Options、Statistics。
7. Control Panel：Start/Continue/Single Step、Stop、Reset、状态、试验计数和 More 展开统计。
8. 图表查看入口和结果窗口：Forecast、Assumption、Overlay、Trend、Sensitivity、Scatter、Comparison 的静态演示视图。
9. Create Report 与 Extract Data 配置页面、预览、成功/不可用状态。
10. OptQuest、Predictor、More Tools 入口和“功能不可用/无运行结果”占位页。
11. 可复现的导航、关闭/取消/应用/重置交互，以及前置条件和错误提示。

### 4.2 Out of scope（V1 明确不实现）

真实公式解析、概率采样、收敛/精度计算、相关性矩阵计算、图表数据聚合、报告文件导出、Excel COM、OptQuest 求解、Predictor 时间序列模型、跨会话持久化、多人协作及真实品牌授权。

## 5. 信息架构与页面清单

### 5.1 外壳布局

| 区域 | 内容 | 交互 |
| --- | --- | --- |
| 顶部标题栏 | Crystal Ball Web、当前示例、窗口控制 | 显示当前状态；窗口控制在浏览器中模拟 |
| 快速访问栏 | Save Demo、Undo、Redo、Help、菜单入口 | 可点击；没有实际文件写入 |
| 功能区标签 | Home/Crystal Ball、Data、View、Tools、Help | Crystal Ball 标签为默认；切换显示对应命令组 |
| 功能区命令区 | Define、Run、Analyze、Tools 分组 | 图标+文字、分割按钮、下拉菜单、禁用态 |
| 名称框/公式栏 | 单元格地址、演示公式和值 | 可输入地址并选中网格单元格；公式仅展示/简单文本编辑 |
| 工作表区 | 行列标题、网格、滚动条、冻结线、标签页 | 点击/拖选单元格；编辑演示值；变量标记可视化 |
| 侧栏/面板 | Workbook Navigator、Object List、Description | 显示工作表和 Assumption/Decision/Forecast 列表，支持定位 |
| 底部状态栏 | Ready/Running/Stopped、Trial、对象数量、缩放 | 状态和缩放可操作；Demo 提示常驻 |

### 5.2 页面/对话框库存

| 编号 | 页面 | 打开方式 | 必要内容 |
| --- | --- | --- | --- |
| S01 | Welcome/示例选择 | 首次进入或 File > Examples | 示例卡片、最近使用、打开 Demo |
| S02 | 工作簿工作区 | 打开示例 | 表格、标签、高亮、对象列表、控制面板入口 |
| S03 | Distribution Gallery | Define Assumption | Basic/All/Favorites 分类、分布网格、详情窗格、Search、Fit 占位 |
| S04 | Define Assumption | 选单元格后 Define Assumption | 名称、分布、参数、图形预览、More、Preferences、OK/Cancel/Apply |
| S05 | Define Decision Variable | 选单元格后 Define Decision | 名称、下/上界、Type（Continuous/Discrete）、Step、More、OK/Cancel |
| S06 | Define Forecast | 选公式单元格后 Define Forecast | 名称、Units、四类偏好页签、Specification/Precision/Filter/Auto Extract |
| S07 | Define Correlations | Define > Correlations | List/Matrix 视图、对象选择、系数编辑、校验、应用/取消 |
| S08 | Run Preferences | Run Preferences | Trials、Sampling、Speed、Options、Statistics 五页及底部按钮 |
| S09 | Control Panel | Start/Control Panel | Start/Continue、Single Step、Stop、Reset、More、状态与计数 |
| S10 | Forecast/Assumption Chart | View Charts | 直方图/累积/统计、图例、游标、视图菜单、关闭/复制占位 |
| S11 | Overlay/Trend Chart | View Charts > Overlay/Trend | Forecast 选择器、图表区域、比例/图例偏好 |
| S12 | Sensitivity/Scatter/Comparison | View Charts | Forecast/变量选择、矩阵/散点/龙卷风静态图、目标选择 |
| S13 | Create Report | Create Report | Assumptions、Decision Variables、Forecasts、Full、Index、Custom、OptQuest、Predictor |
| S14 | Custom Report | Report > Custom | 可选章节、顺序、预览、保存 Demo |
| S15 | Extract Data | Extract Data | Statistics、Percentiles、Chart Bins、Sensitivity、Values、目标工作表/范围预览 |
| S16 | Cell Preferences | Tools > Cell Prefs | Assumptions/Decision Variables/Forecasts 页签、Color、Pattern、Comment |
| S17 | More Tools | Tools > More Tools | Batch Fit、Bootstrap、Decision Table、Scenario Analysis、Tornado、Data Analysis、EPM、未实现标签 |
| S18 | OptQuest | Tools > OptQuest | Welcome、Decision Variables、Objectives、Constraints、Options、无算法结果页 |
| S19 | Predictor | Tools > Predictor | Welcome、Input Data、Methods、Options、Results、无算法结果页 |
| S20 | About/Help | Help | 版本、参考文档、许可说明、反馈入口（链接可为占位） |

## 6. 功能区和命令契约

命令名称、分组和禁用逻辑是 V1 的稳定 UI 合同。图标可以使用开源图标库，但命令文字须保留英文产品名并提供中文辅助标签。

| 分组 | 命令 | 默认行为 | 无算法边界 |
| --- | --- | --- | --- |
| Define | Define Assumption | 打开 S03，随后 S04 | 保存表单到会话元数据并高亮单元格 |
| Define | Define Decision | 打开 S05 | 仅保存配置 |
| Define | Define Forecast | 打开 S06 | 仅保存配置 |
| Define | Correlations | 打开 S07 | 系数可编辑、矩阵可视化，不参与计算 |
| Run | Start/Continue | S09 进入 Running，Demo 计数递增 | 预置进度/结果，不得声称真实模拟 |
| Run | Single Step | S09 进入 Step 状态并递增一次 Demo trial | 可撤销/重复；无公式求值 |
| Run | Stop | Running 时转为 Stopped | 保留计数和预置结果 |
| Run | Reset | 清除本次 Demo 运行状态，保留模型定义 | 弹确认；Reset 后图表/报告变为需运行 |
| Run | Run Preferences | 打开 S08 | 设置只影响界面演示或标签，不影响算法 |
| Analyze | View Charts | 打开图表菜单 | 无运行结果时展示前置提示或示例快照选择 |
| Analyze | Create Report | 打开 S13 | 生成页面预览；下载按钮为明确占位 |
| Analyze | Extract Data | 打开 S15 | 生成表格预览；不写 Excel |
| Tools | OptQuest | 打开 S18 | 显示“V1 未实现优化算法”状态 |
| Tools | Predictor | 打开 S19 | 显示“V1 未实现预测算法”状态 |
| Tools | More Tools | 打开 S17 | 各工具有配置壳或未实现状态 |

## 7. 状态模型

### 7.1 会话状态

```text
Session
├─ workbook: {id, name, sourceLabel, activeSheet}
├─ cells: [{address, value, formula?, type: normal|assumption|decision|forecast}]
├─ definitions: {assumptions[], decisions[], forecasts[], correlations[]}
├─ preferences: {run, chart, cell, report, extract}
├─ simulation: {status, trial, maxTrials, hasResults, demoSeed}
├─ windows: {activeDialog, openCharts[], controlPanelOpen}
└─ notices: [{severity, message, dismissible}]
```

### 7.2 运行状态枚举

`idle`（未运行） -> `running`（演示运行） -> `paused`（Single Step/用户暂停） -> `stopped`（停止或达到演示上限）；任意非运行状态可 `reset` 回到 `idle`。对话框打开/关闭不改变模拟状态。

### 7.3 前置条件

| 操作 | 前置条件 | 不满足时 |
| --- | --- | --- |
| Define Assumption | 至少一个空白或数值单元格 | Toast/对话框错误：不能定义文本或公式单元格 |
| Define Decision | 至少一个空白或数值单元格 | 提示选择合法单元格；显示边界必填 |
| Define Forecast | 至少一个公式单元格 | 提示 Forecast 需要公式或演示结果单元格 |
| Define Correlations | 至少两个 Assumption | 空列表页并提供“先定义 Assumption”链接 |
| View Charts/Report/Extract | `simulation.hasResults=true` 或用户选择预置快照 | 显示“请先运行 Demo 或加载示例快照” |
| Stop | `simulation.status=running` | 命令禁用，不弹错误 |
| Reset | 存在 trial 或结果 | 弹确认；无运行数据时保持禁用/无操作 |

## 8. 核心工作流

### WF-01 首次打开并选择示例

1. 显示 S01，默认选中 `DCF Analysis` 卡片。
2. 用户可搜索或按场景筛选示例，卡片展示来源文件名、工作表数、Assumption/Decision/Forecast 对象数（演示元数据）。
3. 点击 Open Demo 进入 S02，顶部显示文件名和 `Demo data` 标签。
4. 恢复最近打开示例时，若无持久化数据，仅恢复默认示例并提示“当前为临时会话”。

### WF-02 定义假设

1. 在 S02 点击一个或多个可用网格单元格。
2. 点击 Define Assumption，打开 S03。
3. 在 Basic/All/Favorites 中选择分布；选择后右侧显示名称、说明、参数输入和静态曲线预览。
4. 点击 Continue/OK 打开 S04；填写 Name、参数、可选 Preferences。
5. 必填和数值范围校验通过后点击 Apply/OK，网格高亮为 Assumption 颜色并更新 Object List。
6. Cancel/关闭不改变工作簿元数据；再次打开可编辑已有定义。

### WF-03 定义决策变量与预测

1. 选择数值单元格并打开 S05；填写名称、下限、上限、Type、Step。
2. 当 Type=Discrete 时 Step 必填且大于 0；当 Type=Continuous 时 Step 隐藏或禁用。
3. 选择公式单元格并打开 S06；填写 Name、Units。
4. 使用页签配置 Window、Precision、Filter、Auto Extract；每页保留默认值和帮助提示。
5. 保存后分别以 Decision/Forecast 颜色和图标高亮，并在侧栏更新。

### WF-04 定义相关性

1. 至少两个 Assumption 后，从 Define > Correlations 打开 S07。
2. List 视图显示成对变量和系数；Matrix 视图显示对角线锁定为 1 的相关系数矩阵。
3. 系数允许 `-1.0` 到 `1.0`，保留最多 3 位小数；非法值标红并阻止保存。
4. 选择 Apply/OK 后显示已定义关联的摘要；V1 不对系数做任何计算。

### WF-05 设置运行偏好与演示运行

1. 点击 Run Preferences 打开 S08，切换五个页签并修改字段。
2. Trials：最大试验数、Stop On Calculation Errors、Precision Control；Sampling：Use Same Sequence、Seed、Monte Carlo/Latin Hypercube、Sample Size；Speed：Extreme/Normal/Demo（未授权态）；Options：Store assumption values、Enable correlations、Assume zeroes、Run macros、Show control panel、Leave open on reset；Statistics：percentile direction/format 和 capability metrics。
3. 点击 Start/Continue，S09 显示 Running、进度条、Demo trial/上限和对象计数；进度应自动停在可复现的预置上限。
4. 点击 Single Step 时只增加一个 Demo trial 并显示 Paused/Step；点击 Continue 可继续。
5. 点击 Stop 后保留当前 trial，结果窗口可查看已加载的演示快照；点击 Reset 后清空结果状态但保留定义和偏好。

### WF-06 查看图表、报告和数据预览

1. 运行完成或加载快照后，View Charts 菜单显示 Forecast、Assumption、Overlay、Trend、Sensitivity、Scatter、Comparison。
2. 图表页支持新建、切换变量、图例/游标/缩放的视觉交互；静态图数据须标识 Demo。
3. Create Report 打开 S13，选择报告类型后进入 S14 或预览区；Full 默认包含 Assumptions、Decision Variables、Forecasts、Charts、Statistics、Percentiles 等章节。
4. Extract Data 打开 S15，选择 Statistics、Percentiles、Chart Bins、Sensitivity、Values；右侧预览将展示目标工作表和范围，但不执行文件写入。

### WF-07 OptQuest、Predictor 和 More Tools

1. 点击 OptQuest/Predictor/More Tools 均能打开对应壳页面，不因缺少算法而无响应。
2. OptQuest 页面可浏览 Decision Variables、Objectives、Constraints、Options 标签；点击 Run/Optimize 时显示明确的“V1 未实现”提示，不生成虚假最优解。
3. Predictor 页面可浏览 Input Data、Methods、Options、Results 标签；点击 Forecast 时显示“V1 未实现”提示。
4. More Tools 页面按安装文档列出 Batch Fit、Bootstrap、Decision Table、Scenario Analysis、Tornado、Data Analysis、EPM 等入口，并区分“仅配置壳/未实现”。

## 9. 详细需求（编号可追踪）

### 9.1 外壳与网格

- **UI-001** 应提供固定的桌面式层级：标题栏 > 功能区 > 公式栏 > 工作区 > 状态栏。
- **UI-002** Crystal Ball 功能区默认可见，Define/Run/Analyze/Tools 分组顺序稳定，命令支持图标、文字、快捷提示和禁用态。
- **UI-003** 网格至少支持 26 列、100 行演示数据，行列标题、当前单元格框、选区填充、横纵滚动条和工作表标签可见。
- **UI-004** 单元格类型使用可区分但不依赖颜色的标记（颜色 + 图标/边框/图例），普通、Assumption、Decision、Forecast 三类样式稳定。
- **UI-005** 侧栏可在列表中定位、重命名（仅会话内）和删除定义；删除前二次确认。
- **UI-006** 所有面板/对话框具备标题、关闭按钮、拖拽或固定尺寸策略、焦点顺序、Esc 关闭（确认框除外）。

### 9.2 定义与配置

- **CFG-001** S03 Distribution Gallery 必须包含 Basic、All、Favorites 三类；每个分布项有名称、缩略图/曲线、说明和参数入口。
- **CFG-002** S04 至少支持 Normal、Triangular、Uniform、Lognormal、Yes-No、Discrete Uniform 六个演示分布；其余分布可显示为不可用占位。
- **CFG-003** S04 参数表必须显示字段标签、单位/范围、默认值、校验错误和重置入口；保存不触发抽样。
- **CFG-004** S05 支持名称、下界、上界、类型、步长、初始值（若 UI 提供）；上下界关系和离散步长校验必须可见。
- **CFG-005** S06 支持 Name、Units 及 Window、Precision、Filter、Auto Extract 页签；每个页签保存独立状态。
- **CFG-006** S07 支持 List/Matrix 切换、选择 Assumption、系数编辑、全选/清空和非法值提示；矩阵对角线只读。
- **CFG-007** S08 五个运行偏好页签必须可切换、回填当前会话状态并提供 Apply、OK、Cancel、Defaults。
- **CFG-008** S16 按 Assumptions、Decision Variables、Forecasts 分页，支持 Color、Pattern、Add Comment To Cell 开关的演示保存。
- **CFG-009** 配置页面的“More”按钮应展开/折叠高级字段，折叠时不丢失已输入内容。

### 9.3 运行控制与演示结果

- **RUN-001** S09 必须提供 Start/Continue、Single Step、Stop、Reset、Run Preferences、More；按钮根据状态启用/禁用。
- **RUN-002** Start、Single Step、Stop、Reset 必须更新状态栏、计数器、进度条和通知；更新可复现且无真实计算。
- **RUN-003** 运行中打开配置页面时应保持状态可见；修改会影响 UI 标签或下次 Demo，不得声称改变算法结果。
- **RUN-004** Reset 只清除 Demo trial/结果快照引用，不删除假设、决策、预测和相关性定义。
- **RUN-005** 结果窗口必须显示 `Demo result`/`静态示例` 标识，禁止使用“已计算”或不实精度承诺。
- **RUN-006** 无结果时 View Charts、Create Report、Extract Data 入口显示可恢复提示，并可一键 Start Demo 或 Load Snapshot。

### 9.4 分析与工具

- **ANA-001** View Charts 菜单需覆盖 Forecast、Assumption、Overlay、Trend、Sensitivity、Scatter、Comparison 七类入口。
- **ANA-002** Forecast/Assumption 图表至少提供 Probability、Cumulative、Reverse Cumulative、Statistics 四种视图的切换外观。
- **ANA-003** Overlay/Trend 支持选择两个以上 Forecast 的选择器；Sensitivity 支持选择目标 Forecast；Scatter 支持至少两个变量并提示最多 25 个。
- **ANA-004** 图表窗口支持标题、坐标轴、图例、游标/数据提示、缩放/还原、复制占位和关闭；绘图区在空数据时显示空状态。
- **ANA-005** S13 报告类型至少包括 Assumptions、Decision Variables、Forecasts、Full、Index、Custom、OptQuest、Predictor；不可用类型说明原因。
- **ANA-006** S15 数据类型至少包括 Statistics、Percentiles、Chart Bins、Sensitivity、Values；自定义 percentile 输入有格式校验。
- **ANA-007** S17/S18/S19 所有未实现操作须提供可读的状态、原因和返回工作区按钮，不得静默失败或伪造结果。

### 9.5 反馈、错误和可观察性

- **UX-001** 保存、取消、应用、删除、重置、启动和不可用操作均需有 Toast/状态栏反馈；反馈可关闭且不遮挡主要控件。
- **UX-002** 校验错误与字段关联，使用文字说明而非只使用颜色；焦点移至第一个错误字段。
- **UX-003** 长时 Demo 运行显示进行中状态和 Stop；刷新/关闭前若有未保存配置，显示离开确认。
- **UX-004** 所有占位功能统一使用 `未实现（V1）` 标签和“仅界面演示”说明，避免用户误解。

## 10. 导航合同

### 10.1 路由/深链接

实现可采用前端路由或状态路由，但以下逻辑页面 ID 必须可唯一定位：`welcome`、`workbook`、`distribution-gallery`、`define-assumption`、`define-decision`、`define-forecast`、`define-correlations`、`run-preferences`、`control-panel`、`charts`、`report`、`extract-data`、`cell-preferences`、`more-tools`、`optquest`、`predictor`、`help`。

### 10.2 导航规则

- 打开模态对话框时背景工作区仍可见但不可编辑；关闭后恢复原选区和滚动位置。
- 从对象列表点击条目返回工作区并选中对应单元格；从图表/报告点击变量可回到对象列表。
- 浏览器后退应关闭当前最上层对话框，再返回上一个页面状态；不得丢失已应用的会话配置。
- 刷新页面默认恢复 `welcome` 或最近一次示例（取决于是否实现会话存储），必须显示当前 Demo/临时会话提示。

## 11. 验收标准

### 11.1 视觉与结构验收

| AC 编号 | 验收条件 | 对应需求 |
| --- | --- | --- |
| AC-001 | 1440x900 桌面视口首屏同时可见标题栏、功能区、公式栏、网格和状态栏；布局无重叠 | UI-001~UI-003 |
| AC-002 | 功能区命令分组和文字与第 6 节一致，鼠标悬停可读到命令说明 | UI-002、UX-004 |
| AC-003 | 加载 `DCF Analysis` 演示后，网格、对象列表和变量颜色/图标可区分；切换工作表不破坏布局 | UI-003~UI-005 |
| AC-004 | S03/S04 的 Basic/All/Favorites、分布列表、详情窗格、参数表和按钮层级可在一屏内识别 | CFG-001~CFG-003 |
| AC-005 | S08 五个页签、字段分组、底部按钮与文档描述一致；切换页签不丢值 | CFG-007 |
| AC-006 | S09 控制按钮、状态、trial 计数和 More 展开统计齐全；图标和文字均有 | RUN-001~RUN-002 |
| AC-007 | 图表、报告、提取页面使用统一窗口框架，空状态、Demo 标识和返回入口清晰 | RUN-005~RUN-006、ANA-001~ANA-006 |

### 11.2 交互与状态验收

| AC 编号 | 验收步骤与预期 | 对应需求 |
| --- | --- | --- |
| AC-008 | 选数值单元格 -> Define Assumption -> 选择 Normal -> 保存；单元格标记为 Assumption，定义出现在列表 | CFG-001~CFG-003 |
| AC-009 | 在相同工作簿定义 Decision 和 Forecast；非法公式/文本选择会被阻止并提示 | CFG-004~CFG-005、UX-002 |
| AC-010 | 两个 Assumption 打开 Correlations，List/Matrix 切换，输入 0.5 保存；输入 1.2 时阻止保存 | CFG-006 |
| AC-011 | 修改 Run Preferences 后 Start Demo；状态依次显示 Running/Stopped，Single Step 只增 1，Reset 保留定义并清除结果 | RUN-001~RUN-004 |
| AC-012 | 无结果点 View Charts/Create Report/Extract Data，提示前置条件；Load Snapshot 后三者可查看 Demo 内容 | RUN-006、ANA-001~ANA-006 |
| AC-013 | 点击 OptQuest、Predictor、More Tools 的未实现操作，均显示明确占位状态且可返回 | ANA-007、UX-004 |
| AC-014 | 浏览器后退/关闭模态窗口后，原单元格选区、配置值和页面状态按第 10 节恢复 | UI-006、导航规则 |

### 11.3 无障碍与兼容性验收

| AC 编号 | 验收条件 | 对应需求 |
| --- | --- | --- |
| AC-015 | 全部核心流程可仅用键盘完成：打开示例、打开定义页、填写字段、保存/取消、启动/停止/重置、查看图表 | A11Y-001~A11Y-004 |
| AC-016 | 关键图标有可访问名称；状态变更使用 live region 或等效读屏提示；错误与字段关联 | A11Y-002~A11Y-003 |
| AC-017 | 1280x720、1440x900、1920x1080 视口无水平溢出主页面；窄屏提供可滚动工作区和可折叠侧栏，控件文字不截断 | RESP-001~RESP-003 |
| AC-018 | Chrome/Edge 最新稳定版加载无控制台致命错误；刷新不造成未处理异常 | COMP-001 |

## 12. 无障碍、响应式与视觉约束

### 12.1 无障碍

- **A11Y-001** 使用语义化按钮、菜单、Tab、dialog、grid、row、cell 角色；焦点环始终可见。
- **A11Y-002** 图标按钮必须有 `aria-label`/可见 Tooltip；图表提供摘要文本或数据表替代视图。
- **A11Y-003** 状态栏、Toast、错误提示使用 `aria-live` 或等效机制；不能只通过颜色表示状态。
- **A11Y-004** 键盘顺序遵循视觉顺序；Tab/Shift+Tab、Enter/Space、Esc、箭头键行为稳定；表格支持方向键移动。
- **A11Y-005** 正文与控件文本满足 WCAG AA 对比度；支持浏览器缩放 200%，不隐藏核心字段。

### 12.2 响应式

- **RESP-001** 桌面优先，主工作区最小宽度 960px；浏览器较窄时网格横向滚动，功能区允许分组折叠。
- **RESP-002** 侧栏在小于 1100px 时可折叠为图标栏；模态窗口在小于 720px 高度时内容区滚动，底部操作固定可见。
- **RESP-003** 不使用随视口线性缩放字体；网格、工具栏、按钮等固定格式元素使用稳定尺寸与最小点击区域 32px。
- **RESP-004** 触控设备的主要操作目标至少 44x44px；悬停提示需有可访问的点击/聚焦替代。

### 12.3 视觉基线

- 采用 Excel/Crystal Ball 风格的浅灰工作区、蓝色选中态、白色对话框、细边框和紧凑间距；不直接复制 Oracle 图像资源。
- 保留经典功能区的图标+文字层级、分割按钮、下拉箭头、页签和状态颜色语义。
- 所有图表使用清晰坐标轴、图例和网格线；演示数据以固定色板呈现，并在标题或角标标注 Demo。

### 12.4 浏览器兼容性

- **COMP-001** 支持 Chrome 和 Edge 最新稳定版；加载、核心工作流和页面刷新不得产生控制台致命错误或未处理异常。

## 13. 数据与错误处理

### 13.1 演示数据

- 示例工作簿由前端内置最小 JSON/fixture 表示，包含固定网格值、公式文本、对象定义和静态结果序列。
- 用户编辑只作用于当前会话；刷新、关闭或切换示例可丢弃未保存修改，必须提前提示。
- 运行控制只切换状态机和选取静态快照，不执行公式、抽样或网络请求。

### 13.2 必须覆盖的边界

| 场景 | 预期 |
| --- | --- |
| 未选择单元格点击 Define | 命令禁用或提示选择单元格 |
| 选择文本/公式定义 Assumption/Decision | 阻止保存并标注具体单元格 |
| 选择多个混合类型单元格 | 显示逐项错误；允许用户返回重新选择 |
| 下限大于上限/步长为 0/系数越界 | 字段级错误，OK/Apply 禁用 |
| 运行中重复点击 Start/Reset | Start 防抖；Reset 弹确认并说明结果将被清除 |
| 图表没有足够变量 | 空状态说明最少变量数和返回入口 |
| 选择超过 25 个 Scatter 变量 | 阻止第 26 个并说明上限 |
| 浏览器刷新/离开页面 | 有未应用配置时弹离开确认；已应用状态可恢复或明确丢弃 |
| 图表/报告加载失败 | 保留窗口框架，显示可重试和返回工作区，不显示伪造数据 |

## 14. 质量与验收方法

1. 对照第 2 节文档截图进行桌面视口截图比对，至少覆盖 S02、S03、S04、S08、S09、S10、S13。
2. 以 AC-008~AC-014 执行手工冒烟流程，记录每个步骤的状态和截图。
3. 使用浏览器键盘导航和读屏/可访问性检查，验证 AC-015~AC-016。
4. 在 Chrome 和 Edge 最新稳定版验证 AC-018；运行仓库已有的 lint/typecheck/build 命令（若尚未建立则在交付记录中注明）。
5. 验收记录必须注明“未实现算法”范围，不能以静态 Demo 结果作为算法正确性证据。

## 15. 许可、品牌与内容合规

- Oracle Crystal Ball、Oracle、OptQuest、Predictor 及相关标识属于其各自权利人；V1 仅用于内部 UI 评估/原型，不能暗示 Oracle 背书或兼容认证。
- 安装目录 README 明确包含 Oracle 版权及第三方许可限制；产品不得复制安装包中的二进制、HTML、截图、图标或受限文案。实现应使用自绘 CSS/开源图标，并在 About/Help 中显示“非 Oracle 官方产品，仅为界面原型”。
- 示例文件名和业务场景仅作为参考标签；如需公开发布，应由法务确认示例数据、产品名称和截图的再分发权限，并替换为自有演示数据。
- 不收集或上传用户工作簿、单元格数据或运行信息；V1 所有状态默认保存在浏览器内存。

## 16. 假设与开放问题

### 16.1 当前假设

1. 交付环境为现代 Chromium 浏览器，桌面视口是主要使用场景。
2. 第一版由前端本地 fixtures 驱动，不需要后端、数据库或登录。
3. 用户接受英文命令名+中文说明的混合语言，以保持与 Crystal Ball 文档和 ribbon 一致。
4. 静态结果快照足以展示图表、报告和提取流程；所有页面都明确标注 Demo。
5. 实现团队可以依据安装文档截图进行视觉取舍，但不能直接复用受版权限制的图片资源。

### 16.2 开放问题（不阻塞 V1 原型）

| 编号 | 问题 | 默认决策/影响 |
| --- | --- | --- |
| Q-01 | 是否需要真实 Excel 文件导入/导出？ | V1 不支持；后续需单独定义解析和权限方案 |
| Q-02 | 是否需要 Oracle 商标或官方图标？ | 默认不使用；由法务确认后再决定品牌皮肤 |
| Q-03 | 是否需要持久化会话或用户账号？ | 默认不持久化；V2 再定义存储和认证 |
| Q-04 | 是否要实现预测/优化算法？ | 不在 V1；需新的算法需求、数据契约和测试计划 |
| Q-05 | 移动端是否为正式支持目标？ | V1 只保证可滚动和可折叠，不承诺移动端完整体验 |
| Q-06 | 是否需要导出 PDF/CSV/Excel？ | V1 仅预览；文件导出需确认格式和许可 |

## 17. 交付定义（Definition of Done）

- [ ] S01~S20 页面库存均有可访问入口或明确的“未实现（V1）”占位页。
- [ ] UI-001~UI-006、CFG-001~CFG-009、RUN-001~RUN-006、ANA-001~ANA-007、UX-001~UX-004 已实现并可演示。
- [ ] AC-001~AC-014 的手工流程通过，AC-015~AC-018 的兼容性/无障碍结果有记录。
- [ ] 所有算法、文件写入和外部连接均未被误标为已实现；Demo 数据和提示统一。
- [ ] 仅使用自有或获授权资源；About/Help 页面包含非官方产品声明。
- [ ] 交付时记录改动文件、验证命令、结果、已知风险和阻塞项。
