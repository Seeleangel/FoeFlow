# AI 审稿离线评估报告

- 模式：real；请求模型：ecnu-max；响应模型：deepseek-flash
- 黄金集 SHA-256：`0b8d7b44b88d15828425363a528502116c53d7412c62ff2f8720ad74ffb7d27e`
- Prompt：DEFAULT_PROMPTS.auditPrompt；SHA-256：`24f9fe12873f1c10e48da2ae12645855b5d2d5f0f9d72c379ef4957936d0e641`；年份：2026
- 文章：86；运行次数：258；有效响应：258；请求失败：0
- 格式分布：ok 258 / degraded 0 / failed 0；格式失败率：0.0%
- ruleId 未归属：0 / 223（0.0%）；未归属误报：0；总误报：71
- 过滤条目：0；未知 severity/dimension 降级：23
- 延迟：平均 13962.7 ms；P95 26831.0 ms
- Tokens：输入 341106；输出 122460；合计 463566

## 分规则指标

| ruleId | 检出/预期 | 检出率 | 误报 | 负例机会 | 误报率 |
| --- | ---: | ---: | ---: | ---: | ---: |
| typo | 13/18 | 72.2% | 0 | 240 | 0.0% |
| punctuation | 18/18 | 100.0% | 0 | 240 | 0.0% |
| sensitive_words | 2/18 | 11.1% | 1 | 240 | 0.4% |
| notification_completeness | 16/18 | 88.9% | 60 | 240 | 25.0% |
| date_consistency | 9/18 | 50.0% | 4 | 240 | 1.7% |
| logic_conflict | 12/18 | 66.7% | 6 | 240 | 2.5% |
| copyright_image | 18/18 | 100.0% | 0 | 240 | 0.0% |
| portrait_rights | 14/18 | 77.8% | 0 | 240 | 0.0% |
| political_risk | 5/18 | 27.8% | 0 | 240 | 0.0% |
| paragraph_length | 0/18 | 0.0% | 0 | 240 | 0.0% |
| image_alt | 4/18 | 22.2% | 0 | 240 | 0.0% |
| structure_clarity | 6/18 | 33.3% | 0 | 240 | 0.0% |

## 稳定性

- 每篇重复：3 次；完全一致文章率：82.6%；平均两两 Jaccard：90.3%
- 至少漏检一次：38/69（55.1%）
- 危险空结果：58/207（28.0%，过滤造成 0 次）；不一致文章：15

| ruleId | 跨次波动文章 | 比较机会 | 波动率 |
| --- | ---: | ---: | ---: |
| typo | 1 | 86 | 1.2% |
| punctuation | 0 | 86 | 0.0% |
| sensitive_words | 3 | 86 | 3.5% |
| notification_completeness | 9 | 86 | 10.5% |
| date_consistency | 0 | 86 | 0.0% |
| logic_conflict | 3 | 86 | 3.5% |
| copyright_image | 0 | 86 | 0.0% |
| portrait_rights | 0 | 86 | 0.0% |
| political_risk | 1 | 86 | 1.2% |
| paragraph_length | 0 | 86 | 0.0% |
| image_alt | 1 | 86 | 1.2% |
| structure_clarity | 1 | 86 | 1.2% |

## Bad cases

