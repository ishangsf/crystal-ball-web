# 国产化与私有部署指南（当前交付边界）

本文同时标注目标部署形态与当前可验证范围。目标平台列表不是“已经完成认证”的承诺；没有实机、离线包或数据库验收证据的项目，必须保持为待验收状态。

## 当前交付状态

- 前端是自主计算的浏览器工作台，开发服务默认监听 `0.0.0.0:5173`；页面当前使用浏览器计算模式。
- 任务 API 是独立服务，默认监听 `0.0.0.0:8787`，可选启用开放 `.cbw.json` 任务 Worker；它与浏览器工作台不是同一个进程。
- `.cbw.json` 1.4.0、标准 `.xlsx` 导入导出和 Oracle 工作簿只读识别已接入；Oracle 私有载荷、VBA 和 Oracle 私有写回均不支持。
- PostgreSQL/openGauss 适配、JWT、本地 JWKS、任务取消/重试、审计和 SSE 已有代码合同与自动化测试；当前开发机未完成真实数据库、主备、崩溃恢复和目标国产操作系统实机验收。
- 当前不能把本项目描述为已取得 Oracle parity、已通过国产化认证或已完成离线安装验收。

## 目标平台

| 层级 | 第一批支持 | 后续适配 |
|---|---|---|
| CPU | 海光/兆芯 x86_64、鲲鹏/飞腾 ARM64 | 龙芯 LoongArch64 |
| 操作系统 | 银河麒麟 V10、统信 UOS Server 20、openEuler LTS | 其他信创发行版 |
| 数据库 | PostgreSQL、openGauss | 达梦、人大金仓 |
| 容器 | OCI、Podman、Kubernetes、KubeSphere | 用户指定平台 |
| 非容器 | systemd 与离线安装包 | 集群安装工具 |

## 目标部署要求

- Web 服务默认监听 `0.0.0.0`，生产环境通过反向代理、访问控制和 TLS 暴露。
- 所有前端资源本地打包，不使用 CDN 或公网字体。
- 发布前应提供 x86_64、ARM64 镜像和离线依赖包；当前工作区仅提供源码、锁定依赖和构建产物，不把镜像或离线包视为已交付。
- 数据库、文件存储、任务队列和身份服务均通过适配接口替换。
- PostgreSQL/openGauss 任务表结合 `SKIP LOCKED` 实现基础调度，避免商业中间件成为必需项。
- 发布前应提供 SBOM、依赖许可证、镜像签名、漏洞扫描和升级回滚说明；这些材料仍属于生产发布门禁。
- 可选接入 SM2/SM3/SM4、国密 TLS 和国产密码设备。

## 目标验收场景

1. 无公网环境完成安装、初始化和升级。
2. x86_64 与 ARM64 使用同一模型和种子得到一致结果。
3. 服务重启后任务状态、项目版本和结果完整恢复。
4. 数据库主备切换后任务可重试且不重复提交结果。
5. 上传恶意工作簿、压缩炸弹或宏文件时安全策略生效。
6. 导出 SBOM、审计日志和备份文件可以独立验证。

## 浏览器工作台启动

仓库中的 `deploy/` 目录提供可审计的部署模板：`Containerfile`/`Web.Containerfile`、Podman Compose、Kubernetes 资源和 systemd 单元。模板只提供启动边界，不代表目标 CPU、操作系统或数据库已经实机认证；发布前必须替换内网基础镜像、JWT JWKS、数据库连接和镜像标签，并运行：

```powershell
pnpm run check:deployment
```

生产容器默认以非 root 用户运行。API 模板强制 `CBW_AUTH_MODE=jwt` 和数据库连接，Web 模板使用仓库内置静态服务，不依赖 CDN 或公网字体。Kubernetes Secret/ConfigMap 中的值是占位符，禁止直接用于生产；应由离线发布流程注入真实值。systemd 单元预期安装到 `/etc/systemd/system/`，API 环境文件放在 `/etc/cbw/cbw-api.env`，并由 `cbw` 专用用户运行。

Podman 或兼容 OCI 工具可使用：

```powershell
podman compose -f deploy/compose.yaml build
podman compose -f deploy/compose.yaml up -d
```

离线环境应先在有网络的构建机完成依赖缓存和基础镜像导入，再将锁定依赖、镜像归档、SBOM 和校验摘要一起转移；不得在目标环境自动访问公网。

### 开发与联调

在项目根目录执行：

```powershell
pnpm install
pnpm dev
```

Vite 开发服务监听 `0.0.0.0:5173`。本机使用 `http://127.0.0.1:5173/`，局域网访问使用部署主机的实际地址和 `5173` 端口。外部访问前必须配置防火墙、反向代理、访问控制和 TLS；监听 `0.0.0.0` 不等于已经完成安全暴露。

构建和本地验收：

```powershell
pnpm run build
pnpm preview --host 0.0.0.0
```

