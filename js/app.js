import * as L from './logic.js';
import { h } from './dom.js';
import { chart } from './charts.js';
import { syncOnce } from './sync.js';

const KEY = 'gym-tracker', SYNC = 'gym-tracker-sync', META = 'gym-tracker-meta';
const $ = id => document.getElementById(id);
const view = $('view');

// ---------- storage ----------
function read(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
function load() {
  const raw = localStorage.getItem(KEY);
  if (!raw) return L.defaultState();
  try { return L.clean(JSON.parse(raw)); } catch {
    localStorage.setItem(KEY + '-damaged', raw); // never overwrite unreadable data silently
    return L.defaultState();
  }
}
let state = load();
let sync = read(SYNC, null);
let meta = read(META, { backupAt: 0, syncAt: 0 });
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch { toast('Could not save. The device storage may be full.'); }
}
const saveMeta = () => localStorage.setItem(META, JSON.stringify(meta));
// Another open window of the app changed the data.
addEventListener('storage', e => { if (e.key === KEY) { state = load(); render(); } });

// ---------- helpers ----------
let toastTimer;
function toast(msg) {
  $('toast').textContent = msg; $('toast').classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('on'), 3500);
}
function ask(title, text, yes, danger) {
  return new Promise(done => {
    const d = $('dlg');
    const answer = v => { done(v); d.close(); }; // the close event can arrive late, so answer first
    d.replaceChildren(h('h3', {}, title), h('p', { className: 'sub' }, text), h('div', { className: 'row' },
      h('button', { onclick: () => answer(false) }, 'Cancel'),
      h('button', { className: danger ? 'danger' : 'primary', onclick: () => answer(true) }, yes)));
    d.oncancel = () => done(false);
    d.showModal();
  });
}
const unit = () => state.settings.unit;
const nameOf = id => state.routine.names[id] ?? 'Exercise';
const date = (t, o = { weekday: 'short', month: 'short', day: 'numeric' }) => new Date(t).toLocaleDateString('en-US', o);
const num = n => Math.round(n).toLocaleString('en-US');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const setText = s => `${L.fmt(L.convert(s.w, s.u ?? unit(), unit()))} × ${s.r}`;

// ---------- navigation ----------
const ui = { tab: 'train', open: null, ex: null, range: 0 };
const TABS = { train: 'Train', progress: 'Progress', history: 'History', settings: 'Settings' };
function go(tab, open = null) { ui.tab = tab; ui.open = open; render(); scrollTo(0, 0); }
function render() {
  $('tabs').replaceChildren(...Object.entries(TABS).map(([k, v]) =>
    h('button', { className: ui.tab === k ? 'on' : '', 'aria-current': ui.tab === k ? 'page' : null, onclick: () => go(k) }, v)));
  view.className = ui.tab === 'progress' ? 'wide' : '';
  view.replaceChildren(...[{ train, progress, history, settings }[ui.tab]()].flat(9).filter(Boolean));
}

