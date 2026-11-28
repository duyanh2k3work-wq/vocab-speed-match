import { LEVELS, DEFAULT_SHEET_URL, LEFT_KEYS, RIGHT_KEYS, ALT_RIGHT_KEYS } from './config.js';
import { DEFAULT_VOCAB_RAW } from './defaultVocab.js';
import {
  loadAppState,
  saveAppState,
  getTopics,
  getActiveDeckWords,
  mergePairsIntoVocab,
  normalizeSelectedDecks,
} from './storage.js';
import { Sound, setAudioPrefs, unlockAudio } from './sound.js';
import { parseLineToPair, parseCSV, fetchSheetCsvPairs } from './sheetsSync.js';
import {
  formatClock,
  createGameSession,
  populateNextWave,
  isMatchingPair,
  isBoardCleared,
} from './engine.js';

let appState = loadAppState();
setAudioPrefs({ sfx: appState.sfxEnabled, tts: appState.ttsEnabled });

let game = null;
let gameLoopRaf = null;
let activeVocabTab = 'list';
let draftSelectedDecks = [];
const pendingTimeouts = new Set();

/* ==========================================================================
   UTILITIES
   ========================================================================== */
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
}

function scheduleGameTimeout(fn, delayMs) {
  const id = setTimeout(() => {
    pendingTimeouts.delete(id);
    fn();
  }, delayMs);
  pendingTimeouts.add(id);
  return id;
}

function clearAllGameTimers() {
  for (const id of pendingTimeouts) clearTimeout(id);
  pendingTimeouts.clear();
  if (gameLoopRaf) {
    cancelAnimationFrame(gameLoopRaf);
    gameLoopRaf = null;
  }
}

function updateThemeColor(viewName) {
  const color = viewName === 'lobby' ? '#ee5252' : viewName === 'play' ? '#131f24' : '#16232a';
  const navColor = viewName === 'lobby' ? '#e04343' : viewName === 'play' ? '#131f24' : '#16232a';
  const meta = document.getElementById('meta-theme-color');
  if (meta) meta.setAttribute('content', color);
  if (window.AndroidBridge && typeof window.AndroidBridge.setSystemBars === 'function') {
    try {
      window.AndroidBridge.setSystemBars(color, navColor);
    } catch (_) {}
  }
}

function showView(viewName) {
  document.getElementById('view-lobby').classList.toggle('hidden', viewName !== 'lobby');
  document.getElementById('view-play').classList.toggle('hidden', viewName !== 'play');
  document.getElementById('view-vocab').classList.toggle('hidden', viewName !== 'vocab');
  document.getElementById('modal-result').classList.add('hidden');
  document.getElementById('modal-exit').classList.add('hidden');
  document.getElementById('modal-deck-picker').classList.add('hidden');
  updateThemeColor(viewName);

  if (viewName === 'lobby') renderLobby();
  if (viewName === 'vocab') renderVocabManager();
}

/* ==========================================================================
   LOBBY & MULTI-TOPIC DECK PICKER
   ========================================================================== */
function sanitizeSelectedDecks() {
  const selection = normalizeSelectedDecks(appState.selectedDecks, appState.selectedDeck);
  if (selection.includes('__ALL__')) {
    appState.selectedDecks = ['__ALL__'];
    return appState.selectedDecks;
  }
  if (selection.includes('__WEAK__')) {
    const weakCount = appState.vocab.filter((w) => (w.wrongCount || 0) > 0).length;
    appState.selectedDecks = weakCount > 0 ? ['__WEAK__'] : ['__ALL__'];
    return appState.selectedDecks;
  }
  const availableTopics = new Set(getTopics(appState.vocab).map(([t]) => t));
  const validTopics = selection.filter((t) => availableTopics.has(t));
  appState.selectedDecks = validTopics.length > 0 ? validTopics : ['__ALL__'];
  return appState.selectedDecks;
}

function formatDeckSummary(selection, wordCount) {
  if (selection.includes('__ALL__')) {
    return `Tất cả kho từ (${wordCount} từ)`;
  }
  if (selection.includes('__WEAK__')) {
    return `Ôn từ hay ghép sai (${wordCount} từ)`;
  }
  if (selection.length === 1) {
    return `${selection[0]} (${wordCount} từ)`;
  }
  if (selection.length === 2) {
    return `${selection[0]} + ${selection[1]} (${wordCount} từ)`;
  }
  return `Đã chọn ${selection.length} bài (${wordCount} từ)`;
}

function renderLobby() {
  const cfg = LEVELS[appState.selectedLevel - 1] || LEVELS[0];
  const completed = appState.completedLevels.includes(cfg.level);

  document.getElementById('lobby-vocab-count').textContent = `${appState.vocab.length} từ`;
  document.getElementById('lobby-boost-count').textContent = String(appState.boosts);
  document.getElementById('lobby-total-xp').textContent = `${appState.totalXp} KN`;
  document.getElementById('lobby-best-combo').textContent = `x${appState.bestCombo}`;
  document.getElementById('lobby-level-display').textContent = `${cfg.level} / ${LEVELS.length}`;
  document.getElementById('lobby-level-meta').textContent = `${cfg.totalPairs} cặp • ${formatClock(cfg.durationSec * 1000)}`;
  document.getElementById('lobby-reward-display').textContent = `${cfg.rewardXp} KN`;
  document.getElementById('lobby-level-badge').textContent = completed ? 'Đã hoàn thành ✓' : 'Sẵn sàng chinh phục';
  document.getElementById('btn-start-game').textContent = `BẮT ĐẦU +${cfg.rewardXp} KN`;

  document.getElementById('toggle-tts-lobby').checked = appState.ttsEnabled;
  document.getElementById('toggle-sfx-lobby').checked = appState.sfxEnabled;

  const selection = sanitizeSelectedDecks();
  const activeDeck = getActiveDeckWords(appState.vocab, selection);
  document.getElementById('lobby-deck-summary').textContent = formatDeckSummary(selection, activeDeck.length);

  const warningEl = document.getElementById('lobby-deck-warning');
  const startBtn = document.getElementById('btn-start-game');
  if (activeDeck.length < 5) {
    warningEl.classList.remove('hidden');
    startBtn.disabled = true;
  } else {
    warningEl.classList.add('hidden');
    startBtn.disabled = false;
  }
}

