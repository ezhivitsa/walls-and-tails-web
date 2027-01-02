/**
 * Complete Russian (`Locale.RU`) message catalog and locale-aware sentence
 * builders (`src/i18n/locales/ru.ts`).
 *
 * Uses native `Intl.PluralRules` Slavic 3-form plurals (`one`/`few`/`many`)
 * with proper grammatical case agreement (nominative summary chips such as
 * `+1 стена` / `-2 стены` vs. accusative prose such as `добавляет 1 красную
 * стену`).
 */
import {
  DEPTH_STEP_CAPTURES,
  MAX_BASE_CAPTURE_SCORE,
  MAX_STREAK_BONUS,
  MIN_STREAK_FOR_BONUS,
  MIN_VALID_START_STEPS,
  StepPhase,
  STREAK_TIER_2_MIN,
  type TargetEffect,
  TargetType,
} from 'src/game';

import { selectPluralForm } from '../plural';
import {
  type ActiveTargetDescriptionParams,
  type CaptureAnnouncementParams,
  type EffectiveTargetSummaryParams,
  Locale,
  type LocalizedTitleDescription,
  type MessageCatalog,
  PluralCategory,
  type PluralForms,
  type StepPhaseMessageParams,
  type StreakAriaLabelParams,
  type TutorialLockedTargetParams,
  type TutorialProgressParams,
  type TutorialResetCompleteParams,
  type WrapReminderParams,
} from '../types';
import {
  assertInteger,
  assertMinInteger,
  assertNonZeroInteger,
  assertValidCaptureAnnouncementParams,
  assertValidTargetSummaryParams,
  formatSignedDelta,
} from '../validation';

/** Strict Russian plural table requiring all three Slavic cardinal forms. */
interface RuPluralForms extends PluralForms {
  readonly [PluralCategory.ONE]: string;
  readonly [PluralCategory.FEW]: string;
  readonly [PluralCategory.MANY]: string;
}

const RU_WALL_NOMINATIVE: RuPluralForms = {
  [PluralCategory.ONE]: 'стена',
  [PluralCategory.FEW]: 'стены',
  [PluralCategory.MANY]: 'стен',
  [PluralCategory.OTHER]: 'стен',
};

const RU_WALL_ACCUSATIVE: RuPluralForms = {
  [PluralCategory.ONE]: 'стену',
  [PluralCategory.FEW]: 'стены',
  [PluralCategory.MANY]: 'стен',
  [PluralCategory.OTHER]: 'стен',
};

const RU_RED_WALL_ACCUSATIVE: RuPluralForms = {
  [PluralCategory.ONE]: 'красную стену',
  [PluralCategory.FEW]: 'красные стены',
  [PluralCategory.MANY]: 'красных стен',
  [PluralCategory.OTHER]: 'красных стен',
};

const RU_POINT_FORMS: RuPluralForms = {
  [PluralCategory.ONE]: 'очко',
  [PluralCategory.FEW]: 'очка',
  [PluralCategory.MANY]: 'очков',
  [PluralCategory.OTHER]: 'очков',
};

const RU_BASE_POINT_FORMS: RuPluralForms = {
  [PluralCategory.ONE]: 'базовое очко',
  [PluralCategory.FEW]: 'базовых очка',
  [PluralCategory.MANY]: 'базовых очков',
  [PluralCategory.OTHER]: 'базовых очков',
};

const RU_TARGET_FORMS: RuPluralForms = {
  [PluralCategory.ONE]: 'цель',
  [PluralCategory.FEW]: 'цели',
  [PluralCategory.MANY]: 'целей',
  [PluralCategory.OTHER]: 'целей',
};

/** Returns Russian nominative wall noun for compact chips (`+1 стена`, `-2 стены`). */
function pluralizeWallsNominative(count: number): string {
  return selectPluralForm(Locale.RU, count, RU_WALL_NOMINATIVE);
}

/** Returns Russian accusative wall noun for verb phrases (`убрать 2 стены`). */
function pluralizeWallsAccusative(count: number): string {
  return selectPluralForm(Locale.RU, count, RU_WALL_ACCUSATIVE);
}

