/**
 * Aetherion Master Kit v16 — Shared-Phone & Multi-Device Tabletop Orchestrator
 * Supports 1, 2, 3, or 4 human players on a single shared phone (Per-Seat Push-to-Talk)
 * or across separate devices, with Strict D&D 2024 RAW toggles, Session 0 Host->Seat flow,
 * Privacy Curtain for secrets, visual/voice Turn Handoff, and race-safe Reaction Windows.
 */

export type TableMode = 'shared_device' | 'multi_device';
export type SeatIndex = 1 | 2 | 3 | 4;
export type SeatColor = 'emerald' | 'gold' | 'amethyst' | 'sapphire';
export type TablePhase =
  | 'session_zero_world'
  | 'session_zero_heroes'
  | 'free_table'
  | 'stake_confirm'
  | 'combat_turn'
  | 'reaction_window'
  | 'epilogue';

export interface StrictDnd2024Flags {
  strictDnd2024: boolean;
  soloWardEnabled: boolean;
  potionPerCombatCap: number | null;
  shortRestBetweenLongRestsCap: number | null;
  combatInfluenceHouseRule: boolean;
  suppressMassiveDamageInstantDeath: boolean;
  longRestCooldownHours: 24 | 16;
}

export interface TableSeat {
  seatIndex: SeatIndex;
  color: SeatColor;
  playerRealName: string;
  heroName: string;
  canonicalClassId: string;
  displayClassName: string;
  canonicalSpeciesId: string;
  backgroundId: string;
  hp: number;
  maxHp: number;
  ac: number;
  reactionAvailable: boolean;
  ready: boolean;
  lastSpokeAtMs: number;
}

export interface PendingIntent {
  intentId: string;
  seatIndex: SeatIndex;
  transcript: string;
  kind: 'narrative' | 'risky_check' | 'resource_spend' | 'hostile';
  requiresStakeConfirm: boolean;
  bargeIn: boolean;
}

export interface PrivacyCurtainState {
  active: boolean;
  targetSeatIndex: SeatIndex;
  title: string;
  secretText: string;
  revealed: boolean;
}

export interface ReactionWindowState {
  windowId: string;
  trigger: 'opportunity_attack' | 'spell_cast' | 'attack_hit' | 'ready_trigger';
  eligibleSeats: SeatIndex[];
  decisions: Partial<Record<SeatIndex, { decision: 'use' | 'decline'; actionId?: string; turnId: string }>>;
  processedTurnIds: string[];
  status: 'open' | 'resolved' | 'expired';
  expiresAtMs: number;
}

export interface CombatTurnEntry {
  actorId: string;
  seatIndex: SeatIndex | null; // null = enemy/NPC
  displayName: string;
  initiative: number;
  hp: number;
}

export interface SharedTableState {
  version: 'v16';
  tableMode: TableMode;
  playerCount: SeatIndex;
  rulesFlags: StrictDnd2024Flags;
  phase: TablePhase;
  world: {
    worldId: string | null;
    settingTag: string;
    worldPrompt: string;
    laws: string[];
    linesAndVeils: string;
  };
  seats: TableSeat[];
  pendingIntents: PendingIntent[];
  privacyCurtain: PrivacyCurtainState | null;
  combatOrder: CombatTurnEntry[];
  activeCombatIndex: number;
  reactionWindow: ReactionWindowState | null;
  gmLastSpeech: string;
}

const SEAT_COLORS: SeatColor[] = ['emerald', 'gold', 'amethyst', 'sapphire'];

export function getStrictRulesFlags(strictDnd2024: boolean): StrictDnd2024Flags {
  if (strictDnd2024) {
    return {
      strictDnd2024: true,
      soloWardEnabled: false,
      potionPerCombatCap: null,
      shortRestBetweenLongRestsCap: null,
      combatInfluenceHouseRule: false,
      suppressMassiveDamageInstantDeath: false,
      longRestCooldownHours: 24,
    };
  }
  return {
    strictDnd2024: false,
    soloWardEnabled: true,
    potionPerCombatCap: 2,
    shortRestBetweenLongRestsCap: 2,
    combatInfluenceHouseRule: true,
    suppressMassiveDamageInstantDeath: true,
    longRestCooldownHours: 16,
  };
}

