// Demo mode: a fully in-browser mock of the tally API with seeded
// sample data, so employers can explore the real app at /demo without
// a login and without ever touching Brendan's actual data. Every
// /api/* fetch is answered from memory; refresh reseeds.

function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DAY = 86400000;
function dateStr(daysAgo) {
  const d = new Date(Date.now() - daysAgo * DAY);
  return d.toLocaleDateString('en-CA');
}
function isoDaysAgo(daysAgo) {
  return new Date(Date.now() - daysAgo * DAY).toISOString();
}

let uid = 1;
const item = (name, price, who) => ({ id: `demo-item-${uid++}`, name, price, assignedTo: [who] });

function seed() {
  const rnd = mulberry32(20261226);
  const pick = arr => arr[Math.floor(rnd() * arr.length)];
  const amt = (lo, hi) => Math.round((lo + rnd() * (hi - lo)) * 100) / 100;

  const categories = [
    ['Big Purchases', '#8B5CF6'], ['Bills', '#64748B'], ['Entertainment', '#EC4899'],
    ['Food', '#F97316'], ['Health', '#10B981'], ['Other', '#6B7280'],
    ['Rent', '#0EA5E9'], ['Shopping', '#F59E0B'], ['Transport', '#3B82F6'],
  ].map(([name, color], i) => ({ id: i + 1, name, color }));

  const expenses = [];
  let expId = 1;
  const add = (daysAgo, amount, category, description, type = 'expense') => {
    expenses.push({
      id: expId++, amount, category, description,
      date: dateStr(daysAgo), type, account_id: 1,
      created_at: isoDaysAgo(daysAgo),
    });
  };

  const groceries = ['Trader Joe\'s', 'Safeway', 'H Mart', 'Costco'];
  const eatingOut = ['Chipotle', 'In-N-Out Burger', 'Sushi House', 'Pho Saigon', 'Sweetgreen', 'Taqueria El Farolito'];
  const coffee = ['Blue Bottle Coffee', 'Philz Coffee', 'Starbucks'];
  const shopping = ['Amazon', 'Uniqlo', 'Target', 'REI'];
  const fun = ['AMC Theatres', 'Steam', 'Climbing gym day pass', 'Spotify'];

  for (let d = 62; d >= 0; d--) {
    const date = new Date(Date.now() - d * DAY);
    const dow = date.getDay();
    if (date.getDate() === 1) add(d, 1150, 'Rent', 'Rent');
    if (date.getDate() === 5) add(d, amt(48, 72), 'Bills', 'Electric + water');
    if (date.getDate() === 12) add(d, 17.50, 'Bills', 'Wifi');
    if (d % 14 === 3) add(d, 1850, 'Other', 'Paycheck', 'income');
    if (dow === 6) add(d, amt(52, 96), 'Food', pick(groceries));
    if (rnd() < 0.42) add(d, amt(11, 34), 'Food', pick(eatingOut));
    if (rnd() < 0.38) add(d, amt(4.5, 7.5), 'Food', pick(coffee));
    if (rnd() < 0.16) add(d, amt(9, 26), 'Transport', pick(['Uber', 'Shell', 'Caltrain']));
    if (rnd() < 0.13) add(d, amt(16, 68), 'Shopping', pick(shopping));
    if (rnd() < 0.11) add(d, amt(9, 32), 'Entertainment', pick(fun));
    if (rnd() < 0.05) add(d, amt(15, 40), 'Health', pick(['CVS Pharmacy', 'Therapy copay']));
  }
  // A couple of split reimbursements landing as income
  add(2, 36.42, 'Other', 'Maya Chen', 'income');
  add(9, 22.15, 'Other', 'Jordan Lee', 'income');

  const splits = {
    demoDinner01: {
      version: 3, created_at: isoDaysAgo(4),
      data: {
        billName: 'Sushi House dinner',
        people: ['Brendan', 'Maya Chen', 'Jordan Lee', 'Priya Patel'],
        items: [
          item('Salmon nigiri set', 24.00, 'Brendan'),
          item('Tuna roll combo', 21.50, 'Maya Chen'),
          item('Spicy ramen', 18.75, 'Jordan Lee'),
          item('Veggie maki set', 16.25, 'Priya Patel'),
          item('Edamame (shared)', 8.00, 'Brendan'),
          item('Miso soup x4', 12.00, 'Maya Chen'),
        ],
        tax: '8.63', taxMode: '%', tip: '18', tipMode: '%',
        discount: '', discountMode: '%',
        paidBy: 'Brendan', venmo: '@demo-user', zelle: '555-0100',
        paidStatus: { 'Maya Chen': true },
      },
    },
    demoBrunch02: {
      version: 2, created_at: isoDaysAgo(11),
      data: {
        billName: 'Weekend brunch',
        people: ['Brendan', 'Sam Rivera', 'Maya Chen'],
        items: [
          item('Avocado toast', 15.00, 'Brendan'),
          item('Breakfast burrito', 16.50, 'Sam Rivera'),
          item('Pancakes', 13.00, 'Maya Chen'),
          item('Cold brew x3', 16.50, 'Brendan'),
        ],
        tax: '8.63', taxMode: '%', tip: '20', tipMode: '%',
        discount: '', discountMode: '%',
        paidBy: 'Sam Rivera', venmo: '@sam-rivera', zelle: '',
        paidStatus: {},
      },
    },
    demoGroceries3: {
      version: 4, created_at: isoDaysAgo(18),
      data: {
        billName: 'Costco run',
        people: ['Brendan', 'Jordan Lee'],
        items: [
          item('Paper towels', 21.99, 'Brendan'),
          item('Chicken thighs', 18.44, 'Jordan Lee'),
          item('Rice 25lb', 16.99, 'Brendan'),
          item('Laundry detergent', 19.99, 'Jordan Lee'),
        ],
        tax: '7.25', taxMode: '%', tip: '', tipMode: '%',
        discount: '', discountMode: '%',
        paidBy: 'Brendan', venmo: '@demo-user', zelle: '555-0100',
        paidStatus: { 'Jordan Lee': true },
      },
    },
  };

  return {
    accounts: [{ id: 1, name: 'Main', balance_amount: 4280.55, balance_as_of: dateStr(0), balance_updated_at: new Date().toISOString() }],
    categories,
    expenses,
    nextExpId: expId,
    budgets: [
      { id: 1, account_id: 1, category: 'Food', period: 'weekly', amount: 185 },
      { id: 2, account_id: 1, category: 'Shopping', period: 'weekly', amount: 65 },
      { id: 3, account_id: 1, category: 'Entertainment', period: 'weekly', amount: 30 },
    ],
    nextBudgetId: 4,
    loans: [{
      id: 1, name: 'Federal student loan', loan_type: 'unsubsidized',
      original_amount: 5500, current_balance: 4210.36, interest_rate: 5.5,
      term_months: 120, monthly_payment: 59.68, start_date: dateStr(400), status: 'repayment',
    }],
    nextLoanId: 2,
    contacts: [
      { name: 'Maya Chen', venmo: '@maya-chen', zelle: '555-0111', phone: '555-0111' },
      { name: 'Jordan Lee', venmo: '@jordan-lee', zelle: '', phone: '555-0122' },
      { name: 'Priya Patel', venmo: '@priya-patel', zelle: '', phone: '' },
      { name: 'Sam Rivera', venmo: '@sam-rivera', zelle: '555-0133', phone: '555-0133' },
    ],
    splits,
    ious: [
      { id: 1, person: 'Priya Patel', amount: 14.00, note: 'Concert ticket deposit', kind: 'iou', created_at: isoDaysAgo(6) },
    ],
    nextIouId: 2,
  };
}

