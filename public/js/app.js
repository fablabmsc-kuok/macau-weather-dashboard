// 澳門天氣儀表板 — 主程式
import { loadAll } from './data.js';
import {
  classifyText, classifyWmo, KIND_LABEL, PHASE_LABEL, condLabel, macauNow, sunTimes, phaseOf, palette,
  beaufort, uvLevel, dirToDeg, degToTc, humidityText, dewText, fmtMin, aqiColor, DOW,
} from './theme.js';
import { Scene } from './scene.js';
import { icon, ico } from './icons.js';
import { tempChart, hourlyChart, ringGauge, uvGauge, compass, sunArc } from './charts.js';
import { MacauWeatherMap } from './map.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const f0 = (v, d = 0) => (v == null || !Number.isFinite(+v) ? '--' : (+v).toFixed(d));
const REFRESH_MS = 10 * 60 * 1000;

const state = {
  data: null,
  station: 'brief',
  sel: 0,
  preview: { phase: 'auto', kind: 'auto' },
  cond: { kind: 'cloudy', intensity: 0, label: '--' },
  theme: {},
  loading: false,
};
const scene = new Scene($('#scene'));
let wxMap = null;

/* ---------- 提示框 ---------- */
const tip = $('#tooltip');
function showTip(html, ev) {
  tip.innerHTML = html;
  tip.classList.add('show');
  const pad = 16, r = tip.getBoundingClientRect();
  let x = ev.clientX + pad, y = ev.clientY + pad;
  if (x + r.width > innerWidth - 8) x = ev.clientX - r.width - pad;
  if (y + r.height > innerHeight - 8) y = ev.clientY - r.height - pad;
  tip.style.transform = `translate(${x}px, ${y}px)`;
}
const hideTip = () => tip.classList.remove('show');

/* ---------- 時間 ---------- */
const dayDiff = (a, b) => {
  const t = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((t(a) - t(b)) / 86400000);
};
const longDate = (s, dow) => `${+s.slice(5, 7)}月${+s.slice(8)}日 星期${dow}`;

function tickClock() {
  const n = macauNow();
  const p = (v) => String(v).padStart(2, '0');
  $('#clock').textContent = `${p(n.hh)}:${p(n.mm)}:${p(n.ss)}`;
  $('#dateline').textContent = `${n.y}年${n.m}月${n.d}日 星期${DOW[n.dow]} · 澳門時間`;
}

/* ---------- 目前狀況 ---------- */
function refStation(d = state.data) {
  const s = d?.stations || [];
  return s.find((x) => x.code === 'TG' && x.temp != null) || s.find((x) => x.temp != null) || null;
}

function current() {
  const d = state.data;
  const b = d?.brief || {};
  const ref = refStation(d) || {};
  const st = state.station === 'brief' ? null : d?.stations.find((s) => s.code === state.station);
  if (st) {
    return {
      name: st.name, temp: st.temp, humidity: st.humidity, windSpeed: st.wind, windDeg: st.windDeg,
      windDirDesc: st.windDirDesc, windLevel: st.wind != null ? `${beaufort(st.wind)}級` : '--', gust: st.gust,
      dew: st.dew ?? ref.dew, pressure: st.pressure ?? ref.pressure, max: st.max, min: st.min,
      rainAcc: st.rainAcc, feelsDesc: st.feelsDesc ?? b.feelsDesc, time: st.time, decimals: 1,
    };
  }
  return {
    name: '澳門', temp: b.temp ?? ref.temp, humidity: b.humidity ?? ref.humidity, windSpeed: b.windSpeed ?? ref.wind,
    windDeg: dirToDeg(b.windDir) ?? ref.windDeg, windDirDesc: b.windDirDesc ?? ref.windDirDesc,
    windLevel: b.windLevel ?? (ref.wind != null ? `${beaufort(ref.wind)}級` : '--'), gust: ref.gust,
    dew: ref.dew, pressure: ref.pressure, max: ref.max, min: ref.min, rainAcc: ref.rainAcc,
    feelsDesc: b.feelsDesc ?? ref.feelsDesc, time: b.validFor ?? ref.time, decimals: b.temp != null ? 0 : 1,
  };
}

