// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import MathMarkdown from '../MathMarkdown';
import AITutorPanel from '../AITutorPanel';
import { normalizeMathMarkdown } from '../../../lib/mathMarkdown';
import { useChatStore } from '../../../lib/chatStore';

vi.mock('../../../lib/api', () => ({
  getApiBaseUrl: () => 'http://localhost:8000',
  getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }),
}));

vi.mock('../../../lib/annaAgentService', () => ({
  isAnnaAgentAvailable: () => false,
  getOrCreateAnnaSession: vi.fn(),
  runAnnaTurn: vi.fn(),
}));

describe('AI Tutor LaTeX Normalization & KaTeX Rendering', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  describe('normalizeMathMarkdown unit behavior', () => {
    it('converts display \\[...\\] and inline \\(...\\) to remark-math delimiters', () => {
      const input =
        'By definition, \\(T = 2\\pi\\sqrt{L/g}\\).\n\\[ t = \\sqrt{\\frac{2h}{g}} \\]';
      const normalized = normalizeMathMarkdown(input);
      expect(normalized).toContain('$T = 2\\pi\\sqrt{L/g}$');
      expect(normalized).toContain('$$\nt = \\sqrt{\\frac{2h}{g}}\n$$');
    });

    it('preserves fenced code blocks and inline code spans literally', () => {
      const input = [
        'Use inline code `$not_math$` or `\\(x^2\\)`.',
        '```python',
        'price = "$50"',
        'latex = "$$T = 2\\\\pi\\\\sqrt{L/g}$$"',
        '```',
        'And render $KE = \\frac{1}{2}mv^2$.',
      ].join('\n');

      const normalized = normalizeMathMarkdown(input);
      expect(normalized).toContain('`$not_math$`');
      expect(normalized).toContain('`\\(x^2\\)`');
      expect(normalized).toContain('latex = "$$T = 2\\\\pi\\\\sqrt{L/g}$$"');
      expect(normalized).toContain('And render $KE = \\frac{1}{2}mv^2$.');
    });

    it('keeps ordinary currency expressions intact as literal dollar text', () => {
      const single = normalizeMathMarkdown('This lab kit costs $50 total.');
      expect(single).toBe('This lab kit costs $50 total.');

      const currencyText = 'Budget between $10 and $25 for parts, or $5.00 to $12.50.';
      const range = normalizeMathMarkdown(currencyText);
      expect(range).toContain('\\$10');
      expect(range).toContain('\\$5.00');

      const { container } = render(<MathMarkdown content={currencyText} />);
      expect(container.querySelectorAll('.katex').length).toBe(0);
      expect(container.textContent).toContain(currencyText);
    });

    it('neutralizes incomplete trailing math delimiters during streaming without corrupting completed ones', () => {
      const partial = 'Period: $T = 2\\pi\\sqrt{L/g}$. Next derivation: $$SE = \\frac{s}{\\sqrt{';
      const normalized = normalizeMathMarkdown(partial, { isStreaming: true });
      expect(normalized).toContain('$T = 2\\pi\\sqrt{L/g}$');
      expect(normalized).toContain('\\$\\$SE = \\frac{s}{\\sqrt{');

      const partialBracket = 'First $x = 1$. Next: \\[y = ';
      const normBracket = normalizeMathMarkdown(partialBracket, { isStreaming: true });
      expect(normBracket).toContain('$x = 1$');
      expect(normBracket).toContain('\\[y = ');
    });
  });

  describe('KaTeX DOM rendering for physics equations & security', () => {
    it('renders all core physics and statistics equations visually without raw LaTeX delimiters', () => {
      const physicsPrompt = [
        '### Physics & Error Analysis Formulas',
        '',
        'Inline pendulum: \\(T = 2\\pi\\sqrt{L/g}\\).',
        '',
        '$$T = 2\\pi\\sqrt{\\frac{L}{g}}$$',
        '',
        '\\[t = \\sqrt{\\frac{2h}{g}}\\]',
        '',
        'Inline kinetic energy: $KE = \\frac{1}{2}mv^2$.',
        '',
        '$$s = \\sqrt{\\frac{1}{n-1}\\sum_{i=1}^{n}(x_i - \\bar{x})^2}$$',
        '',
        '\\[SE = \\frac{s}{\\sqrt{n}}\\]',
        '',
        '$$\\text{Percentage Error} = \\frac{|E - T|}{|T|} \\times 100\\%$$',
      ].join('\n');

      const { container } = render(<MathMarkdown content={physicsPrompt} />);

      const katexElements = container.querySelectorAll('.katex');
      expect(katexElements.length).toBeGreaterThanOrEqual(7);

      const displayElements = container.querySelectorAll('.katex-display');
      expect(displayElements.length).toBeGreaterThanOrEqual(5);

      // Fractions and roots produced by KaTeX HTML structure
      expect(container.querySelectorAll('.mfrac').length).toBeGreaterThanOrEqual(4);
      expect(container.querySelectorAll('.sqrt').length).toBeGreaterThanOrEqual(4);

      // Ensure raw delimiters are not leaked into rendered output
      expect(container.textContent).not.toContain('\\[');
      expect(container.textContent).not.toContain('\\]');
      expect(container.textContent).not.toContain('\\(');
      expect(container.textContent).not.toContain('\\)');
      expect(container.textContent).not.toContain('$$');
    });

    it('renders multi-line derivations using aligned environments cleanly', () => {
      const multiLine = [
        '$$',
        '\\begin{aligned}',
        'v^2 &= 2gh \\\\',
        't &= \\sqrt{\\frac{2h}{g}}',
        '\\end{aligned}',
        '$$',
      ].join('\n');

      const { container } = render(<MathMarkdown content={multiLine} />);
      expect(container.querySelector('.katex-display')).toBeTruthy();
      expect(container.querySelector('.katex-error')).toBeNull();
    });

    it('renders Markdown GFM tables alongside inline math and preserves code & currency', () => {
      const mixed = [
        '| Variable | Formula | Unit Cost |',
        '| --- | --- | --- |',
        '| Period | $T = 2\\pi\\sqrt{L/g}$ | $10 to $25 |',
        '| Percentage Error | $\\frac{\\|x\\| + |E - T|}{|T|} \\times 100\\%$ | N/A |',
        '',
        'Code check: `$T = raw$` and:',
        '',
        '```ts',
        'const price = "$50";',
        'const formula = "\\\\[E = mc^2\\\\]";',
        '```',
      ].join('\n');

      const { container } = render(<MathMarkdown content={mixed} />);
      expect(container.querySelector('table')).toBeTruthy();
      expect(container.querySelectorAll('tbody tr').length).toBe(2);
      expect(container.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(2);
      expect(container.querySelector('.katex-error')).toBeNull();
      expect(container.textContent).not.toContain('$\\frac');

      // Code spans and fenced block remain literal code without .katex conversion inside <pre>
      const pre = container.querySelector('pre');
      expect(pre).toBeTruthy();
      expect(pre?.querySelector('.katex')).toBeNull();
      expect(pre?.textContent).toContain('$50');

      const inlineCodes = container.querySelectorAll('code');
      expect(Array.from(inlineCodes).some((el) => el.textContent === '$T = raw$')).toBe(true);

      // Currency cell stays readable text
      expect(container.textContent).toContain('10 to $25');
    });

    it('handles malformed LaTeX safely without crashing or hiding surrounding text', () => {
      const malformed =
        'Before equation: $$\\frac{1}{$$ After equation: still visible and $KE = \\frac{1}{2}mv^2$.';
      const { container } = render(<MathMarkdown content={malformed} />);

      expect(container.textContent).toContain('Before equation:');
      expect(container.textContent).toContain('After equation: still visible');
      expect(container.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(1);
    });

    it('blocks raw HTML / script execution while rendering math', () => {
      const malicious =
        'Safe text $E = mc^2$ <script>window.__xss = true;</script> <img src="x" onerror="window.__xssImg=true" />';
      const { container } = render(<MathMarkdown content={malicious} />);

      expect(container.querySelector('script')).toBeNull();
      expect(container.querySelector('img')).toBeNull();
      expect((window as unknown as Record<string, unknown>).__xss).toBeUndefined();
      expect((window as unknown as Record<string, unknown>).__xssImg).toBeUndefined();
      expect(container.querySelector('.katex')).toBeTruthy();
    });

    it('safely streams partial expressions then finalizes to full KaTeX without corruption', () => {
      const partial1 = 'Calculating period: \\[T = 2\\pi\\sqrt{\\frac{L}{';
      const { container, rerender } = render(
        <MathMarkdown content={partial1} isStreaming={true} />
      );

      expect(container.textContent).toContain('Calculating period:');
      expect(container.querySelector('.katex-error')).toBeNull();

      const completed = 'Calculating period: \\[T = 2\\pi\\sqrt{\\frac{L}{g}}\\] Done!';
      rerender(<MathMarkdown content={completed} isStreaming={false} />);

      expect(container.querySelector('.katex-display')).toBeTruthy();
      expect(container.querySelector('.mfrac')).toBeTruthy();
      expect(container.textContent).toContain('Done!');
      expect(container.textContent).not.toContain('\\[');
    });
  });

  describe('AITutorPanel end-to-end SSE streaming & persistence', () => {
    beforeEach(() => {
      useChatStore.setState({
        chats: [
          {
            id: 'test-chat-1',
            title: 'Physics Derivation Test',
            updatedAt: new Date().toISOString(),
            messages: [
              {
                id: 1,
                text: 'Welcome to NeuroLab AI Tutor.',
                sender: 'ai',
                timestamp: new Date().toISOString(),
              },
            ],
          },
        ],
        activeChatId: 'test-chat-1',
      });
      Element.prototype.scrollIntoView = vi.fn();
    });

    it('streams SSE math chunks cleanly into KaTeX output and resets streaming state on completion', async () => {
      const encoder = new TextEncoder();
      const chunks = [
        'data: {"text": "For a pendulum: $$T = 2\\\\pi\\\\sqrt{\\\\frac{L}{"}\n\n',
        'data: {"text": "g}}$$ and kinetic energy $KE = \\\\frac{1}{2}mv^2$."}\n\n',
        'data: {"done": true}\n\n',
      ];

      let chunkIndex = 0;
      const mockStream = new ReadableStream({
        pull(controller) {
          if (chunkIndex < chunks.length) {
            controller.enqueue(encoder.encode(chunks[chunkIndex]));
            chunkIndex++;
          } else {
            controller.close();
          }
        },
      });

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(mockStream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        })
      );

      const { container } = render(
        <MemoryRouter>
          <AITutorPanel />
        </MemoryRouter>
      );

      const input = screen.getByPlaceholderText(/Ask me anything/i);
      fireEvent.change(input, { target: { value: 'Derive pendulum period and KE' } });
      fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });

      await waitFor(() => {
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        expect(container.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(2);
      });

      expect(container.querySelector('.katex-display')).toBeTruthy();
      expect(container.querySelector('.mfrac')).toBeTruthy();
      expect(container.textContent).toContain('and kinetic energy');
      expect(container.textContent).not.toContain('$$');

      // Persisted store holds full clean text
      const activeChat = useChatStore.getState().chats.find((c) => c.id === 'test-chat-1');
      const lastMsg = activeChat?.messages[activeChat.messages.length - 1];
      expect(lastMsg?.sender).toBe('ai');
      expect(lastMsg?.text).toContain('$$T = 2\\pi\\sqrt{\\frac{L}{g}}$$');
    });
  });
});
