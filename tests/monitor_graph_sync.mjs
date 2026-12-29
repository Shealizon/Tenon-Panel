// Synthetic live snapshots only. Exercise the actual poll, projection, map
// and replay paths with no project, local server or model client.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { chinesePage } from './locale.mjs'
import { homeFixture } from './home_fixture.mjs'
import { revised, parallel } from './monitor_timeline.mjs'
import { sameGraphDuringRefresh } from '../tenon_panel/web/model.js'
import { compareGraph } from './graph_comparison.mjs'

function snapshot(refresh, end = parallel) {
  const data = structuredClone(revised)
  Object.assign(data, {
    id: 'sample',
    created: data.events[0].time,
    state: 'running',
    delivery: null,
    reference_scope: refresh ? 'refresh' : 'snapshot',
    events: data.events.slice(0, end),
    event_count: end,
  })
  if (refresh) delete data.proof_dependencies
  for (const [key, goal] of Object.entries(data.goals)) {
    goal.proof_current = key === 'root' && !refresh
    goal.proof_status = goal.proof_current ? 'proved' : 'pending'
  }
  return data
}

const baseline = snapshot(false, parallel - 2)
const pending = snapshot(true)
assert.ok(sameGraphDuringRefresh(baseline, pending))
assert.ok(!sameGraphDuringRefresh(null, pending))
assert.ok(!sameGraphDuringRefresh(baseline, snapshot(false)))
const tail = { ...pending, events: pending.events.slice(-2), events_truncated: true }
assert.ok(sameGraphDuringRefresh(baseline, tail))
for (const patch of [
  { id: 'other' },
  { revision: 3 },
  { created: 'new' },
  { scope: { ...pending.scope, event_id: 42 } },
  { state: 'paused' },
  { events: tail.events.slice(1) },
  { event_count: 1 },
  { jobs: [{ id: 5, state: 'invalidated' }] },
  { reference_scope: 'limited' },
  { integrity: 'check failed' },
  { proof_dependencies: baseline.proof_dependencies },
])
  assert.ok(!sameGraphDuringRefresh(baseline, { ...pending, ...patch }))
for (const change of [
  { children: ['b', 'a'] },
  { proof: 'other' },
  { header: 'different' },
  { proof_status: 'invalidated' },
]) {
  const changed = snapshot(true)
  Object.assign(changed.goals.root, change)
  assert.ok(!sameGraphDuringRefresh(baseline, changed))
}
const invalid = snapshot(true)
invalid.events.at(-1).kind = 'invalidated'
assert.ok(!sameGraphDuringRefresh(baseline, invalid))
{
  const before = snapshot(false),
    after = snapshot(true)
  before.goals.negation = { refutes: 'a', proof_current: true, proof_status: 'pending' }
  after.goals.negation = { ...before.goals.negation, proof_current: false }
  before.goals.a.proof_status = 'refuted'
  assert.ok(sameGraphDuringRefresh(before, after))
  after.goals.negation.proof_current = true
  assert.ok(!sameGraphDuringRefresh(before, after), 'A partial invalidation is not a blanket refresh')
}

{
  const live = snapshot(false)
  const original = structuredClone(live)
  const compare = (data = live) => compareGraph(data, parallel)
  assert.deepEqual(compare(), {
    eventId: parallel,
    revision: 2,
    current: 3,
    historical: 3,
    referenced: 2,
    extraEdges: 3,
    liveOnly: [],
    historyOnly: [],
    changedEdges: [],
    changedVerdicts: ['root'],
  })
  assert.deepEqual(live, original, 'Comparison must not edit the captured view')
  assert.equal(compareGraph(live, parallel - 1), null)
  for (const patch of [
    { reference_scope: 'limited' },
    { reference_scope: 'refresh' },
    { events_truncated: true },
    { revision: null },
    { historyDeferred: true },
    { integrity: 'incomplete' },
    { events: live.events.slice(1) },
    { event_count: parallel + 1 },
    { events: [live.events[1], ...live.events.slice(1)] },
  ])
    assert.equal(compare({ ...live, ...patch }), null)
  const changed = snapshot(false)
  Object.assign(changed.events[10], {
    kind: 'route',
    data: { goal: 'root', version: 1, children: ['a', 'b'] },
  })
  Object.assign(changed.events[11], { kind: 'route', data: { goal: 'a', version: 1, children: [] } })
  changed.goals.root.children = ['a']
  changed.goals.a.children = ['b']
  assert.deepEqual(compare(changed).changedEdges.sort(), ['a', 'root'])
  assert.equal(compare(changed).current, compare(changed).historical)
  const calls = snapshot(false)
  calls.proof_dependencies.edges.a.push('b')
  assert.equal(compare(calls).extraEdges, 4)
  assert.deepEqual(compare(calls).changedEdges, [])
}

