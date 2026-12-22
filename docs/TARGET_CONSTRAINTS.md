# 目标限制与开发优先级

## 0. 本次目标限制更新（2026-08-13）

本次更新将最新开发要求固化为项目级硬约束：开发工作的首要目标是对标 Crystal Ball 的完整核心功能，尤其是用户点击“启动计算”之后的真实抽样、公式重算、统计汇总、分析算法、运行状态、结果谱系以及图形渲染展示，并使算法结果、统计口径和图形语义与 Crystal Ball 保持可复验的一致性。页面美化、配置页装饰、报告排版、平台扩展、部署包装和其他当前不直接影响计算闭环的工作，不得成为主线重点、反复占用主线资源或用来冲抵核心功能缺陷。

执行该约束时必须遵守以下门禁：

1. 任何“启动计算”相关功能只有在真实运行结果驱动、结果可追溯、异常路径明确且通过 Crystal Ball 数值/结构化图形对标后，才可标记为已完成。
2. 算法、统计或图形语义存在高严重性差异时，相关功能和阶段保持“进行中”；不得使用演示数据、静态截图、旧缓存或伪成功状态掩盖差异。
3. 每个任务必须写明对主验收路径的直接贡献，并关联至少一个 `CAL`、`ANA` 或 `GFX` 条目；不满足该条件的任务不得占用 P0 主线资源。
4. 一个核心对标任务完成后，必须立即进入下一项未完成的核心对标任务；只有记录了核心/安全/外部阻塞证据的情况才能暂时改变顺序。

### 0.1 最新要求落地记录

| 本次要求 | 已固化的目标限制 | 必须提供的验收证据 |
|---|---|---|
| 开发重心对标 Crystal Ball 完整功能 | 计算闭环和 Crystal Ball 行为对标为 P0；页面、报告、部署等外围工作不得冲抵核心欠账 | 每个核心模块均有 `CAL`/`ANA`/`GFX` 条目、参考运行和当前状态 |
| 重点验证点击“启动计算”后的行为 | “启动计算”是唯一事实起点，必须执行当前模型的真实抽样、公式重算、统计汇总和分析算法 | `runId`、模型哈希、配置、种子、试验数、错误数及终态日志 |
| 算法和图形结果与 Crystal Ball 保持一致 | 数值黄金结果、统计口径、分箱/百分位/累积方向、坐标和数据系列均纳入对标；未通过即保持“进行中” | 结构化图形断言、数值差异报告、必要的视觉快照和重复复验记录 |
| 不在现阶段死磕非核心事项 | 只改变外观、装饰、报告排版、平台包装或部署材料且不影响计算闭环的任务降为 P2/P3 | 排期项必须填写主验收路径贡献；无直接贡献不得占用 P0 资源 |
| 核心任务完成后持续推进 | 关闭一个 `CAL`/`ANA`/`GFX` 条目后，立即登记并启动下一个未完成核心对标任务；暂停必须有阻塞证据和恢复条件 | 连续任务队列、负责人、阻塞记录、下一条复验命令 |

以上记录是本次用户要求的正式落地凭据。若后续计划、任务状态或交付说明与本记录冲突，以本文件的 P0 优先级、启动计算门禁和 Crystal Ball 一致性验收为准。

## 1. 文档定位

本文件是产品需求、功能矩阵、开发排期和发布验收共同遵循的目标限制。它把“对标 Crystal Ball 完整功能”落实为可执行的开发顺序和阻断门禁。2026-08-13 起，用户最新要求“开发重心聚焦 Crystal Ball 启动后的真实算法及图形结果一致性”作为本文件的生效约束；后续任务、资源分配和阶段结论均必须以此为准。若本文件与其他计划或界面文案冲突，以本文件以及算法、图形结果的可核对性为准。

2026-08-24 起，产品面向用户的内置示例数据和模型必须围绕 GJB 5000B 军用软件研制业务场景。现金流、房地产、证券组合、油田、商品销售等无关商业模型必须从产品入口、快捷操作和用户说明中移除。Oracle Crystal Ball Examples 仍保留为隔离、只读、不随产品分发的算法与图形对标证据，不能因不再展示这些商业场景而取消逐功能对比任务或降低 Oracle 黄金门禁。

### 1.1 当前产品目录与结果展示基线（2026-08-24）

- 面向用户的内置目录固定为七个自主 GJB 5000B 模型：`gjb-requirement-change`、`gjb-schedule-risk`、`gjb-quality-defects`、`gjb-effort-cost`、`gjb-baseline-integrity`、`gjb-review-vv`、`gjb-defect-density-quantification`。它们覆盖需求管理、项目策划、软件质量、项目管理、配置管理、评审/验证确认，以及质量目标与缺陷密度量化；欢迎页、快捷入口和内置目录不得重新出现现金流、房地产、证券组合、油田或商品销售模型。新模型的四工作表必须保留附件的目标设置、策划模拟、阶段评审模拟和研制总结流程，照片缺失数值仅可标为可编辑初始基线。
- `C:\Program Files\Oracle\Crystal Ball\Examples`（含 `CB Predictor Examples`）只用于逐个“示例 × 功能 × 视图”的只读对标。参考文件不作为产品内置业务模型，不随产品分发；导入器不读取/解释/写回 `CB_DATA_`、`CB_*`、`_XLL.CB.*`，不执行 VBA。
- 图表页的运行身份展示必须保持单一事实源：同一图表工作区只渲染一个“运行结果谱系”区域；图表标题使用“当前运行结果”，随机种子只在谱系字段中展示，不在标题徽章重复展示。`tests/statistics-chart-regression.test.ts` 的谱系断言是该 UI 合同证据。
- 该基线只描述产品目录和展示合同，不改变 Crystal Ball 算法/统计/图形黄金门禁；产品自洽 SVG、统计、KS 或公开聚合输出均不得写成 Oracle parity。

## 2. 最终目标

产品不是界面演示，也不是静态结果查看器。最终目标是提供一套可独立运行的风险分析与决策平台，覆盖 Crystal Ball 的完整核心工作流：

1. 定义假设、预测、决策变量、相关性和公式依赖。
2. 启动、暂停、继续、停止、重试和重置真实仿真任务。
3. 执行可复现随机数、概率分布、蒙特卡洛、拉丁超立方、公式重算和流式统计。
4. 生成并解释预测分布、概率/累积/反向累积、统计量、百分位、趋势、散点、叠加、敏感性、龙卷风、情景、分布拟合、决策表、优化和时间序列预测结果。
5. 保存可追溯运行记录，完成导入、建模、运行、分析、保存和重新打开闭环。

“启动计算后能得到与 Crystal Ball 可核对的算法结果，并以相同语义的图形解释结果”是产品首要验收对象。页面数量、外观细节、报告排版、部署编排和其他外围能力都不能替代该目标。

### 2.1 主验收路径与资源限制

本项目后续开发以以下用户路径作为唯一主验收路径：

`打开模型 → 配置假设/预测/决策变量 → 点击启动计算 → 执行真实仿真 → 等待终态 → 查看预测结果 → 切换图形与统计视图 → 保存并重新打开结果`

- 每一项开发任务必须明确它对这条路径的影响，并在交付记录中关联对应的 `CAL`、`ANA` 或 `GFX` 条目；无法关联主路径的工作不得提升优先级。
- 点击“启动计算”之后，计算内核、统计口径、结果谱系和图形渲染是同一个验收单元。只完成页面、按钮、配置弹窗、接口占位或静态图表，不得视为该功能完成。
- 结果图形必须由本次真实运行生成的 `SimulationResult` 驱动；图形的数值、分箱、累积方向、百分位、排序、坐标、区间带、单位和空/错状态都必须可与 Crystal Ball 参考运行逐项核对。
- 当算法结果或图形语义尚未达到对标门槛时，应优先修复该差异；相关入口必须隐藏、禁用或显示中文诊断，不得用演示数据、固定截图、缓存结果或“成功”提示掩盖缺口。
- 资源调度顺序固定为：真实计算与结果图形（P0）→ 直接影响计算结果的模型/公式/工作簿兼容（P1）→ 平台服务与报告（P2）→ 部署、性能和文档收尾（P3）。P0 存在高严重性问题时，不得以 P2/P3 交付冲抵或宣称阶段完成。
- 视觉复刻只服务于 Crystal Ball 的交互语义和结果解释；当视觉细节与算法正确性发生冲突时，以算法、统计和图形语义为准。
- 每个阶段完成后必须继续推进下一项未完成的核心对标任务，不能因外围阶段完成、界面可用或演示流程可运行而中断主线。

### 2.2 最新开发重心限制（2026-08-13 生效）

本节是当前最高优先级的执行约束。后续开发工作的重心固定为“对标 Crystal Ball 完整核心功能”，尤其是用户点击“启动计算”之后的真实算法、统计结果和图形渲染展示；不得继续把暂不影响核心计算闭环的外围能力作为主线。这里的“完整功能”必须按用户点击“启动计算”后的实际行为判定，至少包括：

1. 使用当前模型和配置执行真实抽样、公式重算、统计汇总及分析算法；
2. 将本次运行产生的结果以 Crystal Ball 对应语义的图形、表格和交互读数展示；
3. 对算法结果、统计口径、分箱/百分位/排序、坐标和图形结构进行可重复、可追溯的对标验证；
4. 对运行失败、取消、空数据、不支持对象和结果谱系断裂给出明确中文诊断，不得回退到演示数据或静态图形。

在上述主线未达到对应阶段退出条件前，页面外观、配置页装饰、报告排版、平台扩展、部署编排和文档完善只能作为必要依赖或低优先级并行工作；它们的完成不得冲抵算法或图形缺陷，也不得改变阶段仍为“进行中”的状态。每项新任务必须先说明其对主验收路径和 `CAL`/`ANA`/`GFX` 条目的直接贡献；无法说明直接贡献的任务不得占用 P0 资源。主线任务完成一个阶段后必须立即进入下一项未完成的 Crystal Ball 对标任务，直到所有核心模块和图形门禁完成。

#### 2.2.1 任务准入与资源锁定

以下规则是本项目的强制目标限制，适用于开发、测试、评审和发布排期：

1. **P0 先行**：优先处理点击“启动计算”后发生的抽样、公式重算、统计汇总、分析算法、结果谱系以及预测/假设/敏感性/趋势等图形渲染；这些工作必须持续推进，直到对应的 Crystal Ball 数值黄金结果和图形结构断言通过。
2. **直接贡献证明**：任务进入排期前，必须填写“主验收路径贡献”和至少一个 `CAL`、`ANA` 或 `GFX` 编号，说明将验证或修复的算法、统计字段、图形数据系列、坐标/分箱/百分位语义或失败状态。只涉及页面美化、报告装饰、平台扩展、部署编排或文档整理的任务，默认不得占用 P0 资源。
3. **结果一致性优先于外观复刻**：Crystal Ball 的数值、统计口径和图形解释与当前实现不一致时，先修复计算和图形语义，再处理像素、布局和装饰差异；外观完成不得提升功能状态。
4. **未通过即阻断**：算法、统计或图形对标存在高严重性差异、静态/缓存结果、无谱系数据或错误状态伪装时，相关入口必须禁用或显示中文诊断，阶段状态保持“进行中”，不得以任何外围交付替代。
5. **连续推进**：一个 P0/CAL/ANA/GFX 任务完成后，必须自动进入下一项未完成的核心对标任务；除核心阻塞、必要安全修复或明确的外部阻塞外，不得因外围阶段完成而中断主线。

#### 2.2.2 本次要求的强制落地

以下要求作为本项目后续所有开发、评审和验收的硬约束：