function openDeckPickerModal() {
  draftSelectedDecks = sanitizeSelectedDecks().slice();
  document.getElementById('deck-picker-search').value = '';
  renderDeckPickerModal();
  document.getElementById('modal-deck-picker').classList.remove('hidden');
}

function closeDeckPickerModal() {
  document.getElementById('modal-deck-picker').classList.add('hidden');
}

function renderDeckPickerModal() {
  const topics = getTopics(appState.vocab);
  const weakCount = appState.vocab.filter((w) => (w.wrongCount || 0) > 0).length;
  const query = document.getElementById('deck-picker-search').value.trim().toLowerCase();

  const isAll = draftSelectedDecks.includes('__ALL__');
  const isWeak = draftSelectedDecks.includes('__WEAK__');
  const pickedSet = new Set(isAll || isWeak ? [] : draftSelectedDecks);

  const btnAll = document.getElementById('btn-pick-all');
  const btnWeak = document.getElementById('btn-pick-weak');
  const btnClear = document.getElementById('btn-pick-clear');

  btnAll.textContent = `Tất cả (${appState.vocab.length})`;
  btnAll.classList.toggle('active', isAll);

  btnWeak.textContent = `Từ hay sai (${weakCount})`;
  btnWeak.disabled = weakCount === 0;
  btnWeak.classList.toggle('active', isWeak);

  btnClear.disabled = draftSelectedDecks.length === 0;

  const filteredTopics = query
    ? topics.filter(([t]) => t.toLowerCase().includes(query))
    : topics;

  const listEl = document.getElementById('deck-picker-list');
  if (filteredTopics.length === 0) {
    listEl.innerHTML = `<div class="empty-state" style="border-color:#2d424e;color:#94a3b8;">Không tìm thấy bài phù hợp.</div>`;
  } else {
    listEl.innerHTML = filteredTopics
      .map(([topic, count]) => {
        const checked = pickedSet.has(topic);
        return `
          <button type="button" class="deck-check-item ${checked ? 'checked' : ''}" data-pick-topic="${escapeHtml(topic)}" aria-pressed="${checked}">
            <span class="deck-check-left">
              <span class="deck-check-box" aria-hidden="true">✓</span>
              <span class="deck-check-name">${escapeHtml(topic)}</span>
            </span>
            <span class="deck-check-count tabular-nums">${count} từ</span>
          </button>`;
      })
      .join('');
  }

  const activeWords = getActiveDeckWords(appState.vocab, draftSelectedDecks);
  const applyBtn = document.getElementById('btn-apply-deck-picker');
  if (draftSelectedDecks.length === 0) {
    applyBtn.disabled = true;
    applyBtn.textContent = 'CHỌN ÍT NHẤT 1 BÀI';
  } else if (activeWords.length < 5) {
    applyBtn.disabled = true;
    applyBtn.textContent = `CẦN TỐI THIỂU 5 TỪ (HIỆN ${activeWords.length})`;
  } else {
    applyBtn.disabled = false;
    if (isAll) {
      applyBtn.textContent = `XÁC NHẬN • TẤT CẢ (${activeWords.length} TỪ)`;
    } else if (isWeak) {
      applyBtn.textContent = `XÁC NHẬN • TỪ HAY SAI (${activeWords.length} TỪ)`;
    } else {
      applyBtn.textContent = `XÁC NHẬN (${draftSelectedDecks.length} BÀI • ${activeWords.length} TỪ)`;
    }
  }
}

/* ==========================================================================
   GAMEPLAY LIFECYCLE & BOARD RENDERING
   ========================================================================== */
function ensureBoardDom() {
  const colLeft = document.getElementById('col-left');
  const colRight = document.getElementById('col-right');
  if (colLeft.children.length === 5 && colRight.children.length === 5) return;

  colLeft.innerHTML = LEFT_KEYS.map(
    (k, idx) => `
      <button type="button" data-side="left" data-idx="${idx}" class="word-tile">
        <span class="key-hint">${k}</span>
        <span class="tile-label"></span>
      </button>`
  ).join('');

  colRight.innerHTML = RIGHT_KEYS.map(
    (k, idx) => `
      <button type="button" data-side="right" data-idx="${idx}" class="word-tile">
        <span class="key-hint">${k}</span>
        <span class="tile-label"></span>
      </button>`
  ).join('');
}

function patchTileButton(btn, side, slot) {
  const isEmpty = slot.status === 'empty';
  btn.classList.toggle('tile-selected', slot.status === 'selected');
  btn.classList.toggle('tile-matched', slot.status === 'matched');
  btn.classList.toggle('tile-wrong', slot.status === 'wrong');
  btn.classList.toggle('tile-empty', isEmpty);
  btn.classList.toggle('tile-spawning', Boolean(slot.spawning));

  btn.disabled = isEmpty;
  if (isEmpty) btn.setAttribute('aria-hidden', 'true');
  else btn.removeAttribute('aria-hidden');

  const keyEl = btn.querySelector('.key-hint');
  if (keyEl) {
    keyEl.style.visibility = appState.showKeyHints && !isEmpty ? 'visible' : 'hidden';
  }

  const labelEl = btn.querySelector('.tile-label');
  const nextText = slot.pair ? (side === 'left' ? slot.pair.vi : slot.pair.en) : '\u00A0';
  if (labelEl && labelEl.textContent !== nextText) {
    labelEl.textContent = nextText;
  }
}

