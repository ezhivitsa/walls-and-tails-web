/**
 * Complete French (`Locale.FR`) message catalog and locale-aware sentence
 * builders (`src/i18n/locales/fr.ts`).
 *
 * Uses standard French `Intl.PluralRules` rules (`0 -> one`, `1 -> one`,
 * `2+ -> other`, emitting `0 point`, `1 point`, `2 points`), concise UI
 * labels, and passes all Board Guide and Interactive Tutorial invariants.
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

const FR_WALL_FORMS: PluralForms = {
  [PluralCategory.ONE]: 'mur',
  [PluralCategory.OTHER]: 'murs',
};

const FR_RED_WALL_FORMS: PluralForms = {
  [PluralCategory.ONE]: 'mur rouge',
  [PluralCategory.OTHER]: 'murs rouges',
};

const FR_POINT_FORMS: PluralForms = {
  [PluralCategory.ONE]: 'point',
  [PluralCategory.OTHER]: 'points',
};

const FR_BASE_POINT_FORMS: PluralForms = {
  [PluralCategory.ONE]: 'point de base',
  [PluralCategory.OTHER]: 'points de base',
};

const FR_TARGET_FORMS: PluralForms = {
  [PluralCategory.ONE]: 'cible',
  [PluralCategory.OTHER]: 'cibles',
};

const FR_ACTIVE_WALL_FORMS: PluralForms = {
  [PluralCategory.ONE]: 'actif',
  [PluralCategory.OTHER]: 'actifs',
};

/** Returns French singular/plural wall noun (`mur` / `murs`, with `0 -> mur`). */
function pluralizeWalls(count: number): string {
  return selectPluralForm(Locale.FR, count, FR_WALL_FORMS);
}

/** Returns French colored wall phrase (`mur rouge` / `murs rouges`). */
function pluralizeRedWalls(count: number): string {
  return selectPluralForm(Locale.FR, count, FR_RED_WALL_FORMS);
}

/** Returns French singular/plural point noun (`point` / `points`, with `0 -> point`). */
function pluralizePoints(count: number): string {
  return selectPluralForm(Locale.FR, count, FR_POINT_FORMS);
}

/** Returns French base-point phrase (`point de base` / `points de base`). */
function pluralizeBasePoints(count: number): string {
  return selectPluralForm(Locale.FR, count, FR_BASE_POINT_FORMS);
}

/** Returns French singular/plural target noun (`cible` / `cibles`). */
function pluralizeTargets(count: number): string {
  return selectPluralForm(Locale.FR, count, FR_TARGET_FORMS);
}

/** Formats the positive capturable countdown window (`1`, `2 ou 1`, `1 à N`). */
function formatCapturableRange(maxStep: number): string {
  assertMinInteger(maxStep, /* min= */ 1, 'maxStep');
  if (maxStep === 1) {
    return '1';
  }
  if (maxStep === 2) {
    return '2 ou 1';
  }
  return `1 à ${maxStep}`;
}

/** Formats a French wall count phrase (`un mur rouge`, `2 murs`). */
function formatWallCountPhrase(count: number, includeColor: boolean): string {
  if (count === 1) {
    return includeColor ? 'un mur rouge' : 'un mur';
  }
  const noun = includeColor ? pluralizeRedWalls(count) : pluralizeWalls(count);
  return `${count} ${noun}`;
}

/** Formats French HUD streak badge accessible label (`Série : 3 cibles, bonus +1`). */
function formatStreakAriaLabel({
  streak,
  bonus,
}: StreakAriaLabelParams): string {
  assertMinInteger(streak, /* min= */ 1, 'streak');
  assertMinInteger(bonus, /* min= */ 1, 'bonus');
  return `Série\u00A0: ${streak} ${pluralizeTargets(streak)}, bonus +${bonus}`;
}

/** Formats French compact additive streak pill label (`+1 série`, `+2 série`). */
function formatStreakBonusLabel(bonus: number): string {
  assertMinInteger(bonus, /* min= */ 1, 'bonus');
  return `+${bonus} série`;
}

