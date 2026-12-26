import { LS } from './phone.js';
// Data model, calculations and Google Sheets sync. No DOM code in this file.
import { overview, fingerprint, serial, timeNum } from './report.js';
// tab: its name in the Google Sheet. widths: column widths there, in pixels. Tabs appear in this order, after Overview.
export const TABLES = {
  Entries: { tab: 'Expenses', heads: ['Date', 'Item', 'Category', 'Spent On', 'Paid From', 'Amount', 'Note', 'ID', 'Time'], keys: ['date', 'title', 'category', 'group', 'account', 'amount', 'note', 'id', 'time'], widths: [130, 220, 150, 110, 120, 100, 260, 90, 100] }, // Time came later, so it is last: a copy of the app from before it still reads and writes the others correctly
  Amounts: { tab: 'Monthly Amounts', heads: ['Month', 'Account', 'Amount', 'ID'], keys: ['month', 'account', 'amount', 'id'], widths: [150, 150, 110, 90] },
  Categories: { tab: 'Categories', heads: ['Category', 'Icon', 'Colour', 'ID'], keys: ['name', 'icon', 'color', 'id'], widths: [190, 90, 90, 90] },
  Groups: { tab: 'Groups', heads: ['Group', 'Colour', 'ID'], keys: ['name', 'color', 'id'], widths: [190, 90, 90] },
  Accounts: { tab: 'Accounts', heads: ['Account', 'Icon', 'ID'], keys: ['name', 'icon', 'id'], widths: [190, 90, 90] },
  Repeats: { tab: 'Repeating', heads: ['Item', 'Category', 'Spent On', 'Paid From', 'Amount', 'Day of Month', 'Starts', 'Last Added', 'Remind', 'Note', 'ID'], keys: ['title', 'category', 'group', 'account', 'amount', 'day', 'start', 'last', 'remind', 'note', 'id'], widths: [200, 150, 110, 120, 100, 100, 130, 130, 80, 220, 90] },
  Settings: { tab: 'Settings', heads: ['Setting', 'Value'], keys: ['id', 'value'], widths: [150, 150], hidden: true },
};
// Expenses still to be paid. They count only once marked paid, when they move to Expenses. Last, so the other tabs keep their numbers.
TABLES.Upcoming = { ...TABLES.Entries, tab: 'Upcoming' };
const NAMES = Object.keys(TABLES);
export const COLORS = ['#d9622b', '#2e8b57', '#c2417a', '#2f6fd0', '#b7791f', '#c8423b', '#7a4fc4', '#138086', '#4b55c4', '#8a5a3c', '#5c8a1e', '#a13d9b', '#566573'];
// The categories the first version started with; only used to update profiles made back then.
const OLD_CATS = [
  ['Dining', 'dining', 0], ['Groceries', 'cart', 1], ['Shopping', 'bag', 2], ['Transport', 'car', 3],
  ['Snacks Food', 'popcorn', 4], ['Diet', 'apple', 10], ['Home Bills', 'receipt', 5], ['Rent & Packages', 'house', 8],
  ['Bike Expenses', 'bike', 12], ['Medical', 'medical', 7], ['Fees', 'gym', 6], ['Pocket Money', 'wallet', 9],
  ['Personal Care', 'care', 11], ['Gifts', 'gift', 2], ['Travel', 'bus', 3], ['Work', 'briefcase', 9],
  ['Subscriptions', 'repeat', 6], ['Committee', 'piggy', 7], ['Sadaqah', 'heart', 1], ['Extra Expenses', 'tag', 12],
];
// What a new account starts with: plain, common choices that each person renames, removes or adds to.
// An account that already has its own lists in its Google Sheet keeps them.
const CATS = [
  ['Food & Dining', 'dining', 0], ['Groceries', 'cart', 1], ['Transport', 'car', 3], ['Fuel', 'fuel', 12],
  ['Bills & Utilities', 'receipt', 5], ['Rent', 'house', 8], ['Shopping', 'bag', 2], ['Health', 'medical', 7],
  ['Education', 'school', 6], ['Mobile & Internet', 'phone', 9], ['Gifts & Charity', 'gift', 11], ['Other', 'tag', 12],
];
// The emojis these categories and the accounts had before the drawn icons.
const EMOJIS = ['🍴', '🥬', '🛍️', '🚋', '🍿', '🍜', '🧾', '💵', '🏍️', '💊', '🏋️', '👛', '🧴', '🎁', '🚌', '💼', '🔄', '🐷', '🤲', '💸'], ACCOUNT_EMOJIS = { '💰': 'wallet', '🏦': 'bank', '💵': 'cash' };
const GROUPS = [['Personal', '#1c9a38'], ['Home', '#3d5bd6']];
// What a new profile starts with. "seed" rows are dropped when the account's sheet already has rows of that kind.
const seeds = () => [
  ...CATS.map(([name, icon, c], i) => ({ table: 'Categories', row: { name, icon, color: COLORS[c], id: 'cat-' + i } })),
  ...GROUPS.map(([name, color], i) => ({ table: 'Groups', row: { name, color, id: 'grp-' + i } })),
  { table: 'Accounts', row: { name: 'Cash', icon: 'wallet', id: 'acc-main' } },
].map(o => ({ ...o, op: 'put', seed: true, tag: 'seed' }));

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const pad = n => String(n).padStart(2, '0');
export const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => isoDate(new Date());
const at = s => new Date(s + 'T12:00');
export const shiftDay = (s, n) => { const d = at(s); d.setDate(d.getDate() + n); return isoDate(d); };
export const shiftMonth = (m, n) => { const [y, k] = m.split('-').map(Number); return isoDate(new Date(y, k - 1 + n, 1)).slice(0, 7); };
// The period that holds `day` when a new one begins every `n` units from `start`; `back` periods earlier.
export function cycle({ n, unit, start }, day, back = 0) {
  const months = unit === 'month' ? +n : unit === 'year' ? 12 * n : 0, len = unit === 'week' ? 7 * n : +n;
  const first = k => { if (!months) return shiftDay(start, k * len); const m = shiftMonth(start.slice(0, 7), k * months), [y, x] = m.split('-').map(Number); return m + '-' + String(Math.min(+start.slice(8), new Date(y, x, 0).getDate())).padStart(2, '0'); };
  let k = months ? Math.floor(((day.slice(0, 4) - start.slice(0, 4)) * 12 + (day.slice(5, 7) - start.slice(5, 7))) / months) : Math.floor(daysBetween(start, day) / len);
  while (first(k) > day) k--; while (first(k + 1) <= day) k++;
  k -= back; return { from: first(k), to: shiftDay(first(k + 1), -1) };
}
// The months whose amounts belong to a period. A cycle of n months takes n of them, from the month most of its first part lies in. Other periods
// take each month they cover more than half of; a shorter one takes the month it is mostly in, and is then only a `part` of it.
export function monthsOf({ from, to }, day, every = 0) {
  if (every) { const m = +from.slice(8) > 15 ? shiftMonth(from.slice(0, 7), 1) : from.slice(0, 7); return { list: Array.from({ length: every }, (_, i) => shiftMonth(m, i)), part: false }; }
  const end = m => { const [y, k] = m.split('-').map(Number); return m + '-' + new Date(y, k, 0).getDate(); }, last = to === '9999' ? end(day.slice(0, 7)) : to, list = []; let best = '', most = 0;
  for (let m = from.slice(0, 7); m <= last.slice(0, 7); m = shiftMonth(m, 1)) { const a = m + '-01', z = end(m), n = daysBetween(from > a ? from : a, last < z ? last : z) + 1; if (n * 2 > +z.slice(8)) list.push(m); if (n > most) { most = n; best = m; } }
  return list.length ? { list, part: false } : { list: best ? [best] : [], part: true };
}
export const daysBetween = (a, b) => Math.round((at(b) - at(a)) / 864e5);
const cents = n => Math.round(n * 100) / 100;
export const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

