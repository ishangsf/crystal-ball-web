# `.cbw.json` 开放模型格式 1.4.0、1.5.0、1.6.0、1.7.0、1.8.0、1.9.0 与 1.10.0

## 兼容与回退（2026-12-17）

多种特性混用时，模型和快照按所需最高版本保存。含以下五种分布时使用 1.10.0，不能修改版本号后回退。

- 几何 `{"type":"geometric","probability":0.25}`。计入首次成功，结果从 1 开始，概率为 0.000001 至 1。
- 超几何 `{"type":"hypergeometric","successes":30,"trials":20,"population":40}`。总体数量为 2 至 99999 的整数，抽取次数为小于总体数量的正整数，总体成功个数为 0 至总体数量的整数。拟合时另在配置中提供 `"hypergeometric":{"trials":20,"population":40}`。未选此候选时省略该配置。
- 帕累托 `{"type":"pareto","location":10,"shape":3}`。下界为正有限数，形状大于 0.05 且小于 1000000。形状不大于 1 时没有有限期望值。
- 最大极值 `{"type":"maximum-extreme","likeliest":3,"scale":2}` 与最小极值 `{"type":"minimum-extreme","likeliest":3,"scale":2}`。最可能值为众数，尺度为正，要求均值、众数与尺度有限。

包含负二项、学生 t 或逻辑斯蒂分布时至少需要 1.9.0。

- 负二项 `{"type":"negative-binomial","probability":0.25,"shape":5}`。返回达到指定成功次数时的总试验次数。成功概率在 [0.000001, 1] 内，目标成功次数为 1 至 999999 的整数。
- 学生 t `{"type":"student-t","midpoint":3,"scale":1.5,"degreesOfFreedom":5}`。中点有限，尺度为正有限数，自由度为 1 至 30 的整数。自由度为 1 时没有期望值，仅可用于无需期望值的任务。
- 逻辑斯蒂 `{"type":"logistic","mean":2,"scale":1.5}`。均值有限，尺度为正有限数。

包含 Gamma 或 BetaPERT 时至少需要 1.8.0。旧程序应拒绝打开。保留原文件，不得通过改写版本号回退。

- Gamma 示例为 `{"type":"gamma","location":-2,"scale":2,"shape":3}`。位置为有限数，尺度为正有限数，形状大于 0.05 且小于 1000000，均值须有限。尺度与率互为倒数。
- BetaPERT 示例为 `{"type":"beta-pert","minimum":1,"likeliest":3,"maximum":7}`。上下界严格递增，宽度有限，最可能值可为端点。三点权重固定为 1、4、1。

含二项分布的模型和快照至少需要 1.7.0。假设形式为 `{"type":"binomial","trials":10,"probability":0.25}`。每组固定试验次数为 1 至 100000 的整数，成功概率为 0 至 1 的有限数值。该次数与外层仿真次数独立。含二项分布的文档禁止降版，回退旧程序时请保留原件。拟合任务选择二项候选时必须单独提交同范围的 `binomialTrials`，其余任务省略该字段。

含指数分布的模型和快照至少需要 1.6.0。假设形式为 `{ "type": "exponential", "mean": 2 }`，均值为正有限数，位置固定为零。旧读取器拒绝该版本。不得删除分布或修改版本号后回退。随机决策报告单独导出为 `risk-grid-mc-1`，不写入 `results.decisionTable` 或 `results.optimization`。服务端 `risk-grid` 任务的报告另含任务编号、模型版本、运行编号、引擎版本、时间、输入和载荷校验值。历史查询需服务端保留任务、锁定模型与结果。独立 JSON 不支持作为工作簿或历史任务导入。

普通兼容模型仍可输出 1.4.0。新仿真快照、显式秩相关、决策范围、预测单位、新工期模板、是／否和混合分布、需要重排假设的自主模型使用 1.5.0。原版外部参考回放保持原有证据格式。旧版读取器应拒绝 1.5.0，禁止修改版本号强行回退。旧任务及原始文件保留。

