/**
 * React slot-substituted `TutorialChrome` banner/sidebar guiding players
 * through the 3-board interactive tutorial outside `#stage`
 * (`src/ui/components/tutorial/`).
 */
import {
  type ReactElement,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
} from 'react';
import { useSelector } from 'react-redux';

import {
  TUTORIAL_CHROME_ELEMENT_ID,
  TUTORIAL_COPY_ELEMENT_ID,
  TUTORIAL_FEEDBACK_ELEMENT_ID,
  TUTORIAL_NEXT_BUTTON_ID,
  TUTORIAL_PROGRESS_ELEMENT_ID,
  TUTORIAL_PROMPT_ELEMENT_ID,
  TUTORIAL_SKIP_BUTTON_ID,
  TUTORIAL_TITLE_ELEMENT_ID,
} from 'src/domIds';
import { getMessages, type TutorialChromeMessages } from 'src/i18n';
import { useUiCallbacks } from 'src/ui/context';
import {
  selectLocale,
  selectTutorialCovered,
  selectTutorialFocusToken,
  selectTutorialInert,
  selectTutorialState,
  selectTutorialVisible,
} from 'src/ui/state';
import { TutorialFeedbackTone, type TutorialViewState } from 'src/ui/types';
import { projectTutorialCopy, type TutorialCopyViewModel } from 'src/ui/utils';

import { SketchButton, SketchButtonVariant } from '../button';
import styles from './tutorialChrome.module.css';

interface TutorialHeadingFocusOptions {
  readonly visible: boolean;
  readonly inert: boolean;
  readonly boardNumber: number | null;
  readonly headingRef: RefObject<HTMLHeadingElement | null>;
}

interface TutorialFocusOptions {
  readonly visible: boolean;
  readonly inert: boolean;
  readonly canProceed: boolean;
  readonly focusToken: number;
  readonly proceedRef: RefObject<HTMLButtonElement | null>;
}

const FEEDBACK_BASE_CLASS = styles.tutorial__feedback;
const FEEDBACK_TONE_CLASS: Readonly<Record<TutorialFeedbackTone, string>> = {
  [TutorialFeedbackTone.BLOCKED]: styles['tutorial__feedback--blocked'],
  [TutorialFeedbackTone.HINT]: styles['tutorial__feedback--hint'],
};

/** Focuses the board heading once per board when visible and non-inert. */
function useTutorialHeadingFocus(options: TutorialHeadingFocusOptions): void {
  const { visible, inert, boardNumber, headingRef } = options;
  const lastFocusedBoardRef = useRef<number | null>(null);

  useEffect(() => {
    if (!visible) {
      lastFocusedBoardRef.current = null;
      return;
    }
    if (
      inert ||
      boardNumber === null ||
      lastFocusedBoardRef.current === boardNumber
    ) {
      return;
    }
    lastFocusedBoardRef.current = boardNumber;
    headingRef.current?.focus();
  }, [visible, inert, boardNumber, headingRef]);
}

/** Focuses the primary Next/Start Playing CTA once enabled and non-inert. */
function useTutorialProceedFocus(options: TutorialFocusOptions): void {
  const { visible, inert, canProceed, focusToken, proceedRef } = options;
  const lastFocusTokenRef = useRef(0);

  useEffect(() => {
    if (
      focusToken <= lastFocusTokenRef.current ||
      !visible ||
      inert ||
      !canProceed
    ) {
      return;
    }
    lastFocusTokenRef.current = focusToken;
    proceedRef.current?.focus();
  }, [focusToken, visible, inert, canProceed, proceedRef]);
}

interface TutorialChromeFocusOptions {
  readonly visible: boolean;
  readonly inert: boolean;
  readonly state: TutorialViewState | null;
  readonly focusToken: number;
  readonly headingRef: RefObject<HTMLHeadingElement | null>;
  readonly proceedRef: RefObject<HTMLButtonElement | null>;
}

/** Coordinates heading focus on entry/advance and primary CTA focus on done. */
function useTutorialFocus(options: TutorialChromeFocusOptions): void {
  const { visible, inert, state, focusToken, headingRef, proceedRef } = options;
  useTutorialHeadingFocus({
    visible,
    inert,
    boardNumber: state?.boardNumber ?? null,
    headingRef,
  });
  useTutorialProceedFocus({
    visible,
    inert,
    canProceed: state?.canProceed ?? false,
    focusToken,
    proceedRef,
  });
}

