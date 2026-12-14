// Tiny static server for Railway. No dependencies.
// Serves the site, and builds /config.js from Railway variables so the
// contract address and links go live the moment they are filled in.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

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
const HIDDEN = new Set(['server.js', 'package.json', 'package-lock.json', 'railway.json', 'README.md']);

// ---- variables -------------------------------------------------------------
const clean = v => (typeof v === 'string' ? v.trim() : '');
const isUrl = v => /^https:\/\/[^\s"'<>]+$/i.test(v);
const isSolanaCA = v => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v);
const placeholder = v => !v || /^(todo|tbd|change[_ ]?me|fill[_ ]?me|none|null|-)$/i.test(v);

function readConfig() {
  const ca = clean(process.env.COIN_CA);
  const cfg = { ca: '', buyUrl: '', xUrl: '', telegramUrl: '', chartUrl: '' };
  if (!placeholder(ca) && isSolanaCA(ca)) cfg.ca = ca;
  const buy = clean(process.env.BUY_URL);
  cfg.buyUrl = isUrl(buy) ? buy : (cfg.ca ? `https://pump.fun/coin/${cfg.ca}` : '');
  const chart = clean(process.env.CHART_URL);
  cfg.chartUrl = isUrl(chart) ? chart : (cfg.ca ? `https://dexscreener.com/solana/${cfg.ca}` : '');
  const x = clean(process.env.X_URL); if (isUrl(x)) cfg.xUrl = x;
  const tg = clean(process.env.TELEGRAM_URL); if (isUrl(tg)) cfg.telegramUrl = tg;
  return cfg;
}
const cfg0 = readConfig();
console.log('[config]', JSON.stringify({ ca: cfg0.ca ? 'set' : 'missing (shows "drops at launch")', buyUrl: cfg0.buyUrl ? 'set' : 'missing', xUrl: cfg0.xUrl ? 'set' : 'missing', telegramUrl: cfg0.telegramUrl ? 'set' : 'missing' }));
if (clean(process.env.COIN_CA) && !cfg0.ca) console.warn('[config] COIN_CA is set but is not a valid Solana address, so it is ignored');

// ---- helpers ---------------------------------------------------------------
function send(req, res, status, type, body, cache) {
  const headers = {
    'Content-Type': type, 'Cache-Control': cache || 'no-cache',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin',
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

// ---- server ----------------------------------------------------------------
const server = http.createServer((req, res) => {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(req, res, 405, 'text/plain', Buffer.from('method not allowed'));
    const url = new URL(req.url, 'http://x');
    let p = decodeURIComponent(url.pathname);

    if (p === '/health') return send(req, res, 200, 'text/plain', Buffer.from('ok'));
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
server.listen(PORT, '0.0.0.0', () => console.log(`[server] listening on ${PORT}`));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
