/**
 * Programmatic WCAG 2.1 contrast assertions for global UI tokens in
 * `src/styles/main.css` and Canvas2D palette tokens in `src/renderer/theme.ts`.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'bun:test';

import { DEFAULT_INK_RECIPE } from './sketch/noise';
import { BOARD_THEME } from './theme';

const WCAG_AA_NORMAL_TEXT_RATIO = 4.5;
const WCAG_AA_NON_TEXT_RATIO = 3.0;
const HEX_COLOR_RE = /^#([0-9a-f]{6})$/i;
const RGB_SPACE_COLOR_RE =
  /^rgb\(\s*(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+(?:\.\d+)?)%)?\s*\)$/i;
const CSS_COMMENT_RE = /\/\*[\s\S]*?\*\//g;
const CSS_TOKEN_RE = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi;

const PRIMARY_UI_TEXT_TOKENS = [
  '--color-ink',
  '--color-ink-strong',
  '--color-ui-ink-deep',
  '--color-wall-ink',
] as const;

const INTERACTIVE_BOARD_INK_TOKENS = [
  ['wallInk', BOARD_THEME.wallInk],
  ['tailInk', BOARD_THEME.tailInk],
  ['headInk', BOARD_THEME.headInk],
  ['targetInk', BOARD_THEME.targetInk],
  ['overlayArrowInk', BOARD_THEME.overlayArrowInk],
  ['overlayWallAccentInk', BOARD_THEME.overlayWallAccentInk],
] as const;

interface RgbaColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

/** Parses a `#rrggbb` or CSS Color 4 `rgb(r g b / a%)` color string. */
function parseCssColor(raw: string): RgbaColor {
  const trimmed = raw.trim();
  const hexMatch = HEX_COLOR_RE.exec(trimmed);
  if (hexMatch?.[1] !== undefined) {
    const value = Number(`0x${hexMatch[1]}`);
    return {
      r: (value >> 16) & 0xff,
      g: (value >> 8) & 0xff,
      b: value & 0xff,
      a: 1,
    };
  }
  const rgbMatch = RGB_SPACE_COLOR_RE.exec(trimmed);
  if (
    rgbMatch?.[1] !== undefined &&
    rgbMatch[2] !== undefined &&
    rgbMatch[3] !== undefined
  ) {
    const alphaPct = rgbMatch[4] !== undefined ? Number(rgbMatch[4]) : 100;
    return {
      r: Number(rgbMatch[1]),
      g: Number(rgbMatch[2]),
      b: Number(rgbMatch[3]),
      a: alphaPct / 100,
    };
  }
  throw new Error(`Unsupported CSS color format: ${raw}`);
}

/** Composites a translucent foreground color over an opaque background color. */
function compositeOver(fg: RgbaColor, bg: RgbaColor): RgbaColor {
  const invAlpha = 1 - fg.a;
  return {
    r: fg.r * fg.a + bg.r * invAlpha,
    g: fg.g * fg.a + bg.g * invAlpha,
    b: fg.b * fg.a + bg.b * invAlpha,
    a: 1,
  };
}

/** Formats an opaque `RgbaColor` into CSS Color 4 `rgb(r g b)` syntax. */
function formatOpaqueRgb(color: RgbaColor): string {
  return `rgb(${color.r} ${color.g} ${color.b})`;
}

/** Converts one 8-bit sRGB channel into linearized WCAG luminance space. */
function linearizeChannel(channel: number): number {
  const srgb = channel / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
}

/** Computes WCAG 2.1 relative luminance for an opaque sRGB color. */
function relativeLuminance(color: RgbaColor): number {
  return (
    0.2126 * linearizeChannel(color.r) +
    0.7152 * linearizeChannel(color.g) +
    0.0722 * linearizeChannel(color.b)
  );
}

/**
 * Computes the WCAG 2.1 contrast ratio between `fg` (optionally multiplied by
 * an outer Canvas2D `globalAlpha`) and opaque `bg`.
 */
