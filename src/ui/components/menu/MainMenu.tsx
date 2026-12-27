/**
 * React Main Menu screen (`New Game`, `Continue Game`, `Leaderboard`, and
 * in-flow `How to Play` + Sound utility row) (`src/ui/components/menu/`).
 */
import { type RefObject, useEffect, useRef } from 'react';
import { useSelector } from 'react-redux';

import {
  MAIN_MENU_ELEMENT_ID,
  MENU_CONTINUE_BUTTON_ID,
  MENU_HOW_TO_PLAY_BUTTON_ID,
  MENU_LEADERBOARD_BUTTON_ID,
  MENU_NEW_GAME_BUTTON_ID,
  MENU_SOUND_BUTTON_ID,
} from 'src/domIds';
import { useUiCallbacks } from 'src/ui/context';
import {
  selectCanContinue,
  selectMenuCovered,
  selectMenuFocusToken,
  selectMenuInert,
  selectMenuVisible,
  selectSoundEnabled,
} from 'src/ui/state';

import { SketchButton, SketchButtonVariant } from '../button';
import { MenuEmblem } from '../menuEmblem';
import { SOUND_TOGGLE_LABEL, SoundIcon } from '../soundIcon';
import styles from './MainMenu.module.css';

interface MenuFocusOptions {
  readonly visible: boolean;
  readonly inert: boolean;
  readonly canContinue: boolean;
  readonly focusToken: number;
  readonly continueRef: RefObject<HTMLButtonElement | null>;
  readonly newGameRef: RefObject<HTMLButtonElement | null>;
}

interface ContinueButtonProps {
  readonly canContinue: boolean;
  readonly buttonRef: RefObject<HTMLButtonElement | null>;
}

interface MenuActionsProps {
  readonly canContinue: boolean;
  readonly newGameRef: RefObject<HTMLButtonElement | null>;
  readonly continueRef: RefObject<HTMLButtonElement | null>;
}

/** Focuses Continue when enabled (else New Game) once the menu is non-inert. */
function useMenuFocus(options: MenuFocusOptions): void {
  const { visible, inert, canContinue, focusToken, continueRef, newGameRef } =
    options;
  const lastFocusTokenRef = useRef(0);

  useEffect(() => {
    if (focusToken <= lastFocusTokenRef.current || !visible || inert) {
      return;
    }
    lastFocusTokenRef.current = focusToken;
    if (canContinue) {
      continueRef.current?.focus();
    } else {
      newGameRef.current?.focus();
    }
  }, [focusToken, visible, inert, canContinue, continueRef, newGameRef]);
}

/** Renders the Continue Game button with disabled guard. */
function ContinueMenuButton({ canContinue, buttonRef }: ContinueButtonProps) {
  const { onContinueGame } = useUiCallbacks();
  return (
    <SketchButton
      id={MENU_CONTINUE_BUTTON_ID}
      ref={buttonRef}
      className={styles.menu__button}
      disabled={!canContinue}
      onClick={() => {
        if (canContinue) {
          onContinueGame();
        }
      }}
    >
      Continue Game
    </SketchButton>
  );
}

/** Renders the in-flow utility row pairing `How to Play` with Sound toggle. */
function MenuUtility() {
  const { onOpenTutorial, onToggleSound } = useUiCallbacks();
  const soundEnabled = useSelector(selectSoundEnabled);
  return (
    <div className={styles.menu__utility}>
      <SketchButton
        id={MENU_HOW_TO_PLAY_BUTTON_ID}
        variant={SketchButtonVariant.SUBTLE}
        className={styles['menu__subtle-button']}
        onClick={onOpenTutorial}
      >
        How to Play
      </SketchButton>
      <SketchButton
        id={MENU_SOUND_BUTTON_ID}
        variant={SketchButtonVariant.ICON}
        className={styles['menu__sound-button']}
        aria-label={SOUND_TOGGLE_LABEL}
        aria-pressed={soundEnabled}
        title={SOUND_TOGGLE_LABEL}
        onClick={onToggleSound}
      >
        <SoundIcon enabled={soundEnabled} />
      </SketchButton>
    </div>
  );
}

/** Renders the primary navigation buttons inside the Main Menu panel. */
function MenuActions({
  canContinue,
  newGameRef,
  continueRef,
}: MenuActionsProps) {
  const { onNewGame, onOpenLeaderboard } = useUiCallbacks();
  return (
    <nav className={styles.menu__actions} aria-label="Primary actions">
      <SketchButton
        id={MENU_NEW_GAME_BUTTON_ID}
        ref={newGameRef}
        variant={SketchButtonVariant.PRIMARY}
        className={styles.menu__button}
        onClick={onNewGame}
      >
        New Game
      </SketchButton>
      <ContinueMenuButton canContinue={canContinue} buttonRef={continueRef} />
      <SketchButton
        id={MENU_LEADERBOARD_BUTTON_ID}
        className={styles.menu__button}
        onClick={onOpenLeaderboard}
      >
        Leaderboard
      </SketchButton>
    </nav>
  );
}

/** Renders the hand-drawn emblem, game title, and subtitle header. */
function MenuBrand() {
  return (
    <div className={styles.menu__brand}>
      <MenuEmblem />
      <h1 className={styles.menu__title}>Walls and Tails</h1>
      <p className={styles.menu__subtitle}>6&times;6 Torus Puzzle</p>
    </div>
  );
}

/** Builds BEM class names for the outer Main Menu overlay section. */
function buildMenuClass(visible: boolean): string {
  return visible ? styles.menu : `${styles.menu} ${styles['menu--hidden']}`;
}

/** Renders the hand-drawn notebook Main Menu overlay. */
export function MainMenu() {
  const visible = useSelector(selectMenuVisible);
  const canContinue = useSelector(selectCanContinue);
  const covered = useSelector(selectMenuCovered);
  const inert = useSelector(selectMenuInert);
  const focusToken = useSelector(selectMenuFocusToken);
  const newGameRef = useRef<HTMLButtonElement>(null);
  const continueRef = useRef<HTMLButtonElement>(null);

  useMenuFocus({
    visible,
    inert,
    canContinue,
    focusToken,
    continueRef,
    newGameRef,
  });

  return (
    <section
      id={MAIN_MENU_ELEMENT_ID}
      className={buildMenuClass(visible)}
      aria-label="Main menu"
      hidden={!visible}
      inert={inert}
      aria-hidden={covered || undefined}
    >
      <div className={styles.menu__panel}>
        <MenuBrand />
        <div className={styles.menu__controls}>
          <MenuActions
            canContinue={canContinue}
            newGameRef={newGameRef}
            continueRef={continueRef}
          />
          <MenuUtility />
        </div>
      </div>
    </section>
  );
}
