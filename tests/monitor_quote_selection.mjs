// Real browser selections on synthetic text, no project and no backend.
import { chromium, webkit } from 'playwright'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const browser = process.env.TEST_WEBKIT
  ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH })
  : await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  const p = await browser.newPage({ viewport: { width: 816, height: 530 } })
  p.setDefaultTimeout(3500)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.route('**/*', (route) => {
    const file = new URL(route.request().url()).pathname.slice(1)
    if (!file)
      return route.fulfill({
        contentType: 'text/html',
        body: `
      <link rel=stylesheet href=/appearance.css><link rel=stylesheet href=/panel.css>
      <link rel=stylesheet href=/workspace.css>
      <div id="scroll" style="margin:70px;height:150px;overflow:auto">
        <div style="height:520px;padding-top:40px;font-size:17px">
        <div class=userLine data-message="1"><div class=chatBody>Alpha Beta</div></div>
        <div class=userLine data-message="2"><div class=chatBody>Gamma Delta</div></div>
        </div>
      </div>
      <div id="ownerClips"><span class="quoteClip"><button class="quoteChip">Quote</button></span></div>
      <div id="ownerHistory"><button class="quoteChip">Past</button></div>
      <button id="outside">Other</button>
      <script type=module>
      import {enableQuoting} from './quotes.js'
      window.added=[]
      enableQuoting({ic:()=>'',toast:s=>{throw Error(s)},messages:()=>[
        {id:1,text:'Alpha Beta',role:'user'},{id:2,text:'Gamma Delta',role:'user'}],
        attach:x=>added.push(x)})
      </script>`,
      })
    if (!/^[a-zA-Z0-9_-]+\.(js|css)$/.test(file)) return route.abort()
    return route.fulfill({
      contentType: file.endsWith('.js') ? 'text/javascript' : 'text/css',
      body: readFileSync(new URL('../tenon_panel/web/' + file, import.meta.url)),
    })
  })
  await p.goto('http://tenon.test/')
  const tool = p.locator('#quoteTool')
  const show = () => tool.waitFor()
  const hidden = () => tool.waitFor({ state: 'hidden' })
  const word = async (i) => {
    const target = p.locator('.chatBody').nth(i)
    const box = await target.boundingBox()
    await p.mouse.dblclick(box.x + 12, box.y + box.height / 2)
    await show()
  }
  await word(0)
  await p.locator('#scroll').evaluate((el) => (el.scrollTop = 15))
  await p.setViewportSize({ width: 670, height: 420 })
  await show()
  await p.locator('#scroll').evaluate((el) => (el.scrollTop = 280))
  await hidden()
  await p.locator('#scroll').evaluate((el) => (el.scrollTop = 0))
  await show()
  await p.keyboard.press('Escape')
  await hidden()
  await p.locator('#scroll').evaluate((el) => (el.scrollTop = 12))
  await p.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
  assert.ok(await tool.isHidden())
  await word(0)
  await tool.click()
  await hidden()
  await word(1)
  await tool.click()
  assert.deepEqual(await p.evaluate(() => window.added.map((x) => [x.at, x.quote])), [
    [1, 'Alpha'],
    [2, 'Gamma'],
  ])
  await word(0)
  await p.click('#outside')
  await hidden()
  const rect = await p.locator('.chatBody').first().boundingBox()
  await p.mouse.move(rect.x + 1, rect.y + rect.height / 2)
  await p.mouse.down()
  await p.mouse.move(rect.x + 25, rect.y + rect.height / 2, { steps: 6 })
  await p.mouse.up()
  await show()
  await p.evaluate(() => getSelection().removeAllRanges())
  await hidden()
  for (const theme of ['light', 'dark']) {
    await p.evaluate((t) => (document.documentElement.dataset.theme = t), theme)
    for (const selector of ['.quoteClip', '#ownerHistory .quoteChip']) {
      assert.ok(
        await p.locator(selector).evaluate((el) => {
          const rule = getComputedStyle(el)
          return rule.borderLeftWidth === '1px' && rule.borderLeft === rule.borderRight
        }),
      )
    }
  }
  assert.deepEqual(errors, [])
  console.log('Quote selection, reselect, scroll, resize, escape, drag, light and dark styles passed')
} finally {
  await browser.close()
}