function deriveCondition(d) {
  const text = d.brief?.iconDesc;
  let c;
  if (text) c = classifyText(text);
  else if (d.days[0]) c = d.days[0].source === 'ext' ? classifyWmo(d.days[0].wmo) : classifyText(d.days[0].desc);
  else c = { kind: 'cloudy', intensity: 0 };
  const active = d.warnings.filter((w) => w.active);
  if (active.some((w) => w.kind === 'thunderstorm')) c = { kind: 'thunder', intensity: 3 };
  else if (active.some((w) => w.kind === 'rainstorm')) c = { kind: 'rain', intensity: 3 };
  else {
    const ref = refStation(d);
    if (ref?.rainNow > 0 && !['rain', 'thunder'].includes(c.kind)) c = { kind: 'rain', intensity: 1 };
  }
  return { ...c, label: text || KIND_LABEL[c.kind] };
}

/* ---------- 主題 ---------- */
function applyTheme() {
  const now = macauNow();
  const { rise, set } = sunTimes(now);
  let phase = phaseOf(now.minutes, rise, set);
  let { kind, intensity } = state.cond;
  const pv = state.preview;
  if (pv.phase !== 'auto') phase = pv.phase;
  if (pv.kind !== 'auto') { kind = pv.kind; intensity = { rain: 2, thunder: 3, fog: 1 }[kind] ?? 0; }
  const pal = palette(phase, kind);
  const root = document.documentElement.style;
  root.setProperty('--bg1', pal.bg[0]);
  root.setProperty('--bg2', pal.bg[1]);
  root.setProperty('--bg3', pal.bg[2]);
  root.setProperty('--accent', pal.accent);
  root.setProperty('--accent2', pal.accent2);
  document.body.dataset.phase = phase;
  document.body.dataset.wx = kind;
  $('meta[name=theme-color]')?.setAttribute('content', pal.bg[0]);

  let sunP = (now.minutes - rise) / (set - rise);
  if (pv.phase !== 'auto') sunP = { dawn: 0.03, day: 0.42, dusk: 0.97, night: 0.5 }[phase];
  const cur = state.data ? current() : null;
  scene.set({ phase, kind, intensity, sun: sunP, windDeg: cur?.windDeg ?? 90, accent: pal.accent });
  wxMap?.setTheme(phase, kind);

  const prev = state.theme;
  state.theme = { phase, kind, intensity, rise, set, now };
  if (prev.phase !== phase || prev.kind !== kind || prev.intensity !== intensity) {
    renderHeroIcon();
    renderHeroPhase();
  }
}

/* ---------- 渲染：實時 ---------- */
function renderHeroIcon() {
  const t = state.theme;
  $('#heroIcon').innerHTML = icon(t.kind || 'cloudy', { night: t.phase === 'night', size: 170, intensity: t.intensity });
  const previewing = state.preview.kind !== 'auto' || state.preview.phase !== 'auto';
  const label = state.preview.kind !== 'auto' ? KIND_LABEL[state.preview.kind] : state.cond.label;
  $('#heroCond').innerHTML = `${esc(label)}${previewing ? ' <span class="badge">預覽模式</span>' : ''}`;
}

function renderHeroPhase() {
  const t = state.theme;
  if (!t.rise) return;
  $('#heroPhase').innerHTML = `<span>${PHASE_LABEL[t.phase]}</span><span>日出 ${fmtMin(t.rise)}</span><span>日落 ${fmtMin(t.set)}</span>`;
}

function renderStationSelect() {
  const sel = $('#stationSel');
  const opts = ['<option value="brief">澳門（實時簡報）</option>']
    .concat(state.data.stations.filter((s) => s.temp != null).map((s) => `<option value="${esc(s.code)}">${esc(s.name)}</option>`));
  sel.innerHTML = opts.join('');
  if (![...sel.options].some((o) => o.value === state.station)) state.station = 'brief';
  sel.value = state.station;
}

