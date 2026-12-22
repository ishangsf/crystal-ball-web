# 正式功能矩阵

本矩阵是产品范围、实现状态和验收证据的唯一索引。状态含义：

- `已验证`：当前代码已有真实行为及自动化证据。
- `首轮完成`：主路径可执行，但生产规模、平台或边界覆盖尚未全部验收。
- `进行中`：部分行为已交付，退出条件尚未满足。
- `待开发`：纳入正式范围，当前没有可发布实现，界面不得开放执行入口。
- `只读受限`：仅提供兼容识别或迁移，不进入写回、执行或商业私有语义重现范围。

## 主线验收优先级

本矩阵的最高优先级是 Crystal Ball 核心计算与结果图形对标，完整调度和阶段限制见[目标限制与开发优先级](./TARGET_CONSTRAINTS.md)。只要启动计算后的算法口径、统计结果或图形语义存在高严重性偏差，阶段 2、阶段 4 和正式发布门禁均不得通过；平台、报告、部署和其他外围条目的“首轮完成”不构成核心对标完成的替代证据。核心条目必须同时提供数值黄金结果和图形结构/快照证据，且所有图形均来自当前真实运行结果。

“首轮完成”仅表示已有可执行主路径，不表示已达到 Crystal Ball 对标完成；核心条目在对标证据齐全前统一视为“进行中”。

**门禁更新（2026-08-25）**：修复 ANA-004 异步优化在 Node/jsdom 中不可观察的宏任务让出，改为跨运行时可观察的零延时定时器；专项 9 项、全量 190 个测试文件/1141 项测试、ESLint、TypeScript 和生产构建均通过。该修复只证明自主异步执行合同，不改变 Oracle OptQuest 或其他 Examples 黄金缺失时的阻塞状态。

## 当前主线与本批验收

本批 `CAL-007` 产品自主公式审计已通过：白名单解析、依赖图、跨表/数组/动态区域、MAXA、迭代重算和中文诊断均有回归证据；财务函数 `IRR` 已补齐有限现金流提取、多根局部 bracket 回退和按 `guess` 选根合同。标准公式差异、类型差异、缓存计算错误和循环诊断保持为零。Oracle 私有函数及其下游传播仍只读隔离、明确诊断，Oracle 私有函数黄金和目标环境人工基准仍阻塞，不得将自主公式合同或缓存值写成 Oracle parity。本批随后完成模型/工作簿导入—建模—运行—保存—重开闭环；ANA-003 已补齐产品侧全局试验索引/情景消费回归和 Toxic Waste 只读证据门禁，但 Oracle 情景输出黄金仍阻塞。Sales Projection 的 GFX-001/GFX-002/GFX-003 图形/输入阻塞保留；ANA-005 Predictor 自主算法、浏览器闭环和公开输入/数值证据已完成，但 UI/SVG/报告黄金仍阻塞，当前下一主线登记为 Oracle Predictor UI/报告/SVG 黄金采集及差异修复。

### 当前产品目录与图表谱系基线（2026-08-24）

- 面向用户的内置工作簿仅包含七个 GJB 5000B 模型：需求变更影响评估、软件研制进度风险、缺陷清零与测试质量、工作量与成本估算、配置基线完整性、技术评审与验证确认、质量目标与缺陷密度量化。新模型保留附件中“目标设置—项目策划模拟—阶段评审模拟—研制总结”四表结构，将需求评审缺陷密度、配置项缺陷密度和三方测试缺陷率绑定到真实可重算 Forecast；附件未给出的数值只作为可编辑初始基线。对应实现目录为 `src/fixtures.ts`，目录回归为 `tests/gjb5000b-built-in-models.test.ts`；不相干商业示例不得回到产品入口。
- Oracle Examples（含 `CB Predictor Examples`）仅作为本机隔离、只读对标输入；当前对标证据由 `artifacts/oracle-chart-trend-evidence-gate.json`、`artifacts/ana-005-oracle-predictor-evidence-gate.json`、`artifacts/ana-005-shampoo-public-api-release-gate.json`、`artifacts/ana-005-predictor-ui-report-svg-reflection-audit.json` 和 `artifacts/ana-003-oracle-example-evidence-gate.json` 记录。Predictor 公开 API 数值已双次复现，但 UI/BEST、报告字段、趋势 SVG/快照和跨系统谱系仍保持阻塞；产品自主结果不得升级为 Oracle parity。
- 图表页的运行身份必须是单一事实源：同一图表工作区只保留一个“运行结果谱系”区域；标题使用“当前运行结果”，随机种子只在谱系字段中出现。`tests/statistics-chart-regression.test.ts` 覆盖 Forecast/Statistics 视图的一致性与唯一性；该 UI 合同不替代 GFX-001~GFX-005 的 Oracle 数值/结构化图形黄金。

本批退出条件：`CAL-007` 产品自主公式审计命令通过，标准公式结果、类型、缓存错误、循环诊断和迭代收敛报告保持可追溯；Oracle 私有函数不得静默执行、解释、重建或伪装成兼容。本批验收命令：

```text
pnpm exec vitest run tests/cal-007-formula-audit.test.ts tests/formula-engine.test.ts tests/formula-engine-boundary-regression.test.ts tests/oracle-examples-validation.test.ts
```

该命令验证产品自主公式合同；Oracle 私有函数、下游依赖传播和目标环境人工黄金缺失时，`CAL-007` 不得标为 Oracle parity。

下一复验命令：

```text
pnpm exec vitest run tests/standard-xlsx.test.ts tests/model-object-inference.test.ts tests/open-model.test.ts tests/state-and-persistence.test.ts tests/open-model-simulation-results.test.ts tests/open-model-simulation-restore-ui.test.tsx tests/app.test.tsx
```

下一命令验证产品自主导入—建模—运行—保存—重开合同；Oracle 私有对象、私有函数和完整 Examples 运行黄金缺失时，模型/工作簿闭环仍不得标为 Oracle parity。`GFX-005` 与 `ANA-006` 已完成产品自洽消费者闭环，但各自 Oracle 逐试验/结果黄金仍保持阻塞。`MOD-003` 的 `RuntimeModel.sourceIdentity` 已纳入工作表身份、完整单元格值/公式/公式元数据、定义名称和对象结构；公式、非对象源单元格、跨表源单元格、定义名称或对象结构变化都会使旧仿真快照失效。该证据只证明产品快照谱系，不代表 Oracle parity。

## Examples 逐功能对比追踪

本节是 Oracle Examples 对比证据的索引。完整记录必须遵循[目标限制与开发优先级 §6.2](./TARGET_CONSTRAINTS.md)，并按“示例 × 功能 × 视图”填写输入、预期、实际、差异原因、修复方案和复验结果。`当前状态` 只能反映证据状态：图形缺陷未关闭时不得标记 `已验证`。

### 图形语义追踪条目

| 编号 | Crystal Ball 图形语义 | 参考定义/字段 | 当前状态 | 证据要求 | 退出条件 |
|---|---|---|---|---|---|
| GFX-001 | 频数/概率分箱 | 分箱边界、频数、频率/概率、密度、宽度、空/溢出箱、预测图默认 2.8σ 显示范围、默认 50 箱、显示/总试验数、当前/完整范围提取、轴标签和单位 | 进行中 | 五例 Oracle chart-source 均已 available；GJB 与 Cell Phone 另有 replay v1.1 `oracleChartContract` 同序列合同。Cell Phone values/四视图点位 exact，Statistics 仍差 1–15 ULP；真实 browser 五图 A/B exact，但相对 Oracle ratios 仅 `.782653/.830846/.829892/.803069/.799926`，状态 `strict-pixel-parity-different` | profile/crop 错配必须 fail closed；每个基准的产品真实运行、RNG、统计精度和 cross-renderer RGBA 分别验收，产品浏览器重复性或 chart-source available 均不等于 parity |
| GFX-002 | 累积/反向累积 | `P(X≤x)`、`P(X≥x)`、端点、百分位方向、单调性和游标读数 | 进行中 | 产品侧累计/反向累计端点、方向、显示裁剪下完整分母和图形结构已回归。Sales Projection 的旧 2.6σ/18 箱/993 显示分母仅保留为历史 product-derived 语义证据；当前 Oracle A/B 与同序列 renderer 已锁定 2.8σ、50 bins、full/displayed 1000/996、四视图 counts/rendered values，边界仅 scale-aware `<=8 ULP`。旧 renderer 仍明确 `productModelReplay=false`、`productRunId=null`、`browser RGBA=false`；新的 external-sequence replay 另有独立谱系，自主独立抽样 baseline 也已产生真实运行谱系 | Sales Projection Oracle Chart、公共输入/公式重放、external-sequence 回放和自主独立抽样产品运行已 available；自主结果与 Oracle 1000/1000 不同，相关性/RNG 与 browser RGBA 仍阻塞，不得标记产品 parity |
| GFX-003 | Statistics/Percentiles 表 | 有效/总试验数、均值、中位数、众数、样本方差/标准差、偏度、Pearson 峰度、变异系数、均值标准误、极值/极差、百分位命名/方向/精度和错误标记 | 进行中 | Oracle `GetForeStat`/`GetForePercent` 公开聚合字段和现有参考 trialValues 可复验；五例 Oracle Chart evidence 均已 available。Cell Phone counts/四视图值 exact，但边界只到 extraction precision，Statistics 仍有微小 binary64 差异 | 所有字段、样本口径、排序、精度和错误状态一致，至少两次固定输入复验一致；各 Examples 的产品真实运行绑定、输入/RNG、browser RGBA 和剩余 Oracle 绑定未闭合时保持待复验 |
| GFX-004 | 趋势中位数区间带 | 历史实际值、历史拟合值、未来期间的中位数、下/上确定性界限、带宽、期间顺序、可见期间标签、单位、图例与缺失诊断 | 进行中 | `src/App.tsx` 的独立 Predictor 趋势合同只消费当前 `PredictorResult`：历史实际值/拟合值、未来预测值/区间带和 Predictor 谱系；单序列及多元回归均可读取工作簿期间列，等距数值标签才推导未来期间，文本/非等距标签明确中文阻断；无期间、拟合长度不一致或无效区间时阻断渲染。Predictor 成功后自动进入趋势视图，再次打开预测器保留同一结果；已有蒙特卡洛结果时，趋势视图仍优先呈现当前 Predictor 的历史—拟合—预测连续轴，不让旧仿真趋势遮蔽 Predictor 谱系。`tests/statistics-chart-regression.test.ts` 覆盖 21 个历史+未来标签、区间带、中线、独立谱系、重开和仿真重置门禁；`tests/range-data.test.ts`、`tests/time-series.test.ts`、`tests/app.test.tsx` 覆盖期间读取与回归接线；`artifacts/oracle-chart-trend-evidence-gate.json` 表明五份 Oracle 公开参考均未提供 Trend/SVG 图形黄金，产品自主趋势不可标为 Oracle 一致 | 使用真实历史—拟合—预测连续时间轴与带状区间；不以逐次值折线替代；Oracle Predictor/Trend 结构断言+快照齐全前保持阻塞 |
| GFX-005 | 运行结果谱系 | `runId`、模型哈希、配置、种子、试验数、结果版本、失败状态，以及每个 `SimulationSeries` 的 0-based 全局 `trialIndexes` 映射状态 | 本批产品自洽闭环已完成（Oracle 逐试验黄金阻塞） | `tests/run-configuration-lineage.test.ts`、`tests/trial-index-consumer-contract.test.ts`、`tests/gfx-table-lineage.test.tsx`、`tests/gfx-005-ana-003-ana-006-lineage-consumer-gap.test.tsx` 已覆盖真实仿真、SVG、表格、报告和提取的谱系字段；情景结果新增 `matchingTrialPairs`，区分保留位置与全局试验号并在压缩错误时按保留位置消费；报告/CSV/XLSX/PDF 对无效映射返回中文诊断；Oracle 逐试验输入与图形黄金仍缺失 | 图形、表格、报告和提取只能声明当前真实 `runId` 下的全局试验对齐：映射必须与 `values` 等长、0-based、严格递增且落在 `completedTrials` 内；计算错误压缩值必须保留原始全局索引；缺失的旧结果只能按保留序列位置解释并显示诊断；无效/不一致映射不得伪装为全局对齐。产品自主合同已完成回归，但 Oracle RNG/逐试验输入/图形黄金缺失时保持阻塞 |

**GFX-001~GFX-003 产品前端审计更新（2026-08-25，2026-08-27 图形证据刷新）**：本轮产品前端/结构语义审计共 51 项（核心分箱、累积/反向累积、Statistics/Percentiles、谱系和图形门禁 49 项，空/未完成状态前端用例 2 项），全部通过。51 项仅证明产品自主 UI 与结构语义合同，不是 Oracle 数值或图形黄金；五例 Oracle Chart evidence 均已 available，chart-source `blockedCount=0`。Cell Phone 输入序列已闭合，其他基准仍按各自证据保留输入/相关性缺口；自主 RNG、产品真实 replay、Statistics 精度、同序列 browser RGBA/pixel parity 和剩余 Oracle 绑定未全部闭合，因此 GFX-001/002/003 总状态继续 `待复验`。

**GJB 缺陷密度 Oracle 图形/数值对标更新（2026-08-26）**：许可证恢复后的 Oracle 公共 DevKit A/B 运行已取得 3×1000 完整逐试验值、五个固定百分位、Statistics、完整/2.8σ 显示范围 50 箱，以及七类原生窗口。产品原生 PCG 与 Oracle RNG 仍不相同；但通过独立 `external-sequence` 回放，三个 Forecast 的逐试验值、P10/P25/P50/P75/P90、完整范围 50 箱顺序边界和计数已达到 IEEE-754 位级一致。产品五类兼容 PNG 两轮逐图 RGBA 自身一致，Oracle A/B 裁剪内容区也自身一致；跨渲染器严格 RGBA 仍未通过。按 Oracle 累计双轴实际宽度和纵向范围拆分兼容几何，并将左纵轴标题按 Oracle 字形掩码平移 5px 后，累计/反向累计精确像素比例由约 83.36%/83.11% 提升至 87.58%/87.47%，最终五类约为 86.16%、92.82%、91.59%、87.58%、87.47%。Statistics 剩余 ULP 差异和浏览器/Oracle 字体栅格差异继续 fail-closed，不能标记完整 Oracle parity。Sales Projection、Cell Phone 等其他基准的阻塞状态不因该局部证据解除。

