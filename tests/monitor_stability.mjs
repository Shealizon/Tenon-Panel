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
    assert.equal(r.request().postDataJSON().kind, 'readable')
    return r.fulfill({ status: 400, json: { error: '核验未通过' } })
  }
  if (path === '/api/projects/summary') {
    await waitForSummary
    return json({ ...project, can_export: true })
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
    await twice('#moreConfig')
    await twice('#addEnv')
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
    await p.click('nav [data-page=goals]')
    await twice('.pmStatement summary')
    await p.click('nav [data-page=tree]')
    await p.click('[data-px=mode][data-k=outline]')
    await twice('.otRoot .otToggle')
    await p.click('nav [data-page=result]')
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