/** Formats polite French screen-reader text for a capture score notice. */
function formatCaptureAnnouncement(params: CaptureAnnouncementParams): string {
  assertValidCaptureAnnouncementParams(params);
  const parts = [`Plus ${params.total} ${pluralizePoints(params.total)}`];
  if (params.streak !== null) {
    parts.push(`série ${params.streak}, bonus plus ${params.streakBonus}`);
  }
  if (params.hasTimeBonus) {
    parts.push('bonus rapide');
  }
  return parts.join(', ');
}

/** Formats French Board Guide copy for a reset-phase (`0`) head. */
function formatResetPhase(
  nextStart: number,
  hasTarget: boolean,
): LocalizedTitleDescription {
  assertMinInteger(nextStart, MIN_VALID_START_STEPS, 'nextStart');
  const lead = hasTarget
    ? 'Tout déplacement libre (même à travers votre propre queue ou la ' +
      'cible verte) efface votre queue sans capturer la cible actuelle et ' +
      'lance une nouvelle manche avec une autre cible.'
    : 'Tout déplacement libre (même à travers votre propre queue) efface ' +
      'votre queue et lance une nouvelle manche.';
  return {
    title: '0 — Coup de réinitialisation',
    description:
      `${lead} Votre prochain nombre de départ passe à ${nextStart} (queue ` +
      'plus longue) pour 0 point et remet votre série à zéro\u00A0; les ' +
      'murs rouges bloquent toujours.',
  };
}

/** Formats French Board Guide copy for a capture-phase (`1..2`) head. */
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
    ` (+1 toutes les ${DEPTH_STEP_CAPTURES} captures, jusqu'à ` +
    `+${MAX_BASE_CAPTURE_SCORE}). La série ajoute +1 dès ` +
    `${MIN_STREAK_FOR_BONUS} et +${MAX_STREAK_BONUS} dès ` +
    `${STREAK_TIER_2_MIN} (le guide annule le bonus de vitesse de cette ` +
    'manche). Cela efface votre queue\u00A0; les murs et votre queue bloquent.';
  if (!params.hasTarget) {
    const range = formatCapturableRange(params.maxSeizableStep);
    return {
      title: `${params.headNumber} — Zone de capture`,
      description:
        `Avec une cible verte, marcher dessus à ${range} rapporte ` +
        `${pointsLabel}${scoringTail}`,
    };
  }
  return {
    title: `${params.headNumber} — Cible ouverte`,
    description: `Marchez sur la cible pour gagner ${pointsLabel}${scoringTail}`,
  };
}

/** Formats French Board Guide copy for a countdown-phase (`3+`) head. */
function formatCountdownPhase(
  params: Extract<
    StepPhaseMessageParams,
    { readonly phase: StepPhase.COUNTDOWN }
  >,
): LocalizedTitleDescription {
  assertMinInteger(params.headNumber, /* min= */ 1, 'headNumber');
  const range = formatCapturableRange(params.maxSeizableStep);
  const subject = params.hasTarget
    ? 'La cible verte est bloquée'
    : 'Les cibles vertes restent bloquées';
  return {
    title: `${params.headNumber} — Réduisez d'abord le nombre`,
    description:
      `${subject} jusqu'à ce que votre nombre actif atteigne ${range}. ` +
      'Avancez sur les cases libres pour décompter\u00A0; les murs rouges ' +
      'et votre queue bloquent aussi.',
  };
}

/** Dispatches French Board Guide step-phase guidance by `StepPhase`. */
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

