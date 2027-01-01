/**
 * Unit tests for `scripts/htmlTokens.ts` verifying raw-text boundaries,
 * `<noscript>` scripting vs no-script modes, attribute parsing, single-pass
 * entity decoding, and shared stylesheet `<link>` predicates.
 */
import { describe, expect, it } from 'bun:test';

import {
  isPreloadStyleLink,
  isStylesheetLink,
  parseRelTokens,
  parseTagAttributes,
  tokenizeHtml,
} from './htmlTokens';

describe('htmlTokens', () => {
  it('ignores tag-shaped text inside style, script, title, and comment blocks', () => {
    const html = [
      '<!doctype html>',
      '<head>',
      '<title><link rel="stylesheet" href="title.css"></title>',
      '<!-- <link rel="stylesheet" href="comment.css" /> -->',
      '<style>.x::after{content:"</head><link rel=\\"stylesheet\\" href=\\"css.css\\">"}</style>',
      '<script>const s = "</head><link rel=\\"stylesheet\\" href=\\"js.css\\">";</script>',
      '<link rel="stylesheet" href="./assets/real.css" />',
      '</head>',
    ].join('');

    const tokens = tokenizeHtml(html);
    const startTags = tokens.filter((token) => token.kind === 'startTag');
    expect(startTags.map((token) => token.tagName)).toEqual(['head', 'link']);
    const endTags = tokens.filter((token) => token.kind === 'endTag');
    expect(endTags.map((token) => token.tagName)).toEqual(['head']);
    const rawTags = tokens.filter((token) => token.kind === 'rawElement');
    expect(rawTags.map((token) => token.tagName)).toEqual([
      'title',
      'style',
      'script',
    ]);
  });

  it('treats <noscript> as raw text by default and parses its children in no-script mode', () => {
    const html =
      '<head><noscript><style>.app-loader{display:none}</style></noscript></head>';

    const scripted = tokenizeHtml(html);
    const noscript = scripted.find(
      (token) => token.kind === 'rawElement' && token.tagName === 'noscript',
    );
    expect(noscript?.kind).toBe('rawElement');
    if (noscript?.kind !== 'rawElement') {
      throw new Error('Expected noscript rawElement token.');
    }

    const noScriptChildren = tokenizeHtml(noscript.innerHtml, {
      noscriptAsRawText: false,
    });
    expect(noScriptChildren).toEqual([
      expect.objectContaining({
        kind: 'rawElement',
        tagName: 'style',
        innerHtml: '.app-loader{display:none}',
      }),
    ]);
  });

  it('decodes single-pass entities by default, supports raw mode, and rejects duplicates', () => {
    const decodedAttrs = parseTagAttributes(
      ' crossorigin rel="stylesheet" content="Walls &amp; Tails &amp;quot;" href="./a&amp;b.css" disabled ',
    );
    expect(decodedAttrs.get('crossorigin')).toBe('');
    expect(decodedAttrs.get('disabled')).toBe('');
    expect(decodedAttrs.get('content')).toBe('Walls & Tails &quot;');
    expect(decodedAttrs.get('href')).toBe('./a&b.css');

    const rawAttrs = parseTagAttributes('href="./a&amp;b.css"', {
      decodeEntities: false,
    });
    expect(rawAttrs.get('href')).toBe('./a&amp;b.css');

    expect(() =>
      parseTagAttributes('rel="stylesheet" REL="icon"', {
        duplicateLabel: '<link>',
      }),
    ).toThrow(/Duplicate <link> attribute "rel"/);
  });

  it('classifies stylesheet and preload-as-style link relations accurately', () => {
    const sheet = parseTagAttributes('rel="stylesheet" href="./a.css"');
    expect(parseRelTokens(sheet)).toEqual(['stylesheet']);
    expect(isStylesheetLink(sheet)).toBe(true);
    expect(isPreloadStyleLink(sheet)).toBe(false);

    const preloadStyle = parseTagAttributes(
      'rel="preload" as="STYLE" href="./a.css"',
    );
    expect(isStylesheetLink(preloadStyle)).toBe(false);
    expect(isPreloadStyleLink(preloadStyle)).toBe(true);

    const preloadScript = parseTagAttributes(
      'rel="preload" as="script" href="./a.js"',
    );
    expect(isStylesheetLink(preloadScript)).toBe(false);
    expect(isPreloadStyleLink(preloadScript)).toBe(false);
  });
});
