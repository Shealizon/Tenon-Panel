import { chinesePage } from './locale.mjs'
// Real local monitor and isolated journals. No model, network or proof work.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
const home = mkdtempSync(join(tmpdir(), 'tenon-archive-ui-'))
const proc = spawn(
  process.env.PYTHON || 'python3',
  [
    '-B',
    '-u',
    '-c',
    String.raw`
from pathlib import Path
import sys
from tenon_runtime import startup, budget, commission, pilot_archive
from tenon_panel import server as monitor
from tenon_runtime.project_actions import _update_project
from tenon_runtime.codex import Codex
from tenon_runtime.state import Journal, RunError
startup.codex_path=lambda *a,**kw:'/usr/bin/false'
budget._query_quota=lambda *a,**kw:([dict(remaining=90)],None)
home=Path(sys.argv[1]).resolve()
for index in range(5):
    run=commission.create(home,dict(title="有限等比级数",problem="证明 n ≤ n+2",mode="fast" if index==4 else "economy"))
    if index==0:
        _update_project(Journal.select(home,run["id"]),{"favorite":True})
def reply(self,prompt,schema,**kw):
    return 'archive',dict(message='已对比委托、附件与运行配置。',action=dict(kind='archive_projects',ids=[],archived=True))
Codex.turn=reply
import sys
sys.path.insert(0,'tests')
from web_fixtures import local_turns
local_turns().start()
apply=pilot_archive._apply
def simulate_busy(home,item,*args):
    busy=home/"busy"
    if busy.exists() and busy.read_text() in ("*",item["id"]):
        raise RunError("项目忙碌")
    return apply(home,item,*args)
pilot_archive._apply=simulate_busy
with monitor.listener(home,0,interactive=True) as s:
    print(s.server_port)
    s.serve_forever()
`,
    home,
  ],
  { cwd: new URL('../', import.meta.url), stdio: ['ignore', 'pipe', 'inherit'] },
)
let browser
try {
  const [port] = await once(proc.stdout, 'data')
  const base = 'http://127.0.0.1:' + port.toString().trim() + '/'
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  const p = await chinesePage(browser, { viewport: { width: 1110, height: 775 }, reducedMotion: 'reduce' })
  const errors = []
  p.on('pageerror', (err) => errors.push(err.message))
  p.setDefaultTimeout(15000)
  const shot = async (name) => {
    if (process.env.SCREENSHOTS)
      await p.screenshot({ path: process.env.SCREENSHOTS + '/archive-' + name + '.png' })
  }
  const rows = async () => p.evaluate(async () => await (await fetch('/api/runs')).json())
  await p.goto(base)
  await p.fill('#ownerText', '归档重复项目')
  await p.press('#ownerText', 'Enter')
  const card = p.locator('.pmArchive')
  await card.waitFor()
  const checks = card.locator('input:checked'),
    submit = card.getByRole('button', { name: '确认归档' })
  assert.equal(await checks.count(), 2)
  assert.equal((await rows()).filter((r) => r.archived).length, 0)
  assert.ok((await card.textContent()).includes('不同试验'))
  assert.ok((await card.textContent()).includes('已收藏'))
  await shot('preview')
  const selected = await checks.evaluateAll((els) => els.map((el) => el.value))
  for (const width of [320, 390, 1110]) {
    await p.setViewportSize({ width, height: 695 })
    await p.waitForFunction((expected) => window.innerWidth === expected, width)
    assert.ok(await card.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    if (width === 320) await shot('mobile')
  }
  await checks.first().uncheck()
  await checks.first().uncheck()
  assert.ok(await submit.isDisabled())
  await card.locator('input[value="' + selected[1] + '"]').check()
  assert.equal(await card.locator('output').textContent(), '已选 1 项')
  await submit.click()
  await card.getByText('已归档 1 项').waitFor()
  assert.deepEqual(
    (await rows()).filter((r) => r.archived).map((r) => r.id),
    [selected[1]],
  )
  await p.reload()
  await card.getByRole('button', { name: '恢复本批' }).click()
  await card.getByText('已恢复 1 项').waitFor()
  assert.equal((await rows()).filter((r) => r.archived).length, 0)
  assert.equal(await card.locator('button:enabled').count(), 0)
  assert.equal(await card.locator('.opReceipt button:disabled').textContent(), '已恢复 1 项')
  await shot('restored')
  await p.fill('#ownerText', '归档重复项目')
  await p.press('#ownerText', 'Enter')
  const batch = card.last()
  await batch.locator('input:checked').first().waitFor()
  const ids = await batch.locator('input:checked').evaluateAll((els) => els.map((el) => el.value))
  assert.equal(ids.length, 2)
  const busy = (id) => writeFileSync(join(home, 'busy'), id)
  const retry = batch.getByRole('button', { name: '重试失败项' })
  for (const undo of [false, true]) {
    busy('*')
    await batch.getByRole('button', { name: undo ? '恢复本批' : '确认归档' }).click()
    await batch.getByText('成功 0 · 失败 2').waitFor()
    assert.ok(await batch.evaluate((el) => el.open))
    assert.equal(await batch.locator('.opReceipt').count(), 0)
    assert.equal(await batch.getByText('项目忙碌').count(), 2)
    assert.equal((await rows()).filter((r) => r.archived).length, undo ? 2 : 0)
    busy(ids[0])
    await retry.click()
    await batch.getByText('成功 1 · 失败 1').waitFor()
    assert.equal(await batch.getByText('项目忙碌').count(), 1)
    assert.deepEqual(
      (await rows()).filter((r) => r.archived).map((r) => r.id),
      [ids[undo ? 0 : 1]],
    )
    await p.setViewportSize({ width: 320, height: 695 })
    await p.reload()
    await retry.waitFor()
    assert.ok(await batch.locator('.pmArchiveActions').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await shot(undo ? 'undo-partial' : 'partial')
    busy('')
    await retry.click()
    await batch.getByText(undo ? '已恢复 2 项' : '已归档 2 项').waitFor()
    assert.equal(await batch.evaluate((el) => el.open), false)
    assert.equal((await rows()).filter((r) => r.archived).length, undo ? 0 : 2)
    await p.setViewportSize({ width: 1110, height: 775 })
  }
  assert.deepEqual(errors, [])
  console.log('Pilot archive preview, selection, undo, full and partial failures and retries passed')
} finally {
  await browser?.close()
  if (proc.exitCode == null) {
    proc.kill()
    await once(proc, 'exit')
  }
  rmSync(home, { recursive: true, force: true })
}
