#!/usr/bin/env python3
"""Сервер Sport: віддає застосунок і тримає спільну базу (один файл SQLite). Лише стандартна бібліотека Python.

  python3 sport_server.py --dist <тека збірки> --data <тека бази> [--port 3225]

Слухає лише 127.0.0.1; назовні (у приватну мережу Tailscale, з HTTPS) його виводить `tailscale serve`.
GET  /api/state[?since=N]  -> {rev, savedAt, data} | 204, якщо нового немає
PUT  /api/state {base, data} -> {rev} | 409, якщо хтось записав раніше (клієнт об'єднує й повторює)
GET  /api/photos -> [id…];  GET|PUT /api/photos/<id>
"""
import argparse, json, mimetypes, os, re, sqlite3, threading, time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

MAX_STATE, MAX_PHOTO = 30 * 1024 * 1024, 15 * 1024 * 1024
KEEP_ALL_DAYS, KEEP_BACKUPS, PHOTO_GRACE_DAYS = 7, 14, 30
PHOTO_ID = re.compile(r'[A-Za-z0-9_-]{1,100}')
mimetypes.add_type('application/manifest+json', '.webmanifest')
mimetypes.add_type('image/webp', '.webp'); mimetypes.add_type('font/woff2', '.woff2'); mimetypes.add_type('text/javascript', '.js')
now = lambda: datetime.now(timezone.utc).isoformat(timespec='seconds')


