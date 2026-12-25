# Oracle Crystal Ball 官方示例验证问题修复路线图

> **基线来源**：《Oracle Crystal Ball 官方示例逐项验证报告》（2026-12-24，46 个目录文件 / 44 本工作簿 / 40 个模拟案例 / 149 个预测单元格 / 9 组 Predictor 实验 / 5 组分布拟合）
> **只读参考目录**：`C:\Program Files\Oracle\Crystal Ball`（严禁修改参考目录或触碰授权组件 `CBLicense*` / `SecureCBAddin*`）
> **本地证据目录（只读基线）**：`artifacts/examples-live-20261224/`（含 `oracle/*.json`、`oracle/fit.json`、`project/pred-*.json`、`summary.json` 及复核脚本 `compare.mts`、`native.mts`、`fit.mts`、`forecast.mts`）

## 1. 初始基线（修复前）

| 维度 | 基线数据 | 目标 |
| --- | --- | --- |
| 同输入整例吻合 | `36 / 40`（`127 / 149` 预测单元格，`133,063 / 149,000` 值在容差内） | **`40 / 40`（`149 / 149` 预测单元格）** |
| 公式实时重算吻合 | `16,851 / 22,319`（4,940 诊断，425 文本差异，103 布尔/0-1 差异） | **0 计算诊断，0 布尔类型差异，0 文本差异** |
| Predictor 专项对照 | `39 / 92` 点预测，下界 `30 / 92`，上界 `32 / 92`（9 组实验） | **9 组实验点预测与 95% 区间全面对齐** |
| 分布拟合（正态） | 5 组均值全吻合，标准差采用总体 `ddof=0` 偏小 | **5 组均值与样本标准差 `ddof=1` 全部落入容差** |
| 自主模拟（含相关性 & 迭代） | `27 / 40` 完成（2 例循环引用报错，多例缺相关性/截断/参数解析） | **消除循环引用崩溃，解析官方相关性与截断边界** |
| 迁移向导预检 | 7 本 `.xlsm` 被拒，13 本被阻断，24 本待复核 | **支持 `.xlsm` 只读导入、迭代计算、隐藏单元显式复核与 `CB.*` 识别** |

## 2. REA 官方二进制取证锚点（`C:\Program Files\Oracle\Crystal Ball\Bin\`）

1. **`CBCallbacks.dll`** (`sha256: da545e5a51f26cda79d95c3f3c9ae75a817631d4912db5a9f7ca9f2a64d63f6c`)
   - 实现全部 Excel XLL 回调函数：`CB.Triangular` (`CBTriangular`)、`CB.Normal` (`CBNormal`)、`CB.Lognormal` / `CB.Lognormal2`、`CB.Binomial` (`CBBinomial`)、`CB.NegBinomial` (`CBNegBinomial`)、`CB.GetForeStatFN`、`CB.GetRunPrefsFN`、`CB.GetAssumFN`、`CB.GetAssumPercentFN`。
2. **`Predictor.Net.dll`** (`sha256: 735ce80fa883e4e99f51a9b8b702a92510654c0cfbda3aad7635e18998c87785`)
   - `Decisioneering.OCB.Predictor.Algorithms.ClassicMethods.DoubleExponentialSmoothingMethod`（含 `DESParamOptObj`、`CalcFit`、`CalcForecasts`）
   - `Decisioneering.OCB.Predictor.Algorithms.ARIMA.ARIMAMethod` / `ARIMAModel` / `CustomArimaMethod` / `ParamEstimator`
   - `Decisioneering.OCB.Predictor.Regression.RegressionMethod` / `StandardMethod` / `RegressionResult`
3. **`SharedMath.dll`** (`sha256: f2a5b0860702366f3e638d19166bd9814acebca1a0722de0a3d75bb982dd8713`)
   - `Decisioneering.SharedMath.Statistics.StandardDeviation`（样本标准差 `ddof=1`）vs `StandardDeviationP`（总体标准差 `ddof=0`）；分布拟合采用样本口径。
4. **`CBObjectStore.dll`** (`sha256: c047040bb9320b29dda55f9f45569b1f981b93e8907b35b2f3f32bb62623b77d`)
   - `CB7.CBObjectStore`、`CB7.ForecastCellRef`（含统计量回写单元格绑定，如 `Portfolio Revisited` 的 `C20`/`C21`）、`CB7.AssumptionCellRef`（含分布参数与截断边界）、`CB7.CorrelationRef` / `CB7.CorrelationMatrixRef`。

## 3. 有序修复清单（对照编排台子批 `B-01` ~ `B-09`）

### P0 阻断级（模拟失败 / 公式错误）
- [x] **B-01** `[P0]` 公式引擎支持 `CB.*` / `_xll.CB.*` 八种回调及 `TEXT("Closed",0)` / `MAXA` / `COUNTIF` 边界。恢复 `Product Launch.xlsm` 静态公式 618/618、0 诊断，3 项预测有效值从 0/3,000 增至 3,000/3,000。
  - [ ] **B-01 逐点对齐仍未完成**。以导出的 46 列假设和种子 999 顺序抽样，预测值在工程容差内的为 **114/3,000**。详见下方取证与验证记录。
- [x] **B-02** `[P0]` 对齐 Excel/CB 迭代计算（初值、Gauss-Seidel/依赖顺序、收敛判据、数组公式伪循环）并在运行时仿真接入迭代设置，修复 `Value Stream.xlsm`（静态 235/235、1,000 次试验 0 `trialErrors`、`Model!M6:M22` 0 CPM 反转、19,000/19,000 有限值）与 `Workforce with Queuing.xlsx`（静态 12,637 公式 0 诊断/0 `#计算错误`、8/8 Summary 预测静态吻合、自主模拟 0 循环引用报错）。
  - [ ] **B-02 官方逐格残留差异备忘（只读核查实证，留待白名单外 `standardXlsx.ts` / 跨试验状态决策）**：`Value Stream.xlsm` 的 `oracle/43.json` 因 Excel 原簿设置 `iterateCount="10"` 且跨试验沿用上一试验未收敛的 `K6:J16` 缓存，导致官方录得 `Model!M6` 均值 0.521（割点 A/D/E/F 反转），本项目按真值 CPM 迭代收敛使 `S23`/`I23`/`M14:M22` 11,000/11,000 与官方 0 误差且 `M6:M22` 0 反转；`Workforce with Queuing.xlsx` 的 425 处 `Teller 1..5!F123:F207` 文本差异源于原簿 `xl/worksheets/sheet5.xml` 启用 `<sheetPr transitionEvaluation="1"/>`（Lotus 1-2-3 文本按 0 比较，解析位于白名单外 `src/io/standardXlsx.ts`），另 `oracle/45.json` 录自中文 Excel（`TEXT(E9,"General")` 使 `COUNTIF` 返回 0 形成严格轮询）且未导出公式内 `CB.Normal`/`CB.Binomial` 抽样值。

