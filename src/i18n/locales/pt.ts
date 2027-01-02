/**
 * Complete Brazilian Portuguese (`Locale.PT`, `pt-BR`) message catalog and
 * locale-aware sentence builders (`src/i18n/locales/pt.ts`).
 *
 * Explicitly maps integer `0` to plural nouns (`0 pontos`, `0 paredes`) even
 * though Unicode CLDR `pt-BR` classifies `i = 0..1` as `PluralCategory.ONE`,
 * matching natural Portuguese integer grammar.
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

const PT_WALL_FORMS: PluralForms = {
  [PluralCategory.ONE]: 'parede',
  [PluralCategory.OTHER]: 'paredes',
};

const PT_RED_WALL_FORMS: PluralForms = {
  [PluralCategory.ONE]: 'parede vermelha',
  [PluralCategory.OTHER]: 'paredes vermelhas',
};

const PT_POINT_FORMS: PluralForms = {
  [PluralCategory.ONE]: 'ponto',
  [PluralCategory.OTHER]: 'pontos',
};

const PT_BASE_POINT_FORMS: PluralForms = {
  [PluralCategory.ONE]: 'ponto base',
  [PluralCategory.OTHER]: 'pontos base',
};

const PT_TARGET_FORMS: PluralForms = {
  [PluralCategory.ONE]: 'alvo',
  [PluralCategory.OTHER]: 'alvos',
};

const PT_ACTIVE_WALL_FORMS: PluralForms = {
  [PluralCategory.ONE]: 'ativa',
  [PluralCategory.OTHER]: 'ativas',
};

/**
 * Selects a Brazilian Portuguese plural form where integer `0` uses the plural
 * (`0 pontos`, `0 paredes`) rather than CLDR `pt-BR`'s `0 -> one` category.
 */
function selectPortuguesePlural(count: number, forms: PluralForms): string {
  if (Math.abs(count) === 0) {
    return forms.other;
  }
  return selectPluralForm(Locale.PT, count, forms);
}

/** Returns Portuguese singular/plural wall noun (`parede` / `paredes`). */
function pluralizeWalls(count: number): string {
  return selectPortuguesePlural(count, PT_WALL_FORMS);
}

/** Returns Portuguese colored wall phrase (`parede vermelha` / `paredes vermelhas`). */
function pluralizeRedWalls(count: number): string {
  return selectPortuguesePlural(count, PT_RED_WALL_FORMS);
}

/** Returns Portuguese singular/plural point noun (`ponto` / `pontos`). */
function pluralizePoints(count: number): string {
  return selectPortuguesePlural(count, PT_POINT_FORMS);
}

/** Returns Portuguese base-point phrase (`ponto base` / `pontos base`). */
function pluralizeBasePoints(count: number): string {
  return selectPortuguesePlural(count, PT_BASE_POINT_FORMS);
}

/** Returns Portuguese singular/plural target noun (`alvo` / `alvos`). */
function pluralizeTargets(count: number): string {
  return selectPortuguesePlural(count, PT_TARGET_FORMS);
}

/** Formats the positive capturable countdown window (`1`, `2 ou 1`, `1 a N`). */
function formatCapturableRange(maxStep: number): string {
  assertMinInteger(maxStep, /* min= */ 1, 'maxStep');
  if (maxStep === 1) {
    return '1';
  }
  if (maxStep === 2) {
    return '2 ou 1';
  }
  return `1 a ${maxStep}`;
}

/** Formats a Portuguese wall count phrase (`uma parede vermelha`, `2 paredes`). */
function formatWallCountPhrase(count: number, includeColor: boolean): string {
  if (count === 1) {
    return includeColor ? 'uma parede vermelha' : 'uma parede';
  }
  const noun = includeColor ? pluralizeRedWalls(count) : pluralizeWalls(count);
  return `${count} ${noun}`;
}

/** Formats Portuguese HUD streak badge accessible label (`Sequência de 3 alvos, bônus +1`). */
function formatStreakAriaLabel({
  streak,
  bonus,
}: StreakAriaLabelParams): string {
  assertMinInteger(streak, /* min= */ 1, 'streak');
  assertMinInteger(bonus, /* min= */ 1, 'bonus');
  return `Sequência de ${streak} ${pluralizeTargets(streak)}, bônus +${bonus}`;
}

