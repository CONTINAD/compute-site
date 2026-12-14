// Compute credit engine. Zero dependencies (Node 18+).
// Hourly holder snapshot -> credit grants by bag share -> holders sign in with a wallet
// signature and spend credits on image, video and chat.
//
// SAFE BY DEFAULT: ENGINE_LIVE is off, so no AI provider is ever called (outputs are test
// placeholders) and nothing touches funds. This file never claims fees, holds a private key
// or sends a transaction. Fee claiming stays in the $BAGMAS-style claimer (see compute-engine/SPEC.md).
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const env = (k, d = '') => String(process.env[k] || '').trim() || d;
const num = (k, d) => { const n = Number(env(k)); return Number.isFinite(n) && n > 0 ? n : d; };
const ADDR = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const LIVE = env('ENGINE_LIVE') === 'true';
const RPC = env('SOLANA_RPC_URL', 'https://api.mainnet-beta.solana.com');
const DEX = env('DEX_API_URL', 'https://api.dexscreener.com').replace(/\/$/, '');
const DATA = path.resolve(env('DATA_DIR', path.join(__dirname, 'data')));
const COST = { image: num('COST_IMAGE', 4), video: num('COST_VIDEO', 150), chat: num('COST_CHAT', 1) }; // credits, 1 credit = $0.01
const LIMIT = { image: num('LIMIT_IMAGE_PER_HOUR', 30), video: num('LIMIT_VIDEO_PER_HOUR', 3), chat: num('LIMIT_CHAT_PER_HOUR', 60) };
const TTL_H = num('GRANT_TTL_HOURS', 24);
const TEST_CREDITS = LIVE ? 0 : num('TEST_CREDITS', 200);

// ---------- base58 + ed25519 (signature check and on-curve test, no libraries) ----------
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58decode(s) {
  let n = 0n;
  for (const c of s) { const i = B58.indexOf(c); if (i < 0) throw new Error('bad base58'); n = n * 58n + BigInt(i); }
  const bytes = [];
  while (n > 0n) { bytes.unshift(Number(n & 255n)); n >>= 8n; }
  for (const c of s) { if (c === '1') bytes.unshift(0); else break; }
  return Buffer.from(bytes);
}
function verifySig(wallet, message, sigB58) {
  try {
    const pub = b58decode(wallet), sig = b58decode(sigB58);
    if (pub.length !== 32 || sig.length !== 64) return false;
    const key = crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: pub.toString('base64url') }, format: 'jwk' });
    return crypto.verify(null, Buffer.from(message, 'utf8'), key, sig);
  } catch { return false; }
}
// Program-owned accounts (bonding curve, AMM pools, vaults) have off-curve owners. Real wallets are on the curve.
const P = 2n ** 255n - 19n, D = (-121665n * modInv(121666n)) % P;
function modPow(b, e) { let r = 1n; b %= P; if (b < 0n) b += P; while (e > 0n) { if (e & 1n) r = r * b % P; b = b * b % P; e >>= 1n; } return r; }
function modInv(a) { return modPow(((a % P) + P) % P, P - 2n); }
function isOnCurve(addr) {
  try {
    const b = b58decode(addr); if (b.length !== 32) return false;
    const c = Buffer.from(b); c[31] &= 0x7f;
    let y = 0n; for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(c[i]);
    if (y >= P) return false;
    const y2 = y * y % P, u = (y2 - 1n + P) % P, v = (((D + P) % P) * y2 + 1n) % P;
    const x2 = u * modInv(v) % P;
    if (x2 === 0n) return true;
    return modPow(x2, (P - 1n) / 2n) === 1n; // x2 must be a square
  } catch { return false; }
}

// ---------- storage: Postgres with DATABASE_URL, else a JSON file (see store.js) ----------
const store = require('./store.js');
let S = null;
const id = () => crypto.randomBytes(9).toString('base64url');

// ---------- config ----------
function cfg() {
  const ca = env('COIN_CA'), fee = env('FEE_WALLET');
  const excl = new Set(env('EXCLUDED_WALLETS').split(/[\s,]+/).filter(a => ADDR.test(a)));
  if (ADDR.test(fee)) excl.add(fee);
  return { ca: ADDR.test(ca) ? ca : '', excl };
}

