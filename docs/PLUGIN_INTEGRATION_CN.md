# 量化预测插件接入与升级

本页描述当前实现可直接使用的接入合同。主平台负责登录、项目成员来源、阶段审批和正式归档；插件负责模型版本、预测任务、结果与运行谱系。

## 同源访问与身份

Web 服务通过 `CBW_API_UPSTREAM` 转发 `/api/*` 和 `/ready`，支持 POST、Bearer 头、SSE 和 Last-Event-ID。Compose、Kubernetes 和 systemd 模板已提供上游地址。生产构建不使用 VITE_CBW_PRINCIPAL_* 开发身份头。

主平台在挂载插件前提供同源桥接对象：

```ts
window.cbwHost = {
  workspaceScope: `${organizationId}:${userId}`,
  getAccessToken: () => identitySession.getValidAccessToken(),
  refreshAccessToken: () => identitySession.refreshAccessToken(),
  onAuthenticationRequired: () => identitySession.showLogin(),
};
```

`identitySession` 由宿主实现。令牌只由宿主保管，不写入插件草稿、构建变量或 URL。JWT 使用现有本地 JWKS RS256 验签，需包含 `sub`、`roles`、`iss`、`aud`、`exp`；组织隔离使用经签名的 `organizationId`。Web 上游与 API 的 issuer/audience/JWKS 配置须一致。

每次请求重新获取访问令牌；安全的 GET/HEAD 和 SSE 在 401 后至多刷新并重试一次。写请求不会自动重放，应由 `getAccessToken` 提供有效令牌；认证失败后重新发起操作。宿主切换用户或组织时须重新挂载插件，重新提供 workspaceScope。未提供 scope 时禁用宿主模式的本地草稿，并显示导出保存提示，以免不同身份复用同一份草稿。

## 发布模型与运行

1. 模型设计者创建项目版本；`access.memberIds` 明确声明可访问成员，访问者的经签名组织须与项目组织匹配。全局角色本身不授予其他项目权限。只有所有者和管理员可以在新项目版本上设置成员。最新发布版本的权限覆盖该项目所有历史版本、模型和任务；移除成员后不能通过旧版本继续访问。后续版本继承最新成员，管理员调整成员保留原所有者和组织。发布在持久化层比较当前版本头，拒绝并发覆盖；数据库比较及写入在同一事务锁内执行。
2. 发布所属模型版本，`data.document` 保存规范开放模型。文档版本标识覆盖整个实际持久化文档；计算 `modelHash` 单独标识计算来源，两者允许不同。
3. 分析人员通过“服务端模型与历史任务”查询模型标识、选择已发布版本并运行。该路径不创建项目或模型版本；修改模型后需要设计者重新发布。
4. 通过任务 API 查询状态、SSE、结果或取消、重试；项目资源授权统一生效。历史恢复入口目前恢复普通仿真；派生分析可打开原模型后重新执行。

客户端也可直接调用：

```ts
const project = { id: hostProjectId, version: baselineVersion };
await api.createProjectVersion(project, projectMetadata, { memberIds });
await api.createModelVersion(modelReference, project, {
  kind: 'cbw-model', modelHash, document,
});
const task = await api.createTask({ project, model: modelReference, requestedTrials, randomSeed });
```

## 项目、阶段、基线与业务结果

已提供 `BusinessContext` 1.0 合同。主平台先建立有明确所有者和成员的项目版本，再在模型版本的 `data.businessContext` 中保存以下映射（示例标识须替换为实际业务记录）：

```ts
const businessContext = {
  schemaVersion: '1.0',
  project: { id: hostProjectId, version: projectVersion },
  stage: { id: 'planning', name: '项目策划' },
  baseline: { id: measurementBaselineId, version: measurementBaselineVersion },
  indicators: [{
    id: 'defect-density', name: '软件缺陷密度',
    forecastId: forecastObjectId, unit: '缺陷/KLOC',
    target: { operator: 'lte', value: 0.1 },
  }],
  sourceRecords: [{ system: 'gjb-platform', id: sourceRecordId, version: sourceRecordVersion }],
};
```

支持 `lte`（≤）、`gte`（≥）、`between`（闭区间，使用 `lower`/`upper`）三种目标。发布时校验项目归属、预测对象存在、指标标识唯一及有限目标数值。单位采用预测公式输出的数值尺度，插件不隐式换算单位；例如比例 0.1 与百分数 10 必须在公式与映射中统一。来源记录是宿主提供的版本引用，不代表插件已读取或核验外部原始测量记录。

交互模式在挂载前设置 `window.cbwHost.businessContext`，工作区发布会使用宿主项目版本，完整业务映射参与模型版本标识。该项目版本须已由主平台建立，插件不覆盖其元数据或成员。模型 ID 为全局标识，主平台应分配唯一模型 ID；同一个模型 ID 不能跨项目复用。项目、阶段、基线、目标或身份变化后须重新挂载插件。分析人员也可从模型库打开已绑定业务映射的发布版本。