let sample = baseline,
  version = 1,
  unchanged = 0
const errors = []
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  const p = await chinesePage(browser, { reducedMotion: 'reduce', hasTouch: true })
  p.setDefaultTimeout(5000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.clock.install({ time: new Date('2026-01-01T01:02:00Z') })
  await p.clock.pauseAt(new Date('2026-01-01T01:02:10Z'))
  await p.route('**/*', (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname
    if (path === '/api/runs') return route.fulfill({ json: [{ id: sample.id, state: 'running' }] })
    if (path === '/api/runs/sample') {
      const etag = '"' + version + '"'
      if (req.headers()['if-none-match'] === etag) {
        unchanged++
        return route.fulfill({ status: 304, headers: { etag } })
      }
      return route.fulfill({ json: sample, headers: { etag } })
    }
    if (path.startsWith('/api/')) return route.fulfill({ json: { blocks: [] } })
    const file = path === '/' ? 'index.html' : path.slice(1)
    if (!/^[a-z0-9]+\.(html|css|js|svg)$/.test(file)) return route.abort()
    const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' }
    let body = readFileSync(new URL('../tenon_panel/web/' + file, import.meta.url), 'utf8')
    if (file === 'panel.js')
      body +=
        '\nObject.assign(window,{poll,seek,trace:()=>graphLog.read(run),live:()=>[f.nodes.size,explorer.indexFor(f).distribution.accepted]})'
    return route.fulfill({ body, contentType: mime[file.split('.').at(-1)] + '; charset=utf-8' })
  })
  const update = async (data) => {
    sample = data
    version++
    await p.evaluate(() => window.poll())
  }
  const check = async (count, syncing) => {
    assert.deepEqual(errors, [])
    assert.equal(await p.locator('#map [data-map-key]').count(), count)
    assert.equal(await p.locator('#pxSync').isVisible(), syncing)
    assert.equal(await p.locator('#pxBody').evaluate((el) => el.inert), syncing)
    assert.equal(await p.locator('#mapRange').isVisible(), !syncing)
    if (syncing) assert.equal(await p.locator('.claimMeter').count(), 0)
  }
  await p.goto('http://tenon.test/?run=sample&scene=tree&view=map&hideDefs=0')
  await p.locator('[data-map-key=base]').waitFor()
  await check(5, false)
  await p.evaluate(() => {
    window.original = document.querySelector('#map')._diagram
  })
  assert.equal(await p.locator('#pxStrip [data-locate]').count(), 1)
  await update(pending)
  await check(5, true)
  assert.deepEqual(await p.evaluate(() => window.live()), [3, 0])
  assert.equal(await p.locator('#pxStrip [data-locate]').count(), 2)
  await p.setViewportSize({ width: 1120, height: 760 })
  await p.setViewportSize({ width: 1280, height: 720 })
  await update(snapshot(false))
  await check(5, false)
  assert.deepEqual(await p.evaluate(() => window.live()), [5, 3])
  assert.ok(
    await p.evaluate(
      () => window.original.buttons.get('base') === document.querySelector('[data-map-key=base]'),
    ),
  )

  // The trace describes the *response* and the retained drawing separately.
  const incident = await p.evaluate(() => window.trace())
  assert.equal(incident.reason, 'decrease')
  assert.deepEqual(
    incident.samples.map((s) => [s.total, s.references, s.visible, s.held]),
    [
      [5, 2, 5, false],
      [3, 0, 5, true],
      [5, 2, 5, false],
    ],
  )
  assert.equal(incident.samples[0].planSet, incident.samples[2].planSet)
  assert.equal(incident.samples[0].referenceSet, incident.samples[2].referenceSet)
  assert.ok(incident.samples.every((s) => s.accepted + s.pending + s.conditional + s.refuted === s.total))
  assert.doesNotMatch(JSON.stringify(incident), /Example\.|sample"|main#|statement|base"|root"/)
  // Identical ID but old event or revision. Neither can replace a newer paint.
  await update({ ...pending, revision: 1 })
  await check(5, false)
  await update(snapshot(true, parallel - 1))
  await check(5, false)
  assert.deepEqual(
    (await p.evaluate(() => window.trace())).samples.slice(-2).map((s) => s.decision),
    ['old-revision', 'old-event'],
  )
  await update(snapshot(false))
  const compactMeter = async (total, current) => {
    await p.click('.claimMeterButton')
    const tip = p.locator('.claimMeterTip:visible')
    assert.equal(await tip.locator(':scope > *').count(), 4)
    assert.deepEqual(await tip.locator('.claimMeterRow > span').allTextContents(), [
      current ? '已核验' : '标记已证',
      '条件证明',
      '已证伪',
      '未证明',
    ])
    assert.equal(
      (await tip.locator('b').allTextContents()).reduce((n, v) => n + Number(v), 0),
      total,
    )
    assert.equal(await tip.locator('a, button, em, [role=status]').count(), 0)
    assert.doesNotMatch(await tip.innerText(), /%|回放|核对|总数|引用|详情|委托|依赖/)
    const box = await tip.boundingBox()
    assert.ok(box.width < 200 && box.height < 140)
    if (current && process.env.SCREENSHOTS)
      await p.screenshot({ path: process.env.SCREENSHOTS + '/meter.png' })
    await p.keyboard.press('Escape')
    assert.equal(await tip.count(), 0)
  }
  await compactMeter(5, true)
  const originalSize = p.viewportSize()
  await p.setViewportSize({ width: 320, height: 585 })
  await p.tap('.claimMeterButton')
  const smallTip = p.locator('.claimMeterTip:visible')
  await smallTip.waitFor()
  assert.deepEqual(await smallTip.locator('b').allTextContents(), ['3', '0', '0', '2'])
  const bounds = await smallTip.boundingBox()
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 320 && bounds.height < 140)
  assert.ok(
    await smallTip.evaluate(
      (el) => el.clientHeight === el.scrollHeight && getComputedStyle(el).animationName === 'none',
    ),
  )
  if (process.env.SCREENSHOTS) await p.screenshot({ path: process.env.SCREENSHOTS + '/meter-small.png' })
  await p.tap('.claimMeterButton')
  assert.equal(await smallTip.count(), 0)
  await p.setViewportSize(originalSize)
  await p.evaluate((id) => window.seek(id), parallel)
  await check(3, false)
  await compactMeter(3, false)
  await p.evaluate(() => window.seek(null))
  await check(5, false)

  // A loss in a complete response must never inherit old verdicts.
  await update(pending)
  const partial = snapshot(false)
  partial.proof_dependencies.nodes.base.proof_current = false
  partial.goals.root.proof_current = false
  await update(partial)
  await check(4, false)
  assert.deepEqual(await p.evaluate(() => window.live()), [4, 1])
  await update(pending)
  await check(4, true)
  const removed = snapshot(true)
  removed.reference_scope = 'snapshot'
  await update(removed)
  await check(3, false)
  assert.equal(await p.locator('#map [data-verdict=accepted][data-map-key]').count(), 0)
  await update(snapshot(false))
  await update(invalid)
  await check(3, false)
  await update(pending)
  await check(3, false)
  await update(snapshot(false))
  await update(pending)
  await update({ ...pending, reference_scope: 'limited' })
  await check(3, false)
  await update(snapshot(false))
  await update(pending)
  await p.evaluate(() => window.seek(12))
  await check(3, false)
  await p.evaluate(() => window.seek(null))
  await check(3, false)

  // Short read failures with no independent overlay use only the inert
  // background. A changed source or a real failure must still retract it.
  for (const reason of ['receipts', 'operations', 'workspace']) {
    await update(snapshot(false))
    const gap = { ...pending, reference_scope: 'limited', reference_reason: reason, reference_missing: 1 }
    await update(gap)
    await check(5, true)
    assert.deepEqual(await p.evaluate(() => window.live()), [3, 0])
    await update({ ...gap, reference_reason: 'source' })
    await check(3, false)
  }
  // Repeated refreshes cannot extend the deadline. A 304 has no render pass.
  await update(snapshot(false))
  await update(pending)
  await p.clock.fastForward(1600)
  await update(pending)
  await check(5, true)
  await p.evaluate(() => window.poll())
  assert.ok(unchanged > 0)
  await p.clock.fastForward(1500)
  await check(3, false)
  await update(snapshot(false))
  await check(5, false)

  // Unfiltered, auto-dense map. Check node identity and the actual layout,
  // then change an edge without changing the node count.
  const dense = snapshot(false)
  const { nodes, edges } = dense.proof_dependencies
  for (let i = 0; i < 48; i++) {
    const key = 'extra' + i
    nodes[key] = { ...nodes.base, decl: 'Example.' + key, proof: 'main#' + key }
    edges.a.push(key)
  }
  await update(dense)
  await check(53, false)
  assert.equal(await p.locator('#map').getAttribute('data-display'), 'dots')
  await p.evaluate(() => {
    window.original = document.querySelector('#map')._diagram
  })
  await update(pending)
  await check(53, true)
  await update(dense)
  await check(53, false)
  assert.ok(await p.evaluate(() => window.original === document.querySelector('#map')._diagram))
  edges.b.push(edges.a.pop())
  await update(dense)
  await check(53, false)
  assert.ok(await p.evaluate(() => window.original !== document.querySelector('#map')._diagram))
  const changed = snapshot(true)
  changed.goals.root.children.reverse()
  await update(changed)
  await check(3, false)
  await update(dense)
  await update(pending)
  await update({ ...pending, integrity: 'invalid' })
  await check(3, false)

  await update(snapshot(false))
  await p.locator('[data-px=mode][data-k=outline]').evaluate((el) => el.click())
  const rows = () => p.locator('.otRow').count()
  const count = await rows()
  assert.ok(count > 0)
  await update(pending)
  assert.ok(await p.locator('#pxSync').isVisible())
  assert.equal(await rows(), count)
  await update(snapshot(false))
  assert.ok(await p.locator('#pxSync').isHidden())
  assert.equal(await rows(), count)
  const limited = {
    ...snapshot(false),
    reference_scope: 'limited',
    reference_reason: 'workspace',
    reference_missing: 1,
  }
  await update(limited)
  assert.deepEqual(await p.evaluate(() => window.live()), [3, 1])
  await update({ ...limited, reference_partial: true })
  assert.deepEqual(await p.evaluate(() => window.live()), [5, 3])
  await update({ ...limited, reference_partial: true, integrity: 'changed' })
  assert.equal((await p.evaluate(() => window.live()))[0], 3)
  await update(snapshot(false))
  assert.ok((await p.evaluate(() => window.trace())).samples.length <= 9)
  await p.clock.fastForward(16 * 60 * 1000)
  assert.equal(await p.evaluate(() => window.trace()), null)
  assert.deepEqual(errors, [])
  console.log('Live graph continuity, evidence boundaries, replay and deadline passed')
  let active = snapshot(false, parallel - 2)
  let rowVersion = 0
  const page = await chinesePage(browser, { viewport: { width: 1240, height: 800 }, reducedMotion: 'reduce' })
  const fixture = await homeFixture(page, {
    capabilities: { feedbackImages: true },
    api(path, data) {
      if (path === '/api/runs') return [{ id: 'sample', state: 'running' }]
      if (path === '/api/runs/sample') {
        rowVersion++
        return active
      }
    },
  })
  await page.goto('http://tenon.test/?run=sample&scene=tree&view=map&hideDefs=0')
  await page.locator('[data-map-key=base]').waitFor()
  active = { ...pending, reference_reason: 'ledger_changed' }
  await page.locator('#pxSync').waitFor()
  active = snapshot(false)
  await page.locator('#pxSync').waitFor({ state: 'hidden' })
  assert.ok(rowVersion >= 3)
  await page.locator('#myFeedback').dblclick()
  await page.locator('.fbSavedOpen').click()
  await page.locator('.fbPicture canvas').waitFor()
  assert.equal(await page.locator('.fbPicture canvas').evaluate((c) => c.width), 1240)
  if (process.env.SCREENSHOTS) await page.screenshot({ path: process.env.SCREENSHOTS + '/graph-capture.png' })
  await page.click('.fbEvidence summary')
  const field = async (name) => JSON.parse(await page.locator('[data-field=' + name + '] ~ code').innerText())
  const saved = await field('graph')
  assert.equal(saved.reason, 'decrease')
  assert.ok(
    saved.samples.some((s) => s.held && s.visible === 5 && s.total === 3 && s.reason === 'ledger_changed'),
  )
  assert.ok(saved.samples.at(-1).total === 5)
  assert.equal((await field('page')).view, 'map')
  assert.equal((await field('run')).event, parallel)
  assert.doesNotMatch(JSON.stringify(saved), /Example\.|sample"|main#|statement|base"|root"/)
  await page.locator('[data-field=graph]').uncheck()
  assert.ok(!fixture.requests.some((r) => r.path.startsWith('/api/me/feedback') && r.data))
  await page.click('[data-fb-back]')
  await page.locator('#feedbackPage').waitFor({ state: 'hidden' })
  assert.equal(await page.locator('#map [data-map-key]').count(), 5)
  assert.deepEqual(fixture.errors, [])
  console.log('Graph anomaly preview, opt-out and return to live view passed')
} finally {
  await browser.close()
}
