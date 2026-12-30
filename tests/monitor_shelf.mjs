// Isolated picker. No project endpoints or files outside the synthetic origin.
import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { homeFixture } from './home_fixture.mjs'
import { chinesePage } from './locale.mjs'
const browser = process.env.TEST_WEBKIT
  ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH })
  : await chromium.launch()
const touch = !!process.env.TEST_TOUCH && !process.env.TEST_WEBKIT
const p = await chinesePage(browser, {
  hasTouch: touch,
  viewport: touch ? { width: 820, height: 960 } : { width: 1130, height: 760 },
})
p.on('pageerror', (e) => console.error(e.stack))
const rows = [
  '函数的单调性',
  '曲线的参数形式',
  '集合与映射',
  '数列收敛性',
  '序列求和',
  '向量空间',
  '微积分札记',
  '归档笔记',
].map((title, i) => ({
  id: 'row' + i,
  title,
  favorite: i === 1,
  archived: i === 7,
  state: ['paused', 'blocked', 'blocked', 'completed', 'paused', 'running', 'paused', 'paused'][i],
  created: '2026-12-01T10:00:00Z',
  updated: '2026-12-01T12:00:00Z',
  refutation_record: [true, true, undefined, undefined, false][i],
  outcome: [
    { counts: { proved: 3, refuted: 1 }, total: 4 },
    { counts: { refuted: 1 }, total: 1 },
    { counts: { refuted: 1, blocked: 1 }, total: 2 },
    { counts: { proved: 3 }, total: 3 },
    { review: true },
  ][i],
}))
const groups = ['基础', '分析', '代数'].map((name, i) => ({
  name,
  id: String(i + 1).repeat(32),
  color: ['amber', 'blue', 'teal'][i],
  description: '',
  icon: 'collection',
}))
const [a, b, c] = groups.map((g) => g.id)
const members = { row0: b, row1: b, row2: a, row3: a, row4: c }
let shelf = { groups, members, order: [a, b, c], unassigned_at: 3, version: 1, sort: 'recent' }
let reject = false,
  failStar = false,
  old
const { requests, errors } = await homeFixture(p, {
  capabilities: { collections: true, purge: true, targetOutcomes: true },
  api(path, body, route) {
    if (path === '/api/runs')
      return route.request().url().includes('outcomes=') ? rows : rows.map(({ outcome, ...item }) => item)
    if (path === '/api/purge' && body.action === 'status') return { jobs: [] }
    if (path === '/api/projects/update') {
      if (failStar && body.id === 'row2')
        return route.fulfill({ status: 409, json: { error: '已更新' } }).then(() => false)
      assert.deepEqual(body.changes, { favorite: true })
      Object.assign(
        rows.find((r) => r.id === body.id),
        body.changes,
      )
      return body.changes
    }
    if (path === '/api/collections') {
      if (body.action === 'list') return shelf
      if (body.action === 'undo') {
        shelf = { ...old, version: shelf.version + 1 }
        return shelf
      }
      assert.equal(body.action, 'sort')
      assert.equal(body.version, shelf.version)
      if (reject) return route.fulfill({ status: 409, json: { error: '请刷新后重试' } }).then(() => false)
      if (body.order) {
        old = shelf
        assert.deepEqual([...body.order].sort(), [a, b, c])
      }
      shelf = {
        ...shelf,
        version: shelf.version + 1,
        sort: body.sort,
        order: body.order || shelf.order,
        unassigned_at: body.unassigned_at ?? shelf.unassigned_at,
        undo: body.order ? 'saved' : shelf.undo,
      }
      return shelf
    }
  },
})
const shot = async (name) => {
  if (process.env.SCREENSHOTS)
    await p.screenshot({ animations: 'disabled', path: process.env.SCREENSHOTS + '/' + name + '.png' })
}
const tab = (key) => p.click('[data-filter="' + key + '"]')
const row = (id) => p.locator('#choices [data-select="row' + id + '"]')
const grip = (id) => p.locator('[data-grip="' + id + '"]')
const order = () => p.locator('.clToggle').evaluateAll((els) => els.map((e) => e.dataset.id))
const show = async () => {
  await p.goto('http://tenon.test/')
  await p.waitForSelector('#ownerText')
  await p.click('#pick')
  await p.waitForSelector('#clFooter button')
}
const field = async (name, v) =>
  p.locator('[data-cl-field=' + name + ']').evaluate((el, v) => {
    el.value = v
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }, v)
const settle = async (first) =>
  p.waitForFunction((id) => document.querySelector('.clToggle')?.dataset.id === id, first)
