// Your own connected channels: talks to /api/me and shapes the answer like the sample data.
import { passwordHeader, group } from './live.js';

const HOUR = 3600e3;
async function ask(path, body) {
  let r, d;
  try {
    r = await fetch('api/me' + path, { method: body ? 'POST' : 'GET', headers: { ...passwordHeader(), ...(body ? { 'X-Dashboard': '1', 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
    d = await r.json();
  } catch { return r && r.status === 404 ? { error: 'none' } : { error: 'offline', message: 'The site could not reach its server. Try again in a minute.' }; }
  return r.ok || d.error ? d : { error: 'offline', message: 'The server had a problem. Try again in a minute.' };
}
export const readOwn = () => ask('');
export const readVideo = id => ask('?video=' + encodeURIComponent(id));
export const readTrend = words => ask('?trend=' + encodeURIComponent(words));
export const act = (action, id, more) => ask('', { action, id, ...more });

const midnight = iso => { const [y, m, d] = iso.split('-').map(Number); return +new Date(y, m - 1, d); };
const isoDay = t => new Date(t).toLocaleDateString('en-CA');

export function shapeOwn(d, slotOf) {
  const now = d.now, list = d.channels.filter(c => !c.waiting);
  // Every channel ends on the same day, the last one YouTube has finished counting for all of them.
  const ends = list.map(c => c.daily?.length ? c.daily[c.daily.length - 1][0] : null).filter(Boolean).sort();
  const end = new Date(ends[0] ? midnight(ends[0]) : now - 72 * HOUR); end.setHours(0, 0, 0, 0);
  const channels = list.map(c => {
    const by = Object.fromEntries((c.daily || []).map(r => [r[0], r])), daily = [];
    for (let i = 189; i >= 0; i--) { const t = new Date(end); t.setDate(t.getDate() - i); const r = by[isoDay(t)]; daily.push({ t: +t, views: r?.[1] || 0, subs: r?.[2] || 0, minutes: r?.[3] || 0 }); }
    const videos = c.videos.map(v => {
      const at = Date.parse(v.publishedAt), age = (now - at) / HOUR, pts = [{ h: 0, views: 0 }, ...v.points.filter(p => p[0] > 0 && p[0] < age).map(([h, views]) => ({ h, views }))];
      pts.push({ h: age, views: Math.max(v.views, pts[pts.length - 1].views) });
      return { ...v, channelId: c.id, publishedAt: at, points: pts, sparse: pts.length < 3 && age > 30, tracked: v.snaps.length > 0 && v.snaps[0][0] <= 6 };
    }).sort((a, b) => b.publishedAt - a.publishedAt);
    group(videos, c.name);
    return { ...c, slot: slotOf(c.id), daily, videos, lastDay: +end };
  });
  return { now, live: true, channels, trends: {}, waiting: d.channels.filter(c => c.waiting) };
}

const SOURCE = { SHORTS: 'Shorts feed', SUBSCRIBER: 'Home and subscriptions', YT_SEARCH: 'YouTube search', YT_CHANNEL: 'Channel page', RELATED_VIDEO: 'Suggested videos', EXT_URL: 'Outside YouTube', NO_LINK_OTHER: 'Direct or unknown', NO_LINK_EMBEDDED: 'Other websites', NOTIFICATION: 'Notifications', PLAYLIST: 'Playlists', YT_OTHER_PAGE: 'Other YouTube pages', ADVERTISING: 'Ads', END_SCREEN: 'End screens', HASHTAGS: 'Hashtag pages', SOUND_PAGE: 'Shorts sound pages', SHORTS_CONTENT_LINKS: 'Links in Shorts', VIDEO_REMIXES: 'Remixes' };
const DEVICE = { MOBILE: 'Phone', DESKTOP: 'Computer', TABLET: 'Tablet', TV: 'TV', GAME_CONSOLE: 'Game console' };
const tidy = x => x[0] + x.slice(1).toLowerCase().replace(/_/g, ' ');
let regions; try { regions = new Intl.DisplayNames(['en'], { type: 'region' }); } catch {}
const NAME = { sources: k => SOURCE[k] || tidy(k), devices: k => DEVICE[k] || tidy(k), countries: k => { try { return k === 'ZZ' ? 'Unknown' : regions.of(k); } catch { return k; } } };
// [[code, views]] -> rows for the bar list, smaller ones folded together
export function shares(kind, rows, keep = 6) {
  const total = (rows || []).reduce((s, r) => s + r[1], 0);
  if (!total) return [];
  const out = rows.filter(r => r[1] > 0).map(([k, views]) => ({ name: NAME[kind](k), views, share: views / total }));
  if (out.length <= keep) return out;
  const rest = out.slice(keep - 1).reduce((s, r) => s + r.views, 0);
  return [...out.slice(0, keep - 1), { name: 'Everything else', views: rest, share: rest / total }];
}