function renderHero() {
  const c = current();
  let t = '--';
  if (c.temp != null) {
    if (c.decimals) {
      const [i, d] = (+c.temp).toFixed(1).split('.');
      t = `${i}<small>.${d}</small>`;
    } else t = f0(c.temp);
  }
  $('#heroTemp').innerHTML = `${t}<sup>°C</sup>`;
  $('#heroFeels').innerHTML = c.feelsDesc ? `體感 <b>${esc(c.feelsDesc)}</b>` : '';
  $('#obsTime').textContent = c.time ? `觀測 ${c.time.slice(-5)}` : '';
  $('#heroChips').innerHTML = [
    `<span class="chip hi">今日最高 <b>${f0(c.max, 1)}°</b></span>`,
    `<span class="chip lo">今日最低 <b>${f0(c.min, 1)}°</b></span>`,
    `<span class="chip">${ico.drop} 濕度 <b>${f0(c.humidity)}%</b></span>`,
    `<span class="chip">${ico.arrow(c.windDeg)} ${esc(c.windDirDesc ?? '--')}風 <b>${esc(c.windLevel ?? '--')}</b></span>`,
  ].join('');
  const d0 = state.data.days[0];
  $('#heroDesc').textContent = d0?.source === 'smg' && d0.date === macauNow().dateStr ? `今日預測：${d0.desc}` : '';
  renderHeroIcon();
  renderHeroPhase();
}

/* ---------- 渲染：指標 ---------- */
function metricCard(label, en, viz, foot = '', extra = '') {
  return `<div class="metric glass" ${extra}><div class="label"><span>${label}</span><span class="en">${en}</span></div>${viz}${foot ? `<div class="foot">${foot}</div>` : ''}</div>`;
}

function sunCardHtml() {
  const t = state.theme;
  return `<div class="label"><span>日出日落</span><span class="en">SUN</span></div><div class="viz">${sunArc(t.rise, t.set, t.now.minutes)}</div>`;
}

function renderMetrics() {
  const d = state.data;
  const c = current();
  const uvNow = d.uv?.value;
  const uvl = uvLevel(uvNow);
  const uvf = d.uvf;
  const dewPos = c.dew == null ? 50 : Math.max(0, Math.min(100, ((c.dew - 8) / 20) * 100));
  const pPos = c.pressure == null ? 50 : Math.max(0, Math.min(100, ((c.pressure - 990) / 40) * 100));
  const pText = c.pressure == null ? '--' : c.pressure >= 1020 ? '偏高' : c.pressure < 1005 ? '偏低' : '正常';
  const rain = c.rainAcc;
  const rainFill = rain == null ? 0 : Math.min(1, rain / 50);
  const aqi = d.aqi;
  const aqiMain = aqi?.stations.find((s) => s.name === '一般性') || aqi?.stations[0];
  const aqiCol = aqiColor(aqi?.level || aqiMain?.desc);

  const cards = [
    metricCard('相對濕度', 'HUMIDITY',
      `<div class="viz">${ringGauge(c.humidity, { text: `${f0(c.humidity)}%`, sub: humidityText(c.humidity) })}</div>`),
    metricCard('風向風速', 'WIND',
      `<div class="viz">${compass(c.windDeg, { speed: c.windSpeed != null ? Math.round(c.windSpeed) : null })}</div>`,
      `<b>${esc(c.windDirDesc ?? degToTc(c.windDeg))}風 · ${esc(c.windLevel ?? '--')}</b>${c.gust != null ? ` · 陣風 ${Math.round(c.gust)} km/h` : ''}`),
    metricCard('紫外線指數', 'UV INDEX',
      `<div class="viz">${uvGauge(uvNow)}</div><div class="big" style="color:${uvl.color}">${f0(uvNow)}<small>${uvl.label}</small></div>`,
      uvf?.value != null ? `今日預測最高 <b>${uvf.value}（${uvLevel(uvf.value).label}）</b>` : ''),
    metricCard('體感 · 露點', 'FEELS LIKE',
      `<div class="viz"><div style="width:100%;text-align:center"><div class="feel-big">${esc(c.feelsDesc ?? '--')}</div>
        <div class="big" style="font-size:1.4rem">${f0(c.dew, 1)}<small>°C 露點</small></div>
        <div class="scale" style="background:linear-gradient(90deg,#5fd4ff,#3ddc84,#ffd33d,#ff7a59)"><i style="left:${dewPos}%"></i></div>
        <div class="scale-lbl"><span>乾爽</span><span>舒適</span><span>悶熱</span></div></div></div>`,
      dewText(c.dew)),
    metricCard('氣壓', 'PRESSURE',
      `<div class="viz"><div style="width:100%"><div class="big">${f0(c.pressure, 1)}<small>hPa</small></div>
        <div class="scale" style="background:linear-gradient(90deg,#b86bff,#5fd4ff,#3ddc84,#ffd33d)"><i style="left:${pPos}%"></i></div>
        <div class="scale-lbl"><span>990</span><span>1010</span><span>1030</span></div></div></div>`,
      `平均海平面氣壓 · <b>${pText}</b>`),
    metricCard('累積雨量', 'RAINFALL',
      `<div class="viz"><svg viewBox="0 0 60 70" width="64" height="74" class="gauge"><defs><clipPath id="dropClip"><path d="M30 4C42 20 52 32 52 44a22 22 0 0 1-44 0C8 32 18 20 30 4z"/></clipPath></defs>
        <path d="M30 4C42 20 52 32 52 44a22 22 0 0 1-44 0C8 32 18 20 30 4z" fill="rgba(255,255,255,.08)" stroke="rgba(140,220,255,.6)" stroke-width="1.5"/>
        <rect x="0" y="${(66 - 62 * rainFill).toFixed(1)}" width="60" height="70" fill="#4fb8ff" opacity=".75" clip-path="url(#dropClip)"/></svg>
        <div class="big">${f0(rain, 1)}<small>mm</small></div></div>`,
      `${esc(state.station === 'brief' ? (refStation()?.name ?? '') : c.name)}站累計`),
    metricCard('空氣質素', 'AIR QUALITY',
      `<div class="viz"><div style="text-align:center"><div class="big"><span class="aqi-dot" style="background:${aqiCol};color:${aqiCol}"></span>${esc(aqi?.level ?? '--')}</div>
        <div class="foot">預測指數 <b>${esc(aqiMain?.value ?? '--')}</b></div></div></div>`,
      aqi?.general ? `一般市民：${esc(aqi.general)}` : ''),
    `<div class="metric glass" id="sunCard">${sunCardHtml()}</div>`,
  ];
  $('#metrics').innerHTML = cards.join('');
}

