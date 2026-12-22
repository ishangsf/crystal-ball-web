# Crystal Ball 算法参考（逆向自 Oracle Crystal Ball 11.1.4）

本文档固化从 Oracle Crystal Ball 安装目录（`C:\Program Files\Oracle\Crystal Ball\Bin\`）逆向出的**算法定义**，作为本项目引擎（`src/engine/*`）与 Oracle 原版对齐的依据。

## 来源与方法

- 目标：Oracle Crystal Ball 11.1.4 的 .NET 托管程序集（静态元数据反编译，未加载/执行目标代码）。
- 关键程序集（均为 .NET Framework v4.0 CIL，强命名）：

| 程序集 | 版本 | 说明 |
|---|---|---|
| `OCB.Net.dll` | 11.1.4323.0 | 主 API，含仿真内核（4801 方法 / 310 类型） |
| `Predictor.Net.dll` | 11.1.4323.0 | 时间序列预测（1058 方法，Dotfuscator 混淆字符串） |
| `CBHelpers.dll` | 11.1.4323.0 | 预测/ARIMA 选项枚举、参数校验 |
| `Helpers.dll` | 11.1.4323.0 | 通用数学工具 |
| `CBPsi.dll` | 11.1.2.4 | 核心统计/仿真引擎（C++/CLI 混合模式） |
| `OptQuestNET.dll` | 6.6.1.16 | OptQuest 优化引擎 |

命名空间规律：`Decisioneering.OCB.SimKernel`（仿真）、`Decisioneering.OCB.OptKernel`（优化）、`Decisioneering.OCB.OcbManager`（管理/龙卷风）、`Decisioneering.OCB.Predictor`（预测）、`Decisioneering.CB.CBHelpers`（辅助）。

---

## 1. 分布引擎

### 1.1 分布类型 `SimKernel.DstTypes`（27 项，含哨兵；实际分布 24 个）

```
IGNORE=0, UNIFORM, TRIANGULAR, NORMAL, LOGNORMAL, PARETO, WEIBULL, GAMMA, BETA,
LOGISTIC, MIN_EXTREME, MAX_EXTREME, EXPONENTIAL, LO_MID_HI, LAMBDA, STUDENT,
CUSTOM, D_UNIFORM, D_POISSON, D_BINOMIAL, D_NEG_BINOM, D_GEOMETRIC, D_HYPERGEO,
D_YES_NO, BETAPERT, LAST_DST_TYPE
```

### 1.2 参数类型 `SimKernel.DstParmTypes`（61 项）

每个分布的精确参数化（`<前缀>_<参数>`）：

| 分布 | Crystal Ball 参数 |
|---|---|
| UNIFORM | `UNIFORM_MIN`, `UNIFORM_MAX` |
| TRIANGULAR | `TRIANGULAR_MIN`, `TRIANGULAR_LIKELIEST`, `TRIANGULAR_MAX` |
| BETAPERT | `BETAPERT_MIN`, `BETAPERT_LIKELIEST`, `BETAPERT_MAX` |
| NORMAL | `NORMAL_MEAN`, `NORMAL_STDDEV` |
| LOGNORMAL | `LOGNORMAL_LOG_MEAN`, `LOGNORMAL_LOG_STDDEV`, `LOGNORMAL_MEAN`, `LOGNORMAL_STDDEV`, `LOGNORMAL_GEO_MEAN`, `LOGNORMAL_GEO_STDDEV`, `LOGNORMAL_LOCATION`（7 套组合） |
| PARETO | `PARETO_LOCATION`, `PARETO_SHAPE` |
| WEIBULL | `WEIBULL_LOCATION`, `WEIBULL_SCALE`, `WEIBULL_SHAPE` |
| GAMMA | `GAMMA_LOCATION`, `GAMMA_SCALE`, `GAMMA_SHAPE` |
| BETA | `BETA_MIN`, `BETA_MAX`, `BETA_ALPHA`, `BETA_BETA` |
| LOGISTIC | `LOGISTIC_MEAN`, `LOGISTIC_SCALE` |
| EXTREME (min/max) | `EXTREME_LIKELIEST`, `EXTREME_SCALE` |
| EXPONENTIAL | `EXPONENTIAL_RATE`（**率 λ**，均值 = 1/λ） |
| LO_MID_HI | `LO_MID_HI_LO`, `LO_MID_HI_MID`, `LO_MID_HI_HI` |
| LAMBDA | `LAMBDA_LOCATION`, `LAMBDA_SCALE`, `LAMBDA_LAMBDA_1`, `LAMBDA_LAMBDA_2`（4 参数） |
| STUDENT | `STUDENT_MIDPOINT`, `STUDENT_SCALE`, `STUDENT_DEGREES` |
| D_UNIFORM | `D_UNIFORM_MIN`, `D_UNIFORM_MAX` |
| D_POISSON | `D_POISSON_RATE` |
| D_BINOMIAL | `D_BINOMIAL_TRIALS`, `D_BINOMIAL_PROB` |
| D_NEG_BINOM | `D_NEG_BINOM_PROB`, `D_NEG_BINOM_SHAPE` |
| D_GEOMETRIC | `D_GEOMETRIC_PROB` |
| D_HYPERGEO | `D_HYPERGEO_SUCCESS`, `D_HYPERGEO_TRIALS`, `D_HYPERGEO_POPULTN`, `D_HYPERGEO_PROB` |
| D_YES_NO | `D_YES_NO_PROB` |
| 截断（通用） | `LO_CUT`, `HI_CUT` |
| 哨兵 | `IGNORE` |

### 1.3 自定义分布 `SimKernel.CustomValue` / `CustomTypes` / `CustomParmSets` / `CustomParameters`

Crystal Ball 的 `CUSTOM` 分布由 `CustomValue`（值列表）+ `CustomParmSets`（概率/权重集）构成，支持任意离散/连续自定义形状，不等同于本项目的 `piecewise-uniform-mixture`。

### 1.4 本项目对照（`src/engine/distributions.ts`）

| Crystal Ball | 项目 | 状态 |
|---|---|---|
| NORMAL / TRIANGULAR / UNIFORM / BETA / BETAPERT / WEIBULL / GAMMA / LOGISTIC / STUDENT / PARETO / EXTREME(min/max) / BINOMIAL / NEG_BINOM / GEOMETRIC / YES_NO / D_UNIFORM | 对应 19 种 | ✅ 参数化一致 |
| EXPONENTIAL（RATE） | exponential（mean） | ⚠️ 口径相反（mean = 1/rate） |
| D_POISSON（RATE） | poisson（lambda） | 概念一致，命名不同 |
| LOGNORMAL（7 参数组合） | lognormal（location/logMean/logStdDev） | ⚠️ 缺 mean/stddev、geo_mean/geo_stddev 参数化 |
| D_HYPERGEO（含 PROB） | hypergeometric | ⚠️ 缺 prob 参数化 |
| LAMBDA（4 参数） | 无 | ❌ 缺失 |
| LO_MID_HI（3 参数） | 无 | ❌ 缺失 |
| CUSTOM | piecewise-uniform-mixture | ⚠️ 口径不同 |
| LO_CUT / HI_CUT | 无 | ❌ 缺失 |

---

## 2. 分布拟合 `SimKernel.FitTypes`（8 项）

```
IGNORE=0, CHI_SQ, CHI_SQ_P, KOLM_SMNV, ANDR_DARL, KOLM_SMNV_P, ANDR_DARL_P, AUTO_SELECT
```

- `CHI_SQ` / `CHI_SQ_P`：卡方检验（后者带 p 值）

> 2026-12-21 补充：`SimKernel.Distrib.Fit` 的 `compLnLikeGamma/Weibull/Beta/LNormal/Extreme` 已按 IL 逐字解码，项目新增 `src/engine/oracleFitting.ts` 提供对应对数似然与 Gamma/Weibull/Logistic MLE（支持 `DstFitLockParameters` 参数锁定），详见 [CRYSTAL_BALL_REA_ALGORITHM_ANALYSIS_2026-12-21.md](./CRYSTAL_BALL_REA_ALGORITHM_ANALYSIS_2026-12-21.md)。
- `KOLM_SMNV` / `KOLM_SMNV_P`：Kolmogorov-Smirnov
- `ANDR_DARL` / `ANDR_DARL_P`：Anderson-Darling
- `AUTO_SELECT`：自动择优

选择范围 `SimKernel.DistributionSelectionMethodType`：
```
NONE=0, AUTO_SELECT, ALL_CONTINUOUS, ALL_DISCRETE, SELECTED_DISTRIBUTIONS
```

本项目 `fitting.ts` 已实现 K-S（含 p 值、临界值）与 Anderson-Darling A² 统计量；2026-12-21 复核补充：`Fit.calcAndersonDarling` 对连续分布计算且 log 下限为 `5e-16`、`isDataNotSufficient` 要求 n≥3，`calcKolmogorovSmirnov` 从 i=1 起算；已对齐到 `andersonDarlingStatistic` 与新增 `kolmogorovSmirnovStatistic`。**仍缺 AUTO_SELECT 综合排名及 `fitWeibull/fitGamma/fitBeta/fitLogistic` 等 MLE 估计（对应 `compLnLike*`、`DstFitLockParameters`）。** `fitUniform` 端点外扩 `(max−min)/(n+1)/2` 已对齐。

---

## 3. 采样与随机数

### `SimKernel.SampleMethods`
```
value__=0, MONTE_CARLO, LATIN_HYPER
```

### `SimKernel.RandGenTypes`
```
value__=0, DEFAULT, FIXED_SEQUENCE, BUILT_IN
```

本项目：`samplingMethod: 'monte-carlo' | 'latin-hypercube'` ✅；产品默认随机数为 Pcg32，与 Oracle 原版不同。

> 2026-12-21 REA 二进制复核（详见 [CRYSTAL_BALL_REA_ALGORITHM_ANALYSIS_2026-12-21.md](./CRYSTAL_BALL_REA_ALGORITHM_ANALYSIS_2026-12-21.md)）：
> `OCB.Net.SimKernel.RandNum` 为模 2^31−1 的 Lehmer 乘法同余生成器，
> `state = (state * multiplier) % 2147483647`，默认乘数 `MULTIPLIER=62089911`（旧版 `CB5_MULTIPLIER=630360016`），
> `NextDoubleVal = NextUIntVal() / 2147483647.0`，`set_Seed` 直接令 `state = seed`；
> `RandSimple` 包装 `System.Random`；`Rand.GetRandomSeed` 用 `(tickCount*7141+54773) % 259200` 迭代。
> 项目已新增 `CbRandNum`（`src/engine/random.ts`）作为可选对齐实现，默认仍用 Pcg32 以保持既有结果版本。

---

## 4. 时间序列预测 `Predictor.Net`

### 4.1 算法类全集（`Decisioneering.OCB.Predictor.Algorithms.*`）

**ARIMA**（`Algorithms.ARIMA`）：
- `ARIMAMethod` / `AutomaticArimaMethod` / `CustomArimaMethod`
- `ARIMAModel`, `ARIMAModelProperties`, `ARIMAModelSelection`
- `ARIMAConstant`, `ARIMAOptions`, `BoxCoxTransformation`
- `ParamEstimator`, `ARIMATests`
- 数据变换：`DifferencedTSData`, `PowerTransformedTSData`, `ShiftedTSData`, `ScaledTSData`, `TransformedData`

**经典平滑法**（`Algorithms.ClassicMethods`）：
- `SingleExponentialSmoothingMethod`
- `DoubleExponentialSmoothingMethod`（= Holt）
- `SingleMovingAverageMethod`
- `DoubleMovingAverageMethod`
- `HoltWintersAdditiveMethod`
- `HoltWintersMultiplicativeMethod`
- `DampedTrendNonSeasonalMethod`
- `DampedTrendAdditiveSeasonalMethod`
- `DampedTrendMultiplicativeSeasonalMethod`
- `SeasonalMethod` / `AdditiveMethod` / `MultiplicativeMethod`（分解）

**回归**（`Regression`）：
- `StandardMethod`, `ForwardStepwiseMethod`, `IterativeStepwiseMethod`
- `ANOVAResult`, `RegressionResult`, `RegressionVariable`, `RegressionStep`

**数据筛查**（`DataScreening`）：
- `OutlierDetectionMethod`, `ValueAdjustmentMethod`, `NeighborInterpolationTypes`, `ScreenedDataPoint`

**特殊事件**（`SpecialEvents`）：
- `Event`, `EventAdjustment`, `EventResults`, `EventSet`, `EventStartPeriods`

**预测调整**（`ForecastAdjustment`）：`ForecastAdjustmentMethod`, `ForecastAdjustmentSettings`

### 4.2 关键枚举

**`ForecastTechniqueType` / `ForecastTechniqueEnum`**（验证技术）：
```
STANDARD=0, SIMPLE_LEAD=1, WEIGHTED_LEAD=2, HOLDOUT=3
```

**`ErrorMeasureType` / `ErrorMethodEnum`**（误差指标）：
```
MAD=1, MAPE=2, RMSE=3（ErrorMethodEnum: RMSE=0, MAD=1, MAPE=2）
```

**`ARIMAModelSelectionType`**（ARIMA 选模准则）：
```
BIC=0, AIC=1, AICc=2, ErrorMeasure=3
```

**`ARIMAOptionConstantType`**（常数项）：
```
Auto=0, Always=1, Never=2
```

**`ARIMAOptionBoxCoxType`**（Box-Cox 变换）：
```
Optimize=0, Log=1, Square=2, Custom=3, None=4
```

**`SeasonalityType`**：
```
Auto=0, NonSeasonal=1, Seasonal=2
```

**`TimeSeriesDifferenceType`**：
```
RegularDifference=0, SeasonalDifference=1
```

**`ConfidenceEnum` / `ConfidenceLevelType`**（置信区间）：
```
None=0, CI_80=1, CI_90=2, CI_95=3, CI_99=4, Custom=5
```

**`RegressionMethodEnum`**：
```
Standard=0, ForwardStepwise=1, IterativeStepwise=2
```

**`RSquaredStoppingType`**（逐步回归停止准则）：
```
RSquared=0, AdjustedRSquared=1
```

**`NeighborInterpolationTypes`**（缺失值填补）：
```
Mean=0, Median=1
```

**`ScreenedType`**（数据筛查标记）：
```
None=0, Missing=1, Outlier=2
```

**`VariableType`**（回归变量角色）：
```
EXCLUDE=0, DEPENDENT_VARIABLE=1, INDEPENDENT_VARIABLE=2
```

### 4.3 本项目对照（`src/engine/timeSeries.ts`）

项目 `TimeSeriesMethod` 现有 8 种：`auto / naive / moving-average / linear-trend / holt / seasonal-naive / arima / seasonal-arima`。

| Crystal Ball 方法 | 项目 | 状态 |
|---|---|---|
| ARIMA / 自动 ARIMA / 自定义 ARIMA | arima / seasonal-arima | ✅ 有 |
| Box-Cox 变换（Optimize/Log/Square/Custom） | 无 | ❌ 缺 |
| Single Exponential Smoothing | 无（仅有 holt=Double） | ❌ 缺 |
| Single/Double Moving Average | moving-average（单重） | ⚠️ 缺双重 |
| Holt-Winters（加/乘） | 无 | ❌ 缺 |
| Damped Trend（非季节/加/乘） | 无 | ❌ 缺 |
| 乘性分解 | 无 | ❌ 缺 |
| Stepwise 回归（Forward/Iterative） | 仅有普通多元回归 | ❌ 缺 |
| 缺失值填补（Mean/Median 邻域插值） | 无 | ❌ 缺 |
| 特殊事件调整 | 无 | ❌ 缺 |

---

## 5. 优化 `OptKernel`

关键类型（`Decisioneering.OCB.OptKernel`）：
- `ObjectiveTypes`（目标类型）、`SearchStrategies`（搜索策略）
- `Obj` / `IObjectiveFunction` / `ObjectiveFunction`
- `OptVar`, `DecVar`, `DecVarTypes`, `Con`, `ConstraintEvalType`
- `EquationProcessor`（方程处理）、`Req`（约束）
- `OptSolution`, `OptSolutionVars`, `OptSolutionStatus`, `EfficientFrontierHandler`
- `OptOptions`, `OptimizationCounters`, `OptVarStatistics`

辅助枚举（`CBHelpers.ObjectiveType`）：
```
None=0, Maximize=1, Minimize=2, SetTarget=3
```

---

## 6. 敏感性 / 龙卷风

### `SimKernel.SensitivityTypes`
```
value__=0, SPEARMAN, PEARSON, DEFAULT
```

### `OcbManager.TornadoRangeTypes`
```
value__=0, NONE, PERCENTILE, PCT_DEVIATION
```

### `OcbManager.TornadoInputTypes`
```
value__=0, NONE, ASM_VAR, DEC_VAR, VALUE_VAR
```

本项目对照：
- `types.ts` 的 `SensitivityMetric = 'rank-correlation' | 'contribution-to-variance' | 'data'`，与 CB 的 SPEARMAN/PEARSON 口径不同。
- `tornado.ts` 已新增 `rangeMode: 'percentile' | 'pct-deviation'`（对应 `TornadoRangeTypes`）；`pct-deviation` 按 `TornadoInputVar.CalculatePctDeviationValue` 的 `base + sign(base)·pct·base` 构造测试点。`TornadoInputTypes`（ASM_VAR / DEC_VAR / VALUE_VAR）与逐测试点重算模型已由 `analyzeCrystalBallTornado` 实现（假设 `CutInvCDF`/百分偏差、决策变量 min/max、值变量边界/百分偏差，固定其余输入为基准值逐点 `evaluate`）；并支持 `testPointCount` 多测试点（对齐 `TornadoParms.TestPointCount` / `CalculateTestPointPercentile`）。
- OCB.Net `TornadoAsmVar.CalculatePercentile` 通过 `Asm.Dst.CutInvCDF(percentile)` 取假设分布测试点（受 LO_CUT/HI_CUT 影响），项目当前龙卷风仍基于已仿真样本的条件子集均值。

---

## 7. 统计量

`SimKernel` 相关：`BasicStats`, `AdvancedStats`, `CapabilityStats`, `StatBins`, `Statistic`, `Stats`。本项目 `statistics.ts` 已实现均值/中位数/方差/偏度/峰度/百分位等，与 Crystal Ball 的样本方差（n-1 分母）口径一致（见 `types.ts` `SummaryStatistics` 注释）。

---

## 8. 证据索引

| 目标 | SHA-256 | 关键 Evidence ID |
|---|---|---|
| OCB.Net.dll | `56637692b41f86f5ef25255dd93af584a4c5bf27830f164f682c30cbcc9e6c84` | 枚举字段 `ev_042a7f87…` |
| Predictor.Net.dll | `735ce80fa883e4e99f51a9b8b702a92510654c0cfbda3aad7635e18998c87785` | 类型清单 `ev_6180aca2…` |
| CBHelpers.dll | `0f2d864f62a5010c5dd67b0a69a7a9edfa514d1ca440be6f0c5f404084a2e6cd` | 枚举字段 `ev_d1e9f54c…` |
| Helpers.dll | `8218bd2d238381f100c445e3cdd4ed7c6e1adb15386ba4fdfc9596523310dc71` | — |
| CBPsi.dll | `4f3cf6864d8d9e512d3c2da2aa4e1f714a900140ab8be8c90bf400a1fdb7f958` | C++/CLI 混合模式 |
| OptQuestNET.dll | `2008867d96bd845ca8896ec36d46fe1b88597d12e41855631b6bf4d275b7d11e` | v6.6.1.16 |

> 注：以上均为静态元数据反编译结论，未加载/执行目标代码。枚举成员值为 Constant 表声明顺序，不代表运行期数值行为。
