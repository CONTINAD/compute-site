// Compute v5. One idea: everything on the page resolves out of diffusion noise.
// Built from web-cooker modules: smooth, magnetic, hscroll, stack, odometer, grain + an inline denoiser.
import { smooth } from '../../fx/smooth.js';
import { magnetic } from '../../fx/magnetic.js';
import { hscroll } from '../../fx/hscroll.js';
import { stack } from '../../fx/stack.js';
import { odometer } from '../../fx/odometer.js';
import { grain } from '../../fx/grain.js';

const { gsap, ScrollTrigger, SplitText } = window;
gsap.registerPlugin(ScrollTrigger, SplitText);

const CA = '';                                   // set at launch
const PUMP = CA ? 'https://pump.fun/coin/' + CA : '';
const FEE = 0.003;                               // creator fee assumption
const PRICE = { img: 0.04, vid: 0.30, chat: 0.01 };
const CREDIT = 0.01;
const HD = n => '../../assets/hd/' + n + '.jpg', SM = n => '../../assets/img/' + n + '.jpg';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const PHONE = matchMedia('(max-width: 800px)').matches;
const HOVER = matchMedia('(hover: hover)').matches;
const fmt = (n, d = 0) => n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const usd = (n, d = 0) => '$' + fmt(n, d);
const short = n => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M' : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'K' : fmt(n);
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const load = src => new Promise(r => { const i = new Image(); i.decoding = 'async'; i.onload = () => r(i); i.onerror = () => r(null); i.src = src; });

/* ---------- toast, CA, buy ---------- */
const toast = $('.toast'); let tt;
const say = m => { toast.textContent = m; toast.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => toast.classList.remove('on'), 2400); };
$$('[data-ca]').forEach(b => b.addEventListener('click', async () => {
  if (!CA) return say('No contract yet. The CA goes up here at launch.');
  try { await navigator.clipboard.writeText(CA); say('CA copied.'); } catch { say(CA); }
}));
$$('[data-buy]').forEach(a => { if (PUMP) { a.href = PUMP; a.target = '_blank'; a.rel = 'noopener'; } else a.addEventListener('click', e => { e.preventDefault(); say('Not live yet. Buying opens at launch.'); }); });
if (CA) $$('[data-ca-v]').forEach(e => e.textContent = CA.slice(0, 6) + '…' + CA.slice(-6));