/* ---------- 渲染：警告 ---------- */
function renderWarnings() {
  const act = state.data.warnings.filter((w) => w.active);
  const el = $('#warnings');
  if (!act.length) {
    el.innerHTML = state.data.warnings.length
      ? `<div class="warn ok">${ico.ok} 現時沒有生效的熱帶氣旋信號、暴雨、雷暴或季候風警告</div>` : '';
    return;
  }
  el.innerHTML = act.map((w) => `<div class="warn">${w.icon ? `<img src="${esc(w.icon)}" alt="" onerror="this.remove()">` : ico.warn}
    <div><b>${esc(w.kind === 'typhoon' && w.code ? `${w.code} 號風球` : w.label)}${w.name && w.name !== 'NIL' ? ` · ${esc(w.name)}` : ''}</b>
    <p>${esc(w.desc ?? '')}</p></div></div>`).join('');
}

/* ---------- 渲染：九天 ---------- */
function renderDays() {
  const days = state.data.days;
  const today = macauNow().dateStr;
  const strip = $('#dayStrip');
  if (!days.length) { strip.innerHTML = '<p class="empty">暫無預報資料</p>'; return; }
  const all = days.flatMap((d) => [d.tmax, d.tmin]).filter((v) => v != null);
  const lo = Math.min(...all), hi = Math.max(...all), span = hi - lo || 1;
  strip.innerHTML = days.map((d, i) => {
    const diff = dayDiff(d.date, today);
    const label = diff === 0 ? '今天' : diff === 1 ? '明天' : `星期${d.dow}`;
    const left = ((d.tmin - lo) / span) * 100, width = Math.max(6, ((d.tmax - d.tmin) / span) * 100);
    return `<button class="day-card ${i === state.sel ? 'sel' : ''} ${d.source === 'ext' ? 'ext' : ''}" data-i="${i}" role="listitem" aria-pressed="${i === state.sel}" aria-label="${longDate(d.date, d.dow)} ${condLabel(d.cls)} ${d.tmin}至${d.tmax}度">
      <span class="dc-dow">${label}</span><span class="dc-date">${+d.date.slice(5, 7)}/${+d.date.slice(8)}</span>
      <span class="dc-icon">${icon(d.cls.kind, { size: 54, intensity: d.cls.intensity })}</span>
      <span class="dc-cond">${condLabel(d.cls)}</span>
      <span class="dc-temp"><b>${f0(d.tmax)}°</b><i>${f0(d.tmin)}°</i></span>
      <span class="dc-bar"><i style="left:${left}%;width:${width}%"></i></span>
      <span class="dc-hum">${ico.drop}${f0(d.hmin)}–${f0(d.hmax)}%</span>
      ${d.source === 'ext' ? '<span class="dc-badge">參考</span>' : ''}
    </button>`;
  }).join('');
  strip.querySelectorAll('.day-card').forEach((b) => b.addEventListener('click', () => selectDay(+b.dataset.i)));
  const issued = state.data.seven?.issued;
  const extN = days.filter((d) => d.source === 'ext').length;
  $('#fcIssued').textContent = `${issued ? `氣象局發佈 ${issued}` : ''}${extN ? ` · 末 ${extN} 天為模型參考` : ''}`;
}

