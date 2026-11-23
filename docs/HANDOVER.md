# FoeFlow 交接手册

> 面向第一次接触本仓库的接手人，也面向几个月后回来的自己。
> 本文以 2026-11-23 的工作树和实际验收结果为准；代码与旧 README 冲突时，以本文列出的当前代码为准。
> 本项目未形成自动化备份、自动发布或真实用户 SLA。涉及真实用户规模、生产稳定性的结论，不要从 mock 测试外推。

## 1. 项目一句话与当前形态

FoeFlow 是一个 **web-only、面向校园公众号编辑的内容 Agent**：把需求澄清、事实素材读取、写作、纯审核、交付检查、秀米兼容排版和人工确认放进同一条可审计工作流；同时是用于展示 AI PM 能力的校招作品集，而不是通用聊天壳。

当前形态：

- 浏览器前端：React 19 + TypeScript + Vite，入口路径 `/foeflow/`。
- 本地优先：SQL.js/WASM 数据库存入 IndexedDB；断网仍能编辑，联网后按账号同步。
- Node 服务：账号、httpOnly 会话、163 邮箱、固定 ECNU 模型转发、云端 SQLite 增量同步。
- 双 Agent 运行时：默认 `legacy`；可在设置页切换 `loop` 通用对话流。两者共用候选稿、审核、排版和确认数据，不要求迁移旧会话。
- 辅助功能：文章/草稿/审核工作台、Word 导出、图片压缩、163 邮件阅读与附件下载。
- 明确不包含：桌面端、公开多租户 SaaS 运维体系、自动定时备份、真实模型免费额度。

作品集最值得讲的不是“接了大模型”，而是：**内容主权由代码门禁保证，模型能力由可重复评估度量，双端同步和交互入口由真实浏览器验收。**

## 2. 快速启动

### 2.1 环境要求

- 推荐 Node.js 24 与 npm。当前验收使用 Node.js `24.22.0`；`mail-server/backup.mjs` 使用 `node:sqlite`，不要拿老 Node 运行。
- Windows 11 已实测；脚本同时可在 POSIX shell 使用。文档命令默认在仓库根目录执行。
- 浏览器验收需要 Playwright Chromium。依赖已在根 `devDependencies`，首次安装后执行 `npx playwright install chromium`（若本机已有可跳过）。
- 真实模型调用需要 `ECNU_API_KEY`；所有 mock 单测、离线评估和本文浏览器脚本不需要、也不应使用真实 key。

安装与启动：

```bash
npm ci
# 需要真实模型时，在同一个 shell 中设置；不要写入源码或提交 .env
# bash: export ECNU_API_KEY='你的服务端密钥'
# PowerShell: $env:ECNU_API_KEY='你的服务端密钥'
npm run dev:full
```

打开：

```text
http://127.0.0.1:5173/foeflow/
```

`npm run dev:full` 实际执行 `node scripts/dev-web.mjs`，同时启动：

| 进程 | 默认地址 | 作用 |
|---|---|---|
| Vite | `127.0.0.1:5173` | 前端、 `/foeflow/mail|model|sync/` 开发代理 |
| mail-server | `127.0.0.1:3000` | 账号、邮箱、模型、同步 API |

只做前端静态开发可用 `npm run dev:web`，但账号、云同步和服务端模型转发不会完整工作。生产构建：

```bash
npm run build:web
npm run preview:web -- --host 127.0.0.1
```

### 2.2 本地数据与密钥位置

`scripts/dev-web.mjs` 注入以下默认值：

| 环境变量 | 本地默认值 | 注意事项 |
|---|---|---|
| `FOEFLOW_MAIL_DB` | `<仓库>/.foeflow/mail.sqlite` | 相对结果依赖启动 cwd；必须从仓库根目录启动 |
| `FOEFLOW_MAIL_KEY_FILE` | `~/.foeflow/mail-key` | Windows 通常为 `C:\Users\<用户>\.foeflow\mail-key` |
| `FOEFLOW_MAIL_ORIGIN` | `http://127.0.0.1:5173` | 必须等于浏览器 origin，不带 `/foeflow/` |
| `FOEFLOW_MAIL_PORT` | `3000` | 仅监听回环地址 |
| `FOEFLOW_MAIL_DEV_TARGET` | `http://127.0.0.1:3000` | Vite 转发目标 |
| `ECNU_API_KEY` | 无 | 仅服务端读取；缺失时模型接口返回 503 `model_not_configured` |

**绝不能为恢复环境重新生成并覆盖 `mail-key`。** SQLite 中的 163 邮箱授权配置用该 key 加密；key 改变后，历史配置无法解密。数据库与 key 必须成对备份、成对恢复，并分开限制访问。 key 文件必须是 32 字节的十六进制文本（64 个 hex 字符）。

浏览器数据位于当前 origin 的 IndexedDB；`.foeflow/mail.sqlite` 是服务端账号和云端同步数据库，两者不是同一份数据。清理任意一个都可能造成数据丢失，不能当作“切换运行模式”的步骤。

### 2.3 常见启动坑

1. **在错误目录启动**：默认数据库会变成“当前目录/.foeflow/mail.sqlite”，看起来像账号数据消失。回到仓库根目录，或显式设置绝对路径 `FOEFLOW_MAIL_DB`。
2. **使用 `localhost` 或 `[::1]` 替代 `127.0.0.1`**：开发 HTTP origin 白名单只接受 `127.0.0.1`；跨 origin 的写请求会得到 403 `origin_denied`。生产必须使用不带路径的 HTTPS origin。
3. **5173 被占用**：Vite 会自动尝试 5174，但 `FOEFLOW_MAIL_ORIGIN` 仍默认 5173，登录/同步写请求可能失败。优先释放 5173；若确需换端口，同时修改访问地址、`FOEFLOW_MAIL_ORIGIN` 和代理相关配置。
4. **3000 被占用**：mail-server 无法监听，`dev-web.mjs` 的联动退出逻辑还会停止 Vite。先确认占用进程，不要盲目结束未知服务。
5. **`ECNU_API_KEY` 未带入服务进程**：页面和数据库可打开，但模型请求返回 503 `model_not_configured`。在启动 `dev:full` 的同一环境设置，重启服务；浏览器不保存也不注入该 key。
6. **`mail-key` 缺失或格式错误**：服务在启动阶段直接失败，不是模型 503。恢复原 key；不要重新生成来“修复”。
7. **只重启 mail-server**：`dev-web.mjs` 在子进程退出时会停止另一进程。建议用 `npm run dev:full` 成对重启，并确认终端实际端口仍是 5173/3000。
8. ** WASM 加载失败**：检查静态服务是否把 `.wasm` 返回为 `application/wasm`，以及 CSP 是否允许 SQL.js 所需的本地 WASM 编译。

## 3. 产品功能与交互

### 3.1 创作 Agent 的三种使用方式

1. **创作**：输入写作需求。缺目标读者/使用场景或事实素材时，先合并追问；候选稿生成后不会自动审核、排版或解锁导出。
2. **纯审核**：输入“审一下这篇，别改：……”并选择“只审核，不改原文”。系统从用户消息中准备原稿，只允许审核/读取/追问，保留原文、审核记录和反馈；可显式退出纯审核继续写作。
3. **直接排版现有稿件**：在创作输入框粘贴稿件并提出排版要求，由 Agent 先形成受控 candidate，再经过当前审核与交付门后排版。当前没有独立的“排版模式”存储枚举，也不是绕过审核的快捷按钮。

空态文案对应 `src/components/generator/ConversationPanel.tsx`；纯审核入口由 `Generator.tsx` 的意图确认和 `editorialAuditOnly.ts` 配合完成。

### 3.2 需求澄清门禁

程序会检查两类最低缺口：

- `intake:audience`：目标读者与使用场景。
- `intake:facts`：时间、地点、人物、数据、报名方式等可核验事实。

追问卡允许补充信息、使用工作台已有素材、明确允许虚构；用户说“别问了直接写”等明确指令也可放行并留痕。选择“工作台已有素材”不是免费跳过：空库会继续追问；有库时必须实际 search/read/consume，并形成 library claim 与 read receipt。模型不能删除这层程序拥有的最低要求。

