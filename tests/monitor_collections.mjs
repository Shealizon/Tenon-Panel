// Project organization with a real local journal, no model calls.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { chromium } from 'playwright'
const server = spawn(
  process.env.PYTHON || 'python3',
  [
    '-B',
    '-u',
    '-c',
    String.raw`
import os, signal, sys
sys.path.insert(0,'tests')
from web_fixtures import PresetFixture
from tenon_panel.server import listener
from tenon_runtime.project_actions import _update_project
signal.signal(signal.SIGTERM,lambda *args:sys.exit(0))
f=PresetFixture()
f.setUp()
try:
    os.environ["CODEX_HOME"]=str(f.home/'codex')
    _update_project(f.project, {"title":"A proof of Fermat's little theorem"})
    _update_project(f.delivered(), {"title":"Addition is commutative"})
    _update_project(f.delivered(), {"title":"The odd prime lemma"})
    from tenon_runtime import collections
    def reply(self, prompt, schema, **kw):
        if set(schema["properties"])=={"message"}:
            return "home",dict(message="Inspect prime numbers")
        if '"question":"organize projects"' in prompt:
            assert "A proof of Fermat's little theorem" in prompt
            return "mock",dict(message="Review the plan.",action=dict(
                kind="organize_collections", create=[dict(name="Number theory",description="Prime numbers")],
                moves=[dict(id=f.project.id,collection="Number theory",reason="Prime powers")]))
        assert "Number theory" in prompt
        k = collections.read(f.home)["groups"][0]["id"]
        return "mock",dict(message="Draft",action=dict(kind="create",title="Euclid",
            mode="economy",max_agents=2,environment="basic",value="Prove infinitely many primes.",collection=k))
    f.turn.side_effect = reply
    with listener(f.home,0,interactive=True) as http:
        print(f"http://127.0.0.1:{http.server_port}/?run={f.project.id}")
        http.serve_forever()
finally:
    f.doCleanups()
`,
  ],
  { cwd: new URL('../', import.meta.url), stdio: ['ignore', 'pipe', 'inherit'] },
)
let browser, p
try {
  const [url] = await once(server.stdout, 'data')
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  p = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 1280, height: 820 } })
  p.setDefaultTimeout(5000)
  const errors = []
  p.on('pageerror', (e) => {
    console.error(e)
    errors.push(e.message)
  })
  p.on('response', (r) => {
    if (r.status() >= 400) console.log(r.status(), r.url())
  })
  const open = async (lang) => {
    await p.goto(url.toString().trim() + '&lang=' + lang)
    await p.click('#pick:enabled')
    await p.waitForSelector('[data-filter=groups]')
  }
  const cl = (k) => p.locator('[data-cl="' + k + '"]').first()
  const submit = async () => {
    await p.click('#clSubmit')
    await p.waitForSelector('#collectionDialog', { state: 'hidden' })
  }
  await open('en')
  const original = p.url()
  await p.click('header [data-pilot=preferences]')
  await p.click('.cnTabs [data-tab=general]')
  await p.click('.cnScroll [data-tg=manage]')
  const readonly = p.context().waitForEvent('page', { timeout: 5000 })
  await p.click('#tgModal .tgBrowse')
  const demo = await readonly
  await demo.waitForSelector('#nav button', { timeout: 5000 })
  assert.match(new URL(demo.url()).pathname, /examples-readonly/)
  const closed = demo.waitForEvent('close', { timeout: 5000 })
  await demo.click('#recording')
  await closed
  await p.keyboard.press('Escape')
  assert.equal(p.url(), original)
  await p.waitForSelector('#sheet.pick [data-filter=groups]')
  const groups = () => p.click('[data-filter=groups]')
  const folder = p.locator('.clGroup').filter({ hasText: 'Number theory' }).first()
  const cards = p.locator('#choices .pmItem')
  const shot = (name) =>
    process.env.SCREENSHOTS &&
    p.screenshot({ path: process.env.SCREENSHOTS + '/collections-' + name + '.png', animations: 'disabled' })
  await groups()
  await cl('new').click()
  await p.fill('#collectionDialog input[name=name]', 'Number theory')
  await p.fill('#collectionDialog textarea', 'Prime numbers and arithmetic')
  await p.check('#collectionDialog input[value=teal]')
  await submit()
  await folder.waitFor()
  assert.equal(await cards.count(), 3)
  await cards
    .filter({ hasText: 'odd prime' })
    .dragTo(p.locator('.clFolder').filter({ hasText: 'Number theory' }))
  await folder.locator('.pmItem').waitFor()
  const aligned = async () => {
    const [icon, unassigned, title, row, group] = await Promise.all(
      [
        folder.locator('.clIcon'),
        p.locator('.clGroup[data-cl-target=""] .clToggle b'),
        folder.locator('.choiceTitle').first(),
        folder.locator('.pmItem').first(),
        folder.locator('.clFolder'),
      ].map((el) => el.boundingBox()),
    )
    assert.ok(Math.abs(unassigned.x - icon.x) < 1, 'unassigned label aligns with the folder icon')
    assert.ok(Math.abs(title.x - icon.x) < 1, 'project titles align with the folder icon')
    assert.deepEqual([row.x, row.width], [group.x, group.width], 'full-width project hit area')
    return title.x
  }
  const indent = await aligned()
  await cl('select').click()
  assert.equal(await aligned(), indent, 'selection does not shift the titles')
  await cards.filter({ hasText: 'Fermat' }).locator('.choice').click()
  await cl('move').click()
  await p.selectOption('#collectionDialog select', { label: 'Number theory' })
  await submit()
  assert.equal(await folder.locator('.pmItem').count(), 2)
  await shot('grouped')
  await folder.locator('.choice').first().hover()
  await p.waitForSelector('#projectPreview:not([hidden])')
  assert.match(await p.innerText('#projectPreview'), /Number theory/)
  await shot('preview')
  await folder.locator('.clToggle').click()
  await open('en')
  await p.waitForSelector('[data-filter=groups][aria-pressed=true]')
  await folder.locator('.clToggle[aria-expanded=false]').waitFor()
  await p.fill('#search', 'odd prime')
  assert.equal(await folder.locator('.pmItem').count(), 1)
  assert.equal(await folder.locator('.clToggle').getAttribute('aria-expanded'), 'true')
  await cl('select').click()
  await folder.locator('[data-cl=checkGroup]').click()
  assert.match(await p.innerText('.clSelection'), /1 selected/)
  await p.fill('#search', '')
  const groupCheck = folder.locator('[data-cl=checkGroup]')
  assert.equal(await groupCheck.getAttribute('aria-checked'), 'mixed')
  assert.equal(await folder.locator('.clToggle').getAttribute('aria-expanded'), 'false')
  await groupCheck.click()
  assert.match(await p.innerText('.clSelection'), /2 selected/)
  assert.equal(await groupCheck.getAttribute('aria-checked'), 'true')
  await cl('archive').click()
  await submit()
  await p.click('[data-filter=archive]')
  await p.waitForSelector('#choices .pmItem')
  assert.equal(await cards.count(), 2)
  assert.equal(await p.locator('.clToggle,[data-cl=new]').count(), 0)
  await cl('select').click()
  await cards.nth(0).locator('.choice').click()
  await cards.nth(1).locator('.choice').click()
  await cl('archive').click()
  await submit()
  await groups()
  await folder.locator('.clToggle').click()
  await p.click('[data-filter=all]')
  await p.click('#newProject')
  await p.waitForSelector('#createProject[open]')
  await p.fill('#commissionText', 'Prime arithmetic')
  assert.equal(await p.inputValue('#clAssign'), '')
  await p.click('#clIntake small button')
  assert.equal(await p.innerText('#clIntake .tnChoice'), 'Number theory')
  assert.equal(await p.innerText('#clIntake small'), '')
  await p.selectOption('#clAssign', { label: 'Unassigned' })
  await p.fill('#commissionText', 'Prime arithmetic and prime divisors')
  assert.equal(await p.inputValue('#clAssign'), '')
  await p.click('#closeCreate')
  await open('en')
  await groups()
  await folder.hover()
  await cl('edit').click()
  await p.fill('#collectionDialog input[name=name]', 'Number theory <Research>')
  await submit()
  await open('zh-CN')
  await folder.waitFor()
  assert.match(await folder.locator('.clToggle').innerText(), /Number theory <Research>/)
  await p.setViewportSize({ width: 355, height: 705 })
  await shot('mobile')
  await cl('organize').click()
  await p.waitForSelector('#collectionDialog[open]')
  await submit()
  await cl('undo').click()
  await p.waitForSelector('.clUndo', { state: 'hidden' })
  await folder.hover()
  await cl('edit').click()
  await cl('dissolve').click()
  await submit()
  assert.equal(await cards.count(), 3)
  const home = new URL(url.toString().trim()).origin + '/?lang=en'
  await p.setViewportSize({ width: 1040, height: 720 })
  const ask = async (message) => {
    await p.fill('#pilotHome #ownerText:enabled', message)
    await p.press('#ownerText', 'Enter')
  }
  await p.goto(home)
  const recent = p.locator('#pilotRecent .pmItem').filter({ hasText: 'Fermat' })
  await recent.locator('.choice').hover()
  await p.waitForSelector('#projectPreview:not([hidden])')
  assert.match(await p.innerText('#projectPreview'), /Fermat/)
  await shot('home')
  const star = recent.locator('[data-project=favorite]')
  await star.click()
  await recent.locator('[data-project=favorite][aria-pressed=true]').waitFor()
  await star.click()
  await recent.locator('[data-project=favorite][aria-pressed=false]').waitFor()
  await recent.hover()
  await recent.locator('.pmMore').click()
  await p.waitForSelector('#projectPreview', { state: 'hidden' })
  await p.waitForSelector('#projectMenu:popover-open [data-project=collection]')
  await p.keyboard.press('Escape')
  await ask('organize projects')
  await p.click('[data-pilot=reviewCollections]')
  await p.waitForSelector('.clNotice')
  assert.match(await p.innerText('.clNotice'), /Pilot/)
  assert.match(await p.innerText('.clReview'), /Prime powers/)
  await p.fill('[data-rename]', 'Number theory II')
  await p.click('#clSubmit')
  await p.waitForSelector('#collectionDialog[open] h2:text("Projects organized")')
  await p.click('#clSubmit')
  await ask('Prove infinitude of primes')
  await p.waitForSelector('.clCommission')
  assert.match(await p.innerText('.clCommission'), /Number theory II/)
  await p.click('[data-pilot=draftCollection]')
  await p.waitForSelector('#clIntake .tnChoice')
  assert.equal(await p.innerText('#clIntake .tnChoice'), 'Number theory II')
  await p.click('#clIntake [data-cl=new]')
  await p.fill('#collectionDialog input[name=name]', 'New collection')
  await p.press('#collectionDialog input[name=name]', 'Enter')
  await p.waitForSelector('#collectionDialog', { state: 'hidden' })
  assert.equal(await p.innerText('#clIntake .tnChoice'), 'New collection')
  await p.click('#createSubmit')
  await p.waitForSelector('.clCommission:has-text("New collection")')
  await p.setViewportSize({ width: 320, height: 680 })
  await p.goto(home)
  await p.click('#pick')
  await groups()
  await p.waitForSelector('.clFolder:has-text("Number theory II")')
  assert.equal(await folder.locator('.pmItem').count(), 1)
  await p.click('[data-filter=archive]')
  assert.equal(await p.locator('[data-project=clearArchive]').count(), 0)
  assert.ok(await p.locator('#sheetBody').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await groups()
  await cl('select').click()
  await folder.locator('[data-cl=checkGroup]').click()
  await shot('selected-mobile')
  assert.ok(await p.locator('#sheetBody').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await cl('delete').click()
  await p.waitForSelector('#purgeDialog [data-purge=confirm]:enabled')
  assert.equal(await p.locator('#purgeDialog li').count(), 1)
  await p.click('#purgeDialog [data-purge=cancel]')
  assert.equal(await folder.locator('.pmItem').count(), 1)
  await cl('delete').click()
  await p.click('#purgeDialog [data-purge=confirm]:enabled')
  await folder.locator('.pmItem').waitFor({ state: 'detached' })
  assert.equal(await cards.count(), 2)
  assert.deepEqual(errors, [])
  console.log(
    'Collection creation, reclassification, drag and drop, bilingual preview, undo and dissolution passed',
  )
} finally {
  await browser?.close()
  server.kill()
}
