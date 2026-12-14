// COMPUTE v6 — one object, light world. Before launch the same layout shows empty states.
import { smooth } from './fx/smooth.js';
import { magnetic } from './fx/magnetic.js';
import { loop } from './fx/loop.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const { gsap, ScrollTrigger } = window;
gsap.registerPlugin(ScrollTrigger);
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
let FEE = 0.003; const PRICE = { img: 0.04, vid: 0.30, chat: 0.01 }, CREDIT = 0.01;   // 1 credit = $0.01 of AI
const fmt = n => Math.round(n).toLocaleString('en-US');
const logmap = (v, a, b) => a * Math.pow(b / a, v / 1000);
const BAG0 = 518, VOL0 = 466;   // default sliders: 0.25% of supply, $500K a day
const monthFor = (b, v) => logmap(v, 20000, 20000000) * FEE * 30 * logmap(b, .01, 5) / 100;
// fit the hero word to the hero's content width
function fitWord(el) {
  el.style.fontSize = '100px';
  const w = el.scrollWidth, box = el.parentElement.clientWidth * .96;
  el.style.fontSize = (100 * box / w) + 'px';
}

// toast + stubs (no CA until launch)
const toast = $('.toast'); let tt;
const say = m => { toast.textContent = m; toast.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => toast.classList.remove('on'), 2400); };
// launch config: filled from Railway variables via /config.js; empty means pre-launch
const CFG = window.SITE_CONFIG || {};
const CA = typeof CFG.ca === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(CFG.ca) ? CFG.ca : '';
const BUY = typeof CFG.buyUrl === 'string' && /^https:\/\//.test(CFG.buyUrl) ? CFG.buyUrl : '';
const okUrl = u => typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/.test(u) ? u : '';
const LIVE = !!CA;   // before the CA is set, the same launched layout shows empty states, never made-up numbers
if (LIVE) {
  const mn = $('[data-models-note]'); if (mn) mn.remove();
  const pn = $('[data-pool-note]'); if (pn) pn.textContent = 'Live trading data is loading.';
}
(() => {
  const box = $('[data-socials]'); if (!box) return;
  [['X', okUrl(CFG.xUrl)], ['Telegram', okUrl(CFG.telegramUrl)], ['Discord', okUrl(CFG.discordUrl)], ['Chart', okUrl(CFG.chartUrl)]]
    .filter(([, u]) => u).forEach(([n, u]) => { const a = document.createElement('a'); a.href = u; a.target = '_blank'; a.rel = 'noopener'; a.textContent = n; box.appendChild(a); });
  const app = $('[data-app]'), au = okUrl(CFG.appUrl) || (typeof CFG.appUrl === 'string' && /^\/[a-z0-9/_-]*$/i.test(CFG.appUrl) ? CFG.appUrl : '');
  if (au) { if (app) app.href = au; $$('[data-signin-link]').forEach(a => { a.href = au; }); }
  const fw = typeof CFG.feeWallet === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(CFG.feeWallet) ? CFG.feeWallet : '';
  const fp = $('[data-fee-wallet]');
  if (fp && !fw && LIVE) fp.textContent = 'Yes. The creator fee goes to the coin\'s creator wallet, which anyone can look up from its pump.fun page.';
  if (fp && fw) {
    fp.textContent = 'Yes. The fee wallet is ';
    const a = document.createElement('a'); a.href = 'https://solscan.io/account/' + fw; a.target = '_blank'; a.rel = 'noopener';
    a.textContent = fw.slice(0, 4) + '…' + fw.slice(-4); fp.appendChild(a); fp.append(', so anyone can follow the money on chain.');
  }
})();
// live market numbers from the server (DexScreener, cached there); null until the CA is set
let liveP = null;
const getLive = () => LIVE ? fetch('/api/live', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null) : Promise.resolve(null);
if (LIVE) liveP = getLive();
const feePct = () => (FEE * 100).toFixed(2) + '%';
const short = a => a.slice(0, 4) + '…' + a.slice(-4);
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch (e) { /* fall back below */ }
  try {
    const x = document.createElement('textarea');
    x.value = t; x.setAttribute('readonly', ''); x.style.position = 'fixed'; x.style.opacity = '0';
    document.body.appendChild(x); x.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(x);
    return ok;
  } catch (e) { return false; }
}
$$('[data-buy]').forEach(a => {
  if (BUY) { a.href = BUY; a.target = '_blank'; a.rel = 'noopener'; }
  else a.addEventListener('click', e => { e.preventDefault(); say('Not live yet. The buy link drops with the CA.'); });
});
$$('[data-ca]').forEach(b => {
  if (CA) {
    const v = b.querySelector('[data-ca-v]'); if (v) v.textContent = short(CA);
    b.title = CA; b.setAttribute('aria-label', 'Copy contract address ' + CA);
    b.addEventListener('click', async () => say((await copyText(CA)) ? 'CA copied.' : CA));
  } else b.addEventListener('click', () => say('No contract yet. It drops at launch.'));
});