function renderBoard() {
  if (!game) return;
  ensureBoardDom();
  const leftBtns = document.getElementById('col-left').children;
  const rightBtns = document.getElementById('col-right').children;
  for (let i = 0; i < 5; i++) {
    patchTileButton(leftBtns[i], 'left', game.leftSlots[i]);
    patchTileButton(rightBtns[i], 'right', game.rightSlots[i]);
  }
}

function renderCheckpoints() {
  const container = document.getElementById('play-checkpoints');
  const cfg = game.config;
  container.innerHTML = cfg.checkpoints
    .map((cp) => {
      const pct = Math.min(94, Math.max(12, Math.round((cp / cfg.totalPairs) * 100)));
      return `<div data-cp="${cp}" style="left: ${pct}%" class="cp-node tabular-nums">${cp}</div>`;
    })
    .join('');
}

function renderPlayHud(popCombo = false) {
  if (!game) return;
  const cfg = game.config;
  const pct = Math.max(4, Math.min(100, Math.round((game.matchedCount / cfg.totalPairs) * 100)));
  document.getElementById('play-progress-fill').style.width = `${pct}%`;
  document.getElementById('play-pair-counter').textContent = `${game.matchedCount} / ${cfg.totalPairs}`;
  document.getElementById('play-level-label').textContent = `Cấp độ ${cfg.level} / ${LEVELS.length}`;
  document.getElementById('play-boost-badge').textContent = String(appState.boosts);

  document.querySelectorAll('#play-checkpoints .cp-node').forEach((node) => {
    const val = Number(node.getAttribute('data-cp'));
    node.classList.toggle('reached', game.matchedCount >= val);
  });

  const comboText = document.getElementById('play-combo-text');
  const comboIconWrap = document.getElementById('combo-icon-wrap');
  comboText.textContent = `COMBO x${game.combo}`;

  if (game.combo >= 15) {
    comboIconWrap.style.backgroundColor = '#ff9600';
    comboText.style.color = '#ffb84d';
  } else if (game.combo >= 8) {
    comboIconWrap.style.backgroundColor = '#ffc800';
    comboText.style.color = '#ffe066';
  } else {
    comboIconWrap.style.backgroundColor = '#58cc02';
    comboText.style.color = '#7ce81e';
  }

  if (popCombo && game.combo > 0) {
    const container = document.getElementById('combo-container');
    container.classList.remove('animate-combo-pop');
    void container.offsetWidth;
    container.classList.add('animate-combo-pop');
  }

  document.getElementById('icon-tts-on').classList.toggle('hidden', !appState.ttsEnabled);
  document.getElementById('icon-tts-off').classList.toggle('hidden', appState.ttsEnabled);
}

function updateTimerDisplay() {
  if (!game) return;
  const el = document.getElementById('play-timer');
  el.textContent = formatClock(game.remainingMs);
  el.classList.toggle('timer-urgent', game.remainingMs <= 15000 && game.remainingMs > 0);
}

function startTimerLoop() {
  if (gameLoopRaf) cancelAnimationFrame(gameLoopRaf);
  game.lastTickTs = performance.now();

  const tick = (now) => {
    if (!game || game.ended) return;
    if (!game.paused) {
      const dt = now - game.lastTickTs;
      game.remainingMs = Math.max(0, game.remainingMs - dt);
      updateTimerDisplay();
      if (game.remainingMs <= 0) {
        finishGame(false);
        return;
      }
    }
    game.lastTickTs = now;
    gameLoopRaf = requestAnimationFrame(tick);
  };
  gameLoopRaf = requestAnimationFrame(tick);
}

function dealNextWaveUi() {
  if (!game || game.ended) return;
  if (!populateNextWave(game)) return;
  renderBoard();

  scheduleGameTimeout(() => {
    if (!game) return;
    game.leftSlots.forEach((s) => (s.spawning = false));
    game.rightSlots.forEach((s) => (s.spawning = false));
    renderBoard();
  }, 220);
}

function startNewGame(levelNum = appState.selectedLevel) {
  const deck = getActiveDeckWords(appState.vocab, sanitizeSelectedDecks());
  if (deck.length < 5) {
    showToast('Cần ít nhất 5 từ trong các bài đã chọn để chơi!');
    return;
  }

  clearAllGameTimers();
  game = createGameSession(deck, levelNum);

  showView('play');
  renderCheckpoints();
  renderPlayHud();
  dealNextWaveUi();
  startTimerLoop();
}

function useTimeBoost() {
  if (!game || game.ended || game.paused) return;
  if (appState.boosts <= 0) {
    showToast('Bạn đã hết vật phẩm +15s! Vượt màn chính xác ≥90% để nhận thêm.');
    return;
  }
  appState.boosts--;
  saveAppState(appState);
  game.remainingMs += 15000;
  Sound.boost();
  renderPlayHud();
  updateTimerDisplay();

  const anchor = document.getElementById('boost-float-anchor');
  anchor.innerHTML = '<span class="float-xp">+15s!</span>';
}

function recordMistake(pair) {
  if (!pair || !game) return;
  game.mistakesMap.set(pair.id, pair);
  game.lastWaveMissedIds.add(pair.id);
  const stored = appState.vocab.find((w) => w.id === pair.id);
  if (stored) {
    stored.wrongCount = (stored.wrongCount || 0) + 1;
    saveAppState(appState);
  }
}

function maybeDealNextWave() {
  if (!game || game.ended || game.waveRefilling) return;
  if (game.spawnedCount >= game.config.totalPairs) return;
  if (!isBoardCleared(game)) return;

  game.waveRefilling = true;
  scheduleGameTimeout(() => {
    dealNextWaveUi();
  }, 160);
}

