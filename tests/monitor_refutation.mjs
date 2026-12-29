// No run, model, proof files or server. Only the panel's real projection and navigation.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { project } from '../tenon_panel/web/model.js'
import { progressState } from '../tenon_panel/web/flow.js'
import { chinesePage } from './locale.mjs'
import { homeFixture } from './home_fixture.mjs'
import { run } from './monitor_timeline.mjs'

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
    assert.equal(f.refutationReview, false)
    assert.equal(f.pages.includes('result'), true)
    assert.equal(project(input, input.events.length).refutationDelivery, false)
    assert.match(progressState(f, []), /已交付|Delivered/)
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
  assert.equal(f.ready, false)
  if (input.delivery_status === 'review') assert.equal(f.stage, 'result')
}
const partial = sample('paused')
partial.delivery.all_answered = false
partial.goals.a.proof_status = 'pending'
partial.delivery.items[0].status = 'pending'
partial.delivery.counts = { pending: 1, refuted: 1 }
assert.equal(project(partial).refutationDelivery, false)
assert.equal(project(partial).refutationReview, false)
assert.notEqual(project({ ...partial, state: 'blocked' }).stage, 'result')
assert.equal(project({ ...partial, delivery: null }).pages.includes('result'), false)

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  let data = sample('running')
  const page = await chinesePage(browser, { viewport: { width: 1170, height: 740 }, reducedMotion: 'reduce' })
  const fixture = await homeFixture(page, {
    api(path) {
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
  assert.match(await page.innerText('.pmResult h1'), /已交付.*含已证伪目标/)
  assert.match(await page.innerText('.deliveryCounts'), /2\/2 已判定.*1 项已证.*1 项已证伪/)
  assert.equal(await page.locator('#dock [data-studio=replan],#dock [data-studio=resume]').count(), 0)
  await nav.locator('[data-page=tree]').click()
  await page.locator('#dock [data-page=result]').click()
  await result.waitFor()
  await page.goto(url)
  await result.waitFor()
  data = sample('blocked', false)
  await page.reload()
  await result.waitFor()
  assert.match(await page.innerText('.pmResult h1'), /全部目标已证伪/)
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
