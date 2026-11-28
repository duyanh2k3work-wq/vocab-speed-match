import { STORAGE_KEY, LEGACY_STORAGE_KEY, DEFAULT_SHEET_URL } from './config.js';
import { makeDefaultVocab } from './defaultVocab.js';

export function normalizeSelectedDecks(selectedDecks, legacySelectedDeck) {
  if (Array.isArray(selectedDecks)) {
    const cleaned = selectedDecks
      .map((s) => String(s || '').trim())
      .filter(Boolean);
    if (cleaned.length > 0) return Array.from(new Set(cleaned));
  }
  if (typeof legacySelectedDeck === 'string' && legacySelectedDeck.trim()) {
    return [legacySelectedDeck.trim()];
  }
  return ['__ALL__'];
}

export function loadAppState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.vocab)) {
        return {
          vocab: parsed.vocab,
          totalXp: Number(parsed.totalXp) || 0,
          completedLevels: Array.isArray(parsed.completedLevels) ? parsed.completedLevels : [],
          selectedLevel: Math.min(9, Math.max(1, Number(parsed.selectedLevel) || 1)),
          selectedDecks: normalizeSelectedDecks(parsed.selectedDecks, parsed.selectedDeck),
          boosts: typeof parsed.boosts === 'number' ? parsed.boosts : 2,
          bestCombo: Number(parsed.bestCombo) || 0,
          ttsEnabled: parsed.ttsEnabled !== false,
          sfxEnabled: parsed.sfxEnabled !== false,
          showKeyHints: parsed.showKeyHints !== false,
          sheetUrl: parsed.sheetUrl || DEFAULT_SHEET_URL,
          autoSyncSheet: parsed.autoSyncSheet !== false,
          lastSyncedAt: parsed.lastSyncedAt || null,
        };
      }
    }

    // One-time seamless migration from v1 if present
    const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw);
      const customWords = Array.isArray(legacy.vocab)
        ? legacy.vocab.filter((w) => w.source === 'custom')
        : [];
      return {
        vocab: [...customWords, ...makeDefaultVocab()],
        totalXp: Number(legacy.totalXp) || 0,
        completedLevels: Array.isArray(legacy.completedLevels) ? legacy.completedLevels : [],
        selectedLevel: Math.min(9, Math.max(1, Number(legacy.selectedLevel) || 1)),
        selectedDecks: ['__ALL__'],
        boosts: typeof legacy.boosts === 'number' ? legacy.boosts : 2,
        bestCombo: Number(legacy.bestCombo) || 0,
        ttsEnabled: legacy.ttsEnabled !== false,
        sfxEnabled: legacy.sfxEnabled !== false,
        showKeyHints: legacy.showKeyHints !== false,
        sheetUrl: legacy.sheetUrl || DEFAULT_SHEET_URL,
        autoSyncSheet: true,
        lastSyncedAt: null,
      };
    }
  } catch (err) {
    console.warn('Could not read localStorage:', err);
  }

  return {
    vocab: makeDefaultVocab(),
    totalXp: 0,
    completedLevels: [],
    selectedLevel: 1,
    selectedDecks: ['__ALL__'],
    boosts: 2,
    bestCombo: 0,
    ttsEnabled: true,
    sfxEnabled: true,
    showKeyHints: true,
    sheetUrl: DEFAULT_SHEET_URL,
    autoSyncSheet: true,
    lastSyncedAt: null,
  };
}

export function saveAppState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.warn('Could not save localStorage:', err);
  }
}

export function getTopics(vocab) {
  const counts = new Map();
  for (const item of vocab) {
    const t = (item.topic || 'Chưa phân loại').trim();
    counts.set(t, (counts.get(t) || 0) + 1);
  }
  return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0], 'vi'));
}

export function getActiveDeckWords(vocab, deckSelection) {
  if (Array.isArray(deckSelection)) {
    if (deckSelection.length === 0) return [];
    if (deckSelection.includes('__ALL__')) return vocab;
    if (deckSelection.includes('__WEAK__')) return vocab.filter((w) => (w.wrongCount || 0) > 0);
    const selectedSet = new Set(deckSelection);
    return vocab.filter((w) => selectedSet.has((w.topic || 'Chưa phân loại').trim()));
  }
  if (deckSelection === '__ALL__') return vocab;
  if (deckSelection === '__WEAK__') return vocab.filter((w) => (w.wrongCount || 0) > 0);
  return vocab.filter((w) => (w.topic || 'Chưa phân loại').trim() === deckSelection);
}

export function mergePairsIntoVocab(state, pairs, fallbackTopic = 'Tự nhập', source = 'custom', replaceSource = false) {
  // Preserve weak-word wrongCount statistics keyed by lowercase English word
  const prevWrongByEn = new Map();
  for (const w of state.vocab) {
    const k = w.en.toLowerCase();
    prevWrongByEn.set(k, Math.max(prevWrongByEn.get(k) || 0, w.wrongCount || 0));
  }

  if (replaceSource) {
    state.vocab = state.vocab.filter((w) => w.source !== source);
  }

  const existingKeys = new Set(state.vocab.map((w) => `${w.en.toLowerCase()}||${w.vi.toLowerCase()}`));
  const newItems = [];
  let added = 0;
  let skipped = 0;

  for (const p of pairs) {
    const key = `${p.en.toLowerCase()}||${p.vi.toLowerCase()}`;
    if (existingKeys.has(key)) {
      skipped++;
      continue;
    }
    existingKeys.add(key);
    newItems.push({
      id: `w_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      en: p.en,
      vi: p.vi,
      topic: p.topic || fallbackTopic,
      wrongCount: prevWrongByEn.get(p.en.toLowerCase()) || 0,
      source,
    });
    added++;
  }

  if (replaceSource) {
    state.vocab = [...state.vocab, ...newItems];
  } else {
    state.vocab = [...newItems.reverse(), ...state.vocab];
  }

  saveAppState(state);
  return { added, skipped, total: pairs.length };
}