/* ---------- denoiser: one WebGL context paints any number of 2D canvases ---------- */
const DN = (() => {
  const c = document.createElement('canvas');
  const gl = c.getContext('webgl', { preserveDrawingBuffer: true }); if (!gl) return null;
  const vs = `attribute vec2 p;varying vec2 v;void main(){v=p*.5+.5;v.y=1.-v.y;gl_Position=vec4(p,0,1);}`;
  const fs = `precision highp float;varying vec2 v;uniform sampler2D tex;uniform float t,time;uniform vec2 res;uniform vec3 m;
  float h(vec2 p){p=fract(p*vec2(443.897,441.423));p+=dot(p,p.yx+19.19);return fract((p.x+p.y)*p.x);}
  void main(){float k=1.-t;float md=length((v-m.xy)*res)/110.;k=max(k,m.z*(1.-smoothstep(0.,1.,md))*.9);
    vec3 c=texture2D(tex,v,k*k*10.).rgb;float sz=1.+k*k*3.;vec2 px=floor(v*res/sz);float fr=floor(time*18.);
    vec3 n=vec3(h(px+fr*1.31),h(px+fr*2.17+5.3),h(px+fr*.73+9.1))-.5;n=mix(vec3(n.r),n,.45);float g=h(px*1.7+fr*.37)+h(px*2.3-fr*.71)-1.;
    float a=pow(k,1.15);gl_FragColor=vec4(clamp(c+n*a*1.05+g*a*.45,0.,1.),1.);}`;
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; };
  const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(pr); gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = n => gl.getUniformLocation(pr, n), Ut = U('t'), Utime = U('time'), Ures = U('res'), Um = U('m');
  const cache = new Map();
  function tex(src, aspect, S) {
    const key = (src.src || src.dataset?.key || 'c') + '|' + aspect.toFixed(2) + '|' + S; if (cache.has(key)) return cache.get(key);
    const pot = document.createElement('canvas'); pot.width = pot.height = S; const x = pot.getContext('2d');
    const iw = src.naturalWidth || src.width, ih = src.naturalHeight || src.height; let sw = iw, sh2 = iw / aspect; if (sh2 > ih) { sh2 = ih; sw = ih * aspect; }
    x.drawImage(src, (iw - sw) / 2, (ih - sh2) / 2, sw, sh2, 0, 0, S, S);
    const tx = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tx); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, pot); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (cache.size > 40) { const [k, t] = cache.entries().next().value; gl.deleteTexture(t); cache.delete(k); }
    cache.set(key, tx); return tx;
  }
  return function paint(target, src, t, time = 0, mouse) {
    const r = target.getBoundingClientRect(); if (!r.width || !r.height) return;
    const d = Math.min(devicePixelRatio || 1, 2), W = Math.round(r.width * d), H = Math.round(r.height * d);
    if (target.width !== W || target.height !== H) { target.width = W; target.height = H; }
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const S = Math.max(W, H) > 1300 ? 2048 : 1024;
    gl.viewport(0, 0, W, H); gl.bindTexture(gl.TEXTURE_2D, tex(src, W / H, S));
    gl.uniform1f(Ut, t); gl.uniform1f(Utime, time); gl.uniform2f(Ures, W / d, H / d); gl.uniform3f(Um, ...(mouse || [0, 0, 0]));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); target.getContext('2d').drawImage(c, 0, 0);
  };
})();
const ease30 = p => { const s = Math.floor(p * 30) / 30; return 1 - Math.pow(1 - s, 1.6); };
function reveal(cv, src, dur = 2200, after) {
  if (!DN || !src) return;
  if (RM) { DN(cv, src, 1); return after && after(); }
  const t0 = performance.now();
  const f = now => { const p = Math.min(1, (now - t0) / dur); DN(cv, src, ease30(p), now / 1000); if (p < 1) requestAnimationFrame(f); else after && after(); };
  requestAnimationFrame(f);
}
// cursor re-noises a finished canvas, then it heals
function hoverNoise(cv, getSrc) {
  if (!HOVER || !DN) return;
  const m = [0, 0, 0]; let tgt = 0, raf = 0;
  const tick = now => { m[2] += (tgt - m[2]) * .12; const s = getSrc(); if (s) DN(cv, s, 1, now / 1000, m); raf = (m[2] > .002 || tgt) ? requestAnimationFrame(tick) : 0; };
  cv.addEventListener('pointermove', e => { const r = cv.getBoundingClientRect(); m[0] = (e.clientX - r.left) / r.width; m[1] = (e.clientY - r.top) / r.height; tgt = 1; if (!raf) raf = requestAnimationFrame(tick); });
  cv.addEventListener('pointerleave', () => { tgt = 0; });
}

