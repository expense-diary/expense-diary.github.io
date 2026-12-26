import { CONFIG } from './config.js';
import { ICONS } from './icons.js';
import { ART } from './art.js';
import { clockIn } from './clock.js';
import * as motion from './motion.js';
import { pdf, xlsx, clock12, daysName } from './report.js';
import { HELP } from './help.js';
import { Phone, Desktop, LS, facts, base64 } from './phone.js';
import { Store, Google, sync, startNew, queueAll, readBackup, restore, parseAmount, today, isoDate, shiftDay, shiftMonth, daysBetween, newest, total, cycle, monthsOf, same, uid, COLORS, P } from './store.js';

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const fmt = n => (n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 }), rs = n => (n < 0 ? '−' : '') + 'Rs ' + fmt(Math.abs(n));
const date = (d, o) => new Date(d + 'T12:00').toLocaleDateString('en-GB', o);
const dName = d => { const n = daysBetween(d, today()); return n === 0 ? 'Today' : n === 1 ? 'Yesterday' : n === -1 ? 'Tomorrow' : date(d, { weekday: 'long', day: 'numeric', month: 'short', ...(d.slice(0, 4) !== today().slice(0, 4) && { year: 'numeric' }) }); };
const dayText = d => Math.abs(daysBetween(d, today())) < 2 ? dName(d) : date(d, { weekday: 'short', day: 'numeric', month: 'short', ...(d.slice(0, 4) !== today().slice(0, 4) && { year: 'numeric' }) });
const mName = m => date(m + '-01', { month: 'long', year: 'numeric' });
const plural = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;
const PAGES = { home: 'Home', transactions: 'Transactions', summary: 'Summary', settings: 'Settings' };

let store = new Store(LS.getItem('daily:active'));
let now = today(), month = now.slice(0, 7), limit = 200, by = 'Month', own = null; // own: the first and last day of a report with dates of one's own
// The address decides the page, so the phone's back button works: #home, #group/Home, #account/Main
let page, detail, part = '';
// The Settings page is a list of options; each opens a page of its own: #settings/accounts. [name, icon, help text, line beneath it (wide ones)]
const PARTS = { summary: ['All spending summary', 'summary', 'allsum', () => 'Your spending statistics in one place'], accounts: ['Accounts', 'purse', 'setaccounts'], groups: ['Groups', 'people', 'setgroups'], categories: ['Categories', 'shapes', 'setcats'], notifications: ['Notifications', 'bell', 'notify'], theme: ['Theme', 'moon', 'theme'], icons: ['Icon style', 'grid', 'look'], backup: ['Backup', 'file', 'backup', () => 'Download a copy of everything, or restore one'] };
function route() {
  const [p, v] = location.hash.slice(1).split('/');
  if ((p === 'group' || p === 'account') && v) { page = 'detail'; detail = { k: p, v: decodeURIComponent(v), span: detail?.span || 'Month', cat: '' }; } else { page = PAGES[p] ? p : 'home'; detail = null; }
  part = page === 'settings' && Object.hasOwn(PARTS, v || '') ? v : '';
}
const blankX = () => ({ cats: [], kinds: [], min: 0, max: 0, title: '', note: '' }); // what the filter box chooses
const blankF = () => ({ q: '', ...blankX(), accounts: [], groups: [], range: null });
let F = blankF();
const X = () => part === 'summary' ? Z.f : F; // what the filter box is filtering
let status = '', statusErr = '', busy = false, again = false, timer, toastT;

