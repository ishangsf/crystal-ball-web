# Oracle Examples 逐示例对比清单

本清单区分 Oracle 参考运行证据与本产品逐项复验状态。参考证据只读、禁宏、固定种子；“已采集”不等于本产品已通过。

## 示例摘要

| 记录 | 文件 | 公式验证 | Crystal Ball 参考 | 本产品对比状态 |
|---|---|---|---|---|
| EX-CELL-PHONE-GFX-001 | Cell Phone.xlsx | matched | 已采集：EX-CELL-PHONE-MODEL-D15-1000-SEED-999-BELOW | 有差异 |
| EX-SALES-PROJECTION-GFX-002 | Sales Projection.xlsx | matched | 已采集：EX-SALES-PROJECTION-MODEL-F15-1000-SEED-999-BELOW | 待复验 |
| EX-ROI-GFX-003 | Return on Investment.xlsx | matched | 已采集：EX-RETURN-ON-INVESTMENT-ROI MODEL-D15-1000-SEED-999-BELOW | 待复验 |
| EX-INVENTORY-GFX-004 | Inventory System.xlsx | matched | 已采集：EX-INVENTORY-SYSTEM-MODEL-P6-1000-SEED-999-BELOW | 待复验 |
| EX-CRITICAL-PATH-GFX-004 | Critical Path.xlsx | matched | 已采集：EX-CRITICAL-PATH-MODEL-U4-1000-SEED-999-BELOW | 待复验 |
| EX-PREDICTOR-BAKERY-GFX-004 | CB Predictor Examples/Bakery.xlsx | matched | 未采集 | 未开始 |
| EX-PREDICTOR-SHAMPOO-GFX-002 | CB Predictor Examples/Shampoo Sales.xlsx | no-formulas | 未采集 | 未开始 |
| EX-PREDICTOR-TOLEDO-GFX-004 | CB Predictor Examples/Toledo Gas.xlsm | no-formulas | 未采集 | 未开始 |
| EX-FUTURA-OPTQUEST-GFX-005 | Futura with OptQuest.xlsx | matched | 未采集 | 未开始 |

## 复验规则

- 只有本产品真实导入、建模、运行产生的 SimulationResult 与同一参考输入完成数值、分箱、累积方向、Statistics/Percentiles、图形结构和谱系核对后，才能标记“已通过”。
- 参考运行已采集但产品 runId、图形结构断言、快照或差异原因未齐全时，状态保持“待复验”。
- 私有 Oracle 对象仍只读识别；无法可靠映射的分布参数不得猜测。

## 逐项记录

### EX-CELL-PHONE-GFX-001

参考证据：`artifacts/crystal-ball-reference-cell-phone.json`；evidenceId：`EX-CELL-PHONE-MODEL-D15-1000-SEED-999-BELOW`；Crystal Ball 11.1.4323.0；1000 次试验；种子 999；目标 Model!D15。

本产品真实运行：`artifacts/product-cell-phone-comparison.json`；状态 有差异；差异分类 ALG/STAT；runId `run-cbbe27710dfb9276-0001`；模型哈希 `fnv1a64:dcc3a7d672fc334b`；引擎/结果版本 0.2.0/1.1.0；1000 次试验；seed 999；0 个计算错误。逐试验首项差异 index 0，最大绝对差 25.605478175892692；公式精确比较 1000/1000，产品重复运行精确比较 1000/1000。GFX 结构化证据：`artifacts/cell-phone-gfx-evidence.json`。

- EX-CELL-PHONE-GFX-001-FREQUENCY：有差异；导出 Crystal Ball Chart Bins 与本产品同配置分箱 CSV/SVG，逐箱比较后补充差异证据。
- EX-CELL-PHONE-GFX-001-PROBABILITY：有差异；用相同试验配置采集概率 SVG 结构断言和游标读数，标记已解释的 BIN/RENDER 差异。
- EX-CELL-PHONE-GFX-003-STATISTICS：有差异；导出参考 Statistics 表并与本产品表格逐字段比较，固定输入重复两次。
- EX-CELL-PHONE-GFX-003-PERCENTILES：有差异；按参考偏好分别导出 Above/Below 百分位结果，验证方向和插值口径。

### EX-SALES-PROJECTION-GFX-002

参考证据：`artifacts/crystal-ball-reference-sales-projection.json`；evidenceId：`EX-SALES-PROJECTION-MODEL-F15-1000-SEED-999-BELOW`；Crystal Ball 11.1.4323.0；1000 次试验；种子 999；目标 Model!F15。