/** Formats French display title for a `TargetType` legend or active target. */
function formatTargetLabel(targetType: TargetType, wallCount: number): string {
  assertMinInteger(wallCount, /* min= */ 1, 'wallCount');
  switch (targetType) {
    case TargetType.ADD_WALL:
      return `Ajouter ${formatWallCountPhrase(wallCount, /* includeColor= */ true)}`;
    case TargetType.REMOVE_WALL:
      return `Retirer ${formatWallCountPhrase(wallCount, /* includeColor= */ true)}`;
    case TargetType.ADD_TAIL_REMOVE_TWO_WALL:
      return `Queue plus longue, retirer ${formatWallCountPhrase(wallCount, /* includeColor= */ false)}`;
    case TargetType.REMOVE_TAIL_ADD_WALL:
      return `Queue plus courte, ajouter ${formatWallCountPhrase(wallCount, /* includeColor= */ false)}`;
    default: {
      const unexpected: never = targetType;
      throw new RangeError(`Unexpected target type: ${String(unexpected)}`);
    }
  }
}

/** Formats nominal French legend chip (`+1 mur`, `+1 départ, -2 murs`). */
function formatNominalTargetSummary(effect: TargetEffect): string {
  assertNonZeroInteger(effect.wallDelta, 'wallDelta');
  assertInteger(effect.startStepsDelta, 'startStepsDelta');
  const wallPart = `${formatSignedDelta(effect.wallDelta)} ${pluralizeWalls(effect.wallDelta)}`;
  if (effect.startStepsDelta === 0) {
    return wallPart;
  }
  const startPart = `${formatSignedDelta(effect.startStepsDelta)} départ`;
  return `${startPart}, ${wallPart}`;
}

/** Formats board-adjusted French wall part for an active target chip. */
function formatEffectiveWallSummary(
  params: EffectiveTargetSummaryParams,
): string {
  if (params.wallDelta > 0) {
    if (params.activeWallCount >= params.maxActiveWalls) {
      return 'aucun nouveau mur';
    }
    return `${formatSignedDelta(params.wallDelta)} ${pluralizeWalls(params.wallDelta)}`;
  }
  const actualRemoved = Math.min(
    Math.abs(params.wallDelta),
    params.activeWallCount,
  );
  if (actualRemoved === 0) {
    return '0 mur retiré';
  }
  return `-${actualRemoved} ${pluralizeWalls(actualRemoved)}`;
}

/** Formats board-adjusted French summary chip for an active target. */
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
      ? 'même départ'
      : `${formatSignedDelta(actualStartDelta)} départ`;
  return `${startPart}, ${wallPart}`;
}

/** Builds the French wall-addition clause for an active target description. */
function describeAddWallMutation(
  params: ActiveTargetDescriptionParams,
): string {
  const { wallDelta, activeWallCount, maxActiveWalls } = params;
  if (activeWallCount > maxActiveWalls) {
    return (
      `conserve les ${activeWallCount} ${pluralizeRedWalls(activeWallCount)} ` +
      `(au-dessus de la limite de ${maxActiveWalls}\u00A0; aucun mur ajouté)`
    );
  }
  if (activeWallCount === maxActiveWalls) {
    return (
      `maintient les murs rouges à la limite de ${maxActiveWalls} ` +
      '(aucun mur ajouté)'
    );
  }
  return (
    `ajoute ${wallDelta} ${pluralizeRedWalls(wallDelta)} si une place est ` +
    `libre (${activeWallCount} sur ${maxActiveWalls} actifs)`
  );
}

/** Builds the French wall-removal clause for an active target description. */
function describeRemoveWallMutation(
  params: ActiveTargetDescriptionParams,
): string {
  const { wallDelta, activeWallCount } = params;
  const removed = Math.abs(wallDelta);
  if (activeWallCount === 0) {
    return (
      `retire ${removed} ${pluralizeRedWalls(removed)} s'il y en a ` +
      '(aucun actif pour le moment)'
    );
  }
  const actualRemoved = Math.min(removed, activeWallCount);
  const activeLabel = selectPluralForm(
    Locale.FR,
    activeWallCount,
    FR_ACTIVE_WALL_FORMS,
  );
  const contextNote =
    actualRemoved < removed
      ? `seulement ${activeWallCount} ${activeLabel}\u00A0; normalement ${removed}`
      : `${activeWallCount} ${activeLabel} actuellement`;
  return (
    `retire ${actualRemoved} ${pluralizeRedWalls(actualRemoved)} ` +
    `(${contextNote})`
  );
}

