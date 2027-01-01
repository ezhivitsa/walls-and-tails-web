/**
 * React Game HUD component rendering the live `SCORE: <N>` readout and
 * hand-drawn Sound, Board Guide (`?`), Main Menu, and Restart icon buttons
 * (`src/ui/components/hud/`).
 */
import type { ReactElement, ReactNode, RefObject } from 'react';
import { useSelector } from 'react-redux';

import {
  HUD_ELEMENT_ID,
  HUD_HINT_BUTTON_ID,
  HUD_MENU_BUTTON_ID,
  HUD_RELOAD_BUTTON_ID,
  HUD_SCORE_ELEMENT_ID,
  HUD_SOUND_BUTTON_ID,
  HUD_STREAK_ELEMENT_ID,
} from 'src/domIds';
import { getMessages, type HudMessages } from 'src/i18n';
import { useUiCallbacks } from 'src/ui/context';
import {
  selectHudCovered,
  selectHudInert,
  selectHudScore,
  selectHudStreak,
  selectHudVisible,
  selectLocale,
  selectSoundEnabled,
} from 'src/ui/state';
import { formatHudStreak } from 'src/ui/utils';

import { SketchButton, SketchButtonVariant } from '../button';
import { HintIcon, MenuIcon, ReloadIcon, SoundIcon } from '../icons';
import styles from './gameHud.module.css';

/** Props accepted by the live `GameHud` component. */
export interface GameHudProps {
  /** Optional ref attached to the Board Guide button for return focus. */
  readonly hintButtonRef?: RefObject<HTMLButtonElement | null>;
}

interface HudIconButtonProps {
  readonly id: string;
  readonly label: string;
  readonly title?: string;
  readonly pressed?: boolean;
  readonly buttonRef?: RefObject<HTMLButtonElement | null>;
  readonly onClick: () => void;
  readonly children: ReactNode;
}

interface HudActionsProps {
  readonly hintButtonRef?: RefObject<HTMLButtonElement | null>;
  readonly messages: HudMessages;
  readonly soundToggleLabel: string;
}

/** Renders one circular hand-drawn HUD icon button with accessible labels. */
function HudIconButton({
  id,
  label,
  title = label,
  pressed,
  buttonRef,
  onClick,
  children,
}: HudIconButtonProps) {
  return (
    <SketchButton
      id={id}
      ref={buttonRef}
      variant={SketchButtonVariant.ICON}
      className={styles.hud__button}
      aria-label={label}
      aria-pressed={pressed}
      title={title}
      onClick={onClick}
    >
      {children}
    </SketchButton>
  );
}

/** Renders the circular HUD Sound toggle button bound to `soundEnabled`. */
function HudSoundButton({ label }: { readonly label: string }) {
  const { onToggleSound } = useUiCallbacks();
  const soundEnabled = useSelector(selectSoundEnabled);
  return (
    <HudIconButton
      id={HUD_SOUND_BUTTON_ID}
      label={label}
      pressed={soundEnabled}
      onClick={onToggleSound}
    >
      <SoundIcon enabled={soundEnabled} />
    </HudIconButton>
  );
}

/** Renders the Sound, Board Guide, Main Menu, divider, and Restart controls. */
function HudActions({
  hintButtonRef,
  messages,
  soundToggleLabel,
}: HudActionsProps) {
  const { onOpenHint, onOpenMenu, onReloadGame } = useUiCallbacks();
  return (
    <div className={styles.hud__actions}>
      <HudSoundButton label={soundToggleLabel} />
      <HudIconButton
        id={HUD_HINT_BUTTON_ID}
        label={messages.openBoardGuideLabel}
        title={messages.boardGuideTitle}
        buttonRef={hintButtonRef}
        onClick={onOpenHint}
      >
        <HintIcon />
      </HudIconButton>
      <HudIconButton
        id={HUD_MENU_BUTTON_ID}
        label={messages.openMainMenuLabel}
        onClick={onOpenMenu}
      >
        <MenuIcon />
      </HudIconButton>
      <span className={styles.hud__separator} aria-hidden="true" />
      <HudIconButton
        id={HUD_RELOAD_BUTTON_ID}
        label={messages.restartGameLabel}
        onClick={onReloadGame}
      >
        <ReloadIcon />
      </HudIconButton>
    </div>
  );
}

/** Renders the live atomic score region alongside its reserved streak badge. */
function HudReadout({ messages }: { readonly messages: HudMessages }) {
  const score = useSelector(selectHudScore);
  const streak = useSelector(selectHudStreak);
  const streakLabel = formatHudStreak(streak);
  const streakVisible = streakLabel.length > 0;
  const streakClass = streakVisible
    ? styles.hud__streak
    : `${styles.hud__streak} ${styles['hud__streak--hidden']}`;

  return (
    <div className={styles.hud__readout}>
      <div className={styles.hud__score} aria-live="polite" aria-atomic="true">
        <span className={styles['hud__score-label']}>
          {messages.scoreLabel}
        </span>
        <span
          id={HUD_SCORE_ELEMENT_ID}
          className={styles['hud__score-value']}
          title={String(score)}
        >
          {score}
        </span>
      </div>
      <span
        id={HUD_STREAK_ELEMENT_ID}
        className={streakClass}
        role={streakVisible ? 'img' : undefined}
        aria-hidden={!streakVisible || undefined}
        aria-label={
          streakVisible ? messages.formatStreakAriaLabel(streak) : undefined
        }
      >
        <span className={styles['hud__streak-text']}>{streakLabel}</span>
      </span>
    </div>
  );
}

/** Renders the live score readout and Sound, Guide, Menu, Restart buttons. */
export function GameHud({ hintButtonRef }: GameHudProps = {}): ReactElement {
  const visible = useSelector(selectHudVisible);
  const inert = useSelector(selectHudInert);
  const covered = useSelector(selectHudCovered);
  const locale = useSelector(selectLocale);
  const { hud, sound } = getMessages(locale);
  const hudClass = visible
    ? styles.hud
    : `${styles.hud} ${styles['hud--hidden']}`;

  return (
    <header
      id={HUD_ELEMENT_ID}
      className={hudClass}
      hidden={!visible}
      inert={inert}
      aria-hidden={covered || undefined}
    >
      <HudReadout messages={hud} />
      <HudActions
        hintButtonRef={hintButtonRef}
        messages={hud}
        soundToggleLabel={sound.toggleLabel}
      />
    </header>
  );
}