// HERO: split the word into letters, chip drops in, follows the cursor a little
const word = $('[data-word]');
word.innerHTML = [...word.textContent].map(c => `<span class="ch" aria-hidden="true">${c}</span>`).join('');
word.style.width = 'max-content'; word.style.margin = '0 auto';
const fitHero = () => fitWord(word); addEventListener('resize', fitHero);
const chipWrap = $('[data-hero-chip]');
gsap.set(chipWrap, { x: 0, y: 0, xPercent: -50, yPercent: -49 });
function heroIn() {
  if (RM) return;
  const tl = gsap.timeline({ defaults: { ease: 'power4.out' } });
  tl.from('.word .ch', { yPercent: 110, opacity: 0, duration: 1.1, stagger: .05 })
    .from(chipWrap, { y: -window.innerHeight * .7, scale: .6, rotate: -14, duration: 1.15, ease: 'bounce.out' }, .25)
    .from('.hero-row > *', { y: 30, opacity: 0, duration: .8, stagger: .1 }, .8)
    .from('.nav', { y: -90, duration: .9 }, .3)
    .add(() => boop(), 1.9);
}
if (matchMedia('(hover: hover)').matches && !RM) {
  const rx = gsap.quickTo(chipWrap, 'rotationY', { duration: .8, ease: 'power3.out' }), ry = gsap.quickTo(chipWrap, 'rotationX', { duration: .8, ease: 'power3.out' });
  const mx = gsap.quickTo(chipWrap, 'xPercent', { duration: 1, ease: 'power3.out' });
  gsap.set(chipWrap, { transformPerspective: 900 });
  addEventListener('pointermove', e => {
    const x = e.clientX / innerWidth - .5, y = e.clientY / innerHeight - .5;
    rx(x * 22); ry(-y * 16); mx(-50 + x * 6);
  });
}

// BOOP: tap the chip, it squishes and pays out coins
const COIN = 'assets/chip/coin.webp';
function burst(n = 10) {
  if (RM) return;
  const hero = $('.hero'), hr = hero.getBoundingClientRect(), cr = chipWrap.getBoundingClientRect();
  const cx = cr.left - hr.left + cr.width / 2, cy = cr.top - hr.top + cr.height * .55, floor = hr.height + 80;
  for (let i = 0; i < n; i++) {
    const c = document.createElement('img'); c.src = COIN; c.className = 'coin'; c.alt = ''; hero.appendChild(c);
    const w = c.offsetWidth || 64, dx = (Math.random() - .5) * Math.min(innerWidth * .9, 1100), up = 160 + Math.random() * 260, t = .55 + Math.random() * .25;
    gsap.set(c, { x: cx - w / 2, y: cy - w / 2, scale: .5, rotate: Math.random() * 360 });
    gsap.to(c, { x: cx - w / 2 + dx, duration: t * 2.6, ease: 'power1.out' });
    gsap.to(c, { rotate: '+=' + (Math.random() < .5 ? -1 : 1) * (360 + Math.random() * 540), scale: .7 + Math.random() * .5, duration: t * 2.6, ease: 'none' });
    gsap.timeline({ onComplete: () => c.remove() })
      .to(c, { y: cy - up, duration: t, ease: 'power2.out' })
      .to(c, { y: floor, duration: t * 1.6, ease: 'power2.in' });
  }
}
function boop() {
  if (RM) return;
  const img = chipWrap;
  gsap.timeline()
    .to(img, { scaleX: 1.18, scaleY: .8, duration: .12, ease: 'power2.out' })
    .to(img, { scaleX: .9, scaleY: 1.14, duration: .14, ease: 'power2.out' })
    .to(img, { scaleX: 1, scaleY: 1, duration: .8, ease: 'elastic.out(1,.35)' });
  burst(8 + Math.round(Math.random() * 6));
}
$('[data-boop]').addEventListener('click', boop);