/** Builds the French wall-mutation clause for an active target description. */
function describeWallMutation(params: ActiveTargetDescriptionParams): string {
  return params.wallDelta > 0
    ? describeAddWallMutation(params)
    : describeRemoveWallMutation(params);
}

/** Builds the French starting-number clause for an active target description. */
function describeStartStepsMutation(
  params: ActiveTargetDescriptionParams,
): string {
  const { startStepsDelta, startSteps, nextStart, minStartSteps } = params;
  if (startStepsDelta === 0) {
    return `garde votre nombre de départ à ${startSteps}`;
  }
  if (nextStart > startSteps) {
    return `augmente votre prochain nombre de départ de ${startSteps} à ${nextStart}`;
  }
  if (nextStart < startSteps) {
    return (
      `réduit votre prochain nombre de départ de ${startSteps} à ` +
      `${nextStart} (minimum ${minStartSteps})`
    );
  }
  if (startSteps < minStartSteps) {
    return (
      `garde votre nombre de départ à ${startSteps} ` +
      `(les réductions s'arrêtent à ${minStartSteps})`
    );
  }
  return (
    `garde votre nombre de départ à ${startSteps} ` +
    `(minimum ${minStartSteps})`
  );
}

/** Builds the complete French active target explanation sentence. */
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
    `Capturer cette cible ${describeWallMutation(params)} et ` +
    `${describeStartStepsMutation(params)}.`
  );
}

/** Builds the French outer-edge wrap-around reminder section. */
function formatWrapReminder(
  params: WrapReminderParams,
): LocalizedTitleDescription {
  return {
    title: 'Les bords se rejoignent',
    description: params.hasWrapWalls
      ? 'Franchir un bord extérieur vous fait apparaître du côté opposé du ' +
        'plateau. Un mur rouge sur un bord extérieur est dessiné sur les ' +
        'deux bords opposés et bloque le passage sur cette case.'
      : 'Franchir un bord extérieur vous fait apparaître du côté opposé du ' +
        'plateau, sauf si un mur rouge bloque cette case de bordure.',
  };
}

/** Formats accessible French tutorial progress copy (`Plateau 1 sur 3`). */
function formatTutorialProgressAriaLabel(
  params: TutorialProgressParams,
): string {
  assertMinInteger(params.boardNumber, /* min= */ 1, 'boardNumber');
  assertMinInteger(params.totalBoards, params.boardNumber, 'totalBoards');
  return `Plateau ${params.boardNumber} sur ${params.totalBoards}`;
}

/** Formats French tutorial Board 1 initial countdown prompt. */
function formatWrapCountdownPrompt(maxSeizableStep: number): string {
  const range = formatCapturableRange(maxSeizableStep);
  return (
    `Descendez à ${range} avant de capturer la cible verte. Avancez ` +
    "d'abord vers le haut."
  );
}

/** Formats French tutorial Board 1 capture completion prompt. */
function formatWrapCompletePrompt(points: number): string {
  assertMinInteger(points, /* min= */ 1, 'points');
  return (
    `Capturée pour +${points} ${pluralizePoints(points)}\u00A0! Votre queue ` +
    "s'est effacée et le + rouge dans la cible verte a ajouté un nouveau " +
    'mur rouge.'
  );
}

/** Formats French tutorial Board 2 post-reset completion prompt. */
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
    'Réinitialisation\u00A0! Partir de 0 a effacé votre queue pour 0 point ' +
    `et augmenté votre nombre de départ de ${params.fromStartSteps} à ` +
    `${params.toStartSteps}.`
  );
}

/** Formats French tutorial Board 3 initial corner-entry prompt. */
function formatTrapEnterCornerPrompt(startSteps: number): string {
  assertMinInteger(startSteps, MIN_VALID_START_STEPS, 'startSteps');
  return (
    `Même coin, mais votre nombre de départ est ${startSteps}. Allez à ` +
    'gauche pour voir ce qui se passe à 1.'
  );
}

