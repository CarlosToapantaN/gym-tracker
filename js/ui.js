// Small building blocks shared by several screens.
import * as L from './logic.js';
import { h, icon } from './dom.js';

export const tile = (label, value, detail) => h('div', { className: 'tile' }, h('small', {}, label), h('b', {}, value), detail && h('small', {}, detail));
export const delta = (v, text) => h('span', { className: 'delta' + (v > 0.05 ? ' pos' : v < -0.05 ? ' neg' : '') }, text);

// Number field with − and + buttons. `from` is where the first tap starts when the field is empty.
export function stepper(label, value, step, parse, onchange, { min = 0, digits = 1, from = null, placeholder = '0', extra = null } = {}) {
  const show = v => String(+v.toFixed(digits));
  const input = h('input', { inputMode: Number.isInteger(step) ? 'numeric' : 'decimal', autocomplete: 'off', ariaLabel: label, value: value == null ? '' : show(value), placeholder });
  const set = v => { input.value = v == null ? '' : show(v); input.classList.remove('bad'); onchange(v); };
  const bump = dir => {
    const now = parse(input.value);
    if (now == null && from != null) return set(from);
    const v = now ?? 0, s = typeof step === 'function' ? step(dir < 0 ? v - 0.1 : v) : step;
    set(Math.max(min, +(v + dir * s).toFixed(digits)));
  };
  const bad = () => !!input.value.trim() && parse(input.value) == null;
  input.onfocus = () => input.select();
  input.oninput = () => { input.classList.toggle('bad', bad()); onchange(parse(input.value)); };
  return { set, bad, el: h('div', { className: 'stepper' }, h('div', { className: 'steplabel' }, h('span', {}, label), extra),
    h('div', {}, h('button', { ariaLabel: `Less ${label.toLowerCase()}`, onclick: () => bump(-1) }, icon('minus')), input, h('button', { ariaLabel: `More ${label.toLowerCase()}`, onclick: () => bump(1) }, icon('plus')))) };
}
