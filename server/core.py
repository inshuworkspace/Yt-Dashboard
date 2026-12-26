"""Your own channels: Google login, saved records, and the hourly collection. Standard library only.

Settings: YOUTUBE_API_KEY, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, SITE_PASSWORD, CRON_SECRET (Vercel),
and either DATA_DIR (this computer) or KV_REST_API_URL + KV_REST_API_TOKEN (Vercel).
"""
import datetime as dt, hashlib, hmac, json, os, re, secrets, threading, time
from concurrent.futures import ThreadPoolExecutor
from urllib.error import HTTPError, URLError
from urllib.parse import unquote, urlencode
from urllib.request import Request, urlopen

import youtube as link
from youtube import MESSAGES, Problem

AUTH = 'https://accounts.google.com/o/oauth2/v2/auth'
TOKEN = 'https://oauth2.googleapis.com/token'
REVOKE = 'https://oauth2.googleapis.com/revoke'
REPORTS = 'https://youtubeanalytics.googleapis.com/v2/reports'
SCOPES = ('https://www.googleapis.com/auth/youtube.readonly', 'https://www.googleapis.com/auth/yt-analytics.readonly')
HOUR = 3600
MESSAGES.update({
    'login_setup': (503, 'Google sign-in is not set up yet.'),
    'storage': (503, 'The database is not set up or did not answer.'),
    'reconnect': (409, 'Google ended the connection. Connect this channel again.'),
    'analytics': (502, 'YouTube Analytics refused. Check that YouTube Analytics API is enabled in Google Cloud.'),
    'login_expired': (400, 'The sign-in took too long or was opened in another browser. Try again.'),
    'login_denied': (400, 'Google sign-in was cancelled.'),
    'login_scopes': (400, 'Both permissions are needed. Connect again and tick both boxes.'),
    'login_client': (502, 'Google did not accept the sign-in settings. Check the client ID and secret.'),
    'no_channel': (404, 'That Google account has no YouTube channel.'),
    'forbidden': (403, 'Not allowed.'),
})


# ---------- storage: small JSON documents by name
class Files:
    lock = threading.Lock()

    def __init__(self, folder):
        self.folder = folder
        os.makedirs(folder, exist_ok=True)

    def path(self, key):
        return os.path.join(self.folder, re.sub(r'[^\w-]', '_', key) + '.json')

    def get(self, key):
        try:
            with open(self.path(key), encoding='utf-8') as f:
                return json.load(f)
        except FileNotFoundError:
            return None

    def set(self, key, value):
        with self.lock:
            tmp = self.path(key) + '.tmp'
            with open(tmp, 'w', encoding='utf-8') as f:
                json.dump(value, f, separators=(',', ':'))
            os.replace(tmp, self.path(key))  # a crash can never leave half a file

    def delete(self, key):
        try:
            os.remove(self.path(key))
        except FileNotFoundError:
            pass


class Redis:
    def __init__(self, url, token):
        self.url, self.token = url, token

    def run(self, *command):
        req = Request(self.url, json.dumps(command).encode(), {'Authorization': 'Bearer ' + self.token, 'Content-Type': 'application/json'})
        try:
            with urlopen(req, timeout=10) as r:
                return json.load(r).get('result')
        except (HTTPError, URLError, OSError, ValueError):
            raise Problem('storage')

    def get(self, key):
        v = self.run('GET', 'yt:' + key)
        return None if v is None else json.loads(v)

    def set(self, key, value):
        self.run('SET', 'yt:' + key, json.dumps(value, separators=(',', ':')))

    def delete(self, key):
        self.run('DEL', 'yt:' + key)


def database(env):
    """The address and token. Vercel's database add-on may name them in a few ways."""
    for a, b in (('KV_REST_API_URL', 'KV_REST_API_TOKEN'), ('REDIS_REST_URL', 'REDIS_REST_TOKEN')):
        for k in sorted(env):
            if k.endswith(a) and env[k] and env.get(k[:-len(a)] + b):
                return env[k], env[k[:-len(a)] + b]


