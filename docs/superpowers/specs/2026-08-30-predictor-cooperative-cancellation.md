# P0-13 ANA-005 Predictor 协作式取消与工作单元进度冻结规格

状态：`ACCEPTED_WITH_RISKS`（已实现并通过最终门禁；不改变 P0-12 数值合同，非 Oracle parity）  
日期：2026-08-30  
范围：产品自主 Predictor 服务端任务的安全边界取消、确定性进度与重试；非 Oracle parity

## 1. 目标

已关闭 P0-12“同步 Predictor 内核只能在调用前后观察取消”的产品风险：正式服务端任务能够在稳定的候选、回归驱动或最终 OLS 边界让出执行权并观察取消，同时保持现有数值、候选顺序、选择规则、固定参数结果、来源审计和结果格式不变。

最终验证证据：专项 12 files/105 tests、P0-13 testing 4 files/31 tests、全量 318 files/1880 tests；lint、App/Server/build TypeScript、production build、deployment 和 `git diff --check` 全部通过。验收不关闭单候选与最终 OLS 内部同步、GET/Worker 确定性复核同步、真实 PostgreSQL/openGauss E2E 或 Oracle parity 风险。

本规格冻结以下不变量：

- time-series `auto` 始终精确 10 个有序槽位；`unavailable` 也完成并消耗一个槽位，但不参与数值选择。
- 显式 time-series 始终为 1 个工作单元。
- regression 顶层始终为 `predictors.length + 1` 个工作单元：每个驱动变量一个，最终 OLS 一个。驱动内部的 auto 十槽不扩张顶层总数。
- 相同输入、配置和引擎版本的非取消运行，必须与改造前结果逐字段一致；不得改变方法比较、BEST 选择、拟合值、残差、指标、参数、预测值或区间。
- 固定 Holt、ARIMA、SARIMA 参数的结果不得因异步编排发生任何变化。

## 2. 现状与改造边界

P0-13 已在 `src/engine/timeSeries.ts` 的 auto 候选、回归驱动与最终 OLS 完整边界接入协作式编排，并由 `src/platform/application/openModelTaskExecutor.ts` 适配任务取消与真实工作单元进度；`taskWorkerService.ts` 继续提供取消状态、进度记录、结果删除和终态保护。单个候选与最终 OLS 内部仍是不可任意打断的同步数学过程，GET/Worker 确定性复核也仍同步。

改造应把编排拆到安全边界，而不是改变候选内部数学过程：

1. auto：每个稳定候选槽完成或判定 `unavailable` 后，提交该完整槽的 staged 状态，再异步让出并检查取消。
2. 显式 time-series：完整方法计算前检查一次；方法完成后再检查一次。不得在方法内部任意浮点循环处终止。
3. regression：每个驱动变量的完整未来序列完成后让出并检查；所有驱动完成后，在最终 OLS 前检查，OLS 完成后再检查。
4. 取消只丢弃 staged 结果，不改变已完成单元的计数，不生成可展示的 PredictorResult。

## 3. API 草案

保留现有同步 API，供显式 offline、确定性 GET 重审和兼容调用使用；新增异步协作入口：

```ts
export type PredictorCooperativeControl = {
  signal?: AbortSignal;
  shouldCancel?: () => boolean | Promise<boolean>;
  onProgress?: (progress: PredictorWorkProgress) => void | Promise<void>;
  yieldControl?: () => void | Promise<void>;
};

export type PredictorWorkProgress = {
  completedWorkUnits: number;
  totalWorkUnits: number;
  completedUnit: {
    kind: 'time-series-candidate' | 'explicit-time-series' | 'regression-predictor' | 'regression-ols';
    index: number;
    status: 'available' | 'unavailable' | 'completed';
  };
};

export class PredictorCancellationObserved extends Error {
  readonly code = 'TASK_CANCELLED';
}

export function forecastTimeSeriesCooperatively(
  definition: TimeSeriesDefinition,
  control?: PredictorCooperativeControl,
): Promise<TimeSeriesResult>;

export function forecastMultipleLinearRegressionCooperatively(
  definition: MultipleLinearRegressionDefinition,
  control?: PredictorCooperativeControl,
): Promise<MultipleLinearRegressionResult>;
```

