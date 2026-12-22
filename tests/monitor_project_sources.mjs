// Read-only Home Pilot actions against the real project store and a local model peer.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { chromium } from 'playwright'
import { suggestions } from '../tenon_panel/web/suggestions.js'
const ask = (index, ids = [], group) =>
  suggestions(
    index,
    { ids },
    (r) => r.title,
    (cn, en) => en,
    group,
  )
const row = (id, state, extras = {}) => ({ id, state, title: id, ...extras })
const seed = row('Example', 'paused')
const paused = row('Hardy', 'paused')
const done = row('Fourier', 'completed')
const held = row('Algebra', 'blocked')
const waiting = row('Decide', 'waiting')
const empty = ask([seed], ['Example'])
assert.equal(empty.length, 4)
assert.equal(empty.filter((p) => p.draft).length, 1)
assert.ok(empty.every((p) => !p.runs.length))
assert.deepEqual(ask([{ ...done, archived: true }]), empty)
assert.equal(ask([paused, done, held, waiting])[0].runs[0], 'Decide')
assert.equal(ask([done, paused, held])[0].runs[0], 'Algebra')
assert.match(ask([{ ...held, verdict: 'refuted' }])[0].label, /counterexample/)
assert.match(ask([{ ...paused, budget_near_limit: true }])[0].label, /budget/)
assert.match(ask([{ ...paused, state: 'running' }])[0].label, /progress/)
assert.equal(ask([done, { ...paused, state: 'completed', favorite: true }])[0].runs[0], 'Hardy')
assert.deepEqual(ask([done, paused], [], () => 'Analysis')[2].runs, ['Hardy', 'Fourier'])
assert.ok(ask([done, { ...paused, state: 'completed' }]).some((item) => item.label.includes('week')))
const server = spawn(
  process.env.PYTHON || 'python3',
  [
    '-B',
    '-u',
    '-c',
    String.raw`
import os,signal,sys
sys.path.insert(0,'tests')
from web_fixtures import PresetFixture
from tenon_panel.server import listener
from tenon_runtime.project_actions import _update_project
signal.signal(signal.SIGTERM,lambda *args:sys.exit(0))
f=PresetFixture()
f.setUp()
try:
    os.environ["CODEX_HOME"]=str(f.home/'codex')
    _update_project(f.project, {"title":"Square lemma"})
    seen=[]
    def reply(self,prompt,schema,**kw):
        if set(schema["properties"])=={"message"}:
            return "home",dict(message="Square lemma")
        if not seen:
            assert f.project.id in prompt
            seen.append(1)
            return "home",dict(message="",action=dict(kind="inspect_project",run=f.project.id,
                         section="claims",key="",query="",start=0))
        text = f"See **[[project:{f.project.id}:claim:keep]]** or [[claim:keep]]. " + (
            "[[project:20000101-000000-0123456789:claim:keep]] [[claim:unknown]] "
            + chr(96) + "[[claim:keep]]" + chr(96)
        )
        return "home",dict(message=text,action=dict(kind="reply", suggestions=[]))
    f.turn.side_effect=reply
    with listener(f.home,0,interactive=True) as http:
        print(f"http://127.0.0.1:{http.server_port}/?lang=en")
        http.serve_forever()
finally:
    f.doCleanups()
`,
  ],
  { cwd: new URL('../', import.meta.url), stdio: ['ignore', 'pipe', 'inherit'] },
)
let browser, page
try {
  const [url] = await once(server.stdout, 'data')
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  page = await browser.newPage({ locale: 'en-US', viewport: { width: 1130, height: 790 } })
  const errors = [],
    calls = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push([r.status(), r.url()])
  })
  page.on('request', (r) => {
    if (r.url().endsWith('/api/pilot') && r.postDataJSON()?.action === 'send')
      calls.push(r.postDataJSON().message)
  })
  page.setDefaultTimeout(7000)
  await page.goto(String(url).trim())
  await page.waitForSelector('#homePrompts [data-pilot=prompt]')
  assert.equal(await page.locator('#homePrompts button').count(), 4)
  assert.doesNotMatch(await page.innerText('#homePrompts'), /\p{Extended_Pictographic}/u)
  await page.click('[data-pilot=fillPrompt]')
  assert.equal(await page.inputValue('#ownerText'), 'Help me formalize this paper. ')
  assert.equal(calls.length, 0)
  await page.fill('#ownerText', '')
  await page.click('#homePrompts button:has-text("Square lemma")')
  await page.waitForSelector('.ownerLine [data-pilot=sourceProject]')
  assert.equal(calls.length, 1)
  assert.match(calls[0], /Square lemma.*\[\d{8}-/)
  assert.ok(await page.isVisible('.userLine [data-kind=project]'))
  if (process.env.SCREENSHOTS) await page.screenshot({ path: process.env.SCREENSHOTS + '/source.png' })
  const claims = page.locator('.ownerLine [data-pilot=sourceClaim]')
  assert.equal(await claims.count(), 2)
  assert.equal(await claims.first().innerText(), 'keep')
  assert.match(await claims.first().getAttribute('title'), /Square lemma/)
  assert.equal(await page.innerText('.ownerLine .chatBody code'), '[[claim:keep]]')
  assert.doesNotMatch(await page.innerText('.ownerLine .chatBody'), /project:/)
  await claims.first().click()
  await page.waitForSelector('#sheet.node #nodeInfo')
  assert.match(page.url(), /run=\d{8}-/)
  assert.equal(calls.length, 1)
  assert.deepEqual(errors, [])
  console.log('Local suggestions, drafts, one-click prompt and cross-project claim navigation passed')
} catch (error) {
  if (page) console.error((await page.locator('body').innerText()).slice(-390))
  throw error
} finally {
  if (browser) await browser.close()
  server.kill()
}