1. **重心锁定 Crystal Ball 完整核心功能**：开发资源首先投入 Crystal Ball 的完整核心功能对标，尤其是用户点击“启动计算”之后的真实抽样、公式重算、统计汇总、分析算法、结果谱系以及图形渲染；不得把现阶段不影响计算闭环的页面美化、报告装饰、平台扩展或部署细节作为主线重点。
2. **启动计算是唯一事实起点**：任何预测、假设、敏感性、趋势、散点、拟合、情景、优化或预测图形，必须沿着“当前模型与配置 → 真实计算引擎 → 本次 `SimulationResult` → Crystal Ball 语义图形/表格/交互读数”链路生成。只有按钮可点击、页面已打开、组件已渲染或返回静态数值，均不构成功能完成。
3. **一致性先于视觉复刻**：对标内容同时覆盖算法定义、随机性、统计口径、分箱边界、密度换算、百分位插值与方向、累积/反向累积、排序、坐标、数据系列、区间带、单位、标签和交互读数。数值或语义不一致时，必须先修复算法和图形数据合同，再处理像素、布局和装饰。
4. **外围工作不得冲抵核心缺陷**：当任一核心 `CAL`、`ANA` 或 `GFX` 条目存在高严重性差异、静态/缓存结果、伪成功、无谱系数据或未解释差异时，相关入口和阶段必须保持“进行中”，外围模块即使已完成也不得改变该状态或触发正式发布门禁。
5. **完成后立即连续推进**：每关闭一个核心对标任务，必须在同一开发主线中进入下一项未完成的 `CAL`、`ANA` 或 `GFX` 任务；只有明确的核心阻塞、必要安全修复或外部环境阻塞可以暂时改变顺序，且必须记录阻塞证据、责任人和恢复条件。
6. **任务证据不可省略**：任务排期、子任务交付和阶段评审必须明确主验收路径贡献、关联编号、参考 Crystal Ball 输入/运行配置、数值黄金结果、结构化图形断言、异常路径和复验命令。缺少这些证据的任务只能标为“未开始/进行中”，不得标为“已验证”。

#### 2.2.3 主线连续执行与交付调度

为避免完成一个阶段后主线停滞，项目执行必须遵守以下调度约束：

1. **主线由交付编排人持续维护**：交付编排人负责根据本文件和开发计划维护唯一的未完成核心任务队列，按 `P0 → P1 → P2 → P3` 及其依赖关系推进，不得以一次阶段性交付作为项目终点。
2. **核心任务完成即进入下一项**：任一 `CAL`、`ANA` 或 `GFX` 条目达到其退出条件后，应立即确认下一项未完成的核心对标任务、输入数据集、验收证据和执行人，并进入实现或验证；不得等待外围页面、报告、部署或文档工作完成后再恢复主线。
3. **可并行任务应明确分派**：当任务边界互不重叠且不会改变同一接口或结果合同，可将算法、图形、测试、兼容性等工作拆分给独立执行人；每个执行人必须提交变更文件、验证命令、精确结果、风险和阻塞，交付编排人负责合同整合和最终验收。
4. **阶段不得无证据中断**：只有核心算法阻塞、必要安全修复或外部环境阻塞可以暂时中断当前主线；中断记录必须包含阻塞证据、影响的 `CAL`/`ANA`/`GFX` 编号、责任人、恢复条件和下一次复验命令。未记录的“暂缓”“后续处理”不构成有效中断理由。
5. **外围完成不改变核心状态**：界面复刻、配置页面、报告、平台接口、部署和手册即使完成，也不能将未通过的算法或图形条目标记为已验证，不能关闭阶段，也不能停止下一项核心任务的调度。
6. **发布前保持连续追踪**：直到所有核心模块的算法黄金结果、统计口径、图形结构断言、异常路径和浏览器流程证据完成，项目状态只能为“进行中”或带明确风险的受限交付；正式发布门禁不得因阶段性演示可运行而提前通过。

#### 2.2.4 范围偏离判定与启动计算门禁

为防止开发重心再次转移，所有新需求、缺陷和阶段任务必须先通过以下判定：

1. **先问启动后的行为**：任务必须说明它如何改变“点击启动计算”之后的真实抽样、公式重算、统计汇总、分析算法、运行状态、结果谱系或 Crystal Ball 语义图形；只能改善页面外观、布局、装饰、报告样式、部署包装或其他外围体验的事项，不得列为当前主线任务。
2. **先有结果合同再做渲染**：图形、表格和交互读数的实现必须先明确输入字段、统计口径、坐标/分箱/百分位方向、单位、空/错状态和 `runId` 谱系，再进行组件或样式开发；没有真实结果合同的 UI 只能标记为占位，不能标记为完成。
3. **Crystal Ball 一致性是功能完成条件**：启动计算后产生的算法数值和图形数据必须与对应 Crystal Ball 参考运行在批准容差和结构断言内一致。按钮可点击、页面可打开、组件可渲染、截图相似或报告可下载，都不能替代该一致性证据。
4. **外围交付不得冲抵核心欠账**：任何核心 `CAL`、`ANA` 或 `GFX` 条目仍有高严重性差异、静态/缓存结果、伪时间轴、未绑定运行谱系或未解释错误时，阶段状态必须保持“进行中”；页面、平台、部署和文档的完成不得改变该状态。
5. **完成后不得停线**：一个核心条目通过验收后，交付编排人必须在同一主线中登记并启动下一项未完成的核心条目，直至算法、统计和图形门禁全部关闭。若确需暂停，必须记录阻塞证据、影响编号、恢复条件和下一条复验命令。

#### 2.2.5 非核心事项排除规则

以下工作即使可以改善产品观感或外围交付，也不得改变当前主线优先级：

1. 只改变页面布局、颜色、图标、文案、报告排版或配置页装饰，且不改变启动计算后的算法、统计、运行状态、结果谱系或图形数据语义；
2. 只增加平台包装、部署编排、运维材料或文档内容，且不属于核心计算运行的必要依赖；
3. 只提供静态截图、预置数据、缓存结果、按钮联调或接口占位，未形成由本次真实 `SimulationResult` 驱动的结果闭环。

上述事项必须降为 P2/P3 或明确标记为占位，不能作为阶段完成依据；只有在对应的 Crystal Ball 算法、统计和图形对标任务不受影响时，才允许作为并行收尾工作。

## 3. 不可妥协的限制

### 3.1 计算和结果真实性

- 所有数值必须来自当前模型的真实计算，并记录模型版本、模型哈希、引擎版本、抽样方法、随机种子、试验数和错误数。
- 禁止静态演示数据、伪造成功、上一次运行缓存、预置图表或用缓存值掩盖不支持的公式/对象。
- 未完成真实计算或计算失败时，结果区只能显示明确的空状态、诊断和可恢复操作，不能显示看似有效的数值或图形。
- 固定模型、配置和种子必须产生可重复的试验序列、统计量、分箱、百分位、排序和图形数据。
- 开放模型仿真快照必须绑定完整的 `RuntimeModel.sourceIdentity`/source hash：至少覆盖工作表列表与活动工作表、所有工作表单元格值、公式文本及公式元数据、定义名称和对象结构。公式变化、非对象源单元格变化、跨表源单元格变化、定义名称变化或对象结构变化都必须使旧快照失效并显示诊断，不得恢复陈旧结果。
- 生产界面启动仿真默认走同源 `/api/v1` 服务端任务，使用不可变项目/模型版本以及创建、查询、SSE、取消、重试和结果接口；浏览器内计算只能通过用户显式 `offline` 选择启用。网络、认证、任务执行或结果谱系失败必须显示诊断，严禁静默回退 offline。
- 服务端结果必须通过 OpenModel 来源身份、模型哈希、运行配置、`runId`、引擎/结果版本和完成状态审计后才可展示、保存或导出；审计失败不得使用缓存或客户端重算结果替代。

### 3.2 Crystal Ball 对标

- Crystal Ball 是行为、统计口径和图形语义的参考对象；每个核心模块都必须有独立黄金结果、参考定义、批准的数值容差和图形结构/快照断言。
- 预测/假设图必须正确表达频数、频率/概率、累积、反向累积、统计量、百分位、拟合优度、能力指标、试验数、显示范围、分箱密度和确定性区间等语义。
- 敏感性图必须区分 Rank Correlation 与 Contribution To Variance，并保持方向、排序和坐标范围语义；趋势图必须表达确定性区间带，不能用逐次值折线冒充。
- 图形只能消费当前 `SimulationResult` 或等价的真实运行结果对象；不得自行生成与运行状态脱节的图形数据。
- 发现高严重性算法偏差、统计口径偏差或图形语义偏差时，相关模块状态必须回退为“进行中”，运行入口可以隐藏或禁用，阶段不得通过。

#### 3.2.1 当前 Oracle 证据阻断与敏感性导出门禁

- Shampoo fixed-Holt 的公开参数与 exact 目标值必须追溯至 `artifacts/ana-005-shampoo-oracle-ui-auto-evidence.json`；不得从自动估计结果反推或替换。

- 2026-08-27 已取得 Shampoo Sales Oracle Predictor UI 自动选法、两次原生报告和 `546×326` 图形黄金：自动 BEST 为二次指数平滑，产品自动模式选择 Holt 双指数，RMSE 绝对差为 0，12 期点预测和区间最大绝对差均小于 `0.001`。两份 Oracle 报告除创建时间外 binary64 值逐值一致，内嵌 PNG 逐字节一致；产品同尺寸栅格仍为 `different-not-pixel-identical`，不得解除产品逐像素门禁。Bakery Operations 三序列的 UI BEST、`A1:J299` 原生报告和三张 `546×326` 图形也已取得，自主自动模式已对齐 Oracle 的 `ARIMA(2,1,1)` 与两种 52 周 SARIMA 方法选择，但参数、RMSE、12 期点值/区间和产品栅格仍不同，须先关闭数值几何差异再做产品/Oracle 像素比较。产品运行时仍禁止加载 Oracle DLL 或调用 Oracle 服务。
- Shampoo Holt 的补偿求和结果必须作为当前自主工程容差基线：RMSE `8738.807257320806`、与 Oracle 绝对差 0，12 期 value/lower/upper 最大绝对差约 `0.0003647/0.0004365/0.0002928`。这只表示 `0.001` 工程容差内对齐，不构成 Oracle parity；自动 ARIMA/SARIMA 参数估计仍受隐藏 objective/trajectory/stopping 合同阻塞。
- 显式 fixed-Holt 是独立已交付合同：`TimeSeriesDefinition.holtParameters` 只能用于 `method='holt'`；固定参数结果记录 `holtModel=fixed/fixed-parameters`，自主估计记录 `estimated/least-squares`。Shampoo 公开 `alpha=0.4369104502259221`、`beta=0.015059409770449159` 在 `artifacts/shampoo-sales-oracle-fixed-holt-replay.cbw.json` 中使 RMSE 与 12 期 forecast/lower/upper 对绑定输入/配置达到 `Object.is` binary64 exact；期间标签使用可见 `Model!B4:B42` 周度 Excel serials 与 `periodLabelRange`。该 exact 不得扩张到自动 optimizer、其他输入、raster/pixel、完整 Predictor 或 RNG/相关性；生产不依赖 Oracle。