/* ---------- hero: a full-screen generation, looping ---------- */
const JOBS = PHONE ? [
  ['out-hummingbird', 'a hummingbird made of clear glass drinking from a glowing orange orchid, macro'],
  ['out-portrait', 'old fisherman in an orange beanie, studio portrait, soft light'],
  ['out-fox', 'claymation fox astronaut in a tiny orange spacesuit on a cardboard moon'],
  ['out-serverroom', 'abandoned server room overgrown with moss, orange status lights'],
] : [
  ['out-tokyo', 'old orange tram crossing an iron bridge at dusk, river fog, cinematic still'],
  ['out-jellyfish', 'a giant glowing jellyfish drifting over a rainy city street at night'],
  ['out-hummingbird', 'a hummingbird made of clear glass drinking from a glowing orange orchid, macro'],
  ['out-desert', 'aerial shot, red car across white salt flats, golden hour'],
  ['out-serverroom', 'abandoned server room overgrown with moss, orange status lights'],
];
const heroCv = $('[data-hero-cv]');
const heroImgs = [];
const heroReady = load(HD(JOBS[0][0])).then(i => (heroImgs[0] = i));
JOBS.slice(1).forEach((j, k) => load(HD(j[0])).then(i => (heroImgs[k + 1] = i)));
const hero = { scroll: 0 };
function heroLoop() {
  const P = $('[data-prompt]'), S = $('[data-step]'), SB = $('[data-stepbar]');
  let i = 0, phase = 'type', t0 = performance.now(), typed = 0, level = 0, visible = true;
  new IntersectionObserver(e => visible = e[0].isIntersecting).observe(heroCv);
  const ms = [0, 0, 0]; let mt = 0;
  if (HOVER) {
    $('.hero').addEventListener('pointermove', e => { ms[0] = e.clientX / innerWidth; ms[1] = (e.clientY - heroCv.getBoundingClientRect().top) / heroCv.clientHeight; mt = 1; });
    $('.hero').addEventListener('pointerleave', () => mt = 0);
  }
  const setStep = st => { S.textContent = String(st).padStart(2, '0'); SB.style.width = (st / 30 * 100) + '%'; };
  const frame = now => {
    requestAnimationFrame(frame);
    if (!visible || !DN) return;
    const el = now - t0, prompt = JOBS[i][1];
    let img = heroImgs[i];
    if (!img) { i = 0; img = heroImgs[0]; }
    if (phase === 'type') {
      const n = Math.min(prompt.length, Math.floor(el / 22));
      if (n !== typed) { typed = n; P.textContent = prompt.slice(0, n); }
      level = 0; setStep(0);
      if (n >= prompt.length && el > prompt.length * 22 + 300) { phase = 'gen'; t0 = now; }
    } else if (phase === 'gen') {
      const p = Math.min(1, el / 3200); level = ease30(p); setStep(Math.floor(p * 30));
      if (p >= 1) { phase = 'hold'; t0 = now; }
    } else if (phase === 'hold') {
      level = 1; if (el > 4200) { phase = 'out'; t0 = now; }
    } else {
      level = Math.max(0, 1 - el / 500);
      if (el > 500) { i = (i + 1) % JOBS.length; if (!heroImgs[i]) i = 0; phase = 'type'; t0 = now; typed = -1; }
    }
    ms[2] += (mt - ms[2]) * .1;
    // scrolling away dissolves the image back into noise
    const lv = RM ? 1 : level * (1 - hero.scroll * .9);
    if (img) DN(heroCv, img, lv, now / 1000, ms);
  };
  requestAnimationFrame(frame);
}

/* ---------- fit the hero title edge to edge ---------- */
function fitTitle() {
  const h = $('.hero-title'); if (!h) return;
  if (PHONE && !h.dataset.phone) { h.dataset.phone = 1; h.innerHTML = '<span class="ln">The chart</span><span class="ln">pays for</span><span class="ln">your AI<em>.</em></span>'; }
  h.style.fontSize = '100px';
  const box = h.parentElement.clientWidth - parseFloat(getComputedStyle(h.parentElement).paddingLeft) * 2;
  const w = Math.max(...$$('.ln', h).map(l => { const r = document.createRange(); r.selectNodeContents(l); return r.getBoundingClientRect().width; }));
  let fs = 100 * box / w;
  // keep the title from eating the image on short screens
  const cap = (innerHeight - 260) / ($$('.ln', h).length * .84);
  h.style.fontSize = Math.min(fs, Math.max(cap, 48)) + 'px';
}

/* ---------- boot: a short count that names the steps ---------- */
function boot() {
  if (RM) return Promise.resolve();
  const el = document.createElement('div'); el.className = 'boot';
  el.innerHTML = `<div class="boot-top"><span>Compute</span><span data-bl>Loading weights</span></div><div class="boot-n"><span data-bn>00</span><em>/30</em></div>`;
  document.body.appendChild(el); document.documentElement.style.overflow = 'hidden';
  const n = $('[data-bn]', el), l = $('[data-bl]', el), o = { v: 0 }, labels = ['Loading weights', 'Sampling noise', 'Denoising', 'Paid by fees'];
  const ready = Promise.all([heroReady, document.fonts.ready, new Promise(r => setTimeout(r, 900))]);
  const cap = new Promise(r => setTimeout(r, 3500));
  return new Promise(res => {
    gsap.to(o, { v: 30, duration: 1.1, ease: 'power2.inOut', onUpdate: () => { const v = Math.round(o.v); n.textContent = String(v).padStart(2, '0'); l.textContent = labels[Math.min(3, Math.floor(v / 7.6))]; },
      onComplete: () => Promise.race([ready, cap]).then(() => {
        document.documentElement.style.overflow = '';
        gsap.to(el, { clipPath: 'inset(0 0 100% 0)', duration: .9, ease: 'expo.inOut', onComplete: () => el.remove() });
        setTimeout(res, 200);
      }) });
  });
}

