# 验收数据集与证据管理

## 数据分级

| 等级 | 来源 | 仓库策略 | 用途 |
|---|---|---|---|
| A | 自主生成、无业务数据 | 可提交生成器和小型黄金结果 | 算法、公式、格式和错误路径回归 |
| B | 开放许可公开数据 | 仅在许可证和来源登记后提交 | 预测、优化和性能对照 |
| C | 用户自有或本机已授权参考工作簿 | 不提交文件，只登记本机路径、哈希和测试报告 | Oracle 兼容识别与迁移核对 |
| D | 客户敏感数据 | 仅在隔离验收环境使用，报告脱敏 | 试点迁移与容量验证 |

任何 C/D 级文件不得进入 Git、构建产物、测试日志或缺陷附件。测试报告只记录 SHA-256、文件大小、检测版本、对象计数和脱敏诊断摘要。

## A 级必备集合

| 数据集编号 | 内容 | 生成/证据 | 验收用途 |
|---|---|---|---|
| RNG-DET-001 | PCG 固定种子序列 | `tests/engine.test.ts` | 跨平台可复现性 |
| DIST-MOM-001 | 六类分布参数边界与 20,000 次抽样 | `tests/engine.test.ts`、`tests/platform.test.ts` | 参数校验、理论矩和直方图 |
| STAT-CB-001 | Oracle Statistical Guide 示例 `[1,3,6,7,9]` 及众数边界样本 | `tests/engine.test.ts`；独立公式黄金：样本方差 `10.2` | 样本标准差、变异系数、极差、偏度、Pearson 峰度、均值标准误和未定义值 |
| GFX-RANGE-001 | 100 个中心值加上下各 1 个极端值 | `tests/statistics-chart-regression.test.ts`、`tests/extraction-generator.test.ts` | 预测图 2.8σ 默认显示范围、50 箱、极端值保留在概率分母、累积尾部、显示/总试验数及当前/完整范围分箱提取 |
| CORR-001 | 正定、非正定、修复及高维相关矩阵 | `tests/correlation-sampling.test.ts` | 相关联合抽样 |
| FIT-001 | 正态、均匀及异常输入数列 | `tests/fitting.test.ts` | 参数估计、K-S 排序和错误路径 |
| FORM-P0-001 | 当前公式白名单、跨表、名称、循环和错误值 | `tests/formula-engine.test.ts` | 公式兼容矩阵 P0 |
| CBW-VERS-001 | `.cbw.json` 1.0.0–1.3.0 合成文档 | `tests/open-model.test.ts` | 迁移、校验和无损往返 |
| XLSX-STD-001 | 自主生成的多表 OOXML 工作簿 | `tests/standard-xlsx.test.ts` | 公式、样式、定义名称和部件保留 |
| TASK-FAIL-001 | 取消、重试、租约丢失、执行器失败和重复请求 | 平台/Worker/SSE 测试 | 任务一致性与故障恢复 |
| GJB5000B-MODEL-001 | 需求、项目风险、技术评审、验证确认、配置管理和质量保证内置模型 | `src/fixtures.ts`、`src/model/runtimeModels.ts` 及相应回归测试 | 产品内置业务场景、真实仿真、模型谱系和中文界面验收 |

黄金结果必须由独立解析或数学推导生成，不能直接复制被测函数输出。随机统计门禁同时使用固定序列精确断言和带明确容差的理论断言。

`GJB5000B-MODEL-001` 是产品自主 A 级业务验收集合。模型输入、分布、公式和预期业务关系必须在仓库中可审计，不包含客户敏感信息，也不得把 Oracle Examples 的商业数据复制为产品示例。C 级 Oracle 文件继续只在本机用于 Crystal Ball 功能对标，二者的用途和发布边界必须保持隔离。

## C 级 Oracle 参考集合

本机已检测到 `C:\Program Files\Oracle\Crystal Ball\Examples`。该目录只作为本机已授权互操作验证输入，不纳入项目分发。首轮代表集合：

| 数据集编号 | 本机文件 | 覆盖点 |
|---|---|---|
| ORA-DCF-001 | `DCF Analysis.xlsx` | 假设、预测、财务公式、相关迁移 |
| ORA-COST-001 | `Cost Estimation.xlsm` | 宏容器只读、成本模型和 VBA 拒绝执行 |
| ORA-CPM-001 | `Critical Path.xlsx` | 项目网络与多对象引用 |
| ORA-OPT-001 | `Futura with OptQuest.xlsx` | 优化对象识别，不执行商业优化定义 |
| ORA-SCM-001 | `Gasoline Supply Chain.xlsx` | 大型多表、供应链对象和性能 |
| ORA-REL-001 | `Reliability.xlsx` | 可靠性分布与预测对象 |
| ORA-2D-001 | `Toxic Waste Site.xlsx` | 可见分布参数、二维仿真外层/内层分组与预测公式；Oracle RNG、逐试验输入和图形黄金待补 |
| ORA-PRED-001 | `CB Predictor Examples/Bakery.xlsx` | 时间序列容器识别 |
| ORA-VBA-001 | `Product Launch.xlsm` | VBA 存在性、外部部件和隔离诊断 |

完整目录 46 个文件已建立 SHA-256 清单并执行逐文件验证，清单哈希为 `6ad09eb4da7ca92f34ada68bff3df5eb3e6587eecb5e499968f8c573cbdb1c16`。当前结果为 38 个匹配工作簿、4 个无公式工作簿、2 个非工作簿、2 个明确边界工作簿；标准公式数值差异、类型差异、缓存计算错误和循环诊断均为 0。执行路径诊断为 122 个 Oracle 私有根因、1059 个下游公式错误和 425 个陈旧文本缓存：122/1059 表示私有失败在依赖图中的传播，不是新普通公式数值差异；425 个文本差异已定位为 `Workforce with Queuing.xlsx` 源文件 `Open` 缓存与当前公式输入应得 `Closed` 不一致的同一传播链。证据位于 `artifacts/oracle-examples-validation.json`，已知清单由 `pnpm validate:oracle-examples` 严格门禁。`.MPJ`/`.txt` 只返回类型诊断，不进入 OOXML 解析器。该证据尚缺独立电子表格工具交叉复核，不能替代目标环境人工核对，也不表示私有函数已支持或 Oracle 对标完成。

## 端到端验收场景

1. 导入 A 级标准 Excel，建立假设/预测/相关性，固定种子运行并保存 `.cbw.json`。
2. 关闭会话后重新打开文件，核对模型哈希、种子、抽样方式、进度、统计和对象引用。
3. 创建服务端任务，验证 RBAC、入队、Worker、SSE、取消、失败和重试谱系。
4. 在真实仿真结果上执行情景条件筛选和龙卷风影响排序，核对匹配概率、目标统计量和低/高分位均值。
4. 对 C 级工作簿执行只读识别，核对文件未改变、VBA 未执行、私有数据未写回。
5. 在 x86_64 与 ARM64 目标环境运行同一正确性集合并比较黄金结果。

## 证据包

每次候选发布必须保存：测试命令及退出码、JUnit/性能报告、数据集哈希清单、引擎与模型版本、SBOM、NOTICE、漏洞报告、兼容性报告和人工签署记录。缺少来源、许可证、哈希或预期结果的数据不能作为发布证据。
