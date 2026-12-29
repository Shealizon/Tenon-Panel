// Real UI, isolated replies. monitor_references writes an actual project.
import assert from 'node:assert/strict'

export async function revisionReview(p, url, sample, pin, shot) {
  const id = sample.id
  const project = {
    ...sample,
    interactive: true,
    revision: 2,
    goals: {
      ...sample.goals,
      shifted: {
        display_id: 'L07',
        statement: 'shifted weight',
        short_name: 'Shifted Gaussian Weight',
        proof: 'Mathbase#shifted',
      },
      ambiguous: { display_id: 'L08', statement: 'shared', proof: 'Mathbase#shared' },
    },
    revision_requests_start: 73,
    budget: { turns: 87, max_turns: 100, windows: [], hit: [], version: 1 },
    actions: [],
    messages: [],
    scope: {
      ...sample.scope,
      revision_contract: {
        single: true,
        sources: [{ goal: 'root', decl: 'Demo.root', mode: 'prefer', version: 1 }],
      },
    },
    delivery: {
      ...sample.delivery,
      reuse: [{ goal: 'root', decl: 'Demo.root', mode: 'prefer', usage: 'indirect' }],
    },
  }
  const info = {
    items: ['root', 'a', 'b'].map((goal) => ({
      goal,
      decl: 'Demo.' + goal,
      statement: '已证 ' + goal + ' 保留原定理中的条件以及已完成的证明。'.repeat(12),
      verified: true,
    })),
    history: [{ version: 1, updated: sample.created, count: 2 }],
    candidates: Array.from({ length: 1100 }, (_, i) => ({
      goal: 'old' + i,
      verified: true,
      decl: (i >= 100 && i < 607 ? 'Main.gaussian' : 'Old.goal') + i,
    })),
    can_edit: true,
    state: 'completed',
    version: 2,
    updated: sample.created,
    usage: { requests: 87, limit: 100 },
    problem: '已核验的命题',
  }
  info.candidates.unshift({ goal: 'critical', version: 2, verified: true, decl: 'Main.criticalFree' })
  info.candidates.push(
    { goal: 'shifted', version: 2, verified: true, decl: 'Main.shiftedGaussianWeight' },
    { goal: 'ambiguous', version: 1, verified: true, decl: 'Previous.shared' },
    {
      goal: 'shiftedLaplacianBound',
      version: 1,
      verified: true,
      display_id: 'L11',
      decl: 'Previous.shiftedLaplacianBound',
      short_name: 'Shifted Laplacian Bound',
    },
  )
  const messages = [
    { id: 1, role: 'user', text: '' },
    {
      id: 2,
      role: 'pilot',
      text: '请核对',
      card: {
        type: 'action',
        action: 'amend',
        run: id,
        state: 'completed',
        revision: 2,
        params: { value: '请使用 [[claim:root]] 计算。' },
      },
    },
  ]
  for (const m of messages) Object.assign(m, { time: sample.created, files: [] })
  const attempts = []
  let fail = true
  await p.route('**/api/runs/demo*', (r) => r.fulfill({ json: project }))
  await p.route('**/api/pilot', (r) =>
    r.fulfill({
      json: { thread: { id: 'review' }, status: 'idle', messages, tasks: [], settings: { access: 'write' } },
    }),
  )
  await p.route('**/api/revisions', async (r) => {
    const data = r.request().postDataJSON()
    assert.equal(data.run, id)
    if (data.action === 'info') return r.fulfill({ json: info })
    if (data.action === 'view')
      return r.fulfill({
        json: {
          delivery: { accepted: true, note: '旧版已通过' },
          problem: '旧版请求',
          items: info.items,
          nodes: [
            {
              goal: 'root',
              statement: '旧目标',
              header: 'theorem root : True',
              state: 'done',
              proof: 'main#root',
              children: ['a'],
            },
            {
              goal: 'a',
              statement: '辅助引理',
              header: 'theorem a : True',
              state: 'done',
              children: ['past18'],
            },
            {
              goal: 'oldWeight',
              statement: '原引理',
              decl: 'Main.shiftedGaussianWeight',
              proof: 'Mathbase#shifted',
              state: 'done',
            },
            {
              goal: 'otherWeight',
              statement: '其他引理',
              decl: 'Other.Main.shiftedGaussianWeight',
              proof: 'Secondary#shifted',
              state: 'done',
            },
            { goal: 'oldShared', statement: '同名', proof: 'Mathbase#shared', state: 'done' },
            { goal: 'oldShared2', statement: '同名', proof: 'Mathbase#shared', state: 'done' },
            ...['East', 'West'].map((ws) => ({
              goal: ws.toLowerCase(),
              decl: 'Main.sharedLemma',
              statement: '同名声明',
              proof: ws + '#sharedLemma',
              state: 'done',
            })),
            ...Array.from({ length: 20 }, (_, i) => ({
              goal: 'past' + i,
              header: 'theorem Main.past' + i + ' : True',
              statement: '辅助目标',
              state: 'blocked',
            })),
          ],
        },
      })
    attempts.push(data)
    if (fail) return r.fulfill({ status: 409, json: { error: '项目已更新，请刷新后重试' } })
    return r.fulfill({ json: { version: 3 } })
  })
  const go = (part = 'scene=source') => p.goto(url + '?run=' + id + '&' + part)
  const sheet = p.locator('#revisionSheet')
  const close = async (dirty = false) => {
    await p.keyboard.press('Escape')
    if (dirty) await sheet.locator('[data-rv=discard]').click()
    await sheet.waitFor({ state: 'detached' })
  }
  const review = () => p.click('[data-action=revise]')
  const input = sheet.locator('textarea')
  const choice = (id) => sheet.locator('select[data-source="' + id + '"]')
  const save = sheet.locator('[data-rv=save]')
  const small = async () =>
    assert.ok(
      await sheet.evaluate((el) =>
        [el, el.querySelector('.spaceBody')].every((e) => e.scrollWidth <= e.clientWidth + 1),
      ),
    )
  // REV-38. Trace a source without creating an editable copy of the old version.
  await go()
  assert.match(await p.locator('.requestMeta').innerText(), /本版请求 14 · 历史 73/)
  await p.click('.requestMeta [data-earlier]')
  await sheet.locator('[data-past=root][open]').waitFor()
  assert.match(await sheet.innerText(), /旧版已通过/)
  const previous = sheet.getByRole('button', { name: '返回上级' })
  const parentLink = sheet.locator('[data-past=root] [data-rv=locate]')
  const childLink = sheet.locator('[data-past=a] [data-rv=locate]')
  assert.equal(await previous.count(), 0)
  await sheet.locator('.revFilter input').fill('root')
  await sheet.locator('.revFilter select').selectOption('done', { force: true })
  assert.equal(await sheet.locator('[data-past]:visible').count(), 1)
  const top = () => sheet.locator('.spaceBody').evaluate((el) => el.scrollTop)
  const origin = await top()
  await parentLink.click()
  assert.match(await sheet.locator('[data-past=a][open]').innerText(), /theorem a/)
  const middle = await top()
  await childLink.press('Enter')
  await sheet.locator('[data-past=past18][open]').waitFor()
  await previous.click()
  assert.equal(await top(), middle)
  assert.ok(await childLink.evaluate((el) => document.activeElement === el))
  await previous.click()
  assert.equal(await previous.count(), 0)
  assert.equal(await top(), origin)
  assert.equal(await sheet.locator('.revFilter input').inputValue(), 'root')
  assert.equal(await sheet.locator('.revFilter select').inputValue(), 'done')
  assert.equal(await sheet.locator('[data-past]:visible').count(), 1)
  assert.ok(await parentLink.evaluate((el) => document.activeElement === el))
  assert.equal(await save.count(), 0)
  await close()
  await go('scene=result')
  await p.click('[data-action=report]')
  await p.waitForSelector('#sheet .earlierProofs:has-text("间接调用")')
  // REV-01/03/04/11/22. Pilot cannot silently weaken these original requirements.
  for (const [text, mode] of [
    ['必须直接调用', 'direct'],
    ['必须引用', 'required'],
    ['排除', 'exclude'],
    ['合并为一个定理', 'prefer'],
  ]) {
    messages[0].text = text + ' [[claim:root]]。'
    await go('panel=owner')
    await p.click('[data-pilot=review]')
    assert.equal(await sheet.locator('.revOriginal').innerText(), messages[0].text)
    assert.equal(await choice('root').inputValue(), mode)
    assert.equal(await sheet.locator('#revisionSingle').isChecked(), text.startsWith('合并'))
    assert.equal(await sheet.locator('input[value=root]').isChecked(), false)
    await input.fill('优先使用 [[claim:root]]')
    assert.equal(await choice('root').inputValue(), 'prefer')
    await close(true)
  }
  assert.equal(attempts.length, 0)
  const demo = messages[1].card
  const oldParams = demo.params
  demo.params = {
    value: '保留原定理并新增目标',
    keep: ['root'],
    reuse: { a: 'direct', b: 'exclude' },
    single: false,
  }
  await go('panel=owner')
  await p.click('[data-pilot=review]')
  assert.equal(await sheet.locator('input[value=root]').isChecked(), true)
  assert.equal(await choice('a').inputValue(), 'direct')
  assert.match(await sheet.locator('#retainCount').innerText(), /保留 1 · 复用 1 · 排除 1/)
  await sheet.locator('#revisionSingle').check()
  assert.equal(await sheet.locator('[data-rv=save]').isDisabled(), true)
  await close(true)
  demo.params = oldParams
  const problemBefore = demo.params.value
  demo.params.value = String.raw`对照 $\exists q\,r\text{（整数 }q,r,\text{ }r\ne0)：\sqrt n=q/r$，原样保留。`
  project.can_revise = false
  await go('panel=owner')
  await p.locator('.pilotEdit .katex').first().waitFor()
  assert.match(await p.locator('.pilotEdit').last().innerText(), /以此新建/)
  assert.equal(await p.locator('.pilotEdit .texRaw').count(), 0)
  await p.click('.pilotEdit [data-pilot=review]')
  await p.waitForSelector('#createProject[open]')
  assert.equal(await p.inputValue('#commissionText'), demo.params.value)
  assert.match(await p.innerText('#attached'), /例子.tex/)
  await p.keyboard.press('Escape')
  await p.waitForSelector('#createProject[open]', { state: 'hidden' })
  delete project.can_revise
  demo.params.value = problemBefore
  await go()
  info.review_reuse = [{ goal: 'old1', decl: 'Old.goal1', mode: 'direct', usage: 'unused' }]
  await review()
  const acceptReview = sheet.locator('#reviewReuse input')
  assert.equal(await acceptReview.isChecked(), false)
  await acceptReview.check()
  assert.ok(await save.isEnabled())
  await sheet.locator('.revRow').click()
  await sheet.locator('[data-rv=back]').waitFor()
  await sheet.locator('.spaceHead [data-rv=close]').click()
  assert.ok(await acceptReview.isChecked())
  assert.ok(await save.isEnabled())
  await small()
  await input.fill('不得直接调用 irrational_sqrt_natCast_iff。原命题 [[claim:root]] 仅作对照依据，原样保留。')
  assert.equal(await choice('root').inputValue(), 'prefer')
  assert.ok(await acceptReview.isHidden())
  await input.fill(info.problem)
  assert.equal(await acceptReview.isChecked(), false)
  await close()
  delete info.review_reuse
  // Nested history never discards the editor. Only explicitly leaving a dirty form does.
  await review()
  const shifted = '新增平移 d=1，直接调用 [[claim:root]]'
  await input.fill(shifted)
  await sheet.locator('#revisionSingle').check()
  await choice('root').selectOption('direct', { force: true })
  await choice('b').selectOption('exclude', { force: true })
  await sheet.locator('.revClaim summary').first().click()
  const row = sheet.locator('.revRow')
  const exit = sheet.locator('.spaceHead [data-rv=close]')
  const search = sheet.locator('.revFilter input')
  const scrolled = () => sheet.locator('.spaceBody').evaluate((el) => el.scrollTop)
  for (const how of ['Esc', 'close', 'back']) {
    await row.focus()
    const top = await scrolled()
    await row.press('Enter')
    await search.fill('shiftedGaussianWeight')
    assert.equal(await sheet.locator('[data-past]:visible').count(), 2)
    await search.fill('Main.shiftedGaussianWeight')
    assert.equal(await sheet.locator('[data-past]:visible').count(), 1)
    const match = sheet.locator('[data-past=oldWeight]')
    if (how === 'Esc') {
      await match.locator('summary').click()
      assert.equal(await match.locator('pre').innerText(), 'Main.shiftedGaussianWeight')
      await search.press('Escape')
      assert.equal(await search.inputValue(), '')
      await search.press('Escape')
    } else if (how === 'close') await exit.click()
    else await sheet.locator('[data-rv=back]').click()
    await sheet.locator('.revRow:focus').waitFor()
    assert.equal(await scrolled(), top)
    assert.equal(await input.inputValue(), shifted)
    assert.ok(await sheet.locator('#revisionSingle').isChecked())
    assert.equal(await choice('root').inputValue(), 'direct')
    assert.equal(await choice('b').inputValue(), 'exclude')
    assert.equal(await sheet.locator('.revClaim[open]').count(), 1)
    assert.ok(await save.isEnabled())
  }
  // A retained proof stays editable and distinct from hits in a new search.
  const lookup = sheet.locator('input[type=search]')
  const earlier = sheet.locator('#revEarlier')
  const status = earlier.getByRole('status')
  await lookup.fill('Main.criticalFree')
  await choice('critical').selectOption('direct', { force: true })
  await lookup.fill('Main.criticalFreeXYZ')
  assert.match(await status.innerText(), /没有新匹配，保留已选 1 项/)
  assert.equal(await earlier.locator('select').count(), 1)
  await lookup.fill('L07 Shifted Gauss…')
  assert.equal(await earlier.locator('b').first().innerText(), 'L07 Shifted Gaussian Weight')
  assert.match(await earlier.innerText(), /已选 1 项\s+critical/)
  assert.equal(await choice('critical').inputValue(), 'direct')
  await small()
  await shot('reuse-retained')
  for (const query of ['L08', 'L07 Shifted…Gauss', 'Main…']) {
    await lookup.fill(query)
    assert.match(await status.innerText(), /没有新匹配/)
  }
  for (const query of ['L11', 'L11 Shifted Lapla…', 'L11 Shifted Lapla...']) {
    await lookup.fill(query)
    assert.equal(await earlier.locator('b').first().innerText(), 'L11 Shifted Laplacian Bound')
    assert.match(await earlier.innerText(), /v1 · Previous.shiftedLaplacianBound/)
    assert.equal(await choice('critical').inputValue(), 'direct')
  }
  await lookup.fill('L08')
  assert.match(await status.innerText(), /历史编号缺失/)
  await lookup.fill('Previous.shared')
  assert.doesNotMatch(await earlier.innerText(), /L08/)
  await lookup.fill('Main.')
  await row.click()
  await sheet.locator('[data-rv=back]').click()
  assert.equal(await lookup.inputValue(), 'Main.')
  assert.match(await status.innerText(), /12 \/ 509/)
  assert.equal(await earlier.locator('select').count(), 12)
  assert.equal(await choice('critical').inputValue(), 'direct')
  const visibleFocus = async (id) => {
    const focus = await sheet.evaluate((d) => {
      const el = document.activeElement
      const bounds = d.querySelector('.spaceBody').getBoundingClientRect()
      const box = el.getBoundingClientRect()
      return {
        id: el.id || el.nextElementSibling?.dataset.source || el.type,
        visible: el.matches(':focus-visible') && box.top >= bounds.top && box.bottom <= bounds.bottom,
        outer: d.scrollTop,
      }
    })
    assert.deepEqual(focus, { id, visible: true, outer: 0 })
  }
  await lookup.focus()
  const order = ['critical', ...Array.from({ length: 11 }, (_, i) => 'old' + (i + 100))]
  for (const goal of order) {
    await p.keyboard.press('Tab')
    await visibleFocus(goal)
  }
  await p.keyboard.press('Space')
  await sheet.locator('[role=listbox]').waitFor()
  await visibleFocus('old110')
  await p.keyboard.press('Escape')
  await p.keyboard.press('Tab')
  await visibleFocus('revisionSingle')
  // A wheel scroll must not leave a subsequent keyboard action offscreen.
  await sheet.locator('.spaceBody').evaluate((el) => (el.scrollTop = 0))
  await p.keyboard.press('Space')
  await visibleFocus('revisionSingle')
  assert.equal(await sheet.locator('#revisionSingle').isChecked(), false)
  await p.keyboard.press('Space')
  for (const goal of [...order.reverse(), 'search']) {
    await p.keyboard.press('Shift+Tab')
    await visibleFocus(goal)
  }
  await p.keyboard.press('Tab')
  await p.keyboard.press('End')
  await p.keyboard.press('Enter')
  await lookup.fill('gaussian')
  assert.match(await status.innerText(), /12 \/ 508/)
  assert.equal(await earlier.locator('select').count(), 13)
  assert.equal(await choice('critical').inputValue(), 'exclude')
  await earlier.getByRole('combobox').last().click()
  await p.keyboard.press('Home')
  await p.keyboard.press('Enter')
  assert.equal(await earlier.locator('select').count(), 12)
  assert.ok(await lookup.evaluate((el) => document.activeElement === el))
  await small()
  await exit.click()
  await sheet.locator('[data-rv=continue]:focus').waitFor()
  await small()
  await p.keyboard.press('Escape')
  await save.waitFor()
  assert.equal(await input.inputValue(), shifted)
  await sheet.locator('.spaceFoot [data-rv=close]').click()
  await sheet.locator('[data-rv=continue]').click()
  await close(true)
  assert.equal(attempts.length, 0)
  await review()
  await input.waitFor()
  assert.ok(await save.isDisabled())
  const position = await pin('[data-rv=save]')
  // A paste in the first frame after opening must not collapse the results.
  await lookup.evaluate((el) => {
    el.closest('details').querySelector('summary').click()
    el.value = 'Main.criticalFree'
    el.dispatchEvent(new Event('input'))
  })
  assert.ok(await earlier.getByRole('combobox').isVisible())
  await lookup.fill('')
  // REV-13/14. Prevent accidental rebuilding. Preserve math and literal markup.
  await sheet.locator('#revisionRebuild').check()
  assert.ok(await save.isEnabled())
  await input.fill(' '.repeat(4))
  assert.ok(await save.isDisabled())
  await input.fill('a'.repeat(100001))
  assert.ok(await save.isDisabled())
  assert.match(await sheet.innerText(), /10 万/)
  await input.fill('不要复用 [[claim:root]]')
  assert.equal(await choice('root').inputValue(), 'exclude')
  await input.fill('必须引用 [[claim:root]]')
  assert.equal(await choice('root').inputValue(), 'required')
  await input.fill('必须引用 [[claim:root]]，排除 [[claim:a]]')
  assert.equal(await choice('root').inputValue(), 'required')
  assert.equal(await choice('a').inputValue(), 'exclude')
  await sheet.locator('.revClaim summary').first().click()
  assert.match(await sheet.locator('.revClaim').first().innerText(), /已证 root/)
  await sheet.locator('.revClaim summary').first().click()
  await sheet.locator('input[type=search]').fill('Old.goal1089')
  assert.equal(await choice('old1089').count(), 1)
  // Only the middle part of a long revision may scroll on keyboard navigation.
  for (const summary of await sheet.locator('.revClaim summary').all()) await summary.click()
  await sheet.locator('input[value=root]').focus()
  for (let i = 0; i < 15 && !(await sheet.locator('#revisionSingle:focus').count()); i++)
    await p.keyboard.press('Tab')
  assert.equal(await sheet.locator('#revisionSingle:focus').count(), 1)
  const geometry = await sheet.evaluate((dialog) => {
    const body = dialog.querySelector('.spaceBody')
    const bounds = body.getBoundingClientRect()
    const focused = document.activeElement.getBoundingClientRect()
    return {
      outer: dialog.scrollTop,
      surplus: dialog.scrollHeight - dialog.clientHeight,
      visible: focused.top >= bounds.top && focused.bottom <= bounds.bottom,
    }
  })
  assert.deepEqual(geometry, { outer: 0, surplus: 0, visible: true })
  for (const summary of await sheet.locator('.revClaim summary').all()) await summary.click()
  for (const query of [
    'Ｌ０７',
    'l07',
    'Shifted Weight',
    'L07 Shifted Gauss...',
    'Main.shiftedGaussianWeight',
  ]) {
    await lookup.fill(query)
    assert.match(await sheet.locator('#revEarlier').innerText(), /L07/)
    assert.equal(await choice('shifted').count(), 1)
    assert.equal(await sheet.locator('input[value=shifted]').count(), 0)
  }
  await lookup.fill('wrongQuery')
  assert.match(await sheet.locator('#revEarlier').innerText(), /没有匹配/)
  await input.fill(Array.from({ length: 13 }, (_, i) => '[[claim:old' + i + ']]').join(' '))
  await lookup.fill('L07')
  assert.equal(await sheet.locator('#revEarlier select').count(), 14)
  assert.equal(await choice('shifted').inputValue(), '')
  await input.fill('必须引用 [[claim:root]]，排除 [[claim:a]]')
  await sheet.locator('input[type=search]').fill('')
  assert.equal(await choice('old1089').count(), 0)
  // Automatic has a single meaning. A restriction on T02 must not spread to T01 and T03.
  await input.fill('合并为一个定理。不要使用 T02 的分解势路线。')
  await choice('a').selectOption('exclude', { force: true })
  for (const goal of [null, 'root', 'b']) {
    await sheet.locator('#revisionSingle').uncheck()
    if (goal) {
      await choice(goal).selectOption('required', { force: true })
      await choice(goal).selectOption('', { force: true })
    }
    await sheet.locator('#revisionSingle').check()
    assert.deepEqual(await Promise.all(['root', 'a', 'b'].map((g) => choice(g).inputValue())), [
      '',
      'exclude',
      '',
    ])
    assert.match(await sheet.locator('#retainCount').innerText(), /复用 0 · 排除 1/)
  }
  await choice('a').selectOption('', { force: true })
  // REV-04/18/21/24. Merge only the three current targets.
  await input.fill('请合并为一个总定理。')
  assert.equal(await sheet.locator('#revisionSingle').isChecked(), true)
  assert.equal(await choice('b').inputValue(), 'prefer')
  const keep = sheet.locator('input[value=root]')
  await keep.check()
  assert.ok(await save.isDisabled())
  await sheet.locator('#revisionSingle').uncheck()
  const problem =
    '新增 $2\\sqrt{2}$，请核对 [[claim:old1099]] 和 [[claim:root]]。\n<img src=x>\n' + '长段落 '.repeat(200)
  await input.fill(problem)
  assert.equal(await choice('old1099').inputValue(), 'prefer')
  assert.ok((await sheet.locator('select').count()) < 20)
  await sheet.locator('[role=combobox]').first().click()
  await p.click('#tnList [role=option]:has-text("必须复用")')
  assert.equal(await choice('root').inputValue(), 'required')
  await small()
  await position.same()
  await shot('scope')
  // REV-11/12/15/40. History is read-only. Allow retry after conflict, preserving edits.
  await sheet.locator('.revRow').click()
  const filter = sheet.locator('.revFilter input')
  await filter.fill('Main.sharedLemma')
  assert.deepEqual(await sheet.locator('[data-past]:visible summary b').allInnerTexts(), [
    'east · East',
    'west · West',
  ])
  await filter.fill('West#sharedLemma')
  assert.equal(await sheet.locator('[data-past]:visible').count(), 1)
  assert.equal(await sheet.locator('[data-past=west]:visible').count(), 1)
  await filter.fill('L07')
  assert.equal(await sheet.locator('[data-past]:visible').count(), 1)
  assert.equal(await sheet.locator('[data-past=oldWeight]:visible').count(), 1)
  for (const query of ['L08', 'T99']) {
    await filter.fill(query)
    assert.equal(await sheet.locator('[data-past]:visible').count(), 0)
    assert.match(await sheet.locator('.revEmpty').innerText(), /声明名/)
  }
  await filter.fill('Main.past18')
  assert.equal(await sheet.locator('[data-past]:visible').count(), 1)
  await sheet.locator('[data-past=past18] summary').click()
  await sheet.locator('[data-rv=back]').click()
  await sheet.locator('.revRow').click()
  assert.equal(await filter.inputValue(), 'Main.past18')
  assert.equal(await sheet.locator('[data-past=past18][open]').count(), 1)
  await filter.fill('')
  await sheet.locator('.revFilter select').selectOption('blocked', { force: true })
  assert.equal(await sheet.locator('[data-past]:visible').count(), 20)
  await sheet.locator('.revFilter select').selectOption('', { force: true })
  await filter.fill('root')
  await sheet.locator('[data-past=root] summary').click()
  await parentLink.click()
  assert.equal(await sheet.locator('[data-past=a][open]:visible').count(), 1)
  await previous.click()
  assert.equal(await filter.inputValue(), 'root')
  await sheet.locator('[data-rv=back]').click()
  assert.equal(await input.inputValue(), problem)
  assert.equal(await sheet.locator('img').count(), 0)
  assert.ok(await keep.isChecked())
  assert.equal(await choice('root').inputValue(), 'required')
  assert.equal(await p.evaluate(() => document.activeElement.className), 'revRow')
  await save.click()
  await sheet.locator('.spaceError:not(:empty)').waitFor()
  assert.ok(await save.isEnabled())
  assert.equal(await input.inputValue(), problem)
  assert.deepEqual(attempts[0].keep, ['root'])
  assert.equal(attempts[0].problem, problem)
  assert.equal(attempts[0].updated, info.updated)
  assert.deepEqual(attempts[0].reuse, { root: 'required', old1099: 'prefer' })
  assert.equal(attempts[0].single, false)
  assert.match(await sheet.innerText(), /87 \/ 100/)
  await position.same()
  await small()
  fail = false
  await save.evaluate((b) => {
    b.click()
    b.click()
  })
  await sheet.waitFor({ state: 'detached' })
  assert.equal(attempts.length, 2)
  assert.deepEqual(attempts[0], attempts[1])
  // REV-09/12. Out-of-date cards and replay or fixed-plan pages cannot trigger revisions.
  messages[1].card.revision = 1
  await go('panel=owner')
  await p.waitForSelector('.pilotEdit[data-phase=past]')
  assert.equal(await p.locator('[data-pilot=review]').count(), 0)
  for (const mode of ['fixed', 'history', 'readonly']) {
    project.input = { ...sample.input, kind: mode === 'fixed' ? 'plan' : 'problem' }
    project.manageable = mode !== 'readonly'
    await go('scene=source' + (mode === 'history' ? '&event=3' : ''))
    await p.waitForSelector('.requestFrame')
    assert.equal(await p.locator('[data-action=revise]').count(), 0)
  }
  project.input = sample.input
  project.manageable = true
  // REV-07/08. Saving is only available when there is no work in flight.
  for (const state of ['paused', 'blocked', 'failed', 'stopped', 'running']) {
    project.state = info.state = state
    info.can_edit = state !== 'running'
    project.actions = info.can_edit ? [] : ['pause', 'drain']
    await go()
    await review()
    await input.waitFor()
    if (state === 'running') {
      assert.ok(await input.evaluate((el) => el.readOnly))
      assert.ok(await sheet.locator('[data-rv=drain]').isVisible())
      assert.equal(await save.count(), 0)
    } else assert.ok(await save.isVisible())
    await close()
  }
  // REV-36/37. Long pre-assignment journals have no delivered proof or goal.
  const events = []
  const emit = (kind, data = {}) =>
    events.push({ id: events.length + 1, agent: 'owner', kind, data, time: sample.created })
  const owner = { role: 'owner', task: 'intake', task_id: 'owner:intake' }
  emit('start')
  emit('state', { state: 'running' })
  for (let i = 0; i < 143; i++) {
    emit('task_queued', owner)
    emit('model_request', owner)
    emit('model_result', { ...owner, success: true })
    emit('tool_call', {
      ...owner,
      tool: i < 5 ? 'plan.next' : i < 77 ? 'verify.status' : 'delivery.show',
      outcome: 'success',
    })
  }
  emit('task_queued', owner)
  emit('task_finished', { ...owner, status: 'failed' })
  const detail = '本轮已用完 150 次模型调用。'
  emit('state', { state: 'blocked', detail })
  Object.assign(project, {
    events,
    detail,
    state: 'blocked',
    scope: null,
    goals: { root: { kind: 'group' } },
    delivery: null,
    actions: [],
    budget: { ...project.budget, max_turns: 150, turns: 150, hit: ['max_turns'] },
  })
  await go('panel=journal')
  const stalled = p.locator('#sheet .task').filter({ hasText: '尚未交给 Manager' })
  await stalled.locator('.taskHeader').click()
  const stats = stalled.locator('.proofStats')
  assert.match(await stats.innerText(), /查看核验进度 72/)
  assert.match(await stats.innerText(), /查看交付状态 66/)
  assert.match(await stalled.innerText(), /连续查询 143 次/)
  assert.equal(await p.locator('nav [data-page=result]').count(), 0)
  assert.ok((await stalled.locator('.entry').count()) < 10)
  await stats.locator('button').click()
  assert.ok((await stalled.locator('.entry').count()) >= 143)
  await stats.locator('button').click()
  await shot('stalled')
}
