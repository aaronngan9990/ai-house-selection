# AI选房系统

基于原始 `A小区`、`B小区`、`rules` 数据目录的 Node.js 基础骨架。

## 当前能力

- 读取两个小区的房源主数据、景观说明、总平面图、户型图
- 读取视野映射、西晒规则、噪音映射
- 按面积模块筛选房源
- 支持筛选：
  - 无西晒（过滤中等西晒、严重西晒）
  - 景观好（过滤中遮挡、严重遮挡）
  - 噪音：`内园` / `沿街（边缘）`
- 输出推荐楼栋列表和总平面图
- 支持多选楼栋后再选择楼层
- 展示房源、户型图和自动生成说明

## 目录

```text
AI选房系统/
├─ A小区/
├─ B小区/
├─ rules/
├─ public/
└─ src/
```

## 启动

```bash
npm start
```

默认地址：

```text
http://localhost:3000
```

## 接口

- `GET /api/summary`
- `POST /api/recommend-buildings`
- `POST /api/floors`
- `POST /api/houses`

## 说明

- 当前版本不做评分、不做排序，只做过滤和推荐楼栋输出。
- 图片直接映射原始目录，页面访问路径兼容 `/{小区}/images/总平面图/...` 和 `/{小区}/images/户型图/...`。
- 户型图已改为字段映射匹配，兼容文件名中的空格、双 `.jpg`，以及少量数据与图片命名不完全一致的情况。

## Render 部署

项目已补好 Render 所需的基础配置：

- 显式监听 `0.0.0.0`
- 已提供 [render.yaml](/D:/codex/project/AI选房系统/render.yaml)

部署步骤：

1. 把整个项目上传到 GitHub 仓库
2. 登录 [Render](https://render.com/)
3. 点击 `New +` -> `Blueprint`
4. 连接你的 GitHub，并选择这个仓库
5. Render 会自动识别 `render.yaml`
6. 点击创建并等待部署完成
7. 部署成功后会得到一个 `onrender.com` 公网链接

如果你不想用 Blueprint，也可以在 Render 手动创建 `Web Service`：

- Runtime: `Node`
- Build Command: `npm install`
- Start Command: `npm start`