默认 `yieldControl` 必须使用可让同进程 HTTP/任务状态观察生效的宏任务让出机制；不得只用已解析 Promise 形成微任务饥饿。`signal.aborted` 与 `shouldCancel()` 任一为真即取消。回调抛错按任务失败处理，不能被吞掉或转换为成功。

同步与异步入口必须复用同一候选目录、拟合函数、选择函数和最终结果组装器。禁止复制一套“异步算法”形成数值分叉。

## 4. 工作单元与进度

### 4.1 time-series auto

十槽顺序沿用 P0-12 当前候选目录并由单一常量定义。每个槽只有在以下任一条件成立后才可将 `completedWorkUnits` 加一：

- 候选完整拟合并产生有限、可参与选择的结果；或
- 根据冻结条件判定为 `unavailable`，并生成完整诊断；或
- 候选完整执行后以既有异常口径转成 `unavailable`。

取消发生在槽执行期间时，本槽不得计为完成；若取消在槽完成并已原子提交进度后才被观察，已完成计数保留，但不得开始下一槽。最终选择只在十槽全部完成后执行。

### 4.2 显式 time-series

总数为 1。只有完整方法和最终结果组装均成功后才能报告 1；取消或失败保持 0，且无部分结果。

### 4.3 regression

顶层总数为 `predictors.length + 1`。每个 predictor 的未来值来自 provided/fixed 来源或其冻结预测配置；只有该驱动完整输出后才完成一个顶层单元。驱动内部 auto 仍按十槽协作取消，但只可作为内部诊断/心跳，不得增加任务顶层 `completedTrials`。最终 OLS、系数、区间和结果有限性检查全部完成后，才提交最后一个单元。

任务层继续把 `requestedTrials` 解释为 Predictor 工作单元。进度必须为整数、单调、范围 `[0, requestedTrials]`；取消、失败或迟到回调不得把进度推进到未完整完成的单元，也不得在终态后写进度。

## 5. 取消状态机

```text
queued ──lease──> running
  │                 │
  └─cancel────────> cancelled
                    ▲
running ─cancel request─> cancellation-requested
  │                         │
  │  当前安全单元完成/让出   │ observe
  └────────────────────────> cancelled
running ─complete+audit+save──> succeeded
running ─error───────────────> failed
```

平台若不新增持久化的 `cancellation-requested` 状态，可将其实现为 `running` 任务上的取消标志；外部语义仍必须相同。取消与成功竞争时，以持久化前最后一次取消检查和原子终态提交为裁决点：取消已被观察则禁止保存；已原子提交 `succeeded` 后的取消返回终态冲突，不得删除合法结果。

取消后的 staged candidate、driver forecast、OLS 中间量和待保存结果只存在于当前执行内存，必须丢弃。Predictor 专属 store 不得存在该 attempt 的结果；App、报告和提取不得展示任何部分结果。

## 6. Worker、重试与审计

`openModelTaskExecutor` 将任务上下文适配为 `PredictorCooperativeControl`：

- 每个安全边界调用 `context.isCancellationRequested()`；
- 每个完整顶层单元调用 `context.reportProgress()`；
- 取消抛出专用可识别错误或返回无结果的 cancelled outcome，不得落入普通计算失败诊断；
- 正常返回后、`saveResult` 前再次检查取消。

`taskWorkerService` 必须保持：cancelled/failed 删除或不创建专属结果；只有完整 PredictorResult 经过锁定模型来源重建和确定性复算后才持久化；GET 继续按 P0-12 合同重建并逐字段重审。

retry 创建新 attempt/task 身份，冻结原 project/model version、source/period hash、方法、参数、horizon、confidence、工作单元和执行模式。不得恢复候选中间状态或复用部分 staged result；新 attempt 从工作单元 0 开始，结果必须与同配置未取消运行一致。

## 7. 服务端与客户端边界

- 正式模式仍为模型版本 → Predictor task → Worker → 专属持久化 → succeeded-only GET。
- 网络、取消、超时、Worker 或审计失败不得回退浏览器或 Oracle。
- 显式 `offline` 可继续调用同步本地 Predictor；Web Worker 可作为离线 UI 技术选择，但不能替代正式服务器任务、租约、持久化或 GET 审计。
- 导入快照仍只作为 historical 展示、报告和导出来源，不能创建或续跑服务任务。
- 生产运行不依赖 Oracle；Oracle 仅可用于隔离取证，不进入取消实现或运行链路。

