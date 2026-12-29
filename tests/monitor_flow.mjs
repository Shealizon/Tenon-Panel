// Offline replay using the same projection and grouping as the browser. Equal
// wall times force ordering and parallelism to use event ids.
import assert from 'node:assert/strict'
import {
  localDay,
  project,
  planEvidence,
  moments,
  momentTitle,
  layout,
  issueOutcome,
  blockerSummary,
} from '../tenon_panel/web/model.js'
import {
  logMatches,
  deliverySummary,
  dependencySummary,
  receiptSummary,
  provedLabel,
  claimCountLabel,
  progressState,
  flow,
  flowSteps,
  cardView,
  overviewLayout,
  claimMeter,
  taskOutcome,
  stepOutcome,
  taskDuration,
  taskClock,
} from '../tenon_panel/web/flow.js'

// Historical counts use state transitions; task grouping must not hide
// incidents or count the same event twice in a shared batch.
{
  const state = (id, value, stop) => ({ id, kind: 'state', data: { state: value, stop } })
  const goal = (id, kind) => ({ id, kind, data: { goal: 'p54' } })
  const events = [
    state(1, 'running'),
    goal(2, 'issue_opened'),
    state(3, 'blocked'),
    state(4, 'blocked'),
    state(5, 'running'),
    goal(6, 'issue_opened'),
    goal(7, 'issue_handled'),
    goal(8, 'invalidated'),
    state(9, 'blocked', 'budget_stops'),
    state(10, 'running'),
    state(11, 'blocked', 'quota_stops'),
    state(12, 'failed'),
  ]
  const tasks = [{ events: [events[1], events[7]] }, { events: [events[1]] }]
  const scan = (kind, match) =>
    logMatches({ events, nodes: new Set(['p54']) }, tasks, kind, match, () => 'T04 Main.p54')
  const ids = (kind) => scan(kind).map((row) => row.event.id)
  assert.deepEqual(ids('issues'), [6, 2])
  assert.equal(scan('issues')[0].task, undefined)
  assert.deepEqual(ids('project_blocks'), [3])
  assert.deepEqual(ids('budget_stops'), [9])
  assert.deepEqual(ids('quota_stops'), [11])
  assert.deepEqual(ids('restored'), [10, 5])
  assert.deepEqual(ids('failed'), [12])
  assert.deepEqual(ids('handled'), [7])
  assert.deepEqual(
    scan('invalidated', (...text) => text.join(' ').includes('T04')).map((hit) => hit.event.id),
    [8],
  )
  assert.equal(scan('all', (...text) => text.join(' ').includes('Main.p54')).length, 4)
  events.push(
    goal(13, 'branch_reopened'),
    { id: 14, kind: 'tool_call', data: { task: 'p54', tool: 'task.resume', outcome: 'denied' } },
    { id: 15, kind: 'tool_call', data: { task: 'p54', tool: 'task.resume', ok: true } },
    { id: 16, kind: 'manager_state', data: { goal: 'p54', status: 'revising' } },
    { id: 17, kind: 'model_result', data: { success: false } },
  )
  assert.deepEqual(ids('failed'), [17, 14, 12])
  assert.deepEqual(
    scan('restored', (...text) => text.join(' ').includes('T04')).map((x) => x.event.id),
    [16, 15, 13],
  )
  assert.equal(localDay('2026-12-25T23:45:39'), '2026-12-25')
  assert.equal(localDay('2026-12-26T19:17:20'), '2026-12-26')
  assert.equal(localDay(''), '')
  const detail =
    '# 交付\n本轮已完成三项。\n| 命题 | 结果 |\n|---|---|\n| Proposition 5.3：圆盘 | 受阻 |\n| Proposition 5.4：椭球 | 受阻 |'
  const summary = (counts, text = detail) => deliverySummary({ data: { counts }, detail: text })
  assert.equal(summary({ proved: 3, blocked: 2 }), '已证明 3/5 · 受阻 5.3、5.4')
  assert.equal(summary({ proved: 3, blocked: 1 }), '已证明 3/4 · 受阻 1')
  assert.equal(summary({ proved: 3, blocked: 2 }, detail.replace('5.4', '5.3')), '已证明 3/5 · 受阻 2')
  assert.equal(summary({ refuted: 1, pending: 1 }), '已证明 0/2 · 已证伪 1 · 待处理 1')
  assert.equal(summary(null), '本轮已完成三项。')
  assert.equal(summary({ blocked: -1 }), '本轮已完成三项。')
}

assert.equal(
  blockerSummary('本轮无法再次 dispatch。其依赖仍未核验，缺少 Fourier 支撑与范数缩放；不可伪造。'),
  '其依赖仍未核验，缺少 Fourier 支撑与范数缩放',
)
assert.equal(blockerSummary('待进一步核验。'), '待进一步核验。')

// Batch phases can inherit the group from the checkpoint. An internal trigger
// should not match a Lean search term, unlike a genuine compiler diagnostic.
{
  const events = [
    { id: 1, kind: 'checkpoint_started', data: { task: 'a', goals: ['a', 'b'], reason: 'scope' } },
    { id: 2, kind: 'checkpoint_phase', data: { task: 'a', reason: 'scope' } },
    {
      id: 3,
      kind: 'checkpoint_verified',
      data: { task: 'a', reason: 'scope', detail: 'Lean scope is unavailable' },
    },
    { id: 4, kind: 'applying', data: { goal: 'a', checkpoint: 'id', reason: 'scope' } },
    { id: 5, kind: 'rejected', data: { goal: 'a', reason: 'scope' } },
  ]
  const tasks = [{ batch: ['a', 'b'], events: events.slice(0, 3) }, { events: events.slice(3) }]
  const hits = (text) =>
    logMatches(
      { events, nodes: new Set(['a', 'b']) },
      tasks,
      'all',
      (...parts) => parts.join(' ').includes(text),
      (key) => (key === 'b' ? 'T04 Main.P54.ellipsoidBernstein' : 'L27'),
    )
  assert.deepEqual(
    hits('Main.P54.ellipsoidBernstein').map((h) => h.event.id),
    [3, 2, 1],
  )
  assert.deepEqual(
    hits('T04').map((h) => h.body),
    ['Lean scope is unavailable', '', ''],
  )
  assert.deepEqual(
    hits('scope').map((h) => h.event.id),
    [5, 3],
  )
}

{
  const events = ['a', 'b', 'c', 'b', 'b'].map((goal, i) => ({
    id: i + 2,
    kind: 'invalidated',
    time: new Date(1000 + (i === 4 ? 1000 : i)).toISOString(),
    data: { task: 'a', goal },
  }))
  events.unshift({ id: 1, kind: 'start', data: {}, time: new Date(0).toISOString() })
  const marks = moments({ events, state: 'completed' })
  const ids = { a: 'L22', b: 'L47', c: 'L50' }
  assert.deepEqual(
    marks.slice(1).map((m, i) => momentTitle(marks, i + 1, ids[m.goal])),
    [
      'L22 条件核验失效',
      'L47 · 1/2 条件核验失效',
      'L50 条件核验失效',
      'L47 · 2/2 条件核验失效',
      'L47 条件核验失效',
    ],
  )
  assert.equal(momentTitle(marks, 1, null), '条件核验失效')
}

for (const [preflight, expected] of [
  ['open', '待证明'],
  ['error', '声明有误'],
  ['unknown', '待确认'],
]) {
  assert.equal(
    stepOutcome({ kind: 'tool_call', data: { tool: 'lean.check', ok: false, preflight } }),
    expected,
  )
}
assert.deepEqual([0, 3800, 4999, 599999, 600000, 785000, 3599999, 7924000, null, -10].map(taskDuration), [
  '0.0',
  '3.8',
  '4.9',
  '599.9',
  '10:00',
  '13:05',
  '59:59',
  '2:12:04',
  '—',
  '—',
])
// A fresh snapshot rolls the elapsed interval into its base. It does not
// restart or double-count time since the last clock tick.
const clock = taskClock(null, 4600, 300, 0, 1100)
assert.equal(clock.value, 3800)
assert.equal(taskClock(clock, 5200, 100, 400, 1100).value, 4200)
assert.equal(taskClock(null, 100, 200, 0, 400).value, 0)
const ending = taskClock(clock, 4900, null, 100, 1100)
assert.equal(ending.value, 3800)
assert.equal(taskClock(ending, 4900, null, 260, 1100).value, 4350)
assert.equal(taskClock(ending, 4900, null, 420, 1100).value, 4900)
assert.equal(taskClock(ending, 4900, null, 220, 0).value, 4900)
assert.equal(taskClock(clock, 3550, null, 100, 1100).value, 3550)
// Four of five cards are entirely visible. Cropping one more changes density.
const stack = {
  width: 120,
  height: 500,
  coords: new Map(Array.from({ length: 5 }, (_, i) => [i, { x: 0, y: i * 100, w: 120, h: 100 }])),
}
assert.equal(cardView(stack, 500, 292).coverage, 0.8)
assert.equal(cardView(stack, 500, 292).dense, false)
assert.equal(cardView(stack, 500, 291).dense, true)
const wideTree = new Map(
  Array.from({ length: 319 }, (_, i) => [
    i,
    { key: i, children: i === 0 ? Array.from({ length: 318 }, (_, j) => j + 1) : [] },
  ]),
)
for (const w of [296, 1240]) {
  const cards = layout({ nodes: wideTree }, w < 640)
  assert.equal(cardView(cards, w, 430).dense, true)
  const overview = overviewLayout(cards, w, 430)
  assert.equal(overview.coords.size, 319)
  assert.equal(overview.links.length, 318)
  for (const p of overview.coords.values()) {
    assert.ok(p.x >= 0 && p.x + p.w <= w && p.y >= 0 && p.y + p.h <= 430)
  }
}
const rare = claimMeter({ total: 10000, accepted: 9999, refuted: 1 })
assert.match(rare, /已证伪 1 &lt;0.1%/)
assert.match(rare, /已证明 9,999 &gt;99.9%/)
assert.doesNotMatch(rare, /data-meter="conditional"/)
assert.doesNotMatch(claimMeter({ total: 0 }), /NaN|Infinity|claimMeterPart/)
// A retained theorem, two pending deliverables and one blocked branch.
// Their live plan and the last delivery receipt answer different questions.
{
  const items = ['proved', 'pending', 'pending', 'blocked'].map((status, i) => ({ goal: 't' + i, status }))
  const proved = { proof_status: 'proved' }
  const accepted = { id: 2, time: '2026-12-27T09:00:00Z', kind: 'accepted', data: { goal: 'lemma' } }
  const sample = {
    state: 'paused',
    revision: 2,
    agents: [],
    decisions: [],
    jobs: [],
    scope: { event_id: 1, items },
    delivery: { accepted: false, items },
    events: [
      { id: 1, kind: 'assigned', data: { goal: 'lemma' } },
      accepted,
      { ...accepted, id: 3, kind: 'declare', data: { goal: 'def', recovered: true } },
      { ...accepted, id: 4, data: { goal: 'retired' } },
    ],
    goals: {
      t0: { ...proved, children: ['old'] },
      t1: { proof_status: 'pending', children: ['folder', 'held'], routes: [{ children: ['retired'] }] },
      t2: { proof_status: 'pending', children: ['def', 'held'] },
      t3: { proof_status: 'pending', children: ['open', 'counter'] },
      folder: { kind: 'group', children: ['lemma', 'def'] },
      held: { proof_status: 'conditional', children: ['lemma'] },
      def: { ...proved, kind: 'definition' },
      lemma: proved,
      old: proved,
      retired: proved,
      open: { proof_status: 'pending' },
      counter: { refutes: 't3', children: ['check'] },
      check: proved,
    },
    proof_dependencies: {
      edges: { lemma: ['alias'] },
      nodes: { alias: { verified: true, decl: 'Main.old', file: 'Main.lean' } },
    },
  }
  const f = project(sample)
  const evidence = f.evidence
  assert.equal(receiptSummary(f.receipt), '交付记录 · 已证明 1/4 · 受阻 1 · 待处理 2')
  assert.equal(dependencySummary(evidence), '依赖 · 计划中标记已证 2/4 · 其中定义 1 · 条件证明 1')
  assert.equal(evidence.latest, accepted)
  const restored = { ...accepted, id: 5, data: { goal: 'def', recovered: true } }
  assert.equal(project({ ...sample, events: [...sample.events, restored] }).evidence.latest, accepted)
  assert.equal(project({ ...sample, events: [sample.events[0], restored] }).evidence.latest, null)
  assert.equal(planEvidence(sample, f, ['t2']).total, 3)
  assert.equal(progressState(f, [{ dispatch: { label: '等待内存释放' } }]), '已暂停')
  const meter = claimMeter({ total: 9, accepted: 7, pending: 2, reused: 2 }, f)
  const label = meter.match(/aria-label="([^"]+)"/)[1]
  assert.equal(label, '全图命题总数 9，标记已证 7 77.8%，条件证明 0 0%，已证伪 0 0%，未证明 2 22.2%')
  assert.match(meter, /data-meter-detail aria-expanded="false" aria-controls="claimMeterNotes" hidden/)
  assert.match(meter, /id="claimMeterNotes" hidden>/)
  assert.match(meter, /交付记录 · 已证明 1\/4.*计划中标记已证 5 \/ 7 · 计划外引用 2/)
  assert.match(meter, /未完成目标的依赖 · 计划中标记已证 2\/4 · 其中定义 1 · 条件证明 1/)
  assert.doesNotMatch(meter, /本轮|恢复绑定|整体验收通过|已核验|交付已验收/)
  assert.equal(provedLabel(f, f.nodes.get('t0')), '计划中标记已证')
  assert.equal(provedLabel(f, f.nodes.get('lemma')), '计划中标记已证')
  assert.equal(provedLabel(f, f.nodes.get('alias')), '核验通过')
  const restoredRun = { ...sample, events: [...sample.events, restored] }
  assert.ok(!moments(restoredRun).some((mark) => mark.id === restored.id && mark.label === '节点通过'))
  assert.equal(moments({ ...restoredRun, state: 'running' }).at(-1).label, '补记验收记录')
  const backfill = flow(restoredRun, project(restoredRun)).history.find((task) =>
    task.events.some((e) => e.id === restored.id),
  )
  assert.equal(backfill.events.at(-1).label, '补记验收记录')
  assert.equal(taskOutcome(backfill, f).label, '补记验收记录')
  const next = { ...accepted, id: 6 }
  assert.equal(project({ ...sample, events: [...restoredRun.events, next] }).evidence.latest, next)
  for (const delivery of [
    null,
    { items },
    { accepted: false, items: items.slice(1) },
    { accepted: false, items: [items[0], ...items.slice(0, 3)] },
    { accepted: false, items, counts: { proved: 4 } },
    { accepted: true, items },
  ])
    assert.equal(project({ ...sample, delivery }).receipt, null)
  const stale = { ...sample.goals, t0: { proof_status: 'conditional' } }
  assert.equal(project({ ...sample, goals: stale }).receipt, null)
  assert.equal(progressState({ ...f, detail: '本轮已用完 20 次模型调用' }, []), '预算暂停')
  for (const unavailable of [project(sample, 2), project({ ...sample, integrity: 'changed' })]) {
    assert.equal(unavailable.receipt, null)
    assert.equal(planEvidence(sample, unavailable, ['t1']), null)
  }
  const clipped = { ...sample, events: [], events_truncated: true }
  const snapshot = project(clipped)
  assert.deepEqual(snapshot.evidence, { ...evidence, latest: null })
  const legacy = { ...sample, goals: { ...sample.goals, lemma: { proof: 'main#lemma' } } }
  assert.equal(project(legacy).evidence, null)

  // The report must not confirm itself via the legacy node fallback.
  for (const goal of ['t0', 't1', 't3']) {
    const goals = structuredClone(sample.goals)
    delete goals[goal].proof_status
    const old = project({ ...sample, goals })
    assert.equal(old.receipt, null)
    assert.equal(old.evidence, null)
  }
  const complete = {
    ...sample,
    state: 'completed',
    scope: { event_id: 1, items: [items[0]] },
    delivery: { accepted: true, all_proved: true, items: [items[0]], counts: { proved: 1 } },
  }
  const done = project(complete)
  assert.equal(receiptSummary(done.receipt), '交付已验收 · 已证明 1/1')
  // A past delivery does not by itself certify a binding in an old snapshot.
  assert.equal(provedLabel(done, done.nodes.get('t0')), '计划中标记已证')
  const current = { ...proved, proof_current: true, proof: 'main#lemma' }
  const live = project({ ...complete, goals: { t0: current } })
  assert.equal(provedLabel(live, live.nodes.get('t0')), '核验通过')
  assert.equal(receiptSummary(live.receipt), receiptSummary(done.receipt))
  const invalid = project({
    ...complete,
    goals: { t0: { ...current, proof_status: 'pending', proof_current: false } },
    events: [...complete.events, { ...restored, data: { goal: 't0', recovered: true } }],
  })
  assert.equal(invalid.done, 0)
  assert.equal(invalid.receipt, null)
  assert.equal(deliverySummary({ data: complete.delivery }), '已证明 1/1')
  assert.equal(provedLabel(done, done.nodes.get('old')), '计划中标记已证')
  const boundOnly = { ...complete, delivery: null, goals: { t0: { proof: 'main#t0' } } }
  assert.equal(project(boundOnly).done, 0)
  const backfilled = { ...restored, data: { goal: 't0', job: 1, recovered: true } }
  assert.equal(project({ ...boundOnly, events: [backfilled] }).done, 0)

  const modern = {
    ...restoredRun,
    goals: {
      ...sample.goals,
      t0: { ...sample.goals.t0, proof_current: true },
      lemma: current,
      def: { ...sample.goals.def, proof_current: true },
    },
  }
  const valid = project(modern)
  assert.equal(claimCountLabel(valid), '已核验')
  assert.equal(claimCountLabel(f), '标记已证')
  assert.deepEqual(valid.evidence, { ...evidence, current: true })
  assert.equal(dependencySummary(valid.evidence), '依赖 · 当前已核验 2/4 · 其中定义 1 · 条件证明 1')
  assert.equal(provedLabel(valid, valid.nodes.get('lemma')), '核验通过')
  assert.equal(claimCountLabel(project(modern, 2)), '标记已证')
  for (const lemma of [
    { ...current, proof_status: 'pending', proof_current: false },
    { ...current, proof_current: false },
    { ...current, proof_current: 'true' },
    { ...current, proof_status: 'pending' },
    proved, // mixed response, no flag on this dependency
  ]) {
    const changed = project({ ...modern, goals: { ...modern.goals, lemma } })
    assert.notEqual(changed.nodes.get('lemma').status, 'accepted')
    assert.equal(changed.evidence.proved, 1)
    assert.equal(changed.evidence.latest, null)
    assert.equal(changed.evidence.conditional, 1)
    assert.deepEqual(changed.receipt, valid.receipt)
  }
  const staleReference = project({
    ...modern,
    proof_dependencies: {
      edges: modern.proof_dependencies.edges,
      nodes: { alias: { ...modern.proof_dependencies.nodes.alias, proof_current: false } },
    },
  })
  assert.ok(!staleReference.nodes.has('alias'))
  const noVerdict = project({ ...modern, goals: { ...modern.goals, lemma: { proof_current: true } } })
  assert.notEqual(noVerdict.nodes.get('lemma').status, 'accepted')
  assert.equal(noVerdict.evidence, null)
  const old = project({ ...complete, goals: { t0: { proof: 'main#t0' } } })
  assert.equal(old.nodes.get('t0').status, 'accepted')
  assert.equal(provedLabel(old, old.nodes.get('t0')), '历史记录已证')
  assert.equal(old.receipt, null)
  assert.doesNotMatch(claimMeter({ total: 1, accepted: 1 }, old), /交付已验收|已核验|交付记录/)
  for (const change of [{ all_proved: false }, { reuse_error: 'unmet' }, { accepted: undefined }])
    assert.equal(project({ ...complete, delivery: { ...complete.delivery, ...change } }).receipt, null)
  for (const state of ['running', 'paused']) assert.equal(project({ ...complete, state }).receipt, null)
  for (const proof_status of ['pending', 'conditional', 'refuted', 'unknown'])
    assert.equal(project({ ...complete, goals: { t0: { proof_status } } }).receipt, null)
}
const events = []
const add = (kind, agent, data = {}) =>
  events.push({ id: events.length + 1, kind, agent, data, time: '2026-01-01T01:02:03Z' })
