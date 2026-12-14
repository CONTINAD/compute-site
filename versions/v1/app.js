/* Compute preview site. One shared WebGL "denoiser" paints every image out of noise. */
(() => {
const CA = '';                       // set at launch
const PUMP = CA ? 'https://pump.fun/coin/' + CA : '';
const FEE = 0.003;                   // creator fee assumption
const PRICE = { img: 0.04, vid: 0.30, chat: 0.01 }; // $ per image / video second / chat message
const CREDIT = 0.01;                 // 1 credit = $0.01
const IMG = n => '../../assets/img/' + n + '.jpg';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const fmt = (n, d = 0) => n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const usd = (n, d = 0) => '$' + fmt(n, d);
const short = n => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M' : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'K' : fmt(n);
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/* ---------- toast + CA ---------- */
const toast = $('.toast'); let tt;
const say = m => { toast.textContent = m; toast.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => toast.classList.remove('on'), 2400); };
$$('[data-ca]').forEach(b => b.addEventListener('click', async () => {
  if (!CA) return say('No contract yet. The CA goes up here at launch.');
  try { await navigator.clipboard.writeText(CA); say('CA copied.'); } catch { say(CA); }
}));
$$('[data-buy]').forEach(a => { if (PUMP) { a.href = PUMP; a.target = '_blank'; a.rel = 'noopener'; } else a.addEventListener('click', e => { e.preventDefault(); say('Not live yet. Buying opens at launch.'); }); });
if (CA) $$('[data-ca-v]').forEach(e => e.textContent = CA.slice(0, 6) + '…' + CA.slice(-6));

/* ---------- shared denoiser ---------- */
const DN = (() => {
  const c = document.createElement('canvas');
  const gl = c.getContext('webgl', { premultipliedAlpha: false, preserveDrawingBuffer: true });
  if (!gl) return null;
  const vs = `attribute vec2 p;varying vec2 v;void main(){v=p*.5+.5;v.y=1.-v.y;gl_Position=vec4(p,0,1);}`;
  const fs = `precision highp float;varying vec2 v;uniform sampler2D tex;uniform float t,time;uniform vec2 res;
  float h(vec2 p){p=fract(p*vec2(443.897,441.423));p+=dot(p,p.yx+19.19);return fract((p.x+p.y)*p.x);}
  void main(){
    float k=1.-t;
    vec3 c=texture2D(tex,v,k*k*10.).rgb;
    float sz=1.+k*k*3.;
    vec2 px=floor(v*res/sz);
    float fr=floor(time*18.);
    vec3 n=vec3(h(px+fr*1.31),h(px+fr*2.17+5.3),h(px+fr*.73+9.1))-.5;
    float g=h(px*1.7+fr*.37)+h(px*2.3-fr*.71)-1.;
    float a=pow(k,1.15);
    vec3 col=c+n*a*1.05+g*a*.45;
    gl_FragColor=vec4(clamp(col,0.,1.),1.);
  }`;
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; };
  const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(pr); gl.useProgram(pr);
  const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = { t: gl.getUniformLocation(pr, 't'), time: gl.getUniformLocation(pr, 'time'), res: gl.getUniformLocation(pr, 'res') };
  const cache = new Map();
  function tex(src, aspect) {
    const key = (src.src || src.dataset?.key || 'c') + '|' + aspect.toFixed(3);
    if (cache.has(key)) return cache.get(key);
    const S = 1024, pot = document.createElement('canvas'); pot.width = pot.height = S;
    const x = pot.getContext('2d'); const iw = src.naturalWidth || src.width, ih = src.naturalHeight || src.height;
    let sw = iw, sh2 = iw / aspect; if (sh2 > ih) { sh2 = ih; sw = ih * aspect; }
    x.drawImage(src, (iw - sw) / 2, (ih - sh2) / 2, sw, sh2, 0, 0, S, S);
    const tx = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tx);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, pot);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    cache.set(key, tx); return tx;
  }
  // paint src into target 2D canvas at denoise level t
  return function paint(target, src, t, time) {
    const r = target.getBoundingClientRect(); if (!r.width) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
    if (target.width !== W || target.height !== H) { target.width = W; target.height = H; }
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    gl.viewport(0, 0, W, H);
    gl.bindTexture(gl.TEXTURE_2D, tex(src, W / H));
    gl.uniform1f(U.t, t); gl.uniform1f(U.time, time); gl.uniform2f(U.res, W / dpr, H / dpr);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    target.getContext('2d').drawImage(c, 0, 0);
  };
})();
const load = src => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = src; });

