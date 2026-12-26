import { h, icon, full, short, pct, dayMonth, dayFull, weekday, time, ago, length, toast, csv } from './ui.js';
import * as D from './data.js';
import * as C from './calc.js';
import * as L from './link.js';
import { fetchLink, setPassword } from './live.js';
import { readOwn, readVideo, readTrend, act, shapeOwn, shares } from './own.js';
import { line, columns, bars, spark, heat } from './charts.js';

const get = (k, d) => { try { return JSON.parse(localStorage.getItem('rd.' + k)) ?? d; } catch { return d; } };
const put = (k, v) => { try { localStorage.setItem('rd.' + k, JSON.stringify(v)); } catch { toast('This browser is blocking saved data.'); } };

let specs = get('channels', D.DEFAULT_SPECS), db = null, loginReady = false, days = get('days', 28);
let plan = get('plan', []), rivals = get('rivals', []);
const root = document.getElementById('app');
const col = ch => `var(--c${ch.slot % 8 + 1})`;
const byId = id => db.channels.find(c => c.id === id);
const go = p => { location.hash = p; };

// ---------- shared pieces
const avatar = (ch, big) => ch.avatar ? h('img', { class: 'av' + (big ? ' big' : ''), src: ch.avatar, alt: '', referrerpolicy: 'no-referrer', onerror: e => e.target.replaceWith(avatar({ ...ch, avatar: null }, big)) }) : h('span', { class: 'av' + (big ? ' big' : ''), style: { background: col(ch) } }, ch.name[0].toUpperCase());
function delta(x) {
  if (x === null) return null;
  const up = x >= 0;
  return h('span', { class: 'delta ' + (up ? 'up' : 'dn') }, icon(up ? 'up' : 'low', 14), pct(Math.abs(x)), h('span', { class: 'muted' }, `vs previous ${days} days`));
}
const stat = (l, v, extra) => h('div', { class: 'stat' }, h('span', { class: 'l' }, l), h('b', {}, v), extra);
const badge = st => h('span', { class: 'badge ' + (st.key === 'hot' ? 'hot-b' : st.key) }, icon({ hot: 'fire', up: 'up', ok: 'ok', low: 'low', new: 'new' }[st.key], 14), st.label);
const head = (title, sub, ...tools) => h('div', { class: 'head' }, h('div', {}, typeof title === 'string' ? h('h1', {}, title) : title, sub && h('p', {}, sub)), h('div', { class: 'tools' }, tools));
const table = (cols, rows) => h('table', { class: 'tbl short' }, h('thead', {}, h('tr', {}, cols.map((c, i) => h('th', { class: i ? 'r' : null, scope: 'col' }, c)))), h('tbody', {}, rows.map(r => h('tr', {}, r.map((c, i) => h('td', { class: i ? 'r' : null }, c))))));

// A chart card. `data` gives the same numbers as a table.
function card(title, sub, body, data) {
  const holder = h('div', {}, body); let t = false;
  const b = data && h('button', { class: 'link', onclick: () => { t = !t; b.textContent = t ? 'Show chart' : 'Show table'; holder.replaceChildren(t ? h('div', { class: 'maxh' }, table(...data())) : body); } }, 'Show table');
  return h('section', { class: 'card' }, h('div', { class: 'card-h' }, h('div', {}, h('h2', {}, title), sub && h('p', {}, sub)), b), holder);
}
const legend = list => h('div', { class: 'legend' }, list.map(x => h('span', {}, h('i', { style: { background: x.color } }), x.name)));
const range = () => h('div', { class: 'seg', role: 'group', 'aria-label': 'Period' }, [7, 28, 90].map(d => h('button', { 'aria-pressed': String(d === days), onclick: () => { days = d; put('days', d); render(true); } }, `Last ${d} days`)));
const pick = (label, opts, val, fn) => h('select', { 'aria-label': label, onchange: e => fn(e.target.value) }, opts.map(([v, n]) => h('option', { value: v, selected: v === val }, n)));
const mixCard = (title, sub, rows, color) => card(title, sub, bars(rows, color), () => [[title, 'Share', 'Views'], rows.map(r => [r.name, pct(r.share, 1), full(r.views)])]);

function dailyChart(chs, field, fmt = full) {
  const rows = chs[0].daily.slice(-days);
  let series = chs.map(c => ({ name: c.name, color: col(c), values: c.daily.slice(-days).map(d => d[field]) }));
  if (series.length > 8) { const rest = series.slice(7); series = [...series.slice(0, 7), { name: 'Other channels', color: 'var(--ink2)', values: rows.map((_, i) => C.sum(rest, r => r.values[i])) }]; }
  return {
    body: h('div', {}, series.length > 1 && legend(series), line({ series, fmt, label: 'Daily ' + field, labels: rows.map(r => dayMonth(r.t)), tipLabels: rows.map(r => dayFull(r.t)), height: 250 })),
    data: () => [['Day', ...series.map(q => q.name)], rows.map((r, i) => [dayMonth(r.t), ...series.map(q => full(q.values[i]))]).reverse()],
  };
}

const plus = n => n == null ? 'Not yet' : '+' + full(n), orHidden = n => n == null ? 'Hidden' : full(n);
const COLS = [
  ['Video', v => v.title.toLowerCase()], ['Posted', v => v.publishedAt], ['First 5 hours', v => C.reading(v, 5) ?? -1, 1], ['First 24 hours', v => C.viewsAt(v, 24) ?? -1, 1],
  ['Views now', v => v.views, 1], ['New subscribers', v => v.subs ?? -1, 1], ['Mostly seen in', v => v.sources ? v.sources[0].name : v.avgPct ?? -1], ['Result', v => C.pace(v, byId(v.channelId), db.now)?.ratio ?? -1],
];
function videoTable(videos, { limit = 10, showChannel } = {}) {
  let sort = 1, dir = -1, n = limit;
  const box = h('div', {});
  const first5 = v => C.reading(v, 5) !== null ? full(C.reading(v, 5)) : C.ageHours(v, db.now) < 5 ? h('span', { class: 'muted' }, 'Not yet') : h('span', { class: 'muted', title: 'No reading was taken at 5 hours' }, 'Not recorded');
  const draw = () => {
    const key = COLS[sort][1];
    const rows = [...videos].sort((a, b) => { const x = key(a), y = key(b); return (x < y ? -1 : x > y ? 1 : 0) * dir; });
    box.replaceChildren(rows.length ? h('div', { class: 'scroll' }, h('table', { class: 'tbl' },
      h('thead', {}, h('tr', {}, COLS.map((c, i) => h('th', { class: c[2] ? 'r' : null, scope: 'col', 'aria-sort': i === sort ? (dir < 0 ? 'descending' : 'ascending') : null }, h('button', { onclick: () => { if (i === sort) dir = -dir; else { sort = i; dir = i && i !== 6 ? -1 : 1; } draw(); } }, (i === 6 && db.live ? 'Average watched' : c[0]) + (i === sort ? (dir < 0 ? ' ↓' : ' ↑') : '')))))),
      h('tbody', {}, rows.slice(0, n).map(v => h('tr', {},
        h('td', { class: 'w' }, h('a', { href: '#/video/' + v.id }, v.title), showChannel && h('div', { class: 'muted sm', style: { 'font-weight': 400 } }, byId(v.channelId).name)),
        h('td', {}, `${weekday(v.publishedAt)} ${dayMonth(v.publishedAt)}`, h('div', { class: 'muted sm' }, time(v.publishedAt))),
        h('td', { class: 'r' }, first5(v)),
        h('td', { class: 'r' }, C.viewsAt(v, 24) === null ? h('span', { class: 'muted' }, 'Not yet') : full(C.viewsAt(v, 24))),
        h('td', { class: 'r' }, full(v.views)), h('td', { class: 'r' }, plus(v.subs)), h('td', {}, v.sources ? [v.sources[0].name, h('span', { class: 'muted' }, ' ' + pct(v.sources[0].share))] : v.avgPct == null ? h('span', { class: 'muted' }, 'Not yet') : pct(v.avgPct)),
        h('td', {}, badge(C.status(C.pace(v, byId(v.channelId), db.now), C.ageHours(v, db.now))))))))) : h('p', { class: 'empty' }, 'No videos to show.'),
      rows.length > n ? h('button', { class: 'btn', style: { 'margin-top': '12px' }, onclick: () => { n += 20; draw(); } }, `Show more (${rows.length - n} left)`) : '');
  };
  draw();
  return box;
}
function exportVideos(videos) {
  const rows = [['Channel', 'Video', 'Subject', 'Posted date', 'Posted time', 'Day', 'Length (seconds)', ...[5, 10, 15, 20, 24, 48].map(x => `Views at ${x}h`), 'Views now', 'New subscribers', 'Likes', 'Comments', 'Shares', 'Average watched', 'Top source', 'Top source share']];
  videos.forEach(v => rows.push([byId(v.channelId).name, v.title, v.theme, new Date(v.publishedAt).toLocaleDateString('en-CA'), time(v.publishedAt), C.DAYS_LONG[new Date(v.publishedAt).getDay()], v.duration,
    ...[5, 10, 15, 20, 24, 48].map(x => (x % 24 ? C.reading(v, x) : C.viewsAt(v, x)) ?? ''), v.views, v.subs, v.likes, v.comments, v.shares, v.avgPct == null ? '' : pct(v.avgPct), v.sources?.[0].name, v.sources && pct(v.sources[0].share)]));
  csv((db.live ? '' : 'SAMPLE-') + 'video-report.csv', rows);
  toast('Report downloaded. It opens in Excel.');
}
function addPlan(title, channelId) {
  if (plan.some(p => p.title === title && p.channelId === channelId)) return toast('Already in your plan.');
  plan.unshift({ id: Date.now() + '' + Math.floor(Math.random() * 1e4), title, channelId, stage: 0 }); put('plan', plan); toast('Added to your plan.');
}
const times = [...Array(8)].map((_, b) => [((b * 3 + 11) % 12 + 1) + (b < 4 ? 'a' : 'p'), C.blockName(b)]);
const slotRows = info => info.best.length ? h('div', { class: 'rows' }, info.best.map((s, i) => h('div', { class: 'row' }, h('div', { class: 't' }, h('b', {}, `${C.DAYS_LONG[s.day]}, ${C.blockName(s.block)}`), h('span', {}, `Based on ${s.n} videos`)), h('div', { class: 'n' }, h('b', {}, s.score.toFixed(1) + 'x'), h('span', {}, 'usual views'))))) : h('p', { class: 'empty' }, 'Not enough videos yet. Post at a few different times first.');

