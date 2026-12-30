// Optional rest countdown, off by default. Sound only works while the app is on screen.
import { store } from './store.js';
import { h } from './dom.js';
let end = 0, total = 0, tick = null, audio = null, lock = null, beeped = false;
const bar = () => document.getElementById('rest');

export function primeSound() { try { audio ??= new (window.AudioContext ?? window.webkitAudioContext)(); audio.resume(); } catch { /* no sound */ } }
function beep() {
  if (!audio) return;
  for (const t of [0, 0.25, 0.5]) {
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = 880; g.gain.value = 0.2; o.connect(g).connect(audio.destination);
    o.start(audio.currentTime + t); o.stop(audio.currentTime + t + 0.12);
  }
}
export async function startRest(seconds) {
  if (!store.state.settings.timer) return;
  primeSound();
  total = (seconds || store.state.settings.timer) * 1000; end = Date.now() + total;
  clearInterval(tick); tick = setInterval(draw, 250); draw();
  try { lock ??= await navigator.wakeLock?.request('screen'); lock?.addEventListener('release', () => { lock = null; }); } catch { /* optional */ }
}
export function stopRest() { clearInterval(tick); bar().hidden = true; document.body.classList.remove('resting'); lock?.release(); lock = null; }
function draw() {
  const ms = end - Date.now(), left = Math.ceil(ms / 1000), el = bar();
  if (left <= -60) return stopRest();
  if (left > 0) beeped = false;
  else if (!beeped) { beeped = true; if (left > -3) beep(); navigator.vibrate?.(300); }
  if (el.hidden) {
    el.hidden = false; document.body.classList.add('resting');
    el.replaceChildren(h('i', {}), h('span', {}, 'Rest'), h('b', {}),
      h('button', { onclick: () => { end = Math.max(end, Date.now()) + 30000; total = Math.max(total, end - Date.now()); draw(); } }, '+30 s'), h('button', { onclick: stopRest }, 'Skip'));
  }
  el.classList.toggle('over', left <= 0);
  el.children[0].style.transform = `scaleX(${Math.max(0, Math.min(1, ms / total))})`;
  el.children[1].textContent = left > 0 ? 'Rest' : 'Next set';
  el.children[2].textContent = left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Go!';
}
