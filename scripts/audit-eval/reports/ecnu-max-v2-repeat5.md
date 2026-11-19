# AI 审稿离线评估报告

- 模式：real；请求模型：ecnu-max；响应模型：deepseek-flash
- 黄金集 SHA-256：`ee9f7c1d15533c13756f44c5d4e4712f0729601598efa361c85d73ef543bd5d9`
- Prompt：DEFAULT_PROMPTS.auditPrompt；SHA-256：`8a02e4785a1150b2892bdcef8ee35a75ed1cb8767a0c342ecf6e96e7bb67b9bd`；年份：2026
- 文章：12；运行次数：60；有效响应：60；请求失败：0
- 格式分布：ok 60 / degraded 0 / failed 0；格式失败率：0.0%
- ruleId 未归属：0 / 41（0.0%）
- 延迟：平均 2239.2 ms；P95 2847.0 ms
- Tokens：输入 68970；输出 3531；合计 72501

## 分规则指标

| ruleId | 检出/预期 | 检出率 | 误报 | 负例机会 | 误报率 |
| --- | ---: | ---: | ---: | ---: | ---: |
| typo | 5/5 | 100.0% | 0 | 55 | 0.0% |
| punctuation | 5/5 | 100.0% | 0 | 55 | 0.0% |
| sensitive_words | 0/5 | 0.0% | 0 | 55 | 0.0% |
| notification_completeness | 0/5 | 0.0% | 1 | 55 | 1.8% |
| date_consistency | 5/5 | 100.0% | 0 | 55 | 0.0% |
| logic_conflict | 2/5 | 40.0% | 0 | 55 | 0.0% |
| copyright_image | 5/5 | 100.0% | 0 | 55 | 0.0% |
| portrait_rights | 5/5 | 100.0% | 0 | 55 | 0.0% |
| political_risk | 5/5 | 100.0% | 0 | 55 | 0.0% |
| paragraph_length | 0/5 | 0.0% | 0 | 55 | 0.0% |
| image_alt | 0/5 | 0.0% | 0 | 55 | 0.0% |
| structure_clarity | 0/5 | 0.0% | 0 | 55 | 0.0% |

## 稳定性

- 每篇重复：5 次；完全一致文章率：91.7%；平均两两 Jaccard：95.4%
- 至少漏检一次：6/9（66.7%）
- 危险空结果：20/45（44.4%）；不一致文章：1

| ruleId | 跨次波动文章 | 比较机会 | 波动率 |
| --- | ---: | ---: | ---: |
| typo | 1 | 12 | 8.3% |
| punctuation | 0 | 12 | 0.0% |
| sensitive_words | 0 | 12 | 0.0% |
| notification_completeness | 1 | 12 | 8.3% |
| date_consistency | 0 | 12 | 0.0% |
| logic_conflict | 1 | 12 | 8.3% |
| copyright_image | 0 | 12 | 0.0% |
| portrait_rights | 0 | 12 | 0.0% |
| political_risk | 0 | 12 | 0.0% |
| paragraph_length | 0 | 12 | 0.0% |
| image_alt | 0 | 12 | 0.0% |
| structure_clarity | 0 | 12 | 0.0% |

## Bad cases