/* one-shot denoise reveal: 30 visible steps */
function reveal(canvas, src, dur = 2200) {
  if (!DN || !src) return;
  if (RM) { DN(canvas, src, 1, 0); return; }
  const t0 = performance.now();
  const f = now => {
    const p = Math.min(1, (now - t0) / dur);
    const step = Math.floor(p * 30) / 30;
    DN(canvas, src, 1 - Math.pow(1 - step, 1.6), now / 1000);
    if (p < 1) requestAnimationFrame(f);
  };
  requestAnimationFrame(f);
}

/* ---------- hero studio loop ---------- */
const JOBS = [
  ['out-hummingbird', 'a hummingbird made of clear glass drinking from a glowing orange orchid, macro'],
  ['out-fox', 'claymation fox astronaut in a tiny orange spacesuit on a cardboard moon'],
  ['out-serverroom', 'abandoned server room overgrown with moss, morning light, orange status lights'],
  ['out-pool', 'astronaut floating in a swimming pool, 1970s polaroid, faded colours'],
  ['out-ramen', 'miniature ramen shop at night in the rain, tilt-shift photo'],
  ['out-lighthouse', 'brutalist lighthouse in thick sea fog at dawn, 35mm film'],
];
(async function studio() {
  const cv = $('[data-denoise-hero]'); if (!cv) return;
  const imgs = await Promise.all(JOBS.map(j => load(IMG(j[0]))));
  const P = $('[data-prompt]'), S = $('[data-step]'), D = $('[data-done]'), C = $('[data-credits]'), B = $('[data-wbar]');
  const ALLOW = 11250; let credits = 8404;
  const setCred = () => { C.textContent = fmt(credits); B.style.width = (credits / ALLOW * 100).toFixed(1) + '%'; };
  setCred();
  let i = 0, phase = 'type', t0 = performance.now(), typed = 0, level = 0, visible = true;
  new IntersectionObserver(e => visible = e[0].isIntersecting).observe(cv);
  const frame = now => {
    requestAnimationFrame(frame);
    if (!visible || !DN) return;
    const [, prompt] = JOBS[i], img = imgs[i]; const el = now - t0;
    if (phase === 'type') {
      const n = Math.min(prompt.length, Math.floor(el / 26));
      if (n !== typed) { typed = n; P.textContent = prompt.slice(0, n); }
      level = 0; S.textContent = 'step 00';
      if (n >= prompt.length && el > prompt.length * 26 + 350) { phase = 'gen'; t0 = now; }
    } else if (phase === 'gen') {
      const p = Math.min(1, el / 3100), st = Math.floor(p * 30);
      level = 1 - Math.pow(1 - st / 30, 1.6);
      S.textContent = 'step ' + String(st).padStart(2, '0');
      if (p >= 1) { phase = 'hold'; t0 = now; D.classList.add('on'); credits -= 4; setCred(); }
    } else if (phase === 'hold') {
      level = 1;
      if (el > 3600) { phase = 'out'; t0 = now; D.classList.remove('on'); }
    } else if (phase === 'out') {
      level = Math.max(0, 1 - el / 450);
      if (el > 450) { i = (i + 1) % JOBS.length; phase = 'type'; t0 = now; typed = -1; if (credits < 600) credits = ALLOW; }
    }
    if (img) DN(cv, img, RM ? 1 : level, now / 1000);
  };
  requestAnimationFrame(frame);
})();

