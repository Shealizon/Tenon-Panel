import { revisionReview } from './revision_review.mjs'
import { chinesePage } from './locale.mjs'
// Hit the original coordinates with the mouse; locator.click would follow a moving control.
// Uses the real front-end and local fixtures. No project or model connections.
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { run } from './monitor_timeline.mjs'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
const sample = {
  ...run,
  id: 'demo',
  created: run.events[0].time,
  manageable: true,
  state: 'completed',
  input: { kind: 'problem', text: '证明自然数加法结合律。', files: ['例子.tex'] },
  goals: { ...run.goals, root: { ...run.goals.root, via: '由归纳法得出自然数加法结合律。'.repeat(30) } },
  scope: {
    ...run.scope,
    assumptions: 'n 为自然数',
    items: [{ goal: 'root', statement: '证明自然数加法结合律。'.repeat(26) }],
  },
  environments: [{ name: 'Mathlib', version: '4.35.0', dependencies: ['mathlib', 'aesop'] }],
}
const project = {
  title: '自然数加法',
  state: 'completed',
  id: sample.id,
  created: sample.created,
  goal: 'root',
}
const issues = []
const url = 'http://tenon.test/'
let waitForSummary
async function routes(r) {
  const path = new URL(r.request().url()).pathname
  const json = (data) => r.fulfill({ json: data })
  if (path === '/api/capabilities') return json({ interactive: true, workspace: true, choices: ['astra'] })
  if (path === '/api/runs') return json([project])
  if (path === '/api/runs/demo') return json(sample)
  if (path === '/api/presets')
    return json({
      systems: [{ id: 'mathlib', name: 'Mathlib', default: true }],
      presets: [],
      current: null,
      dependencies: [],
      internal: [],
      extra: [],
    })
  if (path === '/api/references') {
    const body = r.request().postDataJSON()
    if (body.run === '@library') {
      const items = ['odd', 'even'].map((id) => ({
        id,
        edition: id + '-edition',
        title: '笔记 ' + id,
        authors: ['Lee'],
        files: [{ name: id + '.txt', digest: id, fmt: 'txt', size: 12 }],
      }))
      if (body.action === 'attachment') {
        assert.equal(body.id, body.digest)
        assert.equal(body.edition, body.id + '-edition')
        return json({ name: body.name, content: '附加 ' + body.id })
      }
      return json({ items })
    }
    return json({ items: [] })
  }
  if (path === '/api/pilot') return json({ thread: { id: 'new' }, messages: [], status: 'idle', tasks: [] })
  if (path === '/api/revisions') {
    if (r.request().postDataJSON().action === 'revise')
      return r.fulfill({ status: 409, json: { error: '请检查目标，保存未完成' } })
    return json({
      items: ['a', 'b', 'c'].map((goal) => ({ goal, statement: '辅助目标 ' + goal })),
      history: [],
      can_edit: true,
      version: 1,
      problem: sample.input.text,
    })
  }
  if (path === '/api/projects/template')
    return json({ files: [{ name: '例子.tex', content: 'a\n'.repeat(200) + 'b' }] })
  if (path === '/api/projects/export') {
    const { kind, id } = r.request().postDataJSON()
    assert.equal(id, sample.id)
    if (kind !== 'readable') assert.deepEqual(r.request().postDataJSON().citations, ['b'])
    if (kind === 'full-stats')
      return r.fulfill({ status: 400, json: { error: '未找到 XeLaTeX，可先导出 TeX 源码' } })
    if (kind === 'bundle')
      return r.fulfill({
        contentType: 'application/zip',
        headers: { 'Content-Disposition': 'attachment; filename="demo-bundle.zip"' },
        body: 'test archive',
      })
    assert.equal(kind, 'readable')
    return r.fulfill({ status: 400, json: { error: '核验未通过' } })
  }
  if (path === '/api/projects/summary') {
    await waitForSummary
    return json({
      ...project,
      can_export: true,
      delivery_fingerprint: 'same-delivery',
      citations: ['a', 'b'].map((goal, i) => ({
        goal,
        claim_label: i === 1 ? 'T03 Critical Free' : undefined,
        token: goal,
        title: '笔记',
        source: 'TXT',
        start: i + 1,
        end: i + 1,
      })),
    })
  }
  if (path.startsWith('/api/')) return json({ blocks: [] })
  const file = path === '/' ? 'index.html' : path.slice(1)
  if (!/^[\w./-]+$/.test(file) || file.includes('..')) return r.abort()
  const type = {
    html: 'text/html',
    js: 'text/javascript',
    css: 'text/css',
    svg: 'image/svg+xml',
    woff2: 'font/woff2',
  }
  try {
    return r.fulfill({
      contentType: type[file.split('.').at(-1)],
      body: readFileSync(new URL('../tenon_panel/web/' + file, import.meta.url)),
    })
  } catch {
    return r.fulfill({ status: 404, body: '' })
  }
}
try {
  for (const [width, height] of [
    [1440, 900],
    [375, 667],
  ]) {
    const p = await chinesePage(browser, {
      viewport: { width, height },
      reducedMotion: width > 500 ? 'no-preference' : 'reduce',
    })
    p.setDefaultTimeout(4500)
    p.on('pageerror', (e) => issues.push(e.message))
    await p.route('**/*', routes)
    let max = 0,
      checks = 0
    const shot = async (name) => {
      if (process.env.SCREENSHOTS)
        await p.screenshot({ path: process.env.SCREENSHOTS + '/stability-' + width + '-' + name + '.png' })
    }
    const pin = async (selector) => {
      const el = p.locator(selector).first()
      await el.waitFor()
      // Let the intentional entrance transition finish before testing clicks.
      await el.evaluate((e) =>
        Promise.allSettled(
          document
            .getAnimations()
            .filter(
              (a) => a.effect.target?.contains(e) && Number.isFinite(a.effect.getComputedTiming().endTime),
            )
            .map((a) => a.finished),
        ),
      )
      const before = await el.boundingBox()
      const x = before.x + before.width / 2,
        y = before.y + before.height / 2
      async function same() {
        await p.evaluate(
          () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
        )
        const after = await el.boundingBox()
        const diff = Math.max(
          Math.abs(after.x + after.width / 2 - x),
          Math.abs(after.y + after.height / 2 - y),
        )
        assert.ok(diff <= 1, selector + ' moved ' + diff + 'px at ' + width)
        max = Math.max(diff, max)
        checks++
      }
      return {
        same,
        click: async () => {
          assert.ok(
            await el.evaluate((e, [x, y]) => e.contains(document.elementFromPoint(x, y)), [x, y]),
            selector + ' not reachable',
          )
          await p.mouse.click(x, y)
          await same()
        },
      }
    }
    const twice = async (selector) => {
      const pos = await pin(selector)
      await pos.click()
      await pos.click()
    }
    const exit = () => p.keyboard.press('Escape')
    const paper = { name: 'example.tex', mimeType: 'text/plain', buffer: Buffer.from('示例') }
    await p.goto(url)
    await p.waitForSelector('#ownerText:enabled')
    const snippets = await p.evaluate(async () => {
      const { searchSnippet } = await import('/search.js')
      const render = searchSnippet('a = β² / (2s²)', (s) => s.replaceAll('<', '&lt;'))
      return [
        render('Gamma a = β² / (3s²)' + '内容'.repeat(80) + ' a = β² / (2s²) <img>'),
        searchSnippet('Gamma tail', (s) => s)('Gamma 早期' + '说明'.repeat(90) + 'Gamma tail 证明'),
      ]
    })
    assert.match(snippets[0], /<mark>a = β² \/ \(2s²\)<\/mark> &lt;img>/)
    assert.doesNotMatch(snippets[0], /Gamma|3s²/)
    assert.match(snippets[1], /<mark>Gamma<\/mark> <mark>tail<\/mark>/)
    const fromShelf = async (button, result) => {
      await p.click(button)
      await p.click('.attachmentMenu button:last-child')
      await p.fill('#paperPicker input[type=search]', 'Lee even')
      await p.waitForSelector('#paperPicker .folderFiles label:visible')
      assert.equal(await p.locator('#paperPicker .folderFiles label:visible').count(), 1)
      await p.check('#paperPicker label:visible input[type=checkbox]')
      await p.fill('#paperPicker input[type=search]', 'odd')
      await p.check('#paperPicker label:visible input[type=checkbox]')
      await p.click('#paperPicker .primary')
      await p.waitForSelector(result + ':has-text("even.txt")')
      await p.waitForSelector(result + ':has-text("odd.txt")')
    }
    await fromShelf('#ownerAttach', '#ownerClips b')
    for (const name of ['odd', 'even'])
      await p.click('#ownerClips span:has-text("' + name + '.txt") [data-clip=files]')
    await p.setInputFiles(
      '#ownerFiles',
      Array.from({ length: 7 }, (_, i) => ({ ...paper, name: 'file' + i + '.tex' })),
    )
    await p.click('#ownerAttach[data-count="7/8"]')
    await p.click('.attachmentMenu button:last-child')
    await p.locator('#paperPicker .paperChoice input:enabled').first().check()
    assert.equal(await p.locator('#paperPicker .paperChoice input:enabled:not(:checked)').count(), 0)
    await p.click('#paperPicker .primary')
    await p.waitForSelector('#ownerAttach:disabled[data-count="8/8"]')
    for (let i = 0; i < 8; i++) await p.locator('#ownerClips [data-clip=files]').first().click()
    await p.waitForSelector('#ownerAttach:enabled:not([data-count])')
    const attach = await pin('#ownerAttach')
    await p.setInputFiles('#ownerFiles', paper)
    await p.waitForSelector('#ownerClips b')
    await attach.same()
    await p.click('#ownerClips [data-clip=files]')
    await attach.same()
    await p.click('#pick')
    await p.click('#newProject')
    await p.waitForSelector('#createProject[open]')
    await shot('new')
    const submit = await pin('#createSubmit')
    if (width === 1440) {
      const task = [
        '证明自然数加法恒等式 $n+0=n$。',
        '适用于任意自然数，不增加其他假设。',
        '保留现有形式声明，以下是一个候选草稿。',
        '请核验此草稿，并说明证明思路。',
        '```lean',
        'theorem add_zero_example (n : Nat) : n + 0 = n := by',
        '  induction n with',
        '  | zero => rfl',
        '  | succ n ih => rfl',
        '```',
      ].join('\n')
      await p.fill('#commissionText', task)
      const preview = await pin('#toggleDraft')
      const editBox = await p.locator('#commissionText').boundingBox()
      await preview.click()
      await submit.same()
      await p.waitForSelector('#draftPreview pre')
      const box = await p.locator('#draftPreview').evaluate((node) => {
        const pre = node.querySelector('pre')
        const tools = document.querySelector('#intake .composeTools')
        return {
          height: node.clientHeight,
          scroll: node.scrollHeight,
          codeBottom: pre.getBoundingClientRect().bottom,
          toolsTop: tools.getBoundingClientRect().top,
          codeScroll: pre.scrollHeight - pre.clientHeight,
        }
      })
      console.log('Draft preview', editBox.height, box)
      assert.ok(Math.abs(editBox.height - box.height) <= 1)
      assert.ok(box.scroll <= box.height + 1 && box.codeScroll <= 1)
      assert.ok(box.codeBottom <= box.toolsTop)
      await preview.click()
      await submit.same()
      await p.fill('#commissionText', '')
    }
    await twice('#moreConfig')
    await twice('#addEnv')
    await fromShelf('#addDocument', '#attached b')
    await p.click('#attached [data-remove="1"]')
    await p.click('#attached [data-remove="0"]')
    const upload = await pin('#addDocument')
    await p.setInputFiles('#documents', paper)
    await p.waitForSelector('#attached .intakeFile')
    await upload.same()
    await submit.same()
    await p.setInputFiles('#documents', { ...paper, name: 'empty.tex', buffer: Buffer.alloc(0) })
    await p.waitForSelector('#intakeError:not(:empty)')
    await submit.same()
    await shot('with-file')
    await exit()
    await p.goto(url + '?run=demo&scene=source')
    await twice('.environment summary')
    await p.click('[data-project=preview]')
    const turn = await pin('.pmPage button:last-child')
    await turn.click()
    assert.match(await p.textContent('.pmPage'), /201/)
    await exit()
    await p.click('[data-action=revise]')
    const save = await pin('[data-rv=save]')
    await twice('#revisionSheet summary')
    await p.fill('#revisionSheet textarea', '补充说明')
    await p.click('[data-rv=save]')
    await p.waitForSelector('#revisionSheet .spaceError:not(:empty)')
    await save.same()
    await shot('revision')
    await exit()
    await p.click('#revisionSheet [data-rv=discard]')
    const stage = async (name) => {
      if (width > 820) return p.click('nav [data-page=' + name + ']')
      await p.click('#nav .tnChoice')
      const i = await p
        .locator('#nav select')
        .evaluate((el, name) => Array.from(el.options).findIndex((o) => o.value === name), name)
      await p.locator('#tnList [role=option]').nth(i).click()
    }
    await stage('goals')
    await twice('.pmStatement summary')
    await stage('tree')
    await p.click('[data-px=mode][data-k=outline]')
    await twice('.otRoot .otToggle')
    await stage('result')
    let release
    waitForSummary = new Promise((r) => {
      release = r
    })
    await p.click('[data-project=export]')
    const close = await pin('.pmHead button')
    release()
    await p.waitForSelector('.pmDownloads')
    await close.same()
    await twice('.pmDownloads summary')
    await shot('export')
    await p.click('[data-project=readable]')
    await p.waitForSelector('.pmError:not(:empty)')
    assert.match(await p.textContent('.pmError'), /核验未通过/)
    assert.equal(await p.isEnabled('[data-project=readable]'), true)
    await close.same()
    assert.equal(await p.isChecked('#includeCitations'), false)
    await p.check('#includeCitations')
    assert.match(await p.textContent('#reportCitations'), /T03 Critical Free/)
    assert.match(await p.textContent('.pmError'), /核验未通过/)
    await p.uncheck('#reportCitations [value=a]')
    await p.uncheck('#reportCitations [value=b]')
    await p.locator('.pmDownloads summary').click()
    const box = () => p.locator('#projectDialog').boundingBox()
    const initial = await box()
    await p.click('[data-project=tex]')
    await p.waitForSelector('.pmError:has-text("请选择资料")')
    assert.deepEqual(await box(), initial)
    await p.check('#reportCitations [value=b]')
    assert.equal(await p.textContent('.pmError'), '')
    await p.uncheck('#reportCitations [value=b]')
    await p.click('[data-project=tex]')
    await p.waitForSelector('.pmError:has-text("请选择资料")')
    await p.uncheck('#includeCitations')
    assert.equal(await p.textContent('.pmError'), '')
    await p.check('#includeCitations')
    await p.check('#reportCitations [value=b]')
    await p.check('#includeStatistics')
    await p.click('[data-project=full]')
    await p.waitForSelector('.pmError:has-text("XeLaTeX")')
    assert.ok(await p.isVisible('[data-project=tex]'))
    assert.ok(await p.isVisible('[data-project=bundle]'))
    assert.ok(await p.isChecked('#includeStatistics'))
    const file = p.waitForEvent('download')
    await p.click('[data-project=bundle]')
    assert.equal((await file).suggestedFilename(), 'demo-bundle.zip')
    await p.waitForSelector('.pmDownloads', { state: 'hidden' })
    await p.click('[data-project=export]')
    await p.waitForSelector('.pmDownloads')
    assert.equal(await p.isChecked('#includeCitations'), false)
    await p.check('#includeCitations')
    assert.deepEqual(
      await p.locator('#reportCitations input:checked').evaluateAll((items) => items.map((e) => e.value)),
      ['b'],
    )
    await exit()
    await p.click('[data-ps=save]')
    const prepare = await pin('[data-ps=prepare]')
    const mode = await pin('#savePreset [name=arrange][value=direct]')
    await mode.click()
    await prepare.same()
    await shot('preset')
    await exit()
    await p.goto(url + '?panel=presets')
    await p.click('[data-ps=import]')
    const uploadPreset = await pin('#psDoImport')
    const name = await pin('#psImportName')
    await p.click('#savePreset [data-kind=file]')
    await name.same()
    await uploadPreset.click()
    await p.waitForSelector('#savePreset .spaceError:not(:empty)')
    await p.setInputFiles('#psLocal', { ...paper, name: '长文件名'.repeat(15) + '.lean' })
    await p.waitForSelector('#savePreset .spaceError:empty', { state: 'attached' })
    await name.same()
    await shot('import')
    await p.click('#savePreset [data-kind=github]')
    await name.same()
    await uploadPreset.same()
    await exit()
    await revisionReview(p, url, sample, pin, shot)
    assert.deepEqual(issues, [])
    console.log(width + '×' + height + ' — ' + checks + ' fixed-point checks, maximum movement ' + max + 'px')
    await p.close()
  }
} finally {
  await browser.close()
}