**Cell Phone external-sequence replay v1.1 / `oracleChartContract` 边界（更新于 2026-08-28）**：公开 Trial Values 已绑定 `Model!D11`、`D12`、`D15` 各 1000 条；相同 D11/D12 外部序列下 D15 公式重放 1000/1000 exact，但自主 RNG stream 仍与 Oracle 不同。v1.1 新增两枚严格布局 profile：Cell Phone=`700×385`、GJB=`674×364`；v1.0 仍可解析但无布局 profile，profile/crop 错配必须 fail closed，普通自主仿真禁止夹带。Cell Phone 同序列 forecast values 与 50 箱频率/概率/累计/反向累计点位 exact；Statistics 仍差 1–15 ULP，p50 为 2 ULP。真实 browser 五图已完成 A/B，artifact SHA `3A4AA40A901C9A241994066260E1C60AC70C88FCFD85771B5B1217BB8CF6CE11`，五图产品 PNG 各自重复 exact；相对 Oracle 的 ratios 为 `.782653/.830846/.829892/.803069/.799926`，strict cross-renderer RGBA parity 仍为 `different`。运行时 `productionOracleDependency=false`，仅再生黄金证据需 Oracle。追踪材料新增 `scripts/build-cell-phone-product-browser-raster-evidence.ts`、对应 artifact 与测试。

#### GFX-004 普通 Simulation Trend 增量（2026-08-24）

普通 Simulation Trend 只消费显式 `SimulationSeries.trend` 和/或 `SimulationResult.timeSeries`。无 period labels/order 必须 fail-closed；试验顺序、Forecast 顺序和多个 Forecast 的聚合 P10/median/P90 不得冒充时间轴。单 Forecast 携带真实期间即可渲染；多序列只允许 period labels/order 完全一致且单位兼容，两种来源并存时期间、数值、单位和谱系元数据必须一致。SVG/界面继续携带 `data-result-origin=simulation`、`data-chart-contract=simulation-trend`、`data-evidence-provenance=product-derived`。该产品语义安全修复已实现，最终回归计数待确认；不得再把既有测试写成旧的双 Forecast 聚合趋势合同证据。

Predictor Trend 继续作为独立的历史实际值/历史拟合值/未来预测区间合同，不能与普通 Simulation Trend 混用。Inventory System 和 Critical Path 均只有一个 Forecast，但阻塞原因是没有显式 period trend evidence，而不是 Forecast 数量；两例 Oracle Trend SVG/快照黄金和产品像素 parity 均未取得，P0-4 继续 `blocked`，不得声明 Oracle parity。

**最新质量门禁（2026-08-25）**：全量回归 190 个测试文件、1141 项测试通过；ESLint、app/project tsc、server tsc、build 和 `check:deployment` 均通过，浏览器 5000/5000 次运行为 0 errors。构建仅有大于 500KB 的 chunk 警告；这些结果证明产品自主质量门禁，不解除 Inventory System/Critical Path 的 Oracle Trend SVG/快照与期间结构阻塞，也不解除 ANA-002 的 Oracle 逐试验输入/敏感性黄金阻塞。

**确定性范围增量（2026-08-21，状态复核于 2026-08-25）**：预测与假设结果视图现已支持基于当前真实试验序列的闭区间经验概率 `P(a≤X≤b)`；重复端点计入区间，分母只包含有限有效试验。成功、完整且 `runId`/模型哈希/`trialIndexes` 谱系通过门禁时，中文范围控件、命中数、有效试验分母和 SVG 区间带/双边界才会显示；失败、未完成、谱系缺失或映射异常时不渲染概率或标记，Statistics/Percentiles 表格模式保留区间数值但不伪造 SVG。`tests/deterministic-range-statistics-contract.test.ts`、`tests/deterministic-range-ui-contract.test.tsx`、`tests/deterministic-range-invalid-result-ui.test.tsx` 覆盖数值边界、真实运行属性、有限几何和失败门禁；2026-08-25 最新全量门禁为 190 个测试文件、1141 项测试通过。该增量证明产品自主 GFX-002/GFX-005 合同，不代表 Oracle 确定性控件、Chart Bins 或 SVG 黄金一致。

### 当前 Oracle 图形与逐试验输入阻断

五份公开参考的 Oracle Chart evidence 现全部 available，chart-source `blockedCount=0`。这只关闭 Oracle 图形来源缺口；产品真实模型/输入/RNG、同序列 browser RGBA/pixel parity、完整运行谱系和剩余 Oracle 绑定尚未建立，不能标记 Oracle parity，GFX-001~GFX-004 仍保持 `进行中`/`待复验`。

**Sales Projection Oracle Chart/同序列 renderer 增量（更新于 2026-08-28）**：Oracle baseline/repeat completed，1000 trial sequence、Statistics、full/displayed Chart Bins 精确重复；`82×37`、12 Forecast、目标 `F15`，频数 `1000/996`。七视图 `708×483`，chart raw A/B 仅 `y=85` 两像素不同，`top=98`、`708×385` clean crop 稳定，两表 full-window 逐字节相同。同序列 renderer 按 `2.8σ`、50 bins、四视图证明 counts/rendered values 一致；边界仅 scale-aware `<=8 ULP`。旧 renderer 保持 `productModelReplay=false`、`productRunId=null`、`browser RGBA=false`；external-sequence 回放已有独立谱系。最新自主独立抽样 baseline 以 12 个可见正态定义、1000/seed999/MC/same/below 无相关性运行两次并逐值重复，真实 run/model 为 `run-821a50c4d9f9d60f-0003`/`fnv1a64:0e3a9f53a1c4f5d8`，0 errors；与 Oracle F15 `0/1000` exact、最大绝对差 `8364048.42820384`，状态“有差异”。相关性/RNG 与浏览器像素 parity 仍阻塞，Oracle 不是生产依赖。

**ROI Oracle 图形轴与浏览器证据增量（更新于 2026-08-28）**：通用 OpenModel `oracleChartContract` 已支持 `xAxisTicks` 与 `frequencyAxisTicks`；ROI external-forecast-sequence 绑定 x `0.32..0.68`、步长 `0.04`，频数 `0..52`、步长 `4`。频率柱形/面积/轮廓、累计和反向累计五种分布图均支持可关闭的均值线与绘图区内有界标签框，统计量/百分位数表格隐藏。最终 in-app-browser A/B 工件 SHA 为 `3DCB6C5C41668C1831E150BC398A18234757E30A49E4DE81021AD5862EA66998`，五图自身重复稳定；相对 Oracle 的 column/area/outline/cumulative/reverse exact pixel ratios 为 `.7292978208232446/.7962909971384547/.7837662337662338/.803393499156211/.8015151515151515`，状态仍为 `strict-pixel-parity-different`。自主 IRR 当前仅 `147/1000` bit-exact；153 个受控候选最佳也仅 `246/1000`，因此未修改生产公式。Oracle 不是生产依赖，自主 IRR/RNG/相关性和像素 parity 继续阻塞。

**Inventory/Critical Path Oracle Chart A/B 增量（更新于 2026-08-28）**：两例均已完成公共 Trial Values、可见公式 exact replay、external-sequence OpenModel、真实浏览器五图 A/B 和自主无相关性 A/B 产品运行；五图各自 A/B 重复 exact，但与 Oracle 均为 `strict-pixel-parity-different`。Critical Path 自主 U4 与 Oracle 为 `521/1000` exact；Inventory 自主 P6 与 Oracle为 `0/1000` exact。两例自主运行自身均逐值重复，差异状态均为 `有差异（RNG/CORR）`。相关性/抽样顺序、多期间 Trend、pixel 和 full Oracle parity 仍未关闭；生产不依赖 Oracle。

**Inventory 正式谱系/像素合同**：52 个假设 `G11:G62` 与 `P6` 的输入证据 SHA `F70EA9086BDAFD1F6074631323218C29CC0C748D569425B5C283375F5A5A7A7A`，A/B 联合 SHA `61A58AEF2320C4BDCD60287016D4F5CD9E60E931376AA56423B0445CF114377D`；公开对象合同确认 52 个假设均为 `Poisson(λ=100)`，CBCOMDevKit 枚举值为 `2`，`H/J/L` 仅为可见计算列，禁止排序推断三角分布。可见 `P11:P62→P6` 重放 1000/1000 `Object.is` exact。external replay SHA `E4B2DE90C06D752D56E873DD92685B8C74DC16470B553731AA34BAFE1108864D`，run/model 为 `run-b83bc1ddd4da6cd5-0002`/`fnv1a64:f167d2d41d2ba0de`，profile `654×362`。自主比较 SHA `1D56AB2B5AE464C656228F32F1A5128A8F7E56C14501515E63CECDB722A6C816`，run/repeat 为 `run-b83bc0ddd4da6b22-0003`/`run-b83bbbddd4da62a3-0004`，1000/1000、0 errors、自身逐值重复；与 Oracle P6 为 `0/1000` exact、最大绝对差 `21378.799999999992`、最大 ULP `6367739128892620`。browser SHA `4EAAA62B05791BD985A10E90B1A97E30918A7D429A579F42FA7FD47064A4D3B2`；五图 ratios 为 `.778963285856692/.835288999273489/.828294220014530/.793392130028554/.792036257962052`。频率、累计与反向累计均显示线+有界白底蓝边框+文本的均值标记；状态仍为有差异，非 RNG/CORR/pixel/full parity。

**Critical Path 正式谱系/像素合同**：A/B 输入 SHA `0033A8A1011536783E82611746B9B0D502E7F97A4F7D90945B71A659E1E2B336`；U4 exact sequence SHA `186B4FDE22278CED39918E5AEDF587FB2F7FC72ADCB4347B2D8C40E4F959249A`；replay SHA `F4508C34CDA7C9A545A3E9A08FA32B23DFAE4CDFDCC164356DA6F47D4F9F1AC9`、run/model `run-82a880a3e6472958-0002`/`fnv1a64:5fcb1e7cec9c4df0`；browser SHA `17C50E72AAE1DA0DB1ED21FF72641DD504D322DD2E530E7B3D808103E3FEA174`。自主基线 SHA `B32D1A5ED72809CA87FB528E237C87BC1E85FF98C2C6F4EBBBEB02295A150159`，run/repeat `run-82a881a3e6472b0b-0003`/`run-82a886a3e647338a-0004`，20×1000 假设流与 U4 A/B 重复、0 errors；Oracle U4 `521/1000` exact、479 不同。五图 ratios 为 `.6916831755814806/.7007594100814439/.8477181011079317/.8061633281972265/.8071098393132291`。频率、累计与反向累计均显示可选均值线、有界白蓝框及“平均值/均值”文本，并自动左右放置；状态仍为有差异，非 RNG/CORR/pixel/full parity。

**Cell Phone Oracle 图形证据增量（2026-08-27）**：`artifacts/crystal-ball-cell-phone-graphical-reference-a.json` 与 `artifacts/crystal-ball-cell-phone-graphical-reference-b.json` 绑定同源 `Model!D15`、1000 次、seed `999`、Monte Carlo、同随机数和 `below`；trial 序列、Statistics、完整/显示 50 bins 逐字段一致，频数为 1000/980。`artifacts/cell-phone-oracle-chart-golden.json` 的 7 个 A/B 内容裁剪均逐字节相同。`artifacts/cell-phone-oracle-sequence-renderer-conformance.json` 已修复并锁定自动显示范围右端点排除语义：`980 displayed / 19 below / 1 above`，50 箱频数逐箱一致，边界与 Oracle 十进制导出误差 `<=1e-12`，四类视图使用完整 1000 分母；完整范围与确定性区间仍为闭区间。该回放不证明自主 RNG 或浏览器 RGBA parity，产品 SVG 也不得冒充 Oracle。其余四个 Example 状态不变。

历史 `GetAssumData` 调查对 Cell Phone `Model!D11`、`Model!D12` 各取得 0 个值并有 1000 个错误；该 API 路径失败仍保留为历史事实，但后续受支持的公开 `ExtractDataND Trial Values` 已取得 D11/D12/D15 各 1000 条，关闭了 Cell Phone 输入序列与同序列公式重放缺口。Cell Phone 剩余阻塞仅为自主 RNG stream、Statistics 微小 binary64 差异与 browser RGBA pixel parity。Sales Projection 也已通过公开 `ExtractDataND Trial Values` 关闭 D4:D15+F15 输入与公式重放缺口，并已建立双次可重复的自主无相关性产品运行；该运行与 Oracle F15 为 `0/1000` exact，当前阻塞转为 Oracle RNG/相关性合同、完整统计差异归因和 browser RGBA parity。

**最新回归与 Cell Phone 谱系（2026-08-28 合同刷新）**：当前全量回归为 265 个测试文件、1527 项测试通过。`artifacts/product-cell-phone-comparison.json` 的当前产品运行标识为 `run-cbbe27710dfb9276-0001`，模型哈希为 `fnv1a64:dcc3a7d672fc334b`；该标识已与 Cell Phone 源文件 SHA-256、公开参考、GFX 证据、产品 SVG 和 comparison manifest 交叉绑定。Cell Phone 输入序列、同序列公式重放与 Oracle Chart evidence 均已闭合；真实 browser 五图产品 A/B 也已逐字节重复，但与 Oracle 的 exact pixel ratios 仍为 `.782653/.830846/.829892/.803069/.799926`。剩余为自主 RNG stream、Statistics 微小 binary64 差异和 cross-renderer RGBA parity，因此状态仍为 `有差异（阻塞）`。

所有当前图形、敏感性、报告和提取证据必须绑定本次真实运行的 `runId`、模型哈希、运行配置、结果版本和诊断。静态演示、截图、缓存统计、预置 JSON、产品派生 Chart Bins/SVG 或“看起来一致”不得替代 Oracle 参考证据。

**Oracle Examples 阻塞与下一主线（2026-08-28 刷新）**：Sales Projection 图形、公共输入、公式 exact、external-sequence 与自主无相关性产品基线均已取得；自主 A/B 自身逐值重复，但与 Oracle F15 `0/1000` exact，因此 Oracle RNG/相关性和 browser RGBA 仍 blocked。Shampoo Predictor UI/BEST、报告、趋势 A/B 与 fixed-Holt exact 回放已取得；下一主线是公开 RNG/相关性合同、自动 optimizer、像素和其余 Examples 差异，仍不得标记 Oracle parity。

#### P0-2/P0-3 官方提取与情景表面审计（2026-08-24）

