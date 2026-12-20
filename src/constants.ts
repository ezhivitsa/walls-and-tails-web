/**
 * Shared browser/canvas constants for responsive sizing, DOM mount points,
 * and custom E2E browser events.
 */

/** Upper bound on canvas backing-store pixel ratio to cap GPU/fill cost. */
export const MAX_DEVICE_PIXEL_RATIO = 3;
/** Maximum logical CSS pixel size of the square board on large screens. */
export const MAX_FIELD_SIZE_PX = 600;

/** DOM element IDs shared between index.html, src/main.ts, and E2E helpers. */
export const STAGE_ELEMENT_ID = 'stage';
export const GAME_CANVAS_ELEMENT_ID = 'game-canvas';

/** CustomEvent name on #game-canvas used to inject render states in E2E. */
export const BOARD_RENDER_EVENT = 'board:render';