- 对象可保存预测单位 `unit` 或决策范围 `decisionDomain`，后者包含 `lower`、`upper` 和可选 `step`。有步长时按下限起算，未整除的上限不作为额外候选。
- 新建目标秩相关使用 `metric: "spearman"`。省略该字段表示旧版潜在高斯相关。两种口径不能混用。全零与空配置均按独立抽样执行。
- 新仿真记录 `samplingVersion` 和按对象 ID 排序的 `assumptionOrder`。存在非零相关时，`correlation.requestedMatrix` 为输入矩阵，`matrix` 为实际潜在高斯矩阵。重新读取时复核两者和修复标记。
- 版本化模型可以保留 1.4.0。将它与新结果一起校验时，服务端仅将校验副本提升至 1.5.0，不改写原始版本。抽样版本、模型文件版本及结果格式版本独立记录。


## 顶层字段

| 字段 | 类型 | 说明 |
|---|---|---|
| `format` | 字符串 | 固定为 `cbw` |
| `schemaVersion` | 字符串 | 按所用特性选择 `1.4.0`、`1.5.0`、`1.6.0`、`1.7.0`、`1.8.0`、`1.9.0` 或 `1.10.0` |
| `metadata` | 对象 | 模型标识、名称、时间和来源 |
| `workbook` | 对象 | 工作表、当前工作表和单元格 |
| `model` | 对象 | 模型对象、假设分布与相关性定义 |
| `runtime` | 对象 | 创建文件时使用的计算内核版本 |
| `results` | 可选对象 | 经严格校验的产品自主结果快照；当前已接入 `simulation`、`scenario`、`optimization`、`tornado` 和 `predictor` |

## 设计要求

- 使用 UTF-8 JSON，字段名称稳定且可版本迁移。
- 单元格地址使用 A1 表示法。
- 分布使用带 `type` 判别字段的对象。
- 文件不得包含可执行脚本、宏或外部代码。
- 未知可选字段由读取器忽略，未知必需版本由读取器拒绝。
- 后续版本通过显式迁移器升级，禁止静默改变参数含义。

## 来源枚举

- `native`：产品内创建。
- `xlsx`：标准 Excel 工作簿导入。
- `oracle-cb`：Oracle Crystal Ball 兼容导入。

## 单元格与公式

`workbook.sheetCells` 先以工作表名称分层，再使用单元格地址作为键。`value` 保存最近一次可信重算结果，`formula` 保存以 `=` 开头的原始表达式，`kind` 可标记假设、决策变量或预测。数组公式锚点使用 `formulaType: "array"` 和 `formulaRef` 保存数组范围。读取器必须把 `value` 视为缓存并重新计算公式，不能把导入文件中的缓存值直接当作最终结果。

```json
{
  "输入参数": {
    "C5": { "value": 0.08, "kind": "assumption" }
  },
  "计算结果": {
    "D5": { "value": 16, "formula": "='输入参数'!C5*200", "kind": "forecast" }
  }
}
```

当前公式合同包括：

- A1 和绝对地址引用，例如 `A1`、`$B$2`。
- 带引号的跨工作表引用，例如 `='输入参数'!A1`；工作表名称中的单引号使用两个单引号转义。
- 连续区域，例如 `A1:C20`；单个公式区域最多包含 10,000 个单元格。
- 算术、乘方、百分比、文本连接和比较运算。
- `SUM`、`AVERAGE`、`MIN`、`MAX`、`COUNT`、`IF`、`AND`、`OR`、`NOT`。
- `ABS`、`ROUND`、`SQRT`、`LN`、`LOG`、`LOG10`、`EXP`、`POWER`。
- `NPV` 和 `SUMPRODUCT`。
- 依赖拓扑重算、循环引用、语法错误和计算错误诊断。
- 工作簿级和工作表级定义名称；计算时展开为受支持的单元格、区域或常量表达式，保存时保留原公式。

公式由安全解析器执行，不调用 `eval`、宏、脚本、外部链接或商业计算服务。跨工作表依赖和定义名称展开后的依赖参与同一拓扑排序与循环引用检测。

## 工作簿互操作结构

- `workbook.definedNames` 保存名称、引用公式、可选工作表作用域和隐藏标记。
- `workbook.mergedRanges` 按工作表保存合并区域；每个范围使用规范化 A1 表示法。
- `workbook.xlsxPreservation` 可选保存标准 Excel 的样式表、图表/绘图/媒体部件和工作表绘图关系；该字段只用于互操作往返，不参与计算。
- 这些字段属于开放模型，不依赖 Excel 或 Oracle 运行环境，可随 `.cbw.json` 往返保存。

