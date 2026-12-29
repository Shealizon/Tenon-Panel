import { chinesePage } from './locale.mjs'
// Real monitor, conversation, paper store and draft versions. All external
// traffic is simulated using the same tiny TeX and PDF as web_fixtures.py.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { chromium } from 'playwright'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
const home = mkdtempSync(join(tmpdir(), 'tenon-research-'))
const server = spawn(
  process.env.PYTHON || 'python3',
  [
    '-B',
    '-u',
    '-c',
    String.raw`
import json,shutil,sys
from pathlib import Path
sys.path.insert(0,'tests')
from web_fixtures import ATOM,META,TEX,PDF
from tenon_runtime import startup,budget,documents,pilot_web,pilot_tools,model_language
from tenon_runtime.codex import Codex
from tenon_panel.server import listener

startup.codex_path=lambda *a,**kw:'/usr/bin/false'
budget._query_quota=lambda *a,**kw:([dict(remaining=90)],None)
pilot_web._catalog=lambda home=None:()
paper='2004.02763v2'
def arxiv(path,**kw):
    if path.startswith('api/query?'):
        return ATOM
    return {'abs/'+paper:META,'src/'+paper:TEX,'pdf/'+paper:PDF}[path]
documents._arxiv=arxiv
if sys.platform!='darwin' and not shutil.which('pdftotext'):
    documents._pages=lambda raw:['arXiv:'+paper+' [math.PR]']

def respond(self,prompt,schema,**kw):
    def action(kind,message='',**fields):
        return 'pilot',dict(message=message,action=dict(kind=kind,**fields))
    if self.on_search:
        query=json.loads(prompt[len(pilot_web.GUIDE):])['question']
        post=dict(title='作者的帖子',url='https://example.org/post')
        results=[post] if query=='test proof' else []
        self.on_search(dict(action=dict(type='search'),results=results))
        return 'web',dict(message='论文是 Test & proof [1]' if results else '',sources=results)
    guide = pilot_tools.GUIDE + pilot_tools.HOME_GUIDE + model_language.conversation("zh-CN")
    if prompt.startswith(guide):
        context=json.loads(prompt[len(guide):])
        question=context['question']
        if question=='找之前那条帖子':
            return action('web_search',query='unknown post')
        if question=='帖子里提到 Test proof，帮我下载论文':
            return action('web_search',query='test proof')
        assert paper in question
        tex='arXiv-'+paper+'.tex'
        assert tex in [f['name'] for f in context['files']]
        return action('create',title='主定理',value='按论文证明 $n\\le n+2$。',max_agents=2,mode='fast',
            strategy='auto',location='keep',models=[],environment='keep',attachments=[tex],
            evaluate_on_completion=True,budget=[dict(field='max_turns',value=75)])
    if '"results":[]' in prompt and '"error"' in prompt:
        return action('reply','暂未核实来源。可以补充帖子的关键词。')
    if 'https://example.org/post' in prompt:
        return action('paper_search',query='Test proof')
    if '"previews"' in prompt:
        assert 'documentclass' in prompt and 'PDF 第 1 页' in prompt
        return action('reply','帖子[1] 对应这篇论文[2]。',suggestions=['核对论文版本'])
    assert paper in prompt
    return action('paper_fetch',key=paper)
Codex.turn=respond
import sys
sys.path.insert(0,'tests')
from web_fixtures import local_turns
local_turns().start()
with listener(Path(sys.argv[1]),0,interactive=True) as monitor:
    print(monitor.server_port)
    monitor.serve_forever()
`,
    home,
  ],
  { cwd: new URL('../', import.meta.url), stdio: ['ignore', 'pipe', 'inherit'] },
)

