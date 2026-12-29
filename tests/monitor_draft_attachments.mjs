import { chinesePage } from './locale.mjs'
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const temp = mkdtempSync(join(tmpdir(), 'pilot-attached-'))
const server = spawn(
  process.env.PYTHON || 'python3',
  [
    '-B',
    '-u',
    '-c',
    `
from tenon_panel.server import listener
from tenon_runtime import commission, pilot, references, scope, reference_enrich
from tenon_runtime.state import Journal,home_path
from tenon_runtime.proof import ProofProject
import sys
reference_enrich.schedule=lambda *args,**kwargs: None
home=home_path(sys.argv[1])
def project(title):
    return commission.create(home,dict(problem=title,files=[],system_env='basic'))['id']
def upload(run,text,name='compare.tex',**more):
    return references.dispatch(home,dict(run=run,action='upload',file=dict(name=name,content=text),**more))['id']
run=project('主项目')
other=project('另一个项目')
key=upload(run,'Library_ONLY_01\\nOne')
upload(run,'Library_ONLY_02\\nTwo',id=key)
upload(other,'Library_ONLY_01\\nOne')
upload(other,'Library_ONLY_03','odd.md')
db=Journal.select(home,run)
p=ProofProject.open(db.project)
item=dict(goal='target',statement='Original lemma \`Main.inL1L2 f\` 与 $f=g+h$',short_name='原目标',start=0,end=0)
scope.materialize(db,p,scope.assign(db,p,"owner",items=[item],assumptions='none',instruction='test'))
def reply(self):
    return '本地测试',None,'test'
pilot._Request._answer=reply
sys.path.insert(0,'tests')
from web_fixtures import local_turns
local_turns().start()
with listener(home,0,interactive=True) as s:
 print(str(s.server_port)+'/?run='+run+'&panel=node&node=target&scene=tree')
 s.serve_forever()`,
    temp,
  ],
  { stdio: ['ignore', 'pipe', 'inherit'] },
)

