# 当前项目功能与业务完成度审查

> 后续修复已开展。本文保留原始审查结论与复现证据，当前修复状态及剩余验收事项见 [修复记录](./AUDIT_REMEDIATION_2026-10-19.md)，宿主接入与权限升级见 [接入说明](./PLUGIN_INTEGRATION_CN.md)。

审查日期：2026-10-19（Asia/Singapore）  
审查对象：当前工作区，Git 基线 `7390cde`，包含审查开始前已有的未提交改动。  
项目版本：0.2.0；开放模型格式：1.4.0。  
范围：正式功能矩阵全部 **38 个编号**、7 个内置业务模型、前端主要流程、计算/导入导出、任务平台、认证授权、部署和验收证据。

## 结论

**当前项目属于“主要计算功能已实现、业务与生产交付尚未闭环”的开发版本，不能通过正式发布验收。**

自主计算模块覆盖较广，已有真实公式引擎、仿真、分析、报告和服务端排队执行；本次现有自动化测试全部通过，真实浏览器也完成了一次 5000 次服务端仿真。但额外审查复现了现有测试未覆盖的错误：内置模型离线计算不遵守编辑后的公式、相关性变更导致服务端版本冲突、用户间资源权限未隔离。当前工作区标准构建失败，生产前后端路由和登录链路也未闭合。

| 评估层次 | 当前完成度判断 | 判断依据 |
|---|---|---|
| 自主计算与分析功能 | 主体已实现，存在关键正确性缺陷 | 1943 项既有测试通过；公式双路径和相关性版本缺陷另行复现 |
| 工作簿与建模 | 部分完成 | 导入、对象定义、公式编辑、文件导出可用；工作表管理、刷新恢复和规模支持不足 |
| GJB 业务流程 | 分析模板可用，跨阶段业务未闭环 | 7 个模型均有可计算核心；22 张声明的工作表中 12 张没有初始单元格，四阶段目标/评审/总结未联动 |
| 服务端平台 | 应用合同实现较完整，生产接入未完成 | 任务/结果/取消/重试/SSE 可用；资源授权、身份接入、配额、数据库实机验收不足 |
| Oracle Crystal Ball 对标 | 部分独立证据成立，整体未通过 | 固定公开参数回放等局部对齐有效；自主 RNG、自动估参、图形像素和多项黄金结果仍有阻塞 |
| 正式发布 | **不通过** | 构建失败，关键功能缺陷与安全/部署门禁未关闭 |

这里采用分层验收判断。项目没有统一、带权重且已签署的完成度分母，单一百分比会掩盖阻断项。

## 本次验证结果与边界

| 验证 | 本次结果 | 说明 |
|---|---|---|
| 当前主测试目录 | **325 个文件，1943 项通过，0 失败，0 跳过** | 排除递归备份目录和嵌套项目副本；JSON 中 704 是 suite 计数，不是文件数 |
| 标准 `pnpm build` | **失败** | `src/vite.config.ts:9` 与 `src/src/vite.config.ts:9` 的 TS2769 |
| 标准 `pnpm lint` | **未通过** | 扫描临时目录遇到 EPERM；限定源目录后仍因多个 eslint 配置引发 494 个解析错误 |
| 隔离副本后的应用 TypeScript | 通过 | 使用独立审查配置；没有修复或替换正式配置 |
| 服务端 TypeScript | 通过 | `tsconfig.server.json` |
| 独立审查配置 lint | 通过 | 显式根目录和排除副本后，检查 src/server/tests/scripts |
| Vite 前端独立打包 | 通过，有大包警告 | 主 JS 约 2.45 MB，Univer JS 约 5.49 MB（压缩前）；不等于标准生产构建通过 |
| 部署清单检查 | 通过，9 个文件 | 只证明清单检查通过；静态服务路由实测仍失败 |
| 浏览器正常服务端仿真 | 通过 | 默认需求变更模型，5000/5000，错误 0，结果谱系校验成功 |
| 浏览器相关性修改后重跑 | **失败，已复现** | 0.6 相关系数保存后出现版本内容冲突 |
| 浏览器修改公式后离线运行 | **错误结果，已复现** | C10 改为 `=12345`，4 次试验均值仍约 69.93，错误数显示 0 |
| 浏览器刷新恢复 | 未实现自动恢复 | 编辑、运行偏好和当前结果恢复为初始化状态；工作区关闭弹窗后刷新未出现未保存编辑保护 |
| 隔离 API 复现 | 确认授权、版本和资源限制缺口 | 使用临时内存服务和自建测试身份，不读取其他用户实际数据 |