def store(env):
    found = database(env)
    if found:
        return Redis(*found)
    if env.get('DATA_DIR') and not env.get('VERCEL'):
        return Files(env['DATA_DIR'])
    raise Problem('storage')


def move_in(env):
    """Copies this computer's records to the online database, once. Channels already there are left alone."""
    mark = os.path.join(env['DATA_DIR'], 'moved.json')
    if not database(env) or os.path.exists(mark) or not os.path.isdir(env['DATA_DIR']):
        return 0
    old, new = Files(env['DATA_DIR']), store(env)
    ids, moved = new.get('channels') or [], 0
    for cid in old.get('channels') or []:
        if cid not in ids:
            for k in ('channel:', 'view:', 'hist:'):
                value = old.get(k + cid)
                if value is not None:
                    new.set(k + cid, value)
            ids, moved = ids + [cid], moved + 1
            new.set('channels', ids)
    old.set('moved', True)
    return moved


# ---------- who may use the site
def check_password(headers, env):
    link.check_password(headers.get('X-Site-Password'), env)


def login_ready(env):
    return bool(env.get('GOOGLE_CLIENT_ID') and env.get('GOOGLE_CLIENT_SECRET') and env.get('YOUTUBE_API_KEY'))


def site_url(env):
    if env.get('SITE_URL'):
        return env['SITE_URL'].rstrip('/')
    if env.get('VERCEL_PROJECT_PRODUCTION_URL'):
        return 'https://' + env['VERCEL_PROJECT_PRODUCTION_URL']
    if not env.get('DATA_DIR'):
        raise Problem('login_setup')
    return 'http://localhost:' + env.get('PORT', '4173')


# ---------- Google login
def sign(text, env):
    # Only a page that already passed the password check can get a signed state.
    return hmac.new(env['GOOGLE_CLIENT_SECRET'].encode(), b'state:' + text.encode(), hashlib.sha256).hexdigest()


def login_url(env):
    if not login_ready(env):
        raise Problem('login_setup')
    body = '%d.%s' % (time.time(), secrets.token_urlsafe(24))
    state = body + '.' + sign(body, env)
    return state, AUTH + '?' + urlencode({
        'client_id': env['GOOGLE_CLIENT_ID'], 'redirect_uri': site_url(env) + '/api/auth', 'response_type': 'code', 'scope': ' '.join(SCOPES),
        'access_type': 'offline', 'prompt': 'consent select_account', 'state': state})


def token_call(url, **form):
    try:
        with urlopen(Request(url, urlencode(form).encode()), timeout=10) as r:
            return json.loads(r.read() or b'{}')
    except HTTPError as e:
        try:
            reason = json.load(e).get('error')
        except Exception:
            reason = ''
        raise Problem('reconnect' if reason == 'invalid_grant' else 'login_client' if e.code in (400, 401) else 'youtube')
    except (URLError, OSError, ValueError):
        raise Problem('youtube')


def finish_login(query, cookie_state, env):
    if not login_ready(env):
        raise Problem('login_setup')
    state = query.get('state', '')
    body, _, mark = state.rpartition('.')
    if not cookie_state or not hmac.compare_digest(state.encode(), cookie_state.encode()) or not hmac.compare_digest(mark.encode(), sign(body, env).encode()) or time.time() - int(body.split('.')[0]) > 900:
        raise Problem('login_expired')
    if query.get('error') or not query.get('code'):
        raise Problem('login_denied')
    t = token_call(TOKEN, code=query['code'], client_id=env['GOOGLE_CLIENT_ID'], client_secret=env['GOOGLE_CLIENT_SECRET'], redirect_uri=site_url(env) + '/api/auth', grant_type='authorization_code')
    if not set(SCOPES) <= set(t.get('scope', '').split()) or not t.get('refresh_token'):
        raise Problem('login_scopes')
    items = google(link.BASE + 'channels', t['access_token'], part='snippet', mine='true').get('items')
    if not items:
        raise Problem('no_channel')
    cid, db = items[0]['id'], store(env)
    old = db.get('channel:' + cid) or {}
    db.set('channel:' + cid, {'words': '', 'connectedAt': int(time.time()), **old, 'id': cid, 'refresh': t['refresh_token'], 'name': items[0]['snippet']['title']})
    ids = db.get('channels') or []
    if cid not in ids:
        db.set('channels', ids + [cid])
    return cid


