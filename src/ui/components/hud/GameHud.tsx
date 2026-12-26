/**
 * React Game HUD component rendering the live `SCORE: <N>` readout and
 * hand-drawn Board Guide (`?`), Main Menu, and Restart icon buttons
 * (`src/ui/components/hud/`).
 */
import type { ReactElement, ReactNode, RefObject } from 'react';
import { useDispatch, useSelector } from 'react-redux';

import {
  HUD_ELEMENT_ID,
  HUD_HINT_BUTTON_ID,
  HUD_MENU_BUTTON_ID,
  HUD_RELOAD_BUTTON_ID,
  HUD_SCORE_ELEMENT_ID,
} from 'src/domIds';
import {
  selectHudCovered,
  selectHudInert,
  selectHudScore,
  selectHudVisible,
  type UiDispatch,
  uiIntentActions,
} from 'src/ui/state';

import { SketchButton, SketchButtonVariant } from '../button';
import { HintIcon } from '../hintIcon';
import { MenuIcon } from '../menuIcon';
import { ReloadIcon } from '../reloadIcon';
import styles from './GameHud.module.css';

/** Props accepted by the live `GameHud` component. */
export interface GameHudProps {
  /** Optional ref attached to the Board Guide button for return focus. */
  readonly hintButtonRef?: RefObject<HTMLButtonElement | null>;
}

interface HudIconButtonProps {
  readonly id: string;
  readonly label: string;
  readonly title?: string;
  readonly buttonRef?: RefObject<HTMLButtonElement | null>;
  readonly onClick: () => void;
  readonly children: ReactNode;
}

/** Renders one circular hand-drawn HUD icon button with accessible labels. */
function HudIconButton({
  id,
  label,
  title = label,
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
      title={title}
      onClick={onClick}
    >
      {children}
    </SketchButton>
  );
}

/** Renders the Board Guide, Main Menu, divider, and Restart HUD controls. */
function HudActions({ hintButtonRef }: GameHudProps) {
  const dispatch = useDispatch<UiDispatch>();
  return (
    <div className={styles.hud__actions}>
      <HudIconButton
        id={HUD_HINT_BUTTON_ID}
        label="Open board guide"
        title="Board guide"
        buttonRef={hintButtonRef}
        onClick={() => {
          dispatch(uiIntentActions.openHintRequested());
        }}
      >
        <HintIcon />
      </HudIconButton>
      <HudIconButton
        id={HUD_MENU_BUTTON_ID}
        label="Open main menu"
        onClick={() => {
          dispatch(uiIntentActions.openMenuRequested());
        }}
      >
        <MenuIcon />
      </HudIconButton>
      <span className={styles.hud__separator} aria-hidden="true" />
      <HudIconButton
        id={HUD_RELOAD_BUTTON_ID}
        label="Restart game"
        onClick={() => {
          dispatch(uiIntentActions.reloadGameRequested());
        }}
      >
        <ReloadIcon />
      </HudIconButton>
    </div>
  );
}

/** Renders the live score readout and Board Guide, Menu, and Restart buttons. */
export function GameHud({ hintButtonRef }: GameHudProps = {}): ReactElement {
  const visible = useSelector(selectHudVisible);
  const score = useSelector(selectHudScore);
  const inert = useSelector(selectHudInert);
  const covered = useSelector(selectHudCovered);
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
      <div className={styles.hud__score} aria-live="polite" aria-atomic="true">
        <span className={styles['hud__score-label']}>Score:</span>
        <span
          id={HUD_SCORE_ELEMENT_ID}
          className={styles['hud__score-value']}
          title={String(score)}
        >
          {score}
        </span>
      </div>
      <HudActions hintButtonRef={hintButtonRef} />
    </header>
  );
}
