// Exercise the same projection as the browser, with no dependency on a local run.
import assert from 'node:assert/strict'
import { flow } from '../tenon_panel/web/flow.js'
import {
  project,
  moments,
  layout,
  leanBlock,
  runElapsed,
  proofIndex,
  relationScope,
} from '../tenon_panel/web/model.js'

const events = []
function add(kind, data = {}, agent = null) {
  const id = events.length + 1
  events.push({ id, kind, data, agent, time: '2026-01-01T01:02:03.000Z' })
  return id
}
const start = add('prepared')
add('start')
add('state', { state: 'running' })
const intake = add('model_request', { task: 'intake' }, 'owner')
const commission = add('commission', {}, 'owner')
const planning = add('model_request', { task: 'plan' }, 'director')
const first = add('tool_call', { tool: 'plan.split', outcome: 'success', task: 'root', children: ['a'] })
const extend = add('tool_call', { tool: 'plan.split', outcome: 'success', task: 'root', children: ['b'] })
const declared = add('declare', { goal: 'a' })
add('assigned', { goal: 'a', job: 21 }, 'worker-1')
const build = add('tenon', { text: 'lake build Example' })
const busy = add('model_request', { task: 'a', role: 'prover' }, 'worker-1')
add('assigned', { goal: 'b', job: 22 }, 'worker-2')
const parallel = add('model_request', { task: 'b', role: 'prover' }, 'worker-2')
const drain = add('control', { request: 'drain' })
add('delivered', { goal: 'a', job: 21 }, 'worker-1')
const applying = add('applying', { goal: 'a', job: 21 }, 'worker-1')
const accepted = add('accepted', { goal: 'a', job: 21 }, 'worker-1')
const paused = add('state', { state: 'paused' })
add('start')
add('state', { state: 'running' })
add('accepted', { goal: 'b', job: 22 }, 'worker-2')
const rootDecl = add('declare', { goal: 'root' })
add('assigned', { goal: 'root', job: 23 }, 'director')
const returned = add('accepted', { goal: 'root', job: 23 }, 'director')
const check = add('acceptance_started')
const verified = add('verified')
const delivery = add('model_request', { task: 'delivery' }, 'owner')
const note = add('delivery_note', { text: 'Final note' }, 'owner')
const end = add('state', { state: 'completed' })
const run = {
  state: 'completed',
  owner: 'llm',
  events,
  goal: 'root',
  progress: {},
  jobs: [],
  agents: [],
  decisions: [],
  goals: {
    root: {
      statement: 'natural goal',
      declared_event: rootDecl,
      header: 'root header',
      children: ['a', 'b'],
      proof: 'main#root',
    },
    a: { statement: 'a', declared_event: declared, header: 'a header', proof: 'main#a' },
    b: { statement: 'b', proof: 'main#b' },
  },
  scope: { event_id: commission, items: [{ goal: 'root', statement: 'natural goal' }] },
  delivery: { accepted: true, items: [{ goal: 'root', status: 'proved' }], note: 'Final note' },
}
const at = (id) => project(run, id)
{
  const saved = { ...run, state: 'paused', delivery: null, events: events.slice(0, start) }
  assert.equal(project(saved).state, 'prepared')
  assert.equal(project({ ...saved, revision: 3, revision_requests_start: 2963 }).state, 'paused')
  assert.equal(project({ ...saved, can_edit: false }).state, 'paused')
  assert.equal(project({ ...saved, budget_paused: true }).state, 'paused')
}
{
  const trace = events.slice(0, declared)
  const next = (kind, data) => trace.push({ kind, data, id: trace.length + 1, time: events[0].time })
  const view = () => project({ ...run, state: 'running', events: trace, delivery: null }).nodes.get('b')
  next('assigned', { goal: 'a', job: 3 })
  next('dispatch_wait', { goal: 'b', owner: 'a', pending_job: 3 })
  assert.equal(view().handoff, 'a')
  next('accepted', { goal: 'a', job: 3 })
  assert.equal(view().handoff, undefined)
  next('assigned', { goal: 'a', job: 4 })
  assert.equal(view().handoff, undefined)
  for (const status of ['waiting', 'released']) {
    next('dispatch_wait', {
      goal: 'b',
      task_id: 'prove:b',
      job: 5,
      status,
      conflict: 'decl',
      owner: 'a',
      pending_job: 4,
    })
    assert.equal(view().handoff, undefined)
  }
}
{
  // Initial preparation, the two seconds until resume, and later chat
  // contribute no active time. Parallel work counts only once.
  const origin = Date.parse('2026-01-01T23:59:59Z')
  const stamp = (s) => new Date(origin + s * 1000).toISOString()
  const history = events.map((e) => ({ ...e, time: stamp(e.id - 3) }))
  history[0].time = stamp(-1000)
  history.at(-1).time = stamp(90061)
  const frame = (count, state) => project({ ...run, state, events: history.slice(0, count) })
  assert.equal(runElapsed(frame(1, 'paused')), '00:00:00')
  assert.equal(runElapsed(frame(parallel, 'running'), origin + 3599999), '00:59:59')
  assert.equal(runElapsed(frame(parallel, 'running'), origin + 3600000), '01:00:00')
  assert.equal(runElapsed(frame(paused, 'paused')), '00:00:16')
  assert.equal(runElapsed(frame(returned, 'running'), origin + 360001000), '99:59:59')
  assert.equal(runElapsed(frame(returned, 'running'), origin + 360002000), '100:00:00')
  assert.equal(runElapsed(project({ ...run, events: history }, commission)), '00:00:02')
  const chat = { kind: 'chat_request', id: end + 1, time: stamp(100000), data: {} }
  assert.equal(runElapsed(project({ ...run, events: [...history, chat] })), '25:00:59')
  const clipped = { ...run, events_truncated: true, started_at: stamp(0), events: history.slice(paused) }
  assert.equal(runElapsed(project(clipped)), '--:--:--')
  assert.equal(runElapsed(project({ ...clipped, run_clock: { ms: 90059000, since: null } })), '25:00:59')
  const resumed = {
    ...clipped,
    state: 'running',
    run_clock: { ms: 16000, since: stamp(18) },
    events: history.slice(paused, returned),
  }
  assert.equal(runElapsed(project(resumed), origin + 25000), '00:00:23')
  const final = { ...run, events: history, run_clock: { ms: 90059000, since: null } }
  assert.equal(runElapsed(project(final, paused + 1)), '00:00:16')
  assert.equal(runElapsed(project(final, paused + 3)), '00:00:17')
  const blocked = history.slice(0, paused)
  blocked[paused - 1] = { ...blocked.at(-1), data: { state: 'blocked' } }
  assert.equal(
    runElapsed(project({ ...run, events: blocked, state: 'blocked' }), origin + 999000),
    '00:00:16',
  )
  assert.equal(
    runElapsed(project({ ...run, events: history.slice(0, paused - 1), state: 'interrupted' })),
    '--:--:--',
  )
  assert.equal(runElapsed(project({ ...run, events: history.filter((e) => e.id !== paused) })), '--:--:--')
}
assert.deepEqual(at(start).pages, ['source'])
assert.equal(at(intake).nodes.size, 0)
assert.equal(at(commission).stage, 'goals')
assert.equal(at(commission).nodes.get('root').header, null)
assert.equal(at(commission).nodes.get('root').type, 'Claim')
assert.equal(at(commission).nodes.get('root').leanBlock, null)
assert.equal(at(rootDecl).nodes.get('root').leanBlock.code, 'root header')
const weak = leanBlock('definition', { name: 'X.Weak', code: 'def Weak := True' })
assert.equal(weak.type, 'LeanBlock')
assert.equal(weak.kind, 'definition')
assert.equal(weak.status, undefined)
assert.equal(at(planning).nodes.size, 1)
assert.equal(at(first).stage, 'tree')
assert.equal(at(first).nodes.size, 2)
assert.equal(at(extend).nodes.size, 3)
assert.equal(at(extend).nodes.get('a').header, null)
assert.equal(at(declared).nodes.get('a').header, 'a header')
assert.equal(at(build).nodes.get('a').status, 'building')
assert.equal(at(busy).nodes.get('a').status, 'proving')
assert.equal(at(parallel).inFlight.length, 2)
assert.equal(at(drain).state, 'pausing')
assert.equal(at(applying).nodes.get('a').status, 'applying')
assert.equal(at(applying).done, 0)
assert.equal(at(accepted).done, 1)
const unnumbered = events.map((e) => ({ ...e, data: { ...e.data, job: undefined } }))
assert.equal(project({ ...run, events: unnumbered }, accepted).done, 0)
assert.equal(at(paused).inFlight.length, 0)
assert.equal(at(paused).nodes.get('b').status, 'paused')
assert.equal(at(returned).done, 3)
assert.equal(at(returned).stage, 'tree')
assert.equal(at(check).verify, true)
assert.equal(at(verified).certified, true)
assert.equal(at(verified).note, '')
assert.equal(at(delivery).delivering, true)
assert.equal(at(note).note, 'Final note')
assert.equal(at(end).stage, 'result')
assert.equal(project(run).stage, 'result')
assert.equal(moments(run)[0].label, '提交委托')
assert.equal(moments(run).at(-1).id, end)
assert.deepEqual(moments({ ...run, events_truncated: true }), [])
{
  const trace = events.slice()
  const record = (data, time = '2026-01-01T01:02:05.522Z', kind = 'declare') =>
    trace.push({ id: trace.length + 1, agent: 'system:recovery', time, kind, data })
  const recovery = { workspace: 'main', recovered: true }
  for (let i = 0; i < 509; i++)
    record({ ...recovery, goal: 'g' + i }, `2026-01-01T01:02:05.${522 + Math.floor(i / 128)}Z`)
  const repaired = { ...run, events: trace }
  const marks = moments(repaired)
  assert.equal(marks.length, moments(run).length + 1)
  assert.equal(marks.at(-1).id, end + 509)
  assert.match(marks.at(-1).label, /509/)
  assert.equal(project(repaired, end + 42).events.at(-1).data.goal, 'g41')
  for (const count of [42, 509]) {
    const batch = flow(repaired, project(repaired, end + count)).history[0]
    assert.equal(batch.role, 'system')
    assert.equal(batch.goal, null)
    assert.equal(batch.events.length, count)
    assert.equal(batch.events.at(-1).detail, 'g' + (count - 1))
    assert.ok(batch.title.includes(String(count)))
  }
  // A different batch, workspace, second, intervening event, or a genuine
  // registration still has its own timestamp and independently seekable step.
  const separate = [
    record({ ...recovery, workspace: 'other' }),
    record({ ...recovery, workspace: 'other', batch: 'B' }),
    record(recovery, '2026-01-01T01:02:06.000Z'),
  ]
  record({}, '2026-01-01T01:02:06.001Z', 'repair')
  separate.push(record(recovery, '2026-01-01T01:02:06.002Z'), record({ goal: 'a' }), record({ goal: 'b' }))
  assert.deepEqual(
    moments(repaired)
      .slice(marks.length)
      .map((m) => m.id),
    separate,
  )
}
const map = layout(at(parallel))
assert.equal(map.links.length, 2)
assert.equal(map.coords.get('b').y, map.coords.get('a').y)
assert.ok(map.coords.get('b').y > map.coords.get('root').y)
assert.ok(layout(at(parallel), true).width <= 360)
const common = {
  ...run,
  goals: {
    ...run.goals,
    a: { children: ['shared'] },
    b: { children: ['shared'] },
    shared: { statement: 'shared' },
  },
}
const dag = layout(project(common))
assert.equal(dag.coords.size, 4)
assert.equal(dag.links.length, 4)
assert.equal(dag.coords.get('shared').shared, true)
assert.equal(dag.coords.get('shared').level, 2)

