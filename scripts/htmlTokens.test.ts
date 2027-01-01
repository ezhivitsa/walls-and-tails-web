/**
 * Unit tests for `scripts/htmlTokens.ts` verifying raw-text boundaries,
 * `<noscript>` scripting vs no-script modes, attribute parsing, entity
 * decoding, and shared stylesheet `<link>` predicates.
 */
import { describe, expect, it } from 'bun:test';

import {
  decodeHtmlEntities,
  isExternalStyleLink,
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
    expect(noScriptChildren).toHaveLength(1);
    expect(noScriptChildren[0]?.kind).toBe('rawElement');
    if (noScriptChildren[0]?.kind === 'rawElement') {
      expect(noScriptChildren[0].tagName).toBe('style');
      expect(noScriptChildren[0].innerHtml).toBe('.app-loader{display:none}');
    }
  });

  it('parses attributes order-independently, handles single-pass entities, and rejects duplicates', () => {
    expect(decodeHtmlEntities('Walls &amp; Tails &amp;quot;')).toBe(
      'Walls & Tails &quot;',
    );

    const rawAttrs = parseTagAttributes(
      ' crossorigin rel="stylesheet" href="./a&amp;b.css" disabled ',
    );
    expect(rawAttrs.get('crossorigin')).toBe('');
    expect(rawAttrs.get('disabled')).toBe('');
    expect(rawAttrs.get('href')).toBe('./a&amp;b.css');

    const decodedAttrs = parseTagAttributes('content="Walls &amp; Tails"', {
      decodeEntities: true,
    });
    expect(decodedAttrs.get('content')).toBe('Walls & Tails');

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
    expect(isExternalStyleLink(sheet)).toBe(true);

    const preloadStyle = parseTagAttributes(
      'rel="preload" as="STYLE" href="./a.css"',
    );
    expect(isStylesheetLink(preloadStyle)).toBe(false);
    expect(isPreloadStyleLink(preloadStyle)).toBe(true);
    expect(isExternalStyleLink(preloadStyle)).toBe(true);

    const preloadScript = parseTagAttributes(
      'rel="preload" as="script" href="./a.js"',
    );
    expect(isExternalStyleLink(preloadScript)).toBe(false);
  });
});
