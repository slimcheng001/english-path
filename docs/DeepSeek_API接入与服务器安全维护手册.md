# DeepSeek API 接入与服务器安全维护手册

> 适用项目：English Path  
> 当前架构目标：GitHub Pages 静态前端 + 阿里云 ECS 后端 + DeepSeek API  
> 状态：配置说明，**不代表服务器已经部署或接口已经可用**。

## 1. 先分清楚两个 API 地址

### A. DeepSeek 官方 API（后端调用）

- Base URL：`https://api.deepseek.com`
- Chat Completions：`POST https://api.deepseek.com/chat/completions`
- 鉴权：请求头 `Authorization: Bearer 你的_DEEPSEEK_API_KEY`
- 当前官方文档列出的模型：`deepseek-flash`、`deepseek-v4-pro`。以 DeepSeek 控制台和官方文档实时可用列表为准。

官方资料：
- 快速开始：https://api-docs.deepseek.com/
- Chat Completions：https://api-docs.deepseek.com/api/create-chat-completion/

### B. English Path 自己的 API（浏览器调用）

建议统一使用以下自有接口：

`POST https://你的后端域名/api/ai/chat`

如果暂时没有域名，测试时可使用：

`POST http://你的阿里云公网IP:3000/api/ai/chat`

正式上线必须改为 HTTPS 域名。浏览器只请求 English Path 自己的后端，**绝不能直接请求 DeepSeek 并把 API Key 写在网页代码里**。

建议请求体：

```json
{
  "message": "Please explain this sentence.",
  "context": {
    "lessonId": "EP-S1-W01-D01",
    "task": "sentence_explanation"
  }
}
```

建议成功响应：

```json
{
  "ok": true,
  "reply": "模型生成的回答",
  "model": "deepseek-flash"
}
```

以上是建议的项目接口约定；服务器完成部署前，它还不是一个已经存在的可访问地址。

## 2. 请求链路

```text
手机/电脑浏览器
      |
      | POST /api/ai/chat（只发送学习问题，不含 DeepSeek Key）
      v
English Path 后端（阿里云 ECS）
      |
      | 从服务器环境变量读取 DEEPSEEK_API_KEY
      | Authorization: Bearer ...
      v
DeepSeek 官方 API
      |
      v
后端整理结果并返回浏览器
```

## 3. 服务器环境变量

在服务器上设置以下环境变量，不要写入前端文件、GitHub 仓库、README、截图或聊天记录：

- `DEEPSEEK_API_KEY`：DeepSeek API Key
- `PORT`：后端监听端口，例如 `3000`
- `ALLOWED_ORIGIN`：前端正式网址，例如 `https://你的用户名.github.io`
- `AI_MODEL`：例如 `deepseek-flash`

如果使用 systemd 管理服务，环境变量可放在仅 root 可读的独立配置文件中，例如 `/etc/english-path/english-path.env`，并设置严格权限：

```bash
sudo mkdir -p /etc/english-path
sudo chmod 700 /etc/english-path
sudo touch /etc/english-path/english-path.env
sudo chmod 600 /etc/english-path/english-path.env
sudo chown root:root /etc/english-path/english-path.env
```

文件内容格式示例（把占位值替换成自己的值；不要把真实 Key 发给任何人）：

```bash
DEEPSEEK_API_KEY=替换成你自己的密钥
PORT=3000
ALLOWED_ORIGIN=https://你的用户名.github.io
AI_MODEL=deepseek-flash
```

不要在命令行历史、代码仓库或公开日志中回显密钥。若密钥曾经误传到 GitHub，即使后来删除文件，也应立即在 DeepSeek 控制台撤销旧 Key 并创建新 Key。

## 4. 后端最小实现参考（Node.js + Express）

这是接口逻辑示例，不是已部署程序。先在受支持的 Linux 系统和受支持的 Node.js LTS 版本上测试；不要把 CentOS 7 当作长期公网生产系统。

安装依赖：

```bash
npm init -y
npm install express cors express-rate-limit helmet openai dotenv
```

创建 `server.js`：