export function createTableSession(
  playerCount: SeatIndex,
  tableMode: TableMode = 'shared_device',
  strictDnd2024 = true,
  nowMs = Date.now(),
): SharedTableState {
  if (![1, 2, 3, 4].includes(playerCount)) {
    throw new RangeError('playerCount must be 1, 2, 3, or 4');
  }
  const seats: TableSeat[] = [];
  for (let i = 1; i <= playerCount; i++) {
    seats.push({
      seatIndex: i as SeatIndex,
      color: SEAT_COLORS[i - 1],
      playerRealName: '',
      heroName: '',
      canonicalClassId: '',
      displayClassName: '',
      canonicalSpeciesId: '',
      backgroundId: '',
      hp: 10,
      maxHp: 10,
      ac: 10,
      reactionAvailable: true,
      ready: false,
      lastSpokeAtMs: nowMs,
    });
  }
  return {
    version: 'v16',
    tableMode,
    playerCount,
    rulesFlags: getStrictRulesFlags(strictDnd2024),
    phase: 'session_zero_world',
    world: { worldId: null, settingTag: '', worldPrompt: '', laws: [], linesAndVeils: '' },
    seats,
    pendingIntents: [],
    privacyCurtain: null,
    combatOrder: [],
    activeCombatIndex: 0,
    reactionWindow: null,
    gmLastSpeech: `Стол на ${playerCount} открыт. Лидер, удерживай кнопку и опиши мир, сеттинг и границы игры.`,
  };
}

export function setHostWorld(
  state: SharedTableState,
  input: { worldId: string; settingTag: string; worldPrompt: string; laws?: string[]; linesAndVeils?: string },
): SharedTableState {
  const tag = input.settingTag.trim();
  const prompt = input.worldPrompt.trim();
  if (!tag || !prompt) throw new Error('settingTag and worldPrompt are required');
  // Arbitrary setting tags allowed (noir, steampunk, biopunk, scifi, fantasy, cyberpunk, custom...)
  return {
    ...state,
    phase: 'session_zero_heroes',
    world: {
      worldId: input.worldId,
      settingTag: tag,
      worldPrompt: prompt,
      laws: input.laws ?? [],
      linesAndVeils: input.linesAndVeils ?? '',
    },
    gmLastSpeech: `Мир «${tag}» утверждён! Первый игрок, нажми на свой сектор (Изумруд), назови своё имя и имя героя и выбери класс этого мира.`,
  };
}

export function assignSeatHero(
  state: SharedTableState,
  seatIndex: SeatIndex,
  input: {
    playerRealName: string;
    heroName: string;
    canonicalClassId: string;
    displayClassName: string;
    canonicalSpeciesId: string;
    backgroundId: string;
    maxHp: number;
    ac: number;
  },
): SharedTableState {
  const idx = state.seats.findIndex((s) => s.seatIndex === seatIndex);
  if (idx < 0) throw new RangeError(`Invalid seatIndex ${seatIndex}`);
  const updatedSeats = state.seats.map((s) =>
    s.seatIndex === seatIndex
      ? {
          ...s,
          playerRealName: input.playerRealName.trim(),
          heroName: input.heroName.trim(),
          canonicalClassId: input.canonicalClassId,
          displayClassName: input.displayClassName.trim(),
          canonicalSpeciesId: input.canonicalSpeciesId,
          backgroundId: input.backgroundId,
          hp: input.maxHp,
          maxHp: input.maxHp,
          ac: input.ac,
          ready: true,
        }
      : s,
  );
  const nextUnready = updatedSeats.find((s) => !s.ready);
  const allReady = !nextUnready;
  const gmSpeech = allReady
    ? `Принято! ${input.playerRealName} играет за ${input.heroName} (${input.displayClassName}). Вся группа в сборе — положите телефон в центр стола, начинаем партию!`
    : `Принято! Место ${seatIndex}: ${input.playerRealName} играет за ${input.heroName} (${input.displayClassName}, ХП ${input.maxHp}, КД ${input.ac}). Передаём слово Игроку ${nextUnready.seatIndex}!`;

  return {
    ...state,
    phase: allReady ? 'free_table' : 'session_zero_heroes',
    seats: updatedSeats,
    gmLastSpeech: gmSpeech,
  };
}

