# P0-12 ANA-005 Predictor Server-first 冻结规格

状态：`ACCEPTED_WITH_RISKS`（产品 server-first 已通过最终门禁；非 Oracle parity）  
日期：2026-08-30  
范围：产品自主 Predictor 的正式服务端任务化；不表示 Oracle Predictor parity

## 1. 目标与原则

正式模式把 Predictor 作为版本锁定、可排队、可取消、可重试、可持久化和可复验的计算任务。浏览器只提交来源身份与配置，服务端从锁定 OpenModel 的 `sheetCells` 重建输入并运行现有自主内核。显式 `offline` 模式保留浏览器本地计算。

必须满足：

- `computation.kind='predictor'`；不得复用普通 simulation 或 optimization kind。
- time-series 与 regression 使用严格判别联合，禁止同时出现两类字段或依靠字段猜测模式。
- 请求不得携带历史 values、回归样本、拟合值、系数、预测值、区间或其他结果。
- 正式模式失败时不得静默回退浏览器或 Oracle；`productionOracleDependency=false`。
- 仅完整成功且通过确定性审计的结果可以持久化、展示、报告或导出。

### 1.1 已实现范围

当前实现已经接通 `kind='predictor'` 的严格 time-series/regression 判别联合、版本化 source/period hash 与期间列绑定、锁定 `sheetCells` 重建、专用 result store/PostgreSQL/HTTP/client getter、持久化前和 GET 确定性复算，以及 App server-first 结果采用。正式模式无浏览器或 Oracle 回退；显式 `offline` 保留既有本地 Predictor。导入快照仍只允许展示、报告和导出，不能创建服务端任务。

工作单元已冻结为：time-series `auto=10`、显式方法 `=1`；regression 顶层 `=predictorColumns.length + 1`。auto 始终保留十个稳定槽位；当前数据不适用的非季节/季节候选以 `unavailable` 占位并发布完成进度，不参与数值选择，也不改变既有自动方法选择结果。

已知风险：当前预测内核为同步计算，取消只在进入计算前和计算返回后检查，无法中断正在执行的单次同步估计。取消已被观察时仍不得持久化或展示结果；真正的计算中抢占需要后续分块/Worker 线程合同。本风险不得被描述成细粒度协作取消已完成。

最终验证证据：Predictor 专项 44 files/321 tests、全量 317 files/1868 tests；ESLint、App/Server/项目 TypeScript、production build、部署清单和 `git diff --check` 全部通过。生产构建仅允许已知的大 chunk 警告。上述门禁不关闭真实 PostgreSQL/openGauss 端到端持久化演练，也不关闭 Oracle 自动优化器或图形黄金差异。

## 2. 现有合同基线

`src/engine/timeSeries.ts` 当前提供：

- `PredictorResult = TimeSeriesResult | MultipleLinearRegressionResult`。
- time-series 方法：`auto`、`naive`、`moving-average`、`linear-trend`、`holt`、`seasonal-naive`、`arima`、`seasonal-arima`。
- Holt 支持 estimated 与显式 fixed `alpha/beta`。
- ARIMA/SARIMA 支持 estimated 与显式 fixed 参数；结果记录参数来源及估计/残差初始化诊断。
- regression 使用 dependent、一个或多个 predictors、可选 period labels、可选 intercept、horizon/confidence；驱动变量可使用提供的未来值或自主预测。
- 结果版本当前为 `1.0.0`，引擎版本当前为 `0.2.0`。

`src/model/openModel.ts` 已对 Predictor 快照执行来源、结构、有限性和确定性重算校验；报告与提取通过 `auditPredictorResult` 消费结果。服务端实现必须复用或抽取同一规范审计，不能建立宽松的第二套口径。

## 3. 任务与来源模型

### 3.1 通用任务字段

任务继续使用平台 v1：

```ts
type PredictorTaskCreateInput = {
  id?: string;
  project: VersionedEntityReference;
  model: VersionedEntityReference;
  randomSeed: 0;
  requestedTrials: number;
  metadata: {
    computation: PredictorTaskComputationMetadata;
  };
};
```

