// Exercise an audit while a late path response, stale report and narrow layout compete.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { chinesePage } from './locale.mjs'

const server = spawn(
  process.env.PYTHON || 'python3',
  [
    '-B',
    '-u',
    '-c',
    String.raw`
import signal, sys
from types import SimpleNamespace
sys.path.insert(0, 'tests')
from web_fixtures import PresetFixture
from tenon_panel.server import listener
import tenon_runtime.delivery_tools as delivery
import time
signal.signal(signal.SIGTERM, lambda *args: sys.exit(0))
f = PresetFixture()
f.setUp()
try:
    db = f.project
    import json, hashlib
    file = db.path / "delivery.json"
    content=json.loads(file.read_text())
    fp=hashlib.sha256(json.dumps(content["items"],ensure_ascii=False,sort_keys=True).encode()).hexdigest()
    file.write_text(json.dumps(dict(content, fingerprint=fp)))
    def handle(home, data):
        assert data["id"] == db.id
        common = dict(project=db.id, fingerprint=fp)
        if data["action"] == "axiom-status":
            assert data.get("goal","keep") == "keep" and data["fingerprint"] == fp
            return dict(progress=first.get("progress"))
        assert data["action"] == "axioms"
        if "axiom" not in data:
            item = dict(goal="keep", decl="Main.keep", checked=True, verified=True, revision="r",
                standard=["Classical.choice","propext","Quot.sound"], custom=[], sorry=False, paths=[])
            return dict(**common, checked=7,total=7,flagged=0,items=[item]*7,path_progress=True)
        axiom = data['axiom']
        assert data["goal"] == "keep" and data["fingerprint"] == fp
        if axiom == "propext" and data.get("rebuild") is True:
            if not first.get("retry"):
                first["retry"] = True
                progress=dict(phase="compile",module="Main."+"LongDepartment"*8,index=3,total=5,
                              resumed=0,manual=True,seconds=16)
                first["progress"]=progress
                time.sleep(1.8)
                first["progress"]=None
                first["failure"] = dict(**common,goal="keep",axiom=axiom,revision="r",unavailable="compile",
                    message="隔离核验超时",progress=dict(progress,seconds=180))
                return first["failure"]
            first.pop("failure",None)
            first["progress"]=dict(phase="probe",resumed=2,manual=True,seconds=8)
            time.sleep(1.8)
            first["progress"]=None
        elif axiom == "propext":
            if first.get("failure"):
                return first["failure"]
            if first.get("cache"):
                return dict(**common, goal="keep", axiom=axiom, revision="r", unavailable="cache",
                    cache_reason="environment", module_count=43, last_seconds=3630)
            first["calls"] = first.get("calls",0) + 1
            first["cache"] = first["calls"] == 2
            time.sleep(.5)
            return dict(**common, goal="keep", axiom=axiom, revision="r", unavailable="sandbox")
        if axiom == "Classical.choice" and not first.pop("trace", False):
            if "missing" not in first:
                first["missing"] = True
                return dict(**common, goal="keep", axiom=axiom, revision="r", unavailable="mathlib",
                    message="本机没有对应的 Mathlib 预设")
            return dict(**common, goal="keep", axiom=axiom, revision="r", unavailable="toolchain", version="4.35.0")
        return dict(**common, goal="keep", axiom=axiom, revision="old" if axiom == "Quot.sound" else "r",
            traced_at="2026-12-27T10:00:00+00:00", reused=axiom == "Classical.choice",
            path=[
                dict(decl="Main.keep", via="root",source="project",module="Main"),
                dict(decl="MeasureTheory."+"longLemma"*6,via="type",source="mathlib",module="Mathlib.Analysis"),
                dict(decl=axiom,via="proof",source="lean",module="Init.Core")])
    delivery.dispatch = handle
    first = {"trace":True}
    with listener(f.home, 0, interactive=True) as server:
        server.setup = SimpleNamespace(preview=False, prefs=lambda: {}, show=lambda _: False, needs_model=lambda: False,
            dispatch=lambda _: dict(checked=True, busy=False,
                rows={k:dict(status="missing") for k in ("core","elan","lean","codex","mathlib")}))
        print(f"http://127.0.0.1:{server.server_port}/?run={db.id}")
        server.serve_forever()
finally:
    f.doCleanups()
`,
  ],
  { cwd: new URL('../', import.meta.url), stdio: ['ignore', 'pipe', 'inherit'] },
)
let browser
try {
  const [url] = await once(server.stdout, 'data')
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  const p = await chinesePage(browser, { viewport: { width: 1180, height: 790 }, reducedMotion: 'reduce' })
  p.setDefaultTimeout(5000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(String(url).trim())
  await p.locator('[data-delivery=axioms]:visible').first().click()
  const dialog = p.locator('#deliveryDialog')
  const row = dialog.locator('li').first()
  const chip = (name) => row.locator(`button[data-axiom="${name}"]`)
  await chip('propext').click()
  await row.locator('.dtLoading').waitFor()
  await chip('Classical.choice').focus()
  await p.keyboard.press('Enter')
  await row.locator('.dtStep').last().waitFor()
  await p.waitForTimeout(600)
  assert.match(await row.locator('.dtStep').last().innerText(), /Classical.choice/)
  await row.getByText(/本地记录 2026-/).waitFor()
  assert.equal(await chip('propext').getAttribute('aria-expanded'), 'false')
  const download = p.waitForEvent('download')
  await dialog.locator('[data-dt=export]').click()
  const report = JSON.parse(await readFile(await (await download).path(), 'utf8'))
  assert.equal(report.items[0].traces[0].path.at(-1).decl, 'Classical.choice')
  for (const [width, height] of [
    [1180, 790],
    [375, 560],
  ]) {
    await p.setViewportSize({ width, height })
    assert.equal(
      await dialog.evaluate(
        (d) =>
          d.scrollWidth <= d.clientWidth &&
          d.querySelector('ul').scrollWidth <= d.querySelector('ul').clientWidth,
      ),
      true,
    )
    if (process.env.SCREENSHOTS)
      await dialog.screenshot({ path: process.env.SCREENSHOTS + '/trace-' + width + '.png' })
  }
  await chip('Classical.choice').click()
  assert.equal(await dialog.locator('.dtTrace:visible').count(), 0)
  await chip('propext').click()
  await row.getByText(/不支持隔离执行 Lean/).waitFor()
  assert.equal(await row.getByText('检查环境').count(), 0)
  await chip('propext').click()
  await chip('propext').click()
  await row.getByText(/Lean 或依赖已变化.*43 个模块.*上次约 61 分钟/).waitFor()
  assert.equal(await row.locator('.dtTrace').evaluate((el) => el.scrollWidth <= el.clientWidth), true)
  assert.equal(await dialog.locator('li').count(), 7)
  const saved = p.waitForEvent('download')
  await dialog.locator('[data-dt=export]').click()
  assert.equal(JSON.parse(await readFile(await (await saved).path(), 'utf8')).checked, 7)
  await p.route('**/api/projects/delivery', (r) => r.abort(), { times: 1 })
  await row.getByText('本地复核').click()
  await row.getByText(/未收到确认/).waitFor()
  assert.equal(await dialog.locator('[data-dt=export]').isVisible(), true)
  await row.getByText('重试').click()
  await row.getByText('编译 3/5').waitFor()
  assert.equal(await row.locator('.dtTime').innerText(), '16 秒')
  assert.equal(await row.locator('.dtTrace').evaluate((el) => el.scrollWidth <= el.clientWidth), true)
  await row.getByText(/隔离核验超时/).waitFor()
  assert.match(await row.locator('.dtTrace').innerText(), /编译 3\/5.*180 秒.*隔离核验超时/s)
  assert.equal(await dialog.locator('li').count(), 7)
  assert.equal(await dialog.locator('[data-dt=export]').isVisible(), true)
  await chip('propext').click()
  await chip('propext').click()
  await row.getByText(/隔离核验超时/).waitFor()
  await row.getByText('重试').click()
  await row.getByText('提取公理路径').waitFor()
  assert.equal(await row.locator('.dtModule').innerText(), '已复用 2 项')
  await row.locator('.dtStep').last().waitFor()
  assert.match(await row.locator('.dtStep').last().innerText(), /propext/)
  await row.getByText(/本次提取 2026-/).waitFor()
  await chip('Classical.choice').click()
  await row.getByText(/本机没有对应的 Mathlib 预设/).waitFor()
  assert.equal(await dialog.locator('[data-dt=export]').isVisible(), true)
  await row.getByText('检查环境').click()
  await p.locator('[data-page=environment] #package-mathlib:visible').waitFor()
  await p.keyboard.press('Escape')
  await p.locator('[data-delivery=axioms]:visible').first().click()
  await chip('Classical.choice').click()
  await row.getByText(/引用路径暂不可用\s*需要 Lean 4\.35\.0/).waitFor()
  assert.equal(await row.locator('.dtVerified').innerText(), '已核验')
  assert.equal(await row.locator('.dtWarning').count(), 0)
  if (process.env.SCREENSHOTS)
    await dialog.screenshot({ path: process.env.SCREENSHOTS + '/missing-toolchain.png' })
  await row.getByText('检查环境').click()
  await p.locator('[data-page=environment] #package-lean:visible').waitFor()
  await p.keyboard.press('Escape')
  await p.locator('[data-delivery=axioms]:visible').first().click()
  await chip('Quot.sound').click()
  await dialog.locator('[role=alert]').waitFor()
  assert.equal(await dialog.locator('.dtVerified, [data-dt=export]').count(), 0)
  await p.keyboard.press('Escape')
  assert.equal(await dialog.isVisible(), false)
  // Reopening from another page only observes the optional shared check.
  let progress = {
    phase: 'compile',
    index: 5,
    total: 43,
    manual: true,
    goal: 'keep',
    axiom: 'Quot.sound',
    check: 'in-flight',
    seconds: 340,
  }
  const actions = []
  await p.route('**/api/projects/delivery', (route) => {
    const body = route.request().postDataJSON()
    if (body.action === 'axiom-status') return route.fulfill({ json: { progress } })
    if (body.action === 'axioms' && !body.axiom) return route.continue()
    actions.push(body)
    if (body.action === 'axiom-cancel') progress = null
    return route.fulfill({ json: { ok: true } })
  })
  const audit = p.locator('[data-delivery=axioms]:visible').first()
  const stop = row.locator('[data-dt=cancel]')
  await audit.click()
  await stop.waitFor()
  assert.equal(await chip('Quot.sound').getAttribute('aria-busy'), 'true')
  assert.match(await row.innerText(), /编译 5\/43.*340 秒.*关闭后继续/s)
  await p.keyboard.press('Escape')
  assert.match(await audit.innerText(), /编译 5\/43/)
  await audit.click()
  await stop.waitFor()
  assert.deepEqual(actions, [])
  await stop.click()
  await stop.waitFor({ state: 'hidden' })
  assert.deepEqual(actions, [
    {
      id: report.project,
      action: 'axiom-cancel',
      goal: 'keep',
      fingerprint: report.fingerprint,
      check: 'in-flight',
    },
  ])
  assert.equal(await row.locator('.dtVerified').innerText(), '已核验')
  assert.equal(await chip('Quot.sound').getAttribute('aria-busy'), null)
  await p.keyboard.press('Escape')
  // Render the two note actions in isolation. No access to a real owner model.
  await p.route('**/note-fixture', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<main></main>' }),
  )
  await p.goto(new URL('/note-fixture', String(url).trim()).href)
  await p.evaluate(async () => {
    const { installDelivery } = await import('/delivery.js')
    const run = {
      id: 'local',
      owner: 'llm',
      scope: true,
      state: 'completed',
      manageable: true,
      delivery: { fingerprint: 'fixture', counts: { proved: 1 }, items: [{}] },
      events: [{ kind: 'start', data: { recheck: true } }],
      budget: { hit: ['max_turns'] },
    }
    const f = { note: '', final: true }
    const ui = installDelivery({
      esc: (s) => s,
      ic: () => '',
      post: () => {
        throw new Error('unexpected request')
      },
      view: () => ({ run, f, requireSetup: () => false }),
    })
    window.renderNote = (limited, note = '', gaps = []) => {
      run.budget.hit = limited ? ['max_turns'] : []
      run.delivery.missing_explanations = gaps
      f.note = note
      document.querySelector('main').innerHTML = ui.retry(run, f) + ui.summary(run, f, {})
    }
    window.renderNote(true)
  })
  const notes = p.locator('[data-delivery=note]')
  assert.deepEqual(await notes.allTextContents(), ['生成说明', '生成说明'])
  assert.equal(await p.locator('[data-delivery=note]:disabled').count(), 2)
  assert.match(await p.locator('.dtRetry').innerText(), /本地重验仅核验 Lean.*预算限制/s)
  assert.match(await p.locator('.dtLinks').innerText(), /公理审计.*预算限制/s)
  await p.evaluate(() => window.renderNote(false))
  assert.match(await notes.first().getAttribute('title'), /Reporter.*预算/)
  await notes.first().click()
  assert.equal(await dialog.locator('h2').innerText(), '生成说明')
  await dialog.locator('.secondary').click()
  await p.evaluate(() => window.renderNote(false, '已有说明', ['算例']))
  assert.equal(await notes.first().innerText(), '重新生成说明')
  await p.evaluate(() => window.renderNote(false, '已有说明'))
  assert.equal(await notes.count(), 0)
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  server.kill()
}
