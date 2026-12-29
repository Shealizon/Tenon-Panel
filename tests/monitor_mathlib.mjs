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
    let core = { status: 'error', code: 'bundle' }
    let codex = { status: 'missing', has_local: true }
    const switches = []
    let mathlib = { status: 'optional' },
      paused = false,
      pausedLean = true
    const installing = { status: 'installing', elapsed: 125 }
    const sample = { ...installing, stage: 'download', done: 2500, total: 10000 }
    await p.route('**/api/setup', async (r) => {
      const { action, keys, source } = r.request().postDataJSON()
      calls.push(action)
      if (action === 'workspace_location') return r.fulfill({ json: { path: '/tmp/demo' } })
      if (action === 'pause' || action === 'resume') paused = action === 'pause'
      if (action === 'install' && keys[0] === 'core') {
        assert.deepEqual(keys, ['core'])
        core =
          core.code === 'bundle'
            ? { status: 'error', code: 'busy' }
            : { status: 'ready', source: 'managed', version: '0.23.0' }
      } else if (action === 'install' && keys[0] === 'codex') {
        if (codex.status === 'missing') {
          assert.equal(source, 'local')
          codex = { ...codex, source, status: 'ready' }
        } else {
          switches.push(source)
          codex =
            switches.length === 1
              ? { ...codex, switch_failed: true }
              : { ...codex, source, switch_failed: false, has_managed: true }
        }
      } else if (action === 'install') {
        assert.deepEqual(keys, ['mathlib'])
        mathlib = { ...installing, stage: 'deps' }
      }
      const ready = { status: 'ready' }
      await r.fulfill({
        json: {
          rows: {
            core,
            lean: pausedLean ? { ...installing, paused: true } : ready,
            elan: ready,
            codex,
            mathlib,
          },
          prefs: settings,
          busy: pausedLean || mathlib.status === 'installing',
          current: pausedLean ? 'lean' : 'mathlib',
          paused: pausedLean || paused,
          checked: true,
          verified: core.status === 'ready',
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
    await p.waitForSelector('#package-lean .running')
    assert.match(await p.innerText('#actions'), /安装已暂停|Installation paused/)
    assert.match(await p.innerText('#package-lean'), /已暂停|Paused/)
    assert.doesNotMatch(await p.innerText('#package-lean'), /正在准备|is preparing/)
    pausedLean = false
    await p.reload()
    await p.waitForSelector('#package-core [data-do=install-core]')
    assert.equal(calls.includes('check'), false)
    // A missing bundle retries the online installer. Mathlib does not depend on Codex.
    const retryCore = p.locator('#package-core [data-do=install-core]')
    assert.match(await retryCore.innerText(), /重试|Retry/)
    const local = p.locator('[data-do=codex-local]')
    assert.equal(await p.isChecked('#useApi'), false)
    assert.ok(await local.isEnabled())
    assert.ok(await p.isEnabled('[data-do=install-codex]'))
    await shot('codex-before-core')
    await local.click()
    await p.waitForSelector('[data-do=codex-local][aria-pressed=true]')
    assert.equal(calls.filter((x) => x === 'install').length, 1)
    calls.length = 0
    await p.click('[data-do=install-mathlib]')
    assert.match(await p.innerText('.setupDialog p'), /Tenon Core/)
    assert.doesNotMatch(await p.innerText('.setupDialog p'), /Codex/)
    await p.click('.setupDialog .primary')
    await retryCore.click()
    await p
      .locator('#package-core')
      .getByText(/另一个安装任务|Another installation/)
      .waitFor()
    await retryCore.click()
    await p.waitForSelector('#package-core [data-status=ready]')
    assert.equal(await p.locator('#useApi').count(), 0)
    await p.click('[data-do=install-mathlib]')
    await p.waitForSelector('.setupDialog [value=confirm]')
    await p.keyboard.press('Escape')
    assert.equal(calls.filter((x) => x === 'install').length, 2)
    calls.length = 0
    codex = { status: 'ready', source: 'app', has_local: true }
    await p.reload()
    const managed = p.locator('[data-do=codex-managed]')
    assert.match(await managed.innerText(), /安装独立版|Install managed/)
    await managed.click()
    await p
      .locator('#package-codex')
      .getByText(/切换失败|Switch failed/)
      .waitFor()
    assert.equal(await p.isEnabled('[data-do=advance]'), true)
    assert.ok(await local.isDisabled())
    await shot('codex-rollback')
    await managed.click()
    await p.click('[data-do=codex-local]')
    await managed.waitFor()
    await p.waitForSelector('[data-do=codex-managed]:enabled')
    assert.match(await managed.innerText(), /使用独立版|Use managed/)
    assert.deepEqual(switches, ['managed', 'managed', 'local'])
    await p.click('[data-do=install-mathlib]')
    await p.waitForSelector('dialog.setupDialog [value=confirm]')
    await p.click('dialog.setupDialog [value=confirm]')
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
    // A configured workspace manages dependencies in place, even while importing.
    mathlib = { status: 'optional' }
    await p.goto(base + '?lang=' + lang)
    await p.fill('#ownerText', 'Draft')
    await p.click('#pilotToolbar [data-pilot=preferences]')
    await p.click('.cnTabs [data-tab=environment]')
    assert.ok(!p.url().includes('setup='))
    await p.click('[data-do=install-mathlib]')
    await p.waitForSelector('dialog.setupDialog [value=confirm]')
    await p.keyboard.press('Escape')
    await p.waitForSelector('dialog.setupDialog', { state: 'detached' })
    assert.equal(await p.getAttribute(':focus', 'data-do'), 'install-mathlib')
    assert.equal(calls.filter((x) => x === 'install').length, switches.length + 1)
    await p.click('[data-do=install-mathlib]')
    await p.click('dialog.setupDialog [value=confirm]')
    await p.waitForSelector(row + '.mlMeter')
    mathlib = sample
    await p.waitForSelector(row + '[aria-valuenow="25"]')
    await p.click('.spaceFoot [data-do=pause]')
    await p.waitForSelector(row + '.mlMeter.stopped')
    await shot('workspace-mathlib')
    await p.keyboard.press('Escape')
    await p.waitForSelector('#tgMathlib .mlMeter.stopped')
    assert.equal(await p.inputValue('#ownerText'), 'Draft')
    await p.click('#tgMathlib [data-pilot=setupCodex]')
    await p.click('.spaceFoot [data-do=resume]')
    await p.waitForSelector(row + '.mlMeter:not(.stopped)')
    mathlib = { status: 'ready' }
    await p.waitForSelector(row + '[data-status=ready]')
    assert.ok(!p.url().includes('setup='))
    assert.equal(calls.filter((x) => x === 'install').length, switches.length + 2)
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
