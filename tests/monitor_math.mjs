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
          '<script src="/katex/katex.min.js"></script><main class="chatBody goalText"></main>',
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
  await page.locator('main .texRaw').click()
  await page.getByRole('button', { name: '复制原文', exact: true }).click()
  assert.equal(await page.evaluate(() => window.copiedFormula), '\\unknown{<img src=x>}')
  await page.keyboard.press('Escape')
  await page.locator('dialog').waitFor({ state: 'detached' })
  const original = ['∂ₜu=iΔu', '∂ₜu=i(Δu+Vu)', 'u∈C([0,T];L²(ℝⁿ;ℂ))', 'e^{c₀x₁₊²}u(0)']
  const expected = [
    '\\partial_{t}u=i\\Delta u',
    '\\partial_{t}u=i(\\Delta u+Vu)',
    'u\\in C([0,T];L^{2}(\\mathbb{R}^{n};\\mathbb{C}))',
    'e^{c_{0}x_{1+}^{2}}u(0)',
  ]
  const unbalanced = 'u∈C([0,T];L²(ℝⁿ;ℂ)'
  const safe = await page.evaluate(
    async ({ original, unbalanced }) => {
      const { goalMath, mathText } = await import('/math.js')
      document.querySelector('main').innerHTML = mathText(goalMath(original.join('，')))
      return goalMath(unbalanced)
    },
    { original, unbalanced },
  )
  assert.equal(safe, unbalanced)
  const formulas = page.locator('main .mdMath')
  assert.equal(await formulas.count(), expected.length)
  assert.equal(await page.locator('main .texRaw').count(), 0)
  for (const [i, body] of expected.entries()) {
    await formulas.nth(i).click()
    assert.equal(await page.locator('dialog pre').textContent(), body)
    await page.getByRole('button', { name: '复制 LaTeX', exact: true }).click()
    assert.equal(await page.evaluate(() => window.copiedFormula), body)
    await page.keyboard.press('Escape')
    await page.locator('dialog').waitFor({ state: 'detached' })
  }
  const display = (body) =>
    page.evaluate(async (tex) => {
      const { mathText } = await import('/math.js')
      document.querySelector('main').innerHTML = mathText('$$' + tex + '$$')
      await document.fonts.ready
    }, body)
  const pair = String.raw`\|g\|_p=\left(\frac{|E|}{|B(0,1)|}\right)^{1/p}\|f\|_p,\qquad
\|g\|_q=\left(\frac{|E|}{|B(0,1)|}\right)^{1/q}\|f\|_q.`
  await display(pair)
  const parts = page.locator('main .mdDisplay > .katex-display')
  const rows = () => parts.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top))
  assert.equal(await formulas.count(), 1)
  assert.equal(await parts.count(), 2)
  assert.ok((await rows())[1] > (await rows())[0])
  assert.ok(await formulas.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await page.setViewportSize({ width: 960, height: 560 })
  const wide = await rows()
  assert.equal(wide[0], wide[1])
  await formulas.press('Enter')
  await page.getByRole('button', { name: '复制 LaTeX', exact: true }).click()
  assert.equal(await page.evaluate(() => window.copiedFormula), pair)
  await page.keyboard.press('Escape')
  await page.locator('dialog').waitFor({ state: 'detached' })
  // Delimiters inside groups and explicit environments must stay intact.
  for (const body of [
    String.raw`f(x=0,\qquad y=0)`,
    String.raw`\begin{aligned}x&=0,\qquad y&=0\end{aligned}`,
    String.raw`a=\frac{x=0,\qquad y=0}{z}`,
  ]) {
    await display(body)
    assert.equal(await parts.count(), 1)
    assert.equal(await formulas.getAttribute('data-tex'), body)
  }
  await page.setViewportSize({ width: 340, height: 560 })
  await display('z=' + 'a+'.repeat(40) + 'b')
  assert.ok(await formulas.evaluate((el) => el.scrollWidth > el.clientWidth))
  await formulas.press('ArrowRight')
  await page.waitForFunction(() => document.querySelector('main .mdDisplay')?.scrollLeft > 0)
  const matches = await page.evaluate(async () => {
    const { pdfPattern } = await import('/library.js')
    const printed = '第 1353–1379 行'
    return ['1353-1379', '１３５３－１３７９', '1353–1379', '第1353-1379行'].map((q) =>
      [printed, '1353−1379', '1353–1379'].map((text) => pdfPattern(q).test(text)),
    )
  })
  assert.deepEqual(matches, [
    [true, false, false],
    [true, false, false],
    [true, false, true],
    [true, false, false],
  ])
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
