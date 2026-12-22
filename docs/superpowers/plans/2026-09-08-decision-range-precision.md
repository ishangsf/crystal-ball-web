# ANA-003A / ANA-004 决策范围精度修复

状态：ACCEPTED_WITH_RISKS（产品数值修复通过；Oracle 对标仍进行中）。

主验收路径贡献：用户配置决策范围后，逐组合重算必须使用不同且未被人为舍入的决策值。此函数同时用于决策表输入和 legacy 优化网格恢复验证。

## 已修复

- 删除小于 1e-12 清零和 14 位有效数字舍入，保留 binary64 输入精度。
- 上界对齐改为步数接近整数时的机器精度容差；不再以变量量级的大容差替换末值。
- 相邻取值因机器精度重合、溢出或越界时明确失败，禁止产生重复组合。
- 保留 10,000 个单变量取值上限。

四项新增回归在旧代码上全部失败，修复后通过。覆盖极小值传入 evaluator、大数相邻整数、单值区间、0.1 小数步长、非整步长上界和无法表示的步长。

## 验证

- `pnpm exec vitest run tests/decision-table.test.ts tests/optimization.test.ts tests/app.test.tsx`：3 文件、55 测试通过。
- `pnpm exec vitest run tests/open-model-optimization-restore-ui.test.tsx tests/ana-004-optimization-ui-gap.test.tsx`：2 文件、9 测试通过。
- ESLint（变更代码和测试）、客户端 TypeScript、`pnpm build`、变更文件 `git diff --check` 通过。构建保留大 chunk 提示。

## 未完成主线

本次没有采集新的 Oracle 黄金，不能据此声明 Crystal Ball 数值或图形一致性。下一项继续核对 ANA-003A 决策表在服务端模式下的执行归属及保存重开合同：当前入口仍同步调用浏览器 evaluator；要提供服务端执行，需要贯通任务、结果、取消、进度及谱系合同。公开 RNG/相关性、自动 Predictor optimizer 和像素黄金缺口继续以功能矩阵中的阻塞记录为准。