// "200 + 50", "3 × 120" and "1,25,000" are all fine; anything else is NaN.
export function parseAmount(v) {
  if (typeof v === 'number') return v;
  const s = String(v ?? '').replace(/(rs\.?|pkr|[,\s])/gi, '').replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
  if (!/^(\d+\.?\d*|\.\d+)([-+*/](\d+\.?\d*|\.\d+))*$/.test(s)) return NaN;
  const product = p => p.match(/[*/]?[\d.]+/g).reduce((a, x) => x[0] === '*' ? a * x.slice(1) : x[0] === '/' ? a / x.slice(1) : Number(x), 0);
  const n = cents(s.match(/[-+]?[^-+]+/g).reduce((a, t) => a + (t[0] === '-' ? -product(t.slice(1)) : product(t.replace(/^\+/, ''))), 0));
  return Number.isFinite(n) ? n : NaN;
}
export function parseDate(v) {
  if (typeof v === 'number' && v > 20000 && v < 80000) return new Date((Math.floor(v) - 25569) * 864e5).toISOString().slice(0, 10);
  const s = String(v ?? '').trim();
  let y, m, d, k;
  if ((k = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) [, y, m, d] = k;
  else if ((k = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/))) [, d, m, y] = k;
  else return '';
  const t = new Date(+y, m - 1, +d);
  return t.getMonth() === m - 1 && t.getDate() === +d ? isoDate(t) : '';
}

// A time from the sheet, as "14:35". Text that is not a time is kept as it was typed.
export function parseTime(v) {
  const pack = (h, m) => pad(h) + ':' + pad(m);
  if (typeof v === 'number' && v >= 0 && v < 1) { const m = Math.round(v * 1440) % 1440; return pack(Math.floor(m / 60), m % 60); }
  const s = String(v ?? '').trim(), k = s.match(/^(\d{1,2})(?:[:.](\d\d))?(?::\d\d)?\s*(?:([ap])\.?m\.?)?$/i);
  if (!k || (!k[2] && !k[3])) return s;
  const h = +k[1], m = +(k[2] || 0);
  if (m > 59 || (k[3] ? h < 1 || h > 12 : h > 23)) return s;
  return pack(k[3] ? h % 12 + (/p/i.test(k[3]) ? 12 : 0) : h, m);
}