`project`、`model` 必须是不可变版本引用。Worker 只能读取该 model version 的 OpenModel 内容和 `sheetCells`。活动工作簿后来发生变化不得改变已入队任务；但 UI 切换到新模型/来源后，旧任务响应不得写回当前页面。

### 3.2 严格判别联合草案

```ts
type PredictorMethod =
  | 'auto' | 'naive' | 'moving-average' | 'linear-trend'
  | 'holt' | 'seasonal-naive' | 'arima' | 'seasonal-arima';

type SourceRangeIdentity = {
  workbookId: string;
  workbookName: string;
  sheet: string;
  range: string;                 // 规范化 A1 连续区域
  sourceHash: `fnv1a64:${string}`;
};

type PeriodIdentity =
  | { kind: 'none' }
  | { kind: 'range'; sheet: string; range: string; sourceHash: `fnv1a64:${string}` };

type ParameterMode<T> =
  | { source: 'estimated' }
  | { source: 'fixed'; parameters: T };

type TimeSeriesMethodConfig =
  | { method: 'auto'; seasonLength?: number }
  | { method: 'naive' }
  | { method: 'moving-average'; movingWindow: number }
  | { method: 'linear-trend' }
  | { method: 'holt'; parameters: ParameterMode<{ alpha: number; beta: number }> }
  | { method: 'seasonal-naive'; seasonLength: number }
  | { method: 'arima'; order: ArimaOrderWithoutValues; parameters: ParameterMode<ArimaParameterSet> }
  | { method: 'seasonal-arima'; order: SeasonalArimaOrderWithoutValues; parameters: ParameterMode<ArimaParameterSet> };

type PredictorTaskComputationMetadata =
  | {
      apiVersion: 'v1';
      kind: 'predictor';
      mode: 'time-series';
      source: SourceRangeIdentity;
      valueColumn: string;       // 单列字母或稳定列 ID
      period: PeriodIdentity;
      seriesId: string;
      seriesName: string;
      unit?: string;
      horizon: number;
      confidenceLevel: number;
      specification: TimeSeriesMethodConfig;
    }
  | {
      apiVersion: 'v1';
      kind: 'predictor';
      mode: 'regression';
      source: SourceRangeIdentity;
      hasHeader: true;
      periodColumn: string | null;
      dependentColumn: string;
      predictorColumns: Array<{
        column: string;
        id: string;
        name: string;
        forecast: TimeSeriesMethodConfig;
      }>;
      includeIntercept: boolean;
      horizon: number;
      confidenceLevel: number;
      period: PeriodIdentity;
    };
```

`ArimaOrderWithoutValues` 与 `SeasonalArimaOrderWithoutValues` 沿用现有阶数、`includeConstant` 和季节周期字段，但 fixed parameters 只能位于 `ParameterMode`，避免同一请求同时声明 estimated 与 fixed。服务端重建后再组装现有 engine definition 中的 `values`。

回归列必须互异，predictor 顺序必须稳定且至少一列。期间列不得同时作为 dependent 或 predictor。第一版不接受浏览器提交 `futureValues`；回归驱动变量按各自冻结的 `forecast` 配置自主预测。若以后支持提供未来驱动值，必须新增版本化 `futureRange` 身份，不能把数组加进请求。

## 4. 输入重建与确定性审计

Worker 必须：

1. 加载任务绑定的 project/model version，拒绝不存在、非当前租户或内容不一致的版本。
2. 从 OpenModel `sheetCells` 解析规范区域和列身份；禁止读取浏览器缓存值。
3. 重算 `sourceHash` 与期间来源 hash；任一不一致时以 `SOURCE_CHANGED` 失败。
4. time-series 保留原行序，不填补、不压缩内部空值；所有历史值必须有限且至少 3 项。
5. regression 按原始行对齐重建 dependent/predictors/period；不得独立压缩列后拼接。
6. 将重建数据和配置交给 `forecastTimeSeries` 或 `forecastMultipleLinearRegression`。
7. 持久化前用锁定模型再次重建并确定性复算，逐字段核对结果。
8. 每次 GET 结果时再次执行同一审计；来源、配置、版本或结果篡改均 fail-closed。

