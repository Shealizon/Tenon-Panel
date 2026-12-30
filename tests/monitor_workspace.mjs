import { suggestions } from '../tenon_panel/web/suggestions.js'
import { chinesePage } from './locale.mjs'
// Exercise the entire Pilot UI against a real monitor and local persistence.
// Stub model replies, quota and resume so no real proof or model call can start.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs'
import { chromium } from 'playwright'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
const home = mkdtempSync(join(tmpdir(), 'tenon-pilot-ui-'))
const proc = spawn(
  process.env.PYTHON || 'python3',
  [
    '-B',
    '-u',
    '-c',
    String.raw`
from pathlib import Path
import sys,time
from tenon_runtime import startup, budget
from tenon_runtime import commission
prepare=commission.start
def delayed(*args,**kw):
    time.sleep(1.5)
    return prepare(*args,**kw)
commission.start=delayed
def launch(journal,state,data):
    assert state == "paused" and data == {"action":"resume"}
    (Path(sys.argv[1]) / "start").write_text(journal.id)
    return dict(ok=True)
from tenon_runtime import project_actions
project_actions._execute_action=launch
from tenon_panel.server import listener
from tenon_runtime.codex import Codex
startup.codex_path=lambda *a,**kw:'/usr/bin/false'
budget._query_quota=lambda *a,**kw:([dict(remaining=90)],None)
def reply(self,prompt,schema,**kw):
    import re,json
    if any(json.dumps(q,ensure_ascii=False) in prompt.split('"question":')[-1][:len(q)+2] for q in json.loads(sys.argv[2])) or re.search(r'"question":"(?:总结本周的研究进展|[^"]{1,64} \[\d{8}-\d{6}-[a-f0-9]{10}\])"',prompt):
        return 'prompt',dict(message='收到首页问题。',action=dict(kind='reply'))
    if '"question":"关闭 Token 上限"' in prompt:
        return 'two',dict(message='取消 Token 限额',action=dict(kind='budget',changes=[dict(field='max_tokens',value=None)]))
    if any('"question":"'+q+'"' in prompt for q in ['打开项目列表','怎么打开项目列表？']):
        return 'two',dict(message='项目列表入口',action=dict(kind='suggest',name='navigate',value='pick'))
    if '"question":"返回首页"' in prompt:
        return 'two',dict(message='主页入口',action=dict(kind='suggest',name='navigate',value='home'))
    if '"question":"跨项目共享标签"' in prompt:
        return 'two',dict(message='暂不支持跨项目共享标签。',action=dict(kind='missing_feature',feature='共享标签'))
    if '"question":"反馈需求「共享标签」"' in prompt:
        return 'two',dict(message='请确认反馈。',action=dict(kind='feedback',category='feature',
                           title='共享标签',detail='在多个项目间共享标签',evidence='',suggestion=''))
    if '"question":"反馈按钮错位"' in prompt:
        assert len(kw['images'])==1
        return 'three',dict(message='请确认反馈。',action=dict(kind='feedback', category='bug',
                           title='按钮错位',detail='打开对话时按钮错位',evidence='窗口缩窄时',suggestion=''))
    if '"question":"这个结论呢"' in prompt:
        return 'answer',dict(message='定理表明该函数处处连续。',action=dict(kind='reply'))
    if '"question":"缺哪些资料"' in prompt:
        return 'two',dict(message='建议优先补充 **示例作者 的两篇前置论文**。',action=dict(kind='reply'))
    if '"question":"缺哪些引用"' in prompt:
        return 'two',dict(message='**建议**优先补充 AB2 和 AB1 原始论文，降低外部依赖造成的阻塞风险。\n\n注意：先核对版本。',action=dict(kind='reply'))
    if '"question":"补充两篇论文"' in prompt:
        return 'two',dict(message='已补充两篇论文。',action=dict(kind='reply'))
    if '"question":"要补其他论文吗"' in prompt:
        return 'two',dict(message='另有三篇相关论文。不建议补充这三篇论文。',action=dict(kind='reply'))
    if '"question":"下一步呢"' in prompt:
        return 'two',dict(message='建议先查找三篇论文，核对版本。',action=dict(kind='reply',
            suggestions=['核对论文版本','下一步呢？','核对论文版本','整理为预设']))
    if '"question":"分析论文"' in prompt:
        kw['on_message']('**读取附件**')
        time.sleep(.85)
        return 'one', dict(message='**定理** $n\\leq n+2$',action=dict(kind='choice',question='范围',options=['只证明主定理','全篇']))
    if '"question":"只证明主定理"' in prompt:
        return 'one',dict(message='请确认',action=dict(kind='create',value='证明 $n\\leq n+2$',title='加二',mode='fast',max_agents=3,lean_slots=5,environment='basic',attachments=['目标.tex']))
    if '"question":"搜索"' in prompt:
        return 'two',dict(message='结果',action=dict(kind='search',query='加二',scope='projects'))
    if '"question":"Lean 并发切换到自动"' in prompt:
        return 'two',dict(message='自动调度 Lean',action=dict(kind='suggest',name='lean_concurrency',value='0'))
    if '"question":"预算"' in prompt:
        return 'two',dict(message='修改上限',action=dict(kind='budget',changes=[dict(field='max_tokens',value=350000)]))
    return 'two',dict(message='建议降低并发',action=dict(kind='suggest',name='concurrency',value='2'))
Codex.turn=reply
import sys
sys.path.insert(0,'tests')
from web_fixtures import local_turns
commission.background.spawn=local_turns().start()
with listener(Path(sys.argv[1]),0,interactive=True) as s:
    print(s.server_port)
    s.serve_forever()
`,
    home,
    JSON.stringify([
      ...new Set(
        Array.from({ length: 24 }, (_, i) => suggestions([], {}, String, (cn) => cn, undefined, i)[0].value),
      ),
    ]),
  ],
  { cwd: new URL('../', import.meta.url), stdio: ['ignore', 'pipe', 'inherit'] },
)
let browser, p
const errors = []
try {
  const [port] = await once(proc.stdout, 'data')
  const base = 'http://127.0.0.1:' + port.toString().trim() + '/'
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  p = await chinesePage(browser, { viewport: { width: 1110, height: 775 }, reducedMotion: 'reduce' })
  p.on('pageerror', (err) => errors.push(err.message))
  p.on('response', (r) => {
    if (new URL(r.url()).pathname.endsWith('/library') && r.status() === 404)
      errors.push('Lean library requested before setup')
  })
  p.setDefaultTimeout(6000)
  const shot = async (name) => {
    if (process.env.SCREENSHOTS)
      await p.screenshot({ path: process.env.SCREENSHOTS + '/pilot-' + name + '.png' })
  }
  const click = (s) => p.click(s),
    wait = (s) => p.waitForSelector(s),
    btn = (op) => '[data-pilot="' + op + '"]'
  const send = async (q) => {
    await p.fill('#ownerText', q)
    await p.press('#ownerText', 'Enter')
  }
  await p.goto(base)
  await wait('#pilotHome #ownerText:enabled')
  const toolbar = 'header .pilotActions'
  assert.deepEqual(await p.locator(toolbar + ' button').evaluateAll((el) => el.map((b) => b.title)), [
    '历史对话',
    '新对话',
    '设置\n右键快速反馈',
    '搜索结论',
  ])
  assert.equal(await p.locator('#pilotHome .pilotActions,#pilotEnvironment,#pilotMode').count(), 0)
  assert.deepEqual(await p.locator(toolbar + ' button').allTextContents(), ['', '', '设置', '搜索结论'])
  await shot('landing')
  for (const which of ['[data-pilot=preferences]', '[data-pilot=search]', '#references', '#library']) {
    const control = p.locator('header ' + which)
    const before = await control.boundingBox()
    await control.hover()
    assert.equal((await control.boundingBox()).width, before.width)
    assert.equal(await p.locator('header .panelLink:hover').count(), 1)
    await p.mouse.move(1, 1)
  }
  for (const width of [960, 821, 720, 390, 320]) {
    await p.setViewportSize({ width, height: 668 })
    assert.ok(
      await p
        .locator('header')
        .evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth &&
            [...el.querySelectorAll('.pilotActions button,#library,#pick')].every(
              (b) => b.offsetWidth >= 32 && b.getBoundingClientRect().right <= innerWidth,
            ),
        ),
    )
    assert.ok(await p.locator('#ownerComposeBox').evaluate((e) => e.scrollWidth <= e.clientWidth))
  }
  await shot('landing-mobile')
  await p.setViewportSize({ width: 1110, height: 775 })
  await p.fill('#ownerText', '草稿')
  await click(btn('start'))
  await p.waitForFunction(() => document.querySelector('#ownerText').value === '')
  await click(btn('history'))
  await wait('#threadList [data-pilot=openDraft]:has-text("草稿")')
  assert.equal(await p.locator('#threadList [data-thread]').count(), 0)
  await click('#threadList [data-pilot=openDraft]')
  await p.waitForFunction(() => document.querySelector('#ownerText').value === '草稿')
  await click(btn('preferences'))
  await wait('header [data-pilot=preferences][aria-expanded=true]')
  await click('.cnTabs [data-tab=pilot]')
  await p.fill('#pilotFloor', '16')
  await p.press('#pilotFloor', 'Enter')
  await wait('#pilotModal .cnSaved:has-text("已保存")')
  await click('#pilotModal ' + btn('dismiss'))
  await p.waitForSelector('#pilotModal', { state: 'hidden' })
  await p.setInputFiles('#ownerFiles', {
    name: '目标.tex',
    mimeType: 'text/plain',
    buffer: Buffer.from('命题 $n\\le n+2$'),
  })
  await send('分析论文')
  await wait('#pilotStream strong')
  await wait('[data-answer="只证明主定理"]')
  assert.equal(
    await p.locator('#pilotSuggestions button,#pilotReplies button,.userLine [data-pilot=fork]').count(),
    0,
  )
  await p.mouse.move(1, 1)
  const opacity = () => p.$eval('.userLine .pilotMeta', (e) => getComputedStyle(e).opacity)
  assert.equal(await opacity(), '0')
  await p.hover('.userLine .chatBody')
  assert.equal(await opacity(), '1')
  await wait('#ownerHistory .katex')
  await click('[data-answer="只证明主定理"]')
  await wait('.pilotProposal')
  assert.ok(
    await p.locator('#ownerComposeBox').evaluate((e) => innerHeight - e.getBoundingClientRect().bottom <= 30),
  )
  assert.match(await p.innerText('.pilotProposal'), /Lean 并发 5/)
  await shot('proposal')
  await click(btn('draftEdit'))
  await wait('#createProject[open]')
  assert.equal(await p.inputValue('#projectTitle'), '加二')
  assert.equal(await p.inputValue('#concurrency'), '3')
  assert.equal(await p.inputValue('#leanSlots'), '5')
  assert.equal(await p.textContent('#createSubmit'), '保存修改')
  await p.fill('#projectTitle', '加二测试')
  await click('#moreConfig')
  const assessment = p.getByRole('switch', { name: '完成后由 Doctor 评估' })
  assert.equal(await assessment.isChecked(), false)
  await assessment.check()
  await shot('assessment')
  const creation = p.waitForRequest(
    (req) => req.url().endsWith('/api/pilot') && req.postDataJSON().action === 'update_draft',
  )
  assert.equal(await p.locator('#attached .intakeFile').count(), 1)
  await click('#createSubmit')
  const draft = (await creation).postDataJSON().draft
  assert.equal(draft.evaluate_on_completion, true)
  assert.equal(draft.lean_slots, 5)
  await wait(btn('draftUndo'))
  const preparing = p.waitForResponse((r) => /\/api\/runs\/[^/]+$/.test(r.url()) && r.status() === 200)
  await click('.commissionCard .creationArrow')
  await click('.attachmentMenu:popover-open button:last-child')
  const preview = await (await preparing).json()
  assert.equal(preview.state, 'preparing')
  assert.equal(preview.lean_slots, 5)
  await wait('[data-commission-target]')
  assert.equal(new URL(p.url()).searchParams.get('run'), preview.id)
  assert.ok(!existsSync(join(home, 'start')))
  assert.equal(await p.locator('html[data-handoff]').count(), 0)
  await wait('#assistantTools [data-pilot=history]')
  await wait('header #pilotToolbar [data-pilot=search]')
  await wait('header #ownerChat[aria-label="对话助手"]:has-text("对话")')
  assert.equal(await p.locator('#dock #ownerChat').count(), 0)
  await shot('preparing')
  await p.reload()
  await wait('[data-commission-target]')
  assert.equal(new URL(p.url()).searchParams.get('run'), preview.id)
  for (let i = 0; i < 60 && !existsSync(join(home, 'start')); i++) await p.waitForTimeout(100)
  await wait('#pilotPanel #ownerText:enabled')
  assert.equal(readFileSync(join(home, 'start'), 'utf8'), new URL(p.url()).searchParams.get('run'))
  assert.equal(await p.locator('#ownerHistory article').count(), 5)
  // The mock launch records the request without starting a worker. Wait for
  // the prepared project, not the transient suggestions during setup.
  await click(btn('suggest') + ':has-text("检查证明目标")')
  await wait('.ownerLine:has-text("降低并发")')
  await wait('.pilotEdit .proposalPair:has-text("3"):has-text("2")')
  await shot('change')
  await click('.ownerLine:has-text("降低并发") ' + btn('review'))
  await wait('#toast:has-text("已提交")')
  assert.equal(await p.isVisible('#pilotModal'), false)
  await p.reload()
  const result = p.locator('.pilotEdit:has-text("并发已更新")')
  await result.waitFor()
  assert.ok(!(await result.evaluate((el) => el.open)))
  await result.locator('summary').click()
  await result.locator('.proposalPair').waitFor()
  assert.equal(await result.locator('button:enabled').count(), 0)
  assert.equal(await result.locator('.opReceipt button:disabled').textContent(), '并发已更新')
  await result.locator('summary').click()
  await send('Lean 并发切换到自动')
  await wait('.pilotEdit .proposalPair:has-text("5"):has-text("自动")')
  await click('.ownerLine:has-text("自动调度 Lean") ' + btn('review'))
  await wait('.pilotEdit:has-text("Lean 并发已更新")')
  await send('怎么打开项目列表？')
  await wait('.pilotLink')
  assert.equal(await p.isVisible('#search'), false)
  await send('打开项目列表')
  await p.fill('#ownerText', '保留此草稿')
  await wait('#search')
  await shot('jump')
  await click('#back')
  await wait('#ownerText:enabled')
  assert.equal(await p.inputValue('#ownerText'), '保留此草稿')
  await p.reload()
  await wait('#ownerText:enabled')
  await wait('.pilotLink')
  assert.equal(await p.isVisible('#search'), false)
  const suggestions = p.locator('#pilotReplies button')
  await send('缺哪些资料')
  await wait('#pilotReplies [data-answer="补充两篇论文"]')
  assert.deepEqual(await suggestions.allTextContents(), ['补充两篇论文'])
  const followup = p.waitForRequest(
    (req) => req.url().endsWith('/api/pilot') && req.postDataJSON().action === 'send',
  )
  await suggestions.click()
  assert.equal((await followup).postDataJSON().message, '补充两篇论文')
  await wait('.ownerLine:has-text("已补充两篇论文")')
  assert.equal(await suggestions.count(), 0)
  await send('缺哪些引用')
  await wait('.ownerLine:has-text("AB2 和 AB1")')
  assert.deepEqual(await suggestions.allTextContents(), ['补充两篇论文'])
  await send('要补其他论文吗')
  await wait('.ownerLine:has-text("三篇相关论文")')
  assert.equal(await suggestions.count(), 0)
  await send('下一步呢')
  await wait('#pilotReplies [data-answer="核对论文版本"]')
  await p.reload()
  await wait('#pilotReplies [data-answer="核对论文版本"]')
  assert.deepEqual(await suggestions.allTextContents(), ['核对论文版本', '整理为预设'])
  // A model-provided label is only a message, even if a local shortcut has that name.
  assert.equal(await suggestions.last().getAttribute('data-pilot'), 'suggest')
  await send('预算')
  await wait('.ownerLine:has-text("修改上限") ' + btn('review'))
  await click('header [data-pilot=preferences]')
  await click('#pilotModal [data-tab=project]')
  await wait('.cnScroll #budgetPanel[open]')
  await click('[data-limit=max_tokens] .limitRow')
  await p.fill('#budget-units', '456')
  await shot('budget-tab')
  await p.keyboard.press('Escape')
  await p.waitForSelector('#budgetPanel[open]', { state: 'hidden' })
  await click('.ownerLine:has-text("修改上限") ' + btn('review'))
  await wait('#ownerError:has-text("未保存的预算")')
  await click('header [data-pilot=preferences]')
  await click('#pilotModal [data-tab=project]')
  await wait('.cnScroll #budgetPanel[open]')
  assert.equal(await p.inputValue('#budget-units'), '456')
  await click('#budgetPanel [data-reset]')
  await click('#pilotModal [data-pilot=dismiss]')
  await p.waitForSelector('#budgetPanel[open]', { state: 'hidden' })
  await click('.ownerLine:has-text("修改上限") ' + btn('review'))
  await wait('.ownerLine:has-text("修改上限") .pilotEdit:has-text("预算已更新")')
  assert.equal(await p.isVisible('#budgetPanel'), false)
  await send('关闭 Token 上限')
  await wait('.pilotEdit[data-risk=high] .proposalPair:has-text("350,000")')
  await click('.pilotEdit[data-risk=high] ' + btn('review'))
  await wait('#pilotModal[open] .proposalWarning')
  await shot('impact')
  await p.setViewportSize({ width: 320, height: 568 })
  assert.deepEqual(
    await p.evaluate(() =>
      [...document.querySelectorAll('#pilotModal,#pilotModal .spaceBody,.pilotEdit,#ownerList')]
        .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 1)
        .map((e) => e.className),
    ),
    [],
  )
  await shot('impact-mobile')
  await click('#pilotModal ' + btn('dismiss'))
  await p.setViewportSize({ width: 1110, height: 775 })
  await click('.pilotEdit[data-risk=high] ' + btn('review'))
  await click('#pilotModal ' + btn('apply'))
  await wait('.ownerLine:has-text("取消 Token 限额") .pilotEdit:has-text("预算已更新")')
  await send('返回首页')
  await wait('#pilotHome #ownerText:enabled')
  await click('#searchReturn[aria-label=返回对话]')
  await wait('#pilotPanel .ownerLine:has-text("主页入口")')
  await send('搜索')
  await wait('#ownerHistory .pilotHits ' + btn('hit'))
  await shot('project')
  await p.hover('#ownerHistory article:last-child')
  await click('#ownerHistory article:last-child ' + btn('fork'))
  await wait('#ownerHistory article:last-child:not(:has(.pilotHits))')
  await click('#assistantTools ' + btn('history'))
  await wait('.pilotThread:has-text("分支")')
  assert.ok(
    await p.locator('#pilotHistory').evaluate((el) => el.matches(':popover-open') && el.clientHeight > 240),
  )
  await shot('popover-project')
  await p.locator('#threadList > div').first().hover()
  await click(btn('star'))
  await wait('#threadList [aria-pressed=true]')
  await p.keyboard.press('Escape')
  await click('#home')
  await wait('#pilotHome #ownerText:enabled')
  assert.ok(await p.isHidden('#budgetWarning'))
  assert.equal(await p.locator('#ownerHistory article').count(), 0)
  await click(btn('search'))
  await p.fill('#pilotQ', '加二')
  await click('#pilotResults ' + btn('hit'))
  await wait('#ownerChat')
  // The assistant was open when leaving the project. Its panel is restored.
  await wait('#ownerText:enabled')
  await p.fill('#ownerText', '草稿')
  await click('#close')
  await click('#ownerChat')
  await wait('#ownerText:enabled')
  assert.equal(await p.inputValue('#ownerText'), '草稿')
  // Collapsed captions reserve no space. The rightmost project stays anchored.
  const links = p.locator('header .panelLinks .panelLink:visible')
  assert.deepEqual(await links.locator('span').allTextContents(), [
    '运行日志',
    '命题库',
    '文献库',
    'Lean 库',
    '对话',
  ])
  const positions = () =>
    p
      .locator('header .panelLinks .panelLink,header #pick')
      .evaluateAll((items) => items.map((item) => item.getBoundingClientRect().toJSON()))
  const captions = () =>
    links.evaluateAll((items) => items.filter((b) => b.querySelector('span').offsetWidth).map((b) => b.id))
  for (const width of [1440, 1061, 821, 680, 390, 320]) {
    await p.setViewportSize({ width, height: 775 })
    await p.mouse.move(1, 1)
    const still = await positions()
    await shot('tools-' + width)
    if (width <= 820) {
      assert.deepEqual(await captions(), [])
      assert.ok(still.every((b) => b.width >= 36 && Math.abs(b.width - still[0].width) < 1))
      assert.ok(await p.locator('#sheet[aria-modal=true]').isVisible())
      assert.equal(await p.locator('header').evaluate((el) => el.inert), true)
      continue
    }
    const icons = await p
      .locator('header .tools')
      .evaluate((e) => e.clientWidth <= 336 && !!e.querySelector('#searchReturn:not([hidden])'))
    assert.deepEqual(await captions(), icons ? [] : ['ownerChat'])
    assert.ok(still.slice(0, 4).every((b) => b.width >= 32 && b.width <= 39))
    await p.hover('#claims')
    assert.deepEqual(await captions(), icons ? [] : ['ownerChat'])
    assert.equal(await p.getAttribute('#ownerChat', 'aria-expanded'), 'true')
    const hovered = await positions()
    assert.equal(hovered.at(-1).right, still.at(-1).right)
    assert.deepEqual(hovered, still)
    assert.ok(Math.abs(hovered[0].left - still[0].left) < 1)
    assert.ok(
      hovered
        .slice(0, 4)
        .every((b, i) => hovered[i + 1].left - b.right >= 4 && hovered[i + 1].left - b.right <= 8),
    )
    assert.equal(await p.locator('#claims:hover').count(), 1)
    assert.ok(
      await p
        .locator('#pick .entityName')
        .evaluate((el) => el.offsetWidth > 24 && el.getBoundingClientRect().right <= innerWidth),
    )
    assert.ok(
      await links.evaluateAll((items) =>
        items.every(
          (b) =>
            b.offsetWidth >= 32 &&
            b.scrollWidth <= b.clientWidth + 1 &&
            b.querySelector('span').getAnimations().length === 0,
        ),
      ),
    )
    await p.mouse.move(1, 1)
    assert.deepEqual(await captions(), icons ? [] : ['ownerChat'])
  }
  // Pointer travel never moves the selected caption or its neighbours.
  await p.setViewportSize({ width: 1440, height: 775 })
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  const measure = await p.evaluateHandle(() => {
    const buttons = [...document.querySelectorAll('header .panelLinks .panelLink')]
    const widths = []
    let frame
    const sample = () => {
      widths.push(buttons.reduce((sum, b) => sum + b.getBoundingClientRect().width, 0))
      frame = requestAnimationFrame(sample)
    }
    sample()
    return () => {
      cancelAnimationFrame(frame)
      return Math.max(...widths) - Math.min(...widths)
    }
  })
  for (const id of ['journal', 'references', 'ownerChat', 'claims', 'library', 'journal']) {
    const rect = await p.locator('#' + id).boundingBox()
    await p.mouse.move(rect.x + 12, rect.y + 16)
    await p.waitForTimeout(35)
  }
  await p.waitForTimeout(180)
  assert.deepEqual(await captions(), ['ownerChat'])
  await p.mouse.move(1, 1)
  await p.waitForTimeout(180)
  assert.deepEqual(await captions(), ['ownerChat'])
  assert.ok((await measure.evaluate((finish) => finish())) < 1)
  await measure.dispose()
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await p.setViewportSize({ width: 390, height: 775 })
  await p.mouse.move(1, 1)
  await p.locator('#journal').focus()
  await p.keyboard.press('Tab')
  assert.deepEqual(await captions(), ['ownerChat'])
  await p.keyboard.press('Enter')
  assert.deepEqual(await captions(), ['claims'])
  await p.press('#splitter', 'Home')
  await p.waitForSelector('#sheet', { state: 'hidden' })
  assert.deepEqual(await captions(), [])
  await p.setViewportSize({ width: 1440, height: 775 })
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  for (const id of ['journal', 'library', 'claims', 'ownerChat', 'references']) {
    await p.hover('#' + id)
    await p.waitForTimeout(245)
    assert.equal(await p.locator('#' + id + ':hover').count(), 1)
    assert.deepEqual(await captions(), [])
    await click('#' + id)
    await p.waitForTimeout(185)
    assert.deepEqual(await captions(), [id])
    await click('#close')
    await p.waitForTimeout(185)
    assert.deepEqual(await captions(), [])
  }
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await click('#ownerChat')
  await wait('#ownerText:enabled')
  await p.setViewportSize({ width: 350, height: 668 })
  await shot('mobile')
  assert.deepEqual(
    await p.evaluate(() =>
      [...document.querySelectorAll('#sheetBody,#pilotPanel,#ownerList')]
        .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 1)
        .map((e) => e.id),
    ),
    [],
  )
  await p.setViewportSize({ width: 1110, height: 775 })
  await click('#home')
  await wait('#pilotHome #ownerText:enabled')
  await send('这个结论呢')
  await wait('#pilotReplies [data-answer="形式化这个结论"]')
  // Explicit project → home is always fresh, even if the project Pilot never opened.
  await p.reload()
  await wait('#pilotReplies [data-answer="形式化这个结论"]')
  await click('#pick')
  await click('#choices [data-select]')
  await wait('#ownerChat')
  await click('#home')
  await wait('#pilotHome #ownerText:enabled')
  await wait('#pilotRecent [data-select]')
  assert.equal(await p.locator('#ownerHistory article').count(), 0)
  await click(btn('preferences'))
  assert.equal(await p.locator('[data-tab=homepage]').count(), 0)
  assert.equal(await p.locator('.cnTabs [data-tab=project]').count(), 0)
  await shot('home-settings')
  await p.setViewportSize({ width: 320, height: 668 })
  assert.ok(await p.locator('.cnTabs').evaluate((el) => el.scrollWidth <= el.clientWidth))
  assert.ok(await p.locator('.cnScroll').evaluate((el) => el.scrollWidth <= el.clientWidth))
  await shot('home-settings-mobile')
  await p.keyboard.press('Escape')
  await wait('#homePrompts [data-pilot=prompt]')
  assert.equal(await p.locator('#homePrompts [data-select], #pilotRecent [data-pilot=prompt]').count(), 0)
  await shot('home-feed-mobile')
  assert.ok(await p.locator('#pilotRecent').evaluate((el) => el.scrollWidth <= el.clientWidth))
  await p.setViewportSize({ width: 1110, height: 775 })
  await shot('home-feed')
  const recentToggle = p.locator('#pilotRecent [data-pilot=toggleRecent]')
  const withRows = await p.locator('#ownerComposeBox').boundingBox()
  await recentToggle.click()
  assert.equal(await p.isVisible('#homeRecentRows'), false)
  assert.ok((await p.locator('#ownerComposeBox').boundingBox()).y > withRows.y)
  await shot('home-folded')
  await recentToggle.click()
  assert.equal(await p.isVisible('#homeRecentRows'), true)
  await p.fill('#ownerText', '输入法')
  await p.dispatchEvent('#ownerText', 'keydown', { key: 'Enter', isComposing: true })
  assert.equal(await p.inputValue('#ownerText'), '输入法')
  await p.fill('#ownerText', '')
  await p.evaluate(() => {
    const start = Element.prototype.animate
    window.flights = []
    Element.prototype.animate = function (...a) {
      if (this.id === 'ownerComposeBox') window.flights.push(a[0][0].transform)
      return start.apply(this, a)
    }
  })
  const sentPrompts = []
  p.on('request', (req) => {
    if (req.url().endsWith('/api/pilot') && req.postDataJSON()?.action === 'send')
      sentPrompts.push([req.postDataJSON().message, req.headers()['x-tenon-language']])
  })
  for (const key of [0, 1]) {
    const item = p.locator('#homePrompts [data-pilot=prompt]').nth(key)
    const msg = await item.getAttribute('data-answer')
    await p.emulateMedia({ reducedMotion: key === 0 ? 'no-preference' : 'reduce' })
    await item.click()
    await wait('#pilotHome .ownerLine:has-text("收到首页问题")')
    assert.equal(await p.evaluate(() => window.flights.length), 1)
    assert.deepEqual(sentPrompts.splice(0), [[msg, 'zh-CN']])
    assert.ok((await p.locator('#pilotHome .userLine').first().innerText()).includes(msg.split(' [')[0]))
    await click('#pilotToolbar [data-pilot=start]')
    await wait('.pilotLanding')
  }
  await wait('#pilotHome #ownerText:enabled')
  await wait('.pilotLanding')
  assert.equal(await p.locator('.pilotGreeting h1').innerText(), '今天想研究什么？')
  assert.equal(await p.locator('.pilotGreeting svg').count(), 0)
  await p.fill('#ownerText', '新的草稿')
  await click(btn('history'))
  await wait('.pilotThread[data-thread]')
  assert.equal(await p.locator('.pilotThread[data-thread]').count(), 3)
  assert.equal(await p.locator('[data-pilot=openDraft]').count(), 1)
  await p.locator('.pilotThread[data-thread]').last().click()
  await wait('.ownerLine:has-text("处处连续")')
  await click(btn('start'))
  await wait('.pilotLanding')
  assert.equal(await p.inputValue('#ownerText'), '')
  await click(btn('history'))
  await click('#threadList [data-pilot=openDraft]:has-text("新的草稿")')
  await p.waitForFunction(() => document.querySelector('#ownerText').value === '新的草稿')
  const screenshot = { name: '截图.png', mimeType: 'image/png', buffer: await p.screenshot() }
  await p.setInputFiles('#ownerFiles', screenshot)
  await click('#ownerClips button.pilotImage')
  await wait('.pictureZoom[open]')
  await p.keyboard.press('Escape')
  await send('反馈按钮错位')
  await wait('.feedbackCard button.pilotImage img[src]')
  await shot('feedback-draft')
  const originalViewport = p.viewportSize()
  await p.setViewportSize({ width: 320, height: 760 })
  const centers = await p.locator('.feedbackCard>div:last-child button').evaluateAll((bs) =>
    bs.map((b) => {
      const { y, height } = b.getBoundingClientRect()
      return y + height / 2
    }),
  )
  assert.equal(centers.length, 3)
  assert.ok(Math.max(...centers) - Math.min(...centers) < 1)
  await shot('feedback-narrow')
  await p.setViewportSize(originalViewport)
  await click(btn('editFeedback'))
  await wait('#feedbackForm')
  await click('#feedbackPhotos [data-delete]')
  assert.equal(await p.locator('#feedbackPhotos img').count(), 0)
  await p.setInputFiles('#feedbackFiles', screenshot)
  await wait('#feedbackPhotos img[src]')
  await p.fill('#feedbackForm [name=detail]', '编辑后描述')
  await shot('feedback-edit')
  await click('#applyFeedback')
  await wait('.feedbackCard:has-text("编辑后描述")')
  await p.setInputFiles('#ownerFiles', screenshot)
  await wait('#ownerClips button.pilotImage')
  await send('附加这个图片：')
  await wait('.ownerLine:has-text("已更新反馈图片") .feedbackCard:has-text("编辑后描述")')
  assert.equal(await p.locator('.feedbackCard').count(), 1)
  assert.equal(await p.locator('.feedbackCard button.pilotImage').count(), 1)
  let failOnce = true
  const attempt = (route) => {
    if (route.request().postDataJSON().action !== 'confirm_feedback' || !failOnce) return route.continue()
    failOnce = false
    return route.fulfill({ status: 409, json: { error: '写入未完成，请重试' } })
  }
  await p.route('**/api/pilot', attempt)
  await click(btn('confirmFeedback'))
  await wait('#ownerError:has-text("写入未完成")')
  assert.ok(await p.locator('.feedbackCard').evaluate((el) => el.open))
  assert.ok(await p.locator(btn('confirmFeedback')).isEnabled())
  await shot('feedback-retry')
  await p.unroute('**/api/pilot', attempt)
  await click(btn('confirmFeedback'))
  await wait('.feedbackReceipt:has-text("反馈已提交")')
  assert.equal(await p.locator('.feedbackCard').count(), 0)
  await p.reload()
  await wait('.feedbackReceipt')
  const receipt = p.locator('details.feedbackReceipt')
  assert.ok(!(await receipt.evaluate((el) => el.open)))
  await receipt.locator('summary').click()
  await receipt.getByText('编辑后描述', { exact: true }).waitFor()
  await receipt.locator('button.pilotImage img[src]').waitFor()
  const link = receipt.locator('button[data-pilot=openIssue]:enabled')
  assert.match(await link.getAttribute('data-issue'), /^[1-9]\d*$/)
  assert.equal(await receipt.locator('button:enabled:not(.pilotImage,[data-pilot=openIssue])').count(), 0)
  await receipt.locator('button.pilotImage').click()
  await wait('.pictureZoom[open]')
  await p.keyboard.press('Escape')
  await shot('feedback-copy')
  await receipt.locator('summary').click()
  await wait('.userLine img[src]')
  await shot('feedback-receipt')
  await send('跨项目共享标签')
  await click('#pilotReplies [data-answer="反馈需求「共享标签」"]')
  await wait('.feedbackCard:has-text("在多个项目间共享标签")')
  assert.equal(await p.locator('.feedbackReceipt').count(), 1)
  await click(btn('cancelFeedback'))
  await wait('.ownerLine:has-text("反馈已取消")')
  await p.reload()
  await wait('.ownerLine:has-text("反馈已取消")')
  assert.equal(await p.locator('.feedbackCard').count(), 0)
  assert.equal(await p.locator('.feedbackReceipt').count(), 1)
  await shot('feedback-cancelled')
  assert.deepEqual(errors, [])
  console.log('Pilot attachment, suggestions, binding, approvals, search, branch and responsive chat OK')
} catch (err) {
  if (p) console.error(errors, (await p.innerText('body')).slice(-650))
  throw err
} finally {
  if (browser) await browser.close()
  proc.kill()
  rmSync(home, { recursive: true, force: true })
}