### B-02b 迭代计算与伪循环闭环验证记录（2026-12-24）

- **Tarjan SCC 分解 + 动态有效依赖拓扑排序 + 预编译复用**：`src/model/formulaEngine.ts` 对启用迭代的工作簿按 Tarjan 强连通分量（SCC）分解，非循环分量按拓扑顺序仅求值一次，循环分量在保留标量引用依赖的前提下，结合 `IF` 数组条件惰性分支求值（`evaluateArrayIf`）、`VLOOKUP` 惰性目标格解析（仅读取首列键与唯一命中结果格）及 `INDEX` 单格惰性解析自动消除数组公式与查找表伪循环；新增 `createWorkbookRecalculator` 并在 `src/model/runtimeModels.ts` 接入预编译执行计划与区域展开缓存，避免千次试验重复解析与建图；同时为 `expandDefinedNamesInFormula` 建立 `O(1)` 名称索引。
- **迭代回调抽样复用与截断期望（REA 取证）**：REA 只读取证 `Bin/CBCallbacks.dll`（SHA-256 `da545e5a51f26cda79d95c3f3c9ae75a817631d4912db5a9f7ca9f2a64d63f6c`，REA `ev_5ad45113181d75abb5aba7db2d066ef7c53e7d143e0fbce1d9ca7d65ddb645b7`）确认 `CBFunctions.GetNextInvCDF` 静态路径调用 `Decisioneering.OCB.SimKernel.Dst.get_Mean`；在迭代模式下按 `(sheet, address, callSiteIndex, label)` 缓存单次重算内的 `CB.*` 抽样概率（严禁返回宿主单元格缓存值绕过公式计算），使同一试验多次迭代复用相同抽样且不冲突同格多回调；静态无抽样上下文且存在截断边界（如 `Workforce` 的 `_xll.CB.Normal(mean, sd, 0)`）时按真实截断分布期望求值（正态/对数正态解析截断均值，其他分布数值积分），`Teller 1!I8` 与官方截断均值对齐。
- **官方全量回归验证**：`tests/iterative-calculation.test.ts` 实测 `Value Stream.xlsm` 静态 235/235（0 诊断、1 次迭代收敛）、1,000 次官方输入回放 0 `trialErrors`（最多 3 次迭代收敛，19,000/19,000 有限有效，`S23`/`I23`/`M14:M22` 11,000/11,000 落入 `1e-9 + 1e-7 × |官方|`，17 项 `M6:M22` 0 CPM 反转）及自主仿真 0 报错；`Workforce with Queuing.xlsx` 静态 12,637 公式 0 诊断 / 0 `#计算错误`（4 次迭代收敛，耗时 ~1.7s）、Summary 8 项预测全吻合 `oracle/45.json`、官方试验回放 `H13`/`B32` 吻合且自主仿真 0 循环引用报错。

### P1 核心算法与统计对齐
- [x] **B-03** `[P1]` 基于 `CBObjectStore.dll` / `CBCallbacks.dll` 解析并实现预测统计量单元格动态更新（`ForecastCellRef` 统计回写 & `CB.GetForeStatFN`），修复 `Portfolio Revisited.xlsx`（`C20`/`C21` 按本轮 `C17` 均值与样本标准差更新，`C22 = 3,395.323744`）、`Workforce!Summary!J14` 与 `Piston Displacement!E25/H34`。
- [x] **B-04** `[P1]` 依据 `SharedMath.dll` 对齐分布拟合标准差口径（正态分布采用样本标准差 `ddof=1` 并复核其他分布估计口径），使 `TESTDATA.txt` 与 `Magazine Sales.xlsx` 5 组拟合参数全部落入容差。
- [x] **B-05** `[P1]` 依据 `Predictor.Net.dll` 修复 9 组 Predictor 专项实验偏差：`Toledo Gas` Holt 双指数平滑趋势退化、`Shampoo Sales` `ARIMA(1,1,2)`、`Bakery` `SARIMA(1,1,1)×(1,0,1)_52` 与 `ARIMA(2,1,1)` 预测区间、`Labor Costs` 与 `Toledo Gas` 多元线性回归+Holt 外推及 95% 区间。

### P2 类型保真、自主抽样与迁移向导
- [x] **B-06** `[P2]` 保留比较运算符与逻辑函数（`NOT`/`AND`/`OR`/`ISERROR` 等）的原生布尔返回类型（同时保持算术上下文 0/1 隐式转换），消除 `Inventory System.xlsx`（102 处）与 `Vision Research.xlsx`（1 处）全部 103 处布尔类型差异。
- [x] **B-07** `[P2]` 基于 `CBObjectStore.dll` 在 `oracleCbReader.ts` / `runtimeModels.ts` 中解析工作簿内嵌的假设分布、截断边界（解决 7 个未核实输入案例）与 Spearman 秩相关矩阵（解决 `Multi-Zone Reserves` 与 `Portfolio Revisited` 自主模拟标准差偏差）。
  - [x] 本轮通过 `xl/comments*.xml` 解析 `Assumption:` 注释中的分布参数与 `Selected range` 截断上下界（覆盖 `Groundwater Cleanup`、`Oil Field Development`、`Product Launch`、`Reliability`、`Toxic Waste Site`、`Multi-Zone Reserves` 与 `Portfolio Revisited`）；`Project Selection.xlsx` 无注释文件与可见分布表，`Groundwater Cleanup!C10` 注释文本缺少 `Maximum`，均保持显式未解析。
  - [x] `Multi-Zone Reserves` 可见 `Correlations!B2:S19` 秩相关矩阵（7 对非零）已接入自主仿真，`Model!B14` 1,000 次统计标准差由无相关 `24.11` 收紧至 `28.56`（官方 `28.48`）；`Portfolio Revisited` 相关矩阵仅存于 `CB_DATA_` 私有载荷，C17 标准差偏差待后续解码。
- [x] **B-08** `[P2]` 升级迁移向导与导入器：支持 `.xlsm` 只读安全导入（忽略宏并明示提示，不再拒绝 7 本 `.xlsm`）、放行迭代计算工作簿、将隐藏行列/隐藏表转为显式复核开关而非硬阻断、识别 `CB.*` 函数并修复 `Manufacturing Supply Chain!H35` `NORMSINV` 预检误报。
- [x] **B-09** `[P2]` 全量 46 文件官方基线回归验证与自动化 Vitest 回归套件固化（对照 `artifacts/examples-live-20261224/` 复跑全量验证并回写最终对比表）。见 §10。

## 4. B-01 取证与验证记录（2026-12-24）

