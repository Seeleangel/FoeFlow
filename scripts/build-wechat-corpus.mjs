import fs from 'node:fs';
import path from 'node:path';

const WECHAT_DIR = 'C:/Users/youyouyouyou/ecnujyxz-wechat-articles/articles';
const SEED_TS_PATH = path.resolve('src/lib/seedBuiltinArticles.ts');
const OUT_JSON_PATH = path.resolve('src/lib/builtinWechatArticles.json');

const seedSrc = fs.readFileSync(SEED_TS_PATH, 'utf8');
const existingMatch = seedSrc.match(/export const (?:WEBSITE_)?BUILTIN_ARTICLES: UserArticle\[\] = (\[[\s\S]*?\n\]);/);
const existingArticles = existingMatch ? JSON.parse(existingMatch[1]) : [];
const existingNormTitles = new Set(
  existingArticles
    .filter((a) => String(a.id).startsWith('ecnu-foeflow-'))
    .map((a) => String(a.title).replace(/\s+/g, '')),
);

const BYLINE_PREFIX_RE =
  /^(?:文案|文字|撰稿|文|排版|美编|编辑|摄影|图片|图|审核|初审|复审|终审|指导老师|指导教师|来源|供稿|出品|统筹|策划|鸣谢|声明|附件|扫码|扫描|点击|长按)/;

function parseFrontmatter(raw) {
  const normalized = raw.replace(/\r\n/g, '\n');
  const fmMatch = normalized.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!fmMatch) return null;
  const fm = fmMatch[1];
  const getField = (name) => {
    const line = fm.split('\n').find((l) => l.startsWith(`${name}:`));
    if (!line) return '';
    return line
      .slice(name.length + 1)
      .trim()
      .replace(/^"(.*)"$/, '$1')
      .replace(/\\"/g, '"')
      .trim();
  };
  return {
    title: getField('title'),
    publishedAt: getField('published_at'),
    url: getField('url'),
    body: normalized.slice(fmMatch[0].length),
  };
}