`pnpm preview` 仅用于构建产物验收，不是生产级静态文件服务器。生产环境应将 `dist/` 交给经过安全配置的本地 Web 服务器或反向代理，不能依赖 CDN、公网字体或公网许可证验证。

### 页面计算模式

页面默认在浏览器内执行自主计算，不调用 Oracle 程序或商业计算服务。运行偏好中可配置蒙特卡洛或拉丁超立方抽样、固定随机种子、试验数、错误停止条件和相关性；“精度收敛控制”当前为禁用项，不得在部署说明中当作已提供能力。

## 任务 API 启动

任务 API 与页面服务分开启动：

```powershell
pnpm dev:api
```

`pnpm dev:api` 只适合受控本机联调；未显式配置认证时会使用 `trusted-headers`。该模式不能直接暴露到用户网络，因为调用方可以伪造身份头。

正式启动必须使用离线 JWT 和本地 JWKS：

```powershell
$env:CBW_AUTH_MODE = 'jwt'
$env:CBW_AUTH_ISSUER = '<本地令牌签发方>'
$env:CBW_AUTH_AUDIENCE = '<本平台受众>'
$env:CBW_AUTH_JWKS_FILE = 'C:\secure\cbw-jwks.json'
pnpm start:api
```

`CBW_API_HOST` 和 `CBW_API_PORT` 可修改监听地址与端口，默认是 `0.0.0.0:8787`。启动后可用以下命令检查进程存活：

```powershell
Invoke-WebRequest http://127.0.0.1:8787/health -UseBasicParsing
Invoke-WebRequest http://127.0.0.1:8787/ready -UseBasicParsing
```

`/health` 只表示进程存活；`/ready` 还反映持久化是否就绪。业务 API 和 SSE 需要认证，探针端点的网络访问仍应受部署策略保护。
## 任务 API 服务与 Worker

任务 API 使用独立进程启动，默认监听 `0.0.0.0:8787`：

```powershell
pnpm dev:api
```

`pnpm dev:api` 是本机联调入口，仅在没有显式配置时选择 `trusted-headers`。正式启动使用 `pnpm start:api`，默认严格要求 JWT 认证配置，不会自动降级为身份头模式。

API 进程默认同时启动一个后台 Worker 轮询，自动领取并执行队列中的开放模型任务。可用以下变量控制 Worker：

| 变量 | 含义 | 默认值 |
|---|---|---|
| `CBW_WORKER_ENABLED` | 是否在 API 进程内启动后台 Worker；生产多副本部署可在 API 副本关闭并单独部署 Worker | `true` |
| `CBW_WORKER_ID` | Worker 标识；同一队列中的实例必须唯一 | `cbw-worker` |
| `CBW_WORKER_POLL_MS` | 无任务时的轮询间隔；任务处理异常会隔离并在下一轮重试 | `1000` |

Worker 只调用真实开放模型执行器，任务必须完成请求的全部试验并成功写入结果后才会进入成功状态。收到 `SIGINT` 或 `SIGTERM` 时先停止领取新任务，等待当前轮次结束，再关闭 HTTP 服务和数据库连接。

可通过 `CBW_API_HOST` 和 `CBW_API_PORT` 修改监听地址与端口。服务当前提供 `/health`、`/ready`、任务创建、任务列表、任务详情、任务结果、取消、重试和 `GET /api/v1/tasks/:taskId/events` SSE 状态流。SSE 支持 `Last-Event-ID`，以最新审计事件游标恢复到当前持久化状态。未设置数据库 URL 时，服务使用单进程内存仓库、内存队列和内存结果存储进行本机联调；设置数据库 URL 后，任务、审计、队列和独立结果切换到 PostgreSQL/openGauss 适配器。Worker 应用层已接入开放 `.cbw.json` 自主执行器，只有结果写入成功且全部试验完成才确认任务成功。

数据库首版迁移位于 `server/db/migrations/001_platform.sql`，包含项目/模型版本、任务、只追加审计、队列、幂等键、命名外键和进度/租约约束。`PostgresTaskQueue` 使用 `FOR UPDATE SKIP LOCKED` 原子领取，并按数据库时钟回收过期租约。`PostgresTaskRepository` 在 SERIALIZABLE 事务中完成任务、审计和入队/取消/Worker 确认；租约校验失败时整个事务回滚。生产发布任务应先应用迁移，再以 `/ready` 验证数据库可用且 `001_platform` 已登记。

数据库环境变量：

| 变量 | 含义 | 默认值 |
|---|---|---|
| `CBW_DATABASE_URL` | `postgres://` 或 `postgresql://` 连接 URL；缺省时使用内存模式 | 空 |
| `CBW_DATABASE_KIND` | `postgresql` 或 `opengauss` | `postgresql` |
| `CBW_DATABASE_POOL_MAX` | 最大连接数 | `10` |
| `CBW_DATABASE_CONNECT_TIMEOUT_MS` | 建立连接的超时时间 | `5000` |
| `CBW_DATABASE_SSL` | 是否启用并校验证书 | 未强制，由交付环境决定 |
| `CBW_DATABASE_MIGRATE_ON_START` | 启动时应用版本迁移；生产建议由独立发布任务执行 | `false` |

