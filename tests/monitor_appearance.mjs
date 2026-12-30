// Two isolated pages on the same synthetic origin. No project, model or preferences on disk.
import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { homeFixture } from './home_fixture.mjs'
const browser = process.env.TEST_WEBKIT
  ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH })
  : await chromium.launch()
const ctx = await browser.newContext({
  locale: 'zh-CN',
  colorScheme: 'light',
  reducedMotion: 'no-preference',
  viewport: { width: 1230, height: 806 },
})
const p = await ctx.newPage(),
  peer = await ctx.newPage(),
  home = 'http://tenon.test/?lang=zh-CN'
const states = await Promise.all(
  [p, peer].map((page) =>
    homeFixture(page, {
      api(path) {
        if (path === '/api/me/feedback') return []
      },
    }),
  ),
)
const shot = async (name) => {
  if (process.env.SCREENSHOTS)
    await p.screenshot({ animations: 'disabled', path: process.env.SCREENSHOTS + '/' + name + '.png' })
}
const modal = p.locator('#pilotModal')
const root = p.locator('html')
const set = async () => {
  await p.click('[data-pilot=preferences]')
  await modal.waitFor()
  if (!(await p.isVisible('.cnLook'))) await p.click('[data-tab=general]')
  await p.waitForSelector('.cnLook')
}
const pick = (id) => p.click('.cnPalettes [data-palette="' + id + '"]')
const mode = (id) => p.click('.cnModes [data-mode="' + id + '"]')
const save = () => p.click('.cnLookActions .primary')
const value = p.locator('.cnTint [type=text]')
const current = async (tab = p) => tab.evaluate(() => window.tenonAppearance.current())
const palette = () => root.getAttribute('data-palette')
const closed = async () => {
  await p.keyboard.press('Escape')
  await modal.waitFor({ state: 'hidden' })
}
const layer = () =>
  p.evaluate(() => {
    const h = getComputedStyle(document.querySelector('body>header'))
    const bg = getComputedStyle(document.body, '::before')
    const svg = document.querySelector('#home .tenonMark')
    return {
      background: h.backgroundColor,
      border: h.borderBottomColor,
      gradient: bg.backgroundImage,
      old: getComputedStyle(document.querySelector('#stage'), '::before').backgroundImage,
      motion: bg.animationName,
      state: bg.animationPlayState,
      mark: getComputedStyle(svg).color,
      fill: getComputedStyle(svg).fill,
      over: document.body.scrollWidth > innerWidth,
    }
  })
const luma = (rgb) =>
  rgb.reduce((v, x, i) => {
    const n = x / 255
    return v + [0.2126, 0.7152, 0.0722][i] * (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)
  }, 0)
const lum = (x) =>
  luma(
    x
      .slice(1)
      .match(/../g)
      .map((v) => parseInt(v, 16)),
  )
