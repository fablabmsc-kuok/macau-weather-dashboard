// SVG 圖表及儀表
import { icon } from './icons.js';
import { fmtMin } from './theme.js';

let gid = 0;
const r1 = (v) => Math.round(v * 10) / 10;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Catmull-Rom 平滑曲線 */
function smooth(pts) {
  if (!pts.length) return '';
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    const t = 0.17;
    const c1 = [r1(p1[0] + (p2[0] - p0[0]) * t), r1(p1[1] + (p2[1] - p0[1]) * t)];
    const c2 = [r1(p2[0] - (p3[0] - p1[0]) * t), r1(p2[1] - (p3[1] - p1[1]) * t)];
    d += ` C${c1} ${c2} ${p2}`;
  }
  return d;
}

function bindHits(el, { onHover, onLeave, onSelect }) {
  el.querySelectorAll('.hit').forEach((r) => {
    const i = +r.dataset.i;
    r.addEventListener('mousemove', (e) => onHover?.(i, e));
    r.addEventListener('mouseleave', () => onLeave?.());
    r.addEventListener('click', () => onSelect?.(i));
  });
}

/* ---------- 九天氣溫 + 濕度圖 ---------- */
export function tempChart(el, days, opts = {}) {
  const { selected = 0 } = opts;
  if (!days.length) { el.innerHTML = '<p class="empty">暫無預報資料</p>'; return; }
  const W = Math.max(340, Math.round(el.clientWidth || 800));
  const compact = W < 620;
  const pl = 12, pr = 12, pt = 44, ch = 136;
  const dateY = pt + ch + 34;
  const humTitleY = dateY + 26;
  const humTop = humTitleY + (compact ? 22 : 14);
  const humH = 44;
  const H = humTop + humH + (compact ? 24 : 26);
  const n = days.length, step = (W - pl - pr) / n;
  const X = (i) => pl + step * (i + 0.5);
  const temps = days.flatMap((d) => [d.tmax, d.tmin]).filter((v) => v != null);
  const lo = Math.min(...temps) - 2, hi = Math.max(...temps) + 2;
  const Y = (v) => pt + ((hi - v) / (hi - lo || 1)) * ch;
  const YH = (v) => humTop + ((100 - clamp(v, 40, 100)) / 60) * humH;
  const id = 'tc' + (++gid);

  const maxP = [], minP = [];
  days.forEach((d, i) => {
    if (d.tmax != null) maxP.push([r1(X(i)), r1(Y(d.tmax))]);
    if (d.tmin != null) minP.push([r1(X(i)), r1(Y(d.tmin))]);
  });
  const maxPath = smooth(maxP), minPath = smooth(minP);
  const band = maxP.length && minP.length ? `${maxPath} ${smooth([...minP].reverse()).replace(/^M/, 'L')} Z` : '';

  let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" class="tchart" role="img" aria-label="九天氣溫及相對濕度走勢圖">
<defs>
<linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff9a62" stop-opacity=".38"/><stop offset="1" stop-color="#5fd4ff" stop-opacity=".18"/></linearGradient>
<linearGradient id="${id}h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8af0ff"/><stop offset="1" stop-color="#3d6bff"/></linearGradient>
<filter id="${id}g" x="-10%" y="-50%" width="120%" height="200%"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
</defs>`;

  const firstExt = days.findIndex((d) => d.source === 'ext');
  if (firstExt >= 0) {
    const x0 = pl + step * firstExt + 2;
    const extW = W - pr - x0;
    s += `<rect x="${x0}" y="4" width="${extW}" height="${H - 8}" rx="12" class="ext-zone"/>`
      + `<text x="${x0 + extW / 2}" y="18" class="ext-label" text-anchor="middle">${extW < 110 ? '延伸參考' : '延伸參考 · 模型預測'}</text>`;
  }
  s += `<rect x="${pl + step * selected + 3}" y="4" width="${Math.max(10, step - 6)}" height="${H - 8}" rx="12" class="sel-col"/>`;

  const gstep = hi - lo > 14 ? 5 : 2;
  for (let t = Math.ceil(lo); t <= hi; t++) {
    if (t % gstep) continue;
    s += `<line x1="${pl}" x2="${W - pr}" y1="${r1(Y(t))}" y2="${r1(Y(t))}" class="gridline"/>`;
  }
  s += `<line x1="${pl}" x2="${W - pr}" y1="${dateY + 10}" y2="${dateY + 10}" class="gridline"/>`;

  s += `<path d="${band}" fill="url(#${id}b)"/>`;
  s += `<path d="${maxPath}" class="line-max" filter="url(#${id}g)"/><path d="${minPath}" class="line-min" filter="url(#${id}g)"/>`;

  days.forEach((d, i) => {
    const x = r1(X(i));
    if (d.tmax != null) s += `<circle cx="${x}" cy="${r1(Y(d.tmax))}" r="4" class="pt-max"/><text x="${x}" y="${r1(Y(d.tmax) - 10)}" class="lbl-max" text-anchor="middle">${d.tmax}°</text>`;
    if (d.tmin != null) s += `<circle cx="${x}" cy="${r1(Y(d.tmin))}" r="4" class="pt-min"/><text x="${x}" y="${r1(Y(d.tmin) + 20)}" class="lbl-min" text-anchor="middle">${d.tmin}°</text>`;
    s += `<text x="${x}" y="${dateY}" class="axis-date" text-anchor="middle">${+d.date.slice(5, 7)}/${+d.date.slice(8)}</text>`;
    if (d.hmax != null && d.hmin != null) {
      const y1 = YH(d.hmax), y2 = YH(d.hmin);
      s += `<rect x="${x - 5}" y="${r1(y1)}" width="10" height="${r1(Math.max(5, y2 - y1))}" rx="5" fill="url(#${id}h)" class="hum-bar"/>`;
      if (compact) {
        s += `<text x="${x}" y="${r1(y1 - 5)}" class="axis" text-anchor="middle">${d.hmax}</text>`
          + `<text x="${x}" y="${humTop + humH + 15}" class="axis" text-anchor="middle">${d.hmin}</text>`;
      } else {
        s += `<text x="${x}" y="${humTop + humH + 16}" class="axis" text-anchor="middle">${d.hmin}–${d.hmax}%</text>`;
      }
    }
  });
  s += `<text x="${pl + 4}" y="${humTitleY}" class="axis-title">${compact ? '相對濕度 (%)' : '相對濕度範圍'}</text>`;
  s += `<text x="${pl + 4}" y="${pt - 20}" class="axis-title">氣溫 °C</text>`;
  days.forEach((_, i) => { s += `<rect class="hit" data-i="${i}" x="${r1(pl + step * i)}" y="0" width="${r1(step)}" height="${H}"/>`; });
  s += '</svg>';
  el.innerHTML = s;
  bindHits(el, opts);
}

/* ---------- 24 小時趨勢 ---------- */
export function hourlyChart(el, hours, opts = {}) {
  if (!hours.length) { el.innerHTML = '<p class="empty">暫無逐時資料</p>'; return; }
  const W = Math.max(340, Math.round(el.clientWidth || 700));
  const pl = 16, pr = 16, pt = 70, ch = 92, barTop = pt + ch + 30, barH = 38, H = barTop + barH + 26;
  const n = hours.length;
  const X = (i) => pl + 12 + (i * (W - pl - pr - 24)) / (n - 1);
  const temps = hours.map((h) => h.temp).filter((v) => v != null);
  const lo = Math.min(...temps) - 1, hi = Math.max(...temps) + 1;
  const Y = (v) => pt + ((hi - v) / (hi - lo || 1)) * ch;
  const id = 'hc' + (++gid);
  const pts = hours.map((h, i) => [r1(X(i)), r1(Y(h.temp ?? lo))]);
  const line = smooth(pts);
  const area = `${line} L${pts.at(-1)[0]},${pt + ch} L${pts[0][0]},${pt + ch} Z`;
  const every = W < 560 ? 4 : 3;

  let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" class="hchart" role="img" aria-label="未來24小時氣溫及降雨機率">
<defs><linearGradient id="${id}a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".45"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
<path d="${area}" fill="url(#${id}a)"/><path d="${line}" class="h-line"/>
<line x1="${pts[0][0]}" x2="${pts[0][0]}" y1="${pt - 8}" y2="${barTop + barH}" class="now-line"/>`;

  hours.forEach((h, i) => {
    const x = r1(X(i));
    const bh = ((h.pop ?? 0) / 100) * barH;
    s += `<rect x="${x - 4}" y="${r1(barTop + barH - bh)}" width="8" height="${r1(Math.max(bh, 1))}" rx="2" class="h-bar"/>`;
    if (i % every === 0) {
      s += icon(h.cls.kind, { night: h.night, size: 26, intensity: h.cls.intensity, x: x - 13, y: 4 });
      s += `<circle cx="${x}" cy="${pts[i][1]}" r="3.5" class="h-pt"/>`
        + `<text x="${x}" y="${r1(pts[i][1] - 10)}" class="h-temp" text-anchor="middle">${Math.round(h.temp)}°</text>`
        + `<text x="${x}" y="${H - 6}" class="axis-date" text-anchor="middle">${i === 0 ? '現在' : `${h.hh}時`}</text>`;
      if (h.pop) s += `<text x="${x}" y="${r1(barTop + barH - bh - 4)}" class="axis pop" text-anchor="middle">${h.pop}%</text>`;
    }
  });
  s += `<text x="${pl}" y="${barTop - 6}" class="axis-title">降雨機率</text>`;
  const step = (W - pl - pr - 24) / (n - 1);
  hours.forEach((_, i) => { s += `<rect class="hit" data-i="${i}" x="${r1(X(i) - step / 2)}" y="0" width="${r1(step)}" height="${H}"/>`; });
  s += '</svg>';
  el.innerHTML = s;
  bindHits(el, opts);
}

