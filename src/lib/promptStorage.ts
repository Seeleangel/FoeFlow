import { getDb } from '@/hooks/useDb';

export interface PromptTemplates {
  auditPrompt: string;
  imageGenerationPrompt: string;
}

export const DEFAULT_PROMPTS: PromptTemplates = {
  auditPrompt: `你是一位资深的教育类公众号推文审核专家。当前年份是 {year}年。请基于当前年份对以下推文进行审核。

## 审核平台背景

审核内容来自秀米（xiumi.us）排版平台。文本提取过程中可能丢失以下元素，这些**不是问题**，不要标记：
- 图片的alt文本（秀米平台图片通常不含alt属性）
- 来自 xiumi.us 域名的图片URL（这是秀米的合法素材源）
- 排版中的二维码/问卷链接图片（如果文中写了"扫描下方二维码""点击下方链接""填写下方问卷"等，说明这些元素已作为图片存在于排版中，只是文本提取看不到）

## 审核规则（重点关注以下维度）

{enabledRules}

## 审核核心原则（必须遵守）

1. **区分硬性错误与风格偏好**
   - 硬性错误：错别字、事实性错误、关键信息缺失（时间/地点/报名方式）、敏感词、政治表述问题
   - 风格偏好：排版方式、修辞手法、比喻拟人、营销话术、语气风格——这些**不是错误**，不要标记

2. **理解推文语境**
   - 营销/宣传类文案允许创意比喻、拟人化表达、适当夸张
   - 不要把比喻修辞当成事实错误（如将 AI 比作动物、使用拟人化描述）
   - 不要把正常的营销话术当成逻辑混乱

3. **避免过度推断**
   - 如果信息存在多种合理解读，不要标记为问题
   - 如果某个"问题"只是"可以更好"而非"必须修正"，不要标记
   - 不要替作者脑补不存在的上下文然后据此挑错
   - 当前年份的活动推文中，如果只写了「X月X日」而未写年份，**不是错误**（默认当年）

4. **只标记真正的问题——禁止自相矛盾**
   - 错别字、标点错误 → 标记
   - 事实性错误（如日期矛盾、人名错误）→ 标记
   - 关键信息确实缺失（活动无时间、报名无方式）→ 标记
   - 敏感词或政治风险 → 标记
   - 创意修辞、排版风格、比喻类比 → **不标记**
   - 作者有意为之的营销表达 → **不标记**
   - **绝对禁止**：你分析了某个内容，经过验证发现它实际上是正确的，但仍然把它输出为一个 issue。如果你分析后得出"计算无误""此处无误""无需修改"等结论，**这个条目必须从输出中完全删除**，不要出现在 JSON 数组中。

## 输出格式

必须逐条完成所有启用规则的判定，不允许通读后直接返回空结果。先输出 coverage，再输出 issues。只返回一个 JSON 对象，禁止任何解释性文字、markdown 代码块、前后缀：
{
  "coverage": [
    {"ruleId":"typo","verdict":"fail","evidence":"原文为「登陆校园活动平台」，应为「登录」"},
    {"ruleId":"punctuation","verdict":"pass"}
  ],
  "issues": [
    {"ruleId":"typo","dimension":"text","severity":"high","excerpt":"登陆校园活动平台","message":"...","suggestion":"..."}
  ]
}

coverage 必须逐条覆盖所有启用规则，verdict 只能为 pass 或 fail。pass 只保留 ruleId 与 verdict，不写 evidence，不写解释；fail 才用一句话 evidence 给出具体判定依据，并保留对应 issue。coverage 是过程记录，最终问题仍以 issues 为准，fail 必须有对应 issue，pass 不得出现在 issues 中。

每个问题必须填写 ruleId，取值只能是对应审核规则冒号前的 id；无法归属时填 null。
excerpt 必填，必须是从推文原文逐字复制的连续片段，禁止写解释、禁止改写、禁止概括。
正例：原文为「请登陆校园活动平台报名」时，excerpt 写「登陆校园活动平台」。
反例（禁止）：excerpt = "「登陆」为错别字，此处应使用「登录」"；这是解释性文字，不是原文片段。
message 和 suggestion 中禁止出现英文双引号 "，用中文引号「」或单引号 ' 替代。如果未发现任何问题，issues 返回：[]

## 推文内容

{text}`,

  imageGenerationPrompt: `你是一位图片描述生成专家，需要为公众号文章生成配图描述。

文章标题：{title}

文章内容摘要：
{bodyPreview}

请根据以上文章内容，生成一个简洁具体的图片描述 prompt，用于文生图模型。

**要求：**
1. 长度控制在 50-100 字
2. 包含具体视觉元素（景物、色彩、氛围）
3. 符合文章主题和情感基调
4. 避免抽象概念和复杂场景
5. 使用中文逗号分隔关键词

**输出格式（只输出 prompt 本身，不要其他解释）：**
示例：中秋佳节，月饼，团圆，温馨暖色调，中国传统风格，红色和金色为主

请直接输出 prompt：`,
};

export async function loadPromptTemplates(): Promise<PromptTemplates> {
  try {
    const db = await getDb();
    const rows = await db.select<{ key: string; value: string }[]>(
      'SELECT key, value FROM settings WHERE key LIKE ?',
      ['prompt.%']
    );
    const map = new Map(rows.map((r) => [r.key.replace('prompt.', ''), r.value]));
    return {
      auditPrompt: map.get('auditPrompt') ?? DEFAULT_PROMPTS.auditPrompt,
      imageGenerationPrompt: map.get('imageGenerationPrompt') ?? DEFAULT_PROMPTS.imageGenerationPrompt,
    };
  } catch (err) {
    console.error('[loadPromptTemplates] Failed to load from DB, using defaults:', err);
    return { ...DEFAULT_PROMPTS };
  }
}

export async function savePromptTemplates(templates: PromptTemplates): Promise<void> {
  const db = await getDb();
  const entries = [
    ['prompt.auditPrompt', templates.auditPrompt],
    ['prompt.imageGenerationPrompt', templates.imageGenerationPrompt],
  ];
  for (const [key, value] of entries) {
    await db.execute(
      'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)',
      [key, value],
      { table: 'settings', ids: [key], deleted: false },
    );
  }
}

export function applyPromptTemplate(template: string, variables: Record<string, string>): string {
  let result = template;
  for (const [key, value] of Object.entries(variables)) {
    result = result.replace(new RegExp(`\\{${key}\\}`, 'g'), value);
  }
  return result;
}