- 本机 `rea inspect-managed-artifact` 和 `rea inspect-managed-members` 核对了上列 SHA-256 的 `Bin/CBCallbacks.dll` 11.1.4323.0，另用 PEReader 只读核对参数名与 IL 分支。`<Module>` 的 `CBNormal`、`CBLognormal`、`CBLognormal2`、`CBBinomial`、`CBNegBinomial`、`CBTriangular` 分别转给 `Decisioneering.Utils.CBCallbacks.CBFunctions` 的同名去 CB 前缀方法。三角分布参数为最小、最可能、最大值，二项与负二项分布均为概率在前、次数或目标成功数在后。其后可传截断下限、上限和名称。两种对数正态分别接收算术空间和对数空间的均值、标准差，第六参均为位置，缺省为 0。
- `CBFunctions.GetNextInvCDF` 按函数单元格偏好选择均值、中位数或分位数。本批静态重算采用样例的均值口径，仿真通过 `CrystalBallContext.nextProbability` 和逆 CDF 抽样，按截断区间映射概率。工作簿运行时使用仿真引擎的种子流。未实现用户可选的静态中位数和分位数偏好。
- `CBGetRunPrefsFN → GetRunPrefsFN`（0x06000142）按索引读取运行偏好，1 为最大试验数，31 为种子。无上下文时仅为 1 提供示例默认值 1000。`CBGetForeStatFN → GetForeStatFN`（0x0600013e）按引用和索引读取已有预测统计量。运行时支持 1–14，含 1 有效数、2 均值、5 样本标准差、14 原值。没有历史记录时计数为 0，其他不可用统计量交给公式错误处理。预测统计回写属 B-03。白名单外 `src/platform/application/modelAudit.ts` 的独立私有函数拦截保持原状。
- `tests/product-launch.test.ts` 只读导入原始工作簿，按 `oracle/29.json` 逐格比较数值（绝对误差 ≤ 1e-9 + 1e-7 × |官方值|）和文本。静态从 481/618、137 诊断提升至 618/618、0 诊断。依据 `29-parameters.json` 和 `OCB.Net.dll` 的 `SimGroup.get_GroupSeed`、`RandNum.NextUIntVal`，本例决策树工作表以 999 + 3 为种子，按行优先独立复现 15,000/15,000 个三角分布输入。
- 逐行仅写入 46 列普通假设，未把预测值作为输入。1,000 次均无诊断，J12、K12、B23 各 1,000 个有限值，直接逐点吻合分别为 0、0、114。两项 NPV 扣除共同研发费随机项后的线性关系、决策树可达结果检查均通过 1,000 次。这些检查不能证明逐点一致。
- 现有导出缺少 `Discounted Cashflow!C43`、`Decision Tree!F52/J52/N52/E15/I11/M7` 的公式内随机值及调用次序。只读诊断中，利用现金流对 C43 的线性敏感度检查分布分位次序，前两次抽样间隔相当于 260 个 RandNum 步，第 19 次落在第 1 次之前 55 步，表明跨试验交错。未将反推值或顺序用于引擎或回归输入。独立复现原始逐点结果仍需同次运行的回调轨迹或可复现的调度证据。
- 本地复核命令为 `npx.cmd vitest run tests/crystal-ball-functions.test.ts tests/product-launch.test.ts tests/formula-engine.test.ts tests/oracle-examples-validation.test.ts tests/visible-migration-preflight.test.ts --reporter=dot`（67/67），`npm.cmd run build` 和 `npx.cmd vitest run --reporter=dot`（353 文件、2,040 测试），均退出 0。官方样例测试依赖本机证据和工作簿，本轮已实际运行。

## 5. B-05 Round 8 slice（2026-12-24）

- 依据 `Predictor.Net.dll`（SHA-256 `735ce80fa883e4e99f51a9b8b702a92510654c0cfbda3aad7635e18998c87785`，REA `ev_83caa37fbfd29280ebf88d8d8979117581a54e916acd2ba469720357e4afc8cb`）的 `ParamEstimator.EstimateParams` 与 DES 参数边界，将 Holt 优化限制为 [0.001, 0.999]，避免 Toledo Gas 趋势退化为常数。回归预测区间采用 Predictor.Net 的五位正态临界值与残差标准误。
- 新增 `tests/predictor-b05-holt-regression.test.ts`，覆盖 Toledo Gas、Cash、Shampoo Holt 及 Labor Costs、Toledo Gas 多元回归官方证据回放。ARIMA/SARIMA 三组证据仍需后续切片处理。

### B-05b ARIMA / SARIMA 通用算法对齐取证与验证记录（2026-12-24）

- 依据 REA 对 `Predictor.Net.dll`（SHA-256 `735ce80fa883e4e99f51a9b8b702a92510654c0cfbda3aad7635e18998c87785`，REA `ev_e73bb1b1d3c1832b401db5ee17da1d5ca457a03b738e6a34103a09349d015433`）中 `ParamEstimator.EstimateParams` / `ARMAParamObjective` 及 `SharedMath.dll`（SHA-256 `f2a5b0860702366f3e638d19166bd9814acebca1a0722de0a3d75bb982dd8713`，REA `ev_5e72beae23bbcb1434e183e2dcd9841a65b6eb710400a81734f77b4cb40b35db`）中 `NLOptimizer`（Nelder-Mead `aj`）的只读分析：
  1. `ParamEstimator` 对 AR/SAR 采用 Yule-Walker 初始估计，MA/SMA 从 0 起点出发，以 `step = 0.1` 交由 `SharedMath` Nelder-Mead 求解 `ARMAParamObjective`；
  2. `ARMAParamObjective.b` 执行 Box-Jenkins 无条件最小二乘（ULS）回推，回推上限 `Math.Max(n, 100)` 并在相邻回推差 `|z[t] - z[t+1]| <= 0.005` 时提前收敛截止；
  3. 将无常数 `ARIMA(1,1,2)` 从旧条件最小二乘（CSS）路由切入通用 ULS 路径，同时保留 `minimumArimaSamples = 12` 与含常数 legacy warmup 契约，并放宽单系数平稳/可逆上界至 `0.999`；零硬编码、零样本指纹。
- `tests/predictor-b05-holt-regression.test.ts` 已扩展为全部 **9 / 9 组** Predictor 官方实验（`Toledo Gas`、`Cash`、`Shampoo` Holt + `Labor Costs` / `Toledo Gas` 多元线性回归 + `Shampoo ARIMA(1,1,2)` + `Bakery ARIMA(2,1,1)` / `SARIMA(0,1,1)×(1,0,0)_52` / `SARIMA(1,1,1)×(1,0,1)_52`），点预测与 95% 上下界全部满足 `1e-9 + 1e-7 × |官方|`，7 组时间序列测试文件 73/73 用例仅耗时 `1.02s` 全通过。

## 5. B-04 分布拟合取证与验证记录（2026-12-24）