// ---------- train ----------
function train() {
  if (state.active) return sessionEditor(state.active, true);
  const next = L.nextDay(state), done = L.finished(state), last = done.at(-1);
  const dayCard = (d, primary) => h('section', { className: 'card' },
    h('h3', {}, d.name),
    h('ol', { className: 'list' }, d.exercises.map(x => h('li', {}, nameOf(x.ex), h('span', { className: 'sub' }, `  ${x.sets} × ${x.min}–${x.max}`)))),
    h('button', { className: 'big ' + (primary ? 'primary' : ''), disabled: !d.exercises.length, onclick: () => begin(d) }, `Start ${d.name}`));
  const unsaved = done.filter(s => s.startedAt > meta.backupAt).length;
  return [
    h('h1', {}, 'Train'),
    protection(unsaved),
    last && h('p', { className: 'sub' }, `Last workout: ${last.dayName}, ${date(last.startedAt)}`),
    next ? [h('h2', {}, 'Up next'), dayCard(next, true)] : h('p', {}, 'Add a day to your routine in Settings.'),
    state.routine.days.length > 1 && [h('h2', {}, 'Other days'), state.routine.days.filter(d => d !== next).map(d => dayCard(d))],
  ];
}
// Browser storage can be wiped, so keeping a synced copy is part of first-time setup.
function protection(unsaved) {
  if (sync) return meta.syncError
    ? h('div', { className: 'note' }, h('b', {}, 'Your latest workouts are not synced'), h('p', { className: 'sub' }, meta.syncError),
        h('div', { className: 'row' }, h('button', { className: 'primary', onclick: () => runSync(true) }, 'Try again'), h('button', { onclick: () => go('settings') }, 'Sync settings')))
    : meta.syncAt > 0 && h('p', { className: 'sub' }, `✓ Synced ${new Date(meta.syncAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`);
  if (!meta.later) return h('section', { className: 'card' }, h('h3', {}, 'Protect your progress'),
    h('p', { className: 'sub' }, 'Clearing browser data or deleting the app erases workouts saved only on this device. Connect a private GitHub repository to keep a copy and see it on your laptop.'),
    syncForm(), h('button', { style: { marginTop: '8px' }, onclick: () => { meta.later = true; saveMeta(); render(); } }, 'Set up later'));
  return h('div', { className: 'note' }, h('b', {}, 'Progress is saved only on this device'),
    unsaved > 0 && h('p', { className: 'sub' }, `${plural(unsaved, 'workout')} not backed up.`),
    h('div', { className: 'row', style: { marginTop: '8px' } }, h('button', { className: 'primary', onclick: () => go('settings') }, 'Set up sync'), unsaved > 0 && h('button', { onclick: backup }, 'Back up')));
}
function syncForm() {
  const owner = location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : '';
  const repo = h('input', { value: owner && `${owner}/gym-tracker-data`, placeholder: 'your-name/gym-tracker-data', autocapitalize: 'off', autocomplete: 'off', spellcheck: false });
  const token = h('input', { type: 'password', placeholder: 'github_pat_…', autocomplete: 'off' });
  const create = 'https://github.com/settings/personal-access-tokens/new?name=Gym+Tracker&description=Sync+workouts&contents=write';
  return h('div', {}, h('label', {}, 'Private repository', repo),
    h('ol', { className: 'list sub' },
      h('li', {}, h('a', { href: create, target: '_blank', rel: 'noopener noreferrer' }, 'Create an access token on GitHub')),
      h('li', {}, 'Repository access: Only select repositories, then pick the one above.'),
      h('li', {}, 'Permissions: Contents, Read and write. Choose the longest expiration you are comfortable with.'),
      h('li', {}, 'Copy the token and paste it here. It is stored only on this device.')),
    h('label', {}, 'Access token', token),
    h('button', { className: 'primary', style: { marginTop: '12px' }, onclick: async e => {
      const c = { repo: repo.value.trim(), token: token.value.trim() }, b = e.currentTarget;
      if (!c.repo || !c.token) return toast('Enter the repository and the token.');
      b.disabled = true; await connect(c); b.disabled = false;
    } }, 'Connect'));
}
function begin(day) { state.active = L.startSession(state, day); save(); primeSound(); go('train'); }

