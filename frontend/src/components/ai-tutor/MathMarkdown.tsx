import React, { useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import remarkGfm from 'remark-gfm';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { ErrorBoundary } from 'react-error-boundary';
import { normalizeMathMarkdown } from '../../lib/mathMarkdown';

interface MathMarkdownProps {
  content: string;
  isStreaming?: boolean;
  className?: string;
}

const KATEX_OPTIONS = {
  throwOnError: false,
  strict: 'ignore' as const,
  trust: false,
  errorColor: '#fca5a5',
};

const MARKDOWN_COMPONENTS = {
  table: ({ children, ...props }: React.HTMLAttributes<HTMLTableElement>) => (
    <div className="my-3 w-full overflow-x-auto rounded-xl border border-white/10 bg-black/30">
      <table className="w-full border-collapse text-left text-xs sm:text-sm" {...props}>
        {children}
      </table>
    </div>
  ),
  thead: ({ children, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) => (
    <thead className="bg-cyan-500/15 text-cyan-200 border-b border-white/10" {...props}>
      {children}
    </thead>
  ),
  th: ({ children, ...props }: React.ThHTMLAttributes<HTMLTableCellElement>) => (
    <th className="px-3 py-2 font-semibold whitespace-nowrap" {...props}>
      {children}
    </th>
  ),
  td: ({ children, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) => (
    <td className="px-3 py-2 border-t border-white/5 text-gray-200" {...props}>
      {children}
    </td>
  ),
  a: ({ href, children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => {
    const safeHref =
      href && /^(https?:\/\/|mailto:|#)/i.test(href.trim()) ? href : undefined;
    if (!safeHref) {
      return <span className="text-cyan-300 underline">{children}</span>;
    }
    return (
      <a
        href={safeHref}
        target="_blank"
        rel="noopener noreferrer"
        className="text-cyan-400 hover:text-cyan-300 underline"
        {...props}
      >
        {children}
      </a>
    );
  },
};

export default function MathMarkdown({
  content,
  isStreaming = false,
  className = '',
}: MathMarkdownProps) {
  const normalized = useMemo(
    () => normalizeMathMarkdown(content || '', { isStreaming }),
    [content, isStreaming]
  );

  return (
    <ErrorBoundary
      resetKeys={[content]}
      fallbackRender={() => (
        <p className="whitespace-pre-wrap text-gray-200">{content}</p>
      )}
    >
      <div
        className={`math-markdown prose prose-invert max-w-none text-gray-200 prose-p:leading-relaxed prose-pre:bg-black/50 prose-pre:border prose-pre:border-white/10 prose-strong:text-white prose-code:text-cyan-300 ${className}`}
      >
        <ReactMarkdown
          remarkPlugins={[remarkGfm, remarkMath]}
          rehypePlugins={[[rehypeKatex, KATEX_OPTIONS]]}
          disallowedElements={['script', 'iframe', 'object', 'embed', 'style']}
          components={MARKDOWN_COMPONENTS}
        >
          {normalized}
        </ReactMarkdown>
      </div>
    </ErrorBoundary>
  );
}