// Two current branches cite the same earlier proof. Preserve actual hops,
// current task totals and the evidence boundary when the journal is replayed.
const prior = (key) => ({
  kind: 'lemma',
  statement: key,
  proof: 'main#' + key,
  workspace: 'main',
  decl: 'Main.' + key,
  file: 'Main.lean',
  header: 'theorem Main.' + key + ' : True',
  version: 1,
  verified: true,
})
const revised = {
  ...run,
  revision: 2,
  proof_dependencies: {
    nodes: { helper: prior('helper'), base: { ...prior('base'), goal: 'earlierBase' } },
    edges: { root: ['a'], a: ['helper'], b: ['helper'], helper: ['base'] },
  },
}
{
  const frame = project(revised)
  const index = proofIndex(frame)
  assert.deepEqual(index.roots, ['root'])
  assert.deepEqual(index.distribution, {
    ...proofIndex(project(run)).distribution,
    total: 5,
    accepted: 5,
    reused: 2,
  })
  assert.equal(relationScope(frame, index, 'a').view(1).index.distribution, index.distribution)
  assert.equal(frame.done, 3)
  assert.equal(frame.tasks.length, 3)
  assert.equal(frame.nodes.get('helper').reused, true)
  assert.equal(frame.nodes.get('helper').status, 'accepted')
  assert.deepEqual(index.children.get('root'), ['a', 'b'])
  assert.deepEqual(index.parents.get('helper'), ['a', 'b'])
  assert.deepEqual(index.path('base'), ['root', 'a', 'helper', 'base'])
  assert.deepEqual(index.upstream('base'), ['helper', 'a', 'b', 'root'])
  assert.equal(layout(frame).links.length, 5)
  assert.equal(relationScope(frame, index, 'root').view(2, 0).frame.nodes.has('base'), false)
  assert.equal(relationScope(frame, index, 'base').view(0, Infinity).frame.nodes.size, 5)
  assert.deepEqual(run.goals.root.children, ['a', 'b'])
  assert.equal(run.goals.a.children, undefined)
  assert.equal(project(revised, check).nodes.has('helper'), false)
  assert.equal(project(revised, verified).nodes.has('helper'), false)
  assert.equal(project(revised, end).nodes.has('helper'), false)
  assert.equal(project(revised, end).referenceScope, 'history')
  assert.equal(project(revised).nodes.has('helper'), true)
  assert.equal(project({ ...revised, integrity: 'changed' }).nodes.has('helper'), false)
  const { edges, nodes } = revised.proof_dependencies
  const aliases = {
    ...nodes,
    alias: { ...prior('base'), file: 'Other.lean' },
    distinct: { ...prior('base'), workspace: 'other' },
    ignored: { ...prior('type'), kind: 'definition' },
    retired: { ...prior('old'), archived: true },
  }
  const more = { ...edges, base: ['alias', 'distinct', 'ignored', 'retired'] }
  const extra = project({ ...revised, proof_dependencies: { nodes: aliases, edges: more } })
  assert.equal(proofIndex(extra).distribution.total, 6)
  assert.equal(proofIndex(extra).distribution.reused, 3)
  const same = project({
    ...revised,
    goals: { ...run.goals, a: { ...run.goals.a, workspace: 'main', decl: 'Main.base' } },
  })
  assert.equal(proofIndex(same).distribution.reused, 1)
  assert.equal(proofIndex(same).distribution.total, 4)
  const pending = { ...nodes, helper: { ...nodes.helper, verified: false } }
  const incomplete = project({ ...revised, proof_dependencies: { edges, nodes: pending } })
  assert.equal(incomplete.nodes.has('helper'), false)
  assert.equal(incomplete.nodes.has('base'), false)
}