- **Extract Data 语义与安全门禁**：Oracle 官方 Extract Data 将 `Statistics`、`Percentiles`、`Chart Bins` 列为提取类别；`Chart Bins` 与 `Trial Values` 是向工作表输出结果的 worksheet extraction，具有写入副作用。公开托管 API 提供 `GetForeData`、`GetForeStat`、`GetForePercent`，未提供直接读取 Chart Bins 或 SVG 的 typed read-only surface。`ExtractDataND(cbExtChartBins=7)` 仅为 export-command-only 表面；批准隔离目标工作簿、精确写入范围、进程清理和源文件不写回合同前禁止执行。
- **Sales Projection 证据谱系**：`artifacts/sales-projection-output-sequence-gfx-evidence.json` 必须保持 `evidenceProvenance=product-derived`；四个产品生成 SVG 必须保持 `data-evidence-provenance=product-derived`。这些字段与 `productModelReplay=false`、`productRunId=null` 共同证明旧 2.6σ/18 分箱及 SVG 是历史产品派生解释，不是 Oracle 黄金。当前 Oracle Chart、公共 Trial Values、公式重放、新的 external-sequence replay 及自主无相关性真实运行均已 available；自主运行与 Oracle 逐值全部不同，相关性/RNG 合同、完整统计差异归因和 browser RGBA 对比继续缺失，GFX-001~003 保持 `blocked`。
- **Toxic Waste Scenario 合同**：官方可见合同为 4 个假设、1 个 `Risk Assessment` Forecast、95–100 百分位范围、最多 1000 次试验；文档示例输出 51 行（含两个端点），按目标 Forecast 升序排列。51 行仅是官方示例语义，不是已采集行值。`Paste Selected Scenario` 或向源/目标工作簿粘贴结果均属于写操作并禁止执行；公开表面没有返回情景结果或匹配全局试验索引的 typed read-only API。官方行值、Oracle RNG/逐试验输入、匹配索引、Statistics/Percentiles、Chart Bins、SVG/图形黄金仍缺失，ANA-003 保持 `blocked/oracle-scenario-output-golden-missing`。
- **Toxic Waste 只读证据（2026-08-25）**：`artifacts/ana-003-toxic-waste-oracle-scenario-evidence.json` 绑定 `Toxic Waste Site.xlsx`（SHA-256 `86b5a629aa784b47a18de41f9e0a4a3ecd5e4251807938f54683999bba74be0`，实际文件长度 47131），确认可见工作表 `Description`/`Model`、`Model!C9` `Risk Assessment` 及公式 `=Concentration*Volume*CPF/(Body_Weight*Conv_Factor)`，并记录 Body Weight/Volume 为 variability、Concentration/CPF 为 uncertainty。审计以只读、禁宏、禁外链、不写回、不读取/解释/导入私有载荷完成；`tests/ana-003-toxic-waste-oracle-scenario-evidence.test.ts` 3 项通过。该工件仍为 `blocked/oracle-scenario-output-golden-missing`：没有公开情景结果、逐试验配对/索引、RNG/抽样、Statistics/Percentiles、Chart Bins 或 SVG 黄金，不得将产品自主情景结果升级为 Oracle parity。

### V1 Examples 对比记录模板

| 记录 ID | 示例输入（文件/表/区域/参数/种子） | 功能/视图 | 预期（Crystal Ball） | 实际（本产品/提交/runId） | 差异原因 | 修复方案/缺陷 | 复验（命令/日期/证据） | 状态 |
|---|---|---|---|---|---|---|---|---|
| `EX-CELL-PHONE-GFX-001` | `C:\Program Files\Oracle\Crystal Ball\Examples\Cell Phone.xlsx`；`Model!D11/D12/D15`；各 1000 Trial Values；seed 999；Monte Carlo；Crystal Ball 11.1.4323.0；SHA-256 `125D43557E4F6901C67B74A49662ACFDF523D535164C79636C9C9719E14E1610` | GFX-001/GFX-002/GFX-003 | 受支持公开 `ExtractDataND Trial Values` 已取得 D11/D12/D15 各 1000 条；同一 D11/D12 external sequence 下 D15 公式重放 1000/1000 exact。Oracle Chart `[min,max)`、50 箱、`980/19/1` 已绑定 | replay v1.1 profile=`700×385`；forecast values 与四视图点位 exact，Statistics 差 1–15 ULP、p50 2 ULP；真实 browser 五图 A/B exact | 产品 browser artifact SHA `3A4AA40A...6CE11`，五图相对 Oracle ratios `.782653/.830846/.829892/.803069/.799926`，均为 different；自主 RNG 与 strict RGBA 仍阻塞 | 保持无 Oracle 运行时依赖；按字体、坐标轴、抗锯齿、边距和图元布局继续归因像素差异 | 历史 `GetAssumData` 失败仅作 API 路径记录，不得恢复为输入缺失门禁 | 有差异（产品 A/B 可重复；跨渲染器像素/RNG 未对齐） |
| `EX-SALES-PROJECTION-GFX-002` | `C:\Program Files\Oracle\Crystal Ball\Examples\Sales Projection.xlsx`；`Model!F15`；1000 次；seed `999`；Monte Carlo；Crystal Ball `11.1.4323.0`；SHA-256 `D8FDE790846EB3B651BD8C19BEC20CA8E826F5B7C4D3F4F9A9F768472765734E` | GFX-001/GFX-002/GFX-003/GFX-005 | Oracle baseline/repeat 与公共 A/B Trial Values 已稳定；D4:D15+F15 公式重放 1000/1000 `Object.is` exact、`maxAbs=0` | external-sequence replay SHA `F748C4...D78`；自主无相关性 A/B 为 `run-821a50c4d9f9d60f-0003`/`run-821a4dc4d9f9d0f6-0004`、`modelHash=fnv1a64:0e3a9f53a1c4f5d8`，1000/1000 完成、0 errors、自身逐值重复，但对 Oracle F15 `0/1000` exact、maxAbs `8364048.42820384` | 自主运行已建立；差异归入 `RNG/CORR`，完整统计归因与 browser RGBA 未闭合 | 取得相关性系数/分组/顺序及 Oracle RNG/抽样合同，以同配置双次复验，再执行同尺寸 browser RGBA 对比 | `oracleParityClaimed=false`、`productionOracleDependency=false`；Q-002 保持 blocked | 有差异（RNG/CORR） |
| `EX-ROI-GFX-003` | `C:\Program Files\Oracle\Crystal Ball\Examples\Return on Investment.xlsx`；`ROI Model!D15`；1000 次；seed `999`；Monte Carlo；same；below；SHA-256 `A4A0997608A7EE4AEF3913191D32454C25561A7372B62D9DDD8AE0C1C4DAE398` | CAL-007、GFX-001/GFX-002/GFX-003 | external-forecast-sequence 与 Oracle 图形黄金已绑定；通用合同明确 x `0.32..0.68/.04`、频数 `0..52/4` | 五种分布图启用时均显示均值线和有界标签，统计/百分位表隐藏；最终 browser A/B SHA `3DCB6C5C...6998`，五图自身重复稳定，Oracle 比较保持 `strict-pixel-parity-different` | 公式仅 `147/1000` bit-exact，153 候选最佳 `246/1000`；RNG/相关性和跨渲染器像素仍阻塞 | 保持生产公式不变，取得公开 IRR 聚合/舍入及 RNG/相关性合同后继续对标 | Oracle 非生产依赖；不得声明自主 IRR 或像素 parity | 有差异（轴/均值和产品 A/B 已交付，IRR/跨渲染器像素阻塞） |
| `EX-INVENTORY-GFX-004` | `C:\Program Files\Oracle\Crystal Ball\Examples\Inventory System.xlsx`；52 assumptions `Model!G11:G62` + Forecast `Model!P6`；1000/999/MC/below；SHA-256 `4693266336B77BC99C2DAEDDFBCB8608EDF7AC951842470BA3915F2571986B83` | GFX-001/GFX-002/GFX-003/GFX-004 | Trial Values A/B、`P11:P62→P6` exact、Poisson external-sequence run/model、browser 五图 A/B 与自主产品 A/B 已取得；公开 `Poisson=2`、`λ=100`、`572/572` 分位比较继续有效，H/J/L 不是分布参数 | 自主 run/repeat `run-b83bc0ddd4da6b22-0003`/`run-b83bbbddd4da62a3-0004`、model `fnv1a64:f167d2d41d2ba0de`、1000/1000、0 errors；对 Oracle P6 `0/1000` exact、maxAbs `21378.799999999992`；654×362 browser 自身重复但 Oracle pixel ratios `.7790/.8353/.8283/.7934/.7920` | 自主运行已建立；Oracle RNG、相关性/抽样顺序、pixel/full parity、多期间 Trend blocked | 取得公开 RNG/相关性并分别关闭像素与 Trend 差异 | `oracleParityClaimed=false`、`productionOracleDependency=false` | 有差异（RNG/CORR） |
| `EX-LOAN-PROCESS-GFX` | `C:\Program Files\Oracle\Crystal Ball\Examples\Loan Process.xlsx`；SHA-256 `6505C0B26C66515BDD97123CA9A5D3AFBB018A246660FD9336034A7CD1955F19`；5 assumptions `Model!C14/C16/C18/C20/C24` + Forecast `Model!C26`；1000/999/MC/same/below | CAL-007、GFX-001/GFX-002/GFX-003/GFX-005 | Trial/formula/external 均 1000/1000 exact；replay SHA `89DCF944...A26B92`；外置 certainty `-∞/96`=`71.41%` | `841×406` contentLayout 固定 header/title/axes/hours/legend，频数柱为 3D 且恢复均值方块；`includeMaximum=[false,true]` 未决，`chartCompatibility=partial` | browser SHA `9219A964...758473A`，五图 A/B 可重复；ratios `.733697/.774002/.799087/.798595/.786364`，`strict-pixel-parity-different` | 用公开上边界样本/官方规则唯一化端点；继续关闭布局、刻度、标题、3D 几何和样式差异 | 3D column 相对平面 strict-pixel 有 tradeoff；禁止私有 payload、VBA/写回或 parity；生产无 Oracle 依赖 | 有差异（内容合同已交付，endpoint/RNG/CORR/pixel 阻塞） |
| `EX-CRITICAL-PATH-GFX-004` | `Critical Path.xlsx`；`Model!N4:N23+U4`；1000/999/MC/same/below；SHA `A8CE...66E04` | GFX-001/GFX-002/GFX-003/GFX-004 | Trial Values A/B、U4 公式 1000/1000 exact、external-sequence run/model、browser 五图 A/B、自主产品 A/B 已取得 | 自主 run/repeat `run-82a881a3e6472b0b-0003`/`run-82a886a3e647338a-0004`、model `fnv1a64:5fcb1e7cec9c4df0`、1000/1000、0 errors；对 Oracle U4 `521/1000` exact、479 不同、maxAbs 1；browser 自身重复但 Oracle pixel ratios `.6917/.7008/.8477/.8062/.8071` | 自主运行已建立；Oracle RNG、相关性/抽样顺序、pixel parity、多期间 Trend blocked | 取得公开 RNG/相关性合同，以同配置双次复验并关闭非刻意像素差异 | `oracleParityClaimed=false`、`productionOracleDependency=false` | 有差异（RNG/CORR） |
| `EX-TOXIC-WASTE-ANA-007` | `C:\Program Files\Oracle\Crystal Ball\Examples\Toxic Waste Site.xlsx`；SHA-256 `86b5a629aa784b47a18de41f9e0a4a3ecd5e4251807938f54683999bbaa74be0`；可见假设候选 `Model!C4:C7`；建议二维配置外层 100、内层 1000（种子需官方确认） | ANA-007/GFX-001/GFX-003/GFX-005 | Oracle 官方二维分组、RNG/逐试验输入、外层均值、内外层 Statistics/Chart Bins、运行谱系及 SVG/快照黄金尚未取得 | 只读识别已从可见参数行识别 C4/C5 Normal、C6 Triangular、C7 三参数 Lognormal 候选并保留参数来源；所有候选仍需人工确认。`artifacts/toxic-waste-2d-input-contract.json` 固定可见公式、参数来源、建议分组与黄金缺口；产品 `src/engine/twoDimensional.ts` 与 `src/App.tsx` 已实现真实二维计算及中文配置/结果视图，`tests/two-dimensional.test.ts`、`tests/two-dimensional-ui.test.tsx` 已回归固定种子、分组门禁、错误传播、双层统计/直方图、运行谱系和空状态门禁；尚未把该 Example 转成可执行开放模型或生成同配置产品 `runId` | `INPUT/ALG/STAT/BIN/LINEAGE` 阻塞：可见参数候选不证明 Oracle 二维分组、逐试验流、RNG、抽样顺序、统计与图形语义；C9 仍为未解析候选，禁止从 `CB_DATA_` 补全 | 在只读、禁宏、禁外链、不解释私有载荷条件下取得受支持的官方合同；逐对象人工确认后建立开放模型，按同配置运行并逐项对比内外层结果、统计、Chart Bins、SVG 和谱系 | 当前仅可验收产品自主合同；Oracle 黄金与至少两次固定配置复验缺失，不得宣称 Oracle parity | 待 Oracle 黄金验证 |
| `EX-PREDICTOR-BAKERY-GFX-004` | `CB Predictor Examples\Bakery.xlsx`；SHA-256 `C81DA7B73E9D70EDB73E8AB05DD02101A0A2CD1C111376770792677A42F4EDB2`；周销量 `Operations!B40:E213`（173 行）、现金流 `Cash Flow!C36:AP36`（40 期）、工资回归 `Labor Costs!B13:F50`（37 行） | ANA-005/GFX-004 | Oracle Predictor 方法、参数、拟合值、预测值、误差指标及图形黄金结果尚未采集 | `artifacts/predictor-examples-input-contract.json` 已用公开可见单元格运行自主基线：3 个周销量序列、月度现金流以及工资对 3 个驱动变量的真实多元线性回归；工资回归 R² `0.912748345273818`；`scripts/build-predictor-examples-evidence.ts` 对 3 条周销量序列分别保留 `SARIMA(1,0,0)(1,0,0)[52]` 与 `SARIMA(1,0,0)(1,0,1)[52]`、8 期、95% 区间自主基线。当前公开样本下 Q=1 预测与 Q=0 相同，只能说明该条件拟合没有产生可辨识的季节 MA 贡献，不构成算法优劣或 Oracle 结果结论 | `ALG/STAT/TREND/LINEAGE`：Oracle Predictor 方法选择、参数、预测区间和独立运行谱系未对标；尚未取得 Oracle 季节 MA 系数或足以判定 Q=1 口径的黄金输出，高阶 ARIMA、季节差分/季节 MA 更高阶仍不支持 | 采集 Oracle Predictor 结构化结果；按相同输入、方法和期间复跑，核对方法选择、预测区间与趋势图差异；补充可辨识季节 MA 的独立理论/真实数据基准 | `pnpm exec tsx scripts/build-predictor-examples-evidence.ts` 可复验 Q=0/Q=1 产品基线；两者均不得作为 Oracle 数值或图形黄金结果 | 待对标 |
| `EX-PREDICTOR-SHAMPOO-GFX-002` | `CB Predictor Examples\Shampoo Sales.xlsx`；SHA-256 `3D5ECF001BA6703EB73FCEBE82DA67C07495EE1C1FDEF5772AC938E2F91E1FFD`；`Model!B3:C42`（39 周） | ANA-005/GFX-002/GFX-003/GFX-004 | Oracle UI 自动 BEST、两次原生报告和 `546×326` 趋势图 A/B 已取得；自动 BEST 为二次指数平滑 | `artifacts/ana-005-shampoo-oracle-ui-auto-comparison.json` 与 raster comparison；产品 Holt 的 RMSE 与 12 期 value/lower/upper 在 `0.001` 工程容差内匹配 | 非逐值 exact；产品 raster=`different-not-pixel-identical`；Custom ARIMA 参数估计、自主 RNG/相关性和完整 parity 未关闭 | 关闭像素、自动估计合同与剩余谱系差异 | `productionOracleDependency=false`，不得声明 Oracle/full/pixel parity | 待复验（UI/报告/趋势证据 available） |
| `EX-PREDICTOR-TOLEDO-GFX-004` | `CB Predictor Examples\Toledo Gas.xlsm`；SHA-256 `55A46E4E0350EE2C52CA3DAFC2973F77F0FD51D32977FAD79516B3B43B55962A`；`Model!B4:F64`（60 月）；VBA 仅识别不读取/不执行 | ANA-005/GFX-004/GFX-005 | Oracle Predictor/ARIMA/回归的系数、独立变量选择、方法、预测值、区间带和图形数值黄金结果尚未采集 | 同一 `partial-not-oracle-parity` 证据已运行用量对 Occupancy Permits、温度和气价的真实 OLS 与独立变量预测；R² `0.849816026062864`，生成 12 期预测；独立变量当前分别选择 `linear-trend`、`seasonal-naive`、`naive`；产品新增受限显式季节 ARIMA `SARIMA(1,0,0)(1,0,0)[s]`，含中文诊断、拟合/预测/区间并已接通 UI，属于自主算法增量 | `ALG/STAT/TREND/LINEAGE`：Oracle 自动选择、变量筛选/变换/异常值口径、独立 Predictor `runId` 和结构化数值/图形结果未对标；高阶 ARIMA、季节差分/季节 MA 仍不支持 | 取得 Oracle 结构化输出后逐项核对 ARIMA/回归系数、独立变量选择、方法、误差、预测区间与趋势图，并补浏览器端到端运行谱系；记录自主季节 ARIMA 与 Oracle 的差异 | VBA 宏未读取或执行；季节 ARIMA 增量不构成 Oracle 对标通过；Oracle 数值黄金与图形结构/截图仍缺失 | 待对标 |
| `EX-FUTURA-OPTQUEST-GFX-005` | `C:\Program Files\Oracle\Crystal Ball\Examples\Futura with OptQuest.xlsx`；SHA-256 `a07ac9f5f4c7dd6817065e2b05129f46148b1afe47ea14cf86f91174f64b4481`；可见 `Description`/`Model`；VBA 不存在；私有 `CB_DATA_` 不读取 | ANA-004/GFX-005；OptQuest 运行、最优结果、Pareto 与空/错误状态 | 只读证据：26/26 个可见公式匹配，5 个对象引用、1 个相关性引用、兼容识别器统计 4 个 `CB_DATA_` 数据块；另有只读清单统计 8 个 `CB_Block*` 定义名元数据条目，两种计数不可混用；Oracle OptQuest 运行、策略、停止条件、数值最优解、二目标 Pareto 点/轴语义和 SVG/快照均未采集 | 产品仅有自主确定性网格搜索与独立 `optimizationRunId` 谱系；不得把产品最优解、Pareto 或静态值标成 Oracle 结果。尚未绑定 Futura 的真实产品运行 | `INPUT/ALG/STAT/LINEAGE/RENDER` 阻塞：未运行 Oracle OptQuest；私有块不读取、不解释或重建，相关性引用仅登记，不能由此推断变量/目标/约束/停止条件 | 获得授权且确认公开结果读取无写回源文件副作用后，按固定文件哈希/版本/模型/目标约束/停止条件采集公开运行状态、评估/可行计数、最优解、二目标 Pareto 点和轴语义、错误/取消及图形结构；再绑定产品同配置真实运行 | 公开 Oracle 结果与产品同配置分别至少复验两次；数值、Pareto、运行谱系、错误/取消和图形结构黄金齐全且差异关闭前，不得变更为 Oracle 已验证 | 自主实现/待 Oracle 黄金验证 |

