// 澳門氣象空間圖層 — OpenFreeMap + MapLibre GL JS 整合模組
// 功能：
// 1. 串接 OpenFreeMap 向量圖磚（Dark / Fiord / Liberty / Positron），隨天氣與日夜自動切換或手動切換
// 2. 自動將地圖標籤轉為繁體中文優先，並加入 3D 立體建築圖層
// 3. 以反距離加權插值 (IDW) 繪製全澳氣溫、濕度、風速、雨量、氣壓空間分佈場
// 4. 以全澳 17 個氣象站及跨海大橋測風站實時風向風速繪製動態風場粒子流線（支援 3D 傾角與旋轉投影）
// 5. 互動式全息氣象站標記與詳情面板，與主儀表板雙向聯動

import { beaufort, degToTc, humidityText } from './theme.js';

export const OPENFREEMAP_STYLES = {
  dark: 'https://tiles.openfreemap.org/styles/dark',
  fiord: 'https://tiles.openfreemap.org/styles/fiord',
  liberty: 'https://tiles.openfreemap.org/styles/liberty',
  positron: 'https://tiles.openfreemap.org/styles/positron',
};

// 澳門地球物理氣象局 17 個自動氣象站及跨海大橋測風站座標 [經度, 緯度] 與標記錨點微調（避免鄰近測站重疊）
export const STATION_COORDS = {
  // 澳門半島（沿半島海岸呈放射狀錨點配置，避免全澳總覽時標籤互相遮擋）
  DP: { lon: 113.5438, lat: 22.2156, short: '孫中山公園', zone: 'peninsula', kind: 'weather', anchor: 'bottom' },
  EM: { lon: 113.5562, lat: 22.2108, short: '黑沙環', zone: 'peninsula', kind: 'weather', anchor: 'bottom-left' },
  FM: { lon: 113.5424, lat: 22.1969, short: '大炮台', zone: 'peninsula', kind: 'weather', anchor: 'right' },
  PE: { lon: 113.5592, lat: 22.1970, short: '外港', zone: 'peninsula', kind: 'weather', anchor: 'top-left' },
  MM: { lon: 113.5311, lat: 22.1861, short: '媽閣', zone: 'peninsula', kind: 'weather', anchor: 'top-right' },
  // 氹仔及路氹
  TG: { lon: 113.5672, lat: 22.1597, short: '大潭山總部', zone: 'taipa', kind: 'weather', anchor: 'left' },
  JA: { lon: 113.5406, lat: 22.1558, short: '東亞運', zone: 'taipa', kind: 'weather', anchor: 'right' },
  // 澳大及路環
  UM: { lon: 113.5458, lat: 22.1300, short: '澳門大學', zone: 'coloane', kind: 'weather', anchor: 'right' },
  KV: { lon: 113.5844, lat: 22.1339, short: '九澳', zone: 'coloane', kind: 'weather', anchor: 'left' },
  DC: { lon: 113.5515, lat: 22.1176, short: '路環市區', zone: 'coloane', kind: 'weather', anchor: 'top' },
  // 跨海大橋測風站
  MN: { lon: 113.5718, lat: 22.1932, short: '澳門大橋北', zone: 'bridges', kind: 'bridge', anchor: 'left' },
  MS: { lon: 113.5735, lat: 22.1745, short: '澳門大橋南', zone: 'bridges', kind: 'bridge', anchor: 'left' },
  PN: { lon: 113.5588, lat: 22.1905, short: '友誼大橋北', zone: 'bridges', kind: 'bridge', anchor: 'bottom' },
  PS: { lon: 113.5572, lat: 22.1732, short: '友誼大橋南', zone: 'bridges', kind: 'bridge', anchor: 'top' },
  PG: { lon: 113.5461, lat: 22.1774, short: '嘉樂庇大橋', zone: 'bridges', kind: 'bridge', anchor: 'bottom' },
  PV: { lon: 113.5361, lat: 22.1715, short: '西灣大橋', zone: 'bridges', kind: 'bridge', anchor: 'right' },
  PL: { lon: 113.5468, lat: 22.1402, short: '蓮花大橋', zone: 'bridges', kind: 'bridge', anchor: 'left' },
};

// 全澳邊界框（確保所有 17 個測站完整落於畫面內）
const ALL_FIT_BOUNDS = [[113.525, 22.112], [113.590, 22.220]];
const MACAU_MAX_BOUNDS = [[113.45, 22.05], [113.67, 22.28]];

function haversineKm(lon1, lat1, lon2, lat2) {
  const R = 6371;
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

function fmtDist(km) {
  if (km == null || !Number.isFinite(km)) return '--';
  if (km < 1) return `${Math.max(5, Math.round(km * 1000))} 米`;
  return km < 10 ? `${km.toFixed(2)} 公里` : `${km.toFixed(1)} 公里`;
}

function circlePolygon(lon, lat, radiusMeters, steps = 48) {
  const rKm = Math.max(0.02, Math.min(3.0, (radiusMeters || 50) / 1000));
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const ring = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    ring.push([
      lon + (rKm / (111.32 * cosLat)) * Math.cos(a),
      lat + (rKm / 110.57) * Math.sin(a),
    ]);
  }
  return { type: 'Polygon', coordinates: [ring] };
}

export const VIEW_PRESETS = {
  all: { bounds: ALL_FIT_BOUNDS, pitch: 36, bearing: -6 },
  peninsula: { center: [113.5455, 22.201], zoom: 13.5, pitch: 48, bearing: -8 },
  taipa: { center: [113.555, 22.156], zoom: 13.4, pitch: 46, bearing: 8 },
  coloane: { center: [113.564, 22.126], zoom: 13.1, pitch: 44, bearing: -6 },
  bridges: { center: [113.555, 22.181], zoom: 13.25, pitch: 48, bearing: -12 },
};

// IDW 空間插值地理邊界 [西, 東, 南, 北]
const BOUNDS = { w: 113.515, e: 113.604, s: 22.102, n: 22.226 };