/** Formats French tutorial locked-target blocked feedback. */
function formatLockedTargetFeedback(
  params: TutorialLockedTargetParams,
): string {
  const range = formatCapturableRange(params.maxSeizableStep);
  assertMinInteger(params.headNumber, params.maxSeizableStep + 1, 'headNumber');
  return (
    `Bloqué tant que votre nombre est ${params.headNumber} — descendez ` +
    `d'abord à ${range}.`
  );
}

/** Formats French restart-confirmation body prose for a positive score. */
function formatRestartDescription(score: number): string {
  assertMinInteger(score, /* min= */ 1, 'score');
  return (
    `Votre partie en cours (${score} ${pluralizePoints(score)}) prendra fin. ` +
    "Le score entrera au classement s'il atteint le top 10."
  );
}

/** Formats French new-game confirmation body prose for a positive saved score. */
function formatNewGameDescription(score: number): string {
  assertMinInteger(score, /* min= */ 1, 'score');
  return (
    `Votre partie sauvegardée (${score} ${pluralizePoints(score)}) prendra ` +
    "fin. Le score entrera au classement s'il atteint le top 10."
  );
}

/** Static compile-time-verified French (`fr`) message catalog. */
export const FR_MESSAGES: MessageCatalog = {
  document: {
    title: 'Walls and Tails — Casse-tête 6×6',
  },
  canvas: {
    ariaLabel: 'Plateau de jeu Walls and Tails',
  },
  sound: {
    announcementOn: 'Effets sonores activés',
    announcementOff: 'Effets sonores désactivés',
  },
  menu: {
    brandTitle: 'Walls and Tails',
    subtitle: 'Casse-tête 6×6 sur tore',
    sectionAriaLabel: 'Menu principal',
    actionsAriaLabel: 'Actions principales',
    newGame: 'Nouvelle partie',
    continueGame: 'Continuer',
    leaderboard: 'Classement',
    howToPlay: 'Comment jouer',
    settings: 'Paramètres',
  },
  hud: {
    scoreLabel: 'Score\u00A0:',
    openSettingsLabel: 'Ouvrir les paramètres',
    settingsTitle: 'Paramètres',
    openBoardGuideLabel: 'Ouvrir le guide du plateau',
    boardGuideTitle: 'Guide du plateau',
    openMainMenuLabel: 'Ouvrir le menu principal',
    restartGameLabel: 'Recommencer la partie',
    formatStreakAriaLabel,
  },
  scoreNotice: {
    fastLabel: 'Rapide',
    formatStreakBonusLabel,
    formatCaptureAnnouncement,
  },
  gameOver: {
    title: 'Partie terminée',
    finalScoreLabel: 'Score final',
    targetsLabel: 'Cibles\u00A0:',
    bestStreakLabel: 'Meilleure série\u00A0:',
    tryAgain: 'Rejouer',
    goToMenu: 'Menu principal',
  },
  confirmReset: {
    restartTitle: 'Recommencer la partie\u00A0?',
    restartConfirm: 'Recommencer',
    restartCancel: 'Continuer',
    formatRestartDescription,
    newGameTitle: 'Nouvelle partie\u00A0?',
    newGameConfirm: 'Nouvelle partie',
    newGameCancel: 'Annuler',
    formatNewGameDescription,
  },
  analyticsConsent: {
    title: 'Aider à améliorer Walls and Tails\u00A0?',
    description:
      'Autoriser des statistiques anonymes via Google Analytics (visites et ' +
      'étapes de jeu, sans publicité ni données personnelles). Modifiable à ' +
      'tout moment dans Paramètres.',
    accept: 'Accepter',
    decline: 'Refuser',
  },
  leaderboard: {
    title: 'Classement',
    subtitle: 'Top 10 scores',
    listAriaLabel: 'Top 10 scores',
    emptyRowLabel: 'Vide',
    backToMenu: 'Menu principal',
    datePlaceholder: '--/--/----',
  },
  settings: {
    title: 'Paramètres',
    subtitle: 'Audio et langue',
    subtitleWithPrivacy: 'Audio, langue et confidentialité',
    soundLabel: 'Effets sonores',
    soundOn: 'Activé',
    soundOff: 'Coupé',
    languageLabel: 'Langue',
    analyticsLabel: "Statistiques d'usage",
    analyticsDescription: 'Statistiques anonymes via Google Analytics',
    analyticsOn: 'Activé',
    analyticsOff: 'Désactivé',
    backToMenu: 'Menu principal',
    closeButton: 'Fermer',
  },
  boardGuide: {
    title: 'Guide du plateau',
    bodyAriaLabel: 'Règles du plateau',
    currentStepEyebrow: 'Étape actuelle',
    activeTargetEyebrow: 'Cible active',
    boardEdgesEyebrow: 'Bords du plateau',
    targetGlyphsEyebrow: 'Icônes des cibles',
    closeButton: 'Fermer',
    formatStepPhase,
    formatTargetLabel,
    formatNominalTargetSummary,
    formatEffectiveTargetSummary,
    formatActiveTargetDescription,
    formatWrapReminder,
  },
  tutorial: {
    chrome: {
      regionAriaLabel: 'Tutoriel interactif',
      instructionsAriaLabel: 'Instructions du tutoriel',
      skipButton: 'Passer',
      formatProgressAriaLabel: formatTutorialProgressAriaLabel,
    },
    titles: {
      wrapAndCapture: 'Bords et capture',
      zeroStepReset: 'Réinitialisation à 0',
      trappedGameOver: 'Bloqué à 1+ = Fin',
    },
    proceedLabels: {
      nextBoard: 'Suivant',
      startPlaying: 'Commencer',
      backToMenu: 'Retour au menu',
    },
    prompts: {
      wrapCountdown: formatWrapCountdownPrompt,
      wrapCrossEdge:
        'Les bords extérieurs mènent au côté opposé. Allez à droite pour ' +
        'franchir le bord.',
      wrapCapture:
        'Votre nombre est 1 — la cible verte est ouverte\u00A0! Descendez ' +
        'pour la capturer.',
      wrapComplete: formatWrapCompletePrompt,
      resetEnterCorner:
        'Allez à gauche dans le coin entouré de murs pour atteindre 0.',
      resetExitThroughTail:
        'À 0, vous pouvez traverser votre propre queue pour ' +
        'réinitialiser\u00A0! Allez à droite ou vers le bas.',
      resetComplete: formatResetCompletePrompt,
      trapEnterCorner: formatTrapEnterCornerPrompt,
      trapComplete:
        'Bloqué à 1 — Partie terminée\u00A0! Contrairement à 0, les nombres ' +
        '1 et plus ne peuvent pas traverser votre queue. Vous êtes prêt à ' +
        'jouer.',
    },
    feedback: {
      lockedTarget: formatLockedTargetFeedback,
      blockedByWallAtZero:
        'Les murs rouges bloquent même à 0 — traversez plutôt votre queue.',
      blockedByWall: 'Un mur rouge bloque ce côté.',
      blockedByTail:
        'Votre propre queue vous bloque tant que votre nombre est 1 ou plus ' +
        '— suivez la flèche.',
      offPath: {
        wrapCountdown:
          "Avancez d'abord vers le haut pour décompter près du bord.",
        wrapCrossEdge:
          'Allez à droite au-delà du bord extérieur pour passer du côté ' +
          'opposé.',
        wrapCapture: 'Descendez sur la cible verte pour la capturer.',
        resetEnterCorner:
          'Allez à gauche dans la case du coin pour atteindre 0.',
        trapEnterCorner:
          'Allez à gauche dans le coin pour comparer 1 avec la ' +
          'réinitialisation à 0.',
      },
      boardComplete: 'Ce plateau est terminé — passez au plateau suivant.',
      tutorialComplete:
        "Tutoriel terminé — aucun autre déplacement n'est nécessaire.",
    },
  },
};
