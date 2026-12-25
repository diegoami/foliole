"""Loopback-only experiment. Give it a new database and Chapter 4 directory."""
import argparse
import json
import mimetypes
import sqlite3
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

parser = argparse.ArgumentParser()
parser.add_argument('chapter', type=Path)
parser.add_argument('database', type=Path)
parser.add_argument('--port', type=int, default=18761)
args = parser.parse_args()
site = Path('.tmp/artifacts/highlight/site').resolve()
assert (site / 'index.html').is_file()
db = sqlite3.connect(args.database)
db.execute('CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER, body BLOB)')
with db:
    db.execute("INSERT OR IGNORE INTO workspace VALUES(1,0,X'')")
host = f'127.0.0.1:{args.port}'


class Handler(BaseHTTPRequestHandler):
    def reply(self, body, mime, revision=None):
        self.send_response(200)
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('X-Frame-Options', 'DENY')
        if revision is not None:
            self.send_header('ETag', f'"{revision}"')
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.headers.get('Host') != host:
            return self.send_error(403)
        path = urlsplit(self.path).path
        if path == '/workspace':
            with sqlite3.connect(args.database) as conn:
                version, body = conn.execute('SELECT revision,body FROM workspace').fetchone()
            return self.reply(body, 'application/json', version)
        if path == '/chapter':
            files = sorted(args.chapter.glob('4.*.md'))
            if len(files) != 3:
                return self.send_error(404)
            entries = [dict(markdown=p.read_text(encoding='utf8'), sourceName=p.name,
                            relativePath=p.name) for p in files]
            return self.reply(json.dumps(entries).encode(), 'application/json')
        if path.startswith('/assets/demo/'):
            file = (site / path.removeprefix('/assets/demo/')).resolve()
        elif path.startswith('/en/'):
            file = site / 'index.html'
        else:
            return self.send_error(404)
        if not file.is_relative_to(site) or not file.is_file():
            return self.send_error(404)
        self.reply(file.read_bytes(), mimetypes.guess_type(file)[0] or 'application/octet-stream')

    def do_PUT(self):
        if (self.path != '/workspace' or self.headers.get('Host') != host
                or self.headers.get('Origin') != 'http://' + host
                or self.headers.get('Content-Type') != 'application/json'):
            return self.send_error(403)
        try:
            length = int(self.headers['Content-Length'])
            if not 0 < length <= 8000000:
                return self.send_error(413)
            data = self.rfile.read(length)
            if not isinstance(json.loads(data)['state']['nodesById'], dict):
                return self.send_error(400)
        except (ValueError, KeyError, TypeError):
            return self.send_error(400)
        with sqlite3.connect(args.database) as conn:
            row = conn.execute("""UPDATE workspace SET body=?, revision=revision+1
                WHERE id=1 AND printf('"%d"',revision)=? RETURNING revision""",
                (data, self.headers.get('If-Match'))).fetchone()
        if not row:
            return self.send_error(412)
        self.reply(b'{}', 'application/json', row[0])


with ThreadingHTTPServer(('127.0.0.1', args.port), Handler) as server:
    print('http://' + host + '/en/demo/', flush=True)
    server.serve_forever()
