import { h, s, short, full, pct } from './ui.js';

const tip = h('div', { class: 'tip', role: 'status' });
document.body.append(tip);
function showTip(x, y, title, rows) {
  tip.replaceChildren(h('div', { class: 'tip-t' }, title), ...rows.map(r => h('div', { class: 'tip-r' }, r.color ? h('i', { style: { background: r.color } }) : null, h('b', {}, r.value), h('span', {}, r.name))));
  tip.classList.add('on');
  const w = tip.offsetWidth, k = tip.offsetHeight;
  tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, x + 14 + w > innerWidth ? x - w - 14 : x + 14)) + 'px';
  tip.style.top = Math.max(8, Math.min(innerHeight - k - 8, y - k - 12)) + 'px';
}
export const hideTip = () => tip.classList.remove('on');
addEventListener('scroll', hideTip, true);
addEventListener('hashchange', hideTip);

function ticks(max, n = 4) {
  if (max <= 0) return [0, 1];
  const raw = max / n, p = Math.pow(10, Math.floor(Math.log10(raw)));
  const st = [1, 2, 2.5, 5, 10].map(m => m * p).find(m => m >= raw);
  const out = []; for (let v = 0; v < max + st * 0.999; v += st) out.push(+v.toFixed(6));
  return out;
}
const seen = new WeakSet();
const ro = new ResizeObserver(es => es.forEach(e => { const w = Math.round(e.contentRect.width); if (w && w !== e.target._w) { e.target._w = w; e.target._draw(w, !seen.has(e.target)); seen.add(e.target); } }));
function responsive(draw) {
  const el = h('div', { class: 'plot' });
  el._draw = (w, first) => { hideTip(); el.replaceChildren(draw(w, first)); };
  ro.observe(el);
  return el;
}

// series: [{name,color,values}] sharing one x axis. null = no data at that x.
export function line({ series, labels, tipLabels, fmt = full, axisFmt = short, height = 240, max, label, yMax }) {
  return responsive((W, first) => {
    const top = 14, bottom = 26, H = height, single = series.length === 1;
    const all = series.flatMap(x => x.values).filter(v => v !== null);
    const ty = ticks(yMax || Math.max(...all, 1)), hi = ty[ty.length - 1];
    const left = 14 + Math.max(...ty.map(t => axisFmt(t).length)) * 7, right = 14;
    const n = labels.length, X = i => left + (n < 2 ? 0 : i * (W - left - right) / (n - 1)), Y = v => H - bottom - v / hi * (H - top - bottom);
    const svg = s('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': label + '. Use the arrow keys to read values.', tabindex: 0 });
    ty.forEach(t => svg.append(s('line', { x1: left, x2: W - right, y1: Y(t), y2: Y(t), class: t ? 'grid' : 'base' }), s('text', { x: left - 8, y: Y(t) + 4, 'text-anchor': 'end' }, axisFmt(t))));
    const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((W - left) / 78))));
    for (let i = 0; i < n; i += every) svg.append(s('text', { x: X(i), y: H - 6, 'text-anchor': i === 0 ? 'start' : X(i) > W - 40 ? 'end' : 'middle' }, labels[i]));
    series.forEach(q => {
      const pts = q.values.map((v, i) => v === null ? null : [X(i), Y(v)]).filter(Boolean);
      if (!pts.length) return;
      const d = 'M' + pts.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L');
      if (single) svg.append(s('path', { d: d + `L${pts[pts.length - 1][0]} ${Y(0)}L${pts[0][0]} ${Y(0)}Z`, fill: q.color, opacity: 0.1 }));
      svg.append(s('path', { d, fill: 'none', stroke: q.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', pathLength: 1, class: first ? 'draw' : '' }));
      const e = pts[pts.length - 1];
      svg.append(s('circle', { cx: e[0], cy: e[1], r: 4, fill: q.color, class: 'ring' }));
    });
    const cross = s('line', { y1: top, y2: H - bottom, class: 'cross' }), dots = series.map(q => s('circle', { r: 4.5, fill: q.color, class: 'ring' }));
    const g = s('g', { visibility: 'hidden' }, cross, dots); svg.append(g);
    let cur = n - 1;
    const show = i => {
      cur = i; g.setAttribute('visibility', 'visible'); cross.setAttribute('x1', X(i)); cross.setAttribute('x2', X(i));
      series.forEach((q, k) => { const v = q.values[i]; dots[k].style.display = v === null ? 'none' : ''; if (v !== null) { dots[k].setAttribute('cx', X(i)); dots[k].setAttribute('cy', Y(v)); } });
      const b = svg.getBoundingClientRect();
      showTip(b.left + X(i), b.top + Math.min(...series.map(q => q.values[i] === null ? H : Y(q.values[i]))), (tipLabels || labels)[i], series.filter(q => q.values[i] !== null).map(q => ({ name: q.name, color: q.color, value: fmt(q.values[i]) })));
    };
    const hide = () => { g.setAttribute('visibility', 'hidden'); hideTip(); };
    svg.addEventListener('pointermove', e => show(Math.max(0, Math.min(n - 1, Math.round((e.clientX - svg.getBoundingClientRect().left - left) / ((W - left - right) / Math.max(1, n - 1)))))));
    svg.addEventListener('pointerleave', hide); svg.addEventListener('blur', hide);
    svg.addEventListener('keydown', e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); show(Math.max(0, Math.min(n - 1, cur + d))); } });
    return svg;
  });
}