### 3.3 交付门与输出锁

典型交付顺序：

```text
结构化 candidate
  → 对当前 contentHash 审核（ok/degraded 才有效）
  → 无高危：review → layout → submit
  → 有高危：让 Agent 修复并复审，或编辑明确人工豁免
  → canHandoff 无 blocker
  → pending_confirmation
  → 编辑最终 CAS 确认
  → confirmed，开放复制 HTML / 保存草稿 / 导出 Word
```

审核解析失败、哈希过期、高危未处理、正文/排版校验失败都不能进入最终确认。人工豁免会记录 `audit_high_waived`，当次豁免运行禁止再次 `write`，防止“豁免后偷偷多改一版”。

### 3.4 页面与工作台

- 左栏：会话导航、新建/删除、历史恢复。
- 中栏：用户消息、Agent 回复、RunCard、流式文本、工具调用及统一时间线；移动端历史/工作台用 Sheet。
- 右侧工作台三 Tab：
  - **预览**：candidate/committed 内容、确认按钮、高危处理、输出锁。
  - **审核**：各轮原始问题、采纳/驳回及理由码、版本正文 diff、已修复状态。
  - **检查**：阻塞、备注、待补素材、诊断、人工待核；英文诊断码默认折叠在技术详情。
- 设置：模型名称/单价、Agent 运行模式、立即同步、旧工作区导入、邮箱入口、品牌色等。

### 3.5 多用户与云端同步

用户可自助注册，旧邮箱账号也可登录。每个账号有独立 workspace；浏览器数据库按 workspace 隔离。文章、草稿、审核记录、非敏感设置及运行统计通过行级 outbox 增量同步；`generator-session`、内置模板、API key、IMAP 授权码、邮件正文/附件不上传同步。

设置中的 **Agent 运行模式**：

- `legacy · 旧流程`：原有分阶段 controller，默认。
- `loop · 通用对话流`：自然语言与结构化工具循环，显示统一 timeline。
- 选择后立即写入 settings 和本地运行时缓存，新运行生效；只含 `legacy/loop` 的偏好允许随账号同步。
- 切换不重写旧消息、runHistory、candidate 或 committed；不需要清缓存/IndexedDB。

### 3.6 用户视角典型流程

**A. 写一篇活动推文**

1. 注册/登录，进入“创作 Agent”。
2. 输入“写一篇春季读书会报名通知”。
3. 在追问卡填写“教师，公众号阅读”，选择允许虚构，或先在工作台准备真实资料并选择读取。
4. 检查候选稿；此时没有自动审核/排版，输出仍锁定。
5. 点击“确认成稿”。系统审核当前版本，高危则选修复或人工豁免；通过后查看审核、预览和检查。
6. 最终确认后复制到秀米、保存草稿或导出 Word。后续修改产生新哈希，必须重新确认。

**B. 只审不改**

1. 粘贴“审一下这篇，别改：<原稿>”并选择纯审核。
2. 在“审核”Tab 查看问题，逐条采纳/驳回；驳回可填写 `false_positive` 等理由码。
3. 确认原稿未变；如需改写，显式点击“退出纯审核，继续写作”。

**C. 跨设备继续**

1. 在设备 A 设置中选择运行模式并点击“立即同步”。
2. 在设备 B 登录同账号并同步；文章/草稿和运行偏好拉取到本地。
3. 两端同时改同一草稿时保留原版本和冲突副本，不以最后写入静默覆盖。断网修改留在 outbox，恢复网络后再同步。

## 4. 架构总览

### 4.1 分层图

```text
React 页面 / AI Elements 表现层
  ├─ Generator.tsx：会话、确认、持久化、运行时选择
  ├─ ConversationPanel / RunCard / WorkspacePanel：对话与工作台
  └─ Settings.tsx：模型、运行模式、同步、账号相关设置
                    │
                    ▼
EditorialSession（业务事实源）
  ├─ evidence / claims / readReceipts / task / gaps
  ├─ candidate / review / layout / gate / committed
  └─ lastRun / timeline / diagnostics
                    │
          ┌─────────┴─────────┐
          ▼                   ▼
legacy controller          loop runtime
editorialController.ts     agentLoop.ts
阶段 decide + 有界动作      最多 8 轮通用工具循环
          └─────────┬─────────┘
                    ▼
       agentExecutor / editorial tools
       二次鉴权、哈希校验、结构化写入门禁
                    │
                    ▼
streamChat.ts → Vite/Nginx → mail-server → 固定 ECNU SSE 上游
                    │
        SQL.js + IndexedDB ⇄ syncClient ⇄ 云端 SQLite
```

### 4.2 前端与本地持久化

- `src/pages/Generator.tsx` 是交互编排者，不把 React state 当作内容事实源。合法预览、审核、确认和导出都从 `EditorialSession.candidate/committed` 的当前哈希派生。
- `src/components/ai-elements/` 使用 Vercel AI Elements 的 Conversation、Message、PromptInput、Tool 等表现组件；业务状态机仍在 `src/lib/`，没有交给组件库。
- `src/lib/browserDb.ts` 用 SQL.js 打开 `sqlite:<workspace>`，通过 IndexedDB `foeflow-web` 持久化。写操作 25ms 批量 flush，并在 `pagehide`/可见性变化时 flush；BroadcastChannel 用于同源标签页缓存失效。
- `src/lib/generatorSessionStorage.ts` 将会话保存在 `generated_drafts.mode='generator-session'`。保存带 `paramsJson` CAS；恢复经过 `normalizeLegacySession`，损坏状态保留供恢复但不自动解锁。
- `src/lib/syncClient.ts` 捕获行级 mutation、outbox、rev、cursor、冲突与镜像。`generator-session` 明确不上传云端。

### 4.3 mail-server

`mail-server/server.mjs` 是单个 Node HTTP 服务，路由分三组：

- `/foeflow/mail/`：注册/登录/会话、163 邮箱配置、收件箱、正文、附件。
- `/foeflow/model/`：聊天和图片生成固定转发。上游 URL 由代码决定，浏览器只能传模型请求体；`Authorization: Bearer ${ECNU_API_KEY}` 在服务端添加。
- `/foeflow/sync/`：行级 push/pull、batch 幂等、冲突副本、cursor。

服务端数据库由 `mail-server/store.mjs` 打开和迁移。非 GET 请求校验 Origin；账号 session cookie 为 httpOnly，workspace 请求头还必须匹配当前账号，防止跨账号伪造。

### 4.4 loop 通用对话流

`src/lib/agentLoop.ts`：

- 每轮给模型 session 投影（task/claims/candidate/blocking gaps）与最新编辑指令，不发送完整私有历史。
- 最多 8 轮；只保留最近 6 条回灌消息，tool 内容截到 2000 字、其他消息截到 4000 字。
- `delta.content` 只形成对话和 `text.delta` timeline，不进入 candidate。
- 工具结果按 `seq` 记录为 `tool.start/tool.end/run.end`，存入现有 `agent_runs.report_json`，未新增 timeline 表。
- `writeMetricVersion='tool_result_v1'` 标记 loop 的 write 统计口径；legacy 仍按成功 write 模型调用统计，旧报告缺字段保持兼容。
- 纯审核只有 candidate、匹配 contentHash、审核 `parseStatus=ok|degraded` 才 ready；否则返回 `audit_parse_failed`，不能伪造审核文本进入确认。

`src/lib/agentExecutor.ts` 是第二道权限边界。即使模型伪造工具名或参数，executor 仍按 workflow、session.mode、素材 receipt、审核哈希、人工豁免和交付门重新鉴权。`write` 只接受完整结构化 `title/bodyMarkdown`，通过 `parseDraftArtifact` 后发出 `candidate_updated`。

`src/lib/streamChat.ts`：

