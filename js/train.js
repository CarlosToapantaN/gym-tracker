import * as L from './logic.js';
import { h, icon } from './dom.js';
import { store, nav, save, queueSync, toast, ask, unit, nameOf, date, plural, inUnit, setText } from './store.js';
import { startRest, stopRest, primeSound } from './rest.js';

let picked = null;          // day chosen instead of the suggested one
let loggedAt = 0;           // guards against a double tap logging two sets
let at = null, setAt = null; // open exercise and set in the workout in progress

export function train() { return store.state.active ? workout(store.state.active) : home(); }

// ---------- before the workout ----------
function week() {
  const days = L.weekDays().map(t => new Date(t)), all = L.finished(store.state), { settings } = store.state;
  const planned = d => L.isTrainingDay(settings, d), goal = days.filter(planned).length;
  const on = d => all.some(s => L.dateKey(s.startedAt) === L.dateKey(d));
  const n = all.filter(s => s.startedAt >= days[0].getTime()).length;
  return h('section', { className: 'week' },
    h('p', {}, h('b', {}, `${n} of ${goal}`), goal === 1 ? ' workout this week' : ' workouts this week'),
    h('div', { className: 'days' }, days.map(d => h('span', { title: on(d) ? 'Done' : planned(d) ? 'Training day' : 'Rest day', className: (on(d) ? 'on' : planned(d) ? 'planned' : '') + (d.toDateString() === new Date().toDateString() ? ' today' : '') },
      h('small', {}, date(d, { weekday: 'narrow' })), h('i', {}, on(d) ? icon('check') : d.getDate())))));
}
function when(state) {
  const n = L.nextTraining(state);
  if (!n) return 'Up next';
  return n.inDays === 0 ? 'Today' : `Up next, ${n.inDays === 1 ? 'tomorrow' : date(n.t, n.inDays < 7 ? { weekday: 'long' } : undefined)}`;
}
function safety() {
  const { sync, meta } = store;
  if (sync && !meta.syncError) return null;
  return h('button', { className: 'alert', onclick: () => nav.go('settings/sync') },
    h('span', {}, h('b', {}, sync ? 'Latest workouts not synced' : 'Protect your progress'),
      h('small', {}, sync ? meta.syncError : 'Workouts are only on this device. Set up sync to keep a copy.')), icon('next'));
}
function home() {
  const { state } = store, days = state.routine.days, next = L.nextDay(state);
  const day = days.find(d => d.id === picked) ?? next;
  if (!day) return [h('h1', {}, 'Train'), h('p', {}, 'Your routine is empty.'), h('button', { className: 'primary', onclick: () => nav.go('settings/routine') }, 'Add a day')];
  const goal = x => {
    const last = L.exerciseHistory(state, x.ex).at(-1), tip = L.suggestion(last, x, unit());
    if (!last) return h('span', { className: 'goal' }, `${x.sets} × ${x.min}–${x.max}`);
    return h('span', { className: 'goal' + (tip.kind === 'up' ? ' up' : '') }, tip.kind === 'up' && icon('up'), `${L.fmt(tip.w ?? last.top)} ${unit()}`);
  };
  return [
    h('h1', {}, 'Train'), week(), safety(),
    h('section', { className: 'hero' },
      h('p', { className: 'over' }, day === next ? when(state) : 'You picked'),
      h('h2', {}, day.name),
      h('ul', { className: 'plan' }, day.exercises.map(x => h('li', {}, h('span', {}, nameOf(x.ex)), goal(x)))),
      h('button', { className: 'primary big', disabled: !day.exercises.length, onclick: () => { state.active = L.startSession(state, day); at = setAt = picked = null; save(); primeSound(); nav.go('train'); } }, `Start ${day.name}`)),
    days.length > 1 && [h('h3', { className: 'label' }, 'Train something else'),
      h('div', { className: 'group' }, days.filter(d => d !== day).map(d => {
        const last = L.finished(state).filter(s => s.dayId === d.id).at(-1);
        return h('button', { className: 'line', onclick: () => { picked = d.id; nav.render(); scrollTo(0, 0); } },
          h('span', {}, h('b', {}, d.name), h('small', {}, `${plural(d.exercises.length, 'exercise')}${last ? ` · Last ${date(last.startedAt, { month: 'short', day: 'numeric' })}` : ''}`)), icon('next'));
      }))],
  ];
}

