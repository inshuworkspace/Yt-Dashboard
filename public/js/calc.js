// All calculations. Nothing here knows whether the data is sample or live.
const HOUR = 3600e3;
export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const sum = (a, f = x => x) => a.reduce((s, x) => s + f(x), 0);
export function median(a) {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function period(ch, days, field) {
  const now = sum(ch.daily.slice(-days), d => d[field]);
  const before = sum(ch.daily.slice(-2 * days, -days), d => d[field]);
  return { now, before, change: before ? now / before - 1 : null };
}
export function periodAll(chs, days, field) {
  const p = chs.map(c => period(c, days, field));
  const now = sum(p, x => x.now), before = sum(p, x => x.before);
  return { now, before, change: before ? now / before - 1 : null };
}

export const ageHours = (v, now) => (now - v.publishedAt) / HOUR;

// Views at h hours after posting. null when the video is younger than that.
export function viewsAt(v, h) {
  const p = v.points;
  if (v.sparse && h < p[p.length - 1].h) return null;
  if (h > p[p.length - 1].h) return null;
  const i = p.findIndex(x => x.h >= h);
  if (p[i].h === h || i === 0) return p[i].views;
  const a = p[i - 1], b = p[i];
  return Math.round(a.views + (b.views - a.views) * (h - a.h) / (b.h - a.h));
}

// Like viewsAt, but only where a real reading was taken within an hour of that time.
export function reading(v, h) {
  if (!v.snaps) return v.tracked ? viewsAt(v, h) : null;
  if (h === 0) return 0;
  const s = v.snaps.reduce((a, b) => !a || Math.abs(b[0] - h) < Math.abs(a[0] - h) ? b : a, null);
  return s && Math.abs(s[0] - h) <= 1.1 ? s[1] : null;
}

// How a video compares with the channel's usual video at the same age.
export function pace(v, ch, now) {
  const h = Math.min(ageHours(v, now), 168);
  if (h < 5) return null;
  const others = ch.videos.filter(o => o.id !== v.id && (h >= 24 || o.tracked)).map(o => viewsAt(o, h)).filter(x => x !== null).slice(0, 30);
  if (others.length < 4) return null;
  const usual = median(others);
  return usual ? { ratio: viewsAt(v, h) / usual, usual, hours: h, n: others.length } : null;
}
export function status(p, age = 0) {
  if (!p) return { key: 'new', label: age < 24 ? 'Too early' : 'Too few videos' };
  if (p.ratio >= 2.5) return { key: 'hot', label: 'Taking off' };
  if (p.ratio >= 1.2) return { key: 'up', label: 'Above usual' };
  if (p.ratio >= 0.75) return { key: 'ok', label: 'Usual' };
  return { key: 'low', label: 'Below usual' };
}

// Score of a posting slot = median views in it / channel median. Default measure: first 24 hours.
const firstDay = v => viewsAt(v, 24);
export function slots(ch, measure = firstDay) {
  const done = ch.videos.map(v => ({ v, x: measure(v) })).filter(o => o.x !== null);
  const usual = median(done.map(o => o.x)) || 1;
  const cells = {};
  for (const o of done) {
    const d = new Date(o.v.publishedAt), k = d.getDay() + '-' + Math.floor(d.getHours() / 3);
    (cells[k] = cells[k] || []).push(o.x);
  }
  const list = Object.entries(cells).map(([k, a]) => {
    const [day, block] = k.split('-').map(Number);
    return { day, block, n: a.length, score: median(a) / usual, views: median(a) };
  });
  const best = list.filter(c => c.n >= 2 && c.score > 1).sort((a, b) => b.score - a.score).slice(0, 3);
  return { usual, list, best, total: done.length };
}
export function blockName(b) {
  const f = h => ((h + 11) % 12 + 1) + (h % 24 < 12 ? ' AM' : ' PM');
  return f(b * 3) + ' to ' + f(b * 3 + 3);
}
export function nextSlot(ch, now) {
  const best = slots(ch).best;
  let win = null;
  for (const s of best) {
    const d = new Date(now); d.setHours(s.block * 3, 0, 0, 0);
    d.setDate(d.getDate() + ((s.day - d.getDay() + 7) % 7));
    if (d <= now) d.setDate(d.getDate() + 7);
    if (!win || d < win.at) win = { ...s, at: d };
  }
  return win;
}

export function themeScores(ch, measure = firstDay) {
  const done = ch.videos.map(v => ({ t: v.theme, x: measure(v) })).filter(o => o.x !== null);
  const usual = median(done.map(o => o.x)) || 1, by = {};
  done.forEach(o => (by[o.t] = by[o.t] || []).push(o.x));
  return Object.entries(by).map(([name, a]) => ({ name, n: a.length, score: median(a) / usual, views: median(a) })).sort((a, b) => b.score - a.score);
}

export function mixOf(videos, field) {
  const by = {}, total = sum(videos, v => v.views) || 1;
  videos.forEach(v => v[field].forEach(s => by[s.name] = (by[s.name] || 0) + s.share * v.views));
  return Object.entries(by).map(([name, x]) => ({ name, views: Math.round(x), share: x / total })).sort((a, b) => b.share - a.share);
}

export function hotVideos(chs, now) {
  return chs.flatMap(ch => ch.videos.filter(v => ageHours(v, now) <= 168).map(v => ({ v, ch, p: pace(v, ch, now) })))
    .filter(o => o.p && o.p.ratio >= 2.5).sort((a, b) => b.p.ratio - a.p.ratio);
}

const BANK = {
  'Comedy animation': {
    'Lazy life': ['The alarm rings, he says "5 more minutes" and wakes up in 2094', 'The charger is 2 metres away and he builds a machine to reach it'],
    'Work and jobs': ['He falls asleep in the interview. The company sells mattresses. Hired', 'He gets a job as a mannequin and is employee of the month'],
    'Gaming': ['The game is finally installed. There is a 300 GB update', 'He pauses an online game to answer his mother'],
    'Family': ['"Home in 2 minutes": he cleans the whole house at the speed of light', 'Guests arrive, so he pretends to be furniture'],
    'Food': ['He orders food to the sofa from his own kitchen'],
  },
};
const DATES = [[0, 1, 'New Year'], [1, 14, "Valentine's Day"], [3, 1, 'April Fools'], [9, 31, 'Halloween'], [11, 25, 'Christmas']];

// Rule-based ideas. Each one carries the number it came from.
export function ideas(ch, trends, now) {
  const out = [], themes = themeScores(ch).filter(t => t.name !== 'Everything else'), x = n => n.toFixed(1) + 'x';
  const top = themes.filter(t => t.n >= 3).slice(0, 2);
  const slot = slots(ch).best[0];
  top.forEach((t, i) => {
    const bank = (BANK[ch.topic] || {})[t.name] || ['A new "' + t.name + '" video with a stronger first 2 seconds'];
    bank.slice(0, i ? 1 : 2).forEach(title => out.push({ title, tag: t.name, kind: 'Your best subject', why: `"${t.name}" videos get ${x(t.score)} your usual first-day views (${t.n} videos).` }));
  });
  const star = ch.videos.map(v => ({ v, p: pace(v, ch, now) })).filter(o => o.p && ageHours(o.v, now) < 60 * 24).sort((a, b) => b.p.ratio - a.p.ratio)[0];
  if (star && star.p.ratio > 1.3) out.push({ title: `Make a sequel to "${star.v.title}"`, tag: star.v.theme, kind: 'Follow-up', why: `It ran at ${x(star.p.ratio)} the views your videos usually have at the same age.` });
  (trends || []).slice(0, 2).forEach(t => out.push({ title: `Your own take on "${t.subject}"`, tag: t.subject, kind: 'Trending now', why: `A video on this is getting about ${Math.round(t.views / t.hours).toLocaleString('en')} views an hour in your topic.` }));
  const d0 = new Date(now); d0.setHours(0, 0, 0, 0);
  const next = DATES.map(([m, d, name]) => {
    const at = new Date(d0.getFullYear(), m, d); if (at < d0) at.setFullYear(at.getFullYear() + 1);
    return { name, days: Math.round((at - d0) / 864e5) };
  }).sort((a, b) => a.days - b.days)[0];
  if (next.days <= 45) out.push({ title: `A ${next.name} video`, tag: next.name, kind: 'Coming up', why: next.days ? `${next.name} is in ${next.days} day${next.days === 1 ? '' : 's'}. Post one or two days before.` : `${next.name} is today.` });
  const weak = themes.filter(t => t.n >= 3).pop();
  if (ch.handle && /mimo/i.test(ch.name + ch.handle) && !BANK[ch.topic]) Object.entries(BANK['Comedy animation']).forEach(([tag, list]) => out.push({ title: list[0], tag, kind: 'Story for MIMO', why: 'Written for his lazy character, not taken from your numbers.' }));
  const tips = [];
  if (slot) tips.push(`Post on ${DAYS_LONG[slot.day]} between ${blockName(slot.block)}. Those videos get ${x(slot.score)} your usual first day.`);
  if (weak && weak.score < 0.9) tips.push(`"${weak.name}" is your weakest subject at ${x(weak.score)} usual. Make fewer of these for now.`);
  const lens = [['under 30 seconds', 0, 30], ['30 to 45 seconds', 30, 45], ['over 45 seconds', 45, 999]].map(([n, a, b]) => {
    const g = ch.videos.filter(v => v.duration >= a && v.duration < b).map(v => viewsAt(v, 24)).filter(q => q !== null);
    return { n, c: g.length, m: median(g) };
  }).filter(l => l.c >= 4).sort((a, b) => b.m - a.m);
  if (lens.length > 1) tips.push(`Your videos ${lens[0].n} do best (${lens[0].c} videos compared).`);
  return { ideas: out, tips };
}