结果审计至少覆盖判别类型、definition、source、modelHash、方法选择、方法比较、参数诊断、fitted/residual、metrics、forecast value/lower/upper、confidence、期间标签，以及 regression coefficients、R²、adjusted R²、残差标准误、自由度、predictor forecasts/methods。

## 5. 工作单元、无随机性和上限

Predictor 为确定性计算：

- `randomSeed=0`，结果 metadata 标记 `randomness='none'`。
- 推荐 `requestedTrials` 更名语义为任务工作单元；平台字段暂不改名时仍必须明确它不是 Monte Carlo trials。
- time-series 工作单元：显式方法固定为 1；`auto` 固定为 10。十个槽位顺序稳定，不适用候选以 `unavailable` 占位并计为已处理，不进入 RMSE/BIC 选择。
- regression 工作单元：固定为 `predictorColumns.length + 1`，即每个驱动变量一个顶层工作单元，加一次最终 OLS。驱动变量内部使用 auto 时不得扩张顶层总数，其十槽执行仅作为该驱动单元内部状态。
- 进度从 0 单调到 `requestedTrials`；成功时必须相等。UI 显示“工作单元”，不得显示“模拟试验数”。

冻结上限与现有校验一致：horizon 1..1000，confidenceLevel 为有限开区间 (0,1)，time-series 至少 3 项；movingWindow 为正整数且小于样本数；seasonLength 至少 2 且不超过样本数一半；ARIMA/SARIMA 阶数和最小样本沿用 engine validator；regression 至少一个 predictor，完整观测数必须大于含截距时的参数数。另建议首版限制区域不超过 100,000 个单元格、predictors 不超过 100、任务工作单元不超过 1,000；最终常量须由实现和容量测试冻结。

## 6. 生命周期、取消与重试

- 状态沿用 queued/running/succeeded/failed/cancelled。
- 当前实现只在同步预测调用前后检查取消；调用运行期间不能抢占。取消在返回后被观察时必须丢弃 staged result，不得持久化或展示。后续若引入分块或 Worker 线程，应在候选/驱动/估计安全边界增加检查，同时保持确定性结果不变。
- cancelled/failed 不写入 Predictor result store，不展示 fitted、forecast、系数或区间等部分结果。
- retry 创建新的 task attempt，保持相同 project/model/computation 配置；不得复用未审计的部分载荷。
- 模式、目标列、方法、参数、horizon、confidence、期间或模型变化时，客户端取消旧关注并以 task token 拒绝迟到响应。
- 导入 `.cbw.json` 中合法 `results.predictor` 只能展示、报告和导出，不能作为 server task 来源，也不能伪造服务端 taskId。

## 7. 持久化与 API 合同

平台需扩展：

- `TaskComputationKind` / `TaskComputationResult`：增加 `'predictor'` / `PredictorResult`。
- `TaskComputationMetadata`：增加上述严格联合。
- 专用内存与 PostgreSQL result store 分支；JSON 解析后执行 `assertPredictorResult`。
- Worker executor、持久化前 audit、GET audit 和结果 kind 隔离。
- client 增加 `createPredictorTask` 与 `getPredictorResult`；普通 `getResult` 必须拒绝 Predictor kind。

HTTP 延续现有同源 `/api/v1` 根：

| 操作 | 方法与路径 | 成功 | 关键失败 |
|---|---|---|---|
| 创建 | `POST /tasks` | `201/200` Task DTO | 400 无效联合/范围/配置；404 版本不存在；409 版本冲突 |
| 查询 | `GET /tasks/:taskId` | Task DTO | 404；跨租户拒绝 |
| 事件 | `GET /tasks/:taskId/events` | SSE 单调状态/进度 | 断线后可由查询收敛 |
| 取消 | `POST /tasks/:taskId/cancel` | Task DTO | 非法终态冲突 |
| 重试 | `POST /tasks/:taskId/retry` | 新 attempt Task DTO | 原任务不可重试或版本失效 |
| 结果 | `GET /tasks/:taskId/result` + 专用 client getter | `computationKind='predictor'` 与 PredictorResult | 409 未成功；422 来源/确定性审计失败；kind mismatch |

