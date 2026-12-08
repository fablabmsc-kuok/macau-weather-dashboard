// 動畫 SVG 天氣圖示
let uid = 0;
const CLOUD = 'M18 48h30a11 11 0 0 0 1-22a15 15 0 0 0-28.5-4a10 10 0 0 0-2.5 26z';

const defs = (id) => `<defs>
<radialGradient id="${id}s" cx="45%" cy="40%" r="60%"><stop offset="0" stop-color="#fffbe0"/><stop offset=".5" stop-color="#ffd54f"/><stop offset="1" stop-color="#ff9f43"/></radialGradient>
<linearGradient id="${id}c" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#cfdcf0"/></linearGradient>
<linearGradient id="${id}d" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b3bed1"/><stop offset="1" stop-color="#5f6c84"/></linearGradient>
<linearGradient id="${id}m" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fbf8ff"/><stop offset="1" stop-color="#b8b0ff"/></linearGradient>
</defs>`;

function sun(id, cx, cy, r) {
  let rays = '';
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    const p = (d) => [(cx + Math.cos(a) * d).toFixed(1), (cy + Math.sin(a) * d).toFixed(1)];
    const [x1, y1] = p(r + 4), [x2, y2] = p(r + 9);
    rays += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
  }
  return `<g class="wx-spin" stroke="#ffc94d" stroke-width="2.6" stroke-linecap="round">${rays}</g>`
    + `<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#${id}s)" class="wx-sun"/>`;
}

const moon = (id, cx, cy, r) =>
  `<mask id="${id}k"><rect width="64" height="64" fill="#fff"/><circle cx="${cx + r * 0.5}" cy="${cy - r * 0.38}" r="${r * 0.82}" fill="#000"/></mask>`
  + `<circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#${id}m)" mask="url(#${id}k)" class="wx-moon"/>`;

const stars = () => `<g fill="#fff"><circle class="wx-tw" cx="50" cy="12" r="1.3"/><circle class="wx-tw d2" cx="57" cy="24" r="1"/><circle class="wx-tw d3" cx="43" cy="6" r=".9"/></g>`;

const cloud = (id, tx, ty, s, dark, cls = '') =>
  `<g class="wx-float ${cls}"><path d="${CLOUD}" transform="translate(${tx} ${ty}) scale(${s})" fill="url(#${id}${dark ? 'd' : 'c'})"/></g>`;

function drops(n, heavy) {
  const xs = n <= 2 ? [26, 38] : n === 3 ? [22, 32, 42] : [19, 27, 35, 43];
  const lines = xs.map((x, i) =>
    `<line class="wx-drop" style="animation-delay:${(i * 0.27).toFixed(2)}s" x1="${x}" y1="49" x2="${x - 3}" y2="${heavy ? 59 : 56}"/>`).join('');
  return `<g stroke="#6fd3ff" stroke-width="2.4" stroke-linecap="round">${lines}</g>`;
}

const bolt = () => `<polygon class="wx-bolt" points="35,40 26,53 32,53 28,63 41,48 34,48 38,40" fill="#ffe46b" stroke="#ffb020" stroke-width=".8" stroke-linejoin="round"/>`;

const fogLines = (y0) => `<g stroke="#e3ebf5" stroke-width="3" stroke-linecap="round" opacity=".9">
<line class="wx-fog" x1="10" y1="${y0}" x2="50" y2="${y0}"/>
<line class="wx-fog d2" x1="16" y1="${y0 + 7}" x2="56" y2="${y0 + 7}"/>
<line class="wx-fog d3" x1="8" y1="${y0 + 14}" x2="44" y2="${y0 + 14}"/></g>`;

/**
 * @param {string} kind clear|partly|cloudy|overcast|fog|rain|thunder
 * @param {{night?:boolean,size?:number,intensity?:number,x?:number,y?:number}} o
 */
export function icon(kind, { night = false, size = 64, intensity = 1, x, y } = {}) {
  const id = 'wi' + (++uid);
  let body;
  switch (kind) {
    case 'clear': body = night ? moon(id, 32, 32, 15) + stars() : sun(id, 32, 32, 12); break;
    case 'partly': body = (night ? moon(id, 24, 22, 11) + stars() : sun(id, 23, 22, 9)) + cloud(id, 12, 12, 0.82, false); break;
    case 'cloudy': body = cloud(id, -6, -8, 0.8, true, 'back') + cloud(id, 4, 2, 0.92, false); break;
    case 'overcast': body = cloud(id, -6, -8, 0.82, true, 'back') + cloud(id, 4, 2, 0.92, true); break;
    case 'fog': body = (night ? moon(id, 30, 20, 10) : sun(id, 30, 20, 8)) + fogLines(36); break;
    case 'rain': body = cloud(id, 0, -6, 1, true) + drops(intensity >= 3 ? 4 : intensity >= 2 ? 3 : 2, intensity >= 3); break;
    case 'thunder': body = cloud(id, 0, -8, 1, true) + bolt() + drops(2, false); break;
    default: body = cloud(id, 0, 0, 1, false);
  }
  const pos = x != null ? ` x="${x}" y="${y}"` : '';
  return `<svg class="wx-icon wx-${kind}" viewBox="0 0 64 64" width="${size}" height="${size}"${pos} aria-hidden="true">${defs(id)}${body}</svg>`;
}

/* 小圖示 */
export const ico = {
  drop: '<svg class="mini" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c3.5 4.6 6 8 6 11a6 6 0 0 1-12 0c0-3 2.5-6.4 6-11z" fill="currentColor"/></svg>',
  pin: '<svg class="mini" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" fill="currentColor"/></svg>',
  arrow: (deg) => `<svg class="mini arrow" viewBox="0 0 24 24" style="transform:rotate(${deg ?? 0}deg)" aria-hidden="true"><path d="M12 21l-6-8h4V3h4v10h4z" fill="currentColor"/></svg>`,
  warn: '<svg class="mini" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2L1 21h22L12 2zm1 15h-2v-2h2v2zm0-4h-2V9h2v4z" fill="currentColor"/></svg>',
  ok: '<svg class="mini" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 16.2l-3.5-3.5L4 14.2l5 5 11-11-1.4-1.4z" fill="currentColor"/></svg>',
};