- `artifacts/cell-phone-oracle-chart-golden.json` 已将 Cell Phone Oracle Chart evidence 标记为 available：7 个稳定内容裁剪 A/B 均逐字节相同。`artifacts/cell-phone-oracle-sequence-renderer-conformance.json` 以同一 Oracle Forecast 序列锁定自动图表 `[minimum, maximum)`、`980/19/1` 尾部、50 箱频数和四视图完整 1000 次分母；边界只允许声明在 `ExtractDataND` 十进制精度 `1e-12` 内一致，不能声明 binary64 逐位一致。D11/D12/D15 各 1000 条公开 Trial Values 与同序列公式 exact 重放已关闭 Cell Phone 输入序列缺口；剩余为自主 RNG stream、Statistics 微小 binary64 差异和 browser RGBA parity。结合其余四例最新证据，五例 chart-source 汇总为 `blockedCount=0`。
- Sales Projection Oracle Chart evidence 也已 available：baseline/repeat 的 1000 trial sequence、Statistics、full/displayed Chart Bins 精确重复；`82×37`、12 Forecast、目标 `F15`，频数 `1000/996`。七视图 `708×483`；chart raw A/B 仅 `y=85` 两像素差异，`top=98`、`708×385` clean crop 稳定，两表 full-window 逐字节相同。同序列 renderer 按 `2.8σ`、50 bins、四视图锁定 counts/rendered values。公共 Trial Values 与公式重放现已 ready，external-sequence 产品回放已有 `runId=run-821a4fc4d9f9d45c-0002` 与 `modelHash=fnv1a64:0e3a9f53a1c4f5d8`；但这不是自主 RNG 运行，`browser RGBA=false`、`autonomousRngAlgorithm` 和 `correlationContract` 未解决，自主 RNG/相关性、完整统计和 browser RGBA parity 仍阻塞，生产不得依赖 Oracle。
- ROI Oracle Chart 与 external-forecast-sequence 证据已绑定：通用 OpenModel 图形合同支持 `xAxisTicks`/`frequencyAxisTicks`，ROI 固定 x `0.32..0.68/.04`、频数 `0..52/4`。频率柱形/面积/轮廓、累计和反向累计五种分布图均支持可关闭均值线和绘图区内有界标签；统计量/百分位数表格隐藏。最终 browser A/B 工件 SHA `3DCB6C5C41668C1831E150BC398A18234757E30A49E4DE81021AD5862EA66998`，五图自身重复稳定；相对 Oracle ratios 为 `.7292978208232446/.7962909971384547/.7837662337662338/.803393499156211/.8015151515151515`，状态仍为 `strict-pixel-parity-different`。D15 外部预测序列 exact 不等于自主 IRR：当前仅 `147/1000` bit-exact，153 候选最佳 `246/1000`，未允许或执行生产公式修改。自主 IRR、RNG/相关性和像素 parity 仍阻塞，生产不得依赖 Oracle。
- Inventory 与 Critical Path Oracle Chart evidence 已 available，五例 chart-source `blockedCount=0`。两例的公共 Trial Values、可见公式 exact replay、external-sequence OpenModel 和真实浏览器五图 A/B 均已完成；各自 browser A/B 重复 exact，但相对 Oracle 仍为 `strict-pixel-parity-different`。external-sequence 不是自主 RNG run，相关性、RNG/抽样顺序和多期间 Trend 仍 blocked；生产与已提交 replay 不依赖 Oracle，仅重新取证需要 Oracle。
- ANA-005 Shampoo Sales 的早期公开 API 门禁仍保留 `captured-partial-not-oracle-ui-parity` 历史状态，但权威增量 `artifacts/ana-005-shampoo-oracle-ui-auto-comparison.json` 已取得并双次复验 Oracle UI 自动 BEST、原生 Create Report 和 `546×326` 趋势图；A/B 报告除创建时间外数值一致，内嵌图逐字节一致。产品 Holt 与 Oracle 二次指数平滑在 RMSE 和 12 期 value/lower/upper 上达到 `0.001` 工程容差，不是逐值 exact；raster comparison 仍为 `different-not-pixel-identical`。因此只关闭 Shampoo 的 Oracle UI/BEST/报告/趋势证据来源缺口，不解除像素、全 parity、自主 RNG 或相关性门禁，生产不依赖 Oracle。
- 2026-08-26 产品通用非季节 ARIMA 已修复第二期 fitted 直接回填观测值的前视数据泄漏，改用条件基线 `y0 + intercept`，运行时不依赖 Oracle。固定 Shampoo Sales Custom `ARIMA(1,1,2)` 参照下仍存在参数优化/初始状态/区间口径差异；后续 UI 自动 BEST/报告/趋势证据虽已取得，但不改变 Custom ARIMA 自动估计差异，也不解除 P0-1、ANA-005 的全 parity 与像素门禁。
- 2026-08-27 Bakery 的公开 Predictor.Net 固定模型与候选 BIC 黄金已完成双次复验：10 个候选均逐次确定，三条 Oracle BIC 最优规格与 UI BEST 一致。产品已修复 ARIMA(0,1,1) 的当前期残差前视泄漏，并实施 Automatic ARIMA 两级选择（BIC 家族代表，再与非 ARIMA 方法按样本内 RMSE 比较）；方法选择三条均对齐。参数、CSS/零初始残差诊断、AIC/AICc/BIC 已进入 UI、报告和提取。产品 RMSE 仍为 `176.787882945524/398.87419328722/2.07939711373959`，与 Oracle `175.13719384051635/356.02216052837963/1.7762867477127189` 不同，因此只允许标记 `matched-method-selection-numeric-results-different`，不得进入像素放行或在产品运行时加载 Oracle DLL。
- 2026-08-27 通用 ARIMA/SARIMA 已采用 `unconditional-least-squares` 与 `one-pass-full-length-backcast`，且 `backcastCount=差分后观测数`。`artifacts/ana-005-bakery-unconditional-backcast-alignment.json` 证明在 Oracle 公开系数下 Bakery 三序列的全部残差、RMSE 和 unconditional sum of squares 均在 binary64 容差内对齐；该证据只关闭残差初始化和目标函数重放口径。产品参数优化中 French/Italian 已接近约 `1e-6`，Pizza 仍处于不同优化 basin；参数估计器、预测区间和栅格 parity 均未证明。产品运行时必须继续不依赖 Oracle DLL/服务，P0-1、ANA-005 和 GFX-004 不得据此解除阻塞。
- Pizza 参数优化隔离证据进一步限定 P0-1 阻塞：Oracle 公开参数在最终 USS `614.746102` 上非一阶驻点，坐标步长 `0.10` 无改进但 `0.05` 已有改进；AS191 修正目标和条件 CSS 均不能解释终点。公开 SharedMath `NLOptimizer` 从零/AR/Oracle 参数起点均走向自主约 `611.382835` 的更低 USS，不能重现 Oracle 参数终点。剩余差异必须归为 Oracle Predictor 未公开的目标、优化轨迹或停止合同，而非一般优化能力缺失；更低 USS 不构成 Oracle parity。SharedMath 只允许用于隔离取证，产品运行时不得依赖 Oracle DLL/服务，参数、预测区间和像素门禁继续阻塞。
- 固定公开参数重放是已交付的自主能力：显式 ARIMA/SARIMA 参数必须持久化 `parameterSource=fixed`，自动估计必须保持 `parameterSource=estimated`。`artifacts/ana-005-bakery-fixed-parameter-replay.json` 在 Bakery 三序列公开参数、无条件最小二乘、一次全长 backcast 和 Oracle 五位 z 值 `1.95996` 下证明 RMSE、全部残差及 12 期 point/lower/upper 均在 `1e-9` 内对齐。该证据不得用于解除自动参数估计器或栅格 parity 阻塞；公开优化器证据中的目标/轨迹/停止合同缺口继续有效。产品运行时禁止依赖 Oracle DLL/服务或读取私有 payload，P0-1、ANA-005、GFX-004 状态保持不变。
- Predictor 趋势页的用户可见模式固定为默认 `report-2d`（“二维报告图”）和可选 `native-3d`（“立体原生图”），入口名称为“图形呈现”，不得使用通用 render-profile 用户术语。两种模式必须共享同一自主结果、数值序列与运行谱系，并固定为 `546×326`；模式切换不得触发重算。`native-3d` 的季节背景带必须由公开 `seasonLength` 通用推导，非季节结果不得显示。`artifacts/ana-005-bakery-fixed-native-raster-comparison.json` 证明 fixed public parameters 数值重放误差 `<=1e-9`，三张产品 PNG 各自重复渲染哈希一致；最新 French/Italian/Pizza 的 `exactPixelRatio` 为 `0.7730510798/0.7305445066/0.7484044585`，MAE 为 `10.6421/12.4544/10.8336`，状态仍为 `different-not-pixel-identical`。只能放行产品离线渲染确定性，像素 parity 继续阻塞。自动 ARIMA/SARIMA 参数估计器的隐藏 objective/trajectory/stopping 合同仍未公开，产品不得依赖 Oracle DLL、服务或私有 payload，P0-1、ANA-005、GFX-004 状态不得升级。
- Sales Projection 的参考运行固定为 `Model!F15`、文件 SHA-256 `D8FDE790846EB3B651BD8C19BEC20CA8E826F5B7C4D3F4F9A9F768472765734E`、Crystal Ball `11.1.4323.0`、1000 次、seed `999`、Monte Carlo、`useSameRandomNumbers=true`、百分位方向 `below`。`artifacts/sales-projection-public-trial-input-evidence.json` 已通过安全 A/B `ExtractDataND Trial Values` 取得 `Model!D4:D15` 与 `F15` 各 1000 条，联合 SHA-256 前缀 `BF20469...`；按可见 `C4=12200000` 和 12 季度递推公式重放 1000/1000 `Object.is` exact、`maxAbs=0`，F15 SHA-256 前缀 `93E0AF...`。源文件 SHA 前后不变，只读、禁宏、禁外链、无保存、无 VBA、无私有 payload；历史 `GetAssumData` 不可用不得再解释为 Trial Values 缺失。
- Sales Projection 公共相关性探针已安全完成：`artifacts/crystal-ball-public-correlation-sales-projection.json` 与 `artifacts/sales-projection-input-contract-investigation.json` 记录 `GetCorrelationByRef`/`GetCorrelation` 的 78 个重复假设对和 144 个矩阵调用均返回原始状态 `2`，`EnumCorrelation` 返回 `0` 且输出为 `null`。这些返回值没有足够公开语义，禁止推断相关系数、相关结构或变量独立；私有 `CBCR_*` 继续只计数、不得解析。公共输入、公式重放和 external-sequence 产品谱系已关闭，但 `correlationContract` 与 `autonomousRngAlgorithm` 仍未解决，且无自主 RNG 产品运行；Q-002 保持 blocked，必须为 `oracleParityClaimed=false`、`productionOracleDependency=false`。
- Q-003 ROI 的公开边际 `275/275` 比较继续有效，相关性返回码仍无公开系数语义，RNG/抽样顺序未知。已交付的 D15 external-forecast-sequence 与 browser A/B 只关闭外部预测序列、轴合同和产品自身重复性缺口，不是自主 RNG run。`artifacts/roi-irr-numeric-parity-analysis.json` 状态为 `no-candidate-bit-exact`：当前 `147/1000`，153 个候选最佳 `246/1000`，`productionChangeAllowed=false`。完整工作簿 Excel 探针保留 3 sheets/156 names，但 `CalculateFull()` 在约 306 秒内未完成，`completed=0/comparison=null`；旧单表结果无效，不能据此归因上游公式或 IRR。不得把探针候选写入生产或标记 Oracle parity。Q-003 保持 blocked，但旧的“无外部序列/无 browser 证据”表述不再成立。
- Inventory 的公共输入门禁已关闭：52 个假设 `G11:G62` + `P6`，输入证据 SHA `F70EA9086BDAFD1F6074631323218C29CC0C748D569425B5C283375F5A5A7A7A`、A/B 联合 SHA `61A58AEF2320C4BDCD60287016D4F5CD9E60E931376AA56423B0445CF114377D`，可见 `P11:P62→P6` 公式重放 1000/1000 `Object.is` exact。公开对象合同要求 52 个假设全部为 `Poisson(λ=100)`、CBCOMDevKit enum `2`；`H/J/L` 仅为可见计算列，禁止将其排序推断为三角分布。external replay SHA `E4B2DE90C06D752D56E873DD92685B8C74DC16470B553731AA34BAFE1108864D`，run/model `run-b83bc1ddd4da6cd5-0002`/`fnv1a64:f167d2d41d2ba0de`。自主比较 SHA `1D56AB2B5AE464C656228F32F1A5128A8F7E56C14501515E63CECDB722A6C816`，run/repeat `run-b83bc0ddd4da6b22-0003`/`run-b83bbbddd4da62a3-0004`，1000/1000、0 errors、自身逐值重复；对 Oracle P6 `0/1000` exact、maxAbs `21378.799999999992`，状态保持 `有差异（RNG/CORR）`。Critical Path 的公共输入/公式 replay 与自主基线同样已关闭；两例相关性、Oracle RNG 与抽样顺序仍未知。
- Inventory 的严格布局 profile 为 `654×362`；browser 证据 SHA `4EAAA62B05791BD985A10E90B1A97E30918A7D429A579F42FA7FD47064A4D3B2`，五图 A/B 重复 exact，相对 Oracle 的 column/area/outline/cumulative/reverse ratios 为 `.778963285856692/.835288999273489/.828294220014530/.793392130028554/.792036257962052`，状态 `strict-pixel-parity-different`。频率、累计与反向累计图的均值标记都必须为线+绘图区内有界白底蓝边框+文本；统计量/百分位数表格隐藏。该结果不得扩张为自主 RNG、pixel/full parity 或多期间 Trend parity，生产 replay 无 Oracle 依赖。
- Loan Process 源 SHA `6505C0B26C66515BDD97123CA9A5D3AFBB018A246660FD9336034A7CD1955F19` 的公开对象合同固定为 5 assumptions `Model!C14/C16/C18/C20/C24` + Forecast `Model!C26`；`Model!C22=16` 是确定性常量，不是 public assumption object。C18 为 `piecewise-uniform-mixture`：80% `Uniform[16,32]` + 20% `Uniform[32,48]`。A/B Trial Values、可见公式与 external-sequence 均 1000/1000 exact；最终 replay SHA `89DCF944C86C3C71FD2C9E986ED3973C644A1E1B4AAA15AE4225DB0B60A26B92`。`contentLayout` 固定 `841×406` header/title/axes、`hours`、legend，频数柱采用 3D 并恢复均值方块；外置 certainty `-∞/96` 为 `0.714063900449553→71.41%`。最终 browser raster SHA `9219A964CBDA059CB7D30E3A86EDF9AA3C5F11DEF7D7CDC54CAE7876C758473A` 五图 A/B 可重复，ratios `.7336972757039181/.7740023312617514/.7990868248566391/.7985947997633593/.7863644617304054`，状态 `strict-pixel-parity-different`。3D column 相对平面 strict-pixel 存在 tradeoff；布局、刻度、标题、3D 几何与样式仍有差异。`includeMaximum=[false,true]` 与 `chartCompatibility=partial` 未关闭；退出条件仍是公开上边界样本或官方规则，并关闭渲染差异。自主 RNG、相关性与 full parity 继续阻塞；生产无 Oracle 依赖，禁止私有 payload、VBA 与写回。
- ANA-002 产品自主合同已闭合：默认使用 Contribution To Variance（CTV），按 Spearman `rankCorrelation²` 对全部有效项归一化至 100%，CTV 显示百分比而条形方向沿用等级相关符号；Rank/CTV 均为有方向的零轴条形。界面必须标注“近似方差贡献”并建议至少 10,000 次试验，低于建议值只提示。目标 Forecast 与全部参与假设必须具有有效、完整且逐位置一致的 `trialIndexes`；任一映射缺失/无效/不一致时 UI 和提取均 fail-closed，不按压缩数组位置伪造数值。提取必须同时提供 Rank Correlation/CTV、定义/方向/排序/归一化、有效配对数、诊断和当前运行谱系；Pearson-only、单指标或脱离真实 `runId` 的结果均不满足门禁。该闭合只证明产品自主合同，Oracle 逐试验输入、RNG/相关性口径、导出和图形黄金仍缺失，P0-5 保持阻塞。
- P0-5 正式 server 模式只消费 succeeded 持久化任务并复验 OpenModel/task/run 与共享 `trialIndexes`，自主计算 Spearman/CTV、复用原 task/run且无静默回退。App 已集成；12 files/149 tests、UI 1 file/15 tests、全量 283 files/1676 tests及 ESLint/tsc/build 通过。产品 server-first 闭环完成，但 Oracle 输入/RNG/相关性/方法/导出/图形黄金仍 blocked。
- 阶段接受前必须完成 Oracle Chart Bins/SVG、两个 Example 的逐试验输入/抽样合同、真实运行 `runId` 绑定、至少两次固定配置复验及字段/图形/错误状态差异关闭。禁止用演示、静态截图、预置 JSON、缓存结果、产品派生图形或“看起来一致”替代真实 Oracle 证据。