function evaluateSelectedPair(leftIdx, rightIdx) {
  const lSlot = game.leftSlots[leftIdx];
  const rSlot = game.rightSlots[rightIdx];
  game.selectedLeft = null;
  game.selectedRight = null;

  if (!lSlot.pair || !rSlot.pair) return;

  if (isMatchingPair(game.deck, lSlot.pair, rSlot.pair)) {
    lSlot.status = 'matched';
    rSlot.status = 'matched';
    const matchedEnglish = rSlot.pair.en;

    game.matchedCount++;
    game.combo++;
    if (game.combo > game.maxCombo) game.maxCombo = game.combo;

    const cpIndex = game.config.checkpoints.indexOf(game.matchedCount);
    if (cpIndex !== -1) {
      game.checkpointsReached = cpIndex + 1;
      Sound.checkpoint();
    } else {
      Sound.match(game.combo);
    }

    Sound.speak(matchedEnglish);
    renderPlayHud(true);
    renderBoard();

    if (game.matchedCount >= game.config.totalPairs) {
      scheduleGameTimeout(() => finishGame(true), 300);
      return;
    }

    scheduleGameTimeout(() => {
      if (!game || game.ended) return;
      if (lSlot.status === 'matched') {
        lSlot.status = 'empty';
        lSlot.pair = null;
      }
      if (rSlot.status === 'matched') {
        rSlot.status = 'empty';
        rSlot.pair = null;
      }
      renderBoard();
      maybeDealNextWave();
    }, 260);
  } else {
    lSlot.status = 'wrong';
    rSlot.status = 'wrong';
    game.wrongAttempts++;
    game.combo = 0;
    Sound.wrong();

    recordMistake(lSlot.pair);
    recordMistake(rSlot.pair);

    renderPlayHud(false);
    renderBoard();

    scheduleGameTimeout(() => {
      if (!game || game.ended) return;
      if (lSlot.status === 'wrong') lSlot.status = 'idle';
      if (rSlot.status === 'wrong') rSlot.status = 'idle';
      renderBoard();
    }, 380);
  }
}

function handleCardTap(side, idx) {
  if (!game || game.ended || game.paused) return;
  const slots = side === 'left' ? game.leftSlots : game.rightSlots;
  const slot = slots[idx];
  if (!slot || slot.status === 'empty' || slot.status === 'matched' || slot.status === 'wrong') return;

  if (side === 'left') {
    if (game.selectedLeft === idx) {
      slot.status = 'idle';
      game.selectedLeft = null;
      Sound.select();
      renderBoard();
      return;
    }
    if (game.selectedLeft !== null && game.leftSlots[game.selectedLeft].status === 'selected') {
      game.leftSlots[game.selectedLeft].status = 'idle';
    }
    slot.status = 'selected';
    game.selectedLeft = idx;
  } else {
    if (game.selectedRight === idx) {
      slot.status = 'idle';
      game.selectedRight = null;
      Sound.select();
      renderBoard();
      return;
    }
    if (game.selectedRight !== null && game.rightSlots[game.selectedRight].status === 'selected') {
      game.rightSlots[game.selectedRight].status = 'idle';
    }
    slot.status = 'selected';
    game.selectedRight = idx;
  }

  if (game.selectedLeft !== null && game.selectedRight !== null) {
    evaluateSelectedPair(game.selectedLeft, game.selectedRight);
  } else {
    Sound.select();
    renderBoard();
  }
}

function finishGame(won) {
  if (!game || game.ended) return;
  game.ended = true;
  clearAllGameTimers();

  const cfg = game.config;
  const totalAttempts = game.matchedCount + game.wrongAttempts;
  const accuracy = totalAttempts > 0 ? Math.round((game.matchedCount / totalAttempts) * 100) : 0;

  let earnedXp = 0;
  if (won) earnedXp = cfg.rewardXp;
  else if (game.checkpointsReached > 0) {
    earnedXp = Math.max(5, Math.round((cfg.rewardXp * game.checkpointsReached) / 4));
  }

  appState.totalXp += earnedXp;
  if (game.maxCombo > appState.bestCombo) appState.bestCombo = game.maxCombo;

  let earnedBoost = false;
  if (won) {
    if (!appState.completedLevels.includes(cfg.level)) {
      appState.completedLevels.push(cfg.level);
    }
    if (accuracy >= 90 || game.maxCombo >= 15) {
      appState.boosts++;
      earnedBoost = true;
    }
    Sound.win();
  } else {
    Sound.timeUp();
  }

  saveAppState(appState);
  openResultModal(won, earnedXp, accuracy, earnedBoost);
}

