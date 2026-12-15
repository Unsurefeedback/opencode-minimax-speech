# opencode-minimax-speech

**中文说明** | [English](#english)

把 MiniMax 语音合成接入 [Magpie](https://usemagpie.ai/) / OpenCode 的开源插件。一个本地插件同时提供 **Magpie 原生 Speech provider** 和 **任意 Agent 可用的 MCP 工具**。

> 非 MiniMax 官方项目。接口、价格与可用性以 [MiniMax 开放平台](https://platform.minimax.cn/) 当前文档及账户状态为准。

---

## 中文说明

### 功能

- **短文本 TTS**：在 Magpie 中作为 `speech` 模型出现，走 Magpie 原生 `/v1/audio/speech`
- **长文本异步 TTS**：提交任务、查询状态、下载音频，避免 MCP 工具十分钟超时
- **音色列表**：查询系统音色、复刻音色和生成音色
- **双 Key 登录**：同时支持按量 API Key（`sk-api-`）和订阅/积分 Key（`sk-cp-`）
- **积分优先**：默认 `sk-cp` 优先，按量 Key 作为回退；也可以选 `api-first`
- **统一凭据**：Key 只保存在 Magpie 的 `plugin-auth.json`，所有 Agent 不再需要各自配置 Key
- **本地任务记录**：异步任务写入 Magpie 配置目录，重启后仍可查询和下载

### 安装

从本地源码目录安装：

```bash
magpie plugin add /Users/lili/projects/personal/opencode-minimax-speech
```

直接从 GitHub 安装：

```bash
magpie plugin add github:Unsurefeedback/opencode-minimax-speech
```

如果 `magpie` 命令不在 PATH 中，macOS 可直接使用应用内 CLI：

```bash
"/Applications/magpie.app/Contents/MacOS/magpie" plugin add github:Unsurefeedback/opencode-minimax-speech
```

打开 Magpie 的 **插件 → 已安装**，找到 **MiniMax Speech**，点击登录。

> **Magpie 0.1.6517 编辑器提示**：这是一个纯语音供应商，没有聊天模型。如果打开供应商设置时看到红色提示「请先选择模型」，把模型区顶部的模式从「仅所选」切回「供应商列表」，保留下方「文字转语音」里的 8 个勾选，再点击「保存」。切回后保存即可，语音模型仍会出现在 `设置 → 模型 → 文字转语音`，`/v1/audio/speech` 可正常调用。

### 登录

登录框支持两项凭据，至少填一项：

| 字段 | Key 前缀 | 用途 |
|---|---|---|
| 按量 API Key | `sk-api-` | 按 MiniMax 按量费用计费 |
| 订阅 / 积分 Key | `sk-cp-` | M Plan / 积分调用 |

默认策略：

```text
sk-cp 积分 Key → 余额/额度不足 → sk-api 按量 Key
```

可以在登录时改为“按量 API 优先”。插件不会把 Key 交给模型，也不会把 Key 放进工具参数或日志。

### 使用：Magpie 原生 Speech

登录后，Magpie 的 **Settings → Models → Speech → Text to speech** 会出现：

```text
minimax-speech/speech-2.8-hd
minimax-speech/speech-2.8-turbo
minimax-speech/speech-2.6-hd
minimax-speech/speech-2.6-turbo
minimax-speech/speech-02-hd
minimax-speech/speech-02-turbo
minimax-speech/speech-01-hd
minimax-speech/speech-01-turbo
```

任何接入 Magpie 网关的程序都可以调用：

```http
POST http://127.0.0.1:3425/v1/audio/speech
Authorization: Bearer magpie-your-agent
Content-Type: application/json

{
  "model": "minimax-speech/speech-2.8-turbo",
  "input": "你好，这是 MiniMax 语音测试。",
  "voice": "female-shaonv",
  "response_format": "mp3",
  "speed": 1
}
```

### 使用：MCP 工具

所有 Agent 连接同一个 Magpie MCP 工具服务器即可，不需要再配置 MiniMax Key：

```text
http://127.0.0.1:3425/mcp/magpie/tools
```

本插件暴露的工具：

| 工具 | 用途 |
|---|---|
| `tts_sync` | 短文本同步生成并保存本地音频 |
| `tts_async_submit` | 提交长文本异步任务 |
| `tts_async_status` | 查询任务状态 |
| `tts_async_download` | 下载完成的任务 |
| `tts_voices` | 查询可用音色 |
| `tts_tasks` | 查看本地最近任务 |

Magpie 会使用插件短名作为前缀，实际显示通常为：

```text
minimax-speech_tts_sync
minimax-speech_tts_async_submit
minimax-speech_tts_async_status
minimax-speech_tts_async_download
minimax-speech_tts_voices
minimax-speech_tts_tasks
```

异步 TTS 的典型调用：

```text
minimax-speech_tts_async_submit
  text: "一篇很长的文章……"
  model: "speech-2.8-turbo"
  voice_id: "female-shaonv"
  filename: "article-01"
```

拿到 `task_id` 后：

```text
minimax-speech_tts_async_status
  task_id: "474162971034209"
```

状态为 `success` 后：

```text
minimax-speech_tts_async_download
  task_id: "474162971034209"
```

默认输出目录：

```text
~/Music/Magpie MiniMax Speech/
```

可通过环境变量覆盖：

```bash
export MINIMAX_SPEECH_OUTPUT_DIR="$HOME/Downloads/MiniMax Speech"
export MINIMAX_SPEECH_STATE_DIR="$HOME/.config/magpie/minimax-speech"
```

### 文本文件输入

`tts_async_submit` 支持：

```text
text_file: "chapters/chapter-01.txt"
```

相对路径以当前 Agent 项目目录为根，且不允许跳出项目目录。文件会上传到 MiniMax 的 `t2a_async_input` 用途，然后使用返回的 `text_file_id` 创建任务。

### 为什么拆成 submit / status / download？

MiniMax 异步接口创建任务后需要轮询。实际测试中，极短文本也可能在队列中停留数分钟，而 Magpie 工具调用有十分钟上限。插件故意拆成：

```text
submit → status → download
```

任何 Agent 都可以先做别的事，稍后用同一个 `task_id` 继续。

### 安全设计

- Key 由 Magpie 登录流程保存到 `~/.config/magpie/plugin-auth.json`，文件权限由 Magpie 管理（通常为 `600`）
- 工具从该文件读取凭据，不会要求模型在会话里提供 Key
- 错误信息会对 `sk-api-*` 和 `sk-cp-*` 做脱敏
- 不使用云中转服务；请求直接发往 `api.minimax.cn`
- 异步任务默认只保存任务元数据和输出路径，不保存完整原文
- 输出文件名经过路径分隔符清理，文本文件输入限制在当前项目目录内

### 已验证的环境与结果

以下测试在 2026-12-15 完成，均已实际执行：

- **单元/模拟集成测试**：`npm test`，9 项通过，覆盖双 Key 顺序、401 回退、MiniMax 业务码 `2053`（积分不足）回退、同步/异步/音色、文件上传、路径限制等。
- **真实 API（按量 `sk-api-` Key）**：原生 provider 路径、异步 `submit → status → success → download` 全链路通过，下载音频为可解析 MP3。
- **Magpie 0.1.6517**：插件成功加载，6 个 MCP 工具和 8 个 speech 模型被发现；`GET /v1/models?kind=speech` 返回 8 个模型；`POST /v1/audio/speech` 返回 MP3；通过 `/mcp/magpie/tools` 实际调用并写入本地文件。
- **Magpie CLI 登录**：两个 Key 输入框、计费顺序选择和账号命名流程可用，登录结果写入 `plugin-auth.json`。
- **未覆盖**：`sk-cp-` 订阅/积分 Key 的可用性取决于账户的 M Plan 与积分状态，需要登录后实际调用确认；插件会在 API 返回明确额度/权限错误时按策略回退。

### 开发与测试

不需要第三方运行时依赖，Node.js 20+ 即可：

```bash
npm test
npm run check:syntax
```

真实 API 冒烟测试需要 Key 通过环境变量提供，不会写入仓库：

```bash
MINIMAX_API_KEY='sk-api-...' npm run smoke
```

冒烟测试会检查：

1. 原生 `/v1/audio/speech`；
2. 异步任务提交；
3. 状态轮询；
4. 下载 MP3。

### 目录

```text
index.mjs              provider + tools 入口
server.mjs             Magpie ./server 入口
lib/credentials.mjs    双 Key、顺序和 Magpie 账号存储
lib/provider.mjs       provider、Speech 模型、原生 audio/speech
lib/sync-tts.mjs       同步 TTS
lib/async-tts.mjs      异步 TTS
lib/tools.mjs          MCP tools
lib/tasks.mjs          本地任务记录
lib/voices.mjs         音色列表和缓存
test/                  无网络单元测试
scripts/smoke-live.mjs 真实 API 冒烟测试
```

### 已知限制

- V1 不包含音色克隆、音色设计和语音识别；它们可以在后续版本复用同一个客户端增加。
- 异步任务由 MiniMax 队列处理，等待时间不可由插件控制；插件不让一次 MCP 调用长时间阻塞。
- M Plan/积分 Key 是否能调用某个语音接口，取决于 MiniMax 当前账户状态；插件会优先尝试，并在明确额度错误时按策略回退。
- Magpie 的 native speech 路由按当前 Magpie 版本实现；升级 Magpie 后建议重新跑一遍 `npm test` 和集成测试。

### License

[MIT](LICENSE)

---

## English

An open-source plugin that brings **MiniMax Text-to-Speech** to [Magpie](https://usemagpie.ai/) and OpenCode. One local plugin exposes both a **native Magpie speech provider** and **MCP tools that any agent can use**.

> Not an official MiniMax project. API behavior, pricing, and availability are subject to the current [MiniMax Open Platform](https://platform.minimax.cn/) documentation and your account state.

### Features

- **Short-form TTS**: appears as a Magpie `speech` model and serves the native `/v1/audio/speech` route
- **Long-form async TTS**: submit, poll, and download tasks without hitting Magpie's ten-minute MCP tool timeout
- **Voice catalog**: system voices, cloned voices, and generated voices
- **Two key types**: pay-as-you-go API keys (`sk-api-`) and subscription/credits keys (`sk-cp-`)
- **Credits-first fallback**: `sk-cp` is tried first by default, then the pay-as-you-go key; `api-first` is also supported
- **One credential store**: keys live only in Magpie's `plugin-auth.json`; agents never need their own MiniMax key
- **Persistent local task records**: async tasks remain queryable and downloadable after a restart

### Install

Install from a local checkout:

```bash
magpie plugin add /Users/lili/projects/personal/opencode-minimax-speech
```

Install directly from GitHub:

```bash
magpie plugin add github:Unsurefeedback/opencode-minimax-speech
```

On macOS, if the `magpie` CLI is not in `PATH`:

```bash
"/Applications/magpie.app/Contents/MacOS/magpie" plugin add github:Unsurefeedback/opencode-minimax-speech
```

Then open **Plugins → Installed** in Magpie, find **MiniMax Speech**, and sign in.

> **Magpie 0.1.6517 editor note**: this is a speech-only provider with no chat models. If the provider editor shows the red “Pick a model first.” warning, switch the model mode at the top from “Picked only” back to “Vendor's list”, keep the eight “Text to speech” models ticked below, and click **Save**. The speech models remain available under **Settings → Models → Speech → Text to speech**, and `/v1/audio/speech` works normally.

### Sign in

The login form accepts two credentials. Provide at least one:

| Field | Key prefix | Purpose |
|---|---|---|
| Pay-as-you-go API key | `sk-api-` | Billed as MiniMax API usage |
| Subscription / credits key | `sk-cp-` | M Plan / credits usage |

Default routing:

```text
sk-cp credits key → insufficient balance/quota → sk-api pay-as-you-go key
```

You can choose “pay-as-you-go API first” during login. Keys are never sent to the model, stored in tool arguments, or written to logs.

### Use: native Magpie Speech

After login, **Settings → Models → Speech → Text to speech** in Magpie will list:

```text
minimax-speech/speech-2.8-hd
minimax-speech/speech-2.8-turbo
minimax-speech/speech-2.6-hd
minimax-speech/speech-2.6-turbo
minimax-speech/speech-02-hd
minimax-speech/speech-02-turbo
minimax-speech/speech-01-hd
minimax-speech/speech-01-turbo
```

Any app that can reach the Magpie gateway can call it:

```http
POST http://127.0.0.1:3425/v1/audio/speech
Authorization: Bearer magpie-your-agent
Content-Type: application/json

{
  "model": "minimax-speech/speech-2.8-turbo",
  "input": "Hello from MiniMax Speech.",
  "voice": "female-shaonv",
  "response_format": "mp3",
  "speed": 1
}
```

### Use: MCP tools

Every agent can connect to the same Magpie MCP tool server; no MiniMax key is needed in the agent configuration:

```text
http://127.0.0.1:3425/mcp/magpie/tools
```

Tools provided by this plugin:

| Tool | Purpose |
|---|---|
| `tts_sync` | Generate a short clip and save it locally |
| `tts_async_submit` | Submit a long-form synthesis task |
| `tts_async_status` | Poll task status |
| `tts_async_download` | Download a completed task |
| `tts_voices` | List available voices |
| `tts_tasks` | List recent local task records |

Magpie prefixes tools with the plugin short name, so they normally appear as:

```text
minimax-speech_tts_sync
minimax-speech_tts_async_submit
minimax-speech_tts_async_status
minimax-speech_tts_async_download
minimax-speech_tts_voices
minimax-speech_tts_tasks
```

Typical async flow:

```text
minimax-speech_tts_async_submit
  text: "A long article..."
  model: "speech-2.8-turbo"
  voice_id: "female-shaonv"
  filename: "article-01"
```

Then, with the returned `task_id`:

```text
minimax-speech_tts_async_status
  task_id: "474162971034209"
```

When the status is `success`:

```text
minimax-speech_tts_async_download
  task_id: "474162971034209"
```

Default output directory:

```text
~/Music/Magpie MiniMax Speech/
```

Override it with environment variables:

```bash
export MINIMAX_SPEECH_OUTPUT_DIR="$HOME/Downloads/MiniMax Speech"
export MINIMAX_SPEECH_STATE_DIR="$HOME/.config/magpie/minimax-speech"
```

### File input

`tts_async_submit` also accepts:

```text
text_file: "chapters/chapter-01.txt"
```

Relative paths are resolved against the current agent project directory and may not escape it. The file is uploaded to MiniMax with purpose `t2a_async_input`, and the returned `text_file_id` is used to create the task.

### Why submit / status / download?

MiniMax's async API requires polling after creation. In live testing, even a very short text can wait several minutes in the queue, while a Magpie tool call has a ten-minute limit. The plugin therefore splits the operation:

```text
submit → status → download
```

An agent can do other work and resume later with the same `task_id`.

### Security

- Keys are saved by Magpie's login flow in `~/.config/magpie/plugin-auth.json` (normally mode `600`)
- Tools read credentials from that file and never ask the model for a key
- Error messages redact strings matching `sk-api-*` and `sk-cp-*`
- No cloud relay: requests go directly to `api.minimax.cn`
- Async task records store metadata and output paths, not the full source text
- Output filenames are sanitized and `text_file` inputs are restricted to the project directory

### Verified on 2026-12-15

- **Unit/mock integration tests**: `npm test`, 9 passing tests covering key ordering, 401 fallback, MiniMax business code `2053` (insufficient credits) fallback, sync/async/voices, file upload, and path restrictions.
- **Live API with a pay-as-you-go `sk-api-` key**: native provider route and async `submit → status → success → download` passed; downloaded audio was a valid MP3.
- **Magpie 0.1.6517**: plugin loaded, 6 MCP tools and 8 speech models discovered; `GET /v1/models?kind=speech` returned 8 models; `POST /v1/audio/speech` returned an MP3; `/mcp/magpie/tools` successfully invoked a tool and wrote a local file.
- **Magpie CLI login**: both key fields, billing-order prompt, and account naming work; credentials are stored in `plugin-auth.json`.
- **Not yet covered**: whether a specific `sk-cp-` subscription/credits key can call a given speech endpoint depends on the account's M Plan and credits state. The plugin tries it first and falls back according to explicit quota/permission errors.

### Development and tests

No third-party runtime dependencies; Node.js 20+ is sufficient:

```bash
npm test
npm run check:syntax
```

The live smoke test reads the key from the environment and never writes it into the repository:

```bash
MINIMAX_API_KEY='sk-api-...' npm run smoke
```

It checks:

1. native `/v1/audio/speech`;
2. async task submission;
3. status polling;
4. MP3 download.

### Layout

```text
index.mjs              provider + tools entry
server.mjs             Magpie ./server entry
lib/credentials.mjs    dual-key ordering and Magpie auth store
lib/provider.mjs       provider, speech models, native audio/speech
lib/sync-tts.mjs       synchronous TTS
lib/async-tts.mjs      asynchronous TTS
lib/tools.mjs          MCP tools
lib/tasks.mjs          local task records
lib/voices.mjs         voice catalog and cache
test/                  offline tests
scripts/smoke-live.mjs live API smoke test
```

### Known limitations

- V1 does not include voice cloning, voice design, or speech-to-text; these can reuse the same client in later versions.
- Async task latency is controlled by MiniMax's queue; the plugin does not block one MCP call for minutes.
- Whether an M Plan/credits key can access a given speech endpoint depends on the MiniMax account state; the plugin tries it first and falls back on explicit quota errors.
- Native speech routing depends on the current Magpie plugin API; rerun `npm test` and the Magpie integration checks after Magpie upgrades.

### License

[MIT](LICENSE)
