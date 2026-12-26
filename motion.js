// Movement between one drawing of the page and the next. The app redraws everything on each change; here the old picture is
// remembered, and the new one starts from it: what was pressed grows into its page, sums count, rows move to their new places.
const EASE = 'cubic-bezier(.22, 1, .36, 1)', $ = s => document.querySelector(s), all = (s, r = document) => [...r.querySelectorAll(s)];
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const NUMS = '.hero > b, .facts b, .tile b, .ends strong, .report b', still = () => calm() || document.hidden;

/* ---------- what was pressed last ---------- */
let pressed = null;
const same = (a, b) => a && b && (a.go ? a.go === b.go : a.id ? a.id === b.id && a.do === b.do : a.do === b.do);
const nameOf = b => ({ go: b.dataset.go, id: b.dataset.id, do: b.dataset.do });
const boxOf = b => (b.closest('.tile') || b).getBoundingClientRect();
document.addEventListener('click', e => { const b = e.target.closest('#app [data-go], #app [data-do]'); if (b) pressed = { name: nameOf(b), rect: boxOf(b), fab: b.matches('.fab, .quick') }; }, true);
const findAgain = p => p && all('#app [data-go], #app [data-do]').find(b => same(nameOf(b), p.name) && b.offsetWidth);
// A page as large as `box` (height H), drawn small inside the rectangle that was pressed: same width, cut to its height.
const mini = (r, box, H, top = 0) => { const k = r.width / box.width; return { transformOrigin: `0px ${top}px`, transform: `translate(${r.left - box.left}px, ${r.top - box.top - top}px) scale(${k})`, clipPath: `inset(${top}px 0px ${Math.max(0, H - top - r.height / k)}px 0px round ${18 / k}px)` }; };
const whole = (H, top = 0, view = innerHeight) => ({ transformOrigin: `0px ${top}px`, transform: 'translate(0px, 0px) scale(1)', clipPath: `inset(${top}px 0px ${Math.max(0, H - top - view)}px 0px round 0px)` });
const onScreen = r => r && r.width && r.bottom > 0 && r.top < innerHeight;

