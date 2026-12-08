// 讀取並解析澳門地球物理氣象局 (SMG) XML 開放數據
import { classifyText, classifyWmo, WMO_TEXT, macauNow, DOW } from './theme.js';

const SMG_FEEDS = ['brief', 'actual', 'forecast', 'sevenday', 'uv', 'uvforecast', 'aqi',
  'typhoon', 'rainstorm', 'monsoon', 'thunderstorm', 'stormsurge'];
const WARN_KINDS = ['typhoon', 'rainstorm', 'monsoon', 'thunderstorm', 'stormsurge'];
export const WARN_LABEL = {
  typhoon: '熱帶氣旋信號', rainstorm: '暴雨警告信號', monsoon: '強烈季候風信號',
  thunderstorm: '雷暴警告信號', stormsurge: '風暴潮警告',
};

/* ---------- 資料來源（雙模式） ----------
 * 1) 同源 Node 代理：以 `npm start` 執行 server.js 時使用 /api/smg/* 與 /api/ext（有伺服器端快取）
 * 2) 靜態模式（GitHub Pages）：瀏覽器直接向 SMG XML 及 Open-Meteo 取資料
 *    SMG 兩個域名目前都沒有回傳 Access-Control-Allow-Origin，瀏覽器會因 CORS 拒絕直接讀取，
 *    因此直接讀取失敗後，最後才改用公開 CORS 代理（proxy.cors.dev，後備 cors.tools）。
 */
const SMG_FILES = {
  brief: 'c_actual_brief.xml',        // 實時天氣簡報
  actual: 'c_actualweather.xml',      // 各氣象站實況
  forecast: 'c_forecast.xml',         // 今明天氣預報
  sevenday: 'c_7daysforecast.xml',    // 七日天氣預報
  uv: 'c_actualUVI.xml',              // 實時紫外線指數
  uvforecast: 'c_forecastUVI.xml',    // 預測紫外線指數
  aqi: 'c_foreiqa.xml',               // 空氣質量預報
  typhoon: 'c_typhoon.xml',           // 熱帶氣旋信號
  rainstorm: 'c_rainstorm.xml',       // 暴雨警告
  monsoon: 'c_monsoon.xml',           // 強烈季候風信號
  thunderstorm: 'c_thunderstorm.xml', // 雷暴警告
  stormsurge: 'c_stormsurge.xml',     // 風暴潮警告
};
const SMG_HOSTS = ['https://xml.dsmg.gov.mo/', 'https://xml.smg.gov.mo/'];

// 公開 CORS 代理（只在直接讀取 SMG 失敗時使用）
const CORS_PROXIES = [
  { name: 'proxy.cors.dev', wrap: (u) => `https://proxy.cors.dev/${u}` },
  { name: 'cors.tools', wrap: (u) => `https://cors.tools/proxy?url=${encodeURIComponent(u)}` },
];

const OPEN_METEO = 'https://api.open-meteo.com/v1/forecast?' + new URLSearchParams({
  latitude: '22.1987',
  longitude: '113.5439',
  daily: 'weather_code,temperature_2m_max,temperature_2m_min,relative_humidity_2m_max,relative_humidity_2m_min,precipitation_probability_max,uv_index_max,wind_speed_10m_max,wind_direction_10m_dominant',
  hourly: 'temperature_2m,relative_humidity_2m,precipitation_probability,weather_code,wind_speed_10m',
  timezone: 'Asia/Macau',
  forecast_days: '11',
}).toString();

// SMG 讀取途徑，按優先次序：node → direct:<host> → proxy:<name>:<host>
const SMG_ROUTES = [
  { id: 'node', kind: 'node' },
  ...SMG_HOSTS.map((host) => ({ id: `direct:${host}`, kind: 'direct', host })),
  ...CORS_PROXIES.flatMap((p) => SMG_HOSTS.map((host) => ({ id: `proxy:${p.name}:${host}`, kind: 'proxy', host, proxy: p }))),
];
let preferredSmgRoute = null; // 記住上次成功的途徑，避免每次都重試已知失敗的途徑

