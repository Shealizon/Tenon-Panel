import { chinesePage } from './locale.mjs'
// State transitions, a clipped live window and delayed controls, without side effects.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
import { run, parallel } from './monitor_timeline.mjs'
import { lowBudgets } from '../tenon_panel/web/budget.js'
const b = {
  version: 0,
  tokens: 899,
  turns: 29,
  responses: 21,
  max_turns: 60,
  max_tokens: 1000,
  max_responses: 51,
  min_remaining_percent: null,
  quota_fresh: true,
  token_complete: true,
  in_flight: 0,
  hit: [],
  windows: [{ name: 'primary', remaining: 11, minutes: 300 }],
}
assert.deepEqual(
  lowBudgets(b).map((i) => i.key),
  ['max_responses'],
)
assert.deepEqual(lowBudgets({ ...b, max_responses: 50 }), [])
assert.equal(
  lowBudgets({ ...b, min_remaining_percent: 15, windows: [{ remaining: 18 }] }).at(-1).key,
  'min_remaining_percent',
)
assert.equal(lowBudgets({ ...b, min_remaining_percent: 15, windows: [{ remaining: 19 }] }).length, 1)
assert.equal(lowBudgets({ ...b, turns: 30, tokens: 900, windows: [{ remaining: 10 }] }).length, 4)
assert.equal(
  lowBudgets({ ...b, token_complete: false, quota_fresh: false, tokens: 900, windows: [{ remaining: 1 }] })
    .length,
  1,
)
const models = {
  default: 'old',
  editable: true,
  choices: ['old', 'new'],
  version: 0,
  roles: { owner: null, manager: null, prover: null, doctor: null },
}
const identity = { id: 'sample', created: run.events[0].time, revision: 1 }
const data = {
  ...run,
  ...identity,
  interactive: true,
  events: run.events.slice(8, parallel),
  state: 'running',
  event_count: parallel,
  delivery: null,
  events_truncated: true,
  actions: ['chat', 'pause', 'drain', 'stop'],
  messages: [],
  models,
  mode: 'fast',
  mode_version: 0,
  budget: b,
  budget_editable: true,
}
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
const writes = [],
  errors = [],
  pages = []
