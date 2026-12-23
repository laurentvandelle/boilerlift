// tidy() cleans up the source of a function for the jsCode of a Code node. It cuts the source into tokens, then applies
// the spacing rules to the gaps and the line breaks between them. Every other token is copied as it is.

type TokenKind = 'newline' | 'gap' | 'comment' | 'string' | 'template' | 'regex' | 'number' | 'word' | 'punctuation';
type Token = { kind: TokenKind; text: string };

// Each pattern reads one token from its start (sticky). A token that is never closed runs to the end of the source: it
// takes a wrong guess on a `/` to meet one (see startsRegex).
const REGEX = /\/(?:[^/\\[]|\\[^]|\[(?:[^\]\\]|\\[^])*(?:\]|$))*(?:\/|$)/y;
/** A piece of a template literal: from its opening backquote or the `}` of a `${}`, to the next `${` or its end. */
const TEMPLATE = /[`}](?:[^`\\$]|\\[^]|\$(?!\{))*(?:`|\$\{|$)/y;
const PATTERNS: readonly (readonly [TokenKind, RegExp])[] = [
  ['newline', /\n/y],
  ['gap', /[ \t]+/y],
  ['comment', /\/\/[^\n]*|\/\*[^]*?(?:\*\/|$)/y],
  ['string', /'(?:[^'\\]|\\[^])*(?:'|$)|"(?:[^"\\]|\\[^])*(?:"|$)/y],
  ['punctuation', /\.\.\./y],
  ['number', /0[xob]\w+|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:e[+-]?[\d_]+)?n?/iy],
  ['word', /#?[\p{ID_Continue}$\u200c\u200d]+/uy],
  ['punctuation', /\+\+|--|[^]/y],
];

/** The words an expression can follow, so a `/` after one starts a regular expression. */
const BEFORE_EXPRESSION = new Set([
  'return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'yield', 'await', 'instanceof', 'else', 'do',
  'break', 'continue',
]);
const BEFORE_HEADER = new Set(['if', 'while', 'for']);
/** The punctuation that ends a value, so a `/` after it divides. `)` depends on what its `(` opened. */
const ENDS_VALUE = new Set([']', '.', '++', '--']);

const DROP_BEFORE = new Set([')', ',', ';', ']', '(', '.']);
/** A whole number that would take a `.` written against it as its decimal point. */
const WHOLE_NUMBER = /^(?:0|[1-9][\d_]*)$/;

/**
 * The source of a function as Node gives it, made to read well in n8n. Node strips types by blanking them, which leaves
 * gaps of spaces: a gap before `)`, `,`, `;`, `]`, `(`, `.` or the end of a line goes, any other gap becomes one space.
 * Blank runs of lines become one blank line, and the body is dedented to the closing brace. Strings, template
 * literals, comments and regular expressions are kept as they are.
 */
export function tidy(source: string): string {
  const lastLine = source.slice(source.lastIndexOf('\n') + 1);
  const indent = lastLine.length - lastLine.trimStart().length;
  const dedent = new RegExp(`^ {0,${indent}}`);
  const tokens = scan(source);
  let out = '';
  for (const [index, token] of tokens.entries()) {
    const previous = tokens[index - 1];
    if (token.kind === 'newline') {
      out = out.replace(/[ \t]+$/, '');
      out += out.endsWith('\n\n') ? '' : '\n';
    } else if (token.kind === 'gap') {
      const text = previous?.kind === 'newline' ? token.text.replace(dedent, '') : token.text;
      const startsLine = out.slice(out.lastIndexOf('\n') + 1).trim() === '';
      out += startsLine ? text : tidyGap(text, previous, tokens[index + 1]);
    } else {
      out += token.text;
    }
  }
  return out;
}

/** What remains of a gap inside a line. */
function tidyGap(gap: string, previous: Token | undefined, next: Token | undefined): string {
  if (gap.length < 2) {
    return gap;
  }
  if (next === undefined || next.kind === 'newline') {
    return '';
  }
  const start = next.text.charAt(0);
  const needsSpace = next.text === '...' || (start === '.' && previous?.kind === 'number' && WHOLE_NUMBER.test(previous.text));
  return DROP_BEFORE.has(start) && !needsSpace ? '' : ' ';
}

/** The tokens of a source: their texts, joined, are the source. */
function scan(source: string): Token[] {
  const tokens: Token[] = [];
  /** The tokens that are neither space nor comment: what tells a regular expression from a division. */
  const code: Token[] = [];
  /** For each `(` still open, whether it opens the header of an `if`, a `while` or a `for`. */
  const headers: boolean[] = [];
  /** For each `{` or `${` still open, whether it is a `${`. */
  const templates: boolean[] = [];
  let closedHeader = false;

  for (let at = 0; at < source.length;) {
    const token = readToken(source, at, templates.at(-1) === true, startsRegex(code, closedHeader));
    at += token.text.length;
    tokens.push(token);
    if (token.kind === 'comment' || token.text.trim() === '') {
      continue;
    }
    if (token.text === '(') {
      headers.push(opensHeader(code));
    } else if (token.text === ')') {
      closedHeader = headers.pop() ?? false;
    } else if (token.text === '{') {
      templates.push(false);
    } else if (token.text === '}') {
      templates.pop();
    } else if (token.kind === 'template') {
      if (token.text.startsWith('}')) {
        templates.pop();
      }
      if (token.text.endsWith('${')) {
        templates.push(true);
      }
    }
    code.push(token);
  }
  return tokens;
}

/** The token that starts at `at`. A `}` or a `/` needs its context: what it closes, and what comes before it. */
function readToken(source: string, at: number, inTemplate: boolean, regexAllowed: boolean): Token {
  const char = source.charAt(at);
  if (char === '`' || (char === '}' && inTemplate)) {
    return { kind: 'template', text: match(TEMPLATE, source, at) };
  }
  for (const [kind, pattern] of PATTERNS) {
    const text = match(pattern, source, at);
    if (text === '/' && regexAllowed) {
      return { kind: 'regex', text: match(REGEX, source, at) };
    }
    if (text !== '') {
      return { kind, text };
    }
  }
  throw new Error(`No token at ${at}`);
}

function match(pattern: RegExp, source: string, at: number): string {
  pattern.lastIndex = at;
  return pattern.exec(source)?.[0] ?? '';
}

/**
 * Whether a `/` after this code starts a regular expression; otherwise it divides. Only a parser can always tell. Known
 * limits: after a `}` it is taken for a regular expression, even when the `}` ends an object (`{ a: 1 } / 2`), and so is
 * it after a variable named `of`; after a `++` or `--` it is taken for a division, even when they come before a value.
 */
function startsRegex(code: Token[], closedHeader: boolean): boolean {
  const last = code.at(-1);
  if (last === undefined) {
    return true;
  }
  if (last.kind === 'word') {
    return isKeyword(code, code.length - 1, BEFORE_EXPRESSION);
  }
  if (last.kind === 'template') {
    return last.text.endsWith('${');
  }
  if (last.text === ')') {
    return closedHeader;
  }
  return last.kind === 'punctuation' && !ENDS_VALUE.has(last.text);
}

/** Whether a `(` after this code opens the header of an `if`, a `while`, a `for` or a `for await`. */
function opensHeader(code: Token[]): boolean {
  const last = code.length - 1;
  const word = code[last]?.text === 'await' && code[last - 1]?.text === 'for' ? last - 1 : last;
  return isKeyword(code, word, BEFORE_HEADER);
}

/** Whether the token at `index` is one of these keywords, and not a property of the same name (`o.return`). */
function isKeyword(code: Token[], index: number, keywords: Set<string>): boolean {
  return keywords.has(code[index]?.text ?? '') && code[index - 1]?.text !== '.';
}