function selectDay(i) {
  state.sel = i;
  document.querySelectorAll('.day-card').forEach((b, k) => {
    b.classList.toggle('sel', k === i);
    b.setAttribute('aria-pressed', String(k === i));
  });
  renderTempChart();
  renderDayDetail();
}

function dayTip(d) {
  return `<b>${longDate(d.date, d.dow)}</b><br>${condLabel(d.cls)}<br>氣溫 ${d.tmin}–${d.tmax}°C<br>相對濕度 ${d.hmin ?? '--'}–${d.hmax ?? '--'}%${d.pop != null ? `<br>降雨機率 ${d.pop}%` : ''}`;
}

function renderTempChart() {
  const days = state.data?.days || [];
  tempChart($('#tempChart'), days, {
    selected: state.sel,
    onSelect: selectDay,
    onHover: (i, e) => showTip(dayTip(days[i]), e),
    onLeave: hideTip,
  });
}

function renderDayDetail() {
  const d = state.data.days[state.sel];
  const el = $('#dayDetail');
  if (!d) { el.innerHTML = ''; return; }
  const wind = d.desc?.match(/吹([^。]+?風)/)?.[1];
  const stats = [
    `<span class="chip">氣溫 <b>${f0(d.tmin)}–${f0(d.tmax)}°C</b></span>`,
    `<span class="chip">${ico.drop} 相對濕度 <b>${f0(d.hmin)}–${f0(d.hmax)}%</b></span>`,
  ];
  if (wind) stats.push(`<span class="chip">風力 <b>${esc(wind)}</b></span>`);
  if (d.source === 'ext') {
    if (d.pop != null) stats.push(`<span class="chip">降雨機率 <b>${d.pop}%</b></span>`);
    if (d.uv != null) stats.push(`<span class="chip">紫外線 <b>${f0(d.uv, 1)}</b></span>`);
    if (d.windMax != null) stats.push(`<span class="chip">${ico.arrow(d.windDeg)} ${degToTc(d.windDeg)}風 <b>${Math.round(d.windMax)} km/h</b></span>`);
  }
  const src = d.source === 'smg'
    ? '<span class="src smg">地球物理氣象局預報</span>'
    : '<span class="src ext">延伸參考 · Open-Meteo 模型</span>';
  el.innerHTML = `<div class="dd-icon">${icon(d.cls.kind, { size: 96, intensity: d.cls.intensity })}</div>
    <div><h3>${longDate(d.date, d.dow)} ${src}</h3><p>${esc(d.desc ?? '')}</p><div class="stats">${stats.join('')}</div></div>`;
  el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
}