/** Returns Russian accusative colored wall phrase (`1 красную стену`, `2 красные стены`). */
function pluralizeRedWallsAccusative(count: number): string {
  return selectPluralForm(Locale.RU, count, RU_RED_WALL_ACCUSATIVE);
}

/** Returns Russian point noun (`1 очко`, `2 очка`, `5 очков`). */
function pluralizePoints(count: number): string {
  return selectPluralForm(Locale.RU, count, RU_POINT_FORMS);
}

/** Returns Russian base-point phrase (`1 базовое очко`, `10 базовых очков`). */
function pluralizeBasePoints(count: number): string {
  return selectPluralForm(Locale.RU, count, RU_BASE_POINT_FORMS);
}

/** Returns Russian target noun (`1 цель`, `2 цели`, `5 целей`). */
function pluralizeTargets(count: number): string {
  return selectPluralForm(Locale.RU, count, RU_TARGET_FORMS);
}

/** Formats the positive capturable countdown window (`1`, `2 или 1`, `1–N`). */
function formatCapturableRange(maxStep: number): string {
  assertMinInteger(maxStep, /* min= */ 1, 'maxStep');
  if (maxStep === 1) {
    return '1';
  }
  if (maxStep === 2) {
    return '2 или 1';
  }
  return `1–${maxStep}`;
}

/** Formats Russian HUD streak badge accessible label (`Серия: 3 цели, бонус +1`). */
function formatStreakAriaLabel({
  streak,
  bonus,
}: StreakAriaLabelParams): string {
  assertMinInteger(streak, /* min= */ 1, 'streak');
  assertMinInteger(bonus, /* min= */ 1, 'bonus');
  return `Серия: ${streak} ${pluralizeTargets(streak)}, бонус +${bonus}`;
}

/** Formats Russian compact additive streak pill label (`+1 серия`, `+2 серия`). */
function formatStreakBonusLabel(bonus: number): string {
  assertMinInteger(bonus, /* min= */ 1, 'bonus');
  return `+${bonus} серия`;
}

/** Formats polite Russian screen-reader text for a capture score notice. */
function formatCaptureAnnouncement(params: CaptureAnnouncementParams): string {
  assertValidCaptureAnnouncementParams(params);
  const parts = [`Плюс ${params.total} ${pluralizePoints(params.total)}`];
  if (params.streak !== null) {
    parts.push(`серия ${params.streak}, бонус плюс ${params.streakBonus}`);
  }
  if (params.hasTimeBonus) {
    parts.push('бонус за скорость');
  }
  return parts.join(', ');
}

/** Formats Russian Board Guide copy for a reset-phase (`0`) head. */
function formatResetPhase(
  nextStart: number,
  hasTarget: boolean,
): LocalizedTitleDescription {
  assertMinInteger(nextStart, MIN_VALID_START_STEPS, 'nextStart');
  const lead = hasTarget
    ? 'Любой свободный ход (даже через свой хвост или зелёную цель) очищает ' +
      'хвост без захвата текущей цели и начинает новый раунд с новой целью.'
    : 'Любой свободный ход (даже через свой хвост) очищает хвост и начинает ' +
      'новый раунд.';
  return {
    title: '0 — Ход сброса',
    description:
      `${lead} Следующее стартовое число вырастет до ${nextStart} ` +
      '(хвост станет длиннее), очки не начислятся, а серия сбросится; ' +
      'красные стены по-прежнему блокируют.',
  };
}

