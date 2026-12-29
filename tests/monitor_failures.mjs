// Browser and projection checks with fabricated events and no live workspace.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
import { chinesePage } from './locale.mjs'
import { run, parallel } from './monitor_timeline.mjs'
import { project, failureText } from '../tenon_panel/web/model.js'
import { flow, taskOutcome, logMatches } from '../tenon_panel/web/flow.js'

const detail = '模型任务暂挂 job-private-555。可用 resume 续跑。Codex turn timed out'
const sample = {
  ...structuredClone(run),
  events: run.events.slice(0, parallel),
  id: 'sample',
  delivery: null,
  state: 'failed',
  detail,
  interactive: false,
  actions: ['resume'],
  failure_code: 'timeout',
}
function add(state, d = '') {
  const id = sample.events.length + 1
  sample.events.push({
    id,
    time: sample.events[0].time,
    kind: state === 'start' ? 'start' : 'state',
    data: state === 'start' ? {} : { state, detail: d },
  })
  sample.event_count = id
  return id
}
const stop = add('failed', detail)
const hidden = /job-private|Codex turn|resume|待派工/
let f = project(sample)
assert.equal(f.failure.text, '模型请求超时。')
assert.equal(project({ ...sample, interactive: true }).failure.text, '模型请求超时，请检查网络后继续运行。')
assert.equal(f.failure.event, stop)
let tasks = flow(sample, f).tasks
const affected = tasks.filter((x) => x.halt?.event === stop)
assert.ok(affected.length > 0)
for (const t of affected) assert.deepEqual(taskOutcome(t, f), { label: '已中断', text: '', refs: [] })
assert.deepEqual(
  logMatches(f, tasks, 'failed', null, () => null)
    .filter((x) => x.event.id === stop)
    .map((x) => x.body),
  ['模型请求超时。'],
)
for (const [value, code] of [
  ['请在设置中登录 Codex', 'credentials'],
  ['Lean 核验超时', 'check-timeout'],
  ['核验未通过', 'verification'],
  ['sqlite3.OperationalError: disk I/O error', 'io'],
  ['SECRET JOB-FX /private/path', 'unknown'],
  ['usage_limit', 'quota'],
  ['模型回复格式异常', 'response'],
]) {
  const m = failureText('failed', value, { resume: true })
  assert.equal(code, m.kind)
  assert.doesNotMatch(m.text, /SECRET|JOB-|private|quota|sqlite3/)
}
assert.equal(failureText('paused', '用户主动暂停'), null)
assert.equal(failureText('blocked', '本轮已用完 2 次模型调用'), null)
assert.equal(
  failureText('failed', 'unexpected condition', { resume: true }).text,
  '运行中断，暂时无法确定原因。',
)
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  const p = await chinesePage(browser, { viewport: { width: 1120, height: 765 }, reducedMotion: 'reduce' })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(4800)
  await p.route('**/*', (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/runs')
      return route.fulfill({
        json: [{ id: 'sample', state: sample.state, failure_code: sample.failure_code }],
      })
    if (path === '/api/runs/sample') return route.fulfill({ json: sample })
    if (path.startsWith('/api/')) return route.fulfill({ json: { blocks: [] } })
    const name = path === '/' ? 'index.html' : path.slice(1)
    if (!/^[a-z0-9]+\.(html|css|js|svg)$/.test(name)) return route.abort()
    const ext = { html: 'text/html', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml' }
    return route.fulfill({
      body: readFileSync(new URL('../tenon_panel/web/' + name, import.meta.url)),
      contentType: ext[name.split('.').at(-1)] + '; charset=utf-8',
    })
  })
  const once = async () => {
    const body = await p.innerText('body')
    assert.doesNotMatch(body, /job-private|Codex turn timed out|可用 resume 续跑/)
    assert.equal(body.split('模型请求超时').length, 2, body.slice(0, 460))
  }
  await p.goto('http://tenon.test/?run=sample')
  await p.locator('#alert').getByText('模型请求超时。').waitFor()
  await once()
  await p.click('#journal')
  const row = p.locator('#task-' + stop)
  await row.waitFor()
  assert.doesNotMatch(await row.innerText(), hidden)
  await once()
  if (process.env.SCREENSHOTS)
    await p.locator('#sheet').screenshot({ path: process.env.SCREENSHOTS + '/timeout.png' })
  await row.locator('.taskHeader').click()
  await once()
  await p.click('#logFind')
  await p.fill('#logTools input', '模型请求超时')
  await p.locator('.logHit').first().waitFor()
  await once()
  await p.keyboard.press('Escape')
  const start = add('start')
  const restarted = add('running')
  sample.state = 'running'
  sample.detail = ''
  delete sample.failure_code
  assert.doesNotMatch(project(sample, stop).failures.get(stop).text, /恢复/)
  assert.doesNotMatch(project(sample, start).failures.get(stop).text, /恢复/)
  assert.match(project(sample, restarted).failures.get(stop).text, /已恢复运行/)
  assert.equal(project(sample, restarted).failure, null)
  const terminal = add('failed', '未知的短语 ABC')
  sample.state = 'failed'
  sample.detail = '未知的短语 ABC'
  f = project(sample)
  assert.equal(f.failures.size, 2)
  assert.equal(f.failure.kind, 'unknown')
  assert.equal(f.failure.event, terminal)
  assert.match(f.failures.get(stop).text, /已恢复运行/)
  assert.doesNotMatch(f.failure.text, /ABC|网络|恢复/)
  await p.goto('http://tenon.test/?run=sample&panel=journal')
  await p.locator('#task-' + terminal).waitFor()
  await once()
  assert.match(await p.innerText('#historyList'), /模型请求超时，已恢复运行/)
  assert.doesNotMatch(await p.innerText('#historyList'), /未知的短语 ABC/)
  assert.deepEqual(errors, [])
  console.log('Failure grouping, search, independent recurrence, live and replay messaging passed')
} finally {
  await browser.close()
}