const assigned = (agent, goal, job) =>
  add('assigned', agent, { job, goal, role: 'director', instruction: '保持假设不变' })
const run = {
  events,
  state: 'completed',
  owner: 'llm',
  goal: 'main',
  agents: [],
  decisions: [],
  progress: {},
  jobs: [{ id: 42, goal: 'future', agent: 'worker-9', detail: '不能提前泄漏' }],
  goals: { main: { children: ['a', 'b'], proof: 'combined' }, a: { proof: 'left' }, b: { proof: 'right' } },
}
const at = (id) => flow(run, project(run, id))
const all = (id) => at(id).tasks
const byJob = (id, job) => all(id).find((t) => t.role === 'prover' && t.job === job)

add('start')
add('state', null, { state: 'running' })
const intake = add('model_request', 'owner', { role: 'owner', task: 'intake' })
add('model_result', 'owner', { role: 'owner', task: 'intake', success: true })
add('commission', 'owner', { instruction: '确认范围' })
add('reply', 'owner', { text: '启动规划' })
add('model_request', 'director', { task: 'plan' })
add('model_result', 'director', { task: 'plan', success: true })
const one = assigned('worker-1', 'a', 1)
add('tool_call', 'director', { task: 'a', job_id: 1, tool: 'task.assign', outcome: 'success' })
const both = assigned('worker-2', 'b', 2)
add('tool_call', 'director', { task: 'b', job_id: 2, tool: 'task.assign', outcome: 'success' })
// The Director posts a summary after dispatch. This does not create a third lane.
add('reply', 'director', { text: '并行完成两项证明' })
add('model_request', 'worker-2', { role: 'prover', task: 'b' })
add('model_request', 'worker-1', { role: 'prover', task: 'a' })
add('tool_call', 'worker-1', { role: 'prover', tool: 'lean.check', task: 'a', job_id: 1, ok: false })
add('model_request', 'worker-1', { role: 'prover', task: 'a' })
const drain = add('control', null, { request: 'drain' })
add('delivered', 'worker-2', { job: 2, goal: 'b', detail: '来自第二个分支' })
add('delivered', 'worker-1', { job: 1, goal: 'a', detail: '来自第一个分支' })
add('applying', 'worker-1', { job: 1, goal: 'a' })
const accepted = add('accepted', 'worker-1', { job: 1, goal: 'a', detail: '来自第一个分支' })
add('applying', 'worker-2', { job: 2, goal: 'b' })
add('accepted', 'worker-2', { job: 2, goal: 'b', detail: '来自第二个分支' })
const paused = add('state', null, { state: 'paused', detail: '已保存进度' })
add('start')
add('state', null, { state: 'running' })
add('model_request', 'director', { task: 'plan' })
add('split', 'director', { goal: 'main', text: '合并两项' })
add('reply', 'director', { text: '合并两项' })
assigned('director', 'main', 3)
const building = add('tenon', null, { text: 'lake build Test' })
add('model_request', 'director', { role: 'director', task: 'main' })
add('delivered', 'director', { job: 3, goal: 'main' })
const rejected = add('rejected', 'director', { job: 3, goal: 'main', detail: '未使用第二项' })
assigned('director', 'main', 4)
add('model_request', 'director', { role: 'prover', task: 'main' })
const retried = add('accepted', 'director', { job: 4, goal: 'main', detail: '已明确引用' })
add('acceptance_started')
const checking = add('tool_started', 'system:verifier', { tool: 'verify.run' })
add('verified', 'system:verifier', { goal: 'main' })
add('model_request', 'owner', { task: 'delivery' })
add('delivery_note', 'owner', { text: '交付说明' })
const done = add('state', null, { state: 'completed' })

assert.equal(all(intake)[0].active, true)
assert.equal(all(intake)[0].summary, '')
assert.equal(all(one)[0].summary, '启动规划')
assert.equal(all(one)[1].role, 'director')
assert.equal(at(one).running.length, 1)
assert.equal(at(one).running[0].id, at(both).running[0].id)
assert.equal(at(both).running.length, 2)
assert.equal(at(drain).history[0].role, 'user')
assert.equal(at(drain).running.length, 2)
assert.equal(byJob(one, 1).id, byJob(done, 1).id)
assert.equal(byJob(drain, 1).status, 'proving')
assert.equal(byJob(drain, 1).summary, '')
assert.equal(byJob(drain, 1).events.filter((e) => e.kind === 'model_request').length, 2)
assert.equal(byJob(accepted, 1).status, 'accepted')
assert.equal(byJob(accepted, 2).status, 'delivered')
assert.equal(byJob(accepted, 1).events.filter((e) => e.detail === '来自第一个分支').length, 1)
assert.equal(byJob(accepted, 2).summary, '来自第二个分支')
assert.ok(all(paused).every((t) => !t.active))
assert.equal(byJob(building, 3).status, 'building')
assert.equal(byJob(rejected, 3).status, 'rejected')
assert.deepEqual(taskOutcome(byJob(rejected, 3), project(run, rejected)), {
  label: '核验未通过',
  text: '未使用第二项',
  refs: [],
})
assert.equal(taskOutcome(byJob(retried, 4), project(run, retried)).label, '已证明')
assert.equal(byJob(retried, 4).role, 'prover')
assert.equal(byJob(retried, 4).agent, 'director')
assert.equal(byJob(retried, 4).events.filter((e) => e.kind === 'model_request').length, 1)
assert.notEqual(byJob(done, 3).id, byJob(done, 4).id)
assert.equal(at(retried).running.length, 0)
assert.equal(all(checking).at(-1).active, true)
assert.equal(all(done).at(-1).summary, '交付说明')
for (const { id } of events) {
  const frame = all(id)
  assert.equal(new Set(frame.map((t) => t.id)).size, frame.length)
  assert.ok(
    frame.every((t) => t.end <= id && t.events.length && t.events.every((e) => e.id <= id && e.label)),
  )
  assert.ok(!JSON.stringify(frame).includes('不能提前泄漏'))
}

// Progress is folded within one attempt. No counter or progress event accepts a proof.
events.length = 0
add('start')
add('state', null, { state: 'running' })
const auditBegin = add('partial_started', 'system:verifier', { manual: true })
assert.equal(all(auditBegin).at(-1).title, '重验已有成果')
assert.equal(project(run, auditBegin).rechecking, true)
add('tool_started', 'system:verifier', { tool: 'verify.run' })
const progress = (phase, done, attempt = 1, detail = '') =>
  add('verification_progress', 'system:verifier', {
    tool: 'verify.run',
    phase,
    done,
    total: 1710,
    isolated: 344,
    batches: 43,
    ...(done === 180 ? { fallback: 32, fallback_reason: 'changed' } : {}),
    partial: true,
    attempt,
    detail,
    limit_s: 2649,
  })