### Predictor 示例对标执行合同

**Sales Projection 公共相关性探针边界（2026-08-28）**：`artifacts/crystal-ball-public-correlation-sales-projection.json` 和 `artifacts/sales-projection-input-contract-investigation.json` 证明公开 `GetCorrelationByRef`/`GetCorrelation` 已在安全只读条件下执行；78 个重复假设对与 144 个矩阵调用均返回原始状态 `2`，`EnumCorrelation` 返回 `0` 且输出为 `null`。由于公开表面未提供这些返回值的系数/相关性语义，不得解释为零相关、变量独立或 Oracle parity。私有 `CBCR_*` 只保留计数，禁止解析；公共逐试验流、公式重放和自主无相关性产品基线已取得，但该基线与 Oracle F15 `0/1000` exact，Q-002 仍须等待受支持的相关性导出及 Oracle RNG/抽样顺序合同后才可恢复。

**ROI 公共单变量、相关性与自主 IRR 边界（更新于 2026-08-28）**：25 个可见候选行的 `275/275` 公开边际分位比较仍有效；相关性返回码仍无公开系数语义，RNG/抽样顺序未知。产品可恢复公开 D15 external-forecast-sequence 并渲染绑定轴合同，但这不是自主 RNG run。`artifacts/roi-irr-numeric-parity-analysis.json` 比较 153 个 IRR 迭代/舍入候选：当前公式为 `147/1000` bit-exact，最佳候选仅 `246/1000`，状态 `no-candidate-bit-exact`、`productionChangeAllowed=false`；不得把候选探针移入生产或宣称 Oracle parity。

**Inventory/Critical Path 公共输入探针边界（更新于 2026-08-28）**：Inventory 与 Critical Path 的历史输入缺口均已由公共 Trial Values A/B 替代，且两例均已完成可见公式 exact、external-sequence run、browser A/B 和自主无相关性真实 run。Critical Path 自主 U4 为 `521/1000` 逐值 exact；Inventory 按已确认的 52×`Poisson(λ=100)` 合同运行，自主 P6 为 `0/1000` exact。external-sequence 与自主运行必须分层解释；相关性、Oracle RNG/抽样顺序、pixel/full parity 和多期间 Trend 仍 blocked。

**Shampoo Sales UI 自动预测与图形对标更新（2026-08-27）**：本机只读 Oracle UI 已采集自动 BEST（二次指数平滑）、`alpha/beta`、RMSE、12 期预测/2.5%–97.5% 区间、`A1:J91` 原生报告以及 `546×326` 原生图形。自主自动模式现选择 Holt 双指数；补偿求和后的 RMSE 为 `8738.807257320806`、绝对差为 0，12 期 value/lower/upper 最大绝对差约 `0.0003647/0.0004365/0.0002928`。这是 `0.001` 工程容差内的自主对齐，不是 Oracle parity。GFX-004 产品 SVG 已对齐原生画布比例、数值轴、Excel 日期刻度、逐期区间线和五类图例，并生成同尺寸产品栅格及差异图。第二次独立 Oracle UI 固定配置运行及原生报告已完成；除 F2 创建时间外，两份报告的预测、区间、统计、排序和参数 binary64 值逐值完全一致，内嵌 `546×326` PNG 逐字节一致。Oracle 自身重复性门禁已关闭，但产品/Oracle 栅格状态继续为 `different-not-pixel-identical`；自动 ARIMA/SARIMA 的隐藏 objective/trajectory/stopping 合同、Toledo 黄金及剩余图形差异继续阻塞，产品运行时不依赖 Oracle。

**Bakery Operations UI、参数与图形对标更新（2026-08-27）**：只读 Oracle UI 已取得 `Operations!B40:E213` 三序列的自动 BEST、12 期预测/区间、`A1:J299` 原生报告和三张 `546×326` 图形；公开 Predictor.Net 内存运行又对 10 个产品候选规格各做两次精确复验，锁定 BIC、参数、拟合/残差和区间黄金，见 `artifacts/ana-005-bakery-predictor-net-parameter-golden.json`。产品已修复 ARIMA(0,1,1) 当前期残差前视泄漏，Automatic ARIMA 现先按 BIC 选择家族代表，再按样本内 RMSE 与其他方法比较；French、Italian、Pizza 的最终规格均与 Oracle 一致。方法比较 UI、HTML 报告和 CSV 提取会输出家族代表、CSS/零初始残差口径、参数及 AIC/AICc/BIC。产品 RMSE `176.787882945524`、`398.87419328722`、`2.07939711373959` 仍未对齐 Oracle `175.13719384051635`、`356.02216052837963`、`1.7762867477127189`，根因登记为自主 CSS 零初始残差/有效样本口径与 Oracle 无条件状态估计不同。当前状态为 `matched-method-selection-numeric-results-different`；点值、区间和产品栅格仍不得宣称 Oracle parity，产品运行时不依赖 Oracle。

**Shampoo Sales 权威状态更新（2026-08-27）**：公开 API Custom ARIMA 数值参考继续保留；`artifacts/ana-005-shampoo-oracle-ui-auto-comparison.json` 与 raster comparison 已进一步取得 Oracle UI 自动 BEST、原生报告和 `546×326` 趋势图 A/B 可复验证据。产品 Holt 与 Oracle 二次指数平滑的 RMSE/12 期预测及区间仅在 `0.001` 工程容差内匹配，不是逐值 exact；产品 raster 仍 `different-not-pixel-identical`。因此 UI/BEST/报告/趋势证据来源已 available，但 ANA-005/GFX-004 仍为 `partial-not-oracle-parity`，自主 RNG、相关性、像素和全 parity 不得宣称通过；生产不依赖 Oracle。

**Shampoo fixed-Holt 回放增量（2026-08-27）**：通用 `holtParameters` 只接受显式 `method='holt'`；结果以 `holtModel=fixed/fixed-parameters` 区分自主 `estimated/least-squares`。公开 `alpha=0.4369104502259221`、`beta=0.015059409770449159` 在 `artifacts/shampoo-sales-oracle-fixed-holt-replay.cbw.json` 中使 RMSE 与 12 期 value/lower/upper 对绑定输入/配置达到 `Object.is` binary64 exact；构建器为 `scripts/build-shampoo-fixed-holt-oracle-replay-model.ts`。期间标签绑定可见 `Model!B4:B42` 周度 Excel serials 与 `periodLabelRange`。这不提升自动模式：自动 Holt 仍为工程容差，隐藏 optimizer、像素、完整 Predictor、RNG/相关性 parity 继续阻塞，`productionOracleDependency=false`。

**Shampoo fixed-Holt 栅格对标增量**：replay SHA `8588B8AC...F6E4B9`；`546×326` `report-2d` 产品 SSR/PNG repeat matched。Oracle/产品 PNG SHA 分别为 `485806AE...1661DDB`/`48857436...DE0620`；仍有 `30433/177996` 像素不同，exact ratio `0.8290242477359042`、MAE `7.696292332411964`、RMSE `29.336124975117247`。移除的仅是可见单位文本，`data-unit`/明细单位保留。恢复条件为通用公开 optimizer 合同及同字体/GDI 合同或可重放 Oracle 像素证据；状态保持 blocked。

**Shampoo Sales UI/报告/趋势历史审计（2026-08-25）**：当时公开 Predictor.Net 未暴露 Excel UI BEST、报告填充或趋势 SVG，因此该 API surface 被标记 blocked。该历史结论已由 2026-08-27 的只读 Oracle UI A/B、原生报告与趋势图证据关闭；它不影响自动模式仍为工程容差、fixed-Holt 仅对绑定输入/配置 exact，以及像素/完整 parity 继续阻塞。

**Sales Projection GFX-001/002/003 历史产品语义证据（2026-08-28 更新）**：`artifacts/sales-projection-readonly-evidence.json` 的 `2.6σ`、18 分箱和 993/3/4 计数只保留为较早 product-derived 语义审计，不是当前 Oracle Chart 配置。当前 Oracle 黄金与同序列 renderer 以 `2.8σ`、50 bins、full/displayed `1000/996` 及七视图为准；该历史产品身份仍为 `productModelReplay=false`、`productRunId=null`。新的公共 Trial Values/公式重放证据已关闭 12 个假设输入缺口，自主无相关性真实 run 也已建立且与 Oracle F15 `0/1000` exact；48 个 CBCR 相关性语义与 Oracle RNG/抽样顺序合同仍缺，产品不得把 external-sequence 或自主不同序列解释为 Oracle parity。

本合同适用于 `EX-PREDICTOR-BAKERY-GFX-004`、`EX-PREDICTOR-SHAMPOO-GFX-002` 和 `EX-PREDICTOR-TOLEDO-GFX-004`。当前统一状态为 `partial-not-oracle-parity`/`待对标`：`artifacts/predictor-examples-input-contract.json` 中的结果是产品自主引擎基线，不是 Oracle 黄金；14 个自主结果均已绑定独立 `runId`、模型哈希、定义和公开输入来源（`productRunIdAssigned=true`），但离线基线仍不能替代浏览器真实启动谱系或 Oracle 输出黄金。复现命令为 `pnpm exec tsx scripts/build-predictor-examples-evidence.ts`。

#### 当前产品已实现项

