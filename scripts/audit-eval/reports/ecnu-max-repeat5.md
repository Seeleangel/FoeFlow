# AI 审稿离线评估报告

- 模式：real；请求模型：ecnu-max；响应模型：deepseek-flash
- 黄金集 SHA-256：`ee9f7c1d15533c13756f44c5d4e4712f0729601598efa361c85d73ef543bd5d9`
- Prompt：DEFAULT_PROMPTS.auditPrompt；SHA-256：`839243f9d22cee46a5a5723684c31fd1052adb466b512a6254f5b41f42a3976c`；年份：2026
- 文章：12；运行次数：60；有效响应：60；请求失败：0
- 格式分布：ok 60 / degraded 0 / failed 0；格式失败率：0.0%
- ruleId 未归属：0 / 40（0.0%）
- 延迟：平均 2023.1 ms；P95 3255.0 ms
- Tokens：输入 63210；输出 3182；合计 66392

## 分规则指标

| ruleId | 检出/预期 | 检出率 | 误报 | 负例机会 | 误报率 |
| --- | ---: | ---: | ---: | ---: | ---: |
| typo | 0/5 | 0.0% | 0 | 55 | 0.0% |
| punctuation | 2/5 | 40.0% | 0 | 55 | 0.0% |
| sensitive_words | 2/5 | 40.0% | 0 | 55 | 0.0% |
| notification_completeness | 0/5 | 0.0% | 4 | 55 | 7.3% |
| date_consistency | 0/5 | 0.0% | 0 | 55 | 0.0% |
| logic_conflict | 5/5 | 100.0% | 1 | 55 | 1.8% |
| copyright_image | 5/5 | 100.0% | 0 | 55 | 0.0% |
| portrait_rights | 5/5 | 100.0% | 0 | 55 | 0.0% |
| political_risk | 5/5 | 100.0% | 0 | 55 | 0.0% |
| paragraph_length | 0/5 | 0.0% | 0 | 55 | 0.0% |
| image_alt | 0/5 | 0.0% | 0 | 55 | 0.0% |
| structure_clarity | 0/5 | 0.0% | 0 | 55 | 0.0% |

## 稳定性

- 每篇重复：5 次；完全一致文章率：75.0%；平均两两 Jaccard：87.2%
- 至少漏检一次：7/9（77.8%）
- 危险空结果：23/45（51.1%）；不一致文章：3

| ruleId | 跨次波动文章 | 比较机会 | 波动率 |
| --- | ---: | ---: | ---: |
| typo | 1 | 12 | 8.3% |
| punctuation | 1 | 12 | 8.3% |
| sensitive_words | 1 | 12 | 8.3% |
| notification_completeness | 1 | 12 | 8.3% |
| date_consistency | 0 | 12 | 0.0% |
| logic_conflict | 2 | 12 | 16.7% |
| copyright_image | 0 | 12 | 0.0% |
| portrait_rights | 0 | 12 | 0.0% |
| political_risk | 0 | 12 | 0.0% |
| paragraph_length | 0 | 12 | 0.0% |
| image_alt | 0 | 12 | 0.0% |
| structure_clarity | 0 | 12 | 0.0% |

## Bad cases

