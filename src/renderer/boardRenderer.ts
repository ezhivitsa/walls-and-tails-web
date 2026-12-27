/**
 * Thin full-board composition orchestrator.
 *
 * Paints layers in fixed back-to-front z-order on every frame:
 * 1. Notebook paper grain and 6x6 blue interior grid (`entities/grid`)
 * 2. Optional translucent overlay underlays — wall halos & cell focus washes
 *    (`entities/overlay`)
 * 3. Active red walls with torus wrap mirroring (`entities/wall`)
 * 4. Green target circle and interior glyph (`entities/target`)
 * 5. Numbered tail circles and emphasized active head (`entities/tail`)
 * 6. Optional foreground static overlays — wall rays, focus rings, & arrows
 *    (`entities/overlay`)
 */
import {
  getHeadStep,
  getStepPhase,
  StepPhase,
  type TailStep,
  type Target,
  type WallEdge,
  wallKey,
} from '../game';
import {
  BlockerHighlightKind,
  type BoardAnimationFrame,
  HeadMotionKind,
  isSameNormalizedCell,
} from './animation';
import type { BackdropCache } from './backdropCache';
import { drawPaperAndGrid } from './entities/grid';
import {
  type BoardOverlay,
  drawOverlays,
  drawOverlayUnderlays,
} from './entities/overlay';
import {
  drawAnimatedTail,
  drawTail,
  drawTailGhostLayer,
  type TailCellPosition,
} from './entities/tail';
import {
  drawCapturedTargetPop,
  drawTarget,
  drawTargetBlockerHighlight,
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
  return a.type === b.type && isSameNormalizedCell(a.cell, b.cell);
}

/** Resolves head render positions and field-clipping flag from head motion. */
function resolveHeadRenderOverride(animation: BoardAnimationFrame): {
  readonly headPositions?: readonly TailCellPosition[];
  readonly clipHeadToField: boolean;
} {
  const { headMotion } = animation;
  if (!headMotion) {
    return { clipHeadToField: false };
  }
  switch (headMotion.kind) {
    case HeadMotionKind.GLIDE:
    case HeadMotionKind.RECOIL:
      return {
        headPositions: [headMotion.position],
        clipHeadToField: false,
      };
    case HeadMotionKind.WRAP_GLIDE:
      return {
        headPositions: [headMotion.exitPosition, headMotion.enterPosition],
        clipHeadToField: true,
      };
    default: {
      const unexpected: never = headMotion;
      throw new RangeError(`Unexpected head motion: ${String(unexpected)}`);
    }
  }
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
   * Renders paper grain, the 6x6 grid, and any provided board entities.
   * When `animation` is omitted, paints the exact resting frame directly;
   * otherwise composites keyed animation ghosts, clip wipes, sweeps, glides,
   * and blocker highlights in deterministic back-to-front z-order.
   */
  render(
    layout: ViewportLayout,
    state?: BoardRenderState,
    animation?: BoardAnimationFrame,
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
      if (animation) {
        this.drawAnimatedEntities(layout, state, animation);
      } else {
        this.drawRestingEntities(layout, state);
      }
      if (hasOverlays) {
        drawOverlays(this.pen, layout, state.overlays);
      }
    });
  }

  /** Releases any cached offscreen backdrop bitmap backing store. */
  destroy(): void {
    this.backdropCache?.destroy();
  }

  /** Paints the resting walls, target, and tail layers without animation. */
  private drawRestingEntities(
    layout: ViewportLayout,
    state: BoardRenderState,
  ): void {
    drawWalls(this.pen, layout, state.activeWalls);
    if (state.target) {
      drawTarget(this.pen, layout, {
        target: state.target,
        visualState: resolveTargetVisualState(state.steps),
      });
    }
    drawTail(this.pen, layout, state.steps);
  }

  /** Paints animated ghost layers, walls, targets, tail, and highlights. */
  private drawAnimatedEntities(
    layout: ViewportLayout,
    state: BoardRenderState,
    animation: BoardAnimationFrame,
  ): void {
    for (const ghost of animation.clearedTails) {
      drawTailGhostLayer(this.pen, layout, ghost);
    }
    this.drawAnimatedWallsLayer(layout, state.activeWalls, animation);
    this.drawAnimatedTargetLayer(layout, state, animation);
    this.drawAnimatedTailLayer(layout, state.steps, animation);
  }

  /** Paints removed-wall fades, wall halos, resting/wiped walls, and accent. */
  private drawAnimatedWallsLayer(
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
    const drawInKeys = new Set(animation.wallDrawIns.map((item) => item.key));
    const restingWalls =
      drawInKeys.size > 0
        ? activeWalls.filter((wall) => !drawInKeys.has(wallKey(wall)))
        : activeWalls;
    drawWalls(this.pen, layout, restingWalls);
    for (const drawIn of animation.wallDrawIns) {
      drawClippedWall(this.pen, layout, drawIn);
    }
    if (wallHighlight) {
      drawWallBlockerAccent(this.pen, layout, wallHighlight);
    }
  }

  /** Paints captured target pops, resting/spawning target, and target cue. */
  private drawAnimatedTargetLayer(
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
    const matchesSpawn =
      animation.targetSpawn !== null &&
      isSameTarget(state.target, animation.targetSpawn.target);
    drawTarget(this.pen, layout, {
      target: state.target,
      visualState,
      revealProgress: matchesSpawn
        ? animation.targetSpawn?.progress
        : undefined,
    });
    const blocker = animation.blockerHighlight;
    if (
      blocker?.kind === BlockerHighlightKind.LOCKED_TARGET &&
      isSameNormalizedCell(state.target.cell, blocker.targetCell)
    ) {
      drawTargetBlockerHighlight(this.pen, layout, {
        target: state.target,
        visualState,
        intensity: blocker.intensity,
        reducedMotion: blocker.reducedMotion,
      });
    }
  }

  /** Paints resting tail, animated active head, and tail/numeral highlights. */
  private drawAnimatedTailLayer(
    layout: ViewportLayout,
    steps: readonly TailStep[],
    animation: BoardAnimationFrame,
  ): void {
    const { headPositions, clipHeadToField } =
      resolveHeadRenderOverride(animation);
    const blocker = animation.blockerHighlight;
    const tailHighlight =
      blocker?.kind === BlockerHighlightKind.TAIL
        ? { cell: blocker.cell, intensity: blocker.intensity }
        : undefined;
    const headNumeralHighlight =
      blocker?.kind === BlockerHighlightKind.LOCKED_TARGET
        ? { intensity: blocker.intensity, reducedMotion: blocker.reducedMotion }
        : undefined;
    drawAnimatedTail(this.pen, layout, {
      steps,
      headPositions,
      clipHeadToField,
      tailHighlight,
      headNumeralHighlight,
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