既有 UI 测试通过测试替身代替真实 Univer Canvas；名为浏览器验收的部分测试读取既有 JSON 工件。真实 PostgreSQL/openGauss 并发、崩溃恢复、国产 OS/ARM64、生产身份系统、30 次性能分位统计、依赖漏洞扫描及新的 Oracle 实机运行未在本次执行。不能把 SQL 脚本模拟或历史截图当作这些环境已验收。

测试会刷新部分既有对标工件的生成时间；生成时间更新不表示本次重新运行了 Oracle。本次没有修改产品源码。新增内容为审查报告、隔离复现脚本、日志与截图。

## 优先修复的具体问题

### F01 · P1 · 内置模型离线仿真忽略工作表公式

- 位置：[runtimeModels.ts:182](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/src/model/runtimeModels.ts:182>)、[App.tsx:4020](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/src/App.tsx:4020>)；服务端对应 [openModelTaskExecutor.ts:643](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/src/platform/application/openModelTaskExecutor.ts:643>)。
- 触发：打开内置“需求变更影响评估”，把 C10 公式改为 `=12345`，选择离线模式运行。
- 实际：离线分支依然使用按模型 ID 选择的硬编码 evaluator。隔离复现的四个值为 49.784、117.013、28.187、60.612；服务端公式内核四个值全部为 12345。两个结果的 modelHash 相同、错误数均为 0。浏览器也复现了错误结果，浏览器测试保留了先前设置的 0.6 相关性，因此其具体序列与隔离独立抽样不同。
- 影响：七个内置模型的可编辑公式与离线计算真值脱节；用户收到带完整谱系的错误成功结果。新增预测对象同样需要审计硬编码返回值是否覆盖。
- 修复验收：所有模式共用工作簿公式 evaluator；逐个内置模型修改预测公式、非对象输入和跨表依赖后，以相同输入核对服务端/离线/保存重开结果。

### F02 · P1 · 修改相关性后无法再次提交服务端计算

- 位置：[App.tsx:4039](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/src/App.tsx:4039>)、[App.tsx:4203](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/src/App.tsx:4203>)、[lineage.ts:38](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/src/engine/lineage.ts:38>)、[taskApi.ts:311](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/src/platform/client/taskApi.ts:311>)。
- 根因：不可变模型版本使用 currentModelHash；该哈希未纳入相关性，而提交的文档纳入了 correlations。相同版本键对应变化后的文档。
- 实际：首次 5000 次仿真成功，设置相关系数 0.6 后，重跑报 `VERSION_CONTENT_MISMATCH`，任务未创建。隔离 HTTP 也复现。
- 修复验收：对实际持久化的规范模型内容建立完整版本身份，覆盖相关性与其他可变化的文档字段；反复增删、修改相关系数和启停相关联合抽样均应可运行，并保留准确配置谱系。

### F03 · P1 · 角色权限缺少项目/用户/组织资源范围

- 位置：[rbac.ts:23](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/src/platform/rbac.ts:23>)、[taskService.ts:50](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/src/platform/application/taskService.ts:50>)、[taskService.ts:72](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/src/platform/application/taskService.ts:72>)、[versionService.ts:95](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/src/platform/application/versionService.ts:95>)。
- 实际：测试用户 A（模型设计者）创建项目/模型/任务；未建立任何成员关系的用户 B（分析人员）读取 A 的模型、列出任务、取消 A 的任务，全部得到 HTTP 200。
- 影响：当前是全局角色能力控制，无法满足 PRD 的组织空间和项目隔离。JWT 验签完成也不会补足应用层资源授权。
- 修复验收：增加组织、项目成员和资源访问范围；列表、详情、结果、SSE、取消、重试及版本接口统一校验；跨组织默认拒绝，确有共享授权时才能放行。

