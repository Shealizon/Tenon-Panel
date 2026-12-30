// No run, model, proof files or server. Only the panel's real projection and navigation.
import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { project, targetOutcome, currentOutcome } from '../tenon_panel/web/model.js'
import { progressState } from '../tenon_panel/web/flow.js'
import { chinesePage } from './locale.mjs'
import { homeFixture } from './home_fixture.mjs'
import { run } from './monitor_timeline.mjs'

for (const [proved, refuted, blocked, title, short] of [
  [1, 0, 0, '目标已证明', '已证明'],
  [4, 0, 0, '目标已全部证明', '已证明'],
  [3, 1, 0, '目标含证伪', '含证伪'],
  [0, 1, 0, '目标证伪', '已证伪'],
  [0, 4, 0, '目标全部证伪', '已证伪'],
  [0, 0, 1, '目标受阻', '受阻中'],
  [0, 0, 4, '目标全部受阻', '受阻中'],
  [1, 1, 2, '目标部分受阻', '受阻中'],
]) {
  const result = targetOutcome({ proved, refuted, blocked }, proved + refuted + blocked)
  assert.equal(result.title, title)
  assert.equal(result.short, short)
}
assert.equal(targetOutcome({ refuted: 1, pending: 1 }, 2), null)
assert.equal(targetOutcome({ proved: 1, refuted: 1 }, 1), null)
assert.equal(targetOutcome({ proved: -1, refuted: 2 }, 1), null)
function sample(state, mixed = true) {
  const data = structuredClone(run)
  const claims = mixed ? ['a', 'b'] : ['b']
  data.scope.items = claims.map((goal) => ({ goal, statement: data.goals[goal].statement }))
  data.goals.root = { kind: 'group', statement: 'Scope', children: [...claims, 'b-refutation'] }
  Object.assign(data.goals.a, { proof_current: true, proof_status: 'proved' })
  data.goals.b = { statement: 'b', blocked: 'held', proof_status: 'refuted' }
  data.goals['b-refutation'] = {
    refutes: 'b',
    statement: 'not b',
    decl: 'Main.neg',
    proof: 'main#b-refutation',
    proof_current: true,
  }
  const items = claims.map((goal) => ({ goal, status: data.goals[goal].proof_status }))
  const counts = { proved: Number(mixed), refuted: 1 }
  const events = data.events.slice(0, 8)
  const emit = (kind, data) => events.push({ id: events.length + 1, time: events[0].time, kind, data })
  emit('state', { state: 'running' })
  if (state !== 'running') {
    emit('refuted', { goal: 'b' })
    emit('delivery_note', { counts })
    emit('state', { state, detail: 'Delivery finished' })
  }
  return {
    ...data,
    id: 'sample',
    title: 'Delivery',
    events,
    event_count: events.length,
    state,
    created: events[0].time,
    updated: events.at(-1).time,
    interactive: true,
    manageable: true,
    request: 'run',
    planning: { replan: true },
    actions: state === 'running' ? ['pause'] : ['resume', 'recheck'],
    progress: { ready: [], blocked: [{ id: 'b' }] },
    reference_scope: 'snapshot',
    delivery:
      state === 'running'
        ? null
        : {
            accepted: false,
            all_proved: false,
            all_answered: true,
            refutation_record: true,
            fingerprint: '1'.repeat(64),
            items,
            counts,
          },
  }
}

for (const state of ['blocked', 'paused']) {
  for (const mixed of [true, false]) {
    const input = sample(state, mixed)
    const f = project(input)
    assert.equal(f.stage, 'result')
    assert.equal(f.final, false)
    assert.equal(f.receipt.accepted, false)
    assert.equal(f.refutationDelivery, true)
    assert.equal(currentOutcome(f).short, mixed ? '含证伪' : '已证伪')
    assert.equal(f.refutationReview, false)
    assert.equal(f.pages.includes('result'), true)
    assert.equal(project(input, input.events.length).refutationDelivery, false)
    assert.match(progressState(f, []), /证伪|Refuted|Mixed/)
  }
}
for (const invalidate of [
  (r) => (r.goals['b-refutation'].proof_current = false),
  (r) => (r.goals['b-refutation'].refutes = 'a'),
  (r) => (r.goals.a.proof_current = false),
  (r) => (r.delivery_status = 'review'),
  (r) => (r.reference_scope = 'refresh'),
  (r) => (r.delivery.refutation_record = false),
  (r) => (r.delivery.fingerprint = ''),
  (r) => (r.delivery.counts.refuted = 2),
  (r) => (r.delivery.items[0].goal = 'b'),
  (r) => (r.delivery.reuse_error = 'usage'),
  (r) => (r.delivery.accepted = true),
  (r) => (r.integrity = 'changed'),
  (r) => (r.decisions = [{ state: 'pending', question: 'pending' }]),
]) {
  const input = sample('paused')
  invalidate(input)
  const f = project(input)
  assert.equal(f.refutationDelivery, false, String(invalidate))
  assert.equal(f.refutationReview, true, String(invalidate))
  assert.equal(currentOutcome(f), null)
  assert.equal(f.ready, false)
  if (input.delivery_status === 'review') assert.equal(f.stage, 'result')
}
const partial = sample('paused')
partial.delivery.all_answered = false
partial.goals.a.proof_status = 'pending'
partial.delivery.items[0].status = 'pending'
partial.delivery.counts = { pending: 1, refuted: 1 }
const held = structuredClone(partial)
held.state = held.events.at(-1).data.state = 'blocked'
held.delivery.items[0].status = 'blocked'
held.delivery.counts = { blocked: 1, refuted: 1 }
assert.equal(currentOutcome(project(held))?.title, '目标部分受阻')
assert.equal(project(partial).refutationDelivery, false)
assert.equal(project(partial).refutationReview, false)
assert.notEqual(project({ ...partial, state: 'blocked' }).stage, 'result')
assert.equal(project({ ...partial, delivery: null }).pages.includes('result'), false)