function smgRouteUrl(route, key) {
  if (route.kind === 'node') return `/api/smg/${key}`;
  const direct = route.host + SMG_FILES[key];
  return route.kind === 'proxy' ? route.proxy.wrap(direct) : direct;
}

/* ---------- 工具 ---------- */
async function getText(url, timeout = 15000) {
  const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(timeout) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}
// 確認回應是 SMG XML，而不是代理的錯誤頁或 OSS 錯誤
function looksLikeXml(text) {
  const head = text.slice(0, 600);
  return head.includes('<') && !/<Error>\s*<Code>/.test(head) && !/<html[\s>]/i.test(head);
}

// 同一時間只容許一個「尋找可用途徑」的探測；其他 feed 等探測完成後直接使用結果
let routeProbe = null;

async function trySmgRoute(route, key) {
  try {
    const text = await getText(smgRouteUrl(route, key), route.kind === 'direct' ? 8000 : 20000);
    if (!looksLikeXml(text)) throw new Error('回應不是有效 XML');
    preferredSmgRoute = route;
    return text;
  } catch (e) {
    if (preferredSmgRoute === route) preferredSmgRoute = null;
    throw new Error(`${route.id}: ${e.name === 'TimeoutError' ? '逾時' : e.message}`);
  }
}

async function fetchSmg(key) {
  // 等候進行中的探測
  while (routeProbe) await routeProbe.catch(() => {});

  // 已知道可用途徑：直接使用
  if (preferredSmgRoute) {
    try {
      return await trySmgRoute(preferredSmgRoute, key);
    } catch { /* 該途徑失效，往下重新探測 */ }
  }

  // 可能在上面等候期間另一個 feed 已完成探測
  while (routeProbe) await routeProbe.catch(() => {});
  if (preferredSmgRoute) return trySmgRoute(preferredSmgRoute, key);

  const probe = (async () => {
    const errors = [];
    for (const route of SMG_ROUTES) {
      try {
        return await trySmgRoute(route, key);
      } catch (e) {
        errors.push(e.message);
      }
    }
    throw new Error(errors.join('；') || '所有 SMG 來源均失敗');
  })();
  routeProbe = probe;
  try {
    return await probe;
  } finally {
    if (routeProbe === probe) routeProbe = null;
  }
}

let extRoute = null; // 'node' | 'direct'

