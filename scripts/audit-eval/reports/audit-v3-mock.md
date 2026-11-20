# AI 审稿离线评估报告

- 模式：mock；请求模型：ecnu-max；响应模型：mock-model
- 黄金集 SHA-256：`0b8d7b44b88d15828425363a528502116c53d7412c62ff2f8720ad74ffb7d27e`
- Prompt：DEFAULT_PROMPTS.auditPrompt；SHA-256：`24f9fe12873f1c10e48da2ae12645855b5d2d5f0f9d72c379ef4957936d0e641`；年份：2026
- 文章：86；运行次数：86；有效响应：86；请求失败：0
- 格式分布：ok 86 / degraded 0 / failed 0；格式失败率：0.0%
- ruleId 未归属：0 / 72（0.0%）；未归属误报：0；总误报：0
- 过滤条目：0；未知 severity/dimension 降级：0
- 延迟：平均 0.2 ms；P95 1.0 ms
- Tokens：输入 14202；输出 14184；合计 28386

## 分规则指标

| ruleId | 检出/预期 | 检出率 | 误报 | 负例机会 | 误报率 |
| --- | ---: | ---: | ---: | ---: | ---: |
| typo | 6/6 | 100.0% | 0 | 80 | 0.0% |
| punctuation | 6/6 | 100.0% | 0 | 80 | 0.0% |
| sensitive_words | 6/6 | 100.0% | 0 | 80 | 0.0% |
| notification_completeness | 6/6 | 100.0% | 0 | 80 | 0.0% |
| date_consistency | 6/6 | 100.0% | 0 | 80 | 0.0% |
| logic_conflict | 6/6 | 100.0% | 0 | 80 | 0.0% |
| copyright_image | 6/6 | 100.0% | 0 | 80 | 0.0% |
| portrait_rights | 6/6 | 100.0% | 0 | 80 | 0.0% |
| political_risk | 6/6 | 100.0% | 0 | 80 | 0.0% |
| paragraph_length | 6/6 | 100.0% | 0 | 80 | 0.0% |
| image_alt | 6/6 | 100.0% | 0 | 80 | 0.0% |
| structure_clarity | 6/6 | 100.0% | 0 | 80 | 0.0% |

## 稳定性

- 每篇重复：1 次；完全一致文章率：—；平均两两 Jaccard：—
- 至少漏检一次：0/69（0.0%）
- 危险空结果：0/69（0.0%，过滤造成 0 次）；不一致文章：0

| ruleId | 跨次波动文章 | 比较机会 | 波动率 |
| --- | ---: | ---: | ---: |
| typo | 0 | 0 | 0.0% |
| punctuation | 0 | 0 | 0.0% |
| sensitive_words | 0 | 0 | 0.0% |
| notification_completeness | 0 | 0 | 0.0% |
| date_consistency | 0 | 0 | 0.0% |
| logic_conflict | 0 | 0 | 0.0% |
| copyright_image | 0 | 0 | 0.0% |
| portrait_rights | 0 | 0 | 0.0% |
| political_risk | 0 | 0 | 0.0% |
| paragraph_length | 0 | 0 | 0.0% |
| image_alt | 0 | 0 | 0.0% |
| structure_clarity | 0 | 0 | 0.0% |

## Bad cases

无。
