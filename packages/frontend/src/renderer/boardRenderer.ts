/**
 * Thin full-board composition orchestrator.
 *
 * Paints layers in one canonical back-to-front z-order on every frame
 * (resting frames default `animation` to `EMPTY_ANIMATION_FRAME`):
 * 1. Notebook paper grain and 6x6 blue interior grid (`entities/grid`)
 * 2. Optional translucent overlay underlays — wall halos & cell focus washes
 *    (`entities/overlay`)
 * 3. Fading prior-round cleared tail ghosts (`entities/tail`)
 * 4. Red walls — removed fades, blocker halo, resting/wiped walls, & accent
 *    (`entities/wall`)
 * 5. Green target — capture pops, blocker halo, resting/spawning target, &
 *    accent (`entities/target`)
 * 6. Numbered tail circles, active/gliding head, & blocker cues
 *    (`entities/tail`)
 * 7. Optional foreground static overlays — wall rays, focus rings, & arrows
 *    (`entities/overlay`)
 */
import {
  type CellCoord,
  cellsEqual,
  getHeadStep,
  getStepPhase,
  StepPhase,
  type TailStep,
  type Target,
  type WallEdge,
  wallKey,
} from '@walls-and-tails/shared/game';

import {
  BlockerHighlightKind,
  type BoardAnimationFrame,
  EMPTY_ANIMATION_FRAME,
  HeadMotionKind,
  type WallDrawInSample,
} from './animation';
import type { BackdropCache } from './backdropCache';
import { drawPaperAndGrid } from './entities/grid';
import {
  type BoardOverlay,
  drawOverlays,
  drawOverlayUnderlays,
} from './entities/overlay';
import {
  drawTail,
  drawTailGhostLayer,
  type HeadNumeralHighlight,
  type TailCellPosition,
} from './entities/tail';
import {
  drawCapturedTargetPop,
  drawTarget,
  drawTargetBlockerAccent,
  drawTargetBlockerHalo,
  TargetVisualState,
} from './entities/target';
import {
  drawClippedWall,
  drawWallBlockerAccent,
  drawWallBlockerHalo,
  drawWalls,
} from './entities/wall';
import type { SketchPen } from './sketch/pen';
import type { ViewportLayout } from './viewport';

/** Subset of game state required to render board entities onto the canvas. */
export interface BoardRenderState {
  readonly activeWalls: readonly WallEdge[];
  readonly steps: readonly TailStep[];
  readonly target: Target | null;
  /**
   * Optional static visual cues painted across an underlay pass (wall halos
   * and cell focus washes behind walls/entities) and a foreground pass (wall
   * emphasis rays, focus rings, and path arrows above the tail). Aliased
   * duplicates are deduplicated and rendered in deterministic canonical layer
   * order (`WALL_SPOTLIGHT -> CELL_FOCUS -> PATH_ARROW`), independent of
   * input array order.
   */
  readonly overlays?: readonly BoardOverlay[];
}

/**
 * Derives the target ring visual state from the active head step number.
 * Boards without steps have no active head and keep the default `CAPTURABLE`
 * solid ring for standalone previews; non-empty `steps` delegate to
 * `getHeadStep` and throw `RangeError` on invalid head step/coordinates.
 */
function resolveTargetVisualState(
  steps: readonly TailStep[],
): TargetVisualState {
  if (steps.length === 0) {
    return TargetVisualState.CAPTURABLE;
  }
  const phase = getStepPhase(getHeadStep({ steps }).number);
  switch (phase) {
    case StepPhase.RESET:
      return TargetVisualState.PASSIVE;
    case StepPhase.CAPTURE:
      return TargetVisualState.CAPTURABLE;
    case StepPhase.COUNTDOWN:
      return TargetVisualState.LOCKED;
    default: {
      const unexpected: never = phase;
      throw new RangeError(`Unexpected step phase: ${String(unexpected)}`);
    }
  }
}

/** Returns true when two targets occupy the same cell and have the same type. */
function isSameTarget(a: Target, b: Target): boolean {
  return a.type === b.type && cellsEqual(a.cell, b.cell);
}

/** Excludes walls currently drawing in so they are not double-painted at rest. */
function excludeDrawInWalls(
  activeWalls: readonly WallEdge[],
  wallDrawIns: readonly WallDrawInSample[],
): readonly WallEdge[] {
  if (wallDrawIns.length === 0) {
    return activeWalls;
  }
  const drawInKeys = new Set(wallDrawIns.map((item) => item.key));
  return activeWalls.filter((wall) => !drawInKeys.has(wallKey(wall)));
}