/** Formats Portuguese compact additive streak pill label (`+1 sequência`, `+2 sequência`). */
function formatStreakBonusLabel(bonus: number): string {
  assertMinInteger(bonus, /* min= */ 1, 'bonus');
  return `+${bonus} sequência`;
}

/** Formats polite Portuguese screen-reader text for a capture score notice. */
function formatCaptureAnnouncement(params: CaptureAnnouncementParams): string {
  assertValidCaptureAnnouncementParams(params);
  const parts = [`Mais ${params.total} ${pluralizePoints(params.total)}`];
  if (params.streak !== null) {
    parts.push(`sequência ${params.streak}, bônus mais ${params.streakBonus}`);
  }
  if (params.hasTimeBonus) {
    parts.push('bônus rápido');
  }
  return parts.join(', ');
}

/** Formats Portuguese Board Guide copy for a reset-phase (`0`) head. */
function formatResetPhase(
  nextStart: number,
  hasTarget: boolean,
): LocalizedTitleDescription {
  assertMinInteger(nextStart, MIN_VALID_START_STEPS, 'nextStart');
  const lead = hasTarget
    ? 'Qualquer movimento livre (mesmo pela própria cauda ou pelo alvo ' +
      'verde) limpa sua cauda sem capturar o alvo atual e inicia uma nova ' +
      'rodada com outro alvo.'
    : 'Qualquer movimento livre (mesmo pela própria cauda) limpa sua cauda ' +
      'e inicia uma nova rodada.';
  return {
    title: '0 — Movimento de reinício',
    description:
      `${lead} Seu próximo número inicial sobe para ${nextStart} (cauda ` +
      'mais longa) por 0 pontos e zera sua sequência; paredes vermelhas ' +
      'ainda bloqueiam.',
  };
}

/** Formats Portuguese Board Guide copy for a capture-phase (`1..2`) head. */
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
    ` (+1 a cada ${DEPTH_STEP_CAPTURES} capturas, até ` +
    `+${MAX_BASE_CAPTURE_SCORE}). A sequência soma +1 desde ` +
    `${MIN_STREAK_FOR_BONUS} e +${MAX_STREAK_BONUS} desde ` +
    `${STREAK_TIER_2_MIN} (o guia desativa o bônus de velocidade desta ` +
    'rodada). Limpa sua cauda; paredes e cauda bloqueiam.';
  if (!params.hasTarget) {
    const range = formatCapturableRange(params.maxSeizableStep);
    return {
      title: `${params.headNumber} — Faixa de captura`,
      description:
        `Com um alvo verde no tabuleiro, pisar nele em ${range} rende ` +
        `${pointsLabel}${scoringTail}`,
    };
  }
  return {
    title: `${params.headNumber} — Alvo aberto`,
    description: `Pise no alvo para ganhar ${pointsLabel}${scoringTail}`,
  };
}

/** Formats Portuguese Board Guide copy for a countdown-phase (`3+`) head. */
function formatCountdownPhase(
  params: Extract<
    StepPhaseMessageParams,
    { readonly phase: StepPhase.COUNTDOWN }
  >,
): LocalizedTitleDescription {
  assertMinInteger(params.headNumber, /* min= */ 1, 'headNumber');
  const range = formatCapturableRange(params.maxSeizableStep);
  const subject = params.hasTarget
    ? 'O alvo verde fica bloqueado'
    : 'Alvos verdes ficam bloqueados';
  return {
    title: `${params.headNumber} — Reduza o número primeiro`,
    description:
      `${subject} até que seu número ativo chegue a ${range}. Avance por ` +
      'casas livres para reduzi-lo; paredes vermelhas e sua própria cauda ' +
      'também bloqueiam.',
  };
}

/** Dispatches Portuguese Board Guide step-phase guidance by `StepPhase`. */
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