function openResultModal(won, earnedXp, accuracy, earnedBoost) {
  const modal = document.getElementById('modal-result');
  const cfg = game.config;
  const iconWrap = document.getElementById('result-badge-icon');

  if (won) {
    iconWrap.style.backgroundColor = 'rgba(88, 204, 2, 0.18)';
    iconWrap.innerHTML = `
      <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#7ce81e" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
        <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/>
        <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/>
        <path d="M4 22h16"/>
        <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/>
        <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/>
        <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>
      </svg>`;
    document.getElementById('result-title').textContent = `Vượt qua cấp ${cfg.level}!`;
    document.getElementById('result-subtitle').textContent = `Còn dư ${formatClock(game.remainingMs)} • Đã ghép trọn ${cfg.totalPairs} cặp`;
  } else {
    iconWrap.style.backgroundColor = 'rgba(255, 75, 75, 0.18)';
    iconWrap.innerHTML = `
      <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#ff6b6b" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="13" r="8"/>
        <path d="M12 9v4l2 2"/>
        <path d="M9 2h6"/>
      </svg>`;
    document.getElementById('result-title').textContent = 'Hết thời gian!';
    document.getElementById('result-subtitle').textContent = `Bạn đã ghép được ${game.matchedCount} / ${cfg.totalPairs} cặp từ`;
  }

  document.getElementById('res-xp').textContent = `+${earnedXp} KN`;
  document.getElementById('res-acc').textContent = `${accuracy}%`;
  document.getElementById('res-combo').textContent = `x${game.maxCombo}`;
  document.getElementById('res-boost-reward').classList.toggle('hidden', !earnedBoost);

  const mistakes = Array.from(game.mistakesMap.values());
  const mistakesWrap = document.getElementById('res-mistakes-wrap');
  const mistakesList = document.getElementById('res-mistakes-list');
  if (mistakes.length > 0) {
    mistakesWrap.classList.remove('hidden');
    mistakesList.innerHTML = mistakes
      .map(
        (w) => `
        <div class="mistake-row">
          <div>
            <strong>${escapeHtml(w.en)}</strong>
            <span style="color:#94a3b8;"> — ${escapeHtml(w.vi)}</span>
          </div>
          <button type="button" class="mistake-speak-btn" data-speak="${escapeHtml(w.en)}" title="Nghe phát âm">🔊</button>
        </div>`
      )
      .join('');
  } else {
    mistakesWrap.classList.add('hidden');
  }

  const primaryBtn = document.getElementById('btn-result-primary');
  if (won && cfg.level < LEVELS.length) {
    primaryBtn.textContent = `TIẾP TỤC CẤP ĐỘ ${cfg.level + 1}`;
    primaryBtn.dataset.action = 'next';
  } else if (won) {
    primaryBtn.textContent = 'CHƠI LẠI CẤP ĐỘ 9';
    primaryBtn.dataset.action = 'retry';
  } else {
    primaryBtn.textContent = 'THỬ LẠI NGAY';
    primaryBtn.dataset.action = 'retry';
  }

  modal.classList.remove('hidden');
}

/* ==========================================================================
   VOCABULARY MANAGER UI
   ========================================================================== */
function setVocabTab(tab) {
  activeVocabTab = tab;
  document.querySelectorAll('.vtab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.vtab === tab);
  });
  document.getElementById('vtab-list').classList.toggle('hidden', tab !== 'list');
  document.getElementById('vtab-paste').classList.toggle('hidden', tab !== 'paste');
  document.getElementById('vtab-sheets').classList.toggle('hidden', tab !== 'sheets');
}

function renderVocabTopicFilter() {
  const sel = document.getElementById('vocab-filter-topic');
  const prev = sel.value || '__ALL__';
  const weakCount = appState.vocab.filter((w) => (w.wrongCount || 0) > 0).length;
  const topics = getTopics(appState.vocab);

  sel.innerHTML = [
    `<option value="__ALL__">Tất cả (${appState.vocab.length})</option>`,
    `<option value="__WEAK__">Từ hay sai (${weakCount})</option>`,
    ...topics.map(([t, c]) => `<option value="${escapeHtml(t)}">${escapeHtml(t)} (${c})</option>`),
  ].join('');

  if ([...sel.options].some((o) => o.value === prev)) {
    sel.value = prev;
  }
}

function renderVocabList() {
  const q = document.getElementById('vocab-search').value.trim().toLowerCase();
  const topicFilter = document.getElementById('vocab-filter-topic').value || '__ALL__';
  let items = getActiveDeckWords(appState.vocab, topicFilter);

  if (q) {
    items = items.filter((w) => w.en.toLowerCase().includes(q) || w.vi.toLowerCase().includes(q));
  }

  const container = document.getElementById('vocab-list-container');
  if (items.length === 0) {
    container.innerHTML = `<div class="empty-state">Chưa có từ nào khớp bộ lọc.</div>`;
    return;
  }

  container.innerHTML = items
    .map(
      (w) => `
      <div class="vocab-item">
        <div class="vocab-item-main">
          <div class="vocab-item-words">
            <strong>${escapeHtml(w.en)}</strong>
            <span style="color:var(--text-muted);"> • </span>
            <span>${escapeHtml(w.vi)}</span>
          </div>
          <div class="vocab-item-meta">
            <span class="tag-chip">${escapeHtml(w.topic || 'Cá nhân')}</span>
            ${w.wrongCount > 0 ? `<span class="tag-wrong">Sai ${w.wrongCount} lần</span>` : ''}
          </div>
        </div>
        <div class="vocab-item-actions">
          <button type="button" class="mini-icon-btn" data-speak="${escapeHtml(w.en)}" title="Nghe phát âm">🔊</button>
          <button type="button" class="mini-icon-btn danger" data-delete-id="${escapeHtml(w.id)}" title="Xóa từ">✕</button>
        </div>
      </div>`
    )
    .join('');
}

function renderVocabManager() {
  document.getElementById('vocab-total-badge').textContent = `${appState.vocab.length} từ`;
  document.getElementById('sheet-url-input').value = appState.sheetUrl || DEFAULT_SHEET_URL;
  document.getElementById('toggle-autosync-sheet').checked = appState.autoSyncSheet !== false;

  const syncLabel = document.getElementById('sheet-last-synced');
  if (appState.lastSyncedAt) {
    const d = new Date(appState.lastSyncedAt);
    syncLabel.textContent = `Đồng bộ lúc ${d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`;
  } else {
    syncLabel.textContent = `Đã nạp sẵn ${DEFAULT_VOCAB_RAW.length} từ PDF`;
  }

  setVocabTab(activeVocabTab);
  renderVocabTopicFilter();
  renderVocabList();
}

/* ==========================================================================
   GOOGLE SHEETS LIVE SYNC
   ========================================================================== */