/* ---------- local profiles (one per Google account, plus "local") ---------- */
export const P = 'daily:p:';
function blank(email) {
  const p = { v: 4, email, sheetId: '', data: Object.fromEntries(NAMES.map(t => [t, []])), queue: {}, lastSync: 0 };
  for (const o of seeds()) { applyOp(p.data, o); p.queue[o.table + '|' + o.row.id] = o; }
  return p;
}
export class Store {
  constructor(email) { this.email = email || 'local'; this.load(); }
  load() { const raw = LS.getItem(P + this.email); if (raw) { this.p = JSON.parse(raw); if (!this.p.data.Amounts) this.upgrade(); for (const t of ['Settings', 'Repeats', 'Upcoming']) if (!this.p.data[t]) { this.p.data[t] = []; this.save(); } if (!this.p.v) this.rename(); if (this.p.v < 3) this.redraw(); if (this.p.v < 4) { this.p.v = 4; this.save(); const r = this.data.Categories.find(x => x.id === 'cat-17' && x.icon === 'people'); if (r) this.apply([{ op: 'put', table: 'Categories', row: { ...r, icon: 'piggy' } }]); }  } else { this.p = blank(this.email); this.save(); } }
  // Profiles from older versions: start again if never used, otherwise carry everything over.
  upgrade() {
    if (!this.pending && !this.p.sheetId) this.p = blank(this.email);
    else {
      const old = this.p.queue; this.p.data = modern(this.p.data); this.p.queue = {};
      for (const t of NAMES) for (const row of this.p.data[t]) { const k = t + '|' + row.id; this.p.queue[k] = old[k]?.seed ? { ...old[k], row } : { op: 'put', table: t, row, tag: uid() }; }
    }
    this.save();
  }
  // The first account used to be called "Main". Done once, so a name chosen later is left alone.
  rename() {
    this.p.v = 2; this.save();
    const a = this.data.Accounts.find(r => r.id === 'acc-main');
    if (a?.name === 'Main' && !this.data.Accounts.some(r => same(r.name, 'Budget'))) this.apply(this.renameOps('Accounts', { ...a, name: 'Budget' }, 'Main'));
  }
  // Swaps the old starting emojis for drawn icons. An emoji the user chose is left alone.
  redraw() {
    this.p.v = 3; this.save();
    const ops = [];
    for (const r of this.data.Categories) { const i = r.id.startsWith('cat-') ? +r.id.slice(4) : -1; if (OLD_CATS[i] && r.icon === EMOJIS[i]) ops.push({ op: 'put', table: 'Categories', row: { ...r, icon: OLD_CATS[i][1], color: COLORS[OLD_CATS[i][2]] } }); else if (r.icon === '📌') ops.push({ op: 'put', table: 'Categories', row: { ...r, icon: 'tag' } }); }
    for (const r of this.data.Accounts) if (ACCOUNT_EMOJIS[r.icon]) ops.push({ op: 'put', table: 'Accounts', row: { ...r, icon: ACCOUNT_EMOJIS[r.icon] } });
    this.apply(ops);
  }
  save() { LS.setItem(P + this.email, JSON.stringify(this.p)); }
  get data() { return this.p.data; }
  get pending() { return Object.values(this.p.queue).filter(o => !o.seed).length; }
  // Every change re-reads storage first, so two open tabs cannot lose each other's entries.
  apply(ops) {
    this.load();
    for (const o of ops) { const op = { ...o, tag: uid() }; applyOp(this.p.data, op); this.p.queue[o.table + '|' + o.row.id] = op; }
    this.save();
  }
  clear() { LS.removeItem(P + this.email); this.load(); }
  // An empty record that will look for its sheet again. The settings stay, and the lists too when asked for; they never overwrite what the new sheet has.
  startOver(keep) {
    this.load(); const old = this.data; this.p = blank(this.email);
    for (const t of keep ? ['Settings', 'Accounts', 'Groups', 'Categories'] : ['Settings']) {
      this.p.data[t] = old[t]; for (const [k, o] of Object.entries(this.p.queue)) if (o.table === t) delete this.p.queue[k];
      for (const row of old[t]) this.p.queue[t + '|' + row.id] = { op: 'put', table: t, row, soft: true, tag: uid() };
    }
    this.save();
  }

