// 天氣分類、時段（日出日落）、主題配色及各種工具函式

export const DOW = '日一二三四五六';
export const MACAU = { lat: 22.1987, lon: 113.5439 };

export const KIND_LABEL = {
  clear: '天晴', partly: '部分時間有陽光', cloudy: '多雲', overcast: '密雲',
  fog: '有霧', rain: '有雨', thunder: '雷暴',
};
export const PHASE_LABEL = { dawn: '清晨', day: '日間', dusk: '黃昏', night: '夜間' };

export function condLabel(c) {
  if (!c) return '--';
  if (c.kind === 'rain') return c.intensity >= 3 ? '大雨' : c.intensity <= 1 ? '有驟雨' : '有雨';
  if (c.kind === 'partly') return '間有陽光';
  return KIND_LABEL[c.kind] ?? '--';
}

/** 依 SMG 中文天氣描述分類 */
export function classifyText(t) {
  if (!t) return { kind: 'cloudy', intensity: 0 };
  const first = t.split(/[。，,；;\n]/)[0];
  if (/雷暴|雷雨|閃電/.test(t)) return { kind: 'thunder', intensity: /大|暴|強/.test(t) ? 3 : 2 };
  if (/雨/.test(t)) {
    let i = 2;
    if (/驟雨|幾陣|一兩陣|微雨|毛毛|零星|短暫/.test(t)) i = 1;
    if (/大雨|暴雨|大驟雨/.test(t)) i = 3;
    return { kind: 'rain', intensity: i };
  }
  if (/霧|煙霞|煙霾/.test(first)) return { kind: 'fog', intensity: /濃霧|大霧/.test(first) ? 2 : 1 };
  if (/天晴|晴朗/.test(t) && !/多雲|密雲/.test(first)) return { kind: 'clear', intensity: 0 };
  if (/陽光|間晴|晴/.test(t)) return { kind: 'partly', intensity: 0 };
  if (/密雲|陰/.test(t)) return { kind: 'overcast', intensity: 0 };
  return { kind: 'cloudy', intensity: 0 };
}

/** Open-Meteo WMO 天氣代碼分類 */
export function classifyWmo(c) {
  if (c == null) return { kind: 'cloudy', intensity: 0 };
  if (c === 0) return { kind: 'clear', intensity: 0 };
  if (c <= 2) return { kind: 'partly', intensity: 0 };
  if (c === 3) return { kind: 'cloudy', intensity: 0 };
  if (c === 45 || c === 48) return { kind: 'fog', intensity: 1 };
  if (c >= 95) return { kind: 'thunder', intensity: c >= 96 ? 3 : 2 };
  if ([65, 67, 82].includes(c)) return { kind: 'rain', intensity: 3 };
  if ([55, 57, 63, 66, 81].includes(c)) return { kind: 'rain', intensity: 2 };
  if (c >= 51) return { kind: 'rain', intensity: 1 };
  return { kind: 'cloudy', intensity: 0 };
}

export const WMO_TEXT = {
  0: '天晴', 1: '大致天晴', 2: '部分時間有陽光', 3: '多雲', 45: '有霧', 48: '有霧',
  51: '有微雨', 53: '有微雨', 55: '持續微雨', 56: '有微雨', 57: '有微雨',
  61: '有雨', 63: '有雨', 65: '大雨', 66: '有雨', 67: '大雨',
  80: '有幾陣驟雨', 81: '有驟雨', 82: '大驟雨', 95: '有雷暴', 96: '雷暴，可能伴有冰雹', 99: '強烈雷暴',
};

/** 以澳門時區取得現在時間 */
export function macauNow(d = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Macau', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(d).map((p) => [p.type, p.value]),
  );
  const y = +parts.year, m = +parts.month, day = +parts.day;
  const hh = +parts.hour % 24, mm = +parts.minute, ss = +parts.second;
  return {
    y, m, d: day, hh, mm, ss,
    minutes: hh * 60 + mm + ss / 60,
    dateStr: `${parts.year}-${parts.month}-${parts.day}`,
    dow: new Date(Date.UTC(y, m - 1, day)).getUTCDay(),
  };
}

/** NOAA 近似公式計算日出日落（以澳門當地分鐘數表示） */
export function sunTimes({ y, m, d }, lat = MACAU.lat, lon = MACAU.lon) {
  const rad = Math.PI / 180;
  const doy = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / 86400000);
  const g = (2 * Math.PI / 365) * (doy - 1 + 0.5);
  const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g)
    - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g)
    + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const cosHa = Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(decl)) - Math.tan(lat * rad) * Math.tan(decl);
  const ha = Math.acos(Math.max(-1, Math.min(1, cosHa))) / rad;
  const tz = 8 * 60;
  return {
    rise: 720 - 4 * (lon + ha) - eqt + tz,
    set: 720 - 4 * (lon - ha) - eqt + tz,
  };
}