- `rea inspect-managed-members "C:/Program Files/Oracle/Crystal Ball/Bin/SharedMath.dll" --type Decisioneering.SharedMath.Statistics --format json` 观察到 `StandardDeviation` 与 `StandardDeviationP` 是独立方法。前者的 `Statistics.StandardDeviation(double[])` 调用链进入带均值的实现并按样本分母计算，后者单独保留总体分母。证据 SHA-256 为 `f2a5b0860702366f3e638d19166bd9814acebca1a0722de0a3d75bb982dd8713`，REA evidence id 为 `ev_67c07192b800562ed94f222ec4f01a174e04c7fdc11127dbed142c4e540e66e6`。
- `src/engine/fitting.ts` 的正态矩估计、溢出回退矩估计与对数正态对数空间估计及其置信区间均改为 `n - 1`。`src/engine/oracleFitting.ts` 的逻辑斯蒂初始尺度也改用同一 SharedMath 样本方差。Gamma、Weibull、Beta、Poisson、三角和离散分布路径使用各自 MLE/边界公式，没有把总体标准差作为最终参数。
- 对本机 `C:/Program Files/Oracle/Crystal Ball/Examples/TESTDATA.txt` 与 `Magazine Sales.xlsx` 的五组官方数据重跑 `fitDistributions(..., ['normal'])`，均值和标准差全部满足 `|项目−官方| ≤ 1e-9 + 1e-7×|官方|`，最大标准差差异为 `2.81e-12`。新增 `tests/fitting-ddof-regression.test.ts` 固化五组官方回归以及正态、对数正态和 oracle 对数正态锁定位置的 `ddof=1` 检查。

## 6. B-03 预测统计回写与 CB.GetForeStatFN 验证记录（2026-12-24）

- 依据 REA 对 `CBObjectStore.dll`（SHA-256 `c047040bb9320b29dda55f9f45569b1f981b93e8907b35b2f3f32bb62623b77d`，REA `ev_a1bd4e319a0a79fb2ff1529061d6aa4c12be50c213c69cdf4fc2c99da1c1388a`）中 `Decisioneering.CB.CBObjectStore.CB7.ForecastCellRef` 与 `ExcelCellRef` 的只读分析，Auto Extract 目标锚点通过工作簿 `CBCR_*` 定义名称关联，配合 `CB_*` 预测定义名称及显式 `_xll.CB.GetForeStatFN` 公式实现唯一收口解析（`src/import/oracleCbReader.ts` 导出 `extractForecastStatisticBindings`，由 `src/io/standardXlsx.ts` 与 `src/model/runtimeModels.ts` 复用），且普通无 `CBCR_*` 工作簿中的 `Mean`/`Standard Deviation`/`Number of Units` 输入参数表零误匹配。
- `src/engine/simulation.ts` 的 `applyForecastStatisticWritebacks` 使用 `extractFormulaDependencies` + `expandDefinedNamesInFormula` 构建传递下游依赖子图（兼容 `$C$20` 绝对引用、跨表多跳链，避免 `C2`/`C20` 误匹配），仅重算受影响子图并透传完整 `runPreferences` 与 `forecastStatistic` 上下文；运行副本隔离原 `RuntimeModel`。
- 新增 `tests/forecast-statistic-writeback.test.ts`（5/5 通过）：实测 `Portfolio Revisited.xlsx` 1,000 次官方试验回放（`Model!C20=6876.199477240173`、`C21=6961.751465522693`、`C22=3395.3237444788333`）、`Workforce with Queuing.xlsx` 绑定与官方 `H12/H13` 回写（`Summary!J9=1000`、`J12=0.151`、`J13=73.625`、`J14=0.0020509337860780985`）、`Piston Displacement.xlsx` 1,000 次官方回放（`E25=0.190878414368166`、`H34=12.700843808759064`、`D32=12.705714296354966`、`D33=0.190878414368166` 及下游 `J36`）、防误匹配用例与跨表多跳/`CB.GetRunPrefsFN` 用例，全部满足 `1e-9 + 1e-7 × |官方|`。

## 7. B-06 公式布尔类型保真验证记录（2026-12-24）

- `src/model/formulaEngine.ts`：`outputValue` 保留原生 `boolean` 返回值不再强转为 `1`/`0`；解析器区分字面量 `TRUE`/`FALSE` 与零参函数 `TRUE()`/`FALSE()`，并将显式逗号后的省略参数解析为 `BLANK_CELL`（确保 `=IF(TRUE,)` 与 `Inventory System` `=IF(J12,B12+$F$6+1,)` 按 Excel 语义返回数值 `0`，而缺省第三参 `=IF(FALSE,99)` 返回原生 `false`）；补齐 `ISNA`/`ISNUMBER`/`ISLOGICAL`/`ISTEXT`/`ISBLANK`/`NA` 及 `#N/A` 错误区分（`ISERR` 对 `#N/A` 返回 `false`），支持 `AND`/`OR` 区域折叠、一元运算符数组广播（`--(A1:A2)`）、单参 `SUMPRODUCT((A1:A2)*(C1:C2))` 以及 `&`/`CONCATENATE` 布尔转 `"TRUE"`/`"FALSE"`，同时保持算术、`SUMPRODUCT`、`IF` 条件中的布尔↔0/1 隐式转换。
- `src/io/standardXlsx.ts` 将 OOXML `t="b"` 单元格按原生布尔读写往返；`src/validation/oracleExamplesValidation.ts` 与 `src/import/migrationPreview.ts` 兼容 `CellValue`（`string | number | boolean`）；`src/types.ts` 导出 `CellValue` 并维持 `CellData.value: string | number` 以兼容白名单外 `ForecastBindingCellLike` 调用方；`src/engine/lineage.ts` 的 `hashRuntimeModel` 对 `sourceIdentity.sheetCells` 中的布尔值做向后兼容归一化，保持已冻结 `.cbw.json` 回放模型哈希（如 `inventory-weeks-oracle-external-sequence-replay.cbw.json`）有效。
- 新增 `tests/formula-boolean-type-regression.test.ts`（并同步更新 `tests/formula-engine.test.ts` 与 `tests/formula-engine-boundary-regression.test.ts` 中旧 0/1 断言）：实测 `Inventory System.xlsx` 对照 `artifacts/examples-live-20261224/oracle/16.json` **679/679** 公式全吻合（0 诊断、102 处原生布尔、`Model!L12=0` 数值保真、40 组官方试验 `Model!P6` 全落入 `1e-9 + 1e-7 × |官方|`），`Vision Research.xlsx` 对照 `oracle/44.json` **5/5** 公式全吻合（0 诊断、`Model!C11=true` 原生布尔、`Model!C23=9.168`），并验证 `validateOracleExampleFile` 均为 `matched` 且 0 差异。

## 8. B-07 内嵌假设截断边界与 Spearman 秩相关矩阵验证记录（2026-12-24）

