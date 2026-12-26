"""/api/collect: called every hour by a timer. Needs `Authorization: Bearer <CRON_SECRET>`."""
import hmac, os, sys
from http.server import BaseHTTPRequestHandler
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'server'))
import core


def run(env):
    done = {}
    for cid in core.store(env).get('channels') or []:
        try:
            done[cid] = core.collect(cid, env) or 'ok'
        except core.Problem as e:
            done[cid] = str(e)
    return done


def get(self, env):
    try:
        secret = env.get('CRON_SECRET', '')
        if not secret or not hmac.compare_digest(('Bearer ' + secret).encode(), (self.headers.get('Authorization') or '').encode()):
            raise core.Problem('forbidden')
        core.send(self, 200, {'channels': list(run(env).values())})
    except core.Problem as e:
        core.fail(self, e)


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        get(self, os.environ)