### F04 · P1 · 当前工作区无法通过标准交付检查

- 位置：[tsconfig.app.json:20](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/tsconfig.app.json:20>)、[src/vite.config.ts:9](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/src/vite.config.ts:9>)、[src/src/vite.config.ts:9](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/src/src/vite.config.ts:9>)、[eslint.config.js:7](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/eslint.config.js:7>)。
- 实际：未跟踪的项目副本位于 src 内，根应用编译把副本配置纳入源集；eslint 又遇到临时目录权限与多个配置根的歧义。artifacts 内还有递归嵌套的旧验证副本。
- 影响：当前交付基线不能复现文档中的“build/lint 全通过”；不能把隔离检查通过写成标准命令通过。
- 修复验收：确认需要保留的副本后移出编译/检查/镜像上下文，建立明确输出目录与忽略规则；直接执行标准 build、lint、test 均成功。清理前保留用户已有未提交改动。

### F05 · P1 · 生产部署缺少完整 API 路由与认证接入

- 位置：[static-server.mjs:22](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/deploy/static-server.mjs:22>)、[compose.yaml:39](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/deploy/compose.yaml:39>)、[App.tsx:2531](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/src/App.tsx:2531>)、[authentication.ts:91](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/server/authentication.ts:91>)。
- 路由复现：生产静态服务的 `GET /ready` 和 `GET /api/v1/tasks` 返回 200 HTML；`POST /api/v1/tasks` 返回 405。开发 Vite proxy 存在，但不会进入生产静态服务；现有编排没有交付相应反向代理/Ingress。
- 认证复现：App 只提供构建时的开发身份头；生产 API 要求 Bearer JWT，用相同前端身份头得到 `AUTHENTICATION_REQUIRED`。尚无产品内的登录、令牌续期、退出或已交付 BFF 链路。
- 修复验收：交付同源 API/SSE/ready 路由及真实认证集成；用 JWT 生产配置从页面完成运行、SSE、结果、报告、令牌过期和重连验收。外部网关可以承担该职责，但必须提供配置和运行证据。

### F06 · P1 · 文件解压限制在完整解压后才检查

- 位置：[standardXlsx.ts:48](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/src/io/standardXlsx.ts:48>)、[oracleCbReader.ts:496](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/src/import/oracleCbReader.ts:496>)。
- 代码证据：两条导入路径均先 `unzipSync(archive)`，然后检查条目数和 200 MB 解压总量。50 MB 压缩文件限制无法保证解压时的内存上限。
- 影响：检查触发前已完成分配和同步解压，高压缩比输入可能先耗尽内存或阻塞页面；当前 SEC-002 的解压资源防护声明不完整。
- 本项为静态控制流审查，没有在用户机器上执行大体积解压攻击。
- 修复验收：采用有累计预算、单条目上限和中止能力的解压过程；处理前验证目录元数据，解压时持续计数，并在隔离线程/进程中验证恶意与损坏输入。

### F07 · P1 · 编辑内容缺少可靠的未保存保护与恢复入口

- 位置：[App.tsx:2496](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/src/App.tsx:2496>)、[App.tsx:3856](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/src/App.tsx:3856>)。
- 实际：模型/会话保存在 React 内存；beforeunload 是否阻止离开取决于当前弹窗，而非是否有未保存编辑。在正常工作区修改公式、关闭弹窗后刷新，回到初始模型、5000 次及默认服务端模式。
- 影响：文件导出可以保存，但用户未导出的编辑会丢失；服务端存在的版本/任务也没有产品级项目库、历史任务和恢复入口。
- 修复验收：实现真正的 dirty 状态及离开保护，交付自动草稿或明确保存流程；重新打开页面可选择并恢复已有服务端项目/任务。

### F08 · P2 · GJB 跨阶段数据与业务动作未闭环