progress('build', 0)
progress('audit', 2)
const lastScan = progress('downstream', 30)
const scan = progress('downstream', 180)
progress('retry', 180, 2, '核验已达时限')
const nextScan = progress('downstream', 4, 2)
const finishing = progress('consistency', 1710, 2)
const partialReceipt = add('partial_verified', 'system:verifier')
const auditAt = (id) => all(id).find((t) => t.audit)
const outcomeAt = (id) => taskOutcome(auditAt(id), project(run, id))
assert.equal(auditAt(scan).title, '重验已有成果')
assert.equal(auditAt(scan).events.length, auditAt(lastScan).events.length)
assert.equal(outcomeAt(scan).text, '180 / 1710')
assert.match(auditAt(scan).events.at(-1).detail, /合批输出有变化 · 逐项复核 32 项/)
assert.equal(outcomeAt(lastScan).text, '30 / 1710')
assert.match(outcomeAt(nextScan).label, /续验/)
assert.match(auditAt(nextScan).events.find((e) => e.phase === 'retry').detail, /时限/)
assert.ok(auditAt(finishing).active)
assert.equal(outcomeAt(partialReceipt).label, '重验通过')
assert.equal(auditAt(partialReceipt).active, false)
assert.equal(project(run, partialReceipt).rechecking, false)
events.pop()
const limited = add('tool_call', 'system:verifier', {
  tool: 'verify.run',
  outcome: 'failed',
  error_type: 'VerificationLimit',
  detail: '核验已达时限',
})
assert.equal(outcomeAt(limited).label, '核验受阻')
assert.equal(outcomeAt(limited).text, '核验已达时限')
assert.equal(auditAt(limited).active, false)
assert.equal(stepOutcome(auditAt(limited).events.at(-1)), '')
events.length = scan
add('control', 'user', { request: 'pause' })
const halted = add('tool_call', 'system:verifier', {
  tool: 'verify.run',
  outcome: 'failed',
  error_type: 'Halt',
})
assert.equal(auditAt(halted).status, 'interrupted')
assert.doesNotMatch(outcomeAt(halted).text, /Halt/)
assert.equal(stepOutcome(auditAt(halted).events.at(-1)), '')
const pausedAudit = add('state', null, { state: 'paused', detail: '已保存本轮进度' })
assert.equal(outcomeAt(pausedAudit).label, '核验已暂停')
assert.equal(outcomeAt(pausedAudit).text, '已检查 180 / 1710')
assert.equal(project(run, pausedAudit).rechecking, true)

// Releasing an old block must not certify anything or retain a phantom worker.
events.length = 0
add('start')
add('state', null, { state: 'running' })
add('assigned', 'worker-1', { job: 1, goal: 'main' })
const stalled = add('tool_call', 'manager:main', { task: 'main', tool: 'task.block', outcome: 'success' })
assert.equal(project(run, stalled).nodes.get('main').status, 'blocked')
const waiting = add('route_wait', 'manager:main', {
  goal: 'main',
  waiting_for: ['a'],
  detail: '等待旧路线交接',
})
assert.deepEqual(taskOutcome(all(waiting).at(-1), project(run, waiting)).refs, ['a'])
const discarded = add('route_discarded', 'system:scheduler', { goal: 'main', detail: '调用范围已变更' })
assert.equal(all(discarded).at(-1).summary, '调用范围已变更')
const switched = add('route_resumed', 'system:scheduler', { goal: 'main', detail: '交接完成' })
assert.equal(all(switched).at(-1).title, '已切换路线')
const negated = add('refutation_reconnected', 'system:scheduler', {
  goal: 'main-refutation',
  parent: 'a',
  detail: '恢复否定检验',
})
assert.equal(all(negated).at(-1).title, '恢复反例检验')
add('interface_repaired', 'system:verifier', { goal: 'main' })
const repaired = add('interface_repaired', 'system:verifier', { goal: 'b' })
assert.equal(all(repaired).at(-1).title, '修复 2 项声明环境')
assert.deepEqual(taskOutcome(all(repaired).at(-1), project(run, repaired)).refs, ['main', 'b'])
assert.equal(project(run, repaired).nodes.get('main').status, 'blocked')
assert.equal(moments(run).filter((m) => m.label === '修复声明环境').length, 1)
add('branch_reopened', 'system:scheduler', { goal: 'main', detail: '补齐资料' })
const restored = add('branch_reopened', 'system:scheduler', { goal: 'b', detail: '下级已恢复' })
assert.equal(all(restored).at(-1).title, '恢复 2 个分支')
assert.deepEqual(taskOutcome(all(restored).at(-1), project(run, restored)).refs, ['main', 'b'])
assert.notEqual(project(run, restored).nodes.get('main').status, 'blocked')
const unchanged = add('partial_unchanged', 'system:verifier', { detail: '已有成果未变化，暂无可派发任务' })
assert.equal(all(unchanged).at(-1).title, '无需重复核验')
assert.equal(project(run, unchanged).certified, false)
assert.equal(all(unchanged).filter((t) => t.role === 'system' && t.active).length, 0)
assert.equal(moments(run).filter((m) => m.label === '恢复分支').length, 1)
const stillBlocked = add('state', null, { state: 'blocked', detail: '已有成果未变化，暂无可派发任务' })
assert.equal(all(stillBlocked).length, all(unchanged).length)
assert.equal(all(stillBlocked).at(-1).status, 'blocked')
const requestedAudit = add('start', null, { recheck: true })
assert.equal(all(requestedAudit).at(-1).title, '请求重验已有成果')
assert.equal(all(requestedAudit).at(-1).summary, '本地重验 · 新增 0 次请求')

// Standalone decisions and retrying the negation stay distinct from the claim.
events.length = 0
add('start')
add('model_request', 'owner', { task: 'intake' })
add('decision', 'owner', { number: 1, question: '是否处理否定命题？' })
add('state', null, { state: 'waiting' })
add('decision_resolved', 'user', { state: 'approved', number: 1 })
add('start')
assigned('worker-1', 'main-refutation', 1)
add('accepted', 'worker-1', { job: 1, goal: 'main-refutation' })
add('partial_verified', 'system:verifier')
const end = add('state', null, { state: 'blocked' })
assert.equal(all(3)[0].status, 'waiting')
assert.equal(all(3)[0].summary, '是否处理否定命题？')
assert.equal(all(5).at(-1).role, 'user')
assert.equal(byJob(end, 1).goal, 'main-refutation')
assert.equal(all(end).at(-1).status, 'blocked')
assert.ok(all(end).every((t) => !t.active))

// Three jobs but only two ever overlap. Reuse the vacated lane, including
// when the event window begins after the planning conversation.
events.length = 0
add('state', null, { state: 'running' })
assigned('worker-1', 'a', 1)
add('tool_call', 'director', { task: 'a', job_id: 1, tool: 'task.assign', outcome: 'success' })
assigned('worker-2', 'b', 2)
add('accepted', 'worker-2', { job: 2, goal: 'b' })
assigned('worker-2', 'c', 3)
add('accepted', 'worker-2', { job: 3, goal: 'c' })
const joined = add('accepted', 'worker-1', { job: 1, goal: 'a' })
assert.deepEqual(
  at(joined - 2).running.map((t) => t.job),
  [1, 3],
)
assert.deepEqual(
  at(joined).history.map((t) => t.job),
  [1, 3, 2],
)

// Keep arbitration separate from both worker lanes. A retried job is a new
// conversation, and the resolution must not appear before the Director decides.
events.length = 0
add('state', null, { state: 'running' })
assigned('worker-1', 'a', 1)
assigned('worker-2', 'b', 2)
add('delivered', 'worker-2', { job: 2, goal: 'b' })
add('delivered', 'worker-1', { job: 1, goal: 'a' })
add('conflict_detected', null, { reason: 'Main.step' })
const arbitration = add('model_request', 'director', { role: 'director', task: 'conflict' })
add('model_result', 'director', { role: 'director', task: 'conflict', success: true })
const verdict = add('conflict_resolved', 'director', { text: '保留 a，退回 b' })
add('superseded', 'worker-2', { job: 2, goal: 'b', detail: '请复用 a' })
assigned('worker-2', 'b', 3)
add('accepted', 'worker-1', { job: 1, goal: 'a' })
add('model_request', 'worker-2', { role: 'prover', task: 'b' })
const finished = add('accepted', 'worker-2', { job: 3, goal: 'b' })
assert.equal(all(arbitration).at(-1).title, '裁决声明冲突')
assert.equal(all(arbitration).at(-1).summary, '')
assert.equal(all(verdict).at(-1).summary, '保留 a，退回 b')
assert.equal(byJob(finished, 2).status, 'superseded')
assert.equal(byJob(finished, 3).status, 'accepted')
assert.equal(at(finished).running.length, 0)

