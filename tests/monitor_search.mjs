import { chinesePage } from './locale.mjs'
// Integrated navigation and UI exercise, all requests intercepted.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
import { run } from './monitor_timeline.mjs'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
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
let messages = []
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
const shot = async (s) => {
  if (process.env.SCREENSHOTS) await p.screenshot({ path: process.env.SCREENSHOTS + '/search-' + s + '.png' })
}
try {
  await p.route('**/*', async (r) => {
    const path = new URL(r.request().url()).pathname
    const json = (data) => r.fulfill({ json: data })
    if (path === '/api/capabilities') return json({ interactive: true, workspace: true })
    if (path === '/api/runs') return json([project])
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
        if (query === '慢') await p.waitForTimeout(600)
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
        return json({ threads: [{ id: 'new', title: '预设', match: '消息中的高斯配对', archived: false }] })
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
  await p.click('#pilotModal [data-pilot=dismiss]')
  await p.click('.pilotActions [data-pilot=history]')
  await p.click('[data-pilot=threadSearch]')
  await p.fill('#threadQuery', '高斯')
  await visible('#threadList .pilotThread mark')
  await p.press('#threadQuery', 'Enter')
  await visible('#searchReturn')
  await p.click('#searchReturn')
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
  assert.deepEqual(errors, [])
  console.log('Stable result geometry, stale replies, paging, history and inline web sources passed')
} catch (e) {
  console.error(errors, (await p.innerText('body')).slice(-400))
  throw e
} finally {
  await browser.close()
}
