# Oracle Crystal Ball 只读兼容计划

## 目标

直接读取用户提供的 `.xlsx/.xlsm`，尽量恢复假设、分布参数、预测、决策变量、相关性、优化和预测配置，并转换为 `.cbw.json`。源文件保持不变。

## 当前识别能力

| 能力 | 状态 | 输出 |
|---|---|---|
| OOXML 安全解包 | 已具备 | 大小、条目和解压限制 |
| `CB_DATA_` 识别 | 已具备 | 工作表名称和隐藏状态 |
| `CB_*` 命名区域 | 已具备 | 对象标识与目标单元格 |
| 构建版本 | 已具备 | 7.x、11.1.x 版本标签 |
| 私有载荷识别 | 已具备 | 单元格、长度、前缀、熵 |
| VBA 检测 | 已具备 | 是否包含宏工程；永不执行 |
| 私有对象语义映射 | 已具备只读候选 | 依据可见标签、公式和数值生成逐对象候选；不写入开放模型 |
| 相关性引用 | 已具备只读登记 | 记录 `CBCR_*` 引用和目标单元格，参数仍需人工复核 |

## 版本适配器

```text
OOXML 容器读取器
  └─ Crystal Ball 容器识别器
       ├─ 7.0 / 7.2 适配器
       ├─ 11.1.1 适配器
       ├─ 11.1.2.3 适配器
       └─ 11.1.2.4 适配器
```

当前适配器先确定版本族和状态，再将可见工作表中的对象引用转换为中立的语义候选。私有载荷仍只输出长度、前缀和熵，不根据高熵内容推断参数。对象通过版本、单元格、标签和公式证据校验，并经人工确认后才允许进入开放模型。

适配器输出合同：

- `family`：`7.x`、`11.1.x`、`mixed` 或 `unknown`。
- `status`：`supported`、`partial` 或 `unsupported`。
- `evidence`：版本标签和已定位对象数量等可追溯证据。
- `semanticMappings`：对象标识、源单元格、类型候选、可见标签、公式、缓存值、可信度和警告。
- `mappingCoverage`：高、中、待确认三档数量。
- `correlationReferences`：相关性命名区域及其目标单元格，仅登记不执行联合抽样。

当前兼容矩阵包含 `7.0.0.0`、`7.2.0.0`、`11.1.3869.0` 和 `11.1.2.4.*` 版本标签。其余已识别版本仍可生成审计报告，但状态为部分兼容或待适配，不生成可执行对象。

## 可信度等级

- 精确：对象类型、单元格、参数和约束均通过核对。
- 部分：能够定位对象，但部分字段需要用户确认。
- 未知：版本或对象标识不在兼容矩阵中。
- 损坏：引用、校验或数据块结构不完整。

## 全目录兼容验证基线

- 本机目录共 46 个文件：44 个 `.xlsx/.xlsm`、2 个非工作簿文件。
- 2026-08-12 只读重算结果：38 个匹配工作簿、4 个无公式工作簿、2 个非工作簿、2 个边界工作簿；迭代工作簿以缓存值为初始状态执行自主重算并记录收敛状态。
- `Cost Estimation.xlsm` 中无 OOXML 关系目标的隐藏 VBA 模块项已安全跳过；VBA 字节未读取、保留或执行。
- 剩余差异均已结构化分类，不以 Excel 缓存值冒充自主结果。`Product Launch.xlsm` 保留 7 个 Oracle 私有随机函数诊断；`Value Stream.xlsm` 和 `Workforce with Queuing.xlsx` 均以缓存值为初始状态完成自主迭代，并在 1 次后收敛。`Workforce with Queuing.xlsx` 的标准公式数值差异已由 679 降至 0，保留 118 个 Oracle 私有函数诊断；另有 425 个文本差异均来自源文件把公式应得的 `Closed` 缓存为 `Open` 的同一传播链，报告保留该陈旧缓存证据而不篡改自主公式语义。
- 机器可读报告：`artifacts/oracle-examples-validation.json`；清单哈希 `6ad09eb4da7ca92f34ada68bff3df5eb3e6587eecb5e499968f8c573cbdb1c16`。
- 普通 Excel 工作簿负样本。
- 修改、截断、重复命名区域和超大压缩包安全样本。
- 用户授权提供的不同年份和补丁版本工作簿。
- 对每个对象生成 Oracle 环境人工核对记录和 `.cbw.json` 黄金文件。

## 法律控制

- 使用目的限定为互操作迁移。
- 不绕过许可证校验，不调用或分发 Oracle 代码和密钥。
- 不写回 Oracle 私有格式。
- 研究记录、格式说明与生产实现分离。
- 正式发布前由法律顾问确认适用许可证和司法辖区要求。

验证命令：`pnpm validate:oracle-examples`。报告只保存文件摘要、计数、公式/缓存/自主值差异和中文诊断，不复制私有数据块或源文件。当前缺少独立电子表格工具交叉复核，因此报告属于产品解析器证据，不等同于第三方解析器双重验证。

## 只读映射边界

1. 不解码或重建 `CB_DATA_` 私有载荷，不执行 VBA，不访问外部链接。
2. 语义候选只来自工作簿可见工作表的标签、公式、数值和命名区域目标。
3. “高”表示标签规则与单元格证据一致，不等同于 Oracle 内部对象已验证。
4. 只有用户逐对象确认后，后续版本才可生成新的 `.cbw.json` 文档；原始文件始终保持不变。

## Oracle Examples 可见分布候选（2026-08-21）

只读识别器现支持从同一可见参数行提取不同列布局的 Normal、Triangular、Uniform 和 Lognormal 候选：Cell Phone 的 `F/G/H`、Loan Process 的 `E/F/G`、Toxic Waste Site 的 `G/H/I` 均保留实际来源单元格。两参数 `Lognormal (mean, st dev)` 按其可见定义转换为开放模型的 `location=0`、`logMean` 和 `logStandardDeviation`；三参数 `Lognormal(location, mean, std dev)` 则保留位置参数并从算术空间转换到对数空间。转换证据与原始可见参数单元格一并输出。

