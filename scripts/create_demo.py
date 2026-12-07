"""Create fictional preview data in a separate, empty directory."""
import argparse
import json
from pathlib import Path


def item(key, kind, x, y, w, h, **extra):
    return {'id': key, 'type': kind, 'x': x, 'y': y, 'w': w, 'h': h, 'rotation': 0, 'opacity': 1, **extra}


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2), 'utf-8')


def create(output):
    output = Path(output).resolve()
    if output.name == 'data':
        raise ValueError('Choose a dedicated preview folder, not a journal data folder.')
    if output.exists() and any(output.iterdir()):
        raise ValueError('The preview folder must be empty; existing files will not be overwritten.')
    weekly = [
        item('intro', 'text', 550, 38, 360, 60, text='把这一周，慢慢收好', font='wenkai', fontSize=26, color='#625344'),
        item('tracker', 'tracker', 555, 105, 350, 210, title='给自己一点小小的照顾', titleAlign='center', rows=['读几页书','好好吃饭','早点休息','出门走走'], cells=[['✓','✓','','✓','✓','',''],['✓','✓','✓','✓','✓','',''],['','✓','','✓','','',''],['✓','','✓','','✓','','']], mode='circles', font='wenkai', fontSize=12, titleFontSize=17),
        item('flower', 'image', 870, 30, 80, 100, assetId='builtin-1', rotation=12),
        item('day-one', 'text', 245, 92, 184, 75, text='周一的小确幸\n路上遇到一只\n慢悠悠的猫。', font='wenkai', fontSize=17, color='#665c50'),
        item('day-two', 'text', 30, 255, 175, 78, text='读完一章书\n把喜欢的句子\n留在这里。', font='wenkai', fontSize=17, color='#665c50'),
        item('cup', 'image', 345, 251, 100, 90, assetId='builtin-2', rotation=-8),
        item('day-three', 'text', 250, 220, 190, 55, text='咖啡香气的一天', font='mashan', fontSize=21, color='#725a44'),
        item('note', 'note', 560, 380, 200, 205, date='2026-12-04', customText='慢一点', font='wenkai', fontSize=47, rotation=-4),
        item('mountain', 'image', 780, 371, 170, 160, assetId='builtin-8', rotation=5),
        item('weekend', 'text', 270, 540, 170, 78, text='周末留一点空白\n散步、晒太阳\n和自己待一会儿。', font='wenkai', fontSize=17, color='#665c50'),
        item('sun', 'image', 78, 552, 90, 90, assetId='builtin-5'),
        item('ribbon', 'image', 690, 353, 90, 60, assetId='builtin-7', rotation=-9),
        item('caption', 'text', 778, 550, 170, 70, text='想留住的，\n都是很小的事情。', font='wenkai', fontSize=20, color='#725a44'),
        item('notice', 'text', 685, 630, 250, 30, text='公开演示 · 虚构记录', font='sans', fontSize=10, color='#999080'),
        item('tab', 'tab', -35, 420, 100, 32, text='一周的碎片', edge='left', edgeVersion=2, font='wenkai', fontSize=14, paperColor='#cfbca7', textColor='#594b3f', opacity=.65),
    ]
    free = [
        item('free-title', 'text', 260, 80, 640, 80, text='一张自由的纸，装下喜欢的生活', font='wenkai', fontSize=30, color='#625344'),
        item('free-copy', 'text', 90, 260, 330, 190, text='截图、照片、文字和贴纸\n都可以放在自己的位置。\n\n今天只写一句也没关系，\n有空再慢慢布置。', font='wenkai', fontSize=22, color='#665c50'),
        item('free-mountain', 'image', 570, 220, 260, 235, assetId='builtin-8', rotation=-5),
        item('free-cup', 'image', 775, 400, 115, 115, assetId='builtin-2', rotation=8),
        item('free-leaf', 'image', 430, 425, 110, 130, assetId='builtin-1', rotation=-15),
        item('free-caption', 'text', 560, 530, 320, 80, text='内容先留下，美感慢慢来。', font='mashan', fontSize=27, color='#725a44'),
        item('free-notice', 'text', 685, 630, 250, 30, text='公开演示 · 虚构记录', font='sans', fontSize=10, color='#999080'),
    ]
    value = {'schemaVersion': 2, 'revision': 1, 'pages': [
        {'id':'demo-weekly','layout':'weekly','color':'#f6f2e8','paper':{'texture':'natural','pattern':'grid'},'items':weekly},
        {'id':'demo-free','layout':'free','color':'#fafafa','paper':{'texture':'natural','pattern':'grid'},'items':free},
    ]}
    write(output/'weeks/2026-11-30.json', value)
    write(output/'settings.json', {'backgroundMode':'dark','backgroundImages':{}})
    print('Fictional preview created. Use AUTODIARIES_DATA_DIR to run it separately.')


if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output',required=True)
    create(parser.parse_args().output)
