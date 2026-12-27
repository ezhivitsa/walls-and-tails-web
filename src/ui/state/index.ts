/**
 * Narrow barrel for the Redux Toolkit UI slice, store factory, fine-grained
 * selectors, and `GameUi` dispatch adapter (`src/ui/state/`).
 */
export {
  selectActiveModal,
  selectBaseScreen,
  selectBusy,
  selectCanContinue,
  selectGameOverScore,
  selectGameOverVisible,
  selectHasActiveModal,
  selectHintContext,
  selectHintVisible,
  selectHudCovered,
  selectHudInert,
  selectHudScore,
  selectHudVisible,
  selectLeaderboardEntries,
  selectLeaderboardFocusToken,
  selectLeaderboardVisible,
  selectMenuFocusToken,
  selectMenuVisible,
  selectPlayingLayout,
  selectStageCovered,
  selectTutorialFocusToken,
  selectTutorialState,
  selectTutorialVisible,
  selectUiState,
} from './selectors';
export { INITIAL_GAME_UI_STATE, uiActions, uiReducer } from './uiSlice';
export {
  createGameUiAdapter,
  createGameUiStore,
  type GameUiStore,
  type UiDispatch,
  type UiRootState,
} from './uiStore';
