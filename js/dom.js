// Element builder. Text always goes through text nodes, never innerHTML.
const SVG = new Set(['svg', 'g', 'path', 'line', 'circle', 'rect', 'text']);
export function h(tag, props = {}, ...kids) {
  const svg = SVG.has(tag);
  const el = svg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') Object.assign(el.style, v);
    else if (!svg && k in el && k !== 'list' && typeof v !== 'object') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat(9).filter(k => k != null && k !== false));
  return el;
}

const ICONS = {
  train: 'M4 9v6M7 6v12M17 6v12M20 9v6M7 12h10', progress: 'M4 19h16M5 15l4-5 4 3 6-8',
  history: 'M12 7v5l3 2M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4 9M4 4.5V9h4.5', settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  next: 'M9 5l7 7-7 7', back: 'M15 5l-7 7 7 7', check: 'M5 12.5l4.5 4.5L19 7.5', up: 'M12 19V5M6 11l6-6 6 6', down: 'M12 5v14M6 13l6 6 6-6',
  star: 'M12 4l2.4 5 5.6.7-4.1 3.8 1.1 5.5-5-2.8-5 2.8 1.1-5.5L4 9.700l5.600-.7z', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14',
};
export const icon = name => h('svg', { viewBox: '0 0 24 24', class: `i i-${name}`, 'aria-hidden': 'true' }, h('path', { d: ICONS[name] }));