/* ---------- engine: a simulated day at 40x ---------- */
function engine() {
  const VOL = 500000;
  const tape = $('[data-tape]'), hold = $('[data-holders]');
  let fees = VOL * FEE * .94;
  const MIX = { img: .61, vid: .24, chat: .15 };
  const HOLD = [['9vRt…Kc2a', 3.12], ['DqP8…m1Lz', 2.40], ['4hNe…Yw7s', 1.86], ['Bx3u…pQ0d', 1.15], ['7xKq…9fQe', 0.25, 1], ['Gm2w…Ta5k', 0.19], ['Hs7c…e4Vb', 0.12]];
  hold.innerHTML = HOLD.map(([a, s, y]) => `<li class="${y ? 'you' : ''}"><span>${y ? 'you · ' : ''}${a}</span><span data-h="${s}"></span></li>`).join('');
  const rows = $$('li', hold);
  const feeO = odometer($('[data-fees]'), { duration: .9 });
  const poolO = { img: odometer($('[data-pool-img]')), vid: odometer($('[data-pool-vid]')), chat: odometer($('[data-pool-chat]')) };
  const hours = new Array(24).fill(0).map((_, h) => h < 23 ? VOL * FEE / 24 * (.55 + rnd() * .8) : VOL * FEE / 24 * .2);
  const spark = $('[data-spark]');
  const drawSpark = () => {
    const r = spark.getBoundingClientRect(); if (!r.width) return; const d = Math.min(devicePixelRatio, 2); spark.width = r.width * d; spark.height = r.height * d;
    const x = spark.getContext('2d'), mx = Math.max(...hours, 1), w = spark.width / 24;
    hours.forEach((v, h) => { x.fillStyle = h === 23 ? '#F5F3EE' : 'rgba(15,15,13,.82)'; const hh = Math.max(2, v / mx * spark.height); x.fillRect(h * w, spark.height - hh, w - 3 * d, hh); });
  };
  const paint = () => {
    feeO.set(fees, { decimals: 2, prefix: '$' });
    for (const k of ['img', 'vid', 'chat']) poolO[k].set(Math.floor(fees * MIX[k] / PRICE[k]));
    rows.forEach(li => { const s = +$('[data-h]', li).dataset.h; $('[data-h]', li).textContent = s.toFixed(2) + '% · ' + fmt(fees * s / 100 / CREDIT) + ' cr'; });
    drawSpark();
  };
  const addTrade = (buy, size, quiet) => {
    const fee = size * FEE, li = document.createElement('li');
    li.innerHTML = `<span class="side ${buy ? 'buy' : 'sell'}">${buy ? 'BUY' : 'SELL'}</span><span>${usd(size, size < 100 ? 2 : 0)}</span><span class="fee">+${usd(fee, 3)}</span>`;
    if (quiet) li.style.animation = 'none';
    tape.prepend(li); while (tape.children.length > 8) tape.lastChild.remove(); return fee;
  };
  for (let k = 0; k < 8; k++) addTrade(rnd() < .56, Math.exp(4.6 + (rnd() + rnd() + rnd() - 1.5) * 1.5), true);
  paint(); addEventListener('resize', drawSpark);
  let visible = false; new IntersectionObserver(e => visible = e[0].isIntersecting).observe($('.engine'));
  const step = () => {
    setTimeout(step, 700 + rnd() * 1300);
    if (!visible) return;
    const fee = addTrade(rnd() < .56, Math.exp(4.6 + (rnd() + rnd() + rnd() - 1.5) * 1.5));
    fees += fee; hours[23] += fee; paint();
    const w = rows[Math.floor(rnd() * rows.length)]; w.classList.add('ping'); setTimeout(() => w.classList.remove('ping'), 450);
  };
  step();
}