/** Formats Russian Board Guide copy for a capture-phase (`1..2`) head. */
function formatCapturePhase(
  params: Extract<
    StepPhaseMessageParams,
    { readonly phase: StepPhase.CAPTURE }
  >,
): LocalizedTitleDescription {
  assertMinInteger(params.headNumber, /* min= */ 1, 'headNumber');
  assertMinInteger(params.basePoints, /* min= */ 1, 'basePoints');
  assertMinInteger(params.maxSeizableStep, /* min= */ 1, 'maxSeizableStep');
  const pointsLabel = `+${params.basePoints} ${pluralizeBasePoints(params.basePoints)}`;
  const scoringTail =
    ` (+1 за каждые ${DEPTH_STEP_CAPTURES} ` +
    `${pluralizeTargets(DEPTH_STEP_CAPTURES)}, до ` +
    `+${MAX_BASE_CAPTURE_SCORE}). Серия даёт +1 с ${MIN_STREAK_FOR_BONUS} и ` +
    `+${MAX_STREAK_BONUS} с ${STREAK_TIER_2_MIN} (справка отключает бонус ` +
    'за скорость в этом раунде). Это очищает хвост; стены и хвост блокируют.';
  if (!params.hasTarget) {
    const range = formatCapturableRange(params.maxSeizableStep);
    return {
      title: `${params.headNumber} — Зона захвата`,
      description:
        `При зелёной цели на поле шаг на неё при числе ${range} даёт ` +
        `${pointsLabel}${scoringTail}`,
    };
  }
  return {
    title: `${params.headNumber} — Цель открыта`,
    description: `Шаг на цель даёт ${pointsLabel}${scoringTail}`,
  };
}

/** Formats Russian Board Guide copy for a countdown-phase (`3+`) head. */
function formatCountdownPhase(
  params: Extract<
    StepPhaseMessageParams,
    { readonly phase: StepPhase.COUNTDOWN }
  >,
): LocalizedTitleDescription {
  assertMinInteger(params.headNumber, /* min= */ 1, 'headNumber');
  const range = formatCapturableRange(params.maxSeizableStep);
  const subject = params.hasTarget
    ? 'Зелёная цель заблокирована'
    : 'Зелёные цели заблокированы';
  return {
    title: `${params.headNumber} — Сначала уменьшите число`,
    description:
      `${subject}, пока активное число не снизится до ${range}. Ходите по ` +
      'свободным клеткам для отсчёта; красные стены и свой хвост тоже ' +
      'блокируют.',
  };
}

/** Dispatches Russian Board Guide step-phase guidance by `StepPhase`. */
function formatStepPhase(
  params: StepPhaseMessageParams,
): LocalizedTitleDescription {
  switch (params.phase) {
    case StepPhase.RESET:
      return formatResetPhase(params.nextStart, params.hasTarget);
    case StepPhase.CAPTURE:
      return formatCapturePhase(params);
    case StepPhase.COUNTDOWN:
      return formatCountdownPhase(params);
    default: {
      const unexpected: never = params;
      throw new RangeError(
        `Unexpected step phase: ${JSON.stringify(unexpected)}`,
      );
    }
  }
}

/** Formats Russian accusative wall label segment (`красную стену`, `2 стены`). */
function formatLabelWallPhrase(count: number, includeColor: boolean): string {
  if (count === 1) {
    return includeColor ? 'красную стену' : 'стену';
  }
  const noun = includeColor
    ? pluralizeRedWallsAccusative(count)
    : pluralizeWallsAccusative(count);
  return `${count} ${noun}`;
}

/** Formats Russian display title for a `TargetType` legend or active target. */
function formatTargetLabel(targetType: TargetType, wallCount: number): string {
  assertMinInteger(wallCount, /* min= */ 1, 'wallCount');
  switch (targetType) {
    case TargetType.ADD_WALL:
      return `Добавить ${formatLabelWallPhrase(wallCount, /* includeColor= */ true)}`;
    case TargetType.REMOVE_WALL:
      return `Убрать ${formatLabelWallPhrase(wallCount, /* includeColor= */ true)}`;
    case TargetType.ADD_TAIL_REMOVE_TWO_WALL:
      return `Длиннее хвост, убрать ${formatLabelWallPhrase(wallCount, /* includeColor= */ false)}`;
    case TargetType.REMOVE_TAIL_ADD_WALL:
      return `Короче хвост, добавить ${formatLabelWallPhrase(wallCount, /* includeColor= */ false)}`;
    default: {
      const unexpected: never = targetType;
      throw new RangeError(`Unexpected target type: ${String(unexpected)}`);
    }
  }
}