/** Returns all occupied step cells whose fading ghost numerals should hide. */
function resolveSuppressedGhostCells(
  steps: readonly TailStep[],
  animation: BoardAnimationFrame,
): readonly CellCoord[] {
  if (steps.length === 0) {
    return [];
  }
  const suppressed = steps.slice(0, -1).map((step) => step.cell);
  const head = steps[steps.length - 1];
  if (!head) {
    return suppressed;
  }
  const { headMotion } = animation;
  const hideHeadAtOrigin =
    (headMotion?.kind === HeadMotionKind.GLIDE ||
      headMotion?.kind === HeadMotionKind.WRAP_GLIDE) &&
    headMotion.numeralAlpha <= 0;
  if (!hideHeadAtOrigin) {
    suppressed.push(head.cell);
  }
  return suppressed;
}

/** Resolves head render positions, numeral opacity, and field-clipping flag. */
function resolveHeadRenderOverride(animation: BoardAnimationFrame): {
  readonly headPositions?: readonly TailCellPosition[];
  readonly clipHeadToField: boolean;
  readonly headNumeralAlpha?: number;
} {
  const { headMotion } = animation;
  if (!headMotion) {
    return { clipHeadToField: false };
  }
  switch (headMotion.kind) {
    case HeadMotionKind.GLIDE:
      return {
        headPositions: [headMotion.position],
        clipHeadToField: false,
        headNumeralAlpha: headMotion.numeralAlpha,
      };
    case HeadMotionKind.RECOIL:
      return {
        headPositions: [headMotion.position],
        clipHeadToField: false,
      };
    case HeadMotionKind.WRAP_GLIDE:
      return {
        headPositions: [headMotion.exitPosition, headMotion.enterPosition],
        clipHeadToField: true,
        headNumeralAlpha: headMotion.numeralAlpha,
      };
    default: {
      const unexpected: never = headMotion;
      throw new RangeError(`Unexpected head motion: ${String(unexpected)}`);
    }
  }
}

/** Resolves a matching locked-target blocker highlight for the active target. */
function resolveMatchingTargetBlocker(
  target: Target,
  animation: BoardAnimationFrame,
): { readonly intensity: number; readonly reducedMotion: boolean } | null {
  const blocker = animation.blockerHighlight;
  if (
    blocker?.kind !== BlockerHighlightKind.LOCKED_TARGET ||
    !cellsEqual(target.cell, blocker.targetCell)
  ) {
    return null;
  }
  return {
    intensity: blocker.intensity,
    reducedMotion: blocker.reducedMotion,
  };
}

/** Resolves progressive spawn reveal progress when it matches the active target. */
function resolveTargetRevealProgress(
  target: Target,
  animation: BoardAnimationFrame,
): number | undefined {
  if (
    animation.targetSpawn === null ||
    !isSameTarget(target, animation.targetSpawn.target)
  ) {
    return undefined;
  }
  return animation.targetSpawn.progress;
}

/** Resolves locked-target head numeral highlight when the head still stands on `headCell`. */
function resolveHeadNumeralHighlight(
  steps: readonly TailStep[],
  blocker: BoardAnimationFrame['blockerHighlight'],
): HeadNumeralHighlight | undefined {
  if (blocker?.kind !== BlockerHighlightKind.LOCKED_TARGET) {
    return undefined;
  }
  const head = steps[steps.length - 1];
  if (head === undefined || !cellsEqual(head.cell, blocker.headCell)) {
    return undefined;
  }
  return { intensity: blocker.intensity, reducedMotion: blocker.reducedMotion };
}

/** Orchestrates z-ordered rendering of the 6x6 board onto a SketchPen. */
export class BoardRenderer {
  private readonly pen: SketchPen;
  private readonly backdropCache: BackdropCache | null;

  /**
   * Creates a board renderer backed by a bound SketchPen instance and an
   * optional static backdrop cache.
   */
  constructor(pen: SketchPen, backdropCache?: BackdropCache) {
    this.pen = pen;
    this.backdropCache = backdropCache ?? null;
  }

  /**
   * Renders paper grain, the 6x6 grid, and any provided board entities in one
   * canonical back-to-front z-ordered pass (`backdrop -> overlayUnderlays ->
   * clearedTails -> walls -> target -> tail -> overlays`). Omitting `animation`
   * defaults to `EMPTY_ANIMATION_FRAME` to paint the exact resting frame.
   */
  render(
    layout: ViewportLayout,
    state?: BoardRenderState,
    animation: BoardAnimationFrame = EMPTY_ANIMATION_FRAME,
  ): void {
    // Prepare the cached backdrop before clearing the visible canvas so a
    // throwing offscreen rebuild preserves the previous rendered frame.
    const backdrop = this.backdropCache?.getOrRender(layout) ?? null;
    this.pen.withFrame(layout, () => {
      this.drawBackdrop(layout, backdrop);
      if (!state) {
        return;
      }
      const hasOverlays =
        state.overlays !== undefined && state.overlays.length > 0;
      if (hasOverlays) {
        drawOverlayUnderlays(this.pen, layout, state.overlays);
      }
      this.drawClearedTailsLayer(layout, state.steps, animation);
      this.drawWallsLayer(layout, state.activeWalls, animation);
      this.drawTargetLayer(layout, state, animation);
      this.drawTailLayer(layout, state.steps, animation);
      if (hasOverlays) {
        drawOverlays(this.pen, layout, state.overlays);
      }
    });
  }

