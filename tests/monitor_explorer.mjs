import { chinesePage } from './locale.mjs'
import { revised } from './monitor_timeline.mjs'
// Browser regression for the proof explorer. All assets and events are local fixtures.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'

// Two targets share an estimate. Within the first target there are two routes
// to that estimate, one of them longer than the global shortest path.
const goal = (name, children = [], via = '') => ({
  short_name: name,
  statement: name + '的完整陈述。',
  children,
  via,
})
const goals = {
  paper: { ...goal('委托', ['main', 'second']), kind: 'group' },
  main: goal('严格唯一性', ['left', 'right', 'done'], '合并左右两端估计。'),
  second: goal('临界情形', ['shared', 'extra']),
  left: goal('左端估计', ['bridge'], '先检验积分恒等式。'),
  right: goal('右端估计', ['shared', 'other'], '使用新界。'),
  bridge: goal('积分恒等式', ['shared']),
  shared: { ...goal('共用估计'), decl: 'Demo.sharedEstimate', declared_event: 3 },
  done: goal('初始界'),
  extra: goal('临界参数'),
  other: goal('新界'),
  retired: goal('旧界'),
}
const sample = {
  id: 'demo',
  state: 'running',
  owner: 'llm',
  goal: 'paper',
  goals,
  statement: '两项委托',
  input: { kind: 'problem', text: '两项委托' },
  max_agents: 4,
  events: [],
  jobs: [],
  agents: [],
  decisions: [],
  scope: {
    event_id: 3,
    items: goals.paper.children.map((key) => ({ goal: key, statement: goals[key].statement })),
  },
}
function record(kind, data = {}, agent = null) {
  const id = sample.events.length + 1
  sample.events.push({ id, kind, agent, data, time: new Date(Date.UTC(2026, 1, 1, 1, 0, id)).toISOString() })
  sample.event_count = id
  return id
}
const assignments = new Map()
function job(kind, key, extra = {}) {
  // Give each active assignment a stable number. Unnumbered receipts are history only.
  if (!assignments.has(key) || kind === 'assigned') assignments.set(key, sample.events.length + 1)
  return record(
    kind,
    { role: 'prover', goal: key, task: key, job: assignments.get(key), task_id: 'prove:' + key, ...extra },
    'prover:' + key,
  )
}
record('start')
record('state', { state: 'running' })
record('commission', {}, 'owner')
for (const key of ['main', 'second', 'left', 'bridge'])
  record('split', { goal: key, children: goals[key].children })
