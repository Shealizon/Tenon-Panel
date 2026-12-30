import { chinesePage } from './locale.mjs'
// Integrated navigation and UI exercise, all requests intercepted.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
import { run } from './monitor_timeline.mjs'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
const threadTitle = '预设中的一段较长的数学说明及引用文件名和行号，高斯配对'
const p = await chinesePage(browser, { viewport: { width: 1140, height: 740 }, reducedMotion: 'reduce' })
const project = {
  id: '20261214-001122-0123456789',
  title: '加法',
  created: run.events[0].time,
  goal: 'root',
  interactive: true,
  state: 'completed',
  manageable: true,
}
const errors = [],
  sent = []
const time = project.created
let messages = [],
  mixedQueries = 0
const card = {
  type: 'web',
  results: [
    { title: '论文 & 报道', url: 'https://arxiv.org/abs/1706.03762' },
    { url: 'javascript:alert(1)' },
  ],
}
p.setDefaultTimeout(5000)
p.on('pageerror', (e) => errors.push(e.message))
const visible = (s) => p.waitForSelector(s)
let releaseLocal
const localReady = new Promise((resolve) => {
  releaseLocal = resolve
})
const shot = async (s) => {
  if (process.env.SCREENSHOTS) await p.screenshot({ path: process.env.SCREENSHOTS + '/search-' + s + '.png' })
}
try {
  await p.route('**/*', async (r) => {
    const path = new URL(r.request().url()).pathname
    const json = (data) => r.fulfill({ json: data })
    if (path === '/api/capabilities') return json({ interactive: true, workspace: true })
    if (path === '/api/runs') return json([project])
    if (path === '/api/references') return json({ items: [] })
    if (path === '/api/runs/' + project.id) return json({ ...run, ...project })
    if (path === '/api/pilot') {
      const req = r.request().postDataJSON()
      const state = {
        thread: { id: req.thread || 'new' },
        messages,
        status: 'idle',
        settings: { access: 'confirm' },
        tasks: [],
      }
      if (req.action === 'search') {
        const { query, scope, offset } = req
        if (scope === 'project' && ['', '命中', 'x+y=z', '末字'].includes(query)) {
          const statement =
            '已知 $x>0$，' +
            '前提'.repeat(32) +
            '$\\widehat{\\varphi}\\equiv 1$，命中 $x+y=z$。' +
            '结论'.repeat(60) +
            '末字'
          return json({
            type: 'search',
            query,
            scope,
            total: 1,
            results: [{ kind: 'claim', key: 'a', run: project.id, label: '摘要', statement }],
          })
        }
        if (query === '慢') await p.waitForTimeout(600)
        if (scope === 'mathlib') return r.fulfill({ status: 400, json: { error: '当前工程未引用 Mathlib' } })
        if (scope === 'system_mathlib') {
          await localReady
          const name = 'Finset.sum_range_succ_mul_sum_range_succ'
          return json({
            type: 'search',
            query,
            scope,
            total: 1,
            results: [{ kind: 'mathlib', label: name, decl: name, statement: 'old signature' }],
          })
        }
        if (query === '定位') {
          mixedQueries++
          const results = Array.from({ length: 24 }, (_, i) => ({
            kind: i === 16 ? 'block' : 'claim',
            run: project.id,
            key: i === 16 ? 'sel' : i === 17 ? 'missing' : i % 2 ? 'b' : 'a',
            label: '定位 ' + (i + 1),
            statement: '样例文字 '.repeat(6),
          }))
          return json({ type: 'search', query, scope, total: results.length, results })
        }
        if (query === 'M01')
          return json({
            type: 'search',
            query,
            scope,
            total: 1,
            results: [
              {
                kind: 'block',
                key: 'old',
                run: project.id,
                display_id: 'M01',
                decl: 'Main.refutation',
                refutes: 'a',
                status: 'refuted',
                archived: true,
                project_title: project.title,
              },
            ],
          })
        if (query === 'Main.test' || query === 'T02')
          return json({
            type: 'search',
            query,
            scope,
            total: 1,
            results: [
              {
                kind: query === 'T02' ? 'block' : 'claim',
                run: project.id,
                key: 'a',
                label: 'Main.test',
                display_id: 'T02',
                project_title: project.title,
                preset: { name: '样本', version: 1 },
              },
            ],
          })
        const total = !query ? 1 : query === '空' ? 0 : 30
        const results = Array.from({ length: Math.min(24, total - offset) }, (_, i) => ({
          kind: 'project',
          label: '项目 ' + query + ' ' + (i + offset),
          run: project.id,
          key: project.id,
          statement: '检索 ' + query + ' <br>',
        }))
        return json({ type: 'search', query, scope, total, results })
      }
      if (req.action === 'list')
        return json({
          threads: [{ id: 'new', title: threadTitle, match: '消息中的高斯配对', archived: false }],
        })
      if (req.action === 'send') {
        sent.push(req)
        messages = [
          { id: 1, text: req.message, files: [], time, role: 'user', web_search: req.web_search },
          { id: 2, text: '查阅论文[1]。', card, files: [], time, role: 'pilot' },
        ]
        return json({ ...state, messages })
      }
      return json(state)
    }
    if (path.startsWith('/api/')) return json({ blocks: [] })
    const file = path === '/' ? 'index.html' : path.slice(1)
    if (!/^[\w./-]+$/.test(file) || file.includes('..')) return r.abort()
    const mime = {
      js: 'text/javascript',
      css: 'text/css',
      html: 'text/html',
      svg: 'image/svg+xml',
      woff2: 'font/woff2',
    }
    return r.fulfill({
      contentType: mime[file.split('.').at(-1)],
      body: readFileSync(new URL('../tenon_panel/web/' + file, import.meta.url)),
    })
  })
  await p.goto('http://localhost/')
  await visible('#ownerText:enabled')
  await p.click('[data-pilot=search]')
  const input = p.locator('#pilotQ')
  await visible('#pilotResults button')
  const rect = await input.boundingBox()
  await input.fill('空')
  await visible('#pilotResults .queryEmpty')
  assert.deepEqual(await input.boundingBox(), rect)
  await input.fill('慢')
  await p.waitForTimeout(260)
  await input.fill('加法')
  await visible('#pilotResults button mark')
  await p.waitForTimeout(650)
  assert.deepEqual(await input.boundingBox(), rect)
  assert.match(await p.innerText('#pilotResults'), /加法/)
  assert.equal(await p.locator('#pilotResults br').count(), 0)
  await p.click('.queryMore')
  await visible('[data-row="29"]')
  await p.click('[data-row="26"]')
  await visible('#ownerChat')
  await p.click('#searchReturn')
  await visible('#pilotResults [data-row="26"].queryActive')
  assert.equal(await input.inputValue(), '加法')
  assert.ok((await p.locator('#pilotResults').evaluate((el) => el.scrollTop)) > 0)
  await p.goForward()
  await visible('#ownerChat')
  await p.goBack()
  await visible('#pilotResults [data-row="26"]')
  await p.setViewportSize({ width: 350, height: 680 })
  await input.fill('高斯')
  await visible('#pilotResults mark:has-text("高斯")')
  await input.press('ArrowDown')
  await input.press('ArrowDown')
  await visible('[data-row="1"].queryActive')
  await shot('list')
  await input.press('Enter')
  await visible('#ownerChat')
  assert.ok(await p.locator('header').evaluate((el) => el.scrollWidth <= el.clientWidth))
  await p.click('#searchReturn')
  await visible('#pilotResults mark')
  await p.click('#sheet.search #close')
  await p.click('.pilotActions [data-pilot=history]')
  await p.click('[data-pilot=threadSearch]')
  await p.fill('#threadQuery', '高斯')
  await visible('#threadList .pilotThread mark')
  await p.press('#threadQuery', 'Enter')
  await visible('#searchReturn')
  await p.click('#searchReturn')
  await visible('#threadList .pilotThread mark')
  assert.match(await p.innerText('#threadList .pilotThread span'), /^….*高斯/)
  await p.hover('#threadList .pilotThread')
  await p.click('#threadList [data-pilot=rename]')
  assert.equal(await p.inputValue('#threadName'), threadTitle)
  const renamed = p.waitForRequest(
    (r) => r.url().endsWith('/api/pilot') && r.postDataJSON().action === 'update',
  )
  await p.click('#pilotModal [data-pilot=name]')
  assert.equal((await renamed).postDataJSON().title, threadTitle)
  await visible('#threadList .pilotThread mark')
  await p.keyboard.press('Escape')
  assert.equal(await p.locator('#pilotWeb,#webNotice').count(), 0)
  await p.fill('#ownerText', '查找报道')
  await p.press('#ownerText', 'Enter')
  await visible('.webRef')
  assert.equal(sent[0].web_search, undefined)
  assert.equal(sent[0].mode, 'economy')
  assert.equal(sent[0].system_env, 'mathlib')
  await p.click('.webSources summary')
  assert.equal(await p.locator('.webSources a').count(), 1)
  assert.equal(await p.getAttribute('.webRef', 'href'), card.results[0].url)
  await shot('sources')
  await p.fill('#ownerText', '下一条')
  await p.press('#ownerText', 'Enter')
  await visible('.userLine:has-text("下一条")')
  assert.ok(!sent[1].web_search)
  const mathRun = structuredClone(run)
  mathRun.goals.a.statement = '给定自然数 a 和 b，证明 (a + b) + 1 = (b + a) + 1。'
  mathRun.goals.b.statement = '对任意自然数 a 和 b，a + b = b + a。'
  const header = 'theorem Main.swap (a b : Nat) : a + b = b + a'
  mathRun.goals.b.header = header
  mathRun.goals.b.decl = 'Main.swap'
  await p.route('**/api/runs/' + project.id, (r) => r.fulfill({ json: { ...mathRun, ...project } }))
  await p.goto('http://localhost/?run=' + project.id + '&panel=claims&scene=tree&view=map')
  for (const [query, key] of [
    ['(a + b) + 1 = (b + a) + 1', 'a'],
    ['(a+b)+1=(b+a)+1', 'a'],
    ['（a＋b）＋1＝（b＋a）＋1', 'a'],
    ['（a＋b）＋１＝（b＋a）＋１', 'a'],
    ['（a+b）+1=(b+a)+1', 'a'],
    [header, 'b'],
    ['（a b：Nat）：a＋b＝b＋a', 'b'],
    ['a+b=b+a', 'b'],
    ['a + b = b + a', 'b'],
  ]) {
    await p.fill('#proofQuery', query)
    await visible('#claimResults [data-node=' + key + '] mark')
    assert.equal(await p.locator('#claimResults [data-node]').count(), 1)
    const hit = await p.locator('#claimResults mark').first().innerText()
    assert.equal(hit.replace(/\s/g, ''), query.normalize('NFKC').replace(/\s/g, ''))
  }
  await p.fill('#proofQuery', header.replace('Nat', 'Int'))
  await visible('#claimResults :text("无匹配命题")')
  await p.fill('#proofQuery', 'a + b = a + b')
  await visible('#claimResults :text("无匹配命题")')
  assert.equal(await p.locator('#claimResults [data-node]').count(), 0)
  const search = () => p.locator('[data-pilot=search]:visible').first().click()
  const close = () => p.click('#sheet.search #close')
  await p.click('[data-claim-tab=accepted]')
  await p.fill('#proofQuery', 'a + b = b + a')
  // The compact sheet owns focus. Exercise the fold handle only on a
  // side-by-side layout, and exercise search from a closed sheet on mobile.
  assert.equal(await p.locator('header').evaluate((el) => el.inert), true)
  assert.equal(await p.isVisible('#splitter'), false)
  await p.setViewportSize({ width: 930, height: 740 })
  await visible('#splitter')
  for (const before of ['claims', 'folded', 'closed']) {
    if (before === 'folded') await p.press('#splitter', 'Enter')
    if (before === 'closed') {
      await p.setViewportSize({ width: 350, height: 680 })
      await visible('#sheet[aria-modal=true]')
      await p.click('#close')
      await p.waitForSelector('#sheet', { state: 'hidden' })
      assert.equal(await p.locator('header').evaluate((el) => el.inert), false)
    }
    await search()
    await visible('#sheet.search #pilotQ')
    assert.equal(await p.isVisible('#pilotModal'), false)
    if (before === 'claims') {
      const summary = p.locator('#pilotResults [data-kind=claim] small').last()
      await summary.locator('.mathCompact').waitFor()
      assert.doesNotMatch(await summary.innerText(), /[$\\]/)
      assert.match(await summary.innerText(), /…$/)
      await input.fill('命中')
      await summary.locator('mark:has-text("命中")').waitFor()
      assert.doesNotMatch(await summary.innerText(), /[$\\]/)
      await input.fill('x+y=z')
      await summary.locator('mark .mathCompact').waitFor()
      assert.doesNotMatch(await summary.innerText(), /[$\\]/)
      await input.fill('末字')
      await summary.locator('mark:has-text("末字")').waitFor()
    }
    await input.fill('M01')
    await visible('#pilotResults [data-kind=block]')
    // A previous branch must not overwrite the live verdict of its namesake.
    const prior = await p.innerText('#pilotResults')
    assert.match(prior, /M01 否定 Main.refutation.*加法.*旧方案/s)
    assert.doesNotMatch(prior, /已证伪/)
    await input.fill('Main.test')
    await p.click('#pilotResults [data-kind=claim]')
    await visible('#sheet.node')
    await p.click(before === 'folded' ? '#searchReturn' : '#back')
    await visible('#pilotResults [data-kind=claim]')
    await close()
    if (before !== 'claims') assert.equal(await p.isVisible('#sheet'), false)
    if (before === 'folded') await p.press('#splitter', 'Enter')
    if (before !== 'closed') {
      assert.equal(await p.inputValue('#proofQuery'), 'a + b = b + a')
      assert.equal(await p.getAttribute('[data-claim-tab=accepted]', 'aria-pressed'), 'true')
    }
  }
  await search()
  await p.selectOption('#pilotScope', 'projects')
  await input.fill('T02')
  await visible('#pilotResults [data-kind=block]')
  assert.match(await p.innerText('#pilotResults'), /样本 v1/)
  await p.selectOption('#pilotScope', 'mathlib')
  await input.fill('sum_range_succ')
  await p.click('[data-pilot=localMathlib]')
  assert.equal(await p.locator('#pilotResults').textContent(), '')
  assert.match(await p.innerText('#hitCount'), /本机 Mathlib/)
  releaseLocal()
  const title = p.locator('#pilotResults summary > span')
  await title.waitFor()
  assert.ok(
    await p.locator('#sheet.search .tnChoice > span').evaluate((el) => el.scrollWidth <= el.clientWidth),
  )
  await shot('mathlib')
  assert.equal(await title.textContent(), 'Finset.sum_range_succ_mul_sum_range_succ')
  assert.equal(await title.locator('mark').count(), 2)
  assert.equal(await title.evaluate((el) => getComputedStyle(el).display === 'flex'), false)
  await title.click()
  await visible('#pilotResults details[open]')
  await input.press('Enter')
  await title.waitFor()
  assert.equal(await p.locator('#pilotResults details[open]').count(), 0)
  await input.fill('Finset.sum_range_succ')
  assert.equal(await p.locator('#pilotResults').textContent(), '')
  await title.waitFor()
  assert.equal(await p.locator('#pilotResults details[open]').count(), 0)

  // A same-project result reuses the active list. Never fall back to a
  // detached reply, a different claim or another project's search text.
  await p.setViewportSize({ width: 1366, height: 800 })
  const blockData = {
    id: 'sel',
    name: 'Demo.example',
    kind: 'theorem',
    file: 'Demo.lean',
    workspace: 'demo',
    goals: [],
    refs: [],
  }
  await p.route('**/api/runs/' + project.id + '/library', (r) => r.fulfill({ json: { blocks: [blockData] } }))
  await p.route('**/api/runs/' + project.id + '/library/sel', (r) =>
    r.fulfill({ json: { ...blockData, code: 'theorem Demo.example : True := by trivial' } }),
  )
  await p.goto('http://localhost/?run=' + project.id + '&scene=tree&view=map')
  await search()
  await p.selectOption('#pilotScope', 'project')
  await input.fill('定位')
  const mixedRow = (n) => p.locator('#pilotResults [data-row="' + n + '"]')
  await mixedRow(15).waitFor()
  await p.evaluate(() => {
    window.list = document.querySelector('#pilotResults')
  })
  await mixedRow(15).click()
  await visible('#sheet.node')
  await visible('#searchDock .queryActive[data-row="15"]')
  assert.equal(await p.isVisible('#searchReturn'), false)
  assert.ok(await p.isVisible('#back'))
  await shot('docked-claim')
  await mixedRow(16).click()
  await visible('#sheet.block .blockCode')
  assert.match(await p.innerText('#sheet.block'), /Demo.example/)
  assert.ok(await p.evaluate(() => window.list === document.getElementById('pilotResults')))
  const top = () => p.locator('#pilotResults').evaluate((el) => el.scrollTop)
  const at = await top()
  assert.ok(at > 0)
  await shot('docked-block')
  await p.click('#searchDock .searchBar button')
  assert.ok(await p.isHidden('#searchDock'))
  assert.ok(await p.isVisible('#searchReturn'))
  assert.ok(await p.isVisible('#sheet.block'))
  await search()
  assert.equal(await top(), at)
  assert.equal(await input.inputValue(), '定位')
  assert.equal(await p.inputValue('#pilotScope'), 'project')
  assert.equal(mixedQueries, 1)
  await mixedRow(17).click()
  assert.ok(await p.isVisible('#sheet.block'))
  await p.setViewportSize({ width: 1000, height: 720 })
  await p.waitForFunction(() => document.getElementById('stage').clientWidth >= 336)
  assert.ok(await p.locator('#workspace').evaluate((el) => el.scrollWidth <= el.clientWidth))
  await p.setViewportSize({ width: 390, height: 760 })
  assert.equal(await p.isVisible('#searchDock'), false)
  await visible('#sheet[aria-modal=true]')
  await p.click('#sheet #back')
  await visible('#sheet.search .queryActive[data-row="16"]')
  assert.equal(await input.inputValue(), '定位')
  await p.goForward()
  await visible('#sheet.block')
  await p.goBack()
  await visible('#sheet.search .queryActive[data-row="16"]')
  assert.equal(await p.locator('#pilotQ').count(), 1)
  await close()
  await p.unroute('**/api/runs/' + project.id + '/library')
  // Replay starts without a library visit. The query and count follow the
  // playhead even if a live-index response from an earlier search arrives late.
  await p.setViewportSize({ width: 1140, height: 740 })
  const extras = Array.from({ length: 26 }, (_, i) => ({
    id: 'entry-' + i,
    name: 'Demo.extra' + i,
    kind: 'definition',
    file: 'Demo.lean',
    workspace: 'demo',
    goals: [],
    refs: [],
  }))
  const joined = { ...extras[0], kind: 'theorem', name: 'Main.swap', id: 'swap', goals: ['b'] }
  const libraryReady = Promise.withResolvers()
  await p.route('**/api/runs/' + project.id + '/library', async (r) => {
    await libraryReady.promise
    return r.fulfill({ json: { blocks: [...extras, joined] } })
  })
  const projectQueries = []
  p.on('request', (request) => {
    if (request.url().endsWith('/api/pilot')) {
      const body = request.postDataJSON()
      if (body.action === 'search' && body.scope === 'project') projectQueries.push(body.query)
    }
  })
  await p.goto('http://localhost/?run=' + project.id + '&event=1')
  await visible('#seek')
  await search()
  await visible('#pilotResults .queryEmpty')
  assert.equal(await p.innerText('#hitCount'), '0 项')
  await input.fill('Main.swap')
  await visible('#pilotResults .queryEmpty')
  assert.equal(await p.innerText('#hitCount'), '0 项结果')
  const seek = (key) => p.press('#seek', key)
  await seek('End')
  await visible('#hitCount:text("检索中")')
  await seek('Home')
  libraryReady.resolve()
  await visible('#pilotResults .queryEmpty')
  assert.equal(await p.innerText('#hitCount'), '0 项结果')
  await seek('End')
  await visible('#pilotResults [data-key="b"]')
  assert.equal(await p.innerText('#hitCount'), '1 项结果')
  await input.fill(header)
  await visible('#pilotResults [data-key="b"] mark')
  await input.fill('')
  await visible('#pilotResults .queryMore')
  assert.equal(await p.innerText('#hitCount'), '29 项')
  await p.click('#pilotResults .queryMore')
  await visible('#pilotResults [data-row="28"]')
  assert.equal(await p.locator('#pilotResults [data-row]').count(), 29)
  await input.fill('Main.swap')
  await visible('#pilotResults [data-key="b"]')
  await p.click('#pilotResults [data-key="b"]')
  await visible('#sheet.node')
  assert.ok(await p.isVisible('#searchDock'))
  assert.equal(await p.isVisible('#searchReturn'), false)
  await p.click('#back')
  await visible('#pilotResults [data-key="b"]')
  await seek('Home')
  await visible('#pilotResults .queryEmpty')
  assert.equal(await p.isVisible('#searchReturn'), false)
  await p.goForward()
  await visible('#pilotResults .queryEmpty')
  assert.equal(await p.isVisible('#searchReturn'), false)
  assert.equal(new URL(p.url()).searchParams.get('event'), '1')
  assert.deepEqual(projectQueries, [])
  await p.selectOption('#pilotScope', 'projects')
  await input.fill('Main.test')
  await p.click('#pilotResults [data-kind=claim]')
  assert.equal(await p.isVisible('#searchReturn'), false)
  assert.equal(await p.isVisible('#sheet.search'), true)
  await p.selectOption('#pilotScope', 'project')
  await p.click('[data-action=exit]')
  await input.fill('慢')
  await p.waitForRequest((r) => r.url().endsWith('/api/pilot') && r.postDataJSON()?.query === '慢')
  await p.click('[data-action=replay]')
  await seek('Home')
  await visible('#pilotResults .queryEmpty')
  await p.waitForTimeout(650)
  assert.equal(await p.innerText('#hitCount'), '0 项结果')
  assert.equal(await p.locator('#pilotResults [data-row]').count(), 0)
  assert.deepEqual(errors, [])
  console.log('Stable result geometry, stale replies, paging, history and inline web sources passed')
} catch (e) {
  console.error(errors, (await p.innerText('body')).slice(-400))
  throw e
} finally {
  await browser.close()
}