请求解析必须使用 exact-key 校验。time-series 请求出现 regression 字段、regression 请求出现 valueColumn/specification、未知方法字段、重复列或客户端 values/results 均返回 `INVALID_TASK_INPUT`。

## 8. 成功结果与消费者

成功记录包含 task/project/model version、`computationKind='predictor'`、完整审计后的 `PredictorResult` 和创建时间。现有 Predictor `runId/modelHash/resultVersion/engineVersion` 继续保留；服务端结果另绑定 taskId，不允许用浏览器生成的 runId 冒充任务谱系。

App 只有在以下条件全部满足时采用结果：task succeeded、kind 正确、model version 与当前上下文一致、请求 fingerprint 一致、专用 getter 审计通过、响应 token 仍为当前。否则显示中文诊断且不覆盖当前有效结果。

报告、HTML/CSV/XLSX/PDF 和提取继续调用现有 Predictor 审计后消费者；正式 server 模式必须传入服务端审计结果，offline 模式传入本地审计结果。所有输出保留来源模式、task/run/model/config 谱系，不得跨任务拼接方法表、指标、趋势或回归系数。

## 9. 错误与安全边界

至少标准化以下代码：

- `INVALID_TASK_INPUT`：联合、方法、参数、范围、列、上限无效。
- `MODEL_VERSION_NOT_FOUND` / `VERSION_CONTENT_MISMATCH`。
- `SOURCE_CHANGED`：区域或期间 hash 不一致。
- `PREDICTOR_INPUT_INVALID`：空值、文本、非有限、行错位或样本不足。
- `PREDICTOR_COMPUTATION_FAILED`：无候选成功、估计失败或结果非有限。
- `TASK_RESULT_KIND_MISMATCH`。
- `RESULT_AUDIT_FAILED`：持久化前或 GET 重算差异。
- `TASK_CANCELLED` / `STALE_RESPONSE`。

日志不得记录完整工作簿 values、回归行或未来结果数组；只记录引用、计数、hash、方法、状态和错误码。不得读取/解释 Oracle 私有 payload，不执行 VBA，不写回源工作簿。

## 10. 验收标准

1. 两类请求分别通过 exact-key 解析；混合/多余字段 fail-closed。
2. 抓包证明浏览器请求没有 values、results、coefficients、forecasts 或 fitted 数据。
3. Worker 从锁定 `sheetCells` 重建的 time-series 与 regression 输入逐行/逐列正确；hash 或列身份改变时失败。
4. 八种 time-series 方法均有服务任务用例；Holt、ARIMA、SARIMA 分别覆盖 fixed 与 estimated。
5. regression 覆盖 dependent、多 predictors、期间列、includeIntercept true/false 和各驱动预测方法。
6. 固定任务重复执行的规范结果完全一致；持久化前和 GET 重算均通过。
7. 篡改来源、配置或任一深层结果字段时，GET fail-closed。
8. 进度单调且终态准确；auto 精确完成 10 个槽位、显式方法 1 个、regression `predictors+1` 个。取消/失败无持久化部分结果；retry 使用相同冻结配置的新 attempt。同步计算期间不可抢占作为已知风险单独记录，不得误判为细粒度取消验收通过。
9. 普通、2D、Bootstrap、Data Analysis、Tornado、Distribution Fitting、Optimization 与 Predictor getter 互相拒绝 kind mismatch。
10. server 网络/认证/任务失败不调用本地预测；显式 offline 才调用本地 engine。
11. 迟到响应、模型/模式/配置切换不能覆盖当前 UI。
12. 导入 Predictor 快照可展示/报告/导出，但不能创建 server task。
13. 报告和提取只消费审计通过的同一结果与谱系。
14. focused backend/client/App/openModel/report tests、全量 Vitest、ESLint、app/server tsc、production build 和 deployment check 通过；记录精确计数。

## 11. 测试矩阵