  /** Releases any cached offscreen backdrop bitmap backing store. */
  destroy(): void {
    this.backdropCache?.destroy();
  }

  /** Paints fading prior-round cleared tail ghosts behind walls and entities. */
  private drawClearedTailsLayer(
    layout: ViewportLayout,
    steps: readonly TailStep[],
    animation: BoardAnimationFrame,
  ): void {
    if (animation.clearedTails.length === 0) {
      return;
    }
    const suppressNumeralCells = resolveSuppressedGhostCells(steps, animation);
    for (const ghost of animation.clearedTails) {
      drawTailGhostLayer(this.pen, layout, {
        ...ghost,
        suppressNumeralCells,
      });
    }
  }

  /** Paints removed-wall fades, wall halos, resting/wiped walls, and accent. */
  private drawWallsLayer(
    layout: ViewportLayout,
    activeWalls: readonly WallEdge[],
    animation: BoardAnimationFrame,
  ): void {
    for (const fade of animation.wallFadeOuts) {
      drawClippedWall(this.pen, layout, {
        wall: fade.wall,
        progress: fade.clipProgress,
        alpha: fade.alpha,
      });
    }
    const wallHighlight =
      animation.blockerHighlight?.kind === BlockerHighlightKind.WALL
        ? animation.blockerHighlight
        : null;
    if (wallHighlight) {
      drawWallBlockerHalo(this.pen, layout, wallHighlight);
    }
    drawWalls(
      this.pen,
      layout,
      excludeDrawInWalls(activeWalls, animation.wallDrawIns),
    );
    for (const drawIn of animation.wallDrawIns) {
      drawClippedWall(this.pen, layout, drawIn);
    }
    if (wallHighlight) {
      drawWallBlockerAccent(this.pen, layout, wallHighlight);
    }
  }

  /** Paints captured target pops, resting/spawning target, and target cue. */
  private drawTargetLayer(
    layout: ViewportLayout,
    state: BoardRenderState,
    animation: BoardAnimationFrame,
  ): void {
    for (const pop of animation.capturedTargets) {
      drawCapturedTargetPop(this.pen, layout, pop);
    }
    if (!state.target) {
      return;
    }
    const visualState = resolveTargetVisualState(state.steps);
    const lockedBlocker = resolveMatchingTargetBlocker(state.target, animation);
    if (lockedBlocker) {
      drawTargetBlockerHalo(this.pen, layout, {
        target: state.target,
        intensity: lockedBlocker.intensity,
      });
    }
    drawTarget(this.pen, layout, {
      target: state.target,
      visualState,
      revealProgress: resolveTargetRevealProgress(state.target, animation),
    });
    if (lockedBlocker) {
      drawTargetBlockerAccent(this.pen, layout, {
        target: state.target,
        visualState,
        ...lockedBlocker,
      });
    }
  }

  /** Paints resting tail, active/gliding head, and tail/numeral highlights. */
  private drawTailLayer(
    layout: ViewportLayout,
    steps: readonly TailStep[],
    animation: BoardAnimationFrame,
  ): void {
    if (animation.headMotion === null && animation.blockerHighlight === null) {
      drawTail(this.pen, layout, steps);
      return;
    }
    const { headPositions, clipHeadToField, headNumeralAlpha } =
      resolveHeadRenderOverride(animation);
    const blocker = animation.blockerHighlight;
    const tailHighlight =
      blocker?.kind === BlockerHighlightKind.TAIL
        ? { cell: blocker.cell, intensity: blocker.intensity }
        : undefined;
    drawTail(this.pen, layout, steps, {
      headPositions,
      clipHeadToField,
      headNumeralAlpha,
      tailHighlight,
      headNumeralHighlight: resolveHeadNumeralHighlight(steps, blocker),
    });
  }

  /** Blits the cached backdrop bitmap or paints paper and grid directly. */
  private drawBackdrop(
    layout: ViewportLayout,
    backdrop: CanvasImageSource | null,
  ): void {
    if (backdrop) {
      this.pen.blitImage(backdrop);
      return;
    }
    drawPaperAndGrid(this.pen, layout);
  }
}