/** Formats nominal Russian legend chip (`+1 стена`, `+1 старт, -2 стены`). */
function formatNominalTargetSummary(effect: TargetEffect): string {
  assertNonZeroInteger(effect.wallDelta, 'wallDelta');
  assertInteger(effect.startStepsDelta, 'startStepsDelta');
  const wallPart = `${formatSignedDelta(effect.wallDelta)} ${pluralizeWallsNominative(effect.wallDelta)}`;
  if (effect.startStepsDelta === 0) {
    return wallPart;
  }
  const startPart = `${formatSignedDelta(effect.startStepsDelta)} старт`;
  return `${startPart}, ${wallPart}`;
}

/** Formats board-adjusted Russian wall part for an active target chip. */
function formatEffectiveWallSummary(
  params: EffectiveTargetSummaryParams,
): string {
  if (params.wallDelta > 0) {
    if (params.activeWallCount >= params.maxActiveWalls) {
      return 'без новой стены';
    }
    return `${formatSignedDelta(params.wallDelta)} ${pluralizeWallsNominative(params.wallDelta)}`;
  }
  const actualRemoved = Math.min(
    Math.abs(params.wallDelta),
    params.activeWallCount,
  );
  if (actualRemoved === 0) {
    return '0 стен убрано';
  }
  return `-${actualRemoved} ${pluralizeWallsNominative(actualRemoved)}`;
}

/** Formats board-adjusted Russian summary chip for an active target. */
function formatEffectiveTargetSummary(
  params: EffectiveTargetSummaryParams,
): string {
  assertValidTargetSummaryParams(params);
  const wallPart = formatEffectiveWallSummary(params);
  if (params.startStepsDelta === 0) {
    return wallPart;
  }
  const actualStartDelta = params.nextStart - params.startSteps;
  const startPart =
    actualStartDelta === 0
      ? 'тот же старт'
      : `${formatSignedDelta(actualStartDelta)} старт`;
  return `${startPart}, ${wallPart}`;
}

/** Builds the Russian wall-addition clause in accusative case. */
function describeAddWallMutation(
  params: ActiveTargetDescriptionParams,
): string {
  const { wallDelta, activeWallCount, maxActiveWalls } = params;
  if (activeWallCount > maxActiveWalls) {
    return (
      `сохраняет ${activeWallCount} ${pluralizeRedWallsAccusative(activeWallCount)} ` +
      `(сверх лимита в ${maxActiveWalls}; новая стена не добавляется)`
    );
  }
  if (activeWallCount === maxActiveWalls) {
    return (
      `удерживает красные стены на лимите в ${maxActiveWalls} ` +
      '(новая стена не добавляется)'
    );
  }
  return (
    `добавляет ${wallDelta} ${pluralizeRedWallsAccusative(wallDelta)} при ` +
    `наличии места (сейчас ${activeWallCount} из ${maxActiveWalls})`
  );
}

/** Builds the Russian wall-removal clause in accusative case. */
function describeRemoveWallMutation(
  params: ActiveTargetDescriptionParams,
): string {
  const { wallDelta, activeWallCount } = params;
  const removed = Math.abs(wallDelta);
  if (activeWallCount === 0) {
    return (
      `убирает ${removed} ${pluralizeRedWallsAccusative(removed)} при ` +
      'наличии (пока ни одной нет)'
    );
  }
  const actualRemoved = Math.min(removed, activeWallCount);
  const contextNote =
    actualRemoved < removed
      ? `на поле только ${activeWallCount}; обычно ${removed}`
      : `сейчас на поле ${activeWallCount}`;
  return (
    `убирает ${actualRemoved} ${pluralizeRedWallsAccusative(actualRemoved)} ` +
    `(${contextNote})`
  );
}