export function columns({ values, labels, tipLabels, name, color, fmt = full, height = 200, label }) {
  return responsive((W, first) => {
    const top = 20, bottom = 26, H = height, ty = ticks(Math.max(...values, 3), 3), hi = ty[ty.length - 1];
    const left = 14 + Math.max(...ty.map(t => short(t).length)) * 7, band = (W - left - 8) / values.length, bw = Math.min(24, Math.max(2, band - 2));
    const Y = v => H - bottom - v / hi * (H - top - bottom), peak = values.indexOf(Math.max(...values));
    const svg = s('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': label });
    ty.forEach(t => svg.append(s('line', { x1: left, x2: W - 8, y1: Y(t), y2: Y(t), class: t ? 'grid' : 'base' }), s('text', { x: left - 8, y: Y(t) + 4, 'text-anchor': 'end' }, short(t))));
    const every = Math.max(1, Math.ceil(values.length / Math.floor((W - left) / 46)));
    values.forEach((v, i) => {
      const cx = left + band * (i + .5), x = cx - bw / 2, y = Y(v), r = Math.min(4, bw / 2, Math.max(0, Y(0) - y));
      const bar = s('path', { d: `M${x} ${Y(0)}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + bw - r}Q${x + bw} ${y} ${x + bw} ${y + r}V${Y(0)}Z`, fill: color, class: 'bar' + (first ? ' grow' : ''), style: `--i:${i}` });
      const hit = s('rect', { x: left + band * i, y: top, width: band, height: H - bottom - top, fill: 'transparent', tabindex: 0, role: 'img', 'aria-label': `${(tipLabels || labels)[i]}: ${fmt(v)} ${name}` });
      const on = () => { bar.classList.add('lit'); const b = svg.getBoundingClientRect(); showTip(b.left + cx, b.top + y, (tipLabels || labels)[i], [{ name, color, value: fmt(v) }]); };
      const off = () => { bar.classList.remove('lit'); hideTip(); };
      hit.addEventListener('pointerenter', on); hit.addEventListener('pointerleave', off); hit.addEventListener('focus', on); hit.addEventListener('blur', off);
      svg.append(bar, hit);
      if (i === peak && v > 0) svg.append(s('text', { x: cx, y: y - 6, 'text-anchor': 'middle', class: 'val' }, short(v)));
      if (i % every === 0) svg.append(s('text', { x: cx, y: H - 6, 'text-anchor': 'middle' }, labels[i]));
    });
    return svg;
  });
}

export function bars(rows, color) {
  const top = Math.max(...rows.map(r => r.share));
  return h('div', { class: 'bars' }, rows.map((r, i) => {
    const row = h('div', { class: 'bar-row', tabindex: 0 }, h('span', { class: 'bar-n' }, r.name), h('span', { class: 'bar-t' }, h('i', { style: { width: r.share / top * 100 + '%', background: color, '--i': i } })), h('b', {}, pct(r.share)));
    const on = () => { const b = row.getBoundingClientRect(); showTip(b.left + b.width / 2, b.top, r.name, [{ color, value: full(r.views), name: 'views' }]); };
    row.addEventListener('pointerenter', on); row.addEventListener('focus', on); row.addEventListener('pointerleave', hideTip); row.addEventListener('blur', hideTip);
    return row;
  }));
}

export function spark(values, color, w = 120, ht = 34) {
  const m = Math.max(...values, 1), X = i => 4 + i * (w - 8) / (values.length - 1), Y = v => ht - 5 - v / m * (ht - 10), e = values.length - 1;
  return s('svg', { width: w, height: ht, 'aria-hidden': 'true', class: 'spark' }, s('path', { d: 'M' + values.map((v, i) => X(i).toFixed(1) + ' ' + Y(v).toFixed(1)).join('L'), fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linejoin': 'round' }), s('circle', { cx: X(e), cy: Y(values[e]), r: 3.5, fill: color }));
}

const RAMP = 7;
export function heat(info, days, blocks, words = ['your usual first day', 'views in 24 hours']) {
  const max = Math.max(...info.list.map(c => c.score), 1);
  const grid = h('div', { class: 'heat' }, h('span'), blocks.map(b => h('span', { class: 'heat-h' }, b[0])));
  days.forEach((name, d) => {
    grid.append(h('span', { class: 'heat-d' }, name));
    blocks.forEach((b, i) => {
      const c = info.list.find(q => q.day === d && q.block === i), top = info.best[0] && c === info.best[0];
      const cell = h('span', { class: 'cell' + (c ? ' s' + Math.max(1, Math.ceil(c.score / max * RAMP)) : ' none') + (top ? ' best' : ''), tabindex: c ? 0 : null, role: 'img', 'aria-label': `${name} ${b[1]}: ` + (c ? `${c.score.toFixed(1)} times usual, ${c.n} videos` : 'no videos posted') }, c && c.n === 1 ? '·' : '');
      const on = () => { const r = cell.getBoundingClientRect(); showTip(r.left + r.width / 2, r.top, `${name}, ${b[1]}`, c ? [{ value: c.score.toFixed(1) + 'x', name: words[0] }, { value: full(c.views), name: words[1] }, { value: String(c.n), name: c.n === 1 ? 'video (too few to trust)' : 'videos' }] : [{ value: 'None', name: 'posted here yet' }]); };
      cell.addEventListener('pointerenter', on); cell.addEventListener('pointerleave', hideTip); cell.addEventListener('focus', on); cell.addEventListener('blur', hideTip);
      grid.append(cell);
    });
  });
  return h('div', {}, grid, h('div', { class: 'heat-key' }, 'Fewer views', Array.from({ length: RAMP }, (_, i) => h('i', { class: 's' + (i + 1) })), 'More views', h('span', { class: 'heat-note' }, 'A dot means only one video was posted then.')));
}
