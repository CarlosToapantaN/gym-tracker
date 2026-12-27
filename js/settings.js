import * as L from './logic.js';
import { h, icon } from './dom.js';
import { store, nav, save, saveMeta, queueSync, runSync, connect, disconnect, toast, ask, unit, nameOf, plural } from './store.js';

export function settings([page]) {
  if (page === 'routine') return routine();
  if (page === 'sync') return syncPage();
  if (page === 'schedule') return schedulePage();
  const { state, sync, meta } = store, plan = L.schedule(state.settings);
  const change = patch => { Object.assign(state.settings, patch, { updatedAt: Date.now() }); save(); queueSync(); nav.render(); };
  const link = (title, detail, onclick) => h('button', { className: 'line', onclick }, h('span', {}, h('b', {}, title), h('small', {}, detail)), icon('next'));
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: () => restore(file) });
  const label = t => h('h3', { className: 'label' }, t);
  return [h('h1', {}, 'Settings'),
    label('Training'), h('div', { className: 'group' },
      link('Routine', state.routine.days.map(d => d.name).join(', ') || 'Empty', () => nav.go('settings/routine')),
      link('Training days', daysText(plan.days) + (plan.change ? `. From ${day(plan.change.from)}: ${daysText(plan.change.days)}` : ''), () => nav.go('settings/schedule')),
      h('div', { className: 'line' }, h('span', {}, h('b', {}, 'Units')), h('div', { className: 'seg small', role: 'group', ariaLabel: 'Units' }, ['lb', 'kg'].map(k =>
        h('button', { className: unit() === k ? 'on' : '', 'aria-pressed': String(unit() === k), onclick: () => change({ unit: k }) }, k)))),
      h('label', { className: 'line' }, h('span', {}, h('b', {}, 'Rest timer'), h('small', {}, 'Optional. Starts after each logged set')), h('select', { onchange: e => change({ timer: +e.target.value }) },
        [[0, 'Off'], [60, '1:00'], [90, '1:30'], [120, '2:00'], [150, '2:30'], [180, '3:00'], [240, '4:00']].map(([v, t]) => h('option', { value: v, selected: v === state.settings.timer }, t))))),
    label('Your data'), h('div', { className: 'group' },
      link('Sync', sync ? (meta.syncError ? 'Not synced. Tap to fix' : `On, last synced ${when(meta.syncAt)}`) : 'Off. Workouts are only on this device', () => nav.go('settings/sync')),
      link('Back up to a file', meta.backupAt ? `Last backup ${when(meta.backupAt)}` : 'Never backed up', backup),
      link('Restore from a file', 'Adds the workouts in a backup', () => file.click()),
      link('Export for spreadsheets', 'CSV with every set', () => share('gym-workouts.csv', 'text/csv', L.toCSV(state)))), file];
}
const when = t => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