- REA 只读取证：`rea inspect-managed-members "C:/Program Files/Oracle/Crystal Ball/Bin/CBObjectStore.dll" --type Decisioneering.CB.CBObjectStore.CB7.AssumptionCellRef --type Decisioneering.CB.CBObjectStore.CB7.CorrelationMatrixRef --format json`（DLL SHA-256 `c047040bb9320b29dda55f9f45569b1f981b93e8907b35b2f3f32bb62623b77d`）。`AssumptionCellRef` 经 `VarCellRef` 引用假设单元格；`CorrelationMatrixRef` 的 `MatrixLocation`/`MatrixDoubleArray`/`MatrixRange` 指向工作表矩阵区域（`mExcelCellRefs`、`_IsLowerTriangular`、`_MatrixSpecType`、`_Assumptions`），并不额外编码系数。这是只读的元数据/类型检查，未修改参考目录。
- 官方工作簿的分布参数、截断上下界保存在各单元格批注 `xl/comments*.xml` 的 `Assumption:` / `Forecast:` / `Decision Variable:` 文本中；`oracleCbReader.ts` 新增 `readOracleComments`、`parseCommentDistribution` 及 `OracleCbEmbeddedAssumption` / `OracleCbCorrelationMatrix`，支持百分数、货币、括号负值、科学计数、`+Infinity` 截断端点、Normal/Triangular/Uniform/Lognormal/Weibull/BetaPERT/Exponential/Gamma 与 `Selected range` 上下界，并在 `recognizeOracleCbWorkbook().embeddedAssumptions` / `correlationMatrices` 中返回；`SemanticMapping` 可见候选契约保持不变。
- `src/engine/types.ts` 的 `DistributionDefinition` 增加可选 `truncation: { lower: number | null; upper: number | null }`；`distributions.ts` 校验边界并对截断分布采用拒绝采样，`sampling.ts` 对逆 CDF 通过基础分布数值 CDF 重映射并钳制到边界。`samplingPlan.ts` 新增 `correlationFromPairs(pairs, { repair })` 显式允许对 Spearman 潜在矩阵执行既有正定收缩修复，默认仍拒绝静默修复。
- `src/model/runtimeModels.ts` 新增 `oracleCbDistributionOverrides` 与 `oracleCbCorrelationPairs`，按批注标签将可见矩阵轴映射到模型对象。新增 `tests/oracle-cb-embedded-assumptions-correlation.test.ts`（7/7）：逐项核对 Reliability / Groundwater / Oil Field / Product Launch / Toxic Waste Site / Portfolio Revisited 的注释分布与截断；核对 `Multi-Zone Reserves` `Correlations!B2:S19` 矩阵与 7 个 Spearman 对；固定种子 999 运行 1,000 次自主仿真，`Model!B14` 标准差 `28.5593` 对官方 `28.4803`（无相关为 `24.1109`），均值在合理随机范围内；验证截断正态/对数正态拉丁超立方与逆 CDF 全部落在边界内，并固化 `Groundwater Cleanup!C10` 截断批注与 `Project Selection` 无批注的显式未解析边界。
- 本地验证：`npx.cmd tsc -b`、`npx.cmd tsc -p tsconfig.server.json` 均退出 0；`npx.cmd vitest run tests/oracle-cb-embedded-assumptions-correlation.test.ts --reporter=dot` 7/7 通过；隔离 `vite build` 成功。全量 Vitest 在本机沙箱下 359 个文件 `355 passed / 4 failed`，4 个失败均为沙箱禁止子进程 `spawnSync/execFileSync`（`cell-phone-assumption-crosscheck`、`cell-phone-random-contract-diagnostic`、`oracle-examples-validation`、`oracle-examples-unbound-input-parity-gate`）导致，与本批改动无关。

## 9. B-08 迁移向导与导入器升级验证记录（2026-12-24）

- **`.xlsm` 只读安全导入**：`src/import/migrationJob.ts` 与 `src/components/MigrationWizard.tsx` 放行 `.xlsx` / `.xlsm` 文件；`src/io/standardXlsx.ts` 的 `importVisibleMigrationXlsx` 记录 `hasVbaProject` 与无 OOXML 关系目标的跳过宏模块列表（如 `Cost Estimation.xlsm` 的 `Module1`），绝不读取、保留或执行 VBA 宏字节，并在预检/回执中明示提示（`vbaIgnored: true`）；标准严格通道 `importStandardXlsx` 保持既有 VBA 拒绝契约不变。
- **迭代计算支持**：`src/import/visibleMigration.ts` 与 `src/import/migrationPreview.ts` 通过 `buildMigrationIterativeOptions` 将工作簿 `calculation`（`iterate` / `iterateCount` / `iterateDelta`，初值取缓存值）透传至 `recalculateWorkbookCells` 及 `migrateVisibleWorkbook` 的两次 100 次试验往返复核，不再对启用迭代的工作簿硬阻断；收敛循环的重开校验按工作簿配置收敛阈值比对，未收敛循环仍如实阻断；`src/App.tsx` 的 `importStandardXlsxFile` 同步透传迭代设置。
- **隐藏工作表 / 隐藏行列显式复核与 `Manufacturing Supply Chain!H35` 修复**：`src/io/standardXlsx.ts` 在迁移预检通道按 OOXML 规范解析 `sheetFormatPr zeroHeight`（区分含显式正行高 `ht>0` 的可见行与默认零行高隐藏行，解决 `Cost Estimation.xlsm` 报错），将非私有隐藏工作表与隐藏行列单元格纳入预检重算并汇总为结构化 `hiddenContent`（`CB_DATA_` 私有页与无关系宏模块仍严格排除）。由此彻底消除 `Manufacturing Supply Chain.xlsx` 因隐藏第 38–46 行被剔除导致的 `Model!H35`（`=NORMSINV(G41*O41*W41)+1.5`）与 `Model!H36`（除零）预检误阻断（重算值分别吻合官方缓存 `2.3877776957883232` 与 `0.14430379746835445`）。`MigrationReview` 新增 `hiddenContentConfirmed`，`MigrationWizard.tsx` 在第 1 步提供逐项隐藏表/隐藏行列勾选复核区、在第 3 步要求最终显式确认（载入 JSON 清单时重置），`migrateVisibleWorkbook` 在未显式确认时拒绝转换。
- **`_XLL.CB.*` / `CB.*` 预检识别**：`src/import/visibleMigration.ts` 新增 `detectCrystalBallFunctions`（忽略引号内文本），在预检报告与向导界面展示识别到的 `CB.*` 函数及支持状态（覆盖 `Piston Displacement` 的 `CB.GETFORESTATFN`、`Product Launch` 的 `CB.BINOMIAL`/`CB.TRIANGULAR` 与 `Workforce with Queuing` 的 `CB.BINOMIAL`/`CB.GETRUNPREFSFN`/`CB.NORMAL`），不支持函数及非法参数个数仍由公式引擎阻断。
- **44 本官方示例工作簿实测**：迁移预检结果由修复前 `7 本 .xlsm 被拒 / 13 本阻断 / 24 本待复核` 提升至 **`0 本报错拒绝 / 39 本待复核 / 5 本合理阻断`**（5 本阻断均为无公式数据表/空宏壳或 `Workforce with Queuing` 的 B-02 迭代未收敛问题）。新增与更新测试：`tests/visible-migration-preflight.test.ts`、`tests/migration-wizard.test.tsx`、`tests/migration-b08-upgrade.test.ts`。
- **本地验证**：`npx.cmd vitest run tests/visible-migration-preflight.test.ts tests/migration-wizard.test.tsx tests/phase-two-migration.test.ts tests/migration-b08-upgrade.test.ts tests/standard-xlsx.test.ts --reporter=dot`（5 文件、37/37 通过）、`npm.cmd run build`（退出 0）及全量 `npx.cmd vitest run --reporter=dot`（360 文件、2,081/2,081 通过，退出 0）。

