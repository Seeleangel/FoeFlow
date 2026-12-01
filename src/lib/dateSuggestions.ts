import { callAI } from './ai';

export interface TopicSuggestion {
  tag: string;
  dateLabel: string;
  prompt: string;
}

interface CalendarEvent {
  month: number;
  day: number;
  tag: string;
  prompt: string;
}

const CALENDAR_EVENTS: CalendarEvent[] = [
  { month: 1, day: 1, tag: '元旦 · 节日', prompt: '请帮我生成一篇教育学部元旦新年祝福与校园展望的推文' },
  { month: 1, day: 5, tag: '小寒 · 节气', prompt: '小寒节气将至，想写一篇丽娃河畔期末温书与校园冬日食光推文' },
  { month: 1, day: 20, tag: '大寒 · 节气', prompt: '围绕大寒节气与寒假社会实践，写一篇教育学子寒假留校与旅途叮咛推文' },
  { month: 2, day: 4, tag: '立春 · 节气', prompt: '立春时节万物复苏，想写一篇丽娃河畔校园寻春与新岁寄语的推文' },
  { month: 2, day: 19, tag: '雨水 · 节气', prompt: '结合雨水节气与春季开学，写一篇教育学部新学期返校迎新推文' },
  { month: 3, day: 5, tag: '惊蛰 · 节气', prompt: '惊蛰春雷始鸣，我想写一篇春季晨读与校园早春风物的推文' },
  { month: 3, day: 8, tag: '妇女节 · 节日', prompt: '我想写一篇关于三八妇女节致敬教育学部女性教师与女同学的推文' },
  { month: 3, day: 12, tag: '植树节 · 节日', prompt: '请帮我生成一篇植树节“树木树人”绿色校园主题团日活动推文' },
  { month: 3, day: 20, tag: '春分 · 节气', prompt: '春分昼夜均长，想写一篇春季校园赏花与教育经典春日读书会推文' },
  { month: 4, day: 4, tag: '清明 · 节气', prompt: '围绕清明节气与教育文脉，写一篇缅怀刘佛年等教育先贤与踏青思远的推文' },
  { month: 4, day: 20, tag: '谷雨 · 节气', prompt: '谷雨春光晓，想写一篇暮春校园书香与“佛年教育学讲坛”学术沙龙推文' },
  { month: 4, day: 23, tag: '读书日 · 节日', prompt: '我想写一篇世界读书日教育学部师生共读教育经典分享活动的推文' },
  { month: 5, day: 1, tag: '劳动节 · 节日', prompt: '请帮我生成一篇五一劳动节致敬校园后勤与以劳育人实践者的推文' },
  { month: 5, day: 4, tag: '青年节 · 节日', prompt: '请帮我生成一篇五四青年节弘扬教育学子青春风采与团校担当的推文' },
  { month: 5, day: 5, tag: '立夏 · 节气', prompt: '立夏万物繁茂，想写一篇初夏校园趣味运动会与活力日常的推文' },
  { month: 5, day: 21, tag: '小满 · 节气', prompt: '小满未满万物可期，想写一篇勉励教育学部学子潜心治学的节气推文' },
  { month: 6, day: 1, tag: '儿童节 · 节日', prompt: '我想写一篇六一儿童节与学前教育、特殊教育初心相关的推文' },
  { month: 6, day: 5, tag: '芒种 · 节气', prompt: '芒种忙有所得，结合高考送考与毕业季写一篇耕耘与收获的推文' },
  { month: 6, day: 15, tag: '毕业季 · 校园', prompt: '毕业季到了，想写一篇教育学部欢送毕业生奔赴教育一线与致谢师恩的寄语推文' },
  { month: 6, day: 21, tag: '夏至 · 节气', prompt: '夏至白昼最长，想写一篇记录丽娃河光影与毕业骊歌的推文' },
  { month: 7, day: 7, tag: '小暑 · 节气', prompt: '小暑开启盛夏，想写一篇教育学部暑期社会实践与数字支教出征推文' },
  { month: 7, day: 22, tag: '大暑 · 节气', prompt: '大暑时节夏木阴阴，想写一篇暑期留校科研与“五个一百”研学纪实的推文' },
  { month: 8, day: 7, tag: '立秋 · 节气', prompt: '立秋暑去凉来，想写一篇暑期支教实践总结与秋日教育书单分享推文' },
  { month: 8, day: 23, tag: '处暑 · 节气', prompt: '处暑秋意渐显，想写一篇教育学部开学季迎新准备与新生指南推文' },
  { month: 9, day: 1, tag: '开学季 · 校园', prompt: '新学期开始了，请帮我写一篇教育学部秋季开学季迎新与新篇寄语推文' },
  { month: 9, day: 7, tag: '白露 · 节气', prompt: '白露秋风夜，想写一篇初秋校园漫步与新学期开学寄语推文' },
  { month: 9, day: 10, tag: '教师节 · 节日', prompt: '请帮我生成一篇教师节感恩老师春风化雨、弘扬教育家精神的推文' },
  { month: 9, day: 23, tag: '秋分 · 节气', prompt: '秋分秋色平分，想写一篇校园秋日银杏与教育学部社团招新的推文' },
  { month: 10, day: 1, tag: '国庆节 · 节日', prompt: '我想写一篇国庆节“教育强国，E路有我”家国情怀与红色走读的推文' },
  { month: 10, day: 8, tag: '寒露 · 节气', prompt: '寒露秋深露重，想写一篇文科大楼与图书馆秋夜研读的暖心推文' },
  { month: 10, day: 23, tag: '霜降 · 节气', prompt: '霜降枫叶初丹，想写一篇深秋校园摄影与“影子校长”研修纪实推文' },
  { month: 11, day: 7, tag: '立冬 · 节气', prompt: '立冬万物收藏，想写一篇立冬校园暖心美食与期中共勉推文' },
  { month: 11, day: 22, tag: '小雪 · 节气', prompt: '以校园取暖日记为主题，写一篇小雪节气的暖心推文' },
  { month: 11, day: 27, tag: '感恩季 · 节日', prompt: '结合十一月感恩季，写一篇致敬校园幕后守护者与同窗情谊的推文' },
  { month: 12, day: 7, tag: '大雪 · 节气', prompt: '大雪节气将至，想写一篇冬日图书馆备考与热饮相伴的节气推文' },
  { month: 12, day: 21, tag: '冬至 · 节气', prompt: '冬至大如年，想写一篇校园食堂冬至包饺子与团圆暖意的推文' },
];

