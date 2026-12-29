import { chinesePage } from './locale.mjs'
// Offline browser test. The live run and its historical prefix are fixtures.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { run, parallel } from './monitor_timeline.mjs'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
const identity = { id: 'sample', created: run.events[0].time, revision: 1 }
const sample = {
  ...run,
  ...identity,
  delivery: null,
  state: 'running',
  events_truncated: true,
  events: run.events.slice(8, parallel),
  event_count: parallel,
}
const errors = [],
  pages = []
let etag = '"first"',
  hits = 0,
  missing = false
try {
  const p = await chinesePage(browser, { reducedMotion: 'no-preference' })
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(5000)
  await p.clock.install({ time: new Date('2026-01-01T01:02:00Z') })
  await p.clock.pauseAt(new Date('2026-01-01T01:02:10Z'))
  await p.route('**/*', (route) => {
    const req = route.request(),
      path = new URL(req.url()).pathname
    if (path === '/api/runs')
      return route.fulfill({ json: [{ id: sample.id, state: sample.state, goal: sample.goal }] })
    if (path === '/api/runs/sample') {
      if (etag && req.headers()['if-none-match'] === etag) {
        hits++
        return route.fulfill({ status: 304, headers: { etag } })
      }
      return route.fulfill({ json: sample, headers: etag ? { etag } : {} })
    }
    if (path.includes('/events/')) {
      const before = Number(path.split('/').at(-1))
      pages.push(before)
      return route.fulfill({
        json: { ...identity, events: missing ? [] : run.events.slice(0, before - 1), declarations: {} },
      })
    }
    if (path.includes('/api/')) return route.fulfill({ json: { blocks: [] } })
    const file = path === '/' ? 'index.html' : path.slice(1)
    if (!/^[a-z0-9]+\.(html|css|js|svg)$/.test(file)) return route.abort()
    const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' }
    let body = readFileSync(new URL('../tenon_panel/web/' + file, import.meta.url), 'utf8')
    // Identical HTML could hide a redundant projection or render pass.
    if (file === 'panel.js')
      body += `
      const draw=render
      let renders=0
      render=()=>{renders++;draw()}
      window.sameFrame=async()=>{
        const prior=f,count=renders
        await poll()
        return prior===f&&count===renders&&connected
      }`
    return route.fulfill({ body, contentType: mime[file.split('.').at(-1)] + '; charset=utf-8' })
  })
  await p.addInitScript(() => {
    const fetch = window.fetch
    window.requests = 0
    window.fetch = (...args) => {
      window.requests++
      return fetch(...args)
    }
    window.hide = (hidden) => {
      Object.defineProperties(document, {
        hidden: { value: hidden, configurable: true },
        visibilityState: { value: hidden ? 'hidden' : 'visible', configurable: true },
      })
      document.dispatchEvent(new Event('visibilitychange'))
    }
  })
  const noRedraw = async () =>
    assert.ok(
      await p.evaluate(() => window.sameFrame()),
      'Identical data triggered a full projection or lost the connection',
    )
  const hide = async () => {
    const count = await p.evaluate(() => {
      window.hide(true)
      return window.requests
    })
    await p.clock.fastForward(60000)
    assert.equal(await p.evaluate(() => window.requests), count, 'Hidden page still requested data')
  }
  const show = () => p.evaluate(() => window.hide(false))
  const click = (selector) => p.locator(selector).evaluate((el) => el.click())
  await p.goto('http://tenon.test/?run=sample')
  await p.locator('.branch[data-node=a][data-verdict=proving]').waitFor()
  await noRedraw()
  assert.equal(hits, 1, 'The live response ETag must be sent on the next poll')

  // The event tail moves during sleep. Wake up without advancing the clock.
  const activity = () =>
    p
      .locator('#pick .activityGlyph span')
      .first()
      .evaluate((el) => getComputedStyle(el).animationPlayState)
  await hide()
  assert.equal(await activity(), 'paused')
  sample.event_count = run.events.find((e) => e.kind === 'accepted').id
  sample.events = run.events.slice(10, sample.event_count)
  etag = '"second"'
  await show()
  await p.locator('.branch[data-node=a][data-verdict=accepted]').waitFor()
  assert.equal(await activity(), 'running')
  await noRedraw()
  assert.equal(hits, 2)
  await click('nav [data-page=source]')
  await noRedraw()
  assert.equal(await p.getAttribute('body', 'data-page'), 'source')

  // Older endpoints send full JSON each time and do not issue validators.
  etag = null
  sample.input = { text: 'First' }
  await p.evaluate(() => window.sameFrame())
  await noRedraw()
  sample.input.text = 'Same event count, new content'
  await p.evaluate(() => window.sameFrame())
  assert.equal(await p.inputValue('#requestText'), sample.input.text)
  // An explicit project selection releases the manual scene, even for the same ID.
  await click('#pick')
  await click('.choice[data-select=sample]')
  await p.locator('body[data-page=tree]').waitFor()
  // A live transition opens delivery once. Deliberate navigation after it survives refresh.
  await click('nav [data-page=source]')
  await click('nav [data-page=tree]')
  const previous = { ...sample }
  Object.assign(sample, run, { events_truncated: false, event_count: run.events.length })
  await p.evaluate(() => window.sameFrame())
  await p.locator('body[data-page=result] .pmResult').waitFor()
  await click('nav [data-page=tree]')
  await p.evaluate(() => window.sameFrame())
  assert.equal(await p.getAttribute('body', 'data-page'), 'tree')
  Object.assign(sample, previous)
  await p.goto('http://tenon.test/?run=sample&event=' + parallel)
  const position = await p.inputValue('#seek'),
    end = await p.getAttribute('#seek', 'max')
  await noRedraw()
  await hide()
  Object.assign(sample, run, { events: run.events.slice(12), event_count: run.events.length })
  await show()
  await p.locator('#seek:not([max="' + end + '"])').waitFor()
  await noRedraw()
  assert.equal(await p.inputValue('#seek'), position)
  assert.equal(await p.locator('.branch[data-node=a]').getAttribute('data-verdict'), 'proving')
  await click('[data-action=exit]')
  await p.locator('.outcome').waitFor()
  assert.deepEqual(pages, [9, 11])

  // A missing prefix must be retried even if the live tail has not changed.
  etag = '"final"'
  missing = true
  await p.goto('http://tenon.test/?run=sample')
  await p.locator('.replay:disabled').waitFor()
  missing = false
  await p.evaluate(() => window.sameFrame())
  await p.locator('.replay:enabled').waitFor()
  assert.deepEqual(pages, [9, 11, 13, 13])
  await click('.replay')
  await hide()
  assert.equal(await p.inputValue('#seek'), '0')
  await show()
  await p.clock.fastForward(2700)
  assert.equal(await p.inputValue('#seek'), '1')

  // Live snapshots with an open-task prefix must not block on older history.
  Object.assign(sample, {
    state: 'running',
    delivery: null,
    events: run.events.slice(8, parallel),
    task_prefix: [],
    event_count: parallel,
  })
  etag = '"live-first"'
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  await p.route(
    '**/events/9',
    async (route) => {
      await gate
      await route.fallback()
    },
    { times: 1 },
  )
  await p.goto('http://tenon.test/?run=sample')
  await p.locator('.branch[data-node=a][data-verdict=proving]').waitFor()
  await p.locator('.replayHint[aria-label="正在加载回放记录"] .replay:disabled').waitFor()
  await click('#pick')
  await p.fill('#search', 'sample')
  release()
  await p.locator('.replay:enabled').waitFor()
  assert.equal(await p.inputValue('#search'), 'sample')
  assert.ok(await p.locator('.choice[data-select=sample][aria-pressed=true]').isVisible())
  await noRedraw()

  // Large histories keep one page of rows in the DOM. A deep link can still
  // locate the first event and navigate back to the most recent tasks.
  sample.events = Array.from({ length: 115 }, (_, i) => ({
    id: i + 1,
    time: '2026-01-01T01:02:00Z',
    kind: 'budget_changed',
    data: { detail: '更新 ' + i },
  }))
  sample.event_count = sample.events.length
  sample.events_truncated = false
  etag = '"long"'
  await p.goto('http://tenon.test/?run=sample&panel=journal&task=task-1')
  await p.locator('#task-1.locate').waitFor()
  assert.ok((await p.locator('#historyList .task').count()) <= 50)
  await click('#historyList .historyPager:first-child button[data-offset="50"]:first-child')
  await p.locator('#task-65').waitFor()
  await click('#historyList .historyPager:first-child button[data-offset="0"]:first-child')
  await p.locator('#task-115').waitFor()
  assert.equal(await p.locator('#historyList .task').count(), 50)
  await p.route('**/api/runs', (route) => route.fulfill({ json: [] }))
  await noRedraw()
  assert.ok(await p.locator('#task-115').isVisible())
  await p.route('**/api/runs/sample', (route) => route.fulfill({ status: 503 }))
  assert.equal(await p.evaluate(() => window.sameFrame()), false)
  assert.ok(await p.locator('#task-115').isVisible())
  assert.equal(await p.locator('body[data-frozen]').count(), 1)
  await p.unroute('**/api/runs/sample')
  await p.evaluate(() => window.sameFrame())
  await p.locator('#task-115').waitFor()
  assert.equal(await p.locator('body[data-frozen]').count(), 0)
  await p.route('**/api/runs/sample', (route) => route.fulfill({ status: 404 }))
  await p.evaluate(() => window.sameFrame())
  assert.ok(await p.locator('#task-115').isVisible(), 'An old setup server may also return a bare 404')
  await p.route('**/api/runs/sample', (route) =>
    route.fulfill({ status: 404, json: { code: 'project_not_found' } }),
  )
  await p.evaluate(() => window.sameFrame())
  await p.getByText('未找到项目').waitFor()

  // A cold deep link must show the live source before either the global
  // catalog or the history prefix arrives. Neither is needed for this read.
  await p.unroute('**/api/runs/sample')
  let releaseLibrary
  const catalogGate = new Promise((resolve) => {
    releaseLibrary = resolve
  })
  const logs = Array.from({ length: 10001 }, (_, i) => ({
    id: i + 1,
    time: '2026-01-01T01:02:00Z',
    kind: 'budget_changed',
    data: { detail: '更新 ' + i },
  }))
  Object.assign(sample, {
    events: logs.slice(-2),
    event_count: logs.length,
    events_truncated: true,
    task_prefix: [],
  })
  let older = 0,
    bad = true
  await p.route('**/events/*', (route) => {
    older++
    return route.fulfill({
      json: { ...identity, events: bad ? logs.slice(0, -2).filter((e) => e.id !== 10) : logs.slice(0, -2) },
    })
  })
  const source = { name: 'Aux', file: 'Aux.lean', code: 'theorem Aux : True := trivial' }
  await p.route('**/library/goal/a', (route) => route.fulfill({ json: source }))
  const shelf = {
    blocks: [
      {
        ...source,
        id: 'aux',
        module: 'Aux',
        line: 1,
        end: 1,
        kind: 'theorem',
        workspace: 'main',
        keyword: 'theorem',
        status: 'source',
        refs: [],
        owners: ['a'],
        goals: [],
      },
    ],
  }
  await p.route('**/library', async (route) => {
    await catalogGate
    return route.fulfill({ json: shelf, headers: { etag: '"catalog"' } })
  })
  etag = '"big"'
  await p.route('**/api/runs/sample', (route) => route.fulfill({ status: 503 }), { times: 1 })
  await p.goto('http://tenon.test/?run=sample&panel=proof&goal=a')
  await p.getByText('暂时无法读取委托').waitFor()
  await click('[data-action="retry"]')
  await p.locator('#sheet .blockCode').filter({ hasText: 'trivial' }).waitFor()
  assert.equal(older, 0)
  releaseLibrary()
  await click('#back')
  await p.locator('[data-block="aux"]').waitFor()
  await p.fill('#librarySearch', 'Aux')
  await p.route('**/library', (route) => route.fulfill({ status: 503 }), { times: 1 })
  await p.clock.fastForward(5000)
  await p.evaluate(() => window.sameFrame())
  await p.locator('#libraryList .indexNotice').waitFor()
  assert.equal(await p.inputValue('#librarySearch'), 'Aux')
  assert.equal(await p.locator('[data-block="aux"]').count(), 1)
  await p.clock.fastForward(2500)
  await p.locator('#libraryList .indexNotice').waitFor({ state: 'hidden' })
  assert.equal(older, 0)
  await click('#close')
  await click('.replay:enabled')
  await p.locator('.replay:enabled').waitFor()
  assert.equal(await p.locator('#seek').count(), 0, 'A gap cannot be played')
  bad = false
  await click('.replay:enabled')
  await p.locator('#seek').waitFor()
  assert.equal(older, 2)
  // A completed run reuses the declaration id. A pending body from a paused
  // revision must not be copied or overwrite the final source when it arrives.
  await p.unroute('**/library')
  await p.unroute('**/library/goal/a')
  await p.route('**/library/goal/a', (route) => route.fulfill({ status: 404 }))
  let block = { ...shelf.blocks[0], goals: ['a'], status: 'signature', line: 4, end: 4 }
  // The theorem index omits code. Only the detail response carries the revision body.
  delete block.code
  const signature = 'theorem Aux : True'
  let unlock
  const acceptanceGate = new Promise((resolve) => {
    unlock = resolve
  })
  await p.route('**/library', async (route) => {
    if (block.status === 'accepted') await acceptanceGate
    return route.fulfill({ json: { blocks: [block] } })
  })
  await p.route('**/library/aux', (route) => {
    const code = block.status === 'accepted' ? source.code : signature
    return route.fulfill({ json: { ...block, code, file_code: 'import Init\n' + code } })
  })
  Object.assign(sample, {
    state: 'paused',
    goals: { ...run.goals, a: { ...run.goals.a, proof: null } },
    events: run.events.slice(0, parallel),
    event_count: parallel,
    events_truncated: false,
  })
  etag = '"signature"'
  await p.goto('http://tenon.test/?run=sample&panel=proof&goal=a')
  await p.locator('#sheet .blockStatus').filter({ hasText: '仅声明' }).waitFor()
  await click('[data-action=context]')
  await p.locator('.blockCode[data-file]').waitFor()
  assert.doesNotMatch(await p.innerText('.blockCode'), /trivial/)
  block = { ...block, status: 'accepted', end: 11 }
  Object.assign(sample, run, { id: 'sample', event_count: run.events.length })
  etag = '"accepted"'
  await p.evaluate(() => window.sameFrame())
  assert.equal(await p.locator('.blockCode, [data-action=copyProof]').count(), 0)
  await p.locator('#sheet .mutedLoad').waitFor()
  unlock()
  await p.locator('.blockCode[data-file]').filter({ hasText: 'trivial' }).waitFor()
  assert.match(await p.innerText('#sheet .blockIntro'), /已验收[\s\S]*4–11/)
  // A response from an earlier read may arrive after acceptance. Keep the current
  // file even if its id and source name are identical.
  const paused = { ...block, status: 'signature', end: 4 }
  let finishOld
  const oldBody = new Promise((resolve) => {
    finishOld = resolve
  })
  let waiting
  const requested = new Promise((resolve) => {
    waiting = resolve
  })
  await p.route(
    '**/library/aux',
    async (route) => {
      waiting()
      await oldBody
      return route.fulfill({ json: { ...paused, code: signature } })
    },
    { times: 1 },
  )
  const finalBlock = block
  block = paused
  sample.state = 'paused'
  sample.delivery = null
  etag = '"paused-again"'
  await p.evaluate(() => window.sameFrame())
  await requested
  block = finalBlock
  sample.state = 'completed'
  sample.delivery = run.delivery
  etag = '"final"'
  await p.evaluate(() => window.sameFrame())
  await p.locator('.blockCode[data-file]').filter({ hasText: 'trivial' }).waitFor()
  const late = p.waitForResponse('**/library/aux')
  finishOld()
  await (await late).finished()
  await p.evaluate(() => window.sameFrame())
  assert.match(await p.innerText('.blockCode'), /trivial/)
  assert.deepEqual(errors, [])
  console.log('Paused polling, wake-up, conditional requests and replay passed')
} finally {
  await browser.close()
}
