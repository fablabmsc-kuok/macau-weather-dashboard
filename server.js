// 澳門天氣儀表板 — 零依賴 Node 伺服器
// 1) 提供 public/ 靜態檔案
// 2) 代理澳門地球物理氣象局 (SMG) XML 開放數據（避開瀏覽器 CORS 限制並快取）
// 3) 代理 Open-Meteo（只用於第 8–9 天延伸預報及逐時趨勢）

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dns from 'node:dns';

dns.setDefaultResultOrder('ipv4first');

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 5173;

// data.gov.mo 數據集指向的 SMG XML 源（新域名 xml.dsmg.gov.mo，舊域名作後備）
const SMG_HOSTS = ['https://xml.dsmg.gov.mo/', 'https://xml.smg.gov.mo/'];
const SMG_FEEDS = {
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
const SMG_TTL = 5 * 60 * 1000;

const OPEN_METEO = 'https://api.open-meteo.com/v1/forecast?' + new URLSearchParams({
  latitude: '22.1987',
  longitude: '113.5439',
  daily: 'weather_code,temperature_2m_max,temperature_2m_min,relative_humidity_2m_max,relative_humidity_2m_min,precipitation_probability_max,uv_index_max,wind_speed_10m_max,wind_direction_10m_dominant',
  hourly: 'temperature_2m,relative_humidity_2m,precipitation_probability,weather_code,wind_speed_10m',
  timezone: 'Asia/Macau',
  forecast_days: '11',
}).toString();
const EXT_TTL = 30 * 60 * 1000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

const cache = new Map();
const inflight = new Map();

async function fetchBuf(url, timeout = 15000) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeout),
    headers: { 'User-Agent': 'MacauWeatherDashboard/1.0 (+data.gov.mo)', Accept: '*/*' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

async function cached(key, ttl, loader) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < ttl) return hit;
  if (inflight.has(key)) return inflight.get(key);
  const p = (async () => {
    try {
      const entry = { t: Date.now(), body: await loader(), stale: false };
      cache.set(key, entry);
      return entry;
    } catch (err) {
      if (hit) return { ...hit, stale: true };
      throw err;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, p);
  return p;
}

async function loadSmg(file) {
  let lastErr;
  for (const host of SMG_HOSTS) {
    try {
      const buf = await fetchBuf(host + file);
      const head = buf.subarray(0, 400).toString('utf8');
      if (!head.includes('<') || /<Error>\s*<Code>/.test(head)) throw new Error(`無效回應 ${host}${file}`);
      return buf;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

function send(res, status, type, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': type, ...headers });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/smg/')) {
      const key = url.pathname.slice('/api/smg/'.length);
      const file = SMG_FEEDS[key];
      if (!file) return send(res, 404, 'text/plain; charset=utf-8', 'Unknown feed');
      const r = await cached(`smg:${key}`, SMG_TTL, () => loadSmg(file));
      return send(res, 200, 'application/xml; charset=utf-8', r.body, {
        'Cache-Control': 'no-store',
        'X-Fetched-At': new Date(r.t).toISOString(),
        'X-Stale': r.stale ? '1' : '0',
      });
    }

    if (url.pathname === '/api/ext') {
      const r = await cached('ext', EXT_TTL, () => fetchBuf(OPEN_METEO));
      return send(res, 200, 'application/json; charset=utf-8', r.body, {
        'Cache-Control': 'no-store',
        'X-Stale': r.stale ? '1' : '0',
      });
    }

    // 靜態檔案
    let p = decodeURIComponent(url.pathname);
    if (p.endsWith('/')) p += 'index.html';
    const fp = path.normalize(path.join(PUBLIC, p));
    if (!fp.startsWith(PUBLIC)) return send(res, 403, 'text/plain', 'Forbidden');
    const data = await readFile(fp).catch(() => null);
    if (!data) return send(res, 404, 'text/plain; charset=utf-8', '404 Not Found');
    return send(res, 200, MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream', data, {
      'Cache-Control': 'no-cache',
    });
  } catch (e) {
    console.error('[error]', url.pathname, e.message);
    return send(res, 502, 'application/json; charset=utf-8', JSON.stringify({ error: e.message }));
  }
});

server.listen(PORT, () => {
  console.log(`\n  澳門天氣儀表板已啟動 → http://localhost:${PORT}\n`);
});
