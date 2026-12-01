import { describe, it, expect, beforeEach } from 'vitest';
import { BUILTIN_ARTICLES, seedBuiltinArticles } from '../seedBuiltinArticles';
import { distillStyleFromArticles, formatDistilledStylePrompt } from '../styleDistiller';
import { initDb } from '@/hooks/useDb';
import { deleteUserArticle, getAllUserArticles, saveUserArticle } from '../libraryStorage';

describe('BUILTIN_ARTICLES & styleDistiller', () => {
  it('contains 335 curated pure-text ECNU Faculty of Education articles without HTML tags, markdown images, or raw figure captions', () => {
    expect(BUILTIN_ARTICLES.length).toBeGreaterThan(300);
    expect(BUILTIN_ARTICLES).toHaveLength(335);
    for (const article of BUILTIN_ARTICLES) {
      expect(article.id).toMatch(/^ecnu-(?:foeflow|wx)-\d{3}$/);
      expect(article.title.length).toBeGreaterThan(4);
      expect(article.sourceUrl).toMatch(/ed\.ecnu\.edu\.cn|mp\.weixin\.qq\.com/);
      expect(article.content.replace(/\s+/g, '').length).toBeGreaterThanOrEqual(50);
      expect(article.content).not.toMatch(/<[a-zA-Z][^>]*>/);
      expect(article.content).not.toMatch(/!\[[^\]]*\]\([^)]*\)/);
      expect(article.content).not.toMatch(/^(?:##\s*)?图\s*\d+/m);
    }
  });

  it('extracts all 6 dimensions and prioritizes topic-matched articles', () => {
    const shadowProfile = distillStyleFromArticles(BUILTIN_ARTICLES, '影子校长结项答辩会');
    expect(shadowProfile.matchedTitles.length).toBeGreaterThanOrEqual(3);
    expect(shadowProfile.matchedTitles[0]).toContain('影子校长');
    expect(shadowProfile.openerSlices.length).toBeGreaterThanOrEqual(2);
    expect(shadowProfile.subheadingSlices.length).toBeGreaterThanOrEqual(4);
    expect(shadowProfile.narrativeAndQuoteSlices.length).toBeGreaterThanOrEqual(2);
    expect(shadowProfile.closerAndSignoffSlices.length).toBeGreaterThanOrEqual(2);
    expect(shadowProfile.domainLexicon).toContain('影子校长');

    const prompt = formatDistilledStylePrompt(shadowProfile);
    expect(prompt).toContain('工作台范文库动态文风与表达范式');
    expect(prompt).toContain('影子校长');
    expect(prompt).not.toContain('Style DNA vs. Episodic Fact Separation');
    expect(prompt).not.toContain('Episodic Facts');
    expect(prompt.length).toBeLessThanOrEqual(520);
  });

  it('dynamically incorporates newly added custom user articles into the distilled style profile', () => {
    const customArticle = {
      title: '佛年讲坛 | 人工智能时代的未来教师素养专场学术沙龙顺利举行',
      content: [
        '为探索数智时代教师教育创新路径，涵养教育学子“追求卓越，引领未来”的学术志趣，11月18日下午，佛年教育学讲坛特邀专场在普陀校区文科大楼401室顺利举行。',
        '## 智启教育新视野',
        '主讲嘉宾围绕生成式人工智能与课堂教学变革展开深入分享，指出未来教育引领者应当兼具人文温度与数智素养，鼓励同学们在学思践悟中锤炼教学基本功。',
        '本次讲坛在热烈的掌声中圆满落幕，教育学部学子将继续秉持知行合一精神，书写新时代教育华章。',
        '图｜张晓华  文｜李明月  编辑｜王心怡  审核｜陈老师',
      ].join('\n\n'),
      tags: ['佛年讲坛', '学术沙龙'],
    };

    const profile = distillStyleFromArticles([customArticle, ...BUILTIN_ARTICLES], '佛年讲坛 人工智能 教师素养');
    expect(profile.matchedTitles[0]).toBe(customArticle.title);
    expect(profile.openerSlices[0]).toContain('为探索数智时代教师教育创新路径');
    expect(profile.subheadingSlices).toContain('智启教育新视野');
    expect(profile.narrativeAndQuoteSlices[0]).toContain('主讲嘉宾围绕生成式人工智能');
  });
});

describe('seedBuiltinArticles', () => {
  beforeEach(async () => {
    await initDb();
  });

  it('removes legacy public-demo-001, seeds all built-in articles, and respects user deletion after initial seed', async () => {
    await saveUserArticle({
      id: 'public-demo-001',
      title: '旧示例推文',
      sourceUrl: '',
      content: '旧内容',
      templateId: null,
      tags: [],
      createdAt: 1000,
    });

    await seedBuiltinArticles();
    const afterFirstSeed = await getAllUserArticles();
    expect(afterFirstSeed.some((a) => a.id === 'public-demo-001')).toBe(false);
    expect(afterFirstSeed).toHaveLength(BUILTIN_ARTICLES.length);

    // Simulate user deleting one built-in article; re-running seedBuiltinArticles must not resurrect it
    await deleteUserArticle('ecnu-foeflow-001');
    await seedBuiltinArticles();
    const afterSecondSeed = await getAllUserArticles();
    expect(afterSecondSeed).toHaveLength(BUILTIN_ARTICLES.length - 1);
    expect(afterSecondSeed.some((a) => a.id === 'ecnu-foeflow-001')).toBe(false);
  });
});
