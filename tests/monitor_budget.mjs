import { chinesePage } from './locale.mjs'
// Client-side budget drafts, live updates, validation and read-only playback.
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { run } from './monitor_timeline.mjs'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
const b = {
  version: 0,
  tokens: 72000,
  turns: 33,
  responses: 30,
  max_turns: 60,
  max_tokens: 100000,
  max_responses: null,
  min_remaining_percent: 15,
  quota_fresh: true,
  token_complete: true,
  in_flight: 1,
  hit: [],
  windows: [
    { name: 'primary', remaining: 28, minutes: 300 },
    { name: 'secondary', remaining: 67, minutes: 10080 },
  ],
}
const view = {
  ...run,
  id: 'demo',
  state: 'paused',
  event_count: run.events.length,
  budget: b,
  budget_editable: true,
}
const writes = [],
  actions = [],
  errors = []
try {
  const p = await chinesePage(browser, { reducedMotion: 'reduce' })
  p.setDefaultTimeout(4000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.route('**/*', (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/runs') return route.fulfill({ json: [view] })
    if (path === '/api/runs/demo') return route.fulfill({ json: view })
    if (path === '/api/runs/demo/action') {
      actions.push(route.request().postDataJSON())
      return route.fulfill({ json: { ok: true } })
    }
    if (path === '/api/runs/demo/budget') {
      const body = route.request().postDataJSON()
      writes.push(body)
      if (body.version !== b.version) return route.fulfill({ status: 409, json: { error: '预算已更新' } })
      Object.assign(b, body.changes, { version: b.version + 1 })
      return route.fulfill({ json: b })
    }
    const file = path === '/' ? 'index.html' : path.slice(1)
    if (!/^[a-z0-9]+\.(html|css|js|svg)$/.test(file)) return route.fulfill({ status: 404, json: {} })
    const mime = { js: 'text/javascript', css: 'text/css', html: 'text/html', svg: 'image/svg+xml' }
    return route.fulfill({
      contentType: mime[file.split('.').at(-1)] + '; charset=utf-8',
      body: readFileSync(new URL('../tenon_panel/web/' + file, import.meta.url)),
    })
  })
  const url = 'http://localhost/?run=demo&settings=1'
  const choose = (k) => p.click('[data-limit="' + k + '"] .limitRow')
  const input = (k) => p.locator('[data-limit=' + k + '] .limitInput input')
  const poll = async () => {
    await Promise.all([
      p.waitForResponse('**/api/runs/demo'),
      p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))),
    ])
    await p.waitForTimeout(100)
  }
  // Locator.click() would silently chase a moving target. Reuse the first
  // point to reproduce a user increasing the limit several times in a row.
  const panel = p.locator('#budgetPanel')
  const rowPositions = () =>
    p.locator('.limitRow').evaluateAll((rows) =>
      rows.map((row) => {
        const { x, y } = row.getBoundingClientRect()
        return [x, y]
      }),
    )
  async function addAtRest(k, n, expected) {
    const preset = p.locator(`[data-limit="${k}"] [data-add="${n}"]`)
    const before = await panel.boundingBox(),
      box = await preset.boundingBox()
    for (const amount of expected) {
      await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
      assert.equal(await input(k).inputValue(), amount)
      assert.deepEqual(await preset.boundingBox(), box)
      assert.deepEqual(await panel.boundingBox(), before)
    }
    await p.click('#limitPane [data-reset]')
    assert.deepEqual(await preset.boundingBox(), box)
  }
  view.budget = {
    ...b,
    turns: 1060,
    max_turns: 1060,
    hit: ['max_turns'],
    max_tokens: null,
    min_remaining_percent: null,
  }
  for (const [width, height] of [
    [1280, 800],
    [320, 568],
    [768, 380],
  ]) {
    await p.setViewportSize({ width, height })
    await p.goto(url)
    await p.waitForSelector('#budget-max_turns:visible')
    await addAtRest('max_turns', 100, ['1,160', '1,260', '1,360'])
    if (height < 500) continue // short windows scroll to expose the editor
    const positions = await rowPositions()
    await choose('max_turns')
    assert.deepEqual(await rowPositions(), positions)
    for (const [key, step, total] of [
      ['max_tokens', 50000, '122,000'],
      ['max_responses', 10, '40'],
      ['min_remaining_percent', 20, '20'],
      ['max_turns', 20, '1,080'],
    ]) {
      await choose(key)
      assert.deepEqual(await rowPositions(), positions)
      await addAtRest(key, step, [total])
      if (key === 'min_remaining_percent') {
        const preset = p.locator('[data-limit="min_remaining_percent"] [data-add="20"]')
        const box = await preset.boundingBox()
        view.budget.windows = []
        await poll()
        assert.equal(await p.innerText('.windows'), '')
        assert.deepEqual(await preset.boundingBox(), box)
        view.budget.windows = b.windows
        await poll()
        assert.deepEqual(await preset.boundingBox(), box)
      }
    }
  }
  assert.equal(writes.length, 0)
  await p.setViewportSize({ width: 1280, height: 720 })
  view.budget = { ...b, turns: 3, max_turns: 3, hit: ['max_turns'] }
  await p.goto(url)
  await p.waitForSelector('#budget-max_turns:visible')
  await addAtRest('max_turns', 1, ['4', '5'])
  await addAtRest('max_turns', 2, ['5'])
  await addAtRest('max_turns', 5, ['8'])
  view.budget = b
  await p.goto('http://localhost/?run=demo&budget=1')
  await p.waitForSelector('#usageTip:visible')
  assert.equal(await p.innerText('#budget'), '')
  assert.equal((await p.locator('#budget svg').boundingBox()).width, 16)
  assert.ok(await p.isHidden('#budgetPanel'))
  assert.match(await p.innerText('#usageTip'), /订阅剩余 28%/)
  assert.equal(await p.locator('#usageTip :is(button,input)').count(), 0)
  await p.keyboard.press('Escape')
  await p.waitForSelector('#usageTip', { state: 'hidden' })
  await p.hover('#budget')
  await p.waitForSelector('#usageTip:visible')
  await p.hover('#settings')
  await p.waitForSelector('#usageTip', { state: 'hidden' })
  await p.focus('#settings')
  await p.keyboard.press('Shift+Tab')
  await p.waitForSelector('#usageTip:visible')
  await p.keyboard.press('Tab')
  await p.waitForSelector('#usageTip', { state: 'hidden' })
  await p.click('#budget')
  await p.waitForSelector('#usageTip:visible')
  await p.click('#settings')
  await p.waitForSelector('#budgetPanel:visible')
  assert.ok(await p.isHidden('#usageTip'))
  assert.match(await p.innerText('.budgetBar'), /项目设置/)
  assert.equal(await p.locator('#budgetPanel fieldset:visible').count(), 0)
  assert.equal(await p.locator('.budgetFoot:visible').count(), 0)
  await choose('max_tokens')
  const tokens = input('max_tokens')
  assert.equal(await tokens.getAttribute('inputmode'), 'numeric')
  assert.equal(await tokens.getAttribute('autocomplete'), 'off')
  assert.equal(await tokens.getAttribute('data-1p-ignore'), 'true')
  assert.equal(await tokens.getAttribute('data-lpignore'), 'true')
  await tokens.fill('99,000')
  assert.match(await p.innerText('#preview-max_tokens'), /27,000/)
  b.tokens = 78000
  await poll()
  assert.equal(await input('max_tokens').inputValue(), '99,000')
  assert.match(await p.innerText('#preview-max_tokens'), /21,000/)
  await choose('min_remaining_percent')
  assert.match(await p.innerText('.windows'), /5 小时/)
  assert.match(await p.innerText('.windows'), /7 天/)
  await input('min_remaining_percent').fill('101')
  assert.ok(await p.isDisabled('[data-save]'))
  await p.click('[data-add="30"]:visible')
  await p.click('[data-save]')
  assert.equal(writes.length, 0)
  assert.equal(await p.innerText('[data-save]'), '确认保存')
  await p.click('[data-save]')
  await p.waitForSelector('.budgetFoot[data-ok]', { state: 'attached' })
  assert.deepEqual(writes, [{ version: 0, changes: { max_tokens: 99000, min_remaining_percent: 30 } }])
  await choose('max_responses')
  await p.click('[data-add="10"]')
  assert.equal(await input('max_responses').inputValue(), '40')
  b.version++
  b.max_responses = 50
  await poll()
  assert.ok(await p.isHidden('[data-save]'))
  await p.click('[data-reset]')
  assert.equal(await input('max_responses').inputValue(), '50')
  await p.click('[data-off]:visible')
  await p.keyboard.press('Escape')
  await p.waitForSelector('#budgetPanel', { state: 'hidden' })
  await p.click('#settings')
  await p.click('[data-save]')
  await p.waitForSelector('.budgetFoot[data-ok]', { state: 'attached' })
  assert.deepEqual(writes[1], { version: 2, changes: { max_responses: null } })
  await choose('min_remaining_percent')
  for (const width of [320, 390, 600, 825, 970, 1040, 1140, 1440]) {
    await p.setViewportSize({ width, height: 640 })
    await p.waitForTimeout(60)
    assert.ok(
      await p.evaluate(() =>
        ['header', '.tools', '#budgetPanel', '.budgetScroll'].every((s) => {
          const e = document.querySelector(s),
            r = e.getBoundingClientRect()
          return (
            r.x >= -1 &&
            r.right <= innerWidth + 1 &&
            e.scrollWidth <= e.clientWidth + 1 &&
            r.bottom <= innerHeight + 1
          )
        }),
      ),
      'Overflow at ' + width,
    )
  }
  await p.goto(url + '&event=4')
  await choose('max_tokens')
  assert.ok(await input('max_tokens').isHidden())
  assert.match(await p.innerText('.budgetBar'), /回放/)
  view.budget_editable = false
  await p.goto(url)
  await choose('min_remaining_percent')
  assert.equal((await p.innerText('.limitEditor:visible')).match(/28%/g)?.length, 1)
  await choose('max_turns')
  assert.ok(await input('max_turns').isHidden())
  Object.assign(b, { tokens: null, token_complete: false, windows: [], quota_fresh: false, max_tokens: null })
  await poll()
  await p.keyboard.press('Escape')
  await p.click('#budget')
  await p.waitForSelector('#usageTip:visible')
  assert.doesNotMatch(await p.innerText('#usageTip'), /Token|未设置|记录不完整/)
  assert.match(await p.innerText('#usageTip'), /请求已用 55%/)
  Object.assign(b, {
    api_only: true,
    quota_provider: 'opencode-go',
    min_remaining_percent: null,
    api_incomplete: true,
  })
  await p.goto('http://localhost/?run=demo&budget=1')
  await p.waitForSelector('#usageTip:visible')
  assert.match(await p.innerText('#usageTip'), /OpenCode Go 额度未知/)
  assert.doesNotMatch(await p.innerText('#usageTip'), /API 费用/)
  b.windows = [
    { name: 'rolling', remaining: 75, minutes: 300, resets_at: 2063414400 },
    { name: 'weekly', remaining: 65, minutes: 10080, resets_at: 2063414400 },
    { name: 'monthly', remaining: 42, resets_at: 2063414400 },
  ]
  b.quota_fresh = true
  await poll()
  assert.match(await p.innerText('#usageTip'), /OpenCode Go 订阅剩余 42%/)
  assert.match(await p.innerText('#usageTip'), /月度 42%/)
  view.budget_editable = true
  for (const width of [375, 1280]) {
    await p.setViewportSize({ width, height: 760 })
    await p.goto(url)
    await choose('min_remaining_percent')
    assert.equal(await p.locator('.windows > div').count(), 3)
    assert.match(await p.innerText('.windows'), /月度/)
    assert.equal((await p.innerText('.windows')).match(/重置/g)?.length, 3)
    assert.ok(await p.locator('.windows').evaluate((n) => n.scrollWidth <= n.clientWidth + 1))
  }
  const refresh = p.locator('#budgetPanel [data-project="quota"]')
  assert.ok(await refresh.isHidden())
  view.manageable = true
  b.quota_fresh = false
  await poll()
  assert.match(await p.innerText('.windows'), /上次剩余 42%/)
  assert.ok(await refresh.isVisible())
  view.state = 'running'
  await poll()
  assert.ok(await refresh.isHidden())
  view.state = 'paused'
  view.manageable = false
  Object.assign(b, { quota_provider: null, min_remaining_percent: 20, windows: [] })
  await p.goto(url)
  await p.waitForSelector('#budgetPanel:visible')
  assert.ok(await p.isHidden('[data-limit="min_remaining_percent"]'))
  // Saved limits change the present action, never an earlier pause or its replay.
  const detail = '本轮已用完 4 次模型调用。可用 resume --extra-turns N 追加'
  const events = run.events.slice(0, 8)
  const cut = events.push({ kind: 'state', id: 9, data: { state: 'blocked', detail }, time: events[0].time })
  Object.assign(view, {
    state: 'blocked',
    detail,
    events,
    event_count: cut,
    delivery: { items: [{ goal: 'root', status: 'blocked' }] },
    actions: ['resume'],
    interactive: true,
    manageable: true,
    budget: { ...b, max_turns: 4, turns: 4, in_flight: 0, hit: ['max_turns'], reason: detail },
  })
  await p.goto('http://localhost/?run=demo&scene=result')
  await p.waitForSelector('#alert [data-action=budget]')
  assert.match(await p.innerText('#alert'), /已用完 4 次/)
  events.push({
    kind: 'budget_changed',
    time: events[0].time,
    id: ++view.event_count,
    data: { previous: { max_turns: 4 }, changes: { max_turns: 6 } },
  })
  Object.assign(view.budget, { max_turns: 6, hit: [], reason: null, version: b.version + 1 })
  await poll()
  await p.waitForSelector('#alert [data-studio=resume]')
  for (const selector of ['#alert', '.pmResult']) {
    assert.match(await p.innerText(selector), /剩余 2 次请求/)
    assert.doesNotMatch(await p.innerText(selector), /已用完|调整预算后/)
  }
  assert.deepEqual(actions, [])
  await Promise.all([p.waitForResponse('**/api/runs/demo/action'), p.click('#alert [data-studio=resume]')])
  assert.deepEqual(actions, [{ action: 'resume', expected_state: 'blocked' }])
  // Prior requests only acquire an account label after a real start. A new
  // profile requires confirmation, including when the budget button resumes.
  const last_account = 'codex:' + 'a'.repeat(20)
  const next_account = 'codex:' + 'b'.repeat(20)
  view.models = {
    editable: true,
    version: 1,
    default: 'astra',
    roles: {},
    choices: ['astra'],
    last_account,
    next_account,
  }
  await poll()
  await p.click('#budget')
  await p.waitForSelector('#usageTip:visible')
  assert.match(await p.innerText('#usageTip'), /上次请求 Codex · AAAAAA/)
  assert.match(await p.innerText('#usageTip'), /下次 Codex · BBBBBB/)
  await p.keyboard.press('Escape')
  const resume = '#alert [data-studio=resume]'
  await p.click(resume)
  await p.waitForSelector('[data-studio=confirmAccount]')
  assert.equal(actions.length, 1)
  await p.click('[data-studio=cancelStop]')
  assert.equal(actions.length, 1)
  await p.click(resume)
  view.models.next_account = 'codex:' + 'c'.repeat(20)
  await poll()
  await p.click('[data-studio=confirmAccount]')
  assert.equal(actions.length, 1)
  view.models.next_account = next_account
  await poll()
  await p.click(resume)
  await Promise.all([p.waitForResponse('**/api/runs/demo/action'), p.click('[data-studio=confirmAccount]')])
  assert.deepEqual(actions.at(-1), {
    action: 'resume',
    expected_state: 'blocked',
    expected_account: next_account,
  })
  view.models.last_account = next_account
  await poll()
  await Promise.all([p.waitForResponse('**/api/runs/demo/action'), p.click(resume)])
  assert.equal(actions.length, 3)
  delete view.models
  Object.assign(view.budget, { hit: ['max_tokens'], reason: 'Token 已用 500，达到上限 500。' })
  await poll()
  assert.match(await p.innerText('#alert'), /Token 已用 500/)
  assert.equal(await p.locator('#alert [data-studio=resume]').count(), 0)
  await p.goto(url)
  await p.waitForSelector('#budgetPanel:visible')
  assert.ok(await p.isHidden('#pmResume'))
  view.actions.push('recheck')
  view.progress = { ...view.progress, ready: [{ id: 'root', action: 'prove' }] }
  await poll()
  await p.waitForSelector('#pmResume:visible')
  assert.equal(await p.innerText('#pmResume'), '仅重验已有候选')
  assert.equal(await p.innerText('#dock [data-studio=recheck]'), '仅重验已有候选')
  assert.equal(await p.locator('#runMenu [data-studio=recheck]').count(), 0)
  assert.match(await p.innerText('#alert'), /不消耗请求/)
  await Promise.all([p.waitForResponse('**/api/runs/demo/action'), p.click('#pmResume')])
  assert.deepEqual(actions.at(-1), { action: 'recheck', expected_state: 'blocked' })
  assert.equal(writes.length, 2)
  await p.goto('http://localhost/?run=demo&event=' + cut)
  await p.waitForSelector('#alert [data-action=journal]')
  assert.match(await p.innerText('#alert'), /已用完 4 次/)
  assert.equal(writes.length, 2)
  // A rejected candidate keeps its first diagnostic visible inside a collapsed budget history.
  const summary = 'Main/Target.lean:5:20  Function expected at'
  const diagnostic = summary + '\n  even_odd_gap x k\n  <b>value</b>'
  const candidate = (kind, data) => {
    const id = ++view.event_count
    events.push({
      kind,
      data: { job: 9, goal: 'root', ...data },
      agent: 'prover:root',
      id,
      time: events[0].time,
    })
    return id
  }
  candidate('assigned', {})
  const failed = candidate('rejected', { detail: summary, diagnostic })
  await p.goto('http://localhost/?run=demo&panel=journal')
  const entry = p.locator(`[data-entry="${failed}"]`)
  if (!(await entry.isVisible())) {
    await p
      .locator('.task')
      .filter({ hasText: 'Function expected at' })
      .first()
      .locator('.taskHeader')
      .click()
  }
  assert.equal(await entry.locator('p').textContent(), summary)
  await entry.locator('[data-detail]').click()
  assert.equal(await entry.locator('p').textContent(), diagnostic)
  assert.equal(await entry.locator('p b').count(), 0)
  await entry.locator('[data-detail]').click()
  assert.equal(await entry.locator('p').textContent(), summary)
  Object.assign(view, {
    state: 'paused',
    actions: ['recheck', 'stop', 'chat'],
    progress: { state: 'done', ready: [], blocked: [] },
    budget: { ...view.budget, hit: [], reason: null },
    detail: '',
  })
  await p.goto('http://localhost/?run=demo')
  assert.equal(await p.innerText('#dock [data-studio=recheck]'), '重验已有成果')
  assert.equal(await p.locator('#dock [data-studio=resume]').count(), 0)
  await Promise.all([p.waitForResponse('**/api/runs/demo/action'), p.click('#dock [data-studio=recheck]')])
  assert.deepEqual(actions.at(-1), { action: 'recheck', expected_state: 'paused' })
  assert.deepEqual(errors, [])
  console.log('Budget editor and responsive playback passed')
} finally {
  await browser.close()
}
