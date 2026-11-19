# FoeFlow 本地产品指标体系（P1）

## 设计原则

FoeFlow 当前是单用户、单浏览器、本地优先产品。指标首先回答「一次内容任务是否真正交付、在哪一步流失、AI 是否帮了忙」，而不是追求访问量。所有事件只写入当前工作区的 SQL.js，并通过既有 IndexedDB 快照持久化；没有网络上传，也不引入第三方分析服务。

数据分三层：原始事件用于还原任务路径，Agent RunReport 用于解释模型过程，审核记录用于计算审核质量。相同事实只保存一次：审核 usage/反馈复用 `audit_records`，模型调用与停止码复用 `agent_runs.report_json`，不重复埋点。

## 指标分层与决策价值

### 北极星：周交付成稿数

7 日内发生 `editor_confirmed`，且同一会话随后出现任一 `draft_saved`、`html_copied` 或 `word_exported`，按 `session_id` 去重。只确认不交付不计入，避免把内部状态误当用户价值。它决定是否继续投入「写作到交付」主链路。

### 两级漏斗

- 审核：提交 → 审核完成 → 任一反馈。提交按审核 session 去重；完成是有审核记录的会话；反馈是至少一条采纳或驳回。反馈率帮助判断结果是否可读、是否值得人工处理。
- 写作：提交 → `agent_runs.outcome=ready` → 确认 → 交付。它区分模型失败、质量门禁未通过与用户未导出三种流失。
- 流失表按 Agent `stop_code` 与审核 `errorCode` 分组，直接决定下一轮修预算、格式协议还是输入引导。

### AI 质量

离线黄金集继续负责分规则召回、误报、定位错误和跨次稳定性。线上审核记录补充采纳率、驳回率及驳回理由，用来发现真实分布与种子集差异。采纳率不是准确率：它描述用户接受行为，必须结合离线人工标注解释。

### 成本与性能

`agent_runs` 汇总 token、端到端延迟、write 次数、门禁阻断和返工轮次；`report_json.modelCalls` 保留各阶段明细。用于判断成本来自初稿、修复还是审核，以及预算是否被无效循环消耗。

### 稳定性

重复跑批的 ruleId Jaccard、至少一次漏检、危险空结果与分规则波动沿用离线报告，不由单次线上结果推断。单次「无问题」没有足够证据支持稿件干净。

### 使用深度

页面访问、保存、复制、导出用于理解功能组合，不用于推断留存。只看明确行为，不采集阅读时长或页面隐藏轨迹。

## 事件字典

所有事件名为 `domain_action`，properties 为 camelCase。公共字段：`event_id/name/occurred_at/workspace_id/app_session_id/session_id/run_id/audit_id/draft_id/schema_version/properties_json`。

| 事件 | 关键属性 | 触发时机 |
| --- | --- | --- |
| `app_opened` | `appVersion` | 应用初始化 |
| `page_viewed` | `page` | 页面导航成功 |
| `content_submitted` | `flow,inputType,inputHash,charCount,sessionId` | 用户提交审核或写作输入 |
| `audit_failed` | `inputType,inputHash,errorCode,sessionId` | 审核失败 |
| `editor_confirmed` | `contentHash,sessionId` | 确认状态持久化成功后 |
| `draft_saved` | `mode,contentHash,sessionId,draftId` | 草稿保存成功后 |
| `html_copied` | `contentHash,sessionId` | clipboard Promise 成功后 |
| `word_exported` | `contentHash,sessionId` | Word 文件生成并触发下载后 |

审核结果、usage、反馈不另建事件；模型调用、停止码不另建事件，避免重复计数。

## 表结构

### `analytics_events`

`event_id TEXT PK`、`name TEXT`、`occurred_at INTEGER`、`workspace_id/app_session_id TEXT`、`session_id/run_id/audit_id/draft_id TEXT NULL`、`schema_version INTEGER`、`properties_json TEXT`。索引为 `(name,occurred_at)` 与 `(session_id,occurred_at)`。

### `agent_runs`

`run_id PK`、`session_id`、`started_at`、`ended_at`、`outcome`、`trigger`、`stop_code`、`input_hash`、`candidate_hash`、`prompt_hashes_json`、`models_json`、`contract_version`、`app_version`、`total_tokens`、`latency_ms`、`write_count`、`gate_block_count`、`rework_round`、`report_json`。启动插入，结束按 run_id 幂等更新；同一编辑会话的多次运行不会互相覆盖。

`audit_records` 另增 `session_id/input_hash/prompt_hash`，用于关联审核漏斗和 prompt 版本。旧记录这些字段为 null，不参与需要关联 ID 的新指标。

## 隐私边界

事件只存 ID、SHA-256、计数和受控枚举。不存正文、prompt 原文、邮箱、API key 或请求头。输入哈希用于判断同一内容是否重复，不能从哈希反推出正文。完整 `report_json` 只含现有运行契约、模型元数据、停止码和诊断，不把 WriterContext 或原始素材写入分析表。导出在本地生成，不上传。

## 保留策略

P1 不自动删除历史数据，避免破坏用户复盘与离线评估。P2 起采用明确保留策略：事件保留 180 天且最多 10000 条，Agent 运行保留 365 天且最多 2000 条；应用启动不自动清理，用户在指标页导出备份并确认后才删除最旧数据。审核记录只能由用户手动清理到最新 1000 条，草稿不自动删除。删除业务会话会级联删除关联事件、运行和待回流样本，但不删除草稿。

## 分期

- **P1（本版）**：两张表、统一 track、核心事件、Agent 运行历史、JSON/CSV 导出、北极星与两级漏斗。
- **P2**：按规则线上反馈趋势、成本/延迟分位、prompt 版本观察性对比、更多时间窗口。
- **P3**：在样本与授权允许时接入受控后端聚合、跨设备同步和更完整质量看板。

本版**不做 DAU/WAU、多用户分群、队列留存、LTV、A/B 显著性**：单用户本地样本无法支持这些统计口径，做出来只会制造确定性幻觉。

不同输入、模型或 prompt 的线上对比只能算**观察性对比**，会受稿件难度、输入长度和人工选择影响。需要因果结论时，必须使用同一黄金集、固定 prompt、重复运行与离线回放，不将相关关系写成提升证明。