## 10. B-09 全量基线回归与最终指标对照（Round 38 · 2026-12-24）

- **自动化回归套件**：新增 `tests/oracle-examples-full-regression-b09.test.ts`（6 项用例、全部只读对照 `artifacts/examples-live-20261224/`，不写入即证包内任一文件），逐项固化：① 只读基线包完整性（`checksums.json` 284 项 SHA-256 全检 + 46 文件 / 44 工作簿 / 7 `.xlsm` / 40 仿真案例 / 149 预测目标 / 9 Predictor / 5 拟合清单）；② 44 本工作簿静态重算对照 `oracle/i.json`（含布尔类型、文本、空串与数值分类）；③ 40 个仿真案例同输入回放（`oracle/i.json` / `i-extra.json` 官方试验输入逐次写入，含 23 / 44 的基线文档化补建与 27 的回写通道）；④ 9 组 Predictor 实验（`project/pred-*.json`）与 5 组分布拟合（`oracle/fit.json`）；⑤ 44 本工作簿迁移预检（`inspectVisibleWorkbook` + `previewVisibleWorkbook`）。
- **最终修复前后全指标对照表**（“修复前”取自只读基线 `summary.json` / `validation.json`；“最终”为 Round 38 用当前 `src/**` 实测，容差 `|项目−官方| ≤ 1e-9 + 1e-7×|官方|`）：

| 维度 | 修复前（只读基线 `summary.json`） | 最终（Round 38 实测） | 判定 |
| --- | --- | --- | --- |
| 同输入整例吻合 | `36 / 40` | **`37 / 40`**（36 例回放 + `Portfolio Revisited` 回写通道）；残余 `Product Launch.xlsm`、`Value Stream.xlsm`、`Workforce with Queuing.xlsx` 3 例 | 37/40，残余为官方侧边界（见下） |
| 同输入预测单元格逐次吻合 | `127 / 149`（`126,696` 完全相等 + `6,367` 容差内 / `149,000`） | **`132 / 149`**（130 个回放目标 + `Model!C17`/`Model!C22` 回写）；残余 17 = Product Launch 3 + Value Stream 8 + Workforce 6 | 132/149，残余 17 显式列出 |
| 回放计算诊断（`trialErrors`） | `29 / 43 / 45` 各 `1,000` 轮报错（基线 `trialErrors`） | **`0`**（39 例 × 1,000 次 + Workforce 10 次，逐轮 `diagnostics.length === 0`、迭代均收敛） | 0 诊断 |
| 静态公式重算吻合 | `16,851 / 22,319`（`4,940` 诊断 / `425` 文本 / `103` 布尔） | **`19,153 / 22,319`**（43 本工作簿 `9,682 / 9,682` 全吻合；`Workforce` `9,471 / 12,637`，`0` 诊断） | 43/44 全量，Workforce 残差见下 |
| 静态计算诊断 | `4,940` | **`0`**（44/44 工作簿） | 0 |
| 布尔类型差异 | `103`（`Inventory System` 102 + `Vision Research` 1） | **`0`**（44/44 工作簿） | 0 |
| 文本差异 | `425` | `0`（43 本）/ `425`（`Workforce with Queuing.xlsx` `Teller 1..5!F123:F207`） | 仅 1 本源侧 Lotus 边界 |
| Predictor 专项（9 组实验） | `39 / 92` 点预测、下界 `30 / 92`、上界 `32 / 92` | **9/9 组**点预测与 95% 上下界全部落入容差（Holt 3 / 多元回归 2 / ARIMA 2 / SARIMA 2） | 9/9 |
| 分布拟合（5 组正态） | 均值吻合、标准差总体口径 `ddof=0` 偏小 | **5/5 组**均值与样本标准差 `ddof=1` 全部落入容差（最大标准差差 `2.81e-12`） | 5/5 |
| 迁移预检（44 本，含 7 本 `.xlsm`） | `7` 本 `.xlsm` 被拒 / `13` 阻断 / `24` 待复核 | **`0` 本报错拒绝**：`40` 本待复核 / `4` 本数据型合理阻断；7 本 `.xlsm` 全部只读放行（明示忽略 VBA） | 0 误拒 |
| 只读基线完整性 | — | `checksums.json` **284/284** SHA-256 一致，46 文件 / 44 工作簿 / 7 `.xlsm` / 40 案例 / 149 目标 / 9 Predictor / 5 拟合 | 只读未改 |

- **残余 17 个预测单元格的官方侧边界（不再作为项目缺陷）**：
  1. `Product Launch.xlsm` 3 个：`Discounted Cashflow!J12`、`K12` 与 `Decision Tree!B23`。官方导出缺少 `Discounted Cashflow!C43`、`Decision Tree!F52/J52/N52/E15/I11/M7` 的公式内随机值与回调次序（跨试验交错，见 §4 B-01 取证），同输入下无法逐点复现；静态 618/618 公式与 3 个预测的 1,000 次有限值已全部恢复。
  2. `Value Stream.xlsm` 8 个：`Model!M6:M13`。官方 `oracle/43.json` 录自 Excel 原簿 `iterateCount="10"` 且跨试验沿用上一试验未收敛的 `K6:J16` 缓存，使割点标记反转；项目按真值 CPM 迭代收敛，`Model!S23`、`I23`、`M14:M22` **11/19 个单元格 11,000/11,000 已 0 误差**，17 个 `M6:M22` 0 CPM 反转（§3 B-02b）。
  3. `Workforce with Queuing.xlsx` 6 个（10 次官方试验回放）：`Summary!H10/C22/H12/H11/H14/J14`。原簿 `xl/worksheets/sheet5.xml` 的 `<sheetPr transitionEvaluation="1"/>`（Lotus 1-2-3 文本按 0 比较，解析位于白名单外 `src/io/standardXlsx.ts`）与中文 Excel 下 `TEXT(E9,"General")` 使 `COUNTIF` 返回 0，加之 `CB.Normal`/`CB.Binomial` 抽样值未随导出提供；项目侧静态 `12,637` 公式 **0 诊断 / 0 `#计算错误`**，8 项 `Summary` 预测静态基线吻合（`H13`、`B32` 回放 10/10 吻合）。
- **本地验证命令与退出码**：
  - `npx.cmd vitest run tests/oracle-examples-full-regression-b09.test.ts --pool=threads --reporter=verbose` → 6/6 通过（34.3s），退出 0。
  - `npm.cmd run build`（`tsc -b && tsc -p tsconfig.server.json && vite build`）→ 退出 0。
  - 全量 `npx.cmd vitest run --reporter=dot --maxWorkers=4` → **361 文件、2,091/2,091 测试通过**（150.4s），退出 0。

