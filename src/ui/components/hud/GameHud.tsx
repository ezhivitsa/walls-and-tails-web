/**
 * React Game HUD component rendering the live `SCORE: <N>` readout and
 * hand-drawn Restart and Main Menu buttons (`src/ui/components/hud/`).
 */
import { useDispatch, useSelector } from 'react-redux';

import {
  HUD_ELEMENT_ID,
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
import { MenuIcon } from '../menuIcon';
import { ReloadIcon } from '../reloadIcon';
import styles from './GameHud.module.css';

/** Renders the circular Restart and Main Menu icon buttons inside the HUD. */
function HudActions() {
  const dispatch = useDispatch<UiDispatch>();
  return (
    <div className={styles.hud__actions}>
      <SketchButton
        id={HUD_RELOAD_BUTTON_ID}
        variant={SketchButtonVariant.ICON}
        className={styles.hud__button}
        aria-label="Restart game"
        title="Restart game"
        onClick={() => {
          dispatch(uiIntentActions.reloadGameRequested());
        }}
      >
        <ReloadIcon />
      </SketchButton>
      <SketchButton
        id={HUD_MENU_BUTTON_ID}
        variant={SketchButtonVariant.ICON}
        className={styles.hud__button}
        aria-label="Open main menu"
        title="Open main menu"
        onClick={() => {
          dispatch(uiIntentActions.openMenuRequested());
        }}
      >
        <MenuIcon />
      </SketchButton>
    </div>
  );
}

/** Renders the live gameplay score readout and Reload / Menu icon actions. */
export function GameHud() {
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
        <span id={HUD_SCORE_ELEMENT_ID} className={styles['hud__score-value']}>
          {score}
        </span>
      </div>
      <HudActions />
    </header>
  );
}