/* ---------- 渲染：24 小時 ---------- */
function renderHourly() {
  const el = $('#hourlyChart');
  const H = state.data?.ext?.hourly;
  if (!H?.time) { el.innerHTML = '<p class="empty">逐時資料暫時未能載入</p>'; return; }
  const now = macauNow();
  const key = `${now.dateStr}T${String(now.hh).padStart(2, '0')}:00`;
  let start = H.time.indexOf(key);
  if (start < 0) start = 0;
  const { rise, set } = sunTimes(now);
  const hours = H.time.slice(start, start + 25).map((t, k) => {
    const i = start + k, hh = +t.slice(11, 13), min = hh * 60;
    return {
      time: t, hh, temp: H.temperature_2m[i], rh: H.relative_humidity_2m[i], pop: H.precipitation_probability[i],
      wind: H.wind_speed_10m[i], night: min < rise || min > set, cls: classifyWmo(H.weather_code[i]),
    };
  });
  hourlyChart(el, hours, {
    onHover: (i, e) => {
      const h = hours[i];
      showTip(`<b>${h.time.slice(5, 10).replace('-', '/')} ${String(h.hh).padStart(2, '0')}:00</b><br>${condLabel(h.cls)}<br>氣溫 ${f0(h.temp, 1)}°C<br>相對濕度 ${f0(h.rh)}%<br>降雨機率 ${f0(h.pop)}%<br>風速 ${f0(h.wind)} km/h`, e);
    },
    onLeave: hideTip,
  });
}

/* ---------- 渲染：概況 ---------- */
function renderOutlook() {
  const d = state.data;
  const fc = d.forecast;
  const today = macauNow().dateStr;
  let html = '';
  if (fc?.situation) html += `<p class="situation">${esc(fc.situation)}</p>`;
  (fc?.items || []).forEach((it) => {
    const diff = dayDiff(it.date, today);
    const title = diff === 0 ? '今日' : diff === 1 ? '明日' : it.date;
    const lines = (it.desc || '').split(/\n+/).map((s) => s.trim()).filter(Boolean);
    html += `<div class="fc-block"><h4>${title} · ${+it.date.slice(5, 7)}月${+it.date.slice(8)}日</h4><ul>${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul></div>`;
  });
  if (d.aqi) {
    const col = aqiColor(d.aqi.level);
    html += `<div class="aqi-box"><span class="aqi-dot" style="background:${col};color:${col}"></span>
      <span class="lvl">空氣質素：${esc(d.aqi.level ?? '--')}</span>
      <span></span><span>${d.aqi.stations.map((s) => `${esc(s.name)} ${esc(s.value)}`).join(' · ')}</span>
      ${d.aqi.sensitive ? `<span></span><span>敏感人士：${esc(d.aqi.sensitive)}</span>` : ''}</div>`;
  }
  $('#outlook').innerHTML = html || '<p class="empty">暫無概況資料</p>';
  $('#olIssued').textContent = fc?.issued ? `發佈 ${fc.issued}` : '';
}

/* ---------- 渲染：各區 ---------- */
function renderStations() {
  const all = state.data.stations;
  const temps = all.filter((s) => s.temp != null);
  const winds = all.filter((s) => s.temp == null && s.wind != null);
  const list = $('#stationList');
  if (!temps.length) { list.innerHTML = '<p class="empty">暫無氣象站資料</p>'; }
  else {
    const vals = temps.flatMap((s) => [s.min, s.max, s.temp]).filter((v) => v != null);
    const lo = Math.floor(Math.min(...vals)) - 1, hi = Math.ceil(Math.max(...vals)) + 1, span = hi - lo || 1;
    const pct = (v) => ((v - lo) / span) * 100;
    list.innerHTML = `<div class="st-head"><span>氣象站</span><span>今日範圍 ${lo}°–${hi}°</span><span>氣溫</span><span>濕度</span><span>風</span></div>`
      + [...temps].sort((a, b) => b.temp - a.temp).map((s) => `<button class="st-row ${state.station === s.code ? 'sel' : ''}" data-code="${esc(s.code)}">
        <span class="st-name">${esc(s.name)}</span>
        <span class="st-range">${s.min != null && s.max != null ? `<i style="left:${pct(s.min)}%;width:${Math.max(2, pct(s.max) - pct(s.min))}%"></i>` : ''}<b style="left:${pct(s.temp)}%"></b></span>
        <span class="st-temp">${f0(s.temp, 1)}°</span>
        <span class="st-hum">${ico.drop}${f0(s.humidity)}%</span>
        <span class="st-wind">${ico.arrow(s.windDeg)}${f0(s.wind)} km/h</span></button>`).join('');
    list.querySelectorAll('.st-row').forEach((b) => b.addEventListener('click', () => selectStation(b.dataset.code)));
  }
  const bridgeEl = $('#bridgeList');
  bridgeEl.innerHTML = winds.length
    ? winds.map((s) => `<button type="button" class="bridge" data-bridge="${esc(s.code)}" title="點擊在地圖查看 ${esc(s.name)}"><div class="nm">${esc(s.name)}</div>
      <div class="v">${ico.arrow(s.windDeg)}${f0(s.wind)}<span class="g">km/h · ${beaufort(s.wind)}級</span></div>
      <div class="g">${esc(s.windDirDesc ?? '--')} · 陣風 ${f0(s.gust)} km/h</div></button>`).join('')
    : '<p class="empty">暫無資料</p>';
  bridgeEl.querySelectorAll('[data-bridge]').forEach((b) => b.addEventListener('click', () => {
    wxMap?.setLayer('wind');
    syncMapLayerButtons('wind');
    wxMap?.focusStation(b.dataset.bridge, { notify: false, fly: true });
    $('#wxmapCard')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }));
}