- 读取 SSE，跨分片聚合 `tool_calls[].index` 和 arguments；最终 JSON Schema 校验后才执行工具。
- 参数首次错误会进行一次定向修复；默认再请求同一 SSE 模型，只索要修正后的 arguments JSON。第二次仍失败才 `invalid_tool_arguments`，执行器不会提前运行。
- 记录 usage、latency、firstTokenMs、finishReason、中断原因；AbortController 同时取消读取。`callId` 用于重试时避免重复登记同一最终调用。
- mail-server 对 2xx 透传 `text/event-stream` 和 `X-Accel-Buffering: no`；非 2xx 脱敏为 `model_upstream_error`，客户端断开会 abort 上游。

### 4.5 legacy 与运行模式开关

`src/lib/editorialController.ts` 保留 preflight/decide/write/audit/review/layout/submit 的有界流程，仍有预算、no-progress、质量指纹和旧回放。`Generator.tsx` 在每次新运行时读取 `getAgentRuntimeMode()`，选择 `runEditorialAgent` 或 `runAgentLoop`。

设置页使用 shadcn Select；`saveAgentRuntimeMode()` 同步写入 settings 和本地缓存，因此新运行立即生效。默认仍 legacy。旧消息、runHistory、candidate、committed 不做运行时迁移。回滚到 legacy 不需要清空数据。

## 5. 门禁与内容主权

以下约束都由代码执行，不是提示词愿望。

### 5.1 纯审核锁写

- **实现**：`agentExecutor.ts::registeredToolNames/executeAgentTool` 在 `audit_only` 仅注册并允许 `audit/read/ask`，伪造 `write/layout` 返回 `mode_forbidden`；legacy 的 `allowedActions` 也只给当前未审核 candidate 返回 `audit`。
- **原因**：用户说“别改”是内容授权边界，不能依赖模型自觉遵守。原稿、审核记录和反馈保留，退出纯审核必须是显式动作。

### 5.2 需求缺口与真实素材 receipt

- **实现**：`editorialRequirementsGate.ts` 添加最低读者/场景与事实要求；`editorialGaps.ts` 生成合并追问；`editorialAcceptance.ts::sourceRequirementSatisfied/hasConsumedLibraryFacts` 要求当前 evidence 哈希、范围、documentId、library 来源和已消费 receipt。
- **原因**：没有素材时模型不能冒充用户事实。选择“使用工作台素材”必须留下真实读取证据，空库不能闭合缺口；显式虚构/直接写则记录编辑决定，不伪装成事实。

### 5.3 当前版本交付审核

- **实现**：`Generator.tsx::confirmFinal` 启动 delivery；`agentExecutor.ts` 要求 review/layout 前审核哈希匹配、parseStatus 非 failed、无未豁免高危；`agentLoop.ts` 对 audit_only 同样检查 ok/degraded 与 hash。
- **原因**：审核旧稿不能给新稿背书。authoring 与 delivery 分离，避免模型在写作阶段自动审核、自动排版并提前解锁输出。

### 5.4 人工豁免与豁免后禁写

- **实现**：`Generator.tsx` 只在用户选择时传 `auditWaiver`；executor 记录 `audit_high_waived`，并对此运行中的 `write` 返回 `audit_waiver_locked`。review/layout/submit 继续走剩余交付门。
- **原因**：高危最终决定权属于编辑，但豁免不是继续隐式改写的授权。留痕让之后的人知道为何带高危交付。

### 5.5 自然语言不得成为 candidate

- **实现**：`agentLoop.ts` 的流式文本只进入消息/timeline；candidate 只能由 executor 的结构化 `write` 工具经 `candidate_updated` 事件改变。最终导出还要求 `requireConfirmedOutput`。
- **原因**：模型在聊天里说“已经写好/已经审核”不等于业务状态已改变，防止伪造正文、伪造审核或绕过素材门。

### 5.6 排版正文保留与安全白名单

- **实现**：`xiumiHtml.ts::normalizeXiumiHtml` 先测量 raw HTML，再清理标签、属性、样式、URL 和 active content；随后按 `PublicDocument.blocks` 逐块重建，写回原始 block 文本与 `data-editorial-block`。`contentRetention !== 1` 抛 `layout_content_mismatch`。`editorialAcceptance.ts::renderedBlocks` 再验证 block 顺序、可见全文、隐藏内容和 free-html 标记。
- **原因**：排版只能改变表现，不能趁修复 XSS/白名单时删字、改字或隐藏正文。图片 host、HTTPS 链接和秀米兼容 CSS 也受白名单限制；`freeLayout.ts` 只负责生成 stamp。

### 5.7 最终确认与 CAS

- **实现**：`canHandoff` 汇总 review/layout/gate；`generatorSessionStorage.ts::compareAndSaveEditorialSession` 校验 sessionId、expectedRevision、完整旧状态和旧 `paramsJson` 后才写入 confirmation。
- **原因**：Agent 只能提出待确认版本，不能替用户确认。CAS 防止自动保存、旧标签页或迟到的模型回调覆盖更新的人工决定。

## 6. 评估体系

### 6.1 审核黄金集：86 篇的构成与冻结规则

| 文件 | 数量 | 构成 |
|---|---:|---|
| `scripts/audit-eval/golden/samples.json` | 12 | A01–A12；9 篇有标注、3 篇 clean；12 个 issue 标签 |
| `samples-expanded.json` | 74 | E001–E074；60 篇有标注、14 篇 clean/boundary；12 条规则各 5 个独立扩标正例 |
| `samples-all.json` | **86** | 前两文件顺序拼接；**69 篇有标注 + 17 篇 clean/boundary，72 个 article-rule 标签，86 个唯一 ID** |

当前冻结 SHA-256：

```text
samples.json          ee9f7c1d15533c13756f44c5d4e4712f0729601598efa361c85d73ef543bd5d9
samples-expanded.json 553cfa375d7a8c449d01c2beecb2ab00d32a3e623d99e3943a54488c23b46e34
samples-all.json      0b8d7b44b88d15828425363a528502116c53d7412c62ff2f8720ad74ffb7d27e
v2-prompt.txt         8a02e4785a1150b2892bdcef8ee35a75ed1cb8767a0c342ecf6e96e7bb67b9bd
```

红线：

- 原始 `samples.json`、扩标、用户合并的 `samples-all.json`、历史 prompt 和评分定义都不能为了“让结果好看”而修改。
- 不得根据模型输出反向修改标注。若独立编辑复核认为标注政策要变，新建 batch/file，保留旧 SHA 和报告。
- `--output` 只是普通写文件，不防止覆盖；每次用新 basename，不覆盖历史报告。
- 每规则每轮有 6 个正例；repeat=3 时为 18 个应检出，240 个负例机会。全 86×3 共 258 次运行、216 个预期 article-rule 检出、207 个有标注运行。

### 6.2 audit-eval 命令与口径

离线 86 篇 mock：

```bash
node scripts/audit-eval/cli.mjs \
  --mock \
  --golden scripts/audit-eval/golden/samples-all.json \
  --output .git/audit-v4-mock-new
```

常用参数：

- `--repeat N`：1–20 的整数，默认 1；每篇独立运行 N 次，驱动一致性、Jaccard、波动、至少一次漏检和危险空结果。
- `--rescore <previous-report.json>`：复用历史 runs，只重算 metrics/badCases，不调用模型。提供的 golden SHA 必须与旧报告一致，否则 `golden_mismatch`；86 篇报告要显式传 `samples-all.json`，默认 golden 只有 12 篇。
- `--promptFile <path>`：读取 UTF-8 prompt，经同一 `buildAuditPrompt` 替换 `{year}/{enabledRules}/{text}`；记录路径与精确 SHA。适合同数据比较 v2/v3/v4，不改数据库提示词。
- `--compare <before.json> <after.json>`：生成版本对比报告。

离线重算示例：

```bash
npm run audit:eval -- \
  --rescore scripts/audit-eval/reports/v4-all-repeat3.json \
  --golden scripts/audit-eval/golden/samples-all.json \
  --output scripts/audit-eval/reports/v4-rescored-new
```

真实运行是显式付费/网络操作，需要服务端评估环境里的 `ECNU_API_KEY`，不属于日常验收。不要在未获用户确认时执行真实批次。

**评分口径：**