| 示例 | 当前可验收的产品能力 | 明确边界 |
|---|---|---|
| Bakery | 已读取并固定 `Operations!B40:E213`（173 周）、`Cash Flow!C36:AP36`（40 月）和 `Labor Costs!B13:F50`（37 行）；可运行 3 条单序列周销量自主 `SARIMA(1,0,0)(1,0,0)[52]`/`SARIMA(1,0,0)(1,0,1)[52]`、8 期、95% 区间基线，以及工资对 3 个驱动变量的多元线性回归（自主 `R²=0.912748345273818`）。 | Q=0/Q=1 在当前样本上预测相同不代表 Oracle 季节 MA 口径；现金流、三序列批量结果和 Oracle 参数仍未对标。 |
| Shampoo Sales | 已固定 `Model!B3:C42`（39 周）；产品 Predictor 快照、报告和提取已接入。Oracle UI 自动 BEST、原生报告及 `546×326` 趋势图 A/B 证据已取得。 | 自动方法数值为 `0.001` 工程容差匹配而非逐值 exact，产品 raster 仍不同；自主 RNG/相关性与全 parity 阻塞。 |
| Toledo Gas | 已固定 `Model!B4:F64`（60 月）；可对 `Usage (ft3)` 与 Occupancy Permits、Average Temperature、Cost of Natural Gas 运行自主 OLS（`R²=0.849816026062864`，12 期），并支持独立变量预测基线。 | Oracle 的变量筛选、变换、异常值处理、系数/区间口径和 HyperCasting 行为未对标；`Toledo Gas.xlsm` 的 VBA 仅识别，不读取、不执行。 |

通用已实现项还包括：单序列预测、受限 ARIMA/SARIMA、线性回归预测区间、中文配置/结果页面、来源区域/模型哈希/结果版本的快照校验，以及同源恢复门禁。报告和提取已消费通过审计的 Predictor 快照；以上只证明产品自主闭环，不证明 Oracle 一致性。

状态覆盖：Predictor 报告/提取已消费通过审计的 `results.predictor` 快照；无效、失效、来源不一致或不完整快照只输出诊断。早期示例摘要中的“报告和提取目前尚未消费 Predictor 快照”属于历史状态，不得覆盖当前接线记录。

#### Oracle 黄金字段与差异分类

每个批次必须同时取得 Oracle 的结构化结果和图形结构证据。至少包括：文件版本与 SHA-256、工作表/来源区域/期间标签/频率、预测期数和置信水平、方法与完整参数（含差分/季节项/变换/异常值规则）、拟合值和残差、误差指标、未来预测值、上下区间、图形的轴/图例/趋势线/区间带结构，以及可重现的运行标识和配置。只有公开方法说明而没有这些字段时，字段仍记为“未采集”。

| 分类 | 判定范围 | 阻塞含义 |
|---|---|---|
| `INPUT` | 来源区域、期间标签、频率、响应/驱动变量、未来驱动值和 Oracle 输入合同不完整或不一致。 | 不得开始数值对标；必须先固定同一输入哈希和配置。 |
| `ALG` | 自动选法、ARIMA/SARIMA 阶数、回归变量选择/变换、系数、拟合和异常值规则不同或缺失。 | 不能把产品基线或公开指南方法当作 Oracle 结果。 |
| `STAT` | 误差指标、预测值、上下区间、统计口径或有效样本分母缺失/不同。 | 任何数值字段未解释时保持 `待对标`/`阻塞`。 |
| `DIR` | 百分位/方向/区间解释、累计/统计视图的定义或排序缺失，重点适用于 Shampoo。 | 不能仅凭同一方向或相似曲线通过。 |
| `TREND` | 趋势图期间、轴、图例、拟合线、区间带或截图/SVG 结构未采集。 | 不得以产品派生图形或静态演示替代 Oracle 图形黄金。 |
| `LINEAGE` | 产品真实 `runId`、模型哈希、结果版本、运行配置、生成时间或重复运行关系缺失。 | 离线 artifact、缓存结果和预置 JSON 不能进入通过证据。 |

#### 阻塞规则与安全边界

- 任一必需 Oracle 字段、图形结构或运行谱系缺失，记录保持 `待对标`、`待复验` 或 `阻塞`；不得改为 `已验证`，也不得宣称 Oracle parity。
- 对比前必须锁定同一文件哈希、来源区域、期间顺序、频率、预测期数、置信水平、方法/参数和失败处理；产品与 Oracle 各自结果都要绑定真实运行谱系。未分类的任何差异自动阻塞。
- 至少完成两次固定配置复验，并逐字段记录差值、容差、方向/区间带结构和根因。一次成功运行、公开指南事实、相关曲线相似或产品自主 R² 均不足以关闭门禁。
- Oracle 文件只读隔离：禁用/不执行 VBA，禁用外链更新，不写回源文件；不读取、解释、重建或推断 `CB_DATA_`/其他私有载荷。若公开接口只能返回私有载荷或宏错误，字段记为缺失，不用猜测值补齐。
- “退出”只表示本批字段级证据、差异和复验闭环，不授权把自主算法或快照称为 Oracle parity；Predictor 报告/提取消费及无效快照诊断已有专项回归，浏览器端到端谱系证据和 Oracle 数值/图形黄金仍需独立验收。

#### 下一批最小数据集

按以下顺序执行，前一批的输入和谱系门禁未关闭时不得扩大范围：

1. `Shampoo Sales`：`Model!B3:C42` 的 39 周单序列，固定 `ARIMA(1,1,2)`、14 期、95%；最少采集方法/参数、39 个拟合值、14 个预测值、14 组区间、误差指标、趋势图结构和 Oracle 运行元数据。
2. `Toledo Gas`：`Model!B4:F64` 的 60 月回归，响应 `Usage (ft3)`、3 个指定驱动变量、12 期；最少采集系数、变量筛选/变换/异常值规则、拟合/误差、未来驱动值、预测/区间、趋势图结构和运行元数据；全程禁宏。
3. `Bakery` 阶段一：仅 `Operations!B40:C213` 的单个 173 周序列、8 期、95%；完成后再扩展 `Operations!B40:E213` 三序列、`Cash Flow!C36:AP36` 和 `Labor Costs!B13:F50`，分别建立批次记录，不混用来源区域或谱系。

#### 退出条件

某一示例只有在以下条件全部满足后，才可将其从 `待对标` 移至“字段级对标完成”：Oracle 黄金字段和图形结构齐全；产品已生成同配置真实 `runId`；输入、方法、参数、统计、区间、趋势图和失败/空状态逐项对照；所有差异均有证据、根因和修复记录；固定配置至少两次复验一致；私有载荷隔离审计通过。任一条件缺失时继续保持阻塞状态，并在记录中明确缺口，不得宣称 Oracle parity。

记录状态说明：`已通过` 仅在参考运行、本产品真实运行、数值/图形证据、差异根因、修复提交和至少两次复验齐全后使用；任何图形缺陷或未解释差异都必须保持 `进行中`/`有差异`/`待复验`。

### Q-001 `EX-CELL-PHONE-GFX-001` 输入/RNG 合同补充

`artifacts/cell-phone-input-contract-investigation.json` 以现有 Oracle 只读参考、公开假设查询、分布交叉核对、产品对比和 RNG 排除证据建立了可复验的边界。已确认的是同一工作簿 SHA-256、`Model!D15`、1000 次、seed `999`、Monte Carlo 和“使用同一随机数序列”的运行配置；`Model!D11` 的 `Normal(400, 20)` 与 `Model!D12` 的 `Triangular(0.1, 0.3, 0.4)` 仅作为已公开分位交叉核对的候选定义，仍要求人工确认。

早期调查未通过 `GetAssumData` 取得 Oracle 逐试验输入：`Model!D11` 和 `Model!D12` 各返回 0 个值和 1000 个错误。后续公开 `ExtractDataND Trial Values` 已取得 D11/D12/D15 各 1000 条并完成 external-sequence 公式 exact 重放，因此 Cell Phone 输入序列缺口已经关闭；历史失败不得继续解释为输入缺失。Sampling Guide 仍未公开生成器、seed 展开、抽样顺序或分布变换，自主 RNG stream 差异继续阻塞。

复验：`pnpm exec tsx scripts/build-cell-phone-input-contract-evidence.ts`。下一条外部证据必须是受支持的 Oracle 公开 D11/D12 逐试验导出，或官方 RNG/分布采样合同；在此之前状态保持 `有差异`，不得以 KS 分布相容替代逐试验一致。

### Q-002 `EX-SALES-PROJECTION-GFX-002` 输入/RNG 合同补充

`artifacts/sales-projection-input-contract-investigation.json` 绑定了 `Sales Projection.xlsx` 的 live/reference SHA-256、`Model!F15`、1000 次、seed `999`、Monte Carlo 和同随机数序列配置。公开 `GetAssumPercent` 只读探针覆盖 `Model!D4:D15`：12 个可见增长假设的 `Normal(visible growth, visible std dev)` 边际定义全部匹配（108 个普通分位，24 个正态端点哨兵）。这确认了单变量分布候选，但不确认联合抽样合同。

早期只读运行经 `GetAssumData` 请求时，12 个引用均返回 0 值和不可用错误；这只是该 API 路径的历史失败。`artifacts/sales-projection-public-trial-input-evidence.json` 后续已通过受支持的公开 `ExtractDataND Trial Values` 安全完成固定 A/B 提取，取得 `Model!D4:D15` 与 `F15` 各 1000 条，联合序列 SHA-256 前缀 `BF20469...`。工作簿结构仍保留 48 个 `CBCR_*` 相关性引用，但没有公开系数、分组、顺序或语义映射；RNG 生成器、seed 展开、抽样顺序和分布变换同样未知。

以可见初值 `C4=12200000` 和 12 季度递推公式进行同序列 F15 重放已为 `formulaReplay=ready`：1000/1000 项满足 `Object.is` exact，`maxAbs=0`，F15 序列 SHA-256 前缀 `93E0AF...`。`artifacts/sales-projection-oracle-external-sequence-replay.cbw.json` 已持久化该外部序列运行（SHA `F748C4D01860E694577BC969ECFA0492BB9838280EBFB4F0CB503556B9674D78`、`modelHash=fnv1a64:0e3a9f53a1c4f5d8`、`runId=run-821a4fc4d9f9d45c-0002`）；这不是自主 RNG 产品运行，`correlationContract` 和 `autonomousRngAlgorithm` 仍未解决。Q-002 保持 blocked，且必须记录 `oracleParityClaimed=false`、`productionOracleDependency=false`。

#### Q-002 最新主线证据（2026-08-21）

Q-002 当前处理 `Sales Projection.xlsx` 的 `Model!F15` Forecast，Oracle 参考证据 ID 为 `EX-SALES-PROJECTION-MODEL-F15-1000-SEED-999-BELOW`，Crystal Ball `11.1.4323.0`，Excel `16.0`，工作簿 SHA-256 为 `D8FDE790846EB3B651BD8C19BEC20CA8E826F5B7C4D3F4F9A9F768472765734E`；参考运行配置为 1000 次、seed `999`、Monte Carlo、`useSameRandomNumbers=true`、百分位方向 `below`，只读、禁宏、不更新外链。

`artifacts/sales-projection-output-sequence-gfx-evidence.json` 已对 Oracle 公开 `GetForeData` 的 1000 条 Forecast 输出序列完成历史产品语义复核：Statistics/Percentiles、2.6σ 显示范围、18 个分箱、显示 993/1000 次（下界 3、上界 4）、正向/反向累积单调性和互补关系均通过；它不再代表当前 Oracle Chart 配置。该历史证据必须保持 `productModelReplay=false`、`productRunId=null`，四个 SVG 只是 product-derived 语义快照。新的 external-sequence replay 已有独立 `runId`/`modelHash` 和 708×385 SVG 合同；自主无相关性基线也有完整真实谱系并已证明对 Oracle F15 `0/1000` exact。相关性/RNG、完整统计差异归因和 browser RGBA 仍缺，因此 GFX-001/GFX-002/GFX-003 不是产品 parity。

公共输入与公式重放缺口已关闭：`artifacts/sales-projection-public-trial-input-evidence.json` 绑定同一源 SHA、`Model!D4:D15`+`F15`、1000 次/seed `999`/Monte Carlo/same/below 的固定 A/B `ExtractDataND` Trial Values；联合 SHA 前缀 `BF20469...`，按 `C4=12200000` 与 12 季度递推重放 1000/1000 `Object.is` exact、`maxAbs=0`，F15 SHA 前缀 `93E0AF...`。源文件只读且前后 SHA 不变，禁宏、禁外链、无保存、无 VBA、无私有 payload。external-sequence replay 已有 `runId`/`modelHash`，并以 `oracle-cb-11.1-forecast-content-708x385-v1`、708×385、50 bins、2.8σ、`includeMaximum=true` 渲染单一确定性页脚 SVG；自主无相关性基线 artifact SHA 为 `C356508AC2A16597A6E06B279A223CFA3197EBAADB067F60054D2EDF6D86E084`，双次运行自身逐值重复，但对 Oracle F15 `0/1000` exact。相关性合同与 Oracle RNG/抽样顺序仍未知，状态保持 `有差异（RNG/CORR）`。

恢复条件：在现有公共 Trial Values、公式 exact 重放和自主真实运行基础上，取得受支持的相关性系数/分组/顺序或官方 RNG/分布抽样合同（不读取/解释 `CB_DATA_`）；随后以同一工作簿哈希、Forecast、seed、试验数、抽样方法和百分位方向执行自主与 Oracle 双次复验，逐值归类 RNG/CORR、统计、bins、图形、错误状态和 browser RGBA 差异。只有差异闭合后才可离开 Q-002；不得把公式 exact、external-sequence 或自主 A/B 自身重复写成完整 Oracle parity。

## 模型、计算与分析