当前开发机没有 PostgreSQL/openGauss 运行环境，因此驱动、SQL 顺序、事务回滚和错误映射已由自动化合同覆盖，但迁移执行、真实并发领取、主备切换和进程崩溃恢复仍是正式部署门禁，不能将当前状态描述为数据库实测通过。

未配置 `CBW_DATABASE_URL` 时，API 使用进程内存仓库，仅适合本机联调；进程重启会丢失任务、审计、队列和结果。私有部署需要配置 PostgreSQL 或 openGauss，并完成迁移、备份、恢复、并发领取、取消、重试和故障切换验收后，才能宣称具备持久化生产能力。

## 可观测性端点

- `/health`：进程存活检查，不访问数据库。
- `/ready`：持久化就绪检查；数据库模式要求连接可用且 `001_platform` 迁移已登记。
- `/metrics`：Prometheus 0.0.4 文本，包含 HTTP 请求数/累计耗时/活动请求、任务事件数和 SSE 活动连接数。

服务接受符合安全字符集的 `x-request-id` 并在响应中回显；缺失或无效时生成新的请求标识。结构化日志以单行 JSON 输出，默认只记录中文级别、固定事件名、请求标识、HTTP 方法、规范化路由、状态码、耗时和稳定错误码。日志与指标均不记录请求体、查询参数、任务标识、姓名、角色头、令牌、数据库 URL 或未知异常原文。

指标路由标签只使用固定集合，例如 `/api/v1/tasks/:taskId`，不写入真实任务标识，避免敏感信息和高基数。生产部署应在反向代理或网络策略中限制 `/metrics` 的访问范围，并由本地 Prometheus 兼容采集器拉取；运行本身不依赖商业监控服务。

## 身份认证

默认认证模式为离线 `jwt`：服务只读取本地 JWKS 文件，使用 Node.js 内置密码学验证 RS256 签名，不从公网发现或下载密钥。令牌必须包含匹配的 `iss`、`aud`、非空 `sub`、有效 `exp` 和至少一个受支持角色；可选 `nbf`、`iat` 和 `name` 同样经过时间与字符校验。业务 API 和 SSE 必须认证，`/health`、`/ready` 和 `/metrics` 独立开放给受网络策略保护的探针与采集器。

| 变量 | 含义 | 默认值 |
|---|---|---|
| `CBW_AUTH_MODE` | `jwt` 或仅用于受控本机联调的 `trusted-headers` | `jwt` |
| `CBW_AUTH_ISSUER` | 令牌签发方精确值 | JWT 模式必填 |
| `CBW_AUTH_AUDIENCE` | 平台受众精确值 | JWT 模式必填 |
| `CBW_AUTH_JWKS_FILE` | 本地 JWKS JSON 绝对路径 | JWT 模式必填 |
| `CBW_AUTH_CLOCK_TOLERANCE_SECONDS` | 时钟容差，0–300 秒 | `30` |

JWKS 密钥必须包含唯一 `kid`，且为 `kty=RSA`、`alg=RS256`、`use=sig`。密钥轮换时先在本地文件并存新旧公钥，待旧令牌最长寿命结束后再移除旧密钥。私钥不得部署到本服务。

`trusted-headers` 模式仅在认证反向代理与 API 之间具备受保护网络边界时使用；直接暴露到用户网络会允许伪造身份。该模式要求 `x-principal-id` 和至少一个合法 `x-principal-roles`，中文 `x-principal-name` 需 UTF-8 百分号编码。无论哪种模式，令牌和身份头都不会进入结构化日志或指标。

## 生产前检查清单

- [ ] 仅开放必要端口；页面和 API 均通过反向代理、访问控制和 TLS 暴露。
- [ ] 生产 API 使用 `jwt`，本地 JWKS 权限最小化，未把私钥部署到本服务。
- [ ] 已配置 PostgreSQL/openGauss，迁移、备份、恢复、并发和主备切换已实测。
- [ ] 已完成 x86_64/ARM64、麒麟/UOS/openEuler 目标环境的离线安装和升级验收。
- [ ] 已生成 SBOM、许可证清单、漏洞扫描和回滚材料。
- [ ] 已验证工作簿大小、宏文件、外部链接、压缩包限制和敏感日志脱敏。
- [ ] 已确认 Oracle 文件仅进入只读兼容识别流程；未执行 VBA、未写回私有格式，未把候选映射当作已确认模型。
- [ ] 已取得 Oracle Chart Bins、SVG、逐试验输入/RNG 等黄金证据，或明确保留 parity 阻塞状态。
