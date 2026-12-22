import { chinesePage } from './locale.mjs'
// Isolated PDF intake through the real HTTP server. Only the external archive
// and the model reply are stubbed. No request is made to a third party.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { chromium } from 'playwright'
const proc = spawn(
  process.env.PYTHON || 'python3',
  [
    '-B',
    '-u',
    '-c',
    String.raw`
from pathlib import Path
from tempfile import TemporaryDirectory
import shutil,sys,signal
sys.path.insert(0,"tests")
from web_fixtures import paper
from tenon_runtime import startup,documents
from tenon_runtime.codex import Codex
from tenon_panel.server import listener
startup.codex_path=lambda *a,**k:"/usr/bin/false"
def reply(self,prompt,*a,**kw):
    assert "Theorem 1" in prompt and "PDF 第 2 页" in prompt
    return "test",dict(message="已读第二页",action=dict(kind="reply"))
def download(key):
    assert key=="2401.11111v3"
    return b"\\documentclass{article}\n\\title{From TeX}"
documents._download=download
Codex.turn=reply
import sys
sys.path.insert(0,'tests')
from web_fixtures import local_turns
local_turns().start()
signal.signal(signal.SIGTERM,lambda *_:sys.exit(0))
with TemporaryDirectory() as folder:
    root=Path(folder)
    (root/"paper.pdf").write_bytes(paper("arXiv:2401.11111v3 [math.AP]","Theorem 1"))
    (root/"scan.pdf").write_bytes(paper(""))
    with listener(root,0,interactive=True) as server:
        print(server.server_port,folder,sys.platform=="darwin" or bool(shutil.which("pdftotext")),sep="|")
        server.serve_forever()
`,
  ],
  { cwd: new URL('../', import.meta.url), stdio: ['ignore', 'pipe', 'inherit'] },
)
let browser, p
try {
  const [init] = await once(proc.stdout, 'data')
  const [port, folder, available] = init.toString().trim().split('|')
  if (available === 'True') {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
    p = await chinesePage(browser, { viewport: { width: 1080, height: 780 }, reducedMotion: 'reduce' })
    p.setDefaultTimeout(5200)
    const errors = [],
      documents = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('request', (r) => {
      if (r.url().endsWith('/api/documents'))
        documents.push(r.headers()['content-type'] === 'application/pdf' ? 'PDF' : r.postDataJSON())
    })
    await p.goto('http://127.0.0.1:' + port + '/')
    await p.waitForSelector('#pilotHome #ownerText:enabled')
    await p.setInputFiles('#ownerFiles', folder + '/scan.pdf')
    await p.locator('#ownerError').filter({ hasText: 'OCR' }).waitFor()
    await p.setInputFiles('#ownerFiles', folder + '/paper.pdf')
    await p.waitForSelector('#ownerClips .texSource')
    assert.deepEqual(documents, ['PDF', 'PDF'])
    assert.match(await p.innerText('#ownerClips'), /2 页/)
    assert.equal(await p.locator('#pilotWeb').count(), 0)
    await p.click('.pdfRead')
    assert.match(await p.textContent('#pilotModal .pdfText'), /Theorem 1/)
    await p.keyboard.press('Escape')
    await p.click('#ownerClips .texSource')
    await p.locator('#ownerClips').filter({ hasText: '用 PDF' }).waitFor()
    assert.equal(documents.at(-1).arxiv, '2401.11111v3')
    assert.match(documents.at(-1).pdf, /^[0-9a-f]{32}$/)
    await p.click('.pdfRead')
    assert.match(await p.textContent('#pilotModal .pdfText'), /From TeX/)
    await p.keyboard.press('Escape')
    await p.click('#ownerClips .texSource')
    await p.locator('#ownerClips').filter({ hasText: '获取 TeX' }).waitFor()
    await p.click('#sendOwner')
    await p.locator('#ownerHistory').filter({ hasText: '已读第二页' }).waitFor()
    await p.click('header [data-pilot=start]')
    await p.click('#pick')
    await p.click('#newProject')
    await p.waitForSelector('#intake:visible')
    await p.setInputFiles('#documents', folder + '/paper.pdf')
    await p.click('#attached [data-preview]')
    assert.match(await p.textContent('#attached pre'), /PDF 第 2 页/)
    await p.click('#attached .texSource')
    await p.locator('#attached').filter({ hasText: '用 PDF' }).waitFor()
    await p.click('#attached [data-preview]')
    assert.match(await p.textContent('#attached pre'), /From TeX/)
    await p.setInputFiles('#documents', folder + '/scan.pdf')
    await p.locator('#attached').filter({ hasText: '无文字层 · 仅存原件' }).waitFor()
    assert.deepEqual(errors, [])
    console.log('PDF parsing, Pilot attachment, arXiv source switch and project intake OK')
  } else {
    console.log('PDF extraction needs PDFKit or pdftotext')
    process.exitCode = 77
  }
} catch (e) {
  if (p) console.error((await p.locator('body').innerText()).slice(-550))
  throw e
} finally {
  await browser?.close()
  proc.kill()
}