- 位置：[fixtures.ts:197](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/src/fixtures.ts:197>)、[fixtures.ts:229](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/src/fixtures.ts:229>)。
- 实际：前六个模型每个只有一张有数据的主表，另两张辅助表为空，共 12 张空表。第七个模型有四张表，但只有策划表 3 个预测公式。
- 复现：把策划缺陷数从 18 改为 36、目标均值改为 0.12；策划预测变为约 0.12，策划目标、阶段评审预测/目标和研制总结仍为 0.06，公式诊断为 0。
- 影响：当前完成的是可计算分析模板；没有形成目标设置→策划→评审→总结的数据传递与可追溯业务记录。审批、签署和组织空间在 PRD 中出现，当前没有完整实现。
- 修复验收：明确哪些字段是实时引用、阶段冻结值或人工输入，并为冻结动作记录版本/时间/责任人；目标偏差、结论和总结绑定真实来源。不能直接把全部历史阶段改成无版本的实时引用。

### F09 · P2 · 分析人员不能独立发起未发布模型的首次运行

- 位置：[App.tsx:4062](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/src/App.tsx:4062>)、[App.tsx:4207](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/src/App.tsx:4207>)、[rbac.ts:32](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/src/platform/rbac.ts:32>)。
- 实际：每次运行先 ensureProjectVersion/ensureModelVersion。分析人员没有 project:write/model:write；项目版本不存在时得到 403。
- 影响：PRD 允许分析人员运行模型，但新安装环境或新模型版本下，直接打开模板不能完成首次运行。已有版本时可以复用，不能笼统说分析角色完全不能运行。
- 修复验收：模型设计者发布可运行版本、分析人员选择已有授权版本；或提供受限且经过授权的首次建模/运行流程，避免直接扩大角色写权限掩盖流程缺口。

### F10 · P2 · 工作簿规模和管理能力不足

- 位置：[univerWorkbookAdapter.ts:4](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/src/components/univerWorkbookAdapter.ts:4>)、[fixtures.ts:274](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/src/fixtures.ts:274>)、[WorkbookSheetTabs.tsx:23](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/src/components/WorkbookSheetTabs.tsx:23>)。
- 实际：可见编辑范围固定 A1:Z100；超范围值不会进入当前网格。新建工作表始终 disabled；没有完整工作表增删改名流程。工作区撤销、重做也为禁用入口。
- 影响：导入器支持的规模高于可见编辑规模。已有跨表/大范围计算测试，不能据此宣称大工作簿编辑闭环完成。
- 修复验收：扩展虚拟网格与选区/粘贴/公式栏范围，或者明确限制并在导入时提示；实现工作表管理及编辑恢复，验证 PRD 中的 10,000 单元格交互指标。

### F11 · P2 · 普通仿真缺少业务配额与总资源上限

- 位置：[task.ts:121](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/src/platform/task.ts:121>)、[simulation.ts:35](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/src/engine/simulation.ts:35>)、[taskRuntime.ts:54](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/server/taskRuntime.ts:54>)。
- 实际：在隔离内存 API 中提交 1,000,000,000 次普通仿真被接受（HTTP 201）；本次没有执行该任务。当前只校验安全正整数，未发现按用户/项目的普通任务预算和并发配额。
- 影响：结果保留完整试验序列，默认 Worker 运行于 API 进程，过大任务会带来资源和排队可用性风险。二维等模块的专项上限不覆盖普通仿真。
- 修复验收：为试验数×假设/预测数、排队数、结果字节数、运行时间、并发和读接口重审成本设预算；配置拒绝诊断，并在目标硬件验证取消时延和 API 响应。

## 全部 38 项功能核对

下表“自主主路径可用”表示实现及本次既有回归有依据，不等于业务全流程、生产环境或 Oracle 对标已通过。

