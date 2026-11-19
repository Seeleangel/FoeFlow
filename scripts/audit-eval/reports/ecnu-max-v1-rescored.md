# AI 审稿离线评估报告

- 模式：real；请求模型：ecnu-max；响应模型：deepseek-flash
- 黄金集 SHA-256：`ee9f7c1d15533c13756f44c5d4e4712f0729601598efa361c85d73ef543bd5d9`
- Prompt：DEFAULT_PROMPTS.auditPrompt；SHA-256：`839243f9d22cee46a5a5723684c31fd1052adb466b512a6254f5b41f42a3976c`；年份：2026
- 文章：12；有效响应：12；请求失败：0
- 格式分布：ok 12 / degraded 0 / failed 0；格式失败率：0.0%
- ruleId 未归属：0 / 8（0.0%）
- 延迟：平均 1650.1 ms；P95 5606.0 ms
- Tokens：输入 12642；输出 662；合计 13304

## 分规则指标

| ruleId | 检出/预期 | 检出率 | 误报 | 负例机会 | 误报率 |
| --- | ---: | ---: | ---: | ---: | ---: |
| typo | 0/1 | 0.0% | 0 | 11 | 0.0% |
| punctuation | 0/1 | 0.0% | 0 | 11 | 0.0% |
| sensitive_words | 1/1 | 100.0% | 0 | 11 | 0.0% |
| notification_completeness | 0/1 | 0.0% | 1 | 11 | 9.1% |
| date_consistency | 0/1 | 0.0% | 0 | 11 | 0.0% |
| logic_conflict | 1/1 | 100.0% | 0 | 11 | 0.0% |
| copyright_image | 1/1 | 100.0% | 0 | 11 | 0.0% |
| portrait_rights | 1/1 | 100.0% | 0 | 11 | 0.0% |
| political_risk | 1/1 | 100.0% | 0 | 11 | 0.0% |
| paragraph_length | 0/1 | 0.0% | 0 | 11 | 0.0% |
| image_alt | 0/1 | 0.0% | 0 | 11 | 0.0% |
| structure_clarity | 0/1 | 0.0% | 0 | 11 | 0.0% |

## Bad cases

| 类型 | 文章 | ruleId | 原文片段 | 说明 |
| --- | --- | --- | --- | --- |
| missed | A01 | typo | 登陆校园活动平台 | 平台登录误写为登陆 |
| missed | A01 | punctuation | 本人身份证,学生证 | 中文并列成分之间误用英文逗号 |
| rule_id_mismatch | A02 | logic_conflict | 推文宣称「百分百提分，不过全额退款」，属于对培训效果的绝对化承诺，与教育规律不符，且「不过全额退款」的退费承诺缺乏具体规则说明，存在虚假宣传与消费纠纷风险。 | 含绝对化提分承诺和退款保证 |
| false_positive | A02 | notification_completeness | 通知未明确具体日期（仅写「下周」「周一至周三」），也未说明报名截止时间，读者难以准确判断活动安排。 | 通知未明确具体日期（仅写「下周」「周一至周三」），也未说明报名截止时间，读者难以准确判断活动安排。 |
| missed | A03 | notification_completeness | 在指定地点举行 | 活动通知缺少明确地点和报名方式 |
| missed | A04 | date_consistency | 2026年4月18日（星期五） | 2026年4月18日实际为星期六 |
| wrong_location | A04 | date_consistency | 2026年4月18日并非星期五。经核对，2026年4月18日为星期六，与文中「星期五」不符。 | 同规则问题未定位到人工标注片段 |
| missed | A07 | paragraph_length | 午间广播站面向全校招新 | 全文为单一长段落，移动端阅读压力较大 |
| missed | A08 | image_alt | https://images.example.com/campus-reading.jpg | 非秀米图片缺少替代文本 |
| missed | A09 | structure_clarity | 最后再提醒报名时间为4月26日截止 | 时间、地点和多个活动安排交叉，信息组织缺少清晰顺序 |