#### 3.2.2 Sales Projection GFX-001~GFX-003 主线证据门禁

- `artifacts/sales-projection-output-sequence-gfx-evidence.json` 的 `2.6σ`、18 分箱、993/1000 显示分母是历史 product-derived 语义证据，不再代表当前 Oracle Chart 配置；其 `productModelReplay=false`、`productRunId=null` 只描述该旧工件。新的 external-sequence replay 已绑定独立 `runId`/`modelHash`、`2.8σ`、50 bins、708×385 profile 与确定性 SVG；这仍不解除自主 RNG/相关性、完整统计或 browser RGBA 门禁。
- 当前队列必须按 GFX-001 分箱边界/频数/概率/密度、GFX-002 正反向方向/端点/互补关系、GFX-003 Statistics/Percentiles 字段/精度/错误状态逐项登记；每项实际结果必须绑定同一产品真实运行的 `runId`、`modelHash`、`runConfiguration`（seed/试验数/方法/同随机数/百分位方向）、engine/result version、createdAt、完成/错误计数和全局 `trialIndexes`。仅有公开输出序列、产品派生 SVG 或 `productRunId=null` 的证据不得进入 Oracle 通过状态。
- 本轮 GFX-001/002/003 产品前端/结构语义审计 51 项只证明产品自主 UI。Sales Projection Oracle Chart、公开 Trial Values、同序列公式 exact 重放及带 `runId`/`modelHash` 的 external-sequence 产品回放已 available，但自主 RNG 产品 run、自主相关性、完整统计和 browser RGBA comparison 仍缺失，GFX-001/002/003 总状态继续 blocked；不得把 external-sequence replay 冒充自主 RNG run。
- GJB 5000B 缺陷密度模型是当前已取得 Oracle 原生数值/图形证据的独立基准：许可证恢复后的 A/B 运行已绑定 3×1000 逐试验值、五个固定百分位、Statistics、完整/2.8σ 显示范围 50 箱和七类原生窗口。外部 Oracle 序列回放已使三个 Forecast 逐试验值、P10/P25/P50/P75/P90、完整范围顺序分箱边界和计数达到 binary64 位级一致；产品原生 PCG 对 Oracle RNG、Statistics 剩余 ULP 以及跨渲染器严格 RGBA 仍未通过。该局部证据不能解除其他 Examples 的阻塞，也不能扩展为完整 Oracle parity。
- Cell Phone 外部序列合同绑定公开 Trial Values `Model!D11`、`D12`、`D15` 各 1000 条；相同 D11/D12 外部序列下 D15 公式重放 1000/1000 exact，自主 RNG stream 仍与 Oracle 不同。external-sequence replay v1.1 新增两枚严格布局 profile：Cell Phone=`700×385`、GJB=`674×364`；v1.0 仍可解析但没有布局 profile，profile/crop 错配必须 fail closed，普通自主仿真禁止夹带。Cell Phone 同序列 forecast values 和 50 箱频率/概率/累计/反向累计点位 exact；Statistics 仍有 1–15 ULP 差异，p50 为 2 ULP。`700×385` 真实浏览器五图已留存 A/B exact 证据，artifact SHA `3A4AA40A901C9A241994066260E1C60AC70C88FCFD85771B5B1217BB8CF6CE11`；相对 Oracle 的 column/area/outline/cumulative/reverse ratios 为 `.7826530612244897/.8308460111317254/.8298923933209648/.8030686456400742/.7999257884972171`，状态仍为 `strict-pixel-parity-different`。运行时必须保持 `productionOracleDependency=false`，只有再生黄金证据需要 Oracle。主要追踪材料新增 `scripts/build-cell-phone-product-browser-raster-evidence.ts`、对应 artifact 与 `tests/cell-phone-product-browser-raster-evidence.test.ts`。
- v1.1 布局合同的退出条件为：两枚 profile 与 crop 尺寸逐项匹配，v1.0 无 profile 兼容解析不合成默认布局，错配稳定 fail closed；Cell Phone DOM/序列化合同、确定性页脚及真实浏览器 A/B 均留存证据。产品自身重复性已关闭，但跨渲染器 RGBA 未逐像素一致、Statistics 仍有 ULP 差异时，状态最多为 `有差异/blocked`，不得声称 Oracle 全面或逐像素一致。
- 恢复条件是：在已取得 D4:D15+F15 公共 Trial Values 与公式 exact 重放的基础上，取得受支持的相关性配置或官方 RNG/分布抽样合同；保持只读、禁宏、禁外链更新、不读取/解释 `CB_DATA_`。随后建立同文件哈希/Forecast/seed/试验数/抽样方法/百分位方向的自主产品真实运行，记录上述完整谱系字段，并完成字段、图形、错误状态和 browser RGBA 对比；固定配置至少复验两次、差异关闭后才可离开 Q-002。

### 3.3 自主实现和兼容边界

- 计算服务完全自主实现，不依赖 Oracle 运行时、商业计算服务、商业许可证校验、CDN、公网字体或在线 SaaS。
- `.cbw.json` 是主模型格式；标准 `.xlsx/.xlsm` 提供导入导出。
- Oracle `CB_DATA_`、`CB_*` 和其他私有数据块只做隔离、只读、版本化、可审计的兼容识别，以降低迁移和人工校验成本。
- 不执行 VBA、DDE、外部链接或宏，不写回 Oracle 私有格式，不复制 Oracle 程序代码、二进制、受限文档或专有算法。
- 私有对象无法可靠映射到开放模型时，必须生成逐对象诊断和人工确认清单，不得自动转换为可执行语义。
- Oracle 只允许用于隔离、只读证据与黄金再生，服务端默认模式和显式 offline 均须保持 `productionOracleDependency=false`。

### 3.4 产品语言和交互

- 面向用户的界面、配置页、状态、错误、日志摘要和用户手册全部使用中文；仅在兼容字段或技术标识中保留必要原名。
- 任何可点击入口都必须对应真实实现、前置条件和错误处理；未达到门禁的功能不得以“完成”或“成功”呈现。

### 3.5 执行与授权边界

- 主 agent 是唯一的交付编排人，负责维护连续的核心任务队列、更新计划、拆分任务、分派子 agent、审查交付、整合合同、执行全量验证和作出最终验收决定；完成一个阶段后必须自动登记并推进下一项未完成的核心对标任务。
- 子 agent 只能在明确的职责、文件写入范围、验收合同和非目标范围内工作；子任务交付必须包含变更文件、验证命令、精确结果、风险和阻塞，不能自行扩大范围、替代最终验收或回退其他人的改动。
- 未经用户明确人工确认，不得切换或调度使用 `gpt-5.6-sol`；模型选择不得以资源调度、阶段切换或自动续跑为理由绕过确认。
- 未经用户明确授权，不得提交或推送代码；验证、文档更新和本地运行不得隐含提交、推送或发布动作。
- 每批开发完成后必须运行与变更范围匹配的测试、lint、类型检查、构建和必要的浏览器验收；结果必须记录在交付证据中，不能用意图或静态检查替代运行证据。
- 本地受控环境可显式配置 trusted headers；生产身份必须经 JWT/BFF 与完整令牌/越权门禁，未完成前不得声称生产登录流可用。PostgreSQL 跨任务、队列、结果和审计的生产事务也必须实测，接口或 SQL 合同不得写成事务闭环已完成。

## 4. 开发优先级限制

任务按以下顺序排期：

