import { render, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { MarkdownContent, normalizeStreamingMarkdown } from '../markdown-content';

afterEach(cleanup);

describe('MarkdownContent & normalizeStreamingMarkdown', () => {
  it('renders CJK bold with adjacent Chinese punctuation without exposing raw asterisks', () => {
    const md = [
      '## 一、今日小雪：雪未盛，寒已至',
      '',
      '- **标题**: 校园小雪节气指南',
      '- **一、今日小雪：雪未盛，寒已至**——节气时间与校园提醒',
      '- 请说「**别问了直接写**」或中文**「加粗」**中文与**标题：**——说明',
    ].join('\n');

    const { container } = render(<MarkdownContent content={md} />);
    expect(container.textContent).not.toContain('**');
    expect(container.textContent).not.toContain('##');
    const h2 = container.querySelector('h2');
    expect(h2).not.toBeNull();
    expect(h2?.textContent).toBe('一、今日小雪：雪未盛，寒已至');
    const strongs = Array.from(container.querySelectorAll('strong')).map(el => el.textContent?.replace(/\u200B/g, ''));
    expect(strongs).toContain('标题');
    expect(strongs).toContain('一、今日小雪：雪未盛，寒已至');
    expect(strongs).toContain('别问了直接写');
    expect(strongs).toContain('「加粗」');
    expect(strongs).toContain('标题：');
  });

  it('strips trailing dangling asterisks/hashes and auto-closes unclosed bold while streaming', () => {
    expect(normalizeStreamingMarkdown('你好 **')).toBe('你好 ');
    expect(normalizeStreamingMarkdown('「**')).toBe('「');
    expect(normalizeStreamingMarkdown('## ')).toBe('');
    expect(normalizeStreamingMarkdown('- **标题')).toBe('- **标题**');

    const { container } = render(<MarkdownContent content={'- **正在输入中的加粗\n\n## '} isAnimating />);
    expect(container.textContent).not.toContain('**');
    expect(container.textContent).not.toContain('##');
    expect(container.querySelector('strong')?.textContent).toBe('正在输入中的加粗');
  });
});