def google(url, token, **params):
    try:
        with urlopen(Request(url + '?' + urlencode(params), headers={'Authorization': 'Bearer ' + token}), timeout=15) as r:
            return json.load(r)
    except HTTPError as e:
        if e.code == 401:
            raise Problem('reconnect')
        if e.code == 429:
            raise Problem('quota')
        raise Problem('analytics' if e.code in (400, 403) else 'youtube')
    except (URLError, OSError, ValueError):
        raise Problem('youtube')


def access(rec, env):
    return token_call(TOKEN, refresh_token=rec['refresh'], client_id=env['GOOGLE_CLIENT_ID'], client_secret=env['GOOGLE_CLIENT_SECRET'], grant_type='refresh_token')['access_token']


def disconnect(cid, env):
    db = store(env)
    rec = db.get('channel:' + cid)
    if rec:
        try:
            token_call(REVOKE, token=rec['refresh'])
        except Problem:
            pass  # already ended at Google
    for k in ('channel:', 'view:', 'hist:'):
        db.delete(k + cid)
    db.set('channels', [c for c in db.get('channels') or [] if c != cid])


# ---------- time. YouTube counts days in Pacific time.
def pacific(t):
    """Epoch seconds -> Pacific wall-clock datetime."""
    u = dt.datetime.fromtimestamp(t, dt.timezone.utc).replace(tzinfo=None)
    return u + dt.timedelta(hours=-7 if summer(u - dt.timedelta(hours=8)) else -8)


def summer(std):
    """US daylight saving, given Pacific standard time."""
    def sunday(month, n):
        d = dt.datetime(std.year, month, 1)
        return d + dt.timedelta(days=(6 - d.weekday()) % 7 + 7 * (n - 1))
    return sunday(3, 2) + dt.timedelta(hours=2) <= std < sunday(11, 1) + dt.timedelta(hours=1)


def day_end(date):
    """Epoch seconds at the end of a Pacific day."""
    d = dt.datetime.fromisoformat(date) + dt.timedelta(days=1)
    return int((d - dt.timedelta(hours=-7 if summer(d) else -8)).replace(tzinfo=dt.timezone.utc).timestamp())


def epoch(iso):
    return int(dt.datetime.fromisoformat(iso.replace('Z', '+00:00')).timestamp())


# ---------- reports
def report(token, start, end, metrics, dimensions='', **more):
    p = {'ids': 'channel==MINE', 'startDate': start, 'endDate': end, 'metrics': metrics, **more}
    if dimensions:
        p['dimensions'] = dimensions
    return google(REPORTS, token, **p).get('rows') or []


collecting = threading.Lock()


