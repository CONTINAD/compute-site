'use strict';
(() => {
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const b58 = bytes => { let n = 0n; for (const b of bytes) n = n * 256n + BigInt(b); let s = ''; while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; } for (const b of bytes) { if (b === 0) s = '1' + s; else break; } return s; };
const short = a => a.slice(0, 4) + '…' + a.slice(-4);
const fmt = n => Math.round(n).toLocaleString('en-US');
const api = async (p, body) => {
  const r = await fetch(p, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' } : { credentials: 'same-origin', cache: 'no-store' });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong.'), { status: r.status }); return j;
};

const WALLETS = [
  ['Phantom', () => (window.phantom && window.phantom.solana) || (window.solana && window.solana.isPhantom ? window.solana : null), 'https://phantom.com/download'],
  ['Solflare', () => window.solflare && window.solflare.isSolflare ? window.solflare : null, 'https://solflare.com/download'],
  ['Backpack', () => (window.backpack && window.backpack.solana) || null, 'https://backpack.app/download'],
];
const mobile = /iphone|ipad|android/i.test(navigator.userAgent);

let ST = null, kind = 'image', busy = false, history = [];
const PH = { image: 'A chrome robot reading the morning paper, studio light', video: 'Slow push-in on a glowing computer chip on a desk at night', chat: 'Ask anything' };

async function refresh() {
  try { ST = await api('/api/app/state'); } catch { return; }
  const me = ST.me;
  $('[data-signin]').hidden = !!me; $('[data-signout]').hidden = !me; $('[data-howto]').hidden = !!me;
  const w = $('[data-wallet]'); w.hidden = !me; if (me) w.textContent = short(me.wallet);
  const ban = $('[data-banner]');
  if (!ST.live) { ban.hidden = false; ban.textContent = ST.coin ? 'AI models switch on shortly. Until then, results are placeholders and you get starter credits to try it.' : 'Credits from your bag start when $COMPUTE launches. Until the AI models switch on, results are placeholders and you get starter credits to try it.'; }
  else if (ST.paused) { ban.hidden = false; ban.textContent = 'The app is paused for a moment. Your credits are safe.'; }
  else ban.hidden = true;
  if (me) {
    $('[data-credits]').textContent = fmt(me.credits);
    $('[data-credits-note]').textContent = me.test ? `${fmt(me.real)} from your bag, ${fmt(me.test)} starter credits. 1 credit = $0.01 of AI.` : '1 credit = $0.01 of AI. Unspent credits go back to the pool after 24 hours.';
    $('[data-share]').textContent = me.share == null ? '--' : me.share === 0 ? '0%' : (me.share * 100 < 0.01 ? '<0.01' : (me.share * 100).toFixed(me.share < 0.01 ? 3 : 2)) + '%';
    $('[data-share-note]').textContent = me.share ? 'Of the counted supply at the last split' : ST.coin ? 'Hold $COMPUTE through a split to get a share.' : 'Shares start once the coin is live.';
  } else {
    $('[data-credits]').textContent = '--'; $('[data-share]').textContent = '--';
    $('[data-credits-note]').textContent = 'Sign in with your wallet to see your share.';
  }
  const ls = ST.lastSplit;
  $('[data-last]').textContent = ls ? `Last split gave ${fmt(ls.given)} credits to ${fmt(ls.wallets)} wallets.` : 'No split yet.';
  paintCost();
}
function paintCost() {
  if (!ST) return; const c = ST.cost[kind];
  $('[data-cost]').textContent = `${c} credit${c === 1 ? '' : 's'}`;
  $('[data-go-label]').textContent = kind === 'chat' ? 'Send' : 'Make It';
}
setInterval(() => {
  if (!ST || !ST.nextSplit) return;
  const s = Math.max(0, Math.floor((ST.nextSplit - Date.now()) / 1000));
  $('[data-next]').textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  if (s === 0) setTimeout(refresh, 90000);
}, 1000);

// sign in: connect, ask the server for a one-time message, sign it, send the signature back
function openSheet() {
  const box = $('[data-wallets]'); box.innerHTML = '';
  let any = false;
  for (const [name, get, dl] of WALLETS) {
    const p = get(); const el = document.createElement(p ? 'button' : 'a');
    if (p) { any = true; el.addEventListener('click', () => signIn(p)); el.innerHTML = `<span>${name}</span><small>Detected</small>`; }
    else { el.href = dl; el.target = '_blank'; el.rel = 'noopener'; el.innerHTML = `<span>${name}</span><small>Get it</small>`; }
    box.appendChild(el);
  }
  if (!any && mobile) {
    // on a phone browser with no wallet inside it: open this page in the wallet app's own browser
    const here = encodeURIComponent(location.href), ref = encodeURIComponent(location.origin);
    for (const [label, href] of [['Open in Solflare', `https://solflare.com/ul/v1/browse/${here}?ref=${ref}`], ['Open in Phantom', `https://phantom.app/ul/browse/${here}?ref=${ref}`]]) {
      const a = document.createElement('a'); a.href = href; a.innerHTML = `<span>${label}</span><small>Opens the wallet app</small>`; box.prepend(a);
    }
    const tip = document.createElement('p'); tip.className = 'fine'; tip.textContent = 'Using Backpack? Open its app, go to its browser and visit this page.'; box.appendChild(tip);
  }
  $('[data-sheet]').hidden = false;
}
async function signIn(p) {
  const err = $('[data-err]'); err.textContent = '';
  try {
    const r = await p.connect(); const pk = (r && r.publicKey) || p.publicKey; const wallet = pk && pk.toString();
    if (!wallet) throw new Error('No wallet found.');
    const { nonce, message } = await api('/api/app/nonce', { wallet });
    const signed = await p.signMessage(new TextEncoder().encode(message), 'utf8');
    const sig = signed && (signed.signature || signed);
    await api('/api/app/login', { wallet, nonce, signature: b58(new Uint8Array(sig)) });
    $('[data-sheet]').hidden = true; await refresh();
  } catch (e) {
    $('[data-sheet]').hidden = true;
    err.textContent = e && (e.code === 4001 || /reject|declin|cancel/i.test(e.message || '')) ? 'Sign-in cancelled.' : (e.message || 'Sign-in failed, try again.');
  }
}
$('[data-signin]').addEventListener('click', openSheet);
$('[data-signin2]').addEventListener('click', openSheet);
$('[data-close]').addEventListener('click', () => { $('[data-sheet]').hidden = true; });
$('[data-sheet]').addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.hidden = true; });
$('[data-signout]').addEventListener('click', async () => { await api('/api/app/logout', {}).catch(() => {}); history = []; await refresh(); });