  setting(k) { return this.data.Settings.find(r => r.id === k)?.value ?? ''; }
  settingOp(k, v) { return v ? { op: 'put', table: 'Settings', row: { id: k, value: String(v) } } : { op: 'del', table: 'Settings', row: { id: k } }; }
  category(name) { return this.data.Categories.find(r => r.name === name) || { name: name || 'No category', icon: 'tag', color: COLORS.at(-1) }; }
  group(name) { return this.groups.find(r => r.name === name) || { name, color: COLORS.at(-1), id: '' }; }
  get groups() {
    const list = [...this.data.Groups], known = new Set(list.map(r => r.name));
    for (const { group: n } of this.data.Entries) if (n && !known.has(n)) { known.add(n); list.push({ name: n, color: COLORS.at(-1), id: '' }); }
    return list;
  }
  // Listed accounts, plus any name that entries still use (for example typed straight in the sheet).
  get accounts() {
    const list = [...this.data.Accounts], known = new Set(list.map(r => r.name));
    for (const r of this.data.Entries) { const n = r.account; if (n && !known.has(n)) { known.add(n); list.push({ name: n, icon: 'cash', id: '' }); } }
    return list;
  }
  amountFor(month, account) { return this.data.Amounts.find(r => r.id === amountId(month, account))?.amount ?? 0; }
  // Every month stands alone: the amount set for it (0 until one is set), what was spent in it, and what is left.
  monthly(month) {
    const rows = this.data.Entries.filter(r => r.date.startsWith(month));
    const list = this.accounts.map(a => { const amount = this.amountFor(month, a.name), spent = total(rows.filter(r => r.account === a.name)); return { ...a, amount, spent, left: cents(amount - spent) }; });
    const sum = k => cents(list.reduce((t, a) => t + a[k], 0));
    return { list, amount: sum('amount'), spent: sum('spent'), left: sum('left') };
  }
  // An empty amount removes it again.
  amountOp(month, account, amount) { const id = amountId(month, account); return amount ? { op: 'put', table: 'Amounts', row: { month, account, amount, id } } : { op: 'del', table: 'Amounts', row: { id } }; }
  range(from, to) { return this.data.Entries.filter(r => r.date >= from && r.date <= to); }
  period(kind, day) {
    if (kind === 'Daily') return [day, day];
    if (kind === 'Monthly') { const m = day.slice(0, 7); return [m + '-01', shiftDay(shiftMonth(m, 1) + '-01', -1)]; }
    const from = shiftDay(day, -((at(day).getDay() + 6) % 7)); // weeks start on Monday
    return [from, shiftDay(from, 6)];
  }
  spent(from, to) { return total(this.range(from, to)); }
  // Spending next to the month (or year) before. While it is still running, both are counted up to the same day.
  // Null when the earlier one has no spending or the period has not begun.
  versus(kind, month, now = today()) {
    const year = kind === 'Year', cur = year ? month.slice(0, 4) : month, before = year ? String(cur - 1) : shiftMonth(month, -1), running = now.startsWith(cur);
    if (cur > now.slice(0, cur.length)) return null;
    const until = !running ? before + (year ? '-12-31' : '-31') : year ? before + now.slice(4) : this.dueIn({ day: +now.slice(8) }, before);
    const was = this.spent(before, until);
    return was ? { diff: cents(this.spent(cur, running ? now : cur + (year ? '-12-31' : '-31')) - was), was, before, until: running ? until : '' } : null;
  }
  // Renaming rewrites the name wherever it is used, so old entries stay attached.
  renameOps(table, row, old) {
    const ops = [{ op: 'put', table, row }];
    if (!old || old === row.name) return ops;
    const k = { Categories: 'category', Groups: 'group', Accounts: 'account' }[table];
    for (const t of ['Entries', 'Repeats', 'Upcoming']) for (const r of this.data[t]) if (r[k] === old) ops.push({ op: 'put', table: t, row: { ...r, [k]: row.name } });
    if (table === 'Accounts') for (const r of this.data.Amounts) if (r.account === old) ops.push({ op: 'del', table: 'Amounts', row: { id: r.id } }, this.amountOp(r.month, row.name, r.amount));
    return ops;
  }
  // Earlier titles where a word starts with what is typed, newest first; each brings the category it last had.
  suggest(q, max = 5) {
    q = q.trim().toLowerCase(); if (!q) return [];
    const seen = new Map(); for (const r of newest(this.data.Entries)) { const k = r.title.trim().toLowerCase(); if (k && !seen.has(k)) seen.set(k, { title: r.title.trim(), category: r.category }); }
    const starts = [], inside = []; for (const [k, x] of seen) if (k.startsWith(q)) starts.push(x); else if (k.includes(' ' + q)) inside.push(x);
    return [...starts, ...inside].slice(0, max);
  }
  uses(table, name) { const k = table === 'Groups' ? 'group' : 'account'; return [...this.data.Entries, ...this.data.Repeats, ...this.data.Upcoming].filter(r => r[k] === name).length; }
  // The date a repeating expense falls on in a month; the 31st becomes the last day of a shorter month.
  dueIn(r, m) { const [y, k] = m.split('-').map(Number); return `${m}-${String(Math.min(r.day, new Date(y, k, 0).getDate())).padStart(2, '0')}`; }
  // The next date it is still waiting for: the month after the last one added, or the month it starts.
  nextDue(r) { return this.dueIn(r, r.last ? shiftMonth(r.last, 1) : r.start); }
  // Adds every repeating expense whose date has come, once per month. Each one gets an ID made from the
  // repeat and the month, so two devices adding the same month write the same row instead of two.
  repeatOps(day = today()) {
    const ops = [];
    for (const r of this.data.Repeats) {
      let m = r.last ? shiftMonth(r.last, 1) : r.start, last = r.last;
      while (this.dueIn(r, m) <= day) {
        ops.push({ op: 'put', table: 'Entries', row: { date: this.dueIn(r, m), title: r.title, category: r.category, group: r.group, account: r.account, amount: r.amount, note: r.note, id: `rep-${r.id}-${m}`, time: '' } });
        last = m; m = shiftMonth(m, 1);
      }
      if (last !== r.last) ops.push({ op: 'put', table: 'Repeats', row: { ...r, last } });
    }
    return ops;
  }
  // No account picked means every account; the same for groups.
  search({ q = '', category = '', cats = [], accounts = [], groups = [], from = '', to = '9999', min = 0, max = 0, title = '', note = '', kinds = [] }) {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean), has = (s, x) => s.toLowerCase().includes(x.trim().toLowerCase());
    // Upcoming ones come along only when asked for, marked with `up`: they are not spending yet.
    const all = [...(!kinds.length || kinds.includes('default') || kinds.includes('subscription') ? this.data.Entries.filter(r => !kinds.length || kinds.includes(r.id.startsWith('rep-') ? 'subscription' : 'default')) : []), ...(kinds.includes('upcoming') ? this.data.Upcoming.map(r => ({ ...r, up: true })) : [])];
    return newest(all.filter(r => r.date >= from && r.date <= to && (!category || r.category === category) && (!cats.length || cats.includes(r.category)) && r.amount >= min && (!max || r.amount <= max) && has(r.title, title) && has(r.note, note) && (!accounts.length || accounts.includes(r.account)) && (!groups.length || groups.includes(r.group))
      && words.every(w => `${r.title} ${r.category} ${r.group} ${r.note} ${r.account} ${r.amount}`.toLowerCase().includes(w.replace(/,/g, '')))));
  }
}
const amountId = (month, account) => month + '|' + account;
export const total = rows => cents(rows.reduce((t, r) => t + r.amount, 0));
export const newest = a => [...a].sort((x, y) => y.date.localeCompare(x.date) || (y.time || '').localeCompare(x.time || '') || y.id.localeCompare(x.id));
// Older versions kept one running amount per account, and once had income, transfers and budgets.
// What an account holds now becomes this month's amount, so "left" stays the same.
export function modern(d) {
  const flat = d.Entries.filter(r => (r.type || 'Expense') === 'Expense').map(({ type, to, ...r }) => ({ group: '', ...r })), now = today(), month = now.slice(0, 7);
  const start = a => d.Entries.reduce((t, r) => t + (r.type === 'Income' && r.account === a.name ? r.amount : r.type !== 'Transfer' ? 0 : r.to === a.name ? r.amount : r.account === a.name ? -r.amount : 0), a.opening || 0);
  const Amounts = d.Accounts.map(a => ({ month, account: a.name, amount: start(a) && cents(start(a) - total(flat.filter(r => r.account === a.name && r.date <= now && !r.date.startsWith(month)))), id: amountId(month, a.name) })).filter(r => r.amount > 0);
  return { Entries: flat, Groups: d.Groups || blank('').data.Groups, Categories: d.Categories.filter(c => c.type !== 'Income').map(({ type, ...c }) => c), Accounts: d.Accounts.map(({ opening, ...a }) => a), Amounts, Settings: d.Settings || [], Repeats: d.Repeats || [], Upcoming: d.Upcoming || [] };
}

