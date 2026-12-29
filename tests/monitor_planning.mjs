import { chinesePage } from './locale.mjs'
// Isolated monitor, mocked scheduling and Pilot, no live projects or external calls.
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'
import { once } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const temp = mkdtempSync(join(tmpdir(), 'planning-'))
const server = spawn(
  process.env.PYTHON || 'python3',
  [
    '-B',
    '-u',
    '-c',
    `
import sys, json, threading, time
from tenon_runtime import startup, commission, scope, budget
from tenon_panel import server as monitor
from tenon_runtime.codex import Codex
from tenon_runtime.state import Journal, RunError, home_path
from tenon_runtime.proof import ProofProject
home=home_path(sys.argv[1])
startup.codex_path=lambda *a,**kw:'/usr/bin/false'
budget._query_quota=lambda *a,**kw:([dict(remaining=90)],None)
run=commission.create(home,dict(problem='研究体积下界',system_env='basic'))['id']
db=Journal.select(home,run)
p=ProofProject.open(db.project)
items=[dict(goal=k,statement=s,short_name=n,start=0,end=0) for k,n,s in [
    ('volume','管族体积主定理','证明管族体积的下界。'),
    ('dimension','豪斯多夫维数','由体积下界推出豪斯多夫维数。')]]
scope.materialize(db,p,scope.assign(db,p,"owner",items=items,assumptions='使用给定假设。',instruction='证明'))
db.event("model_request","manager",role="manager",goal="volume",task="plan")
p.split('volume','由估计推出体积界',[dict(id='bound',statement='有界重数估计')])
# Live status requires the current checked interface, not an event alone.
from tenon_runtime.proof import condition_key
for goal in ('bound','volume'):
    p.declare(goal, dict(workspace='main',file='Main/'+goal+'.lean',decl='Main.'+goal,
                        header='import Init\\n\\ntheorem Main.'+goal+' : True := by'))
result=dict(premises=['bound'],condition_key=condition_key(p.targets,'volume',['bound']))
with db.connect(write=True) as con:
    con.execute("INSERT INTO jobs(agent,goal,workspace,instruction,state,result,updated) VALUES('worker-1','volume','main','','conditional',?,'now')",(json.dumps(result),))
db.event('conditional','worker-1',goal='volume',job=1,premises=['bound'])
p.block('dimension','缺少前置结果')
db.frontier(p.block('bound','需要调整路线'))
db.state('blocked','分支受阻')
def launch(journal,state,data):
    (entry,)=db.rows("SELECT data FROM events WHERE kind='brief'")
    brief=json.loads(entry["data"])
    if 'replan' in data:
        raise RunError("请在设置中登录 Codex")
    db.event("brief_status", "system:scheduler", pilot=brief["pilot"], operation="replan", status="skipped", detail="仍受阻：bound")
    (home/'launch').write_text(json.dumps(brief))
    return dict(ok=True)
from tenon_runtime import project_actions
project_actions._execute_action=launch
def turn(self,prompt,schema,**kw):
    return 'reply',dict(message='请确认优先目标。',action=dict(kind='plan',operation='priority',
        goal='volume',instruction='保留已核验的结果，优先推进管族体积主定理及其依赖。'))
Codex.turn=turn
import sys
sys.path.insert(0,'tests')
from web_fixtures import local_turns
local_turns().start()
def receive():
    while not (home/'approve').exists():
        time.sleep(.05)
    item=json.loads(db.rows("SELECT data FROM events WHERE kind='brief' ORDER BY id DESC LIMIT 1")[0]['data'])
    db.event('brief_status','system:scheduler',pilot=item['pilot'],status='active',detail='正在优先推进 volume')
threading.Thread(target=receive,daemon=True).start()
with monitor.listener(home,0,interactive=True) as s:
    print(str(s.server_port)+'/?run='+run+'&scene=goals')
    s.serve_forever()
`,
    temp,
  ],
  { stdio: ['ignore', 'pipe', 'inherit'] },
)
let browser
const errors = []
try {
  const url = 'http://127.0.0.1:' + String((await once(server.stdout, 'data'))[0]).trim()
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  const p = await chinesePage(browser, { viewport: { width: 1180, height: 740 } })
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(6000)
  const shot = (name) =>
    process.env.SCREENSHOTS &&
    p.screenshot({ path: join(process.env.SCREENSHOTS, 'planning-' + name + '.png'), animations: 'disabled' })
  await p.goto(url)
  await p.waitForSelector('.goalProgress')
  assert.equal(await p.locator('.targets .goalState').count(), 2)
  await p.click('[data-target=dimension]')
  assert.match(await p.innerText('.goalProgress'), /受阻/)
  await p.click('[data-target=volume]')
  await p.waitForSelector('.goalGap[data-node=bound]')
  assert.match(await p.innerText('.goalProgress'), /条件证明[\s\S]*前提待补/)
  assert.match(await p.innerText('.goalProgress'), /直接依赖 0\/1/)
  assert.equal(await p.locator('.goalProgress [title="直接依赖 标记已证 0 其余 1"]').count(), 1)
  await shot('goals')
  await p.click('.goalProgress [data-gaps]')
  await p.waitForSelector('.nodeTrace[open]')
  assert.doesNotMatch(await p.innerText('.conditionNote'), /等待正式核验/)
  await p.click('.traceLeaf[data-leaf=bound]')
  assert.match(await p.innerText('.traceSummary'), /1 条路径/)
  await shot('gaps')
  await p.click('#close')
  await p.click('.goalGap')
  await p.click('#sheet [data-studio=replan][data-goal=bound]')
  assert.match(await p.innerText('#stopProject'), /有界重数/)
  await shot('branch')
  await p.click('[data-studio=cancelStop]')
  await p.click('#close')
  await p.click('#dock [data-studio=replan]')
  assert.match(await p.innerText('#stopProject'), /当前受阻任务/)
  await p.click('[data-studio=cancelStop]')
  await p.click('.goalProgress [data-studio=replan]')
  await p.click('[data-studio=confirmReplan]')
  await p.waitForSelector('#dock [data-studio=resume]:enabled')
  assert.match(await p.innerText('#dock'), /继续规划/)
  assert.equal(await p.locator('[data-studio=replan]').count(), 0)
  await p.click('#journal')
  await p.waitForSelector('#sheet.journal')
  assert.match(await p.innerText('#sheet'), /重新规划未启动/)
  const launchLog = await p.innerText('#sheet')
  assert.match(launchLog, /模型连接验证失败/)
  assert.doesNotMatch(launchLog, /请在设置中登录 Codex/)
  await shot('launch-failed')
  await p.click('#dock [data-studio=resume]')
  await p.waitForSelector('#dock [data-studio=replan]:enabled')
  assert.match(await p.innerText('#sheet'), /未执行重新规划/)
  assert.match(await p.innerText('#sheet'), /仍受阻：\s*L01\s*有界重数估计/)
  await shot('held')
  assert.equal(JSON.parse(readFileSync(join(temp, 'launch'))).goal, 'volume')
  await p.click('#ownerChat')
  await p.fill('#ownerText', '优先推进主定理')
  await p.press('#ownerText', 'Enter')
  await p.waitForSelector('.pilotEdit [data-pilot=review]')
  await shot('proposal')
  await p.click('.pilotEdit [data-pilot=review]')
  await p.waitForSelector('.pilotEdit[data-phase=recorded]')
  await p.click('.pilotEdit summary')
  assert.equal(await p.locator('.proposalValues').evaluate((e) => getComputedStyle(e).textAlign), 'left')
  writeFileSync(join(temp, 'approve'), '')
  await p.waitForSelector('.pilotEdit[data-phase=active]')
  assert.ok(await p.locator('.pilotEdit').evaluate((e) => e.open))
  await shot('active')
  await p.click('#close')
  for (const width of [390, 320]) {
    await p.setViewportSize({ width, height: 760 })
    await p.waitForSelector('.goalProgress')
    assert.ok(await p.locator('.goalView').evaluate((e) => e.scrollWidth <= e.clientWidth))
    await shot('narrow-' + width)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  server.kill()
  rmSync(temp, { recursive: true, force: true })
}