function contrastRatio(fgRaw: string, bgRaw: string, globalAlpha = 1): number {
  const bg = parseCssColor(bgRaw);
  const parsedFg = parseCssColor(fgRaw);
  const fg = compositeOver({ ...parsedFg, a: parsedFg.a * globalAlpha }, bg);
  const fgLum = relativeLuminance(fg);
  const bgLum = relativeLuminance(bg);
  const lighter = Math.max(fgLum, bgLum);
  const darker = Math.min(fgLum, bgLum);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Computes HSL saturation in `[0, 1]` for an opaque sRGB color. */
function hslSaturation(color: RgbaColor): number {
  const r = color.r / 255;
  const g = color.g / 255;
  const b = color.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === min) {
    return 0;
  }
  const lightness = (max + min) / 2;
  const delta = max - min;
  return lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
}

/** Reports whether a top-level selector span targets `:root`. */
function isTopLevelRoot(
  depth: number,
  css: string,
  start: number,
  end: number,
): boolean {
  return depth === 0 && css.slice(start, end).trim() === ':root';
}

/** Extracts top-level `:root { ... }` bodies, skipping comments and `@media`. */
function extractTopLevelRootBodies(cssText: string): readonly string[] {
  const stripped = cssText.replace(CSS_COMMENT_RE, '');
  const bodies: string[] = [];
  let depth = 0;
  let selectorStart = 0;
  let rootBodyStart = -1;

  for (let i = 0; i < stripped.length; i += 1) {
    const ch = stripped[i];
    if (ch !== '{' && ch !== '}') {
      continue;
    }
    if (ch === '{') {
      if (isTopLevelRoot(depth, stripped, selectorStart, i)) {
        rootBodyStart = i + 1;
      }
      depth += 1;
      continue;
    }
    depth -= 1;
    if (depth !== 0) {
      continue;
    }
    if (rootBodyStart >= 0) {
      bodies.push(stripped.slice(rootBodyStart, i));
      rootBodyStart = -1;
    }
    selectorStart = i + 1;
  }
  return bodies;
}

/** Reads default top-level `:root` custom properties in document order. */
function readDefaultRootTokens(): ReadonlyMap<string, string> {
  const cssPath = fileURLToPath(new URL('../styles/main.css', import.meta.url));
  const cssText = readFileSync(cssPath, 'utf8');
  const bodies = extractTopLevelRootBodies(cssText);
  if (bodies.length === 0) {
    throw new Error('Expected top-level :root block in src/styles/main.css');
  }
  const tokens = new Map<string, string>();
  for (const body of bodies) {
    for (const match of body.matchAll(CSS_TOKEN_RE)) {
      const name = match[1];
      const value = match[2];
      if (name !== undefined && value !== undefined) {
        tokens.set(name, value.trim());
      }
    }
  }
  return tokens;
}

/** Returns a required CSS custom property value from `tokens` or throws. */
function requireToken(
  tokens: ReadonlyMap<string, string>,
  name: string,
): string {
  const value = tokens.get(name);
  if (value === undefined) {
    throw new Error(`Expected CSS custom property ${name} in :root`);
  }
  return value;
}

