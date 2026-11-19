import { describe, expect, it } from 'vitest';
import { compareLayoutReports, scoreLayoutRuns } from '../score';

describe('layout evaluation metrics', () => {
  it('compares free generation and template rendering on the same runs', () => {
    const free = scoreLayoutRuns([
      { articleId: 'a', mode: 'free', htmlValid: true, whitelistPassed: true, contentRetention: 1, rawHtmlValid: true, rawWhitelistPassed: false, rawContentRetention: 0.5, xssBlocked: 2, repairCount: 3, tokens: 100 },
      { articleId: 'b', mode: 'free', htmlValid: true, whitelistPassed: false, contentRetention: 0.5, rawHtmlValid: false, rawWhitelistPassed: false, rawContentRetention: 0.25, xssBlocked: 1, repairCount: 2, tokens: 200 },
    ]);
    const template = scoreLayoutRuns([{ articleId: 'a', mode: 'template', htmlValid: true, whitelistPassed: true, contentRetention: 1, rawHtmlValid: true, rawWhitelistPassed: true, rawContentRetention: 1, xssBlocked: 0, repairCount: 0, tokens: 0 }]);
    expect(free).toMatchObject({ articles: 2, rawHtmlValidRate: 0.5, rawWhitelistRate: 0, rawContentRetention: 0.375, htmlValidRate: 1, whitelistRate: 0.5, contentRetention: 0.75, xssBlocked: 3, repairCount: 5, averageTokens: 150 });
    expect(compareLayoutReports(free, template).delta.averageTokens).toBe(150);
  });
});
