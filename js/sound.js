let audioCtx = null;
let sfxEnabled = true;
let ttsEnabled = true;

export function setAudioPrefs({ sfx, tts }) {
  if (typeof sfx === 'boolean') sfxEnabled = sfx;
  if (typeof tts === 'boolean') ttsEnabled = tts;
}

export function unlockAudio() {
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) audioCtx = new Ctx();
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq, durationSec, type = 'sine', gainVal = 0.14, delaySec = 0) {
  if (!sfxEnabled) return;
  const ctx = unlockAudio();
  if (!ctx) return;
  const now = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

export const Sound = {
  select() {
    playTone(540, 0.045, 'triangle', 0.07);
  },
  match(combo) {
    const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
    const base = scale[Math.min(scale.length - 1, Math.floor((combo - 1) / 2))];
    playTone(base, 0.12, 'triangle', 0.15, 0);
    playTone(base * 1.25, 0.16, 'sine', 0.13, 0.06);
  },
  checkpoint() {
    playTone(659.25, 0.12, 'triangle', 0.13, 0);
    playTone(783.99, 0.12, 'triangle', 0.13, 0.07);
    playTone(1046.5, 0.22, 'sine', 0.15, 0.14);
  },
  wrong() {
    playTone(195, 0.11, 'sawtooth', 0.08, 0);
    playTone(150, 0.16, 'sawtooth', 0.08, 0.08);
  },
  boost() {
    playTone(587.33, 0.09, 'sine', 0.12, 0);
    playTone(880.0, 0.14, 'sine', 0.13, 0.07);
    playTone(1174.66, 0.2, 'sine', 0.12, 0.14);
  },
  win() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      playTone(f, 0.22, 'triangle', 0.15, i * 0.09);
    });
  },
  timeUp() {
    playTone(392, 0.16, 'triangle', 0.11, 0);
    playTone(311.13, 0.22, 'triangle', 0.11, 0.14);
  },
  speak(text, force = false) {
    if (!force && !ttsEnabled) return;
    if (window.AndroidBridge && typeof window.AndroidBridge.speak === 'function') {
      try {
        window.AndroidBridge.speak(String(text));
        return;
      } catch (_) {}
    }
    if (!('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'en-US';
      utter.rate = 1.05;
      window.speechSynthesis.speak(utter);
    } catch (_) {}
  },
};