/* ---------- sign-in: full-page redirect, so no popup can be blocked ---------- */
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const AUTH = Phone ? LS : sessionStorage; // the phone may close the app while its browser is open
const here = location.origin + location.pathname.replace(/index\.html$/, '');
const token = () => { const t = JSON.parse(LS.getItem('daily:token') || 'null'); return t && t.exp > Date.now() + 60e3 ? t : null; };
function signIn(mode) {
  if (!CONFIG.clientId) return toast('Google sign-in is not set up yet. Your entries are saved on this device.');
  const state = (Phone ? 'app.' : '') + crypto.randomUUID();
  AUTH.setItem('daily:auth', JSON.stringify({ state, mode }));
  const q = new URLSearchParams({ client_id: CONFIG.clientId, redirect_uri: here, response_type: 'token', scope: SCOPE, state });
  if (mode === 'choose') q.set('prompt', 'select_account'); else q.set('login_hint', store.email);
  if (mode === 'silent') q.set('prompt', 'none');
  location.href = (CONFIG.authUrl || 'https://accounts.google.com/o/oauth2/v2/auth') + '?' + q;
}
async function finishSignIn(hash = location.hash) {
  if (!/(^#|&)(access_token|error)=/.test(hash)) return;
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  const pc = /^pc\.(\d{4,5})\.[\w-]+$/.exec(q.get('state') || '')?.[1];
  if (!Phone && !Desktop && (pc || q.get('state')?.startsWith('app.'))) { // the Android app or the PC program asked: only its own package, or this very computer, can receive this
    const to = pc ? `http://127.0.0.1:${pc}/?${q}` : `intent://signin?${q}#Intent;scheme=expensediary;package=app.expensediary.mobile;end`; history.replaceState(null, '', here);
    document.body.innerHTML = '<main><section><h1>Signed in</h1><p style="margin:12px 0 18px">Go back to the Expense Diary app to finish.</p><a class="btn" style="display:inline-block;text-decoration:none">Open Expense Diary</a></section></main>';
    $('a.btn').href = to; location.href = to; return new Promise(() => {});
  }
  const saved = JSON.parse(AUTH.getItem('daily:auth') || 'null');
  AUTH.removeItem('daily:auth');
  if (hash === location.hash) history.replaceState(null, '', here);
  if (!saved || q.get('state') !== saved.state) return;
  if (!q.get('access_token')) { if (saved.mode !== 'silent') toast('Sign-in was cancelled.'); return; }
  if (!(q.get('scope') || '').split(' ').includes(SCOPE)) return toast('Google Drive permission was not allowed. Sign in again and tick it.');
  const t = { t: q.get('access_token'), exp: Date.now() + Number(q.get('expires_in') || 3600) * 1000 };
  try { t.email = (await new Google(t.t, CONFIG).me()).emailAddress; } catch (e) { return toast('Sign-in failed: ' + e.message); }
  LS.setItem('daily:token', JSON.stringify(t));
  LS.setItem('daily:active', t.email);
  store = new Store(t.email);
  const local = new Store('local');
  if (local.pending && confirm(`Move the entries already on this device into ${t.email}?`)) { queueAll(store, local); local.clear(); }
}
function signOut() {
  if (store.pending && !confirm(`${plural(store.pending, 'change is', 'changes are')} not in Google Sheets yet. They stay on this device until you sign in to this account again. Sign out?`)) return;
  LS.removeItem('daily:token'); LS.removeItem('daily:active');
  store = new Store(); status = statusErr = ''; F = blankF(); Z.f = blankF();
  render();
}

/* ---------- sync ---------- */
const signedIn = () => store.email !== 'local';
const ready = () => signedIn() && token()?.email === store.email;
const typing = () => { const e = document.activeElement; return !!e?.closest('#app') && e.matches('input[type=text]') && !!e.value; };
function later() { clearTimeout(timer); timer = setTimeout(runSync, 700); }
async function runSync() {
  if (!ready() || !navigator.onLine) return paintStatus();
  if (busy) { again = true; return; }
  busy = true; paintStatus();
  const s = store;
  try {
    const { bad } = await sync(s, new Google(token().t, CONFIG));
    autoRepeat(); status = ''; statusErr = bad ? `${plural(bad, 'row', 'rows')} in your Google Sheet could not be read (check the date and amount). They were left untouched.` : '';
  } catch (e) {
    if (e.status === 401) LS.removeItem('daily:token');
    const quiet = e.status === 0 || e.status === 401;
    status = quiet ? '' : e.status === 404 ? 'missing' : 'error';
    statusErr = quiet ? '' : e.status === 404 ? 'Your Google Sheet was not found. It may have been deleted.' : e.message || String(e);
  }
  busy = false;
  if (s === store) { store.load(); typing() ? paintStatus() : render(); }
  if (again) { again = false; later(); }
}
function statusText() {
  if (!signedIn()) return 'Only on this device';
  if (busy) return 'Syncing…';
  if (!navigator.onLine) return store.pending ? `Offline, ${store.pending} waiting` : 'Offline';
  if (!ready()) return 'Tap to reconnect';
  if (status) return 'Sync problem';
  return store.pending ? `${store.pending} waiting` : store.p.lastSync ? 'Saved to Sheets' : 'Connecting…';
}
function paintStatus() {
  const b = $('#status'); if (!b) return;
  b.className = 'status' + (status || (signedIn() && !ready()) || !navigator.onLine ? ' amber' : signedIn() ? ' fine' : '');
  b.innerHTML = `<i></i><span>${esc(statusText())}</span>`; b.title = statusText();
}
function change(ops) {
  try { store.apply(ops); } catch { store.load(); toast('Not saved: this browser’s storage is full or blocked.'); return false; }
  render(); later(); return true;
}

/* ---------- pieces ---------- */
const PATHS = {
  home: 'M3 11l9-8 9 8M5.5 9.5V20h13V9.5M10 20v-6h4v6', transactions: 'M5 3h14v18l-3.5-2-3.5 2-3.5-2L5 21zM9 8h6M9 12h6', summary: 'M4 21h16M6.5 17v-6M12 17V5M17.5 17v-9', settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5', purse: 'M4 7.500h16V19H4zM4 7.500L15.500 4v3.500M15.500 13.200h.01', people: 'M9 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6M3.500 19c0-3 2.500-5 5.500-5s5.500 2 5.500 5M16 5.500a2.700 2.700 0 0 1 0 5.300M17 14.200c2.100.5 3.500 2.300 3.500 4.800', moon: 'M19.500 14.200A8 8 0 1 1 9.800 4.500a6.500 6.500 0 0 0 9.700 9.700z',
  plus: 'M12 5v14M5 12h14', trash: 'M5 7h14M10 7V4.500h4V7M7 7l.8 12.500h8.400L17 7M10.500 11v5M13.500 11v5', shapes: 'M12 3l4.500 7.500h-9zM4 14h6.500v6.500H4zM17 13.800a3.400 3.400 0 1 0 0 6.800 3.400 3.400 0 0 0 0-6.800', grid: 'M4 4h6.500v6.500H4zM13.500 4H20v6.500h-6.500zM4 13.500h6.500V20H4zM13.500 13.500H20V20h-6.500z', calc: 'M6 3h12v18H6zM9 6.500h6M9 11h.01M12 11h.01M15 11h.01M9 14.500h.01M12 14.500h.01M15 14.500h.01M9 18h.01M12 18h.01M15 18h.01', clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7.500V12l3 2', left: 'M14.5 5l-7 7 7 7', right: 'M9.5 5l7 7-7 7', search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M16 16l4.5 4.5', check: 'M5 12.5l4.5 4.5L19 7.5', edit: 'M4 20l1-4.5L16 4.500l3.500 3.500L8.500 19zM13.500 7l3.500 3.500', back: 'M20 12H5M11 5.500L4.500 12l6.500 6.500', repeat: 'M4 11a8 8 0 0 1 14-4.500L20 8.500M20 4v4.500h-4.500M20 13a8 8 0 0 1-14 4.500L4 15.500M4 20v-4.500h4.500', belloff: 'M6 16.500V11a6 6 0 0 1 9.500-4.900M18 10.500v6l1.500 2H9M10 21h4M3 3l18 18', bell: 'M6 16.500V11a6 6 0 0 1 12 0v5.500l1.500 2h-15zM10 21h4', alert: 'M12 3.500L2.500 20h19zM12 10v4.500M12 17.500v.01', x: 'M6 6l12 12M18 6L6 18', filter: 'M3.500 5h17l-6.500 8v6l-4 2v-8z', cal: 'M4 6h16v14H4zM4 10.500h16M8 3.500V7M16 3.500V7', down: 'M6 9.500l6 6 6-6', up: 'M6 14.500l6-6 6 6', info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 11v5.500M12 7.500v.01', file: 'M6 3h8l4 4v14H6zM13.500 3v4.500H18M12 10.500v6.500M9.200 14.300L12 17l2.800-2.700', sheet: 'M4 4h16v16H4zM4 9.500h16M4 15h16M10 4v16',
};
const icon = n => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[n]}"/></svg>`;
// Three looks for the same icons, chosen in Settings and kept on this device.
const STYLES = { color: 'Colourful', solid: 'Simple', emoji: 'Emoji' };
const iconStyle = () => { const s = store.setting('look'); return Object.hasOwn(STYLES, s) ? s : 'color'; };
// An icon by name, or an emoji the user typed in an older version.
const glyph = (i, style = iconStyle()) => !Object.hasOwn(ICONS, i) || style === 'emoji' ? `<span class="emo" aria-hidden="true">${esc(ICONS[i]?.[2] || i)}</span>`
  : style === 'color' ? `<svg class="art" viewBox="0 0 32 32" aria-hidden="true">${ART[i]}</svg>` : `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[i][1]}"/></svg>`;
const face = (i, color, style = iconStyle()) => `<span class="face ${style}" style="--c:${esc(color || '#566573')}">${glyph(i, style)}</span>`;
const named = a => `<span class="named">${a.color || iconStyle() === 'color' ? face(a.icon, a.color || '#2a7f74') : glyph(a.icon)}${esc(a.name)}</span>`;
const tip = k => `<button type="button" class="info" data-do="help" data-v="${k}" aria-label="About: ${esc(HELP[k][0])}" aria-expanded="false" title="What is this?">${icon('info')}</button>`;
const dot = color => `<i class="dot" style="background:${esc(color)}"></i>`;
const tag = name => name ? `<span class="tag" style="--c:${esc(store.group(name).color)}">${esc(name)}</span>` : '';
const empty = t => `<p class="empty">${t}</p>`;
const btn = (label, act, data = '', cls = 'btn alt') => `<button type="button" class="${cls}" data-do="${act}" ${data}>${label}</button>`;
// A button with a tick inside once it is chosen. type is "checkbox" or "radio".
const pill = (type, name, value, label, on, color = '', more = '') => `<label class="pill" ${color ? `style="--c:${esc(color)}"` : ''}><input type="${type}" name="${name}" value="${esc(value)}" ${on ? 'checked' : ''} ${more}><span>${icon('check')}${label}</span></label>`;
const seg = (name, l, v) => `<div class="seg" role="radiogroup" aria-label="${name}">${l.map(([k, n]) => `<label><input type="radio" id="s-${name}-${k}" name="${name}" value="${k}" ${k === v ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div>`;
const minus = n => (n < 0 ? '−' : '') + fmt(Math.abs(n));
const isNow = () => month === now.slice(0, 7);

function entry(r) {
  const c = store.category(r.category), bits = [r.title && c.name, store.accounts.length > 1 && r.account, r.note].filter(Boolean).join(' · ');
  return `<button type="button" class="row" data-do="${r.up ? 'upcoming' : 'edit'}" data-id="${esc(r.id)}">${face(c.icon, c.color)}<span class="main">${esc(r.title || c.name)}<small>${tag(r.group)}${r.up ? '<b class="uptag">Upcoming</b>' : ''}${esc(bits)}</small></span><span class="amt">${fmt(r.amount)}${r.time ? `<small>${esc(clock12(r.time))}</small>` : ''}</span></button>`;
}
// Totals leave out what is still to be paid, unless there is nothing else.
const paid = l => l.some(r => !r.up) ? l.filter(r => !r.up) : l;
function byDay(rows) {
  const days = new Map(); for (const r of rows) days.get(r.date)?.push(r) || days.set(r.date, [r]);
  return [...days].map(([d, l]) => `<h3 class="day"><span>${dName(d)}</span><span>${fmt(total(paid(l)))}</span></h3>${l.map(entry).join('')}`).join('');
}
const listed = rows => byDay(rows.slice(0, limit)) + (rows.length > limit ? btn(`Show more (${fmt(rows.length - limit)} left)`, 'more') : '');
// Spending by category, largest first. With `act` every line can be pressed.
function byCategory(rows, act, on) {
  const sums = new Map(), all = total(rows); for (const r of rows) { const s = sums.get(r.category) || [0, 0]; sums.set(r.category, [s[0] + r.amount, s[1] + 1]); }
  return [...sums].sort((a, b) => b[1][0] - a[1][0]).map(([n, [t, c]]) => { const i = store.category(n), line = `${face(i.icon, i.color)}<span class="main">${esc(i.name)}<small>${plural(c, 'transaction', 'transactions')}</small></span><span class="amt">${fmt(t)}<small>${Math.round(t / all * 100)}%</small></span>`; return act === 'none' ? `<div class="row">${line}</div>` : `<button type="button" class="row" data-do="${act}" data-v="${esc(n)}" ${on === undefined ? '' : `aria-pressed="${n === on}"`}>${line}</button>`; }).join('');
}
// Lists that fold behind their heading. Each is remembered on this device.
const folded = k => LS.getItem('daily:fold' + (k && ':' + k)) === '1';
const foldBtn = (k, what) => `<button type="button" class="ib foldbtn" id="fold-${k}" data-do="fold" data-v="${k}" data-what="${what}" aria-expanded="${!folded(k)}" aria-label="${what}" title="${folded(k) ? 'Show' : 'Hide'} ${what}">${icon('up')}</button>`;
// The accounts and groups above the list. The arrow folds the accounts into one line that says what is chosen; this device remembers it.
function tickCard() {
  const shut = folded('');
  return `<section class="tickbar"><div class="fold ${shut ? 'shut' : ''}"><button type="button" class="foldhead" id="fold" data-do="fold" data-v="" data-what="accounts" aria-expanded="${!shut}" aria-label="Accounts" title="${shut ? 'Show' : 'Hide'} accounts"><span><i>Account</i>${F.accounts.length ? F.accounts.map(esc).join(', ') : 'All'}</span>${icon('up')}</button><div class="foldbody"><div class="foldin">${ticks('accounts', 'Account', store.accounts, () => '')}</div></div></div>${ticks('groups', 'Spent on', store.groups, g => g.color)}</section>`;
}
// The room the longest name needs in a row of equal buttons, with its tick (and icon). When they do not all fit, the row slides sideways.
let ruler; const room = (list, size, extra) => { ruler ||= document.createElement('canvas').getContext('2d'); ruler.font = `600 ${size}px ${getComputedStyle(document.body).fontFamily}`; return `style="--w:${Math.min(210, Math.ceil(Math.max(20, ...list.map(x => ruler.measureText(x.name).width))) + extra)}px"`; };
// Accounts or groups to show, as equal buttons beside a small “All”.
const ticks = (k, label, list, color) => `<fieldset><legend>${label}</legend><div class="tickrow">${pill('checkbox', k, '', 'All', !F[k].length, '', `id="t-${k}" data-all="${k}"`)}<div class="pills equal slide" data-n="${k === 'accounts' ? 2 : 3}" data-keep="${k}" ${room(list, innerWidth < 375 ? 14 : 15, k === 'accounts' ? 58 : 21)}>${list.map((x, i) => pill('checkbox', k, x.name, k === 'accounts' ? named(x) : esc(x.name), F[k].includes(x.name), color(x), `id="t-${k}-${i}" data-tick="${k}"`)).join('')}</div></div></fieldset>`;
const monthBar = (text = mName(month), step = 'month') => `<div class="month">${btn(icon('left'), step, 'data-v="-1" aria-label="Previous"', 'ib')}<h1>${text}</h1>${btn(icon('right'), step, 'data-v="1" aria-label="Next"', 'ib')}</div>${isNow() ? '' : btn('This month', 'today', '', 'chip')}`;

// Months in a row that slides sideways, from the first month with expenses (at least a year back) to two months ahead.
function monthStrip() {
  const cur = now.slice(0, 7), first = store.data.Entries.reduce((m, r) => r.date.slice(0, 7) < m ? r.date.slice(0, 7) : m, shiftMonth(cur, -11)), end = shiftMonth(cur, 2), l = [];
  for (let m = month < first ? month : first; m <= (month > end ? month : end); m = shiftMonth(m, 1)) l.push(m);
  return `<div class="mstrip" role="group" aria-label="Month">${l.map(m => `<button type="button" id="m-${m}" data-do="pickmonth" data-v="${m}" ${m === month ? 'aria-current="true"' : ''}>${date(m + '-01', { month: 'long' })}${m.slice(0, 4) === cur.slice(0, 4) ? '' : `<small>${m.slice(0, 4)}</small>`}</button>`).join('')}<i class="mbar"></i></div>`;
}
function yearStrip() {
  const cur = +now.slice(0, 4), y = +month.slice(0, 4), first = store.data.Entries.reduce((m, r) => Math.min(m, +r.date.slice(0, 4)), cur - 1), l = [];
  for (let i = Math.min(first, y); i <= Math.max(cur, y); i++) l.push(i);
  return `<div class="mstrip" role="group" aria-label="Year">${l.map(i => `<button type="button" id="y-${i}" data-do="pickmonth" data-v="${i + month.slice(4)}" ${i === y ? 'aria-current="true"' : ''}>${i}</button>`).join('')}<i class="mbar"></i></div>`;
}
// What slides when the month changes: the box and the page in it.
const slider = html => `<div class="mslide whole"><div class="mpane">${html}</div></div>`;
// The page is drawn again on every change, so the row starts where it was and then slides to the chosen month, line included.
let strip = null, grab = null;
const middle = (s, b) => b.offsetLeft + b.offsetWidth / 2 - s.clientWidth / 2, monthTabs = s => [...s.querySelectorAll('button')];
const lineTo = (s, l, w) => { const i = s.querySelector('.mbar'); i.style.left = l + 'px'; i.style.width = w + 'px'; };
// The line under a point between two months.
function lineAt(s, x) {
  const l = monthTabs(s), c = b => b.offsetLeft + b.offsetWidth / 2, i = Math.max(0, l.findLastIndex(b => c(b) <= x)), a = l[i], b = l[i + 1] || a, p = a === b ? 0 : Math.max(0, Math.min(1, (x - c(a)) / (c(b) - c(a))));
  lineTo(s, a.offsetLeft + (b.offsetLeft - a.offsetLeft) * p, a.offsetWidth + (b.offsetWidth - a.offsetWidth) * p);
}
// Moves the row and its line together, in step with the list below. The timer finishes it even if the browser skips the frames.
function slideTo(s, b) {
  const mine = strip, x0 = s.scrollLeft, x1 = middle(s, b), bar = s.querySelector('.mbar'), l0 = parseFloat(bar.style.left), w0 = parseFloat(bar.style.width), t0 = performance.now();
  const live = () => s.isConnected && strip === mine && !mine.touched && !drag?.on, put = p => { s.scrollLeft = x0 + (x1 - x0) * p; lineTo(s, l0 + (b.offsetLeft - l0) * p, w0 + (b.offsetWidth - w0) * p); };
  let done = calm(); if (done) return put(1);
  const step = t => { if (done || !live()) return; const p = Math.min(1, Math.max(0, (t - t0) / 380)); put(1 - (1 - p) ** 4); if (p < 1) requestAnimationFrame(step); else done = true; };
  requestAnimationFrame(step); setTimeout(() => { if (!done && live()) { done = true; put(1); } }, 460);
}
function placeStrip() {
  const s = $('.mstrip'); if (!s) { strip = null; return; }
  const b = s.querySelector('[aria-current]'), was = strip, stay = was?.month === month;
  strip = { month, touched: stay && was.touched };
  if (was && (!stay || was.touched)) { s.scrollLeft = was.x; lineTo(s, was.l, was.w); if (!stay) slideTo(s, b); }
  else { lineTo(s, b.offsetLeft, b.offsetWidth); s.scrollLeft = middle(s, b); }
  s.onpointerdown = s.onwheel = () => { strip.touched = true; };
  let finger = false, rest; // it settles once the finger is off and the row has come to rest
  const soon = () => { clearTimeout(rest); rest = setTimeout(() => { if (!finger && !grab) settle(s); }, 140); };
  s.ontouchstart = () => { finger = true; }; s.ontouchend = s.ontouchcancel = () => { finger = false; soon(); };
  s.onscroll = () => { if (strip?.touched) { lineAt(s, s.scrollLeft + s.clientWidth / 2); soon(); } };
}
// The row was moved by hand: the month nearest to the middle is the one shown.
function settle(s) {
  if (!strip?.touched || !s.isConnected) return; strip.touched = false;
  const x = s.scrollLeft + s.clientWidth / 2, off = b => Math.abs(b.offsetLeft + b.offsetWidth / 2 - x), b = monthTabs(s).reduce((a, b) => off(b) < off(a) ? b : a);
  b.dataset.v === month ? slideTo(s, b) : toMonth(b.dataset.v);
}
// A picture of a month beside the live one, with its rows of tiles standing as they stood.
function asGhost(g, live) {
  g.className = 'ghost'; g.inert = true; g.style.transform = ''; g.querySelectorAll('[id]').forEach(x => x.removeAttribute('id'));
  return () => { fitRows(g); g.querySelectorAll('[data-keep]').forEach(s => { s.scrollLeft = live.get(s.dataset.keep) || 0; delete s.dataset.keep; }); };
}
const keeps = l => new Map([...l.querySelectorAll('[data-keep]')].map(s => [s.dataset.keep, s.scrollLeft]));
// Shows another month. The old one slides out while the new one slides in; dx is how far a finger has already moved it.
const calm = motion.calm;
function toMonth(m, dx = 0) {
  if (m === month) return;
  const dir = m > month ? 1 : -1, old = !calm() && $('.mpane'), from = old && $('.mslide').getBoundingClientRect().top, ghost = old && old.cloneNode(true), kept = old && keeps(old);
  month = m; limit = 200; render();
  const box = $('.mslide'); if (!box || !ghost) return;
  if (box.getBoundingClientRect().top < 62) scrollBy(0, box.getBoundingClientRect().top - 72); // a list read far down starts again at its top
  const ready = asGhost(ghost, kept); ghost.style.top = from - box.getBoundingClientRect().top + 'px'; box.append(ghost); ready();
  const w = box.offsetWidth + 14, how = { duration: 380, easing: 'cubic-bezier(.22, 1, .36, 1)' }, at = x => ({ transform: `translateX(${x}px)` });
  box.querySelector('.mpane').animate([at(dir * w + dx), at(0)], how); ghost.animate([at(dx), at(-dir * w)], { ...how, fill: 'forwards' }).onfinish = () => ghost.remove(); setTimeout(() => ghost.remove(), 420);
}
// Moving a finger (or the mouse) sideways over the list pulls the next or the previous month in beside it; letting go stays with the nearer one.
let drag = null, dragEnd = 0;
const listOf = m => { const k = month, t = document.createElement('template'); month = m; try { t.innerHTML = page === 'transactions' ? txSection() : views[page]()[1]; } finally { month = k; } return t.content.querySelector('.mpane'); };
function shift(d, dx) {
  const l = $('.mpane'), box = $('.mslide'), s = $('.mstrip'); if (!l || !s) return;
  const w = box.offsetWidth + 14, b = s.querySelector('[aria-current]'), n = dx < 0 ? b.nextElementSibling : b.previousElementSibling, to = n?.dataset.v; dx = to ? Math.max(-w, Math.min(w, dx)) : dx / 4;
  if (d.to !== to) {
    d.side?.remove(); d.side = null; d.to = to;
    if (to) { const g = d.side = listOf(to), ready = asGhost(g, keeps(l)); d.top = box.getBoundingClientRect().top < 62 ? 72 - box.getBoundingClientRect().top : 0; g.style.top = d.top + 'px'; box.append(g); ready(); d.tall = d.top + g.offsetHeight; }
  }
  d.dx = dx; const p = Math.abs(dx) / w; l.style.transform = `translateX(${dx}px)`;
  if (d.side) d.side.style.transform = `translateX(${dx + (dx < 0 ? w : -w)}px)`;
  box.style.height = to && d.tall > d.high ? d.high + (d.tall - d.high) * p + 'px' : '';
  if (to) { const x = middle(s, b) + (middle(s, n) - middle(s, b)) * p; strip.touched = false; s.scrollLeft = x; lineAt(s, x + s.clientWidth / 2); }
}
// Rows that slide keep their place when the page is drawn again, and bring what was just chosen fully into view.
const slides = s => !!s && s.scrollWidth > s.clientWidth + 1;
// Two accounts or three groups fill a row in equal parts. That size then stays: one more changes none of the others, it stands further along the row, which slides.
function fitRows(root = document) {
  root.querySelectorAll('.slide').forEach(s => {
    s.classList.remove('over'); s.style.removeProperty('--fix'); if (!s.clientWidth) return;
    const n = +s.dataset.n, own = s.querySelectorAll(':scope > .pill, :scope > .tile').length, cs = getComputedStyle(s), gap = parseFloat(cs.columnGap) || 0, plus = s.querySelector(':scope > .sq');
    if (own <= n && !slides(s)) return;
    const free = s.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - (plus ? plus.offsetWidth + gap : 0);
    s.style.setProperty('--fix', Math.floor((free - (n - 1) * gap) / n) + 'px'); s.classList.add('over');
  });
}
function reveal(el, smooth) { const s = el?.closest('.slide'), b = el?.closest('.pill'); if (!b || !slides(s)) return; s.scrollTo({ left: b.offsetLeft - s.offsetLeft + b.offsetWidth / 2 - s.clientWidth / 2, behavior: smooth && !calm() ? 'smooth' : 'auto' }); }
// A row of pictures is pulled sideways with the mouse too, or turned with its wheel.
let pull = null;
document.addEventListener('pointerdown', e => { const s = e.pointerType === 'mouse' && !e.button && e.target.closest('.tilerow, .slide'); pull = s ? { s, x: e.clientX, left: s.scrollLeft, on: false } : null; });
document.addEventListener('pointermove', e => { if (!pull) return; const dx = e.clientX - pull.x; if (pull.on ||= Math.abs(dx) > 6) pull.s.scrollLeft = pull.left - dx; });
document.addEventListener('pointerup', () => { if (pull?.on) dragEnd = Date.now(); pull = null; });
document.addEventListener('wheel', e => { const s = e.target.closest?.('.tilerow'); if (s && !e.deltaX && s.scrollWidth > s.clientWidth) { e.preventDefault(); s.scrollLeft += e.deltaY; } }, { passive: false });
document.addEventListener('pointerdown', e => {
  drag = grab = null; if (!$('.mstrip') || !$('.mslide') || !e.isPrimary || e.button) return;
  const s = e.target.closest('.mstrip'); if (s) { if (e.pointerType === 'mouse') grab = { s, x: e.clientX, left: s.scrollLeft, on: false }; return; } // a finger slides the row by itself
  if (e.target.closest('.txgrid, .tickbar, .mslide') && !e.target.closest('input[type=text], .scroll') && !slides(e.target.closest('.slide'))) drag = { x: e.clientX, y: e.clientY, at: Date.now(), on: false, dx: 0 };
});
document.addEventListener('pointermove', e => {
  if (grab) { const dx = e.clientX - grab.x; if (!grab.on && Math.abs(dx) < 6) return; grab.on = true; strip.touched = true; grab.s.scrollLeft = grab.left - dx; lineAt(grab.s, grab.s.scrollLeft + grab.s.clientWidth / 2); return; }
  if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (!drag.on) {
    if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { drag = null; return; } if (Math.abs(dx) < 10) return;
    drag.on = true; drag.x += Math.sign(dx) * 10; document.querySelectorAll('.mslide > .ghost').forEach(x => x.remove()); $('.mpane').getAnimations().forEach(a => a.cancel()); drag.high = $('.mpane').offsetHeight;
  }
  shift(drag, e.clientX - drag.x);
});
function dropDrag(go) {
  if (grab) { const g = grab; grab = null; if (g.on) { dragEnd = Date.now(); settle(g.s); } return; }
  const d = drag; drag = null; if (!d?.on) return; dragEnd = Date.now();
  const w = $('.mslide').offsetWidth + 14, fast = Date.now() - d.at < 300 && Math.abs(d.dx) > 30;
  if (go && d.to && (fast || Math.abs(d.dx) > w / 2)) return toMonth(d.to, d.dx);
  let done = false; const t0 = performance.now(), from = d.dx, end = () => { if (done) return; done = true; d.side?.remove(); if (drag?.on) return; const l = $('.mpane'), s = $('.mstrip'); if (l) { l.style.transform = ''; $('.mslide').style.height = ''; } if (s) { const b = s.querySelector('[aria-current]'); s.scrollLeft = middle(s, b); lineTo(s, b.offsetLeft, b.offsetWidth); } };
  const back = t => { if (done) return; if (drag?.on || !d.side?.isConnected && d.to) return end(); const p = Math.min(1, (t - t0) / 260); if (p === 1 || calm()) return end(); shift(d, from * (d.to ? 1 : 4) * (1 - p) ** 3); requestAnimationFrame(back); };
  requestAnimationFrame(back); setTimeout(end, 330);
}
document.addEventListener('pointerup', () => dropDrag(true)); document.addEventListener('pointercancel', () => dropDrag(false));
document.addEventListener('click', e => { if (Date.now() - dragEnd < 80) { e.stopPropagation(); e.preventDefault(); } }, true); // a slide is not a press
function txSection() {
  const q = F.q.trim(), rows = shownRows(), x = filterChips(), on = q || x || F.range || F.accounts.length || F.groups.length;
  return `<section class="txlist mpane"><div class="head"><div class="hero"><span class="mute">${rows.length && rows.every(r => r.up) ? 'To pay' : 'Spent'}${tip('list')}</span><b>${rs(total(paid(rows)))}</b><span class="mute">${plural(rows.length, 'transaction', 'transactions')}</span></div></div>
<div class="tools"><label class="find"><span class="sr">Search</span>${icon('search')}<input type="text" id="f-q" data-f="q" placeholder="Search" aria-label="Search all months" value="${esc(F.q)}"></label><button type="button" class="filterbtn" id="r-btn" data-do="range" aria-haspopup="dialog" aria-label="Date range${F.range ? ': ' + rangeName(F.range) : ''}" title="Date range">${icon('cal')}${F.range ? '<i></i>' : ''}</button><button type="button" class="filterbtn" id="f-btn" data-do="filters" aria-haspopup="dialog" aria-label="Filters" title="Filters">${icon('filter')}${x ? '<i></i>' : ''}</button><button type="button" class="filterbtn torepeats" data-do="torepeats" aria-label="Go to repeating expenses" title="Repeating monthly">${icon('repeat')}</button></div>
${q || x || F.range ? `<div class="chips on">${F.range ? `<button type="button" class="chip active" data-do="unrange" aria-label="Remove the date range">${icon('cal')}${rangeName(F.range)}${icon('x')}</button>` : ''}${x}${btn('Clear all', 'clear', '', 'link')}</div>` : ''}${rows.length ? listed(rows) : empty(on ? 'No transaction matches this.' : 'No expenses in this month.')}</section>`;
}
// What the Transactions page lists: this month, or every month while something is typed in the search box.
function shownRows() { const [from, to] = store.period('Monthly', month + '-01'); return store.search({ ...F, ...(F.range ? !F.range.all && F.range : !F.q.trim() && { from, to }) }); }
// The dates to list, chosen from the calendar button: a first and a last day, or all time. The box stays open until OK.
let pickR = null;
const dShort = d => date(d, { day: 'numeric', month: 'short', year: 'numeric' }), rangeName = r => r.all ? 'All time' : r.from === r.to ? dShort(r.from) : `${dShort(r.from)} – ${dShort(r.to)}`;
function rangeHtml() {
  const r = pickR, m = r.m, [from, to] = store.period('Monthly', m + '-01'), days = [], used = new Set(store.range(from, to).map(x => x.date));
  for (let d = store.period('Weekly', from)[0]; d <= to || days.length % 7; d = shiftDay(d, 1)) days.push(d);
  const box = (k, label) => `<button type="button" class="rfield" data-do="rfield" data-v="${k}" aria-pressed="${r.pick === k}"><small>${label}</small>${r[k] ? dShort(r[k]) : `<span class="mute">${k === 'to' && r.from ? 'Same day' : 'Choose'}</span>`}</button>`;
  return `${r.one ? '' : `<div class="rfields">${box('from', 'Start date')}${icon('right')}${box('to', 'End date')}</div>`}
<div class="calhead">${btn(icon('left'), 'rmonth', 'data-v="-1" aria-label="Previous month"', 'ib')}<b>${mName(m)}</b>${btn(icon('right'), 'rmonth', 'data-v="1" aria-label="Next month"', 'ib')}</div>
<div class="calgrid rdays">${['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(w => `<span class="wd">${w}</span>`).join('')}${days.map(d => d.slice(0, 7) !== m ? '<span></span>' : `<button type="button" data-do="rday" data-v="${d}" class="${d === now ? 'today' : ''} ${d > now ? 'later' : ''} ${r.from && r.to && d > r.from && d < r.to ? 'between' : ''}" aria-pressed="${d === r.from || d === r.to}" aria-label="${date(d, { weekday: 'long', day: 'numeric', month: 'long' })}${used.has(d) ? ', has expenses' : ''}">${+d.slice(8)}${used.has(d) ? '<i></i>' : ''}</button>`).join('')}</div>`;
}
function rangeDialog(report = false) {
  const r = report ? own : F.range && !F.range.all ? F.range : null; pickR = { report, from: r?.from || '', to: r?.to || '', pick: 'from', m: (r?.from || month).slice(0, 7) };
  open(`<h2>Select dates</h2><div id="rangebox">${rangeHtml()}</div><div class="acts"><p class="err" role="alert"></p><span class="left">${btn(icon('cal') + 'All time', 'rall', '', 'btn alt')}</span>${btn('Cancel', 'close')}<button class="btn" id="rok" ${r ? '' : 'disabled'}>OK</button></div>`, () => {
    if (!pickR.from) return 'Choose a date.'; (pickR.report ? setOwn : setRange)({ from: pickR.from, to: pickR.to || pickR.from });
  }, null, 'sheet');
}
const setRange = r => { F.range = r; limit = 200; render(); }, setOwn = r => { own = r; by = 'Range'; limit = 200; render(); };
const allDays = () => { const l = store.data.Entries.map(r => r.date).sort(); return { from: l[0] || now, to: l.at(-1) || now }; };
function paintRange(focus) { $('#rangebox').innerHTML = rangeHtml(); $('#rok').disabled = !pickR.from; $('#dlg .err').textContent = ''; $(`#rangebox ${focus}`)?.focus(); }
// The filter box: categories as pictures, the amount between two ends, the kind, the groups, and words in the title or the note.
// Nothing changes until Apply. The amount ends move finely for small sums and in bigger steps for large ones.
const topAmount = () => Math.max(0, ...store.data.Entries.map(r => r.amount), ...store.data.Upcoming.map(r => r.amount));
const amountAt = p => { const x = topAmount() * (p / 100) ** 2, s = x < 1000 ? 10 : x < 5000 ? 50 : x < 20000 ? 100 : 500; return p >= 100 ? topAmount() : Math.round(x / s) * s; };
const placeOf = v => Math.round(Math.sqrt(v / topAmount()) * 100);
function filterDialog() {
  const cats = [...new Set([...store.data.Categories.map(c => c.name), ...store.data.Entries.map(r => r.category)])].filter(Boolean), top = topAmount();
  const tile = (v, label, face, on) => `<label class="cattile"><input type="checkbox" name="xcat" value="${esc(v)}" ${on ? 'checked' : ''}>${face}<span>${esc(label)}</span></label>`;
  open(`<div class="head"><h2>Filters</h2><button type="button" class="ib" data-do="close" aria-label="Close">${icon('x')}</button></div>
<div class="tilerow" role="group" aria-label="Category">${tile('', 'All', `<span class="face allface">${icon('shapes')}</span>`, !X().cats.length)}${cats.map(c => { const i = store.category(c); return tile(c, i.name, face(i.icon, i.color), X().cats.includes(c)); }).join('')}</div>
${top ? `<div class="amtrange" role="group" aria-label="Amount"><div class="rail"><i></i></div><input type="range" name="xmin" min="0" max="100" value="${X().min ? placeOf(X().min) : 0}" aria-label="Lowest amount"><input type="range" name="xmax" min="0" max="100" value="${X().max ? placeOf(X().max) : 100}" aria-label="Highest amount"><div class="ends2"><output></output><output></output></div></div>` : ''}
<div class="pills kinds" role="group" aria-label="Kind of expense">${TYPES.map(([k, n]) => pill('checkbox', 'xkind', k, n, X().kinds.includes(k))).join('')}</div>
<div class="pills equal slide" data-n="3" role="group" aria-label="Spent on" ${room(store.groups, 15.5, 32)}>${store.groups.map(g => pill('checkbox', 'xgroup', g.name, esc(g.name), X().groups.includes(g.name), g.color)).join('')}</div>
${text('xtitle', X().title, 'maxlength="80" placeholder="Title contains…" aria-label="Title contains"')}${text('xnote', X().note, 'maxlength="80" placeholder="Notes contain…" aria-label="Notes contain"')}
<div class="acts two2"><p class="err" role="alert"></p>${btn('Clear', 'clearx')}<button class="btn">Apply</button></div>`, f => {
    const lo = +(f.get('xmin') ?? 0), hi = +(f.get('xmax') ?? 100);
    Object.assign(X(), { cats: f.getAll('xcat').filter(Boolean), kinds: f.getAll('xkind'), groups: f.getAll('xgroup'), min: lo ? amountAt(lo) : 0, max: hi < 100 ? amountAt(hi) : 0, title: f.get('xtitle').trim(), note: f.get('xnote').trim() }); limit = 200;
    setTimeout(() => { render(); $('#f-btn')?.focus({ preventScroll: true }); });
  }, null, 'sheet');
  paintAmount(); $('#dlg .tilerow :checked').closest('label').scrollIntoView({ block: 'nearest', inline: 'center' });
}
// The filled part of the line and the two sums under it. The ends cannot pass each other.
function paintAmount(moved) {
  const a = $('#dlg [name=xmin]'), b = $('#dlg [name=xmax]'); if (!a) return;
  if (+a.value > +b.value) moved === b ? b.value = a.value : a.value = b.value;
  const box = a.closest('.amtrange'), [x, y] = box.querySelectorAll('output'); box.style.setProperty('--a', a.value); box.style.setProperty('--b', b.value); a.style.zIndex = +a.value > 50 ? 3 : 1;
  x.textContent = rs(amountAt(+a.value)); y.textContent = rs(amountAt(+b.value)); a.setAttribute('aria-valuetext', x.textContent); b.setAttribute('aria-valuetext', y.textContent);
}
// What is chosen, above the list. Pressing one takes it away.
function filterChips() {
  const chip = (k, v, label) => `<button type="button" class="chip active" data-do="unfilter" data-k="${k}" data-v="${esc(v)}" aria-label="Remove this filter">${label}${icon('x')}</button>`;
  return [...X().cats.map(c => chip('cats', c, named(store.category(c)))), ...X().kinds.map(k => chip('kinds', k, TYPES.find(t => t[0] === k)[1])), ...(part === 'summary' ? [...X().groups.map(g => chip('groups', g, dot(store.group(g).color) + esc(g)))] : []),
    X().min || X().max ? chip('amount', '', X().min && X().max ? `${rs(X().min)} – ${fmt(X().max)}` : X().min ? `${rs(X().min)} or more` : `Up to ${rs(X().max)}`) : '', X().title && chip('title', '', `Title: ${esc(X().title)}`), X().note && chip('note', '', `Notes: ${esc(X().note)}`)].filter(Boolean).join('');
}
// One line on the Summary page: more or less than the month or year before.
function versusLine() {
  const v = by !== 'Range' && store.versus(by, month, now); if (!v) return '';
  const name = by === 'Year' ? v.before : date(v.before + '-01', { month: 'long' }), less = v.diff < 0;
  const than = v.until ? `by ${date(v.until, { day: 'numeric', month: 'long', ...(by === 'Year' && { year: 'numeric' }) })}` : `in ${name}`;
  return `<p class="versus ${v.diff ? less ? 'less' : 'more' : ''}">${v.diff ? icon(less ? 'down' : 'up') : icon('check')}<span>${v.diff ? `<b>${rs(Math.abs(v.diff))} ${less ? 'less' : 'more'}</b> spent than ${than}` : `The same as you spent ${than}`} <span class="mute">(${fmt(v.was)})</span></span></p>\n`;
}
const nth = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
// Expenses that add themselves each month, with a bell to be reminded the day before.
// Expenses still to be paid, soonest first, each with a button to mark it paid.
function upcomingList() {
  const l = [...store.data.Upcoming].sort((a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || ''));
  if (!l.length) return '';
  return `<section class="repeats upcoming fold ${folded('up') ? 'shut' : ''}"><div class="head"><h2>Upcoming${tip('upcoming')}</h2><span class="headend"><span class="mute">${fmt(total(l))}</span>${foldBtn('up', 'upcoming expenses')}</span></div><div class="foldbody"><div class="foldin">
${l.map(r => { const c = store.category(r.category), late = r.date < now, when = r.date === now ? 'Due today' : (late ? 'Was due ' : 'Due ') + date(r.date, { day: 'numeric', month: 'short' }); return `<div class="row rrow"><button type="button" class="rmain" data-do="upcoming" data-id="${esc(r.id)}">${face(c.icon, c.color)}<span class="main">${esc(r.title || c.name)}<small>${tag(r.group)}<span class="${late ? 'over' : ''}">${when}${r.time ? ', ' + esc(clock12(r.time)) : ''}</span></small></span><span class="amt">${fmt(r.amount)}</span></button><button type="button" class="bell paybtn" data-do="paid" data-id="${esc(r.id)}" aria-label="Mark ${esc(r.title || c.name)} as paid" title="Mark as paid">${icon('check')}</button></div>`; }).join('')}</div></div></section>`;
}
function repeatList() {
  const l = [...store.data.Repeats].sort((a, b) => store.nextDue(a).localeCompare(store.nextDue(b)));
  return `<section class="repeats fold ${folded('rep') ? 'shut' : ''}"><div class="head"><h2>Repeating monthly${tip('repeats')}</h2><span class="headend">${btn(icon('plus') + '<span class="newtxt">New</span>', 'newrepeat', 'aria-label="New repeating expense"', 'chip')}${foldBtn('rep', 'repeating expenses')}</span></div><div class="foldbody"><div class="foldin">
${l.length ? l.map(r => { const c = store.category(r.category), on = r.remind === 'Yes'; return `<div class="row rrow"><button type="button" class="rmain" data-do="repeat" data-id="${esc(r.id)}">${face(c.icon, c.color)}<span class="main">${esc(r.title || c.name)}<small>On the ${nth(r.day)} · next ${date(store.nextDue(r), { day: 'numeric', month: 'short' })}</small></span><span class="amt">${fmt(r.amount)}</span></button><button type="button" class="bell" data-do="bell" data-id="${esc(r.id)}" aria-pressed="${on}" aria-label="Remind me a day before ${esc(r.title || c.name)}" title="${on ? 'Reminder on' : 'Reminder off'}">${icon(on ? 'bell' : 'belloff')}</button></div>`; }).join('') : empty('Rent, fees or a subscription? Add it once and it is added by itself on its day every month.')}</div></div></section>`;
}
/* ---------- all spending summary: any period now, or the periods before it ---------- */
const UNITS = [['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['year', 'Year']], ZKEYS = ['kind', 'days', 'n', 'unit', 'start', 'from', 'to', 'count', 'sofar', 'avg'];
const Z = { kind: 'days', days: 365, n: 1, unit: 'month', start: now.slice(0, 4) + '-01-01', from: month + '-01', to: now, count: 5, sofar: false, avg: false, ...JSON.parse(LS.getItem('daily:allsum') || '{}'), tab: 'now', pick: null, cat: '', f: blankF() };
const saveZ = () => LS.setItem('daily:allsum', JSON.stringify(Object.fromEntries(ZKEYS.map(k => [k, Z[k]]))));
const zKey = () => JSON.stringify([Z.tab, Z.kind, Z.days, Z.n, Z.unit, Z.start, Z.from, Z.to, Z.pick]);
const dayMonth = (d, year) => date(d, { day: 'numeric', month: 'short', ...(year && { year: 'numeric' }) });
const spanName = p => { const y = p.from.slice(0, 4) !== now.slice(0, 4) || p.to !== '9999' && p.to.slice(0, 4) !== now.slice(0, 4); return p.to === '9999' ? 'From ' + dayMonth(p.from, y) : p.from === p.to ? dayMonth(p.from, y) : `${dayMonth(p.from, y)} – ${dayMonth(p.to, y)}`; };
const every = z => `${z.n} ${z.unit}${+z.n === 1 ? '' : 's'}`;
const zSpan = () => Z.pick || (Z.kind === 'all' ? { from: '', to: '9999' } : Z.kind === 'cycle' ? cycle(Z, now) : Z.kind === 'days' ? { from: shiftDay(now, 1 - Z.days), to: now } : { from: Z.from, to: Z.to || '9999' });
const zRows = (p = zSpan()) => store.search({ ...Z.f, from: p.from, to: p.to });
// What was put in the accounts for a period, and for which months. Filters other than the account leave nothing to compare it with.
const zPlain = () => { const { cats, groups, kinds, min, max, title, note } = Z.f; return !(cats.length || groups.length || kinds.length || min || max || title || note); };
function zAmount(p, cyc = Z.pick || Z.kind === 'cycle') {
  const { list, part: some } = p.from ? monthsOf(p, now, cyc ? Z.unit === 'month' ? +Z.n : Z.unit === 'year' ? 12 * Z.n : 0 : 0) : { list: [...new Set(store.data.Amounts.map(r => r.month))].filter(m => m <= now.slice(0, 7)).sort(), part: false };
  const has = new Set(list), short = m => date(m + '-01', { month: 'short', year: 'numeric' });
  return { some, sum: total(store.data.Amounts.filter(r => has.has(r.month) && (!Z.f.accounts.length || Z.f.accounts.includes(r.account)))), text: !list.length ? '' : list.length === 1 ? mName(list[0]) : `${short(list[0])} – ${short(list.at(-1))}` };
}
// One icon stands for the accounts: it shows the chosen one's picture and opens the list of them.
const zAccount = () => store.accounts.find(a => a.name === Z.f.accounts[0]);
const zAccBtn = () => { const a = zAccount(); return store.accounts.length < 2 ? '' : `<button type="button" class="ib boxed accbtn" id="z-acc" data-do="zaccounts" aria-haspopup="dialog" aria-label="Account: ${a ? esc(a.name) : 'all accounts'}" title="Choose the account">${a ? face(a.icon, '#2a7f74') : icon('purse')}</button>`; };
function accountsDialog() {
  const now = Z.f.accounts[0] || '', row = (v, pic, label) => `<button type="button" class="row" data-do="zaccount" data-v="${esc(v)}" aria-pressed="${v === now}">${pic}<span class="main">${label}</span>${v === now ? `<span class="tickmark">${icon('check')}</span>` : ''}</button>`;
  open(`<div class="head"><h2>Select account</h2><button type="button" class="ib" data-do="close" aria-label="Close">${icon('x')}</button></div><div class="acclist">${row('', `<span class="face allface">${icon('purse')}</span>`, 'All accounts')}${store.accounts.map(a => row(a.name, face(a.icon, '#2a7f74'), esc(a.name))).join('')}</div>`, () => {}, null, 'sheet');
}
const zIn = c => listed(zRows().filter(r => r.category === c));
function allSummary() {
  const hist = Z.tab === 'hist', p = zSpan(), flt = filterChips(), acc = zAccount(), chips = (acc ? `<button type="button" class="chip active" data-do="zaccount" data-v="" aria-label="Show all accounts">${named(acc)}${icon('x')}</button>` : '') + flt, name = Z.pick ? spanName(Z.pick) : hist ? every(Z) : Z.kind === 'all' ? 'All time' : Z.kind === 'days' ? (+Z.days === 1 ? 'Today' : `Previous ${fmt(+Z.days)} days`) : spanName(p);
  const head = `<div class="month plain">${btn(icon('back'), 'back', 'aria-label="Back"', 'ib')}<h1>Summary${tip('allsum')}</h1></div>${btn(icon('search'), 'zsearch', 'aria-label="Search"', 'ib')}<button type="button" class="ib dotted" id="f-btn" data-do="filters" aria-haspopup="dialog" aria-label="Filters${flt ? ', some are on' : ''}">${icon('filter')}${flt ? '<i></i>' : ''}</button>`;
  const step = (n, label, off) => btn(icon(n > 0 ? 'left' : 'right'), 'zstep', `data-v="${n}" aria-label="${label}" ${off ? 'disabled' : ''}`, 'ib');
  const top = `<div class="period one">${seg('ztab', [['now', icon('cal') + 'Current'], ['hist', icon('clock') + 'History']], Z.tab)}</div>
<div class="perrow one ${Z.pick ? 'picked' : ''}">${Z.pick ? step(1, 'Earlier period') : ''}${btn(`${Z.pick ? '' : icon(hist || Z.kind === 'cycle' ? 'repeat' : 'cal')}<span>${name}</span>`, 'zperiod', 'id="z-per" aria-haspopup="dialog"', 'btn alt')}${Z.pick ? step(-1, 'Later period', cycle(Z, Z.pick.from, -1).from > now) + btn(icon('x'), 'zunpick', 'aria-label="Back to the usual period"', 'ib') : ''}${zAccBtn()}${Z.pick ? '' : hist ? btn(icon('settings'), 'zoptions', 'aria-haspopup="dialog" aria-label="History options"', 'ib boxed') : ''}</div>
${chips ? `<div class="chips on one">${chips}${flt ? btn('Clear all', 'zclear', '', 'link') : ''}</div>` : ''}`;
  return [head, top + (hist ? zHistory() : zNow(p))];
}
function zNow(p) {
  const rows = zRows(p), spent = total(rows), sums = new Map(); for (const r of rows) { const s = sums.get(r.category) || [0, 0]; sums.set(r.category, [s[0] + r.amount, s[1] + 1]); }
  if (Z.cat && !sums.has(Z.cat)) Z.cat = '';
  const share = t => { const x = spent ? t / spent * 100 : 0; return (x > 0 && x < 1 ? '< 1' : Math.round(x)) + '% of total'; };
  const M = zAmount(p), left = M.sum - spent, line = (k, sub, v, cls = '') => `<div class="moneyrow"><span>${k}${sub ? `<small>${sub}</small>` : ''}</span><b class="${cls}">${rs(v)}</b></div>`;
  return `<section class="hero mid one"><span class="mute">Total spent</span><b>${rs(spent)}</b><span class="mute">${plural(rows.length, 'transaction', 'transactions')}</span></section>
<section class="money one">${line(Z.f.accounts.length ? 'In ' + esc(Z.f.accounts[0]) : 'In accounts', M.text, M.sum)}${line('Spent', M.some && M.sum ? 'only on these dates' : '', spent)}${zPlain() && !M.some && M.sum ? line('Left', '', left, left < 0 ? 'over' : 'ok') : ''}</section>
${rows.length ? `<section class="catlist one ${Z.cat ? 'only' : ''}">${spent > 0 ? wheel([...sums].sort((a, b) => b[1][0] - a[1][0]), spent) : ''}<div class="catx"><div>${btn(icon('x'), 'zcat', 'data-v="" aria-label="Show all categories"', 'ib')}</div></div>${[...sums].sort((a, b) => b[1][0] - a[1][0]).map(([n, [t, c]]) => { const i = store.category(n), on = n === Z.cat; return `<div class="catrow ${on ? 'on' : ''}"><div><button type="button" class="row" data-do="zcat" data-v="${esc(n)}" aria-expanded="${on}">${face(i.icon, i.color)}<span class="main">${esc(i.name)}<small>${share(t)}</small></span><span class="amt">${fmt(t)}<small>${plural(c, 'transaction', 'transactions')}</small></span></button></div></div>`; }).join('')}<div class="catin"><div>${Z.cat ? zIn(Z.cat) : ''}</div></div>${btn('View all transactions', 'zall', '', 'btn alt viewall')}</section>` : `<section class="one">${empty('No expenses in this period.')}</section>`}`;
}
// The wheel: a slice for each category, largest first from the top, with its picture on the rim where there is room. Pressing a slice is pressing its line in the list,
// so the list stays the way in for the keyboard and screen readers.
let swept = '';
function wheel(list, sum) {
  const C = 150, out = 116, hole = 50, at = (a, r) => [C + r * Math.sin(a), C - r * Math.cos(a)].map(n => n.toFixed(2)).join(' '), shown = [], T = 2 * Math.PI; let a = 0;
  const parts = list.filter(([, [t]]) => t > 0).map(([n, [t]]) => { const from = a, to = a += Math.min(t / sum, .99999) * T, mid = (from + to) / 2, big = to - from > Math.PI ? 1 : 0, i = store.category(n), near = shown.some(m => Math.min(Math.abs(m - mid), T - Math.abs(m - mid)) < .31), pic = t / sum >= .035 && !near; if (pic) shown.push(mid); return { n, i, mid, pic, pct: t / sum < .01 ? '&lt; 1' : Math.round(t / sum * 100), d: `M${at(from, out)}A${out} ${out} 0 ${big} 1 ${at(to, out)}L${at(to, hole)}A${hole} ${hole} 0 ${big} 0 ${at(from, hole)}Z` }; });
  const key = zKey() + JSON.stringify(Z.f), fresh = key !== swept; swept = key;
  return `<div class="wheel ${fresh ? 'sweep' : ''}" aria-hidden="true"><svg viewBox="0 0 300 300"><mask id="wm"><circle cx="150" cy="150" r="75" pathLength="1" transform="rotate(-90 150 150)"/></mask><g mask="url(#wm)">${parts.map(p => `<path class="slice ${p.n === Z.cat ? 'on' : ''}" data-do="zcat" data-v="${esc(p.n)}" d="${p.d}" style="--c:${esc(p.i.color)}"/>`).join('')}<circle class="shade" cx="150" cy="150" r="58"/></g></svg>${parts.map(p => { const [x, y] = at(p.mid, out).split(' '); return `<span class="wpic ${p.pic ? '' : 'small'} ${p.n === Z.cat ? 'on' : ''}" data-do="zcat" data-v="${esc(p.n)}" style="--c:${esc(p.i.color)};left:${x / 3}%;top:${y / 3}%">${face(p.i.icon, p.i.color)}<i>${p.pct}%</i></span>`; }).join('')}</div>`;
}
function zHistory() {
  const l = Array.from({ length: Z.count }, (_, i) => { const p = cycle(Z, now, i), rows = zRows(p); return { p, i, n: rows.length, sum: total(rows), far: Z.sofar && total(zRows({ from: '', to: p.to })), M: zAmount(p, true) }; });
  return `${Z.avg ? `<section class="hero mid one"><span class="mute">Average for ${every(Z)}</span><b>${rs(Math.round(l.reduce((t, x) => t + x.sum, 0) / l.length))}</b><span class="mute">over the ${l.length} shown</span></section>` : ''}<div class="hcards one">${l.map(({ p, i, n, sum, far, M }) => `<button type="button" class="hcard" data-do="zpick" data-from="${p.from}" data-to="${p.to}" ${Z.pick?.from === p.from ? 'aria-current="true"' : ''}><span class="main"><b>${i ? date(p.from, { day: 'numeric', month: 'long', ...(p.from.slice(0, 4) !== now.slice(0, 4) && { year: 'numeric' }) }) : 'Current period'}</b><small>${spanName(p)}</small></span><span class="amt">${rs(Z.sofar ? far : sum)}<small>${Z.sofar ? 'in total so far' : M.sum && !M.some && zPlain() ? 'of ' + fmt(M.sum) : plural(n, 'transaction', 'transactions')}</small></span></button>`).join('')}</div>${Z.count < 60 ? `<div class="morerow one">${btn(icon('clock') + 'View more', 'zmore', '', 'chip')}</div>` : ''}`;
}
// A category pressed in the list: the others fold away and its expenses open beneath it. Pressed again, everything comes back.
function zOpen(name) {
  const list = $('.catlist'), was = Z.cat; if (!list) return; Z.cat = name === was ? '' : name;
  if (Z.cat) { limit = 200; $('.catin > div').innerHTML = zIn(Z.cat); list.offsetHeight; }
  list.querySelectorAll('.catrow').forEach(r => { const b = r.querySelector('button'), on = !!Z.cat && b.dataset.v === Z.cat; r.classList.toggle('on', on); b.setAttribute('aria-expanded', on); });
  list.querySelectorAll('.slice, .wpic').forEach(x => x.classList.toggle('on', !!Z.cat && x.dataset.v === Z.cat));
  const top = list.getBoundingClientRect().top + scrollY - (Z.pick ? 124 : 72); list.classList.toggle('only', !!Z.cat); if (scrollY > top) glide(top);
}
function glide(y) {
  const a = scrollY, t0 = performance.now(); let done = calm(); if (done) return scrollTo(0, y); const stop = () => { done = true; }; addEventListener('touchstart', stop, { once: true, passive: true }); addEventListener('wheel', stop, { once: true, passive: true });
  const step = t => { if (done) return; const p = Math.min(1, Math.max(0, (t - t0) / 380)); scrollTo(0, a + (y - a) * (1 - (1 - p) ** 4)); if (p < 1) requestAnimationFrame(step); else done = true; };
  requestAnimationFrame(step); setTimeout(() => { if (!done) { done = true; scrollTo(0, y); } }, 460);
}
/* the sheet that chooses the period */
let zd = null;
const zCurrent = () => +zd.n > 0 ? 'Current period: ' + spanName(cycle(zd, now)) : '';
function periodHtml() {
  const card = (k, i, title, body) => `<div class="pcard ${zd.kind === k ? 'on' : ''}" data-do="pkind" data-v="${k}"><button type="button" class="ptitle" data-do="pkind" data-v="${k}" aria-pressed="${zd.kind === k}">${icon(i)}${title}</button>${body}</div>`;
  const num = (name, v, label) => `<input type="text" class="pnum" name="${name}" value="${v}" inputmode="numeric" maxlength="4" aria-label="${label}">`, day = (k, v) => `<button type="button" class="pday" data-do="pdate" data-v="${k}">${v ? dShort(v) : 'No end'}</button>`;
  return `<h2>Select period</h2>${zd.only ? '' : card('all', 'grid', 'All time', '')}
${card('cycle', 'repeat', 'Cycle', `<div class="pline">Every ${num('pn', zd.n, 'How many')}</div>${seg('punit', UNITS, zd.unit)}<div class="pline">beginning ${day('start', zd.start)}</div><p class="mute pcur">${zCurrent()}</p>`)}
${zd.only ? '' : card('days', 'clock', 'Past days', `<div class="pline">Previous ${num('pdays', zd.days, 'Days')} days</div>`) + card('range', 'cal', 'Date range', `<div class="pline">${day('range', zd.from)}${icon('right')}${day('range', zd.to)}${zd.to ? btn(icon('x'), 'pnoend', 'aria-label="No end date"', 'ib') : ''}</div>`)}
<div class="acts two2"><p class="err" role="alert"></p>${btn('Cancel', 'close')}<button class="btn">Apply</button></div>`;
}
function periodDialog() {
  zd = { ...Object.fromEntries(ZKEYS.map(k => [k, Z[k]])), only: Z.tab === 'hist' && !Z.pick }; if (zd.only) zd.kind = 'cycle';
  open(`<div id="pbox">${periodHtml()}</div>`, () => {
    if (zd.kind === 'cycle' && !(zd.n >= 1)) return 'Enter how often a new period begins.'; if (zd.kind === 'days' && !(zd.days >= 1)) return 'Enter the number of days.';
    const { n, unit, start, days, from, to } = zd; Object.assign(Z, n >= 1 && { n, unit, start }, days >= 1 && { days }, { from, to }, !zd.only && { kind: zd.kind }, { pick: null, cat: '' }); saveZ(); render();
  }, null, 'sheet');
}
// Another content for the same sheet; its height follows smoothly.
function morph(html) {
  const b = $('#pbox'), h = b.offsetHeight; b.innerHTML = html; if (calm()) return;
  b.animate([{ height: h + 'px' }, { height: b.offsetHeight + 'px' }], { duration: 380, easing: EASE }); [...b.children].forEach(x => x.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: 'ease' }));
}
function historyDialog() {
  open(`<h2>Period history</h2><div class="orow"><span>Totals</span>${seg('ztotals', [['', 'Per period'], ['1', 'All so far']], Z.sofar ? '1' : '')}</div>
<label class="orow"><span>Show the average</span><input type="checkbox" class="switch" name="zavg" ${Z.avg ? 'checked' : ''}></label>
<div class="orow"><span>Periods shown</span><span class="stepper">${btn('−', 'zcount', 'data-v="-1" aria-label="One less"', 'ib boxed')}<output>${Z.count}</output>${btn(icon('plus'), 'zcount', 'data-v="1" aria-label="One more"', 'ib boxed')}</span></div><div class="acts"><button class="btn">Done</button></div>`, () => {}, null, 'sheet');
}
// The same period and filters as a list on the Transactions page
function zList() { const p = zSpan(); F = { ...Z.f, range: !p.from ? { all: true } : { from: p.from, to: p.to === '9999' ? [allDays().to, now, p.from].sort().at(-1) : p.to } }; go('transactions'); }

// Signing in stands open at the top of Settings.
const googleCard = () => `<section class="gcard"><div class="ghead">${icon('sheet')}<div><h2>Google account${tip('sheets')}</h2><p class="mute">${signedIn() ? `Signed in as ${esc(store.email)}` : CONFIG.clientId ? 'Sign in to keep the same record on your phone and PC. It goes into a sheet in your own Google Drive.' : 'Not set up yet. Your record is only in this browser, so download a backup now and then.'}</p></div></div>${signedIn() ? `<div class="chips">${store.p.sheetId ? `<a class="chip" href="https://docs.google.com/spreadsheets/d/${encodeURIComponent(store.p.sheetId)}" target="_blank" rel="noopener">Open the sheet</a>` : ''}${btn('Switch account', 'signin', '', 'chip')}${btn('Sign out', 'signout', '', 'chip')}</div>` : CONFIG.clientId ? btn('Sign in with Google', 'signin', '', 'btn') : ''}</section>`;
/* ---------- pages: each gives [header, body, the row of months under the header] ---------- */
const titled = (name, chip = 'This month', on = isNow()) => `<div class="month plain"><h1>${name}</h1></div>${on ? '' : btn(chip, 'today', '', 'chip')}`;
const views = {
  home() {
    const M = store.monthly(month), [mf, mt] = store.period('Monthly', month + '-01'), [wf, wt] = store.period('Weekly', now), all = store.range(mf, mt), spent = total(all), rows = newest(all);
    const fact = (k, v) => `<div><span>${k}</span><b>${fmt(v)}</b></div>`;
    return [titled('Home'), slider(`<div class="homegrid"><section class="hero"><span class="mute">Left in ${date(mf, { month: 'long' })}${tip('left')}</span><b class="${M.left < 0 ? 'over' : ''}">${rs(M.left)}</b>${M.amount ? '' : btn('Set amount', 'amounts', '', 'btn')}
<div class="facts">${fact('Total amount', M.amount)}${isNow() ? fact('This week', store.spent(wf, wt)) : ''}${fact(isNow() ? 'This month' : 'Spent', spent)}${isNow() ? '' : fact('Transactions', all.length)}</div></section>
<section><div class="head"><div><h2>Accounts${tip('accounts')}</h2><p class="mute">Each month has its own amount.</p></div>${btn(icon('plus') + 'Account', 'account', '', 'chip')}</div>
<div class="tiles slide" data-n="2" data-keep="home-accounts">${M.list.map(a => `<div class="tile"><button type="button" class="open" data-go="account/${esc(encodeURIComponent(a.name))}">${named(a)}<b class="${a.left < 0 ? 'over' : ''}">${minus(a.left)}</b><small>left of ${fmt(a.amount)}</small></button>${btn(icon('edit'), 'amount', `data-v="${esc(a.name)}" aria-label="Edit the amount in ${esc(a.name)} for ${mName(month)}" title="Edit amount"`, 'pen')}</div>`).join('')}</div></section></div>
<section><div class="head"><h2>Where it was spent${tip('groups')}</h2>${btn(icon('plus') + 'Group', 'group', '', 'chip')}</div>
<div class="tiles slide" data-n="3" data-keep="home-groups">${store.groups.map(g => { const l = all.filter(r => r.group === g.name); return `<div class="tile" style="--c:${esc(g.color)}"><button type="button" class="open" data-go="group/${esc(encodeURIComponent(g.name))}"><span>${dot(g.color)}${esc(g.name)}</span><b>${fmt(total(l))}</b><small>${plural(l.length, 'transaction', 'transactions')}</small></button></div>`; }).join('')}</div></section>
<section><h2>Recent expenses${tip('recent')}</h2>${rows.length ? byDay(rows.slice(0, 5)) + btn('View all', 'seeall', '', 'btn alt viewall') : empty(isNow() ? 'No expenses yet this month. Press + to add the first one.' : 'No expenses in this month.')}</section>`), monthStrip()];
  },
  transactions() {
    const q = F.q.trim();
    return [q && !F.range ? '<div class="month"><h1>All months</h1></div>' : titled('Transactions', 'This month', isNow() || F.range), `${tickCard()}
<div class="txgrid"><div class="txslide mslide">${txSection()}</div>
<div class="side">${upcomingList()}${repeatList()}</div></div>`, q || F.range ? '' : monthStrip()];
  },
  // One group or one account.
  detail() {
    const { k, v, span, cat } = detail, isG = k === 'group', x = isG ? store.group(v) : store.accounts.find(a => a.name === v) || { name: v, icon: 'cash' };
    const y = month.slice(0, 4), [from, to] = span === 'Month' ? store.period('Monthly', month + '-01') : span === 'Year' ? [y + '-01-01', y + '-12-31'] : ['', '9999'];
    const rows = store.search({ [k + 's']: [v], from, to }), shown = cat ? rows.filter(r => r.category === cat) : rows, when = span === 'Month' ? (isNow() ? 'this month' : 'in ' + mName(month)) : span === 'Year' ? 'in ' + y : 'in all months', M = !isG && span === 'Month' && store.monthly(month).list.find(a => a.name === v);
    return [`<div class="month">${btn(icon('back'), 'back', 'aria-label="Back"', 'ib')}<h1>${isG ? dot(x.color) + esc(v) : named(x)}${tip('detail')}</h1>${btn(icon('edit'), k, `data-v="${esc(v)}" aria-label="Edit name and ${isG ? 'colour' : 'icon'}" title="Edit"`, 'ib')}</div>`,
      `<div class="period">${seg('span', [['Month', 'Month'], ['Year', 'Year'], ['All', 'All time']], span)}${span === 'All' ? '' : monthBar(span === 'Month' ? mName(month) : y, span === 'Month' ? 'month' : 'year').replace(/h1>/g, 'h2>')}</div>
<section class="hero">${M ? `<div class="facts first"><div><span>Amount</span><b>${rs(M.amount)}</b></div><div><span>Left</span><b class="${M.left < 0 ? 'over' : ''}">${rs(M.left)}</b></div></div>` : ''}<span class="mute">Spent ${when}</span><b>${rs(total(rows))}</b><span class="mute">${plural(rows.length, 'transaction', 'transactions')}</span></section>
<div class="two"><section><div class="head"><h2>By category</h2>${cat ? btn('Show all', 'cat', 'data-v=""', 'chip') : ''}</div>${rows.length ? byCategory(rows, 'cat', cat) : empty('Nothing spent in this period.')}</section>
<section><h2>${cat ? esc(cat) : 'Transactions'}</h2>${shown.length ? listed(shown) : empty('Nothing recorded in this period.')}</section></div>`];
  },
  // The whole report: one month with all its transactions, or a year month by month.
  summary() {
    const yr = by === 'Year', cu = by === 'Range', y = month.slice(0, 4), [from, to] = cu ? [own.from, own.to] : yr ? [y + '-01-01', y + '-12-31'] : store.period('Monthly', month + '-01'), rows = newest(store.range(from, to)), spent = total(rows);
    const months = yr ? Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, '0')}`) : [month], Ms = months.map(m => store.monthly(m));
    const accs = cu ? store.accounts.map(a => { const l = rows.filter(r => r.account === a.name); return { ...a, spent: total(l), n: l.length }; }).filter((a, i) => i === 0 || a.n) : store.accounts.map((a, i) => { const sum = k => Ms.reduce((t, M) => t + M.list[i][k], 0); return { ...a, amount: sum('amount'), spent: sum('spent'), left: sum('left') }; }).filter((a, i) => i === 0 || a.amount || a.spent);
    const groups = store.groups.map(g => { const l = rows.filter(r => r.group === g.name); return { ...g, spent: total(l), n: l.length }; });
    const fig = (k, v, cls = '') => `<div><span>${k}</span><b class="${cls}">${v}</b></div>`, dash = '<span class="mute">–</span>', num = n => n ? minus(n) : dash;
    const name = cu ? 'these dates' : yr ? y : mName(month), left = M => `<td class="${M.left < 0 ? 'over' : ''}">${M.amount || M.spent ? minus(M.left) : dash}</td>`;
    const tot = k => Ms.reduce((t, M) => t + M[k], 0), inG = (m, g) => total(rows.filter(r => r.group === g && r.date.startsWith(m)));
    return [titled('Summary', yr ? 'This year' : 'This month', cu || (yr ? y === now.slice(0, 4) : isNow())), `<div class="period">${`<div class="segtip">${seg('by', [['Month', 'By month'], ['Year', 'By year'], ['Range', 'Custom']], by)}${tip('summary')}</div>`}<div class="chips">${btn(icon('file') + 'Download PDF', 'pdf', '', 'chip')}${btn(icon('sheet') + 'Download Excel', 'xlsx', '', 'chip')}${tip('downloads')}</div></div>
${slider(`${versusLine()}<div class="two"><div>${accs.map(a => `<section class="report"><h2>${named(a)}</h2><div class="facts">${cu ? fig('Spent', fmt(a.spent)) + fig('Transactions', fmt(a.n)) : fig('Amount', fmt(a.amount)) + fig('Spent', fmt(a.spent)) + fig('Left', minus(a.left), a.left < 0 ? 'over' : 'ok')}</div></section>`).join('')}
<section><h2>Where it was spent</h2>${groups.map(g => `<button type="button" class="row" data-do="opengroup" data-v="${esc(g.name)}"><span class="main"><span>${dot(g.color)}${esc(g.name)}</span><small>${plural(g.n, 'transaction', 'transactions')}</small></span><span class="amt">${fmt(g.spent)}<small>${spent ? Math.round(g.spent / spent * 100) : 0}%</small></span></button>`).join('')}<p class="ends"><span>Total spent in ${name}</span><strong>${rs(spent)}</strong></p></section></div>
<section><h2>By category</h2>${rows.length ? byCategory(rows, yr ? 'none' : 'showcat') : empty('Nothing spent in ' + name + '.')}</section></div>
${yr ? `<section><h2>Month by month${tip('table')}</h2><p class="mute">Press a month to see its report and all its transactions.</p><div class="scroll"><table><thead><tr><th>Month</th><th>Amount</th><th>Spent</th><th>Left</th>${groups.map(g => `<th>${dot(g.color)}${esc(g.name)}</th>`).join('')}</tr></thead>
<tbody>${months.map((m, i) => { const M = Ms[i]; return `<tr><th scope="row"><button type="button" data-do="openmonth" data-v="${m}">${date(m + '-01', { month: 'long' })}</button></th><td>${num(M.amount)}</td><td>${num(M.spent)}</td>${left(M)}${groups.map(g => `<td>${num(inG(m, g.name))}</td>`).join('')}</tr>`; }).join('')}</tbody>
<tfoot><tr><th>Total</th><td>${num(tot('amount'))}</td><td>${num(spent)}</td>${left({ amount: tot('amount'), spent, left: tot('left') })}${groups.map(g => `<td>${num(g.spent)}</td>`).join('')}</tr></tfoot></table></div></section>` : ''}
${yr ? '' : `<section><div class="head"><h2>All transactions</h2><span class="mute">${plural(rows.length, 'transaction', 'transactions')}</span></div>${rows.length ? listed(rows) : empty(cu ? 'No expenses on these dates.' : 'No expenses in this month.')}</section>`}`)}`, cu ? `<div class="ownrow">${btn(`${icon('cal')}<span>${rangeName(own)}</span>${icon('edit')}`, 'owndates', 'id="own-btn" aria-haspopup="dialog" title="Change the dates"', 'btn alt owndates')}</div>` : yr ? yearStrip() : monthStrip()];
  },
  settings() {
    if (part === 'summary') return allSummary();
    if (!part) return ['<div class="month plain"><h1>Settings</h1></div>', `${googleCard()}<div class="options">${Object.entries(PARTS).map(([k, [name, i, , line]]) => `<button type="button" class="option ${line ? 'wide' : ''}" data-go="settings/${k}">${icon(i)}<span>${name}${line ? `<small>${line()}</small>` : ''}</span></button>`).join('')}</div>`];
    const [name, , help] = PARTS[part], card = (note, body, act) => `<section>${note || act ? `<div class="head"><p class="mute">${note}</p>${act ? btn(icon('plus') + 'Add', act, '', 'chip') : ''}</div>` : ''}${body}</section>`;
    const uses = k => { const n = new Map(); for (const r of store.data.Entries) n.set(r[k], (n.get(r[k]) || 0) + 1); return x => plural(n.get(x) || 0, 'transaction', 'transactions'); };
    const line = (act, data, pic, label, sub) => `<button type="button" class="row" data-do="${act}" ${data}>${pic}<span class="main">${esc(label)}<small>${sub}</small></span><span class="pencil">${icon('edit')}</span></button>`;
    const body = {
      accounts: () => { const n = uses('account'); return card('Where your money is.', store.accounts.map(a => line('account', `data-v="${esc(a.name)}"`, face(a.icon, '#2a7f74'), a.name, n(a.name))).join(''), 'account'); },
      groups: () => { const n = uses('group'); return card('Who or what the expense was for.', store.groups.map(g => line('group', `data-v="${esc(g.name)}"`, `<span class="swatch" style="--c:${esc(g.color)}"></span>`, g.name, n(g.name))).join(''), 'group'); },
      categories: () => { const n = uses('category'); return card('The same list for every group.', store.data.Categories.map(c => line('category', `data-id="${esc(c.id)}"`, face(c.icon, c.color), c.name, n(c.name))).join(''), 'category'); },
      notifications: () => card(Phone ? 'Shown in the app, and by your phone while the app is closed.' : Desktop ? 'Shown in the app, and by Windows while its window is closed.' : 'Shown at the bottom right while the app is open.', `${Phone && !Phone.notifyOk() ? `<div class="chips" style="margin-bottom:14px">${btn('Turn on phone notifications', 'phonenotify', '', 'btn')}</div>` : ''}<div class="pills">${pill('checkbox', 'notify', 'notifyBudget', 'When 80% and all of the month’s amount is used', store.setting('notifyBudget') !== 'off', '', 'id="n-budget"')}${pill('checkbox', 'notify', 'notifyMonth', 'New month: set the amounts', store.setting('notifyMonth') !== 'off', '', 'id="n-month"')}${pill('checkbox', 'notify', 'notifyDaily', 'Evening reminder if nothing is added today (after 9 PM)', store.setting('notifyDaily') !== 'off', '', 'id="n-daily"')}${Desktop ? pill('checkbox', 'autostart', '1', 'Start with Windows, so notifications come without opening the app', Desktop.autostart(), '', 'id="n-auto"') : ''}</div>`),
      theme: () => card('Auto follows your phone or computer.', seg('theme', [['', 'Auto'], ['light', 'Light'], ['dark', 'Dark']], store.setting('theme'))),
      icons: () => card('How category and account icons look.', `<div class="looks" role="radiogroup" aria-label="Icon style">${Object.entries(STYLES).map(([k, n]) => `<label><input type="radio" name="icons" id="s-icons-${k}" value="${k}" ${k === iconStyle() ? 'checked' : ''}><span><span class="show">${store.data.Categories.slice(0, 4).map(c => face(c.icon, c.color, k)).join('')}</span>${n}</span></label>`).join('')}</div>`),
      backup: () => card('A file with everything you have recorded. <a href="privacy.html">Privacy</a>', `<div class="chips">${btn('Download backup', 'backup', '', 'chip')}${btn('Restore from file', 'pickfile', '', 'chip')}</div><div class="newsheet"><b>Start a new sheet</b><p class="mute">Begin again with an empty record. ${signedIn() ? 'Your old sheet stays in your Google Drive.' : 'A backup of what you have now is downloaded first.'}</p>${btn('Start a new sheet', 'newsheet', '', 'chip')}</div>`),
    }[part]();
    return [`<div class="month plain">${btn(icon('back'), 'back', 'aria-label="Back"', 'ib')}<h1>${name}${tip(help)}</h1></div>`, `<div class="onepart">${body}</div>`];
  },
};
function render() {
  const a = document.activeElement, id = a?.closest('#app') && a.id, pos = id && a.matches('input[type=text]') ? [a.selectionStart, a.selectionEnd] : null, [head, body, under = ''] = views[page]();
  const row = strip && $('.mstrip'); if (row) { const i = getComputedStyle(row.querySelector('.mbar')); strip.x = row.scrollLeft; strip.l = parseFloat(i.left); strip.w = parseFloat(i.width); }
  const kept = new Map([...document.querySelectorAll('#app [data-keep]')].map(s => [s.dataset.keep, s.scrollLeft]));
  const was = motion.before({ page, key: detail ? detail.k + '/' + encodeURIComponent(detail.v) : part && 'settings/' + part, month, span: page === 'detail' ? detail.span : by === 'Range' && page === 'summary' ? own.from + own.to : part === 'summary' ? zKey() : by });
  $('#app').innerHTML = `<nav aria-label="Pages"><div class="name">Expense Diary</div>${Object.entries(PAGES).map(([k, n]) => `<button type="button" data-go="${k}" ${k === page ? 'aria-current="page"' : ''}><i class="ni">${icon(k)}</i>${n}</button>`).join('')}<button type="button" class="quick" data-do="add">${icon('plus')}Add expense</button></nav>
<main><header>${head}<button type="button" id="status" data-do="status"></button></header>${under}
${page === 'home' && !store.data.Entries.length && !store.setting('welcomed') ? `<div class="note"><span><b>Welcome to Expense Diary.</b> It starts with a few common groups, categories and one account. Make them your own in Settings: rename, remove or add any of them.</span><span class="chips">${btn('Open Settings', 'welcome', 'data-v="go"', 'btn')}${btn('Got it', 'welcome', '', 'chip')}</span></div>` : ''}${!signedIn() && CONFIG.clientId && page === 'home' ? `<div class="note"><span>Sign in with Google to keep your record safe in your own Google Sheet, and to use it on your phone and PC.</span>${btn('Sign in with Google', 'signin', '', 'btn')}</div>` : ''}${page === 'home' ? leftBehind() : ''}${statusErr ? `<div class="note" role="alert"><span>${esc(statusErr)}</span>${status === 'missing' ? btn('Create a new sheet', 'recreate', '', 'btn') : ''}</div>` : ''}${body}</main>
<button type="button" class="fab" data-do="add" aria-label="Add expense">${icon('plus')}</button>`;
  paintStatus(); theme(); tell(); notices(); placeStrip();
  fitRows($('#app')); document.querySelectorAll('#app [data-keep]').forEach(s => { s.scrollLeft = kept.get(s.dataset.keep) || 0; });
  const e = id && document.getElementById(id); if (e) { e.focus({ preventScroll: true }); if (pos) e.setSelectionRange(...pos); }
  if (place !== null) { scrollTo(0, place); place = null; }
  motion.after(was);
}

/* ---------- dialogs ---------- */
// `ed` is the expense being written. `after` brings it back when a new account, group or category was added on the way.
let onSave, ed = null, after = null;
function open(html, save, state = null, look = '') {
  const d = $('#dlg'); onSave = save; ed = state; d.className = state ? 'full' : look; // an expense fills the screen; smaller windows stay in the middle
  d.innerHTML = `<form autocomplete="off" novalidate>${html}</form>`;
  motion.settled(d); if (!d.open) { d.showModal(); if (state) motion.grow(d); } d.querySelectorAll('textarea').forEach(grow); if (ed) paintSum(); fitRows(d); d.querySelectorAll('.slide :checked').forEach(x => reveal(x)); d.scrollTop = 0; d.querySelector('[autofocus]')?.focus();
}
// A note starts as one line and gets taller as the text needs more lines. The box's borders are added to the text's height.
function grow(t) { t.style.height = 'auto'; t.style.height = t.scrollHeight + t.offsetHeight - t.clientHeight + 'px';
  // While writing, keep the last line above the Save bar, which stays at the bottom of the window.
  const bar = t === document.activeElement && t.closest('form')?.querySelector('.acts'), hidden = bar ? t.getBoundingClientRect().bottom + 8 - bar.getBoundingClientRect().top : 0;
  if (hidden > 0) $('#dlg').scrollTop += hidden;
}
function closeDlg(made) { const f = after; after = null; if (f) f(made); else { const d = $('#dlg'), full = d.classList.contains('full') && d.open; ed = null; d.close(); if (full) motion.shrink(d); } return true; }
const acts = (label, left = '') => `<div class="acts"><p class="err" role="alert"></p>${left ? `<span class="left">${left}</span>` : ''}${btn('Cancel', 'close')}<button class="btn">${label}</button></div>`;
const del = (act, id) => btn('Delete', act, `data-id="${esc(id)}"`, 'btn danger');
const field = (label, html, cls = '') => `<label class="${cls}">${label}${html}</label>`;
const text = (name, value, more = '') => `<input type="text" name="${name}" value="${esc(value)}" ${more}>`;
const last = (k, list) => { const v = LS.getItem('daily:' + k); return list.some(x => x.name === v) ? v : ''; };

const clock = () => new Date().toTimeString().slice(0, 5);
function newEntry() {
  const at = k => page === 'detail' && detail.k === k && detail.v; after = null;
  entryDialog({ type: 'default', date: now, time: clock(), title: '', category: '', group: at('group') || last('group', store.groups), account: at('account') || last('account', store.accounts) || store.accounts[0]?.name, amount: '', note: '' });
  openTitle();
}
// When it was: quick buttons, a button that opens a small calendar beside it, and the time.
function dateBlock(v) {
  const day = dayText(v.date);
  return `<div id="datebox" class="whenrow" role="group" aria-label="Date and time"><button type="button" class="daybtn" data-do="cal" data-box="calpop" aria-haspopup="dialog" aria-expanded="false"><i>${icon('cal')}</i><span>${day}</span></button><button type="button" class="hourbtn" id="timetext" data-do="time" data-box="timepop" aria-haspopup="dialog" aria-expanded="false" aria-label="Time">${timeText(v.time)}</button></div>`;
}
// The head of the window: the category's picture on its own colour, and the amount in large figures.
const bandFace = v => { const c = v.category && store.category(v.category); return c ? glyph(c.icon) : icon('grid'); }, bandColor = v => v.category ? store.category(v.category).color : '#52737f';
const band = v => `<div class="band" style="--c:${esc(bandColor(v))}"><button type="button" class="bandface ${v.category ? '' : 'none'} ${iconStyle()}" data-do="morecats" aria-label="Choose the category"><span>${bandFace(v)}</span></button><button type="button" class="bandsum" data-do="calc" aria-label="Amount"><span class="sumrow"><span>Rs</span><b id="sum">${sumText(v)}</b></span><small id="bandcat"><span>${esc(v.category)}</span></small></button></div>`;
const sumText = v => hasSum(v) ? fmt(parseAmount(v.amount)) : '0';
function paintBand() {
  const b = $('#dlg .band'), n = $('#bandcat'); if (!b || n.lastElementChild.textContent === ed.category) return;
  b.style.setProperty('--c', bandColor(ed)); const f = b.querySelector('.bandface'); f.classList.toggle('none', !ed.category);
  swapIn(f, bandFace(ed), 'scale(.4) rotate(-14deg)', 'scale(.5) rotate(10deg)', 520); swapIn(n, esc(ed.category), 'translateY(9px)', 'translateY(-6px)');
}
// A long sum gets smaller figures.
function paintSum() { const b = $('#sum'); if (!b) return; b.textContent = sumText(ed); const n = b.textContent.length; b.parentElement.style.fontSize = n > 11 ? '25px' : n > 8 ? '31px' : ''; }
// The month shown in the small calendar, with the chosen day filled and a dot on days that have expenses.
function calHtml(v) {
  const m = v.calMonth, [from, to] = store.period('Monthly', m + '-01'), start = store.period('Weekly', from)[0], days = [], used = new Set(store.range(from, to).map(r => r.date));
  for (let d = start; d <= to || days.length % 7; d = shiftDay(d, 1)) days.push(d);
  return `<div class="calhead">${btn(icon('left'), 'calm', 'data-v="-1" aria-label="Previous month"', 'ib')}<b>${mName(m)}</b>${btn(icon('right'), 'calm', 'data-v="1" aria-label="Next month"', 'ib')}</div>
<div class="calgrid">${['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(w => `<span class="wd">${w}</span>`).join('')}${days.map(d => d.slice(0, 7) !== m ? '<span></span>' : `<button type="button" data-do="calday" data-v="${d}" class="${d === now ? 'today' : ''} ${d > now ? 'later' : ''}" aria-pressed="${d === v.date}" aria-label="${date(d, { weekday: 'long', day: 'numeric', month: 'long' })}${used.has(d) ? ', has expenses' : ''}">${+d.slice(8)}${used.has(d) ? '<i></i>' : ''}</button>`).join('')}</div>
<div class="calquick">${[['Today', now], ['Yesterday', shiftDay(now, -1)]].map(([n, d]) => btn(n, 'when', `data-v="${d}" aria-pressed="${v.date === d}"`, 'chip')).join('')}</div>`;
}
// The number pad, which can also work out a sum. What is typed shows in the head at once.
const OPS = '+−×÷', KEYS = ['1', '2', '3', '÷', '4', '5', '6', '×', '7', '8', '9', '−', '.', '0', '⌫', '+'];
function calcIn(p) {
  const adds = !hasSum(ed) && !ed.id; p.tabIndex = -1; let x = String(ed.amount ?? '').replace(/[,\s]/g, '').replace(/\*/g, '×').replace(/\//g, '÷').replace(/-/g, '−');
  const value = () => { const s = OPS.includes(x.at(-1)) ? x.slice(0, -1) : x; return s ? parseAmount(s) : 0; };
  const paint = () => {
    const v = value(), ok = !Number.isNaN(v), sum = [...x].some(k => OPS.includes(k)); p.querySelector('.cx').textContent = sum ? x : '';
    p.querySelector('[data-k=use]').disabled = !(v > 0); if (ok) { ed.amount = v > 0 ? String(v) : ''; paintSum(); paintFoot(); } p.querySelector('.padsum b').textContent = sumText(ed);
  };
  const press = k => {
    if (k === 'C') x = ''; else if (k === '⌫') x = x.slice(0, -1);
    else if (k === '=') { const v = value(); if (!Number.isNaN(v)) x = v ? String(v) : ''; }
    else if (k === 'use') { if (!hasSum(ed)) return; $('#dlg .err').textContent = ''; p.hidePopover(); if (adds && ed.category) $('#dlg form').requestSubmit(); else $('#foot').focus({ preventScroll: true }); return; }
    else if (OPS.includes(k)) { if (!x && k !== '−') return; x = OPS.includes(x.at(-1)) ? x.slice(0, -1) + k : x + k; }
    else if (k === '.') { if (!/\.\d*$/.test(x)) x += /\d$/.test(x) ? '.' : '0.'; }
    else { if (/\.\d\d$/.test(x)) return; x += k; }
    paint();
  };
  const names = { '⌫': 'Delete', '÷': 'Divide', '×': 'Times', '−': 'Minus', '+': 'Plus' };
  p.innerHTML = `<div class="padhead"><h2>Enter Amount</h2></div><div class="padsum"><span class="cx"></span><span class="big2">Rs <b aria-live="polite"></b></span></div><div class="grouprow slide" data-n="3" role="group" aria-label="Spent on">${store.groups.map(g => pill('radio', 'stepgroup', g.name, esc(g.name), g.name === ed.group, g.color)).join('')}${btn(icon('plus'), 'newin', 'data-v="group" aria-label="New group" title="New group"', 'newpill sq')}</div><div class="pad">${KEYS.map(k => `<button type="button" data-k="${k}" aria-label="${names[k] || k}">${k === '⌫' ? '<svg class="bksp" viewBox="0 0 28 22" aria-hidden="true"><path d="M9 1h16a3 3 0 0 1 3 3v14a3 3 0 0 1-3 3H9L0 11z"/><path class="cross" d="M13 7l8 8M21 7l-8 8"/></svg>' : k}</button>`).join('')}</div><button type="button" class="btn padset" data-k="use">${!adds ? 'Set Amount' : ed.kind === 'repeat' ? 'Save' : 'Add Transaction'}</button>`;
  // Holding the delete key empties the sum.
  let hold, held = false; const d = p.querySelector('[data-k="⌫"]'); d.onpointerdown = () => { held = false; hold = setTimeout(() => { held = true; press('C'); }, 480); }; d.onpointerup = d.onpointerleave = d.onpointercancel = () => clearTimeout(hold);
  p.onclick = e => { const k = e.target.closest('[data-k]')?.dataset.k; if (k === '⌫' && held) { held = false; return; } if (k) press(k); };
  p.onkeydown = e => { const k = { Enter: 'use', Backspace: '⌫', Delete: 'C', Escape: '', '*': '×', '/': '÷', '-': '−', '+': '+', '=': '=', '.': '.' }[e.key] ?? (/^\d$/.test(e.key) ? e.key : ''); if (k) { e.preventDefault(); press(k); } };
  paint();
}
const timeText = t => { const m = /^(\d\d?):(\d\d) (AM|PM)$/.exec(clock12(t)); return m ? `<b>${m[1].padStart(2, '0')}</b>:<b>${m[2]}</b><b class="ap">${m[3]}</b>` : `<b class="ap">${esc(t) || 'Add time'}</b>`; };
// Fills the small box with the round clock. A choice applies at once.
const timeIn = p => clockIn(p, ed.time, clock, t => { ed.time = t; ed.timed = true; $('#timetext').innerHTML = timeText(t); }, () => { p.hidePopover(); $('#dlg [data-do=time]').focus(); });
// Opens the calendar or the time as a small box on top of everything, below its button or above it when there is no room.
let boxShut = {};
function openBox(b, id, label, fill) {
  if (boxShut.id === id && Date.now() - boxShut.at < 350) return; // the press that just closed it
  let p = document.getElementById(id);
  if (!p) {
    p = document.createElement('div'); p.id = id; p.className = 'calpick'; p.popover = 'auto'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', label);
    p.addEventListener('beforetoggle', e => { if (e.newState === 'closed') { boxShut = { id, at: Date.now() }; $(`#dlg [data-box=${id}]`)?.setAttribute('aria-expanded', 'false'); } });
  }
  (b.closest('.popsheet') || $('#dlg')).append(p); fill(p); p.showPopover(); b.setAttribute('aria-expanded', 'true');
  const r = b.getBoundingClientRect(), w = p.offsetWidth, h = p.offsetHeight, up = r.bottom + h + 10 > innerHeight && r.top > h + 10;
  p.style.left = Math.max(10, Math.min(r.left, innerWidth - w - 10)) + 'px';
  p.style.top = (up ? r.top - h - 6 : Math.max(10, Math.min(r.bottom + 6, innerHeight - h - 10))) + 'px';
  (p.querySelector('[aria-pressed=true]') || p.querySelector('button')).focus({ preventScroll: true });
}
// A new expense takes the time now while its date is today. For another day that would be wrong, so it is left empty, unless a time was chosen.
const setDate = d => { ed.date = d; if (!ed.id && !ed.timed) ed.time = d === now ? clock() : ''; redate(); };
const redate = () => { const d = $('#titlepop .sheetday span'); if (d) d.textContent = dayText(ed.date); $('#datebox').outerHTML = dateBlock(ed); const s = $('#repbox'); if (s) s.innerHTML = subBox(ed); };
// The three kinds of a new expense. A subscription is written now and then adds itself every month.
const TYPES = [['default', 'Default'], ['upcoming', 'Upcoming'], ['subscription', 'Subscription']];
const subBox = v => v.type !== 'subscription' ? '' : `<p class="mute subnote">${icon('repeat')}Added by itself on the ${nth(+v.date.slice(8))} of every month.</p><div class="pills">${pill('checkbox', 'remind', '1', icon('bell') + 'Remind me a day before', v.remind, '', 'id="x-remind"')}</div>`;
// Day of the month and the bell, for a repeating expense.
function repeatBlock(v) {
  const next = store.nextDue({ ...v, day: +v.day });
  return `<div class="pair"><label>Day of every month<select name="day">${Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}" ${+v.day === i + 1 ? 'selected' : ''}>${nth(i + 1)}${i > 27 ? ' (or the month’s last day)' : ''}</option>`).join('')}</select></label>
<p class="mute nextdue">Next: ${date(next, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</p></div>
<div class="pills">${pill('checkbox', 'remind', '1', icon('bell') + 'Remind me a day before', v.remind, '', 'id="x-remind"')}</div>`;
}
function newRepeat() {
  const day = +now.slice(8);
  after = null; entryDialog({ kind: 'repeat', title: '', category: '', group: last('group', store.groups), account: last('account', store.accounts) || store.accounts[0]?.name, amount: '', note: '', day, start: now.slice(0, 7), last: '', remind: true });
}
// All categories as pictures, the ones used most first.
function allCats(v) {
  const l = [...store.data.Categories]; if (v.category && !l.some(c => c.name === v.category)) l.push(store.category(v.category));
  const used = new Map(); for (const r of store.data.Entries) used.set(r.category, (used.get(r.category) || 0) + 1);
  const top = l.filter(c => used.get(c.name)).sort((a, b) => used.get(b.name) - used.get(a.name)).slice(0, 4); return [...top, ...l.filter(c => !top.includes(c))];
}
// One button at the foot of the expense window leads through it: the category, then the amount, then adding it.
const hasSum = v => parseAmount(v.amount) > 0;
const step = v => !v.category ? ['Select Category', 'morecats'] : !hasSum(v) ? ['Enter Amount', 'calc'] : [v.id || v.kind === 'repeat' ? 'Save' : 'Add Transaction', ''];
const footBtn = v => { const [label, act] = step(v); return `<button id="foot" type="${act ? 'button' : 'submit'}" class="btn foot ${act ? '' : 'ready'}" ${act ? `data-do="${act}"` : ''}><span>${label}</span></button>`; };
const EASE = 'cubic-bezier(.22, 1, .36, 1)';
// Puts new content in place of the old one: the old fades away while the new comes in.
function swapIn(box, html, from, to = from, ms = 420) {
  const old = box.lastElementChild, neu = document.createElement('span'); neu.innerHTML = html; [...box.children].slice(0, -1).forEach(x => x.remove()); box.append(neu);
  if (!old) return; if (calm()) return old.remove();
  old.getAnimations().forEach(a => a.cancel()); old.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: to }], { duration: ms * .6, easing: 'ease', fill: 'forwards' }); setTimeout(() => old.remove(), ms * .6);
  neu.animate([{ opacity: 0, transform: from }, { opacity: 1, transform: 'none' }], { duration: ms, easing: EASE });
}
function paintFoot() {
  const b = $('#foot'); if (!b) return; const [label, act] = step(ed); if (b.lastElementChild.textContent === label) return;
  act ? b.dataset.do = act : delete b.dataset.do; b.type = act ? 'button' : 'submit'; b.classList.toggle('ready', !act); swapIn(b, label, 'translateY(14px)', 'translateY(-14px)');
}
// A sheet that slides up over the expense window: the categories or the number pad.
function openSheet(id, label, fill) {
  let p = document.getElementById(id);
  if (!p) { p = document.createElement('div'); p.id = id; p.className = 'popsheet'; p.popover = 'auto'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', label); p.addEventListener('beforetoggle', e => { if (e.newState === 'closed') dragEnd = Date.now(); }); } // the press that closes it does nothing else
  $('#dlg').append(p); fill(p); p.showPopover(); return p;
}
// The steps of a new expense follow each other by themselves: title, category, amount. A press outside a step leaves it for the whole window.
let tsugg = [];
const titleRows = () => tsugg.map((x, n) => { const c = store.category(x.category); return `<button type="button" class="trow" data-do="taketitle" data-v="${n}">${face(c.icon, c.color)}<span class="main"><b>${esc(c.name)}</b><small>${esc(x.title)}</small></span></button>`; }).join('');
function openTitle() {
  tsugg = [];
  const p = openSheet('titlepop', 'Enter Title', p => {
    p.innerHTML = `<div class="padhead"><h2>Enter Title</h2><button type="button" class="sheetday" data-do="cal" data-box="calpop" aria-label="Date">${icon('cal')}<span>${dayText(ed.date)}</span></button></div><input type="text" name="steptitle" value="${esc(ed.title)}" maxlength="80" placeholder="Title" aria-label="Title" enterkeyhint="next"><div class="trows"></div><button type="button" class="btn padset step" data-do="morecats">Select Category</button>`;
  });
  p.querySelector('input').focus({ preventScroll: true });
}
// The title typed in the first step. The sheet grows and shrinks smoothly with the suggestions.
function stepTitle(v) {
  ed.title = v; const own = $('#dlg [name=title]'); if (own) own.value = v;
  const p = $('#titlepop'), h = p.offsetHeight; tsugg = store.suggest(v, 3); p.querySelector('.trows').innerHTML = titleRows();
  const d = p.offsetHeight - h; if (d && !calm()) p.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 320, easing: EASE });
}
const nextStep = () => !hasSum(ed) && !ed.id ? act.calc() : $('#foot').focus({ preventScroll: true });
function openCats() {
  const p = openSheet('catpop', 'Select Category', p => {
  p.innerHTML = `<div class="head"><h2>Select Category</h2><button type="button" class="ib" data-do="closecats" aria-label="Close">${icon('x')}</button></div>
<div class="cattiles">${allCats(ed).map(c => `<button type="button" class="cattile" data-do="pickcat" data-v="${esc(c.name)}" aria-pressed="${c.name === ed.category}">${face(c.icon, c.color)}<span>${esc(c.name)}</span></button>`).join('')}<button type="button" class="cattile add" data-do="newin" data-v="category"><span class="face">${icon('plus')}</span><span>New</span></button></div>`;
  });
  (p.querySelector('[aria-pressed=true]') || p.querySelector('.cattile')).focus({ preventScroll: true });
}
const closeCats = () => { const p = $('#catpop'); if (p?.matches(':popover-open')) p.hidePopover(); };
// What has been written so far, to tell whether leaving would lose anything.
const written = v => JSON.stringify([v.title.trim(), hasSum(v) ? parseAmount(v.amount) : 0, v.category, v.group, v.account, v.date, v.timed ? v.time : '', v.note.trim(), v.type, v.day, !!v.remind]);
function ask(title, words, yes, go) {
  let d = $('#ask'); if (!d) { d = document.createElement('dialog'); d.id = 'ask'; document.body.append(d); }
  d.innerHTML = `<div class="askbox">${icon('alert')}<h2>${title}</h2><p>${words}</p><div>${btn('Cancel', 'asked', '', 'btn alt')}${btn(yes, 'asked', 'data-v="1"', 'btn')}</div></div>`; d.go = go; d.showModal();
}
function leave() {
  if (ed && !after && ed.mark && written(ed) !== ed.mark) return ask('Discard Changes?', 'Are you sure you want to discard your changes?', 'Discard', () => closeDlg());
  closeDlg();
}
// Everything about one expense in one window.
function entryDialog(v) {
  v.mark ??= written(v);
  const rep = v.kind === 'repeat', up = v.table === 'Upcoming', from = !rep && v.id?.startsWith('rep-') && store.data.Repeats.find(r => v.id.startsWith(`rep-${r.id}-`));
  open(`<div class="fullhead">${btn(icon('back'), 'close', 'aria-label="Close" title="Close"', 'ib')}<h2>${rep ? (v.id ? 'Edit repeating expense' : 'New repeating expense') + tip('repeat') : (up ? 'Upcoming expense' : (v.id ? 'Edit' : 'Add') + ' expense') + tip(up ? 'upcoming' : 'entry')}</h2></div>${from ? `<p class="mute">Added by itself from the repeating expense “${esc(from.title || from.category)}”. Changing it here changes only this month.</p>` : ''}
${band(v)}
${rep ? repeatBlock(v) : dateBlock(v) + (v.id ? '' : `<div class="pills types" role="radiogroup" aria-label="Kind of expense">${tip('types')}${TYPES.map(([k, n]) => pill('radio', 'type', k, n, v.type === k, '', `id="ty-${k}"`)).join('')}</div>` + `<div id="repbox">${subBox(v)}</div>`)}
<div class="titlebox">${field('What is it?', text('title', v.title, 'maxlength="80" placeholder="Milk, petrol" role="combobox" aria-expanded="false" aria-controls="sugg" aria-autocomplete="list"'), 'big')}<div id="sugg" role="listbox" aria-label="Earlier items" hidden></div></div>
<fieldset><legend>Spent on</legend><div class="pills even slide" data-n="3" ${room(store.groups, 15, 29)}>${store.groups.map(g => pill('radio', 'group', g.name, esc(g.name), g.name === v.group, g.color)).join('')}${btn(icon('plus'), 'newin', 'data-v="group" aria-label="New group" title="New group"', 'newpill sq')}</div></fieldset>
<fieldset><legend>Paid from</legend><div class="pills even slide" data-n="2" ${room(store.accounts, 15, 66)}>${store.accounts.map(a => pill('radio', 'account', a.name, named(a), a.name === v.account)).join('')}${btn(icon('plus'), 'newin', 'data-v="account" aria-label="New account" title="New account"', 'newpill sq')}</div></fieldset>
${field('Note (optional)', `<textarea name="note" rows="1" maxlength="300">${esc(v.note)}</textarea>`)}
${v.id ? `<div class="rowacts">${del(rep ? 'rmrepeat' : up ? 'rmupcoming' : 'delete', v.id)}${up ? btn(icon('check') + 'Mark as paid', 'paid', `data-id="${esc(v.id)}"`, 'btn alt') : ''}</div>` : ''}<div class="acts catacts"><p class="err" role="alert"></p>${footBtn(v)}</div>`, () => {
    const amount = parseAmount(v.amount);
    if (!(amount > 0)) return 'Enter an amount, for example 1500.';
    if (!v.category) return 'Choose a category.';
    if (!v.group) return 'Choose what it was spent on, for example Personal or Home.';
    if (!v.account) return 'Choose an account.';
    if (rep) {
      const row = { title: v.title.trim(), category: v.category, group: v.group, account: v.account, amount, day: +v.day, start: v.start, last: v.last || '', remind: v.remind ? 'Yes' : '', note: v.note.trim(), id: v.id || uid() };
      if (!change([{ op: 'put', table: 'Repeats', row }])) return 'Not saved.';
      toast(v.id ? 'Saved' : `Added. It will be added by itself on ${date(store.nextDue(row), { day: 'numeric', month: 'short' })}`); autoRepeat(); return;
    }
    if (!v.date) return 'Choose a date.';
    if (!v.id && v.type === 'subscription') {
      // This month's expense is written now; the repeat carries on from next month.
      const rid = uid(), m = v.date.slice(0, 7), r = { title: v.title.trim(), category: v.category, group: v.group, account: v.account, amount, day: +v.date.slice(8), start: m, last: m, remind: v.remind ? 'Yes' : '', note: v.note.trim(), id: rid };
      if (!change([{ op: 'put', table: 'Repeats', row: r }, { op: 'put', table: 'Entries', row: { date: v.date, title: r.title, category: r.category, group: r.group, account: r.account, amount, note: r.note, id: `rep-${rid}-${m}`, time: v.time } }])) return 'Not saved.';
      toast(`${rs(amount)} added. It repeats on the ${nth(r.day)} of every month.`, null, r.category); return;
    }
    const row = { date: v.date, title: v.title.trim(), category: v.category, group: v.group, account: v.account, amount, note: v.note.trim(), id: v.id || uid(), time: v.time }, s = store;
    if (!v.id) { LS.setItem('daily:account', row.account); LS.setItem('daily:group', row.group); }
    const table = up || (!v.id && v.type === 'upcoming') ? 'Upcoming' : 'Entries';
    if (!change([{ op: 'put', table, row }])) return 'Not saved.';
    v.id ? toast('Saved') : toast(table === 'Upcoming' ? `${rs(amount)} upcoming on ${dName(row.date)}. It counts once you mark it paid.` : `${rs(amount)} added to ${row.group}${row.date === now ? '' : ', ' + dName(row.date)}`, () => { if (s === store) change([{ op: 'del', table, row: { id: row.id } }]); }, row.category);
  }, v);
}
// The amount an account starts a month with. It belongs to that month only and is not a transaction.
function amountDialog(name) {
  const m = month, last = shiftMonth(m, -1), was = store.monthly(last).list.find(a => a.name === name), full = date(last + '-01', { month: 'long' });
  open(`<h2>${esc(name)}, ${mName(m)}${tip('amount')}</h2>${field('Amount for this month (PKR)', text('amount', store.amountFor(m, name) || '', 'inputmode="decimal" placeholder="0" autofocus'), 'big')}
${was?.amount ? `<p class="mute">${full} had ${fmt(was.amount)}, and ${was.left < 0 ? `went over by ${fmt(-was.left)}` : `${fmt(was.left)} was left`}.</p>` : ''}<p class="mute">Only for ${mName(m)}. What you spend in this month comes off it.</p>${acts('Save')}`, f => {
    const raw = f.get('amount').trim(), n = raw ? parseAmount(raw) : 0; if (Number.isNaN(n)) return 'Enter the amount as a number.';
    if (change([store.amountOp(m, name, n)])) toast('Saved');
  });
  $('#dlg [name=amount]').select();
}
// All accounts in one sheet, for a month that has no amounts yet.
function amountsDialog(m = month) {
  if (store.accounts.length < 2) { month = m; return amountDialog(store.accounts[0].name); }
  const last = shiftMonth(m, -1), was = store.monthly(last).list, name = date(last + '-01', { month: 'long' });
  open(`<h2>Amounts for ${mName(m)}${tip('amount')}</h2><div class="amts">${store.accounts.map((a, i) => `<label><span class="who">${named(a)}<small>${was[i].amount ? `${name} had ${fmt(was[i].amount)}` : ''}</small></span><input type="text" name="m${i}" value="${store.amountFor(m, a.name) || ''}" inputmode="decimal" placeholder="0" aria-label="Amount in ${esc(a.name)}"></label>`).join('')}</div>${acts('Save')}`, f => {
    const l = store.accounts.map((a, i) => [a.name, f.get('m' + i).trim()]).map(([n, v]) => [n, v ? parseAmount(v) : 0]); if (l.some(([, v]) => Number.isNaN(v))) return 'Enter the amounts as numbers.';
    const ops = l.filter(([n, v]) => v !== store.amountFor(m, n)).map(([n, v]) => store.amountOp(m, n, v)); if (!ops.length || change(ops)) toast('Saved');
  }, null, 'sheet');
}
// Expenses written before signing in that were not moved into the account. “Keep apart” is remembered until there are more of them.
function leftBehind() {
  if (!signedIn()) return ''; const n = (d => d.Entries.length + d.Upcoming.length)(new Store('local').data); if (!n || LS.getItem('daily:apart') === String(n)) return '';
  return `<div class="note"><span><b>${plural(n, 'expense is', 'expenses are')} only on this device.</b> ${n === 1 ? 'It was' : 'They were'} added before you signed in.</span><span class="chips">${btn('Move into my account', 'bringin', '', 'btn')}${btn('Keep apart', 'keepapart', `data-v="${n}"`, 'chip')}</span></div>`;
}
const cleanName = s => String(s).replace(/\|/g, ' ').trim();
const iconPicker = v => `<fieldset><legend>Icon</legend><div class="icons ${iconStyle()}" style="--c:${esc(v.color || '#2a7f74')}">${[...new Set([v.icon, ...Object.keys(ICONS)])].map(i => `<label title="${esc(ICONS[i]?.[0] || i)}"><input type="radio" name="icon" value="${esc(i)}" aria-label="${esc(ICONS[i]?.[0] || i)}" ${i === v.icon ? 'checked' : ''}><span>${glyph(i)}</span></label>`).join('')}</div></fieldset>`;
const nameField = v => field('Name', text('name', v.name, 'maxlength="40" autofocus'));
// Items written before, shown under the title while typing. Picking one also picks its category.
let sugg = [], at = -1;
function showSugg(list) {
  const b = $('#sugg'), i = $('#dlg [name=title]'); if (!b) return; sugg = list; at = -1; b.hidden = !list.length; i.setAttribute('aria-expanded', !!list.length); i.removeAttribute('aria-activedescendant');
  b.innerHTML = list.map((x, n) => { const c = store.category(x.category); return `<button type="button" tabindex="-1" role="option" id="sg-${n}" data-do="usetitle" data-v="${n}">${face(c.icon, c.color)}<span class="main">${esc(x.title)}<small>${esc(c.name)}</small></span></button>`; }).join('');
}
function setCategory(name) { ed.category = name; paintBand(); paintFoot(); }
function useTitle(x) { const i = $('#dlg [name=title]'); i.value = ed.title = x.title; setCategory(x.category); showSugg([]); $('#dlg .err').textContent = ''; }
document.addEventListener('keydown', e => {
  if (!sugg.length || e.target.name !== 'title') return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { at = (at + (e.key === 'ArrowDown' ? 1 : -1) + sugg.length) % sugg.length; [...$('#sugg').children].forEach((b, n) => b.setAttribute('aria-selected', n === at)); e.target.setAttribute('aria-activedescendant', 'sg-' + at); }
  else if (e.key === 'Enter' && at >= 0) useTitle(sugg[at]); else if (e.key === 'Escape') showSugg([]); else return;
  e.preventDefault();
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.name === 'steptitle') { e.preventDefault(); openCats(); } });
document.addEventListener('mousedown', e => { if (e.target.closest('#sugg')) e.preventDefault(); }); // keeps the cursor in the title
document.addEventListener('focusout', e => { if (e.target.name === 'title' && e.target.closest('#dlg')) showSugg([]); });
const swatches = v => `<fieldset><legend>Colour</legend><div class="swatches">${[...new Set(['#1c9a38', '#3d5bd6', '#c23a33', ...COLORS, v])].map((x, i) => `<label style="--c:${esc(x)}"><input type="radio" name="color" value="${esc(x)}" aria-label="Colour ${i + 1}" ${x === v ? 'checked' : ''}><i></i></label>`).join('')}</div></fieldset>`;
// Keeps filters and the open page pointing at something that was renamed.
function renamed(k, was, name) {
  if (!was) return; for (const f of [F, Z.f]) f[k + 's'] = f[k + 's'].map(x => x === was ? name : x);
  if (page === 'detail' && detail.k === k && detail.v === was) { history.replaceState(history.state, '', `#${k}/${encodeURIComponent(name)}`); detail.v = name; }
}
function accountDialog(a) {
  const v = a || { name: '', icon: 'bank' };
  open(`<h2>${a ? 'Edit' : 'New'} account</h2>${nameField(v)}${iconPicker(v)}${a ? '' : field(`Amount for ${mName(month)} (PKR)`, text('opening', '', 'inputmode="decimal" placeholder="0"'))}${acts('Save', a?.id ? del('rmaccount', a.id) : '')}`, f => {
    const name = cleanName(f.get('name')), raw = a ? '' : f.get('opening').trim(), amount = raw ? parseAmount(raw) : 0;
    if (!name) return 'Enter a name.';
    if (store.accounts.some(x => x.name !== a?.name && same(x.name, name))) return 'There is already an account with this name.';
    if (Number.isNaN(amount)) return 'Enter the amount as a number.';
    renamed('account', a?.name, name);
    change([...store.renameOps('Accounts', { name, icon: f.get('icon') || 'bank', id: a?.id || uid() }, a?.name), ...(amount ? [store.amountOp(month, name, amount)] : [])]);
    return closeDlg(name);
  });
}
function groupDialog(g) {
  const v = g || { name: '', color: COLORS[(store.groups.length + 1) % COLORS.length] };
  open(`<h2>${g ? 'Edit' : 'New'} group</h2>${field('Name', text('name', v.name, 'maxlength="40" autofocus placeholder="For example Office"'))}${swatches(v.color)}${acts('Save', g?.id ? del('rmgroup', g.id) : '')}`, f => {
    const name = cleanName(f.get('name')); if (!name) return 'Enter a name.';
    if (store.groups.some(x => x.name !== g?.name && same(x.name, name))) return 'There is already a group with this name.';
    renamed('group', g?.name, name);
    change(store.renameOps('Groups', { name, color: f.get('color'), id: g?.id || uid() }, g?.name));
    return closeDlg(name);
  });
}
function categoryDialog(c) {
  const v = c || { name: '', icon: 'tag', color: COLORS[store.data.Categories.length % COLORS.length] };
  open(`<h2>${c ? 'Edit' : 'New'} category</h2>${nameField(v)}${swatches(v.color)}${iconPicker(v)}${acts('Save', c ? del('rmcategory', c.id) : '')}`, f => {
    const name = cleanName(f.get('name')); if (!name) return 'Enter a name.';
    if (store.data.Categories.some(x => x.id !== c?.id && same(x.name, name))) return 'There is already a category with this name.';
    if (c) for (const f of [F, Z.f]) f.cats = f.cats.map(x => x === c.name ? name : x);
    change(store.renameOps('Categories', { name, icon: f.get('icon') || 'tag', color: f.get('color'), id: c?.id || uid() }, c?.name));
    return closeDlg(name);
  });
}
// The month or year shown on the Summary page, and a file for it.
const period = () => by === 'Range' ? own : by === 'Year' ? { y: month.slice(0, 4) } : { m: month };
function saveFile(name, bytes, type) {
  if (Phone) return Phone.save(name, type, base64(bytes));
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); return true;
}
function download(bytes, ext, type) {
  const name = `Expense Diary - ${by === 'Range' ? daysName(own) : by === 'Year' ? month.slice(0, 4) : mName(month)}.${ext}`;
  toast(saveFile(name, bytes, type) ? `${name} ${Phone ? 'saved in Downloads' : 'downloaded'}` : 'Not saved: the phone’s storage is full or blocked.');
}
const saveCopy = name => saveFile(`${name}-${today()}.json`, new TextEncoder().encode(JSON.stringify(store.data, null, 1)), 'application/json');
// A new beginning. Nothing changes until the button is pressed; then the old sheet is brought up to date first and left as it is.
function newSheetDialog() {
  if (signedIn() && (!ready() || !navigator.onLine)) return toast(navigator.onLine ? 'Not started: reconnect to Google first (tap the status at the top).' : 'Not started: this needs the internet.');
  const n = store.data.Entries.length, till = date(now, { day: 'numeric', month: 'short', year: 'numeric' }), name = `Expense Diary (until ${till})`;
  open(`<h2>Are you sure you want to start a new sheet?</h2><ul class="willdo"><li>${n ? `${plural(n, 'expense', 'expenses')} and all monthly amounts, upcoming and repeating expenses` : 'Everything recorded so far'} will be removed from the app${signedIn() ? ', on all your devices' : ''}.</li>
${signedIn() ? `<li>The old sheet stays in your Google Drive, complete, as “${esc(name)}”.</li><li>A new, empty sheet is made, and the app works with that one from now on.</li>` : ''}<li>A backup file is downloaded first, so you can bring everything back with “Restore from file”.</li></ul>
<div class="choice"><label><input type="radio" name="keep" value="" checked><span>Start with everything new<small>The usual groups and categories, and one account.</small></span></label><label><input type="radio" name="keep" value="1"><span>Keep my accounts, groups and categories<small>Only the expenses and amounts start again.</small></span></label></div>${acts('Yes, start new')}`, f => {
    if (busy) return 'Syncing just now. Try again in a moment.';
    if (!saveCopy('expense-diary-before-new-sheet')) return 'Nothing was changed: the backup could not be saved.';
    beginNew(!!f.get('keep'), name); return signedIn() ? 'Starting the new sheet…' : 'Starting…';
  });
}
async function beginNew(keep, name) {
  const s = store, b = $('#dlg .acts .btn:last-child'), form = $('#dlg form'); b.disabled = busy = true; clearTimeout(timer);
  try {
    if (signedIn()) await startNew(s, new Google(token().t, CONFIG), keep, name); else s.startOver(keep);
  } catch (e) {
    busy = false; s.load(); render(); if (e.status === 401) LS.removeItem('daily:token'); paintStatus();
    if (form.isConnected && $('#dlg').open) { b.disabled = false; $('#dlg .err').textContent = s.p.sheetId ? `Not started: ${e.status === 0 ? 'no connection' : e.message || e}. Your record is unchanged.` : 'The new sheet is made as soon as there is a connection.'; }
    return;
  }
  busy = false; status = statusErr = ''; F = blankF(); Z.f = blankF(); month = now.slice(0, 7);
  if (s === store) { if (form.isConnected && $('#dlg').open) { after = null; closeDlg(); } go('home'); toast(signedIn() ? 'New sheet started' : 'New record started'); }
}
async function restoreDialog(file) {
  const b = readBackup(await file.text());
  if (!b) return toast('That is not an Expense Diary backup file.');
  const l = newest(b.data.Entries), d = x => date(x.date, { day: 'numeric', month: 'short', year: 'numeric' });
  open(`<h2>Restore this backup?</h2><p>${plural(l.length, 'transaction', 'transactions')}${l.length ? `, from ${d(l.at(-1))} to ${d(l[0])}` : ''}.${b.bad ? ` ${plural(b.bad, 'damaged row', 'damaged rows')} will be skipped.` : ''}</p>
<div class="choice"><label><input type="radio" name="how" value="keep" checked><span>Bring back what is in the file<small>Transactions added since the backup stay.</small></span></label><label><input type="radio" name="how" value="all"><span>Replace everything<small>Transactions that are not in the file are deleted. A copy of what you have now is downloaded first.</small></span></label></div>${acts('Restore')}`, f => {
    const all = f.get('how') === 'all';
    if (all) { if (!confirm('Delete everything that is not in this file?')) return 'Nothing was changed.'; if (!saveCopy('expense-diary-before-restore')) return 'Nothing was changed: the copy could not be saved.'; }
    try { restore(store, b.data, all); } catch { store.load(); return 'Not restored: this browser’s storage is full.'; }
    render(); later(); toast('Backup restored');
  });
}
// A small box beside the "i". Pressing anywhere else, scrolling or Esc closes it.
let helpBox, helpShut = {};
function help(k, b) {
  const open = helpBox?.isConnected && helpBox.matches(':popover-open');
  if (open) helpBox.hidePopover();
  if ((open && helpBox.from === b) || (helpShut.from === b && Date.now() - helpShut.at < 350)) return;
  helpBox?.remove();
  const [title, what, how] = HELP[k], box = helpBox = document.createElement('div');
  box.className = 'help'; box.popover = 'auto'; box.from = b;
  box.innerHTML = `<strong>${esc(title)}</strong><p>${esc(what)}</p><p>${esc(how)}</p>`;
  (b.closest('dialog') || document.body).append(box);
  box.addEventListener('beforetoggle', e => { if (e.newState === 'closed') { helpShut = { from: b, at: Date.now() }; b.setAttribute('aria-expanded', 'false'); } });
  box.showPopover(); b.setAttribute('aria-expanded', 'true');
  const r = b.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight, mid = r.left + r.width / 2;
  const left = Math.max(10, Math.min(mid - 30, innerWidth - w - 10)), up = r.bottom + h + 12 > innerHeight && r.top > h + 12;
  box.style.left = left + 'px';
  box.style.top = (up ? r.top - h - 5 : Math.max(10, Math.min(r.bottom + 5, innerHeight - h - 10))) + 'px';
  box.style.setProperty('--at', mid - left + 'px');
  box.classList.toggle('up', up);
  addEventListener('scroll', e => { if (e.target !== box && box.isConnected) box.hidePopover(); }, { capture: true, once: true });
}
// A short word at the bottom: a picture, what happened, and Undo when it can be taken back. `of` is the category it is about.
function toast(words, undo, of) {
  const e = $('#toast'), hide = () => e.matches(':popover-open') && e.hidePopover(), k = /^(Not |No |Sign-in|That is not|Google)/.test(words) ? 'alert' : /deleted|stopped|removed/i.test(words) ? 'trash' : 'check', cat = of && store.category(of);
  e.innerHTML = `${cat && k === 'check' ? face(cat.icon, cat.color) : `<span class="noteicon ${k === 'alert' ? 'warn' : ''}">${icon(k)}</span>`}<span class="said">${esc(words).replace(/^(Rs \S+) (?:paid and )?added to (.+)$/, (m, sum, where) => `<b>${sum} ${m.includes('paid and') ? 'paid' : 'added'}</b><small>to ${where}</small>`)}</span>`;
  if (undo) { const b = document.createElement('button'); b.type = 'button'; b.className = 'undo'; b.textContent = 'Undo'; b.onclick = () => { undo(); hide(); }; e.append(b); }
  e.classList.toggle('plain', !undo); hide(); e.showPopover(); clearTimeout(toastT); toastT = setTimeout(hide, undo ? 7000 : 3500);
}
function remove(table, id, words, more = []) {
  const row = find(table, id), s = store; after = null; closeDlg(); if (!row) return;
  const gone = [[table, row], ...more];
  if (change(gone.map(([t, r]) => ({ op: 'del', table: t, row: { id: r.id } })))) toast(words, () => { if (s === store) change(gone.map(([t, r]) => ({ op: 'put', table: t, row: r }))); });
}
// Accounts and groups that transactions still use are not deleted, so no amount goes missing from the totals.
function removeNamed(table, id, word) {
  const x = find(table, id), n = x && store.uses(table, x.name); if (!x) return;
  if (n) { $('#dlg .err').textContent = `${plural(n, 'transaction uses', 'transactions use')} this ${word}, so it cannot be deleted. You can rename it.`; return; }
  if (store.data[table].length < 2) { $('#dlg .err').textContent = `Keep at least one ${word}.`; return; }
  for (const f of [F, Z.f]) f[word + 's'] = f[word + 's'].filter(y => y !== x.name);
  remove(table, id, `${x.name} deleted`, table === 'Accounts' ? store.data.Amounts.filter(r => r.account === x.name).map(r => ['Amounts', r]) : []); if (page === 'detail') go('home');
}

/* ---------- actions ---------- */
const shade = n => { const e = document.createElement('i'); e.style.color = `var(${n})`; document.body.append(e); const v = getComputedStyle(e).color; e.remove(); return v; };
let told = '', looked;
const theme = () => { const t = store.setting('theme'); document.documentElement.style.colorScheme = t; if (Phone && looked !== t) { looked = t; Phone.look(shade('--bg'), shade('--card')); } };
// The widgets and the phone's notifications learn of every change.
const tell = () => {
  const f = Phone ? facts(store, now) : Desktop && `Spent today: ${rs(store.spent(now, now))}\nLeft in ${date(now, { month: 'long' })}: ${rs(store.monthly(now.slice(0, 7)).left)}`;
  if (f && f !== told) { told = f; if (Phone) Phone.facts(f); else Desktop.sums(f); }
};
const find = (t, id) => store.data[t].find(r => r.id === id);
const act = {
  phonenotify: () => Phone.askNotify(), add: () => newEntry(), edit: d => { const r = find('Entries', d.id); if (r) { after = null; entryDialog({ ...r, time: r.time || '' }); } },
  newrepeat: () => newRepeat(),
  repeat: d => { const r = find('Repeats', d.id); if (r) { after = null; entryDialog({ ...r, kind: 'repeat', remind: r.remind === 'Yes' }); } },
  bell: d => { const r = find('Repeats', d.id); if (r) { change([{ op: 'put', table: 'Repeats', row: { ...r, remind: r.remind === 'Yes' ? '' : 'Yes' } }]); toast(r.remind === 'Yes' ? 'Reminder off' : 'You will be reminded a day before'); } },
  upcoming: d => { const r = find('Upcoming', d.id); if (r) { after = null; entryDialog({ ...r, time: r.time || '', table: 'Upcoming' }); } },
  rmupcoming: d => remove('Upcoming', d.id, 'Upcoming expense deleted'),
  // Paid: it moves to the expenses, dated now, and counts from then on.
  paid: d => {
    const r = find('Upcoming', d.id), s = store; if (!r) return; const row = { ...r, date: now, time: clock() }; after = null; if ($('#dlg').open) closeDlg();
    if (change([{ op: 'del', table: 'Upcoming', row: { id: r.id } }, { op: 'put', table: 'Entries', row }])) toast(`${rs(r.amount)} paid and added to ${r.group}`, () => { if (s === store) change([{ op: 'del', table: 'Entries', row: { id: r.id } }, { op: 'put', table: 'Upcoming', row: r }]); }, r.category);
  },
  rmrepeat: d => remove('Repeats', d.id, 'Repeating expense stopped. Expenses already added stay.'),
  usetitle: d => useTitle(sugg[d.v]), help: (d, b) => help(d.v, b),
  welcome: d => { change([store.settingOp('welcomed', '1')]); if (d.v) go('settings'); },
  when: d => { $('#calpop').hidePopover(); setDate(d.v); ($('#titlepop:popover-open input') || $('#dlg .daybtn')).focus(); },
  cal: (d, b) => { ed.calMonth = ed.date.slice(0, 7); openBox(b, 'calpop', 'Choose a date', p => { p.innerHTML = calHtml(ed); }); }, time: (d, b) => openBox(b, 'timepop', 'Choose a time', timeIn), calc: () => { const p = openSheet('calcpop', 'Enter Amount', calcIn); fitRows(p); p.focus({ preventScroll: true }); reveal(p.querySelector('.slide :checked')); },
  calm: d => { ed.calMonth = shiftMonth(ed.calMonth, +d.v); $('#calpop').innerHTML = calHtml(ed); $(`#calpop [data-do=calm][data-v="${d.v}"]`).focus(); },
  calday: d => { $('#calpop').hidePopover(); setDate(d.v); ($('#titlepop:popover-open input') || $('#dlg .daybtn')).focus(); },
  // Add an account, group or category from inside an expense, then come back with it chosen.
  morecats: () => openCats(), closecats: () => { closeCats(); $('#foot').focus(); },
  pickcat: d => { ed.picked = true; closeCats(); setCategory(d.v); $('#dlg .err').textContent = ''; nextStep(); },
  taketitle: d => { const x = tsugg[d.v]; ed.title = $('#dlg [name=title]').value = x.title; ed.picked = true; setCategory(x.category); nextStep(); },
  newin: d => { document.querySelectorAll('.popsheet:popover-open').forEach(p => p.hidePopover()); const v = ed; after = made => { if (made) v[d.v] = made; entryDialog(v); }; ({ category: categoryDialog, group: groupDialog, account: accountDialog })[d.v](); },
  delete: d => remove('Entries', d.id, 'Expense deleted'), rmcategory: d => remove('Categories', d.id, 'Category deleted. Its transactions are kept.'),
  rmaccount: d => removeNamed('Accounts', d.id, 'account'), rmgroup: d => removeNamed('Groups', d.id, 'group'),
  amounts: () => amountsDialog(), newmonth: () => { month = now.slice(0, 7); if (page !== 'home') go('home'); else render(); amountsDialog(); },
  bringin: () => { const l = new Store('local'); queueAll(store, l); l.clear(); LS.removeItem('daily:apart'); render(); later(); toast('Moved into your account'); }, keepapart: d => { LS.setItem('daily:apart', d.v); render(); },
  amount: d => amountDialog(d.v), account: d => accountDialog(d.v && store.accounts.find(a => a.name === d.v)), group: d => groupDialog(d.v && store.group(d.v)), category: d => categoryDialog(d.id && find('Categories', d.id)),
  month: d => { month = shiftMonth(month, +d.v); limit = 200; render(); }, year: d => { month = shiftMonth(month, 12 * d.v); limit = 200; render(); }, today: () => toMonth(now.slice(0, 7)),
  pickmonth: d => toMonth(d.v),
  openmonth: d => { month = d.v; by = 'Month'; limit = 200; render(); scrollTo(0, 0); }, opengroup: d => { if (by === 'Range') { F = { ...blankF(), groups: [d.v], range: own }; return go('transactions'); } go('group/' + encodeURIComponent(d.v)); detail.span = by; render(); }, cat: d => { detail.cat = detail.cat === d.v ? '' : d.v; render(); },
  seeall: () => { F = blankF(); go('transactions'); }, showcat: d => { F = { ...blankF(), cats: [d.v], ...(page === 'summary' && by === 'Range' && { range: own }) }; go('transactions'); }, clear: () => { F = blankF(); render(); }, filters: () => filterDialog(), clearx: () => { Object.assign(X(), blankX(), { groups: [] }); limit = 200; closeDlg(); render(); $('#f-btn')?.focus({ preventScroll: true }); }, torepeats: () => { if (folded('rep')) $('#fold-rep').click(); $('.repeats:not(.upcoming)').scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); },
  fold: (d, b) => { const shut = b.closest('.fold').classList.toggle('shut'); LS.setItem('daily:fold' + (d.v && ':' + d.v), shut ? '1' : ''); b.setAttribute('aria-expanded', !shut); b.title = `${shut ? 'Show' : 'Hide'} ${d.what}`; },
  zperiod: () => periodDialog(), zoptions: () => historyDialog(), zall: () => zList(), zsearch: () => { zList(); $('#f-q')?.focus(); }, zclear: () => { Z.f = blankF(); render(); }, zaccounts: () => accountsDialog(), zaccount: d => { Z.f.accounts = d.v ? [d.v] : []; Z.cat = ''; if ($('#dlg').open) closeDlg(); render(); $('#z-acc')?.focus({ preventScroll: true }); }, zcat: d => zOpen(d.v || Z.cat),
  zpick: d => { Z.pick = { from: d.from, to: d.to }; Z.tab = 'now'; Z.cat = ''; limit = 200; render(); glide(0); }, zunpick: () => { Z.pick = null; Z.cat = ''; render(); }, zstep: d => { Z.pick = cycle(Z, Z.pick.from, +d.v); render(); },
  zmore: () => { Z.count = Math.min(60, Z.count + 5); saveZ(); render(); }, zcount: d => { Z.count = Math.max(1, Math.min(60, Z.count + +d.v)); saveZ(); $('#dlg output').textContent = Z.count; render(); },
  pkind: d => { zd.kind = d.v; document.querySelectorAll('.pcard').forEach(c => { const on = c.dataset.v === d.v; c.classList.toggle('on', on); c.querySelector('.ptitle').setAttribute('aria-pressed', on); }); },
  pdate: d => { const one = d.v === 'start'; zd.kind = one ? 'cycle' : 'range'; pickR = one ? { one, from: zd.start, to: zd.start, m: zd.start.slice(0, 7) } : { from: zd.from, to: zd.to, pick: 'from', m: zd.from.slice(0, 7) };
    morph(`<h2>${one ? 'Beginning' : 'Date range'}</h2><div id="rangebox">${rangeHtml()}</div><div class="acts two2"><p class="err" role="alert"></p>${btn('Back', 'pmain')}${btn('OK', 'pdone', 'id="rok"', 'btn')}</div>`); },
  pmain: () => morph(periodHtml()), pdone: () => { if (pickR.one) zd.start = pickR.from; else { zd.from = pickR.from; zd.to = pickR.to || pickR.from; } morph(periodHtml()); }, pnoend: () => { zd.to = ''; zd.kind = 'range'; morph(periodHtml()); },
  range: () => rangeDialog(), unrange: () => { setRange(null); $('#r-btn')?.focus(); }, rall: () => { const mine = pickR.report; closeDlg(); mine ? setOwn(allDays()) : setRange({ all: true }); }, owndates: () => rangeDialog(true),
  rfield: d => { pickR.pick = d.v; if (pickR[d.v]) pickR.m = pickR[d.v].slice(0, 7); paintRange(`[data-do=rfield][data-v=${d.v}]`); },
  rmonth: d => { pickR.m = shiftMonth(pickR.m, +d.v); paintRange(`[data-do=rmonth][data-v="${d.v}"]`); },
  // The first press is the start, the next one the end. An end before the start becomes the new start.
  rday: d => { const r = pickR; if (r.one) r.from = r.to = d.v; else if (r.pick === 'from' || d.v < r.from) { r.from = d.v; if (r.to < d.v) r.to = ''; } else r.to = d.v; r.pick = 'to'; paintRange(`[data-do=rday][data-v="${d.v}"]`); },
  unfilter: d => { if (Array.isArray(X()[d.k])) X()[d.k] = X()[d.k].filter(x => x !== d.v); else if (d.k === 'amount') X().min = X().max = 0; else X()[d.k] = ''; limit = 200; render(); $('#f-btn')?.focus(); }, more: () => { limit += 200; render(); },
  back: () => { if (history.state?.inApp) history.back(); else go(part ? 'settings' : 'home'); },
  close: () => leave(), asked: d => { const a = $('#ask'); a.close(); if (d.v) a.go(); }, signin: () => signIn('choose'), signout: signOut,
  status: () => !signedIn() ? signIn('choose') : !ready() ? signIn('hint') : runSync(),
  recreate: () => { store.load(); store.p.sheetId = ''; store.save(); queueAll(store); status = statusErr = ''; runSync(); },
  backup: () => saveCopy('expense-diary'), newsheet: () => newSheetDialog(),
  pdf: () => download(pdf(store.data, period()), 'pdf', 'application/pdf'), xlsx: () => download(xlsx(store.data, period()), 'xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
  pickfile: () => { const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json'; i.onchange = () => i.files[0] && restoreDialog(i.files[0]); i.click(); },
};
function show(y = 0) { route(); limit = 200; Z.cat = ''; place = y; render(); }
let place = null; const places = new Map(); history.scrollRestoration = 'manual'; // where each page was left
function go(p) { places.set(location.hash, scrollY); history.pushState({ inApp: true }, '', '#' + p); show(); }
addEventListener('popstate', () => { after = null; if ($('#dlg').open) closeDlg(); show(places.get(location.hash) || 0); });

document.addEventListener('click', e => { const b = e.target.closest('[data-do],[data-go]'); if (b) b.dataset.go ? go(b.dataset.go) : act[b.dataset.do](b.dataset, b); });
document.addEventListener('submit', e => { e.preventDefault(); const r = onSave?.(new FormData(e.target)); if (typeof r === 'string') $('#dlg .err').textContent = r; else if (!r) closeDlg(); });
// A press outside a sheet slides it down again. It has to begin outside too, so a slider let go out there does not close it.
let outside = false;
const offSheet = e => { const d = $('#dlg'), r = d.getBoundingClientRect(); return e.target === d && d.classList.contains('sheet') && (e.clientY < r.top || e.clientX < r.left || e.clientX > r.right); };
$('#dlg').addEventListener('pointerdown', e => { outside = offSheet(e); });
$('#dlg').addEventListener('click', e => { if (outside && offSheet(e)) closeDlg(); });
$('#dlg').addEventListener('cancel', e => { if (e.target !== $('#dlg')) return; if (after) { e.preventDefault(); closeDlg(); } else if (ed) { e.preventDefault(); leave(); } });
document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.f === 'q') { F.q = t.value; limit = 200; return render(); }
  if (t.name === 'pn' || t.name === 'pdays') { t.value = t.value.replace(/\D/g, ''); zd[t.name === 'pn' ? 'n' : 'days'] = +t.value; act.pkind({ v: t.name === 'pn' ? 'cycle' : 'days' }); $('.pcur').textContent = zCurrent(); return; }
  if (t.name === 'xmin' || t.name === 'xmax') paintAmount(t);
  if (t.name === 'steptitle') return stepTitle(t.value);
  if (t.name === 'stepgroup') { ed.group = t.value; const r = [...document.querySelectorAll('#dlg [name=group]')].find(x => x.value === t.value); if (r) { r.checked = true; reveal(r); } reveal(t, true); return; }
  if (t.matches('textarea')) grow(t);
  if (t.closest('#dlg')) { const x = $('#dlg .err'); if (x) x.textContent = ''; if (ed && t.name in ed && !['repeat', 'remind', 'day'].includes(t.name)) ed[t.name] = t.value;
    if (ed && t.name === 'title') { const l = store.suggest(t.value); showSugg(l); const hit = l.find(x => same(x.title, t.value)); if (hit && !ed.picked && !ed.id) setCategory(hit.category); }
    if (ed && t.name === 'type') { if (t.value === 'subscription' && ed.remind === undefined) ed.remind = true; $('#repbox').innerHTML = subBox(ed); }
    if (ed && t.name === 'remind') ed.remind = t.checked;
    if (ed && t.name === 'day') { ed.day = +t.value; ed.start = store.dueIn({ day: ed.day }, now.slice(0, 7)) >= now || ed.last ? ed.start : shiftMonth(now.slice(0, 7), 1); $('.nextdue').textContent = 'Next: ' + date(store.nextDue({ ...ed, day: ed.day }), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); }
    if (t.name === 'color') $('#dlg .icons')?.style.setProperty('--c', t.value); }
});
document.addEventListener('change', e => {
  const t = e.target, d = t.dataset;
  if (t.closest('#dlg .slide')) reveal(t, true);
  if (d.all) { F[d.all] = []; limit = 200; return render(); }
  if (d.tick) { F[d.tick] = t.checked ? [...F[d.tick], t.value] : F[d.tick].filter(x => x !== t.value); limit = 200; render(); return reveal(document.getElementById(t.id), true); }
  // “All” stands for no category in particular, so it and the others switch each other off.
  if (t.name === 'xcat') { const l = [...document.querySelectorAll('#dlg [name=xcat]')]; if (!t.value) l.forEach(x => { x.checked = !x.value; }); else l[0].checked = !l.slice(1).some(x => x.checked); }
  if (t.name === 'ztab') { Z.tab = t.value; Z.cat = ''; return render(); }
  if (t.name === 'punit') { zd.unit = t.value; $('.pcur').textContent = zCurrent(); return; }
  if (t.name === 'ztotals') { Z.sofar = !!t.value; saveZ(); return render(); }
  if (t.name === 'zavg') { Z.avg = t.checked; saveZ(); return render(); }
  if (t.name === 'span') { detail.span = t.value; detail.cat = ''; render(); }
  if (t.name === 'by') { if (t.value === 'Range' && !own) { render(); return rangeDialog(true); } by = t.value; limit = 200; render(); }
  if (t.name === 'icons') change([store.settingOp('look', t.value === 'color' ? '' : t.value)]);
  if (t.name === 'theme') change([store.settingOp('theme', t.value)]);
  if (t.name === 'autostart') Desktop.setAutostart(t.checked);
  if (t.name === 'notify') change([store.settingOp(t.value, t.checked ? '' : 'off')]);
});
addEventListener('storage', e => { if (e.key === P + store.email) { store.load(); if (!typing()) render(); } });
addEventListener('resize', () => { fitRows(); if (strip && !drag?.on && !grab) { strip.touched = false; placeStrip(); } });
const vv = window.visualViewport;
if (vv) { const lift = () => document.documentElement.style.setProperty('--kb', (vv.scale > 1.01 ? 0 : Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop))) + 'px'); vv.addEventListener('resize', lift); vv.addEventListener('scroll', lift); }
addEventListener('online', runSync); addEventListener('offline', paintStatus);