成功任务支持 `GET /api/v1/tasks/{taskId}/business-result`，客户端方法为 `api.getBusinessResult(taskId)`，响应为 `{ apiVersion: 'v1', prediction }`。权限与普通结果端点一致。接口仅接受完整、无计算错误、谱系一致的普通仿真，并以任务所引用的模型版本中的业务映射为准；新版本修改目标不会改写旧任务。尚未完成返回 404，未绑定业务映射或派生分析返回 409，越权返回 403。

当前业务结果的 `source.samplingVersion` 标明抽样版本。多个指标同时存在时，新增 `joint` 字段，包含 `attainedCount`、`sampleCount`、`attainmentProbability`。联合达标要求同一试验的全部指标同时通过，试验序号缺失或错位会阻断归档。无当前抽样版本的旧包仅供审阅。宿主应保留新增字段参与校验。工期指标 gjb-sr-f2 使用以天为单位的完成工期，并按不超过承诺工期 C9 设定目标。

结果包包含原业务映射、任务/模型/运行标识、计算来源哈希、文档校验值、引擎和抽样方法、随机种子、试验数、完成时间，以及各指标的均值、P10/P50/P90、达标样本数和达标比例。P10–P90 是样本分位区间，达标概率是仿真样本比例，不是置信保证。结果没有有效期推断或合规审批结论。

“服务端模型与历史任务”中的“查看业务结果”可审阅并导出 JSON。宿主配置回调后显示“回存主平台”，仅在用户点击后调用：

```ts
window.cbwHost.archiveBusinessResult = async (prediction) => {
  // 宿主后端应以 taskId 重新请求并授权校验服务端业务结果。
  // 按 idempotencyKey 去重，持久化结果、业务关联及操作人后返回回执。
  return hostBusinessApi.archivePrediction(prediction);
  // 返回：{ idempotencyKey: prediction.idempotencyKey, archiveId: '真实归档标识' }
};
```

插件检查当前宿主业务范围与结果一致，并检查回执幂等键；失败可重试，重复提交使用相同键。等待回执期间身份或业务范围变化时不显示成功。`checksum` 与 `idempotencyKey` 用于内容一致性和去重，不是签名或授权凭据；宿主后端必须从受认证 API 核实结果，不能信任浏览器自报的结果。正式归档、审批、签名、留存策略及回执持久化由宿主实现。本地测试使用模拟宿主回调，尚未连接真实平台。

## 旧版本权限升级

历史项目没有可信的归属信息时，系统默认拒绝普通用户访问，管理员仍可审查。不能根据客户端自报的 owner 字段推断归属。已提供 `scripts/migrate-project-access.ts`，由管理员根据主平台提供的归属映射补充历史 ACL；不覆盖已有 ACL，正式应用在事务中执行并保存数据库操作人和迁移记录。

映射文件格式：

```json
[
  { "projectId": "项目标识", "ownerId": "所有者用户标识", "organizationId": "组织标识", "memberIds": ["成员用户标识"] }
]
```

配置目标数据库后，先执行只读预览；核实目标与映射后由管理员显式应用：

```powershell
pnpm exec tsx scripts/migrate-project-access.ts project-access.json
pnpm exec tsx scripts/migrate-project-access.ts project-access.json --apply
```

本次修复没有连接生产数据库或执行实际权限迁移。

## 编辑、阶段记录和资源范围

- 本地草稿保存工作簿定义、相关性、运行偏好和执行模式；容量为 2,000,000 字符。存储失败时显示提示，未导出的编辑仍受到离开保护。大型模型须导出开放模型文件。
- 网格支持 A1:CV1000；超出范围的已用单元格显示数量提示，完整数据仍参与计算和导出。编辑撤销/重做保留最近 20 步。
- 质量量化模板中目标、策划、评审和总结采用实时草稿引用。“冻结阶段快照”复制已计算值并记录来源模型版本、源数据校验值、时间和记录责任人。快照为本地只读记录；校验值用于检测内容变化，不是审批签名，正式审签仍由主平台完成。
- 普通仿真最多 1,000,000 次，试验数乘保留变量数最多 10,000,000；每用户最多 16 个待处理任务，每项目最多 64 个。内存仓库在写入前检查，数据库仓库在事务锁内检查，重试同样受限。
- 默认任务运行时间预算 300,000 ms，可通过 `CBW_TASK_MAX_EXECUTION_MS` 调整。预算与取消在执行器批次检查点生效，尚不等于独立进程的强制终止。
- 导入压缩文件最多 50 MB、内部条目最多 5,000、单条目解压最多 64 MB、累计解压最多 200 MB；同时验证目录声明和实际流式输出。

真实数据库并发、目标硬件容量、国产操作系统和宿主 SSO 联调仍须在交付环境验收。
