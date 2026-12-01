import { describe, expect, it } from 'vitest';
import { executeAgentTool, toolDefinitions } from '@/lib/agentExecutor';
import {
  buildFocusedReadExcerpt,
  scoreDocumentsBM25,
  tokenizeChineseQuery,
} from '@/lib/articleSearch';
import { createEditorialSession } from '@/lib/editorialTypes';

describe('tokenizeChineseQuery', () => {
  it('segments continuous unspaced Chinese queries into meaningful domain and lexical tokens', () => {
    const tokens1 = tokenizeChineseQuery('教育学部元旦迎新晚会');
    expect(tokens1).toContain('元旦');
    expect(tokens1).toContain('迎新');
    expect(tokens1).toContain('晚会');

    const tokens2 = tokenizeChineseQuery('佛年教育学讲坛人工智能');
    expect(tokens2).toContain('佛年');
    expect(tokens2).toContain('讲坛');
    expect(tokens2).toContain('人工智能');
  });

  it('strips conversational stop phrases while retaining core entities', () => {
    const tokens = tokenizeChineseQuery('请帮我写一篇关于影子校长第十期结项答辩会的公众号推文');
    expect(tokens).toContain('影子校长');
    expect(tokens).toContain('结项');
    expect(tokens).toContain('答辩会');
    expect(tokens).not.toContain('请帮我');
    expect(tokens).not.toContain('公众号');
    expect(tokens).not.toContain('推文');
  });

  it('returns empty array for blank input', () => {
    expect(tokenizeChineseQuery('')).toEqual([]);
    expect(tokenizeChineseQuery('   ')).toEqual([]);
    expect(tokenizeChineseQuery(undefined)).toEqual([]);
  });
});

describe('scoreDocumentsBM25', () => {
  it('ranks specialized low-DF terms (佛年, 影子校长) above generic high-DF terms (教育, 活动)', () => {
    const docs = [
      ...Array.from({ length: 8 }, (_, idx) => ({
        id: `generic-${idx}`,
        title: `教育学部日常教学与校园教育活动简报 ${idx + 1}`,
        content: '本次教育活动围绕日常教学与校园管理展开交流，展示了丰富的教育活动成果。'.repeat(3),
        tags: ['教育', '活动'],
      })),
      {
        id: 'fonian-special',
        title: '佛年讲坛 | 生成式人工智能赋能未来教师素养专场',
        content: '佛年教育学讲坛特邀专家围绕人工智能与课堂教学深度融合展开学术分享。',
        tags: ['佛年讲坛'],
      },
      {
        id: 'shadow-principal',
        title: '未来教育引领者 | 影子校长第十期结项答辩会圆满举行',
        content: '本期影子校长项目学员汇报了跟岗研修收获与治校办学体会。',
        tags: ['影子校长'],
      },
    ];

    const fonianRanked = scoreDocumentsBM25(docs, '佛年教育学讲坛教育活动');
    expect(fonianRanked[0].doc.id).toBe('fonian-special');
    expect(fonianRanked[0].score).toBeGreaterThan(fonianRanked[1].score);

    const shadowRanked = scoreDocumentsBM25(docs, '影子校长教育活动');
    expect(shadowRanked[0].doc.id).toBe('shadow-principal');
    expect(shadowRanked[0].score).toBeGreaterThan(shadowRanked[1].score);
  });
});

describe('buildFocusedReadExcerpt', () => {
  it('returns verbatim text when length <= 1000 chars with truncated: false', () => {
    const shortText = '这是一篇短小的通知正文，包含时间、地点与报名方式。'.repeat(10);
    expect(shortText.length).toBeLessThanOrEqual(1000);
    const res = buildFocusedReadExcerpt(shortText, '报名方式', 1000);
    expect(res.truncated).toBe(false);
    expect(res.totalChars).toBe(shortText.length);
    expect(res.excerpt).toBe(shortText);
  });

  it('builds a <= 1000 char structured excerpt preserving lead, headings, query-matched paragraph, and closer when > 1000 chars', () => {
    const longArticle = [
      '为深入推进卓越育人工作，涵养教育学子“追求卓越，引领未来”的学术追求，11月20日下午，教育学部年度学术盛典在普陀校区文科大楼隆重举行。',
      '## 智启未来新篇',
      '第一部分背景段落：介绍了学部近年来在课程思政与教材建设方面的常规推进情况，涵盖多门本科核心课程。'.repeat(8),
      '## 深耕实践沃土',
      '核心焦点段落：影子校长第十期学员代表在答辩现场详细汇报了在基地学校开展跨学科教学改革与人工智能助教实验的突破性成果。'.repeat(3),
      '第三部分常规段落：与会师生分小组进行了自由交流与合影留念，现场气氛热烈融洽。'.repeat(8),
      '## 笃行致远担当',
      '第四部分常规段落：总结了未来一学年的工作规划与日常事务安排。'.repeat(8),
      '图｜张晓华  文｜李明月  编辑｜王心怡  审核｜陈老师',
    ].join('\n\n');

    expect(longArticle.length).toBeGreaterThan(1000);
    const res = buildFocusedReadExcerpt(longArticle, '影子校长 人工智能助教', 1000);
    expect(res.truncated).toBe(true);
    expect(res.totalChars).toBe(longArticle.length);
    expect(res.excerpt.length).toBeLessThanOrEqual(1000);
    expect(res.excerpt).toContain('为深入推进卓越育人工作');
    expect(res.excerpt).toContain('智启未来新篇');
    expect(res.excerpt).toContain('深耕实践沃土');
    expect(res.excerpt).toContain('影子校长第十期学员代表');
    expect(res.excerpt).toContain('图｜张晓华');
  });
});