describe('WCAG 2.1 contrast invariants', () => {
  const rootTokens = readDefaultRootTokens();
  const paperColor = requireToken(rootTokens, '--color-paper');
  const paperCardColor = requireToken(rootTokens, '--color-paper-card');
  const paperVeilColor = requireToken(rootTokens, '--color-paper-veil');
  const overlayEdgeColor = requireToken(rootTokens, '--color-overlay-edge');
  const edgeVignetteColor = requireToken(rootTokens, '--color-edge');
  const inkStrongColor = requireToken(rootTokens, '--color-ink-strong');
  const uiInkDeepColor = requireToken(rootTokens, '--color-ui-ink-deep');
  const paperRgba = parseCssColor(paperColor);
  const primaryAlpha = DEFAULT_INK_RECIPE.primaryAlpha;

  it('meets WCAG AA >= 4.5:1 for --color-ink-muted on paper and card surfaces while staying lighter than --color-ui-ink-deep', () => {
    expect(paperColor.toLowerCase()).toBe('#faf9f5');

    const mutedInk = requireToken(rootTokens, '--color-ink-muted');
    expect(contrastRatio(mutedInk, paperColor)).toBeGreaterThanOrEqual(
      WCAG_AA_NORMAL_TEXT_RATIO,
    );

    const compositedOverlayEdge = compositeOver(
      parseCssColor(overlayEdgeColor),
      paperRgba,
    );
    const cardOverOverlayEdge = compositeOver(
      parseCssColor(paperCardColor),
      compositedOverlayEdge,
    );
    expect(
      contrastRatio(mutedInk, formatOpaqueRgb(cardOverOverlayEdge)),
    ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_RATIO);

    const veilOverHead = compositeOver(
      parseCssColor(paperVeilColor),
      parseCssColor(inkStrongColor),
    );
    const cardOverVeilHead = compositeOver(
      parseCssColor(paperCardColor),
      veilOverHead,
    );
    expect(
      contrastRatio(mutedInk, formatOpaqueRgb(cardOverVeilHead)),
    ).toBeGreaterThanOrEqual(WCAG_AA_NORMAL_TEXT_RATIO);

    // Keep muted empty-row text visually subordinate to populated rank ink.
    expect(relativeLuminance(parseCssColor(mutedInk))).toBeGreaterThan(
      relativeLuminance(parseCssColor(uiInkDeepColor)),
    );
  });

  for (const tokenName of PRIMARY_UI_TEXT_TOKENS) {
    it(`meets WCAG AA >= 4.5:1 for ${tokenName} on paper`, () => {
      const value = requireToken(rootTokens, tokenName);
      expect(contrastRatio(value, paperColor)).toBeGreaterThanOrEqual(
        WCAG_AA_NORMAL_TEXT_RATIO,
      );
    });
  }

  it('meets WCAG 1.4.11 >= 3.0:1 for BOARD_THEME.targetPassiveInk at primaryAlpha over paper, vignette, and grain while staying less saturated than targetInk', () => {
    const passiveNominal = contrastRatio(
      BOARD_THEME.targetPassiveInk,
      paperColor,
    );
    const passivePainted = contrastRatio(
      BOARD_THEME.targetPassiveInk,
      paperColor,
      primaryAlpha,
    );

    expect(passiveNominal).toBeGreaterThanOrEqual(WCAG_AA_NON_TEXT_RATIO);
    expect(passivePainted).toBeGreaterThanOrEqual(WCAG_AA_NON_TEXT_RATIO);
    expect(BOARD_THEME.targetPassiveInk).not.toBe(BOARD_THEME.targetInk);
    expect(
      hslSaturation(parseCssColor(BOARD_THEME.targetPassiveInk)),
    ).toBeLessThan(hslSaturation(parseCssColor(BOARD_THEME.targetInk)));

    const grainOnPaper = compositeOver(
      parseCssColor(BOARD_THEME.paperGrain),
      paperRgba,
    );
    expect(
      contrastRatio(
        BOARD_THEME.targetPassiveInk,
        formatOpaqueRgb(grainOnPaper),
        primaryAlpha,
      ),
    ).toBeGreaterThanOrEqual(WCAG_AA_NON_TEXT_RATIO);

    // Conservative outer-vignette bound: full --color-edge plus paperGrain.
    const edgeOnPaper = compositeOver(
      parseCssColor(edgeVignetteColor),
      paperRgba,
    );
    const edgeAndGrain = compositeOver(
      parseCssColor(BOARD_THEME.paperGrain),
      edgeOnPaper,
    );
    expect(
      contrastRatio(
        BOARD_THEME.targetPassiveInk,
        formatOpaqueRgb(edgeAndGrain),
        primaryAlpha,
      ),
    ).toBeGreaterThanOrEqual(WCAG_AA_NON_TEXT_RATIO);
  });

  for (const [name, color] of INTERACTIVE_BOARD_INK_TOKENS) {
    it(`meets WCAG 1.4.11 >= 3.0:1 for BOARD_THEME.${name} painted at primaryAlpha on paper`, () => {
      expect(
        contrastRatio(color, paperColor, primaryAlpha),
      ).toBeGreaterThanOrEqual(WCAG_AA_NON_TEXT_RATIO);
    });
  }

  it('meets WCAG 1.4.11 >= 3.0:1 for BOARD_THEME.overlayWallAccentInk at primaryAlpha over overlayWallHalo', () => {
    const haloOnPaper = compositeOver(
      parseCssColor(BOARD_THEME.overlayWallHalo),
      paperRgba,
    );
    expect(
      contrastRatio(
        BOARD_THEME.overlayWallAccentInk,
        formatOpaqueRgb(haloOnPaper),
        primaryAlpha,
      ),
    ).toBeGreaterThanOrEqual(WCAG_AA_NON_TEXT_RATIO);
  });
});
