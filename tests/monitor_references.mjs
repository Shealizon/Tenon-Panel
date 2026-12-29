import { chinesePage } from './locale.mjs'
// Isolated, interactive project. No automatic model calls or network retrieval.
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const temp = mkdtempSync(join(tmpdir(), 'references-'))
const server = spawn(
  process.env.PYTHON || 'python3',
  [
    '-B',
    '-u',
    '-c',
    `from tenon_panel.server import listener
from tenon_runtime import commission, scope, Session
from tenon_runtime.state import Journal,home_path
from tenon_runtime.proof import ProofProject
import sys
home=home_path(sys.argv[1])
from tenon_runtime import references
other=commission.create(home,dict(problem='其他项目',system_env='basic',files=[dict(name='原始附件.md',content='Another text')]))['id']
for ext in ('tex','txt'):
    text='\\n'.join(f'Original {ext} {i}' for i in range(1, 224))
    doc=references.dispatch(home,dict(action='upload',run=other,file=dict(name='copy.'+ext,content=text),auto=False))
references.dispatch(home,dict(action='annotate',run=other,id=doc['id'],
    fields=dict(text='补记 · 递推式\\n第二行\\n定义 P(j) = (x + 2*j)*y。')))
run=commission.create(home,dict(problem='测试委托',system_env='basic',
    files=[dict(name='input.md',content='# 参考原稿\\nOriginal lemma statement')]))['id']
db=Journal.select(home,run)
p=ProofProject.open(db.project)
item=dict(goal='target',statement='Original lemma',short_name='原目标完整命题名用于检索省略部分',start=1,end=2)
scope.materialize(db,p,scope.assign(db,p,"owner",items=[item],assumptions='none',instruction='test'))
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
  await p.goto(url)
  await p.click('#references')
  await p.click('.refOpen')
  await p.fill('#refFind', 'lemma')
  await p.waitForSelector('#refLocation:has-text("命中 1 行")')
  await p.click('#refText .refEntry')
  await p.waitForSelector('#refText .refLine[data-cited]')
  assert.equal(await p.locator('#refText .refLine').count(), 2)
  assert.equal(await p.locator('#refLocation [data-refs=cite]').getAttribute('value'), '2')
  await p.click('#refText [data-refs=cite][value="2"]')
  await p.fill('#refClaims', '原目标完整命题名用于检索省略部分')
  await p.fill('#refForm [name=line]', '1')
  await p.fill('#refForm [name=end]', '2')
  await p.click('#refChoices [value=target]')
  await p.waitForSelector('.refCitation:has-text("1–2")')
  await p.waitForSelector('.refLine[data-cited]:nth-child(2)')
  assert.equal(await p.locator('.refLine[data-cited]').count(), 2)
  await p.waitForSelector('#refRoot [data-node=target]')
  await p.click('#back')
  await p.click('[data-refs=add]')
  await p.click('#refDialog [value=identify]')
  await p.click('#refDialog [value=note]')
  await p.fill('#refForm [name=title]', 'Note / B')
  await p.fill('#refForm textarea[name=text]', 'A new reference after assignment')
  await p.click('#refForm .primary')
  await p.waitForSelector('.refTitle:has-text("Note / B")')
  await p.click('#refRoot .refTab[value=math]')
  await p.waitForSelector('.refIndexEmpty:has-text("未发现数学条目")')
  await p.fill('#refFind', 'zzz')
  await p.waitForSelector('.refIndexEmpty:has-text("没有匹配")')
  await p.click('#refRoot .refTab[value=meta]')
  await p.click('[data-doc=meta] [data-refs=edit]')
  await p.fill('#refForm [name=authors]', '甲，乙、丙; 丁')
  await p.fill('#refForm [name=bibliography]', '原项目的手动参考文献\n原项目的手动参考文献')
  await p.waitForSelector('#refForm [role=status]:has-text("合并重复")')
  await p.click('#refForm .primary')
  await p.waitForSelector('[data-doc=meta]:visible:has-text("甲, 乙, 丙, 丁")')
  assert.doesNotMatch(await p.innerText('[data-doc=meta]'), /\["甲"/)
  await p.click('#refRoot .refTab[value=bibliography]')
  assert.equal(await p.locator('.refBib').count(), 1)
  const noCandidates = (route) =>
    route.request().postDataJSON().action === 'list'
      ? route.fulfill({ json: { items: [] } })
      : route.fallback()
  await p.route('**/api/references', noCandidates)
  await p.click('.refBib [data-refs=match]')
  await p.waitForSelector('#refMatches:has-text("请先添加其他资料")')
  assert.ok(await p.isDisabled('#refForm .primary'))
  await p.keyboard.press('Escape')
  await p.unroute('**/api/references', noCandidates)
  await p.click('.refBib [data-refs=match]')
  await p.waitForSelector('#refMatches input')
  assert.ok(await p.isDisabled('#refForm .primary'))
  await p.check('#refMatches input')
  await p.fill('#refMatchQuery', 'unmatched')
  assert.ok(await p.isDisabled('#refForm .primary'))
  assert.match(await p.innerText('#refMatches'), /清空搜索/)
  await p.fill('#refMatchQuery', '')
  assert.ok(await p.isChecked('#refMatches input'))
  await p.click('#refForm .primary')
  await p.waitForSelector('.refBib [data-refs=open]')
  await p.click('#references')
  await p.setViewportSize({ width: 375, height: 798 })
  await checkShelfStates(p)
  assert.ok((await p.innerText('#refList')).includes('1 处引用'))
  await p.click('.refOpen:has-text("Note / B")')
  await p.click('#refRoot .refTab[value=bibliography]')
  await p.click('.refBib [data-refs=match]')
  await p.check('#refMatches input[value=""]')
  await p.click('#refForm .primary')
  await p.click('.refBib [data-refs=resolve]')
  await p.click('#refImportTabs [value=copy]')
  const other = await p.locator('#refProjects [data-refs=project]:has-text("其他项目")').getAttribute('value')
  await p.click('#refProjects [data-refs=project]:has-text("其他项目")')
  await p.waitForSelector('#refEntries .refImportRow')
  await p.getByRole('button', { name: /切换项目.*其他项目/ }).waitFor()
  await p.getByRole('checkbox', { name: /TeX.*copy\.tex/ }).waitFor()
  await p.getByRole('checkbox', { name: /TXT.*copy\.txt/ }).check()
  await p.click('#refForm .primary')
  await p.waitForSelector('#refMatches label:has-text("刚添加") input:checked')
  assert.ok(await p.isVisible('.refBib [data-refs=resolve]'))
  await p.click('#refForm .primary')
  await p.click('.refBib [data-refs=open]')
  await p.waitForSelector('#refText:has-text("Original txt")')
  await p.fill('#refFind', 'Original txt 211')
  await p.click('#refText .refEntry:has-text("211")')
  await p.waitForSelector('#refText .refLine[data-cited]:has-text("211")')
  await p.waitForSelector('#refText .refLine:has-text("210")')
  await p.fill('#refFind', 'Original txt 105')
  await p.waitForSelector('#refText .refEntry:has-text("105")')
  await p.fill('#refFind', '')
  await p.waitForSelector('#refText .refLine[data-cited]:has-text("211")')
  await p.waitForSelector('#refText .refLine:has-text("210")')
  await p.click('#refLocation [data-refs=prev]')
  await p.waitForSelector('#refText .refLine:has-text("Original txt 120")')
  await p.click('#refRoot .refTab[value=math]')
  await p.click('[data-refs=indexed]:has-text("递推式")')
  await p.waitForSelector('.refMath .refEntry:has-text("P(j)")')
  assert.match(await p.innerText('.refMath'), /2\*j/)
  assert.equal(await p.locator('[data-doc=math] details').count(), 0)
  await p.click('#references')
  await p.click('#references')
  await p.waitForSelector('#refList .refCard')
  const editions = await checkLibrary(p, browser)
  await p.click('#references')
  await p.click('[data-action=revise]')
  await p.fill('#revisionSheet textarea', '新增第二个结论')
  await p.click('#revisionSheet summary')
  await p.check('#revisionSheet input[type=checkbox]')
  await p.click('[data-rv=save]')
  await p.waitForSelector('#revisionSheet', { state: 'detached' })
  await p.locator('[data-page="source"]').first().click()
  await p.waitForSelector('button[data-action=revise]:has-text("v2")')
  await p.setViewportSize({ width: 375, height: 798 })
  await p.click('[data-action=revise]')
  await p.click('.revRow')
  await p.waitForSelector('#revisionSheet details')
  assert.equal(await p.locator('#revisionSheet details').count(), 1)
  await p.click('#revisionSheet summary')
  await p.locator('#revisionSheet').getByText('Original lemma', { exact: false }).first().waitFor()
  assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth))
  await p.keyboard.press('Escape')
  // Navigate home before the initial project snapshot arrives. A late reply
  // must not narrow the library to the previously selected project.
  const snapshot = '**/api/runs/' + new URL(url).searchParams.get('run')
  const pending = Promise.withResolvers()
  await p.route(snapshot, (route) => pending.promise.then(() => route.continue()), { times: 1 })
  await Promise.all([p.waitForRequest(snapshot), p.reload()])
  await p.click('#home')
  const arrived = p.waitForResponse(snapshot)
  pending.resolve()
  await arrived
  await p.waitForSelector('#pilotHome')
  assert.equal(new URL(p.url()).searchParams.get('run'), null)
  await checkHome(p)
  const otherURL = new URL(url)
  otherURL.searchParams.set('run', other)
  await checkSourcePreview(p, browser, otherURL)
  await checkEditedSources(browser, otherURL, editions)
  await checkIntake(browser, url, other)
  assert.deepEqual(errors, [])
  console.log('Project references, citations, live upload, retained goal and history passed')
} finally {
  if (browser) await browser.close()
  server.kill()
  rmSync(temp, { recursive: true, force: true })
}

async function checkEditedSources(browser, url, editions) {
  const context = await browser.newContext({ locale: 'zh-CN' })
  await context.addInitScript(() => localStorage.setItem('tenon.language', 'zh-CN'))
  // Editing a prepared project does not cause a preparing → paused transition.
  const editor = await context.newPage()
  const reader = await context.newPage()
  try {
    for (const tab of [editor, reader]) {
      tab.setDefaultTimeout(12000)
      await tab.setViewportSize({ width: 1440, height: 900 })
      await tab.goto(url.toString())
      await tab.click('#references')
      await tab.fill('#refQuery', 'paired')
      await tab.waitForSelector('#refList:has-text("没有匹配的资料")')
    }
    await editor.click('[data-project=edit]')
    await editor.waitForSelector('#attached .intakeFile')
    await editor.setInputFiles(
      '#documents',
      ['paired-a.tex', 'paired-b.tex'].map((name) => ({
        name,
        mimeType: 'text/plain',
        buffer: Buffer.from('\\title{Paired sources}\n' + name),
      })),
    )
    await editor.waitForSelector('#attached .intakeFile:nth-child(3)')
    await editor.click('#attached [data-main="1"]')
    await editor.click('#createSubmit')
    for (const tab of [editor, reader]) {
      await tab.bringToFront()
      await tab.waitForSelector('#refList .refCard:nth-child(2)')
      assert.equal(await tab.inputValue('#refQuery'), 'paired')
      assert.match(await tab.innerText('#refList'), /主文档 paired-a.tex/)
      assert.match(await tab.innerText('#refList'), /委托附件 paired-b.tex/)
    }
    // A direct library upload (not a new commission) must invalidate both open shelves.
    await editor.click('[data-refs=add]')
    await editor.setInputFiles('#refFiles', {
      name: 'paired-c.tex',
      mimeType: 'text/plain',
      buffer: Buffer.from('\\title{Paired sources}\n\\bibitem{note} An ambiguous reference.'),
    })
    await editor.click('#refForm .primary')
    await reader.bringToFront()
    await reader.waitForSelector('.refCard:has-text("手动添加 paired-c.tex")', { timeout: 20000 })
    assert.equal(await reader.inputValue('#refQuery'), 'paired')
    await reader.click('.refOpen:has-text("paired-c.tex")')
    await reader.click('.refTab[value=bibliography]')
    await reader.click('.refBib [data-refs=match]')
    await reader.waitForSelector('#refMatches:has-text("主文档 paired-a.tex")')
    assert.match(await reader.innerText('.refMatchEntry'), /^\[note\]/)
    assert.ok(
      await reader
        .locator('.refMatchEntry')
        .evaluate(
          (p) => p.nextElementSibling.getBoundingClientRect().top - p.getBoundingClientRect().bottom >= 8,
        ),
    )
    await reader.fill('#refMatchQuery', 'late-source.tex')
    await reader.waitForSelector('#refMatches:has-text("没有匹配")')
    const changeSource = (data) =>
      editor.evaluate(
        async (data) => {
          const res = await fetch('/api/references', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
          })
          if (!res.ok) throw Error(await res.text())
          return res.json()
        },
        { run: url.searchParams.get('run'), ...data },
      )
    const late = await changeSource({
      action: 'upload',
      file: { name: 'late-source.tex', content: '\\title{Late arrival}\nNew.' },
    })
    await reader.waitForSelector('#refMatches:has-text("late-source.tex")', { timeout: 20000 })
    assert.equal(await reader.inputValue('#refMatchQuery'), 'late-source.tex')
    await reader.check('#refMatches input')
    await changeSource({ action: 'remove', id: late.id })
    await reader.waitForSelector('#refForm .spaceError:has-text("已移除")', { timeout: 20000 })
    assert.ok(await reader.isDisabled('#refForm .primary'))
    await reader.fill('#refMatchQuery', 'PaIrEd-B')
    assert.equal(await reader.locator('#refMatches input').count(), 1)
    assert.match(await reader.innerText('#refMatches'), /委托附件 paired-b.tex/)
    await reader.check('#refMatches input')
    await reader.fill('#refMatchQuery', 'paired-a.tex')
    assert.ok(await reader.isDisabled('#refForm .primary'))
    await reader.fill('#refMatchQuery', 'paired-b.tex')
    assert.ok(await reader.isChecked('#refMatches input'))
    // Two revisions carry the same filename. The current link and the draft
    // must remain distinguishable even when either one is filtered out.
    for (const [title, pdf] of Object.entries(editions)) {
      const response = await editor.request.post(new URL('/api/references/pdf', url).href, {
        headers: { Origin: url.origin, 'Content-Type': pdf.mimeType },
        data: pdf.buffer,
      })
      assert.ok(response.ok())
      const { content, origin } = await response.json()
      await changeSource({
        action: 'upload',
        file: { name: pdf.name + '.txt', content, origin },
        fields: { title },
      })
    }
    await reader.fill('#refMatchQuery', 'couplings.pdf')
    const early = reader.locator('#refMatches label:has-text("初稿"):has-text("1 页") input')
    const saved = reader.locator('#refMatches label:has-text("修订稿"):has-text("3 页")')
    await saved.waitFor({ timeout: 20000 })
    await early.check()
    const replacement = await early.inputValue()
    await reader.fill('#refMatchQuery', '初稿')
    await editor.click('.refTab[value=bibliography]')
    await editor.fill('#refFind', 'ambiguous')
    await editor.click('.refBib [data-refs=match]')
    await editor.fill('#refMatchQuery', '修订稿')
    const target = await editor.locator('#refMatches input').inputValue()
    await editor.check('#refMatches input')
    await editor.click('#refForm .primary')
    await editor.waitForSelector('.refBib [data-refs=open]')
    assert.match(
      await editor.getAttribute('.refBib [data-refs=open]', 'aria-label'),
      /note.*修订稿.*PDF.*3 页/,
    )
    await reader.bringToFront()
    await reader.waitForSelector('.refBib [data-refs=open][value="' + target + '"]', { timeout: 20000 })
    assert.equal(await reader.inputValue('#refMatchQuery'), '初稿')
    assert.ok(await early.isChecked())
    await reader.click('#refForm .primary')
    const warning = reader.locator('#refForm .spaceError:has-text("匹配已更改")')
    await warning.waitFor()
    const message = await warning.innerText()
    assert.match(message, /当前.*3 页.*修订稿\s+将改为.*1 页.*初稿/)
    await reader.fill('#refMatchQuery', '修订稿')
    assert.ok(await reader.isDisabled('#refForm .primary'))
    assert.equal(await warning.innerText(), message)
    await reader.fill('#refMatchQuery', '')
    assert.match(await saved.innerText(), /当前/)
    assert.ok(await early.isChecked())
    await saved.locator('input').check()
    assert.equal(await reader.innerText('#refForm .primary'), '保存')
    assert.ok(await warning.isHidden())
    await early.check()
    assert.equal(await warning.innerText(), message)
    assert.equal(await reader.locator('.refBib [data-refs=open]').getAttribute('value'), target)
    assert.equal(await reader.innerText('#refForm .primary'), '确认替换')
    await reader.click('#refForm .primary')
    const replaced = '.refBib [data-refs=open][value="' + replacement + '"]'
    await reader.waitForSelector(replaced)
    await editor.bringToFront()
    await editor.waitForSelector(replaced, { timeout: 20000 })
    assert.match(await editor.getAttribute(replaced, 'data-ref-hint'), /初稿.*PDF.*1 页/)
    assert.equal(await editor.inputValue('#refFind'), 'ambiguous')
    await reader.click('.refTab[value=meta]')
    await reader.waitForSelector('.refMetric[value=bibliography]:has-text("已收录 1 / 1")')
    await editor.click('.refTab[value=meta]')
    for (const [tab, draft] of [
      [reader, 'reader draft'],
      [editor, 'editor abstract'],
    ]) {
      await tab.click('[data-doc=meta] [data-refs=edit]')
      await tab.fill('#refForm [name=summary]', draft)
    }
    await editor.click('#refForm .primary')
    await editor.waitForSelector('[data-doc=meta]:has-text("editor abstract")')
    await reader.bringToFront()
    await reader.setViewportSize({ width: 375, height: 667 })
    await reader.click('#refForm .primary')
    await reader.waitForSelector('.refConflict:has-text("editor abstract")')
    assert.ok(
      await reader
        .locator('#refDialog')
        .evaluate((el) => el.scrollHeight === el.clientHeight && el.scrollWidth === el.clientWidth),
    )
    assert.equal(await reader.inputValue('#refForm [name=summary]'), 'reader draft')
    assert.ok(await reader.isDisabled('#refForm .primary'))
    await reader.click('.refConflict button:has-text("保留我的修改")')
    await reader.click('#refForm .primary')
    await reader.waitForSelector('[data-doc=meta]:has-text("reader draft")')
    await reader.setViewportSize({ width: 1440, height: 900 })
    await editor.click('[data-doc=meta] [data-refs=edit]')
    await editor.fill('#refForm [name=summary]', 'another draft')
    await reader.click('[data-doc=meta] [data-refs=edit]')
    await reader.fill('#refForm [name=summary]', 'latest draft')
    await reader.click('#refForm .primary')
    await reader.waitForSelector('[data-doc=meta]:has-text("latest draft")')
    await editor.click('#refForm .primary')
    await editor.click('.refConflict button:has-text("使用最新内容")')
    assert.equal(await editor.inputValue('#refForm [name=summary]'), 'latest draft')
    await editor.click('#refForm .primary')
    await editor.waitForSelector('#refDialog', { state: 'hidden' })
    await reader.click('.refMetric[value=bibliography]')
    await reader.click('.refBib [data-refs=line]')
    await reader.waitForSelector('#refText .refLine[data-cited]')
    await reader.goto(new URL('/?run=' + url.searchParams.get('run') + '&panel=owner', url).href)
    // A legacy commission may use an internal storage name. Selection and
    // draft recovery must still fetch that name while showing the original.
    await reader.route('**/api/references', async (route) => {
      const { run, action } = route.request().postDataJSON()
      if (run !== '@library' || action !== 'list') return route.continue()
      const response = await route.fetch()
      const json = await response.json()
      const file = json.items.flatMap((d) => d.files).find((f) => f.name === 'paired-a.tex')
      file.sourceName = 'original-source.tex'
      await route.fulfill({ response, json })
    })
    await reader.click('#ownerAttach')
    await reader.click('.attachmentMenu button:last-child')
    await reader.waitForSelector('#paperPicker .paperChoice:has-text("original-source.tex")')
    for (const [name, label] of [
      ['original-source', '主文档'],
      ['paired-b', '委托附件'],
      ['paired-c', '手动添加'],
    ]) {
      const row = reader.locator('#paperPicker .paperChoice:has-text("' + name + '.tex")')
      assert.ok((await row.textContent()).includes(label), await row.textContent())
    }
    for (const query of ['original-source.tex', 'paired-a.tex']) {
      await reader.fill('#paperPicker input[type=search]', query)
      assert.match(await reader.locator('#paperPicker .paperChoice:visible').textContent(), /original-source/)
    }
    await reader.check('#paperPicker .paperChoice:visible input')
    await reader.click('#paperPicker .primary')
    await reader.waitForSelector('#ownerClips:has-text("original-source.tex")')
    await reader.reload()
    await reader.waitForSelector('#ownerClips:has-text("original-source.tex")')
  } finally {
    await context.close()
  }
}

async function checkSourcePreview(p, browser, url) {
  // The shelf can mount before an intake has any indexed source.
  const run = url.searchParams.get('run')
  let preparing = true
  await p.route('**/api/runs/' + run + '*', async (route) => {
    const response = await route.fetch({ headers: { 'if-none-match': '' } })
    const json = await response.json()
    return route.fulfill({ json: preparing ? { ...json, state: 'preparing' } : json })
  })
  await p.route('**/api/references', async (route) => {
    const body = route.request().postDataJSON()
    if (body.action === 'search' && preparing) return route.fulfill({ json: { items: [] } })
    await route.fallback()
  })
  await p.goto(url.toString())
  await p.click('#references')
  await p.waitForSelector('#refList:has-text("正在收录原稿")')
  const emptySearch = p.waitForResponse(
    (r) => r.url().endsWith('/api/references') && r.request().postDataJSON().query === 'copy.tex',
  )
  await p.fill('#refQuery', 'copy.tex')
  await emptySearch
  preparing = false
  await p.waitForSelector('.refOpen .refCut:has-text("copy.tex")')
  assert.equal(await p.inputValue('#refQuery'), 'copy.tex')
  await p.click('.refOpen')
  await p.click('.refTab[value=text]')
  await p.waitForSelector('#refLocation:has-text("尚未生成项目命题")')
  await p.click('.refLine button[value="2"]')
  await p.waitForSelector('.refLine[data-cited] button[value="2"]')
  await p.click('.refLine button[value="68"]')
  await p.waitForSelector('.refLine[data-cited] button[value="68"]')
  const hint = p.locator('.refNav [role=status]:visible')
  assert.match(await hint.innerText(), /尚未生成项目命题/)
  assert.ok(await hint.evaluate((el) => el.getBoundingClientRect().top > 0))
  assert.equal(await p.locator('#refDialog[open]').count(), 0)
  await p.click('#references')
  await p.route('**/api/projects/template', (route) => route.fulfill({ json: { files: [] } }), { times: 1 })
  await p.click('.requestFrame [data-project=preview]')
  await p.waitForSelector('#projectDialog [role=alert]:has-text("未找到")')
  assert.doesNotMatch(await p.innerText('#projectDialog'), /正在读取/)
  await p.click('#projectDialog button:has-text("返回")')
  await p.click('.requestFrame [data-project=edit]')
  const sheet = await chinesePage(browser)
  await sheet.setContent('<p>Original attachment text</p>')
  const pdf = await sheet.pdf()
  await sheet.close()
  await p.setInputFiles('#documents', { name: 'paper.pdf', mimeType: 'application/pdf', buffer: pdf })
  await p.click('#attached [data-preview]:has-text("paper.pdf")')
  await p.waitForSelector('.uploadPreview canvas')
  await p.click('.uploadPreview [data-pdf=text]')
  await p.waitForSelector('.uploadPreview pre:has-text("Original attachment text")')
  await p.click('.uploadPreview button:has-text("查看原页")')
  await p.waitForSelector('.uploadPreview canvas')
  await p.keyboard.press('Escape')
  await p.waitForSelector('.uploadPreview', { state: 'detached' })
}

async function checkShelfStates(p) {
  let empty = true,
    release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  const api = '**/api/references'
  const serve = async (route) => {
    const { action, query } = route.request().postDataJSON()
    if (action === 'search' && empty) return route.fulfill({ json: { items: [] } })
    if (action === 'search' && query === 'Note' && release) {
      const json = await (await route.fetch()).json()
      json.items[0].status = 'failed'
      return route.fulfill({ json })
    }
    if (action === 'batch' && route.request().postDataJSON().items[0]?.action === 'parse') await gate
    await route.continue()
  }
  await p.route(api, serve)
  await p.click('#references')
  await p.waitForSelector('#refList:has-text("暂无参考资料")')
  empty = false
  await p.fill('#refQuery', 'Note')
  await p.waitForSelector('.refCard [data-state=failed]')
  await p.click('.refCard [data-refs=more]')
  await p.click('#refMenu [data-refs=auto]:has-text("重新解析")')
  await p.waitForSelector('.refCard [data-state=busy]:has-text("解析中")')
  release()
  release = null
  await p.waitForSelector('.refCard .refState:empty', { state: 'attached' })
  await p.unroute(api, serve)
  await p.fill('#refQuery', '')
  await p.waitForSelector('#refList .refCard:nth-child(2)')
  await p.click('#refRoot [data-refs=select]')
  await p.click('#refBatch [data-refs=toggle]')
  await p.fill('#refQuery', 'Note')
  await p.waitForSelector('#refBatch:has-text("隐藏 1")')
  await p.click('#refBatch [data-refs=deep]')
  assert.match(await p.innerText('#refDialog'), /其中 1 项不在当前列表/)
  await p.keyboard.press('Escape')
  await p.click('#refBatch [data-refs=deselect]')
  assert.equal(
    await p.locator('#refBatch [data-refs=auto]:disabled,#refBatch [data-refs=deep]:disabled').count(),
    2,
  )
  await p.fill('#refQuery', '')
  await p.waitForSelector('#refList .refCard:nth-child(2)')
  assert.equal(await p.locator('.refCard[data-checked]').count(), 0)
  await p.click('#refBatch [data-refs=end]')
}

// Network lookups and Pilot calls are stubbed. Import parsing, PDF reading,
// math indexing, citations, editing, status filtering and storage are real.
async function checkLibrary(p, browser) {
  const shot = async (name) => {
    if (!process.env.TENON_REF_SCREENSHOTS) return
    await p.waitForTimeout(200)
    await p
      .locator('#refDialog[open], #sheet.references')
      .last()
      .screenshot({ path: join(process.env.TENON_REF_SCREENSHOTS, name + '.png') })
  }
  let calls = 0,
    bibWrites = 0,
    lookups = 0
  await p.route('**/api/references', async (route) => {
    const request = route.request().postDataJSON()
    const { action, items } = request
    if (action === 'bibfile') ++bibWrites
    if (action === 'batch' && items.every((r) => r.action === 'deep' || r.action === 'recognize')) {
      lookups += items.filter((r) => r.action === 'recognize').length
      const results = items.map(({ action, item, id }, index) => {
        if (action === 'deep') {
          ++calls
          return { index, state: 'done', result: { id } }
        }
        const hit = { ...item, authors: ['T. Author'], title: item.title || 'Geometry of Lines' }
        if (item.text === 'missing') return { index, state: 'failed', error: 'Not found' }
        return {
          index,
          state: 'done',
          result: {
            items: [
              { ...hit, uncertain: item.text === 'ambiguous', existing: item.arxiv ? 'existing-id' : '' },
            ],
          },
        }
      })
      return route.fulfill({ json: { items: results, state: 'completed' } })
    }
    // Do not let an unexpected lookup or a mixed upload + lookup reach the network.
    const work = action === 'batch' ? items : [request]
    if (
      work.some((r) => ['recognize', 'deep'].includes(r.action) || (r.action === 'import' && !r.metadataOnly))
    )
      return route.fulfill({ status: 400, json: { error: 'Unexpected external request' } })
    await route.continue()
  })
  const positions = () =>
    p.evaluate(() =>
      ['#refDialog', '#refImportTabs', '#refForm .primary'].map(
        (s) => document.querySelector(s).getBoundingClientRect().y,
      ),
    )
  const stable = async (initial) => {
    const actual = await positions()
    for (const [i, y] of actual.entries())
      assert.ok(Math.abs(y - initial[i]) <= 1, `${i}: ${y} vs ${initial[i]}`)
  }
  const trigger = (op) => p.click('#refDialog [data-refs="' + op + '"]')
  const primary = () => p.click('#refForm .primary')
  const close = () => p.click('#refDialog [aria-label=关闭]')
  const tab = (key) => p.click('#refImportTabs [value=' + key + ']')
  const file = (name, content) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(content) })
  const choose = async (files) => {
    await p.setInputFiles('#refFiles', files)
    await p.waitForSelector('#refForm:not([inert])')
  }
  const pdfPage = await chinesePage(browser)
  await pdfPage.setContent(
    '<h1>Theorem 1</h1><p>Every point has a position.</p><p>f(80,747)</p><p>Token 总量 80,747</p><p>Batch</p>' +
      '<h1 style="break-before:page">Theorem 2</h1><p>A unique passage on the second page.</p>' +
      '<p>Proposition 5.4. Example.</p><p>Proof. Done.</p><p>(5)</p><p>(4)</p><p>From (4) above.</p>' +
      '<p>Lemma 4. (2) 𝑥 + 𝑦 = 42. Proof. Inspect the negative half-line.</p>' +
      '<h1 style="break-before:page">Theorem 3</h1><p>Final proof. Repeated, Repeated.</p><p>n %<br>2 = 1)</p>' +
      // 130 hits across three batches. Hits 60 and 61 share a line.
      ('Batch '.repeat(10) + '<br>').repeat(12) +
      'Batch '.repeat(9),
  )
  const pdf = await pdfPage.pdf()
  const revised = { name: 'couplings.pdf', mimeType: 'application/pdf', buffer: pdf }
  const original = { ...revised, buffer: await pdfPage.pdf({ pageRanges: '1' }) }
  await pdfPage.close()
  const terms = ['tail', 'shift', 'root']
  const ris = file(
    'transport.ris',
    terms.map((k) => `TY  - UNPB\nTI  - 引用${k}\nAU  - 调研组\nPY  - 2025\nER  -`).join('\n'),
  )
  const bib = file(
    'transport.bib',
    terms.map((k) => `@misc{${k},title={{引用${k}}},author={{调研组}},year={2025}}`).join('\n'),
  )
  let untitled
  for (const [width, height] of [
    [375, 667],
    [1310, 780],
  ]) {
    await p.setViewportSize({ width, height })
    await p.click('[data-refs=add]')
    await p.waitForTimeout(200)
    const anchor = await positions()
    const picker = p.locator('[data-refs=files]')
    const y0 = (await picker.boundingBox()).y
    await shot('upload' + width)
    await tab('copy')
    await stable(anchor)
    await trigger('project')
    await p.waitForSelector('#refEntries .refImportRow')
    await stable(anchor)
    await tab('identify')
    await p.click('#refDialog [value=note]')
    await primary()
    await p.waitForSelector('#refForm .spaceError:not(:empty)')
    assert.ok(await p.isVisible('#refAuto input:checked'))
    await stable(anchor)
    await p.fill('#refForm [name=title]', '草稿')
    assert.equal(await p.innerText('#refForm .spaceError'), '')
    await tab('upload')
    await choose([ris, ris])
    await choose([ris])
    assert.equal(await p.locator('.refImportRow').count(), 3)
    // Reselecting a partially removed RIS must restore just the missing record.
    for (const extra of [[], [revised]]) {
      await p.getByRole('button', { name: '移除 引用tail' }).click()
      assert.equal(await p.locator('#refEntries [data-state=waiting]').count(), 2)
      await choose([ris, ...extra])
      assert.deepEqual(
        (await p.locator('#refEntries [data-state=waiting] strong').allTextContents()).sort(),
        terms.map((k) => '引用' + k).sort(),
      )
      await p.getByRole('button', { name: '联网识别 3 条' }).waitFor()
    }
    // Same names in reverse order, including two TeX versions of identical length.
    const editions = width === 375 ? ['复核本', '研讨本'] : ['研讨本', '复核本']
    const [tex, otherTex] = editions.map((label) => file('curvature.tex', `\\title{Curvature（${label}）}`))
    assert.equal(await p.locator('#refEntries [data-state=ready] label small').count(), 0)
    await choose([tex, otherTex, original])
    const local = p.locator('#refEntries [data-state=ready]')
    assert.equal(await local.locator('input:checked').count(), 4)
    for (const name of ['curvature.tex', 'couplings.pdf']) {
      const versions = local.filter({ hasText: name })
      const details = await versions.locator('label small:visible').allInnerTexts()
      assert.equal(new Set(details).size, 2)
      if (name === 'curvature.tex') {
        assert.deepEqual(
          details.map((s) => s.match(/复核本|研讨本/)?.[0]),
          editions,
        )
        assert.doesNotMatch(details.join(' '), /#\d/)
      }
      for (const detail of details) {
        assert.match(detail, /\d\s*(KiB|MiB|B)\b/)
        assert.doesNotMatch(detail, /\/Users\/|[A-Z]:\\/)
      }
      const boxes = versions.getByRole('checkbox')
      assert.notEqual(await boxes.first().ariaSnapshot(), await boxes.last().ariaSnapshot())
      await boxes.last().uncheck()
    }
    await choose([revised, tex])
    assert.equal(await local.count(), 4)
    assert.equal(await local.locator('input:checked').count(), 2)
    assert.equal(await p.innerText('#refForm .primary'), '添加 2 项')
    assert.ok(await p.locator('#refEntries').evaluate((el) => el.scrollWidth <= el.clientWidth))
    await shot('versions' + width)
    await trigger('reset')
    // Without a title, equal-sized files still need an order-independent identifier.
    await choose(editions.map((label) => file('untitled.tex', label)))
    const ids = (await local.locator('label small').allInnerTexts()).map((s) => s.split(' · ').at(-1))
    assert.equal(new Set(ids).size, 2)
    if (untitled) assert.deepEqual(ids, untitled.toReversed())
    untitled = ids
    await trigger('reset')
    await p.setInputFiles('#refFiles', [
      file('doi.bib', '@misc{x,title={Title},doi={10.1234/math}}'),
      file(
        'doi.ris',
        'TY  - JOUR\nTI  - Title\nDO  - 10.1234/MATH\nER  -\nTY  - JOUR\nTI  - Revised title\nDO  - 10.1234/math\nER  -',
      ),
    ])
    await p.waitForSelector('.refImportRow:has-text("可能重复")')
    assert.equal(await p.locator('.refImportRow').count(), 2)
    await trigger('skip')
    assert.equal(await p.locator('.refImportRow:has-text("可能重复")').count(), 0)
    await trigger('reset')
    const manuscript = file(
      `transport-${width}.tex`,
      String.raw`\title{Transport ${width}}
\cite{tail,shift}
\bibliography{transport}`,
    )
    await choose(width === 375 ? [manuscript, bib, ris] : [ris, manuscript, bib])
    assert.equal(await p.locator('#refEntries [data-state=waiting]').count(), 6)
    assert.equal(await p.locator('.refImportRow:has-text("可能重复")').count(), 3)
    assert.doesNotMatch(await p.innerText('#refEntries'), /[{}]/)
    await trigger('toggleAll')
    assert.equal(await p.isDisabled('#refForm .primary'), true)
    await trigger('toggleAll')
    assert.equal(await p.innerText('#refForm .primary'), '添加 1 项')
    await shot('local' + width)
    assert.ok(await p.locator('#refDialog').evaluate((el) => el.scrollWidth <= el.clientWidth))
    // On mobile, add another version with the same declared filename and a conflicting key.
    const conflict = width === 375
    const revision = file(bib.name, bib.buffer.toString().replace('引用tail', '终稿tail'))
    if (conflict) await choose([revision])
    await primary()
    await p.waitForSelector('#refForm:not([inert]) #refEntries [data-state=done]')
    const linked = p.locator('#refEntries [data-state=linked]')
    const waiting = p.locator('#refEntries [data-state=waiting]')
    if (conflict) {
      const source = p.locator('#refEntries select[data-bib]')
      assert.equal(await source.inputValue(), '')
      assert.equal(await linked.count(), 0)
      assert.ok(await p.isDisabled('#refForm .primary'))
      const options = await source.locator('option:not([value=""])').allTextContents()
      assert.equal(new Set(options).size, 2)
      assert.ok(await p.locator('#refEntries').evaluate((el) => el.scrollWidth <= el.clientWidth))
      await shot('bib-conflict' + width)
      // Browse both same-size versions. Only the confirmed choice may be written.
      for (const [i, title] of ['终稿tail', '引用tail', '终稿tail', '引用tail'].entries()) {
        await p.click('.refImportRow:has(select[data-bib]) .tnChoice')
        await p.locator('#tnList [role=option]').filter({ hasText: title }).click()
        await p.locator('.refBibReview').filter({ hasText: title }).waitFor()
        if (i === 0) {
          await p.uncheck('[data-bib-key=tail]')
          await p.uncheck('[data-bib-key=shift]')
        }
        assert.equal(await p.isChecked('[data-bib-key=tail]'), title === '引用tail')
        assert.equal(await p.isDisabled('[data-refs=applyBib]'), title === '终稿tail')
        assert.equal(await linked.count(), 0)
        assert.equal(bibWrites, 0)
      }
      await shot('bib-preview' + width)
      await trigger('applyBib')
    }
    await linked.nth(1).waitFor()
    if (conflict) assert.equal(bibWrites, 1)
    assert.equal(await linked.count(), 2)
    for (const key of ['tail', 'shift']) {
      const row = linked.filter({ hasText: '引用' + key })
      assert.match(await row.innerText(), /已关联/)
    }
    assert.equal(await p.locator('#refEntries input[type=checkbox]').count(), 0)
    assert.equal(await waiting.filter({ hasText: 'transport.ris' }).count(), 3)
    assert.equal(
      await waiting.filter({ hasText: 'transport.bib' }).filter({ hasText: '引用root' }).count(),
      1,
    )
    assert.equal(await waiting.count(), conflict ? 5 : 4)
    assert.equal(await p.innerText('#refTray [data-refs=online]'), `联网识别 ${conflict ? 5 : 4} 条`)
    assert.equal(lookups, 0)
    assert.equal(calls, 0)
    await shot('linked' + width)
    await p.click('#refForm .primary:has-text("完成")')
    await p.waitForSelector('#refDialog', { state: 'hidden' })
    await p.click(`.refOpen:has-text("Transport ${width}")`)
    await p.click('#refRoot .refTab[value=bibliography]')
    await p.waitForSelector('.refBib:has-text("引用tail")')
    await p.waitForSelector('.refBib:has-text("引用shift")')
    assert.equal(await p.locator('.refBib').count(), 2)
    await p.waitForSelector('.refExternal [data-refs=bibfile]')
    await p.click('#back')
    if (conflict) {
      // The manuscript already exists. A different bibliography alone must neither
      // create another document nor replace its references when the user skips it.
      await p.click('[data-refs=add]')
      await choose([manuscript, file(bib.name, revision.buffer.toString().replace('引用shift', '终稿shift'))])
      await p.getByRole('button', { name: '移除 终稿shift' }).click()
      await primary()
      await p.waitForSelector('#refForm:not([inert]) select[data-bib]', { state: 'attached' })
      assert.match(await p.innerText('#refSummary'), /已有正文 1.*书目未更新 1/)
      assert.doesNotMatch(await p.innerText('#refSummary'), /已添加/)
      assert.match(await p.innerText('#refEntries [data-state=existing] .refState'), /已有正文/)
      await p.click('.refImportRow:has(select[data-bib]) .tnChoice')
      await p.click('#tnList [role=option]:has-text("终稿tail")')
      await p.waitForSelector('.refBibReview:has-text("引用tail"):has-text("终稿tail")')
      assert.deepEqual(await p.locator('[data-bib-key]').evaluateAll((a) => a.map((b) => b.dataset.bibKey)), [
        'tail',
      ])
      await shot('bib-repeat' + width)
      await trigger('skipBib')
      await p.click('#refForm .primary:has-text("完成")')
      assert.equal(bibWrites, 1)
      const existing = p.locator(`.refOpen:has-text("Transport ${width}")`)
      await existing.click()
      await p.click('#refRoot .refTab[value=bibliography]')
      await p.waitForSelector('.refBib:has-text("引用tail")')
      assert.equal(await p.locator('.refBib').count(), 2)
      await p.click('#back')
    }
    if (width === 1310) {
      const allKeys = String.raw`\cite{tail,shift,root}
\bibliography{transport}`
      // Keep both keys behind one DOI row. Dropping a different cited record must exclude only that key.
      await p.click('[data-refs=add]')
      const aliases = file(
        bib.name,
        `@misc{tail,title={引用tail}}
@misc{shift,title={引用shift},doi={10.1234/shift}}
@misc{alias,title={引用shift},doi={10.1234/shift}}
@misc{root,title={引用root}}`,
      )
      await choose([file('filtered.tex', '\\title{Filtered}\n' + allKeys), aliases])
      assert.equal(await waiting.count(), 3)
      await p.getByRole('button', { name: '移除 引用tail' }).click()
      await primary()
      await p.waitForSelector('#refDialog', { state: 'hidden' })
      await p.click('#refRoot .refTab[value=bibliography]')
      await p.waitForSelector('.refExternal:has-text("1 个引用") small[title="tail"]')
      assert.equal(await p.locator('.refBib').count(), 2)
      assert.equal(await p.locator('.refBib:has-text("引用tail")').count(), 0)
      await p.click('#back')
      // TeX uploaded alone still offers the manual supplement even after a previous batch used this name.
      await p.click('[data-refs=add]')
      await choose([file('manual.tex', allKeys)])
      await primary()
      await p.click('#refRoot .refTab[value=bibliography]')
      await p.waitForSelector('.refExternal:has-text("transport.bib"):has-text("3 个引用")')
      await shot('missing')
      await checkBibliographyEdits(p, bib, revision, shot)
      assert.equal(lookups, 0)
      await p.click('#back')
    }
    await p.click('[data-refs=add]')
    await p.waitForTimeout(200)
    await tab('identify')
    await p.click('#refDialog [value=note]')
    await p.fill('#refForm [name=title]', '草稿')
    await tab('upload')
    await p.setInputFiles('#refFiles', [
      file(
        'math.tex',
        String.raw`\title{The geometry of $\mathbb{R}^3$}
\author{T. Author}
\newtheorem{lemma}{Lemma}
\begin{lemma}[Unit ball]\label{lem:ball}
A unit ball has radius one.
\end{lemma}
\begin{proof}
By definition.
\end{proof}
\begin{remark}\label{rem:joint}
Another observation.
\end{remark}
\begin{proof}[Proof of \ref{rem:joint}]
First argument.
\end{proof}
\begin{proof}[Proof of \ref{rem:joint}]
Second argument.
\end{proof}
\begin{thebibliography}{1}
\bibitem{G1} Author, A. Geometry. https://arxiv.org/abs/1234.56789.
\bibitem{G2} T. Author, \emph{Sample Geometry} of $X$. \textbf{8} (1933), 227--231. \href{https://doi.org/10.1234/math}{doi:10.1234/math}.
\end{thebibliography}`,
      ),
      file('other.md', '# Data'),
      file('bad.doc', 'Invalid file'),
    ])
    await p.waitForSelector('#refEntries [data-state=failed]')
    await stable(anchor)
    assert.ok(Math.abs(y0 - (await picker.boundingBox()).y) <= 1)
    await shot('files' + width)
    await tab('identify')
    assert.equal(await p.inputValue('#refForm [name=title]'), '草稿')
    await tab('upload')
    assert.equal(await p.locator('#refEntries .refImportRow').count(), 3)
    assert.ok(await p.locator('#refDialog').evaluate((el) => el.scrollWidth <= el.clientWidth))
    if (width === 375) {
      await close()
      continue
    }
    await primary()
    await p.waitForSelector('#refEntries [data-state=done]:nth-child(2)')
    await stable(anchor)
    await close()
    await p.click('.refOpen:has-text("The geometry")')
    await p.click('#refRoot [value=math]')
    await p.waitForSelector('.refMath .refEntry')
    await shot('math')
    await p.click('.refMath .subtle')
    await p.waitForSelector('#refText:has-text("By definition")')
    await p.click('#back[aria-label="返回数学索引"]')
    await p.waitForSelector('.refMath .refEntry')
    await p.fill('#refFind', 'rem:joint')
    const remark = p.locator('.refMath:has(mark)')
    await remark.waitFor()
    assert.equal(await remark.locator('mark').count(), 1)
    assert.match(await remark.innerText(), /Another observation/)
    assert.doesNotMatch(await remark.innerText(), /\\begin|\\label/)
    await remark.locator('summary').click()
    for (const line of [13, 16]) {
      await remark.locator('details button[value="' + line + '"]').click()
      await p.waitForSelector('#refText .refLine[data-cited]:has-text("Proof of")')
      await p.click('#back[aria-label="返回数学索引"]')
      await remark.locator('details[open]').waitFor()
    }
    await p.click('#refRoot [value=bibliography]')
    await p.waitForSelector('.refBib')
    await p.fill('#refFind', '10.1234/math')
    await p.waitForFunction(() => document.querySelectorAll('.refBib').length === 1)
    const entry = p.locator('.refBib')
    assert.match(await entry.innerText(), /8 \(1933\), 227–231/)
    assert.doesNotMatch(await entry.innerText(), /\\(?:textbf|emph|href)|10\.1234/)
    assert.equal(await entry.locator('a[href="https://doi.org/10.1234/math"]').count(), 1)
    assert.ok(await entry.locator('.mathCompact .katex').count())
    await entry.locator('[data-refs=match]').click()
    await p.waitForSelector('#refForm p .katex')
    assert.doesNotMatch(await p.innerText('#refForm p'), /\\(?:bibitem|emph|textbf|href)/)
    await close()
    await p.click('#refRoot [value=meta]')
    await p.waitForSelector('.refMetric[value=math]:has-text("2 项")')
    await p.waitForSelector('.refMetric[value=bibliography]:has-text("已收录 0 / 2")')
    assert.doesNotMatch(await p.innerText('[data-doc=meta]'), /解析状态|部分解析/)
    await shot('metadata')
    await p.setViewportSize({ width: 375, height: 667 })
    // A viewport change can remount the reader. Hover retries against the live control.
    await p.locator('.refMetric[value=bibliography]').hover()
    assert.ok(await p.locator('[data-doc=meta]').evaluate((el) => el.scrollWidth <= el.clientWidth))
    await shot('metadata375')
    await p.click('.refMetric[value=bibliography]')
    await p.waitForSelector('.refBib')
    await p.setViewportSize({ width, height })
    await p.click('#back')
    await p.click('[data-refs=add]')
    await p.setInputFiles('#refFiles', [
      { name: 'original.pdf', mimeType: 'application/pdf', buffer: pdf },
      file(
        'main.bib',
        '@article{paper,author={T. Author},title={Sample Geometry},year={2023},doi={10.1234/math}}',
      ),
      file('other.ris', 'TY  - JOUR\nTI  - A study in logic\nER  - \n'),
    ])
    await p.waitForSelector('.refImportRow:nth-child(3)')
    assert.equal(await p.innerText('#refForm .primary'), '添加 1 项')
    await primary()
    await p.waitForSelector('#refEntries [data-state=done]')
    assert.equal(lookups, 0)
    await trigger('online')
    await p.waitForSelector('.refImportRow[data-state=ready]:nth-child(3)')
    assert.equal(lookups, 2)
    await primary()
    await p.waitForSelector('#refDialog', { state: 'hidden' })
    await p.waitForSelector('.refOpen:has-text("Sample Geometry")')
    await p.waitForSelector('.refOpen:has-text("A study in logic")')
    await p.waitForSelector('.refOpen:has-text("PDF")')
    await p.click('.refOpen:has-text("PDF")')
    await p.waitForSelector('[data-pdf-reader] canvas')
    await p.click('#refRoot .refTab[value=meta]')
    assert.match(await p.innerText('[data-doc=meta]'), /original\.pdf(?!\.txt)/)
    // The proof starts on the statement line, after two non-BMP variables.
    const highlighted = () =>
      p.evaluate(() => CSS.highlights.get('tenon-pdf')?.values().next().value?.toString())
    await p.click('#refRoot .refTab[value=math]')
    await p.click('.refMath:has-text("引理 4") .subtle')
    await p.waitForSelector('.pdfFoot:has-text("第 2 页")')
    assert.match(await highlighted(), /^Proof\. Inspect the negative/)
    await p.click('#back[aria-label="返回数学索引"]')
    await p.click('#refRoot .refTab[value=text]')
    await p.click('[data-pdf=text]')
    for (const [token, status, expected] of [
      ['negative', '原文匹配', 'negative'],
      ['(5)', '原文匹配', '(5)'],
      ['(4)', '仅定位到页面', undefined],
    ]) {
      await p.fill('#refFind', token)
      await p.locator('#refText .refEntry').filter({ hasText: token }).first().click()
      await p.waitForSelector('.pdfFoot:has-text("' + status + ' 第 2 页")')
      assert.equal(await highlighted(), expected)
      await p.click('#back')
    }
    // Two proofs on this page. The second hit is unique only in context.
    await p.fill('#refFind', 'Proof')
    await p.click('#refText .refEntry:has-text("negative")')
    await p.waitForSelector('.pdfFoot:has-text("原文匹配 第 2 页")')
    assert.equal(await highlighted(), 'Proof')
    const continuation = await p.evaluate(() => {
      const range = CSS.highlights.get('tenon-pdf').values().next().value.cloneRange()
      range.setEndAfter(range.startContainer.parentElement.closest('[data-page]'))
      return range.toString()
    })
    assert.match(continuation, /^Proof\. Inspect the negative/)
    await p.click('#back')
    await p.fill('#refFind', '')
    await p.click('.refLine:has-text("A unique passage") [data-refs=cite]')
    await p.click('#refChoices [value=target]')
    await p.click('#refRoot [data-node=target]')
    const ref = '.refCites [data-refs=open][value$=":pdf"]'
    await p.click(ref)
    const atPage = async (n, phrase) => {
      await p.waitForFunction(
        ([page, phrase]) => {
          const match = CSS.highlights?.get('tenon-pdf')?.values().next().value
          return (
            match?.toString().includes(phrase) &&
            +match.startContainer.parentElement.closest('[data-page]').dataset.page === page &&
            +document.querySelector('.pdfTools input').value === page
          )
        },
        [n, phrase],
      )
      await p.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      )
      assert.equal(await p.inputValue('.pdfTools input'), String(n))
    }
    await atPage(2, 'unique passage')
    await p.click('[data-pdf=find]')
    const checkFocusGap = async () => {
      const gap = await p.locator('.pdfSearch input:focus-visible').evaluate((input) => {
        const style = getComputedStyle(input)
        const outline = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset)
        const count = input.nextElementSibling.getBoundingClientRect()
        return count.left - input.getBoundingClientRect().right - outline
      })
      assert.ok(gap >= 4, `PDF search focus gap: ${gap}px`)
    }
    await p.fill('.pdfSearch input', 'PDF 第 1 页')
    await p.press('.pdfSearch input', 'Enter')
    await p.waitForSelector('.pdfSearch small:has-text("无匹配")')
    await checkFocusGap()
    assert.equal(await p.evaluate(() => CSS.highlights.has('tenon-pdf')), false)
    const arrows = p.locator('.pdfSearch button:disabled')
    assert.equal(await arrows.count(), 2)
    await p.fill('.pdfSearch input', '80747')
    await p.press('.pdfSearch input', 'Enter')
    await atPage(1, '80,747')
    await p.waitForSelector('.pdfSearch small:has-text("1 / 1")')
    await p.fill('.pdfSearch input', 'n%2=1')
    await p.press('.pdfSearch input', 'Enter')
    await atPage(3, '2 = 1')
    await p.waitForSelector('.pdfSearch small:has-text("1 / 1")')
    assert.equal(await arrows.count(), 2)
    await p.fill('.pdfSearch input', 'Repeated')
    await p.press('.pdfSearch input', 'Enter')
    await atPage(3, 'Repeated')
    assert.equal(await arrows.count(), 0)
    const hitLeft = () =>
      p.evaluate(() => {
        const marks = [...CSS.highlights.get('tenon-pdf')]
        return marks.length === 1 && marks[0].getBoundingClientRect().left
      })
    const left = await hitLeft()
    await p.press('.pdfSearch input', 'Enter')
    await p.waitForSelector('.pdfSearch small:has-text("2 / 2")')
    assert.ok(left && (await hitLeft()) > left)
    const atHit = async (n) => {
      await p.waitForSelector(`.pdfSearch small:text-is("${n} / 130")`)
      await atPage(n === 1 ? 1 : 3, 'Batch')
    }
    await p.fill('.pdfSearch input', 'Batch')
    await p.press('.pdfSearch input', 'Enter')
    await atHit(1)
    await checkFocusGap()
    await p.click('[data-pdf=earlier]')
    await atHit(130)
    await p.click('[data-pdf=later]')
    await atHit(1)
    await p.focus('.pdfSearch input')
    for (let i = 1; i < 60; i++) await p.keyboard.press('Enter')
    await atHit(60)
    const before = await hitLeft()
    await p.keyboard.press('Enter')
    await atHit(61)
    assert.ok((await hitLeft()) > before)
    await p.keyboard.press('Shift+Enter')
    await atHit(60)
    assert.equal(await hitLeft(), before)
    await p.fill('.pdfSearch input', 'Final proof')
    await p.press('.pdfSearch input', 'Enter')
    await atPage(3, 'Final proof')
    for (const op of ['plus', 'fit']) {
      await p.click('[data-pdf=' + op + ']')
      await atPage(3, 'Final proof')
    }
    await p.click('#back')
    await p.waitForSelector(ref)
    assert.equal(await p.evaluate(() => CSS.highlights.has('tenon-pdf')), false)
    await p.click('#back')
    await p.waitForSelector('.refTitle')
    const citedLine = (s) => p.locator('.refLine').filter({ hasText: s }).locator('[data-refs=cite]')
    const end = await citedLine('A unique passage').getAttribute('value')
    await citedLine('Every point').click()
    await p.fill('#refForm [name=end]', end)
    await p.click('#refChoices [value=target]')
    await p.waitForSelector('.refCitation:has-text("第 1–2 页")')
    await p.locator('.refCitation:has-text("第 1–2 页") [data-node=target]').click()
    await p.click(ref + ':has-text("第 1–2 页")')
    await p.waitForSelector('.refLine[data-cited]')
    const length = await p.locator('.refLine[data-cited]').count()
    await p.click('[data-refs=page]')
    for (const [n, q] of [
      [1, 'Every point'],
      [2, 'unique passage'],
    ]) {
      if (n === 2) await p.click('[data-pdf=next]')
      await p.waitForFunction(
        ([n, q]) =>
          [...(CSS.highlights.get('tenon-pdf') || [])].some(
            (r) =>
              r.toString().includes(q) &&
              Number(r.startContainer.parentElement.closest('[data-page]').dataset.page) === n,
          ),
        [n, q],
      )
      assert.match(await p.innerText('.pdfFoot span'), /第 1–2 页 · 行/)
    }
    await p.click('[data-pdf=text]')
    await p.waitForSelector('.refLine[data-cited]')
    assert.ok(length > 2)
    assert.equal(await p.locator('.refLine[data-cited]').count(), length)
    await p.click('#back')
    await p.waitForSelector(ref)
    await p.click('#back')
    await p.waitForSelector('.refTitle')
    await p.click('#back')
  }
  await p.click('.refOpen:has-text("The geometry")')
  await p.click('#refRoot [value=meta]')
  await p.waitForSelector('.refMetric[value=bibliography]:has-text("已收录 0 / 2")')
  await p.click('#refRoot [value=bibliography]')
  await p.fill('#refFind', 'G2')
  await p.waitForSelector('.refBib mark')
  assert.equal(await p.locator('.refBib').count(), 1)
  assert.equal(await p.locator('.refBib .refOption').evaluate((el) => getComputedStyle(el).display), 'block')
  await p.click('.refBib [data-refs=open]')
  await p.waitForSelector('.refTitle:has-text("Sample Geometry")')
  await p.click('[data-doc=meta] [data-refs=edit]')
  assert.equal(await p.inputValue('#refForm textarea[name=text]'), '')
  await p.fill('#refForm textarea[name=bibliography]', 'A nested citation')
  await primary()
  await p.waitForSelector('#refDialog[open]', { state: 'detached' })
  await p.click('#refRoot [value=bibliography]')
  await p.fill('#refFind', 'nested')
  await p.waitForSelector('.refBib mark')
  for (const unchanged of [false, true]) {
    await p.click('.refBib [data-refs=match]')
    if (!unchanged) await p.locator('#refMatches input').first().check()
    await primary()
    await p.waitForSelector('#refDialog[open]', { state: 'detached' })
    await p.waitForSelector('.refBib [data-refs=open]')
    assert.equal(await p.inputValue('#refFind'), 'nested')
    assert.equal(await p.getAttribute('#back', 'title'), '返回参考文献')
  }
  await p.click('#back')
  await p.waitForSelector('.refBib mark')
  assert.equal(await p.inputValue('#refFind'), 'G2')
  assert.equal(await p.locator('.refBib').count(), 1)
  await p.click('#back')
  await p.click('[data-refs=add]')
  await tab('identify')
  await p.fill('#refLookup textarea', '2401.12337\n10.1234/another\nmissing\nambiguous')
  await primary()
  await p.waitForSelector('.refImportRow[data-state=review] .tnChoice')
  await shot('recognition')
  assert.equal(await p.locator('.refImportRow[data-state=existing]').count(), 1)
  await p.click('.refImportRow[data-state=review] .tnChoice')
  await p.click('#tnList [role=option]:nth-child(2)')
  await p.fill('[data-fix]', '10.1234/corrected')
  await trigger('retry')
  await p.waitForSelector('.refImportRow[data-state=ready]:nth-child(3)')
  assert.equal(await p.locator('#refEntries input:checked').count(), 3)
  await close()
  await p.click('#refList .refCard:has-text("The geometry") [data-refs=more]')
  await p.click('#refMenu [data-refs=edit]')
  await p.fill('#refForm [name=title]', 'Geometry of Lines')
  await primary()
  await p.waitForSelector('.refTitle:has-text("Geometry of Lines")')
  await p.click('#back')
  await p.click('#refRoot [data-refs=select]')
  await p.click('#refList .refCard:first-child .refOpen')
  await p.click('#refList .refCard:nth-child(3) .refOpen', { modifiers: ['Shift'] })
  assert.equal(await p.locator('#refList [aria-pressed=true]').count(), 3)
  await shot('selected')
  await p.click('#refBatch [data-refs=deep]')
  assert.equal(calls, 0)
  assert.match(await p.innerText('#refDialog'), /3 项资料/)
  await primary()
  await p.waitForSelector('#toast:has-text("已处理 3 项资料")')
  assert.equal(calls, 3)
  await p.click('#refBatch [data-refs=end]')
  await p.click('#refRoot .tnChoice')
  await p.click('#tnList [role=option]:has-text("部分解析")')
  await p.waitForSelector('.refCard')
  assert.equal(await p.locator('.refCard .refState:visible').count(), 0)
  await shot('shelf')
  return { 初稿: original, 修订稿: revised }
}

async function checkBibliographyEdits(p, bib, revision, shot) {
  const rows = p.locator('.refBib')
  const row = (title) => rows.filter({ hasText: title })
  const save = () => p.click('#refForm .primary')
  const edit = async (before, after, note = '') => {
    await p.click('.refTab[value=meta]')
    await p.click('[data-doc=meta] [data-refs=edit]')
    const field = p.getByLabel('补充参考文献')
    assert.equal(await field.inputValue(), before)
    await field.fill(after)
    if (note) await p.fill('#refForm [name=note]', note)
    await save()
  }
  const openRows = async (n) => {
    await p.waitForSelector('#refDialog', { state: 'hidden' })
    await p.click('.refTab[value=bibliography]')
    await row('引用shift').waitFor()
    assert.equal(await rows.count(), n)
  }
  const attach = async (source) => {
    const chooser = p.waitForEvent('filechooser')
    await p.click('.refExternal [data-refs=bibfile]')
    await (await chooser).setFiles(source)
  }
  const match = async (title) => {
    await row(title).locator('[data-refs=match]').click()
    assert.doesNotMatch(await p.innerText('#refForm p'), /[{}]|@misc/)
    await p.check('#refMatches label:has-text("Note / B") input')
    await save()
    await row(title).locator('[data-refs=open]').waitFor()
  }
  // Supplementing a partial list only adds missing keys by default.
  await attach({ ...bib, buffer: Buffer.from(bib.buffer.toString().split('\n')[0]) })
  await row('引用tail').waitFor()
  await attach(revision)
  await p.waitForSelector('.refBibReview [data-bib-key=tail]')
  assert.equal(await p.isChecked('[data-bib-key=tail]'), false)
  assert.equal(await p.isChecked('[data-bib-key=root]'), true)
  assert.equal(await p.innerText('#refForm .primary'), '新增 2')
  await save()
  await row('引用root').waitFor()
  assert.equal(await row('引用tail').count(), 1)
  assert.equal(await rows.count(), 3)
  await p.waitForSelector('.refExternal [data-refs=bibfile]:has-text("重选书目")')
  await shot('supplemented')
  // Replacing an explicitly matched citation requires acknowledgment and keeps its target.
  await match('引用tail')
  const target = await row('引用tail').locator('[data-refs=open]').getAttribute('value')
  await attach(revision)
  await p.waitForSelector('.refBibReview:has-text("引用tail"):has-text("终稿tail")')
  assert.ok(await p.isDisabled('#refForm .primary'))
  await p.check('[data-bib-ack]')
  await p.uncheck('[data-bib-key=tail]')
  await p.check('[data-bib-key=tail]')
  assert.ok(await p.isDisabled('#refForm .primary'))
  await p.check('[data-bib-ack]')
  await save()
  await row('终稿tail').locator('[data-refs=open]').waitFor()
  assert.equal(await row('终稿tail').locator('[data-refs=open]').getAttribute('value'), target)
  assert.equal(await rows.count(), 3)

  // Independent supplements remain separate. Clearing the last line alone must persist.
  const supplement = '[tail] 独立补录'
  const review = p.locator('.refEditReview [data-key=tail]')
  await edit('', supplement)
  await review.waitFor()
  assert.ok(await review.locator('[data-bib-choice=add]').isChecked())
  await save()
  await openRows(4)
  assert.equal(await row('独立补录').locator('.refBibSource').innerText(), '手工补录')
  await edit(supplement, '')
  await openRows(3)
  assert.equal(await row('独立补录').count(), 0)

  // A linked supplement requires confirmation, without appending the accompanying note twice.
  await edit('', '临时补录')
  await openRows(4)
  await match('临时补录')
  const note = '本次校订备忘'
  await edit('临时补录', '', note)
  await p.waitForSelector('.refEditReview:has-text("临时补录"):has-text("解除已有匹配")')
  await save()
  await p.waitForSelector(`[data-doc=meta] p:has-text("${note}")`)
  assert.equal(await p.locator(`[data-doc=meta] p:has-text("${note}")`).count(), 1)
  await openRows(3)
  assert.equal(await row('临时补录').count(), 0)

  // A same-key correction replaces one displayed citation and is protected on reimport.
  await edit('', '[tail] 待修改')
  await review.waitFor()
  await p.fill('#refForm [name=bibliography]', '[tail] 人工修订')
  assert.equal(await review.count(), 0)
  await save()
  await review.filter({ hasText: '人工修订' }).waitFor()
  await review.locator('label:has([data-bib-choice=correct])').click()
  await shot('bib-correct')
  await save()
  await openRows(3)
  assert.equal(await row('终稿tail').count(), 0)
  assert.equal(await row('人工修订').locator('.refBibSource').innerText(), '人工校正')
  assert.equal(await row('人工修订').locator('[data-refs=open]').getAttribute('value'), target)
  await attach(bib)
  await p.waitForSelector('.refBibReview:has-text("恢复跟随书目") [data-bib-key=tail]:enabled')
  assert.equal(await p.isChecked('[data-bib-key=tail]'), false)
  await p.click('#refForm .primary:has-text("保留原书目")')
  await row('人工修订').waitFor()
  await attach(bib)
  await p.check('[data-bib-key=tail]')
  assert.ok(await p.isDisabled('#refForm .primary'))
  await p.check('[data-bib-ack]')
  await save()
  await row('引用tail').locator('[data-refs=open]').waitFor()
  assert.equal(await row('引用tail').locator('[data-refs=open]').getAttribute('value'), target)
  assert.equal(await row('引用tail').locator('.refBibSource').innerText(), bib.name)
  await p.click('.refTab[value=meta]')
  const history = await p.innerText('[data-doc=meta]')
  assert.match(history, /已清空补充参考文献/)
  assert.match(history, /校正 \[tail\][\s\S]*人工修订/)
  assert.match(history, /恢复跟随书目 \[tail\][\s\S]*引用tail/)
}

async function checkHome(p) {
  const shot = async (name) => {
    if (process.env.TENON_REF_SCREENSHOTS)
      await p.screenshot({
        animations: 'disabled',
        path: join(process.env.TENON_REF_SCREENSHOTS, name + '.png'),
      })
  }
  const click = (s) => p.click(s)
  await click('#references[aria-label="文献库"]')
  await p.waitForSelector('.refCard:has-text("Geometry of Lines")')
  await click('.refOpen:has-text("PDF")')
  await p.waitForSelector('[data-pdf-reader] canvas')
  assert.equal(await p.locator('#refRoot [data-refs=all]').count(), 0)
  await click('[data-pdf=outline]')
  await click('.pdfOutline button:has-text("Theorem 2")')
  await p.waitForSelector('.pdfPage[data-page="2"] canvas')
  assert.equal(await p.inputValue('.pdfTools input'), '2')
  await click('.refNav [value=math]')
  await p.waitForSelector('.refMath .refEntry')
  await p.fill('#refFind', 'P54')
  await p.waitForFunction(() => document.querySelectorAll('.refMath').length === 1)
  await p.waitForSelector('.refMath:has-text("5.4"):has-text("第 2 页 · 行") .subtle')
  for (const [query, label] of [
    ['定理２', '定理 2'],
    ['Ｌｅｍｍａ　４', '引理 4'],
    ['命题５．４', '命题 5.4'],
    ['Theorem 5.4', ''],
  ]) {
    await p.fill('#refFind', query)
    await p.waitForSelector(label ? '.refMath mark:has-text("' + label + '")' : '.refIndexEmpty')
    assert.deepEqual(await p.locator('.refMath mark').allTextContents(), label ? [label] : [], query)
    assert.equal(await p.locator('.refMath').count(), label ? 1 : 0, query)
  }
  await p.fill('#refFind', 'Theorem 2')
  await p.waitForSelector('.refMath mark')
  await click('.refMath .refEntry')
  await p.waitForSelector('.pdfPage[data-page="2"] canvas')
  await click('#back[aria-label="返回数学索引"]')
  await p.waitForSelector('.refMath mark')
  assert.equal(await p.inputValue('#refFind'), 'Theorem 2')
  await click('.refNav [value=text]')
  await p.waitForSelector('[data-pdf-reader] canvas')
  await p.fill('.pdfTools input', '3')
  await p.press('.pdfTools input', 'Enter')
  await p.waitForSelector('.pdfPage[data-page="3"] canvas')
  await click('#back')
  // An unindexed edition has neither PDF bookmarks nor extracted headings.
  const withoutIndex = async (route) => {
    if (route.request().postDataJSON().action !== 'detail') return route.fallback()
    const response = await route.fetch()
    const json = await response.json()
    json.index = {}
    await route.fulfill({ response, json })
  }
  await p.route('**/api/references', withoutIndex)
  await click('.refOpen:has-text("PDF")')
  await p.waitForSelector('.pdfPage[data-page="3"] canvas')
  await p.unroute('**/api/references', withoutIndex)
  assert.equal(await p.inputValue('.pdfTools input'), '3')
  await click('[data-pdf=outline]')
  await click('.pdfOutline button:has-text("按页码跳转")')
  assert.equal(await p.locator('.pdfTools input').evaluate((el) => el === document.activeElement), true)
  await click('#back[aria-label="返回文献库"]')
  await p.waitForSelector('#refList .refCard:has-text("Geometry of Lines")')
  // The PDF belongs to the active project. Also check the other project's original on return.
  const shelf = await p.textContent('#refList')
  assert.equal(await p.locator('#refList [data-refs=all]').count(), 0, shelf)
  assert.match(shelf, /原始附件/)
  await click('#refList .refCard:has-text("原始附件") .refMembership')
  await p.waitForSelector('#refAssignments input:checked:disabled')
  await click('#refDialog [aria-label=关闭]')
  await click('[data-refs=add]')
  assert.equal(await p.locator('#refDialog [data-refs=tab]').count(), 2)
  await click('#refDialog [value=identify]')
  await click('#refDialog [value=note]')
  await p.fill('#refForm [name=title]', 'Duality and bounds')
  await p.fill('#refForm textarea[name=text]', 'A local note with no initial project.')
  await click('#refForm .primary')
  await p.waitForSelector('#refText:has-text("local note")')
  assert.equal(await p.locator('#refRoot [data-refs=cite]').count(), 0)
  await p
    .locator('#refText .refLine>span')
    .first()
    .evaluate((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      getSelection().removeAllRanges()
      getSelection().addRange(range)
    })
  await click('#quoteTool')
  await p.waitForSelector('#ownerClips .quoteChip:has-text("第 1 行")')
  await p.reload()
  await p.waitForSelector('.refTitle:has-text("Duality")')
  await click('#back')
  await click('.refTools .tnChoice[aria-label="筛选项目归属"]')
  await click('#tnList [role=option]:has-text("无归属")')
  const note = p.locator('#refList .refCard:has-text("Duality")')
  await note.waitFor()
  assert.equal(await p.locator('.refCard').count(), 1)
  await note.locator('.refMembership').click()
  const check = p.locator('#refAssignments input')
  assert.equal(await check.count(), 2)
  await check.first().check()
  await p.fill('#refProjectQuery', '其他项目')
  await p.waitForSelector('#refAssignments mark')
  await p.fill('#refProjectQuery', '')
  await check.last().check()
  await shot('memberships')
  await click('#refForm .primary')
  await p.waitForSelector('#refList .noResults')
  await click('.refTools .tnChoice[aria-label="筛选项目归属"]')
  await click('#tnList [role=option]:has-text("其他项目")')
  await note.locator('.refMembership:has-text("+1")').waitFor()
  await shot('global-shelf')
  for (const width of [960, 821, 720, 390, 320]) {
    await p.setViewportSize({ width, height: 668 })
    await p.waitForTimeout(70)
    const bad = await p.evaluate(() =>
      [...document.querySelectorAll('header,.refTools:not([hidden]),.refOpen,.refMembership,#sheetBody')]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => [el.className || el.tagName, el.scrollWidth, el.clientWidth]),
    )
    assert.deepEqual(bad, [], String(width) + 'px ' + JSON.stringify(bad))
  }
  await shot('global-mobile')
  await note.locator('.refMembership').click()
  await p.waitForSelector('#refAssignments input:checked')
  await check.first().uncheck()
  await check.last().uncheck()
  await click('#refForm .primary')
  await note.waitFor({ state: 'detached' })
  await click('.refTools .tnChoice[aria-label="筛选项目归属"]')
  await click('#tnList [role=option]:has-text("无归属")')
  await note.locator('.refMembership:has-text("无归属")').waitFor()
  await p.fill('#refQuery', 'duality')
  await note.locator('mark').waitFor()
}

async function checkIntake(browser, url, other) {
  const p = await chinesePage(browser, { viewport: { width: 900, height: 760 } })
  p.setDefaultTimeout(8000)
  await p.goto(url)
  await p.click('#references')
  await p.click('[data-refs=add]')
  await p.click('#refImportTabs [value=copy]')
  const project = p.locator('#refProjects [value="' + other + '"]')
  const nameOnShelf = (await project.innerText()).trim()
  assert.ok(nameOnShelf && !nameOnShelf.includes(other))
  await project.click()
  const previous = p.locator('#refEntries .refImportRow').filter({ hasText: 'copy.txt' })
  await previous.waitFor()
  assert.match(await previous.innerText(), /本项目已有/)
  assert.equal(await previous.locator('input:enabled').count(), 0)
  await p.keyboard.press('Escape')
  await p.click('#pick')
  await p.click('#newProject')
  await p.fill('#commissionText', '仅使用基础 Lean')
  await p.click('#addDocument')
  await p.click('.attachmentMenu button:last-child')
  await p.fill('#paperPicker input[type=search]', nameOnShelf + ' paired')
  for (const name of ['paired-a.tex', 'paired-b.tex']) {
    const row = p.locator('#paperPicker .paperChoice:visible').filter({ hasText: name })
    await row.locator('input').check()
    assert.equal(await row.locator('label').getAttribute('title'), other)
    assert.ok((await row.innerText()).includes(nameOnShelf))
    assert.ok(!(await row.innerText()).includes(other))
  }
  await p.click('#paperPicker .primary')
  await p.waitForSelector('#reviewLine:visible')
  assert.ok(await p.isChecked('#useReview'))
  // Invalidate one selection. Retrying a reduced set should send only the remaining source.
  await p.route(
    '**/api/projects',
    async (route) => {
      const data = route.request().postDataJSON()
      data.reference_sources['paired-a.tex'].review = 'stale'
      await route.continue({ postData: JSON.stringify(data) })
    },
    { times: 1 },
  )
  await p.click('#createSubmit')
  await p.waitForSelector('#intakeError:has-text("标注")')
  await p.locator('.intakeFile').filter({ hasText: 'paired-a.tex' }).locator('[data-remove]').click()
  await p.uncheck('#useReview')
  await p.click('#closeCreate')
  await p.click('#newProject')
  assert.equal(await p.isChecked('#useReview'), false)
  await p.check('#useReview')
  const result = p.waitForResponse(
    (r) => r.url().endsWith('/api/projects') && r.request().method() === 'POST',
  )
  await p.click('#createSubmit')
  const response = await result
  assert.ok(response.ok())
  const { files, reference_sources } = response.request().postDataJSON()
  assert.deepEqual(
    files.map((f) => f.name),
    ['paired-b.tex'],
  )
  assert.deepEqual(Object.keys(reference_sources), ['paired-b.tex'])
  await p.close()
}