let browser
try {
  const url = 'http://127.0.0.1:' + String((await once(server.stdout, 'data'))[0]).trim()
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  const p = await chinesePage(await browser.newContext({ viewport: { width: 1280, height: 720 } }))
  p.setDefaultTimeout(5000)
  const posts = [],
    errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (r.url().endsWith('/api/pilot') && r.postDataJSON().action === 'send') posts.push(r.postDataJSON())
  })
  const shot = async (name) => {
    if (process.env.SCREENSHOTS)
      await p.screenshot({
        animations: 'disabled',
        path: join(process.env.SCREENSHOTS, 'draft-' + name + '.png'),
      })
  }
  const pick = async () => {
    await p.click('#ownerAttach')
    await p.click('.attachmentMenu button:last-child')
    await p.waitForSelector('#paperPicker .paperChoice')
  }
  const rows = p.locator('#paperPicker .paperChoice:visible')
  const search = p.locator('#paperPicker input[type=search]')
  const summary = p.locator('#paperPicker .selection')
  const submit = p.locator('#sendOwner')
  const input = p.locator('#ownerText:enabled')
  const clips = p.locator('#ownerClips')
  const fileClips = clips.locator('[data-clip=files]')
  const stale = clips.locator('[data-clip=missing]')
  const reload = async () => {
    await p.reload()
    await input.waitFor()
  }
  const run = new URL(url).searchParams.get('run')
  const project = new URL('/?run=' + run + '&panel=owner', url).href
  const review = clips.locator('[data-pilot=recoverDraft]')
  const confirm = p.locator('#pilotModal [data-pilot=recoverText]')
  const history = p.locator('[data-pilot=history]')
  const fresh = p.locator('[data-pilot=start]')
  const localDrafts = p.locator('#threadList [data-pilot=openDraft]')
  const returnToDraft = async (text) => {
    await history.click()
    await localDrafts.filter({ hasText: text.slice(0, 16) }).click()
    await p.waitForFunction((value) => document.getElementById('ownerText')?.value === value, text)
  }
  await p.goto(project)
  await input.waitFor()
  assert.match(await p.innerText('#projectIntro small'), /委托 0\/1 已证/)
  assert.doesNotMatch(await p.innerText('#projectIntro small'), /命题|节点/)
  await p.evaluate((id) => {
    sessionStorage.setItem('tenon.pilot.draft.' + id, JSON.stringify('Legacy_ONLY'))
    sessionStorage.setItem('tenon.pilot.draft.home', JSON.stringify('Unknown_HOME'))
    sessionStorage.setItem('tenon.pilot.quotes.' + id, JSON.stringify([{ quote: 'Private_QUOTE' }]))
  }, run)
  await reload()
  await review.click()
  assert.equal(await input.inputValue(), '')
  assert.doesNotMatch(await p.innerText('body'), /Legacy_ONLY|Private_QUOTE/)
  await p.keyboard.press('Escape')
  await input.fill('New_ONLY')
  await reload()
  assert.equal(await input.inputValue(), 'New_ONLY')
  await review.click()
  assert.match(await confirm.innerText(), /追加/)
  // A different account or workspace now owns the composer. Confirmation expires.
  await p.route('**/api/pilot', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), draft_scope: 'different-account' } })
  })
  await confirm.click()
  await p.waitForFunction(() => document.querySelector('#ownerText').value === '')
  assert.doesNotMatch(await p.innerText('body'), /Legacy_ONLY|New_ONLY|Private_QUOTE/)
  await input.fill('Separate_ONLY')
  await p.unroute('**/api/pilot')
  await reload()
  await review.click()
  await confirm.click()
  await review.waitFor({ state: 'detached' })
  assert.equal(await input.inputValue(), 'New_ONLY\nLegacy_ONLY')
  assert.equal(await clips.locator('.quoteClip').count(), 0)
  assert.equal(posts.length, 0)
  await reload()
  assert.equal(await input.inputValue(), 'New_ONLY\nLegacy_ONLY')
  assert.equal(await review.count(), 0)
  assert.ok(await p.evaluate(() => JSON.stringify(sessionStorage).includes('Separate_ONLY')))
  // A quote-only draft may be discarded deliberately but never rebound to this scope.
  await p.evaluate((id) => {
    sessionStorage.setItem('tenon.pilot.quotes.' + id, JSON.stringify([{ quote: 'Other_QUOTE' }]))
  }, run)
  await reload()
  await review.click()
  assert.match(await confirm.innerText(), /清除旧引用/)
  assert.doesNotMatch(await p.innerText('body'), /Other_QUOTE/)
  await confirm.click()
  await review.waitFor({ state: 'detached' })
  await reload()
  assert.equal(await input.inputValue(), 'New_ONLY\nLegacy_ONLY')
  assert.equal(await review.count(), 0)
  assert.equal(posts.length, 0)
  await input.fill('')
  await p.goto(new URL(url).origin)
  await input.waitFor()
  assert.equal(await input.inputValue(), '')
  assert.equal(await review.count(), 0)
  await p.goto(url)
  await p.waitForSelector('.goalText .mdMath .katex')
  assert.equal(await p.innerText('.goalText code'), 'Main.inL1L2 f')
  await p.click('#attachClaim')
  await input.fill('核对附件')
  await clips.getByText('T01').waitFor()
  // The user can type before a slow library catalog responds.
  let release
  const ready = new Promise((resolve) => (release = resolve))
  await p.route('**/api/references', async (route) => {
    if (route.request().postDataJSON().run === '@library') await ready
    await route.continue()
  })
  await p.click('#ownerAttach')
  await p.click('.attachmentMenu button:last-child')
  await search.fill('odd.md')
  release()
  await rows.first().waitFor()
  assert.equal(await rows.count(), 1)
  await p.unroute('**/api/references')
  await search.fill('')
  assert.equal(await rows.count(), 3)
  // content-visibility defers painting the labels just revealed by clearing the filter.
  await p.waitForFunction(() =>
    document.querySelector('#paperPicker .paperChoice:not([hidden])')?.innerText.includes('手动添加'),
  )
  await rows.first().locator('[data-preview]').click()
  await rows.first().getByText('Library_ONLY_01', { exact: false }).waitFor()
  await rows.first().locator('input').check()
  await search.fill('odd.md')
  assert.equal(await rows.count(), 1)
  await rows.first().locator('input').check()
  await summary.click()
  assert.equal(await rows.count(), 2)
  await rows.last().locator('input').uncheck()
  assert.equal(await rows.count(), 1)
  await p.click('#paperPicker .clearSelection')
  assert.ok(await p.isDisabled('#paperPicker .primary'))
  assert.equal(await search.inputValue(), 'odd.md')
  await search.fill('compare.tex')
  await rows.first().locator('input').check()
  await rows.last().locator('input').check()
  assert.match(await rows.last().innerText(), /compare \(2\)\.tex/)
  await shot('picker')
  await p.setViewportSize({ width: 340, height: 680 })
  await summary.click()
  await shot('mobile')
  assert.ok(await p.locator('#paperPicker').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await p.click('#paperPicker .primary')
  await fileClips.nth(1).waitFor()
  await p.setViewportSize({ width: 1280, height: 720 })
  await pick()
  assert.equal(await rows.locator('input:disabled').count(), 2)
  await p.keyboard.press('Escape')
  const lines = Array(305).fill('Local_ONLY')
  lines[273] = 'Value 135 and 3.14'
  lines[300] = lines[302] = lines[304] = 'Year 2026'
  const file = { name: 'private.txt', mimeType: 'text/plain', buffer: Buffer.from(lines.join('\n')) }
  await p.setInputFiles('#ownerFiles', file)
  await fileClips.nth(2).waitFor()
  await clips.locator('[data-pilot=previewFile]').filter({ hasText: file.name }).click()
  const locate = p.locator('#pilotModal[open] .pmPage input')
  const hit = p.locator('#pilotModal .pmText .highlight')
  await locate.focus()
  assert.match(await locate.getAttribute('placeholder'), /“135”/)
  const find = async (q, line, marks = []) => {
    if (q) await locate.fill(q)
    await locate.press('Enter')
    assert.equal(await hit.locator('i').innerText(), String(line))
    assert.deepEqual(await hit.locator('mark').allTextContents(), marks)
  }
  await find('135', 135)
  assert.equal(await locate.inputValue(), '')
  await find('2026', 301, ['2026'])
  for (const line of [303, 305, 301]) await find(null, line, ['2026'])
  await find('"135"', 274, ['135'])
  await find('“１３５”', 274, ['135'])
  await find('１３５', 135)
  await find('２０２６', 301, ['2026'])
  await find('Value', 274, ['Value'])
  await find('3.14', 274, ['3.14'])
  for (const [q, message] of [
    ['306', '请输入 1–305'],
    ['"306"', '未找到匹配内容'],
  ]) {
    await locate.fill(q)
    await locate.press('Enter')
    assert.equal(await locate.evaluate((el) => el.validationMessage), message)
    assert.equal(await hit.locator('i').innerText(), '274')
  }
  await locate.press('Escape')
  assert.equal(await locate.inputValue(), '')
  await p.keyboard.press('Escape')
  await p.waitForSelector('#pilotModal[open]', { state: 'hidden' })
  // A new unsent question has no inherited claims or attachments. Switching
  // back in this tab keeps the real File objects, without creating a thread.
  await fresh.click()
  await p.waitForFunction(() => document.getElementById('ownerText').value === '')
  assert.equal(await clips.locator('[data-clip]').count(), 0)
  const again = p.waitForResponse(
    (r) => r.url().endsWith('/api/pilot') && r.request().postDataJSON().action === 'new',
  )
  await fresh.click()
  await again
  const followup = '另一份未发出的追问，' + '考察㏑和正侧极限，'.repeat(12) + 'a₀ 的文件名和行号'
  await input.fill(followup)
  await returnToDraft('核对附件')
  assert.equal(await fileClips.count(), 3)
  assert.match(await clips.innerText(), /T01/)
  await history.click()
  await localDrafts.nth(1).waitFor()
  assert.equal(await localDrafts.count(), 2)
  assert.equal(await p.locator('#threadList [data-thread]').count(), 0)
  await p.click('#pilotHistory [data-pilot=threadSearch]')
  await p.fill('#threadQuery', '追问')
  await localDrafts.nth(1).waitFor({ state: 'detached' })
  assert.match(await localDrafts.innerText(), /未发出的追问/)
  assert.match(await p.innerText('#threadList'), /本页草稿/)
  for (const width of [1440, 340]) {
    await p.setViewportSize({ width, height: 740 })
    assert.ok(await clips.evaluate((el) => el.clientHeight === el.scrollHeight))
    for (const [query, hit] of [
      ['文件名和行号', '文件名和行号'],
      ['a0', 'a₀'],
      ['a₀', 'a₀'],
      ['private.txt', 'private.txt'],
      ['(2).tex', '(2).tex'],
    ]) {
      await p.fill('#threadQuery', query)
      const mark = p.locator(`#threadList:not([inert]) [data-pilot=openDraft] mark:text-is("${hit}")`)
      await mark.waitFor()
      assert.ok(
        await mark.evaluate((m) => {
          const box = m.closest('span').getBoundingClientRect()
          return [...m.getClientRects()].every(
            (r) =>
              r.width > 0 && r.left >= box.left - 1 && r.right <= box.right + 1 && r.bottom <= box.bottom + 1,
          )
        }),
        query + ' at ' + width,
      )
      if (query === 'a0') await shot('hit-' + width)
    }
  }
  await p.setViewportSize({ width: 1280, height: 720 })
  await p.keyboard.press('Escape')
  const tab = await p.context().newPage()
  tab.setDefaultTimeout(5000)
  await tab.goto(project)
  await tab.waitForSelector('#ownerText:enabled')
  assert.equal(await tab.inputValue('#ownerText'), '')
  await tab.click('[data-pilot=history]')
  await tab.waitForSelector('#threadList :text("暂无对话")')
  await tab.click('#pilotHistory [data-pilot=threadSearch]')
  await tab.fill('#threadQuery', '文件名和行号')
  await tab.waitForSelector('#threadList :text("原标签页")')
  assert.equal(await tab.locator('#threadList [data-pilot=openDraft]').count(), 0)
  await tab.close()
  assert.equal(posts.length, 0)
  const saved = await p.evaluate(() => JSON.stringify(sessionStorage))
  assert.doesNotMatch(saved, /Local_ONLY|Library_ONLY|private\.txt|origin":/)
  await reload()
  await fileClips.nth(1).waitFor()
  await stale.waitFor()
  const claim = clips.locator('[data-pilot=previewClaim]')
  await claim.press('Enter')
  await p.waitForSelector('#pilotModal[open]:has-text("Original lemma")')
  assert.equal(await p.innerText('#pilotModal .quotePreview code'), 'Main.inL1L2 f')
  assert.equal(await p.locator('#pilotModal .quotePreview .mdMath .katex').count(), 1)
  await p.keyboard.press('Escape')
  assert.ok(await claim.evaluate((b) => b === document.activeElement))
  await clips.locator('[data-pilot=previewFile]').first().press('Space')
  await p.waitForSelector('#pilotModal[open] .pmText:has-text("Library_ONLY")')
  assert.deepEqual(await p.locator('#pilotModal .pmText i').allTextContents(), ['1', '2'])
  await p.keyboard.press('Escape')
  assert.equal(posts.length, 0)
  assert.equal(await input.inputValue(), '核对附件')
  assert.match(await clips.innerText(), /T01/)
  assert.ok(await submit.isDisabled())
  await input.press('Enter')
  assert.equal(posts.length, 0)
  await shot('missing')
  const owner = p.url()
  await p.goto(new URL(url).origin)
  assert.equal(await input.inputValue(), '')
  assert.equal(await fileClips.count(), 0)
  await p.goto(owner)
  await fileClips.nth(1).waitFor()
  assert.equal(await input.inputValue(), '核对附件')
  const pending = p.waitForEvent('filechooser')
  await clips.locator('[data-pilot=reselect]').click()
  await (await pending).setFiles(file)
  await stale.waitFor({ state: 'hidden' })
  await fileClips.nth(2).click()
  await submit.click()
  await p.waitForSelector('#ownerHistory .ownerLine .chatBody')
  assert.equal(posts.length, 1)
  assert.equal(posts[0].message, '[[claim:target]] 核对附件')
  assert.equal(posts[0].claim_revision, 1)
  assert.ok(posts[0].draft_scope)
  assert.deepEqual(
    posts[0].files.map((f) => f.name),
    ['compare.tex', 'compare (2).tex'],
  )
  assert.ok(posts[0].files.every((f) => f.shelf && !f.content))
  await reload()
  assert.equal(await input.inputValue(), '')
  assert.equal(await fileClips.count(), 0)
  await returnToDraft(followup)
  assert.equal(await fileClips.count(), 0)
  assert.equal(posts.length, 1)
  await history.click()
  await p.waitForSelector('#threadList [data-pilot=thread]')
  assert.equal(await localDrafts.count(), 1)
  await p.click('#threadList [data-pilot=thread]')
  await p.waitForSelector('#ownerHistory .ownerLine .chatBody')
  await p.goto(url)
  await p.click('#attachClaim')
  await input.fill('核对新附件')
  await pick()
  await rows.first().locator('input').check()
  await p.click('#paperPicker .primary')
  await fileClips.waitFor()
  await p.route('**/api/references', (route) =>
    route.request().postDataJSON().action === 'attachment'
      ? route.fulfill({ status: 409, json: { error: '文献版本已变化' } })
      : route.continue(),
  )
  await p.route('**/api/runs/*', async (route) => {
    const response = await route.fetch()
    const json = await response.json()
    await route.fulfill({ response, json: { ...json, revision: 2 } })
  })
  await reload()
  await stale.nth(1).waitFor()
  assert.ok(await submit.isDisabled())
  await shot('expired')
  assert.match(await clips.innerText(), /T01/)
  await p.unroute('**/api/references')
  await clips.locator('[data-pilot=reselect]').last().click()
  await rows.first().waitFor()
  assert.equal(await search.inputValue(), 'compare.tex')
  await rows.first().locator('input').check()
  await p.click('#paperPicker .primary')
  await fileClips.waitFor()
  assert.ok(await submit.isDisabled())
  await stale.first().click()
  assert.ok(await submit.isEnabled())
  await p.route('**/api/pilot', async (route) => {
    const response = await route.fetch()
    const json = await response.json()
    await route.fulfill({ response, json: { ...json, draft_scope: 'different-account' } })
  })
  await reload()
  assert.equal(await input.inputValue(), '')
  assert.equal(await fileClips.count(), 0)
  await input.fill('另一个账号的草稿')
  await history.click()
  await p.waitForSelector('#threadList [data-pilot=thread]')
  assert.doesNotMatch(await p.innerText('#threadList'), /另一份未发出的追问/)
  await p.keyboard.press('Escape')
  await p.unroute('**/api/pilot')
  await reload()
  await fileClips.waitFor()
  assert.equal(await input.inputValue(), '核对新附件')
  // Simulate an external profile/workspace switch while the tab stays open.
  // A stale send must not even post the text or files to the new workspace.
  await p.goto(new URL(url).origin)
  await input.waitFor()
  await input.fill('原工作区问题')
  let alternate = 'new-profile'
  await p.route('**/api/pilot', async (route) => {
    if (route.request().postDataJSON().action === 'send')
      return route.fulfill({ status: 409, json: { error: 'unexpected send' } })
    const response = await route.fetch()
    const json = await response.json()
    if (alternate && json.draft_scope) json.draft_scope = alternate
    await route.fulfill({ response, json })
  })
  await fresh.click()
  await p.waitForFunction(() => !document.getElementById('ownerText').value)
  await input.fill('切换账号后')
  await p.setInputFiles('#ownerFiles', file)
  await fileClips.waitFor()
  alternate = 'new-workspace'
  await submit.click()
  await p.waitForSelector('#ownerError:has-text("原草稿未发送")')
  assert.equal(posts.length, 1)
  assert.equal(await input.inputValue(), '')
  assert.equal(await fileClips.count(), 0)
  await input.fill('切换工作区后')
  for (const [scope, expected] of [
    ['', '原工作区问题'],
    ['new-profile', '切换账号后'],
    ['new-workspace', '切换工作区后'],
  ]) {
    alternate = scope
    await history.click()
    await localDrafts.waitFor()
    assert.deepEqual(await localDrafts.allTextContents(), [expected])
    assert.equal(await input.inputValue(), expected)
    await p.keyboard.press('Escape')
    await reload()
    assert.equal(await input.inputValue(), expected)
  }
  assert.equal(posts.length, 1)
  assert.deepEqual(errors, [])
  console.log(
    'Pilot draft isolation, shelf review, previews, deduplication, reload, revision and stale sources passed',
  )
} finally {
  await browser?.close()
  server.kill()
  rmSync(temp, { recursive: true, force: true })
}
