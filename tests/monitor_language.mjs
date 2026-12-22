// Exercise the default locale and original project text without invoking a model.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const home = mkdtempSync(join(tmpdir(), 'tenon-language-'))
const proc = spawn(
  process.env.PYTHON || 'python3',
  [
    '-B',
    '-u',
    '-c',
    String.raw`
from pathlib import Path
import sys
from threading import Thread
from tenon_runtime import budget, startup, commission
from tenon_panel.server import listener
home=Path(sys.argv[1]).resolve()
startup.codex_path = lambda *a,**kw:'/usr/bin/false'
budget._query_quota = lambda *a,**kw: ([], None)
run=commission.create(home,dict(title="Demo",problem="Prove n ≤ n+2",mode="economy"))
with listener(home,0,interactive=True) as server, listener(home,0,interactive=True) as alternate:
    Thread(target=alternate.serve_forever,daemon=True).start()
    print(server.server_port,alternate.server_port,run["id"])
    server.serve_forever()
`,
    home,
  ],
  {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, TENON_HOME: home, TENON_CODEX: 'false', CODEX_HOME: join(home, 'codex') },
    stdio: ['ignore', 'pipe', 'inherit'],
  },
)
let browser
try {
  const [line] = await once(proc.stdout, 'data')
  const [port, alternative, run] = line.toString().trim().split(' ')
  const url = 'http://127.0.0.1:' + port + '/'
  const other = 'http://127.0.0.1:' + alternative + '/'
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  const p = await browser.newPage({ locale: 'zh-CN', reducedMotion: 'reduce' })
  p.setDefaultTimeout(8000)
  const errors = []
  p.on('pageerror', (err) => errors.push(err.message))
  p.on('request', (r) => {
    if (!r.url().startsWith(url) && !r.url().startsWith(other)) errors.push(r.url())
  })
  await p.addInitScript(() => {
    window.translationProbes = 0
    Object.defineProperty(window, 'Translator', {
      configurable: true,
      get() {
        window.translationProbes++
        return undefined
      },
    })
  })
  const locale = async (lang) => {
    await p.waitForSelector('html[lang="' + lang + '"] #ownerText:enabled')
    assert.equal(await p.locator('html').getAttribute('lang'), lang)
  }
  const openSettings = async (project = false) => {
    assert.equal(await p.locator('header :is(#language,.settingsLanguage)').count(), 0)
    assert.equal(await p.locator('.settingsLanguage:visible').count(), 0)
    await p.click(project ? '#settings' : '#pilotToolbar [data-pilot=preferences]')
    if (!project && p.viewportSize().width <= 650) await p.click('.cnTabs [data-tab=general]')
    const button = p.locator(project ? '#budgetPanel .settingsLanguage' : '#pilotModal .settingsLanguage')
    await button.waitFor()
    const target = (await p.getAttribute('html', 'lang')) === 'en' ? 'zh-CN' : 'en'
    assert.equal(await button.getAttribute('lang'), target)
    assert.equal(await button.innerText(), target === 'en' ? 'English' : '简体中文')
    assert.ok(
      await button.evaluate((el) => {
        const r = el.getBoundingClientRect()
        return (
          r.left >= 0 &&
          r.right <= innerWidth &&
          el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
        )
      }),
    )
    if (process.env.SCREENSHOTS) {
      const key = (project ? 'project' : 'home') + '-' + target + '-' + p.viewportSize().width
      await p
        .locator(project ? '#budgetPanel' : '#pilotModal')
        .screenshot({ path: join(process.env.SCREENSHOTS, 'locale-' + key + '.png') })
    }
    return button
  }
  const toggle = async (project = false) => (await openSettings(project)).click()
  await p.goto(url)
  await locale('zh-CN')
  assert.match(await p.locator('h1').innerText(), /今天想研究什么/)
  for (const [browserLocale, expected] of [
    ['zh-TW', 'zh-CN'],
    ['en-GB', 'en'],
    ['fr-FR', 'en'],
  ]) {
    const fresh = await browser.newPage({ locale: browserLocale })
    await fresh.goto(url)
    await fresh.waitForSelector('html[lang="' + expected + '"] #ownerText:enabled')
    await fresh.close()
  }
  await toggle()
  await locale('en')
  assert.match(await p.locator('h1').innerText(), /research today/)
  for (const width of [320, 360, 375, 390, 425, 480, 535, 800, 821, 900, 1150, 1360]) {
    await p.setViewportSize({ width, height: 760 })
    assert.ok(
      await p.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          !document.querySelector('header #language') &&
          document.querySelector('#pick').getBoundingClientRect().right <= innerWidth,
      ),
      'header at ' + width,
    )
  }
  const draft = '检查 `Demo.id` 的证明'
  await p.fill('#ownerText', draft)
  await toggle()
  await locale('zh-CN')
  assert.equal(await p.inputValue('#ownerText'), draft)
  await p.goto(url)
  await locale('zh-CN')
  await p.goto(other)
  await locale('zh-CN')
  assert.equal(await p.evaluate(() => localStorage.getItem('tenon.language')), null)
  await p.goto(url + '?lang=en')
  await locale('en')
  assert.equal(await p.evaluate(() => localStorage.getItem('tenon.language')), 'zh-CN')
  // Changing the shell language never probes the browser translator.
  assert.equal(await p.evaluate(() => window.translationProbes), 0)
  assert.equal(await p.locator('.translation,[data-translate]').count(), 0)
  await toggle()
  await locale('zh-CN')
  await toggle()
  await locale('en')
  await p.reload()
  await locale('en')
  // The wizard and a standalone replay retain the compact switch.
  const rows = Object.fromEntries(
    ['core', 'elan', 'lean', 'codex', 'mathlib'].map((key) => [key, { status: 'ready' }]),
  )
  await p.route('**/api/setup', (r) => r.fulfill({ json: { rows, preview: true, verified: true } }))
  await p.goto(url + 'start.html')
  await p.click('[data-do=advance]:enabled')
  await p.click('[data-do=settings]:enabled')
  await p.locator('label:has(#agents) > .tnChoice').click()
  await p.locator('#tnList [role=option]').filter({ hasText: /^3$/ }).click()
  await p.click('#language')
  await p.waitForSelector('html[lang="zh-CN"] label:has(#agents) > .tnChoice')
  assert.equal(await p.innerText('#language'), 'EN')
  assert.equal(await p.inputValue('#agents'), '3')
  assert.ok(await p.isHidden('#notice'))
  await p.setViewportSize({ width: 320, height: 680 })
  await p.goto(url + '?run=' + run + '&scene=source')
  await p.waitForSelector('html[lang="zh-CN"] #settings')
  await toggle(true)
  await p.waitForSelector('html[lang="en"] #settings')
  assert.equal(new URL(p.url()).searchParams.get('run'), run)
  assert.equal(new URL(p.url()).searchParams.get('scene'), 'source')
  await toggle(true)
  await p.waitForSelector('html[lang="zh-CN"] #settings')
  await p.click('#home')
  await locale('zh-CN')
  await toggle()
  await locale('en')
  await openSettings()
  await p.click('.cnBack')
  await p.click('.cnTabs [data-tab=pilot]')
  await p.fill('#pilotFloor', '42')
  await p.press('#pilotFloor', 'Enter')
  await p.waitForSelector('.cnSaved:has-text("Saved")')
  await p.click('.cnBack')
  await p.click('.cnTabs [data-tab=general]')
  await p.click('#pilotModal .settingsLanguage')
  await locale('zh-CN')
  await p.click('#pilotToolbar [data-pilot=preferences]')
  await p.click('.cnTabs [data-tab=pilot]')
  assert.equal(await p.inputValue('#pilotFloor'), '42')
  assert.deepEqual(errors, [])
  console.log('Setup and settings locale, port changes, drafts, project navigation and original text passed')
} finally {
  await browser?.close()
  if (proc.exitCode == null) {
    proc.kill()
    await once(proc, 'exit')
  }
  rmSync(home, { recursive: true, force: true })
}
