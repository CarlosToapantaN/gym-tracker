import * as L from './logic.js';
import { h, icon } from './dom.js';
import { store, nav, save, queueSync, toast, ask, nameOf, date, plural, unitOf, setText } from './store.js';
import { stepper } from './ui.js';
import { cardioPlan, cardioWorkout } from './cardio.js';
import { startRest, stopRest, primeSound } from './rest.js';

let picked = null;          // day chosen instead of the suggested one
let draft = null;           // what is typed for the open set, kept while its unit changes
let loggedAt = 0;           // guards against a double tap logging two sets
let at = null, setAt = null; // open exercise and set in the workout in progress

export function train() { return store.state.active ? workout(store.state.active) : home(); }

// ---------- before the workout ----------
function week() {
  const days = L.weekDays().map(t => new Date(t)), all = L.finished(store.state), { settings } = store.state;
  const planned = d => L.isTrainingDay(settings, d), cardio = d => L.isCardioDay(settings, d), goal = days.filter(d => planned(d) || cardio(d)).length;
  const on = d => all.some(s => L.dateKey(s.startedAt) === L.dateKey(d));
  const n = all.filter(s => s.startedAt >= days[0].getTime()).length;
  return h('section', { className: 'week' },
    h('p', {}, h('b', {}, `${n} of ${goal}`), goal === 1 ? ' workout this week' : ' workouts this week'),
    h('div', { className: 'days' }, days.map(d => h('span', { title: on(d) ? 'Done' : planned(d) ? 'Training day' : cardio(d) ? '4x4 day' : 'Rest day', className: (on(d) ? 'on' : planned(d) || cardio(d) ? 'planned' : '') + (d.toDateString() === new Date().toDateString() ? ' today' : '') },
      h('small', {}, date(d, { weekday: 'narrow' })), h('i', {}, on(d) ? icon('check') : d.getDate()), cardio(d) && h('em', {}, '4x4')))));
}
function when(n) {
  return n.inDays === 0 ? 'Today' : `Up next, ${n.inDays === 1 ? 'tomorrow' : date(n.t, n.inDays < 7 ? { weekday: 'long' } : undefined)}`;
}
function safety() {
  const { sync, meta } = store;
  if (sync && !meta.syncError) return null;
  return h('button', { className: 'alert', onclick: () => nav.go('settings/sync') },
    h('span', {}, h('b', {}, sync ? 'Latest workouts not synced' : 'Protect your progress'),
      h('small', {}, sync ? meta.syncError : 'Workouts are only on this device. Set up sync to keep a copy.')), icon('next'));
}
const start = s => { store.state.active = s; at = setAt = picked = null; save(); nav.go('train'); };
const lastDate = s => (s ? ` · Last ${date(s.startedAt, { month: 'short', day: 'numeric' })}` : '');
function lifting(state, day, label) {
  const goal = x => {
    const last = L.exerciseHistory(state, x.ex).at(-1), u = unitOf(x.ex), tip = L.suggestion(last, x, u);
    if (!last) return h('span', { className: 'goal' }, `${x.sets} × ${x.min}–${x.max}`);
    return h('span', { className: 'goal' + (tip.kind === 'up' ? ' up' : '') }, tip.kind === 'up' && icon('up'), `${x.sets} × ${L.fmt(tip.w ?? last.top)} ${u}`);
  };
  return h('section', { className: 'hero' }, h('p', { className: 'over' }, label), h('h2', {}, day.name),
    h('ul', { className: 'plan' }, day.exercises.map(x => h('li', {}, h('span', {}, nameOf(x.ex)), goal(x)))),
    h('button', { className: 'primary big', disabled: !day.exercises.length, onclick: () => { primeSound(); start(L.startSession(state, day)); } }, `Start ${day.name}`));
}
const cardioHero = (state, label) => h('section', { className: 'hero' }, h('p', { className: 'over' }, label), h('h2', {}, L.CARDIO_NAME), cardioPlan(),
  h('button', { className: 'primary big', onclick: () => start(L.startCardio(state)) }, `Start ${L.CARDIO_NAME}`));
function home() {
  const { state } = store, days = state.routine.days, up = L.nextTraining(state);
  const next = up?.cardio || !days.length ? L.CARDIO : L.nextDay(state, up?.t).id;
  const id = picked === L.CARDIO || days.some(d => d.id === picked) ? picked : next;
  const label = id === next && up?.cardio === (id === L.CARDIO) ? when(up) : id === next ? 'Up next' : 'You picked';
  const done = L.finished(state), other = (key, name, detail) => key !== id && h('button', { className: 'line', onclick: () => { picked = key; nav.render(); scrollTo(0, 0); } },
    h('span', {}, h('b', {}, name), h('small', {}, detail + lastDate(done.filter(s => s.dayId === key).at(-1)))), icon('next'));
  return [
    h('h1', {}, 'Train'), week(), safety(),
    id === L.CARDIO ? cardioHero(state, label) : lifting(state, days.find(d => d.id === id), label),
    !days.length && h('button', { className: 'big', onclick: () => nav.go('settings/routine') }, 'Add a lifting day'),
    days.length > 0 && [h('h3', { className: 'label' }, 'Train something else'),
      h('div', { className: 'group' }, days.map(d => other(d.id, d.name, `${plural(d.exercises.length, 'exercise')}, ${plural(d.exercises.reduce((a, x) => a + x.sets, 0), 'set')}`)), other(L.CARDIO, L.CARDIO_NAME, '4 × 4 min intervals'))],
  ];
}