// A mixed queue exercises the same frame projection as the live panel.
const names = [
  '弱解的唯一性',
  '对称条件下的上界',
  '端点估计',
  '积分单调性',
  '范数不等式',
  '算子有界性',
  '连续性条件',
  '正则性',
  '弱收敛',
  '局部极值',
]
const goals = Object.fromEntries(
  names.map((title, i) => ['g' + i, { title, statement: title + '的形式化陈述。' }]),
)
const keys = Object.keys(goals)
goals.root = { title: '主定理', statement: '请证明主定理。', children: keys }
const queuedRun = {
  ...run,
  goal: 'root',
  goals,
  max_agents: 4,
  jobs: [],
  events: [],
  scope: { event_id: 3, items: [{ goal: 'root', statement: goals.root.statement }] },
}
function step(kind, agent, data = {}) {
  const id = queuedRun.events.length + 1
  queuedRun.events.push({
    id,
    kind,
    agent,
    data,
    time: new Date(Date.UTC(2026, 0, 1, 0, 0, id)).toISOString(),
  })
  return id
}
function event(i, kind, fields = {}) {
  const goal = keys[i],
    planning = i === 0 || i === 2 || i === 8
  const role = planning ? 'director' : 'prover'
  const task_id = (planning ? 'plan:' : 'prove:') + goal
  return step(kind, role + ':' + goal, { task_id, role, task: planning ? 'plan' : goal, ...fields })
}
step('start')
step('state', null, { state: 'running' })
step('commission', 'owner', { instruction: '请完成全部目标。' })
const planning = { role: 'director', task: 'plan', task_id: 'plan:root', goal: 'root' }
step('task_ready', 'director:root', planning)
step('task_queued', 'director:root', planning)
step('model_request', 'director:root', planning)
step('model_result', 'director:root', planning)
step('tool_call', 'director:root', {
  ...planning,
  task: 'root',
  children: keys,
  tool: 'plan.split',
  outcome: 'success',
})
step('task_finished', 'director:root', { ...planning, status: 'completed' })
const handoff = { role: 'director', task_id: 'plan:dispatch:g1', task: 'plan' }
step('task_queued', 'director', handoff)
step('model_request', 'director', handoff)
step('model_result', 'director', handoff)
for (const [i, goal] of keys.entries()) {
  if ([0, 2, 8].includes(i)) event(i, 'task_ready', { goal })
  else {
    event(i, 'assigned', {
      goal,
      role: 'director',
      job: i,
      instruction: '请验证此项。',
      parent_task_id: handoff.task_id,
    })
    step('tool_call', 'director', {
      ...handoff,
      task: goal,
      job_id: i,
      tool: 'task.assign',
      outcome: 'success',
    })
  }
}
step('task_finished', 'director', { ...handoff, status: 'completed' })
const dispatch = queuedRun.events.length
event(0, 'task_preparing', { goal: 'g0' })
const preparing = event(1, 'task_preparing', { goal: 'g1' })
for (let i = 0; i < 8; i++) event(i, 'task_queued', { goal: keys[i], priority: i === 6 ? 1 : 3 })
for (let i = 0; i < 4; i++) event(i, 'model_request')
const saturation = queuedRun.events.length
event(1, 'model_result', { success: true })
const tool = event(1, 'tool_started', { tool: 'lean.check' })
const refilled = event(6, 'model_request')
event(1, 'tool_call', { tool: 'lean.check', ok: true })
event(1, 'task_queued', { goal: 'g1' })
event(2, 'model_result', { success: true })
event(2, 'declare', { goal: 'g2', text: '完成声明。' })
const finishedPlan = event(2, 'task_finished', { status: 'completed', goal: 'g2' })
event(3, 'model_result', { success: true })
event(3, 'delivered', { goal: 'g3', job: 3 })
event(6, 'model_result', { success: true })
const submitted = event(6, 'delivered', { goal: 'g6', job: 6 })
const conflict = { task_id: 'conflict:5', task: 'conflict', role: 'director' }
step('conflict_detected', null, { goals: ['g3', 'g6'], reason: '重名' })
step('task_queued', 'director', { ...conflict, priority: 0 })
const judging = step('model_request', 'director', conflict)
step('model_result', 'director', conflict)
step('task_finished', 'director', { ...conflict, status: 'completed' })
step('conflict_resolved', 'director', { ...conflict, goals: ['g3', 'g6'], text: '撤回第三项候选。' })
event(3, 'superseded', { goal: 'g3', job: 3 })
event(3, 'assigned', { goal: 'g3', job: 13, parent_task_id: conflict.task_id })
event(3, 'task_queued', { goal: 'g3' })
event(6, 'accepted', { goal: 'g6', job: 6 })
const revised = event(3, 'model_request')
const interruption = event(3, 'turn_interrupted')
const returned = event(3, 'model_result', { success: false })
const pause = step('state', null, { state: 'paused' })
const resuming = step('start')
step('state', null, { state: 'running' })
event(3, 'task_queued', { goal: 'g3' })
const resumed = event(3, 'model_request')
event(3, 'model_result', { success: true })
event(3, 'delivered', { goal: 'g3', job: 13 })
const passed = event(3, 'accepted', { goal: 'g3', job: 13, detail: '已改名并核验。' })
step('state', null, { state: 'stopped' })
// Live leases cover intervals between journal receipts. One Lean job can
// borrow multiple slots without turning into duplicate task rows.
const resourceRun = {
  ...queuedRun,
  state: 'running',
  events: queuedRun.events.slice(0, refilled),
  max_agents: 8,
  lean_slots: 0,
  resources: {
    model: {
      running: 3,
      limit: 8,
      waiting: 3,
      waiting_tasks: ['prove:g4', 'prove:g5', 'prove:g7'],
      running_tasks: ['plan:g0', 'plan:g2', 'prove:g6'],
    },
    lean: {
      running: 2,
      limit: 2,
      waiting: 1,
      waiting_tasks: ['prove:g1'],
      running_tasks: ['prove:g3', 'prove:g3'],
      reason: '内存压力较高',
    },
  },
}
const resourceFrame = project(resourceRun)
const resources = flow(resourceRun, resourceFrame)
// The journal can take over a pending detail lookup without grouping any
// task twice. Replay must still stop exactly at the chosen event.
for (const frame of [resourceFrame, project(resourceRun, refilled)]) {
  const steps = flowSteps(resourceRun, frame, 3)
  assert.equal(steps.next().done, false)
  assert.deepEqual(flow(resourceRun, frame, steps), flow(resourceRun, frame))
}
assert.equal(resources.queue.length, 3)
assert.equal(resources.leanQueue.length, 1)
assert.equal(resources.running.length, 4)
assert.equal(resources.running.filter((t) => t.lease === 'lean').length, 1)
assert.equal(taskOutcome(resources.leanQueue[0], resourceFrame).label, '等待核验资源')
assert.equal(taskOutcome(resources.queue[0], resourceFrame).label, '模型排队中')
assert.equal(flow(resourceRun, project(resourceRun, refilled)).leanQueue.length, 0)
assert.equal(flow(resourceRun, project(resourceRun, refilled)).resources, null)
const adjusted = {
  ...resourceRun,
  events: [
    ...resourceRun.events,
    {
      id: refilled + 1,
      kind: 'concurrency_changed',
      agent: 'user',
      data: { previous: 8, max_agents: 8, previous_lean_slots: 0, lean_slots: 2 },
    },
  ],
}
assert.equal(flow(adjusted, project(adjusted)).history[0].summary, 'Lean 自动 → 2')
export { resourceRun }
// A scheduler hold neither creates a worker nor takes a model / Lean ticket.
const hold = {
  task_id: 'prove:g9',
  goal: 'g9',
  job: 9,
  owner: 'g3',
  pending_job: 3,
  conflict: 'import',
  resource: 'Main.' + 'LongModuleName'.repeat(5),
  status: 'waiting',
}
const dispatchEvent = (i, data) => ({
  id: refilled + i,
  kind: 'dispatch_wait',
  agent: 'system:scheduler',
  data: { ...hold, ...data },
  time: new Date(Date.UTC(2026, 0, 1, 0, 0, refilled + i)).toISOString(),
})
export const dispatchRun = { ...resourceRun, events: [...resourceRun.events, dispatchEvent(1)] }
{
  const sample = { ...dispatchRun, events: [...dispatchRun.events] }
  const board = () => flow(sample, project(sample)),
    held = () => board().ready.find((t) => t.goal === 'g9')
  assert.deepEqual(taskOutcome(held(), project(sample)), { label: '等待依赖发布', text: '', refs: ['g3'] })
  assert.equal(held().dispatch.detail, hold.resource)
  assert.equal(board().queue.length, resources.queue.length)
  assert.equal(board().leanQueue.length, resources.leanQueue.length)
  assert.equal(board().running.length, resources.running.length)
  sample.events.push(
    dispatchEvent(2, { status: 'released', job: 4 }),
    dispatchEvent(3, { status: 'released', pending_job: 4 }),
  )
  assert.equal(held().dispatch.label, '等待依赖发布')
  assert.equal(progressState(project(sample), board().ready), '任务调度 · 等待依赖发布')
  sample.events.push(dispatchEvent(4, { status: 'released', duration_ms: 2742 }))
  assert.equal(held().dispatch, undefined)
  assert.equal(progressState(project(sample), board().ready), '')
  assert.equal(held().events.at(-1).ms, 2742)
  assert.equal(held().queueMs, undefined)
  assert.equal(held().summary, '')
  for (const [resource, label] of Object.entries({
    模型名额: '等待模型名额',
    内存保护: '等待内存释放',
    提前准备名额: '等待准备名额',
    'Lean 名额': '等待核验资源',
  })) {
    const variant = {
      ...resourceRun,
      events: [...resourceRun.events, dispatchEvent(1, { conflict: 'capacity', resource })],
    }
    assert.equal(flow(variant, project(variant)).ready.find((t) => t.goal === 'g9').dispatch.label, label)
  }
  for (const [conflict, label] of Object.entries({
    decision: '等待声明裁决',
    decl: '等待声明发布',
    file: '等待文件发布',
    capacity: '等待核验资源',
    legacy: '等待工作区交接',
  })) {
    sample.events.push(dispatchEvent(sample.events.length - refilled + 1, { conflict }))
    assert.equal(held().dispatch.label, label)
  }
  sample.events.push({ ...dispatchEvent(10), kind: 'start', data: {} })
  assert.equal(held().dispatch, undefined)
  sample.events.push(dispatchEvent(11), { ...dispatchEvent(12, { role: 'prover' }), kind: 'task_preparing' })
  assert.equal(held(), undefined)
  assert.equal(board().running.find((t) => t.goal === 'g9').dispatch, undefined)
  const replay = project(sample, refilled + 1)
  assert.equal(flow(sample, replay).ready.find((t) => t.goal === 'g9').dispatch.label, '等待依赖发布')
}
const frameAt = (id) => project(queuedRun, id)
const boardAt = (id) => flow(queuedRun, frameAt(id))
const taskAt = (id, key) => boardAt(id).tasks.find((t) => t.key === key)
assert.equal(frameAt(dispatch).occupied, 0)
assert.equal(boardAt(dispatch).ready.length, 10)
assert.equal(boardAt(dispatch).queue.length, 0)
assert.equal(boardAt(preparing).ready.length, 8)
assert.equal(boardAt(preparing).queue.length, 0)
assert.equal(frameAt(preparing).occupied, 0)
assert.deepEqual(
  frameAt(preparing).inFlight.map((n) => n.status),
  ['preparing', 'preparing'],
)
assert.deepEqual(
  boardAt(preparing).running.map((t) => t.status),
  ['preparing', 'preparing'],
)
assert.equal(taskAt(preparing, 'prove:g1').id, taskAt(saturation, 'prove:g1').id)
assert.equal(taskAt(saturation, 'prove:g1').events.find((e) => e.kind === 'task_preparing').ms, 2000)
assert.equal(taskAt(saturation, 'prove:g1').queueMs, 8000)
assert.equal(frameAt(saturation).occupied, 4)
assert.equal(frameAt(saturation).inFlight.length, 4)
assert.equal(boardAt(saturation).queue.length, 4)
assert.equal(boardAt(saturation).waiting.length, 1)
assert.deepEqual(
  boardAt(saturation).queue.map((t) => t.goal),
  ['g6', 'g4', 'g5', 'g7'],
)
assert.deepEqual(
  boardAt(saturation).ready.map((t) => t.goal),
  ['g8', 'g9'],
)
assert.equal(frameAt(saturation).nodes.get('g4').status, 'queued')
assert.equal(frameAt(saturation).nodes.get('g9').status, 'ready')
// The user message leads both the aged proof and a priority-zero conflict.
const backlog = { ...queuedRun, events: queuedRun.events.slice(0, saturation) }
backlog.events.push(
  { id: saturation + 1, kind: 'task_queued', agent: 'director', data: { ...conflict, priority: 0 } },
  {
    id: saturation + 2,
    kind: 'task_queued',
    agent: 'owner',
    data: { role: 'owner', task_id: 'owner:steering', task: 'steering', priority: -1 },
  },
)
assert.deepEqual(
  flow(backlog, project(backlog, saturation + 2))
    .queue.slice(0, 3)
    .map((t) => t.key),
  ['owner:steering', 'prove:g6', conflict.task_id],
)
assert.ok(moments(queuedRun).some((m) => m.id === saturation - 4 && m.label === '任务入队'))
assert.deepEqual(
  boardAt(saturation).running.map((t) => t.role),
  ['director', 'prover', 'director', 'prover'],
)
assert.ok(taskAt(saturation, 'prove:g1').parent)
assert.equal(frameAt(tool).occupied, 3)
assert.equal(taskAt(tool, 'prove:g1').status, 'checking')
assert.equal(frameAt(refilled).occupied, 4)
assert.equal(boardAt(refilled).queue.length, 3)
assert.equal(boardAt(refilled).running.length, 5)
assert.deepEqual(
  boardAt(submitted).submitted.map((t) => t.goal),
  ['g3', 'g6'],
)
assert.equal(
  frameAt(submitted).inFlight.some((n) => n.status === 'delivered'),
  false,
)
assert.equal(boardAt(judging).submitted.length, 0)
assert.equal(taskAt(finishedPlan, 'plan:g2').status, 'completed')
assert.equal(taskAt(finishedPlan, 'plan:g0').status, 'running')
assert.equal(taskAt(judging, 'prove:g3').status, 'contested')
assert.equal(taskAt(judging, 'prove:g6').status, 'contested')
assert.equal(taskAt(judging, 'conflict:5').summary, '')
assert.equal(taskAt(revised, 'prove:g3').attempt, 2)
assert.equal(taskAt(revised, 'prove:g3').parent, taskAt(revised, 'conflict:5').id)
assert.equal(taskAt(revised, 'prove:g3').id, taskAt(saturation, 'prove:g3').id)
assert.equal(frameAt(interruption).occupied, frameAt(revised).occupied)
assert.equal(frameAt(returned).occupied, frameAt(revised).occupied - 1)
assert.equal(taskAt(pause, 'prove:g3').status, 'paused')
assert.equal(frameAt(pause).occupied, 0)
assert.equal(taskAt(resuming, 'prove:g3').status, 'ready')
assert.equal(frameAt(resuming).nodes.get('g3').status, 'ready')
assert.equal(boardAt(resuming).queue.length, 0)
assert.equal(taskAt(resuming, 'prove:g3').id, taskAt(saturation, 'prove:g3').id)
assert.equal(boardAt(pause).queue.length + boardAt(pause).running.length, 0)
assert.equal(frameAt(resumed).occupied, 1)
assert.equal(taskAt(passed, 'prove:g3').status, 'accepted')
for (const { id } of queuedRun.events) {
  const { tasks, ready, queue, running, submitted, history } = boardAt(id)
  assert.equal(running.filter((t) => t.busy).length, frameAt(id).occupied)
  assert.ok(frameAt(id).occupied <= 4)
  assert.equal(tasks.length, new Set([...ready, ...queue, ...running, ...submitted, ...history]).size)
  assert.equal(tasks.length, new Set(tasks.map((t) => t.id)).size)
  assert.ok(tasks.every((t) => t.events.length && t.events.every((e) => e.id <= id)))
  if (id < passed) assert.ok(!JSON.stringify(tasks).includes('已改名并核验。'))
}
// A long live journal supplies only still-active work from before the cutoff.
const prefixRun = {
  ...queuedRun,
  state: 'running',
  events_truncated: true,
  events: queuedRun.events.slice(saturation, refilled),
  task_prefix: queuedRun.events
    .slice(0, saturation)
    .filter(
      (e) =>
        ['task_ready', 'assigned', 'task_queued', 'model_request'].includes(e.kind) &&
        !['plan:root', 'plan:dispatch:g1'].includes(e.data.task_id),
    ),
}
const clipped = project(prefixRun)
assert.equal(flow(prefixRun, clipped).queue.length, 3)
assert.equal(flow(prefixRun, clipped).ready.length, 2)
assert.equal(flow(prefixRun, clipped).running.length, 5)
assert.equal(clipped.occupied, 4)
export { queuedRun, preparing, saturation, refilled, submitted, revised, passed }

// One conditional parent survives a failed premise, a replacement child, and
// a new attempt. Only the active route contributes to the verified count.
const conditionalRun = {
  ...queuedRun,
  events: [],
  goals: {
    root: {
      title: '自然数上界',
      statement: '证明 n ≤ n + 2',
      children: ['shared', 'next'],
      proof: 'main#bound',
      via: '改用后继。',
    },
    old: { title: '严格上界', statement: '对任意 n，有 n < n。' },
    'old-refutation': { refutes: 'old', header: 'theorem not_strict : ¬ ∀ n : Nat, n < n' },
    shared: { title: '加法单调性', statement: '加法保持序。', proof: 'main#add' },
    next: { title: '后继上界', statement: '对任意 n，有 n ≤ n + 1。', proof: 'main#step' },
  },
}
function record(kind, goal, job, data = {}) {
  const role = job ? 'prover' : 'director'
  const id = conditionalRun.events.length + 1
  conditionalRun.events.push({
    id,
    kind,
    time: new Date(Date.UTC(2026, 0, 1, 0, 0, id)).toISOString(),
    agent: goal ? role + ':' + goal : undefined,
    data: { ...(goal && { goal, role }), ...(job && { job, task_id: 'prove:' + goal }), ...data },
  })
  return id
}
record('start')
record('state', null, null, { state: 'running' })
record('commission', null, null, { instruction: '完成主命题。' })
record('split', 'root', null, { children: ['old', 'shared'] })
record('assigned', 'root', 1)
record('delivered', 'root', 1)
const probing = record('conditional_checking', 'root', 1)
const held = record('conditional', 'root', 1, { premises: ['old', 'shared'], detail: '通过条件核验。' })
record('assigned', 'shared', 2)
record('accepted', 'shared', 2)
record('assigned', 'old-refutation', 5)
const negativeAccepted = record('accepted', 'old-refutation', 5)
const disproved = record('refuted', 'old', null, { detail: '取 n = 0 可证伪。' })
const lost = record('invalidated', 'root', 1, { detail: '严格上界已证伪。' })
const restart = { task: 'plan', task_id: 'replan:root' }
record('task_ready', 'root', null, restart)
const fixing = record('model_request', 'root', null, restart)
record('model_result', 'root', null, restart)
record('replanned', 'root', null, {
  ...restart,
  children: ['shared', 'next'],
  previous: ['old', 'shared'],
  detail: '改用后继。',
})
const replaced = record('task_finished', 'root', null, { ...restart, status: 'completed' })
record('assigned', 'root', 3)
record('delivered', 'root', 3)
const reconsidered = record('conditional', 'root', 3, { premises: ['shared', 'next'] })
record('assigned', 'next', 4)
const completedChild = record('accepted', 'next', 4)
const closed = record('condition_closed', 'root', 3)
const actual = record('applying', 'root', 3)
const bound = record('accepted', 'root', 3)
record('state', null, null, { state: 'completed' })
const view = (id) => project(conditionalRun, id)
const work = (id) => flow(conditionalRun, view(id))
const parentTask = (id) => work(id).tasks.find((t) => t.key === 'prove:root')
assert.equal(view(probing).inFlight[0].status, 'conditional_checking')
assert.equal(
  project({
    ...conditionalRun,
    state: 'running',
    events: conditionalRun.events.slice(0, probing),
    jobs: [{ goal: 'root', state: 'delivered' }],
  }).inFlight[0].status,
  'conditional_checking',
)
assert.equal(view(held).nodes.get('root').status, 'conditional')
assert.equal(view(held).occupied, 0)
assert.equal(view(held).done, 0)
assert.equal(work(held).running.length, 0)
assert.equal(work(held).waiting.length, 1)
assert.equal(
  work(held).history.some((t) => t.key === 'prove:root'),
  false,
)
assert.deepEqual(view(held).nodes.get('root').children, ['old', 'shared'])
assert.equal(view(held).nodes.has('next'), false)
assert.ok(!view(held).nodes.get('root').via)
assert.equal(view(negativeAccepted).nodes.get('old').status, 'awaiting_review')
assert.equal(view(negativeAccepted).refuted, 0)
const blockedProbe = project({
  ...conditionalRun,
  state: 'blocked',
  events: conditionalRun.events.slice(0, negativeAccepted - 1),
  goals: {
    ...conditionalRun.goals,
    root: { ...conditionalRun.goals.root, blocked: '依赖受阻', proof: null, children: ['old', 'shared'] },
    'old-refutation': { ...conditionalRun.goals['old-refutation'], blocked: '声明预检失败' },
  },
})
assert.equal(blockedProbe.nodes.get('old').status, 'blocked')
assert.equal(blockedProbe.nodes.get('old').reason, '声明预检失败')
assert.equal(blockedProbe.nodes.get('root').verdict, 'conditional')
assert.equal(blockedProbe.refuted, 0)
assert.equal(view(disproved).nodes.get('old').status, 'refuted')
assert.equal(work(disproved).tasks.find((t) => t.key === 'prove:old-refutation').status, 'accepted')
assert.equal(view(disproved).refuted, 0, 'Refuted lemmas are not refuted commission targets')
assert.equal(view(disproved).done, 1)
assert.equal(view(lost).nodes.get('root').reason, '严格上界已证伪。')
assert.equal(work(lost).waiting.length, 0)
assert.equal(view(fixing).nodes.get('root').status, 'planning')
assert.equal(view(replaced).nodes.get('root').status, 'pending')
assert.equal(view(replaced).nodes.get('root').via, '改用后继。')
assert.equal(view(replaced).nodes.get('old').archived, true)
assert.equal(view(replaced).nodes.get('shared').archived, false)
assert.deepEqual(layout(view(replaced)).links, [
  ['root', 'shared'],
  ['root', 'next'],
])
assert.equal(view(replaced).refuted, 0)
assert.equal(view(reconsidered).nodes.get('root').reason, '')
assert.equal(view(completedChild).done, 2)
assert.equal(view(completedChild).tasks.length, 3)
assert.equal(work(completedChild).waiting[0].key, 'root')
assert.equal(work(actual).waiting.length, 0)
assert.equal(work(actual).running[0].id, parentTask(held).id)
assert.equal(parentTask(bound).attempt, 2)
assert.equal(view(bound).done, 3)
for (const result of [view(bound + 1), project(conditionalRun)]) {
  assert.equal(result.stage, 'result')
  assert.equal(result.refuted, 0)
  assert.equal(result.tasks.length, 3)
  assert.equal(result.done, 3)
  assert.equal(result.nodes.get('old').status, 'refuted')
  assert.equal(result.nodes.get('old').archived, true)
  assert.match(result.nodes.get('old').negative, /not_strict/)
}
assert.ok(
  [probing, held, disproved, lost, replaced - 1, reconsidered, actual, bound].every((id) =>
    moments(conditionalRun).some((m) => m.id === id),
  ),
)
export { conditionalRun, held, lost, replaced, reconsidered, completedChild, actual, bound }