function applyOp(data, { op, table, row }) {
  const i = data[table].findIndex(r => r.id === row.id);
  if (op === 'del') { if (i >= 0) data[table].splice(i, 1); } else if (i >= 0) data[table][i] = row; else data[table].push(row);
}

/* ---------- Google ---------- */
export class ApiError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const color = h => ({ red: parseInt(h.slice(1, 3), 16) / 255, green: parseInt(h.slice(3, 5), 16) / 255, blue: parseInt(h.slice(5, 7), 16) / 255 });
const head = v => ({ userEnteredValue: { stringValue: v }, userEnteredFormat: { backgroundColor: color('#1b5e55'), horizontalAlignment: 'CENTER', verticalAlignment: 'MIDDLE', textFormat: { bold: true, fontFamily: 'Arial', foregroundColor: color('#ffffff') } } });
const TIME_AT = TABLES.Entries.keys.indexOf('time'), TIME_FORMAT = { type: 'TIME', pattern: 'h:mm am/pm' };
// Heading, width and format of the Time column, once the column itself is there.
const timeColumn = sheetId => [
  { updateCells: { start: { sheetId, rowIndex: 0, columnIndex: TIME_AT }, rows: [{ values: [head('Time')] }], fields: 'userEnteredValue,userEnteredFormat' } },
  { updateDimensionProperties: { range: { sheetId, dimension: 'COLUMNS', startIndex: TIME_AT, endIndex: TIME_AT + 1 }, properties: { pixelSize: TABLES.Entries.widths[TIME_AT], hiddenByUser: false }, fields: 'pixelSize,hiddenByUser' } },
  { repeatCell: { range: { sheetId, startRowIndex: 1, startColumnIndex: TIME_AT, endColumnIndex: TIME_AT + 1 }, cell: { userEnteredFormat: { numberFormat: TIME_FORMAT, horizontalAlignment: 'LEFT' } }, fields: 'userEnteredFormat(numberFormat,horizontalAlignment)' } },
];
export class Google {
  constructor(token, cfg = {}) {
    this.token = token;
    this.sheets = cfg.sheetsUrl || 'https://sheets.googleapis.com/v4/spreadsheets';
    this.drive = cfg.driveUrl || 'https://www.googleapis.com/drive/v3';
  }
  async call(url, method = 'GET', body) {
    let r;
    try { r = await fetch(url, { method, headers: { Authorization: 'Bearer ' + this.token, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) }); }
    catch { throw new ApiError(0, 'No connection'); }
    if (!r.ok) { let m = ''; try { m = (await r.json()).error.message; } catch {} throw new ApiError(r.status, m || 'Google error ' + r.status); }
    return r.json();
  }
  async me() { return (await this.call(this.drive + '/about?fields=user(emailAddress)')).user; }
  async findOrCreate() {
    const q = encodeURIComponent("appProperties has { key='dailyexpenses' and value='1' } and trashed=false");
    const { files } = await this.call(`${this.drive}/files?q=${q}&orderBy=createdTime&fields=files(id)`);
    if (files.length) return files[0].id;
    return (await this.call(this.drive + '/files?fields=id', 'POST', { name: 'Expense Diary', mimeType: 'application/vnd.google-apps.spreadsheet', appProperties: { dailyexpenses: '1' } })).id;
  }
  // Adds whatever tabs are missing, laid out and formatted, in one atomic request; returns title -> sheetId.
  async ensureTabs(id) {
    const wide = {}, get = async () => Object.fromEntries((await this.call(`${this.sheets}/${id}?fields=sheets.properties(sheetId,title,gridProperties.columnCount)`)).sheets.map(({ properties: p }) => { wide[p.title] = p.gridProperties?.columnCount; return [p.title, p.sheetId]; }));
    // Drop-down lists point at other tabs, so they are added last, once every tab exists.
    const have = await get(), requests = [], lists = [], isNew = !NAMES.some(n => TABLES[n].tab in have);
    if (isNew) requests.push({ updateSpreadsheetProperties: { properties: { locale: 'en_GB', title: 'Expense Diary' }, fields: 'locale,title' } });
    // A sheet from before expenses had a time gets that column at its end.
    if (wide[TABLES.Entries.tab] === TIME_AT) requests.push({ appendDimension: { sheetId: have[TABLES.Entries.tab], dimension: 'COLUMNS', length: 1 } }, ...timeColumn(have[TABLES.Entries.tab]));
    if (!('Overview' in have)) requests.push({ addSheet: { properties: { sheetId: 8000, title: 'Overview', index: 0, tabColorStyle: { rgbColor: color('#1b5e55') }, gridProperties: { rowCount: 60, columnCount: 8, hideGridlines: true } } } });
    NAMES.forEach((n, i) => {
      const { tab, heads, keys, widths, hidden } = TABLES[n];
      if (tab in have) return;
      const sheetId = 8001 + i, col = k => keys.indexOf(k), range = (k, from = 1) => ({ sheetId, startRowIndex: from, startColumnIndex: col(k), endColumnIndex: col(k) + 1 });
      requests.push({ addSheet: { properties: { sheetId, title: tab, index: i + 1, hidden: !!hidden, tabColorStyle: { rgbColor: color(n === 'Entries' ? '#3d8fe0' : '#9aa9a7') }, gridProperties: { rowCount: 1000, columnCount: heads.length, frozenRowCount: 1 } } } });
      requests.push({ updateCells: { start: { sheetId, rowIndex: 0, columnIndex: 0 }, rows: [{ values: heads.map(head) }], fields: 'userEnteredValue,userEnteredFormat' } });
      requests.push({ updateDimensionProperties: { range: { sheetId, dimension: 'ROWS', startIndex: 0, endIndex: 1 }, properties: { pixelSize: 34 }, fields: 'pixelSize' } });
      widths.forEach((w, c) => requests.push({ updateDimensionProperties: { range: { sheetId, dimension: 'COLUMNS', startIndex: c, endIndex: c + 1 }, properties: { pixelSize: w, ...(heads[c] === 'ID' && { hiddenByUser: true }) }, fields: heads[c] === 'ID' ? 'pixelSize,hiddenByUser' : 'pixelSize' } }));
      requests.push({ addBanding: { bandedRange: { range: { sheetId, startRowIndex: 0, startColumnIndex: 0, endColumnIndex: heads.length }, rowProperties: { headerColorStyle: { rgbColor: color('#1b5e55') }, firstBandColorStyle: { rgbColor: color('#ffffff') }, secondBandColorStyle: { rgbColor: color('#f1f6f5') } } } } });
      const fmt = (k, numberFormat) => col(k) >= 0 && requests.push({ repeatCell: { range: range(k), cell: { userEnteredFormat: { numberFormat, horizontalAlignment: k === 'amount' ? 'RIGHT' : 'LEFT' } }, fields: 'userEnteredFormat(numberFormat,horizontalAlignment)' } });
      fmt('amount', { type: 'NUMBER', pattern: '#,##0' });
      if (n === 'Entries' || n === 'Upcoming') { fmt('date', { type: 'DATE', pattern: 'ddd, d mmm yyyy' }); fmt('time', TIME_FORMAT); }
      if (n === 'Amounts') fmt('month', { type: 'DATE', pattern: 'mmmm yyyy' });
      if (n === 'Repeats') { fmt('start', { type: 'DATE', pattern: 'mmmm yyyy' }); fmt('last', { type: 'DATE', pattern: 'mmmm yyyy' }); }
      // Typing in the sheet offers the lists from the other tabs.
      const pick = (k, t) => lists.push({ setDataValidation: { range: range(k), rule: { condition: { type: 'ONE_OF_RANGE', values: [{ userEnteredValue: `='${t}'!A2:A` }] }, showCustomUi: true, strict: false } } });
      if (n === 'Entries' || n === 'Upcoming') { pick('category', 'Categories'); pick('group', 'Groups'); pick('account', 'Accounts'); }
      if (n === 'Amounts') pick('account', 'Accounts');
      if (n === 'Repeats') { pick('category', 'Categories'); pick('group', 'Groups'); pick('account', 'Accounts'); }
    });
    const first = Object.entries(have).filter(([t]) => t !== 'Overview').map(([, i]) => i);
    if (isNew && first.length === 1 && !NAMES.some(n => TABLES[n].tab in have)) requests.push({ deleteSheet: { sheetId: first[0] } });
    requests.push(...lists);
    if (!requests.length) return have;
    await this.call(`${this.sheets}/${id}:batchUpdate`, 'POST', { requests });
    return get();
  }
  // The mark that tells every device which sheet is in use. A sheet left for a new one keeps all its rows and only gets another mark and name.
  async marks(id) { return (await this.call(`${this.drive}/files/${id}?fields=appProperties`)).appProperties || {}; }
  async retire(id, name) { await this.call(`${this.drive}/files/${id}?fields=id`, 'PATCH', { name, appProperties: { dailyexpenses: 'old', newsince: String(Date.now()) } }); }
  async read(id) {
    const r = NAMES.map(n => `ranges=${encodeURIComponent(`'${TABLES[n].tab}'!A:${'ABCDEFGHIJK'[TABLES[n].heads.length - 1]}`)}`).join('&');
    const { valueRanges } = await this.call(`${this.sheets}/${id}/values:batchGet?${r}&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER`);
    return Object.fromEntries(NAMES.map((n, i) => [n, valueRanges[i].values || []]));
  }
}