// ---------- pages
function overview() {
  const chs = db.channels, v = C.periodAll(chs, days, 'views'), subs = C.periodAll(chs, days, 'subs'), mins = C.periodAll(chs, days, 'minutes');
  const chart = dailyChart(chs, 'views'), hot = C.hotVideos(chs, db.now);
  const ranked = chs.map(c => ({ c, p: C.period(c, days, 'views'), s: C.period(c, days, 'subs') })).sort((a, b) => b.p.now - a.p.now);
  const recent = chs.flatMap(c => c.videos).sort((a, b) => b.publishedAt - a.publishedAt).slice(0, 5);
  return h('div', { class: 'home' }, head('All channels', `${chs.length} channel${chs.length === 1 ? '' : 's'}. ${chs.length > 1 ? ranked[0].c.name + ' is getting the most views. ' : ''}${db.live ? `Counted up to ${dayMonth(chs[0].lastDay)}.` : ''}`, range()),
    h('section', { class: 'card hero', style: { 'margin-bottom': '16px' } }, h('img', { class: 'peek', src: 'img/peek.png', alt: '' }),
      h('div', { class: 'hero-g' }, h('div', { class: 'hero-s' }, h('div', {}, h('span', { class: 'muted' }, `Views in the last ${days} days`), h('div', { class: 'hero-n' }, short(v.now)), delta(v.change)),
        stat('New subscribers', '+' + full(subs.now), delta(subs.change)), stat('Watch time', full(mins.now / 60) + ' hours', delta(mins.change))),
      h('div', {}, h('h2', { style: { 'margin-bottom': '8px' } }, 'Views per day'), chart.body, db.live && h('p', { class: 'muted sm', style: { 'margin-top': '8px' } }, 'YouTube finishes counting a day 1 to 3 days later, so the newest days are not here yet.')))),
    // Daily reports lag, so a new upload would otherwise be invisible here.
    db.live && recent.filter(v => C.ageHours(v, db.now) < 96 && !hot.slice(0, 2).some(o => o.v === v)).slice(0, 2).map(v => h('section', { class: 'card hot' }, h('div', { class: 'fl' }, icon('clock', 22)), h('div', {}, h('h2', {}, v.title), h('p', { class: 'muted sm' }, `${full(v.views)} views in the first ${ago(C.ageHours(v, db.now))}, ${byId(v.channelId).name}. These are not in the daily numbers above yet.`)), h('div', { class: 'tools' }, h('a', { class: 'btn gold', href: '#/video/' + v.id }, 'See the video')))),
    hot.slice(0, 2).map(o => h('section', { class: 'card hot' }, h('div', { class: 'fl' }, icon('fire', 22)), h('div', {}, h('h2', {}, `"${o.v.title}" is taking off`), h('p', { class: 'muted sm' }, `${full(o.v.views)} views in ${ago(C.ageHours(o.v, db.now))}, ${o.p.ratio.toFixed(1)}x what ${o.ch.name} usually gets by then. A good time to plan a follow-up.`)), h('div', { class: 'tools' }, h('button', { class: 'btn', onclick: () => addPlan(`Sequel to "${o.v.title}"`, o.ch.id) }, 'Plan a sequel'), h('a', { class: 'btn gold', href: '#/video/' + o.v.id }, 'See the video')))),
    h('div', { class: 'grid g2' },
      h('section', { class: 'card' }, h('div', { class: 'card-h' }, h('div', {}, h('h2', {}, 'Which channel is doing better'), h('p', {}, `Most views first, last ${days} days`))),
        h('div', { class: 'rows' }, ranked.map(o => h('a', { class: 'row', href: '#/channel/' + o.c.id }, avatar(o.c), h('div', { class: 't' }, h('b', {}, o.c.name), h('span', {}, `${pct(o.p.now / (v.now || 1))} of all views, +${full(o.s.now)} subscribers`)), spark(o.c.daily.slice(-14).map(d => d.views), col(o.c), 84), h('div', { class: 'n' }, h('b', {}, short(o.p.now)), o.p.change !== null && h('span', {}, (o.p.change >= 0 ? '+' : '−') + pct(Math.abs(o.p.change)))))))),
      h('section', { class: 'card' }, h('div', { class: 'card-h' }, h('div', {}, h('h2', {}, 'When to post next'), h('p', {}, 'The next strong slot for each channel'))),
        h('div', { class: 'rows' }, chs.map(c => { const n = C.nextSlot(c, db.now); return h('a', { class: 'row', href: '#/times' }, avatar(c), h('div', { class: 't' }, h('b', {}, n ? `${C.DAYS_LONG[n.day]} ${dayMonth(n.at)}` : 'Not enough videos yet'), h('span', {}, n ? `${C.blockName(n.block)}, ${c.name}` : c.name)), n && h('div', { class: 'n' }, h('b', {}, n.score.toFixed(1) + 'x'), h('span', {}, 'usual views'))); })))),
    h('section', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', {}, 'Latest videos'), h('a', { class: 'link', href: '#/videos' }, 'All videos')), videoTable(recent, { showChannel: true })));
}

function channel(id) {
  const ch = byId(id); if (!ch) return missing('That channel is not here any more.');
  const v = C.period(ch, days, 'views'), sb = C.period(ch, days, 'subs'), mn = C.period(ch, days, 'minutes'), start = ch.daily.slice(-days)[0].t;
  const inRange = ch.videos.filter(x => x.publishedAt >= start), forMix = inRange.length ? inRange : ch.videos;
  const views = dailyChart([ch], 'views'), subs = ch.daily.slice(-Math.min(days, 28)), info = C.slots(ch), th = C.themeScores(ch), idea = C.ideas(ch, trendsOf(ch), db.now);
  const remove = () => { const d = h('dialog', {}, h('h2', {}, `Remove ${ch.name}?`), h('p', { class: 'muted' }, db.live ? 'This ends the connection with Google and deletes its saved 5-hour record from this dashboard. The record cannot be brought back. Nothing changes on YouTube.' : 'It disappears from this dashboard. Nothing changes on YouTube.'), h('div', { class: 'tools' }, h('button', { class: 'btn', onclick: () => d.close() }, 'Keep it'), h('button', { class: 'btn gold', onclick: async () => { d.close(); if (db.live) { const r = await act('disconnect', id); if (r.error) return toast(r.message); location.hash = '/'; await boot(); return; } specs = specs.filter(s => s.id !== id); put('channels', specs); db = D.load(specs); go('/'); render(); } }, 'Remove'))); openDialog(d); };
  return h('div', {}, head(h('div', { class: 'idrow' }, avatar(ch, true), h('div', {}, h('h1', {}, ch.name), h('p', { class: 'muted' }, [ch.handle, ch.topic].filter(Boolean).join(', ')))), null, range(), (db.live || specs.length > 1) && h('button', { class: 'btn sq', 'aria-label': 'Remove channel', title: 'Remove channel', onclick: remove }, icon('trash'))),
    h('section', { class: 'card stats', style: { 'margin-bottom': '16px' } }, stat('Subscribers', orHidden(ch.subscribers)), stat('Views', short(v.now), delta(v.change)), stat('New subscribers', '+' + full(sb.now), delta(sb.change)), stat('Watch time', full(mn.now / 60) + ' hours', delta(mn.change)), stat('Videos posted', full(inRange.length))),
    h('div', { class: 'grid g21' }, card('Views per day', `Last ${days} days`, views.body, views.data), ch.sources ? mixOrNone('Where people watch', `Last ${days} days`, shares('sources', ch.sources[days]), col(ch)) : mixCard('Where people watch', inRange.length ? `Videos posted in the last ${days} days` : 'All videos', C.mixOf(forMix, 'sources'), col(ch))),
    h('div', { class: 'grid g2' }, card('New subscribers per day', `Last ${subs.length} days`, columns({ values: subs.map(d => d.subs), labels: subs.map(d => dayMonth(d.t)), tipLabels: subs.map(d => dayFull(d.t)), name: 'new subscribers', color: col(ch), label: 'New subscribers per day', height: 290 }), () => [['Day', 'New subscribers'], subs.map(d => [dayMonth(d.t), full(d.subs)]).reverse()]),
      h('section', { class: 'card' }, h('div', { class: 'card-h' }, h('div', {}, h('h2', {}, 'Which subjects work'), h('p', {}, db.live ? 'Words that repeat in your titles, by first-day views' : 'First-day views compared with your usual video'))), !th.length ? h('p', { class: 'empty' }, 'This fills in once a few videos are a day old.') : h('div', { class: 'rows' }, th.map(t => h('div', { class: 'row' }, h('div', { class: 't' }, h('b', {}, t.name), h('span', {}, `${t.n} video${t.n === 1 ? '' : 's'}${t.n < 3 ? ', too few to trust' : ''}`)), h('div', { class: 'n' }, h('b', {}, t.score.toFixed(1) + 'x'), h('span', {}, short(t.views) + ' views'))))))),
    h('div', { class: 'grid g2' }, card('Best time to post', 'Typical first-day result by day and hour, in your local time', heat(info, C.DAYS, times), () => [['Slot', 'Result', 'Videos'], [...info.list].sort((a, b) => b.score - a.score).map(s => [`${C.DAYS_LONG[s.day]}, ${C.blockName(s.block)}`, s.score.toFixed(1) + 'x', s.n])]),
      h('section', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', {}, 'What to do next'), h('a', { class: 'link', href: '#/ideas/' + ch.id }, 'All ideas')), h('ul', { class: 'tips' }, idea.tips.map(t => h('li', {}, icon('bulb'), t)), idea.ideas.slice(0, 2).map(t => h('li', {}, icon('video'), h('b', {}, t.title), h('div', { class: 'muted sm' }, t.why)))))),
    h('section', { class: 'card' }, h('div', { class: 'card-h' }, h('div', {}, h('h2', {}, 'Videos'), h('p', {}, 'Choose one to see its 5-hour record')), h('button', { class: 'btn', onclick: () => exportVideos(ch.videos) }, icon('down'), 'Download for Excel')), videoTable(ch.videos)));
}

function video(id) {
  const ch = db.channels.find(c => c.videos.some(v => v.id === id)), v = ch && ch.videos.find(x => x.id === id);
  if (!v) return missing('That video is not here any more.');
  const age = C.ageHours(v, db.now), p = C.pace(v, ch, db.now), st = C.status(p, age), c = col(ch), step = v.tracked ? 5 : 24;
  const grid = []; for (let x = 0; x <= Math.min(age, v.tracked ? 165 : 28 * 24); x += step) grid.push(x);
  const pts = grid.map(x => ({ h: x, views: v.tracked ? C.reading(v, x) : C.viewsAt(v, x) })), gains = pts.slice(1).map((x, i) => ({ h: x.h, views: x.views, add: x.views === null || pts[i].views === null ? null : x.views - pts[i].views }));
  const lab = x => v.tracked ? x + 'h' : 'Day ' + x / 24, usual = pts.map(x => { const a = ch.videos.filter(o => o.id !== v.id && (!v.tracked || o.tracked)).map(o => v.tracked ? C.reading(o, x.h) : C.viewsAt(o, x.h)).filter(q => q !== null); return a.length >= 4 ? C.median(a) : null; });
  usual.forEach((x, i) => { if (x !== null && usual[i - 1] > x) usual[i] = usual[i - 1]; }); // a running total never drops
  const added = gains.filter(g => g.add !== null), none = h('span', { class: 'muted' }, 'Not recorded');
  let mode = 0; const slot = h('div', {}), series = [{ name: 'This video', color: c, values: pts.map(x => x.views) }, { name: 'Your usual video', color: 'var(--ink2)', values: usual }].filter(q => q.values.some(x => x));
  const sw = h('div', { class: 'seg', role: 'group', 'aria-label': 'Chart type' });
  const draw = () => {
    sw.replaceChildren(...['Total so far', v.tracked ? 'New each 5 hours' : 'New each day'].map((n, i) => h('button', { 'aria-pressed': String(mode === i), onclick: () => { mode = i; draw(); } }, n)));
    slot.replaceChildren(pts.length < 2 || !added.length ? h('p', { class: 'empty' }, age < 6 ? 'The first reading appears 5 hours after posting.' : 'No readings yet. They appear as YouTube sends them.') : mode ? columns({ values: added.map(g => g.add), labels: added.map(g => lab(g.h)), tipLabels: added.map(g => v.tracked ? `Hours ${g.h - 5} to ${g.h}` : 'Day ' + g.h / 24), name: 'new views', color: c, height: 270, label: 'New views' }) : h('div', {}, legend(series), line({ series, labels: pts.map(x => lab(x.h)), tipLabels: pts.map(x => (v.tracked ? x.h + ' hours' : x.h / 24 + ' days') + ' after posting'), label: 'Total views since posting', height: 250 })));
  };
  draw();
    const table5 = h('div', { class: 'scroll maxh' }, h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, ['After posting', 'Total views', 'New views'].map((x, i) => h('th', { class: i ? 'r' : null, scope: 'col' }, x)))), h('tbody', {}, gains.map(g => { const t = v.publishedAt + g.h * 3600e3; return h('tr', {}, h('td', {}, v.tracked ? g.h + ' hours' : g.h / 24 + (g.h === 24 ? ' day' : ' days'), h('div', { class: 'muted sm' }, `${weekday(t)} ${time(t)}`)), h('td', { class: 'r' }, g.views === null ? none.cloneNode(true) : full(g.views)), h('td', { class: 'r' }, g.add === null ? '' : '+' + full(g.add))); }))));
  const w = f => v[f].map(x => ({ ...x, views: x.share * v.views }));
  return h('div', {}, head(h('div', {}, h('a', { class: 'crumb', href: '#/channel/' + ch.id }, icon('back', 15), ch.name), h('h1', {}, v.title), h('p', {}, `Posted ${dayFull(v.publishedAt)} at ${time(v.publishedAt)}. ${length(v.duration)}, ${v.theme}.`)), null, badge(st), h('a', { class: 'btn', href: '#/compare/' + v.id }, icon('swap'), 'Compare')),
    h('section', { class: 'card stats', style: { 'margin-bottom': '16px' } }, stat('Views', full(v.views), p && h('span', { class: 'muted sm' }, `${p.ratio.toFixed(1)}x your usual at this age`)), stat('New subscribers', plus(v.subs), v.subs != null && h('span', { class: 'muted sm' }, `${(v.subs / (v.views || 1) * 1000).toFixed(1)} per 1,000 views`)), stat('Average watched', v.avgPct == null ? 'Not yet' : pct(v.avgPct), v.avgPct != null && h('span', { class: 'muted sm' }, `${Math.round(v.avgPct * v.duration)} of ${v.duration} seconds`)), stat('Likes', orHidden(v.likes)), stat('Comments', orHidden(v.comments)), stat('Shares', v.shares == null ? 'Not yet' : full(v.shares))),
    h('div', { class: 'grid g21' }, h('section', { class: 'card' }, h('div', { class: 'card-h', style: { 'flex-wrap': 'wrap' } }, h('div', {}, h('h2', {}, v.tracked ? 'Views every 5 hours' : 'Views per day'), h('p', {}, v.tracked ? (age > 168 ? 'First 7 days after posting' : `First ${ago(age)}`) : 'Posted before 5-hour tracking started, so only daily numbers exist')), sw), slot), h('section', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', {}, v.tracked ? '5-hour record' : 'Daily record')), table5)),
    db.live ? liveDetail(v, c) : h('div', { class: 'grid g3' }, mixCard('Where people watched', 'Shorts feed is the swipe-up feed', w('sources'), c), mixCard('Countries', null, w('countries'), c), mixCard('Devices', null, w('devices'), c)),
    h('div', { class: db.live ? 'grid' : 'grid g2' }, !db.live && card('Who stays until the end', 'Share of viewers still watching', line({ series: [{ name: 'still watching', color: c, values: v.retention }], labels: v.retention.map((_, i) => Math.round(i / 20 * v.duration) + 's'), fmt: x => pct(x), axisFmt: x => pct(x), yMax: 1, label: 'Audience retention', height: 210 }), () => [['Second', 'Still watching'], v.retention.map((x, i) => [Math.round(i / 20 * v.duration), pct(x)])]),
      v.subsDaily.length ? card('Subscribers from this video', 'First days after posting. YouTube reports this per day, not per 5 hours', columns({ values: v.subsDaily, labels: v.subsDaily.map((_, i) => 'Day ' + (i + 1)), name: 'new subscribers', color: c, label: 'Subscribers per day', height: 210 }), () => [['Day', 'New subscribers'], v.subsDaily.map((x, i) => [i + 1, full(x)])]) : h('section', { class: 'card' }, h('h2', {}, 'Subscribers from this video'), h('p', { class: 'empty' }, 'YouTube sends the first daily numbers 1 to 3 days after posting.'))));
}

const mixOrNone = (title, sub, rows, color) => rows.length ? mixCard(title, sub, rows, color) : h('section', { class: 'card' }, h('h2', {}, title), h('p', { class: 'empty' }, 'YouTube has not sent this yet. It takes 1 to 3 days.'));
function liveDetail(v, c) {
  const box = h('div', {}, h('p', { class: 'empty', role: 'status' }, 'Reading viewers from YouTube...'));
  readVideo(v.id).then(d => {
    if (d.error) return box.replaceChildren(h('section', { class: 'card', style: { 'margin-bottom': '16px' } }, h('p', { class: 'empty' }, d.message)));
    const keep = d.retention.map(r => r[1]);
    box.replaceChildren(h('div', { class: 'grid g3' }, mixOrNone('Where people watched', 'Shorts feed is the swipe-up feed', shares('sources', d.sources), c), mixOrNone('Countries', null, shares('countries', d.countries), c), mixOrNone('Devices', null, shares('devices', d.devices), c)),
      keep.length > 1 ? h('div', { style: { 'margin-bottom': '16px' } }, card('Who stays until the end', 'Share of views still watching. Above 100% means people replayed that part', line({ series: [{ name: 'still watching', color: c, values: keep }], labels: d.retention.map(r => Math.round(r[0] * v.duration) + 's'), fmt: x => pct(x), axisFmt: x => pct(x), yMax: Math.max(1, ...keep), label: 'Audience retention', height: 210 }), () => [['Second', 'Still watching'], d.retention.map(r => [Math.round(r[0] * v.duration), pct(r[1])])])) : '');
  });
  return box;
}
function videos() {
  let ch = '', q = ''; const box = h('div', {}); let list = [];
  const draw = () => { list = db.channels.flatMap(c => c.videos).filter(v => (!ch || v.channelId === ch) && v.title.toLowerCase().includes(q)); box.replaceChildren(videoTable(list, { limit: 20, showChannel: true })); };
  draw();
  return h('div', {}, head('Videos', 'When each one was posted and what it did. Choose a column name to sort.', h('button', { class: 'btn', onclick: () => list.length ? exportVideos(list) : toast('No videos to download.') }, icon('down'), 'Download for Excel')),
    h('div', { class: 'tools', style: { 'margin-bottom': '16px' } }, pick('Channel', [['', 'All channels'], ...db.channels.map(c => [c.id, c.name])], ch, x => { ch = x; draw(); }), h('input', { type: 'search', placeholder: 'Search titles', 'aria-label': 'Search titles', oninput: e => { q = e.target.value.toLowerCase(); draw(); } })), h('section', { class: 'card' }, box));
}

const bestTimes = () => h('div', {}, head('Best time to post', 'Worked out from your own videos: how each did in its first 24 hours, by the day and hour you posted it. Times are in your local time.'),
  db.channels.map(c => { const i = C.slots(c); return h('div', { class: 'grid g21' }, card(c.name, `${i.total} video${i.total === 1 ? '' : 's'} compared`, heat(i, C.DAYS, times), () => [['Slot', 'Result', 'Videos'], [...i.list].sort((a, b) => b.score - a.score).map(s => [`${C.DAYS_LONG[s.day]}, ${C.blockName(s.block)}`, s.score.toFixed(1) + 'x', s.n])]), h('section', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', {}, 'Strongest slots')), slotRows(i))); }));

function ideas(id) {
  const ch = byId(id) || db.channels[0], r = C.ideas(ch, trendsOf(ch), db.now);
  return h('div', {}, head('Content ideas', `For ${ch.name}. Every idea shows the number behind it.`, pick('Channel', db.channels.map(c => [c.id, c.name]), ch.id, x => go('/ideas/' + x))),
    h('div', { class: 'grid g3' }, r.ideas.map(i => h('section', { class: 'card idea' }, h('span', { class: 'tag' }, i.kind), h('h2', {}, i.title), h('p', {}, i.why), h('button', { class: 'btn', onclick: () => addPlan(i.title, ch.id) }, icon('plus', 16), 'Add to plan')))),
    r.tips.length > 0 && h('section', { class: 'card' }, h('h2', { style: { 'margin-bottom': '6px' } }, 'Also worth knowing'), h('ul', { class: 'tips' }, r.tips.map(t => h('li', {}, icon('bulb'), t)))));
}

const trends = () => db.live ? liveTrends() : h('div', {}, head('Trending in your topics', 'Recent videos gaining views fastest, by channel topic.'),
  Object.entries(db.trends).map(([topic, list]) => { const mine = db.channels.filter(c => c.topic === topic); return h('section', { class: 'card', style: { 'margin-bottom': '16px' } }, h('div', { class: 'card-h' }, h('div', {}, h('h2', {}, topic), h('p', {}, 'For ' + mine.map(c => c.name).join(', ')))),
    h('div', { class: 'rows' }, list.map(t => h('div', { class: 'row' }, h('div', { class: 't' }, h('b', {}, t.title), h('span', {}, `${t.channel}, ${t.subject}, posted ${ago(t.hours)} ago`)), h('div', { class: 'n' }, h('b', {}, short(t.views / t.hours) + ' / hour'), h('span', {}, short(t.views) + ' views')), h('button', { class: 'btn sq', title: 'Add my version to the plan', 'aria-label': `Add my version of "${t.title}" to the plan`, onclick: () => addPlan(`My version of "${t.title}"`, mine[0].id) }, icon('plus')))))); }));

function competitors() {
  const input = h('input', { required: true, maxlength: 120, placeholder: '@handle or channel link', 'aria-label': 'Channel to watch' });
  const save = l => { rivals = l; put('rivals', l); render(true); };
  return h('div', {}, head('Channels to watch', 'Add the channels you learn from and see how often they post and what works for them.'),
    h('form', { class: 'add', onsubmit: e => { e.preventDefault(); const n = input.value.trim(), p = L.parseLink(n); if (p.error) return toast(p.error); if (p.kind !== 'channel') return toast('That is a video. Paste a link to the channel.'); if (rivals.some(r => r.toLowerCase() === n.toLowerCase())) return toast('You already watch that one.'); save([n, ...rivals]); } }, input, h('button', { class: 'btn gold' }, icon('plus', 16), 'Watch channel')),
    h('section', { class: 'card' }, rivals.length ? h('div', { class: 'scroll' }, h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, ['Channel', 'Subscribers', 'Videos a week', 'Usual views', 'Best recent video', 'Mostly posts at', ''].map((x, i) => h('th', { class: i && i < 5 ? 'r' : null, scope: 'col' }, x)))), h('tbody', {}, rivals.map(rivalRow)))) : h('p', { class: 'empty' }, 'No channels yet. Add the first one above.')));
  function rivalRow(n) {
    const link = L.parseLink(n), row = h('tr', {});
    const fill = (name, cells) => row.replaceChildren(h('td', { class: 'w' }, link.error ? name : h('a', { href: '#/link/' + encodeURIComponent(n) }, name)), ...cells.map((x, i) => h('td', { class: i < 4 ? 'r' : null }, x)), h('td', {}, h('button', { class: 'link', 'aria-label': 'Stop watching ' + n, onclick: () => save(rivals.filter(x => x !== n)) }, 'Remove')));
    const sample = () => { const r = D.sampleCompetitor(n, db.now); fill(n, [short(r.subscribers), r.perWeek, short(r.typical), short(r.best), `${r.hour - 12} PM`]); };
    const note = t => fill(n, ['', '', '', '', t]);
    if (link.error) { note('Add it again as an @handle or channel link'); return row; }
    note('Loading...');
    fetchLink(link, true).then(d => {
      if (d.sample) return sample();
      if (d.error) return note(d.error === 'password' ? 'Open it once and enter the password' : d.message);
      banner(true);
      if (!d.channel.videos.some(v => C.ageHours(v, d.now) >= 72)) return note('No finished videos yet');
      const s = L.study(d.channel, d.now);
      fill(d.channel.name, [d.channel.subscribers === null ? 'Hidden' : short(d.channel.subscribers), s.perWeek.toFixed(1), short(s.usual), short(s.top[0].views), time(new Date(2026, 0, 1, s.hour))]);
    });
    return row;
  }
}

const STAGES = ['Ideas', 'Making', 'Posted'];
function planner() {
  const input = h('input', { required: true, maxlength: 160, placeholder: 'New video idea', 'aria-label': 'New video idea' }), sel = pick('Channel', db.channels.map(c => [c.id, c.name]), db.channels[0].id, () => {});
  const upd = () => { put('plan', plan); render(true); };
  return h('div', {}, head('Content plan', 'Move each video from idea to posted.'),
    h('form', { class: 'add', onsubmit: e => { e.preventDefault(); if (input.value.trim()) { addPlan(input.value.trim(), sel.value); render(true); } } }, input, sel, h('button', { class: 'btn gold' }, icon('plus', 16), 'Add idea')),
    h('div', { class: 'board' }, STAGES.map((s, i) => { const l = plan.filter(p => p.stage === i); return h('section', { class: 'col' }, h('h2', {}, s, h('span', { class: 'muted' }, l.length)), l.length ? l.map(p => h('div', { class: 'note' }, h('b', {}, p.title), h('div', { class: 'f' }, h('span', {}, byId(p.channelId)?.name || 'Removed channel'),
      i > 0 && h('button', { 'aria-label': `Move "${p.title}" back to ${STAGES[i - 1]}`, title: 'Move to ' + STAGES[i - 1], onclick: () => { p.stage--; upd(); } }, icon('back', 16)), i < 2 && h('button', { 'aria-label': `Move "${p.title}" to ${STAGES[i + 1]}`, title: 'Move to ' + STAGES[i + 1], onclick: () => { p.stage++; upd(); } }, icon('right', 16)), h('button', { 'aria-label': `Delete "${p.title}"`, title: 'Delete', onclick: () => { plan = plan.filter(x => x !== p); upd(); } }, icon('trash', 16))))) : h('p', { class: 'empty', style: { padding: '6px' } }, ['Add an idea above, or from Content ideas.', 'Nothing in progress.', 'Nothing posted yet.'][i])); })));
}

function compare(id) {
  const all = db.channels.flatMap(c => c.videos).sort((a, b) => b.publishedAt - a.publishedAt);
  if (all.length < 2) return h('div', {}, head('Compare two videos', 'This needs at least two public videos.'));
  const A0 = all.find(v => v.id === id) || all[0];
  let a = A0, b = all.find(v => v.channelId === a.channelId && v.id !== a.id && v.tracked && C.ageHours(v, db.now) > 48) || all.find(v => v !== a);
  const box = h('div', {}), opts = all.map(v => [v.id, `${v.title} (${dayMonth(v.publishedAt)})`]);
  const draw = () => {
    const both = a.tracked && b.tracked, st = both ? 5 : 24, maxH = Math.min(168, Math.max(C.ageHours(a, db.now), C.ageHours(b, db.now))), hs = []; for (let x = 0; x <= maxH; x += st) hs.push(x);
    const ser = [a, b].map((v, i) => ({ name: v.title + (a.title === b.title ? ' ' + dayMonth(v.publishedAt) : ''), color: `var(--c${i + 1})`, values: hs.map(x => C.viewsAt(v, x)) }));
    const row = (n, f, num = x => x) => { const x = f(a), y = f(b); return [n, x === null ? 'Not yet' : num(x), y === null ? 'Not yet' : num(y)]; };
    const rows = [row('Posted', v => `${weekday(v.publishedAt)} ${dayMonth(v.publishedAt)}, ${time(v.publishedAt)}`), row('Views at 24 hours', v => C.viewsAt(v, 24), full), row('Views at 48 hours', v => C.viewsAt(v, 48), full), row('Views now', v => v.views, full), row('New subscribers', v => v.subs ?? null, x => '+' + full(x)), row('Average watched', v => v.avgPct ?? null, x => pct(x)), row('Length', v => v.duration, length), row('Subject', v => v.theme), ...(db.live ? [] : [row('Mostly seen in', v => `${v.sources[0].name} ${pct(v.sources[0].share)}`)])];
    box.replaceChildren(h('div', { class: 'grid g2' }, card('Views at the same age', both ? 'Every 5 hours after posting' : 'Daily, because one was posted before 5-hour tracking', h('div', {}, legend(ser), line({ series: ser, labels: hs.map(x => both ? x + 'h' : 'Day ' + x / 24), tipLabels: hs.map(x => x + ' hours after posting'), label: 'Views since posting', height: 280 })), () => [['Hours', ...ser.map(q => q.name)], hs.map((x, i) => [x, ...ser.map(q => q.values[i] === null ? '' : full(q.values[i]))])]),
      h('section', { class: 'card' }, h('h2', {}, 'Side by side'), h('div', { class: 'scroll' }, h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, h('th'), ser.map(q => h('th', { scope: 'col', style: { 'white-space': 'normal' } }, q.name)))), h('tbody', {}, rows.map(r => h('tr', {}, r.map((x, i) => h('td', { class: i ? null : 'muted' }, x))))))))));
  };
  draw();
  return h('div', {}, head('Compare two videos', 'Both start at the moment they were posted, so an older video has no head start.'), h('div', { class: 'tools', style: { 'margin-bottom': '16px' } }, pick('First video', opts, a.id, x => { a = all.find(v => v.id === x); draw(); }), h('span', { class: 'muted' }, 'with'), pick('Second video', opts, b.id, x => { b = all.find(v => v.id === x); draw(); })), box);
}
function linkPage(raw) {
  let text = ''; try { text = raw ? decodeURIComponent(raw) : ''; } catch {}
  const input = h('input', { required: true, maxlength: 300, inputmode: 'url', value: text, placeholder: 'https://youtube.com/@channel or a video link', 'aria-label': 'YouTube video or channel link', 'aria-describedby': 'le' }), err = h('p', { id: 'le', class: 'err', role: 'alert' });
  const link = text ? L.parseLink(text) : null; if (link?.error) err.textContent = link.error;
  const recent = get('links', []);
  const submit = e => { e.preventDefault(); const t = input.value.trim(), p = L.parseLink(t); if (p.error) { err.textContent = p.error; return; } put('links', [t, ...recent.filter(q => q !== t)].slice(0, 6)); const to = '/link/' + encodeURIComponent(t); if (location.hash === '#' + to) render(); else go(to); };
  return h('div', {}, head('Check a link', 'Paste any YouTube video or channel to see what they post, when they post, what works, and ideas you can use.'),
    h('form', { class: 'add', novalidate: true, onsubmit: submit }, input, h('button', { class: 'btn gold' }, icon('link', 16), 'Check link')), err,
    recent.length > 0 && h('div', { class: 'chips' }, h('span', { class: 'muted sm' }, 'Recent'), recent.map(q => h('a', { class: 'btn', href: '#/link/' + encodeURIComponent(q) }, q.replace(/^https?:\/\/(www\.)?/, '')))),
    link && !link.error ? linkLoader(link, text) : !recent.length && h('section', { class: 'card' }, h('h2', {}, 'What you get'), h('ul', { class: 'tips' }, [['clock', 'Posting times: which days and hours they use, and which ones work'], ['video', 'Content: their subjects, video lengths and biggest videos'], ['bulb', 'Ideas for your own channel, each with an opening, a length and a time to post']].map(([i, t]) => h('li', {}, icon(i), t)))));
}
function askPassword(message, retry) {
  const p = h('input', { type: 'password', required: true, autocomplete: 'current-password', 'aria-label': 'Site password', placeholder: 'Site password' });
  return h('section', { class: 'card' }, h('h2', { style: { 'margin-bottom': '10px' } }, message), h('form', { class: 'add', style: { margin: 0 }, onsubmit: e => { e.preventDefault(); setPassword(p.value); retry(); } }, p, h('button', { class: 'btn gold' }, 'Continue')));
}
const banner = live => { const b = root.querySelector('.sample'); if (b && !db.live) b.textContent = live ? 'Results on this page are real YouTube data. Your own channels are still sample data.' : 'Sample data. These numbers are made up to show the design.'; };
function linkLoader(link, text) {
  const box = h('div', {});
  const run = async () => {
    box.replaceChildren(h('p', { class: 'empty', role: 'status' }, 'Reading from YouTube...'));
    const d = await fetchLink(link);
    if (!box.isConnected) return;
    if (d.sample) box.replaceChildren(linkResult(link, text, D.sampleForLink(link, [...new Set(db.channels.map(c => c.topic))]), false));
    else if (d.error === 'password') box.replaceChildren(askPassword(d.message, run));
    else if (d.error) box.replaceChildren(h('section', { class: 'card' }, h('h2', {}, d.message), h('button', { class: 'btn', style: { 'margin-top': '12px' }, onclick: run }, 'Try again')));
    else if (!d.channel.videos.some(v => C.ageHours(v, d.now) >= 72)) { banner(true); box.replaceChildren(h('section', { class: 'card' }, h('h2', {}, d.channel.name), h('p', { class: 'empty' }, 'This channel has no public video older than 3 days yet, so there is nothing to compare.'))); }
    else { banner(true); box.replaceChildren(linkResult(link, text, d, true)); }
  };
  run();
  return box;
}
function linkResult(link, text, { now, channel: ch, video: v, more }, live) {
  const s = L.study(ch, now), c = col(ch), x = L.x, orNo = (n, f = short) => n === null ? 'Hidden' : f(n);
  let mine = db.channels.find(q => q.topic === ch.topic) || db.channels[0];
  const box = h('div', { class: 'grid g3' });
  const drawIdeas = () => box.replaceChildren(...L.linkIdeas(s, v, mine, db.now, live && !db.live).map(i => h('section', { class: 'card idea' }, h('h2', {}, i.title), h('p', {}, i.why), h('dl', {}, [['Opening', i.hook], ['Length', i.length], ['Post on', i.post]].map(([a, b]) => h('div', {}, h('dt', {}, a), h('dd', {}, b)))), h('button', { class: 'btn', onclick: () => addPlan(i.title, mine.id) }, icon('plus', 16), 'Add to plan'))));
  drawIdeas();
  const when = t => `${weekday(t)} ${dayMonth(t)}, ${time(t)}`, watch = () => { const n = live ? (ch.handle.startsWith('@') ? ch.handle : 'https://youtube.com/channel/' + ch.id) : link.kind === 'channel' ? text : ch.name; if (L.parseLink(n).error) return toast('This is an example channel, so it cannot be watched yet.'); if (rivals.some(r => r.toLowerCase() === n.toLowerCase())) return toast('You already watch this channel.'); rivals = [n, ...rivals]; put('rivals', rivals); toast('Added to Channels to watch.'); };
  const why = v && L.reasons(v, s), age = v && C.ageHours(v, now);
  return h('div', {}, live ? s.done < 10 && h('p', { class: 'fake' }, h('b', {}, 'Few videos. '), `Only ${s.done} could be compared, so treat these results as a first hint.`) : h('p', { class: 'fake' }, h('b', {}, 'Example result. '), 'Your link was read correctly as a ' + link.kind + ', but these numbers are invented. Real ones appear once YouTube is connected.'),
    v && h('div', {}, h('div', { class: 'sub' }, h('div', {}, h('h2', {}, 'This video'), h('p', { class: 'muted' }, `${live ? 'Title' : 'Example title'}: "${v.title}". Posted ${dayFull(v.publishedAt)} at ${time(v.publishedAt)}.`))),
      h('section', { class: 'card stats', style: { 'margin-bottom': '16px' } }, stat('Views', short(v.views), h('span', { class: 'muted sm' }, `${x(v.views / s.usual)} this channel's usual`)), stat('Views per day', short(v.views / Math.max(1, age / 24)), h('span', { class: 'muted sm' }, `over ${Math.floor(age / 24)} days`)), stat('Likes', orNo(v.likes), v.likes !== null && v.views > 0 && h('span', { class: 'muted sm' }, `${pct(v.likes / v.views, 1)} of views`)), stat('Comments', orNo(v.comments)), stat('Length', length(v.duration))),
      h('section', { class: 'card', style: { 'margin-bottom': '16px' } }, h('div', { class: 'card-h' }, h('div', {}, h('h2', {}, 'What helped it and what did not'), h('p', {}, 'Each part compared with the usual views of the channel'))), h('div', { class: 'rows' }, why.map(r => h('div', { class: 'row' }, h('div', { class: 't' }, h('b', {}, r.label), h('span', {}, `${r.text}: ${r.n} video${r.n === 1 ? ', too few to trust' : 's'}`)), h('div', { class: 'n' }, h('b', {}, x(r.score)), h('span', {}, r.n === 1 ? 'one video only' : r.score >= 1.15 ? 'helped' : r.score < 0.85 ? 'held it back' : 'no real effect'))))))),
    h('div', { class: 'sub' }, h('div', { class: 'idrow' }, avatar(ch), h('div', {}, h('h2', {}, v ? 'The channel behind it' : ch.name), h('p', { class: 'muted' }, `${v && live ? ch.name + '. ' : ''}${ch.topic ? 'Topic: ' + ch.topic + '. ' : ''}${more ? 'Latest ' : ''}${s.done} videos compared.`))), h('button', { class: 'btn', onclick: watch }, icon('eye', 16), 'Watch this channel')),
    h('section', { class: 'card stats', style: { 'margin-bottom': '16px' } }, stat('Subscribers', orNo(ch.subscribers)), stat('Usual views', short(s.usual)), stat('Videos a week', s.perWeek.toFixed(1)), stat('Usual length', length(Math.round(s.medianLength))), stat('Biggest video', short(s.top[0].views))),
    h('div', { class: 'grid g21' }, card('When their videos do best', 'Views by day and hour posted, in your local time', heat(s.slots, C.DAYS, times, ['their usual views', 'views so far']), () => [['Slot', 'Result', 'Videos'], [...s.slots.list].sort((a, b) => b.score - a.score).map(q => [`${C.DAYS_LONG[q.day]}, ${C.blockName(q.block)}`, x(q.score), q.n])]),
      h('section', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', {}, 'Their posting habit')), slotRows(s.slots), h('p', { class: 'muted sm', style: { 'margin-top': '10px' } }, `Most common hour: ${time(new Date(2026, 0, 1, s.hour))} (${s.hourN} videos). Days used most: ${s.dayCount.slice(0, 3).map(d => d.name).join(', ')}.`))),
    h('div', { class: 'grid g2' }, h('section', { class: 'card' }, h('div', { class: 'card-h' }, h('div', {}, h('h2', {}, 'What they make'), h('p', {}, live ? 'Grouped by words that repeat in their titles, best result first' : 'Subjects, best result first'))), h('div', { class: 'rows' }, s.themes.map(t => h('div', { class: 'row' }, h('div', { class: 't' }, h('b', {}, t.name), h('span', {}, `${t.n} video${t.n === 1 ? '' : 's'}, ${pct(t.n / s.done)} of those compared`)), h('div', { class: 'n' }, h('b', {}, x(t.score)), h('span', {}, 'usual views')))))),
      h('section', { class: 'card' }, h('div', { class: 'card-h' }, h('h2', {}, 'What to learn from them')), h('ul', { class: 'tips' }, L.lessons(s).map(t => h('li', {}, icon('bulb'), t))))),
    h('section', { class: 'card', style: { 'margin-bottom': '16px' } }, h('div', { class: 'card-h' }, h('h2', {}, 'Their biggest videos')), h('div', { class: 'scroll' }, h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, ['Video', 'Posted', 'Subject', 'Length', 'Views', 'Against usual'].map((q, i) => h('th', { scope: 'col', class: i > 2 ? 'r' : null }, q)))), h('tbody', {}, s.top.map(q => h('tr', {}, h('td', { class: 'w' }, live ? h('a', { href: 'https://www.youtube.com/watch?v=' + encodeURIComponent(q.id), target: '_blank', rel: 'noopener noreferrer' }, q.title) : q.title), h('td', {}, when(q.publishedAt)), h('td', {}, q.theme), h('td', { class: 'r' }, length(q.duration)), h('td', { class: 'r' }, short(q.views)), h('td', { class: 'r' }, x(q.views / s.usual)))))))),
    h('div', { class: 'sub' }, h('div', {}, h('h2', {}, 'Ideas for your channel'), h('p', { class: 'muted' }, 'Use the subject and the timing, not their story or character.')), pick('Your channel', db.channels.map(q => [q.id, q.name]), mine.id, id => { mine = byId(id); drawIdeas(); })), box);
}
const missing = t => h('div', {}, head('Not found', t, h('a', { class: 'btn', href: '#/' }, 'Go to all channels')));

// ---------- shell
const closeDialogs = () => document.querySelectorAll('dialog').forEach(x => x.remove());
function openDialog(d) { closeDialogs(); document.body.append(d); d.addEventListener('close', () => d.remove()); d.showModal(); }
function addChannel() {
  const name = h('input', { id: 'cn', required: true, maxlength: 60, placeholder: 'My new channel' }), topic = h('select', { id: 'ct' }, D.TOPICS.map(t => h('option', {}, t)));
  if (loginReady) return connectDialog();
  const d = h('dialog', { 'aria-labelledby': 'dt' }, h('h2', { id: 'dt' }, 'Add a channel'),
    h('p', { class: 'muted', style: { margin: '6px 0 14px' } }, 'To connect a real channel, first add the Google client ID and secret to the settings.'), h('button', { class: 'btn', disabled: true, style: { width: '100%', 'white-space': 'normal' } }, 'Connect with Google (not set up yet)'), h('hr'),
    h('form', { onsubmit: e => { e.preventDefault(); const n = name.value.trim(); if (!n) return; let slot = 0; while (specs.some(s => s.slot === slot)) slot++; const id = 'c' + Date.now(); specs = [...specs, { id, name: n, handle: '@' + (n.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '') || 'channel'), topic: topic.value, scale: 4000 + Math.random() * 22000, cadence: 3 + Math.random() * 3, slot }]; put('channels', specs); db = D.load(specs); d.close(); go('/channel/' + id); toast(`${n} added with sample numbers.`); } },
      h('label', { for: 'cn' }, 'Or try one with sample numbers'), name, h('label', { for: 'ct' }, 'Topic'), topic, h('div', { class: 'tools' }, h('button', { class: 'btn', type: 'button', onclick: () => d.close() }, 'Cancel'), h('button', { class: 'btn gold' }, 'Add channel'))));
  openDialog(d); name.focus();
}
function connectDialog() {
  const go = h('button', { class: 'btn gold', onclick: async () => { go.disabled = true; const r = await act('connect'); if (r.url) location.href = r.url; else { go.disabled = false; toast(r.message); } } }, 'Continue to Google');
  const d = h('dialog', {}, h('h2', {}, 'Connect a channel'), h('p', { class: 'muted', style: { 'margin-top': '8px' } }, 'Sign in with the Google account that owns the channel. This dashboard can only read your numbers. It cannot post, change or delete anything.'),
    h('p', { class: 'muted', style: { 'margin-top': '10px' } }, 'Google will say the app is not verified, because it is your own private app. Choose Advanced, then continue, and tick both permissions.'), h('div', { class: 'tools' }, h('button', { class: 'btn', onclick: () => d.close() }, 'Cancel'), go));
  openDialog(d);
}
const FAILED = { login_expired: 'The sign-in took too long or was opened in another browser.', login_denied: 'Google sign-in was cancelled.', login_scopes: 'Both permissions are needed. Connect again and tick both boxes.', login_client: 'Google did not accept the sign-in settings. Check the client ID and secret.', no_channel: 'That Google account has no YouTube channel.', login_setup: 'Google sign-in is not set up yet.', storage: 'The database is not set up.', analytics: 'YouTube refused. Check that YouTube Data API v3 and YouTube Analytics API are both enabled.' };
function connected(id = '') {
  if (id.startsWith('error-')) return h('div', {}, head('The channel was not connected', FAILED[id.slice(6)] || 'Google did not answer. Try again in a minute.', h('button', { class: 'btn gold', onclick: addChannel }, 'Try again')));
  setTimeout(() => go('/'), 0);
  return h('div', {});
}
// Reads a newly connected channel for the first time.
async function firstRead(list) {
  root.replaceChildren(h('main', { class: 'main' }, head(`Reading ${list.map(c => c.name).join(' and ')} from YouTube`, 'The first time takes up to a minute. Please keep this page open.')));
  for (const c of list) { const r = await act('refresh', c.id); if (r.error) return problem(r.message, boot); }
  await boot(true);
}
const problem = (text, retry) => root.replaceChildren(h('main', { class: 'main' }, head('Something is not right', text, h('button', { class: 'btn gold', onclick: () => retry() }, 'Try again'))));
const trendsOf = ch => db.live ? (db.trends[ch.id] || []).map(t => ({ ...t, subject: t.title })) : db.trends[ch.topic];
async function loadTrends(ch) { const r = await readTrend(ch.words); if (r.error) { db.trends[ch.id] = []; ch.trendError = r.message; } else { db.trends[ch.id] = r.videos; ch.trendError = null; } }
function liveTrends() {
  return h('div', {}, head('Trending in your topics', 'Short videos from the last 7 days that match your search words, fastest first.'), db.channels.map(ch => {
    const words = h('input', { value: ch.words || '', maxlength: 80, required: true, placeholder: 'For example: funny 2d animation', 'aria-label': 'Search words for ' + ch.name }), list = db.trends[ch.id];
    const submit = async e => { e.preventDefault(); const w = words.value.trim(); if (!w) return; const r = await act('words', ch.id, { words: w }); if (r.error) return toast(r.message); ch.words = w; await loadTrends(ch); render(true); };
    return h('section', { class: 'card', style: { 'margin-bottom': '16px' } }, h('h2', { style: { 'margin-bottom': '10px' } }, ch.name), h('form', { class: 'add', onsubmit: submit }, words, h('button', { class: 'btn' }, 'Search')),
      ch.trendError ? h('p', { class: 'err' }, ch.trendError) : !ch.words ? h('p', { class: 'empty' }, 'Write what this channel is about, and the fastest videos on it appear here.') : !list ? h('p', { class: 'empty' }, 'Loading...') : !list.length ? h('p', { class: 'empty' }, 'Nothing found. Try fewer or simpler words.') :
        h('div', { class: 'rows' }, list.map(t => h('div', { class: 'row' }, h('div', { class: 't' }, h('a', { href: 'https://www.youtube.com/watch?v=' + encodeURIComponent(t.id), target: '_blank', rel: 'noopener noreferrer' }, h('b', {}, t.title)), h('span', {}, `${t.channel}, ${length(t.duration)}, posted ${ago(t.hours)} ago`)), h('div', { class: 'n' }, h('b', {}, short(t.views / t.hours) + ' / hour'), h('span', {}, short(t.views) + ' views')), h('button', { class: 'btn sq', title: 'Add my version to the plan', 'aria-label': `Add my version of "${t.title}" to the plan`, onclick: () => addPlan(`My version of "${t.title}"`, ch.id) }, icon('plus'))))));
  }));
}
function topNote() {
  if (!db.live) return h('div', { class: 'sample' }, 'Sample data. These numbers are made up to show the design.');
  const bad = db.channels.find(c => c.error);
  return bad ? h('div', { class: 'sample' }, bad.error === 'reconnect' ? `${bad.name} is no longer connected. Use Add channel to connect it again.` : `${bad.name}: ${FAILED[bad.error] || 'the last update from YouTube did not finish. It tries again by itself.'}`) : null;
}