Loan Process 的权威公共对象集合已纠正为 5 个假设 `Model!C14/C16/C18/C20/C24` 与 Forecast `Model!C26`。`Model!C22=16` 是标准可见公式链中的确定性 Step 5 常量，不是当前 public assumption object；其公开 percentiles 全为 0、Statistics 全为 null，与 `ExtractDataND` 的 `1003×7`（trial + 5 assumptions + C26）结构一致。可见 “Fit to data on Data tab” 文字不得用于把 C22 恢复为假设，也不得触发自行拟合、读取 `Data`/`CB_DATA_` 或解释私有载荷。

C18 的公开确认合同为二段均匀混合：80% `Uniform[16,32]` 与 20% `Uniform[32,48]`，产品表示为 `piecewise-uniform-mixture`。`artifacts/crystal-ball-public-assumption-query-loan-process.json` 对 5 个公开假设的 `GetAssumPercent` 均为 11/11、`GetAssumStat` 均为 20/20 available；它仍是 partial query evidence，因为 `GetAssumData` unavailable，且旧脚本没有源 SHA before/after 与 PID+StartTime cleanup 审计。不得将这两项缺失解释为 Statistics 不可用，也不得升级安全级别或扩大为完整参数、相关性、RNG/parity 证据。`artifacts/loan-process-public-trial-input-evidence.json` 已证明固定 A/B 的 5 个假设与 C26 六条序列各 1000 项逐值一致，并以 `C22=16` 和 `C26=SUM(C14:C24)` 完成 1000/1000 `Object.is` exact 公式重放。

Loan Process external-sequence OpenModel 已完成同序列 1000/1000 exact，最终 replay SHA-256 为 `89DCF944C86C3C71FD2C9E986ED3973C644A1E1B4AAA15AE4225DB0B60A26B92`。其 `contentLayout` 固定 Oracle `841×406` 内容区的 header/title/axes、`hours` 单位与“预测值”legend；频数柱采用 3D 结构，并恢复均值线、白底蓝边均值方块与文本。certainty footer 位于内容区外，`-∞/96` 按 Oracle 插值经验 CDF 将 `0.714063900449553` 呈现为 `71.41%`。renderer 证据 SHA-256 `72DAC3AC7111BB81BE3F79FFE1BDDB89E90E33A4FB1FB203B65D3B9A908F6D82` 对 50 箱、`2.8σ` 与 `997/1/2` 显示/下溢/上溢计数匹配；但样本未命中显示上边界，`includeMaximum=false/true` 均匹配，故候选 `[false,true]` 与 `chartCompatibility=partial` 不变。最终 browser raster SHA-256 `9219A964CBDA059CB7D30E3A86EDF9AA3C5F11DEF7D7CDC54CAE7876C758473A` 的五图 A/B 均可重复；column/area/outline/cumulative/reverse exact-pixel ratios 为 `.7336972757039181/.7740023312617514/.7990868248566391/.7985947997633593/.7863644617304054`，状态 `strict-pixel-parity-different`。certainty 数值/颜色对齐没有关闭严格像素差异；3D column 相对平面严格像素存在 tradeoff，剩余差异包括布局、刻度、标题、3D 几何与样式。谱系保持单向、无循环 SHA；端点、自主 RNG、相关性与 full parity 仍阻塞。生产及已提交 replay 不依赖 Oracle，仅重新取证需要 Oracle；禁止读取/解释 `CB_DATA_`、`CBCR_*`、执行源 VBA或写回源工作簿。

Toxic Waste Site 的可见二维输入合同另存为 `artifacts/toxic-waste-2d-input-contract.json`：仅记录 `Model!C4:C7` 可见分布参数、`Model!C9` 预测公式、建议的外层/内层分组和 100×1000 运行设置；不读取或解释 `CB_DATA_`，不执行 VBA，也不包含 Oracle 随机数或逐试验结果。该合同仅用于迁移前人工核对，不能作为 Oracle 二维仿真数值或图形黄金。

参数行缺失、布局歧义、数值不完整或约束不满足时，候选保持 `unresolved`，不会跨行寻找数值、读取 `CB_DATA_`、解释 DevKit 私有索引或自动生成可执行对象。所有解析候选仍固定 `requiresManualConfirmation=true`，必须逐对象人工确认后才能映射到 `.cbw.json`。

## Futura with OptQuest 只读证据与对标退出条件

`Futura with OptQuest.xlsx` 在 `artifacts/oracle-examples-validation.json` 的只读验证状态为 `matched`：文件 SHA-256 为 `a07ac9f5f4c7dd6817065e2b05129f46148b1afe47ea14cf86f91174f64b4481`，可见工作表为 `Description`、`Model`，26 个可见公式均匹配；兼容识别器定位 5 个对象引用、1 个相关性引用和 4 个 `CB_DATA_` 数据块，且不存在 VBA 项目。另一个只读工作簿清单审计记录 8 个 `CB_Block*` 定义名元数据条目；它是定义名计数，不等同于也不替代 `CB_DATA_` 数据块计数。该结果只证明可见公式和容器结构可审计，不证明 OptQuest 的变量、目标、约束、候选顺序、搜索策略、停止/重试条件、最优解或 Pareto 图形。

该示例继续遵循只读映射边界：不得读取、解释、解码、重建或写回任何 `CB_DATA_` 私有块；相关性引用仅作引用登记，不能推断参数；不得执行宏或更新外部链接。产品自主确定性网格搜索与其 `optimizationRunId`、模型哈希和配置谱系是独立产品合同，不得被标称为 Oracle OptQuest 结果或 Oracle parity。

只有在获得适用授权，并确认所用公开结果接口/导出不会写回源工作簿或触发私有载荷读取后，才可启动 Oracle 对标。每次受控采集必须固定并记录文件哈希、Crystal Ball/OptQuest 版本、模型与可见配置、目标/方向/目标值、约束、种子（如适用）和停止条件；结果必须包括公开的终态、总/已评估/可行计数、最优解、恰有两个目标时的 Pareto 点及横纵轴语义、取消/失败诊断和可审计运行身份。以同配置分别执行 Oracle 与产品路径至少两次，取得数值、图形结构/SVG 或等价公开结构化黄金，并关闭所有差异后，才可考虑更新该记录；私有块、静态最优值、演示页面、缓存结果或产品派生 Pareto 图均不能作为退出证据。

## 公开 API 证据边界

2026-08-14 对本机 `CBCOMDevKit.dll` 和 `DevKit.dll` 进行了只读程序集反射，证据保存在 `artifacts/crystal-ball-public-api-inspection.json`，复现命令为：