/** Resolves BEM class names for the inline tutorial feedback callout. */
function buildFeedbackClassName(tone: TutorialFeedbackTone | null): string {
  if (tone === null) {
    return FEEDBACK_BASE_CLASS;
  }
  return `${FEEDBACK_BASE_CLASS} ${FEEDBACK_TONE_CLASS[tone]}`;
}

interface TutorialHeaderProps {
  readonly state: TutorialViewState;
  readonly title: string;
  readonly progressLabel: string;
  readonly headingRef: RefObject<HTMLHeadingElement | null>;
}

/** Renders the board progress badge (`1 / 3`) and active lesson title. */
function TutorialHeader({
  state,
  title,
  progressLabel,
  headingRef,
}: TutorialHeaderProps) {
  const progressText = `${state.boardNumber} / ${state.totalBoards}`;
  return (
    <div className={styles.tutorial__top}>
      <span
        id={TUTORIAL_PROGRESS_ELEMENT_ID}
        className={styles.tutorial__progress}
        role="img"
        aria-label={progressLabel}
      >
        {progressText}
      </span>
      <h1
        id={TUTORIAL_TITLE_ELEMENT_ID}
        ref={headingRef}
        className={styles.tutorial__title}
        title={title}
        tabIndex={-1}
      >
        {title}
      </h1>
    </div>
  );
}

interface TutorialCopyScrollOptions {
  readonly state: TutorialViewState;
  readonly promptText: string;
  readonly hasFeedback: boolean;
  readonly chromeRef: RefObject<HTMLElement | null>;
  readonly copyRef: RefObject<HTMLDivElement | null>;
  readonly feedbackRef: RefObject<HTMLParagraphElement | null>;
}

