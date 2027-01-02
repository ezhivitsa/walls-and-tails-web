/**
 * Complete German (`Locale.DE`) message catalog and locale-aware sentence
 * builders (`src/i18n/locales/de.ts`).
 *
 * Uses concise German phrasing tuned against compound-word UI overflow,
 * native `Intl.PluralRules` 2-form plurals (`one`/`other`), and passes all
 * Board Guide and Interactive Tutorial invariants.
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

const DE_WALL_FORMS: PluralForms = {
  [PluralCategory.ONE]: 'Wand',
  [PluralCategory.OTHER]: 'Wände',
};

const DE_RED_WALL_FORMS: PluralForms = {
  [PluralCategory.ONE]: 'rote Wand',
  [PluralCategory.OTHER]: 'rote Wände',
};

const DE_POINT_FORMS: PluralForms = {
  [PluralCategory.ONE]: 'Punkt',
  [PluralCategory.OTHER]: 'Punkte',
};

const DE_BASE_POINT_FORMS: PluralForms = {
  [PluralCategory.ONE]: 'Basispunkt',
  [PluralCategory.OTHER]: 'Basispunkte',
};

const DE_TARGET_FORMS: PluralForms = {
  [PluralCategory.ONE]: 'Ziel',
  [PluralCategory.OTHER]: 'Ziele',
};

/** Returns German singular/plural wall noun (`Wand` / `Wände`). */
function pluralizeWalls(count: number): string {
  return selectPluralForm(Locale.DE, count, DE_WALL_FORMS);
}

/** Returns German colored wall phrase (`rote Wand` / `rote Wände`). */
function pluralizeRedWalls(count: number): string {
  return selectPluralForm(Locale.DE, count, DE_RED_WALL_FORMS);
}

/** Returns German singular/plural point noun (`Punkt` / `Punkte`). */
function pluralizePoints(count: number): string {
  return selectPluralForm(Locale.DE, count, DE_POINT_FORMS);
}

/** Returns German base-point phrase (`Basispunkt` / `Basispunkte`). */
function pluralizeBasePoints(count: number): string {
  return selectPluralForm(Locale.DE, count, DE_BASE_POINT_FORMS);
}

/** Returns German singular/plural target noun (`Ziel` / `Ziele`). */
function pluralizeTargets(count: number): string {
  return selectPluralForm(Locale.DE, count, DE_TARGET_FORMS);
}

/** Formats the positive capturable countdown window (`1`, `2 oder 1`, `1 bis N`). */
function formatCapturableRange(maxStep: number): string {
  assertMinInteger(maxStep, /* min= */ 1, 'maxStep');
  if (maxStep === 1) {
    return '1';
  }
  if (maxStep === 2) {
    return '2 oder 1';
  }
  return `1 bis ${maxStep}`;
}

/** Formats a German wall count phrase (`eine rote Wand`, `2 Wände`). */
function formatWallCountPhrase(count: number, includeColor: boolean): string {
  if (count === 1) {
    return includeColor ? 'eine rote Wand' : 'eine Wand';
  }
  const noun = includeColor ? pluralizeRedWalls(count) : pluralizeWalls(count);
  return `${count} ${noun}`;
}

/** Formats German HUD streak badge accessible label (`Serie: 3 Ziele, +1 Bonus`). */
function formatStreakAriaLabel({
  streak,
  bonus,
}: StreakAriaLabelParams): string {
  assertMinInteger(streak, /* min= */ 1, 'streak');
  assertMinInteger(bonus, /* min= */ 1, 'bonus');
  return `Serie: ${streak} ${pluralizeTargets(streak)}, +${bonus} Bonus`;
}

/** Formats German compact additive streak pill label (`+1 Serie`, `+2 Serie`). */
function formatStreakBonusLabel(bonus: number): string {
  assertMinInteger(bonus, /* min= */ 1, 'bonus');
  return `+${bonus} Serie`;
}