describe('executeAgentTool read progressive excerpt & schema', () => {
  it('exposes optional query in read tool schema and returns bounded excerpt payload while keeping full text in session.evidence', async () => {
    const defs = toolDefinitions(['read']);
    expect(defs).toHaveLength(1);
    const params = defs[0].function.parameters as {
      properties: Record<string, unknown>;
      required: string[];
    };
    expect(params.properties).toHaveProperty('documentId');
    expect(params.properties).toHaveProperty('query');
    expect(params.required).toEqual(['documentId']);

    const fullText = [
      '开篇导语：佛年教育学讲坛特邀学术报告会在文科大楼顺利举行。',
      '## 理论前沿探索',
      '中间常规背景内容，介绍历届活动概况与参会嘉宾名单。'.repeat(25),
      '## 核心观点聚焦',
      '重点段落：主讲人系统阐释了影子校长研修体系对未来教育家精神培育的关键作用。'.repeat(4),
      '补充背景段落，记录现场互动问答细节与延伸阅读书目。'.repeat(25),
      '图｜王磊  文｜周敏  编辑｜赵静  审核｜刘老师',
    ].join('\n\n');
    expect(fullText.length).toBeGreaterThan(1200);

    const session = createEditorialSession('session-read-test');
    session.task.objective = '影子校长研修体系';

    const execution = await executeAgentTool(
      session,
      {
        index: 0,
        id: 'call-read-1',
        name: 'read',
        arguments: JSON.stringify({ documentId: 'article:ecnu-001', query: '影子校长 教育家精神' }),
        parsedArguments: { documentId: 'article:ecnu-001', query: '影子校长 教育家精神' },
        status: 'ready',
      },
      {
        runId: 'run-1',
        workflow: 'authoring',
        sources: {
          search: async () => [],
          read: async (documentId) => ({
            documentId,
            title: '佛年讲坛专题报道',
            text: fullText,
            complete: true,
            kind: 'library',
          }),
        },
        modelText: async () => ({
          content: '{}',
          modelCall: {
            callId: 'c1',
            stage: 'review',
            attempt: 1,
            contractVersion: 'v3',
            startedAt: '2026-01-01T00:00:00Z',
            endedAt: '2026-01-01T00:00:01Z',
            result: 'ok',
            acceptedCount: 1,
            quarantinedCount: 0,
            errorCodes: [],
            protocol: 'sse',
            modelName: 'mock',
            responseModelName: 'mock',
            usage: null,
            latencyMs: 1,
            firstTokenMs: 1,
          },
        }),
      },
    );

    expect(execution.result.status).toBe('progress');
    // Full evidence & receipt are preserved intact
    const storedEvidence = execution.session.evidence.find(
      (e) => e.provenance.documentId === 'article:ecnu-001',
    );
    expect(storedEvidence).toBeDefined();
    expect(storedEvidence?.text).toBe(fullText);
    expect(execution.session.readReceipts).toHaveLength(1);
    expect(execution.session.readReceipts[0].range).toEqual([0, fullText.length]);

    // Returned payload contains bounded excerpt <= 1000 chars
    const payload = execution.payload as Array<{
      documentId: string;
      title: string;
      totalChars: number;
      truncated: boolean;
      excerpt: string;
    }>;
    expect(Array.isArray(payload)).toBe(true);
    expect(payload).toHaveLength(1);
    expect(payload[0].title).toBe('佛年讲坛专题报道');
    expect(payload[0].totalChars).toBe(fullText.length);
    expect(payload[0].truncated).toBe(true);
    expect(payload[0].excerpt.length).toBeLessThanOrEqual(1000);
    expect(payload[0].excerpt).toContain('影子校长研修体系');
    expect(payload[0].excerpt).toContain('图｜王磊');
  });
});
