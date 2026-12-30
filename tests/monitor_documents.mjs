import { chinesePage } from './locale.mjs'
// Isolated PDF intake through the real HTTP server. Only the external archive
// and the model reply are stubbed. No request is made to a third party.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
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
from tenon_runtime import startup,documents,references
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
    (root/"long.pdf").write_bytes(paper(*(f"Page {n}" for n in range(1,1002))))
    for name, count in [("early", 3), ("final", 6), ("other", 6)]:
        (root/(name+".pdf")).write_bytes(paper(*(f"{name} page {n}" for n in range(1,count+1))))
    size=0
    if sys.platform=="darwin" or shutil.which("pdftotext"):
        pdf=references.parse_upload(root,(root/"paper.pdf").read_bytes())
        size=len(pdf["content"].encode())
        references.dispatch(root,dict(run="@library",action="upload",auto=False,
            file=dict(name="paper.pdf.txt",content=pdf["content"],origin=pdf["origin"])))
    with listener(root,0,interactive=True) as server:
        print(f"{server.server_port}|{folder}|{size}")
        server.serve_forever()
`,
  ],
  { cwd: new URL('../', import.meta.url), stdio: ['ignore', 'pipe', 'inherit'] },
)
let browser, p
try {
  const [init] = await once(proc.stdout, 'data')
  const [port, folder, size] = init.toString().trim().split('|')
  const bytes = Number(size)
  if (bytes) {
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
    await p.click('#ownerClips .clipRead')
    await p.waitForSelector('.uploadPreview canvas')
    await p.click('.uploadPreview [data-pdf=text]')
    assert.doesNotMatch(await p.textContent('.uploadPreview pre'), /Theorem 1/)
    await p.click('.uploadPreview .pmPage button:last-child')
    assert.match(await p.textContent('.uploadPreview pre'), /Theorem 1/)
    assert.match(await p.textContent('.uploadPreview .spaceHead'), /助手按需读取提取文本/)
    await p.keyboard.press('Escape')
    await p.click('#ownerClips .texSource')
    await p.locator('#ownerClips').filter({ hasText: '用 PDF' }).waitFor()
    assert.equal(documents.at(-1).arxiv, '2401.11111v3')
    assert.match(documents.at(-1).pdf, /^[0-9a-f]{32}$/)
    await p.click('#ownerClips .clipRead')
    assert.match(await p.textContent('#pilotModal .pmText'), /From TeX/)
    await p.keyboard.press('Escape')
    await p.click('#ownerClips .texSource')
    await p.locator('#ownerClips').filter({ hasText: '获取 TeX' }).waitFor()
    await p.click('#sendOwner')
    await p.locator('#ownerHistory').filter({ hasText: '已读第二页' }).waitFor()
    await p.click('header [data-pilot=start]')
    await p.click('#pick')
    await p.click('#newProject')
    await p.waitForSelector('#intake:visible')
    const usage = p.locator('#filesSize')
    const checkName = async (index, name) => {
      const row = p.locator('#attached .intakeFile').nth(index)
      await row.waitFor()
      assert.equal(await row.locator('b').innerText(), name)
      for (const attr of ['title', 'aria-label']) {
        assert.equal(await row.locator('[data-preview]').getAttribute(attr), name)
        assert.equal(await row.locator('[data-remove]').getAttribute(attr), '移除 ' + name)
      }
    }
    const openPDF = async (index, name) => {
      await checkName(index, name)
      await p.locator('#attached [data-preview]').nth(index).click()
      await p.waitForSelector('.uploadPreview [data-pdf-reader] canvas')
      assert.equal(await p.getAttribute('.uploadPreview', 'aria-label'), name)
      assert.equal(await p.textContent('.uploadPreview .pdfTitle'), name)
      assert.equal(await p.getAttribute('.uploadPreview .pdfTitle', 'title'), name)
    }
    const fromShelf = async (alias) => {
      await p.click('#addDocument')
      await p.click('.attachmentMenu button:last-child')
      await p.check('#paperPicker .paperChoice:has-text("paper.pdf") input')
      if (alias) assert.equal(await p.innerText('#paperPicker .alias'), '本次使用 ' + alias)
      await p.click('#paperPicker .primary')
      await p.waitForSelector('#paperPicker', { state: 'detached' })
    }
    await p.setInputFiles('#documents', folder + '/paper.pdf')
    await openPDF(0, 'paper.pdf')
    assert.equal(await usage.innerText(), '1 / 8 提取文本 ' + bytes + ' B')
    assert.match(await usage.getAttribute('title'), /10 MiB.*20 MiB.*PDF 原件.*32 MiB/)
    assert.equal(await p.textContent('.uploadPreview .pdfTools small span'), '2')
    await p.click('.uploadPreview [data-pdf=text]')
    assert.match(await p.textContent('.uploadPreview pre'), /PDF 第 1 页/)
    await p.click('.uploadPreview .pmPage button:last-child')
    assert.match(await p.textContent('.uploadPreview pre'), /PDF 第 2 页/)
    await p.click('.uploadPreview button:has-text("查看原页")')
    await p.waitForSelector('.uploadPreview [data-pdf-reader] canvas')
    await p.keyboard.press('Escape')
    await p.waitForSelector('.uploadPreview', { state: 'detached' })
    await fromShelf('paper (2).pdf')
    assert.equal(await usage.innerText(), '2 / 8 提取文本 ' + 2 * bytes + ' B')
    await openPDF(1, 'paper (2).pdf')
    await p.keyboard.press('Escape')
    await p.click('#attached [data-remove="1"]')
    // A user-provided text file can legitimately have this suffix.
    await p.setInputFiles('#documents', {
      name: 'notes.PDF.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('\uFEFF备注'),
    })
    await checkName(1, 'notes.PDF.txt')
    await p.click('#attached [data-preview="1"]')
    assert.equal(await p.textContent('#attached pre'), '备注')
    assert.equal(await usage.innerText(), '2 / 8 文本合计 ' + (bytes + 6) + ' B')
    await p.click('#attached [data-remove="1"]')
    await p.click('#attached .texSource')
    await p.locator('#attached').filter({ hasText: '用 PDF' }).waitFor()
    await checkName(0, 'arXiv-2401.11111v3.tex')
    assert.match(await usage.innerText(), /文本合计/)
    await p.click('#attached [data-preview]')
    assert.match(await p.textContent('#attached pre'), /From TeX/)
    await p.click('#attached .texSource')
    await p.locator('#attached').filter({ hasText: '获取 TeX' }).waitFor()
    await checkName(0, 'paper.pdf')
    assert.equal(await usage.innerText(), '1 / 8 提取文本 ' + bytes + ' B')
    await p.click('#attached [data-remove="0"]')
    assert.equal(await usage.textContent(), '')
    assert.equal(await usage.getAttribute('title'), null)
    await p.setInputFiles('#documents', folder + '/scan.pdf')
    await p.locator('#attached').filter({ hasText: '无文字层 仅存原件' }).waitFor()
    assert.equal(await usage.innerText(), '1 / 8 仅原件')
    assert.equal(await p.locator('#attached [data-missing]').count(), 0)
    await openPDF(0, 'scan.pdf')
    assert.equal(await p.locator('.uploadPreview [data-pdf=text]:visible').count(), 0)
    await p.keyboard.press('Escape')
    await p.waitForSelector('.uploadPreview', { state: 'detached' })
    await fromShelf()
    await checkName(1, 'paper.pdf')
    assert.equal(await usage.innerText(), '2 / 8 提取文本 ' + bytes + ' B')
    await p.fill('#commissionText', '请核对 $a+b$')
    await p.setViewportSize({ width: 360, height: 800 })
    await usage.waitFor()
    assert.ok(
      await usage.evaluate(
        (el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth,
      ),
    )
    if (process.env.SCREENSHOTS) await p.screenshot({ path: process.env.SCREENSHOTS + '/intake-pdf.png' })
    await p.setViewportSize({ width: 1080, height: 780 })
    await p.setInputFiles('#documents', folder + '/long.pdf')
    await p.click('#attached [data-preview]:has-text("long.pdf")')
    await p.waitForSelector('.uploadPreview [data-pdf-reader] canvas')
    const field = p.locator('.uploadPreview .pdfTools input')
    for (const width of [1440, 360]) {
      await p.setViewportSize({ width, height: 900 })
      for (const number of ['88', '108', '122', '１００１']) {
        await field.fill(number)
        await field.press('Enter')
        assert.equal(await field.inputValue(), number.normalize('NFKC'))
        for (const focus of [false, true]) {
          if (focus) await field.focus()
          assert.ok(
            await field.evaluate((el) => {
              const s = getComputedStyle(el)
              const ctx = document.createElement('canvas').getContext('2d')
              ctx.font = s.font
              return (
                el.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) >=
                  ctx.measureText(el.value).width && el.scrollWidth <= el.clientWidth
              )
            }),
          )
        }
      }
    }
    await p.keyboard.press('Escape')
    await p.reload()
    await p.click('#pick')
    await p.click('#newProject')
    await checkName(1, 'paper.pdf')
    assert.equal(await usage.innerText(), '3 / 8 待补文件')
    await fromShelf()
    await checkName(1, 'paper.pdf')
    assert.equal(await usage.innerText(), '3 / 8 提取文本 ' + bytes + ' B')
    assert.equal(await p.locator('#attached [data-missing]').count(), 2)
    await checkDraftFiles(p, folder)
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

async function checkDraftFiles(p, folder) {
  const file = (version, name = 'couplings.pdf') => ({
    name,
    mimeType: 'application/pdf',
    buffer: readFileSync(folder + '/' + version + '.pdf'),
  })
  const early = file('early'),
    final = file('final'),
    other = file('other')
  const companion = file('early', 'notes.pdf')
  assert.equal(other.buffer.length, final.buffer.length)
  const attach = async (...items) => {
    await p.setInputFiles('#documents', items)
    await p.waitForSelector('#intake fieldset:enabled')
  }
  const reopen = async () => {
    await p.reload()
    await p.click('#pick')
    await p.click('#newProject')
    await p.waitForSelector('#intake:visible')
  }
  const rows = p.locator('#attached .intakeFile')
  const main = async (index, name) => {
    assert.match(await rows.nth(index).innerText(), new RegExp(name + '.*主文档', 's'))
    assert.equal(await rows.nth(index).locator('[data-main],[data-up],[data-down]').count(), 0)
  }
  const attempts = []
  await p.route('**/api/projects', (route) => {
    attempts.push(route.request().postDataJSON())
    return route.fulfill({ status: 400, json: { error: '测试重试' } })
  })
  const attempt = async () => {
    await p.click('#createSubmit')
    await p.locator('#intakeError').filter({ hasText: '测试重试' }).waitFor()
    return attempts.at(-1)
  }
  await p.click('#clearCreate')
  await rows.first().waitFor({ state: 'detached' })
  await p.fill('#commissionText', '纯 Lean，请核对第 5 页')
  await attach(final, companion)
  await main(0, 'couplings')
  assert.equal(await rows.nth(1).locator('[data-up]').count(), 0)
  const first = await attempt()
  assert.deepEqual(Object.keys(first.files[0]).sort(), ['content', 'name', 'origin'])
  const stored = await p.evaluate(() => JSON.parse(localStorage['tenon.intake.new']).files)
  assert.match(stored[0].rawDigest, /^[0-9a-f]{64}$/)
  assert.equal(stored[0].sourceBytes, final.buffer.length)
  assert.ok(!('content' in stored[0]) && !('origin' in stored[0]))
  await reopen()
  await attach(companion)
  await main(0, 'couplings')
  assert.match(await rows.first().innerText(), /主文档待补/)
  assert.doesNotMatch(await rows.nth(1).innerText(), /主文档/)
  assert.ok(await p.isDisabled('#createSubmit'))
  await p.setViewportSize({ width: 360, height: 800 })
  await attach(early)
  const warning = p.locator('#attached .intakeReplacement')
  assert.match(await warning.innerText(), /6 页.*3 页/)
  assert.ok(await p.isDisabled('#createSubmit'))
  assert.ok(await warning.evaluate((el) => el.scrollWidth <= el.clientWidth))
  if (process.env.SCREENSHOTS) await p.screenshot({ path: process.env.SCREENSHOTS + '/replacement.png' })
  const candidate = warning.locator('[data-candidate]')
  const draft = () => p.evaluate(() => JSON.parse(localStorage['tenon.intake.new']).files)
  assert.ok(await rows.first().locator('[data-preview]').isDisabled())
  await candidate.focus()
  await p.keyboard.press('Enter')
  await p.waitForSelector('.uploadPreview canvas')
  assert.equal(await p.innerText('.uploadPreview .pdfTitle'), '候选文件 couplings.pdf')
  await p.click('.uploadPreview [data-pdf=plus]')
  await p.click('.uploadPreview [data-pdf=text]')
  assert.match(await p.textContent('.uploadPreview pre'), /early page 1/)
  await p.keyboard.press('Escape')
  await p.waitForSelector('.uploadPreview', { state: 'detached' })
  assert.ok(await p.isDisabled('#createSubmit'))
  assert.deepEqual(await draft(), stored)
  await warning.locator('[data-cancel]').click()
  await attach(early, other)
  assert.match(await p.innerText('#intakeError'), /多个同名版本/)
  assert.ok(await p.isDisabled('#createSubmit'))
  await attach(other)
  assert.match(await warning.innerText(), /版本不同/)
  assert.ok(await p.isDisabled('#createSubmit'))
  await attach(early, final)
  assert.equal(await warning.count(), 0)
  const retry = await attempt()
  assert.equal(retry.request_id, first.request_id)
  assert.equal(retry.files[0].content, first.files[0].content)
  await reopen()
  await attach(final, early, companion)
  assert.equal((await attempt()).files[0].content, first.files[0].content)
  await reopen()
  await attach(early, companion)
  await candidate.click()
  await p.waitForSelector('.uploadPreview canvas')
  await p.click('.uploadPreview [data-pdf=plus]')
  await p.keyboard.press('Escape')
  await p.waitForSelector('.uploadPreview', { state: 'detached' })
  await warning.locator('[data-replace]').click()
  await rows.first().locator('[data-preview]').click()
  await p.waitForSelector('.uploadPreview canvas')
  assert.equal(await p.innerText('.uploadPreview [data-pdf=fit]'), '适宽')
  await p.keyboard.press('Escape')
  await p.waitForSelector('.uploadPreview', { state: 'detached' })
  const replaced = await attempt()
  assert.notEqual(replaced.request_id, first.request_id)
  assert.match(replaced.files[0].content, /early page 1/)
  await attach(file('other', 'appendix.pdf'))
  await rows.nth(2).locator('[data-up]').click()
  await main(0, 'couplings')
  await rows.nth(1).locator('[data-main]').click()
  await main(0, 'appendix')
  assert.deepEqual(
    (await attempt()).files.map((f) => f.name),
    ['appendix.pdf.txt', 'couplings.pdf.txt', 'notes.pdf.txt'],
  )
  // A legacy draft has no reliable identity. Never silently accept a name match.
  await p.evaluate(() => {
    const draft = JSON.parse(localStorage['tenon.intake.new'])
    draft.files = draft.files.map(({ name, path }) => ({ name, path }))
    localStorage['tenon.intake.new'] = JSON.stringify(draft)
  })
  await reopen()
  await attach(companion)
  assert.match(await warning.innerText(), /无法核对原版本/)
  assert.ok(await candidate.isEnabled())
  assert.equal(await p.locator('#attached [data-missing]').count(), 3)
  await warning.locator('[data-replace]').click()
  assert.equal(await p.locator('#attached [data-missing]').count(), 2)
  // Identical name and length, one changed constant beyond the initial excerpt.
  await p.click('#clearCreate')
  await rows.first().waitFor({ state: 'detached' })
  await p.fill('#commissionText', '纯 Lean，核对末列')
  const table = (last) => ({
    name: 'table-check.tex',
    mimeType: 'text/plain',
    buffer: Buffer.from('% <b>table</b>\n' + 'row\n'.repeat(1500) + last),
  })
  const original = table('0.21945307'),
    different = table('0.21945370')
  await attach(original)
  const initial = await attempt()
  const metadata = await draft()
  await reopen()
  await attach(different)
  await candidate.click()
  const text = p.locator('#attached pre')
  if (process.env.SCREENSHOTS) await p.screenshot({ path: process.env.SCREENSHOTS + '/candidate-text.png' })
  assert.equal(await text.locator('b').count(), 0)
  await text.getByRole('button', { name: '继续展开' }).click()
  assert.equal(await text.textContent(), different.buffer.toString())
  assert.equal(await rows.count(), 1)
  assert.ok(await p.isDisabled('#createSubmit'))
  assert.deepEqual(await draft(), metadata)
  await candidate.click()
  assert.equal(await text.count(), 0)
  await warning.locator('[data-cancel]').click()
  await attach(original)
  assert.equal((await attempt()).request_id, initial.request_id)
  await reopen()
  await attach(different)
  await candidate.click()
  await warning.locator('[data-replace]').click()
  assert.equal(await text.count(), 0)
  const changed = await attempt()
  assert.notEqual(changed.request_id, initial.request_id)
  assert.equal(changed.files[0].content, different.buffer.toString())
}