// ---------- during the workout ----------
const work = s => (s.cardio ? s.cardio.rounds : s.entries.flatMap(e => e.sets));
const complete = e => e.sets.every(s => s.done);
function openCard(s, entry, i) {
  const cur = setAt ?? entry.sets.findIndex(x => !x.done), set = entry.sets[cur];
  if (set && draft?.set !== set) draft = { set, u: set.u, w: set.w == null ? null : L.round1(set.w), r: set.r, typed: false };
  const u = set ? draft.u : unitOf(entry.ex), last = L.exerciseHistory(store.state, entry.ex, u).at(-1), tip = L.suggestion(last, entry.target, u);
  const rows = entry.sets.map((x, k) => k === cur ? null : h(x.done ? 'button' : 'div', { className: 'setrow' + (x.done ? ' done' : ''), ariaLabel: x.done ? `Edit set ${k + 1}, ${setText(x)}` : null, onclick: x.done ? () => { setAt = k; nav.render(); } : null },
    h('span', {}, `Set ${k + 1}`), h('b', {}, x.done ? setText(x) : '–'), x.done ? icon('check') : h('span')));
  // Warm-up sets follow the weight on screen and disappear once the first set is logged.
  const { warm, rest, each, rir } = entry.target, warmRow = h('div', { className: 'warmsets' });
  const drawWarm = () => warmRow.replaceChildren(...L.warmup(warm, draft?.w, u).map(x => h('div', {}, h('b', {}, x.w ? `${L.fmt(x.w)} ${u}` : x.label), h('small', {}, `${x.w ? `${x.label} ` : ''}× ${x.reps}`))));
  const warming = warm && set && !entry.sets.some(x => x.done) && h('div', { className: 'warm' },
    h('p', { className: 'over' }, `Warm-up${L.WARMUPS[warm].optional ? ' (optional)' : ''}`), warmRow,
    h('small', {}, `${L.WARMUPS[warm].sets.length > 1 ? 'Rest 30–60 s between these and at' : 'Rest at'} least 90 s before set 1.`));
  if (warming) drawWarm();
  let panel = null;
  if (set) {
    const was = { w: set.w, u: set.u }, d = draft;
    if (!d.ready) { d.r ??= last?.sets[cur]?.r ?? entry.target.min; d.ready = true; }
    // A number you typed (or already logged) keeps its value and only changes unit; a suggested one is converted.
    const switchTo = k => { if (k === d.u) return; d.u = k; if (!d.typed && !set.done && set.w != null) d.w = L.round1(L.convert(set.w, set.u, k)); nav.render(); };
    const units = h('div', { className: 'seg small', role: 'group', ariaLabel: 'Weight unit' }, ['lb', 'kg'].map(k => h('button', { className: k === u ? 'on' : '', 'aria-pressed': String(k === u), onclick: () => switchTo(k) }, k)));
    const weight = stepper(`Weight (${u})`, d.w, v => L.stepFor(v, u), L.parseNum, v => { d.w = v; d.typed = v != null; drawWarm(); }, { extra: units });
    const reps = stepper('Reps', d.r, 1, L.parseReps, v => { d.r = v; }, { min: 1 });
    panel = h('div', { className: 'panel' }, h('p', { className: 'over' }, `Set ${cur + 1} of ${entry.sets.length}`),
      tip.kind === 'up' && !set.done && d.w !== tip.w && h('button', { className: 'chip', onclick: e => { weight.set(tip.w); e.currentTarget.remove(); } }, icon('up'), `Try ${L.fmt(tip.w)} ${u}`),
      h('div', { className: 'steppers' }, weight.el, reps.el),
      h('button', { className: 'primary big', id: 'log', onclick: () => {
        const { w, r } = d;
        if (w == null || r == null) return toast(w == null ? 'Enter the weight. Use 0 for bodyweight.' : 'Enter the reps.');
        if (Date.now() - loggedAt < 500) return;
        loggedAt = Date.now();
        const editing = set.done;
        Object.assign(set, { w, u, r, done: true });
        // Later sets follow this weight unless they were planned differently.
        entry.sets.slice(cur + 1).forEach(n => {
          if (n.done) return;
          if (n.w == null || (n.w === was.w && n.u === was.u)) Object.assign(n, { w, u });
          else if (n.u !== u) Object.assign(n, { w: L.round1(L.convert(n.w, n.u, u)), u });
        });
        setAt = draft = null; s.updatedAt = Date.now();
        const left = s.entries.some(e => !complete(e));
        const moved = complete(entry) && !editing;
        if (moved) { const k = s.entries.findIndex((e, j) => j > i && !complete(e)); at = k >= 0 ? k : s.entries.findIndex(e => !complete(e)); }
        save();
        if (!editing) { if (left) startRest(entry.target.rest); else stopRest(); }
        nav.render();
        if (moved) document.querySelector(at >= 0 ? '.exercise.open' : '#finish')?.scrollIntoView({ block: 'center' });
        document.getElementById(at >= 0 ? 'log' : 'finish')?.focus({ preventScroll: true });
      } }, set.done ? `Save set ${cur + 1}` : `Log set ${cur + 1}`));
  }
  const before = rows.slice(0, cur < 0 ? rows.length : cur), after = cur < 0 ? [] : rows.slice(cur + 1);
  const resize = fn => { fn(); setAt = null; s.updatedAt = Date.now(); save(); nav.render(); };
  return h('section', { className: 'exercise open' },
    h('h2', {}, nameOf(entry.ex)),
    h('p', { className: 'sub' }, `Goal ${entry.target.min}–${entry.target.max} reps${each ? ' per leg' : ''}`, rir != null && ` · ${L.rirText(rir)}`, rest && ` · Rest ${L.restText(rest)}`, last && ` · Last ${last.sets.map(x => setText(x.raw)).join(', ')}`),
    tip.kind === 'hold' && h('p', { className: 'sub' }, tip.text),
    warming, before, panel, after,
    h('div', { className: 'quiet' },
      h('button', { onclick: () => resize(() => { const p = entry.sets.at(-1); entry.sets.push({ w: p.w, u: p.u, r: null, done: false }); }) }, 'Add set'),
      entry.sets.length > 1 && !entry.sets.at(-1).done && h('button', { onclick: () => resize(() => entry.sets.pop()) }, 'Remove set')));
}