/** Formats Portuguese display title for a `TargetType` legend or active target. */
function formatTargetLabel(targetType: TargetType, wallCount: number): string {
  assertMinInteger(wallCount, /* min= */ 1, 'wallCount');
  switch (targetType) {
    case TargetType.ADD_WALL:
      return `Adicionar ${formatWallCountPhrase(wallCount, /* includeColor= */ true)}`;
    case TargetType.REMOVE_WALL:
      return `Remover ${formatWallCountPhrase(wallCount, /* includeColor= */ true)}`;
    case TargetType.ADD_TAIL_REMOVE_TWO_WALL:
      return `Cauda maior, remover ${formatWallCountPhrase(wallCount, /* includeColor= */ false)}`;
    case TargetType.REMOVE_TAIL_ADD_WALL:
      return `Cauda menor, adicionar ${formatWallCountPhrase(wallCount, /* includeColor= */ false)}`;
    default: {
      const unexpected: never = targetType;
      throw new RangeError(`Unexpected target type: ${String(unexpected)}`);
    }
  }
}

/** Formats nominal Portuguese legend chip (`+1 parede`, `+1 início, -2 paredes`). */
function formatNominalTargetSummary(effect: TargetEffect): string {
  assertNonZeroInteger(effect.wallDelta, 'wallDelta');
  assertInteger(effect.startStepsDelta, 'startStepsDelta');
  const wallPart = `${formatSignedDelta(effect.wallDelta)} ${pluralizeWalls(effect.wallDelta)}`;
  if (effect.startStepsDelta === 0) {
    return wallPart;
  }
  const startPart = `${formatSignedDelta(effect.startStepsDelta)} início`;
  return `${startPart}, ${wallPart}`;
}

/** Formats board-adjusted Portuguese wall part for an active target chip. */
function formatEffectiveWallSummary(
  params: EffectiveTargetSummaryParams,
): string {
  if (params.wallDelta > 0) {
    if (params.activeWallCount >= params.maxActiveWalls) {
      return 'sem parede nova';
    }
    return `${formatSignedDelta(params.wallDelta)} ${pluralizeWalls(params.wallDelta)}`;
  }
  const actualRemoved = Math.min(
    Math.abs(params.wallDelta),
    params.activeWallCount,
  );
  if (actualRemoved === 0) {
    return '0 paredes removidas';
  }
  return `-${actualRemoved} ${pluralizeWalls(actualRemoved)}`;
}

/** Formats board-adjusted Portuguese summary chip for an active target. */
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
      ? 'mesmo início'
      : `${formatSignedDelta(actualStartDelta)} início`;
  return `${startPart}, ${wallPart}`;
}

/** Builds the Portuguese wall-addition clause for an active target description. */
function describeAddWallMutation(
  params: ActiveTargetDescriptionParams,
): string {
  const { wallDelta, activeWallCount, maxActiveWalls } = params;
  if (activeWallCount > maxActiveWalls) {
    return (
      `mantém todas as ${activeWallCount} ${pluralizeRedWalls(activeWallCount)} ` +
      `(acima do limite de ${maxActiveWalls}; nenhuma parede nova adicionada)`
    );
  }
  if (activeWallCount === maxActiveWalls) {
    return (
      `mantém as paredes vermelhas no limite de ${maxActiveWalls} ` +
      '(nenhuma parede nova adicionada)'
    );
  }
  return (
    `adiciona ${wallDelta} ${pluralizeRedWalls(wallDelta)} quando há espaço ` +
    `(${activeWallCount} de ${maxActiveWalls} ativas)`
  );
}

/** Builds the Portuguese wall-removal clause for an active target description. */
function describeRemoveWallMutation(
  params: ActiveTargetDescriptionParams,
): string {
  const { wallDelta, activeWallCount } = params;
  const removed = Math.abs(wallDelta);
  if (activeWallCount === 0) {
    return (
      `remove ${removed} ${pluralizeRedWalls(removed)} quando houver ` +
      '(nenhuma ativa ainda)'
    );
  }
  const actualRemoved = Math.min(removed, activeWallCount);
  const activeLabel = selectPortuguesePlural(
    activeWallCount,
    PT_ACTIVE_WALL_FORMS,
  );
  const contextNote =
    actualRemoved < removed
      ? `apenas ${activeWallCount} ${activeLabel}; normalmente ${removed}`
      : `${activeWallCount} ${activeLabel} agora`;
  return (
    `remove ${actualRemoved} ${pluralizeRedWalls(actualRemoved)} ` +
    `(${contextNote})`
  );
}

