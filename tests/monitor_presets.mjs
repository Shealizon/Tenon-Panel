import { chinesePage } from './locale.mjs'
// Offline browser exercise. Never contacts a model, writes a project or launches Lean.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
import { run } from './monitor_timeline.mjs'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
const created = run.events[0].time
const project = {
  id: '20261214-001122-0123456789',
  title: '加法结合律',
  created,
  goal: 'root',
  state: 'completed',
  manageable: true,
}
const latest = {
  id: '0123456789abcdef01234567',
  name: '代数引理',
  version: 2,
  summary: '结合律与单位元',
  count: 2,
}
const pinned = { ...latest, version: 1 }
const added = { id: '0123456789abcdef01234568', name: '自然数基础', version: 1 }
const core = 'Main.TenonCore203cb4bcf1b810a0403b2d3e'
const blocks = [
  {
    name: 'Main.lemma',
    kind: 'theorem',
    public: true,
    statement: '对所有 $n$ 成立',
    refs: [core],
    code: 'theorem Main.lemma : True := trivial',
    label: '加法结合律',
    file: 'main/Main/Lemma.lean',
    line: 5,
  },
  {
    name: core,
    kind: 'theorem',
    public: false,
    refs: [],
    code: 'theorem ' + core + ' : True := trivial',
    label: '加法结合律 · 条件证明',
    file: 'main/Main/' + core.slice(5) + '.lean',
    line: 1,
  },
]
const info = {
  selected: ['root', 'a', 'b'],
  dependencies: [],
  internal: [core],
  extra: [],
  labels: { [core]: blocks[1].label },
}
const files = blocks
  .map((b) => ({ path: b.file, label: b.label }))
  .concat({ path: 'main/lakefile.toml', label: 'Lake 工程配置' })
const source = [
  'import Mathlib',
  '',
  '-- <img src="x">',
  '',
  blocks[0].code,
  '',
  'example : True := trivial',
  '',
].join('\n')
const errors = [],
  calls = []
