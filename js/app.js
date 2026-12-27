// Navigation. Each screen is a function that returns elements.
import { h, icon } from './dom.js';
import { store, nav, runSync } from './store.js';
import { train } from './train.js';
import { progress, wide } from './progress.js';
import { history as historyScreen } from './history.js';
import { settings } from './settings.js';

const SCREENS = { train: ['Train', train], progress: ['Progress', progress], history: ['History', historyScreen], settings: ['Settings', settings] };
const view = document.getElementById('view'), tabs = document.getElementById('tabs');
const route = () => { const p = location.hash.slice(1).split('/').map(decodeURIComponent); return SCREENS[p[0]] ? p : ['train']; };

nav.render = () => {
  const [tab, ...rest] = route();
  tabs.replaceChildren(...Object.entries(SCREENS).map(([k, [name]]) =>
    h('button', { className: tab === k ? 'on' : '', 'aria-current': tab === k ? 'page' : null, onclick: () => nav.go(k) }, icon(k), name,
      k === 'train' && store.state.active && h('i', { className: 'livedot', ariaLabel: 'Workout in progress', role: 'img' }))));
  view.className = tab;
  view.replaceChildren(...[SCREENS[tab][1](rest)].flat(9).filter(Boolean));
};
// Real history entries, so swiping back on the phone works. Scroll is kept per entry.
history.scrollRestoration = 'manual';
nav.go = path => {
  // On a laptop the exercise list and its charts share one screen: stay in place.
  const stay = wide.matches && path.startsWith('progress/') && route()[0] === 'progress' ? scrollY : 0;
  history.replaceState({ y: scrollY }, '');
  if (location.hash.slice(1) !== path) history.pushState({ y: 0 }, '', '#' + path);
  if (!path.startsWith('history/')) store.justFinished = null;
  nav.render(); scrollTo(0, stay);
};
addEventListener('popstate', e => { nav.render(); scrollTo(0, e.state?.y ?? 0); });
nav.idle = () => !store.state.active && !['INPUT', 'SELECT'].includes(document.activeElement?.tagName) && !location.hash.includes('/');
wide.addEventListener('change', () => nav.render());

nav.render();
runSync(false);
navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
