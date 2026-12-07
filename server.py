"""AutoDiaries: a loopback-only journal. Python standard library, no installation needed."""
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from pathlib import Path
import base64
import binascii
import json
import mimetypes
import os
import re
import secrets
import shutil
import socket
import sys
import threading
import urllib.parse
import urllib.request
import uuid
import webbrowser
from datetime import date, datetime

ROOT = Path(__file__).resolve().parent
DATA = Path(os.environ.get('AUTODIARIES_DATA_DIR', ROOT / 'data')).expanduser().resolve()
PUBLIC = ROOT / 'public'
PORT = int(os.environ.get('AUTODIARIES_PORT', '18744'))
APP_NAME = 'AutoDiaries'
APP_VERSION = '0.1.0'
LOCK = threading.RLock()
TOKEN = secrets.token_urlsafe(32)
KEY = re.compile(r'^\d{4}-\d{2}-\d{2}$')
ASSET = re.compile(r'^[a-f0-9]{32}$')
BACKUP_LIMIT = 5


def prune_backups():
    """Keep the five latest recovery versions of each week."""
    groups = {}
    for path in (DATA / 'backups').glob('*.json'):
        key = path.name[:10]
        if KEY.fullmatch(key):
            groups.setdefault(key, []).append(path)
    for paths in groups.values():
        for path in sorted(paths, key=lambda p: p.name, reverse=True)[BACKUP_LIMIT:]:
            path.unlink(missing_ok=True)


def search_week(value, key, query):
    hits = []
    for page_index, page in enumerate(value.get('pages', [])):
        for item in page.get('items', []):
            texts = [item.get(k, '') for k in ('text', 'title', 'customText')]
            texts += item.get('rows') or []
            texts += [cell for row in (item.get('cells') or []) for cell in (row or [])]
            text = ' · '.join(str(t) for t in texts if t)
            at = text.casefold().find(query.casefold())
            if at >= 0:
                hits.append({'week': key, 'pageId': page.get('id'), 'pageIndex': page_index,
                             'itemId': item.get('id'), 'text': text[max(0, at-24):at+100]})
    return hits


def read_json(path, default):
    return json.loads(path.read_text('utf-8')) if path.exists() else default


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=2), 'utf-8')
    os.replace(tmp, path)


def week_key(key):
    if not KEY.fullmatch(key):
        raise ValueError('日期格式无效')
    d = date.fromisoformat(key)
    if d.weekday() != 0:
        raise ValueError('周文件必须以周一日期命名')
    return key


def collect_bookmarks():
    """The week files remain canonical; this index never duplicates an asset."""
    bookmarks = []
    for path in sorted((DATA / 'weeks').glob('*.json')):
        value = read_json(path, {})
        for page_index, page in enumerate(value.get('pages', [])):
            for item in page.get('items', []):
                if item.get('type') == 'tab' and str(item.get('text', '')).strip():
                    bookmarks.append({**item, 'week': path.stem, 'pageId': page.get('id'), 'pageIndex': page_index})
    return bookmarks