// A Manager stays responsible while a child is running, without occupying
// a model slot. A revision removes just the failed branch, keeping the
// definition and the original plan available for inspection.
const v1 = {
  version: 1,
  via: '先建立严格界，再得到弱界。',
  steps: ['展开边界定义。', '用严格上界推出结论。'],
  children: ['strict', 'limit'],
}
const v2 = {
  version: 2,
  via: '改用后继的单调性。',
  steps: ['展开边界定义。', '由后继上界得到所需估计。'],
  children: ['step', 'limit'],
  previous: v1.children,
  removed: ['strict'],
  reason: '严格上界在边界点不成立。',
}
const managerRun = {
  ...queuedRun,
  goal: 'paper',
  events: [],
  state: 'running',
  delivery: null,
  scope: { event_id: 3, items: [{ goal: 'root', statement: '给出自然数列的上界。' }] },
  goals: {
    paper: { kind: 'group', children: ['root'] },
    root: {
      title: '自然数上界',
      statement: '给出自然数列的上界。',
      children: v2.children,
      via: v2.via,
      steps: v2.steps,
      routes: [{ ...v1, reason: v2.reason }],
    },
    strict: { title: '严格上界', statement: '要求严格不等式。' },
    step: { title: '后继上界', statement: '求后继的上界。' },
    limit: {
      kind: 'definition',
      title: '边界定义',
      statement: '定义边界函数。',
      decl: 'Main.bound',
      header: 'def Main.bound : Nat',
      via: '组合两次递增。',
      steps: ['调用递增函数。'],
      children: ['inc'],
    },
    inc: { kind: 'definition', title: '递增函数', statement: '给出递增函数。' },
  },
}
function scopeEvent(kind, goal, data = {}, role = 'manager') {
  const id = managerRun.events.length + 1
  managerRun.events.push({
    id,
    kind,
    agent: goal ? role + ':' + goal : undefined,
    time: new Date(Date.UTC(2026, 0, 1, 0, 0, id)).toISOString(),
    data: { ...(goal && { goal, role }), ...data },
  })
  return id
}
scopeEvent('start')
scopeEvent('state', null, { state: 'running' })
scopeEvent('commission')
const scopeTurn = (goal, level, version, action) => {
  const plan = { task: 'plan', task_id: 'plan:' + goal + ':' + version }
  const state = { level, version, parent: level ? 'root' : null }
  scopeEvent('manager_state', goal, { ...state, status: version === 1 ? 'planning' : 'revising' })
  scopeEvent('task_ready', goal, plan)
  scopeEvent('model_request', goal, plan)
  scopeEvent('model_result', goal, { ...plan, success: true })
  const id = scopeEvent('route', goal, { ...plan, ...action })
  scopeEvent('task_finished', goal, { ...plan, status: 'completed' })
  scopeEvent('manager_state', goal, { ...state, status: 'waiting' })
  return id
}
const initialRoute = scopeTurn('root', 0, 1, {
  ...v1,
  children_info: [{ id: 'strict', statement: '第一版严格界。' }],
})
managerRun.goals.limit.declared_event = initialRoute
scopeTurn('limit', 1, 1, { version: 1, children: ['inc'], via: '组合两次递增。', steps: ['调用递增函数。'] })
scopeEvent('manager_state', 'inc', { level: 2, version: 1, parent: 'limit', status: 'checking' })
const implementation = { job: 3, task_id: 'prove:inc' }
scopeEvent('assigned', 'inc', implementation, 'prover')
const implementing = scopeEvent('model_request', 'inc', { ...implementation, task: 'inc' }, 'prover')
scopeEvent('model_result', 'inc', { ...implementation, task: 'inc' }, 'prover')
scopeEvent('accepted', 'inc', implementation, 'prover')
scopeEvent('manager_state', 'inc', { level: 2, version: 1, parent: 'limit', status: 'done' })
const raised = scopeEvent('issue_opened', 'root', { source: 'strict', detail: '必须处理边界处的等号。' })
const changed = scopeTurn('root', 0, 2, v2)
const handled = scopeEvent('issue_handled', 'root', {
  source: 'strict',
  action: 'route',
  detail: '已替换严格上界。',
})
scopeEvent('issue_opened', 'root', { source: 'limit', detail: '需要验证新上界。' })
const resolved = scopeEvent('issue_resolved', 'root', {
  source: 'limit',
  action: 'verified',
  detail: '新上界已核验。',
})
const frame = (id) => project(managerRun, id)
const rootAt = (id) => frame(id).nodes.get('root')
assert.equal(rootAt(initialRoute - 1).via, null)
assert.equal(rootAt(initialRoute - 1).routes.length, 0)
assert.equal(rootAt(initialRoute).version, 1)
assert.deepEqual(rootAt(initialRoute).steps, v1.steps)
assert.equal(frame(initialRoute).nodes.get('strict').statement, '第一版严格界。')
assert.equal(frame(initialRoute).nodes.has('step'), false)
assert.equal(frame(initialRoute).nodes.get('limit').leanBlock.kind, 'definition')
assert.equal(frame(initialRoute).nodes.get('limit').via, null)
assert.equal(rootAt(implementing).manager.status, 'waiting')
assert.equal(rootAt(implementing).level, 0)
assert.equal(frame(implementing).nodes.get('inc').level, 2)
assert.equal(frame(implementing).occupied, 1)
const working = flow(managerRun, frame(implementing))
assert.deepEqual(
  working.running.map((t) => t.goal),
  ['inc'],
)
assert.equal(working.history.find((t) => t.goal === 'limit').level, 1)
assert.equal(rootAt(raised).issues[0].source, 'strict')
assert.equal(rootAt(changed).version, 2)
assert.equal(rootAt(changed).routes[0].reason, v2.reason)
assert.equal(rootAt(changed).routes[0].via, v1.via)
assert.deepEqual(rootAt(changed).children, v2.children)
assert.equal(frame(changed).nodes.get('strict').archived, true)
assert.equal(frame(changed).nodes.get('limit').archived, false)
assert.equal(rootAt(handled).issues.length, 0)
assert.equal(rootAt(resolved - 1).issues[0].source, 'limit')
assert.equal(rootAt(resolved).issues.length, 0)
assert.equal(issueOutcome(managerRun.events.at(-1)).icon, 'tick')
for (const kind of ['issue_handled', 'issue_resolved']) {
  for (const [action, label] of [
    ['dispatch', '已重新派工'],
    ['route', '已调整路线'],
    ['replan', '已退回规划'],
    ['wait', '等待依赖'],
    ['blocked', '仍受阻'],
    ['stop', '仍受阻'],
    ['task.block', '仍受阻'],
    ['other', '已处理'],
    [undefined, '已处理'],
  ]) {
    const replay = structuredClone(managerRun)
    const last = replay.events.at(-1)
    last.kind = kind
    last.data.action = action
    const snapshot = project(replay, last.id)
    assert.equal(snapshot.nodes.get('root').issues.length, 0)
    assert.equal(moments(replay).find((e) => e.id === last.id).label, label)
    const event = flow(replay, snapshot)
      .history.flatMap((task) => task.events)
      .find((e) => e.id === last.id)
    assert.equal(event.label, label)
    assert.notEqual(issueOutcome(event).icon, 'tick')
  }
}
assert.notEqual(issueOutcome({ kind: 'issue_handled', data: { action: 'verified' } }).icon, 'tick')
assert.equal(rootAt(resolved).version, project(managerRun).nodes.get('root').version)
assert.equal(flow(managerRun, frame(resolved)).running.length, 0)
assert.ok(
  [initialRoute, raised, changed, resolved].every((id) => moments(managerRun).some((m) => m.id === id)),
)
export { managerRun, initialRoute, implementing, raised, changed, resolved }

// Work is local to a task. The interval between attempts and the entire
// time parked on a conditional proof (including its children's work) are idle.
assert.equal(parentTask(held).elapsedMs, 3000)
assert.equal(parentTask(lost).elapsedMs, 3000)
assert.equal(parentTask(completedChild).elapsedMs, 5000)
assert.equal(parentTask(closed).elapsedMs, 5000)
assert.equal(view(closed).nodes.get('root').status, 'conditional')
assert.equal(taskOutcome(parentTask(closed), view(closed)).label, '逻辑闭合')
assert.equal(parentTask(bound).elapsedMs, 6000)
assert.deepEqual(taskOutcome(parentTask(held), view(held)), {
  label: '条件核验通过',
  text: '等待 2 项依赖',
  refs: ['old', 'shared'],
})
assert.equal(taskOutcome(parentTask(lost), view(lost)).text, '严格上界已证伪。')
assert.equal(
  taskOutcome(
    work(disproved).tasks.find((t) => t.key === 'prove:old-refutation'),
    view(disproved),
  ).label,
  '已证伪',
)
assert.deepEqual(taskOutcome(parentTask(reconsidered), view(reconsidered)).refs, ['next'])
assert.equal(taskOutcome(parentTask(completedChild), view(completedChild)).text, '等待正式核验')
assert.equal(taskOutcome(parentTask(bound), view(bound)).label, '已证明')
assert.equal(parentTask(held).events.find((e) => e.kind === 'conditional_checking').ms, 1000)
assert.equal(parentTask(actual).events.at(-1).ms, undefined)
assert.equal(parentTask(bound).events.find((e) => e.kind === 'applying').ms, 1000)
assert.equal(working.history.find((t) => t.goal === 'limit').elapsedMs, 4000)