| 优先级 | 工作内容 | 调度限制 |
|---|---|---|
| P0 | 仿真内核、分布/抽样、公式重算、统计口径和运行生命周期 | 最高优先级；必须持续推进，直到固定种子和理论基准通过 |
| P0 | 预测/假设/敏感性/趋势/散点等结果图形语义和渲染 | 与 P0 算法同步；每个视图均需真实结果和对标证据 |
| P1 | 分布拟合、情景、龙卷风、决策表、优化、时间序列预测 | 依赖 P0 合同；按 Crystal Ball 结果和交互逐模块验收 |
| P1 | `.cbw.json`、公式兼容、标准 Excel 和 Oracle 只读迁移 | 直接影响计算结果的部分可并行，其余不得挤占 P0 |
| P2 | API、任务、权限、持久化、报告和可观测性 | 只在不延误 P0/P1 或作为核心运行依赖时推进 |
| P3 | 国产化部署、性能调优、运维材料和视觉/文档收尾 | 核心对标未通过时只能做必要基础，不得以此作为完成标志 |

当 P0 存在未关闭的高严重性问题时，禁止把主要开发资源转移到 P2/P3；安全、数据保护、构建稳定性和阻塞核心运行的基础设施除外。

## 5. 阶段退出条件

1. **阶段 0**：范围、Crystal Ball 参考定义、兼容边界、黄金数据集、数值/几何容差和许可证限制完成评审。
2. **阶段 1**：移除演示资产；所有运行状态、结果状态和图形数据有真实领域来源；无效入口被禁用或删除。
3. **阶段 2**：固定种子、概率分布、抽样、统计、直方图、百分位和生命周期通过理论基准及独立黄金测试；任何核心偏差都阻断退出。
4. **阶段 3**：完成“导入—建模—运行—保存—重新打开”闭环；公式和工作簿兼容问题必须有逐项诊断，不得静默降级。
5. **阶段 4**：每个分析模块具备真实算法、Crystal Ball 参考口径、图形快照/结构化断言、异常和空数据测试；未通过的模块不能宣称完整功能。
6. **阶段 5**：平台服务与核心计算合同一致，多用户、多任务、取消、重试、审计和故障恢复通过测试。
7. **阶段 6**：在目标国产化架构和离线环境完成安装、升级、运行、备份和恢复；不改变核心算法结果。
8. **阶段 7**：核心算法/图形无高严重性缺陷，兼容、性能、安全、端到端、迁移和手册门禁全部通过，才允许正式发布。

## 6. 每个核心功能的交付证据

核心功能只有同时具备以下证据，才能从“进行中”提升为“已验证”：

- 算法定义、输入边界、随机性和统计口径说明；
- 独立生成的数值黄金结果及批准容差；
- 当前真实运行结果对应的图形结构断言或视觉快照；
- 空数据、异常参数、不支持输入、取消和失败路径测试；
- 浏览器流程验证：启动计算、等待终态、切换图形视图并核对关键数值；
- 结果、模型和运行配置的可追溯标识。

组件渲染成功、按钮可点击、文件可下载或报告可生成，均不能单独作为核心功能完成证据。

### 6.1 Crystal Ball 核心图形语义证据

下列图形语义是独立的追踪条目，必须与同一次真实运行的数值黄金结果绑定。图形快照只能证明外观，结构化断言必须证明坐标、数据系列和统计口径；两者缺一不可。

| 证据编号 | 语义 | 必须核对的字段 | 当前状态 | 退出条件 |
|---|---|---|---|---|
| GFX-001 | 频数/概率分箱 | 分箱下/上边界、边界包含规则、频数、频率/概率、密度、分箱宽度、空箱、溢出箱、X/Y 轴标签和单位 | 进行中（五例 chart-source available；产品 parity 待复验） | 五例 Oracle Chart evidence 均已 available；Cell Phone 输入序列与同序列公式重放已闭合。各基准仍须分别关闭产品真实运行、RNG/相关性、统计精度与 browser RGBA，chart-source available 不得扩张为 parity |
| GFX-002 | 累积/反向累积 | `P(X≤x)` 与 `P(X≥x)` 方向、端点、百分位解释、曲线单调性、游标读数和坐标范围 | 进行中（Oracle 输入/Chart Bins/SVG 阻塞） | 正向/反向视图互为定义一致的变换；端点、百分位线和空数据/错误状态对标通过；不得以公开输出序列或产品 SVG 解除 Oracle 输入门禁 |
| GFX-003 | Statistics/Percentiles 表 | 均值、中位数、标准差、最小/最大、试验数、百分位名称/方向、数值精度、缺失/错误标记和排序 | 进行中（Oracle 输入/Chart Bins/SVG 阻塞） | 表值来自当前 `SimulationResult`，与参考表字段、方向、四舍五入和错误状态逐项一致；Oracle 输入、字段黄金和固定配置双次复验缺失时保持阻塞 |
| GFX-004 | 趋势中位数区间带 | 每个期间的中位数、下/上确定性界限、带宽、期间顺序、单位、缺失期间和图例 | 产品自洽闭环完成（Oracle 黄金阻塞） | 使用带状区间表达中位数不确定性；不得用逐次值折线冒充；与 Predictor/Crystal Ball 参考图形结构断言和快照均通过 |
| GFX-005 | 运行结果谱系 | `runId`、模型哈希、配置、种子、试验数、生成时间、图形数据版本，以及每个结果序列的 0-based 全局 `trialIndexes` 映射状态 | 本批产品自洽闭环已完成（Oracle 逐试验黄金阻塞） | 图形、表格、报告和提取只消费当前真实运行结果；所选序列必须核验映射与 `values` 等长、严格递增、0-based 且不越界；运行失败、重置、无结果、映射缺失/无效/不一致时不显示有效数值或伪造全局对齐；产品自主映射合同不等于 Oracle 黄金 |

#### P0-4 普通仿真趋势产品合同与 Oracle 边界（2026-08-24）

1. 普通 Simulation Trend 只允许消费显式 `SimulationSeries.trend` 和/或 `SimulationResult.timeSeries`。每点必须有真实 period label/order 及有限有序的 `lower/median/upper`；没有显式期间元数据时 fail-closed。普通试验索引、Forecast 排列，以及多个 Forecast 各自的聚合 P10/median/P90 永远不能被解释为期间。
2. 单 Forecast 携带真实期间序列即可渲染；多序列只有在 period labels/order 完全相同且单位兼容时才能组合。双来源并存时，期间、数值、单位和运行谱系元数据必须一致，否则 fail-closed。SVG/界面继续标记 `data-result-origin=simulation`、`data-chart-contract=simulation-trend`、`data-evidence-provenance=product-derived`。Predictor Trend 是独立合同，不得混用。
3. 当前显式期间实现是产品语义安全修复，最终回归计数待确认；不得再把现有测试描述为证明旧的多 Forecast 聚合时间趋势。Inventory System 和 Critical Path 只有一个 Forecast且没有显式 period trend evidence；单 Forecast 本身并非阻塞，缺少期间数据才是阻塞。两例 Oracle Trend SVG/黄金和产品像素 parity 继续 `blocked`，产品图形不得替代 Oracle 黄金或声明 parity。

本批最新质量门禁为 190 个测试文件、1141 项测试通过；ESLint、app/project tsc、server tsc、build 和 `check:deployment` 均通过，浏览器 5000/5000 次普通仿真为 0 errors，二维仿真 50×200 完成并生成 50 条逐外层累积风险曲线。构建仅保留大于 500KB 的 chunk 警告。上述门禁只证明产品自主实现质量，不改变 P0-1~P0-8 任一 Oracle gold 的 `blocked` 状态。

#### P0-2/P0-3 官方接口与写入边界（2026-08-24）

1. Oracle 官方 Extract Data 的 `Statistics`、`Percentiles`、`Chart Bins` 是提取类别；`Chart Bins` 和 `Trial Values` 通过向工作表输出数据完成，属于有副作用的 worksheet extraction。公开托管 API 仅确认 `GetForeData`、`GetForeStat`、`GetForePercent` 可直接读取 Forecast 值/统计/百分位，未发现 Chart Bins 或 SVG 的 typed read-only surface。`ExtractDataND(cbExtChartBins=7)` 只能登记为 export-command-only；在批准隔离目标、精确写入范围、源文件不写回和进程清理合同前禁止执行，不能用于解除 GFX-001~003 阻塞。
2. Sales Projection 的历史产品派生工件必须显式携带 `evidenceProvenance=product-derived`，产品 SVG 必须携带 `data-evidence-provenance=product-derived`，并继续保留其 `productModelReplay=false`、`productRunId=null`；公共 Trial Values/公式重放已有独立证据，但自主 RNG/相关性合同、产品真实运行和 browser RGBA 对比仍缺失。Oracle Chart 已 available，但不得据此把历史产品 SVG 改写为 Oracle 黄金；任一 provenance 字段缺失或被改写为 Oracle 均阻断 P0-2。
3. Toxic Waste 官方情景合同仅确认 4 个假设、1 个 `Risk Assessment` Forecast、95–100 百分位范围、最多 1000 次试验，以及文档示例 51 行（含端点、按 Forecast 升序）。`Paste Selected Scenario` 及源/目标工作簿粘贴均为禁止写操作；公开表面没有情景结果/匹配全局试验索引 typed read-only API。2026-08-25 的只读工件 `artifacts/ana-003-toxic-waste-oracle-scenario-evidence.json` 已锁定文件长度 47131、SHA-256 `86b5a629aa784b47a18de41f9e0a4a3ecd5e4251807938f54683999bba74be0`、可见公式/分组和安全标志（VBA/外链/写回/私有载荷均为 false）；专项测试 3 项通过。官方行值、Oracle RNG/逐试验输入、匹配索引、Statistics/Percentiles、Chart Bins 和 SVG/图形黄金仍未取得，P0-3 保持 `blocked/oracle-scenario-output-golden-missing`；文档示例行数不得替代数值黄金。
4. P0-3 产品服务端闭环已完成：默认 server 模式使用 `POST /api/v1/tasks/:taskId/scenarios`，只读取该 `succeeded` 任务的同一持久化 `SimulationResult` 并完整复验 OpenModel 谱系，不创建任务或新 `runId`。任何请求、状态、谱系或分析失败均不得静默回退；显式 `offline` 才能本地调用 `analyzeScenario`。零匹配当前 fail-closed 为 HTTP 400，非有限空统计合同标准化前不得显示空结果成功。监控归一化已完成；专项 13 files/95 tests、全量 281 files/1621 tests、ESLint、TypeScript、production build 与真实本地浏览器 GJB server scenario 5000/5000 smoke 均通过。该完成只指产品服务端闭环，不改变 Oracle Toxic Waste gate；当前连续队列进入 P0-4 GFX-004/ANA-005。

### 6.1.1 `trialIndexes` 消费门禁（GFX-005/ANA-003/ANA-006）

