"""Windowless launcher, with a persistent local error log."""
from pathlib import Path
import sys
import traceback

root = Path(__file__).resolve().parent
log = open(root / 'autodiaries.log', 'a', encoding='utf-8', buffering=1)
sys.stdout = log
sys.stderr = log
try:
    from server import main
    sys.argv.append('--open')
    main()
except Exception:
    traceback.print_exc()
    if sys.platform == 'win32':
        import ctypes
        ctypes.windll.user32.MessageBoxW(0, '启动失败，请查看 AutoDiaries 文件夹内的 autodiaries.log。', 'AutoDiaries', 16)
