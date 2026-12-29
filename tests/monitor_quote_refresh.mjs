import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { chinesePage } from './locale.mjs'
import { homeFixture } from './home_fixture.mjs'
const browser = process.env.TEST_WEBKIT
  ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH })
  : await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  const p = await chinesePage(browser, { viewport: { width: 990, height: 680 }, reducedMotion: 'reduce' })
  const row = (id, role, text, quotes = []) => ({
    id,
    role,
    text,
    time: '2026-01-01T00:00:00Z',
    files: [],
    images: [],
    quotes,
  })
  const messages = [row(1, 'user', '请核对以下内容'), row(2, 'pilot', '请保留 **原文** 和标记。')]
  const { requests, errors } = await homeFixture(p, { messages })
  await p.goto('http://tenon.test/')
  const tool = p.locator('#quoteTool')
  const selected = p.locator('[data-message="2"] .chatBody strong')
  const chip = p.locator('#ownerClips .quoteChip')
  const peek = p.locator('#quotePeek')
  await selected.waitFor()
  await selected.dblclick()
  await tool.waitFor()
  const original = await p.evaluate(() => {
    window.keep = getSelection().anchorNode
    return getSelection().toString()
  })
  assert.ok(original.length > 0)
  const refresh = () => p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  messages.push(row(3, 'user', '继续', [{ kind: 'message', role: 'pilot', at: 2, quote: '原' }]))
  await refresh()
  const past = p.locator('[data-message="3"] .quoteChip')
  await past.waitFor()
  assert.equal(await p.evaluate(() => window.keep === getSelection().anchorNode), true)
  await tool.click()
  assert.equal(await chip.count(), 1)
  assert.equal((await chip.locator('b').innerText()).trim(), original.trim())
  await past.click()
  await peek.waitFor()
  assert.equal(await peek.locator('.quotePreview').innerText(), '原')
  assert.equal(await p.locator('dialog[open]').count(), 0)
  assert.ok((await peek.boundingBox()).width < 190)
  const position = await p.locator('#ownerList').evaluate((el) => el.scrollTop)
  await p.keyboard.press('Escape')
  assert.ok(await peek.isHidden())
  assert.equal(await past.evaluate((el) => el === document.activeElement), true)
  assert.equal(await p.locator('#ownerList').evaluate((el) => el.scrollTop), position)
  await chip.click()
  await peek.waitFor()
  assert.ok((await peek.boundingBox()).y < (await chip.boundingBox()).y)
  if (process.env.SCREENSHOTS) await p.screenshot({ path: process.env.SCREENSHOTS + '/selected.png' })
  await chip.click()
  assert.equal(await peek.count(), 0)
  await past.click()
  await p.click('#ownerText')
  assert.equal(await peek.count(), 0)
  await past.click()
  await p.click('#quoteBack')
  assert.equal(await p.evaluate(() => document.activeElement?.dataset.message), '2')
  await selected.dblclick()
  await tool.waitFor()
  messages[1].text = '已更改 **原文**，不可沿用旧选区。'
  await refresh()
  await p.locator('[data-message="2"]').getByText('已更改', { exact: false }).first().waitFor()
  await tool.waitFor({ state: 'hidden' })
  assert.equal(await chip.count(), 1)
  await p.setViewportSize({ width: 320, height: 600 })
  await past.click()
  const r = await peek.boundingBox()
  assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.width <= 320 && r.y + r.height <= 600)
  if (process.env.SCREENSHOTS) await p.screenshot({ path: process.env.SCREENSHOTS + '/single.png' })
  await p.keyboard.press('Escape')
  await p.locator('#ownerText').fill('不可引用')
  await p.locator('#ownerText').dblclick()
  assert.equal(await tool.isVisible(), false)
  // A long preview scrolls inside the reader, never the conversation.
  messages.push(
    row(4, 'user', '长引用', [
      { kind: 'message', role: 'pilot', at: 2, quote: '一段需要滚动查看的原文。'.repeat(140) },
    ]),
  )
  await refresh()
  const long = p.locator('[data-message="4"] .quoteChip')
  await long.click()
  const body = peek.locator('.quotePreview')
  assert.ok(
    await body.evaluate(
      (el) => el.clientHeight < el.scrollHeight && getComputedStyle(el).overflowY === 'auto',
    ),
  )
  assert.ok((await peek.boundingBox()).height <= 320)
  await p.keyboard.press('Tab')
  assert.equal(await p.evaluate(() => document.activeElement?.classList.contains('quotePreview')), true)
  await p.keyboard.press('Escape')
  assert.equal(await long.evaluate((el) => el === document.activeElement), true)
  assert.ok(!requests.some((x) => x.data?.action === 'send'))
  assert.deepEqual(errors, [])
  console.log(
    'Chinese double-click, chat updates, single insertion, stale selection, compact anchored quotes and focus passed',
  )
} finally {
  await browser.close()
}
