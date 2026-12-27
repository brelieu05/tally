import 'dotenv/config';
import express from 'express';
import pg from 'pg';
import jwt from 'jsonwebtoken';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { gzipSync } from 'zlib';
import * as webpush from 'web-push';

const { Pool } = pg;
const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;

const JWT_SECRET   = process.env.JWT_SECRET   || 'changeme';
const APP_USERNAME = process.env.APP_USERNAME || 'admin';
const APP_PASSWORD = process.env.APP_PASSWORD || 'password';

const isLocal = !process.env.DATABASE_URL;

const SYNC_API_KEY = process.env.SYNC_API_KEY || null;
const WIDGET_API_KEY = process.env.WIDGET_API_KEY || null;

app.use(express.json({ limit: '10mb' }));

// Gzip text responses (JS/CSS/HTML/JSON). The bundle alone is ~370KB
// uncompressed, ~110KB gzipped. Buffers the response, so it only
// applies to small text payloads, never streams or images.
app.use((req, res, next) => {
  if (!/\bgzip\b/.test(req.headers['accept-encoding'] || '')) return next();
  const chunks = [];
  const write = res.write.bind(res);
  const end = res.end.bind(res);
  res.write = (chunk, ...args) => {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    const cb = args.find(a => typeof a === 'function');
    if (cb) cb();
    return true;
  };
  res.end = (chunk, ...args) => {
    if (chunk && typeof chunk !== 'function') {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const body = Buffer.concat(chunks);
    const type = String(res.getHeader('Content-Type') || '');
    const compressible = /text\/|javascript|json|svg|xml/.test(type);
    if (body.length > 1024 && compressible && !res.getHeader('Content-Encoding')) {
      const gz = gzipSync(body);
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Content-Length', gz.length);
      res.setHeader('Vary', 'Accept-Encoding');
      return end(gz);
    }
    if (body.length) res.setHeader('Content-Length', body.length);
    return end(body.length ? body : undefined);
  };
  next();
});

// ── In-memory store (local dev) ────────────────────────────────
const mem = {
  accounts:   [{ id: 1, name: 'Main', balance_amount: null, balance_as_of: null, balance_updated_at: null }],
  loans:         [],
  nextLoanId:    1,
  budgets:       [],
  nextBudgetId:  1,
  categories: [
    { id: 1, name: 'Food',          color: '#F97316' },
    { id: 2, name: 'Transport',     color: '#3B82F6' },
    { id: 3, name: 'Entertainment', color: '#8B5CF6' },
    { id: 4, name: 'Shopping',      color: '#EC4899' },
    { id: 5, name: 'Bills',         color: '#EAB308' },
    { id: 6, name: 'Health',        color: '#22C55E' },
    { id: 7, name: 'Other',         color: '#6B7280' },
  ],
  expenses:      [],
  splitBills:    {},
  contacts:      [],
  pushSubs:      [],
  ious:          [],
  nextIouId:     1,
  settings:      {},
  nextAccountId: 2,
  nextCatId:     8,
  nextExpId:     1,
};

// ── Postgres pool (production only) ───────────────────────────
let pool;
if (!isLocal) {
  pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
}

// ── Init schema (production only) ─────────────────────────────
async function initDb() {
  if (isLocal) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS categories (
      id    SERIAL PRIMARY KEY,
      name  TEXT UNIQUE NOT NULL,
      color TEXT NOT NULL DEFAULT '#6B7280'
    );
    CREATE TABLE IF NOT EXISTS accounts (
      id         SERIAL PRIMARY KEY,
      name       TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS expenses (
      id          SERIAL PRIMARY KEY,
      amount      NUMERIC(10,2) NOT NULL,
      category    TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      date        DATE NOT NULL,
      type        TEXT NOT NULL DEFAULT 'expense',
      account_id  INTEGER REFERENCES accounts(id) ON DELETE CASCADE,
      created_at  TIMESTAMPTZ DEFAULT NOW()
    );
    ALTER TABLE expenses ADD COLUMN IF NOT EXISTS type       TEXT    NOT NULL DEFAULT 'expense';
    ALTER TABLE expenses ADD COLUMN IF NOT EXISTS account_id INTEGER REFERENCES accounts(id) ON DELETE CASCADE;
    ALTER TABLE expenses ADD COLUMN IF NOT EXISTS external_id TEXT;
    ALTER TABLE accounts ADD COLUMN IF NOT EXISTS balance_amount     NUMERIC(12,2);
    ALTER TABLE accounts ADD COLUMN IF NOT EXISTS balance_as_of      DATE;
    ALTER TABLE accounts ADD COLUMN IF NOT EXISTS balance_updated_at TIMESTAMPTZ;
    ALTER TABLE split_bills ADD COLUMN IF NOT EXISTS version    INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE split_bills ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
    CREATE UNIQUE INDEX IF NOT EXISTS expenses_external_id_key
      ON expenses (external_id) WHERE external_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS expenses_account_date_idx
      ON expenses (account_id, date DESC, created_at DESC);
    CREATE INDEX IF NOT EXISTS split_bills_updated_at_idx
      ON split_bills (updated_at);
    CREATE TABLE IF NOT EXISTS loans (
      id               SERIAL PRIMARY KEY,
      name             TEXT NOT NULL,
      loan_type        TEXT NOT NULL DEFAULT 'unsubsidized',
      original_amount  NUMERIC(12,2) NOT NULL,
      current_balance  NUMERIC(12,2) NOT NULL,
      interest_rate    NUMERIC(6,3) NOT NULL,
      term_months      INTEGER NOT NULL DEFAULT 120,
      monthly_payment  NUMERIC(10,2),
      start_date       DATE,
      status           TEXT NOT NULL DEFAULT 'repayment',
      created_at       TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS split_bills (
      id         TEXT PRIMARY KEY,
      data       JSONB NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS ious (
      id          SERIAL PRIMARY KEY,
      person      TEXT NOT NULL,
      amount      NUMERIC(12,2) NOT NULL,
      note        TEXT NOT NULL DEFAULT '',
      kind        TEXT NOT NULL DEFAULT 'iou',
      external_id TEXT,
      created_at  TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS ious_external_id_key
      ON ious (external_id) WHERE external_id IS NOT NULL;
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      endpoint     TEXT PRIMARY KEY,
      subscription JSONB NOT NULL,
      created_at   TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS app_settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS contacts (
      name       TEXT PRIMARY KEY,
      venmo      TEXT NOT NULL DEFAULT '',
      zelle      TEXT NOT NULL DEFAULT '',
      phone      TEXT NOT NULL DEFAULT '',
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS budgets (
      id         SERIAL PRIMARY KEY,
      account_id INTEGER REFERENCES accounts(id) ON DELETE CASCADE,
      category   TEXT NOT NULL DEFAULT '',
      period     TEXT NOT NULL DEFAULT 'daily',
      amount     NUMERIC(10,2) NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);
  // Seed default account if none exist
  await pool.query(`INSERT INTO accounts (name) SELECT 'Main' WHERE NOT EXISTS (SELECT 1 FROM accounts)`);
  // Assign existing un-owned expenses to the first account
  await pool.query(`UPDATE expenses SET account_id = (SELECT id FROM accounts ORDER BY id LIMIT 1) WHERE account_id IS NULL`);

  const seeds = [
    ['Food','#F97316'],['Transport','#3B82F6'],['Entertainment','#8B5CF6'],
    ['Shopping','#EC4899'],['Bills','#EAB308'],['Health','#22C55E'],['Other','#6B7280'],
  ];
  for (const [name, color] of seeds) {
    await pool.query(
      `INSERT INTO categories (name, color) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING`,
      [name, color]
    );
  }
}

initDb().catch(err => { console.error('DB init failed:', err); process.exit(1); });

// ── Auth ───────────────────────────────────────────────────────
function requireAuth(req, res, next) {
  if (isLocal) return next();
  const header = req.headers['authorization'];
  if (!header?.startsWith('Bearer ')) return res.status(401).json({ error: 'Unauthorized' });
  try {
    jwt.verify(header.slice(7), JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

app.post('/api/login', (req, res) => {
  if (isLocal) {
    const token = jwt.sign({ username: 'local' }, JWT_SECRET, { expiresIn: '30d' });
    return res.json({ token });
  }
  const { username, password } = req.body;
  if (username === APP_USERNAME && password === APP_PASSWORD) {
    const token = jwt.sign({ username }, JWT_SECRET, { expiresIn: '30d' });
    return res.json({ token });
  }
  res.status(401).json({ error: 'Invalid username or password' });
});

// ── Split bills (no auth) ──────────────────────────────────────
app.get('/api/split', requireAuthOrSyncKey, async (req, res) => {
  if (isLocal) {
    const bills = Object.entries(mem.splitBills)
      .map(([id, { data, created_at, version }]) => ({ id, data, created_at, version }))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    return res.json(bills);
  }
  const { rows } = await pool.query(
    'SELECT id, data, created_at, version FROM split_bills ORDER BY created_at DESC'
  );
  res.json(rows);
});

function newSplitId() {
  // 10 chars from a 36-symbol alphabet (~3.6e15) — not enumerable.
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(10);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map(b => alphabet[b % 36]).join('');
}


// Empty, unused splits (created by tapping Share/Text group, then
// abandoned) get swept so they don't pile up in the database. A split
// counts as empty when it has no items and no bill name. Only splits untouched for over an hour are deleted, so a
// split someone is actively setting up is never swept mid-edit.
function isEmptySplit(data) {
  if (!data || typeof data !== 'object') return true;
  const noItems = !Array.isArray(data.items) || data.items.length === 0;
  const noName = !String(data.billName || '').trim();
  // Tax/tip don't count: the client defaults tax to 7.25% on a fresh
  // split, and amounts are meaningless with no items anyway.
  return noItems && noName;
}

async function cleanupEmptySplits() {
  try {
    if (isLocal) {
      const cutoff = Date.now() - 60 * 60 * 1000;
      for (const [id, entry] of Object.entries(mem.splitBills)) {
        if (isEmptySplit(entry.data) && new Date(entry.created_at).getTime() < cutoff) {
          delete mem.splitBills[id];
        }
      }
      return;
    }
    await pool.query(`
      DELETE FROM split_bills
      WHERE updated_at < NOW() - INTERVAL '1 hour'
        AND (data->'items' IS NULL OR jsonb_array_length(data->'items') = 0)
        AND COALESCE(TRIM(data->>'billName'), '') = ''
    `);
  } catch (err) {
    console.error('Empty split cleanup failed:', err.message);
  }
}

app.post('/api/split', async (req, res) => {
  cleanupEmptySplits(); // fire-and-forget sweep of abandoned empty splits
  const data = req.body;
  if (!data || typeof data !== 'object') return res.status(400).json({ error: 'Invalid data' });

  if (isLocal) {
    let id;
    do { id = newSplitId(); } while (mem.splitBills[id]);
    mem.splitBills[id] = { data, created_at: new Date().toISOString(), version: 1 };
    return res.json({ id, version: 1 });
  }

  let id, exists;
  do {
    id = newSplitId();
    const { rows } = await pool.query('SELECT id FROM split_bills WHERE id = $1', [id]);
    exists = rows.length > 0;
  } while (exists);
  await pool.query('INSERT INTO split_bills (id, data) VALUES ($1, $2)', [id, JSON.stringify(data)]);
  res.json({ id, version: 1 });
});

// Optimistic concurrency: clients send baseVersion (the version they last
// saw). If someone else saved in between, the write is rejected with 409
// and the current state, instead of silently clobbering their edits.
app.put('/api/split/:id', async (req, res) => {
  const { baseVersion, ...data } = req.body || {};
  if (!data || typeof data !== 'object') return res.status(400).json({ error: 'Invalid data' });
  if (isLocal) {
    const entry = mem.splitBills[req.params.id];
    if (!entry) return res.status(404).json({ error: 'Not found' });
    if (baseVersion !== undefined && baseVersion !== entry.version) {
      return res.status(409).json({ error: 'Version conflict', version: entry.version, data: entry.data });
    }
    entry.data = data;
    entry.version += 1;
    return res.json({ id: req.params.id, version: entry.version });
  }
  const { rows } = await pool.query('SELECT data, version FROM split_bills WHERE id = $1', [req.params.id]);
  if (rows.length === 0) return res.status(404).json({ error: 'Not found' });
  if (baseVersion !== undefined && baseVersion !== rows[0].version) {
    return res.status(409).json({ error: 'Version conflict', version: rows[0].version, data: rows[0].data });
  }
  const { rows: updated } = await pool.query(
    'UPDATE split_bills SET data = $1, version = version + 1, updated_at = NOW() WHERE id = $2 RETURNING version',
    [JSON.stringify(data), req.params.id]
  );
  res.json({ id: req.params.id, version: updated[0].version });
});

app.delete('/api/split/:id', requireAuth, async (req, res) => {
  if (isLocal) {
    delete mem.splitBills[req.params.id];
    return res.json({ success: true });
  }
  await pool.query('DELETE FROM split_bills WHERE id = $1', [req.params.id]);
  res.json({ success: true });
});

app.get('/api/split/:id', async (req, res) => {
  if (isLocal) {
    const entry = mem.splitBills[req.params.id];
    if (!entry) return res.status(404).json({ error: 'Not found' });
    return res.json({ ...entry.data, version: entry.version });
  }
  const { rows } = await pool.query('SELECT data, version FROM split_bills WHERE id = $1', [req.params.id]);
  if (rows.length === 0) return res.status(404).json({ error: 'Not found' });
  res.json({ ...rows[0].data, version: rows[0].version });
});

// ── Saved contacts (split people: Venmo/Zelle/phone) ──────────
// Server-side so they survive clearing site data and exist on every
// device. The client keeps a localStorage cache and migrates any
// local-only contacts up on first load.
app.get('/api/contacts', requireAuth, async (req, res) => {
  if (isLocal) return res.json([...mem.contacts].sort((a, b) => a.name.localeCompare(b.name)));
  const { rows } = await pool.query('SELECT name, venmo, zelle, phone FROM contacts ORDER BY name');
  res.json(rows);
});

app.put('/api/contacts', requireAuth, async (req, res) => {
  const { name, venmo, zelle, phone } = req.body || {};
  if (!name?.trim()) return res.status(400).json({ error: 'name required' });
  const contact = {
    name: name.trim(),
    venmo: (venmo || '').trim(),
    zelle: (zelle || '').trim(),
    phone: (phone || '').trim(),
  };
  if (isLocal) {
    mem.contacts = [...mem.contacts.filter(c => c.name !== contact.name), contact];
    return res.json(contact);
  }
  const { rows } = await pool.query(
    `INSERT INTO contacts (name, venmo, zelle, phone) VALUES ($1, $2, $3, $4)
     ON CONFLICT (name) DO UPDATE SET venmo = $2, zelle = $3, phone = $4, updated_at = NOW()
     RETURNING name, venmo, zelle, phone`,
    [contact.name, contact.venmo, contact.zelle, contact.phone]
  );
  res.json(rows[0]);
});

app.delete('/api/contacts/:name', requireAuth, async (req, res) => {
  const name = decodeURIComponent(req.params.name);
  if (isLocal) { mem.contacts = mem.contacts.filter(c => c.name !== name); return res.json({ success: true }); }
  await pool.query('DELETE FROM contacts WHERE name = $1', [name]);
  res.json({ success: true });
});

// ── Loans ──────────────────────────────────────────────────────
app.get('/api/loans', requireAuth, async (req, res) => {
  if (isLocal) return res.json([...mem.loans].sort((a, b) => a.id - b.id));
  const { rows } = await pool.query('SELECT * FROM loans ORDER BY created_at');
  res.json(rows);
});

app.post('/api/loans', requireAuth, async (req, res) => {
  const { name, loan_type, original_amount, current_balance, interest_rate, term_months, monthly_payment, start_date, status } = req.body;
  if (!name?.trim() || !original_amount || !current_balance || interest_rate == null) {
    return res.status(400).json({ error: 'name, original_amount, current_balance, interest_rate required' });
  }
  if (isLocal) {
    const loan = {
      id: mem.nextLoanId++, name: name.trim(), loan_type: loan_type || 'unsubsidized',
      original_amount: parseFloat(original_amount), current_balance: parseFloat(current_balance),
      interest_rate: parseFloat(interest_rate), term_months: parseInt(term_months) || 120,
      monthly_payment: monthly_payment ? parseFloat(monthly_payment) : null,
      start_date: start_date || null, status: status || 'repayment',
    };
    mem.loans.push(loan);
    return res.json(loan);
  }
  const { rows } = await pool.query(
    `INSERT INTO loans (name, loan_type, original_amount, current_balance, interest_rate, term_months, monthly_payment, start_date, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [name.trim(), loan_type || 'unsubsidized', parseFloat(original_amount), parseFloat(current_balance),
     parseFloat(interest_rate), parseInt(term_months) || 120,
     monthly_payment ? parseFloat(monthly_payment) : null, start_date || null, status || 'repayment']
  );
  res.json(rows[0]);
});

app.put('/api/loans/:id', requireAuth, async (req, res) => {
  const { name, loan_type, original_amount, current_balance, interest_rate, term_months, monthly_payment, start_date, status } = req.body;
  const id = parseInt(req.params.id);
  if (isLocal) {
    const idx = mem.loans.findIndex(l => l.id === id);
    if (idx === -1) return res.status(404).json({ error: 'Not found' });
    mem.loans[idx] = { ...mem.loans[idx], name: name.trim(), loan_type, original_amount: parseFloat(original_amount),
      current_balance: parseFloat(current_balance), interest_rate: parseFloat(interest_rate),
      term_months: parseInt(term_months) || 120, monthly_payment: monthly_payment ? parseFloat(monthly_payment) : null,
      start_date: start_date || null, status };
    return res.json(mem.loans[idx]);
  }
  const { rows } = await pool.query(
    `UPDATE loans SET name=$1, loan_type=$2, original_amount=$3, current_balance=$4, interest_rate=$5,
     term_months=$6, monthly_payment=$7, start_date=$8, status=$9 WHERE id=$10 RETURNING *`,
    [name.trim(), loan_type, parseFloat(original_amount), parseFloat(current_balance),
     parseFloat(interest_rate), parseInt(term_months) || 120,
     monthly_payment ? parseFloat(monthly_payment) : null, start_date || null, status, id]
  );
  if (rows.length === 0) return res.status(404).json({ error: 'Not found' });
  res.json(rows[0]);
});

app.delete('/api/loans/:id', requireAuth, async (req, res) => {
  const id = parseInt(req.params.id);
  if (isLocal) { mem.loans = mem.loans.filter(l => l.id !== id); return res.json({ success: true }); }
  await pool.query('DELETE FROM loans WHERE id = $1', [id]);
  res.json({ success: true });
});

// ── Accounts ───────────────────────────────────────────────────
app.get('/api/accounts', requireAuth, async (req, res) => {
  if (isLocal) return res.json(mem.accounts.map(({ balance_updated_at, ...a }) => a));
  const { rows } = await pool.query(
    'SELECT id, name, balance_amount, balance_as_of::text AS balance_as_of FROM accounts ORDER BY created_at'
  );
  res.json(rows);
});

// Balance model: an anchor (amount as of a date) stored on the account.
// The balance on any date is the anchor plus net entry flow between the
// anchor date and that date, computed over ALL entries server-side.
// Entries dated the anchor day count only if created after the anchor was
// set, so a same-day re-anchor (manual or bank sync) never double-counts
// entries the anchor already reflects, while later manual entries adjust it.
async function balanceAt(account, targetDate) {
  if (account.balance_amount === null || account.balance_amount === undefined) return null;
  const anchor = parseFloat(account.balance_amount);
  const asOf = String(account.balance_as_of).slice(0, 10);
  const updatedAt = account.balance_updated_at ? new Date(account.balance_updated_at).getTime() : 0;
  const flowOf = e => (e.type === 'income' ? 1 : -1) * parseFloat(e.amount);
  if (isLocal) {
    let flow = 0;
    for (const e of mem.expenses) {
      if (e.account_id !== account.id) continue;
      const d = String(e.date).slice(0, 10);
      if (d > asOf && d <= targetDate) flow += flowOf(e);
      else if (d > targetDate && d <= asOf) flow -= flowOf(e);
      else if (d === asOf && targetDate >= asOf && e.created_at && new Date(e.created_at).getTime() > updatedAt) flow += flowOf(e);
    }
    return Math.round((anchor + flow) * 100) / 100;
  }
  const { rows } = await pool.query(
    `SELECT COALESCE(SUM(
       CASE
         WHEN date > $2::date AND date <= $3::date THEN (CASE WHEN type = 'income' THEN amount ELSE -amount END)
         WHEN date > $3::date AND date <= $2::date THEN -(CASE WHEN type = 'income' THEN amount ELSE -amount END)
         WHEN date = $2::date AND $3::date >= $2::date AND created_at > $4::timestamptz
           THEN (CASE WHEN type = 'income' THEN amount ELSE -amount END)
         ELSE 0
       END), 0) AS flow
     FROM expenses WHERE account_id = $1`,
    [account.id, asOf, targetDate, account.balance_updated_at || '1970-01-01']
  );
  return Math.round((anchor + parseFloat(rows[0].flow)) * 100) / 100;
}

async function getAccount(id) {
  if (isLocal) return mem.accounts.find(a => a.id === id) || null;
  const { rows } = await pool.query(
    'SELECT id, name, balance_amount, balance_as_of::text AS balance_as_of, balance_updated_at FROM accounts WHERE id = $1',
    [id]
  );
  return rows[0] || null;
}

app.get('/api/accounts/:id/balance', requireAuthOrSyncKey, async (req, res) => {
  const account = await getAccount(parseInt(req.params.id));
  if (!account) return res.status(404).json({ error: 'Account not found' });
  const today = new Date().toISOString().slice(0, 10);
  const dates = (req.query.dates || '').split(',').map(s => s.trim()).filter(s => /^\d{4}-\d{2}-\d{2}$/.test(s));
  const at = {};
  for (const d of dates) at[d] = await balanceAt(account, d);
  res.json({
    anchor_amount: account.balance_amount === null ? null : parseFloat(account.balance_amount),
    anchor_as_of: account.balance_as_of ? String(account.balance_as_of).slice(0, 10) : null,
    current: await balanceAt(account, today),
    at,
  });
});

app.put('/api/accounts/:id/balance', requireAuthOrSyncKey, async (req, res) => {
  const id = parseInt(req.params.id);
  const amount = parseFloat(req.body?.amount);
  const asOf = /^\d{4}-\d{2}-\d{2}$/.test(req.body?.as_of || '')
    ? req.body.as_of
    : new Date().toISOString().slice(0, 10);
  if (isNaN(amount)) return res.status(400).json({ error: 'amount required' });
  if (isLocal) {
    const account = mem.accounts.find(a => a.id === id);
    if (!account) return res.status(404).json({ error: 'Account not found' });
    account.balance_amount = amount;
    account.balance_as_of = asOf;
    account.balance_updated_at = new Date().toISOString();
    return res.json({ anchor_amount: amount, anchor_as_of: asOf, current: await balanceAt(account, asOf) });
  }
  const { rowCount } = await pool.query(
    'UPDATE accounts SET balance_amount = $1, balance_as_of = $2, balance_updated_at = NOW() WHERE id = $3',
    [amount, asOf, id]
  );
  if (rowCount === 0) return res.status(404).json({ error: 'Account not found' });
  const account = await getAccount(id);
  res.json({ anchor_amount: amount, anchor_as_of: asOf, current: await balanceAt(account, asOf) });
});

app.post('/api/accounts', requireAuth, async (req, res) => {
  const { name } = req.body;
  if (!name?.trim()) return res.status(400).json({ error: 'Name required' });
  if (isLocal) {
    const account = { id: mem.nextAccountId++, name: name.trim() };
    mem.accounts.push(account);
    return res.json(account);
  }
  const { rows } = await pool.query(
    'INSERT INTO accounts (name) VALUES ($1) RETURNING id, name', [name.trim()]
  );
  res.json(rows[0]);
});

app.delete('/api/accounts/:id', requireAuth, async (req, res) => {
  const id = parseInt(req.params.id);
  if (isLocal) {
    if (mem.accounts.length <= 1) return res.status(400).json({ error: 'Cannot delete last account' });
    mem.accounts = mem.accounts.filter(a => a.id !== id);
    mem.expenses = mem.expenses.filter(e => e.account_id !== id);
    return res.json({ success: true });
  }
  const { rows } = await pool.query('SELECT COUNT(*) FROM accounts');
  if (parseInt(rows[0].count) <= 1) return res.status(400).json({ error: 'Cannot delete last account' });
  await pool.query('DELETE FROM accounts WHERE id = $1', [id]);
  res.json({ success: true });
});

// ── Categories ─────────────────────────────────────────────────
app.get('/api/categories', requireAuth, async (req, res) => {
  if (isLocal) return res.json([...mem.categories].sort((a, b) => a.name.localeCompare(b.name)));
  const { rows } = await pool.query('SELECT id, name, color FROM categories ORDER BY name');
  res.json(rows);
});

app.post('/api/categories', requireAuth, async (req, res) => {
  const { name, color } = req.body;
  if (!name?.trim()) return res.status(400).json({ error: 'Name required' });
  if (isLocal) {
    if (mem.categories.find(c => c.name === name.trim()))
      return res.status(400).json({ error: 'Category already exists' });
    const cat = { id: mem.nextCatId++, name: name.trim(), color: color || '#6B7280' };
    mem.categories.push(cat);
    return res.json(cat);
  }
  try {
    const { rows } = await pool.query(
      `INSERT INTO categories (name, color) VALUES ($1, $2) RETURNING id, name, color`,
      [name.trim(), color || '#6B7280']
    );
    res.json(rows[0]);
  } catch {
    res.status(400).json({ error: 'Category already exists' });
  }
});

app.delete('/api/categories/:id', requireAuth, async (req, res) => {
  if (isLocal) {
    mem.categories = mem.categories.filter(c => c.id !== parseInt(req.params.id));
    return res.json({ success: true });
  }
  await pool.query('DELETE FROM categories WHERE id = $1', [req.params.id]);
  res.json({ success: true });
});


// One round trip for app startup: accounts, categories, the active
// account's latest expenses, and its balance.
app.get('/api/bootstrap', requireAuth, async (req, res) => {
  const requestedId = parseInt(req.query.account_id) || null;
  let accounts, categories;
  if (isLocal) {
    accounts = mem.accounts.map(({ balance_updated_at, ...a }) => a);
    categories = [...mem.categories].sort((a, b) => a.name.localeCompare(b.name));
  } else {
    const [a, c] = await Promise.all([
      pool.query('SELECT id, name, balance_amount, balance_as_of::text AS balance_as_of FROM accounts ORDER BY created_at'),
      pool.query('SELECT id, name, color FROM categories ORDER BY name'),
    ]);
    accounts = a.rows;
    categories = c.rows;
  }
  const account = accounts.find(a => a.id === requestedId) || accounts[0] || null;
  let expenses = [];
  let balance = null;
  if (account) {
    if (isLocal) {
      expenses = mem.expenses
        .filter(e => e.account_id === account.id)
        .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
        .slice(0, 50);
    } else {
      const { rows } = await pool.query(
        'SELECT * FROM expenses WHERE account_id = $1 ORDER BY date DESC, created_at DESC LIMIT 50',
        [account.id]
      );
      expenses = rows;
    }
    const full = await getAccount(account.id);
    const today = new Date().toISOString().slice(0, 10);
    balance = {
      anchor_amount: full.balance_amount === null ? null : parseFloat(full.balance_amount),
      anchor_as_of: full.balance_as_of ? String(full.balance_as_of).slice(0, 10) : null,
      current: await balanceAt(full, today),
    };
  }
  res.json({ accounts, categories, account_id: account?.id ?? null, expenses, balance });
});

// ── Expenses ───────────────────────────────────────────────────
app.get('/api/expenses', requireAuth, async (req, res) => {
  const account_id = parseInt(req.query.account_id);
  if (!account_id) return res.status(400).json({ error: 'account_id required' });
  if (isLocal) {
    const { start, end } = req.query;
    let exps = mem.expenses.filter(e => e.account_id === account_id);
    if (start && end) {
      exps = exps.filter(e => e.date >= start && e.date <= end);
    } else {
      exps = exps.slice(0, 50);
    }
    return res.json(exps.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id));
  }
  const { start, end } = req.query;
  if (start && end) {
    const { rows } = await pool.query(
      `SELECT * FROM expenses WHERE account_id = $1 AND date >= $2 AND date <= $3 ORDER BY date DESC, created_at DESC`,
      [account_id, start, end]
    );
    res.json(rows);
  } else {
    const { rows } = await pool.query(
      `SELECT * FROM expenses WHERE account_id = $1 ORDER BY date DESC, created_at DESC LIMIT 50`,
      [account_id]
    );
    res.json(rows);
  }
});

app.post('/api/expenses', requireAuth, async (req, res) => {
  const { amount, category, description, date, type = 'expense', account_id } = req.body;
  if (!amount || !date || !account_id) return res.status(400).json({ error: 'Amount, date, and account_id required' });
  if (type === 'expense' && !category) return res.status(400).json({ error: 'Category required for expenses' });
  if (isLocal) {
    const exp = { id: mem.nextExpId++, amount: parseFloat(amount), category: category || '', description: description?.trim() || '', date, type, account_id: parseInt(account_id), created_at: new Date().toISOString() };
    mem.expenses.unshift(exp);
    return res.json(exp);
  }
  const { rows } = await pool.query(
    `INSERT INTO expenses (amount, category, description, date, type, account_id) VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, amount, category, description, date, type, account_id`,
    [parseFloat(amount), category || '', description?.trim() || '', date, type, parseInt(account_id)]
  );
  res.json(rows[0]);
});

app.put('/api/expenses/:id', requireAuth, async (req, res) => {
  const { amount, category, description, date, type } = req.body;
  const id = parseInt(req.params.id);
  if (isLocal) {
    const idx = mem.expenses.findIndex(e => e.id === id);
    if (idx === -1) return res.status(404).json({ error: 'Not found' });
    mem.expenses[idx] = { ...mem.expenses[idx], amount: parseFloat(amount), category: category ?? '', description: description ?? '', date, type: type ?? 'expense' };
    return res.json(mem.expenses[idx]);
  }
  const { rows } = await pool.query(
    'UPDATE expenses SET amount=$1, category=$2, description=$3, date=$4, type=$5 WHERE id=$6 RETURNING *',
    [parseFloat(amount), category ?? '', description ?? '', date, type ?? 'expense', id]
  );
  res.json(rows[0]);
});

app.delete('/api/expenses/:id', requireAuth, async (req, res) => {
  if (isLocal) {
    mem.expenses = mem.expenses.filter(e => e.id !== parseInt(req.params.id));
    return res.json({ success: true });
  }
  await pool.query('DELETE FROM expenses WHERE id = $1', [req.params.id]);
  res.json({ success: true });
});


// ── Bulk expense ingest (auto-sync) ────────────────────────────
// Accepts { account_id, expenses: [{ amount, category, description, date, type?, external_id }] }.
// Rows whose external_id already exists are skipped, so re-running a sync
// never creates duplicates. Returns { inserted, skipped }.
function requireAuthOrSyncKey(req, res, next) {
  const header = req.headers['authorization'];
  if (SYNC_API_KEY && header === `Bearer ${SYNC_API_KEY}`) return next();
  return requireAuth(req, res, next);
}

app.post('/api/expenses/bulk', requireAuthOrSyncKey, async (req, res) => {
  const { account_id, expenses } = req.body || {};
  if (!account_id || !Array.isArray(expenses)) {
    return res.status(400).json({ error: 'account_id and expenses array required' });
  }
  const aid = parseInt(account_id);
  let inserted = 0, skipped = 0;

  for (const e of expenses) {
    const amount = parseFloat(e.amount);
    if (!amount || !e.date) { skipped++; continue; }
    const row = {
      amount,
      category: e.category || 'Other',
      description: (e.description || '').trim(),
      date: e.date,
      type: e.type || 'expense',
      external_id: e.external_id || null,
    };
    if (isLocal) {
      if (row.external_id && mem.expenses.some(x => x.external_id === row.external_id)) { skipped++; continue; }
      mem.expenses.unshift({ id: mem.nextExpId++, ...row, account_id: aid, created_at: new Date().toISOString() });
      inserted++;
    } else {
      const { rowCount } = await pool.query(
        `INSERT INTO expenses (amount, category, description, date, type, account_id, external_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (external_id) WHERE external_id IS NOT NULL DO NOTHING`,
        [row.amount, row.category, row.description, row.date, row.type, aid, row.external_id]
      );
      if (rowCount > 0) inserted++; else skipped++;
    }
  }
  res.json({ inserted, skipped });
});

// ── Weekly breakdown ───────────────────────────────────────────
app.get('/api/expenses/weekly', requireAuth, async (req, res) => {
  const { week_start, account_id } = req.query;
  if (!week_start || !account_id) return res.status(400).json({ error: 'week_start and account_id required' });
  const aid = parseInt(account_id);

  if (isLocal) {
    const weekEnd = new Date(week_start);
    weekEnd.setDate(weekEnd.getDate() + 6);
    const weekEndStr = weekEnd.toISOString().slice(0, 10);
    const exps = mem.expenses.filter(e => e.account_id === aid && e.date >= week_start && e.date <= weekEndStr && e.type !== 'income');

    const byDayMap = {};
    const byCatMap = {};
    let total = 0;
    for (const e of exps) {
      byDayMap[e.date] = (byDayMap[e.date] || 0) + parseFloat(e.amount);
      if (!byCatMap[e.category]) byCatMap[e.category] = { total: 0, count: 0 };
      byCatMap[e.category].total += parseFloat(e.amount);
      byCatMap[e.category].count++;
      total += parseFloat(e.amount);
    }
    const byDay = Object.entries(byDayMap).map(([date, t]) => ({ date, total: t })).sort((a, b) => a.date.localeCompare(b.date));
    const byCategory = Object.entries(byCatMap).map(([category, v]) => ({ category, ...v })).sort((a, b) => b.total - a.total);
    return res.json({ byDay, byCategory, total });
  }

  const [byDay, byCategory, total] = await Promise.all([
    pool.query(
      `SELECT date::text, SUM(amount) AS total FROM expenses
       WHERE account_id = $2 AND date >= $1::date AND date <= $1::date + INTERVAL '6 days' AND type = 'expense'
       GROUP BY date ORDER BY date`, [week_start, aid]
    ),
    pool.query(
      `SELECT category, SUM(amount) AS total, COUNT(*) AS count FROM expenses
       WHERE account_id = $2 AND date >= $1::date AND date <= $1::date + INTERVAL '6 days' AND type = 'expense'
       GROUP BY category ORDER BY total DESC`, [week_start, aid]
    ),
    pool.query(
      `SELECT COALESCE(SUM(amount), 0) AS total FROM expenses
       WHERE account_id = $2 AND date >= $1::date AND date <= $1::date + INTERVAL '6 days' AND type = 'expense'`, [week_start, aid]
    ),
  ]);
  res.json({ byDay: byDay.rows, byCategory: byCategory.rows, total: total.rows[0].total });
});

// ── Monthly breakdown ──────────────────────────────────────────
app.get('/api/expenses/monthly', requireAuth, async (req, res) => {
  const { year, month, account_id } = req.query;
  if (!year || !month || !account_id) return res.status(400).json({ error: 'year, month, and account_id required' });
  const ym = `${year}-${String(month).padStart(2, '0')}`;
  const aid = parseInt(account_id);

  if (isLocal) {
    const exps = mem.expenses.filter(e => e.account_id === aid && e.date.slice(0, 7) === ym && e.type !== 'income');
    const byCatMap = {};
    const byWeekMap = {};
    let total = 0;
    for (const e of exps) {
      if (!byCatMap[e.category]) byCatMap[e.category] = { total: 0, count: 0 };
      byCatMap[e.category].total += parseFloat(e.amount);
      byCatMap[e.category].count++;
      const weekNum = Math.floor((parseInt(e.date.slice(8, 10)) - 1) / 7) + 1;
      byWeekMap[weekNum] = (byWeekMap[weekNum] || 0) + parseFloat(e.amount);
      total += parseFloat(e.amount);
    }
    const byCategory = Object.entries(byCatMap).map(([category, v]) => ({ category, ...v })).sort((a, b) => b.total - a.total);
    const byWeek = Object.entries(byWeekMap).map(([week_num, t]) => ({ week_num: parseInt(week_num), total: t })).sort((a, b) => a.week_num - b.week_num);
    return res.json({ byCategory, byWeek, total });
  }

  const [byCategory, byWeek, total] = await Promise.all([
    pool.query(
      `SELECT category, SUM(amount) AS total, COUNT(*) AS count FROM expenses
       WHERE account_id = $2 AND TO_CHAR(date, 'YYYY-MM') = $1 AND type = 'expense' GROUP BY category ORDER BY total DESC`, [ym, aid]
    ),
    pool.query(
      `SELECT ((EXTRACT(DAY FROM date)::int - 1) / 7) + 1 AS week_num, SUM(amount) AS total
       FROM expenses WHERE account_id = $2 AND TO_CHAR(date, 'YYYY-MM') = $1 AND type = 'expense' GROUP BY week_num ORDER BY week_num`, [ym, aid]
    ),
    pool.query(
      `SELECT COALESCE(SUM(amount), 0) AS total FROM expenses WHERE account_id = $2 AND TO_CHAR(date, 'YYYY-MM') = $1 AND type = 'expense'`, [ym, aid]
    ),
  ]);
  res.json({ byCategory: byCategory.rows, byWeek: byWeek.rows, total: total.rows[0].total });
});

// ── Budgets ────────────────────────────────────────────────────
app.get('/api/budgets', requireAuth, async (req, res) => {
  const account_id = parseInt(req.query.account_id);
  if (!account_id) return res.status(400).json({ error: 'account_id required' });
  if (isLocal) {
    return res.json(mem.budgets.filter(b => b.account_id === account_id));
  }
  const { rows } = await pool.query(
    'SELECT * FROM budgets WHERE account_id = $1 ORDER BY created_at',
    [account_id]
  );
  res.json(rows);
});

app.post('/api/budgets', requireAuth, async (req, res) => {
  const { account_id, category = '', period = 'daily', amount } = req.body;
  if (!account_id || !amount) return res.status(400).json({ error: 'account_id and amount required' });
  if (isLocal) {
    const budget = { id: mem.nextBudgetId++, account_id: parseInt(account_id), category, period, amount: parseFloat(amount) };
    mem.budgets.push(budget);
    return res.json(budget);
  }
  const { rows } = await pool.query(
    'INSERT INTO budgets (account_id, category, period, amount) VALUES ($1, $2, $3, $4) RETURNING *',
    [parseInt(account_id), category, period, parseFloat(amount)]
  );
  res.json(rows[0]);
});

app.put('/api/budgets/:id', requireAuth, async (req, res) => {
  const { category = '', period, amount } = req.body;
  const id = parseInt(req.params.id);
  if (isLocal) {
    const idx = mem.budgets.findIndex(b => b.id === id);
    if (idx === -1) return res.status(404).json({ error: 'Not found' });
    mem.budgets[idx] = { ...mem.budgets[idx], category, period, amount: parseFloat(amount) };
    return res.json(mem.budgets[idx]);
  }
  const { rows } = await pool.query(
    'UPDATE budgets SET category=$1, period=$2, amount=$3 WHERE id=$4 RETURNING *',
    [category, period, parseFloat(amount), id]
  );
  if (rows.length === 0) return res.status(404).json({ error: 'Not found' });
  res.json(rows[0]);
});

app.delete('/api/budgets/:id', requireAuth, async (req, res) => {
  const id = parseInt(req.params.id);
  if (isLocal) {
    mem.budgets = mem.budgets.filter(b => b.id !== id);
    return res.json({ success: true });
  }
  await pool.query('DELETE FROM budgets WHERE id = $1', [id]);
  res.json({ success: true });
});

// ── Widget summary (read-only, for Scriptable home-screen widgets) ──
// Auth: WIDGET_API_KEY (read-only, safe to store on the phone), the sync
// key, or a login JWT. Pass ?today=YYYY-MM-DD in the phone's timezone so
// week/month boundaries match local time.
function requireWidgetAuth(req, res, next) {
  const header = req.headers['authorization'];
  if (WIDGET_API_KEY && header === `Bearer ${WIDGET_API_KEY}`) return next();
  return requireAuthOrSyncKey(req, res, next);
}

app.get('/api/widget/summary', requireWidgetAuth, async (req, res) => {
  const accountId = parseInt(req.query.account_id) || 1;
  const todayStr = /^\d{4}-\d{2}-\d{2}$/.test(req.query.today || '')
    ? req.query.today
    : new Date().toISOString().slice(0, 10);
  const today = new Date(todayStr + 'T00:00:00Z');
  const monday = new Date(today);
  monday.setUTCDate(today.getUTCDate() - ((today.getUTCDay() + 6) % 7));
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const fmt = d => d.toISOString().slice(0, 10);
  const rangeStart = fmt(monday < monthStart ? monday : monthStart);

  const account = await getAccount(accountId);
  if (!account) return res.status(404).json({ error: 'Account not found' });

  let rows, catRows;
  if (isLocal) {
    rows = mem.expenses.filter(e => e.account_id === accountId && String(e.date).slice(0, 10) >= rangeStart);
    catRows = mem.categories;
  } else {
    rows = (await pool.query(
      'SELECT amount, category, description, date::text AS date, type FROM expenses WHERE account_id = $1 AND date >= $2 ORDER BY date DESC, created_at DESC',
      [accountId, rangeStart]
    )).rows;
    catRows = (await pool.query('SELECT name, color FROM categories')).rows;
  }
  const colorOf = name => catRows.find(c => c.name === name)?.color || '#6B7280';

  function summarize(startStr, endStr) {
    const inRange = rows.filter(e => {
      const d = String(e.date).slice(0, 10);
      return d >= startStr && d <= endStr;
    });
    const spent = inRange.filter(e => e.type !== 'income').reduce((s, e) => s + parseFloat(e.amount), 0);
    const income = inRange.filter(e => e.type === 'income').reduce((s, e) => s + parseFloat(e.amount), 0);
    // Variable spending excludes fixed costs (rent, utilities in Bills)
    // — this is what the weekly budget pace is measured against.
    const variableSpent = inRange
      .filter(e => e.type !== 'income' && e.category !== 'Rent' && e.category !== 'Bills')
      .reduce((s, e) => s + parseFloat(e.amount), 0);
    const byCat = {};
    for (const e of inRange) {
      if (e.type === 'income') continue;
      byCat[e.category] = (byCat[e.category] || 0) + parseFloat(e.amount);
    }
    return {
      start: startStr,
      end: endStr,
      spent: Math.round(spent * 100) / 100,
      income: Math.round(income * 100) / 100,
      net: Math.round((income - spent) * 100) / 100,
      variable_spent: Math.round(variableSpent * 100) / 100,
      variable_net_out: Math.round((variableSpent - income) * 100) / 100,
      by_category: Object.entries(byCat)
        .map(([category, total]) => ({ category, total: Math.round(total * 100) / 100, color: colorOf(category) }))
        .sort((a, b) => b.total - a.total),
    };
  }

  const recent = [...rows]
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .slice(0, 5)
    .map(e => ({
      description: e.description,
      amount: parseFloat(e.amount),
      type: e.type,
      category: e.category,
      date: String(e.date).slice(0, 10),
    }));

  res.json({
    balance: {
      current: await balanceAt(account, todayStr),
      anchor_as_of: account.balance_as_of ? String(account.balance_as_of).slice(0, 10) : null,
    },
    week: { ...summarize(fmt(monday), fmt(sunday)), budget: parseFloat(process.env.WEEKLY_BUDGET) || 300 },
    month: summarize(fmt(monthStart), todayStr),
    recent,
  });
});



// ── People: who owes whom ──────────────────────────────────────
// Balances net unpaid split shares against manual IOUs/payments.
// Positive net = they owe Brendan; negative = Brendan owes them.
const MY_NAME = process.env.MY_NAME || 'Brendan';

function splitShares(data) {
  const people = (data.people || []).filter(Boolean);
  const items = data.items || [];
  if (!people.length || !items.length) return {};
  const subtotal = items.reduce((s, i) => s + (parseFloat(i.price) || 0), 0);
  if (subtotal <= 0) return {};
  const amount = (value, mode, base) => {
    const v = String(value ?? '').trim() ? parseFloat(value) || 0 : 0;
    return mode === '$' ? v : base * v / 100;
  };
  const discount = Math.min(amount(data.discount, data.discountMode, subtotal), subtotal);
  const discounted = subtotal - discount;
  const tax = amount(data.tax, data.taxMode, discounted);
  const tip = amount(data.tip, data.tipMode, discounted);
  const grand = discounted + tax + tip;
  const raw = {};
  for (const person of people) {
    let personSub = 0;
    for (const item of items) {
      const assignees = (item.assignedTo && item.assignedTo.length) ? item.assignedTo : people;
      if (assignees.includes(person)) personSub += (parseFloat(item.price) || 0) / assignees.length;
    }
    const share = personSub / subtotal;
    raw[person] = personSub - share * discount + share * tax + share * tip;
  }
  const totalCents = Math.round(grand * 100);
  const floors = {};
  for (const p of people) floors[p] = Math.floor(raw[p] * 100);
  let remainder = totalCents - Object.values(floors).reduce((s, c) => s + c, 0);
  const byFrac = [...people].sort((a, b) => (raw[b] * 100 - floors[b]) - (raw[a] * 100 - floors[a]));
  const cents = { ...floors };
  for (const p of byFrac) {
    if (remainder <= 0) break;
    cents[p] += 1;
    remainder -= 1;
  }
  return Object.fromEntries(people.map(p => [p, cents[p] / 100]));
}

async function computePeopleBalances() {
  let bills, ious;
  if (isLocal) {
    bills = Object.entries(mem.splitBills).map(([id, e]) => ({ id, data: e.data, created_at: e.created_at }));
    ious = mem.ious;
  } else {
    bills = (await pool.query('SELECT id, data, created_at FROM split_bills')).rows;
    ious = (await pool.query('SELECT id, person, amount, note, kind, created_at FROM ious ORDER BY created_at')).rows;
  }
  const byPerson = {};
  const add = (name, item) => {
    if (!name || name === MY_NAME) return;
    (byPerson[name] ||= { name, net: 0, items: [] });
    byPerson[name].net = Math.round((byPerson[name].net + item.amount) * 100) / 100;
    byPerson[name].items.push(item);
  };
  for (const bill of bills) {
    const data = bill.data || {};
    const shares = splitShares(data);
    const paidStatus = data.paidStatus || {};
    const label = data.billName || 'Split';
    const date = new Date(bill.created_at).toISOString();
    if (data.paidBy === MY_NAME) {
      for (const [person, share] of Object.entries(shares)) {
        if (person === MY_NAME || paidStatus[person] || share <= 0) continue;
        add(person, { type: 'split', label, amount: share, date, split_id: bill.id });
      }
    } else if (data.paidBy && shares[MY_NAME] > 0 && !paidStatus[MY_NAME]) {
      add(data.paidBy, { type: 'split', label, amount: -shares[MY_NAME], date, split_id: bill.id });
    }
  }
  for (const iou of ious) {
    add(iou.person, {
      type: iou.kind, id: iou.id, label: iou.note || (iou.kind === 'payment' ? 'Payment' : 'IOU'),
      amount: parseFloat(iou.amount), date: new Date(iou.created_at).toISOString(),
    });
  }
  const now = Date.now();
  const people = Object.values(byPerson)
    .filter(p => Math.abs(p.net) >= 0.005)
    .map(p => {
      const open = p.items.filter(i => Math.sign(i.amount) === Math.sign(p.net));
      const oldest = open.length ? Math.min(...open.map(i => new Date(i.date).getTime())) : now;
      return { ...p, oldest_days: Math.max(0, Math.floor((now - oldest) / 86400000)),
               items: p.items.sort((a, b) => new Date(b.date) - new Date(a.date)) };
    })
    .sort((a, b) => Math.abs(b.net) - Math.abs(a.net));
  return {
    people,
    total_owed_to_me: Math.round(people.filter(p => p.net > 0).reduce((s, p) => s + p.net, 0) * 100) / 100,
    total_i_owe: Math.round(-people.filter(p => p.net < 0).reduce((s, p) => s + p.net, 0) * 100) / 100,
  };
}

app.get('/api/people', requireAuthOrSyncKey, async (req, res) => {
  res.json(await computePeopleBalances());
});

app.post('/api/ious', requireAuth, async (req, res) => {
  const { person, amount, note } = req.body || {};
  const amt = parseFloat(amount);
  if (!person?.trim() || !amt) return res.status(400).json({ error: 'person and amount required' });
  if (isLocal) {
    const iou = { id: mem.nextIouId++, person: person.trim(), amount: amt, note: note || '', kind: 'iou', created_at: new Date().toISOString() };
    mem.ious.push(iou);
    return res.json(iou);
  }
  const { rows } = await pool.query(
    'INSERT INTO ious (person, amount, note) VALUES ($1, $2, $3) RETURNING *',
    [person.trim(), amt, note || '']
  );
  res.json(rows[0]);
});

// Record a payment against a person's balance. Amount is positive;
// direction follows the sign of their current net. external_id
// dedupes auto-matched bank payments from the sync helper.
app.post('/api/ious/payment', requireAuthOrSyncKey, async (req, res) => {
  const { person, amount, note, external_id } = req.body || {};
  const amt = Math.abs(parseFloat(amount));
  if (!person?.trim() || !amt) return res.status(400).json({ error: 'person and amount required' });
  const { people } = await computePeopleBalances();
  const entry = people.find(p => p.name === person.trim());
  const signed = entry && entry.net < 0 ? amt : -amt;
  if (isLocal) {
    if (external_id && mem.ious.some(i => i.external_id === external_id)) {
      return res.json({ success: true, deduped: true });
    }
    const iou = { id: mem.nextIouId++, person: person.trim(), amount: signed, note: note || 'Payment', kind: 'payment', external_id: external_id || null, created_at: new Date().toISOString() };
    mem.ious.push(iou);
    return res.json(iou);
  }
  const { rows } = await pool.query(
    `INSERT INTO ious (person, amount, note, kind, external_id) VALUES ($1, $2, $3, 'payment', $4)
     ON CONFLICT (external_id) WHERE external_id IS NOT NULL DO NOTHING RETURNING *`,
    [person.trim(), signed, note || 'Payment', external_id || null]
  );
  res.json(rows[0] || { success: true, deduped: true });
});

app.delete('/api/ious/:id', requireAuth, async (req, res) => {
  const id = parseInt(req.params.id);
  if (isLocal) { mem.ious = mem.ious.filter(i => i.id !== id); return res.json({ success: true }); }
  await pool.query('DELETE FROM ious WHERE id = $1', [id]);
  res.json({ success: true });
});

// ── Web Push notifications ─────────────────────────────────────
// VAPID keys come from env if set; otherwise generated once and
// stored in app_settings so no manual setup is needed.
let vapidKeys = null;
async function getVapidKeys() {
  if (vapidKeys) return vapidKeys;
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    vapidKeys = { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
  } else if (isLocal) {
    if (!mem.settings.vapid) mem.settings.vapid = JSON.stringify(webpush.generateVAPIDKeys());
    vapidKeys = JSON.parse(mem.settings.vapid);
  } else {
    const { rows } = await pool.query("SELECT value FROM app_settings WHERE key = 'vapid_keys'");
    if (rows.length) {
      vapidKeys = JSON.parse(rows[0].value);
    } else {
      vapidKeys = webpush.generateVAPIDKeys();
      await pool.query(
        "INSERT INTO app_settings (key, value) VALUES ('vapid_keys', $1) ON CONFLICT (key) DO NOTHING",
        [JSON.stringify(vapidKeys)]
      );
      const { rows: check } = await pool.query("SELECT value FROM app_settings WHERE key = 'vapid_keys'");
      vapidKeys = JSON.parse(check[0].value);
    }
  }
  webpush.setVapidDetails('mailto:brendanlieu05@gmail.com', vapidKeys.publicKey, vapidKeys.privateKey);
  return vapidKeys;
}

async function pushToAll(title, body, url = '/') {
  await getVapidKeys();
  let subs;
  if (isLocal) {
    subs = mem.pushSubs;
  } else {
    subs = (await pool.query('SELECT subscription FROM push_subscriptions')).rows.map(r => r.subscription);
  }
  let sent = 0;
  for (const sub of subs) {
    try {
      await webpush.sendNotification(sub, JSON.stringify({ title, body, url }));
      sent++;
    } catch (err) {
      if (err.statusCode === 410 || err.statusCode === 404) {
        if (isLocal) mem.pushSubs = mem.pushSubs.filter(s => s.endpoint !== sub.endpoint);
        else await pool.query('DELETE FROM push_subscriptions WHERE endpoint = $1', [sub.endpoint]);
      } else {
        console.error('Push failed:', err.statusCode || err.message);
      }
    }
  }
  return sent;
}

app.get('/api/push/vapid-public-key', requireAuth, async (req, res) => {
  const keys = await getVapidKeys();
  res.json({ publicKey: keys.publicKey });
});

app.post('/api/push-subscribe', requireAuth, async (req, res) => {
  const sub = req.body;
  if (!sub?.endpoint) return res.status(400).json({ error: 'subscription required' });
  if (isLocal) {
    mem.pushSubs = [...mem.pushSubs.filter(s => s.endpoint !== sub.endpoint), sub];
  } else {
    await pool.query(
      'INSERT INTO push_subscriptions (endpoint, subscription) VALUES ($1, $2) ON CONFLICT (endpoint) DO UPDATE SET subscription = EXCLUDED.subscription',
      [sub.endpoint, JSON.stringify(sub)]
    );
  }
  res.json({ success: true });
});

app.post('/api/push/test', requireAuth, async (req, res) => {
  const sent = await pushToAll('tally', 'Notifications are working.');
  res.json({ sent });
});

// Midweek budget pace: computes net variable spending vs the weekly
// budget and pushes a notification only when trending over (or when
// force is set). Called by the Wednesday cron via the sync key; the
// caller passes its local date so "today" is Brendan's today.
app.post('/api/push/pace-check', requireAuthOrSyncKey, async (req, res) => {
  const todayStr = /^\d{4}-\d{2}-\d{2}$/.test(req.body?.today || '')
    ? req.body.today
    : new Date().toISOString().slice(0, 10);
  const accountId = parseInt(req.body?.account_id) || 1;
  const today = new Date(todayStr + 'T00:00:00Z');
  const monday = new Date(today);
  monday.setUTCDate(today.getUTCDate() - ((today.getUTCDay() + 6) % 7));
  const mondayStr = monday.toISOString().slice(0, 10);

  let rows;
  if (isLocal) {
    rows = mem.expenses.filter(e => e.account_id === accountId
      && String(e.date).slice(0, 10) >= mondayStr && String(e.date).slice(0, 10) <= todayStr);
  } else {
    rows = (await pool.query(
      'SELECT amount, category, type FROM expenses WHERE account_id = $1 AND date >= $2 AND date <= $3',
      [accountId, mondayStr, todayStr]
    )).rows;
  }
  const variableSpent = rows
    .filter(e => e.type !== 'income' && e.category !== 'Rent' && e.category !== 'Bills')
    .reduce((s, e) => s + parseFloat(e.amount), 0);
  const income = rows.filter(e => e.type === 'income')
    .reduce((s, e) => s + parseFloat(e.amount), 0);
  const netOut = Math.round((variableSpent - income) * 100) / 100;
  const budget = parseFloat(process.env.WEEKLY_BUDGET) || 300;
  const daysElapsed = ((today.getUTCDay() + 6) % 7) + 1;
  const daysLeft = 7 - daysElapsed;
  const projected = Math.round(netOut / daysElapsed * 7 * 100) / 100;
  const remaining = Math.round((budget - netOut) * 100) / 100;
  const alert = netOut > budget || projected > budget * 1.1;

  let sent = 0;
  if (alert || req.body?.force) {
    const money = n => '$' + Math.abs(n).toFixed(2);
    const body = netOut > budget
      ? `Already ${money(-remaining)} over the ${money(budget)} budget at ${money(netOut)} net this week.`
      : `${money(netOut)} net so far, on pace for ${money(projected)} vs ${money(budget)} budget. ${money(daysLeft ? remaining / daysLeft : remaining)}/day left to land on budget.`;
    sent = await pushToAll('Budget pace', body);
  }
  res.json({ alert, sent, net_out: netOut, projected, remaining, budget, days_elapsed: daysElapsed, days_left: daysLeft });
});

// ── Serve frontend ─────────────────────────────────────────────
// HTML and the service worker must never be cached: a stale index.html
// points at hashed bundles that no longer exist after a deploy, which
// renders a blank page. Hashed assets are safe to cache forever.
app.use(express.static(join(__dirname, 'dist'), {
  setHeaders(res, filePath) {
    if (/\/(assets)\//.test(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    } else if (/\.(html|js|json|webmanifest)$/.test(filePath)) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  },
}));
app.get('*', (req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(join(__dirname, 'dist', 'index.html'));
});

app.listen(PORT, () => console.log(`Tally server on http://localhost:${PORT} (${isLocal ? 'local mode' : 'production'})`));