// HOW: pinned three-beat story on desktop
function how() {
  const lines = $$('.how-line'), subs = $$('.how-sub'), poses = $$('.pose'), n = $('[data-how-n]');
  let cur = 0;
  const go = i => {
    if (i === cur) return;
    const dir = i > cur ? 1 : -1;
    gsap.to(lines[cur], { yPercent: -60 * dir, opacity: 0, duration: .45, ease: 'power3.in' });
    gsap.fromTo(lines[i], { yPercent: 60 * dir, opacity: 0 }, { yPercent: 0, opacity: 1, duration: .6, ease: 'power3.out', delay: .1 });
    subs.forEach((s, k) => s.classList.toggle('on', k === i));
    gsap.to(poses[cur], { scale: .7, opacity: 0, rotate: -10 * dir, duration: .35, ease: 'power2.in' });
    gsap.fromTo(poses[i], { scale: .6, opacity: 0, rotate: 12 * dir }, { scale: 1, opacity: 1, rotate: 0, duration: .9, ease: 'elastic.out(1,.55)', delay: .15 });
    gsap.fromTo('.disc', { scale: .94 }, { scale: 1, duration: .8, ease: 'elastic.out(1,.4)' });
    n.textContent = i + 1; cur = i;
  };
  lines.forEach((l, k) => { l.classList.remove('on'); gsap.set(l, { opacity: k ? 0 : 1, yPercent: 0 }); });
  poses.forEach((p, k) => { p.classList.remove('on'); gsap.set(p, { opacity: k ? 0 : 1, scale: k ? .7 : 1 }); });
  ScrollTrigger.create({
    trigger: '.how', start: 'top top', end: '+=220%', pin: '.how-in', scrub: false,
    onUpdate: s => go(Math.min(2, Math.floor(s.progress * 3))),
  });
}

// APP: the phone makes things, credits tick down, every bill says $0
const JOBS = [
  { src: 'assets/ex/corgi.jpg', p: 'My corgi in a yellow raincoat, film photo' },
  { src: 'assets/ex/strawberry.jpg', p: 'A glass strawberry on hot pink, product shot' },
  { src: 'assets/ex/planet.jpg', p: 'Tiny clay house on a little blue planet' },
  { src: 'assets/ex/octopus.jpg', p: 'Knitted wool octopus toy, studio photo' },
  { src: 'assets/ex/balloon.jpg', p: 'An astronaut made of balloons, blue sky' },
];
function phone() {
  const cv = $('[data-phone-cv]'), ctx = cv.getContext('2d'), step = $('[data-pstep]'), pr = $('[data-pprompt]');
  const credEl = $('[data-cred]'), bar = $('[data-credbar]');
  const imgs = JOBS.map(j => { const i = new Image(); i.src = j.src; return i; });
  const small = document.createElement('canvas'), sctx = small.getContext('2d');
  let credits = Math.round(monthFor(BAG0, VOL0) / CREDIT), k = 0, running = false;
  credEl.textContent = fmt(credits);
  const size = () => { const r = cv.getBoundingClientRect(), d = Math.min(2, devicePixelRatio); cv.width = r.width * d; cv.height = r.height * d; };
  size(); addEventListener('resize', size);
  const draw = (img, t) => {
    const W = cv.width, H = cv.height, s = Math.max(W / img.naturalWidth, H / img.naturalHeight);
    const w = img.naturalWidth * s, h = img.naturalHeight * s;
    const px = Math.max(1, Math.round(Math.pow(1 - t, 2.2) * 64));
    if (px <= 1) { ctx.imageSmoothingEnabled = true; ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h); return; }
    small.width = Math.ceil(W / px); small.height = Math.ceil(H / px);
    sctx.imageSmoothingEnabled = true;
    sctx.drawImage(img, (W - w) / 2 / px, (H - h) / 2 / px, w / px, h / px);
    ctx.imageSmoothingEnabled = false; ctx.clearRect(0, 0, W, H);
    ctx.drawImage(small, 0, 0, small.width * px, small.height * px);
    ctx.fillStyle = `rgba(207,232,251,${.55 * (1 - t)})`; ctx.fillRect(0, 0, W, H);
  };
  const typeIt = (text, done) => {
    let i = 0; pr.textContent = '';
    const tick = () => { pr.textContent = text.slice(0, ++i); i < text.length ? setTimeout(tick, 34 + Math.random() * 40) : done(); };
    tick();
  };
  const run = () => {
    const j = JOBS[k % JOBS.length], img = imgs[k % JOBS.length];
    const go = () => typeIt(j.p, () => {
      const o = { t: 0 };
      gsap.to(o, { t: 1, duration: 2.4, ease: 'power1.inOut', onUpdate: () => { draw(img, o.t); step.textContent = `Step ${Math.round(o.t * 30)}/30`; }, onComplete: () => {
        step.textContent = 'Done · Paid by fees';
        credits -= PRICE.img / CREDIT; credEl.textContent = fmt(credits); bar.style.width = (credits / 14400 * 100).toFixed(1) + '%';
        k++; setTimeout(() => running && run(), 2200);
      } });
    });
    img.complete ? go() : img.onload = go;
  };
  // the screen is never empty: start on the last thing it made
  const first = imgs[JOBS.length - 1], show = () => draw(first, 1);
  first.complete ? show() : first.addEventListener('load', show);
  ScrollTrigger.create({ trigger: '.phone', start: 'top 90%', end: 'bottom top', onToggle: s => { running = s.isActive; if (running && !gsap.isTweening(cv)) run(); } });
}