async function share(name, type, text) {
  const f = new File([text], name, { type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [f] })) {
    try { await navigator.share({ files: [f] }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const url = URL.createObjectURL(f);
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}
async function backup() {
  if (await share(`gym-backup-${new Date().toISOString().slice(0, 10)}.json`, 'application/json', JSON.stringify(L.shared(store.state)))) { store.meta.backupAt = Date.now(); saveMeta(); nav.render(); }
}
async function restore(input) {
  const f = input.files[0]; input.value = '';
  if (!f) return;
  try {
    const before = L.finished(store.state).length;
    store.state = L.merge(store.state, { ...L.clean(JSON.parse(await f.text())), active: null });
    save(); queueSync(); nav.render();
    toast(`Backup restored. ${plural(L.finished(store.state).length - before, 'workout')} added.`);
  } catch (e) { toast(e instanceof SyntaxError ? 'That file is not a valid backup.' : e.message); }
}

const WEEK = [1, 2, 3, 4, 5, 6, 0], NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const daysText = days => WEEK.filter(d => days.includes(d)).map(d => NAMES[d]).join(', ');
const day = key => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }); };
let draft = null; // planned change being written, saved once it has a date
function schedulePage() {
  const { state } = store, { days, change } = L.schedule(state.settings);
  const put = patch => { state.settings = { ...state.settings, days, change, ...patch, updatedAt: Date.now() }; save(); queueSync(); nav.render(); };
  const picker = (label, value, onchange) => h('div', { className: 'weekpick', role: 'group', ariaLabel: label }, WEEK.map(d =>
    h('button', { className: value.includes(d) ? 'on' : '', 'aria-pressed': String(value.includes(d)), onclick: () => {
      const v = value.includes(d) ? value.filter(x => x !== d) : [...value, d].sort();
      if (!v.length) return toast('Keep at least one day.');
      onchange(v);
    } }, NAMES[d])));
  const plan = change ?? draft;
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
  const setPlan = patch => {
    const next = { ...plan, ...patch };
    if (next.from && next.from >= L.dateKey(tomorrow)) { draft = null; put({ change: next }); }
    else { if (next.from) toast('Pick a date after today.'); draft = { ...next, from: '' }; if (change) put({ change: null }); else nav.render(); }
  };
  return [h('button', { className: 'back', onclick: () => { draft = null; nav.go('settings'); } }, icon('back'), 'Settings'), h('h1', {}, 'Training days'),
    h('section', { className: 'card' }, h('h3', {}, change ? `Until ${day(change.from)}` : 'Now'), picker('Current training days', days, v => put({ days: v }))),
    plan ? h('section', { className: 'card' }, h('h3', {}, 'Then switch to'), picker('Training days after the change', plan.days, v => setPlan({ days: v })),
      h('label', {}, 'Starting on', h('input', { type: 'date', min: L.dateKey(tomorrow), value: plan.from, onchange: e => setPlan({ from: e.target.value }) })),
      h('p', { className: 'sub' }, change ? 'The app switches by itself on that date.' : 'Choose a date to save this change.'),
      h('div', { className: 'quiet' }, h('button', { onclick: () => { draft = null; if (change) put({ change: null }); else nav.render(); } }, 'Remove change')))
      : h('button', { className: 'big', onclick: () => { draft = { from: '', days: days.join() === '2,4,6' ? [1, 3, 5] : [2, 4, 6] }; nav.render(); } }, 'Plan a change'),
    h('p', { className: 'sub', style: { marginTop: '16px' } }, 'Workouts keep their order. If you miss a day, the next one picks up where you left off.')];
}

function syncPage() {
  const { sync, meta } = store, back = h('button', { className: 'back', onclick: () => nav.go('settings') }, icon('back'), 'Settings');
  if (sync) return [back, h('h1', {}, 'Sync'),
    h('section', { className: 'card' }, h('h3', {}, meta.syncError ? 'Latest workouts not synced' : 'Sync is on'), h('p', { className: 'sub' }, meta.syncError || `Last synced ${when(meta.syncAt)}`), h('p', { className: 'sub' }, sync.repo)),
    h('div', { className: 'stack' }, h('button', { className: 'primary big', onclick: () => runSync(true) }, 'Sync now'),
      h('button', { className: 'text danger', onclick: async () => { if (await ask('Disconnect sync?', 'Your workouts stay on this device. Reconnect with a token at any time.', 'Disconnect', true)) { disconnect(); nav.render(); } } }, meta.syncError ? 'Disconnect to enter a new token' : 'Disconnect'))];
  const owner = location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : '';
  const repo = h('input', { value: owner && `${owner}/gym-tracker-data`, placeholder: 'your-name/gym-tracker-data', autocapitalize: 'off', autocomplete: 'off', spellcheck: false });
  const token = h('input', { type: 'password', placeholder: 'github_pat_…', autocomplete: 'off' });
  const create = 'https://github.com/settings/personal-access-tokens/new?name=Gym+Tracker&description=Sync+workouts&contents=write';
  return [back, h('h1', {}, 'Sync'), h('p', { className: 'sub lead' }, 'Keeps a copy of your workouts in a private GitHub repository, so clearing this browser never loses them and your laptop shows the same data.'),
    h('ol', { className: 'steps' },
      h('li', {}, h('div', {}, h('b', {}, 'Create an access token'), h('p', { className: 'sub' }, 'Under Repository access, choose Only select repositories and pick the one below. Check that Contents is set to Read and write.'),
        h('a', { className: 'button', href: create, target: '_blank', rel: 'noopener noreferrer' }, 'Open GitHub'))),
      h('li', {}, h('div', {}, h('b', {}, 'Paste it here'), h('label', {}, 'Private repository', repo), h('label', {}, 'Access token', token), h('p', { className: 'sub' }, 'The token is stored only on this device.')))),
    h('button', { className: 'primary big', onclick: async e => {
      const c = { repo: repo.value.trim(), token: token.value.trim() }, b = e.currentTarget;
      if (!c.repo || !c.token) return toast('Enter the repository and the token.');
      b.disabled = true; b.textContent = 'Connecting…';
      if (await connect(c)) nav.render(); else { b.disabled = false; b.textContent = 'Connect'; }
    } }, 'Connect')];
}