/** Builds the Portuguese wall-mutation clause for an active target description. */
function describeWallMutation(params: ActiveTargetDescriptionParams): string {
  return params.wallDelta > 0
    ? describeAddWallMutation(params)
    : describeRemoveWallMutation(params);
}

/** Builds the Portuguese starting-number clause for an active target description. */
function describeStartStepsMutation(
  params: ActiveTargetDescriptionParams,
): string {
  const { startStepsDelta, startSteps, nextStart, minStartSteps } = params;
  if (startStepsDelta === 0) {
    return `mantém seu número inicial em ${startSteps}`;
  }
  if (nextStart > startSteps) {
    return `aumenta seu próximo número inicial de ${startSteps} para ${nextStart}`;
  }
  if (nextStart < startSteps) {
    return (
      `reduz seu próximo número inicial de ${startSteps} para ${nextStart} ` +
      `(mínimo ${minStartSteps})`
    );
  }
  if (startSteps < minStartSteps) {
    return (
      `mantém seu número inicial em ${startSteps} ` +
      `(reduções param em ${minStartSteps})`
    );
  }
  return `mantém seu número inicial em ${startSteps} (mínimo ${minStartSteps})`;
}

/** Builds the complete Portuguese active target explanation sentence. */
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
    `Capturar este alvo ${describeWallMutation(params)} e ` +
    `${describeStartStepsMutation(params)}.`
  );
}

/** Builds the Portuguese outer-edge wrap-around reminder section. */
function formatWrapReminder(
  params: WrapReminderParams,
): LocalizedTitleDescription {
  return {
    title: 'Bordas conectadas',
    description: params.hasWrapWalls
      ? 'Avançar além de qualquer borda externa leva ao lado oposto do ' +
        'tabuleiro. Uma parede vermelha em uma borda externa aparece nos ' +
        'dois lados opostos e bloqueia a passagem por essa casa.'
      : 'Avançar além de qualquer borda externa leva ao lado oposto do ' +
        'tabuleiro, a menos que uma parede vermelha bloqueie essa casa.',
  };
}

/** Formats accessible Portuguese tutorial progress copy (`Tabuleiro 1 de 3`). */
function formatTutorialProgressAriaLabel(
  params: TutorialProgressParams,
): string {
  assertMinInteger(params.boardNumber, /* min= */ 1, 'boardNumber');
  assertMinInteger(params.totalBoards, params.boardNumber, 'totalBoards');
  return `Tabuleiro ${params.boardNumber} de ${params.totalBoards}`;
}

/** Formats Portuguese tutorial Board 1 initial countdown prompt. */
function formatWrapCountdownPrompt(maxSeizableStep: number): string {
  const range = formatCapturableRange(maxSeizableStep);
  return (
    `Reduza seu número até ${range} antes de capturar o alvo verde. Mova ` +
    'para cima primeiro.'
  );
}

/** Formats Portuguese tutorial Board 1 capture completion prompt. */
function formatWrapCompletePrompt(points: number): string {
  assertMinInteger(points, /* min= */ 1, 'points');
  return (
    `Capturado por +${points} ${pluralizePoints(points)}! Sua cauda foi ` +
    'limpa e o sinal + vermelho dentro do alvo verde adicionou uma nova ' +
    'parede vermelha.'
  );
}

/** Formats Portuguese tutorial Board 2 post-reset completion prompt. */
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
    'Reinício! Mover a partir de 0 limpou sua cauda por 0 pontos e aumentou ' +
    `seu número inicial de ${params.fromStartSteps} para ${params.toStartSteps}.`
  );
}

