// Norwegian 4x4: four 4-minute intervals with 3 minutes of easy recovery between them.
// No countdown on purpose: the user times it with a watch.
import * as L from './logic.js';
import { h, icon } from './dom.js';
import { store, nav, save, queueSync, toast, ask, date } from './store.js';
import { tile, stepper } from './ui.js';

let editing = null, loggedAt = 0; // interval reopened for editing; double-tap guard
const zone = (lo, hi) => L.zoneText(store.state.settings.maxHR, lo, hi);
const roundText = (r, u) => [L.effort(r.v, u), r.g ? `${L.fmt(r.g)}%` : '', r.hr && `${r.hr} bpm`].filter(Boolean).join(' · ');

export function cardioPlan() {
  const last = L.lastCardio(store.state), row = (a, b) => h('li', {}, h('span', {}, a), h('span', { className: 'goal' }, b));
  return [h('ul', { className: 'plan' }, row('Warm-up', '10 min'), row('4 hard intervals', '4 min each'), row('Easy recovery between', '3 min each'), row('Cool-down', '5 min')),
    h('p', { className: 'sub after' }, `Intervals at ${zone(0.85, 0.95)}.`, last && ` Last time: ${L.ACTS[last.act].name.toLowerCase()}, ${L.effort(last.v, last.u)}${last.hr ? `, ${last.hr} bpm` : ''}.`)];
}

export function cardioWorkout(s, { finish, discard, clock }) {
  const c = s.cardio, act = L.ACTS[c.act], done = c.rounds.filter(r => r.done).length;
  const cur = editing ?? c.rounds.findIndex(r => !r.done), set = c.rounds[cur];
  const last = L.cardioHistory(store.state, c.act).at(-1), tip = L.cardioTip(last, store.state.settings.maxHR);
  const phase = done === 0 ? `Warm up for 10 minutes, then start interval 1 at ${zone(0.85, 0.95)}.`
    : done < c.rounds.length ? `Recover for 3 minutes at ${zone(0.6, 0.7)}, then start interval ${done + 1}.` : 'All intervals logged. Cool down for 5 minutes, then finish.';
  const rows = c.rounds.map((r, k) => k === cur ? panel() : h(r.done ? 'button' : 'div', { className: 'setrow' + (r.done ? ' done' : ''), ariaLabel: r.done ? `Edit interval ${k + 1}, ${roundText(r, c.u)}` : null, onclick: r.done ? () => { editing = k; nav.render(); } : null },
    h('span', {}, `Interval ${k + 1}`), h('b', {}, r.done ? roundText(r, c.u) : '–'), r.done ? icon('check') : h('span')));

  function panel() {
    const was = { v: set.v, g: set.g };
    let { v, g, hr } = set;
    const e = stepper(`${act.measure} (${c.u === 'level' ? '1 and up' : c.u})`, v, act.step, L.parseNum, x => { v = x; }, { digits: act.digits, from: act.from });
    const inc = act.incline && stepper('Incline (%)', g ?? 0, 0.5, L.parseNum, x => { g = x; });
    const beat = stepper('Peak heart rate (optional)', hr, 1, L.parseHR, x => { hr = x; }, { min: 40, from: last?.hr ?? 150, placeholder: '–' });
    return h('div', { className: 'panel' }, h('p', { className: 'over' }, `Interval ${cur + 1} of ${c.rounds.length}`),
      h('div', { className: 'steppers' }, e.el, inc && inc.el, beat.el),
      h('button', { className: 'primary big', id: 'log', onclick: () => {
        if (!v) return toast(`Enter the ${act.measure.toLowerCase()}.`);
        if (inc && (inc.bad() || g > 40)) return toast('Incline must be between 0 and 40%.');
        if (beat.bad()) return toast('Heart rate must be between 40 and 240.');
        if (Date.now() - loggedAt < 500) return;
        loggedAt = Date.now();
        const edit = set.done;
        Object.assign(set, { v, g: act.incline ? g ?? 0 : null, hr, done: true });
        // Later intervals follow this one unless they were planned differently.
        if (!edit) for (const n of c.rounds.slice(cur + 1)) if (!n.done && (n.v == null || (n.v === was.v && n.g === was.g))) Object.assign(n, { v: set.v, g: set.g });
        editing = null; s.updatedAt = Date.now(); save(); nav.render();
        document.getElementById(c.rounds.some(r => !r.done) ? 'log' : 'finish')?.focus({ preventScroll: true });
      } }, `${set.done ? 'Save' : 'Log'} interval ${cur + 1}`));
  }
  return [
    h('header', { className: 'live' }, h('div', {}, h('h1', {}, s.dayName), h('p', {}, h('b', {}, `${done}/${c.rounds.length}`), ' · ', clock)),
      h('div', { className: 'segments', 'aria-hidden': 'true' }, c.rounds.map(r => h('i', { style: { flex: '1' } }, h('b', { style: { width: r.done ? '100%' : '0' } }))))),
    h('p', { className: 'phase', role: 'status' }, phase),
    h('section', { className: 'exercise open' },
      done === 0 ? h('label', {}, 'Activity', h('select', { onchange: e => { s.cardio = L.newCardio(store.state, e.target.value); editing = null; s.updatedAt = Date.now(); save(); nav.render(); } },
        Object.entries(L.ACTS).map(([k, a]) => h('option', { value: k, selected: k === c.act }, a.name)))) : h('h2', {}, act.name),
      last && h('p', { className: 'sub' }, `Last ${L.effort(last.v, last.u)}${last.hr ? ` at ${last.hr} bpm` : ''} on average`), tip && h('p', { className: 'sub' }, tip), rows),
    h('div', { className: 'stack' },
      h('button', { id: 'finish', className: 'big' + (done === c.rounds.length ? ' primary' : ''), onclick: () => { editing = null; finish(); } }, 'Finish workout'),
      h('button', { className: 'text danger', onclick: () => { editing = null; discard(); } }, 'Discard workout')),
  ];
}

