// The full browser bundle runs against a synthetic transcript. No external URL is requested.
import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { homeFixture } from './home_fixture.mjs'
import { run } from './monitor_timeline.mjs'
const browser = process.env.TEST_WEBKIT
  ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH })
  : await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })

try {
  for (const lang of ['zh-CN', 'en']) {
    const zh = lang === 'zh-CN'
    const p = await browser.newPage({
      viewport: { width: zh ? 1190 : 320, height: 842 },
      colorScheme: zh ? 'light' : 'dark',
      reducedMotion: zh ? 'no-preference' : 'reduce',
    })
    const $ = (s) => p.locator(s)
    const rows = $('.paperResult')
    const shot = async (label) => {
      if (process.env.SCREENSHOTS)
        await p.screenshot({
          path: process.env.SCREENSHOTS + '/' + label + '-' + lang + '.png',
          animations: 'disabled',
        })
    }
    const titles = zh
      ? [
          '多尺度图表的阅读顺序',
          '分组数据的两种图形表示',
          '图形注释与图例的位置',
          '面向小屏幕的折线图',
          '误差区间与样本量',
          '柱形图中的基线选择',
          '时间序列的尺度与标签',
          '比较两个独立样本',
          '视觉编码与标注密度',
          '如何解释分组样本中的误差带',
        ]
      : [
          'Reading charts at multiple scales',
          'Visual encodings of grouped observations',
          'Chart annotations and legends',
          'Small-screen line plots',
          'Interval estimates and sample size',
          'Baselines in bar charts',
          'Scales and labels for time series',
          'Two independent samples',
          'Annotation density',
          'Understanding error bands in grouped observations',
        ]
    const matches = titles.map((title, i) => {
      const arxiv = '2601.' + String(i + 1).padStart(5, '0') + 'v2'
      return {
        arxiv,
        title,
        authors: ['M. Lin', 'E. Chen'],
        url: 'https://arxiv.org/abs/' + arxiv,
        summary:
          (zh
            ? '本文比较相同数据在不同尺寸的图表中的呈现，分析分组、坐标尺度与误差标注对阅读的影响。'
            : 'We compare grouped charts with different scales and interval annotations.') +
          ' ' +
          (i + 1),
        citation: i + 1,
      }
    })
    const card = {
      type: 'research',
      sources: matches.map(({ url, title }) => ({ url, title })),
      paper_results: [{ location: 'arxiv', results: matches }],
      papers: [],
    }
    const last = matches.at(-1)
    const messages = [
      {
        role: 'user',
        id: 1,
        time: 1733419942,
        files: [],
        text: zh ? '有哪些关于数据图表标注的资料？' : 'Find papers on chart annotations.',
      },
      {
        role: 'pilot',
        id: 2,
        time: 1733419943,
        files: [],
        text: zh ? '可先比较图例的位置 [3] 和误差带的标注 [10]。' : 'See legends [3] and error bands [10].',
        card,
      },
    ]
    const sample = {
      ...run,
      id: 'sample',
      created: run.events[0].time,
      updated: run.events.at(-1).time,
      title: 'Reading',
      input: { kind: 'problem', text: 'Look at labels.' },
      interactive: true,
      manageable: true,
      actions: [],
      event_count: run.events.length,
      progress: { blocked: [], ready: [] },
      reference_scope: 'snapshot',
    }
    let attempted = 0,
      release,
      readonly = false
    const { errors, requests } = await homeFixture(p, {
      capabilities: { connections: false, references: true },
      async api(path, data, route) {
        if (path === '/api/runs') return [sample]
        if (path === '/api/runs/sample') return sample
        if (path.endsWith('/library')) return { blocks: [] }
        if (path === '/api/references' && data.action === 'attached')
          return { added: data.items.map(() => false) }
        if (path === '/api/references' && data.action === 'list') return { items: [] }
        if (path === '/api/references' && data.action === 'detail') {
          await route.fulfill({ status: 404, json: { error: 'Removed' } })
          return false
        }
        if (path !== '/api/pilot') return
        if (data.action === 'fetch_candidate') {
          assert.deepEqual(data, { action: 'fetch_candidate', thread: 'home', run: '', at: 2, citation: 10 })
          if (++attempted === 1) {
            await route.fulfill({ status: 429, json: { error: 'Retry later' } })
            return false
          }
          await new Promise((resolve) => (release = resolve))
          const files = [{ format: 'tex', key: 'b'.repeat(64), edition: 'c'.repeat(64), name: 'notes.tex' }]
          card.papers = [{ ...last, files }]
          messages[1].files = files.map(({ name }) => ({ name }))
          return { papers: card.papers, files: messages[1].files }
        }
        if (data.action === 'preview_file')
          return { name: 'notes.tex', content: 'Only the selected edition.' }
        const local = data.run === 'sample'
        const localCard = {
          type: 'research',
          paper_results: [
            {
              location: 'project',
              results: matches.map(({ title, authors, summary, arxiv }, i) => ({
                id: 'doc' + (i + 1),
                title,
                authors,
                summary,
                arxiv,
              })),
            },
          ],
        }
        return {
          thread: { id: local ? 'project' : 'home', run: data.run },
          messages: local
            ? [messages[0], { ...messages[1], card: localCard, text: 'Local copies' }]
            : messages,
          settings: { model: 'astra', access: readonly ? 'read' : 'confirm', calls: 0, tokens: 0 },
          status: 'idle',
          tasks: [],
          error: '',
        }
      },
    })
    const check = async (n) => {
      await rows.nth(n - 1).waitFor()
      assert.equal(await rows.count(), n)
      assert.deepEqual(
        await rows.locator('.paperNumber').allTextContents(),
        Array.from({ length: n }, (_, i) => String(i + 1)),
      )
      assert.equal(
        await $('.paperResult,.paperResults,#ownerList').evaluateAll((all) =>
          all.every((e) => e.scrollWidth <= e.clientWidth + 1),
        ),
        true,
      )
      assert.equal(await $('.paperResults .webSources').count(), 0)
    }
    await p.goto('https://tenon.test/?scene=home&lang=' + lang)
    await check(10)
    assert.equal(await $('.webSources').count(), 0)
    assert.equal(await rows.locator('[data-pilot=getPaper]').count(), 10)
    assert.equal(await $('.webRef').last().getAttribute('href'), last.url)
    assert.equal(await rows.last().locator('a').getAttribute('href'), last.url)
    assert.equal(await rows.last().locator('a').getAttribute('target'), '_blank')
    assert.equal(
      await rows
        .first()
        .evaluate(
          (el) =>
            el.getBoundingClientRect().top >=
            document.getElementById('ownerList').getBoundingClientRect().top,
        ),
      true,
    )
    // Click an already visible disclosure without the automation driver's
    // implicit scroll-to-center during the opening transition.
    const initial = await $('#ownerList').evaluate((el) => el.scrollTop)
    const box = await rows.nth(2).locator('summary').boundingBox()
    await p.mouse.click(box.x + box.width / 2, box.y + 7)
    await rows.nth(2).locator('details[open]').waitFor()
    await p.mouse.move(0, 0)
    assert.equal(await $('#ownerList').evaluate((el) => el.scrollTop), initial)
    await shot('candidates')
    await rows.last().locator('summary').click()
    assert.equal(await rows.last().locator('p').innerText(), last.summary)
    assert.equal(
      await rows
        .last()
        .locator('summary > svg')
        .evaluate((el) => getComputedStyle(el).transitionDuration),
      zh ? '0.14s' : '0s',
    )
    assert.equal(attempted, 0)
    await $('#ownerText').fill('Unsent note')
    const target = rows.last().locator('[data-pilot=getPaper]')
    await target.click()
    await p.waitForFunction(() => document.querySelector('#ownerError').innerText.includes('Retry'))
    assert.equal(await target.isEnabled(), true)
    await target.evaluate((button) => {
      button.click()
      button.click()
    })
    for (let i = 0; !release && i < 60; i++) await p.waitForTimeout(20)
    assert.equal(attempted, 2)
    assert.ok(release)
    assert.ok(await target.isDisabled())
    release()
    const chosen = rows.last().locator('[data-pilot=paperRead]')
    await chosen.waitFor()
    assert.equal(await $('.researchPaper').count(), 1)
    assert.equal(await $('.paperResult details[open]').count(), 2)
    assert.equal(await $('#ownerText').inputValue(), 'Unsent note')
    assert.equal(await rows.locator('[data-pilot=getPaper]').count(), 9)
    await check(10)
    await rows.last().scrollIntoViewIfNeeded()
    await shot('selected')
    await chosen.click()
    await $('#pilotModal[open] .pdfText').waitFor()
    assert.equal(await $('#pilotModal .pdfText').innerText(), 'Only the selected edition.')
    await p.keyboard.press('Escape')
    await p.reload()
    await chosen.waitFor()
    assert.equal(await $('.researchPaper').count(), 1)
    assert.equal(attempted, 2)
    readonly = true
    await p.reload()
    await check(10)
    assert.equal(await $('[data-pilot=getPaper]').count(), 0)
    assert.equal(await rows.locator('a').count(), 10)
    readonly = false
    await p.goto('https://tenon.test/?lang=' + lang + '&run=sample&scene=source')
    await $('#ownerChat').click()
    await check(10)
    assert.equal(await rows.locator('[data-pilot=getPaper], a').count(), 0)
    await rows.last().locator('[data-pilot=localPaper]').click()
    for (
      let i = 0;
      i < 50 && !requests.some((r) => r.path === '/api/references' && r.data?.id === 'doc10');
      i++
    )
      await p.waitForTimeout(20)
    assert.ok(
      requests.some((r) => r.path === '/api/references' && r.data?.run === 'sample' && r.data.id === 'doc10'),
    )
    assert.equal(
      requests.filter(
        (r) => r.data?.action === 'attach' || r.data?.action === 'send' || r.path === '/api/projects',
      ).length,
      0,
    )
    assert.deepEqual(errors, [])
    console.log(
      lang,
      'ten results, links, independent abstracts, explicit tenth, retry, double-click, reload, read-only and project-local action passed',
    )
    await p.close()
  }
} finally {
  await browser.close()
}
