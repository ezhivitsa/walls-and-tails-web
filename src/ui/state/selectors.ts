/**
 * Pure Redux selectors reading from the UI store root state (`src/ui/state/`).
 */
import type { GameUiState } from '../types';
import type { UiRootState } from './uiStore';

/** Selects the full `ui` slice state from the Redux root state. */
export function selectUiState(state: UiRootState): GameUiState {
  return state.ui;
}