/* ---------- engine: simulated day at 40x ---------- */
(function engine() {
  const VOL = 500000, SPEED = 40;
  const tape = $('[data-tape]'), feesEl = $('[data-fees]'), hold = $('[data-holders]');
  if (!tape) return;
  const now = new Date(); let simSec = now.getHours() * 3600 + now.getMinutes() * 60;
  let fees = VOL * FEE * simSec / 86400;
  const MIX = { img: .61, vid: .24, chat: .15 };
  const HOLD = [['9vRt…Kc2a', 3.12], ['DqP8…m1Lz', 2.40], ['4hNe…Yw7s', 1.86], ['Bx3u…pQ0d', 1.15], ['7xKq…9fQe', 0.25, 1], ['Gm2w…Ta5k', 0.19]];
  hold.innerHTML = HOLD.map(([a, s, y]) => `<li class="${y ? 'you' : ''}"><span class="a">${y ? 'you · ' : ''}${a}</span><span class="v" data-h="${s}"></span></li>`).join('');
  const rows = $$('li', hold);
  // spark: fees per sim hour
  const hours = new Array(24).fill(0).map((_, h) => h < now.getHours() ? VOL * FEE / 24 * (.6 + rnd() * .8) : 0);
  const spark = $('[data-spark]');
  const drawSpark = () => {
    const r = spark.getBoundingClientRect(), d = Math.min(devicePixelRatio, 2); spark.width = r.width * d; spark.height = r.height * d;
    const x = spark.getContext('2d'), mx = Math.max(...hours, 1), w = spark.width / 24;
    hours.forEach((v, h) => { x.fillStyle = h === Math.floor(simSec / 3600) % 24 ? '#FF4A1C' : 'rgba(236,233,226,.22)'; const hh = v / mx * spark.height * .92; x.fillRect(h * w + 1, spark.height - hh, w - 3, hh); });
  };
  const paint = () => {
    feesEl.textContent = usd(fees, 2);
    for (const k of ['img', 'vid', 'chat']) {
      const n = fees * MIX[k] / PRICE[k];
      $(`[data-pool-${k}]`).textContent = fmt(n);
      $(`[data-pbar-${k}]`).style.width = MIX[k] * 100 / .61 * .92 + '%';
    }
    rows.forEach(li => { const s = +$('.v', li).dataset.h; $('.v', li).textContent = s + '% · ' + fmt(fees * s / 100 / CREDIT) + ' cr'; });
    drawSpark();
  };
  paint();
  // flow canvas
  const pipe = $('.pipe'), fc = $('.pipe-flow'), nodes = $$('.node', pipe); const dots = [];
  let pts = [];
  const layout = () => {
    const pr = pipe.getBoundingClientRect(), d = Math.min(devicePixelRatio, 2);
    fc.width = pr.width * d; fc.height = pr.height * d;
    pts = nodes.map(n => { const r = n.getBoundingClientRect(); return [(r.left - pr.left + r.width / 2) * d, (r.top - pr.top + r.height * .5) * d]; });
  };
  layout(); addEventListener('resize', () => { layout(); drawSpark(); });
  const along = p => { const seg = p * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(seg)), f = seg - i; return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f]; };
  let visible = false; new IntersectionObserver(e => visible = e[0].isIntersecting).observe(pipe);
  let last = performance.now(), nextTrade = 0;
  const loop = now => {
    requestAnimationFrame(loop);
    const dt = Math.min(.1, (now - last) / 1000); last = now;
    if (!visible) return;
    simSec += dt * SPEED;
    nextTrade -= dt;
    if (nextTrade <= 0) {
      nextTrade = .4 + rnd() * 1.4;
      const buy = rnd() < .56, size = Math.exp(4.6 + (rnd() + rnd() + rnd() - 1.5) * 1.5), fee = size * FEE;
      fees += fee; hours[Math.floor(simSec / 3600) % 24] += fee;
      const li = document.createElement('li');
      li.innerHTML = `<span class="side ${buy ? 'buy' : 'sell'}">${buy ? 'BUY' : 'SELL'}</span><span>${usd(size, size < 100 ? 2 : 0)}</span><span class="fee">+${usd(fee, 3)}</span>`;
      tape.prepend(li); while (tape.children.length > 9) tape.lastChild.remove();
      paint();
      dots.push({ p: 0, v: .22 + rnd() * .1 });
      const w = rows[Math.floor(rnd() * rows.length)]; w.classList.add('ping'); setTimeout(() => w.classList.remove('ping'), 500);
    }
    const x = fc.getContext('2d'); x.clearRect(0, 0, fc.width, fc.height);
    if (pts.length > 1) {
      x.strokeStyle = 'rgba(236,233,226,.16)'; x.lineWidth = 2 * Math.min(devicePixelRatio, 2); x.setLineDash([2, 8]);
      x.beginPath(); pts.forEach((p, i) => i ? x.lineTo(...p) : x.moveTo(...p)); x.stroke(); x.setLineDash([]);
      for (let i = dots.length - 1; i >= 0; i--) {
        const d = dots[i]; d.p += d.v * dt; if (d.p >= 1) { dots.splice(i, 1); continue; }
        const [px, py] = along(d.p); x.fillStyle = '#FF4A1C'; x.shadowColor = '#FF4A1C'; x.shadowBlur = 14;
        x.beginPath(); x.arc(px, py, 4 * Math.min(devicePixelRatio, 2), 0, 7); x.fill(); x.shadowBlur = 0;
      }
    }
  };
  requestAnimationFrame(loop);
})();

