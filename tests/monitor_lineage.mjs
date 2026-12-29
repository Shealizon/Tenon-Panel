// One real, isolated local database. No model, compiler, system account or credentials.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { chromium } from 'playwright'

const server = spawn(
  process.env.PYTHON || 'python3',
  [
    '-B',
    '-u',
    '-c',
    String.raw`
import json, os, signal, sys
sys.path.insert(0, 'tests')
from web_fixtures import PresetFixture
from tenon_panel.server import listener
from tenon_runtime import collections
from tenon_runtime.state import record
signal.signal(signal.SIGTERM,lambda *args:sys.exit(0))
f = PresetFixture()
f.setUp()
try:
    os.environ["CODEX_HOME"] = str(f.home / 'codex')
    project = f.project
    cfg = project.info()["config"]
    cfg.update(title="Shared", charged_turns=4, meter=dict(tokens=59931, active={}))
    with project.connect(write=True) as db:
        db.execute("UPDATE run SET config=?", (json.dumps(cfg),))
        record(db, "state", state="running")
        for i, count in enumerate((10000, 10000, 10000, 29931)):
            record(db, "model_request", "manager", run_id=project.id, model="gpt-6.3-astra")
            record(db, "token_usage", "manager", run_id=project.id, thread_id=str(i), turn_id=str(i),
                   input_tokens=count-200, cached_input_tokens=500, output_tokens=200, total=count)
            record(db, "model_result", "manager", success=True, duration_ms=10)
        record(db, "state", state="completed")
    collection = collections.dispatch(f.home, dict(action="save", name="Tests", version=0))
    collections.attach(f.home, project.id, collection["groups"][0]["id"])
    with listener(f.home, 0, interactive=True) as http:
        print(f"http://127.0.0.1:{http.server_port}/?run={project.id}")
        http.serve_forever()
finally:
    f.doCleanups()
`,
  ],
  { cwd: new URL('../', import.meta.url), stdio: ['ignore', 'pipe', 'inherit'] },
)
let browser
try {
  const [line] = await once(server.stdout, 'data')
  const url = line.toString().trim()
  const original = new URL(url).searchParams.get('run')
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  const page = await browser.newPage({ viewport: { width: 1300, height: 850 } })
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  const open = async (lang) => {
    await page.goto(url + '&lang=' + lang)
    await page.click('#pick:enabled')
    await page.click('[data-filter=all]')
  }
  const menu = async (id, action) => {
    await page.hover('#choices [data-select="' + id + '"]')
    await page.click('#choices .pmMore[data-id="' + id + '"]')
    await page.click('#projectMenu [data-project="' + action + '"]')
  }
  await open('en')
  const tags = await page.evaluate(async () => {
    const { projectSuffixes } = await import('./projects.js')
    const rows = ['a123456', 'b123456'].map((id) => ({ id, title: 'Proof' }))
    return [...projectSuffixes(rows).values(), projectSuffixes(rows.slice(0, 1)).size]
  })
  assert.deepEqual(tags, [' · a123456', ' · b123456', 0])
  await menu(original, 'duplicate')
  await page.fill('#projectDialog input[name=title]', 'Shared')
  await page.waitForSelector('.pmHint:has-text("Short IDs")')
  const response = page.waitForResponse((r) => r.url().endsWith('/api/projects/duplicate'))
  await page.click('#projectDialog button[type=submit]')
  const copy = (await (await response).json()).id
  assert.ok(copy && copy !== original)
  const rows = await (await page.request.get(new URL('/api/runs', url).href)).json()
  assert.equal(rows.find((item) => item.id === copy).copy_source, original)
  assert.ok(!('copy_source' in rows.find((item) => item.id === original)))
  for (const lang of ['en', 'zh-CN']) {
    const en = lang === 'en'
    await page.setViewportSize({ width: en ? 1300 : 390, height: 850 })
    await open(lang)
    await page.waitForSelector('#choices .pmSuffix')
    assert.equal(await page.locator('#choices .pmSuffix').count(), 2)
    await menu(copy, 'rename')
    assert.match(await page.textContent('#projectHeading'), new RegExp(copy.slice(-6)))
    assert.equal(await page.inputValue('#projectDialog input[name=title]'), 'Shared')
    await page.keyboard.press('Escape')
    await menu(copy, 'compare')
    await page.click('[data-project=pair][data-id="' + original + '"]')
    const table = page.locator('#projectDialog table')
    await table.waitFor()
    const heading = await table.locator('thead th').nth(1).innerText()
    assert.ok(heading.includes(copy.slice(-6)) && heading.includes(original.slice(-6)))
    assert.match(await table.locator('thead th').nth(2).innerText(), en ? /Source/ : /源项目/)
    assert.match(await table.innerText(), en ? /Inherited\s+4 requests · 59,931/ : /继承\s+4 次 · 59,931/)
    assert.match(await table.innerText(), en ? /Since copy\s+0 requests · 0/ : /新增\s+0 次 · 0/)
    assert.ok(await table.evaluate((el) => el.scrollWidth <= el.parentElement.clientWidth))
    if (process.env.SCREENSHOTS)
      await page.screenshot({
        path: process.env.SCREENSHOTS + '/fork-' + lang + '.png',
        animations: 'disabled',
      })
    await page.keyboard.press('Escape')
    await page.click('[data-filter=groups]')
    await page.hover('.clGroup .clToggle')
    await page.click('[data-cl=edit]')
    const note = await page.textContent('#collectionDialog .clNotice')
    assert.match(note, en ? /4 requests · 59,931 tokens · Deduplicated/ : /4 次请求 · 59,931 tokens · 已去重/)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  server.kill()
}
