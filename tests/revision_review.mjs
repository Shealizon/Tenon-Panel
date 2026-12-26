// Real UI, isolated replies. monitor_references writes an actual project.
import assert from 'node:assert/strict'

export async function revisionReview(p, url, sample, pin, shot) {
  const id = sample.id
  const project = {
    ...sample,
    interactive: true,
    revision: 2,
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
      statement: '已证 ' + goal,
      verified: true,
    })),
    history: [{ version: 1, updated: sample.created, count: 2 }],
    candidates: Array.from({ length: 1100 }, (_, i) => ({
      goal: 'old' + i,
      verified: true,
      decl: 'Old.goal' + i,
    })),
    can_edit: true,
    state: 'completed',
    version: 2,
    updated: sample.created,
    usage: { requests: 87, limit: 100 },
    problem: '已核验的命题',
  }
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
            { goal: 'a', statement: '辅助引理', header: 'theorem a : True', state: 'done' },
          ],
        },
      })
    attempts.push(data)
    if (fail) return r.fulfill({ status: 409, json: { error: '项目已更新，请刷新后重试' } })
    return r.fulfill({ json: { version: 3 } })
  })
  const go = (part = 'scene=source') => p.goto(url + '?run=' + id + '&' + part)
  const sheet = p.locator('#revisionSheet')
  const close = async () => {
    await p.keyboard.press('Escape')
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
  await sheet.locator('[data-rv=locate]').click()
  assert.match(await sheet.locator('[data-past=a][open]').innerText(), /theorem a/)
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
    await close()
  }
  assert.equal(attempts.length, 0)
  await go()
  await review()
  await input.waitFor()
  assert.ok(await save.isDisabled())
  const position = await pin('[data-rv=save]')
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
  await sheet.locator('input[type=search]').fill('')
  assert.equal(await choice('old1089').count(), 0)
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
