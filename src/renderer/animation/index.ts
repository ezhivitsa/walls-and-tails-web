/**
 * Public internal barrel for the pure Canvas2D board animation track engine
 * (`src/renderer/animation/`).
 */
export { BoardAnimationTimeline } from './animationTimeline';
export {
  clamp01,
  computeTrackProgress,
  directionToGridVector,
  easeOutCubic,
  easeOutQuad,
  type GridStepVector,
  highlightEnvelope,
  isSameNormalizedCell,
  recoilEnvelope,
} from './easing';
export {
  ANIMATION_TIMING,
  BlockerHighlightKind,
  type BlockerHighlightSample,
  type BoardAnimationFrame,
  type CapturedTargetSample,
  type ClearedTailSample,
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