let open = null; // "dayId/exerciseId" being edited
function routine() {
  const r = store.state.routine;
  const touch = () => { store.state.routine = { ...r, updatedAt: Date.now() }; save(); queueSync(); nav.render(); };
  const field = (x, k, label) => h('label', {}, label, h('input', { inputMode: 'numeric', value: x[k], onchange: e => {
    const n = L.parseReps(e.target.value);
    if (n == null || (k === 'sets' && n > 20)) { e.target.value = x[k]; return toast('Enter a whole number.'); }
    x[k] = n;
    if (k === 'min' && x.max < n) x.max = n;
    if (k === 'max' && x.min > n) x.min = n;
    touch();
  } }));
  return [h('button', { className: 'back', onclick: () => { open = null; nav.go('settings'); } }, icon('back'), 'Settings'), h('h1', {}, 'Routine'),
    r.days.map((d, di) => {
      const add = h('input', { placeholder: 'Add an exercise', ariaLabel: `Add an exercise to ${d.name}`, maxLength: 80, list: 'names' });
      const addIt = () => {
        const v = add.value.trim();
        if (!v) return add.focus();
        // Same name = same exercise, so its history continues.
        const id = Object.keys(r.names).find(k => r.names[k].toLowerCase() === v.toLowerCase()) ?? L.newId();
        if (d.exercises.some(e => e.ex === id)) return toast('That exercise is already in this day.');
        r.names[id] ??= v; d.exercises.push({ ex: id, sets: 2, min: 8, max: 10 }); touch();
      };
      add.onkeydown = e => { if (e.key === 'Enter') addIt(); };
      return h('section', { className: 'dayedit' },
        h('div', { className: 'bar' }, h('input', { className: 'title', ariaLabel: 'Day name', value: d.name, maxLength: 80, onchange: e => { d.name = e.target.value.trim() || d.name; touch(); } }),
          h('button', { className: 'text danger', onclick: async () => { if (await ask(`Remove ${d.name}?`, 'Past workouts are kept.', 'Remove', true)) { r.days.splice(di, 1); touch(); } } }, 'Remove')),
        h('div', { className: 'group' }, d.exercises.map((x, i) => {
          const key = `${d.id}/${x.ex}`, isOpen = open === key;
          const move = by => { [d.exercises[i], d.exercises[i + by]] = [d.exercises[i + by], d.exercises[i]]; touch(); };
          return [h('button', { className: 'line', 'aria-expanded': String(isOpen), onclick: () => { open = isOpen ? null : key; nav.render(); } }, h('span', {}, h('b', {}, nameOf(x.ex))), h('span', { className: 'goal' }, `${x.sets} × ${x.min}–${x.max}`), icon(isOpen ? 'minus' : 'next')),
            isOpen && h('div', { className: 'inline' }, h('label', {}, 'Name', h('input', { value: nameOf(x.ex), maxLength: 80, onchange: e => { const v = e.target.value.trim(); if (v) r.names[x.ex] = v; touch(); } })),
              h('div', { className: 'three' }, field(x, 'sets', 'Sets'), field(x, 'min', 'Min reps'), field(x, 'max', 'Max reps')),
              h('div', { className: 'bar' }, h('button', { disabled: i === 0, onclick: () => move(-1) }, icon('up'), 'Up'), h('button', { disabled: i === d.exercises.length - 1, onclick: () => move(1) }, icon('down'), 'Down'),
                h('button', { className: 'text danger', onclick: () => { d.exercises.splice(i, 1); touch(); } }, 'Remove')))];
        }), h('div', { className: 'line add' }, add, h('button', { onclick: addIt }, 'Add'))));
    }),
    h('datalist', { id: 'names' }, Object.values(r.names).map(n => h('option', { value: n }))),
    h('button', { className: 'big', onclick: () => { r.days.push({ id: L.newId(), name: `Day ${r.days.length + 1}`, exercises: [] }); touch(); } }, icon('plus'), 'Add day')];
}
