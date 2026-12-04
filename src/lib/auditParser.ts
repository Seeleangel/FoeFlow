import { AUDIT_RULE_IDS, type AuditResult } from '@/types';
import { withAuditIssueIds } from './auditFeedback';

const AUDIT_RULE_ID_SET: ReadonlySet<string> = new Set(AUDIT_RULE_IDS);

const SEVERITY_ALIASES: Record<string, 'high' | 'medium' | 'low' | 'pass'> = {
  high: 'high', critical: 'high', blocking: 'high', fatal: 'high', 严重: 'high', 高危: 'high', 致命: 'high',
  medium: 'medium', warning: 'medium', 中: 'medium', 中危: 'medium', 警告: 'medium',
  low: 'low', info: 'low', 低: 'low', 低危: 'low', 提示: 'low',
  pass: 'pass', 通过: 'pass',
};
const DIMENSION_ALIASES: Record<string, 'text' | 'content' | 'compliance' | 'layout'> = {
  text: 'text', typo: 'text', punctuation: 'text', 文字: 'text', 文本: 'text',
  content: 'content', date_consistency: 'content', logic_conflict: 'content', notification_completeness: 'content', paragraph_length: 'content', structure_clarity: 'content', 内容: 'content',
  compliance: 'compliance', sensitive_words: 'compliance', copyright_image: 'compliance', portrait_rights: 'compliance', political_risk: 'compliance', 合规: 'compliance',
  layout: 'layout', image_alt: 'layout', 排版: 'layout', 图片: 'layout',
};

function repairUnescapedQuotes(json: string): string {
  let result = '';
  let inString = false;
  let escapeNext = false;

  for (let i = 0; i < json.length; i++) {
    const char = json[i];

    if (escapeNext) {
      result += char;
      escapeNext = false;
      continue;
    }

    if (char === '\\') {
      result += char;
      escapeNext = true;
      continue;
    }

    if (char === '"') {
      if (!inString) {
        // 开始字符串
        inString = true;
        result += char;
        continue;
      }

      // 尝试判断这个 " 是字符串结束还是内容中的未转义引号
      // 向后查找第一个非空白字符
      let j = i + 1;
      while (j < json.length && /\s/.test(json[j])) {
        j++;
      }
      const nextChar = json[j];

      // 如果后面紧跟结构字符，说明是合法的字符串结束符
      if (nextChar === ':' || nextChar === ',' || nextChar === '}' || nextChar === ']') {
        inString = false;
        result += char;
      } else {
        // 未转义的引号，替换为中文引号
        result += '」';
      }
      continue;
    }

    result += char;
  }

  return result;
}

export function parseAuditResult(raw: string): AuditResult {
  // 1. 先剥离 markdown 代码块标记，再提取 JSON 对象或数组
  const unfenced = raw
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();
  const objIdx = unfenced.indexOf('{');
  const arrIdx = unfenced.indexOf('[');
  let cleaned = unfenced;
  if (arrIdx !== -1 && (objIdx === -1 || arrIdx < objIdx)) {
    const arrayMatch = unfenced.match(/\[[\s\S]*\]/);
    if (arrayMatch) cleaned = arrayMatch[0];
  } else if (objIdx !== -1) {
    const objectMatch = unfenced.match(/\{[\s\S]*\}/);
    if (objectMatch) cleaned = objectMatch[0];
  }
  cleaned = cleaned.trim();

  // 2. 解析 JSON，先尝试原样解析，失败后做引号修复再试
  let parsed: unknown;
  let parseStatus: 'ok' | 'degraded' = 'ok';
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    try {
      const repaired = repairUnescapedQuotes(cleaned);
      parsed = JSON.parse(repaired);
      parseStatus = 'degraded';
    } catch {
      return { issues: [], parseStatus: 'failed', rawResponse: raw };
    }
  }

  const rawItems = Array.isArray(parsed) ? parsed : parsed && typeof parsed === 'object' && Array.isArray((parsed as { issues?: unknown }).issues) ? (parsed as { issues: unknown[] }).issues : undefined;
  if (!rawItems) {
    return { issues: [], parseStatus: 'failed', rawResponse: raw };
  }
  const items = rawItems.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item));
  const coverage = !Array.isArray(parsed) && Array.isArray((parsed as { coverage?: unknown }).coverage)
    ? (parsed as { coverage: Record<string, unknown>[] }).coverage.filter(item => item && typeof item === 'object').map(item => ({
      ruleId: typeof item.ruleId === 'string' && AUDIT_RULE_ID_SET.has(item.ruleId) ? item.ruleId : null,
      verdict: item.verdict === 'fail' ? 'fail' as const : 'pass' as const,
      evidence: typeof item.evidence === 'string' ? item.evidence : '',
    }))
    : undefined;

  const toText = (value: unknown): string => (typeof value === 'string' ? value : value == null ? '' : String(value));
  let unknownValueCount = 0;
  const issues = withAuditIssueIds(items.map((item) => {
    const severityKey = toText(item.severity).toLowerCase();
    const dimensionKey = toText(item.dimension).toLowerCase();
    const severity = SEVERITY_ALIASES[severityKey] ?? 'high';
    const dimension = DIMENSION_ALIASES[dimensionKey] ?? 'text';
    if (severityKey && !SEVERITY_ALIASES[severityKey]) unknownValueCount++;
    if (dimensionKey && !DIMENSION_ALIASES[dimensionKey]) unknownValueCount++;
    const rawLocation = item.excerpt ?? item.location;
    return {
      dimension,
      severity,
      ruleId: typeof item.ruleId === 'string' && AUDIT_RULE_ID_SET.has(item.ruleId) ? item.ruleId : null,
      message: toText(item.message),
      suggestion: toText(item.suggestion),
      location: rawLocation == null ? undefined : toText(rawLocation),
    };
  }));
  // 过滤掉自相矛盾的 issue（LLM 分析后确认无误但仍输出的条目）
  const selfContradictKeywords = [
    '无需修改', '计算无误', '此处无误', '核实无误', '经复核', '经仔细核算',
    '计算正确', '无错误', '不存在问题', '没有问题', '并非错误', '不是错误',
  ];
  const filteredIssues = issues.filter((issue) => {
    const text = `${issue.message} ${issue.suggestion}`.toLowerCase();
    return !selfContradictKeywords.some((kw) => text.includes(kw.toLowerCase()));
  });
  return {
    issues: filteredIssues,
    parseStatus,
    filteredOutCount: issues.length - filteredIssues.length,
    unknownValueCount,
    ...(coverage ? { coverage } : {}),
    ...(parseStatus === 'degraded' ? { rawResponse: raw } : {}),
  };
}
