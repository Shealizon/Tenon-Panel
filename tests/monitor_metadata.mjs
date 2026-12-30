// Local presentation, including user-owned punctuation and ambiguous versions.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { chromium, webkit } from 'playwright'
import { homeFixture } from './home_fixture.mjs'
import { metaLine } from '../tenon_panel/web/i18n.js'
import { accountParts, accountLabel } from '../tenon_panel/web/model.js'
const web = new URL('../tenon_panel/web/', import.meta.url)
const own = readdirSync(web).filter((f) => /\.(?:js|css|html)$/.test(f))
for (const name of own) {
  const source = readFileSync(new URL(name, web), 'utf8')
  // Check literal UI separators only. A math expression, regex or a user's title may contain a dot.
  assert.doesNotMatch(source, /(?:\.join\(|\.split\(|\+\s*)['"]\s*·\s*['"]|(?:\}\s*·\s*\$\{)/, name)
}
assert.equal(metaLine([null, undefined, false, '']), '')
assert.ok(metaLine(['<img>', 'A · B', 0]).includes('&lt;img&gt;'))
assert.deepEqual(accountParts('deepseek:' + 'ab'.repeat(10)), { name: 'DeepSeek', code: 'ABABAB' })
assert.equal(accountLabel('unknown:123456 · secret'), '')
const browser = process.env.TEST_WEBKIT
  ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH })
  : await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  for (const en of [false, true]) {
    const p = await browser.newPage({
      viewport: { width: en ? 375 : 1160, height: 760 },
      colorScheme: en ? 'dark' : 'light',
    })
    const label = 'A · v2 <script> & B'
    const doc = {
      id: 'sample',
      title: label,
      authors: ['Ada · N.', 'B. White'],
      year: 2025,
      files: [{ name: 'test.tex', fmt: 'tex', digest: 'x' }],
      citations: [],
      mathCount: 23,
      refCount: 10,
      projects: [],
      status: 'failed',
    }
    const { errors, requests } = await homeFixture(p, {
      capabilities: { references: true },
      api(path, body) {
        if (path === '/api/references' && body.action === 'list') return { items: [doc] }
      },
    })
    await p.goto('https://tenon.test/?lang=' + (en ? 'en' : 'zh-CN'))
    await p.waitForSelector('#ownerText')
    await p.click('#references')
    await p.waitForSelector('.refMetrics')
    assert.equal(await p.textContent('.refOpen strong'), label)
    assert.equal(await p.locator('.refOpen script').count(), 0)
    assert.equal(await p.locator('.refMetrics .metaLine > span').count(), 3)
    assert.equal(await p.textContent('.refMetrics .refState'), en ? 'Parsing failed' : '解析失败')
    const shot = async (name) =>
      process.env.SCREENSHOTS &&
      p.screenshot({
        animations: 'disabled',
        path: process.env.SCREENSHOTS + '/' + name + (en ? '-en' : '-zh') + '.png',
      })
    await shot('paper-label')
    await p.click('[data-refs=add]')
    const file = (name, content) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(content) })
    await p.setInputFiles('#refFiles', [
      file('page.tex', 'text a'),
      file('page.tex', 'text b'),
      file('proof · v3.tex', 'x · y'),
    ])
    const data = p.locator('#refEntries .refImportRow')
    await data.nth(2).waitFor()
    assert.equal(await data.count(), 3)
    assert.equal(await p.textContent('#refSummary'), en ? 'Selected 3' : '已选 3')
    const keys = await data
      .filter({ hasText: 'page.tex' })
      .locator('label small .metaLine > span:last-child')
      .allTextContents()
    assert.equal(keys.length, 2)
    assert.notEqual(keys[0], keys[1])
    assert.ok(keys.every((k) => /^[a-f0-9]{8,}$/.test(k)))
    assert.ok((await data.allTextContents()).some((v) => v.includes('proof · v3.tex')))
    assert.ok(await p.locator('#refEntries').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await shot('edition-label')
    await data.first().locator('input').uncheck()
    assert.match(await p.innerText('#refSummary'), en ? /Selected 2/ : /已选 2/)
    const result = await p.evaluate(async () => {
      const { reviewBibliography, reviewedBibliography } = await import('./reference_import.js')
      const { escapeText } = await import('./i18n.js')
      const preview = {
        keys: ['a'],
        revision: 8,
        changes: [{ key: 'a', before: '[a] A · B', after: '[a] <em>A</em>', linked: true }],
      }
      const host = document.createElement('div')
      host.innerHTML = reviewBibliography(escapeText, preview)
      const { valid } = reviewedBibliography(host, preview)
      host.querySelector('[data-bib-ack]').checked = true
      return [
        host.textContent,
        host.querySelectorAll('em').length,
        valid,
        reviewedBibliography(host, preview).valid,
      ]
    })
    assert.match(result[0], /A · B/)
    assert.deepEqual(result.slice(1), [0, false, true])
    assert.ok(requests.every((r) => !r.path.startsWith('/api/references') || r.data?.action === 'list'))
    assert.deepEqual(errors, [])
    await p.close()
    console.log(
      'Passed owned separator scan, independent account code, literal markup, bibliography acknowledgment and two same-name files',
      en ? 'en 375 dark' : 'zh 1160 light',
      own.length,
    )
  }
} finally {
  await browser.close()
}
