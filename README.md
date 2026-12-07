# Agent 圆桌

在 Mac 上开一个群聊，让 Codex、Claude Code 和 Antigravity CLI 一起分析任务、看图、读 PDF，或者复核彼此的回复。聊天界面在浏览器打开，各 Agent 由本机已登录的 CLI 调用。

![圆桌界面与图片、PDF 附件演示](docs/roundtable-preview.jpg)

## 本地启动

需要 macOS、Node.js 20+、Apple 命令行开发工具，以及三个已经登录的 CLI。

| 名称 | 群聊中点名 | 本机命令 |
| --- | --- | --- |
| [Codex](https://developers.openai.com/codex/cli) | `@codex` | `codex` |
| [Claude Code](https://code.claude.com/docs/en/quickstart) | `@claude` | `claude` |
| [Antigravity CLI](https://antigravity.google/download) | `@gemini` | `~/.local/bin/agy` |

在仓库目录运行：

```sh
node server.mjs
```

打开 <http://127.0.0.1:4173>。服务只监听本机。端口占用时可以用 `AGENT_CHAT_PORT=4180 node server.mjs`。按 Ctrl+C 停止服务。图片和 PDF 需要 macOS 的 Swift、ImageIO 和 PDFKit，可用 `xcode-select --install` 安装命令行工具。

## 群聊操作

- **全体讨论**：直接写任务，让三位依次回复。选「两轮讨论与复核」时，第二轮会看到第一轮的发言。
- **点名**：输入 `@codex`、`@claude` 或 `@gemini`，也可点击成员按钮。多人按点名顺序发言。
- **实时回复与插话**：文字随生成显示，当前头像会高亮。讨论中发送新消息会中止当前轮次，已显示的部分会标为「被插话打断」，随后被点名的人接话。
- **分析附件**：点击「附件」选文件，可以只发送附件，也可以加一句例如「@gemini 对比这张图与 PDF 第 2 页」。图片和 PDF 页面以视觉输入送给每位参与者，同时附上 PDF 中能提取的文字。点击聊天里的文件名可下载原件。

## 文件支持与数据存放

- 支持 PNG、JPEG、WebP、PDF 和 UTF-8 文本（例如 Markdown、CSV、代码）。
- 每条最多 3 个附件。图片与 PDF 单个最多 8 MiB、合计 12 MiB，每份 PDF 最多 8 页，同条消息最多 12 张图或 PDF 页面。文本单个最多 24 KB、合计 48 KB。
- PDF 的页面图像也会传给 Agent，因此扫描件可按图阅读。密码保护的 PDF 需要先解锁。
- 聊天记录和上传的原件分别保存在项目目录的 `.chat-history.json` 和 `.chat-attachments/`，已排除在 Git 之外。需要续问时，圆桌会把近期最近一组附件随上下文交给参与的 Agent。模型请求会发送到各 CLI 配置的服务。
