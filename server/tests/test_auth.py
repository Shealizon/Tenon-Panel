"""No Tenon process, project, production password or network required."""
import secrets
import sqlite3
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from argon2 import PasswordHasher

from app.site import create
from app.sessions import IDLE, LONG, SHORT, SESSION, Limited, Sessions

HOST = 'https://cloud.test'
HEADERS = {'Origin': HOST, 'Sec-Fetch-Site':'same-origin', 'X-Tenon-Access':'1'}
LOGIN = '/_access/login'
LOGOUT = '/_access/logout'
STATUS = '/_access/status'
VERIFY = '/_tenon_internal/check'
HASHER = PasswordHasher(time_cost=3,memory_cost=32768,parallelism=2)


class Gate(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw = secrets.token_urlsafe(24)
        cls.phc = HASHER.hash(cls.pw)

    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.user = self.root/'test.account'
        self.user.write_text('cloud '+self.phc)
        self.db = self.root/'db.sqlite'
        self.app = create(self.user,self.db,origin=HOST)
        self.agent = self.app.test_client()
        self.good = {'username':'cloud','password':self.pw,'remember':False}

    def get(self,path,**kwargs):
        return self.agent.get(path,base_url=HOST,**kwargs)

    def post(self,path=LOGIN,body=None,headers=None):
        return self.agent.post(path,base_url=HOST,json=self.good if body is None else body,
                               headers=HEADERS if headers is None else headers)

    def test_signed_out(self):
        for p in ('/', '/?scene=home', '/login', '/start.html', '/index.html'):
            with self.subTest(path=p):
                r=self.get(p)
                self.assertEqual(r.status_code,200)
                self.assertIn(b'id="signin"',r.data)
                self.assertNotIn(b'/panel.js',r.data)
                self.assertNotIn('WWW-Authenticate',r.headers)
                self.assertNotIn('Set-Cookie',r.headers)
                self.assertIn("frame-ancestors 'none'",r.headers['Content-Security-Policy'])
                self.assertIn('no-store',r.headers['Cache-Control'])

    def test_no_registration_or_external_redirect(self):
        for path in ['/register','/_access/register','/_access/signup','/_access/password-reset']:
            self.assertEqual(self.post(path).status_code,404)
        self.assertNotIn(b'<canvas', self.get('/').data)
        self.assertNotIn(b'<figure', self.get('/').data)
        self.assertIn(b'type="button" disabled aria-describedby="soon"',self.get('/').data)
        self.post()
        self.assertEqual(self.get('/login?next=https://example.invalid').headers['Location'],'/')

    def test_no_basic(self):
        r=self.get(VERIFY,headers={'Authorization':'Basic ignored'})
        self.assertEqual((r.status_code,r.headers['X-Tenon-Session']),(401,'required'))
        self.assertNotIn('WWW-Authenticate',r.headers)

    def test_status_and_assets(self):
        for p in (STATUS,VERIFY,'/_access/assets/account.js','/_access/assets/account.css'):
            self.assertEqual(self.get(p).status_code,401)
        for p in ('/_access/assets/unknown','/_access/assets/site.py','/_access/assets/login.html','/_access/assets/plot.js','/_access/assets/day.webp'):
            self.assertEqual(self.get(p).status_code,404)
        for name in ('init.js','sign.css','sign.js','mark.svg'):
            r=self.get('/_access/assets/'+name)
            self.assertEqual(r.status_code,200)
            r.close()

    def test_non_origin(self):
        for mods in ({'Origin':None},{'Origin':'null'},{'Origin':'https://unrelated.test'},
                     {'Sec-Fetch-Site':'cross-site'},{'X-Tenon-Access':'0'}):
            h={k:v for k,v in (HEADERS|mods).items() if v is not None}
            for route in [LOGIN,LOGOUT]:
                self.assertEqual(self.post(route,headers=h).status_code,403)
        self.assertEqual(self.agent.get('/',base_url='https://unknown.test').status_code,400)

    def test_only_json(self):
        for path in (LOGIN,LOGOUT):
            self.assertEqual(self.get(path).status_code,405)
            self.assertEqual(self.agent.post(path,base_url=HOST,data={'a':'b'},headers=HEADERS).status_code,415)
        self.assertEqual(self.post(body={'password':'a'*4097}).status_code,413)
        self.assertEqual(self.post(LOGIN+'?extra=1').status_code,413)

    def test_strict_fields(self):
        for bad in ({'username':[]},{'password':False},{'password':''},{'password':'\udfff'},
                    {'password':'a'*1025},{'username':'x'*129},{'extra':'prohibited'},{'remember':'true'}):
            r=self.post(body=self.good|bad)
            self.assertEqual(r.status_code,400)
            self.assertNotIn('Set-Cookie',r.headers)

    def test_ambiguous_input(self):
        for body in ('{}','null','[1,2]','not-json'):
            r=self.agent.post(LOGIN,base_url=HOST,headers=HEADERS,data=body,content_type='application/json')
            self.assertEqual(r.status_code,400)

    def test_error_is_generic(self):
        a=self.post(body=self.good|{'username':'other'})
        b=self.post(body=self.good|{'password':'invalid-test-input'})
        self.assertEqual(a.status_code,401)
        self.assertEqual(a.data,b.data)
        self.assertNotIn('Set-Cookie',a.headers)
        self.assertNotIn('WWW-Authenticate',a.headers)

    def test_auth_cookie_and_logout(self):
        r=self.post()
        self.assertEqual(r.status_code,200)
        settings=r.headers['Set-Cookie']
        for f in ('__Host-tenon-cloud=', 'HttpOnly','Secure', 'Path=/','SameSite=Lax'):
            self.assertIn(f,settings)
        for f in ('Domain=','Max-Age','Expires'):
            self.assertNotIn(f,settings)
        self.assertTrue(self.get(STATUS).json['authenticated'])
        self.assertEqual(self.get(VERIFY).status_code,204)
        self.assertEqual(self.post(LOGOUT,{}).status_code,200)
        self.assertEqual(self.get(STATUS).status_code,401)
        self.assertEqual(self.post(LOGOUT,{}).status_code,200)

    def test_remember_and_rotation(self):
        a=self.post(body=self.good|{'remember':True})
        self.assertIn('Max-Age='+str(LONG),a.headers['Set-Cookie'])
        first=self.agent.get_cookie(SESSION,domain='cloud.test').value
        self.post()
        second=self.agent.get_cookie(SESSION,domain='cloud.test').value
        self.assertNotEqual(first,second)
        self.agent.set_cookie(SESSION,first,domain='cloud.test')
        self.assertEqual(self.get(STATUS).status_code,401)
        self.assertNotIn(first.encode(),self.db.read_bytes())
        self.assertNotIn(second.encode(),self.db.read_bytes())
        self.assertNotIn(self.pw.encode(),self.db.read_bytes())

    def test_distinct_devices_and_revoke(self):
        self.post()
        one=self.agent
        self.agent=self.app.test_client()
        self.post()
        self.post(LOGOUT,{})
        self.assertEqual(self.get(STATUS).status_code,401)
        self.agent=one
        self.assertEqual(self.get(STATUS).status_code,200)

    def test_double_cookie_fails_closed(self):
        self.post()
        good=self.agent.get_cookie(SESSION,domain='cloud.test').value
        nojar=self.app.test_client(use_cookies=False)
        r=nojar.get(STATUS,base_url=HOST,headers={'Cookie':f'{SESSION}={good}; {SESSION}=bad'})
        self.assertEqual(r.status_code,401)

    def test_shell_and_backend_headers(self):
        self.post()
        with patch('app.site.HTTPConnection') as h:
            source=h.return_value.getresponse.return_value
            source.status=200
            source.getheader.side_effect=lambda name,*defaults: {'Content-Type':'text/html; charset=utf-8',
                                                               'Content-Security-Policy':'original'}.get(name)
            source.read.return_value=b'<!doctype html><head></head><body>stub</body>'
            r=self.get('/?scene=home',headers={'Authorization':'Basic ignored'})
            self.assertEqual(r.status_code,200)
            self.assertEqual(r.data.count(b'/_access/assets/account.js'),1)
            self.assertIn(b'stub',r.data)
            self.assertEqual(r.headers['Content-Security-Policy'],'original')
            h.return_value.request.assert_called_once_with('GET','/?scene=home',
                headers={'Accept-Encoding':'identity','Connection':'close'})

    def test_no_auth_on_panel_outage(self):
        with patch('app.site.HTTPConnection',side_effect=AssertionError):
            self.assertIn(b'signin',self.get('/').data)

    def test_revoked_on_verifier_update(self):
        self.post()
        token=self.agent.get_cookie(SESSION,domain='cloud.test').value
        self.user.write_text('cloud '+HASHER.hash('synthetic-only'))
        other=create(self.user,self.db,origin=HOST).test_client()
        other.set_cookie(SESSION,token,domain='cloud.test')
        self.assertEqual(other.get(VERIFY,base_url=HOST).status_code,401)

    def test_database_failure_closed(self):
        self.post()
        with patch('app.sessions.sqlite3.connect',side_effect=sqlite3.OperationalError):
            self.assertEqual(self.get(VERIFY).status_code,503)
            self.assertEqual(self.post(LOGOUT,{}).status_code,503)


class Time(unittest.TestCase):
    def setUp(self):
        d=TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.db=Path(d.name)/'tmp'
        self.now=120
        self.store=Sessions(self.db,'test',lambda:self.now)
    def test_idle(self):
        token=self.store.issue(None,False)
        self.now+=IDLE
        self.assertFalse(self.store.valid(token))
    def test_short_max(self):
        token=self.store.issue(None,False)
        for i in range(1,SHORT//3600):
            self.now+=3600
            self.assertTrue(self.store.valid(token))
        self.now+=3600
        self.assertFalse(self.store.valid(token))
    def test_long(self):
        token=self.store.issue(None,True)
        self.now+=LONG-1
        self.assertTrue(Sessions(self.db,'test',lambda:self.now).valid(token))
        self.now+=1
        self.assertFalse(self.store.valid(token))
    def test_max_count(self):
        first=self.store.issue(None,True)
        for _ in range(64):
            last=self.store.issue(None,False)
        self.assertFalse(self.store.valid(first))
        self.assertTrue(self.store.valid(last))
    def test_local_window(self):
        limit=Limited(lambda:self.now)
        for j in range(6):
            self.assertEqual(limit.admit('192.0.2.1')[1],0)
        self.assertEqual(limit.admit('192.0.2.1')[1],60)
        self.assertEqual(limit.admit('192.0.2.2')[1],0)
        self.now+=60
        self.assertEqual(limit.admit('192.0.2.1')[1],0)
    def test_success_releases(self):
        limit=Limited(lambda:self.now)
        for _ in range(10):
            ticket,retry=limit.admit('::1')
            self.assertEqual(retry,0)
            limit.release(ticket)
    def test_synthetic_ipv6_window(self):
        limit=Limited(lambda:self.now)
        for i in range(6):
            limit.admit('2001:db8::'+str(i))
        self.assertGreater(limit.admit('2001:db8::ff')[1],0)

if __name__=='__main__':
    unittest.main()