- 检出需要 `ruleId` 正确且规范化 excerpt 被原文包含；severity 不参与检出得分。
- 报告 total false positives 只含剩余 false_positive 和未分配 FP；`rule_id_mismatch/wrong_location` 是 bad case，但不计入该总数。
- `coverage` 被解析保留，但 `scoreAuditRuns` 的质量分来自 `issues`，coverage pass/fail 不直接改变召回。
- 稳定性比较 ruleId 集合，不比较逐字 excerpt/message；高 Jaccard 不代表逐字稳定。
- v4 pass 只保留 `ruleId+verdict`，fail 才写一句 evidence 和对应 issue；每条规则仍须显式覆盖。

### 6.3 v2 → v3 → v4 真实对比

来源：`scripts/audit-eval/reports/v2-all-repeat3.*`、`v3-all-repeat3.*`、`v4-all-repeat3.*`。

共同条件：真实模式，86 篇×3=258 次，request model `ecnu-max`，response model `deepseek-flash`，concurrency=4、retries=2、temperature=0.2、maxTokens=4096，使用同一个 `samples-all` SHA。三个版本均 258/258 parse ok，无请求/格式/过滤/unassigned-rule 失败。

| 指标 | v2 | v3 | v4 |
|---|---:|---:|---:|
| 预测 issues | 90 | 223 | 255 |
| 报告 false positives | 21 | 71 | 88 |
| 匹配标签 / micro recall | **52/216 = 24.1%** | **117/216 = 54.2%** | **129/216 = 59.7%** |
| unknown severity/dimension 降级 | 35 | 23 | 47 |
| input tokens | 298,536 | 341,106 | 341,880 |
| output tokens | 8,815 | 122,460 | 78,017 |
| total tokens | **307,351** | **463,566** | **419,897** |
| 平均延迟 | 1,932.5ms | 13,962.7ms | 4,243.1ms |
| P95 延迟 | 8,109ms | 26,831ms | 12,542ms |
| 完全一致文章 | **88.4%** | 82.6% | 87.2% |
| 平均 Jaccard | **93.7%** | 90.3% | 92.2% |
| 不一致文章 | 10 | 15 | 11 |
| 至少一次漏检 | 57/69 = 82.6% | 38/69 = 55.1% | 31/69 = 44.9% |
| 危险空结果 | 152/207 = 73.4% | 58/207 = 28.0% | 37/207 = 17.9% |

结论必须同时说全：

1. v3 用逐规则 coverage 换来召回大幅提升，但 output tokens 和延迟显著增加，FP 也增加。
2. v4 紧凑 coverage 保持召回继续上升到 59.7%，危险空结果降至 17.9%；相对 v3 output tokens 降约 36.3%、总 tokens 降约 9.4%，延迟明显降低。
3. v4 没有恢复 v2 的低成本，也没有消灭 FP/漏检。v2 的高一致性主要是“少报”，不能当成高质量。
4. 同 86 篇 mock 的紧凑化更直观：v3 completion `14,184`、total `28,386`；v4 completion `4,584`、total `18,786`，分别下降 **67.7% / 33.8%**。mock 只验证协议与成本结构，不代表真实质量。

### 6.4 未解决审核问题

**通知完整性误报。** v4 `notification_completeness` 达到 18/18 检出，但同时有 **70 FP，占 240 个负例机会的 29.2%**，涉及 26 篇。常见模式：开放参加也要求报名、相对日期也要求精确日历时间、只标注其他规则的文章仍被索要时间/地点/报名方式。v2/v3 同规则 FP 分别为 6/60，说明 v4 不是已解决，而是“召回换误报”更明显。

这些 FP 是相对冻结标注的机械不一致，不等于独立编辑裁决；有些缺失提醒在编辑上可能成立。正确处理是独立复核标注政策、分析 bad cases、创建新评估 batch，而不是改旧黄金集。

**段落长度零检出。** v2/v3/v4 都是 **0/18、0 FP、0 波动**；v3/v4 全部 258 次运行的 paragraph coverage 都是 pass。A07 与 E057–E061 都是明确长段落正例，因此不是“没有测试数据”。可能因素是规则只写“段落长度”而无阈值，prompt 又把排版/风格偏好排除为错误；这是待验证假设，不是已定位根因。

其他 v4 短板：`sensitive_words` 0%、`political_risk` 33.3%、`image_alt` 33.3%、`structure_clarity` 33.3%；仍有 31/69 篇至少一次漏检，37/207 次危险空结果。不要把 v4 描述为可无人审核发布。

### 6.5 layout-eval：为什么必须保留修复前指标

离线命令：

```bash
node scripts/layout-eval/cli.mjs --mock --output .git/layout-mock-new
```

当前 6 个 mock fixture 覆盖正常、XSS、非法 style、改字、不支持标签、标题/引用。结果：

| 指标 | 自由生成 | 模板 |
|---|---:|---:|
| raw HTML valid | 100% | 100% |
| raw whitelist | **50%** | 100% |
| raw content retention | **99.38%** | 100% |
| 最终 HTML valid | 100% | 100% |
| 最终 whitelist | 100% | 100% |
| 最终 content retention | 100% | 100% |
| XSS blocked / repairs | 2 / 6 | 0 / 0 |
| mock “tokens” | 135.33 | 0 |

`raw*` 在规范化前测量，揭示模型原始输出确实有 XSS、白名单和改字问题；最终 100% 是**修复门有效**，不是模型从未出错。`rawHtmlValid` 只检查是否存在 article，不是完整 HTML 语法验证。retention 是规范化可见文本的 LCS/预期长度，最多取 4000 字；最终重建要求 retention 恰好 1，否则抛错。

mock “tokens” 实为 `text.length + mockHtml.length` 的合成字符数，不是 API token。模板为程序生成所以记 0。**目前未找到真实 layout 报告，不能给真实模型排版质量下结论。**

### 6.6 editorial-eval

`scripts/editorial-eval/` 评估实际默认 legacy `runEditorialAgent`、共享 renderer 和 JSDOM DOM 门，不是只测 prompt。

- `--dry-run`：验证冻结 JSONL、SHA、selection、recipe/protocol，零模型调用。
- `--mock`：逐 stage 独立队列；缺响应为 `fixture_error:<stage>`，剩余队列会报告。补充 stage 要用新 recipe，不能改原始 fault。
- `--real`：显式付费/网络，凭据只从 `FOEFLOW_API_KEY` 或 `OPENAI_API_KEY` 继承；不读取设置数据库，不做 POST 自动重试。
- 历史 H/blind/sealed 资产需 `--allow-acceptance`；开发默认排除 H。R 类通常只跑 mock。
- 自然语言 oracle 仍需 review；PASS/FAIL/fixture_error/NEEDS_REVIEW/NOT_RUN/CANCELLED 不可混为一谈。
- smoke-v2 是 harness 自测，不能替代原始外部语料；暴露过的历史案例不等于 unseen generalization。

常用离线命令：

```bash
npm run editorial:regression
npm run editorial:eval -- --mock \
  --cases scripts/editorial-eval/fixtures/smoke-v2.cases.jsonl \
  --recipe scripts/editorial-eval/fixtures/smoke-v2.recipe.json
npx vitest run scripts/editorial-eval/__tests__/runner.test.ts
npx tsc --noEmit -p scripts/editorial-eval/tsconfig.json
```

任意外部冻结 JSONL 必须同时提供其 SHA、冻结 recipe 和独立批准的 protocol/hash。CLI 的内存动作不能证明浏览器剪贴板、持久化和 workspace UI，所以还必须有第 9 章的 Playwright 验证。


## 7. 埋点与指标

### 7.1 两张核心表

`analytics_events`（`src/hooks/useDb.ts`）记录离散用户行为：

- 主键 `event_id`，另有 `name/occurred_at/workspace_id/app_session_id`。
- 可空关联 `session_id/run_id/audit_id/draft_id`。
- `schema_version` 与 `properties_json`；按 `(name, occurred_at)`、`(session_id, occurred_at)` 建索引。

`agent_runs` 记录一次 Agent 运行：

- `run_id/session_id/started_at/ended_at/outcome/trigger/stop_code`。
- `input_hash/candidate_hash/prompt_hashes_json/models_json`。
- `contract_version/app_version/total_tokens/latency_ms`。
- `write_count/gate_block_count/rework_round/report_json`。