/* ---------- bag calculator ---------- */
function bag() {
  const bagIn = $('[data-bag]'), volIn = $('[data-vol]');
  const thumbs = ['out-hummingbird', 'out-fox', 'out-lighthouse', 'out-ramen', 'out-cat', 'out-sneaker', 'out-pool', 'out-serverroom', 'out-portrait'];
  const wall = $('[data-tiles]'), N = PHONE ? 160 : 288;
  wall.innerHTML = '<i></i>'.repeat(N);
  const T = $$('i', wall);
  T.forEach((t, k) => t.style.backgroundImage = `url(${SM(thumbs[(k * 7 + (k >> 3)) % thumbs.length])})`);
  const logmap = (v, a, b) => a * Math.pow(b / a, v / 1000);
  const nice = x => { const s = [1, 2, 5]; let m = 1; for (;;) { for (const k of s) if (k * m >= x) return k * m; m *= 10; } };
  const upd = () => {
    const pct = logmap(+bagIn.value, 0.01, 2), vol = logmap(+volIn.value, 50000, 5000000);
    bagIn.style.setProperty('--p', bagIn.value / 10 + '%'); volIn.style.setProperty('--p', volIn.value / 10 + '%');
    const month = vol * FEE * 30 * pct / 100;
    $('[data-bag-pct]').textContent = (pct < .1 ? pct.toFixed(3) : pct.toFixed(2)) + '%';
    $('[data-bag-tok]').textContent = short(pct / 100 * 1e9) + ' of 1B';
    $('[data-vol-v]').textContent = '$' + short(vol);
    $('[data-month]').textContent = usd(month, month < 10 ? 2 : 0);
    const plans = month / 20;
    $('[data-cmp]').textContent = plans >= 1.5 ? `Covers ${fmt(Math.floor(plans))} pro AI plans at $20 a month.` : plans >= 1 ? 'Covers a $20 a month pro AI plan.' : `Covers ${Math.round(plans * 100)}% of a $20 a month AI plan.`;
    const ni = month / PRICE.img, nv = month / PRICE.vid / 60, nc = month / PRICE.chat;
    $('[data-n-img]').textContent = fmt(Math.floor(ni)); $('[data-n-vid]').textContent = nv < 10 ? nv.toFixed(1) : fmt(Math.round(nv)); $('[data-n-chat]').textContent = fmt(Math.floor(nc));
    const per = Math.max(1, nice(ni / N)), on = Math.min(N, Math.round(ni / per));
    T.forEach((t, k) => t.classList.toggle('off', k >= on));
    wall.title = `1 tile = ${per} image${per > 1 ? 's' : ''}`;
  };
  bagIn.addEventListener('input', upd); volIn.addEventListener('input', upd); upd();
}

/* ---------- outputs: each image arrives out of noise ---------- */
function outputs() {
  const srcs = {};
  const io = new IntersectionObserver(es => es.forEach(async e => {
    if (!e.isIntersecting) return; io.unobserve(e.target);
    const cv = e.target, src = srcs[cv.dataset.dn] ||= await load(HD(cv.dataset.dn));
    reveal(cv, src, 1900 + Math.random() * 900, () => { cv.dataset.done = 1; });
  }), { threshold: .3 });
  $$('[data-dn]').forEach(cv => { io.observe(cv); hoverNoise(cv, () => cv.dataset.done && srcs[cv.dataset.dn]); });
  addEventListener('resize', () => $$('[data-dn]').forEach(cv => cv.dataset.done && DN && DN(cv, srcs[cv.dataset.dn], 1)));
}

/* ---------- footer wordmark: resolves as you arrive ---------- */
async function wordmark() {
  const cv = $('[data-wordmark]'); if (!cv || !DN) return;
  await document.fonts.load('800 200px Archivo').catch(() => {});
  const src = document.createElement('canvas'); src.width = 2100; src.height = 500; src.dataset.key = 'wordmark';
  const x = src.getContext('2d'); x.fillStyle = '#0F0F0D'; x.fillRect(0, 0, 2100, 500);
  try { x.fontStretch = 'condensed'; } catch {}
  x.font = '800 470px Archivo'; x.fillStyle = '#ECE9E2'; x.textBaseline = 'alphabetic'; x.textAlign = 'left';
  const w = x.measureText('COMPUTE').width, sc = 2000 / w;
  x.save(); x.translate(20, 430); x.scale(sc, 1); x.fillText('COMPUTE', 0, 0); x.restore();
  const o = { t: 0 };
  const draw = () => DN(cv, src, o.t, performance.now() / 1000);
  ScrollTrigger.create({ trigger: cv, start: 'top 95%', end: 'bottom 85%', scrub: true, onUpdate: s => { o.t = ease30(s.progress); draw(); }, onRefresh: s => { o.t = ease30(s.progress); draw(); } });
  // keep the grain alive while it is still noisy
  (function idle() { requestAnimationFrame(idle); if (o.t < 1 && o.t > 0) draw(); })();
  addEventListener('resize', draw);
}