async function syncFromGoogleSheet({ silent = false, fromLobby = false } = {}) {
  const inputEl = document.getElementById('sheet-url-input');
  const rawUrl = (inputEl && inputEl.value.trim()) || appState.sheetUrl || DEFAULT_SHEET_URL;
  const statusBox = document.getElementById('sheet-status-box');
  const lobbyIcon = document.getElementById('lobby-sync-icon');

  if (!rawUrl) return;
  appState.sheetUrl = rawUrl;
  saveAppState(appState);

  if (lobbyIcon) lobbyIcon.classList.add('animate-spin');
  if (!silent && !fromLobby && statusBox) {
    statusBox.className = 'status-box status-info';
    statusBox.textContent = 'Đang đồng bộ từ Google Sheets...';
  }

  try {
    const pairs = await fetchSheetCsvPairs(rawUrl);
    const modeEl = document.querySelector('input[name="sheet-mode"]:checked');
    const mode = modeEl ? modeEl.value : 'replace';
    const { added, total } = mergePairsIntoVocab(appState, pairs, 'Google Sheets', 'sheets', mode === 'replace');
    appState.lastSyncedAt = Date.now();
    saveAppState(appState);

    renderLobby();
    if (!document.getElementById('view-vocab').classList.contains('hidden')) {
      renderVocabManager();
    }

    if (!silent) {
      if (!fromLobby && statusBox) {
        statusBox.className = 'status-box status-ok';
        statusBox.textContent = `Đồng bộ thành công! Đã cập nhật ${total} từ từ Google Sheets (giữ nguyên thống kê từ hay sai).`;
      }
      showToast(`Đã đồng bộ ${total} từ từ Google Sheets!`);
    } else if (added > 0) {
      showToast(`Tự đồng bộ từ Sheet: ${total} từ sẵn sàng!`);
    }
  } catch (err) {
    if (!silent) {
      if (fromLobby) {
        showToast('Chưa kéo trực tiếp được — hãy kiểm tra quyền chia sẻ của Sheet!');
      } else if (statusBox) {
        statusBox.className = 'status-box status-warn';
        statusBox.innerHTML = `
          <strong>Chưa thể đồng bộ trực tiếp</strong> (${escapeHtml(err.message)}).<br/>
          Hãy mở Sheet → <strong>Chia sẻ → Bất kỳ ai có đường liên kết (Người xem)</strong> (hoặc <strong>Xuất bản lên web → CSV</strong>), sau đó bấm thử lại!
        `;
      }
    }
  } finally {
    if (lobbyIcon) lobbyIcon.classList.remove('animate-spin');
  }
}

/* ==========================================================================
   EVENT LISTENERS & BOOTSTRAP
   ========================================================================== */
document.getElementById('btn-level-prev').addEventListener('click', () => {
  appState.selectedLevel = appState.selectedLevel > 1 ? appState.selectedLevel - 1 : LEVELS.length;
  saveAppState(appState);
  renderLobby();
});

document.getElementById('btn-level-next').addEventListener('click', () => {
  appState.selectedLevel = appState.selectedLevel < LEVELS.length ? appState.selectedLevel + 1 : 1;
  saveAppState(appState);
  renderLobby();
});

document.getElementById('btn-open-deck-picker').addEventListener('click', openDeckPickerModal);
document.getElementById('btn-close-deck-picker').addEventListener('click', closeDeckPickerModal);

document.getElementById('modal-deck-picker').addEventListener('click', (e) => {
  if (e.target === e.currentTarget) {
    closeDeckPickerModal();
  }
});

document.getElementById('btn-pick-all').addEventListener('click', () => {
  draftSelectedDecks = ['__ALL__'];
  renderDeckPickerModal();
});

document.getElementById('btn-pick-weak').addEventListener('click', () => {
  const weakCount = appState.vocab.filter((w) => (w.wrongCount || 0) > 0).length;
  if (weakCount === 0) return;
  draftSelectedDecks = ['__WEAK__'];
  renderDeckPickerModal();
});

document.getElementById('btn-pick-clear').addEventListener('click', () => {
  draftSelectedDecks = [];
  renderDeckPickerModal();
});

document.getElementById('deck-picker-search').addEventListener('input', renderDeckPickerModal);

document.getElementById('deck-picker-list').addEventListener('click', (e) => {
  const row = e.target.closest('[data-pick-topic]');
  if (!row) return;
  const topic = row.dataset.pickTopic;
  // Switching from All/Weak shortcut to custom multi-select immediately picks this topic
  if (draftSelectedDecks.includes('__ALL__') || draftSelectedDecks.includes('__WEAK__')) {
    draftSelectedDecks = [topic];
  } else if (draftSelectedDecks.includes(topic)) {
    draftSelectedDecks = draftSelectedDecks.filter((t) => t !== topic);
  } else {
    draftSelectedDecks = [...draftSelectedDecks, topic];
  }
  renderDeckPickerModal();
});

document.getElementById('btn-apply-deck-picker').addEventListener('click', () => {
  const activeWords = getActiveDeckWords(appState.vocab, draftSelectedDecks);
  if (draftSelectedDecks.length === 0 || activeWords.length < 5) {
    showToast('Hãy chọn ít nhất 5 từ để bắt đầu chơi!');
    return;
  }
  appState.selectedDecks = draftSelectedDecks.slice();
  saveAppState(appState);
  closeDeckPickerModal();
  renderLobby();
});

document.getElementById('toggle-tts-lobby').addEventListener('change', (e) => {
  appState.ttsEnabled = e.target.checked;
  setAudioPrefs({ tts: appState.ttsEnabled });
  saveAppState(appState);
});

document.getElementById('toggle-sfx-lobby').addEventListener('change', (e) => {
  appState.sfxEnabled = e.target.checked;
  setAudioPrefs({ sfx: appState.sfxEnabled });
  saveAppState(appState);
});

