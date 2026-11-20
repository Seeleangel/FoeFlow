import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AUDIT_RULE_IDS } from '@/types';
import type { GoldenArticle } from '../score';

describe('expanded audit golden set', () => {
  const articles = JSON.parse(readFileSync(resolve('scripts/audit-eval/golden/samples-expanded.json'), 'utf8')) as GoldenArticle[];
  it('has unique ids and verbatim unique excerpts for every legal rule', () => {
    expect(new Set(articles.map(article => article.id)).size).toBe(articles.length);
    for (const article of articles) {
      expect(article.text.length).toBeGreaterThan(80);
      const rules = new Set<string>();
      for (const issue of article.expectedIssues) {
        expect(AUDIT_RULE_IDS).toContain(issue.ruleId);
        expect(rules.has(issue.ruleId)).toBe(false);
        expect(issue.excerpt.length).toBeGreaterThan(0);
        expect(article.text.split(issue.excerpt)).toHaveLength(2);
        rules.add(issue.ruleId);
      }
    }
  });

  it('has five annotated examples per rule and retains clean or boundary articles', () => {
    for (const ruleId of AUDIT_RULE_IDS) {
      expect(articles.filter(article => article.expectedIssues.some(issue => issue.ruleId === ruleId))).toHaveLength(5);
    }
    const clean = articles.filter(article => article.expectedIssues.length === 0);
    expect(clean).toHaveLength(14);
    for (const article of clean) expect(article.expectedIssues).toEqual([]);
  });
});