/* ---------- 儀表 ---------- */
export function ringGauge(value, { max = 100, size = 118, c1 = '#8af0ff', c2 = '#3d6bff', text = '', sub = '' } = {}) {
  const id = 'rg' + (++gid), r = 46, C = 2 * Math.PI * r;
  const f = value == null ? 0 : clamp(value / max, 0, 1);
  let ticks = '';
  for (let k = 0; k < 40; k++) {
    const a = (k / 40) * Math.PI * 2 - Math.PI / 2;
    const on = k / 40 <= f && value != null;
    ticks += `<line x1="${r1(60 + Math.cos(a) * 54)}" y1="${r1(60 + Math.sin(a) * 54)}" x2="${r1(60 + Math.cos(a) * 57)}" y2="${r1(60 + Math.sin(a) * 57)}" class="tick${on ? ' on' : ''}"/>`;
  }
  return `<svg viewBox="0 0 120 120" width="${size}" height="${size}" class="gauge">
<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>
${ticks}<circle cx="60" cy="60" r="${r}" class="g-track"/>
<circle cx="60" cy="60" r="${r}" fill="none" stroke="url(#${id})" stroke-width="9" stroke-linecap="round" transform="rotate(-90 60 60)" class="g-arc" style="--c:${r1(C)};stroke-dasharray:${r1(C)};stroke-dashoffset:${r1(C * (1 - f))}"/>
<text x="60" y="64" text-anchor="middle" class="g-val">${text}</text>
<text x="60" y="82" text-anchor="middle" class="g-sub">${sub}</text></svg>`;
}