document.getElementById('btn-boost-info').addEventListener('click', () => {
  showToast(`Bạn có ${appState.boosts} lần tăng +15 giây. Vượt màn chính xác ≥90% để nhận thêm!`);
});

document.getElementById('btn-open-vocab-top').addEventListener('click', () => showView('vocab'));
document.getElementById('btn-open-vocab-inline').addEventListener('click', () => {
  activeVocabTab = 'sheets';
  showView('vocab');
});
document.getElementById('btn-sync-lobby').addEventListener('click', () => {
  syncFromGoogleSheet({ silent: false, fromLobby: true });
});

document.getElementById('btn-start-game').addEventListener('click', () => {
  unlockAudio();
  startNewGame(appState.selectedLevel);
});

document.getElementById('word-board').addEventListener('pointerdown', (e) => {
  const btn = e.target.closest('.word-tile');
  if (!btn || btn.disabled) return;
  e.preventDefault();
  handleCardTap(btn.dataset.side, Number(btn.dataset.idx));
});

window.addEventListener('keydown', (e) => {
  if (!game || game.ended || game.paused) return;
  if (document.getElementById('view-play').classList.contains('hidden')) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;

  const key = e.key.toUpperCase();
  const leftIdx = LEFT_KEYS.indexOf(key);
  if (leftIdx !== -1) {
    e.preventDefault();
    handleCardTap('left', leftIdx);
    return;
  }
  const rightIdx = RIGHT_KEYS.indexOf(key);
  if (rightIdx !== -1) {
    e.preventDefault();
    handleCardTap('right', rightIdx);
    return;
  }
  const altRightIdx = ALT_RIGHT_KEYS.indexOf(key);
  if (altRightIdx !== -1) {
    e.preventDefault();
    handleCardTap('right', altRightIdx);
  }
});

document.getElementById('btn-use-boost').addEventListener('click', useTimeBoost);
document.getElementById('btn-boost-pill').addEventListener('click', useTimeBoost);

document.getElementById('btn-toggle-tts-play').addEventListener('click', () => {
  appState.ttsEnabled = !appState.ttsEnabled;
  setAudioPrefs({ tts: appState.ttsEnabled });
  saveAppState(appState);
  renderPlayHud();
  showToast(appState.ttsEnabled ? 'Đã bật đọc phát âm tiếng Anh' : 'Đã tắt đọc phát âm');
});

document.getElementById('btn-toggle-keys').addEventListener('click', () => {
  appState.showKeyHints = !appState.showKeyHints;
  saveAppState(appState);
  renderBoard();
});

document.getElementById('btn-exit-game').addEventListener('click', () => {
  if (!game || game.ended) {
    showView('lobby');
    return;
  }
  game.paused = true;
  document.getElementById('modal-exit').classList.remove('hidden');
});

document.getElementById('btn-exit-resume').addEventListener('click', () => {
  if (game) {
    game.paused = false;
    game.lastTickTs = performance.now();
  }
  document.getElementById('modal-exit').classList.add('hidden');
});

document.getElementById('btn-exit-confirm').addEventListener('click', () => {
  clearAllGameTimers();
  game = null;
  showView('lobby');
});

document.getElementById('btn-result-primary').addEventListener('click', (e) => {
  if (e.currentTarget.dataset.action === 'next' && appState.selectedLevel < LEVELS.length) {
    appState.selectedLevel++;
    saveAppState(appState);
  }
  startNewGame(appState.selectedLevel);
});

document.getElementById('btn-result-retry').addEventListener('click', () => startNewGame(appState.selectedLevel));
document.getElementById('btn-result-lobby').addEventListener('click', () => {
  game = null;
  showView('lobby');
});

document.getElementById('app-frame').addEventListener('click', (e) => {
  const speakBtn = e.target.closest('[data-speak]');
  if (speakBtn) {
    Sound.speak(speakBtn.dataset.speak, true);
    return;
  }
  const delBtn = e.target.closest('[data-delete-id]');
  if (delBtn) {
    appState.vocab = appState.vocab.filter((w) => w.id !== delBtn.dataset.deleteId);
    saveAppState(appState);
    renderVocabManager();
    showToast('Đã xóa từ khỏi kho');
  }
});

document.getElementById('btn-vocab-back').addEventListener('click', () => showView('lobby'));
document.querySelectorAll('.vtab-btn').forEach((btn) => {
  btn.addEventListener('click', () => setVocabTab(btn.dataset.vtab));
});

document.getElementById('form-add-word').addEventListener('submit', (e) => {
  e.preventDefault();
  const en = document.getElementById('input-en').value.trim();
  const vi = document.getElementById('input-vi').value.trim();
  const topic = document.getElementById('input-topic').value.trim() || 'Cá nhân';
  if (!en || !vi) return;

  const { added } = mergePairsIntoVocab(appState, [{ en, vi, topic }], topic, 'custom', false);
  if (added > 0) {
    document.getElementById('input-en').value = '';
    document.getElementById('input-vi').value = '';
    document.getElementById('input-en').focus();
    renderVocabManager();
    showToast(`Đã thêm "${en}"`);
  } else {
    showToast('Cặp từ này đã có trong kho!');
  }
});

document.getElementById('vocab-search').addEventListener('input', renderVocabList);
document.getElementById('vocab-filter-topic').addEventListener('change', renderVocabList);

const pasteTextarea = document.getElementById('paste-textarea');
function updatePastePreview() {
  const valid = pasteTextarea.value.split(/\r?\n/).map(parseLineToPair).filter(Boolean);
  document.getElementById('paste-preview-count').textContent = `${valid.length} cặp hợp lệ`;
  return valid;
}

pasteTextarea.addEventListener('input', updatePastePreview);

