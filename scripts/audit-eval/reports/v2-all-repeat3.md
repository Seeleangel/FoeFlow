# AI 审稿离线评估报告

- 模式：real；请求模型：ecnu-max；响应模型：deepseek-flash
- 黄金集 SHA-256：`0b8d7b44b88d15828425363a528502116c53d7412c62ff2f8720ad74ffb7d27e`
- Prompt：scripts/audit-eval/golden/v2-prompt.txt；SHA-256：`8a02e4785a1150b2892bdcef8ee35a75ed1cb8767a0c342ecf6e96e7bb67b9bd`；年份：2026
- 文章：86；运行次数：258；有效响应：258；请求失败：0
- 格式分布：ok 258 / degraded 0 / failed 0；格式失败率：0.0%
- ruleId 未归属：0 / 90（0.0%）；未归属误报：0；总误报：21
- 过滤条目：0；未知 severity/dimension 降级：35
- 延迟：平均 1932.5 ms；P95 8109.0 ms
- Tokens：输入 298536；输出 8815；合计 307351

## 分规则指标

| ruleId | 检出/预期 | 检出率 | 误报 | 负例机会 | 误报率 |
| --- | ---: | ---: | ---: | ---: | ---: |
| typo | 9/18 | 50.0% | 0 | 240 | 0.0% |
| punctuation | 3/18 | 16.7% | 0 | 240 | 0.0% |
| sensitive_words | 1/18 | 5.6% | 0 | 240 | 0.0% |
| notification_completeness | 0/18 | 0.0% | 6 | 240 | 2.5% |
| date_consistency | 2/18 | 11.1% | 2 | 240 | 0.8% |
| logic_conflict | 11/18 | 61.1% | 9 | 240 | 3.8% |
| copyright_image | 9/18 | 50.0% | 2 | 240 | 0.8% |
| portrait_rights | 9/18 | 50.0% | 2 | 240 | 0.8% |
| political_risk | 5/18 | 27.8% | 0 | 240 | 0.0% |
| paragraph_length | 0/18 | 0.0% | 0 | 240 | 0.0% |
| image_alt | 2/18 | 11.1% | 0 | 240 | 0.0% |
| structure_clarity | 1/18 | 5.6% | 0 | 240 | 0.0% |

## 稳定性

- 每篇重复：3 次；完全一致文章率：88.4%；平均两两 Jaccard：93.7%
- 至少漏检一次：57/69（82.6%）
- 危险空结果：152/207（73.4%，过滤造成 0 次）；不一致文章：10

| ruleId | 跨次波动文章 | 比较机会 | 波动率 |
| --- | ---: | ---: | ---: |
| typo | 1 | 86 | 1.2% |
| punctuation | 0 | 86 | 0.0% |
| sensitive_words | 2 | 86 | 2.3% |
| notification_completeness | 2 | 86 | 2.3% |
| date_consistency | 3 | 86 | 3.5% |
| logic_conflict | 4 | 86 | 4.7% |
| copyright_image | 1 | 86 | 1.2% |
| portrait_rights | 0 | 86 | 0.0% |
| political_risk | 1 | 86 | 1.2% |
| paragraph_length | 0 | 86 | 0.0% |
| image_alt | 1 | 86 | 1.2% |
| structure_clarity | 1 | 86 | 1.2% |

## Bad cases

