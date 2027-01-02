/**
 * Complete neutral international Spanish (`Locale.ES`) message catalog and
 * locale-aware sentence builders (`src/i18n/locales/es.ts`).
 *
 * Avoids region-specific `vosotros` forms, uses native `Intl.PluralRules`
 * 2-form plurals (`one`/`other`), and passes all Board Guide and Interactive
 * Tutorial invariants.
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

const ES_WALL_FORMS: PluralForms = {
  [PluralCategory.ONE]: 'pared',
  [PluralCategory.OTHER]: 'paredes',
};

const ES_RED_WALL_FORMS: PluralForms = {
  [PluralCategory.ONE]: 'pared roja',
  [PluralCategory.OTHER]: 'paredes rojas',
};

const ES_POINT_FORMS: PluralForms = {
  [PluralCategory.ONE]: 'punto',
  [PluralCategory.OTHER]: 'puntos',
};

const ES_BASE_POINT_FORMS: PluralForms = {
  [PluralCategory.ONE]: 'punto base',
  [PluralCategory.OTHER]: 'puntos base',
};

const ES_TARGET_FORMS: PluralForms = {
  [PluralCategory.ONE]: 'objetivo',
  [PluralCategory.OTHER]: 'objetivos',
};

const ES_ACTIVE_WALL_FORMS: PluralForms = {
  [PluralCategory.ONE]: 'activa',
  [PluralCategory.OTHER]: 'activas',
};

/** Returns Spanish singular/plural wall noun (`pared` / `paredes`). */
function pluralizeWalls(count: number): string {
  return selectPluralForm(Locale.ES, count, ES_WALL_FORMS);
}

/** Returns Spanish singular/plural colored wall phrase (`pared roja` / `paredes rojas`). */
function pluralizeRedWalls(count: number): string {
  return selectPluralForm(Locale.ES, count, ES_RED_WALL_FORMS);
}

/** Returns Spanish singular/plural point noun (`punto` / `puntos`). */
function pluralizePoints(count: number): string {
  return selectPluralForm(Locale.ES, count, ES_POINT_FORMS);
}

/** Returns Spanish base-point phrase (`punto base` / `puntos base`). */
function pluralizeBasePoints(count: number): string {
  return selectPluralForm(Locale.ES, count, ES_BASE_POINT_FORMS);
}

/** Returns Spanish singular/plural target noun (`objetivo` / `objetivos`). */
function pluralizeTargets(count: number): string {
  return selectPluralForm(Locale.ES, count, ES_TARGET_FORMS);
}

/** Formats the positive capturable countdown window (`1`, `2 o 1`, `1 a N`). */
function formatCapturableRange(maxStep: number): string {
  assertMinInteger(maxStep, /* min= */ 1, 'maxStep');
  if (maxStep === 1) {
    return '1';
  }
  if (maxStep === 2) {
    return '2 o 1';
  }
  return `1 a ${maxStep}`;
}

/** Formats a Spanish wall count phrase (`una pared roja`, `2 paredes`). */
function formatWallCountPhrase(count: number, includeColor: boolean): string {
  if (count === 1) {
    return includeColor ? 'una pared roja' : 'una pared';
  }
  const noun = includeColor ? pluralizeRedWalls(count) : pluralizeWalls(count);
  return `${count} ${noun}`;
}

/** Formats Spanish HUD streak badge accessible label (`Racha de 3 objetivos, bono +1`). */
function formatStreakAriaLabel({
  streak,
  bonus,
}: StreakAriaLabelParams): string {
  assertMinInteger(streak, /* min= */ 1, 'streak');
  assertMinInteger(bonus, /* min= */ 1, 'bonus');
  return `Racha de ${streak} ${pluralizeTargets(streak)}, bono +${bonus}`;
}

/** Formats Spanish compact additive streak pill label (`+1 racha`, `+2 racha`). */
function formatStreakBonusLabel(bonus: number): string {
  assertMinInteger(bonus, /* min= */ 1, 'bonus');
  return `+${bonus} racha`;
}

