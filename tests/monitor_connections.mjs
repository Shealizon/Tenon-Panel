import { chinesePage } from './locale.mjs'
// In-memory responses only. Never open a project, save a credential or probe a model.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
import { run } from './monitor_timeline.mjs'
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
const route = 'api:abcdef1234567890:ds-chat',
  secret = 'mock-secret',
  replacement = 'mock-replacement',
  denied = '钥匙串未授权，请在模型连接中重新授权'
const second = route.replace('ds-chat', 'ds-lite')
const catalog = {
  version: 0,
  active: 'codex',
  codex_login: 'signed-out',
  codex_choices: ['astra', 'astra-mini'],
  codex_efforts: {
    astra: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent'],
    'astra-mini': ['low', 'medium'],
  },
  choices: ['astra', 'astra-mini'],
  connections: [],
  defaults: { roles: {}, efforts: {}, model: 'astra' },
}
const profile = { preset: 'balanced', max_agents: 2, max_turns: 60, lean_slots: 0 }
const settings = { model: 'astra', model_override: null, access: 'confirm', calls: 0, tokens: 0 }
const budget = {
  version: 0,
  turns: 7,
  responses: 5,
  tokens: 450,
  token_complete: true,
  max_turns: 60,
  windows: [],
  hit: [],
  api_cents: 28,
  has_api: true,
  api_only: true,
  api_incomplete: false,
  max_api_cents: 200,
}
const models = {
  editable: true,
  version: 0,
  default: second,
  choices: [route, second],
  roles: { owner: null, manager: null, prover: null },
  efforts: {},
  labels: { [route]: 'DeepSeek · ds-chat', [second]: 'DeepSeek · ds-lite' },
  capabilities: {
    [second]: { model: 'ds-lite', base_url: 'https://api.deepseek.com', efforts: [] },
    [route]: { model: 'ds-chat', base_url: 'https://api.deepseek.com', efforts: ['high', 'max'] },
  },
}
const project = {
  ...run,
  id: 'sample',
  state: 'paused',
  event_count: run.events.length,
  budget,
  budget_editable: true,
  models,
  interactive: true,
}
const errors = [],
  actions = []
const corePath = '/tmp/测试 & <core>/tools/' + 'e'.repeat(64) + '/tenon_runtime'
let maintenance,
  scans = 0,
  cleans = 0,
  cacheError = 'busy',
  cacheSize = 1024 ** 2 * 24

let feedbackState = 'offline',
  slowDetail
const issueBody = new Map()
const feedbackWrites = []
const extraIssues = []
const feedbackItem = {
  title: '不同项目下的证明复用与状态显示',
  status: 'unread',
  priority: 'P3',
  revision: 1,
  detail: '复现步骤 <code>',
  evidence: '补充证据',
  images: 1,
  updates: [{ id: 7, time: '2026-12-26T06:20:02Z', status: 'unread', note: '已收到' }],
}
let onboarding = true,
  cliSource = 'managed',
  incompatible = false,
  logins = 0,
  adoptions = 0,
  failure = '',
  pilotError = '',
  gate
