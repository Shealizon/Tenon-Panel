"""Independent HTTPS session and browser test. All identities and projects are synthetic."""
from contextlib import contextmanager
from tempfile import TemporaryDirectory
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright, expect
from flask import Flask,Response,send_from_directory
from argon2 import PasswordHasher
import json,os,re,secrets,socket,sys,subprocess
sys.path.insert(0,str(Path(__file__).resolve().parent))
from review import ROOT,QuietHandler,dest,create,make_server

def demo_panel():
    panel=Flask("fake")
    @panel.get("/")
    def index():
        return Response("""<!doctype html><html lang="zh-CN"><head><title>Fixture</title>
        <meta name="viewport" content="width=device-width,initial-scale=1">
        </head><body data-page="home"><header><div class="tools"></div></header>
        <main id="fixture">Signed-in browser fixture</main></body></html>""",content_type="text/html; charset=utf-8")
    return panel

@contextmanager
def local():
    with TemporaryDirectory() as tmp:
        d=Path(tmp)
        crt=d/'test.crt'
        key=d/'key.pem'
        subprocess.run(['/usr/bin/openssl','req','-x509','-newkey','rsa:2048','-subj','/CN=localhost',
                        '-nodes','-days','1','-out',str(crt),'-keyout',str(key)],check=True,
                       stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        fp=d/'account'
        pwd=secrets.token_urlsafe(25)
        fp.write_text('demo '+PasswordHasher(time_cost=3,memory_cost=32768,parallelism=2).hash(pwd))
        panel=make_server('127.0.0.1',0,demo_panel(),threaded=True,request_handler=QuietHandler)
        srv=make_server('127.0.0.1',0,lambda e,s:[],threaded=True,request_handler=QuietHandler,ssl_context=(str(crt),str(key)))
        base='https://127.0.0.1:'+str(srv.server_port)
        srv.app=create(fp,d/'sessions',origin=base,panel=('127.0.0.1',panel.server_port))
        for service in (panel,srv):
            Thread(target=service.serve_forever,daemon=True).start()
        try: yield base,pwd
        finally:
            for service in (srv,panel):
                service.shutdown();service.server_close()

def flow(browser,base,pwd,label,mobile=False):
    errors=[]
    per=[]
    def ok(name):per.append(name)
    width=390 if mobile else 1280
    ctx=browser.new_context(viewport={'width':width,'height':834},locale='zh-CN',
           ignore_https_errors=True,is_mobile=mobile,has_touch=mobile,reduced_motion="reduce")
    p=ctx.new_page()
    p.set_default_timeout(4500)
    p.on('pageerror',lambda err:errors.append(str(err)[:140]))
    p.on('console',lambda msg:errors.append(msg.text[:140]) if 'Content Security Policy' in msg.text or 'violates' in msg.text else None)
    try:
        link=base+'/?scene=home#fixture'
        p.goto(link)
        expect(p.locator('#title')).to_have_accessible_name('Tenon 登录')
        expect(p.locator('.registration button')).to_be_disabled()
        assert p.locator('[role=alert]:visible').count()==0
        ok("initial")
        assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
        assert p.evaluate("document.documentElement.dataset.still")== "true"
        assert p.locator("canvas,figure").count()==0
        box=p.locator(".access").bounding_box()
        assert abs(box["x"]+box["width"]/2-width/2)<1 and abs(box["y"]+box["height"]/2-417)<1
        assert p.locator('.access').evaluate("el => getComputedStyle(el).animationName")=='none'
        ok('centering_and_reduced_motion')
        p.locator('#theme').click()
        assert p.evaluate("document.documentElement.dataset.theme")=="dark"
        p.locator('#language').click()
        p.locator('[data-lang=en]').click()
        expect(p.locator('#title')).to_have_accessible_name('Tenon sign in')
        p.reload()
        expect(p.locator('#title')).to_have_accessible_name('Tenon sign in')
        assert p.evaluate("document.documentElement.dataset.theme")=="dark"
        p.locator('#help').click()
        expect(p.locator('dialog')).to_be_visible()
        p.keyboard.press('Escape')
        expect(p.locator('dialog')).to_be_hidden()
        ok("language_help_theme")
        p.locator('#submit').click()
        expect(p.locator('#username')).to_be_focused()
        expect(p.locator('#password-error')).to_be_visible()
        p.locator('#username').fill('demo')
        p.locator('#username').press('Enter')
        expect(p.locator('#password')).to_be_focused()
        ok('required')
        p.locator('#password').fill('temporary-input')
        p.locator('#reveal').click()
        expect(p.locator('#password')).to_have_attribute('type','text')
        p.locator('#reveal').click()
        expect(p.locator('#password')).to_have_attribute('type','password')
        ok('reveal')
        p.locator('#submit').click()
        expect(p.locator('#error')).to_have_text('Incorrect username or password. Try again.')
        expect(p.locator('#submit')).to_be_enabled()
        ok('invalid')
        p.locator('.remember').click()
        expect(p.locator('#remember')).to_be_checked()
        p.locator('#password').fill(pwd)
        p.locator('#password').press('Enter')
        expect(p.locator('#fixture')).to_be_visible()
        assert p.url==link,p.url
        assert p.evaluate('document.cookie')==''
        jar=ctx.cookies()
        assert len(jar)==1 and all(jar[0][k] for k in ('httpOnly','secure')) and jar[0]['expires']>0
        ok('signin_and_return')
        other=ctx.new_page()
        other.goto(base+'/login')
        expect(other.locator('#fixture')).to_be_visible()
        expect(p.locator('#cloud-logout')).to_be_visible()
        p.locator('#cloud-logout').click()
        expect(p.locator('#cloud-session')).to_be_visible()
        p.locator('#cloud-session button:first-child').click()
        expect(p.locator('#cloud-session')).to_be_hidden()
        ok('cancel_logout')
        p.locator('#cloud-logout').click()
        p.locator('#cloud-session button:last-child').click()
        expect(p.locator('#username')).to_be_visible()
        expect(other.locator('#username')).to_be_visible()
        assert not ctx.cookies()
        other.close()
        ok('logout_and_sync')
        p.goto(link)
        p.locator('#username').fill('demo')
        p.locator('#password').fill(pwd)
        p.locator('#submit').click()
        expect(p.locator('#fixture')).to_be_visible()
        assert ctx.cookies()[0]['expires']<=0
        ctx.clear_cookies()
        p.evaluate("fetch('/_access/status').then(res=>res.status)")
        expect(p.locator('#cloud-session.expired')).to_be_visible()
        p.keyboard.press('Escape')
        expect(p.locator('#cloud-session.expired')).to_be_visible()
        with ctx.expect_page(timeout=5500) as opened:
            p.locator('#cloud-session button:last-child').click()
        login=opened.value
        login.set_default_timeout(5200)
        login.locator('#username').fill('demo')
        login.locator('#password').fill(pwd)
        login.locator('#submit').click()
        expect(login.locator('#fixture')).to_be_visible()
        p.bring_to_front()
        expect(p.locator('#cloud-session.expired')).to_have_count(1)
        expect(p.locator('#cloud-session')).to_be_hidden()
        assert p.url==link
        ok('expiry_without_reposting')
        assert not errors,errors
        ok('console_clean')
        print(label,'passed',len(per))
        return per
    except Exception:
        print(label,'stopped after',per,errors,flush=True)
        raise
    finally:
        ctx.close()

if __name__=='__main__':
    report={}
    with local() as (base,key),sync_playwright() as engine:
        for e in ('chromium','webkit'):
            if len(sys.argv)>1 and sys.argv[1]!=e:continue
            if e=='chromium': b=engine.chromium.launch()
            else:
                b=engine.webkit.launch(executable_path=os.environ.get("TENON_TEST_WEBKIT"))
            try:
                for mob in (False,True):
                    name=e+('-mobile' if mob else '-desktop')
                    report[name]=flow(b,base,key,name,mob)
            finally:b.close()
    if len(report)==4:
        (dest/'browser.json').write_text(json.dumps(report,indent=2)+'\n')
