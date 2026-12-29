// The installer must render the real project views without Python dependencies or a workspace.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { join } from 'node:path'
import { chromium } from 'playwright'

const server = spawn(
  process.env.PYTHON || 'python3',
  [
    '-I',
    '-S',
    '-B',
    '-u',
    '-c',
    String.raw`
import os,sys
sys.path.insert(0, os.getcwd())
from tenon_panel.launcher import Bootstrap
from tenon_panel.local_http import LoopbackServer
assert "tenon_runtime" not in sys.modules
with LoopbackServer(('127.0.0.1',0), Bootstrap) as s:
 print('http://127.0.0.1:'+str(s.server_port))
 s.serve_forever()
`,
  ],
  { stdio: ['ignore', 'pipe', 'inherit'] },
)
let browser
try {
  const [out] = await once(server.stdout, 'data')
  const host = out.toString().trim()
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  for (const [locale, width] of [
    ['zh-CN', 1280],
    ['en', 375],
  ]) {
    const page = await browser.newPage({ locale, viewport: { width, height: 810 } })
    const issues = []
    page.setDefaultTimeout(5000)
    page.on('pageerror', (e) => issues.push(e.message))
    page.on('requestfailed', (r) => {
      const error = r.failure()?.errorText
      if (error !== 'net::ERR_ABORTED') issues.push(error + ' ' + r.url())
    })
    page.on('response', (r) => {
      if (r.status() >= 400) issues.push(r.url())
    })
    await page.route('**/*', (r) => {
      const req = r.request()
      if (req.method() !== 'GET' || !req.url().startsWith(host + '/') || req.url().includes('/api/')) {
        issues.push(req.method() + ' ' + req.url())
        return r.abort()
      }
      return r.continue()
    })
    const recordings = await (await page.request.get(host + '/recordings.json')).json()
    const rows = recordings[locale]['/api/runs']
    assert.equal(rows.length, 5)
    for (const row of rows) {
      const suffix = '?lang=' + locale + '&run=' + row.id
      await page.goto(host + '/examples-readonly' + suffix)
      assert.deepEqual(issues, [])
      await page.waitForSelector('#nav button')
      const fit = async () =>
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
      await fit()
      if (row.state !== 'paused') {
        await page.click('#nav [data-page=result]')
        await page.waitForSelector('.exampleNote')
        assert.match(await page.innerText('.exampleNote'), /\S/)
        if (row.goal === 'add' && locale === 'zh-CN') {
          const formula = await page.innerText('.finding .ref')
          assert.doesNotMatch(formula, /…/)
          assert.match(formula, /=\s*\(?b/)
        }
        if (process.env.SCREENSHOTS)
          await page.screenshot({
            animations: 'disabled',
            path: join(process.env.SCREENSHOTS, 'offline-' + locale + '-' + row.goal + '.png'),
          })
        await page.click('.pmLinks [data-action=report]')
        await page.waitForSelector('#sheet:not([hidden])')
        await page.click('#close')
      }
      await page.click('#nav [data-page=tree]')
      const node = page.locator('#map .branch[data-map-key], #map .proofTopoDot[data-map-key]').first()
      await node.click()
      if (!(await page.locator('#sheet.node').isVisible())) await node.click()
      await page.waitForSelector('#sheet.node .goalText')
      await fit()
      await page.click('#close')
      await page.click('#journal')
      await page.waitForSelector('#sheet.journal')
      if (locale === 'zh-CN' && ['sqrtTwo', 'grow'].includes(row.goal)) {
        const journal = await page.innerText('#sheet.journal')
        assert.doesNotMatch(journal, /已中断|记录不完整/)
        assert.match(journal, /示例/)
      }
      await page.click('#close')
      await page.click('#pick')
      await page.waitForSelector('#sheet.pick')
      assert.equal(await page.locator('#choices [data-select]').count(), 5)
      const file = Object.values(recordings[locale]['/api/runs/' + row.id].goals).find((g) => g.file)?.file
      for (const query of ['T01', file].filter(Boolean)) {
        await page.fill('#search', query)
        assert.ok(await page.locator('#choices [data-select]').count(), query)
      }
      await page.fill('#search', '')
      assert.equal(
        await page
          .locator(
            '[data-action=resume]:visible,[data-pilot=preferences]:visible,[data-project=delete]:visible',
          )
          .count(),
        0,
      )
      assert.deepEqual(issues, [])
    }
    await page.close()
    console.log('Recorded projects, evidence, graph, node, journal and picker passed at', width)
  }
} finally {
  await browser?.close()
  if (server.exitCode == null) {
    server.kill()
    await once(server, 'exit')
  }
}
