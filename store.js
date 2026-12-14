// Storage for the credit engine. With DATABASE_URL it uses Postgres (tables in db/*.sql, created on start).
// Without it, a JSON file in DATA_DIR (fine for testing, lost on redeploy unless DATA_DIR is a volume).
// The engine keeps live state in memory (one Railway instance) and every change is written through here.
'use strict';
const fs = require('fs');
const path = require('path');

const TABLES = {
  grants: { key: 'id', cols: { id: 'id', w: 'wallet', c: 'credits', r: 'remaining', at: 'at', until: 'until', test: 'test' } },
  spends: { key: 'id', cols: { id: 'id', w: 'wallet', kind: 'kind', c: 'credits', at: 'at', test: 'test', ok: 'ok' } },
  sessions: { key: 'sid', cols: { sid: 'sid', w: 'wallet', until: 'until' } },
  test: { table: 'test_credits', key: 'w', cols: { w: 'wallet', day: 'day', c: 'credits' } },
  snapshots: { key: 'id', cols: { id: 'id', at: 'at', reason: 'reason', holders: 'holders', counted: 'counted', skipped: 'skipped', budgetUsd: 'budget_usd', source: 'source', given: 'given', bags: 'bags' } },
  claims: { table: 'fee_claims', key: 'signature', cols: { signature: 'signature', at: 'at', sol: 'sol', usd: 'usd', allocatedAt: 'allocated_at' } },
};
const NUM = new Set(['at', 'until', 'c', 'r', 'holders', 'counted', 'skipped', 'given', 'budgetUsd', 'sol', 'usd', 'allocatedAt']);

let pool = null, file = null, mode = 'memory';
const pending = new Map(); // `${t}\0${key}` -> row or null (delete)
let state = null;

function fromRow(t, row) {
  const o = {}; for (const [k, col] of Object.entries(TABLES[t].cols)) { let v = row[col]; if (v != null && NUM.has(k)) v = Number(v); o[k] = v; } return o;
}

async function init(dataDir) {
  const url = String(process.env.DATABASE_URL || '').trim();
  state = { grants: [], spends: [], sessions: {}, test: {}, snapshots: [], claims: [], paused: false, nonces: {} };
  if (url) {
    const { Pool } = require('pg');
    const ssl = /sslmode=disable/.test(url) || /\.railway\.internal|localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: false };
    pool = new Pool({ connectionString: url, ssl, max: 5 });
    const dir = path.join(__dirname, 'db');
    for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) await pool.query(fs.readFileSync(path.join(dir, f), 'utf8'));
    const now = Date.now();
    const q = async (sql, args = []) => (await pool.query(sql, args)).rows;
    state.grants = (await q('SELECT * FROM grants WHERE until > $1', [now])).map(r => fromRow('grants', r));
    state.spends = (await q('SELECT * FROM spends WHERE at > $1', [now - 48 * 3600e3])).map(r => fromRow('spends', r));
    for (const r of await q('SELECT * FROM sessions WHERE until > $1', [now])) { const s = fromRow('sessions', r); state.sessions[s.sid] = s; }
    for (const r of await q('SELECT * FROM test_credits')) { const s = fromRow('test', r); state.test[s.w] = s; }
    state.snapshots = (await q('SELECT * FROM snapshots ORDER BY at DESC LIMIT 3')).map(r => fromRow('snapshots', r)).reverse();
    state.claims = (await q('SELECT * FROM fee_claims WHERE allocated_at IS NULL')).map(r => fromRow('claims', r));
    const p = await q("SELECT value FROM settings WHERE key = 'paused'"); state.paused = !!(p[0] && p[0].value === true);
    mode = 'postgres';
  } else {
    file = path.join(dataDir, 'engine.json');
    try { Object.assign(state, JSON.parse(fs.readFileSync(file, 'utf8'))); } catch { /* first run */ }
    mode = 'file';
  }
  setInterval(() => flush().catch(e => console.warn('[store] flush failed', e.message)), 1000).unref();
  return state;
}

function put(t, row) { pending.set(t + '\0' + row[TABLES[t].key], row); }
function del(t, key) { pending.set(t + '\0' + key, null); }
function setPaused(v) { state.paused = !!v; pending.set('settings\0paused', { v: !!v }); }

let flushing = false;
async function flush() {
  if (flushing || !pending.size) return;
  flushing = true;
  const batch = [...pending.entries()]; pending.clear();
  try {
    if (mode === 'postgres') {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        for (const [k, row] of batch) {
          const [t, key] = k.split('\0');
          if (t === 'settings') { await c.query('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [key, JSON.stringify(row.v)]); continue; }
          const T = TABLES[t], table = T.table || t;
          if (!row) { await c.query(`DELETE FROM ${table} WHERE ${T.cols[T.key]} = $1`, [key]); continue; }
          const ks = Object.keys(T.cols), cols = ks.map(x => T.cols[x]);
          const vals = ks.map(x => x === 'bags' ? JSON.stringify(row[x] || {}) : (row[x] === undefined ? null : row[x]));
          await c.query(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map((_, i) => '$' + (i + 1)).join(',')}) ON CONFLICT (${T.cols[T.key]}) DO UPDATE SET ${cols.filter(x => x !== T.cols[T.key]).map(x => `${x} = EXCLUDED.${x}`).join(',')}`, vals);
        }
        await c.query('COMMIT');
      } catch (e) { await c.query('ROLLBACK').catch(() => {}); for (const [k, v] of batch) if (!pending.has(k)) pending.set(k, v); throw e; }
      finally { c.release(); }
    } else if (mode === 'file') {
      const { nonces, ...keep } = state;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify(keep)); fs.renameSync(file + '.tmp', file);
    }
  } finally { flushing = false; }
}

async function health() { if (mode !== 'postgres') return mode; await pool.query('SELECT 1'); return 'postgres'; }
module.exports = { init, put, del, setPaused, flush, health, get mode() { return mode; } };