```powershell
pwsh -NoProfile -File scripts/inspect-crystal-ball-public-api.ps1
```

反射结果确认：

- `CBCOMDevKit.Simulation.Assumption` 没有逐试验值属性；
- `DistributionTypes` 公开枚举确认 `Normal=0`、`Triangular=1`；这只能解释公开 `GetAssum` 类型码，不能推出参数或随机数合同；
- `ForecastStatistics` 只公开聚合统计字段；
- `SimRunOptions.SaveAssumptionValues` 是运行配置，不是逐试验值读取接口；
- 托管 `DevKit` 类型表面没有 `GetAssumData` 方法；
- `ExtractDataND` 和 `cbExtChartBins` 只证明存在导出命令表面，不能证明可无副作用直接读取 Chart Bins。

因此，在没有单独确认导出命令写入边界前，Q-001 不执行该命令、不读取或解释 `CB_DATA_`，也不把该 API 表面当作 Oracle 输入或图形黄金结果。上述结论仅用于兼容性边界和阻塞证据，不作为产品计算服务依赖。

## GJB 5000B 外部序列一致性验收

GJB 5000B“质量目标与缺陷密度量化”模型已建立隔离的 `external-sequence` 验收路径。该路径先在具备合法 Oracle Crystal Ball 环境的验收机中，通过公开 DevKit 提取假设与预测的 Trial Matrix；随后由产品自主计算内核逐行回放相同的假设序列，并比较预测输出。它验证的是“给定同一外部假设序列时的公式计算与预测序列一致性”，不验证产品原生随机数生成器与 Oracle 相同。

### 依赖边界

- 产品生产运行的蒙特卡洛和拉丁超立方抽样始终使用自主计算内核，不需要安装或调用 Oracle。
- 已提交的 Trial Matrix 和一致性证据可直接由产品内核回放，回放已提交证据不需要 Oracle。
- 只有重新采集或更新 Oracle Trial Matrix/黄金证据时，才需要在隔离的、获得授权的 Oracle 验收环境执行公开 DevKit 脚本；该脚本不是生产服务依赖。
- 验收脚本将 VBA 自动化安全级别设为禁用，不运行用户宏或更新外部链接；源工作簿不保存、不写回，源 VBA 不执行；Trial Matrix 提取工作簿读取后以“不保存更改”方式关闭。

在 Oracle 验收环境采集 1000 次试验、种子 999 的 Trial Matrix：

```powershell
pwsh -NoProfile -File scripts/run-gjb5000b-oracle-comparison.ps1 `
  -WorkbookPath '<受控的 GJB 5000B 验收工作簿路径>' `
  -Trials 1000 `
  -Seed 999 `
  -CaptureTrialMatrix `
  -OutputPath artifacts/gjb5000b-oracle-trial-matrix-raw.json
```

使用固化的 Trial Matrix 构建或重新生成产品回放证据：

```powershell
pnpm exec tsx scripts/build-gjb5000b-oracle-conformance.ts
```

构建脚本默认读取 `artifacts/gjb5000b-oracle-trial-matrix-raw.json`，写入 `artifacts/gjb5000b-oracle-conformance.json`；若采集未完成、不是 Monte Carlo 来源，或安全字段表明源工作簿/VBA/提取工作簿违反只读与不保存合同，脚本会拒绝生成一致性证据。

### 当前证据结论与限制

当前 GJB 证据固定为 1000 次试验、种子 999、Monte Carlo、相同随机数设置。在回放 Oracle 假设逐试验序列后，三个预测的 `exactMatches` 均为 1000，`maxAbsoluteDifference` 均为 0，且计算错误数为 0。因此可以声明：**该 GJB 模型在已固化的 Oracle 外部假设序列下，三个预测逐试验严格相等。**

该结论不能扩展为通用 Oracle parity。产品原生 PCG 随机序列与 Oracle 原生序列仍然不同；相同的种子数值不代表 RNG、种子展开、正态变换或变量抽样顺序相同。严格的“产品原生 RNG 对 Oracle 原生 RNG”一致性未通过，也不作此声明。其他模型、LHS、相关性、Oracle Chart Bins、SVG 和 OptQuest 仍需各自的黄金证据与验收结论。

### 图形与统计一致性证据

`artifacts/gjb5000b-oracle-graphical-conformance.json` 将 Oracle `ExtractDataND` 导出的三个预测完整范围 Chart Bins，与同一外部假设序列的产品回放结果绑定。每个预测均为 50 箱、合计 1000 次试验。当前结论严格分为：

1. 50 箱的频数、概率、累计概率和反向累计概率逐项位级一致；
2. 许可证恢复后的 A/B `binary64-hex-v1` 证据表明：三个预测的 1000 个逐试验值、P10/P25/P50/P75/P90，以及完整范围 50 箱的顺序构造边界均逐位一致；
3. Statistics 尚未逐位一致。当前最大差异集中在方差/标准差/变异系数/均值标准误、偏度和峰度，已保持 fail-closed；不能以十进制显示相同或 ULP 很小替代严格通过；
4. 产品页面使用 2.8σ 显示范围重新构建 50 箱，可能排除上下尾部试验；它与 Oracle `ExtractDataND` 的完整范围 50 箱是两个不同合同，必须分别核验；
5. 产品 SVG 使用确定性的 `distribution-svg-1.0.0` 几何元数据，记录视口、绘图区、分箱/点位、有限坐标、均值线、试验计数和结果谱系，并明确标记为 `product-derived`；该元数据支持产品自身回归，不是 Oracle SVG 黄金。

Oracle Crystal Ball 11.1.4323.0 的公共 DevKit 只读复验现已取得独立的 2.8σ 显示范围 50 箱黄金，来源为 `artifacts/gjb5000b-oracle-gfx-displayed-run.json`。三个预测的显示/下尾/上尾试验数分别为：C13 `997/3/0`、C14 `994/4/2`、C15 `994/3/3`，与产品页面逐项一致。各显示箱的频数、概率、累计频数/概率和反向累计频数/概率逐值精确；上下边界均在 8 ULP 等效 binary64 容差内，但不是位级一致。重建后的 `artifacts/gjb5000b-oracle-graphical-conformance.json` 状态为 `displayed-chart-bins-matched`，并记录 `oracleDisplayedBinGoldenAvailable=true`。

当前仍未取得 Oracle SVG。Oracle 端窗口像素黄金和产品同外部序列浏览器 PNG 证据均已建立，但跨渲染器比较仍有像素差异，详见下节；不得把显示分箱数值一致或任一端自身可重复扩大为产品与 Oracle 的完整图形 parity。

重新采集图形证据只允许在安装了合法 Oracle Crystal Ball 的隔离验收机执行：

```powershell
pwsh -NoProfile -File scripts/run-gjb5000b-oracle-comparison.ps1 `
  -WorkbookPath '<受控的 GJB 5000B 验收工作簿路径>' `
  -Trials 1000 `
  -Seed 999 `
  -ChartBins 50 `
  -CaptureGraphicalAnalysis `
  -SkipForecastTrialValues `
  -OutputPath artifacts/gjb5000b-oracle-gfx-displayed-run.json
```

