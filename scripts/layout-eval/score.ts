export interface LayoutGolden { id: string; title: string; text: string; mockHtml: string }
export interface LayoutRun {
  articleId: string;
  mode: 'free' | 'template';
  htmlValid: boolean;
  whitelistPassed: boolean;
  contentRetention: number;
  rawHtmlValid: boolean;
  rawWhitelistPassed: boolean;
  rawContentRetention: number;
  xssBlocked: number;
  repairCount: number;
  tokens: number;
  whitelistIssues?: string[];
}
export interface LayoutMetrics {
  articles: number;
  rawHtmlValidRate: number;
  rawWhitelistRate: number;
  rawContentRetention: number;
  htmlValidRate: number;
  whitelistRate: number;
  contentRetention: number;
  xssBlocked: number;
  repairCount: number;
  averageTokens: number;
}

export function scoreLayoutRuns(runs: LayoutRun[]): LayoutMetrics {
  const total = (select: (run: LayoutRun) => number) => runs.reduce((sum, run) => sum + select(run), 0);
  return {
    articles: runs.length,
    rawHtmlValidRate: runs.length ? runs.filter(run => run.rawHtmlValid).length / runs.length : 0,
    rawWhitelistRate: runs.length ? runs.filter(run => run.rawWhitelistPassed).length / runs.length : 0,
    rawContentRetention: runs.length ? total(run => run.rawContentRetention) / runs.length : 0,
    htmlValidRate: runs.length ? runs.filter(run => run.htmlValid).length / runs.length : 0,
    whitelistRate: runs.length ? runs.filter(run => run.whitelistPassed).length / runs.length : 0,
    contentRetention: runs.length ? total(run => run.contentRetention) / runs.length : 0,
    xssBlocked: total(run => run.xssBlocked),
    repairCount: total(run => run.repairCount),
    averageTokens: runs.length ? total(run => run.tokens) / runs.length : 0,
  };
}

export function compareLayoutReports(free: LayoutMetrics, template: LayoutMetrics) {
  return { free, template, delta: {
    rawHtmlValidRate: free.rawHtmlValidRate - template.rawHtmlValidRate,
    rawWhitelistRate: free.rawWhitelistRate - template.rawWhitelistRate,
    rawContentRetention: free.rawContentRetention - template.rawContentRetention,
    htmlValidRate: free.htmlValidRate - template.htmlValidRate,
    whitelistRate: free.whitelistRate - template.whitelistRate,
    contentRetention: free.contentRetention - template.contentRetention,
    averageTokens: free.averageTokens - template.averageTokens,
  } };
}