export function uvGauge(value) {
  const id = 'uv' + (++gid), cx = 70, cy = 72, r = 54;
  const v = value ?? 0;
  const a = Math.PI * (1 - clamp(v, 0, 12) / 12);
  const nx = r1(cx + (r - 14) * Math.cos(a)), ny = r1(cy - (r - 14) * Math.sin(a));
  let ticks = '';
  for (let k = 0; k <= 12; k++) {
    const t = Math.PI * (1 - k / 12);
    ticks += `<line x1="${r1(cx + (r + 8) * Math.cos(t))}" y1="${r1(cy - (r + 8) * Math.sin(t))}" x2="${r1(cx + (r + (k % 3 ? 11 : 14)) * Math.cos(t))}" y2="${r1(cy - (r + (k % 3 ? 11 : 14)) * Math.sin(t))}" class="tick on"/>`;
  }
  return `<svg viewBox="0 0 140 84" class="gauge uv">
<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3ddc84"/><stop offset=".3" stop-color="#ffd33d"/><stop offset=".55" stop-color="#ff9a3c"/><stop offset=".8" stop-color="#ff4d5e"/><stop offset="1" stop-color="#b86bff"/></linearGradient></defs>
${ticks}<path d="M${cx - r},${cy} A${r},${r} 0 0 1 ${cx + r},${cy}" fill="none" stroke="url(#${id})" stroke-width="10" stroke-linecap="round" opacity=".95"/>
<line x1="${cx}" y1="${cy}" x2="${nx}" y2="${ny}" class="needle"/><circle cx="${cx}" cy="${cy}" r="6" class="needle-hub"/></svg>`;
}