try {
  await show()
  await p.waitForSelector('#choices [data-select=row0] .projectState[data-tone=hold]')
  for (const [i, text] of ['含证伪', '已证伪', '受阻中', '已证明', '待复核'].entries())
    assert.equal(await row(i).locator('.projectState').textContent(), text)
  for (const [i, tone] of ['hold', 'refuted', 'hold', 'done', 'hold'].entries())
    assert.equal(await row(i).locator('.projectState').getAttribute('data-tone'), tone)
  assert.equal(
    await row(0).locator('.projectState svg').innerHTML(),
    await row(2).locator('.projectState svg').innerHTML(),
  )
  await shot('rows')
  await tab('done')
  assert.equal(await p.locator('#choices .choice').count(), 3)
  await field('filter', 'proved')
  assert.deepEqual(
    await p.locator('#choices .choice').evaluateAll((rows) => rows.map((r) => r.dataset.select)),
    ['row3'],
  )
  await field('filter', 'all')
  await tab('held')
  assert.ok((await row(2).isVisible()) && (await row(4).isVisible()))
  await tab('groups')
  await grip(c).waitFor()
  assert.deepEqual(await order(), [c, b, a, ''])
  if (touch) {
    const client = await p.context().newCDPSession(p)
    const point = async (id) => {
      const pos = await grip(id).boundingBox()
      return { x: pos.x + pos.width / 2, y: pos.y + pos.height / 2 }
    }
    // At 960px the near-full-height sheet fits every group. Exercise
    // drag auto-scroll in a shorter viewport where the first grip is off screen.
    const full = await p.locator('#projectList').boundingBox()
    assert.ok((await point(c)).y >= full.y && (await point('')).y < full.y + full.height)
    await p.setViewportSize({ width: 820, height: 520 })
    const move = (type, at) => client.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] })
    for (const type of ['touchCancel', 'touchEnd']) {
      await p.waitForFunction(
        () =>
          !document
            .querySelector('#sheet')
            .getAnimations()
            .some((a) => a.playState === 'running'),
      )
      await grip('').scrollIntoViewIfNeeded()
      await shot('touch-base')
      const start = await point('')
      const area = await p.locator('#projectList').boundingBox()
      assert.ok((await point(c)).y < area.y)
      const to = { x: start.x, y: area.y + 16 }
      assert.ok(start.y > area.y && start.y < area.y + area.height)
      await move('touchStart', start)
      await move('touchMove', to)
      await p.waitForSelector(`[data-cl-target="${c}"][data-insert=before]`)
      assert.equal(await p.locator('#sheet').isVisible(), true)
      await p.waitForFunction(() => !document.getElementById('projectList').scrollTop)
      assert.ok((await point(c)).y >= area.y)
      if (type === 'touchEnd') await shot('touch-insert')
      await move(type)
      await p.waitForSelector('[data-insert]', { state: 'detached' })
      if (type === 'touchCancel') {
        assert.equal(shelf.sort, 'recent')
        assert.equal(shelf.version, 1)
        assert.deepEqual(await order(), [c, b, a, ''])
      } else {
        await settle('')
        assert.deepEqual(await order(), ['', c, b, a])
        assert.equal(shelf.sort, 'custom')
        assert.equal(shelf.unassigned_at, 0)
        assert.equal(shelf.version, 2)
        assert.deepEqual(shelf.members, members)
        await p.click('[data-cl=undo]')
        await settle(c)
        assert.deepEqual(await order(), [c, b, a, ''])
      }
    }
    await p.setViewportSize({ width: 1130, height: 760 })
    console.log(
      'Touch passed. Cancellation preserved state, release put Unassigned first once, undo restored last.',
    )
  }
  await p.click('#clFooter [data-cl=select]')
  const allB = p.locator(`[data-cl=checkGroup][data-id="${b}"]`)
  await row(0).press('Space')
  assert.equal(await allB.getAttribute('aria-checked'), 'mixed')
  await allB.press('Space')
  assert.equal(await allB.getAttribute('aria-checked'), 'true')
  await allB.press('Space')
  assert.equal(await allB.getAttribute('aria-checked'), 'false')
  await p.click('#clFooter [data-cl=select]')
  await p.click('[data-cl=organize]')
  const review = p.locator('#collectionDialog .clReview')
  await review.first().waitFor()
  assert.equal(await p.innerText('.clDialogHead .clNotice'), '本地建议')
  const quantity = p.locator('.clFoot output')
  const enabled = () => p.isEnabled('#clSubmit')
  const checks = await review.locator('input').all()
  const checked = await review.locator('input:checked').count()
  assert.ok(checked > 0)
  assert.ok((await quantity.textContent()).includes('移动 ' + checked + ' 项'))
  await shot('moves')
  for (const check of checks) if (await check.isChecked()) await check.uncheck()
  assert.equal(await quantity.textContent(), '')
  assert.equal(await enabled(), false)
  await shot('no-moves')
  const first = review.first()
  await first.locator('input').check()
  const title = await first.locator('label>span').evaluate((s) => s.firstChild.textContent)
  const original = members[rows.find((r) => r.title === title).id] || ''
  const dest = first.locator('select')
  await dest.selectOption(original)
  assert.equal(await enabled(), false)
  assert.match(await first.innerText(), /无需移动/)
  assert.equal(await quantity.textContent(), '')
  await dest.selectOption(original === a ? b : a)
  assert.equal(await enabled(), true)
  assert.equal(await quantity.textContent(), '移动 1 项')
  assert.ok(!(await p.innerText('#collectionDialog')).includes(' · '))
  await p.keyboard.press('Escape')
  await p.waitForSelector('#collectionDialog', { state: 'hidden' })
  console.log('Review counts reflect real moves. Zero hidden, same folder skipped, no submission.')
  await grip('').press('ArrowUp')
  await p.waitForFunction(() => document.querySelectorAll('.clToggle')[2].dataset.id === '')
  assert.deepEqual(await order(), [c, b, '', a])
  await p.click('[data-cl=undo]')
  await p.waitForFunction(() => document.querySelectorAll('.clToggle')[3].dataset.id === '')
  await grip('').dragTo(grip(c), { targetPosition: { x: 4, y: 2 } })
  await settle('')
  assert.deepEqual(await order(), ['', c, b, a])
  await field('sort', 'recent')
  await settle(c)
  await field('sort', 'custom')
  await settle('')
  assert.deepEqual(await order(), ['', c, b, a])
  await shot('virtual')
  await p.click('[data-cl=undo]')
  await settle(c)
  await grip(c).hover()
  await shot('groups')
  await grip(c).press('ArrowDown')
  await settle(b)
  assert.deepEqual(await order(), [b, c, a, ''])
  assert.equal(shelf.sort, 'custom')
  await p.click('[data-cl=undo]')
  await settle(c)
  await grip(a).dragTo(grip(c), { targetPosition: { x: 4, y: 2 } })
  await settle(a)
  assert.deepEqual(await order(), [a, c, b, ''])
  assert.equal(shelf.sort, 'custom')
  await field('sort', 'recent')
  await settle(c)
  await field('sort', 'custom')
  await settle(a)
  await show()
  await tab('groups')
  await settle(a)
  assert.deepEqual(await order(), [a, c, b, ''])
  reject = true
  await grip(a).press('ArrowDown')
  await p.waitForFunction(() => document.querySelector('#toast').textContent.includes('刷新'))
  assert.deepEqual(await order(), [a, c, b, ''])
  reject = false
  await p.fill('#search', '基础')
  assert.equal(await p.locator('[data-grip]').count(), 0)
  await p.fill('#search', '')
  await tab('all')
  await field('filter', 'favorite')
  assert.equal(await p.locator('#choices .choice').count(), 1)
  await field('filter', 'all')
  await field('sort', 'name')
  await p.click('#clFooter [data-cl=select]')
  assert.equal(await p.locator('.clSelection').count(), 1)
  assert.equal(await p.locator('.clSelection button:enabled').count(), 0)
  const top = () => p.locator('#projectList').evaluate((e) => e.getBoundingClientRect().top)
  const y = await top()
  await p.locator('#toast').waitFor({ state: 'hidden' })
  await shot('select-zero')
  const keeper = await p.locator('[data-cl=check][data-id=row0]').elementHandle()
  await row(0).click()
  assert.match(await p.innerText('.clSelection output'), /已选 1/)
  assert.equal(await top(), y)
  await p.locator('[data-cl=check][data-id=row0]').click()
  assert.match(await p.innerText('.clSelection output'), /已选 0/)
  assert.ok(await keeper.evaluate((el) => el.isConnected))
  assert.equal(await top(), y)
  console.log('Unassigned drag, keyboard, sort round trip, undo and no first/last selection shift passed')
  for (const i of [0, 1, 2]) await row(i).click()
  await p.fill('#search', '曲线')
  assert.equal(await top(), y)
  assert.match(await p.innerText('.clSelection output'), /隐藏 2/)
  await p.locator('#toast').waitFor({ state: 'hidden' })
  await shot('selection')
  assert.equal(await p.locator('[d="undefined"]').count(), 0)
  await p.click('[data-cl=favorite]')
  failStar = true
  await p.click('#clSubmit')
  await p.locator('#collectionDialog').waitFor({ state: 'hidden' })
  assert.equal(requests.filter((r) => r.path === '/api/projects/update').length, 2)
  assert.equal(rows[0].favorite, true)
  assert.match(await p.innerText('.clSelection output'), /已选 1/)
  failStar = false
  await p.fill('#search', '')
  assert.equal(await p.locator('[d="undefined"]').count(), 0)
  await p.click('[data-cl=favorite]')
  await p.click('#clSubmit')
  await p.locator('#collectionDialog').waitFor({ state: 'hidden' })
  assert.ok(rows[2].favorite)
  await tab('archive')
  await p.locator('#clArchive [data-project=clearArchive]').waitFor()
  await p.click('#clFooter [data-cl=select]')
  await row(7).click()
  assert.equal(await p.innerText('[data-cl=archive]'), '恢复')
  assert.equal(await p.locator('[data-project=clearArchive],[data-cl=favorite]').count(), 0)
  await p.click('#clFooter [data-cl=select]')
  await p.locator('#toast').waitFor({ state: 'hidden' })
  await p.setViewportSize({ width: 320, height: 622 })
  for (const key of ['archive', 'all', 'star', 'live', 'held', 'done', 'groups']) {
    await tab(key)
    const box = await p
      .locator('.shelfBottom')
      .evaluate((b) => [
        b.scrollWidth - b.clientWidth,
        b.getBoundingClientRect().bottom <= innerHeight + 1,
        b.getBoundingClientRect().top >=
          document.querySelector('#projectList').getBoundingClientRect().bottom - 1,
      ])
    assert.ok(box[0] <= 1 && box[1] && box[2], key + JSON.stringify(box))
    if (key === 'groups' || key === 'archive' || key === 'all') await shot('narrow-' + key)
  }
  assert.deepEqual(errors, [])
  assert.equal(requests.filter((r) => r.data?.action === 'move').length, 0)
  console.log(
    '7 tabs, outcome labels/filters, pinned controls, keyboard, undo, drag, refresh, failed save, search, hidden selection, partial star, retry, archive and 320px passed',
  )
} finally {
  await browser.close()
}