/* ---------- live details ---------- */
function snapshots() {
  const tick = () => { const d = new Date(), s = 3600 - (d.getMinutes() * 60 + d.getSeconds()); const t = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); $$('[data-snap]').forEach(e => e.textContent = t); };
  tick(); setInterval(tick, 1000);
}

/* ---------- scroll choreography (pins first, in page order) ---------- */
function motion() {
  // hero: type drifts up, image dissolves back to noise
  ScrollTrigger.create({ trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true, onUpdate: s => hero.scroll = s.progress });
  if (!RM) gsap.to('.hero-title', { yPercent: -18, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true } });

  // 02 engine: pinned horizontal
  hscroll($('.engine'));

  // zoom-through
  const zoomCv = $('[data-zoom-cv]'); let zsrc = null; const zpaint = t => zsrc && DN && DN(zoomCv, zsrc, t, performance.now() / 1000);
  load(HD('out-desert')).then(i => { zsrc = i; zpaint(.5); });
  const ztl = gsap.timeline({ scrollTrigger: { trigger: '.zoom', start: 'top top', end: '+=130%', pin: true, scrub: 1, onUpdate: s => zpaint(.5 + .5 * ease30(Math.min(1, s.progress * 2.2))) } });
  ztl.to('.zh-frame', { width: '100vw', height: '100svh', borderRadius: 0, ease: 'power2.inOut' }, 0)
     .to('.zh-out', { opacity: 0, yPercent: 120, ease: 'power1.in' }, 0)
     .fromTo('.zh-line', { scale: .8, transformOrigin: '100% 100%' }, { scale: 1.35, ease: 'power2.inOut' }, 0);
  if (!RM) { (function idle() { requestAnimationFrame(idle); const st = ztl.scrollTrigger; if (st && st.isActive && st.progress < .46) zpaint(.5 + .5 * ease30(st.progress * 2.2)); })(); }

  // 05 rules: sticky stack
  stack('.card', { top: 72, gap: 16 });

  // 01 statement: words light up as you read down
  const st = $('[data-words]');
  SplitText.create(st, { type: 'words', wordsClass: 'w', autoSplit: true, onSplit(self) {
    if (RM) return;
    return gsap.fromTo(self.words, { opacity: .14 }, { opacity: 1, stagger: .08, ease: 'none', scrollTrigger: { trigger: st, start: 'top 78%', end: 'bottom 52%', scrub: true } });
  } });

  // section heads rise from a mask, once
  $$('.h2,.mega,.foot-line').forEach(el => SplitText.create(el, { type: 'lines', mask: 'lines', autoSplit: true, onSplit(self) {
    if (RM) return;
    return gsap.from(self.lines, { yPercent: 110, duration: 1.1, ease: 'expo.out', stagger: .08, scrollTrigger: { trigger: el, start: 'top 85%', once: true } });
  } }));

  // nav takes the colour of the field under it (light text on dark fields, a tinted glass bar off the hero)
  const nav = $('.nav'), secs = $$('.hero,.deal,.engine,.bag,.outputs,.zoom,.rules,.foot');
  const tone = () => {
    const y = 28, sec = secs.find(s => { const r = s.getBoundingClientRect(); return r.top <= y && r.bottom > y; }) || secs[0];
    const isHero = sec.classList.contains('hero');
    nav.classList.toggle('light', sec.hasAttribute('data-dark'));
    nav.classList.toggle('bar', !isHero);
    nav.style.setProperty('--navbg', isHero ? 'transparent' : getComputedStyle(sec).backgroundColor);
  };
  ScrollTrigger.create({ start: 0, end: 'max', onUpdate: tone, onRefresh: tone });
  tone();
}

/* ---------- go ---------- */
fitTitle();
document.fonts.ready.then(fitTitle);
addEventListener('resize', fitTitle);
grain({ opacity: .05 });
const booted = boot();
engine(); bag(); outputs(); snapshots();
await document.fonts.ready;
smooth();
motion();
wordmark();
magnetic('[data-magnetic]');
await heroReady; heroLoop();
await booted;
if (!RM) gsap.from('.hero-title .ln', { yPercent: 40, opacity: 0, duration: 1.2, ease: 'expo.out', stagger: .08 });
addEventListener('load', () => ScrollTrigger.refresh());
ScrollTrigger.refresh();
