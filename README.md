# Get-Image

轻量、开箱即用的零依赖 AI 生图前端应用，支持 **独立运行** 与 **sub2api iframe 嵌入** 两种使用方式。

参考 [sub2api-image-generator](https://github.com/gitstq/sub2api-image-generator) 的核心交互与协议设计，结合模块化前端架构重新梳理实现：无需构建工具即可直接部署运行，支持 OpenAI Images API 与 Responses API 双协议自动回退。

---

## 核心功能

| 功能 | 说明 |
| :--- | :--- |
| **文生图** | 输入提示词或点击灵感预设，支持 `Ctrl/Cmd + Enter` 快捷键生成 |
| **图生图** | 支持点击或拖拽上传最多 4 张参考图（PNG / JPG / WebP，单张上限 20MB），支持将生成结果一键发送到图生图 |
| **画面比例与分辨率档位** | 支持 `自动`、`1K`、`2K`、`4K` 档位与 `自动生成`、`1:1`、`16:9`、`4:3`、`3:4`、`9:16` 比例，并按模型能力自动适配尺寸（`SizeIntent`） |
| **批量并发生成** | 单次支持生成 1–5 张图片，实时展示已用时、SSE 阶段进度及部分失败容错 |
| **高级参数** | 支持质量档位（`auto` / `low` / `medium` / `high`）、背景模式（`auto` / `transparent` / `opaque`）、输出格式（`PNG` / `WebP` / `JPEG`）及自定义模型 ID |
| **本地历史记录** | 自动保存最近 30 条生成记录到浏览器 `localStorage`（仅保存生成元信息与图像，不存储 API Key），支持放大预览、下载、复用提示词与单条/全部清空 |
| **双模式与主题自适应** | 支持独立面板直连任意 OpenAI 兼容接口或嵌入 sub2api iframe；内置浅色 / 深色 / 跟随系统（含宿主主题同步）切换 |

---

## 快速开始

项目采用原生 ES Modules，无任何第三方运行时依赖。

### 方式一：使用 Node.js 启动（推荐）

需要 Node.js >= 18：

```bash
npm start
# 或指定端口：PORT=3000 node server.js
```

启动后访问 `http://127.0.0.1:8080`。

### 方式二：任意静态文件服务器

```bash
# Python 3
python3 -m http.server 8080

# 或使用 Node http-server
npx http-server -p 8080
```

> **提示**：由于页面使用了 `<script type="module">`，请通过本地 HTTP 服务或静态托管平台访问，不要直接通过 `file://` 协议打开。

---

## 配置方式

### 1. 独立使用（Standalone）

1. 打开页面后，点击右上角 **配置 API** 按钮（或在左侧点击 API 密钥选择框）。
2. 填写以下配置：
   - **API Base URL**：例如 `https://api.openai.com` 或你的中转服务地址（无需包含 `/v1`）。
   - **API Key**：OpenAI 或兼容接口密钥。密钥默认仅保存在当前标签页 `sessionStorage`，勾选「记住 API Key 到当前浏览器 localStorage」后可跨会话保留。
   - **接口协议**：
     - `自动`（默认）：优先调用 `/v1/responses` 流式工具接口，遇到 `404/405/501/503` 或不支持时自动回退至 `/v1/images/generations` 或 `/v1/images/edits`。
     - `仅 Images API`：直接调用 `/v1/images/generations` 与 `/v1/images/edits`。
     - `仅 Responses API`：仅调用 `/v1/responses`。
   - **Responses 调度模型**：默认为 `gpt-6.2-sol`，可根据中转服务支持情况调整。

### 2. 嵌入 sub2api（iframe 模式）

在 sub2api 后台配置嵌入页面地址，平台会通过 URL 查询参数传递认证与上下文信息：

| 参数 | 说明 |
| :--- | :--- |
| `token` | 用户认证令牌 |
| `src_host` | sub2api 服务根地址 |
| `user_id` | 用户 ID |
| `ui_mode` | 设为 `embedded` 启用嵌入式模式 |

页面加载时会自动请求 `{src_host}/api/v1/keys` 获取可用 API 密钥列表，并自动跟随宿主页面（或系统）的深色/浅色主题变化。

---

## 支持的模型

- `gpt-image-2`（默认推荐）
- `gpt-image-1.5`
- `gpt-image-1`
- `dall-e-3`
- `dall-e-2`
- 以及在模型下拉框选择 **自定义模型 ID...** 输入任意兼容模型名称

---

## 目录结构

```text
get-image/
├── index.html             # 页面主体、工作台布局与 API 配置弹窗
├── server.js              # 零依赖本地静态开发服务器
├── package.json           # 脚本与包元信息
├── assets/
│   └── logo.svg           # 应用矢量图标
├── styles/
│   └── main.css           # 响应式布局与浅色/深色主题样式
├── src/
│   ├── main.js            # 页面状态协调、事件绑定与生图编排
│   ├── config.js          # 常量、模型目录、比例预设与 URL 参数解析
│   ├── size-intent.js     # 分辨率/比例计算与模型尺寸降级适配
│   ├── api-client.js      # sub2api 接口、SSE 解析、双协议回退与并发控制
│   ├── storage.js         # 历史记录（含配额回收）与 API 配置存储管理
│   └── ui.js              # 安全 DOM 构造、Toast、确认弹窗、灯箱与主题同步
└── tests/
    ├── size-intent.test.js
    ├── api-client.test.js
    └── storage.test.js
```

---

## 本地校验与测试

运行语法检查与单元测试（使用 Node.js 内置 `node --test`）：

```bash
npm run check
# 或单独运行测试：
npm test
```

---

## License

MIT
