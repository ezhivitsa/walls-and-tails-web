/**
 * React Main Menu screen (`New Game`, `Continue Game`, `Leaderboard`)
 * (`src/ui/components/menu/`).
 */
import { type RefObject, useEffect, useRef } from 'react';

import {
  MAIN_MENU_ELEMENT_ID,
  MENU_CONTINUE_BUTTON_ID,
  MENU_LEADERBOARD_BUTTON_ID,
  MENU_NEW_GAME_BUTTON_ID,
} from 'src/domIds';

import { SketchButton, SketchButtonVariant } from '../button';
import { MenuEmblem } from '../menuEmblem';
import styles from './MainMenu.module.css';

/** Props controlling the Main Menu overlay and primary keyboard focus. */
export interface MainMenuProps {
  readonly visible: boolean;
  readonly canContinue: boolean;
  readonly busy: boolean;
  readonly focusToken: number;
  readonly onNewGame: () => void;
  readonly onContinueGame: () => void;
  readonly onOpenLeaderboard: () => void;
}

interface MenuFocusOptions {
  readonly visible: boolean;
  readonly busy: boolean;
  readonly canContinue: boolean;
  readonly focusToken: number;
  readonly continueRef: RefObject<HTMLButtonElement | null>;
  readonly newGameRef: RefObject<HTMLButtonElement | null>;
}

interface ContinueButtonProps {
  readonly canContinue: boolean;
  readonly buttonRef: RefObject<HTMLButtonElement | null>;
  readonly onContinueGame: () => void;
}

interface MenuActionsProps {
  readonly canContinue: boolean;
  readonly newGameRef: RefObject<HTMLButtonElement | null>;
  readonly continueRef: RefObject<HTMLButtonElement | null>;
  readonly onNewGame: () => void;
  readonly onContinueGame: () => void;
  readonly onOpenLeaderboard: () => void;
}

/** Focuses Continue when enabled (else New Game) once the menu is non-inert. */
function useMenuFocus(options: MenuFocusOptions): void {
  const { visible, busy, canContinue, focusToken, continueRef, newGameRef } =
    options;
  const lastFocusTokenRef = useRef(0);

  useEffect(() => {
    if (focusToken <= lastFocusTokenRef.current || !visible || busy) {
      return;
    }
    lastFocusTokenRef.current = focusToken;
    if (canContinue) {
      continueRef.current?.focus();
    } else {
      newGameRef.current?.focus();
    }
  }, [focusToken, visible, busy, canContinue, continueRef, newGameRef]);
}

/** Renders the Continue Game button with disabled styling and guard. */
function ContinueMenuButton({
  canContinue,
  buttonRef,
  onContinueGame,
}: ContinueButtonProps) {
  const className = canContinue
    ? styles.menu__button
    : `${styles.menu__button} ${styles['menu__button--disabled']}`;
  return (
    <SketchButton
      id={MENU_CONTINUE_BUTTON_ID}
      ref={buttonRef}
      className={className}
      disabled={!canContinue}
      aria-disabled={!canContinue || undefined}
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

/** Renders the primary navigation buttons inside the Main Menu panel. */
function MenuActions({
  canContinue,
  newGameRef,
  continueRef,
  onNewGame,
  onContinueGame,
  onOpenLeaderboard,
}: MenuActionsProps) {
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
      <ContinueMenuButton
        canContinue={canContinue}
        buttonRef={continueRef}
        onContinueGame={onContinueGame}
      />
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

/** Renders the hand-drawn notebook Main Menu overlay. */
export function MainMenu(props: MainMenuProps) {
  const { visible, canContinue, busy, focusToken } = props;
  const newGameRef = useRef<HTMLButtonElement>(null);
  const continueRef = useRef<HTMLButtonElement>(null);

  useMenuFocus({
    visible,
    busy,
    canContinue,
    focusToken,
    continueRef,
    newGameRef,
  });

  const menuClass = visible
    ? styles.menu
    : `${styles.menu} ${styles['menu--hidden']}`;

  return (
    <section
      id={MAIN_MENU_ELEMENT_ID}
      className={menuClass}
      aria-label="Main Menu"
      hidden={!visible}
      inert={busy}
    >
      <div className={styles.menu__panel}>
        <MenuBrand />
        <MenuActions
          canContinue={canContinue}
          newGameRef={newGameRef}
          continueRef={continueRef}
          onNewGame={props.onNewGame}
          onContinueGame={props.onContinueGame}
          onOpenLeaderboard={props.onOpenLeaderboard}
        />
      </div>
    </section>
  );
}