const NAV = [['', 'home', 'All channels'], ['videos', 'video', 'Videos'], ['times', 'clock', 'Best time to post'], ['ideas', 'bulb', 'Content ideas'], ['trends', 'trend', 'Trending'], ['link', 'link', 'Check a link'], ['watch', 'eye', 'Channels to watch'], ['compare', 'swap', 'Compare'], ['plan', 'plan', 'Content plan']];
const PAGES = { '': overview, channel, video, videos, times: bestTimes, ideas, trends, watch: competitors, link: linkPage, compare, plan: planner, connected };
const brand = () => h('a', { class: 'brand', href: '#/' }, h('img', { src: 'img/mimo.png', alt: '' }), 'YT Dashboard');
function render(keep) {
  if (!db) return;
  const [, page = '', id] = location.hash.replace('#', '').split('/'), y = scrollY, sideY = root.querySelector('.side')?.scrollTop || 0;
  const cur = page === 'channel' ? id : page === 'video' ? db.channels.find(c => c.videos.some(v => v.id === id))?.id : null;
  const link = (href, on, ...k) => h('a', { class: 'nav' + (on ? ' on' : ''), href: '#/' + href, 'aria-current': on ? 'page' : null }, k);
  const theme = () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = t; try { localStorage.setItem('rd.theme', t); } catch {} };
  const toggle = o => root.classList.toggle('open', o);
  const main = h('main', { class: 'main', id: 'main' }, h('div', { class: keep ? '' : 'view' }, (PAGES[page] || (() => missing('That page does not exist.')))(id)));
  toggle(false);
  root.replaceChildren(topNote() || '', h('div', { class: 'topbar' }, brand(), h('button', { class: 'btn sq', 'aria-label': 'Open menu', onclick: () => toggle(true) }, icon('menu'))), h('div', { class: 'shade', onclick: () => toggle(false) }),
    h('div', { class: 'shell' }, h('nav', { class: 'side', 'aria-label': 'Main' }, brand(), NAV.map(([p, ic, n]) => link(p, p === page, icon(ic), h('span', { class: 'nm' }, n))), h('div', { class: 'side-t' }, 'Your channels'), db.channels.map(c => link('channel/' + c.id, c.id === cur, avatar(c), h('span', { class: 'nm' }, c.name))), h('button', { class: 'nav', onclick: addChannel }, icon('plus'), 'Add channel'), h('div', { class: 'grow' }), h('button', { class: 'nav', onclick: theme }, icon('sun'), 'Light or dark')), main));
  root.querySelector('.side').scrollTop = sideY;
  document.title = (main.querySelector('h1')?.textContent || 'YT Dashboard') + ' | YT Dashboard';
  scrollTo(0, keep ? y : 0);
}
addEventListener('hashchange', () => { closeDialogs(); render(); });
addEventListener('keydown', e => { if (e.key === 'Escape') root.classList.remove('open'); });
async function boot(again) {
  if (!db) root.replaceChildren(h('main', { class: 'main' }, h('p', { class: 'empty', style: { 'padding-top': '40px' } }, 'Loading...')));
  const d = await readOwn();
  if (d.error === 'password') return root.replaceChildren(h('main', { class: 'main', style: { 'padding-top': '60px', 'max-width': '560px' } }, askPassword('Enter the site password', boot)));
  if (d.error && d.error !== 'none') return problem(d.message, boot);
  loginReady = !!d.ready;
  if (!d.channels?.length) { db = D.load(specs); return render(); }
  const slots = get('slots', {});
  const next = shapeOwn(d, id => { if (slots[id] === undefined) { let n = 0; while (Object.values(slots).includes(n)) n++; slots[id] = n; } return slots[id]; });
  put('slots', slots);
  if (next.waiting.length && !again) return firstRead(next.waiting);
  if (!next.channels.length) return problem('YouTube has not sent this channel yet.', boot);
  db = next; render();
  await Promise.all(db.channels.filter(c => c.words).map(loadTrends));
  if (/^#\/(trends|ideas|channel)/.test(location.hash)) render(true);
}
// Fresh numbers while the page stays open, unless something is being typed or read in a window.
setInterval(async () => {
  if (!db?.live || document.hidden || document.querySelector('dialog') || document.activeElement?.matches('input,select')) return;
  const d = await readOwn(); if (d.error || !d.channels?.length) return;
  const old = db; db = { ...shapeOwn(d, id => get('slots', {})[id] ?? 0), trends: old.trends }; if (!/^#\/(link|video)/.test(location.hash)) render(true);
}, 10 * 60e3);
boot();