// BAG: one slider, one number, same formula everywhere
function bag() {
  const bagIn = $('[data-bag]'), volIn = $('[data-vol]'), out = $('[data-month]');
    const shown = { m: 0 };
  const paint = (snap) => {
    const pct = logmap(+bagIn.value, .01, 5), vol = logmap(+volIn.value, 20000, 20000000);
    const month = monthFor(+bagIn.value, +volIn.value);
    $('[data-bag-pct]').textContent = (pct < .1 ? pct.toFixed(3) : pct < 1 ? pct.toFixed(2) : pct.toFixed(1)) + '%';
    $('[data-vol-v]').textContent = vol >= 1e6 ? '$' + (vol / 1e6).toFixed(1) + 'M' : '$' + Math.round(vol / 1e3) + 'K';
    $('[data-n-img]').textContent = fmt(month / PRICE.img);
    $('[data-n-vid]').textContent = (month / PRICE.vid / 60).toFixed(1);
    $('[data-n-chat]').textContent = fmt(month / PRICE.chat);
    [bagIn, volIn].forEach(i => i.style.setProperty('--p', i.value / 10 + '%'));
    const chip = $('[data-bag-chip]'), g = Math.min(1, Math.log10(Math.max(month, 1)) / 4);
    gsap.to(chip, { scale: .45 + (+bagIn.value / 1000) * .75, duration: snap ? 0 : .6, ease: 'elastic.out(1,.5)' });
    chip.style.filter = `drop-shadow(0 0 ${Math.round(6 + g * 34)}px rgba(255,122,26,${(.15 + g * .65).toFixed(2)})) drop-shadow(0 14px 18px rgba(11,27,51,.18))`;
    gsap.to(shown, { m: month, duration: snap ? 0 : .5, ease: 'power3.out', onUpdate: () => {
      out.textContent = '$' + (shown.m < 10 ? shown.m.toFixed(2) : fmt(shown.m));
    } });
  };
  bagIn.value = BAG0; volIn.value = VOL0;
  [bagIn, volIn].forEach(i => i.addEventListener('input', () => paint()));
  paint(true);
  if (liveP) liveP.then(L => {
    const note = $('[data-bag-note]');
    if (!L || !(L.vol24 > 0)) { if (note) note.textContent = 'Volume × creator fee × 30 days × your share. An estimate, not a promise. Real volume fills in once trading starts.'; return; }
    if (L.feeRate > 0 && L.feeRate < 0.02) FEE = L.feeRate;
    const v = Math.min(20000000, Math.max(20000, L.vol24));
    volIn.value = Math.round(1000 * Math.log(v / 20000) / Math.log(1000)); paint(true);
    if (note) note.textContent = `Starts at the real last-24h volume: volume × ${feePct()} creator fee × 30 days × your share. An estimate, not a promise.`;
  });
  ScrollTrigger.create({ trigger: '.calc', start: 'top 75%', once: true, onEnter: () => { shown.m = 0; paint(); } });
}

