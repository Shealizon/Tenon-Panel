import { chinesePage } from './locale.mjs'
// Isolated, interactive project. No automatic model calls or network retrieval.
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const temp = mkdtempSync(join(tmpdir(), 'pilot-quotes-'))
const server = spawn(
  process.env.PYTHON || 'python3',
  [
    '-B',
    '-u',
    '-c',
    `from tenon_panel.server import listener
from tenon_runtime import commission, scope, pilot
from tenon_runtime.state import Journal,home_path
from tenon_runtime.proof import ProofProject
import sys
home=home_path(sys.argv[1])
commission.create(home,dict(problem='其他项目',system_env='basic',files=[dict(name='copy.md',content='Another text')]))
run=commission.create(home,dict(problem='测试委托',system_env='basic',
    files=[dict(name='input.md',content='# 参考原稿\\nOriginal lemma statement')]))['id']
db=Journal.select(home,run)
p=ProofProject.open(db.project)
item=dict(goal='target',statement='Original lemma',short_name='原目标',start=1,end=2)
scope.materialize(db,p,scope.assign(db,p,"owner",items=[item],assumptions='none',instruction='test'))
p.declare('target',dict(workspace='main',file='Main/Example.lean',decl='Main.exampleTarget',
    header='import Init\\ntheorem Main.exampleTarget : (0 : Nat) = 0 := by'))
def reply(self):
    return '关键 **恒等式** 为 $a+b=c$。\\n\\n\`\`\`lean\\nlemma add : True := by trivial\\n\`\`\`',None,'test'
pilot._Request._answer=reply
import sys
sys.path.insert(0,'tests')
from web_fixtures import local_turns
local_turns().start()
with listener(home,0,interactive=True) as s:
 print(str(s.server_port)+'/?run='+run+'&scene=source')
 s.serve_forever()`,
    temp,
  ],
  { stdio: ['ignore', 'pipe', 'inherit'] },
)
const errors = []
let browser
try {
  const url = 'http://127.0.0.1:' + String((await once(server.stdout, 'data'))[0]).trim()
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  const p = await chinesePage(browser, { viewport: { width: 1310, height: 780 } })
  p.setDefaultTimeout(7000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push([r.url(), r.status()])
  })

  const posts = []
  p.on('request', (r) => {
    if (r.url().endsWith('/api/pilot') && r.postDataJSON().action === 'send') posts.push(r.postDataJSON())
  })
  const select = async (locator) => {
    await locator.scrollIntoViewIfNeeded()
    await locator.evaluate((el) => {
      const r = document.createRange()
      r.selectNodeContents(el)
      const s = getSelection()
      s.removeAllRanges()
      s.addRange(r)
    })
    await p.click('#quoteTool', { timeout: 3500 })
  }
  const clips = p.locator('#ownerClips .quoteChip')
  const waitClips = (n) =>
    p.waitForFunction((n) => document.querySelectorAll('#ownerClips .quoteChip').length === n, n)
  await p.goto(new URL(url).origin)
  await p.fill('#ownerText', '测试上文')
  await p.press('#ownerText', 'Enter')
  await p.waitForSelector('#ownerHistory .ownerLine pre')
  await p.fill('#ownerText', '为什么？')
  await select(p.locator('.ownerLine .chatBody strong').first())
  await waitClips(1)
  assert.equal(await p.inputValue('#ownerText'), '为什么？')
  await select(p.locator('.ownerLine .chatBody [data-tex]').first())
  await waitClips(2)
  await select(p.locator('.ownerLine .chatBody pre code').first())
  await waitClips(3)
  await select(p.locator('.userLine .chatBody').first())
  await waitClips(4)
  await p.click('[data-clip=quotes][data-index="3"]')
  await waitClips(3)
  await clips.nth(1).click()
  await p.waitForSelector('.quotePreview .katex')
  await p.click('#quoteBack')
  await p.reload()
  await waitClips(3)
  for (const width of [320, 375, 1110]) {
    await p.setViewportSize({ width, height: 720 })
    await p.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    assert.ok(await p.locator('#ownerClips').evaluate((el) => el.scrollHeight <= el.clientHeight + 1))
    assert.ok(
      await p.locator('#sendOwner').evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight),
    )
    if (process.env.SCREENSHOTS)
      await p.screenshot({
        animations: 'disabled',
        path: join(process.env.SCREENSHOTS, 'quote-' + width + '.png'),
      })
  }
  await p.click('#sendOwner')
  await p.waitForSelector('.userLine .quoteChip')
  assert.deepEqual(
    posts.at(-1).quotes.map((q) => q.quote),
    ['**恒等式**', '$a+b=c$', '```lean\nlemma add : True := by trivial\n```'],
  )
  await p.click('.userLine .quoteChip')
  await p.waitForSelector('.quotePreview strong')
  await p.click('#quoteBack')
  assert.equal(
    await p.evaluate(() => document.activeElement?.dataset.message),
    String(posts.at(-1).quotes[0].at),
  )
  await p.waitForSelector('.ownerLine:nth-of-type(4) .chatBody')
  await p
    .locator('.ownerLine .chatBody p')
    .first()
    .evaluate((el) => {
      const r = document.createRange()
      r.setStartBefore(el.querySelector('strong'))
      r.setEndAfter(el.querySelector('[data-tex]'))
      const selection = getSelection()
      selection.removeAllRanges()
      selection.addRange(r)
    })
  await p.click('#quoteTool')
  await waitClips(1)
  await p.click('#sendOwner')
  await p.waitForSelector('.userLine:nth-of-type(5) .quoteChip')
  assert.equal(posts.at(-1).quotes[0].quote, '**恒等式** 为 $a+b=c$')
  await p.goto(url)
  await p.click('#references')
  await p.click('.refOpen')
  await select(p.locator('#refText .refLine>span').filter({ hasText: 'Original' }).first())
  await waitClips(1)
  await clips.first().click()
  assert.match(await p.innerText('.quotePreview'), /Original lemma/)
  await p.click('#quoteBack')
  await p.waitForSelector('#refText .refLine')
  await p.goto(url.replace('scene=source', 'scene=goals'))
  await p.waitForSelector('.signature[data-reader]:not([data-reader=""]) pre')
  await select(p.locator('[data-quote-claim=target]').first())
  await waitClips(2)
  await select(p.locator('.signature pre').filter({ hasText: 'exampleTarget' }).first())
  await waitClips(3)
  await p.click('#sendOwner')
  await p.waitForSelector('.userLine .quoteChip')
  const [paper, claim, lean] = posts.at(-1).quotes
  assert.equal(paper.kind, 'paper')
  assert.ok(paper.target.endsWith(':2'))
  assert.equal(claim.target, 'target')
  assert.equal(claim.quote, 'Original lemma')
  assert.equal(lean.kind, 'lean')
  assert.match(lean.quote, /exampleTarget/)
  assert.ok(lean.target)
  await p.locator('.userLine .quoteChip').last().click()
  await p.click('#quoteBack')
  await p.waitForSelector('#sheetBody .signature pre')
  assert.deepEqual(errors, [])
  console.log('Pilot quotes, draft, navigation, paper and claim passed')
} finally {
  await browser?.close()
  server.kill()
  rmSync(temp, { recursive: true, force: true })
}
