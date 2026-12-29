import { chinesePage } from './locale.mjs'
// Real monitor, Pilot history, draft and catalog. Hold the kernel gate open
// so the browser can leave and reopen the task without timing assumptions.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { chromium } from 'playwright'
import { run } from './monitor_timeline.mjs'
const proc = spawn(
  process.env.PYTHON || 'python3',
  [
    '-B',
    '-u',
    '-c',
    String.raw`
import signal,sys
sys.path.insert(0,'tests')
from web_fixtures import PresetFixture
from tenon_panel.server import listener
signal.signal(signal.SIGTERM,lambda *a:sys.exit(0))
t=PresetFixture()
t.setUp()
def verify(*args,progress,**kwargs):
    progress("build",modules=1)
    if t.verify.call_count==1:
        assert sys.stdin.readline().strip()=="finish"
    progress("audit")
t.verify.side_effect=verify
t.turn.side_effect=[
    ("pilot",dict(message="确认后调整",action=dict(kind="revise",instruction="分组改为逻辑基础"))),
    ("curator",dict(name="简单预设",summary="基础工具",sections=[dict(title="逻辑基础",goals=["keep"])]))]
try:
    with listener(t.home,0,interactive=True) as s:
        print(s.server_port,t.project.id)
        s.serve_forever()
finally:
    t.doCleanups()
`,
  ],
  { cwd: new URL('../', import.meta.url), stdio: ['pipe', 'pipe', 'inherit'] },
)
let browser, p
const errors = []
try {
  const [init] = await once(proc.stdout, 'data')
  const [port, id] = init.toString().trim().split(' ')
  const base = 'http://127.0.0.1:' + port + '/'
  const project = {
    id,
    title: '逻辑',
    created: run.events[0].time,
    goal: 'root',
    state: 'completed',
    manageable: true,
  }
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  p = await chinesePage(browser, { viewport: { width: 1140, height: 800 }, reducedMotion: 'reduce' })
  p.setDefaultTimeout(7500)
  p.on('pageerror', (e) => errors.push(e.message))
  // Projected event timeline for the small sealed test receipt.
  await p.route(base + 'api/runs', (r) => r.fulfill({ json: [project] }))
  await p.route(base + 'api/runs/' + id, (r) => r.fulfill({ json: { ...run, ...project } }))
  await p.goto(base + '?panel=presets')
  await p.click('[data-ps=new]')
  await p.click('[data-ps=source]')
  await p.click('#savePreset input[value=direct]')
  await p.selectOption('#psDestination', 'new')
  await p.fill('#psName', '简单预设')
  await p.click('[data-ps=prepare]:enabled')
  await p.locator('.ctPhase').filter({ hasText: '1 个 Lean 模块' }).waitFor()
  assert.match(await p.textContent('#heading'), /预设整理/)
  assert.match(await p.getAttribute('#close', 'title'), /后台继续/)
  await p.click('[data-pilot=minimize]')
  await p.waitForSelector('#presetNotices .spinner')
  await p.goto(base)
  await p.waitForSelector('#presetNotices .spinner')
  proc.stdin.write('finish\n')
  await p.click('#presetNotices .arrived [data-pilot=returnTask]')
  await p.waitForSelector('.ctResult')
  await p.waitForSelector('#presetNotices .ctNotice', { state: 'hidden' })
  assert.match(await p.innerText('.ctResult'), /简单预设/)
  await p.click('.ctPicks [data-pilot=preview]')
  await p.waitForSelector('#psSource pre')
  assert.match(await p.textContent('#psSource pre'), /Main.keep/)
  await p.keyboard.press('Escape')
  await p.fill('#ownerText', '分组改为逻辑基础')
  await p.press('#ownerText', 'Enter')
  await p.click('[data-pilot=revise]')
  await p.locator('.ctResult').filter({ hasText: '基础工具' }).waitFor()
  const publish = p.locator('[data-pilot=publish]').last()
  await p.click('.ctPast summary')
  assert.match(await p.innerText('.ctPast'), /已选 1/)
  assert.equal(await p.locator('.ctPast [data-pilot=publish]').count(), 0)
  await p.click('.ctPast [data-pilot=preview]')
  await p.waitForSelector('#psSource pre')
  await p.keyboard.press('Escape')
  await p.click('.ctPast summary')
  await p.mouse.move(2, 2)
  for (const state of ['rest', 'focus', 'hover']) {
    if (state === 'focus') await publish.focus()
    if (state === 'hover') await publish.hover()
    const [text, background] = await publish.evaluate((button) => {
      const style = getComputedStyle(button)
      return [style.color, style.backgroundColor]
    })
    assert.equal(text, 'rgb(255, 255, 255)', state)
    assert.notEqual(text, background)
  }
  await publish.click()
  await p.waitForSelector('.ctSaved')
  assert.match(await p.innerText('.ctResult'), /预设已保存/)
  assert.ok(!(await p.locator('.ctResult').evaluate((el) => el.open)))
  await p.click('.ctResult summary')
  assert.match(await p.innerText('.ctResult'), /基础工具/)
  assert.doesNotMatch(await p.innerText('.ctResult'), /前有效/)
  assert.equal(await p.locator('.ctResult [data-pilot=publish]').count(), 0)
  await p.click('.ctFiles [data-pilot=preview]')
  await p.waitForSelector('#psSource pre')
  assert.match(await p.textContent('#psSource pre'), /Main.keep/)
  await p.keyboard.press('Escape')
  await p.click('[data-pilot=viewPreset]')
  await p.click('[data-ps=files]')
  await p.waitForSelector('#psSource pre')
  assert.match(await p.textContent('#psSource pre'), /Main.keep/)
  await p.goto(base + '?panel=presets')
  await p.click('[data-ps=new]')
  await p.click('[data-ps=source]')
  await p.click('#savePreset input[value=direct]')
  await p.selectOption('#psDestination', { label: '简单预设 v1' })
  await p.click('[data-ps=prepare]:enabled')
  await p.waitForSelector('.ctResult:has-text("已是最新版本")')
  assert.equal(await p.locator('.ctResult [data-pilot=publish]').count(), 0)
  assert.match(await p.innerText('.ctResult'), /简单预设 v1/)
  await p.click('.ctResult summary')
  await p.click('.ctResult [data-pilot=viewPreset]')
  await p.waitForSelector('.psName:has-text("简单预设")')
  assert.deepEqual(errors, [])
  console.log('Curator conversation, background verification, preview, revision and save passed')
} catch (e) {
  if (p) console.error((await p.locator('body').innerText()).slice(-650), errors)
  throw e
} finally {
  await browser?.close()
  proc.stdin.end()
  proc.kill()
}