// 各圖層色階定義
export const LAYER_META = {
  temp: {
    label: '氣溫分佈', unit: '°C',
    stops: [
      [10, [72, 148, 255]],
      [16, [64, 214, 255]],
      [21, [61, 220, 154]],
      [25, [255, 212, 74]],
      [29, [255, 134, 66]],
      [33, [255, 64, 96]],
    ],
    get: (s) => s.temp,
    fmt: (v) => `${v.toFixed(1)}°`,
  },
  humidity: {
    label: '相對濕度', unit: '%',
    stops: [
      [40, [255, 198, 92]],
      [60, [94, 230, 176]],
      [78, [78, 205, 255]],
      [90, [68, 134, 255]],
      [100, [132, 94, 255]],
    ],
    get: (s) => s.humidity,
    fmt: (v) => `${Math.round(v)}%`,
  },
  wind: {
    label: '風場及陣風', unit: 'km/h',
    stops: [
      [0, [96, 224, 255]],
      [10, [61, 220, 148]],
      [20, [255, 214, 68]],
      [35, [255, 136, 62]],
      [55, [255, 64, 108]],
    ],
    get: (s) => s.wind,
    fmt: (v) => `${Math.round(v)} km/h`,
  },
  rain: {
    label: '累積雨量', unit: 'mm',
    stops: [
      [0, [90, 140, 190]],
      [0.5, [76, 206, 255]],
      [5, [58, 144, 255]],
      [20, [146, 98, 255]],
      [50, [255, 78, 158]],
    ],
    get: (s) => s.rainAcc ?? s.rainNow,
    fmt: (v) => `${v.toFixed(1)} mm`,
  },
  pressure: {
    label: '海平面氣壓', unit: 'hPa',
    stops: [
      [998, [184, 107, 255]],
      [1008, [95, 212, 255]],
      [1014, [61, 220, 132]],
      [1022, [255, 211, 61]],
    ],
    get: (s) => s.pressure,
    fmt: (v) => `${v.toFixed(1)}`,
  },
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function sampleColor(stops, val) {
  if (val == null || !Number.isFinite(val)) return [130, 155, 185];
  if (val <= stops[0][0]) return stops[0][1];
  const last = stops[stops.length - 1];
  if (val >= last[0]) return last[1];
  for (let i = 0; i < stops.length - 1; i++) {
    const [v0, c0] = stops[i], [v1, c1] = stops[i + 1];
    if (val >= v0 && val <= v1) {
      const t = (val - v0) / (v1 - v0 || 1);
      return [
        Math.round(c0[0] + (c1[0] - c0[0]) * t),
        Math.round(c0[1] + (c1[1] - c0[1]) * t),
        Math.round(c0[2] + (c1[2] - c0[2]) * t),
      ];
    }
  }
  return last[1];
}

const rgbCss = ([r, g, b], a = 1) => (a < 1 ? `rgba(${r},${g},${b},${a})` : `rgb(${r},${g},${b})`);

/** 依時段與天氣挑選最適合的 OpenFreeMap 底圖樣式 */
export function styleForTheme(phase, kind) {
  if (phase === 'night' || kind === 'thunder' || kind === 'rain') return 'dark';
  if (phase === 'day' && (kind === 'clear' || kind === 'partly')) return 'liberty';
  return 'fiord';
}

export class MacauWeatherMap {
  constructor({ container, windCanvas, legendEl, detailEl, statusEl, onSelectStation, onLocationState, initialPhase = 'day', initialKind = 'cloudy' }) {
    this.container = container;
    this.windCanvas = windCanvas;
    this.wctx = windCanvas.getContext('2d');
    this.legendEl = legendEl;
    this.detailEl = detailEl;
    this.statusEl = statusEl;
    this.onSelectStation = onSelectStation;
    this.onLocationState = onLocationState;

    this.layer = 'temp';
    this.styleMode = 'auto';
    this.activeStyleKey = styleForTheme(initialPhase, initialKind);
    this.is3D = true;
    this.showHeatmap = true;
    this.showWind = true;
    this.stations = [];
    this.selectedCode = null;
    this.markers = new Map();
    this.styleReady = false;
    this.lastRange = null;

    // 自身定位狀態
    this.userLoc = null; // { lon, lat, accuracy, heading, source: 'gps'|'manual', time }
    this.userMarker = null;
    this.userMarkerEl = null;
    this.watchId = null;
    this.locating = false;
    this.pickMode = false;
    this.locError = null;

    this.particles = [];
    this.windGrid = null;
    this.raf = 0;
    this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.init();
  }

  init() {
    if (!window.maplibregl) {
      if (this.statusEl) this.statusEl.textContent = '地圖引擎載入失敗';
      return;
    }

    this.map = new window.maplibregl.Map({
      container: this.container,
      style: OPENFREEMAP_STYLES[this.activeStyleKey],
      bounds: ALL_FIT_BOUNDS,
      fitBoundsOptions: { padding: { top: 54, bottom: 60, left: 60, right: 64 }, pitch: 36, bearing: -6 },
      minZoom: 10.2,
      maxZoom: 17.5,
      maxBounds: MACAU_MAX_BOUNDS,
      attributionControl: false,
    });

    this.map.addControl(new window.maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
    this.map.addControl(new window.maplibregl.AttributionControl({
      compact: true,
      customAttribution: '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> · SMG data.gov.mo',
    }), 'bottom-left');

    const handleStyleReady = () => {
      if (this.styleReady) return;
      this.styleReady = true;
      this.localizeLabels();
      this.ensure3DBuildings();
      this.updateHeatmapSource();
      this.updateUserGeoLayers();
      this.rebuildWindGrid();
      if (this.reduced) this.drawStaticWind();
      if (this.statusEl) this.statusEl.textContent = `OpenFreeMap · ${this.activeStyleKey.toUpperCase()}`;
    };

    this.map.on('click', (e) => {
      if (!this.pickMode) return;
      this.setPickMode(false);
      this.applyUserLocation({
        lon: e.lngLat.lng,
        lat: e.lngLat.lat,
        accuracy: null,
        heading: null,
        source: 'manual',
      }, { fly: true });
    });

    this.map.on('style.load', handleStyleReady);
    this.map.on('idle', () => {
      if (!this.styleReady && this.map.isStyleLoaded()) handleStyleReady();
    });

    this.map.on('move', () => { this.windGrid = null; });
    this.map.on('zoomend', () => this.updateBridgeCompactClass());
    this.map.on('moveend', () => {
      this.rebuildWindGrid();
      if (this.reduced) this.drawStaticWind();
    });
    this.map.on('resize', () => {
      this.resizeWindCanvas();
      this.rebuildWindGrid();
      if (this.reduced) this.drawStaticWind();
    });
    this.map.on('error', (e) => {
      console.warn('[OpenFreeMap]', e?.error?.message || e);
    });

    this.ro = new ResizeObserver(() => {
      this.resizeWindCanvas();
      this.rebuildWindGrid();
      if (this.reduced) this.drawStaticWind();
    });
    this.ro.observe(this.container);

    this.resizeWindCanvas();
    this.renderLegend();
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) this.startWindLoop();
    });
    this.startWindLoop();
  }

  /** 將 OpenFreeMap 的 OpenMapTiles 標籤改為繁體中文優先 */
  localizeLabels() {
    const layers = this.map?.getStyle()?.layers || [];
    for (const lyr of layers) {
      if (lyr.type !== 'symbol' || !lyr.layout?.['text-field']) continue;
      if (lyr.id.includes('motorway') || lyr.id.includes('shield')) continue;
      try {
        this.map.setLayoutProperty(lyr.id, 'text-field', [
          'coalesce',
          ['get', 'name:zh-Hant'],
          ['get', 'name:zh'],
          ['get', 'name:nonlatin'],
          ['get', 'name'],
        ]);
      } catch { /* ignore custom expression layer */ }
    }
  }

  /** 從 OpenFreeMap openmaptiles source 加入未來感 3D 建築拉伸圖層 */
  ensure3DBuildings() {
    if (!this.map || !this.map.getSource('openmaptiles')) return;
    if (this.map.getLayer('smg-3d-buildings')) {
      this.map.setLayoutProperty('smg-3d-buildings', 'visibility', this.is3D ? 'visible' : 'none');
      return;
    }
    const layers = this.map.getStyle().layers || [];
    const labelLayerId = layers.find((l) => l.type === 'symbol' && l.layout?.['text-field'])?.id;
    const isLight = this.activeStyleKey === 'liberty' || this.activeStyleKey === 'positron';
    try {
      this.map.addLayer({
        id: 'smg-3d-buildings',
        source: 'openmaptiles',
        'source-layer': 'building',
        type: 'fill-extrusion',
        minzoom: 12.2,
        layout: { visibility: this.is3D ? 'visible' : 'none' },
        paint: {
          'fill-extrusion-color': isLight ? '#8eaed4' : '#1b2c4e',
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 18],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': isLight ? 0.52 : 0.68,
        },
      }, labelLayerId);
    } catch { /* ignore if source-layer differs */ }
  }

  /** 同步計算當前圖層數值範圍與動態色階（不依賴 WebGL styleReady） */
  computeRange() {
    const meta = LAYER_META[this.layer];
    const pts = this.stations
      .map((s) => {
        const c = STATION_COORDS[s.code];
        const v = meta.get(s);
        return c && v != null && Number.isFinite(v) ? { lon: c.lon, lat: c.lat, v } : null;
      })
      .filter(Boolean);
    if (!pts.length) {
      this.lastRange = null;
      return null;
    }
    const vals = pts.map((p) => p.v);
    const minV = Math.min(...vals), maxV = Math.max(...vals);
    const useDynamic = (this.layer === 'temp' && maxV - minV < 4.5 && maxV - minV > 0.15)
      || (this.layer === 'pressure' && maxV - minV < 4 && maxV - minV > 0.1);
    const stops = useDynamic
      ? [
        [minV - 0.1, [64, 200, 255]],
        [minV + (maxV - minV) * 0.35, [61, 220, 154]],
        [minV + (maxV - minV) * 0.7, [255, 212, 74]],
        [maxV + 0.1, [255, 110, 68]],
      ]
      : meta.stops;
    this.lastRange = { minV, maxV, stops, pts };
    return this.lastRange;
  }

  /** 以 IDW 反距離加權插值產生空間分佈影像並貼合至地圖座標 */
  buildHeatmapDataUrl() {
    const range = this.computeRange();
    if (!range) return null;
    const { pts, stops } = range;

    const W = 132, H = 160;
    const cvs = document.createElement('canvas');
    cvs.width = W; cvs.height = H;
    const ctx = cvs.getContext('2d');
    const img = ctx.createImageData(W, H);
    const data = img.data;

    for (let y = 0; y < H; y++) {
      const lat = BOUNDS.n - (y / (H - 1)) * (BOUNDS.n - BOUNDS.s);
      for (let x = 0; x < W; x++) {
        const lon = BOUNDS.w + (x / (W - 1)) * (BOUNDS.e - BOUNDS.w);
        let num = 0, den = 0, minDist = 999;
        for (const p of pts) {
          const dx = (lon - p.lon) * 102.5;
          const dy = (lat - p.lat) * 111.0;
          const d2 = dx * dx + dy * dy;
          const d = Math.sqrt(d2);
          if (d < minDist) minDist = d;
          const w = 1 / Math.pow(d2 + 0.18, 1.35);
          num += w * p.v;
          den += w;
        }
        const v = num / den;
        const [r, g, b] = sampleColor(stops, v);
        const fade = Math.max(0, Math.min(1, (4.4 - minDist) / 2.2));
        const edgeX = Math.min(x / 10, (W - 1 - x) / 10, 1);
        const edgeY = Math.min(y / 10, (H - 1 - y) / 10, 1);
        const alpha = Math.round(185 * fade * edgeX * edgeY);
        const idx = (y * W + x) * 4;
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = alpha;
      }
    }
    ctx.putImageData(img, 0, 0);
    return cvs.toDataURL('image/png');
  }

  updateHeatmapSource() {
    this.computeRange();
    this.renderLegend();
    if (!this.map || !this.styleReady) return;

    const url = this.buildHeatmapDataUrl();
    if (!url) return;
    const coords = [
      [BOUNDS.w, BOUNDS.n],
      [BOUNDS.e, BOUNDS.n],
      [BOUNDS.e, BOUNDS.s],
      [BOUNDS.w, BOUNDS.s],
    ];

    const existing = this.map.getSource('smg-heatmap');
    if (existing) {
      existing.updateImage({ url, coordinates: coords });
      if (this.map.getLayer('smg-heatmap-layer')) {
        this.map.setLayoutProperty('smg-heatmap-layer', 'visibility', this.showHeatmap ? 'visible' : 'none');
      }
      return;
    }

    const layers = this.map.getStyle().layers || [];
    const beforeId = layers.find((l) => l.id === 'smg-3d-buildings' || (l.type === 'symbol' && l.layout?.['text-field']))?.id;
    this.map.addSource('smg-heatmap', {
      type: 'image',
      url,
      coordinates: coords,
    });
    this.map.addLayer({
      id: 'smg-heatmap-layer',
      type: 'raster',
      source: 'smg-heatmap',
      layout: { visibility: this.showHeatmap ? 'visible' : 'none' },
      paint: {
        'raster-opacity': 0.56,
        'raster-fade-duration': 250,
      },
    }, beforeId);
  }

  /* ---------- 全息氣象站標記 ---------- */
  isBridgeCompact() {
    const z = this.map ? this.map.getZoom() : 11.7;
    return this.layer !== 'wind' && z < 12.65;
  }

  updateBridgeCompactClass() {
    const compact = this.isBridgeCompact();
    for (const [code, rec] of this.markers.entries()) {
      if (STATION_COORDS[code]?.kind === 'bridge') {
        rec.el.classList.toggle('compact-bridge', compact);
      }
    }
  }

  syncMarkers() {
    if (!this.map) return;
    const meta = LAYER_META[this.layer];
    const stops = this.lastRange?.stops || meta.stops;
    const valid = this.stations.filter((s) => STATION_COORDS[s.code]);
    const vals = valid.map((s) => meta.get(s)).filter((v) => v != null);
    const hiVal = vals.length ? Math.max(...vals) : null;
    const loVal = vals.length ? Math.min(...vals) : null;
    const compactBridge = this.isBridgeCompact();

    const seen = new Set();
    for (const s of valid) {
      seen.add(s.code);
      const coord = STATION_COORDS[s.code];
      const primary = meta.get(s);
      const isBridge = coord.kind === 'bridge';
      const hasPrimary = primary != null && Number.isFinite(primary);
      const dispVal = hasPrimary
        ? meta.fmt(primary)
        : (s.wind != null ? `${Math.round(s.wind)} km/h` : '--');
      const col = hasPrimary ? sampleColor(stops, primary) : [140, 195, 255];
      const isSel = this.selectedCode === s.code;
      const isHi = hasPrimary && vals.length > 2 && primary === hiVal && hiVal !== loVal;
      const isLo = hasPrimary && vals.length > 2 && primary === loVal && hiVal !== loVal;
      const rainPulse = (s.rainNow > 0 || (this.layer === 'rain' && (s.rainAcc ?? 0) > 0));

      let rec = this.markers.get(s.code);
      if (!rec) {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = 'map-pin';
        el.dataset.code = s.code;
        el.addEventListener('click', (ev) => {
          ev.stopPropagation();
          this.focusStation(s.code, { notify: true, fly: true });
        });
        const marker = new window.maplibregl.Marker({ element: el, anchor: coord.anchor || 'center' })
          .setLngLat([coord.lon, coord.lat])
          .addTo(this.map);
        rec = { el, marker };
        this.markers.set(s.code, rec);
      }

      const tag = isHi ? '<em class="pin-ext hi">最高</em>' : isLo ? '<em class="pin-ext lo">最低</em>' : '';
      const arrow = s.windDeg != null
        ? `<svg class="pin-wind" viewBox="0 0 16 16" style="transform:rotate(${s.windDeg}deg)" aria-hidden="true"><path d="M8 14L4 8h2.6V2h2.8v6H12z" fill="currentColor"/></svg>`
        : '';
      const cls = [
        'maplibregl-marker',
        'map-pin',
        isBridge ? 'bridge-pin' : 'wx-pin',
        isBridge && compactBridge ? 'compact-bridge' : '',
        !hasPrimary ? 'dim-pin' : '',
        isSel ? 'sel' : '',
        rainPulse ? 'raining' : '',
      ].filter(Boolean).join(' ');

      rec.el.className = cls;
      rec.el.style.setProperty('--pin-col', rgbCss(col));
      rec.el.setAttribute('aria-label', `${s.name} ${dispVal}`);
      rec.el.title = `${s.name}：${dispVal}`;
      rec.el.innerHTML = `
        <span class="pin-ring"></span>
        <span class="pin-body">
          ${isBridge ? '<i class="pin-kind">橋</i>' : ''}
          <span class="pin-val">${arrow}<span class="pin-num">${esc(dispVal)}</span></span>
          <span class="pin-name">${esc(coord.short)}</span>
          ${tag}
        </span>`;
    }

    for (const [code, rec] of this.markers.entries()) {
      if (!seen.has(code)) {
        rec.marker.remove();
        this.markers.delete(code);
      }
    }
  }

  /* ---------- 動態風場流線粒子 ---------- */
  resizeWindCanvas() {
    const r = this.container.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.ww = Math.max(1, Math.round(r.width));
    this.wh = Math.max(1, Math.round(r.height));
    this.windCanvas.width = Math.round(this.ww * dpr);
    this.windCanvas.height = Math.round(this.wh * dpr);
    this.wctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const target = Math.min(260, Math.max(110, Math.round((this.ww * this.wh) / 2200)));
    this.particles = Array.from({ length: target }, () => this.spawnParticle());
  }

  spawnParticle() {
    return {
      x: Math.random() * (this.ww || 600),
      y: Math.random() * (this.wh || 420),
      age: Math.random() * 85,
      maxAge: 65 + Math.random() * 55,
      trail: [],
    };
  }

  /** 將全澳 17 站實時風向風速透過 map.project 投影為螢幕空間風場網格（精確支援 3D 傾角及旋轉） */
  rebuildWindGrid() {
    if (!this.map || !this.ww || !this.wh) return;
    const windPts = this.stations
      .map((s) => {
        const c = STATION_COORDS[s.code];
        if (!c || s.wind == null || s.windDeg == null) return null;
        const rad = ((s.windDeg + 180) * Math.PI) / 180;
        return {
          lon: c.lon,
          lat: c.lat,
          u: Math.sin(rad) * s.wind,
          v: Math.cos(rad) * s.wind,
          spd: s.wind,
        };
      })
      .filter(Boolean);

    if (!windPts.length) { this.windGrid = null; return; }

    const cols = 22, rows = 16;
    const grid = [];
    for (let r = 0; r <= rows; r++) {
      const row = [];
      const py = (r / rows) * this.wh;
      for (let c = 0; c <= cols; c++) {
        const px = (c / cols) * this.ww;
        const ll = this.map.unproject([px, py]);
        let su = 0, sv = 0, ss = 0, sw = 0;
        for (const p of windPts) {
          const dx = (ll.lng - p.lon) * 102.5;
          const dy = (ll.lat - p.lat) * 111.0;
          const w = 1 / (dx * dx + dy * dy + 0.35);
          su += w * p.u;
          sv += w * p.v;
          ss += w * p.spd;
          sw += w;
        }
        const u = su / sw, v = sv / sw, spd = ss / sw;
        const stepKm = 0.25;
        const p2 = this.map.project([ll.lng + (u / (spd || 1)) * (stepKm / 102.5), ll.lat + (v / (spd || 1)) * (stepKm / 111.0)]);
        const dx = p2.x - px, dy = p2.y - py;
        const norm = Math.hypot(dx, dy) || 1;
        const pxSpeed = Math.max(0.45, Math.min(3.2, 0.35 + spd * 0.085));
        row.push({ vx: (dx / norm) * pxSpeed, vy: (dy / norm) * pxSpeed, spd });
      }
      grid.push(row);
    }
    this.windGrid = { cols, rows, grid };
  }

  sampleWind(x, y) {
    if (!this.windGrid) return null;
    const { cols, rows, grid } = this.windGrid;
    const gx = Math.max(0, Math.min(cols - 0.001, (x / this.ww) * cols));
    const gy = Math.max(0, Math.min(rows - 0.001, (y / this.wh) * rows));
    const c0 = Math.floor(gx), r0 = Math.floor(gy);
    const tx = gx - c0, ty = gy - r0;
    const a = grid[r0][c0], b = grid[r0][c0 + 1], c = grid[r0 + 1][c0], d = grid[r0 + 1][c0 + 1];
    return {
      vx: (a.vx * (1 - tx) + b.vx * tx) * (1 - ty) + (c.vx * (1 - tx) + d.vx * tx) * ty,
      vy: (a.vy * (1 - tx) + b.vy * tx) * (1 - ty) + (c.vy * (1 - tx) + d.vy * tx) * ty,
      spd: (a.spd * (1 - tx) + b.spd * tx) * (1 - ty) + (c.spd * (1 - tx) + d.spd * tx) * ty,
    };
  }

  startWindLoop() {
    if (this.reduced) {
      this.drawStaticWind();
      return;
    }
    if (this.raf) return;
    const step = () => {
      if (document.hidden) { this.raf = 0; return; }
      this.drawWindFrame();
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }

  /** 若系統開啟減少動態效果，繪製靜態流線確保風場仍清晰可見 */
  drawStaticWind() {
    const ctx = this.wctx;
    ctx.clearRect(0, 0, this.ww, this.wh);
    if (!this.showWind || !this.windGrid) return;
    const isLight = this.activeStyleKey === 'liberty' || this.activeStyleKey === 'positron';
    const strong = this.layer === 'wind';
    ctx.lineCap = 'round';
    for (let y = 28; y < this.wh - 20; y += 44) {
      for (let x = 28; x < this.ww - 20; x += 52) {
        let px = x, py = y;
        const w0 = this.sampleWind(px, py);
        if (!w0) continue;
        const col = strong ? sampleColor(LAYER_META.wind.stops, w0.spd) : (isLight ? [16, 112, 210] : [145, 238, 255]);
        ctx.strokeStyle = rgbCss(col, strong ? 0.62 : 0.35);
        ctx.lineWidth = strong ? 1.7 : 1.2;
        ctx.beginPath();
        ctx.moveTo(px, py);
        for (let k = 0; k < 12; k++) {
          const w = this.sampleWind(px, py);
          if (!w) break;
          px += w.vx * 2.2;
          py += w.vy * 2.2;
          ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
    }
  }

  drawWindFrame() {
    const ctx = this.wctx;
    ctx.clearRect(0, 0, this.ww, this.wh);
    if (!this.showWind || !this.windGrid) return;

    const strong = this.layer === 'wind';
    const isLight = this.activeStyleKey === 'liberty' || this.activeStyleKey === 'positron';
    const baseCol = isLight ? [16, 112, 210] : [145, 238, 255];
    ctx.lineCap = 'round';

    for (const p of this.particles) {
      p.age++;
      if (p.age > p.maxAge || p.x < -10 || p.x > this.ww + 10 || p.y < -10 || p.y > this.wh + 10) {
        Object.assign(p, this.spawnParticle(), { age: 0 });
        continue;
      }
      const w = this.sampleWind(p.x, p.y);
      if (!w) continue;
      p.trail.push([p.x, p.y]);
      const maxLen = strong ? 14 : 9;
      if (p.trail.length > maxLen) p.trail.shift();
      p.x += w.vx;
      p.y += w.vy;

      if (p.trail.length > 2) {
        const lifeAlpha = Math.sin((p.age / p.maxAge) * Math.PI);
        const col = strong ? sampleColor(LAYER_META.wind.stops, w.spd) : baseCol;
        ctx.strokeStyle = rgbCss(col, (strong ? 0.78 : (isLight ? 0.48 : 0.38)) * lifeAlpha);
        ctx.lineWidth = strong ? 1.85 : 1.3;
        ctx.beginPath();
        p.trail.forEach(([tx, ty], i) => (i ? ctx.lineTo(tx, ty) : ctx.moveTo(tx, ty)));
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      }
    }
  }

  /* ---------- 圖例與測站詳情卡 ---------- */
  renderLegend() {
    if (!this.legendEl) return;
    const meta = LAYER_META[this.layer];
    const stops = this.lastRange?.stops || meta.stops;
    const grad = stops.map(([, c], i) => `${rgbCss(c)} ${Math.round((i / (stops.length - 1)) * 100)}%`).join(', ');
    const lo = this.lastRange ? this.lastRange.minV : stops[0][0];
    const hi = this.lastRange ? this.lastRange.maxV : stops[stops.length - 1][0];
    const f = (v) => (meta.unit === '%' || meta.unit === 'km/h' ? Math.round(v) : v.toFixed(1));
    this.legendEl.innerHTML = `
      <span class="lg-title">${meta.label} (${meta.unit})</span>
      <span class="lg-num">${f(lo)}</span>
      <span class="lg-bar" style="background:linear-gradient(90deg, ${grad})"></span>
      <span class="lg-num">${f(hi)}</span>`;
  }

  renderDetail(code = this.selectedCode) {
    if (!this.detailEl) return;
    if (code === 'USER' && (this.userLoc || this.locError || this.locating)) {
      this.renderUserDetail();
      return;
    }
    const s = this.stations.find((x) => x.code === code)
      || this.stations.find((x) => x.code === 'TG')
      || this.stations[0];
    if (!s) {
      this.detailEl.innerHTML = '<p class="empty">載入各區氣象站資料中…</p>';
      return;
    }
    const c = STATION_COORDS[s.code] || {};
    const isBridge = c.kind === 'bridge';
    const bft = s.wind != null ? beaufort(s.wind) : null;
    const items = isBridge
      ? [
        ['實時風速', s.wind != null ? `${s.wind.toFixed(1)} km/h (${bft}級)` : '--'],
        ['最高陣風', s.gust != null ? `${s.gust.toFixed(1)} km/h` : '--'],
        ['實時風向', `${s.windDirDesc ?? degToTc(s.windDeg)}${s.windDeg != null ? ` (${Math.round(s.windDeg)}°)` : ''}`],
        ['觀測時間', s.time?.slice(-5) ?? '--'],
      ]
      : [
        ['實時氣溫', s.temp != null ? `${s.temp.toFixed(1)} °C` : '--'],
        ['今日高低', s.min != null && s.max != null ? `${s.min.toFixed(1)}° – ${s.max.toFixed(1)}°` : '--'],
        ['相對濕度', s.humidity != null ? `${Math.round(s.humidity)}% · ${humidityText(s.humidity)}` : '--'],
        ['露點 / 體感', `${s.dew != null ? `${s.dew.toFixed(1)}°C` : '--'}${s.feelsDesc ? ` · ${s.feelsDesc}` : ''}`],
        ['風向風速', s.wind != null ? `${s.windDirDesc ?? degToTc(s.windDeg)}風 ${s.wind.toFixed(1)} km/h (${bft}級)` : '--'],
        ['陣風 / 雨量', `陣風 ${s.gust != null ? `${Math.round(s.gust)} km/h` : '--'} · 雨量 ${(s.rainAcc ?? 0).toFixed(1)} mm`],
        ['海平面氣壓', s.pressure != null ? `${s.pressure.toFixed(1)} hPa` : '此站不設氣壓計'],
      ];

    this.detailEl.innerHTML = `
      <div class="md-head">
        <div>
          <span class="md-tag ${isBridge ? 'bridge' : ''}">${isBridge ? '跨海大橋測風站' : '自動氣象監測站'}</span>
          <h3>${esc(s.name)}</h3>
          <span class="md-coord">${c.lat ? `${c.lat.toFixed(4)}°N, ${c.lon.toFixed(4)}°E` : ''} ${s.time ? `· 觀測 ${esc(s.time.slice(-5))}` : ''}</span>
        </div>
        ${!isBridge ? `<button type="button" class="btn-sync" data-sync="${esc(s.code)}">${this.activeDashboardStation === s.code ? '已同步至主面板' : '設為主面板測站'}</button>` : ''}
      </div>
      <div class="md-stats">
        ${items.map(([k, v]) => `<div class="md-kv"><span>${k}</span><b>${esc(v)}</b></div>`).join('')}
      </div>`;

    this.detailEl.querySelector('[data-sync]')?.addEventListener('click', () => {
      this.onSelectStation?.(s.code);
    });
  }

  /* ---------- 自身定位與所在地氣象估算 ---------- */
  emitLocState() {
    this.onLocationState?.({
      locating: this.locating,
      active: Boolean(this.userLoc),
      pickMode: this.pickMode,
      source: this.userLoc?.source || null,
      error: this.locError,
    });
  }

  isNearMacau(lon, lat) {
    return lon >= 113.45 && lon <= 113.67 && lat >= 22.05 && lat <= 22.28;
  }

  /** 計算指定經緯度與全澳各測站距離，並以 IDW 估算所在地實時氣象數值 */
  estimateAtLocation(lon, lat) {
    let nearWx = null, nearBridge = null;
    let tNum = 0, tDen = 0, hNum = 0, hDen = 0, wNum = 0, wDen = 0, pNum = 0, pDen = 0;

    for (const s of this.stations) {
      const c = STATION_COORDS[s.code];
      if (!c) continue;
      const distKm = haversineKm(lon, lat, c.lon, c.lat);
      if (c.kind === 'weather' && s.temp != null && (!nearWx || distKm < nearWx.distKm)) {
        nearWx = { station: s, coord: c, distKm };
      }
      if (c.kind === 'bridge' && s.wind != null && (!nearBridge || distKm < nearBridge.distKm)) {
        nearBridge = { station: s, coord: c, distKm };
      }
      const w = 1 / Math.pow(distKm * distKm + 0.12, 1.35);
      if (s.temp != null) { tNum += w * s.temp; tDen += w; }
      if (s.humidity != null) { hNum += w * s.humidity; hDen += w; }
      if (s.wind != null) { wNum += w * s.wind; wDen += w; }
      if (s.pressure != null) { pNum += w * s.pressure; pDen += w; }
    }

    const macauCenterDistKm = haversineKm(lon, lat, 113.551, 22.166);
    return {
      nearWx,
      nearBridge,
      macauCenterDistKm,
      inMacau: this.isNearMacau(lon, lat),
      temp: tDen ? tNum / tDen : null,
      humidity: hDen ? hNum / hDen : null,
      wind: wDen ? wNum / wDen : null,
      pressure: pDen ? pNum / pDen : null,
    };
  }

  /** 於地圖繪製定位精確度光圈與最近氣象站連線 */
  updateUserGeoLayers() {
    if (!this.map || !this.styleReady) return;
    const features = [];
    if (this.userLoc) {
      const { lon, lat, accuracy } = this.userLoc;
      if (accuracy && accuracy > 8) {
        features.push({
          type: 'Feature',
          properties: { kind: 'acc' },
          geometry: circlePolygon(lon, lat, accuracy),
        });
      }
      const est = this.estimateAtLocation(lon, lat);
      if (est.nearWx && est.nearWx.distKm <= 25) {
        features.push({
          type: 'Feature',
          properties: { kind: 'link' },
          geometry: {
            type: 'LineString',
            coordinates: [[lon, lat], [est.nearWx.coord.lon, est.nearWx.coord.lat]],
          },
        });
      }
    }

    const geojson = { type: 'FeatureCollection', features };
    const src = this.map.getSource('smg-user-geo');
    if (src) {
      src.setData(geojson);
      return;
    }

    this.map.addSource('smg-user-geo', { type: 'geojson', data: geojson });
    this.map.addLayer({
      id: 'smg-user-acc-fill',
      type: 'fill',
      source: 'smg-user-geo',
      filter: ['==', ['get', 'kind'], 'acc'],
      paint: { 'fill-color': '#e056fd', 'fill-opacity': 0.13 },
    });
    this.map.addLayer({
      id: 'smg-user-acc-line',
      type: 'line',
      source: 'smg-user-geo',
      filter: ['==', ['get', 'kind'], 'acc'],
      paint: { 'line-color': '#ff7bff', 'line-width': 1.4, 'line-opacity': 0.65 },
    });
    this.map.addLayer({
      id: 'smg-user-link',
      type: 'line',
      source: 'smg-user-geo',
      filter: ['==', ['get', 'kind'], 'link'],
      paint: {
        'line-color': '#ff7bff',
        'line-width': 2,
        'line-dasharray': [2.5, 2.5],
        'line-opacity': 0.85,
      },
    });
  }

  /** 建立或更新「我的位置」全息雷達標記 */
  syncUserMarker() {
    if (!this.map) return;
    if (!this.userLoc) {
      if (this.userMarker) {
        this.userMarker.remove();
        this.userMarker = null;
        this.userMarkerEl = null;
      }
      return;
    }

    const { lon, lat, heading, source } = this.userLoc;
    if (!this.userMarker) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'maplibregl-marker user-loc-pin';
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.selectedCode = 'USER';
        this.syncMarkers();
        this.syncUserMarker();
        this.renderDetail('USER');
        this.map.flyTo({
          center: [this.userLoc.lon, this.userLoc.lat],
          zoom: Math.max(this.map.getZoom(), 14.2),
          pitch: this.is3D ? 46 : 0,
          duration: 800,
        });
      });
      this.userMarkerEl = el;
      this.userMarker = new window.maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([lon, lat])
        .addTo(this.map);
    } else {
      this.userMarker.setLngLat([lon, lat]);
    }

    const est = this.estimateAtLocation(lon, lat);
    let sub = source === 'manual' ? '自訂位置' : '我的位置';
    if (est.inMacau) {
      if (this.layer === 'humidity' && est.humidity != null) sub += ` · 約 ${Math.round(est.humidity)}%`;
      else if (this.layer === 'wind' && est.wind != null) sub += ` · 約 ${Math.round(est.wind)} km/h`;
      else if (this.layer === 'pressure' && est.pressure != null) sub += ` · ${est.pressure.toFixed(1)}`;
      else if (est.temp != null) sub += ` · 約 ${est.temp.toFixed(1)}°`;
    }

    const isSel = this.selectedCode === 'USER';
    const cone = heading != null && Number.isFinite(heading)
      ? `<span class="uloc-cone" style="transform:translate(-50%,-50%) rotate(${heading}deg)"></span>`
      : '';
    this.userMarkerEl.className = `maplibregl-marker user-loc-pin ${isSel ? 'sel' : ''}`;
    this.userMarkerEl.setAttribute('aria-label', sub);
    this.userMarkerEl.title = sub;
    this.userMarkerEl.innerHTML = `
      <span class="uloc-pulse"></span>
      <span class="uloc-pulse d2"></span>
      ${cone}
      <span class="uloc-dot"></span>
      <span class="uloc-label">${esc(sub)}</span>`;
  }

  renderUserDetail() {
    if (!this.detailEl) return;
    if (this.locating && !this.userLoc) {
      this.detailEl.innerHTML = `
        <div class="md-head">
          <div>
            <span class="md-tag uloc">衛星及網絡定位</span>
            <h3>正在取得您的位置…</h3>
            <span class="md-coord">請於瀏覽器允許位置存取權限</span>
          </div>
        </div>
        <p class="empty">正在接收定位訊號…</p>`;
      return;
    }

    if (this.locError && !this.userLoc) {
      this.detailEl.innerHTML = `
        <div class="md-head">
          <div>
            <span class="md-tag uloc">定位提示</span>
            <h3>無法自動取得定位</h3>
            <span class="md-coord">${esc(this.locError)}</span>
          </div>
          <div class="md-actions">
            <button type="button" class="btn-sync" data-pick-loc="1">點選地圖設定位置</button>
            <button type="button" class="btn-sync ghost" data-retry-loc="1">重試定位</button>
          </div>
        </div>`;
      this.detailEl.querySelector('[data-pick-loc]')?.addEventListener('click', () => this.setPickMode(true));
      this.detailEl.querySelector('[data-retry-loc]')?.addEventListener('click', () => this.locateMe());
      return;
    }

    if (!this.userLoc) return;
    const { lon, lat, accuracy, source, time } = this.userLoc;
    const est = this.estimateAtLocation(lon, lat);
    const wx = est.nearWx;
    const br = est.nearBridge;
    const accStr = source === 'manual'
      ? '地圖手動標記'
      : (accuracy ? `精確度 ±${Math.round(accuracy)} 米` : '瀏覽器定位');

    const items = est.inMacau
      ? [
        ['所在地估算氣溫', est.temp != null ? `約 ${est.temp.toFixed(1)} °C` : '--'],
        ['所在地估算濕度', est.humidity != null ? `約 ${Math.round(est.humidity)}% · ${humidityText(est.humidity)}` : '--'],
        ['所在地估算風速', est.wind != null ? `約 ${est.wind.toFixed(1)} km/h (${beaufort(est.wind)}級)` : '--'],
        ['最近自動氣象站', wx ? `${wx.station.name}（${fmtDist(wx.distKm)} · ${wx.station.temp?.toFixed(1) ?? '--'}°C）` : '--'],
        ['最近大橋測風站', br ? `${br.station.name}（${fmtDist(br.distKm)} · ${Math.round(br.station.wind)} km/h）` : '--'],
      ]
      : [
        ['距離澳門中心', `${fmtDist(est.macauCenterDistKm)}（位於澳門範圍外）`],
        ['最近澳門氣象站', wx ? `${wx.station.name}（相距 ${fmtDist(wx.distKm)} · ${wx.station.temp?.toFixed(1) ?? '--'}°C）` : '--'],
        ['最近大橋測風站', br ? `${br.station.name}（相距 ${fmtDist(br.distKm)} · ${Math.round(br.station.wind)} km/h）` : '--'],
      ];

    this.detailEl.innerHTML = `
      <div class="md-head">
        <div>
          <span class="md-tag uloc">${source === 'manual' ? '地圖自選定位' : '實時自身定位'}</span>
          <h3>我的位置</h3>
          <span class="md-coord">${lat.toFixed(4)}°N, ${lon.toFixed(4)}°E · ${esc(accStr)}${time ? ` · ${time}` : ''}</span>
        </div>
        <div class="md-actions">
          ${wx ? `<button type="button" class="btn-sync" data-sync-near="${esc(wx.station.code)}">${this.activeDashboardStation === wx.station.code ? `已同步：${esc(wx.station.name)}` : `同步最近測站（${esc(wx.station.name)}）`}</button>` : ''}
          ${!est.inMacau ? '<button type="button" class="btn-sync ghost" data-back-macau="1">返回澳門全覽</button>' : ''}
          <button type="button" class="btn-sync ghost" data-clear-loc="1">清除定位</button>
        </div>
      </div>
      <div class="md-stats">
        ${items.map(([k, v]) => `<div class="md-kv"><span>${k}</span><b>${esc(v)}</b></div>`).join('')}
      </div>`;

    this.detailEl.querySelector('[data-sync-near]')?.addEventListener('click', (e) => {
      const code = e.currentTarget.dataset.syncNear;
      this.activeDashboardStation = code;
      this.onSelectStation?.(code);
      this.renderUserDetail();
    });
    this.detailEl.querySelector('[data-back-macau]')?.addEventListener('click', () => {
      this.flyPreset('all');
    });
    this.detailEl.querySelector('[data-clear-loc]')?.addEventListener('click', () => {
      this.clearUserLocation();
    });
  }

  applyUserLocation({ lon, lat, accuracy, heading, source = 'gps' }, { fly = true } = {}) {
    const now = new Date();
    const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    this.userLoc = { lon, lat, accuracy, heading, source, time };
    this.locating = false;
    this.locError = null;
    this.selectedCode = 'USER';

    const inMacau = this.isNearMacau(lon, lat);
    if (this.map) {
      if (!inMacau) {
        this.map.setMaxBounds(null);
        this.map.setMinZoom(3);
      } else {
        this.map.setMinZoom(10.2);
        this.map.setMaxBounds(MACAU_MAX_BOUNDS);
      }
    }

    this.syncMarkers();
    this.syncUserMarker();
    this.updateUserGeoLayers();
    this.renderDetail('USER');
    this.emitLocState();

    if (fly && this.map) {
      const est = this.estimateAtLocation(lon, lat);
      if (inMacau && est.nearWx && est.nearWx.distKm > 0.25 && est.nearWx.distKm < 4.5) {
        const b = new window.maplibregl.LngLatBounds([lon, lat], [lon, lat]);
        b.extend([est.nearWx.coord.lon, est.nearWx.coord.lat]);
        this.map.fitBounds(b, {
          padding: { top: 80, bottom: 80, left: 85, right: 85 },
          maxZoom: 15.0,
          pitch: this.is3D ? 44 : 0,
          duration: 950,
        });
      } else {
        this.map.flyTo({
          center: [lon, lat],
          zoom: inMacau ? 14.6 : 12.5,
          pitch: this.is3D && inMacau ? 46 : 0,
          duration: 1000,
        });
      }
    }
  }

  /** 啟動瀏覽器 GPS / 網絡定位（含高精確度逾時自動降級重試與持續追蹤） */
  locateMe() {
    if (this.pickMode) this.setPickMode(false);
    if (!navigator.geolocation) {
      this.locError = '此瀏覽器不支援地理定位功能，請改用「點圖定位」。';
      this.selectedCode = 'USER';
      this.renderDetail('USER');
      this.emitLocState();
      return;
    }

    // 若已有定位，先立即飛往並顯示面板，同時於背景刷新座標
    const alreadyHad = Boolean(this.userLoc && this.userLoc.source === 'gps');
    if (alreadyHad) {
      this.selectedCode = 'USER';
      this.syncMarkers();
      this.syncUserMarker();
      this.renderDetail('USER');
      this.map?.flyTo({
        center: [this.userLoc.lon, this.userLoc.lat],
        zoom: this.isNearMacau(this.userLoc.lon, this.userLoc.lat) ? Math.max(this.map.getZoom(), 14.4) : 12.5,
        duration: 800,
      });
    } else {
      this.locating = true;
      this.locError = null;
      this.selectedCode = 'USER';
      this.renderDetail('USER');
      this.emitLocState();
    }

    const onPos = (pos, shouldFly) => {
      this.applyUserLocation({
        lon: pos.coords.longitude,
        lat: pos.coords.latitude,
        accuracy: pos.coords.accuracy,
        heading: pos.coords.heading,
        source: 'gps',
      }, { fly: shouldFly });
    };

    const onErr = (err) => {
      const msgs = {
        1: '已拒絕瀏覽器位置權限，您可點擊「點圖定位」手動標記所在地。',
        2: '暫時無法取得定位訊號，請檢查系統定位服務或使用「點圖定位」。',
        3: '取得定位逾時，請稍後重試或使用「點圖定位」。',
      };
      this.locating = false;
      this.locError = msgs[err?.code] || '無法取得定位資訊，可改用「點圖定位」。';
      if (!this.userLoc) {
        this.selectedCode = 'USER';
        this.renderDetail('USER');
      }
      this.emitLocState();
    };

    navigator.geolocation.getCurrentPosition(
      (pos) => onPos(pos, !alreadyHad),
      (err) => {
        if (err?.code === 3 || err?.code === 2) {
          navigator.geolocation.getCurrentPosition(
            (pos) => onPos(pos, !alreadyHad),
            onErr,
            { enableHighAccuracy: false, timeout: 10000, maximumAge: 120000 },
          );
        } else {
          onErr(err);
        }
      },
      { enableHighAccuracy: true, timeout: 6500, maximumAge: 20000 },
    );

    if (this.watchId == null) {
      this.watchId = navigator.geolocation.watchPosition(
        (pos) => {
          if (this.userLoc?.source === 'manual') return;
          const moved = !this.userLoc || haversineKm(this.userLoc.lon, this.userLoc.lat, pos.coords.longitude, pos.coords.latitude) > 0.015;
          if (moved) onPos(pos, false);
        },
        () => { /* watch error handled by getCurrentPosition */ },
        { enableHighAccuracy: true, maximumAge: 15000, timeout: 15000 },
      );
    }
  }

  /** 切換「點選地圖設定自身位置」模式 */
  setPickMode(on) {
    this.pickMode = Boolean(on);
    this.container.classList.toggle('picking', this.pickMode);
    if (this.statusEl) {
      this.statusEl.textContent = this.pickMode
        ? '請在地圖上點選您所在的位置…'
        : `OpenFreeMap · ${this.activeStyleKey.toUpperCase()}`;
    }
    this.emitLocState();
  }

  /** 清除自身定位與持續追蹤 */
  clearUserLocation() {
    if (this.watchId != null && navigator.geolocation) {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = null;
    }
    this.userLoc = null;
    this.locError = null;
    this.locating = false;
    if (this.pickMode) this.setPickMode(false);
    this.syncUserMarker();
    this.updateUserGeoLayers();
    if (this.selectedCode === 'USER') {
      this.selectedCode = this.activeDashboardStation && this.activeDashboardStation !== 'brief'
        ? this.activeDashboardStation
        : 'TG';
    }
    this.syncMarkers();
    this.renderDetail();
    this.emitLocState();
  }

  /* ---------- 外部控制 API ---------- */
  setData(stations, dashboardStation = 'brief') {
    this.stations = stations || [];
    this.activeDashboardStation = dashboardStation;
    if (!this.selectedCode) {
      this.selectedCode = dashboardStation !== 'brief' ? dashboardStation : 'TG';
    }
    this.updateHeatmapSource();
    this.syncMarkers();
    this.syncUserMarker();
    this.updateUserGeoLayers();
    this.rebuildWindGrid();
    if (this.reduced) this.drawStaticWind();
    this.renderDetail();
  }

  setLayer(layer) {
    if (!LAYER_META[layer]) return;
    this.layer = layer;
    this.updateHeatmapSource();
    this.syncMarkers();
    this.syncUserMarker();
    if (this.reduced) this.drawStaticWind();
  }

  setTheme(phase, kind) {
    if (this.styleMode !== 'auto') return;
    const next = styleForTheme(phase, kind);
    this.applyStyle(next);
  }

  setStyleMode(mode, phase = 'day', kind = 'cloudy') {
    this.styleMode = mode;
    const next = mode === 'auto' ? styleForTheme(phase, kind) : mode;
    this.applyStyle(next);
  }

  applyStyle(styleKey) {
    if (!OPENFREEMAP_STYLES[styleKey] || !this.map) return;
    if (styleKey === this.activeStyleKey) {
      if (this.statusEl) this.statusEl.textContent = `OpenFreeMap · ${this.activeStyleKey.toUpperCase()}`;
      return;
    }
    this.activeStyleKey = styleKey;
    this.styleReady = false;
    if (this.statusEl) this.statusEl.textContent = `OpenFreeMap · 切換至 ${styleKey.toUpperCase()}…`;
    this.map.setStyle(OPENFREEMAP_STYLES[styleKey], { diff: false });
  }

  set3D(on) {
    this.is3D = on;
    if (!this.map) return;
    if (this.map.getLayer('smg-3d-buildings')) {
      this.map.setLayoutProperty('smg-3d-buildings', 'visibility', on ? 'visible' : 'none');
    }
    this.map.easeTo({ pitch: on ? 42 : 0, bearing: on ? -8 : 0, duration: 700 });
  }

  setHeatmapVisible(on) {
    this.showHeatmap = on;
    if (this.map?.getLayer('smg-heatmap-layer')) {
      this.map.setLayoutProperty('smg-heatmap-layer', 'visibility', on ? 'visible' : 'none');
    }
  }

  setWindVisible(on) {
    this.showWind = on;
    if (!on) this.wctx.clearRect(0, 0, this.ww, this.wh);
    else if (this.reduced) this.drawStaticWind();
  }

  flyPreset(key) {
    const p = VIEW_PRESETS[key];
    if (!p || !this.map) return;
    // 返回澳門預設區域時恢復澳門地圖縮放下限與邊界（若用戶定位不在澳門外，維持邊界保護）
    if (!this.userLoc || this.isNearMacau(this.userLoc.lon, this.userLoc.lat)) {
      this.map.setMinZoom(10.2);
      this.map.setMaxBounds(MACAU_MAX_BOUNDS);
    }
    if (p.bounds) {
      this.map.fitBounds(p.bounds, {
        padding: { top: 54, bottom: 60, left: 60, right: 64 },
        pitch: this.is3D ? p.pitch : 0,
        bearing: this.is3D ? p.bearing : 0,
        duration: 850,
      });
      return;
    }
    this.map.flyTo({
      center: p.center,
      zoom: p.zoom,
      pitch: this.is3D ? p.pitch : 0,
      bearing: this.is3D ? p.bearing : 0,
      duration: 900,
    });
  }

  focusStation(code, { notify = false, fly = true } = {}) {
    if (!code || code === 'brief') {
      this.activeDashboardStation = 'brief';
      this.selectedCode = 'TG';
      this.syncMarkers();
      this.renderDetail('TG');
      if (fly) this.flyPreset('all');
      return;
    }
    const c = STATION_COORDS[code];
    if (!c) return;
    this.selectedCode = code;
    if (c.kind === 'weather' && notify) {
      this.activeDashboardStation = code;
      this.onSelectStation?.(code);
    }
    this.syncMarkers();
    this.renderDetail(code);
    if (fly && this.map) {
      this.map.flyTo({
        center: [c.lon, c.lat],
        zoom: Math.max(this.map.getZoom(), 13.5),
        pitch: this.is3D ? 46 : 0,
        duration: 850,
      });
    }
  }
}
