// Offline proof browsing. One frame supplies the plan and the verification evidence.
import assert from 'node:assert/strict'
import {
  conditionalRun,
  held,
  lost,
  replaced,
  reconsidered,
  completedChild,
  actual,
  bound,
} from './monitor_flow.mjs'
import { project, proofIndex, relationScope } from '../tenon_panel/web/model.js'

const at = (id) => proofIndex(project(conditionalRun, id))
assert.deepEqual(at(held).trace('root').direct, ['old', 'shared'])
assert.equal(at(held).trace('root').actual, true)
assert.deepEqual(at(held).distribution, { total: 3, accepted: 0, conditional: 1, refuted: 0, pending: 2 })
assert.deepEqual(at(held).path('next'), [])
assert.equal(at(lost).trace('root').actual, false)
assert.deepEqual(at(lost).trace('root').leaves, ['old'])
assert.deepEqual(at(lost).distribution, { total: 3, accepted: 1, conditional: 0, refuted: 1, pending: 1 })
assert.equal(at(replaced).parents.has('old'), false)
assert.equal(at(replaced).distribution.refuted, 0)
assert.deepEqual(at(replaced).path('old'), [])
assert.deepEqual(at(replaced).trace('root').paths('old'), { count: 0, paths: [] })
assert.deepEqual(at(reconsidered).trace('root').direct, ['next'])
// Accepted premises unlock a formal check. The parent is not its own missing premise.
assert.equal(at(completedChild).trace('root').actual, true)
assert.deepEqual(at(completedChild).trace('root').leaves, [])
assert.equal(at(actual).trace('root').actual, true)
assert.deepEqual(at(actual).distribution, { total: 3, accepted: 2, conditional: 1, refuted: 0, pending: 0 })
assert.deepEqual(at(bound).distribution, { total: 3, accepted: 3, conditional: 0, refuted: 0, pending: 0 })
assert.deepEqual(at(bound).trace('root').leaves, [])

// Replay may use checkpoint receipts, while clipped live windows also have
// a job snapshot. Neither should transfer a verdict to another candidate.
const applying = conditionalRun.events[actual - 1]
const snapshot = { id: 3, goal: 'root', state: 'applying' }
const clipped = {
  ...conditionalRun,
  state: 'running',
  events_truncated: true,
  events: [applying],
  jobs: [snapshot],
}
const liveRoot = (fields) => project({ ...clipped, ...fields }).nodes.get('root')
assert.equal(liveRoot({}).verdict, 'applying')
assert.equal(
  liveRoot({ events: [{ ...applying, data: { ...applying.data, checkpoint: 'batch' } }] }).verdict,
  'conditional',
)
assert.equal(
  liveRoot({ events: [{ ...applying, data: { ...applying.data, checkpoint: 'batch', joint: true } }] })
    .verdict,
  'applying',
)
const saved = { ...snapshot, premises: ['shared', 'next'] }
for (const state of ['applying', 'delivered']) {
  const n = liveRoot({ jobs: [{ ...saved, state }] })
  assert.equal(n.verdict, 'conditional')
  assert.equal(n.status, state)
  assert.equal(n.active, state === 'applying')
}
const task_prefix = [conditionalRun.events[reconsidered - 1]]
assert.equal(liveRoot({ task_prefix }).verdict, 'conditional')
assert.equal(liveRoot({ task_prefix, state: 'paused' }).verdict, 'conditional')
assert.notEqual(liveRoot({ task_prefix, jobs: [{ ...snapshot, premises: [] }] }).verdict, 'conditional')
assert.equal(liveRoot({ task_prefix, jobs: [{ ...snapshot, id: 9 }] }).verdict, 'applying')
for (const [detail, valid] of [
  ['前提已通过，等待单项复核', true],
  ['组合失败，单独核验原证明', true],
  ['依赖声明已变化，重新检查原候选', false],
  ['接口已变化，重新核验原证明', false],
  ['前提记录缺失，重新检查原候选', false],
]) {
  const handoff = { ...applying, kind: 'delivered', data: { ...applying.data, detail }, id: actual - 1 }
  const events = [...conditionalRun.events.slice(0, completedChild), handoff, applying]
  for (const time of [handoff.id, actual]) {
    const n = project({ ...conditionalRun, events }, time).nodes.get('root')
    assert.equal(n.verdict === 'conditional', valid, detail)
  }
}
for (const kind of ['invalidated', 'rejected', 'superseded']) {
  const n = liveRoot({
    task_prefix,
    events: [applying, { ...applying, id: bound, kind }],
    jobs: [{ ...snapshot, state: kind }],
  })
  assert.notEqual(n.verdict, 'conditional')
  assert.equal(n.job.premises, undefined)
}