// Exact-cent split shares, mirroring the server's math.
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
    for (const it of items) {
      const assignees = (it.assignedTo && it.assignedTo.length) ? it.assignedTo : people;
      if (assignees.includes(person)) personSub += (parseFloat(it.price) || 0) / assignees.length;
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

function peopleBalances(db) {
  const byPerson = {};
  const add = (name, entry) => {
    if (!name || name === 'Brendan') return;
    (byPerson[name] ||= { name, net: 0, items: [] });
    byPerson[name].net = Math.round((byPerson[name].net + entry.amount) * 100) / 100;
    byPerson[name].items.push(entry);
  };
  for (const [id, bill] of Object.entries(db.splits)) {
    const data = bill.data || {};
    const shares = splitShares(data);
    const paidStatus = data.paidStatus || {};
    const label = data.billName || 'Split';
    if (data.paidBy === 'Brendan') {
      for (const [person, share] of Object.entries(shares)) {
        if (person === 'Brendan' || paidStatus[person] || share <= 0) continue;
        add(person, { type: 'split', label, amount: share, date: bill.created_at, split_id: id });
      }
    } else if (data.paidBy && shares.Brendan > 0 && !paidStatus.Brendan) {
      add(data.paidBy, { type: 'split', label, amount: -shares.Brendan, date: bill.created_at, split_id: id });
    }
  }
  for (const iou of db.ious) {
    add(iou.person, {
      type: iou.kind, id: iou.id,
      label: iou.note || (iou.kind === 'payment' ? 'Payment' : 'IOU'),
      amount: iou.amount, date: iou.created_at,
    });
  }
  const now = Date.now();
  const people = Object.values(byPerson)
    .filter(p => Math.abs(p.net) >= 0.005)
    .map(p => {
      const open = p.items.filter(i => Math.sign(i.amount) === Math.sign(p.net));
      const oldest = open.length ? Math.min(...open.map(i => new Date(i.date).getTime())) : now;
      return {
        ...p,
        oldest_days: Math.max(0, Math.floor((now - oldest) / DAY)),
        items: p.items.sort((a, b) => new Date(b.date) - new Date(a.date)),
      };
    })
    .sort((a, b) => Math.abs(b.net) - Math.abs(a.net));
  return {
    people,
    total_owed_to_me: Math.round(people.filter(p => p.net > 0).reduce((s, p) => s + p.net, 0) * 100) / 100,
    total_i_owe: Math.round(-people.filter(p => p.net < 0).reduce((s, p) => s + p.net, 0) * 100) / 100,
  };
}

function balanceAt(db, account, targetDate) {
  const anchor = parseFloat(account.balance_amount);
  const asOf = account.balance_as_of;
  const updatedAt = new Date(account.balance_updated_at).getTime();
  let flow = 0;
  for (const e of db.expenses) {
    if (e.account_id !== account.id) continue;
    const f = (e.type === 'income' ? 1 : -1) * parseFloat(e.amount);
    if (e.date > asOf && e.date <= targetDate) flow += f;
    else if (e.date > targetDate && e.date <= asOf) flow -= f;
    else if (e.date === asOf && targetDate >= asOf && new Date(e.created_at).getTime() > updatedAt) flow += f;
  }
  return Math.round((anchor + flow) * 100) / 100;
}

export function installDemoMock() {
  const db = seed();
  const realFetch = window.fetch.bind(window);

  const json = (data, status = 200) => new Response(JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json' },
  });
  const sortedExpenses = () => [...db.expenses]
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);

  window.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url, window.location.origin);
    if (!url.pathname.startsWith('/api/')) return realFetch(input, init);
    const method = (init.method || 'GET').toUpperCase();
    const body = init.body ? JSON.parse(init.body) : {};
    const path = url.pathname;
    const q = url.searchParams;

    // Bootstrap / accounts / categories
    if (path === '/api/bootstrap') {
      const account = db.accounts[0];
      return json({
        accounts: db.accounts.map(({ balance_updated_at, ...a }) => a),
        categories: [...db.categories].sort((a, b) => a.name.localeCompare(b.name)),
        account_id: account.id,
        expenses: sortedExpenses().slice(0, 50),
        balance: {
          anchor_amount: account.balance_amount,
          anchor_as_of: account.balance_as_of,
          current: balanceAt(db, account, dateStr(0)),
        },
      });
    }
    if (path === '/api/accounts' && method === 'GET') {
      return json(db.accounts.map(({ balance_updated_at, ...a }) => a));
    }
    if (path === '/api/accounts' && method === 'POST') {
      const account = { id: Math.max(...db.accounts.map(a => a.id)) + 1, name: body.name, balance_amount: null, balance_as_of: null, balance_updated_at: new Date().toISOString() };
      db.accounts.push(account);
      return json(account);
    }
    const balMatch = path.match(/^\/api\/accounts\/(\d+)\/balance$/);
    if (balMatch) {
      const account = db.accounts.find(a => a.id === parseInt(balMatch[1])) || db.accounts[0];
      if (method === 'PUT') {
        account.balance_amount = parseFloat(body.amount);
        account.balance_as_of = body.as_of;
        account.balance_updated_at = new Date().toISOString();
        return json({ success: true });
      }
      const out = {
        anchor_amount: account.balance_amount,
        anchor_as_of: account.balance_as_of,
        current: balanceAt(db, account, dateStr(0)),
      };
      const dates = q.get('dates');
      if (dates) {
        out.at = {};
        for (const d of dates.split(',')) out.at[d] = balanceAt(db, account, d);
      }
      return json(out);
    }
    const acctMatch = path.match(/^\/api\/accounts\/(\d+)$/);
    if (acctMatch && method === 'DELETE') {
      db.accounts = db.accounts.filter(a => a.id !== parseInt(acctMatch[1]));
      return json({ success: true });
    }
    if (path === '/api/categories' && method === 'GET') {
      return json([...db.categories].sort((a, b) => a.name.localeCompare(b.name)));
    }
    if (path === '/api/categories' && method === 'POST') {
      const cat = { id: Math.max(0, ...db.categories.map(c => c.id)) + 1, name: body.name.trim(), color: body.color || '#6B7280' };
      db.categories.push(cat);
      return json(cat);
    }
    const catMatch = path.match(/^\/api\/categories\/(\d+)$/);
    if (catMatch && method === 'DELETE') {
      db.categories = db.categories.filter(c => c.id !== parseInt(catMatch[1]));
      return json({ success: true });
    }

    // Expenses
    if (path === '/api/expenses/weekly') {
      const start = q.get('week_start');
      const end = new Date(start); end.setDate(end.getDate() + 6);
      const endStr = end.toISOString().slice(0, 10);
      const exps = db.expenses.filter(e => e.date >= start && e.date <= endStr && e.type !== 'income');
      const byDayMap = {}, byCatMap = {};
      let total = 0;
      for (const e of exps) {
        byDayMap[e.date] = (byDayMap[e.date] || 0) + e.amount;
        (byCatMap[e.category] ||= { total: 0, count: 0 });
        byCatMap[e.category].total += e.amount;
        byCatMap[e.category].count++;
        total += e.amount;
      }
      return json({
        byDay: Object.entries(byDayMap).map(([date, t]) => ({ date, total: t })).sort((a, b) => a.date.localeCompare(b.date)),
        byCategory: Object.entries(byCatMap).map(([category, v]) => ({ category, ...v })).sort((a, b) => b.total - a.total),
        total,
      });
    }
    if (path === '/api/expenses/monthly') {
      const ym = `${q.get('year')}-${String(q.get('month')).padStart(2, '0')}`;
      const exps = db.expenses.filter(e => e.date.slice(0, 7) === ym && e.type !== 'income');
      const byCatMap = {}, byWeekMap = {};
      let total = 0;
      for (const e of exps) {
        (byCatMap[e.category] ||= { total: 0, count: 0 });
        byCatMap[e.category].total += e.amount;
        byCatMap[e.category].count++;
        const weekNum = Math.floor((parseInt(e.date.slice(8, 10)) - 1) / 7) + 1;
        byWeekMap[weekNum] = (byWeekMap[weekNum] || 0) + e.amount;
        total += e.amount;
      }
      return json({
        byCategory: Object.entries(byCatMap).map(([category, v]) => ({ category, ...v })).sort((a, b) => b.total - a.total),
        byWeek: Object.entries(byWeekMap).map(([week_num, t]) => ({ week_num: parseInt(week_num), total: t })).sort((a, b) => a.week_num - b.week_num),
        total,
      });
    }
    if (path === '/api/expenses' && method === 'GET') {
      const start = q.get('start'), end = q.get('end');
      let exps = sortedExpenses();
      if (start && end) exps = exps.filter(e => e.date >= start && e.date <= end);
      else exps = exps.slice(0, 50);
      return json(exps);
    }
    if (path === '/api/expenses' && method === 'POST') {
      const exp = {
        id: db.nextExpId++, amount: parseFloat(body.amount), category: body.category || '',
        description: (body.description || '').trim(), date: body.date,
        type: body.type || 'expense', account_id: parseInt(body.account_id) || 1,
        created_at: new Date().toISOString(),
      };
      db.expenses.push(exp);
      return json(exp);
    }
    const expMatch = path.match(/^\/api\/expenses\/(\d+)$/);
    if (expMatch && method === 'PUT') {
      const idx = db.expenses.findIndex(e => e.id === parseInt(expMatch[1]));
      if (idx === -1) return json({ error: 'Not found' }, 404);
      db.expenses[idx] = { ...db.expenses[idx], amount: parseFloat(body.amount), category: body.category ?? '', description: body.description ?? '', date: body.date, type: body.type ?? 'expense' };
      return json(db.expenses[idx]);
    }
    if (expMatch && method === 'DELETE') {
      db.expenses = db.expenses.filter(e => e.id !== parseInt(expMatch[1]));
      return json({ success: true });
    }

    // Budgets / loans
    if (path === '/api/budgets' && method === 'GET') return json(db.budgets);
    if (path === '/api/budgets' && method === 'POST') {
      const budget = { id: db.nextBudgetId++, account_id: 1, category: body.category || '', period: body.period || 'weekly', amount: parseFloat(body.amount) };
      db.budgets.push(budget);
      return json(budget);
    }
    const budgetMatch = path.match(/^\/api\/budgets\/(\d+)$/);
    if (budgetMatch && method === 'PUT') {
      const b = db.budgets.find(x => x.id === parseInt(budgetMatch[1]));
      if (b) Object.assign(b, { category: body.category ?? b.category, period: body.period ?? b.period, amount: parseFloat(body.amount) });
      return json(b || { error: 'Not found' }, b ? 200 : 404);
    }
    if (budgetMatch && method === 'DELETE') {
      db.budgets = db.budgets.filter(x => x.id !== parseInt(budgetMatch[1]));
      return json({ success: true });
    }
    if (path === '/api/loans' && method === 'GET') return json(db.loans);
    if (path === '/api/loans' && method === 'POST') {
      const loan = { id: db.nextLoanId++, ...body };
      db.loans.push(loan);
      return json(loan);
    }
    const loanMatch = path.match(/^\/api\/loans\/(\d+)$/);
    if (loanMatch && method === 'PUT') {
      const l = db.loans.find(x => x.id === parseInt(loanMatch[1]));
      if (l) Object.assign(l, body);
      return json(l || { error: 'Not found' }, l ? 200 : 404);
    }
    if (loanMatch && method === 'DELETE') {
      db.loans = db.loans.filter(x => x.id !== parseInt(loanMatch[1]));
      return json({ success: true });
    }

    // Splits
    if (path === '/api/split' && method === 'GET') {
      return json(Object.entries(db.splits)
        .map(([id, s]) => ({ id, data: s.data, version: s.version, created_at: s.created_at }))
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at)));
    }
    if (path === '/api/split' && method === 'POST') {
      const id = 'demo' + Math.random().toString(36).slice(2, 9);
      db.splits[id] = { version: 1, created_at: new Date().toISOString(), data: body };
      return json({ id, version: 1 });
    }
    const splitMatch = path.match(/^\/api\/split\/(\w+)$/);
    if (splitMatch) {
      const entry = db.splits[splitMatch[1]];
      if (method === 'GET') {
        if (!entry) return json({ error: 'Not found' }, 404);
        return json({ ...entry.data, version: entry.version });
      }
      if (method === 'PUT') {
        if (!entry) return json({ error: 'Not found' }, 404);
        if (body.baseVersion !== undefined && body.baseVersion !== entry.version) {
          return json({ error: 'conflict', version: entry.version, data: entry.data }, 409);
        }
        const { baseVersion, ...data } = body;
        entry.data = data;
        entry.version += 1;
        return json({ success: true, version: entry.version });
      }
      if (method === 'DELETE') {
        delete db.splits[splitMatch[1]];
        return json({ success: true });
      }
    }

    // Contacts
    if (path === '/api/contacts' && method === 'GET') return json(db.contacts);
    if (path === '/api/contacts' && method === 'PUT') {
      const existing = db.contacts.find(c => c.name === body.name);
      if (existing) Object.assign(existing, body);
      else db.contacts.push({ name: body.name, venmo: body.venmo || '', zelle: body.zelle || '', phone: body.phone || '' });
      return json({ success: true });
    }
    const contactMatch = path.match(/^\/api\/contacts\/(.+)$/);
    if (contactMatch && method === 'DELETE') {
      db.contacts = db.contacts.filter(c => c.name !== decodeURIComponent(contactMatch[1]));
      return json({ success: true });
    }

    // People / IOUs
    if (path === '/api/people') return json(peopleBalances(db));
    if (path === '/api/ious' && method === 'POST') {
      const iou = { id: db.nextIouId++, person: body.person.trim(), amount: parseFloat(body.amount), note: body.note || '', kind: 'iou', created_at: new Date().toISOString() };
      db.ious.push(iou);
      return json(iou);
    }
    if (path === '/api/ious/payment' && method === 'POST') {
      const { people } = peopleBalances(db);
      const entry = people.find(p => p.name === body.person.trim());
      const amt = Math.abs(parseFloat(body.amount));
      const iou = {
        id: db.nextIouId++, person: body.person.trim(),
        amount: entry && entry.net < 0 ? amt : -amt,
        note: body.note || 'Payment', kind: 'payment', created_at: new Date().toISOString(),
      };
      db.ious.push(iou);
      return json(iou);
    }
    const iouMatch = path.match(/^\/api\/ious\/(\d+)$/);
    if (iouMatch && method === 'DELETE') {
      db.ious = db.ious.filter(i => i.id !== parseInt(iouMatch[1]));
      return json({ success: true });
    }

    // Push: pretend it works
    if (path.startsWith('/api/push')) return json({ success: true, sent: 0, publicKey: '' });

    return json({ error: 'Not found in demo' }, 404);
  };
}
