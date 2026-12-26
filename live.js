// Real public YouTube data, through our own server. The key never reaches the browser.
const cache = new Map();
let password = ''; try { password = sessionStorage.getItem('rd.pw') || ''; } catch {}
export function setPassword(p) { password = p; try { sessionStorage.setItem('rd.pw', p); } catch {} }

export const passwordHeader = () => password ? { 'X-Site-Password': encodeURIComponent(password) } : {};

// Resolves to {ok:true,...data}, {sample:true} when no key is set up, or {error,message}.
export async function fetchLink(link, brief) {
  const id = link.kind + link.key + (brief ? '|b' : ''), hit = cache.get(id);
  if (hit && Date.now() - hit.t < 10 * 60e3) return hit.v;
  let r, body;
  try {
    r = await fetch('api/link?' + new URLSearchParams({ kind: link.kind, key: link.key, ...(brief ? { brief: 1 } : {}) }), { headers: passwordHeader() });
    body = await r.json();
  } catch { return r && r.status === 404 ? { sample: true } : { error: 'offline', message: 'The site could not reach its server. Check your internet and try again.' }; }
  if (body.error === 'not_configured') return { sample: true };
  if (!r.ok) return body;
  const v = { ok: true, ...prepare(body) };
  cache.set(id, { t: Date.now(), v });
  return v;
}

const STOP = new Set(('the a an and or of to in on for with is are was be it its this that these those i my me we our you your he she his her they their at by from as not no do does did how why what when who which will can just so if but vs ft feat new video videos short shorts youtube viral trending funny part ep episode official full hd ' +
  'ka ki ke ko se me mai mein hai hain ho ye yeh wo woh aur kya kyu nahi bhi to tha thi ne par wala wali').split(' '));
const wordsOf = t => [...new Set((t.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || []).filter(w => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w)))];

// Public data has no "subject", so videos are grouped by words that keep coming back in titles.
export function group(videos, ownName = '') {
  // The channel's own name in a title says nothing about the subject.
  const own = ownName.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), words = t => wordsOf(t).filter(w => !own.includes(w));
  const count = new Map();
  videos.forEach(v => words(v.title).forEach(w => count.set(w, (count.get(w) || 0) + 1)));
  const max = videos.length * 0.6;
  const keep = new Set([...count].filter(([, n]) => n >= 3 && n <= max).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([w]) => w));
  videos.forEach(v => { v.theme = words(v.title).filter(w => keep.has(w)).sort((a, b) => count.get(b) - count.get(a))[0] || 'Everything else'; });
}
function prepare(d) {
  const videos = d.videos.map(v => ({ ...v, publishedAt: Date.parse(v.publishedAt) })).sort((a, b) => b.publishedAt - a.publishedAt);
  group(videos, d.channel.name);
  return { now: d.now, more: d.more, channel: { ...d.channel, slot: 3, videos }, video: videos.find(v => v.id === d.videoId) || null };
}