const claim = (children = [], status = 'pending', premises) => ({ children, status, job: { premises } })
const nodes = new Map([
  ['x', claim(['a', 'folder', 'closed', 'optional'], 'conditional', ['a', 'b', 'c', 'closed'])],
  ['y', claim(['shared'])],
  ['a', claim(['shared', 'other'], 'conditional', ['shared', 'other'])],
  ['folder', { ...claim(['b', 'c']), group: true }],
  ['b', claim(['shared', 'error', 'shared'])],
  ['c', claim(['shared'])],
  ['closed', claim(['cut'], 'accepted')],
  ['optional', claim()],
  ['cut', claim()],
  ['other', claim()],
  ['error', claim(['cut'], 'refuted')],
  ['shared', claim()],
  ['retired', { ...claim(['shared']), archived: true }],
])
const index = proofIndex({ nodes, targets: ['x', 'y', 'x'] })
assert.deepEqual(index.roots, ['x', 'y'])
assert.deepEqual(index.distribution, { total: 11, accepted: 1, conditional: 2, refuted: 1, pending: 7 })
assert.deepEqual(index.children.get('x'), ['a', 'folder', 'closed', 'optional'])
assert.deepEqual(index.path('shared'), ['y', 'shared'])
assert.deepEqual(index.path('shared', 'x'), ['x', 'a', 'shared'])
assert.deepEqual(index.path('c', 'x'), ['x', 'folder', 'c'])
assert.deepEqual(index.path('c', 'y'), [])
assert.deepEqual(index.parents.get('shared'), ['y', 'a', 'b', 'c'])
assert.deepEqual(index.upstream('shared'), ['y', 'a', 'b', 'c', 'x', 'folder'])
assert.deepEqual(index.upstream('unknown'), [])
const check = index.trace('x')
assert.equal(check.actual, true)
assert.equal(check.mixed, true)
assert.equal(check.source('shared'), 'mixed')
assert.equal(check.source('other'), 'recorded')
assert.equal(index.trace('b').source('error'), 'planned')
assert.deepEqual(check.direct, ['a', 'b', 'c'])
assert.deepEqual(check.paths('a'), { count: 1, paths: [['x', 'a']] })
assert.equal(check.source('a'), 'recorded')
assert.deepEqual(check.leaves, ['error', 'shared', 'other'])
assert.deepEqual(check.paths('shared', 2), {
  count: 3,
  paths: [
    ['x', 'a', 'shared'],
    ['x', 'b', 'shared'],
  ],
})
assert.deepEqual(check.paths('optional'), { count: 0, paths: [] })
assert.deepEqual(check.paths('cut'), { count: 0, paths: [] })
assert.deepEqual(check.paths('x'), { count: 0, paths: [] })
assert.deepEqual(index.trace('retired').leaves, [])
// A missing premise record or a route change cannot be presented as evidence.
for (const premises of [undefined, ['retired']]) {
  const current = new Map(nodes).set('x', claim(['a', 'closed'], 'conditional', premises))
  const changed = proofIndex({ nodes: current, targets: ['x'] }).trace('x')
  assert.equal(changed.actual, false)
  assert.deepEqual(changed.direct, ['a'])
}

// A shared leaf appears once across different routes. An unfinished definition
// is still a dependency but does not inflate the Claim totals.
const layered = proofIndex({
  targets: ['root'],
  nodes: new Map([
    ['root', claim(['a', 'b'], 'conditional', ['a', 'b'])],
    ['a', claim(['extra'])],
    ['extra', claim(['mid'])],
    ['b', claim(['mid'], 'conditional', ['mid'])],
    ['mid', claim(['base'], 'conditional', ['base'])],
    ['base', claim(['def', 'done'], 'processing')],
    ['def', { ...claim(), definition: true }],
    ['done', { ...claim([], 'accepted'), definition: true }],
  ]),
})
const full = layered.trace('root')
assert.deepEqual(layered.distribution, { total: 6, accepted: 0, conditional: 3, refuted: 0, pending: 3 })
assert.deepEqual(full.leaves, ['def'])
assert.equal(full.source('mid'), 'mixed')
assert.deepEqual(full.paths('mid'), {
  count: 2,
  paths: [
    ['root', 'b', 'mid'],
    ['root', 'a', 'extra', 'mid'],
  ],
})
assert.equal(full.paths('def').count, 2)
assert.equal(layered.trace('base').source('def'), 'planned')