| 编号 | 能力 | 正式范围 | 当前状态 | 当前证据 | 退出条件 |
|---|---|---|---|---|---|
| MOD-001 | 项目与工作表 | 多项目、多工作表、活动表及对象状态 | 首轮完成 | `projectStateReducer`、工作簿导航与标签测试 | 独立项目持久化和版本并发测试通过 |
| MOD-002 | 假设/预测/决策变量 | 建立、编辑、删除、引用校验和持久化 | 首轮完成 | `projectStateReducer`、`.cbw.json` 往返测试 | 导入—建模—运行—保存—重开全链路通过 |
| MOD-003 | 开放模型 | `.cbw.json` 1.4.0、校验、迁移、相关性和可选自主仿真/情景/优化/龙卷风/Predictor 结果快照 | 本批产品闭环完成（非 Oracle parity；Oracle 私有容器/Examples 黄金阻塞） | `src/model/openModel.ts` 已接入 1.4.0 文档解析、来源/谱系校验、仿真/情景/优化/龙卷风/Predictor 快照创建、深拷贝、恢复和失效丢弃；`src/App.tsx` 已接入开放模型导入、活动状态初始化、结果恢复/导出和无效快照中文诊断；`RuntimeModel.sourceIdentity` 覆盖工作表身份、完整单元格值、公式、公式元数据、定义名称和对象结构，公式/非对象源单元格/跨表源单元格/定义名称/对象结构变化均使旧仿真快照失效；标准闭环专项 6 个文件、16 项测试通过，Cell Phone 专项 3 个文件通过，Cell Phone artifact 已按新 source hash 重新生成；2026-08-25 最新全量回归为 190 个测试文件、1141 项测试通过。以上是产品自主闭环和快照谱系证据，不是 Oracle parity；Oracle 私有对象、私有函数、Chart Bins/SVG 及完整 Examples 运行黄金仍不得读取或伪装 | `.cbw.json` 迁移/校验、标准 Excel/开放模型导入、对象推断、配置建模、真实运行、结果保存和重开后的模型/来源/运行谱系一致；任何源身份变化均只显示失效诊断并拒绝恢复旧快照；Oracle 私有容器、Examples 运行黄金及 release-gate 谱系/配置阻塞仍未关闭 |
| MOD-004 | 标准 Excel | OOXML 单元格、公式、定义名称、样式和图表部件保留 | 首轮完成 | `tests/standard-xlsx.test.ts` | 大型文件、损坏文件和跨软件往返集通过 |
| MOD-005 | Oracle 私有容器 | `CB_DATA_`/`CB_*` 隔离只读识别、版本和证据报告 | 只读受限 | `tests/oracle-reader.test.ts`、`docs/ORACLE_COMPATIBILITY.md` | 参考工作簿逐对象人工核对；不执行 VBA、不写回 |
| CAL-001 | 可复现随机数 | PCG 固定种子序列及 Crystal Ball 对标序列记录 | 已验证 | `tests/engine.test.ts` | 跨 x86_64/ARM64 一致性基准通过，并保留对标序列证据 |
| CAL-002 | 概率分布 | 正态、三角、均匀、对数正态、是-否、离散均匀、贝塔、威布尔、泊松 | 首轮完成 | `tests/distribution-theory-benchmark.test.ts` 以固定 PCG 种子、每类 40,000 样本覆盖九类分布的支持域、理论均值/总体方差与有序分位数，离散分布额外覆盖整数/离散支持、均值和方差；`src/engine/distributions.ts` 在采样前对非有限/越界参数返回中文诊断，采样结果非有限或数值稳定迭代无法收敛时明确报错；`src/engine/random.ts` 拒绝非有限种子。离散均匀以近整数比值容差识别可达最大端点，最后支持点直接返回 `maximum`，避免浮点乘步长丢失端点；另有 `tests/engine.test.ts`、`tests/platform.test.ts`、`tests/distribution-ui.test.ts`、`tests/correlation-sampling.test.ts` | 九类产品自主理论基准、中文参数/种子诊断和离散均匀浮点端点合同已回归；仍需保留 Crystal Ball 口径基准及 Oracle 黄金未完成边界，不能标记为最终或 Oracle 已验证。极端形状/尺度、超大 Poisson lambda、尾部概率与拒绝采样迭代的数值行为仍有残余风险；Oracle 的分布参数化、RNG、抽样顺序、浮点舍入和逐试验黄金尚未逐项对标 |
| CAL-003 | 抽样 | 蒙特卡洛、拉丁超立方 | 已验证 | `tests/platform.test.ts`、`tests/correlation-sampling.test.ts` | 大规模内存与吞吐门禁通过，抽样顺序/分层规则与对标定义一致 |
| CAL-004 | 相关联合抽样 | 矩阵校验、正定修复、高斯 Copula | 已验证 | `src/engine/correlation.ts` 将相关矩阵解释为潜在标准正态空间的相关，先规范化为精确对称/单位对角，再 Cholesky 分解；非正定矩阵默认拒绝，仅在显式 `repair` 时收缩至正定矩阵并记录 repaired。`applyGaussianCopula` 在开放区间概率与潜在正态之间变换并拒绝非有限值。`src/engine/sampling.ts` 对相关假设使用同一固定 PCG 种子概率计划；相关 LHS 在 Copula 变换后按秩重排，保留各边际分层。`tests/correlation-theory-benchmark.test.ts` 覆盖二维/三维正态目标相关与边际中心、非正定矩阵拒绝/修复、含 Beta/Poisson 的相关 LHS 支持域/近似矩与分层、固定种子确定性、±0.999 相关下的有限结果及成对散点/敏感性序列；另有 `tests/correlation-sampling.test.ts` | 产品自主 Gaussian Copula、矩阵规范化/正定修复、相关 LHS 分层和固定种子近极端相关合同已验证；不代表最终或 Oracle 已验证。非正态/离散边际下的 Pearson/等级相关解释与目标偏差、修复矩阵对业务语义的影响、极端高维/近奇异矩阵数值稳定性仍有风险；Oracle 的相关定义空间、正定修复、LHS 秩重排、RNG/抽样顺序、容差及逐试验黄金尚未对标 |
| CAL-005 | 仿真生命周期 | 分批运行、停止、继续、错误传播 | 首轮完成 | `src/platform/application/taskWorkerService.ts`：执行器结果先在 worker 内暂存，禁止重复提交；仅在任务仍为 `running`、完成试验数等于请求数、结果与任务的试验数/错误数/种子/运行配置合同匹配后才写入结果存储并完成 leased execution。进度在心跳下单调记录，取消请求会中断进度上报；不完整执行、结果合同不符和未分类错误分别映射受控失败诊断。取消或失败在结果写入后获胜时清理已写入结果。`server/taskHttpRouter.ts` 的结果端点仅在任务 `succeeded` 且结果记录存在时可读取。`tests/task-simulation-lifecycle-contract.test.ts` 覆盖批进度与审计、成功结果/模型谱系、结果不匹配、取消/失败后的清理和结构化失败/重试；另有 `tests/state-and-persistence.test.ts`、`tests/continuation-regression.test.ts` | 产品任务暂存、成功状态读取门禁、取消/失败清理、批进度和失败诊断合同已回归；不构成最终或 Oracle 已验证。任务库、队列和结果存储当前不是原子跨存储事务，进程/持久化适配器在写入、状态迁移或补偿删除之间中断时仍有残余一致性风险；需由持久化适配器以事务/outbox/幂等恢复闭合，并继续完成 Oracle Examples 真实运行与结果对标 |
| CAL-006 | 流式统计 | 在线矩、可合并统计状态、Crystal Ball 样本方差/标准差、众数、偏度、Pearson 峰度、变异系数、均值标准误、百分位和直方图 | 进行中 | `src/engine/statistics.ts` 的 Pébay/Welford 在线状态维护 count、均值、二至四阶中心矩与最小/最大值，`mergeOnlineStatistics` 可合并分区状态；`tests/online-statistics-merge.test.ts` 覆盖分区合并与顺序累积/批量 summary 一致、不同结合/合并顺序、空状态身份元、非有限输入、单值与常量边界；真实有限试验序列仍供 `summarizeOnline` 计算百分位/中位数/众数并供直方图/图形数据使用。另有 `src/engine/simulation.ts`、`tests/engine.test.ts`、`tests/crystal-ball-cell-phone-statistics-contract.test.ts`、`tests/crystal-ball-sales-projection-statistics-contract.test.ts`、`tests/crystal-ball-multi-reference.test.ts`（Cell Phone、Sales Projection、ROI、Inventory、Critical Path 五份公开 `GetForeData` 序列的完整可用 Statistics 字段、Percentiles、2.6σ 显示范围和完整分母）、`tests/run-configuration-lineage.test.ts`、结果合同 `1.1.0`、`artifacts/cell-phone-gfx-evidence.json`（产品自身分箱自洽） | 可合并在线中心矩与真实序列统计/图形数据合同已验证；公开逐试验序列上的 Statistics、nearest-rank Percentiles、2.6σ 显示范围和完整分母验证不是 Oracle Chart Bins/SVG 黄金，也不等价于五个模型的完整自主重算对标。产品侧 Excel 导入—建模—真实运行绑定、Oracle Chart Bins/SVG、Examples 逐项图形和完整自主重算对标仍待完成，CAL-006/GFX/Oracle Examples 均不得标记为最终或 Oracle 已验证 |
| CAL-007 | 公式内核 | 白名单解析、依赖图、跨表/数组/动态区域、MAXA、IRR 多根/guess 兼容合同、Excel 迭代重算及中文诊断 | 产品自主公式审计通过（Oracle 私有函数/黄金阻塞） | `tests/cal-007-formula-audit.test.ts`、`tests/formula-engine.test.ts`、`tests/formula-engine-boundary-regression.test.ts`、`pnpm validate:oracle-examples`（46 个 Examples 文件：38 个标准公式匹配、4 个无公式、2 个非工作簿、2 个含未支持私有函数的边界工作簿；执行诊断为 122 个 `_XLL.CB.*` 私有根因、1059 个下游 `downstream-formula-error`、425 个陈旧文本缓存）。IRR 专用合同忽略引用区域内文本/逻辑/空白，对非有限 number、非法 `guess` 或未收敛结果 fail-closed；先 Newton，再以多个局部 bracket 回退并按 guess 选根。本机 Excel 对 `[-100,230,-132]` 的 `.05/.25/5/-.5` 验证结果为 `10%/20%/20%/10%`，ROI 可见公式专项 5 files/56 tests 通过。122/1059 是私有失败的依赖传播诊断，不是新增普通公式数值差异；标准公式数值差异、类型差异、缓存计算错误和循环诊断均为 0；迭代收敛报告保留 | 产品自主公式合同不等于 Oracle parity。ROI Oracle Chart evidence 已 available，但 25 个假设逐试验输入、`CBCR_*` 语义、Oracle RNG、产品真实 run、browser RGBA、Crystal Ball 私有函数与目标环境人工黄金仍缺失，继续保持 `blocked` |
| ANA-001 | 分布拟合 | 正态、对数正态、均匀、三角、贝塔、威布尔、泊松及 K-S 排序 | 本批产品自主审计完成（Oracle 拟合黄金阻塞） | `src/engine/fitting.ts`（七类候选、连续 CDF/离散概率质量评分）；`tests/fitting.test.ts` 覆盖样本/排除计数、K-S 显著性和参数置信区间；`tests/fitting-ana001.test.ts` 覆盖扩展分布、退化/不适用候选、批量逐列独立拟合、不混合样本、列级缺失/非有限/小样本诊断、候选排序和重复运行；`tests/fitting-examples.test.ts` 覆盖 Bakery 公开样本证据；`tests/app.test.tsx`（候选、曲线和参数应用）；真实浏览器复验（10 个整数样本，7 个候选、Beta/Weibull 密度曲线、Poisson 概率质量）；`scripts/build-fitting-examples-evidence.ts` 已对 Bakery `Operations!B40:E213` 三列各 173 个样本生成 95% 自主基线和候选适用性诊断，写入 `artifacts/fitting-examples-evidence.json`，复现哈希 `8f1419cc7f309a29b37b3778cf29d97bfa6ee5588a25e605ce4e006250c99039`；当前验收字段包括候选 ID/适用性、参数、样本数/排除数、置信水平、K-S statistic/pValue/criticalValue/acceptedAtConfidence、参数置信区间、RMSE，以及批量结果的 sourceCount/finiteCount/source/diagnostics | 产品自主合同已完成批量逐列隔离、候选排序、参数/置信区间字段、样本与错误诊断及图形数据接线；Oracle 分布参数、拟合优度/K-S、置信区间、候选排序和图形黄金仍未取得，不得标为 Crystal Ball 一致 |
| ANA-002 | 敏感性 | 基于真实试验序列的 Rank Correlation 与 Contribution To Variance；正式 server-first、显式 offline | 产品 server-first 闭环完成（Oracle 黄金阻塞） | succeeded 持久化任务、OpenModel/task/run 与共享 `trialIndexes` 复验、服务端自主 Spearman/CTV、原 task/run 复用、无静默回退、UI 上下文/迟到响应门禁均已接入；12 files/149 tests、UI 1 file/15 tests、全量 283 files/1676 tests、ESLint/tsc/build 通过 | Oracle 输入、RNG/相关性、方法/排序/归一化、导出和图形黄金仍 blocked，不得标记 parity |
| ANA-003 | 情景分析 | 基于真实试验序列的条件筛选、概率/统计汇总和 1.4.0 情景结果快照 | 进行中（产品自主消费/谱系合同已回归；Oracle 情景黄金阻塞） | `src/engine/scenarios.ts` 支持多个 AND 条件、inclusive 边界、完整已完成试验分母、非有限值剔除、重复/未知条件中文诊断，并限制目标为预测变量；`matchingTrialPairs` 区分 `retainedPosition` 与 `globalTrialIndex`，计算错误压缩时按保留位置消费目标值；`src/model/openModel.ts` 的可选 `results.scenario` 只接受完整零错误来源仿真，保存 `sourceRunId`/`modelHash`/`resultVersion`/`runConfiguration`、条件/目标、分母/概率/统计、全局索引和配对，并以来源仿真重新执行 `analyzeScenario`；恢复先审计仿真再恢复同源情景，来源或定义变化时清除失效结果。`tests/ana-003-oracle-example-evidence-gate.test.ts` 覆盖 AND/inclusive、压缩错误全局映射、非法/空匹配和 Oracle parity 门禁；`artifacts/ana-003-oracle-example-evidence-gate.json` 固定 Toxic Waste 只读识别与产品自主结果边界。Oracle 逐试验输入、随机数、官方情景排序/概率口径、结果 Statistics/Percentiles、Chart Bins 和 SVG/快照仍未取得 | 自主快照创建/解析、同源恢复、失效清除及报告/图形/提取阻断仍须保持字段级回归；Toxic Waste 证据 gate 为 `blocked` 时不得标记 Oracle parity |
| ANA-003A | 决策表 | 服务端逐组合实际公式重算、跨表引用、进度/取消/重试、结果审计及开放模型保存重开 | 自主计算闭环，本地验收通过 | `src/engine/decisionTable.ts`、`src/model/decisionTableSnapshot.ts`、`tests/decision-table-server-contract.test.ts`、`tests/server-first-decision-table-ui.test.tsx` | Oracle 黄金及真实数据库部署仍待验收；不声明报告导出或 Oracle parity |
| ANA-004 | 优化 | 单目标/二目标、约束、离散穷举与连续/大空间自适应搜索、预算/进度/取消、独立运行谱系、真实 Pareto、CSV/HTML 导出及 1.4.0 快照持久化/恢复 | 产品自主 grid/adaptive 闭环完成（Oracle OptQuest 黄金阻塞） | `src/engine/optimization.ts` 保留 `deterministic-grid` 完整笛卡尔穷举，并新增可复现的 `deterministic-adaptive`：支持显式值、带步长范围和无步长连续范围，按稳定锚点、确定性低差异探索、多起点局部细化的版本化顺序执行，不使用随机数、时间或线程调度选择候选。`optimization-2.0.0` 记录算法/版本/顺序/策略、`evaluationIndex`、阶段、约束违反量、搜索空间、穷举性和停止原因；可行性优先，`best` 仅来自可行同源评估，双目标 Pareto 使用规模安全的排序扫描。异步内核每个候选边界检查取消，分块发布进度，通过 `MessageChannel` 让出浏览器事件循环；10,000 预算基准为 grid 28 ms、adaptive 59 ms。`src/App.tsx` 已接入算法选择、连续范围、初始锚点、真实分块进度、取消后部分审计、非穷举警告、无可行结果、同源 best/Pareto、导出、保存和重开；取消/错误/失效不显示最优解或 Pareto，adaptive 始终明示“非穷举、非全局最优保证”。无歧义的旧 grid 快照可迁移，非规范旧快照与策略/计数/索引/模型哈希篡改均拒绝。ANA-004 专项 16 个文件、130 项测试通过；2026-08-25 全量为 190 个测试文件、1141 项通过 | 以上只是产品自主确定性 grid/adaptive 合同，不是 Oracle OptQuest parity。Futura 只读证据未取得 OptQuest 的候选顺序、搜索策略、容差、停止条件、最优解、Pareto 和图形黄金；`CB_DATA_` 私有块不读取、不解释或重建。只有在公开结果和图形黄金完整、同配置产品运行绑定、差异闭合且至少两次固定配置复验后，才可调整 Oracle 验证状态 |
| ANA-005 | 时间序列 | 趋势、季节性、方法比较、区间预测、多元线性回归及 `results.predictor` 单序列/回归快照 | 进行中（公开 API 数值已捕获；`captured-partial-not-oracle-ui-parity`；开放模型持久化、App 恢复/导出、浏览器闭环及 Predictor 报告/提取消费已接入，Oracle parity 待完成） | `src/engine/timeSeries.ts` 已提供朴素、移动平均、线性趋势、Holt、季节性朴素、自动比较，以及 p、q 为 0..2、d 为 0..1 的非季节 ARIMA 通用条件最小二乘拟合（保留 ARIMA(1,0,0)、ARIMA(2,0,0)、ARIMA(0,1,1)、ARIMA(1,1,2) 旧路径）、真实 OLS/独立变量预测/Student-t 预测区间，以及 p、q、P、Q 为 0..2、d、D 为 0..1 的 SARIMA 通用条件最小二乘拟合（保留显式季节 `SARIMA(1,0,0)(1,0,0)[s]`、季节差分 `SARIMA(1,0,0)(1,1,0)[s]` 和一阶季节 MA `SARIMA(1,0,0)(1,0,1)[s]` 旧路径）（确定性条件最小二乘与创新递推，中文诊断；D=0/1 与 Q=0/1 均已接通 UI，`tests/app.test.tsx` 验证 Q=1 的真实运行和谱系）；Student-t 区间已增加边界保护：置信概率限制在有限开区间、自由度下限为 1，非有限/负误差尺度及上下界无序会明确报错；`tests/time-series.test.ts`、`tests/time-series-arima-general.test.ts` 已回归验证自由度=1 的小样本 OLS 仍生成有限且有序的预测区间，提升自主结果稳定性；非季节 ARIMA 现支持 p、q 为 0..2、d 为 0..1 的低阶组合，并保留确定性条件最小二乘和中文样本诊断；`scripts/build-ana-005-predictor-readonly-evidence.ts` 已绑定 Bakery、Shampoo Sales、Toledo Gas 的公开输入区域；`artifacts/ana-005-shampoo-public-api-release-gate.json` 已记录 Shampoo Sales、39 周、Custom ARIMA(1,1,2)、BIC、RMSE、14 期、`CI_95`、39 项 fitted/residual、MAD/MAPE/RMSE、14 项 future value/lower/upper，以及两次逐字段一致和规范化哈希；源工作簿只读、未写入、禁宏、禁外链更新、未读/解释私有 payload；`src/model/openModel.ts` 已接入 `results.predictor` 创建、深拷贝、解析校验和当前来源重算比对，`src/App.tsx` 已接入 Predictor 导出、导入恢复、活动状态初始化、结果失效 fail-closed 和趋势图失效门禁；`tests/open-model-predictor-results.test.ts`、`tests/ana-005-predictor-browser-oracle-separation-gate.test.tsx` 覆盖单序列/多元回归持久化、非有限/谱系/来源区域变化阻断、浏览器结果与 Oracle 公开证据隔离；工作簿内容、来源区域、定义、方法或配置变化时，失效 Predictor 快照必须丢弃/隔离 | 取得 Oracle Predictor 方法、参数、拟合/未来值、误差指标和预测区间的数值黄金结果，并采集 GFX-004 区间带/GFX-005 谱系图形结构或截图；补 UI BEST、Create Report 字段、趋势 SVG/快照黄金，完成 Oracle 数值/图形黄金双次固定配置复验。Student-t 边界保护和公开 API 数值复验仅提升自主结果稳定性，不构成 Oracle Predictor 数值/图形黄金一致；状态保持 `partial-not-oracle-parity`，当前 ARIMA/SARIMA 自主增量与基线均不构成 Oracle 数值或图形一致性通过 |
| ANA-006 | 报告 | 可追溯模型摘要、假设/决策变量/预测、统计量、百分位数、直方图分箱、龙卷风影响明细和章节筛选；HTML/CSV/XLSX/PDF 输出 | 本批产品自洽闭环已完成（Oracle 结果黄金阻塞） | `src/report/reportGenerator.ts`、`src/report/extractionGenerator.ts` 已为每个序列输出全局索引摘要和 Values 的 0-based 全局试验索引/保留位置，并消费通过审计的 `results.predictor`、`results.bootstrap`、`results.dataAnalysis`、`results.twoDimensional` 和 `results.tornado`；龙卷风章节额外输出低/高分位配置、影响值、来源运行标识和全局试验映射；HTML/CSV/XLSX/PDF 均传播 `runId`、模型哈希、结果版本和运行配置诊断；`tests/ana-006-report-lineage-contract.test.ts`、`tests/tornado-report-extraction-contract.test.ts`、`tests/predictor-report-consumer.test.ts`、`tests/ana-007-009-report-extraction-contract.test.ts`、`tests/report-generator.test.ts`、`tests/report-xlsx.test.ts`、`tests/report-pdf.test.ts` 覆盖缺失/长度不一致/重复/非递增/越界映射、seed 不一致、无效 Predictor/Bootstrap/数据分析/二维/龙卷风结果和来源失效门禁。Oracle 图形、逐试验输入与正式 Examples 字段黄金仍未取得 | 报告和提取必须绑定当前真实运行的 `runId`、模型哈希、配置和结果版本；每个序列要记录映射状态，逐次值要同时记录全局试验号与保留位置；旧结果、缺失、无效、越界或不一致映射只能输出明确诊断，不得伪装为 Oracle/全局对齐。产品自主消费合同已回归，但 Oracle 黄金缺失时保持阻塞 |
| ANA-007 | 二维仿真 | 外层冻结、内层重采样、双层统计/图形；正式 server-first 排队任务、显式 offline | 产品正式服务端交付已实现（待 Oracle 黄金验收） | 版本化项目/模型的独立 `two-dimensional-simulation` 队列支持批次增量、`outer×inner` 进度、取消/重试、专用结果存储/读取及严格分组/配置/谱系门禁；仅完整成功且无计算错误的 `TwoDimensionalSimulationResult` 可持久化/显示。显式 offline 才用本地内核，无浏览器/Oracle 回退。7 files/18 tests、UI/App 3 files/45 tests、该批全量 288 files/1688 tests、ESLint/tsc/build 通过；后续 server-first 2D UI 5 项相关门禁通过且不改写历史全量基线 | Oracle 分组/RNG/逐试验、内外层数值/Statistics/Chart Bins/趋势带/SVG 黄金仍需双次复验，不得标记对齐或 parity |
| ANA-008 | 自助法（Bootstrap） | 当前 succeeded 普通服务端仿真来源、`computationKind='bootstrap'` 排队任务、固定种子有放回重采样、四类统计量、百分位法区间、18 箱分布和独立谱系；显式 offline | 产品 server-first 闭环已实现（待 Oracle 黄金验收） | 正式服务模式只允许从当前版本化项目/模型中已成功完成的普通服务端仿真任务创建 Bootstrap 队列任务，支持进度、取消、重试、专用结果持久化/读取，并严格复验来源 task/run/model、配置、共享索引及结果谱系；确定性重算逐项核对样本、统计、区间、18 箱和完成/失败计数。失败、取消、来源失效或 coherent tamper 不持久化/展示伪成功或部分结果。导入快照可展示/导出但不能作为服务器新任务来源；显式 offline 才走本地内核，无浏览器/Oracle 回退，生产无 Oracle 依赖 | 产品 server-first、保存/重开、报告/提取及 fail-closed 合同已实现；Oracle Bootstrap RNG/抽样顺序、统计定义、置信区间插值、Chart Bins/SVG、导出和双次黄金运行仍缺失，不得标记 Oracle 或像素 parity |
| ANA-009 | 数据分析 | `computationKind='data-analysis'` 服务端排队任务；从版本化 `sheetCells` 重建连续区域，行对齐质量/描述统计、IQR 异常值、直方图、Pearson/Spearman 与独立谱系；显式 offline | 产品 server-first 闭环已实现（待 Oracle 黄金验收） | 服务端不信任浏览器区域值，严格绑定 workbookId/name、sheet、range、sourceHash、hasHeader、binCount、outlierFenceMultiplier；固定 `requestedTrials=1`、`randomSeed=0`、`randomness=none`，进度 0→1。支持取消/重试、专用结果持久化/读取和同源确定性重算；取消、失败、来源变化或 coherent tamper 不持久化/显示部分结果。导入快照仅可展示/导出，不能冒充服务器任务；显式 offline 才本地 `analyzeData`，无浏览器/Oracle静默回退。全量 298 files/1757 tests、lint、tsc、build、check:deployment 通过，build 仅大 chunk 警告 | Oracle 数据清洗、统计/相关、异常值、Chart Bins/SVG、导出和双次黄金仍缺失，不得标记 Oracle 或像素 parity |
| ANA-010 | 龙卷风分析 | `computation.kind='tornado'` 服务端排队任务；当前精确采用的 succeeded 普通服务端仿真来源、低/高分位影响、逐假设进度、取消/重试、专用持久化与严格谱系；显式 offline | 产品 server-first 合同已验收（待 Oracle 黄金验证） | 只接受同项目/模型版本的当前普通仿真来源，拒绝二维/Bootstrap/数据分析/龙卷风任务及导入快照；固定 `requestedTrials=来源 Assumption 数量`、`randomSeed=0`，metadata 严格绑定 target/percentiles/sourceTaskId。写入和 GET 均重审来源及确定性结果，来源篡改 fail-closed；取消/失败/不完整不持久化或显示部分结果。合法快照仅展示/导出；显式 offline 保留本地异步行为，无浏览器/Oracle回退。专项 13 files/98 tests、全量 303 files/1794 tests、lint/tsc/build/deployment 通过，build 仅大 chunk 警告 | Oracle RNG/逐试验输入、分位口径、Chart Bins、SVG/快照、导出和双次黄金仍缺失，不得标记 Oracle 或像素 parity |

