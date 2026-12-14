// Tiny static server for Railway. No dependencies.
// Serves the site, and builds /config.js from Railway variables so the
// contract address and links go live the moment they are filled in.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const engine = require('./engine.js');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 8080;

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.avif': 'image/avif', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml',
};
const COMPRESS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt', '.xml']);
const HIDDEN = new Set(['server.js', 'engine.js', 'store.js', 'db', '.gitignore', 'package.json', 'package-lock.json', 'railway.json', 'README.md', 'VARIABLES.md', 'data']);

// ---- variables -------------------------------------------------------------
const clean = v => (typeof v === 'string' ? v.trim() : '');
const isUrl = v => /^https:\/\/[^\s"'<>]+$/i.test(v);
const isSolanaCA = v => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v);
const placeholder = v => !v || /^(todo|tbd|change[_ ]?me|fill[_ ]?me|none|null|-)$/i.test(v);

function readConfig() {
  const ca = clean(process.env.COIN_CA);
  const cfg = { ca: '', buyUrl: '', xUrl: '', telegramUrl: '', discordUrl: '', chartUrl: '', appUrl: '' };
  if (!placeholder(ca) && isSolanaCA(ca)) cfg.ca = ca;
  const buy = clean(process.env.BUY_URL);
  cfg.buyUrl = isUrl(buy) ? buy : (cfg.ca ? `https://pump.fun/coin/${cfg.ca}` : '');
  const chart = clean(process.env.CHART_URL);
  cfg.chartUrl = isUrl(chart) ? chart : (cfg.ca ? `https://dexscreener.com/solana/${cfg.ca}` : '');
  const x = clean(process.env.X_URL); if (isUrl(x)) cfg.xUrl = x;
  const tg = clean(process.env.TELEGRAM_URL); if (isUrl(tg)) cfg.telegramUrl = tg;
  const dc = clean(process.env.DISCORD_URL); if (isUrl(dc)) cfg.discordUrl = dc;
  const app = clean(process.env.APP_URL); if (isUrl(app) || /^\/[a-z0-9/_-]*$/i.test(app)) cfg.appUrl = app;
  const fw = clean(process.env.FEE_WALLET); if (!placeholder(fw) && isSolanaCA(fw)) cfg.feeWallet = fw;
  return cfg;
}
const cfg0 = readConfig();
console.log('[config]', JSON.stringify({ ca: cfg0.ca ? 'set' : 'missing (shows "drops at launch")', buyUrl: cfg0.buyUrl ? 'set' : 'missing', xUrl: cfg0.xUrl ? 'set' : 'missing', telegramUrl: cfg0.telegramUrl ? 'set' : 'missing', discordUrl: cfg0.discordUrl ? 'set' : 'missing', appUrl: cfg0.appUrl ? 'set' : 'missing' }));
if (clean(process.env.COIN_CA) && !cfg0.ca) console.warn('[config] COIN_CA is set but is not a valid Solana address, so it is ignored');

// ---- helpers ---------------------------------------------------------------
// Security headers on every response, so browsers, wallets and scanners see a locked-down site.
const SECURITY = {
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Content-Security-Policy': [
    "default-src 'self'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:", "img-src 'self' data: blob: https:", "media-src 'self' blob: https:", "connect-src 'self'",
    "frame-src 'none'", "frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", 'upgrade-insecure-requests',
  ].join('; '),
};
function send(req, res, status, type, body, cache) {
  const headers = {
    'Content-Type': type, 'Cache-Control': cache || 'no-cache',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin',
    ...SECURITY,
  };
  const ae = req.headers['accept-encoding'] || '';
  if (body.length > 1024 && /\bgzip\b/.test(ae) && /text|javascript|json|svg|xml/.test(type)) {
    body = zlib.gzipSync(body); headers['Content-Encoding'] = 'gzip'; headers['Vary'] = 'Accept-Encoding';
  }
  headers['Content-Length'] = body.length;
  res.writeHead(status, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
}

const fileCache = new Map();
function readFileCached(p) {
  let hit = fileCache.get(p);
  if (!hit) { hit = fs.readFileSync(p); fileCache.set(p, hit); }
  return hit;
}

function originOf(req) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  return /^[a-z0-9.-]+(:\d+)?$/i.test(host) ? `https://${host}` : '';
}

