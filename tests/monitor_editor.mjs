import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { chinesePage } from './locale.mjs'
import { homeFixture } from './home_fixture.mjs'

const browser = process.env.TEST_WEBKIT
  ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH })
  : await chromium.launch()
const p = await chinesePage(browser, { viewport: { width: 1190, height: 780 } })
const { requests, errors } = await homeFixture(p)
const shot = async (name) => {
  if (process.env.SCREENSHOTS)
    await p.screenshot({ animations: 'disabled', path: process.env.SCREENSHOTS + '/' + name + '.png' })
}
const el = p.locator('#ownerText'),
  toggle = p.locator('#focusEditor')
const value = () => el.inputValue()
const state = () =>
  el.evaluate((e) => [e.value, e.selectionStart, e.selectionEnd, e.selectionDirection, e.scrollTop])
const write = async (s) => {
  await el.fill(s)
  await el.evaluate((e) => e.setSelectionRange(e.value.length, e.value.length))
}
try {
  await p.goto('http://tenon.test/')
  await el.waitFor()
  await write('1.')
  await el.press('Enter')
  assert.equal(await value(), '1.\n2. ')
  await el.press('Enter')
  assert.equal(await value(), '1.\n')
  await write('9. 第一部分')
  await el.press('Shift+Enter')
  assert.equal(await value(), '9. 第一部分\n10. ')
  await el.press('Meta+z')
  assert.equal(await value(), '9. 第一部分')
  await el.press('Meta+Shift+z')
  assert.equal(await value(), '9. 第一部分\n10. ')
  await write('3. 正在输入')
  await el.evaluate((el) => {
    el.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true }),
    )
  })
  assert.equal(await value(), '3. 正在输入')
  for (const s of ['1.23', 'v3.9.7', '```txt\n1. test', '3.14 数值']) {
    await write(s)
    await el.press('Shift+Enter')
    assert.equal(await value(), s + '\n')
  }
  await write('4. 一段普通列表文字')
  await el.evaluate((e) => e.setSelectionRange(5, 7))
  await el.press('Enter')
  assert.equal(await value(), '4. 一段\n列表文字')
  const sample = [
    '收集界面改进建议',
    '',
    '1. 调整首页的背景，让顶栏和下方区域共享一层光晕。',
    '2. 输入较长内容时，提供专注编辑模式。',
    '3. 保留选中的文本、附件和撤销记录。',
    '',
    '待进一步核实的场景',
    '',
    '1. 在深色模式下切换两种主题色，检查文字对比度。',
    '2. 输入列表内容，在空编号处换行退出。',
    '3. 缩小窗口后，确认仍能看到附件和发送按钮。',
  ].join('\n')
  await write(sample)
  await el.evaluate((e) => {
    e.setSelectionRange(75, 91, 'backward')
    e.scrollTop = 66
    window.testComposer = e
  })
  const orig = await state()
  assert.ok(orig[4] > 0)
  await shot('editor-short')
  await toggle.click()
  await p.locator('.writingTall').waitFor()
  assert.ok(
    await el.evaluate((e) =>
      e.getAnimations().some((a) => a.effect.getKeyframes().some((k) => 'height' in k)),
    ),
  )
  const settle = () =>
    el.evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished.then(() => true))))
  await settle()
  assert.equal(await p.locator('dialog:modal').count(), 0)
  assert.ok(await el.evaluate((e) => e === window.testComposer && e.clientHeight > 330))
  assert.deepEqual((await state()).slice(0, 4), orig.slice(0, 4))
  await shot('editor')
  await el.press('Escape')
  await settle()
  assert.deepEqual(await state(), orig)
  await toggle.click()
  await write('  8、输入内容')
  await el.press('Enter')
  assert.equal(await value(), '  8、输入内容\n  9、 ')
  await el.press('Enter')
  assert.equal(await value(), '  8、输入内容\n')
  await write(sample)
  await p.setViewportSize({ width: 320, height: 610 })
  await settle()
  await shot('editor-mobile')
  assert.ok(await p.locator('#ownerComposeBox').evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
  await toggle.click()
  assert.equal(await value(), sample)
  assert.ok(await el.evaluate((e) => e === document.activeElement))
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await toggle.click()
  assert.ok(await el.evaluate((e) => !e.getAnimations().length))
  await toggle.click()
  assert.deepEqual(errors, [])
  assert.ok(!requests.some((r) => r.path === '/api/pilot' && r.data?.message))
  console.log(
    'Composer continuity, caret, scroll, undo, list exit, IME, decimal and fenced-code exceptions, narrow layout passed',
  )
} finally {
  await browser.close()
}
