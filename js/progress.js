import * as L from './logic.js';
import { h, icon } from './dom.js';
import { chart, spark } from './charts.js';
import { store, nav, unit, nameOf, date, num, plural } from './store.js';

let range = 0;
export const wide = matchMedia('(min-width:1000px)');
const short = t => date(t, { month: 'short', day: 'numeric' });
const pct = (a, b) => ((b.e1rm - a.e1rm) / (a.e1rm || 1)) * 100;
export const tile = (label, value, detail) => h('div', { className: 'tile' }, h('small', {}, label), h('b', {}, value), detail && h('small', {}, detail));
const delta = (v, text) => h('span', { className: 'delta' + (v > 0.05 ? ' pos' : v < -0.05 ? ' neg' : '') }, text);

export function progress([ex]) {
  const { state } = store, done = L.finished(state);
  if (!done.length) return [h('h1', {}, 'Progress'), h('section', { className: 'empty' }, h('h2', {}, 'Nothing to chart yet'), h('p', {}, 'Finish your first workout and your progress shows up here.'), h('button', { className: 'primary', onclick: () => nav.go('train') }, 'Go to Train'))];
  const ids = [...new Set([...state.routine.days.flatMap(d => d.exercises.map(e => e.ex)), ...done.flatMap(s => s.entries.map(e => e.ex))])];
  const list = ids.map(id => ({ id, hist: L.exerciseHistory(state, id) })).filter(x => x.hist.length);
  const current = list.find(x => x.id === ex);
  if (wide.matches) return [h('h1', {}, 'Progress'), overview(state, done), h('div', { className: 'split' }, h('div', {}, exercises(list, (current ?? list[0])?.id)), h('div', {}, detail(current ?? list[0])))];
  return current ? [h('button', { className: 'back', onclick: () => nav.go('progress') }, icon('back'), 'Progress'), detail(current)]
    : [h('h1', {}, 'Progress'), overview(state, done), h('h3', { className: 'label' }, 'Exercises'), exercises(list)];
}

function overview(state, done) {
  const weeks = L.perWeek(state), prs = L.prMap(state), month = done.filter(s => s.startedAt >= L.since(30));
  return h('div', { className: 'overview' },
    h('div', { className: 'tiles' }, tile('Workouts', String(done.length), 'All time'), tile('Workouts', String(month.length), 'Last 30 days'), tile('Records', String(month.reduce((a, s) => a + prs[s.id].length, 0)), 'Last 30 days')),
    chart({ title: 'Workouts per week', type: 'bar', integer: true, height: 150, times: weeks.map(w => w.t), xLabel: t => `Week of ${short(t)}`, series: [{ name: 'Workouts', values: weeks.map(w => w.n) }] }));
}
const exercises = (list, selected) => h('div', { className: 'group' }, list.map(({ id, hist }) => {
  const last = hist.at(-1), p = hist.length > 1 ? pct(hist[0], last) : null, best = last.sets.reduce((a, x) => (x.w > a.w || (x.w === a.w && x.r > a.r) ? x : a));
  return h('button', { className: 'line' + (id === selected ? ' selected' : ''), 'aria-current': id === selected ? 'true' : null, onclick: () => nav.go(`progress/${id}`) },
    h('span', {}, h('b', {}, nameOf(id)), h('small', {}, `${L.fmt(best.w)} ${unit()} × ${best.r}`)),
    spark(hist.slice(-12).map(x => x.e1rm)), p == null ? h('span', { className: 'delta' }, 'New') : delta(p, `${p > 0 ? '+' : ''}${L.fmt(p)}%`));
}));

function detail(item) {
  if (!item) return h('p', {}, 'No sets logged yet.');
  const hist = item.hist.filter(x => x.t >= L.since(range)), u = unit();
  const head = [h('h1', { className: 'name' }, nameOf(item.id)),
    h('div', { className: 'seg', role: 'group', ariaLabel: 'Date range' }, [[30, '30 days'], [90, '90 days'], [365, '1 year'], [0, 'All']].map(([v, t]) =>
      h('button', { className: v === range ? 'on' : '', 'aria-pressed': String(v === range), onclick: () => { range = v; nav.render(); } }, t)))];
  if (!hist.length) return [head, h('section', { className: 'empty' }, h('p', {}, 'No sets logged in this period.'))];
  const rec = L.records(hist), last = hist.at(-1), p = hist.length > 1 ? pct(hist[0], last) : null, times = hist.map(x => x.t);
  const nSets = Math.min(3, Math.max(...hist.map(x => x.sets.length)));
  const line = (title, sub, get) => chart({ title, sub, times, unit: u, fmt: L.fmt, series: [{ name: title, values: hist.map(get) }] });
  return [head,
    h('div', { className: 'figure' }, h('small', {}, 'Estimated 1-rep max'), h('div', {}, h('b', {}, L.fmt(last.e1rm)), h('span', {}, u),
      p != null && delta(p, `${p > 0 ? '+' : ''}${L.fmt(p)}% since ${short(hist[0].t)}`))),
    h('div', { className: 'tiles' }, tile('Heaviest', `${L.fmt(rec.weight.w)} ${u}`, `× ${rec.weight.r}, ${short(rec.weight.t)}`), tile('Best set', `${L.fmt(rec.e1rm.w)} × ${rec.e1rm.r}`, short(rec.e1rm.t)), tile('Workouts', String(hist.length), `Last ${short(last.t)}`)),
    h('div', { className: 'charts' },
      line('Estimated 1-rep max', 'Weight and reps combined into one strength number', x => x.e1rm),
      line('Top weight', 'Heaviest set of each workout', x => x.top),
      chart({ title: 'Reps per set', sub: 'When every set reaches the top of your range, add weight', times, fmt: L.fmt, integer: true, series: Array.from({ length: nSets }, (_, i) => ({ name: `Set ${i + 1}`, values: hist.map(x => x.sets[i]?.r ?? null) })) }),
      chart({ title: 'Volume', sub: 'Weight × reps, all sets', type: 'bar', times, unit: u, fmt: num, series: [{ name: 'Volume', values: hist.map(x => x.volume) }] }))];
}