def collect(cid, env, force=False):
    """Adds a view count for every recent video, and refreshes the daily reports every 6 hours."""
    with collecting:
        db = store(env)
        rec = db.get('channel:' + cid)
        if not rec:
            raise Problem('not_found')
        view, hist = db.get('view:' + cid) or {}, db.get('hist:' + cid) or {}
        now = int(time.time())
        info = link.study('channel', cid, env['YOUTUBE_API_KEY'], 3)
        for v in info['videos']:
            h = hist.setdefault(v['id'], {'snaps': [], 'days': [], 'done': False})
            age, snaps = (now - epoch(v['publishedAt'])) / HOUR, h['snaps']
            if age <= 172 and (not snaps or age - snaps[-1][0] >= 0.4):
                snaps.append([round(age, 2), v['views']])
            elif age > 192 and len(snaps) > 40:  # finished: keep the readings nearest to every 5 hours
                h['snaps'] = sorted({tuple(min(snaps, key=lambda s: abs(s[0] - g))) for g in range(5, 173, 5)})
        view.update(info['channel'], videos=info['videos'], updatedAt=now, connectedAt=rec['connectedAt'], error=None)
        db.set('hist:' + cid, hist)  # saved first: these counts can never be fetched again
        if force or now - view.get('analyticsAt', 0) > 6 * HOUR - 300:
            try:
                analytics(view, hist, access(rec, env), now)
                view['analyticsAt'] = now
                db.set('hist:' + cid, hist)
            except Problem as e:
                view['error'] = str(e)
        db.set('view:' + cid, view)
        return view['error']


def soft(job, view, name):
    """One refused report must not hide the others."""
    try:
        return job.result()
    except Problem as e:
        if str(e) != 'analytics':
            raise
        view['missing'].append(name)
        return []


def analytics(view, hist, token, now):
    today = pacific(now).date()
    ago = lambda n: (today - dt.timedelta(days=n)).isoformat()
    end = today.isoformat()
    ids = [v['id'] for v in view['videos']]
    view['missing'] = []
    with ThreadPoolExecutor(6) as pool:
        daily = pool.submit(report, token, ago(200), end, 'views,subscribersGained,estimatedMinutesWatched', 'day', sort='day')
        sources = {n: pool.submit(report, token, ago(n + 2), end, 'views', 'insightTrafficSourceType', sort='-views') for n in (7, 28, 90)}
        first = pacific(min([epoch(v['publishedAt']) for v in view['videos']], default=now)).date().isoformat()
        totals = [pool.submit(report, token, first, end, 'views,subscribersGained,averageViewPercentage,shares', 'video', filters='video==' + ','.join(ids[i:i + 100]), sort='-views', maxResults=200) for i in range(0, len(ids), 100)]
        # New videos are refreshed every time; older ones are filled in once, 40 per run.
        todo = [v for v in sorted(view['videos'], key=lambda v: v['publishedAt'], reverse=True) if not hist[v['id']]['done']]
        new = [v for v in todo if now - epoch(v['publishedAt']) <= 33 * 24 * HOUR]
        wanted = new[:60] + [v for v in todo if v not in new][:40]

        def days(v):
            start = pacific(epoch(v['publishedAt'])).date()
            stop = min(today, start + dt.timedelta(days=28))
            return report(token, start.isoformat(), stop.isoformat(), 'views,subscribersGained', 'day', filters='video==' + v['id'], sort='day')
        jobs = [(v, pool.submit(days, v)) for v in wanted]
        view['daily'] = daily.result()
        view['sources'] = {str(n): soft(f, view, 'sources') for n, f in sources.items()}
        by = {r[0]: r for f in totals for r in soft(f, view, 'videos')}
        for v in view['videos']:
            r = by.get(v['id'])
            v['subs'], v['avgPct'], v['shares'] = (r[2], r[3] / 100, r[4]) if r else (None, None, None)
        for v, f in jobs:
            got = soft(f, view, 'days')
            hist[v['id']]['days'] = got or hist[v['id']]['days']
            hist[v['id']]['done'] = 'days' not in view['missing'] and now - epoch(v['publishedAt']) > 33 * 24 * HOUR


def points(v, h):
    """[[hours after posting, total views]] from our own readings, then from daily reports where we have none."""
    t0, total, out = epoch(v['publishedAt']), 0, []
    snaps = [list(s) for s in h['snaps']]
    first = snaps[0][0] if snaps else 1e9
    last = snaps[-1][0] if snaps else -1
    for date, views, _ in h['days']:
        total += views
        at = (day_end(date) - t0) / HOUR
        if at < first or at > last:
            out.append([round(at, 2), total])
    out = sorted(out + snaps)
    top = 0
    for p in out:  # the two sources differ slightly; a total never goes down
        top = p[1] = max(top, p[1])
    return out