export function proofActivityReplay(request = {}) {
  const sample = { ...run, jobs: [], state: 'running', max_agents: 4, events: [] }
  const a = { role: 'prover', task_id: 'prove:a', task: 'a', goal: 'a', job: 1 }
  function emit(kind, data = {}) {
    const id = sample.events.length + 1
    return sample.events.push({
      id,
      kind,
      agent: 'prover:a',
      data: { ...a, ...data },
      time: new Date(id * 3000).toISOString(),
    })
  }
  const call = (tool, extra) => emit('tool_call', { tool, model_action: true, outcome: 'success', ...extra })
  emit('start')
  emit('assigned')
  call('proof.read', { revision: 0, model_action: false })
  const write = emit('model_request', request)
  for (let i = 0; i < (request.read_warn || 12); i++) {
    emit('model_result', { success: true })
    call(i % 2 ? 'file.read' : 'lean.search')
    emit('model_request', request)
  }
  const warning = sample.events.length
  emit('model_result', { success: true })
  const check = emit('tool_started', { tool: 'proof.edit' })
  call('proof.edit', { ok: false, revision: 1 })
  const revise = emit('model_request')
  emit('model_result', { success: true })
  call('task.propose')
  const handoff = emit('delivered')
  emit('rejected', { handoff: true })
  emit('assigned', { job: 2 })
  call('proof.read', { revision: 1, model_action: false, job: 2 })
  const retry = emit('model_request', { job: 2 })
  return { sample, write, warning, check, revise, handoff, retry }
}
{
  const { sample, write } = proofActivityReplay()
  const start = sample.events[write - 1]
  sample.events = sample.events.slice(0, write + 1)
  const item = (kind, data) =>
    sample.events.push({ ...start, id: sample.events.length + 1, kind, data: { ...start.data, ...data } })
  const search = item('tool_started', { tool: 'lean.search' })
  const snapshot = project(sample, search)
  const task = flow(sample, snapshot).tasks.find((t) => t.key === 'prove:a')
  assert.equal(task.status, 'processing')
  assert.match(taskOutcome(task, snapshot).label, /检索/)
  item('tool_call', { tool: 'lean.search', outcome: 'success' })
  const next = item('model_request', {})
  const resumed = flow(sample, project(sample, next)).tasks.find((t) => t.key === 'prove:a')
  assert.equal(resumed.operation, undefined)
  assert.notEqual(resumed.status, 'paused')
}
{
  const { sample, write, warning, check, revise, handoff, retry } = proofActivityReplay()
  const task = (id) => flow(sample, project(sample, id)).tasks.find((t) => t.key === 'prove:a')
  const result = (id) => taskOutcome(task(id), project(sample, id))
  assert.equal(result(write).label, '编写证明')
  assert.equal(result(write + 3).label, '检索声明')
  assert.equal(result(write + 6).label, '阅读源码')
  assert.equal(result(warning - 3).warning, undefined)
  assert.equal(result(warning).label, '持续检索 尚未试证')
  assert.equal(result(warning).warning, true)
  assert.equal(task(warning).work.requests, 13)
  assert.equal(task(warning).work.reads, 12)
  assert.equal(task(warning).work.revision, 0)
  assert.equal(result(check).label, 'Lean 试检')
  assert.equal(result(revise).label, '修正证明')
  assert.equal(task(revise).work.revision, 1)
  assert.equal(task(revise).work.reads, 0)
  assert.equal(result(handoff).label, '等待重新规划')
  assert.equal(task(retry).work.requests, 1)
  assert.equal(task(retry).work.revision, 1)
  assert.equal(task(retry).work.reads, 0)
  const clipped = {
    ...sample,
    events_truncated: true,
    task_prefix: sample.events.slice(0, 2),
    events: sample.events.slice(3, warning),
  }
  const frame = project(clipped)
  const partial = flow(clipped, frame).running[0]
  assert.equal(partial.work.clipped, true)
  assert.equal(taskOutcome(partial, frame).label, '持续检索')
  // An empty handoff has no task.propose tool call and no candidate for Lean.
  const returned = { ...sample, events: sample.events.slice(0, warning + 1) }
  const send = (kind, data) => {
    const prior = returned.events.at(-1)
    returned.events.push({ ...prior, kind, id: prior.id + 1, data: { ...prior.data, ...data } })
    const frame = project(returned)
    return flow(returned, frame)
  }
  const reviewing = send('delivered', { outcome: 'stalled', read_streak: 22 })
  assert.equal(reviewing.submitted.length, 0)
  assert.equal(reviewing.running[0].work.reads, 22)
  assert.equal(taskOutcome(reviewing.running[0], project(returned)).label, '等待重新规划')
  const rejected = send('rejected', { outcome: 'stalled' })
  assert.equal(taskOutcome(rejected.history[0], project(returned)).label, '已反馈问题')
  const flash = proofActivityReplay({ read_warn: 3 })
  for (const id of [flash.warning - 3, flash.warning]) {
    const frame = project(flash.sample, id)
    const active = flow(flash.sample, frame).running[0]
    assert.equal(!!taskOutcome(active, frame).warning, id === flash.warning)
  }
}

{
  const timed = { ...run, jobs: [], events: [] }
  function emit(ms, kind, actor = {}, extra = {}) {
    const id = timed.events.length + 1
    timed.events.push({
      id,
      kind,
      agent: actor.role,
      data: { ...actor, ...extra },
      time: new Date(ms).toISOString(),
    })
    return id
  }
  const rows = (id = timed.events.length) => flow(timed, project(timed, id)).tasks
  const worker = { role: 'prover', task_id: 'prove:a', task: 'a', goal: 'a', job: 1 }
  const plan = { role: 'manager', task_id: 'plan:b', task: 'plan', goal: 'b' }
  const owner = { role: 'owner', task_id: 'owner:steering', task: 'steering' }
  const proofAt = (id) => rows(id).find((t) => t.key === worker.task_id)
  emit(0, 'start')
  emit(100, 'assigned', worker)
  emit(150, 'tool_call', worker, { tool: 'proof.read', duration_ms: 45, outcome: 'success' })
  emit(200, 'task_queued', worker)
  emit(300, 'task_ready', plan)
  const pending = emit(600, 'model_request', worker)
  emit(900, 'model_result', worker, { success: false, duration_ms: 289 })
  emit(905, 'model_retry', worker, { retry: 1, delay_ms: 5000 })
  emit(5910, 'task_queued', worker)
  emit(6010, 'model_request', worker)
  emit(6310, 'model_result', worker, { success: true, duration_ms: 290 })
  emit(6410, 'tool_call', worker, { tool: 'proof.edit', duration_ms: 80, outcome: 'success', ok: false })
  const stop = emit(6510, 'state', { state: 'blocked', detail: '等待用户确认' })
  const restart = emit(50000, 'start')
  emit(50100, 'tool_call', worker, { tool: 'file.read', duration_ms: 80, outcome: 'success' })
  emit(50200, 'tool_call', worker, { tool: 'file.search', duration_ms: 90, outcome: 'success' })
  emit(50300, 'delivered', worker)
  emit(50400, 'applying', worker)
  const submitted = emit(50600, 'tool_call', worker, {
    tool: 'proof.submit',
    duration_ms: 190,
    outcome: 'success',
  })
  emit(50700, 'accepted', worker)
  // Even late receipts must not reopen a completed task.
  emit(50800, 'tool_call', worker, { tool: 'proof.submit', duration_ms: 0, outcome: 'success' })
  assert.equal(proofAt(pending).events.at(-1).ms, undefined)
  assert.equal(proofAt(pending).events.at(-1).modelSuccess, undefined)
  assert.equal(proofAt(pending).elapsedMs, 500)
  assert.equal(proofAt(pending).timing, true)
  assert.equal(proofAt(pending + 2).timing, false)
  assert.equal(taskOutcome(proofAt(pending + 2), project(timed, pending + 2)).label, '等待重试')
  const wake = structuredClone(timed)
  wake.events[pending + 1].data.category = 'wake'
  const wakeFrame = project(wake, pending + 2)
  const retry = flow(wake, wakeFrame).tasks.find((t) => t.key === worker.task_id)
  assert.equal(taskOutcome(retry, wakeFrame).label, '唤醒后重试')
  assert.equal(retry.events.at(-1).label, '唤醒后重试')
  assert.equal(wakeFrame.occupied, 0)
  assert.deepEqual(proofAt(stop).halt, { state: 'blocked', detail: '等待用户确认', phase: 'processing' })
  assert.equal(rows(stop).find((t) => t.key === plan.task_id).halt.phase, 'ready')
  assert.equal(proofAt(stop).elapsedMs, 1400)
  assert.deepEqual(taskOutcome(proofAt(stop), project(timed, stop)), {
    label: '项目受阻',
    text: '等待用户确认 草稿已保存，试检未通过',
    refs: [],
  })
  assert.equal(proofAt(restart).halt, undefined)
  assert.equal(proofAt(restart).elapsedMs, 1400)
  assert.equal(proofAt(submitted).status, 'applying')
  const proof = proofAt()
  assert.equal(proof.status, 'accepted')
  assert.equal(timed.events[proof.end - 1].kind, 'accepted')
  assert.equal(proof.elapsedMs, 2100)
  assert.equal(proof.queueMs, 500)
  assert.deepEqual(
    proof.events.filter((e) => e.kind === 'model_request').map((e) => [e.ms, e.modelSuccess]),
    [
      [289, false],
      [290, true],
    ],
  )
  assert.deepEqual(
    proof.events.filter((e) => e.kind === 'task_queued').map((e) => e.ms),
    [400, 100],
  )
  assert.deepEqual(
    proof.events.filter((e) => e.kind === 'tool_call').map((e) => e.ms),
    [45, 80, 80, 90, 190, 0],
  )
  assert.match(proof.events.find((e) => e.data.tool === 'proof.edit').label, /已存草稿/)
  assert.equal(stepOutcome(proof.events.find((e) => e.data.tool === 'proof.edit')), '已保存，试检未通过')
  assert.equal(stepOutcome(proof.events.find((e) => e.kind === 'model_request')), '请求失败')
  assert.equal(proof.events.find((e) => e.kind === 'applying').ms, 300)
  assert.equal(timed.events[pending - 1].ms, undefined, 'Never mutate a replay source event')
  for (const ms of [60000, 90000]) {
    emit(ms, 'task_queued', owner)
    emit(ms + 100, 'model_request', owner)
    emit(ms + 500, 'model_result', owner, { success: true, duration_ms: 396 })
    emit(ms + 510, 'reply', owner, { text: String(ms) })
    emit(ms + 520, 'task_finished', owner, { status: 'completed' })
  }
  assert.deepEqual(
    rows()
      .filter((t) => t.key === owner.task_id)
      .map((t) => [t.elapsedMs, t.summary]),
    [
      [520, '60000'],
      [520, '90000'],
    ],
  )
  emit(91000, 'assigned', { ...worker, job: 2 })
  emit(91500, 'model_request', { ...worker, job: 2 })
  emit(91900, 'state', { state: 'completed' })
  assert.equal(proofAt().status, 'interrupted', 'No proof outcome follows from a project state alone')
  assert.equal(proofAt().events.at(-1).ms, undefined)

  // A sparse task prefix cannot certify elapsed wall time. Authoritative
  // response times still belong to the matched request in that prefix.
  const clipped = {
    ...timed,
    state: 'running',
    events_truncated: true,
    task_prefix: timed.events.slice(0, pending),
    events: timed.events.slice(pending, pending + 1),
  }
  const partial = flow(clipped, project(clipped)).tasks.find((t) => t.key === worker.task_id)
  assert.equal(partial.elapsedMs, null)
  assert.equal(partial.queueMs, undefined)
  assert.equal(partial.events.find((e) => e.kind === 'model_request').ms, 289)
}

// The queued tool and its later receipt are one step. A receipt alone is
// never proof evidence and cannot reopen a Manager in a clipped replay.
{
  const sample = {
    ...run,
    events: [],
    jobs: [],
    state: 'running',
    goals: { a: {} },
    goal: 'a',
    scope: { event_id: 1, items: [{ goal: 'a' }] },
  }
  const emit = (kind, data = {}) => {
    const id = sample.events.length + 1
    sample.events.push({
      id,
      kind,
      time: new Date(id * 1000).toISOString(),
      agent: 'manager:a',
      data: { role: 'manager', goal: 'a', task_id: 'plan:a', task: 'plan', ...data },
    })
  }
  const frame = () => project(sample)
  const rows = () => flow(sample, frame()).tasks
  emit('start')
  emit('state', { state: 'running' })
  emit('task_ready')
  emit('tool_call', { tool: 'reference.search', outcome: 'success' })
  emit('tool_call', { tool: 'reference.acquire', outcome: 'success' })
  emit('reference_requested')
  assert.equal(taskOutcome(rows()[0], frame()).label, '正在获取参考文献')
  emit('reference_result', { status: 'ready', detail: 'Public paper', duration_ms: 1323 })
  emit('task_finished', { status: 'completed' })
  const [plan] = rows()
  assert.equal(rows().length, 1)
  assert.deepEqual(
    plan.events.filter((e) => e.kind !== 'task_ready').map((e) => e.label),
    ['检索资料库', '参考文献 已入库'],
  )
  assert.equal(plan.events.at(-1).ms, 1323)
  assert.notEqual(frame().nodes.get('a').status, 'accepted')
  emit('reference_result', { status: 'ambiguous', detail: '多个版本', duration_ms: 34 })
  const [, notice] = rows()
  assert.equal(notice.role, 'system')
  assert.equal(notice.title, '参考文献 待确认')
  assert.equal(notice.elapsedMs, 34)
  assert.equal(notice.active, false)
}

// A project halt and an unsuccessful proof attempt need different outcomes.
{
  const sample = { ...run, events: [], jobs: [] }
  function send(kind, data = {}) {
    const id = sample.events.length + 1
    sample.events.push({ id, kind, data, time: new Date(id * 1000).toISOString(), agent: data.role })
  }
  const atEnd = () => {
    const f = project(sample, sample.events.length),
      b = flow(sample, f)
    return {
      row: (key) => b.tasks.find((t) => t.key === key),
      summary: (key) =>
        taskOutcome(
          b.tasks.find((t) => t.key === key),
          f,
        ),
    }
  }
  const plan = { role: 'manager', task_id: 'plan:a', task: 'plan', goal: 'a' }
  const worker = { role: 'prover', task_id: 'prove:b', goal: 'b', job: 2 }
  send('start')
  send('task_ready', plan)
  send('tool_call', { ...plan, tool: 'task.block', outcome: 'success', task: 'a', reason: '缺少边界假设' })
  send('task_finished', { ...plan, status: 'completed' })
  send('assigned', worker)
  send('tool_call', { ...worker, tool: 'proof.edit', outcome: 'success', ok: true, revision: 2 })
  send('task_queued', worker)
  send('state', { state: 'blocked', detail: '本轮已用完 200 次模型调用。可用 resume 继续' })
  const { row, summary } = atEnd()
  assert.equal(row('prove:b').queueMs, 1000)
  assert.deepEqual(summary('prove:b'), {
    label: '预算暂停',
    text: '本轮已用完 200 次模型调用 草稿 v2 已保存',
    compact: '草稿 v2 已保存',
    refs: [],
  })
  assert.deepEqual(summary('plan:a'), { label: '受阻', text: '缺少边界假设', refs: [] })
  const stop = sample.events.at(-1).data
  stop.detail = '无法读取有效的订阅剩余额度。请检查 Codex 登录或关闭订阅下限后继续。'
  assert.equal(atEnd().summary('prove:b').label, '额度读取失败')
  assert.doesNotMatch(atEnd().summary('prove:b').text, /检查 Codex 登录|关闭订阅/)
  stop.detail = '无法读取有效的订阅剩余额度（已尝试 3 次，查询超时）。已保留进度，恢复时将重新查询。'
  assert.equal(atEnd().summary('prove:b').text, '已尝试 3 次，查询超时 草稿 v2 已保存')
  const system = flow(sample, project(sample, sample.events.length)).history[0]
  assert.equal(system.title, '额度读取失败')
  assert.equal(system.summary, '已尝试 3 次，查询超时')
  send('start')
  send('tool_call', { ...worker, tool: 'task.propose', outcome: 'success' })
  send('delivered', { ...worker, detail: '条件核验超时' })
  send('rejected', { ...worker, detail: '条件核验超时' })
  assert.deepEqual(atEnd().summary('prove:b'), { label: '已反馈问题', text: '条件核验超时', refs: [] })
}