`-SkipForecastTrialValues` 保留公开的 Statistics、Percentiles、完整范围及 2.8σ 显示范围分箱采集，但跳过本次图形刷新不需要的 `GetForeData` 预测逐试验读取。采集继续遵守源工作簿、完整范围提取工作簿和显示范围提取工作簿全部关闭且不保存的合同。

使用已固化的 Oracle 图形证据和外部序列回放证据重新构建比较，不需要 Oracle：

```powershell
pnpm exec tsx scripts/build-gjb5000b-oracle-graphical-conformance.ts
```

图形证据与数值证据采用相同依赖边界：生产运行和已提交证据回放均不依赖 Oracle；只有重新生成 Oracle 黄金证据时才需要本地许可环境。上述图形结论也不改变原生 RNG parity 未通过的状态。

### Oracle 窗口像素黄金

`artifacts/gjb5000b-oracle-pixel-conformance.json` 记录两次独立 Oracle 11.1.4323.0 运行 A/B 的窗口级像素复验，状态为 `oracle-window-pixel-baseline-repeatable`。两次运行绑定同一工作簿 SHA-256 `0E1B0FF23F11CABE806EE8F59FE30F532437C857A6065E0EEE9C160D2B81764D`、1000 次试验、种子 999、Monte Carlo 和 50 箱；每次运行使用不同的隔离 Excel PID，并记录 `Quit()` 请求、精确进程身份核验和最终 `processExited=true` 的清理审计。

七类窗口包括频率柱形、频率面积、频率轮廓、累计轮廓、反向累计轮廓、统计量表和百分位表。A/B 每类均以 `PrintWindow/PW_RENDERFULLCONTENT` 捕获为 708×484、96 dpi；裁剪后的 674×364 图表内容区和分析表内容区 RGBA 逐像素精确一致，`differingPixels=0`。整窗像素因非内容区窗口元数据不同而不完全一致，因此只把裁剪后的白名单内容区作为 Oracle 像素黄金。

验收基准已由旧的整屏截图改为白名单 Forecast 窗口的离屏捕获。新图像只包含目标 Oracle 窗口，不包含桌面、其他应用或工作簿背景，避免将无关或敏感屏幕内容写入证据。

产品现已通过已提交的 `artifacts/gjb5000b-oracle-external-sequence-replay.cbw.json` 恢复同一 1000 条外部序列，并为频率柱形、频率面积、频率轮廓、累计轮廓和反向累计轮廓生成两轮浏览器原生 PNG。两轮产品图逐图 RGBA 完全一致，证据保存在 `artifacts/gjb5000b-product-browser-same-sequence-evidence.json`，因此产品同序列像素证据已可用且自身可重复。

图表页提供显式“Crystal Ball 11.1 兼容”渲染配置，并在该配置下提供“百分比”数值标签格式。兼容配置不会改变底层试验值或分箱数据，只固定用于对标的渲染合同：

- 产品和 Oracle 可比较内容区均为 674×364；
- 频率/概率双轴范围和步长、横轴 `4.00%/5.00%/6.00%/7.00%/8.00%` 标签，以及“平均值 = 6.07%”词汇已经对齐；
- 不透明 `#F0F0F0` 画布、`#FFFFF2` 内层绘图区、Oracle 蓝/灰调色板、网格与边框已经对齐；
- 50 箱内层绘图区、均值线/标签框和端点把手几何已经固定；
- 累计和反向累计使用 0.00–1.00 / 0–1000 双轴、0.10 / 100 步长、11 条网格和 51 个有限端点；根据许可证恢复后的内容区证据，累计视图采用独立的窄双轴框 `x=57..612` 与数据纵向范围 `y=46..333`，不再错误复用频率图宽度。

`artifacts/gjb5000b-product-oracle-pixel-comparison.json` 已将产品五类兼容 PNG 与 Oracle 674×364 内容区进行严格 RGBA 比较。当前 `exactPixelRatio` 分别为：

| 视图 | 精确像素比例 |
|---|---:|
| 频率柱形 | `0.855390158802622` |
| 频率面积 | `0.920818795447876` |
| 频率轮廓 | `0.909426256236345` |
| 累计轮廓 | `0.870072064434082` |
| 反向累计轮廓 | `0.868649525548635` |

因此当前为 `productSameSequencePixelEvidenceAvailable=true`、`productPixelsRepeatable=true`、`viewportComparable=true`，但 `strictCrossRendererPixelParity=false`。左纵轴标题已依据字形掩码统一向右平移 5px，五类图的严格比例均得到改善；剩余阻塞集中在浏览器与 Oracle Forecast 窗口的字体栅格器、字形度量、文本抗锯齿以及其他标签/边距布局；不得通过缩放、插值或事后图片处理伪造逐像素一致。Oracle SVG 也仍未取得。逐试验值、五个固定百分位、完整范围分箱边界及分箱计数已经位级一致；Statistics 与跨渲染器 RGBA 仍未通过。

`scripts/run-gjb5000b-oracle-comparison.ps1` 使用 `binary64-hex-v1` 并行编码合同，为统计量、百分位、逐试验值、Trial Matrix 和图形分箱数值写入 16 位 IEEE-754 十六进制位型。许可证恢复后已生成 `artifacts/gjb5000b-oracle-binary64-run-a.json` 与 `artifacts/gjb5000b-oracle-binary64-run-b.json`；两次独立运行的逐试验值、百分位、分箱和 Oracle 内容区像素均可重复。10、100、1000 次试验的独立 Statistics 探针仍未识别出可同时解释所有字段的通用聚合顺序：排序两遍法可把标准差降至 0 ULP、方差最多 1 ULP，但会放大偏度误差；因此生产代码不硬编码样本或 Oracle 输出，Statistics 继续保持未通过。