/** Formats Portuguese tutorial Board 3 initial corner-entry prompt. */
function formatTrapEnterCornerPrompt(startSteps: number): string {
  assertMinInteger(startSteps, MIN_VALID_START_STEPS, 'startSteps');
  return (
    `Mesmo canto, mas seu número inicial é ${startSteps}. Mova para a ` +
    'esquerda para ver o que acontece em 1.'
  );
}

/** Formats Portuguese tutorial locked-target blocked feedback. */
function formatLockedTargetFeedback(
  params: TutorialLockedTargetParams,
): string {
  const range = formatCapturableRange(params.maxSeizableStep);
  assertMinInteger(params.headNumber, params.maxSeizableStep + 1, 'headNumber');
  return (
    `Bloqueado enquanto seu número for ${params.headNumber} — reduza ` +
    `primeiro até ${range}.`
  );
}

/** Formats Portuguese restart-confirmation body prose for a positive score. */
function formatRestartDescription(score: number): string {
  assertMinInteger(score, /* min= */ 1, 'score');
  return (
    `Seu jogo atual (${score} ${pluralizePoints(score)}) será encerrado. A ` +
    'pontuação vai para os recordes se entrar no top 10.'
  );
}

/** Formats Portuguese new-game confirmation body prose for a positive saved score. */
function formatNewGameDescription(score: number): string {
  assertMinInteger(score, /* min= */ 1, 'score');
  return (
    `Seu jogo salvo (${score} ${pluralizePoints(score)}) será encerrado. A ` +
    'pontuação vai para os recordes se entrar no top 10.'
  );
}