// POOL: before launch, the launched layout with empty rows; after, live data
function pool() {
  if (LIVE) return poolLive();
  const tape0 = $('[data-tape]');
  for (const label of ['Last 5 min', 'Last hour', 'Last 6 hours', 'Last 24 hours']) {
    const li = document.createElement('li');
    li.innerHTML = `<span class="side buy">— BUYS</span><span class="amt">— SELLS · ${label}</span><span class="fee">—</span>`;
    tape0.appendChild(li);
  }
  return;
  const tape = $('[data-tape]'), feesEl = $('[data-fees]'), credEl = $('[data-credits]');
  const VOL = logmap(VOL0, 20000, 20000000), d = new Date();
  const dayFrac = (d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()) / 86400;
  let fees = VOL * FEE * dayFrac;
  const money = n => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const paint = () => { feesEl.textContent = money(fees); credEl.textContent = fmt(fees / CREDIT); };
  const add = (animate) => {
    const buy = Math.random() < .56, size = Math.exp(5.2 + (Math.random() + Math.random() + Math.random() - 1.5) * 1.4), fee = size * FEE;
    const li = document.createElement('li');
    li.innerHTML = `<span class="side ${buy ? 'buy' : 'sell'}">${buy ? 'BUY' : 'SELL'}</span><span class="amt">$${fmt(size)}</span><span class="fee">+$${fee.toFixed(2)}</span>`;
    tape.prepend(li);
    while (tape.children.length > 7) tape.lastElementChild.remove();
    if (animate && !RM) gsap.from(li, { height: 0, opacity: 0, y: -14, duration: .5, ease: 'power3.out', clearProps: 'all' });
    fees += fee; paint();
    if (animate && !RM) gsap.fromTo(feesEl, { scale: 1.06, color: '#FF7A1A' }, { scale: 1, color: '#0B1B33', duration: .6, ease: 'power2.out' });
  };
  for (let i = 0; i < 7; i++) add(false);
  let on = false, t;
  const loop = () => { if (!on) return; add(true); t = setTimeout(loop, 900 + Math.random() * 1500); };
  ScrollTrigger.create({ trigger: '.pool', start: 'top bottom', end: 'bottom top', onToggle: st => { on = st.isActive; clearTimeout(t); if (on) loop(); } });
}

// POOL, live: real trade counts and volume, refreshed every 20 seconds. No made-up trades.
function poolLive() {
  const tape = $('[data-tape]'), feesEl = $('[data-fees]'), credEl = $('[data-credits]');
  const tag = $('[data-pool-tag]'), note = $('[data-pool-note]');
  if (tag) tag.textContent = 'Est. creator fees, last 24h';
  const money = n => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const k = n => n >= 1e6 ? '$' + (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? '$' + (n / 1e3).toFixed(1) + 'K' : '$' + Math.round(n);
  const draw = L => {
    if (!L) { if (note) note.textContent = 'Live trading data is loading. It can take a few minutes after launch to show up.'; return; }
    tape.innerHTML = '';
    for (const [w, label] of [['m5', 'Last 5 min'], ['h1', 'Last hour'], ['h6', 'Last 6 hours'], ['h24', 'Last 24 hours']]) {
      const x = L.windows[w] || { buys: 0, sells: 0, vol: 0 };
      const li = document.createElement('li');
      li.innerHTML = `<span class="side buy">${fmt(x.buys)} BUYS</span><span class="amt">${fmt(x.sells)} SELLS · ${label}</span><span class="fee">${k(x.vol)}</span>`;
      tape.appendChild(li);
    }
    if (L.feeRate > 0 && L.feeRate < 0.02) FEE = L.feeRate;
    const fees = (L.vol24 || 0) * FEE;
    feesEl.textContent = money(fees); credEl.textContent = fmt(fees / CREDIT);
    if (note) note.textContent = `Live from DexScreener, refreshed every 20 seconds. Fees estimated at pump.fun's current ${feePct()} creator fee.`;
  };
  (liveP || getLive()).then(draw);
  setInterval(() => { if (!document.hidden) getLive().then(L => L && draw(L)); }, 20000);
}

// snapshot countdown to the next full hour
function snap() {
  const els = $$('[data-snap], [data-snap2]');
  const t = () => { const d = new Date(), s = 3600 - d.getMinutes() * 60 - d.getSeconds(); const v = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); els.forEach(el => el.textContent = v); };
  t(); setInterval(t, 1000);
}