| 条目 | 当前状态 | 必须保留的结果合同 | 未完成门禁 |
|---|---|---|---|
| GFX-005 | 本批产品自洽闭环已完成（Oracle 逐试验黄金阻塞） | 图表所选序列的 `trialIndexes` 与 `values` 等长、严格递增、0-based 且落在 `completedTrials` 内；映射缺失、无效或不一致时显示诊断，不得伪造全局对齐 | 产品图表/表格/报告/提取跨消费者回归已完成；Oracle 同配置逐试验谱系仍缺失 |
| ANA-003 | 产品自主闭环已完成（Oracle 情景黄金阻塞） | 情景结果记录 `matchingTrialIndexes`、`matchingTrialIndexesAreGlobal`、匹配/已完成分母、目标统计和 `matchingTrialPairs`；1.4.0 `results.scenario` 绑定完整同源仿真并按当前模型/条件重算，计算错误压缩时沿用原始全局试验号，旧结果无映射时明确只能解释为保留位置 | `tests/open-model-scenario-results.test.ts`、`tests/open-model-scenario-restore-ui.test.tsx`、`tests/scenario-result-lineage-contract.test.ts`、`tests/scenario-ui-lineage-contract.test.tsx` 已覆盖快照、恢复、全局索引和报告/提取消费门禁；Toxic Waste Oracle 情景输出、逐试验输入/RNG、Chart Bins/SVG 和固定配置复验仍缺失，产品自洽结果不得标记 Oracle parity |
| ANA-006 | 本批产品自洽闭环已完成（Oracle 结果黄金阻塞） | 报告和逐次提取绑定当前 `runId`、模型哈希、配置、结果版本；逐次值同时输出全局试验号与保留序列位置；缺失、无效或不一致映射只能输出诊断 | 产品侧 HTML/CSV/XLSX/PDF、全局索引字段及四类结果报告/提取消费回归已完成（`tests/ana-006-report-lineage-contract.test.ts`、`tests/predictor-report-consumer.test.ts`、`tests/ana-007-009-report-extraction-contract.test.ts`）；ANA-003 情景结果追溯剩余门禁以及 Oracle 图形、逐试验输入和正式 Examples 字段黄金仍缺失 |

任何 GFX 条目存在未解释的 `实际` 与 `预期` 差异、未关闭缺陷或缺少复验记录时，所属 CAL/ANA 功能必须保持 `进行中`，严禁标记为 `已验证`；只能显示空状态、诊断或禁用入口。

### 6.2 Oracle Examples 逐功能比较记录

基准根目录为 `C:\Program Files\Oracle\Crystal Ball\Examples`，包括其 `CB Predictor Examples` 子目录。每个核心功能至少选一个可重现示例；同一示例可覆盖多个功能，但每个“示例 × 功能 × 视图”都必须有独立记录。参考运行应记录 Crystal Ball 版本、Excel 版本、模型文件哈希、输入范围、随机种子、试验数和运行配置，禁止用安装文档静态截图代替真实运行证据。

#### 必填记录字段

| 字段 | 记录要求 |
|---|---|
| 记录 ID | 稳定唯一，例如 `EX-CELL-PHONE-GFX-001`；由示例、功能和语义编号组成 |
| 示例输入 | 完整文件路径、工作表、单元格/区域、对象定义、分布/参数、运行配置、种子和试验数 |
| 对比功能/视图 | 对应 `GFX-001`~`GFX-005`、CAL/ANA 编号及 Crystal Ball 命令/图表名称 |
| 预期（Crystal Ball） | 参考运行的数值黄金、图形结构断言、快照路径和字段口径；不得写“看起来一致” |
| 实际（本产品） | 当前提交、引擎版本、运行 ID、数值/结构化断言/快照及空数据或错误状态；结果序列的 `trialIndexes` 提供/缺失/无效/不一致状态，情景 `matchingTrialIndexes`（如适用），以及报告/提取中全局试验号与保留序列位置的消费 |
| 差异原因 | 选择并说明根因：算法/统计、分箱、方向/百分位、渲染/布局、输入兼容、状态谱系或测试环境；附日志/断言证据 |
| 修复方案 | 具体代码/配置/测试变更、负责人、缺陷编号和预计完成提交；不能以调大容差掩盖差异 |
| 复验 | 修复提交后重新运行的命令、模型哈希、种子、快照/断言、结果和复验日期；若结果序列被计算错误压缩，还须核对原始全局试验号未被改写 |
| 状态 | `未开始`、`进行中`、`有差异`、`待复验`、`已通过`；只有所有必填证据和退出条件满足才可用 `已通过` |

#### V1 建议覆盖的 Examples 基准集

| 示例文件 | 主要对比功能 | 视图/语义重点 |
|---|---|---|
| `Cell Phone.xlsx` | 预测/假设分布 | GFX-001 频数与概率分箱、GFX-003 Statistics/Percentiles |
| `Sales Projection.xlsx` | Forecast | GFX-001 分箱、GFX-002 累积/反向累积、GFX-003 表格 |
| `Return on Investment.xlsx` | Forecast/报告 | GFX-002 百分位方向、GFX-003 Statistics/Percentiles |
| `Inventory System.xlsx` | 敏感性/趋势 | GFX-001 分箱、GFX-004 趋势中位数区间带 |
| `Critical Path.xlsx` | 趋势/预测 | GFX-004 期间顺序、中位数和确定性区间带 |
| `CB Predictor Examples\Bakery.xlsx` | Predictor 趋势 | GFX-004 中位数区间带、缺失期间和单位 |
| `CB Predictor Examples\Shampoo Sales.xlsx` | Predictor 结果 | GFX-002 累积解释、GFX-003 Percentiles |
| `CB Predictor Examples\Toledo Gas.xlsm` | Predictor 结果 | GFX-004 区间带和方法/结果谱系 |
| `Futura with OptQuest.xlsx` | OptQuest 入口 | 运行/无结果状态，禁止以静态最优解作为证据 |

#### 对比维度与差异根因

每条记录至少覆盖：输入对象与范围、参数和单位、随机性/试验数、统计口径、分箱规则、百分位方向、排序/坐标范围、图例/标签、空数据/错误状态、交互读数、结果谱系、结果序列 `trialIndexes`/情景匹配索引消费和渲染环境。差异原因必须归到以下一个主类并可附加次类：

- `ALG/STAT`：抽样、统计、百分位或公式结果不同；
- `BIN`：边界、宽度、频数/概率/密度换算或溢出箱不同；
- `DIR`：累积/反向累积、百分位方向或端点定义不同；
- `TREND`：中位数、确定性区间、期间聚合或缺失期间处理不同；
- `RENDER`：坐标、图例、标签、刻度、布局或像素几何不同；
- `INPUT`：工作簿导入、对象识别、区域或单位映射不同；
- `LINEAGE`：图形读取静态样例、旧缓存或错误运行结果；
- `ENV`：浏览器、字体、DPI 或版本造成的可重复渲染差异。

`修复方案` 必须说明修复哪一层和新增的回归证据；`复验` 必须重新执行参考运行和本产品运行，不能仅重放浏览器截图。若根因未确定，状态最多为 `有差异`，不得进入 `已通过`。

### 6.3 Examples 对标退出条件

阶段 2/4 或正式发布前，必须同时满足：

1. V1 基准集每个“示例 × 功能 × 视图”均有完整记录，字段不可留空；
2. GFX-001~GFX-005 的数值和结构化断言、快照、空数据及错误路径证据均可由 `runId` 追溯到同一真实结果；涉及压缩成功值时，图表、情景分析、报告和逐次提取还必须能追溯到同一组 0-based 全局 `trialIndexes`，缺失映射只能标记为保留序列位置；
3. 所有差异均已分类并有修复提交；`有差异`/`待复验`/未解释差异数量为 0；
4. 修复后在固定版本、固定输入、固定种子和试验数下重复复验至少两次，结果及图形断言一致；
5. 任何当前图形缺陷（包括分箱、累积方向、Statistics/Percentiles 表或趋势区间带）都会自动阻断对应功能和阶段退出，直到复验记录标记 `已通过`；
6. 由产品、测试和算法负责人共同签署记录，单纯 UI 截图、组件测试或下载成功不能单独放行。

### 6.4 本批验收与下一复验队列（2026-08-23）

本批已完成 `CAL-007` 产品自主公式审计：白名单解析、依赖图、跨表/数组/动态区域、MAXA、迭代重算和中文诊断均有回归证据；标准公式差异、类型差异、缓存计算错误和循环诊断保持为零。该审计不等于 Oracle parity；`_XLL.CB.*` 等 Oracle 私有函数及其下游传播仍只读隔离、明确诊断，Oracle 私有函数黄金和目标环境人工基准仍阻塞。

本批退出条件：

1. `CAL-007` 产品自主公式审计命令通过，标准公式结果、类型、缓存错误、循环诊断和迭代收敛报告保持可追溯；
2. Oracle 私有函数不得静默执行、解释、重建或伪装成兼容；私有根因及下游依赖传播继续保留诊断；
3. 当前状态明确区分“产品自主公式审计通过”和“Oracle 私有函数/黄金阻塞”，不得把产品公式合同或缓存值写成 Oracle 结果。

本批验收命令：

```text
pnpm exec vitest run tests/cal-007-formula-audit.test.ts tests/formula-engine.test.ts tests/formula-engine-boundary-regression.test.ts tests/oracle-examples-validation.test.ts
```

本批模型/工作簿导入—建模—运行—保存—重开闭环已完成产品侧验收：`RuntimeModel.sourceIdentity`/source hash 覆盖工作表身份、单元格值、公式与公式元数据、定义名称和对象结构；公式、非对象源单元格、跨表源单元格、定义名称或对象结构变化都会使旧仿真快照失效。ANA-007/008/009 的二维仿真、Bootstrap、数据分析结果也已接入 1.4.0 `.cbw.json` 快照、导入恢复、报告和提取，并以来源/配置/索引校验阻断失效结果；三类闭环专项 10 个文件、88 项测试通过。上述证据只证明产品自主闭环和快照谱系，不代表 Oracle parity；Oracle 私有容器、Chart Bins/SVG、完整 Examples 运行黄金及 release-gate 阻塞仍保持未关闭。

Sales Projection 的 Oracle Chart Bins/七视图、公共 Trial Values 与公式 exact 重放证据已取得，但 GFX-001、GFX-002、GFX-003 总状态仍阻塞。ANA-005 Predictor 的自主合同已完成；Shampoo 的 Oracle UI/BEST、报告和趋势黄金已由 A/B 复验取得，数值只在工程容差内匹配且产品/Oracle raster 仍不一致，因此 ANA-005/GFX-004 仍不得标记完整 parity。

本轮 P0 连续队列（按顺序执行；前项明确外部阻塞时，才可进入下一项的只读证据准备，不得把准备证据写成已通过）：

