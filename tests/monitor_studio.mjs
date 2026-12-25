import { chinesePage } from './locale.mjs'
// Exercise the local interactive monitor with a real journal and a deterministic
// stdio peer. No credentials, external services or user projects are needed.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright'
import { setTimeout as delay } from 'node:timers/promises'
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const cwd = fileURLToPath(new URL('../', import.meta.url))
const home = realpathSync(mkdtempSync(join(tmpdir(), 'tenon-studio-')))
const peer = join(home, 'peer')
const env = {
  ...process.env,
  TENON_CODEX: peer,
  TENON_HOME: home,
  PYTHONPATH: [join(cwd, 'tests'), process.env.PYTHONPATH].filter(Boolean).join(':'),
}
const python = (...args) =>
  execFileSync(process.env.PYTHON || 'python3', ['-B', ...args], {
    cwd,
    env,
    encoding: 'utf8',
    timeout: 15000,
  })
const cli = (...args) => JSON.parse(python('-m', 'tenon_runtime', '--json', '--home', home, ...args))
let browser,
  server,
  id,
  ended = false
try {
  python(
    '-c',
    `
from web_fixtures import PEER
from pathlib import Path
import os,shlex,sys
# This fixture exercises the legacy studio of an existing workspace.
# An empty runs directory is also created when browsing examples on first launch.
(Path(os.environ['TENON_HOME']) / 'preferences.json').write_text(
    '{"preset":"balanced","max_agents":2,"max_turns":100,"lean_slots":0}'
)
path=Path(os.environ['TENON_CODEX'])
path.write_text('#!/bin/sh\\nexec '+shlex.join([sys.executable,'-u','-c',PEER,str(path.with_name('held'))]))
path.chmod(0o700)`,
  )
  server = cli('monitor', '--interactive', '--port', '0', '--detach')
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  const p = await chinesePage(browser, { viewport: { width: 1160, height: 800 }, reducedMotion: 'reduce' })
  p.setDefaultTimeout(12500)
  const errors = [],
    actions = []
  p.on('pageerror', (err) => errors.push(err.message))
  // This peer speaks the legacy Owner protocol. The current service and
  // its project-independent assistant are tested in monitor_workspace.mjs.
  await p.route('**/api/capabilities', (r) => r.fulfill({ json: { interactive: true } }))
  p.on('request', (r) => {
    if (r.url().endsWith('/action')) actions.push(r.postDataJSON())
  })
  await p.goto(server.url)
  await p.click('.firstProject button')
  assert.ok(await p.isDisabled('#createSubmit'))
  await p.fill('#commissionText', '请证明自然数加法结合律。')
  assert.equal(await p.inputValue('#projectTitle'), '自然数加法结合律')
  await p.fill('#projectTitle', '独立实验')
  await p.fill('#commissionText', '请确认任务范围。')
  assert.equal(await p.inputValue('#projectTitle'), '独立实验')
  await p.click('#moreConfig')
  assert.ok(!(await p.isChecked('#evaluateOnCompletion')))
  await p.check('#evaluateOnCompletion')
  await p.click('#moreConfig')
  python(
    '-c',
    `
from pathlib import Path
from tenon_runtime.protocol import basic_workspace, DEFAULT_TOOLCHAIN
import os
home=Path(os.environ['TENON_HOME'])
basic_workspace(home,DEFAULT_TOOLCHAIN)
(home/'main').rename(home/'Example')
(home/'results').mkdir()
docs=home/'docs'
(docs/'.lake').mkdir(parents=True)
(docs/'.lake'/'skip.lean').write_text('ignored')
for name in ('main.tex', 'note.md', 'skip.docx'):
    (docs/name).write_text('参考资料')
`,
  )
  await p.setInputFiles('#documentsFolder', join(home, 'docs'))
  await p.waitForSelector('#intakeFolder[open]')
  assert.equal(await p.locator('#intakeFolder input').count(), 2)
  await p.click('#intakeFolder .primary')
  await p.waitForSelector('#attached [data-main]')
  const target = await p.textContent('[data-preview="1"]')
  await p.click('[data-main="1"]')
  assert.equal(await p.textContent('[data-preview="0"]'), target)
  await p.click('[data-preview="0"]')
  assert.match(await p.textContent('#attached pre'), /参考资料/)
  await p.click('#clearCreate')
  assert.ok(await p.isDisabled('#createSubmit'))
  assert.ok(!(await p.isChecked('#evaluateOnCompletion')))
  await p.click('#undoClear')
  assert.equal(await p.locator('#attached .intakeFile').count(), 2)
  await p.reload()
  await p.click('.firstProject button')
  assert.equal(await p.inputValue('#projectTitle'), '独立实验')
  assert.ok(await p.isChecked('#evaluateOnCompletion'))
  assert.equal(await p.locator('#attached [data-missing]').count(), 2)
  assert.ok(await p.isDisabled('#createSubmit'))
  await p.click('#attached [data-remove="0"]')
  await p.click('#attached [data-remove="0"]')
  const file = (name) => ({ name, mimeType: 'text/plain', buffer: Buffer.from('补充材料') })
  await p.setInputFiles('#documents', [file('损坏的文件.pdf'), file('说明.md')])
  await p.waitForSelector('#attached .intakeFile')
  assert.match(await p.textContent('#intakeError'), /PDF 文件无效/)
  await p.setInputFiles('#documents', [file('目标.tex')])
  await p.click('#addEnv')
  assert.ok(await p.isDisabled('#createSubmit'))
  await p.fill('#envPath', './invalid')
  await p.click('#createSubmit')
  await p.waitForSelector('#intakeError:not(:empty)')
  await p.fill('#envPath', join(home, 'Example'))
  await p.click('#addEnv')
  await p.waitForSelector('#envField', { state: 'hidden' })
  assert.match(await p.textContent('#envSummary'), /Example/)
  // New commissions always use Tenon's managed runs directory. The former
  // custom save-location control is intentionally absent.
  assert.equal(await p.locator('#addLocation,#storagePath').count(), 0)
  await p.click('#moreConfig')
  await p.fill('#extraConfig input[name=max_turns]', '100')
  await p.click('#moreConfig')
  assert.equal(await p.locator('#concurrency option').count(), 4)
  assert.equal(await p.locator('#leanSlots').count(), 0)
  await p.selectOption('#concurrency', '2')
  assert.equal(await p.inputValue('#proofStrategy'), 'auto')
  assert.deepEqual(await p.locator('#proofMode input').evaluateAll((list) => list.map((e) => e.value)), [
    'economy',
    'fast',
  ])
  assert.equal(await p.inputValue('#proofMode :checked'), 'economy')
  await p.check('#proofMode input[value=fast]')
  assert.equal(await p.inputValue('#proofMode :checked'), 'fast')
  await p.check('#proofMode input[value=economy]')
  if (process.env.SCREENSHOTS) await p.screenshot({ path: process.env.SCREENSHOTS + '/intake.png' })
  await p.selectOption('#proofStrategy', 'grouped')
  // Lose the first acknowledgement after the server prepared the project.
  let prepared
  await p.route(
    '**/api/projects',
    async (route) => {
      const first = await route.fetch()
      prepared = (await first.json()).id
      await route.abort()
    },
    { times: 1 },
  )
  await p.click('#createSubmit')
  await p.waitForSelector('#intakeError:not(:empty)')
  assert.ok(prepared)
  await p.click('#createSubmit')
  await p.waitForSelector('#ownerChat')
  id = new URL(p.url()).searchParams.get('run')
  assert.equal(id, prepared)
  const info = () =>
    JSON.parse(
      python(
        '-c',
        `
import json,sys
from tenon_runtime.state import Journal
from pathlib import Path
print(json.dumps(Journal.select(Path(sys.argv[1]),sys.argv[2]).info()))`,
        home,
        id,
      ),
    )
  const created = info()
  assert.equal(created.config.max_turns, 100)
  assert.equal(created.config.environment, join(home, 'Example'))
  assert.ok(created.source.startsWith(join(home, 'runs', id)))
  assert.equal(created.config.codex, peer)
  assert.equal(created.config.max_agents, 2)
  assert.equal(created.config.strategy, 'grouped')
  assert.equal(created.config.evaluate_on_completion, true)
  assert.equal(created.config.mode, 'economy')
  assert.equal(created.state, 'paused')
  assert.equal(await p.textContent('#runElapsed'), '00:00:00')
  await p.click('.requestHead [data-project="edit"]')
  await p.waitForSelector('#createProject[open]')
  assert.equal(await p.locator('#addLocation,#storagePath').count(), 0)
  assert.ok(await p.isChecked('#evaluateOnCompletion'))
  assert.equal(await p.inputValue('#envPath'), join(home, 'Example'))
  await p.fill('#commissionText', '请确认任务范围，然后等待。')
  await p.click('#createSubmit')
  await p.waitForSelector('#createProject', { state: 'hidden' })
  assert.equal(info().config.request, '请确认任务范围，然后等待。')
  await p.waitForFunction(() => document.querySelector('#requestText')?.value.includes('然后等待'))
  assert.equal(new URL(p.url()).searchParams.get('run'), id)
  await p.click('#modeShortcut.economy')
  await p.waitForSelector('[data-mode=economy][aria-pressed=true]')
  assert.equal(await p.locator('#modePane [data-mode]').count(), 2)
  await p.click('[data-mode=fast]')
  await p.waitForSelector('[data-mode=fast][aria-pressed=true]')
  const resize = async (field, choice, expected) => {
    const change = p.waitForRequest((r) => r.url().endsWith('/api/projects/update'))
    await p.getByRole('combobox', { name: field, exact: true }).click()
    await p.getByRole('option', { name: choice, exact: true }).click()
    assert.deepEqual((await change).postDataJSON(), { id, changes: expected })
    await p.waitForFunction(
      (choice) =>
        [...document.querySelectorAll('#pmLimit .tnChoice')].some(
          (el) => !el.disabled && el.textContent === choice,
        ),
      choice,
    )
  }
  await p.route(
    '**/api/projects/update',
    (r) => r.fulfill({ status: 409, json: { error: '项目状态已变' } }),
    { times: 1 },
  )
  await p.getByRole('combobox', { name: '模型并发', exact: true }).click()
  await p.getByRole('option', { name: '8', exact: true }).click()
  await p.waitForSelector('#modePane p:has-text("项目状态已变")')
  assert.equal(await p.getByRole('combobox', { name: '模型并发', exact: true }).textContent(), '2')
  await resize('模型并发', '8', { max_agents: 8 })
  await resize('Lean 并发', '3', { lean_slots: 3 })
  await resize('核验时限', '1 小时', { verify_timeout: 3600 })
  assert.equal(info().config.verify_timeout, 3600)
  await resize('核验时限', '自动', { verify_timeout: 0 })
  if (process.env.SCREENSHOTS) await p.screenshot({ path: process.env.SCREENSHOTS + '/modes.png' })
  assert.equal(info().config.max_agents, 8)
  assert.equal(info().config.lean_slots, 3)
  await resize('Lean 并发', '自动', { lean_slots: 0 })
  await resize('模型并发', '2', { max_agents: 2 })
  assert.equal(info().config.mode, 'fast')
  assert.equal(info().config.strategy, 'grouped')
  assert.equal(info().state, 'paused')
  await p.click('[data-dismiss]')
  await p.waitForSelector('#modeShortcut.fast')
  assert.match(await p.textContent('.requestMeta'), /说明.md.*目标.tex/s)
  assert.match(await p.textContent('#dock'), /开始/)
  await p.click('#ownerChat')
  assert.match(await p.innerText('#ownerMode'), /模型额度/)
  await p.click('[data-studio=suggest]')
  assert.equal(await p.inputValue('#ownerText'), '当前进展如何？')
  await p.fill('#ownerText', '咨询')
  await p.press('#ownerText', 'Shift+Enter')
  await p.click('#journal')
  await p.click('#ownerChat')
  assert.equal(await p.inputValue('#ownerText'), '咨询\n')
  await p.setInputFiles('#ownerFiles', [file('补充甲.md')])
  await p.press('#ownerText', 'Enter')
  await p.waitForSelector('.streaming strong:has-text("仅回答")')
  await p.waitForSelector('.streaming:has-text("本轮问题")')
  await p.waitForSelector('.ownerLine .chatBody:not(.streaming)')
  await p.waitForSelector('.sentFile:has-text("补充甲.md")')
  assert.match(await p.textContent('.ownerLine'), /仅回答本轮问题/)
  assert.equal(info().state, 'paused')
  await p.click('#close')
  await p.click('#dock [data-studio=resume]')
  await p.click('#dock [data-studio=owner]:has-text("待确认")')
  await p.fill('.decisionBox textarea', '按原范围')
  await p.click('[data-studio=approve]')
  await p.waitForSelector('#dock [data-studio=resume]')
  assert.equal(info().state, 'paused')
  await p.click('#dock [data-studio=resume]')
  await p.waitForSelector('#dock [data-studio=pause]')
  // The pause button appears before a turn starts. Drain must see an in-flight turn.
  const held = join(home, 'held')
  const deadline = Date.now() + 12500
  while (!existsSync(held) && Date.now() < deadline) await delay(25)
  assert.ok(existsSync(held), 'Expected the local Owner peer to start its second turn')
  await p.fill('#ownerText', '本轮补充')
  await p.click('#sendOwner')
  await p.waitForSelector('.ownerStatus')
  await p.click('#moreRun')
  await p.click('[data-studio=drain]')
  await p.waitForSelector('.closing:has-text("交接中")')
  await p.click('#moreRun')
  await p.click('#runMenu [data-studio=pause]')
  await p.waitForSelector('#dock [data-studio=resume]')
  assert.equal(info().state, 'paused')
  await p.click('#moreRun')
  await p.click('[data-studio=stop]')
  await p.click('[data-studio=cancelStop]')
  assert.equal(info().state, 'paused')
  await p.click('#moreRun')
  await p.click('[data-studio=stop]')
  await p.click('[data-studio=confirmStop]')
  await p.waitForSelector('#moreRun', { state: 'hidden' })
  assert.equal(info().state, 'stopped')
  ended = true
  await p.click('[data-studio=askAgain]')
  assert.equal(await p.inputValue('#ownerText'), '本轮补充')
  assert.deepEqual(
    actions.map((a) => a.action),
    ['chat', 'resume', 'approve', 'resume', 'chat', 'drain', 'pause', 'stop'],
  )
  await p.setViewportSize({ width: 375, height: 704 })
  await p.click('#pick')
  const pickAction = async (action) => {
    await p.hover('.pmItem')
    await p.click('.pmMore')
    await p.click('#projectMenu:popover-open [data-project=' + action + ']')
    await p.waitForSelector('#projectMenu:popover-open', { state: 'detached' })
  }
  await pickAction('copy')
  await p.waitForSelector('#createProject[open]')
  assert.equal(await p.inputValue('#commissionText'), '请确认任务范围，然后等待。')
  assert.equal(await p.locator('#attached .intakeFile').count(), 2)
  assert.equal(await p.locator('#addLocation,#storagePath').count(), 0)
  assert.ok(!(await p.isChecked('#useVerified')))
  await p.click('#moreConfig')
  assert.ok(await p.isChecked('#evaluateOnCompletion'))
  assert.ok(await p.locator('.intakeEvaluation').evaluate((el) => el.scrollWidth <= el.clientWidth))
  if (process.env.SCREENSHOTS)
    await p.screenshot({ path: process.env.SCREENSHOTS + '/assessment-mobile.png' })
  await p.click('#closeCreate')
  await p.click('#newProject')
  await p.waitForSelector('#commissionText')
  assert.equal(await p.inputValue('#commissionText'), '')
  assert.ok(!(await p.isChecked('#evaluateOnCompletion')))
  assert.deepEqual(await p.locator('#proofMode .modeChoice').allInnerTexts(), ['经济', '效率'])
  assert.equal(
    await p.evaluate(
      () =>
        document.body.scrollWidth <= innerWidth &&
        document.querySelector('#createProject').scrollWidth <= innerWidth,
    ),
    true,
  )
  await p.click('#closeCreate')
  await pickAction('rename')
  await p.fill('#projectDialog input', '窄屏重命名')
  await p.click('#projectDialog [type=submit]')
  await p.waitForSelector('.choice:has-text("窄屏重命名")')
  for (const [action, filter] of [
    ['favorite', 'star'],
    ['archived', 'archive'],
    ['archived', 'all'],
  ]) {
    await pickAction(action)
    await p.waitForSelector('#projectDialog', { state: 'hidden' })
    await p.click('[data-filter=' + filter + ']')
    await p.waitForSelector('#choices .choice:has-text("窄屏重命名")')
    const tools = p.locator('#choices .pmTools')
    assert.equal(await tools.locator('[data-project=favorite]').getAttribute('aria-pressed'), 'true')
    assert.equal(
      await tools.locator('[data-project=archived]').getAttribute('aria-pressed'),
      String(filter === 'archive'),
    )
  }
  await pickAction('summary')
  await p.waitForSelector('#projectDialog table')
  assert.ok(
    await p.evaluate(
      () => document.querySelector('#projectDialog').getBoundingClientRect().right <= innerWidth,
    ),
  )
  await p.keyboard.press('Escape')
  assert.equal(info().state, 'stopped')
  assert.deepEqual(errors, [])
  console.log('Interactive intake, Owner chat, decision, start, pause, stop and mobile layout OK')
} finally {
  if (browser) await browser.close()
  if (id && !ended)
    try {
      cli('stop', '--run', id)
    } catch {}
  if (server) process.kill(server.pid, 'SIGTERM')
  rmSync(home, { force: true, recursive: true })
}