// ---- live market numbers -----------------------------------------------------
// One upstream call per 20 seconds no matter how many visitors, so a launch rush
// can't get the site rate-limited by DexScreener. Stale data is served if it fails.
let live = { at: 0, body: null, p: null };
// pump.fun creator fee (its help page, Dec 2026): 0.30% on the bonding curve; on PumpSwap it's tiered by market cap
// in SOL: under 420 SOL 0.30%, 420-1470 0.95%, 1470-2460 0.90%, 2460-3440 0.85%, then it scales down. Past 3440 SOL
// we show 0.30% so the estimate never runs high.
function creatorFeeRate(pair, marketCapUsd) {
  if (!pair || pair.dexId !== 'pumpswap') return 0.003;
  const solUsd = Number(pair.priceUsd) / Number(pair.priceNative);
  if (!(solUsd > 0) || !(marketCapUsd > 0)) return 0.003;
  const mcSol = marketCapUsd / solUsd;
  if (mcSol < 420) return 0.003;
  if (mcSol < 1470) return 0.0095;
  if (mcSol < 2460) return 0.009;
  if (mcSol < 3440) return 0.0085;
  return 0.003;
}
async function fetchLive(ca) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 8000);
  try {
    const r = await fetch(`${(process.env.DEX_API_URL || 'https://api.dexscreener.com').replace(/\/$/, '')}/tokens/v1/solana/${ca}`, { signal: ac.signal, headers: { accept: 'application/json', 'user-agent': 'compute-site' } });
    if (!r.ok) throw new Error('dex ' + r.status);
    const pairs = (await r.json()) || [];
    const w = { m5: { buys: 0, sells: 0, vol: 0 }, h1: { buys: 0, sells: 0, vol: 0 }, h6: { buys: 0, sells: 0, vol: 0 }, h24: { buys: 0, sells: 0, vol: 0 } };
    let top = null;
    for (const p of Array.isArray(pairs) ? pairs : []) {
      if (!p || p.baseToken?.address !== ca) continue;
      for (const k of Object.keys(w)) { w[k].buys += p.txns?.[k]?.buys || 0; w[k].sells += p.txns?.[k]?.sells || 0; w[k].vol += p.volume?.[k] || 0; }
      if (!top || (p.liquidity?.usd || 0) > (top.liquidity?.usd || 0)) top = p;
    }
    const marketCap = top?.marketCap || top?.fdv || 0;
    return JSON.stringify({ ok: !!top, vol24: w.h24.vol, windows: w, priceUsd: Number(top?.priceUsd) || 0, marketCap, feeRate: creatorFeeRate(top, marketCap), at: Date.now() });
  } finally { clearTimeout(t); }
}
function getLive(ca) {
  if (live.body && Date.now() - live.at < 20000) return Promise.resolve(live.body);
  if (!live.p) live.p = fetchLive(ca).then(b => { live = { at: Date.now(), body: b, p: null }; return b; })
    .catch(e => { console.warn('[live]', e.message); live.p = null; live.at = Date.now() - 10000; return live.body; });
  return live.p;
}

// ---- server ----------------------------------------------------------------
const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    let p = decodeURIComponent(url.pathname);
    const isApp = p.startsWith('/api/app/');
    if (!isApp && req.method !== 'GET' && req.method !== 'HEAD') return send(req, res, 405, 'text/plain', Buffer.from('method not allowed'));

    const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    const host = String(req.headers.host || '');
    if (proto === 'http' && p !== '/health' && /^[a-z0-9.-]+$/i.test(host) && !/^(localhost|127\.)/.test(host)) {
      res.writeHead(301, { Location: `https://${host}${req.url}` }); return res.end();
    }
    if (isApp) return engine.handle(req, res, p, SECURITY);
    if (p === '/health') return send(req, res, 200, 'text/plain', Buffer.from('ok'));
    if (p === '/robots.txt') { const o = originOf(req); return send(req, res, 200, 'text/plain; charset=utf-8', Buffer.from('User-agent: *\nAllow: /\nDisallow: /api/\n' + (o ? `Sitemap: ${o}/sitemap.xml\n` : '')), 'public, max-age=3600'); }
    if (p === '/sitemap.xml') { const o = originOf(req); return send(req, res, 200, 'application/xml; charset=utf-8', Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${o}/</loc></url></urlset>\n`), 'public, max-age=3600'); }
    if (p === '/api/live') {
      const ca = readConfig().ca;
      if (!ca) return send(req, res, 404, 'application/json', Buffer.from('{"ok":false,"reason":"no CA yet"}'));
      return getLive(ca).then(b => b ? send(req, res, 200, 'application/json', Buffer.from(b), 'public, max-age=10')
        : send(req, res, 503, 'application/json', Buffer.from('{"ok":false}')));
    }
    if (p === '/config.js') {
      const body = `window.SITE_CONFIG=${JSON.stringify(readConfig())};`;
      return send(req, res, 200, 'text/javascript; charset=utf-8', Buffer.from(body), 'no-store');
    }
    if (p.endsWith('/')) p += 'index.html';
    const parts = p.split('/').filter(Boolean);
    if (parts.some(s => s.startsWith('.') || s === 'node_modules') || (parts.length === 1 && HIDDEN.has(parts[0]))) {
      return notFound(req, res);
    }
    let file = path.join(ROOT, ...parts);
    if (!file.startsWith(ROOT + path.sep)) return notFound(req, res);
    let st; try { st = fs.statSync(file); } catch { st = null; }
    if (st && st.isDirectory()) { file = path.join(file, 'index.html'); try { st = fs.statSync(file); } catch { st = null; } }
    if (!st) {
      // clean URLs: /about -> /about.html
      try { const f2 = file + '.html'; st = fs.statSync(f2); file = f2; } catch { return notFound(req, res); }
    }
    const ext = path.extname(file).toLowerCase();
    const type = TYPES[ext] || 'application/octet-stream';
    let body = readFileCached(file);
    if (ext === '.html') {
      const origin = originOf(req);
      if (origin) body = Buffer.from(body.toString('utf8').replace(/https:\/\/continad\.github\.io\/[a-z0-9-]+\//gi, origin + '/'));
      return send(req, res, 200, type, body, 'no-cache');
    }
    const longCache = /^(assets|vendor|fx|img|images|media|fonts)\//.test(parts.join('/')) && !url.search;
    return send(req, res, 200, type, body, longCache ? 'public, max-age=86400' : 'public, max-age=300');
  } catch (e) {
    console.error(e);
    return send(req, res, 500, 'text/plain', Buffer.from('server error'));
  }
});

function notFound(req, res) {
  const f = path.join(ROOT, '404.html');
  if (fs.existsSync(f)) return send(req, res, 404, TYPES['.html'], readFileCached(f));
  // send people home instead of a dead end
  res.writeHead(302, { Location: '/' }); res.end();
}

server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;
engine.start();
server.listen(PORT, '0.0.0.0', () => console.log(`[server] listening on ${PORT}`));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
