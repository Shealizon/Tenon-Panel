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
        assert data["id"] == db.id and data["action"] == "axioms"
        common = dict(project=db.id, fingerprint=fp)
        if "axiom" not in data:
            item = dict(goal="keep", decl="Main.keep", checked=True, verified=True, revision="r",
                standard=["Classical.choice","propext","Quot.sound"], custom=[], sorry=False, paths=[])
            return dict(**common, checked=7,total=7,flagged=0,items=[item]*7)
        axiom = data['axiom']
        assert data["goal"] == "keep" and data["fingerprint"] == fp
        if axiom == "propext":
            time.sleep(.5)
        return dict(**common, goal="keep", axiom=axiom, revision="old" if axiom == "Quot.sound" else "r",
            path=[
                dict(decl="Main.keep", via="root",source="project",module="Main"),
                dict(decl="MeasureTheory."+"longLemma"*6,via="type",source="mathlib",module="Mathlib.Analysis"),
                dict(decl=axiom,via="proof",source="lean",module="Init.Core")])
    delivery.dispatch = handle
    with listener(f.home, 0, interactive=True) as server:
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
  await chip('Quot.sound').click()
  await row.locator('[role=alert]').waitFor()
  await p.keyboard.press('Escape')
  assert.equal(await dialog.isVisible(), false)
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  server.kill()
}