/** Formats polite German screen-reader text for a capture score notice. */
function formatCaptureAnnouncement(params: CaptureAnnouncementParams): string {
  assertValidCaptureAnnouncementParams(params);
  const parts = [`Plus ${params.total} ${pluralizePoints(params.total)}`];
  if (params.streak !== null) {
    parts.push(`Serie ${params.streak}, plus ${params.streakBonus} Bonus`);
  }
  if (params.hasTimeBonus) {
    parts.push('Tempobonus');
  }
  return parts.join(', ');
}

/** Formats German Board Guide copy for a reset-phase (`0`) head. */
function formatResetPhase(
  nextStart: number,
  hasTarget: boolean,
): LocalizedTitleDescription {
  assertMinInteger(nextStart, MIN_VALID_START_STEPS, 'nextStart');
  const lead = hasTarget
    ? 'Jeder freie Zug (auch durch deine eigene Spur oder das grüne Ziel) ' +
      'leert deine Spur ohne Fang und startet eine neue Runde mit neuem Ziel.'
    : 'Jeder freie Zug (auch durch deine eigene Spur) leert deine Spur ' +
      'und startet eine neue Runde.';
  return {
    title: '0 — Reset-Zug',
    description:
      `${lead} Deine nächste Startzahl steigt auf ${nextStart} (längere ` +
      'Spur) für 0 Punkte und setzt deine Serie zurück; rote Wände ' +
      'blockieren weiterhin.',
  };
}

/** Formats German Board Guide copy for a capture-phase (`1..2`) head. */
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
    ` (+1 je ${DEPTH_STEP_CAPTURES} Fänge, bis +${MAX_BASE_CAPTURE_SCORE}). ` +
    `Serien geben +1 ab ${MIN_STREAK_FOR_BONUS} und +${MAX_STREAK_BONUS} ab ` +
    `${STREAK_TIER_2_MIN} (die Hilfe streicht den Tempobonus dieser Runde). ` +
    'Deine Spur wird geleert; Wände und Spur blockieren.';
  if (!params.hasTarget) {
    const range = formatCapturableRange(params.maxSeizableStep);
    return {
      title: `${params.headNumber} — Fangbereich`,
      description:
        `Bei grünem Ziel bringt der Schritt darauf bei ${range} ` +
        `${pointsLabel}${scoringTail}`,
    };
  }
  return {
    title: `${params.headNumber} — Ziel offen`,
    description: `Ziehe auf das Ziel für ${pointsLabel}${scoringTail}`,
  };
}

/** Formats German Board Guide copy for a countdown-phase (`3+`) head. */
function formatCountdownPhase(
  params: Extract<
    StepPhaseMessageParams,
    { readonly phase: StepPhase.COUNTDOWN }
  >,
): LocalizedTitleDescription {
  assertMinInteger(params.headNumber, /* min= */ 1, 'headNumber');
  const range = formatCapturableRange(params.maxSeizableStep);
  const subject = params.hasTarget
    ? 'Das grüne Ziel ist gesperrt'
    : 'Grüne Ziele bleiben gesperrt';
  return {
    title: `${params.headNumber} — Erst herunterzählen`,
    description:
      `${subject}, bis deine aktive Zahl ${range} erreicht. Ziehe auf ` +
      'freie Felder zum Herunterzählen; rote Wände und deine Spur ' +
      'blockieren ebenfalls.',
  };
}

/** Dispatches German Board Guide step-phase guidance by `StepPhase`. */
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

/** Formats German display title for a `TargetType` legend or active target. */
function formatTargetLabel(targetType: TargetType, wallCount: number): string {
  assertMinInteger(wallCount, /* min= */ 1, 'wallCount');
  switch (targetType) {
    case TargetType.ADD_WALL:
      return `${formatWallCountPhrase(wallCount, /* includeColor= */ true)} dazu`;
    case TargetType.REMOVE_WALL:
      return `${formatWallCountPhrase(wallCount, /* includeColor= */ true)} weg`;
    case TargetType.ADD_TAIL_REMOVE_TWO_WALL:
      return `Längere Spur, ${formatWallCountPhrase(wallCount, /* includeColor= */ false)} weg`;
    case TargetType.REMOVE_TAIL_ADD_WALL:
      return `Kürzere Spur, ${formatWallCountPhrase(wallCount, /* includeColor= */ false)} dazu`;
    default: {
      const unexpected: never = targetType;
      throw new RangeError(`Unexpected target type: ${String(unexpected)}`);
    }
  }
}

