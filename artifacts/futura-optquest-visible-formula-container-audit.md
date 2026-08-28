# Futura with OptQuest 可见公式与容器审计

状态：**blocked**。本记录仅是只读结构与可见公式审计，不是 OptQuest 重放或兼容性声明。

## 来源绑定

- 工作簿：`C:\Program Files\Oracle\Crystal Ball\Examples\Futura with OptQuest.xlsx`
- SHA-256：`A07AC9F5F4C7DD6817065E2B05129F46148B1AFE47EA14CF86F91174F64B4481`
- 是否读取私有工作簿数据：false
- 是否执行 VBA：false
- 是否写回工作簿：false

## 计数

- 可见标准公式：26
- 缓存与重算一致：26
- 缓存与重算不一致：0
- 不可比较：0
- 私有数据块元数据计数：8
- 语义对象候选：5
- 相关性引用：1

## 可见公式审计

| 引用 | 公式 | 缓存值 | 自主重算值 | 结果 |
| --- | --- | ---: | ---: | --- |
| Model!C3 | `=C11*C4+C12` | 35 | 35 | matched |
| Model!C7 | `=C3*C4-C5` | 2500 | 2500 | matched |
| Model!J15 | `=$C$11*I15+$C$12` | 45 | 45 | matched |
| Model!J16 | `=$C$11*I16+$C$12` | 44 | 44 | matched |
| Model!J17 | `=$C$11*I17+$C$12` | 43 | 43 | matched |
| Model!J18 | `=$C$11*I18+$C$12` | 42 | 42 | matched |
| Model!J19 | `=$C$11*I19+$C$12` | 41 | 41 | matched |
| Model!J20 | `=$C$11*I20+$C$12` | 40 | 40 | matched |
| Model!J21 | `=$C$11*I21+$C$12` | 39 | 39 | matched |
| Model!J22 | `=$C$11*I22+$C$12` | 38 | 38 | matched |
| Model!J23 | `=$C$11*I23+$C$12` | 37 | 37 | matched |
| Model!J24 | `=$C$11*I24+$C$12` | 36 | 36 | matched |
| Model!J25 | `=$C$11*I25+$C$12` | 35 | 35 | matched |
| Model!J26 | `=$C$11*I26+$C$12` | 34 | 34 | matched |
| Model!J27 | `=$C$11*I27+$C$12` | 33 | 33 | matched |
| Model!J28 | `=$C$11*I28+$C$12` | 32 | 32 | matched |
| Model!J29 | `=$C$11*I29+$C$12` | 31 | 31 | matched |
| Model!J30 | `=$C$11*I30+$C$12` | 30 | 30 | matched |
| Model!J31 | `=$C$11*I31+$C$12` | 29 | 29 | matched |
| Model!J32 | `=$C$11*I32+$C$12` | 28 | 28 | matched |
| Model!J33 | `=$C$11*I33+$C$12` | 27 | 27 | matched |
| Model!J34 | `=$C$11*I34+$C$12` | 26 | 26 | matched |
| Model!J35 | `=$C$11*I35+$C$12` | 25 | 25 | matched |
| Model!M15 | `=C4` | 500 | 500 | matched |
| Model!N15 | `=C3` | 35 | 35 | matched |
| Model!O15 | `=C7` | 2500 | 2500 | matched |

## 明确缺失的 Oracle OptQuest 证据

- Oracle OptQuest 搜索算法和候选生成行为。
- Oracle OptQuest 停止条件、预算、收敛准则和随机化控制。
- Oracle OptQuest 对目标、约束和可行性的解释。
- Oracle OptQuest 最优解数值黄金结果。
- Oracle OptQuest Pareto 前沿数值黄金结果和并列决策规则。

本审计不读取或解释 `CB_DATA_`，不执行 VBA，不调用 Oracle，不生成可执行模型，也不声明与 OptQuest 一致。