**P0-10/ANA-001 server-first 状态（2026-08-30）**：`computation.kind='distribution-fitting'` 已按 `ACCEPTED_WITH_RISKS` 交付。正式请求只提交版本化原始区域身份、规范 `sourceHash`、方向/标题、候选及配置，不提交 values/results；Worker 按锁定版本重建原始范围并在持久化前确定性复算，GET 再审计。`requestedTrials=series count`、seed=0、`randomness=none`，支持逐序列进度、取消/重试和专用结果存取；情景/敏感性/普通结果隔离，失败/取消无部分结果，导入快照不可作为来源。显式 offline 保留本地 fitter，正式模式无本地/Oracle 回退。新增 server-first 专项 11 files/65 tests 通过；此前覆盖口径 11 files/106 tests、平台 3 files/18 tests 保留；最终全量 307 files/1816 tests、lint/tsc/build/deployment/diff 通过，build 仅大 chunk 警告。真实 PostgreSQL/openGauss 实例集成及 Oracle 参数/GOF/排序/Chart/导出黄金仍阻塞。其后 P0-11/ANA-004 server-first 优化已实现，当前状态见下一段。

**P0-11/ANA-004 server-first 状态（2026-08-30）**：`computation.kind='optimization'` 已按 `ACCEPTED_WITH_RISKS` 验收。正式请求仅接受不可变 project/model version 和严格 optimization definition/config，seed=0；grid 工作单元取精确离散搜索空间，adaptive 取 `maximumEvaluations`。服务端以 Decision 对象、Assumption 期望值和可见公式重算目标/约束，提供异步进度、取消/重试、专用 store/PostgreSQL/HTTP/client getter，并在持久化前和 GET 时按锁定模型确定性复算。失败/取消无部分 best/Pareto；UI 区分任务工作单元与成功后的 `evaluatedCombinations`；显式 offline 才浏览器执行，正式模式无浏览器/Oracle回退。ANA-004 完整专项 23 files/124 tests、全量 312 files/1837 tests、lint、客户端/服务端 TypeScript、production build、deployment 与 diff 均通过；build 仅大 chunk 警告。真实 PostgreSQL/openGauss 实例集成尚待验收；Oracle OptQuest 黄金仍 blocked，不声明 parity。其后 P0-12/ANA-005 Predictor server-first 已完成，见下一段。