// ---------- chain reads (read only) ----------
async function rpc(method, params) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 60000);
  try {
    const r = await fetch(RPC, { method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    const j = await r.json(); if (j.error) throw new Error(method + ': ' + (j.error.message || 'rpc error'));
    return j.result;
  } finally { clearTimeout(t); }
}
async function holders(mint) {
  const opts = p => [p, { encoding: 'jsonParsed', filters: p.startsWith('Tokenz') ? [{ memcmp: { offset: 0, bytes: mint } }] : [{ dataSize: 165 }, { memcmp: { offset: 0, bytes: mint } }] }];
  const lists = await Promise.all(['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'].map(p => rpc('getProgramAccounts', opts(p)).catch(e => { console.warn('[engine] holders', e.message); return []; })));
  const by = new Map();
  for (const acc of lists.flat()) {
    const info = acc?.account?.data?.parsed?.info; if (!info || info.mint !== mint) continue;
    const amt = Number(info.tokenAmount?.uiAmount || 0); if (!(amt > 0)) continue;
    by.set(info.owner, (by.get(info.owner) || 0) + amt);
  }
  return by;
}
// pump.fun creator fee by stage (its help page, Dec 2026); past 3440 SOL we use 0.30% so estimates never run high
function feeRate(pair, mc) {
  if (!pair || pair.dexId !== 'pumpswap') return 0.003;
  const sol = Number(pair.priceUsd) / Number(pair.priceNative); const m = sol > 0 ? mc / sol : 0;
  return m < 420 ? 0.003 : m < 1470 ? 0.0095 : m < 2460 ? 0.009 : m < 3440 ? 0.0085 : 0.003;
}
async function estHourFeesUsd(ca) {
  const r = await fetch(`${DEX}/tokens/v1/solana/${ca}`, { headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error('dex ' + r.status);
  let vol = 0, top = null;
  for (const p of (await r.json()) || []) { if (p?.baseToken?.address !== ca) continue; vol += p.volume?.h1 || 0; if (!top || (p.liquidity?.usd || 0) > (top.liquidity?.usd || 0)) top = p; }
  return vol * feeRate(top, top?.marketCap || top?.fdv || 0);
}

// ---------- the hourly split ----------
let running = false;
async function snapshot(reason = 'hourly') {
  const { ca, excl } = cfg();
  if (!ca || running || S.paused) return { ok: false, reason: !ca ? 'no COIN_CA' : running ? 'busy' : 'paused' };
  running = true;
  try {
    const by = await holders(ca);
    const prev = S.snapshots.length ? new Map(Object.entries(S.snapshots[S.snapshots.length - 1].bags)) : null;
    const bags = {}, weights = {};
    let W = 0, skipped = 0;
    for (const [owner, amt] of by) {
      if (excl.has(owner) || !isOnCurve(owner)) { skipped++; continue; }
      bags[owner] = amt;
      // a wallet counts with the lower of this and the last snapshot, so buying right before a split and dumping after earns nothing
      const w = prev ? Math.min(amt, Number(prev.get(owner) || 0)) : amt;
      if (w > 0) { weights[owner] = w; W += w; }
    }
    // budget: LIVE = claimed fees the claimer recorded (FEE_BUDGET_FILE); test = an estimate from DexScreener volume
    let budgetUsd = 0, source = 'estimate', used = [];
    if (LIVE) { used = S.claims.filter(c => !c.allocatedAt); budgetUsd = used.reduce((a, c) => a + c.usd, 0) * num('SPEND_SHARE', 1); source = 'claimed fees'; }
    else budgetUsd = await estHourFeesUsd(ca).catch(() => 0);
    const cap = num('MAX_HOURLY_BUDGET_USD', 0); if (cap) budgetUsd = Math.min(budgetUsd, cap);
    const cents = Math.floor(budgetUsd * 100);
    const at = Date.now(), until = at + TTL_H * 3600e3;
    let given = 0;
    if (W > 0 && cents > 0) for (const [w, x] of Object.entries(weights)) {
      const c = Math.floor(cents * x / W); if (c >= 1) { const g = { id: id(), w, c, r: c, at, until, test: !LIVE }; S.grants.push(g); store.put('grants', g); given += c; }
    }
    if (given > 0) for (const c of used) { c.allocatedAt = at; store.put('claims', c); }
    S.claims = S.claims.filter(c => !c.allocatedAt);
    const snap = { id: id(), at, reason, holders: Object.keys(bags).length, counted: Object.keys(weights).length, skipped, budgetUsd, source, given, bags };
    S.snapshots.push(snap); store.put('snapshots', snap);
    if (S.snapshots.length > 3) S.snapshots = S.snapshots.slice(-3);
    S.grants = S.grants.filter(g => g.until > at);
    console.log(`[engine] split: ${Object.keys(weights).length} wallets, ${given} credits from $${budgetUsd.toFixed(2)} (${source})`);
    return { ok: true, counted: Object.keys(weights).length, given, budgetUsd, source };
  } catch (e) { console.warn('[engine] snapshot failed', e.message); return { ok: false, reason: e.message }; }
  finally { running = false; }
}
function schedule() {
  const now = new Date(), next = new Date(now); next.setUTCMinutes(0, 0, 0); next.setUTCHours(next.getUTCHours() + 1);
  const jitter = Math.floor(Math.random() * 50) * 60e3 + 5 * 60e3; // a random minute between :05 and :55
  setTimeout(() => { snapshot('hourly').finally(schedule); }, next - now + jitter);
  return next.getTime();
}

// ---------- balances ----------
// grants carry what's left (r); spending eats the oldest live grant first, expired grants go back to the pool
function refreshTest(w) {
  if (LIVE || !TEST_CREDITS) return;
  const day = new Date().toISOString().slice(0, 10), t = S.test[w];
  if (!t || t.day !== day) { S.test[w] = { w, day, c: TEST_CREDITS }; store.put('test', S.test[w]); }
}
function balance(w) {
  refreshTest(w);
  const now = Date.now();
  const real = S.grants.filter(g => g.w === w && g.until > now).reduce((a, g) => a + (g.r ?? g.c), 0);
  const test = !LIVE ? (S.test[w]?.c || 0) : 0;
  return { credits: real + test, real, test };
}
function take(w, cost) { // returns an undo function
  const now = Date.now(), used = [];
  if (!LIVE && (S.test[w]?.c || 0) >= cost) { S.test[w].c -= cost; store.put('test', S.test[w]); return () => { S.test[w].c += cost; store.put('test', S.test[w]); }; }
  let left = cost;
  for (const g of S.grants.filter(g => g.w === w && g.until > now).sort((x, y) => x.at - y.at)) {
    const r = g.r ?? g.c, d = Math.min(r, left); g.r = r - d; left -= d; used.push([g, d]); store.put('grants', g); if (!left) break;
  }
  return () => { for (const [g, d] of used) { g.r += d; store.put('grants', g); } };
}
function share(w) {
  const s = S.snapshots[S.snapshots.length - 1]; if (!s) return null;
  const total = Object.values(s.bags).reduce((a, b) => a + b, 0);
  return total > 0 && s.bags[w] ? s.bags[w] / total : 0;
}

// ---------- generation ----------
const BLOCK = /\b(child|children|kid|kids|minor|minors|underage|teen|teens|preteen|loli|shota|schoolgirl|schoolboy)\b[\s\S]{0,60}\b(nude|naked|sex|sexual|porn|nsfw|explicit|lingerie)\b|\b(nude|naked|sex|sexual|porn|nsfw|explicit)\b[\s\S]{0,60}\b(child|children|kid|kids|minor|minors|underage|teen|teens|preteen|loli|shota)\b/i;
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function testCard(kind, prompt) {
  const p = esc(prompt.slice(0, 90));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="768" height="768" viewBox="0 0 768 768"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#CFE8FB"/><stop offset="1" stop-color="#5BB6F5"/></linearGradient></defs><rect width="768" height="768" rx="48" fill="url(#g)"/><text x="384" y="330" text-anchor="middle" font-family="system-ui,sans-serif" font-size="44" font-weight="800" fill="#0B1B33">Test ${kind}</text><text x="384" y="390" text-anchor="middle" font-family="system-ui,sans-serif" font-size="22" fill="#0B1B33" opacity=".7">${p}</text><text x="384" y="700" text-anchor="middle" font-family="monospace" font-size="18" fill="#0B1B33" opacity=".55">No AI provider is connected yet</text></svg>`;
  return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
}
async function postJson(url, body, headers, ms = 120000) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms);
  try { const r = await fetch(url, { method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error('provider ' + r.status); return j; }
  finally { clearTimeout(t); }
}
async function getJson(url, headers) { const r = await fetch(url, { headers }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error('provider ' + r.status); return j; }
const PROVIDERS = {
  // fal.ai (one key for image and video). Model ids are variables so they can change without code.
  async image(prompt) {
    const j = await postJson(`https://fal.run/${env('IMAGE_MODEL', 'fal-ai/flux/schnell')}`, { prompt, image_size: 'square_hd', num_images: 1, enable_safety_checker: true }, { authorization: 'Key ' + env('FAL_KEY') });
    const url = j?.images?.[0]?.url; if (!/^https:\/\//.test(url || '')) throw new Error('no image'); return { url };
  },
  async video(prompt) {
    const model = env('VIDEO_MODEL'), h = { authorization: 'Key ' + env('FAL_KEY') };
    const q = await postJson(`https://queue.fal.run/${model}`, { prompt }, h);
    for (let i = 0; i < 90; i++) {
      await new Promise(r => setTimeout(r, 4000));
      const st = await getJson(q.status_url, h);
      if (st.status === 'COMPLETED') { const out = await getJson(q.response_url, h); const url = out?.video?.url; if (!/^https:\/\//.test(url || '')) throw new Error('no video'); return { url }; }
      if (st.status === 'FAILED' || st.status === 'ERROR') throw new Error('video failed');
    }
    throw new Error('video timed out');
  },
  // any OpenAI-compatible chat endpoint (OpenRouter by default)
  async chat(prompt, history) {
    const msgs = [{ role: 'system', content: 'You are Compute, a helpful assistant inside the $COMPUTE app. Be concise.' }, ...history.slice(-10), { role: 'user', content: prompt }];
    const j = await postJson(env('CHAT_API_URL', 'https://openrouter.ai/api/v1/chat/completions'), { model: env('CHAT_MODEL'), messages: msgs, max_tokens: 700 }, { authorization: 'Bearer ' + env('CHAT_API_KEY') });
    const text = j?.choices?.[0]?.message?.content; if (!text) throw new Error('no reply'); return { text: String(text).slice(0, 6000) };
  },
};
const ready = kind => kind === 'chat' ? !!(env('CHAT_API_KEY') && env('CHAT_MODEL')) : kind === 'video' ? !!(env('FAL_KEY') && env('VIDEO_MODEL')) : !!env('FAL_KEY');

async function generate(w, kind, prompt, history) {
  if (!COST[kind]) return { status: 400, body: { error: 'Unknown type.' } };
  prompt = String(prompt || '').trim().slice(0, 1200);
  if (!prompt) return { status: 400, body: { error: 'Write a prompt first.' } };
  if (BLOCK.test(prompt)) return { status: 400, body: { error: "That prompt isn't allowed." } };
  if (S.paused) return { status: 503, body: { error: 'The app is paused for a moment.' } };
  const hour = Date.now() - 3600e3;
  if (S.spends.filter(s => s.w === w && s.kind === kind && s.at > hour).length >= LIMIT[kind]) return { status: 429, body: { error: `Hourly ${kind} limit reached. Try again soon.` } };
  if (LIVE && !ready(kind)) return { status: 503, body: { error: `${kind[0].toUpperCase() + kind.slice(1)} isn't switched on yet.` } };
  const cost = COST[kind], bal = balance(w);
  if (bal.credits < cost) return { status: 402, body: { error: `This needs ${cost} credits. You have ${bal.credits}.` } };
  const undo = take(w, cost);
  const rec = { id: id(), w, kind, c: cost, at: Date.now(), test: !LIVE, ok: null };
  S.spends.push(rec); store.put('spends', rec);
  try {
    let out;
    if (LIVE) out = await PROVIDERS[kind](prompt, Array.isArray(history) ? history.filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string').map(m => ({ role: m.role, content: m.content.slice(0, 2000) })) : []);
    else out = kind === 'chat' ? { text: `Test mode: no chat model is connected yet, so this is a stand-in reply. You asked: "${prompt.slice(0, 200)}"` } : { url: testCard(kind, prompt), test: true };
    rec.ok = true; store.put('spends', rec);
    return { status: 200, body: { ok: true, kind, ...out, cost, test: rec.test, balance: balance(w) } };
  } catch (e) {
    rec.ok = false; undo(); store.put('spends', rec);
    console.warn('[engine] generate', kind, e.message);
    return { status: 502, body: { error: 'The AI provider failed. Your credits were not used.' } };
  }
}

// ---------- sign-in ----------
function message(host, w, nonce, issued) {
  return `${host} wants you to sign in with your Solana account:\n${w}\n\nSign in to use your $COMPUTE credits.\n\nURI: https://${host}/app\nVersion: 1\nNonce: ${nonce}\nIssued At: ${issued}\n\nThis request will not trigger a transaction or cost any fees.`;
}
function newNonce(host, w) {
  const nonce = crypto.randomBytes(12).toString('hex'), issued = new Date().toISOString();
  S.nonces[nonce] = { w, host, issued, until: Date.now() + 5 * 60e3 };
  for (const [k, v] of Object.entries(S.nonces)) if (v.until < Date.now()) delete S.nonces[k];
  return { nonce, message: message(host, w, nonce, issued) };
}
function login(host, w, nonce, sig) {
  const n = S.nonces[nonce];
  if (!n || n.until < Date.now() || n.w !== w || n.host !== host) return null;
  delete S.nonces[nonce];
  if (!verifySig(w, message(host, w, nonce, n.issued), sig)) return null;
  const sid = crypto.randomBytes(24).toString('base64url');
  S.sessions[sid] = { sid, w, until: Date.now() + 24 * 3600e3 }; store.put('sessions', S.sessions[sid]);
  for (const [k, v] of Object.entries(S.sessions)) if (v.until < Date.now()) { delete S.sessions[k]; store.del('sessions', k); }
  return sid;
}
function who(req) {
  const m = /(?:^|;\s*)cs=([A-Za-z0-9_-]{20,64})/.exec(req.headers.cookie || ''); if (!m) return null;
  const s = S.sessions[m[1]]; return s && s.until > Date.now() ? { sid: m[1], w: s.w } : null;
}

// ---------- HTTP ----------
function readBody(req, max = 16384) {
  return new Promise((ok, bad) => { let n = 0; const ch = []; req.on('data', c => { n += c.length; if (n > max) { bad(new Error('too big')); req.destroy(); } else ch.push(c); }); req.on('end', () => ok(Buffer.concat(ch).toString('utf8'))); req.on('error', bad); });
}
const hits = new Map();
function limited(ip) {
  const now = Date.now(), x = hits.get(ip) || { t: now, n: 0 };
  if (now - x.t > 60000) { x.t = now; x.n = 0; } x.n++; hits.set(ip, x); if (hits.size > 20000) hits.clear();
  return x.n > num('APP_RATE_PER_MIN', 120);
}
let nextSplit = 0;
function hostOf(req) { const h = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim(); return /^[a-z0-9.-]+(:\d+)?$/i.test(h) ? h : ''; }

async function handle(req, res, p, sec = {}) {
  const json = (status, body, headers = {}) => { const b = Buffer.from(JSON.stringify(body)); res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-length': b.length, ...sec, ...headers }); res.end(b); };
  if (!S) return json(503, { error: 'Starting up. Try again in a moment.' });
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  if (limited(ip)) return json(429, { error: 'Slow down a little.' });
  const host = hostOf(req);
  try {
    if (p === '/api/app/state' && req.method === 'GET') {
      const s = S.snapshots[S.snapshots.length - 1], u = who(req);
      return json(200, {
        live: LIVE, testCredits: !LIVE && TEST_CREDITS > 0, paused: !!S.paused, coin: !!cfg().ca, cost: COST, nextSplit,
        ready: { image: LIVE && ready('image'), video: LIVE && ready('video'), chat: LIVE && ready('chat') },
        lastSplit: s ? { at: s.at, wallets: s.counted, given: s.given, budgetUsd: Math.round(s.budgetUsd * 100) / 100, source: s.source } : null,
        me: u ? { wallet: u.w, share: share(u.w), ...balance(u.w) } : null,
      });
    }
    if (p === '/api/app/nonce' && req.method === 'POST') {
      const b = JSON.parse(await readBody(req) || '{}'); if (!ADDR.test(b.wallet || '') || !host) return json(400, { error: 'That wallet address isn\'t valid.' });
      return json(200, newNonce(host, b.wallet));
    }
    if (p === '/api/app/login' && req.method === 'POST') {
      const b = JSON.parse(await readBody(req) || '{}');
      if (!ADDR.test(b.wallet || '') || !/^[0-9a-f]{24}$/.test(b.nonce || '') || !/^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(b.signature || '')) return json(400, { error: 'Sign-in failed. Try again.' });
      const sid = login(host, b.wallet, b.nonce, b.signature); if (!sid) return json(401, { error: "that signature didn't check out, try again" });
      const secure = /^(localhost|127\.)/.test(host) ? '' : '; Secure';
      return json(200, { ok: true, wallet: b.wallet, ...balance(b.wallet) }, { 'set-cookie': `cs=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400${secure}` });
    }
    if (p === '/api/app/logout' && req.method === 'POST') {
      const u = who(req); if (u) { delete S.sessions[u.sid]; store.del('sessions', u.sid); }
      return json(200, { ok: true }, { 'set-cookie': 'cs=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' });
    }
    if (p === '/api/app/generate' && req.method === 'POST') {
      const u = who(req); if (!u) return json(401, { error: 'Sign in first.' });
      const b = JSON.parse(await readBody(req, 64000) || '{}');
      const r = await generate(u.w, b.kind, b.prompt, b.history); return json(r.status, r.body);
    }
    if (p.startsWith('/api/app/admin/')) {
      const t = env('ADMIN_TOKEN'), given = String(req.headers['x-admin-token'] || '');
      if (!t || t.length < 16 || given.length !== t.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(t))) return json(401, { error: 'no' });
      if (p === '/api/app/admin/state') return json(200, { live: LIVE, storage: await store.health().catch(e => 'error: ' + e.message), unspentClaimsUsd: S.claims.reduce((a, c) => a + c.usd, 0), paused: S.paused, snapshots: S.snapshots.map(({ bags, ...s }) => s), grants: S.grants.length, spends: S.spends.length, sessions: Object.keys(S.sessions).length, nextSplit });
      if (p === '/api/app/admin/pause' && req.method === 'POST') { store.setPaused(true); return json(200, { paused: true }); }
      if (p === '/api/app/admin/resume' && req.method === 'POST') { store.setPaused(false); return json(200, { paused: false }); }
      // the fee claimer reports each confirmed claim here (or writes fee_claims itself); LIVE splits spend them
      if (p === '/api/app/admin/claim' && req.method === 'POST') {
        const b = JSON.parse(await readBody(req) || '{}');
        if (!/^[1-9A-HJ-NP-Za-km-z]{64,100}$/.test(b.signature || '') || !(Number(b.sol) > 0) || !(Number(b.usd) > 0)) return json(400, { error: 'need signature, sol, usd' });
        if (S.claims.some(c => c.signature === b.signature)) return json(200, { ok: true, duplicate: true });
        const c = { signature: b.signature, at: Date.now(), sol: Number(b.sol), usd: Number(b.usd), allocatedAt: null }; S.claims.push(c); store.put('claims', c);
        return json(200, { ok: true });
      }
      if (p === '/api/app/admin/snapshot' && req.method === 'POST') return json(200, await snapshot('manual'));
    }
    return json(404, { error: 'not found' });
  } catch (e) { console.warn('[engine]', e.message); return json(400, { error: 'bad request' }); }
}

async function start() {
  try { S = await store.init(DATA); }
  catch (e) { console.error('[engine] storage failed, app API stays off:', e.message); return; }
  S.spends = S.spends.filter(x => x.at > Date.now() - 48 * 3600e3);
  nextSplit = schedule();
  setInterval(() => { const n = new Date(); n.setUTCMinutes(0, 0, 0); n.setUTCHours(n.getUTCHours() + 1); nextSplit = n.getTime(); }, 60e3);
  console.log(`[engine] ${LIVE ? 'LIVE' : 'TEST MODE (no AI provider calls, test credits only)'}; storage: ${store.mode}`);
}

module.exports = { start, handle, snapshot, _t: { isOnCurve, verifySig, b58decode, message } };
