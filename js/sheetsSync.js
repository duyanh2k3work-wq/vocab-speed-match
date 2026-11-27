// Parse single pasted line (Excel/Sheets tab-separated or "en - vi", "en: vi", etc.)
export function parseLineToPair(line) {
  const trimmed = line.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  if (/^(english|word|từ|tiếng anh)[\t,;|:-]+(vietnamese|meaning|nghĩa|tiếng việt)/.test(lower)) {
    return null;
  }

  if (trimmed.includes('\t')) {
    const parts = trimmed.split('\t').map((s) => s.trim()).filter(Boolean);
    if (parts.length >= 2) {
      return { en: parts[0], vi: parts[1], topic: parts[2] || null };
    }
  }

  const sepMatch = trimmed.match(/^(.+?)(?:\s+[-–—:|]\s+|\s*[:|;]\s*|,\s*)(.+)$/);
  if (sepMatch) {
    const en = sepMatch[1].trim().replace(/^["']|["']$/g, '');
    const vi = sepMatch[2].trim().replace(/^["']|["']$/g, '');
    if (en && vi) return { en, vi, topic: null };
  }

  return null;
}

// RFC-4180 CSV parser (supports quoted commas and multiline-safe splits)
export function parseCSV(text) {
  const rows = [];
  let row = [];
  let cur = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cur.trim());
      cur = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cur.trim());
      rows.push(row);
      row = [];
      cur = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cur.trim());
      rows.push(row);
      row = [];
      cur = '';
    } else {
      cur += ch;
    }
  }

  if (cur.length > 0 || row.length > 0) {
    row.push(cur.trim());
    rows.push(row);
  }

  const pairs = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (!r || r.length < 2) continue;
    const en = (r[0] || '').trim();
    const vi = (r[1] || '').trim();
    const topic = (r[2] || '').trim() || 'Google Sheets';
    if (!en || !vi) continue;

    if (
      i === 0 &&
      /^(english|word|term|tiếng anh|từ)/i.test(en) &&
      /^(vietnamese|meaning|definition|nghĩa|tiếng việt)/i.test(vi)
    ) {
      continue;
    }
    pairs.push({ en, vi, topic });
  }
  return pairs;
}

export function getGoogleSheetCsvCandidates(inputUrl) {
  const url = inputUrl.trim();
  if (!url) return [];
  if (url.includes('output=csv') || url.includes('format=csv') || url.includes('tqx=out:csv')) {
    return [url];
  }
  const match = url.match(/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (!match) return [];
  const sheetId = match[1];
  const gidMatch = url.match(/gid=(\d+)/);
  const gidParam = gidMatch ? `&gid=${gidMatch[1]}` : '';
  return [
    // gviz endpoint supports CORS directly when Sheet is shared "Anyone with link can view"
    `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv${gidParam}`,
    // Fallback CSV export endpoint
    `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv${gidParam}`,
  ];
}

export async function fetchSheetCsvPairs(rawUrl) {
  const candidates = getGoogleSheetCsvCandidates(rawUrl);
  if (candidates.length === 0) {
    throw new Error('Link Google Sheets chưa đúng định dạng');
  }

  let lastErr = new Error('Không thể kết nối tới Google Sheets');
  for (const url of candidates) {
    try {
      const res = await fetch(url, { mode: 'cors', cache: 'no-store' });
      if (!res.ok) {
        lastErr = new Error(`HTTP ${res.status}`);
        continue;
      }
      const text = await res.text();
      if (text.trim().startsWith('<!DOCTYPE') || text.trim().startsWith('<html')) {
        lastErr = new Error('Sheet chưa bật quyền xem công khai (Bất kỳ ai có liên kết)');
        continue;
      }
      const pairs = parseCSV(text);
      if (pairs.length === 0) {
        lastErr = new Error('Không tìm thấy cặp từ hợp lệ (cần ít nhất 2 cột: English, Vietnamese)');
        continue;
      }
      return pairs;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}
