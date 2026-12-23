// Browser behavior only. The installer and protocol are covered with isolated child processes.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { localDesktop } from './local_desktop.mjs'

const { home, server } = localDesktop(true)
let browser
try {
  const [out] = await once(server.stdout, 'data')
  const base = String(out).trim()
  const settings = { preset: 'balanced', max_agents: 4, lean_slots: 0, max_turns: 80 }
  writeFileSync(join(home, 'state', 'preferences.json'), JSON.stringify(settings))
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  for (const [lang, width, height] of [
    ['zh-CN', 1200, 850],
    ['en', 375, 735],
  ]) {
    const p = await browser.newPage({
      viewport: { width, height },
      locale: lang,
      reducedMotion: width < 500 ? 'reduce' : 'no-preference',
    })
    p.setDefaultTimeout(9000)
    const errors = [],
      calls = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('dialog', (d) => d.accept())
    let mathlib = { status: 'optional' },
      paused = false
    const installing = { status: 'installing', elapsed: 125 }
    const sample = { ...installing, stage: 'download', done: 2500, total: 10000 }
    await p.route('**/api/setup', async (r) => {
      const { action, keys } = r.request().postDataJSON()
      calls.push(action)
      if (action === 'install') {
        assert.deepEqual(keys, ['mathlib'])
        mathlib = { ...installing, stage: 'deps' }
      }
      const ready = { status: 'ready' }
      await r.fulfill({
        json: {
          rows: { core: ready, lean: ready, elan: ready, codex: ready, mathlib },
          prefs: settings,
          busy: mathlib.status === 'installing',
          current: 'mathlib',
          paused,
          checked: true,
        },
      })
    })
    // Keep both simulated views of the example collection in sync regardless of response order.
    await p.route('**/api/collections', (r) =>
      r.fulfill({ json: { version: 1, groups: [], members: {}, examples: { group: 'test' } } }),
    )
    await p.route('**/api/examples', (r) =>
      r.fulfill({
        json: {
          group: 'test',
          progress: { status: 'running', done: 1, total: 4, current: 'first' },
          items: [{ key: 'first', title: 'Demo' }],
        },
      }),
    )
    const shot = async (tag) => {
      if (process.env.SCREENSHOTS)
        await p.screenshot({
          path: join(process.env.SCREENSHOTS, lang + '-' + tag + '.png'),
          fullPage: true,
          animations: 'disabled',
        })
    }
    await p.goto(base + '?setup=1&lang=' + lang)
    await p.click('[data-do=install-mathlib]')
    const row = '#package-mathlib '
    await p.waitForSelector(row + '.mlMeter:not([aria-valuenow])')
    assert.equal(await p.innerText(row + '[data-ml-value]'), '02:05')
    const bar = await p.$(row + '.mlMeter')
    mathlib = sample
    await p.waitForSelector(row + '[aria-valuenow="25"]')
    assert.ok(await bar.evaluate((el) => el.isConnected))
    assert.match(await p.innerText(row + '[data-ml-stage]'), /2,500.*10,000/)
    await shot('setup')
    await p.click('#browse')
    await p.waitForSelector('#tgMathlib [aria-valuenow="25"]')
    await p.waitForSelector('#tgStatus')
    const a = await p.locator('#tgStatus').boundingBox(),
      b = await p.locator('#tgMathlib').boundingBox()
    assert.ok(a.y + a.height <= b.y && b.x >= 0 && b.x + b.width <= width && b.y + b.height <= height)
    await shot('stack')
    paused = true
    await p.waitForSelector('#tgMathlib .stopped')
    paused = false
    mathlib = { ...installing, stage: 'verify' }
    await p.waitForSelector('#tgMathlib .mlMeter:not([aria-valuenow])')
    if (width < 500) {
      mathlib = { ...mathlib, cleaning: true }
      await p.waitForSelector('#tgMathlib [data-ml-stage]:text("Cleaning up")')
    }
    await p.click('#tgMathlib button')
    assert.ok(await p.isHidden('#tgMathlib'))
    mathlib = width > 500 ? { status: 'ready' } : { status: 'error', code: 'command', stage: 'verify' }
    await p.waitForSelector('#tgMathlib strong')
    await p.waitForFunction(() => !document.querySelector('#tgMathlib .mlMeter'))
    assert.match(await p.innerText('#tgMathlib'), width > 500 ? /已就绪/ : /failed/)
    assert.equal(await p.isVisible('#tgMathlib a'), width < 500)
    if (width < 500) {
      await p.click('#tgMathlib a')
      await p.waitForSelector(row + 'button[data-do=install-mathlib]')
      assert.match(await p.innerText(row + '.failure'), /Verifying import failed/)
    }
    assert.equal(calls.filter((x) => x === 'install').length, 1)
    assert.ok(calls.every((x) => ['check', 'install', 'state'].includes(x)))
    assert.deepEqual(errors, [])
    await p.close()
  }
  console.log(
    'PASS Mathlib setup, examples, stacked notices, pause, hide, completion and error at 1200 and 375 px',
  )
} finally {
  await browser?.close()
  if (server.exitCode === null) {
    const end = once(server, 'exit')
    server.kill()
    await end
  }
  rmSync(home, { recursive: true, force: true })
}
