"""Audit the files about to be published, without reading journal data."""
from pathlib import Path
import json
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
PRIVATE_DIRS = {'data', '.preview-data', '.local', 'test-results', 'dist', '__pycache__', '.venv', '.git'}
PRIVATE_FILES = {'python-path.txt', 'diaries.log', 'autodiaries.log', 'task_plan.md', 'progress.md', 'findings.md'}
PATTERNS = {
    'personal Windows path': re.compile(r'[A-Za-z]:[\\/](?:Users|生活|Project)[\\/]', re.I),
    'personal photo filename': re.compile(r'DSC_[0-9]{3,}', re.I),
    'GitHub token': re.compile(r'(?:gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})'),
    'API key': re.compile(r'\bsk-[A-Za-z0-9_-]{24,}'),
    'private key': re.compile(r'-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----'),
}


def candidates():
    if (ROOT / '.git').exists():
        result = subprocess.run(['git', 'ls-files', '--cached', '-z'], cwd=ROOT, capture_output=True, check=True)
        return [Path(p) for p in result.stdout.decode('utf-8').split('\0') if p]
    return [p.relative_to(ROOT) for p in ROOT.rglob('*') if p.is_file() and not any(part in PRIVATE_DIRS for part in p.relative_to(ROOT).parts) and p.name not in PRIVATE_FILES and not p.name.endswith('.log')]


def main():
    files = candidates()
    errors = []
    total = 0
    if not files:
        errors.append('No publication files found; stage the reviewed files first.')
    for relative in files:
        name = relative.as_posix()
        if any(part in PRIVATE_DIRS for part in relative.parts) or relative.name in PRIVATE_FILES or relative.name.startswith('.env') or relative.suffix.lower() in {'.log', '.lnk', '.pyc'}:
            errors.append(name + ': private or local file')
            continue
        path = ROOT / relative
        raw = path.read_bytes()
        total += len(raw)
        if len(raw) > 50 * 1024 * 1024:
            errors.append(name + ': unexpected file larger than 50 MiB')
        if relative.suffix.lower() in {'.jpg', '.jpeg'} and b'Exif\x00\x00' in raw:
            errors.append(name + ': unexpected JPEG metadata')
        if relative.suffix.lower() in {'.exe', '.ico', '.png', '.jpg', '.jpeg', '.ttf'}:
            texts = [raw.decode('latin-1'), raw.decode('utf-16-le', errors='ignore')]
        else:
            try:
                texts = [raw.decode('utf-8-sig')]
            except UnicodeDecodeError:
                errors.append(name + ': unexpected non-UTF-8 text')
                continue
        for label, pattern in PATTERNS.items():
            if any(pattern.search(text) for text in texts):
                errors.append(name + ': ' + label)
    ignored = (ROOT / '.gitignore').read_text('utf-8')
    for required in ['data/', 'python-path.txt', '.preview-data/', '*.log']:
        if required not in ignored.splitlines():
            errors.append('Missing ignore rule: ' + required)
    print(json.dumps({'files': len(files), 'bytes': total, 'status': 'FAIL' if errors else 'PASS', 'issues': errors}, ensure_ascii=False, indent=2))
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main())
