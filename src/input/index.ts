/**
 * Public entry point for the unified Walls and Tails input controller
 * (`src/input/`).
 *
 * External layers mount controls via `createInputController(options)` and
 * gate movement and Escape handling using boolean capability predicates.
 */
export { createInputController } from './inputController';
export { DEFAULT_SWIPE_CONFIG } from './swipe';
export {
  type InputController,
  type InputControllerOptions,
  type InputStageTarget,
  type InputWindowTarget,
  MoveInputSource,
  type PointerPoint,
  type SwipeConfig,
  type TouchEventLike,
  type TouchListenerOptions,
} from './types';