// reveals: big lines rise, chips bounce in
function reveals() {
  if (RM) return;
  $$('.pool .big, .start .big, .faq .big, .app .big, .bag .big, .sleep .big, .foot-line').forEach(el => gsap.from(el, { y: 70, opacity: 0, duration: 1, ease: 'power4.out', scrollTrigger: { trigger: el, start: 'top 85%' } }));
  gsap.from('.phone', { y: 120, rotate: 6, opacity: 0, duration: 1.2, ease: 'power4.out', scrollTrigger: { trigger: '.phone', start: 'top 90%' } });
  gsap.from('.calc', { y: 90, scale: .94, opacity: 0, duration: 1.1, ease: 'power4.out', scrollTrigger: { trigger: '.calc', start: 'top 90%' } });
  gsap.from('.sleep-chip', { y: 80, scale: .8, opacity: 0, duration: 1.2, ease: 'elastic.out(1,.6)', scrollTrigger: { trigger: '.sleep', start: 'top 75%' } });
  gsap.from('.fcard', { y: 70, opacity: 0, duration: .9, stagger: .12, ease: 'power3.out', scrollTrigger: { trigger: '.flow', start: 'top 85%' } });
  gsap.from('.steps li', { y: 70, opacity: 0, duration: .9, stagger: .12, ease: 'power3.out', scrollTrigger: { trigger: '.steps', start: 'top 85%' } });
  gsap.from('.steps .n', { scale: 0, duration: .9, stagger: .12, ease: 'elastic.out(1,.5)', scrollTrigger: { trigger: '.steps', start: 'top 85%' } });
  gsap.from('.rule', { y: 60, opacity: 0, duration: .8, stagger: .08, ease: 'power3.out', scrollTrigger: { trigger: '.rule-grid', start: 'top 85%' } });
  gsap.from('.foot-word', { yPercent: 40, ease: 'none', scrollTrigger: { trigger: '.foot', start: 'top bottom', end: 'bottom bottom', scrub: true } });
  gsap.from('.foot-chip', { y: 160, scale: .5, rotate: -20, duration: 1.4, ease: 'elastic.out(1,.5)', scrollTrigger: { trigger: '.foot', start: 'top 70%' } });
  $$('.step-m').forEach(el => gsap.from(el.querySelector('img'), { scale: .6, rotate: -12, opacity: 0, duration: 1.1, ease: 'elastic.out(1,.55)', scrollTrigger: { trigger: el, start: 'top 80%' } }));
  // hero leaves: word spreads, chip lifts
  gsap.to('.word', { yPercent: 25, letterSpacing: '0.02em', ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true } });
  gsap.to('.chip-wrap .chip', { yPercent: -30, scale: .8, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true } });
}

document.fonts.ready.then(() => {
  fitHero();
  smooth();
  magnetic('[data-magnetic]');
  heroIn();
  if (matchMedia('(min-width: 901px)').matches) how();
  pool(); phone(); bag(); snap(); reveals();
  ScrollTrigger.refresh();
});

// the loop, drawn live under the hero
const lc = $('[data-loop]'); if (lc) loop(lc, 'assets/chip/hero1.webp');
// make-it bar: pick a kind, type, and land in the app with it filled in
{
  const f = $('[data-make]');
  if (f) {
    const PH = { image: 'A glass strawberry on hot pink', video: 'A paper boat drifting down a rainy street', chat: 'Write 5 tweet ideas for a launch' };
    const PR = { image: '$0.04 elsewhere', video: '$0.30 a second elsewhere', chat: '$0.01 a message elsewhere' };
    $$('[data-mk]', f).forEach(b => b.addEventListener('click', () => {
      $$('[data-mk]', f).forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b); });
      $('[data-mk-kind]', f).value = b.dataset.mk; $('[data-mk-in]', f).placeholder = PH[b.dataset.mk];
      $('[data-mk-price] s', f).textContent = PR[b.dataset.mk];
    }));
    f.addEventListener('submit', e => {
      e.preventDefault(); const inp = $('[data-mk-in]', f); const v = inp.value.trim() || inp.placeholder;
      const sl = $('[data-signin-link]'); const base = (sl && sl.getAttribute('href')) || '/app';
      const u = new URL(base, location.href); u.searchParams.set('kind', $('[data-mk-kind]', f).value); u.searchParams.set('prompt', v.slice(0, 400));
      location.href = u.href;
    });
  }
}