def overview(env):
    if not login_ready(env):
        return {'ready': False, 'channels': []}
    db, out = store(env), []
    for cid in db.get('channels') or []:
        rec, view, hist = db.get('channel:' + cid), db.get('view:' + cid), db.get('hist:' + cid) or {}
        if not rec:
            continue
        if not view:
            out.append({'id': cid, 'name': rec['name'], 'waiting': True})
            continue
        for v in view['videos']:
            h = hist.get(v['id'], {'snaps': [], 'days': []})
            v['points'], v['snaps'], v['subsDaily'] = points(v, h), h['snaps'], [d[2] for d in h['days'][:14]]
        view['words'] = rec['words']
        out.append(view)
    return {'ready': True, 'channels': out, 'now': int(time.time() * 1000)}


def video_detail(vid, env):
    db = store(env)
    for cid in db.get('channels') or []:
        v = next((x for x in (db.get('view:' + cid) or {}).get('videos', []) if x['id'] == vid), None)
        if v:
            break
    else:
        raise Problem('not_found')
    token = access(db.get('channel:' + cid), env)
    start, end, only = pacific(epoch(v['publishedAt'])).date().isoformat(), pacific(time.time()).date().isoformat(), 'video==' + vid
    with ThreadPoolExecutor(4) as pool:
        jobs = {'sources': pool.submit(report, token, start, end, 'views', 'insightTrafficSourceType', filters=only, sort='-views'),
                'countries': pool.submit(report, token, start, end, 'views', 'country', filters=only, sort='-views', maxResults=25),
                'devices': pool.submit(report, token, start, end, 'views', 'deviceType', filters=only, sort='-views'),
                'retention': pool.submit(report, token, start, end, 'audienceWatchRatio', 'elapsedVideoTimeRatio', filters=only)}
        note = {'missing': []}
        return {**{k: soft(f, note, k) for k, f in jobs.items()}, 'missing': note['missing']}


def trends(words, env):
    words = ' '.join(words.split())[:80]
    if not words:
        raise Problem('bad_link')
    db, key = store(env), 'trend:' + hashlib.sha256(words.lower().encode()).hexdigest()[:24]
    old = db.get(key)
    if old and time.time() - old['at'] < 6 * HOUR:
        return old
    after = dt.datetime.fromtimestamp(time.time() - 7 * 24 * HOUR, dt.timezone.utc).strftime('%Y-%m-%dT%H:00:00Z')
    found = link.call('search', env['YOUTUBE_API_KEY'], part='id', type='video', q=words, order='viewCount', videoDuration='short', publishedAfter=after, maxResults=30)
    ids = [i['id']['videoId'] for i in found.get('items', [])]
    out = []
    for raw in link.videos(ids, env['YOUTUBE_API_KEY']) if ids else []:
        v = link.shape(raw)
        if v:
            hours = max(1, (time.time() - epoch(v['publishedAt'])) / HOUR)
            out.append({**v, 'channel': raw['snippet']['channelTitle'], 'hours': round(hours, 1)})
    out.sort(key=lambda v: -v['views'] / v['hours'])
    new = {'at': int(time.time()), 'words': words, 'videos': out[:12]}
    db.set(key, new)
    return new


# ---------- one small web layer for Vercel and for dev.py
def send(self, status, body=None, headers=()):
    data = b'' if body is None else json.dumps(body).encode()
    self.send_response(status)
    self.send_header('Content-Type', 'application/json; charset=utf-8')
    self.send_header('Cache-Control', 'private, no-store')
    self.send_header('Content-Length', str(len(data)))
    for k, v in headers:
        self.send_header(k, v)
    self.end_headers()
    self.wfile.write(data)


def fail(self, e):
    status, text = MESSAGES.get(str(e), MESSAGES['youtube'])
    send(self, status, {'error': str(e), 'message': text})
