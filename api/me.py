"""/api/me: your connected channels. GET reads, POST connects, refreshes, renames search words or disconnects."""
import json, os, sys
from http.server import BaseHTTPRequestHandler
from urllib.parse import parse_qs, urlsplit
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'server'))
import core


def get(self, env):
    try:
        core.check_password(self.headers, env)
        q = {k: v[0] for k, v in parse_qs(urlsplit(self.path).query).items()}
        core.send(self, 200, core.video_detail(q['video'], env) if 'video' in q else core.trends(q['trend'], env) if 'trend' in q else core.overview(env))
    except core.Problem as e:
        core.fail(self, e)


def post(self, env):
    try:
        if self.headers.get('X-Dashboard') != '1':  # other websites cannot send this header
            raise core.Problem('forbidden')
        core.check_password(self.headers, env)
        size = int(self.headers.get('Content-Length') or 0)
        try:
            body = json.loads(self.rfile.read(size)) if 0 < size < 5000 else {}
        except ValueError:
            body = {}
        what, cid = body.get('action'), str(body.get('id', ''))
        if what == 'connect':
            state, url = core.login_url(env)
            safe = '; Secure' if core.site_url(env).startswith('https') else ''
            return core.send(self, 200, {'url': url}, [('Set-Cookie', f'yt_state={state}; Path=/api/auth; Max-Age=900; HttpOnly; SameSite=Lax{safe}')])
        db = core.store(env)
        if cid not in (db.get('channels') or []):
            raise core.Problem('not_found')
        if what == 'refresh':
            core.collect(cid, env, force=True)
        elif what == 'disconnect':
            core.disconnect(cid, env)
        elif what == 'words':
            db.set('channel:' + cid, {**db.get('channel:' + cid), 'words': str(body.get('words', ''))[:80]})
        else:
            raise core.Problem('bad_link')
        core.send(self, 200, {'ok': True})
    except core.Problem as e:
        core.fail(self, e)


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        get(self, os.environ)

    def do_POST(self):
        post(self, os.environ)