/** Formats polite Spanish screen-reader text for a capture score notice. */
function formatCaptureAnnouncement(params: CaptureAnnouncementParams): string {
  assertValidCaptureAnnouncementParams(params);
  const parts = [`Más ${params.total} ${pluralizePoints(params.total)}`];
  if (params.streak !== null) {
    parts.push(`racha ${params.streak}, bono más ${params.streakBonus}`);
  }
  if (params.hasTimeBonus) {
    parts.push('bono rápido');
  }
  return parts.join(', ');
}

/** Formats Spanish Board Guide copy for a reset-phase (`0`) head. */
function formatResetPhase(
  nextStart: number,
  hasTarget: boolean,
): LocalizedTitleDescription {
  assertMinInteger(nextStart, MIN_VALID_START_STEPS, 'nextStart');
  const lead = hasTarget
    ? 'Cualquier movimiento libre (incluso por tu propia cola o el objetivo ' +
      'verde) limpia tu cola sin capturar el objetivo actual e inicia una ' +
      'ronda nueva con otro objetivo.'
    : 'Cualquier movimiento libre (incluso por tu propia cola) limpia tu ' +
      'cola e inicia una ronda nueva.';
  return {
    title: '0 — Movimiento de reinicio',
    description:
      `${lead} Tu siguiente número inicial sube a ${nextStart} (una cola ` +
      'más larga) sin puntos y reinicia tu racha; las paredes rojas siguen ' +
      'bloqueando.',
  };
}

/** Formats Spanish Board Guide copy for a capture-phase (`1..2`) head. */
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
    ` (+1 cada ${DEPTH_STEP_CAPTURES} capturas, hasta ` +
    `+${MAX_BASE_CAPTURE_SCORE}). La racha suma +1 desde ` +
    `${MIN_STREAK_FOR_BONUS} y +${MAX_STREAK_BONUS} desde ` +
    `${STREAK_TIER_2_MIN} (la guía anula el bono de velocidad de esta ` +
    'ronda). Limpia tu cola; paredes y cola bloquean.';
  if (!params.hasTarget) {
    const range = formatCapturableRange(params.maxSeizableStep);
    return {
      title: `${params.headNumber} — Rango de captura`,
      description:
        `Si hay un objetivo verde, pisarlo en ${range} da ` +
        `${pointsLabel}${scoringTail}`,
    };
  }
  return {
    title: `${params.headNumber} — Objetivo abierto`,
    description: `Pisa el objetivo para ganar ${pointsLabel}${scoringTail}`,
  };
}

/** Formats Spanish Board Guide copy for a countdown-phase (`3+`) head. */
function formatCountdownPhase(
  params: Extract<
    StepPhaseMessageParams,
    { readonly phase: StepPhase.COUNTDOWN }
  >,
): LocalizedTitleDescription {
  assertMinInteger(params.headNumber, /* min= */ 1, 'headNumber');
  const range = formatCapturableRange(params.maxSeizableStep);
  const subject = params.hasTarget
    ? 'El objetivo verde está bloqueado'
    : 'Los objetivos verdes siguen bloqueados';
  return {
    title: `${params.headNumber} — Baja primero el número`,
    description:
      `${subject} hasta que tu número activo llegue a ${range}. Avanza por ` +
      'casillas libres para bajarlo; las paredes rojas y tu cola también ' +
      'bloquean.',
  };
}

/** Dispatches Spanish Board Guide step-phase guidance by `StepPhase`. */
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