进一步的受控排列探针记录在 `artifacts/gjb5000b-oracle-controlled-sequence-probe.json` 与 `artifacts/gjb5000b-oracle-stat-order-candidates.json`。隔离进程在 `AutomationSecurity=3` 下已确认公开 `CBLoaded=true`，DevKit 与源工作簿均只读，源 SHA-256 前后相同且进程正常退出；但公开 `SetAssum`/`SetForeData` 的版本化参数、索引和注入语义仍未确认，因此流程在定义对象和注入受控序列前主动阻断，没有执行 `RunRun`、`GetForeStat` 或 `GetForeData`。源工作簿未修改、VBA 未执行、私有载荷未读取或持久化。现有 9 条 Oracle 公开序列上的 current、数值升序后二遍求和、Kahan、Neumaier、Pairwise 五类候选均不能同时使方差、标准差、CV、均值标准误、偏度和峰度位级一致。因此该探针状态为 `blocked-before-definition`/`derived-only`，不能升级为 Oracle Statistics 黄金；恢复条件是取得公开且版本化的受控序列注入合同，而不是降低宏安全级别。

重新生成 Oracle A/B 窗口黄金必须在本地许可 Oracle 验收机中分别执行两次，使用不同输出目录和结果文件，例如：

```powershell
pwsh -NoProfile -File scripts/run-gjb5000b-oracle-comparison.ps1 `
  -WorkbookPath '<受控的 GJB 5000B 验收工作簿路径>' `
  -Trials 1000 -Seed 999 -ChartBins 50 `
  -CaptureGraphicalAnalysis -CaptureChartScreenshots `
  -ScreenshotDirectory artifacts/gjb5000b-oracle-binary64-window-charts/run-a `
  -OutputPath artifacts/gjb5000b-oracle-binary64-run-a.json

pwsh -NoProfile -File scripts/run-gjb5000b-oracle-comparison.ps1 `
  -WorkbookPath '<受控的 GJB 5000B 验收工作簿路径>' `
  -Trials 1000 -Seed 999 -ChartBins 50 `
  -CaptureGraphicalAnalysis -CaptureChartScreenshots `
  -ScreenshotDirectory artifacts/gjb5000b-oracle-binary64-window-charts/run-b `
  -OutputPath artifacts/gjb5000b-oracle-binary64-run-b.json
```

使用已提交的 A/B 证据重建像素比较不需要 Oracle：

```powershell
pnpm exec tsx scripts/build-gjb5000b-oracle-pixel-conformance.ts
```

使用已提交的 Oracle 像素黄金和产品浏览器证据重建跨渲染器比较，同样不需要 Oracle：

```powershell
pnpm exec tsx scripts/build-gjb5000b-product-oracle-pixel-comparison.ts
```

与其他 Oracle 验收证据相同，生产运行和已提交证据回放不依赖 Oracle；只有刷新 Oracle 窗口黄金时才需要本地许可安装。

## Cell Phone 外部序列与 Oracle 图形合同边界

Cell Phone 的公开 Trial Values 证据覆盖 `Model!D11`、`Model!D12` 和 Forecast `Model!D15` 各 1000 条。产品在相同 D11/D12 外部假设序列下重放 D15 公式，1000/1000 逐项 exact；这只证明公式重放，不证明自主 RNG stream 与 Oracle 相同，当前两者仍不同。`artifacts/cell-phone-oracle-external-sequence-replay.cbw.json` 可在无 Oracle 的生产运行时恢复和审计，`productionOracleDependency=false`；只有重新采集 Trial Values、原生窗口或刷新 Oracle 黄金时才需要获许可的 Oracle 环境。

external-sequence replay v1.1 的 `oracleChartContract` 只用于已获批外部序列证据，固定 50 箱、`2.8σ`、`evidenceId`、`includeMaximum`，并新增两枚严格布局 profile：Cell Phone=`700×385`、GJB=`674×364`。v1.0 仍可解析，但没有布局 profile；任何 profile/crop 错配必须 fail closed，普通自主仿真禁止夹带该合同。Cell Phone 使用 `[min,max)`（`includeMaximum=false`），显示/下尾/上尾为 `980/19/1`；GJB 5000B 使用 `[min,max]`（`includeMaximum=true`）。

Cell Phone 同序列 forecast values 以及 50 箱频率、概率、累计、反向累计点位可标 exact；Statistics 仍有 1–15 ULP 差异，其中 p50 为 2 ULP，不得扩大为统计 parity。产品已实现 Cell Phone `700×385` 结构与确定性 SVG 页脚，并由 DOM/序列化合同约束。真实 in-app browser 已通过 `ChartSvg→DevelopmentAcceptanceRaster→canvas.toDataURL` 生成频率柱形、面积、轮廓、累积和反向累计五图；`artifacts/cell-phone-product-browser-raster-evidence.json` SHA 为 `3A4AA40A901C9A241994066260E1C60AC70C88FCFD85771B5B1217BB8CF6CE11`，五图 A/B 各自逐字节一致，但相对 Oracle 的 exact pixel ratios 为 `.7826530612244897/.8308460111317254/.8298923933209648/.8030686456400742/.7999257884972171`，因此 `strictCrossRendererPixelParity=false`。这关闭的是产品浏览器重复性，不是跨渲染器像素、Statistics 或自主 RNG parity。生产运行和已提交 replay 不依赖 Oracle，只有重新采集黄金证据需要获许可 Oracle。

主要追踪材料：

- 脚本：`scripts/build-cell-phone-oracle-replay-model.ts`、`scripts/build-cell-phone-oracle-chart-golden.ts`、`scripts/build-cell-phone-oracle-sequence-renderer-conformance.ts`、`scripts/build-cell-phone-same-sequence-comparison.ts`；
- 工件：`artifacts/cell-phone-oracle-external-sequence-replay.cbw.json`、`artifacts/cell-phone-oracle-chart-golden.json`、`artifacts/cell-phone-oracle-sequence-renderer-conformance.json`、`artifacts/cell-phone-same-sequence-comparison.json`；
- 门禁：`tests/cell-phone-oracle-replay-model.test.ts`、`tests/cell-phone-oracle-sequence-renderer-contract.test.ts`、`tests/oracle-chart-contract-open-model.test.ts`、`tests/oracle-chart-contract-ui.test.tsx`。

