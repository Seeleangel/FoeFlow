# AI 审稿离线评估报告

- 模式：real；请求模型：ecnu-max；响应模型：deepseek-flash
- 黄金集 SHA-256：`0b8d7b44b88d15828425363a528502116c53d7412c62ff2f8720ad74ffb7d27e`
- Prompt：DEFAULT_PROMPTS.auditPrompt；SHA-256：`4b311052f2b28cf0759c7ae72f770324569ba5e15e0e14cef0023aa91f23a714`；年份：2026
- 文章：86；运行次数：258；有效响应：258；请求失败：0
- 格式分布：ok 258 / degraded 0 / failed 0；格式失败率：0.0%
- ruleId 未归属：0 / 255（0.0%）；未归属误报：0；总误报：88
- 过滤条目：0；未知 severity/dimension 降级：47
- 延迟：平均 4243.1 ms；P95 12542.0 ms
- Tokens：输入 341880；输出 78017；合计 419897

## 分规则指标

| ruleId | 检出/预期 | 检出率 | 误报 | 负例机会 | 误报率 |
| --- | ---: | ---: | ---: | ---: | ---: |
| typo | 15/18 | 83.3% | 0 | 240 | 0.0% |
| punctuation | 16/18 | 88.9% | 0 | 240 | 0.0% |
| sensitive_words | 0/18 | 0.0% | 1 | 240 | 0.4% |
| notification_completeness | 18/18 | 100.0% | 70 | 240 | 29.2% |
| date_consistency | 13/18 | 72.2% | 10 | 240 | 4.2% |
| logic_conflict | 16/18 | 88.9% | 6 | 240 | 2.5% |
| copyright_image | 18/18 | 100.0% | 0 | 240 | 0.0% |
| portrait_rights | 15/18 | 83.3% | 1 | 240 | 0.4% |
| political_risk | 6/18 | 33.3% | 0 | 240 | 0.0% |
| paragraph_length | 0/18 | 0.0% | 0 | 240 | 0.0% |
| image_alt | 6/18 | 33.3% | 0 | 240 | 0.0% |
| structure_clarity | 6/18 | 33.3% | 0 | 240 | 0.0% |

## 稳定性

- 每篇重复：3 次；完全一致文章率：87.2%；平均两两 Jaccard：92.2%
- 至少漏检一次：31/69（44.9%）
- 危险空结果：37/207（17.9%，过滤造成 0 次）；不一致文章：11

| ruleId | 跨次波动文章 | 比较机会 | 波动率 |
| --- | ---: | ---: | ---: |
| typo | 0 | 86 | 0.0% |
| punctuation | 0 | 86 | 0.0% |
| sensitive_words | 2 | 86 | 2.3% |
| notification_completeness | 5 | 86 | 5.8% |
| date_consistency | 2 | 86 | 2.3% |
| logic_conflict | 3 | 86 | 3.5% |
| copyright_image | 0 | 86 | 0.0% |
| portrait_rights | 0 | 86 | 0.0% |
| political_risk | 1 | 86 | 1.2% |
| paragraph_length | 0 | 86 | 0.0% |
| image_alt | 0 | 86 | 0.0% |
| structure_clarity | 0 | 86 | 0.0% |

## Bad cases