// ---------- during the workout ----------
const complete = e => e.sets.every(s => s.done);
function stepper(label, value, step, parse, onchange) {
  const input = h('input', { inputMode: label === 'Reps' ? 'numeric' : 'decimal', autocomplete: 'off', ariaLabel: label, value: value ?? '', placeholder: '0' });
  const set = v => { input.value = v == null ? '' : L.fmt(v).replace(/,/g, ''); onchange(v); };
  const bump = dir => {
    const v = parse(input.value) ?? 0, s = typeof step === 'function' ? step(dir < 0 ? v - 0.1 : v) : step;
    set(Math.max(label === 'Reps' ? 1 : 0, L.round1(v + dir * s)));
  };
  input.onfocus = () => input.select();
  input.oninput = () => { const v = parse(input.value); input.classList.toggle('bad', !!input.value && v == null); onchange(v); };
  return { set, el: h('div', { className: 'stepper' }, h('span', { className: 'steplabel' }, label),
    h('div', {}, h('button', { ariaLabel: `Less ${label.toLowerCase()}`, onclick: () => bump(-1) }, icon('minus')), input, h('button', { ariaLabel: `More ${label.toLowerCase()}`, onclick: () => bump(1) }, icon('plus')))) };
}

function openCard(s, entry, i) {
  const u = unit(), last = L.exerciseHistory(store.state, entry.ex).at(-1), tip = L.suggestion(last, entry.target, u);
  const cur = setAt ?? entry.sets.findIndex(x => !x.done), set = entry.sets[cur];
  const rows = entry.sets.map((x, k) => k === cur ? null : h(x.done ? 'button' : 'div', { className: 'setrow' + (x.done ? ' done' : ''), ariaLabel: x.done ? `Edit set ${k + 1}, ${setText(x)}` : null, onclick: x.done ? () => { setAt = k; nav.render(); } : null },
    h('span', {}, `Set ${k + 1}`), h('b', {}, x.done ? setText(x) : '–'), x.done ? icon('check') : h('span')));
  let panel = null;
  if (set) {
    const was = set.w;
    let w = set.w == null ? null : inUnit(set), r = set.r ?? last?.sets[cur]?.r ?? entry.target.min;
    const weight = stepper(`Weight (${u})`, w, v => L.stepFor(v, u), L.parseNum, v => { w = v; });
    const reps = stepper('Reps', r, 1, L.parseReps, v => { r = v; });
    panel = h('div', { className: 'panel' }, h('p', { className: 'over' }, `Set ${cur + 1} of ${entry.sets.length}`),
      tip.kind === 'up' && !set.done && w !== tip.w && h('button', { className: 'chip', onclick: e => { weight.set(tip.w); e.currentTarget.remove(); } }, icon('up'), `Try ${L.fmt(tip.w)} ${u}`),
      h('div', { className: 'steppers' }, weight.el, reps.el),
      h('button', { className: 'primary big', id: 'log', onclick: () => {
        if (w == null || r == null) return toast(w == null ? 'Enter the weight. Use 0 for bodyweight.' : 'Enter the reps.');
        if (Date.now() - loggedAt < 500) return;
        loggedAt = Date.now();
        const editing = set.done;
        Object.assign(set, { w, u, r, done: true });
        // Later sets follow this weight unless they were planned differently.
        entry.sets.slice(cur + 1).forEach(n => { if (!n.done && (n.w == null || n.w === was)) Object.assign(n, { w, u }); });
        setAt = null; s.updatedAt = Date.now();
        const left = s.entries.some(e => !complete(e));
        const moved = complete(entry) && !editing;
        if (moved) { const k = s.entries.findIndex((e, j) => j > i && !complete(e)); at = k >= 0 ? k : s.entries.findIndex(e => !complete(e)); }
        save();
        if (!editing) { if (left) startRest(); else stopRest(); }
        nav.render();
        if (moved) document.querySelector(at >= 0 ? '.exercise.open' : '#finish')?.scrollIntoView({ block: 'center' });
        document.getElementById(at >= 0 ? 'log' : 'finish')?.focus({ preventScroll: true });
      } }, set.done ? `Save set ${cur + 1}` : `Log set ${cur + 1}`));
  }
  const before = rows.slice(0, cur < 0 ? rows.length : cur), after = cur < 0 ? [] : rows.slice(cur + 1);
  const resize = fn => { fn(); setAt = null; s.updatedAt = Date.now(); save(); nav.render(); };
  return h('section', { className: 'exercise open' },
    h('h2', {}, nameOf(entry.ex)),
    h('p', { className: 'sub' }, `Goal ${entry.target.min}–${entry.target.max} reps`, last && ` · Last ${last.sets.map(x => `${L.fmt(x.w)} × ${x.r}`).join(', ')}`),
    tip.kind === 'hold' && h('p', { className: 'sub' }, tip.text),
    before, panel, after,
    h('div', { className: 'quiet' },
      h('button', { onclick: () => resize(() => { const p = entry.sets.at(-1); entry.sets.push({ w: p.w, u: p.u, r: null, done: false }); }) }, 'Add set'),
      entry.sets.length > 1 && !entry.sets.at(-1).done && h('button', { onclick: () => resize(() => entry.sets.pop()) }, 'Remove set')));
}