## Shampoo Sales Predictor UI/报告/趋势证据边界

`artifacts/ana-005-shampoo-oracle-ui-auto-comparison.json` 与对应 raster comparison 是当前 Shampoo Sales 权威状态：Oracle UI 自动 BEST、两次原生报告和 `546×326` 趋势图均已取得且 Oracle A/B 可复验。产品 Holt 与 Oracle 二次指数平滑的 RMSE、12 期 value/lower/upper 只允许声明在 `0.001` 工程容差内匹配，不得写成逐值 exact；产品与 Oracle raster 仍为 `different-not-pixel-identical`。这关闭 UI/BEST/报告/趋势证据来源缺口，但不关闭自主 RNG、相关性、像素或完整 Oracle parity。产品运行与证据回放保持 `productionOracleDependency=false`；仅刷新 Oracle 黄金需要获许可的 Oracle 环境。

显式 fixed-Holt 回放与自动模式严格分离：`TimeSeriesDefinition.holtParameters` 仅在 `method='holt'` 下合法，结果分别记录 `holtModel=fixed/fixed-parameters` 或 `estimated/least-squares`。以公开 `alpha=0.4369104502259221`、`beta=0.015059409770449159` 构建的 `artifacts/shampoo-sales-oracle-fixed-holt-replay.cbw.json`，对绑定 Shampoo 输入与配置的 RMSE、12 期 forecast/lower/upper 达到 `Object.is` binary64 exact；构建器为 `scripts/build-shampoo-fixed-holt-oracle-replay-model.ts`，期间标签绑定可见 `Model!B4:B42` 周度 Excel serials 及 `periodLabelRange`。这不是自动 optimizer parity；objective/trajectory/stopping、raster/pixel、完整 Predictor、Oracle RNG/相关性仍未对齐，生产不依赖 Oracle。

## Sales Projection 公共 Trial Values 与公式重放边界

`artifacts/sales-projection-public-trial-input-evidence.json` 已通过受支持的公开 `ExtractDataND Trial Values` 安全完成固定 A/B 取证，覆盖 `Model!D4:D15` 与 Forecast `Model!F15` 各 1000 条，运行配置为 seed `999`、Monte Carlo、使用同一随机数序列、百分位方向 `below`。工件记录联合序列 SHA-256 前缀 `BF20469...`；以工作表可见初值 `C4=12200000` 和 12 季度递推公式重放 F15，状态为 `formulaReplay=ready`，1000/1000 项均满足 `Object.is` exact，`maxAbs=0`，F15 序列 SHA-256 前缀为 `93E0AF...`。

源工作簿 SHA-256 `D8FDE790846EB3B651BD8C19BEC20CA8E826F5B7C4D3F4F9A9F768472765734E` 在取证前后不变；流程只读、禁宏、不更新外链、不保存、不执行 VBA，也不读取或解释私有 payload。早期 `GetAssumData` 不可用是历史 API 路径限制，不得再据此声称 Sales Projection 的公共 Trial Values 或同序列公式重放缺失。

该证据只关闭公共输入序列和公式重放缺口。已交付的 `artifacts/sales-projection-oracle-external-sequence-replay.cbw.json` 是可离线恢复的 external-sequence 产品运行：确定性 SHA-256 `F748C4D01860E694577BC969ECFA0492BB9838280EBFB4F0CB503556B9674D78`、`modelHash=fnv1a64:0e3a9f53a1c4f5d8`、`runId=run-821a4fc4d9f9d45c-0002`，绑定 1000/seed 999/Monte Carlo/same/below、12 个 D4:D15 假设及 F15 exact。其 `oracleChartContract` 固定 profile `oracle-cb-11.1-forecast-content-708x385-v1`、crop `708×385`、50 bins、`2.8σ`、`includeMaximum=true` 和 `evidenceId`；App 导入后只渲染一个带确定性页脚的 SVG，708 个几何值必须有限。

该 external-sequence `runId`/`modelHash` 不是自主 RNG 运行。公开相关性只读复验已绑定 `artifacts/crystal-ball-public-correlation-sales-projection.json`：Oracle Crystal Ball `11.1.4323.0` 中 78 对 `GetCorrelationByRef` 查询均可重复，但返回值均为状态值 `2`；`GetCorrelation` 的 144 个矩阵探针同样返回 `2`，`EnumCorrelation` 返回 `0` 且未填充输出参数。这些值不满足 `[-1,1]`、对角线为 1、对称性和完整矩阵合同，因此 `correlationContract=blocked-public-api-noncoefficient-values`，不得解释为相关系数、分组或顺序。源 SHA-256 前后相同，取证只读、禁宏、不更新外链、不保存且隔离 Excel 正常退出。恢复条件是取得公开且文档化的相关系数/分组/顺序返回合同并完成只读 A/B 校验。

`artifacts/sales-projection-product-comparison.json` 现已补齐真正的自主独立抽样产品基线，工件 SHA-256 为 `C356508AC2A16597A6E06B279A223CFA3197EBAADB067F60054D2EDF6D86E084`。产品从标准工作簿可见 `Model!D4:D15` 的 12 个正态边际定义构建通用运行模型，以 1000 次、seed `999`、Monte Carlo、same、below、无相关性配置连续运行两次；两次假设和 F15 序列逐值重复，`runId=run-821a50c4d9f9d60f-0003`、`repeatRunId=run-821a4dc4d9f9d0f6-0004`、`modelHash=fnv1a64:0e3a9f53a1c4f5d8`、result/engine `1.1.0/0.2.0`，完成 1000/1000 且 0 个计算错误。Oracle 公开假设序列没有注入该自主运行；产品 F15 与 Oracle F15 为 `0/1000` 逐值 exact，最大绝对差 `8364048.42820384`、最大 ULP `2436331780471952`，因此状态为“有差异”，根因边界记录为 RNG/CORR。可见公式使用公开 D4:D15 时仍为 1000/1000 `Object.is` exact；这证明差异不应归咎于已验证的可见递推公式，但在相关系数、分组、抽样顺序和 Oracle RNG 未公开前，也不能把差异进一步硬分解或修补为模型特例。

