// In-memory replies only. No project is created and no run is dispatched.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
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
      viewport: { width: zh ? 1120 : 320, height: 760 },
      reducedMotion: zh ? 'no-preference' : 'reduce',
    })
    const shot = async (name) => {
      if (process.env.SCREENSHOTS)
        await p.screenshot({
          animations: 'disabled',
          path: process.env.SCREENSHOTS + '/' + name + '-' + lang + '.png',
        })
    }
    const $ = (s) => p.locator(s)
    const messageText = zh ? '未发送的笔记。仅用基础 Lean。' : 'Unsent notes.'
    const environment = zh ? 'basic' : 'mathlib'
    const thread = { id: 'home1', run: '', title: 'Annotations' }
    const settings = { model: 'astra', model_override: null, access: 'confirm', calls: 0, tokens: 0 }
    const message = (id, text, files = []) => ({ id, text, files, role: 'user', time: 1747979060 + id })
    const other = { name: 'other.tex' }
    const chosen = { name: 'notes.tex' }
    const history = [
      message(1, 'Previous document', [other]),
      message(2, 'First version', [chosen]),
      message(3, 'New version', [chosen]),
    ]
    const card = {
      type: 'action',
      action: 'create',
      proposal: 'proposal1',
      revision: 1,
      run: '',
      estimate: { count: 0 },
      params: {
        files: [{ name: 'notes.tex', key: 'a'.repeat(64) }],
        title: zh ? '整理文献笔记' : 'Bibliography notes',
        problem: zh ? '请核对所选文档的版次。' : 'Check the edition of the selected document.',
        strategy: 'auto',
        system_env: environment,
        budget: { max_turns: 60 },
        mode: 'economy',
        max_agents: 4,
        lean_slots: 0,
        models: {},
        efforts: {},
      },
    }
    const proposal = { ...message(4, 'Draft'), role: 'pilot', card }
    const messages = [...history, proposal]
    const projects = [],
      confirmed = []
    const sample = {
      ...run,
      id: 'foreground',
      created: run.events[0].time,
      updated: run.events.at(-1).time,
      title: card.params.title,
      input: { kind: 'problem', text: 'Preview.' },
      event_count: run.events.length,
      interactive: true,
      manageable: true,
      actions: [],
      progress: { ready: [], blocked: [] },
      reference_scope: 'snapshot',
    }
    let opened = false
    let lost = true,
      backgrounds = 0
    const { errors, requests } = await homeFixture(p, {
      capabilities: { choices: ['astra'], connections: false },
      async api(path, data, route) {
        if (path === '/api/runs') return opened ? [sample] : []
        if (path === '/api/runs/foreground') return sample
        if (path.endsWith('/library')) return { blocks: [] }
        if (path === '/api/pilot') {
          if (data.run === 'foreground')
            return {
              thread: { ...thread, run: 'foreground' },
              messages: [],
              status: 'idle',
              settings,
              tasks: [],
              error: '',
            }
          if (data.action === 'commission_file') {
            assert.equal(data.thread, thread.id)
            assert.equal(data.name, chosen.name)
            return { ...chosen, content: 'edition-' + data.at }
          }
          if (data.action === 'confirm_draft') {
            confirmed.push(data)
            assert.equal(data.thread, thread.id)
            if (data.proposal === 'proposal2') {
              assert.equal(data.start, !zh)
              assert.ok(!data.background)
              opened = true
              return { id: 'foreground' }
            }
            assert.equal(data.start, false)
            assert.equal(data.background, true)
            Object.assign(card, { project: 'background', applied: true, background: true })
            await route.abort('failed')
            return false
          }
          return { thread, messages, status: 'idle', settings, tasks: [], error: '' }
        }
        if (path === '/api/presets')
          return {
            systems: [
              { id: 'mathlib', name: 'Mathlib', default: true, system: true, ready: true },
              { id: 'basic', name: 'Basic Lean', default: false, system: true, ready: true },
            ],
            presets: [],
            current: null,
            dependencies: [],
            internal: [],
            extra: [],
          }
        if (path === '/api/references' && data?.action === 'attached')
          return { added: data.items.map(() => false) }
        if (path === '/api/projects') {
          assert.equal(data.system_env, environment)
          projects.push(data)
          if (lost) {
            lost = false
            await route.abort('failed')
            return false
          }
          return { id: 'paused' + ++backgrounds }
        }
      },
    })
    p.on('pageerror', (e) => console.log(e.message))
    await p.goto('https://tenon.test/?scene=home&lang=' + lang)
    const homeURL = p.url()
    await $('.commissionCard').waitFor()
    await $('#ownerText').fill(messageText)
    await p.keyboard.press('Control+Shift+o')
    await $('#createProject[open]').waitFor()
    assert.equal(await $('#commissionText').inputValue(), messageText)
    assert.equal(await $('#attached .intakeFile').count(), 0)
    const submit = $('#createSubmit')
    const arrow = $('#intake .creationArrow')
    const menu = $('.attachmentMenu:popover-open')
    assert.equal(await submit.innerText(), zh ? '创建并进入项目' : 'Create and open project')
    await $('#addDocument').click()
    await menu.locator('button').last().click()
    assert.equal(await menu.locator('button').count(), 3)
    await menu.getByText(/#2$/).click()
    await $('#attached .intakeFile').waitFor()
    assert.equal(await $('#attached .intakeFile').count(), 1)
    await $('#projectTitle').fill('First item')
    await arrow.click()
    await shot('manual-menu')
    await menu.locator('button').first().click()
    await $('#intakeError:not(:empty)').waitFor()
    assert.equal(
      projects.length,
      1,
      (await $('#intakeError').innerText()) + ' ' + JSON.stringify(requests.map((r) => r.path)),
    )
    await arrow.click()
    await menu
      .locator('button')
      .first()
      .evaluate((el) => {
        el.click()
        el.click()
      })
    await $('#createProject[open]').waitFor({ state: 'detached' })
    assert.equal(p.url(), homeURL)
    assert.equal(await $('#ownerText').inputValue(), messageText)
    assert.equal(projects.length, 2)
    const [one, two] = projects
    assert.deepEqual(one, two)
    assert.equal(one.thread, undefined)
    assert.equal(one.start, undefined)
    assert.deepEqual(one.files, [{ name: 'notes.tex', content: 'edition-2' }])
    assert.deepEqual(one.selection, [
      { name: 'notes.tex', digest: createHash('sha256').update('edition-2').digest('hex'), origin: '' },
    ])
    assert.equal(await $('#ownerDecisions [data-pilot=draftVisit]').count(), 1)
    await p.setInputFiles('#ownerFiles', {
      name: 'current.tex',
      mimeType: 'text/plain',
      buffer: Buffer.from('current version'),
    })
    await $('#ownerClips [data-clip=files]').waitFor()
    await $('#pick').click()
    await $('#newProject').click()
    await $('#createProject[open]').waitFor()
    assert.equal(await $('#attached .intakeFile').count(), 1)
    assert.match(await $('#attached').innerText(), /current\.tex/)
    await $('#projectTitle').fill('Second item')
    await arrow.click()
    await menu.locator('button').first().click()
    await $('#sheet').waitFor({ state: 'hidden' })
    assert.equal(projects.length, 3)
    assert.notEqual(projects[2].request_id, one.request_id)
    assert.deepEqual(projects[2].files, [{ name: 'current.tex', content: 'current version' }])
    assert.equal(await $('#ownerDecisions [data-pilot=draftVisit]').count(), 2)
    assert.equal(await $('#ownerClips [data-clip=files]').count(), 1)
    const button = $('.commissionCard [data-pilot=draftConfirm]')
    await button.scrollIntoViewIfNeeded()
    const top = await $('#ownerList').evaluate((el) => el.scrollTop)
    await $('.commissionCard .creationArrow').click()
    assert.equal(await menu.locator('button').count(), 2)
    await shot('confirm-menu')
    await menu.locator('button').first().click()
    await $('.commissionCard [data-pilot=draftVisit]').waitFor()
    assert.equal(confirmed.length, 1)
    assert.equal(confirmed[0].proposal, 'proposal1')
    assert.ok(requests.find((r) => r.data?.confirmation === 'proposal1'))
    assert.equal(await $('#ownerList').evaluate((el) => el.scrollTop), top)
    assert.equal(p.url(), homeURL)
    assert.equal(await $('#ownerText').inputValue(), messageText)
    assert.equal(
      requests.filter((r) => r.data?.action === 'files' || r.data?.action === 'bind' || r.data?.start).length,
      0,
    )
    await shot('receipt')
    assert.equal(await $('#ownerError').innerText(), '')
    await p.setViewportSize({ width: 320, height: 755 })
    await p.keyboard.press('Control+Shift+o')
    await $('#createProject[open]').waitFor()
    await arrow.click()
    await p.keyboard.press('Escape')
    await menu.waitFor({ state: 'hidden' })
    assert.equal(await $('#createProject[open]').count(), 1)
    for (const selector of ['#clearCreate', '#createSubmit', '#intake .creationArrow']) {
      const box = await $(selector).boundingBox()
      assert.ok(
        box.height >= 39 && box.width >= 38 && box.x >= 0 && box.x + box.width <= 320,
        JSON.stringify(box),
      )
    }
    for (const id of [2, 3]) {
      await $('#addDocument').click()
      await menu.locator('button').last().click()
      await menu.getByText(new RegExp('#' + id + '$')).click()
      await $('#attached .intakeFile')
        .nth(id - 1)
        .waitFor()
    }
    assert.match(await $('#attached').innerText(), /notes \(2\)\.tex/)
    await shot('manual-compact')
    await $('#closeCreate').click()
    Object.assign(card, { proposal: 'proposal2', applied: false, background: false, project: null })
    await p.reload()
    await button.waitFor()
    if (zh) await button.click()
    else {
      await $('.commissionCard .creationArrow').click()
      await p.keyboard.press('ArrowDown')
      await p.keyboard.press('Enter')
    }
    await p.waitForURL((url) => url.searchParams.get('run') === 'foreground')
    assert.equal(confirmed.length, 2)
    assert.equal(
      requests.filter((r) => r.data?.action === 'confirm_draft' && r.data.start === true).length,
      zh ? 0 : 1,
    )
    assert.deepEqual(errors, [])
    console.log(
      lang,
      'empty selection, exact message edition, current files only, two manual receipts, double submission, both ACK recovery paths, background chat, same-name versions, 320px controls and explicit start rules passed',
    )
    await p.close()
  }
} finally {
  await browser.close()
}