/** Static compile-time-verified Brazilian Portuguese (`pt`) message catalog. */
export const PT_MESSAGES: MessageCatalog = {
  document: {
    title: 'Walls and Tails — Quebra-cabeça 6×6',
  },
  canvas: {
    ariaLabel: 'Tabuleiro do jogo Walls and Tails',
  },
  sound: {
    announcementOn: 'Efeitos sonoros ativados',
    announcementOff: 'Efeitos sonoros desativados',
  },
  menu: {
    brandTitle: 'Walls and Tails',
    subtitle: 'Quebra-cabeça 6×6 no toro',
    sectionAriaLabel: 'Menu principal',
    actionsAriaLabel: 'Ações principais',
    newGame: 'Novo jogo',
    continueGame: 'Continuar',
    leaderboard: 'Recordes',
    howToPlay: 'Como jogar',
    settings: 'Ajustes',
  },
  hud: {
    scoreLabel: 'Pontos:',
    openSettingsLabel: 'Abrir ajustes',
    settingsTitle: 'Ajustes',
    openBoardGuideLabel: 'Abrir guia do tabuleiro',
    boardGuideTitle: 'Guia do tabuleiro',
    openMainMenuLabel: 'Abrir menu principal',
    restartGameLabel: 'Reiniciar jogo',
    formatStreakAriaLabel,
  },
  scoreNotice: {
    fastLabel: 'Rápido',
    formatStreakBonusLabel,
    formatCaptureAnnouncement,
  },
  gameOver: {
    title: 'Fim de jogo',
    finalScoreLabel: 'Pontuação final',
    targetsLabel: 'Alvos:',
    bestStreakLabel: 'Melhor sequência:',
    tryAgain: 'Jogar novamente',
    goToMenu: 'Ir ao menu',
  },
  confirmReset: {
    restartTitle: 'Reiniciar jogo?',
    restartConfirm: 'Reiniciar',
    restartCancel: 'Continuar jogando',
    formatRestartDescription,
    newGameTitle: 'Iniciar novo jogo?',
    newGameConfirm: 'Novo jogo',
    newGameCancel: 'Cancelar',
    formatNewGameDescription,
  },
  analyticsConsent: {
    title: 'Ajudar a melhorar Walls and Tails?',
    description:
      'Permitir estatísticas anônimas via Google Analytics (visitas e marcos ' +
      'de jogo, sem anúncios ou dados pessoais). Você pode mudar isso quando ' +
      'quiser em Ajustes.',
    accept: 'Aceitar',
    decline: 'Recusar',
  },
  leaderboard: {
    title: 'Recordes',
    subtitle: 'Top 10 pontuações',
    listAriaLabel: 'Top 10 pontuações',
    emptyRowLabel: 'Vazio',
    backToMenu: 'Menu principal',
    datePlaceholder: '--/--/----',
  },
  settings: {
    title: 'Ajustes',
    subtitle: 'Áudio e idioma',
    subtitleWithPrivacy: 'Áudio, idioma e privacidade',
    soundLabel: 'Efeitos sonoros',
    soundOn: 'Ativo',
    soundOff: 'Inativo',
    languageLabel: 'Idioma',
    analyticsLabel: 'Estatísticas de uso',
    analyticsDescription: 'Estatísticas anônimas via Google Analytics',
    analyticsOn: 'Ativo',
    analyticsOff: 'Inativo',
    backToMenu: 'Menu principal',
    closeButton: 'Fechar',
  },
  boardGuide: {
    title: 'Guia do tabuleiro',
    bodyAriaLabel: 'Regras do tabuleiro',
    currentStepEyebrow: 'Passo atual',
    activeTargetEyebrow: 'Alvo ativo',
    boardEdgesEyebrow: 'Bordas do tabuleiro',
    targetGlyphsEyebrow: 'Ícones dos alvos',
    closeButton: 'Fechar',
    formatStepPhase,
    formatTargetLabel,
    formatNominalTargetSummary,
    formatEffectiveTargetSummary,
    formatActiveTargetDescription,
    formatWrapReminder,
  },
  tutorial: {
    chrome: {
      regionAriaLabel: 'Tutorial interativo',
      instructionsAriaLabel: 'Instruções do tutorial',
      skipButton: 'Pular',
      formatProgressAriaLabel: formatTutorialProgressAriaLabel,
    },
    titles: {
      wrapAndCapture: 'Bordas e captura',
      zeroStepReset: 'Reinício no passo 0',
      trappedGameOver: 'Preso em 1+ = Fim',
    },
    proceedLabels: {
      nextBoard: 'Próximo',
      startPlaying: 'Começar a jogar',
      backToMenu: 'Voltar ao menu',
    },
    prompts: {
      wrapCountdown: formatWrapCountdownPrompt,
      wrapCrossEdge:
        'As bordas externas conectam ao lado oposto. Mova para a direita ' +
        'além da borda.',
      wrapCapture:
        'Seu número é 1 — o alvo verde está aberto! Mova para baixo para ' +
        'capturá-lo.',
      wrapComplete: formatWrapCompletePrompt,
      resetEnterCorner:
        'Mova para a esquerda até o canto cercado para chegar a 0.',
      resetExitThroughTail:
        'No 0 você pode passar pela própria cauda para reiniciar! Mova para ' +
        'a direita ou para baixo.',
      resetComplete: formatResetCompletePrompt,
      trapEnterCorner: formatTrapEnterCornerPrompt,
      trapComplete:
        'Preso em 1 — Fim de jogo! Diferente do 0, números 1 ou maiores não ' +
        'podem atravessar sua cauda. Você está pronto para jogar.',
    },
    feedback: {
      lockedTarget: formatLockedTargetFeedback,
      blockedByWallAtZero:
        'Paredes vermelhas ainda bloqueiam no 0 — atravesse sua cauda.',
      blockedByWall: 'Uma parede vermelha bloqueia esse lado.',
      blockedByTail:
        'Sua própria cauda bloqueia enquanto seu número for 1 ou maior — ' +
        'siga a seta.',
      offPath: {
        wrapCountdown:
          'Mova para cima primeiro para reduzir o número perto da borda.',
        wrapCrossEdge:
          'Mova para a direita além da borda externa para ir ao lado oposto.',
        wrapCapture: 'Mova para baixo sobre o alvo verde para capturá-lo.',
        resetEnterCorner:
          'Mova para a esquerda até a casa do canto para chegar a 0.',
        trapEnterCorner:
          'Mova para a esquerda até o canto para comparar 1 com o reinício ' +
          'no 0.',
      },
      boardComplete: 'Tabuleiro concluído — siga para o próximo tabuleiro.',
      tutorialComplete:
        'Tutorial concluído — nenhum movimento adicional é necessário.',
    },
  },
};