const initial = { goal: 'right', version: 1, children: ['shared', 'retired'], via: '使用旧界。' }
const before = record('route', initial)
const after = record('route', {
  goal: 'right',
  version: 2,
  previous: initial.children,
  children: goals.right.children,
  removed: ['retired'],
  via: goals.right.via,
  reason: '更换一步估计。',
})
goals.right.routes = [initial]
for (const k of ['done', 'extra']) job('accepted', k)
job('conditional', 'main', { premises: ['left', 'right'] })
job('conditional', 'left', { premises: ['bridge'] })
job('conditional', 'right', { premises: ['shared', 'other'] })
job('assigned', 'other')
job('task_queued', 'other')
job('assigned', 'shared')
job('model_request', 'shared')

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  const page = await chinesePage(browser, { viewport: { width: 1320, height: 860 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.route('**/*', (route) => {
    const path = new URL(route.request().url()).pathname
    const json = (data) => route.fulfill({ json: data })
    if (path === '/api/runs') return json([sample])
    if (path === '/api/runs/demo') return json(sample)
    if (path === '/api/runs/demo/library') return json({ blocks: [] })
    if (path.includes('/definitions/')) return json({ roots: [], nodes: {} })
    const file = path === '/' ? 'index.html' : path.slice(1)
    if (!/^[a-z0-9_]+\.(html|css|js|svg)$/.test(file)) return route.abort()
    const mime = { html: 'text/html', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml' }
    return route.fulfill({
      body: readFileSync(new URL('../tenon_panel/web/' + file, import.meta.url)),
      contentType: mime[file.split('.').at(-1)] + '; charset=utf-8',
    })
  })
  const url = 'http://tenon.test/?run=demo&scene=tree'
  const param = (k) => new URL(page.url()).searchParams.get(k)
  const $ = (sel) => page.locator(sel)
  const action = (name, key) => $('[data-px="' + name + '"]' + (key ? '[data-k="' + key + '"]' : ''))
  const click = (name, key) => action(name, key).click()
  const mapNode = (key) => $('#map [data-map-key="' + key + '"]')
  const dot = (key) => $('.proofTopoDot[data-map-key="' + key + '"]')
  const row = (key) => $('.otRow[data-anchor="' + key + '"]')
  const toggle = (dir) => $('#pxRanges [data-toggle="' + dir + '"]')
  const depth = (dir) => $('#pxRanges [data-depth="' + dir + '"]')
  const ruler = $('#rangePopup [role=slider]')
  const menu = $('#rangePopup')
  const detail = (key) => $('#sheet.node .goalText [data-quote-claim="' + key + '"]').waitFor()
  const previewNode = async (key, anchor = key) => {
    await mapNode(key).click()
    assert.equal(await $('#sheet').isVisible(), false)
    assert.equal(await $('#claims').getAttribute('aria-expanded'), 'false')
    assert.equal(await $('#pxRanges').isVisible(), true)
    assert.equal(param('node'), null)
    assert.equal(param('focus'), anchor)
    assert.equal(await mapNode(anchor).getAttribute('aria-current'), 'true')
    if (key !== anchor) assert.equal(await mapNode(key).getAttribute('aria-pressed'), 'true')
  }
  const close = async () => {
    await $('#close').click()
    await $('#sheet').waitFor({ state: 'hidden' })
  }
  const transform = () => $('#map').evaluate((el) => el.style.transform)
  const nodes = () => $('#map [data-map-key]').evaluateAll((els) => els.map((e) => e.dataset.mapKey).sort())
  const focus = async (key, down, up) => {
    assert.deepEqual(['focus', 'down', 'up'].map(param), [key, down, up])
    assert.equal(await toggle('down').getAttribute('aria-pressed'), String(!!down))
    assert.equal(await toggle('up').getAttribute('aria-pressed'), String(!!up))
  }
  const bounded = (el) =>
    el.evaluate((el) => {
      const rect = el.getBoundingClientRect()
      return (
        rect.left >= 0 &&
        rect.right <= innerWidth + 1 &&
        rect.top >= 0 &&
        rect.bottom <= innerHeight + 1 &&
        el.scrollWidth <= el.clientWidth + 1
      )
    })
  const keys = (sel) => $(sel).evaluateAll((els) => els.map((el) => el.dataset.pxGo))
  await page.goto(url)
  // Nine readable cards still fit on this screen. The decision is geometric.
  await $('#explorer[data-mode=map] #map[data-display=cards]').waitFor()
  assert.equal(await $('#map .branch[data-map-key]').count(), 9)
  assert.ok(Number(await $('#viewport').getAttribute('data-coverage')) >= 0.8)
  await page.setViewportSize({ width: 375, height: 740 })
  await $('#map[data-display=dots]').waitFor()
  assert.ok(Number(await $('#viewport').getAttribute('data-coverage')) < 0.8)
  assert.equal(await $('#map .proofTopoDot').count(), 9)
  await page.setViewportSize({ width: 1320, height: 860 })
  await $('#map[data-display=cards]').waitFor()
  const meter = $('.claimMeterButton')
  await $('.claimMeterPart[data-meter=conditional]').hover()
  assert.equal(await $('.claimMeterRow[data-count=conditional] b').innerText(), '3')
  assert.ok(await $('.claimMeterPart[data-meter=conditional]').evaluate((el) => el.classList.contains('lit')))
  await meter.hover({ position: { x: 2, y: 8 } })
  assert.equal(await $('.claimMeterRow[data-count=total]').count(), 0)
  await meter.click()
  assert.deepEqual(await $('.claimMeterRow:visible b').allTextContents(), ['2', '3', '0', '4'])
  assert.equal(await $('.claimMeterTip :is(button,a,em)').count(), 0)
  assert.equal(await $('.claimMeterTip:visible').evaluate((el) => el.scrollHeight === el.clientHeight), true)
  await page.keyboard.press('Escape')
  assert.equal(await $('.claimMeterTip').isVisible(), false)
  assert.deepEqual(await action('mode').allTextContents(), ['证明图', '证明树'])
  assert.equal(await $('#pxRanges').isVisible(), false)
  assert.equal(await $('#map [aria-current]').count(), 0)
  // The implicit root has not been picked. A click selects it, and another
  // card can be selected without opening the inspector or shifting the view.
  await previewNode('main')
  await previewNode('left')
  await $('[data-action=plus]').click()
  await $('#viewport').press('ArrowLeft')
  const cardCamera = await transform()
  await page.waitForTimeout(650) // Deliberately beyond a double-click interval.
  await mapNode('left').click()
  await detail('left')
  assert.equal(await $('#claims').getAttribute('aria-expanded'), 'true')
  assert.equal(await $('#back').isVisible(), true)
  await $('#viewport').click({ position: { x: 3, y: 3 } })
  await detail('left')
  assert.equal(param('node'), 'left')
  assert.equal(await mapNode('left').getAttribute('aria-current'), 'true')
  await close()
  await page.waitForFunction((saved) => document.querySelector('#map').style.transform === saved, cardCamera)
  assert.equal(await mapNode('left').getAttribute('aria-current'), 'true')
  await mapNode('left').click()
  await detail('left')
  await $('#back').click()
  await $('#sheet.claims #claimResults [data-node=left]').waitFor()
  assert.equal(await $('#claims').getAttribute('aria-expanded'), 'true')
  await page.goto(url)
  await click('mode', 'outline')
  assert.deepEqual(await keys('.otRoot .otName'), ['main', 'second'])
  assert.deepEqual(await keys('.otRow[data-level="1"] .otName'), ['left', 'right', 'done', 'shared', 'extra'])
  await row('left').locator('.otToggle').click()
  await row('bridge').locator('.otToggle').click()
  await row('right').locator('.otToggle').click()
  assert.equal(await row('shared').count(), 3)
  assert.equal(await row('shared').locator('.otShared').count(), 2)
  await row('left').locator('.otName').hover()
  const upper = $('.otEdge[data-from=main][data-to=left]')
  const lower = $('.otEdge[data-from=left][data-to=bridge]')
  assert.equal(await upper.getAttribute('data-rel'), 'up')
  assert.equal(await lower.getAttribute('data-rel'), 'down')
  await upper.hover()
  assert.deepEqual(
    (await $('.otRow[data-rel]').evaluateAll((rows) => rows.map((r) => r.dataset.anchor))).sort(),
    ['left', 'main'],
  )
  await $('.otName[data-path="main/left/bridge/shared"]').click()
  await detail('shared')
  assert.equal(param('via'), 'main/left/bridge/shared')
  assert.equal(await $('.otRow.isCurrent').getAttribute('data-anchor'), 'shared')
  assert.equal(await toggle('down').isDisabled(), true)
  assert.equal(await toggle('up').isEnabled(), true)
  await click('back')
  assert.equal(await row('left').locator('.otToggle').getAttribute('aria-expanded'), 'true')
  assert.equal(await $('#pxRanges').isVisible(), false)
  await click('next')
  await detail('shared')
  await $('.otName[data-path="second/shared"]').click()
  assert.equal(param('via'), 'second/shared')
  await page.reload()
  await detail('shared')
  assert.equal(await $('.otRow.isCurrent .otName').getAttribute('data-path'), 'second/shared')
  await row('left').locator('.otName').click()
  await detail('left')
  assert.match(await $('#sheetBody .goalText').innerText(), /左端估计的完整陈述/)
  assert.match(await $('#sheetBody .planView').innerText(), /先检验.*积分恒等式/s)
  await toggle('down').click()
  await toggle('up').click()
  const field = menu.locator('input')
  const hint = menu.locator('.rangeCount')
  const rejectDepth = async (raw, max, method = 'blur') => {
    const before = await menu.boundingBox()
    const previous = await field.inputValue()
    const location = page.url()
    await field.fill(raw)
    if (method === 'blur') await $('#rangeTitle').click()
    else await field.press('Enter')
    assert.equal(await field.inputValue(), previous)
    assert.equal(await hint.textContent(), `请输入 0 至 ${max} 的整数或 ∞`)
    assert.equal(page.url(), location)
    assert.deepEqual(await menu.boundingBox(), before)
    assert.ok(await bounded(menu))
  }
  await depth('up').click()
  await rejectDepth('-1', 1)
  await rejectDepth('99', 1)
  await field.fill('0')
  assert.match(await hint.innerText(), /可见/)
  await field.press('Escape')
  assert.equal(param('up'), '1')
  assert.deepEqual(await keys('.otSection[data-direction=up] .otName'), ['main'])
  assert.deepEqual(await keys('.otSection[data-direction=down] .otName'), ['bridge'])
  assert.deepEqual(await keys('.otFocus .otName'), ['left'])
  // The scope and its route belong to the pin, not the open inspector.
  await row('main').locator('.otName').click()
  await detail('main')
  await focus('left', '1', '1')
  assert.deepEqual(await keys('.otFocus .otName'), ['left'])
  await $('.proofOutline').click({ position: { x: 16, y: 14 } })
  await detail('main')
  assert.equal(param('node'), 'main')
  assert.deepEqual(await keys('.otRow.isReading .otName'), ['main'])
  await focus('left', '1', '1')
  await $('.rangeCode').click()
  await detail('left')
  await click('mode', 'map')
  await detail('left')
  assert.deepEqual(await nodes(), ['bridge', 'left', 'main'])
  assert.equal(param('up'), '1')
  assert.equal(param('down'), '1')

  // Continuous drag previews both directions. A drag commits once, and zero
  // switches off only its own direction without overwriting the last depth.
  await depth('down').click()
  await menu.waitFor()
  const bounds = await menu.boundingBox()
  const line = await $('.rangeLine').boundingBox()
  const slide = (t) => page.mouse.move(line.x + t * line.width, line.y + line.height / 2, { steps: 4 })
  await slide(0.5)
  await page.mouse.down()
  await slide(1)
  await mapNode('shared').waitFor()
  assert.equal(param('down'), '1')
  assert.equal(await toggle('down').locator('b').innerText(), '2 层')
  await slide(0)
  await mapNode('bridge').waitFor({ state: 'detached' })
  assert.deepEqual(await nodes(), ['left', 'main'])
  assert.equal(await toggle('down').getAttribute('aria-pressed'), 'false')
  assert.equal(await toggle('down').locator('b').innerText(), '关闭')
  await slide(1)
  await page.mouse.up()
  await page.waitForURL((url) => url.searchParams.get('down') === '2')
  assert.deepEqual(await menu.boundingBox(), bounds)
  await click('back')
  assert.equal(param('down'), '1')
  assert.equal(param('up'), '1')
  await click('next')
  assert.equal(param('down'), '2')
  await depth('down').click()
  await slide(1)
  await page.mouse.down()
  await slide(0)
  await mapNode('bridge').waitFor({ state: 'detached' })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  assert.deepEqual(await nodes(), ['bridge', 'left', 'main', 'shared'])
  assert.equal(await menu.isVisible(), false)
  await depth('down').click()
  await slide(1)
  await page.mouse.down()
  await slide(0)
  await page.mouse.up()
  await page.waitForURL((url) => !url.searchParams.has('down'))
  assert.equal(param('up'), '1')
  assert.equal(await toggle('down').locator('b').innerText(), '关闭')
  await ruler.press('ArrowRight')
  assert.equal(param('down'), '1')
  await rejectDepth('1.5', 2, 'enter')
  await rejectDepth('99', 2)
  assert.equal(param('down'), '1')
  await field.fill('２')
  await field.press('Enter')
  assert.equal(param('down'), '2')
  await field.fill('∞')
  await field.press('Enter')
  assert.equal(param('down'), 'all')
  await rejectDepth('-1', 2)
  await menu.locator('[data-range=minus]').click()
  assert.equal(param('down'), '2')
  await menu.locator('[data-range=plus]').click()
  assert.equal(param('down'), 'all')
  await menu.locator('[data-range=minus]').click()
  assert.equal(param('down'), '2')
  await page.keyboard.press('Escape')
  await mapNode('bridge').click()
  await detail('bridge')
  await focus('left', '2', '1')
  assert.equal(param('via'), 'main/left')
  assert.equal(param('node'), 'bridge')
  const pinned = ['bridge', 'left', 'main', 'shared']
  assert.deepEqual(await nodes(), pinned)
  await click('back')
  await detail('left')
  await focus('left', '2', '1')
  await click('next')
  await detail('bridge')
  await page.reload()
  await detail('bridge')
  await focus('left', '2', '1')
  assert.equal(param('node'), 'bridge')
  assert.equal(param('via'), 'main/left')
  assert.deepEqual(await nodes(), pinned)
  await click('mode', 'outline')
  await detail('bridge')
  assert.deepEqual(await keys('.otFocus .otName'), ['left'])
  assert.deepEqual(await keys('.otRow.isReading .otName'), ['bridge'])
  await click('mode', 'map')
  assert.equal(await mapNode('left').getAttribute('aria-current'), 'true')
  assert.equal(await mapNode('bridge').getAttribute('aria-pressed'), 'true')
  await $('#viewport').click({ position: { x: 3, y: 3 } })
  await detail('bridge')
  assert.equal(param('node'), 'bridge')
  assert.equal(await mapNode('bridge').getAttribute('aria-pressed'), 'true')
  await focus('left', '2', '1')
  await page.keyboard.press('Escape')
  assert.equal(await $('#sheet').isVisible(), false)
  assert.equal(param('node'), null)
  await $('#viewport').click({ position: { x: 3, y: 3 } })
  assert.equal(await $('#map [aria-pressed=true]').count(), 0)
  await page.keyboard.press('Escape')
  await focus('left', '2', '1')
  assert.deepEqual(await nodes(), pinned)
  // Temporary selection is independent of the range anchor.
  await previewNode('bridge', 'left')
  await focus('left', '2', '1')
  await mapNode('bridge').click()
  await detail('bridge')
  await close()
  assert.equal(await mapNode('bridge').getAttribute('aria-pressed'), 'true')
  await $('#viewport').click({ position: { x: 3, y: 3 } })
  assert.equal(await $('#map [aria-pressed=true]').count(), 0)
  assert.deepEqual(await nodes(), pinned)
  await focus('left', '2', '1')
  await $('.rangeCode').click()
  await detail('left')
  await page.keyboard.press('Escape')
  await focus('left', '2', '1')
  assert.deepEqual(await nodes(), pinned)
  await $('[data-range=clear]').click()
  assert.equal((await nodes()).length, 9)
  await previewNode('bridge')
  await mapNode('bridge').click()
  await detail('bridge')
  await focus('bridge', null, null)
  assert.equal(await toggle('down').locator('b').innerText(), '2 层')
  await toggle('down').click()
  assert.deepEqual(await nodes(), ['bridge', 'shared'])
  assert.equal(await toggle('down').locator('b').innerText(), '1 层')
  await page.reload()
  await detail('bridge')
  assert.deepEqual(await nodes(), ['bridge', 'shared'])
  await toggle('down').click()
  assert.equal(await toggle('down').locator('b').innerText(), '2 层')
  await $('[data-range=clear]').click()
  assert.equal(await $('#sheet').isVisible(), false)
  assert.equal(await $('#pxRanges').isVisible(), false)
  assert.equal((await nodes()).length, 9)
  assert.equal(param('highlight'), '0')

  // The graph and outline read the same scope. Verification uses the original
  // candidate premises even while the graph hides deeper dependency layers.
  await page.goto(url + '&view=trace&focus=main&premise=shared&via=main')
  await detail('main')
  await $('.nodeTrace[open]').waitFor()
  assert.match(await $('.nodeTrace summary').innerText(), /所有未证明叶子依赖/)
  assert.equal(await $('.traceLeaf').count(), 2)
  assert.equal(await $('.pxPath').count(), 2)
  await depth('down').click()
  await ruler.press('ArrowRight')
  await page.keyboard.press('Escape')
  assert.deepEqual(await nodes(), ['done', 'left', 'main', 'right'])
  assert.equal(await $('.pxPath').count(), 2)
  await $('.traceLeaf[data-leaf=other]').click()
  assert.equal(await $('.pxPath').count(), 1)
  await $('.traceLeaf[data-leaf=shared]').click()
  await $('.pxPath [data-node=bridge]').click()
  await detail('bridge')
  await focus('main', '1', null)
  assert.deepEqual(await nodes(), ['done', 'left', 'main', 'right'])

  // Search uses both display references and Lean names. Back restores the query.
  await page.keyboard.press('/')
  const input = $('#proofQuery')
  await $('#sheet.claims').waitFor()
  assert.equal(await $('#claims').getAttribute('aria-expanded'), 'true')
  assert.equal(await $('#claimCount').innerText(), '9 项')
  await $('#claimShared').click()
  assert.equal(await $('#claimCount').innerText(), '1 项')
  await $('#claimShared').click()
  await $('[data-claim-tab=accepted]').click()
  assert.equal(await $('#claimResults [data-node=done]').count(), 1)
  await $('[data-claim-tab=all]').click()
  await input.fill('没有此命题')
  assert.equal(await $('#claimResults [data-node]').count(), 0)
  await input.fill('Demo.sharedEstimate')
  assert.equal(await $('#claimResults [data-node=shared] mark').first().innerText(), 'Demo.sharedEstimate')
  const serial = await $('#claimResults .serial').innerText()
  await input.press('Enter')
  await detail('shared')
  await focus('main', '1', null)
  await $('#back').click()
  assert.equal(await input.inputValue(), 'Demo.sharedEstimate')
  await page.goForward()
  await detail('shared')
  await page.goBack()
  await input.waitFor()
  await input.fill(serial)
  assert.equal(await $('#claimResults [data-node]').first().getAttribute('data-node'), 'shared')
  await input.press('ArrowDown')
  assert.equal(await $('#claimResults .queryActive').count(), 1)
  await input.press('Escape')
  await detail('bridge')
  await $('#claims').click()
  assert.equal(await input.inputValue(), serial)
  await close()

  // Dots use the same two-step selection as cards. A hover is not a pick.
  await page.goto(url)
  await $('#mapDensity').click()
  assert.equal(await $('.proofTopoDot').count(), 9)
  await dot('shared').hover()
  assert.equal(await $('#map [data-over]').getAttribute('data-map-key'), 'shared')
  assert.equal(await $('#map .caller').count(), 3)
  await $('#mapHint').waitFor()
  assert.match(await $('#mapHint').innerText(), /共用估计/)
  await previewNode('shared')
  await dot('shared').click()
  await detail('shared')
  assert.equal(await $('#map [data-over]').count(), 0)
  assert.equal(param('view'), 'map')
  assert.equal(param('focus'), 'shared')
  await $('#mapDensity').hover()
  assert.equal(await $('#map .caller').count(), 3)
  assert.equal((await $('.mapCallers:not(.mapIndirect)').getAttribute('d')).split('M').length - 1, 3)
  await dot('right').hover()
  assert.equal(await $('#map .caller').count(), 1)
  assert.equal(await $('#map .need').count(), 2)
  assert.equal(await dot('right').getAttribute('data-verdict'), 'conditional')
  await close()
  await $('#mapDensity').hover()
  assert.equal(await $('#map .caller').count(), 3)
  // A completed pan must not suppress subsequent previews.
  const viewport = await $('#viewport').boundingBox()
  await page.mouse.move(viewport.x + 10, viewport.y + 10)
  await page.mouse.down()
  await page.mouse.move(viewport.x + 22, viewport.y + 30, { steps: 4 })
  await page.mouse.up()
  assert.equal(await dot('shared').getAttribute('aria-current'), 'true')
  const afterPan = await transform()
  await page.mouse.click(viewport.x + 4, viewport.y + 4)
  assert.equal(await $('#map [aria-current],#map .near,#map .caller').count(), 0)
  assert.equal(await $('.mapCallers:not(.mapIndirect)').getAttribute('d'), '')
  assert.equal(await transform(), afterPan)
  assert.equal(param('highlight'), '0')
  await previewNode('shared')
  await dot('shared').click()
  await page.keyboard.press('/')
  await page.keyboard.press('Escape')
  assert.equal(await dot('shared').getAttribute('aria-current'), 'true')
  await close()
  await page.keyboard.press('Escape')
  assert.equal(await $('#map [aria-current],#map .near').count(), 0)
  await click('back')
  assert.equal(param('focus'), 'shared')
  await click('next')
  assert.equal(await $('#map [aria-current]').count(), 0)
  await dot('second').hover()
  await $('#mapHint').waitFor()
  assert.match(await $('#mapHint').innerText(), /临界情形/)
  assert.equal(await $('#map .need').count(), 2)
  await previewNode('second')
  await dot('second').click()
  await detail('second')
  await $('#sheetBody .relations [data-node=shared]').click()
  assert.equal(param('via'), 'second/shared')
  await page.reload()
  await detail('shared')
  assert.equal(param('via'), 'second/shared')
  assert.equal(await $('#claims').getAttribute('aria-expanded'), 'true')
  await $('#back').click()
  await $('#sheet.claims #proofQuery').waitFor()

  // A live result must not move the reader. Following activity is opt-in.
  await page.goto(url + '&view=trace&focus=main')
  await $('.nodeTrace[open]').waitFor()
  await click('activity')
  await meter.click()
  assert.equal(await $('#pxPopover').isVisible(), false)
  assert.equal(await meter.getAttribute('aria-expanded'), 'true')
  job('accepted', 'other')
  await action('changes').waitFor()
  assert.deepEqual(await $('.claimMeterRow:visible b').allTextContents(), ['3', '3', '0', '3'])
  await page.keyboard.press('Escape')
  assert.equal(await $('.nodeTrace[open] .traceLeaf').count(), 1)
  assert.equal(await $('.traceLeaf').getAttribute('data-leaf'), 'shared')
  await close()
  await click('activity')
  await click('follow')
  await $('#map [data-map-key=shared][aria-current]').waitFor()
  job('model_result', 'shared', { success: true })
  job('accepted', 'shared')
  job('assigned', 'bridge')
  job('model_request', 'bridge')
  await $('#map [data-map-key=bridge][aria-current]').waitFor()
  assert.equal(param('focus'), 'bridge')
  await click('mode', 'outline')
  assert.equal(param('focus'), 'bridge')
  await page.setViewportSize({ width: 375, height: 740 })
  await row('second').locator('.otName').click()
  await detail('second')
  assert.equal(param('focus'), 'second')
  assert.ok(await bounded($('#explorer')))
  assert.ok(await bounded($('#pxRanges')))
  await page.setViewportSize({ width: 1320, height: 860 })

  // A checkpoint is active work, with the previous verdict still in force.
  job('applying', 'right', { checkpoint: 'batch' })
  await page.goto(url + '&view=map&focus=right&via=main/right')
  await $('#map').waitFor()
  if ((await $('#map').getAttribute('data-display')) === 'cards') await $('#mapDensity').click()
  await dot('right').hover()
  await $('#mapHint').waitFor()
  assert.equal(await dot('right').getAttribute('data-verdict'), 'conditional')
  assert.match(await $('#mapHint .mapSelected').innerText(), /条件通过 正式核验中/)
  assert.match(await $('[data-locate=right]').getAttribute('aria-label'), /条件通过 正式核验中/)
  await $('.claimMeterPart[data-meter=conditional]').hover()
  assert.equal(await $('.claimMeterRow[data-count=conditional] b').innerText(), '3')
  assert.ok(await $('.claimMeterPart[data-meter=conditional]').evaluate((el) => el.classList.contains('lit')))
  await dot('right').click()
  await detail('right')
  assert.match(await $('#sheet').innerText(), /正式核验中|正在核验完整证明/)

  // Old links and replay open details in the map. The retired premise only
  // remains in the former route after the edit.
  await page.goto(url + '&event=' + before + '&view=local&focus=right&via=main/right')
  await detail('right')
  await $('#explorer[data-mode=map]').waitFor()
  assert.equal(await mapNode('retired').count(), 1)
  assert.equal(await mapNode('other').count(), 0)
  await $('[data-action=next]').click()
  assert.equal(param('event'), String(after))
  assert.equal(await mapNode('retired').count(), 0)
  assert.equal(await mapNode('other').count(), 1)
  await $('.priorPlans summary').click()
  assert.equal(await $('.priorPlans .references [data-node=retired]').count(), 1)
  await $('[data-action=play]').click()
  await detail('right')
  assert.equal(await $('[data-action=play]').getAttribute('aria-label'), '暂停回放')

  // The shelf follows the replay cursor, never a future dependency.
  await page.goto(url + '&event=' + before + '&panel=claims')
  await input.waitFor()
  assert.equal(await $('#claimResults [data-node=retired]').count(), 1)
  assert.equal(await $('#claimResults [data-node=other]').count(), 0)
  await $('[data-action=next]').click()
  assert.equal(await $('#claimResults [data-node=retired]').count(), 0)
  assert.equal(await $('#claimResults [data-node=other]').count(), 1)

  // Default motion in a large graph. Even the first frame of a live update
  // must preserve a peer, the background mesh, focus and pan/zoom.
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  for (let i = 0; i < 625; i++) {
    goals['leaf' + i] = goal('引理 ' + i)
    goals.extra.children.push('leaf' + i)
  }
  record('split', { goal: 'extra', children: goals.extra.children })
  await page.goto(url)
  // At default zoom the outermost points of the wide row must fill the
  // available width symmetrically, including after a divider resize.
  const fittedOverview = () =>
    page.waitForFunction(() => {
      const area = document.querySelector('#viewport').getBoundingClientRect()
      const dots = document.querySelectorAll('#map .proofTopoDot')
      if (dots.length !== 634) return false
      let left = Infinity,
        right = Infinity
      for (const dot of dots) {
        const r = dot.getBoundingClientRect()
        left = Math.min(left, r.left - area.left)
        right = Math.min(right, area.right - r.right)
      }
      return Math.min(left, right) >= -1 && Math.max(left, right) < 24 && Math.abs(left - right) < 2
    })
  await dot('shared').hover()
  assert.ok(
    await $('#map').evaluate((m) => m.getAnimations({ subtree: true }).length < 32),
    'Hover should not animate the hundreds of unrelated nodes',
  )
  await previewNode('shared')
  await dot('shared').click()
  await detail('shared')
  await fittedOverview()
  const grip = await $('#splitter').boundingBox()
  const gx = grip.x + grip.width / 2,
    gy = grip.y + grip.height / 2
  await page.mouse.move(gx, gy)
  await page.mouse.down()
  await page.mouse.move(gx - 96, gy, { steps: 6 })
  await page.mouse.up()
  await fittedOverview()
  assert.equal(await $('#map').evaluate((m) => m.style.scale), '')
  const paneWidth = (await $('#viewport').boundingBox()).width
  await $('#splitter').press('Shift+ArrowLeft')
  assert.ok((await $('#viewport').boundingBox()).width < paneWidth)
  await fittedOverview()
  await close()
  await fittedOverview()
  await $('[data-action=plus]').click()
  await page.mouse.move(4, 4)
  await page.waitForTimeout(250)
  assert.equal(await $('.proofTopoDot').count(), 634)
  const magnified = await transform()
  await page.evaluate(() => {
    const map = document.querySelector('#map')
    const mesh = map.querySelector('.mapMesh'),
      peer = map.querySelector('[data-map-key="leaf1"] span')
    window.liveNodes = [...map.querySelectorAll('[data-map-key]'), mesh]
    window.liveFrames = new Set()
    window.capture = () => {
      liveFrames.add(
        [
          getComputedStyle(peer).backgroundColor,
          getComputedStyle(mesh).opacity,
          map.querySelector('.mapCallers').getAttribute('d'),
          map.style.transform,
        ].join('|'),
      )
      window.frame = requestAnimationFrame(capture)
    }
    capture()
  })
  job('assigned', 'leaf0')
  job('model_request', 'leaf0')
  await $('.proofTopoDot.hot[data-map-key=leaf0]').waitFor()
  await page.waitForTimeout(250)
  assert.deepEqual(
    await page.evaluate(() => {
      cancelAnimationFrame(frame)
      return [liveNodes.every((el) => el.isConnected), liveFrames.size]
    }),
    [true, 1],
  )
  assert.equal(await dot('shared').getAttribute('aria-current'), 'true')
  assert.equal(await transform(), magnified)
  await page.keyboard.press('Escape')
  job('model_result', 'leaf0', { success: true })
  job('accepted', 'leaf0')
  await $('[data-map-key=leaf0][data-verdict=accepted]').waitFor()
  assert.equal(await $('#map.tracing,#map [aria-current],#map .near').count(), 0)
  assert.equal(await transform(), magnified)
  await page.setViewportSize({ width: 320, height: 720 })
  await $('#claims').click()
  await input.waitFor()
  assert.ok(await $('#sheet .pmFilters').evaluate((e) => e.scrollWidth <= e.clientWidth))
  assert.equal(await $('#claimResults [data-node]').count(), 50)
  await $('[data-more-claims]').click()
  assert.equal(await $('#claimResults [data-node]').count(), 100)
  const book = $('#claimResults [data-node]').nth(62)
  await book.scrollIntoViewIfNeeded()
  const listTop = await $('#sheetBody').evaluate((e) => e.scrollTop)
  await book.click()
  await $('#back').click()
  await input.waitFor()
  assert.equal(await $('#sheetBody').evaluate((e) => e.scrollTop), listTop)
  await close()
  await page.reload()
  await $('#map').waitFor()
  await previewNode('shared')
  await dot('shared').click()
  await detail('shared')
  assert.ok(await bounded($('#pxRanges')))
  // The mobile reader covers the map. Dismiss before editing the range.
  await close()
  await depth('up').click()
  await menu.waitFor()
  assert.ok(await bounded(menu))
  await page.keyboard.press('Escape')
  await dot('shared').click()
  await detail('shared')
  await page.setViewportSize({ width: 320, height: 620 })
  await page.waitForFunction(() => {
    const b = document.querySelector('#map [aria-current]')?.getBoundingClientRect()
    return b && b.bottom <= document.querySelector('#pxRanges').getBoundingClientRect().top
  })
  await close()
  const box = await $('#viewport').boundingBox()
  await page.mouse.click(box.x + 3, box.y + 2)
  assert.equal(await $('#map [aria-current]').count(), 0)

  // Reused dependencies occur once. Hiding an intermediate definition
  // preserves its descendants without turning its path into a direct edge.
  goals.bridge.kind = 'definition'
  await page.goto(url + '&view=map&focus=main&subtree=main')
  await mapNode('main').waitFor()
  assert.deepEqual(await nodes(), ['bridge', 'done', 'left', 'main', 'other', 'right', 'shared'])
  await click('definitions')
  assert.equal(param('down'), 'all')
  assert.equal(await mapNode('bridge').count(), 0)
  assert.ok(await $('.mapVia').getAttribute('d'))
  assert.equal(await mapNode('shared').count(), 1)
  assert.ok(await bounded($('.mapBar')))
  assert.ok(await bounded($('#pxRanges')))
  await click('mode', 'outline')
  assert.equal(await $('.otVia[data-from=left][data-to=shared]').count(), 1)
  assert.equal(await row('shared').locator('.otShared').count(), 1)
  await click('mode', 'map')
  await previewNode('right', 'main')
  await mapNode('right').click()
  await detail('right')
  await focus('main', 'all', null)
  assert.deepEqual(await nodes(), ['done', 'left', 'main', 'other', 'right', 'shared'])
  await close()
  await $('[data-range=clear]').click()
  assert.equal(param('hideDefs'), '1')
  assert.equal((await nodes()).length, 633)
  await previewNode('right')
  await mapNode('right').click()
  await detail('right')
  await close()
  await toggle('down').click()
  assert.deepEqual(await nodes(), ['other', 'right', 'shared'])
  await click('back')
  assert.equal(param('down'), null)
  await click('next')
  assert.equal(param('down'), '1')
  await mapNode('right').click()
  await detail('right')
  await page.reload()
  await detail('right')
  assert.deepEqual(await nodes(), ['other', 'right', 'shared'])
  await close()
  await page.setViewportSize({ width: 375, height: 500 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await depth('down').click()
  assert.ok(await bounded(menu))
  await rejectDepth('99', 1)
  await field.fill('0')
  await field.press('Enter')
  assert.equal(param('down'), null)
  await ruler.press('Home')
  await click('definitions')
  assert.equal(await $('#map').evaluate((m) => m.getAnimations().length), 0)
  assert.equal((await nodes()).length, 634)

  // Only infinity follows a new level. Adding nodes never changes the saved
  // fixed setting or the direction that was active on another node.
  await page.setViewportSize({ width: 1320, height: 860 })
  await page.goto(url + '&view=map&focus=extra&down=1')
  await mapNode('leaf0').waitFor()
  // Dense previews group points on the existing SVG. Cancelling the drag
  // must restore all interactive controls and the previously selected depth.
  await depth('down').click()
  const track = await menu.locator('.rangeLine').boundingBox()
  await page.mouse.move(track.x, track.y + 1)
  await page.mouse.down()
  await page.waitForFunction(() =>
    document.querySelector('.mapPreview [data-verdict=pending]')?.getAttribute('d'),
  )
  const drawn = await $('.mapPreview path').evaluateAll((paths) =>
    paths.reduce((sum, p) => sum + p.getAttribute('d').split('M').length - 1, 0),
  )
  assert.equal(drawn + (await nodes()).length, 634)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  assert.equal(param('down'), '1')
  assert.equal((await nodes()).length, 626)
  goals.layer2 = goal('第二层')
  goals.leaf0.children = ['layer2']
  record('split', { goal: 'leaf0', children: ['layer2'] })
  await page.waitForFunction(() => document.querySelector('#mapRange')?.innerText.includes('635'))
  assert.equal(await mapNode('layer2').count(), 0)
  assert.equal(param('down'), '1')
  await depth('down').click()
  await menu.locator('[data-range=all]').click()
  await mapNode('layer2').waitFor()
  assert.equal(param('down'), 'all')
  await page.keyboard.press('Escape')
  goals.layer3 = goal('第三层')
  goals.layer2.children = ['layer3']
  record('split', { goal: 'layer2', children: ['layer3'] })
  await mapNode('layer3').waitFor()
  assert.equal(param('down'), 'all')
  assert.equal(await toggle('down').locator('b').innerText(), '∞')

  // Infinity is a draggable stop, distinct from today's deepest level.
  await depth('down').click()
  const end = await menu.locator('[data-range=all]').boundingBox()
  const last = await menu.locator('.rangeLine').boundingBox()
  const endX = end.x + end.width / 2,
    lastX = last.x + last.width,
    yTick = end.y + end.height / 2
  await page.mouse.move(endX, yTick)
  await page.mouse.down()
  await page.mouse.move(lastX, yTick, { steps: 4 })
  await page.waitForFunction(() => document.querySelector('.rangeTrack').ariaValueNow === '3')
  await page.waitForURL((u) => u.searchParams.get('down') === 'all')
  await page.mouse.up()
  await page.waitForURL((u) => u.searchParams.get('down') === '3')
  await page.mouse.click(lastX + (endX - lastX) * 0.65, yTick)
  await page.waitForURL((u) => u.searchParams.get('down') === 'all')
  await ruler.press('ArrowLeft')
  await page.waitForURL((u) => u.searchParams.get('down') === '3')
  await page.mouse.move(lastX, yTick)
  await page.mouse.down()
  await page.mouse.move(endX, yTick)
  await page.mouse.up()
  await page.waitForURL((u) => u.searchParams.get('down') === 'all')
  await page.keyboard.press('Escape')

  // Holding either button starts at its remembered depth. Release commits
  // exactly once. Escape cancels even if the pointer is still held.
  await page.goto(url + '&view=map&focus=left&down=1&up=1&hideDefs=0')
  for (const dir of ['down', 'up']) {
    await toggle(dir).waitFor()
    const btn = await toggle(dir).boundingBox()
    const x = btn.x + btn.width / 2,
      y = btn.y + btn.height / 2
    async function hold() {
      await page.mouse.move(x, y)
      await page.mouse.down()
      await menu.waitFor()
      assert.equal(await ruler.getAttribute('aria-valuetext'), '1 层')
      assert.equal(await ruler.evaluate((e) => e.classList.contains('dragging')), true)
    }
    await hold()
    await page.mouse.move(x + 260, y, { steps: 4 })
    await page.waitForFunction(() => document.querySelector('.rangeTrack').ariaValueText === '全部层级')
    assert.equal(param(dir), '1')
    await page.keyboard.press('Escape')
    await page.mouse.up()
    assert.equal(param(dir), '1')
    await hold()
    await page.mouse.move(x + 260, y)
    await page.mouse.up()
    await page.waitForURL((u) => u.searchParams.get(dir) === 'all')
    assert.ok(await menu.isHidden())
    await toggle(dir).click()
    await page.waitForURL((u) => !u.searchParams.has(dir))
    await toggle(dir).hover()
    await page.mouse.down()
    await menu.waitFor()
    assert.equal(await ruler.getAttribute('aria-valuetext'), '全部层级')
    await page.mouse.up()
    await page.waitForURL((u) => u.searchParams.get(dir) === 'all')
    assert.ok(await menu.isHidden())
  }
  // Both projections must retain the verified historical edge, including
  // when its declaration has no goal in today's library index.
  const reusedDetail = (key) => $('#sheet.node .goalText .prose').filter({ hasText: key }).waitFor()
  Object.assign(sample, revised, { manageable: true, interactive: true, event_count: revised.events.length })
  sample.goals = Object.fromEntries(
    Object.entries(revised.goals).map(([id, node]) => [id, { ...node, proof_status: 'proved' }]),
  )
  const old = revised.proof_dependencies.nodes.base
  const block = {
    id: 'prior',
    name: old.decl,
    workspace: old.workspace,
    file: old.file,
    module: 'Main',
    status: 'verified',
    keyword: 'theorem',
    kind: 'theorem',
    goals: [],
    owners: [],
    refs: [],
  }
  await page.route('**/api/capabilities', (r) => r.fulfill({ json: { interactive: true, workspace: true } }))
  await page.route('**/api/references', (r) => r.fulfill({ json: { items: [] } }))
  await page.route('**/api/runs/demo/library', (r) => r.fulfill({ json: { blocks: [block] } }))
  await page.route('**/api/runs/demo/library/prior', (r) =>
    r.fulfill({ json: { ...block, code: old.header + ' := by trivial' } }),
  )
  await page.goto(url + '&view=map&hideDefs=0')
  await mapNode('base').waitFor()
  assert.deepEqual(await nodes(), ['a', 'b', 'base', 'helper', 'root'])
  assert.equal(await $('#mapRange .count').innerText(), '5 / 5 标记已证')
  await $('.claimMeterPart[data-meter=accepted]').hover()
  assert.equal(await $('.claimMeterRow[data-count=accepted] b').innerText(), '5')
  await meter.click()
  assert.deepEqual(await $('.claimMeterRow:visible b').allTextContents(), ['5', '0', '0', '0'])
  assert.equal(await $('.claimMeterTip *:is(button, a, em, [data-count=total])').count(), 0)
  await page.keyboard.press('Escape')
  assert.doesNotMatch(await $('#mapRange').innerText(), /复用/)
  assert.doesNotMatch(await mapNode('base').getAttribute('aria-label'), /复用|v1/)
  await page.goto(url + '&view=map&focus=a&down=all')
  await mapNode('base').waitFor()
  assert.deepEqual(await nodes(), ['a', 'base', 'helper'])
  assert.equal(await $('#mapRange .count').innerText(), '5 / 5 标记已证')
  await click('mode', 'outline')
  assert.equal(await meter.getAttribute('aria-label'), '标记已证 5，条件证明 0，已证伪 0，未证明 0')
  await meter.focus()
  await page.keyboard.press('Enter')
  assert.deepEqual(await $('.claimMeterRow:visible b').allTextContents(), ['5', '0', '0', '0'])
  await page.keyboard.press('Escape')
  await row('a').locator('.otName').click()
  await $('#sheet .refCites').waitFor()
  await row('helper').locator('.otName').click()
  await reusedDetail('helper')
  assert.doesNotMatch(await $('#sheet').innerText(), /v1|复用|来源版本/)
  assert.match(await $('#sheet').innerText(), /核验通过/)
  assert.equal(await $('#sheet .refCites,#sheet .replanBranch,#sheet [data-quote-claim]').count(), 0)
  assert.ok(await $('#attachClaim').isHidden())
  await $('#sheet .relations [data-node=base]').click()
  await reusedDetail('base')
  await focus('a', 'all', null)
  assert.equal(await $('#sheet [data-earlier]').count(), 0)
  await $('#sheet .statement .readProof').click()
  assert.match(await $('#sheet .blockCode').innerText(), /Main\.base.*trivial/s)
  await $('#sheet .blockIntro [data-node=base]').click()
  await reusedDetail('base')
  await page.goto(url + '&view=outline&focus=base&up=all')
  await row('base').waitFor()
  assert.doesNotMatch(await row('base').innerText(), /复用|v1/)
  assert.deepEqual((await keys('.otSection[data-direction=up] .otName')).sort(), [
    'a',
    'b',
    'helper',
    'root',
    'root',
  ])
  await click('mode', 'map')
  assert.deepEqual(await nodes(), ['a', 'b', 'base', 'helper', 'root'])
  await $('#claims').click()
  await input.fill('Main.base')
  await $('#claimResults [data-node=base]').click()
  await reusedDetail('base')
  assert.deepEqual(errors, [])
  console.log('Proof graph, tree, depth controls, conditional paths, live focus and replay passed')
} finally {
  await browser.close()
}
