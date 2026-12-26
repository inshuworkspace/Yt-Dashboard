// "Check a link": read a YouTube link and study the channel or video behind it.
// Uses only what YouTube shows publicly: titles, post times, lengths, views, likes, comments.
import * as C from './calc.js';

export function parseLink(text) {
  let t = text.trim();
  if (/^@[\p{L}\p{N}._-]{2,60}$/u.test(t)) return { kind: 'channel', key: t };
  if (!/^https?:\/\//i.test(t)) t = 'https://' + t;
  let u; try { u = new URL(t); } catch { return { error: 'That does not look like a link. Copy it from YouTube and paste it here.' }; }
  const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  let parts; try { parts = u.pathname.split('/').filter(Boolean).map(decodeURIComponent); } catch { parts = []; }
  const vid = id => /^[\w-]{11}$/.test(id || '') ? { kind: 'video', key: id } : { error: 'This video link is not complete. Copy it again with the Share button.' };
  if (host === 'youtu.be') return vid(parts[0]);
  if (host !== 'youtube.com') return { error: 'Only YouTube links work here for now.' };
  if (parts[0] === 'watch') return vid(u.searchParams.get('v'));
  if (['shorts', 'live', 'embed'].includes(parts[0])) return vid(parts[1]);
  if (parts[0]?.startsWith('@') && parts[0].length > 2) return { kind: 'channel', key: parts[0] };
  if (['channel', 'c', 'user'].includes(parts[0]) && parts[1]) return { kind: 'channel', key: parts[1] };
  return { error: 'Paste a link to one video or one channel.' };
}

export const x = n => (n < 100 ? n.toFixed(1) : Math.round(n).toLocaleString('en')) + 'x';
const LENGTHS = [['Under 30 seconds', 0, 30], ['30 to 60 seconds', 30, 60], ['1 to 3 minutes', 60, 180], ['3 to 10 minutes', 180, 600], ['Over 10 minutes', 600, 1e9]];
export const OTHER = 'Everything else';
const HOOKS = {
  sequel: 'Start on the exact moment the first one ended.',
  subject: 'Show the problem in the first second, before any explanation.',
  flip: 'Open with what everyone expects, then break it within 3 seconds.',
};

export function study(ch, now) {
  // Outsiders cannot see first-day views, so finished videos are compared by total views.
  const views = v => C.ageHours(v, now) >= 72 ? v.views : null;
  const done = ch.videos.filter(v => views(v) !== null), usual = C.median(done.map(v => v.views)) || 1;
  const slots = C.slots(ch, views), themes = C.themeScores(ch, views);
  const lengths = LENGTHS.map(([name, a, b]) => { const g = done.filter(v => v.duration >= a && v.duration < b); return { name, n: g.length, score: C.median(g.map(v => v.views)) / usual }; }).filter(l => l.n);
  // Busy channels: the list we have may cover less than 8 weeks, so divide by the time it does cover.
  const oldest = Math.max(...ch.videos.map(v => C.ageHours(v, now))) / 168, weeks = Math.max(1, Math.min(8, oldest)), month = ch.videos.filter(v => C.ageHours(v, now) <= weeks * 168);
  const count = {}; ch.videos.forEach(v => { const h = new Date(v.publishedAt).getHours(); count[h] = (count[h] || 0) + 1; });
  const hour = +Object.entries(count).sort((a, b) => b[1] - a[1])[0][0];
  const dayCount = C.DAYS_LONG.map((name, d) => ({ name, n: ch.videos.filter(v => new Date(v.publishedAt).getDay() === d).length })).sort((a, b) => b.n - a.n);
  const top = [...done].sort((a, b) => b.views - a.views).slice(0, 5);
  return { usual, slots, themes, lengths, perWeek: month.length / weeks, hour, hourN: count[hour], dayCount, top, words: C.sum(ch.videos, v => v.title.split(/\s+/).length) / ch.videos.length, medianLength: C.median(ch.videos.map(v => v.duration)), done: done.length };
}

export function reasons(v, s) {
  const out = [], at = new Date(v.publishedAt), th = s.themes.find(t => t.name === v.theme);
  const slot = s.slots.list.find(c => c.day === at.getDay() && c.block === Math.floor(at.getHours() / 3)), len = s.lengths.find((l, i) => { const L = LENGTHS.find(q => q[0] === l.name); return v.duration >= L[1] && v.duration < L[2]; });
  const add = (label, o, text) => o && out.push({ label, score: o.score, n: o.n, text });
  if (v.theme !== OTHER) add('Subject', th, `"${v.theme}" videos on this channel`);
  add('Posting time', slot, `Videos posted ${C.DAYS_LONG[at.getDay()]}, ${C.blockName(Math.floor(at.getHours() / 3))}`);
  add('Length', len, `Videos ${len?.name.toLowerCase()}`);
  return out;
}

export function linkIdeas(s, video, mine, now, live) {
  const out = [], theirs = s.slots.best[0], slot = live ? theirs : C.nextSlot(mine, now), len = [...s.lengths].filter(l => l.n >= 3).sort((a, b) => b.score - a.score)[0];
  const post = slot ? `${C.DAYS_LONG[slot.day]}, ${C.blockName(slot.block)} (${live ? 'their best time; yours comes once your channel is connected' : 'your own best time'})` : 'Any evening until you have more videos to compare';
  const add = (title, why, hook) => out.push({ title, why, hook, post, length: len ? len.name : '30 to 60 seconds' });
  if (video) {
    add(`Your version of "${video.title}"`, `It has ${x(video.views / s.usual)} this channel's usual views.`, HOOKS.subject);
    add(`"${video.title}", but everything goes wrong the other way`, 'Same subject, opposite ending, so it does not feel copied.', HOOKS.flip);
  }
  s.themes.filter(t => t.n >= 3 && t.score >= 1 && t.name !== OTHER).slice(0, 2).forEach(t => add(`A "${t.name}" video with your own character or voice`, `This subject gets ${x(t.score)} their usual views (${t.n} videos).`, HOOKS.subject));
  s.top.filter(v => v !== video).slice(0, video ? 1 : 2).forEach(v => add(`What happens after "${v.title}"`, `One of their biggest videos, ${x(v.views / s.usual)} their usual views.`, HOOKS.sequel));
  return out;
}

export function lessons(s) {
  const out = [], best = s.slots.best[0], real = s.themes.filter(t => t.n >= 3 && t.name !== OTHER), good = real[0], bad = real[real.length - 1], len = [...s.lengths].filter(l => l.n >= 3).sort((a, b) => b.score - a.score)[0];
  out.push(`They post about ${s.perWeek.toFixed(1)} videos a week, most often on ${s.dayCount[0].name}.`);
  if (best) out.push(`Their strongest slot is ${C.DAYS_LONG[best.day]}, ${C.blockName(best.block)}, at ${x(best.score)} their usual views (${best.n} videos).`);
  if (good) out.push(`"${good.name}" is their best subject at ${x(good.score)} usual.`);
  if (bad && bad !== good && bad.score < 0.9) out.push(`Skip "${bad.name}". It gets only ${x(bad.score)} their usual views.`);
  if (len) out.push(`${len.name} works best for them, at ${x(len.score)} usual (${len.n} videos).`);
  out.push(`Their titles are about ${Math.round(s.words)} words long.`);
  return out;
}