## 8. 验收标准

1. auto 非取消运行恰好按冻结顺序完成 10 槽；`unavailable` 槽计数且不参与选择，最终结果与当前同步基线逐字段一致。
2. 显式八种 time-series 方法均只报告一个完整单元；fixed Holt/ARIMA/SARIMA 重复运行与同步基线逐字段一致。
3. regression 顶层总数严格为 `predictors+1`；每个驱动只完成一次，最终 OLS 只完成一次，驱动内部 auto 不扩张顶层进度。
4. 在 auto 任意槽间、regression 任意驱动间及 OLS 前请求取消，任务在下一安全边界进入 cancelled；未完整单元不计数。
5. 在长候选内部请求取消时允许该候选运行到安全边界，但不得任意中断其数学过程；观察取消后不得启动下一单元、选择最终方法或保存结果。
6. cancelled/failed attempt 的 Predictor store、普通 result getter、App、报告和提取均无部分结果；迟到进度或结果回调被拒绝。
7. 取消与最终保存竞争由最后检查和原子终态提交确定，不出现 `cancelled` 且有结果或 `succeeded` 且缺结果的状态。
8. retry 使用冻结原配置的新 attempt，从 0 开始；完成结果与同配置干净运行逐字段一致。
9. 来源/期间 hash 漂移、任务/模型/结果篡改仍在执行、持久化前或 GET 审计时 fail-closed。
10. server 模式取消/失败不调用本地或 Oracle；只有显式 offline 使用本地入口。
11. 单元测试使用受控 `yieldControl` 和取消探针覆盖每个边界；Worker/HTTP/SSE/App 测试覆盖单调进度、终态竞争、重试与无静默回退。
12. 全量 Predictor、平台、App、报告/提取回归、lint、App/Server/项目 TypeScript、production build、部署检查和 `git diff --check` 通过，并记录准确计数。

## 9. 错误与边界条件

- 调用开始前已 aborted：不执行任何候选，进度为 0，终态 cancelled。
- `onProgress` 前后取消：完整单元最多提交一次；不得重复计数。
- `shouldCancel` 或进度回调失败：记录安全诊断并 fail closed；不得把未知状态当作“继续”。
- 所有候选 unavailable：沿用现有“无可用方法”失败，不生成第十一个选择单元。
- 单候选耗时过长：本规格只保证候选边界取消延迟；若要降低候选内部延迟，必须另行定义数值稳定的优化迭代检查点。
- Worker 租约丢失、进程退出或重派：旧 attempt 的回调和 staged result 失效；新执行按持久化进度策略从冻结配置安全重算，不接续内存中间量。
- 进度持久化失败：不得继续并最终宣称成功；由平台失败/重试合同处理。

## 10. 已实施迁移

1. 已提取共享的候选目录、单候选执行、选择与结果组装边界，并以深层等价回归证明同步行为不变。
2. 已新增协作式 time-series 入口；同步入口保持公开签名，并复用同一共享内核。
3. 已新增 regression 驱动级协作编排，保持既有同步 regression API 与结果结构。
4. `openModelTaskExecutor` Predictor 分支已切换到协作入口，接通任务取消和顶层进度；offline 保持同步语义。
5. 已覆盖终态竞争、专属 store 空结果、retry、持久化前及 GET 重审；P0-12 的“只能调用前后检查”已由本规格关闭，但本文件列出的候选/OLS/复核同步风险继续保留。

迁移期间不得改变结果版本或引擎版本来掩盖数值差异。若共享重构确需结果格式变更，必须作为独立版本迁移评审，不纳入本任务。

## 11. 非目标与 Oracle 边界

- 不猜测或复刻 Oracle Predictor 的 optimizer objective、trajectory、stopping、BEST、区间或图形黄金。
- 不改变自主候选集、自动选择、参数估计、固定参数、预测区间或回归数学口径。
- 不用 Web Worker 冒充正式服务端任务，也不引入浏览器/Oracle静默回退。
- 不允许在候选的任意内部循环、矩阵分解或优化迭代处直接抛取消，从而产生平台、时序或浮点路径相关的结果。
- 不读取/解释 Oracle 私有 payload，不执行 VBA，不写回源工作簿。
- 本规格完成只关闭产品协作式取消风险，不构成 Oracle parity，也不关闭真实 PostgreSQL/openGauss 端到端验收风险。