function workout(s) {
  const all = s.entries.flatMap(e => e.sets), done = all.filter(x => x.done).length;
  if (at == null || at >= s.entries.length) at = s.entries.findIndex(e => !complete(e));
  const clock = h('span'), tick = () => { clock.textContent = `${Math.max(0, Math.floor((Date.now() - s.startedAt) / 60000))} min`; };
  tick(); const timer = setInterval(() => (clock.isConnected ? tick() : clearInterval(timer)), 10000);
  return [
    h('header', { className: 'live' },
      h('div', {}, h('h1', {}, s.dayName), h('p', {}, h('b', {}, `${done}/${all.length}`), ' sets · ', clock)),
      h('div', { className: 'segments', 'aria-hidden': 'true' }, s.entries.map(e => h('i', { style: { flex: String(e.sets.length) } }, h('b', { style: { width: `${(e.sets.filter(x => x.done).length / e.sets.length) * 100}%` } }))))),
    s.entries.map((e, i) => i === at ? openCard(s, e, i) : h('button', { className: 'exercise line' + (complete(e) ? ' done' : ''), 'aria-expanded': 'false', onclick: () => { at = i; setAt = null; nav.render(); } },
      h('span', {}, h('b', {}, nameOf(e.ex)), h('small', {}, e.sets.some(x => x.done) ? e.sets.filter(x => x.done).map(setText).join(', ') : `${e.sets.length} × ${e.target.min}–${e.target.max}`)),
      icon(complete(e) ? 'check' : 'next'))),
    h('div', { className: 'stack' },
      h('button', { id: 'finish', className: 'big' + (done === all.length ? ' primary' : ''), onclick: () => finish(s) }, 'Finish workout'),
      h('button', { className: 'text danger', onclick: async () => {
        if (done && !await ask('Discard this workout?', 'The sets you logged in it will be lost.', 'Discard', true)) return;
        store.state.active = null; at = setAt = null; save(); stopRest(); nav.render();
      } }, 'Discard workout')),
  ];
}
async function finish(s) {
  const all = s.entries.flatMap(e => e.sets), logged = all.filter(L.isLogged).length;
  if (!logged) return toast('Log at least one set first.');
  if (logged < all.length && !await ask('Finish now?', `${plural(all.length - logged, 'set')} not logged. They will not be counted.`, 'Finish')) return;
  all.forEach(x => { x.done = L.isLogged(x); });
  s.finishedAt = s.updatedAt = Date.now();
  store.state.sessions[s.id] = s; store.state.active = null; at = setAt = null;
  save(); stopRest(); queueSync();
  store.justFinished = s.id;
  nav.go(`history/${s.id}`);
}