document.getElementById('btn-paste-sample').addEventListener('click', () => {
  pasteTextarea.value = [
    'enthusiastic - nhiệt tình',
    'punctual - đúng giờ',
    'reliable - đáng tin cậy',
    'spontaneous - tự phát, ngẫu hứng',
    'versatile - đa năng',
  ].join('\n');
  updatePastePreview();
});

document.getElementById('btn-paste-import').addEventListener('click', () => {
  const pairs = updatePastePreview();
  const msgEl = document.getElementById('paste-status-msg');
  if (pairs.length === 0) {
    msgEl.textContent = 'Chưa nhận diện được cặp từ nào. Hãy nhập dạng: english - nghĩa Việt';
    msgEl.style.color = '#ef4444';
    msgEl.classList.remove('hidden');
    return;
  }
  const topic = document.getElementById('paste-topic-input').value.trim() || 'Tự nhập';
  const { added, skipped } = mergePairsIntoVocab(appState, pairs, topic, 'custom', false);
  pasteTextarea.value = '';
  updatePastePreview();
  appState.selectedDecks = [topic];
  saveAppState(appState);
  renderVocabManager();

  msgEl.textContent = `Đã thêm ${added} từ mới vào bộ "${topic}"${skipped > 0 ? ` (bỏ qua ${skipped} từ trùng)` : ''}!`;
  msgEl.style.color = '#58cc02';
  msgEl.classList.remove('hidden');
  showToast(`Đã thêm ${added} từ mới!`);
});

document.getElementById('toggle-autosync-sheet').addEventListener('change', (e) => {
  appState.autoSyncSheet = e.target.checked;
  saveAppState(appState);
  showToast(appState.autoSyncSheet ? 'Đã bật tự đồng bộ khi mở web' : 'Đã tắt tự đồng bộ');
});

document.getElementById('btn-sync-sheet').addEventListener('click', () => {
  syncFromGoogleSheet({ silent: false, fromLobby: false });
});

document.getElementById('input-csv-file').addEventListener('change', (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const text = String(reader.result || '');
    const pairs = file.name.endsWith('.tsv')
      ? text.split(/\r?\n/).map(parseLineToPair).filter(Boolean)
      : parseCSV(text);
    if (pairs.length === 0) {
      showToast('Không đọc được cặp từ nào trong file!');
      return;
    }
    const mode = document.querySelector('input[name="sheet-mode"]:checked').value;
    const { total } = mergePairsIntoVocab(appState, pairs, 'Google Sheets', 'sheets', mode === 'replace');
    appState.lastSyncedAt = Date.now();
    saveAppState(appState);
    renderVocabManager();
    showToast(`Đã cập nhật ${total} từ từ file CSV!`);
  };
  reader.readAsText(file, 'utf-8');
  e.target.value = '';
});

document.getElementById('btn-export-json').addEventListener('click', () => {
  const filename = `vocab-speed-match-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const payload = JSON.stringify(appState, null, 2);
  if (window.AndroidBridge && typeof window.AndroidBridge.exportJson === 'function') {
    try {
      window.AndroidBridge.exportJson(filename, payload);
      return;
    } catch (_) {}
  }
  const blob = new Blob([payload], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Đã tải xuống bản sao lưu JSON!');
});

document.getElementById('input-import-json').addEventListener('change', (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(String(reader.result || ''));
      if (!data || !Array.isArray(data.vocab)) throw new Error('Invalid');
      appState = {
        ...appState,
        ...data,
        selectedDecks: normalizeSelectedDecks(data.selectedDecks, data.selectedDeck),
      };
      saveAppState(appState);
      renderVocabManager();
      showToast(`Đã khôi phục ${appState.vocab.length} từ và tiến độ học!`);
    } catch (_) {
      showToast('File JSON không hợp lệ!');
    }
  };
  reader.readAsText(file, 'utf-8');
  e.target.value = '';
});

document.getElementById('btn-reset-weak').addEventListener('click', () => {
  appState.vocab.forEach((w) => (w.wrongCount = 0));
  saveAppState(appState);
  renderVocabManager();
  showToast('Đã đặt lại thống kê từ hay sai!');
});

document.getElementById('btn-restore-defaults').addEventListener('click', () => {
  const { added } = mergePairsIntoVocab(
    appState,
    DEFAULT_VOCAB_RAW.map(([en, vi, topic]) => ({ en, vi, topic })),
    'Trang 1',
    'sheets',
    false
  );
  renderVocabManager();
  showToast(
    added > 0
      ? `Đã khôi phục thêm ${added} từ từ sổ tay PDF!`
      : `Toàn bộ ${DEFAULT_VOCAB_RAW.length} từ PDF đã có sẵn trong kho!`
  );
});

// Handle Android hardware Back button cleanly across modals and views
window.__handleAndroidBack = () => {
  if (!document.getElementById('modal-deck-picker').classList.contains('hidden')) {
    closeDeckPickerModal();
    return true;
  }
  if (!document.getElementById('modal-exit').classList.contains('hidden')) {
    document.getElementById('btn-exit-resume').click();
    return true;
  }
  if (!document.getElementById('modal-result').classList.contains('hidden')) {
    game = null;
    showView('lobby');
    return true;
  }
  if (!document.getElementById('view-play').classList.contains('hidden')) {
    document.getElementById('btn-exit-game').click();
    return true;
  }
  if (!document.getElementById('view-vocab').classList.contains('hidden')) {
    showView('lobby');
    return true;
  }
  return false;
};

// Register PWA Service Worker on web hosts (not needed inside bundled Android APK assets)
if ('serviceWorker' in navigator && window.location.hostname !== 'appassets.androidplatform.net') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

// Boot UI + Silent Background Google Sheets Auto-Sync
updateThemeColor('lobby');
renderLobby();
if (appState.autoSyncSheet && appState.sheetUrl) {
  syncFromGoogleSheet({ silent: true, fromLobby: true });
}