function selectStation(code, { scrollHero = true, fromMap = false } = {}) {
  state.station = (!fromMap && state.station === code) ? 'brief' : code;
  $('#stationSel').value = state.station;
  renderHero();
  renderMetrics();
  renderStations();
  applyTheme();
  if (!fromMap) wxMap?.focusStation(state.station, { notify: false, fly: true });
  else if (wxMap) { wxMap.activeDashboardStation = state.station; wxMap.renderDetail(state.station); }
  if (scrollHero) $('.hero').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/* ---------- 狀態 ---------- */
function setStatus(kind, msg, title = '') {
  const dot = $('#statusDot');
  dot.className = `dot ${kind}`;
  const u = $('#updated');
  u.textContent = msg;
  u.title = title;
  $('#refreshBtn').classList.toggle('spinning', kind === 'loading');
}

function renderAll() {
  renderStationSelect();
  renderWarnings();
  renderHero();
  renderMetrics();
  wxMap?.setData(state.data.stations, state.station);
  renderDays();
  renderTempChart();
  renderDayDetail();
  renderHourly();
  renderOutlook();
  renderStations();
}

async function refresh() {
  if (state.loading) return;
  state.loading = true;
  setStatus('loading', '更新中…');
  try {
    const data = await loadAll();
    state.data = data;
    state.cond = deriveCondition(data);
    if (state.sel >= data.days.length) state.sel = 0;
    state.theme = {};
    applyTheme();
    renderAll();
    const n = macauNow();
    const time = `${String(n.hh).padStart(2, '0')}:${String(n.mm).padStart(2, '0')}`;
    if (data.errors.length) {
      setStatus('partial', `${time} 更新 · 部分資料未能載入`, data.errors.map((e) => `${e.feed}: ${e.error}`).join('\n'));
    } else setStatus('ok', `${time} 更新`);
  } catch (e) {
    console.error(e);
    setStatus('error', '載入失敗，請稍後再試', e.message);
  } finally {
    state.loading = false;
  }
}

/* ---------- 初始化 ---------- */
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

function syncMapLayerButtons(layer) {
  document.querySelectorAll('#mapLayers .seg-btn').forEach((b) => {
    const on = b.dataset.layer === layer;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
  });
}

function initMap() {
  const container = $('#wxMap');
  if (!container) return;
  wxMap = new MacauWeatherMap({
    container,
    windCanvas: $('#windCanvas'),
    legendEl: $('#mapLegend'),
    detailEl: $('#mapDetail'),
    statusEl: $('#mapStatus'),
    initialPhase: state.theme.phase || 'day',
    initialKind: state.theme.kind || 'cloudy',
    onSelectStation: (code) => selectStation(code, { scrollHero: false, fromMap: true }),
    onLocationState: ({ locating, active, pickMode, source }) => {
      const lbtn = $('#locateBtn'), ltxt = $('#locateBtnText'), pbtn = $('#pickLocBtn'), hint = $('#pickHint');
      if (lbtn) {
        lbtn.classList.toggle('locating', locating);
        lbtn.classList.toggle('on', active && source === 'gps');
        lbtn.setAttribute('aria-pressed', String(active && source === 'gps'));
      }
      if (ltxt) {
        ltxt.textContent = locating ? '定位中…' : (active && source === 'gps' ? '我的位置 ✓' : '我的位置');
      }
      if (pbtn) {
        const pOn = pickMode || (active && source === 'manual');
        pbtn.classList.toggle('on', pOn);
        pbtn.setAttribute('aria-pressed', String(pOn));
        pbtn.textContent = pickMode ? '取消點圖' : (active && source === 'manual' ? '自訂位置 ✓' : '點圖定位');
      }
      if (hint) hint.hidden = !pickMode;
    },
  });

  $('#locateBtn')?.addEventListener('click', () => wxMap.locateMe());
  $('#pickLocBtn')?.addEventListener('click', () => wxMap.setPickMode(!wxMap.pickMode));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && wxMap?.pickMode) wxMap.setPickMode(false);
  });

  document.querySelectorAll('#mapLayers .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const lyr = btn.dataset.layer;
      syncMapLayerButtons(lyr);
      wxMap.setLayer(lyr);
    });
  });

  document.querySelectorAll('#mapZones .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#mapZones .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      wxMap.flyPreset(btn.dataset.zone);
    });
  });

  const bindToggle = (id, fn) => {
    const el = $(id);
    el?.addEventListener('click', () => {
      const on = !el.classList.contains('on');
      el.classList.toggle('on', on);
      el.setAttribute('aria-pressed', String(on));
      fn(on, el);
    });
  };

  bindToggle('#toggleHeatmap', (on) => wxMap.setHeatmapVisible(on));
  bindToggle('#toggleWind', (on) => wxMap.setWindVisible(on));
  bindToggle('#toggle3D', (on) => wxMap.set3D(on));
  bindToggle('#toggleExpand', (on, el) => {
    $('#wxmapCard').classList.toggle('expanded', on);
    el.textContent = on ? '收起地圖' : '放大地圖';
    setTimeout(() => wxMap.map?.resize(), 60);
  });

  $('#mapStyleSel')?.addEventListener('change', (e) => {
    wxMap.setStyleMode(e.target.value, state.theme.phase, state.theme.kind);
  });
}