class Store:
    def __init__(self, folder: Path):
        self.folder = folder; (folder / 'backups').mkdir(parents=True, exist_ok=True); self.lock = threading.Lock()
        self.db = sqlite3.connect(folder / 'sport.db', check_same_thread=False, isolation_level=None)
        self.db.executescript('''PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
          CREATE TABLE IF NOT EXISTS versions(rev INTEGER PRIMARY KEY, saved_at TEXT NOT NULL, data TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS photos(id TEXT PRIMARY KEY, type TEXT NOT NULL, bytes BLOB NOT NULL, saved_at TEXT NOT NULL, unused_since REAL);''')

    def rev(self):
        with self.lock: return self.db.execute('SELECT COALESCE(MAX(rev),0) FROM versions').fetchone()[0]

    def read(self):
        with self.lock: return self.db.execute('SELECT rev, saved_at, data FROM versions ORDER BY rev DESC LIMIT 1').fetchone()

    def write(self, base: int, data: dict):
        with self.lock:
            self.db.execute('BEGIN IMMEDIATE')
            try:
                rev = self.db.execute('SELECT COALESCE(MAX(rev),0) FROM versions').fetchone()[0]
                if rev != base: self.db.execute('ROLLBACK'); return None
                self.db.execute('INSERT INTO versions VALUES(?,?,?)', (rev + 1, now(), json.dumps(data, ensure_ascii=False, separators=(',', ':'))))
                # старші за тиждень: лишаємо останню версію кожного дня
                self.db.execute("""DELETE FROM versions WHERE saved_at < datetime('now', ?) AND rev NOT IN
                                   (SELECT MAX(rev) FROM versions GROUP BY substr(saved_at,1,10))""", (f'-{KEEP_ALL_DAYS} days',))
                used = {p.get('id') for p in data.get('photos') or []} | {b.get('photoId') for b in data.get('bands') or []}
                for (pid, since) in self.db.execute('SELECT id, unused_since FROM photos').fetchall():
                    if pid in used: self.db.execute('UPDATE photos SET unused_since=NULL WHERE id=?', (pid,))
                    elif since is None: self.db.execute('UPDATE photos SET unused_since=? WHERE id=?', (time.time(), pid))
                    elif since < time.time() - PHOTO_GRACE_DAYS * 86400: self.db.execute('DELETE FROM photos WHERE id=?', (pid,))
                self.db.execute('COMMIT')
            except Exception:
                if self.db.in_transaction: self.db.execute('ROLLBACK')
                raise
            try: self.backup()
            except Exception as e: print('backup failed:', e, flush=True)
            return rev + 1

    def backup(self):
        """Повна копія файла бази — раз на день, останні 14."""
        target = self.folder / 'backups' / f'sport-{datetime.now():%Y-%m-%d}.db'
        if target.exists(): return
        tmp = target.with_suffix('.tmp'); tmp.unlink(missing_ok=True); copy = sqlite3.connect(tmp)
        try: self.db.backup(copy)
        finally: copy.close()
        tmp.rename(target)
        for old in sorted((self.folder / 'backups').glob('sport-*.db'))[:-KEEP_BACKUPS]: old.unlink()

    def photo_ids(self):
        with self.lock: return [r[0] for r in self.db.execute('SELECT id FROM photos')]

    def photo(self, pid):
        with self.lock: return self.db.execute('SELECT type, bytes FROM photos WHERE id=?', (pid,)).fetchone()

    def put_photo(self, pid, kind, body):
        with self.lock: self.db.execute('INSERT OR IGNORE INTO photos VALUES(?,?,?,?,NULL)', (pid, kind, body, now()))


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'; timeout = 60
    store: Store; dist: Path

    def log_message(self, *a): pass

    def handle(self):
        try: super().handle()
        except (BrokenPipeError, ConnectionResetError): pass  # сторінку закрили посеред відповіді

    def reply(self, code, body=b'', kind='application/json', **headers):
        self.send_response(code); self.send_header('Content-Length', str(len(body)))
        if body: self.send_header('Content-Type', kind)
        self.send_header('X-Content-Type-Options', 'nosniff')
        for k, v in ({'Cache-Control': 'no-store'} | {k.replace('_', '-'): v for k, v in headers.items()}).items(): self.send_header(k, v)
        self.end_headers()
        if self.command != 'HEAD': self.wfile.write(body)

    def json(self, code, value): self.reply(code, json.dumps(value, ensure_ascii=False).encode())

    def do_HEAD(self): self.do_GET()

    def do_GET(self):
        url = urlsplit(self.path); path = unquote(url.path)
        if path == '/api/state':
            since = parse_qs(url.query).get('since', [''])[0]
            if since.isdigit() and int(since) > 0 and int(since) == self.store.rev(): return self.reply(204)
            row = self.store.read()
            if not row: return self.json(200, {'rev': 0, 'savedAt': None, 'data': None})
            return self.reply(200, b'{"rev":%d,"savedAt":%s,"data":%s}' % (row[0], json.dumps(row[1]).encode(), row[2].encode()))
        if path == '/api/photos': return self.json(200, self.store.photo_ids())
        if path.startswith('/api/photos/'):
            row = self.store.photo(path[12:]); return self.reply(200, row[1], row[0]) if row else self.json(404, {'error': 'not found'})
        if path.startswith('/api/'): return self.json(404, {'error': 'not found'})
        self.static(path)

    def static(self, path):
        file = (self.dist / path.lstrip('/')).resolve()
        if path.endswith('/'): file = file / 'index.html'
        if not file.is_relative_to(self.dist) or not file.is_file(): return self.reply(404, b'not found', 'text/plain')
        body = file.read_bytes(); kind = mimetypes.guess_type(file.name)[0] or 'application/octet-stream'
        if kind.startswith('text/') or kind.endswith('json'): kind += '; charset=utf-8'
        cache = 'public, max-age=31536000, immutable' if path.startswith(('/assets/', '/media/')) else 'no-cache'
        # iOS Safari запитує відео частинами
        m = re.fullmatch(r'bytes=(\d*)-(\d*)', self.headers.get('Range', ''))
        if m and (m[1] or m[2]):
            size = len(body); start = int(m[1]) if m[1] else max(0, size - int(m[2])); end = min(int(m[2]), size - 1) if m[1] and m[2] else size - 1
            if start > end or start >= size: return self.reply(416, Content_Range=f'bytes */{size}')
            return self.reply(206, body[start:end + 1], kind, Cache_Control=cache, Accept_Ranges='bytes', Content_Range=f'bytes {start}-{end}/{size}')
        self.reply(200, body, kind, Cache_Control=cache, Accept_Ranges='bytes')

    def do_PUT(self):
        path = unquote(urlsplit(self.path).path); size = self.headers.get('Content-Length', ''); photo = path.startswith('/api/photos/')
        refuse = None
        # власний заголовок: чужий сайт у тому самому браузері не може його надіслати без дозволу (якого немає)
        if self.headers.get('X-Sport') != '1': refuse = (403, 'forbidden')
        elif not size.isdigit(): refuse = (411, 'length required')
        elif int(size) > (MAX_PHOTO if photo else MAX_STATE): refuse = (413, 'too large')
        if refuse: self.close_connection = True; return self.json(refuse[0], {'error': refuse[1]})
        body = self.rfile.read(int(size))
        if len(body) != int(size): self.close_connection = True; return
        if photo:
            kind = self.headers.get('Content-Type', '')
            if not PHOTO_ID.fullmatch(path[12:]) or kind not in ('image/jpeg', 'image/png', 'image/webp') or not body: return self.json(400, {'error': 'bad photo'})
            self.store.put_photo(path[12:], kind, body); return self.json(200, {'ok': True})
        if path != '/api/state': return self.json(404, {'error': 'not found'})
        try:
            msg = json.loads(body); base, data = msg['base'], msg['data']
            if type(base) is not int or not isinstance(data, dict) or type(data.get('schemaVersion')) is not int or not isinstance(data.get('history'), list): raise ValueError
        except (ValueError, KeyError, TypeError): return self.json(400, {'error': 'bad state'})
        rev = self.store.write(base, data)
        self.json(200, {'rev': rev}) if rev else self.json(409, {'error': 'conflict'})


if __name__ == '__main__':
    p = argparse.ArgumentParser(); p.add_argument('--dist', required=True); p.add_argument('--data', required=True); p.add_argument('--port', type=int, default=3225)
    a = p.parse_args(); os.umask(0o077); Handler.dist = Path(a.dist).resolve(); Handler.store = Store(Path(a.data).resolve())
    print(f'sport: 127.0.0.1:{a.port}', flush=True); ThreadingHTTPServer(('127.0.0.1', a.port), Handler).serve_forever()