// Used both for the workout in progress and for editing a past one.
function sessionEditor(s, live) {
  const touch = () => { s.updatedAt = Date.now(); save(); if (!live) queueSync(); };
  const past = { ...state, sessions: Object.fromEntries(Object.entries(state.sessions).filter(([, x]) => x.startedAt < s.startedAt)) };
  const exerciseCard = entry => {
    const last = L.exerciseHistory(past, entry.ex).at(-1);
    const tip = L.suggestion(last, entry.target, unit());
    const rows = h('div');
    const draw = () => rows.replaceChildren(...entry.sets.map((set, i) => {
      const wIn = h('input', { inputMode: 'decimal', autocomplete: 'off', ariaLabel: `${nameOf(entry.ex)}, set ${i + 1} weight in ${unit()}`,
        value: set.w == null ? '' : String(L.round1(L.convert(set.w, set.u, unit()))), placeholder: '–' });
      const rIn = h('input', { inputMode: 'numeric', autocomplete: 'off', ariaLabel: `${nameOf(entry.ex)}, set ${i + 1} reps`,
        value: set.r ?? '', placeholder: last?.sets[i] ? String(last.sets[i].r) : '–' });
      const check = h('button', { className: 'check' + (set.done ? ' on' : ''), ariaLabel: `Set ${i + 1} done`, 'aria-pressed': String(set.done) }, '✓');
      const setDone = v => { set.done = v; check.classList.toggle('on', v); check.setAttribute('aria-pressed', String(v)); };
      for (const el of [wIn, rIn]) el.addEventListener('focus', () => el.select());
      wIn.oninput = () => { set.w = L.parseNum(wIn.value); set.u = unit(); wIn.classList.toggle('bad', !!wIn.value && set.w == null); if (set.w == null) setDone(false); touch(); };
      rIn.oninput = () => { set.r = L.parseReps(rIn.value); rIn.classList.toggle('bad', !!rIn.value && set.r == null); if (set.r == null) setDone(false); touch(); };
      // First weight typed fills the later sets that are still empty.
      wIn.onchange = () => {
        if (set.w == null) return;
        let changed = false;
        entry.sets.slice(i + 1).forEach(n => { if (n.w == null) { n.w = set.w; n.u = set.u; changed = true; } });
        if (changed) { touch(); [...rows.querySelectorAll('.set')].slice(i + 1).forEach((r, k) => { const el = r.querySelector('input'); if (!el.value) el.value = String(L.round1(L.convert(entry.sets[i + 1 + k].w, entry.sets[i + 1 + k].u, unit()))); }); }
      };
      check.onclick = () => {
        if (!set.done && set.w == null) return wIn.focus();
        if (!set.done && set.r == null) return rIn.focus();
        setDone(!set.done); touch();
        if (set.done) { document.activeElement?.blur(); startRest(); }
      };
      return h('div', { className: 'set' }, h('span', { className: 'n' }, i + 1), wIn, rIn, live ? check : h('span'));
    }));
    draw();
    return h('section', { className: 'card' },
      h('h3', {}, nameOf(entry.ex)),
      h('p', { className: 'sub' }, `${entry.target.sets} sets of ${entry.target.min}–${entry.target.max}`, last && ` · Last: ${last.sets.map(x => `${L.fmt(x.w)} × ${x.r}`).join(', ')}`),
      live && h('p', { className: 'hint ' + tip.kind }, tip.kind === 'up' ? '↑ ' : '', tip.text),
      h('div', { className: 'set head' }, h('span', { className: 'n' }, 'Set'), h('span', { className: 'n' }, `Weight (${unit()})`), h('span', { className: 'n' }, 'Reps'), h('span')),
      rows,
      h('div', { className: 'row', style: { marginTop: '10px' } },
        h('button', { onclick: () => { const p = entry.sets.at(-1); entry.sets.push({ w: p?.w ?? null, u: p?.u ?? unit(), r: null, done: false }); touch(); draw(); } }, '+ Set'),
        h('button', { onclick: () => { if (entry.sets.length > 1) { entry.sets.pop(); touch(); draw(); } } }, '− Set')));
  };
  return [
    !live && h('button', { onclick: () => go('history') }, '‹ History'),
    h('h1', {}, s.dayName),
    h('p', { className: 'sub' }, live ? 'Every set is saved as you type.' : date(s.startedAt, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })),
    s.entries.map(exerciseCard),
    live
      ? [h('button', { className: 'primary big', onclick: finish }, 'Finish workout'),
         h('p'), h('button', { className: 'big danger', onclick: async () => { if (await ask('Discard this workout?', 'The sets you logged in it will be lost.', 'Discard', true)) { state.active = null; save(); stopRest(); render(); } } }, 'Discard')]
      : h('button', { className: 'big danger', onclick: async () => {
          if (!await ask('Delete this workout?', 'It will also disappear from your charts.', 'Delete', true)) return;
          state.sessions[s.id] = { id: s.id, deleted: true, updatedAt: Date.now() }; save(); queueSync(); go('history');
        } }, 'Delete workout'),
  ];
}
async function finish() {
  const s = state.active;
  const logged = s.entries.flatMap(e => e.sets).filter(L.isLogged).length;
  const total = s.entries.flatMap(e => e.sets).length;
  if (!logged) return toast('Log at least one set first.');
  if (logged < total && !await ask('Finish now?', `${total - logged} of ${total} sets have no reps. They will not be counted.`, 'Finish')) return;
  s.entries.forEach(e => e.sets.forEach(x => { x.done = L.isLogged(x); }));
  s.finishedAt = s.updatedAt = Date.now();
  state.sessions[s.id] = s; state.active = null;
  save(); stopRest(); queueSync();
  const prs = L.sessionPRs(state, s.id);
  toast(prs.length ? `New record: ${prs.map(nameOf).join(', ')}` : 'Workout saved.');
  go('history');
}