`analytics.ts::startAgentRun` 先插入零值记录，`finishAgentRun` 再聚合模型 tokens/latency/write。loop 按成功 `candidate_updated` 工具结果统计 write，并在报告标记 `writeMetricVersion='tool_result_v1'`；legacy 保持成功 write 模型调用口径，不把两者静默当成同一指标。

### 7.2 工作台 → 指标看板

`AnalyticsPanel.tsx` 当前包含：

1. 日期范围、刷新、导出和手动清理。
2. **7 日交付文章**：北极星指标。
3. **审核与写作漏斗**：提交、候选、交付、确认等阶段。
4. **流失原因**：stop/gate 分布。
5. **审核质量**：反馈覆盖率、逐规则采纳/驳回、驳回理由、阻塞 Pareto、返工。
6. **成本与性能**：总/单篇 tokens、可选 pricingJson 估算、P50/P95、分模型成本。
7. **在线重复审核稳定性**：Jaccard，而非只看单次准确率。
8. **云同步**：成功率、冲突、pending、device；展示成功率时排除 network failure，避免把离线当服务失败。
9. **提示词前后对比**：仅观察性对比，不能声称因果。

### 7.3 导出

- JSON：`{schemaVersion, range, events, runs}`。
- CSV 分节：`events`、`agent_runs`、`model_calls`、`audit_issues`、`metrics_daily`。
- 黄金集 JSON 与 rejected bad-case CSV 来自审核记录，不受当前看板日期范围限制。
- 导出通过浏览器本地 Blob URL 下载，没有“上传到导出服务”的请求。

### 7.4 隐私边界：不要误写成“所有数据只有哈希”

**准确的边界是：`analytics_events` 的事件属性采用白名单，只保留 ID、SHA-256、计数和受控枚举，未知字段如 `text` 会被丢弃。** 但其他表并不只存哈希：

- `agent_runs.report_json` 保存完整 RunReport；loop timeline 可含 write 工具参数（`title/bodyMarkdown`）、模型回复、search snippet、审核 excerpt，因此可能包含正文。
- `audit_records.input_content` 明确保存审核输入全文，`result_json` 保存问题和摘录。
- SHA-256 是无盐内容标识，不是匿名化；短正文可能被字典猜测。
- `analytics_events/agent_runs/audit_records` 可在用户点击同步时上传到自己的账号服务，不是“永不离本机”，但也不是发送给第三方分析平台。
- JSON/CSV、黄金集和 bad-case 导出都可能含正文或摘录，应按私有稿件处理。

API key、IMAP 授权码、邮件正文/附件、generator sessions、内置模板不进入云同步白名单。`workspace_id/account_id` 等身份字段在客户端同步负载边界剔除，服务端仍 fail-closed 拒绝伪造字段。

### 7.5 保留策略与刻意不做的指标

手动清理的本地策略：

| 数据 | 保留规则 |
|---|---|
| analytics_events | 180 天，且最多最新 10,000 条 |
| agent_runs | 365 天，且最多最新 2,000 条 |
| audit_records | 手动清理时最多最新 1,000 条 |

清理在指标页由用户确认后执行，**没有启动时自动清理或定时任务**。删除业务 session 会删除关联 events/runs/golden candidates/audit records，不动草稿。上述操作针对本地 `getDb()`，不代表云端物理擦除，也不会追溯删除既有备份。

刻意不做：DAU/WAU、多人 cohort、LTV、A/B 显著性、阅读时长/page-hidden 跟踪。当前本地单用户样本不足，不能制造增长结论。审核“采纳率”是编辑行为，不等于模型准确率；反馈覆盖不足时必须提示。提示词/模型/输入对比是观察性数据，不作因果证明。

## 8. 多用户、同步、备份与越权边界

### 8.1 账号与会话

- 密码：随机 16-byte salt，scrypt `N=32768,r=8,p=1`，32-byte derived key，64 MiB maxmem；比较使用 timing-safe equal。未知用户也走等成本路径，降低账号枚举差异。
- accounts 保存 username、scrypt hash、workspaceId；不保存明文密码。
- session token 为 32 随机字节 base64url；数据库只存 SHA-256 token hash，7 天过期，每账号保留最近 5 个会话。
- Cookie：`HttpOnly; SameSite=Strict; Path=/foeflow/`，HTTPS 下加 `Secure`；旧 mail-only cookie 会清理/迁移。
- 非 GET 校验 Origin，workspace header 必须匹配 session 账号；未登录接口返回 401，不泄露内部错误。

### 8.2 邮箱解耦与模型 key

163 邮箱配置从 accounts 拆到 `mailboxes`。旧加密配置在事务中迁移后清空 `accounts.mailbox`，保留兼容/回滚路径；未连接邮箱也能创作、审核和导出。

邮箱配置使用 AES-256-GCM、12-byte IV、accountId 作为 AAD；授权码在 sealed config 内。邮箱地址属于明文元数据，不要误称整行全加密。`mail_events` 有 `(uid_validity,uid,status)` 唯一事件结构，**当前没有生产 writer/consumer**，只用于后续邮件触发任务预留。

模型上游固定为 ECNU。服务端从 `process.env.ECNU_API_KEY` 读取并注入 Authorization；浏览器 settings 会删除/返回空 apiKey，web 请求不带上游 key，调用方也不能指定上游 host/path。

### 8.3 行级同步协议

客户端 `syncClient.ts`：

1. 本地 mutation 记录表名、rowId、baseRev、完整 row JSON、deleted 到 `sync_outbox`。
2. 每批最多 500 行；相同 row 的多次 mutation 折叠，batchId 对 mutation IDs 做稳定标识。
3. push 后按确认结果删除 outbox，再以 cursor 循环 pull；拉取应用镜像和 `sync_row_revs`。
4. in-flight 修改不被较早的云端回包覆盖；未确认 outbox 保留，断网恢复后重试。
5. deleted 以 tombstone 同步，不是只删本机。
6. `generated_drafts` 冲突时保留云端原版本，并把本地版本另存随机新 ID 副本；其他表进入冲突列表，由用户保留本地或云端。
7. `analytics_events` 冲突跳过，避免重复统计；内置模板和 `generator-session` 不上传。
8. 请求服务端还有 20 MiB body 上限、表/ID/字段白名单、batch 幂等和账号隔离。

`agentRuntime/modelName/brandColor/enabledAuditRules/hasSeenWelcome/pricingJson` 是允许同步的 settings；API key、邮箱授权、身份字段仍禁止。运行偏好同步后，设置页会重载 settings 并更新本地运行时缓存。

### 8.4 备份与恢复

`mail-server/backup.mjs`：

- 参数：`node backup.mjs <mail.sqlite> <mail-key> <new-backup-directory>`。
- 输出目录必须不存在，避免覆盖旧备份；创建 mode `0700`。
- 源 SQLite 只读打开，使用 `VACUUM INTO` 做服务运行期间的一致性备份。
- 复制原 `mail-key`，数据库和 key 均 chmod `0600`。POSIX 权限位必须在私有目录落实；Windows 还需依赖目录 ACL。

本地示例：

```bash
node mail-server/backup.mjs \
  .foeflow/mail.sqlite \
  "$HOME/.foeflow/mail-key" \
  /path/to/new-private-backup-directory
```

恢复到新的私有目录，复制两者并用原 key 启动。`mail-server/tests/backup.test.mjs` 已在源服务运行时备份，恢复到干净目录，再验证原账号登录、同步草稿正文和加密邮箱配置。**恢复时绝不重新生成 key。**

备份含同步文章、草稿、审核输入和加密邮箱配置，属于私有数据；不要放到 `dist-web/`、Web 发布目录或聊天记录。没有定时备份，保留周期由运维手动决定。

### 8.5 越权测试范围

服务端 12 项测试覆盖：

