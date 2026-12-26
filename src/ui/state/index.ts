/**
 * Narrow barrel for the Redux Toolkit UI slice, intent actions, store handle,
 * fine-grained selectors, and `GameUi` dispatch adapter (`src/ui/state/`).
 */
export {
  selectBusy,
  selectCanContinue,
  selectGameOverScore,
  selectGameOverVisible,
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
  selectScreen,
  selectStageCovered,
  selectTutorialFocusToken,
  selectTutorialState,
  selectTutorialVisible,
  selectUiState,
} from './selectors';
export { uiIntentActions } from './uiIntents';
export { INITIAL_GAME_UI_STATE, uiActions, uiReducer } from './uiSlice';
export {
  createGameUiAdapter,
  createGameUiStore,
  type GameUiStore,
  type GameUiStoreHandle,
  type UiDispatch,
  type UiRootState,
} from './uiStore';