/** Formats Spanish display title for a `TargetType` legend or active target. */
function formatTargetLabel(targetType: TargetType, wallCount: number): string {
  assertMinInteger(wallCount, /* min= */ 1, 'wallCount');
  switch (targetType) {
    case TargetType.ADD_WALL:
      return `Añadir ${formatWallCountPhrase(wallCount, /* includeColor= */ true)}`;
    case TargetType.REMOVE_WALL:
      return `Quitar ${formatWallCountPhrase(wallCount, /* includeColor= */ true)}`;
    case TargetType.ADD_TAIL_REMOVE_TWO_WALL:
      return `Cola más larga, quitar ${formatWallCountPhrase(wallCount, /* includeColor= */ false)}`;
    case TargetType.REMOVE_TAIL_ADD_WALL:
      return `Cola más corta, añadir ${formatWallCountPhrase(wallCount, /* includeColor= */ false)}`;
    default: {
      const unexpected: never = targetType;
      throw new RangeError(`Unexpected target type: ${String(unexpected)}`);
    }
  }
}

/** Formats nominal Spanish legend chip (`+1 pared`, `+1 inicio, -2 paredes`). */
function formatNominalTargetSummary(effect: TargetEffect): string {
  assertNonZeroInteger(effect.wallDelta, 'wallDelta');
  assertInteger(effect.startStepsDelta, 'startStepsDelta');
  const wallPart = `${formatSignedDelta(effect.wallDelta)} ${pluralizeWalls(effect.wallDelta)}`;
  if (effect.startStepsDelta === 0) {
    return wallPart;
  }
  const startPart = `${formatSignedDelta(effect.startStepsDelta)} inicio`;
  return `${startPart}, ${wallPart}`;
}

/** Formats board-adjusted Spanish wall part for an active target chip. */
function formatEffectiveWallSummary(
  params: EffectiveTargetSummaryParams,
): string {
  if (params.wallDelta > 0) {
    if (params.activeWallCount >= params.maxActiveWalls) {
      return 'sin pared nueva';
    }
    return `${formatSignedDelta(params.wallDelta)} ${pluralizeWalls(params.wallDelta)}`;
  }
  const actualRemoved = Math.min(
    Math.abs(params.wallDelta),
    params.activeWallCount,
  );
  if (actualRemoved === 0) {
    return '0 paredes quitadas';
  }
  return `-${actualRemoved} ${pluralizeWalls(actualRemoved)}`;
}

/** Formats board-adjusted Spanish summary chip for an active target. */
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
      ? 'mismo inicio'
      : `${formatSignedDelta(actualStartDelta)} inicio`;
  return `${startPart}, ${wallPart}`;
}

/** Builds the Spanish wall-addition clause for an active target description. */
function describeAddWallMutation(
  params: ActiveTargetDescriptionParams,
): string {
  const { wallDelta, activeWallCount, maxActiveWalls } = params;
  if (activeWallCount > maxActiveWalls) {
    return (
      `mantiene las ${activeWallCount} ${pluralizeRedWalls(activeWallCount)} ` +
      `(por encima del límite de ${maxActiveWalls}; no añade pared nueva)`
    );
  }
  if (activeWallCount === maxActiveWalls) {
    return (
      `mantiene las paredes rojas en el límite de ${maxActiveWalls} ` +
      '(no añade pared nueva)'
    );
  }
  return (
    `añade ${wallDelta} ${pluralizeRedWalls(wallDelta)} si hay espacio ` +
    `(${activeWallCount} de ${maxActiveWalls} activas)`
  );
}

/** Builds the Spanish wall-removal clause for an active target description. */
function describeRemoveWallMutation(
  params: ActiveTargetDescriptionParams,
): string {
  const { wallDelta, activeWallCount } = params;
  const removed = Math.abs(wallDelta);
  if (activeWallCount === 0) {
    return (
      `quita ${removed} ${pluralizeRedWalls(removed)} cuando haya ` +
      '(aún no hay ninguna)'
    );
  }
  const actualRemoved = Math.min(removed, activeWallCount);
  const activeLabel = selectPluralForm(
    Locale.ES,
    activeWallCount,
    ES_ACTIVE_WALL_FORMS,
  );
  const contextNote =
    actualRemoved < removed
      ? `solo ${activeWallCount} ${activeLabel}; normalmente ${removed}`
      : `${activeWallCount} ${activeLabel} ahora`;
  return (
    `quita ${actualRemoved} ${pluralizeRedWalls(actualRemoved)} ` +
    `(${contextNote})`
  );
}