- EX-SALES-PROJECTION-GFX-001-FREQUENCY：待复验；同配置导出两端当前/完整范围 Chart Bins，比较边界、宽度、频数、尾部和显示试验数。
- EX-SALES-PROJECTION-GFX-002-CUMULATIVE：待复验；采集参考/产品 CDF SVG 点列，逐点核验方向、端点和游标。
- EX-SALES-PROJECTION-GFX-002-REVERSE：待复验；固定同一输入复验反向 CDF，确认方向、标签和尾部读数。
- EX-SALES-PROJECTION-GFX-003-STATISTICS：待复验；逐字段比对参考 CSV 与产品 1.1.0 Statistics 表，固定输入重复两次。
- EX-SALES-PROJECTION-GFX-003-PERCENTILES：待复验；按 Crystal Ball 偏好导出 P10/P50/P90，核对方向与格式化精度。

### EX-ROI-GFX-003

参考证据：`artifacts/crystal-ball-reference-roi-irr.json`；evidenceId：`EX-RETURN-ON-INVESTMENT-ROI MODEL-D15-1000-SEED-999-BELOW`；Crystal Ball 11.1.4323.0；1000 次试验；种子 999；目标 ROI Model!D15。

- EX-ROI-GFX-002-DIRECTION：待复验；在两种百分位方向下导出参考与产品曲线/尾部摘要，记录 DIR 差异。
- EX-ROI-GFX-003-STATISTICS：待复验；导出参考表和产品提取结果，核对字段顺序、数值精度和谱系。

### EX-INVENTORY-GFX-004

参考证据：`artifacts/crystal-ball-reference-inventory-weeks.json`；evidenceId：`EX-INVENTORY-SYSTEM-MODEL-P6-1000-SEED-999-BELOW`；Crystal Ball 11.1.4323.0；1000 次试验；种子 999；目标 Model!P6。

- EX-INVENTORY-GFX-001-BINS：待复验；固定库存模型与抽样配置导出 Chart Bins，逐箱比较并保存快照。
- EX-INVENTORY-GFX-004-TREND：待复验；以真实期间序列运行 Trend，逐期间导出中位数带点列并核对缺失期间。

### EX-CRITICAL-PATH-GFX-004

参考证据：`artifacts/crystal-ball-reference-critical-path-start-fs.json`；evidenceId：`EX-CRITICAL-PATH-MODEL-U4-1000-SEED-999-BELOW`；Crystal Ball 11.1.4323.0；1000 次试验；种子 999；目标 Model!U4。

- EX-CRITICAL-PATH-GFX-004-TREND：待复验；用同一关键路径输入和种子运行两端，导出期间级 Trend 数据、SVG 点列和快照。

### EX-PREDICTOR-BAKERY-GFX-004

参考运行尚未采集。

- EX-PREDICTOR-BAKERY-GFX-004-TREND：未开始；在 Predictor 中记录方法/窗口/置信度，导出预测区间与产品 Trend 结构，重复两次复验。

### EX-PREDICTOR-SHAMPOO-GFX-002

参考运行尚未采集。

- EX-PREDICTOR-SHAMPOO-GFX-002-CUMULATIVE：未开始；确认 Predictor 输入区域与单位，导出双方向曲线和端点读数后比较。
- EX-PREDICTOR-SHAMPOO-GFX-003-PERCENTILES：未开始；导出参考 Percentiles 和产品表，固定预测方法与窗口后重复两次。

### EX-PREDICTOR-TOLEDO-GFX-004

参考运行尚未采集。

- EX-PREDICTOR-TOLEDO-GFX-004-TREND：未开始；在不执行宏的前提下先人工确认输入区域，再记录 Predictor 参考和产品 runId、区间带快照。
- EX-PREDICTOR-TOLEDO-GFX-005-LINEAGE：未开始；分别验证空结果、错误、取消、重置和成功路径，保存同一 runId 谱系证据后复验。

### EX-FUTURA-OPTQUEST-GFX-005

参考运行尚未采集。

- EX-FUTURA-OPTQUEST-GFX-005-EMPTY：未开始；验证无结果时入口禁用、空状态和错误提示；只有真实 OptQuest 运行与双次复验完成后才可更新状态。

机器可读完整记录见 oracle-examples-comparison.json。