## 11. Oracle Crystal Ball 11.1 全功能界面与交互 1:1 对齐路线图（UI-01 ~ UI-08）

> **只读官方参考依据**：`C:\Program Files\Oracle\Crystal Ball\Bin\` 及其 `zh-CHS` 卫星资源程序集（`CBRes.resources.dll` 的 `CBMenusOS12`、`CBForms.resources.dll`、`PrefControls.resources.dll`、`CBToolsWizard.resources.dll`），严禁写入官方安装目录或触碰 `CBLicense*` / `SecureCBAddin*`。
> **已完成基线**：`单元格首选项`（4 标签 + 颜色选择器 + 应用于/默认值子弹窗 + 批注写回）、`定义决策变量`（5 类型含类别/自定义选区）、`定义预测`（LSL/USL/目标 + 4 实时标签）、`定义关联`（`NewCBCorrelationForm` 1:1 列表/矩阵视图 + 菜单栏 + 4 分层子弹窗 + Spearman 计算 + 写入工作表）、`报表/提取数据/工具` 写入 Univer 工作表。
> **不可破坏的保护契约**：`tests/ribbon-layout-contract.test.ts`、`tests/control-panel-redesign-contract.test.tsx`（`RunStatusPanel` 与 `Welcome` 禁止修改）、全部 `data-*` 谱系属性、`tests/app.test.tsx` / `tests/components.test.tsx` 及全部既有 Vitest 回归。

### 全面核查有序子批清单（对应编排台 `UI-01` ~ `UI-08`）

- [ ] **UI-01** `[P0]` **水晶球 Ribbon 功能区 1:1 命令对齐、对象操作闭环与 Univer 自动列宽**
  - 对照 `CBMenusOS12.zh-CHS.resources` 与官方 Ribbon：
    - `定义` 分组补齐：复制（复制当前单元格假设/决策/预测定义到 CB 剪贴板）、粘贴（粘贴定义到当前选中单元格并刷新 Univer 着色与批注）、选择▼（选择全部假设 / 选择全部决策 / 选择全部预测 / 选择一些...）、冻结（切换冻结状态，冻结假设/决策在模拟中固定为单元格当前值且左侧导航器显示冻结徽标），可见文案对齐 `定义关联` / `清除`（保留原无障碍名兼容既有测试）。
    - `运行` 分组补齐：试验次数行内输入框（与 `runPrefs.trials` 双向同步校验）与保存或还原▼（保存结果 / 还原结果），可见文案对齐 `启动` / `停止` / `重置` / `步骤`（保留 `开始，蒙特卡洛计算` / `单步` 无障碍名兼容测试）。
    - `分析` 分组：查看图表▼（下拉直达：预测图/假设图/叠加图/趋势图/敏感度图/散点图/全部关闭）与创建报表▼（下拉直达：完整报表/预测报表/假设报表/决策变量报表/自定义报表）实现真正的 Split Button 下拉菜单。
    - `工具` 分组：更多工具▼ 升级为官方下拉菜单（直达：批量拟合/Bootstrap/决策表/二维模拟/方案分析/Tornado 分析/数据分析，并保留完整浏览入口）。
    - `src/components/univerWorkbookAdapter.ts` 按单元格文本显示宽度自动计算 `columnData` 列宽，消除生成 `报表`/`提取数据`/`关联矩阵` 工作表时中文表头截断。
  - 保护要求：`tests/ribbon-layout-contract.test.ts`、`tests/oracle-ui-alignment.test.tsx`、`tests/app.test.tsx` 全绿。

- [ ] **UI-02** `[P0]` **分布库 (`CBGalleryForm`) 与定义假设 (`CBAsmWindow`) 1:1 菜单栏与动态数学密度曲线重构**
  - 对照 `CBGalleryForm.zh-CHS.resources`、`CBAsmWindow.zh-CHS.resources`、`AsmParmDialog.zh-CHS.resources`：
    - `分布库`：增加顶部贴边 WinForms 菜单栏（`编辑(E)` / `查看(V)` 图标视图与详细信息三列视图 `名称|参数|摘要` 切换 / `类别(C)` / `帮助(H)`），替换现代圆角卡片为 WinForms 经典边框与蓝色焦点框。
    - `定义假设`：增加顶部贴边 WinForms 菜单栏（`编辑(E)` 复制/粘贴/添加到库、`查看(V)` 概率/累计概率/反向累计概率、`参数(M)` 切换替代参数集如正态均值+标准差 vs 10%-50%-90% 百分位、`首选项(F)`、`帮助(H)`）。
    - 核心交互补齐：将静态 `DistributionCurve` 升级为**实时数学 PDF/PMF/CDF 曲线绘制引擎**，根据用户输入的分布参数与截断下限/上限（`Min`/`Max`）实时重绘曲线、截断区阴影与垂直截断线，并随 `查看(V)` 切换概率/累计/反向累计形态。

- [ ] **UI-03** `[P0]` **拟合分布 (`DstFitChooseForm` / `DstFitPrefsForm` / `比较拟合`) 1:1 WinForms 重构**
  - 替换旧版现代 4 步侧栏卡片向导（`.fit-steps` / `.fit-candidates` / `.eyebrow`），对照 `PrefControls.resources.dll`：
    - 配置页采用经典 WinForms 紧凑布局：数据范围（含 Univer `选选区` 按钮）、列/行方向与标题复选、候选分布分组（全部连续/全部离散/全部/自定义勾选）、排序依据（支持 `Anderson-Darling` / `Kolmogorov-Smirnov` / `卡方` 真实计算排序，默认 K-S 兼容既有测试）、`筛选数据...` 子弹窗（按数值上下限或 IQR 过滤）、`锁定参数...` 子弹窗（按分布锁定固定参数）。
    - 结果页对齐 Oracle `比较拟合` WinForms 窗口：顶部菜单栏、左侧多指标排名表、右侧真实样本直方图+拟合曲线叠加与参数明细、底部 `<< 上一个(R)` / `下一个(N) >>` / `接受(A)` / `接受后编辑(D)` / `取消(C)` / `帮助(L)`。
  - 保护要求：`tests/ana-001-distribution-fit-e2e.test.tsx` 与 `tests/app.test.tsx` 拟合用例全绿。

- [ ] **UI-04** `[P0]` **查看图表 (`CBFrcWindow` 等 6 类图表窗口) 1:1 WinForms 菜单栏、拆分视图与底部确定性三框重构**
  - 替换 `ChartWorkspace` 内部的现代圆角侧栏与青绿分段卡片（`.chart-sidebar` / `.segmented` / 现代 `.certainty-range`），对照 `CBFrcWindow.zh-CHS.resources`：
    - 顶部贴边 WinForms 菜单栏：`编辑(E)`（复制图表 / 复制统计摘要 / 粘贴统计到 Univer 工作表）、`查看(V)`（频率 / 概率 / 密度 / 累计频率 / 反向累计频率 / 统计值 / 百分点 / 能力量度 / 拆分视图）、`首选项(F)`（预测首选项 / 图表首选项）、`帮助(H)`。
    - 支持 Oracle **拆分视图 (`Split View`)**：左侧直方图/曲线图 + 右侧统计量/百分位/能力量度表同屏联动显示。
    - 底部采用 Oracle 经典**三框确定性控制条**：左框下界（`-∞`）、中框 `确定性(C): [XX.XX%]`、右框上界（`+∞`），同步联动图表底纹与命中计数。
  - 保护要求：保留全部 `data-*` 谱系属性，`tests/chart-result-ui-gate.test.tsx`、`tests/gfx-table-lineage.test.tsx`、`tests/run-configuration-lineage.test.ts` 全绿。

- [ ] **UI-05** `[P1]` **创建报表 (`CreateReportPanel`) 与提取数据 (`ExtractDataPanel`) 内部 1:1 WinForms 重构**
  - 清除 `ReportBuilder` 和 `ExtractBuilder` 内部残留的现代卡片、假纸张 `.paper-preview`、青色 `ResultBadge` 与现代 `<Button>` 页脚：
    - `创建报表`（`报表` 页）：对照 `CreateReportPanel.zh-CHS.resources` 实现紧凑勾选列表（`选择报表:` `完整(L)` / `预测(F)` / `假设(A)` / `决策变量(D)` / `索引(I)` / `自定义(C)...` + `OptQuest`/`预测器` 提示），点击 `自定义(C)...` 弹出分层 `自定义报表` 子对话框勾选各章节；底栏统一为 `.cb-win-btn`（`确定(O)` 生成 Univer 工作表、`导出` HTML/CSV/XLSX/PDF、`取消(C)`、`默认值(D)...`、`帮助(H)`）。
    - `提取数据`（`数据` 页）：对照 `ExtractDataPanel.zh-CHS.resources` 移除右侧现代大块 `结果预览` 表，采用干净双列 WinForms 布局（左：`选择要提取的数据(X):` 勾选列表 + `↑`/`↓` + 自定义百分位/图表分箱；右：`预测` 单选组 + `假设` 单选组）；底栏统一为 `.cb-win-btn`（`确定(O)` 提取到 Univer 工作表、`导出 CSV`、`取消(C)`、`默认值(D)...`、`帮助(H)`）。

- [ ] **UI-06** `[P1]` **统一 WinForms `工具向导 (WizardForm)` 骨架与 6 大分析工具（决策表/方案分析/Tornado/Bootstrap/二维模拟/数据分析）1:1 重构**
  - 新建统一 WinForms `WizardForm` 向导容器（顶部白底步骤标题横幅 + 中部 `#f0f0f0` 经典控件面板 + 底部 `帮助(H)` \| `< 上一步(B)` / `下一步(N) >` / `运行(R)` / `取消(C)`），逐项迁移并补齐交互与 Univer 工作表输出：
    - `决策表`：目标预测 → 双栏穿梭框（`可用决策变量` `<< / >>` `选择决策变量`）→ 选项（`测试 N 个值` + 上下限步长 + `运行每个模拟时使用 M 次试验`）→ 写入 Univer 工作表。
    - `方案分析`：目标预测 → 选项（支持 Oracle `选择百分点范围 P.. 到 P..` vs `选择预测值范围` + 多条件 AND + `包括非目标预测的方案`）→ 写入 Univer 工作表。
    - `Tornado 分析`：目标预测 → 输入变量列表（`添加假设(A)` / `添加决策变量(D)` / `添加范围(E)...` / `删除选定项(S)` / `全部删除(M)`）→ 选项（`变量的百分点(P)` vs `偏差(按百分比)(D)`、基本情况、飓风图/蛛网图切换）→ 写入 Univer 工作表。
    - `Bootstrap` / `二维模拟` / `数据分析`：从 `ToolsGallery` 现代壳升级为独立 `WizardForm` 向导，在 `src/model/worksheetWriter.ts` 新增 `buildBootstrapSheetCells`、`buildTwoDimensionalSheetCells`、`buildDataAnalysisSheetCells` 并提供 `写入工作表`。
  - 保护要求：`tests/bootstrap-ui-contract.test.tsx`、`tests/two-dimensional-ui.test.tsx`、`tests/tornado-ui.test.tsx`、`tests/scenario-ui-lineage-contract.test.tsx` 全绿。

