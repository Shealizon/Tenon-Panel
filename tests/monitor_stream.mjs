import { chinesePage } from './locale.mjs'
// Gate a local Codex stand-in on browser observations. No proof/model requests.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'pilot-stream-'))
const server = spawn(
  process.env.PYTHON || 'python3',
  [
    '-B',
    '-u',
    '-c',
    String.raw`
from pathlib import Path
import sys,time
from tenon_runtime import startup,budget
from tenon_panel.server import listener
from tenon_runtime.codex import Codex
home=Path(sys.argv[1])
startup.codex_path=lambda *a,**kw:'/usr/bin/false'
budget._query_quota=lambda *a,**kw:([dict(remaining=90)],None)
def turn(self,prompt,schema,*,on_message,cancel,**kw):
    def gate(name):
        for _ in range(800):
            if (home/name).exists() or cancel.is_set():
                return
            time.sleep(.02)
        raise AssertionError(name)
    if '"question":"取消"' in prompt:
        on_message('待取消')
        gate('cancel')
        return 'trial',dict(message='迟到的回复',action=dict(kind='reply'))
    if '"question":"流式验证"' in prompt:
        return 'trial',dict(message='',action=dict(kind='history',query='PRIVATE_ARGUMENT'))
    text='**正文** 👩‍💻 $n+'
    on_message(text)
    gate('math')
    text+='1$，结论成立。'
    on_message(text)
    gate('reset')
    on_message('更正后的正文。')
    gate('finish')
    return 'trial',dict(message='完整回复 $x^2$',action=dict(kind='reply'))
Codex.turn=turn
import sys
sys.path.insert(0,'tests')
from web_fixtures import local_turns
local_turns().start()
with listener(home,0,interactive=True) as s:
    print(s.server_port)
    s.serve_forever()
`,
    home,
  ],
  { cwd: new URL('../', import.meta.url), stdio: ['ignore', 'pipe', 'inherit'] },
)

let p, browser
const errors = [],
  reads = []
try {
  const [port] = await once(server.stdout, 'data')
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  p = await chinesePage(browser, { viewport: { width: 760, height: 680 } })
  p.setDefaultTimeout(6500)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('response', async (r) => {
    if (r.url().endsWith('/api/pilot') && r.request().postDataJSON().action === 'read') {
      const data = await r.json()
      if (JSON.stringify(data).includes('PRIVATE_ARGUMENT')) errors.push('raw tool input exposed')
      reads.push(data)
    }
  })
  const send = async (text) => {
    await p.fill('#ownerText', text)
    await p.press('#ownerText', 'Enter')
  }
  const gate = (name) => writeFileSync(join(home, name), '')
  await p.goto('http://127.0.0.1:' + port.toString().trim() + '/')
  await p.waitForSelector('#ownerText:enabled')
  await send('流式验证')
  const stream = p.locator('#pilotStream .streaming')
  await stream.locator('strong').waitFor()
  await p.waitForFunction(() => document.querySelector('.streaming').textContent.includes('👩‍💻'))
  assert.doesNotMatch(await stream.textContent(), /\$|n\+/)
  await p.click('#pilotProgress summary')
  await p.waitForSelector('#pilotProgress li:has-text("查阅对话")')
  await p.evaluate(() => {
    window.firstMessage = document.querySelector('.userLine')
    window.sizes = []
    new MutationObserver(() => sizes.push(document.querySelector('.streaming')?.textContent.length)).observe(
      document.querySelector('.streaming'),
      { childList: true, subtree: true, characterData: true },
    )
  })
  gate('math')
  await stream.locator('.katex').waitFor()
  await stream.getByText('结论成立', { exact: false }).first().waitFor()
  assert.ok(await p.evaluate(() => new Set(window.sizes).size > 1))
  assert.ok(await p.evaluate(() => document.querySelector('.userLine') === window.firstMessage))
  assert.ok(await p.locator('#pilotProgress[open]').count())
  const chunk = reads.find((r) => r.delta === '1$，结论成立。')
  assert.ok(chunk && !chunk.messages && !chunk.preview)
  assert.ok(chunk.activity.every((s) => Object.keys(s).sort().join(',') === 'kind,ms' && s.ms >= 0))
  if (process.env.SCREENSHOTS) await p.screenshot({ path: join(process.env.SCREENSHOTS, 'pilot-stream.png') })
  await p.emulateMedia({ reducedMotion: 'reduce' })
  gate('reset')
  await stream.getByText('更正后的正文。').waitFor()
  assert.doesNotMatch(await stream.textContent(), /结论成立/)
  gate('finish')
  await p.waitForSelector('#ownerHistory .ownerLine .katex')
  await p.waitForSelector('#ownerHistory details[open] li:has-text("查阅对话")')
  assert.equal(await p.textContent('#pilotStream'), '')
  await p.reload()
  await p.waitForSelector('#ownerHistory .ownerLine .katex')
  assert.doesNotMatch(await p.textContent('#ownerHistory'), /更正后的正文|PRIVATE_ARGUMENT/)
  await p.click('.pilotProcess summary')
  await p.waitForSelector('.pilotProcess li:has-text("查阅对话")')
  await send('取消')
  await stream.getByText('待取消').waitFor()
  await p.click('#sendOwner')
  await p.waitForSelector('[data-pilot=retry]')
  await p.reload()
  await p.waitForSelector('[data-pilot=retry]')
  assert.doesNotMatch(await p.textContent('#ownerHistory'), /待取消|迟到的回复/)
  assert.deepEqual(errors, [])
  console.log('Pilot activity, Unicode deltas, buffered math, corrected prefix, completion and cancel OK')
} catch (error) {
  if (p) console.error(errors, (await p.innerText('body')).slice(-650))
  throw error
} finally {
  await browser?.close()
  server.kill()
  rmSync(home, { recursive: true, force: true })
}