/** Resets scroll on prompt changes and reveals overflowing feedback. */
function useTutorialCopyScroll(options: TutorialCopyScrollOptions): void {
  const { state, promptText, hasFeedback, chromeRef, copyRef, feedbackRef } =
    options;
  const { boardNumber } = state;

  useEffect(() => {
    if (chromeRef.current) {
      chromeRef.current.scrollTop = 0;
    }
    if (copyRef.current) {
      copyRef.current.scrollTop = 0;
    }
  }, [boardNumber, promptText, chromeRef, copyRef]);

  // Depend on `state` (fresh copy per setTutorialState) so repeated identical
  // feedback messages still re-scroll into view.
  useEffect(() => {
    if (hasFeedback) {
      feedbackRef.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [state, hasFeedback, feedbackRef]);
}

interface TutorialCopyProps {
  readonly state: TutorialViewState;
  readonly copy: TutorialCopyViewModel;
  readonly instructionsAriaLabel: string;
  readonly chromeRef: RefObject<HTMLElement | null>;
}

/** Renders the live step prompt and persistent inline status feedback slot. */
function TutorialCopy({
  state,
  copy,
  instructionsAriaLabel,
  chromeRef,
}: TutorialCopyProps) {
  const copyRef = useRef<HTMLDivElement>(null);
  const feedbackRef = useRef<HTMLParagraphElement>(null);
  useTutorialCopyScroll({
    state,
    promptText: copy.prompt,
    hasFeedback: copy.feedbackMessage !== null,
    chromeRef,
    copyRef,
    feedbackRef,
  });

  return (
    <div
      id={TUTORIAL_COPY_ELEMENT_ID}
      ref={copyRef}
      className={styles.tutorial__copy}
      tabIndex={0}
      role="region"
      aria-label={instructionsAriaLabel}
    >
      <p
        id={TUTORIAL_PROMPT_ELEMENT_ID}
        className={styles.tutorial__prompt}
        aria-live="polite"
        aria-atomic="true"
      >
        {copy.prompt}
      </p>
      <div className={styles['tutorial__feedback-slot']} role="status">
        {copy.feedbackMessage !== null && (
          <p
            id={TUTORIAL_FEEDBACK_ELEMENT_ID}
            ref={feedbackRef}
            className={buildFeedbackClassName(copy.feedbackTone)}
          >
            {copy.feedbackMessage}
          </p>
        )}
      </div>
    </div>
  );
}

interface TutorialActionsProps {
  readonly state: TutorialViewState;
  readonly skipLabel: string;
  readonly proceedLabel: string;
  readonly proceedRef: RefObject<HTMLButtonElement | null>;
}

/** Renders the subtle `Skip` and primary `Next` / completion CTA buttons. */
function TutorialActions({
  state,
  skipLabel,
  proceedLabel,
  proceedRef,
}: TutorialActionsProps) {
  const { onTutorialSkip, onTutorialProceed } = useUiCallbacks();
  const isComplete = state.boardNumber >= state.totalBoards && state.canProceed;
  const proceedVariant = state.canProceed
    ? SketchButtonVariant.PRIMARY
    : SketchButtonVariant.DEFAULT;

  return (
    <div className={styles.tutorial__actions}>
      {!isComplete && (
        <SketchButton
          id={TUTORIAL_SKIP_BUTTON_ID}
          variant={SketchButtonVariant.SUBTLE}
          className={styles.tutorial__skip}
          onClick={onTutorialSkip}
        >
          {skipLabel}
        </SketchButton>
      )}
      <SketchButton
        id={TUTORIAL_NEXT_BUTTON_ID}
        ref={proceedRef}
        variant={proceedVariant}
        className={styles.tutorial__next}
        disabled={!state.canProceed}
        onClick={() => {
          if (state.canProceed) {
            onTutorialProceed();
          }
        }}
      >
        {proceedLabel}
      </SketchButton>
    </div>
  );
}

/** Builds BEM class names for the outer tutorial chrome section. */
function buildTutorialChromeClass(shown: boolean): string {
  return shown
    ? styles.tutorial
    : `${styles.tutorial} ${styles['tutorial--hidden']}`;
}

/** Reads Redux visibility, modal coverage, focus, and locale for tutorial UI. */
function useTutorialChromeState() {
  const visible = useSelector(selectTutorialVisible);
  const state = useSelector(selectTutorialState);
  const covered = useSelector(selectTutorialCovered);
  const inert = useSelector(selectTutorialInert);
  const focusToken = useSelector(selectTutorialFocusToken);
  const locale = useSelector(selectLocale);
  const shown = visible && state !== null;
  const chromeMessages: TutorialChromeMessages =
    getMessages(locale).tutorial.chrome;
  return { state, shown, covered, inert, focusToken, locale, chromeMessages };
}

/**
 * Renders the responsive interactive tutorial header/sidebar in `GameHud`'s
 * exact `.game--playing` flex sibling slot outside `#stage`.
 */
export function TutorialChrome(): ReactElement {
  const { state, shown, covered, inert, focusToken, locale, chromeMessages } =
    useTutorialChromeState();
  const copy = useMemo(
    () => (state !== null ? projectTutorialCopy(state, locale) : null),
    [state, locale],
  );
  const chromeRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const proceedRef = useRef<HTMLButtonElement>(null);

  useTutorialFocus({
    visible: shown,
    inert,
    state,
    focusToken,
    headingRef,
    proceedRef,
  });

  return (
    <section
      id={TUTORIAL_CHROME_ELEMENT_ID}
      ref={chromeRef}
      className={buildTutorialChromeClass(shown)}
      aria-labelledby={state !== null ? TUTORIAL_TITLE_ELEMENT_ID : undefined}
      aria-label={state === null ? chromeMessages.regionAriaLabel : undefined}
      hidden={!shown}
      inert={inert}
      aria-hidden={covered || undefined}
    >
      {state !== null && copy !== null && (
        <div className={styles.tutorial__inner}>
          <TutorialHeader
            state={state}
            title={copy.title}
            progressLabel={chromeMessages.formatProgressAriaLabel({
              boardNumber: state.boardNumber,
              totalBoards: state.totalBoards,
            })}
            headingRef={headingRef}
          />
          <TutorialCopy
            state={state}
            copy={copy}
            instructionsAriaLabel={chromeMessages.instructionsAriaLabel}
            chromeRef={chromeRef}
          />
          <TutorialActions
            state={state}
            skipLabel={chromeMessages.skipButton}
            proceedLabel={copy.proceedLabel}
            proceedRef={proceedRef}
          />
        </div>
      )}
    </section>
  );
}
