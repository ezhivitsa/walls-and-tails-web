/**
 * React Main Menu screen (`New Game`, `Continue Game`, `Leaderboard`, and
 * in-flow `How to Play` and Settings utility row) (`src/ui/components/menu/`).
 */
import { type RefObject, useEffect, useRef } from 'react';
import { useSelector } from 'react-redux';

import {
  MAIN_MENU_ELEMENT_ID,
  MENU_CONTINUE_BUTTON_ID,
  MENU_HOW_TO_PLAY_BUTTON_ID,
  MENU_LEADERBOARD_BUTTON_ID,
  MENU_NEW_GAME_BUTTON_ID,
  MENU_SETTINGS_BUTTON_ID,
} from 'src/domIds';
import { getMessages, type MenuMessages } from 'src/i18n';
import { useUiCallbacks } from 'src/ui/context';
import {
  selectCanContinue,
  selectLocale,
  selectMenuCovered,
  selectMenuFocusToken,
  selectMenuInert,
  selectMenuVisible,
} from 'src/ui/state';

import { SketchButton, SketchButtonVariant } from '../button';
import { SettingsIcon } from '../icons';
import { MenuEmblem } from '../menuEmblem';
import styles from './mainMenu.module.css';

/** Props accepted by the `MainMenu` screen overlay. */
export interface MainMenuProps {
  /** Optional ref attached to `#menu-new-game` for modal return focus. */
  readonly newGameButtonRef?: RefObject<HTMLButtonElement | null>;
}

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
  readonly label: string;
  readonly buttonRef: RefObject<HTMLButtonElement | null>;
}

interface MenuActionsProps {
  readonly canContinue: boolean;
  readonly messages: MenuMessages;
  readonly newGameRef: RefObject<HTMLButtonElement | null>;
  readonly continueRef: RefObject<HTMLButtonElement | null>;
}

interface MenuUtilityProps {
  readonly messages: MenuMessages;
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

/** Renders the Continue Game button with disabled guard and primary emphasis. */
function ContinueMenuButton({
  canContinue,
  label,
  buttonRef,
}: ContinueButtonProps) {
  const { onContinueGame } = useUiCallbacks();
  return (
    <SketchButton
      id={MENU_CONTINUE_BUTTON_ID}
      ref={buttonRef}
      variant={
        canContinue ? SketchButtonVariant.PRIMARY : SketchButtonVariant.DEFAULT
      }
      className={styles.menu__button}
      disabled={!canContinue}
      onClick={() => {
        if (canContinue) {
          onContinueGame();
        }
      }}
    >
      {label}
    </SketchButton>
  );
}

/** Renders the in-flow utility row pairing `How to Play` and Settings. */
function MenuUtility({ messages }: MenuUtilityProps) {
  const { onOpenTutorial, onOpenSettings } = useUiCallbacks();
  return (
    <div className={styles.menu__utility}>
      <SketchButton
        id={MENU_HOW_TO_PLAY_BUTTON_ID}
        variant={SketchButtonVariant.SUBTLE}
        className={styles['menu__subtle-button']}
        onClick={onOpenTutorial}
      >
        {messages.howToPlay}
      </SketchButton>
      <SketchButton
        id={MENU_SETTINGS_BUTTON_ID}
        variant={SketchButtonVariant.ICON}
        className={styles['menu__settings-button']}
        aria-label={messages.settings}
        title={messages.settings}
        onClick={onOpenSettings}
      >
        <SettingsIcon />
      </SketchButton>
    </div>
  );
}

/** Renders the primary navigation buttons inside the Main Menu panel. */
function MenuActions({
  canContinue,
  messages,
  newGameRef,
  continueRef,
}: MenuActionsProps) {
  const { onNewGame, onOpenLeaderboard } = useUiCallbacks();
  return (
    <nav
      className={styles.menu__actions}
      aria-label={messages.actionsAriaLabel}
    >
      <SketchButton
        id={MENU_NEW_GAME_BUTTON_ID}
        ref={newGameRef}
        variant={
          canContinue
            ? SketchButtonVariant.DEFAULT
            : SketchButtonVariant.PRIMARY
        }
        className={styles.menu__button}
        onClick={onNewGame}
      >
        {messages.newGame}
      </SketchButton>
      <ContinueMenuButton
        canContinue={canContinue}
        label={messages.continueGame}
        buttonRef={continueRef}
      />
      <SketchButton
        id={MENU_LEADERBOARD_BUTTON_ID}
        className={styles.menu__button}
        onClick={onOpenLeaderboard}
      >
        {messages.leaderboard}
      </SketchButton>
    </nav>
  );
}

/** Renders the hand-drawn emblem, game title, and localized subtitle header. */
function MenuBrand({ messages }: { readonly messages: MenuMessages }) {
  return (
    <div className={styles.menu__brand}>
      <MenuEmblem />
      <h1 className={styles.menu__title}>{messages.brandTitle}</h1>
      <p className={styles.menu__subtitle}>{messages.subtitle}</p>
    </div>
  );
}

/** Builds BEM class names for the outer Main Menu overlay section. */
function buildMenuClass(visible: boolean): string {
  return visible ? styles.menu : `${styles.menu} ${styles['menu--hidden']}`;
}

/** Renders the hand-drawn notebook Main Menu overlay. */
export function MainMenu({ newGameButtonRef }: MainMenuProps = {}) {
  const visible = useSelector(selectMenuVisible);
  const canContinue = useSelector(selectCanContinue);
  const covered = useSelector(selectMenuCovered);
  const inert = useSelector(selectMenuInert);
  const focusToken = useSelector(selectMenuFocusToken);
  const locale = useSelector(selectLocale);
  const { menu } = getMessages(locale);
  const localNewGameRef = useRef<HTMLButtonElement>(null);
  const newGameRef = newGameButtonRef ?? localNewGameRef;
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
      aria-label={menu.sectionAriaLabel}
      hidden={!visible}
      inert={inert}
      aria-hidden={covered || undefined}
    >
      <div className={styles.menu__panel}>
        <MenuBrand messages={menu} />
        <div className={styles.menu__controls}>
          <MenuActions
            canContinue={canContinue}
            messages={menu}
            newGameRef={newGameRef}
            continueRef={continueRef}
          />
          <MenuUtility messages={menu} />
        </div>
      </div>
    </section>
  );
}