export function cardioLine(s) {
  const x = L.cardioStats(s, store.state.settings);
  return [L.ACTS[s.cardio.act].name, L.effort(x.v, x.u), x.hr && `${x.hr} bpm`];
}

export function cardioSummary(s) {
  const fresh = store.justFinished === s.id, act = L.ACTS[s.cardio.act], x = L.cardioStats(s, store.state.settings), max = store.state.settings.maxHR;
  const hist = L.cardioHistory(store.state, s.cardio.act), prev = hist[hist.findIndex(k => k.id === s.id) - 1], minutes = L.sessionStats(s, 'lb').minutes;
  const vs = (now, before, digits, u) => { const d = +(now - before).toFixed(digits); return d ? `${d > 0 ? '+' : '−'}${Math.abs(d)}${u} vs last` : 'Same as last'; };
  return [
    h('button', { className: 'back', onclick: () => nav.go('history') }, icon('back'), 'History'),
    fresh && h('p', { className: 'over' }, 'Workout complete'),
    h('h1', {}, s.dayName),
    h('p', { className: 'sub lead' }, `${date(s.startedAt, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} · ${act.name}`),
    x.n > 0 && h('div', { className: 'tiles' }, tile(`Avg ${act.measure.toLowerCase()}`, String(x.v), [x.u !== 'level' && x.u, prev ? vs(x.v, prev.v, 2, '') : 'First time'].filter(Boolean).join(', ')),
      x.hr && tile('Peak HR', String(x.hr), `bpm${max ? `, ${Math.round((x.hr / max) * 100)}% of max` : prev?.hr ? `, ${vs(x.hr, prev.hr, 0, '')}` : ''}`),
      minutes && tile('Time', `${minutes} min`, '')),
    h('div', { className: 'group' }, x.rounds.map((r, i) => h('div', { className: 'line' }, h('span', {}, h('b', {}, `Interval ${i + 1}`), h('small', {}, L.effort(r.v, x.u) + (r.g ? ` · ${L.fmt(r.g)}% incline` : ''))), h('span', { className: 'goal' }, r.hr ? `${r.hr} bpm${max ? ` (${Math.round((r.hr / max) * 100)}%)` : ''}` : '')))),
    h('div', { className: 'stack' }, fresh && h('button', { className: 'primary big', onclick: () => { store.justFinished = null; nav.go('train'); } }, 'Done'),
      h('button', { className: 'big', onclick: () => nav.go(`history/${s.id}/edit`) }, 'Edit intervals')),
  ];
}

export function cardioEditor(s, remove) {
  const c = s.cardio, act = L.ACTS[c.act], touch = () => { s.updatedAt = Date.now(); save(); queueSync(); };
  const field = (label, i, value, parse, put, mode) => {
    const el = h('input', { inputMode: mode, autocomplete: 'off', ariaLabel: `Interval ${i + 1} ${label}`, value: value ?? '', placeholder: '–', onfocus: () => el.select(),
      oninput: () => { const v = parse(el.value); el.classList.toggle('bad', !!el.value && v == null); put(v); touch(); } });
    return el;
  };
  const cols = act.incline ? ' four' : '', incline = v => { const n = L.parseNum(v); return n != null && n <= 40 ? n : null; };
  return [h('button', { className: 'back', onclick: () => nav.go(`history/${s.id}`) }, icon('back'), s.dayName),
    h('h1', {}, 'Edit intervals'), h('p', { className: 'sub lead' }, `${date(s.startedAt)}. Changes save as you type.`),
    h('section', { className: 'card' }, h('h3', {}, act.name),
      h('div', { className: 'edit head' + cols }, h('span', {}, '#'), h('span', {}, c.u === 'level' ? 'Level' : `${act.measure} (${c.u})`), act.incline && h('span', {}, 'Incline (%)'), h('span', {}, 'Peak HR')),
      c.rounds.map((r, i) => h('div', { className: 'edit' + cols }, h('span', {}, i + 1),
        field(act.measure.toLowerCase(), i, r.v, v => L.parseNum(v) || null, v => { r.v = v; r.done = v != null; }, 'decimal'),
        act.incline && field('incline', i, r.g, incline, v => { r.g = v; }, 'decimal'),
        field('peak heart rate', i, r.hr, L.parseHR, v => { r.hr = v; }, 'numeric')))),
    h('div', { className: 'stack' }, h('button', { className: 'primary big', onclick: () => nav.go(`history/${s.id}`) }, 'Done'), remove)];
}
