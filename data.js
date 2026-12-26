// SAMPLE DATA. Every number here is invented so the design can be reviewed.
// The live version replaces load() with a call to the server; the shape stays the same.
const HOUR = 3600e3, DAY = 24 * HOUR;

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = s => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0;

const THEMES = {
  'Comedy animation': [
    ['Lazy life', 1.5, ['5 more minutes', '1% battery', 'Too lazy to get up', 'The remote is 30 cm away', 'I will start Monday', 'Laundry day']],
    ['Work and jobs', 1.15, ['The job interview', 'First day at work', 'Boss said quick call', 'Working from home', 'My CV is one line']],
    ['Gaming', 1.9, ['When the download says 99%', 'One more match', 'Lag at the worst time', 'Mom unplugged the router']],
    ['Family', 1.2, ['Mom is coming home', 'Guests are here', 'Dad fixes the wifi', 'Who ate my food']],
    ['Food', 0.7, ['Cooking for the first time', 'Diet starts now', 'Midnight fridge visit']],
  ],
  'Gaming': [
    ['Funny moments', 1.6, ['He did not see it coming', 'Worst teammate ever', 'I pressed the wrong button', 'This door hates me']],
    ['Tips', 1.0, ['3 settings to change first', 'Stop doing this in ranked', 'Aim better in 5 minutes']],
    ['Challenges', 1.35, ['No jumping challenge', 'Only one bullet', 'Blindfolded round']],
    ['News', 0.75, ['Update explained in 30 seconds', 'What changed this season']],
  ],
  'Facts': [
    ['Space', 1.5, ['A day longer than a year', 'What space smells like', 'The coldest place we know']],
    ['Human body', 1.3, ['Why you yawn', 'Your bones are busy', 'Why your ears pop']],
    ['History', 0.9, ['The shortest war', 'A very strange tax', 'The great cheese race']],
  ],
  'Cooking': [
    ['Quick recipes', 1.5, ['5 minute noodles', 'One pan dinner', 'No oven dessert']],
    ['Street food', 1.4, ['Crispy fries at home', 'The perfect roll', 'Spicy corn cup']],
    ['Kitchen tips', 0.85, ['Stop storing onions like this', 'Sharper knife, no tools']],
  ],
  'Education': [
    ['Study tips', 1.4, ['Remember it the first time', 'The 25 minute trick', 'Notes that work']],
    ['Explained simply', 1.1, ['Inflation in 40 seconds', 'How wifi works', 'What is a black hole']],
    ['Exam season', 1.2, ['Night before the exam', 'Read the question twice']],
  ],
  'Vlog and lifestyle': [
    ['Day in my life', 1.2, ['A slow Sunday', 'Morning routine, honestly', 'Packing in 10 minutes']],
    ['Home', 1.0, ['Tiny room makeover', 'Desk reset']],
    ['Travel', 1.4, ['24 hours in a new city', 'The bus to nowhere']],
  ],
};
export const TOPICS = Object.keys(THEMES);

export const DEFAULT_SPECS = [
  { id: 'mimo', name: 'MIMO Does Nothing', handle: '@mimodoesnothing', topic: 'Comedy animation', avatar: 'img/mimo.png', scale: 21000, cadence: 3.6, slot: 0 },
  { id: 'second', name: 'Your second channel', handle: '@secondchannel', topic: 'Gaming', scale: 9000, cadence: 4.4, slot: 1 },
];

const curve = (v, h) => h <= 0 ? 0 : v.final * (1 - Math.exp(-Math.pow(h / v.tau, 0.85)));

function mix(r, base) {
  const w = base.map(([k, x]) => [k, x * (0.65 + r() * 0.7)]);
  const t = w.reduce((s, x) => s + x[1], 0);
  return w.map(([name, x]) => ({ name, share: x / t })).sort((a, b) => b.share - a.share);
}