// Shared turns occupy one slot. Replaying a prefix must not inherit the later
// receipt of a sibling, even when one draft is sent back to its Manager.
export let batchReplay
{
  const sample = {
    ...run,
    owner: 'human',
    events: [],
    jobs: [],
    goals: { ...run.goals, b: { children: ['a'] } },
  }
  const a = { role: 'prover', task_id: 'prove:a', goal: 'a', job: 1 }
  const b = { role: 'prover', task_id: 'prove:b', goal: 'b', job: 2 }
  const send = (kind, data = {}) => {
    const id = sample.events.length + 1
    sample.events.push({ id, kind, data, time: new Date(id * 1000).toISOString(), agent: data.role })
    return id
  }
  send('start')
  send('assigned', a)
  send('assigned', b)
  send('task_preparing', { ...a, group: 'a' })
  const warmup = send('task_preparing', { ...b, group: 'a' })
  const prepared = flow(sample, project(sample, warmup))
  assert.deepEqual(
    prepared.running.map((t) => t.groupGoals),
    [['a', 'b']],
  )
  assert.equal(prepared.running[0].groupRoot, 'b')
  assert.equal(prepared.running[0].busy, false)
  send('proof_batch', { ...a, mode: 'solo', goals: ['a', 'b'] })
  const request = send('model_request', a)
  batchReplay = {
    ...sample,
    events: sample.events.slice(),
    event_count: request,
    state: 'running',
    max_agents: 4,
  }
  send('model_result', { ...a, success: true })
  const testing = send('batch_checking', a)
  send('batch_checked', { ...a, ok: false, failed: ['b'], duration_ms: 209 })
  send('delivered', { ...a, joint: 1, detail: '整组证明摘要' })
  send('rejected', { ...b, handoff: true, detail: '需要辅助定义' })
  const end = send('proof_handoff', { ...a, goals: ['b'], preserved: ['a'], to: 'hierarchical' })
  const live = project(sample, request),
    tasks = flow(sample, live)
  assert.equal(live.occupied, 1)
  assert.equal(live.nodes.get('b').status, 'proving')
  assert.deepEqual(
    tasks.running.map((t) => t.groupGoals),
    [['a', 'b']],
  )
  assert.equal(tasks.running[0].groupRoot, 'b')
  assert.equal(tasks.ready.length, 0)
  assert.equal(project(sample, testing).nodes.get('b').status, 'checking')
  const done = project(sample, end),
    archived = flow(sample, done)
  assert.equal(done.occupied, 0)
  assert.equal(done.nodes.get('b').status, 'pending')
  assert(!moments(sample).some((m) => m.label === '需要重试'))
  assert(moments(sample).some((m) => m.label === '整组直证'))
  assert(moments(sample).some((m) => m.label === '移交规划'))
  assert.deepEqual(
    archived.submitted.map((t) => t.goal),
    ['a'],
  )
  assert.equal(archived.submitted[0].events.find((e) => e.kind === 'batch_checked').ms, 209)
  assert.equal(
    taskOutcome(
      archived.history.find((t) => t.goal === 'b'),
      done,
    ).label,
    '已移交规划',
  )
  const accepted = send('accepted', { ...a, detail: '整组证明摘要' })
  const final = project(sample, accepted),
    receipt = flow(sample, final).history.find((t) => t.goal === 'a')
  assert.equal(taskOutcome(receipt, final).label, '已证明')
  assert.equal(taskOutcome(receipt, final).text, '')
  assert.equal(receipt.events.find((e) => e.kind === 'delivered').detail, '整组证明摘要')
}

// The publication gate runs once even when several Provers finish together.
export let verifyReplay
{
  const sample = {
    ...run,
    owner: 'human',
    state: 'running',
    events: [],
    jobs: [],
    max_agents: 4,
    goals: {
      main: { title: '加法恒等式', statement: '证明自然数加法恒等式。', children: ['a', 'b', 'c'] },
      a: { title: '加法交换律', statement: '证明加法交换律。' },
      b: { title: '加法结合律', statement: '证明加法结合律。' },
      c: { title: '加零不变', statement: '证明加零不变。' },
    },
  }
  const send = (kind, data = {}) => {
    const id = sample.events.length + 1
    sample.events.push({
      id,
      kind,
      data,
      time: new Date(id * 1000).toISOString(),
      agent: data.goal ? 'prover:' + data.goal : 'system:verifier',
    })
    return id
  }
  const batch = { call_id: 'abcd', goals: ['a', 'b', 'c', 'main'], reason: 'ready' }
  const items = batch.goals.map((goal, i) => ({
    goal,
    job: i + 1,
    revision: i + 1,
    role: 'prover',
    task_id: 'prove:' + goal,
  }))
  send('start')
  send('state', { state: 'running' })
  for (const item of items) {
    send('assigned', item)
    send('delivered', item)
    if (item.goal === 'main') send('conditional', { ...item, premises: ['a', 'b', 'c'] })
  }
  const start = send('checkpoint_started', batch)
  for (const item of items)
    send('applying', {
      ...item,
      checkpoint: batch.call_id,
      reason: batch.reason,
      joint: false,
      promoting: item.goal === 'main',
    })
  const checking = send('checkpoint_phase', { ...batch, phase: 'verify' })
  const active = project(sample, checking)
  const board = flow(sample, active)
  assert.equal(active.nodes.get('main').verdict, 'conditional')
  assert.equal(active.nodes.get('a').verdict, 'applying')
  assert.equal(board.running.length, 1)
  assert.equal(board.running[0].agent, 'system:verifier')
  assert.equal(taskOutcome(board.running[0], active).label, '构建与核验')
  assert.equal(active.done, 0)
  const waiting = { ...sample, resources: { lean: { waiting_tasks: ['prove:a'] } } }
  const waitingFrame = project(waiting)
  const ticket = flow(waiting, waitingFrame)
  assert.equal(ticket.leanQueue.length, 1)
  assert.equal(taskOutcome(ticket.leanQueue[0], waitingFrame).label, '等待核验资源')
  const failed = send('checkpoint_verified', {
    ...batch,
    outcome: 'failed',
    duration_ms: 1820,
    disposition: 'isolate',
  })
  const failure = project(sample, failed)
  const rejected = flow(sample, failure).history.find((t) => t.batch)
  assert.equal(rejected.elapsedMs, 1820)
  assert.equal(taskOutcome(rejected, failure).text, '分批复核')
  assert.equal(failure.done, 0)
  assert.match(rejected.events.at(-1).detail, /联合结果不判定单项/)
  send('applying', { ...items[0], checkpoint: 'retry' })
  send('checkpoint_verified', { call_id: 'retry', goals: ['a'], outcome: 'success' })
  send('applying', { ...items[1], revision: 3, checkpoint: 'updated' })
  send('integration_failed', { task: 'main', job_id: 4, revision: 4, checkpoint: batch.call_id })
  send('integrated', { task: 'c', job_id: 3, revision: 3 })
  const checks = flow(sample, project(sample)).history.find((t) => t.batch).rechecks
  assert.equal(checks.get('a').status, '已通过')
  assert.ok(checks.get('a').task)
  assert.equal(checks.get('b').status, '候选已更新')
  assert.equal(checks.get('b').task, undefined)
  assert.equal(checks.get('main').status, undefined)
  assert.equal(checks.get('c').status, '已写入')
  assert.equal(
    flow(sample, project(sample, failed))
      .history.find((t) => t.batch)
      .rechecks.get('a').status,
    undefined,
  )
  sample.events.splice(failed)
  sample.events.pop()
  const limited = send('checkpoint_verified', {
    ...batch,
    outcome: 'failed',
    duration_ms: 1600,
    disposition: 'isolate',
    error_type: 'VerificationLimit',
  })
  const resourceLimit = project(sample, limited)
  assert.equal(taskOutcome(flow(sample, resourceLimit).history[0], resourceLimit).label, '核验资源受限')
  sample.events.pop()
  const interrupted = send('checkpoint_verified', {
    ...batch,
    outcome: 'failed',
    duration_ms: 1540,
    disposition: 'preserve',
    error_type: null,
  })
  const paused = project(sample, interrupted)
  assert.equal(taskOutcome(flow(sample, paused).history[0], paused).label, '核验中断')
  for (const item of items) send('accepted', { ...item, detail: '从已完成的 Lean 交接恢复' })
  const recovered = project(sample, sample.events.length)
  assert.equal(recovered.done, items.length)
  assert.equal(flow(sample, recovered).history[0].role, 'prover')
  sample.events.splice(interrupted - 1)
  send('checkpoint_phase', { ...batch, phase: 'publish' })
  const receipt = send('checkpoint_verified', {
    ...batch,
    duration_ms: 3000,
    snapshot_ms: 350,
    detached_ms: 2180,
    writer_wait_ms: 250,
    publish_ms: 220,
    outcome: 'success',
    disposition: 'published',
  })
  for (const item of items) send('accepted', item)
  const end = send('state', { state: 'completed' })
  const final = project(sample, end)
  assert.equal(final.done, 4)
  const success = flow(sample, final).history.filter((t) => t.batch)
  for (let cut = start; cut < end; cut++) {
    const prefix = flow(sample, project(sample, cut))
    assert.equal(prefix.running.length, cut < receipt ? 1 : 0)
    assert.equal(prefix.waiting.length + prefix.submitted.length, 0)
    if (cut >= receipt) assert.equal(prefix.history[0].id, success[0].id)
  }
  assert.equal(success.length, 1)
  assert.equal(success[0].elapsedMs, 3000)
  assert.equal(success[0].id, board.running[0].id)
  assert.deepEqual(
    success[0].events.slice(0, 3).map((e) => e.ms),
    [350, 2180, 220],
  )
  verifyReplay = { ...sample, state: 'completed', event_count: end }
}

// Diagnostic decisions use a slot, and never count as a verified proof.
export let doctorReplay
{
  const sample = { ...run, goal: 'a', state: 'running', owner: 'human', events: [], jobs: [] }
  const send = (kind, extra = {}) => {
    const id = sample.events.length + 1
    const data = { task_id: 'diagnose:a', task: 'diagnose', role: 'doctor', goal: 'a', ...extra }
    sample.events.push({ id, kind, data, time: new Date(id * 1000).toISOString(), agent: data.role + ':a' })
    return id
  }
  send('start')
  send('rejected', { task_id: 'prove:a', role: 'prover', task: 'a', job: 1 })
  send('doctor_requested')
  const queued = send('task_queued')
  const busy = send('model_request')
  send('model_result', { success: true, duration_ms: 450 })
  const decided = send('doctor_decision', { decision: 'defer', detail: '先完成未决依赖' })
  send('task_finished', { status: 'completed' })
  doctorReplay = {
    ...sample,
    events: sample.events.slice(),
    event_count: sample.events.length,
    max_agents: 4,
  }
  const again = send('doctor_requested')
  const frame = (id) => project(sample, id),
    view = (id) => flow(sample, frame(id))
  assert.equal(view(queued).queue[0].role, 'doctor')
  assert.equal(frame(busy).occupied, 1)
  const task = view(busy).running[0]
  assert.equal(task.goal, 'a')
  assert.equal(task.busy, true)
  assert.equal(taskOutcome(task, frame(busy)).label, '诊断中')
  assert.equal(frame(decided).occupied, 0)
  assert.equal(view(decided).running.length, 0)
  const result = taskOutcome(view(decided).history[0], frame(decided))
  assert.equal(result.label, '建议暂缓合成')
  assert.equal(result.text, '先完成未决依赖')
  assert.equal(frame(decided).nodes.get('a').status, 'rejected')
  assert.equal(view(again).tasks.filter((t) => t.role === 'doctor').length, 2)
  assert(moments(sample).some((m) => m.id === decided && m.label === '诊断结果'))
}