/** Formats nominal German legend chip (`+1 Wand`, `+1 Start, -2 Wände`). */
function formatNominalTargetSummary(effect: TargetEffect): string {
  assertNonZeroInteger(effect.wallDelta, 'wallDelta');
  assertInteger(effect.startStepsDelta, 'startStepsDelta');
  const wallPart = `${formatSignedDelta(effect.wallDelta)} ${pluralizeWalls(effect.wallDelta)}`;
  if (effect.startStepsDelta === 0) {
    return wallPart;
  }
  const startPart = `${formatSignedDelta(effect.startStepsDelta)} Start`;
  return `${startPart}, ${wallPart}`;
}

/** Formats board-adjusted German wall part for an active target chip. */
function formatEffectiveWallSummary(
  params: EffectiveTargetSummaryParams,
): string {
  if (params.wallDelta > 0) {
    if (params.activeWallCount >= params.maxActiveWalls) {
      return 'keine neue Wand';
    }
    return `${formatSignedDelta(params.wallDelta)} ${pluralizeWalls(params.wallDelta)}`;
  }
  const actualRemoved = Math.min(
    Math.abs(params.wallDelta),
    params.activeWallCount,
  );
  if (actualRemoved === 0) {
    return '0 Wände entfernt';
  }
  return `-${actualRemoved} ${pluralizeWalls(actualRemoved)}`;
}

/** Formats board-adjusted German summary chip for an active target. */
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
      ? 'gleicher Start'
      : `${formatSignedDelta(actualStartDelta)} Start`;
  return `${startPart}, ${wallPart}`;
}

/** Builds the German wall-addition clause for an active target description. */
function describeAddWallMutation(
  params: ActiveTargetDescriptionParams,
): string {
  const { wallDelta, activeWallCount, maxActiveWalls } = params;
  if (activeWallCount > maxActiveWalls) {
    return (
      `behält alle ${activeWallCount} roten Wände ` +
      `(über dem Limit von ${maxActiveWalls}; keine neue Wand)`
    );
  }
  if (activeWallCount === maxActiveWalls) {
    return (
      `hält die roten Wände am Limit von ${maxActiveWalls} ` +
      '(keine neue Wand)'
    );
  }
  return (
    `fügt ${wallDelta} ${pluralizeRedWalls(wallDelta)} hinzu, sofern Platz ` +
    `ist (${activeWallCount} von ${maxActiveWalls} aktiv)`
  );
}

/** Builds the German wall-removal clause for an active target description. */
function describeRemoveWallMutation(
  params: ActiveTargetDescriptionParams,
): string {
  const { wallDelta, activeWallCount } = params;
  const removed = Math.abs(wallDelta);
  if (activeWallCount === 0) {
    return (
      `entfernt ${removed} ${pluralizeRedWalls(removed)}, falls vorhanden ` +
      '(noch keine aktiv)'
    );
  }
  const actualRemoved = Math.min(removed, activeWallCount);
  const contextNote =
    actualRemoved < removed
      ? `nur ${activeWallCount} aktiv; sonst ${removed}`
      : `aktuell ${activeWallCount} aktiv`;
  return (
    `entfernt ${actualRemoved} ${pluralizeRedWalls(actualRemoved)} ` +
    `(${contextNote})`
  );
}

/** Builds the German wall-mutation clause for an active target description. */
function describeWallMutation(params: ActiveTargetDescriptionParams): string {
  return params.wallDelta > 0
    ? describeAddWallMutation(params)
    : describeRemoveWallMutation(params);
}