function workout(s) {
  const clock = h('span'), tick = () => { clock.textContent = `${Math.max(0, Math.floor((Date.now() - s.startedAt) / 60000))} min`; };
  tick(); const timer = setInterval(() => (clock.isConnected ? tick() : clearInterval(timer)), 10000);
  const discard = async () => {
    if (work(s).some(x => x.done) && !await ask('Discard this workout?', `The ${s.cardio ? 'intervals' : 'sets'} you logged in it will be lost.`, 'Discard', true)) return;
    store.state.active = null; at = setAt = null; save(); stopRest(); nav.render();
  };
  if (s.cardio) return cardioWorkout(s, { finish: () => finish(s), discard, clock });
  const all = work(s), done = all.filter(x => x.done).length;
  if (at == null || at >= s.entries.length) at = s.entries.findIndex(e => !complete(e));
  return [
    h('header', { className: 'live' },
      h('div', {}, h('h1', {}, s.dayName), h('p', {}, h('b', {}, `${done}/${all.length}`), ' sets · ', clock)),
      h('div', { className: 'segments', 'aria-hidden': 'true' }, s.entries.map(e => h('i', { style: { flex: String(e.sets.length) } }, h('b', { style: { width: `${(e.sets.filter(x => x.done).length / e.sets.length) * 100}%` } }))))),
    s.entries.map((e, i) => i === at ? openCard(s, e, i) : h('button', { className: 'exercise line' + (complete(e) ? ' done' : ''), 'aria-expanded': 'false', onclick: () => { at = i; setAt = null; nav.render(); } },
      h('span', {}, h('b', {}, nameOf(e.ex)), h('small', {}, e.sets.some(x => x.done) ? e.sets.filter(x => x.done).map(setText).join(', ') : `${e.sets.length} × ${e.target.min}–${e.target.max}`)),
      icon(complete(e) ? 'check' : 'next'))),
    h('div', { className: 'stack' },
      h('button', { id: 'finish', className: 'big' + (done === all.length ? ' primary' : ''), onclick: () => finish(s) }, 'Finish workout'),
      h('button', { className: 'text danger', onclick: discard }, 'Discard workout')),
  ];
}
async function finish(s) {
  const all = work(s), noun = s.cardio ? 'interval' : 'set', logged = all.filter(s.cardio ? x => x.done : L.isLogged).length;
  if (!logged) return toast(`Log at least one ${noun} first.`);
  if (logged < all.length && !await ask('Finish now?', `${plural(all.length - logged, noun)} not logged. They will not be counted.`, 'Finish')) return;
  if (s.cardio) all.forEach(x => { if (!x.done) Object.assign(x, { v: null, hr: null }); });
  else all.forEach(x => { x.done = L.isLogged(x); });
  s.finishedAt = s.updatedAt = Date.now();
  store.state.sessions[s.id] = s; store.state.active = null; at = setAt = null;
  save(); stopRest(); queueSync();
  store.justFinished = s.id;
  nav.go(`history/${s.id}`);
}