function init() {
  $('#pinIcon').innerHTML = ico.pin;
  applyTheme();
  initMap();
  tickClock();
  setInterval(tickClock, 1000);
  setInterval(() => {
    applyTheme();
    if (state.data) { const sc = $('#sunCard'); if (sc) sc.innerHTML = sunCardHtml(); }
  }, 60 * 1000);

  $('#refreshBtn').addEventListener('click', refresh);
  const panel = $('#themePanel'), tbtn = $('#themeBtn');
  tbtn.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    tbtn.setAttribute('aria-expanded', String(!panel.hidden));
  });
  const onPreview = () => {
    state.preview = { phase: $('#phaseSel').value, kind: $('#kindSel').value };
    state.theme = {};
    applyTheme();
  };
  $('#phaseSel').addEventListener('change', onPreview);
  $('#kindSel').addEventListener('change', onPreview);
  $('#resetTheme').addEventListener('click', () => { $('#phaseSel').value = 'auto'; $('#kindSel').value = 'auto'; onPreview(); });

  $('#stationSel').addEventListener('change', (e) => {
    state.station = e.target.value;
    renderHero(); renderMetrics(); renderStations(); applyTheme();
    wxMap?.focusStation(state.station, { notify: false, fly: true });
  });

  document.addEventListener('keydown', (e) => {
    if (!state.data || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    if (!e.target.closest?.('.day-strip, .forecast')) return;
    const n = state.data.days.length;
    selectDay((state.sel + (e.key === 'ArrowRight' ? 1 : n - 1)) % n);
    document.querySelectorAll('.day-card')[state.sel]?.focus();
  });

  const widths = new Map();
  const ro = new ResizeObserver(debounce((entries) => {
    if (!state.data) return;
    for (const en of entries) {
      const w = Math.round(en.contentRect.width);
      if (widths.get(en.target) === w) continue;
      widths.set(en.target, w);
      if (en.target.id === 'tempChart') renderTempChart();
      else renderHourly();
    }
  }, 150));
  ro.observe($('#tempChart'));
  ro.observe($('#hourlyChart'));

  applyTheme();
  refresh();
  setInterval(refresh, REFRESH_MS);
}

init();