## 相关性定义

`model.correlations` 使用稀疏变量对保存假设之间的相关系数。每项包含两个假设对象标识和 `-1` 至 `1` 的有限数值系数；同一无序变量对只能出现一次，不能引用预测、决策变量或不存在的对象。未列出的变量对按零相关处理，对角线始终为 `1`。

```json
{
  "correlations": [
    { "assumptionIds": ["revenue-growth", "operating-margin"], "coefficient": 0.8 }
  ]
}
```

计算内核运行时按假设顺序构造完整对称矩阵，并执行正定校验；必要时只有在运行策略明确允许时才进行收缩修复。导入和导出必须保留用户配置的原始变量对，而运行结果另行记录实际采用的有效矩阵及修复状态。

## 仿真结果快照

`results.simulation` 是 1.4.0 可选的产品自主仿真结果快照。它只能保存当前模型的完整、零计算错误、谱系完整且可复验的真实结果，不包含 Oracle Crystal Ball、OptQuest、私有对象、`CB_DATA_`/`CB_*` 私有载荷、VBA 或 Oracle 随机数/图形黄金。缺失该字段的 1.4.0 文件仍然有效，旧版本迁移不得生成、猜测或回填仿真结果。

创建和解析均须执行同一严格合同：结果必须是有限且 JSON 安全的对象，运行身份、模型哈希、创建时间、引擎/结果版本和运行配置完整；`modelId`/`modelName` 与文档 metadata 一致，模型哈希必须根据当前模型对象和假设分布重新计算后匹配；完成试验数必须等于请求试验数，`calculationErrors=0`，种子、抽样方法、百分位方向、运行配置和顶层字段一致。Assumption/Forecast 序列必须与模型对象完全一致，均保存完整有限值、连续 0-based `trialIndexes`、可复验的统计量和直方图；可选趋势和相关性矩阵也必须结构完整、有限且自洽。任一不完整、错误、非有限、模型身份/配置不一致、序列/索引/统计/分箱/趋势/相关性失真或无法复验的快照均拒绝写入和解析。

App 只能恢复已通过上述当前模型审计的 `results.simulation`，不得把不可复验快照当作真实运行。无法复验的文件可保留导入诊断，但仿真图形、报告、提取、情景、龙卷风及其后续导出均必须降级为不可用状态。该恢复只证明产品自主结果持久化，不构成 Oracle RNG、逐试验输入、统计口径、Chart Bins、SVG 或任何 Oracle 黄金。

## 情景结果快照

`results.scenario` 是 1.4.0 可选的产品自主情景分析结果快照。它不是模型定义的一部分，只保存绑定到完整来源仿真运行的条件筛选结果，不包含 Oracle Crystal Ball 的逐试验输入、随机数、官方情景排序或图形黄金。缺失该字段的 1.4.0 文件仍然有效；1.0.0 至 1.3.0 迁移不得生成、猜测或回填情景结果。

创建快照必须同时提供 `scenarioResult` 和完整的 `scenarioSourceResult`。来源仿真必须先通过当前模型的完整快照校验：完成全部 `requestedTrials`、`calculationErrors=0`、谱系完整、序列和全局 `trialIndexes` 可复验且所有要求字段有限。快照自动保存 `sourceRunId`、`modelHash`、`resultVersion` 和来源 `runConfiguration`；调用方若已提供这些谱系字段，也必须与来源完全一致。情景定义必须包含至少一个条件，条件只能引用唯一的 Assumption/Forecast，目标必须是唯一 Forecast，运算符和值/区间边界必须合法且有限，条件不得重复。

快照必须保存完整试验分母 `totalTrials`、匹配数 `matchedTrials`、`probability = matchedTrials / totalTrials`、目标 Forecast 的匹配值和可重算的 `statistics`，以及 `matchingTrialIndexes`、`matchingTrialIndexesAreGlobal=true` 和逐项 `matchingTrialPairs`。持久化时 `matchedTrials` 必须大于零；索引和配对必须是 `0..totalTrials-1` 内的安全整数、严格递增并一一对应，且 `retainedPosition`、`globalTrialIndex` 与 `matchingTrialIndexes` 逐项一致。目标统计必须由保存的有限目标值重新计算后完全相同。运行态 legacy 结果可以保留 `globalTrialIndex: null`，但没有真实全局映射的结果不得写入 1.4.0 快照。

