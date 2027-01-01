/**
 * Zero-dependency HTML5 token scanner, tag-attribute parser, and stylesheet
 * `<link>` predicates shared by `scripts/inlineCssPlugin.ts` and
 * `scripts/verifyProdBundle.mjs`.
 *
 * Honors HTML comments and raw-text element boundaries (`<style>`, `<script>`,
 * `<title>`, `<textarea>`, and optionally `<noscript>`) so tag-like text inside
 * CSS strings or JavaScript literals is never misclassified as HTML markup.
 */

const DEFAULT_RAW_TEXT_TAGS: ReadonlySet<string> = new Set([
  'script',
  'style',
  'title',
  'textarea',
  'noscript',
]);
const NOSCRIPT_PARSED_RAW_TEXT_TAGS: ReadonlySet<string> = new Set([
  'script',
  'style',
  'title',
  'textarea',
]);
const ATTR_RE =
  /([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const HTML_ENTITY_RE = /&(?:quot|lt|gt|amp|#([0-9]+)|#x([0-9a-f]+));/gi;
const HTML_ENTITIES: Readonly<Record<string, string>> = {
  '&quot;': '"',
  '&lt;': '<',
  '&gt;': '>',
  '&amp;': '&',
};

/**
 * Options controlling `parseTagAttributes`: names are lowercased by default
 * (`lowercase: true`), HTML entities are decoded in a single pass by default
 * (`decodeEntities: true`), and `duplicateLabel` (when non-empty) formats the
 * thrown duplicate-attribute error as `Duplicate <label> attribute "<name>"`.
 */
export interface ParseTagAttributesOptions {
  readonly lowercase?: boolean;
  readonly decodeEntities?: boolean;
  readonly duplicateLabel?: string;
}

/** Options controlling HTML tokenization. */
export interface TokenizeHtmlOptions {
  /**
   * Treats `<noscript>` contents as raw text when `true` (default, matching
   * HTML5 scripting-enabled parsing) or tokenizes its children when `false`
   * (matching HTML5 scripting-disabled parsing).
   */
  readonly noscriptAsRawText?: boolean;
}

/** Source-anchored HTML token emitted by `tokenizeHtml`. */
export type HtmlToken =
  | {
      readonly kind: 'comment';
      readonly start: number;
      readonly end: number;
    }
  | {
      readonly kind: 'startTag';
      readonly tagName: string;
      readonly attrSource: string;
      readonly start: number;
      readonly end: number;
    }
  | {
      readonly kind: 'endTag';
      readonly tagName: string;
      readonly start: number;
      readonly end: number;
    }
  | {
      readonly kind: 'rawElement';
      readonly tagName: string;
      readonly attrSource: string;
      readonly innerHtml: string;
      readonly start: number;
      readonly end: number;
    };

interface TokenStep {
  readonly token: HtmlToken | null;
  readonly nextIndex: number;
}

/** Converts a parsed numeric HTML character reference to its character. */
function decodeNumericEntity(
  entity: string,
  digits: string,
  radix: number,
): string {
  const codePoint = Number.parseInt(digits, radix);
  if (
    !Number.isFinite(codePoint) ||
    codePoint <= 0 ||
    codePoint > 0x10ffff ||
    (codePoint >= 0xd800 && codePoint <= 0xdfff)
  ) {
    return entity;
  }
  return String.fromCodePoint(codePoint);
}

/** Decodes named and numeric HTML character references in a single pass. */
function decodeHtmlEntities(value: string): string {
  return value.replace(
    HTML_ENTITY_RE,
    (
      entity: string,
      decDigits: string | undefined,
      hexDigits: string | undefined,
    ): string => {
      if (decDigits !== undefined) {
        return decodeNumericEntity(entity, decDigits, 10);
      }
      if (hexDigits !== undefined) {
        return decodeNumericEntity(entity, hexDigits, 16);
      }
      return HTML_ENTITIES[entity.toLowerCase()] ?? entity;
    },
  );
}

/** Extracts the raw string value captured by `ATTR_RE`. */
function extractAttrValue(match: RegExpExecArray): string {
  if (match[2] !== undefined) {
    return match[2];
  }
  if (match[3] !== undefined) {
    return match[3];
  }
  return match[4] ?? '';
}

/** Builds the duplicate-attribute error message for `parseTagAttributes`. */
function formatDuplicateAttrError(
  name: string,
  duplicateLabel: string | undefined,
): string {
  return duplicateLabel
    ? `Duplicate ${duplicateLabel} attribute "${name}"`
    : `duplicate attribute "${name}"`;
}

/** Parses HTML/XML tag attributes order-independently, rejecting duplicates. */
export function parseTagAttributes(
  attrSource: string,
  options: ParseTagAttributesOptions = {},
): Map<string, string> {
  const lowercase = options.lowercase !== false;
  const decode = options.decodeEntities !== false;
  const attrs = new Map<string, string>();
  for (const match of attrSource.matchAll(ATTR_RE)) {
    const rawName = match[1];
    if (!rawName) {
      continue;
    }
    const name = lowercase ? rawName.toLowerCase() : rawName;
    if (attrs.has(name)) {
      throw new Error(formatDuplicateAttrError(name, options.duplicateLabel));
    }
    const rawValue = extractAttrValue(match);
    attrs.set(name, decode ? decodeHtmlEntities(rawValue) : rawValue);
  }
  return attrs;
}

/** Splits a `<link>` `rel` attribute into lowercase whitespace tokens. */
export function parseRelTokens(
  attrs: ReadonlyMap<string, string>,
): readonly string[] {
  const rel = attrs.get('rel') ?? '';
  return rel
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0);
}

/** Reports whether a `<link>` tag includes the `stylesheet` relation token. */
export function isStylesheetLink(attrs: ReadonlyMap<string, string>): boolean {
  return parseRelTokens(attrs).includes('stylesheet');
}

/** Reports whether a `<link>` tag preloads a stylesheet (`as="style"`). */
export function isPreloadStyleLink(
  attrs: ReadonlyMap<string, string>,
): boolean {
  const asAttr = (attrs.get('as') ?? '').trim().toLowerCase();
  return parseRelTokens(attrs).includes('preload') && asAttr === 'style';
}

/** Scans for the closing `>` of a start tag while respecting attribute quotes. */
function findTagEnd(html: string, from: number): number {
  let quote: string | null = null;
  for (let index = from; index < html.length; index += 1) {
    const ch = html[index];
    if (quote !== null) {
      if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return index;
    }
  }
  return -1;
}

/** Returns the exclusive end offset of an HTML comment starting at `start`. */
function readCommentEnd(html: string, start: number): number {
  if (html.startsWith('<!-->', start)) {
    return start + 5;
  }
  if (html.startsWith('<!--->', start)) {
    return start + 6;
  }
  const closeIndex = html.indexOf('-->', start + 4);
  return closeIndex === -1 ? html.length : closeIndex + 3;
}

/** Finds the matching end tag for a raw-text HTML element. */
function findRawTextClose(
  html: string,
  from: number,
  tagName: string,
): { readonly innerEnd: number; readonly end: number } {
  const closeRe = new RegExp(`</${tagName}(?=[\\t\\n\\f\\r />])[^>]*>`, 'gi');
  closeRe.lastIndex = from;
  const match = closeRe.exec(html);
  if (!match) {
    return { innerEnd: html.length, end: html.length };
  }
  return { innerEnd: match.index, end: match.index + match[0].length };
}

/** Reads an HTML end tag token (`</name>`) at `start`. */
function readEndTagToken(html: string, start: number): TokenStep {
  const endTagRe = /<\/([a-zA-Z][\w:-]*)[^>]*>/y;
  endTagRe.lastIndex = start;
  const match = endTagRe.exec(html);
  if (!match?.[1]) {
    return { token: null, nextIndex: start + 1 };
  }
  const end = start + match[0].length;
  return {
    token: { kind: 'endTag', tagName: match[1].toLowerCase(), start, end },
    nextIndex: end,
  };
}

/** Reads a start tag or raw-text element starting at `start`. */
function readStartOrRawToken(
  html: string,
  start: number,
  rawTextTags: ReadonlySet<string>,
): TokenStep {
  const openNameRe = /<([a-zA-Z][\w:-]*)(?=[\t\n\f\r />])/y;
  openNameRe.lastIndex = start;
  const nameMatch = openNameRe.exec(html);
  if (!nameMatch?.[1]) {
    return { token: null, nextIndex: start + 1 };
  }
  const tagName = nameMatch[1].toLowerCase();
  const nameEnd = start + nameMatch[0].length;
  const tagEnd = findTagEnd(html, nameEnd);
  if (tagEnd === -1) {
    return { token: null, nextIndex: html.length };
  }
  const rawAttrs = html.slice(nameEnd, tagEnd);
  const selfClosing = /\/\s*$/.test(rawAttrs);
  const attrSource = selfClosing ? rawAttrs.replace(/\/\s*$/, '') : rawAttrs;
  if (rawTextTags.has(tagName)) {
    const innerStart = tagEnd + 1;
    const { innerEnd, end } = findRawTextClose(html, innerStart, tagName);
    return {
      token: {
        kind: 'rawElement',
        tagName,
        attrSource,
        innerHtml: html.slice(innerStart, innerEnd),
        start,
        end,
      },
      nextIndex: end,
    };
  }
  const end = tagEnd + 1;
  return {
    token: { kind: 'startTag', tagName, attrSource, start, end },
    nextIndex: end,
  };
}

/** Reads the single HTML token beginning at `<` offset `start`. */
function readNextToken(
  html: string,
  start: number,
  rawTextTags: ReadonlySet<string>,
): TokenStep {
  if (html.startsWith('<!--', start)) {
    const end = readCommentEnd(html, start);
    return { token: { kind: 'comment', start, end }, nextIndex: end };
  }
  const nextChar = html[start + 1];
  if (nextChar === '!' || nextChar === '?') {
    const gt = html.indexOf('>', start + 2);
    return { token: null, nextIndex: gt === -1 ? html.length : gt + 1 };
  }
  if (nextChar === '/') {
    return readEndTagToken(html, start);
  }
  return readStartOrRawToken(html, start, rawTextTags);
}

/** Tokenizes HTML tags, comments, and raw-text elements with source offsets. */
export function tokenizeHtml(
  html: string,
  options: TokenizeHtmlOptions = {},
): readonly HtmlToken[] {
  const rawTextTags =
    options.noscriptAsRawText === false
      ? NOSCRIPT_PARSED_RAW_TEXT_TAGS
      : DEFAULT_RAW_TEXT_TAGS;
  const tokens: HtmlToken[] = [];
  let cursor = 0;
  while (cursor < html.length) {
    const lt = html.indexOf('<', cursor);
    if (lt === -1) {
      break;
    }
    const step = readNextToken(html, lt, rawTextTags);
    if (step.token !== null) {
      tokens.push(step.token);
    }
    cursor = step.nextIndex;
  }
  return tokens;
}