/** Builds the Russian wall-mutation clause in accusative case. */
function describeWallMutation(params: ActiveTargetDescriptionParams): string {
  return params.wallDelta > 0
    ? describeAddWallMutation(params)
    : describeRemoveWallMutation(params);
}

/** Builds the Russian starting-number clause for an active target sentence. */
function describeStartStepsMutation(
  params: ActiveTargetDescriptionParams,
): string {
  const { startStepsDelta, startSteps, nextStart, minStartSteps } = params;
  if (startStepsDelta === 0) {
    return `оставляет стартовое число равным ${startSteps}`;
  }
  if (nextStart > startSteps) {
    return `увеличивает следующее стартовое число с ${startSteps} до ${nextStart}`;
  }
  if (nextStart < startSteps) {
    return (
      `уменьшает следующее стартовое число с ${startSteps} до ${nextStart} ` +
      `(минимум ${minStartSteps})`
    );
  }
  if (startSteps < minStartSteps) {
    return (
      `оставляет стартовое число равным ${startSteps} ` +
      `(уменьшение останавливается на ${minStartSteps})`
    );
  }
  return (
    `оставляет стартовое число равным ${startSteps} ` +
    `(минимум ${minStartSteps})`
  );
}

/** Builds the complete Russian active target explanation sentence. */
function formatActiveTargetDescription(
  params: ActiveTargetDescriptionParams,
): string {
  assertValidTargetSummaryParams(params);
  assertMinInteger(
    params.minStartSteps,
    MIN_VALID_START_STEPS,
    'minStartSteps',
  );
  return (
    `Захват этой цели ${describeWallMutation(params)} и ` +
    `${describeStartStepsMutation(params)}.`
  );
}

/** Builds the Russian outer-edge wrap-around reminder section. */
function formatWrapReminder(
  params: WrapReminderParams,
): LocalizedTitleDescription {
  return {
    title: 'Края соединены',
    description: params.hasWrapWalls
      ? 'Шаг за внешний край переносит на противоположную сторону поля. ' +
        'Красная стена на внешнем краю отображается на обеих ' +
        'противоположных границах и блокирует переход через эту клетку.'
      : 'Шаг за внешний край переносит на противоположную сторону поля, ' +
        'если эту граничную клетку не блокирует красная стена.',
  };
}

/** Formats accessible Russian tutorial progress copy (`Поле 1 из 3`). */
function formatTutorialProgressAriaLabel(
  params: TutorialProgressParams,
): string {
  assertMinInteger(params.boardNumber, /* min= */ 1, 'boardNumber');
  assertMinInteger(params.totalBoards, params.boardNumber, 'totalBoards');
  return `Поле ${params.boardNumber} из ${params.totalBoards}`;
}

/** Formats Russian tutorial Board 1 initial countdown prompt. */
function formatWrapCountdownPrompt(maxSeizableStep: number): string {
  const range = formatCapturableRange(maxSeizableStep);
  return (
    `Уменьшите число до ${range}, прежде чем захватить зелёную цель. ` +
    'Сначала шагните вверх.'
  );
}

/** Formats Russian tutorial Board 1 capture completion prompt. */
function formatWrapCompletePrompt(points: number): string {
  assertMinInteger(points, /* min= */ 1, 'points');
  return (
    `Цель захвачена: +${points} ${pluralizePoints(points)}! Хвост очистился, ` +
    'а красный знак + внутри зелёной цели добавил новую красную стену.'
  );
}

/** Formats Russian tutorial Board 2 post-reset completion prompt. */
function formatResetCompletePrompt(
  params: TutorialResetCompleteParams,
): string {
  assertMinInteger(
    params.fromStartSteps,
    MIN_VALID_START_STEPS,
    'fromStartSteps',
  );
  assertMinInteger(
    params.toStartSteps,
    params.fromStartSteps + 1,
    'toStartSteps',
  );
  return (
    'Сброс! Ход с 0 очистил хвост без очков и увеличил стартовое число с ' +
    `${params.fromStartSteps} до ${params.toStartSteps}.`
  );
}