**P0-12/ANA-005 Predictor server-first 状态（2026-08-30）**：正式模式按版本模型、`predictor` 任务、Worker、专属 store/HTTP/client getter 和 succeeded-only GET 闭环，状态 `ACCEPTED_WITH_RISKS`。请求不提交 values/results，source/period 使用 FNV-1a 64 内容身份；seed=0，auto=10 稳定工作单元、显式=1、regression=predictors+1。持久化前及 GET 重算，失败/取消/篡改/来源漂移/迟到响应无部分结果；导入快照仅 historical。App 默认 server-first、显式 offline 本地执行，无浏览器/Oracle回退。报告/提取记录 task/model/result version、工作单元与执行模式。专项 44 files/321 tests、全量 317 files/1868 tests、lint、App/Server/项目 tsc、production build、部署清单与 diff-check 均通过。风险：同步内核取消不可中途抢占；真实 PostgreSQL/openGauss E2E 未演练；Oracle 自动优化器/图形黄金仍 blocked，不声明 parity。

**P0-13/ANA-005 Predictor 协作式取消状态（2026-08-31）**：产品正式服务端合同已按 `ACCEPTED_WITH_RISKS` 验收。auto 顶层严格 10 槽且 `unavailable` 也完成计数，显式时间序列为 1 单元，regression 为 `predictors+1` 且内部 auto 不扩张顶层进度；执行只在完整候选、预测器或 OLS 安全边界观察取消并让出。未完整单元不得推进进度，取消/失败无持久化或可见部分结果，retry 使用冻结配置的新 attempt；同步 offline 数值语义不变，正式模式无浏览器/Oracle回退。专项 12 files/105 tests、P0-13 testing 4 files/31 tests、全量 318 files/1880 tests，lint、App/Server/build tsc、production build、deployment 与 diff-check 全通过。单候选/最终 OLS、GET/Worker 重审仍同步；真实数据库 E2E 与 Oracle parity 继续阻塞。

**P0-3/ANA-003 服务端情景增量（2026-08-30）**：服务端模式已实现 `POST /api/v1/tasks/:taskId/scenarios`，只消费该 `taskId` 的 `succeeded` 持久化 `SimulationResult` 并执行完整 OpenModel 谱系复验；它不创建新任务或新 `runId`。请求、状态、谱系或分析失败均 fail-closed，禁止静默回退本地；只有显式 `offline` 模式才调用浏览器 `analyzeScenario`。零匹配当前返回 HTTP 400，非有限空统计合同尚未标准化，因此不得标记为空结果支持。任务/情景监控归一化已完成；专项 13 files/95 tests、全量 281 files/1621 tests、ESLint、TypeScript、production build 和真实本地浏览器 GJB server scenario 5000/5000 smoke 均通过。P0-3 产品服务端闭环完成；Toxic Waste Oracle 输出/RNG/逐试验/图形黄金继续 blocked，不宣称 Oracle parity。下一主线为 P0-4 GFX-004/ANA-005 趋势证据。

### ANA-005 / GFX-004 本批增量（2026-08-22）

自主 Predictor 算法、趋势区间带及 `results.predictor` 的保存/重开、报告/提取消费已经回归。Shampoo Oracle UI/BEST、报告和趋势 A/B 黄金现已取得；工程容差而非逐值 exact、产品 raster 差异、自主 RNG/相关性及其他 Predictor Examples 差异继续使 ANA-005/GFX-004 保持 `partial-not-oracle-parity`。

## 平台、部署与发布

**运行模式与服务端任务门禁（2026-08-31）**：生产界面默认经同源 `/api/v1` 创建服务端仿真任务，并使用查询/SSE/取消/重试/结果接口完成闭环；项目与模型版本不可变。浏览器计算仅能由用户显式选择 `offline`，网络、认证、任务或谱系错误不得触发静默回退。服务端结果必须通过 OpenModel 来源、模型和运行谱系审计才可展示。本地可显式启用 trusted headers；生产 JWT/BFF 登录流仍待完成。Oracle 只作为隔离证据，`productionOracleDependency=false`。当前全量 Vitest 为 318 files/1880 tests passed；P0-13 专项 12 files/105 tests、testing 4 files/31 tests；lint、App/Server/build TypeScript、生产构建、部署清单和 diff-check 通过。

| 编号 | 能力 | 正式范围 | 当前状态 | 当前证据 | 退出条件 |
|---|---|---|---|---|---|
| PLT-001 | 任务领域 | 不可变项目/模型版本、状态机、进度、取消、重试、结果谱系和审计 | 已验证（内存/应用合同） | 服务端任务创建/查询/SSE/取消/重试/结果与 OpenModel 谱系测试；当前全量 317 files/1868 tests passed | PostgreSQL 生产事务、并发和故障注入实测通过 |
| PLT-002 | 队列与 Worker | 幂等入队、租约、心跳、恢复、真实开放模型执行器、独立结果存储和 API 进程后台轮询 | 首轮完成 | `tests/task-queue.test.ts`、`tests/task-worker-service.test.ts`、`tests/open-model-task-executor.test.ts`、`tests/worker-loop.test.ts`、`server/workerLoop.ts` | 多 Worker、进程崩溃和数据库租约实测通过 |
| PLT-003 | HTTP、SSE 与运行模式 | 同源 `/api/v1` 创建/查询/SSE/取消/重试/结果；默认 server、显式 offline、无静默回退 | 首轮完成 | HTTP/SSE、server-default、offline opt-in、failure/no-fallback 与结果谱系合同 | 正式认证、限流、负载和断线恢复实测通过 |
| PLT-004 | 认证与 RBAC | 本地受控 trusted headers；模型设计者、分析人员、审核人员、系统管理员 | 进行中 | 本地可信身份、HTTP 401、RBAC 与日志脱敏合同 | 生产 JWT/BFF、组织/租户隔离和越权安全测试通过 |
| PLT-005 | 持久化 | 不可变项目/模型版本、任务、审计、幂等和事务端口 | 进行中 | 内存适配、`001_platform.sql`、`pg` 驱动及 SQL 合同；不宣称生产事务完成 | PostgreSQL/openGauss 事务、迁移、并发、主备和恢复实测通过 |
| PLT-006 | 可观测性 | 结构化日志、指标、追踪、就绪和告警 | 进行中 | 安全请求标识、JSON 行日志、Prometheus 指标、健康/就绪端点及网络冒烟 | 分布式追踪、告警规则、容量看板和运维演练通过 |
| OPS-001 | 国产化部署 | x86_64/ARM64、麒麟/UOS/openEuler | 模板已完成，实机待验收 | `deploy/Containerfile`、`deploy/Web.Containerfile`、`docs/DEPLOYMENT_CN.md`、`tests/deployment-manifests.test.ts` | 目标 CPU/操作系统离线安装、升级和完整运行实测通过 |
| OPS-002 | 部署编排 | Podman、Kubernetes、systemd、离线包 | 编排模板已完成，演练待验收 | `deploy/compose.yaml`、`deploy/kubernetes/*.yaml`、`deploy/systemd/*.service`、`scripts/check-deployment-manifests.mjs` | 安装、升级、回滚、备份和恢复演练通过 |
| OPS-003 | 供应链 | SBOM、许可证、漏洞和产物签名 | 进行中 | `docs/THIRD_PARTY_LICENSES.md` | 每次发布生成并审查 SBOM/NOTICE/扫描结果 |
| REL-001 | 正式发布 | 算法、兼容、性能、安全、端到端和手册 | 进行中 | `docs/NON_FUNCTIONAL_ACCEPTANCE.md`、`docs/ACCEPTANCE_DATASETS.md` | 所有门禁通过且无高严重性缺陷 |

## 界面开放规则

只有状态为 `已验证` 或满足明确首轮验收范围的能力可以提供可执行入口。核心计算和图形条目即使标为“首轮完成”，也必须先通过本节主线对标门禁；未通过的能力只能保留配置数据结构，运行按钮必须隐藏或禁用，并显示可核验的范围说明；不得返回成功提示、结果图或计算数值。外围条目不得以自身完成替代核心算法/图形门禁。

### 2026-08-23 ANA-005 算法复验增量

本批修复了两个可复现的产品算法缺陷：ARIMA(1,1,2) 的 AR/MA 系数坐标搜索改为使用与差分值截距分离的无量纲步长，避免大数序列退化为零系数；尾部正态分位数近似改为 `sqrt(-2*ln(p))`，95% 预测区间不再被错误压窄。ARIMA 配置新增可选 `includeConstant`，界面提供“估计差分常数项”开关；关闭后可表达 Oracle Predictor 公开 Custom ARIMA 的 `includeConstant=false` 配置。

固定公开 Shampoo Sales Custom ARIMA 基线保留其历史数值差异；后续取得的 Oracle UI 自动 BEST/报告/趋势证据使用二次指数平滑，并在产品 Holt 对比中达到工程容差。两种证据不得混写：UI 表面已 available 不等于 Custom ARIMA 参数或逐值 parity，raster 仍不同。

### 2026-08-26 ANA-005 条件基线修复增量

通用非季节 ARIMA 的数据泄漏修复和 Custom ARIMA 差异继续保留；Oracle 参数优化、初始状态和区间口径仍未公开。后续 UI/BEST、报告和趋势黄金已取得，但只覆盖自动二次指数平滑/Holt 工程容差对比，不解除 Custom ARIMA、像素或完整 parity 阻塞。

### 2026-08-27 ANA-005 无条件最小二乘/backcast 增量

通用 ARIMA/SARIMA 现统一记录 `estimation=unconditional-least-squares`、`residualInitialization=one-pass-full-length-backcast`，并令 `backcastCount` 等于差分后观测数。`artifacts/ana-005-bakery-unconditional-backcast-alignment.json` 在 Oracle 公开系数下对 French Bread、Italian Bread、Pizza 逐项复放，全部残差、RMSE 和 unconditional sum of squares 均在 binary64 容差内一致，关闭的是残差初始化/目标函数重放差异，不是参数估计器 parity。产品当前 French/Italian 参数与 RMSE 已接近约 `1e-6`，Pizza 仍处于不同优化 basin；预测区间和产品/Oracle `546×326` 栅格仍不同。产品自主运行时不依赖 Oracle；ANA-005/GFX-004 继续保持进行中/阻塞，不得标记完整数值、区间或像素 parity。

### 2026-08-27 ANA-005 Pizza 参数优化器隔离增量

`artifacts/ana-005-bakery-unconditional-backcast-alignment.json` 的最新诊断表明，Oracle Pizza 参数对应的公开最终 USS `614.746102` 不是当前 USS 的一阶驻点：`0.10` 坐标步长无改进，`0.05` 已出现可行下降；AS191 修正目标与条件 CSS 均不能解释终点。`artifacts/ana-005-pizza-sharedmath-public-optimizer.json` 在隔离证据脚本中调用公开 SharedMath `NLOptimizer`，从零/AR 起点和 Oracle 参数起点均走向自主约 `611.382835` 的更低 USS，未复现 Oracle 参数终点。该结果将差异边界收敛为 Oracle Predictor 未公开的目标、轨迹或停止合同，不表示产品取得参数 parity；更低 USS 也不是放行条件。SharedMath 不得成为产品依赖，参数、区间和像素对标继续阻塞。

### 2026-08-27 ANA-005 固定公开参数重放增量

产品通用 ARIMA/SARIMA 支持显式固定参数，并将 `parameterSource=fixed` 持久化到结果定义、开放模型快照和恢复谱系；自动估计继续使用 `parameterSource=estimated`，两类结果不得混写。`artifacts/ana-005-bakery-fixed-parameter-replay.json` 以 Bakery 三序列公开参数、`unconditional-least-squares`、`one-pass-full-length-backcast` 和 Oracle 五位 z 值 `1.95996` 重放，RMSE、全部残差、12 期 point/lower/upper 均在 `1e-9` 内对齐。该能力是固定公开参数的自主重放，不是自动估计器 parity；`artifacts/ana-005-pizza-sharedmath-public-optimizer.json` 所证明的目标/轨迹/停止合同差异以及产品/Oracle 栅格差异仍保持阻塞。产品运行时不依赖 Oracle DLL/服务或私有 payload。

### 2026-08-27 ANA-005/GFX-004 趋势呈现增量

Predictor 趋势页以“图形呈现”提供两种具体模式：默认 `report-2d`（“二维报告图”）和可选 `native-3d`（“立体原生图”），不向用户暴露通用 render-profile 术语。两种模式共享同一自主结果、预测/区间序列和运行谱系，画布均为 `546×326`；切换模式仅改变视觉呈现。`native-3d` 的季节背景带由公开 `seasonLength` 通用推导，非季节结果不显示。`artifacts/ana-005-bakery-fixed-native-raster-comparison.json` 在 fixed public parameters 数值 `<=1e-9` 对齐的前提下证明三张产品 PNG 重复渲染哈希一致；最新 French/Italian/Pizza 的 `exactPixelRatio` 为 `0.7730510798/0.7305445066/0.7484044585`，MAE 为 `10.6421/12.4544/10.8336`，状态仍为 `different-not-pixel-identical`。该结果只关闭产品离线渲染确定性，不构成 Oracle parity；自动 ARIMA/SARIMA 参数估计器的隐藏 objective/trajectory/stopping 合同未关闭。产品运行时不依赖 Oracle DLL、服务或私有 payload，ANA-005/GFX-004 状态不升级。

证据和复现：`artifacts/predictor-examples-input-contract.json`、`artifacts/predictor-shampoo-public-api-evidence.json`、`tests/time-series-oracle-alignment-regression.test.ts`；命令为 `pnpm exec tsx scripts/build-predictor-examples-evidence.ts`、`pnpm exec tsx scripts/capture-predictor-net-public-api-evidence.ts`、`pnpm exec vitest run tests/time-series-oracle-alignment-regression.test.ts tests/ana-005-oracle-public-api-numeric-golden.test.ts`。

### 2026-08-23 通用 SARIMA 配置页增量

Predictor 的季节 ARIMA 配置页现在公开并校验完整低阶 `p/d/q/P/D/Q`：非季节 AR、MA 阶数及季节 AR、MA 阶数为 0..2，非季节/季节差分阶数为 0..1，保留默认 `SARIMA(1,0,0)(1,0,0)[s]`。六项参数会原样传入自主 `forecastTimeSeries` 内核，配置摘要、结果定义、报告谱系和导入恢复使用同一规格；季节周期、样本量、阶数越界会返回中文诊断并禁用启动，不生成伪结果。浏览器已验收 `SARIMA(2,0,1)(2,0,1)[4]` 联动；`tests/sarima-generic-ui-contract.test.tsx` 覆盖控件边界、真实运行、结果谱系、非法阶数和样本不足。该增量仍是自主算法能力，不解除 Oracle Predictor 方法、参数、图形和报告黄金缺失的 `partial-not-oracle-parity` 状态。
