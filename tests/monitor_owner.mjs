import { chinesePage } from './locale.mjs'
// All requests are intercepted, including live replies and file uploads.
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { run } from './monitor_timeline.mjs'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
const msg = (id, text, reply = null) => ({ id, text, reply, time: '2026-01-01T01:02:03Z' })
const sample = [
  '### 本次证明',
  '测试公式 \\(n+0=n\\)',
  '**严格性**依赖 [[claim:a]] 和 [[def:Demo.Weak]]。',
  '| 命题 | 进度 |',
  '| :-- | --: |',
  '| [[T01]] | *完成* |',
  '| [[claim:b]] | ~~未通过~~ 已验证 |',
  '1. 检查条件 [[claim:missingGoal]]',
  '2. 合并证明',
  '> 只需关注 `[[claim:a]]`。',
  '```lean',
  '<img src="x" onerror=alert(1)>',
  '```',
  '[文档](https://example.org) [恶意](javascript:alert(1)) <script>alert(2)</script>',
].join('\n')
const view = {
  ...run,
  id: 'demo',
  interactive: true,
  state: 'running',
  event_count: run.events.length,
  actions: ['pause', 'chat', 'stop'],
  messages: [msg(1, '**当前**进度如何？', sample)],
}
const def = {
  id: 'd',
  name: 'Demo.Weak',
  kind: 'definition',
  keyword: 'def',
  workspace: 'main',
  module: 'Demo',
  status: 'source',
  file: 'Demo.lean',
  refs: [],
  code: 'def Weak := True',
}
const writes = [],
  errors = []
let stream = { status: 'idle', ids: [], last_reply: 1 },
  fail = false,
  streamReads = 0