function buildChannel(spec, now) {
  const r = rng(hash(spec.id + spec.topic));
  const themes = THEMES[spec.topic];
  const used = {}, videos = [];
  const midnight = new Date(now); midnight.setHours(0, 0, 0, 0);
  const slots = [[9, 0.65], [13, 0.85], [16, 1.05], [19, 1.6], [21, 1.3]];
  for (let d = 205, n = 0; d >= 0; d -= spec.cadence * (0.6 + r() * 0.8), n++) {
    const [name, boost, titles] = themes[Math.floor(r() * themes.length)];
    const [hr, hb] = slots[Math.min(4, Math.floor(r() * 5.6))];
    const at = new Date(midnight); at.setDate(at.getDate() - Math.floor(d));
    at.setHours(hr + (r() < 0.3 ? 1 : 0), Math.floor(r() * 12) * 5);
    if (at > now - 7 * HOUR) continue;
    const wk = [1.25, 0.85, 0.9, 0.95, 1.0, 1.3, 1.2][at.getDay()];
    const k = name + '|' + Math.floor(r() * titles.length);
    used[k] = (used[k] || 0) + 1;
    const title = titles[+k.split('|')[1]] + (used[k] > 1 ? ' (part ' + used[k] + ')' : '');
    const noise = Math.exp((r() + r() + r() - 1.5) * 0.95) * (r() < 0.06 ? 4.5 : 1);
    const v = {
      id: spec.id + '-' + n, channelId: spec.id, title, theme: name, publishedAt: +at,
      duration: 18 + Math.floor(r() * 40),
      final: spec.scale * boost * hb * wk * noise * (1.25 - d / 330), tau: 26 + r() * 40,
      subRate: 0.0022 + r() * 0.005, likeRate: 0.03 + r() * 0.05, avgPct: 0.58 + r() * 0.38,
    };
    videos.push(v);
  }
  // One recent upload doing clearly better than usual, so the alert can be seen.
  const fresh = videos.filter(v => now - v.publishedAt < 6 * DAY).pop() || videos[videos.length - 1];
  if (spec.id === 'mimo') fresh.final = spec.scale * 5.4;

  const trackFrom = now - 45 * DAY;
  for (const v of videos) {
    const age = (now - v.publishedAt) / HOUR;
    v.tracked = v.publishedAt >= trackFrom;
    v.points = [{ h: 0, views: 0 }];
    if (v.tracked) for (let h = 5; h <= Math.min(age, 168); h += 5) v.points.push({ h, views: Math.round(curve(v, h)) });
    for (let h = v.tracked ? 192 : 24; h <= Math.min(age, 28 * 24); h += 24) v.points.push({ h, views: Math.round(curve(v, h)) });
    v.views = Math.round(curve(v, age));
    v.points.push({ h: age, views: v.views });
    v.likes = Math.round(v.views * v.likeRate);
    v.comments = Math.round(v.views * v.likeRate * 0.06);
    v.shares = Math.round(v.views * v.likeRate * 0.11);
    v.subs = Math.round(v.views * v.subRate);
    v.subsDaily = [];
    for (let d = 0; d < Math.min(14, Math.floor(age / 24)); d++)
      v.subsDaily.push(Math.round((curve(v, d * 24 + 24) - curve(v, d * 24)) * v.subRate));
    v.sources = mix(r, [['Shorts feed', 74], ['YouTube search', 8], ['Channel page', 7], ['Subscriptions feed', 5], ['Suggested videos', 3], ['Outside YouTube', 3]]);
    v.countries = mix(r, [['Pakistan', 34], ['India', 27], ['United States', 12], ['United Arab Emirates', 6], ['United Kingdom', 5], ['Other countries', 16]]);
    v.devices = mix(r, [['Phone', 88], ['Computer', 6], ['Tablet', 4], ['TV', 2]]);
    const drop = 0.22 + r() * 0.2, end = Math.max(0.2, v.avgPct - 0.22);
    v.retention = Array.from({ length: 21 }, (_, i) => {
      const x = i / 20;
      return Math.min(1, (1 - drop) * Math.pow(1 - x, 0.5) * (1 - end) + end + drop * Math.exp(-x * 14) * (1 - end) + (r() - 0.5) * 0.012);
    });
  }
  const daily = [];
  for (let d = 190; d >= 1; d--) {
    const a = new Date(midnight); a.setDate(a.getDate() - d);
    const b = new Date(a); b.setDate(b.getDate() + 1);
    const row = { t: +a, views: 0, subs: 0, minutes: 0 };
    for (const v of videos) {
      const x = curve(v, (b - v.publishedAt) / HOUR) - curve(v, (a - v.publishedAt) / HOUR);
      row.views += x; row.subs += x * v.subRate; row.minutes += x * v.duration * v.avgPct / 60;
    }
    row.views = Math.round(row.views); row.subs = Math.round(row.subs); row.minutes = Math.round(row.minutes);
    daily.push(row);
  }
  videos.sort((a, b) => b.publishedAt - a.publishedAt);
  return { ...spec, videos, daily, themes: themes.map(t => t[0]), subscribers: Math.round(videos.reduce((s, v) => s + v.subs, 0) * 1.08) };
}