| 编号 | 功能 | 当前判断 | 主要剩余工作/本轮证据 |
|---|---|---|---|
| MOD-001 | 项目与工作表 | 部分完成 | 多模型、多表导航存在；F07/F10，项目库和编辑恢复不足 |
| MOD-002 | 假设/预测/决策对象 | 自主主路径可用，有关联缺陷 | 建立/修改/删除/持久化已有测试；F01 内置 evaluator 必须随对象/公式变化 |
| MOD-003 | 开放模型 .cbw.json | 自主文件闭环可用 | 1.4.0、迁移、结果快照、同源重审；服务端版本身份有 F02 |
| MOD-004 | 标准 Excel | 部分完成 | OOXML、跨表公式、名称、样式/部件保留；F06/F10；不等于 Excel 全功能兼容 |
| MOD-005 | Oracle 私有容器 | 按只读受限范围实现 | 识别/迁移诊断；不能作为私有格式完整可执行兼容 |
| CAL-001 | 随机数 | 自主可复现已实现 | PCG 固定种子测试通过；自主 RNG 不等于 Oracle 同序列 |
| CAL-002 | 概率分布 | 自主主路径可用 | 内核 9 类常规分布及分段均匀混合；参数/边界/理论测试；Oracle 全覆盖待验收 |
| CAL-003 | 抽样 | MC/LHS 已实现 | 类型仅 monte-carlo/latin-hypercube；PRD 提到的独立分层/低差异入口未实现 |
| CAL-004 | 相关联合抽样 | 内核可用，用户闭环有缺陷 | 校验、正定修复、Copula 回归通过；F02 阻断修改后服务端重跑 |
| CAL-005 | 仿真生命周期 | 主路径可用，模式能力不同 | 服务端运行/取消/重试；离线分批/停止/继续/单步。生产暂停/续跑与崩溃恢复仍需实测 |
| CAL-006 | 流式统计 | 部分完成 | 在线矩和合并已实现，但仍保留完整序列；百万级内存与 Oracle 统计精度未闭合 |
| CAL-007 | 公式内核 | 通用内核较完整，集成有缺陷 | 白名单、跨表、数组、动态区域、IRR、循环诊断；F01 使内置离线路径绕开公式真值 |
| ANA-001 | 分布拟合 | 自主服务端/离线主路径可用 | 7 类候选与 K-S、区域绑定、任务结果；Oracle 拟合/GOF/排序黄金未齐 |
| ANA-002 | 敏感性 | 自主主路径可用 | Rank correlation/CTV、全局试验索引、服务端与导出；Oracle 同源黄金待验证 |
| ANA-003 | 情景分析 | 部分完成 | 已有来源任务、条件筛选、保存恢复；零匹配仍返回错误，Oracle Toxic Waste 黄金阻塞 |
| ANA-003A | 决策表 | 自主主路径可用 | 逐组合公式、范围精度、任务/取消/重试、快照回归通过 |
| ANA-004 | 优化 | 自主确定性搜索可用 | grid/adaptive、约束、双目标 Pareto、预算、快照/导出；不是已验收的随机 OptQuest 替代 |
| ANA-005 | 时间序列/Predictor | 主体实现，完整对标未完成 | 单序列/回归、ARIMA/SARIMA、候选比较、趋势/报告/快照；自动估参及像素仍有差异 |
| ANA-006 | 报告与提取 | 自主主路径可用 | HTML/CSV/XLSX/PDF、当前结果与索引谱系；生产权限/归档/审签链路待补 |
| ANA-007 | 二维仿真 | 自主任务闭环可用 | 外层冻结、内层采样、增量/取消、持久化、报告；Oracle 双层黄金和真 DB 待验收 |
| ANA-008 | Bootstrap | 自主任务闭环可用 | 固定种子、重采样、统计量/区间、严格来源任务；Oracle 黄金待补 |
| ANA-009 | 数据分析 | 自主任务闭环可用 | 原行配对、缺失区分、描述统计、异常值、相关性、无随机性谱系；Oracle 黄金待补 |
| ANA-010 | 龙卷风分析 | 自主任务闭环可用 | 分位子集、进度/取消、持久化/报告；Oracle 分位/图形黄金待补 |
| GFX-001 | 直方图/频率/密度 | 自主主路径可用，Oracle 未通过 | 浏览器真实结果已核查；已有五例 Chart source 不能证明像素/自主数值一致 |
| GFX-002 | 累积/反向累积 | 自主语义回归通过 | 分母、端点、显示范围合同；自主 RNG/跨渲染器仍有阻塞 |
| GFX-003 | 统计量/百分位表 | 自主语义回归通过 | 字段/方向/精度/错误状态；Oracle 微小浮点差异与完整绑定仍待验收 |
| GFX-004 | 趋势区间带 | 有条件可用 | Predictor 历史/拟合/预测与普通仿真显式期间区分；缺期间时正确阻断，完整 Oracle 图形未齐 |
| GFX-005 | 运行结果谱系 | 实现较完整，身份合同有漏洞 | runId/hash/config/indexes 跨消费者回归；F01 同哈希不同 evaluator、F02 文档版本漏相关性 |
| PLT-001 | 任务领域 | 应用合同可用 | 状态机/审计/取消/重试；F03 资源范围与 F11 配额未完成 |
| PLT-002 | 队列/Worker | 本地合同可用 | 租约/心跳/恢复逻辑与 SQL 测试；真实多 Worker/崩溃/租约尚未验收 |
| PLT-003 | HTTP/SSE/模式 | 开发环境主路径可用 | 默认 server、显式 offline、拒绝静默回退；F05 生产路由/认证未接通 |
| PLT-004 | 认证与 RBAC | 部分完成 | 本地 JWKS RS256 验签真实存在；F03/F05/F09，不能只看角色测试通过 |
| PLT-005 | 持久化 | 适配器实现，生产未验收 | 内存与 PostgreSQL/openGauss 端口、迁移/结果 SQL；现有 DB 测试使用模拟 |
| PLT-006 | 可观测性 | 部分完成 | 日志/指标/health/ready 已实现；追踪、告警、容量看板和演练不足 |
| OPS-001 | 国产化部署 | 模板阶段 | x86/ARM、麒麟/UOS/openEuler 声明和模板不替代实机运行证据 |
| OPS-002 | 部署编排 | 未闭合 | 清单检查通过；F04/F05 阻断标准构建及实际前端到 API 链路 |
| OPS-003 | 供应链 | 部分完成 | 锁文件、SBOM/许可证基础证据；本次未完成当前 CVE 扫描、镜像签名与离线升级演练 |
| REL-001 | 正式发布 | **不通过** | 核心缺陷、Oracle 门禁、生产安全/部署/目标环境证据均未齐 |

