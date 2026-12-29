import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { chinesePage } from './locale.mjs'
import { homeFixture } from './home_fixture.mjs'
const browser = process.env.TEST_WEBKIT
  ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH })
  : await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
const p = await chinesePage(browser, { viewport: { width: 1170, height: 730 }, reducedMotion: 'reduce' })
const shot = async (tag) => {
  if (process.env.SCREENSHOTS) await p.screenshot({ path: process.env.SCREENSHOTS + '/' + tag + '.png' })
}
const path = '/api/me/feedback',
  images = path + '/attachments'
const submissions = [],
  uploads = [],
  items = []
const endpoint =
  process.env.FEEDBACK_FIXTURE &&
  process.env.FEEDBACK_FIXTURE === process.env.TENON_HOME &&
  process.env.FEEDBACK_ORIGIN
if (endpoint) assert.match(endpoint, /^http:\/\/127\.0\.0\.1:\d+$/)
const marker = 'private-sample-' + Date.now()
let fail = true
try {
  const { errors, requests } = await homeFixture(p, {
    messages: [
      { id: 1, role: 'pilot', text: '选择一份文档，或在这里描述想解决的问题。', files: [], time: 1000 },
    ],
    capabilities: { feedbackImages: true },
    async api(url, data, route) {
      if (!url.startsWith(path)) return
      if (url === images) {
        uploads.push(data)
        if (fail) {
          fail = false
          await route.fulfill({ status: 503, json: { error: '图片暂未保存' } })
          return false
        }
      }
      if (url === path && data && !data.search) submissions.push(data)
      if (endpoint) {
        const response = await route.fetch({
          url: endpoint + url,
          headers: { origin: endpoint, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
        })
        if (response.status() !== 200)
          console.error(url, response.status(), (await response.text()).slice(0, 100))
        await route.fulfill({ response })
        return false
      }
      if (url === images) return { attachment: 'sample' }
      if (url === path && data && !data.search) {
        items.unshift({
          ...data,
          images: +!!data.attachment,
          source: 'manual',
          created: '2026-12-29T12:35:00Z',
          revision: 1,
          status: 'unread',
          updates: [],
          id: items.length + 1,
        })
        return { id: items.length }
      }
      if (url.endsWith('.png')) {
        await route.fulfill({ contentType: 'image/png', body: Buffer.from(uploads.at(-1).png, 'base64') })
        return false
      }
      if (url === path) return items
      return items.find((item) => url === path + '/' + item.id)
    },
  })
  p.on('pageerror', (e) => console.error(e.stack))
  await p.goto('http://tenon.test/')
  const btn = p.locator('[data-pilot=preferences]'),
    page = p.locator('#feedbackPage'),
    card = p.locator('.fbSavedOpen').first(),
    picture = p.locator('.fbPicture canvas')
  const form = p.locator('.fbForm'),
    count = () =>
      p
        .locator('.fbCards option')
        .count()
        .then((n) => n - 1)
  await btn.waitFor()
  await p.fill('#ownerText', marker)
  await p.evaluate((secret) => {
    window.drawn = []
    const old = CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
      window.drawn.push(text)
      return old.call(this, text, ...args)
    }
    const el = document.createElement('div')
    el.id = 'transient'
    el.style =
      'position:fixed;inset:210px auto auto 150px;width:84px;height:42px;background:rgb(57, 100, 194);z-index:99;color:white;overflow:hidden'
    el.textContent = 'Detail sample'
    document.body.append(el)
  }, marker)
  await btn.click({ button: 'right' })
  await p.locator('#transient').evaluate((e) => e.remove())
  await card.waitFor()
  await p.waitForTimeout(360)
  assert.ok(!(await page.isVisible()))
  assert.equal(await p.evaluate(() => document.activeElement.id), 'ownerText')
  assert.equal(await count(), 1)
  assert.deepEqual(await p.evaluate((secret) => window.drawn.filter((x) => x.includes(secret)), marker), [])
  assert.ok(!requests.some((r) => r.path.startsWith(path)))
  await shot('card')
  await p.keyboard.press('Alt+Shift+f')
  assert.equal(await count(), 2)
  assert.equal(await p.inputValue('#ownerText'), marker)
  await p.click('.fbTray [aria-expanded=false]')
  await p.locator('.fbSavedOpen').last().click()
  await picture.waitFor()
  assert.equal(await picture.evaluate((c) => c.width), 1170)
  assert.deepEqual(
    await picture.evaluate((c) => [...c.getContext('2d').getImageData(189, 211, 1, 1).data]),
    [57, 100, 194, 255],
  )
  await p.fill('.fbForm [name=title]', '图形短暂跳动')
  await p.fill('.fbForm [name=detail]', '每次刷新后左侧图形会闪动。')
  const full = await picture.evaluate((c) => c.toDataURL())
  assert.ok(await p.evaluate(() => window.drawn.join('').replaceAll(' ', '').includes('Detailsample')))
  await p.click('[data-mark=auto]')
  assert.notEqual(await picture.evaluate((c) => c.toDataURL()), full)
  await p.click('[data-mark=undo]')
  assert.equal(await picture.evaluate((c) => c.toDataURL()), full)
  await picture.scrollIntoViewIfNeeded()
  const pos = await picture.boundingBox()
  const mark = async (x, y) => {
    await p.mouse.move(pos.x + pos.width * x, pos.y + pos.height * y)
    await p.mouse.down()
    await p.mouse.move(pos.x + pos.width * (x + 0.24), pos.y + pos.height * (y + 0.18))
    await p.mouse.up()
  }
  const raw = await picture.evaluate((c) => c.toDataURL())
  await p.click('[data-mark=pixelate]')
  await mark(0.1, 0.24)
  assert.notEqual(await picture.evaluate((c) => c.toDataURL()), raw)
  await p.click('[data-mark=undo]')
  assert.equal(await picture.evaluate((c) => c.toDataURL()), raw)
  await p.click('[data-mark=outline]')
  await mark(0.1, 0.24)
  assert.ok(await picture.evaluate((c, s) => c.toDataURL() !== s, raw))
  await p.click('[data-mark=undo]')
  assert.ok(await picture.evaluate((c, s) => c.toDataURL() === s, raw))
  await p.click('[data-mark=mask]')
  await mark(0.68, 0.6)
  assert.ok(
    await picture.evaluate((c) => {
      const d = c.getContext('2d').getImageData(c.width * 0.75, c.height * 0.71, 1, 1).data
      return d[0] === 39 && d[1] === 49 && d[2] === 67
    }),
  )
  await p.click('[data-mark=outline]')
  await mark(0.1, 0.24)
  await shot('preview')
  const pick = p.locator('.fbCards')
  const original = await pick.inputValue()
  await pick.selectOption({ index: 1 })
  assert.equal(await p.inputValue('.fbForm [name=title]'), '')
  await p.click('[data-mark=remove]')
  assert.equal(await picture.count(), 0)
  await pick.selectOption(original)
  assert.equal(await p.inputValue('.fbForm [name=title]'), '图形短暂跳动')
  await p.click('.fbEvidence summary')
  await p.uncheck('[data-field=window]')
  assert.ok(!JSON.stringify(await p.locator('.fbEvidence').innerText()).includes(marker))
  assert.equal(uploads.length + submissions.length, 0)
  await shot('fields')
  await p.click('.fbForm [type=submit]')
  await p.locator('.fbForm [role=alert]:not(:empty)').waitFor()
  assert.equal(uploads.length, 1)
  assert.equal(submissions.length, 0)
  assert.equal(await p.inputValue('.fbForm [name=title]'), '图形短暂跳动')
  await p.click('.fbForm [type=submit]')
  await p.locator('.fbDetail h4:text-is("图形短暂跳动")').waitFor()
  assert.equal(uploads[0].request_id, uploads[1].request_id)
  assert.equal(uploads[0].png, uploads[1].png)
  assert.equal(submissions.length, 1)
  assert.ok(!JSON.stringify(submissions).includes(marker))
  assert.match(submissions[0].evidence, /时间|Time/)
  assert.doesNotMatch(submissions[0].evidence, /pixelRatio|width|height/)
  assert.equal(await count(), 1)
  await p.waitForFunction(() => document.querySelector('.fbDetail img')?.naturalWidth > 0)
  assert.ok(
    await p.locator('.fbDetail img').evaluate(async (img, png) => {
      const preview = new Image()
      preview.src = 'data:image/png;base64,' + png
      await preview.decode()
      const rgba = (src) => {
        const c = document.createElement('canvas')
        c.width = src.naturalWidth
        c.height = src.naturalHeight
        const ctx = c.getContext('2d')
        ctx.drawImage(src, 0, 0)
        return ctx.getImageData(0, 0, c.width, c.height).data
      }
      const a = rgba(img),
        b = rgba(preview)
      return a.length === b.length && a.every((n, i) => n === b[i])
    }, uploads[0].png),
  )
  await shot('receipt')

  // Annotate an original PNG from the user's device without capturing the workspace.
  await p.click('#feedbackPage [data-new]')
  await p.fill('.fbForm [name=title]', '原图复核')
  await p.fill('.fbForm [name=detail]', '保留边界，只遮挡选区。')
  await p
    .locator('.fbPicture input[type=file]')
    .setInputFiles({
      name: 'sample.png',
      mimeType: 'image/png',
      buffer: Buffer.from(full.split(',')[1], 'base64'),
    })
  await picture.waitFor()
  const restored = await picture.evaluate((c) => c.toDataURL())
  await p.click('[data-mark=auto]')
  assert.notEqual(await picture.evaluate((c) => c.toDataURL()), restored)
  await p.click('[data-mark=undo]')
  assert.equal(await picture.evaluate((c) => c.toDataURL()), restored)
  await p.click('[data-mark=remove]')
  await p.locator('.fbForm').evaluate(async (form, uri) => {
    const data = new DataTransfer()
    const image = await (await fetch(uri)).blob()
    data.items.add(new File([image], 'paste.png', { type: 'image/png' }))
    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', { value: data })
    form.dispatchEvent(event)
  }, full)
  await picture.waitFor()
  assert.equal(await picture.evaluate((c) => c.toDataURL()), restored)
  await p.click('.fbForm [data-cancel]')
  assert.equal(uploads.length, 2)
  assert.equal(submissions.length, 1)
  await p.click('[data-keys]')
  await p.locator('.fbKeyMenu select').first().selectOption('')
  await p.keyboard.press('Escape')
  await p.keyboard.press('Alt+Shift+f')
  assert.equal(await count(), 1)
  await p.click('[data-keys]')
  await p.locator('.fbKeyMenu select').first().selectOption('Control+Shift')
  await p.locator('.fbKeyMenu select').last().selectOption('G')
  await p.keyboard.press('Escape')
  await p.click('[data-fb-back]')
  await page.waitFor({ state: 'hidden' })
  await p.click('[data-pilot=preferences]')
  await p.locator('dialog[open]').first().waitFor()
  await p.waitForFunction(
    () =>
      +getComputedStyle(document.querySelector('dialog[open]')).opacity > 0.95 &&
      document.querySelector('dialog[open]').getBoundingClientRect().width > 600,
  )
  await p.keyboard.press('Control+Shift+g')
  await p.locator('dialog[open] .fbSavedOpen').first().waitFor()
  assert.equal(await count(), 2)
  await shot('dialog')
  await card.click()
  await picture.waitFor()
  assert.ok(
    await picture.evaluate((c) => {
      const ctx = c.getContext('2d')
      const shade = ctx.getImageData(120, 305, 1, 1).data
      const surface = ctx.getImageData(540, 524, 1, 1).data
      return surface[0] > shade[0] + 20
    }),
  )
  await p.fill('.fbForm [name=title]', '保留弹窗')
  await p.click('.fbEvidence summary')
  assert.match(await p.locator('.fbEvidence').innerText(), /overlay/)
  await p.setViewportSize({ width: 320, height: 620 })
  assert.ok(await page.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  assert.ok(!(await p.locator('.fbTools').isVisible()))
  await shot('narrow')
  await p.click('[data-fb-back]')
  await page.waitFor({ state: 'hidden' })
  assert.ok(await p.locator('dialog[open]').first().isVisible())
  await p.keyboard.press('Escape')
  await p.locator('dialog[open]').first().waitFor({ state: 'hidden' })
  await p.setViewportSize({ width: 1170, height: 730 })
  await p.evaluate(() => {
    HTMLCanvasElement.prototype.getContext = function () {
      throw new Error('no capture permitted')
    }
  })
  await p.keyboard.press('Control+Shift+g')
  await card.click()
  await p.locator('.fbPicture').waitFor()
  assert.equal(await picture.count(), 0)
  await p.fill('.fbForm [name=title]', '仅保留参数')
  await p.fill('.fbForm [name=detail]', '原始图像不可用。')
  await p.click('.fbForm [type=submit]')
  await p.locator('.fbDetail h4:text-is("仅保留参数")').waitFor()
  assert.equal(uploads.length, 2)
  assert.equal(submissions.length, 2)
  assert.ok(!submissions[1].attachment)
  await p.click('[data-fb-back]')
  await page.waitFor({ state: 'hidden' })
  await p.keyboard.press('Control+Shift+g')
  await p.keyboard.press('Control+Shift+g')
  await p.keyboard.press('Control+Shift+g')
  assert.equal(await count(), 4)
  assert.equal(await p.locator('.fbSavedOpen').count(), 4)
  assert.ok(
    !(await p.evaluate(
      (secret) =>
        [...Object.values(localStorage), ...Object.values(sessionStorage)].some(
          (v) => v.includes(secret) || v.includes('保留弹窗'),
        ),
      marker,
    )),
  )
  assert.deepEqual(errors, [])
  console.log(
    'Immediate private capture, preserved focus, multi-draft editing, masking, approval, retry, receipt, shortcuts, dialogs, 320px, no canvas and bounds passed',
  )
} catch (e) {
  await shot('failed')
  throw e
} finally {
  await browser.close()
}