// ---------- rest timer ----------
let restEnd = 0, restTick = null, audio = null, lock = null;
function primeSound() { try { audio ??= new (window.AudioContext ?? window.webkitAudioContext)(); audio.resume(); } catch { /* no sound */ } }
function beep() {
  if (!audio) return;
  for (const t of [0, 0.25, 0.5]) {
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = 880; g.gain.value = 0.2; o.connect(g).connect(audio.destination);
    o.start(audio.currentTime + t); o.stop(audio.currentTime + t + 0.12);
  }
}
async function startRest() {
  if (!state.settings.rest) return;
  primeSound();
  restEnd = Date.now() + state.settings.rest * 1000;
  clearInterval(restTick); restTick = setInterval(drawRest, 250); drawRest();
  try { lock ??= await navigator.wakeLock?.request('screen'); lock?.addEventListener('release', () => { lock = null; }); } catch { /* optional */ }
}
let beeped = false;
function drawRest() {
  const left = Math.ceil((restEnd - Date.now()) / 1000), el = $('rest');
  if (left <= -60) return stopRest();
  if (left > 0) beeped = false;
  else if (!beeped) { beeped = true; if (left > -3) beep(); navigator.vibrate?.(300); }
  if (el.hidden) {
    el.hidden = false;
    el.replaceChildren(h('b', {}), h('button', { onclick: () => { restEnd = Math.max(restEnd, Date.now()) + 30000; drawRest(); } }, '+30 s'), h('button', { onclick: stopRest }, 'Skip'));
  }
  el.classList.toggle('over', left <= 0);
  el.firstChild.textContent = left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Go!';
}
function stopRest() { clearInterval(restTick); $('rest').hidden = true; lock?.release(); lock = null; }

