/**
 * React slot-substituted `TutorialChrome` banner/sidebar guiding players
 * through the 3-board interactive tutorial outside `#stage`
 * (`src/ui/components/tutorial/`).
 */
import { type ReactElement, type RefObject, useEffect, useRef } from 'react';
import { useDispatch, useSelector } from 'react-redux';

import {
  TUTORIAL_CHROME_ELEMENT_ID,
  TUTORIAL_FEEDBACK_ELEMENT_ID,
  TUTORIAL_NEXT_BUTTON_ID,
  TUTORIAL_PROGRESS_ELEMENT_ID,
  TUTORIAL_PROMPT_ELEMENT_ID,
  TUTORIAL_SKIP_BUTTON_ID,
  TUTORIAL_TITLE_ELEMENT_ID,
} from 'src/domIds';
import {
  selectBusy,
  selectTutorialFocusToken,
  selectTutorialState,
  selectTutorialVisible,
  type UiDispatch,
  uiIntentActions,
} from 'src/ui/state';
import { TutorialFeedbackTone, type TutorialViewState } from 'src/ui/types';

import { SketchButton, SketchButtonVariant } from '../button';
import styles from './TutorialChrome.module.css';

interface TutorialFocusOptions {
  readonly visible: boolean;
  readonly busy: boolean;
  readonly canProceed: boolean;
  readonly focusToken: number;
  readonly proceedRef: RefObject<HTMLButtonElement | null>;
}

const FEEDBACK_BASE_CLASS = styles.tutorial__feedback;
const FEEDBACK_TONE_CLASS: Readonly<Record<TutorialFeedbackTone, string>> = {
  [TutorialFeedbackTone.BLOCKED]: styles['tutorial__feedback--blocked'],
  [TutorialFeedbackTone.HINT]: styles['tutorial__feedback--hint'],
};

/** Focuses the primary Next/Start Playing CTA once enabled and non-inert. */
function useTutorialProceedFocus(options: TutorialFocusOptions): void {
  const { visible, busy, canProceed, focusToken, proceedRef } = options;
  const lastFocusTokenRef = useRef(0);

  useEffect(() => {
    if (
      focusToken <= lastFocusTokenRef.current ||
      !visible ||
      busy ||
      !canProceed
    ) {
      return;
    }
    lastFocusTokenRef.current = focusToken;
    proceedRef.current?.focus();
  }, [focusToken, visible, busy, canProceed, proceedRef]);
}

/** Resolves BEM class names for the inline tutorial feedback callout. */
function buildFeedbackClassName(tone: TutorialFeedbackTone | null): string {
  if (tone === null) {
    return FEEDBACK_BASE_CLASS;
  }
  return `${FEEDBACK_BASE_CLASS} ${FEEDBACK_TONE_CLASS[tone]}`;
}

/** Renders the board progress badge (`1 / 3`) and active lesson title. */
function TutorialHeader({ state }: { readonly state: TutorialViewState }) {
  const progressText = `${state.boardNumber} / ${state.totalBoards}`;
  const progressLabel = `Board ${state.boardNumber} of ${state.totalBoards}`;
  return (
    <div className={styles.tutorial__top}>
      <span
        id={TUTORIAL_PROGRESS_ELEMENT_ID}
        className={styles.tutorial__progress}
        aria-label={progressLabel}
      >
        {progressText}
      </span>
      <h2 id={TUTORIAL_TITLE_ELEMENT_ID} className={styles.tutorial__title}>
        {state.title}
      </h2>
    </div>
  );
}

/** Renders the live step prompt and optional inline blocked/off-path cue. */
function TutorialCopy({ state }: { readonly state: TutorialViewState }) {
  return (
    <div className={styles.tutorial__copy}>
      <p
        id={TUTORIAL_PROMPT_ELEMENT_ID}
        className={styles.tutorial__prompt}
        aria-live="polite"
        aria-atomic="true"
      >
        {state.prompt}
      </p>
      {state.feedbackMessage !== null && (
        <p
          id={TUTORIAL_FEEDBACK_ELEMENT_ID}
          className={buildFeedbackClassName(state.feedbackTone)}
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          {state.feedbackMessage}
        </p>
      )}
    </div>
  );
}

interface TutorialActionsProps {
  readonly state: TutorialViewState;
  readonly proceedRef: RefObject<HTMLButtonElement | null>;
}

/** Renders the subtle `Skip` and primary `Next` / completion CTA buttons. */
function TutorialActions({ state, proceedRef }: TutorialActionsProps) {
  const dispatch = useDispatch<UiDispatch>();
  const proceedVariant = state.canProceed
    ? SketchButtonVariant.PRIMARY
    : SketchButtonVariant.DEFAULT;

  return (
    <div className={styles.tutorial__actions}>
      <SketchButton
        id={TUTORIAL_SKIP_BUTTON_ID}
        variant={SketchButtonVariant.SUBTLE}
        className={styles.tutorial__skip}
        onClick={() => {
          dispatch(uiIntentActions.tutorialSkipRequested());
        }}
      >
        {state.skipLabel}
      </SketchButton>
      <SketchButton
        id={TUTORIAL_NEXT_BUTTON_ID}
        ref={proceedRef}
        variant={proceedVariant}
        className={styles.tutorial__next}
        disabled={!state.canProceed}
        onClick={() => {
          if (state.canProceed) {
            dispatch(uiIntentActions.tutorialProceedRequested());
          }
        }}
      >
        {state.proceedLabel}
      </SketchButton>
    </div>
  );
}

/**
 * Renders the responsive interactive tutorial header/sidebar in `GameHud`'s
 * exact `.game--playing` flex sibling slot outside `#stage`.
 */
export function TutorialChrome(): ReactElement {
  const visible = useSelector(selectTutorialVisible);
  const state = useSelector(selectTutorialState);
  const busy = useSelector(selectBusy);
  const focusToken = useSelector(selectTutorialFocusToken);
  const proceedRef = useRef<HTMLButtonElement>(null);
  const shown = visible && state !== null;

  useTutorialProceedFocus({
    visible: shown,
    busy,
    canProceed: state?.canProceed ?? false,
    focusToken,
    proceedRef,
  });

  const chromeClass = shown
    ? styles.tutorial
    : `${styles.tutorial} ${styles['tutorial--hidden']}`;

  return (
    <section
      id={TUTORIAL_CHROME_ELEMENT_ID}
      className={chromeClass}
      aria-labelledby={state !== null ? TUTORIAL_TITLE_ELEMENT_ID : undefined}
      aria-label={state === null ? 'Interactive tutorial' : undefined}
      hidden={!shown}
      inert={busy}
    >
      {state !== null && (
        <>
          <TutorialHeader state={state} />
          <TutorialCopy state={state} />
          <TutorialActions state={state} proceedRef={proceedRef} />
        </>
      )}
    </section>
  );
}