```js
require("dotenv").config();

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const OpenAI = require("openai");

const app = express();
const port = Number(process.env.PORT || 3000);
const allowedOrigin = process.env.ALLOWED_ORIGIN;
const model = process.env.AI_MODEL || "deepseek-flash";

if (!process.env.DEEPSEEK_API_KEY) {
  throw new Error("Missing DEEPSEEK_API_KEY");
}
if (!allowedOrigin) {
  throw new Error("Missing ALLOWED_ORIGIN");
}

const deepseek = new OpenAI({
  apiKey: process.env.DEEPSEEK_API_KEY,
  baseURL: "https://api.deepseek.com"
});

app.use(helmet());
app.use(cors({
  origin: allowedOrigin,
  methods: ["POST", "GET"],
  allowedHeaders: ["Content-Type"]
}));
app.use(express.json({ limit: "20kb" }));

const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false
});

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "english-path-api" });
});

app.post("/api/ai/chat", aiLimiter, async (req, res) => {
  try {
    const message = typeof req.body?.message === "string"
      ? req.body.message.trim()
      : "";

    if (!message || message.length > 4000) {
      return res.status(400).json({
        ok: false,
        error: "message_required_or_too_long"
      });
    }

    const result = await deepseek.chat.completions.create({
      model,
      messages: [
        {
          role: "system",
          content: "You are the English Path English tutor. Explain clearly, teach before testing, and adapt to the learner's level."
        },
        { role: "user", content: message }
      ],
      max_tokens: 2000,
      stream: false
    });

    res.json({
      ok: true,
      reply: result.choices?.[0]?.message?.content || "",
      model: result.model || model
    });
  } catch (error) {
    // 不向浏览器返回密钥、完整请求头或供应商内部错误。
    console.error("AI request failed:", error?.status || "unknown_status");
    res.status(502).json({
      ok: false,
      error: "ai_service_temporarily_unavailable"
    });
  }
});

app.listen(port, "127.0.0.1", () => {
  console.log(`English Path API listening on 127.0.0.1:${port}`);
});
```

注意：
1. 生产环境建议由 Nginx 反向代理到本机 `127.0.0.1:3000`，不要把 Node 端口直接暴露给公网。
2. CORS 只限制浏览器跨域读取，**不是身份认证，也不能阻止脚本或其他客户端直接调用 API**。
3. 上面的 IP 限流是最小防护。正式开放给多人前，应增加登录/会话或其他服务端身份验证、按用户限额、每日总预算上限和异常流量告警。
4. 不要把用户密码、Google/其他账号凭据、API Key 放入模型提示词或日志。
5. 示例没有接入 GitHub 自动读写课程文件。课程生成/写回仓库应作为单独的受控管理功能，不能让普通网页访客拥有仓库写权限。

## 5. 阿里云安全组建议

初始测试和正式部署都遵循最小开放原则：

| 端口 | 用途 | 建议 |
|---|---|---|
| 22/TCP | SSH 远程管理 | 只允许自己的固定管理 IP；不要长期对所有 IP 开放 |
| 80/TCP | HTTP/证书验证与跳转 | 配置 HTTPS 后仅用于跳转或证书验证 |
| 443/TCP | HTTPS 网站/API | 正式对外开放 |
| 3000/TCP | Node 后端 | 不对公网开放；只监听 127.0.0.1，由 Nginx 转发 |

不要为了“测试方便”把数据库、Redis、Node 调试端口或管理面板开放给所有公网 IP。阿里云官方建议安全组按白名单思路配置，只开放业务确实需要的端口，并限制 SSH 来源地址。

官方资料：
- ECS 安全组：https://www.alibabacloud.com/help/en/ecs/user-guide/start-using-security-groups
- ECS 安全最佳实践：https://www.alibabacloud.com/help/en/ecs/user-guide/best-security-practices

## 6. API Key 和 GitHub 的保护规则

