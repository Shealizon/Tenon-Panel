// All data, responses and gestures stay on the synthetic origin.
import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { homeFixture } from './home_fixture.mjs'
import { run } from './monitor_timeline.mjs'

const browser = process.env.TEST_WEBKIT
  ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH })
  : await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  for (const lang of ['zh-CN', 'en']) {
    const zh = lang === 'zh-CN'
    const p = await browser.newPage({
      viewport: { width: 390, height: 800 },
      hasTouch: true,
      colorScheme: zh ? 'light' : 'dark',
      reducedMotion: zh ? 'no-preference' : 'reduce',
    })
    const sample = {
      ...run,
      id: 'paper',
      created: run.events[0].time,
      updated: run.events.at(-1).time,
      title: zh ? '文献研读与证明记录整理（合成样本）' : 'Notes on the structure of mathematical documents',
      input: {
        kind: 'problem',
        text: (zh ? '核对题名、作者和版本。' : 'Check the title, authors and version.').repeat(80),
      },
      event_count: run.events.length,
      interactive: true,
      manageable: true,
      actions: [],
      progress: { ready: [], blocked: [] },
      reference_scope: 'snapshot',
    }
    const { errors } = await homeFixture(p, {
      capabilities: { references: true },
      api(path) {
        if (path === '/api/runs') return [sample]
        if (path === '/api/runs/paper') return sample
        if (path === '/api/references') return { items: [] }
        if (path.endsWith('/library')) return { blocks: [] }
      },
    })
    await p.addInitScript(() => {
      localStorage.setItem('tenon.reader.height', '99')
      localStorage.setItem('tenon.reader.width', '437')
    })
    const shot = async (name) => {
      if (process.env.SCREENSHOTS)
        await p.screenshot({
          path: process.env.SCREENSHOTS + '/' + name + '-' + lang + '.png',
          animations: 'disabled',
        })
    }
    const settle = async () =>
      p.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
      )
    const size = async (width, height = 800) => {
      await p.setViewportSize({ width, height })
      await settle()
    }
    const $ = (s) => p.locator(s)
    const nav = $('#nav .tnChoice'),
      sheet = $('#sheet')
    await p.goto('https://tenon.test/?lang=' + lang + '&run=paper&scene=source')
    await nav.waitFor()
    await $('#ownerChat').waitFor()
    for (const w of [320, 375, 390, 510, 680, 820]) {
      await size(w)
      const dims = await p.evaluate(() => {
        const buttons = [
          ...document.querySelectorAll('header :is(#home,#nav .tnChoice,#pick,.panelLink)'),
        ].filter((el) => el.offsetWidth)
        return buttons.map((el) => {
          const b = el.getBoundingClientRect()
          return [
            el.id || el.dataset.pilot || 'nav',
            b.left,
            b.top,
            b.right,
            b.width,
            b.height,
            el.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)),
          ]
        })
      })
      const tools = dims.filter(([s]) => !['home', 'nav', 'pick'].includes(s))
      assert.equal(tools.length, 7, JSON.stringify(dims))
      assert.ok(
        dims.every(
          ([, x, , right, width, height, hit]) =>
            x >= 0 && right <= w + 1 && width >= 36 && height >= 36 && hit,
        ),
        JSON.stringify(dims),
      )
      assert.ok(
        tools.every(([, x, y, , width]) => y === tools[0][2] && y >= 40 && Math.abs(width - tools[0][4]) < 1),
        JSON.stringify(dims),
      )
      assert.equal(await $('#pick .entity > svg').isVisible(), true)
      assert.equal(await $('#pick .projectState').isVisible(), true)
      if (w === 320) await shot('compact')
    }
    await size(390)
    await nav.click()
    const items = $('#tnList [role=option]')
    assert.equal(await items.count(), 4)
    assert.equal(await items.first().getAttribute('aria-selected'), 'true')
    await shot('stages')
    await p.keyboard.press('Escape')
    assert.equal(await nav.getAttribute('aria-expanded'), 'false')
    await nav.click()
    await items.nth(1).click()
    assert.equal(await $('body').getAttribute('data-page'), 'goals')
    await nav.press('Home')
    await p.keyboard.press('Enter')
    assert.equal(await $('body').getAttribute('data-page'), 'source')
    const stage = $('#stage')
    const prior = await stage.evaluate((el) => {
      const body = el.querySelector('#requestText') || el
      body.scrollTop = 79
      return body.scrollTop
    })
    const geometry = await stage.boundingBox()
    const closed = async () => {
      await sheet.waitFor({ state: 'hidden' })
      assert.equal(await $('header').getAttribute('inert'), null)
    }
    async function open(button) {
      await $(button).focus()
      await $(button).click()
      await $('#sheet[aria-modal=true]').waitFor()
      await p.evaluate(() =>
        Promise.all(
          document
            .getElementById('sheet')
            .getAnimations()
            .map((a) => a.finished.catch(() => {})),
        ),
      )
      const rect = await sheet.boundingBox()
      const { height, width } = p.viewportSize()
      assert.ok(
        rect.height > height * 0.9 &&
          rect.y > 0 &&
          Math.abs(rect.y + rect.height - height) < 1 &&
          Math.abs(rect.width - width) < 1,
        JSON.stringify(rect),
      )
      assert.equal(await $('#splitter').isVisible(), false)
      assert.equal(await $('#wide').isVisible(), false)
    }
    await open('#journal')
    assert.deepEqual(await stage.boundingBox(), geometry)
    await shot('log')
    await p.keyboard.press('Escape')
    await closed()
    assert.equal(await p.evaluate(() => document.activeElement.id), 'journal')
    assert.equal(await stage.evaluate((el) => (el.querySelector('#requestText') || el).scrollTop), prior)
    assert.ok(prior > 0, 'long request scrolled before opening')
    for (const b of ['#claims', '#references', '#library', '#pick', '#ownerChat']) {
      await open(b)
      if (b === '#ownerChat') await $('#ownerText').fill('draft')
      await $('#close').click()
      await closed()
    }
    await open('#ownerChat')
    assert.equal(await $('#ownerText').inputValue(), 'draft')
    // Simulate a virtual keyboard while the native layout viewport stays tall.
    await $('#ownerText').focus()
    const keyboard = await p.evaluate(() => {
      const v = window.visualViewport
      const bounds = () => document.getElementById('sheet').getBoundingClientRect().bottom
      const native = bounds()
      try {
        Object.defineProperty(v, 'height', { value: 426, configurable: true })
        Object.defineProperty(v, 'offsetTop', { value: 16, configurable: true })
        v.dispatchEvent(new Event('resize'))
        const area = bounds()
        const input = document.getElementById('ownerText').getBoundingClientRect()
        Object.defineProperty(v, 'scale', { value: 2, configurable: true })
        Object.defineProperty(v, 'offsetTop', { value: 84, configurable: true })
        v.dispatchEvent(new Event('scroll'))
        return { native, area, y: input.bottom, zoom: bounds() }
      } finally {
        for (const name of ['height', 'offsetTop', 'scale']) delete v[name]
        v.dispatchEvent(new Event('resize'))
      }
    })
    assert.ok(
      Math.abs(keyboard.area - 442) < 2 && keyboard.y <= 443 && keyboard.y >= 100,
      JSON.stringify(keyboard),
    )
    assert.equal(keyboard.zoom, keyboard.area)
    assert.ok(Math.abs((await sheet.evaluate((e) => e.getBoundingClientRect().bottom)) - keyboard.native) < 2)
    assert.equal(await $('#ownerText').inputValue(), 'draft')
    await p.mouse.click(10, 7)
    await closed()
    await open('#journal')
    await size(740, 360)
    await shot('landscape')
    await size(375)
    const grip = await $('#sheet .bar').boundingBox()
    async function drag(distance, cancel = false) {
      const y = grip.y + 6
      await p.mouse.move(175, y)
      await p.mouse.down()
      await p.mouse.move(175, y + distance, { steps: 6 })
      if (cancel) await p.keyboard.press('Escape')
      await p.mouse.up()
    }
    await drag(22)
    await p.waitForFunction(
      (y) => Math.abs(document.querySelector('#sheet').getBoundingClientRect().top - y) < 1,
      grip.y,
    )
    await drag(187, true)
    await p.waitForFunction(
      (y) => Math.abs(document.querySelector('#sheet').getBoundingClientRect().top - y) < 1,
      grip.y,
    )
    await drag(187)
    await closed()
    // Nested readers, selections and editors must retain native touch behavior.
    await open('#pick')
    const pull = async (mode) =>
      p.evaluate((mode) => {
        const content = document.getElementById('sheetBody')
        const reader = document.createElement('div')
        reader.style.cssText = 'height:40px;overflow:auto;flex:none'
        const copy = document.createElement('p')
        copy.textContent = 'A scrollable paragraph. '.repeat(80)
        reader.append(copy)
        content.prepend(reader)
        const selection = getSelection()
        if (mode === 'select') selection.selectAllChildren(copy)
        if (mode === 'scroll') reader.scrollTop = 130
        const target = mode === 'input' ? document.querySelector('#search') : copy
        const event = (type, x, y, n = 1) => {
          const e = new Event(type, { bubbles: true, cancelable: true })
          Object.defineProperty(e, 'touches', {
            value: Array.from({ length: n }, () => ({ clientX: x, clientY: y })),
          })
          target.dispatchEvent(e)
          return e.defaultPrevented
        }
        event('touchstart', 10, 140)
        const handled = event(
          'touchmove',
          mode === 'side' ? 250 : 12,
          mode === 'side' ? 156 : 340,
          mode === 'zoom' ? 2 : 1,
        )
        event(mode === 'cancel' ? 'touchcancel' : 'touchend', 10, 340, 0)
        reader.remove()
        selection.removeAllRanges()
        return handled
      }, mode)
    for (const mode of ['scroll', 'select', 'input', 'side', 'zoom', 'cancel']) {
      assert.equal(await pull(mode), mode === 'cancel', mode)
      assert.equal(await sheet.isVisible(), true)
      assert.equal(await sheet.evaluate((el) => el.style.transform), '')
    }
    assert.ok(await pull('down'))
    await closed()
    if (!process.env.TEST_WEBKIT) {
      // An actual touch sequence through the browser's input pipeline.
      await open('#pick')
      const client = await p.context().newCDPSession(p)
      const y = Math.floor((await $('#sheet .bar').boundingBox()).y) + 6
      for (const offset of [0, 14, 42, 93, 154, 202, null]) {
        await client.send('Input.dispatchTouchEvent', {
          type: offset == null ? 'touchEnd' : offset ? 'touchMove' : 'touchStart',
          touchPoints: offset == null ? [] : [{ x: 175, y: y + offset }],
        })
      }
      await closed()
      await client.detach()
    }
    await size(1180)
    assert.equal(await $('#nav [data-page]').count(), 4)
    await $('#library').click()
    await $('#splitter').waitFor()
    assert.equal(Math.round((await sheet.boundingBox()).width), 437)
    await $('#splitter').press('Shift+ArrowLeft')
    await size(390)
    assert.equal(await $('#splitter').isVisible(), false)
    assert.ok((await sheet.boundingBox()).height > 720)
    await size(1180)
    assert.equal(Math.round((await sheet.boundingBox()).width), 485)
    assert.equal(await p.evaluate(() => localStorage.getItem('tenon.reader.height')), '99')
    assert.deepEqual(errors, [])
    console.log(
      lang,
      'project header, menu, six sheets, virtual viewport, pinch guard, focus, draft, dismiss/restore and desktop width OK',
    )
    await p.close()
  }
} finally {
  await browser.close()
}