export function handlePttVoiceIntent(
  state: SharedTableState,
  input: { seatIndex: SeatIndex; transcript: string; nowMs: number; bargeIn?: boolean },
): { state: SharedTableState; conflictDetected: boolean; proposedStake: PendingIntent } {
  const seat = state.seats.find((s) => s.seatIndex === input.seatIndex);
  if (!seat) throw new RangeError(`Seat ${input.seatIndex} not found`);
  const text = input.transcript.trim();
  const isHostile = /(выбива|ломаю|атакую|удар|стреля|бью|поджига)/i.test(text);
  const isResource = /(зель|эликсир|ячейк|заклинан|щит|второе дыхание|smite|shield|fireball)/i.test(text);
  const isRisky = /(вскрыва|крадус|убежда|обманыва|прыга|отвлека)/i.test(text);
  const kind: PendingIntent['kind'] = isHostile
    ? 'hostile'
    : isResource
      ? 'resource_spend'
      : isRisky
        ? 'risky_check'
        : 'narrative';
  const requiresStakeConfirm = kind === 'hostile' || kind === 'resource_spend' || kind === 'risky_check';

  const proposedStake: PendingIntent = {
    intentId: `intent_${input.seatIndex}_${input.nowMs}`,
    seatIndex: input.seatIndex,
    transcript: text,
    kind,
    requiresStakeConfirm,
    bargeIn: input.bargeIn === true,
  };

  const hasStealthOrSocialPending = state.pendingIntents.some(
    (p) => p.seatIndex !== input.seatIndex && p.kind === 'risky_check',
  );
  const conflictDetected = isHostile && hasStealthOrSocialPending;

  const updatedSeats = state.seats.map((s) =>
    s.seatIndex === input.seatIndex ? { ...s, lastSpokeAtMs: input.nowMs } : s,
  );

  const gmSpeech = conflictDetected
    ? `Стоп! ${seat.heroName} хочет действовать силой, пока другие действуют скрытно. Подтвердите за столом, с чего начинаем, прежде чем бросать кости.`
    : requiresStakeConfirm
      ? `${seat.heroName}, подтверди заявку («${text}») перед броском и расходом ресурсов.`
      : `${seat.heroName}: принято, продолжаем сцену.`;

  return {
    state: {
      ...state,
      phase: requiresStakeConfirm ? 'stake_confirm' : state.phase,
      seats: updatedSeats,
      pendingIntents: [...state.pendingIntents, proposedStake],
      gmLastSpeech: gmSpeech,
    },
    conflictDetected,
    proposedStake,
  };
}

export function findSilentSeatForSpotlight(
  state: SharedTableState,
  nowMs: number,
  silenceThresholdMs = 120_000,
): TableSeat | null {
  const candidates = state.seats
    .filter((s) => s.ready && nowMs - s.lastSpokeAtMs >= silenceThresholdMs)
    .sort((a, b) => a.lastSpokeAtMs - b.lastSpokeAtMs);
  return candidates[0] ?? null;
}

export function openPrivacyCurtain(
  state: SharedTableState,
  targetSeatIndex: SeatIndex,
  title: string,
  secretText: string,
): SharedTableState {
  return {
    ...state,
    privacyCurtain: { active: true, targetSeatIndex, title, secretText, revealed: false },
  };
}

export function revealPrivacyCurtain(state: SharedTableState): SharedTableState {
  if (!state.privacyCurtain) return state;
  return { ...state, privacyCurtain: { ...state.privacyCurtain, revealed: true } };
}

export function dismissPrivacyCurtain(state: SharedTableState): SharedTableState {
  return { ...state, privacyCurtain: null };
}