async function fetchExt() {
  const errors = [];
  // 先試同源 Node 代理（靜態託管時會 404，隨即改用 Open-Meteo 直接讀取）
  const candidates = extRoute === 'direct' ? [OPEN_METEO] : ['/api/ext', OPEN_METEO];
  for (const url of candidates) {
    try {
      const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const json = await r.json();
      extRoute = url.startsWith('/') ? 'node' : 'direct';
      return json;
    } catch (e) {
      errors.push(`${url.startsWith('/') ? 'node' : 'open-meteo'}: ${e.message}`);
    }
  }
  throw new Error(errors.join('；'));
}
function toXml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('XML 解析失敗');
  return doc;
}
const txt = (el, sel) => {
  const n = sel ? el?.querySelector(sel) : el;
  const v = n?.textContent?.trim();
  return v === undefined || v === '' ? null : v;
};
const num = (v) => { if (v == null) return null; const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
const kids = (el, name) => (el ? [...el.children].filter((c) => c.tagName === name) : []);
const byType = (el, name, type) => kids(el, name).find((c) => txt(c, 'Type') === String(type));
const val = (node) => num(txt(node, 'dValue') ?? txt(node, 'Value'));

/* ---------- 解析 ---------- */
function parseBrief(doc) {
  const c = doc.querySelector('Custom');
  return {
    validFor: txt(c, 'ValidFor'),
    temp: num(txt(c, 'Temperature > Value')),
    humidity: num(txt(c, 'Humidity > Value')),
    windSpeed: num(txt(c, 'WindSpeed > Value')),
    windLevel: txt(c, 'WindSpeedDescription'),
    windDir: txt(c, 'WindDirection > Value'),
    windDirDesc: txt(c, 'WindDescription'),
    iconDesc: txt(c, 'IconDescription'),
    iconUrl: txt(c, 'IconURL'),
    status: txt(c, 'WeatherStatus'),
    feelsLevel: num(txt(c, 'FeelsLikeLevel')),
    feelsDesc: txt(c, 'FeelsLikeDescription'),
  };
}

function parseActual(doc) {
  return [...doc.querySelectorAll('WeatherReport > station')].map((s) => {
    const rain = {};
    kids(s, 'Rainfall').forEach((r) => { rain[txt(r, 'Type')] = val(r); });
    const wd = kids(s, 'WindDirection')[0];
    return {
      code: s.getAttribute('code'),
      name: txt(s, 'stationname'),
      time: txt(s, 'RecordTime'),
      temp: val(kids(s, 'Temperature')[0]),
      max: val(kids(s, 'Temperature_daily_max')[0]),
      min: val(kids(s, 'Temperature_daily_min')[0]),
      humidity: val(kids(s, 'Humidity')[0]),
      dew: val(kids(s, 'DewPoint')[0]),
      wind: val(kids(s, 'WindSpeed')[0]),
      gust: val(kids(s, 'WindGust')[0]),
      windDir: txt(wd, 'Value'),
      windDeg: num(txt(wd, 'Degree')),
      windDirDesc: txt(wd, 'WindDescription'),
      pressure: val(kids(s, 'MeanSeaLevelPressure')[0]),
      rainNow: rain['3'] ?? null,
      rainAcc: rain['5'] ?? null,
      feelsLevel: num(txt(s, 'FeelsLikeLevel')),
      feelsDesc: txt(s, 'FeelsLikeDescription'),
    };
  });
}

function parseForecast(doc) {
  return {
    situation: txt(doc, 'TodaySituation'),
    items: [...doc.querySelectorAll('WeatherForecast')].map((f) => ({
      date: txt(f, 'ValidFor'),
      desc: txt(f, 'WeatherDescription'),
    })),
    issued: txt(doc, 'SysPubdate'),
  };
}

function parseSevenDay(doc) {
  return {
    issued: txt(doc, 'IssuedTime') ?? txt(doc, 'SysPubdate'),
    days: [...doc.querySelectorAll('WeatherForecast')].map((f) => ({
      date: txt(f, 'ValidFor'),
      dow: txt(f, 'c_DayOfWeek'),
      status: txt(f, 'WeatherStatus'),
      iconUrl: txt(f, 'IconURL'),
      tmax: val(byType(f, 'Temperature', 1)),
      tmin: val(byType(f, 'Temperature', 2)),
      hmax: val(byType(f, 'Humidity', 1)),
      hmin: val(byType(f, 'Humidity', 2)),
      desc: txt(f, 'WeatherDescription'),
    })),
  };
}

const parseUv = (doc) => ({ value: num(txt(doc, 'ActualUVBReport UV-Index Value')), time: txt(doc, 'RecordTime') });
const parseUvForecast = (doc) => ({
  value: num(txt(doc, 'ForecastUVBReport UV-Index Value')),
  date: txt(doc, 'ValidFor'),
  desc: txt(doc, 'ForecastUVBReport Description'),
});

function parseAqi(doc) {
  return {
    title: txt(doc, 'ReportDescription'),
    stations: [...doc.querySelectorAll('AQIForecastReport Station')].map((s) => ({
      name: txt(s, 'Stationname'),
      value: txt(s, 'AQIForecast Value'),
      desc: txt(s, 'AQIForecastDescription'),
    })),
    level: txt(doc, 'Complementary Level'),
    sensitive: txt(doc, 'Complementary SensitivePopulationGroups'),
    general: txt(doc, 'Complementary GeneralPublic'),
  };
}

function parseWarning(doc, kind) {
  const node = doc.querySelector('Custom')?.firstElementChild;
  const base = { kind, label: WARN_LABEL[kind], active: false };
  if (!node) return base;
  const inforce = txt(node, ':scope > Inforce');
  const status = txt(node, ':scope > Status');
  const code = txt(node, ':scope > Warncode');
  return {
    ...base,
    active: inforce === '1' || (status != null && status !== '0' && status !== 'NIL'),
    code: code && code !== 'NIL' ? code : null,
    name: txt(node, ':scope > Name'),
    desc: txt(node, ':scope > Description') || txt(node, ':scope > Major'),
    icon: txt(node, 'Icon > IconURL'),
    issued: txt(node, ':scope > IssuedAt'),
  };
}

/* ---------- 9 天預報合併：SMG 7 日 + Open-Meteo 延伸 ---------- */
const dowOf = (date) => { const [y, m, d] = date.split('-').map(Number); return DOW[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]; };
const round = (v) => (v == null ? null : Math.round(v));

function buildDays(seven, ext, today) {
  const days = (seven?.days || [])
    .filter((d) => d.date && d.date >= today)
    .map((d) => ({ ...d, dow: d.dow || dowOf(d.date), cls: classifyText(d.desc), source: 'smg' }));

  const D = ext?.daily;
  if (D?.time) {
    for (let i = 0; i < D.time.length && days.length < 9; i++) {
      const date = D.time[i];
      if (date < today) continue;
      if (days.length && date <= days[days.length - 1].date) continue;
      const code = D.weather_code?.[i];
      const pop = D.precipitation_probability_max?.[i];
      days.push({
        date,
        dow: dowOf(date),
        tmax: round(D.temperature_2m_max?.[i]),
        tmin: round(D.temperature_2m_min?.[i]),
        hmax: round(D.relative_humidity_2m_max?.[i]),
        hmin: round(D.relative_humidity_2m_min?.[i]),
        pop,
        uv: D.uv_index_max?.[i],
        windMax: D.wind_speed_10m_max?.[i],
        windDeg: D.wind_direction_10m_dominant?.[i],
        wmo: code,
        desc: `${WMO_TEXT[code] ?? '多雲'}。${pop != null ? `模型預測降雨機率約 ${pop}%。` : ''}`,
        cls: classifyWmo(code),
        source: 'ext',
      });
    }
  }
  return days.slice(0, 9);
}

/* ---------- 主入口 ---------- */
export async function loadAll() {
  const errors = [];
  const results = await Promise.allSettled([
    ...SMG_FEEDS.map((k) => fetchSmg(k).then(toXml)),
    fetchExt(),
  ]);

  const docs = {};
  SMG_FEEDS.forEach((k, i) => {
    const r = results[i];
    if (r.status === 'fulfilled') docs[k] = r.value;
    else errors.push({ feed: k, error: r.reason?.message });
  });
  const extR = results[SMG_FEEDS.length];
  let ext = null;
  if (extR.status === 'fulfilled') ext = extR.value;
  else errors.push({ feed: 'ext', error: extR.reason?.message });

  const safe = (fn, name, ...args) => {
    if (!docs[name]) return null;
    try { return fn(docs[name], ...args); } catch (e) { errors.push({ feed: name, error: e.message }); return null; }
  };

  const seven = safe(parseSevenDay, 'sevenday');
  const now = macauNow();
  return {
    brief: safe(parseBrief, 'brief'),
    stations: safe(parseActual, 'actual') || [],
    forecast: safe(parseForecast, 'forecast'),
    seven,
    uv: safe(parseUv, 'uv'),
    uvf: safe(parseUvForecast, 'uvforecast'),
    aqi: safe(parseAqi, 'aqi'),
    warnings: WARN_KINDS.map((k) => safe(parseWarning, k, k)).filter(Boolean),
    ext,
    days: buildDays(seven, ext, now.dateStr),
    errors,
    fetchedAt: new Date(),
  };
}
