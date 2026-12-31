/**
 * Public internal barrel for the pure Canvas2D board animation track engine
 * (`src/renderer/animation/`).
 */
export {
  BoardAnimationTimeline,
  type TimelineUpdateOptions,
} from './animationTimeline';
export {
  ANIMATION_TIMING,
  BlockerHighlightKind,
  type BlockerHighlightSample,
  type BoardAnimationFrame,
  type CapturedTargetSample,
  type ClearedTailSample,
  EMPTY_ANIMATION_FRAME,
  type HeadGlideSample,
  HeadMotionKind,
  type HeadMotionSample,
  type HeadRecoilSample,
  type HeadWrapGlideSample,
  type LockedTargetBlockerHighlightSample,
  type LogicalCellPosition,
  type TailBlockerHighlightSample,
  type TargetSpawnSample,
  type WallBlockerHighlightSample,
  type WallDrawInSample,
  type WallFadeOutSample,
} from './types';
