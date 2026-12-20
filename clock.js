// A round clock, the same as in Time Tracker: pick the hour, then the minutes, by pressing or dragging on the dial.
const C = 110, R = 84; // dial centre and the circle the numbers sit on
const pad = n => String(n).padStart(2, '0');
const at = deg => [C + R * Math.sin(deg * Math.PI / 180), C - R * Math.cos(deg * Math.PI / 180)].map(n => n.toFixed(1));

// Puts the clock in `box`. `time` is "14:35" or anything else for none; `now` gives the time it is.
// pick(time) runs on every change, with '' for no time; done() when it is finished.
export function clockIn(box, time, now, pick, done) {
  let [H, M] = (/^\d\d:\d\d$/.test(time || '') ? time : now()).split(':').map(Number), stage = 'h', drag = false;
  box.innerHTML = `<div class="tp"><div class="tp-top"><button type="button" data-s="h"></button><i>:</i><button type="button" data-s="m"></button>
<div class="tp-ap"><button type="button" data-ap="0">AM</button><button type="button" data-ap="12">PM</button></div></div>
<div class="tp-dial" tabindex="0" role="slider"></div>
<div class="tp-quick"><button type="button" data-q="-5">−5 min</button><button type="button" data-q="now">Now</button><button type="button" data-q="5">+5 min</button></div>
<div class="tp-end"><button type="button" class="btn alt" data-none>No time</button><button type="button" class="btn" data-ok>Done</button></div></div>`;
  const p = box.firstChild, dial = p.querySelector('.tp-dial'), each = (s, f) => p.querySelectorAll(s).forEach(f), mark = (b, on) => b.setAttribute('aria-pressed', on);
  const shift = n => { const t = (H * 60 + M + n + 1440) % 1440; H = Math.floor(t / 60); M = t % 60; };
  const step = d => { if (stage === 'h') H = (H + d + 24) % 24; else shift(d); set(); };
  const set = () => { pick(`${pad(H)}:${pad(M)}`); draw(); };
  function draw() {
    const hour = stage === 'h', [h, m] = [p.querySelector('[data-s=h]'), p.querySelector('[data-s=m]')];
    h.textContent = H % 12 || 12; m.textContent = pad(M); h.setAttribute('aria-label', `Hour, ${H % 12 || 12}`); m.setAttribute('aria-label', `Minutes, ${M}`);
    each('[data-s]', b => mark(b, b.dataset.s === stage)); each('[data-ap]', b => mark(b, (H >= 12) === (b.dataset.ap === '12')));
    for (const [k, v] of Object.entries({ label: hour ? 'Hour' : 'Minutes', valuemin: hour ? 1 : 0, valuemax: hour ? 12 : 59, valuenow: hour ? H % 12 || 12 : M })) dial.setAttribute('aria-' + k, v);
    const [x, y] = at(hour ? H % 12 * 30 : M * 6), nums = Array.from({ length: 12 }, (_, i) => { const [a, b] = at(i * 30), on = hour ? i === H % 12 : i * 5 === M; return `<text x="${a}" y="${b}" class="${on ? 'on' : ''}">${hour ? i || 12 : pad(i * 5)}</text>`; }).join('');
    dial.innerHTML = `<svg viewBox="0 0 220 220" aria-hidden="true"><circle class="face" cx="${C}" cy="${C}" r="108"/><line x1="${C}" y1="${C}" x2="${x}" y2="${y}"/><circle class="pin" cx="${C}" cy="${C}" r="4"/><circle class="knob" cx="${x}" cy="${y}" r="17"/>${!hour && M % 5 ? `<circle class="tiny" cx="${x}" cy="${y}" r="2.5"/>` : ''}${nums}</svg>`;
  }
  const point = e => {
    const r = dial.getBoundingClientRect(), deg = (Math.atan2(e.clientX - r.left - r.width / 2, r.top + r.height / 2 - e.clientY) * 180 / Math.PI + 360) % 360;
    if (stage === 'h') H = Math.round(deg / 30) % 12 + (H >= 12 ? 12 : 0); else M = Math.round(deg / 6) % 60;
    set();
  };
  dial.onpointerdown = e => { e.preventDefault(); dial.setPointerCapture(e.pointerId); drag = true; point(e); };
  dial.onpointermove = e => { if (drag) point(e); };
  dial.onpointerup = dial.onpointercancel = () => { if (!drag) return; drag = false; if (stage === 'h') { stage = 'm'; draw(); } };
  dial.onwheel = e => { e.preventDefault(); step(e.deltaY < 0 ? 1 : -1); };
  dial.onkeydown = e => { const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); step(d); } };
  p.onclick = e => {
    const b = e.target.closest('button')?.dataset; if (!b) return;
    if (b.s) { stage = b.s; draw(); }
    if (b.ap) { H = H % 12 + +b.ap; set(); }
    if (b.q === 'now') { [H, M] = now().split(':').map(Number); set(); } else if (b.q) { shift(+b.q); set(); }
    if ('none' in b) { pick(''); done(); }
    if ('ok' in b) { set(); done(); }
  };
  draw();
}