try {
  for (const tab of [p, peer]) {
    await tab.goto(home)
    await tab.waitForSelector('#pilotHome.pilotLanding')
  }
  await p.bringToFront()
  assert.equal(await p.locator('header #myFeedback').count(), 0)
  await p.locator('#ownerText').blur()
  const start = await layer()
  assert.equal(start.background, 'rgba(0, 0, 0, 0)')
  assert.equal(start.border, start.background)
  assert.match(start.gradient, /radial-gradient/)
  assert.equal(start.old, 'none')
  assert.equal(start.motion, 'homeGlow')
  assert.equal(start.state, 'running')
  assert.equal(start.fill, 'none')
  assert.equal(start.mark, 'rgb(41, 42, 45)')
  await shot('home-light')
  await p.focus('#ownerText')
  assert.equal((await layer()).state, 'paused')
  await set()
  assert.equal(await modal.locator('[data-tab=appearance]').count(), 0)
  assert.equal(await p.locator('.cnLookActions').isVisible(), false)
  const backdrop = (loc) =>
    loc.evaluate((e) => {
      const css = getComputedStyle(e, '::backdrop')
      return [css.backdropFilter || css.webkitBackdropFilter, css.backgroundColor]
    })
  assert.deepEqual(await backdrop(modal), ['blur(1.5px)', 'rgba(10, 19, 36, 0.12)'])
  await shot('general')
  const original = await current()
  for (const tone of ['ocean', 'clay', 'iris', 'pine']) {
    await pick(tone)
    for (const theme of ['light', 'dark', 'system']) {
      await mode(theme)
      assert.equal(await root.getAttribute('data-theme'), theme === 'dark' ? 'dark' : 'light')
      assert.equal(await palette(), tone)
      assert.equal((await layer()).mark, theme === 'dark' ? 'rgb(229, 229, 231)' : start.mark)
      assert.equal((await layer()).over, false)
    }
  }
  await p.uncheck('.cnMotion input')
  assert.equal((await layer()).gradient, 'none')
  await p.click('.cnLookActions .secondary')
  assert.deepEqual(await current(), original)
  assert.equal(await palette(), 'ocean')
  await pick('custom')
  await p.locator('.cnTint [type=color]').fill('#758bba')
  assert.equal(await value.inputValue(), '#758BBA')
  for (const color of [
    '#fff',
    '#000',
    'rgb(255,255,0)',
    'RGB(255, 32, 125)',
    '#e6e6e6',
    '123 45 67',
    '01fffa',
    '#152442',
  ]) {
    await value.fill(color)
    assert.equal(await value.getAttribute('aria-invalid'), 'false', color)
    const [day, night, deep] = await p.evaluate(() =>
      ['day', 'night', 'deep'].map((k) =>
        getComputedStyle(document.documentElement)
          .getPropertyValue('--' + k)
          .trim(),
      ),
    )
    assert.ok(1.05 / (lum(day) + 0.05) >= 4.5, day)
    assert.ok(1.05 / (lum(deep) + 0.05) >= 4.5, deep)
    assert.ok((lum(night) + 0.05) / (lum('#182131') + 0.05) >= 4.5, night)
  }
  const before = await root.getAttribute('style')
  for (const invalid of ['#', 'blue', '12 34', 'rgb(256, 0, 0)', '-1,5,6', 'url(x)', '#abcd', '#ffffff00']) {
    await value.fill(invalid)
    assert.equal(await value.getAttribute('aria-invalid'), 'true')
    assert.ok(await p.locator('.cnLookActions .primary').isDisabled())
    assert.equal(await root.getAttribute('style'), before)
  }
  await value.fill('rgb(180, 62, 99)')
  assert.equal(await p.inputValue('.cnTint input[type=color]'), '#b43e63')
  await p.click('[data-favorite]')
  await value.fill('#028674')
  await p.click('[data-favorite]')
  await p.click('.cnFavoriteList [title="#B43E63"]')
  assert.equal(await value.inputValue(), '#B43E63')
  await p.click('[data-favorite]')
  assert.equal(await p.locator('.cnFavoriteList button').count(), 1)
  await p.click('[data-favorite]')
  await mode('dark')
  await shot('custom')
  assert.deepEqual(await current(peer), original)
  await p.click('#myFeedback')
  await p.waitForSelector('#feedbackPage:modal')
  assert.deepEqual(await backdrop(modal), ['blur(1.5px)', 'rgba(2, 7, 16, 0.16)'])
  assert.deepEqual(await backdrop(p.locator('#feedbackPage')), ['none', 'rgba(10, 19, 36, 0.05)'])
  await shot('layered')
  console.log('Verified single blur on a two-dialog stack and both theme veils.')
  const first = await modal.boundingBox()
  const second = await p.locator('#feedbackPage').boundingBox()
  assert.ok(second.width > first.width && second.height > first.height && second.x > 5 && second.y > 5)
  await p.keyboard.press('Escape')
  await p.locator('#feedbackPage').waitFor({ state: 'hidden' })
  assert.ok(await modal.isVisible())
  assert.equal(await value.inputValue(), '#B43E63')
  await save()
  await peer.waitForSelector('html[data-palette=custom][data-theme=dark]')
  const dayValue = await root.evaluate((e) => e.style.getPropertyValue('--day'))
  const expected = await current()
  assert.equal(expected.custom, '#b43e63')
  assert.deepEqual(await current(peer), expected)
  await closed()
  await p.reload()
  await p.waitForSelector('#ownerText')
  assert.deepEqual(await current(), expected)
  await shot('home-dark')
  await p.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' })
  assert.equal((await layer()).motion, 'none')
  assert.match((await layer()).gradient, /radial-gradient/)
  await set()
  await mode('system')
  await save()
  await p.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await p.waitForSelector('html[data-theme=dark]')
  await p.setViewportSize({ width: 320, height: 656 })
  await shot('general-mobile')
  assert.ok(await p.locator('.cnScroll').evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
  await value.fill('FFFFFF')
  await closed()
  assert.equal((await current()).custom, '#b43e63')
  await p.waitForFunction((v) => document.documentElement.style.getPropertyValue('--day') === v, dayValue)
  await p.evaluate(() =>
    localStorage.setItem(
      'tenon.appearance',
      JSON.stringify({ mode: 'dark', palette: 'clay', motion: false }),
    ),
  )
  await p.goto('http://tenon.test/?lang=en')
  await p.waitForSelector('#ownerText')
  assert.equal(await palette(), 'clay')
  assert.equal((await layer()).gradient, 'none')
  await set()
  await pick('custom')
  await value.fill('rgb(1, 20, 255)')
  await shot('settings-narrow-en')
  assert.ok(await p.locator('.cnScroll').evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
  await p.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new Error('offline')
    }
  })
  await save()
  await p.waitForSelector('#pilotModal .spaceError:not(:empty)')
  assert.equal((await current()).palette, 'clay')
  await p.click('.cnLookActions .secondary')
  assert.equal(await palette(), 'clay')
  for (const x of states) assert.deepEqual(x.errors, [])
  console.log(
    'Inline appearance, linked dialog, 12 preset/mode combinations, monochrome brand, shared glow, reduced motion, 8 valid + 8 invalid custom colors, contrast, favorites, cancel, save, storage failure, peer sync, reload, 320px zh/en passed',
  )
} catch (e) {
  await shot('failed')
  throw e
} finally {
  await browser.close()
}
