import { chinesePage } from './locale.mjs'
// Run against the interactive HTTP handler with an isolated catalog. Use a synthetic Lean project and a temporary catalog.
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'
import { once } from 'node:events'
import { cpSync, mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const temp = mkdtempSync(join(tmpdir(), 'preset-test-'))
const catalog = join(temp, 'catalog')
if (process.env.AUDIT_FIXTURE) cpSync(process.env.AUDIT_FIXTURE, catalog, { recursive: true })
const project = join(temp, 'Example')
mkdirSync(project)
writeFileSync(join(project, 'lean-toolchain'), 'leanprover/lean4:v4.35.0')
writeFileSync(
  join(project, 'lakefile.toml'),
  'name = "Main"\ndefaultTargets = ["Main"]\n[[lean_lib]]\nname = "Main"',
)
writeFileSync(
  join(project, 'Main.lean'),
  `axiom assumptionX : False
theorem fake : False := assumptionX
theorem unfinished : False := by sorry
theorem usesHole : False := unfinished
theorem good : True := trivial
private theorem duplicate : True := by sorry
`,
)
writeFileSync(join(project, 'Detached.lean'), 'private theorem duplicate : True := by trivial\n')
const server = spawn(
  process.env.PYTHON || 'python3',
  [
    '-B',
    '-u',
    '-c',
    `from tenon_panel.server import listener
import sys
with listener(sys.argv[1],0,interactive=True) as s:
 print(s.server_port)
 s.serve_forever()`,
    catalog,
  ],
  { stdio: ['ignore', 'pipe', 'inherit'] },
)
const errors = []
let browser
try {
  const port = String((await once(server.stdout, 'data'))[0]).trim()
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  const p = await chinesePage(browser, { viewport: { width: 1300, height: 840 } })
  p.setDefaultTimeout(12000)
  const shot = async (id) => {
    if (process.env.SCREENSHOTS) {
      await p.waitForTimeout(300)
      await p.screenshot({ path: join(process.env.SCREENSHOTS, 'audit-' + id + '.png') })
    }
  }
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(`http://127.0.0.1:${port}/?panel=presets`)
  await p.waitForSelector('[data-ps=import]')
  await p.click('[data-ps=auditSystem][data-id=basic]')
  await p.click('#psVerify:enabled')
  await p.waitForSelector('.psOutcome', { timeout: 75000 })
  assert.match(await p.innerText('.psOutcome'), /环境导入通过|仅静态检查/)
  await p.click('#savePreset .spaceFoot [data-ps=close]')
  if (process.env.AUDIT_FIXTURE) {
    await p.click('[data-ps=detail]')
    await p.click('[data-ps=audit]')
    await p.waitForSelector('.psOutcome[data-ok=true]')
    await shot('paper')
    await p.click('#savePreset .spaceFoot [data-ps=close]')
    await p.click('[data-ps=browse]')
  }
  await p.click('[data-ps=import]')
  await p.fill('#psPath', project)
  await shot('import')
  await p.click('#psDoImport')
  await p.waitForSelector('#psVerify:enabled')
  await shot('ready')
  await p.click('#psVerify')
  await p.waitForSelector('#psAudit [role=status]')
  await shot('progress')
  await p.click('#savePreset .spaceFoot [data-ps=close]')
  assert.equal(await p.locator('[data-ps=use]').count(), 0)
  await p.waitForSelector('[data-ps=audit]:has-text("核验中")')
  await p.click('[data-ps=usage]')
  assert.match(await p.innerText('[data-ps=audit]'), /核验中/)
  await p.click('[data-ps=blocks]')
  await p.click('[data-ps=audit]')
  await p.waitForSelector('.psOutcome', { timeout: 75000 })
  const report = await p.innerText('.psOutcome')
  if (report.includes('仅静态检查')) assert.doesNotMatch(report, /内核重检通过/)
  else {
    for (const label of ['存在未完成项', '额外公理', '依赖未完成证明', '含占位证明', '默认目标外模块'])
      assert.ok(report.includes(label), report)
    await shot('partial')
    await p.setViewportSize({ width: 375, height: 745 })
    await shot('partial-mobile')
    assert.equal(await p.$eval('#savePreset .spaceBody', (e) => e.scrollWidth > e.clientWidth + 1), false)
    await p.click('[data-ps=location][data-name=unfinished]')
    await p.waitForSelector('#savePreset[data-state=files] pre')
    await p.click('#savePreset .spaceHead [data-ps=close]')
    await p.waitForSelector('.psOutcome')
    assert.equal(await p.evaluate(() => document.activeElement?.dataset.name), 'unfinished')
    await p.waitForSelector('#psVerify:enabled')
    await p.check('#psScope [value=target]')
    assert.ok(await p.isDisabled('#psVerify'))
    await p.fill('#psTarget', 'duplicate')
    assert.match(await p.textContent('#psScopeNote'), /同名/)
    assert.ok(await p.isDisabled('#psVerify'))
    await p.fill('#psTarget', 'wrong')
    assert.ok(await p.isDisabled('#psVerify'))
    assert.equal(await p.locator('#psChoices option[value="Main#good"]').count(), 1)
    await p.fill('#psTarget', 'good')
    assert.equal(await p.getAttribute('#psTarget', 'aria-invalid'), 'false')
    assert.ok(await p.isEnabled('#psVerify'))
    await p.click('#psVerify')
    await p.waitForSelector('.psOutcome[data-ok=true]', { timeout: 75000 })
    assert.match(await p.innerText('.psOutcome'), /指定目标 good/)
    const accepted = await p.inputValue('#psHistory')
    assert.ok(accepted)
    for (const alias of ['Main#good', 'good']) {
      await p.fill('#psTarget', alias)
      await p.locator('#psTarget').blur()
      assert.equal(await p.inputValue('#psHistory'), accepted)
      assert.match(await p.innerText('#psVerify'), /再次核验/)
      assert.ok(await p.isVisible('.psOutcome[data-ok=true]'))
    }
    await shot('target')
    await p.check('#psScope [value=quick]')
    assert.equal(await p.isVisible('.psOutcome'), false)
    await p.click('#psVerify')
    await p.waitForSelector('.psOutcome:has-text("快速编译")', { timeout: 75000 })
    assert.match(await p.innerText('.psOutcome'), /存在未完成项/)
    await shot('quick')
    await p.check('#psScope [value=full]')
    await p.waitForSelector('.psOutcome:has-text("存在未完成项")')
    assert.equal(await p.locator('#psHistory option').count(), 4)
    assert.ok((await p.locator('.psAuditHead h3').boundingBox()).width > 60)
    await p.click('.psAuditHead .tnChoice')
    await p.click('#tnList [role=option]:has-text("指定目标")')
    await p.waitForSelector('.psOutcome[data-ok=true]')
    assert.equal(await p.inputValue('#psTarget'), 'good')
    assert.ok(await p.isChecked('#psScope [value=target]'))
    await p.click('.psAuditHead .tnChoice')
    assert.match(await p.innerText('#tnList [aria-selected=true]'), /指定目标 good/)
    assert.match(await p.innerText('#tnList [role=option]:first-child'), /最新/)
    await p.keyboard.press('Escape')
    await p.click('#psAudit details:first-of-type summary')
    await p.click('#psAudit details:last-of-type summary')
    await p.waitForSelector('.psHash code')
    await p.evaluate(() => {
      const box = document.querySelector('.psAuditHead').getBoundingClientRect()
      const title = document.querySelector('#savePreset .spaceHead').getBoundingClientRect()
      if (box.top < title.bottom - 1) throw Error('clipped audit history')
      const el = document.querySelector('.psHash code')
      if (el.textContent.length !== 64 || el.scrollWidth > el.clientWidth + 1) throw Error('bad digest')
    })
    await shot('expanded')
    await p.click('[data-ps=location][data-name=good]')
    await p.waitForSelector('#savePreset[data-state=files] pre')
    await p.keyboard.press('Escape')
    await p.waitForSelector('.psOutcome[data-ok=true]')
    assert.equal(await p.inputValue('#psTarget'), 'good')
    assert.equal(await p.locator('#psAudit details[open]').count(), 2)
    assert.equal(await p.evaluate(() => document.activeElement?.dataset.name), 'good')
    await p.click('#savePreset .spaceFoot [data-ps=close]')
    await p.click('#psContent details:not([open]) summary')
    await p.click('[data-ps=block][data-name=duplicate][data-ps-module=Main]')
    assert.match(await p.innerText('#psRoot .signature pre'), /by sorry/)
    await p.click('[data-ps=audit]')
    await p.waitForSelector('#psVerify:enabled')
    assert.equal(await p.inputValue('#psTarget'), 'Main#duplicate')
    assert.equal(await p.isVisible('.psOutcome[data-ok=true]'), false)
    await p.click('#psVerify')
    await p.waitForSelector('.psOutcome[data-ok=false]', { timeout: 75000 })
    assert.match(await p.innerText('.psOutcome'), /含占位证明/)
  }
  assert.deepEqual(errors, [])
  console.log('Preset audit, background progress, isolation, coverage and mobile layout passed')
} finally {
  if (browser) await browser.close()
  server.kill()
  rmSync(temp, { recursive: true, force: true })
}
