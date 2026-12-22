# 第二阶段 R09　补齐五个标准分布族

2026-12-17 · Windows x64 桌面端 · CAL-002 / ANA-001

[逐族清单](../artifacts/phase2-standard-20261217/coverage.md)依据 [Oracle Crystal Ball 分布参数表](https://docs.oracle.com/cd/E52437_01/en/crystal_ball_users_guide/apas07.html)核查。本轮将同名标准族从 16/21 增至 21/21，拟合候选从 14 增至 19。是非和离散均匀目前仅提供定义与仿真。分段均匀混合单列为自定义分布。原版参数、截断规则、候选排名和真实模型验证仍需补齐，R09 保持开放。

## 桌面使用与统计口径

可从分布库定义假设，也可在分布拟合第 2 步选择新候选。默认拟合候选仍为原有 8 种。若选择全部，需填写二项每组试验次数以及超几何的两项固定参数。拟合引擎版本为 0.2.4。含本轮新增分布的模型使用[开放模型规范 1.10.0](./CBW_FORMAT.md)。

| 分布 | 定义 | 本项目的拟合方法 |
|---|---|---|
| [几何](https://docs.oracle.com/cd/E52437_01/en/crystal_ball_users_guide/geometric_distribution.htm) | 从第 1 次起计，包含首次成功，概率范围为 [0.000001, 1] | 成功概率取样本均值的倒数。过滤前的计数须为正整数 |
| [超几何](https://docs.oracle.com/cd/E52437_01/en/crystal_ball_users_guide/hypergeometric_distribution.htm) | 从有限总体不放回抽取，返回抽中的成功个数 | 固定总体数量和抽取次数，在整数范围内最大化各组联合似然。并列时取较小值 |
| [帕累托](https://docs.oracle.com/cd/E52437_01/en/crystal_ball_users_guide/pareto_distribution.htm) | 位置是正下界。形状不大于 1 时仍可抽样，按期望值计算的分析会报错 | 下界取正样本最小值，形状为样本数除以各观测与下界之比的对数和 |
| [最大极值](https://docs.oracle.com/cd/E52437_01/en/crystal_ball_users_guide/maximum_extreme_value_distribution.htm) | Gumbel 最大值，以众数和尺度配置 | 矩法估计尺度，众数为样本均值减去欧拉常数与尺度的乘积 |
| [最小极值](https://docs.oracle.com/cd/E52437_01/en/crystal_ball_users_guide/minimum_extreme_value_distribution.htm) | Gumbel 最小值，与最大极值互为镜像 | 矩法估计尺度，众数为样本均值加上欧拉常数与尺度的乘积 |

[Oracle 超几何示例](https://docs.oracle.com/cd/E52437_01/en/crystal_ball_users_guide/apas04s09s01.html)中，总体 40 人，30 人符合条件，抽取 20 人。项目模型按成功个数、抽取次数、总体数量保存为 (30, 20, 40)。理论取值为 10 至 20，均值 15。拟合时每个观测代表从相同组成的总体重新抽一组，组内不放回。若固定参数无法解释保留样本，不产生该候选的拟合结果。

新候选暂不提供参数置信区间，K-S 距离用于探索性排序。离散检验的显著性未标定。几何及超几何暂不支持非零目标 Spearman 秩相关。极小形状的帕累托在极端右尾可能超出浮点范围，采样遇到非有限值会报错。

## 数值验收

[参照数据](../artifacts/phase2-standard-20261217/reference.json)含 25 组参数、每组 11 个分位，概率覆盖 10⁻¹² 至 1 − 10⁻¹²。使用 SciPy 1.18.1 生成参照，几何分位用 mpmath 1.4.1 的 80 位算术复核。超几何总体不超过 1000 时用整数二项系数直接求和，大总体则用 SciPy 的较小尾部核对相邻整数。原始分位另存于 scipyPpf。几何分布有两处与 SciPy 原始分位相差 1，均发生在分位概率 0.999999999999。成功概率为 0.000001 和 0.999999 时，分别按 80 位算术核验相邻整数的右尾，最小满足值为 27631030 和 3，SciPy 原始值为 27631029 和 2。

- 几何和超几何的 154 个整数分位全部符合参照。几何首次跳点 p = 0.25 的误差已修复，并测试了跳点及相邻浮点数。
- 连续族的 121 个分位最大归一化误差低于 2.55 × 10⁻¹⁴。帕累托按分位绝对值归一化，极值族按尺度与分位距众数距离中的较大者归一化。
- 275 点双尾最大绝对误差低于 3.89 × 10⁻¹⁵，概率质量或密度最大相对误差低于 6.07 × 10⁻¹⁴。以上只适用于本次参照点。

[抽样实测](../artifacts/phase2-standard-20261217/summary.json)每族以种子 713 做 50000 次蒙特卡洛抽样，再以种子 111 做 5000 次拉丁超立方抽样并拟合。

| 输入 | 理论均值 | 实测均值 | 拟合参数 | K-S 距离 |
|---|---:|---:|---|---:|
| 几何 (0.25) | 4 | 3.98076 | 0.24990 | 0.000263 |
| 超几何 (30, 20, 40) | 15 | 14.99834 | 30，另两项固定 | 0.000072 |
| 帕累托 (10, 3) | 15 | 14.94296 | 10.00057，2.99919 | 0.000388 |
| 最大极值 (3, 2) | 4.15443 | 4.14380 | 2.99772，2.00555 | 0.001029 |
| 最小极值 (3, 2) | 1.84557 | 1.84151 | 2.99957，1.99864 | 0.000385 |

## 工程验收与后续

[全量测试记录](../artifacts/phase2-standard-20261217/checks.json)显示 348 个文件、2091 项测试通过，用时 212.43 秒。构建、Lint 和 9 份部署清单校验通过。仍有部分构建分块超过 500 kB 的提示。

桌面交互通过 jsdom 检查选择候选、输入校验、曲线、参数回填和无限均值提示，未做真实浏览器截图验收。本机 HTTP 覆盖任务提交、工作进程计算、结果读取和参数篡改复核。[迁移记录](../artifacts/phase2-standard-20261217/migration.json)显示 22 种分布各 100 次重开比较，差异 0。比较对象是本项目合成模型保存前后的结果，未增加原版严格对标通过项或真实工作簿签认。

下一轮优先核对原版参数换算与边界，先处理指数的率与均值、二项参数次序、对数正态空间转换，再按固定输入比较原版分位、拟合统计量和候选排序。无法获得原版输出的项目保留待验状态。

## 复现

从仓库根目录执行。若直接使用现有参照文件，可跳过前三行。Python 依赖仅用于生成参照。

~~~powershell
python -m pip install --target tmp/r09-continuous/lib scipy==1.18.1 mpmath==1.4.1
$env:PYTHONPATH='tmp/r09-continuous/lib'
python scripts/standard-reference.py
pnpm exec tsx artifacts/phase2-standard-20261217/verify.mts
pnpm exec tsx artifacts/phase2-wizard-20261216/verify.mts > artifacts/phase2-standard-20261217/migration.json
pnpm exec tsx artifacts/phase2-standard-20261217/coverage.mts
pnpm exec vitest run --pool=forks --maxWorkers=3
pnpm run build
pnpm run lint
pnpm run check:deployment
~~~
