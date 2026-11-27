import { LEVELS } from './config.js';

export function shuffle(arr) {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function formatClock(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

// Build next wave of up to 5 unique pairs.
// Wave 2+ mixes fresh words with 0-2 words from the wave just completed
// (prioritizing any words missed in that wave) for rapid recall reinforcement.
export function buildNextWave(game, count) {
  const wave = [];
  const usedIds = new Set();
  const usedEn = new Set();
  const usedVi = new Set();

  const canAdd = (w) =>
    w &&
    !usedIds.has(w.id) &&
    !usedEn.has(w.en.toLowerCase()) &&
    !usedVi.has(w.vi.toLowerCase());

  const addWord = (w) => {
    wave.push(w);
    usedIds.add(w.id);
    usedEn.add(w.en.toLowerCase());
    usedVi.add(w.vi.toLowerCase());
  };

  if (game.lastWavePairs.length > 0) {
    const missedPrev = shuffle(
      game.lastWavePairs.filter((w) => game.lastWaveMissedIds.has(w.id))
    );
    for (const w of missedPrev) {
      if (wave.length >= Math.min(2, count)) break;
      if (canAdd(w)) addWord(w);
    }

    // Random mix: 20% all new, 45% 1 repeated word, 35% 2 repeated words
    const r = Math.random();
    const targetCarryOver = r < 0.2 ? 0 : r < 0.65 ? 1 : 2;
    if (wave.length < Math.min(targetCarryOver, count)) {
      for (const w of shuffle(game.lastWavePairs)) {
        if (wave.length >= Math.min(targetCarryOver, count)) break;
        if (canAdd(w)) addWord(w);
      }
    }
  }

  const prevIds = new Set(game.lastWavePairs.map((w) => w.id));
  const buildWeightedPool = (candidates) => {
    const pool = [];
    for (const w of candidates) {
      const weight = 1 + Math.min(3, w.wrongCount || 0);
      for (let k = 0; k < weight; k++) pool.push(w);
    }
    return shuffle(pool);
  };

  const unseenFresh = game.deck.filter((w) => !game.seenWordIds.has(w.id) && !prevIds.has(w.id));
  for (const w of buildWeightedPool(unseenFresh)) {
    if (wave.length >= count) break;
    if (canAdd(w)) addWord(w);
  }

  if (wave.length < count) {
    const otherDeck = game.deck.filter((w) => !prevIds.has(w.id));
    for (const w of buildWeightedPool(otherDeck)) {
      if (wave.length >= count) break;
      if (canAdd(w)) addWord(w);
    }
  }

  if (wave.length < count) {
    for (const w of shuffle(game.deck)) {
      if (wave.length >= count) break;
      if (canAdd(w)) addWord(w);
    }
  }

  return wave;
}

export function createGameSession(deck, levelNum) {
  const config = LEVELS[levelNum - 1] || LEVELS[0];
  return {
    config,
    deck,
    spawnedCount: 0,
    matchedCount: 0,
    wrongAttempts: 0,
    combo: 0,
    maxCombo: 0,
    checkpointsReached: 0,
    mistakesMap: new Map(),
    lastWavePairs: [],
    lastWaveMissedIds: new Set(),
    seenWordIds: new Set(),
    leftSlots: Array.from({ length: 5 }, (_, idx) => ({ idx, pair: null, status: 'empty', spawning: false })),
    rightSlots: Array.from({ length: 5 }, (_, idx) => ({ idx, pair: null, status: 'empty', spawning: false })),
    selectedLeft: null,
    selectedRight: null,
    waveRefilling: false,
    paused: false,
    ended: false,
    remainingMs: config.durationSec * 1000,
    lastTickTs: performance.now(),
  };
}

export function populateNextWave(game) {
  const remaining = game.config.totalPairs - game.spawnedCount;
  if (remaining <= 0) {
    game.waveRefilling = false;
    return false;
  }

  const waveSize = Math.min(5, remaining);
  const wavePairs = buildNextWave(game, waveSize);
  if (wavePairs.length === 0) {
    game.waveRefilling = false;
    return false;
  }

  game.lastWavePairs = wavePairs.slice();
  game.lastWaveMissedIds = new Set();
  wavePairs.forEach((w) => game.seenWordIds.add(w.id));
  game.spawnedCount += wavePairs.length;

  const leftOrder = shuffle(wavePairs);
  let rightOrder = shuffle(wavePairs);
  const maxAligned = wavePairs.length >= 3 ? 1 : 0;
  for (let attempt = 0; attempt < 8; attempt++) {
    const aligned = leftOrder.filter((p, i) => rightOrder[i].id === p.id).length;
    if (aligned <= maxAligned) break;
    rightOrder = shuffle(wavePairs);
  }

  for (let i = 0; i < 5; i++) {
    if (i < wavePairs.length) {
      game.leftSlots[i] = { idx: i, pair: leftOrder[i], status: 'idle', spawning: true };
      game.rightSlots[i] = { idx: i, pair: rightOrder[i], status: 'idle', spawning: true };
    } else {
      game.leftSlots[i] = { idx: i, pair: null, status: 'empty', spawning: false };
      game.rightSlots[i] = { idx: i, pair: null, status: 'empty', spawning: false };
    }
  }

  game.selectedLeft = null;
  game.selectedRight = null;
  game.waveRefilling = false;
  return true;
}

export function isMatchingPair(deck, leftPair, rightPair) {
  if (!leftPair || !rightPair) return false;
  if (leftPair.id === rightPair.id) return true;
  return deck.some(
    (w) =>
      w.vi.toLowerCase() === leftPair.vi.toLowerCase() &&
      w.en.toLowerCase() === rightPair.en.toLowerCase()
  );
}

export function isBoardCleared(game) {
  return (
    game.leftSlots.every((s) => s.status === 'empty') &&
    game.rightSlots.every((s) => s.status === 'empty')
  );
}