/* ---------- the expense window grows out of the row or the + and goes back into it ---------- */
let from = null;
const mine = d => d.getAnimations().filter(a => a.id === 'grow');
export const settled = d => mine(d).forEach(a => a.cancel()); // the last window's way out must not hold the next one
export function grow(d) {
  mine(d).forEach(a => a.cancel()); from = null; if (still()) return;
  const r = pressed?.rect;
  if (!onScreen(r)) return d.animate([{ opacity: 0, transform: 'translateY(32px)' }, { opacity: 1, transform: 'none' }], { id: 'grow', duration: 360, easing: EASE });
  from = pressed;
  const W = { left: 0, top: 0, width: d.offsetWidth }; d.animate([mini(r, W, d.offsetHeight), whole(d.offsetHeight)], { id: 'grow', duration: 480, easing: EASE });
  const veil = document.createElement('i'); veil.className = 'veil' + (from.fab ? ' fabveil' : ''); d.append(veil);
  veil.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: 'ease-out', fill: 'forwards' }); setTimeout(() => veil.remove(), 320);
}
export function shrink(d) {
  const p = from; from = null; mine(d).forEach(a => a.cancel()); if (still()) return;
  const b = findAgain(p), r = b && boxOf(b);
  d.animate(onScreen(r) ? [{ ...whole(d.offsetHeight), opacity: 1 }, { opacity: 1, offset: .5 }, { ...mini(r, { left: 0, top: 0, width: d.offsetWidth }, d.offsetHeight), opacity: 0 }] : [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(32px)' }],
    { id: 'grow', duration: 380, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'forwards' });
}

/* ---------- before and after a redraw ---------- */
const read = b => { const m = /^(\D*)([\d,]+(?:\.\d+)?)(\D*)$/.exec(b.textContent.trim()); return m && b.childElementCount === 0 ? { v: +m[2].replace(/,/g, ''), pre: m[1], post: m[3] } : null; };
const numKey = (b, i) => b.closest('.tile')?.querySelector('[data-go]')?.dataset.go || 'n' + i;
const rowsIn = r => all('section .row[data-id], section .day', r);
const rowKey = x => x.dataset.id || 'day:' + x.firstElementChild?.textContent;
const near = r => r.bottom > -200 && r.top < innerHeight + 200;
export function before(view) {
  const main = $('#app main'); if (!main || still()) return { view, first: !main };
  const rect = x => { const r = x.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height, right: r.right, bottom: r.bottom }; };
  const segs = new Map(all('.seg', main).map(s => { const c = s.querySelector('[checked] + span'); return [s.getAttribute('aria-label'), c && { r: rect(c), v: c.previousElementSibling.value }]; }));
  return { view, main, scroll: scrollY, box: rect(main), nums: new Map(all(NUMS, main).map((b, i) => [numKey(b, i), read(b)?.v])),
    rows: new Map(rowsIn(main).map(x => [rowKey(x), { el: x, r: rect(x) }]).filter(([, x]) => near(x.r))), segs,
    nav: (n => n && rect(n))($('nav [aria-current] .ni')), pills: new Map(all('.pill > input[id]', main).map(i => [i.id, i.defaultChecked])) }; // as it was drawn: the press itself has already changed `checked`
}
// `view` is { page, key, month }: which page, which account or group, which month.
let lastView = null;
const deep = v => v?.page === 'detail' || v?.page === 'settings' && !!v.key; // a page opened from a card on another page
const counted = new Set(); let counting = 0; // sums count once for each page after the app is opened, never again
function countOnce(main, v) { const k = v.page + '/' + v.key; if (!counted.has(k)) { counted.add(k); counting = performance.now() + 720; count(main, null); } }
export function after(b) {
  const v = b.view, old = lastView, main = $('#app main'); lastView = v; if (still() || !main) return;
  if (b.first) { enter(main); countOnce(main, v); $('.fab')?.animate([{ transform: 'scale(.3)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 520, delay: 180, easing: 'cubic-bezier(.34, 1.4, .64, 1)', fill: 'backwards' }); return; }
  const moved = v.page !== old?.page || v.key !== old?.key;
  if (moved) {
    const n = $('nav [aria-current] .ni'), r = n?.getBoundingClientRect();
    if (r && b.nav && r.width) n.animate([{ transform: `translate(${b.nav.left - r.left}px, ${b.nav.top - r.top}px)` }, { transform: 'none' }], { duration: 420, easing: EASE, pseudoElement: '::before' });
    if (deep(v) && !deep(old) && onScreen(pressed?.rect)) into(main, b); else if (deep(old) && !deep(v)) back(main, b, old); else enter(main);
    return countOnce(main, v);
  }
  if (v.month !== old.month && v.span === old.span && $('.mslide')) return; // the month slides by itself
  thumbs(b, main); if (v.span !== old.span) return content(main, b);
  tint(b, main); if (v.page === 'transactions' || performance.now() < counting) count(main, b.nums); rows(b, main); // a filter on the list counts from the old sum to the new one; elsewhere only a count that is still running goes on
}
// The parts of a page rise one after another; those that slide with the month count one by one.
const parts = main => [...main.children].flatMap(x => x.matches('.mslide.whole') ? [...x.firstElementChild.children] : x);
function enter(main) {
  parts(main).forEach((x, i) => x.matches('header') ? x.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: 'ease' })
    : x.animate([{ opacity: 0, transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: Math.min(i, 6) * 38, easing: EASE, fill: 'backwards' }));
}
// The old page stays behind (or in front) as a picture of itself for as long as the movement lasts.
function ghostOf(b, front) {
  const g = b.main; g.inert = true; g.setAttribute('aria-hidden', 'true'); g.className = 'mainghost'; all('[id]', g).forEach(x => x.removeAttribute('id'));
  Object.assign(g.style, { left: b.box.left + 'px', top: b.box.top + 'px', width: b.box.width + 'px', zIndex: front ? 2 : 0 }); document.body.append(g); setTimeout(() => g.remove(), 480); return g;
}
function into(main, b) {
  const g = ghostOf(b, false), r = pressed.rect, m = main.getBoundingClientRect(), h = innerHeight - m.top;
  main.classList.add('growing'); const a = main.animate([mini(r, m, main.offsetHeight), whole(main.offsetHeight, 0, h)], { duration: 480, easing: EASE });
  a.onfinish = a.oncancel = () => main.classList.remove('growing'); setTimeout(() => main.classList.remove('growing'), 480); g.animate([{ opacity: 1 }, { opacity: .25 }], { duration: 460, easing: 'ease', fill: 'forwards' });
}
function back(main, b, old) {
  const t = all('#app main [data-go]').find(x => x.dataset.go === old.key), r = t && boxOf(t), g = ghostOf(b, true);
  main.animate([{ opacity: .35 }, { opacity: 1 }], { duration: 360, easing: 'ease' });
  if (!onScreen(r)) return g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'forwards' });
  const x = b.box, top = Math.max(0, -x.top), H = g.offsetHeight;
  g.animate([{ ...whole(H, top), opacity: 1 }, { opacity: 1, offset: .5 }, { ...mini(r, x, H, top), opacity: 0 }], { duration: 420, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'forwards' });
}
// Another span or period on the same page: what is below the switch slides over a little.
function content(main, b) { parts(main).filter(x => !x.matches('header, .period, .mstrip, .ownrow')).forEach((x, i) => x.animate([{ opacity: 0, transform: 'translateX(26px)' }, { opacity: 1, transform: 'none' }], { duration: 380, delay: Math.min(i, 5) * 30, easing: EASE, fill: 'backwards' })); }
function thumbs(b, main) {
  for (const s of all('.seg', main)) {
    const c = s.querySelector(':checked + span'), o = b.segs.get(s.getAttribute('aria-label')); if (!c || !o || o.v === c.previousElementSibling.value) continue;
    const r = c.getBoundingClientRect(); c.animate([{ transform: `translate(${o.r.left - r.left}px, 0) scaleX(${o.r.width / r.width})` }, { transform: 'none' }], { duration: 380, easing: EASE, pseudoElement: '::before' });
  }
}
// A button that was just chosen or let go changes colour gently.
function tint(b, main) { for (const i of all('.pill > input[id]', main)) if (b.pills.has(i.id) && b.pills.get(i.id) !== i.checked) i.nextElementSibling.animate([{ opacity: .45 }, { opacity: 1 }], { duration: 260, easing: 'ease' }); }
// Sums run up to what they are.
let run = 0;
function count(main, was) {
  const list = all(NUMS, main).map((el, i) => ({ el, to: read(el), a: was ? was.get(numKey(el, i)) : 0, text: el.textContent })).filter(x => x.to && x.a !== undefined && x.a !== x.to.v);
  if (!list.length) return; const me = ++run, t0 = performance.now(), T = 720, write = x => { x.el.textContent = x.text; };
  const put = p => list.forEach(x => { const v = x.a + (x.to.v - x.a) * p; x.el.textContent = x.to.pre + Math.round(v).toLocaleString('en-US') + x.to.post; });
  put(0); let done = false; const end = () => { if (!done) { done = true; list.forEach(write); } };
  const step = t => { if (done) return; if (me !== run && !list[0].el.isConnected) return; const p = Math.min(1, Math.max(0, (t - t0) / T)); p < 1 ? (put(1 - (1 - p) ** 4), requestAnimationFrame(step)) : end(); };
  requestAnimationFrame(step); setTimeout(end, T + 120);
}
// Rows that stay move to their new place, new ones come up, gone ones fade where they stood.
function rows(b, main) {
  if (!b.rows.size) return; const seen = new Set(), now = rowsIn(main); let n = 0;
  for (const x of now) {
    const k = rowKey(x), o = b.rows.get(k), r = x.getBoundingClientRect(); seen.add(k); if (!near(r)) continue;
    if (o) { const dy = o.r.top - r.top; if (Math.abs(dy) > 1) x.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 440, easing: EASE }); }
    else x.animate([{ opacity: 0, transform: 'translateY(14px) scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 360, delay: 60 + Math.min(n++, 8) * 24, easing: EASE, fill: 'backwards' });
  }
  const list = $('.txlist'); if (!list) return; const L = list.getBoundingClientRect(); let g = 0;
  for (const [k, o] of b.rows) if (!seen.has(k) && o.el.closest('.txlist') && g++ < 14) {
    const e = o.el; e.inert = true; e.removeAttribute('id'); e.classList.add('rowghost'); Object.assign(e.style, { top: o.r.top - L.top + 'px', left: o.r.left - L.left + 'px', width: o.r.width + 'px' }); list.append(e);
    e.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.95)' }], { duration: 200, easing: 'ease-out', fill: 'forwards' }); setTimeout(() => e.remove(), 210);
  }
}

/* ---------- the heading becomes a slim bar when the page is scrolled ---------- */
const bar = () => document.documentElement.classList.toggle('scrolled', scrollY > 14);
addEventListener('scroll', bar, { passive: true }); bar();

/* ---------- a sheet follows the finger down and closes ---------- */
let pull = null;
document.addEventListener('pointerdown', e => {
  const h = e.target.closest('.popsheet > .padhead, .popsheet > .head, .popsheet > .padsum, dialog.sheet .head, dialog.sheet h2'); if (!h || e.button || e.target.closest('button, input')) return;
  const s = h.closest('.popsheet, dialog.sheet'); pull = { s, y: e.clientY, at: performance.now(), dy: 0, id: e.pointerId }; s.style.transition = 'none';
});
document.addEventListener('pointermove', e => { if (!pull) return; const d = e.clientY - pull.y; pull.dy = d > 0 ? d : d / 6; pull.s.style.transform = `translateY(${pull.dy}px)`; });
const letGo = e => {
  const p = pull; if (!p) return; pull = null; const s = p.s, away = e.type === 'pointerup' && (p.dy > Math.min(140, s.offsetHeight / 3) || (p.dy > 24 && p.dy / (performance.now() - p.at) > .5));
  s.style.transition = ''; s.offsetHeight; s.style.transform = ''; if (away) s.matches('dialog') ? s.close() : s.hidePopover();
};
document.addEventListener('pointerup', letGo); document.addEventListener('pointercancel', letGo);