const shot = async (p, k) => {
  if (process.env.SCREENSHOTS)
    await p.screenshot({ path: process.env.SCREENSHOTS + '/connections-' + k + '.png' })
}
try {
  const p = await chinesePage(browser, { viewport: { width: 1120, height: 775 }, reducedMotion: 'reduce' })
  p.setDefaultTimeout(4000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.route('**/*', async (r) => {
    const req = r.request(),
      path = new URL(req.url()).pathname
    const json = (data) => r.fulfill({ json: data })
    if (path === '/api/me/feedback') {
      if (feedbackState === 'offline') return r.abort()
      const created = '2026-12-26T06:18:02Z'
      if (req.method() === 'POST') {
        const body = req.postDataJSON()
        if ('search' in body) return json([])
        feedbackWrites.push(body)
        Object.assign(feedbackItem, body, { revision: feedbackItem.revision + 1 })
        feedbackItem.updates.unshift({
          id: 8,
          time: '2026-12-26T06:23:02Z',
          status: feedbackItem.status,
          quote: body.quote,
          note: body.message,
        })
        return json({ id: 2 })
      }
      return json(
        feedbackState === 'empty'
          ? []
          : [
              ...extraIssues,
              {
                id: 2,
                source: 'manual',
                updated: feedbackItem.updated,
                title: feedbackItem.title,
                run: 'global',
                status: feedbackItem.status,
                created,
              },
              {
                id: 1,
                source: 'doctor',
                title: '检查完成后仍然出现暂停',
                run: 'global',
                status: 'implemented',
                created,
              },
            ],
      )
    }
    if (path === '/api/me/feedback/2') return json({ ...feedbackItem, id: 2 })
    if (/^\/api\/me\/feedback\/\d+$/.test(path)) {
      const id = Number(path.split('/').at(-1))
      const item = extraIssues.find((r) => r.id === id) || {
        id,
        status: 'implemented',
        title: '检查完成后仍然出现暂停',
      }
      if (id === 19 && slowDetail) await slowDetail
      return json({
        ...item,
        detail: '原始说明 ' + id,
        revision: 1,
        images: 0,
        updates: [],
        ...issueBody.get(id),
      })
    }
    if (/^\/api\/me\/feedback\/2\/[0-3]\.png$/.test(path))
      return r.fulfill({
        contentType: 'image/png',
        body: Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAYAAACp8Z5+AAAAEklEQVR4nGNQDL79HxkzkC4AAM0wJOHfxc+uAAAAAElFTkSuQmCC',
          'base64',
        ),
      })
    if (path === '/api/capabilities')
      return json({
        workspace: true,
        interactive: true,
        connections: true,
        onboarding,
        prefs: profile,
        choices: catalog.choices,
      })
    if (path === '/api/setup') {
      const { action, prefs } = req.postDataJSON()
      if (action === 'workspace_location') return json({ path: '/Users/research/.local/state/tenon' })
      if (action === 'components') {
        assert.deepEqual(req.postDataJSON(), { action })
        scans++
        if (cacheError) return json({ error: cacheError })
        return json({
          components: {
            core: { path: corePath, source: 'managed', version: '0.23.0', bytes: 23456789 },
            elan: { path: '/tmp/bin/elan', source: 'local', version: 'elan 4.5.0', bytes: null },
            lean: {
              path: '/tmp/Lean 4/toolchains/leanprover--lean4---v4.35.0/',
              source: 'local',
              version: '4.35.0',
              bytes: 3456789012,
            },
            codex: {
              path: '/Applications/Codex.app/Contents/Resources/codex',
              source: 'local',
              version: 'codex-cli 0.179.0',
              bytes: 45678901,
            },
            mathlib: { path: '', source: '', version: '', bytes: null },
          },
          cache: { count: cacheSize ? 2 : 0, bytes: cacheSize, token: 'cache-' + scans },
        })
      }
      if (action === 'cleanup') {
        assert.deepEqual(req.postDataJSON(), { action, token: 'cache-' + scans })
        cleans++
        if (cleans === 1) return r.fulfill({ status: 409, json: { error: 'stale' } })
        const bytes = cacheSize
        cacheSize = 0
        return json({ removed: 2, bytes })
      }
      if (action === 'save_preferences') {
        Object.assign(profile, prefs)
        return json({ prefs })
      }
      if (action === 'identity') return json({ email: 'example@tenon.test' })
      const rows = Object.fromEntries(
        ['core', 'elan', 'lean', 'codex', 'mathlib'].map((key) => [
          key,
          { status: 'ready', version: '4.35.0' },
        ]),
      )
      if (action === 'install') {
        assert.deepEqual(req.postDataJSON().keys, ['codex'])
        cliSource = req.postDataJSON().source || 'managed'
        incompatible = false
      }
      Object.assign(rows.codex, {
        source: cliSource,
        has_local: true,
        has_managed: true,
        version: 'codex-cli 0.179.0',
      })
      if (incompatible) rows.codex.status = 'incompatible'
      return json({ rows, maintenance, checked: true, busy: false })
    }
    if (path === '/api/runs') return json(req.frame().url().includes('sample') ? [project] : [])
    if (path === '/api/runs/sample') return json(project)
    if (path === '/api/projects/template')
      return json({ model: 'astra', models: { manager: 'astra' }, problem: 'Test claim', files: [] })
    if (path === '/api/runs/sample/models') {
      const d = req.postDataJSON()
      if (models.mismatch) {
        assert.deepEqual(d, { adopt: catalog.version, changes: {}, version: models.version })
        adoptions++
        delete models.mismatch
        models.default = second
      }
      const { default: projectDefault, ...roles } = d.changes
      if (projectDefault) models.default = projectDefault
      Object.assign(models.roles, roles)
      Object.assign(models.efforts, d.efforts)
      models.version++
      return json(models)
    }
    if (path === '/api/runs/sample/budget') {
      Object.assign(budget, req.postDataJSON().changes)
      budget.version++
      return json(budget)
    }
    if (path === '/api/pilot') {
      const d = req.postDataJSON()
      if (d.action === 'settings' && ('model' in d || 'min_remaining_percent' in d || 'access' in d))
        Object.assign(settings, d)
      const messages = pilotError ? [{ id: 1, role: 'user', files: [], text: 'Test', time: 1 }] : []
      return json({ thread: { id: 'new' }, messages, error: pilotError, status: 'idle', settings, tasks: [] })
    }
    if (path === '/api/presets') return json({ presets: [], current: null })
    if (path === '/api/connections') {
      const { action, connection: c, defaults } = req.postDataJSON()
      actions.push(action)
      if (['authorize', 'delete', 'revoke'].includes(action)) {
        assert.deepEqual(req.postDataJSON(), {
          action,
          id: catalog.connections[0].id,
          version: catalog.version,
        })
      }
      if (failure && action !== 'list') {
        const error = failure
        failure = ''
        await gate?.promise
        return r.fulfill({ status: 400, json: { error } })
      }
      if (action === 'revoke') {
        Object.assign(catalog.connections[0], { revoked: true, has_key: false })
        catalog.version++
      }
      if (action === 'delete') {
        catalog.connections = []
        catalog.version++
      }
      if (action === 'codex_refresh') {
        assert.deepEqual(req.postDataJSON(), { action, version: catalog.version })
        catalog.choices = catalog.codex_choices = ['next', 'astra-mini']
        catalog.codex_efforts = { next: ['high'], 'astra-mini': ['low', 'medium'] }
        catalog.version++
      }
      if (action === 'codex_login') return json({ ticket: 'mock' + ++logins, status: 'starting' })
      if (action === 'codex_status') {
        if (logins === 2) return json({ status: 'failed', error: '授权未完成' })
        if (logins === 3) {
          catalog.codex_login = 'managed'
          catalog.version++
          return json({ status: 'complete' })
        }
        return json({ status: 'waiting', code: 'ABCD-1234', url: 'https://auth.openai.com/test' })
      }
      if (action === 'codex_cancel') return json({ status: 'cancelled' })
      if (action === 'test') return json({ models: [{ model: 'ds-chat', efforts: ['high', 'max'] }] })
      if (action === 'probe') return json({ ok: true })
      if (action === 'save') {
        const { key, ...rest } = c
        assert.equal(key, c.id ? replacement : secret)
        catalog.connections = [{ ...rest, has_key: true, id: 'abcdef1234567890' }]
        if (!c.id) catalog.connections[0].models.push({ model: 'ds-lite', efforts: [] })
        catalog.version++
      }
      if (action === 'defaults') {
        assert.ok(
          [defaults.model, ...Object.values(defaults.roles)].every((v) => v === route || v === second),
        )
        catalog.defaults = defaults
        catalog.active = catalog.connections[0].id
        catalog.choices = [route, second]
        catalog.version++
      }
      return json(catalog)
    }
    const file =
      path === '/'
        ? new URL(req.url()).searchParams.get('setup') === '1'
          ? 'start.html'
          : 'index.html'
        : path.slice(1)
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
  })
  await p.goto('http://tenon.test/')
  const action = (k) => p.click('[data-action="' + k + '"]')
  const tab = (k) => p.click('[data-tab="' + k + '"]')
  const home = () => p.click('[data-pilot=preferences]')
  const message = () => p.innerText('#pilotModal .spaceFoot')
  const fit = async () =>
    assert.equal(await p.locator(await p.isVisible('#feedbackPage') ? '#feedbackPage' : '.cnScroll').evaluate((el) => el.scrollWidth <= el.clientWidth), true)
  const exitFeedback = async () => {
    await p.click('#feedbackPage [data-fb-back]')
    await p.waitForSelector('#feedbackPage', {state:'hidden'})
  }
  const issues = async () => {
    if (await p.isVisible('#feedbackPage')) await exitFeedback()
    if (await p.isVisible('#pilotModal')) {
      assert.equal(await p.locator('[data-tab=feedback]').count(),0)
      await p.keyboard.press('Escape')
      await p.waitForSelector('#pilotModal',{state:'hidden'})
    }
    await p.click('#myFeedback')
    await p.waitForSelector('#feedbackPage')
    assert.equal(await p.isVisible('#pilotModal'),false)
  }
  const picker = (sel) => p.locator('.tnChoice:has(+' + sel + ')')
  const row = (label) => p.locator('#tnList [role=option]').filter({ hasText: label })
  async function effort(sel, name, level) {
    await picker(sel).click()
    await row(name).click()
    if (level) await row(level).click()
  }
  async function roleFits(scope) {
    const role = p
      .locator(scope + ' :is(.roleLine, label)')
      .filter({ hasText: 'Manager M0' })
      .first()
    const layout = await role.evaluate((line) => {
      const range = document.createRange()
      range.selectNodeContents([...line.childNodes].find((n) => n.nodeType === 3 && n.data.includes('M0')))
      const field = line.querySelector('.modelRoute, output, .tnChoice').getBoundingClientRect()
      const name = range.getBoundingClientRect()
      return { lines: range.getClientRects().length, gap: field.left - name.right, width: field.width }
    })
    assert.ok(layout.lines === 1 && layout.gap >= 3 && layout.width > 90, JSON.stringify(layout))
  }
  async function listFits() {
    const r = await p.locator('#tnList').boundingBox()
    const { width, height } = p.viewportSize()
    assert.ok(
      r && r.x >= 0 && r.y >= 0 && r.x + r.width <= width + 1 && r.y + r.height <= height + 1,
      JSON.stringify(r),
    )
  }
  // A pre-upgrade page can first open Settings after the server has already changed.
  const theme = await p.evaluateHandle(() => window.tenonAppearance)
  await p.evaluate(() => delete window.tenonAppearance)
  await home()
  await p.waitForSelector('.cnLanguage .settingsLanguage')
  assert.equal(await p.locator('[data-tab=appearance]').count(), 0)
  await p.evaluate(() => dispatchEvent(new StorageEvent('storage', { key: 'tenon.language' })))
  await p.keyboard.press('Escape')
  await p.waitForSelector('#pilotModal', { state: 'hidden' })
  await p.evaluate((value) => (window.tenonAppearance = value), theme)
  await theme.dispose()
  await home()
  await p.waitForSelector('.cnScroll [data-tg=manage]')
  assert.equal(await p.locator('.cnTabs button').count(), 5)
  assert.equal(await p.locator('.cnTabs [data-tab=feedback]').count(),0)
  await shot(p, 'general')
  const appearance = () =>
    p.evaluate(() => {
      const root = document.documentElement
      return [root.dataset.theme, root.dataset.palette, root.hasAttribute('data-home-motion')]
    })
  await tab('appearance')
  await p.emulateMedia({ colorScheme: 'dark' })
  await p.waitForSelector('html[data-theme=dark]')
  assert.deepEqual(await appearance(), ['dark', 'ocean', true])
  await p.click('.cnModes [data-mode=light]')
  await p.click('.cnPalettes [data-palette=pine]')
  await p.uncheck('.cnMotion input')
  assert.deepEqual(await appearance(), ['light', 'pine', false])
  await fit()
  await p.click('#pilotModal .spaceFoot .secondary')
  assert.deepEqual(await appearance(), ['dark', 'ocean', true])
  assert.equal(await p.evaluate(() => localStorage.getItem('tenon.appearance')), null)
  await p.emulateMedia({ colorScheme: 'light' })
  await p.waitForSelector('html[data-theme=light]')
  await tab('appearance')
  await p.click('.cnPalettes [data-palette=iris]')
  await p.click('#pilotModal .spaceFoot .primary')
  await p.click('.cnBack')
  await tab('appearance')
  assert.deepEqual(await appearance(), ['light', 'iris', true])
  await p.click('.cnPalettes [data-palette=ocean]')
  await p.click('#pilotModal .spaceFoot .primary')
  await p.click('.cnBack')
  await issues()
  await p.waitForSelector('.cnFeedback button:has-text("重试")')
  feedbackState = 'empty'
  await p.click('.cnFeedback button')
  await p.waitForSelector('.cnFeedback:has-text("此工作区的反馈库中暂无记录")')
  await exitFeedback()
  feedbackState = 'ready'
  await issues()
  await p.waitForSelector('.fbRows .fbRow')
  assert.equal(await p.locator('.fbRows .fbRow').count(), 2)
  await p.selectOption('.fbTools select:first-of-type', '3')
  assert.equal(await p.locator('.fbRows .fbRow').count(), 1)
  await p.selectOption('.fbTools select:last-of-type', 'user')
  assert.equal(await p.locator('.fbRows .fbRow').count(), 0)
  await p.selectOption('.fbTools select:first-of-type', '0')
  const newFeedback = (id, title) => ({
    id,
    title,
    source: 'manual',
    run: 'global',
    status: 'unread',
    created: '2026-12-26T07:00:00Z',
  })
  extraIssues.push(newFeedback(4, '另见 #2 反馈'), newFeedback(3, '证明 状态'))
  await issues()
  await p.waitForSelector('.fbRows .fbRow:has-text("另见")')
  assert.equal(await p.inputValue('.fbTools select:last-of-type'), 'user')
  await p.fill('.fbTools input', '证明 状态')
  const titles = () => p.locator('.fbRows .fbRow b').allTextContents()
  assert.deepEqual(await titles(), ['证明 状态', feedbackItem.title])
  await p.fill('.fbTools input', '２')
  assert.deepEqual(await titles(), [feedbackItem.title, '另见 #2 反馈'])
  for (const q of ['＃２', '# 2', '＃ ２', '#2']) {
    await p.fill('.fbTools input', q)
    assert.deepEqual(await titles(), [feedbackItem.title])
  }
  await p.click('.fbRows .fbRow')
  await p.waitForSelector('.fbShots img')
  assert.match(await p.innerText('.fbDetail'), /复现步骤 <code>/)
  assert.equal(await p.innerText('.fbNav .fbCount'), '')
  assert.equal(await p.isVisible('.fbNav [data-previous]'), false)
  assert.equal(await p.isVisible('.fbNav [data-next]'), false)
  await shot(p, 'feedback')
  await p.click('.fbShots button')
  await p.waitForSelector('.pictureZoom[open]')
  assert.equal(await p.locator('.pictureStep').count(), 0)
  await p.keyboard.press('Escape')
  feedbackItem.images = 4
  feedbackItem.updated = '2026-12-26T07:30:00Z'
  await issues()
  await p.waitForSelector('.fbDetail .fbShots button:nth-child(4)')
  assert.equal(await p.inputValue('.fbTools input'), '#2')
  await p.click('.fbShots button:nth-child(3)')
  await p.waitForSelector('.pictureZoom[open] img')
  const position = () => p.innerText('.pictureZoom output')
  assert.equal(await position(), '3 / 4')
  await p.click('.pictureZoom img')
  await p.waitForSelector('.pictureFrame.original')
  await p.click('.pictureZoom [aria-label="下一张"]')
  assert.equal(await position(), '4 / 4')
  assert.equal(await p.locator('.pictureFrame.original').count(), 0)
  await p.keyboard.press('ArrowRight')
  assert.equal(await position(), '1 / 4')
  await p.keyboard.press('ArrowLeft')
  assert.equal(await position(), '4 / 4')
  await p.click('.pictureZoom [aria-label="上一张"]')
  assert.equal(await position(), '3 / 4')
  await p.mouse.click(2, 2)
  await p.waitForSelector('.pictureZoom', { state: 'detached' })
  await p.fill('.fbTools input', '')
  await p.click('.fbDetail [data-reply]')
  await p.fill('.fbForm [name=message]', '刷新时保留')
  extraIssues.unshift(newFeedback(5, '刚收到的新反馈'))
  await issues()
  await p.waitForSelector('.fbRows .fbRow:has-text("刚收到的新反馈")')
  assert.equal(await p.inputValue('.fbDetail .fbForm [name=message]'), '刷新时保留')
  await p.click('.fbForm [data-cancel]')
  await p.fill('.fbTools input', '#2')
  await p.setViewportSize({ width: 360, height: 680 })
  await fit()
  await shot(p, 'feedback-mobile')
  assert.ok(
    await p.locator('.fbTools').evaluate((bar) => {
      const style = getComputedStyle(bar)
      const rows = document.querySelector('.fbRows').getBoundingClientRect()
      const b = bar.getBoundingClientRect()
      return (
        style.position === 'sticky' &&
        style.backgroundColor === 'rgb(255, 255, 255)' &&
        Math.abs(b.left - rows.left) < 1 &&
        Math.abs(b.right - rows.right) < 1
      )
    }),
  )
  await p.setViewportSize({ width: 320, height: 680 })
  const field = (name) => p.locator('.fbForm [name=' + name + ']')
  await p.click('#feedbackPage [data-new]')
  await field('title').fill('新建草稿')
  await p.click('#feedbackPage [data-new]')
  assert.equal(await field('title').inputValue(), '新建草稿')
  await p.click('.fbForm [data-cancel]')
  assert.ok(await p.isEnabled('.fbTools input'))
  await p.click('.fbDetail [data-reply]')
  await field('message').fill('未提交的补充')
  await p.click('.fbForm [data-cancel]')
  assert.deepEqual(feedbackWrites, [])
  await p.click('.fbDetail [data-reply]')
  assert.equal(await field('message').inputValue(), '')
  await field('message').fill('请核对新证据')
  await p.click('.fbEvent [data-quote="7"]')
  assert.equal(await field('message').inputValue(), '请核对新证据')
  assert.equal(await p.locator('.fbTools :is(input,select):disabled').count(), 3)
  await p.click('.fbForm [data-more]')
  await field('title').fill('修正后的反馈')
  await field('detail').fill('新的复现步骤')
  await field('evidence').fill('')
  await field('links').fill('entity:T01，commit:abc123')
  await field('tags').fill('测试, 复核')
  await field('status').selectOption('in_progress')
  await field('priority').selectOption('P1')
  await shot(p, 'feedback-edit-mobile')
  await fit()
  await p.click('.fbForm [type=submit]')
  await p.waitForSelector('.fbEvent blockquote:has-text("已收到")')
  assert.deepEqual(feedbackWrites, [
    {
      id: 2,
      revision: 1,
      quote: 7,
      title: '修正后的反馈',
      detail: '新的复现步骤',
      evidence: '',
      message: '请核对新证据',
      status: 'in_progress',
      priority: 'P1',
      links: ['entity:T01', 'commit:abc123'],
      tags: ['测试', '复核'],
    },
  ])
  assert.match(await p.innerText('.fbDetail'), /修正后的反馈.*处理中.*新的复现步骤.*请核对新证据/s)
  await fit()
  await p.setViewportSize({ width: 1120, height: 775 })
  // Keep the article, its revision and the list cursor independent.
  extraIssues.length = 0
  for (let id = 10; id < 77; id++) extraIssues.push(newFeedback(id, '窗口布局与内容换行 ' + id))
  issueBody.set(10, {
    detail: '第一段，有一段很长的文字。'.repeat(230) + 'VeryLongWord'.repeat(220),
    updates: Array.from({ length: 16 }, (_, i) => ({
      id: 17 - i,
      author: '测试者',
      channel: 'cli',
      time: '2026-12-26T06:20:02Z',
      status: 'unread',
      note: '讨论文本' + i,
    })),
  })
  await p.fill('.fbTools input','')
  await p.selectOption('.fbTools select:last-of-type','')
  await issues()
  const selectedTitle = (id) => p.waitForSelector('.fbDetail h4:text-is("窗口布局与内容换行 ' + id + '")')
  const choose = (id) => p.click('.fbRow[data-issue="' + id + '"]')
  const listTop = () => p.locator('.fbRows').evaluate((el) => el.scrollTop)
  await p.waitForSelector('.fbRow[aria-current=true][data-issue="2"]')
  await p.press('.fbRow[aria-current=true]', 'Home')
  await p.waitForSelector('.fbRow[data-issue="10"]')
  await choose(10)
  await selectedTitle(10)
  assert.equal(await p.locator('.fbRows .fbRow').count(), 30)
  assert.equal(await p.innerText('.fbNav .fbCount'), '1 / 69')
  assert.ok(await p.isVisible('.fbNav [data-previous]'))
  assert.ok(await p.isDisabled('.fbNav [data-previous]'))
  await p.click('.fbNav [data-latest]')
  assert.equal(await p.evaluate(() => document.activeElement.className), 'fbEvent')
  assert.ok(
    await p.locator('.fbDetail').evaluate((el) => el.scrollTop > 100 && el.scrollWidth === el.clientWidth),
  )
  await shot(p, 'feedback-long')
  await p.click('.fbNav [data-next]')
  await selectedTitle(11)
  await p.click('.fbDetail [data-reply]')
  await field('message').fill('仅用于第十一条')
  await choose(12)
  await selectedTitle(12)
  await p.click('.fbDetail [data-reply]')
  assert.equal(await field('message').inputValue(), '')
  await field('message').fill('仅用于第十二条')
  await choose(11)
  await selectedTitle(11)
  assert.equal(await field('message').inputValue(), '仅用于第十一条')
  extraIssues[1].updated = '2026-12-27T07:00:00Z'
  issueBody.set(11, { revision: 2 })
  await issues()
  await p.waitForSelector('.fbForm [type=submit]:disabled')
  await choose(12)
  await selectedTitle(12)
  assert.equal(await field('message').inputValue(), '仅用于第十二条')
  await choose(11)
  await selectedTitle(11)
  assert.match(await p.innerText('.fbForm [role=alert]'), /原单已有更新/)
  assert.ok(await p.isDisabled('.fbForm [type=submit]'))
  await p.click('.fbForm [data-cancel]')
  let unblock
  slowDetail = new Promise((resolve) => {
    unblock = resolve
  })
  const requested = p.waitForRequest('**/feedback/19')
  await choose(19)
  await requested
  await choose(20)
  await selectedTitle(20)
  const received = p.waitForResponse('**/feedback/19')
  unblock()
  await received
  await p.evaluate(() => new Promise(requestAnimationFrame))
  await selectedTitle(20)
  await p.click('.fbPager [data-newer-page]')
  await selectedTitle(40)
  assert.equal(await p.innerText('.fbPager output'), '2 / 3')
  await p.press('.fbRow[aria-current=true]', 'ArrowUp')
  await selectedTitle(39)
  await p.press('.fbRow[aria-current=true]', 'End')
  await p.waitForSelector('.fbDetail h4:text-is("检查完成后仍然出现暂停")')
  assert.equal(await p.innerText('.fbNav b'), '#1')
  assert.ok(await p.isDisabled('.fbNav [data-next]'))
  await p.press('.fbRow[aria-current=true]', 'Home')
  await selectedTitle(10)
  assert.ok(await p.locator('.fbDetail').evaluate((el) => el.scrollTop > 100))
  await p.setViewportSize({ width: 375, height: 740 })
  await p.click('.fbNav [data-index]')
  await p.click('.fbPager [data-newer-page]')
  await p.locator('.fbRow[data-issue="62"]').scrollIntoViewIfNeeded()
  const midway = await listTop()
  assert.ok(midway > 0)
  await choose(62)
  await selectedTitle(62)
  await p.click('.fbDetail [data-reply]')
  await field('message').fill('窄屏切换')
  await p.click('.fbNav [data-index]')
  assert.ok(await p.isEnabled('.fbTools input'))
  assert.equal(await listTop(), midway)
  assert.equal(await p.evaluate(() => document.activeElement.dataset.issue), '62')
  await choose(62)
  assert.equal(await field('message').inputValue(), '窄屏切换')
  await p.click('.fbForm [data-cancel]')
  await p.setViewportSize({ width: 1120, height: 775 })
  assert.equal(feedbackWrites.length, 1)
  await exitFeedback()
  await home()
  await tab('run')
  await p.click('[data-profile=performance]')
  await p.waitForSelector('.cnSaved:has-text("已保存")')
  assert.deepEqual(profile, { preset: 'performance', max_agents: 4, max_turns: 150, lean_slots: 0 })
  await picker('[data-pref=lean_slots]').click()
  await row(/^3$/).click()
  await p.fill('[data-pref=max_turns]', '123')
  await p.press('[data-pref=max_turns]', 'Enter')
  await p.waitForSelector('.cnSaved:has-text("已保存")')
  assert.deepEqual(profile, { preset: 'performance', max_agents: 4, max_turns: 123, lean_slots: 3 })
  await shot(p, 'run')
  await tab('environment')
  await p.waitForSelector('.cnTools .ops[data-status=ready]')
  assert.equal(await p.locator('.cnTools .ops[data-status=ready]').count(), 5)
  await p.click('[data-do=codex-local]')
  await p.waitForSelector('[data-do=codex-local][aria-pressed=true]')
  await fit()
  await p.click('[data-do=codex-managed]')
  await p.waitForSelector('[data-do=codex-managed][aria-pressed=true]')
  assert.equal(await p.locator('[data-tab=components]').count(), 0)
  maintenance = true
  await p.click('.cnCheck')
  await p.waitForSelector('[data-tab=components]')
  await shot(p, 'environment')
  assert.equal(scans, 0)
  await tab('components')
  const clean = p.locator('[data-cache=clear]')
  const scan = p.locator('[data-cache=refresh]')
  await p.waitForSelector('.spaceError:has-text("组件正在使用")')
  assert.ok(await clean.isDisabled())
  cacheError = ''
  await scan.click()
  await p.waitForSelector('[data-cache=clear]:enabled')
  assert.equal(await p.locator('.cnTool bdi').first().innerText(), corePath)
  assert.match(await p.innerText('.cnScroll'), /0.23.0.*独立安装/)
  assert.match(await p.innerText('.cnScroll'), /4.35.0.*本机/)
  await p.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          window.copied = text
        },
      },
    }),
  )
  await p.locator('.cnTool button').first().click()
  assert.equal(await p.evaluate(() => window.copied), corePath)
  await shot(p, 'locations')
  await clean.click()
  assert.match(await p.innerText('.setupDialog'), /24 MiB/)
  await p.keyboard.press('Escape')
  await p.waitForSelector('.setupDialog', { state: 'detached' })
  assert.equal(cleans, 0)
  assert.equal(await p.getAttribute(':focus', 'data-cache'), 'clear')
  await p.setViewportSize({ width: 320, height: 620 })
  assert.ok(await p.locator('.cnScroll').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await shot(p, 'locations-narrow')
  await clean.click()
  await shot(p, 'cleanup-narrow')
  await p.click('.setupDialog [value=confirm]')
  await p.waitForSelector('.spaceError:has-text("缓存已变化")')
  assert.ok(await clean.isDisabled())
  await scan.click()
  await clean.click()
  await p.click('.setupDialog [value=confirm]')
  await p.waitForSelector('.spaceFoot:has-text("已清理 2 项缓存") [data-cache=refresh]:enabled')
  assert.ok(await clean.isDisabled())
  assert.equal(cleans, 2)
  await p.click('.cnBack')
  assert.equal(await p.locator('.cnTool bdi').count(), 0)
  assert.equal(await p.getAttribute(':focus', 'id'), 'cnTitle')
  await p.setViewportSize({ width: 1120, height: 775 })
  await tab('pilot')
  await p.fill('#pilotFloor', '27')
  await p.press('#pilotFloor', 'Enter')
  await p.waitForSelector('.cnSaved:has-text("已保存")')
  assert.equal(settings.min_remaining_percent, 27)
  await picker('#pilotAccess').click()
  await row(/^只读$/).click()
  await p.waitForSelector('.cnSaved:has-text("已保存")')
  assert.equal(settings.access, 'read')
  await shot(p, 'pilot-desktop')
  await picker('#pilotModel').waitFor({ state: 'visible' })
  const initialBox = await p.locator('#pilotModal').boundingBox()
  await picker('#pilotModel').click()
  await p.keyboard.press('End')
  await p.keyboard.press('ArrowRight')
  assert.equal(await row(/^中$/).count(), 1)
  assert.equal(await row(/^最大$/).count(), 0)
  await p.keyboard.press('ArrowLeft')
  await p.keyboard.press('Enter')
  await p.keyboard.press('Escape')
  assert.ok(await p.locator('#tnList').isVisible())
  await p.keyboard.press('Escape')
  assert.equal(await p.inputValue('#pilotModel'), '')
  await picker('#pilotModel').click()
  await row(/^astra$/).click()
  await listFits()
  assert.ok(await p.locator('#tnList').evaluate((el) => el.scrollHeight <= el.clientHeight + 1))
  await p.keyboard.press('Escape')
  await p.keyboard.press('Escape')
  await tab('connections')
  assert.deepEqual(await p.locator('#pilotModal').boundingBox(), initialBox)
  assert.equal(await p.innerText('.cnSession'), '未登录')
  assert.equal(await p.locator('[data-action=account] .cnActive').count(), 0)
  await shot(p, 'accounts')
  await tab('defaults')
  assert.ok(await p.isHidden('[data-action=codex_refresh]'))
  await p.click('.cnBack')
  await action('account')
  assert.match(await p.innerText('.cnAccount'), /单独登录/)
  assert.equal(await p.locator('[data-action^=codex_]').count(), 0)
  await action('device')
  await p.waitForSelector('.cnLogin a')
  await shot(p, 'login')
  assert.match(await p.innerText('.cnLogin'), /ABCD-1234/)
  assert.equal(await p.getAttribute('.cnLogin a', 'rel'), 'noopener noreferrer')
  await action('cancel')
  await p.waitForSelector('[data-action=new]')
  assert.ok(actions.includes('codex_cancel'))
  assert.ok(!(await p.evaluate(() => document.documentElement.outerHTML.includes('ABCD-1234'))))
  await action('account')
  await action('login')
  await p.waitForFunction(() =>
    document.querySelector('#pilotModal .spaceError').textContent.includes('授权未完成'),
  )
  await action('login')
  await p.waitForSelector('[data-action=new]')
  assert.match(await p.innerText('#pilotModal'), /已登录/)
  assert.deepEqual(await p.locator('#pilotModal').boundingBox(), initialBox)
  await action('account')
  await p.waitForSelector('.cnIdentity .cnEmail:visible')
  assert.match(await p.innerText('.cnAccount'), /分开保存对话/)
  await action('codex_logout')
  assert.ok(!actions.includes('codex_logout'))
  await action('cancel')
  await tab('defaults')
  await roleFits('.cnScroll')
  await effort('#cnDefault', /^astra$/, /^Ultra$/)
  await effort('[data-role=prover]', /^astra-mini$/, /^中$/)
  const refresh = p.locator('[data-action=codex_refresh]')
  const before = await refresh.boundingBox()
  gate = Promise.withResolvers()
  failure = '未能刷新 Codex 模型，已保留原列表'
  await refresh.click()
  await p.waitForSelector('[data-action=codex_refresh][aria-busy=true]')
  assert.match(await message(), /正在刷新模型/)
  await shot(p, 'refreshing')
  gate.resolve()
  await p.waitForSelector('.spaceError:has-text("已保留原列表")')
  assert.equal(await p.locator('#cnDefault option[value=astra]:enabled').count(), 1)
  assert.equal(await p.inputValue('[data-role=prover]'), 'astra-mini')
  assert.deepEqual(await refresh.boundingBox(), before)
  await refresh.click()
  await p.waitForSelector('.spaceFoot:has-text("已刷新 2 个模型")')
  await shot(p, 'refreshed')
  assert.equal(await p.inputValue('#cnDefault'), 'astra')
  assert.equal(await p.getAttribute('#cnDefault', 'data-detail'), 'Ultra')
  assert.equal(await p.getAttribute('[data-role=prover]', 'data-detail'), '中')
  assert.equal(await p.inputValue('[data-role=prover]'), 'astra-mini')
  assert.ok(await p.isDisabled('[data-action=defaults]'))
  assert.ok(await p.isDisabled('#cnDefault option[value=astra]'))
  assert.equal(await p.locator('#cnDefault option[value=next]').count(), 1)
  assert.equal(await p.innerText('#pilotModal .spaceError'), '')
  assert.deepEqual(await refresh.boundingBox(), before)
  for (const width of [320, 445, 446, 360]) {
    await p.setViewportSize({ width, height: 620 })
    await fit()
    await roleFits('.cnScroll')
  }
  await shot(p, 'refreshed-narrow')
  await effort('#cnDefault', /^next$/, /^高$/)
  assert.ok(await p.isEnabled('[data-action=defaults]'))
  assert.equal(catalog.defaults.model, 'astra')
  assert.ok(!actions.includes('defaults'))
  await p.setViewportSize({ width: 1120, height: 775 })
  await p.click('.cnBack')
  await action('new')
  await p.click('[data-storage=session]')
  assert.ok(await p.isDisabled('[data-action=save]'))
  await p.fill('#cnKey', secret)
  assert.ok(await p.isEnabled('[data-action=save]'))
  await shot(p, 'session')
  await p.fill('#cnKey', '')
  await p.click('[data-storage=system]')
  await picker('#cnProvider').click()
  await row(/OpenCode Go/).click()
  assert.equal(await p.inputValue('#cnName'), 'OpenCode Go')
  assert.equal(await p.inputValue('#cnUrl'), 'https://opencode.ai/inference/go/openai/v1')
  assert.ok(await p.evaluate(() => document.querySelector('#cnUrl').readOnly))
  await shot(p, 'go')
  await picker('#cnProvider').click()
  await row(/^DeepSeek$/).click()
  await p.fill('#cnKey', secret)
  assert.equal(await p.locator('[data-action=authorize]').count(), 0)
  await shot(p, 'create')
  await action('test')
  await p.waitForSelector('[name=model][value="ds-chat"]')
  await p.click('.cnModel summary')
  await p.fill('[name=input_price]', '2.50')
  await shot(p, 'editor')
  await action('probe')
  assert.ok(!actions.includes('probe'))
  assert.match(await message(), /费用/)
  await action('probe')
  await p.waitForFunction(() => document.querySelector('.spaceFoot small').textContent === '测试通过')
  await action('save')
  await p.waitForSelector('[data-edit]')
  assert.equal(catalog.connections[0].models[0].input_price, 2.5)
  assert.ok(
    !(await p.evaluate(
      (s) =>
        (
          JSON.stringify(localStorage) +
          JSON.stringify(sessionStorage) +
          document.documentElement.outerHTML
        ).includes(s),
      secret,
    )),
  )
  await p.click('[data-edit]')
  assert.equal(await p.inputValue('#cnKey'), '')
  assert.ok(await p.evaluate(() => document.querySelector('#cnUrl').readOnly))
  assert.ok(!actions.includes('authorize'))
  const error = p.locator('#pilotModal .spaceError')
  const status = p.locator('#pilotModal .spaceFoot small')
  await p.fill('#cnLimit', '3')
  await p.evaluate(() => new Promise(requestAnimationFrame))
  assert.equal(await p.evaluate(() => document.activeElement.id), 'cnLimit')
  assert.equal(await p.inputValue('#cnKey'), '')
  failure = denied
  gate = Promise.withResolvers()
  await action('authorize')
  await status.filter({ hasText: '等待系统授权' }).waitFor()
  await p.dispatchEvent('[data-action=authorize]', 'click')
  await shot(p, 'authorizing')
  gate.resolve()
  await error.filter({ hasText: denied }).waitFor()
  assert.equal(actions.filter((x) => x === 'authorize').length, 1)
  assert.equal(await status.textContent(), '')
  await shot(p, 'denied')
  await action('authorize')
  await status.filter({ hasText: '已授权' }).waitFor()
  assert.equal(await error.textContent(), '')
  assert.equal(await p.inputValue('#cnLimit'), '3')
  await p.fill('#cnKey', replacement)
  assert.ok(await p.isDisabled('[data-action=authorize]'))
  failure = 'unexpected error: ' + replacement
  await action('save')
  await error.filter({ hasText: '请检查连接设置' }).waitFor()
  assert.equal(await status.textContent(), '')
  assert.equal(await p.inputValue('#cnKey'), '')
  assert.ok(await p.isDisabled('[data-action=save]'))
  assert.ok(await p.isEnabled('[data-action=authorize]'))
  assert.ok(!(await p.content()).includes(replacement))
  await p.fill('#cnKey', replacement)
  await action('save')
  await status.filter({ hasText: '已保存' }).waitFor()
  assert.equal(catalog.connections[0].limit, 3)
  assert.ok(!(await p.content()).includes(replacement))
  await p.click('[data-edit]')
  assert.equal(await p.inputValue('#cnKey'), '')
  await action('cancel')
  await tab('defaults')
  await picker('#cnActive').click()
  await row(/^DeepSeek$/).click()
  assert.ok(await refresh.isHidden())
  assert.equal(await p.locator('#cnDefault option[value=astra]').count(), 0)
  await effort('[data-role=prover]', /^ds-chat$/, /^高$/)
  assert.match(await message(), /api.deepseek.com/)
  await shot(p, 'defaults')
  assert.deepEqual(await p.locator('#pilotModal').boundingBox(), initialBox)
  assert.ok(await p.locator('.cnScroll').evaluate((el) => el.scrollHeight <= el.clientHeight + 1))
  await p.setViewportSize({ width: 365, height: 620 })
  await fit()
  await shot(p, 'narrow')
  await picker('[data-role=curator]').click()
  await listFits()
  await row(/^ds-chat$/).click()
  await listFits()
  await shot(p, 'levels')
  await row(/^最大$/).click()
  await action('defaults')
  await p.waitForFunction(() => document.querySelector('.spaceFoot small').textContent === '已保存')
  assert.equal(catalog.defaults.efforts.prover, 'high')
  await p.click('.cnBack')
  await p.click('.cnBack')
  await shot(p, 'mobile-nav')
  await tab('pilot')
  assert.ok(await p.isHidden('#pilotFloor'))
  await effort('#pilotModel', /^ds-chat$/, /^最大$/)
  await shot(p, 'pilot')
  assert.match(await message(), /api.deepseek.com/)
  assert.notEqual(settings.model, route)
  await p.click('.cnSavePilot')
  await p.waitForSelector('.cnSaved:has-text("已保存")')
  await p.keyboard.press('Escape')
  await p.waitForSelector('#pilotModal', { state: 'hidden' })
  assert.equal(settings.model, route)
  assert.equal(settings.effort, 'max')
  // A destination change needs explicit confirmation even when only the current chat is affected.
  Object.assign(settings, {
    session_model: 'astra',
    session_editable: false,
    transfer: { through: 2, previous: 'astra', version: 1 },
  })
  await home()
  await tab('pilot')
  await effort('#threadModel', /^ds-chat$/, /^高$/)
  assert.equal(settings.session_model, 'astra')
  assert.match(await message(), /旧附件/)
  await p.keyboard.press('Escape')
  await p.waitForSelector('#pilotModal', { state: 'hidden' })
  delete settings.transfer
  // Changing both pickers before confirming must save both choices.
  Object.assign(settings, { session_model: route, session_editable: true })
  await home()
  await tab('pilot')
  await fit()
  await effort('#pilotModel', /^ds-chat$/, /^高$/)
  await effort('#threadModel', /^ds-lite$/)
  if (await p.locator('#tnList').isVisible()) await row(/^自动$/).click()
  assert.equal(await p.inputValue('#threadModel'), second)
  assert.equal(settings.session_model, route)
  await p.click('.cnSavePilot')
  await p.waitForSelector('.cnSaved:has-text("已保存")')
  assert.equal(settings.session_model, second)
  assert.equal(settings.effort, 'high')
  await p.keyboard.press('Escape')
  await p.waitForSelector('#pilotModal', { state: 'hidden' })
  await p.setViewportSize({ width: 1050, height: 780 })
  await p.click('#pick')
  await p.click('#newProject')
  await p.waitForSelector('#intakeDestinations')
  assert.match(await p.innerText('#intakeDestinations'), /api.deepseek.com/)
  await p.click('#moreConfig')
  await p.click('#intakeModels [data-pack=uniform]')
  assert.equal(await p.inputValue('#intakeModels [name=prover]'), '')
  await p.click('#intakeModels [data-pack=system]')
  assert.equal(await p.inputValue('#intakeModels [name=prover]'), route)
  await p.setViewportSize({ width: 365, height: 680 })
  await p.locator('#intakeModels').scrollIntoViewIfNeeded()
  assert.ok(await p.locator('#intakeModels').evaluate((e) => e.scrollWidth <= e.clientWidth))
  await roleFits('#intakeModels')
  await shot(p, 'intake-pack')
  await p.setViewportSize({ width: 1050, height: 780 })
  await effort('select[name=manager]', /^ds-chat$/, /^高$/)
  assert.equal(await p.evaluate(() => JSON.parse(localStorage['tenon.intake.new']).efforts.manager), 'high')
  await p.fill('#intake [name=max_api_cents]', '5.21')
  assert.ok(await p.isHidden('#intake [name=min_remaining_percent]'))
  assert.equal(await p.evaluate(() => JSON.parse(localStorage['tenon.intake.new']).budget.max_api_cents), 521)
  Object.assign(models, {
    mismatch: true,
    default: 'astra',
    connection_version: catalog.version,
    active_host: 'https://api.deepseek.com',
    active_model: second,
  })
  await p.goto('http://tenon.test/?run=sample&settings=1')
  await p.click('[data-pane=roles]')
  await p.waitForSelector('.cnMismatch')
  assert.match(await p.innerText('.cnMismatch'), /api.deepseek.com/)
  assert.equal(adoptions, 0)
  assert.equal(await p.locator('#rolePane select[data-role]').count(), 0)
  await shot(p, 'adopt')
  await p.click('[data-save-models]')
  await p.waitForSelector('.cnMismatch', { state: 'detached' })
  assert.equal(adoptions, 1)
  models.next_account = 'deepseek:' + 'a'.repeat(20)
  await p.goto('http://tenon.test/?run=sample&settings=1')
  await p.click('[data-pane=roles]')
  assert.match(await p.innerText('#rolePane .modelPack'), /下次 DeepSeek · AAAAAA/)
  await effort('[data-role=manager]', /^ds-chat$/, /^最大$/)
  assert.match(await p.innerText('#rolePane .budgetFoot'), /api.deepseek.com/)
  await roleFits('#rolePane')
  await shot(p, 'project')
  await p.click('[data-save-models]')
  await p.waitForSelector('[data-save-models]', { state: 'hidden' })
  assert.equal(models.efforts.manager, 'max')
  assert.equal(models.roles.manager, route)
  await effort('[data-role=default]', /^ds-chat$/, /^高$/)
  assert.equal(await p.inputValue('[data-role=manager]'), route)
  assert.equal(await p.locator('[data-role=manager]').getAttribute('data-detail'), '最大')
  await p.click('#rolePane [data-pack=uniform]')
  assert.equal(await p.inputValue('[data-role=manager]'), '')
  assert.equal(await p.locator('[data-role=manager]').getAttribute('data-detail'), '高')
  await effort('[data-role=manager]', /^ds-lite$/)
  await p.click('[data-save-models]')
  await p.waitForSelector('[data-save-models]', { state: 'hidden' })
  assert.equal(models.default, route)
  assert.equal(models.efforts.default, 'high')
  assert.equal(models.roles.manager, second)
  await p.click('[data-pane=limits]')
  await p.click('[data-limit=max_api_cents] .limitRow')
  assert.ok(await p.isHidden('[data-limit=min_remaining_percent]'))
  await p.fill('#budget-max_api_cents', '12.34')
  await shot(p, 'budget')
  assert.match(await p.innerText('#preview-max_api_cents'), /API 单价/)
  await p.click('#limitPane [data-save]')
  assert.equal(await p.innerText('#limitPane [data-save]'), '确认保存')
  await p.click('#limitPane [data-save]')
  await p.waitForSelector('#limitPane [data-save]', { state: 'hidden' })
  assert.equal(budget.max_api_cents, 1234)
  Object.assign(models, {
    editable: false,
    mismatch: true,
    default: 'astra',
    roles: { owner: null, manager: null },
    efforts: {},
  })
  Object.assign(project, { state: 'completed', manageable: true })
  await p.goto('http://tenon.test/?run=sample&settings=1')
  await p.click('[data-pane=roles]')
  assert.equal(await p.locator('#rolePane .cnMismatch').count(), 0)
  assert.match(await p.innerText('#rolePane'), /已结束/)
  assert.match(await p.innerText('#rolePane'), /astra/)
  await roleFits('#rolePane')
  await shot(p, 'ended')
  await p.click('#rolePane [data-project=copy]')
  await p.waitForSelector('#createProject[open]')
  assert.equal(await p.inputValue('#commissionText'), 'Test claim')
  assert.equal(await p.inputValue('#intakeModels [name=default]'), catalog.defaults.model)
  assert.equal(adoptions, 1)
  const connection = catalog.connections[0]
  const original = { ...connection }
  connection.provider = 'opencode-go'
  catalog.next_account = 'opencode-go:' + 'b'.repeat(20)
  connection.base_url = 'https://opencode.ai/inference/go/openai/v1'
  await p.goto('http://tenon.test/')
  await home()
  await tab('pilot')
  await p.waitForSelector('#pilotFloor:visible')
  await p.keyboard.press('Escape')
  await p.click('#pick')
  await p.click('#newProject')
  await p.waitForSelector('#intakeDestinations')
  await p.click('#moreConfig')
  assert.match(await p.innerText('#intakeModels .modelPack'), /下次 OpenCode Go · BBBBBB/)
  await p.waitForSelector('#intake [name=min_remaining_percent]:visible')
  await p.setViewportSize({ width: 365, height: 680 })
  await p.locator('#intakeModels').scrollIntoViewIfNeeded()
  assert.ok(await p.locator('#intakeModels .modelPack').evaluate((e) => e.scrollWidth <= e.clientWidth))
  await shot(p, 'account-label')
  await p.click('#intakeModels [data-pilot=credentials]')
  await p.waitForSelector('#pilotModal [data-action=authorize]')
  await p.keyboard.press('Escape')
  await p.waitForSelector('#createProject[open]')
  await p.setViewportSize({ width: 1050, height: 780 })
  project.state = 'blocked'
  project.detail =
    '无法读取有效的订阅剩余额度（无法访问 OpenCode Go 凭据，请检查模型连接授权）。已保留进度，恢复时将重新查询。'
  await p.goto('http://tenon.test/?run=sample')
  await p.locator('#alert [data-pilot=credentials]').click()
  await p.waitForSelector('[data-action=authorize]')
  assert.equal(await p.inputValue('#cnKey'), '')
  await p.keyboard.press('Escape')
  Object.assign(connection, original)
  project.state = 'paused'
  project.detail = denied
  await p.goto('http://tenon.test/?run=sample')
  await p.locator('#alert [data-pilot=credentials]').click()
  await p.waitForSelector('[data-action=authorize]')
  assert.equal(await p.inputValue('#cnKey'), '')
  await p.keyboard.press('Escape')
  await p.setViewportSize({ width: 360, height: 620 })
  pilotError = denied
  await p.goto('http://tenon.test/?lang=en')
  await p.getByRole('button', { name: 'Manage connection' }).click()
  await p.waitForSelector('[data-action=authorize]')
  assert.equal(actions.filter((x) => x === 'authorize').length, 2)
  assert.equal(await p.inputValue('#cnKey'), '')
  await p.keyboard.press('Escape')
  assert.ok(await p.locator('#ownerError [data-pilot=retry]').isVisible())
  pilotError = '请在设置中登录 Codex'
  catalog.active = 'codex'
  catalog.codex_login = 'signed-out'
  catalog.defaults = { roles: {}, efforts: {}, model: 'astra' }
  catalog.choices = catalog.codex_choices
  await p.goto('http://tenon.test/?lang=en')
  await p.getByRole('button', { name: 'Manage connection' }).click()
  await p.getByRole('button', { name: 'Browser sign-in' }).waitFor()
  await fit()
  await shot(p, 'codex-signin-narrow')
  await p.keyboard.press('Escape')
  pilotError = ''
  await p.goto('http://tenon.test/?lang=en')
  await home()
  await tab('connections')
  await p.click('[data-edit]')
  await fit()
  failure = denied
  await p.getByRole('button', { name: 'Reauthorize' }).click()
  await error.filter({ hasText: 'Keychain access denied. Reauthorize' }).waitFor()
  await shot(p, 'denied-narrow')
  await action('delete')
  assert.ok(!actions.includes('delete'))
  failure = '无法删除旧密钥，请重新授权后重试'
  await action('delete')
  await error.filter({ hasText: 'Could not remove the old API key' }).waitFor()
  assert.equal(await status.textContent(), '')
  assert.equal(await p.innerText('[data-action=delete]'), 'Delete')
  await action('authorize')
  await status.filter({ hasText: 'Access granted' }).waitFor()
  await action('revoke')
  assert.ok(!actions.includes('revoke'))
  await action('revoke')
  await status.filter({ hasText: 'Revoked' }).waitFor()
  assert.equal(actions.filter((x) => x === 'revoke').length, 1)
  await p.click('[data-edit]')
  assert.equal(await p.locator('[data-action=revoke],[data-action=authorize]').count(), 0)
  assert.ok(await p.isDisabled('[data-action=save]'))
  await fit()
  await shot(p, 'revoked')
  await action('delete')
  await action('delete')
  await status.filter({ hasText: 'Deleted' }).waitFor()
  assert.equal(await p.locator('[data-edit]').count(), 0)
  assert.equal(actions.filter((x) => x === 'delete').length, 2)
  await action('new')
  await p.click('[data-storage=session]')
  await p.fill('#cnKey', secret)
  await action('test')
  await p.waitForSelector('[name=model][value="ds-chat"]')
  await action('save')
  await p.waitForSelector('[data-edit]')
  assert.equal(catalog.connections[0].storage, 'session')
  await p.click('[data-edit]')
  assert.ok(await p.isVisible('[data-action=revoke]'))
  assert.equal(await p.locator('[data-action=authorize]').count(), 0)
  await p.click('[data-storage=system]')
  assert.ok(await p.isDisabled('[data-action=save]'))
  await p.click('[data-storage=session]')
  assert.ok(await p.isEnabled('[data-action=save]'))
  await shot(p, 'session-narrow')
  for (const mode of ['session', 'system']) {
    Object.assign(catalog.connections[0], { storage: mode, has_key: mode === 'system' })
    catalog.key_store = 'wincred'
    await p.goto('http://tenon.test/?lang=en')
    await home()
    await tab('connections')
    await p.click('[data-edit]')
    assert.equal(await p.locator('[data-action=authorize]').count(), 0)
    assert.equal(await p.isDisabled('[data-action=save]'), mode === 'session')
    await fit()
  }
  // A saved model can disappear from the live list. Keep the pinned chat
  // visible and editable without switching either preference on refresh.
  catalog.codex_login = 'managed'
  Object.assign(settings, {
    model_override: 'astra',
    effort_override: 'ultra',
    session_model: 'astra',
    session_effort: 'ultra',
    session_editable: true,
  })
  await p.goto('http://tenon.test/?lang=en')
  await home()
  await tab('connections')
  await tab('defaults')
  await fit()
  failure = '未能刷新 Codex 模型，已保留原列表'
  await p.getByRole('button', { name: 'Refresh models' }).click()
  await error.filter({ hasText: 'Kept the previous list' }).waitFor()
  await shot(p, 'refresh-failed-en')
  await refresh.click()
  await status.filter({ hasText: 'Refreshed 2 models' }).waitFor()
  await fit()
  await p.click('.cnBack')
  await p.click('.cnBack')
  await tab('pilot')
  for (const picker of ['#pilotModel', '#threadModel']) {
    assert.equal(await p.inputValue(picker), 'astra')
    assert.equal(await p.getAttribute(picker, 'data-detail'), 'Ultra')
    assert.ok(await p.isEnabled(picker))
  }
  await shot(p, 'refresh-pilot-en')
  await picker('#threadModel').click()
  assert.equal(await row(/Unlisted/).getAttribute('aria-disabled'), 'true')
  assert.equal(await row(/^next$/).count(), 1)
  await p.keyboard.press('Escape')
  assert.equal(settings.session_model, 'astra')

  // Both old and current checkpoints use in-place repair and stay on the same
  // project without changing preferences, switching models or resuming by themselves.
  const failureRun = (detail) => {
    const events = run.events.slice(0, 6)
    const add = (kind, data) => events.push({ kind, data, id: events.length + 1, time: events[0].time })
    add('model_service_paused', { category: 'unsupported_protocol' })
    add('state', { state: 'failed', detail })
    Object.assign(project, {
      state: 'failed',
      detail,
      delivery: null,
      actions: ['resume'],
      events,
      event_count: events.length,
    })
  }
  incompatible = true
  failureRun('模型服务异常，已停止新请求。恢复后可用 resume 续跑 (unsupported_protocol)')
  await p.setViewportSize({ width: 1160, height: 720 })
  await p.goto('http://tenon.test/?run=sample&panel=journal')
  await p.locator('#historyList').getByText('Codex CLI 不兼容', { exact: true }).first().waitFor()
  assert.doesNotMatch(await p.innerText('#historyList'), /unsupported_protocol|等待已发出的请求返回/)
  await shot(p, 'protocol-old')
  await p.getByRole('button', { name: /更新运行环境/ }).click()
  await p.locator('#package-codex [data-do=install-codex]').click()
  await p.waitForSelector('#package-codex .ops[data-status=ready]')
  assert.ok(!new URL(p.url()).searchParams.has('setup'))
  await p.keyboard.press('Escape')
  await p.waitForSelector('#sheet.journal')
  await p.locator('#dock [data-studio=resume]').filter({ hasText: '继续证明' }).waitFor()
  assert.equal(new URL(p.url()).searchParams.get('run'), 'sample')
  await p.setViewportSize({ width: 320, height: 620 })
  failureRun('本机 Codex CLI 不支持会话归属校验，请更新运行环境后继续 (unsupported_protocol)')
  for (const ready of [true, false]) {
    onboarding = ready
    await p.goto('http://tenon.test/?lang=en&run=sample')
    const alert = p.locator('#alert button')
    await alert.waitFor()
    assert.match(await alert.innerText(), ready ? /Update environment/ : /Update local CLI/)
    assert.equal(await alert.evaluate((el) => el.scrollWidth <= el.clientWidth), true)
    assert.equal(await p.locator('#alert [data-action=setupCodex]').count(), Number(ready))
    await shot(p, 'protocol-small-' + ready)
    if (ready) {
      await alert.click()
      await p.waitForSelector('#package-codex .ops[data-status=ready]')
      assert.ok(!new URL(p.url()).searchParams.has('setup'))
      await fit()
      await p.keyboard.press('Escape')
      await p.locator('#dock [data-studio=resume]').filter({ hasText: 'Resume proof' }).waitFor()
    }
  }
  assert.deepEqual(errors, [])
  console.log(
    'Connections, model refresh, secret handling, defaults, Pilot, project roles and CNY caps passed',
  )
} finally {
  await browser.close()
}