const mixed = {
  ...run,
  state: 'blocked',
  delivery: { all_answered: true, items: [{ goal: 'root', status: 'refuted' }] },
}
// A historical report without the original negation binding is not a live result.
assert.equal(project(mixed).refuted, 0)
assert.equal(project(mixed).refutationReview, true)
assert.equal(project(mixed).refutationDelivery, false)
assert.equal(project(mixed).nodes.get('root').status, 'awaiting_review')
for (const state of ['interrupted', 'paused', 'failed', 'stopped', 'waiting']) {
  const test = project({ ...run, state, events: events.slice(0, parallel), delivery: null })
  assert.equal(test.active, false)
  assert.equal(test.inFlight.length, 0)
  assert.equal(test.nodes.get('a').status, state)
}

// Shared by the optional offline browser check.
export { run, parallel, revised }

// A refutation can have its own plan. Display its auxiliaries without
// accepting the negative proof as a certificate for the positive claim.
{
  const events = run.events.slice(0, commission)
  const emit = (kind, goal, data = {}) =>
    events.push({ id: events.length + 1, kind, data: { goal, ...data }, time: events[0].time })
  const alt = 'a-refutation',
    data = {
      ...run,
      state: 'running',
      delivery: null,
      events,
      goals: {
        root: { children: ['a', alt, 'common'] },
        a: {},
        common: {},
        [alt]: { refutes: 'a', children: ['parent'] },
        parent: { children: ['leaf', 'common'] },
        leaf: {},
      },
    }
  emit('split', 'root', { children: ['a', alt, 'common'] })
  const before = emit('assigned', alt, { job: 10 })
  emit('split', alt, { children: ['parent'] })
  emit('conditional', alt, { job: 10, premises: ['parent'] })
  const frame = project(data),
    index = proofIndex(frame)
  assert.equal(project(data, before).nodes.has('parent'), false)
  assert.equal(frame.nodes.get('a').verdict, 'awaiting_review')
  assert.equal(frame.nodes.get('common').countercheck, false)
  assert.equal(frame.nodes.get('leaf').countercheck, true)
  assert.deepEqual(index.path('leaf'), ['root', 'a', 'parent', 'leaf'])
  assert.deepEqual(index.pending('a').direct, [])
  assert.deepEqual(index.trace('root').leaves.sort(), ['a', 'common'])
  const partial = relationScope(frame, index, 'a').view(1)
  assert.deepEqual(partial.index.checks.get('a'), ['parent'])
  assert.deepEqual(layout(partial.frame).links, [['a', 'parent']])
  assert.equal(index.distribution.total, 5)
  const atRefutation = emit('refuted', 'a', {
    actor: 'system:verifier',
    actor_type: 'system',
    role: 'verifier',
  })
  assert.equal(project(data, atRefutation).nodes.get('a').verdict, 'refuted')
  assert.equal(project(data).nodes.get('a').verdict, 'awaiting_review')
  const checked = structuredClone(data)
  checked.goals.a.proof_status = 'refuted'
  checked.goals[alt].proof_current = true
  assert.equal(project(checked).nodes.get('a').verdict, 'refuted')
  assert.equal(project(checked).refuted, 0)
  checked.goals[alt].proof_current = false
  assert.equal(project(checked).nodes.get('a').verdict, 'awaiting_review')
  emit('route', 'root', { previous: ['a', alt, 'common'], children: ['common'] })
  data.goals.root.children = ['common']
  const after = project(data)
  assert.ok(after.nodes.get('leaf').archived)
  assert.deepEqual(proofIndex(after).path('leaf'), [])
  assert.deepEqual(
    after.tasks.map((n) => n.key),
    ['root', 'common'],
  )
}