try {
  const p = await chinesePage(browser, { viewport: { width: 1250, height: 770 }, reducedMotion: 'reduce' })
  p.setDefaultTimeout(5000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.route('**/*', (route) => {
    const path = new URL(route.request().url()).pathname
    const json = (data) => route.fulfill({ json: data })
    if (path === '/api/runs') return json([view])
    if (path === '/api/runs/demo') return json(view)
    if (path === '/api/runs/demo/library') return json({ blocks: [def] })
    if (path === '/api/runs/demo/library/d') return json(def)
    if (path === '/api/runs/demo/owner') {
      streamReads++
      return json(stream)
    }
    if (path === '/api/runs/demo/action') {
      const body = route.request().postDataJSON()
      writes.push(body)
      if (fail) return route.fulfill({ status: 409, json: { error: '请重试' } })
      const id = view.messages.length + 1
      view.messages.push({ ...msg(id, body.message), files: body.files?.map((f) => f.name) })
      stream = { status: 'queued', ahead: 3, ids: [id], last_reply: id - 1 }
      return json({ ok: true, queued: true })
    }
    const file = path === '/' ? 'index.html' : path.slice(1)
    if (!/^[a-z0-9]+\.(html|css|js|svg)$/.test(file)) return route.fulfill({ status: 404, json: {} })
    const mime = { js: 'text/javascript', css: 'text/css', html: 'text/html', svg: 'image/svg+xml' }
    return route.fulfill({
      contentType: mime[file.split('.').at(-1)] + '; charset=utf-8',
      body: readFileSync(new URL('../tenon_panel/web/' + file, import.meta.url)),
    })
  })
  await p.goto('http://localhost/?run=demo&panel=owner')
  await p.waitForSelector('.ownerLine [data-block=d]')
  assert.ok(await p.isHidden('#ownerMode'))
  assert.match(await p.getAttribute('#sendOwner', 'title'), /Shift/)
  assert.equal(await p.textContent('.userLine strong'), '当前')
  assert.equal(await p.textContent('.ownerLine strong'), '严格性')
  assert.equal(await p.textContent('.ownerLine .mdMath'), 'n+0=n')
  assert.equal(await p.locator('.ownerLine table tbody tr').count(), 2)
  assert.equal(await p.locator('.ownerLine ol li').count(), 2)
  assert.equal(await p.textContent('.ownerLine ol span[title="当前视图中暂无此命题"]'), 'missingGoal')
  assert.equal(await p.textContent('.ownerLine blockquote code'), '[[claim:a]]')
  assert.equal(
    await p
      .locator(
        '.ownerLine img,.ownerLine script,.ownerLine a[href^="javascript:"],.ownerLine blockquote button',
      )
      .count(),
    0,
  )
  assert.equal(await p.locator('.ownerLine a').count(), 1)
  assert.equal(await p.locator('.ownerLine [data-node=root]').count(), 1)
  assert.match(await p.textContent('.ownerLine pre'), /<img src=/)
  await p.fill('#ownerText', '这个命题可以复用吗？')
  await p.click('.ownerLine [data-block=d]')
  await p.waitForSelector('#sheet.block')
  await p.click('#back')
  await p.click('.ownerLine [data-node=a]')
  await p.click('#attachClaim')
  assert.equal(await p.inputValue('#ownerText'), '这个命题可以复用吗？')
  assert.equal(await p.locator('#ownerClips .entity').count(), 1)
  const file = (name, content) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(content) })
  await p.setInputFiles('#ownerFiles', file('过大.txt', 'x'.repeat(128 * 1024 + 1)))
  assert.match(await p.textContent('#ownerError'), /128 KiB/)
  await p.setInputFiles('#ownerFiles', [file('补充.md', '使用引理甲'), file('草稿.lean', 'import Mathlib')])
  await p.click('[aria-label="移除 草稿.lean"]')
  assert.equal(await p.locator('#ownerClips button').count(), 2)
  const shot = (name) =>
    process.env.SCREENSHOTS
      ? p.locator('#sheet').screenshot({ path: process.env.SCREENSHOTS + '/' + name + '.png' })
      : null
  await shot('owner')
  fail = true
  await p.click('#sendOwner')
  await p.waitForSelector('#ownerError:has-text("请重试")')
  assert.equal(await p.locator('#ownerClips button').count(), 2)
  fail = false
  await p.click('#sendOwner')
  await p.waitForSelector('.ownerStatus:text-is("排队中")')
  assert.equal(await p.textContent('.ownerStatus'), '排队中')
  assert.equal(writes.length, 2)
  assert.deepEqual(writes[1], {
    action: 'chat',
    expected_state: 'running',
    message: '[[claim:a]]\n这个命题可以复用吗？',
    files: [{ name: '补充.md', content: '使用引理甲' }],
  })
  assert.equal(await p.locator('#ownerClips button').count(), 0)
  assert.match(await p.textContent('.userLine .sentFile'), /补充.md/)
  assert.equal(await p.locator('.userLine [data-node=a]').count(), 1)
  stream.status = 'thinking'
  await p.waitForSelector('.ownerStatus:has-text("正在思考")')
  view.messages.push(msg(3, '还有其他进展吗？'))
  await p.waitForSelector('[data-waiting="3"] .ownerStatus:text-is("排队中")')
  assert.equal(await p.textContent('[data-waiting="2"] .ownerStatus'), '正在思考')
  stream.ids = [2, 3]
  await p.waitForSelector('[data-waiting="3"] .ownerStatus:text-is("正在思考")')
  assert.equal(await p.locator('.ownerStatus').count(), 1)
  await p.fill('#ownerText', '下一条草稿')
  await shot('thinking')
  stream.status = 'streaming'
  stream.text = '可以，**首先**'
  await p.waitForSelector('.streaming strong')
  const hide = (hidden) =>
    p.evaluate((value) => {
      Object.defineProperty(document, 'hidden', { value, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
    }, hidden)
  await hide(true)
  const reads = streamReads
  stream.text += '看 [[claim:b]]。'
  await p.waitForTimeout(500)
  assert.equal(streamReads, reads)
  await hide(false)
  await p.waitForSelector('.streaming [data-node=b]')
  await p.setViewportSize({ width: 375, height: 720 })
  await shot('stream')
  assert.equal(
    await p.evaluate(() => {
      const box = document.getElementById('ownerList')
      return box.scrollWidth <= box.clientWidth + 1
    }),
    true,
  )
  view.messages[1].reply = '可以复用'
  view.messages.at(-1).reply = '**核验完成**'
  stream = { status: 'idle', last_reply: 3 }
  await p.waitForSelector('.ownerLine strong:has-text("核验完成")')
  assert.equal(await p.inputValue('#ownerText'), '下一条草稿')
  assert.equal(await p.locator('.ownerStatus,.streaming').count(), 0)
  assert.deepEqual(errors, [])
  console.log('Owner chat Markdown, references, file handling, drafts and live messages passed')
} finally {
  await browser.close()
}