const MS_PER_DAY = 1000 * 60 * 60 * 24;

function signedDayDiff(now: Date, event: CalendarEvent): number {
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const y = now.getFullYear();
  let best = Infinity;
  for (const year of [y - 1, y, y + 1]) {
    const targetUtc = Date.UTC(year, event.month - 1, event.day);
    const diff = Math.round((targetUtc - todayUtc) / MS_PER_DAY);
    if (Math.abs(diff) < Math.abs(best)) {
      best = diff;
    }
  }
  return best;
}

function proximityBucket(diff: number): [number, number] {
  if (diff === 0) return [0, 0];
  if (diff >= 1 && diff <= 14) return [1, diff];
  if (diff >= -3 && diff <= -1) return [2, Math.abs(diff)];
  if (diff >= 15 && diff <= 18) return [3, diff];
  if (diff > 18) return [4, diff];
  return [5, 366 + diff];
}

export function getSmartTopicSuggestions(date?: Date): TopicSuggestion[] {
  const now = date ?? new Date();
  const ranked = CALENDAR_EVENTS.map(event => {
    const diff = signedDayDiff(now, event);
    const [bucket, distance] = proximityBucket(diff);
    return { event, diff, bucket, distance };
  }).sort((a, b) => a.bucket - b.bucket || a.distance - b.distance);

  return ranked
    .slice(0, 3)
    .sort((a, b) => a.diff - b.diff)
    .map(({ event }) => ({
      tag: event.tag,
      dateLabel: `${event.month}月${event.day}日`,
      prompt: event.prompt,
    }));
}

export function getDateBasedSuggestions(date?: Date): string[] {
  return getSmartTopicSuggestions(date).map(item => item.prompt);
}

// ── AI-powered suggestions (module-level singleton cache) ──

let _cachedSuggestions: string[] | null = null;
let _fetchPromise: Promise<string[]> | null = null;

const DAY_NAMES = ['日', '一', '二', '三', '四', '五', '六'];

async function fetchAISuggestions(): Promise<string[]> {
  const now = new Date();
  const dateStr = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 星期${DAY_NAMES[now.getDay()]}`;

  const prompt = [
    `今天是${dateStr}。`,
    '你是"未来教育引领者"公众号（华东师范大学教育学部）的内容策划。',
    '请推荐3个今天适合写的推文选题，以满足公众号读者的阅读需求。',
    '要求：',
    '1. 结合当前日期特点（临近节日、教育热点、学期节奏、社会事件等）',
    '2. 适合教育学部公众号定位（学术活动、师生风采、教育政策、校园生活等）',
    '3. 表述为具体的写作请求，如"我想写一篇关于...的推文"',
    '4. 只输出纯 JSON 字符串数组，不要 markdown 代码块，不要解释：',
    '["我想写一篇关于...的推文", "...", "..."]',
  ].join('\n');

  try {
    const res = await callAI({
      messages: [
        { role: 'system', content: '你是公众号内容策划。只输出纯 JSON 字符串数组。' },
        { role: 'user', content: prompt },
      ],
      temperature: 0.8,
      purpose: 'general',
    });

    const text = res.content.trim()
      .replace(/```json\s*/gi, '')
      .replace(/```\s*/g, '');

    const first = text.indexOf('[');
    const last = text.lastIndexOf(']');
    if (first === -1 || last <= first) throw new Error('No JSON array found');

    const arr = JSON.parse(text.substring(first, last + 1));
    if (Array.isArray(arr) && arr.length > 0 && arr.every((s: unknown) => typeof s === 'string' && (s as string).length > 0)) {
      return arr.slice(0, 3);
    }
    throw new Error('Invalid suggestions format');
  } catch (err) {
    console.warn('[fetchAISuggestions] AI call failed, falling back to hardcoded:', err);
    return getDateBasedSuggestions();
  }
}

export function getCachedSuggestions(): string[] | null {
  return _cachedSuggestions;
}

export function prefetchSuggestions(): Promise<string[]> {
  if (_fetchPromise) return _fetchPromise;
  _fetchPromise = fetchAISuggestions().then((result) => {
    _cachedSuggestions = result;
    return result;
  });
  return _fetchPromise;
}