// Replay budgets at the journal cursor, excluding chats, refunded attempts,
// repeated token notifications and any quota samples from the future.
{
  const { replayBudget } = await import('../tenon_panel/web/model.js')
  const events = [
    ['prepared', { previous_usage: { requests: 1, responses: 1, tokens: 10 } }],
    ['model_request'],
    ['request_rejected', { local_denial: true }],
    ['chat_request'],
    ['token_usage', { last: 4000 }],
    ['model_request'],
    ['token_usage', { last: 3 }],
    ['token_usage', { last: 3, charged_tokens: 0 }],
    ['model_result', { success: true }],
    ['budget_changed', { changes: { max_turns: 5 }, previous: { max_turns: 2 } }],
    ['start', { extra_turns: 1 }],
    ['model_request'],
    ['token_usage', { charged_tokens: 6 }],
    ['model_result', { success: true }],
  ].map(([kind, data = {}], id) => ({ id, kind, data, agent: 'a' }))
  const scenario = {
    events,
    budget: { max_turns: 6, turns: 3, responses: 3, tokens: 19, token_complete: true, windows: [{}] },
  }
  const read = (cut) => {
    const { turns, max_turns, tokens, responses, windows } = replayBudget(scenario, cut)
    return [turns, max_turns, tokens, responses, windows]
  }
  assert.deepEqual(read(2), [1, 2, 10, 1, []])
  assert.deepEqual(read(8), [2, 2, 13, 2, []])
  assert.deepEqual(read(9), [2, 5, 13, 2, []])
  assert.deepEqual(read(13), [3, 6, 19, 3, []])
  assert.equal(replayBudget({ ...scenario, events_truncated: true }, 3), null)
  assert.equal(scenario.budget.windows.length, 1)
}