// tabs
$$('[data-kind]').forEach(t => t.addEventListener('click', () => {
  kind = t.dataset.kind;
  $$('[data-kind]').forEach(x => { x.classList.toggle('on', x === t); x.setAttribute('aria-selected', x === t); });
  $('[data-chat]').hidden = kind !== 'chat'; $('[data-grid]').hidden = kind === 'chat';
  $('[data-prompt]').placeholder = PH[kind]; paintCost(); paintEmpty();
}));

// empty state with tap-to-fill ideas
const IDEAS = {
  image: ['A glass strawberry on hot pink', 'Corgi in a yellow raincoat, film photo', 'Tiny clay house on a blue planet'],
  video: ['Slow push-in on a glowing chip on a desk at night', 'A paper boat drifting down a rainy street', 'Neon city flyover at dusk'],
  chat: ['Write 5 tweet ideas for a memecoin launch', 'Explain creator fees like I am 12', 'Give me a name for an AI art coin'],
};
function paintEmpty() {
  const box = $('[data-empty]'), hasOut = kind === 'chat' ? $('[data-chat]').children.length : $('[data-grid]').children.length;
  box.hidden = !!hasOut;
  $('[data-empty-h]').textContent = kind === 'chat' ? 'Ask anything.' : kind === 'video' ? 'Your videos show up here.' : 'Your images show up here.';
  const ideas = $('[data-ideas]'); ideas.innerHTML = '';
  for (const t of IDEAS[kind]) { const b = document.createElement('button'); b.type = 'button'; b.className = 'idea'; b.textContent = t; b.addEventListener('click', () => { const ta = $('[data-prompt]'); ta.value = t; ta.focus(); }); ideas.appendChild(b); }
}
paintEmpty();

// make
function tile(prompt) {
  const f = document.createElement('figure'); f.innerHTML = '<div class="busy">Making it…</div>';
  const c = document.createElement('figcaption'); c.textContent = prompt; f.appendChild(c);
  $('[data-grid]').prepend(f); return f;
}
function bubble(role, text) {
  const d = document.createElement('div'); d.className = 'msg ' + (role === 'user' ? 'u' : 'a'); d.textContent = text;
  const box = $('[data-chat]'); box.appendChild(d); box.scrollTop = box.scrollHeight; return d;
}
$('[data-form]').addEventListener('submit', async e => {
  e.preventDefault(); if (busy) return;
  const err = $('[data-err]'); err.textContent = '';
  if (!ST || !ST.me) { openSheet(); return; }
  const ta = $('[data-prompt]'), prompt = ta.value.trim(); if (!prompt) { ta.focus(); return; }
  busy = true; $('[data-go]').disabled = true;
  const k = kind; let f = null, b = null;
  if (k === 'chat') { bubble('user', prompt); b = bubble('assistant', '…'); ta.value = ''; } else f = tile(prompt);
  paintEmpty();
  try {
    const r = await api('/api/app/generate', { kind: k, prompt, history: k === 'chat' ? history : undefined });
    if (k === 'chat') { b.textContent = r.text; history.push({ role: 'user', content: prompt }, { role: 'assistant', content: r.text }); history = history.slice(-20); }
    else {
      const m = document.createElement(k === 'video' && !r.test ? 'video' : 'img');
      m.src = r.url; if (m.tagName === 'VIDEO') { m.controls = true; m.loop = true; m.playsInline = true; m.autoplay = true; m.muted = true; } else m.alt = prompt;
      f.firstChild.replaceWith(m);
      if (/^https:/.test(r.url)) { const a = document.createElement('a'); a.className = 'dl'; a.href = r.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Open'; f.appendChild(a); }
    }
    paintEmpty(); await refresh();
  } catch (x) {
    if (f) f.remove(); if (b) b.textContent = '(Not sent) ' + x.message; paintEmpty();
    err.textContent = x.status === 401 ? 'Sign in first.' : x.message;
    if (x.status === 401) await refresh();
  } finally { busy = false; $('[data-go]').disabled = false; }
});
$('[data-prompt]').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && kind === 'chat') { e.preventDefault(); $('[data-form]').requestSubmit(); } });

// arriving from the landing page's make-it bar: open the right tab with the prompt filled in
{
  const q = new URLSearchParams(location.search), k = q.get('kind'), pr = (q.get('prompt') || '').slice(0, 400);
  if (k && ['image', 'video', 'chat'].includes(k)) { const t = $(`[data-kind="${k}"]`); if (t) t.click(); }
  if (pr) $('[data-prompt]').value = pr;
  if (k || pr) window.history.replaceState(null, '', location.pathname);
}

refresh();
})();

