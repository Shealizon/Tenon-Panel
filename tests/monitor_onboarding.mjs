// Check real account selection, starter prompts and imports without sending a turn.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { localDesktop } from './local_desktop.mjs'
const { home, server: proc } = localDesktop(true)
let browser
try {
  const [out] = await once(proc.stdout, 'data')
  const base = String(out).trim()
  assert.match(base, /^http:\/\/127\.0\.0\.1:\d+\/$/)
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  for (const [lang, width, height] of [
    ['en', 1200, 795],
    ['zh-CN', 375, 723],
  ]) {
    const p = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
    p.setDefaultTimeout(9000)
    const errors = [],
      calls = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('response', (r) => {
      if (r.status() >= 400) errors.push(r.url() + ' ' + r.status())
    })
    p.on('request', (r) => {
      if (!r.url().startsWith(base)) errors.push(r.url())
      if (r.method() === 'POST')
        calls.push([new URL(r.url()).pathname, r.postDataJSON()?.action, r.postDataJSON()?.update])
    })
    await p.goto(base + '?setup=1&lang=' + lang)
    const click = (key) => p.click('[data-do="' + key + '"]')
    await click('advance')
    assert.equal(await p.locator('text=/Setup checks access|配置时只读取/').count(), 0)
    await click('settings')
    assert.equal(await p.inputValue('#model'), 'gpt-5.4')
    await click('preset-performance')
    assert.equal(await p.inputValue('#agents'), '4')
    await p.fill('#turns', '37')
    await p.click('#language')
    await p.waitForSelector('#turns')
    assert.equal(await p.inputValue('#turns'), '37')
    assert.equal(await p.inputValue('#agents'), '4')
    await p.click('#language')
    await click('finish')

    await p.waitForSelector('#homePrompts')
    assert.equal(await p.locator('header #language').count(), 0)
    assert.equal(await p.getAttribute('body', 'data-practice'), null)

    const shot = async (tag) => {
      if (process.env.SCREENSHOTS)
        await p.screenshot({ path: join(process.env.SCREENSHOTS, 'native-' + lang + '-' + tag + '.png') })
    }
    await p.waitForSelector('#homePrompts [data-pilot=prompt]')
    assert.equal(await p.locator('#pilotSuggestions button, #tgSpot, #tgCard').count(), 0)
    assert.equal(
      await p.locator('#pilotRecent [data-pilot=prompt], #homePrompts [data-select], #homePrompts a').count(),
      0,
    )
    await shot('home')
    await p.click('#pilotToolbar [data-pilot=preferences]')
    await p.waitForSelector('.cnTabs')
    if (width <= 650) await p.click('.cnTabs [data-tab=general]')
    await p.waitForSelector('.cnScroll [data-tg=manage]')
    assert.equal(await p.locator('.cnScroll .settingsLanguage').count(), 1)
    assert.equal(await p.locator('.cnScroll a.tgSetupLink').count(), 0)
    await shot('settings')
    await p.keyboard.press('Escape')
    const text = p.locator('#ownerText')
    await text.fill('Existing unsent draft')
    assert.ok(await p.isHidden('#homePrompts'))
    assert.equal(await p.locator('[data-pilot=sample],[data-tab=homepage]').count(), 0)
    await text.fill('')
    await p.click('#homePrompts [data-pilot=fillPrompt]')
    assert.match(await text.inputValue(), /形式化|formalize/i)
    assert.ok(await text.evaluate((el) => el === document.activeElement))
    await text.fill('')
    assert.equal(await p.locator('#homePrompts button').count(), 4)
    assert.doesNotMatch(await p.innerText('#homePrompts'), /\p{Extended_Pictographic}/u)
    assert.ok(await p.isVisible('#homePrompts'))
    assert.ok(!readFileSync(join(home, 'rpc'), 'utf8').includes('turn/start'))
    const caps = await (await p.request.get(base + 'api/capabilities')).json()
    assert.ok(!caps.preview && !caps.needsSetup)
    assert.equal(caps.prefs.max_turns, 37)
    assert.equal(caps.prefs.max_agents, 4)
    assert.deepEqual(errors, [])
    assert.equal(
      calls.some(
        ([path, op, update]) =>
          path.endsWith('/action') ||
          path.endsWith('/copy') ||
          (op === 'homepage' && update) ||
          ['send', 'retry', 'probe', 'codex_login', 'confirm_draft', 'create'].includes(op),
      ),
      false,
    )
    await p.close()
  }
  console.log(
    'Desktop and mobile onboarding, language, starter prompts and drafts, draft insertion and no model calls passed',
  )
} finally {
  await browser?.close()
  if (proc.exitCode === null) {
    const end = once(proc, 'exit')
    proc.kill()
    await end
  }
  rmSync(home, { recursive: true, force: true })
}
