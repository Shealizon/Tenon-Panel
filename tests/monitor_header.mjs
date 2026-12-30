// Exercise the full project header with a real, completed local journal.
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
import signal, sys
sys.path.insert(0, 'tests')
from web_fixtures import PresetFixture
from tenon_panel.server import listener
from tenon_runtime.project_actions import _update_project
signal.signal(signal.SIGTERM, lambda *args: sys.exit(0))
fixture = PresetFixture()
fixture.setUp()
try:
    _update_project(fixture.project, {"title": "Formalizing the Kakeya conjecture in three dimensions"})
    with listener(fixture.home, 0, interactive=True) as server:
        print(f"http://127.0.0.1:{server.server_port}/?run={fixture.project.id}")
        server.serve_forever()
finally:
    fixture.doCleanups()
`,
  ],
  { cwd: new URL('../', import.meta.url), stdio: ['ignore', 'pipe', 'inherit'] },
)
let browser
try {
  const [url] = await once(server.stdout, 'data')
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  const p = await browser.newPage({
    locale: 'en-US',
    reducedMotion: 'reduce',
    viewport: { width: 1181, height: 760 },
  })
  p.setDefaultTimeout(5000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(url.toString().trim())
  const nav = p.locator('#nav')
  const current = nav.locator('[aria-current=step]')
  await nav.locator('[data-page=result][aria-current=step]').waitFor()
  assert.equal(await p.getAttribute('html', 'lang'), 'en')
  assert.equal(await p.locator('header :is(#language, .settingsLanguage)').count(), 0)
  assert.equal(await nav.locator('button').count(), 4)
  assert.deepEqual(
    await p
      .locator('header .panelLink:visible')
      .evaluateAll((links) => links.map((el) => el.getAttribute('aria-label')).sort()),
    ['Claims', 'Lean library', 'Logs', 'Papers', 'Pilot chat', 'Search results', 'Settings'],
  )
  assert.equal(await p.locator('header #myFeedback').count(), 0)
  assert.match(
    await p.locator('header [data-pilot=preferences]').getAttribute('title'),
    /Right-click to capture feedback/,
  )

  async function checkHeader(width) {
    if (width) await p.setViewportSize({ width, height: 760 })
    // Let resize observers settle without scrolling anything into view.
    const issues = await nav.evaluate(async (nav) => {
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      const issues = []
      const bounds = nav.getBoundingClientRect()
      const obscured = (el, box) =>
        !el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
      const controls = document.querySelectorAll('header :is(#home, .tools, .panelLink, #pick)')
      for (const el of controls) {
        const box = el.getBoundingClientRect()
        const name = el.id || el.className
        if (!box.width || box.left < -1 || box.right > innerWidth + 1) issues.push(name + ' outside viewport')
        if (el.matches('button') && obscured(el, box)) issues.push(name + ' obscured')
        const dx = Math.min(box.right, bounds.right) - Math.max(box.left, bounds.left)
        const dy = Math.min(box.bottom, bounds.bottom) - Math.max(box.top, bounds.top)
        if (dx > 1 && dy > 1) issues.push(name + ' overlaps navigation')
      }
      const step = nav.querySelector('[aria-current=step],.tnChoice')
      const rect = step.getBoundingClientRect()
      if (rect.left < bounds.left - 1 || rect.right > bounds.right + 1 || obscured(step, rect))
        issues.push('active stage clipped: ' + step.dataset.page)
      return issues
    })
    assert.deepEqual(issues, [], 'project header at ' + p.viewportSize().width)
  }
  await checkHeader()
  await p.locator('#library').focus()
  for (const width of [
    1440, 1181, 1120, 1119, 1061, 1060, 900, 821, 820, 681, 680, 651, 650, 421, 420, 396, 395, 390, 386, 385,
    375, 366, 365, 320,
  ])
    await checkHeader(width)

  // Simulate wide labels without coupling the test to the current English copy.
  await p.addStyleTag({ content: '#nav button { min-width: 12em }' })
  for (const width of [1181, 821, 820, 320, 1181]) await checkHeader(width)
  for (const stage of ['source', 'result', 'source']) {
    // A Playwright click would itself reveal the tab, masking a navigation regression.
    await nav.locator('[data-page=' + stage + ']').evaluate((el) => el.click())
    assert.equal(await current.getAttribute('data-page'), stage)
    await checkHeader()
  }

  // The user's horizontal scroll must be able to move away from the current stage.
  const resultVisible = () => {
    const el = document.querySelector('#nav')
    const bounds = el.getBoundingClientRect()
    const rect = el.querySelector('[data-page=result]').getBoundingClientRect()
    return rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1
  }
  assert.equal(await p.evaluate(resultVisible), false, 'the wide labels must force overflow')
  await nav.hover()
  await p.mouse.wheel(800, 0)
  await p.waitForFunction(resultVisible)
  assert.equal(await current.getAttribute('data-page'), 'source')
  await nav.locator('[data-page=result]').click()
  assert.equal(await current.getAttribute('data-page'), 'result')
  await checkHeader()
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  if (server.exitCode == null) {
    server.kill()
    await once(server, 'exit')
  }
}