// Recovery can repair a reply, but only a successful verifier can accept a claim.
{
  const sample = { ...run, jobs: [], events: [], goals: { main: { children: ['a', 'b'] }, a: {}, b: {} } }
  const a = { role: 'prover', task_id: 'prove:a', goal: 'a', job: 1 }
  const b = { role: 'prover', task_id: 'prove:b', goal: 'b', job: 2 }
  const emit = (kind, data = {}) => {
    const id = sample.events.length + 1
    sample.events.push({ id, kind, data, agent: data.role, time: new Date(id * 1000).toISOString() })
    return id
  }
  const frame = (id) => project(sample, id)
  const view = (id) => flow(sample, frame(id))
  const proof = (id) => view(id).tasks.find((t) => t.goal === 'a' && t.role === 'prover')
  const outcome = (id) => taskOutcome(proof(id), frame(id))
  emit('start')
  emit('assigned', a)
  emit('assigned', b)
  emit('proof_batch', { ...a, goals: ['a', 'b'] })
  emit('model_request', a)
  for (const repair of ['correct', 'rebuild']) {
    emit('model_result', { ...a, success: false })
    emit('model_retry', { ...a, category: 'invalid_output', repair })
    emit('task_queued', a)
    const request = emit('model_request', a)
    assert.equal(outcome(request).label, repair === 'correct' ? '修正响应格式' : '重建会话')
    assert.equal(stepOutcome(proof(request).events.findLast((e) => e.modelSuccess === false)), '响应格式异常')
    assert.equal(frame(request).occupied, 1)
  }
  const received = emit('model_result', { ...a, success: true })
  assert.equal(stepOutcome(proof(received).events.at(-1)), '会话已恢复')
  assert.equal(frame(received).nodes.get('a').status, 'processing')
  emit('model_request', a)
  emit('model_result', { ...a, success: false })
  const deferred = emit('task_deferred', { ...a, category: 'invalid_output' })
  assert.equal(frame(deferred).occupied, 0)
  assert.equal(frame(deferred).inFlight.length, 0)
  assert.equal(view(deferred).running.length, 0)
  emit('proof_handoff', { ...a, reason: 'invalid_output', goals: ['a', 'b'], to: 'hierarchical' })
  const split = emit('model_recovery', { ...a, stage: 'split', goals: ['a', 'b'] })
  assert.equal(outcome(split).label, '拆分证明组')
  assert.deepEqual(outcome(split).refs, ['a', 'b'])
  assert.equal(frame(split).nodes.get('b').status, 'paused')
  assert(!moments(sample).some((m) => m.label === '移交规划'))
  emit('task_preparing', b)
  const single = emit('model_request', b)
  assert.deepEqual(
    view(single).running.map((t) => t.goal),
    ['b'],
  )
  emit('model_recovery', { ...a, stage: 'doctor' })
  const doctor = { role: 'doctor', task_id: 'diagnose:a', goal: 'a' }
  emit('doctor_requested', doctor)
  const diagnosed = emit('doctor_decision', { ...doctor, decision: 'retry_format' })
  assert.equal(taskOutcome(view(diagnosed).history[0], frame(diagnosed)).label, '建议修正响应格式')
  const pause = emit('model_recovery', { ...a, stage: 'pause', detail: '回复格式异常' })
  const stopped = emit('state', { state: 'paused', detail: '进度已保留' })
  assert.equal(outcome(pause).label, '等待恢复')
  assert.equal(frame(stopped).refuted, 0)
  assert.equal(frame(stopped).nodes.get('a').status, 'paused')
  emit('start')
  const resumed = emit('task_preparing', a)
  assert.equal(proof(resumed).active, true)
  const limited = emit('model_service_paused', { category: 'usage_limit' })
  assert.ok(view(limited).tasks.some((t) => t.title === '模型服务额度受限' && t.status === 'paused'))
}

// Speculative work borrows a second slot. It must never replace the main
// Prover or imply that the Manager is replanning a current claim.
export let alternativeReplay
{
  const sample = { ...run, owner: 'human', events: [], jobs: [] }
  const p = { role: 'prover', task_id: 'prove:a', goal: 'a', task: 'a', job: 1 }
  const alt = { role: 'manager', task_id: 'alternative:a', task: 'plan' }
  const send = (kind, data = {}) => {
    const id = sample.events.length + 1
    sample.events.push({ id, kind, data, time: new Date(id * 1000).toISOString(), agent: data.role + ':a' })
    return id
  }
  send('start')
  send('assigned', p)
  send('model_request', p)
  const ticket = send('task_queued', { ...alt, goal: 'a' })
  const admitted = send('model_request', { ...alt, alternative_job: 1 })
  alternativeReplay = {
    ...sample,
    events: sample.events.slice(),
    state: 'running',
    event_count: admitted,
    max_agents: 4,
  }
  send('model_result', { ...alt, success: true, duration_ms: 553 })
  const available = send('alternative_ready', { ...alt, goal: 'a', job: 1 })
  send('model_result', { ...p, success: true })
  send('alternative_checked', { ...p, ok: true })
  const selected = send('delivered', { ...p, proposed_by: 'manager:a' })
  send('task_queued', { ...alt, goal: 'a' })
  const refused = send('alternative_skipped', { ...alt, goal: 'a', job: 2, reason: '没有空闲模型席位' })
  const direct = send('delivered', { ...p, source: 'declare_proof', proposed_by: 'manager:a' })
  const frame = (id) => project(sample, id),
    view = (id) => flow(sample, frame(id))
  const other = (id) => view(id).tasks.find((t) => t.alternativeJob === 1)
  const main = (id) => view(id).tasks.find((t) => t.key === 'prove:a')
  assert.equal(view(ticket).queue.length, 0)
  assert.equal(frame(admitted).occupied, 2)
  assert.equal(frame(admitted).nodes.get('a').status, 'proving')
  assert.deepEqual(
    view(admitted).running.map((t) => t.busy),
    [true, true],
  )
  assert.equal(other(admitted).title, '备选证明')
  assert.equal(other(admitted).goal, 'a')
  assert.equal(main(admitted).status, 'proving')
  assert.equal(frame(available).occupied, 1)
  assert.equal(view(available).running.length, 1)
  assert.equal(other(available).events[0].ms, 553)
  assert.equal(taskOutcome(other(available), frame(available)).label, '候选就绪')
  assert.equal(taskOutcome(other(selected), frame(selected)).label, '已选用')
  assert.equal(frame(selected).nodes.get('a').status, 'delivered')
  assert.equal(main(selected).events.at(-1).label, '已提交备选证明')
  assert.equal(view(refused).queue.length, 0)
  assert.equal(view(refused).tasks.filter((t) => t.alternativeJob).length, 1)
  assert.equal(main(direct).events.at(-1).label, '已交回候选')
  assert(moments(sample).some((m) => m.id === admitted && m.label === '备选证明'))
}

// REV-27/28/36. Legacy journals could show a failed queue ticket and hide two
// of the three reads. A status check is never an assignment receipt.
{
  const events = []
  const emit = (kind, data = {}) =>
    events.push({ id: events.length + 1, time: '2026-01-02T03:04:05Z', agent: 'owner', kind, data })
  const input = { role: 'owner', task: 'intake', task_id: 'owner:intake' }
  const sample = { ...run, state: 'running', goals: { main: {} }, jobs: [], events }
  const read = () => {
    const frame = project(sample)
    const task = flow(sample, frame).tasks.findLast((t) => t.key === input.task_id)
    return { task, ...taskOutcome(task, frame) }
  }
  emit('start')
  emit('state', { state: 'running' })
  const lookup = (tool) => {
    emit('task_queued', input)
    emit('model_request', input)
    emit('model_result', { ...input, success: true })
    emit('tool_call', { ...input, tool, outcome: 'success' })
  }
  for (const tool of ['plan.next', 'delivery.show', 'verify.status']) lookup(tool)
  assert.equal(read().warning, true)
  assert.equal(read().task.queries.total, 3)
  assert.deepEqual([...read().task.queries.counts.values()], [1, 1, 1])
  lookup('source.read')
  assert.equal(read().warning, undefined)
  lookup('log.query')
  emit('intake_stalled', { ...input, count: 3, reason: '尚未交接，等待重新提交' })
  assert.match(read().text, /重新提交/)
  emit('commission', { ...input, instruction: '已确认' })
  emit('task_finished', { ...input, status: 'completed' })
  assert.equal(read().warning, undefined)
  assert.equal(read().label, '已确认')
  events.length = 2
  for (let i = 0; i < 143; i++) lookup(i < 5 ? 'plan.next' : i < 77 ? 'verify.status' : 'delivery.show')
  emit('task_queued', input)
  emit('task_finished', { ...input, status: 'failed' })
  emit('state', { state: 'blocked', detail: '本轮已用完 150 次模型调用。' })
  sample.state = 'blocked'
  assert.match(read().text, /143/)
  assert.match(read().label, /尚未交给 Manager/)
  assert.deepEqual([...read().task.queries.counts.values()], [5, 72, 66])
}

// Budget receipts only explain a legacy failure at the same admission boundary.
for (const mode of ['legacy', 'current', 'failed', 'explicit', 'gap', 'nested', 'unrelated']) {
  const events = []
  const emit = (kind, data = {}) =>
    events.push({ id: events.length + 1, time: '2026-01-02T03:04:05Z', agent: 'manager:root', kind, data })
  const manager = { role: 'manager', task: 'plan', task_id: 'plan:root', goal: 'root' }
  const detail = '本轮已用完 4 次模型调用。可用 resume --extra-turns N 追加'
  emit('start')
  const nested = mode === 'nested' || mode === 'unrelated'
  if (nested) {
    emit('task_preparing', manager)
    const doctor = { task_id: 'diagnose:root', role: 'doctor', goal: mode === 'nested' ? 'root' : 'other' }
    emit('task_queued', doctor)
    emit('task_finished', { ...doctor, status: 'failed' })
  } else emit('task_queued', manager)
  if (mode === 'failed') {
    emit('model_request', manager)
    emit('model_result', { ...manager, success: false })
  }
  emit('task_finished', {
    ...manager,
    status: mode === 'current' ? 'paused' : 'failed',
    reason: mode === 'current' ? detail : mode === 'explicit' ? 'offline' : undefined,
  })
  if (mode === 'gap') emit('checkpoint')
  if (mode !== 'current') emit('budget_exhausted', { reason: detail })
  emit('state', { state: 'blocked', detail })
  const sample = { ...run, state: 'blocked', detail, goals: { root: {} }, jobs: [], events }
  const frame = project(sample)
  const task = flow(sample, frame).tasks.find((t) => t.key === manager.task_id)
  if (nested) {
    const doctor = flow(sample, frame).tasks.find((t) => t.role === 'doctor')
    assert.equal(doctor.status, mode === 'nested' ? 'paused' : 'failed')
  }
  if (mode === 'legacy' || mode === 'current' || mode === 'nested') {
    assert.equal(task.status, 'paused')
    assert.equal(taskOutcome(task, frame).label, '预算暂停')
    assert.equal(taskOutcome(task, frame).text, '本轮已用完 4 次模型调用')
  } else assert.equal(task.status, 'failed')
}

// Direct SDK verification can end at a completed state without a "verified" event.
{
  const events = [
    { id: 1, kind: 'tool_started', data: { tool: 'verify.run', call_id: 'verify-1' } },
    { id: 2, kind: 'tool_call', data: { tool: 'verify.run', call_id: 'verify-1', outcome: 'success' } },
    { id: 3, kind: 'state', data: { state: 'completed' } },
  ].map((e) => ({ ...e, agent: 'system:verifier', time: '2026-12-26T10:00:00Z' }))
  const direct = { ...run, events, jobs: [] }
  const check = (cut) => flow(direct, project(direct, cut)).tasks[0]
  assert.notEqual(check(2).status, 'accepted')
  assert.equal(check(3).status, 'accepted')
  events[1].data.call_id = 'other'
  assert.equal(check(3).status, 'incomplete')
  events.splice(1, 1)
  assert.equal(check(3).status, 'incomplete')
}

// A tool error can happen after persistence. Never infer a replacement or
// recovery from the requested revision, an old trial or an earlier attempt.
{
  const { sample, write } = proofActivityReplay()
  sample.events.length = write
  const actor = sample.events.at(-1).data
  const emit = (kind, extra = {}) => {
    const id = sample.events.length + 1
    return sample.events.push({
      id,
      kind,
      agent: 'prover:a',
      data: { ...actor, ...extra },
      time: new Date(id * 1000).toISOString(),
    })
  }
  const view = (id) => {
    const frame = project(sample, id)
    const task = flow(sample, frame).tasks.find((t) => t.key === 'prove:a')
    return { task, result: taskOutcome(task, frame), step: task.events.at(-1) }
  }
  const edit = { tool: 'proof.edit' }
  emit('model_result', { success: true })
  emit('tool_call', { ...edit, revision: 4, outcome: 'success', ok: true })
  emit('tool_started', edit)
  const missing = emit('state', { state: 'paused' })
  assert.match(view(missing).result.text, /保存与试检结果待确认/)
  sample.events.pop()
  const failed = emit('tool_call', { ...edit, outcome: 'failed', error_type: 'DraftChanged', revision: 5 })
  const stopped = emit('state', { state: 'paused' })
  const { task, step } = view(failed)
  assert.equal(stepOutcome(step), '保存与试检结果待确认')
  assert.doesNotMatch(step.label, /保存失败|已存|未通过/)
  assert.equal(task.work.revision, 4)
  assert.equal(task.work.progress, undefined)
  assert.doesNotMatch(view(failed).result.label, /试检通过/)
  assert.equal(view(stopped).result.text, '保存与试检结果待确认')
  sample.events.pop()
  emit('tool_started', { tool: 'proof.submit' })
  assert.equal(view(emit('state', { state: 'paused' })).result.text, '提交结果待确认')
  sample.events.pop()
  const submitted = emit('delivered')
  assert.equal(view(submitted).result.label, '候选已提交')
  emit('applying')
  const call = emit('tool_call', { tool: 'proof.submit', outcome: 'failed' })
  assert.equal(stepOutcome(view(call).step), '提交结果待确认')
  const rejected = emit('rejected', { detail: '未满足要求' })
  assert.equal(view(rejected).result.label, '候选被拒')
  assert.equal(view(rejected).result.text, '未满足要求')
  assert.equal(view(rejected).step.label, '候选被拒')
  const late = view(emit('tool_call', { tool: 'proof.submit', outcome: 'failed' }))
  assert.equal(late.result.label, '候选被拒')
  assert.equal(stepOutcome(late.step), '调用异常')
  const next = emit('assigned', { job: 2 })
  assert.equal(view(next).task.work, undefined)
  assert.equal(view(failed).task.work.revision, 4)
  for (const data of [{}, { outcome: 'failed' }, { outcome: 'other' }]) {
    assert.equal(stepOutcome({ kind: 'tool_call', data: { ...edit, ...data } }), '保存结果待确认')
  }
  assert.equal(stepOutcome({ kind: 'tool_call', data: { ...edit, outcome: 'denied' } }), '未获准保存')
  assert.equal(stepOutcome({ kind: 'tool_call', data: { ...edit, outcome: 'success' } }), '已保存')
  assert.equal(
    stepOutcome({ kind: 'tool_call', data: { ...edit, outcome: 'success', ok: true } }),
    '已保存，试检通过',
  )
  assert.equal(
    stepOutcome({ kind: 'tool_call', data: { tool: 'proof.submit', outcome: 'success' } }),
    '已提交',
  )
}
