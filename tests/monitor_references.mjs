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
commission.create(home,dict(problem='其他项目',system_env='basic',files=[dict(name='copy.md',content='Another text')]))
run=commission.create(home,dict(problem='测试委托',system_env='basic',
    files=[dict(name='input.md',content='# 参考原稿\\nOriginal lemma statement')]))['id']
db=Journal.select(home,run)
p=ProofProject.open(db.project)
item=dict(goal='target',statement='Original lemma',short_name='原目标',start=1,end=2)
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
  await p.click('#refText .refEntry')
  await p.click('#refText [data-refs=cite][value="2"]')
  await p.click('#refChoices [value=target]')
  await p.waitForSelector('#refRoot [data-node=target]')
  await p.click('[data-refs=all]')
  await p.click('[data-refs=add]')
  await p.click('#refDialog [value=identify]')
  await p.click('#refDialog [value=note]')
  await p.fill('#refForm [name=title]', 'Note / B')
  await p.fill('#refForm textarea[name=text]', 'A new reference after assignment')
  await p.click('#refForm .primary')
  await p.waitForSelector('.refTitle:has-text("Note / B")')
  await p.click('#references')
  await p.setViewportSize({ width: 375, height: 798 })
  await checkShelfStates(p)
  assert.ok((await p.innerText('#refList')).includes('1 处引用'))
  await checkLibrary(p, browser)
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
  assert.ok((await p.innerText('#revisionSheet')).includes('Original lemma'))
  assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth))
  await p.keyboard.press('Escape')
  await p.reload()
  await checkHome(p)
  assert.deepEqual(errors, [])
  console.log('Project references, citations, live upload, retained goal and history passed')
} finally {
  if (browser) await browser.close()
  server.kill()
  rmSync(temp, { recursive: true, force: true })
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
    if (action === 'search' && empty) {
      empty = false
      return route.fulfill({ json: { items: [] } })
    }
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
  let calls = 0
  await p.route('**/api/references', async (route) => {
    const { action, items } = route.request().postDataJSON()
    if (action === 'batch' && items.every((r) => r.action === 'deep' || r.action === 'recognize')) {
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
    await stable(anchor)
    await p.fill('#refForm [name=title]', '草稿')
    await tab('upload')
    const file = (name, content) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(content) })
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
\begin{thebibliography}{1}
\bibitem{G1} Author, A. Geometry. https://arxiv.org/abs/1234.56789.
\bibitem{G2} T. Author, \emph{Sample Geometry} of $X$. DOI 10.1234/math.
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
    await p.click('#refRoot [value=bibliography]')
    await p.waitForSelector('.refBib')
    await p.click('#refRoot [value=meta]')
    await p.waitForSelector('.refMetric[value=math]:has-text("1 项")')
    await p.waitForSelector('.refMetric[value=bibliography]:has-text("已匹配 2 / 2")')
    assert.doesNotMatch(await p.innerText('[data-doc=meta]'), /解析状态|部分解析/)
    await shot('metadata')
    await p.setViewportSize({ width: 375, height: 667 })
    await p.locator('.refMetrics').scrollIntoViewIfNeeded()
    assert.ok(await p.locator('[data-doc=meta]').evaluate((el) => el.scrollWidth <= el.clientWidth))
    await shot('metadata375')
    await p.click('.refMetric[value=bibliography]')
    await p.waitForSelector('.refBib')
    await p.setViewportSize({ width, height })
    await p.click('[data-refs=all]')
    await p.click('[data-refs=add]')
    const pdfPage = await chinesePage(browser)
    await pdfPage.setContent(
      '<h1>Theorem 1</h1><p>Every point has a position.</p>' +
        '<h1 style="break-before:page">Theorem 2</h1><p>A unique passage on the second page.</p>' +
        '<h1 style="break-before:page">Theorem 3</h1><p>Final proof.</p>',
    )
    const pdf = await pdfPage.pdf()
    await pdfPage.close()
    await p.setInputFiles('#refFiles', [
      { name: 'original.pdf', mimeType: 'application/pdf', buffer: pdf },
      file(
        'main.bib',
        '@article{paper,author={T. Author},title={Sample Geometry},year={2023},doi={10.1234/math}}',
      ),
      file('other.ris', 'TY  - JOUR\nTI  - A study in logic\nER  - \n'),
    ])
    await p.waitForSelector('.refImportRow:nth-child(3)')
    await primary()
    await p.waitForSelector('.refImportRow[data-state=ready]:nth-child(3)')
    await primary()
    await p.waitForSelector('#refDialog', { state: 'hidden' })
    await p.waitForSelector('.refOpen:has-text("Sample Geometry")')
    await p.waitForSelector('.refOpen:has-text("A study in logic")')
    await p.waitForSelector('.refOpen:has-text("PDF")')
    await p.click('.refOpen:has-text("PDF")')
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
    await p.click('[data-refs=all]')
  }
  await p.click('.refOpen:has-text("The geometry")')
  await p.click('#refRoot [value=bibliography]')
  await p.fill('#refFind', 'G2')
  await p.waitForSelector('.refBib mark')
  assert.equal(await p.locator('.refBib').count(), 1)
  assert.equal(await p.locator('.refBib .refOption').evaluate((el) => getComputedStyle(el).display), 'block')
  await p.click('.refBib [data-refs=open]')
  await p.waitForSelector('.refTitle:has-text("Sample Geometry")')
  await p.click('[data-doc=meta] [data-refs=edit]')
  assert.equal(await p.inputValue('#refForm textarea[name=text]'), '')
  await close()
  await p.click('#back')
  await p.waitForSelector('.refBib mark')
  assert.equal(await p.inputValue('#refFind'), 'G2')
  assert.equal(await p.locator('.refBib').count(), 1)
  await p.click('[data-refs=all]')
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
  await p.click('[data-refs=all]')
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
  await click('#home')
  await click('#references[aria-label="文献库"]')
  await p.waitForSelector('.refCard:has-text("Geometry of Lines")')
  await click('.refOpen:has-text("PDF")')
  await click('.refFormats [data-refs=file]:has-text("PDF")')
  await p.waitForSelector('[data-pdf-reader] canvas')
  await p.fill('.pdfTools input', '3')
  await p.press('.pdfTools input', 'Enter')
  await p.waitForSelector('.pdfPage[data-page="3"] canvas')
  await click('#back')
  await click('.refFormats [data-refs=file]:has-text("PDF")')
  await p.waitForSelector('.pdfPage[data-page="3"] canvas')
  assert.equal(await p.inputValue('.pdfTools input'), '3')
  await click('[data-pdf-reader] [aria-label="返回文献库"]')
  await p.waitForSelector('#refList .refCard:has-text("Geometry of Lines")')
  await click('#refList .refCard:has-text("其他项目") .refMembership')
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
  await click('[data-refs=all]')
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