// Google's pass lasts an hour. Renew it without a tap when the app is opened; try once, then show "Tap to reconnect".
function renew() {
  if (!CONFIG.clientId || !signedIn() || ready() || !navigator.onLine || $('#dlg').open || typing()) return false;
  if (Date.now() - Number(sessionStorage.getItem('daily:tried') || 0) < 10 * 60e3) return false;
  sessionStorage.setItem('daily:tried', Date.now()); signIn('silent'); return true;
}
// Writes the repeating expenses whose day has come. Signed in, it waits for the first sync so the account's list is known.
function autoRepeat(first) {
  if (signedIn() && !store.p.lastSync) return;
  const ops = store.repeatOps(now); if (!ops.length) return; if (!first) return change(ops);
  try { store.apply(ops); } catch { store.load(); }
}
/* ---------- notifications inside the page, at the bottom right ---------- */
// Each one shows once on this device: a budget step once a month, the evening reminder once a day.
function notices() {
  if (document.hidden && !Desktop) return;
  const shown = { ...JSON.parse(LS.getItem('daily:shown') || '{}'), ...(Phone && JSON.parse(Phone.shown())) }, m = now.slice(0, 7), M = store.monthly(m), fresh = [];
  if (store.setting('notifyBudget') !== 'off' && M.amount > 0) {
    const step = M.spent >= M.amount ? 100 : M.spent >= M.amount * .8 ? 80 : 0, key = `b:${m}:${step}`;
    if (step && !shown[key]) {
      shown[`b:${m}:80`] = 1;
      fresh.push([key, step === 100 ? 'over' : 'warn', step === 100 ? `${mName(m)}’s amount is used up` : `80% of ${mName(m)}’s amount is used`,
        step === 100 ? `You have spent ${rs(M.spent)} of ${rs(M.amount)}${M.left < 0 ? `, ${rs(-M.left)} over` : ''}.` : `${rs(M.left)} is left for the rest of the month.`, 'See summary', 'data-go="summary"']);
    }
  }
  // A month that has begun without amounts, for someone who has set them before. Signed in, it waits for a sync in this month: they may be set on another device.
  if (store.setting('notifyMonth') !== 'off' && !M.amount && store.data.Amounts.some(r => r.month < m && r.amount > 0) && !shown['m:' + m] && (!signedIn() || isoDate(new Date(store.p.lastSync)).startsWith(m)))
    fresh.push(['m:' + m, 'today', `${date(m + '-01', { month: 'long' })} has begun`, 'Set how much you have for this month.', 'Set amounts', 'data-do="newmonth"']);
  if (store.setting('notifyDaily') !== 'off' && new Date().getHours() >= 21 && !store.range(now, now).length && !shown['d:' + now])
    fresh.push(['d:' + now, 'today', 'Today’s expenses', 'Nothing is recorded for today yet. Did you spend anything?', 'Add expense', 'data-do="add"']);
  for (const r of store.data.Repeats) {
    const d = store.nextDue(r), key = `r:${r.id}:${d}`;
    if (r.remind === 'Yes' && d === shiftDay(now, 1) && !shown[key]) fresh.push([key, 'remind', `Tomorrow: ${r.title || r.category}`, `${rs(r.amount)} will be paid from ${r.account} tomorrow, ${date(d, { weekday: 'long', day: 'numeric', month: 'short' })}.`, 'See repeating', 'data-go="transactions"']);
  }
  if (!fresh.length) return;
  for (const [k] of fresh) { shown[k] = 1; Phone?.mark(k); }
  LS.setItem('daily:shown', JSON.stringify(Object.fromEntries(Object.entries(shown).slice(-60))));
  showNotes(fresh); if (Desktop) for (const [, , title, words, , to] of fresh) Desktop.note(title, words, to.match(/"(\w+)"/)[1]); // Windows shows it when the window is not in use
}
function showNotes(fresh) {
  let box = $('#notes'); if (!box) { box = document.createElement('div'); box.id = 'notes'; box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite'); document.body.append(box); }
  for (const [, kind, title, words, label, to] of fresh) box.insertAdjacentHTML('beforeend', `<div class="notecard ${kind}"><span class="noteicon">${icon(kind === 'today' ? 'cal' : kind === 'remind' ? 'repeat' : 'alert')}</span><div><b>${esc(title)}</b><p>${esc(words)}</p><button type="button" class="undo" ${to}>${label}</button></div><button type="button" class="noteclose" aria-label="Close">${icon('x')}</button></div>`);
}
// A closed card slides out and the ones above it settle down into its place.
document.addEventListener('click', e => {
  const c = e.target.closest('.notecard'); if (!c || !e.target.closest('button') || c.inert) return; if (calm()) return c.remove();
  c.inert = true; const h = c.offsetHeight;
  c.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(60px)' }], { duration: 260, easing: 'ease-in', fill: 'forwards' });
  c.animate([{ height: h + 'px', marginBottom: 0 }, { height: h + 'px', marginBottom: 0, offset: .4 }, { height: 0, marginBottom: '-10px' }], { duration: 480, easing: 'ease', fill: 'forwards' }); setTimeout(() => c.remove(), 480);
});
addEventListener('daily:notes', e => e.detail.toast ? toast(e.detail.toast, () => toast('Undone'), e.detail.of) : showNotes(e.detail)); // the test window shows samples through this
// Left open past midnight: move on to the new day.
function newDay() { const t = today(); if (t === now) return; if (isNow()) month = t.slice(0, 7); now = t; autoRepeat(); if (!typing()) render(); }
document.addEventListener('visibilitychange', () => { if (document.hidden) return; newDay(); if (!renew()) runSync(); });
let quiet = 0; // the PC program goes on in the background: new days and notifications as always, Google only now and then
setInterval(() => { if (!document.hidden || Desktop) { newDay(); if (!Desktop || document.hasFocus() || ++quiet % 20 === 0) runSync(); notices(); } }, 60e3);

for (const [k, old] of [['theme', 'daily:theme'], ['look', 'daily:look']]) { const v = LS.getItem(old); if (v !== null) { if (v && !store.setting(k) && !(k === 'look' && v === 'color')) store.apply([store.settingOp(k, v)]); LS.removeItem(old); } }
theme();
await finishSignIn();
// What the Android app and the PC program ask of the page: the Back button, a widget or a notification pressed, the answer to a sign-in.
if (Phone || Desktop) globalThis.fromPhone = {
  back() {
    const p = [...document.querySelectorAll(':popover-open')].filter(x => x.id !== 'toast').at(-1), d = $('#dlg'), sure = $('#ask');
    if (sure?.open) sure.close(); else if (p) p.hidePopover(); else if (d.open) { if (d.dispatchEvent(new Event('cancel', { cancelable: true }))) closeDlg(); }
    else if (page !== 'home') { if (history.state?.inApp) history.back(); else go('home'); } else return 0;
    return 1;
  },
  open(what) {
    newDay(); if ($('#dlg').open) { if (ed) return; after = null; closeDlg(); } // what is being written stays
    if (what === 'add') newEntry(); else if (what === 'newmonth') act.newmonth(); else if (page !== what && PAGES[what]) go(what);
  },
  async signedIn(hash) { await finishSignIn(hash); looked = null; render(); runSync(); },
  idle: () => !$('#dlg').open && !typing() && !busy, render,
  woke() { newDay(); if (!renew()) runSync(); notices(); },
};
route(); autoRepeat(true); render(); (Phone || Desktop)?.ready();
if (!renew()) runSync();
if ('serviceWorker' in navigator && !CONFIG.mock && !Phone && !Desktop) navigator.serviceWorker.register('sw.js').catch(() => {});