`autonomousRngAlgorithm`、完整 Statistics 与 browser RGBA pixel parity 仍未关闭；必须保持 `oracleParityClaimed=false` 与 `productionOracleDependency=false`。生产运行不依赖 Oracle，只有重新采集公开证据时需要获许可的 Oracle 环境；Q-002 继续 blocked，不得扩张为自主 RNG、联合相关性或完整 Oracle parity。追踪路径包括 `scripts/build-sales-projection-oracle-replay-model.ts`、`scripts/build-sales-projection-oracle-sequence-renderer-conformance.ts`、上述 replay 工件，以及 `tests/sales-projection-oracle-replay-model.test.ts`、`tests/oracle-chart-contract-open-model.test.ts`、`tests/oracle-chart-contract-ui.test.tsx`。

Sales Projection 的五类产品图已改用应用内浏览器的生产 `ChartSvg → Canvas.toDataURL` 原生 `708×385` PNG 取证，不再把 SSR/Sharp 输出称为浏览器图。频率柱形、频率面积、频率轮廓、累计轮廓和反向累计轮廓分别执行 A/B 两次，每类产品 PNG 均逐字节且逐 RGBA 像素一致。最新证据 SHA 为 `AA2B17B1817E35BD78D4C763E8A0EEB6106FC4F01B3D7463AD1FEB7AC79D9996`；对同一 Oracle `708×385` 内容黄金的严格 `exactPixelRatio` 依次为 `0.7904028175214616`、`0.8476483968009392`、`0.8454215276249174`、`0.8060459314696603`、`0.8055469953775038`，因此整体状态仍为 `strict-pixel-parity-different`。

本轮仅修复可由黄金图证明的通用显示合同：`-∞/∞` 默认确定性范围不再生成整幅覆盖层或有限边界线；`700/708` 原生内容 profile 不再生成被裁切的窗口标题；数值横轴按显示域使用确定性的 `1/2/5` 漂亮刻度，Sales 自动得到 `16M/18M/20M/22M/24M`；频率右轴按约六个区间显示为 `0–50`、步长 `10`。这些规则不改变序列、分箱、柱高、累计点位或统计值，也没有按 Sales 模型名称硬编码。

Oracle 风格均值标记已恢复为可选合同：频率、累计与反向累计图开启后都显示均值线、受绘图区约束的白底蓝边框及“平均值/均值”文本，并根据剩余空间自动置于均值线左侧或右侧；统计量与百分位数表格隐藏标记。其余差异仍主要来自 Chromium 与 Oracle/GDI 的字体栅格、抗锯齿、字形度量和边距定位；不得通过截图后处理、缩放或插值伪造像素 parity。

## Cell Phone 分布定义交叉核对证据

2026-08-14 使用公开 `GetAssumPercent` 结果和工作表可见参数，对 `Cell Phone.xlsx` 的 `Model!D11`、`Model!D12` 做了独立分布定义核对。复现命令为：

```powershell
pnpm exec tsx scripts/build-cell-phone-assumption-crosscheck.ts
pnpm test -- tests/cell-phone-assumption-crosscheck.test.ts
```

机器可读证据为 `artifacts/cell-phone-assumption-crosscheck.json`，当前状态为 `已核对分布定义`：20 个普通分位比较通过，2 个正态端点被标记为 `oracle-sentinel`，没有 `mismatch` 或 `missing`。普通比较使用绝对容差 `1e-6` 和相对容差 `1e-9`；正态 P0/P100 的 `-1.11E+307`/`1.11E+307` 按 Oracle 尾部哨兵处理，不与产品的机器精度截断分位数直接比较。

该证据只支持以下有限结论：可见参数候选与公开分位定义相容，`Model!D11` 可作为 `Normal(400, 20)` 候选，`Model!D12` 可作为 `Triangular(0.1, 0.3, 0.4)` 候选。它**不**证明 Oracle 逐试验输入、随机数序列、Chart Bins、统计口径或图形语义已经一致；Q-001 的 `ALG/STAT` 阻塞仍然有效，不能据此激活 Q-002 或将对象自动迁移为可执行开放模型。

## Shampoo fixed-Holt 同数据像素边界

replay SHA `8588B8AC...F6E4B9` 的数值为绑定参数/输入 binary64 exact，产品 `report-2d` SSR/PNG 在 `546×326` 自身重复一致。Oracle PNG `485806AE...1661DDB` 与产品 PNG `48857436...DE0620` 仍有 `30433/177996` 像素不同（ratio `0.8290242477359042`、MAE `7.696292332411964`、RMSE `29.336124975117247`）。仅移除可见单位文本改善指标，语义 `data-unit` 和明细单位保留。自动 optimizer 与 pixel parity 的恢复条件分别是通用公开 objective/trajectory/stopping 合同，以及同字体/GDI 兼容栅格合同或可重放 Oracle 像素证据；生产不依赖 Oracle、不读取私有载荷。

## Critical Path external-sequence 与浏览器像素边界

Critical Path 已取得 `Model!N4:N23+U4` 公共 Trial Values、U4 1000/1000 `Object.is` exact 公式重放、external-sequence OpenModel 和真实浏览器五图 A/B。replay SHA `F4508C34CDA7C9A545A3E9A08FA32B23DFAE4CDFDCC164356DA6F47D4F9F1AC9`，run/model 为 `run-82a880a3e6472958-0002`/`fnv1a64:5fcb1e7cec9c4df0`；浏览器证据 SHA `17C50E72AAE1DA0DB1ED21FF72641DD504D322DD2E530E7B3D808103E3FEA174`。Oracle `708×483` 以 top98 裁为 `708×385`，产品 50 bins、2.8σ、includeMaximum=true；五图 A/B 自身 RGBA 重复，但与 Oracle exact ratios 为 `0.6916831755814806/0.7007594100814439/0.8477181011079317/0.8061633281972265/0.8071098393132291`，状态 `strict-pixel-parity-different`。频率、累计与反向累计图均显示线+有界白蓝框+文本的均值标记并自动左右放置。相关性、RNG/抽样顺序与自主 RNG parity 未解决；生产/提交 replay 不依赖 Oracle，仅重新取证需要。

