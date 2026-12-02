/**
 * Safe LaTeX & Markdown Math Normalization Utility for NeuroLab AI Tutor.
 *
 * Supports:
 * - Inline math: $...$ and \(...\)
 * - Display math: $$...$$ and \[...\] (single-line and multi-line derivations)
 * - Code protection: preserves inline code `...` and fenced blocks ```...``` untouched
 * - Currency protection: preserves plain prices like "$50" or "$10 and $25"
 * - Streaming safety: prevents unclosed trailing delimiters from corrupting prior math
 *   or breaking layout during token-by-token SSE/agent streaming
 */

interface Segment {
  kind: 'code' | 'text';
  value: string;
}

/**
 * Splits markdown into literal code segments (fenced blocks and inline spans)
 * and normal prose/math text segments without losing partial/unclosed code fences.
 */
function splitByCodeSegments(input: string): Segment[] {
  const segments: Segment[] = [];
  let textBuf = '';
  let i = 0;
  const n = input.length;

  const flushText = () => {
    if (textBuf.length > 0) {
      segments.push({ kind: 'text', value: textBuf });
      textBuf = '';
    }
  };

  while (i < n) {
    // 1. Check fenced code block at line start: ``` or ~~~
    const atLineStart = i === 0 || input[i - 1] === '\n';
    if (atLineStart) {
      const fenceMatch = input.slice(i).match(/^[ \t]{0,3}(`{3,}|~{3,})/);
      if (fenceMatch) {
        const fence = fenceMatch[1];
        const fenceChar = fence[0];
        const fenceLen = fence.length;
        const headerEnd = input.indexOf('\n', i);
        if (headerEnd === -1) {
          // Unclosed opening fence line while streaming -> treat rest as code
          flushText();
          segments.push({ kind: 'code', value: input.slice(i) });
          return segments;
        }
        const closeRe = new RegExp(
          `\\n[ \\t]{0,3}${fenceChar}{${fenceLen},}[ \\t]*(?=\\r?\\n|$)`
        );
        const restAfterHeader = input.slice(headerEnd);
        const closeMatch = restAfterHeader.match(closeRe);
        if (closeMatch && closeMatch.index !== undefined) {
          const endIdx = headerEnd + closeMatch.index + closeMatch[0].length;
          flushText();
          segments.push({ kind: 'code', value: input.slice(i, endIdx) });
          i = endIdx;
          continue;
        } else {
          // Unclosed multi-line code block (streaming) -> preserve verbatim
          flushText();
          segments.push({ kind: 'code', value: input.slice(i) });
          return segments;
        }
      }
    }

    // 2. Check inline code span (`...`)
    if (input[i] === '`' && (i === 0 || input[i - 1] !== '\\')) {
      let tickCount = 0;
      let j = i;
      while (j < n && input[j] === '`') {
        tickCount++;
        j++;
      }
      // Find matching closing backtick run of identical length within the same paragraph
      let searchIdx = j;
      let matchedEnd = -1;
      while (searchIdx < n) {
        if (input[searchIdx] === '\n' && input[searchIdx + 1] === '\n') {
          break; // Do not cross paragraph break for unclosed inline code
        }
        if (input[searchIdx] === '`') {
          let closeCount = 0;
          let k = searchIdx;
          while (k < n && input[k] === '`') {
            closeCount++;
            k++;
          }
          if (closeCount === tickCount) {
            matchedEnd = k;
            break;
          }
          searchIdx = k;
          continue;
        }
        searchIdx++;
      }
      if (matchedEnd !== -1) {
        flushText();
        segments.push({ kind: 'code', value: input.slice(i, matchedEnd) });
        i = matchedEnd;
        continue;
      }
    }

    textBuf += input[i];
    i++;
  }

  flushText();
  return segments;
}

function isEscapedAt(str: string, idx: number): boolean {
  let backslashes = 0;
  let k = idx - 1;
  while (k >= 0 && str[k] === '\\') {
    backslashes++;
    k--;
  }
  return backslashes % 2 === 1;
}

function isCurrencySpanBetweenDollars(between: string): boolean {
  // Empty or newline-spanning is not an inline currency pair
  if (!between || between.includes('\n\n')) return false;
  // Matches currency number at start followed by whitespace/prose rather than math symbols
  const startsWithPrice = /^\d[\d,]*(?:\.\d{1,2})?(?:\s+|$)/.test(between);
  if (!startsWithPrice) return false;
  // Presence of mathematical syntax means this is likely real math (e.g. $2 + 3 = 5$ or $0.5 \text{ m}$)
  const hasMathSyntax = /[\\{}^_=+*<>]/.test(between) || /\d\s*\/\s*\d/.test(between);
  if (hasMathSyntax) return false;
  // Prose words between two currency values (e.g. "$10 and $25", "$5 to $15")
  return /[a-zA-Z]{2,}/.test(between) || /\s[-–—]\s/.test(between);
}

/**
 * Normalizes block \[...\], inline \(...\), escapes currency pairs, and neutralizes
 * incomplete trailing math markers while streaming so partial tokens never break KaTeX or layout.
 */
function normalizeTextSegment(segment: string, isStreaming: boolean): string {
  // 1. Convert matched display math brackets \[ ... \] to normalized $$\n...\n$$ blocks
  let out = '';
  let i = 0;
  while (i < segment.length) {
    if (segment[i] === '\\' && segment[i + 1] === '[' && !isEscapedAt(segment, i)) {
      // Find matching unescaped \]
      let j = i + 2;
      let closeIdx = -1;
      while (j < segment.length - 1) {
        if (segment[j] === '\\' && segment[j + 1] === ']' && !isEscapedAt(segment, j)) {
          closeIdx = j;
          break;
        }
        j++;
      }
      if (closeIdx !== -1) {
        const inner = segment.slice(i + 2, closeIdx).trim();
        const needsLeadingNl = out.length > 0 && !out.endsWith('\n') ? '\n' : '';
        const nextChar = segment[closeIdx + 2];
        const needsTrailingNl = nextChar !== undefined && nextChar !== '\n' ? '\n' : '';
        out += `${needsLeadingNl}$$\n${inner}\n$$${needsTrailingNl}`;
        i = closeIdx + 2;
        continue;
      } else if (isStreaming) {
        // Leave incomplete trailing \[ ... untouched (render readable text safely)
        out += segment.slice(i);
        return out;
      }
    }

    // 2. Convert matched inline math brackets \( ... \) to $...$
    if (segment[i] === '\\' && segment[i + 1] === '(' && !isEscapedAt(segment, i)) {
      let j = i + 2;
      let closeIdx = -1;
      while (j < segment.length - 1) {
        if (segment[j] === '\n' && segment[j + 1] === '\n') {
          break; // Inline math shouldn't cross blank lines
        }
        if (segment[j] === '\\' && segment[j + 1] === ')' && !isEscapedAt(segment, j)) {
          closeIdx = j;
          break;
        }
        j++;
      }
      if (closeIdx !== -1) {
        const inner = segment.slice(i + 2, closeIdx).trim();
        if (inner.length > 0) {
          out += `$${inner}$`;
          i = closeIdx + 2;
          continue;
        }
      } else if (isStreaming) {
        out += segment.slice(i);
        return out;
      }
    }

    out += segment[i];
    i++;
  }

  // 3. Ensure multiline $$ ... $$ blocks sit cleanly on separate lines and protect currency pairs
  let finalOut = '';
  let k = 0;
  while (k < out.length) {
    if (out[k] === '$' && !isEscapedAt(out, k)) {
      // Display $$ ... $$
      if (out[k + 1] === '$') {
        let closeIdx = -1;
        let search = k + 2;
        while (search < out.length - 1) {
          if (out[search] === '$' && out[search + 1] === '$' && !isEscapedAt(out, search)) {
            closeIdx = search;
            break;
          }
          search++;
        }
        if (closeIdx !== -1) {
          const inner = out.slice(k + 2, closeIdx).trim();
          if (inner.length > 0) {
            const lead = finalOut.length > 0 && !finalOut.endsWith('\n') ? '\n' : '';
            const after = out[closeIdx + 2];
            const trail = after !== undefined && after !== '\n' ? '\n' : '';
            finalOut += `${lead}$$\n${inner}\n$$${trail}`;
          } else {
            finalOut += '$$$$';
          }
          k = closeIdx + 2;
          continue;
        } else {
          // Unclosed $$ (incomplete streaming block) -> escape so it renders visibly without eating text
          finalOut += isStreaming ? `\\$\\$${out.slice(k + 2)}` : out.slice(k);
          return finalOut;
        }
      }

      // Inline $ ... $ candidate
      let closeSingle = -1;
      let search = k + 1;
      while (search < out.length) {
        if (out[search] === '\n' && out[search + 1] === '\n') {
          break; // Stop at paragraph break
        }
        if (out[search] === '$' && out[search + 1] !== '$' && !isEscapedAt(out, search)) {
          closeSingle = search;
          break;
        }
        search++;
      }

      if (closeSingle !== -1) {
        const between = out.slice(k + 1, closeSingle);
        if (isCurrencySpanBetweenDollars(between)) {
          // Escape opening currency sign so both prices stay literal text
          finalOut += `\\$`;
          k += 1;
          continue;
        }
        // Inside Markdown GFM table rows, bare `|` in inline math splits table columns before KaTeX runs.
        // Convert single unescaped `|` (preserving `\|` norms) inside single-line `$ ... $` on table rows to `\vert `.
        let safeBetween = between;
        if (!between.includes('\n') && between.includes('|')) {
          const lineStart = out.lastIndexOf('\n', k) + 1;
          const lineEndRaw = out.indexOf('\n', closeSingle);
          const fullLine = out.slice(lineStart, lineEndRaw === -1 ? out.length : lineEndRaw);
          if (/^\s*\|/.test(fullLine)) {
            safeBetween = between.replace(/(^|[^\\])\|/g, '$1\\vert ');
          }
        }
        finalOut += `$${safeBetween}$`;
        k = closeSingle + 1;
        continue;
      }

      // Unclosed single $: if it starts a currency number or is streaming, escape or keep literal
      finalOut += isStreaming ? '\\$' : '$';
      k += 1;
      continue;
    }

    finalOut += out[k];
    k++;
  }

  return finalOut;
}

export function normalizeMathMarkdown(
  raw: string,
  options: { isStreaming?: boolean } = {}
): string {
  if (!raw) return '';
  const { isStreaming = false } = options;
  const segments = splitByCodeSegments(raw);
  return segments
    .map((seg) => (seg.kind === 'code' ? seg.value : normalizeTextSegment(seg.value, isStreaming)))
    .join('');
}