export function phaseOf(min, rise, set) {
  const band = 45;
  if (min < rise - band || min > set + band) return 'night';
  if (min < rise + band) return 'dawn';
  if (min > set - band) return 'dusk';
  return 'day';
}

export const fmtMin = (min) => {
  if (min == null || !Number.isFinite(min)) return '--:--';
  const t = Math.round(min);
  return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

/* ---------- 配色 ---------- */
const PHASE = {
  dawn: { bg: ['#1d2150', '#6b4a8e', '#f0a07a'], accent: '#ffc29a', accent2: '#ff8fb1' },
  day: { bg: ['#0a4f96', '#2a86d1', '#86cdfa'], accent: '#7ff3ff', accent2: '#ffe27a' },
  dusk: { bg: ['#191340', '#6e2a6a', '#f2785a'], accent: '#ffa36e', accent2: '#ff6fae' },
  night: { bg: ['#03050f', '#0a1236', '#1a2860'], accent: '#8f86ff', accent2: '#5fd4ff' },
};
const WX = {
  clear: { mix: 0 },
  partly: { mix: 0.12, tint: '#6a7d96' },
  cloudy: { mix: 0.38, tint: '#55657c' },
  overcast: { mix: 0.56, tint: '#434e60', accent: '#b9c7dc' },
  fog: { mix: 0.5, tint: '#8b97a6', accent: '#dfe7f0' },
  rain: { mix: 0.64, tint: '#26323f', accent: '#5ad1ff' },
  thunder: { mix: 0.8, tint: '#15182a', accent: '#c59bff' },
};

const hexToRgb = (h) => { h = h.replace('#', ''); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };
const rgbToHex = (r) => '#' + r.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
export const mix = (a, b, t) => { const A = hexToRgb(a), B = hexToRgb(b); return rgbToHex(A.map((v, i) => v + (B[i] - v) * t)); };
export const hexA = (hex, a) => { const [r, g, b] = hexToRgb(hex); return `rgba(${r},${g},${b},${a})`; };

export function palette(phase, kind) {
  const P = PHASE[phase] || PHASE.day;
  const W = WX[kind] || WX.cloudy;
  let tint = W.tint;
  if (tint && phase === 'night') tint = mix(tint, '#000000', 0.55);
  else if (tint && (phase === 'dawn' || phase === 'dusk')) tint = mix(tint, '#000000', 0.25);
  const bg = P.bg.map((c, i) => (tint ? mix(c, tint, Math.min(0.92, W.mix * (i === 2 ? 1.1 : 1))) : c));
  const accent = W.accent ? mix(P.accent, W.accent, 0.7) : P.accent;
  return { bg, accent, accent2: P.accent2 };
}

/* ---------- 指標說明 ---------- */
export function beaufort(kmh) {
  if (kmh == null) return null;
  const thr = [1, 6, 12, 20, 29, 39, 50, 62, 75, 89, 103, 118];
  const i = thr.findIndex((t) => kmh < t);
  return i < 0 ? 12 : i;
}
const DIRS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const DIRS_TC = ['北', '北微東', '東北', '東北偏東', '東', '東南偏東', '東南', '東南偏南', '南', '西南偏南', '西南', '西南偏西', '西', '西北偏西', '西北', '西北偏北'];
export const dirToDeg = (s) => { const i = DIRS.indexOf(String(s || '').toUpperCase()); return i < 0 ? null : i * 22.5; };
export const degToTc = (deg) => (deg == null ? '--' : DIRS_TC[Math.round(((deg % 360) + 360) % 360 / 22.5) % 16]);

export function uvLevel(v) {
  if (v == null) return { label: '--', color: '#8899aa' };
  if (v <= 2) return { label: '低', color: '#3ddc84' };
  if (v <= 5) return { label: '中等', color: '#ffd33d' };
  if (v <= 7) return { label: '高', color: '#ff9a3c' };
  if (v <= 10) return { label: '甚高', color: '#ff4d5e' };
  return { label: '極高', color: '#b86bff' };
}

export function humidityText(h) {
  if (h == null) return '--';
  if (h >= 90) return '非常潮濕';
  if (h >= 75) return '潮濕';
  if (h >= 50) return '舒適';
  if (h >= 30) return '乾燥';
  return '非常乾燥';
}

export function dewText(d) {
  if (d == null) return '--';
  if (d >= 24) return '非常悶熱';
  if (d >= 21) return '悶熱';
  if (d >= 16) return '略感潮濕';
  if (d >= 10) return '舒適';
  return '乾爽';
}

export function aqiColor(text = '') {
  if (/嚴重/.test(text)) return '#b0204a';
  if (/非常不良/.test(text)) return '#b86bff';
  if (/不良/.test(text)) return '#ff4d5e';
  if (/差/.test(text)) return '#ff9a3c';
  if (/普通/.test(text)) return '#ffd33d';
  if (/良好/.test(text)) return '#3ddc84';
  return '#8899aa';
}
