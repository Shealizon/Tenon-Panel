import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { chinesePage } from './locale.mjs'
import { homeFixture } from './home_fixture.mjs'
const browser = process.env.TEST_WEBKIT
  ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH })
  : await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  const p = await chinesePage(browser, { viewport: { width: 1170, height: 730 }, reducedMotion: 'reduce' })
  const messages = [
    {
      id: 1,
      role: 'pilot',
      text: '',
      files: [],
      time: 1000,
      card: {
        action: 'feedback',
        applied: true,
        receipt: 39,
        summary: { category: 'quality', title: '引用预览遮挡正文' },
      },
    },
  ]
  const rows = [
    '浅色主题下的标题对比度',
    '窄屏返回后保留选中行',
    '导出进度显示',
    '长文本换行',
    '在搜索列表中显示命中位置',
    '引用预览遮挡正文',
    '键盘焦点在切换后丢失',
    '资源使用情况未更新',
    '收起侧栏时保留滚动位置',
    '键盘导航到下一项',
  ].map((title, i) => ({
    id: 44 - i,
    title,
    source: i === 6 ? 'doctor' : 'manual',
    run: 'global',
    priority: 'P3',
    status: ['unread', 'in_progress', 'resolved'][i % 3],
    created: '2026-12-29T12:00:00Z',
    revision: i + 3,
    images: 0,
    detail: '打开引用时，短内容会占用过大的阅读区域。',
    suggestion: '让预览贴近引用，并随正文长度调整。',
    updates: [
      {
        id: 2,
        time: '2026-12-29T12:36:00Z',
        status: 'resolved',
        note: '已确认短文本可在原位置查看。长文本可以在预览内滚动。',
        author: '核验者',
        channel: 'panel',
      },
      {
        id: 1,
        time: '2026-12-29T12:08:00Z',
        status: 'in_progress',
        note: '已确认引用预览会挡住对话，正在调整。',
        author: '维护者',
        channel: 'panel',
      },
    ],
  }))
  rows[5].source = 'pilot'
  rows[5].run = 'Synthetic – a very long collection title with long words'
  rows[4].id = 12345
  rows[4].run = rows[5].run
  rows[4].title = '在搜索列表中显示命中位置并保留选中项目的全部历史记录'
  const { requests, errors } = await homeFixture(p, {
    capabilities: { feedbackImages: true },
    messages,
    api(path, data) {
      if (path === '/api/me/feedback') return data ? [] : rows
      if (path.startsWith('/api/me/feedback/'))
        return rows.find((r) => r.id === Number(path.split('/').at(-1)))
    },
  })
  await p.goto('http://tenon.test/')
  const receipt = p.locator('[data-pilot=openIssue]')
  await receipt.waitFor()
  await p.fill('#ownerText', '保留此草稿')
  for (const width of [1260, 1024, 850, 820, 768, 540, 375, 320]) {
    await p.setViewportSize({ width, height: 710 })
    const over = await p.evaluate(() => {
      const header = document.querySelector('header')
      return [
        header.scrollWidth <= header.clientWidth + 1,
        !header.querySelector('#myFeedback'),
        document.getElementById('pick').getBoundingClientRect().right <= innerWidth + 1,
      ]
    })
    assert.ok(over.every(Boolean), JSON.stringify([width, over]))
  }
  await p.setViewportSize({ width: 1170, height: 730 })
  await receipt.click()
  const page = p.locator('#feedbackPage')
  await page.waitFor()
  await p.locator('.fbDetail h4:text-is("引用预览遮挡正文")').waitFor()
  assert.equal(new URL(p.url()).searchParams.get('feedback'), '39')
  assert.deepEqual(await page.locator('.fbCommentHead strong').allTextContents(), [
    'Pilot',
    '维护者',
    '核验者',
  ])
  assert.equal(await page.locator('.fbOriginal').count(), 1)
  await p.click('[data-latest]')
  assert.equal(await p.evaluate(() => document.activeElement.querySelector('strong')?.innerText), '核验者')
  await page.locator('.fbDetail').evaluate((e) => (e.scrollTop = 0))
  assert.equal(await p.locator('dialog:modal').count(), 1)
  assert.ok(await page.evaluate((el) => el.matches(':modal')))
  await p.evaluate(() => document.querySelector('#ownerText').focus())
  assert.ok(await page.evaluate((el) => el.contains(document.activeElement)))
  assert.equal(await page.locator('.fbRow[aria-current=true]').getAttribute('data-issue'), '39')
  if (process.env.SCREENSHOTS) await p.screenshot({ path: process.env.SCREENSHOTS + '/list.png' })
  await p.click('.fbEditor [data-reply]')
  await p.fill('.fbForm [name=message]', '未发送的讨论内容')
  for (const width of [1170, 780, 700]) {
    await p.setViewportSize({ width, height: 730 })
    const item = page.locator('.fbRow[data-issue="39"]')
    if (await item.isVisible()) {
      const aligned = await item.evaluate((row) => {
        const cells = [...row.querySelectorAll('.fbNumber,.fbStatus,em')]
        return (
          cells.length === 3 &&
          cells.every((x) => x.offsetHeight <= parseFloat(getComputedStyle(x).lineHeight) + 1) &&
          row.scrollWidth <= row.clientWidth + 1
        )
      })
      const multi = page.locator('.fbRow[data-issue="12345"]')
      assert.ok(
        await multi.evaluate(
          (row) =>
            [...row.querySelectorAll('.fbNumber,.fbStatus')].length === 2 &&
            [...row.querySelectorAll('.fbNumber,.fbStatus')].every(
              (x) => x.offsetHeight <= parseFloat(getComputedStyle(x).lineHeight) + 1,
            ) &&
            row.scrollWidth <= row.clientWidth + 1,
        ),
      )
      assert.ok(aligned, 'row markers wrapped at ' + width)
      if (process.env.SCREENSHOTS)
        await p.screenshot({ path: process.env.SCREENSHOTS + '/draft-' + width + '.png' })
    }
  }
  await p.setViewportSize({ width: 1170, height: 730 })
  await p.goBack()
  await page.waitFor({ state: 'hidden' })
  assert.equal(await p.inputValue('#ownerText'), '保留此草稿')
  assert.ok(!(await p.locator('#workspace').evaluate((el) => el.inert)))
  await p.goForward()
  await page.waitFor()
  assert.equal(await p.inputValue('.fbForm [name=message]'), '未发送的讨论内容')
  await p.keyboard.press('Escape')
  await page.waitFor({ state: 'hidden' })
  await p.click('[data-pilot=preferences]')
  await p.click('#myFeedback')
  await page.waitFor()
  assert.equal(await p.inputValue('.fbForm [name=message]'), '未发送的讨论内容')
  assert.doesNotMatch(p.url(), /未发送|%E6%9C%AA/)
  await p.click('.fbForm [data-cancel]')
  await p.click('[data-fb-back]')
  await page.waitFor({ state: 'hidden' })
  assert.equal(await p.locator('#pilotModal').isVisible(), true)
  assert.equal(await p.evaluate(() => document.activeElement.id), 'myFeedback')
  await p.setViewportSize({ width: 320, height: 690 })
  await p.goto('http://tenon.test/?feedback=39')
  await p.locator('.fbDetail h4:text-is("引用预览遮挡正文")').waitFor()
  assert.ok(await page.locator('.fbDetail').evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
  if (process.env.SCREENSHOTS)
    await p.screenshot({ path: process.env.SCREENSHOTS + '/conversation-mobile.png' })
  await p.click('[data-fb-back]')
  await page.waitFor({ state: 'hidden' })
  assert.equal(new URL(p.url()).searchParams.has('feedback'), false)
  assert.equal(requests.filter((x) => x.path === '/api/me/feedback' && x.data && !x.data.search).length, 0)
  for (const direct of [true, false]) {
    if (direct) await p.goto('http://tenon.test/?feedback=all')
    else {
      await p.setViewportSize({ width: 1170, height: 730 })
      await p.goto('http://tenon.test/')
      await p.click('[data-pilot=preferences]')
      await p.click('#myFeedback')
    }
    await page.locator('[data-new]').click()
    await p.fill('.fbForm [name=title]', '选图取消测试')
    await p.fill('.fbForm [name=detail]', '这段文字不会丢失。')
    const start = p.url(),
      n = requests.length
    const input = page.locator('.fbPicture input[type=file]')
    for (let i = 0; i < 2; i++) {
      const [chooser] = await Promise.all([
        p.waitForEvent('filechooser'),
        page.locator('.fbPicture button').first().click(),
      ])
      assert.ok(!chooser.isMultiple())
      await input.dispatchEvent('cancel', { bubbles: true, cancelable: false })
      await p.waitForTimeout(90)
      assert.ok((await page.isVisible()) && p.url() === start, 'file cancellation closed feedback')
      assert.equal(await p.inputValue('.fbForm [name=detail]'), '这段文字不会丢失。')
      assert.ok(
        await page
          .locator('.fbPicture button')
          .first()
          .evaluate((el) => el === document.activeElement),
      )
    }
    assert.ok(!requests.slice(n).some((x) => x.path.startsWith('/api/me/feedback') && x.data))
    await p.keyboard.press('Escape')
    await page.waitFor({ state: 'hidden' })
  }
  console.log(
    'Picker cancel twice, direct + settings, preserved draft, URL, focus, independent Esc and list alignment passed',
  )
  assert.deepEqual(errors, [])
  console.log('Direct receipt, independent page, Back/Forward, editor state and restored workspace passed')
} finally {
  await browser.close()
}
