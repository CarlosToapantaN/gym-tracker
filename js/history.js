import * as L from './logic.js';
import { h, icon } from './dom.js';
import { store, nav, save, queueSync, ask, unit, nameOf, date, num, plural, setText, unitOf } from './store.js';
import { tile } from './ui.js';
import { cardioLine, cardioSummary, cardioEditor } from './cardio.js';

export function history([id, mode]) {
  const s = id && store.state.sessions[id];
  if (s?.entries) return s.cardio ? (mode === 'edit' ? cardioEditor(s, remove(s)) : cardioSummary(s)) : mode === 'edit' ? editor(s) : summary(s);
  const all = L.finished(store.state).reverse(), prs = L.prMap(store.state);
  if (!all.length) return [h('h1', {}, 'History'), h('section', { className: 'empty' }, h('h2', {}, 'No workouts yet'), h('p', {}, 'Every workout you finish is listed here.'), h('button', { className: 'primary', onclick: () => nav.go('train') }, 'Go to Train'))];
  const months = [];
  for (const x of all) {
    const m = date(x.startedAt, { month: 'long', year: 'numeric' });
    if (months.at(-1)?.m !== m) months.push({ m, items: [] });
    months.at(-1).items.push(x);
  }
  return [h('h1', {}, 'History'), months.map(({ m, items }) => [
    h('h3', { className: 'label' }, m, h('span', {}, plural(items.length, 'workout'))),
    h('div', { className: 'group' }, items.map(x => {
      const st = L.sessionStats(x, unit());
      return h('button', { className: 'line', onclick: () => nav.go(`history/${x.id}`) },
        h('span', { className: 'day' }, h('small', {}, date(x.startedAt, { weekday: 'short' })), h('b', {}, new Date(x.startedAt).getDate())),
        h('span', {}, h('b', {}, x.dayName), h('small', {}, [...(x.cardio ? cardioLine(x) : [plural(st.sets, 'set'), `${num(st.volume)} ${unit()}`]), st.minutes && `${st.minutes} min`].filter(Boolean).join(' · '))),
        prs[x.id].length > 0 && h('span', { className: 'badge', ariaLabel: plural(prs[x.id].length, 'record') }, icon('star'), prs[x.id].length), icon('next'));
    }))])];
}

function summary(s) {
  const fresh = store.justFinished === s.id, u = unit(), st = L.sessionStats(s, u), prs = L.sessionPRs(store.state, s.id);
  const prev = L.finished(store.state).filter(x => x.dayId === s.dayId && x.startedAt < s.startedAt).at(-1);
  const dv = prev && st.volume - L.sessionStats(prev, u).volume;
  return [
    h('button', { className: 'back', onclick: () => nav.go('history') }, icon('back'), 'History'),
    fresh && h('p', { className: 'over' }, 'Workout complete'),
    h('h1', {}, s.dayName),
    h('p', { className: 'sub lead' }, date(s.startedAt, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })),
    h('div', { className: 'tiles' }, tile('Volume', num(st.volume), dv == null ? u : `${dv >= 0 ? '+' : '−'}${num(Math.abs(dv))} ${u} vs last`), tile('Sets', String(st.sets), plural(st.exercises, 'exercise')), st.minutes && tile('Time', `${st.minutes} min`, '')),
    prs.length > 0 && h('div', { className: 'records' }, icon('star'), h('div', {}, h('b', {}, prs.length === 1 ? 'New record' : `${prs.length} new records`), h('small', {}, prs.map(nameOf).join(', ')))),
    h('div', { className: 'group' }, s.entries.filter(e => e.sets.some(L.isLogged)).map(e => {
      const hist = L.exerciseHistory(store.state, e.ex), i = hist.findIndex(x => x.id === s.id), c = L.compare(hist[i], hist[i - 1], unitOf(e.ex));
      return h('div', { className: 'line' }, h('span', {}, h('b', {}, nameOf(e.ex)), h('small', {}, e.sets.filter(L.isLogged).map(setText).join(', '))),
        h('span', { className: 'delta' + (c.dir > 0 ? ' pos' : c.dir < 0 ? ' neg' : '') }, c.text));
    })),
    h('div', { className: 'stack' }, fresh && h('button', { className: 'primary big', onclick: () => { store.justFinished = null; nav.go('train'); } }, 'Done'),
      h('button', { className: 'big', onclick: () => nav.go(`history/${s.id}/edit`) }, 'Edit sets')),
  ];
}

const remove = s => h('button', { className: 'text danger', onclick: async () => {
  if (!await ask('Delete this workout?', 'It will also disappear from your charts.', 'Delete', true)) return;
  store.state.sessions[s.id] = { id: s.id, deleted: true, updatedAt: Date.now() }; save(); queueSync(); nav.go('history');
} }, 'Delete workout');
function editor(s) {
  const touch = () => { s.updatedAt = Date.now(); save(); queueSync(); };
  return [
    h('button', { className: 'back', onclick: () => nav.go(`history/${s.id}`) }, icon('back'), s.dayName),
    h('h1', {}, 'Edit sets'), h('p', { className: 'sub lead' }, `${date(s.startedAt)}. Changes save as you type.`),
    s.entries.map(e => h('section', { className: 'card' }, h('h3', {}, nameOf(e.ex)),
      h('div', { className: 'edit units head' }, h('span', {}, 'Set'), h('span', {}, 'Weight'), h('span', {}, 'Unit'), h('span', {}, 'Reps')),
      e.sets.map((x, i) => {
        const field = (label, value, parse, put, mode) => {
          const el = h('input', { inputMode: mode, autocomplete: 'off', ariaLabel: `${nameOf(e.ex)}, set ${i + 1} ${label}`, value: value ?? '', placeholder: '–', onfocus: () => el.select(),
            oninput: () => { const v = parse(el.value); el.classList.toggle('bad', !!el.value && v == null); put(v); touch(); } });
          return el;
        };
        return h('div', { className: 'edit units' }, h('span', {}, i + 1),
          field('weight', x.w == null ? null : L.round1(x.w), L.parseNum, v => { x.w = v; }, 'decimal'),
          h('select', { ariaLabel: `${nameOf(e.ex)}, set ${i + 1} unit`, onchange: ev => { x.u = ev.target.value; touch(); } }, ['lb', 'kg'].map(k => h('option', { value: k, selected: k === x.u }, k))),
          field('reps', x.r, L.parseReps, v => { x.r = v; }, 'numeric'));
      }),
      h('div', { className: 'quiet' }, h('button', { onclick: () => { const p = e.sets.at(-1); e.sets.push({ w: p?.w ?? null, u: p?.u ?? unit(), r: null, done: false }); touch(); nav.render(); } }, 'Add set')))),
    h('div', { className: 'stack' }, h('button', { className: 'primary big', onclick: () => nav.go(`history/${s.id}`) }, 'Done'),
      remove(s)),
  ];
}
