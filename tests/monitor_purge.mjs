// A local interactive server with synthetic chats. No model calls or proof runs.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const home = mkdtempSync(join(tmpdir(), 'tenon-delete-ui-'))
const proc = spawn(
  process.env.PYTHON || 'python3',
  [
    '-B',
    '-u',
    '-c',
    String.raw`
import sys
from pathlib import Path
from tenon_runtime import budget, startup, commission, pilot, purge_queue
from tenon_runtime.state import Journal, now
from tenon_panel import server
from tenon_runtime.project_actions import _update_project

home=Path(sys.argv[1]).resolve()
startup.codex_path = lambda *a,**kw:'/usr/bin/false'
budget._query_quota = lambda *a,**kw: ([],None)
def chat(title, run='', archived=True):
    with pilot._store(home) as db:
        key = pilot._thread(db,run,'',create=True,title=title)['id']
        db.execute("UPDATE threads SET archived=? WHERE id=?", (archived,key))
        db.execute("INSERT INTO messages(thread,time,role,text) VALUES(?,?,'user',?)",(key,now(),title))

chat("Keep this chat",archived=False)
for i,title in enumerate(["A <script>","B","C","D"]):
    run=commission.create(home,dict(title=title,problem="Prove n ≤ n+2",mode="economy"))
    if i>=2:
        _update_project(Journal.select(home,run['id']),{"archived":True})
    chat("Attached to "+title,run['id'])
    chat("Chat "+title)
# Hold the first recursive cleanup until the UI test releases it.
import time
remove = purge_queue.shutil.rmtree
def held(path):
    if not (home / "proceed").exists():
        for _ in range(200):
            if (home / "proceed").exists():
                break
            time.sleep(0.05)
    if not (home / "retry").exists():
        (home / "retry").touch()
        raise PermissionError
    remove(path)
held.avoids_symlink_attacks = remove.avoids_symlink_attacks
purge_queue.shutil.rmtree = held
with server.listener(home,0,interactive=True) as s:
    print(s.server_port)
    s.serve_forever()
`,
    home,
  ],
  {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, TENON_HOME: home, CODEX_HOME: join(home, 'codex'), TENON_CODEX: 'false' },
    stdio: ['ignore', 'pipe', 'inherit'],
  },
)

