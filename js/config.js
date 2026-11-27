export const STORAGE_KEY = 'vocab_speed_match_v2';
export const LEGACY_STORAGE_KEY = 'vocab_speed_match_v1';

// Pre-linked personal Google Sheet inside Drive folder Vocabulary/
export const DEFAULT_SHEET_URL =
  'https://docs.google.com/spreadsheets/d/1xIUAU2NzXEObAdIiDzZbs7J-lb1vtKuDp1EUD3lsdHM/edit';

// 9 progression levels totaling 360 KN (every level is a clean multiple of 5 pairs)
export const LEVELS = [
  { level: 1, totalPairs: 25, checkpoints: [5, 10, 20], durationSec: 105, rewardXp: 20 },
  { level: 2, totalPairs: 30, checkpoints: [5, 15, 25], durationSec: 105, rewardXp: 25 },
  { level: 3, totalPairs: 35, checkpoints: [10, 20, 30], durationSec: 105, rewardXp: 30 },
  { level: 4, totalPairs: 40, checkpoints: [10, 20, 35], durationSec: 105, rewardXp: 35 },
  { level: 5, totalPairs: 50, checkpoints: [10, 25, 40], durationSec: 105, rewardXp: 40 },
  { level: 6, totalPairs: 60, checkpoints: [15, 30, 50], durationSec: 105, rewardXp: 45 },
  { level: 7, totalPairs: 70, checkpoints: [15, 35, 60], durationSec: 105, rewardXp: 50 },
  { level: 8, totalPairs: 80, checkpoints: [20, 45, 70], durationSec: 105, rewardXp: 55 },
  { level: 9, totalPairs: 90, checkpoints: [25, 55, 80], durationSec: 105, rewardXp: 60 },
];

export const LEFT_KEYS = ['1', '2', '3', '4', '5'];
export const RIGHT_KEYS = ['Q', 'W', 'E', 'R', 'T'];
export const ALT_RIGHT_KEYS = ['6', '7', '8', '9', '0'];