创建时执行双层校验：先校验快照内部结构、JSON 安全性、有限性、条件、目标、索引、分母、概率和统计，再以来源 `SimulationResult` 重新运行 `analyzeScenario`，逐项核对谱系、运行配置、完整零错误分母、目标序列、匹配数、概率、全局索引标记、`matchingTrialIndexes`、`matchingTrialPairs` 和统计值。解析器至少执行同样的内部校验；当 `results.simulation` 与 `results.scenario` 同存时，解析必须再以保存的仿真快照重算情景并核对二者同一 `sourceRunId`、`modelHash`、`resultVersion`、`runConfiguration`、目标和试验映射。

App 导入时必须先恢复并审计当前模型可用的 `results.simulation`，再只恢复通过同源重算的 `results.scenario`；不能以情景快照替代仿真，也不能在来源仿真缺失、失效或不一致时显示情景结果。任何无效、非有限、零匹配、legacy 无全局映射、谱系异常或同源重算不一致的快照只能保留中文诊断，不得恢复、显示、报告、提取或导出。模型、来源运行、目标或条件定义变化时，当前情景结果及其依赖的报告/提取状态必须清除并降级为不可用。

该快照只证明产品自主情景结果的持久化和恢复合同，不构成 Oracle RNG、逐试验输入、官方概率/排序口径、Chart Bins、SVG 或任何 Oracle 黄金。

## Predictor 结果快照

`results.predictor` 是 1.4.0 可选的产品自主预测结果快照。开放模型层已接入该字段的创建、深拷贝、解析校验和基于当前来源的重算比对；App 已接入通过校验的 Predictor 活动状态恢复、失效快照降级丢弃和开放模型导出。它独立于 `results.simulation`，不使用蒙特卡洛试验分母或 `trialIndexes`，也不应被伪装为 Forecast 仿真结果。缺失该字段的 1.4.0 文件仍然有效。报告（HTML/CSV/XLSX/PDF）和 CSV 提取入口已消费经审计的 Predictor 快照；只有当前有效、可重算且来源一致的快照才能生成 Predictor 报告或提取结果，无效/失效快照只能输出中文诊断并阻断对应输出。

快照直接保存一个完整的 `PredictorResult`，至少包括 `runId`、`modelHash`、`resultVersion=1.0.0`、`engineVersion=0.2.0`、`createdAt`、不可变 `definition`、`source`、选定方法、拟合值/残差、误差指标、置信水平和未来 `forecasts`。`source` 必须记录来源 `workbookId`、工作表、规范化区域、序列标识、单位和可选期间标签；`modelHash` 必须由规范化的预测定义、来源身份、历史输入值和方法配置重新计算，不得采用缓存或静态结果。

快照必须同时覆盖两种产品模式且不可混用：

- **单序列**：保存有限历史 `definition.values`、预测周期、方法/季节/ARIMA/移动窗口配置、`fittedValues`、`residuals`、`MAE/RMSE/MAPE/observations`、季节性标志和每个未来期间的 `period/value/lower/upper`；数组长度、期间顺序和区间边界必须自洽。`fittedValues` 与 `residuals` 始终保留全部 `n` 个历史位置，但 `metrics.observations` 是热身期后的有效观测数 `n - warmup`，只用这些有效残差计算 MAE/RMSE/MAPE、残差尺度和预测区间自由度；`warmup` 由当前方法配置重算（移动平均为窗口、季节性朴素为季节周期、季节 ARIMA 为 `seasonalD=1 ? 2*seasonLength+1 : seasonLength+1`、一阶差分 ARIMA 为 `p=0 ? 1 : 2`，其余支持方法为 1）。有效观测数必须至少为 1，快照恢复时必须按定义重算并逐字段匹配，不能把热身期的零残差计入指标。
- **多元回归**：保存有限且行数一致的因变量/驱动变量定义、期间和未来驱动值来源、截距配置、系数及标准误/t 统计量、拟合值/残差、误差指标、`R²`/调整 `R²`、残差标准误/自由度、因变量预测区间、各驱动变量预测及其方法来源；系数、预测和驱动变量结果必须能回查同一份定义。