## 七个业务模型的实际覆盖

| 模型 | 有数据工作表/声明工作表 | 预测公式数 | 业务完成度 |
|---|---:|---:|---|
| 需求变更影响评估 | 1/3 | 2 | 返工/进度分析可算；需求基线和变更审计为空 |
| 软件研制进度风险 | 1/3 | 2 | 延期影响可算；里程碑计划和风险处置为空 |
| 缺陷清零与测试质量 | 1/3 | 2 | 遗留缺陷/完成度可算；缺陷统计和测试验证为空 |
| 工作量与成本估算 | 1/3 | 2 | 工作量/成本可算；工作包分解和成本基线为空 |
| 配置基线完整性 | 1/3 | 2 | 完整性指标可算；配置项清单和变更审计为空 |
| 技术评审与验证确认 | 1/3 | 2 | 未关闭问题/成熟度可算；评审记录和确认测试为空 |
| 质量目标与缺陷密度量化 | 4/4 | 3 | 策划预测可算；目标、评审、总结主要为独立初始值 |

七个模型都能执行基础仿真，这一点已有自动化验证。业务数据来源、输入分布的项目校准、评审结论、责任人/日期、阶段冻结与归档应有独立验收。当前目录和 GJB 名称本身不足以证明这些业务步骤已经交付。