def clean_week(value):
    if not isinstance(value, dict) or not isinstance(value.get('pages'), list):
        raise ValueError('手账数据格式无效')
    if len(value['pages']) > 200:
        raise ValueError('单周最多200页')
    result = dict(value)
    pages = []
    for page in value['pages']:
        if not isinstance(page, dict) or not isinstance(page.get('items', []), list):
            raise ValueError('页面格式无效')
        if len(page.get('items', [])) > 500:
            raise ValueError('单页最多500个元素')
        items = []
        for item in page.get('items', []):
            if not isinstance(item, dict) or item.get('type') not in ('text', 'image', 'tracker', 'note', 'tab', 'shape'):
                raise ValueError('元素类型无效')
            if item['type'] in ('text', 'tab') and not str(item.get('text', '')).strip():
                continue
            if item['type'] == 'image':
                asset_id = item.get('assetId', '')
                if not (ASSET.fullmatch(asset_id) or asset_id.startswith('builtin-')):
                    raise ValueError('素材引用无效')
            for field in ('x', 'y', 'w', 'h', 'rotation', 'opacity'):
                n = item.get(field, 1 if field == 'opacity' else 0)
                if not isinstance(n, (float, int)) or not -10000 <= n <= 10000:
                    raise ValueError('元素位置或样式无效')
            items.append(item)
        if items:
            pages.append({**page, 'items': items})
    result['pages'] = pages
    result['schemaVersion'] = 2
    return result


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass

    def json_response(self, value, status=200):
        payload = json.dumps(value, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def allowed_host(self):
        return self.headers.get('Host') in (f'127.0.0.1:{PORT}', f'localhost:{PORT}')

    def do_GET(self):
        if not self.allowed_host():
            return self.json_response({'error': '仅允许本机访问'}, 403)
        path = urllib.parse.unquote(urllib.parse.urlsplit(self.path).path)
        try:
            with LOCK:
                if path == '/api/ping':
                    return self.json_response({'app': APP_NAME, 'version': APP_VERSION})
                if path == '/api/init':
                    weeks = sorted(p.stem for p in (DATA / 'weeks').glob('*.json'))
                    return self.json_response({'token': TOKEN, 'assets': read_json(DATA / 'assets/index.json', []), 'assetPreferences': read_json(DATA / 'asset-preferences.json', {}), 'weeks': weeks, 'bookmarks': collect_bookmarks(), 'settings': read_json(DATA / 'settings.json', {'backgroundMode': 'dark', 'backgroundImages': {}})})
                if path == '/api/search':
                    query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query).get('q', [''])[0].strip()[:100]
                    hits = []
                    if query:
                        for file in sorted((DATA / 'weeks').glob('*.json'), reverse=True):
                            hits.extend(search_week(read_json(file, {}), file.stem, query))
                    return self.json_response({'results': hits[:300]})
                if path.startswith('/api/weeks/'):
                    key = week_key(path.rsplit('/', 1)[1])
                    return self.json_response({'saved': read_json(DATA / f'weeks/{key}.json', None), 'draft': read_json(DATA / f'drafts/{key}.json', None)})
            if path.startswith('/snapshots/'):
                file = (DATA / 'snapshots' / path.removeprefix('/snapshots/')).resolve()
                if file.parent != (DATA / 'snapshots').resolve() or file.suffix not in ('.png', '.txt'):
                    return self.json_response({'error': '不可访问'}, 403)
            elif path.startswith('/assets/'):
                file = (DATA / 'assets' / path.removeprefix('/assets/')).resolve()
                if file.parent != (DATA / 'assets').resolve() or file.name == 'index.json':
                    return self.json_response({'error': '不可访问'}, 403)
            else:
                file = (PUBLIC / ('index.html' if path in ('/', '/labels') else path.lstrip('/'))).resolve()
                if not file.is_relative_to(PUBLIC.resolve()):
                    return self.json_response({'error': '不可访问'}, 403)
            if not file.is_file():
                return self.json_response({'error': '未找到文件'}, 404)
            payload = file.read_bytes()
            self.send_response(200)
            self.send_header('Content-Type', mimetypes.guess_type(file.name)[0] or 'application/octet-stream')
            self.send_header('Content-Length', str(len(payload)))
            self.send_header('Cache-Control', 'no-cache')
            self.send_header('X-Content-Type-Options', 'nosniff')
            self.send_header('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'")
            self.end_headers()
            self.wfile.write(payload)
        except (ValueError, TypeError) as e:
            self.json_response({'error': str(e)}, 400)
        except Exception:
            self.json_response({'error': '读取失败，请检查本地文件或查看日志'}, 500)

    def do_POST(self):
        origin = self.headers.get('Origin')
        if not self.allowed_host() or origin not in (None, f'http://127.0.0.1:{PORT}', f'http://localhost:{PORT}') or self.headers.get('X-Diaries-Token') != TOKEN:
            return self.json_response({'error': '请求校验失败，请刷新页面'}, 403)
        try:
            size = int(self.headers.get('Content-Length', 0))
            if size <= 0 or size > 35 * 1024 * 1024:
                return self.json_response({'error': '文件太大（最大25MB图片）'}, 413)
            value = json.loads(self.rfile.read(size))
            path = urllib.parse.urlsplit(self.path).path
            with LOCK:
                if path == '/api/assets/manage':
                    asset_id = str(value.get('id', ''))
                    known = bool(re.fullmatch(r'builtin-[1-8]', asset_id)) or any(a['id'] == asset_id for a in read_json(DATA / 'assets/index.json', []))
                    if not known:
                        raise ValueError('素材不存在')
                    prefs = read_json(DATA / 'asset-preferences.json', {})
                    entry = prefs.setdefault(asset_id, {})
                    action = value.get('action')
                    if action == 'rename':
                        name = str(value.get('name', '')).strip()[:100]
                        if not name:
                            raise ValueError('名称不能为空')
                        entry['name'] = name
                    elif action in ('delete', 'restore'):
                        entry['hidden'] = action == 'delete'
                    else:
                        raise ValueError('素材操作无效')
                    write_json(DATA / 'asset-preferences.json', prefs)
                    return self.json_response({'preferences': prefs})
                if path == '/api/snapshots':
                    key = week_key(value.get('week', ''))
                    raw = base64.b64decode(str(value.get('data', '')).split(',', 1)[-1], validate=True)
                    if not raw.startswith(b'\x89PNG\r\n\x1a\n') or len(raw) > 25 * 1024 * 1024:
                        raise ValueError('快照必须是25MB以内的PNG图片')
                    page_no = max(1, min(200, int(value.get('page', 1))))
                    name = f'{key}-p{page_no}-{datetime.now().strftime("%Y%m%d-%H%M%S-%f")}'
                    folder = DATA / 'snapshots'
                    folder.mkdir(parents=True, exist_ok=True)
                    (folder / (name + '.png')).write_bytes(raw)
                    prompt = str(value.get('prompt', ''))[:12000]
                    if prompt:
                        (folder / (name + '.txt')).write_text(prompt, 'utf-8')
                    return self.json_response({'url': f'/snapshots/{name}.png', 'path': str(folder / (name + '.png')), 'promptUrl': f'/snapshots/{name}.txt' if prompt else None})
                if path == '/api/settings':
                    if value.get('backgroundMode') not in ('dark', 'rain', 'sunny'):
                        raise ValueError('背景模式无效')
                    images = value.get('backgroundImages', {})
                    if not isinstance(images, dict) or any(k not in ('rain', 'sunny') or not isinstance(v, str) or not ASSET.fullmatch(v) for k, v in images.items()):
                        raise ValueError('背景素材引用无效')
                    settings = {'backgroundMode': value['backgroundMode'], 'backgroundImages': images}
                    write_json(DATA / 'settings.json', settings)
                    return self.json_response(settings)
                if path.startswith('/api/weeks/') or path.startswith('/api/drafts/'):
                    key = week_key(path.rsplit('/', 1)[1])
                    draft = path.startswith('/api/drafts/')
                    target = DATA / f'{"drafts" if draft else "weeks"}/{key}.json'
                    if value.get('discard') and draft:
                        target.unlink(missing_ok=True)
                        return self.json_response({'ok': True})
                    cleaned = clean_week(value)
                    if not draft:
                        existing = read_json(target, {})
                        if existing.get('revision', 0) != value.get('revision', 0):
                            return self.json_response({'error': '此周已在另一个窗口更新。请先保留当前内容，再刷新以免覆盖。'}, 409)
                        same = existing.get('pages') == cleaned['pages']
                        if target.exists() and not same:
                            backup = DATA / 'backups' / f'{key}-{datetime.now().strftime("%Y%m%d-%H%M%S-%f")}.json'
                            backup.parent.mkdir(parents=True, exist_ok=True)
                            shutil.copy2(target, backup)
                        cleaned['revision'] = existing.get('revision', 0) + (0 if same else 1)
                    cleaned['updatedAt'] = datetime.now().isoformat()
                    if cleaned['pages']:
                        write_json(target, cleaned)
                    else:
                        target.unlink(missing_ok=True)
                    if not draft:
                        (DATA / f'drafts/{key}.json').unlink(missing_ok=True)
                        prune_backups()
                    bookmarks = collect_bookmarks() if not draft else None
                    if bookmarks is not None:
                        write_json(DATA / 'bookmarks.json', bookmarks)
                    return self.json_response({'ok': True, 'revision': cleaned.get('revision', 0) if cleaned['pages'] else 0, 'stored': bool(cleaned['pages']), 'bookmarks': bookmarks})
                if path == '/api/assets':
                    encoded = value.get('data', '')
                    if not isinstance(encoded, str) or ',' not in encoded:
                        raise ValueError('图片格式无效')
                    raw = base64.b64decode(encoded.split(',', 1)[1], validate=True)
                    if len(raw) > 25 * 1024 * 1024:
                        raise ValueError('图片不能超过25MB')
                    if raw.startswith(b'\x89PNG\r\n\x1a\n'):
                        ext = '.png'
                    elif raw.startswith(b'\xff\xd8\xff'):
                        ext = '.jpg'
                    elif raw[:4] == b'RIFF' and raw[8:12] == b'WEBP':
                        ext = '.webp'
                    else:
                        raise ValueError('请使用 PNG、JPEG 或 WebP 图片')
                    asset_id = uuid.uuid4().hex
                    folder = DATA / 'assets'
                    folder.mkdir(parents=True, exist_ok=True)
                    (folder / (asset_id + ext)).write_bytes(raw)
                    asset = {'id': asset_id, 'name': str(value.get('name', '未命名素材'))[:100], 'category': str(value.get('category', '贴纸'))[:30], 'url': f'/assets/{asset_id}{ext}'}
                    if value.get('backgroundPreset') in ('rain', 'sunny'):
                        asset['backgroundPreset'] = value['backgroundPreset']
                    assets = read_json(folder / 'index.json', [])
                    assets.append(asset)
                    write_json(folder / 'index.json', assets)
                    return self.json_response(asset)
                return self.json_response({'error': '未找到接口'}, 404)
        except (ValueError, TypeError, KeyError, binascii.Error) as e:
            self.json_response({'error': str(e)}, 400)
        except Exception:
            import traceback
            traceback.print_exc()
            self.json_response({'error': '保存失败，请检查磁盘空间与文件权限'}, 500)


class LocalServer(ThreadingHTTPServer):
    def server_bind(self):
        # On Windows SO_REUSEADDR can create several listeners on the same port.
        if sys.platform == 'win32':
            self.allow_reuse_address = False
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def main():
    for name in ('weeks', 'assets', 'drafts', 'backups'):
        (DATA / name).mkdir(parents=True, exist_ok=True)
    open_browser = '--open' in sys.argv
    try:
        server = LocalServer(('127.0.0.1', PORT), Handler)
    except OSError:
        try:
            with urllib.request.urlopen(f'http://127.0.0.1:{PORT}/api/ping', timeout=2) as response:
                if json.load(response).get('app') != APP_NAME:
                    raise RuntimeError('端口被其他程序占用')
            if open_browser:
                webbrowser.open(f'http://127.0.0.1:{PORT}')
            return
        except Exception:
            if sys.platform == 'win32':
                import ctypes
                ctypes.windll.user32.MessageBoxW(0, f'启动失败：{PORT} 端口被占用，请查看 AutoDiaries 文件夹下的日志。', APP_NAME, 16)
            raise
    prune_backups()
    if open_browser:
        threading.Timer(0.5, lambda: webbrowser.open(f'http://127.0.0.1:{PORT}')).start()
    print(f'AutoDiaries http://127.0.0.1:{PORT}', flush=True)
    server.serve_forever()


if __name__ == '__main__':
    main()