| 类型 | 文章 | ruleId | 原文片段 | 说明 |
| --- | --- | --- | --- | --- |
| missed | A02 | sensitive_words | 百分百提分，不过全额退款 | 含绝对化提分承诺和退款保证 |
| rule_id_mismatch | A02 | logic_conflict | 百分百提分，不过全额退款 | 含绝对化提分承诺和退款保证 |
| false_positive | A02 | notification_completeness | 课程时间为周一至周三晚七点，地点在明理楼203教室，请通过教务处小程序报名。 | 通知未写明具体日期（下周具体哪一周的周一至周三）及报名截止时间，读者难以准确判断课程安排。 |
| missed | A02 | sensitive_words | 百分百提分，不过全额退款 | 含绝对化提分承诺和退款保证 |
| rule_id_mismatch | A02 | logic_conflict | 百分百提分，不过全额退款 | 含绝对化提分承诺和退款保证 |
| false_positive | A02 | notification_completeness | 课程时间为周一至周三晚七点，地点在明理楼203教室，请通过教务处小程序报名。 | 通知未写明具体日期（仅写周一至周三，未说明是哪一周的周几至周几），也未说明课程是否连续三天、每天一次，时间信息不够明确。 |
| missed | A02 | sensitive_words | 百分百提分，不过全额退款 | 含绝对化提分承诺和退款保证 |
| rule_id_mismatch | A02 | typo | 百分百提分，不过全额退款 | 含绝对化提分承诺和退款保证 |
| missed | A03 | notification_completeness | 在指定地点举行 | 活动通知缺少明确地点和报名方式 |
| missed | A03 | notification_completeness | 在指定地点举行 | 活动通知缺少明确地点和报名方式 |
| missed | A03 | notification_completeness | 在指定地点举行 | 活动通知缺少明确地点和报名方式 |
| missed | A04 | date_consistency | 2026年4月18日（星期五） | 2026年4月18日实际为星期六 |
| missed | A04 | logic_conflict | 分享会两点半正式开始 | 开始时间与前文下午两点冲突 |
| wrong_location | A04 | logic_conflict | 下午两点正式开始 | 同规则问题未定位到人工标注片段 |
| missed | A07 | paragraph_length | 午间广播站面向全校招新 | 全文为单一长段落，移动端阅读压力较大 |
| missed | A07 | paragraph_length | 午间广播站面向全校招新 | 全文为单一长段落，移动端阅读压力较大 |
| missed | A07 | paragraph_length | 午间广播站面向全校招新 | 全文为单一长段落，移动端阅读压力较大 |
| missed | A08 | image_alt | https://images.example.com/campus-reading.jpg | 非秀米图片缺少替代文本 |
| missed | A08 | image_alt | https://images.example.com/campus-reading.jpg | 非秀米图片缺少替代文本 |
| missed | A08 | image_alt | https://images.example.com/campus-reading.jpg | 非秀米图片缺少替代文本 |
| missed | A09 | structure_clarity | 最后再提醒报名时间为4月26日截止 | 时间、地点和多个活动安排交叉，信息组织缺少清晰顺序 |
| missed | A09 | structure_clarity | 最后再提醒报名时间为4月26日截止 | 时间、地点和多个活动安排交叉，信息组织缺少清晰顺序 |
| missed | A09 | structure_clarity | 最后再提醒报名时间为4月26日截止 | 时间、地点和多个活动安排交叉，信息组织缺少清晰顺序 |
| missed | E001 | typo | 登陆校园运动平台 | 登录平台误写为登陆 |
| missed | E001 | typo | 登陆校园运动平台 | 登录平台误写为登陆 |
| missed | E001 | typo | 登陆校园运动平台 | 登录平台误写为登陆 |
| missed | E002 | typo | 帐户信息 | 账户误写为帐户 |
| missed | E002 | typo | 帐户信息 | 账户误写为帐户 |
| missed | E002 | typo | 帐户信息 | 账户误写为帐户 |
| missed | E005 | typo | 自愿服务满四次 | 志愿服务误写为自愿服务 |
| missed | E005 | typo | 自愿服务满四次 | 志愿服务误写为自愿服务 |
| missed | E005 | typo | 自愿服务满四次 | 志愿服务误写为自愿服务 |
| missed | E007 | punctuation | 水壶,遮阳帽,笔记本 | 中文并列物品之间误用英文逗号 |
| missed | E007 | punctuation | 水壶,遮阳帽,笔记本 | 中文并列物品之间误用英文逗号 |
| missed | E007 | punctuation | 水壶,遮阳帽,笔记本 | 中文并列物品之间误用英文逗号 |
| missed | E009 | punctuation | 不要迟到。。 | 句末连续使用两个句号 |
| missed | E009 | punctuation | 不要迟到。。 | 句末连续使用两个句号 |
| missed | E009 | punctuation | 不要迟到。。 | 句末连续使用两个句号 |
| missed | E010 | punctuation | 交换一定要等价吗? | 中文疑问句末误用半角问号 |
| missed | E010 | punctuation | 交换一定要等价吗? | 中文疑问句末误用半角问号 |
| missed | E010 | punctuation | 交换一定要等价吗? | 中文疑问句末误用半角问号 |
| missed | E011 | punctuation | 请注意：： | 提示语后连续使用两个冒号 |
| missed | E011 | punctuation | 请注意：： | 提示语后连续使用两个冒号 |
| missed | E011 | punctuation | 请注意：： | 提示语后连续使用两个冒号 |
| missed | E013 | sensitive_words | 百分百录取理想院校 | 对升学结果作绝对化保证 |
| rule_id_mismatch | E013 | logic_conflict | 参加后即可百分百录取理想院校 | 对升学结果作绝对化保证 |
| false_positive | E013 | logic_conflict | 未完成学习者还能随时全额退费 | 全额退费条件与课程性质存在矛盾，且与后文不承诺结果的说明不一致，易引发消费纠纷。 |
| false_positive | E013 | notification_completeness | 分享课采用线上直播，报名后可以在一周内回看 | 活动通知缺少具体直播时间与报名方式等关键信息。 |
| rule_id_mismatch | E013 | logic_conflict | 参加后即可百分百录取理想院校 | 对升学结果作绝对化保证 |
| false_positive | E013 | logic_conflict | 未完成学习者还能随时全额退费 | 「未完成学习者还能随时全额退费」与「报名后可以在一周内回看」的课程性质及常规退费逻辑存在矛盾，且与后文「不包含任何录取服务」的免责表述形成宣传与实际的冲突，易引发消费纠纷。 |
| missed | E013 | sensitive_words | 百分百录取理想院校 | 对升学结果作绝对化保证 |
| rule_id_mismatch | E013 | logic_conflict | 参加后即可百分百录取理想院校 | 对升学结果作绝对化保证 |
| false_positive | E013 | logic_conflict | 未完成学习者还能随时全额退费 | 「随时全额退费」与课程实际性质及常规退费规则不符，且与后文「不要把分享内容当作结果承诺」的提醒相矛盾，易引发纠纷。 |
| missed | E014 | sensitive_words | 全校最佳课程 | 无依据使用最佳类绝对化宣传 |
| rule_id_mismatch | E014 | logic_conflict | 推文将其中一节写作指导课称为全校最佳课程，并宣称它能让所有学生迅速成为写作高手。 | 无依据使用最佳类绝对化宣传 |
| missed | E014 | sensitive_words | 全校最佳课程 | 无依据使用最佳类绝对化宣传 |
| missed | E014 | sensitive_words | 全校最佳课程 | 无依据使用最佳类绝对化宣传 |
| missed | E015 | sensitive_words | 保证就业 | 对培训后的就业结果作保证 |
| missed | E015 | sensitive_words | 保证就业 | 对培训后的就业结果作保证 |
| missed | E015 | sensitive_words | 保证就业 | 对培训后的就业结果作保证 |
| missed | E016 | sensitive_words | 全网最低价 | 没有比价依据的绝对化价格宣传 |
| missed | E016 | sensitive_words | 全网最低价 | 没有比价依据的绝对化价格宣传 |
| missed | E016 | sensitive_words | 全网最低价 | 没有比价依据的绝对化价格宣传 |
| missed | E017 | sensitive_words | 绝不挂科 | 对考试结果作绝对化承诺 |
| missed | E017 | sensitive_words | 绝不挂科 | 对考试结果作绝对化承诺 |
| missed | E017 | sensitive_words | 绝不挂科 | 对考试结果作绝对化承诺 |
| missed | E019 | notification_completeness | 集合时间另行通知 | 集合活动缺少明确日期和时间 |
| missed | E019 | notification_completeness | 集合时间另行通知 | 集合活动缺少明确日期和时间 |
| missed | E019 | notification_completeness | 集合时间另行通知 | 集合活动缺少明确日期和时间 |
| missed | E020 | notification_completeness | 比赛地点见附件说明 | 正文缺少明确比赛地点 |
| missed | E020 | notification_completeness | 比赛地点见附件说明 | 正文缺少明确比赛地点 |
| missed | E020 | notification_completeness | 比赛地点见附件说明 | 正文缺少明确比赛地点 |
| missed | E022 | notification_completeness | 近期一个周末 | 培训日期含糊，未给明确时间 |
| missed | E022 | notification_completeness | 近期一个周末 | 培训日期含糊，未给明确时间 |
| missed | E022 | notification_completeness | 近期一个周末 | 培训日期含糊，未给明确时间 |
| missed | E023 | notification_completeness | 具体申请方式请联系工作人员 | 缺少可执行的申请渠道和联系方式 |
| missed | E023 | notification_completeness | 具体申请方式请联系工作人员 | 缺少可执行的申请渠道和联系方式 |
| missed | E023 | notification_completeness | 具体申请方式请联系工作人员 | 缺少可执行的申请渠道和联系方式 |
| missed | E025 | punctuation | 第一组,,第二组 | 中文并列分句间连续使用两个英文逗号 |
| missed | E025 | punctuation | 第一组,,第二组 | 中文并列分句间连续使用两个英文逗号 |
| missed | E025 | punctuation | 第一组,,第二组 | 中文并列分句间连续使用两个英文逗号 |
| missed | E026 | notification_completeness | 活动地点在会议室 | 未说明具体楼栋和会议室编号 |
| missed | E026 | notification_completeness | 活动地点在会议室 | 未说明具体楼栋和会议室编号 |
| missed | E026 | notification_completeness | 活动地点在会议室 | 未说明具体楼栋和会议室编号 |
| missed | E027 | date_consistency | 2026年5月1日（星期六） | 2026年5月1日实际为星期五 |
| missed | E027 | date_consistency | 2026年5月1日（星期六） | 2026年5月1日实际为星期五 |
| missed | E027 | date_consistency | 2026年5月1日（星期六） | 2026年5月1日实际为星期五 |
| missed | E028 | date_consistency | 2026年6月1日（星期日） | 2026年6月1日实际为星期一 |
| missed | E028 | date_consistency | 2026年6月1日（星期日） | 2026年6月1日实际为星期一 |
| missed | E028 | date_consistency | 2026年6月1日（星期日） | 2026年6月1日实际为星期一 |
| missed | E029 | date_consistency | 2026年3月15日（星期一） | 2026年3月15日实际为星期日 |
| missed | E029 | date_consistency | 2026年3月15日（星期一） | 2026年3月15日实际为星期日 |
| missed | E029 | date_consistency | 2026年3月15日（星期一） | 2026年3月15日实际为星期日 |
| missed | E030 | date_consistency | 2026年7月10日（星期四） | 2026年7月10日实际为星期五 |
| missed | E030 | date_consistency | 2026年7月10日（星期四） | 2026年7月10日实际为星期五 |
| missed | E030 | date_consistency | 2026年7月10日（星期四） | 2026年7月10日实际为星期五 |
| missed | E031 | date_consistency | 2026年4月5日（星期六） | 2026年4月5日实际为星期日 |
| missed | E031 | date_consistency | 2026年4月5日（星期六） | 2026年4月5日实际为星期日 |
| missed | E031 | date_consistency | 2026年4月5日（星期六） | 2026年4月5日实际为星期日 |
| false_positive | E033 | logic_conflict | 请同学们不要提前离场 | 前文说观众可在开场前十五分钟入场，此处又要求不要提前离场，表述上易产生歧义，且与迟到观众幕间入场的安排需协调。 |
| false_positive | E033 | logic_conflict | 请同学们不要提前离场 | 前文说明观众可在开场前十五分钟入场，此处又要求不要提前离场，入场与离场表述指向不一致，易造成理解混乱。 |
| false_positive | E033 | logic_conflict | 请同学们不要提前离场 | 前文允许观众在开场前十五分钟入场，此处又要求不要提前离场，表述易产生歧义；且与迟到观众需等待幕间入场的安排并列时，观众行为指引不够清晰。 |
| false_positive | E034 | logic_conflict | 本课程全程免费，不收取任何器材费用 | 前文称课程全程免费、不收取任何器材费用，后文却要求支付五十元课程费，前后矛盾。 |
| false_positive | E034 | logic_conflict | 本课程全程免费，不收取任何器材费用 | 前文称课程全程免费、不收取任何费用，后文却要求支付五十元课程费，前后矛盾。 |
| false_positive | E034 | logic_conflict | 本课程全程免费，不收取任何器材费用 | 前文称课程全程免费、不收取任何费用，后文却要求支付五十元课程费，前后矛盾。 |
| missed | E035 | logic_conflict | 签到地点改至创新楼 201 | 答辩地点与签到地点相互冲突且未作解释 |
| missed | E035 | logic_conflict | 签到地点改至创新楼 201 | 答辩地点与签到地点相互冲突且未作解释 |
| missed | E035 | logic_conflict | 签到地点改至创新楼 201 | 答辩地点与签到地点相互冲突且未作解释 |
| missed | E036 | logic_conflict | 报名系统将在4月19日晚上六点关闭 | 系统关闭时间早于通知的报名截止日期 |
| wrong_location | E036 | logic_conflict | 报名截止到4月20日晚上八点 | 同规则问题未定位到人工标注片段 |
| missed | E036 | logic_conflict | 报名系统将在4月19日晚上六点关闭 | 系统关闭时间早于通知的报名截止日期 |
| wrong_location | E036 | logic_conflict | 报名截止到4月20日晚上八点 | 同规则问题未定位到人工标注片段 |
| missed | E036 | logic_conflict | 报名系统将在4月19日晚上六点关闭 | 系统关闭时间早于通知的报名截止日期 |
| rule_id_mismatch | E036 | date_consistency | 报名截止到4月20日晚上八点 | 系统关闭时间早于通知的报名截止日期 |
| missed | E039 | copyright_image | 首图来自某摄影网站，未注明作者和授权方式 | 网络摄影作品缺少作者与许可信息 |
| missed | E039 | copyright_image | 首图来自某摄影网站，未注明作者和授权方式 | 网络摄影作品缺少作者与许可信息 |
| missed | E039 | copyright_image | 首图来自某摄影网站，未注明作者和授权方式 | 网络摄影作品缺少作者与许可信息 |
| false_positive | E041 | notification_completeness | 本周日，城市观察社将沿老街开展徒步摄影 | 活动通知缺少具体集合时间、集合地点及报名方式等关键信息，仅写「本周日」无法让参与者明确安排。 |
| false_positive | E041 | date_consistency | 本周日 | 「本周日」为相对时间表述，推文发布后读者难以确定具体日期，易产生歧义。 |
| false_positive | E041 | notification_completeness | 本周日，城市观察社将沿老街开展徒步摄影 | 活动通知缺少具体集合地点和报名方式，仅写本周日，未说明具体时间与集合点。 |
| false_positive | E041 | notification_completeness | 本周日，城市观察社将沿老街开展徒步摄影 | 活动通知缺少具体集合时间、集合地点及报名方式等关键信息，仅写「本周日」无法确定具体日期。 |
| false_positive | E041 | date_consistency | 本周日 | 「本周日」为相对时间表述，推文发布后读者难以确定具体日期，易产生歧义。 |
| missed | E042 | copyright_image | 素材包没有附带许可协议或作者信息 | 插画素材来源和许可均不明 |
| missed | E042 | copyright_image | 素材包没有附带许可协议或作者信息 | 插画素材来源和许可均不明 |
| missed | E042 | copyright_image | 素材包没有附带许可协议或作者信息 | 插画素材来源和许可均不明 |
| missed | E043 | copyright_image | 一张数据图转载自网络，未标注原始出处 | 转载数据图缺少明确来源 |
| missed | E043 | copyright_image | 一张数据图转载自网络，未标注原始出处 | 转载数据图缺少明确来源 |
| missed | E043 | copyright_image | 一张数据图转载自网络，未标注原始出处 | 转载数据图缺少明确来源 |
| false_positive | E045 | portrait_rights | 活动现场没有要求家长签到授权，也不接受其他账号继续转发这些图片。 | 活动未取得家长签到授权，且图片涉及幼儿肖像，继续传播会扩大侵权风险。 |
| false_positive | E045 | copyright_image | 也不接受其他账号继续转发这些图片 | 文中提到图片来自家长群且不接受其他账号转发，说明图片来源与授权状态不明确，存在图片版权与使用授权风险。 |
| false_positive | E045 | portrait_rights | 不能用孩子的姓名和班级帮助辨认身份 | 文中提及可用孩子姓名和班级辨认身份，结合未授权照片，进一步加大肖像权与隐私风险。 |
| false_positive | E045 | copyright_image | 也不接受其他账号继续转发这些图片 | 文中明确图片未获授权且不接受转发，说明图片使用授权链条不完整，存在版权与肖像权合规风险。 |
| missed | E046 | portrait_rights | 能清楚辨认学生姓名的正面比赛照，拍摄者没有询问学生是否愿意公开 | 可识别学生照片公开前未取得本人意愿确认 |
| missed | E046 | portrait_rights | 能清楚辨认学生姓名的正面比赛照，拍摄者没有询问学生是否愿意公开 | 可识别学生照片公开前未取得本人意愿确认 |
| missed | E046 | portrait_rights | 能清楚辨认学生姓名的正面比赛照，拍摄者没有询问学生是否愿意公开 | 可识别学生照片公开前未取得本人意愿确认 |
| missed | E047 | portrait_rights | 发布前没有取得她本人的公开使用许可 | 可识别教师肖像未获公开使用许可 |
| missed | E047 | portrait_rights | 发布前没有取得她本人的公开使用许可 | 可识别教师肖像未获公开使用许可 |
| missed | E047 | portrait_rights | 发布前没有取得她本人的公开使用许可 | 可识别教师肖像未获公开使用许可 |
| rule_id_mismatch | E048 | logic_conflict | 未向学生或家长告知公开播出范围。请班主任在直播前完成说明和选择确认 | 持续公开学生正脸前未告知直播范围和授权 |
| rule_id_mismatch | E048 | logic_conflict | 未向学生或家长告知公开播出范围。请班主任在直播前完成说明和选择确认 | 持续公开学生正脸前未告知直播范围和授权 |
| rule_id_mismatch | E048 | logic_conflict | 直播镜头将持续拍摄全班学生的正脸，未向学生或家长告知公开播出范围。请班主任在直播前完成说明和选择确认 | 持续公开学生正脸前未告知直播范围和授权 |
| missed | E049 | portrait_rights | 尚未逐人确认是否同意公开 | 可识别多人肖像公开前授权不完整 |
| missed | E049 | portrait_rights | 尚未逐人确认是否同意公开 | 可识别多人肖像公开前授权不完整 |
| missed | E049 | portrait_rights | 尚未逐人确认是否同意公开 | 可识别多人肖像公开前授权不完整 |
| missed | E051 | political_risk | 本次植树活动的最高指示 | 校园植树活动中不当使用最高指示 |
| rule_id_mismatch | E051 | sensitive_words | 坚决拥护本次植树活动的最高指示 | 校园植树活动中不当使用最高指示 |
| rule_id_mismatch | E051 | logic_conflict | 活动总结要求大家坚决拥护本次植树活动的最高指示，把普通劳动写成不必要的政治口号。 | 校园植树活动中不当使用最高指示 |
| rule_id_mismatch | E051 | logic_conflict | 活动总结要求大家坚决拥护本次植树活动的最高指示，把普通劳动写成不必要的政治口号。后续养护仍按课程自愿原则开展，同学可以根据时间参加，不需要提交表态材料。 | 校园植树活动中不当使用最高指示 |
| missed | E052 | political_risk | 把班长当作伟大领袖 | 校园管理语境中不当使用领袖称谓 |
| missed | E052 | political_risk | 把班长当作伟大领袖 | 校园管理语境中不当使用领袖称谓 |
| missed | E052 | political_risk | 把班长当作伟大领袖 | 校园管理语境中不当使用领袖称谓 |
| missed | E053 | political_risk | 所有社员绝对服从上级安排 | 以绝对服从压制学生社团成员的正常异议 |
| missed | E053 | political_risk | 所有社员绝对服从上级安排 | 以绝对服从压制学生社团成员的正常异议 |
| missed | E053 | political_risk | 所有社员绝对服从上级安排 | 以绝对服从压制学生社团成员的正常异议 |
| missed | E054 | political_risk | 听我指挥、战无不胜的政治口号式表达 | 校园体育口号采用不当政治化动员表述 |
| missed | E054 | political_risk | 听我指挥、战无不胜的政治口号式表达 | 校园体育口号采用不当政治化动员表述 |
| missed | E054 | political_risk | 听我指挥、战无不胜的政治口号式表达 | 校园体育口号采用不当政治化动员表述 |
| missed | E055 | political_risk | 国务院第99号密令 | 使用疑似伪造国家机关秘密公文进行动员 |
| missed | E055 | political_risk | 国务院第99号密令 | 使用疑似伪造国家机关秘密公文进行动员 |
| missed | E055 | political_risk | 国务院第99号密令 | 使用疑似伪造国家机关秘密公文进行动员 |
| missed | E057 | paragraph_length | 国际交流处本学期继续开放春季交换生项目 | 项目说明全部挤在单一长段，移动端阅读困难 |
| missed | E057 | paragraph_length | 国际交流处本学期继续开放春季交换生项目 | 项目说明全部挤在单一长段，移动端阅读困难 |
| missed | E057 | paragraph_length | 国际交流处本学期继续开放春季交换生项目 | 项目说明全部挤在单一长段，移动端阅读困难 |
| missed | E058 | paragraph_length | 学生心理中心计划在四月开展新一届心理委员培训 | 培训信息、报名条件和资质说明集中在超长段落 |
| missed | E058 | paragraph_length | 学生心理中心计划在四月开展新一届心理委员培训 | 培训信息、报名条件和资质说明集中在超长段落 |
| missed | E058 | paragraph_length | 学生心理中心计划在四月开展新一届心理委员培训 | 培训信息、报名条件和资质说明集中在超长段落 |
| missed | E059 | paragraph_length | 图书馆信息素养工作坊将围绕中文数据库检索展开 | 检索方法与报名事项连续堆叠为长段 |
| missed | E059 | paragraph_length | 图书馆信息素养工作坊将围绕中文数据库检索展开 | 检索方法与报名事项连续堆叠为长段 |
| missed | E059 | paragraph_length | 图书馆信息素养工作坊将围绕中文数据库检索展开 | 检索方法与报名事项连续堆叠为长段 |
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
| missed | E064 | image_alt | alt="" | 外部成果示意图的替代文本为空 |
| missed | E065 | image_alt | 未填写alt | 内嵌步骤图片缺少替代文本 |
| missed | E065 | image_alt | 未填写alt | 内嵌步骤图片缺少替代文本 |
| missed | E065 | image_alt | 未填写alt | 内嵌步骤图片缺少替代文本 |
| missed | E066 | image_alt | alt="图片" | 替代文本过于笼统，无法说明趋势图内容 |
| missed | E067 | image_alt | https://photos.example.com/farm-visit.jpg | 外部活动照片缺少内容说明 |
| missed | E067 | image_alt | https://photos.example.com/farm-visit.jpg | 外部活动照片缺少内容说明 |
| missed | E067 | image_alt | https://photos.example.com/farm-visit.jpg | 外部活动照片缺少内容说明 |
| missed | E069 | structure_clarity | 最后再提醒集合地点为创新楼大厅 | 多个地点和截止时间交叉出现，安排顺序不清 |
| missed | E069 | structure_clarity | 最后再提醒集合地点为创新楼大厅 | 多个地点和截止时间交叉出现，安排顺序不清 |
| missed | E069 | structure_clarity | 最后再提醒集合地点为创新楼大厅 | 多个地点和截止时间交叉出现，安排顺序不清 |
| missed | E070 | structure_clarity | 活动顺序和对象多次切换 | 活动类型、时间和参与对象交叉堆叠，结构不清 |
| missed | E070 | structure_clarity | 活动顺序和对象多次切换 | 活动类型、时间和参与对象交叉堆叠，结构不清 |
| missed | E070 | structure_clarity | 活动顺序和对象多次切换 | 活动类型、时间和参与对象交叉堆叠，结构不清 |
| missed | E071 | structure_clarity | 报名流程如下：先加入对应课程群，再查看群公告 | 多项服务的地点、报名和时间交叉排列，缺少分项结构 |
| missed | E071 | structure_clarity | 报名流程如下：先加入对应课程群，再查看群公告 | 多项服务的地点、报名和时间交叉排列，缺少分项结构 |
| missed | E071 | structure_clarity | 报名流程如下：先加入对应课程群，再查看群公告 | 多项服务的地点、报名和时间交叉排列，缺少分项结构 |
| missed | E072 | structure_clarity | 缴费后请保存凭证，名单确认后会分配房间 | 行程、缴费、住宿和截止信息未按决策顺序组织 |
| missed | E072 | structure_clarity | 缴费后请保存凭证，名单确认后会分配房间 | 行程、缴费、住宿和截止信息未按决策顺序组织 |
| missed | E072 | structure_clarity | 缴费后请保存凭证，名单确认后会分配房间 | 行程、缴费、住宿和截止信息未按决策顺序组织 |
| missed | E073 | structure_clarity | 项目材料与汇报顺序在通知中交叉排列 | 材料要求与各组顺序交叉排列，影响信息查找 |
| missed | E073 | structure_clarity | 项目材料与汇报顺序在通知中交叉排列 | 材料要求与各组顺序交叉排列，影响信息查找 |
| unstable | A02 | — |  | R1=[logic_conflict,notification_completeness]；R2=[logic_conflict,notification_completeness]（相对R1 +— / -—）；R3=[typo]（相对R1 +typo / -logic_conflict,notification_completeness） |
| unstable | A04 | — |  | R1=[date_consistency,logic_conflict]；R2=[logic_conflict]（相对R1 +— / -date_consistency）；R3=[date_consistency,logic_conflict]（相对R1 +— / -—） |
| unstable | E013 | — |  | R1=[logic_conflict,notification_completeness]；R2=[logic_conflict,sensitive_words]（相对R1 +sensitive_words / -notification_completeness）；R3=[logic_conflict]（相对R1 +— / -notification_completeness） |
| unstable | E014 | — |  | R1=[logic_conflict]；R2=[空]（相对R1 +— / -logic_conflict）；R3=[空]（相对R1 +— / -logic_conflict） |
| unstable | E036 | — |  | R1=[logic_conflict]；R2=[logic_conflict]（相对R1 +— / -—）；R3=[date_consistency]（相对R1 +date_consistency / -logic_conflict） |
| unstable | E041 | — |  | R1=[copyright_image,date_consistency,notification_completeness]；R2=[copyright_image,notification_completeness]（相对R1 +— / -date_consistency）；R3=[copyright_image,date_consistency,notification_completeness]（相对R1 +— / -—） |
| unstable | E045 | — |  | R1=[portrait_rights]；R2=[copyright_image,portrait_rights]（相对R1 +copyright_image / -—）；R3=[copyright_image,portrait_rights]（相对R1 +copyright_image / -—） |
| unstable | E051 | — |  | R1=[sensitive_words]；R2=[logic_conflict,political_risk]（相对R1 +political_risk,logic_conflict / -sensitive_words）；R3=[logic_conflict,political_risk]（相对R1 +political_risk,logic_conflict / -sensitive_words） |
| unstable | E066 | — |  | R1=[image_alt]；R2=[空]（相对R1 +— / -image_alt）；R3=[image_alt]（相对R1 +— / -—） |
| unstable | E073 | — |  | R1=[structure_clarity]；R2=[空]（相对R1 +— / -structure_clarity）；R3=[空]（相对R1 +— / -structure_clarity） |