let browser, p
const errors = []
try {
  const [port] = await once(server.stdout, 'data')
  const base = 'http://127.0.0.1:' + port.toString().trim() + '/'
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  p = await chinesePage(browser, { viewport: { width: 1120, height: 800 }, reducedMotion: 'reduce' })
  p.setDefaultTimeout(8000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.route('**/api/pilot', (route) => {
    if (route.request().postDataJSON().action !== 'confirm_draft') return route.continue()
    errors.push('意外确认委托')
    return route.abort()
  })
  const send = async (q) => {
    await p.fill('#ownerText', q)
    await p.press('#ownerText', 'Enter')
  }
  const shot = async (name) => {
    if (process.env.SCREENSHOTS)
      await p.screenshot({ path: join(process.env.SCREENSHOTS, 'research-' + name + '.png') })
  }
  const layout = async () =>
    assert.deepEqual(
      await p.evaluate(() =>
        [
          ...document.querySelectorAll(
            '#pilotHome,#ownerList,.researchPaper,.paperActions,.commissionCard,.draftButtons,.commissionFiles,dialog[open]',
          ),
        ]
          .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.id || el.className),
      ),
      [],
    )
  await p.goto(base)
  await p.waitForSelector('#ownerText:enabled')
  await send('找之前那条帖子')
  await p.waitForSelector('.ownerLine:has-text("可以补充帖子的关键词")')
  assert.equal(await p.textContent('#ownerError'), '')
  assert.equal(await p.locator('.webRef,#pilotWeb,#webNotice').count(), 0)
  await send('帖子里提到 Test proof，帮我下载论文')
  const paper = p.locator('.researchPaper')
  await paper.waitFor()
  assert.match(await paper.textContent(), /Test & proof/)
  assert.deepEqual(await p.locator('.webRef').evaluateAll((links) => links.map((a) => a.href)), [
    'https://example.org/post',
    'https://arxiv.org/abs/2004.02763v2',
  ])
  assert.equal(await paper.locator('[data-pilot=suggest]').count(), 1)
  assert.deepEqual(await p.locator('#pilotReplies button').allTextContents(), ['核对论文版本'])
  await shot('paper')
  for (const format of ['TeX', 'PDF']) {
    const tex = format === 'TeX'
    await paper.getByTitle('预览' + format).click()
    await p.waitForSelector('#pilotModal[open] .pdfText')
    assert.match(await p.textContent('#pilotModal .pdfText'), tex ? /\\documentclass/ : /PDF 第 1 页/)
    await p.keyboard.press('Escape')
    const download = p.waitForEvent('download')
    await paper.getByTitle('下载' + format + '原件').click()
    const file = await download
    assert.equal(file.suggestedFilename(), 'arXiv-2004.02763v2.' + (tex ? 'tex.gz' : 'pdf'))
    const bytes = readFileSync(await file.path())
    assert.match(
      tex ? gunzipSync(bytes).toString() : bytes.toString(),
      tex ? /\\title\{Test proof\}/ : /^%PDF-/,
    )
  }
  await p.setViewportSize({ width: 350, height: 700 })
  await paper.scrollIntoViewIfNeeded()
  await layout()
  await shot('narrow-paper')
  await paper.getByRole('button', { name: '形式化主要结论' }).click()
  const card = p.locator('.commissionCard')
  await card.waitFor()
  assert.equal(await p.locator('#homePrompts').evaluate((e) => e.offsetHeight), 0)
  assert.deepEqual(await p.locator('#pilotReplies [data-answer]').allTextContents(), [
    '检查证明目标',
    '解释运行配置',
    '建议证明路线',
  ])
  assert.equal(await p.locator('#pilotReplies [data-pilot=draftConfirm]').count(), 0)
  assert.match(await card.innerText(), /Mathlib/)
  assert.match(await card.innerText(), /并发 2/)
  assert.match(await card.innerText(), /请求上限 75/)
  assert.equal(await card.locator('.commissionFiles button').count(), 1)
  await card.locator('.commissionFiles button').click()
  await p.waitForSelector('#pilotModal[open] .pdfText')
  assert.match(await p.textContent('#pilotModal .pdfText'), /\\documentclass/)
  await p.keyboard.press('Escape')
  await card.locator('details > summary').last().click()
  await layout()
  await shot('narrow-draft')
  await card.locator('[data-pilot=draftEdit]').click()
  await p.waitForSelector('#createProject[open]')
  assert.equal(await p.inputValue('#projectTitle'), '主定理')
  assert.equal(await p.locator('#attached .intakeFile').count(), 1)
  await p.fill('#projectTitle', '主定理修订')
  await layout()
  await p.click('#createSubmit')
  await p.waitForSelector('.commissionCard:has-text("主定理修订")')
  await card.locator('[data-pilot=draftUndo]').click()
  await p.waitForSelector('.ownerLine:has-text("已恢复上一版委托")')
  await p.reload()
  await card.waitFor()
  assert.equal(await card.locator(':scope > summary strong').textContent(), '主定理')
  assert.match(await card.innerText(), /arXiv-2004\.02763v2\.tex/)
  await layout()
  await shot('restored')
  assert.deepEqual(errors, [])
  console.log(
    'Offline post search, graceful fallback, paper previews, downloads, suggestions, draft editing and restore OK',
  )
} catch (error) {
  if (p) console.error(errors, (await p.innerText('body')).slice(-700))
  throw error
} finally {
  await browser?.close()
  server.kill()
  rmSync(home, { recursive: true, force: true })
}