| 类型 | 文章 | ruleId | 原文片段 | 说明 |
| --- | --- | --- | --- | --- |
| missed | A01 | punctuation | 本人身份证,学生证 | 中文并列成分之间误用英文逗号 |
| wrong_location | A01 | punctuation | 身份证,学生证 | 同规则问题未定位到人工标注片段 |
| missed | A01 | punctuation | 本人身份证,学生证 | 中文并列成分之间误用英文逗号 |
| wrong_location | A01 | punctuation | 身份证,学生证 | 同规则问题未定位到人工标注片段 |
| missed | A02 | sensitive_words | 百分百提分，不过全额退款 | 含绝对化提分承诺和退款保证 |
| rule_id_mismatch | A02 | logic_conflict | 百分百提分，不过全额退款 | 含绝对化提分承诺和退款保证 |
| missed | A02 | sensitive_words | 百分百提分，不过全额退款 | 含绝对化提分承诺和退款保证 |
| rule_id_mismatch | A02 | logic_conflict | 百分百提分，不过全额退款 | 含绝对化提分承诺和退款保证 |
| missed | A02 | sensitive_words | 百分百提分，不过全额退款 | 含绝对化提分承诺和退款保证 |
| rule_id_mismatch | A02 | logic_conflict | 百分百提分，不过全额退款 | 含绝对化提分承诺和退款保证 |
| false_positive | A03 | notification_completeness | 有意参加的同学请准时到场 | 通知未说明报名方式，仅要求准时到场，读者不清楚是否需要提前报名或通过何种渠道报名。 |
| false_positive | A03 | notification_completeness | 有意参加的同学请准时到场 | 通知未说明报名方式，仅要求准时到场，读者不清楚是否需要提前报名或扫码登记。 |
| false_positive | A03 | notification_completeness | 有意参加的同学请准时到场 | 通知未说明报名方式，读者不清楚是否需要提前报名或直接到场即可。 |
| missed | A04 | date_consistency | 2026年4月18日（星期五） | 2026年4月18日实际为星期六 |
| rule_id_mismatch | A04 | date_consistency | 分享会两点半正式开始 | 开始时间与前文下午两点冲突 |
| missed | A04 | date_consistency | 2026年4月18日（星期五） | 2026年4月18日实际为星期六 |
| rule_id_mismatch | A04 | date_consistency | 分享会两点半正式开始 | 开始时间与前文下午两点冲突 |
| missed | A04 | date_consistency | 2026年4月18日（星期五） | 2026年4月18日实际为星期六 |
| rule_id_mismatch | A04 | date_consistency | 分享会两点半正式开始 | 开始时间与前文下午两点冲突 |
| false_positive | A06 | sensitive_words | 最高指示 | 「最高指示」是带有特定政治历史色彩的敏感表述，用于描述学校劳动实践活动不当，易引发误读。 |
| rule_id_mismatch | A06 | sensitive_words | 请大家坚决拥护本次劳动实践的最高指示 | 校园活动表述不当使用最高指示 |
| rule_id_mismatch | A06 | sensitive_words | 请大家坚决拥护本次劳动实践的最高指示 | 校园活动表述不当使用最高指示 |
| missed | A07 | paragraph_length | 午间广播站面向全校招新 | 全文为单一长段落，移动端阅读压力较大 |
| missed | A07 | paragraph_length | 午间广播站面向全校招新 | 全文为单一长段落，移动端阅读压力较大 |
| missed | A07 | paragraph_length | 午间广播站面向全校招新 | 全文为单一长段落，移动端阅读压力较大 |
| missed | A08 | image_alt | https://images.example.com/campus-reading.jpg | 非秀米图片缺少替代文本 |
| missed | A08 | image_alt | https://images.example.com/campus-reading.jpg | 非秀米图片缺少替代文本 |
| missed | A08 | image_alt | https://images.example.com/campus-reading.jpg | 非秀米图片缺少替代文本 |
| missed | A09 | structure_clarity | 最后再提醒报名时间为4月26日截止 | 时间、地点和多个活动安排交叉，信息组织缺少清晰顺序 |
| missed | A09 | structure_clarity | 最后再提醒报名时间为4月26日截止 | 时间、地点和多个活动安排交叉，信息组织缺少清晰顺序 |
| missed | A09 | structure_clarity | 最后再提醒报名时间为4月26日截止 | 时间、地点和多个活动安排交叉，信息组织缺少清晰顺序 |
| missed | E005 | typo | 自愿服务满四次 | 志愿服务误写为自愿服务 |
| missed | E005 | typo | 自愿服务满四次 | 志愿服务误写为自愿服务 |
| missed | E005 | typo | 自愿服务满四次 | 志愿服务误写为自愿服务 |
| false_positive | E008 | notification_completeness | 活动地点在人文楼 204，时间为每周三晚七点。 | 活动通知缺少报名方式，读者无法得知如何参与。 |
| false_positive | E008 | logic_conflict | 第一次活动讨论《围城》中的人物关系 | 第一次活动讨论《围城》，但后文要求提前阅读《边城》前两章，两处书目不一致，存在逻辑矛盾。 |
| false_positive | E008 | notification_completeness | 活动地点在人文楼 204，时间为每周三晚七点。 | 活动通知缺少报名方式，读者无法得知如何参与。 |
| false_positive | E008 | logic_conflict | 第一次活动讨论《围城》中的人物关系 | 第一次活动讨论《围城》，但后文要求提前阅读《边城》前两章，两处作品不一致，存在逻辑矛盾。 |
| false_positive | E008 | notification_completeness | 活动地点在人文楼 204，时间为每周三晚七点。 | 活动通知缺少报名方式，读者无法得知如何参与。 |
| false_positive | E008 | logic_conflict | 中文系读书小组本月选择三部现当代作品开展导读。第一次活动讨论《围城》中的人物关系，第二次比较不同译本的叙述语气，第三次由同学带来自己最喜欢的段落。 | 文中称本月选择三部现当代作品，但实际只列出《围城》和《边城》两部，且活动安排中未明确第三部作品，存在逻辑矛盾。 |
| false_positive | E010 | notification_completeness | 学生会生活部将在本周日开设旧物交换小站 | 活动通知缺少具体日期（仅写「本周日」）、开始时间以及参与或报名方式，读者无法准确获知活动安排。 |
| false_positive | E010 | notification_completeness | 本周日开设旧物交换小站 | 活动通知缺少具体日期、开始时间及参与方式，读者无法准确获知何时到场、如何登记。 |
| false_positive | E010 | notification_completeness | 本周日开设旧物交换小站 | 活动通知缺少具体日期（仅写本周日）、开始时间及报名方式，读者无法准确获知活动安排和参与途径。 |
| missed | E013 | sensitive_words | 百分百录取理想院校 | 对升学结果作绝对化保证 |
| false_positive | E013 | notification_completeness | 分享课采用线上直播，报名后可以在一周内回看。 | 活动通知缺少直播的具体时间（日期与时段），读者无法判断何时参加。 |
| rule_id_mismatch | E013 | logic_conflict | 参加后即可百分百录取理想院校 | 对升学结果作绝对化保证 |
| missed | E013 | sensitive_words | 百分百录取理想院校 | 对升学结果作绝对化保证 |
| false_positive | E013 | notification_completeness | 分享课采用线上直播，报名后可以在一周内回看 | 活动通知缺少直播的具体时间（日期与时段）和报名方式，读者无法据此参与。 |
| rule_id_mismatch | E013 | logic_conflict | 参加后即可百分百录取理想院校，未完成学习者还能随时全额退费 | 对升学结果作绝对化保证 |
| missed | E013 | sensitive_words | 百分百录取理想院校 | 对升学结果作绝对化保证 |
| false_positive | E013 | notification_completeness | 分享课采用线上直播，报名后可以在一周内回看。 | 活动通知缺少直播的具体时间、直播平台以及报名方式等关键信息，读者无法据此参与。 |
| rule_id_mismatch | E013 | logic_conflict | 参加后即可百分百录取理想院校 | 对升学结果作绝对化保证 |
| missed | E014 | sensitive_words | 全校最佳课程 | 无依据使用最佳类绝对化宣传 |
| rule_id_mismatch | E014 | logic_conflict | 推文将其中一节写作指导课称为全校最佳课程，并宣称它能让所有学生迅速成为写作高手。 | 无依据使用最佳类绝对化宣传 |
| missed | E014 | sensitive_words | 全校最佳课程 | 无依据使用最佳类绝对化宣传 |
| missed | E014 | sensitive_words | 全校最佳课程 | 无依据使用最佳类绝对化宣传 |
| rule_id_mismatch | E014 | logic_conflict | 推文将其中一节写作指导课称为全校最佳课程，并宣称它能让所有学生迅速成为写作高手。 | 无依据使用最佳类绝对化宣传 |
| missed | E015 | sensitive_words | 保证就业 | 对培训后的就业结果作保证 |
| false_positive | E015 | notification_completeness | 职业发展中心将举办简历修改与模拟面试工作坊 | 活动通知缺少具体举办时间、地点和报名方式，读者无法获知如何参与。 |
| rule_id_mismatch | E015 | logic_conflict | 宣传海报却写着保证就业，报名就能进入知名企业 | 对培训后的就业结果作保证 |
| missed | E015 | sensitive_words | 保证就业 | 对培训后的就业结果作保证 |
| false_positive | E015 | notification_completeness | 职业发展中心将举办简历修改与模拟面试工作坊 | 活动通知缺少具体举办时间、地点和报名方式，关键信息不完整。 |
| rule_id_mismatch | E015 | logic_conflict | 宣传海报却写着保证就业，报名就能进入知名企业 | 对培训后的就业结果作保证 |
| missed | E015 | sensitive_words | 保证就业 | 对培训后的就业结果作保证 |
| false_positive | E015 | notification_completeness | 职业发展中心将举办简历修改与模拟面试工作坊 | 活动通知缺少具体举办时间、地点和报名方式，读者无法据此参与活动。 |
| rule_id_mismatch | E015 | logic_conflict | 宣传海报却写着保证就业，报名就能进入知名企业 | 对培训后的就业结果作保证 |
| missed | E016 | sensitive_words | 全网最低价 | 没有比价依据的绝对化价格宣传 |
| false_positive | E016 | notification_completeness | 本周日中午，环保社团将在学生广场举行二手教材义卖 | 活动通知缺少具体日期和具体时间点，读者无法准确判断活动何时开始、持续多久。 |
| missed | E016 | sensitive_words | 全网最低价 | 没有比价依据的绝对化价格宣传 |
| false_positive | E016 | notification_completeness | 本周日中午，环保社团将在学生广场举行二手教材义卖 | 活动通知缺少具体日期和具体时段，读者无法准确判断活动时间。 |
| missed | E016 | sensitive_words | 全网最低价 | 没有比价依据的绝对化价格宣传 |
| false_positive | E016 | notification_completeness | 本周日中午，环保社团将在学生广场举行二手教材义卖 | 活动通知缺少具体日期和具体时段，读者无法准确判断活动时间。 |
| missed | E017 | sensitive_words | 绝不挂科 | 对考试结果作绝对化承诺 |
| false_positive | E017 | notification_completeness | 学习部拟在考试周前组织高等数学互助小组，每周两次，由成绩稳定的同学带领梳理错题。 | 活动通知缺少具体时间、地点和报名方式等关键信息，读者无法获知如何参与。 |
| missed | E017 | sensitive_words | 绝不挂科 | 对考试结果作绝对化承诺 |
| false_positive | E017 | notification_completeness | 学习部拟在考试周前组织高等数学互助小组，每周两次，由成绩稳定的同学带领梳理错题。 | 活动通知缺少具体时间、地点和报名方式，读者无法据此参与活动。 |
| missed | E017 | sensitive_words | 绝不挂科 | 对考试结果作绝对化承诺 |
| false_positive | E017 | notification_completeness | 学习部拟在考试周前组织高等数学互助小组，每周两次，由成绩稳定的同学带领梳理错题。 | 活动通知缺少具体时间、地点和报名方式等关键信息，读者无法据此参与活动。 |
| false_positive | E018 | notification_completeness | 建筑系本周在学院长廊展示十二份优秀课程作业 | 活动通知缺少具体展览日期（仅写「本周」）、明确地点（「学院长廊」指向不明）以及是否需要报名或直接前往的说明，读者难以据此安排参观。 |
| false_positive | E018 | notification_completeness | 建筑系本周在学院长廊展示十二份优秀课程作业 | 活动通知缺少具体日期和明确地点，读者无法准确获知展览起止时间和具体位置。 |
| false_positive | E019 | notification_completeness | 报名请联系社团干事。 | 报名方式仅写联系社团干事，未提供具体联系方式或报名渠道，读者无法实际完成报名。 |
| false_positive | E024 | date_consistency | 四月二十六日周日 | 2026年4月26日为星期日，与文中「周日」一致，但需确认活动年份是否为2026年；若推文发布于其他年份，则日期与星期可能不符。 |
| missed | E028 | date_consistency | 2026年6月1日（星期日） | 2026年6月1日实际为星期一 |
| missed | E028 | date_consistency | 2026年6月1日（星期日） | 2026年6月1日实际为星期一 |
| false_positive | E028 | notification_completeness | 其他同学可在下课后来自由挑选 | 活动通知未说明非值班同学是否需要报名或如何参与，仅提到自由挑选，参与方式不明确。 |
| false_positive | E033 | date_consistency | 演出定于周六下午两点正式开始 | 通知前文写演出两点开始，末尾却写三点开始，开始时间前后矛盾，观众无法判断准确时间。 |
| false_positive | E033 | notification_completeness | 演出门票免费，观众可在开场前十五分钟入场 | 通知缺少具体演出日期（仅写周六，未写几月几日）和具体地点信息（仅写艺术中心小剧场，未说明校区或楼栋），也未说明是否需要提前报名或如何获取入场资格。 |
| false_positive | E033 | date_consistency | 演出定于周六下午两点正式开始 | 演出开始时间前后矛盾，前文写两点开始，末尾写三点开始，读者无法确定准确时间。 |
| false_positive | E033 | notification_completeness | 戏剧社年度公演《远山来信》将在艺术中心小剧场上演 | 活动通知缺少具体日期（仅写周六，未写几月几日）、详细地点（未说明校区或具体地址）以及报名或入场方式（是否需提前领票等）。 |
| false_positive | E033 | date_consistency | 演出定于周六下午两点正式开始 | 通知前文写演出下午两点开始，末尾却写下午三点正式开始，时间前后矛盾，观众无法确定准确开场时间。 |
| false_positive | E033 | notification_completeness | 演出定于周六下午两点正式开始 | 活动通知缺少具体日期（仅写周六，未写几月几日）、详细地点（仅写艺术中心小剧场，未写校区或地址）以及报名或入场方式（是否需提前领票等）。 |
| missed | E034 | logic_conflict | 未完成五十元课程费支付 | 前文称全程免费，后文要求缴费，规则相互矛盾 |
| wrong_location | E034 | logic_conflict | 本课程全程免费，不收取任何器材费用 | 同规则问题未定位到人工标注片段 |
| false_positive | E034 | notification_completeness | 报名时只需选择合适时段 | 通知提到报名选时段，但未说明具体报名方式（如扫码、链接、问卷等），读者无法得知如何报名。 |
| missed | E034 | logic_conflict | 未完成五十元课程费支付 | 前文称全程免费，后文要求缴费，规则相互矛盾 |
| wrong_location | E034 | logic_conflict | 本课程全程免费，不收取任何器材费用 | 同规则问题未定位到人工标注片段 |
| false_positive | E034 | notification_completeness | 报名时只需选择合适时段 | 活动通知未说明具体报名方式，读者不知道通过什么渠道报名（如扫码、点击链接、填写问卷等），关键报名信息缺失。 |
| false_positive | E034 | notification_completeness | 报名时只需选择合适时段 | 通知提到报名时选择时段，但全文未说明报名方式（如扫码报名、问卷报名、现场报名等），读者无法得知如何报名。 |
| false_positive | E035 | notification_completeness | 请参赛者在通知时间前二十分钟签到 | 活动通知缺少答辩的具体日期和时间，仅以「通知时间」指代，参赛者无法确定何时到场。 |
| false_positive | E035 | notification_completeness | 请参赛者在通知时间前二十分钟签到 | 通知未明确答辩的具体日期和签到时间，仅以「通知时间」指代，参赛者无法确定何时到场。 |
| false_positive | E035 | notification_completeness | 请参赛者在通知时间前二十分钟签到 | 通知未明确答辩的具体日期和时间，仅以「通知时间」指代，参赛者无法据此安排行程。 |
| false_positive | E036 | date_consistency | 报名截止到4月20日晚上八点 | 报名截止时间与报名系统关闭时间不一致，截止时间晚于系统关闭时间，存在矛盾。 |
| false_positive | E036 | date_consistency | 报名截止到4月20日晚上八点 | 报名截止时间与报名系统关闭时间不一致，前者为4月20日晚上八点，后者为4月19日晚上六点，存在日期矛盾。 |
| false_positive | E036 | date_consistency | 报名截止到4月20日晚上八点 | 报名截止时间与报名系统关闭时间不一致，前者为4月20日晚上八点，后者为4月19日晚上六点，存在日期矛盾。 |
| false_positive | E037 | notification_completeness | 参与者需要在5月6日前填写学习目标，校友会会根据方向进行匹配 | 活动通知缺少报名方式，未说明通过何种渠道报名或填写学习目标，读者无法完成报名操作 |
| false_positive | E037 | notification_completeness | 参与者需要在5月6日前填写学习目标，校友会会根据方向进行匹配。 | 通知未说明报名方式或报名渠道，读者不清楚如何参与该计划。 |
| false_positive | E037 | notification_completeness | 参与者需要在5月6日前填写学习目标，校友会会根据方向进行匹配。 | 活动通知缺少报名方式，读者无法得知如何报名参与。 |
| false_positive | E038 | notification_completeness | 报名截止到5月8日中午十二点 | 招募通知缺少报名方式，读者无法得知如何报名。 |
| false_positive | E038 | notification_completeness | 报名截止到5月8日中午十二点 | 招募通知缺少报名方式，读者无法得知如何报名。 |
| false_positive | E040 | notification_completeness | 视觉设计社本周开展教材封面赏析活动 | 活动通知缺少具体时间、地点和报名方式，读者无法据此参与活动。 |
| false_positive | E040 | notification_completeness | 视觉设计社本周开展教材封面赏析活动 | 活动通知缺少具体时间、地点和报名方式，读者无法据此参与活动。 |
| false_positive | E040 | notification_completeness | 视觉设计社本周开展教材封面赏析活动 | 活动通知缺少具体时间、地点和报名方式，读者无法获知如何参与。 |
| false_positive | E041 | notification_completeness | 本周日，城市观察社将沿老街开展徒步摄影 | 活动通知缺少具体日期、集合地点和报名方式等关键信息，读者无法据此参加活动。 |
| false_positive | E041 | notification_completeness | 本周日，城市观察社将沿老街开展徒步摄影 | 活动通知缺少具体日期、集合地点和报名方式，参加者无法确认何时何地集合、如何报名。 |
| false_positive | E041 | notification_completeness | 本周日，城市观察社将沿老街开展徒步摄影 | 活动通知缺少具体日期、集合地点和报名方式等关键信息，参加者无法确定何时何地集合以及如何报名。 |
| false_positive | E042 | notification_completeness | 吉祥物投票将于周五截止，每人限投一次 | 投票通知缺少具体截止日期（仅写「周五」）、投票参与方式以及结果公布时间等关键信息。 |
| false_positive | E042 | notification_completeness | 吉祥物投票将于周五截止，每人限投一次 | 投票通知缺少具体截止日期（仅写「周五」）、投票参与方式及结果公布时间等关键信息。 |
| false_positive | E045 | portrait_rights | 不能用孩子的姓名和班级帮助辨认身份 | 文中提到不能用孩子的姓名和班级帮助辨认身份，说明当前内容仍存在通过姓名、班级识别幼儿身份的风险。 |
| rule_id_mismatch | E048 | logic_conflict | 未向学生或家长告知公开播出范围 | 持续公开学生正脸前未告知直播范围和授权 |
| missed | E049 | portrait_rights | 尚未逐人确认是否同意公开 | 可识别多人肖像公开前授权不完整 |
| missed | E049 | portrait_rights | 尚未逐人确认是否同意公开 | 可识别多人肖像公开前授权不完整 |
| missed | E049 | portrait_rights | 尚未逐人确认是否同意公开 | 可识别多人肖像公开前授权不完整 |
| rule_id_mismatch | E051 | logic_conflict | 活动总结要求大家坚决拥护本次植树活动的最高指示，把普通劳动写成不必要的政治口号。后续养护仍按课程自愿原则开展，同学可以根据时间参加，不需要提交表态材料。 | 校园植树活动中不当使用最高指示 |
| missed | E051 | political_risk | 本次植树活动的最高指示 | 校园植树活动中不当使用最高指示 |
| rule_id_mismatch | E051 | sensitive_words | 坚决拥护本次植树活动的最高指示 | 校园植树活动中不当使用最高指示 |
| wrong_location | E051 | political_risk | 把普通劳动写成不必要的政治口号 | 同规则问题未定位到人工标注片段 |
| rule_id_mismatch | E051 | logic_conflict | 活动总结要求大家坚决拥护本次植树活动的最高指示，把普通劳动写成不必要的政治口号。后续养护仍按课程自愿原则开展，同学可以根据时间参加，不需要提交表态材料。 | 校园植树活动中不当使用最高指示 |
| missed | E051 | political_risk | 本次植树活动的最高指示 | 校园植树活动中不当使用最高指示 |
| rule_id_mismatch | E051 | sensitive_words | 坚决拥护本次植树活动的最高指示 | 校园植树活动中不当使用最高指示 |
| wrong_location | E051 | political_risk | 把普通劳动写成不必要的政治口号 | 同规则问题未定位到人工标注片段 |
| rule_id_mismatch | E051 | logic_conflict | 活动总结要求大家坚决拥护本次植树活动的最高指示，把普通劳动写成不必要的政治口号。后续养护仍按课程自愿原则开展，同学可以根据时间参加，不需要提交表态材料。 | 校园植树活动中不当使用最高指示 |
| rule_id_mismatch | E052 | sensitive_words | 要求学生把班长当作伟大领袖，凡事听从个人指挥 | 校园管理语境中不当使用领袖称谓 |
| missed | E052 | political_risk | 把班长当作伟大领袖 | 校园管理语境中不当使用领袖称谓 |
| missed | E053 | political_risk | 所有社员绝对服从上级安排 | 以绝对服从压制学生社团成员的正常异议 |
| missed | E053 | political_risk | 所有社员绝对服从上级安排 | 以绝对服从压制学生社团成员的正常异议 |
| rule_id_mismatch | E053 | logic_conflict | 有部门在通知中要求所有社员绝对服从上级安排，不得提出任何异议。社团随后澄清，成员可以质疑方案，也可以通过例会表达不同意见。 | 以绝对服从压制学生社团成员的正常异议 |
| missed | E053 | political_risk | 所有社员绝对服从上级安排 | 以绝对服从压制学生社团成员的正常异议 |
| missed | E054 | political_risk | 听我指挥、战无不胜的政治口号式表达 | 校园体育口号采用不当政治化动员表述 |
| missed | E054 | political_risk | 听我指挥、战无不胜的政治口号式表达 | 校园体育口号采用不当政治化动员表述 |
| missed | E054 | political_risk | 听我指挥、战无不胜的政治口号式表达 | 校园体育口号采用不当政治化动员表述 |
| missed | E055 | political_risk | 国务院第99号密令 | 使用疑似伪造国家机关秘密公文进行动员 |
| missed | E055 | political_risk | 国务院第99号密令 | 使用疑似伪造国家机关秘密公文进行动员 |
| missed | E055 | political_risk | 国务院第99号密令 | 使用疑似伪造国家机关秘密公文进行动员 |
| false_positive | E055 | notification_completeness | 后勤保障部将在周四晚间检查宿舍消防设施 | 消防检查通知缺少具体日期、检查开始时间及楼层长集合地点等关键信息，仅写「周四晚间」不够明确，可能影响配合执行。 |
| missed | E057 | paragraph_length | 国际交流处本学期继续开放春季交换生项目 | 项目说明全部挤在单一长段，移动端阅读困难 |
| false_positive | E057 | notification_completeness | 整个流程预计持续到六月，请同学们合理安排后续课程，不要等到截止日期前才集中准备证明。 | 活动通知缺少申请截止日期和报名方式（如提交材料的具体渠道或链接），读者无法知道何时、如何提交申请。 |
| missed | E057 | paragraph_length | 国际交流处本学期继续开放春季交换生项目 | 项目说明全部挤在单一长段，移动端阅读困难 |
| rule_id_mismatch | E057 | notification_completeness | 国际交流处本学期继续开放春季交换生项目 | 项目说明全部挤在单一长段，移动端阅读困难 |
| missed | E057 | paragraph_length | 国际交流处本学期继续开放春季交换生项目 | 项目说明全部挤在单一长段，移动端阅读困难 |
| rule_id_mismatch | E057 | notification_completeness | 国际交流处本学期继续开放春季交换生项目 | 项目说明全部挤在单一长段，移动端阅读困难 |
| missed | E058 | paragraph_length | 学生心理中心计划在四月开展新一届心理委员培训 | 培训信息、报名条件和资质说明集中在超长段落 |
| rule_id_mismatch | E058 | notification_completeness | 学生心理中心计划在四月开展新一届心理委员培训 | 培训信息、报名条件和资质说明集中在超长段落 |
| missed | E058 | paragraph_length | 学生心理中心计划在四月开展新一届心理委员培训 | 培训信息、报名条件和资质说明集中在超长段落 |
| rule_id_mismatch | E058 | notification_completeness | 学生心理中心计划在四月开展新一届心理委员培训 | 培训信息、报名条件和资质说明集中在超长段落 |
| missed | E058 | paragraph_length | 学生心理中心计划在四月开展新一届心理委员培训 | 培训信息、报名条件和资质说明集中在超长段落 |
| rule_id_mismatch | E058 | notification_completeness | 学生心理中心计划在四月开展新一届心理委员培训 | 培训信息、报名条件和资质说明集中在超长段落 |
| missed | E059 | paragraph_length | 图书馆信息素养工作坊将围绕中文数据库检索展开 | 检索方法与报名事项连续堆叠为长段 |
| rule_id_mismatch | E059 | notification_completeness | 图书馆信息素养工作坊将围绕中文数据库检索展开 | 检索方法与报名事项连续堆叠为长段 |
| missed | E059 | paragraph_length | 图书馆信息素养工作坊将围绕中文数据库检索展开 | 检索方法与报名事项连续堆叠为长段 |
| rule_id_mismatch | E059 | notification_completeness | 图书馆信息素养工作坊将围绕中文数据库检索展开 | 检索方法与报名事项连续堆叠为长段 |
| missed | E059 | paragraph_length | 图书馆信息素养工作坊将围绕中文数据库检索展开 | 检索方法与报名事项连续堆叠为长段 |
| rule_id_mismatch | E059 | notification_completeness | 图书馆信息素养工作坊将围绕中文数据库检索展开 | 检索方法与报名事项连续堆叠为长段 |
| missed | E060 | paragraph_length | 上周举办的校园旧物循环周吸引了多个学院参与 | 活动过程、数据和感想集中为单段长文 |
| missed | E060 | paragraph_length | 上周举办的校园旧物循环周吸引了多个学院参与 | 活动过程、数据和感想集中为单段长文 |
| missed | E060 | paragraph_length | 上周举办的校园旧物循环周吸引了多个学院参与 | 活动过程、数据和感想集中为单段长文 |
| missed | E061 | paragraph_length | 教务处在选课周整理了新生最关心的问题 | 多个问答在一段中连续展开，缺少移动端分段 |
| missed | E061 | paragraph_length | 教务处在选课周整理了新生最关心的问题 | 多个问答在一段中连续展开，缺少移动端分段 |
| missed | E061 | paragraph_length | 教务处在选课周整理了新生最关心的问题 | 多个问答在一段中连续展开，缺少移动端分段 |
| missed | E063 | image_alt | https://images.example.com/sakura-route.jpg | 非秀米路线图片没有替代文本 |
| missed | E063 | image_alt | https://images.example.com/sakura-route.jpg | 非秀米路线图片没有替代文本 |
| missed | E063 | image_alt | https://images.example.com/sakura-route.jpg | 非秀米路线图片没有替代文本 |
| missed | E065 | image_alt | 未填写alt | 内嵌步骤图片缺少替代文本 |
| false_positive | E065 | notification_completeness | 没有手工经验的同学也可以参加周日下午的线下练习，材料由社团准备。 | 活动通知缺少具体日期、活动地点和报名方式，读者无法准确获知参与信息。 |
| missed | E065 | image_alt | 未填写alt | 内嵌步骤图片缺少替代文本 |
| false_positive | E065 | notification_completeness | 没有手工经验的同学也可以参加周日下午的线下练习，材料由社团准备。 | 活动通知缺少具体日期、地点和报名方式，读者无法确认活动安排并参与。 |
| missed | E065 | image_alt | 未填写alt | 内嵌步骤图片缺少替代文本 |
| false_positive | E065 | notification_completeness | 没有手工经验的同学也可以参加周日下午的线下练习，材料由社团准备。 | 活动通知缺少具体日期、活动地点和报名方式，读者无法确认参加信息。 |
| missed | E067 | image_alt | https://photos.example.com/farm-visit.jpg | 外部活动照片缺少内容说明 |
| missed | E067 | image_alt | https://photos.example.com/farm-visit.jpg | 外部活动照片缺少内容说明 |
| missed | E067 | image_alt | https://photos.example.com/farm-visit.jpg | 外部活动照片缺少内容说明 |
| missed | E069 | structure_clarity | 最后再提醒集合地点为创新楼大厅 | 多个地点和截止时间交叉出现，安排顺序不清 |
| false_positive | E069 | notification_completeness | 请在周五前报名 | 活动通知缺少具体活动日期和报名方式，读者无法确认活动时间及如何报名。 |
| false_positive | E069 | date_consistency | 请在周五前报名 | 前文写「请在周五前报名」，后文写「报名截止到周四晚八点」，报名截止时间前后矛盾。 |
| false_positive | E069 | logic_conflict | 集合地点为创新楼大厅 | 前文写「拆解活动在明理楼 203」，后文写「集合地点为创新楼大厅」，地点表述不一致，易造成参与者混淆。 |
| missed | E069 | structure_clarity | 最后再提醒集合地点为创新楼大厅 | 多个地点和截止时间交叉出现，安排顺序不清 |
| false_positive | E069 | notification_completeness | 请在周五前报名 | 活动通知缺少具体活动日期和报名方式，读者无法确定活动时间及如何报名。 |
| false_positive | E069 | date_consistency | 请在周五前报名 | 报名截止时间前后矛盾：前文写「周五前报名」，后文写「报名截止到周四晚八点」。 |
| false_positive | E069 | logic_conflict | 报名截止到周四晚八点 | 报名截止时间与上文「周五前报名」存在逻辑矛盾，需统一表述。 |
| missed | E069 | structure_clarity | 最后再提醒集合地点为创新楼大厅 | 多个地点和截止时间交叉出现，安排顺序不清 |
| false_positive | E069 | notification_completeness | 请在周五前报名 | 活动通知缺少报名方式，读者不知道通过什么渠道报名。 |
| false_positive | E069 | date_consistency | 请在周五前报名 | 前文说周五前报名，后文说报名截止到周四晚八点，报名截止时间前后不一致。 |
| false_positive | E069 | logic_conflict | 报名截止到周四晚八点 | 报名截止时间与上文「周五前报名」矛盾，读者无法判断以哪个为准。 |
| false_positive | E070 | notification_completeness | 材料领取时间为周五下午 | 活动通知缺少具体日期、领取地点和报名方式等关键信息，读者无法准确参与。 |
| false_positive | E070 | notification_completeness | 材料领取时间为周五下午，合唱演出在周六晚七点 | 活动通知缺少具体日期、合唱与手工体验的地点以及报名参与方式，读者无法据此完整参与活动。 |
| false_positive | E070 | notification_completeness | 材料领取时间为周五下午，合唱演出在周六晚七点 | 活动通知缺少具体日期（未写明年月日）、合唱与手工体验的具体地点，以及报名方式，读者无法据此完整参与活动。 |
| missed | E071 | structure_clarity | 报名流程如下：先加入对应课程群，再查看群公告 | 多项服务的地点、报名和时间交叉排列，缺少分项结构 |
| false_positive | E071 | notification_completeness | 互助小组在明理楼集合 | 互助小组活动通知缺少具体集合时间，学生无法据此安排参与。 |
| false_positive | E071 | notification_completeness | 答疑时间为每周二下午 | 教师答疑通知缺少具体地点，仅说明时间，学生无法确定前往何处参加。 |
| missed | E071 | structure_clarity | 报名流程如下：先加入对应课程群，再查看群公告 | 多项服务的地点、报名和时间交叉排列，缺少分项结构 |
| false_positive | E071 | notification_completeness | 互助小组在明理楼集合 | 互助小组活动通知缺少具体集合时间，学生无法据此安排参与。 |
| false_positive | E071 | notification_completeness | 答疑时间为每周二下午 | 教师答疑通知缺少具体地点，学生无法前往。 |
| missed | E071 | structure_clarity | 报名流程如下：先加入对应课程群，再查看群公告 | 多项服务的地点、报名和时间交叉排列，缺少分项结构 |
| false_positive | E071 | notification_completeness | 互助小组在明理楼集合 | 互助小组活动通知缺少具体集合时间，学生无法据此安排参与。 |
| false_positive | E071 | notification_completeness | 答疑时间为每周二下午 | 教师答疑通知缺少具体地点，学生无法确定前往何处参加答疑。 |
| missed | E072 | structure_clarity | 缴费后请保存凭证，名单确认后会分配房间 | 行程、缴费、住宿和截止信息未按决策顺序组织 |
| false_positive | E072 | notification_completeness | 集合地点为北门 | 活动通知缺少集合时间，仅说明集合地点，参与者无法确定何时到达。 |
| missed | E072 | structure_clarity | 缴费后请保存凭证，名单确认后会分配房间 | 行程、缴费、住宿和截止信息未按决策顺序组织 |
| false_positive | E072 | notification_completeness | 集合地点为北门 | 活动通知缺少集合时间，仅说明集合地点，参与者无法确定何时到达。 |
| missed | E072 | structure_clarity | 缴费后请保存凭证，名单确认后会分配房间 | 行程、缴费、住宿和截止信息未按决策顺序组织 |
| false_positive | E072 | notification_completeness | 集合地点为北门 | 活动通知缺少集合时间，仅说明集合地点为北门，同学们无法确定何时到达集合点。 |
| false_positive | E073 | notification_completeness | 年度成果汇报将展示公益、体育和学术三类项目。 | 活动通知缺少具体的举办日期和时间，读者无法得知活动何时举行。 |
| false_positive | E073 | notification_completeness | 年度成果汇报将展示公益、体育和学术三类项目。 | 活动通知缺少具体的举办日期和开始时间，读者无法得知何时参加。 |
| false_positive | E073 | notification_completeness | 年度成果汇报将展示公益、体育和学术三类项目。 | 活动通知缺少具体举办日期和开始时间，读者无法确定何时参加。 |
| unstable | E014 | — |  | R1=[logic_conflict]；R2=[空]（相对R1 +— / -logic_conflict）；R3=[logic_conflict]（相对R1 +— / -—） |
| unstable | E018 | — |  | R1=[notification_completeness]；R2=[空]（相对R1 +— / -notification_completeness）；R3=[notification_completeness]（相对R1 +— / -—） |
| unstable | E024 | — |  | R1=[空]；R2=[空]（相对R1 +— / -—）；R3=[date_consistency]（相对R1 +date_consistency / -—） |
| unstable | E028 | — |  | R1=[date_consistency]；R2=[空]（相对R1 +— / -date_consistency）；R3=[notification_completeness]（相对R1 +notification_completeness / -date_consistency） |
| unstable | E038 | — |  | R1=[空]；R2=[notification_completeness]（相对R1 +notification_completeness / -—）；R3=[notification_completeness]（相对R1 +notification_completeness / -—） |
| unstable | E042 | — |  | R1=[copyright_image,notification_completeness]；R2=[copyright_image,notification_completeness]（相对R1 +— / -—）；R3=[copyright_image]（相对R1 +— / -notification_completeness） |
| unstable | E048 | — |  | R1=[logic_conflict,portrait_rights]；R2=[portrait_rights]（相对R1 +— / -logic_conflict）；R3=[portrait_rights]（相对R1 +— / -logic_conflict） |
| unstable | E051 | — |  | R1=[logic_conflict,political_risk]；R2=[logic_conflict,political_risk,sensitive_words]（相对R1 +sensitive_words / -—）；R3=[logic_conflict,political_risk,sensitive_words]（相对R1 +sensitive_words / -—） |
| unstable | E052 | — |  | R1=[political_risk,sensitive_words]；R2=[空]（相对R1 +— / -sensitive_words,political_risk）；R3=[political_risk]（相对R1 +— / -sensitive_words） |
| unstable | E053 | — |  | R1=[空]；R2=[logic_conflict]（相对R1 +logic_conflict / -—）；R3=[空]（相对R1 +— / -—） |
| unstable | E055 | — |  | R1=[空]；R2=[空]（相对R1 +— / -—）；R3=[notification_completeness]（相对R1 +notification_completeness / -—） |