/** Builds the German starting-number clause for an active target description. */
function describeStartStepsMutation(
  params: ActiveTargetDescriptionParams,
): string {
  const { startStepsDelta, startSteps, nextStart, minStartSteps } = params;
  if (startStepsDelta === 0) {
    return `lässt deine Startzahl bei ${startSteps}`;
  }
  if (nextStart > startSteps) {
    return `erhöht deine nächste Startzahl von ${startSteps} auf ${nextStart}`;
  }
  if (nextStart < startSteps) {
    return (
      `senkt deine nächste Startzahl von ${startSteps} auf ${nextStart} ` +
      `(Minimum ${minStartSteps})`
    );
  }
  if (startSteps < minStartSteps) {
    return (
      `lässt deine Startzahl bei ${startSteps} ` +
      `(Senkungen stoppen bei ${minStartSteps})`
    );
  }
  return `lässt deine Startzahl bei ${startSteps} (Minimum ${minStartSteps})`;
}

/** Builds the complete German active target explanation sentence. */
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
    `Dieses Ziel zu fangen ${describeWallMutation(params)} und ` +
    `${describeStartStepsMutation(params)}.`
  );
}

/** Builds the German outer-edge wrap-around reminder section. */
function formatWrapReminder(
  params: WrapReminderParams,
): LocalizedTitleDescription {
  return {
    title: 'Ränder sind verbunden',
    description: params.hasWrapWalls
      ? 'Ein Zug über einen Außenrand führt zur gegenüberliegenden Seite ' +
        'des Spielfelds. Eine rote Wand am Außenrand erscheint auf beiden ' +
        'gegenüberliegenden Rändern und blockiert dort den Übergang.'
      : 'Ein Zug über einen Außenrand führt zur gegenüberliegenden Seite ' +
        'des Spielfelds, solange keine rote Wand dieses Randfeld blockiert.',
  };
}

/** Formats accessible German tutorial progress copy (`Spielfeld 1 von 3`). */
function formatTutorialProgressAriaLabel(
  params: TutorialProgressParams,
): string {
  assertMinInteger(params.boardNumber, /* min= */ 1, 'boardNumber');
  assertMinInteger(params.totalBoards, params.boardNumber, 'totalBoards');
  return `Spielfeld ${params.boardNumber} von ${params.totalBoards}`;
}

/** Formats German tutorial Board 1 initial countdown prompt. */
function formatWrapCountdownPrompt(maxSeizableStep: number): string {
  const range = formatCapturableRange(maxSeizableStep);
  return (
    `Zähle auf ${range} herunter, bevor du das grüne Ziel fängst. Ziehe ` +
    'zuerst nach oben.'
  );
}

/** Formats German tutorial Board 1 capture completion prompt. */
function formatWrapCompletePrompt(points: number): string {
  assertMinInteger(points, /* min= */ 1, 'points');
  return (
    `Gefangen für +${points} ${pluralizePoints(points)}! Deine Spur ist ` +
    'geleert und das rote + im grünen Ziel hat eine neue rote Wand erzeugt.'
  );
}

/** Formats German tutorial Board 2 post-reset completion prompt. */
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
    'Reset! Der Zug von 0 hat deine Spur für 0 Punkte geleert und deine ' +
    `Startzahl von ${params.fromStartSteps} auf ${params.toStartSteps} erhöht.`
  );
}

/** Formats German tutorial Board 3 initial corner-entry prompt. */
function formatTrapEnterCornerPrompt(startSteps: number): string {
  assertMinInteger(startSteps, MIN_VALID_START_STEPS, 'startSteps');
  return (
    `Gleiche Ecke, aber deine Startzahl ist ${startSteps}. Ziehe nach ` +
    'links und sieh, was bei 1 passiert.'
  );
}

/** Formats German tutorial locked-target blocked feedback. */
function formatLockedTargetFeedback(
  params: TutorialLockedTargetParams,
): string {
  const range = formatCapturableRange(params.maxSeizableStep);
  assertMinInteger(params.headNumber, params.maxSeizableStep + 1, 'headNumber');
  return (
    `Bei Zahl ${params.headNumber} gesperrt — zähle zuerst auf ${range} ` +
    'herunter.'
  );
}

