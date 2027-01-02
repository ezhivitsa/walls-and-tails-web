/**
 * Public entry point for quarantined E2E visual and state-seeding bridges
 * (`src/dev/`).
 *
 * Kept strictly side-effect-free so production builds (`VITE_ENABLE_TEST_HOOK`
 * unset) tree-shake every hook out of emitted bundles.
 */
export {
  APP_TEST_DONE_EVENT,
  APP_TEST_EVENT,
  AppTestAction,
  type AppTestDetail,
  type AppTestDoneDetail,
  type AppTestHookOptions,
  attachAppTestHook,
  type DrainPendingWritesDetail,
  type SeedLeaderboardDetail,
  type SeedSavedGameDetail,
  type SetTutorialDismissedDetail,
} from './appTestHook';
export {
  attachBoardTestHook,
  BOARD_ONLY_QUERY_PARAM,
  BOARD_ONLY_STAGE_MARKER,
  BOARD_RENDER_EVENT,
  type BoardOnlyStageNodes,
  isBoardOnlyTestMode,
  isRecord,
  mountBoardOnlyStage,
} from './boardTestHook';
