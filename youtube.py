"""GET /api/link?kind=channel|video&key=...  Public YouTube facts about one channel or video.

Used by api/link.py on Vercel and by dev.py on this computer. Standard library only.
Settings: YOUTUBE_API_KEY, SITE_PASSWORD.
"""
import hmac, json, re, time
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, unquote, urlencode, urlsplit
from urllib.request import Request, urlopen

BASE = 'https://www.googleapis.com/youtube/v3/'
MESSAGES = {
    'not_configured': (503, 'The YouTube key is not set up yet.'),
    'no_password': (503, 'Set SITE_PASSWORD in Vercel, 12 characters or longer, then redeploy.'),
    'password': (401, 'Enter the site password.'),
    'bad_link': (400, 'That link could not be read.'),
    'not_found': (404, 'YouTube has no channel or public video at that link.'),
    'key': (502, 'YouTube did not accept the key. Check it, and check that YouTube Data API v3 is enabled.'),
    'quota': (429, "Today's free YouTube limit is used up. It resets at midnight Pacific time."),
    'youtube': (502, 'YouTube did not answer. Try again in a minute.'),
}


class Problem(Exception):
    pass


def call(path, key, **params):
    # The key goes in a header so it never appears in a URL or a log.
    req = Request(BASE + path + '?' + urlencode(params), headers={'X-Goog-Api-Key': key, 'Accept': 'application/json'})
    try:
        with urlopen(req, timeout=9) as r:
            return json.load(r)
    except HTTPError as e:
        try:
            err = json.load(e)['error']
            reason = (err.get('errors') or [{}])[0].get('reason', '')
        except Exception:
            reason = ''
        if reason in ('quotaExceeded', 'dailyLimitExceeded', 'rateLimitExceeded'):
            raise Problem('quota')
        if e.code == 404:
            raise Problem('not_found')
        raise Problem('key' if e.code in (400, 401, 403) else 'youtube')
    except (URLError, TimeoutError, ValueError, OSError):
        raise Problem('youtube')


def seconds(iso):
    m = re.fullmatch(r'P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?', iso or '')
    if not m:
        return 0
    d, h, mi, s = (int(x or 0) for x in m.groups())
    return d * 86400 + h * 3600 + mi * 60 + s


def number(stats, name):
    return int(stats[name]) if name in stats else None


def shape(v):
    s, st = v['snippet'], v.get('statistics', {})
    if s.get('liveBroadcastContent', 'none') != 'none' or 'viewCount' not in st:
        return None
    return {'id': v['id'], 'title': s['title'], 'publishedAt': s['publishedAt'], 'duration': seconds(v.get('contentDetails', {}).get('duration')),
            'views': number(st, 'viewCount'), 'likes': number(st, 'likeCount'), 'comments': number(st, 'commentCount')}


def videos(ids, key):
    out = []
    for i in range(0, len(ids), 50):
        out += call('videos', key, part='snippet,statistics,contentDetails', id=','.join(ids[i:i + 50]), maxResults=50).get('items', [])
    return out


def find_channel(name, key):
    part = 'snippet,statistics,contentDetails,topicDetails'
    if re.fullmatch(r'UC[\w-]{22}', name):
        tries = [{'id': name}]
    elif name.startswith('@'):
        tries = [{'forHandle': name}]
    else:
        tries = [{'forHandle': '@' + name}, {'forUsername': name}]
    for t in tries:
        items = call('channels', key, part=part, **t).get('items')
        if items:
            return items[0]
    raise Problem('not_found')


def study(kind, name, key, pages):
    wanted = None
    if kind == 'video':
        found = videos([name], key)
        if not found:
            raise Problem('not_found')
        wanted = found[0]
        name = wanted['snippet']['channelId']
    ch = find_channel(name, key)
    ids, token = [], None
    uploads = ch['contentDetails']['relatedPlaylists'].get('uploads')
    try:
        while uploads and pages:
            extra = {'pageToken': token} if token else {}
            page = call('playlistItems', key, part='contentDetails', playlistId=uploads, maxResults=50, **extra)
            ids += [i['contentDetails']['videoId'] for i in page.get('items', [])]
            token, pages = page.get('nextPageToken'), pages - 1
            if not token:
                break
    except Problem as e:
        if str(e) != 'not_found':  # a channel with no uploads has no playlist
            raise
    listed = [x for x in map(shape, videos(ids, key)) if x]
    if wanted:
        w = shape(wanted)
        if not w:
            raise Problem('not_found')
        if all(x['id'] != w['id'] for x in listed):
            listed.append(w)
    s, st = ch['snippet'], ch.get('statistics', {})
    topics = [t.rsplit('/', 1)[-1].replace('_', ' ') for t in ch.get('topicDetails', {}).get('topicCategories', [])]
    return {'channel': {'id': ch['id'], 'name': s['title'], 'handle': s.get('customUrl') or ch['id'], 'topic': ', '.join(topics[:3]),
                        'avatar': s.get('thumbnails', {}).get('default', {}).get('url'),
                        'subscribers': None if st.get('hiddenSubscriberCount') else number(st, 'subscriberCount')},
            'videos': listed, 'videoId': wanted['id'] if wanted else None, 'more': bool(token), 'now': int(time.time() * 1000)}


def check_password(given, env):
    site = env.get('SITE_PASSWORD', '').strip()
    # Only dev.py sets DATA_DIR. Anywhere else the site is on the internet and must have a long password.
    if not env.get('DATA_DIR') and len(site) < 12:
        raise Problem('no_password')
    if site and not hmac.compare_digest(site.encode(), unquote(given or '').encode()):
        raise Problem('password')


def answer(query, password, env):
    """Returns (status, body)."""
    try:
        check_password(password, env)
        key = env.get('YOUTUBE_API_KEY', '').strip()
        if not key:
            raise Problem('not_configured')
        q = {k: v[0] for k, v in parse_qs(query).items()}
        kind, name = q.get('kind'), q.get('key', '')
        ok = re.fullmatch(r'[\w-]{11}', name, re.A) if kind == 'video' else kind == 'channel' and re.fullmatch(r'@?[\w.·-]{2,100}', name)
        if not ok:
            raise Problem('bad_link')
        return 200, study(kind, name, key, 1 if q.get('brief') else 3)
    except Problem as e:
        status, text = MESSAGES[str(e)]
        return status, {'error': str(e), 'message': text}


def reply(self, env):
    status, body = answer(urlsplit(self.path).query, self.headers.get('X-Site-Password'), env)
    data = json.dumps(body).encode()
    self.send_response(status)
    self.send_header('Content-Type', 'application/json; charset=utf-8')
    self.send_header('Cache-Control', 'private, no-store')
    self.send_header('Content-Length', str(len(data)))
    self.end_headers()
    self.wfile.write(data)
