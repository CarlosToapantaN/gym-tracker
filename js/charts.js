import { h } from './dom.js';
const M = { l: 44, r: 16, t: 22, b: 24 };
const shortDate = t => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const fullDate = t => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

export function ticks(lo, hi, n = 4) {
  if (lo === hi) { const p = Math.max(1, Math.abs(lo) * 0.1); lo = Math.max(0, lo - p); hi += p; }
  const raw = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(s => s >= raw * 0.999);
  const out = [];
  for (let v = Math.floor(lo / step + 1e-9) * step; ; v += step) { out.push(+v.toFixed(6)); if (v >= hi - 1e-9) return out; }
}

/* opts: { title, type:'line'|'bar', series:[{name, values}], times:[ms], fmt, unit, integer, xLabel, endLabel }
   Several series share one axis; values may contain null. */
export function chart(opts) {
  const { title, sub, type = 'line', series, times, fmt = String, unit = '' } = opts;
  const u = unit ? ' ' + unit : '', H = opts.height ?? 200;
  const xLabel = opts.xLabel ?? fullDate;
  const plot = h('div', { className: 'plot', style: { height: H + 'px' }, tabIndex: 0, role: 'group', ariaLabel: `${title}. Use the arrow keys to read values.` });
  const tip = h('div', { className: 'tip', hidden: true });
  const wrap = h('div', { className: 'plotwrap' }, plot, tip);
  let show = () => {}, active = -1;

  function draw(W) {
    const all = series.flatMap(s => s.values).filter(v => v != null);
    let yt = ticks(type === 'bar' ? 0 : Math.min(...all), Math.max(...all, type === 'bar' ? 1 : -Infinity));
    if (opts.integer) yt = [...new Set(yt.map(Math.round))];
    const y0 = yt[0], y1 = yt.at(-1), iw = W - M.l - M.r, ih = H - M.t - M.b, n = times.length;
    const y = v => M.t + ih - ((v - y0) / (y1 - y0)) * ih;
    const span = times[n - 1] - times[0];
    const band = iw / n;
    const x = i => type === 'bar' ? M.l + band * (i + 0.5) : span ? M.l + 6 + ((times[i] - times[0]) / span) * (iw - 12) : M.l + iw / 2;
    const svg = h('svg', { width: W, height: H, 'aria-hidden': 'true' });
    for (const t of yt) svg.append(
      h('line', { x1: M.l, x2: W - M.r, y1: y(t), y2: y(t), class: t === y0 ? 'axis' : 'grid' }),
      h('text', { x: M.l - 8, y: y(t) + 4, 'text-anchor': 'end' }, t >= 10000 ? fmt(t / 1000) + 'K' : (opts.tickFmt ?? fmt)(t)));
    // Date labels, dropping any that would collide.
    let lastX = -Infinity;
    const idx = [...new Set([0, 1, 2, 3].map(k => Math.round((k * (n - 1)) / 3)))];
    const endX = x(n - 1);
    for (const i of idx) {
      const px = x(i), isEnd = i === n - 1;
      if (px - lastX < 58 || (!isEnd && endX - px < 58)) continue;
      lastX = px;
      const anchor = px > W - M.r - 26 ? 'end' : px < M.l + 20 ? 'start' : 'middle';
      svg.append(h('text', { x: anchor === 'end' ? W - 2 : px, y: H - 6, 'text-anchor': anchor }, shortDate(times[i])));
    }
    const cross = h('line', { y1: M.t, y2: M.t + ih, class: 'cross', visibility: 'hidden' });
    const bars = [];
    if (type === 'bar') {
      const bw = Math.min(24, Math.max(2, band - 2));
      series[0].values.forEach((v, i) => {
        const top = y(v), hgt = y(y0) - top, r = Math.min(4, hgt, bw / 2), l = x(i) - bw / 2;
        const p = h('path', { class: 's1 bar', d: hgt <= 0 ? '' : `M${l},${top + hgt}V${top + r}q0,${-r} ${r},${-r}h${bw - 2 * r}q${r},0 ${r},${r}V${top + hgt}Z` });
        bars.push(p); svg.append(p);
      });
    } else {
      svg.append(cross);
      series.forEach((s, k) => {
        const pts = s.values.map((v, i) => (v == null ? null : [x(i), y(v)])).filter(Boolean);
        if (!pts.length) return;
        svg.append(h('path', { class: `s${k + 1} line`, d: 'M' + pts.map(p => p.join()).join('L') }));
        const dots = pts.length <= 12 ? pts : [pts.at(-1)];
        for (const p of dots) svg.append(h('circle', { class: `s${k + 1} dot`, cx: p[0], cy: p[1], r: 4 }));
        if (series.length === 1) svg.append(h('text', { class: 'end', x: Math.min(pts.at(-1)[0] + 4, W - 2), y: pts.at(-1)[1] - 10, 'text-anchor': 'end' }, fmt(s.values.filter(v => v != null).at(-1)) + u));
      });
    }
    const hover = series.map((s, k) => { const c = h('circle', { class: `s${k + 1} dot`, r: 5, visibility: 'hidden' }); svg.append(c); return c; });
    plot.replaceChildren(svg);

    show = i => {
      active = i;
      bars.forEach((b, j) => b.classList.toggle('dim', i >= 0 && j !== i));
      cross.setAttribute('visibility', i >= 0 ? 'visible' : 'hidden');
      hover.forEach((c, k) => {
        const v = i >= 0 && type === 'line' ? series[k].values[i] : null;
        c.setAttribute('visibility', v == null ? 'hidden' : 'visible');
        if (v != null) { c.setAttribute('cx', x(i)); c.setAttribute('cy', y(v)); }
      });
      tip.hidden = i < 0;
      if (i < 0) return;
      cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i));
      tip.replaceChildren(h('div', { className: 'tipdate' }, xLabel(times[i])),
        ...series.filter(s => s.values[i] != null).map(s => h('div', {}, series.length > 1 && h('i', { className: `key k${series.indexOf(s) + 1}` }), h('b', {}, fmt(s.values[i]) + u), ' ', s.name)));
      const tw = tip.offsetWidth;
      tip.style.left = Math.max(0, Math.min(W - tw, x(i) + (x(i) > W / 2 ? -tw - 10 : 10))) + 'px';
    };
    const near = e => {
      const px = e.clientX - plot.getBoundingClientRect().left;
      let b = 0; for (let i = 1; i < n; i++) if (Math.abs(x(i) - px) < Math.abs(x(b) - px)) b = i;
      show(b);
    };
    plot.onpointermove = near; plot.onpointerdown = near;
    plot.onpointerleave = () => show(-1);
    plot.onblur = () => show(-1);
    plot.onkeydown = e => {
      const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (!d) return;
      e.preventDefault(); show(active < 0 ? n - 1 : Math.max(0, Math.min(n - 1, active + d)));
    };
  }
  let width = 0;
  new ResizeObserver(([e]) => { const w = Math.floor(e.contentRect.width); if (w && w !== width) { width = w; show(-1); draw(w); } }).observe(plot);

  return h('section', { className: 'card chart' }, h('h3', {}, title), sub && h('p', { className: 'sub' }, sub),
    series.length > 1 && h('div', { className: 'legend' }, series.map((s, k) => h('span', {}, h('i', { className: `key k${k + 1}` }), s.name))),
    wrap,
    h('details', {}, h('summary', {}, 'View as table'), h('div', { className: 'scroll' }, h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Date'), series.map(s => h('th', {}, s.name + (unit ? ` (${unit})` : ''))))),
      h('tbody', {}, times.map((t, i) => h('tr', {}, h('td', {}, xLabel(t)), series.map(s => h('td', {}, s.values[i] == null ? '–' : fmt(s.values[i]))))).reverse())))));
}

// Small trend line for lists. Decorative: the numbers sit next to it.
export function spark(values, W = 72, H = 28) {
  const svg = h('svg', { width: W, height: H, class: 'spark', 'aria-hidden': 'true' });
  if (values.length < 2) return svg;
  const lo = Math.min(...values), hi = Math.max(...values), x = i => 4 + (i / (values.length - 1)) * (W - 8), y = v => (hi === lo ? H / 2 : H - 5 - ((v - lo) / (hi - lo)) * (H - 10));
  svg.append(h('path', { class: 's1 line', d: 'M' + values.map((v, i) => `${x(i)},${y(v)}`).join('L') }), h('circle', { class: 's1 dot', cx: x(values.length - 1), cy: y(values.at(-1)), r: 4 }));
  return svg;
}
