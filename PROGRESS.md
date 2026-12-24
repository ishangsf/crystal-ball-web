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
- [ ] **B-01** `[P0]` 实现公式内 `CB.*` / `_xll.CB.*` 插件函数（`CB.Triangular`、`CB.Normal`、`CB.Binomial`、`CB.Lognormal`、`CB.Lognormal2`、`CB.NegBinomial`、`CB.GetRunPrefsFN`、`CB.GetForeStatFN`）及 `TEXT("Closed",0)` / `MAXA` / `COUNTIF` 边界，修复 `Product Launch.xlsm`（`0/3,000 → 3,000/3,000`，0 公式诊断）。
- [ ] **B-02** `[P0]` 对齐 Excel/CB 迭代计算（初值、Gauss-Seidel/依赖顺序、收敛判据、数组公式伪循环）并在运行时仿真接入迭代设置，修复 `Value Stream.xlsm`（`Model!M6:M16` 0 反转、`19,000/19,000`）与 `Workforce with Queuing.xlsx`（`8,000/8,000`、0 `#计算错误`、0 文本差异、自主模拟不报循环引用错）。

### P1 核心算法与统计对齐
- [ ] **B-03** `[P1]` 基于 `CBObjectStore.dll` / `CBCallbacks.dll` 解析并实现预测统计量单元格动态更新（`ForecastCellRef` 统计回写 & `CB.GetForeStatFN`），修复 `Portfolio Revisited.xlsx`（`C20`/`C21` 按本轮 `C17` 均值与样本标准差更新，`C22 = 3,395.323744`）、`Workforce!Summary!J14` 与 `Piston Displacement!E25/H34`。
- [ ] **B-04** `[P1]` 依据 `SharedMath.dll` 对齐分布拟合标准差口径（正态分布采用样本标准差 `ddof=1` 并复核其他分布估计口径），使 `TESTDATA.txt` 与 `Magazine Sales.xlsx` 5 组拟合参数全部落入容差。
- [ ] **B-05** `[P1]` 依据 `Predictor.Net.dll` 修复 9 组 Predictor 专项实验偏差：`Toledo Gas` Holt 双指数平滑趋势退化、`Shampoo Sales` `ARIMA(1,1,2)`、`Bakery` `SARIMA(1,1,1)×(1,0,1)_52` 与 `ARIMA(2,1,1)` 预测区间、`Labor Costs` 与 `Toledo Gas` 多元线性回归+Holt 外推及 95% 区间。

### P2 类型保真、自主抽样与迁移向导
- [ ] **B-06** `[P2]` 保留比较运算符与逻辑函数（`NOT`/`AND`/`OR`/`ISERROR` 等）的原生布尔返回类型（同时保持算术上下文 0/1 隐式转换），消除 `Inventory System.xlsx`（102 处）与 `Vision Research.xlsx`（1 处）全部 103 处布尔类型差异。
- [ ] **B-07** `[P2]` 基于 `CBObjectStore.dll` 在 `oracleCbReader.ts` / `runtimeModels.ts` 中解析工作簿内嵌的假设分布、截断边界（解决 7 个未核实输入案例）与 Spearman 秩相关矩阵（解决 `Multi-Zone Reserves` 与 `Portfolio Revisited` 自主模拟标准差偏差）。
- [ ] **B-08** `[P2]` 升级迁移向导与导入器：支持 `.xlsm` 只读安全导入（忽略宏并明示提示，不再拒绝 7 本 `.xlsm`）、放行迭代计算工作簿、将隐藏行列/隐藏表转为显式复核开关而非硬阻断、识别 `CB.*` 函数并修复 `Manufacturing Supply Chain!H35` `NORMSINV` 预检误报。
- [ ] **B-09** `[P2]` 全量 46 文件官方基线回归验证与自动化 Vitest 回归套件固化（对照 `artifacts/examples-live-20261224/` 复跑全量验证并回写最终对比表）。
