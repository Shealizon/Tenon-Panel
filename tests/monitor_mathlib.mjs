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
    p.on('dialog', (d) => {
      errors.push('unexpected native dialog')
      return d.dismiss()
    })
    let codex = { status: 'ready', source: 'app', has_local: true }
    const switches = []
    let mathlib = { status: 'optional' },
      paused = false
    const installing = { status: 'installing', elapsed: 125 }
    const sample = { ...installing, stage: 'download', done: 2500, total: 10000 }
    await p.route('**/api/setup', async (r) => {
      const { action, keys, source } = r.request().postDataJSON()
      calls.push(action)
      if (action === 'install' && keys[0] === 'codex') {
        switches.push(source)
        codex =
          switches.length === 1
            ? { ...codex, switch_failed: true }
            : { ...codex, source, switch_failed: false, has_managed: true }
      } else if (action === 'install') {
        assert.deepEqual(keys, ['mathlib'])
        mathlib = { ...installing, stage: 'deps' }
      }
      const ready = { status: 'ready' }
      await r.fulfill({
        json: {
          rows: { core: ready, lean: ready, elan: ready, codex, mathlib },
          prefs: settings,
          busy: mathlib.status === 'installing',
          current: 'mathlib',
          paused,
          checked: true,
          verified: true,
          preview: true,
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
    const managed = p.locator('[data-do=codex-managed]')
    assert.match(await managed.innerText(), /安装独立版|Install isolated CLI/)
    await managed.click()
    await p
      .locator('#package-codex')
      .getByText(/切换失败|Switch failed/)
      .waitFor()
    assert.equal(await p.isEnabled('[data-do=advance]'), true)
    await managed.click()
    await p.click('[data-do=codex-local]')
    await managed.waitFor()
    assert.match(await managed.innerText(), /切换到独立版|Use managed CLI/)
    assert.deepEqual(switches, ['managed', 'managed', 'local'])
    await p.click('[data-do=install-mathlib]')
    await p.waitForSelector('dialog.setupDialog [data-ml="confirm"]')
    await p.click('dialog.setupDialog [data-ml="confirm"]')
    const row = '#package-mathlib '
    await p.waitForSelector(row + '.mlMeter:not([aria-valuenow])')
    assert.equal(await p.innerText(row + '[data-ml-value]'), '02:05')
    const bar = await p.$(row + '.mlMeter')
    mathlib = sample
    await p.waitForSelector(row + '[aria-valuenow="25"]')
    assert.ok(await bar.evaluate((el) => el.isConnected))
    assert.match(await p.innerText(row + '[data-ml-stage]'), /2,500.*10,000/)
    await shot('setup')
    assert.equal(await p.isEnabled('[data-do=advance]'), true)
    await p.click('[data-do=advance]')
    await p.waitForSelector('#tgMathlib [aria-valuenow="25"]')
    await p.click('[data-do=settings]')
    await p.fill('#turns', '83')
    await p.waitForSelector('#draftStatus')
    assert.match(await p.innerText('#draftStatus'), /已自动保存|Draft saved/)
    await p.reload()
    await p.waitForSelector('#turns')
    assert.equal(await p.inputValue('#turns'), '83')
    await p.waitForSelector('#tgMathlib [aria-valuenow="25"]')
    await shot('prefs')
    await p.click('[data-do=step-0]')
    await p.click('#browse')
    await p.waitForSelector('#recording')
    await p.waitForSelector('#tgMathlib [aria-valuenow="25"]')
    assert.match(await p.innerText('body'), /只读示例|Read-only examples/)
    await p.waitForSelector('#nav button')
    await shot('readonly')
    await p.click('#recording')
    await p.waitForSelector('#package-mathlib [aria-valuenow="25"]')
    paused = true
    await p.waitForSelector('#package-mathlib .mlMeter.stopped')
    paused = false
    mathlib = { ...installing, stage: 'verify' }
    await p.waitForSelector('#package-mathlib .mlMeter:not([aria-valuenow])')
    if (width < 500) {
      mathlib = { ...mathlib, cleaning: true }
      await p.waitForSelector('#package-mathlib [data-ml-stage]:text("Cleaning up")')
    }
    mathlib = width > 500 ? { status: 'ready' } : { status: 'error', code: 'command', stage: 'verify' }
    await p.waitForFunction(() => !document.querySelector('#package-mathlib .mlMeter'))
    assert.equal(await p.locator('#package-mathlib .mlMeter').count(), 0)
    assert.match(await p.innerText('#package-mathlib'), width > 500 ? /Ready|就绪/ : /failed|安装组件失败/)
    assert.equal(calls.filter((x) => x === 'install').length, switches.length + 1)
    assert.ok(calls.every((x) => ['check', 'install', 'state'].includes(x)))
    assert.deepEqual(errors, [])
    await p.close()
  }
  console.log(
    'PASS Codex switching and rollback, Mathlib progress, examples, pause and errors at 1200 and 375 px',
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
