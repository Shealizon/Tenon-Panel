import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { homeFixture } from './home_fixture.mjs'

const browser = process.env.TEST_WEBKIT
  ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH })
  : await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  for (const lang of ['zh-CN', 'en']) {
    const p = await browser.newPage({ viewport: { width: 1050, height: 774 }, reducedMotion: 'reduce' })
    let limits = {
      supported: true,
      revision: 'initial',
      lean: 0,
      model: 4,
      model_max: 16,
      lean_limit: 2,
      model_limit: 4,
      active: { lean: 1, model: 2 },
      waiting: { lean: 4, model: 0 },
      preparing: 1,
      reason: 'normal',
    }
    const writes = [],
      attempts = []
    let receipt

    const { errors, requests } = await homeFixture(p, {
      capabilities: { onboarding: true, hostResources: true },
      async api(path, data, route) {
        if (path === '/api/me/feedback' && data?.request_id) {
          attempts.push(data)
          if (!receipt) {
            receipt = {
              ...data,
              id: 17,
              priority: 'P3',
              status: 'unread',
              revision: 1,
              images: 0,
              source: 'manual',
              run: 'global',
              created: '2026-12-01T00:00:00Z',
              updates: [],
            }
            await route.abort('failed') // Simulate a lost acknowledgement.
            return false
          }
          assert.deepEqual(attempts[0], data)
          return { id: 17 }
        }
        if (path === '/api/me/feedback') return attempts.length > 1 ? [receipt] : []
        if (path === '/api/me/feedback/17') return receipt

        if (path === '/api/pilot')
          return {
            thread: { id: 'new' },
            messages: [{ id: 1, role: 'user', text: 'private text', files: [], time: 1000 }],
            settings: { model: 'astra', model_override: null, access: 'confirm', calls: 0, tokens: 0 },
            status: 'idle',
            tasks: [],
            error: '助手暂时不可用，请重试',
          }
        if (path === '/api/setup') {
          if (data.action === 'host_resources') return limits
          if (data.action === 'save_host_resources') {
            assert.equal(limits.revision, data.settings.revision)
            writes.push(data.settings)
            return (limits = { ...limits, ...data.settings, revision: 'rev' + writes.length })
          }
          if (data.action === 'state') return { ready: true, configured: true, components: {} }
        }
      },
    })
    try {
      await p.goto('http://tenon.test/?scene=home&lang=' + lang)
      await p.click('[data-pilot="manualFeedback"]')
      const title = p.locator('#feedbackPage .fbForm [name=title]')
      await title.waitFor()
      assert.equal(await title.inputValue(), '')
      assert.equal(await p.inputValue('.fbForm [name=detail]'), '')
      await title.fill('Draft')
      await p.click('#feedbackPage [data-fb-back]')
      await p.click('[data-pilot="manualFeedback"]')
      await title.waitFor()
      assert.equal(await title.inputValue(), 'Draft')
      await p.fill('.fbForm [name=detail]', 'Manually reviewed')
      const submit = p.locator('.fbForm [type=submit]')
      await submit.evaluate((button) => {
        button.click()
        button.click()
      })
      await p.waitForSelector('.fbForm [role=alert]:not(:empty)')
      assert.match(await p.innerText('.fbForm [role=alert]'), /草稿已保留|Your draft/)
      assert.equal(attempts.length, 1)
      assert.equal(await title.inputValue(), 'Draft')
      assert.equal(await p.inputValue('.fbForm [name=detail]'), 'Manually reviewed')
      assert.ok(attempts[0].request_id && !JSON.stringify(attempts).includes('private text'))
      if (process.env.SCREENSHOTS)
        await p.screenshot({ path: process.env.SCREENSHOTS + '/retry-' + lang + '.png' })
      await submit.click()
      await p.waitForSelector('.fbDetail h4:text-is("Draft")')
      assert.equal(attempts.length, 2)
      assert.deepEqual(attempts[1], attempts[0])
      assert.equal(await p.locator('.fbRow[data-issue="17"]').count(), 1)
      assert.ok(!requests.some(({ path }) => path.includes('/attachments')))
      console.log(
        lang,
        'manual draft, explicit submit, no auto-upload, double click, lost ACK and stable retry id passed',
      )
      await p.click('#feedbackPage [data-fb-back]')
      await p.click('#pilotToolbar [data-pilot=preferences]')
      await p.click('[data-tab=run]')
      await p.waitForSelector('.cnHostState:has-text("1/2")')
      const usage = p.locator('.cnHostState .cnUsage')
      assert.deepEqual(await usage.locator('b').allTextContents(), ['1/2', '2/4'])
      assert.deepEqual(await usage.locator('span').allTextContents(), [lang === 'en' ? '4 queued' : '排队 4'])
      assert.doesNotMatch(await p.innerText('.cnHost'), /·/)
      assert.equal(await p.locator('.cnHostState .metaLine > span').count(), 1)
      if (process.env.SCREENSHOTS)
        await p.screenshot({ path: process.env.SCREENSHOTS + '/limits-' + lang + '.png' })
      assert.equal(await p.inputValue('[data-host=lean]'), '0')
      await p.selectOption('[data-host=lean]', '1')
      await p.waitForFunction(() => !document.querySelector('[data-host=model]').disabled)
      await p.selectOption('[data-host=model]', '2')
      await p.waitForFunction(() => !document.querySelector('[data-host=model]').disabled)
      assert.deepEqual(writes, [
        { revision: 'initial', lean: 1, model: 4 },
        { revision: 'rev1', lean: 1, model: 2 },
      ])
      assert.equal(await p.locator('[data-host=model] option').count(), 16)
      assert.equal(await p.locator('[data-host=lean] option').count(), 9)
      assert.equal(await p.locator('[data-pref=max_agents] option').count(), 8)
      await p.selectOption('[data-host=model]', '16')
      await p.waitForFunction(() => !document.querySelector('[data-host=model]').disabled)
      assert.equal(await p.inputValue('[data-host=model]'), '16')
      assert.deepEqual(writes[2], { revision: 'rev2', lean: 1, model: 16 })
      assert.equal(await p.inputValue('[data-pref=lean_slots]'), '2')
      assert.equal(await p.inputValue('[data-pref=max_agents]'), '4')
      assert.ok(!requests.some(({ data }) => ['save_preferences', 'send', 'retry'].includes(data?.action)))
      limits = {
        ...limits,
        lean_limit: 0,
        model_limit: 0,
        reason: 'memory',
        preparing: 0,
        waiting: { lean: 0, model: 0 },
      }
      await p.waitForSelector(
        '.cnHostState:has-text("' + (lang === 'en' ? 'New work on hold' : '暂缓新任务') + '")',
      )
      assert.doesNotMatch(await p.innerText('.cnHostState'), /\/0/)
      assert.equal(await usage.locator('span').count(), 0)
      assert.match(await p.locator('.cnHostState .metaLine').innerText(), /Memory pressure|内存压力较高/)
      if (lang === 'en')
        await p.evaluate(() => {
          document.documentElement.dataset.theme = 'dark'
        })
      for (const width of [1050, 650, 375, 320]) {
        await p.setViewportSize({ width, height: 760 })
        assert.ok(await p.locator('.cnHost').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
        assert.ok(await usage.evaluateAll((rows) => rows.every((el) => el.scrollWidth <= el.clientWidth + 1)))
        if (process.env.SCREENSHOTS && width === 320)
          await p.screenshot({ path: process.env.SCREENSHOTS + '/pressure-' + lang + '.png' })
      }
      limits = { ...limits, reason: 'recovering', lean_limit: 1, model_limit: 1 }
      await p.selectOption('[data-host=lean]', '2')
      await p.waitForSelector('.cnHostState:has-text("1/1")')
      assert.match(await p.innerText('.cnHostState'), /恢复中|recovering/)
      assert.doesNotMatch(await p.innerText('.cnHostState'), /2\/1/)
      assert.match(await p.innerText('.cnHostState'), /上限 1|limit 1/)
      if (process.env.SCREENSHOTS)
        await p.screenshot({ path: process.env.SCREENSHOTS + '/recover-' + lang + '.png' })
      assert.deepEqual(errors, [])
      console.log(lang, 'manual report, draft, settings, pressure and narrow layout passed')
    } catch (e) {
      console.log(
        errors,
        requests.slice(-8).map((r) => [r.path, r.data?.action]),
      )
      console.log((await p.locator('body').innerText()).slice(0, 400))
      throw e
    } finally {
      await p.close()
    }
  }
} finally {
  await browser.close()
}
