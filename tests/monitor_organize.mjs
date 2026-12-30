// Synthetic proposal messages. Every request, including persistence, stays on the intercepted origin.
import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { homeFixture } from './home_fixture.mjs'
const browser = process.env.TEST_WEBKIT
  ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH })
  : await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  for (const en of [false, true]) {
    const p = await browser.newPage({
      viewport: en ? { width: 320, height: 640 } : { width: 1010, height: 715 },
      colorScheme: en ? 'dark' : 'light',
      reducedMotion: en ? 'reduce' : 'no-preference',
    })
    const existing = { name: 'Data', id: 'b'.repeat(32), description: '', color: 'teal', icon: 'collection' }
    const draft = (n, name) => ({ ...existing, id: 'new' + n, name })
    const keep = 'A · v2 <X> & B'
    const plan = { version: 8, create: [draft(1, keep), draft(2, 'Templates')], moves: [] }
    const messages = [
      {
        id: 11,
        time: '2026-01-01T00:00:00Z',
        role: 'pilot',
        text: en ? 'Review changes' : '核对分组',
        images: [],
        files: [],
        quotes: [],
        card: { type: 'action', action: 'organize_collections', params: plan },
      },
    ]
    const shelf = {
      version: 8,
      groups: [existing],
      members: {},
      order: [existing.id],
      unassigned_at: 1,
      sort: 'custom',
    }
    const saves = []
    const { errors } = await homeFixture(p, {
      messages,
      capabilities: { collections: true },
      async api(path, body, route) {
        if (path != '/api/collections') return
        if (body.action === 'list') return shelf
        assert.equal(body.action, 'move')
        saves.push(body)
        if (saves.length === 1) {
          await route.fulfill({ status: 409, json: { error: 'Retry this edit' } })
          return false
        }
        const g = { ...body.create[0], id: 'd'.repeat(32) }
        return { ...shelf, version: 9, groups: [existing, g], order: [existing.id, g.id], unassigned_at: 2 }
      },
    })
    await p.goto('http://tenon.test/?lang=' + (en ? 'en' : 'zh-CN'))
    const card = p.locator('.clPilotCard')
    await card.waitFor()
    assert.doesNotMatch(await card.textContent(), /移动|Move |0 个项目|0 projects/)
    await card.locator('button').click()
    const dialog = p.locator('#collectionDialog[open]')
    await dialog.waitFor()
    assert.equal(
      await dialog.locator('.clDialogHead small').textContent(),
      en ? 'Suggested by Pilot' : '助手建议',
    )
    const submit = dialog.locator('#clSubmit')
    const counts = dialog.locator('output')
    const first = dialog.locator('[data-include]').first()
    const second = dialog.locator('[data-include]').last()
    const field = dialog.locator('[data-rename]').last()
    assert.equal(await counts.textContent(), en ? 'Create 2 groups' : '新建 2 组')
    assert.ok(await submit.isEnabled())
    await first.uncheck()
    await second.uncheck()
    assert.equal(await counts.textContent(), '')
    assert.ok(await submit.isDisabled())
    await first.check()
    await second.check()
    for (const value of ['  ', 'dATA', '\u200b', keep]) {
      await field.fill(value)
      assert.ok(await submit.isDisabled())
      assert.equal(await field.getAttribute('aria-invalid'), 'true')
    }
    await dialog.locator('.clError button').click()
    assert.equal(await counts.textContent(), en ? 'Create 1 group' : '新建 1 组')
    assert.ok(await submit.isEnabled())
    assert.ok(!(await second.isChecked()))
    assert.equal(await dialog.locator('[data-rename]').first().inputValue(), keep)
    assert.equal(saves.length, 0)
    if (en) await p.evaluate(() => (document.documentElement.style.fontSize = '20px'))
    assert.ok(
      await dialog.evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth &&
          [...el.querySelectorAll('.clFoot,.clDialogHead,.clBody')].every(
            (item) => item.scrollWidth <= item.clientWidth + 1,
          ),
      ),
    )
    if (process.env.SCREENSHOTS)
      await p.screenshot({
        animations: 'disabled',
        path: process.env.SCREENSHOTS + '/organize-' + (en ? 'en' : 'zh') + '.png',
      })
    await submit.evaluate((b) => {
      b.click()
      b.click()
    })
    await dialog.locator('.clError').filter({ hasText: 'Retry this edit' }).waitFor()
    assert.equal(saves.length, 1)
    assert.equal(await counts.textContent(), en ? 'Create 1 group' : '新建 1 组')
    assert.ok(await submit.isEnabled())
    await submit.click()
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(saves.length, 2)
    for (const saved of saves) {
      assert.deepEqual(saved.moves, [])
      assert.deepEqual(
        saved.create.map((g) => g.name),
        [keep],
      )
      assert.equal(saved.version, 8)
    }
    assert.deepEqual(errors, [])
    await p.close()
    console.log(
      'Passed create-only, duplicate/empty validation, merge, failure, retry and no double write',
      en ? 'en 320 dark' : 'zh 1010 light',
    )
  }
} finally {
  await browser.close()
}
