"""/api/link: public YouTube facts about one channel or video. The work is in server/youtube.py."""
import os, sys
from http.server import BaseHTTPRequestHandler
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'server'))
import youtube


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        youtube.reply(self, os.environ)
