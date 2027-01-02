/**
 * Hand-drawn notebook-paper palette and disjoint PRNG seed namespaces.
 *
 * Keeping all seed bases in one table lets each entity renderer stay
 * self-contained while guaranteeing stroke seeds never collide across layers.
 */

/** Hand-drawn notebook-paper palette tokens used across the canvas board. */
export const BOARD_THEME = {
  paperGrain: 'rgb(130 122 106 / 6%)',
  gridInk: '#7d88be',
  gridInkDeep: '#6874ad',
  wallInk: '#c93b3b',
  tailInk: '#454b57',
  headInk: '#232730',
  headTint: 'rgb(47 50 59 / 9%)',
  targetInk: '#2d8a56',
  /*
   * Desaturated sage green: 4.26:1 nominal and 3.22:1 at SketchPen
   * primaryAlpha (0.84) on #faf9f5 (WCAG 1.4.11 >= 3:1).
   */
  targetPassiveInk: '#558068',
  overlayArrowInk: '#a85506',
  overlayFocusInk: 'rgb(194 110 12 / 72%)',
  overlayWallAccentInk: '#c26e0c',
  overlayWallHalo: 'rgb(250 198 58 / 36%)',
  overlayCellTint: 'rgb(245 188 52 / 14%)',
  blockerHalo: 'rgb(250 220 130 / 62%)',
} as const;

/** Reserved base offsets preventing seed collisions between board layers. */
export const SEED_NAMESPACE = {
  paperGrain: 4207,
  gridOverhangs: 913,
  gridVerticalBase: 1000,
  gridHorizontalBase: 2000,
  wallBase: 10_000,
  tailBase: 20_000,
  targetBase: 30_000,
  glyphBase: 40_000,
  overlayWallBase: 50_000,
  overlayArrowBase: 60_000,
  overlayCellBase: 70_000,
} as const;