/** Formats Russian tutorial Board 3 initial corner-entry prompt. */
function formatTrapEnterCornerPrompt(startSteps: number): string {
  assertMinInteger(startSteps, MIN_VALID_START_STEPS, 'startSteps');
  return (
    `Тот же угол, но ваше стартовое число — ${startSteps}. ` +
    'Шагните влево и посмотрите, что произойдёт на 1.'
  );
}

/** Formats Russian tutorial locked-target blocked feedback. */
function formatLockedTargetFeedback(
  params: TutorialLockedTargetParams,
): string {
  const range = formatCapturableRange(params.maxSeizableStep);
  assertMinInteger(params.headNumber, params.maxSeizableStep + 1, 'headNumber');
  return (
    `Заблокировано при числе ${params.headNumber} — сначала уменьшите его ` +
    `до ${range}.`
  );
}

/** Formats Russian restart-confirmation body prose for a positive score. */
function formatRestartDescription(score: number): string {
  assertMinInteger(score, /* min= */ 1, 'score');
  return (
    `Текущая игра (счёт ${score}) завершится. Результат попадёт в рекорды, ` +
    'если войдёт в топ-10.'
  );
}

/** Formats Russian new-game confirmation body prose for a positive saved score. */
function formatNewGameDescription(score: number): string {
  assertMinInteger(score, /* min= */ 1, 'score');
  return (
    `Сохранённая игра (счёт ${score}) завершится. Результат попадёт в ` +
    'рекорды, если войдёт в топ-10.'
  );
}

