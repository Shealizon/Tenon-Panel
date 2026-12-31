import { chinesePage } from './locale.mjs'
// Optional: node tests/monitor_browser.mjs with Playwright and Chromium.
// Intercept all requests. No running Tenon instance or project data needed.
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { run, parallel } from './monitor_timeline.mjs'
import {
  queuedRun,
  resourceRun,
  dispatchRun,
  preparing,
  saturation,
  refilled,
  submitted,
  revised,
  passed,
  conditionalRun,
  held,
  lost,
  replaced,
  reconsidered,
  completedChild,
  actual,
  bound,
  managerRun,
  initialRoute,
  implementing,
  raised,
  resolved,
  batchReplay,
  verifyReplay,
  alternativeReplay,
  doctorReplay,
  proofActivityReplay,
} from './monitor_flow.mjs'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
const file = 'Main.lean',
  workspace = 'main'
const sample = {
  ...run,
  id: 'sample',
  statement: '定理一',
  event_count: run.events.length,
  input: {
    kind: 'problem',
    text: '对任意自然数 m、n，若 m ≤ n，则 m + 1 ≤ n + 2。请先拆出并独立证明 m + 1 ≤ n + 1 与 n + 1 ≤ n + 2，再在父证明中实际调用这两项结果。',
  },
  events: run.events.map((e) =>
    e.kind === 'assigned' && e.data.goal === 'a'
      ? { ...e, data: { ...e.data, instruction: '请由 Director 指派，使用 `Bar` 证明 auxiliary。' } }
      : e,
  ),
  goals: {
    ...run.goals,
    root: { ...run.goals.root, decl: 'result', header: 'theorem result : Foo ∧ Bar', workspace, file },
    a: { ...run.goals.a, decl: 'auxiliary', header: 'theorem auxiliary : True', workspace, file },
  },
}
const ref = (name) => ({ name, token: name })
const def = (name, line, body, refs = []) => ({
  id: 'b-' + name,
  name,
  line,
  file,
  code: 'def ' + name + ' := ' + body,
  notation: [],
  refs,
})
const definitions = {
  roots: [ref('Foo'), ref('Bar')],
  nodes: {
    Foo: def('Foo', 1, 'True'),
    Baz: def('Baz', 2, 'True'),
    Bar: def('Bar', 3, 'Baz', [ref('Baz')]),
  },
}
// Independent block IDs catch accidental use of the Lean name or goal key for navigation.
const sources = [
  ...Object.values(definitions.nodes),
  { name: 'auxiliary', line: 4, goal: 'a', code: sample.goals.a.header, refs: [] },
  {
    name: 'result',
    line: 5,
    goal: 'root',
    code: sample.goals.root.header + ' := by constructor <;> exact @_root_.auxiliary',
    refs: [...definitions.roots, { name: 'auxiliary', token: '_root_.auxiliary' }],
  },
]
const blocks = sources.map(({ name, line, goal, refs, code, notation }) => ({
  id: 'b-' + name,
  workspace,
  ...(name === 'Bar' && { short_name: 'Def fourier support' }),
  module: 'Main',
  file,
  name,
  line,
  end: line,
  updated: 1767225600,
  keyword: goal ? 'theorem' : 'def',
  status: goal === 'root' ? 'accepted' : goal ? 'signature' : 'source',
  kind: goal ? 'theorem' : 'definition',
  goals: goal ? [goal] : [],
  owners: [],
  refs: refs.map(({ name, token }) => ({ id: 'b-' + name, token })),
  ...(!goal && { code, notation }),
}))
const file_code = sources.map((s) => s.code).join('\n')
const details = new Map(
  sources.map(({ code }, i) => [blocks[i].id, { ...blocks[i], code, file_code, notation: [] }]),
)
const errors = []
try {
  const p = await chinesePage(browser, { reducedMotion: 'reduce' })
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(5500)
  await p.route('**/*', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/runs') return route.fulfill({ json: [sample] })
    if (path === '/api/runs/sample') return route.fulfill({ json: sample })
    if (path === '/api/runs/sample/library') return route.fulfill({ json: { blocks, truncated: false } })
    if (path.startsWith('/api/runs/sample/library/')) {
      const id = path.split('/').at(-1)
      if (!details.has(id)) {
        errors.push('Unknown LeanBlock ' + id)
        return route.fulfill({ status: 404, json: {} })
      }
      return route.fulfill({ json: details.get(id) })
    }
    if (path.includes('/definitions/'))
      return route.fulfill({ json: path.endsWith('/root') ? definitions : { nodes: {}, roots: [] } })
    const name = path === '/' ? 'index.html' : path.slice(1)
    if (/^katex\/(katex\.min\.(js|css)|fonts\/[\w-]+\.woff2)$/.test(name))
      return route.fulfill({
        path: fileURLToPath(new URL('../tenon_panel/web/' + name, import.meta.url)),
      })
    if (!/^[a-z0-9]+\.(html|css|js|svg)$/.test(name)) return route.abort()
    const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' }
    return route.fulfill({
      body: readFileSync(new URL('../tenon_panel/web/' + name, import.meta.url)),
      contentType: mime[name.split('.').at(-1)] + '; charset=utf-8',
    })
  })
  for (const [integrity, heading] of [
    ['changed', '当前工程需要复核'],
    ['missing', '交付记录待重建'],
  ]) {
    sample.integrity = integrity
    await p.goto('http://tenon.test/?run=sample&scene=result')
    await p.getByRole('heading', { name: heading }).waitFor()
    assert.equal(await p.locator('#pick .projectState').textContent(), '待复核')
    assert.equal(await p.locator('.outcome code').innerText(), 'tenon doctor --run sample')
    assert.equal(await p.getByText('交付已验收').count(), 0)
    await p.click('#journal')
    await p.waitForSelector('.timeline')
    assert.equal(await p.locator('.journalBrief').count(), 0)
  }
  delete sample.integrity
  // Completed records alone cannot turn a stale proof back into an accepted project.
  {
    const original = sample.goals.root
    for (const current of [false, true]) {
      sample.goals.root = {
        ...original,
        proof_current: current,
        proof_status: current ? 'proved' : 'pending',
      }
      await p.goto('http://tenon.test/?run=sample&scene=result')
      await p.getByRole('heading', { name: current ? '目标已证明' : '交付结果待核对' }).waitFor()
      assert.equal(await p.locator('#pick .projectState').textContent(), current ? '已证明' : '待复核')
    }
    sample.goals.root = original
  }
  {
    const original = sample.events
    const previousGoal = sample.goals.root
    sample.goals.root = { ...previousGoal, proof_status: 'proved' }
    const note = [
      '### 交付结论',
      '| 目标 | Lean 声明 | 核验状态 |',
      '|---|---|---|',
      '| 命题一 | `result` | 已证明 |',
      '',
      '核验边界。'.repeat(80) + 'Remarks 中的 <img src=x> 不在范围内。',
    ].join('\n')
    sample.events = original.map((e) =>
      e.kind === 'delivery_note' ? { ...e, data: { text: note, counts: { proved: 1 } } } : e,
    )
    const block = blocks.find((b) => b.name === 'result')
    assert.equal(block.status, 'accepted')
    await p.goto('http://tenon.test/?run=sample&scene=result')
    const outline = p.locator('details.proofOutline')
    const toggle = outline.locator('summary')
    await toggle.waitFor()
    assert.equal(await outline.evaluate((el) => el.open), false)
    await toggle.press('Enter')
    assert.equal(await outline.evaluate((el) => el.open), true)
    await toggle.click({ position: { x: 8, y: 8 } })
    assert.equal(await outline.evaluate((el) => el.open), false)
    assert.equal(await outline.locator('[data-block="b-result"]').isVisible(), true)
    await p.click('#journal')
    const brief = p.locator('.journalBrief')
    await brief.waitFor()
    assert.match(await brief.innerText(), /交付已验收.*已证明 1\/1/s)
    assert.doesNotMatch(await brief.innerText(), /依赖|最近验收|计划外引用|详情/)
    assert.equal(await p.locator('#journalReviewList,[data-list=journalReview]').count(), 0)
    await p.click('#logFind')
    await p.fill('#logTools input', 'Remarks')
    const hit = p.locator('.logHit [data-log-event]')
    await hit.locator('small mark').waitFor()
    assert.equal(await hit.locator('small mark').textContent(), 'Remarks')
    await hit.click()
    const entry = p.locator('.logChosen .reportNote')
    assert.equal(await entry.locator('[role=heading]').innerText(), '交付结论')
    assert.equal(await entry.locator('tbody tr').count(), 1)
    assert.equal(await entry.locator('table button').count(), 1)
    assert.equal(await entry.locator('table button[data-node=root]').innerText(), 'result')
    assert.equal(await entry.locator('img').count(), 0)
    assert.ok(
      await entry.locator('mark').evaluate((el) => {
        const r = el.getBoundingClientRect(),
          box = el.closest('#sheetBody').getBoundingClientRect()
        return r.top >= box.top && r.bottom <= box.bottom
      }),
    )
    const codeLink = entry.locator('table button[data-node=root]')
    assert.match(await codeLink.getAttribute('title'), /查看当前命题.*回放/)
    assert.equal(await codeLink.getAttribute('aria-description'), await codeLink.getAttribute('title'))
    await codeLink.scrollIntoViewIfNeeded()
    const journalTop = await p.locator('#sheetBody').evaluate((el) => el.scrollTop)
    await codeLink.click()
    await p.waitForSelector('#sheet.node')
    await p.click('#back')
    await entry.locator('mark').waitFor()
    assert.equal(await p.inputValue('#logTools input'), 'Remarks')
    assert.equal(await p.locator('#sheetBody').evaluate((el) => el.scrollTop), journalTop)
    await p.click('[data-action=logBack]')
    assert.equal(await p.inputValue('#logTools input'), 'Remarks')
    assert.equal(await hit.count(), 1)
    await hit.click()
    await p.click('.logChosen .jump')
    await p.waitForSelector('.reportNote .reportCode[title*="查看回放时"]')
    assert.equal(await p.locator('.journalBrief').count(), 0, 'Replay excludes the current summary')
    sample.events = original
    sample.goals.root = previousGoal
  }
  const initialInput = sample.input
  sample.input = {
    kind: 'paper',
    file: 'paper.tex',
    text: '\n' + (initialInput.text + '\n').repeat(13) + '</textarea>',
  }
  sample.environments = [
    { name: 'base', package: 'Base', version: '4.35.0', dependencies: ['mathlib', 'aesop'] },
  ]
  await p.goto('http://tenon.test/?run=sample&scene=source')
  assert.equal(await p.locator('nav [data-page=source]').innerText(), '提交委托')
  const request = p.getByRole('textbox', { name: '论文委托' })
  assert.equal(await request.inputValue(), sample.input.text)
  assert.equal(await request.isEditable(), false)
  assert.equal(await request.evaluate((el) => getComputedStyle(el).fontSize), '16px')
  await p.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: (s) => (window.copyResult = s) } }),
  )
  await p.getByRole('button', { name: '复制委托内容' }).click()
  assert.equal(await p.evaluate(() => window.copyResult), sample.input.text)
  assert.match(await p.locator('.requestMeta').innerText(), /paper\.tex/)
  assert.match(await p.locator('.environment summary').innerText(), /Lean 4\.35\.0/)
  assert.ok(await p.locator('.envList').isHidden())
  await p.locator('.environment summary').click()
  assert.match(await p.locator('.envList').innerText(), /mathlib、aesop/)
  const initialSize = p.viewportSize()
  for (const width of [1165, 390, 320]) {
    await p.setViewportSize({ width, height: 869 })
    const bar = p.locator('.requestMeta'),
      y = (await bar.boundingBox()).y
    assert.ok(
      await request.evaluate(
        (el, expected) => {
          el.scrollTop = el.scrollHeight
          return el.scrollTop > 0 && el.offsetHeight === expected && el.scrollWidth <= el.clientWidth
        },
        width > 490 ? 220 : 162,
      ),
    )
    assert.equal((await bar.boundingBox()).y, y)
    assert.ok(await bar.evaluate((el) => el.scrollWidth <= el.clientWidth))
  }
  sample.input = initialInput
  delete sample.environments
  // The editable-style commission keeps plain, copyable text. Typesetting is
  // reserved for the natural-language Claim and its Lean declaration.
  const savedScope = sample.scope
  sample.scope = { ...savedScope, items: [{ goal: 'root', statement: initialInput.text }] }
  await p.goto('http://tenon.test/?run=sample&scene=goals')
  await p.locator('.goalView .statement').waitFor()
  assert.equal(await p.locator('.goalView .formula').count(), 4)
  for (const width of [1165, 390, 320]) {
    await p.setViewportSize({ width, height: 869 })
    assert.ok(
      await p.locator('.goalView .formula').evaluateAll((els) =>
        els.every((el) => {
          const range = document.createRange()
          range.selectNodeContents(el)
          const after = el.nextSibling
          if (after && /^[，。]/.test(after.textContent)) range.setEnd(after, 1)
          return range.getBoundingClientRect().height <= parseFloat(getComputedStyle(el).lineHeight)
        }),
      ),
      'Short formulas and punctuation stay together at ' + width,
    )
  }
  const longText = initialInput.text.repeat(5)
  sample.scope = { ...savedScope, assumptions: 'n 为自然数', items: [{ goal: 'root', statement: longText }] }
  await p.goto('http://tenon.test/?run=sample&scene=goals')
  const folds = p.locator('.pmStatement summary')
  await folds.first().waitFor()
  assert.equal(await folds.count(), 1)
  assert.equal(await p.locator('.goalView .statement').textContent(), longText)
  assert.equal(await p.locator('.pmStatement[open]').count(), 0)
  assert.ok(
    await folds.evaluateAll((rows) => rows.every((el) => getComputedStyle(el).listStyleType === 'none')),
  )
  await folds.first().hover()
  assert.notEqual(
    await folds.first().evaluate((el) => getComputedStyle(el).backgroundColor),
    'rgba(0, 0, 0, 0)',
  )
  await folds.first().press('Enter')
  assert.equal(await p.locator('.pmStatement[open] p').innerText(), 'n 为自然数')
  await folds.first().press('Space')
  assert.equal(await p.locator('.pmStatement[open]').count(), 0)
  // The same project assumptions and selected tab survive an article change.
  const historical = '对任意紧集 K⊆ℝ³，若存在 δ₀>0，使得 0<δ≤δ₀ 时 μ(𝕋,Y)≤δ^(−ε)，则结论成立。'
  const modern = '**结论** 若 $s>0$，则\n\n$$\\frac{s}{2}>0.$$'
  sample.scope = {
    ...savedScope,
    assumptions: '仅允许 $s$ 为实数。',
    items: [
      { goal: 'root', short_name: '紧集估计', statement: historical },
      { goal: 'a', short_name: 'Hausdorff 维数', statement: modern },
    ],
  }
  await p.goto('http://tenon.test/?run=sample&scene=goals')
  const body = p.locator('.goalView .statement')
  const toggleGoal = p.locator('[data-action=toggleGoal]')
  await body.waitFor()
  assert.match(await p.locator('.targets .current').innerText(), /紧集估计/)
  assert.equal(await body.locator('.katex').count(), 4)
  assert.equal(await body.locator('.texRaw').count(), 0)
  assert.equal(await body.locator('.mathUnit').count(), 3)
  assert.equal(await body.locator('.mdMath').last().getAttribute('data-tex'), 'μ(𝕋,Y)≤δ^{(−ε)}')
  await toggleGoal.click()
  assert.equal(await body.textContent(), historical)
  await toggleGoal.click()
  await folds.click()
  await p.locator('[data-target=a]').press('Enter')
  assert.equal(await p.locator('.pmStatement[open] .katex').count(), 1)
  assert.equal(await p.locator('.targets .current:focus').getAttribute('data-target'), 'a')
  assert.equal(await body.locator('strong').innerText(), '结论')
  assert.equal(await body.locator('.mdDisplay .katex').count(), 1)
  assert.equal(await p.locator('.goalView').evaluate((el) => el.scrollWidth <= el.clientWidth), true)
  await toggleGoal.click()
  assert.equal(await body.textContent(), modern)
  await p.locator('[data-target=root]').click()
  assert.equal(await body.locator('.katex').count(), 4)
  sample.scope = savedScope
  await p.setViewportSize(initialSize)
  const gapFromLogo = await p
    .locator('nav')
    .evaluate(
      (el) =>
        el.getBoundingClientRect().left - document.querySelector('.identity').getBoundingClientRect().right,
    )
  assert.ok(gapFromLogo >= 0 && gapFromLogo <= 40)
  await p.goto('http://tenon.test/?run=sample&event=' + parallel)
  const play = p.locator('[data-action="play"]')
  await play.click()
  await p.locator('#journal').click()
  const workers = p.locator('.parallel [data-task]')
  await workers.nth(1).waitFor()
  assert.equal(await workers.count(), 2)
  assert.equal(await workers.first().getAttribute('aria-expanded'), 'false')
  await workers.first().click()
  assert.equal(await workers.first().getAttribute('aria-expanded'), 'true')
  assert.equal(await workers.last().getAttribute('aria-expanded'), 'false')
  const openFromGraph = async (card) => {
    await card.click()
    assert.ok(await p.locator('#sheet.journal').isVisible())
    await card.click()
    await p.locator('#sheet.node').waitFor()
    assert.equal(await p.locator('#claims').getAttribute('aria-expanded'), 'true')
  }
  await openFromGraph(p.locator('.branch[data-node=a]'))
  // A pending Claim already provides the reader, even before acceptance.
  await p.locator('#sheetBody .codeTop .readProof svg').waitFor()
  await p.locator('#sheetBody [data-prover] [data-kind=prover]').click()
  assert.equal(await workers.first().getAttribute('aria-expanded'), 'true')
  assert.match(await p.locator('.task.locate').innerText(), /Prover/)
  assert.equal(await play.getAttribute('aria-label'), '暂停回放')
  const before = await p.locator('#seek').inputValue()
  await p.waitForFunction((old) => document.getElementById('seek').value !== old, before)
  assert.equal(await play.getAttribute('aria-label'), '暂停回放')
  await play.click()
  for (const kind of ['project', 'prover']) {
    const entity = p.locator('.entity[data-kind=' + kind + ']').first()
    assert.ok(await entity.locator('svg').isVisible())
    assert.ok((await entity.innerText()).trim())
    assert.equal(await entity.locator('.serial').count(), 0)
  }
  async function checkNumber(entity, pattern) {
    assert.match(await entity.locator('.serial').innerText(), pattern)
    const [background, size, labelSize] = await entity.evaluate((e) => {
      const number = getComputedStyle(e.querySelector('.serial'))
      return [
        number.backgroundColor,
        number.fontSize,
        getComputedStyle(e.querySelector('.entityName')).fontSize,
      ]
    })
    assert.equal(background, 'rgba(0, 0, 0, 0)')
    assert.equal(size, labelSize)
  }
  async function checkRelation(row) {
    const centers = await row.evaluate((el) =>
      ['h3', '.serial', '.entityName'].map((selector) => {
        // Compare the first line of text, excluding the icon and the button hit area.
        const line = document.createRange()
        line.selectNodeContents(el.querySelector(selector).lastChild)
        const rect = line.getClientRects()[0]
        return rect.top + rect.height / 2
      }),
    )
    assert.ok(Math.max(...centers) - Math.min(...centers) <= 2, 'Misaligned relation text: ' + centers)
  }
  await checkNumber(p.locator('.branch[data-node=root] .entity'), /^T\d{2,}$/)
  for (const [width, height] of [
    [1280, 800],
    [437, 615],
    [437, 800],
    [390, 800],
    [320, 700],
  ]) {
    await p.setViewportSize({ width, height })
    // Let ResizeObserver replace the graph at a layout breakpoint before measuring it.
    await p.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    const map = await p.locator('#stage').boundingBox()
    const panel = await p.locator('#sheet').boundingBox()
    if (width > 820) assert.ok(map.x + map.width <= panel.x + 1)
    else {
      assert.ok(panel.height > height * 0.9 && Math.abs(panel.y + panel.height - height) <= 1)
      assert.ok(map.height > height * 0.5 && map.y < panel.y + panel.height)
      assert.equal(await p.locator('#stage').evaluate((el) => el.inert), true)
    }
    assert.ok(map.height > 100 && panel.height > 100)
    if (width === 437 && (await p.locator('#map[data-display=dots]').count())) {
      const focus = await p.locator('#map[data-display=dots] [data-map-key=a]').boundingBox()
      const ranges = await p.locator('#pxRanges').boundingBox()
      assert.ok(focus.y >= map.y && focus.y + focus.height <= ranges.y)
    } else if (width === 437) {
      const branch = await p.locator('.branch[data-node=a]').boundingBox()
      assert.ok(branch.width > 120 && branch.height > 48)
    }
    assert.ok(await p.locator('#sheetBody').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    const aligned = await p.locator('.task.locate').evaluate((task) => {
      const rail = (el, pseudo) => {
        const style = getComputedStyle(el, pseudo)
        return (
          el.getBoundingClientRect().left + parseFloat(style.left) + parseFloat(style.borderLeftWidth) / 2
        )
      }
      const point = task.querySelector('.taskPoint').getBoundingClientRect()
      const entries = [...task.querySelectorAll('.entry')]
      return (
        entries.length > 0 &&
        entries.every((el) => rail(el, '::before') === point.left + point.width / 2) &&
        rail(task, '::before') === rail(task.closest('.timeline').querySelector('.task'), '::before')
      )
    })
    assert.ok(aligned, 'Event forks should share their parent rail at ' + width + 'px')
  }
  await p.setViewportSize({ width: 1280, height: 800 })
  await p.goto('http://tenon.test/?run=sample&event=' + parallel + '&panel=journal')
  const assigned = p
    .locator('.task')
    .filter({ has: p.locator('.taskGoal [data-node=a]') })
    .first()
  await assigned.locator('.taskHeader').click()
  await assigned.locator('[data-detail]').click()
  assert.ok(await assigned.locator('p [data-node="a"]').isVisible())
  assert.ok(await assigned.locator('p [data-prover]').isVisible())
  await assigned.locator('p [data-block="b-Bar"]').click()
  await p.locator('.blockCode').filter({ hasText: 'def Bar' }).waitFor()
  await p.locator('#back').click()
  await assigned.locator('p [data-prover]').click()
  assert.match(await p.locator('.task.locate .taskHeader').innerText(), /Manager/)
  await p.locator('#back').click()
  await assigned.locator('p [data-node="a"]').click()
  assert.equal(await p.locator('#claims').getAttribute('aria-expanded'), 'true')
  await p.locator('#back').click()
  await assigned.locator('p [data-node="a"]').click()
  await p.locator('.readProof').click()
  await p.locator('.blockCode').filter({ hasText: 'auxiliary' }).waitFor()
  assert.ok(!(await p.locator('[data-action=context]').count()))
  await p.goto('http://tenon.test/?run=sample&scene=goals')
  const stage = p.locator('#stage'),
    sheet = p.locator('#sheetBody')
  // Loading the Lean library may replace the initial statement between
  // locator resolution and style measurement. Read the connected node.
  await stage.locator('.goalView .statement').waitFor()
  assert.deepEqual(
    await p.evaluate(() => {
      const style = getComputedStyle(document.querySelector('#stage .goalView .statement'))
      return [style.fontSize, style.fontWeight]
    }),
    ['16px', '400'],
  )
  const toggle = stage.locator('.defGroupToggle')
  await toggle.waitFor()
  const group = stage.locator('.defGroup')
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
  assert.ok(await group.isHidden())
  await toggle.click()
  assert.equal(await group.locator('.defHead:visible').count(), 2)
  await checkNumber(group.locator('.entity[data-kind=definition]').first(), /^D\d{2,}$/)
  await group.locator('.defHead').nth(1).click()
  assert.equal(await group.locator('.defBody:visible').count(), 1)
  assert.match(await group.innerText(), /def Bar := Baz/)
  assert.ok(await p.locator('#sheet').isHidden())
  // A single nested dependency is immediately available without a second group.
  await group.locator('.defBody .defHead').click()
  assert.match(await group.innerText(), /def Baz := True/)
  await toggle.click()
  assert.ok(await group.isHidden())
  await toggle.click()
  assert.match(await group.innerText(), /def Baz := True/)
  await stage.locator('.foldAll').click()
  assert.ok(await group.isHidden())
  await toggle.click()
  assert.equal(await group.locator('[aria-expanded=true]').count(), 0)
  await toggle.click()

  // A code token reveals only its own definition, even inside a collapsed group.
  await p.setViewportSize({ width: 1280, height: 800 })
  const code = sheet.locator('.blockCode'),
    back = p.locator('#back')
  const expectCode = (text) => code.filter({ hasText: text }).waitFor()
  const token = (root, name) => root.locator('.refToken').filter({ hasText: name })
  const bar = token(stage, /^Bar$/)
  await bar.click()
  assert.equal(await group.locator('.defBody:visible').count(), 1)
  assert.match(await group.innerText(), /def Bar := Baz/)
  assert.equal(
    await bar.getAttribute('aria-controls'),
    await group.locator('.defBody:visible').getAttribute('id'),
  )
  await bar.click()
  assert.ok(await group.locator('.defHead:focus').isVisible())
  await token(group, /^Baz$/).press('Enter')
  assert.match(await group.innerText(), /def Baz := True/)
  assert.ok(await p.locator('#sheet').isHidden())
  const nestedName = group.locator('.defBody .defLine .ref')
  await nestedName.click()
  assert.equal(await nestedName.getAttribute('aria-expanded'), 'false')
  assert.doesNotMatch(await group.innerText(), /def Baz := True/)
  await nestedName.click()
  assert.match(await group.innerText(), /def Baz := True/)
  await stage.locator('.foldAll').click()

  // The same Claim in the sidebar has an independent tree. In both the
  // Claim and the library only the reader icon opens a definition's detail.
  await stage.locator('.goalView > [data-node=root]').click()
  const nodeURL = p.url()
  await token(sheet, /^Bar$/).click()
  assert.equal(p.url(), nodeURL)
  assert.ok(await group.isHidden())
  assert.match(await sheet.innerText(), /def Bar := Baz/)
  const definition = sheet.locator('.defLine .ref').filter({ hasText: 'Def fourier support' })
  assert.ok(await definition.isVisible())
  assert.match(await definition.locator('.entity').getAttribute('title'), /Def fourier support\s+Bar/)
  await sheet.locator('.defLine .readProof:visible').click()
  await expectCode('def Bar := Baz')
  const barURL = p.url()
  await token(code, /^Baz$/).click()
  assert.equal(p.url(), barURL)
  assert.match(await sheet.innerText(), /def Baz := True/)
  assert.ok(await sheet.locator('.defHead:focus').isVisible())
  assert.equal(await sheet.locator('.blockLinks [data-block="b-Baz"]').count(), 0)
  await sheet.locator('.defLine .ref').click()
  assert.ok(await sheet.locator('.defBody').isHidden())
  await sheet.locator('.defLine .ref').click()
  await sheet.locator('.defLine .readProof:visible').click()
  await expectCode('def Baz := True')
  const bazURL = p.url()
  await sheet.locator('.blockLinks .defLine .ref').click()
  assert.match(await sheet.locator('.blockLinks').innerText(), /def Bar := Baz/)
  assert.equal(p.url(), bazURL)
  await back.click()
  await expectCode('def Bar := Baz')
  assert.match(await sheet.innerText(), /def Baz := True/)
  await back.click()
  assert.equal(p.url(), nodeURL)
  assert.match(await sheet.innerText(), /def Bar := Baz/)
  await p.locator('#close').click()

  await p.locator('#library').click()
  const search = p.locator('#librarySearch'),
    rows = sheet.locator('.libraryRow[data-block]')
  await rows.first().waitFor()
  const scope = (name) => p.locator('#libraryScopes [data-scope-filter=' + name + ']')
  assert.equal(await scope('project').getAttribute('aria-pressed'), 'true')
  assert.equal(await rows.count(), 2)
  await scope('direct').click()
  assert.equal(await rows.count(), 2)
  assert.deepEqual(await rows.locator('code').allTextContents(), ['Foo', 'Bar'])
  await scope('dependencies').click()
  assert.equal(await rows.count(), 3)
  await scope('project').click()
  await search.fill('Baz')
  await sheet.locator('.noResults [data-scope-filter=all]').click()
  assert.equal(await search.inputValue(), 'Baz')
  assert.equal(await rows.count(), 1)
  assert.equal(await scope('all').getAttribute('aria-pressed'), 'true')
  await search.clear()
  assert.equal(await rows.count(), blocks.length)
  await p.locator('[data-kind-filter=definition]').click()
  assert.equal(await rows.count(), 3)
  await p.locator('[data-kind-filter=all]').click()
  await p.locator('#libraryOrder').selectOption('name')
  await search.fill('result')
  await sheet.locator('.libraryRow[data-block="b-Bar"]').waitFor({ state: 'hidden' })
  await p.reload()
  await rows.first().waitFor()
  assert.equal(await scope('all').getAttribute('aria-pressed'), 'true')
  assert.equal(await search.inputValue(), 'result')
  assert.equal(await rows.count(), 1)
  await rows.click()
  await expectCode('constructor')
  await checkRelation(sheet.locator('.blockIntro .relation'))
  const resultURL = p.url()
  await token(code, /^Bar$/).click()
  await token(sheet.locator('.defBody'), /^Baz$/).press('Enter')
  assert.equal(await sheet.locator('.defBody:visible').count(), 2)
  assert.equal(p.url(), resultURL)
  await sheet.locator('.foldAll').click()
  await sheet.locator('[data-action=context]').click()
  assert.equal(await code.textContent(), file_code)
  await token(code, /^_root_\.auxiliary$/).click()
  await expectCode('theorem auxiliary')
  assert.equal(await code.textContent(), sample.goals.a.header)
  await back.click()
  await expectCode('constructor')
  assert.equal(await code.textContent(), file_code)
  await token(code, /^Bar$/).click()
  assert.equal(await sheet.locator('.defBody:visible').count(), 1)
  assert.equal(p.url(), resultURL)
  await back.click()
  await search.waitFor()
  assert.equal(await search.inputValue(), 'result')
  assert.equal(await p.locator('#libraryOrder').inputValue(), 'name')
  await sheet.locator('.libraryRow[data-block="b-result"]').click()
  await sheet.locator('[data-node="root"]').first().click()
  await checkRelation(sheet.locator('.relations .relation').first())
  await sheet.locator('.codeTop .readProof').click()
  await expectCode('constructor')
  const width = async () => (await p.locator('#sheet').boundingBox()).width
  const normal = await width()
  await p.locator('#wide').click()
  assert.ok((await width()) > normal)
  await p.locator('#wide').click()
  assert.equal(await width(), normal)
  assert.equal(normal, 480)

  const splitter = p.locator('#splitter[role=separator]'),
    panel = p.locator('#sheet')
  async function grab() {
    await splitter.hover()
    const grip = await splitter.boundingBox()
    await p.mouse.down()
    return async (dx, dy = 0) => {
      await p.mouse.move(grip.x + grip.width / 2 + dx, grip.y + grip.height / 2 + dy)
      await p.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)))
    }
  }
  // The same pointer stays captured through the snap and the return trip.
  const drag = await grab()
  await drag(240)
  assert.equal(await width(), 320)
  await drag(350)
  assert.ok((await panel.isHidden()) && (await splitter.isVisible()))
  await drag(305)
  assert.ok(await panel.isHidden(), 'Small reversals near the threshold must not flicker')
  await drag(-80)
  await p.mouse.up()
  assert.equal(await width(), 560)
  await expectCode('constructor')
  await p.reload()
  await expectCode('constructor')
  assert.equal(await width(), 560, 'Reload preserves the last committed width')
  const searchGap = async () =>
    sheet
      .locator('.sheetSearch')
      .evaluate(
        (el) =>
          el.getBoundingClientRect().top -
          document.querySelector('#sheet .bar').getBoundingClientRect().bottom,
      )
  assert.ok(await p.locator('.panelLinks:has(#pilotLaunch) + #pick').isVisible())
  await p.locator('#pick').click()
  const gap = await searchGap()
  assert.ok(gap > 0)
  await p.locator('#library').click()
  await search.waitFor()
  assert.equal(await searchGap(), gap)
  await p.locator('#journal').click()
  assert.equal(await width(), 560)
  const cancel = await grab()
  await cancel(440)
  await p.keyboard.press('Escape')
  await p.mouse.up()
  assert.equal(await width(), 560)
  const collapse = await grab()
  await collapse(440)
  assert.equal(await splitter.innerText(), '')
  await p.mouse.up()
  assert.ok(await panel.isHidden())
  await splitter.click()
  assert.equal(await width(), 560)
  await splitter.press('Enter')
  assert.ok(await panel.isHidden())
  await splitter.press('Enter')
  assert.equal(await width(), 560)
  await splitter.dblclick()
  assert.equal(await width(), normal)
  await p.reload()
  await panel.waitFor()
  assert.equal(await width(), normal, 'Reset also clears the persisted width')

  await p.setViewportSize({ width: 390, height: 800 })
  const height = (await panel.boundingBox()).height
  assert.ok(await splitter.isHidden())
  assert.ok(height > 720)
  assert.equal(await width(), 390)
  await p.reload()
  await panel.waitFor()
  assert.ok(Math.abs((await panel.boundingBox()).height - height) <= 1)
  await p.setViewportSize({ width: 1280, height: 800 })
  await p.waitForFunction(() => document.getElementById('sheet').offsetWidth === 480)
  // The same task can move between admission, model work, tool work, and
  // history without ever becoming a second agent or exposing a future result.
  const mixed = { ...sample, ...queuedRun, event_count: queuedRun.events.length, id: 'sample' }
  Object.assign(sample, dispatchRun, { event_count: refilled + 1 })
  await p.goto('http://tenon.test/?run=sample&panel=journal')
  await sheet.locator('.timeline').waitFor()
  const stats = sheet.locator('.capacity')
  assert.deepEqual(await stats.locator('.usage b').allTextContents(), ['3 / 8', '2 / 2'])
  assert.equal(await stats.locator('[data-list=leanQueue] b').textContent(), '1')
  assert.equal(await stats.locator('[data-list=queue] b').textContent(), '3')
  assert.equal(await sheet.locator('[data-list=journalReview],#journalReviewList').count(), 0)
  const lean = stats.locator('[data-pool=lean] .usage')
  assert.match(await lean.getAttribute('aria-label'), /Lean 并发 自动.*内存压力较高/s)
  await lean.hover()
  await p.waitForFunction(
    () => getComputedStyle(document.querySelector('[data-pool=lean] .usage'), '::after').opacity === '1',
  )
  if (process.env.SCREENSHOTS)
    await sheet.screenshot({ path: process.env.SCREENSHOTS + '/resources-tip.png' })
  await stats.locator('[data-list=leanQueue]').click()
  await sheet.locator('#leanQueueList .task').waitFor()
  assert.match(await sheet.locator('#leanQueueList .taskResult').innerText(), /等待核验资源/)
  assert.equal(await sheet.locator('.ongoing .lean').count(), 1)
  assert.equal(await sheet.locator('.ongoing .task').count(), 4)
  await stats.locator('[data-list=queue]').click()
  assert.equal(await sheet.locator('#queueList .task').count(), 3)
  assert.match(await sheet.locator('#queueList .taskResult').first().innerText(), /模型排队中/)
  const waitingRow = sheet.locator('#readyList .task').filter({ hasText: '等待依赖发布' })
  const dependency = dispatchRun.events.at(-1).data.resource
  assert.equal(await waitingRow.locator('.taskResult').getAttribute('title'), dependency)
  assert.equal(await waitingRow.locator('.taskResult [data-node=g3]').count(), 1)
  if (process.env.SCREENSHOTS) await sheet.screenshot({ path: process.env.SCREENSHOTS + '/resources.png' })
  await p.setViewportSize({ width: 320, height: 568 })
  assert.ok(await stats.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await waitingRow.locator('.taskHeader').click()
  assert.equal(await waitingRow.locator('.events [data-node=g3]').count(), 1)
  assert.ok((await waitingRow.locator('.events').innerText()).includes(dependency))
  assert.ok(await waitingRow.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  if (process.env.SCREENSHOTS)
    await waitingRow.screenshot({ path: process.env.SCREENSHOTS + '/dispatch-mobile.png' })
  await waitingRow.locator('.taskHeader').click()
  await sheet.locator('#queueList').scrollIntoViewIfNeeded()
  if (process.env.SCREENSHOTS)
    await sheet.screenshot({ path: process.env.SCREENSHOTS + '/resources-mobile.png' })
  // A change between two task events must repaint the meter, not change the proof.
  sample.resources = {
    ...resourceRun.resources,
    model: { ...resourceRun.resources.model, waiting: 0, waiting_tasks: [] },
    lean: {
      limit: 1,
      running: 2,
      waiting: 0,
      reason: '等待在途请求结束',
      running_tasks: ['prove:g1', 'prove:g3'],
      waiting_tasks: [],
    },
  }
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await sheet.locator('[data-pool=lean] b:has-text("2 / 1")').waitFor()
  assert.equal(await sheet.locator('#leanQueueList').count(), 0)
  assert.equal(await sheet.locator('.ongoing .lean').count(), 2)
  assert.equal(await stats.locator('[data-list=queue] b').textContent(), '3')
  assert.equal(await sheet.locator('#queueList .task').count(), 3)
  await p.setViewportSize({ width: 1280, height: 800 })
  // No waiters, active use, zero use and absent readings are distinct.
  const saved = { ...sample }
  Object.assign(sample, alternativeReplay, {
    id: 'sample',
    event_count: alternativeReplay.events.length,
    events: alternativeReplay.events.map((e, i, arr) => ({
      ...e,
      time: new Date(Date.now() - 5000 * (arr.length - i)).toISOString(),
    })),
    resources: { model: { running: 1, limit: 8, waiting: 0 }, lean: { running: 0, limit: 2, waiting: 0 } },
  })
  await p.goto('http://tenon.test/?run=sample&panel=journal')
  await stats.waitFor()
  assert.deepEqual(await stats.locator('.usage b').allTextContents(), ['1 / 8', '0 / 2'])
  assert.deepEqual(await stats.locator('.resourceRow > span:last-child b').allTextContents(), ['0', '0'])
  assert.equal(await stats.locator('.used').count(), 1)
  assert.equal(await stats.locator('i').count(), 10)
  assert.equal(await sheet.locator('[data-list=journalReview]').count(), 0)
  if (process.env.SCREENSHOTS) await sheet.screenshot({ path: process.env.SCREENSHOTS + '/usage.png' })
  const meterHeight = (await stats.boundingBox()).height
  await p.click('#logFind')
  await p.fill('#logTools input', 'zz-missing')
  await p.waitForFunction(() => !document.querySelector('.ongoing'))
  assert.equal(await stats.count(), 1)
  assert.equal(await stats.locator('.resourceRow:visible').count(), 2)
  sample.resources = null
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await stats.locator('[data-pool=lean] .usage b:has-text("—")').waitFor()
  assert.deepEqual(await stats.locator('.usage b').allTextContents(), ['—', '—'])
  assert.equal((await stats.boundingBox()).height, meterHeight)
  Object.assign(sample, saved)
  // A memory hold precedes Lean admission. Its age is live, sampled by the
  // scheduler, and must not import current readings into historical frames.
  const hold = structuredClone(dispatchRun.events.at(-1))
  hold.data = { ...hold.data, resource: '内存保护', conflict: 'capacity', detail: '等待 · 内存保护' }
  hold.time = new Date(Date.now() - 652279).toISOString()
  sample.events = [...dispatchRun.events.slice(0, -1), hold]
  sample.resources.lean.pressure_checked_at = Date.now() - 2000
  await p.goto('http://tenon.test/?run=sample&panel=journal')
  const guarded = sheet.locator('#readyList .task').filter({ hasText: '等待内存释放' })
  await guarded.locator('.taskHeader').click()
  const age = guarded.locator('[data-wait-start]')
  await age.waitFor()
  assert.match(await guarded.innerText(), /已等 10 分[^\n]*\s*最近检查[^\n]*\s*自动复查，不计入 Lean 排队/)
  const startText = await age.innerText()
  await p.waitForFunction(
    (prev) => document.querySelector('[data-wait-start]')?.textContent !== prev,
    startText,
  )
  assert.equal(await stats.locator('[data-list=leanQueue]').count(), 0)
  await p.goto('http://tenon.test/?run=sample&panel=journal&event=' + hold.id)
  if (!(await age.isVisible())) await guarded.locator('.taskHeader').click()
  await age.waitFor()
  assert.doesNotMatch(await guarded.innerText(), /最近检查|已等 10 分/)
  Object.assign(sample, mixed)
  const atFrame = async (id) => {
    await p.goto('http://tenon.test/?run=sample&event=' + id + '&panel=journal')
    await sheet.locator('.timeline').waitFor()
  }
  const usage = sheet.locator('[data-pool=model] .usage b'),
    queue = sheet.locator('#queueList'),
    active = sheet.locator('.parallel')
  const ready = sheet.locator('#readyList')
  await atFrame(preparing)
  assert.equal(await stats.locator('[data-pool=lean]').count(), 0)
  delete sample.resources
  assert.equal(await usage.innerText(), '0 / 4')
  assert.match(await sheet.locator('.capacity').innerText(), /等待模型\s*0/)
  assert.equal(await sheet.locator('[data-list=ready] b').innerText(), '8')
  assert.equal(await ready.isHidden(), true)
  assert.equal(await active.getByText('准备上下文').count(), 2)
  await atFrame(saturation)
  assert.equal(await usage.innerText(), '4 / 4')
  assert.equal(await active.locator('.task').count(), 4)
  assert.equal(await queue.locator('.task').count(), 2)
  assert.equal(await sheet.locator('[data-list=queue] b').innerText(), '4')
  assert.equal(await sheet.locator('[data-list=ready] b').innerText(), '2')
  assert.equal(await active.locator('[data-kind=manager]').count(), 2)
  assert.equal(await active.locator('[data-kind=prover]').count(), 2)
  assert.equal(await active.locator('.events:visible').count(), 0)
  for (const task of await sheet.locator('#queueList .task,.ongoing .task').all()) {
    const verb = (await task.locator('[data-kind=manager]').count()) ? 'Manager M1 规划' : 'Prover 证明'
    const number = await task.locator('.taskGoal .serial').innerText()
    assert.equal(await task.locator('.taskHeader').getAttribute('aria-label'), verb + ' ' + number)
    assert.ok((await task.locator('.taskGoal button').innerText()).startsWith(number))
    assert.ok(await task.locator('.taskGoal .entityName').isVisible())
    assert.ok(await task.locator('.taskMeta time').isVisible())
    assert.ok(await task.locator('.taskResult').isVisible())
  }
  assert.equal(await sheet.locator('#historyList').isHidden(), true)
  await sheet.locator('[data-list=queue]').click()
  assert.equal(await queue.locator('.task').count(), 4)
  await sheet.locator('[data-list=ready]').click()
  assert.equal(await ready.locator('.task').count(), 2)
  await ready.locator('[data-node=g9]').click()
  await sheet.locator('[data-prover] [data-kind=prover]').click()
  assert.equal(await ready.locator('.locate [data-node=g9]').count(), 1)
  await sheet.locator('.originTask').click()
  assert.equal(await sheet.locator('#historyList .locate [data-kind=manager]').count(), 1)
  await sheet.locator('.dependencyList [data-list]').click()
  assert.equal(await sheet.locator('#waitingList .references [data-node]').count(), 10)
  for (const width of [320, 390, 1150, 1480]) {
    await p.setViewportSize({ width, height: 800 })
    assert.ok(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  }
  await atFrame(refilled)
  assert.equal(await usage.innerText(), '4 / 4')
  assert.equal(await active.locator('.task').count(), 5)
  assert.equal(await sheet.locator('[data-list=queue] b').innerText(), '3')
  assert.equal(await active.getByText('Lean 试检').count(), 1)
  await atFrame(submitted)
  assert.equal(await sheet.locator('[data-list=submitted] b').innerText(), '2')
  assert.equal(await sheet.locator('#submittedList').isHidden(), true)
  await sheet.locator('[data-list=submitted]').click()
  assert.equal(await sheet.locator('#submittedList .task').count(), 2)
  assert.equal(await active.locator('[data-node=g3]').count(), 0)
  await atFrame(revised)
  await active
    .locator('.task')
    .filter({ has: p.locator('[data-node=g3]') })
    .locator('[data-task]')
    .click()
  await active.getByText('第 2 次尝试').waitFor()
  assert.equal(await active.locator('.taskGoal [data-node=g3] .entityName').isVisible(), true)
  assert.ok(!(await sheet.innerText()).includes('已改名并核验。'))
  await atFrame(passed)
  await sheet.locator('[data-list=history]').click()
  const proofHistory = sheet.locator('#historyList .task.done:has(.taskHeader [data-kind=prover])')
  assert.equal(await proofHistory.locator('.taskGoal [data-node=g3]').count(), 1)
  const successful = proofHistory.filter({ has: p.locator('.taskGoal [data-node=g3]') })
  assert.match(await successful.locator('.taskResult').innerText(), /已证明/)
  assert.match(await successful.locator('.taskResult').innerText(), /已改名并核验/)
  assert.equal(await successful.locator('.events').isVisible(), false)
  await successful.locator('.taskHeader').click()
  const taskId = await successful.getAttribute('id')
  assert.equal(new URL(p.url()).searchParams.get('task'), taskId)
  await p.reload()
  await sheet.locator('#' + taskId + '.locate .events').waitFor()
  assert.ok(await successful.locator('.taskSteps').isVisible())
  await successful.locator('.taskHeader').click()
  assert.equal(new URL(p.url()).searchParams.has('task'), false)
  assert.equal(
    await sheet
      .locator('#historyList .task.done:has(.taskHeader [data-kind=manager]) .taskGoal [data-node=g3]')
      .count(),
    1,
  )
  Object.assign(sample, conditionalRun, { event_count: conditionalRun.events.length, id: 'sample' })
  await p.goto('http://tenon.test/?run=sample&panel=claims&scene=tree')
  await p.click('[data-claim-tab=refuted]')
  for (const q of ['', '严格上界', '']) {
    await p.fill('#proofQuery', q)
    const retired = p.locator('#claimResults [data-node=old]')
    assert.match(await retired.innerText(), /旧方案.*已证伪/s)
  }
  await p.click('[data-claim-tab=all]')
  assert.equal(await p.locator('#claimResults [data-node=old]').count(), 0)
  // Each search row is one target, including its conditional badge.
  await p.goto('http://tenon.test/?run=sample&scene=tree&event=' + held)
  await p.locator('#explorer').waitFor()
  await p.keyboard.press('/')
  const tracker = p.locator('#claimResults [data-node=root] .claimStatus:has-text("条件")')
  await tracker.waitFor()
  for (const width of [320, 375, 1480]) {
    await p.setViewportSize({ width, height: 800 })
    await p.mouse.move(0, 0)
    const arrows = p.locator('#claimResults .claimResult > svg:visible')
    const positions = () => arrows.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().right))
    const edges = await positions()
    assert.ok(edges.length > 1 && edges.every((x) => Math.abs(x - edges[0]) < 1))
    assert.equal(await p.locator('#claimResults [data-node=root] > svg').count(), 1)
    await tracker.hover()
    assert.deepEqual(await positions(), edges)
  }
  await tracker.click()
  await p.locator('#sheet.node .nodeTrace').waitFor()
  assert.equal(await p.locator('#explorer').getAttribute('data-mode'), 'map')
  const rootCard = p.locator('.branch[data-node=root]'),
    heldList = sheet.locator('#waitingList')
  await atFrame(held)
  assert.match(await rootCard.innerText(), /条件核验通过/)
  assert.equal(await p.locator('.branch[data-node=next]').count(), 0)
  assert.equal(await usage.innerText(), '0 / 4')
  assert.equal(await heldList.locator('.task.conditional').count(), 1)
  assert.match(await heldList.locator('.taskResult').innerText(), /条件核验通过\s*等待 2 项依赖/)
  assert.equal(await heldList.locator('.taskMeta time').innerText(), '3.0')
  assert.match(await heldList.locator('.taskMeta time').getAttribute('title'), /（秒）/)
  assert.equal(await heldList.locator('.revision [data-node]').count(), 2)
  await heldList.locator('.taskGoal [data-node=root]').click()
  assert.equal(await sheet.locator('.conditionNote .references [data-node]').count(), 2)
  await sheet.locator('[data-prover] [data-kind=prover]').click()
  assert.ok(await heldList.locator('.task.locate .events').isVisible())
  await atFrame(lost)
  await openFromGraph(rootCard)
  assert.match(await sheet.locator('.warning').innerText(), /已证伪/)
  await atFrame(replaced)
  assert.equal(await p.locator('.branch[data-node=old]').count(), 0)
  assert.equal(await p.locator('.branch[data-node=next]').count(), 1)
  await sheet.locator('.past>.task .taskHeader').click()
  assert.equal(await sheet.locator('.past .revision [data-node=shared]').count(), 1)
  await sheet.locator('.past .revision [data-node=old]').click()
  assert.match(await sheet.locator('.warning').first().innerText(), /移出当前证明树/)
  await atFrame(reconsidered)
  assert.equal(await heldList.locator('.revision [data-node]').count(), 1)
  assert.equal(await heldList.locator('.revision [data-node=next]').count(), 1)
  await atFrame(completedChild)
  assert.match(await heldList.innerText(), /等待正式核验/)
  await atFrame(actual)
  assert.equal(await sheet.locator('.task.conditional').count(), 0)
  assert.match(await active.innerText(), /条件通过\s*Lean 正式核验/)
  assert.equal(await rootCard.getAttribute('data-verdict'), 'conditional')
  assert.match(await rootCard.getAttribute('aria-label'), /条件通过 正式核验中/)
  assert.ok(await rootCard.locator('.problem').isVisible())
  await openFromGraph(rootCard)
  assert.match(await sheet.locator('.conditionNote').innerText(), /正在核验完整证明/)
  await atFrame(bound)
  assert.equal(await rootCard.getAttribute('data-verdict'), 'accepted')
  assert.equal(await p.locator('.branch.ok').count(), 3)
  assert.match(await p.locator('.canvasTitle').innerText(), /3 \/ 3/)
  await atFrame(bound + 1)
  assert.match(await p.locator('.outcome h1').innerText(), /历史记录 已完成/)
  await sheet.locator('.past .taskGoal [data-node=old]').click()
  assert.match(await p.locator('#heading').innerText(), /已证伪/)
  assert.match(await sheet.locator('.warning').first().innerText(), /移出当前证明树/)
  const guardedCode = 'theorem result (left : Foo) (right : Bar) : Foo ∧ Bar := ⟨left, right⟩'
  const rootBlock = blocks.find((b) => b.name === 'result')
  rootBlock.status = 'conditional'
  details.set(rootBlock.id, { ...rootBlock, code: guardedCode })
  sample.goals.root = {
    ...sample.goals.root,
    decl: 'result',
    header: 'theorem result : Foo ∧ Bar',
    workspace,
    file,
  }
  sample.events = sample.events.slice(0, reconsidered)
  Object.assign(sample, { event_count: sample.events.length, state: 'running', delivery: null })
  await p.goto('http://tenon.test/?run=sample&panel=node&node=root')
  await sheet.locator('.readProof[data-block=b-result]').click()
  assert.equal(await sheet.locator('.blockStatus').innerText(), '条件核验通过')
  assert.match(await sheet.locator('.readerNote').innerText(), /实际引用/)
  assert.match(await sheet.locator('.blockCode').innerText(), /left/)
  await atFrame(held)
  await openFromGraph(rootCard)
  await sheet.locator('.readProof[data-block=b-result]').click()
  assert.equal(await sheet.locator('.blockStatus').innerText(), '仅声明')
  assert.doesNotMatch(await sheet.locator('.blockCode').innerText(), /left/)
  Object.assign(sample, managerRun, { event_count: managerRun.events.length, id: 'sample' })
  await atFrame(initialRoute)
  await openFromGraph(rootCard)
  assert.match(await sheet.locator('.planHeading').innerText(), /Manager M0/)
  assert.equal(await sheet.locator('.planSteps li').count(), 2)
  assert.equal(await sheet.locator('.priorPlans').count(), 0)
  await atFrame(implementing)
  assert.equal(await usage.innerText(), '1 / 4')
  assert.equal(await active.locator('.task').count(), 1)
  assert.equal(await active.locator('.taskHeader').getAttribute('aria-label'), 'Prover 实现 D02')
  await openFromGraph(p.locator('.branch[data-node=limit]'))
  assert.match(await sheet.locator('.planHeading').innerText(), /Manager M1/)
  assert.match(await sheet.locator('.planHeading').innerText(), /实现方案/)
  assert.match(await sheet.locator('.relations [data-node=inc]').innerText(), /D02/)
  await atFrame(raised)
  await openFromGraph(rootCard)
  assert.match(await sheet.locator('.planIssue').innerText(), /必须处理边界处的等号/)
  assert.match(await sheet.locator('.planIssue [data-node=strict]').innerText(), /严格上界/)
  await atFrame(resolved)
  await openFromGraph(rootCard)
  assert.match(await sheet.locator('.planHeading').innerText(), /v2/)
  assert.equal(await sheet.locator('.planIssue').count(), 0)
  await sheet.locator('.priorPlans summary').click()
  assert.match(await sheet.locator('.priorPlans .reason').textContent(), /严格上界在边界点不成立/)
  for (const width of [320, 390, 970, 1480]) {
    await p.setViewportSize({ width, height: 800 })
    assert.ok(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  }
  await sheet.locator('.priorPlans section > .references [data-node=strict]').click()
  assert.match(await sheet.locator('.warning').innerText(), /已移出当前证明树/)
  await p.locator('#back').click()
  await sheet.locator('.scopeState [data-prover]').click()
  assert.match(await sheet.locator('.locate .taskHeader').innerText(), /Manager M0/)
  assert.match(await sheet.locator('.locate .events').innerText(), /调整证明路线/)
  const updates = await sheet.locator('.locate .events').innerText()
  assert.match(updates, /已调整路线/)
  assert.equal(updates.match(/问题已解决/g)?.length, 1)
  for (const key of Object.keys(sample)) delete sample[key]
  Object.assign(sample, verifyReplay, { id: 'sample', statement: '联合核验' })
  const checkingBatch = sample.events.find((e) => e.kind === 'checkpoint_phase')
  await atFrame(checkingBatch.id)
  const verifying = sheet.locator('.ongoing .task')
  assert.equal(await verifying.count(), 1)
  assert.equal(await verifying.locator('.taskHeader').getAttribute('aria-label'), 'Lean 联合核验 4 项')
  assert.equal(await verifying.locator('.resultRefs [data-node]').count(), 3)
  assert.equal(await verifying.locator('.taskResult strong').innerText(), '构建与核验')
  await verifying.locator('.moreTargets').click()
  assert.equal(await verifying.locator('.taskGoal [data-node]').count(), 4)
  assert.equal(await verifying.locator('[aria-current=step] strong').innerText(), '构建与核验')
  for (const width of [320, 390, 1280]) {
    await p.setViewportSize({ width, height: 800 })
    assert.ok(await verifying.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    if (process.env.SCREENSHOTS)
      await sheet.screenshot({ path: process.env.SCREENSHOTS + '/verify-' + width + '.png' })
  }
  await verifying.locator('[data-node=main]').click()
  assert.match(await sheet.locator('.conditionNote').innerText(), /正在核验/)
  await sheet.locator('[data-prover]').first().click()
  assert.ok(await sheet.locator('.locate [aria-current=step]').isVisible())
  await atFrame(sample.event_count)
  const batchDone = sheet.locator('#historyList .task').filter({ hasText: '联合核验 4 项' })
  assert.equal(await batchDone.locator('.taskResult strong').innerText(), '核验通过')
  await batchDone.locator('.taskHeader').click()
  assert.equal(await batchDone.locator('.taskMeta time').innerText(), '3.0')
  assert.match(await batchDone.locator('.taskSteps').innerText(), /等待写入 250 ms/)
  assert.match(
    await batchDone.locator('.events').innerText(),
    /准备工程.*350 ms.*构建与核验.*2.2 秒.*写入工程.*220 ms/s,
  )
  if (process.env.SCREENSHOTS) await sheet.screenshot({ path: process.env.SCREENSHOTS + '/verified.png' })
  // A declaration can match a different member from the verification lead.
  sample.goals = {
    ...sample.goals,
    a: { ...sample.goals.a, display_id: 'L27' },
    b: { ...sample.goals.b, display_id: 'L47' },
    c: { ...sample.goals.c, display_id: 'L50' },
    main: { ...sample.goals.main, display_id: 'T04', decl: 'Main.P54.ellipsoidBernstein' },
  }
  sample.events = sample.events.map((e) =>
    e.kind.startsWith('checkpoint_') ? { ...e, data: { ...e.data, reason: 'scope', task: 'a' } } : e,
  )
  await p.goto('http://tenon.test/?run=sample&panel=journal')
  await p.click('#logFind')
  await p.fill('#logTools input', 'Main.P54.ellipsoidBernstein')
  const batchRows = p.locator('.logHit [data-log-event]').filter({ hasText: '联合核验' })
  await batchRows.first().waitFor()
  assert.equal(await batchRows.count(), 4)
  for (const row of await batchRows.all()) {
    assert.match(await row.innerText(), /联合核验 L27、L47、L50、T04/)
    assert.equal(await row.locator('span mark').innerText(), 'T04')
    assert.doesNotMatch(await row.innerText(), /scope/)
  }
  await batchRows.first().click()
  await p.waitForSelector('.logChosen')
  await p.click('[data-action=logBack]')
  assert.equal(await p.inputValue('#logTools input'), 'Main.P54.ellipsoidBernstein')
  // Keep distinct claims visible and spoken even at identical timestamps.
  const firstInvalid = sample.events.length
  sample.events.splice(
    -1,
    1,
    ...['a', 'b', 'c'].map((goal, i) => ({
      id: firstInvalid + i,
      time: new Date(firstInvalid * 1000).toISOString(),
      agent: 'prover:' + goal,
      kind: 'invalidated',
      data: { task: 'a', goal, job: i + 1, task_id: 'prove:' + goal },
    })),
    {
      ...sample.events.at(-1),
      id: firstInvalid + 3,
      time: new Date((firstInvalid + 1) * 1000).toISOString(),
    },
  )
  sample.event_count = sample.events.length
  await atFrame(firstInvalid + 1)
  await p.click('#close')
  for (const [step, label] of [
    ['', 'L47'],
    ['prev', 'L27'],
    ['next', 'L47'],
    ['next', 'L50'],
  ]) {
    if (step) await p.click('#dockBody [data-action=' + step + ']')
    await p
      .locator('#moment')
      .filter({ hasText: label + ' 条件核验失效' })
      .waitFor()
    assert.ok((await p.getAttribute('#seek', 'aria-valuetext')).startsWith(label + ' 条件核验失效 '))
  }
  Object.assign(sample, batchReplay, { id: 'sample', statement: '联合试证' })
  await p.goto('http://tenon.test/?run=sample&panel=journal')
  await sheet.locator('.taskHeader').first().waitFor()
  assert.equal(await sheet.locator('.taskHeader').count(), 1)
  assert.match(await sheet.locator('.taskHeader').innerText(), /直证/)
  assert.equal(await sheet.locator('.taskCount').innerText(), '等 2 项')
  await sheet.locator('.taskGoal [data-node=b]').click()
  await sheet.locator('[data-prover]').first().click()
  assert.equal(await sheet.locator('.locate .events .revision [data-node]').count(), 2)
  await sheet.locator('.locate .events .revision [data-node=a]').click()
  await sheet.locator('[data-prover]').first().waitFor()
  Object.assign(sample, alternativeReplay, { id: 'sample', statement: '备选证明' })
  await p.goto('http://tenon.test/?run=sample&panel=journal')
  await active.locator('.taskHeader').first().waitFor()
  assert.equal(await usage.innerText(), '2 / 4')
  assert.equal(await sheet.locator('[data-pool=lean] .usage b').innerText(), '—')
  assert.equal(await active.locator('.taskGoal [data-node=a]').count(), 2)
  assert.match(await active.innerText(), /备选证明/)
  assert.doesNotMatch(await active.innerText(), /正在规划|排队中/)
  Object.assign(sample, doctorReplay, { id: 'sample', statement: '诊断阻塞' })
  await p.goto('http://tenon.test/?run=sample&panel=journal')
  const diagnostic = sheet.locator('.task:has([data-kind=doctor])')
  await diagnostic.locator('.taskHeader').first().waitFor()
  assert.match(await diagnostic.innerText(), /建议暂缓合成/)
  assert.match(await diagnostic.innerText(), /先完成未决依赖/)
  await diagnostic.locator('.taskHeader').click()
  assert.match(await diagnostic.locator('.events').innerText(), /请求诊断/)
  await diagnostic.locator('[data-node=a]').first().click()
  await sheet.locator('[data-prover]').first().waitFor()
  const activity = proofActivityReplay()
  Object.assign(sample, activity.sample, { id: 'sample', event_count: activity.sample.events.length })
  sample.scope = { event_id: 1, items: [{ goal: 'main', statement: '不确定性原理' }] }
  sample.goals = { ...sample.goals, a: { title: 'L52 convolution identity', statement: '卷积恒等式' } }
  for (const width of [1280, 320]) {
    await p.setViewportSize({ width, height: 800 })
    await atFrame(activity.warning)
    const row = active.locator('.task')
    assert.equal(await row.locator('.longSearch strong').innerText(), '持续检索 尚未试证')
    assert.equal(await row.locator('.proofStats').count(), 0)
    await row.locator('.taskHeader').press('Enter')
    assert.match(
      await row.locator('.proofStats').innerText(),
      /任务累计 13 次请求.*连续查阅 12.*尚无草稿.*最近操作 读取文件/s,
    )
    assert.ok(await row.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    if (process.env.SCREENSHOTS)
      await sheet.screenshot({ path: process.env.SCREENSHOTS + '/search-' + width + '.png' })
    await atFrame(activity.check)
    assert.equal(await row.locator('.taskResult strong').innerText(), 'Lean 试检')
    if (process.env.SCREENSHOTS)
      await sheet.screenshot({ path: process.env.SCREENSHOTS + '/check-' + width + '.png' })
    await atFrame(activity.revise)
    assert.equal(await row.locator('.taskResult strong').innerText(), '修正证明')
    await row.locator('.taskHeader').click()
    assert.match(await row.locator('.proofStats').innerText(), /草稿 v1.*最近进展 已保存，试检未通过/s)
    assert.ok(await row.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    if (process.env.SCREENSHOTS)
      await sheet.screenshot({ path: process.env.SCREENSHOTS + '/revision-' + width + '.png' })
    await atFrame(activity.handoff)
    assert.equal(await row.locator('.taskResult strong').innerText(), '等待重新规划')
    assert.equal(await sheet.locator('#submittedList').count(), 0)
    if (process.env.SCREENSHOTS)
      await sheet.screenshot({ path: process.env.SCREENSHOTS + '/handoff-' + width + '.png' })
  }
  const flash = proofActivityReplay({ read_warn: 3 })
  sample.events = flash.sample.events
  sample.event_count = sample.events.length
  await atFrame(flash.warning)
  assert.equal(await active.locator('.longSearch strong').innerText(), '持续检索 尚未试证')
  await active.locator('.taskHeader').click()
  assert.match(await active.locator('.proofStats').innerText(), /任务累计 4 次请求.*连续查阅 3/s)
  if (process.env.SCREENSHOTS) await sheet.screenshot({ path: process.env.SCREENSHOTS + '/flash-320.png' })
  await p.setViewportSize({ width: 1280, height: 800 })
  // Both preparation surfaces use the same delayed interpolation. Advancing
  // the virtual clock changes the tenths in place before the next HTTP poll.
  const epoch = Date.UTC(2026, 11, 18, 10, 5, 0)
  await p.clock.install({ time: new Date(epoch - 10000) })
  await p.clock.pauseAt(new Date(epoch))
  for (const key of Object.keys(sample)) delete sample[key]
  Object.assign(sample, {
    id: 'sample',
    statement: '准备测试',
    goal: 'root',
    owner: 'llm',
    state: 'preparing',
    jobs: [],
    agents: [],
    decisions: [],
    progress: {},
    goals: {},
    events: [],
    input: { kind: 'problem', text: '计时测试' },
  })
  const event = (ms, kind, data = {}, agent = null) => {
    sample.events.push({
      id: sample.events.length + 1,
      time: new Date(epoch + ms).toISOString(),
      kind,
      agent,
      data,
    })
    sample.event_count = sample.events.length
  }
  event(-4200, 'setup', { task: 'environment' })
  await p.goto('http://tenon.test/?run=sample&panel=journal')
  const setup = p.locator('#requestCue .taskClock'),
    progress = sheet.locator('.setupLog .taskClock')
  await progress.waitFor()
  assert.equal(await progress.textContent(), '3.8 秒')
  assert.equal(await setup.textContent(), '3.8 秒')
  await p.clock.runFor(300)
  assert.equal(await progress.textContent(), '4.1 秒')
  assert.equal(await setup.textContent(), '4.1 秒')
  sample.state = 'running'
  event(400, 'prepared')
  event(400, 'start')
  event(400, 'state', { state: 'running' })
  event(400, 'model_request', { role: 'owner', task: 'intake' }, 'owner')
  await p.clock.runFor(100)
  const intake = sheet.locator('.taskMeta .taskClock[data-ticking]')
  await intake.waitFor()
  assert.equal(await progress.textContent(), '4.6 秒')
  assert.equal(await intake.textContent(), '0.0 秒')
  await p.clock.runFor(1450)
  assert.equal(await intake.textContent(), '0.3 秒')
  assert.match(await p.locator('#runElapsed').textContent(), /^\d\d:\d\d:\d\d$/)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
