/**
 * Redux Toolkit intent actions dispatched by React UI components when the user
 * triggers screen navigation or run actions (`src/ui/state/`).
 *
 * Kept strictly serializable (no callback functions in Redux state) and
 * handled by `createListenerMiddleware` wired to `GameUiCallbacks`.
 */
import { createAction } from '@reduxjs/toolkit';

/** Intent actions dispatched by UI controls and observed by `GameApp`. */
export const uiIntentActions = {
  newGameRequested: createAction('ui/newGameRequested'),
  continueGameRequested: createAction('ui/continueGameRequested'),
  openLeaderboardRequested: createAction('ui/openLeaderboardRequested'),
  openTutorialRequested: createAction('ui/openTutorialRequested'),
  tutorialProceedRequested: createAction('ui/tutorialProceedRequested'),
  tutorialSkipRequested: createAction('ui/tutorialSkipRequested'),
  openHintRequested: createAction('ui/openHintRequested'),
  closeHintRequested: createAction('ui/closeHintRequested'),
  reloadGameRequested: createAction('ui/reloadGameRequested'),
  openMenuRequested: createAction('ui/openMenuRequested'),
  tryAgainRequested: createAction('ui/tryAgainRequested'),
  backToMenuRequested: createAction('ui/backToMenuRequested'),
} as const;
