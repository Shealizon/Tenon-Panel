// Keep a real project tab open while the desktop listener switches handlers.
// Only the installer and build identity are simulated. No external tools or accounts.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { chinesePage } from './locale.mjs'

const home = mkdtempSync(join(tmpdir(), 'tenon-upgrade-'))
const server = spawn(
  process.env.PYTHON || 'python3',
  [
    '-Bu',
    '-c',
    `
from threading import Lock
from types import SimpleNamespace
from tenon_panel import launcher, server
from tenon_runtime import commission, references, reference_enrich
from tenon_runtime.state import home_path

home = home_path()
rid = commission.create(home, dict(problem="切换构建", files=[], system_env="basic"))["id"]
reference_enrich.schedule = lambda *a, **kw: None
for name in ["first.tex", "second.tex"]:
    references.dispatch(home, dict(run=rid, action="upload", file=dict(name=name, content=name)))

waiting = home / "pending"
build = home / "build"
launcher.core_ready = lambda: not waiting.exists()
server._web_build = lambda: build.read_text() if build.exists() else "original"
def dispatch(data):
    if data["action"] == "install":
        assert data["keys"] == ["core"]
        s.transfers = transfers
        waiting.unlink()
    rows = {k: dict(status="ready") for k in ("lean", "elan", "codex", "mathlib", "core")}
    if waiting.exists():
        rows["core"]["status"] = "missing"
    return dict(checked=True, rows=rows)

with launcher.DesktopServer(("127.0.0.1", 0), launcher.Bootstrap) as s:
    s.home, s.interactive = home, True
    s.setup = SimpleNamespace(lock=Lock(), preview=False, show=lambda _: False,
        prefs=dict, needs_model=lambda: False, dispatch=dispatch)
    server.attach_workspace(s)
    transfers, s.transfers = s.transfers, None
    print(f"http://127.0.0.1:{s.server_port}/?run={rid}&panel=owner")
    s.serve_forever()
`,
  ],
  {
    env: {
      HOME: home,
      TENON_HOME: home,
      TENON_CODEX: 'false',
      PATH: process.env.PATH,
      PYTHONPATH: process.env.PYTHONPATH,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  },
)
let browser
try {
  const url = new URL(String((await once(server.stdout, 'data'))[0]).trim())
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 740 } })
  ctx.setDefaultTimeout(8500)
  const errors = []
  ctx.on('weberror', (error) => errors.push(error.error().message))
  const page = await chinesePage(ctx)
  const setup = await chinesePage(ctx)
  await page.goto(url.href)
  const input = page.locator('#ownerText:enabled')
  const text = '仅保留草稿，不发送'
  await input.fill(text)
  assert.equal(await page.locator('#importCopy').count(), 0)
  await page.click('#ownerAttach')
  await page.click('.attachmentMenu button:last-child')
  const rows = page.locator('#paperPicker .paperChoice input')
  await rows.first().check()
  await rows.nth(1).check()
  await page.click('#paperPicker .primary')
  const clips = page.locator('#ownerClips [data-clip=files]')
  await clips.nth(1).waitFor()
  const project = page.url()
  const checkDraft = async () => {
    await clips.nth(1).waitFor()
    assert.equal(await input.inputValue(), text)
    assert.equal(page.url(), project)
    assert.equal(await page.locator('#ownerClips [data-clip=missing]').count(), 0)
  }
  const notice = page.locator('#panelUpdate')
  const shot = async (name) => {
    if (process.env.SCREENSHOTS)
      await page.screenshot({ path: join(process.env.SCREENSHOTS, name + '.png'), animations: 'disabled' })
  }
  const wake = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  writeFileSync(join(home, 'pending'), '')
  writeFileSync(join(home, 'build'), 'second')
  await setup.goto(url.origin)
  await setup.waitForSelector('[data-do="install-core"]')
  await wake()
  await page.getByText(/等待 Tenon Core/).waitFor()
  assert.ok(await page.isDisabled('#sendOwner'))
  await shot('waiting')
  assert.equal(await page.getByText('未找到项目').count(), 0)
  assert.equal(await page.locator('#ownerText').inputValue(), text)
  assert.equal(await clips.count(), 2)
  await setup.click('[data-do="install-core"]')
  await notice.waitFor()
  await page.waitForSelector('#sendOwner:enabled')
  await checkDraft()
  await shot('updated')
  await notice.locator('[data-action=dismissBuild]').click()
  const unchanged = page.waitForResponse((r) => r.url().includes('/api/runs/') && r.status() === 304)
  await wake()
  await unchanged
  assert.equal(await notice.isVisible(), false)
  writeFileSync(join(home, 'build'), 'third')
  await wake()
  await notice.waitFor()
  const refresh = notice.locator('[data-action=refreshBuild]')
  await page.setInputFiles('#ownerFiles', {
    name: 'local.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Private'),
  })
  await clips.nth(2).waitFor()
  await refresh.click()
  await page.locator('#toast:visible').waitFor()
  await shot('protected')
  assert.equal(await clips.count(), 3)
  await clips.nth(2).click()
  await page.evaluate(() => {
    window.setItem = Storage.prototype.setItem
    Storage.prototype.setItem = () => {
      throw new Error('quota')
    }
  })
  await refresh.click()
  await checkDraft()
  await page.evaluate(() => {
    Storage.prototype.setItem = window.setItem
  })
  await Promise.all([page.waitForEvent('load'), refresh.click()])
  await checkDraft()
  assert.equal(await page.locator('#importCopy').count(), 1, 'The upgraded transfer controls should load')
  assert.equal(await notice.isVisible(), false)
  // A real deletion still clears the view once the Core confirms it.
  renameSync(join(home, 'runs', url.searchParams.get('run')), join(home, 'removed'))
  await wake()
  await page.getByRole('heading', { name: '未找到项目' }).waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'Upgrade across desktop tabs, reconnect, dismissal, drafts, attachments, transfer and deletion passed',
  )
} finally {
  await browser?.close()
  server.kill()
  rmSync(home, { recursive: true, force: true })
}