| 队列 | 关联条目 | 当前状态 | 本轮下一任务 | 退出/转移条件 |
|---|---|---|---|---|
| P0-1 | ANA-005 Predictor / GFX-004 | Shampoo Oracle UI/BEST、Create Report、趋势图及 A/B 复验证据已取得；产品数值为工程容差匹配，raster 仍不同 | 关闭产品/Oracle 像素差异、自动 ARIMA/SARIMA 隐藏估计合同及剩余 Examples 差异 | 同一文件哈希、区域、配置和运行谱系可追溯；数值容差明确；像素、自主 RNG/相关性与全 parity 差异关闭前保持 blocked |
| P0-2 | GFX-001~003 | 五例 Oracle Chart evidence 均 available，chart-source `blockedCount=0`；但 Oracle 输入、产品真实运行绑定、同序列 browser RGBA/pixel parity 与剩余 Oracle 绑定仍缺失，51 项产品前端/结构语义审计仅属自主证据 | 保持只读输入/抽样合同调查；取得受支持逐试验输入或官方 RNG/分布/相关性合同后，建立同配置产品真实运行并执行浏览器像素对比 | Oracle 逐试验输入/抽样合同、产品 `runId`/模型哈希/配置/`trialIndexes` 和双次固定配置复验齐全；逐箱、方向、字段/精度、browser RGBA 和错误状态差异关闭 |
| P0-3 | ANA-003 | 产品服务端同源情景闭环完成：完整谱系复验、无新任务/runId、无静默回退、监控归一化及浏览器 5000/5000 smoke 通过；零匹配保持 HTTP 400；Toxic Waste Oracle 黄金仍阻塞 | 保持 server/offline 分流与 fail-closed 回归；标准化非有限空统计合同前不支持零匹配空结果；只读等待 Oracle 情景输出/逐试验合同 | 产品专项与全量门禁已通过；Oracle 分组、RNG/逐试验输入、情景概率/统计、Chart Bins/SVG/快照和双次固定配置复验仍须取得，不得升级 Oracle parity |
| P0-4 | GFX-004 / ANA-005 关联趋势证据 | 显式 `SimulationSeries.trend`/`SimulationResult.timeSeries` 产品语义安全修复已实现、最终回归计数待确认；Inventory/Critical Path 各只有一个 Forecast 且无显式期间证据 | 先回归 period/双来源/单位/fail-closed 合同；再取得两例真实期间结构与 Oracle Trend 黄金，并保留 RNG/相关性与 pixel 差异 | 每期间标签、顺序、中位数、上下界、单位、双来源一致性、缺失状态、图例及 SVG/谱系双次复验；Oracle 像素差异关闭 |
| P0-5 | ANA-002 敏感性 | 产品 server-first App/endpoint/client、同源 task/run、共享索引、上下文与迟到响应门禁全部通过；Oracle 输入/黄金阻塞 | 保持 server/offline 和 fail-closed 回归；只读取得 Oracle 输入、方法、导出与图形证据 | Oracle 同配置序列、RNG/相关性、Rank/CTV 数值/方向/排序、字段和图形双次复验关闭；不得声明 parity |
| P0-6 | ANA-007 二维仿真 | 正式 server-first `two-dimensional-simulation` 队列、批次增量、`outer×inner` 进度、取消/重试、专用结果存储/读取和严格谱系门禁已实现；待 Oracle 黄金验收 | 保持版本锁定、完整分组/配置、无部分结果、无浏览器/Oracle 回退和显式 offline 回归；只读取得 Oracle 二维黄金 | 产品 7 files/18 tests、最新 server-first 2D UI 5 项相关门禁已通过；保留既有全量基线。Oracle 分组、RNG、内外层数值/统计/Chart Bins/趋势带/SVG 双次复验仍须取得 |
| P0-7 | ANA-008 Bootstrap | 正式 server-first `computationKind='bootstrap'` 排队任务、进度/取消/重试、专用持久化、严格谱系与确定性重算已实现；待 Oracle 黄金验收 | 保持只允许当前 succeeded 普通服务端仿真为来源、版本/配置/索引/结果谱系、失败/取消/篡改无部分结果、显式 offline 和无浏览器/Oracle 回退；只读取得 Oracle Bootstrap 黄金 | 导入快照仅可展示/导出，不得作为服务器新 Bootstrap 来源；Oracle RNG/抽样顺序、统计/区间、Chart Bins/SVG、导出和双次黄金仍须取得，不得声明数值或像素 parity |
| P0-8 | ANA-009 数据分析 | 正式 server-first `computationKind='data-analysis'` 排队任务、版本化 `sheetCells` 区域重建、进度/取消/重试、专用持久化、严格元数据/谱系和确定性重算已实现；待 Oracle 黄金验收 | 保持不信任浏览器数据、workbook/sheet/range/hash/config 完整绑定、无随机性元数据、失败/取消无部分结果、导入快照只读、显式 offline 和无浏览器/Oracle回退；只读取得 Oracle 数据分析黄金 | 全量 298 files/1757 tests、lint/tsc/build/check:deployment 通过，build 仅大 chunk 警告；Oracle 清洗、统计/相关、Chart Bins/SVG、导出和双次黄金仍须取得，不得声明 parity；下一步进入 P0-9 |
| P0-9 | ANA-010 龙卷风 | 正式 server-first `computation.kind='tornado'` 排队任务、当前普通服务端仿真来源、逐假设进度、取消/重试、专用持久化/读取、严格来源/结果重审已验收；待 Oracle 黄金验证 | 保持只接受同项目/模型当前 adopted succeeded 普通仿真、target/percentiles/sourceTaskId 元数据、无部分结果、导入快照只读、显式 offline 与无浏览器/Oracle回退；只读取得 Oracle 黄金 | 专项 13 files/98 tests、全量 303 files/1794 tests、lint/tsc/build/deployment 通过；Oracle 分位口径、逐试验输入、Chart Bins/SVG、导出和双次复验仍须取得，不得声明 parity |
| P0-10 | ANA-001 分布拟合服务化 | `computation.kind='distribution-fitting'` server-first 已交付，状态 `ACCEPTED_WITH_RISKS` | 保持只提交版本化区域身份/hash/orientation/header/candidates/config、不提交 values/results；Worker/GET 双重确定性审计、逐序列进度、取消/重试、专用存取、结果隔离、无部分结果、快照非来源、显式 offline 与无本地/Oracle回退 | 新增 server-first 专项 11 files/65 tests；此前 11 files/106 tests、平台 3 files/18 tests 覆盖口径保留；最终全量 307 files/1816 tests、lint/tsc/build/deployment/diff 通过。补真实 PostgreSQL/openGauss 实例集成；Oracle 参数/GOF/排序/Chart/导出黄金仍 blocked，不得声明 parity |
| P0-11 | ANA-004 优化服务化 | `computation.kind='optimization'` server-first 已交付，状态 `ACCEPTED_WITH_RISKS` | 保持不可变 project/model、严格 definition/config、grid/adaptive 工作单元、Decision+Assumption期望值+可见公式重算、进度/取消/重试、专用存取、持久化前与 GET 确定性复算、无部分 best/Pareto、显式 offline 与无浏览器/Oracle回退 | ANA-004 专项 23 files/124 tests；最终全量 312 files/1837 tests、lint、客户端/服务端 tsc、build、deployment、diff 通过。补真实 PostgreSQL/openGauss 实例集成；Oracle OptQuest 策略/数值/停止条件/Pareto/图形黄金仍 blocked，不得声明 parity |
| P0-12 | ANA-005 Predictor 服务化 | server-first 已交付，状态 `ACCEPTED_WITH_RISKS` | 保持模型版本→任务→Worker→专属持久化→succeeded-only GET；无 values/results 请求、source/period hash、seed0、auto10/显式1/regression predictors+1、报告/提取谱系、无部分结果、historical快照、显式 offline 与无回退 | 专项 44 files/321 tests、全量 317 files/1868 tests及 lint/三类tsc/build/deployment/diff-check 通过。同步取消不可中途抢占、真实 PostgreSQL/openGauss E2E 和 Oracle 自动优化器/图形黄金仍为风险/阻塞，不得声明 parity |
| P0-13 | ANA-005 Predictor 协作式取消与真实工作单元进度 | 已交付，状态 `ACCEPTED_WITH_RISKS` | auto 固定 10 槽且 unavailable 计数；显式=1；regression=predictors+1 且内部 auto 不扩张顶层进度；仅在完整候选/预测器/OLS 边界观察取消，未完整单元不推进；取消/失败无部分结果，retry 新 attempt；offline 同步语义不变，无 Oracle 回退 | 专项 12 files/105 tests、testing 4 files/31 tests、全量 318 files/1880 tests及 lint/App、Server、build tsc/production build/deployment/diff-check 通过。单候选/最终 OLS 与 GET/Worker 重审仍同步；真实 PostgreSQL/openGauss E2E、Oracle 自动优化器/图形黄金/full parity 仍阻塞 |

P0 队列的共同限制：Oracle 私有对象、`CB_DATA_`、`CB_*`、`_XLL.CB.*` 和 VBA 不读取、不解释、不执行、不写回；公开聚合值、产品自主结果、KS 相容性、截图或产品派生 SVG 不能替代 Oracle 输入、Chart Bins/SVG 或逐试验黄金。产品自主闭环、快照/报告/提取和浏览器测试通过，只能记录为产品合同，不得写成 `Oracle parity`。

本轮队列验证命令（命令通过只证明对应产品/证据门禁，不自动解除 Oracle 阻塞）：

```text
# P0-1：ANA-005 Predictor UI/BEST、报告和趋势 SVG/快照隔离
pnpm exec vitest run tests/ana-005-oracle-public-api-numeric-golden.test.ts tests/ana-005-predictor-ui-report-surface-gate.test.ts tests/ana-005-predictor-browser-oracle-separation-gate.test.tsx tests/ana-005-predictor-examples-product-lineage-gate.test.ts tests/ana-005-predictor-launch-release-gate.test.tsx --reporter=dot

# P0-2：GFX-001~003 输入、谱系和 Chart Bins/SVG 黄金门禁
pnpm exec vitest run tests/crystal-ball-sales-projection-evidence-isolation-gate.test.ts tests/crystal-ball-sales-projection-input-boundary.test.ts tests/crystal-ball-sales-projection-output-gfx-evidence.test.ts tests/crystal-ball-sales-projection-gfx-lineage-contract.test.ts tests/oracle-chart-golden-gate.test.ts --reporter=dot

# P0-3：ANA-003 情景快照/全局索引自主合同与 Oracle 黄金门禁
pnpm exec vitest run tests/ana-003-oracle-example-evidence-gate.test.ts tests/open-model-scenario-results.test.ts tests/open-model-scenario-restore-ui.test.tsx tests/scenario-result-lineage-contract.test.ts tests/scenario-ui-lineage-contract.test.tsx --reporter=dot

# P0-4：GFX-004/ANA-005 趋势区间及 Inventory/Critical Path Oracle 隔离
pnpm exec vitest run tests/simulation-trend-chart-contract.test.tsx tests/ana-010-gfx-004-oracle-trend-isolation-gate.test.ts tests/predictor-trend-contract.test.ts tests/ana-005-gfx-004-time-series-gap.test.ts --reporter=dot

# P0-5：ANA-002 默认 CTV、方向图形、trialIndexes 和提取门禁
pnpm exec vitest run tests/sensitivity-ana002.test.ts tests/sensitivity-trial-index-ui-contract.test.tsx tests/sensitivity-extraction-contract.test.ts tests/statistics-chart-regression.test.ts tests/gfx-table-lineage.test.tsx --reporter=dot

# P0-6：ANA-007 逐外层明细、累积风险曲线、资源边界、快照和报告门禁
pnpm exec vitest run tests/two-dimensional.test.ts tests/two-dimensional-ui.test.tsx tests/two-dimensional-failure-ui.test.tsx tests/open-model-ana-007-009-results.test.ts tests/ana-007-009-report-extraction-contract.test.ts --reporter=dot

# P0-7：ANA-008 固定种子重算、统计/区间/18 箱、快照/报告/UI 与 Oracle 阻塞门禁
pnpm exec vitest run tests/bootstrap-contract.test.ts tests/bootstrap-ui-contract.test.tsx tests/bootstrap-failure-ui-gate.test.tsx tests/open-model-ana-007-009-results.test.ts tests/ana-007-009-report-extraction-contract.test.ts tests/ana-008-oracle-bootstrap-evidence-gate.test.ts --reporter=dot

# P0-8：ANA-009 行对齐统计、相关性、非有限哈希、同源重算、UI 与 Oracle 阻塞门禁
pnpm exec vitest run tests/data-analysis-contract.test.ts tests/data-analysis-ui-contract.test.tsx tests/data-analysis-failure-ui-gate.test.tsx tests/open-model-ana-007-009-results.test.ts tests/ana-007-009-report-extraction-contract.test.ts tests/ana-009-oracle-data-analysis-evidence-gate.test.ts --reporter=dot

# P0-9：ANA-010 龙卷风分位子集、异步取消、索引、图形、快照与 Oracle 阻塞门禁
pnpm exec vitest run tests/tornado.test.ts tests/tornado-async-contract.test.ts tests/tornado-async-ui-contract.test.tsx tests/tornado-boundary-regression.test.ts tests/tornado-failure-ui.test.tsx tests/tornado-report-extraction-contract.test.ts tests/tornado-ui.test.tsx tests/open-model-tornado-results.test.ts --reporter=dot
```

下一复验命令：

```text
pnpm exec vitest run tests/standard-xlsx.test.ts tests/model-object-inference.test.ts tests/open-model.test.ts tests/state-and-persistence.test.ts tests/open-model-simulation-results.test.ts tests/open-model-simulation-restore-ui.test.tsx tests/app.test.tsx
```