// ---------- progress ----------
function progress() {
  const done = L.finished(state);
  if (!done.length) return [h('h1', {}, 'Progress'), h('section', { className: 'card' }, h('h3', {}, 'Nothing to chart yet'), h('p', { className: 'sub' }, 'Finish your first workout and your progress will show up here.'))];
  const ids = [...new Set([...state.routine.days.flatMap(d => d.exercises.map(e => e.ex)), ...done.flatMap(s => s.entries.map(e => e.ex))])];
  const full = Object.fromEntries(ids.map(i => [i, L.exerciseHistory(state, i)]));
  const withData = ids.filter(i => full[i].length);
  if (!withData.includes(ui.ex)) ui.ex = withData[0];
  const weeks = L.perWeek(state);
  const hist = (full[ui.ex] ?? []).filter(x => x.t >= L.since(ui.range));
  const rec = L.records(hist), first = hist[0], last = hist.at(-1), u = unit();
  const tile = (l, v, d, pos) => h('div', { className: 'tile' }, h('div', { className: 'l' }, l), h('div', { className: 'v' }, v), h('div', { className: 'd' + (pos ? ' pos' : '') }, d));
  const change = hist.length > 1 ? ((last.e1rm - first.e1rm) / first.e1rm) * 100 : null;
  const times = hist.map(x => x.t), nSets = Math.min(3, Math.max(0, ...hist.map(x => x.sets.length)));
  return [
    h('h1', {}, 'Progress'),
    withData.length > 0 && [
      h('div', { className: 'row nowrap', style: { marginBottom: '12px' } },
        h('select', { className: 'grow', ariaLabel: 'Exercise', onchange: e => { ui.ex = e.target.value; render(); } }, withData.map(i => h('option', { value: i, selected: i === ui.ex }, nameOf(i)))),
        h('select', { ariaLabel: 'Date range', style: { width: '130px' }, onchange: e => { ui.range = +e.target.value; render(); } },
          [[0, 'All time'], [30, '30 days'], [90, '90 days'], [365, '1 year']].map(([v, t]) => h('option', { value: v, selected: v === ui.range }, t)))),
      !hist.length ? h('section', { className: 'card' }, h('p', {}, 'No sets logged in this period.')) : [
        h('div', { className: 'tiles' },
          tile('Heaviest set', `${L.fmt(rec.weight.w)} ${u}`, `${plural(rec.weight.r, 'rep')}, ${date(rec.weight.t, { month: 'short', day: 'numeric' })}`),
          tile('Best est. 1RM', `${L.fmt(rec.e1rm.e)} ${u}`, `${L.fmt(rec.e1rm.w)} × ${rec.e1rm.r}`),
          tile('Strength change', change == null ? '–' : `${change > 0 ? '+' : ''}${L.fmt(change)}%`, change == null ? 'Needs 2 workouts' : 'Est. 1RM, first to latest', change > 0),
          tile('Workouts', String(hist.length), `Latest ${date(last.t, { month: 'short', day: 'numeric' })}`)),
        h('div', { className: 'charts' },
          chart({ title: 'Top weight', sub: 'Heaviest set of each workout', times, unit: u, fmt: L.fmt, series: [{ name: 'Top weight', values: hist.map(x => x.top) }] }),
          chart({ title: 'Reps per set', times, fmt: L.fmt, integer: true, series: Array.from({ length: nSets }, (_, i) => ({ name: `Set ${i + 1}`, values: hist.map(x => x.sets[i]?.r ?? null) })) }),
          chart({ title: 'Estimated 1RM', sub: 'Combines weight and reps into one strength number', times, unit: u, fmt: L.fmt, series: [{ name: 'Est. 1RM', values: hist.map(x => x.e1rm) }] }),
          chart({ title: 'Volume', sub: 'Weight × reps, all sets', type: 'bar', times, unit: u, fmt: num, series: [{ name: 'Volume', values: hist.map(x => x.volume) }] })),
      ]],
    h('h2', {}, 'All exercises'),
    h('div', { className: 'charts' },
      chart({ title: 'Workouts per week', sub: 'Last 12 weeks', type: 'bar', integer: true, times: weeks.map(w => w.t), xLabel: t => `Week of ${date(t, { month: 'short', day: 'numeric' })}`, series: [{ name: 'Workouts', values: weeks.map(w => w.n) }] }),
      h('section', { className: 'card' }, h('h3', {}, 'Personal records'), h('div', { className: 'scroll' }, h('table', {},
        h('thead', {}, h('tr', {}, ['Exercise', `Heaviest (${u})`, `Est. 1RM (${u})`].map(t => h('th', {}, t)))),
        h('tbody', {}, withData.map(i => { const r = L.records(full[i]); return h('tr', {}, h('td', {}, nameOf(i)), h('td', {}, `${L.fmt(r.weight.w)} × ${r.weight.r}`), h('td', {}, L.fmt(r.e1rm.e))); })))))),
  ];
}

// ---------- history ----------
function history() {
  if (ui.open && state.sessions[ui.open]?.entries) return sessionEditor(state.sessions[ui.open], false);
  const all = L.finished(state).reverse();
  return [h('h1', {}, 'History'),
    !all.length && h('section', { className: 'card' }, h('p', { className: 'sub' }, 'Your finished workouts will be listed here.')),
    all.map(s => {
      const prs = L.sessionPRs(state, s.id);
      return h('button', { className: 'item', onclick: () => go('history', s.id) },
        h('div', { className: 'row between' }, h('b', {}, s.dayName), h('span', { className: 'sub' }, date(s.startedAt))),
        s.entries.filter(e => e.sets.some(L.isLogged)).map(e => h('div', { className: 'sub' }, `${nameOf(e.ex)}: ${e.sets.filter(L.isLogged).map(setText).join(', ')}`)),
        prs.length > 0 && h('div', { className: 'pr' }, `★ New record: ${prs.map(nameOf).join(', ')}`));
    })];
}

