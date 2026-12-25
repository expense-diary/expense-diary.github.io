// Reports from the data: the Overview tab of the Google Sheet, and PDF and Excel files. No DOM code in this file.
const cents = n => Math.round(n * 100) / 100;
const sum = (rows, k = 'amount') => cents(rows.reduce((t, r) => t + (r[k] || 0), 0));
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthName = m => `${MONTHS[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;
const dayName = d => new Date(d + 'T12:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const fmt = n => (n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
const money = n => (n < 0 ? '-' : '') + 'Rs ' + fmt(Math.abs(n));
export const serial = iso => (Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +(iso.slice(8, 10) || 1)) - Date.UTC(1899, 11, 30)) / 864e5;
// "14:35" as a part of a day, the way sheets keep a time; rounded up a little so it never shows a minute early.
const isTime = t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t || '');
export const timeNum = t => isTime(t) ? Math.ceil((t.slice(0, 2) * 60 + +t.slice(3)) / 1440 * 1e6) / 1e6 : t ?? '';
export const clock12 = t => isTime(t) ? `${t.slice(0, 2) % 12 || 12}:${t.slice(3)} ${t < '12' ? 'AM' : 'PM'}` : t || '';

// Names in use: the listed ones first, then any that only the expenses still carry.
function names(list, rows, key) {
  const out = list.map(x => ({ ...x })), known = new Set(out.map(x => x.name));
  for (const r of rows) if (r[key] && !known.has(r[key])) { known.add(r[key]); out.push({ name: r[key], color: '#566573' }); }
  return out;
}
const dShort = d => new Date(d + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export const daysName = p => p.from === p.to ? dShort(p.from) : `${dShort(p.from)} to ${dShort(p.to)}`;
// Everything one report needs, for a month ({ m: '2026-12' }), a year ({ y: '2026' }) or some days ({ from, to }). Amounts belong to whole months, so days have none.
export function model(data, period) {
  const days = !!period.from, year = !!period.y, key = period.y || period.m || '', rows = data.Entries.filter(r => days ? r.date >= period.from && r.date <= period.to : r.date.startsWith(key)).sort((a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || '') || a.id.localeCompare(b.id));
  const amounts = days ? [] : data.Amounts.filter(r => r.month.startsWith(key)), spent = sum(rows), amount = sum(amounts);
  const accounts = names(data.Accounts, data.Entries, 'account').map(a => { const s = sum(rows.filter(r => r.account === a.name)), am = sum(amounts.filter(r => r.account === a.name)); return { name: a.name, amount: am, spent: s, left: cents(am - s) }; }).filter((a, i) => i === 0 || a.amount || a.spent);
  const share = s => spent ? s / spent : 0, groupsAll = names(data.Groups, data.Entries, 'group');
  const groups = groupsAll.map(g => { const l = rows.filter(r => r.group === g.name); return { name: g.name, color: g.color, spent: sum(l), n: l.length, share: share(sum(l)) }; });
  const cats = [...new Set(rows.map(r => r.category))].map(c => { const l = rows.filter(r => r.category === c), info = data.Categories.find(x => x.name === c); return { name: c || 'No category', color: info?.color || '#566573', spent: sum(l), n: l.length, share: share(sum(l)) }; }).sort((a, b) => b.spent - a.spent);
  const months = year ? MONTHS.map((_, i) => { const m = `${key}-${String(i + 1).padStart(2, '0')}`, l = rows.filter(r => r.date.startsWith(m)), am = sum(amounts.filter(r => r.month === m)); return { m, name: MONTHS[i], amount: am, spent: sum(l), left: cents(am - sum(l)), n: l.length, groups: groups.map(g => sum(l.filter(r => r.group === g.name))) }; }) : [];
  return { days, year, key, title: days ? daysName(period) : year ? key : monthName(key), amount, spent, left: cents(amount - spent), n: rows.length, accounts, groups, cats, months, rows };
}
// Years that have anything in them, newest first.
export const years = data => [...new Set([...data.Entries.map(r => r.date.slice(0, 4)), ...data.Amounts.map(r => r.month.slice(0, 4))])].sort().reverse();

/* ---------- Google Sheet: the Overview tab ---------- */
const TEAL = '#1b5e55', PALE = '#dfeae7', INK = '#142322', GREY = '#576967';
const rgb = hex => ({ red: parseInt(hex.slice(1, 3), 16) / 255, green: parseInt(hex.slice(3, 5), 16) / 255, blue: parseInt(hex.slice(5, 7), 16) / 255 });
const NUM = '#,##0;[Red]-#,##0;"–"', PCT = '0%';
// A cell for the Sheets API. s: style name; v: string or number.
function cell(v, s = '', extra = {}) {
  const f = { verticalAlignment: 'MIDDLE', textFormat: { fontFamily: 'Arial', fontSize: 10, foregroundColor: rgb(INK) }, ...extra };
  const st = {
    title: () => { f.backgroundColor = rgb(TEAL); f.textFormat = { ...f.textFormat, fontSize: 18, bold: true, foregroundColor: rgb('#ffffff') }; },
    note: () => { f.textFormat = { ...f.textFormat, italic: true, foregroundColor: rgb(GREY) }; },
    band: () => { f.backgroundColor = rgb(PALE); f.textFormat = { ...f.textFormat, fontSize: 13, bold: true, foregroundColor: rgb(TEAL) }; },
    th: () => { f.backgroundColor = rgb(TEAL); f.textFormat = { ...f.textFormat, bold: true, foregroundColor: rgb('#ffffff') }; f.horizontalAlignment = 'CENTER'; },
    label: () => { f.textFormat = { ...f.textFormat, foregroundColor: rgb(GREY) }; },
    big: () => { f.textFormat = { ...f.textFormat, fontSize: 15, bold: true }; f.numberFormat = { type: 'NUMBER', pattern: NUM }; f.horizontalAlignment = 'LEFT'; },
    num: () => { f.numberFormat = { type: 'NUMBER', pattern: NUM }; },
    pct: () => { f.numberFormat = { type: 'PERCENT', pattern: PCT }; },
    total: () => { f.textFormat = { ...f.textFormat, bold: true }; f.borders = { top: { style: 'SOLID_MEDIUM', colorStyle: { rgbColor: rgb(INK) } } }; },
    totalNum: () => { st.total(); f.numberFormat = { type: 'NUMBER', pattern: NUM }; },
    totalPct: () => { st.total(); f.numberFormat = { type: 'PERCENT', pattern: PCT }; },
  };
  st[s]?.();
  return { userEnteredValue: typeof v === 'number' ? { numberValue: v } : { stringValue: String(v ?? '') }, userEnteredFormat: f };
}
// Rows, merges and column widths for the Overview tab. `changed` is shown as the time of the last change.
export function overview(data, changed) {
  const allGroups = names(data.Groups, data.Entries, 'group'), cols = Math.max(5 + allGroups.length, 6), rows = [], merges = [];
  const line = (...cells) => rows.push(cells), gap = () => rows.push([]), across = s => merges.push([rows.length - 1, 0, cols]);
  line(cell('Expense Diary', 'title')); across();
  line(cell(`Made by the app from your expenses. Last change: ${changed}. Add or edit expenses in the app, or in the Expenses tab.`, 'note')); across();
  gap();
  const now = new Date().toISOString().slice(0, 7), M = model(data, { m: now });
  line(cell(`This month: ${monthName(now)}`, 'band')); across();
  line(...['Amount', 'Spent', 'Left', 'Transactions'].map(t => cell(t, 'label')));
  line(cell(M.amount, 'big'), cell(M.spent, 'big'), cell(M.left, 'big'), cell(M.n, 'big'));
  gap();
  for (const y of years(data)) {
    const Y = model(data, { y });
    line(cell(y, 'band')); across();
    line(...['Month', 'Amount', 'Spent', 'Left', 'Transactions', ...Y.groups.map(g => g.name)].map(t => cell(t, 'th')));
    for (const m of Y.months) if (m.amount || m.n) line(cell(m.name), cell(m.amount, 'num'), cell(m.spent, 'num'), cell(m.left, 'num'), cell(m.n, 'num'), ...m.groups.map(v => cell(v, 'num')));
    line(cell(`Total ${y}`, 'total'), cell(Y.amount, 'totalNum'), cell(Y.spent, 'totalNum'), cell(Y.left, 'totalNum'), cell(Y.n, 'totalNum'), ...Y.groups.map(g => cell(g.spent, 'totalNum')));
    gap();
    if (Y.accounts.length > 1) {
      line(...['Account', 'Amount', 'Spent', 'Left'].map(t => cell(t, 'th')));
      for (const a of Y.accounts) line(cell(a.name), cell(a.amount, 'num'), cell(a.spent, 'num'), cell(a.left, 'num'));
      gap();
    }
    line(...['Category', 'Spent', 'Share', 'Transactions'].map(t => cell(t, 'th')));
    for (const c of Y.cats) line(cell(c.name), cell(c.spent, 'num'), cell(c.share, 'pct'), cell(c.n, 'num'));
    line(cell('Total', 'total'), cell(Y.spent, 'totalNum'), cell(Y.spent ? 1 : 0, 'totalPct'), cell(Y.n, 'totalNum'));
    gap(); gap();
  }
  if (rows.length < 12) line(cell('No expenses yet.', 'note'));
  return { rows, merges, cols, widths: [190, ...Array(cols - 1).fill(118)] };
}
// A short fingerprint, so the Overview is only rewritten when it would change.
export function fingerprint(o) { let h = 2166136261; const s = JSON.stringify([o.rows, o.merges]); for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(36) + s.length; }

/* ---------- PDF ---------- */
// Character widths of Helvetica and Helvetica-Bold for codes 32..126, in 1/1000 of the font size.
const HV = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const HB = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];
// Only Latin-1 letters exist in the standard PDF fonts; anything else becomes "?".
const latin = s => String(s ?? '').replace(/[−–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/…/g, '...').replace(/[^\x20-\x7e\xa0-\xff]/g, '?');
const width = (s, size, bold) => [...s].reduce((t, ch) => t + ((bold ? HB : HV)[ch.charCodeAt(0) - 32] ?? 556), 0) * size / 1000;
const fit = (s, w, size, bold) => { s = latin(s); if (width(s, size, bold) <= w) return s; while (s && width(s + '...', size, bold) > w) s = s.slice(0, -1); return s + '...'; };
const col = hex => [1, 3, 5].map(i => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');

const kindOf = R => R.days ? 'Custom' : R.year ? 'Yearly' : 'Monthly';
export function pdf(data, period, made = new Date()) {
  const R = model(data, period), W = 595, H = 842, X = 40, CW = W - 2 * X, BOTTOM = H - 48, pages = [];
  let ops, y;
  const page = () => { ops = []; pages.push(ops); y = 40; };
  const rect = (x, top, w, h, c) => ops.push(`${col(c)} rg ${x} ${(H - top - h).toFixed(1)} ${w} ${h} re f`);
  const text = (s, x, top, size = 9, c = INK, bold = false, align = 'left', w = 0) => {
    s = latin(s); const tx = align === 'right' ? x + w - width(s, size, bold) : align === 'center' ? x + (w - width(s, size, bold)) / 2 : x;
    ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${col(c)} rg ${tx.toFixed(1)} ${(H - top).toFixed(1)} Td (${s.replace(/[\\()]/g, '\\$&')}) Tj ET`);
  };
  const room = h => { if (y + h > BOTTOM) { page(); return true; } return false; };
  const title = s => { room(60); y += 8; text(s, X, y + 12, 13, TEAL, true); y += 22; };
  // columns: [{ h: heading, w: width, right: bool, get: row => text, dot: row => colour }]
  const table = (cols, list, totals) => {
    const head = () => { rect(X, y, CW, 20, TEAL); let x = X; for (const c of cols) { text(c.h, x + 6, y + 13.5, 8.5, '#ffffff', true, c.right ? 'right' : 'left', c.w - 12); x += c.w; } y += 20; };
    head();
    list.forEach((r, i) => {
      if (room(18)) head();
      if (i % 2) rect(X, y, CW, 18, '#f2f6f5');
      let x = X;
      for (const c of cols) { let tx = x + 6, tw = c.w - 12; if (c.dot) { rect(tx, y + 5.5, 7, 7, c.dot(r)); tx += 11; tw -= 11; } text(fit(c.get(r), tw, 8.5), tx, y + 12.5, 8.5, c.red?.(r) ? '#b02e26' : INK, false, c.right ? 'right' : 'left', tw); x += c.w; }
      y += 18;
    });
    if (totals) { room(22); rect(X, y, CW, 1.2, INK); let x = X; cols.forEach((c, i) => { text(totals[i] ?? '', x + 6, y + 14, 8.5, INK, true, c.right ? 'right' : 'left', c.w - 12); x += c.w; }); y += 22; }
    y += 10;
  };
  page();
  rect(0, 0, W, 92, TEAL);
  text('Expense Diary', X, 42, 21, '#ffffff', true);
  text(`${kindOf(R)} report  |  ${R.title}`, X, 66, 12, '#cfe6e1');
  text(`Made on ${dayName(made.toISOString().slice(0, 10))}`, X, 66, 9, '#cfe6e1', false, 'right', CW);
  y = 112;
  const boxes = R.days ? [['Spent', R.spent], ['Transactions', R.n]] : [['Amount', R.amount], ['Spent', R.spent], ['Left', R.left], ['Transactions', R.n]], bw = (CW - 30) / 4;
  boxes.forEach(([k, v], i) => { const x = X + i * (bw + 10); rect(x, y, bw, 56, '#eef2f1'); text(k, x + 12, y + 19, 9, GREY); text(k === 'Transactions' ? fmt(v) : money(v), x + 12, y + 41, 15, v < 0 ? '#b02e26' : INK, true); });
  y += 72;
  const pct = s => Math.round(s * 100) + '%', N = (k, h, w) => ({ h, w, right: true, get: r => fmt(r[k]) });
  if (R.year) {
    const g = R.groups.length <= 4 ? R.groups : [], gw = g.length ? Math.min(70, (CW - 345) / g.length) : 0, mw = CW - 270 - gw * g.length;
    title('Month by month');
    table([{ h: 'Month', w: mw, get: r => r.name }, N('amount', 'Amount', 70), N('spent', 'Spent', 70), { ...N('left', 'Left', 70), red: r => r.left < 0, get: r => (r.left < 0 ? '-' : '') + fmt(Math.abs(r.left)) }, N('n', 'Items', 60), ...g.map((x, i) => ({ h: x.name, w: gw, right: true, get: r => fmt(r.groups[R.groups.indexOf(x)]) }))],
      R.months.filter(m => m.amount || m.n), ['Total', fmt(R.amount), fmt(R.spent), (R.left < 0 ? '-' : '') + fmt(Math.abs(R.left)), fmt(R.n), ...g.map(x => fmt(x.spent))]);
  }
  if (R.accounts.length > 1) { title('Accounts'); table(R.days ? [{ h: 'Account', w: CW - 100, get: r => r.name }, N('spent', 'Spent', 100)] : [{ h: 'Account', w: CW - 270, get: r => r.name }, N('amount', 'Amount', 90), N('spent', 'Spent', 90), { ...N('left', 'Left', 90), red: r => r.left < 0, get: r => (r.left < 0 ? '-' : '') + fmt(Math.abs(r.left)) }], R.accounts); }
  title('Where it was spent');
  table([{ h: 'Spent on', w: CW - 270, get: r => r.name, dot: r => r.color }, N('spent', 'Spent', 100), { h: 'Share', w: 70, right: true, get: r => pct(r.share) }, N('n', 'Transactions', 100)], R.groups, ['Total', fmt(R.spent), R.spent ? '100%' : '0%', fmt(R.n)]);
  title('By category');
  if (R.cats.length) table([{ h: 'Category', w: CW - 270, get: r => r.name, dot: r => r.color }, N('spent', 'Spent', 100), { h: 'Share', w: 70, right: true, get: r => pct(r.share) }, N('n', 'Transactions', 100)], R.cats, ['Total', fmt(R.spent), '100%', fmt(R.n)]);
  else { text('Nothing was spent in this period.', X, y + 10, 9, GREY); y += 26; }
  title(R.year ? 'All transactions of the year' : 'All transactions');
  const many = R.accounts.length > 1 || new Set(R.rows.map(r => r.account)).size > 1, rest = CW - 108 - 80 - (many ? 75 : 0) - 95 - 70;
  if (R.rows.length) table([{ h: 'Date', w: 108, get: r => new Date(r.date + 'T12:00').toLocaleDateString('en-GB', R.year || R.days ? { day: 'numeric', month: 'short', year: 'numeric' } : { weekday: 'short', day: 'numeric', month: 'short' }) + (r.time ? '  ' + clock12(r.time) : '') }, { h: 'Item', w: rest, get: r => r.title || r.category }, { h: 'Category', w: 95, get: r => r.category }, { h: 'Spent on', w: 80, get: r => r.group, dot: r => names(data.Groups, data.Entries, 'group').find(g => g.name === r.group)?.color || '#566573' }, ...(many ? [{ h: 'Paid from', w: 75, get: r => r.account }] : []), N('amount', 'Amount', 70)],
    R.rows, ['Total', '', '', '', ...(many ? [''] : []), fmt(R.spent)]);
  else text('No transactions in this period.', X, y + 10, 9, GREY);
  pages.forEach((o, i) => { ops = o; text(`Expense Diary  |  ${R.title}`, X, H - 24, 8, GREY); text(`Page ${i + 1} of ${pages.length}`, X, H - 24, 8, GREY, false, 'right', CW); });

  // Writes the file: catalog, page tree, two fonts, then each page with its content.
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'], kids = [];
  for (const o of pages) { const s = o.join('\n'); objs.push(`<< /Length ${s.length} >>\nstream\n${s}\nendstream`); kids.push(objs.length + 1); objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${objs.length} 0 R >>`); }
  objs[1] = `<< /Type /Pages /Kids [${kids.map(k => k + ' 0 R').join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'; const at = [];
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info << /Title (Expense Diary - ${latin(R.title)}) /Producer (Expense Diary) >> >>\nstartxref\n${xref}\n%%EOF`;
  return Uint8Array.from(out, ch => ch.charCodeAt(0));
}

/* ---------- Excel ---------- */
const xml = s => String(s ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const ref = (c, r) => { let s = ''; for (c++; c; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + (c - 1) % 26) + s; return s + r; };
// Style numbers in styles.xml below.
const XS = { head: 1, num: 2, date: 3, title: 4, total: 5, totalNum: 6, pct: 7, note: 8, band: 9, big: 10, time: 11 };
function sheetXml(rows, widths, { freeze, filter, merges = [] } = {}) {
  const body = rows.map((cells, i) => `<row r="${i + 1}">${cells.map((c, j) => {
    if (c == null) return '';
    const [v, s] = Array.isArray(c) ? c : [c], st = s ? ` s="${XS[s]}"` : '', at = ref(j, i + 1);
    if (typeof v === 'number') return `<c r="${at}"${st}><v>${v}</v></c>`;
    if (typeof v === 'string' && v.startsWith('=')) return `<c r="${at}"${st}><f>${xml(v.slice(1))}</f></c>`;
    return `<c r="${at}" t="inlineStr"${st}><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
  }).join('')}</row>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0">${freeze ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : ''}</sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${body}</sheetData>${filter ? `<autoFilter ref="${filter}"/>` : ''}${merges.length ? `<mergeCells count="${merges.length}">${merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}</worksheet>`;
}
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="4"><numFmt numFmtId="164" formatCode="#,##0;[Red]-#,##0"/><numFmt numFmtId="165" formatCode="ddd d mmm yyyy"/><numFmt numFmtId="166" formatCode="0%"/><numFmt numFmtId="167" formatCode="h:mm AM/PM"/></numFmts>
<fonts count="6"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="18"/><color rgb="FF1B5E55"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><i/><sz val="10"/><color rgb="FF576967"/><name val="Calibri"/></font><font><b/><sz val="13"/><color rgb="FF1B5E55"/><name val="Calibri"/></font></fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1B5E55"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDFEAE7"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top style="medium"><color rgb="FF142322"/></top><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="12"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="left"/></xf>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="3" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"/>
<xf numFmtId="164" fontId="3" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/><xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="5" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="164" fontId="5" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyAlignment="1"><alignment horizontal="left"/></xf><xf numFmtId="167" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="left"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

export function xlsx(data, period, made = new Date()) {
  const R = model(data, period), S = [], merges = [], line = (...c) => S.push(c), gap = () => S.push([]);
  const band = t => { line([t, 'band'], ['', 'band'], ['', 'band'], ['', 'band'], ['', 'band']); merges.push(`A${S.length}:E${S.length}`); };
  line(['Expense Diary', 'title']); line([`${kindOf(R)} report: ${R.title}. Made on ${dayName(made.toISOString().slice(0, 10))}.`, 'note']); gap();
  if (R.days) { line(['Spent', 'head'], ['Transactions', 'head']); line([R.spent, 'big'], [R.n, 'big']); }
  else { line(...['Amount', 'Spent', 'Left', 'Transactions'].map(t => [t, 'head'])); line([R.amount, 'big'], [R.spent, 'big'], [R.left, 'big'], [R.n, 'big']); } gap();
  if (R.year) {
    band('Month by month'); line(...['Month', 'Amount', 'Spent', 'Left', 'Transactions', ...R.groups.map(g => g.name)].map(t => [t, 'head']));
    for (const m of R.months) if (m.amount || m.n) line(m.name, [m.amount, 'num'], [m.spent, 'num'], [m.left, 'num'], [m.n, 'num'], ...m.groups.map(v => [v, 'num']));
    line(['Total', 'total'], [R.amount, 'totalNum'], [R.spent, 'totalNum'], [R.left, 'totalNum'], [R.n, 'totalNum'], ...R.groups.map(g => [g.spent, 'totalNum'])); gap();
  }
  if (R.accounts.length > 1) { band('Accounts'); line(...(R.days ? ['Account', 'Spent'] : ['Account', 'Amount', 'Spent', 'Left']).map(t => [t, 'head'])); for (const a of R.accounts) R.days ? line(a.name, [a.spent, 'num']) : line(a.name, [a.amount, 'num'], [a.spent, 'num'], [a.left, 'num']); gap(); }
  band('Where it was spent'); line(...['Spent on', 'Spent', 'Share', 'Transactions'].map(t => [t, 'head']));
  for (const g of R.groups) line(g.name, [g.spent, 'num'], [g.share, 'pct'], [g.n, 'num']);
  line(['Total', 'total'], [R.spent, 'totalNum'], ['', 'total'], [R.n, 'totalNum']); gap();
  band('By category'); line(...['Category', 'Spent', 'Share', 'Transactions'].map(t => [t, 'head']));
  for (const c of R.cats) line(c.name, [c.spent, 'num'], [c.share, 'pct'], [c.n, 'num']);
  line(['Total', 'total'], [R.spent, 'totalNum'], ['', 'total'], [R.n, 'totalNum']);
  const T = [['Date', 'Time', 'Item', 'Category', 'Spent on', 'Paid from', 'Amount', 'Note'].map(t => [t, 'head']), ...R.rows.map(r => [[serial(r.date), 'date'], r.time ? [timeNum(r.time), 'time'] : null, r.title, r.category, r.group, r.account, [r.amount, 'num'], r.note])];
  const end = T.length; T.push([['Total', 'total'], ['', 'total'], ['', 'total'], ['', 'total'], ['', 'total'], ['', 'total'], [`=SUM(G2:G${Math.max(2, end)})`, 'totalNum'], ['', 'total']]);
  const sheets = [['Summary', sheetXml(S, [26, 16, 16, 16, 16, ...R.groups.map(() => 16)], { merges })], ['Transactions', sheetXml(T, [18, 11, 28, 20, 16, 16, 14, 30], { freeze: true, filter: `A1:H${end}` })]];
  const files = [
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map(([n], i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${end > 1 ? `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="1" hidden="1">Transactions!$A$1:$H$${end}</definedName></definedNames>` : ''}</workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', STYLES.replace(/\n/g, '')],
    ...sheets.map(([, x], i) => [`xl/worksheets/sheet${i + 1}.xml`, x]),
  ];
  return zip(files);
}
// A zip file without compression, which is all an .xlsx needs.
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = b => { let c = ~0; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
function zip(files) {
  const enc = new TextEncoder(), parts = [], dir = []; let off = 0;
  const u16 = n => [n & 255, n >> 8 & 255], u32 = n => [n & 255, n >> 8 & 255, n >> 16 & 255, n >>> 24 & 255];
  for (const [name, text] of files) {
    const n = enc.encode(name), d = enc.encode(text), c = crc32(d), common = [...u16(20), ...u16(0x800), ...u16(0), ...u16(0), ...u16(0x5c21), ...u32(c), ...u32(d.length), ...u32(d.length), ...u16(n.length), ...u16(0)];
    parts.push(Uint8Array.from([...u32(0x04034b50), ...common]), n, d);
    dir.push(Uint8Array.from([...u32(0x02014b50), ...u16(20), ...common, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), n);
    off += 30 + n.length + d.length;
  }
  const size = dir.reduce((t, x) => t + x.length, 0);
  const all = [...parts, ...dir, Uint8Array.from([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(size), ...u32(off), ...u16(0)])];
  const out = new Uint8Array(all.reduce((t, x) => t + x.length, 0)); let p = 0; for (const x of all) { out.set(x, p); p += x.length; }
  return out;
}
