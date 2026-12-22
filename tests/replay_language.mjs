// Pass the served public replay URL, then optionally the desktop /examples/kakeya/ URL.
// Both views must agree on message text, proof statements and Lean source.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
const root = new URL(process.argv[2])
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  const p = await browser.newPage({
    locale: 'zh-CN',
    reducedMotion: 'reduce',
    viewport: { width: 1360, height: 860 },
  })
  p.setDefaultTimeout(30000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (r.method() !== 'GET' || !r.url().startsWith(root.href)) errors.push(r.url())
  })
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push([r.url(), r.status()])
  })
  async function ready(locale, selector) {
    await p.waitForSelector('html[lang="' + locale + '"] ' + selector)
    assert.equal(await p.locator('header #language').count(), 0)
    assert.equal(await p.locator('#language').isVisible(), false)
    assert.equal(
      await p.locator('#replaySettings').getAttribute('aria-label'),
      locale === 'en' ? 'Settings' : '设置',
    )
    assert.equal(await p.locator('#language span').textContent(), locale === 'en' ? '简体中文' : 'English')
  }
  async function go(query, locale, selector) {
    await p.goto(new URL('?' + query, root).href)
    await ready(locale, selector)
  }
  const at = (param) => new URL(p.url()).searchParams.get(param)
  async function preferences() {
    await p.click('#replaySettings')
    await p.waitForSelector('#replaySettingsPanel:popover-open #language')
    assert.equal(await p.getAttribute('#replaySettings', 'aria-expanded'), 'true')
    assert.ok(
      await p.locator('#replaySettingsPanel').evaluate((panel) => {
        const r = panel.getBoundingClientRect()
        const gear = document.querySelector('#replaySettings').getBoundingClientRect()
        const button = panel.querySelector('#language')
        const b = button.getBoundingClientRect()
        return (
          r.left >= 0 &&
          r.right <= innerWidth &&
          r.top >= gear.bottom &&
          r.bottom <= innerHeight &&
          button.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2))
        )
      }),
    )
  }
  async function toggle(locale, selector) {
    await preferences()
    await p.click('#language')
    await ready(locale, selector)
    assert.equal(await p.evaluate(() => localStorage.getItem('tenon.language')), locale)
  }
  async function checkHeader(locale) {
    await go('lang=' + locale, locale, '.caseStudy')
    const nav = p.locator('#nav')
    const widths = [
      320, 420, 421, 650, 651, 739, 740, 820, 821, 960, 1059, 1060, 1119, 1120, 1181, 1280, 1360,
    ]
    for (const width of widths) {
      await p.setViewportSize({ width, height: 760 })
      const blocked = await nav.evaluate(async (el) => {
        await document.fonts.ready
        const tools = document.querySelector('header .tools')
        const transitions = tools.getAnimations({ subtree: true }).filter((a) => a instanceof CSSTransition)
        await Promise.allSettled(transitions.map((a) => a.finished))
        const n = el.getBoundingClientRect()
        return [...tools.querySelectorAll('button')]
          .filter((button) => {
            const b = button.getBoundingClientRect()
            if (!b.width || !b.height) return false
            return (
              b.left < 0 ||
              b.right > innerWidth ||
              !button.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)) ||
              (b.top < n.bottom && b.bottom > n.top && b.left < n.right && b.right > n.left)
            )
          })
          .map((button) => button.id)
      })
      assert.deepEqual(blocked, [], locale + ' header at ' + width)
      if ([320, 821, 1181].includes(width)) {
        await preferences()
        if (width === 320) await p.click('#closeSettings')
        else if (width === 821) await p.mouse.click(3, 3)
        else await p.keyboard.press('Escape')
        await p.waitForSelector('#language', { state: 'hidden' })
        assert.equal(await p.getAttribute('#replaySettings', 'aria-expanded'), 'false')
      }
    }
    await nav.evaluate((el) => (el.style.maxWidth = '145px'))
    assert.ok(await nav.evaluate((el) => el.scrollWidth > el.clientWidth), locale + ' stage overflow')
    for (const stage of ['source', 'result', 'source']) {
      // Playwright's click would scroll the target into view on the app's behalf.
      await nav.locator('[data-page="' + stage + '"]').evaluate((button) => button.click())
      await p.waitForFunction(
        (page) => {
          const bar = document.querySelector('#nav')
          const step = bar.querySelector('[aria-current="step"]')
          if (step?.dataset.page !== page) return false
          const n = bar.getBoundingClientRect()
          const b = step.getBoundingClientRect()
          return b.width > 0 && b.left >= n.left - 1 && b.right <= n.right + 1
        },
        stage,
        { timeout: 3000 },
      )
    }
  }
  await go('opening=options', 'en', '#pilotHome [data-message="3"]')
  const englishQuestion = await p.locator('[data-message="0"] .chatBody').first().innerText()
  const original = p.locator('[data-message="0"] [data-original]').first()
  const question = await original.textContent()
  await toggle('zh-CN', '#pilotHome [data-message="3"]')
  assert.equal(at('opening'), 'options')
  assert.equal(await p.locator('[data-message="0"] .chatBody').first().innerText(), question)
  await go('panel=intro', 'zh-CN', '#sheet [data-message="7"]')
  assert.equal(await p.locator('#sheet .messageTranslation').count(), 8)
  await toggle('en', '#sheet [data-message="7"]')
  assert.equal(at('panel'), 'intro')
  assert.equal(await p.locator('#sheet .messageTranslation').count(), 8)
  await p.locator('#sheet .messageTranslation summary').first().click()
  assert.ok(await p.locator('#sheet .messageTranslation [data-original]').first().isVisible())
  const route = 'scene=tree&event=235159&node=hausdorff&panel=node&focus=hausdorff&down=2&up=1&hideDefs=1'
  await go(route, 'en', '.goalText .translation')
  await preferences()
  await p.keyboard.press('Escape')
  await p.waitForSelector('#language', { state: 'hidden' })
  assert.equal(at('node'), 'hausdorff')
  assert.equal(at('panel'), 'node')
  const lean = await p.locator('#sheet .statement pre').first().textContent()
  assert.match(lean, /dimH_eq_three/)
  const goal = p.locator('#sheet .goalText .prose')
  const english = await goal.innerText()
  assert.match(english, /Hausdorff/)
  assert.doesNotMatch(english, /[\u3400-\u9fff]/u)
  await p.locator('.goalText .translation summary').click()
  const chinese = await p.locator('.goalText .translation div').first().innerText()
  assert.match(chinese, /豪斯多夫/)
  for (const language of ['zh-CN', 'en']) {
    await toggle(language, '.goalText .translation')
    assert.equal(await goal.innerText(), language === 'en' ? english : chinese)
    assert.equal(await p.locator('#sheet .statement pre').first().textContent(), lean)
    for (const [k, v] of new URLSearchParams(route)) assert.equal(at(k), v, k)
  }
  for (const width of [320, 375, 600, 821, 1024, 1360]) {
    await p.setViewportSize({ width, height: 760 })
    assert.ok(
      await p.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          document.querySelector('#replaySettings').getBoundingClientRect().right <= innerWidth,
      ),
      'graph at ' + width,
    )
  }
  await p.click('#speed')
  assert.equal(await p.innerText('#speed'), '2×')
  await p.click('#claims')
  await p.fill('#proofQuery', '豪斯多夫')
  await p.waitForSelector('#claimResults button[data-node=hausdorff]')
  await toggle('zh-CN', '#proofQuery')
  assert.equal(await p.inputValue('#proofQuery'), '豪斯多夫')
  assert.equal(await p.innerText('#speed'), '2×')
  await toggle('en', '#proofQuery')
  assert.equal(await p.inputValue('#proofQuery'), '豪斯多夫')
  await go('event=196353&scene=tree&panel=node&node=kfCopyMotionQuad', 'en', '.planView .translation')
  assert.doesNotMatch(await p.locator('.planView').innerText(), /[\u3400-\u9fff]/u)
  await go('lang=zh-CN&opening=confirm', 'zh-CN', '#pilotHome')
  await go('panel=references', 'en', '#sheet')
  assert.match(await p.locator('#sheet').innerText(), /Kakeya/i)
  for (const locale of ['en', 'zh-CN']) await checkHeader(locale)
  if (process.argv[3]) {
    const desktop = new URL(process.argv[3])
    const sample = await browser.newPage({ locale: 'zh-CN', reducedMotion: 'reduce' })
    sample.on('pageerror', (e) => errors.push(e.message))
    sample.on('request', (r) => {
      if (r.method() !== 'GET' || !r.url().startsWith(desktop.href)) errors.push(r.url())
    })
    const perLanguage = async (lang, path, target) => {
      await sample.goto(new URL(`?${path}&lang=${lang}`, desktop).href)
      await sample.waitForSelector(`html[lang="${lang}"] ` + target)
      assert.equal(await sample.locator('meta[name="tenon-local-example"]').count(), 1)
      assert.equal(await sample.locator('.translation,.parallelText').count(), 0)
    }
    for (const lang of ['zh-CN', 'en']) {
      await perLanguage(lang, 'panel=intro', '#sheet [data-message="7"]')
      assert.equal(
        await sample.locator('#sheet [data-message="0"] .chatBody').innerText(),
        lang === 'en' ? englishQuestion : question,
      )
      assert.equal(
        await sample.locator('[data-copy-message="0"]').getAttribute('aria-label'),
        lang === 'en' ? 'Copy message' : '复制消息',
      )
      await perLanguage(lang, route, '#sheet .goalText .prose')
      assert.equal(
        await sample.locator('#sheet .goalText .prose').innerText(),
        lang === 'en' ? english : chinese,
      )
      assert.equal(await sample.locator('#sheet .statement pre').first().textContent(), lean)
    }
    await sample.close()
    console.log('Desktop recordings follow the active language with no translation controls.')
  }
  assert.deepEqual(errors, [])
  console.log(
    'Bilingual replay, stage navigation, original messages, proof statements, timeline, graph, references, search and Lean source passed.',
  )
} finally {
  await browser.close()
}
