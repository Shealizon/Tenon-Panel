// Two tabs in one browser profile. The listener and all drafts are disposable.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { taskChanges } from '../tenon_panel/web/intake_draft.js'

const deltas = (a, b) => taskChanges(a, b).map((pair) => pair.map(([, text]) => text))
assert.deepEqual(deltas('A\none\nB\ntwo\nC', 'α\none\nβ\ntwo\nγ'), [
  ['A', 'α'],
  ['B', 'β'],
  ['C', 'γ'],
])
assert.deepEqual(deltas('A\nB', 'A\nX\nB'), [['', 'X\n']])
assert.deepEqual(deltas('𝔸 x', '𝔹 x'), [['𝔸', '𝔹']])
assert.deepEqual(deltas('A B', 'AB'), [[' ', '']])
const long = 'a'.repeat(24999)
assert.deepEqual(deltas(long + '2' + long, long + '3' + long), [['2', '3']])

const home = mkdtempSync(join(tmpdir(), 'intake-drafts-'))
const server = spawn(
  process.env.PYTHON || 'python3',
  [
    '-B',
    '-u',
    '-c',
    `
from pathlib import Path
import os
from tenon_panel.server import listener
with listener(Path(os.environ['TENON_HOME']), 0, interactive=True) as s:
    print(s.server_port)
    s.serve_forever()`,
  ],
  {
    env: { ...process.env, TENON_HOME: home, TENON_CODEX: 'false', TENON_FEEDBACK_HOME: 'local' },
    stdio: ['ignore', 'pipe', 'inherit'],
  },
)
let browser
try {
  const port = String((await once(server.stdout, 'data'))[0]).trim()
  const url = 'http://127.0.0.1:' + port
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  const ctx = await browser.newContext({ viewport: { width: 1120, height: 790 }, reducedMotion: 'reduce' })
  ctx.setDefaultTimeout(6200)
  await ctx.addInitScript(() => {
    if (location.protocol === 'http:') localStorage.setItem('tenon.language', 'zh-CN')
  })
  const errors = []
  ctx.on('weberror', (e) => errors.push(e.error().message))
  await ctx.route('**/api/capabilities', (r) => r.fulfill({ json: { interactive: true, connections: true } }))
  await ctx.route('**/api/connections', (r) =>
    r.fulfill({
      json: {
        active: 'codex',
        choices: ['sample'],
        defaults: { model: 'sample', roles: {}, efforts: {} },
        connections: [],
      },
    }),
  )
  const submitted = []
  let finish
  await ctx.route('**/api/projects', async (route) => {
    submitted.push(route.request().postDataJSON())
    await new Promise((resolve) => {
      finish = resolve
    })
    await route.fulfill({ json: { id: 'isolated' } })
  })
  const a = await ctx.newPage()
  const b = await ctx.newPage()
  const open = async (page) => {
    await page.click('.firstProject button')
    await page.waitForSelector('#createProject[open]')
  }
  const close = (page) => page.click('#closeCreate')
  const read = (page) =>
    page.evaluate(async () =>
      navigator.locks.request('tenon.intake.new', () => JSON.parse(localStorage.getItem('tenon.intake.new'))),
    )
  const file = { name: 'report.tex', mimeType: 'text/plain', buffer: Buffer.from('Private document source') }
  await a.goto(url)
  await open(a)
  await a.fill('#commissionText', 'First draft')
  await a.setInputFiles('#documents', file)
  await a.waitForSelector('#attached .intakeFile')
  assert.doesNotMatch(JSON.stringify(await read(a)), /Private document/)
  await b.goto(url)
  await open(b)
  await b.waitForSelector('[data-missing]')
  await b.fill('#projectTitle', 'Gamma v2')
  await close(b)
  await b.reload()
  await open(b)
  assert.equal(await b.inputValue('#projectTitle'), 'Gamma v2')
  await close(b)
  await a.fill('#commissionText', 'Changed only the task')
  const saved = await read(a)
  assert.equal(saved.title, 'Gamma v2')
  assert.equal(saved.problem, 'Changed only the task')
  assert.equal(await a.locator('[data-missing]').count(), 0)
  await open(b)
  assert.equal(await b.inputValue('#commissionText'), saved.problem)
  await b.reload()
  await open(b)
  assert.equal(await b.inputValue('#projectTitle'), saved.title)
  assert.equal(await b.inputValue('#commissionText'), saved.problem)
  // Same-field edits must not overwrite one another, including during review.
  await b.fill('#projectTitle', '<b>Other tab</b>')
  await read(b)
  await a.fill('#projectTitle', 'This tab')
  await a.waitForSelector('#draftConflict')
  assert.equal((await read(a)).title, '<b>Other tab</b>')
  assert.ok(await a.isDisabled('#createSubmit'))
  await close(a)
  await open(a)
  assert.equal(await a.inputValue('#projectTitle'), 'This tab')
  await a.setViewportSize({ width: 375, height: 667 })
  await a.click('#compareDraft')
  assert.match(await a.innerText('#draftChanges'), /<b>Other tab<\/b>/)
  assert.equal(await a.locator('#draftChanges b').count(), 0)
  assert.doesNotMatch(await a.innerText('#draftChanges'), /Private document|report.tex/)
  assert.ok(await a.locator('#draftConflict').evaluate((el) => el.scrollWidth <= el.clientWidth))
  await b.fill('#projectTitle', 'Newer still')
  await read(b)
  await a.click('#keepDraft')
  assert.equal((await read(a)).title, 'Newer still')
  assert.ok(await a.isHidden('#draftChanges'))
  await a.click('#compareDraft')
  assert.match(await a.innerText('#draftChanges'), /Newer still/)
  await a.click('#keepDraft')
  assert.equal((await read(a)).title, 'This tab')
  // Long common context must not bury the actual choice in either scroll area.
  const common = '共同的背景说明。'.repeat(5).concat('\n').repeat(7)
  const mine = common + '只核对三页初稿定理 2。'
  const incoming = common + '只核对六页修订稿定理 3。'
  await b.fill('#commissionText', incoming)
  assert.equal((await read(b)).title, 'This tab')
  await a.fill('#commissionText', mine)
  await a.waitForSelector('#draftConflict')
  const editor = a.locator('#commissionText')
  await editor.evaluate((el) => el.setSelectionRange(3, 5))
  await a.click('#compareDraft')
  const changes = a.locator('#draftChanges')
  assert.deepEqual(await changes.locator('mark').allTextContents(), ['三页初稿定理 2', '六页修订稿定理 3'])
  assert.ok(
    await changes.evaluate((el) => {
      const box = el.getBoundingClientRect()
      return [...el.querySelectorAll('mark')].every((mark) => {
        const b = mark.getBoundingClientRect()
        return b.top >= box.top && b.bottom <= box.bottom
      })
    }),
  )
  assert.doesNotMatch(await changes.innerText(), /共同的背景/)
  await changes.locator('summary').click()
  assert.deepEqual(await changes.locator('details .draftDifference > div').allTextContents(), [
    mine,
    incoming,
  ])
  assert.deepEqual(await editor.evaluate((el) => [el.value, el.selectionStart, el.selectionEnd]), [
    mine,
    3,
    5,
  ])
  assert.equal((await read(a)).problem, incoming)
  await a.fill('#commissionText', common + '只核对<img src=x>。')
  assert.ok(await changes.isHidden())
  await a.click('#compareDraft')
  assert.equal(await changes.locator('img').count(), 0)
  assert.match(await changes.innerText(), /<img src=x>/)
  await a.click('#takeDraft')
  await a.waitForSelector('#draftConflict', { state: 'hidden' })
  assert.equal(await a.inputValue('#commissionText'), incoming)
  await a.fill('#commissionText', 'Independent text')
  await read(a)
  assert.equal(await a.locator('[data-missing]').count(), 0)
  // A clear must be final unless intentionally undone.
  await a.click('#clearCreate')
  await a.click('#undoClear')
  assert.equal(await a.inputValue('#commissionText'), 'Independent text')
  assert.equal(await a.locator('[data-missing]').count(), 0)
  await a.click('#clearCreate')
  await a.waitForSelector('#undoClear')
  await close(a)
  await open(a)
  assert.equal(await a.inputValue('#commissionText'), '')
  assert.equal(await a.innerText('#draftLabel'), '')
  assert.ok(await a.isDisabled('#createSubmit'))
  assert.equal(await read(a), null)
  await a.reload()
  await open(a)
  assert.equal(await a.innerText('#draftLabel'), '')
  await b.fill('#commissionText', 'Stale tab')
  await b.waitForSelector('#draftConflict')
  assert.ok(await b.isHidden('#compareDraft'))
  assert.equal(await read(a), null)
  await b.click('#takeDraft')
  await b.waitForSelector('#draftConflict', { state: 'hidden' })
  // Save from both tabs against the same empty baseline. Independent edits
  // survive regardless of which lock is granted first.
  await Promise.all([
    a.fill('#commissionText', 'Simultaneous task'),
    b.fill('#projectTitle', 'Concurrent title'),
  ])
  const merged = await read(a)
  assert.equal(merged.problem, 'Simultaneous task')
  assert.equal(merged.title, 'Concurrent title')
  await close(a)
  await open(a)
  // Force a navigation before a queued write can run. Nothing from the
  // pending save should become visible to B until A reopens the draft.
  await b.evaluate(
    () =>
      new Promise((ready) => {
        navigator.locks.request(
          'tenon.intake.new',
          () =>
            new Promise((release) => {
              window.releaseDraft = release
              ready()
            }),
        )
      }),
  )
  await a.fill('#commissionText', 'Pending reload')
  await a.reload()
  await b.evaluate(() => window.releaseDraft())
  assert.equal((await read(b)).problem, 'Simultaneous task')
  await open(a)
  assert.equal(await a.inputValue('#commissionText'), 'Pending reload')
  assert.equal((await read(b)).problem, 'Pending reload')
  await a.fill('#commissionText', 'Submit this')
  await read(a)
  await close(b)
  await open(b)
  await b.fill('#projectTitle', 'Edited before submit')
  await read(b)
  await a.click('#createSubmit')
  await a.waitForFunction(() => document.getElementById('projectTitle').value === 'Edited before submit')
  assert.equal(submitted.length, 0)
  await Promise.all([a.waitForRequest('**/api/projects'), a.click('#createSubmit')])
  await b.fill('#commissionText', 'Keep after submit')
  assert.equal((await read(b)).problem, 'Keep after submit')
  finish()
  await a.waitForSelector('#createProject[open]', { state: 'hidden' })
  assert.equal(submitted.length, 1)
  assert.equal(submitted[0].title, 'Edited before submit')
  assert.equal((await read(b)).problem, 'Keep after submit')
  assert.deepEqual(errors, [])
  console.log('Shared intake draft merge, conflicts, clear, undo and submit races passed')
} finally {
  await browser?.close()
  server.kill()
  rmSync(home, { recursive: true, force: true })
}