export function beginCombatTurnOrder(
  state: SharedTableState,
  entries: CombatTurnEntry[],
): { state: SharedTableState; activeEntry: CombatTurnEntry } {
  const sorted = [...entries].sort((a, b) => b.initiative - a.initiative);
  const first = sorted[0];
  return {
    state: {
      ...state,
      phase: 'combat_turn',
      combatOrder: sorted,
      activeCombatIndex: 0,
      gmLastSpeech:
        first.seatIndex !== null
          ? `Инициатива определена! Первым ходит ${first.displayName} (Место ${first.seatIndex}). Твоё действие?`
          : `Инициатива определена! Первым действует противник: ${first.displayName}.`,
    },
    activeEntry: first,
  };
}

export function advanceTurnHandoff(state: SharedTableState): { state: SharedTableState; activeEntry: CombatTurnEntry } {
  if (state.combatOrder.length === 0) throw new Error('No active combat');
  const nextIndex = (state.activeCombatIndex + 1) % state.combatOrder.length;
  const activeEntry = state.combatOrder[nextIndex];
  const seats = state.seats.map((s) =>
    activeEntry.seatIndex === s.seatIndex ? { ...s, reactionAvailable: true } : s,
  );
  const speech =
    activeEntry.seatIndex !== null
      ? activeEntry.hp <= 0
        ? `Ход переходит к ${activeEntry.displayName} (Место ${activeEntry.seatIndex}, 0 ХП). Доступен только спасбросок от смерти!`
        : `Ход переходит к ${activeEntry.displayName} (Место ${activeEntry.seatIndex})! Движение, Действие и Бонусное действие доступны.`
      : `Ход переходит к противнику: ${activeEntry.displayName}.`;
  return {
    state: {
      ...state,
      phase: 'combat_turn',
      seats,
      activeCombatIndex: nextIndex,
      gmLastSpeech: speech,
    },
    activeEntry,
  };
}

export function openReactionWindow(
  state: SharedTableState,
  input: { windowId: string; trigger: ReactionWindowState['trigger']; eligibleSeats: SeatIndex[]; expiresAtMs: number },
): SharedTableState {
  const validSeats = input.eligibleSeats.filter((idx) => {
    const s = state.seats.find((x) => x.seatIndex === idx);
    return Boolean(s && s.reactionAvailable && s.hp > 0);
  });
  if (validSeats.length === 0) return state;
  return {
    ...state,
    phase: 'reaction_window',
    reactionWindow: {
      windowId: input.windowId,
      trigger: input.trigger,
      eligibleSeats: validSeats,
      decisions: {},
      processedTurnIds: [],
      status: 'open',
      expiresAtMs: input.expiresAtMs,
    },
    gmLastSpeech: `Окно реакции (${input.trigger})! Могут отреагировать места: ${validSeats.join(', ')}.`,
  };
}

export function submitReactionDecision(
  state: SharedTableState,
  input: { windowId: string; seatIndex: SeatIndex; decision: 'use' | 'decline'; actionId?: string; turnId: string; nowMs: number },
): { state: SharedTableState; result: 'accepted' | 'duplicate' | 'window_closed' } {
  const win = state.reactionWindow;
  if (!win || win.windowId !== input.windowId || win.status !== 'open' || input.nowMs > win.expiresAtMs) {
    return { state, result: 'window_closed' };
  }
  if (win.processedTurnIds.includes(input.turnId)) {
    return { state, result: 'duplicate' };
  }
  if (!win.eligibleSeats.includes(input.seatIndex)) {
    throw new Error(`Seat ${input.seatIndex} is not eligible for reaction window ${input.windowId}`);
  }
  const decisions = {
    ...win.decisions,
    [input.seatIndex]: { decision: input.decision, actionId: input.actionId, turnId: input.turnId },
  };
  const processedTurnIds = [...win.processedTurnIds, input.turnId];
  const allDecided = win.eligibleSeats.every((s) => Boolean(decisions[s]));
  const updatedSeats = state.seats.map((s) =>
    s.seatIndex === input.seatIndex && input.decision === 'use' ? { ...s, reactionAvailable: false } : s,
  );
  const nextWin: ReactionWindowState = {
    ...win,
    decisions,
    processedTurnIds,
    status: allDecided ? 'resolved' : 'open',
  };
  return {
    state: {
      ...state,
      phase: allDecided ? 'combat_turn' : 'reaction_window',
      seats: updatedSeats,
      reactionWindow: nextWin,
    },
    result: 'accepted',
  };
}