let missing = false
try {
  const p = await chinesePage(browser, { viewport: { width: 1150, height: 720 } })
  p.setDefaultTimeout(6000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.route('**/*', (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname
    const json = (data) => route.fulfill({ json: data })
    if (path === '/api/runs') return json([data])
    if (path === '/api/runs/sample') return json(data)
    if (path.includes('/events/')) {
      const before = Number(path.split('/').at(-1))
      pages.push(before)
      return json({
        ...identity,
        events: missing ? [] : run.events.slice(Math.max(0, before - 5), before - 1),
        declarations: {},
      })
    }
    if (path.endsWith('/action')) {
      writes.push(req.postDataJSON())
      data.state = 'paused'
      data.actions = ['chat', 'resume']
      data.events.push({
        id: ++data.event_count,
        kind: 'state',
        time: new Date(start + 3600000).toISOString(),
        data: { state: 'paused' },
      })
      return json({ ok: true })
    }
    if (path.endsWith('/models')) {
      const post = req.postDataJSON()
      assert.deepEqual(post, { version: 0, changes: { prover: 'new', doctor: 'new' } })
      Object.assign(models.roles, post.changes)
      models.version++
      return json(models)
    }
    if (path.includes('/api/')) return json({ blocks: [] })
    const file = path === '/' ? 'index.html' : path.slice(1)
    if (!/^[a-z0-9]+\.(html|css|js|svg)$/.test(file)) return route.fulfill({ status: 404, json: {} })
    const mime = { js: 'text/javascript', css: 'text/css', html: 'text/html', svg: 'image/svg+xml' }
    return route.fulfill({
      contentType: mime[file.split('.').at(-1)] + '; charset=utf-8',
      body: readFileSync(new URL('../tenon_panel/web/' + file, import.meta.url)),
    })
  })
  const snap = async (name) => {
    if (!process.env.SCREENSHOTS) return
    await p.waitForTimeout(240)
    await p.screenshot({ path: process.env.SCREENSHOTS + '/dock' + name + '.png' })
  }
  const start = Date.parse(run.events[2].time)
  await p.clock.setFixedTime(start + 3599000)
  await p.goto('http://localhost/?run=sample')
  await p.waitForSelector('#dock #settings:visible')
  assert.deepEqual(pages, [9, 5])
  await p.waitForSelector('#modeShortcut.fast')
  const motion = () => p.locator('#modeShortcut svg').evaluate((el) => getComputedStyle(el).animationName)
  assert.equal(await motion(), 'boltPulse')
  await p.emulateMedia({ reducedMotion: 'reduce' })
  assert.equal(await motion(), 'none')
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const timer = p.locator('#budget + #runElapsed')
  assert.equal(await timer.textContent(), '00:59:59')
  const initial = await timer.boundingBox()
  await p.clock.setFixedTime(start + 3600000)
  await p.waitForSelector('#runElapsed:has-text("01:00:00")')
  assert.deepEqual(await timer.boundingBox(), initial)
  assert.equal(await p.locator('header #settings, header #budget').count(), 0)
  assert.equal(await p.innerText('#dock .replay'), '')
  assert.equal(await p.locator('.claimStrip button').count(), 2)
  await p.hover('[data-locate=b]')
  await p.waitForSelector('#claimPreview:visible')
  assert.match(await p.textContent('#claimPreview'), /正在证明/)
  await snap('Tree')
  await p.click('[data-locate=b]')
  await p.waitForTimeout(400)
  const box = await p.locator('.branch[data-node=b]').boundingBox(),
    vp = await p.locator('#viewport').boundingBox()
  assert.ok(Math.abs(box.x + box.width / 2 - vp.x - vp.width / 2) < 2)
  assert.match(await p.innerText('#budgetWarning'), /剩余 30 轮/)
  await p.click('#budgetWarning .icon')
  await p.click('#settings')
  await p.click('[data-pane=roles]')
  await p.selectOption('select[data-role=prover]', 'new')
  await p.selectOption('select[data-role=doctor]', 'new')
  await snap('Models')
  await p.click('[data-save-models]')
  await p.waitForSelector('.budgetBar:has-text("已保存")')
  await p.keyboard.press('Escape')
  await p.waitForSelector('#budgetPanel', { state: 'hidden' })
  await p.click('.replay')
  await p.waitForSelector('.player')
  assert.equal(await p.inputValue('#seek'), '0')
  assert.equal(await timer.textContent(), '00:00:00')
  await p.click('[data-action=exit]')
  await p.waitForSelector('.pauseRun')
  assert.equal(await timer.textContent(), '01:00:00')
  await p.click('nav [data-page=source]')
  await p.waitForSelector('.toNow')
  for (const width of [1100, 640, 550, 490, 430, 410, 390, 375, 360, 320]) {
    await p.setViewportSize({ width, height: 710 })
    await p.waitForTimeout(100)
    assert.ok(
      await p.evaluate(() =>
        ['#dock', '#dockFrame', '.runDock', '#dockPrefs', '#runElapsed'].every((s) => {
          const e = document.querySelector(s),
            r = e.getBoundingClientRect()
          return r.left >= -1 && r.right <= innerWidth + 1 && e.scrollWidth <= e.clientWidth + 1
        }),
      ),
      'Dock overflow at ' + width,
    )
    if (width === 375) await snap('Mobile')
  }
  const hold = await p.locator('.pauseRun').boundingBox()
  await p.mouse.move(hold.x + 10, hold.y + 10)
  await p.mouse.down()
  await p.waitForTimeout(220)
  await p.mouse.up()
  await p.mouse.down()
  await p.mouse.move(20, 20)
  await p.mouse.up()
  await p.waitForTimeout(2050)
  assert.deepEqual(writes, [])
  await p.focus('.pauseRun')
  await p.keyboard.down('Space')
  await p.waitForTimeout(800)
  assert.equal(writes.length, 0)
  await snap('Hold')
  await p.waitForSelector('[data-studio=resume]')
  assert.equal(await p.locator('#modeShortcut').getAttribute('data-running'), null)
  await p.clock.setFixedTime(start + 3620000)
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  assert.equal(await timer.textContent(), '01:00:00')
  await p.keyboard.up('Space')
  assert.deepEqual(writes, [{ action: 'pause', expected_state: 'running' }])
  assert.deepEqual(pages, [9, 5])
  assert.ok(await p.isHidden('#budgetWarning'))
  missing = true
  await p.reload()
  await p.waitForSelector('.replay:disabled')
  await p.hover('.replayHint')
  assert.match(
    await p.evaluate(() => getComputedStyle(document.querySelector('.replayHint'), ':before').content),
    /回放/,
  )
  // The first eight events are missing. Do not show a false zero or
  // allow replay until the complete prefix has been validated.
  await p.click('#journal')
  await p.click('#logFind')
  await p.fill('#logTools input', '拆分目标')
  await p.waitForSelector('[data-action=loadHistory]:enabled')
  assert.equal(await p.locator('.logHits, .logHit').count(), 0)
  missing = false
  await p.click('[data-action=loadHistory]')
  await p.waitForSelector('[data-log-event="7"]')
  assert.equal(await p.locator('.logHit').count(), 2)
  // A history refresh can draw the current results before the trailing
  // input callback runs. Requeue the same query and open its hit in one task.
  await p.evaluate(() => {
    document.querySelector('#logTools input').dispatchEvent(new Event('input'))
    document.querySelector('[data-log-event="7"]').click()
  })
  await p.waitForSelector('.logChosen[data-entry="7"]')
  await p.waitForTimeout(230)
  assert.equal(await p.isVisible('[data-action=logBack]'), true)
  assert.equal(await p.isVisible('.logChosen[data-entry="7"]'), true)
  assert.match(await p.locator('.logChosen .jump').getAttribute('title'), /\d{4}-\d{2}-\d{2}/)
  await p.click('[data-action=logBack]')
  assert.equal(await p.inputValue('#logTools input'), '拆分目标')
  assert.equal(await p.locator('.logHit').count(), 2)
  await p.click('[data-log-event="7"]')
  await p.waitForSelector('.logChosen[data-entry="7"]')
  await p.click('[data-action=logBack]')
  await p.evaluate(() => {
    const input = document.querySelector('#logTools input')
    input.value = 'no-such-journal-match'
    input.dispatchEvent(new Event('input'))
    document.querySelector('[data-log-event="7"]').click()
  })
  await p.waitForSelector('.logHit', { state: 'detached' })
  assert.equal(await p.isVisible('[data-action=logBack]'), false)
  assert.equal(await p.locator('.logChosen').count(), 0)
  assert.deepEqual(errors, [])
  console.log('Dock controls, role defaults, warning thresholds, event pagination, preview and focus passed')
} finally {
  await browser.close()
}