function cleanWechatBody(rawBody, title) {
  let body = rawBody.replace(/\r\n/g, '\n');
  // Strip leading # ... H1 heading line
  body = body.replace(/^\s*#\s+[^\n]+\n*/, '');
  // Strip all Markdown image tags ![](...) / ![...](...)
  body = body.replace(/!\[[^\]]*\]\([^)]*\)/g, '');
  // Strip any raw HTML tags <...>
  body = body.replace(/<\/?[a-zA-Z][^>]*>/g, '');
  // Convert markdown links [label](https://...) to label
  body = body.replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, '$1');
  // Strip standalone ^(?:##\s*)?图\s*\d+... figure caption lines
  body = body.replace(/^\s*(?:##\s*)?(?:\*\*)?图\s*\d+[^\n]*$/gm, '');

  const rawLines = body.split('\n').map((l) => l.trim());
  const normTitle = title.replace(/\s+/g, '');

  // Convert standalone short bold lines ^\*\*([^*\n]{2,28})\*\*$ when surrounded by blank lines
  for (let i = 0; i < rawLines.length; i++) {
    const prevBlank = i === 0 || rawLines[i - 1] === '';
    const nextBlank = i === rawLines.length - 1 || rawLines[i + 1] === '';
    const m = rawLines[i].match(/^\*\*([^*\n]{2,28})\*\*$/);
    if (m && prevBlank && nextBlank) {
      const inner = m[1].trim();
      if (inner.replace(/\s+/g, '') === normTitle) {
        rawLines[i] = '';
        continue;
      }
      if (
        inner.length >= 2 &&
        inner.length <= 28 &&
        !BYLINE_PREFIX_RE.test(inner) &&
        !/^[0-9]+$/.test(inner) &&
        !/[。！？；]$/.test(inner)
      ) {
        rawLines[i] = `## ${inner}`;
      }
    }
  }

  // Strip remaining inline ** markers so pure-text readers and styleDistiller don't see raw asterisks
  body = rawLines.join('\n').replace(/\*\*/g, '');
  // Collapse 3+ consecutive newlines into \n\n and trim
  body = body.replace(/\n{3,}/g, '\n\n').trim();
  return body;
}

function classifyArticle(title, content) {
  const tags = [];
  const addTag = (t) => {
    if (!tags.includes(t) && tags.length < 3) tags.push(t);
  };
  const text = `${title}\n${content.slice(0, 800)}`;

  if (/影子校长/.test(title) || /影子校长/.test(text)) addTag('影子校长');
  if (
    /团校|团学|团课|团日|团委|学生会|研会|社团|青马/.test(title) ||
    /团校|主题团日|团支部/.test(text)
  ) {
    addTag('团校风采');
  }
  if (
    /社会实践|寒假实践|暑期实践|支教|调研|五个一百|行走/.test(title) ||
    /社会实践|实践团队|数字支教/.test(text)
  ) {
    addTag('社会实践');
  }
  if (/志愿|公益|雷锋|服务|爱心|伴读|无偿献血/.test(title) || /志愿服务|志愿者/.test(text)) {
    addTag('志愿服务');
  }
  if (
    /心灵氧吧|节气|立春|雨水|惊蛰|春分|清明|谷雨|立夏|小满|芒种|夏至|小暑|大暑|立秋|处暑|白露|秋分|寒露|霜降|立冬|小雪|大雪|冬至|小寒|大寒|春日|秋日|冬日|夏日|元旦|中秋|端午|重阳|春节|元宵/.test(
      title,
    )
  ) {
    if (/心灵氧吧/.test(title)) addTag('心灵氧吧');
    addTag('节气与校园');
  }
  if (/创客行/.test(title)) addTag('创客行');
  if (
    /讲坛|讲座|沙龙|论坛|研讨会|学术|读书会|报告会|青蓝茶叙|国际学术周/.test(title) ||
    /学术讲座|学术沙龙|佛年教育学讲坛/.test(text)
  ) {
    addTag('学术讲座');
  }
  if (/专访|人物|榜样|学子风采|党员风采|教师风采|奖学金|标兵|毕业生|E生引领/.test(title)) {
    addTag('人物专访');
  }
  if (/师德|师风|教师节|先生|育人|导师|名师/.test(title)) {
    addTag('师德师风');
  }
  if (/预告|报名|招募|征集|通知|邀请函|来袭|选拔/.test(title)) {
    addTag('活动预告');
  }
  if (
    /纪实|回顾|顺利举行|圆满落幕|成功举办|圆满结束|顺利开展|召开/.test(title) ||
    tags.length === 0
  ) {
    addTag('活动纪实');
  }

  let templateId = 'builtin-activity-report';
  if (tags.includes('活动预告') || /预告|报名|招募|征集|通知|邀请/.test(title)) {
    templateId = 'builtin-event-notice';
  } else if (
    tags.includes('影子校长') ||
    tags.includes('社会实践') ||
    tags.includes('志愿服务') ||
    tags.includes('人物专访')
  ) {
    templateId = 'builtin-practice-feature';
  }

  return { tags, templateId };
}

const files = fs
  .readdirSync(WECHAT_DIR)
  .filter((f) => f.endsWith('.md'))
  .sort();

const items = [];
for (const file of files) {
  const raw = fs.readFileSync(path.join(WECHAT_DIR, file), 'utf8');
  const parsed = parseFrontmatter(raw);
  if (!parsed || !parsed.title || !parsed.url) continue;

  const normTitle = parsed.title.replace(/\s+/g, '');
  if (existingNormTitles.has(normTitle)) continue;

  const content = cleanWechatBody(parsed.body, parsed.title);
  if (content.replace(/\s+/g, '').length < 50) continue;

  const iso = `${parsed.publishedAt.replace(' ', 'T')}:00+08:00`;
  const createdAt = Date.parse(iso);
  if (!Number.isFinite(createdAt)) {
    throw new Error(`Invalid published_at in ${file}: ${parsed.publishedAt}`);
  }

  const { tags, templateId } = classifyArticle(parsed.title, content);
  items.push({
    file,
    title: parsed.title,
    sourceUrl: parsed.url,
    content,
    templateId,
    tags,
    createdAt,
  });
}

// Sort by published_at descending (newest first), tie-breaking by filename descending
items.sort((a, b) => b.createdAt - a.createdAt || b.file.localeCompare(a.file));

const wechatArticles = items.map((item, idx) => ({
  id: `ecnu-wx-${String(idx + 1).padStart(3, '0')}`,
  title: item.title,
  sourceUrl: item.sourceUrl,
  content: item.content,
  templateId: item.templateId,
  tags: item.tags,
  createdAt: item.createdAt,
}));

fs.writeFileSync(OUT_JSON_PATH, `${JSON.stringify(wechatArticles, null, 2)}\n`, 'utf8');
console.log(`Generated ${wechatArticles.length} WeChat articles -> ${OUT_JSON_PATH}`);