/* ---------- bag calculator ---------- */
(async function bag() {
  const bagIn = $('[data-bag]'), volIn = $('[data-vol]'); if (!bagIn) return;
  const thumbs = ['out-hummingbird', 'out-fox', 'out-lighthouse', 'out-ramen', 'out-cat', 'out-sneaker', 'out-pool', 'out-serverroom'];
  const tiles = $('[data-tiles]'), bubbles = $('[data-bubbles]');
  tiles.innerHTML = '<i></i>'.repeat(250); bubbles.innerHTML = '<i></i>'.repeat(120);
  const T = $$('i', tiles), Bb = $$('i', bubbles);
  T.forEach((t, k) => t.dataset.bg = `url(${IMG(thumbs[(k * 7 + (k >> 3)) % thumbs.length])})`);
  $('[data-film]').style.setProperty('--film', `url(${IMG('out-desert')})`);
  const logmap = (v, a, b) => a * Math.pow(b / a, v / 1000);
  const nice = x => { const s = [1, 2, 5]; let m = 1; for (;;) { for (const k of s) if (k * m >= x) return k * m; m *= 10; } };
  const upd = () => {
    const pct = logmap(+bagIn.value, 0.01, 2), vol = logmap(+volIn.value, 50000, 5000000);
    bagIn.style.setProperty('--p', bagIn.value / 10 + '%'); volIn.style.setProperty('--p', volIn.value / 10 + '%');
    const month = vol * FEE * 30 * pct / 100;
    $('[data-bag-pct]').textContent = (pct < .1 ? pct.toFixed(3) : pct.toFixed(2)) + '%';
    $('[data-bag-tok]').textContent = short(pct / 100 * 1e9) + ' $COMPUTE of 1B';
    $('[data-vol-v]').textContent = '$' + short(vol);
    $('[data-month]').textContent = usd(month, month < 10 ? 2 : 0);
    const plans = month / 20;
    $('[data-cmp]').textContent = plans >= 1.5 ? `Covers ${fmt(Math.floor(plans))} pro AI plans at $20 a month.` : plans >= 1 ? 'Covers a $20 a month pro AI plan.' : `Covers ${Math.round(plans * 100)}% of a $20 a month AI plan.`;
    const ni = month / PRICE.img, nv = month / PRICE.vid / 60, nc = month / PRICE.chat;
    $('[data-n-img]').textContent = fmt(Math.floor(ni)); $('[data-n-vid]').textContent = nv < 10 ? nv.toFixed(1) : fmt(Math.round(nv)); $('[data-n-chat]').textContent = fmt(Math.floor(nc));
    const per = Math.max(1, nice(ni / 250)), on = Math.min(250, Math.round(ni / per));
    T.forEach((t, k) => { if (k < on) { t.style.backgroundImage = t.dataset.bg; t.style.opacity = 1; } else { t.style.backgroundImage = 'none'; t.style.opacity = .5; } });
    tiles.title = `1 tile = ${per} image${per > 1 ? 's' : ''}`;
    $('[data-film]').style.width = Math.min(100, nv / 60 * 100) + '%';
    const perc = Math.max(1, nice(nc / 120)), onc = Math.min(120, Math.round(nc / perc));
    Bb.forEach((b, k) => b.classList.toggle('on', k < onc));
  };
  bagIn.addEventListener('input', upd); volIn.addEventListener('input', upd); upd();
})();

/* ---------- tools tabs + gallery reveals ---------- */
(function tools() {
  const rowsT = $$('[data-tab]'), panes = $$('[data-pane]');
  const srcs = {};
  const show = async cv => {
    if (cv.dataset.done) return; cv.dataset.done = 1;
    const src = srcs[cv.dataset.dn] ||= await load(IMG(cv.dataset.dn));
    reveal(cv, src, 1800 + Math.random() * 900);
  };
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting && e.target.offsetParent) { show(e.target); io.unobserve(e.target); } }), { threshold: .35 });
  $$('[data-dn]').forEach(c => io.observe(c));
  rowsT.forEach(r => r.addEventListener('click', () => {
    rowsT.forEach(x => x.classList.toggle('on', x === r));
    panes.forEach(p => { const on = p.dataset.pane === r.dataset.tab; p.classList.toggle('on', on); if (on) $$('[data-dn]', p).forEach(c => { io.unobserve(c); show(c); }); });
  }));
})();

/* ---------- footer wordmark out of noise ---------- */
(async function wordmark() {
  const cv = $('[data-wordmark]'); if (!cv || !DN) return;
  await document.fonts.load('900 200px Archivo').catch(() => {});
  const src = document.createElement('canvas'); src.width = 2100; src.height = 500; src.dataset.key = 'wordmark';
  const x = src.getContext('2d'); x.fillStyle = '#0F0F0D'; x.fillRect(0, 0, 2100, 500);
  try { x.fontStretch = 'expanded'; } catch {}
  x.font = '900 330px Archivo'; x.fillStyle = '#ECE9E2'; x.textBaseline = 'middle'; x.textAlign = 'center';
  const w = x.measureText('COMPUTE').width; const sc = Math.min(1, 1960 / w);
  x.save(); x.translate(1050, 262); x.scale(sc, 1); x.fillText('COMPUTE', 0, 0); x.restore();
  x.fillStyle = '#FF4A1C'; x.beginPath(); x.arc(2050, 60, 14, 0, 7); x.fill();
  let done = false;
  new IntersectionObserver(e => { if (e[0].isIntersecting && !done) { done = true; reveal(cv, src, 2600); } }, { threshold: .4 }).observe(cv);
  addEventListener('resize', () => done && DN(cv, src, 1, 0));
})();
})();