// Stand-in for the public data the server will fetch for a pasted link.
export function sampleForLink(link, topics) {
  const now = Math.floor(Date.now() / HOUR) * HOUR, r = rng(hash(link.key)), isVideo = link.kind === 'video';
  const ch = buildChannel({ id: 'link:' + link.key, name: isVideo ? 'Example channel' : link.key, handle: isVideo ? '@example' : link.key, topic: topics[Math.floor(r() * topics.length)], scale: 15000 + r() * 160000, cadence: 1.6 + r() * 2.4, slot: 3 }, now);
  const old = ch.videos.filter(v => now - v.publishedAt > 5 * DAY && now - v.publishedAt < 70 * DAY).sort((a, b) => b.views - a.views);
  return { now, channel: ch, video: isVideo ? old[Math.floor(r() * Math.min(4, old.length))] : null };
}

const TREND_SEEDS = {
  'Comedy animation': [['New year resolutions that last one day', 'New year', 38], ['When the alarm wins', 'Lazy life', 24], ['The family group chat', 'Family', 21], ['Trying to sleep before school starts again', 'Back to routine', 17], ['My phone at 1%', 'Lazy life', 12]],
  'Gaming': [['Waiting for the biggest release of the year', 'New releases', 41], ['My teammate went to eat', 'Funny moments', 26], ['One life, no map', 'Challenges', 19], ['Winter sale, zero money', 'Winter sale', 15], ['The tutorial boss', 'Funny moments', 9]],
};
function buildTrends(topic, now) {
  const r = rng(hash('trend' + topic));
  const seeds = TREND_SEEDS[topic] || THEMES[topic].flatMap(([n, b, t]) => t.slice(0, 2).map(x => [x, n, Math.round(b * 12)]));
  return seeds.slice(0, 5).map(([title, subject, k], i) => {
    const hours = 14 + Math.floor(r() * 90);
    return { title, subject, channel: 'Example channel ' + 'ABCDE'[i], hours, views: Math.round(k * 1000 * hours * (0.7 + r() * 0.5)), publishedAt: now - hours * HOUR };
  }).sort((a, b) => b.views / b.hours - a.views / a.hours);
}

export function sampleCompetitor(name, now = Date.now()) {
  const r = rng(hash(name.toLowerCase()));
  return { name, subscribers: Math.round(8000 + r() * 400000), perWeek: 2 + Math.floor(r() * 9), typical: Math.round(4000 + r() * 90000), best: Math.round(200000 + r() * 2e6), hour: 15 + Math.floor(r() * 7) };
}

export function load(specs) {
  const now = Math.floor(Date.now() / HOUR) * HOUR;
  const channels = specs.map(s => buildChannel(s, now));
  const trends = Object.fromEntries([...new Set(specs.map(s => s.topic))].map(t => [t, buildTrends(t, now)]));
  return { now, channels, trends };
}