/** Builds the Spanish wall-mutation clause for an active target description. */
function describeWallMutation(params: ActiveTargetDescriptionParams): string {
  return params.wallDelta > 0
    ? describeAddWallMutation(params)
    : describeRemoveWallMutation(params);
}

/** Builds the Spanish starting-number clause for an active target description. */
function describeStartStepsMutation(
  params: ActiveTargetDescriptionParams,
): string {
  const { startStepsDelta, startSteps, nextStart, minStartSteps } = params;
  if (startStepsDelta === 0) {
    return `mantiene tu número inicial en ${startSteps}`;
  }
  if (nextStart > startSteps) {
    return `sube tu siguiente número inicial de ${startSteps} a ${nextStart}`;
  }
  if (nextStart < startSteps) {
    return (
      `baja tu siguiente número inicial de ${startSteps} a ${nextStart} ` +
      `(mínimo ${minStartSteps})`
    );
  }
  if (startSteps < minStartSteps) {
    return (
      `mantiene tu número inicial en ${startSteps} ` +
      `(las reducciones paran en ${minStartSteps})`
    );
  }
  return `mantiene tu número inicial en ${startSteps} (mínimo ${minStartSteps})`;
}

/** Builds the complete Spanish active target explanation sentence. */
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
    `Capturar este objetivo ${describeWallMutation(params)} y ` +
    `${describeStartStepsMutation(params)}.`
  );
}

/** Builds the Spanish outer-edge wrap-around reminder section. */
function formatWrapReminder(
  params: WrapReminderParams,
): LocalizedTitleDescription {
  return {
    title: 'Los bordes conectan',
    description: params.hasWrapWalls
      ? 'Salir por cualquier borde exterior lleva al lado opuesto del ' +
        'tablero. Una pared roja en un borde exterior se dibuja en ambos ' +
        'lados opuestos y bloquea el paso por esa casilla.'
      : 'Salir por cualquier borde exterior lleva al lado opuesto del ' +
        'tablero, salvo que una pared roja bloquee esa casilla del borde.',
  };
}

/** Formats accessible Spanish tutorial progress copy (`Tablero 1 de 3`). */
function formatTutorialProgressAriaLabel(
  params: TutorialProgressParams,
): string {
  assertMinInteger(params.boardNumber, /* min= */ 1, 'boardNumber');
  assertMinInteger(params.totalBoards, params.boardNumber, 'totalBoards');
  return `Tablero ${params.boardNumber} de ${params.totalBoards}`;
}

/** Formats Spanish tutorial Board 1 initial countdown prompt. */
function formatWrapCountdownPrompt(maxSeizableStep: number): string {
  const range = formatCapturableRange(maxSeizableStep);
  return (
    `Baja tu número hasta ${range} antes de capturar el objetivo verde. ` +
    'Primero muévete hacia arriba.'
  );
}

/** Formats Spanish tutorial Board 1 capture completion prompt. */
function formatWrapCompletePrompt(points: number): string {
  assertMinInteger(points, /* min= */ 1, 'points');
  return (
    `¡Capturado por +${points} ${pluralizePoints(points)}! Tu cola se ` +
    'limpió y el signo + rojo dentro del objetivo verde añadió una nueva ' +
    'pared roja.'
  );
}

/** Formats Spanish tutorial Board 2 post-reset completion prompt. */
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
    '¡Reinicio! Moverte desde 0 limpió tu cola sin puntos y subió tu ' +
    `número inicial de ${params.fromStartSteps} a ${params.toStartSteps}.`
  );
}

/** Formats Spanish tutorial Board 3 initial corner-entry prompt. */
function formatTrapEnterCornerPrompt(startSteps: number): string {
  assertMinInteger(startSteps, MIN_VALID_START_STEPS, 'startSteps');
  return (
    `Misma esquina, pero tu número inicial es ${startSteps}. Muévete a la ` +
    'izquierda para ver qué pasa en 1.'
  );
}

