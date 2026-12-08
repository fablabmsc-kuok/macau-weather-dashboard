// 讀取並解析澳門地球物理氣象局 (SMG) XML 開放數據
import { classifyText, classifyWmo, WMO_TEXT, macauNow, DOW } from './theme.js';

const SMG_FEEDS = ['brief', 'actual', 'forecast', 'sevenday', 'uv', 'uvforecast', 'aqi',
  'typhoon', 'rainstorm', 'monsoon', 'thunderstorm', 'stormsurge'];
const WARN_KINDS = ['typhoon', 'rainstorm', 'monsoon', 'thunderstorm', 'stormsurge'];
export const WARN_LABEL = {
  typhoon: '熱帶氣旋信號', rainstorm: '暴雨警告信號', monsoon: '強烈季候風信號',
  thunderstorm: '雷暴警告信號', stormsurge: '風暴潮警告',
};

/* ---------- 工具 ---------- */
async function getText(url) {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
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
    ...SMG_FEEDS.map((k) => getText(`/api/smg/${k}`).then(toXml)),
    fetch('/api/ext', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))),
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
