import { chinesePage } from './locale.mjs'
// Isolated front-end test. Every resource, including the font, must be local.
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  const page = await chinesePage(browser, { viewport: { width: 340, height: 560 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    assert.equal(url.origin, 'http://localhost')
    if (url.pathname === '/')
      return route.fulfill({
        contentType: 'text/html',
        body:
          '<meta charset="utf-8"><link rel="stylesheet" href="/katex/katex.min.css"><link rel="stylesheet" href="/math.css">' +
          '<script src="/katex/katex.min.js"></script><main class="chatBody"></main>',
      })
    return route.fulfill({
      path: fileURLToPath(new URL('../tenon_panel/web' + url.pathname, import.meta.url)),
    })
  })
  await page.goto('http://localhost')
  await page.evaluate(async () => {
    const { chatMarkdown } = await import('/markdown.js')
    const { useMathMacros } = await import('/math.js')
    useMathMacros('\\newcommand{\\R}{\\mathbb{R}}')
    const escape = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    const md = chatMarkdown(new Map(), {}, escape)
    const box = document.querySelector('main')
    box.innerHTML = md(
      '**范围** $x\\in\\R$ 及 \x60$code$\x60\n\n|列|值|\n|-|-|\n|模|$|x|$|\n\n' +
        '$$\n\\frac{a}{b}\n$$\n\n$\\unknown{<img src=x>}$ 以及 $x',
    )
    await document.fonts.ready
  })
  assert.equal(await page.locator('.katex math').count(), 3)
  assert.equal(await page.locator('img').count(), 0)
  assert.equal(await page.locator('td').count(), 2)
  assert.equal(await page.locator('code').first().textContent(), '$code$')
  assert.match(await page.locator('main').textContent(), /\$x$/)
  await page.locator('.mdDisplay').click()
  assert.match(await page.locator('dialog pre').textContent(), /\\frac/)
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          window.copiedFormula = text
        },
      },
    }),
  )
  await page.getByRole('button', { name: '复制 LaTeX', exact: true }).click()
  assert.equal(
    await page.evaluate(() => window.copiedFormula),
    await page.locator('dialog pre').textContent(),
  )
  await page.keyboard.press('Escape')
  await page.locator('dialog').waitFor({ state: 'detached' })
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
