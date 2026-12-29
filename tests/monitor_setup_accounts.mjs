// Exercise the production wizard, including a switch from a saved API to Codex.
// All credential files, provisioned tools and account responses live in the fixture.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { chromium } from 'playwright'

import { localDesktop } from './local_desktop.mjs'
const { home, server } = localDesktop()
const requests = []
const api = createServer((req, res) => {
  requests.push([req.method, req.url])
  res.writeHead(200, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({ data: [{ id: 'gpt-5-mini' }, { id: 'gpt-5.1' }] }))
})
let browser
try {
  const [out] = await once(server.stdout, 'data')
  const base = String(out).trim()
  assert.match(base, /^http:\/\/127\.0\.0\.1:\d+\/$/)
  api.listen(0, '127.0.0.1')
  await once(api, 'listening')
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  const context = await browser.newContext({ locale: 'en-US' })
  const page = await context.newPage()
  let loginPages = 0
  const errors = []
  await context.route('**/*', async (route) => {
    const url = route.request().url()
    if (url.startsWith(base)) return route.continue()
    if (url === 'https://auth.openai.com/test') {
      loginPages++
      return route.fulfill({ status: 200, body: 'Offline sign-in' })
    }
    errors.push(url)
    return route.abort()
  })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push([r.status(), r.url()])
  })
  page.setDefaultTimeout(12000)
  const click = (action) =>
    page
      .locator('[data-do=' + action + ']')
      .first()
      .click()
  const picker = (id) => page.locator(`label:has(#${id}) > .tnChoice`)
  const checkMenu = async (id) => {
    const source = page.locator('#' + id)
    assert.equal(await source.getAttribute('aria-hidden'), 'true')
    const field = picker(id)
    await field.click()
    const list = page.locator('#tnList:popover-open')
    await list.waitFor()
    const fit = await field.evaluate((button) => {
      const box = button.getBoundingClientRect()
      const menu = document.getElementById('tnList').getBoundingClientRect()
      return (
        parseFloat(getComputedStyle(button).paddingRight) >= 14 &&
        menu.top >= 0 &&
        menu.bottom <= innerHeight + 1 &&
        menu.left >= 0 &&
        menu.right <= innerWidth + 1 &&
        (menu.top >= box.bottom || menu.bottom <= box.top)
      )
    })
    assert.ok(fit, id)
    await page.keyboard.press('Escape')
    assert.equal(await field.getAttribute('aria-expanded'), 'false')
    assert.ok(await field.evaluate((button) => document.activeElement === button))
  }
  await page.goto(base)
  await page.waitForSelector('[data-do=advance]:enabled')
  // An installed toolchain can fail the smoke proof. Both retry controls must
  // rerun that proof without installing packages or exposing process output.
  const lean = join(home, 'lean')
  const original = readFileSync(lean, 'utf8')
  writeFileSync(
    lean,
    '#!/bin/sh\nif [ "$1" = Check.lean ]; then echo private-lean-output >&2; exit 17; fi\n' + original,
  )
  const operations = []
  page.on('request', (req) => {
    if (req.url() === base + 'api/setup') operations.push(req.postDataJSON().action)
  })
  for (const action of ['advance', 'verify']) {
    const failed = page.waitForResponse(async (res) => {
      if (res.url() !== base + 'api/setup') return false
      const state = await res.json()
      return !state.busy && state.rows?.lean.status === 'error'
    })
    await click(action)
    assert.doesNotMatch(await (await failed).text(), /private-lean-output/)
    await page.waitForSelector('#package-lean [data-do=verify]:enabled')
    assert.equal(await page.locator('[data-do=install-lean]').count(), 0)
    assert.match(await page.innerText('[data-do=advance]'), /Retry verification/)
    assert.doesNotMatch(await page.innerText('body'), /private-lean-output/)
  }
  writeFileSync(lean, original)
  await click('advance')
  await page.waitForSelector('[data-do=signin]')
  assert.deepEqual(
    operations.filter((op) => op === 'verify' || op === 'install'),
    ['verify', 'verify', 'verify'],
  )
  assert.match(await page.innerText('.accountLine'), /Codex App|Codex app/)
  await page.setViewportSize({ width: 375, height: 720 })
  assert.ok(await page.isVisible('[data-do=later]'))
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  if (process.env.SCREENSHOTS)
    await page.screenshot({ path: join(process.env.SCREENSHOTS, 'defer.png'), fullPage: true })
  await click('later')
  await page.waitForSelector('#pilotHome')
  await page.reload()
  await page.waitForSelector('#pilotHome')
  await page.click('#pick:enabled')
  await page.click('#importCopy')
  await page.waitForSelector('#projectDialog .pmSelect:enabled')
  assert.equal(await page.locator('#projectDialog [name=code]').count(), 0)
  assert.equal(await page.getAttribute('#projectDialog [name=archive]', 'accept'), '.tenon,.zip')
  assert.ok(await page.locator('#projectDialog button[type=submit]').isDisabled())
  assert.ok(await page.locator('#projectDialog [name=expected]').isHidden())
  assert.equal(requests.length, 0)
  assert.equal(loginPages, 0)
  await page.setViewportSize({ width: 1200, height: 800 })
  await page.goto(base + '?setup=1')
  await click('advance')
  await page.waitForSelector('[data-do=signin]')
  assert.equal(await page.locator('[data-do=later]').count(), 0)
  assert.equal(await page.locator('[data-do=settings]').isDisabled(), true)
  await page.locator('summary').click()
  await page.fill('#base', 'http://127.0.0.1:' + api.address().port + '/v1')
  await click('api')
  await page.waitForSelector('#model')
  assert.match(await page.inputValue('#model'), /gpt-5\.1$/)
  await click('finish')
  await page.waitForSelector('#pilotHome')
  await page.goto(base + '?setup=1')
  await click('advance')
  await page.waitForSelector('[data-do=signin]')
  const popup = page.waitForEvent('popup')
  await click('signin')
  await page.waitForSelector('#auth a')
  assert.equal(await page.locator('#auth a').getAttribute('href'), 'https://auth.openai.com/test')
  await (await popup).waitForURL('https://auth.openai.com/test')
  assert.equal(loginPages, 1)
  writeFileSync(join(home, 'chatgpt'), '')
  await page.waitForSelector('#model')
  assert.equal(await page.inputValue('#model'), 'gpt-5.4')
  assert.deepEqual(await page.locator('#model option').evaluateAll((list) => list.map((opt) => opt.value)), [
    'gpt-5.4',
    'gpt-5-mini',
  ])
  assert.equal(await page.innerText('.accountEmail'), 'user@example.invalid')
  const profile = () =>
    JSON.parse(readFileSync(join(home, 'state', 'connections.json'), 'utf8')).codex_profile
  const accountId = profile()
  const privateDir = join(home, 'state', 'codex', accountId)
  const marker = join(privateDir, 'history-test')
  writeFileSync(marker, 'keep')
  await click('back')
  assert.equal(await page.innerText('.accountEmail'), 'user@example.invalid')
  await checkMenu('connection')
  await click('device')
  await page.waitForSelector('#authCode')
  assert.equal(await page.innerText('#authCode'), 'TEST-1234')
  writeFileSync(join(home, 'chatgptDeviceCode'), '')
  await page.waitForSelector('#model')
  assert.equal(await page.inputValue('#model'), 'gpt-5.4')
  assert.equal(profile(), accountId)
  assert.equal(readFileSync(marker, 'utf8'), 'keep')
  for (const [width, height] of [
    [1150, 756],
    [320, 640],
  ]) {
    await page.setViewportSize({ width, height })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    for (const id of ['model', 'agents', 'lean', 'effort']) await checkMenu(id)
  }
  await picker('agents').click()
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  assert.equal(await page.inputValue('#agents'), '8')
  await click('preset-balanced')
  assert.equal(await picker('agents').innerText(), '2')
  await picker('model').click()
  await page.locator('#tnList [role=option]').last().click()
  assert.equal(await page.inputValue('#model'), 'gpt-5-mini')
  assert.ok(await picker('model').evaluate((button) => document.activeElement === button))
  await picker('model').click()
  await page.locator('#tnList [role=option]').first().click()
  await picker('effort').click()
  await page.locator('#tnList [role=option]').last().click()
  assert.equal(await page.inputValue('#effort'), 'high')
  await click('finish')
  await page.waitForSelector('#pilotHome')
  assert.ok(!new URL(page.url()).searchParams.has('welcome'))
  await page.click('#pilotToolbar [data-pilot=preferences]')
  const mobileTab = async (key) => {
    await page.click('.cnTabs [data-tab=' + key + ']')
    await page.waitForSelector('.cnScroll[data-page=' + key + ']')
    assert.ok(await page.locator('.cnScroll').evaluate((el) => el.scrollWidth <= el.clientWidth))
    if (key === 'general') {
      await page.waitForSelector('.cnLocation button:enabled')
      const path = realpathSync(join(home, 'state'))
      assert.equal(await page.innerText('.cnLocation bdi'), path)
      await page.evaluate(() =>
        Object.defineProperty(navigator, 'clipboard', {
          value: {
            writeText: async (text) => {
              window.testClipboard = text
            },
          },
        }),
      )
      await page.click('.cnLocation button')
      assert.equal(await page.evaluate(() => window.testClipboard), path)
    }
    if (process.env.SCREENSHOTS)
      await page.locator('#pilotModal').screenshot({
        animations: 'disabled',
        path: join(process.env.SCREENSHOTS, 'settings-' + key + '.png'),
      })
  }
  await mobileTab('run')
  await page.click('[data-profile=performance]')
  await page.waitForSelector('.cnSaved:is(:has-text("已保存"), :has-text("Saved"))')
  assert.equal(await page.inputValue('[data-pref=max_agents]'), '4')
  assert.equal(await page.innerText('.tnChoice:has(+ [data-pref=max_agents])'), '4')
  await page.fill('[data-pref=max_turns]', '29')
  await page.press('[data-pref=max_turns]', 'Enter')
  await page.waitForSelector('.cnSaved:is(:has-text("已保存"), :has-text("Saved"))')
  const caps = await (await page.request.get(base + 'api/capabilities')).json()
  assert.equal(caps.prefs.max_turns, 29)
  assert.equal(caps.prefs.max_agents, 4)
  await page.keyboard.press('Escape')
  await page.reload()
  await page.click('#pilotToolbar [data-pilot=preferences]')
  await mobileTab('run')
  assert.equal(await page.inputValue('[data-pref=max_turns]'), '29')
  await page.click('.cnBack')
  for (const key of ['general', 'environment', 'pilot']) {
    await mobileTab(key)
    if (key === 'environment') {
      assert.equal(operations.includes('components'), false)
      await page.click('[data-tab=components]')
      const codexTool = page.locator('.cnTool').filter({ hasText: 'Codex' })
      assert.equal(await codexTool.locator('bdi').innerText(), realpathSync(join(home, 'codex')))
      await codexTool.locator('button').click()
      assert.equal(await page.evaluate(() => window.testClipboard), realpathSync(join(home, 'codex')))
      assert.equal(await page.locator('.cnTool').count(), 5)
      assert.ok(await page.isDisabled('[data-cache=clear]'))
      assert.ok(await page.locator('.cnScroll').evaluate((el) => el.scrollWidth <= el.clientWidth))
      if (process.env.SCREENSHOTS)
        await page.locator('#pilotModal').screenshot({
          animations: 'disabled',
          path: join(process.env.SCREENSHOTS, 'settings-components.png'),
        })
      await page.click('.cnBack')
      assert.equal(await page.locator('.cnLocation').count(), 0)
    }
    await page.click('.cnBack')
  }
  await mobileTab('connections')
  await page.waitForSelector('.cnConnection .cnEmail:visible')
  assert.equal(await page.innerText('.cnConnection .cnEmail'), 'user@example.invalid')
  await page.click('.cnConnection[data-action=account]')
  assert.equal(await page.innerText('.cnIdentity .cnEmail'), 'user@example.invalid')
  assert.equal(await page.locator('[data-action^=codex_]').count(), 1)
  await page.click('[data-action=codex_logout]')
  await page.click('[data-action=codex_logout]')
  await page.waitForSelector('.cnConnection[data-action=account]')
  assert.match(await page.innerText('.cnSession'), /未登录|Signed out/)
  assert.equal(await page.locator('.cnConnection .cnEmail:visible').count(), 0)
  assert.equal(existsSync(join(privateDir, 'auth.json')), false)
  assert.equal(readFileSync(marker, 'utf8'), 'keep')
  assert.equal(readFileSync(join(home, 'cli', 'auth.json'), 'utf8'), 'personal')
  assert.deepEqual(requests, [['GET', '/v1/models']])
  assert.ok(!readFileSync(join(home, 'rpc'), 'utf8').includes('turn/start'))
  assert.deepEqual(errors, [])
  console.log('API setup, browser sign-in, device code and model selection passed.')
} finally {
  await browser?.close()
  api.close()
  if (server.exitCode == null && server.signalCode == null) {
    const done = once(server, 'exit')
    server.kill()
    await done
  }
  rmSync(home, { recursive: true, force: true })
}
