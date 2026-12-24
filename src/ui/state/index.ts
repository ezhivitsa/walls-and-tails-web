/**
 * Narrow barrel for the Redux Toolkit UI slice, store, selectors, and
 * `GameUi` dispatch adapter (`src/ui/state/`).
 */
export { selectUiState } from './selectors';
export { INITIAL_GAME_UI_STATE, uiActions, uiReducer } from './uiSlice';
export {
  createGameUiAdapter,
  createGameUiStore,
  type GameUiStore,
  type UiDispatch,
  type UiRootState,
} from './uiStore';