| 层 | 正向 | 失败/边界 |
|---|---|---|
| DTO/parser | 两种联合、八方法、fixed/estimated | 多余字段、混合模式、重复列、values/results 注入 |
| Worker | 单序列、auto、回归、多驱动、期间 | 版本缺失、hash 变化、非有限、行错位、样本不足 |
| 进度 | 单方法、auto、回归工作单元 | 取消、失败、重试、进度不单调 |
| Store/GET | 内存/Postgres 往返、kind 正确 | 深层篡改、错 kind、非成功结果、来源重审失败 |
| Client/HTTP | create/get/SSE/cancel/retry/result | 400/404/409/422、认证、断线恢复 |
| App | server 默认、offline 显式、结果采用 | 无回退、迟到响应、上下文变化、快照非来源 |
| 消费者 | 图表、方法表、报告、提取 | 失效来源、跨任务拼接、无效区间/系数 |
| Oracle gate | 生产不依赖 Oracle | 禁止用产品测试宣称 Oracle parity |

## 12. 迁移与非目标

- 旧 `.cbw.json` Predictor 快照格式不因本任务强制升级；继续按现有 openModel 审计展示。
- 不把导入快照转换为服务器任务，不伪造 taskId。
- 不改变现有自主算法、自动方法选择、参数估计或预测区间数学口径，除非独立缺陷任务批准。
- 不实现 Oracle DLL/COM 服务调用，不解析私有 `CB_DATA_`/CBCR，不执行 VBA，不写回 Oracle 示例。
- 不承诺 PostgreSQL 生产事务、集群性能或跨架构浮点一致，除非对应平台门禁完成。
- 不在本规格中实现 UI 视觉重设计、Oracle raster parity 或新的报告格式。

## 13. Oracle 兼容边界

Server-first 只证明产品自主计算从锁定可见输入可重复执行。它不能证明 Oracle 的 BEST 方法、自动参数目标/轨迹/停止条件、ARIMA/SARIMA 初始状态、区间、报告字段或像素一致。固定公开参数在绑定样本上的 exact replay、Shampoo UI 工程容差证据及现有 raster comparison 均保持各自证据等级，不得升级为自动优化器或完整 Predictor parity。生产运行不依赖 Oracle；只有重新生成 Oracle 黄金证据时才允许在隔离、只读环境使用 Oracle。

## 14. 开放问题与推荐默认值

| 问题 | 推荐默认值 | 冻结前动作 |
|---|---|---|
| kind 名称 | `'predictor'` | 与 result/store/client 命名统一 |
| time-series 工作单元 | 已冻结：显式=1；auto=10 | 非适用候选使用 `unavailable` 稳定占位，不改变数值选择 |
| regression 工作单元 | 已冻结：predictors + 1 | auto 驱动的十槽执行不扩张顶层工作单元 |
| 未来驱动值 | 第一版不接受 | 后续以版本化 `futureRange` 扩展，不接受数组 |
| period labels | 可选；提供时必须独立 range+hash | 统一 time-series/regression 的期间身份 |
| sourceHash | FNV-1a 64 与现有模型规范一致 | 明确包含值、类型、位置、公式/缓存的规范口径 |
| horizon | 默认 12，范围 1..1000 | 与当前 App/engine 一致 |
| confidence | 默认 0.95，范围 (0,1) | 不把 95% 写成 Oracle 固定口径 |
| Holt/ARIMA 参数 | 默认 estimated；fixed 必须显式 | fixed 与 estimated 严格互斥 |
| 最大区域 | 建议 100,000 单元格 | 容量测试后固化常量 |
| 最大 predictors | 建议 100 | 回归内存/矩阵稳定性测试后固化 |
| GET 审计成本 | 已实现每次完整复算，先保证正确性 | 若后续缓存，须绑定模型+请求+结果 hash 且 fail-closed |
| 同步内核取消 | 已实现调用前后检查；运行中不可抢占 | 后续评估分块/Worker 线程，禁止以牺牲确定性为代价 |
| Postgres | 与现有专用结果模式一致 | 真实实例事务/并发/故障注入仍需独立验收 |

本规格冻结的是接口、安全、谱系和验收边界；实现期间若需改变判别联合、输入身份、工作单元或上限，必须先更新本文件并记录迁移影响。
