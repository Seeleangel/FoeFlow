import { saveTemplate } from './libraryStorage';
import type { StyleTemplate } from '@/types';

export const BUILTIN_TEMPLATES: StyleTemplate[] = [
  {
    id: 'builtin-general',
    name: '未来教育引领者 · 团学综合推文',
    description: '适用于华东师范大学教育学部「未来教育引领者」公众号日常团学文化、节气问候与综合专题推文',
    sourceType: 'built-in',
    structureJson: {
      titlePattern: '栏目名 | 四字对仗或主副标题',
      intro: '开篇引入（点明育人立意、时令意境或教育学初心，引出推文核心主题）',
      body: '主体内容（分 2–3 个四字/七字对仗小标题展开核心板块）',
      closing: '结尾升华（呼应“追求卓越，引领未来”学部精神，文末附标准落款：教育学部团委宣传媒体部 / 文案｜ / 排版｜ / 指导教师｜，具体人名默认留空）',
    },
    formSchema: [],
    coCreationPrompt:
      '你正在为华东师范大学教育学部团委、学生事务部官方公众号「未来教育引领者」(ecnujyxz) 撰写团学综合推文。请采用“栏目名 | 主标题”格局、凝练温润的开篇导语、工整的四字或对仗小标题，并在文末升华“追求卓越，引领未来”的教育人情怀。',
    sampleSnippets:
      '立德树人守初心，启智润心育栋梁。在丽娃河畔的晨光与书香中，教育学部学子以笃行之姿奔赴未来教育的新征程……',
    createdAt: 1713052800000,
    updatedAt: 1713052800000,
  },
  {
    id: 'builtin-activity-report',
    name: '团学活动纪实 / 新闻回顾',
    description: '适用于团校开班、主题团日、“五个一百”研讨、“青蓝茶叙”交流、开学典礼及学术工作坊等活动回顾',
    sourceType: 'built-in',
    structureJson: {
      titlePattern: '团校风采 / 活动回顾 | “主题口号” + 活动名称顺利举行',
      lead: '导语（时代背景/育人目标 + 日期、文科大楼/文附楼/田家炳教育书院地点、出席师生嘉宾与活动全称）',
      sections: '过程纪实（以“立柱架梁固本源 / 问道贤达听金石 / 砺剑青春挥旌旗”等对仗小标题串联致辞、分享与研讨环节）',
      voices: '学思践悟（可选：参会团员或学生代表一句话感悟）',
      closing: '总结升华与署名落款（凝练活动成效，文末附标准落款：教育学部团委宣传媒体部 / 文案｜ / 排版｜ / 指导教师｜，具体人名默认留空）',
    },
    formSchema: [],
    coCreationPrompt:
      '你正在撰写华东师范大学教育学部「未来教育引领者」团学活动纪实推文。开篇请兼具高度与要素完整性（背景宗旨 + 时间地点嘉宾），正文分环节配置凝练对仗的小标题，准确转述嘉宾寄语与师生互动细节，语言庄重饱满、层次清晰。',
    sampleSnippets:
      '为深入学习贯彻习近平总书记关于青年工作的重要思想，引导团员青年挺膺担当，教育学部第22期团校开班仪式在文附楼218室顺利举行……',
    createdAt: 1713052801000,
    updatedAt: 1713052801000,
  },
  {
    id: 'builtin-event-notice',
    name: '讲座沙龙 / 活动预告通知',
    description: '适用于佛年教育学讲坛、科研工作坊、选调生宣讲、趣味运动会及文体活动邀请函与报名通知',
    sourceType: 'built-in',
    structureJson: {
      titlePattern: '活动预告 / 佛年讲坛 | 极具吸引力的主题钩子 + 邀请函',
      hook: '开篇痛点共鸣或学术前沿引入（拉近与教育学子的距离）',
      highlights: '核心看点与主讲嘉宾简介（分点呈现活动收获、名师风采或趣味环节）',
      logistics: '活动信息卡（时间、校区楼宇教室、面向人群、报名方式与截止时间）',
      callToAction: '结尾号召与温馨提示',
    },
    formSchema: [],
    coCreationPrompt:
      '你正在撰写华东师范大学教育学部「未来教育引领者」讲座沙龙或活动预告推文。请兼顾学术质感与青年亲和力，突出活动核心价值与嘉宾亮点，并清晰列出时间、地点与报名方式。',
    sampleSnippets:
      '通关科研，从这一站开始！无论你是初涉学术的科研萌新，还是正在打磨论文的进阶学子，这场干货满满的科研工作坊都不容错过……',
    createdAt: 1713052802000,
    updatedAt: 1713052802000,
  },
  {
    id: 'builtin-practice-feature',
    name: '实践育人 / 学子风采展播',
    description: '适用于“影子校长”研修、寒暑期社会实践、数字支教、学生表彰大会、国赛获奖喜报与优秀学子专访',
    sourceType: 'built-in',
    structureJson: {
      titlePattern: '追求卓越·引领未来 / “影”领卓越 | 实践项目或先进典型专题主标题',
      overview: '总起导语（勾勒教育学部实践育人品牌格局与青年学子躬行致远的精神风貌）',
      stories: '多维风采展播（分团队、分人物或分篇章呈现一线教育实践、支教故事、答辩风采或获奖感悟）',
      elevation: '结语展望（勉励广大学子知行合一、把论文写在祖国大地上，成为优秀的未来教育引领者）',
    },
    formSchema: [],
    coCreationPrompt:
      '你正在撰写华东师范大学教育学部「未来教育引领者」实践育人或学子风采专题推文。请注重故事感与育人温度，将个体奋斗融入“追求卓越，引领未来”的学部精神，展现未来教育家的青春担当。',
    sampleSnippets:
      '择善而从，力学笃行。从丽娃河畔走向基础教育一线，教育学部学子在“影子校长”研修与社会实践中丈量教育大地，书写青春答卷……',
    createdAt: 1713052803000,
    updatedAt: 1713052803000,
  },
];

export async function seedBuiltinTemplates(): Promise<void> {
  console.log('[seedBuiltinTemplates] Starting, count:', BUILTIN_TEMPLATES.length);
  for (const template of BUILTIN_TEMPLATES) {
    console.log('[seedBuiltinTemplates] Saving template:', template.id, template.name);
    await saveTemplate(template);
    console.log('[seedBuiltinTemplates] Saved template:', template.id);
  }
  console.log('[seedBuiltinTemplates] Done');
}