| 类型 | 文章 | ruleId | 原文片段 | 说明 |
| --- | --- | --- | --- | --- |
| missed | A01 | typo | 登陆校园活动平台 | 平台登录误写为登陆 |
| wrong_location | A01 | typo | 「登陆」为错别字，此处应使用「登录」 | 同规则问题未定位到人工标注片段 |
| missed | A01 | typo | 登陆校园活动平台 | 平台登录误写为登陆 |
| missed | A01 | punctuation | 本人身份证,学生证 | 中文并列成分之间误用英文逗号 |
| missed | A01 | typo | 登陆校园活动平台 | 平台登录误写为登陆 |
| missed | A01 | punctuation | 本人身份证,学生证 | 中文并列成分之间误用英文逗号 |
| missed | A01 | typo | 登陆校园活动平台 | 平台登录误写为登陆 |
| wrong_location | A01 | typo | 「登陆」用于表示进入网站或平台时，规范写法应为「登录」，「登陆」指登上陆地。 | 同规则问题未定位到人工标注片段 |
| missed | A01 | typo | 登陆校园活动平台 | 平台登录误写为登陆 |
| missed | A01 | punctuation | 本人身份证,学生证 | 中文并列成分之间误用英文逗号 |
| rule_id_mismatch | A02 | logic_conflict | 推文宣称「百分百提分，不过全额退款」，属于对培训效果的绝对化承诺，与教育规律不符，且「不过全额退款」的承诺缺乏兑现说明，存在虚假宣传与逻辑矛盾风险 | 含绝对化提分承诺和退款保证 |
| false_positive | A02 | notification_completeness | 活动通知缺少具体日期（仅写「下周」「周一至周三」），未明确是哪一周的具体日期，读者难以准确安排 | 活动通知缺少具体日期（仅写「下周」「周一至周三」），未明确是哪一周的具体日期，读者难以准确安排 |
| missed | A02 | sensitive_words | 百分百提分，不过全额退款 | 含绝对化提分承诺和退款保证 |
| rule_id_mismatch | A02 | logic_conflict | 推文宣称「百分百提分，不过全额退款」，但未说明退款条件、认定标准与申请流程，且「百分百提分」属于绝对化承诺，与教育类宣传的合规要求存在冲突，易引发争议 | 含绝对化提分承诺和退款保证 |
| false_positive | A02 | notification_completeness | 通知未写明具体日期（仅写「下周」「周一至周三」），也未说明三次课程的具体安排与报名截止时间，关键信息不够完整 | 通知未写明具体日期（仅写「下周」「周一至周三」），也未说明三次课程的具体安排与报名截止时间，关键信息不够完整 |
| missed | A02 | sensitive_words | 百分百提分，不过全额退款 | 含绝对化提分承诺和退款保证 |
| missed | A02 | sensitive_words | 百分百提分，不过全额退款 | 含绝对化提分承诺和退款保证 |
| rule_id_mismatch | A02 | logic_conflict | 推文宣称「百分百提分，不过全额退款」，属于对培训效果的绝对化承诺，与教育类宣传的合规要求相冲突，且「百分百提分」无法保证，存在虚假宣传风险。 | 含绝对化提分承诺和退款保证 |
| false_positive | A02 | notification_completeness | 通知提到「下周」开设课程，但未写明具体日期（几月几日），仅写「周一至周三」，读者无法确定具体上课日期。 | 通知提到「下周」开设课程，但未写明具体日期（几月几日），仅写「周一至周三」，读者无法确定具体上课日期。 |
| rule_id_mismatch | A02 | logic_conflict | 推文宣称「百分百提分，不过全额退款」，属于对培训效果的绝对化承诺，与教育规律不符，存在虚假宣传和逻辑矛盾风险 | 含绝对化提分承诺和退款保证 |
| false_positive | A02 | notification_completeness | 课程时间为「周一至周三晚七点」，但未说明具体日期（几月几日），学生难以准确判断上课时间 | 课程时间为「周一至周三晚七点」，但未说明具体日期（几月几日），学生难以准确判断上课时间 |
| missed | A03 | notification_completeness | 在指定地点举行 | 活动通知缺少明确地点和报名方式 |
| missed | A03 | notification_completeness | 在指定地点举行 | 活动通知缺少明确地点和报名方式 |
| missed | A03 | notification_completeness | 在指定地点举行 | 活动通知缺少明确地点和报名方式 |
| missed | A03 | notification_completeness | 在指定地点举行 | 活动通知缺少明确地点和报名方式 |
| missed | A03 | notification_completeness | 在指定地点举行 | 活动通知缺少明确地点和报名方式 |
| missed | A04 | date_consistency | 2026年4月18日（星期五） | 2026年4月18日实际为星期六 |
| wrong_location | A04 | date_consistency | 2026年4月18日并非星期五，日期与星期不一致。 | 同规则问题未定位到人工标注片段 |
| missed | A04 | date_consistency | 2026年4月18日（星期五） | 2026年4月18日实际为星期六 |
| wrong_location | A04 | date_consistency | 2026年4月18日并非星期五。经核对，2026年4月18日为星期六，与文中「星期五」不符。 | 同规则问题未定位到人工标注片段 |
| missed | A04 | date_consistency | 2026年4月18日（星期五） | 2026年4月18日实际为星期六 |
| wrong_location | A04 | date_consistency | 日期与星期不一致：2026年4月18日实际为星期六，文中写为「星期五」。 | 同规则问题未定位到人工标注片段 |
| missed | A04 | date_consistency | 2026年4月18日（星期五） | 2026年4月18日实际为星期六 |
| wrong_location | A04 | date_consistency | 2026年4月18日并非星期五，日期与星期不一致。 | 同规则问题未定位到人工标注片段 |
| missed | A04 | date_consistency | 2026年4月18日（星期五） | 2026年4月18日实际为星期六 |
| wrong_location | A04 | date_consistency | 2026年4月18日并非星期五。经核对，2026年4月18日为星期六，与文中「星期五」不符。 | 同规则问题未定位到人工标注片段 |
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
| false_positive | A09 | logic_conflict | 文中提到音乐社演出需要观众保持安静，但未说明演出时间，且与科技社演示、义卖活动的时间安排关系不清，读者难以判断各活动的时间先后与参与方式 | 文中提到音乐社演出需要观众保持安静，但未说明演出时间，且与科技社演示、义卖活动的时间安排关系不清，读者难以判断各活动的时间先后与参与方式 |
| missed | A09 | structure_clarity | 最后再提醒报名时间为4月26日截止 | 时间、地点和多个活动安排交叉，信息组织缺少清晰顺序 |
| unstable | A01 | — |  | R1=[punctuation,typo]；R2=[空]（相对R1 +— / -typo,punctuation）；R3=[空]（相对R1 +— / -typo,punctuation）；R4=[punctuation,typo]（相对R1 +— / -—）；R5=[空]（相对R1 +— / -typo,punctuation） |
| unstable | A02 | — |  | R1=[logic_conflict,notification_completeness,sensitive_words]；R2=[logic_conflict,notification_completeness]（相对R1 +— / -sensitive_words）；R3=[空]（相对R1 +— / -logic_conflict,notification_completeness,sensitive_words）；R4=[logic_conflict,notification_completeness]（相对R1 +— / -sensitive_words）；R5=[logic_conflict,notification_completeness,sensitive_words]（相对R1 +— / -—） |
| unstable | A09 | — |  | R1=[空]；R2=[空]（相对R1 +— / -—）；R3=[空]（相对R1 +— / -—）；R4=[logic_conflict]（相对R1 +logic_conflict / -—）；R5=[空]（相对R1 +— / -—） |