/** Formats Spanish tutorial locked-target blocked feedback. */
function formatLockedTargetFeedback(
  params: TutorialLockedTargetParams,
): string {
  const range = formatCapturableRange(params.maxSeizableStep);
  assertMinInteger(params.headNumber, params.maxSeizableStep + 1, 'headNumber');
  return (
    `Bloqueado mientras tu número es ${params.headNumber} — baja primero ` +
    `a ${range}.`
  );
}

/** Formats Spanish restart-confirmation body prose for a positive score. */
function formatRestartDescription(score: number): string {
  assertMinInteger(score, /* min= */ 1, 'score');
  return (
    `Tu partida actual (${score} ${pluralizePoints(score)}) terminará. La ` +
    'puntuación se guardará en la clasificación si entra en el top 10.'
  );
}

/** Formats Spanish new-game confirmation body prose for a positive saved score. */
function formatNewGameDescription(score: number): string {
  assertMinInteger(score, /* min= */ 1, 'score');
  return (
    `Tu partida guardada (${score} ${pluralizePoints(score)}) terminará. La ` +
    'puntuación se guardará en la clasificación si entra en el top 10.'
  );
}

/** Static compile-time-verified neutral Spanish (`es`) message catalog. */
export const ES_MESSAGES: MessageCatalog = {
  document: {
    title: 'Walls and Tails — Puzle 6×6',
  },
  canvas: {
    ariaLabel: 'Tablero de juego de Walls and Tails',
  },
  sound: {
    announcementOn: 'Efectos de sonido activados',
    announcementOff: 'Efectos de sonido desactivados',
  },
  menu: {
    brandTitle: 'Walls and Tails',
    subtitle: 'Puzle toroidal 6×6',
    sectionAriaLabel: 'Menú principal',
    actionsAriaLabel: 'Acciones principales',
    newGame: 'Nueva partida',
    continueGame: 'Continuar',
    leaderboard: 'Clasificación',
    howToPlay: 'Cómo jugar',
    settings: 'Ajustes',
  },
  hud: {
    scoreLabel: 'Puntos:',
    openSettingsLabel: 'Abrir ajustes',
    settingsTitle: 'Ajustes',
    openBoardGuideLabel: 'Abrir guía del tablero',
    boardGuideTitle: 'Guía del tablero',
    openMainMenuLabel: 'Abrir menú principal',
    restartGameLabel: 'Reiniciar partida',
    formatStreakAriaLabel,
  },
  scoreNotice: {
    fastLabel: 'Rápido',
    formatStreakBonusLabel,
    formatCaptureAnnouncement,
  },
  gameOver: {
    title: 'Fin de la partida',
    finalScoreLabel: 'Puntuación final',
    targetsLabel: 'Objetivos:',
    bestStreakLabel: 'Mejor racha:',
    tryAgain: 'Intentar de nuevo',
    goToMenu: 'Ir al menú',
  },
  confirmReset: {
    restartTitle: '¿Reiniciar partida?',
    restartConfirm: 'Reiniciar',
    restartCancel: 'Seguir jugando',
    formatRestartDescription,
    newGameTitle: '¿Empezar nueva partida?',
    newGameConfirm: 'Nueva partida',
    newGameCancel: 'Cancelar',
    formatNewGameDescription,
  },
  analyticsConsent: {
    title: '¿Ayudar a mejorar Walls and Tails?',
    description:
      'Permite estadísticas anónimas con Google Analytics (visitas e hitos ' +
      'de juego, sin anuncios ni datos personales). Puedes cambiarlo cuando ' +
      'quieras en Ajustes.',
    accept: 'Aceptar',
    decline: 'Rechazar',
  },
  leaderboard: {
    title: 'Clasificación',
    subtitle: 'Top 10 puntuaciones',
    listAriaLabel: 'Top 10 puntuaciones',
    emptyRowLabel: 'Vacío',
    backToMenu: 'Menú principal',
    datePlaceholder: '--/--/----',
  },
  settings: {
    title: 'Ajustes',
    subtitle: 'Audio e idioma',
    subtitleWithPrivacy: 'Audio, idioma y privacidad',
    soundLabel: 'Efectos de sonido',
    soundOn: 'Activado',
    soundOff: 'Apagado',
    languageLabel: 'Idioma',
    analyticsLabel: 'Estadísticas de uso',
    analyticsDescription: 'Estadísticas anónimas con Google Analytics',
    analyticsOn: 'Activado',
    analyticsOff: 'Apagado',
    backToMenu: 'Menú principal',
    closeButton: 'Cerrar',
  },
  boardGuide: {
    title: 'Guía del tablero',
    bodyAriaLabel: 'Reglas del tablero',
    currentStepEyebrow: 'Paso actual',
    activeTargetEyebrow: 'Objetivo activo',
    boardEdgesEyebrow: 'Bordes del tablero',
    targetGlyphsEyebrow: 'Iconos de objetivos',
    closeButton: 'Cerrar',
    formatStepPhase,
    formatTargetLabel,
    formatNominalTargetSummary,
    formatEffectiveTargetSummary,
    formatActiveTargetDescription,
    formatWrapReminder,
  },
  tutorial: {
    chrome: {
      regionAriaLabel: 'Tutorial interactivo',
      instructionsAriaLabel: 'Instrucciones del tutorial',
      skipButton: 'Omitir',
      formatProgressAriaLabel: formatTutorialProgressAriaLabel,
    },
    titles: {
      wrapAndCapture: 'Bordes y captura',
      zeroStepReset: 'Reinicio en paso 0',
      trappedGameOver: 'Atrapado en 1+ = Fin',
    },
    proceedLabels: {
      nextBoard: 'Siguiente',
      startPlaying: 'Empezar a jugar',
      backToMenu: 'Volver al menú',
    },
    prompts: {
      wrapCountdown: formatWrapCountdownPrompt,
      wrapCrossEdge:
        'Los bordes exteriores conectan con el lado opuesto. Muévete a la ' +
        'derecha para cruzar el borde.',
      wrapCapture:
        'Tu número es 1 — el objetivo verde está abierto. Muévete hacia ' +
        'abajo para capturarlo.',
      wrapComplete: formatWrapCompletePrompt,
      resetEnterCorner:
        'Muévete a la izquierda hacia la esquina con paredes para llegar a 0.',
      resetExitThroughTail:
        'En 0 puedes atravesar tu propia cola para reiniciar. Muévete a la ' +
        'derecha o hacia abajo.',
      resetComplete: formatResetCompletePrompt,
      trapEnterCorner: formatTrapEnterCornerPrompt,
      trapComplete:
        '¡Atrapado en 1 — Fin de la partida! A diferencia del 0, los ' +
        'números 1 o mayores no pueden atravesar tu cola. Ya puedes jugar.',
    },
    feedback: {
      lockedTarget: formatLockedTargetFeedback,
      blockedByWallAtZero:
        'Las paredes rojas bloquean incluso en 0 — atraviesa tu cola.',
      blockedByWall: 'Una pared roja bloquea ese lado.',
      blockedByTail:
        'Tu propia cola te bloquea cuando tu número es 1 o mayor — sigue ' +
        'la flecha.',
      offPath: {
        wrapCountdown:
          'Muévete primero hacia arriba para bajar el número cerca del borde.',
        wrapCrossEdge:
          'Muévete a la derecha más allá del borde exterior para cruzar al ' +
          'lado opuesto.',
        wrapCapture:
          'Muévete hacia abajo sobre el objetivo verde para capturarlo.',
        resetEnterCorner:
          'Muévete a la izquierda hacia la casilla de la esquina para llegar ' +
          'a 0.',
        trapEnterCorner:
          'Muévete a la izquierda hacia la esquina para comparar el 1 con el ' +
          'reinicio en 0.',
      },
      boardComplete: 'Tablero completado — continúa al siguiente tablero.',
      tutorialComplete:
        'Tutorial completado — no hace falta ningún movimiento más.',
    },
  },
};
