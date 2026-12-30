"""Capture the credential-free shell only, on loopback, with an ephemeral verifier."""
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from argon2 import PasswordHasher
from playwright.sync_api import sync_playwright
from werkzeug.serving import make_server, WSGIRequestHandler
import sys, secrets

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from app.site import create
dest=ROOT/'artifacts'
dest.mkdir(exist_ok=True)
class QuietHandler(WSGIRequestHandler):
    def log(self,*args,**kwargs):pass

@contextmanager
def handler():
    with TemporaryDirectory() as folder:
        p=Path(folder)
        fp=p/'account'
        fp.write_text("demo "+PasswordHasher(time_cost=3,memory_cost=32768,parallelism=2).hash(secrets.token_hex(24)))
        app=create(fp,p/'tmp.db',origin='http://127.0.0.1',panel=('127.0.0.1',1))
        srv=make_server('127.0.0.1',0,app,threaded=True,request_handler=QuietHandler)
        th=Thread(target=srv.serve_forever,daemon=True)
        th.start()
        try:
            yield 'http://127.0.0.1:'+str(srv.server_port)
        finally:
            srv.shutdown()
            th.join(3)

if __name__ == "__main__":
    with handler() as base,sync_playwright() as b:
        browser=b.chromium.launch()
        samples=[('light',1440,930,'zh-CN'),('dark',1280,800,'zh-CN'),('phone',390,844,'zh-CN'),('short',1024,640,'en-US'),('small',320,568,'en-US'),('landscape',844,390,'zh-CN')]
        for label,w,h,locale in samples:
            if 'quick' in sys.argv and label!='light':continue
            color='dark' if label=='dark' else 'light'
            ctx=browser.new_context(viewport={'width':w,'height':h},locale=locale,
                color_scheme=color,reduced_motion='reduce',device_scale_factor=1)
            page=ctx.new_page()
            page.on("pageerror",lambda msg: print(str(msg)[:160]))
            page.goto(base,wait_until='load')
            page.wait_for_timeout(340)
            assert not page.locator('canvas,figure').count()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            box=page.locator('.access').bounding_box()
            assert abs(box['x']+box['width']/2-w/2)<1
            if h>=568:
                assert abs(box['y']+box['height']/2-h/2)<1, (label,box)
            assert page.locator('.mast').bounding_box()['y']+page.locator('.mast').bounding_box()['height']<box['y']
            page.screenshot(path=dest/(label+'.png'),scale='css',full_page=True)
            print(label,box,page.title())
            ctx.close()
        browser.close()
