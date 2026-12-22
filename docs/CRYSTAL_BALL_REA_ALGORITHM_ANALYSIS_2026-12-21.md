# Crystal Ball 11.1 REA 二进制分析与本项目算法对照

2026-12-21 · 目标：`C:\Program Files\Oracle\Crystal Ball\Bin\`（Oracle Crystal Ball 11.1.4323.0）
方法：REA 6.5.0 托管元数据静态检查（不加载、不执行目标代码）+ 仅基于元数据/IL 字节的静态解码。
本文件是对 [CRYSTAL_BALL_ALGORITHM_REFERENCE.md](./CRYSTAL_BALL_ALGORITHM_REFERENCE.md) 的补充与更新。

## 0. 证据索引（REA Evidence）

| 程序集 | SHA-256 | REA Evidence |
|---|---|---|
| `SharedMath.dll` 11.1.4323.0 | `f2a5b0860702366f3e638d19166bd9814acebca1a0722de0a3d75bb982dd8713` | 元数据 `ev_77de1d26a1fa6378df9803fab8b76660d15ba22580c5bb06e62f9411f1d2728c`；成员 `ev_508a60781fc81af0bf097f394285d83308d1b9f7d9f1669154b660364c89ce80` |
| `OCB.Net.dll` 11.1.4323.0 | `56637692b41f86f5ef25255dd93af584a4c5bf27830f164f682c30cbcc9e6c84` | 元数据 `ev_4921b3b3f8a8cab29bec73bb45439332c059abe6f7c820d2f8f26958f9059850` |
| `Predictor.Net.dll` 11.1.4323.0 | `735ce80fa883e4e99f51a9b8b702a92510654c0cfbda3aad7635e18998c87785` | 元数据 `ev_6ba3f84b750ee7f9827847d8b5f93de208e06feaf561fe983d9e916c63b9702d` |
| `CBPsi.dll` 11.1.2.4（C++/CLI 混合模式） | `4f3cf6864d8d9e512d3c2da2aa4e1f714a900140ab8be8c90bf400a1fdb7f958` | 元数据 `ev_cae02f34b765ef226a6bcd56b4f9e6793cda9c90247675b1e0fa9261eb83464f` |
| `OptQuestNET.dll` 6.6.1.16 | `2008867d96bd845ca8896ec36d46fe1b88597d12e41855631b6bf4d275b7d11e` | 经 `rea inspect-managed-artifact` 复核：托管 CIL，200 类型 / 2644 方法 |

复现命令（均已保存在 `tmp/rea-20261221/` 下；`rea` CLI 默认使用环境中的 Ghidra 配置，托管检查不依赖 Ghidra）：

```powershell
rea inspect-managed-artifact "C:/Program Files/Oracle/Crystal Ball/Bin/SharedMath.dll" --format json
rea inspect-managed-members  "C:/Program Files/Oracle/Crystal Ball/Bin/SharedMath.dll" --format json
rea inspect-managed-artifact "C:/Program Files/Oracle/Crystal Ball/Bin/OCB.Net.dll" --format json
```

> 方法说明：`rea decompile` 的 Ghidra 提供者不处理 .NET CIL；本机 Ghidra 12.1.4 位于
> `C:\Users\feng2\Tools\ghidra_12.1.4_PUBLIC`，需以 `GHIDRA_INSTALL_DIR` 覆盖当前进程环境后才通过
> `rea doctor`。托管算法结论来自 REA 的元数据/方法锚点证据 + 对 IL 字节的静态解码（Dotfuscator
> 控制流平坦化只做文本层还原，未执行目标代码）。
>
> **Ghidra 路径实测（第二轮）**：按上述覆盖后 `rea doctor` 为 healthy，但 `rea open_binary --provider ghidra`
> 对 OCB.Net/Predictor.Net/CBPsi 均返回
> `managed_target_unsupported`（"Windows Ghidra P0 accepts native PE applications and DLLs; managed or
> unclassified PE targets are unsupported"，检测到 PE CLI 头即拒绝）；Hopper 为 `unsupported_host`（win32），
> IDA 未配置。因此本轮无法用 REA 原生 provider 反编译 Dll 内原生代码，`CBPsi.dll` 的原生分布数学仍为未解析边界（见 §7）。

---

## 1. 随机数生成（OCB.Net `SimKernel.Rand` / `RandNum` / `RandSimple`）

### 1.1 已确认事实（IL 级）

- `SimKernel.RandNum` 是**模 2^31−1 的 Lehmer 乘法同余生成器**：
  - `NextUIntVal()`：`state = (state * multiplier) % 2147483647`（`b = (ulong)b * (ulong)c % 2147483647`，`rem.un`）。
  - `NextDoubleVal()`：`NextUIntVal() / 2147483647.0`（IL 常量 `4746794007244308480` = `2^31−1` 的 double 位型）。
  - 构造器把 `c` 设为默认乘数 **62089911**（`0x03B36AB7`，字段常量 `MULTIPLIER`）；`set_Multiplier` 在入参 ≤ 0 时回落到 62089911。
  - 字段常量 `CB5_MULTIPLIER = 0x259287D0 = 630360016`（旧版 CB5 乘数）。
  - `set_Seed(seed)`：`a = seed; b = seed`（状态直接初始化为种子，没有 `state=1` 预热）。
  - `RandSimple`：直接包装 `System.Random`。
- `SimKernel.Rand`：
  - `SampleMethods`：`MONTE_CARLO=0, LATIN_HYPER=1`；`RandGenTypes`：`DEFAULT=0, FIXED_SEQUENCE=1, BUILT_IN=2`。
  - `GetNextDouble()` 在 `SampleMethod == LATIN_HYPER` 时走 `applyLatinHypercube(...)`，否则调用虚方法 `NextDoubleVal()`；`mAutoLhs` 控制自动 LHS。
  - `GetRandomSeed` 使用 `Environment.TickCount` 作为静态状态 `c`，并以 `(c * 7141 + 54773) % 259200` 迭代后规约回种子域（IL 常量 7141、54773、259200）。
  - `Reset()` 恢复 `Seed` 与 `SubSeed`；`ResetLHS()` 重置内部 `.ai` 分层状态。
  - LHS 辅助类型 `.ai`（混淆名）持有 `BitArray`/`int[]`：`NextUIntVal(0, n-1)` 生成无重复分层索引（拒绝+回绕 `(v+1) % n`），并以 `(stratum + U)` 方式给出分层内概率。

### 1.2 与项目现状对比

| 项目 | Crystal Ball 11.1 | 本项目（修改前） |
|---|---|---|
| 生成器 | Lehmer LCG：`s = s×62089911 mod (2^31−1)`；`U = s/(2^31−1)` | `Pcg32`（PCG-XSH-RR 64 位，sequence 54），`U = uint32/2^32` |
| 种子 | `set_Seed` 直接令状态=seed（`NextUIntVal` 首步即乘一次） | 64 位安全整数种子经 PCG 初始化 |
| LHS | `.ai` 分层：`NextUIntVal(0, n-1)` 产生分层索引 | `(index + random.next()) / trials` 后 Fisher–Yates 洗牌 |
| 自动种子 | `TickCount` + 7141/54773 mod 259200 | 无自动种子（由调用方给出） |

结论：即便种子一致，PCG32 与 Crystal Ball 的 Lehmer 流也不可能逐试验对齐（既有证据中 Cell Phone 等 0/1000 逐试验一致的根因之一）。
**本轮改动**：`src/engine/random.ts` 新增 `CbRandNum`（默认乘数 62089911、CB5 乘数 630360016、`nextUint()` 用 BigInt 保证与 `ulong` 乘法逐位一致、`next()` 除以 2147483647），作为可选的原版随机流对齐实现；默认仍为 `Pcg32`，避免破坏既有结果版本与黄金证据。

---

## 2. 数学基础函数（SharedMath）

- `OcbMath.InverseNormal`（`0x06000049`）：分支结构为 Cephes/Wichura AS241 `ndtri`：
  - 概率钳制 `LimitReal(p, 9.009009009009009e-308, 0.9999999999999994)`；
  - 区域分界 `0.13533528323661269189 = exp(-2)`，中心区 `y=p−0.5` 有理式 × `sqrt(2π)`（`2.5066282746310002`）；
  - 六组系数（静态构造器 `0x06000005` 通过 FieldRVA 初始化）已从二进制恢复：

| 数组 | 长度 | 值 |
|---|---:|---|
| a/P0 | 5 | `-59.96335010141079, 98.00107541859997, -56.67628574690703, 13.931260938727968, -1.2391658386738125` |
| b/Q0 | 8 | `1.9544885833814176, 4.676279128988815, 86.36024213908905, -225.46268785411937, 200.26021238006066, -82.03722561683334, 15.90562251262117, -1.1833162112133` |
| c/P1 | 9 | `4.0554489230596245, 31.525109459989388, 57.16281922464213, 44.08050738932008, 14.684956192885803, 2.1866330685079025, -0.1402560791713545, -0.03504246268278482, -0.0008574567851546854` |
| d/Q1 | 8 | `15.779988325646675, 45.39076351288792, 41.3172038254672, 15.04253856929075, 2.504649462083094, -0.14218292285478779, -0.03808064076915783, -0.0009332594808954574` |
| e/P2 | 9 | `3.2377489177694603, 6.915228890689842, 3.9388102529247444, 1.3330346081580755, 0.20148538954917908, 0.012371663481782003, 0.00030158155350823543, 2.6580697468673755e-6, 6.239745391849833e-9` |
| f/Q2 | 8 | `6.02427039364742, 3.6798356385616087, 1.3770209948908132, 0.21623699359449663, 0.013420400608854318, 0.00032801446468212774, 2.8924786474538068e-6, 6.790194080099813e-9` |

- 这些系数已写入 `src/engine/normal.ts` 的 `CRYSTAL_BALL_NORMAL_QUANTILE_COEFFICIENTS`，并替换了原先的 Acklam 近似。抽样分位在 `1e-300 … 0.975` 测试点与 SciPy 1.18.1 `norm.ppf` 逐位一致（最大差 0），原实现只能保证约 1e-9。
- `OcbMath` 其余函数（第二轮逐个解码确认）：
  - `Gammln(x)`：`x < 1 → a(x+1) − ln x`，否则 `a(x)`；私有 `a`（MethodDef `0x06000042`）为 Numerical Recipes gammln 形式：
    `v=x−1; r=v+5.5; r−=(v+0.5)ln r; s=1+76.18009172947146/(v+1)−86.50532032941678/(v+2)+24.01409824083091/(v+3)−1.231739572450155/(v+4)+0.001208650973866179/(v+5)−5.395239384953e−06/(v+6); return −r+ln(2.5066282746310007·s)`。
    该实现与精确 `lgamma` 存在约 1e-11 量级误差（如 x=1 得 −4.57e-12），**按原样保留**为 `crystalBallLogGamma`（`normal.ts`）。
  - `Gamma=exp(Gammln)`；`Beta(a,b)=exp(Gammln(a)+Gammln(b)−Gammln(a+b))`；`BetaInc/BetaCf` 为连续分数（100 次迭代、`5e-16` 收敛）；
    `gser/gcf/gammp/gammq` 为 Numerical Recipes 级数/连分式（相对误差 5e-16）；`digamma` 用 `Gammln(x+2±0.0001)` 中心差分；
    `erfc` 按 `LimitReal(x,−15,15)` 后 `x<0 ? 1+gammp(0.5,x²) : gammq(0.5,x²)`。
  - `DistributionMath.StudentCDF`：`1 − 0.5·I(df/(df+z²), df/2, 0.5)` 的对称形式；`FDistPVal`：近似式（0.08/t⁴ 修正 + 0.5(1+r(0.196854+r(0.115194+…))) 多项式）。
  - `LimitPrecision(v,d)`：`v<0.01` 原样返回，否则 `Round(v,d)`；`Sign(v,ref)` 按参照符号返 ±|v|；`AreEqual(a,b)` 默认容差 1e-14、重载容差 10^(−d)。
  - `InverseNormal` 中心区常数核对：IL 常量位型为 `0627f61f930d0440` = **2.5066282746310007**（比正确舍入的 √(2π) 大 1 ulp），已在 `normal.ts` 按原样使用；钳制常量 `9.009009009009009e-308` 与 `0.9999999999999994`，区域分界 `0.8646647167633873`（= 1−exp(−2) 的 double）。
- `SharedMath.Statistics`：`Mean` 普通求和/ n；`StandardDeviation(x, start, end)` 分母为 `end−start−1`（**样本标准差 n−1**）；`StandardDeviationP` 为总体 n；`Median` 克隆排序，奇数取中位、偶数取中间两值平均；另有 `Covariance`、`SimpleLinearRegression`、`CalcAutoCorrelations`、`LjungBox`。本项目 `statistics.ts` 的在线 Welford 方差为 n−1、`percentile(...,0.5)` 偶数线性插值，与之一致；`crystalBallPercentile` 保持 `ceil(N·p)` 最近秩。

---

## 3. 分布拟合（OCB.Net `SimKernel.Distrib.Fit`）

### 3.1 已确认结构（方法清单 + IL）

- 拟合器 `Fit` 具备 21 个 `fit*` 方法：`fitUniform, fitTriangular, fitNormal, fitLogNormal, fitPareto, fitWeibull, fitGamma, fitBeta, fitBetaPert, fitLogistic, fitExtremeMin, fitExtremeMax, fitExponential, fitStudent, fitYesNo, fitDiscreteUniform, fitBinomial, fitGeometric, fitNegBinomial, fitPoisson, fitHypergeo`。
- 误差枚举 `FitError`：`ERR_NONE, ERR_INSUFFICIENT_DATA, ERR_NEGATIVE_DATA, ERR_NONPOSITIVE_DATA, ERR_ZBRENT_FAILED, ERR_OVERFLOW, ERR_NONDISCRETE_DATA`（`ERR_UNIQUE_DATA` 同值 6）。
- 对数似然：`compLogLikelihood` 与各分布 `compLnLike*`（LNormal/Weibull/Gamma/Beta/Extreme/Hypergeo 等）表明 Crystal Ball 对多数分布采用**最大似然估计**（Weibull/Gamma/Beta 等含 Brent/Newton 迭代与参数锁定 `DstFitLockParameters`）；`fitLogNormal` 还搜索平移位置并用 Anderson-Darling 选择最优平移。
- 拟合优度：`calcChiSq`、`calcChiSqP`、`calcKolmogorovSmirnov`、`calcKolmogorovSmirnovP`、`calcAndersonDarling`、`calcAndersonDarlingP`。
  - `calcAndersonDarling`：仅连续分布；`A² = -n - (1/n) Σ (2i-1)·[ln F(xᵢ) + ln(1-F(x_{n+1-i}))]`，log 自变量下限 **5e-16**（`isDataNotSufficient` 要求 n≥3）。
  - `calcKolmogorovSmirnov`：仅连续分布；从 i=1 开始，`D⁺=max(i/n−F(xᵢ))`、`D⁻=max(F(xᵢ)−(i−1)/n)`，取两者较大值。
  - `calcChiSqP`：按自由度 `df = k − 1 − …` 用不完全 Gamma 计算上尾概率。
- 关键估计量：
  - `fitUniform`：`half = (max−min)/(n+1)/2`；返回 `[min−half, max+half]`（向两端外扩，中点保持）。
  - `fitNormal`：直接使用均值/样本标准差（`StandardDeviation`，n−1）。
  - `fitExponential`：返回**率** `1/mean`（即 `EXPONENTIAL_RATE` 参数化）；本项目 canonical 使用均值（`exponentialRateToMean` 已覆盖换算）。
  - `fitPareto`：下界=样本最小值，形状为带 `(n−1)/n` 修正的 MLE。
  - `fitLogistic`：以矩估计为初值的 Newton/迭代 MLE；`fitLogNormal`：位置扫描（步长 0.001、上限 1e10 的方差守卫）并以 AD 比较；`fitWeibull/fitGamma/fitBeta` 走对数似然优化。
  - `fitTriangular`：对最可能值做有界搜索（`o(...)` 目标函数）后返回 `[min, mode, max]`。
  - `fitYesNo`、`fitDiscreteUniform`、`fitGeometric`、`fitNegBinomial`、`fitPoisson`、`fitHypergeo` 均为离散分布专用估计。

### 3.1A 对数似然函数逐条解码（第三轮，REA call_edges 交叉验证）

`rea inspect-managed-members --type Decisioneering.OCB.SimKernel.Distrib.Fit`（`tmp/rea-20261221/OCB.Fit.members.json`）确认以下签名与调用目标（均为 `(ref double[] data, double, double, double) -> double`）：

| 方法 | Token | IL 公式（按 IL 字面） |
|---|---|---|
| `compLnLikeGamma(data, location, scale, shape)` | `0x06001291` | `L = (shape−1)Σln(xᵢ−location) − n·[shape·ln(scale) + Gammln(shape) + (mean−location)/scale]` |
| `compLnLikeWeibull(data, location, scale, shape)` | `0x0600128d` | `L = n·(ln(shape) − shape·ln(scale)) + (shape−1)Σln(xᵢ−location) − Σ((xᵢ−location)/scale)^shape` |
| `compLnLikeBeta(data, alpha, beta, scale)` | `0x060012b6` | `xᵢ=valueᵢ/scale`；`L = (alpha−1)Σln x + (beta−1)Σln(1−x) − (n+1)·[Gammln(alpha)+Gammln(beta)−Gammln(alpha+beta)+ln(scale)]` |
| `compLnLikeLNormal(data, logMean, logStdDev, location)` | `0x0600128a` | helper `Fit.a(data, location, out logMean, out logStdDev)`（`0x06001289`）先计算 `ln(xᵢ−location)` 的均值与样本标准差（分母 n−1）；`L = −[n·ln(logStdDev·√(2π)) + n·logMean + (n−1)/2]`（`location` 仅体现在 logMean 中，公式内不再使用；`3b75fcf=Math.Log`、`3075fcf=Math.Sqrt` 已由 REA member_refs 核对） |
| `compLnLikeExtreme(data, sign, location, scale)` | `0x0600129e` | `z = sign·(x−location)/scale`；`L = −n·ln(scale) + Σ[exp(−z) − z]` |

`fitWeibull`/`fitGamma`/`fitTriangular` 等均带 `DstFitLockParameters` 参数；`fitWeibull` 形状搜索常量 `0.05`、`999`，`fitGamma` 形状边界 `0.05`、`1000`（另有 `1e-08` 收敛阈值、`calcChiSq` 校验调用）。`fitLogistic`（`0x0600129a`）以矩/辅助函数 `f`、`a` 初始化后求解 2 参数 MLE（调用 `Math.Sqrt`）。

`fitLogNormal`（`0x06001288`）第三轮补充：
- 调用 `Fit.a(data, location, out logMean, out logStdDev)`（`Math.Log` + `OcbMath.Sqr`；`(n−1)` 样本标准差）与 `compLnLikeLNormal` 计算对数似然；
- 位置搜索步长由 IL 公式 `step = 10^(floor(Math.Log(|location|, 10)) − 4)`（`Math.Log(double,double)` 基数为 10）给出，迭代上限常量 `3000`、相对收敛阈值 `1e-8`、初值含 `0.001`；算术前方差守卫 `sqrt(exp(σ²)−1)·(2+exp(σ²)) > 1e10`（`Math.Exp`、`OcbMath.Sqrtx`）；在候选位置上用 `calcAndersonDarling` 比较（`new l(mean?, std?, location)` + `Dst`）；
- 锁定参数通过 `DstFitLockParameters.GetLockParameter(9)`（location）分支直接计算。

`DstFitResult.GetQualityOfFit`（`0x06000d83`）的 switch 分支映射出 `QualityOfFitType` 枚举：
`0=ChiSq, 1=ChiSqP, 2=KolmogorovSmirnov, 3=AndersonDarling, 4=KolmogorovSmirnovP, 5=AndersonDarlingP`，无效值返回 `9e+307`。
`DstFitResultList.UpdateFitRanks(qualityType)` 使用 `FitResultComparer` 按所选质量指标排序并设置 `FitRank`/`IsBestFit`。

项目新增 `src/engine/oracleFitting.ts`（不改变既有默认估计与引擎版本）：
- `crystalBallLogLikelihoodGamma / Weibull / Beta / LogNormal / Extreme` 逐字实现上表公式；
- `fitGammaMaximumLikelihood`（位置默认冻结 0，形状按 `compLnLikeGamma` 剖面似然在 ln[0.05,1000] 黄金分割，支持 `locks.shape` + `shape` 锁定）；
- `fitWeibullMaximumLikelihood`（位置默认 0，形状在 ln[0.05,999] 用稳定对数空间尺度剖面似然搜索，支持位置参数与形状锁定）；
- `fitLogisticMaximumLikelihood`（Newton + 线搜索解得分方程 Σtanh(z/2)=0、Σz·tanh(z/2)=n）；
- `fitLogNormalMaximumLikelihood`（对数空间 MLE + 位置平移搜索、位置锁定、输出算术空间参数与 Anderson-Darling A²）；
- `fitBetaShapeMaximumLikelihood`（单位区间 Beta 形状 Newton 解 ψ 方程）与 `fitTriangularMaximumLikelihood`（端点固定为样本极值，在 (min,max) 上按三角对数似然粗网格 + 黄金分割搜索 mode；对应 `Fit.fitTriangular` 的 `o(...)` 目标函数与 `a(...)` 辅助）；
- `fitPoissonMaximumLikelihood`（λ=样本均值）、`fitGeometricMaximumLikelihood`（p=1/样本均值）、`fitYesNoMaximumLikelihood`（p=0/1 样本比例）、`fitDiscreteUniformMaximumLikelihood`（`step=(max−min)/(n+1)`，参数 `Round(min−step,0)`/`Round(max+step,0)`，.NET 银行家舍入）——均按 `fitPoisson/fitGeometric/fitYesNo/fitDiscreteUniform` 的 IL 末尾参数写法对齐；
- `fitStudentMaximumLikelihood`（自由度 1..30、迭代重加权位置/尺度剖面 MLE、`OcbMath.Gammln` 对数密度；对应 `fitStudent`（`0x060012a2`）的自由度域 1..30、黄金分割常量 `0.61803/0.38197`、收敛 `0.001`）；
- `crystalBallLogLikelihoodHypergeometric`（按 `compLnLikeHypergeo` `0x060012ac` 的约束与 `Σ ln PMF` 口径）、`fitHypergeometricMaximumLikelihood`（固定 trials/population 下整数成功数单峰二分搜索）、`fitBinomialMaximumLikelihood`（`fitBinomial` `0x060012a6` 的 `p=mean/n`、`n=Round(mean/p)` 结构；固定/自由 trials 两分支）；
- `fitNegativeBinomialMaximumLikelihood`（对应 `fitNegBinomial` `0x060012a8` 的矩初值 `r=(int)(mean²/(mean+variance))`、`p=LimitReal(r/mean,0.01,0.99)`；按试验总数 PMF 做整数形状剖面似然搜索，支持形状/概率锁定）；
- `CRYSTAL_BALL_QUALITY_OF_FIT_ENUM`、`crystalBallQualityOfFit`、`rankByCrystalBallQualityOfFit`（QualityOfFitType 与排序辅助）。

### 3.2 与项目现状对比与改动

| 分布 | Crystal Ball | 本项目（修改前） | 本轮处理 |
|---|---|---|---|
| Uniform | 端点外扩 `(max−min)/(n+1)/2` | `[min, max]` | ✅ 改为外扩公式，并更新 `tests/fitting.test.ts` 期望 |
| Normal | 均值、样本 sd (n−1) | `stableMoments` 使用总体 sd (÷n) | 记录差异；`scoreFit` 统计量口径一致（K-S 区间） |
| Exponential | 率 1/mean | 均值 mean（有 rate→mean 换算） | 记录，保持 canonical 均值参数化 |
| Weibull/Gamma/Beta | MLE + 参数锁定 | 分位/矩估计（`estimateWeibullParameters`、`estimateBetaParameters`…） | 记录为后续可借鉴项（未改默认，避免结果版本破坏） |
| 拟合优度 | Chi-Sq / K-S / AD + p 值，AD log 下限 5e-16，n≥3 才有效 | K-S + AD，AD 下限 1e-15，无 n≥3 守卫 | ✅ AD 下限改 5e-16、n<3 返回 NaN；新增 `kolmogorovSmirnovStatistic` 与 CB i=1 公式 |
| Logistic/LogNormal/Pareto | MLE/位置扫描/修正 MLE | 矩估计、location=0 矩估计 | 记录为后续对齐项 |

---

## 4. 龙卷风分析（OCB.Net `OcbManager.Tornado*`）

### 4.1 已确认事实（IL 级）

- 类型与枚举：`TornadoRangeTypes { NONE, PERCENTILE, PCT_DEVIATION }`；`TornadoInputTypes { NONE, ASM_VAR, DEC_VAR, VALUE_VAR }`；`TornadoParms` 含 `TargetFrc`、`MinPercentile`、`MaxPercentile`、`TestPointCount`、`InputRangeType`、`BaseCaseType`、`TornadoInputVarList`。
- `TornadoAsmVar.CalculatePercentile(p)`：调用 `TornadoInputVar.CalculatePercentile(p)`，再以 `Asm.Dst.CutInvCDF(...)` 取得假设分布上的测试点（受分布截断 LO_CUT/HI_CUT 影响）。
- 第四轮补充：
  - `TornadoInputVar.CalculateTestPointPercentile(index)`（`0x06000a3a`）：
    `MinPercentile + (index / (TestPointCount − 1)) · (MaxPercentile − MinPercentile)`，末尾 `Math.Round(value, 15)`（IL 常量 15；`CalculateTestPointRangePercentile` 同类）；
  - `TornadoInputVar.CalculateTestPointPctDeviationValue(index)`（`0x06000a38`）：
    `pct = CalculateTestPointRangePercentile(index)`，`value = pct · (MaxValue − MinValue) + MinValue`；
  - `TornadoInputVar.CalculateTestPointValue(index, bool)`（`0x06000a34`）：按 `InputRangeType` 分支 —— 分位模式调用 `CalculatePercentileValue`（假设走 `Dst.CutInvCDF(p)`），百分偏差模式调用 `CalculateTestPointPctDeviationValue`，并把结果写入 `ResultSet.AddValue(value, 0)`；
  - `CalculatePctDeviationValue(p)` 对带符号 `p` 生效：`p<0` 对应数值较小端（`base·(1−|p|)` 方向），`p>0` 对应数值较大端（`base·(1+|p|)` 方向），`base<0` 时通过 `sign=-1` 处理。
- `TornadoInputVar.CalculatePctDeviationValue(pct)`（IL 尾部）：
  - `sign = (baseValue < 0) ? -1 : 1`
  - `value = baseValue + sign * pct * baseValue`，即 `base>0 → base·(1+pct)`，`base<0 → base·(1−pct)`。
- `TornadoInputVar.CalculatePercentile(value)`：`abs(value−baseValue)/abs(baseValue)` 形式（按基准符号取正负相对偏差），用于反算百分位。
- `TornadoResults`：按变量保存 `TestPointValue`、`InputVarResultSet`，并支持 `AddVarResultValue`/`GetVarResultItems`；即 Crystal Ball 的龙卷风是**逐输入取低/高测试点并重新求值目标预测**的 what-if 分析（每个测试点一条结果）。

### 4.2 与项目现状对比与改动

项目 `src/engine/tornado.ts` 原实现是对**已有仿真结果**按假设取值排序，取低/高分位子集（`ceil(N·p_low)` 与 `floor(N·p_high)…`）上的目标条件均值，不做逐点重算模型。这与 Crystal Ball 的测试点语义不同；原始项目合同与测试（`tests/tornado.test.ts`）锁定了该语义，故本轮不改默认行为，而是新增：

- `TornadoAnalysisOptions.rangeMode?: 'percentile' | 'pct-deviation'`（默认 `percentile`，旧结果 `configuration` 字段保持不变）；
- `rangeMode: 'pct-deviation'` 时按 `TornadoInputVar.CalculatePctDeviationValue` 公式构造 `lowValue/highValue`（`baseCaseType` 可选 `mean`/`median` 作为 baseValue），子集仍沿用仿真结果分位子集估计目标响应（在结果类型中记录 `rangeMode`）。
- 已新增 `analyzeCrystalBallTornado(model, options)`（`src/engine/tornado.ts`）：
  - 输入类型 `assumption | decision | value` 对应 `TornadoInputTypes`（ASM_VAR / DEC_VAR / VALUE_VAR）；
  - 假设在 `percentile` 模式使用 `inverseSample`（等价 `CutInvCDF(p)`），在 `pct-deviation` 模式使用带符号 `base ± pct·base`；
  - 决策变量取 `[minimum, maximum]`，值变量取显式边界或百分偏差；
  - 固定其他输入为基准值（假设默认取 `expectedDistributionValue`，可 `baseCaseValues` 覆盖），逐个把输入设为低/高测试点并调用 `model.evaluate` 重算目标预测，记录 `lowTarget/highTarget/lowDelta/highDelta/impact`，按 `|impact|` 稳定排序并输出基线值与诊断；
  - 支持 `testPointCount`（对应 `TornadoParms.TestPointCount`，默认 2、范围 2..100）：按 `CalculateTestPointPercentile` 在 `[lowPercentile, highPercentile]`（或百分偏差 `[−lowPercentile, +highPercentile]`）均匀取点并 `Math.Round(·, 15)`，每个输入输出 `testPoints: [{index, percentile, value, target}]`；决策/值变量在边界间线性插值。
  - 原 `analyzeTornado`（仿真子集合同）保持默认行为不变；`pct-deviation` 低/高测试点已改为带符号 `base·(1−lowPercentile)`、`base·(1+highPercentile)`（含负基准处理）。

---

## 5. 直方图 / 统计分箱（OCB.Net `SimKernel.StatBins`）

- 方法：`SetFixedRange / SetStdDevRange / SetPercentileRange`、`Refresh`、`GetBinStart(index)`（= `fixedMin + index·binSize`）、`GetBinForValue(v)`（`v < BinMin → -1` 低异常；`v > BinMax → binCount` 高异常；`v == BinMax → binCount − 1`；否则 `(int)((v−BinMin)/BinSize)`）；`CalcPercentile` 在箱内按 `cumCount + frac·binCount` 线性插值并除以总数。
- Constant 表确认默认值：`DEFAULT_BIN_COUNT = 500`、`DEFAULT_MIN_STAT_TRIALS = 10`、`DEFAULT_REBIN_CHECK_COUNT = 50`、`DEFAULT_PCT_STDDEV = 2.6`、`DEFAULT_RANGE_TOLERANCE = 0.05`（StatBins 构造器 `0x06000f4b` 同步写入 500/2.6/50/0.05/10）。
- 项目新增 `src/engine/oracleStatistics.ts`：`CRYSTAL_BALL_STAT_BINS_DEFAULTS` 与 `buildCrystalBallHistogram(values, {binCount, range})`（fixed / standard-deviation（默认 2.6σ）/ percentile（默认 0.05/0.95 尾部）三种范围，`binStart`/`binForValue`/`percentile` 按上述 IL 语义；`percentile` 用 totalCount 线性插值并处理箱内比例）。
- 项目 `buildHistogram/buildDisplayHistogram` 使用等宽箱并按最小/最大值对齐边界（`width=(max−min)/bins`），与 Crystal Ball 的 `StatBins` 在异常值计数、边界归属和百分位插值上有细节差异；若后续要对齐图表统计，应复用 `GetBinForValue` 的整数截断与 `CalcPercentile` 的分箱线性插值规则。

---

## 6. 相关性与敏感性

- `SimKernel.Correlations` 提供：`ValidatePairwiseCorrelations`、`ValidateCorrelations`、`CalcAdjustedCorrelations`、`AnalyzeCorrelations`、`GetImpliedCorrList`、`GetAdjustedCorrList`、`LinkedMatrix`；`CorrMatrixValidationError` 枚举（BadRef/TooFewAsms/NotSquare/SizeMismatch/AdjacentName/BadCoefficients/IncompleteMatrix/AlreadyCorrelated）。内部使用 `SharedMath.LinAlgebra.SymMatrix`（EigenDecomposition/Inverse）与 `Matrix`（SVD/Inverse）对相关系数做正定调整与隐式相关计算。
  - 第二轮确认 `CalcAdjustedCorrelations` 内部有 "调整统计 `CalcAdjStats`"、`ImpliedCorrPasses`（隐式相关迭代轮数）与 `AdjPasses`（正定修复轮数）字段；`Matrix.Inverse` 为高斯消元，`SymMatrix.EigenDecomposition` 为对称特征分解（Jacobi 形式），`Matrix.SingularValueDecomposition` 用于一般矩阵。
- 项目 `src/engine/correlation.ts` / `samplingPlan.ts` 使用 Gaussian Copula + Cholesky 分解，并把目标 Spearman 秩相关通过 `2·sin(π·ρs/6)` 转为潜在高斯相关（仅对高斯边际精确），LHS 时再恢复秩。二者目标一致（秩相关抽样），但 Oracle 侧的矩阵调整路径（隐含相关/正定修正）可作为后续 3+ 变量相关矩阵校验/修复的参考。
- `SensCoeff` 暴露 `SimVar / AsmName / CorrCoeff`（按相关系数排序），`SensitivityTypes { SPEARMAN, PEARSON }`；项目 `statistics.ts` 提供 Spearman/Pearson 与贡献率，口径一致，可继续按 Oracle 方法名组织排序结果。

---

## 6A. CBPsi.dll（C++/CLI 混合模式）与 Hephaestus 原生边界（第二轮）

- `CBPsi.dll` 11.1.2.4：PE32+ x86_64，`COMIMAGE_FLAGS_ILONLY` 清除、`native-entry-point`（`0x141528`），托管元数据 266 类型 / 167 方法 / 118 FieldRVA。
- REA `inspect-managed-native-boundaries`（Evidence `ev_55c596bbe817e7fff6500ab6ae52a7e469652dcff9d1be1f05f37b78b2d0ce5e`）：P/Invoke 3 个（`DecodePointer`/`EncodePointer`/`Sleep`，KERNEL32；以及一个空名 ModuleRef），托管方法区声明 14 个 native-implementation 边界（含 `_PsiRun`/`_PsiBgn`/`_PsiEnd`/`EMsg` 等 CRT 与 PSI 运行时入口）。
- 导出表（静态解析）仅 3 个：`PsiBgn @0x1af000`、`PsiRun @0x1af010`、`PsiEnd @0x1af020`（Excel 外回调入口）。
- 托管 `PSI.Simulation.CBPsi` 类（`0x06000063`–`0x06000090`）为混合模式入口：`.ctor`、`Begin`、`Run(int,bool,double[],ref double[])`、`Run(int,int,bool,double[],…,…)`、`End`、`GetCellCount`、属性 `NumThreads/MaxTrials/RNGMethod/UseConvergence/ParameterRanges/AssumptionRanges/ForecastRanges/MaxTime/...`；其方法体为原生机器码（IL 头后直接 x64 指令，含 C++/CLI `fr`+`sti` 属性存根）。`RNGMethod` 枚举（`PSI.Simulation.CBRNGMethod`）与 `m_rngMethod` 字段位于 CBPsi 侧。
- 提示：`Run` 传入假设/预测范围与 trial 数，由 Excel 回调（`PsiRun`）取模型值执行仿真；真正的分布 CDF/InvCDF 数学函数在 `OCB.Net → Dst.CalcCDF/CalcInvCDF → ah::f/d` 的具体实现类（`l::.ctor` 等，C++/CLI 或纯 IL）中。**本轮未解析 CBPsi 原生函数体**：REA 的 Ghidra 原生 provider 在 Windows P0 上拒绝任何带 CLI 头的 PE（含 CBPsi），且无 objdump/IDA，后续需在 Linux/macOS 上的 Ghidra 或安装 GNU binutils + IDA 才能继续。
- 因此项目中 21 个标准分布族的 CDF/InvCDF 与形状参数的“原版一致”仍以公开文档与既有数值证据（SciPy 参照）为准，尚未取得二进制级公式证据。

---

## 7. 时间序列与优化（已存在的参考实现）

- `Predictor.Net`：112 类型 / 1058 方法（Dotfuscator 混淆字符串）；项目 `src/engine/classicForecasting.ts` 已实现 SES、双重移动平均、Holt-Winters 加/乘、阻尼趋势与 Box-Cox，`timeSeries.ts` 的 `TimeSeriesMethod` 已接入 `single-exponential / double-moving-average / holt-winters-additive / holt-winters-multiplicative / damped-trend`，并对 ARIMA 使用 CSS/无条件回溯与 BIC 自动选择（与 `Predictor.Net` 的 ARIMAModelSelectionType BIC/AIC/AICc/ErrorMeasure 对齐方向一致）。
- `OptQuestNET`（6.6.1.16）：200 类型 / 2644 方法，`OptKernel` 搜索策略与项目 `optimization.ts` 的 deterministic-grid/adaptive 搜索不同；项目已在诊断中声明非 OptQuest 兼容。

---

## 8. 本轮落地的代码改动

1. `src/engine/random.ts`：新增 `CbRandNum`（Crystal Ball Lehmer LCG，默认乘数 62089911、CB5 630360016，`next()` = state/2147483647）。
2. `src/engine/normal.ts`：`standardNormalQuantile` 改用从 `OcbMath.InverseNormal` FieldRVA 恢复的六组 AS241/Cephes 系数与分支（含 `LimitReal` 钳制与 `exp(-2)` 分界、`sqrt(2π)=2.5066282746310007` 原样常量）；导出 `CRYSTAL_BALL_NORMAL_QUANTILE_COEFFICIENTS`、`crystalBallLogGamma`（`OcbMath.a` 的 Numerical Recipes gammln 实现，含 `x<1` 的 `Gammln` 递归分支）与 `crystalBallDigamma`（`OcbMath.digamma` 中心差分实现）。
2A. `src/engine/oracleFitting.ts`（新增）：Crystal Ball `compLnLikeGamma/Weibull/Beta/LogNormal/Extreme` 逐字对数似然 + Gamma/Weibull/Logistic/LogNormal 最大似然估计（支持 `DstFitLockParameters` 风格参数锁定、`fitLogNormal` 位置搜索与 AD），以及 `QualityOfFitType` 枚举与排序辅助，不改变 `fitting.ts` 既有默认行为。
3. `src/engine/fitting.ts`：
   - `fitUniform` 对齐 Crystal Ball 端点外扩 `half=(max−min)/(n+1)/2`；
   - `andersonDarlingStatistic` 对齐 `5e-16` 下限与 `n≥3` 要求；
   - 新增 `kolmogorovSmirnovStatistic`（Crystal Ball `calcKolmogorovSmirnov` 的 i=1 公式）。
4. `src/engine/tornado.ts`：新增 `rangeMode: 'percentile' | 'pct-deviation'` 与 `baseCaseType`，按 `TornadoInputVar.CalculatePctDeviationValue` 构造测试点；默认行为与既有测试合同不变。另新增 `analyzeCrystalBallTornado`（测试点逐点重算：assumption/decision/value、分位与百分偏差、基准值覆盖、稳定排序）。
5. `tests/crystal-ball-rea-alignment.test.ts`：覆盖上述常数、公式、RNG、龙卷风 pct-deviation 与测试点逐点重算（assumption/decision/value）、对数似然、MLE 恢复参数与锁定、LogNormal 位置搜索与位置锁定、QualityOfFit 排名、Beta/三角/离散分布/学生 t/超几何/二项最大似然、多测试点龙卷风（30 项）；`tests/fitting.test.ts` 更新 uniform 期望。
6. 验证：`npx vitest run tests/crystal-ball-rea-alignment.test.ts tests/tornado.test.ts tests/fitting.test.ts`（50 passed）；既有引擎测试 `fitting-*`、`phase-two-*`、`classic-forecasting`、`correlation-sampling`、`tornado-*` 全部通过。

## 9. 限制与后续

- 本轮为**静态**分析：未执行 Crystal Ball/CBPsi 原生代码。**Ghidra 原生路径已验证阻断**：覆盖 `GHIDRA_INSTALL_DIR` 后 `rea doctor` 健康，但 Windows Ghidra P0 对带 CLI 头的目标返回 `managed_target_unsupported`，`inspect-with-objdump` 也因本机缺少 objdump 配置不可用；CBPsi 原生函数体与本机 DLL 的原生反编译仍是未解析边界。
- `Rand.GetRandomSeed` 与 `.ai` LHS 的精确状态机受 Dotfuscator 控制流平坦化影响，本文件只描述从 IL 直接确认的常量与调用关系，未声称逐位复刻其洗牌顺序。
- 拟合的 MLE（Weibull/Gamma/Beta/Logistic/LogNormal 位置搜索）与龙卷风测试点重算属于下一阶段可选项，需配套结果版本升级与 Oracle 黄金证据。