| 用户业务路径 | 当前状态 |
|---|---|
| 选模板/导入→定义对象→普通服务端运行→查看结果 | 本地正常配置可用，本次 5000 次实测通过 |
| 修改相关性→重新运行 | F02 阻断 |
| 修改内置预测公式→离线运行 | F01 产生错误成功结果 |
| 分析→报告/提取→导出开放模型→重新导入 | 已有广泛合同回归；依赖有效来源和结果 |
| 工作区刷新→找回未保存编辑/继续历史任务 | F07，尚未闭环 |
| 分析人员→选择已发布模型→首次运行 | 已存在版本可运行；版本发布/选择流程不足，F09 |
| 质量目标→策划→阶段评审→总结→审核签署 | F08，尚未闭环 |
| 生产登录→生产页面提交任务→SSE→结果 | F05，尚未闭环 |

## Oracle 对标与验收证据判断

1. 应分别记录公开输入、产品自主运行、固定公开参数回放、参考输出重放、图形结构、浏览器像素六类证据。固定参数 exact 不代表自动估计 exact；同序列重放不代表自主 RNG 一致。
2. 现有 Examples 总表包含 9 条记录：1 条“有差异”、4 条“待复验”、4 条“未开始”，没有整体“已通过”。总表生成时间为 2026-08-25，晚于该日期的局部进展不能被此表自动代表。
3. 五例 Oracle Chart source 为 available、blockedCount=0，仅说明来源可取得；总门禁仍为“待复验”。产品对 Oracle 的数值/像素一致不能据此放行。
4. Shampoo 固定 Holt 参数、Bakery 固定公开 ARIMA/SARIMA 参数已有局部对齐证据；自动优化器终点、完整参数估计与像素仍有差异。旧 Predictor gate 仍写 UI/report 缺失，而后续文档已记载局部取得，这属于证据索引未统一。
5. 现有一些 gate 测试明确断言 blocked 或非 parity。这些测试通过表示成功防止错误宣称对标完成，不能计为功能对标通过。
6. 本次审查发现的自主计算缺陷应先关闭。对标证据仍应按照项目原有核心算法/图形优先规则推进，生产接入和安全修复作为必要交付依赖处理。

## 后续验收顺序

1. **计算正确性与可重复运行**：关闭 F01/F02；建立七模型编辑后跨模式一致测试；补入真实浏览器相关性变更闭环。
2. **交付基线与安全边界**：关闭 F03/F04/F05/F06/F07，明确 F11 资源预算；以生产 JWT 与数据库配置验证真实页面主流程。
3. **业务闭环**：落实 F08/F09/F10；把模板、项目数据、阶段快照和审签记录连接起来，提供项目/版本/任务恢复入口。
4. **独立对标与运行环境验收**：统一当前 Oracle 证据索引，逐项关闭数值/图形差异；执行真实数据库故障注入、容量/取消时延、国产环境安装升级与恢复演练。

每批的退出条件应是可复现行为与结果，不能只更新功能矩阵状态或增加“门禁应保持 blocked”的测试。

## 审查材料

- [现有全量测试 JSON](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/artifacts/review-20261019/vitest-full.json>)
- [隔离复现脚本](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/artifacts/review-20261019/reproduce-findings.ts>)
- [缺陷复现结果](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/artifacts/review-20261019/reproduced-findings.json>)
- [生产静态路由复现](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/artifacts/review-20261019/production-web-routing.json>)
- [Vite 打包日志](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/artifacts/review-20261019/vite-build.log>)
- [标准构建日志](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/.tmp-review-build.log>)
- [标准 lint 日志](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/.tmp-review-lint.log>)
- [源码限定但未隔离配置时的 lint 日志](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/artifacts/review-20261019/lint-source.log>)
- [隔离配置的 lint 日志](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/artifacts/review-20261019/lint-isolated.log>)
- [部署清单检查日志](<C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/artifacts/review-20261019/deployment.log>)

正常服务端运行的真实浏览器证据：

![5000 次服务端仿真及当前结果谱系](C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/artifacts/review-20261019/browser-server-result.png)

修改相关性后出现的版本冲突：

![相关性修改后的服务端版本冲突](C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/artifacts/review-20261019/browser-correlation-failure.png)

工作表公式为 =12345，离线图表仍显示均值约 69.93：

![离线计算忽略已修改公式](C:/Users/feng2/Documents/ChatGPT/Crystal Ball WebIntegration/artifacts/review-20261019/browser-offline-formula-mismatch.png)

