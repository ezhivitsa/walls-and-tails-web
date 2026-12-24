/**
 * Top-10 Leaderboard screen view rendering 10 fixed numbered rows (`1.`–`10.`)
 * with `-------` / `--/--/----` placeholders and a Back button
 * (`src/ui/leaderboard/`).
 */
import type { LeaderboardEntry } from 'src/storage';

import {
  type LeaderboardRowViewModel,
  projectLeaderboardRows,
} from '../formatting';
import type {
  LeaderboardView,
  UiButtonLike,
  UiElementLike,
  UiListContainerLike,
} from '../types';

const CLICK_EVENT = 'click';
const LEADERBOARD_HIDDEN_CLASS = 'leaderboard--hidden';
const ROW_CLASS = 'leaderboard__row';
const ROW_EMPTY_CLASS = 'leaderboard__row--empty';
const RANK_CLASS = 'leaderboard__rank';
const SCORE_CLASS = 'leaderboard__score';
const DATE_CLASS = 'leaderboard__date';

/** Elements and callbacks required to mount the Top-10 Leaderboard screen. */
export interface LeaderboardViewOptions<T extends UiElementLike = HTMLElement> {
  readonly container: UiElementLike;
  readonly listContainer: UiListContainerLike<T>;
  readonly backButton: UiButtonLike;
  readonly onBackToMenu: () => void;
}

/** Creates a single semantic `<li>` element for a projected leaderboard row. */
function buildRowElement<T extends UiElementLike>(
  listContainer: UiListContainerLike<T>,
  row: LeaderboardRowViewModel,
): T {
  const doc = listContainer.ownerDocument;
  const item = doc.createElement('li');
  item.classList.add(ROW_CLASS);
  if (row.isEmpty) {
    item.classList.add(ROW_EMPTY_CLASS);
  }

  const rankSpan = doc.createElement('span');
  rankSpan.classList.add(RANK_CLASS);
  rankSpan.textContent = row.rankLabel;

  const scoreSpan = doc.createElement('span');
  scoreSpan.classList.add(SCORE_CLASS);
  scoreSpan.textContent = row.scoreText;

  const dateSpan = doc.createElement('span');
  dateSpan.classList.add(DATE_CLASS);
  dateSpan.textContent = row.dateText;

  item.append(rankSpan, scoreSpan, dateSpan);
  return item;
}

/** Creates a Top-10 Leaderboard view rendering 10 fixed numbered rows. */
export function createLeaderboardView<T extends UiElementLike = HTMLElement>(
  options: LeaderboardViewOptions<T>,
): LeaderboardView {
  const { container, listContainer, backButton, onBackToMenu } = options;

  backButton.addEventListener(CLICK_EVENT, onBackToMenu);

  const renderRows = (entries: readonly LeaderboardEntry[]): void => {
    const projected = projectLeaderboardRows(entries);
    const nodes = projected.map((row) => buildRowElement(listContainer, row));
    listContainer.replaceChildren(...nodes);
  };

  renderRows([]);

  return {
    setVisible(visible: boolean): void {
      container.hidden = !visible;
      container.classList.toggle(LEADERBOARD_HIDDEN_CLASS, !visible);
    },
    setEntries(entries: readonly LeaderboardEntry[]): void {
      renderRows(entries);
    },
    focusBack(): void {
      backButton.focus();
    },
    destroy(): void {
      backButton.removeEventListener(CLICK_EVENT, onBackToMenu);
    },
  };
}