/** Static compile-time-verified Russian (`ru`) message catalog. */
export const RU_MESSAGES: MessageCatalog = {
  document: {
    title: 'Walls and Tails — Головоломка 6×6',
  },
  canvas: {
    ariaLabel: 'Игровое поле Walls and Tails',
  },
  sound: {
    announcementOn: 'Звуковые эффекты включены',
    announcementOff: 'Звуковые эффекты выключены',
  },
  menu: {
    brandTitle: 'Walls and Tails',
    subtitle: 'Головоломка на торе 6×6',
    sectionAriaLabel: 'Главное меню',
    actionsAriaLabel: 'Основные действия',
    newGame: 'Новая игра',
    continueGame: 'Продолжить',
    leaderboard: 'Рекорды',
    howToPlay: 'Как играть',
    settings: 'Настройки',
  },
  hud: {
    scoreLabel: 'Счёт:',
    openSettingsLabel: 'Открыть настройки',
    settingsTitle: 'Настройки',
    openBoardGuideLabel: 'Открыть справку по полю',
    boardGuideTitle: 'Справка по полю',
    openMainMenuLabel: 'Открыть главное меню',
    restartGameLabel: 'Начать заново',
    formatStreakAriaLabel,
  },
  scoreNotice: {
    fastLabel: 'Быстро',
    formatStreakBonusLabel,
    formatCaptureAnnouncement,
  },
  gameOver: {
    title: 'Игра окончена',
    finalScoreLabel: 'Итоговый счёт',
    targetsLabel: 'Цели:',
    bestStreakLabel: 'Лучшая серия:',
    tryAgain: 'Попробовать снова',
    goToMenu: 'Главное меню',
  },
  confirmReset: {
    restartTitle: 'Начать заново?',
    restartConfirm: 'Начать заново',
    restartCancel: 'Продолжить',
    formatRestartDescription,
    newGameTitle: 'Начать новую игру?',
    newGameConfirm: 'Начать новую игру',
    newGameCancel: 'Отмена',
    formatNewGameDescription,
  },
  analyticsConsent: {
    title: 'Помочь улучшить Walls and Tails?',
    description:
      'Разрешить анонимную статистику через Google Analytics (посещения и ' +
      'игровые этапы, без рекламы и личных данных). Настройку можно изменить ' +
      'в любой момент в «Настройках».',
    accept: 'Разрешить',
    decline: 'Отклонить',
  },
  leaderboard: {
    title: 'Рекорды',
    subtitle: 'Топ-10 результатов',
    listAriaLabel: 'Топ-10 результатов',
    emptyRowLabel: 'Пусто',
    backToMenu: 'Главное меню',
    datePlaceholder: '--.--.----',
  },
  settings: {
    title: 'Настройки',
    subtitle: 'Звук и язык',
    subtitleWithPrivacy: 'Звук, язык и приватность',
    soundLabel: 'Звуковые эффекты',
    soundOn: 'Вкл.',
    soundOff: 'Выкл.',
    languageLabel: 'Язык',
    analyticsLabel: 'Статистика игры',
    analyticsDescription: 'Анонимная статистика через Google Analytics',
    analyticsOn: 'Вкл.',
    analyticsOff: 'Выкл.',
    backToMenu: 'Главное меню',
    closeButton: 'Закрыть',
  },
  boardGuide: {
    title: 'Справка по полю',
    bodyAriaLabel: 'Правила поля',
    currentStepEyebrow: 'Текущий шаг',
    activeTargetEyebrow: 'Активная цель',
    boardEdgesEyebrow: 'Края поля',
    targetGlyphsEyebrow: 'Значки целей',
    closeButton: 'Закрыть',
    formatStepPhase,
    formatTargetLabel,
    formatNominalTargetSummary,
    formatEffectiveTargetSummary,
    formatActiveTargetDescription,
    formatWrapReminder,
  },
  tutorial: {
    chrome: {
      regionAriaLabel: 'Интерактивное обучение',
      instructionsAriaLabel: 'Инструкции обучения',
      skipButton: 'Пропустить',
      formatProgressAriaLabel: formatTutorialProgressAriaLabel,
    },
    titles: {
      wrapAndCapture: 'Края поля и цель',
      zeroStepReset: 'Сброс на шаге 0',
      trappedGameOver: 'Тупик на 1+ = конец игры',
    },
    proceedLabels: {
      nextBoard: 'Далее',
      startPlaying: 'Начать игру',
      backToMenu: 'В меню',
    },
    prompts: {
      wrapCountdown: formatWrapCountdownPrompt,
      wrapCrossEdge:
        'Внешние края переносят на противоположную сторону. Шагните вправо ' +
        'за край поля.',
      wrapCapture:
        'Ваше число — 1, зелёная цель открыта! Шагните вниз, чтобы ' +
        'захватить её.',
      wrapComplete: formatWrapCompletePrompt,
      resetEnterCorner: 'Шагните влево в угол со стенами, чтобы дойти до 0.',
      resetExitThroughTail:
        'На числе 0 можно пройти сквозь свой хвост для сброса! Шагните ' +
        'вправо или вниз.',
      resetComplete: formatResetCompletePrompt,
      trapEnterCorner: formatTrapEnterCornerPrompt,
      trapComplete:
        'Тупик на 1 — конец игры! В отличие от 0, на числах 1 и выше нельзя ' +
        'пройти сквозь свой хвост. Вы готовы к игре.',
    },
    feedback: {
      lockedTarget: formatLockedTargetFeedback,
      blockedByWallAtZero:
        'Красные стены блокируют даже на 0 — пройдите сквозь свой хвост.',
      blockedByWall: 'С этой стороны путь закрыт красной стеной.',
      blockedByTail:
        'Свой хвост блокирует ход при числе 1 и выше — следуйте по стрелке.',
      offPath: {
        wrapCountdown:
          'Сначала шагните вверх, чтобы уменьшить число у края поля.',
        wrapCrossEdge:
          'Шагните вправо за внешний край, чтобы перейти на противоположную ' +
          'сторону.',
        wrapCapture: 'Шагните вниз на зелёную цель, чтобы захватить её.',
        resetEnterCorner: 'Шагните влево в угловую клетку, чтобы дойти до 0.',
        trapEnterCorner:
          'Шагните влево в угловую клетку, чтобы сравнить число 1 со сбросом ' +
          'на 0.',
      },
      boardComplete: 'Это поле пройдено — переходите к следующему.',
      tutorialComplete: 'Обучение завершено — больше ходов не требуется.',
    },
  },
};