// ---------- settings ----------
function settings() {
  if (ui.open === 'routine') return routineEditor();
  const change = patch => { Object.assign(state.settings, patch, { updatedAt: Date.now() }); save(); queueSync(); render(); };
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: () => restore(file) });
  return [h('h1', {}, 'Settings'),
    h('section', { className: 'card' }, h('h3', {}, 'Units'),
      h('div', { className: 'seg', style: { marginTop: '10px' } }, [['lb', 'Pounds (lb)'], ['kg', 'Kilograms (kg)']].map(([k, t]) => h('button', { className: unit() === k ? 'on' : '', 'aria-pressed': String(unit() === k), onclick: () => change({ unit: k }) }, t))),
      h('p', { className: 'sub' }, 'Past workouts are converted automatically.')),
    h('section', { className: 'card' }, h('label', {}, 'Rest timer', h('select', { onchange: e => change({ rest: +e.target.value }) },
      [[0, 'Off'], [60, '1:00'], [90, '1:30'], [120, '2:00'], [150, '2:30'], [180, '3:00'], [240, '4:00']].map(([v, t]) => h('option', { value: v, selected: v === state.settings.rest }, t)))),
      h('p', { className: 'sub' }, 'Sounds only while the app is open on screen.')),
    h('section', { className: 'card' }, h('h3', {}, 'Routine'), h('p', { className: 'sub' }, state.routine.days.map(d => d.name).join(' · ')), h('button', { onclick: () => go('settings', 'routine') }, 'Edit routine')),
    h('section', { className: 'card' }, h('h3', {}, 'Backup'),
      h('p', { className: 'sub' }, 'Workouts are stored on this device. Deleting the app deletes them.'),
      h('div', { className: 'row' }, h('button', { onclick: backup }, 'Back up'), h('button', { onclick: () => file.click() }, 'Restore'), h('button', { onclick: () => share('gym-workouts.csv', 'text/csv', L.toCSV(state)) }, 'Export CSV'), file)),
    h('section', { className: 'card' }, h('h3', {}, 'Sync between devices'),
      sync ? [h('p', { className: 'sub' }, `Connected to ${sync.repo}. ${meta.syncAt ? 'Last sync ' + new Date(meta.syncAt).toLocaleString('en-US') : 'Not synced yet'}.`),
        meta.syncError && h('p', { className: 'sub' }, meta.syncError),
        h('div', { className: 'row' }, h('button', { className: 'primary', onclick: () => runSync(true) }, 'Sync now'),
          h('button', { className: 'danger', onclick: async () => { if (await ask('Disconnect sync?', 'Your workouts stay on this device.', 'Disconnect')) { sync = null; localStorage.removeItem(SYNC); render(); } } }, 'Disconnect'))]
        : [h('p', { className: 'sub' }, 'Keeps a copy safe in a private GitHub repository and shows the same data on your phone and laptop.'), syncForm()]),
  ];
}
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
  if (await share(`gym-backup-${new Date().toISOString().slice(0, 10)}.json`, 'application/json', JSON.stringify(L.shared(state)))) { meta.backupAt = Date.now(); saveMeta(); render(); }
}
async function restore(input) {
  const f = input.files[0]; input.value = '';
  if (!f) return;
  try {
    const before = L.finished(state).length;
    state = L.merge(state, { ...L.clean(JSON.parse(await f.text())), active: null });
    save(); queueSync(); render();
    toast(`Backup restored. ${plural(L.finished(state).length - before, 'workout')} added.`);
  } catch (e) { toast(e instanceof SyntaxError ? 'That file is not a valid backup.' : e.message); }
}

