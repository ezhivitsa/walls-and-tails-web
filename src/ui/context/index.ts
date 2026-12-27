/**
 * Narrow barrel exposing `UiCallbacksProvider`, `useUiCallbacks`, and the
 * mutable callback bridge (`src/ui/context/`).
 */
export {
  createUiCallbacksBridge,
  type UiCallbacksBridge,
  UiCallbacksProvider,
  type UiCallbacksProviderProps,
  useUiCallbacks,
} from './UiCallbacksContext';
