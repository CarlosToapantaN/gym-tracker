// App state, saving, sync and the small helpers every screen uses.
import * as L from './logic.js';
import { h } from './dom.js';
import { syncOnce } from './sync.js';

const KEY = 'gym-tracker', SYNC = 'gym-tracker-sync', META = 'gym-tracker-meta';
const $ = id => document.getElementById(id);
function read(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
function load() {
  const raw = localStorage.getItem(KEY);
  if (!raw) return L.defaultState();
  try {
    const old = JSON.parse(raw), state = L.clean(old);
    if ((old.routine.rev ?? 1) < L.ROUTINE_REV) { // the plan is about to be replaced: keep the data as it was
      localStorage.setItem(`${KEY}-before-rev${L.ROUTINE_REV}`, raw);
      localStorage.setItem(KEY, JSON.stringify(state));
    }
    return state;
  } catch {
    localStorage.setItem(KEY + '-damaged', raw); // never overwrite unreadable data silently
    return L.defaultState();
  }
}
export const store = { state: load(), sync: read(SYNC, null), meta: read(META, { backupAt: 0, syncAt: 0 }) };
// Filled in by app.js, so screens can navigate without importing it.
export const nav = { render() {}, go() {}, idle: () => true };

export function save() {
  try { localStorage.setItem(KEY, JSON.stringify(store.state)); }
  catch { toast('Could not save. The device storage may be full.'); }
}
export const saveMeta = () => localStorage.setItem(META, JSON.stringify(store.meta));
addEventListener('storage', e => { if (e.key === KEY) { store.state = load(); nav.render(); } });

// ---------- helpers ----------
let toastTimer;
export function toast(msg) {
  $('toast').textContent = msg; $('toast').classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('on'), 3500);
}
export function ask(title, text, yes, danger) {
  return new Promise(done => {
    const d = $('dlg');
    const answer = v => { done(v); d.close(); }; // the close event can arrive late, so answer first
    d.replaceChildren(h('h3', {}, title), h('p', { className: 'sub' }, text), h('div', { className: 'actions' },
      h('button', { onclick: () => answer(false) }, 'Cancel'),
      h('button', { className: danger ? 'danger' : 'primary', onclick: () => answer(true) }, yes)));
    d.oncancel = () => done(false);
    d.showModal();
  });
}
export const unit = () => store.state.settings.unit;
export const nameOf = id => store.state.routine.names[id] ?? 'Exercise';
export const date = (t, o = { weekday: 'short', month: 'short', day: 'numeric' }) => new Date(t).toLocaleDateString('en-US', o);
export const num = n => Math.round(n).toLocaleString('en-US');
export const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const unitOf = ex => L.exerciseUnit(store.state, ex);
export const setText = s => `${L.fmt(s.w)} ${s.u} × ${s.r}`; // always as it was logged

// ---------- sync ----------
let syncTimer, syncing = false;
const explain = e => (e instanceof TypeError ? 'Could not reach GitHub. Check your connection.' : e.message);
export function queueSync() { if (store.sync) { clearTimeout(syncTimer); syncTimer = setTimeout(() => runSync(false), 1500); } }
export async function connect(config) {
  try { store.state = await syncOnce(() => store.state, config); } catch (e) { toast(explain(e)); return false; }
  store.sync = config; localStorage.setItem(SYNC, JSON.stringify(config));
  Object.assign(store.meta, { syncAt: Date.now(), syncError: '' }); saveMeta(); save(); toast('Connected and synced.');
  return true;
}
export function disconnect() { store.sync = null; store.meta.syncError = ''; saveMeta(); localStorage.removeItem(SYNC); }
export async function runSync(manual) {
  if (!store.sync || syncing) return;
  if (!navigator.onLine) return manual && toast('You are offline. It will sync later.');
  syncing = true;
  try {
    const before = JSON.stringify(L.shared(store.state)), hadError = !!store.meta.syncError;
    store.state = await syncOnce(() => store.state, store.sync);
    Object.assign(store.meta, { syncAt: Date.now(), syncError: '' }); saveMeta(); save();
    // Redraw only when something arrived and nobody is typing.
    if (manual || (nav.idle() && (hadError || before !== JSON.stringify(L.shared(store.state))))) nav.render();
    if (manual) toast('Synced.');
  } catch (e) {
    store.meta.syncError = explain(e); saveMeta();
    if (manual) toast(store.meta.syncError);
    if (manual || nav.idle()) nav.render();
  } finally { syncing = false; }
}
addEventListener('online', () => runSync(false));
document.addEventListener('visibilitychange', () => { if (!document.hidden) runSync(false); });