function routineEditor() {
  const r = state.routine;
  const touch = redraw => { state.routine = { ...r, updatedAt: Date.now() }; save(); queueSync(); if (redraw) render(); };
  const move = (a, i, d) => { [a[i], a[i + d]] = [a[i + d], a[i]]; touch(true); };
  const numberField = (x, k, label) => h('label', {}, label, h('input', { inputMode: 'numeric', value: x[k], onchange: e => {
    const n = L.parseReps(e.target.value);
    if (n == null || (k === 'sets' && n > 20)) { e.target.value = x[k]; return toast('Enter a whole number.'); }
    x[k] = n;
    if (k === 'min' && x.max < n) x.max = n;
    if (k === 'max' && x.min > n) x.min = n;
    touch(true);
  } }));
  return [h('button', { onclick: () => go('settings') }, '‹ Settings'), h('h1', {}, 'Edit routine'),
    r.days.map((d, di) => {
      const add = h('input', { placeholder: 'New exercise', ariaLabel: `Add exercise to ${d.name}`, maxLength: 80, list: 'names' });
      return h('section', { className: 'card' },
        h('div', { className: 'row nowrap' }, h('input', { className: 'grow', ariaLabel: 'Day name', value: d.name, maxLength: 80, onchange: e => { d.name = e.target.value.trim() || d.name; touch(true); } }),
          h('button', { className: 'danger', onclick: async () => { if (await ask(`Remove ${d.name}?`, 'Past workouts are kept.', 'Remove', true)) { r.days.splice(di, 1); touch(true); } } }, 'Remove')),
        d.exercises.map((x, i) => h('div', { style: { borderTop: '1px solid var(--grid)', marginTop: '14px', paddingTop: '14px' } },
          h('input', { ariaLabel: 'Exercise name', value: nameOf(x.ex), maxLength: 80, onchange: e => { const v = e.target.value.trim(); if (v) r.names[x.ex] = v; touch(true); } }),
          h('div', { className: 'three' }, numberField(x, 'sets', 'Sets'), numberField(x, 'min', 'Min reps'), numberField(x, 'max', 'Max reps')),
          h('div', { className: 'row' },
            h('button', { className: 'icon', ariaLabel: 'Move up', disabled: i === 0, onclick: () => move(d.exercises, i, -1) }, '↑'),
            h('button', { className: 'icon', ariaLabel: 'Move down', disabled: i === d.exercises.length - 1, onclick: () => move(d.exercises, i, 1) }, '↓'),
            h('button', { className: 'danger', onclick: () => { d.exercises.splice(i, 1); touch(true); } }, 'Remove')))),
        h('div', { className: 'row nowrap', style: { marginTop: '16px' } }, add, h('button', { onclick: () => {
          const v = add.value.trim();
          if (!v) return add.focus();
          // Same name = same exercise, so its history continues.
          const id = Object.keys(r.names).find(k => r.names[k].toLowerCase() === v.toLowerCase()) ?? L.newId();
          if (d.exercises.some(e => e.ex === id)) return toast('That exercise is already in this day.');
          r.names[id] ??= v; d.exercises.push({ ex: id, sets: 2, min: 8, max: 10 }); touch(true);
        } }, 'Add')));
    }),
    h('datalist', { id: 'names' }, Object.values(r.names).map(n => h('option', { value: n }))),
    h('button', { className: 'big', onclick: () => { r.days.push({ id: L.newId(), name: `Day ${r.days.length + 1}`, exercises: [] }); touch(true); } }, '+ Add day')];
}

// ---------- sync ----------
let syncTimer, syncing = false;
function queueSync() { if (sync) { clearTimeout(syncTimer); syncTimer = setTimeout(() => runSync(false), 1500); } }
const syncMessage = e => (e instanceof TypeError ? 'Could not reach GitHub. Check your connection.' : e.message);
async function connect(config) {
  try { state = await syncOnce(() => state, config); } catch (e) { return toast(syncMessage(e)); }
  sync = config; localStorage.setItem(SYNC, JSON.stringify(sync));
  meta.syncAt = Date.now(); meta.syncError = ''; saveMeta(); save(); render(); toast('Connected and synced.');
}
async function runSync(manual) {
  if (!sync || syncing) return;
  if (!navigator.onLine) return manual && toast('You are offline. It will sync later.');
  syncing = true;
  try {
    const before = JSON.stringify(L.shared(state));
    state = await syncOnce(() => state, sync);
    const hadError = !!meta.syncError;
    meta.syncAt = Date.now(); meta.syncError = ''; saveMeta(); save();
    // Redraw only when something arrived and nobody is typing.
    if (manual || hadError || (before !== JSON.stringify(L.shared(state)) && !ui.open && !state.active)) render();
    if (manual) toast('Synced.');
  } catch (e) {
    meta.syncError = syncMessage(e); saveMeta();
    if (manual) toast(meta.syncError);
    if (ui.tab === 'train' && !state.active) render();
  }
  finally { syncing = false; }
}
addEventListener('online', () => runSync(false));
document.addEventListener('visibilitychange', () => { if (!document.hidden) runSync(false); });

// ---------- start ----------
render();
runSync(false);
navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
