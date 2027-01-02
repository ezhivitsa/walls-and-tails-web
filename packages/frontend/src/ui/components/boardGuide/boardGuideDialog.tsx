/**
 * React modal Board Guide `<dialog>` component explaining the current step
 * phase, active target pickup, wrap-around behavior, and 4-glyph legend
 * without suggesting moves (`src/ui/components/boardGuide/`).
 */
import { type ReactElement, type RefObject, useMemo, useRef } from 'react';
import { useSelector } from 'react-redux';

import { StepPhase } from '@walls-and-tails/shared/game';

import {
  BOARD_GUIDE_CLOSE_BUTTON_ID,
  BOARD_GUIDE_ELEMENT_ID,
  BOARD_GUIDE_HEADING_ID,
} from 'src/domIds';
import { type BoardGuideMessages, getMessages } from 'src/i18n';
import { useUiCallbacks } from 'src/ui/context';
import {
  selectBoardGuideSoundAnnouncement,
  selectBusy,
  selectHintContext,
  selectHintVisible,
  selectLocale,
} from 'src/ui/state';
import {
  type ActiveTargetHint,
  type BoardHintViewModel,
  formatSoundAnnouncement,
  projectBoardHint,
  type StepPhaseHint,
  type TargetLegendEntry,
  type WrapReminderHint,
} from 'src/ui/utils';

import { SketchButton, SketchButtonVariant } from '../button';
import { SketchDialog } from '../dialog';
import { TargetGlyphIcon } from '../targetGlyphIcon';
import styles from './boardGuideDialog.module.css';

/** Props accepted by the contextual `BoardGuideDialog` modal. */
export interface BoardGuideDialogProps {
  /** Optional trigger ref focused when closing back to active play. */
  readonly returnFocusRef?: RefObject<HTMLButtonElement | null>;
}

const SECTION_BASE_CLASS = styles['board-guide__section'];
const TARGET_SECTION_CLASS = `${SECTION_BASE_CLASS} ${styles['board-guide__section--target']}`;
const WRAP_HIGHLIGHT_CLASS = `${SECTION_BASE_CLASS} ${styles['board-guide__section--wrap-highlight']}`;

const STEP_PHASE_MODIFIER: Readonly<Record<StepPhase, string>> = {
  [StepPhase.RESET]: styles['board-guide__section--reset'],
  [StepPhase.CAPTURE]: styles['board-guide__section--capture'],
  [StepPhase.COUNTDOWN]: styles['board-guide__section--countdown'],
};

/** Renders the contextual countdown/capture/reset rule callout. */
function StepPhaseSection({
  stepPhase,
  eyebrow,
}: {
  readonly stepPhase: StepPhaseHint;
  readonly eyebrow: string;
}) {
  const sectionClass = `${SECTION_BASE_CLASS} ${STEP_PHASE_MODIFIER[stepPhase.kind]}`;
  return (
    <section className={sectionClass}>
      <p className={styles['board-guide__eyebrow']}>{eyebrow}</p>
      <h3 className={styles['board-guide__section-title']}>
        {stepPhase.title}
      </h3>
      <p className={styles['board-guide__description']}>
        {stepPhase.description}
      </p>
    </section>
  );
}

/** Renders the active green target glyph and board-adjusted pickup effect. */
function ActiveTargetSection({
  activeTarget,
  eyebrow,
}: {
  readonly activeTarget: ActiveTargetHint;
  readonly eyebrow: string;
}) {
  return (
    <section className={TARGET_SECTION_CLASS}>
      <div className={styles['board-guide__target-header']}>
        <TargetGlyphIcon
          targetType={activeTarget.targetType}
          className={styles['board-guide__target-icon']}
        />
        <div className={styles['board-guide__target-meta']}>
          <p className={styles['board-guide__eyebrow']}>{eyebrow}</p>
          <div className={styles['board-guide__target-title-row']}>
            <h3 className={styles['board-guide__section-title']}>
              {activeTarget.title}
            </h3>
            <span className={styles['board-guide__chip']}>
              {activeTarget.effectSummary}
            </span>
          </div>
        </div>
      </div>
      <p className={styles['board-guide__description']}>
        {activeTarget.description}
      </p>
    </section>
  );
}

/** Renders the outer-edge torus wrap-around reminder. */
function WrapReminderSection({
  wrapReminder,
  eyebrow,
}: {
  readonly wrapReminder: WrapReminderHint;
  readonly eyebrow: string;
}) {
  const sectionClass = wrapReminder.highlightsWrapWalls
    ? WRAP_HIGHLIGHT_CLASS
    : SECTION_BASE_CLASS;
  return (
    <section className={sectionClass}>
      <p className={styles['board-guide__eyebrow']}>{eyebrow}</p>
      <h3 className={styles['board-guide__section-title']}>
        {wrapReminder.title}
      </h3>
      <p className={styles['board-guide__description']}>
        {wrapReminder.description}
      </p>
    </section>
  );
}

