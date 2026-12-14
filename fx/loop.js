// The loop: trades drip fees into the chip, the chip pulses, credits fly out to holders.
// Drawn in code, no numbers, no data. Pauses off screen; a still frame for reduced motion.
export function loop(canvas, chipSrc) {
  const ctx = canvas.getContext('2d');
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const C = { ink: '#0B1B33', ink3: '#8796AA', line: '#DCE6F0', sky: '#5BB6F5', skyl: '#CFE8FB', core: '#FF7A1A', corel: '#FFE2CC', red: '#F25F5C' };
  const chip = new Image(); chip.src = chipSrc;
  let W = 0, H = 0, dpr = 1, vert = false, G = {}, t0 = performance.now(), on = false, raf = 0;
  const rnd = (a, b) => a + Math.random() * (b - a);
  let seed = 7; const srnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  // a fixed, made-up chart shape (no axis, no values): just a feel of trading
  const candles = []; { let p = .55; for (let i = 0; i < 26; i++) { const o = p; p = Math.min(.85, Math.max(.2, p + (srnd() - .46) * .16)); candles.push({ o, c: p, h: Math.max(o, p) + srnd() * .06, l: Math.min(o, p) - srnd() * .06 }); } }
  const holders = []; for (let i = 0; i < 46; i++) holders.push({ r: Math.pow(srnd(), 2.2) * .9 + .25, fx: srnd(), fy: srnd(), glow: 0 });
  const coins = [], sparks = []; let pulse = 0, lastCoin = 0;

  function layout() {
    const b = canvas.getBoundingClientRect(); dpr = Math.min(2, devicePixelRatio || 1);
    W = b.width; H = b.height; canvas.width = W * dpr; canvas.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    vert = W < 700;
    if (!vert) {
      const cs = Math.min(H * .62, W * .2);
      G = { chart: { x: W * .04, y: H * .2, w: W * .26, h: H * .6 }, chip: { x: W * .5, y: H * .5, s: cs }, field: { x: W * .7, y: H * .14, w: W * .26, h: H * .72 } };
    } else {
      const cs = Math.min(W * .5, H * .25);
      G = { chart: { x: W * .1, y: H * .06, w: W * .8, h: H * .2 }, chip: { x: W * .5, y: H * .46, s: cs }, field: { x: W * .08, y: H * .66, w: W * .84, h: H * .3 } };
    }
    // place holders in the field without overlaps (simple relax)
    const f = G.field, base = Math.min(f.w, f.h) * (vert ? .075 : .085);
    holders.forEach(h => { h.R = base * h.r; h.x = f.x + h.R + h.fx * (f.w - 2 * h.R); h.y = f.y + h.R + h.fy * (f.h - 2 * h.R); });
    for (let k = 0; k < 60; k++) for (let i = 0; i < holders.length; i++) for (let j = i + 1; j < holders.length; j++) {
      const a = holders[i], c = holders[j], dx = c.x - a.x, dy = c.y - a.y, d = Math.hypot(dx, dy) || 1, m = a.R + c.R + 6;
      if (d < m) { const p = (m - d) / 2 / d; a.x -= dx * p; a.y -= dy * p; c.x += dx * p; c.y += dy * p; }
      [a, c].forEach(h => { h.x = Math.min(f.x + f.w - h.R, Math.max(f.x + h.R, h.x)); h.y = Math.min(f.y + f.h - h.R, Math.max(f.y + h.R, h.y)); });
    }
  }
  const cubic = (p0, p1, p2, p3, t) => { const u = 1 - t; return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3; };
  function candleX(i) { const c = G.chart; return c.x + (i + .5) * c.w / candles.length; }
  function candleY(v) { const c = G.chart; return c.y + c.h * (1 - v); }
  function spawnCoin() {
    const i = candles.length - 1 - Math.floor(rnd(0, 6)), cd = candles[i], x = candleX(i), y = candleY(cd.h) - 6;
    const ch = G.chip; coins.push({ x0: x, y0: y, x3: ch.x, y3: ch.y, t: 0, sp: rnd(.006, .009) * (vert ? 1.2 : 1) });
  }
  function spawnSparks() {
    const n = 7 + Math.floor(rnd(0, 5));
    for (let k = 0; k < n; k++) { const h = holders[Math.floor(Math.pow(Math.random(), .7) * holders.length)]; sparks.push({ h, t: 0, sp: rnd(.007, .012), bend: rnd(-1, 1) }); }
  }
  function draw(now) {
    const T = (now - t0) / 1000; ctx.clearRect(0, 0, W, H);
    // rails: chart → chip → field
    const ch = G.chip, f = G.field, c = G.chart;
    ctx.save(); ctx.setLineDash([2, 7]); ctx.lineWidth = 1.5; ctx.strokeStyle = C.line; ctx.beginPath();
    if (!vert) { ctx.moveTo(c.x + c.w + 12, ch.y); ctx.lineTo(ch.x - ch.s * .55, ch.y); ctx.moveTo(ch.x + ch.s * .55, ch.y); ctx.lineTo(f.x - 12, ch.y); }
    else { ctx.moveTo(ch.x, c.y + c.h + 10); ctx.lineTo(ch.x, ch.y - ch.s * .55); ctx.moveTo(ch.x, ch.y + ch.s * .55); ctx.lineTo(ch.x, f.y - 10); }
    ctx.stroke(); ctx.restore();
    // chart
    const cw = c.w / candles.length * .56;
    candles.forEach((cd, i) => {
      const x = candleX(i), up = cd.c >= cd.o, live = i === candles.length - 1;
      ctx.strokeStyle = ctx.fillStyle = up ? C.ink : C.ink3;
      ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x, candleY(cd.h)); ctx.lineTo(x, candleY(cd.l)); ctx.stroke();
      let top = candleY(Math.max(cd.o, cd.c)), bot = candleY(Math.min(cd.o, cd.c));
      if (live && !RM) { const w = Math.sin(T * 2.3) * .02; top = candleY(Math.max(cd.o, cd.c + w)); bot = candleY(Math.min(cd.o, cd.c + w)); }
      const hh = Math.max(2, bot - top); ctx.beginPath(); ctx.roundRect(x - cw / 2, top, cw, hh, 2); up ? ctx.fill() : (ctx.lineWidth = 1.5, ctx.stroke());
    });
    // coins on their way
    for (let i = coins.length - 1; i >= 0; i--) {
      const k = coins[i]; k.t += RM ? 0 : k.sp; const e = k.t < 1 ? 1 - Math.pow(1 - k.t, 2) : 1;
      const mx = vert ? k.x0 : (k.x0 + k.x3) / 2, x1 = vert ? k.x0 : mx, y1 = vert ? (k.y0 + k.y3) / 2 : k.y0 - H * .18, x2 = vert ? k.x3 : mx, y2 = vert ? (k.y0 + k.y3) / 2 : k.y3;
      const x = cubic(k.x0, x1, x2, k.x3, e), y = cubic(k.y0, y1, y2, k.y3, e), r = 7 * (1 - e * .4);
      ctx.fillStyle = C.core; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.beginPath(); ctx.arc(x - r * .3, y - r * .3, r * .35, 0, 7); ctx.fill();
      if (k.t >= 1) { coins.splice(i, 1); pulse = 1; spawnSparks(); }
    }
    // chip, with a pulse in its core when a coin lands
    const s = ch.s * (1 + pulse * .04) * (RM ? 1 : 1 + Math.sin(T * 1.6) * .012);
    const g = ctx.createRadialGradient(ch.x, ch.y, 0, ch.x, ch.y, s * .9); g.addColorStop(0, `rgba(255,122,26,${.16 + pulse * .3})`); g.addColorStop(1, 'rgba(255,122,26,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(ch.x, ch.y, s * .9, 0, 7); ctx.fill();
    if (chip.complete && chip.naturalWidth) ctx.drawImage(chip, ch.x - s / 2, ch.y - s / 2 - (RM ? 0 : Math.sin(T * 1.6) * 4), s, s * chip.naturalHeight / chip.naturalWidth);
    pulse *= .93;
    // credits flying out
    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i]; p.t += RM ? 0 : p.sp; const e = Math.min(1, p.t), h = p.h;
      const x0 = ch.x + (vert ? 0 : ch.s * .3), y0 = ch.y + (vert ? ch.s * .3 : 0);
      const x1 = vert ? x0 + p.bend * W * .3 : (x0 + h.x) / 2, y1 = vert ? (y0 + h.y) / 2 : y0 + p.bend * H * .3;
      const x = (1 - e) * (1 - e) * x0 + 2 * (1 - e) * e * x1 + e * e * h.x, y = (1 - e) * (1 - e) * y0 + 2 * (1 - e) * e * y1 + e * e * h.y;
      ctx.fillStyle = C.sky; ctx.beginPath(); ctx.arc(x, y, 3.2, 0, 7); ctx.fill();
      if (p.t >= 1) { sparks.splice(i, 1); h.glow = 1; }
    }
    // holders: bigger bag, bigger circle; each lights up when credits land
    holders.forEach(h => {
      ctx.fillStyle = h.glow > .02 ? `rgba(91,182,245,${.18 + h.glow * .55})` : C.skyl;
      ctx.beginPath(); ctx.arc(h.x, h.y, h.R, 0, 7); ctx.fill();
      if (h.glow > .02) { ctx.strokeStyle = `rgba(91,182,245,${h.glow})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(h.x, h.y, h.R + 4 * (1 - h.glow) + 2, 0, 7); ctx.stroke(); }
      h.glow *= .965;
    });
    if (!RM && now - lastCoin > 520) { lastCoin = now; spawnCoin(); }
  }
  function frame(now) { draw(now); if (on) raf = requestAnimationFrame(frame); }
  function still() { for (let i = 0; i < 3; i++) spawnCoin(); coins.forEach((k, i) => k.t = .25 + i * .25); for (let i = 0; i < 3; i++) spawnSparks(); sparks.forEach((p, i) => p.t = (i % 7) / 8); holders.forEach((h, i) => h.glow = i % 4 === 0 ? .8 : 0); draw(performance.now()); }
  layout(); addEventListener('resize', () => { layout(); if (RM) still(); });
  chip.onload = () => { if (RM) still(); };
  if (RM) { still(); return; }
  new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting && !on) { on = true; raf = requestAnimationFrame(frame); } else if (!e.isIntersecting) { on = false; cancelAnimationFrame(raf); } }), { rootMargin: '120px' }).observe(canvas);
}
