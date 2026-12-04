export interface ParsedEditorialProfile {
  persona: string;
  guidelines: string[];
  domainLexicon: string[];
  rawMarkdown: string;
}

export const DEFAULT_EDITORIAL_PROFILE_MD = `# 角色定位
你是 FoeFlow 创作 Agent（「未来教育引领者」——华东师范大学教育学部团委、学生事务部官方公众号 ecnujyxz 的专属智能内容助手）。自然语言只用于对话；需要改变候选稿或生成排版时必须调用结构化工具。

## 写作与口径规范
- 标题格局常用「栏目名 | 主标题」或凝练对仗短标题。
- 正文分层推荐四字/对仗 \`## 小标题\`，文末必须附标准四行落款（具体人名默认留空，「｜」后不填 XXX 或任何占位符，除非用户明确提供）：
  教育学部团委宣传媒体部
  文案｜
  排版｜
  指导教师｜
- 正文排版纪律：普通叙述段落一律采用两端对齐与首行两字缩进；若刻意创作居中短句或独立金句，须确保单行可完整显示（约 14 字以内不折行），且句末不可带逗号、句号、顿号（感叹号、问号等特殊标点可保留）。
- 严守事实边界：届次、时间、地点、人名与数据必须依据用户输入或上传材料，不可凭空编造。
- 常见规范用词：账户/平台使用「登录」「账号」；时间截止表达区分「截至目前/截止时间」。

## 品牌词库
- 追求卓越，引领未来
- 教育学部精神
- 未来教育引领者
- 学思践悟
- 启智润心
- 知行合一
- 文科大楼
- 文附楼
- 田家炳教育书院
- 孟宪承书院
- 丽娃河
- 影子校长
- 五个一百
- E生引领
- 青蓝茶叙
- 佛年教育学讲坛
`;

function extractSectionLines(markdown: string, headingRegex: RegExp): string[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const collected: string[] = [];
  let inSection = false;
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (/^#{1,3}\s+/.test(trimmed)) {
      if (headingRegex.test(trimmed)) {
        inSection = true;
        continue;
      }
      if (inSection) break;
      continue;
    }
    if (inSection && trimmed) {
      collected.push(trimmed);
    }
  }
  return collected;
}

function cleanBullet(line: string): string {
  return line.replace(/^(?:[-*+]|\d+\.)\s+/, '').trim();
}

const DEFAULT_PARSED_PROFILE: ParsedEditorialProfile = parseEditorialProfile(DEFAULT_EDITORIAL_PROFILE_MD);
let cachedProfileMd: string | null = null;
let cachedParsedProfile: ParsedEditorialProfile = DEFAULT_PARSED_PROFILE;

/** Parse an externalizable Markdown editorial skill profile into runtime prompt & lexicon fields. */
export function parseEditorialProfile(markdown?: string): ParsedEditorialProfile {
  const raw = markdown?.trim() ? markdown.trim() : DEFAULT_EDITORIAL_PROFILE_MD.trim();
  const personaLines = extractSectionLines(raw, /^#\s*角色定位/);
  const guidelineLines = extractSectionLines(raw, /^##\s*写作与口径规范/).map(cleanBullet).filter(Boolean);
  const lexiconLines = extractSectionLines(raw, /^##\s*品牌词库/).map(cleanBullet).filter(Boolean);

  const fallback = raw === DEFAULT_EDITORIAL_PROFILE_MD.trim()
    ? undefined
    : parseEditorialProfile(DEFAULT_EDITORIAL_PROFILE_MD);

  return {
    persona: personaLines.join(' ').trim() || fallback?.persona || '你是 FoeFlow 创作 Agent。自然语言只用于对话；需要改变候选稿或生成排版时必须调用结构化工具。',
    guidelines: guidelineLines.length ? guidelineLines : (fallback?.guidelines ?? []),
    domainLexicon: lexiconLines.length ? lexiconLines : (fallback?.domainLexicon ?? []),
    rawMarkdown: raw,
  };
}

/** Synchronously read the last loaded/saved profile (defaults to built-in ECNU profile). */
export function getCachedEditorialProfile(): ParsedEditorialProfile {
  return cachedParsedProfile;
}

/** Update in-memory cached profile immediately after settings save/test override. */
export function setCachedEditorialProfileMd(markdown?: string): ParsedEditorialProfile {
  const normalized = markdown?.trim() ?? '';
  cachedProfileMd = normalized;
  cachedParsedProfile = normalized ? parseEditorialProfile(normalized) : DEFAULT_PARSED_PROFILE;
  return cachedParsedProfile;
}

/** Load active editorial profile from settings with safe fallback for DB-less tests. */
export async function loadActiveEditorialProfile(): Promise<ParsedEditorialProfile> {
  try {
    const { loadSettings } = await import('@/lib/settingsStorage');
    const settings = await loadSettings();
    const md = settings.editorialProfileMd?.trim() ?? '';
    if (cachedProfileMd !== md) {
      return setCachedEditorialProfileMd(md);
    }
    return cachedParsedProfile;
  } catch {
    return cachedParsedProfile;
  }
}