/** Renders the compact 4-glyph target pickup reference legend. */
function TargetLegendSection({
  legend,
  eyebrow,
}: {
  readonly legend: readonly TargetLegendEntry[];
  readonly eyebrow: string;
}) {
  return (
    <section className={styles['board-guide__legend']}>
      <h3 className={styles['board-guide__eyebrow']}>{eyebrow}</h3>
      <ul className={styles['board-guide__legend-list']}>
        {legend.map((entry) => (
          <li
            key={entry.targetType}
            className={styles['board-guide__legend-item']}
          >
            <TargetGlyphIcon
              targetType={entry.targetType}
              className={styles['board-guide__legend-icon']}
            />
            <span className={styles['board-guide__legend-label']}>
              {entry.label}
            </span>
            <span className={styles['board-guide__legend-effect']}>
              {entry.effectSummary}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Renders the responsive two-group body of the Board Guide modal. */
function BoardGuideBody({
  viewModel,
  messages,
}: {
  readonly viewModel: BoardHintViewModel;
  readonly messages: BoardGuideMessages;
}) {
  return (
    <div
      className={styles['board-guide__body']}
      tabIndex={0}
      role="region"
      aria-label={messages.bodyAriaLabel}
    >
      <div className={styles['board-guide__column']}>
        <StepPhaseSection
          stepPhase={viewModel.stepPhase}
          eyebrow={messages.currentStepEyebrow}
        />
        {viewModel.activeTarget !== null && (
          <ActiveTargetSection
            activeTarget={viewModel.activeTarget}
            eyebrow={messages.activeTargetEyebrow}
          />
        )}
      </div>
      <div className={styles['board-guide__column']}>
        <WrapReminderSection
          wrapReminder={viewModel.wrapReminder}
          eyebrow={messages.boardEdgesEyebrow}
        />
        <TargetLegendSection
          legend={viewModel.legend}
          eyebrow={messages.targetGlyphsEyebrow}
        />
      </div>
    </div>
  );
}

/** Renders the persistent accessible title header for `BoardGuideDialog`. */
function BoardGuideHeader({ title }: { readonly title: string }) {
  return (
    <div className={styles['board-guide__header']}>
      <h2 id={BOARD_GUIDE_HEADING_ID} className={styles['board-guide__title']}>
        {title}
      </h2>
    </div>
  );
}

interface BoardGuideFooterProps {
  readonly closeRef: RefObject<HTMLButtonElement | null>;
  readonly closeLabel: string;
  readonly onClose: () => void;
}

/** Renders the single primary Close button footer inside `BoardGuideDialog`. */
function BoardGuideFooter({
  closeRef,
  closeLabel,
  onClose,
}: BoardGuideFooterProps) {
  return (
    <div className={styles['board-guide__footer']}>
      <SketchButton
        id={BOARD_GUIDE_CLOSE_BUTTON_ID}
        ref={closeRef}
        variant={SketchButtonVariant.PRIMARY}
        className={styles['board-guide__close']}
        onClick={onClose}
      >
        {closeLabel}
      </SketchButton>
    </div>
  );
}

/** Renders the contextual Board Guide modal dialog over the paused board. */
export function BoardGuideDialog({
  returnFocusRef,
}: BoardGuideDialogProps): ReactElement {
  const visible = useSelector(selectHintVisible);
  const context = useSelector(selectHintContext);
  const busy = useSelector(selectBusy);
  const locale = useSelector(selectLocale);
  const { boardGuide } = getMessages(locale);
  const soundAnnouncement = formatSoundAnnouncement(
    useSelector(selectBoardGuideSoundAnnouncement),
    locale,
  );
  const { onCloseHint } = useUiCallbacks();
  const closeRef = useRef<HTMLButtonElement>(null);

  const viewModel = useMemo(
    () => (context !== null ? projectBoardHint(context, locale) : null),
    [context, locale],
  );

  return (
    <SketchDialog
      open={visible && viewModel !== null}
      id={BOARD_GUIDE_ELEMENT_ID}
      ariaLabelledBy={BOARD_GUIDE_HEADING_ID}
      inert={busy}
      cardClassName={styles['board-guide__card']}
      initialFocusRef={closeRef}
      returnFocusRef={returnFocusRef}
      restoreFocusOnClose
      onCancel={onCloseHint}
      statusAnnouncement={soundAnnouncement}
    >
      <BoardGuideHeader title={boardGuide.title} />
      {viewModel !== null && (
        <BoardGuideBody viewModel={viewModel} messages={boardGuide} />
      )}
      <BoardGuideFooter
        closeRef={closeRef}
        closeLabel={boardGuide.closeButton}
        onClose={onCloseHint}
      />
    </SketchDialog>
  );
}