// Cells of one sheet (or backup) row -> a clean row, null when empty, { bad } when it cannot be used.
function readRow(table, cells, seen) {
  const { keys } = TABLES[table], r = {};
  keys.forEach((k, i) => { const v = cells[i] ?? ''; r[k] = ['amount', 'date', 'time', 'month', 'day', 'start', 'last'].includes(k) ? v : String(v).trim(); });
  if (Object.values(r).every(v => String(v).trim() === '')) return null;
  if (table === 'Settings') return r.id && !seen.has(r.id) ? r : { bad: !r.id };
  if (table === 'Repeats') {
    const month = v => typeof v === 'number' ? parseDate(v).slice(0, 7) : String(v).trim().slice(0, 7);
    r.amount = parseAmount(r.amount); r.day = Math.round(Number(r.day)); r.start = month(r.start); r.last = r.last === '' ? '' : month(r.last); r.remind = /^(yes|y|true|1|on)$/i.test(r.remind) ? 'Yes' : '';
    if (!r.title && !r.category || !(r.amount > 0) || !(r.day >= 1 && r.day <= 31) || !/^\d{4}-\d\d$/.test(r.start) || (r.last && !/^\d{4}-\d\d$/.test(r.last))) return { bad: true };
    if (!r.id || seen.has(r.id)) r.id = uid();
    return r;
  }
  if (table === 'Amounts') {
    r.month = typeof r.month === 'number' ? parseDate(r.month).slice(0, 7) : String(r.month).trim(); r.amount = parseAmount(r.amount); r.id = amountId(r.month, r.account);
    return !/^\d{4}-\d\d$/.test(r.month) || !r.account || !(r.amount > 0) ? { bad: true } : seen.has(r.id) ? { bad: false } : r;
  }
  if (table === 'Entries' || table === 'Upcoming') {
    r.date = parseDate(r.date); r.time = parseTime(r.time); r.amount = parseAmount(r.amount);
    if (!r.date || !(r.amount > 0)) return { bad: true };
  } else if (!r.name) return { bad: true };
  if (table === 'Categories') r.icon ||= 'tag';
  if ('color' in r && !/^#[0-9a-f]{6}$/i.test(r.color)) r.color = COLORS.at(-1);
  if (table === 'Accounts') r.icon ||= 'cash';
  // Rows typed or copied straight in the sheet get their own ID.
  if (!r.id || seen.has(r.id)) r.id = uid();
  return r;
}
// Dates go to the sheet as real dates (day numbers), so they show and sort as dates there.
const cellsOf = (table, row) => TABLES[table].keys.map(k => ['date', 'month', 'start', 'last'].includes(k) && row[k] ? serial(row[k]) : k === 'time' ? timeNum(row[k]) : row[k] ?? '');

// Checks a backup file's text. Returns its usable rows, or null when it is not one of ours.
export function readBackup(text) {
  let j; try { j = JSON.parse(text); } catch { return null; }
  if (j && ['Entries', 'Categories', 'Accounts'].every(t => Array.isArray(j[t])) && !j.Amounts) try { j = modern(j); } catch { return null; }
  if (j && typeof j === 'object') for (const t of ['Settings', 'Repeats', 'Upcoming']) j[t] ??= []; // backups from before these existed
  if (!j || NAMES.some(t => !Array.isArray(j[t]))) return null;
  const data = {}; let bad = 0;
  for (const t of NAMES) {
    const seen = new Set(); data[t] = [];
    for (const row of j[t]) {
      const r = row && typeof row === 'object' ? readRow(t, cellsOf(t, row), seen) : { bad: true };
      if (!r || 'bad' in r) { if (r?.bad) bad++; continue; }
      seen.add(r.id); data[t].push(r);
    }
  }
  return { data, bad };
}
// Puts a backup's rows back. With `replace`, rows that are not in the backup are removed.
export function restore(store, data, replace) {
  store.load();
  const ops = [];
  for (const t of NAMES) {
    const now = new Map(store.data[t].map(r => [r.id, r]));
    for (const row of data[t]) { const old = now.get(row.id); if (!old || JSON.stringify(cellsOf(t, old)) !== JSON.stringify(cellsOf(t, row))) ops.push({ op: 'put', table: t, row }); now.delete(row.id); }
    if (replace) for (const id of now.keys()) ops.push({ op: 'del', table: t, row: { id } });
  }
  store.apply(ops);
  return ops.length;
}

export async function sync(store, g) {
  store.load();
  // Another device has started a new sheet: what waits here still goes into the old one, except expenses written after that moment, which go into the new one.
  const m = store.p.sheetId && await g.marks(store.p.sheetId);
  if (m && m.dailyexpenses === 'old') {
    store.load(); const later = Object.entries(store.p.queue).filter(([, o]) => o.table === 'Entries' && o.op === 'put' && parseInt(o.row.id, 36) && !o.row.id.startsWith('rep-') && parseInt(o.row.id.slice(0, 8), 36) > Number(m.newsince));
    for (const [k, o] of later) { delete store.p.queue[k]; store.p.carry = [...(store.p.carry || []), { op: 'put', table: 'Entries', row: o.row }]; }
    store.save(); await syncWith(store, g);
    const carry = store.p.carry || []; store.startOver(false); if (carry.length) store.apply(carry);
  }
  return syncWith(store, g);
}
// Everything goes into the sheet in use, that sheet is set aside, and an empty record begins in a new one.
export async function startNew(store, g, keep, name) {
  const id = store.p.sheetId; await sync(store, g); store.load();
  if (store.pending) throw new ApiError(0, 'No connection');
  if (!id || store.p.sheetId === id) { await g.retire(store.p.sheetId, name); store.startOver(keep); }
  return syncWith(store, g);
}
async function syncWith(store, g) {
  store.load();
  const id = store.p.sheetId || await g.findOrCreate();
  const tabs = await g.ensureTabs(id), sent = { ...store.p.queue }; let raw = await g.read(id);
  // Someone's own extra column stands where Time belongs: Time is put in before it, and nothing of theirs is overwritten.
  // Once this device has seen the Time column, a missing heading means it was renamed, which is reported below.
  const top = (raw.Entries[0] || []).map(v => String(v).trim()), E = TABLES.Entries;
  if (store.p.timeIn !== id && top[TIME_AT] !== 'Time' && E.heads.slice(0, TIME_AT).every((h, i) => top[i] === h)) {
    const sheetId = tabs[E.tab];
    await g.call(`${g.sheets}/${id}:batchUpdate`, 'POST', { requests: [{ insertDimension: { range: { sheetId, dimension: 'COLUMNS', startIndex: TIME_AT, endIndex: TIME_AT + 1 }, inheritFromBefore: false } }, ...timeColumn(sheetId)] });
    raw = await g.read(id);
  }
  const data = {}, rowAt = {}, updates = [], appends = {}, deletes = [];
  let bad = 0;
  for (const t of NAMES) {
    const { heads, keys } = TABLES[t];
    if (heads.some((h, i) => String(raw[t][0]?.[i] ?? '').trim() !== h)) throw new ApiError(-1, `The column headings in the "${TABLES[t].tab}" tab were changed. Put them back as: ${heads.join(', ')}`);
    data[t] = []; rowAt[t] = {};
    const seen = new Set();
    raw[t].slice(1).forEach((cells, i) => {
      const r = readRow(t, cells, seen);
      if (!r) return;
      if ('bad' in r) { if (r.bad) bad++; return; }
      seen.add(r.id); data[t].push(r); rowAt[t][r.id] = i + 2;
      if (JSON.stringify(cellsOf(t, r)) !== JSON.stringify(keys.map((_, k) => cells[k] ?? ''))) updates.push([t, i + 2, r]);
    });
  }
  const filled = new Set(NAMES.filter(t => data[t].length));
  for (const o of Object.values(sent)) {
    if (o.seed && filled.has(o.table)) continue;
    // "soft" rows come from this device before sign-in: never overwrite what the account already has.
    if (o.soft && data[o.table].some(r => r.id === o.row.id || (r.name && same(r.name, o.row.name)))) continue;
    const n = rowAt[o.table][o.row.id];
    if (o.op === 'del') { if (n) deletes.push([o.table, n]); } else if (n) updates.push([o.table, n, o.row]); else (appends[o.table] ||= []).push(o.row);
    applyOp(data, o);
  }
  const base = `${g.sheets}/${id}`;
  // Updates first, while row numbers are valid; then appends (always below the data) and bottom-up deletes in one atomic request.
  if (updates.length) await g.call(base + '/values:batchUpdate', 'POST', { valueInputOption: 'RAW', data: updates.map(([t, n, r]) => ({ range: `'${TABLES[t].tab}'!A${n}`, values: [cellsOf(t, r)] })) });
  // New rows carry their date and number formats, in case they land below the formatted part of the tab.
  const FORMATS = { time: TIME_FORMAT, date: { type: 'DATE', pattern: 'ddd, d mmm yyyy' }, month: { type: 'DATE', pattern: 'mmmm yyyy' }, start: { type: 'DATE', pattern: 'mmmm yyyy' }, last: { type: 'DATE', pattern: 'mmmm yyyy' }, amount: { type: 'NUMBER', pattern: '#,##0' } };
  const cell = (v, k) => v === '' ? {} : { userEnteredValue: typeof v === 'number' ? { numberValue: v } : { stringValue: String(v) }, ...(FORMATS[k] && { userEnteredFormat: { numberFormat: FORMATS[k] } }) };
  const sheetOf = t => tabs[TABLES[t].tab];
  const requests = Object.entries(appends).map(([t, rows]) => ({ appendCells: { sheetId: sheetOf(t), rows: rows.map(r => ({ values: cellsOf(t, r).map((v, i) => cell(v, TABLES[t].keys[i])) })), fields: 'userEnteredValue,userEnteredFormat.numberFormat' } }));
  for (const [t, n] of deletes.sort((a, b) => b[1] - a[1])) requests.push({ deleteDimension: { range: { sheetId: sheetOf(t), dimension: 'ROWS', startIndex: n - 1, endIndex: n } } });
  if (requests.length) await g.call(base + ':batchUpdate', 'POST', { requests });
  // The Overview tab is rewritten only when what it shows has changed.
  const o = overview(data, new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })), sig = fingerprint({ rows: o.rows.slice(1), merges: o.merges }), ov = tabs.Overview;
  if (sig !== store.p.overview || id !== store.p.sheetId) {
    await g.call(base + ':batchUpdate', 'POST', { requests: [
      { updateSheetProperties: { properties: { sheetId: ov, gridProperties: { rowCount: o.rows.length + 20, columnCount: Math.max(o.cols, 8), hideGridlines: true } }, fields: 'gridProperties(rowCount,columnCount,hideGridlines)' } },
      { unmergeCells: { range: { sheetId: ov } } },
      { updateCells: { range: { sheetId: ov }, fields: 'userEnteredValue,userEnteredFormat' } },
      { updateCells: { start: { sheetId: ov, rowIndex: 0, columnIndex: 0 }, rows: o.rows.map(values => ({ values })), fields: 'userEnteredValue,userEnteredFormat' } },
      ...o.merges.map(([r, c, n]) => ({ mergeCells: { range: { sheetId: ov, startRowIndex: r, endRowIndex: r + 1, startColumnIndex: c, endColumnIndex: c + n }, mergeType: 'MERGE_ALL' } })),
      ...o.widths.map((w, c) => ({ updateDimensionProperties: { range: { sheetId: ov, dimension: 'COLUMNS', startIndex: c, endIndex: c + 1 }, properties: { pixelSize: w }, fields: 'pixelSize' } })),
      { updateDimensionProperties: { range: { sheetId: ov, dimension: 'ROWS', startIndex: 0, endIndex: 1 }, properties: { pixelSize: 46 }, fields: 'pixelSize' } },
    ] });
    store.load(); store.p.overview = sig; store.save();
  }

  // Anything entered while the request was running stays queued on top of the fresh data.
  store.load();
  for (const [k, o] of Object.entries(sent)) if (store.p.queue[k]?.tag === o.tag) delete store.p.queue[k];
  for (const o of Object.values(store.p.queue)) applyOp(data, o);
  Object.assign(store.p, { data, sheetId: id, timeIn: id, lastSync: Date.now() });
  store.save();
  return { bad };
}

// Queue everything this device holds (first login, or after the sheet was deleted).
export function queueAll(store, from = store) {
  store.apply(NAMES.flatMap(t => from.data[t].map(row => ({ op: 'put', table: t, row, ...(from !== store && t !== 'Entries' && { soft: true }) }))));
}
