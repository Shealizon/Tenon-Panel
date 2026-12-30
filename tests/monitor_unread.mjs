import { chinesePage } from './locale.mjs'
// Pilot completion, visibility and history badges in an isolated live panel.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
const home = mkdtempSync(join(tmpdir(), 'tenon-notices-'))
const proc = spawn(
  process.env.PYTHON || 'python3',
  [
    '-B',
    '-u',
    '-c',
    String.raw`
from pathlib import Path
import sys, time
from tenon_runtime import commission, pilot
from tenon_panel import server as monitor
home=Path(sys.argv[1]).resolve()
run=commission.create(home,dict(problem="证明 n ≤ n+2"))
def reply(self):
    self._phase("thinking","thinking")
    while not (home/"finish").exists():
        if self.cancel.wait(.03):
            raise pilot.CodexCancelled("已停止")
    return "本轮已回答。",None,"test"
pilot._Request._answer=reply
import sys
sys.path.insert(0,'tests')
from web_fixtures import local_turns
local_turns().start()
with monitor.listener(home,0,interactive=True) as s:
    print(s.server_port,run["id"])
    s.serve_forever()
`,
    home,
  ],
  { cwd: new URL('../', import.meta.url), stdio: ['ignore', 'pipe', 'inherit'] },
)
let browser
try {
  const [config] = await once(proc.stdout, 'data')
  const [port, id] = config.toString().trim().split(' ')
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  const tabs = await browser.newContext({ viewport: { width: 1100, height: 730 }, reducedMotion: 'reduce' })
  const p = await chinesePage(tabs)
  const errors = [],
    requests = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (r.url().endsWith('/api/pilot')) requests.push(r.postDataJSON().action)
  })
  p.setDefaultTimeout(10000)
  const icon = p.locator('#ownerChat'),
    history = p.locator('#assistantTools [data-pilot=history]')
  const send = async (question) => {
    await p.fill('#ownerText', question)
    await p.waitForSelector('#sendOwner:enabled')
    await p.press('#ownerText', 'Enter')
    await p.waitForSelector('#ownerChat[data-replying]')
  }
  const waitRead = () => p.waitForSelector('#ownerChat:not([data-new]):not([data-replying])')
  const release = () => writeFileSync(join(home, 'finish'), 'ok')
  const hold = () => rmSync(join(home, 'finish'), { force: true })
  const shot = async (name) => {
    if (process.env.SCREENSHOTS)
      await p.screenshot({ path: process.env.SCREENSHOTS + '/notices-' + name + '.png' })
  }
  await p.goto('http://127.0.0.1:' + port + '/?run=' + id)
  await icon.click()
  await send('取消测试')
  await p.click('#sendOwner')
  await waitRead()
  await p.click('#assistantTools [data-pilot=start]')
  await p.locator('#ownerHistory article').first().waitFor({ state: 'detached' })
  await send('切换测试')
  await p.click('#close')
  await shot('working')
  await p.waitForTimeout(400)
  requests.length = 0
  release()
  await p.waitForSelector('#ownerChat[data-new]')
  assert.equal(requests.includes('read'), false, 'no transcript polling while minimized')
  await shot('closed')
  await p.reload()
  await p.waitForSelector('#ownerChat[data-new]')
  await icon.click()
  await p.locator('.ownerLine .chatBody').waitFor()
  await waitRead()

  // A reply outside the reader's viewport survives until actually seen.
  hold()
  await send('较长内容。\n'.repeat(150))
  await p.locator('#ownerList').evaluate((list) => {
    list.scrollTop = 0
  })
  release()
  await p.waitForSelector('#ownerChat[data-new]')
  await p.waitForTimeout(700)
  assert.equal(await icon.getAttribute('data-new'), '')
  await p.click('#assistantTools [data-pilot=start]')
  await p.locator('#ownerHistory article').first().waitFor({ state: 'detached' })
  await history.click()
  const unread = p.locator('.pilotThread[data-new]')
  await unread.waitFor()
  assert.equal(await unread.count(), 1)
  assert.deepEqual(
    await unread.evaluate((el) => {
      const dot = getComputedStyle(el, '::after')
      const probe = document.createElement('span')
      probe.style.color = 'var(--blue)'
      el.append(probe)
      const accent = getComputedStyle(probe).color
      probe.remove()
      return [
        dot.backgroundColor === accent,
        Math.abs(el.getBoundingClientRect().right - el.parentElement.getBoundingClientRect().right) < 12 &&
          parseFloat(dot.right) < 16,
      ]
    }),
    [true, true],
  )
  await shot('history')
  await unread.click()
  await waitRead()
  assert.equal(await history.getAttribute('data-new'), null)

  hold()
  await send('折叠侧栏')
  await p.press('#splitter', 'Home')
  await p.locator('#sheet').waitFor({ state: 'hidden' })
  requests.length = 0
  release()
  await p.waitForSelector('#ownerChat[data-new]')
  assert.equal(requests.includes('read'), false, 'no transcript polling while folded')
  await p.press('#splitter', 'Enter')
  await waitRead()

  // Two tabs share state without fetching transcripts into the closed panel.
  const peer = await chinesePage(tabs)
  peer.setDefaultTimeout(10000)
  peer.on('pageerror', (e) => errors.push(e.message))
  await peer.goto('http://127.0.0.1:' + port + '/?run=' + id)
  await peer.waitForSelector('#ownerChat')
  await p.bringToFront()
  hold()
  await send('跨标签测试')
  await p.click('#close')
  release()
  await p.waitForSelector('#ownerChat[data-new]')
  await peer.bringToFront()
  await peer.waitForSelector('#ownerChat[data-new]')
  await peer.click('#ownerChat')
  await peer.waitForSelector('#ownerChat:not([data-new])')
  await p.bringToFront()
  await waitRead()
  assert.equal(await p.locator('#pilotPanel:visible').count(), 0)
  await peer.close()

  // A library in the neighbouring column is not a modal. The history
  // popover still blocks acknowledgement until the reader opens the reply.
  await p.click('#home')
  await p.waitForSelector('#pilotHome #ownerText:enabled')
  await p.click('#references')
  await p.waitForSelector('#sheet.references')
  const homeHistory = '#pilotToolbar [data-pilot=history]'
  hold()
  await p.fill('#ownerText', '首页与文献库分栏')
  await p.press('#ownerText', 'Enter')
  await p.waitForSelector(homeHistory + '[data-replying]')
  await p.click(homeHistory)
  await p.waitForSelector('.pilotThread[data-replying]')
  assert.ok(
    await p
      .locator('.pilotThread[data-replying]')
      .first()
      .evaluate(
        (el) =>
          parseFloat(getComputedStyle(el, '::after').right) < 16 &&
          el.getBoundingClientRect().right > el.parentElement.getBoundingClientRect().right - 12,
      ),
  )
  requests.length = 0
  release()
  await unread.waitFor()
  await p.waitForTimeout(700)
  assert.ok(!requests.includes('seen'))
  await unread.click()
  await p.waitForSelector(homeHistory + ':not([data-new]):not([data-replying])')
  assert.ok(requests.includes('seen'))
  assert.ok(await p.locator('#sheet.references').isVisible())
  await p.click(homeHistory)
  await p.waitForSelector('.pilotThread')
  assert.equal(await unread.count(), 0)
  await shot('read-with-library')
  assert.deepEqual(errors, [])
  console.log(
    'Pilot pending, cancel, minimized, reload, unread history, offscreen and cross-tab visibility passed',
  )
} finally {
  await browser?.close()
  if (proc.exitCode == null) {
    proc.kill()
    await once(proc, 'exit')
  }
  rmSync(home, { recursive: true, force: true })
}