const browser = process.env.TEST_WEBKIT
  ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH })
  : await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  let data = sample('running')
  const page = await chinesePage(browser, { viewport: { width: 1170, height: 740 }, reducedMotion: 'reduce' })
  const fixture = await homeFixture(page, {
    api(path, body) {
      if (path === '/api/pilot' && body?.action === 'preset_tasks')
        return { tasks: [], replies: [{ thread: 'other', unread: 1 }] }
      if (path === '/api/runs') return [{ id: 'sample', state: data.state, title: 'Delivery' }]
      if (path === '/api/runs/sample') return data
    },
  })
  const url = 'http://tenon.test/?run=sample'
  await page.goto(url + '&scene=tree')
  const nav = page.locator('#nav')
  await nav.locator('[data-page=tree][aria-current=step]').waitFor()
  data = { ...sample('paused'), delivery_status: 'refuted' }
  const result = nav.locator('[data-page=result][aria-current=step]')
  await result.waitFor({ timeout: 10000 })
  assert.match(await page.innerText('.pmResult h1'), /^目标含证伪$/)
  assert.equal(await page.locator('.resultHeading .projectState').getAttribute('data-tone'), 'hold')
  assert.equal(await page.locator('.pmResult details.resultTools').count(), 0)
  assert.equal(await page.locator('.pmResult [data-ps=save]').count(), 0)
  assert.deepEqual(await page.locator('.deliveryCounts dd').allTextContents(), ['2/2', '1', '1'])
  if (process.env.SCREENSHOTS) await page.screenshot({ path: process.env.SCREENSHOTS + '/outcome.png' })
  await page.evaluate(() => (window.firstTop = document.querySelector('.resultTop')))
  const box = () =>
    page.evaluate(() =>
      ['.resultHeading', '.targets', '.pmResult .actions'].map((sel) => {
        const b = document.querySelector(sel).getBoundingClientRect()
        return [b.x, b.y, b.width, b.height]
      }),
    )
  const rect = await box()
  for (const id of ['a', 'b', 'a', 'b']) {
    await page.click(`[data-target="${id}"]`)
    assert.equal(await page.locator('.resultBody').getAttribute('data-goal'), id)
    assert.ok(await page.evaluate(() => window.firstTop === document.querySelector('.resultTop')))
    assert.deepEqual(await box(), rect)
    assert.equal(await page.evaluate(() => document.activeElement.dataset.target), id)
  }
  assert.equal(
    await page
      .locator('.pmResult')
      .innerText()
      .then((s) => s.includes('·')),
    false,
  )
  console.log('8 result labels, 3 malformed/partial cases, current evidence guards and stable header passed')
  assert.equal(await page.locator('#dock [data-studio=replan],#dock [data-studio=resume]').count(), 0)
  await nav.locator('[data-page=tree]').click()
  await page.locator('#dock [data-page=result]').click()
  await result.waitFor()
  await page.goto(url)
  await result.waitFor()
  await page.click('#ownerChat')
  const dots = ['#ownerChat', '.pilotActions [data-pilot=history]']
  for (const s of dots) await page.waitForSelector(s + '[data-new]')
  for (const mode of ['dark', 'light']) {
    await page.evaluate((mode) => {
      document.documentElement.dataset.theme = mode
      document.documentElement.dataset.palette = 'iris'
    }, mode)
    for (const s of dots) {
      const color = await page.locator(s).evaluate((b) => getComputedStyle(b, '::after').backgroundColor)
      assert.equal(color, mode === 'dark' ? 'rgb(211, 175, 255)' : 'rgb(120, 64, 177)')
    }
    if (mode === 'dark' && process.env.SCREENSHOTS)
      await page.screenshot({ path: process.env.SCREENSHOTS + '/badges.png' })
  }
  console.log('Both unread indicators tracked dark and light iris.')
  data = sample('blocked')
  const labels = ['序列的单调性', '边界情形', '参数的取值范围', '区间上的连续性']
  data.title = '函数与数列'
  for (const [i, id] of ['a', 'b', 'c', 'd'].entries()) {
    if (i >= 2) {
      data.goals[id] = { ...data.goals.a, proof: 'main#' + id }
      data.goals.root.children.push(id)
      data.scope.items.push({ goal: id })
      data.delivery.items.push({ goal: id, status: 'proved' })
    }
    const text = labels[i] + (i === 2 ? '。这是用于核对目标切换时滚动位置的长说明。'.repeat(100) : '。')
    Object.assign(data.goals[id], { statement: text, short_name: labels[i] })
    Object.assign(data.scope.items[i], { statement: text, short_name: labels[i] })
  }
  data.delivery.counts = { proved: 3, refuted: 1 }
  await page.goto(url + '&scene=result')
  await page.waitForSelector('[data-target=c]')
  assert.deepEqual(await page.locator('.deliveryCounts dd').allTextContents(), ['4/4', '3', '1'])
  for (const width of [1170, 375, 320]) {
    await page.setViewportSize({ width, height: 740 })
    await page.click('[data-target=a]')
    const anchor = await box()
    assert.ok(await page.locator('.targets').evaluate((el) => el.scrollHeight <= el.clientHeight + 1))
    assert.equal(await page.locator('.pmLinks [data-action=report]').isVisible(), true)
    await page.click('[data-target=c]')
    assert.ok(await page.locator('.resultBody').evaluate((b) => b.scrollHeight > b.clientHeight))
    await page.locator('.resultBody').evaluate((b) => (b.scrollTop = b.scrollHeight))
    await page.click('[data-target=b]')
    assert.deepEqual(await box(), anchor)
    assert.equal(await page.locator('.resultBody').evaluate((b) => b.scrollTop), 0)
    assert.ok(await page.locator('.pmResult').evaluate((b) => b.scrollWidth <= b.clientWidth + 1))
    if (process.env.SCREENSHOTS)
      await page.screenshot({ path: process.env.SCREENSHOTS + '/four-' + width + '.png' })
  }
  console.log('3 proved, 1 refuted. Stable long-to-short switch at 1170, 375 and 320px.')
  await page.click('[data-target=a]')
  assert.ok(await page.locator('.pmLinks [data-action=report]').isVisible())
  data = {
    ...run,
    id: 'sample',
    title: 'Delivery',
    interactive: true,
    manageable: true,
    goals: { ...run.goals, root: { ...run.goals.root, proof_current: true, proof_status: 'proved' } },
  }
  await page.reload()
  await page.locator('.pmLinks [data-ps=save]').waitFor()
  assert.equal(await page.locator('.pmResult [data-ps=save]').count(), 1)
  for (const width of [320, 1170]) {
    await page.setViewportSize({ width, height: 740 })
    assert.ok(
      await page
        .locator('.pmLinks')
        .evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth + 1 &&
            [...el.querySelectorAll('button')].every(
              (b) => b.getBoundingClientRect().width && getComputedStyle(b).justifyContent === 'center',
            ),
        ),
    )
    if (process.env.SCREENSHOTS)
      await page.screenshot({ path: process.env.SCREENSHOTS + '/preset-' + width + '.png' })
  }
  data = held
  await page.reload()
  await result.waitFor()
  assert.equal(await page.innerText('.pmResult h1'), '目标部分受阻')
  assert.equal(await page.locator('.deliveryCounts [data-tone=refuted]').count(), 0)
  console.log(
    'Actions visible without expanding, blocked status wins over refutation in the projected frame and UI.',
  )
  await page.setViewportSize({ width: 1170, height: 740 })
  data = sample('blocked', false)
  await page.reload()
  await result.waitFor()
  assert.match(await page.innerText('.pmResult h1'), /^目标证伪$/)
  data = { ...sample('paused'), delivery_status: 'review' }
  await page.reload()
  await result.waitFor()
  assert.match(await page.innerText('.pmResult h1'), /待复核/)
  assert.equal(await page.locator('.deliveryCounts').count(), 0)
  assert.equal(
    fixture.requests.some((r) => r.path.endsWith('/action')),
    false,
  )
  assert.deepEqual(fixture.errors, [])
} finally {
  await browser.close()
}
