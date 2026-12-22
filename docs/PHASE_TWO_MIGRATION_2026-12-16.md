# 第二阶段 R11 · 旧工作簿迁移复核

2026-12-16　Windows x64 桌面环境　[整改计划](./REMEDIATION_PLAN_2026-12-14.md) · [台账](../artifacts/review-20261214/remediation.csv) · [操作手册](./USER_MANUAL_CN.md)

**37 本原件均未改动。24 本通过可见公式预检，13 本阻断。真实业务签认和正式迁移均为 0 本。** 样本来自本机示例目录及其 CB Predictor Examples 子目录，仅扫描 .xlsx 文件。样本含说明文件和纯数据表，不能用 24/37 估计客户模型的成功迁移率。

## 哪些文件可继续

[逐本复核清单](../artifacts/phase2-migration-20261216/review.csv)列出文件、可见工作表、公式数、缓存差异、复核事项及原件 SHA-256。[机器可读记录](../artifacts/phase2-migration-20261216/inventory.json)保留方法适用范围内的诊断和回放结果。

| 代表样本 | 本次核对 | 处置 |
|---|---|---|
| [Cell Phone](../artifacts/phase2-migration-20261216/cell-phone-preview.json) | 单张计算表另附说明页。4 个公式与原缓存、重开结果一致。公开试验输入回放 1,000 行全部一致 | [待确认对象样例](../artifacts/phase2-20261215/cell-phone-review.example.json)仍保留未签认标记。核对分布参数、预测单位、对象完整性和相关性后再用 |
| [Multi-Zone Reserves](../artifacts/phase2-migration-20261216/multi-zone-preview.json) | 多表及相关矩阵。Model 的隐藏列有 28 个带值单元格，其中 24 个含公式。上轮统计的 31 个公式含这些隐藏公式，本轮仅检查 7 个可见公式 | 阻断。须在副本中明确处理隐藏列及其依赖，再核对假设标识和目标秩相关。不能从矩阵位置推定映射 |
| [Piston Displacement](../artifacts/phase2-migration-20261216/piston-preview.json) | 共 114 个可见公式。普通求值因 IFERROR 未报错，静态检查定位 Model!E25、Model!H34 两处不支持的插件调用 | 阻断。需要有公开定义、经确认的等价计算方式。不得使用异常分支默认值或缓存代替 |
| Workforce with Queuing | 迭代设置、隐藏数据和不支持函数并存 | 阻断。不能将依赖传播的错误数当作独立根因数 |
| Examples Guide、Shampoo Sales | 缺少可作为预测的数值公式 | 当前迁移要求至少一个假设和一个预测。纯数据可走普通数据导入流程 |

## 数值证据与限制

- 24 本可复核文件先以空对象、空分布、空相关性创建内存中的开放工作簿，再通过标准读取器重开。1,860 个可见公式前后全部一致。没有创建生产模型或使用未经确认的分布发起随机抽样。
- 1,854 处与 Excel 缓存相同。[6 处差异](../artifacts/phase2-migration-20261216/cache-differences.csv)来自 DCF Analysis 和 Return on Investment，最大绝对差为 4.656612873077393 × 10⁻¹⁰。差异按实际值列示，未按显示精度抹平。Excel 缓存不能单独证明公式正确。
- 固定已有公开导出和原工作簿的 SHA-256。重开后按公开试验行替换可见输入，调用通用公式引擎重算。Cell Phone 一组、Sales Projection 两组各 1,000 行，预测逐值严格相等 3,000/3,000。后两组为重复导出，不能计作独立随机样本。该检查只覆盖相同输入下的预测公式，不验证独立随机流、分布或相关矩阵。
- [合成跨表源文件](../artifacts/phase2-migration-20261216/synthetic.xlsx)与[测试清单](../artifacts/phase2-migration-20261216/synthetic-review.json)包含两个假设、一个预测和一对目标秩相关。旧缓存 999 重新计算为 3。[开放模型](../artifacts/phase2-migration-20261216/synthetic.cbw.json)经过两次各 100 次、种子 999 的模拟，假设和预测序列一致。落盘后重新读取并核对文件字节，见[转换回执](../artifacts/phase2-migration-20261216/synthetic-receipt.json)。再次写入同路径被拒，旧结果未变。未签认的 Cell Phone 清单未生成文件。

## 改动与复现

[可见工作簿读取](../src/io/standardXlsx.ts)排除私有表、隐藏工作表、标为隐藏的行列、私有及隐藏定义名称，迁移不携带图表和媒体。其他隐藏表或非空隐藏行列会阻断转换。该规则只覆盖已解析的 OOXML 可见性标记，不推断所有格式造成的视觉隐藏效果。[公式检查](../src/model/formulaEngine.ts)在迁移时检查展开后的公式树，包括未执行分支。普通公式计算保留原有条件求值。新增可迁移函数时须同步更新支持清单。

[预检模块](../src/import/migrationPreview.ts)区分缓存缺失和空文本，输出工作表、地址、缓存值、重算值和重开值。[确认与转换模块](../src/import/visibleMigration.ts)继续要求源文件哈希、逐项确认、完整性与相关性确认。复核人字段为人工记录，不具备电子签名认证能力。

在项目根目录运行以下命令。扫描输出目录应为空，已有同名证据文件不会被覆盖。

```powershell
pnpm exec tsx scripts/verify-visible-migration.ts "C:/Program Files/Oracle/Crystal Ball/Examples" "tmp/r11-recheck"
pnpm exec vitest run tests/phase-two-migration.test.ts tests/visible-migration-preflight.test.ts
pnpm exec vitest run --maxWorkers=3
```

[验证汇总](../artifacts/phase2-migration-20261216/checks.json)记录 343 个测试文件、2,040 项测试全部通过，其中 13 项位于两个专项测试文件。脚本类型检查、静态检查、构建和 9 份部署清单验证通过。构建仍提示部分资源包超过 500 kB。

**退出条件尚缺**　尚无经用户签认的真实单表和多表相关模型完成转换及业务结果比对。本批记录针对命令行工具，后续已增加[桌面逐项复核向导](./PHASE_TWO_WIZARD_2026-12-16.md)。后续需在授权的工作簿副本上完成映射签认、差异处置和独立复核。