let browser
try {
  const [port] = await once(proc.stdout, 'data')
  const base = 'http://127.0.0.1:' + port.toString().trim() + '/'
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  const p = await browser.newPage({ viewport: { width: 1200, height: 820 }, reducedMotion: 'reduce' })
  p.setDefaultTimeout(6500)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  const posts = []
  p.on('request', (r) => {
    if (r.url() === base + 'api/purge') posts.push(r.postDataJSON())
  })
  const rows = () => p.evaluate(async () => await (await fetch('/api/runs')).json())
  const chats = () =>
    p.evaluate(async () => {
      const r = await fetch('/api/pilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'list', run: '' }),
      })
      return (await r.json()).threads
    })
  const show = async (expected) => {
    await p.waitForSelector('#purgeDialog [data-purge=confirm]:enabled')
    assert.match(await p.innerText('#purgeTitle'), expected)
    assert.equal(await p.locator('#purgeDialog script').count(), 0)
    assert.ok(
      await p
        .locator('#purgeDialog')
        .evaluate(
          (el) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth,
        ),
    )
  }
  const close = async (op) => {
    const submitted =
      op === 'confirm'
        ? p.waitForResponse(
            (res) => res.url() === base + 'api/purge' && res.request().postDataJSON().action === 'confirm',
          )
        : null
    await p.click('#purgeDialog [data-purge=' + op + ']')
    await p.waitForSelector('#purgeDialog', { state: 'detached' })
    if (submitted) assert.ok((await submitted).ok())
  }
  const shot = async (tag) => {
    if (process.env.SCREENSHOTS)
      await p.screenshot({ path: join(process.env.SCREENSHOTS, 'purge-' + tag + '.png') })
  }

  await p.goto(base + '?lang=en')
  await p.waitForSelector('#ownerText:enabled')
  await p.click('#pick')
  const item = p.locator('#choices .pmItem').filter({ hasText: 'A <script>' })
  const remove = async () => {
    await item.hover()
    await item.locator('.pmMore').click()
    await p.click('#projectMenu [data-project=delete]')
    await show(/Delete project/)
  }
  await remove()
  assert.equal((await rows()).length, 4)
  await shot('project')
  await close('cancel')
  assert.equal((await rows()).length, 4)
  await remove()
  await close('confirm')
  assert.equal((await rows()).length, 3)
  await p.waitForSelector('#purgeProgress:not([hidden]) progress[value]')
  assert.match(await p.innerText('#purgeDetail'), /0 \/ 1 project/)
  await shot('progress')
  await p.click('#purgeProgress > button')
  assert.equal(await p.locator('#purgeDetail').isVisible(), false)
  await p.click('[data-filter=archive]')
  writeFileSync(join(home, 'proceed'), 'ok')
  await p.waitForSelector('#purgeProgress.failed #purgeDetail button')
  await shot('retry')
  await p.click('#purgeDetail button')
  await p.waitForSelector('#purgeProgress', { state: 'hidden' })
  await p.click('[data-project=clearArchive]')
  await show(/Clear archived projects/)
  assert.equal(await p.locator('#purgeDialog li').count(), 2)
  await close('confirm')
  assert.deepEqual(
    (await rows()).map((r) => r.title),
    ['B'],
  )

  await p.setViewportSize({ width: 320, height: 660 })
  await p.goto(base + '?lang=zh-CN')
  await p.waitForSelector('#ownerText:enabled')
  await p.click('#pilotToolbar [data-pilot=history]')
  await p.click('#pilotHistory [data-pilot=archiveList]')
  await p.click('#pilotHistory [data-pilot=threadSearch]')
  await p.fill('#threadQuery', 'Chat B')
  await p.waitForSelector('[data-pilot=clearChats]', { state: 'hidden' })
  await p.waitForFunction(() => document.querySelectorAll('[data-pilot=deleteChat]').length === 1)
  await p.locator('#threadList > div').first().hover()
  await p.locator('[data-pilot=deleteChat]').first().click()
  await show(/永久删除对话/)
  await p.keyboard.press('Escape')
  await p.waitForSelector('#purgeDialog', { state: 'detached' })
  assert.equal((await chats()).length, 5)
  await p.click('#pilotHistory [data-pilot=threadSearch]')
  await p.locator('#threadList > div').first().hover()
  await p.locator('[data-pilot=deleteChat]').first().click()
  await show(/永久删除对话/)
  await close('confirm')
  assert.equal((await chats()).length, 4)
  await p.click('[data-pilot=clearChats]')
  await show(/清空对话归档/)
  await shot('mobile')
  await close('confirm')
  assert.deepEqual(
    (await chats()).map((t) => t.title),
    ['Keep this chat'],
  )
  assert.equal((await rows()).length, 1)
  // An archived chat in project B is independent of home and can be open
  // when removed. Deleting B from its own menu must return to a usable home.
  const id = (await rows())[0].id
  await p.setViewportSize({ width: 1200, height: 820 })
  await p.goto(base + '?run=' + id + '&lang=en')
  await p.click('#ownerChat')
  const archived = async () => {
    await p.click('#assistantTools [data-pilot=history]')
    await p.click('#pilotHistory [data-pilot=archiveList]')
  }
  await archived()
  await p.click('#pilotHistory .pilotThread')
  await p.locator('#ownerList').getByText('Attached to B').first().waitFor()
  await archived()
  await p.click('[data-pilot=clearChats]')
  await show(/Clear archived chats/)
  assert.match(await p.innerText('#purgeDescription'), /Current project/)
  await close('confirm')
  await p.waitForSelector('#pilotHistory #threadList')
  await p.waitForSelector('#ownerText:enabled')
  assert.doesNotMatch(await p.innerText('#ownerList'), /Attached to B/)
  await p.keyboard.press('Escape')
  await p.click('#pick')
  await p.click('[data-filter=all]')
  await p.hover('#choices .pmItem')
  await p.click('#choices .pmItem .pmMore')
  await p.click('#projectMenu [data-project=delete]')
  await show(/Delete project/)
  await close('confirm')
  await p.waitForSelector('#pilotHome #ownerText:enabled')
  assert.equal((await rows()).length, 0)
  assert.deepEqual(
    (await chats()).map((t) => t.title),
    ['Keep this chat'],
  )
  assert.deepEqual(errors, [])
  assert.equal(posts.filter((x) => x.action === 'confirm').length, 6)
  assert.ok(posts.filter((x) => x.action === 'confirm').every((x) => x.token && Object.keys(x).length === 2))
  console.log('Project and chat deletion, confirmation, archive scope and cancellation passed')
} finally {
  await browser?.close()
  proc.kill()
  rmSync(home, { recursive: true, force: true })
}
