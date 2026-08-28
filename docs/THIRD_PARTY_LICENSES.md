# 第三方许可证白名单与审查基线

## 原则

1. 计算、许可校验和运行均不得依赖商业 SaaS、Oracle 运行时或公网授权服务。
2. 生产依赖、构建依赖、容器基础镜像和系统包都必须进入 SBOM 与 NOTICE。
3. 锁文件变化必须重新运行许可证和漏洞扫描；许可证未知时发布门禁直接失败。
4. 本清单是工程准入规则，不替代正式法律意见。

## 许可证策略

| 等级 | 许可证 | 处置 |
|---|---|---|
| 自动准入 | MIT、MIT-0、Apache-2.0、BSD-2-Clause、BSD-3-Clause、0BSD、ISC、Zlib、BlueOak-1.0.0、CC0-1.0、OFL-1.1 | 保留版权/许可证文本，生成 NOTICE；OFL 字体同时交付许可证与字体版权声明 |
| 条件准入 | MPL-2.0、LGPL-2.1-or-later | 法务确认分发方式、修改文件源码义务和动态链接边界后方可发布 |
| 人工评审 | 双重许可、带附加条款、数据库连接器专用许可 | 明确选用许可、使用方式和交付物后决定 |
| 禁止 | AGPL、SSPL、Commons Clause、商业专有许可、限制竞争用途的源代码许可、未知或无许可 | 不得进入代码、镜像、离线包或构建链 |

GPL/LGPL 组件若因国产操作系统基础环境不可避免，必须由法务、交付和客户共同确认隔离与源代码义务，不能依据本表自动放行。

## 当前锁文件审计

审计日期：2026-08-27。命令：`pnpm licenses list --json`。当前共识别 350 个包记录：

| 许可证 | 包记录数 | 策略 |
|---|---:|---|
| MIT | 253 | 自动准入 |
| MIT-0 | 2 | 自动准入 |
| Apache-2.0 | 43 | 自动准入；包含 `sharp@0.35.3` 与 `detect-libc` |
| Apache-2.0 AND LGPL-3.0-or-later | 1 | 条件准入；当前为 Windows 平台二进制 `@img/sharp-win32-x64`，须审查动态链接边界及分发义务 |
| BSD-2-Clause | 8 | 自动准入 |
| BSD-3-Clause | 14 | 自动准入 |
| ISC | 20 | 自动准入 |
| BlueOak-1.0.0 | 2 | 自动准入 |
| CC0-1.0 | 1 | 自动准入 |
| OFL-1.1 | 1 | 自动准入；随字体交付许可文本 |
| MIT AND Zlib | 1 | 自动准入；分别保留两种许可文本 |
| 0BSD | 1 | 自动准入 |
| MPL-2.0 | 2 | 条件准入；当前为 `lightningcss` 及其 Windows 二进制包 |
| Unknown | 1 | `@univerjs/telemetry@0.25.1` 的发布包遗漏 `license` 元数据；包内源码逐文件声明 Apache-2.0，且仅导出本地服务标识。按 Apache-2.0 条件记录，NOTICE 仍需显式列出 |

当前直接运行/构建依赖抽查：

| 包 | 锁定版本 | 许可证 | 用途 |
|---|---:|---|---|
| `fflate` | 0.8.3 | MIT | OOXML ZIP 读写 |
| `lucide-react` | 1.30.0 | ISC | 本地图标组件 |
| `react` / `react-dom` | 19.2.8 | MIT | 客户端界面 |
| `vite` | 8.2.1 | MIT | 构建与开发服务器 |
| `tsx` | 4.23.12 | MIT | TypeScript 服务启动 |
| `typescript` | 6.0.3 | Apache-2.0 | 类型检查 |
| `eslint` | 10.8.1 | MIT | 代码检查 |
| `vitest` | 4.1.10 | MIT | 自动化测试 |
| `jsdom` | 30.0.1 | MIT | 界面测试环境 |
| `sharp` | 0.35.3 | Apache-2.0 | 仅用于开发期证据 SVG/PNG 栅格化；不进入生产浏览器或计算包 |
| `pg` | 8.23.0 | MIT | PostgreSQL/openGauss 网络协议驱动 |
| `pdf-lib` | 1.17.1 | MIT | 离线 PDF 页面、表格和元数据生成 |
| `@pdf-lib/fontkit` | 1.1.1 | MIT | PDF 中文字体子集和 OpenType 字形嵌入 |
| `@embedpdf/fonts-sc` | 1.0.0 | OFL-1.1 | 随应用分发的 Noto Sans Hans 简体中文字体 |
| `@univerjs/core` | 0.25.1 | Apache-2.0 | 唯一工作表渲染器核心；不负责模型计算与公式真值 |
| `@univerjs/preset-sheets-core` | 0.25.1 | Apache-2.0 | 默认加载的工作表基础交互与画布渲染 |

Univer 接入禁止使用 `@univerjs/presets` 聚合包和任何 `@univerjs-pro/*` 包。聚合包会把商业模块带入依赖图，即使运行时未调用也不满足本项目的离线许可证白名单；锁文件门禁必须断言不存在 `@univerjs-pro/`。

`@univerjs/telemetry@0.25.1` 是 `@univerjs/sheets-ui` 的传递依赖，不包含遥测上报实现或远程端点；当前包只声明 `ITelemetryService` 接口。由于其 `package.json` 缺少 `license` 字段，扫描器显示 Unknown，准入证据以同版本发布包源码中的 Apache-2.0 版权头和上游 `dream-num/univer` 仓库为准。若后续版本补齐元数据，应优先升级并移除此例外记录。

`sharp@0.35.3` 仅服务于离线开发证据渲染，产品浏览器包和生产计算包不得包含或运行它。精确扫描已确认 `sharp` 与 `detect-libc` 为 Apache-2.0，Windows 平台二进制 `@img/sharp-win32-x64` 为 `Apache-2.0 AND LGPL-3.0-or-later`，必须按条件准入处理。即使该链路仅用于开发证据，发布或构建材料仍须生成锁定平台的 SBOM/NOTICE，并由法务审查 LGPL 动态链接边界、替换机制及分发义务；不得因其不进入生产运行时而跳过审查。

## 发布门禁

- 从锁文件和最终镜像分别生成 CycloneDX 或 SPDX SBOM。
- 对比本白名单，未知、禁止或新增条件准入项必须有审批记录。
- 生成包含包名、版本、许可证文本和来源的 NOTICE。
- 运行高严重性漏洞扫描；高/严重漏洞必须修复或取得有期限的风险豁免。
- 离线包不得下载公网字体、CDN 脚本或在运行时访问许可证服务器。
