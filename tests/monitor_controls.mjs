import { chinesePage } from './locale.mjs'
// Exercise the shared listbox in the real page. No network, models or project writes.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
const choices = ['astra', 'ultra', 'long-model-name-with-extra-label-and-details'.repeat(2)]
const presets = Array.from({ length: 18 }, (_, i) => ({
  name: '常用分析引理 ' + i,
  id: String(i),
  version: 2,
}))
const settings = { model: choices[0], access: 'confirm', calls: 0, tokens: 0 }
const errors = []
try {
  const p = await chinesePage(browser, { viewport: { width: 1140, height: 755 }, reducedMotion: 'reduce' })
  p.setDefaultTimeout(3500)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.route('**/*', (r) => {
    const path = new URL(r.request().url()).pathname
    if (path === '/api/capabilities')
      return r.fulfill({ json: { interactive: true, workspace: true, choices, max_agents_limit: 8 } })
    if (path === '/api/runs') return r.fulfill({ json: [] })
    if (path === '/api/pilot') {
      const req = r.request().postDataJSON()
      return r.fulfill({
        json:
          req.action === 'search'
            ? { type: 'search', query: req.query, scope: req.scope, total: 0, results: [] }
            : { thread: { id: 'new' }, messages: [], status: 'idle', settings, tasks: [] },
      })
    }
    if (path === '/api/presets') return r.fulfill({ json: { presets, current: null } })
    if (path === '/api/projects/inspect') return r.fulfill({ json: { name: 'sample' } })
    const file = path === '/' ? 'index.html' : path.slice(1)
    if (!/^[\w./-]+$/.test(file) || file.includes('..')) return r.abort()
    const type = {
      html: 'text/html',
      js: 'text/javascript',
      css: 'text/css',
      svg: 'image/svg+xml',
      woff2: 'font/woff2',
    }
    try {
      return r.fulfill({
        contentType: type[file.split('.').at(-1)],
        body: readFileSync(new URL('../tenon_panel/web/' + file, import.meta.url)),
      })
    } catch {
      return r.fulfill({ status: 404, body: '' })
    }
  })
  await p.goto('http://tenon.test/')
  const press = (k) => p.keyboard.press(k)
  const shot = async (k) => {
    if (process.env.SCREENSHOTS)
      await p.screenshot({ path: process.env.SCREENSHOTS + '/controls-' + k + '.png' })
  }
  const box = (id) => p.locator('.tnChoice:has(+#' + id + ')')
  const active = p.locator('#tnList [data-active]')
  const menu = p.locator('#tnList')
  async function assertFits() {
    const r = await menu.boundingBox()
    assert.ok(
      r &&
        r.x >= 8 &&
        r.y >= 8 &&
        r.x + r.width <= p.viewportSize().width - 8 &&
        r.y + r.height <= p.viewportSize().height - 8,
      JSON.stringify(r),
    )
  }
  await p.click('[data-pilot=search]')
  const scope = box('pilotScope')
  const initial = await p.locator('#pilotQ').boundingBox()
  assert.ok((await scope.evaluate((el) => parseFloat(getComputedStyle(el).paddingRight))) >= 12)
  await scope.click()
  await shot('search')
  await assertFits()
  assert.equal(await scope.getAttribute('aria-expanded'), 'true')
  assert.equal(await active.textContent(), '全部项目')
  await press('ArrowDown')
  assert.equal(await active.textContent(), '预设')
  assert.equal(await p.inputValue('#pilotScope'), 'projects')
  await press('Escape')
  assert.equal(await scope.getAttribute('aria-expanded'), 'false')
  assert.equal(await p.locator('#sheet.search:visible').count(), 1)
  await press('Space')
  await p.getByRole('option', { name: '预设', exact: true }).click()
  assert.equal(await p.inputValue('#pilotScope'), 'presets')
  assert.equal(await scope.textContent(), '预设')
  assert.deepEqual(await p.locator('#pilotQ').boundingBox(), initial)
  await press('Escape')
  await p.click('[data-pilot=preferences]')
  await box('pilotModel').click()
  await press('u')
  await p.evaluate(() => {
    document.querySelector('#pilotModel').disabled = false
  })
  assert.equal(await active.textContent(), 'ultra')
  await press('Enter')
  assert.equal(await p.inputValue('#pilotModel'), 'ultra')
  await box('pilotAccess').click()
  await press('End')
  await press('Tab')
  assert.equal(await p.inputValue('#pilotAccess'), 'read')
  await press('Escape')
  await p.evaluate(() =>
    localStorage.setItem('tenon.recent.environment', JSON.stringify(['/test/Dir A', '/sample'])),
  )
  await p.click('#pick')
  await p.click('#newProject')
  await box('proofStrategy').click()
  await assertFits()
  await shot('strategy')
  await press('End')
  await press('Enter')
  assert.equal(await p.inputValue('#proofStrategy'), 'hierarchical')
  assert.equal(await p.inputValue('#concurrency'), '4')
  assert.equal(await box('leanSlots').textContent(), '自动')
  await box('leanSlots').click()
  await assertFits()
  await press('End')
  await press('Enter')
  assert.equal(await p.inputValue('#leanSlots'), '8')
  await box('concurrency').click()
  assert.equal(await menu.locator('[role=option]').count(), 8)
  await press('Home')
  await press('Enter')
  assert.equal(await p.inputValue('#concurrency'), '1')
  await p.click('#addEnv')
  await p.fill('#envPath', 'sam')
  await p.getByRole('option', { name: '/sample' }).locator('mark').click()
  assert.equal(await p.inputValue('#envPath'), '/sample')
  await p.setViewportSize({ width: 365, height: 602 })
  assert.ok(await p.locator('.intakeConfig').evaluate((el) => el.scrollWidth <= el.clientWidth))
  await p.locator('.intakeConfig').scrollIntoViewIfNeeded()
  await shot('limits-mobile')
  await box('intakePreset').click()
  await press('End')
  assert.equal(await active.textContent(), '常用分析引理 17 v2')
  await assertFits()
  await shot('presets')
  await press('Enter')
  assert.equal(await p.inputValue('#intakePreset'), '17@2')
  await p.click('#moreConfig')
  await p.locator('#intakeModels .tnChoice').last().click()
  await assertFits()
  await shot('models')
  await p.click('#commissionText')
  assert.equal(await menu.isVisible(), false)
  assert.equal(await p.locator('select:not(.tnSource),input[list]').count(), 0)
  assert.deepEqual(errors, [])
  console.log('Custom select, recent directory, focus, navigation and small-screen fit OK')
} finally {
  await browser.close()
}
