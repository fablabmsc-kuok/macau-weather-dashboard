// 全螢幕動態背景：太陽 / 月亮 / 星空 / 雲 / 雨 / 霧 / 閃電 + 未來感網格
import { hexA } from './theme.js';

const rand = (a, b) => a + Math.random() * (b - a);
const TAU = Math.PI * 2;

export class Scene {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.cfg = { phase: 'day', kind: 'cloudy', intensity: 0, sun: 0.5, windDeg: 90, accent: '#7ff3ff' };
    this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.stars = []; this.clouds = []; this.drops = []; this.fogs = [];
    this.flash = 0; this.bolt = null; this.nextBolt = performance.now() + 1500;
    this.shoot = null; this.nextShoot = performance.now() + 5000;
    this.gridOffset = 0; this.running = false; this.last = 0;
    this.tick = this.tick.bind(this);
    addEventListener('resize', () => { clearTimeout(this._rt); this._rt = setTimeout(() => this.resize(), 150); });
    document.addEventListener('visibilitychange', () => this.start());
    this.resize();
    this.start();
  }

  start() {
    if (this.reduced) { this.draw(0, performance.now()); return; }
    if (this.running || document.hidden) return;
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame(this.tick);
  }

  tick(ts) {
    if (document.hidden) { this.running = false; return; }
    const dt = Math.min(3, (ts - this.last) / 16.67);
    this.last = ts;
    this.draw(dt, ts);
    requestAnimationFrame(this.tick);
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = innerWidth; this.h = innerHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.build();
    if (this.reduced) this.draw(0, performance.now());
  }

  set(cfg) {
    const p = this.cfg;
    this.cfg = { ...p, ...cfg };
    const c = this.cfg;
    if (p.phase !== c.phase || p.kind !== c.kind || p.intensity !== c.intensity || p.windDeg !== c.windDeg) this.build();
    if (this.reduced) this.draw(0, performance.now());
  }

  windSign() {
    const d = this.cfg.windDeg;
    if (d == null) return 1;
    const s = -Math.sin((d * Math.PI) / 180);
    return Math.sign(s || 1) * Math.max(0.4, Math.abs(s));
  }

  build() {
    const { phase, kind, intensity } = this.cfg;
    const { w, h } = this;
    const area = (w * h) / (1440 * 900);

    const starK = { clear: 1, partly: 0.6, cloudy: 0.25, fog: 0.12 }[kind] ?? 0;
    const phaseK = phase === 'night' ? 1 : phase === 'dawn' || phase === 'dusk' ? 0.22 : 0;
    this.stars = Array.from({ length: Math.round(240 * starK * phaseK * area) }, () => ({
      x: Math.random() * w, y: Math.random() * h * 0.72, r: Math.random() * 1.3 + 0.2,
      p: Math.random() * TAU, s: rand(0.0008, 0.003),
    }));

    const nClouds = { clear: 1, partly: 5, cloudy: 9, overcast: 13, fog: 4, rain: 11, thunder: 13 }[kind] ?? 6;
    const tone = this.cloudTone();
    this.clouds = Array.from({ length: Math.round(nClouds * Math.max(0.6, Math.sqrt(area))) }, () => this.makeCloud(tone));

    const nDrops = kind === 'rain' ? ([70, 120, 230, 400][intensity] ?? 160) : kind === 'thunder' ? 400 : 0;
    this.drops = Array.from({ length: Math.round(nDrops * Math.sqrt(area)) }, () => ({
      x: rand(-60, w + 60), y: rand(-h, h), len: rand(10, 24), v: rand(9, 17),
    }));

    if (kind === 'fog') {
      this.fogs = Array.from({ length: 7 }, (_, i) => ({ y: h * (0.3 + i * 0.1), x: Math.random() * w, r: rand(w * 0.35, w * 0.6), a: rand(0.1, 0.2), v: rand(0.1, 0.35) * (Math.random() < 0.5 ? -1 : 1) }));
    } else if (kind === 'rain' || kind === 'overcast' || kind === 'thunder') {
      this.fogs = Array.from({ length: 3 }, (_, i) => ({ y: h * (0.55 + i * 0.15), x: Math.random() * w, r: w * 0.5, a: 0.06, v: 0.15 }));
    } else this.fogs = [];
  }

  cloudTone() {
    const { phase, kind } = this.cfg;
    const dark = ['rain', 'thunder', 'overcast'].includes(kind);
    if (phase === 'night') return dark ? [58, 64, 84, 0.55] : [92, 102, 140, 0.42];
    if (phase === 'dawn' || phase === 'dusk') return dark ? [110, 98, 120, 0.55] : [255, 196, 205, 0.42];
    if (kind === 'fog') return [232, 236, 242, 0.42];
    return dark ? [122, 132, 150, 0.6] : [255, 255, 255, 0.5];
  }

  makeCloud([r, g, b, a]) {
    const { w, h } = this;
    const cw = Math.round(rand(220, 480)), chh = Math.round(cw * 0.42);
    const off = document.createElement('canvas');
    off.width = cw; off.height = chh;
    const c = off.getContext('2d');
    const puffs = 7 + ((Math.random() * 5) | 0);
    for (let i = 0; i < puffs; i++) {
      const px = rand(cw * 0.18, cw * 0.82), py = rand(chh * 0.45, chh * 0.7), pr = rand(chh * 0.22, chh * 0.42);
      const grd = c.createRadialGradient(px, py, 0, px, py, pr);
      grd.addColorStop(0, `rgba(${r},${g},${b},${a})`);
      grd.addColorStop(1, `rgba(${r},${g},${b},0)`);
      c.fillStyle = grd;
      c.beginPath(); c.arc(px, py, pr, 0, TAU); c.fill();
    }
    return { img: off, cw, x: rand(-cw, w), y: rand(-chh * 0.3, h * 0.45), v: rand(0.08, 0.35) * this.windSign() };
  }

  draw(dt, ts) {
    const { ctx, w, h } = this;
    const { phase, kind } = this.cfg;
    ctx.clearRect(0, 0, w, h);
    const clearish = !['rain', 'thunder', 'overcast'].includes(kind);
    const dim = kind === 'cloudy' || kind === 'fog' ? 0.5 : 1;
    if (phase !== 'night') this.drawSun(clearish ? dim : 0.16, ts);
    else if (clearish) this.drawMoon(dim, ts);
    this.drawStars(ts);
    if (phase === 'night' && (kind === 'clear' || kind === 'partly')) this.drawShootingStar(ts, dt);
    this.drawGrid(dt);
    this.drawClouds(dt);
    this.drawFog(dt);
    this.drawRain(dt);
    if (kind === 'thunder') this.drawLightning(ts, dt);
  }

  hudRing(x, y, r, alpha, ts) {
    const { ctx } = this;
    ctx.save();
    ctx.strokeStyle = hexA(this.cfg.accent, 0.35 * alpha);
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 9]);
    ctx.lineDashOffset = -ts * 0.01;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
    ctx.setLineDash([40, 30]);
    ctx.lineDashOffset = ts * 0.006;
    ctx.beginPath(); ctx.arc(x, y, r + 12, 0, TAU); ctx.stroke();
    ctx.restore();
  }

  drawSun(alpha, ts) {
    const { ctx, w, h } = this;
    const p = Math.max(-0.05, Math.min(1.05, this.cfg.sun ?? 0.5));
    const x = w * (0.08 + 0.84 * p);
    const y = h * 0.66 - Math.sin(Math.max(0, Math.min(1, p)) * Math.PI) * h * 0.5;
    const warm = this.cfg.phase !== 'day';
    const R = Math.max(w, h) * 0.42;
    const g = ctx.createRadialGradient(x, y, 0, x, y, R);
    g.addColorStop(0, warm ? `rgba(255,190,130,${0.55 * alpha})` : `rgba(255,248,220,${0.6 * alpha})`);
    g.addColorStop(0.12, warm ? `rgba(255,140,100,${0.25 * alpha})` : `rgba(255,240,200,${0.2 * alpha})`);
    g.addColorStop(1, 'rgba(255,200,150,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, 34, 0, TAU);
    ctx.fillStyle = warm ? `rgba(255,205,150,${0.95 * alpha})` : `rgba(255,250,228,${0.95 * alpha})`;
    ctx.shadowColor = warm ? 'rgba(255,140,80,.9)' : 'rgba(255,240,180,.9)';
    ctx.shadowBlur = 50;
    ctx.fill();
    ctx.restore();
    if (alpha > 0.3) this.hudRing(x, y, 62, alpha, ts);
  }

  drawMoon(alpha, ts) {
    const { ctx, w, h } = this;
    const x = w * 0.82, y = h * 0.17;
    const g = ctx.createRadialGradient(x, y, 0, x, y, 260);
    g.addColorStop(0, `rgba(190,190,255,${0.28 * alpha})`);
    g.addColorStop(1, 'rgba(120,120,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, 26, 0, TAU);
    ctx.fillStyle = `rgba(236,236,255,${0.95 * alpha})`;
    ctx.shadowColor = 'rgba(180,180,255,.9)'; ctx.shadowBlur = 30;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = `rgba(180,180,220,${0.35 * alpha})`;
    [[-8, -6, 5], [7, 4, 6], [-3, 10, 3.5], [10, -10, 3]].forEach(([dx, dy, r]) => { ctx.beginPath(); ctx.arc(x + dx, y + dy, r, 0, TAU); ctx.fill(); });
    ctx.restore();
    this.hudRing(x, y, 50, alpha, ts);
  }

  drawStars(ts) {
    const { ctx } = this;
    for (const s of this.stars) {
      const a = 0.3 + 0.7 * Math.abs(Math.sin(ts * s.s + s.p));
      ctx.fillStyle = `rgba(255,255,255,${a})`;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, TAU); ctx.fill();
    }
  }

  drawShootingStar(ts, dt) {
    const { ctx, w, h } = this;
    if (!this.shoot && ts > this.nextShoot) {
      this.shoot = { x: rand(w * 0.1, w * 0.6), y: rand(0, h * 0.25), vx: 11, vy: 4, life: 1 };
      this.nextShoot = ts + rand(6000, 14000);
    }
    const s = this.shoot;
    if (!s) return;
    s.x += s.vx * dt; s.y += s.vy * dt; s.life -= 0.022 * dt;
    const g = ctx.createLinearGradient(s.x, s.y, s.x - s.vx * 12, s.y - s.vy * 12);
    g.addColorStop(0, `rgba(255,255,255,${Math.max(0, s.life)})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.strokeStyle = g; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.vx * 12, s.y - s.vy * 12); ctx.stroke();
    if (s.life <= 0) this.shoot = null;
  }

  drawGrid(dt) {
    const { ctx, w, h } = this;
    const acc = this.cfg.accent;
    const hz = h * 0.8;
    ctx.save();
    const grad = ctx.createLinearGradient(0, hz, 0, h);
    grad.addColorStop(0, hexA(acc, 0));
    grad.addColorStop(1, hexA(acc, 0.2));
    ctx.strokeStyle = grad;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const vx = w / 2, sp = w / 12;
    for (let i = -24; i <= 24; i++) { ctx.moveTo(vx + i * sp * 0.08, hz); ctx.lineTo(vx + i * sp, h); }
    this.gridOffset = (this.gridOffset + 0.0035 * dt) % 1;
    const N = 14;
    for (let k = 0; k < N; k++) { const t = (k + this.gridOffset) / N; const yy = hz + (h - hz) * t * t; ctx.moveTo(0, yy); ctx.lineTo(w, yy); }
    ctx.stroke();
    const hg = ctx.createLinearGradient(0, 0, w, 0);
    hg.addColorStop(0, hexA(acc, 0)); hg.addColorStop(0.5, hexA(acc, 0.45)); hg.addColorStop(1, hexA(acc, 0));
    ctx.strokeStyle = hg;
    ctx.beginPath(); ctx.moveTo(0, hz); ctx.lineTo(w, hz); ctx.stroke();
    ctx.restore();
  }

  drawClouds(dt) {
    const { ctx, w } = this;
    for (const c of this.clouds) {
      c.x += c.v * dt;
      if (c.v > 0 && c.x > w) c.x = -c.cw;
      if (c.v < 0 && c.x < -c.cw) c.x = w;
      ctx.drawImage(c.img, c.x, c.y);
    }
  }

  drawFog(dt) {
    const { ctx, w } = this;
    const col = this.cfg.phase === 'night' ? '150,160,185' : '225,232,240';
    for (const f of this.fogs) {
      f.x += f.v * dt;
      if (f.x > w + f.r) f.x = -f.r;
      if (f.x < -f.r) f.x = w + f.r;
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.scale(1, 0.22);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, f.r);
      g.addColorStop(0, `rgba(${col},${f.a})`);
      g.addColorStop(1, `rgba(${col},0)`);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, f.r, 0, TAU); ctx.fill();
      ctx.restore();
    }
  }

  drawRain(dt) {
    if (!this.drops.length) return;
    const { ctx, w, h } = this;
    const s = this.windSign() * 0.18;
    ctx.strokeStyle = 'rgba(190,215,255,.38)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (const d of this.drops) {
      d.y += d.v * dt; d.x += d.v * s * dt;
      if (d.y > h) { d.y = rand(-40, -10); d.x = rand(-60, w + 60); }
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(d.x - s * d.len, d.y - d.len);
    }
    ctx.stroke();
  }

  drawLightning(ts, dt) {
    const { ctx, w, h } = this;
    if (ts > this.nextBolt && !this.reduced) {
      this.flash = 1;
      let x = rand(w * 0.15, w * 0.85), y = 0;
      const pts = [[x, y]];
      const end = h * rand(0.35, 0.6);
      while (y < end) { x += rand(-32, 32); y += rand(14, 34); pts.push([x, y]); }
      this.bolt = pts;
      this.nextBolt = ts + rand(2500, 8000);
    }
    if (this.flash < 0.01) return;
    ctx.fillStyle = `rgba(210,215,255,${this.flash * 0.28})`;
    ctx.fillRect(0, 0, w, h);
    if (this.bolt && this.flash > 0.25) {
      ctx.save();
      ctx.strokeStyle = `rgba(240,240,255,${this.flash})`;
      ctx.lineWidth = 2;
      ctx.shadowColor = '#b9a6ff'; ctx.shadowBlur = 24;
      ctx.beginPath();
      this.bolt.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
      ctx.restore();
    }
    this.flash *= Math.pow(0.9, dt);
  }
}