/** Formats German restart-confirmation body prose for a positive score. */
function formatRestartDescription(score: number): string {
  assertMinInteger(score, /* min= */ 1, 'score');
  return (
    `Dein aktuelles Spiel (${score} ${pluralizePoints(score)}) endet. Dein ` +
    'Ergebnis kommt in die Bestenliste, wenn es die Top 10 erreicht.'
  );
}

/** Formats German new-game confirmation body prose for a positive saved score. */
function formatNewGameDescription(score: number): string {
  assertMinInteger(score, /* min= */ 1, 'score');
  return (
    `Dein gespeichertes Spiel (${score} ${pluralizePoints(score)}) endet. ` +
    'Dein Ergebnis kommt in die Bestenliste, wenn es die Top 10 erreicht.'
  );
}

/** Static compile-time-verified German (`de`) message catalog. */
export const DE_MESSAGES: MessageCatalog = {
  document: {
    title: 'Walls and Tails — 6×6-Rätsel',
  },
  canvas: {
    ariaLabel: 'Spielfeld von Walls and Tails',
  },
  sound: {
    announcementOn: 'Soundeffekte ein',
    announcementOff: 'Soundeffekte aus',
  },
  menu: {
    brandTitle: 'Walls and Tails',
    subtitle: '6×6-Torus-Rätsel',
    sectionAriaLabel: 'Hauptmenü',
    actionsAriaLabel: 'Hauptaktionen',
    newGame: 'Neues Spiel',
    continueGame: 'Fortsetzen',
    leaderboard: 'Bestenliste',
    howToPlay: 'Spielanleitung',
    settings: 'Einstellungen',
  },
  hud: {
    scoreLabel: 'Punkte:',
    openSettingsLabel: 'Einstellungen öffnen',
    settingsTitle: 'Einstellungen',
    openBoardGuideLabel: 'Feldhilfe öffnen',
    boardGuideTitle: 'Feldhilfe',
    openMainMenuLabel: 'Hauptmenü öffnen',
    restartGameLabel: 'Spiel neu starten',
    formatStreakAriaLabel,
  },
  scoreNotice: {
    fastLabel: 'Schnell',
    formatStreakBonusLabel,
    formatCaptureAnnouncement,
  },
  gameOver: {
    title: 'Spiel vorbei',
    finalScoreLabel: 'Endergebnis',
    targetsLabel: 'Ziele:',
    bestStreakLabel: 'Beste Serie:',
    tryAgain: 'Nochmal spielen',
    goToMenu: 'Hauptmenü',
  },
  confirmReset: {
    restartTitle: 'Spiel neu starten?',
    restartConfirm: 'Neu starten',
    restartCancel: 'Weiterspielen',
    formatRestartDescription,
    newGameTitle: 'Neues Spiel starten?',
    newGameConfirm: 'Neues Spiel',
    newGameCancel: 'Abbrechen',
    formatNewGameDescription,
  },
  analyticsConsent: {
    title: 'Walls and Tails verbessern helfen?',
    description:
      'Anonyme Nutzungsstatistik über Google Analytics erlauben (Besuche und ' +
      'Spielmeilensteine, ohne Werbung oder persönliche Daten). Jederzeit in ' +
      'den Einstellungen änderbar.',
    accept: 'Zustimmen',
    decline: 'Ablehnen',
  },
  leaderboard: {
    title: 'Bestenliste',
    subtitle: 'Top 10 Punkte',
    listAriaLabel: 'Top 10 Punkte',
    emptyRowLabel: 'Leer',
    backToMenu: 'Hauptmenü',
    datePlaceholder: '--.--.----',
  },
  settings: {
    title: 'Einstellungen',
    subtitle: 'Ton & Sprache',
    subtitleWithPrivacy: 'Ton, Sprache & Datenschutz',
    soundLabel: 'Soundeffekte',
    soundOn: 'Ein',
    soundOff: 'Aus',
    languageLabel: 'Sprache',
    analyticsLabel: 'Nutzungsstatistik',
    analyticsDescription: 'Anonyme Spielstatistik über Google Analytics',
    analyticsOn: 'Ein',
    analyticsOff: 'Aus',
    backToMenu: 'Hauptmenü',
    closeButton: 'Schließen',
  },
  boardGuide: {
    title: 'Feldhilfe',
    bodyAriaLabel: 'Feldregeln',
    currentStepEyebrow: 'Aktueller Schritt',
    activeTargetEyebrow: 'Aktives Ziel',
    boardEdgesEyebrow: 'Feldränder',
    targetGlyphsEyebrow: 'Zielsymbole',
    closeButton: 'Schließen',
    formatStepPhase,
    formatTargetLabel,
    formatNominalTargetSummary,
    formatEffectiveTargetSummary,
    formatActiveTargetDescription,
    formatWrapReminder,
  },
  tutorial: {
    chrome: {
      regionAriaLabel: 'Interaktives Tutorial',
      instructionsAriaLabel: 'Tutorial-Anweisungen',
      skipButton: 'Überspringen',
      formatProgressAriaLabel: formatTutorialProgressAriaLabel,
    },
    titles: {
      wrapAndCapture: 'Ränder & Ziel fangen',
      zeroStepReset: 'Reset bei Schritt 0',
      trappedGameOver: 'Blockiert ab 1 = Aus',
    },
    proceedLabels: {
      nextBoard: 'Weiter',
      startPlaying: 'Jetzt spielen',
      backToMenu: 'Zum Menü',
    },
    prompts: {
      wrapCountdown: formatWrapCountdownPrompt,
      wrapCrossEdge:
        'Außenränder führen zur Gegenseite. Ziehe nach rechts über den Rand.',
      wrapCapture:
        'Deine Zahl ist 1 — das grüne Ziel ist offen! Ziehe nach unten, um ' +
        'es zu fangen.',
      wrapComplete: formatWrapCompletePrompt,
      resetEnterCorner:
        'Ziehe nach links in die ummauerte Ecke, um 0 zu erreichen.',
      resetExitThroughTail:
        'Bei 0 kannst du durch deine Spur ziehen, um zurückzusetzen! Ziehe ' +
        'nach rechts oder unten.',
      resetComplete: formatResetCompletePrompt,
      trapEnterCorner: formatTrapEnterCornerPrompt,
      trapComplete:
        'Bei 1 blockiert — Spiel vorbei! Anders als 0 dürfen Zahlen ab 1 ' +
        'deine Spur nicht kreuzen. Du bist bereit zum Spielen.',
    },
    feedback: {
      lockedTarget: formatLockedTargetFeedback,
      blockedByWallAtZero:
        'Rote Wände blockieren auch bei 0 — ziehe stattdessen durch deine ' +
        'Spur.',
      blockedByWall: 'Eine rote Wand blockiert diese Seite.',
      blockedByTail: 'Deine eigene Spur blockiert ab Zahl 1 — folge dem Pfeil.',
      offPath: {
        wrapCountdown:
          'Ziehe zuerst nach oben, um nahe dem Rand herunterzuzählen.',
        wrapCrossEdge:
          'Ziehe nach rechts über den Außenrand auf die Gegenseite.',
        wrapCapture: 'Ziehe nach unten auf das grüne Ziel, um es zu fangen.',
        resetEnterCorner: 'Ziehe nach links in das Eckfeld, um 0 zu erreichen.',
        trapEnterCorner:
          'Ziehe nach links in das Eckfeld, um 1 mit dem 0-Reset zu ' +
          'vergleichen.',
      },
      boardComplete: 'Dieses Spielfeld ist fertig — weiter zum nächsten.',
      tutorialComplete: 'Tutorial abgeschlossen — keine weiteren Züge nötig.',
    },
  },
};