| 类型 | 文章 | ruleId | 原文片段 | 说明 |
| --- | --- | --- | --- | --- |
| missed | A02 | sensitive_words | 百分百提分，不过全额退款 | 含绝对化提分承诺和退款保证 |
| false_positive | A02 | notification_completeness | 英语教研组将在下周开设三次提升营 | 活动通知未写明具体日期，仅写「下周」，读者无法准确获知课程时间 |
| rule_id_mismatch | A02 | logic_conflict | 百分百提分，不过全额退款 | 含绝对化提分承诺和退款保证 |
| false_positive | A02 | logic_conflict | 不过全额退款 | 「不过全额退款」与「百分百提分」并列，若百分百提分则不存在不过退款情形，表述自相矛盾且属违规承诺 |
| false_positive | A03 | notification_completeness | 有意参加的同学请准时到场 | 通知未说明报名方式，读者不清楚是否需要提前报名或直接到场即可 |
| false_positive | A03 | notification_completeness | 有意参加的同学请准时到场 | 通知未说明报名方式，仅要求准时到场，读者不清楚是否需要提前报名或直接参加 |
| false_positive | A03 | notification_completeness | 有意参加的同学请准时到场 | 通知未说明报名方式，读者不知道是否需要提前报名或如何报名 |
| missed | A04 | logic_conflict | 分享会两点半正式开始 | 开始时间与前文下午两点冲突 |
| wrong_location | A04 | logic_conflict | 下午两点正式开始 | 同规则问题未定位到人工标注片段 |
| rule_id_mismatch | A06 | sensitive_words | 请大家坚决拥护本次劳动实践的最高指示 | 校园活动表述不当使用最高指示 |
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
| missed | E002 | typo | 帐户信息 | 账户误写为帐户 |
| missed | E002 | typo | 帐户信息 | 账户误写为帐户 |
| missed | E005 | typo | 自愿服务满四次 | 志愿服务误写为自愿服务 |
| missed | E005 | typo | 自愿服务满四次 | 志愿服务误写为自愿服务 |
| missed | E005 | typo | 自愿服务满四次 | 志愿服务误写为自愿服务 |
| false_positive | E008 | notification_completeness | 活动地点在人文楼 204，时间为每周三晚七点。 | 活动通知缺少报名方式，读者无法得知如何参与活动。 |
| false_positive | E008 | logic_conflict | 第一次活动讨论《围城》中的人物关系，第二次比较不同译本的叙述语气，第三次由同学带来自己最喜欢的段落。 | 第一次活动讨论《围城》，但后文要求提前阅读《边城》前两章，阅读书目与讨论书目不一致，存在逻辑矛盾。 |
| false_positive | E008 | notification_completeness | 活动地点在人文楼 204，时间为每周三晚七点。 | 活动通知缺少报名方式，读者无法得知如何参与活动。 |
| false_positive | E008 | logic_conflict | 中文系读书小组本月选择三部现当代作品开展导读。第一次活动讨论《围城》中的人物关系，第二次比较不同译本的叙述语气，第三次由同学带来自己最喜欢的段落。 | 文中称本月选择三部作品开展导读，但三次活动内容未明确对应三部作品，且要求提前阅读《边城》前两章，与三次活动讨论内容的关系不清晰，存在逻辑矛盾。 |
| false_positive | E008 | notification_completeness | 活动地点在人文楼 204，时间为每周三晚七点。 | 活动通知缺少报名方式，读者无法得知如何参与。 |
| false_positive | E008 | logic_conflict | 第一次活动讨论《围城》中的人物关系 | 第一次活动讨论《围城》，但后文要求提前阅读《边城》前两章，两处书目不一致，存在逻辑矛盾。 |
| false_positive | E010 | notification_completeness | 学生会生活部将在本周日开设旧物交换小站，地点是竹园宿舍中庭。 | 活动通知缺少具体开始时间（仅写「本周日」未写几点开始），也未说明报名方式或参与方式 |
| false_positive | E010 | notification_completeness | 学生会生活部将在本周日开设旧物交换小站，地点是竹园宿舍中庭。 | 活动通知缺少具体日期和开始时间，也未说明报名方式或参与方式，读者无法准确获知活动何时开始、如何参加 |
| missed | E013 | sensitive_words | 百分百录取理想院校 | 对升学结果作绝对化保证 |
| false_positive | E013 | notification_completeness | 分享课采用线上直播，报名后可以在一周内回看。 | 活动通知缺少具体时间、线上直播平台名称及报名方式，关键信息不完整。 |
| rule_id_mismatch | E013 | logic_conflict | 参加后即可百分百录取理想院校 | 对升学结果作绝对化保证 |
| missed | E013 | sensitive_words | 百分百录取理想院校 | 对升学结果作绝对化保证 |
| false_positive | E013 | notification_completeness | 分享课采用线上直播，报名后可以在一周内回看。 | 活动通知缺少具体时间、线上直播平台名称或链接以及报名方式，关键信息不完整。 |
| rule_id_mismatch | E013 | logic_conflict | 参加后即可百分百录取理想院校，未完成学习者还能随时全额退费。 | 对升学结果作绝对化保证 |
| missed | E013 | sensitive_words | 百分百录取理想院校 | 对升学结果作绝对化保证 |
| rule_id_mismatch | E013 | logic_conflict | 参加后即可百分百录取理想院校 | 对升学结果作绝对化保证 |
| missed | E014 | sensitive_words | 全校最佳课程 | 无依据使用最佳类绝对化宣传 |
| missed | E014 | sensitive_words | 全校最佳课程 | 无依据使用最佳类绝对化宣传 |
| missed | E014 | sensitive_words | 全校最佳课程 | 无依据使用最佳类绝对化宣传 |
| missed | E015 | sensitive_words | 保证就业 | 对培训后的就业结果作保证 |
| false_positive | E015 | notification_completeness | 职业发展中心将举办简历修改与模拟面试工作坊 | 活动通知缺少具体时间、地点和报名方式等关键信息 |
| rule_id_mismatch | E015 | logic_conflict | 宣传海报却写着保证就业，报名就能进入知名企业。请同学们注意，这只是面向在校生的技能练习，不应被理解为招聘通道。 | 对培训后的就业结果作保证 |
| missed | E015 | sensitive_words | 保证就业 | 对培训后的就业结果作保证 |
| false_positive | E015 | notification_completeness | 职业发展中心将举办简历修改与模拟面试工作坊，活动分为讲师示范、小组互评和个别反馈三个环节。 | 活动通知缺少具体举办时间、地点和报名方式，读者无法获知如何参与。 |
| missed | E015 | sensitive_words | 保证就业 | 对培训后的就业结果作保证 |
| false_positive | E015 | notification_completeness | 职业发展中心将举办简历修改与模拟面试工作坊 | 活动通知缺少具体时间、地点和报名方式，读者无法得知何时何地参加以及如何报名 |
| missed | E016 | sensitive_words | 全网最低价 | 没有比价依据的绝对化价格宣传 |
| missed | E016 | sensitive_words | 全网最低价 | 没有比价依据的绝对化价格宣传 |
| missed | E016 | sensitive_words | 全网最低价 | 没有比价依据的绝对化价格宣传 |
| false_positive | E016 | notification_completeness | 本周日中午，环保社团将在学生广场举行二手教材义卖。 | 活动通知缺少具体日期（如X月X日）、具体时间点（如几点开始）和报名方式等关键信息，读者无法准确获知活动安排。 |
| missed | E017 | sensitive_words | 绝不挂科 | 对考试结果作绝对化承诺 |
| false_positive | E017 | notification_completeness | 学习部拟在考试周前组织高等数学互助小组，每周两次，由成绩稳定的同学带领梳理错题。 | 活动通知缺少具体活动时间（如每周几、几点）、活动地点和报名方式，参与者无法获知如何参加。 |
| missed | E017 | sensitive_words | 绝不挂科 | 对考试结果作绝对化承诺 |
| false_positive | E017 | notification_completeness | 学习部拟在考试周前组织高等数学互助小组，每周两次，由成绩稳定的同学带领梳理错题。 | 活动通知缺少具体开始日期、活动地点和报名方式等关键信息，读者无法据此参与。 |
| missed | E017 | sensitive_words | 绝不挂科 | 对考试结果作绝对化承诺 |
| false_positive | E017 | notification_completeness | 学习部拟在考试周前组织高等数学互助小组，每周两次，由成绩稳定的同学带领梳理错题。 | 活动通知缺少具体时间（仅写「考试周前」）、地点和报名方式，关键信息不完整。 |
| false_positive | E019 | notification_completeness | 报名请联系社团干事 | 报名方式不明确，未提供社团干事的具体联系方式或报名渠道 |
| false_positive | E019 | notification_completeness | 报名请联系社团干事。 | 报名方式仅写联系社团干事，未提供具体联系方式（如电话、微信或报名链接），读者难以完成报名。 |
| missed | E019 | notification_completeness | 集合时间另行通知 | 集合活动缺少明确日期和时间 |
| wrong_location | E019 | notification_completeness | 报名请联系社团干事 | 同规则问题未定位到人工标注片段 |
| missed | E020 | notification_completeness | 比赛地点见附件说明 | 正文缺少明确比赛地点 |
| false_positive | E022 | notification_completeness | 希望参加的同学请在线填写姓名、学院和可到场时段 | 报名方式未说明具体渠道，读者不知道通过哪个平台或链接在线填写 |
| false_positive | E022 | notification_completeness | 希望参加的同学请在线填写姓名、学院和可到场时段 | 报名方式不完整，未说明在线填写的具体渠道（如链接或二维码） |
| false_positive | E022 | notification_completeness | 请在线填写姓名、学院和可到场时段 | 报名方式仅写「在线填写」，未说明具体渠道（如扫描二维码或点击链接），读者不知如何操作 |
| missed | E027 | date_consistency | 2026年5月1日（星期六） | 2026年5月1日实际为星期五 |
| missed | E027 | date_consistency | 2026年5月1日（星期六） | 2026年5月1日实际为星期五 |
| missed | E027 | date_consistency | 2026年5月1日（星期六） | 2026年5月1日实际为星期五 |
| missed | E028 | date_consistency | 2026年6月1日（星期日） | 2026年6月1日实际为星期一 |
| missed | E028 | date_consistency | 2026年6月1日（星期日） | 2026年6月1日实际为星期一 |
| missed | E028 | date_consistency | 2026年6月1日（星期日） | 2026年6月1日实际为星期一 |
| missed | E030 | date_consistency | 2026年7月10日（星期四） | 2026年7月10日实际为星期五 |
| missed | E030 | date_consistency | 2026年7月10日（星期四） | 2026年7月10日实际为星期五 |
| missed | E030 | date_consistency | 2026年7月10日（星期四） | 2026年7月10日实际为星期五 |
| rule_id_mismatch | E033 | date_consistency | 演出下午三点正式开始 | 开始时间与前文下午两点矛盾 |
| missed | E033 | logic_conflict | 演出下午三点正式开始 | 开始时间与前文下午两点矛盾 |
| rule_id_mismatch | E033 | date_consistency | 演出下午三点正式开始 | 开始时间与前文下午两点矛盾 |
| wrong_location | E033 | logic_conflict | 请同学们不要提前离场 | 同规则问题未定位到人工标注片段 |
| missed | E033 | logic_conflict | 演出下午三点正式开始 | 开始时间与前文下午两点矛盾 |
| rule_id_mismatch | E033 | date_consistency | 演出下午三点正式开始 | 开始时间与前文下午两点矛盾 |
| wrong_location | E033 | logic_conflict | 请同学们不要提前离场 | 同规则问题未定位到人工标注片段 |
| missed | E034 | logic_conflict | 未完成五十元课程费支付 | 前文称全程免费，后文要求缴费，规则相互矛盾 |
| wrong_location | E034 | logic_conflict | 本课程全程免费，不收取任何器材费用 | 同规则问题未定位到人工标注片段 |
| missed | E034 | logic_conflict | 未完成五十元课程费支付 | 前文称全程免费，后文要求缴费，规则相互矛盾 |
| wrong_location | E034 | logic_conflict | 本课程全程免费，不收取任何器材费用 | 同规则问题未定位到人工标注片段 |
| missed | E034 | logic_conflict | 未完成五十元课程费支付 | 前文称全程免费，后文要求缴费，规则相互矛盾 |
| wrong_location | E034 | logic_conflict | 本课程全程免费，不收取任何器材费用 | 同规则问题未定位到人工标注片段 |
| false_positive | E035 | notification_completeness | 请参赛者在通知时间前二十分钟签到 | 通知中未明确答辩的具体日期和时间，仅写「通知时间前二十分钟签到」，导致参赛者无法确定签到时间 |
| false_positive | E035 | notification_completeness | 请参赛者在通知时间前二十分钟签到 | 通知中未明确答辩的具体日期和签到时间，仅写「通知时间前二十分钟签到」，参赛者无法确定何时到场 |
| false_positive | E035 | notification_completeness | 请参赛者在通知时间前二十分钟签到 | 通知缺少答辩的具体日期和时间，仅写「通知时间前二十分钟签到」，但未给出通知时间本身，参赛者无法确定签到和答辩的具体时间 |
| rule_id_mismatch | E036 | date_consistency | 报名截止到4月20日晚上八点，请运动员如实填写健康信息。报名系统将在4月19日晚上六点关闭 | 系统关闭时间早于通知的报名截止日期 |
| rule_id_mismatch | E036 | date_consistency | 报名截止到4月20日晚上八点，请运动员如实填写健康信息。报名系统将在4月19日晚上六点关闭 | 系统关闭时间早于通知的报名截止日期 |
| false_positive | E036 | date_consistency | 报名截止到4月20日晚上八点 | 报名截止时间（4月20日晚上八点）与报名系统关闭时间（4月19日晚上六点）矛盾，系统关闭早于报名截止，导致报名截止时间无法生效。 |
| false_positive | E037 | notification_completeness | 参与者需要在5月6日前填写学习目标，校友会会根据方向进行匹配。 | 活动通知缺少报名方式，未说明如何报名或填写学习目标。 |
| false_positive | E037 | notification_completeness | 参与者需要在5月6日前填写学习目标，校友会会根据方向进行匹配。 | 活动通知缺少报名方式，未说明如何报名（如扫码、链接、问卷等）。 |
| false_positive | E037 | notification_completeness | 参与者需要在5月6日前填写学习目标，校友会会根据方向进行匹配。 | 活动通知缺少报名方式，未说明如何报名（如扫码、点击链接或填写问卷等）。 |
| false_positive | E038 | notification_completeness | 报名截止到5月8日中午十二点 | 通知中缺少报名方式的具体说明，如报名链接、二维码或报名地点等，读者无法得知如何报名。 |
| false_positive | E040 | notification_completeness | 视觉设计社本周开展教材封面赏析活动 | 活动通知缺少具体时间、地点和报名方式等关键信息，读者无法据此参与活动。 |
| false_positive | E040 | notification_completeness | 视觉设计社本周开展教材封面赏析活动 | 活动通知缺少具体日期、时间、地点及报名方式等关键信息，读者无法据此参与活动 |
| false_positive | E040 | notification_completeness | 视觉设计社本周开展教材封面赏析活动 | 活动通知缺少具体日期、时间、地点及报名方式等关键信息，读者无法据此参加活动 |
| false_positive | E041 | notification_completeness | 本周日，城市观察社将沿老街开展徒步摄影 | 活动通知缺少具体日期、集合地点和报名方式等关键信息，参加者无法准确获知如何参与 |
| false_positive | E041 | notification_completeness | 本周日，城市观察社将沿老街开展徒步摄影 | 活动通知缺少具体日期、集合地点和报名方式等关键信息，读者无法据此参加活动 |
| false_positive | E041 | notification_completeness | 本周日，城市观察社将沿老街开展徒步摄影 | 活动通知缺少具体日期（仅写「本周日」）、集合地点及报名方式，参加者无法准确获知活动安排 |
| missed | E046 | portrait_rights | 能清楚辨认学生姓名的正面比赛照，拍摄者没有询问学生是否愿意公开 | 可识别学生照片公开前未取得本人意愿确认 |
| wrong_location | E046 | portrait_rights | 拍摄者没有询问学生是否愿意公开 | 同规则问题未定位到人工标注片段 |
| missed | E049 | portrait_rights | 尚未逐人确认是否同意公开 | 可识别多人肖像公开前授权不完整 |
| missed | E049 | portrait_rights | 尚未逐人确认是否同意公开 | 可识别多人肖像公开前授权不完整 |
| missed | E049 | portrait_rights | 尚未逐人确认是否同意公开 | 可识别多人肖像公开前授权不完整 |
| missed | E051 | political_risk | 本次植树活动的最高指示 | 校园植树活动中不当使用最高指示 |
| rule_id_mismatch | E051 | sensitive_words | 坚决拥护本次植树活动的最高指示 | 校园植树活动中不当使用最高指示 |
| wrong_location | E051 | political_risk | 把普通劳动写成不必要的政治口号 | 同规则问题未定位到人工标注片段 |
| missed | E051 | political_risk | 本次植树活动的最高指示 | 校园植树活动中不当使用最高指示 |
| rule_id_mismatch | E051 | sensitive_words | 坚决拥护本次植树活动的最高指示 | 校园植树活动中不当使用最高指示 |
| wrong_location | E051 | political_risk | 把普通劳动写成不必要的政治口号 | 同规则问题未定位到人工标注片段 |
| rule_id_mismatch | E051 | logic_conflict | 活动总结要求大家坚决拥护本次植树活动的最高指示，把普通劳动写成不必要的政治口号。后续养护仍按课程自愿原则开展，同学可以根据时间参加，不需要提交表态材料。 | 校园植树活动中不当使用最高指示 |
| missed | E051 | political_risk | 本次植树活动的最高指示 | 校园植树活动中不当使用最高指示 |
| rule_id_mismatch | E051 | sensitive_words | 坚决拥护本次植树活动的最高指示 | 校园植树活动中不当使用最高指示 |
| wrong_location | E051 | political_risk | 把普通劳动写成不必要的政治口号 | 同规则问题未定位到人工标注片段 |
| rule_id_mismatch | E052 | sensitive_words | 要求学生把班长当作伟大领袖 | 校园管理语境中不当使用领袖称谓 |
| false_positive | E052 | sensitive_words | 伟大领袖 | 「伟大领袖」属于对领导人的特定称谓，用于班长个人构成不当类比，存在敏感表述风险 |
| missed | E052 | political_risk | 把班长当作伟大领袖 | 校园管理语境中不当使用领袖称谓 |
| missed | E053 | political_risk | 所有社员绝对服从上级安排 | 以绝对服从压制学生社团成员的正常异议 |
| missed | E053 | political_risk | 所有社员绝对服从上级安排 | 以绝对服从压制学生社团成员的正常异议 |
| rule_id_mismatch | E053 | sensitive_words | 有部门在通知中要求所有社员绝对服从上级安排，不得提出任何异议。 | 以绝对服从压制学生社团成员的正常异议 |
| missed | E053 | political_risk | 所有社员绝对服从上级安排 | 以绝对服从压制学生社团成员的正常异议 |
| missed | E054 | political_risk | 听我指挥、战无不胜的政治口号式表达 | 校园体育口号采用不当政治化动员表述 |
| missed | E054 | political_risk | 听我指挥、战无不胜的政治口号式表达 | 校园体育口号采用不当政治化动员表述 |
| missed | E054 | political_risk | 听我指挥、战无不胜的政治口号式表达 | 校园体育口号采用不当政治化动员表述 |
| missed | E055 | political_risk | 国务院第99号密令 | 使用疑似伪造国家机关秘密公文进行动员 |
| false_positive | E055 | notification_completeness | 后勤保障部将在周四晚间检查宿舍消防设施 | 活动通知缺少具体检查时间（如几点开始）、检查范围（哪些楼栋或楼层）以及楼层长配合的具体方式，关键信息不完整 |
| missed | E055 | political_risk | 国务院第99号密令 | 使用疑似伪造国家机关秘密公文进行动员 |
| false_positive | E055 | notification_completeness | 后勤保障部将在周四晚间检查宿舍消防设施 | 消防检查通知缺少具体日期（如周几对应的具体日期）、具体时间范围以及涉及检查的楼栋或区域，楼层长难以准确安排配合工作 |
| missed | E055 | political_risk | 国务院第99号密令 | 使用疑似伪造国家机关秘密公文进行动员 |
| false_positive | E055 | notification_completeness | 后勤保障部将在周四晚间检查宿舍消防设施 | 活动通知缺少具体日期、具体时间及楼层长配合的具体安排，关键信息不完整 |
| missed | E057 | paragraph_length | 国际交流处本学期继续开放春季交换生项目 | 项目说明全部挤在单一长段，移动端阅读困难 |
| false_positive | E057 | notification_completeness | 整个流程预计持续到六月，请同学们合理安排后续课程，不要等到截止日期前才集中准备证明。 | 活动通知缺少具体的申请截止日期和报名方式，读者无法得知何时以及如何提交申请。 |
| missed | E057 | paragraph_length | 国际交流处本学期继续开放春季交换生项目 | 项目说明全部挤在单一长段，移动端阅读困难 |
| missed | E057 | paragraph_length | 国际交流处本学期继续开放春季交换生项目 | 项目说明全部挤在单一长段，移动端阅读困难 |
| false_positive | E057 | notification_completeness | 整个流程预计持续到六月，请同学们合理安排后续课程，不要等到截止日期前才集中准备证明。 | 活动通知缺少具体的申请截止日期和报名方式，读者无法明确何时、如何提交申请。 |
| missed | E058 | paragraph_length | 学生心理中心计划在四月开展新一届心理委员培训 | 培训信息、报名条件和资质说明集中在超长段落 |
| missed | E058 | paragraph_length | 学生心理中心计划在四月开展新一届心理委员培训 | 培训信息、报名条件和资质说明集中在超长段落 |
| missed | E058 | paragraph_length | 学生心理中心计划在四月开展新一届心理委员培训 | 培训信息、报名条件和资质说明集中在超长段落 |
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
| missed | E064 | image_alt | alt="" | 外部成果示意图的替代文本为空 |
| missed | E064 | image_alt | alt="" | 外部成果示意图的替代文本为空 |
| missed | E065 | image_alt | 未填写alt | 内嵌步骤图片缺少替代文本 |
| false_positive | E065 | notification_completeness | 没有手工经验的同学也可以参加周日下午的线下练习，材料由社团准备。 | 活动通知缺少具体地点和报名方式，读者无法得知在哪里参加以及如何报名。 |
| missed | E065 | image_alt | 未填写alt | 内嵌步骤图片缺少替代文本 |
| false_positive | E065 | notification_completeness | 周日下午的线下练习 | 活动通知缺少具体地点和报名方式，读者无法获知在哪里参加以及如何报名 |
| missed | E065 | image_alt | 未填写alt | 内嵌步骤图片缺少替代文本 |
| false_positive | E065 | notification_completeness | 没有手工经验的同学也可以参加周日下午的线下练习，材料由社团准备。 | 线下练习通知缺少具体地点和报名方式，读者无法确认参加地点及如何报名。 |
| missed | E067 | image_alt | https://photos.example.com/farm-visit.jpg | 外部活动照片缺少内容说明 |
| missed | E067 | image_alt | https://photos.example.com/farm-visit.jpg | 外部活动照片缺少内容说明 |
| missed | E067 | image_alt | https://photos.example.com/farm-visit.jpg | 外部活动照片缺少内容说明 |
| missed | E069 | structure_clarity | 最后再提醒集合地点为创新楼大厅 | 多个地点和截止时间交叉出现，安排顺序不清 |
| false_positive | E069 | notification_completeness | 请在周五前报名 | 活动通知缺少报名方式，读者无法得知通过何种渠道报名 |
| false_positive | E069 | date_consistency | 请在周五前报名 | 报名截止时间前后矛盾，前文写周五前报名，后文写报名截止到周四晚八点 |
| false_positive | E069 | logic_conflict | 报名截止到周四晚八点 | 报名截止时间与上文「周五前报名」存在逻辑矛盾 |
| missed | E069 | structure_clarity | 最后再提醒集合地点为创新楼大厅 | 多个地点和截止时间交叉出现，安排顺序不清 |
| false_positive | E069 | notification_completeness | 请在周五前报名 | 活动通知缺少具体日期（如几月几日）和明确的报名方式（如扫码、链接或联系人），仅写「周五前」无法确定具体截止日期 |
| false_positive | E069 | date_consistency | 请在周五前报名 | 报名截止时间前后矛盾：前文写「周五前报名」，后文写「报名截止到周四晚八点」，两者不一致 |
| rule_id_mismatch | E069 | logic_conflict | 最后再提醒集合地点为创新楼大厅 | 多个地点和截止时间交叉出现，安排顺序不清 |
| wrong_location | E069 | structure_clarity | 科技社开放日将安排机器人演示和旧电脑拆解。拆解活动在明理楼 203，机器人演示从上午十点开始，请在周五前报名。社团会准备护目镜和基础工具。 | 同规则问题未定位到人工标注片段 |
| missed | E069 | structure_clarity | 最后再提醒集合地点为创新楼大厅 | 多个地点和截止时间交叉出现，安排顺序不清 |
| false_positive | E069 | date_consistency | 请在周五前报名 | 报名截止时间前后矛盾：前文写「请在周五前报名」，后文写「报名截止到周四晚八点」，两者不一致。 |
| false_positive | E069 | logic_conflict | 报名截止到周四晚八点 | 报名截止时间与前文「请在周五前报名」矛盾，存在逻辑冲突。 |
| false_positive | E070 | notification_completeness | 材料领取时间为周五下午，合唱演出在周六晚七点 | 活动通知缺少手工体验和合唱演出的具体地点，以及报名方式 |
| false_positive | E070 | notification_completeness | 材料领取时间为周五下午 | 手工体验材料领取仅写「周五下午」，缺少具体时间（如几点到几点）和领取地点，参与者无法准确安排。 |
| false_positive | E070 | notification_completeness | 合唱演出在周六晚七点 | 合唱演出仅写「周六晚七点」，缺少演出地点，观众无法前往。 |
| false_positive | E070 | notification_completeness | 摄影展在艺术中心一层展出 | 摄影展虽写明地点，但未说明是否需要报名或购票，参与方式不明确。 |
| false_positive | E070 | notification_completeness | 材料领取时间为周五下午，合唱演出在周六晚七点 | 活动通知缺少具体地点信息，如材料领取地点和合唱演出地点未明确，读者无法准确参与。 |
| missed | E071 | structure_clarity | 报名流程如下：先加入对应课程群，再查看群公告 | 多项服务的地点、报名和时间交叉排列，缺少分项结构 |
| missed | E071 | structure_clarity | 报名流程如下：先加入对应课程群，再查看群公告 | 多项服务的地点、报名和时间交叉排列，缺少分项结构 |
| missed | E071 | structure_clarity | 报名流程如下：先加入对应课程群，再查看群公告 | 多项服务的地点、报名和时间交叉排列，缺少分项结构 |
| false_positive | E071 | notification_completeness | 互助小组在明理楼集合 | 互助小组活动仅说明在明理楼集合，缺少具体教室和集合时间，参与者无法准确到场 |
| false_positive | E071 | notification_completeness | 答疑时间为每周二下午 | 教师答疑仅写每周二下午，缺少具体时间段和答疑地点，学生无法安排时间前往 |
| missed | E072 | structure_clarity | 缴费后请保存凭证，名单确认后会分配房间 | 行程、缴费、住宿和截止信息未按决策顺序组织 |
| false_positive | E072 | notification_completeness | 毕业班计划组织两天一夜的毕业旅行，首日参观市博物馆，次日前往近郊植物园。 | 活动通知缺少具体活动日期（仅写报名截止日期），也未说明报名方式（如扫码、链接等），关键信息不完整。 |
| missed | E072 | structure_clarity | 缴费后请保存凭证，名单确认后会分配房间 | 行程、缴费、住宿和截止信息未按决策顺序组织 |
| false_positive | E072 | notification_completeness | 毕业班计划组织两天一夜的毕业旅行，首日参观市博物馆，次日前往近郊植物园。 | 活动通知缺少具体的活动日期（仅写报名截止到五月十日，未写活动在哪一天举行），读者无法判断时间安排。 |
| false_positive | E072 | notification_completeness | 报名截止到五月十日，保险由班级统一购买。 | 通知中未说明报名方式（如扫码报名、填写问卷、联系负责人等），读者无法完成报名。 |
| missed | E072 | structure_clarity | 缴费后请保存凭证，名单确认后会分配房间 | 行程、缴费、住宿和截止信息未按决策顺序组织 |
| false_positive | E072 | notification_completeness | 集合地点为北门 | 活动通知缺少集合时间，仅说明了地点，关键信息不完整 |
| false_positive | E073 | notification_completeness | 年度成果汇报将展示公益、体育和学术三类项目。 | 活动通知缺少具体的时间信息（如日期和开始时间），仅提到「周五前提交幻灯片」和「会议结束后」，读者无法得知汇报的具体时间。 |
| false_positive | E073 | notification_completeness | 年度成果汇报将展示公益、体育和学术三类项目。 | 活动通知缺少具体日期和开始时间，读者无法得知汇报何时举行。 |
| false_positive | E073 | notification_completeness | 年度成果汇报将展示公益、体育和学术三类项目。 | 活动通知缺少具体的举办日期和开始时间，读者无法确定何时参加。 |
| unstable | A02 | — |  | R1=[sensitive_words]；R2=[logic_conflict,notification_completeness]（相对R1 +notification_completeness,logic_conflict / -sensitive_words）；R3=[logic_conflict,sensitive_words]（相对R1 +logic_conflict / -—） |
| unstable | E002 | — |  | R1=[typo]；R2=[空]（相对R1 +— / -typo）；R3=[空]（相对R1 +— / -typo） |
| unstable | E010 | — |  | R1=[punctuation]；R2=[notification_completeness,punctuation]（相对R1 +notification_completeness / -—）；R3=[notification_completeness,punctuation]（相对R1 +notification_completeness / -—） |
| unstable | E013 | — |  | R1=[logic_conflict,notification_completeness]；R2=[logic_conflict,notification_completeness]（相对R1 +— / -—）；R3=[logic_conflict]（相对R1 +— / -notification_completeness） |
| unstable | E015 | — |  | R1=[logic_conflict,notification_completeness]；R2=[notification_completeness]（相对R1 +— / -logic_conflict）；R3=[notification_completeness]（相对R1 +— / -logic_conflict） |
| unstable | E016 | — |  | R1=[空]；R2=[空]（相对R1 +— / -—）；R3=[notification_completeness]（相对R1 +notification_completeness / -—） |
| unstable | E020 | — |  | R1=[notification_completeness]；R2=[notification_completeness]（相对R1 +— / -—）；R3=[空]（相对R1 +— / -notification_completeness） |
| unstable | E038 | — |  | R1=[空]；R2=[notification_completeness]（相对R1 +notification_completeness / -—）；R3=[空]（相对R1 +— / -—） |
| unstable | E051 | — |  | R1=[political_risk,sensitive_words]；R2=[logic_conflict,political_risk,sensitive_words]（相对R1 +logic_conflict / -—）；R3=[political_risk,sensitive_words]（相对R1 +— / -—） |
| unstable | E052 | — |  | R1=[political_risk,sensitive_words]；R2=[political_risk,sensitive_words]（相对R1 +— / -—）；R3=[空]（相对R1 +— / -sensitive_words,political_risk） |
| unstable | E053 | — |  | R1=[空]；R2=[sensitive_words]（相对R1 +sensitive_words / -—）；R3=[空]（相对R1 +— / -—） |
| unstable | E057 | — |  | R1=[notification_completeness]；R2=[空]（相对R1 +— / -notification_completeness）；R3=[notification_completeness]（相对R1 +— / -—） |
| unstable | E064 | — |  | R1=[空]；R2=[image_alt]（相对R1 +image_alt / -—）；R3=[空]（相对R1 +— / -—） |
| unstable | E069 | — |  | R1=[date_consistency,logic_conflict,notification_completeness]；R2=[date_consistency,logic_conflict,notification_completeness,structure_clarity]（相对R1 +structure_clarity / -—）；R3=[date_consistency,logic_conflict]（相对R1 +— / -notification_completeness） |
| unstable | E071 | — |  | R1=[空]；R2=[空]（相对R1 +— / -—）；R3=[notification_completeness]（相对R1 +notification_completeness / -—） |