export function compass(deg, { speed } = {}) {
  let ticks = '';
  for (let k = 0; k < 32; k++) {
    const a = (k / 32) * Math.PI * 2;
    const len = k % 8 === 0 ? 8 : k % 2 === 0 ? 5 : 3;
    ticks += `<line x1="${r1(60 + Math.sin(a) * 52)}" y1="${r1(60 - Math.cos(a) * 52)}" x2="${r1(60 + Math.sin(a) * (52 - len))}" y2="${r1(60 - Math.cos(a) * (52 - len))}" class="tick${k % 8 === 0 ? ' on' : ''}"/>`;
  }
  const needle = deg == null ? '' : `<g class="needle-g" style="transform:rotate(${deg}deg)">
<polygon points="60,14 66,58 60,52 54,58" class="needle-head"/><polygon points="60,106 63.5,64 60,68 56.5,64" class="needle-tail"/></g>`;
  return `<svg viewBox="0 0 120 120" width="118" height="118" class="gauge compass">
<circle cx="60" cy="60" r="55" class="g-ring"/>${ticks}
<text x="60" y="30" class="c-lbl n" text-anchor="middle">北</text><text x="90" y="64" class="c-lbl" text-anchor="middle">東</text>
<text x="60" y="98" class="c-lbl" text-anchor="middle">南</text><text x="30" y="64" class="c-lbl" text-anchor="middle">西</text>
${needle}<circle cx="60" cy="60" r="15" class="c-hub"/>
<text x="60" y="63" text-anchor="middle" class="c-spd">${speed ?? '--'}</text><text x="60" y="71" text-anchor="middle" class="c-unit">km/h</text></svg>`;
}

export function sunArc(rise, set, now) {
  const cx = 90, cy = 74, r = 64, L = Math.PI * r;
  const p = (now - rise) / (set - rise);
  const pc = clamp(p, 0, 1);
  const a = Math.PI * (1 - pc);
  const sx = r1(cx + r * Math.cos(a)), sy = r1(cy - r * Math.sin(a));
  const isDay = p >= 0 && p <= 1;
  const path = `M${cx - r},${cy} A${r},${r} 0 0 1 ${cx + r},${cy}`;
  return `<svg viewBox="0 0 180 116" class="gauge sun-arc">
<line x1="8" x2="172" y1="${cy}" y2="${cy}" class="horizon"/>
<path d="${path}" class="arc-bg"/><path d="${path}" class="arc-fg" style="stroke-dasharray:${r1(L * pc)} ${r1(L)}"/>
${isDay ? `<circle cx="${sx}" cy="${sy}" r="7" class="sun-dot"/>` : `<text x="${cx}" y="${cy - 20}" text-anchor="middle" class="g-sub">${p < 0 ? '日出前' : '日落後'}</text>`}
<text x="${cx - r}" y="${cy + 17}" text-anchor="middle" class="axis-date">${fmtMin(rise)}</text>
<text x="${cx + r}" y="${cy + 17}" text-anchor="middle" class="axis-date">${fmtMin(set)}</text>
<text x="${cx}" y="${cy + 34}" text-anchor="middle" class="axis">日照 ${Math.floor((set - rise) / 60)}時${Math.round((set - rise) % 60)}分</text></svg>`;
}
