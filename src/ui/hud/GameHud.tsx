/**
 * React Game HUD component rendering the live `SCORE: <N>` readout and
 * hand-drawn Restart and Main Menu buttons (`src/ui/hud/`).
 */
import {
  HUD_ELEMENT_ID,
  HUD_MENU_BUTTON_ID,
  HUD_RELOAD_BUTTON_ID,
  HUD_SCORE_ELEMENT_ID,
} from 'src/domIds';

import { SketchButton, SketchButtonVariant } from '../button';
import { MenuIcon, ReloadIcon } from './HudIcons';

/** Props controlling the live Game HUD bar / compact landscape side-rail. */
export interface GameHudProps {
  readonly visible: boolean;
  readonly score: number;
  readonly inert: boolean;
  readonly onReload: () => void;
  readonly onOpenMenu: () => void;
}

interface HudActionsProps {
  readonly onReload: () => void;
  readonly onOpenMenu: () => void;
}

/** Renders the circular Restart and Main Menu icon buttons inside the HUD. */
function HudActions({ onReload, onOpenMenu }: HudActionsProps) {
  return (
    <div className="hud__actions">
      <SketchButton
        id={HUD_RELOAD_BUTTON_ID}
        variant={SketchButtonVariant.ICON}
        className="hud__button"
        aria-label="Restart game"
        title="Restart game"
        onClick={onReload}
      >
        <ReloadIcon />
      </SketchButton>
      <SketchButton
        id={HUD_MENU_BUTTON_ID}
        variant={SketchButtonVariant.ICON}
        className="hud__button"
        aria-label="Open main menu"
        title="Main menu"
        onClick={onOpenMenu}
      >
        <MenuIcon />
      </SketchButton>
    </div>
  );
}

/** Renders the live gameplay score readout and Reload / Menu icon actions. */
export function GameHud({
  visible,
  score,
  inert,
  onReload,
  onOpenMenu,
}: GameHudProps) {
  return (
    <header
      id={HUD_ELEMENT_ID}
      className={visible ? 'hud' : 'hud hud--hidden'}
      hidden={!visible}
      inert={inert}
    >
      <div className="hud__score" aria-live="polite" aria-atomic="true">
        <span className="hud__score-label">SCORE:</span>
        <span id={HUD_SCORE_ELEMENT_ID} className="hud__score-value">
          {score}
        </span>
      </div>
      <HudActions onReload={onReload} onOpenMenu={onOpenMenu} />
    </header>
  );
}