- 未登录/过期 session、sync 伪造和内部错误脱敏。
- 注册、账号作用域邮箱、加密存储、退出；旧凭据和 cookie 迁移。
- 固定模型上游、账号/IP 限流、SSE、取消向上游传播、上游错误脱敏。
- IMAP 登录/分页/envelope、BODY.PEEK 打开后才标已读、附件原样下载。
- 并发草稿、批次重试、tombstone、跨账号隔离、settings 密钥拒绝与 agentRuntime 允许同步。
- 备份恢复后的登录、加密邮箱与同步数据。

这些测试不证明任意未来表都自动安全。新增同步表/字段时必须同时更新客户端捕获、服务端白名单、隐私审查和跨账号/伪造测试。


## 9. 测试与验收

### 9.1 当前基线与命令

2026-11-23 当前工作树实测：

| 验证 | 命令 | 当前结果 |
|---|---|---|
| 根 Vitest | `npx vitest run` | **731/731**（此前二期基线 730，运行偏好读写新增 1 项） |
| mail-server | `npm test --prefix mail-server` | **12/12** |
| editorial 离线回放 | `npm run editorial:regression` | **19/19**，3 个测试文件 |
| 根类型 | `npx tsc --noEmit` | 通过 |
| audit eval 类型 | `npx tsc --noEmit -p scripts/audit-eval/tsconfig.json` | 通过 |
| layout eval 类型 | `npx tsc --noEmit -p scripts/layout-eval/tsconfig.json` | 通过 |
| 生产构建 | `npm run build:web` | 通过；有 chunk/动态导入警告，见技术债 |

真实付费模型批次不属于日常验收。测试模型全部由 fixture、route mock 或 SSE mock 提供。

### 9.2 离线回放

`npm run editorial:regression` 展开为：

```bash
npx vitest run \
  src/lib/__tests__/editorialReplays.test.ts \
  src/lib/__tests__/editorialLegacyReplays.test.ts \
  src/lib/__tests__/editorialDevelopmentMocks.test.ts
```

它检查原始 R01–R15 模块/操作回放、旧效果 mock、 legacy 行为和交付约束。另有 `src/lib/__tests__/agentLoop.test.ts`、`streamChat.test.ts`、`editorialAuditTool.test.ts` 覆盖：自然聊天不产出 candidate、缺素材拒写、纯审核伪造 write、审核解析失败、人工豁免后伪造 write、一次参数纠正、上下文截断、干净交付和高危停止。

### 9.3 真实浏览器脚本

先启动 `npm run dev:full`，再在另一个终端执行。脚本都访问 `http://127.0.0.1:5173/foeflow/`，模型 route 均被 mock。

| 脚本 | 主要验收点 |
|---|---|
| `scripts/ui-loop-check.mjs` | 从**设置页实际 Select** 切换 legacy/loop、读写持久化；自然聊天、缺素材拒写、纯审核伪造 write、一次审核一次排版；loop→legacy→loop 后消息/runHistory/candidate/完整 session 不变 |
| `scripts/ui-sync-check.mjs` | 默认注册新账号，双浏览器初稿拉取、冲突副本、连续同步、断网写入、运行偏好同步；输出 `RUNTIME_SYNC_OK`、`SYNC_UI_OK` |
| `scripts/ui-delivery-gate-check.mjs` | legacy 的澄清不调用写/审/排版、authoring 不自动交付、干净交付、高危修复、人工豁免及诊断留痕 |
| `scripts/ui-audit-report-check.mjs` | 纯审核原稿不变、采纳/驳回理由码持久化、两轮正文 diff、已修复状态、报告展开/折叠 |
| `scripts/ui-stream-check.mjs` | SSE 首 token、usage/protocol、停止响应和截图；输出 `STREAM_UI_OK` |
| `scripts/ui-agent-redesign-check.mjs` | 桌面三栏、1440/1280/1024 宽度、移动全屏工作台、输入区间距、多轮时序、纯审核和失败卡 |
| `scripts/ui-agent-layout-check.mjs` | 页面横向溢出、审核进入对话流、预览几何、移动 Sheet、关闭再打开 candidate 保留 |
| `scripts/ui-diagnostics-check.mjs` | 长标题 tooltip/截断、删除按钮不裁切、英文诊断默认折叠及展开 |
| `scripts/ui-audit-only-check.mjs` | 较早的纯审核视觉诊断脚本；断言较少，不能替代当前 `ui-audit-report-check` 和 loop 门禁回归 |

示例：

```bash
node scripts/ui-loop-check.mjs
node scripts/ui-delivery-gate-check.mjs
node scripts/ui-audit-report-check.mjs
node scripts/ui-sync-check.mjs
# 复用已有同步测试账号；新环境不要随意复用他人账号
SYNC_USER=sync22049 node scripts/ui-sync-check.mjs
```

可移植性注意：多数历史 UI 脚本硬编码本地测试账号 `sync22049` 和测试密码。新环境需先注册该测试账号，或把脚本改为自己的本地 fixture；不要对生产账号运行。`ui-sync-check` 默认创建带时间戳的新账号，适合干净验收；注册/登录有频率限制，429 不是业务断言失败。旧账号反复跑会积累冲突副本，不能只看数组长度，应看脚本断言或使用新账号。

截图生成不等于视觉验收。至少打开 `scripts/ui-runtime-settings.png`、`ui-loop-delivery.png`、`ui-gate-waiver.png` 检查重叠、裁切、溢出和留白。

### 9.4 CRLF 与 `.gitattributes`

黄金集和部分 fixture 按字节计算 SHA-256。Windows `core.autocrlf=true` 若把 LF 转成 CRLF，会改变输入哈希、fixture 恢复哈希或评估可比性，即使肉眼内容相同。

`.gitattributes` 当前固定：

- `src/lib/__tests__/fixtures/*.json`
- `scripts/audit-eval/golden/*.json`
- `scripts/editorial-eval/fixtures/*.json` / `.jsonl`

以上均为 `text eol=lf`。拉取后可用 `git ls-files --eol <路径>` 检查工作树是否 `w/lf`。**不要通过格式化、换行转换或“修正”黄金集来让测试通过。**

### 9.5 为什么单测全绿仍需真实浏览器

两个实际反例：

1. **云同步 400**：服务端 12 项和根单测通过时，浏览器仍因 `analytics_events.workspace_id` 进入 outbox 而被服务端 `forbidden_field` 拒绝。只有双客户端真实 IndexedDB→API→SQLite 链路才暴露。修复是在客户端采集和发送边界剔除身份字段，并给同步脚本加内容断言，不能只看进程退出码。
2. **loop 开关无入口**：早期脚本直接写 `localStorage.foeflow-agent-runtime`，所以“loop 可切换”测试通过，但用户在设置页没有入口。后来新增 shadcn Select，并把 `ui-loop-check` 改为真实点击选项、同时等待 localStorage 和 settings 落库，才验收用户可完成的路径。

因此验收顺序应是：类型/单测 → 离线 replay → 构建 → 真实浏览器行为 → 截图检查。任何一步都不能替代后一步。

## 10. 目录与关键文件索引

以下行号是 2026-11-23 工作树的入口，后续编辑会漂移；优先点函数名再搜索。

### 10.1 页面与组件