- DeepSeek Key 只放服务器环境变量/受限权限的配置文件。
- GitHub 仓库只放示例配置，例如 `.env.example`，内容必须是空值或占位符。
- 将 `.env`、日志、备份中的密钥文件加入 `.gitignore`。
- GitHub Token 若以后用于自动读取/写入课程，只授予目标仓库所需的最小权限，优先细粒度 Token；只放服务器端。
- 开启 GitHub 账号双重验证；不要把 Token 放到网页 JavaScript。
- 前端代码、浏览器开发者工具、网络请求中都不应出现 DeepSeek Key。
- 不要把服务器 SSH 私钥、密码、数据库密码、用户个人学习记录上传到公开仓库。

建议 `.gitignore` 至少包含：

```gitignore
.env
.env.*
!.env.example
*.log
secrets/
backups/
```

## 7. 日常保护与维护

### 每次发布前
- 先在测试环境验证，再发布正式版本。
- 检查 Git diff，确认没有 Key、Token、密码、真实用户数据。
- 备份当前可用版本和课程文件。
- 修改 API 路由、模型或提示词后做一次完整请求测试。

### 每周
- 查看 DeepSeek 用量、余额、调用错误和异常峰值。
- 查看服务器 CPU、内存、磁盘、进程状态和应用错误日志。
- 检查是否有异常来源持续调用接口。
- 检查 GitHub 是否出现意外提交的密钥。

### 每月
- 安装受支持系统的安全更新；检查 Node.js 和依赖包更新。
- 检查阿里云安全组，删除临时开放的端口和不再使用的规则。
- 验证备份能否恢复，而不只是确认备份文件存在。
- 检查 API Key、GitHub Token 是否仍然必要；不再需要的立即撤销。
- 查看费用和调用预算，设置可用的余额/用量提醒。

### 发生泄露或异常费用时
1. 立即在 DeepSeek 控制台撤销泄露的 API Key，重新生成新 Key。
2. 若 GitHub Token 泄露，在 GitHub 撤销 Token；检查仓库提交历史和 Actions/日志。
3. 检查服务器登录记录、进程、计划任务和异常文件。
4. 更新服务器环境变量并重启服务。
5. 查看 DeepSeek 用量与账单，必要时暂停 API 服务。
6. 不要只删除 GitHub 文件；已经泄露的密钥必须撤销轮换。

## 8. CentOS 7 特别提醒

你之前说服务器是 CentOS 7。CentOS 7 已结束常规维护，不适合继续作为长期暴露公网的正式服务系统。即使当前只是试验，也不要在上面存放长期有效的高权限密钥或用户敏感数据。准备正式开放前，建议迁移到仍受安全更新支持的系统（例如阿里云 Linux 发行版或受支持的 Ubuntu LTS），并重新测试 Node.js、Nginx 和依赖兼容性。

## 9. 配置完成后的验收清单

- [ ] DeepSeek Key 已创建，并且只保存在服务器。
- [ ] GitHub 仓库和前端源码中没有任何真实 Key/Token。
- [ ] 后端 `/health` 能正常返回。
- [ ] 后端 `POST /api/ai/chat` 能收到问题并返回回答。
- [ ] 浏览器 Network 面板中看不到 DeepSeek Key。
- [ ] 其他来源的跨域请求被拒绝（但仍需服务端身份验证和限流）。
- [ ] 3000 端口没有对公网开放。
- [ ] SSH 只允许可信管理 IP。
- [ ] 正式域名已启用 HTTPS。
- [ ] 已配置限流、调用预算和异常日志。
- [ ] 已完成一次备份恢复测试。

## 10. 推荐配置顺序

1. 先确定服务器系统迁移方案；CentOS 7 不作为长期正式环境。
2. 准备域名、HTTPS 和 Nginx。
3. 部署 Node.js 后端，配置环境变量。
4. 在服务器本机测试 `/health` 和 `/api/ai/chat`。
5. 在 GitHub Pages 前端配置后端 API 地址（只能是自有后端地址）。
6. 检查浏览器请求，确认没有泄露 DeepSeek Key。
7. 增加登录/会话、用户级限额和每日总预算后，再向更多用户开放。

**重要：** 这份手册提供的是接口约定和配置样例。当前仓库的静态前端尚未因此自动拥有 AI 功能；必须完成后端部署并修改前端调用代码，才能真正连通。
