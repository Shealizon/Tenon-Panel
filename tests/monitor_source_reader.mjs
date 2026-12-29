// Offline checks for portable sources and read-only draft previews.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { chinesePage } from './locale.mjs'

const temp = mkdtempSync(join(tmpdir(), 'source-reader-'))
const server = spawn(
  process.env.PYTHON || 'python3',
  [
    '-B',
    '-u',
    '-c',
    String.raw`
import sys
sys.path.insert(0, "tests")
from web_fixtures import paper
from tenon_panel.server import listener
from tenon_runtime import commission, papers, references, scope, transfer
from tenon_runtime.proof import ProofProject
from tenon_runtime.state import Journal, home_path
home = home_path(sys.argv[1])
src = home_path(str(home.parent / "source"))
src.mkdir(mode=0o700)
def project(root, file, targets):
    run = commission.create(root, dict(problem="Check", files=[file], system_env="basic"))["id"]
    db = Journal.select(root, run)
    proof = ProofProject.open(db.project)
    items = [dict(goal=g, short_name=g, statement="Test " + g, start=a, end=b) for g,a,b in targets]
    scope.materialize(db, proof, scope.assign(db, proof, "owner", items=items, assumptions="none", instruction="test"))
    return run
pages = [f"Page {i}" for i in range(1,155)]
pages[41:43] = ["Proposition 5.3", "Proposition 5.4"]
lines = []
for i, page in enumerate(pages,1):
    if i == 42: lines += ["example text"] * (1938-len(lines))
    lines += [f"【PDF 第 {i} 页】"]
    if i == 43: lines += ["test"] * (1998-len(lines))
    lines += [page]
    if i == 43: lines += ["proof"] * 10
    if 43 < i < 154: lines += ["example text"] * 170
    if i == 154: lines.append("𝕜" * 10000)
name = "Delta.pdf.txt"
content = "\n".join(lines)
source = papers._save(src, paper(*pages), name, content, "", format="pdf", pages=154)
run = project(src, dict(name=name, content=content, origin=references.receipt(src,source)),
              [("disc",1940,1957),("ball",1999,2007)])
copy = transfer.unpack(home, transfer.package(src, run))["id"]
# Simulate a previously imported package that lost the logical source path.
db = Journal.select(home,copy)
with db.connect(write=True) as conn:
    conn.execute("UPDATE run SET source=?", (str(db.path / "input/paper.tex"),))
lines = [f"line {i}" for i in range(1,1700)]
lines[1356] = "z_0 = 1"
tex = project(home,dict(name="Gamma.tex",content="\n".join(lines)),[("lemma",1359,1365)])
reference = r"""\title{Search fixture}
\begin{lemma}[极值]
其中 r 取极大点。
\end{lemma}
\begin{proof}略。\end{proof}
\newtheorem{theorem}{Theorem}[section]
\newtheorem{lemma}[theorem]{Lemma}
\newtheorem{proposition}[theorem]{Proposition}
\newtheorem{corollary}[theorem]{Corollary}
\section{Introduction}
\section{Bounds}
\begin{theorem}See Theorem 4.1.\end{theorem}
\section{Tools}
\begin{lemma}Apply Theorem 2.1.\end{lemma}
\section{Applications}
\begin{proposition}An application.\end{proposition}
\begin{corollary}A consequence.\end{corollary}
\begin{thebibliography}{2}
\bibitem{early} 初稿，第 3 页，定理 2，2026；定理 30、定理 3.1。
\bibitem{revised} 修订稿，第 5 页，定理 3 和推论 1，2026。
\end{thebibliography}"""
references.dispatch(home,dict(action="upload",run=tex,file=dict(name="search.tex",content=reference)))
# The original page has spaces that are missing in an older extraction.
pages = ["Theorem 2.1 (Exact critical profile).", "Completion of Theorem 2.1", "This completes the proof."]
extracted = "\n\n".join(f"【PDF 第 {i} 页】\n"+s.replace(" ","") for i,s in enumerate(pages,1))
raw = papers._save(home, paper(*pages), "words.pdf.txt", extracted, "", format="pdf", pages=len(pages))
words = references.dispatch(home,dict(action="upload",run=tex,file=dict(
    name="words.pdf.txt",content=extracted,origin=references.receipt(home,raw))))
with listener(home,0,interactive=True) as s:
    print(s.server_port,copy,tex,words["id"])
    s.serve_forever()`,
    join(temp, 'target'),
  ],
  { stdio: ['ignore', 'pipe', 'inherit'] },
)
let browser, p
try {
  const [port, copy, tex, words] = String((await once(server.stdout, 'data'))[0])
    .trim()
    .split(' ')
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  const context = await browser.newContext({ viewport: { width: 1280, height: 820 } })
  p = await chinesePage(context)
  p.setDefaultTimeout(7500)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  const visit = (id, key) => p.goto(`http://127.0.0.1:${port}/?run=${id}&panel=node&node=${key}&scene=tree`)
  for (const [key, page] of [
    ['disc', 42],
    ['ball', 43],
  ]) {
    await visit(copy, key)
    await p.click('#nodeInfo .pmSource:has-text("Delta.pdf")')
    await p.waitForSelector(`.pdfPage[data-page="${page}"] canvas`)
    assert.equal(await p.inputValue('.pdfTools input'), String(page))
  }
  await visit(copy, 'ball')
  await p.click('#attachClaim')
  await p.fill('#ownerText', '核对第 43 页')
  await p.click('#ownerAttach')
  await p.click('.attachmentMenu button:last-child')
  const paper = p.locator('.paperChoice:has-text("Delta")')
  await paper.waitFor()
  await p.fill('#paperPicker input[type=search]', 'Delta.pdf.txt')
  assert.match(await paper.textContent(), /Delta\.pdf(?!\.txt)/)
  await p.check('.paperChoice:has-text("Delta") input')
  await p.click('#paperPicker .primary')
  const files = p.locator('#ownerClips [data-pilot=previewFile]')
  const clip = files.filter({ hasText: 'Delta' })
  await clip.waitFor()
  await p.click('[data-pilot=history]')
  await p.click('#pilotHistory [data-pilot=threadSearch]')
  const draft = p.locator('#threadList:not([inert]) [data-pilot=openDraft]')
  for (const query of ['Delta.pdf', 'Delta.pdf.txt']) {
    await p.fill('#threadQuery', query)
    await draft.waitFor()
    assert.equal(await draft.textContent(), 'Delta.pdf')
  }
  await draft.click()
  await clip.waitFor()
  await p.reload()
  await clip.press('Enter')
  await p.waitForSelector('.uploadPreview canvas')
  assert.equal(await p.textContent('.pdfTools small span'), '154')
  const pageField = p.locator('.pdfTools input')
  const pageStatus = p.locator('.pdfFoot [role=status]')
  const enterPage = async (value, key = 'Enter') => {
    await pageField.fill(value)
    await pageField.press(key)
    assert.equal(await pageField.inputValue(), '2')
  }
  await enterPage(' ２ ')
  await p.waitForSelector('.pdfPage[data-page="2"] canvas')
  for (const value of ['1.5', '2x1', '0', '155', '-1', '1e2', '00123x']) {
    await enterPage(value)
    assert.match(await pageStatus.textContent(), /1–154/)
    assert.ok(await p.isEnabled('.pdfTools [data-pdf=prev]'))
  }
  await enterPage('2')
  assert.doesNotMatch(await pageStatus.textContent(), /1–154/)
  await enterPage('', 'Tab')
  await enterPage('1', 'Escape')
  await p.fill('.pdfTools input', '43')
  await p.press('.pdfTools input', 'Enter')
  await p.waitForSelector('.pdfPage[data-page="43"] canvas')
  const pre = p.locator('.uploadPreview pre')
  const prev = p.locator('.uploadPreview .pmPage button:first-child')
  const next = p.locator('.uploadPreview .pmPage button:last-child')
  const back = p.locator('.uploadPreview button:has-text("查看原页")')
  const extract = p.locator('.uploadPreview [data-pdf=text]')
  await extract.click()
  assert.match(await pre.textContent(), /^【PDF 第 43 页】[\s\S]*Proposition 5.4/)
  assert.doesNotMatch(await pre.textContent(), /第 (1|42|44|154) 页/)
  await prev.click()
  assert.match(await pre.textContent(), /^【PDF 第 42 页】/)
  await next.click()
  await back.click()
  assert.equal(await p.inputValue('.pdfTools input'), '43')
  await p.click('[data-pdf=find]')
  await p.fill('.pdfSearch input', 'Proposition 5.3')
  await p.press('.pdfSearch input', 'Enter')
  await p.waitForSelector('.pdfSearch small:has-text("1 / 1")')
  assert.equal(await p.inputValue('.pdfTools input'), '42')
  await extract.click()
  assert.match(await pre.textContent(), /^【PDF 第 42 页】[\s\S]*Proposition 5.3/)
  await next.click()
  await back.click()
  await p.waitForSelector('.pdfPage[data-page="43"] canvas')
  assert.equal(await p.inputValue('.pdfTools input'), '43')
  await p.click('.uploadPreview > button.icon')
  await p.waitForSelector('.uploadPreview', { state: 'detached' })
  await p.setInputFiles('#ownerFiles', {
    name: 'ellipsoid-transfer.tex',
    mimeType: 'text/plain',
    buffer: Buffer.from(
      [
        'Notes on ellipsoids',
        ...Array(2759).fill('Test'),
        String.raw`Main\allowbreak{}.\allowbreak{}criticalFree`,
        ...Array(5).fill('Done'),
      ].join('\n'),
    ),
  })
  await files.filter({ hasText: 'ellipsoid-transfer' }).click()
  await p.waitForSelector('#pilotModal[open] .pmText:has-text("Notes on ellipsoids")')
  const jump = p.locator('#pilotModal[open] .pmPage input')
  assert.match(await jump.getAttribute('placeholder'), /1–200 .*2766/)
  await jump.fill('2767')
  await jump.press('Enter')
  assert.ok(await jump.evaluate((e) => !e.validity.valid))
  await jump.fill('２７６１')
  await jump.press('Enter')
  const target = p.locator('#pilotModal[open] .pmText .highlight i')
  assert.equal(await target.innerText(), '2761')
  assert.ok(await p.isDisabled('#pilotModal .pmPage button:last-child'))
  await p.keyboard.press('Escape')
  await files.filter({ hasText: 'ellipsoid-transfer' }).click()
  assert.equal(await target.innerText(), '2761')
  await p.click('#pilotModal .pmPage button:first-child')
  await jump.fill('Main.criticalFree')
  await jump.press('Enter')
  assert.equal(await target.innerText(), '2761')
  assert.equal(await p.locator('#pilotModal .pmText .highlight mark').count(), 3)
  await jump.press('Escape')
  await p.keyboard.press('Escape')
  await clip.click()
  await p.waitForSelector('.pdfPage[data-page="43"] canvas')
  assert.equal(await p.inputValue('.pdfTools input'), '43')
  await p.fill('.pdfTools input', '154')
  await p.press('.pdfTools input', 'Enter')
  await p.waitForSelector('.pdfPage[data-page="154"] canvas')
  await extract.click()
  let full = ''
  for (let i = 0; i < 4; i++) {
    const part = await pre.textContent()
    assert.ok(part.length <= 8192)
    assert.doesNotMatch(part, /[\uD800-\uDFFF]/u)
    full += part
    if (await next.isDisabled()) break
    await next.click()
  }
  assert.equal(full, '【PDF 第 154 页】\nPage 154\n' + '𝕜'.repeat(10000))
  assert.ok(await next.isDisabled())
  await p.keyboard.press('Escape')
  await p.waitForSelector('.uploadPreview', { state: 'detached' })
  assert.equal(await p.inputValue('#ownerText'), '核对第 43 页')
  assert.ok(await clip.evaluate((el) => document.activeElement === el))
  await clip.press('Enter')
  await p.waitForSelector('.pdfPage[data-page="154"] canvas')
  assert.equal(await p.inputValue('.pdfTools input'), '154')
  await p.fill('.pdfTools input', '43')
  await p.press('.pdfTools input', 'Enter')
  await p.waitForSelector('.pdfPage[data-page="43"] canvas')
  await extract.click()
  await next.click()
  await p.click('.uploadPreview > button.icon')
  await p.waitForSelector('.uploadPreview', { state: 'detached' })
  await clip.click()
  await p.waitForSelector('.pdfPage[data-page="44"] canvas')
  assert.equal(await p.inputValue('.pdfTools input'), '44')
  await p.keyboard.press('Escape')
  await p.waitForSelector('.uploadPreview', { state: 'detached' })
  await clip.locator('..').locator('[data-clip=files]').click()
  await p.click('#ownerAttach')
  await p.click('.attachmentMenu button:last-child')
  await p.check('.paperChoice:has-text("Delta") input')
  await p.click('#paperPicker .primary')
  await clip.click()
  await p.waitForSelector('.pdfPage[data-page="1"] canvas')
  assert.equal(await p.inputValue('.pdfTools input'), '1')
  await extract.click()
  assert.ok(await prev.isDisabled())
  await p.click('.uploadPreview > button.icon')
  await p.waitForSelector('.uploadPreview', { state: 'detached' })
  // Two destinations on the short final page must scroll to different positions, even at fit width.
  const source = await browser.newPage()
  await source.setContent(
    '<style>body,h1,h2{margin:0}</style><h1>First</h1><h1 style="break-before:page">Last</h1>' +
      '<h2 style="margin-top:72px">Subheading</h2>',
  )
  const buffer = await source.pdf({ outline: true, tagged: true, width: '640px', height: '190px' })
  await source
    .locator('h1')
    .first()
    .evaluate((el) => (el.textContent = 'Other'))
  const revised = await source.pdf({ outline: true, tagged: true, width: '640px', height: '190px' })
  await source.close()
  await p.setInputFiles('#ownerFiles', { name: 'outline.pdf', mimeType: 'application/pdf', buffer })
  await files.filter({ hasText: 'outline.pdf' }).click()
  await p.waitForSelector('.uploadPreview canvas')
  const bookmark = async (label) => {
    await p.click('[data-pdf=outline]')
    await p.locator('.pdfOutline').getByText(label, { exact: true }).click()
    await p.waitForSelector('.pdfOutline', { state: 'hidden' })
    assert.equal(await pageField.inputValue(), '2')
    return p.locator('.pdfScroll').evaluate((area) => area.scrollTop)
  }
  const first = await bookmark('Last')
  assert.ok((await bookmark('Subheading')) > first + 50)
  assert.equal(await bookmark('Last'), first)
  await bookmark('Subheading')
  await p.click('[data-pdf=minus]')
  const reduced = await p.locator('.pdfScroll').evaluate((area) => area.scrollTop)
  assert.ok(Math.abs((await bookmark('Subheading')) - reduced) < 5)
  await p.click('[data-pdf=fit]')
  for (let i = 0; i < 3; i++) await p.click('[data-pdf=plus]')
  const scroll = p.locator('.pdfScroll')
  assert.ok(await scroll.evaluate((el) => el.scrollLeft > 0))
  for (const label of ['Last', 'Subheading']) {
    if (label === 'Subheading') await scroll.evaluate((el) => (el.scrollLeft = el.scrollWidth))
    await bookmark(label)
    assert.equal(await p.innerText('[data-pdf=fit]'), '160%')
    const title = p.locator('.pdfTextLayer').getByText(label, { exact: true })
    await title.waitFor()
    assert.ok(
      await title.evaluate((el) => {
        const { left, right } = el.getBoundingClientRect()
        const view = el.closest('.pdfScroll').getBoundingClientRect()
        return left >= view.left && right <= view.right
      }),
    )
  }
  await p.click('.uploadPreview > button.icon')
  await p.waitForSelector('.uploadPreview', { state: 'detached' })
  await visit(tex, 'lemma')
  await p.click('#nodeInfo .pmSource')
  await p.waitForSelector('.pmText .highlight')
  const text = p.locator('.pmText')
  assert.equal(await text.locator('.highlight').count(), 7)
  assert.ok(
    await text.locator('span:has-text("z_0 = 1")').evaluate((s) => {
      const rect = s.getBoundingClientRect()
      const bounds = s.closest('.pmText').getBoundingClientRect()
      return rect.top >= bounds.top && rect.bottom <= bounds.bottom
    }),
  )
  await p.click('.pmPage button:first-child')
  assert.ok(await text.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight < 2))
  await p.click('.pmPage button:last-child')
  assert.equal(await text.locator('.highlight i').first().innerText(), '1359')
  await p.keyboard.press('Escape')
  await p.click('#references')
  await p.click('.refOpen:has-text("Search fixture")')
  await p.click('.refNav [value=math]')
  await p.fill('#refFind', '极大点')
  const hit = p.locator('.refMath:has(mark)')
  await hit.waitFor()
  assert.match(await hit.innerText(), /极值/)
  await hit.locator('.refEntry').click()
  await p.waitForSelector('.refLine[data-cited]:has([value="3"]) mark:has-text("极大点")')
  await p.click('#back[aria-label="返回数学索引"]')
  await hit.waitFor()
  assert.equal(await p.inputValue('#refFind'), '极大点')
  for (const [query, label] of [
    ['定理2.1', '定理 2.1'],
    ['定理 2', ''],
    ['引理３．１', '引理 3.1'],
    ['Theorem 4.1', ''],
    ['推论4.2', '推论 4.2'],
    ['Theorem2.1', '定理 2.1'],
    ['推论　４．２', '推论 4.2'],
    ['命题4.1', '命题 4.1'],
    ['Corollary 4.2', '推论 4.2'],
  ]) {
    await p.fill('#refFind', query)
    await p.waitForSelector(label ? '.refMath mark:has-text("' + label + '")' : '.refIndexEmpty')
    assert.deepEqual(await p.locator('.refMath mark').allTextContents(), label ? [label] : [], query)
    assert.equal(await p.locator('[data-doc=math] .refEntry').count(), label ? 1 : 0, query)
  }
  await p.click('.refNav [value=bibliography]')
  for (const [query, marks] of [
    ['定理3', ['定理 3']],
    ['定理 3', ['定理 3']],
    ['定理　３', ['定理 3']],
    ['初稿 定理 3', []],
    ['定理 2 修订稿', []],
    ['修订稿 定理3', ['修订稿', '定理 3']],
    ['第3页', ['第 3 页']],
    ['第 3 页', ['第 3 页']],
    ['第 3 页 定理 3', []],
    ['第5页，定理3、推论1', ['第 5 页', '定理 3', '推论 1']],
    ['第5页 · 定理3', ['第 5 页', '定理 3']],
    ['第 3 页，定理 2', ['第 3 页', '定理 2']],
    ['第3页，定理3', []],
    ['第3页,定理3.1', ['第 3 页', '定理 3.1']],
    ['第5页 初稿 定理3', []],
    ['第5页.定理3', []],
    ['、', ['、']],
    ['定理３　修订稿 第５页 推论 1', ['修订稿', '第 5 页', '定理 3', '推论 1']],
    ['第３页 定理３．１', ['第 3 页', '定理 3.1']],
  ]) {
    await p.fill('#refFind', query)
    await p.waitForSelector(marks.length ? '.refBib mark' : '[data-doc=bibliography] .noResults')
    assert.equal(await p.locator('.refBib').count(), marks.length ? 1 : 0, query)
    assert.deepEqual(await p.locator('.refBib mark').allTextContents(), marks, query)
    await p.fill('#refFind', '')
    await p.waitForFunction(() => document.querySelectorAll('.refBib').length === 2)
  }
  await p.goto('http://127.0.0.1:' + port + '/?run=' + tex + '&panel=references&reference=' + words)
  await p.click('[data-pdf=find]')
  for (const q of ['Exact critical profile', 'Exactcriticalprofile', 'Exact criticalprofile']) {
    await p.fill('.pdfSearch input', q)
    await p.press('.pdfSearch input', 'Enter')
    if (q === 'Exact criticalprofile') {
      await p.waitForSelector('.pdfSearch small:has-text("无匹配")')
      continue
    }
    await p.waitForSelector('.pdfFoot:has-text("原文匹配")')
    assert.equal(await p.innerText('.pdfSearch small'), '1 / 1')
    assert.deepEqual(await p.evaluate(() => [...CSS.highlights.get('tenon-pdf')].map(String)), [
      'Exact critical profile',
    ])
  }
  const pdfHit = async (q, count, title) => {
    await p.fill('.pdfSearch input', q)
    await p.press('.pdfSearch input', 'Enter')
    await p.waitForFunction(
      ([value, text]) =>
        document.querySelector('.pdfSearch small').textContent === value &&
        CSS.highlights.get('tenon-pdf')?.values().next().value?.toString() === text,
      [count, title],
    )
  }
  await pdfHit('Theorem 2.1', '1 / 2', 'Theorem 2.1')
  await p.click('[data-pdf=later]')
  await p.waitForSelector('.pdfSearch small:has-text("2 / 2")')
  await pdfHit('Completion ofTheorem2.1', '1 / 1', 'Completion of Theorem 2.1')
  await p.click('[data-pdf=text]')
  await p.fill('#refFind', 'Completion of Theorem 2.1')
  await p.waitForSelector('[data-refs=hit] mark:has-text("CompletionofTheorem2.1")')
  await p.fill('#refFind', 'Exact criticalprofile')
  await p.waitForSelector('#refLocation:has-text("未找到匹配内容")')
  await p.fill('#refFind', 'Exact critical profile')
  const joined = p.locator('[data-refs=hit][value="2"] mark:has-text("Exactcriticalprofile")')
  await joined.click()
  await p.waitForSelector('.pdfFoot:has-text("原文匹配")')
  assert.deepEqual(await p.evaluate(() => [...CSS.highlights.get('tenon-pdf')].map(String)), [
    'Exact critical profile',
  ])
  await p.click('.refNav [value=math]')
  await p.waitForSelector('.refMath:has-text("Exact critical profile")')
  await p.fill('#refFind', '2.1')
  await p.waitForSelector('.refMath mark')
  assert.equal(await p.locator('.refMath .refEntry').getAttribute('value'), '2')
  await p.fill('#refFind', 'Completion')
  await p.waitForSelector('.refMath mark:has-text("Completion")')
  assert.match(await p.innerText('.refMath .refEntry'), /Completion of Theorem 2\.1/)
  await p.click('.refMath [data-refs=completion]')
  await p.waitForSelector('.pdfFoot:has-text("原文匹配")')
  assert.equal(await p.inputValue('.pdfTools input'), '2')
  // Intake attachments remember their own position only for the life of this draft.
  const openDraft = async () => {
    await p.waitForSelector('#pilotHome #ownerText:enabled')
    await p.click('#pick')
    await p.click('#newProject')
    await p.waitForSelector('#intake:visible')
  }
  const reloadDraft = async () => {
    await p.click('#closeCreate')
    await p.reload()
    await openDraft()
    await p.waitForSelector('#attached [data-missing]')
  }
  await p.goto(`http://127.0.0.1:${port}/`)
  await openDraft()
  await p.fill('#commissionText', '仅使用基础 Lean')
  const upload = (name, bytes = buffer) => ({ name, mimeType: 'application/pdf', buffer: bytes })
  await p.setInputFiles('#documents', [upload('a.pdf'), upload('b.pdf')])
  const show = async (name, n, zoom) => {
    await p.locator('#attached [data-preview]').filter({ hasText: name }).click()
    await p.waitForSelector('.pdfPage[data-page="' + n + '"] canvas')
    assert.equal(await pageField.inputValue(), n)
    assert.equal(await p.innerText('[data-pdf=fit]'), zoom)
  }
  const dismiss = async () => {
    await p.click('.uploadPreview > button.icon')
    await p.waitForSelector('.uploadPreview', { state: 'detached' })
  }
  await show('a.pdf', '1', '适宽')
  await p.click('[data-pdf=plus]')
  const y = await bookmark('Subheading')
  await dismiss()
  await show('b.pdf', '1', '适宽')
  await p.click('[data-pdf=minus]')
  await dismiss()
  await p.click('#attached [data-main="1"]')
  await show('a.pdf', '2', '120%')
  assert.ok(Math.abs((await scroll.evaluate((el) => el.scrollTop)) - y) < 3)
  await dismiss()
  await show('b.pdf', '1', '80%')
  await dismiss()
  // B is now the main file. Reattach in reverse order. A and B have identical
  // bytes, so a position keyed by hash alone would overwrite one of them.
  await reloadDraft()
  await p.setInputFiles('#documents', upload('a.pdf'))
  await show('a.pdf', '2', '120%')
  await dismiss()
  assert.ok(await p.isDisabled('#createSubmit'))
  await p.setInputFiles('#documents', upload('b.pdf'))
  await show('b.pdf', '1', '80%')
  await dismiss()
  // Reading after an unconfirmed submission cannot invalidate its retry ID
  // or send reading coordinates to the server.
  const attempts = []
  await p.route('**/api/projects', (route) => {
    attempts.push(route.request().postDataJSON())
    return route.fulfill({ json: {} })
  })
  const trySubmit = async () => {
    await Promise.all([p.waitForResponse('**/api/projects'), p.click('#createSubmit')])
    await p.waitForSelector('#intakeError:not(:empty)')
  }
  await trySubmit()
  await show('b.pdf', '1', '80%')
  await p.click('[data-pdf=fit]')
  await enterPage('2')
  await dismiss()
  await trySubmit()
  assert.ok(attempts[0].request_id)
  assert.deepEqual(attempts[1], attempts[0])
  assert.ok(await p.isHidden('#draftConflict'))
  await p.click('#attached [data-remove="1"]')
  await p.setInputFiles('#documents', upload('a.pdf'))
  await show('a.pdf', '1', '适宽')
  await dismiss()
  await reloadDraft()
  await p.setInputFiles('#documents', upload('b.pdf', revised))
  await p.click('#attached [data-replace]')
  await show('b.pdf', '1', '适宽')
  await p.click('[data-pdf=minus]')
  await dismiss()
  await p.click('#clearCreate')
  await p.waitForSelector('#undoClear')
  await p.setInputFiles('#documents', upload('b.pdf', revised))
  await show('b.pdf', '1', '适宽')
  // Reload straight from the reader, before a debounced location write can finish.
  await p.click('[data-pdf=plus]')
  await enterPage('2')
  await p.reload()
  await openDraft()
  await p.setInputFiles('#documents', upload('b.pdf', revised))
  await show('b.pdf', '2', '120%')
  // Moving a stale reader after another tab cleared the draft must not restore it.
  const peer = await context.newPage()
  peer.on('pageerror', (e) => errors.push(e.message))
  // The picker is usable before the connection is ready to open a draft.
  let releasePilot
  const gate = new Promise((resolve) => {
    releasePilot = resolve
  })
  await peer.route('**/pilot.js', (route) => gate.then(() => route.continue()), { times: 1 })
  try {
    await Promise.all([
      peer.waitForRequest('**/pilot.js'),
      peer.goto(p.url(), { waitUntil: 'domcontentloaded' }),
    ])
    await peer.click('#pick')
    await peer.waitForSelector('#newProject')
    assert.ok(await peer.isDisabled('#newProject'))
  } finally {
    releasePilot()
  }
  await peer.waitForSelector('#newProject:enabled')
  await peer.click('#newProject')
  await peer.waitForSelector('#intake:visible')
  await peer.waitForSelector('#attached [data-missing]')
  await peer.click('#clearCreate')
  await peer.waitForSelector('#undoClear')
  await p.click('[data-pdf=minus]')
  await dismiss()
  assert.equal(
    await peer.evaluate(() =>
      navigator.locks.request('tenon.intake.new', () => localStorage.getItem('tenon.intake.new')),
    ),
    null,
  )
  await peer.close()
  assert.deepEqual(errors, [])
  console.log('Imported PDF spans, draft page/search/return and adjacent TeX lines passed')
} catch (e) {
  if (p) console.error((await p.innerText('body')).slice(-500))
  throw e
} finally {
  await browser?.close()
  server.kill()
  rmSync(temp, { recursive: true, force: true })
}