let finishInstall
const shelf = [latest]
const systems = [
  { id: 'mathlib', name: 'Mathlib', ready: false, system: true, default: true, version: '4.35.0' },
  { id: 'basic', name: '基础 Lean', ready: true, system: true, version: '4.35.0' },
]
try {
  const p = await chinesePage(browser, { viewport: { width: 1260, height: 840 } })
  p.setDefaultTimeout(4300)
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  const shot = async (name) => {
    if (process.env.SCREENSHOTS)
      await p.screenshot({
        path: process.env.SCREENSHOTS + '/presets-' + name + '.png',
        animations: 'disabled',
      })
  }
  await p.route('**/*', (route) => {
    const path = new URL(route.request().url()).pathname
    const json = (data) => route.fulfill({ json: data })
    if (path === '/api/capabilities') return json({ interactive: true, workspace: true })
    if (path === '/api/runs') return json([project])
    if (path === '/api/runs/' + project.id) return json({ ...run, ...project })
    // Keep this test scoped to the shelf. The workspace tests run a real Pilot.
    if (path === '/pilot.js')
      return route.fulfill({
        contentType: 'text/javascript',
        body: `
      export function installPilot({view,studio}){
        window.shelf=view().presets
        window.intake=initial=>studio.newProject({initial,onDraft:async data=>{window.saved=data}})
        Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>{window.copied=s}}})
        return {home(){},mount(){},start(){},organize:async(request,thread)=>{window.submitted={request,thread}}}
      }`,
      })
    if (path === '/api/pilot') return json({ thread: { id: 'thread' }, messages: [], status: 'idle' })
    if (path === '/api/presets') {
      const d = route.request().postDataJSON()
      calls.push(d)
      if (d.action === 'list') return json({ presets: shelf, systems, current: d.run ? pinned : null })
      if (d.action === 'export')
        return route.fulfill({
          contentType: 'application/zip',
          headers: { 'Content-Disposition': 'attachment; filename="preset-v2.zip"' },
          body: 'fixture',
        })
      if (d.action === 'systems') return json({ systems })
      if (d.action === 'install_mathlib') {
        if (calls.filter((c) => c.action === d.action).length === 1)
          return route.fulfill({ status: 400, json: { error: '下载失败' } })
        if (calls.filter((c) => c.action === d.action).length === 3) {
          systems[0].progress = { stage: 'download', done: 20, total: 80 }
          return new Promise((resolve) => {
            finishInstall = () => {
              systems[0].ready = true
              delete systems[0].progress
              resolve(json({ systems }))
            }
          })
        }
        systems[0].ready = true
        return json({ systems })
      }
      if (d.action === 'detail') {
        const item = shelf.find((r) => r.id === d.id)
        const versions = Array.from({ length: item.version }, (_, i) => ({
          version: item.version - i,
          created,
          summary: '已核验',
        }))
        return json({
          ...item,
          version: d.version || item.version,
          blocks,
          versions,
          files,
          diff: { added: blocks.map((b) => b.name) },
          usage: [{ ...project, version: 1 }],
        })
      }
      if (d.action === 'preview')
        return json({ ...info, ...(d.goals ? { selected: d.goals, dependencies: ['b'] } : {}) })
      if (d.action === 'contents' && d.token === 'expired')
        return route.fulfill({ status: 400, json: { error: '预览已过期，请重新整理' } })
      if (d.action === 'contents') return json({ blocks, files })
      if (d.action === 'file')
        return json({
          path: d.path,
          content:
            d.path === blocks[0].file ? source : d.path === blocks[1].file ? blocks[1].code : 'name = "Main"',
        })
      if (d.action === 'restore') {
        latest.version++
        return json(latest)
      }
      throw new Error('unexpected action ' + d.action)
    }
    if (path.startsWith('/api/')) return json({ blocks: [] })
    const file = path === '/' ? 'index.html' : path.slice(1)
    const mime = {
      js: 'text/javascript',
      css: 'text/css',
      html: 'text/html',
      svg: 'image/svg+xml',
      woff2: 'font/woff2',
    }
    if (!/^[\w./-]+$/.test(file) || file.includes('..')) return route.abort()
    try {
      return route.fulfill({
        contentType: mime[file.split('.').at(-1)],
        body: readFileSync(new URL('../tenon_panel/web/' + file, import.meta.url)),
      })
    } catch {
      return route.fulfill({ status: 404, json: {} })
    }
  })
  await p.goto('http://localhost/?panel=presets')
  await p.waitForSelector('#psShelf .psRow')
  assert.equal(await p.isVisible('#leanTabs'), false)
  await p.click('[data-ps=system][data-id=basic]')
  await p.waitForSelector('#envSummary:text("基础 Lean")')
  await p.click('#closeCreate')
  await p.click('[data-ps=new]')
  assert.equal(await p.locator('#psQuery').count(), 1)
  await p.fill('#psSourceQuery', '加法')
  await p.click('[data-ps=source]')
  await p.click('#psTitle [aria-label="返回项目搜索"]')
  assert.equal(await p.inputValue('#psSourceQuery'), '加法')
  await p.click('[data-ps=source]')
  await p.click('#savePreset input[value=direct]')
  const field = p.locator('#psFilter'),
    row = await field.boundingBox()
  await field.fill('XYZ不存在')
  assert.deepEqual(await field.boundingBox(), row)
  await field.fill('')
  await p.selectOption('#psDestination', 'new')
  await p.fill('#psName', added.name)
  await p.waitForSelector('[data-ps=prepare]:enabled')
  assert.match(await p.textContent('#psMethod'), /仅 Lean 核验/)
  await p.uncheck('#psAll')
  await p.check('#psOptions input[value=a]')
  await p.waitForSelector('#psOptions input[value=b]:disabled:checked')
  await p.click('#psPreview summary')
  assert.match(await p.innerText('#psPreview'), /加法结合律 · 条件证明/)
  assert.doesNotMatch(await p.innerText('#psPreview'), /TenonCore/)
  await shot('save')
  await p.click('[data-ps=prepare]')
  await p.waitForSelector('#savePreset', { state: 'hidden' })
  const request = { run: project.id, mode: 'direct', name: added.name, goals: ['a'] }
  assert.deepEqual(await p.evaluate(() => window.submitted.request), request)
  await p.evaluate(() => shelf.reconfigure(window.submitted.request, 'draft-session'))
  assert.equal(await p.inputValue('#psName'), added.name)
  await p.waitForSelector('#psOptions input[value=b]:disabled:checked')
  await p.click('[data-ps=prepare]')
  assert.deepEqual(await p.evaluate(() => window.submitted), { request, thread: 'draft-session' })
  await p.evaluate(() => shelf.preview({ token: 'token' }))
  assert.equal(await p.textContent('#psSource pre'), source)
  assert.equal(await p.locator('#psSource img').count(), 0)
  await p.click('#psCopy')
  assert.equal(await p.evaluate(() => window.copied), source)
  await p.click('#psFind')
  await p.fill('#psNeedle', 'true')
  assert.equal(await p.innerText('#psMatches'), '1 / 2 行')
  assert.equal(await p.locator('#psSource pre mark').count(), 2)
  await p.press('#psNeedle', 'Enter')
  assert.equal(await p.getAttribute('.psMatch', 'data-line'), '7')
  await p.press('#psNeedle', 'Escape')
  assert.ok(await p.isHidden('#psFindBar'))
  await p.fill('#psLookup', '条件证明')
  await p.click('#psPaths [data-path]')
  await p.waitForSelector('#psSource pre')
  assert.match(await p.textContent('#psSource pre'), /theorem Main.TenonCore/)
  assert.ok(await p.isHidden('#psPath'))
  await p.click('#psPathToggle')
  assert.equal(await p.innerText('#psPath'), blocks[1].file)
  await p.click('#psPathToggle')
  await p.fill('#psLookup', '')
  assert.doesNotMatch(await p.innerText('#psDirectory'), /TenonCore/)
  await shot('source')
  await p.setViewportSize({ width: 350, height: 650 })
  await p.click('#psBack')
  await p.fill('#psLookup', 'toml')
  await p.click('#psPaths [data-path]')
  await p.waitForSelector('#psSource pre')
  assert.equal(await p.textContent('#psSource pre'), 'name = "Main"')
  assert.ok(await p.evaluate(() => document.querySelector('#savePreset').scrollWidth <= innerWidth))
  await shot('mobile-source')
  await p.click('#savePreset [data-ps=close]')
  await p.setViewportSize({ width: 1260, height: 840 })
  await p.evaluate(() => shelf.preview({ token: 'expired' }))
  assert.match(await p.innerText('#savePreset'), /预览已过期/)
  assert.equal(await p.locator('#psSource').count(), 0)
  await p.keyboard.press('Escape')
  shelf.push(added)
  await p.evaluate((item) => shelf.jump(item.id, item.version), added)
  await p.waitForSelector('#psContent .psBlock')
  assert.match(await p.textContent('.psName'), /自然数基础/)
  await p.click('[data-ps=browse]')
  await p.waitForSelector('#psShelf h3')
  assert.match(await p.textContent('#psShelf'), /当前使用.*可用新版 v2/s)
  assert.equal(await p.isVisible('#leanTabs'), true)
  await shot('shelf')
  await p.click('[data-ps=detail][data-version="2"]')
  await p.waitForSelector('#psContent .psBlock')
  assert.doesNotMatch(await p.textContent('#psContent'), /TenonCore/)
  await shot('detail')
  const file = p.waitForEvent('download')
  await p.click('[data-ps=export]')
  assert.equal((await file).suggestedFilename(), 'preset-v2.zip')
  assert.deepEqual(calls.filter((c) => c.action === 'export').at(-1), {
    action: 'export',
    id: latest.id,
    version: 2,
  })
  assert.equal(await p.isEnabled('[data-ps=export]'), true)
  await p.fill('#psQuery', '加法')
  await p.waitForSelector('#psContent .psBlock mark')
  await p.click('[data-ps=block]')
  await p.click('[data-ps=files]')
  await p.waitForSelector('#psSource .psTarget')
  assert.equal(await p.getAttribute('#psSource .psTarget', 'data-line'), '5')
  assert.deepEqual(calls.filter((c) => c.action === 'file').at(-1), {
    action: 'file',
    id: latest.id,
    version: 2,
    path: blocks[0].file,
  })
  await shot('target')
  await p.keyboard.press('Escape')
  await p.click('.psNested summary')
  await p.waitForSelector('.psNested pre')
  assert.match(await p.textContent('.psNested pre'), /theorem Main.TenonCore/)
  await p.click('[data-ps=blocks]')
  assert.equal(await p.inputValue('#psQuery'), '加法')
  assert.equal(await p.locator('.psBlock mark').first().innerText(), '加法')
  await p.click('[data-ps=versions]')
  await p.click('#psContent .psFold summary')
  assert.doesNotMatch(await p.innerText('#psContent'), /TenonCore/)
  await p.click('[data-ps=restore]')
  await p.click('[data-ps=confirmRestore]')
  await p.waitForSelector('.psName .psVersion:text("v3")')
  await p.evaluate(({ run, id }) => shelf.reconfigure({ run, id, mode: 'basic', base: 2 }, 'published'), {
    run: project.id,
    id: latest.id,
  })
  await p.waitForSelector('[data-ps=prepare]:enabled')
  assert.equal(await p.inputValue('#psDestination'), latest.id)
  await p.click('[data-ps=prepare]')
  assert.equal(await p.evaluate(() => window.submitted.request.base), 3)
  await p.click('[data-ps=use]')
  await p.waitForSelector('#envSummary:text("代数引理 · v3")')
  await p.click('#addEnv')
  await p.waitForSelector('#intakePreset:visible')
  assert.equal(await p.inputValue('#intakePreset'), latest.id + '@3')
  await p.click('#closeCreate')
  await p.evaluate(() =>
    window.intake({
      problem: '独立核验',
      max_agents: 2,
      strategy: 'solo',
      evaluate_on_completion: true,
      files: [{ name: 'input.tex', content: 'test' }],
      budget: { max_turns: 72, min_remaining_percent: 18 },
    }),
  )
  await p.click('#addEnv')
  const choice = p.getByRole('combobox', { name: '选择 Lean 预设' })
  await p.waitForSelector('#envSummary:text("Mathlib")')
  assert.match(await choice.innerText(), /Mathlib.*默认/)
  await p.fill('#commissionText', '只用纯 Lean')
  assert.equal(await choice.innerText(), '基础 Lean')
  await choice.click()
  await p.getByRole('option', { name: '本机目录' }).click()
  assert.equal(await p.isVisible('#envPath'), true)
  assert.equal(await p.isDisabled('#createSubmit'), true)
  await choice.click()
  await p.getByRole('option', { name: /Mathlib/ }).click()
  await p.fill('#commissionText', '独立核验')
  assert.equal(await p.innerText('#createSubmit'), '保存修改')
  await p.click('#createSubmit')
  await p.waitForSelector('#createProject', { state: 'hidden' })
  const draft = await p.evaluate(() => window.saved)
  assert.deepEqual(
    [
      draft.system_env,
      draft.strategy,
      draft.max_agents,
      draft.budget.max_turns,
      draft.budget.min_remaining_percent,
      draft.evaluate_on_completion,
      draft.files[0].name,
    ],
    ['mathlib', 'solo', 2, 72, 18, true, 'input.tex'],
  )
  assert.equal(
    calls.some((c) => c.action === 'install_mathlib'),
    false,
  )
  await p.evaluate(() => window.intake({ preset: { id: '0123456789abcdef01234567', version: 1 } }))
  await p.waitForSelector('#envSummary:text("代数引理 · v1")')
  await p.click('#closeCreate')
  await p.evaluate(() => {
    window.result = shelf.ensureSystem('mathlib')
  })
  await p.click('#savePreset .spaceFoot [data-ps=close]')
  assert.equal(await p.evaluate(() => window.result), false)
  await p.evaluate(() => {
    window.result = shelf.ensureSystem('mathlib')
  })
  await p.click('[data-ps=install]')
  await p.waitForSelector('[data-ps=install]:text("重试")')
  await p.click('[data-ps=install]')
  assert.equal(await p.evaluate(() => window.result), true)
  systems[0].ready = false
  await p.evaluate(() => {
    window.result = shelf.ensureSystem('mathlib')
  })
  await p.click('[data-ps=install]')
  await p.waitForSelector('#savePreset [aria-valuenow="25"]')
  await shot('first-download')
  await p.click('#savePreset .spaceFoot [data-ps=close]')
  assert.equal(await p.evaluate(() => window.result), false)
  await p.waitForSelector('#tgMathlib [aria-valuenow="25"]')
  await p.click('#tgMathlib button')
  assert.equal(await p.evaluate(() => shelf.ensureSystem('mathlib')), false)
  await p.waitForSelector('#tgMathlib [aria-valuenow="25"]')
  assert.equal(calls.filter((c) => c.action === 'install_mathlib').length, 3)
  finishInstall()
  await p.waitForSelector('#tgMathlib strong:has-text("已就绪")')
  assert.deepEqual(errors, [])
  console.log('PASS first use, background progress and no double installation')
  console.log('Preset shelf, Pilot handoff, reconfiguration, file previews, versions and pin passed')
} finally {
  await browser.close()
}
