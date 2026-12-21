/**
 * Hand-drawn notebook-paper palette and disjoint PRNG seed namespaces.
 *
 * Keeping all seed bases in one table lets each entity renderer stay
 * self-contained while guaranteeing stroke seeds never collide across layers.
 */

/** Hand-drawn notebook-paper palette tokens used across the canvas board. */
export const BOARD_THEME = {
  paperGrain: 'rgba(130, 122, 106, 0.06)',
  gridInk: '#7d88be',
  gridInkDeep: '#6874ad',
  wallInk: '#c93b3b',
  tailInk: '#454b57',
  headInk: '#232730',
  headTint: 'rgba(47, 50, 59, 0.09)',
  targetInk: '#2d8a56',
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
} as const;
