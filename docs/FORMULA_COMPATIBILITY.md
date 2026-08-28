# 公式兼容矩阵

自主公式内核不调用 Excel、Oracle 或任何商业计算运行时。所有受支持公式均由本项目解析、建立依赖并重算；工作簿缓存值只用于只读对照。

## 已支持语法

| 类别 | 内容 | 状态 | 限制 |
|---|---|---|---|
| 常量与省略参数 | 数值、科学计数、文本、`TRUE/FALSE`、`IF(...,)` | 已验证 | 日期以 Excel 1900 数值序列处理 |
| 引用 | 相对/绝对引用、连续区域、`INDEX(...):INDEX(...)` 动态端点 | 已验证 | 单区域最多 10,000 个单元格 |
| 跨表与名称 | 引号工作表、转义单引号、工作簿/工作表级名称、跨表限定名称 | 已验证 | 不访问外部工作簿或网络来源 |
| 运算 | 算术、比较、百分比、文本拼接 | 已验证 | 非有限结果和除零返回中文诊断 |
| 数组 | 传统数组目标、逐元素算术/比较、`IF` 广播、`TRANSPOSE` | 首轮完成 | 动态溢出、数组常量和隐式交叉待开发 |
| 依赖 | 拓扑排序、跨表依赖、循环引用、Excel 迭代重算 | 首轮完成 | 兼容验证使用工作簿缓存初值；开放模型默认使用中性初值；未收敛保留逐单元格诊断 |

## 已实现函数

| 类别 | 函数 | 当前边界 |
|---|---|---|
| 逻辑与错误 | `IF`、`IFERROR`、`ISERROR`、`ISERR`、`AND`、`OR`、`NOT` | `IF` 按需计算分支并支持同长度数组广播 |
| 聚合与条件 | `SUM`、`AVERAGE`、`MIN`、`MAX`、`MAXA`、`COUNT`、`COUNTA`、`COUNTIF`、`SUBTOTAL`、`SUMPRODUCT` | `COUNTIF` 区分真正空白与公式返回的空文本，并按数值/文本数据域处理关系条件；`MAXA` 区分直接参数与区域参数；`SUBTOTAL` 已实现 9/109 并忽略嵌套小计 |
| 查找与引用 | `INDEX`、`MATCH`、`VLOOKUP`、`COLUMN`、`TRANSPOSE` | 支持本地连续区域、精确/近似匹配和传统数组目标；近似 `VLOOKUP` 对重复键返回最后一个“小于等于”项，精确匹配返回第一个相等项 |
| 数值 | `ABS`、`SQRT`、`LN`、`LOG10`、`LOG`、`EXP`、`POWER`、`ROUND`、`ROUNDUP`、`PI` | `ROUND/ROUNDUP` 小数位为 -308 至 308 |
| 文本 | `TEXT`、`CONCATENATE`、`FIND` | `TEXT` 已覆盖常规小数/百分比；完整 Excel 格式码待扩展 |
| 日期 | `YEAR`、`MONTH` | 使用 Excel 1900 日期系统并保留序列号 60 的兼容语义 |
| 统计分布 | `NORMDIST`、`NORMSDIST`、`NORMSINV` | 使用自主正态密度、CDF 和反函数实现 |
| 财务 | `NPV`、`IRR` | `IRR` 使用专用有限现金流提取、Newton 迭代和多根局部 bracket 回退，并按 `guess` 选择相邻可收敛根；非法输入或未收敛时 fail-closed 并返回明确诊断 |
| 三角 | `RADIANS`、`DEGREES`、`SIN`、`COS`、`TAN`、`ACOS` | 实数域，非法定义域明确诊断 |

### IRR 兼容合同（2026-08-24）

- `IRR(values, guess)` 对现金流引用使用专用提取规则：忽略区域内文本、逻辑值和空白；数值必须全部有限，任何 `NaN`/正负无穷等非有限 number 都会使计算 fail-closed，不会被静默忽略或转成零。
- `guess` 必须是有限数且大于 `-1`。求解先从 `guess` 执行 Newton 迭代；Newton 不可用或未收敛时，在多个局部 bracket 中寻找候选根，并按与 `guess` 的邻近关系选择根，不再使用旧的单区间二分回退描述。
- 本机 Excel 兼容验证对现金流 `[-100, 230, -132]` 使用 `guess=0.05/0.25/5/-0.5`，产品与 Excel 分别得到 `10%/20%/20%/10%`，覆盖多根场景下 guess 选择语义。Return on Investment 可见公式专项共 5 个测试文件、56 项测试通过。
- 2026-08-24 最新全量基线为 173 个测试文件、1029 项测试通过，构建、TypeScript 类型检查和 ESLint 均通过。以上只证明自主可见公式与 IRR 兼容合同，不等于 Oracle parity；ROI 的 25 个假设输入、`CBCR_*` 相关性语义、Oracle RNG/抽样顺序以及 Chart Bins/SVG 黄金仍为 `blocked`。

## 明确边界

- Oracle `_XLL.CB.*`、VBA、UDF、COM 加载项永久禁止执行；只保留原公式和边界诊断。
- 外部工作簿、DDE、Web/联网函数、立方体函数不执行。
- 当前不支持 `OFFSET`、`INDIRECT`、`XLOOKUP`、`SUMIF(S)`、`AVERAGEIF(S)`、Lambda、数组常量和数据表。
- 启用 Excel 迭代计算的工作簿会被识别并报告设置；兼容验证以缓存值为初始状态，按最大迭代次数和最大变化执行自主重算，未收敛时不把缓存值声明为兼容结果。开放模型默认从中性初值开始。

## 验证基线（2026-08-13）

对 `C:\Program Files\Oracle\Crystal Ball\Examples` 全目录 46 个文件的只读验证结果：38 个匹配工作簿、4 个无公式工作簿、2 个非工作簿、2 个边界工作簿。当前剩余差异均有结构化原因，不以缓存值冒充自主结果。剩余边界为：

- `Product Launch.xlsm`：7 个 Oracle `_XLL.CB.Binomial/Triangular` 私有根公式；下游公式错误按依赖传播单独计数，不作为普通公式数值差异。
- `Value Stream.xlsm`：启用迭代计算（最多 10 次），使用缓存初值执行自主重算并在 1 次后收敛。
- `Workforce with Queuing.xlsx`：启用迭代计算，使用缓存初值并在 1 次后收敛；标准公式数值、类型、缓存错误和循环诊断均为 0。该文件保留 118 个 Oracle 私有根公式诊断（`_XLL.CB.NORMAL`、`_XLL.CB.BINOMIAL`、`_XLL.CB.GETRUNPREFSFN`）及其 926 个下游 `downstream-formula-error`；全目录合计为 122 个私有根因和 1059 个下游公式错误。后者是私有失败的依赖传播诊断，不是新普通公式数值差异。另有 425 个源文件缓存文本差异，集中在 `Teller 1!F123:F207` 的 `IF(E<Summary!H5,"Open","Closed")` 及 Teller 2–5 的直接引用链：当前输入为文本 `Closed`，公式自主重算为 `Closed`，但源文件缓存仍为 `Open`，因此判定为陈旧缓存证据，不以错误匹配缓存的方式消除。

证据文件为 `artifacts/oracle-examples-validation.json`，源目录清单哈希为 `6ad09eb4da7ca92f34ada68bff3df5eb3e6587eecb5e499968f8c573cbdb1c16`。`pnpm validate:oracle-examples` 对该已知清单执行严格回归门禁：数值差异、类型差异、缓存计算错误和循环诊断重新出现时命令失败。报告不复制 Oracle 私有数据块或工作簿。