创建和解析必须验证 JSON 安全性与有限性、分支结构、来源工作簿/工作表/区域、历史值和期间标签、方法配置、数组长度、预测区间、统计值及模型哈希。任何 `NaN`、`Infinity`、非有限系数或统计、缺失/重复/非连续来源区域、行数不一致、无法重建输入、模型/区域/定义哈希不一致的快照均不得写入或恢复；只能保留中文诊断。对于多元回归，任一因变量或驱动变量存在非有限值、观测行错位、自由度无效或预测结果不完整，整个快照失败，不得只恢复部分列。

解析和恢复调用方必须先重建当前工作簿的来源区域和模型定义，再重算并核对 `modelHash`、`source`、历史值、期间标签、方法/配置和全部结果字段；不得以快照内嵌历史值替代当前区域。来源工作簿/模型、工作表或区域内容、区域地址、序列/驱动变量定义、预测方法、季节/ARIMA/回归配置、置信水平或预测周期发生变化时，旧 `results.predictor` 必须失效并丢弃/隔离，不得进入当前 Predictor 状态、趋势图、报告或提取入口，只保留中文诊断。App 当前已完成 Predictor 活动状态恢复和开放模型导出；报告/提取已消费通过审计的 Predictor 快照，并在快照无效、失效或来源不一致时阻断对应输出。

该合同只定义产品自主单序列和多元回归结果的可追溯持久化边界，不构成 Oracle Predictor 的方法选择、参数估计、季节性检测、ARIMA/SARIMA 口径、OLS/区间定义、期间处理、图形或导出黄金。Oracle Examples 的 Predictor 数值、区间带、字段和结构化图形黄金缺失时，ANA-005 保持“进行中/待 Oracle 黄金验证”。

## 优化结果快照

`results.optimization` 是 1.4.0 的可选结果快照，只能保存产品自主、无随机性的确定性网格搜索完成结果。它不是模型定义的一部分，也不保存 Oracle Crystal Ball/OptQuest、连续优化或任何私有对象结果；`CB_DATA_`、`CB_*` 私有载荷、VBA 和私有搜索语义不得进入该字段。

写入前必须同时满足：运行终态为成功完成、来源模型身份与当前文档一致、`modelHash` 与当前规范化模型哈希一致、算法为自主确定性网格搜索、`randomness` 为 `none`、配置和计数完整、所有要求有限的字段有限、每条评估明细可审计，且 `best`/Pareto 可回查同一 `optimizationRunId` 的同一评估集合。取消、失败、运行不完整、配置或模型失效、谱系/计数矛盾、非有限字段或跨运行混合结果不得写入快照。

快照必须保存运行谱系（`optimizationRunId`、来源模型标识/名称、`modelHash`、`engineVersion`、`resultVersion`、`createdAt`）、算法和随机性、完整不可变配置（有序变量及候选、目标及方向/目标值语义、约束、`maximumEvaluations`）、候选总数/已评估数/可行数、终态和诊断，以及完整评估明细。每项评估明细保存按配置顺序的决策值、全部目标值和约束判定。`best` 与 Pareto 仅保存同源评估明细的引用或等值副本，并必须可逐项核验；恰有两个目标时的 Pareto 轴语义也必须随配置保留。

成功完成但无可行解可保存“审计空结果”：保留运行谱系、配置、计数、诊断和完整评估明细，`best` 为 `null`、Pareto 为空。该情形不得以不可行候选、零值、模板或缓存填充最优/Pareto，也不得据此显示成功优化结论。

导入 1.4.0 文件时，读取器必须重新计算当前模型哈希并逐字段复验不可变配置、算法/随机性、计数、明细有限性及 `best`/Pareto 对同源评估集的可回查性。任一不匹配或无法复验时，快照仅作为隔离诊断，不得显示、恢复或导出；读取器不得以快照替代重新运行。通过复验的快照可恢复为当前产品自主结果，但仍不得标记为 Oracle/OptQuest 一致。