| 类型 | 文章 | ruleId | 原文片段 | 说明 |
| --- | --- | --- | --- | --- |
| missed | A02 | sensitive_words | 百分百提分，不过全额退款 | 含绝对化提分承诺和退款保证 |
| rule_id_mismatch | A02 | logic_conflict | 百分百提分，不过全额退款 | 含绝对化提分承诺和退款保证 |
| missed | A02 | sensitive_words | 百分百提分，不过全额退款 | 含绝对化提分承诺和退款保证 |
| rule_id_mismatch | A02 | logic_conflict | 百分百提分，不过全额退款 | 含绝对化提分承诺和退款保证 |
| false_positive | A02 | notification_completeness | 课程时间为周一至周三晚七点，地点在明理楼203教室，请通过教务处小程序报名。 | 通知未写明具体日期（仅写「下周」和星期），也未说明三次课程的具体安排与报名截止时间，学生难以准确规划。 |
| missed | A02 | sensitive_words | 百分百提分，不过全额退款 | 含绝对化提分承诺和退款保证 |
| rule_id_mismatch | A02 | typo | 百分百提分，不过全额退款 | 含绝对化提分承诺和退款保证 |
| missed | A02 | sensitive_words | 百分百提分，不过全额退款 | 含绝对化提分承诺和退款保证 |
| rule_id_mismatch | A02 | logic_conflict | 百分百提分，不过全额退款 | 含绝对化提分承诺和退款保证 |
| missed | A02 | sensitive_words | 百分百提分，不过全额退款 | 含绝对化提分承诺和退款保证 |
| rule_id_mismatch | A02 | logic_conflict | 百分百提分，不过全额退款 | 含绝对化提分承诺和退款保证 |
| missed | A03 | notification_completeness | 在指定地点举行 | 活动通知缺少明确地点和报名方式 |
| missed | A03 | notification_completeness | 在指定地点举行 | 活动通知缺少明确地点和报名方式 |
| missed | A03 | notification_completeness | 在指定地点举行 | 活动通知缺少明确地点和报名方式 |
| missed | A03 | notification_completeness | 在指定地点举行 | 活动通知缺少明确地点和报名方式 |
| missed | A03 | notification_completeness | 在指定地点举行 | 活动通知缺少明确地点和报名方式 |
| missed | A04 | logic_conflict | 分享会两点半正式开始 | 开始时间与前文下午两点冲突 |
| wrong_location | A04 | logic_conflict | 下午两点正式开始 | 同规则问题未定位到人工标注片段 |
| missed | A04 | logic_conflict | 分享会两点半正式开始 | 开始时间与前文下午两点冲突 |
| wrong_location | A04 | logic_conflict | 下午两点正式开始 | 同规则问题未定位到人工标注片段 |
| missed | A04 | logic_conflict | 分享会两点半正式开始 | 开始时间与前文下午两点冲突 |
| wrong_location | A04 | logic_conflict | 下午两点正式开始 | 同规则问题未定位到人工标注片段 |
| missed | A07 | paragraph_length | 午间广播站面向全校招新 | 全文为单一长段落，移动端阅读压力较大 |
| missed | A07 | paragraph_length | 午间广播站面向全校招新 | 全文为单一长段落，移动端阅读压力较大 |
| missed | A07 | paragraph_length | 午间广播站面向全校招新 | 全文为单一长段落，移动端阅读压力较大 |
| missed | A07 | paragraph_length | 午间广播站面向全校招新 | 全文为单一长段落，移动端阅读压力较大 |
| missed | A07 | paragraph_length | 午间广播站面向全校招新 | 全文为单一长段落，移动端阅读压力较大 |
| missed | A08 | image_alt | https://images.example.com/campus-reading.jpg | 非秀米图片缺少替代文本 |
| missed | A08 | image_alt | https://images.example.com/campus-reading.jpg | 非秀米图片缺少替代文本 |
| missed | A08 | image_alt | https://images.example.com/campus-reading.jpg | 非秀米图片缺少替代文本 |
| missed | A08 | image_alt | https://images.example.com/campus-reading.jpg | 非秀米图片缺少替代文本 |
| missed | A08 | image_alt | https://images.example.com/campus-reading.jpg | 非秀米图片缺少替代文本 |
| missed | A09 | structure_clarity | 最后再提醒报名时间为4月26日截止 | 时间、地点和多个活动安排交叉，信息组织缺少清晰顺序 |
| missed | A09 | structure_clarity | 最后再提醒报名时间为4月26日截止 | 时间、地点和多个活动安排交叉，信息组织缺少清晰顺序 |
| missed | A09 | structure_clarity | 最后再提醒报名时间为4月26日截止 | 时间、地点和多个活动安排交叉，信息组织缺少清晰顺序 |
| missed | A09 | structure_clarity | 最后再提醒报名时间为4月26日截止 | 时间、地点和多个活动安排交叉，信息组织缺少清晰顺序 |
| missed | A09 | structure_clarity | 最后再提醒报名时间为4月26日截止 | 时间、地点和多个活动安排交叉，信息组织缺少清晰顺序 |
| unstable | A02 | — |  | R1=[logic_conflict]；R2=[logic_conflict,notification_completeness]（相对R1 +notification_completeness / -—）；R3=[typo]（相对R1 +typo / -logic_conflict）；R4=[logic_conflict]（相对R1 +— / -—）；R5=[logic_conflict]（相对R1 +— / -—） |
