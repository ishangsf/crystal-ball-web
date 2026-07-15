# Crystal Ball Web 风险分析平台

对标 **Oracle Crystal Ball** 的 Web 端风险分析应用。提供蒙特卡洛模拟、预测分析、敏感性分析、优化求解等完整功能。

## 技术栈

| 层 | 技术 |
|---|------|
| 前端 | Vue3 + TypeScript + Vite + Pinia + Element Plus + ECharts |
| 后端 | Python FastAPI + numpy + scipy + asteval |
| 异步 | ThreadPoolExecutor + SSE 实时进度推送 |

## 快速启动

### 1. 启动后端

```bash
cd backend
pip install -r requirements.txt
PYTHONPATH=. python main.py
```

后端运行在 http://localhost:8000

### 2. 启动前端

```bash
cd frontend
npm install
npm run dev
```

前端运行在 http://localhost:5173

### 3. 登录

默认账号：`admin` / `admin123`

## 功能模块

### 建模工作台
- 轻量电子表格编辑器（5x5，支持扩展）
- 假设定义：22 种概率分布，动态参数配置，实时分布预览
- 预测定义：公式编辑器，单元格引用，安全求值
- 相关性矩阵：假设间相关系数设置（Iman-Conover 变换）

### 蒙特卡洛模拟
- 向量化 numpy 计算引擎（10,000 次模拟秒级完成）
- 异步任务管理 + SSE 实时进度
- 停止条件：固定次数 / 标准误差收敛 / 超时

### 结果分析（6 种图表）
- **预测图**：频率直方图 + 累积 S 曲线，可拖拽确定性区间
- **统计摘要**：均值/中位数/标准差/偏度/峰度/百分位
- **敏感度图**：Spearman 秩相关系数，按影响排序
- **龙卷风图**：±10% 变动影响分析
- **覆盖图**：多预测分布叠加对比
- **趋势图**：概率带（P5-P25-P50-P75-P95）

### OptQuest 优化器
- 目标定义（最大化/最小化）
- 决策变量 + 约束 + 概率需求
- scipy differential_evolution 全局搜索
- 收敛历史可视化

### 其他分析
- **2D 模拟**：区分不确定性/可变性变量，内外双循环
- **Bootstrap**：重采样统计量精度估计
- **分布拟合**：MLE 参数估计 + KS/AIC/BIC 排序

## API 端点

| 模块 | 端点 |
|------|------|
| 认证 | POST /auth/login, /auth/logout, GET /auth/me |
| 项目 | CRUD /projects, /projects/{id}/scenarios |
| 模型 | GET/PUT /projects/{id}/model, POST /validate |
| 模拟 | POST /simulate, GET /tasks/{id}, /tasks/{id}/stream(SSE) |
| 优化 | POST /optimize |
| 分析 | POST /analyze/sensitivity, /tornado, /2d-simulation, /bootstrap |
| 分布 | GET /distributions, POST /fit-distribution |

## 项目结构

```
crystal-ball-web/
├── backend/
│   ├── app/
│   │   ├── api/v1/          # REST API 路由
│   │   ├── engine/          # 核心计算引擎
│   │   ├── schemas/         # Pydantic 数据模型
│   │   ├── services/        # 业务服务层
│   │   ├── tasks/           # 异步任务管理
│   │   └── storage/         # JSON 文件存储
│   ├── data/                # 持久化数据
│   └── main.py
└── frontend/
    └── src/
        ├── views/           # 页面组件（12个）
        ├── stores/          # Pinia 状态管理（6个）
        ├── api/             # API 请求层（8个）
        ├── components/      # 公共组件
        ├── composables/     # 组合函数
        └── utils/           # 工具函数
```
