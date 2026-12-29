// Two local workspaces, a real transfer and portable import. No Lean or agents.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { chromium } from 'playwright'
import { chinesePage } from './locale.mjs'

const child = spawn(
  process.env.PYTHON || 'python3',
  [
    '-B',
    '-u',
    '-c',
    String.raw`
import json, os, signal, tempfile, threading, sys
from pathlib import Path
from unittest.mock import patch
from tenon_runtime import collections, commission, papers, references
sys.path.insert(0, "tests")
from web_fixtures import paper
from tenon_panel.server import listener
from tenon_panel.launcher import DesktopServer, Bootstrap, Setup
signal.signal(signal.SIGTERM,lambda *args:sys.exit(0))
with tempfile.TemporaryDirectory() as temp:
    base = Path(temp).resolve()
    os.environ.update(XDG_STATE_HOME=str(base/'state'), CODEX_HOME=str(base/'codex'), TENON_FEEDBACK_HOME="local")
    tempfile.tempdir = str(base)
    source, target = base/'source',base/'target'
    with patch("tenon_runtime.runtime.launch", side_effect=AssertionError("unexpected launch")):
        project = commission.create(source, dict(problem="True",title="Demo"))["id"]
        # Reuse the PDF fixture on hosts without PDFKit or Poppler.
        def add(**file):
            references.dispatch(source, dict(run=project, action="upload", file=file, auto=False,
                                             fields=dict(note="private note", title="private title")))
        for count in (3, 6):
            pages = [f"Reference page {i}" for i in range(1, count + 1)]
            name = "couplings.pdf.txt"
            content = "\n".join(f"【PDF 第 {i} 页】\n{text}" for i, text in enumerate(pages, 1))
            doc = papers._save(source, paper(*pages), name, content, "", format="pdf", pages=count)
            add(name=name, content=content, origin=references.receipt(source, doc))
            add(name="couplings.tex", content=r"\title{Couplings} Edition " + str(count))
        seed = commission.create(target, dict(problem="True",title="Seed"))["id"]
        group = collections.dispatch(target, dict(action="save", name="Group", version=0))['groups'][0]['id']
        with listener(source, 0, interactive=True) as left, DesktopServer(("127.0.0.1", 0), Bootstrap) as right:
            right.home = target
            right.interactive = True
            right.setup = Setup(target)
            threading.Thread(target=left.serve_forever,daemon=True).start()
            print(json.dumps([f'http://127.0.0.1:{left.server_port}/?run={project}', f'http://127.0.0.1:{right.server_port}/?run={seed}',group]))
            right.serve_forever()
`,
  ],
  { cwd: new URL('../', import.meta.url), stdio: ['ignore', 'pipe', 'inherit'] },
)
let browser
try {
  const [line] = await once(child.stdout, 'data')
  const [source, target, group] = JSON.parse(line.toString())
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  const [left, right] = await Promise.all(
    [1300, 375].map((width) => chinesePage(browser, { viewport: { width, height: 780 } })),
  )
  const errors = []
  for (const page of [left, right]) {
    page.setDefaultTimeout(8500)
    page.on('pageerror', (e) => errors.push(e.message))
    const query = page === left ? 'Demo' : 'Seed'
    if (page === right)
      await page.addInitScript(() => {
        if (location.protocol === 'http:') localStorage.setItem('tenon.projectTab', 'groups')
      })
    // Open the basic picker while its project tools are still in flight.
    let release
    const gate = new Promise((resolve) => {
      release = resolve
    })
    await page.bringToFront()
    await page.route('**/projects.js', (route) => gate.then(() => route.continue()), { times: 1 })
    try {
      await Promise.all([
        page.waitForRequest('**/projects.js'),
        page.goto(page === left ? source : target, { waitUntil: 'domcontentloaded' }),
      ])
      await page.click('#pick:enabled')
      await page.fill('#search', query)
      assert.equal(await page.locator('#sheet .pmFilters').count(), 0)
    } finally {
      release()
    }
    const active = page === left ? 'all' : 'groups'
    await page.waitForSelector(`[data-filter=${active}][aria-pressed=true]`)
    await page.locator('[data-filter=all]').click()
    assert.equal(await page.getAttribute('[data-filter=all]', 'aria-pressed'), 'true')
    await page.waitForFunction((name) => document.querySelector('#pick')?.textContent.includes(name), query)
    assert.equal(await page.getAttribute('#pick', 'aria-expanded'), 'true')
    assert.equal(await page.inputValue('#search'), query)
    assert.equal(await page.locator('#sheet .pmFilters').count(), 1)
    assert.equal(await page.locator('#clShelf').count(), 1)
    await page.fill('#search', '')
    await page.locator('#choices .pmItem').first().waitFor()
  }
  const shot = async (page, name) => {
    if (process.env.SCREENSHOTS)
      await page.screenshot({
        path: process.env.SCREENSHOTS + '/transfer-' + name + '.png',
        animations: 'disabled',
      })
  }
  await left.hover('#choices .choice')
  await left.click('#choices .pmMore')
  await left.click('#projectMenu [data-project=duplicate]')
  await left.fill('#projectDialog input[name=title]', '仅本工作区')
  assert.equal(await left.locator('.pmTransfer').count(), 0)
  await shot(left, 'duplicate')
  await left.keyboard.press('Escape')
  const clearOfSidebar = (page, selector) =>
    page.waitForFunction((selector) => {
      const box = document.querySelector(selector)?.getBoundingClientRect()
      const sheet = document.querySelector('#sheet').getBoundingClientRect()
      return box?.height > 0 && box.top >= 0 && (box.right <= sheet.left || box.bottom <= sheet.top)
    }, selector)
  const openExport = async () => {
    await left.hover('#choices .choice')
    await left.click('#choices .pmMore')
    await left.click('#projectMenu [data-project=package]')
    await left.waitForSelector('.pmPackage [name=part]', { state: 'attached' })
  }
  const selectFile = async (path) => {
    const chooser = right.waitForEvent('filechooser')
    await right.click('#projectDialog .pmSelect')
    await (await chooser).setFiles(path)
  }
  const packageFile = async (download, name = download.suggestedFilename()) => ({
    name,
    mimeType: 'application/octet-stream',
    buffer: await readFile(await download.path()),
  })
  const submit = () => right.click('#projectDialog [type=submit]')
  const countProjects = async () =>
    (await right.evaluate(async () => (await fetch('/api/runs')).json())).length
  const uploads = []
  right.on('request', (r) => {
    if (
      r.url().endsWith('/api/projects/transfer') &&
      r.headers()['content-type'] === 'application/octet-stream'
    )
      uploads.push(r.headers())
  })
  const checkFile = async (file, button) => {
    await right.click('#importCopy')
    assert.ok(await right.isDisabled('#projectDialog [type=submit]'))
    await selectFile(file)
    assert.equal(await right.isVisible('#projectDialog [name=title]'), false)
    assert.equal(await right.isVisible('#projectDialog [name=collection]'), false)
    assert.equal(await right.innerText('#projectDialog [type=submit]'), button)
    await submit()
  }
  const readShare = async (file, button) => {
    await checkFile(file, button)
    await right.waitForSelector('#tgTransfer strong:has-text("只读分享")')
    const headers = uploads.at(-1)
    assert.equal(headers['x-tenon-read-only'], '1')
    assert.equal(headers['x-tenon-inspect'], button === '查看' ? '0' : '1')
    assert.equal(await countProjects(), 1)
    await clearOfSidebar(right, '#tgTransfer')
    await right.click('.pmContents summary')
  }
  const saveZip = async () => {
    const extracted = right.waitForEvent('download')
    await right.click('#tgTransfer .subtle')
    const zip = await extracted
    assert.match(zip.suggestedFilename(), /\.share\.zip$/)
    await right.click('#tgTransfer .icon')
    return packageFile(zip)
  }
  const confirmForm = async () => {
    await right.waitForSelector('#projectDialog [name=title]')
    assert.equal(await right.innerText('#projectDialog .pmSourceTitle'), 'Demo')
    assert.equal(await right.inputValue('#projectDialog [name=title]'), '')
    assert.equal(await right.innerText('#projectDialog [type=submit]'), '导入')
    assert.equal(await right.isVisible('#projectDialog [name=expected]'), false)
    assert.ok(await right.isVisible('#projectDialog [name=collection]'))
  }
  await openExport()
  assert.match(await left.innerText('#projectHeading'), /Demo/)
  assert.match(await left.innerText('#projectDialog .pmHint'), /对话.*日志/)
  await left.click('.pmPackage [value=share]')
  assert.match(await left.innerText('#projectDialog .pmHint'), /不能续跑/)
  assert.equal(await left.isDisabled('.pmPackage [type=submit]'), true)
  assert.equal(await left.isDisabled('.pmPackage [value=results]'), true)
  await left.check('.pmPackage [value=request]')
  await shot(left, 'selected')
  const partial = left.waitForEvent('download')
  await left.click('.pmPackage [type=submit]')
  const share = await partial
  assert.match(share.suggestedFilename(), /\.share\.tenon$/)
  await readShare(await packageFile(share), '查看')
  assert.equal(await right.innerText('.pmContents ul'), 'request.txt')
  await shot(right, 'readonly')
  const zip = await saveZip()
  await readShare(zip, '查看')
  assert.deepEqual(await saveZip(), zip)
  for (const name of ['renamed.zip', 'renamed.tenon']) {
    await readShare({ ...zip, name }, '检查文件')
    await right.click('#tgTransfer .icon')
  }

  // Two editions with the same PDF name, and equally sized TeX originals.
  await openExport()
  await left.click('.pmPackage [value=share]')
  await left.check('.pmPackage [value=references]')
  const refs = left.waitForEvent('download')
  await left.click('.pmPackage [type=submit]')
  await readShare(await packageFile(await refs), '查看')
  assert.match(await right.innerText('.pmContents summary'), /4 份资料.*6 个文件/)
  assert.doesNotMatch(await right.innerHTML('.pmContents'), /private (note|title)/)
  for (const extension of ['pdf', 'tex']) {
    const rows = right.locator('.pmContents li').filter({ hasText: 'couplings.' + extension })
    assert.equal(await rows.count(), 2)
    const labels = await rows.locator('small').allInnerTexts()
    assert.equal(new Set(labels).size, 2)
    for (const label of labels) assert.match(label, /KiB|MiB| B/)
    if (extension === 'pdf') {
      assert.deepEqual(labels.map((s) => s.slice(0, 3)).sort(), ['3 页', '6 页'])
      assert.ok(labels.every((s) => s.includes('提取文本')))
    } else assert.ok(labels.every((s) => /\b[a-f0-9]{8}\b/.test(s)))
    assert.match(await rows.first().getAttribute('title'), /^references\/\d+-/)
  }
  assert.ok(await right.locator('.pmContents').evaluate((el) => el.scrollWidth <= el.clientWidth))
  await shot(right, 'editions')
  await right.click('#tgTransfer .icon')
  await openExport()
  await left.click('.pmDigest summary')
  assert.match(await left.innerText('.pmDigest code'), /^[0-9a-f]{64}$/)
  await shot(left, 'backup')
  const download = left.waitForEvent('download')
  await left.click('.pmPackage [type=submit]')
  const archive = await download
  assert.match(archive.suggestedFilename(), /\.tenon$/)
  assert.equal(await left.locator('#tgExportCopy').count(), 1)
  await clearOfSidebar(left, '#tgExportCopy')
  const digest = await left.textContent('#tgExportCopy code')
  assert.match(digest, /^[0-9a-f]{64}$/)
  assert.equal(
    digest,
    createHash('sha256')
      .update(await readFile(await archive.path()))
      .digest('hex'),
  )
  const backup = await packageFile(archive)
  await checkFile({ ...backup, name: 'renamed.share.zip' }, '查看')
  await right.waitForSelector('#tgTransfer strong:has-text("检查未通过")')
  assert.equal(await countProjects(), 1)
  await right.click('#tgTransfer .icon')
  await checkFile({ ...backup, name: 'backup.zip' }, '检查文件')
  await confirmForm()
  assert.equal(await right.innerText('#projectDialog .pmFileName'), 'backup.zip')
  assert.equal(await countProjects(), 1)
  const discarded = right.waitForResponse(
    (resp) =>
      resp.url().endsWith('/api/projects/transfer') && resp.request().postDataJSON().confirm === false,
  )
  await right.keyboard.press('Escape')
  assert.ok((await discarded).ok())
  assert.equal(await countProjects(), 1)
  await checkFile(backup, '检查文件')
  await confirmForm()
  const sent = uploads.length
  await right.selectOption('#projectDialog [name=collection]', group)
  await right.fill('#projectDialog [name=title]', '本地 · 稿件 1')
  await shot(right, 'import')
  await right.click('#projectDialog button[type=submit]')
  await right.waitForSelector('#tgTransfer strong:has-text("项目已导入")')
  await clearOfSidebar(right, '#tgTransfer')
  await right.mouse.move(0, 0)
  assert.equal(uploads.length, sent)
  await shot(right, 'done')
  await right.locator('#choices .choice').filter({ hasText: '本地 · 稿件 1' }).first().click()
  await right.waitForFunction(() => document.querySelector('#pick')?.textContent.includes('本地 · 稿件 1'))
  await right.waitForSelector('#tgTransfer', { state: 'detached', timeout: 2000 })
  if (!(await right.isVisible('#importCopy'))) await right.click('#pick')
  await right.click('#importCopy')
  await selectFile(backup)
  await right.fill('#projectDialog [name=expected]', 'invalid')
  await right.click('#projectDialog [type=submit]')
  await right.waitForSelector('.pmError:has-text("64 位")')
  await shot(right, 'invalid')
  const wrong = digest.slice(0, -1) + (digest.endsWith('a') ? 'b' : 'a')
  await right.fill('#projectDialog [name=expected]', wrong)
  await right.click('#projectDialog button[type=submit]')
  await right.waitForSelector('#tgTransfer:has-text("SHA-256")')
  await right.click('#tgTransfer .subtle')
  await right.waitForSelector('#projectDialog [name=expected]:focus')
  assert.equal(await right.inputValue('#projectDialog [name=expected]'), wrong)
  assert.equal(await right.getAttribute('#projectDialog [name=expected]', 'aria-invalid'), 'true')
  assert.equal(await right.isVisible('#projectDialog [name=title]'), false)
  assert.equal(await right.locator('#projectDialog [name=code]').isVisible(), false)
  assert.ok(await right.evaluate((s) => !JSON.stringify([localStorage, sessionStorage]).includes(s), wrong))
  await shot(right, 'retry')
  await right.fill('#projectDialog [name=expected]', digest)
  await shot(right, 'archive')
  await right.click('#projectDialog button[type=submit]')
  await confirmForm()
  await right.selectOption('#projectDialog [name=collection]', group)
  await right.fill('#projectDialog [name=title]', '稿件 · 复核 ÷ 三')
  // A lost acknowledgement must resume polling the inspected job, without resubmitting it.
  await right.route(
    '**/api/projects/transfer',
    async (route) => {
      assert.equal(route.request().postDataJSON().confirm, true)
      assert.ok((await route.fetch()).ok())
      await route.abort()
    },
    { times: 1 },
  )
  await submit()
  await right.waitForSelector('#tgTransfer strong:has-text("项目已导入")')
  await right.click('#tgTransfer .subtle')
  await right.waitForFunction(() => document.querySelector('#pick')?.textContent.includes('稿件 · 复核 ÷ 三'))
  await right.waitForSelector('#tgTransfer', { state: 'detached' })
  await left.waitForSelector('#tgExportCopy', { state: 'detached' })
  const rows = await right.evaluate(async () => (await fetch('/api/runs')).json())
  assert.equal(rows.length, 3)
  assert.deepEqual(rows.map((r) => r.title).sort(), ['本地 · 稿件 1', '稿件 · 复核 ÷ 三', 'Seed'].sort())
  assert.ok(rows.every((r) => r.state === 'paused'))
  const { members } = await right.evaluate(async () =>
    (
      await fetch('/api/collections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'list' }),
      })
    ).json(),
  )
  assert.deepEqual(
    rows.filter((row) => row.title !== 'Seed').map((row) => members[row.id]),
    [group, group],
  )
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  child.kill()
}
