import { chinesePage } from './locale.mjs'
// Offline project picker. Follow a different project's progress while reading a completed run.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
import { run, parallel } from './monitor_timeline.mjs'
import { stateName } from '../tenon_panel/web/model.js'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
const states = [
  'running',
  'completed',
  'paused',
  'blocked',
  'failed',
  'prepared',
  'interrupted',
  'stopped',
  'waiting',
  'starting',
  'pausing',
  'stopping',
  'preparing',
  'setup_failed',
]
const titles = ['等比数列', '自然数加法与序关系的形式化及辅助引理', '二项式定理', '能量估计', '极限的唯一性']
const index = states.map((state, i) => ({
  id: 'project-' + state,
  created: run.events[0].time,
  goal: 'root',
  state: state === 'prepared' ? 'paused' : state,
  prepared: state === 'prepared',
  title: titles[i] || '项目 ' + (i + 1),
  mode: i % 2 ? 'economy' : 'fast',
  statement:
    i === 0 ? '证明定理一，给出有限等比数列的求和公式。' : '证明自然数加法的结合律，并验证所有引理。',
}))
assert.deepEqual(states.toSorted(), Object.keys(stateName).sort())
const errors = []
const parent = '20260102-120000-abcdef1234'
try {
  const p = await chinesePage(browser, { viewport: { width: 1250, height: 840 } })
  p.setDefaultTimeout(5000)
  p.on('pageerror', (e) => errors.push(e.message))
  const local = (route) => {
    const path = new URL(route.request().url()).pathname
    const json = (data) => route.fulfill({ json: data })
    if (path === '/api/runs') return json(index)
    if (path === '/api/projects/update') {
      const { id, changes } = route.request().postDataJSON()
      Object.assign(
        index.find((r) => r.id === id),
        changes,
      )
      return json(changes)
    }
    if (path === '/api/projects/doctor') return json({ issues: [], warnings: [] })
    if (path === '/api/projects/summary')
      return json({
        id: route.request().postDataJSON().id,
        can_export: true,
        delivery_fingerprint: 'current-fingerprint',
        calls: 18,
        charged_calls: 15,
        blocked_calls: 3,
        tokens: 23000,
        missing_usage_calls: 2,
        partial: true,
        ...(route.request().postDataJSON().id === 'project-paused' && {
          usage_scope: 'revision',
          revision: 2,
          calls: 27,
          charged_calls: 2963,
          blocked_calls: 0,
          missing_usage_calls: 1,
          tokens: 618857,
          cumulative_tokens: 120610715,
          meter_incomplete: true,
          issues: 152,
          project_blocks: 3,
          budget_stops: 2,
          quota_stops: 0,
          pending: 0,
          fork: {
            source: parent,
            inherited_turns: 2963,
            inherited_tokens: 120610715,
            turns: 0,
            tokens: 0,
            partial: true,
          },
        }),
        folder: '/test',
        size_bytes: 1024,
        by_role: {
          prover: { requests: 15, model_ms: 65200, api_cents: 34, tokens: 23000 },
          manager: { requests: 3, model_ms: null, tokens: null, api_cents: null, partial: true },
        },
      })
    const item = index.find((r) => path === '/api/runs/' + r.id)
    if (item)
      return json({
        ...run,
        goals: { ...run.goals, root: { ...run.goals.root, proof_current: true, proof_status: 'proved' } },
        ...item,
        ...(item.state === 'completed' ? {} : { events: run.events.slice(0, parallel), delivery: null }),
        ...(item.id === 'project-paused' || item.prepared
          ? {
              revision: item.prepared ? 1 : 3,
              interactive: true,
              actions: ['resume'],
              messages: [],
              events: [{ ...run.events[0], kind: 'prepared', data: {} }],
              started_at: null,
              jobs: [],
            }
          : {}),
      })
    if (path.startsWith('/api/')) return json({ blocks: [] })
    const file = path === '/' ? 'index.html' : path.slice(1)
    if (!/^[a-z0-9]+\.(html|css|js|svg)$/.test(file)) return route.fulfill({ status: 404, json: {} })
    const mime = { js: 'text/javascript', css: 'text/css', html: 'text/html', svg: 'image/svg+xml' }
    return route.fulfill({
      contentType: mime[file.split('.').at(-1)] + '; charset=utf-8',
      body: readFileSync(new URL('../tenon_panel/web/' + file, import.meta.url)),
    })
  }
  await p.route('**/*', local)
  const shot = async (name) => {
    if (process.env.SCREENSHOTS)
      await p.screenshot({
        path: process.env.SCREENSHOTS + '/projects-' + name + '.png',
        animations: 'disabled',
      })
  }
  // Rows use content-visibility:auto, so read their layout after the first paint.
  const afterPaint = () =>
    p.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  // Hold one response until the test releases it, independently of the poll timer.
  const loading = p.locator('.choice[aria-busy=true]')
  const ring = loading.locator('.pmLoading')
  const slowPick = async (id) => {
    const path = '**/api/runs/' + id
    let release
    const gate = new Promise((resolve) => {
      release = resolve
    })
    await p.route(
      path,
      async (route) => ((await gate) ? local(route) : route.fulfill({ status: 503, json: {} })),
      { times: 1 },
    )
    const [request] = await Promise.all([p.waitForRequest(path), p.click('.choice[data-select=' + id + ']')])
    assert.equal(await p.getAttribute('#pick', 'aria-expanded'), 'true')
    assert.ok(await ring.isVisible())
    assert.equal(await loading.getAttribute('data-select'), id)
    assert.equal(await p.locator('.choice .pmLoading').count(), 1)
    return async (success = true) => {
      release(success)
      await (await request.response())?.finished()
    }
  }
  const checkIdle = async () => {
    assert.ok(await p.locator('#sheet.pick').isVisible())
    assert.equal(await loading.count(), 0)
    assert.equal(await p.locator('.choice .pmLoading').count(), 0)
  }
  // A revised, paused project also has an empty journal except for "prepared".
  // The header and both rows must agree regardless of selection.
  await p.goto('http://localhost/?run=project-paused')
  await p.waitForSelector('#pick .projectState[aria-label="已暂停"]')
  await p.click('#pick')
  await p.click('[data-filter=held]')
  for (const [key, status] of [
    ['prepared', '待启动'],
    ['paused', '已暂停'],
  ]) {
    await p.click(`.choice[data-select=project-${key}]`)
    await p.waitForSelector(`#pick .projectState[aria-label="${status}"]`)
    assert.equal(await p.textContent('.choice[data-select=project-prepared] .projectState'), '待启动')
    assert.equal(await p.textContent('.choice[data-select=project-paused] .projectState'), '已暂停')
  }
  await p.click('[data-filter=all]')
  await p.goto('http://localhost/?run=project-completed')
  await p.waitForSelector('#pick .projectState[data-tone=done]')
  await p.click('#pick')
  await p.waitForSelector('.choice[aria-pressed=true]')
  await afterPaint()
  assert.equal(await p.locator('.choice .projectState').count(), states.length)
  assert.equal(await p.textContent('.choice[aria-pressed=true] .projectState'), '已证明')
  const current = p.locator('.choice[aria-pressed=true]')
  assert.doesNotMatch(await current.innerText(), /当前|经济|效率/)
  assert.equal(await current.locator('.choiceTitle').innerText(), titles[1])
  assert.notEqual(
    await current.locator('.choiceTitle').evaluate((e) => getComputedStyle(e).color),
    await p
      .locator('.choice .choiceTitle')
      .first()
      .evaluate((e) => getComputedStyle(e).color),
  )
  assert.equal(await p.locator('.choice .pmStatus .projectState').count(), states.length)
  assert.equal(await p.locator('.choiceTitle svg, .choice small, .choice time').count(), 0)
  const preview = p.locator('#projectPreview')
  const waves = p.locator('#choices .activityGlyph')
  assert.equal(await waves.count(), 2)
  assert.equal(await p.locator('.choice .projectState:has-text("准备失败")').count(), 1)
  const wave = waves.first()
  assert.equal(await wave.evaluate((el) => el.closest('button').getAttribute('aria-pressed')), 'false')
  const animation = () => wave.evaluate((el) => el.getAnimations({ subtree: true }).length)
  assert.ok((await animation()) > 0)
  await p.waitForTimeout(250)
  assert.match(await current.innerText(), /已证明/)
  await shot('desktop')
  await p.emulateMedia({ reducedMotion: 'reduce' })
  assert.equal(await animation(), 0)
  for (const width of [1000, 961, 821, 820, 390, 320]) {
    await p.setViewportSize({ width, height: 760 })
    await p.waitForTimeout(80)
    assert.deepEqual(
      await p.evaluate(() =>
        [...document.querySelectorAll('header,#pick,#sheetBody,.choice,.pmStatus')]
          .filter((e) => e.scrollWidth > e.clientWidth + 1)
          .map((e) => e.className || e.id),
      ),
      [],
      'overflow at ' + width,
    )
    assert.match(await current.innerText(), /已证明/)
    if (width === 320) await shot('mobile')
  }
  await p.fill('#search', '运行中')
  assert.equal(await p.locator('.choice').count(), 1)
  await p.fill('#search', '等比')
  await p.focus('.choice')
  index[0].state = 'paused'
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await p.waitForSelector('.choice .projectState:has-text("已暂停")')
  assert.equal(await p.inputValue('#search'), '等比')
  assert.equal(await p.locator('.choice:focus').count(), 1)
  // Reduced motion keeps the loading indicator visible without spinning.
  const first = await slowPick('project-running')
  assert.equal(await ring.evaluate((el) => el.getAnimations({ subtree: true }).length), 0)
  await first()
  await p.waitForSelector('#pick .projectState[data-tone=hold]')
  await checkIdle()
  assert.equal(await p.inputValue('#search'), '等比')
  assert.equal(await current.getAttribute('data-select'), 'project-running')
  assert.equal(new URL(p.url()).searchParams.get('run'), 'project-running')
  index[0].state = 'running'
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await p.waitForSelector('#pick .activityGlyph')
  assert.equal(await p.textContent('.choice[aria-pressed=true] .projectState'), '运行中')
  assert.doesNotMatch(await current.innerText(), /当前/)
  // All requests remain intercepted. Exercise the interactive layout without opening Finder.
  Object.assign(index[1], {
    interactive: true,
    manageable: true,
    actions: [],
    messages: [],
    title: titles[1] + '，包括交换律、结合律和加法对不等式的保序性',
  })
  Object.assign(index[2], { favorite: true, archived: true, copy_source: parent })
  index[3].copy_source = parent
  index[3].verdict = 'refuted'
  await p.goto('http://localhost/?run=project-completed&scene=result')
  await p.waitForSelector('.pmResult [data-project=export]')
  assert.match(await p.innerText('.resultHeading time'), /^\d+:\d\d:\d\d$/)
  assert.doesNotMatch(await p.innerText('.pmResult'), /项目标|个命题已证明/)
  // A transition suspends the current delivery, including late responses.
  const delivery = 'http://localhost/?run=project-completed&scene=result'
  const reportButton = p.locator('.pmResult [data-project=summary]')
  const exportButton = p.locator('.pmResult [data-project=export]')
  const popup = p.locator('#projectDialog[open]')
  await p.setViewportSize({ width: 1190, height: 740 })
  await p.click('#pick')
  const failedSwitch = await slowPick('project-blocked')
  assert.ok(await reportButton.isDisabled())
  assert.ok(await exportButton.isDisabled())
  await failedSwitch(false)
  await p.waitForSelector('.pmResult [data-project=export]:enabled')
  await checkIdle()
  const switchWhileOpen = async () => {
    // Simulate programmatic navigation while the dialog is modal.
    await p.dispatchEvent('.choice[data-select=project-blocked]', 'click')
    await p.waitForSelector('.choice[data-select=project-blocked][aria-pressed=true]')
    await popup.waitFor({ state: 'hidden' })
  }
  const intercept = async (endpoint, action) => {
    let finish
    const held = new Promise((resolve) => {
      finish = resolve
    })
    const path = '**/api/projects/' + endpoint
    await p.route(
      path,
      async (route) => {
        await held
        if (endpoint === 'summary') await local(route)
        else await route.fulfill({ contentType: 'application/zip', body: 'late file' })
      },
      { times: 1 },
    )
    const [request] = await Promise.all([p.waitForRequest(path), action.click()])
    return async () => {
      finish()
      await (await request.response()).finished()
      await afterPaint()
      assert.equal(await popup.count(), 0)
      return request.postDataJSON()
    }
  }
  const lateReport = await intercept('summary', reportButton)
  await switchWhileOpen()
  await lateReport()
  await p.click('.choice[data-select=project-completed]')
  await exportButton.waitFor()
  await exportButton.click()
  await p.waitForSelector('.pmDownloads')
  assert.ok((await popup.innerText()).includes(index[1].title))
  await shot('export-lock')
  const downloads = []
  p.on('download', (download) => downloads.push(download.suggestedFilename()))
  const lateArchive = await intercept('export', popup.locator('[data-project=full]'))
  await switchWhileOpen()
  const data = await lateArchive()
  assert.equal(data.id, 'project-completed')
  assert.equal(data.expected_revision, 1)
  assert.equal(data.expected_fingerprint, 'current-fingerprint')
  assert.deepEqual(downloads, [])
  // The picker still allows explicit reports for another project.
  await p.hover('.choice[data-select=project-completed]')
  await p.click('#choices .pmMore[data-id=project-completed]')
  await p.click('#projectMenu [data-project=summary]')
  await popup.locator('table').waitFor()
  assert.ok((await popup.innerText()).includes(index[1].title))
  await p.goto(delivery)
  await exportButton.waitFor()
  // A revised delivery under the same ID also invalidates the original dialog.
  await exportButton.click()
  await popup.locator('.pmDownloads').waitFor()
  index[1].revision = 2
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await popup.waitFor({ state: 'hidden' })
  delete index[1].revision
  await p.goto(delivery)
  await exportButton.waitFor()
  const item = p.locator('.pmItem:has([data-select=project-completed])')
  const more = item.locator('.pmMore')
  const menu = p.locator('#projectMenu[popover]:popover-open')
  const favorite = item.locator('.pmTools [data-project=favorite]')
  const archive = item.locator('.pmTools [data-project=archived]')
  const exposed = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  for (const width of [1190, 375, 320]) {
    await p.emulateMedia({ reducedMotion: width === 1190 ? 'no-preference' : 'reduce' })
    await p.setViewportSize({ width, height: 740 })
    const singleRow = (els) => new Set(els.map((el) => Math.round(el.getBoundingClientRect().top))).size === 1
    assert.equal(
      await p.locator('.pmLinks').evaluate((row) => {
        const buttons = [...row.querySelectorAll('button')].filter((b) => b.offsetWidth)
        const { left, right } = row.getBoundingClientRect()
        try {
          for (let count = buttons.length; count; count--) {
            const boxes = buttons.slice(0, count).map((b) => b.getBoundingClientRect())
            let prior
            for (const top of new Set(boxes.map((r) => r.top))) {
              const group = boxes.filter((r) => r.top === top)
              if (
                Math.abs(group[0].left + group.at(-1).right - left - right) > 2 ||
                group[0].left < left - 1 ||
                group.at(-1).right > right + 1
              )
                return false
              if (prior && top < prior.bottom) return false
              if (!group.every((r) => Math.abs(r.width - boxes[0].width) < 1)) return false
              prior = group[0]
            }
            if (
              !buttons.slice(0, count).every((b) => {
                const style = getComputedStyle(b)
                return (
                  style.alignItems === 'center' &&
                  style.justifyContent === 'center' &&
                  b.scrollWidth <= b.clientWidth + 1
                )
              })
            )
              return false
            buttons[count - 1].hidden = true
          }
          return buttons.length >= 3
        } finally {
          for (const b of buttons) b.hidden = false
        }
      }),
      true,
      'delivery actions at ' + width,
    )
    await p.click('#pick')
    if (width === 1190) {
      await item.locator('.choice').hover()
      // The drawer may finish scrolling a frame after the pointer enters.
      await p.locator('#projectList').dispatchEvent('scroll')
      await preview.waitFor()
      assert.match(await preview.innerText(), /经济/)
      assert.match(await preview.innerText(), /未收藏/)
      assert.match(await preview.innerText(), /已证明/)
      assert.match(await preview.innerText(), /\d{2}\s*月\s*\d{2}\s*日\s*\d\d:\d\d:\d\d/)
      assert.ok(
        await preview.evaluate(
          (el) =>
            el.getBoundingClientRect().right <= document.getElementById('sheet').getBoundingClientRect().left,
        ),
      )
      await shot('preview')
      await p.hover('#search')
      await preview.waitFor({ state: 'hidden' })
    }
    await p.click('[data-filter=done]')
    await afterPaint()
    assert.ok(
      await p.evaluate(() => {
        const top = document.querySelector('.shelfControls').getBoundingClientRect().bottom
        const row = document.querySelector('#choices .choice')
        const rect = row.getBoundingClientRect()
        return rect.top >= top && row.contains(document.elementFromPoint(rect.left + 12, rect.top + 5))
      }),
      'first result must not be covered by filters',
    )
    // A catalog-only legacy verdict cannot establish that its evidence is still current.
    assert.equal(await p.locator('#choices .choice[data-select=project-blocked]').count(), 0)
    await p.click('[data-filter=held]')
    assert.equal(
      await p.locator('#choices .choice[data-select=project-blocked] .projectState').textContent(),
      '待复核',
    )
    await p.click('[data-filter=star]')
    assert.equal(await p.locator('.pmFilters button').evaluateAll(singleRow), true, 'filters at ' + width)
    const empty = p.locator('#choices .noResults')
    await empty.waitFor()
    assert.ok(
      await empty.evaluate((el) => {
        const box = el.getBoundingClientRect(),
          line = document.querySelector('.pmFilters').getBoundingClientRect()
        const icon = el.querySelector('svg').getBoundingClientRect()
        return (
          icon.top - line.bottom >= 18 &&
          Math.abs(box.left - line.left) < 1 &&
          Math.abs(box.right - line.right) < 1
        )
      }),
    )
    await p.click('[data-filter=archive]')
    const archived = p.locator('#choices .choice')
    assert.equal(await archived.count(), 1)
    await archived.hover()
    await preview.waitFor()
    assert.match(await preview.innerText(), /已收藏/)
    assert.match(await preview.innerText(), /效率/)
    assert.equal(await archived.locator('.pmMeta').count(), 0)
    await p.click('[data-filter=all]')
    await p.hover('#search')
    const title = item.locator('.choiceTitle')
    await title.waitFor()
    // Let the picker scroll a partly visible row into view before measuring it.
    await item.scrollIntoViewIfNeeded()
    const settle = () =>
      item.evaluate(async (el) => {
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
        await Promise.allSettled(
          el
            .getAnimations({ subtree: true })
            .filter((a) => Number.isFinite(a.effect.getComputedTiming().endTime))
            .map((a) => a.finished),
        )
      })
    await settle()
    const before = await title.boundingBox()
    assert.equal(await more.evaluate(exposed), false)
    await p.mouse.move(before.x + before.width / 2, before.y + before.height / 2)
    await settle()
    assert.ok(await more.evaluate(exposed))
    const hovered = await title.boundingBox()
    assert.ok(
      await title.evaluate((el) => {
        const style = getComputedStyle(el)
        return (
          el.scrollWidth > el.clientWidth &&
          style.whiteSpace === 'nowrap' &&
          style.textOverflow === 'ellipsis'
        )
      }),
      'long title must truncate on one line',
    )
    const actions = await item.locator('.pmTools').boundingBox()
    assert.equal(await item.locator('.pmStatus').evaluate(exposed), false)
    assert.deepEqual(before, hovered, 'hover should leave the title width unchanged')
    assert.ok(hovered.x + hovered.width <= actions.x, 'title overlaps actions')
    assert.deepEqual(hovered, { ...before, width: hovered.width }, 'hover shifted the title')
    assert.ok(
      await item.evaluate((el) => {
        const row = el.getBoundingClientRect()
        return [...el.querySelectorAll('.pmTools button')].every((button) => {
          const box = button.getBoundingClientRect()
          return !box.width || Math.abs(box.y + box.height / 2 - row.y - row.height / 2) < 1
        })
      }),
      'actions must be vertically centered in the project row',
    )
    await p.hover('#search')
    await settle()
    assert.equal(await more.evaluate(exposed), false)
    assert.deepEqual(await title.boundingBox(), before, 'title did not expand after leaving the row')
    await item.hover()
    await settle()
    if (width === 1190) {
      assert.ok(await favorite.evaluate(exposed))
      assert.ok(await archive.evaluate(exposed))
      assert.deepEqual(
        await item.locator('.pmTools button').evaluateAll((els) => els.map((b) => b.dataset.project)),
        ['favorite', 'archived', 'menu'],
      )
      assert.equal(await favorite.getAttribute('aria-pressed'), 'false')
      await favorite.click()
      await item.locator('[data-project=favorite][aria-pressed=true]').waitFor()
      assert.equal(await favorite.getAttribute('aria-pressed'), 'true')
      assert.equal(await menu.count(), 0)
      await favorite.click()
      await item.locator('[data-project=favorite][aria-pressed=false]').waitFor()
      assert.equal(await favorite.getAttribute('aria-pressed'), 'false')
      await p.hover('#search')
      await current.focus()
      await p.keyboard.press('Tab')
      await settle()
      assert.ok(await favorite.evaluate((el) => el === document.activeElement))
      assert.ok(await favorite.evaluate(exposed))
      assert.ok(await p.isDisabled('.pmTools [data-project=archived][data-id=project-running]'))
    } else {
      assert.ok(await favorite.isHidden())
      assert.ok(await archive.isHidden())
    }
    await more.click()
    await menu.waitFor()
    await menu.hover()
    await settle()
    assert.ok(await more.evaluate(exposed))
    assert.equal(
      (await title.boundingBox()).width,
      hovered.width,
      'menu must keep the actions visible beside the title',
    )
    assert.equal(await more.getAttribute('aria-expanded'), 'true')
    assert.equal(await p.locator('#projectDialog[open]').count(), 0)
    assert.ok(
      await menu.evaluate((el) => {
        const box = el.getBoundingClientRect()
        return box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight
      }),
    )
    for (const action of ['favorite', 'archived'])
      assert.equal(await menu.locator('[data-project=' + action + ']').isVisible(), width < 1190)
    await shot('menu-' + width)
    if (width === 1190) {
      // A poll can replace the trigger while a menu is open.
      const details = menu.locator('[data-project=info]')
      await details.focus()
      index[0].state = 'paused'
      await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await p.waitForSelector('[data-select=project-running] .projectState[data-tone=hold]')
      assert.ok(await menu.isVisible())
      assert.ok(await details.evaluate((el) => el === document.activeElement))
      assert.equal(await more.getAttribute('aria-expanded'), 'true')
      const resize = (key) => p.dispatchEvent('#splitter', 'keydown', { key, shiftKey: true })
      await resize('ArrowRight')
      await menu.locator('[data-project=favorite]').waitFor()
      await resize('ArrowLeft')
      await menu.locator('[data-project=favorite]').waitFor({ state: 'detached' })
      assert.ok(await details.evaluate((el) => el === document.activeElement))
      index[0].state = 'running'
    }
    await p.keyboard.press('Escape')
    await menu.waitFor({ state: 'detached' })
    assert.ok(await item.isVisible())
    assert.equal(await more.getAttribute('aria-expanded'), 'false')
    assert.ok(await more.evaluate((el) => el === document.activeElement))
    await item.hover()
    await more.click()
    await menu.locator('[data-project=summary]').click()
    const report = p.locator('#projectDialog table')
    await report.waitFor()
    assert.match(await report.locator('tr:has-text("请求尝试")').innerText(), /18\s*计入预算 15\s*本地拦截 3/)
    assert.match(await report.innerText(), /23,000\s*2 次缺计量/)
    await shot('requests-' + width)
    const prover = report.locator('tr:has-text("Prover")')
    await prover.scrollIntoViewIfNeeded()
    assert.match(await prover.innerText(), /15 次\s*00:01:05\s*23,000 Token\s*¥0.34/)
    const missing = await report.locator('tr:has-text("Manager")').innerText()
    assert.match(missing, /记录不完整/)
    assert.doesNotMatch(missing, /¥/)
    assert(await report.evaluate((table) => table.parentNode.scrollWidth <= table.parentNode.clientWidth))
    await shot('role-usage-' + width)
    await p.keyboard.press('Escape')
    await item.hover()
    await more.click()
    await menu.locator('[data-project=compare]').click()
    const compare = p.locator('#projectDialog [name=compare]')
    for (const q of [parent, parent.slice(-6)]) {
      await compare.fill(q)
      assert.equal(await p.locator('.pmList [data-project=pair]').count(), 2)
      assert.match(
        await p.innerText('.pmList [data-id=project-paused]'),
        new RegExp('已归档\\s*继承自 ' + parent.slice(-6)),
      )
      assert.doesNotMatch(await p.innerText('.pmList [data-id=project-blocked]'), /已归档/)
    }
    await shot('origins-' + width)
    assert.ok(await p.locator('.pmList [data-id=project-paused]').evaluate((el) => el.offsetHeight < 105))
    await p.click('.pmList [data-id=project-paused]')
    await report.waitFor()
    assert.match(await report.locator('thead').innerText(), /已归档/)
    const result = await report.innerText()
    assert.match(result, /累计计入预算.*2,963/)
    assert.match(result, /累计 Token.*≥ 120,610,715/)
    assert.match(result, /本版 27/)
    assert.match(result, /本版 618,857\s*1 次缺计量/)
    assert.match(result, /运行效率[\s\S]*项目受阻.*3/)
    assert.match(result, /目标问题记录.*152/)
    assert.doesNotMatch(result, /历史受阻事件|额度读取失败/)
    for (const [key, n] of Object.entries({ issues: 152, project_blocks: 3, budget_stops: 2 })) {
      const link = report.locator('[data-project=journal][data-metric=' + key + ']')
      assert.equal(await link.getAttribute('data-id'), 'project-paused')
      assert.equal(await link.textContent(), String(n))
    }
    assert.doesNotMatch(result, /已解决/)
    assert(await report.evaluate((table) => table.parentNode.scrollWidth <= table.parentNode.clientWidth))
    await shot('compare-' + width)
    await p.keyboard.press('Escape')
    await item.hover()
    await more.click()
    await menu.locator('[data-project=info]').click()
    await menu.waitFor({ state: 'detached' })
    await p.click('[data-project=doctor]')
    await p.hover('#projectDialog [data-project=folder]')
    assert.ok(
      await p.locator('#projectDialog .pmHealth').evaluate((el) => {
        const top = el.getBoundingClientRect()
        const header = el.closest('dialog').querySelector('.pmHead').getBoundingClientRect()
        const action = el.parentElement.querySelector('button').getBoundingClientRect()
        return top.top - header.bottom <= 26 && top.top - header.bottom >= 12 && action.top - top.bottom >= 12
      }),
    )
    await p.keyboard.press('Escape')
    await p.click('#close')
  }
  delete index[3].verdict
  // Keep the same filtered, scrolled list across a failure, a retry and a late response.
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.setViewportSize({ width: 1190, height: 439 })
  await p.goto('http://localhost/?run=project-completed&event=' + parallel)
  await p.waitForSelector('body[data-frozen] #seek')
  await p.click('#pick')
  await p.click('[data-filter=held]')
  await p.fill('#search', '自然数')
  await afterPaint()
  await p
    .locator('.choice[data-select=project-waiting]')
    .evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const picker = () =>
    p.locator('#sheet.pick #sheetBody').evaluate((el) => ({
      y: el.getBoundingClientRect().top,
      query: el.querySelector('#search').value,
      filter: el.querySelector('[data-filter][aria-pressed=true]').dataset.filter,
      top: el.querySelector('#projectList').scrollTop,
    }))
  const position = await picker(),
    original = p.url()
  assert.ok(position.top > 0)
  assert.equal(position.filter, 'held')
  assert.equal(position.query, '自然数')
  const failed = await slowPick('project-waiting')
  assert.deepEqual(await picker(), position)
  assert.ok(
    await ring.evaluate((el) => el.getAnimations().some((a) => a.playState === 'running')),
    'the paused replay must not pause the loading indicator',
  )
  await shot('loading')
  await failed(false)
  await p.waitForSelector('#toast:has-text("加载失败")')
  await checkIdle()
  assert.deepEqual(await picker(), position)
  assert.equal(p.url(), original)
  assert.ok(await p.locator('#pick .projectState[aria-label="回放"]').isVisible())
  assert.ok(await p.locator('body[data-frozen]').count())
  assert.equal(new URL(p.url()).searchParams.get('event'), String(parallel))
  const older = await slowPick('project-interrupted')
  const newer = await slowPick('project-waiting')
  assert.deepEqual(await picker(), position)
  await newer()
  await p.waitForSelector('.choice[data-select=project-waiting][aria-pressed=true]')
  await checkIdle()
  assert.deepEqual(await picker(), position)
  await older()
  await afterPaint()
  await checkIdle()
  assert.deepEqual(await picker(), position)
  assert.equal(await current.getAttribute('data-select'), 'project-waiting')
  assert.equal(new URL(p.url()).searchParams.get('run'), 'project-waiting')
  assert.equal(await p.textContent('#pick .projectState'), '待决定')
  await p.click('#close')
  assert.ok(await p.locator('#sheet').isHidden())
  // A touch device has no hover gesture. The trigger must be discoverable before a tap.
  const touch = await chinesePage(browser, {
    viewport: { width: 375, height: 740 },
    hasTouch: true,
    reducedMotion: 'reduce',
  })
  touch.setDefaultTimeout(5000)
  touch.on('pageerror', (e) => errors.push(e.message))
  await touch.route('**/*', local)
  await touch.goto('http://localhost/?run=project-completed&scene=result')
  await touch.waitForSelector('.pmResult [data-project=export]')
  await touch.tap('#journal')
  assert.equal(await touch.getAttribute('#journal', 'aria-expanded'), 'true')
  assert.ok(await touch.locator('#journal span').isHidden())
  assert.ok(await touch.locator('#sheet.journal[aria-modal=true] #heading').isVisible())
  await touch.tap('#close')
  await touch.tap('#pick')
  assert.ok(await touch.locator('#journal span').isHidden())
  const trigger = touch.locator('.pmMore[data-id=project-running]')
  await trigger.waitFor()
  assert.ok(await trigger.evaluate(exposed))
  await trigger.tap()
  await touch.waitForSelector('#projectMenu:popover-open [data-project=favorite]')
  // The menu opens above the button, leaving the left side of search exposed.
  await touch.tap('#search', { position: { x: 12, y: 10 } })
  await touch.waitForSelector('#projectMenu:popover-open', { state: 'detached' })
  assert.ok(await trigger.isVisible())
  await touch.tap('.choice[data-select=project-running]')
  await touch.waitForSelector('#pick .activityGlyph')
  assert.ok(
    await touch.locator('#sheet.pick .choice[data-select=project-running][aria-pressed=true]').isVisible(),
  )
  await touch.tap('#close')
  assert.ok(await touch.locator('#sheet').isHidden())
  await touch.close()
  // A partial audit can succeed while every requested conclusion is blocked.
  const blocked = index.find((i) => i.state === 'blocked')
  const events = run.events.map((e) =>
    e.kind === 'verified'
      ? { ...e, kind: 'partial_verified' }
      : e.kind === 'state' && e.data.state === 'completed'
        ? { ...e, data: { state: 'blocked' } }
        : e,
  )
  const sent = []
  await p.route('**/api/runs/*/action', (r) => {
    sent.push(r.request().postDataJSON())
    return r.fulfill({ json: { ok: true } })
  })
  await p.route('**/api/runs/' + blocked.id, (r) =>
    r.fulfill({
      json: {
        ...run,
        ...blocked,
        events,
        goals: { ...run.goals, root: { ...run.goals.root, proof_status: 'pending', proof_current: false } },
        interactive: true,
        actions: ['resume', 'recheck', 'stop'],
        progress: { ready: [], blocked: [{ id: 'root' }] },
        delivery: { accepted: false, items: [{ goal: 'root', status: 'blocked', reason: '依赖受阻' }] },
      },
    }),
  )
  await p.goto('http://localhost/?run=' + blocked.id + '&scene=result')
  assert.equal(await p.locator('.pmResult h1').innerText(), '目标受阻')
  await p.click('#journal')
  const brief = p.locator('.journalBrief')
  await brief.locator('[data-reason-link]').waitFor()
  assert.match(await brief.innerText(), /已证明 0\/1.*受阻原因/s)
  assert.ok(await p.isHidden('#journalReviewList'))
  await brief.locator('[data-reason-link]').press('Enter')
  await p.waitForSelector('#sheet.node')
  assert.match(await p.innerText('#sheet.node'), /依赖受阻/)
  await p.click('#back')
  assert.ok(await p.isHidden('#journalReviewList'))
  await p.click('#close')
  const primary = p.locator('#dock [data-studio=resume]'),
    recheck = p.locator('#runMenu [data-studio=recheck]')
  assert.equal(await primary.innerText(), '继续证明')
  await p.click('#moreRun')
  assert.equal(await recheck.innerText(), '重验已有成果')
  await shot('blocked-menu')
  await p.click('#runMenu [data-studio=blocked]')
  await p.waitForSelector('#sheet.claims [data-claim-tab=blocked][aria-pressed=true]')
  assert.equal(await p.locator('.claimResult').count(), 1)
  const blockedRow = p.locator('.claimResult[data-node=root]')
  assert.match(await blockedRow.innerText(), /依赖受阻/)
  await shot('blocked-list')
  await blockedRow.click()
  await p.waitForSelector('#sheet.node')
  await p.click('#close')
  await p.click('#moreRun')
  await recheck.click()
  await primary.click()
  await p.waitForSelector('#dock [data-studio=resume]:enabled')
  assert.deepEqual(sent, [
    { action: 'recheck', expected_state: 'blocked' },
    { action: 'resume', expected_state: 'blocked' },
  ])
  const paused = index.find((i) => i.state === 'paused')
  const checks = events.slice(
    0,
    events.findIndex((e) => e.kind === 'partial_verified'),
  )
  const add = (kind, data) => checks.push({ id: checks.length + 1, time: checks.at(-1).time, kind, data })
  add('verification_progress', { phase: 'downstream', partial: true, total: 2, done: 1, attempt: 1 })
  add('state', { state: 'paused' })
  await p.route('**/api/runs/' + paused.id, (r) =>
    r.fulfill({
      json: {
        ...run,
        ...paused,
        events: checks,
        interactive: true,
        actions: ['resume', 'recheck'],
        delivery: null,
        progress: { ready: [], blocked: [{ id: 'root' }] },
      },
    }),
  )
  await p.goto('http://localhost/?run=' + paused.id)
  assert.equal(await primary.innerText(), '继续证明')
  await p.click('#moreRun')
  assert.equal(await recheck.innerText(), '继续重验已有成果')
  assert.equal(await p.locator('#runMenu [data-studio=stop]').count(), 0)
  await p.setViewportSize({ width: 375, height: 720 })
  await shot('paused-recheck')
  await recheck.click()
  await p.waitForSelector('#dock [data-studio=resume]:enabled')
  assert.deepEqual(sent.at(-1), { action: 'recheck', expected_state: 'paused' })
  await p.route('**/api/runs/' + paused.id, (r) =>
    r.fulfill({
      json: {
        ...run,
        ...paused,
        events: checks.slice(0, -2),
        interactive: true,
        actions: ['resume', 'stop'],
        delivery: null,
        progress: { ready: [{ id: 'ready' }], blocked: [{ id: 'root' }] },
      },
    }),
  )
  await p.reload()
  assert.equal(await primary.innerText(), '继续')
  await p.click('#moreRun')
  assert.equal(await recheck.count(), 0)
  // Recovery records share the journal and keep their individual links.
  const recovered = events.slice(0, -1)
  for (const [kind, agent, data] of [
    ['route_wait', 'manager:root', { goal: 'root', waiting_for: ['b'], detail: '旧路线仍有在途任务' }],
    ['route_resumed', 'system:scheduler', { goal: 'root', detail: '交接完成' }],
    ['refutation_reconnected', 'system:scheduler', { goal: 'a', parent: 'root', detail: '恢复否定检验' }],
    ['branch_reopened', 'system:scheduler', { goal: 'a', detail: '资料已补全' }],
    ['branch_reopened', 'system:scheduler', { goal: 'root', detail: '下级已恢复' }],
    ['partial_unchanged', 'system:verifier', { detail: '已有成果未变化，暂无可派发任务' }],
    ['state', null, { state: 'blocked' }],
  ])
    recovered.push({ id: recovered.length + 1, time: events[0].time, kind, agent, data })
  await p.route('**/api/runs/' + blocked.id, (r) =>
    r.fulfill({ json: { ...run, ...blocked, events: recovered, delivery: null } }),
  )
  await p.goto('http://localhost/?run=' + blocked.id + '&panel=journal')
  const reopened = p.locator('#historyList .task').filter({ hasText: '恢复 2 个分支' })
  assert.match(await reopened.innerText(), /Tenon/)
  await reopened.locator('.taskHeader').click()
  assert.equal(await reopened.locator('.events [data-node]').count(), 2)
  assert.match(await p.locator('#historyList').innerText(), /无需重复核验/)
  assert.doesNotMatch(await p.locator('#historyList').innerText(), /system:scheduler/)
  await shot('recovery-journal')
  assert.deepEqual(errors, [])
  console.log(
    'Project states, switching, failure recovery, live updates, search, responsive sizing and reduced motion passed',
  )
} finally {
  await browser.close()
}