## 龙卷风结果快照

`results.tornado` 是 1.4.0 向后兼容的可选快照，保存产品自主龙卷风分位子集影响分析，不包含 Oracle Crystal Ball 黄金、Oracle 私有对象、`CB_DATA_`/`CB_*` 私有载荷、VBA 或 Oracle 分位/图形语义。缺失该字段的 1.4.0 文件仍然有效；旧版本迁移不会生成、猜测或回填龙卷风结果。

创建写入必须同时提供完成的 `tornadoResult` 和其完整来源仿真结果 `tornadoSourceResult`，并在写入前交叉验证：分析与来源的 `sourceRunId`、`modelHash`、来源结果/引擎版本、完整运行配置、完成试验数和计算错误数一致；来源模型身份与当前文档一致；目标 Forecast 与来源一致；所有来源 Assumption、目标和分析全局 `trialIndexes` 等长、0-based、严格递增且相互一致；每个低/高子集的 `retainedPosition` 与 `globalTrialIndex` 对应同一映射。来源运行必须完成全部请求试验、谱系完整，分析结果及其基准、影响、低/高统计、计数和索引映射必须有限且可审计。取消、失败、未完成、失效、来源不一致、无有效项目、非有限字段、重复/越界/非递增索引或伪造子集配对均不得写入。

快照保存 `analysisRunId`、`sourceRunId`、`modelHash`、创建时间、引擎/分析/来源结果版本、来源运行配置、目标、低/高分位配置、总/保留/错误试验计数、目标基准均值、完整全局 `trialIndexes`、按稳定排序的假设影响明细、每项低/高子集配对和诊断。解析器只验证这些已持久化字段的内部自洽性，因为快照不复制来源试验流；例如验证版本、运行标识、配置/目标一致性、有限值、计数、索引和子集配对、影响计算及稳定排序。解析通过不等于来源仿真或当前模型已验证。

当 `results.simulation` 与 `results.tornado` 同时存在时，解析阶段还必须交叉验证龙卷风来源与保存的仿真快照为同一运行：运行标识、模型哈希、引擎/来源结果版本、完整运行配置、完成/错误计数、目标、Assumption 数量及全局索引映射均一致。App 只能先恢复当前模型审计通过的 `results.simulation`，再恢复其同源的 `results.tornado`；任一快照不可复验、来源不一致、模型或分位配置失效时，龙卷风恢复显示和后续导出一并阻断，只显示中文诊断。该快照不能替代重新分析，更不能形成 Oracle RNG、逐试验输入、分位口径、Chart Bins 或 SVG/快照黄金。

## 版本迁移

- 1.0.0 使用 `workbook.cells` 保存活动工作表的单层单元格映射。
- 1.1.0 使用 `workbook.sheetCells` 保存所有工作表。
- 1.2.0 增加 `workbook.definedNames`、`workbook.mergedRanges` 和数组公式元数据。
- 1.3.0 增加 `model.correlations` 稀疏相关性定义。
- 1.4.0 增加可选 `results.simulation`、`results.scenario`、`results.optimization`、`results.tornado` 和 `results.predictor` 产品自主结果快照；其中 Predictor 快照由开放模型层按单序列或多元线性回归合同创建并解析校验。
- 读取器会把 1.0.0 的单元格放入原活动工作表，把 1.0.0、1.1.0 缺少的互操作结构初始化为空集合，并把 1.0.0 至 1.2.0 缺少的相关性初始化为空数组。旧版本迁移不会生成、猜测或回填任何 `results` 快照，包括 `results.predictor`；已有快照只有在当前版本显式提供且通过对应校验时才可保留。
- 导出器生成 1.4.0；无满足写入门禁的仿真、情景、优化、龙卷风或 Predictor 结果时分别省略对应字段，避免把空、取消、失败、错误或历史缓存伪装为快照。App 开放模型导出入口已传递通过校验的 Predictor 结果；报告和提取入口已消费 Predictor 结果合同，但仅允许输出当前有效且可重算的快照，不能用缺失、失效或缓存结果生成对应输出。

## 完整性计划

生产版本将增加模型内容哈希、创建者、签名、组织空间、依赖数据集和结果引用。安全签名不改变领域内容，便于国产密码算法适配。