`artifacts/critical-path-product-comparison.json` 又补齐了真正的自主独立抽样基线，工件 SHA-256 为 `B32D1A5ED72809CA87FB528E237C87BC1E85FF98C2C6F4EBBBEB02295A150159`。产品从标准工作簿可见 `Model!H4:L23` 构建 20 个三角分布，以 1000 次、seed `999`、Monte Carlo、same、below、无相关性配置连续运行两次；两次假设流与 U4 序列逐值重复，`runId=run-82a881a3e6472b0b-0003`、`repeatRunId=run-82a886a3e647338a-0004`、`modelHash=fnv1a64:5fcb1e7cec9c4df0`、result/engine `1.1.0/0.2.0`，完成 1000/1000 且 0 个计算错误。Oracle 假设流没有注入自主运行；产品 U4 与 Oracle U4 为 `521/1000` 逐值 exact、`479/1000` 不同，最大绝对差 `1`、最大 ULP `4607182418800017408`。产品均值为 `0.38`，与 Oracle 的统计差值仅 `0.0010000000000000009`，说明边际统计已经接近，但不能由此替代逐试验 RNG/相关性合同。当前状态为“有差异（RNG/CORR）”，不得把二元输出的偶然逐值相同率或统计接近写成 parity。

Inventory System 已取得 52 个假设 `Model!G11:G62` 与 Forecast `Model!P6` 的公共 Trial Values。输入证据 SHA `F70EA9086BDAFD1F6074631323218C29CC0C748D569425B5C283375F5A5A7A7A`，A/B 联合输入 SHA `61A58AEF2320C4BDCD60287016D4F5CD9E60E931376AA56423B0445CF114377D`；公开对象合同确认 52 个假设均为 CBCOMDevKit `Poisson=2`、`λ=100`，`H/J/L` 仅为可见计算列，不得排序后解释为三角分布。可见 `P11:P62→P6` 公式重放为 1000/1000 `Object.is` exact。修正后的 external replay SHA `E4B2DE90C06D752D56E873DD92685B8C74DC16470B553731AA34BAFE1108864D`，run/model 为 `run-b83bc1ddd4da6cd5-0002`/`fnv1a64:f167d2d41d2ba0de`，严格布局 profile 为 `654×362`。

Inventory 已建立不注入 Oracle Trial Values 的自主 Poisson 基线，工件 SHA `1D56AB2B5AE464C656228F32F1A5128A8F7E56C14501515E63CECDB722A6C816`，run/repeat 为 `run-b83bc0ddd4da6b22-0003`/`run-b83bbbddd4da62a3-0004`、modelHash `fnv1a64:f167d2d41d2ba0de`；1000/1000、0 errors，两次 52 个假设流和 P6 序列逐值重复。产品 P6 与 Oracle P6 为 `0/1000` exact、1000 项不同，最大绝对差 `21378.799999999992`、最大 ULP `6367739128892620`，因此状态为 `有差异（RNG/CORR）`。Inventory browser 证据 SHA `4EAAA62B05791BD985A10E90B1A97E30918A7D429A579F42FA7FD47064A4D3B2` 的五图 A/B 各自重复 exact；与 Oracle 的 column/area/outline/cumulative/reverse exact ratios 为 `0.778963285856692/0.835288999273489/0.828294220014530/0.793392130028554/0.792036257962052`，状态仍为 `strict-pixel-parity-different`。频率、累计与反向累计图均恢复均值线、有界白底蓝边框和文本。公共输入、同序列公式回放、external-sequence OpenModel、自主基线和 browser A/B 已关闭；Oracle RNG、相关性/抽样顺序、full pixel/full Oracle parity 与多期间 Trend 仍未关闭。生产和已提交 replay 不依赖 Oracle，仅重新取证需要 Oracle。

## Return on Investment 外部预测序列与浏览器像素边界

ROI 已交付 `artifacts/roi-irr-oracle-external-forecast-sequence.cbw.json`，SHA-256 为 `1A52E4A36DFD2635B4C20963F16744817C4622124CD18FD3F728CBF77859DC23`。该文件直接绑定 Oracle 公共捕获的 `ROI Model!D15` 预测输出序列，1000/1000 条与原始 Trial Values 逐项 `Object.is` exact；它不是产品依据假设序列自主重算得到的预测结果。

自主可见公式回放仍为 `blocked-non-bit-exact`：1000 条中只有 147 条 `Object.is` exact，853 条 mismatch。因此外部预测序列的 1000/1000 exact 不得升级为公式引擎、IRR 聚合顺序、自主 RNG、相关性或完整 Oracle parity。

ROI 回放的 `oracleChartContract` 已绑定 `valueLabelFormat=percentage`、横轴 `32%..68%`/步长 `4%` 与右频数轴 `0..52`/步长 `4`。`artifacts/roi-product-browser-raster-evidence.json` 的 SHA-256 为 `3DCB6C5C41668C1831E150BC398A18234757E30A49E4DE81021AD5862EA66998`；column/area/outline/cumulative/reverse 的 exact pixel ratios 为 `0.7292978208232446/0.7962909971384547/0.7837662337662338/0.803393499156211/0.8015151515151515`，状态保持 `strict-pixel-parity-different`。五种分布图均默认显示可关闭的均值线、有界白底蓝边标签框和文字；标签框依据剩余空间自动位于均值线左侧或右侧并保持在绘图区内。统计量和百分位数表格隐藏均值标记。

`artifacts/roi-visible-formula-excel-probe.json` 是一次 fail-closed 的完整工作簿可见公式隔离探针：源文件只读且 SHA 未变，派生副本保留 3 张工作表和 156 个 defined names，但 Excel `CalculateFull()` 在约 306 秒内未完成，故 `completed=0`、`comparison=null`。旧的单工作表复制结果没有完整名称/工作表上下文，不能继续作为上游现金流或 IRR 根因证据。当前只允许保留“ROI 自主数值尚未 bit-exact、完整上下文 Excel 探针超时”的结论，不允许据此修改通用 IRR 实现。

生产运行和已提交外部预测序列回放不依赖 Oracle。只有重新采集公共 Trial Values 或 Oracle 图形黄金时需要许可的隔离 Oracle 环境；当前证据不得用于宣称自主公式、RNG 或跨渲染器严格像素一致。
