// Small DOM helpers. Text always goes in as text, never as HTML.
export function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style') Object.entries(v).forEach(([a, b]) => e.style.setProperty(a, b));
    else if (k === 'value') e.value = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter(x => x !== null && x !== undefined && x !== false));
  return e;
}
const NS = 'http://www.w3.org/2000/svg';
export function s(tag, props, ...kids) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(props || {})) if (v !== null && v !== undefined) e.setAttribute(k, v);
  e.append(...kids.flat(9).filter(x => x !== null && x !== undefined && x !== false));
  return e;
}
const ICONS = {
  home: 'M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z',
  video: 'M4 6h11v12H4zM15 10l5-3v10l-5-3',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3 2',
  bulb: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.8.8 1 1.500 1 2.500h6c0-1 .2-1.700 1-2.500A6 6 0 0 0 12 3',
  trend: 'M3 17l6-6 4 4 8-9M15 6h6v6',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
  plan: 'M4 5h4v14H4zM10 5h4v9h-4zM16 5h4v6h-4z',
  swap: 'M7 4 3 8l4 4M3 8h13M17 12l4 4-4 4M21 16H8',
  plus: 'M12 5v14M5 12h14', x: 'M6 6l12 12M18 6 6 18', menu: 'M4 7h16M4 12h16M4 17h16',
  down: 'M12 4v11M7 11l5 5 5-5M5 20h14', sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.500 1.500M17.500 17.500 19 19M19 5l-1.500 1.500M6.500 17.500 5 19',
  fire: 'M12 3c1 4 5 5.500 5 10.500a5 5 0 0 1-10 0c0-2 1-3 2-4 .3 1.500 1 2 1.500 2C11 9 10.500 6 12 3',
  up: 'M12 19V5M6 11l6-6 6 6', low: 'M12 5v14M6 13l6 6 6-6', ok: 'M5 12h14', new: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18',
  link: 'M10 14a4 4 0 0 0 6 .500l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6-.500l-3 3a4 4 0 0 0 6 6l1-1',
  back: 'M15 5l-7 7 7 7', trash: 'M5 7h14M10 4h4M7 7l1 13h8l1-13', right: 'M9 5l7 7-7 7',
};
export const icon = (n, size = 18) => s('svg', { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'icon' }, s('path', { d: ICONS[n] }));

export const full = n => Math.round(n).toLocaleString('en');
export const short = n => n < 10000 ? full(n) : new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
export const pct = (x, d = 0) => (x * 100).toFixed(d) + '%';
const fmtD = o => t => new Date(t).toLocaleDateString('en', o);
export const dayMonth = fmtD({ day: 'numeric', month: 'short' });
export const dayFull = fmtD({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const weekday = fmtD({ weekday: 'short' });
export const time = t => new Date(t).toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' });
export const length = s => s < 60 ? s + ' seconds' : s < 3600 ? Math.floor(s / 60) + ' min' + (s % 60 ? ' ' + s % 60 + ' s' : '') : Math.floor(s / 3600) + ' h ' + Math.floor(s % 3600 / 60) + ' min';
export const ago = hrs => hrs < 48 ? Math.floor(hrs) + ' hours' : Math.floor(hrs / 24) + ' days';

export function toast(msg) {
  const t = h('div', { class: 'toast', role: 'status' }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), 3200);
}
export function csv(name, rows) {
  // A leading = + - @ would run as a formula in Excel, so those cells are quoted as text.
  const cell = x => { let c = String(x ?? ''); if (typeof x === 'string' && /^[=+\-@\t]/.test(c)) c = "'" + c; return '"' + c.replace(/"/g, '""') + '"'; };
  const url = URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
