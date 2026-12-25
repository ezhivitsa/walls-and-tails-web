/**
 * Public entry point for the unified Walls and Tails input controller
 * (`src/input/`).
 *
 * External layers mount controls via `createInputController(options)` and
 * gate movement/Escape routing using the `InputScreen` enum.
 */
export { createInputController } from './inputController';
export { DEFAULT_SWIPE_CONFIG } from './swipe';
export {
  type InputController,
  type InputControllerOptions,
  InputScreen,
  type InputStageTarget,
  type InputWindowTarget,
  isMoveScreen,
  type SwipeConfig,
} from './types';