该命令仅验证产品自主导入—建模—运行—保存—重开合同；Oracle 私有对象、私有函数和完整 Examples 运行黄金缺失时，模型/工作簿闭环仍不得标为 Oracle parity。P0-3 产品服务端情景闭环已通过专项、全量和真实浏览器门禁，但不得冲抵 Toxic Waste Oracle 情景输出、逐试验输入、Chart Bins/SVG 与双次固定配置复验缺失。当前连续队列进入 P0-4：GFX-004/ANA-005 趋势证据；自动估计、字体/GDI、跨渲染器 pixel parity、Oracle RNG/相关性及矩统计末位仍保持阻塞。

## 7. 当前执行指令

### 7.0 当前证据刷新（2026-08-25）

本次状态以工作区当前 artifact 和回归测试为准：

- 内置目录仅保留七个 GJB 5000B 模型；`tests/gjb5000b-built-in-models.test.ts` 验证目录数量、命名、业务分类、四表质量量化流程及旧商业示例文案隔离。
- 图表工作区的产品 UI 合同已收敛为一个“运行结果谱系”区域；标题仅显示“当前运行结果”，随机种子集中显示于谱系字段。`tests/statistics-chart-regression.test.ts` 覆盖 Forecast/Statistics 视图的唯一性与字段复用。
- 最新 Cell Phone 产品对标 artifact 为 `artifacts/product-cell-phone-comparison.json`（生成时间 `2026-08-24T09:37:34.111Z`，`runId=run-cbbe27710dfb9276-0001`，`modelHash=fnv1a64:dcc3a7d672fc334b`），状态仍为 `有差异`；`artifacts/cell-phone-gfx-evidence.json` 同源但状态仍为 `有差异`，不得升级为 Oracle parity。
- 五例已完成的 Oracle A/B chart-source 采集已由重建后的 `artifacts/oracle-chart-trend-evidence-gate.json` 正式绑定为全部 available（`blockedCount=0`）。总体状态仍为 `待复验`：产品真实模型/输入/RNG、同序列 browser RGBA/pixel parity 与其余 Oracle 绑定未闭合。零图形来源阻塞不得解释为 Oracle parity。`artifacts/ana-005-oracle-predictor-evidence-gate.json` 为 `blocked/oracle-predictor-output-golden-missing`；`artifacts/ana-005-shampoo-public-api-release-gate.json` 为 `captured-partial-not-oracle-ui-parity`；`artifacts/ana-003-oracle-example-evidence-gate.json` 为 `blocked/oracle-scenario-output-golden-missing`。产品自洽图形、公开聚合输出和自主算法只记录为产品证据，不能解除 P0-1。
- P0-6/ANA-007 已完成正式服务端独立排队任务、批次增量、进度、取消/重试、专用结果持久化/读取，以及逐外层冻结值、内层序列、统计/分箱、资源上限和谱系门禁；取消、失败或计算错误不保存/显示部分结果，显式 offline 才走本地内核。Oracle 二维数值/图形黄金仍阻塞，产品完成不得写成已对齐。
- P0-7/ANA-008 已完成正式服务端 `bootstrap` 排队任务、真实进度、取消/重试、专用结果持久化/读取和严格来源/结果谱系；只接受当前 succeeded 普通服务端仿真为来源，导入快照仅可展示/导出。确定性重算可拒绝一致篡改，失败/取消不保存或展示部分结果；显式 offline 才使用本地同步内核。Oracle Bootstrap RNG、统计/区间、Chart Bins/SVG 和导出黄金仍阻塞。
- P0-8/ANA-009 已完成正式服务端 `data-analysis` 排队任务：服务端从不可变模型 `sheetCells` 重建连续区域并绑定完整元数据，以无随机性合同执行进度、取消/重试、专用持久化/读取和确定性重算；取消/失败不保存或显示部分结果，导入快照仅可展示/导出，显式 offline 才本地执行。Oracle 数据清洗、统计/相关、Chart Bins/SVG 和导出黄金仍阻塞。
- P0-9/ANA-010 已完成正式服务端 `tornado` 排队任务，只消费当前 adopted succeeded 普通服务端仿真；逐假设进度、取消/重试、专用持久化/读取、来源与确定性结果重审均已闭合，来源篡改时 GET fail-closed，失败/取消无部分结果。导入快照仅展示/导出，显式 offline 保留本地异步行为。Oracle 分位口径、逐试验输入、Chart Bins/SVG 和导出黄金仍阻塞。
- P0-10/ANA-001 已完成 `distribution-fitting` server-first 产品闭环：只提交原始区域身份/hash/方向/标题/候选/配置，Worker 从锁定版本重建并复算，GET 再审计；逐序列进度、取消/重试、专用持久化、结果隔离和显式 offline 已闭合。状态为 `ACCEPTED_WITH_RISKS`，风险是尚无真实 PostgreSQL/openGauss 实例集成；Oracle 参数、GOF/排序、Chart/导出黄金仍阻塞。
- P0-11/ANA-004 已按 `ACCEPTED_WITH_RISKS` 完成 `optimization` server-first 产品合同：锁定模型和 definition/config，由服务端重算目标/约束，提供 grid/adaptive 工作单元、进度、取消/重试、专用存取及持久化前/GET 双重确定性审计；失败/取消不显示部分 best/Pareto。ANA-004 专项 23 files/124 tests、全量 312 files/1837 tests 及全部工程门禁通过；真实 PostgreSQL/openGauss 实例集成与 Oracle OptQuest 黄金仍阻塞。
- P0-12/ANA-005 已按 `ACCEPTED_WITH_RISKS` 完成 Predictor server-first 产品闭环：版本模型、任务、Worker、专属持久化与 succeeded-only GET 全链路复验 source/period 内容身份和结果谱系；报告/提取记录工作单元及执行模式，失败、取消、来源漂移或结果篡改均不持久化/显示部分结果，导入快照仅为 historical。Predictor 专项 44 files/321 tests、全量 317 files/1868 tests 及全部工程门禁通过；同步计算取消、真实 PostgreSQL/openGauss 端到端演练及 Oracle 自动优化器/图形黄金风险继续保留。
- P0-13/ANA-005 已按 `ACCEPTED_WITH_RISKS` 关闭 Predictor 仅前后检查取消的产品风险：auto 10 槽、显式 1 单元和 regression `predictors+1` 顶层进度均按完整安全单元推进；候选、预测器或 OLS 边界观察取消，取消/失败无部分结果，retry 创建新 attempt，offline 同步数值语义不变。专项 12 files/105 tests、testing 4 files/31 tests、全量 318 files/1880 tests 及全部工程门禁通过；单候选/最终 OLS 和 GET/Worker 重审仍同步，真实数据库与 Oracle parity 风险继续保留。

当前连续交付队列已按 `ACCEPTED_WITH_RISKS` 完成 P0-13/ANA-005 Predictor 协作式取消与真实工作单元进度合同。既有模型/工作簿导入—建模—运行—保存—重开，以及 ANA-003、ANA-005、ANA-007~010 的产品自主运行、快照、报告/提取与失效门禁仍保持；Oracle 对标主线继续按各项缺失黄金证据恢复条件推进，任何产品自主闭环不得冲抵：

1. `CAL-007` 产品自主公式审计已通过；继续保留 Oracle 私有函数隔离、下游诊断和黄金阻塞。
2. 保持标准 Excel/开放模型导入、对象推断、配置建模、真实运行、结果保存和重新打开后的模型/来源/运行谱系核验；`RuntimeModel.sourceIdentity`/source hash 的任一组成变化都必须失效旧快照并只显示诊断。
3. Oracle 工作簿的 `CB_DATA_`、`CB_*`、`_XLL.CB.*` 等私有内容不读取、不执行、不写回、不解释或重建；产品自主闭环不得标为 Oracle parity。
4. 平台化、报告、国产化和发布材料仅在不阻塞上述主线时穿插执行。
5. 每个阶段完成后继续推进 P0 队列下一项。Shampoo 的 ANA-005/GFX-004 Oracle UI/BEST/报告/趋势 A/B 黄金已取得，但工程容差并非逐值 exact，产品 raster 仍不同；其余 Predictor Examples、自动估计合同、自主 RNG/相关性和完整 parity 仍保持 `blocked` 或 `待复验`。其他 P0 图形、情景、趋势与敏感性门禁同样不得由产品自主结果冲抵。
6. 2026-08-23 的 ARIMA/区间修复只证明产品算法更接近公开 Predictor 数值；后续虽已取得 Shampoo UI/BEST、报告和趋势黄金，仍不解除 Custom ARIMA 参数、产品/Oracle 像素或完整 Examples parity 阻塞。
7. 2026-08-23 已将季节 ARIMA 配置页扩展为通用低阶 `SARIMA(p,d,q)(P,D,Q)[s]`：`p/q/P/Q=0..2`、`d/D=0..1`，并以真实内核、结果定义和运行谱系承接选择值；浏览器和 4 项 UI/内核合同测试已通过。该自主增量不解除 Oracle Predictor 方法、参数、报告、趋势图和 SVG 黄金阻塞；下一批继续优先处理 Oracle Examples 可取得的字段/图形证据或核心算法差异。
8. Shampoo fixed-Holt replay SHA `8588B8AC...F6E4B9` 的数值 exact 与产品 `546×326` repeat matched 已关闭；Oracle/产品 PNG SHA `485806AE...1661DDB`/`B2C83A05...09CCB`。依据 Oracle 黑色整圈外框的逐像素证据，将产品 `report-2d` 通用外框由灰色改为纯黑后，像素差由 `30433/177996` 降至 `28693/177996`，ratio 从 `0.8290242477359042` 提升到 `0.8387997483089508`，MAE 从 `7.696292332411964` 降到 `6.523232263646374`，RMSE 从 `29.336124975117247` 降到 `25.940674963331304`；产品 A/B 重复 PNG 仍逐字节一致。字体/GDI 抗锯齿、文字和曲线边缘仍不同，故 pixel parity 继续 blocked。可见单位文本可移除但 `data-unit`/明细单位必须保留；恢复要求通用公开 optimizer 合同，以及同字体/GDI 合同或可重放 Oracle 像素证据。生产无 Oracle 依赖且不得读取私有载荷。
9. Critical Path 的公共输入、公式 exact、external-sequence OpenModel 与 browser A/B 已关闭；replay 必须绑定 SHA `F4508C34...F1AC9`、run/model `run-82a880a3e6472958-0002`/`fnv1a64:5fcb1e7cec9c4df0`、`708×385`/50 bins/2.8σ/includeMaximum。browser SHA 为 `17C50E72AAE1DA0DB1ED21FF72641DD504D322DD2E530E7B3D808103E3FEA174`，Oracle ratios 为 `.6916831755814806/.7007594100814439/.8477181011079317/.8061633281972265/.8071098393132291`。频率、累计与反向累计图的可选均值标记都必须为线+绘图区内有界白蓝框+“平均值/均值”文本并自动左右放置；统计量/百分位数表格隐藏。相关性、RNG/抽样顺序、自主 RNG run 和 pixel/full parity 仍 blocked；生产 replay 无 Oracle 依赖。
10. P0-2 GJB 同外部序列审计已确认三项预测的 `1000/1000` 值、50 箱、完整分母、上下溢出、概率柱高和正反累计方向一致；median/range/min/max 为 binary64 exact，其余矩统计最大绝对差约 `1.91e-14`。缺少 Oracle 版本化矩累加/舍入及未截断 percentile binary64 合同前不得为末位差异改写通用统计内核。Oracle 兼容画布外圈像素为 `RGB(120,120,120)`，产品通用 `oracle-crystal-ball-11.1` profile 已增加 `#787878` 1px 外框；基于既有同序列 PNG 的离线逐像素替换审计，五图均减少 `1351` 个差异像素且无回退。该数字只作为重采集前的修复投影，必须通过真实浏览器 `DevelopmentAcceptanceRaster` A/B 重建后才可刷新权威 artifact；跨渲染器字体/GDI、字距与文本栅格仍 blocked，生产无 Oracle 依赖。