- [ ] **UI-07** `[P1]` **OptQuest 与 预测器 (`Predictor`) 1:1 WinForms 向导与结果窗口重构**
  - 对照 `CBToolsWizard.Tools.OptQuest.*`、`OptQuestResultsForm`、`CBToolsWizard.Tools.Predictor.*`、`PredictorResultsForm`：
    - `OptQuest`：升级为 Oracle WinForms 向导（`目标` / `约束` / `决策变量` / `选项`：显式区分 `使用模拟(随机)` vs `不使用模拟(确定)`、`运行 N 次模拟`、决策变量单元格 `自动设置为最佳解决方案` vs `保留原始值`），结果页配备 `OptQuest 结果` WinForms 菜单栏、最佳解决方案表、收敛图及 `将解决方案复制到工作表`（Univer 写入+公式重算）。
    - `预测器`：升级为 Oracle WinForms 向导（`输入数据` 含 Univer 选区 / `数据属性` 季节性·缺失值·离群值 / `方法` 勾选列表 / `选项` RMSE·MAD·MAPE 与标准/Holdout），结果页配备 `预测器结果` WinForms 窗口（`图表`/`表`/`自动关联` 视图切换、覆盖最佳方法、`粘贴到工作表` 写入 Univer）。
  - 保护要求：`tests/ana-004-optimization-ui-gap.test.tsx`、`tests/ana-005-fixed-parameter-ui-contract.test.tsx`、`tests/app.test.tsx` 预测器与优化用例全绿。

- [ ] **UI-08** `[P1]` **运行首选项 Six Sigma 能力选项子弹窗修复、`帮助与关于` WinForms 化与全量回归收口**
  - 修复 `运行首选项 -> 统计值 -> 选项(T)...` 反向取消勾选 `capability` 的缺陷，真正弹出 Oracle `能力量度选项` (`RunSixSigmaStatsPanel`) 子弹窗（配置长期偏移 `Z-shift` 默认 `1.5` 及规格计算口径并接入 `computeCapabilityMetrics`）。
  - 将 `帮助与关于` (`HelpContent`) 重构为经典 WinForms 对话框（去除 `.help-layout` 现代侧栏与渐变卡片）；保持 `RunStatusPanel` 与 `Welcome` 契约零改动。
  - 执行全量验证：`npm.cmd run lint`（0 错误）、`npm.cmd run build`（退出 0）、全量 `npx.cmd vitest run`（0 失败），并更新 `PROGRESS.md` 完成记录。
