"""/api/auth: where Google sends the browser back after sign-in."""
import os, sys
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler
from urllib.parse import parse_qs, urlsplit
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'server'))
import core


def get(self, env):
    q = {k: v[0] for k, v in parse_qs(urlsplit(self.path).query).items()}
    try:
        jar = SimpleCookie(self.headers.get('Cookie') or '')
        state = jar['yt_state'].value if 'yt_state' in jar else ''
    except CookieError:
        state = ''
    try:
        to = 'connected/' + core.finish_login(q, state, env)
    except core.Problem as e:
        to = 'connected/error-' + str(e)
    except ValueError:
        to = 'connected/error-login_expired'
    core.send(self, 302, None, [('Location', core.site_url(env) + '/#/' + to), ('Set-Cookie', 'yt_state=; Path=/api/auth; Max-Age=0; HttpOnly; SameSite=Lax')])


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        get(self, os.environ)