// A small DAG can encode trillions of routes. Count without enumerating them.
const fan = new Map([['end', claim()]])
let next = ['end']
for (let i = 0; i < 42; i++) {
  fan.set('l' + i, claim(next))
  fan.set('r' + i, claim(next))
  next = ['l' + i, 'r' + i]
}
fan.set('root', claim(next))
const many = proofIndex({ nodes: fan, targets: ['root'] }).trace('root')
assert.deepEqual(many.leaves, ['end'])
assert.deepEqual(many.paths('end', 0), { count: 2 ** 42, paths: [] })
assert.equal(many.paths('end').paths.length, 6)
assert.equal(many.paths('end').paths[0].length, 44)

// Clipping around a shared claim must not reveal its siblings, other users
// of its premises, or create an edge through a clipped non-definition.
const def = (children) => ({ ...claim(children), definition: true })
const graph = {
  targets: ['root', 'other'],
  nodes: new Map([
    ['root', claim(['parent'])],
    ['parent', claim(['upDef', 'sibling'])],
    ['upDef', def(['focus'])],
    ['sibling', claim()],
    ['focus', claim(['first', 'near', 'target'], 'conditional', ['first', 'near'])],
    ['first', def(['second', 'target'])],
    ['second', def(['deep'])],
    ['near', claim(['omitted'], 'accepted')],
    ['omitted', claim(['target'])],
    ['target', claim()],
    ['deep', claim(['leaf'])],
    ['leaf', claim()],
    ['other', claim(['deep'])],
    ['retired', { ...claim(['focus']), archived: true }],
  ]),
}
const original = proofIndex(graph)
const raw = relationScope(graph, original, 'focus')
assert.deepEqual(raw.max, { up: 3, down: 4 })
assert.equal(raw.down.get('target'), 1)
assert.equal(raw.down.get('omitted'), 2)
assert.deepEqual(raw.view(1, 0).index.children.get('near'), [])
assert.deepEqual(raw.view(1, 1).index.parents.get('focus'), ['upDef'])
assert.deepEqual(raw.view(0, 0).index, original)
const folded = relationScope(graph, original, 'focus', true)
assert.deepEqual(folded.max, { up: 2, down: 2 })
assert.deepEqual(
  [...folded.up],
  [
    ['focus', 0],
    ['parent', 1],
    ['root', 2],
  ],
)
assert.deepEqual(
  [...folded.down],
  [
    ['focus', 0],
    ['near', 1],
    ['target', 1],
    ['deep', 1],
    ['omitted', 2],
    ['leaf', 2],
  ],
)
const both = folded.view(1, 1)
assert.deepEqual([...both.frame.nodes.keys()], ['parent', 'focus', 'near', 'target', 'deep'])
assert.deepEqual(
  both.via,
  new Map([
    ['parent', new Set(['focus'])],
    ['focus', new Set(['deep'])],
  ]),
)
assert.deepEqual(both.viaDetails.get('focus').get('deep'), ['first', 'second'])
assert.deepEqual(both.index.children.get('near'), [])
assert.deepEqual(both.index.parents.get('target'), ['focus'])
assert.deepEqual(both.index.children.get('focus'), ['near', 'target', 'deep'])
assert.deepEqual(both.index.pending('focus'), { actual: true, direct: ['first'] })
assert.deepEqual(both.index.trace('focus').leaves, original.trace('focus').leaves)
assert.equal(folded.view(1, 1), both)
assert.deepEqual([...folded.view(0, Infinity).frame.nodes.keys()], ['root', 'parent', 'focus'])
assert.deepEqual([...folded.view(1, 0).via.keys()], ['focus'])
assert.deepEqual(folded.view(Infinity, Infinity).index.children.get('near'), ['omitted'])
assert.equal(folded.view(0, 0).index.children.has('other'), true)
assert.deepEqual(original.children.get('focus'), ['first', 'near', 'target'])
assert.equal(graph.nodes.get('first').definition, true)
const selectedDef = relationScope(graph, original, 'first', true)
assert.deepEqual(selectedDef.view(1, 1).index.children.get('focus'), ['first', 'target'])
assert.deepEqual(selectedDef.view(1, 1).viaDetails.get('first').get('deep'), ['second'])
assert.equal(relationScope(graph, original, 'retired').down.size, 0)
assert.equal(relationScope(graph, original, null, true).view().index.children.has('first'), false)

// A fixed limit never follows newer layers. Infinity reaches the new leaves.
const evolving = { ...graph, nodes: new Map(graph.nodes).set('leaf', claim(['new'])).set('new', claim()) }
const latest = relationScope(evolving, proofIndex(evolving), 'focus', true)
assert.equal(latest.view(folded.max.down, 0).frame.nodes.has('new'), false)
assert.equal(latest.view(Infinity, 0).frame.nodes.has('new'), true)
const wide = { targets: ['root'], nodes: fan }
const scalable = relationScope(wide, proofIndex(wide), 'end')
assert.equal(scalable.max.up, 43)
assert.equal(scalable.view(0, 41).index.children.size, 83)
