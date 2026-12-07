import tempfile, unittest
from pathlib import Path
from unittest.mock import patch
import server
import json
import base64
import threading
import urllib.request
import urllib.error
import sys

class StorageTests(unittest.TestCase):
    @unittest.skipUnless(sys.platform == 'win32', 'Windows exclusive socket behavior')
    def test_single_service_binding(self):
        first=server.LocalServer(('127.0.0.1',0),server.Handler)
        try:
            with self.assertRaises(OSError):
                server.LocalServer(('127.0.0.1',first.server_port),server.Handler)
        finally:
            first.server_close()
    def test_blank_filter(self):
        w=server.clean_week({'pages':[{'items':[]},{'items':[{'type':'text','text':'  '}]},{'items':[{'type':'text','text':'one','x':0,'y':0}]}]})
        self.assertEqual(len(w['pages']),1)
    def test_reference_not_copied(self):
        i={'type':'image','assetId':'a'*32,'x':0,'y':0,'w':20,'h':20}
        self.assertEqual(server.clean_week({'pages':[{'items':[i]}]})['pages'][0]['items'][0]['assetId'],'a'*32)
    def test_key_validation(self):
        self.assertEqual(server.week_key('2026-10-26'),'2026-10-26')
        for key in ['../../x','2026-10-30','2026-13-01']:
            with self.assertRaises(ValueError): server.week_key(key)
    def test_bad_geometry(self):
        with self.assertRaises(ValueError):server.clean_week({'pages':[{'items':[{'type':'text','text':'x','x':float('nan')}]}]})
    def test_atomic_write(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'w.json'
            server.write_json(p,{'text':'纸间'})
            self.assertEqual(server.read_json(p,{}),{'text':'纸间'})
            self.assertFalse(p.with_suffix('.tmp').exists())

class ApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        cls.old_data, cls.old_port = server.DATA, server.PORT
        server.DATA = Path(cls.temp.name)
        cls.http = server.ThreadingHTTPServer(('127.0.0.1', 0), server.Handler)
        server.PORT = cls.http.server_port
        cls.base = f'http://127.0.0.1:{server.PORT}'
        cls.thread = threading.Thread(target=cls.http.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.http.shutdown()
        cls.http.server_close()
        cls.thread.join()
        server.DATA, server.PORT = cls.old_data, cls.old_port
        cls.temp.cleanup()

    def request(self, path, data=None, token=server.TOKEN):
        headers = {'X-Diaries-Token': token, 'Content-Type': 'application/json'}
        req = urllib.request.Request(self.base+path, data=None if data is None else json.dumps(data).encode(), headers=headers)
        with urllib.request.urlopen(req) as response:
            return json.load(response)

    def test_save_reload_revision_and_blank_deletion(self):
        key = '2026-10-26'
        payload = {'revision':0,'pages':[{'id':'one','items':[{'type':'text','text':'手账'}]},{'items':[]}]}
        result = self.request('/api/weeks/'+key, payload)
        self.assertTrue(result['stored'])
        stored = self.request('/api/weeks/'+key)['saved']
        self.assertEqual(len(stored['pages']),1)
        self.assertEqual(stored['pages'][0]['items'][0]['text'],'手账')
        with self.assertRaises(urllib.error.HTTPError) as error:
            self.request('/api/weeks/'+key,payload)
        self.assertEqual(error.exception.code,409)
        result=self.request('/api/weeks/'+key,{'revision':stored['revision'],'pages':[]})
        self.assertFalse(result['stored'])
        self.assertEqual(result['revision'],0)
        self.assertIsNone(self.request('/api/weeks/'+key)['saved'])
        self.assertTrue(list((server.DATA/'backups').glob('*.json')))

    def test_draft_discard_and_save_clears_draft(self):
        key='2026-11-02'
        payload={'revision':0,'pages':[{'items':[{'type':'text','text':'草稿'}]}]}
        self.request('/api/drafts/'+key,payload)
        self.assertIsNotNone(self.request('/api/weeks/'+key)['draft'])
        self.request('/api/drafts/'+key,{'discard':True})
        self.assertIsNone(self.request('/api/weeks/'+key)['draft'])
        self.request('/api/drafts/'+key,payload)
        self.request('/api/weeks/'+key,payload)
        self.assertIsNone(self.request('/api/weeks/'+key)['draft'])

    def test_transparent_asset_stays_central(self):
        png=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==')
        asset=self.request('/api/assets',{'name':'transparent','data':'data:image/png;base64,'+base64.b64encode(png).decode()})
        p=server.DATA/'assets'/Path(asset['url']).name
        self.assertEqual(p.read_bytes(),png)
        for key in ['2026-11-09','2026-11-16']:
            self.request('/api/weeks/'+key,{'pages':[{'items':[{'type':'image','assetId':asset['id']}]}]})
        self.assertEqual(len(list((server.DATA/'assets').glob('*.png'))),1)
        self.assertTrue(p.exists())

    def test_no_csrf_or_path_escape(self):
        with self.assertRaises(urllib.error.HTTPError) as error:
            self.request('/api/weeks/2026-11-23',{'pages':[]},token='wrong')
        self.assertEqual(error.exception.code,403)

    def test_rich_text_shape_and_bookmark_index(self):
        runs=[{'text':'A','size':18,'color':'#333333'},{'text':'B','size':24,'color':'#cc3333','underline':True}]
        self.request('/api/weeks/2030-01-07',{'pages':[{'id':'source-page','items':[
            {'id':'rich','type':'text','text':'AB','richText':{'text':runs}},
            {'id':'shape','type':'shape','kind':'triangle','rotation':44.7},
            {'id':'bookmark','type':'tab','text':'index','edge':'top','slot':0,'rotation':90},
        ]}]})
        saved=self.request('/api/weeks/2030-01-07')['saved']
        self.assertEqual(saved['schemaVersion'],2)
        self.assertEqual(saved['pages'][0]['items'][0]['richText']['text'],runs)
        self.assertEqual(saved['pages'][0]['items'][1]['rotation'],44.7)
        index=self.request('/api/init')['bookmarks']
        match=next(b for b in index if b['id']=='bookmark')
        self.assertEqual((match['week'],match['pageId']),('2030-01-07','source-page'))
        blank=self.request('/api/weeks/2030-01-14',{'pages':[]})
        self.assertFalse(blank['stored'])

    def test_scene_settings_local_only(self):
        value={'backgroundMode':'rain','backgroundImages':{}}
        self.assertEqual(self.request('/api/settings',value),value)
        self.assertEqual(self.request('/api/init')['settings'],value)
        with self.assertRaises(urllib.error.HTTPError) as error:
            self.request('/api/settings',{'backgroundMode':'sunny','backgroundImages':{'sunny':'https://outside.example/photo.jpg'}})
        self.assertEqual(error.exception.code,400)
        with self.assertRaises(urllib.error.HTTPError) as error:
            self.request('/assets/../../server.py')
        self.assertEqual(error.exception.code,403)

    def test_backup_retention_and_unchanged_save(self):
        key='2031-02-03'
        value={'revision':0,'pages':[{'id':'retention','items':[{'type':'text','text':'0'}]}]}
        for n in range(9):
            value['pages'][0]['items'][0]['text']=str(n)
            result=self.request('/api/weeks/'+key,value)
            value['revision']=result['revision']
        paths=list((server.DATA/'backups').glob(key+'-*.json'))
        self.assertEqual(len(paths),5)
        self.assertEqual(sorted(int(server.read_json(p,{})['pages'][0]['items'][0]['text']) for p in paths),[3,4,5,6,7])
        result=self.request('/api/weeks/'+key,value)
        self.assertEqual(result['revision'],value['revision'])
        self.assertEqual(len(list((server.DATA/'backups').glob(key+'-*.json'))),5)

    def test_asset_rename_delete_restore_keeps_references(self):
        for action,extra in [('rename',{'name':'新的橄榄枝'}),('delete',{}),('restore',{})]:
            result=self.request('/api/assets/manage',{'id':'builtin-1','action':action,**extra})
        self.assertEqual(result['preferences']['builtin-1'],{'name':'新的橄榄枝','hidden':False})
        with self.assertRaises(urllib.error.HTTPError):self.request('/api/assets/manage',{'id':'../../x','action':'delete'})

    def test_search_saved_text_and_table(self):
        key='2031-02-10'
        self.request('/api/weeks/'+key,{'pages':[{'id':'search','items':[{'id':'target','type':'tracker','title':'读书','rows':['知识 ABC'],'cells':[['笔记']]}]}]})
        results=self.request('/api/search?q='+urllib.parse.quote('abc'))['results']
        hit=next(h for h in results if h['week']==key)
        self.assertEqual((hit['pageId'],hit['pageIndex'],hit['itemId']),('search',0,'target'))
        self.assertIn('知识 ABC',hit['text'])
        self.assertEqual(server.search_week({'pages':[{'items':[{'id':'legacy','text':'空字段','rows':None,'cells':None}]}]},key,'空字段')[0]['itemId'],'legacy')

    def test_local_snapshot_and_prompt(self):
        data='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='
        result=self.request('/api/snapshots',{'week':'2031-02-17','page':2,'data':data,'prompt':'请分析这张手账'})
        self.assertTrue(Path(result['path']).is_file())
        self.assertEqual(Path(result['path']).with_suffix('.txt').read_text('utf-8'),'请分析这张手账')
        self.assertTrue(result['url'].startswith('/snapshots/2031-02-17-p2-'))
        with self.assertRaises(urllib.error.HTTPError):self.request('/api/snapshots',{'week':'../bad','data':data})

if __name__ == '__main__':
    unittest.main()
