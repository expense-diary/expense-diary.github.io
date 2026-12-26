// Inside the Android app `Phone` is there (MainActivity.java); in a browser it is not, and everything works as usual.
export const Phone = globalThis.Phone;
// Inside the Windows program `Desktop` is there (desktop/preload.js). It uses the browser storage of its own window.
export const Desktop = globalThis.Desktop;

// The app keeps the record in its own files, written at once. A browser uses its own storage.
const kept = Phone && JSON.parse(Phone.all());
export const LS = Desktop ? {
  getItem: k => localStorage.getItem(k), setItem(k, v) { localStorage.setItem(k, v); Desktop.changed(); }, removeItem(k) { localStorage.removeItem(k); Desktop.changed(); },
} : !Phone ? globalThis.localStorage : {
  getItem: k => kept[k] ?? null,
  setItem(k, v) { v = String(v); if (!Phone.keep(k, v)) throw new Error('The phone could not save this.'); kept[k] = v; },
  removeItem(k) { delete kept[k]; Phone.drop(k); },
};

// What the widgets and the notifications need while the app is closed, one fact per line (read by Facts.java).
// Only this month and later, so they stay right when the day or the month changes.
export function facts(store, now) {
  const m = now.slice(0, 7), t = v => String(v ?? '').replace(/[\t\r\n]+/g, ' '), on = k => store.setting(k) !== 'off' ? 1 : 0, d = store.data;
  return [['V', 1], ['S', on('notifyBudget'), on('notifyMonth'), on('notifyDaily')], ['H', d.Amounts.some(r => r.month < m && r.amount > 0) ? 1 : 0],
    ...store.accounts.map(a => ['A', a.name]),
    ...d.Amounts.filter(r => r.month >= m).map(r => ['M', r.month, r.account, r.amount]),
    ...d.Entries.filter(r => r.date >= m + '-01').map(r => ['E', r.date, r.account, r.amount]),
    ...d.Repeats.map(r => ['R', r.id, r.day, r.start, r.last || '', r.remind === 'Yes' ? 1 : 0, r.amount, r.account, r.title || r.category]),
  ].map(x => x.map(t).join('\t')).join('\n');
}
export const base64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(s); };