| 文件 | 入口 | 作用 |
|---|---|---|
| [src/pages/Generator.tsx](../src/pages/Generator.tsx#L53) | `Generator`、`confirmFinal` 约 L414 | 三栏 Agent、会话、双运行选择、交付与 CAS |
| [src/pages/Settings.tsx](../src/pages/Settings.tsx#L109) | 同步 L109、运行模式 L226 | 设置、立即同步、真实 loop/legacy 入口 |
| [src/components/generator/ConversationPanel.tsx](../src/components/generator/ConversationPanel.tsx#L60) | 统一时间线 | AI Elements 消息流、RunCard、PromptInput |
| [src/components/generator/AgentRunCard.tsx](../src/components/generator/AgentRunCard.tsx#L14) | 工具标签与时间线 | 流式状态、工具步骤、失败/中断 |
| [src/components/generator/WorkspacePanel.tsx](../src/components/generator/WorkspacePanel.tsx#L42) | 三 Tab L47–57 | 预览/审核/检查 |
| [src/components/generator/PreviewPanel.tsx](../src/components/generator/PreviewPanel.tsx#L45) | 高危 L83、输出锁 L93 | 候选预览、修复/豁免、最终输出 |
| [src/components/AuditReportCard.tsx](../src/components/AuditReportCard.tsx#L9) | diff L9、反馈 L40 | 审核反馈、版本 diff、修复状态 |
| [src/components/generator/EditorialStatusPanel.tsx](../src/components/generator/EditorialStatusPanel.tsx#L1) | 中文诊断映射 | 检查计数、聚合折叠、人工操作 |

### 10.2 Agent 与门禁

| 文件 | 入口 | 作用 |
|---|---|---|
| [src/lib/agentLoop.ts](../src/lib/agentLoop.ts#L31) | `runAgentLoop`；finish L99 | 通用工具循环、投影、timeline、统计版本 |
| [src/lib/agentExecutor.ts](../src/lib/agentExecutor.ts#L31) | 工具注册；执行 L37 | 二次鉴权、结构化 write、审核/排版/提交 |
| [src/lib/streamChat.ts](../src/lib/streamChat.ts#L43) | `streamChat`；修复 L117–136 | SSE 聚合、Schema、一次参数纠正、取消/幂等 |
| [src/lib/editorialController.ts](../src/lib/editorialController.ts#L45) | handoff L45、动作 L53、controller L130 | legacy 有界流程 |
| [src/lib/agentRuntimeMode.ts](../src/lib/agentRuntimeMode.ts#L1) | `get/setAgentRuntimeMode` | 同步运行时缓存，默认 legacy |
| [src/lib/editorialRequirementsGate.ts](../src/lib/editorialRequirementsGate.ts#L25) | `applyRequirementGate` | 最低需求、直接写/虚构留痕 |
| [src/lib/editorialGaps.ts](../src/lib/editorialGaps.ts#L1) | `deriveGaps/buildQuestion` | 缺口、追问与选项 |
| [src/lib/editorialAcceptance.ts](../src/lib/editorialAcceptance.ts#L11) | receipt L11、渲染 L44、验收 L59 | 事实消费与交付机械校验 |
| [src/lib/editorialOutput.ts](../src/lib/editorialOutput.ts#L25) | `requireConfirmedOutput` | 只允许 confirmed 输出、DOCX/草稿字段 |
| [src/lib/xiumiHtml.ts](../src/lib/xiumiHtml.ts#L47) | 白名单 L47、raw 测量 L75、重建 L86 | 排版安全与正文保留 |
| [src/lib/editorialTypes.ts](../src/lib/editorialTypes.ts#L156) | v2 runtime schema | 会话、报告、诊断 gateEffect |
| [src/lib/editorialTypesV3.ts](../src/lib/editorialTypesV3.ts#L67) | AgentMessage/RunReport | loop 消息、timeline、模型调用元数据 |

### 10.3 本地数据、设置与同步

| 文件 | 入口 | 作用 |
|---|---|---|
| [src/lib/browserDb.ts](../src/lib/browserDb.ts#L22) | `openBrowserDb`；sync L132 | SQL.js/IndexedDB、flush、跨标签缓存 |
| [src/hooks/useDb.ts](../src/hooks/useDb.ts#L16) | `getDb` | workspace 数据库单例与表结构 |
| [src/lib/generatorSessionStorage.ts](../src/lib/generatorSessionStorage.ts#L110) | 保存 L110、CAS L125、恢复 L135 | 本地会话持久化与旧数据兼容 |
| [src/lib/settingsStorage.ts](../src/lib/settingsStorage.ts#L32) | load L32、save L71、runtime L95 | 设置默认值、读写、运行偏好立即生效 |
| [src/lib/syncClient.ts](../src/lib/syncClient.ts#L20) | capture L20、sync L57、冲突 L143 | outbox、增量同步、隐私字段剔除 |
| [src/lib/browserDb.ts](../src/lib/browserDb.ts#L273) | `importLegacyWorkspace` | 合并未登录/其他本地快照 |

### 10.4 服务端与运维

| 文件 | 入口 | 作用 |
|---|---|---|
| [mail-server/server.mjs](../mail-server/server.mjs#L46) | 服务创建 L46、同步 L148、路由 L219 | 账号/邮箱/模型/同步 HTTP API |
| [mail-server/store.mjs](../mail-server/store.mjs#L9) | `openStore`；加密 L88 | SQLite schema、scrypt、会话、邮箱加密 |
| [mail-server/imap.mjs](../mail-server/imap.mjs#L1) | IMAP 适配 | 分页、BODY.PEEK、已读、附件 |
| [mail-server/backup.mjs](../mail-server/backup.mjs#L5) | 参数与 VACUUM INTO | 手动一致性备份和权限 |
| [scripts/dev-web.mjs](../scripts/dev-web.mjs#L6) | 默认环境与子进程 | 本地 5173/3000 启动 |
| [vite.config.ts](../vite.config.ts#L22) | base/proxy/test | `/foeflow/`、开发代理、Vitest 配置 |
| [docs/web-deployment.md](web-deployment.md) | 部署/备份章节 | Nginx、systemd、恢复示例 |

### 10.5 评估与统计

| 路径 | 作用 |
|---|---|
| [scripts/audit-eval/run.ts](../scripts/audit-eval/run.ts) | 审核批处理、mock、报告产物 |
| [scripts/audit-eval/score.ts](../scripts/audit-eval/score.ts) | 审核指标、稳定性与比较 |
| [scripts/audit-eval/golden/](../scripts/audit-eval/golden/) | 原 12、扩标 74、合并 86；不要改标注 |
| [scripts/layout-eval/run.ts](../scripts/layout-eval/run.ts) | 自由排版 vs 模板、修复前后指标 |
| [scripts/editorial-eval/replay.ts](../scripts/editorial-eval/replay.ts) | 权威操作、恢复、离线回放 |
| [scripts/editorial-eval/processMetrics.ts](../scripts/editorial-eval/processMetrics.ts) | 过程指标和历史产物重算 |
| [src/lib/analytics.ts](../src/lib/analytics.ts#L43) | 事件和 agent_runs 写入 |
| [src/lib/analyticsMetrics.ts](../src/lib/analyticsMetrics.ts#L114) | 看板聚合 |
| [src/lib/analyticsExport.ts](../src/lib/analyticsExport.ts#L25) | 多表 CSV 导出 |
| [src/lib/analyticsRetention.ts](../src/lib/analyticsRetention.ts#L3) | 手动保留/删除策略 |

## 11. 已知问题与技术债

### 11.1 模型质量与评估限制

1. **通知完整性高误报、段落长度零检出**仍是首要产品问题；v4 的其他低召回规则和危险空结果见第 6 章。
2. v3/v4 coverage 与 issues 存在少量内部不一致：v3 有 3 个 coverage pass 却同规则有 issue；v4 有 3 个 coverage fail 却无对应 issue。当前 coverage 不参与评分，不能把它当作独立正确性证明。
3. 最新真实审核报告是 legacy 提示词评估，不等于最新 loop 在真实模型上的质量。loop、参数定向修复和流式链路本轮只做了 mock 验收，未跑真实付费批次。
4. layout 只有 6 个 mock fixture 报告，没有真实 layout 报告；mock 的 100% 最终指标不能外推为模型排版质量。
5. 机械 FP 是相对冻结标注，不等于人工终审；smoke fixture、暴露历史集也不等于真实用户或 unseen 泛化。

### 11.2 当前检查债

- `scripts/editorial-eval/tsconfig.json` 的**额外**类型检查在 2026-11-23 实测有 **11 个错误**，位于 `deadline-finalization.test.ts`、`derived.ts`、`replay.ts`，包括 `EditorialModelResult` 被当 string、隐式 any 和未使用变量。根 tsc、audit-eval tsc、layout-eval tsc 和 build 通过；不要说三套 eval 配置全部通过。
- 当前 Windows 工作树中的 `scripts/editorial-eval/fixtures/smoke-v1.cases.jsonl`、`smoke-v1.recipe.json`、`smoke-v2.cases.jsonl`、`smoke-v2.recipe.json` 虽被 `.gitattributes` 指定 `eol=lf`，实际检出为 `w/crlf`。这可能改变外部固定 SHA；不要静默转换冻结文件，需在独立变更中确认哈希与恢复策略。
- 多数 UI 脚本硬编码本地测试账号，且部分旧脚本截图多、硬断言少。新环境要整理 fixture 注入和统一通过条件。

### 11.3 运行时与旧数据兼容限制

- `EditorialSessionV3` 中的 v3 类型是增量/shadow contract；现行持久化仍以 v2 `EditorialSession` 加可选 v3 字段为主，不是完整 schemaVersion 3 数据迁移。
- 旧 `creationMode='manual'` 等字段用于读取兼容；当前 UI 不再提供旧手动共创入口。损坏 legacy 状态保留原文并保持锁定，不自动授予确认。
- 旧 RunReport 没有 timeline/writeMetricVersion 仍可读取；统计解释时必须区分 legacy 缺省口径与 loop `tool_result_v1`。
- loop 每次运行只投影 session 和最近消息，未建立独立持久化 AgentMessage 对话表；跨运行完整自然语言历史不会全部回灌。
- 运行模式有 settings 与同步 localStorage 缓存两份表示。设置页/同步会校正缓存，但缓存 key 不是按账号命名；账号切换后的后台一致性仍可改进，不要手动改 localStorage 当产品入口。
- 取消本地 HTTP 会向上游传播 abort，但不能保证已开始的远端推理或计费一定停止。

### 11.4 构建、UI 与性能警告

`npm run build:web` 成功但有非阻塞警告：

- 主 JS chunk 约 1.85 MB（gzip 约 580 KB），超过 500 KB 建议值。
- `editorialOutput.ts` 同时被静态和动态导入，动态导入不能形成独立 chunk。
- Browserslist `caniuse-lite` 数据过旧提示。
- 浏览器控制台可见 AI Elements 动画 `animation` shorthand 与 `animationDelay` 同时设置的 React style 警告；未观察到功能失败，但应清理。

尚未做全面性能 profiling、低端机大数据量 IndexedDB 压测或完整键盘/IME/读屏矩阵验收。长会话的 `finalizedCalls` Set 也没有淘汰策略，属于低优先级内存债。

### 11.5 邮件、同步与运维边界

- 邮件仅支持 163，30 封/页；正文展示上限 1 MiB，附件上限 20 MiB。`mail_events` 只有预留结构，没有触发 Agent 的实现。
- 同步由用户手动点击，不是实时后台同步。非草稿冲突需要人工保留本地/云端；重复冲突测试产生副本是预期，不是去重完成。
- 本地保留清理不等于云端物理擦除，也不会清理既有备份。备份无定时任务，生产备份保留周期和异地策略未定。
- HTML 白名单和正文保留检查不是完整 HTML/CSS 安全审计；模型 review 不是独立事实核查。Word 导出对复杂列表/引用仍有纯文本表达限制。
- 本轮验证的是本地 Vite/mail-server，不是最新生产 Nginx/systemd 部署验收。

### 11.6 文档漂移

旧 `README.md` 的“没有跨设备同步”、旧 `docs/analytics.md` 的“事件永不离本机/未来再做同步”已过时。本文以当前代码为准；接手后应同步修订旧文档，避免把隐私边界和现状写反。

## 12. 下一步路线图

### P0：先修审核有效性，不继续堆提示词字数

1. **通知完整性**：独立复核 v4 涉及 26 篇的 70 个 FP，区分“直接参加/相对日期/非通知文体/额外同规则位置”。如需改标注政策，新建冻结 batch；保留旧 86 篇作为回归。
2. **段落长度**：给规则可执行定义，例如移动端可见字符阈值、允许的标题/引用例外；比较提示词判定与确定性检测，先在小样本验证，再跑同 86 篇 repeat=3。
3. **coverage 一致性**：明确 fail 是否必须对应 issue、pass 是否允许同规则补充 issue，并加解析/评分测试；不要暗中改变当前评分口径。
4. 候选版本必须同时报告 recall、FP、危险空结果、Jaccard、tokens、P50/P95，禁止只汇报召回或成本。

验收目标不应预设为“全部 100%”。先降低通知 FP，同时保持既有召回不显著回退；段落规则必须摆脱全版本 0/18。

### P1：积累真实用户证据，分开评估双运行时

- 在用户明确授权下收集真实编辑任务、采纳/驳回和最终修改，不把私有正文默认加入公开黄金集。
- 建立训练/开发/冻结测试分离，防止反复看 bad cases 后把测试集当训练集。
- 记录素材类型、文章场景、是否虚构授权、人工豁免和反馈覆盖率；低覆盖时不报告“准确率”。
- 用同一批 fixture 分别评 legacy 与 loop，比较交付成功、工具参数错误、write 次数、人工接管、tokens 和时延；真实模型评估需单独批准预算。
- 将真实同步失败、冲突恢复和会话恢复纳入发布前 checklist，而不只追求功能数量。

### P1：邮件触发 Agent（预留，不要直接自动发送）

`mail_events` 可作为幂等起点：

1. 从 IMAP 读取 `uidValidity+uid`，写 pending/processing/done/failed 事件，唯一约束防重复。
2. 仅处理用户明确选择的邮箱/发件人/标签；授权码和邮件内容不写日志、不进入同步。
3. 邮件正文变成受控 evidence，仍走需求门禁、candidate、审核、排版和人工确认。
4. 第一期只生成待确认草稿，不自动回复、不自动发送。提供停止开关、失败重试上限和越权测试。
5. 补“重复 UID 不重复生成、邮箱变更不串账号、附件超限、用户撤销授权”测试。

### P2：工程可选优化

- 拆分主 chunk，统一 `editorialOutput` 导入方式，修复动画 style 警告和过期 Browserslist 数据。
- 清理 editorial-eval 的 11 个类型错误，并把它纳入 CI；统一 UI 测试账号/fixture 注入。
- 设计账号作用域的运行模式缓存和可选后台同步；冲突解决后同步刷新 settings/cache。
- 只有在手动恢复演练稳定后，才考虑定时备份、保留周期和异地副本；自动化不能替代恢复验证。
- 可选多模型适配、协作编辑和定时邮件都应建立在现有门禁上，不另开无门禁写入路径。

## 13. 给面试官/接手人的讲解要点

### 1. 评估闭环，而不是“感觉模型更聪明”

同一个 86 篇冻结集、同一 SHA、repeat=3，比较 v2/v3/v4 的 258 次运行。能同时解释召回 `24.1%→54.2%→59.7%`、v3→v4 output tokens 降约 36.3%、危险空结果 `73.4%→28.0%→17.9%`，也主动展示通知 70 FP 和段落 0/18。体现的是指标设计、成本意识和承认失败的能力。

### 2. 门禁不可绕行，内容主权在代码

自然语言不会成为 candidate；纯审核伪造 write、空素材、旧哈希审核、高危未处理、豁免后再写、未确认导出都被 executor/controller 拒绝。模型只提出内容，编辑才授权事实与最终交付。这是 AI PM 对“概率模型如何进入确定性业务流程”的回答。

### 3. 保留修复前指标，证明基础设施价值

layout raw whitelist 只有 50%、raw 正文保留约 99.38%，修复后才是 100%。如果只展示最终 100%，会错误宣称模型天生安全。raw 与 final 同时呈现，才能证明白名单、重建和内容哈希门的实际贡献。

### 4. 稳定性是独立维度

repeat 不只看平均分，还看完全一致文章、Jaccard、fluctuation、至少一次漏检和危险空结果。v2 的 93.7% Jaccard 并不等于好，因为它大量少报；v4 召回更高但仍需控制波动。体现对生成系统“同一输入是否可靠重复”的理解。

### 5. 真实浏览器验证文化

根 731、服务端 12 和离线 replay 之外，还用双浏览器验证同步、冲突、断网、运行偏好；用实际点击验收设置入口、三栏、移动 Sheet、反馈 diff、流式停止。sync 400 和“只有 localStorage 没有用户开关”两个反例说明：测试必须通过用户真实路径，不能只验证存储层或脚本后门。



