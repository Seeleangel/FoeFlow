import { memo } from 'react';
import { Streamdown } from 'streamdown';
import { cn } from '@/lib/utils';

const PUNCT_START_RE = /^[\p{P}\p{S}]/u;
const PUNCT_END_RE = /[\p{P}\p{S}]$/u;

/**
 * Normalizes streaming or static markdown so partial tokens never flash raw `*` / `#`
 * and CJK punctuation adjacent to `**...**` always satisfies CommonMark flanking rules.
 */
export function normalizeStreamingMarkdown(input: string): string {
  if (!input) return '';
  let text = input.replace(/\r\n/g, '\n');

  // Strip trailing standalone asterisks or heading hashes with no following text
  text = text.replace(/(^|[\s「『（(【《“‘])\*{1,3}$/gm, '$1');
  text = text.replace(/(^|\n)#{1,6}[ \t]*$/g, '$1');

  // Auto-close an unclosed `**` on any line so streaming bold renders immediately
  text = text
    .split('\n')
    .map(line => {
      const stripped = line.replace(/\*\*\*/g, '');
      const matches = stripped.match(/\*\*/g);
      if (matches && matches.length % 2 === 1) {
        return line + '**';
      }
      return line;
    })
    .join('\n');

  // Fix CommonMark flanking when `**bold**` starts or ends with CJK/Unicode punctuation
  text = text.replace(/\*\*([^\n*]+?)\*\*/g, (_full, inner: string) => {
    const prefix = PUNCT_START_RE.test(inner) ? '\u200B' : '';
    const suffix = PUNCT_END_RE.test(inner) ? '\u200B' : '';
    return `**${prefix}${inner}${suffix}**`;
  });

  return text;
}

export interface MarkdownContentProps {
  content: string;
  className?: string;
  isAnimating?: boolean;
}

export const MarkdownContent = memo(
  function MarkdownContent({ content, className, isAnimating = false }: MarkdownContentProps) {
    const normalized = normalizeStreamingMarkdown(content);
    return (
      <div
        className={cn(
          'prose prose-stone max-w-none text-inherit',
          '[&_h1]:mt-4 [&_h1]:mb-2 [&_h1]:text-lg [&_h1]:font-semibold [&_h1]:text-stone-900',
          '[&_h2]:mt-3.5 [&_h2]:mb-1.5 [&_h2]:text-base [&_h2]:font-semibold [&_h2]:text-stone-900',
          '[&_h3]:mt-3 [&_h3]:mb-1 [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:text-stone-900',
          '[&_p]:my-1.5 [&_p]:leading-relaxed [&>*:first-child]:mt-0 [&>*:last-child]:mb-0',
          '[&_ul]:my-1.5 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-1.5 [&_ol]:list-decimal [&_ol]:pl-5',
          '[&_li]:my-0.5 [&_strong]:font-semibold [&_strong]:text-stone-900',
          '[&_blockquote]:my-2 [&_blockquote]:border-l-2 [&_blockquote]:border-stone-300 [&_blockquote]:pl-3 [&_blockquote]:text-stone-600',
          '[&_code]:rounded [&_code]:bg-stone-100 [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-[0.875em]',
          className
        )}
      >
        <Streamdown
          isAnimating={isAnimating}
          components={{
            strong: ({ children }) => <strong className="font-semibold text-stone-900">{children}</strong>,
          }}
        >
          {normalized}
        </Streamdown>
      </div>
    );
  },
  (prev, next) =>
    prev.content === next.content &&
    prev.className === next.className &&
    prev.isAnimating === next.isAnimating
);
