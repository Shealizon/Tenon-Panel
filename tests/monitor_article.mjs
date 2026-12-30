// Project-free export dialog. Optionally read the article from a synthetic Core export.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chromium, webkit } from 'playwright'
import { chinesePage } from './locale.mjs'
import { homeFixture } from './home_fixture.mjs'
import { run } from './monitor_timeline.mjs'
const base = process.env.REPORT_FIXTURE
  ? JSON.parse(readFileSync(process.env.REPORT_FIXTURE, 'utf8'))
  : {
      title: '交付报告（合成样张）',
      status: '阶段报告',
      sections: [
        {
          title: '问题与结论',
          blocks: [
            {
              type: 'paragraph',
              text: [
                ['ref', '引理 1', 'node1'],
                ['text', '给出所需的估计。'],
                ['ref', '(1)', 'eq1'],
              ],
            },
            { type: 'paragraph', text: [['math', 'x^2 + y^2', 1, 1]] },
            {
              type: 'table',
              rows: [
                [[['text', '左侧']], [['text', '右侧']]],
                [[['code', 'X']], [['math', 'x', 0, 2]]],
              ],
            },
            { type: 'claim', anchor: 'node1', title: '引理 1' },
            { type: 'paragraph', text: [['math', 'y^2', 0, 3]] },
          ],
        },
      ],
      appendix: [{ anchor: 'node1', label: '引理 1', goal: 'lemma', declaration: 'Examples.test' }],
    }
base.appendix.push({
  anchor: 'node901',
  goal: '<img src=x onerror=alert(1)>',
  signature: '<script>1</script>',
})
base.sections.at(-1).blocks.push({
  type: 'paragraph',
  text: [
    ['ref', '附录引用', 'node901'],
    ['raw', '\\bad{source}', 0, 77],
  ],
})
const browser = process.env.TEST_WEBKIT
  ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH })
  : await chromium.launch()
try {
  const page = await chinesePage(browser, { viewport: { width: 1160, height: 850 }, reducedMotion: 'reduce' })
  const data = {
    ...run,
    id: 'sample',
    title: '合成报告',
    interactive: true,
    manageable: true,
    goals: { ...run.goals, root: { ...run.goals.root, proof_current: true, proof_status: 'proved' } },
  }
  let count = 0
  const fixture = await homeFixture(page, {
    api(path, body) {
      if (path === '/api/runs') return [{ id: data.id, state: data.state, title: data.title }]
      if (path === '/api/runs/sample') return data
      if (path === '/api/projects/summary') {
        if (body.preview) {
          count++
          assert.deepEqual(body.preview, { expected_revision: 1, expected_fingerprint: 'a'.repeat(64) })
          return base
        }
        return {
          id: data.id,
          state: data.state,
          can_export: true,
          delivery_fingerprint: 'a'.repeat(64),
          article_preview: true,
        }
      }
    },
  })
  await page.goto('http://tenon.test/?run=sample&scene=result')
  await page.click('.pmResult [data-project=export]')
  const article = page.locator('.pmPaper')
  const expand = () => page.click('.pmPreview>summary')
  await page.waitForSelector('.pmPreview > summary')
  assert.equal(count, 0)
  await page.check('#includeStatistics')
  await expand()
  await article.locator('h2').waitFor()
  assert.equal(count, 1)
  assert.ok((await article.locator('.katex').count()) >= 3)
  assert.ok((await article.locator('table').count()) >= 1)
  assert.ok((await article.locator('.pmRaw').count()) >= 1)
  assert.equal(await article.locator('script,img').count(), 0)
  const url = page.url()
  for (const dest of ['eq1', 'node1', 'node901']) {
    await article
      .locator('[data-dest="' + dest + '"]')
      .first()
      .click()
    assert.equal(await page.evaluate(() => document.activeElement.dataset.anchor), dest)
    assert.equal(page.url(), url)
  }
  assert.ok(await page.isVisible('.pmAppendix pre'))
  for (const width of [1160, 375, 320]) {
    await page.setViewportSize({ width, height: 850 })
    await article.locator('h2').evaluate((el) => el.scrollIntoView({ block: 'start' }))
    assert.ok(
      await page.locator('#projectDialog .pmBody').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    )
    if (process.env.SCREENSHOTS)
      await page.screenshot({
        path: process.env.SCREENSHOTS + '/article-' + width + '.png',
        animations: 'disabled',
      })
  }
  await expand()
  await expand()
  assert.equal(count, 1)
  assert.ok(await page.isChecked('#includeStatistics'))
  await page.keyboard.press('Escape')
  await page.locator('#projectDialog').waitFor({ state: 'hidden' })
  assert.ok(!fixture.requests.some((r) => r.path.endsWith('/export')))
  assert.deepEqual(fixture.errors, [])
  console.log(
    'Report preview, version binding, opt-in load, literal text, math, table, local links, 320px and preserved options passed',
  )
} finally {
  await browser.close()
}
