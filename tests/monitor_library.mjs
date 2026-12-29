// Keep current drafts, replayed signatures and audited bodies distinct.
import assert from 'node:assert/strict'
import {
  libraryView,
  results,
  newFilters,
  highlight,
  libraryRows,
  evidenceLabel,
  blockChanged,
} from '../tenon_panel/web/library.js'
import { catalog } from '../tenon_panel/web/entities.js'

const run = {
  goal: 'main',
  goals: {
    main: { decl: 'Demo.goal', statement: '定理一' },
    alt: { refutes: 'main', decl: 'Demo.negative' },
  },
}
const block = (id, name, kind, props = {}) => ({
  id,
  name,
  kind,
  keyword: kind,
  module: 'Demo',
  file: 'Demo.lean',
  workspace: 'ws',
  refs: [],
  updated: 10,
  status: 'source',
  ...props,
})
const records = [
  block('d', 'Demo.X', 'definition', { code: 'def X := True' }),
  block('d2', 'Other.X', 'definition', { workspace: 'other', module: 'Other' }),
  block('a', 'Demo.helper', 'theorem', { keyword: 'lemma', status: 'verified', owners: ['main'] }),
  block('b', 'Demo.goal', 'theorem', {
    status: 'accepted',
    goals: ['main'],
    owners: ['main'],
    refs: [
      { id: 'd', token: 'X' },
      { id: 'a', token: 'helper' },
    ],
  }),
  block('n', 'Demo.negative', 'theorem', { goals: ['alt'], status: 'draft', revision: 2 }),
]
const catalogForRun = catalog(run, [], records)
const main = { header: 'theorem Demo.goal : X', status: 'proving' }
const frame = { nodes: new Map(), targets: ['main'], historical: true }
const view = () => libraryView(run, frame, records, catalogForRun)
const ids = (view, scope) => view.scopes[scope].map((b) => b.id)
assert.equal(view().blocks.length, 0)
frame.nodes.set('main', main)
const early = view()
assert.deepEqual([...early.byId.keys()], ['d', 'd2', 'b'])
assert.deepEqual(ids(early, 'project'), ['b'])
assert.deepEqual(ids(early, 'direct'), ['d'])
assert.deepEqual(ids(early, 'dependencies'), ['d'])
assert.equal(early.byName.get('X'), null)
assert.equal(early.byGoal.get('main').code, main.header)
assert.equal(early.byGoal.get('main').status, 'signature')
assert.deepEqual(early.byId.get('b').refs, [{ id: 'd', token: 'X' }])
assert.equal(early.incoming.get('d')[0].id, 'b')
assert.ok(!early.byName.has('helper'))
main.status = 'accepted'
const accepted = view()
assert.equal(accepted.byGoal.get('main').status, 'verified')
assert.equal(accepted.byGoal.get('main').label.id, 'T01')
{
  const normal = { ...records[3], status: 'verified' }
  const prior = { ...normal, evidence_scope: 'committed_before_verify' }
  assert.ok(evidenceLabel(prior))
  assert.equal(evidenceLabel(normal), '')
  assert.equal(evidenceLabel({ ...prior, status: 'draft' }), '')
  assert.ok(blockChanged(normal, prior))
  assert.ok(blockChanged(prior, normal))
  assert.ok(!blockChanged(prior, { ...prior }))
  const at = (historical) =>
    libraryView(run, { ...frame, historical }, [prior], catalogForRun).byGoal.get('main')
  assert.equal(at(true).evidence_scope, undefined)
  assert.equal(at(false).evidence_scope, prior.evidence_scope)
}
assert.equal(accepted.incoming.get('a')[0].id, 'b')
main.negative = 'theorem Demo.negative : ¬ X'
assert.equal(view().byGoal.get('alt').status, 'signature')
assert.equal(view().byGoal.get('alt').revision, undefined)
frame.historical = false
const current = view()
assert.equal(current.byGoal.get('alt').status, 'draft')
assert.notEqual(current.byGoal.get('alt').label.id, 'T01')
assert.equal(current.byName.get('Demo.X').label.id, early.byId.get('d').label.id)
for (const query of ['定理一', 'T01', 'Demo.goal', 'goal Demo.lean']) {
  const r = results(current, { ...newFilters(), kind: 'theorem', query })
  assert.equal(r.groups[0].items[0].id, 'b')
}
assert.deepEqual(ids(current, 'project'), ['a', 'b', 'n'])
assert.deepEqual(ids(current, 'direct'), ['d'])
assert.equal(results(current, newFilters()).counts.all, 3)
// A reused claim can open its verified code but must not promote a library
// dependency to a project result or bind a namesake from another workspace.
{
  const node = { verified: true, decl: 'Demo.prior', file: 'Demo.lean', workspace: 'ws' }
  const revised = { ...run, proof_dependencies: { nodes: { prior: node }, edges: { main: ['prior'] } } }
  const f = { ...frame, nodes: new Map(frame.nodes).set('prior', { reused: true, status: 'accepted' }) }
  const source = block('old', node.decl, 'theorem', { status: 'verified' })
  const inspect = (change) => {
    const list = [
      block('root', 'Demo.goal', 'theorem', { goals: ['main'], refs: [{ id: 'old' }] }),
      { ...source, ...change },
    ]
    return libraryView(revised, f, list, catalog(revised, [], list))
  }
  assert.equal(inspect().byGoal.get('prior').id, 'old')
  assert.deepEqual(ids(inspect(), 'project'), ['root'])
  assert.deepEqual(ids(inspect(), 'dependencies'), ['old'])
  for (const change of [{ workspace: 'other' }, { file: 'Other.lean' }, { status: 'draft' }, { stale: true }])
    assert.equal(inspect(change).byGoal.has('prior'), false)
}
const outside = results(current, newFilters({ query: 'Other.X' }))
assert.equal(outside.counts.all, 0)
assert.ok(outside.outside)
assert.equal(results(current, newFilters({ scope: 'all', query: 'Other.X' })).counts.definition, 1)
assert.deepEqual(newFilters({ kind: 'bad', order: 'bad', scope: 'toString' }), newFilters())

// A declaration search must preserve multiplicity, operators and the visible signature.
{
  const swap = 'theorem Main.swap (a b : Nat) : a + b = b + a'
  const records = [
    block('A', 'Main.plus', 'theorem', {
      code: 'theorem Main.plus (a b : Nat) : (a+b)+1=(b+a)+1 := by sorry',
      owners: ['main'],
    }),
    block('B', 'Main.swap', 'theorem', {
      code: swap + ' := by have bad : a + b = a + a := by sorry',
      owners: ['main'],
    }),
  ]
  const index = libraryView(run, frame, records, catalog(run, [], records))
  for (const scope of ['project', 'all']) {
    const found = (query) =>
      results(index, newFilters({ scope, query })).groups.flatMap((g) => g.items.map((b) => b.id))
    for (const q of [swap, 'a+b=b+a', 'a + b = b + a']) assert.deepEqual(found(q), ['B'])
    for (const q of ['a+b=a+a', 'a + b = a + a', 'a+b=b+A', 'a+b=b+a₁']) assert.deepEqual(found(q), [])
    assert.deepEqual(found('（a＋b）＋１＝（b＋a）＋１'), ['A'])
  }
}

// A single oversized module is paged, but counts and search span all pages.
const large = Array.from({ length: 1100 }, (_, i) =>
  block('m' + i, 'Test.value' + i, 'theorem', { line: i + 1, owners: ['main'] }),
)
const whole = libraryView(run, frame, large, catalog(run, [], large))
const page = (filters) =>
  libraryRows(whole, newFilters(filters), { ic: () => '', esc: String, entity: (b) => b.id })
assert.equal(page({}).body.match(/data-block=/g).length, 80)
assert.match(page({}).kinds, /1100/)
assert.match(page({ page: 999 }).body, /data-block="m1099"/)
assert.match(page({ query: 'value1099' }).body, /data-block="m1099"/)
assert.equal(page({ query: 'value1099' }).body.match(/data-block=/g).length, 1)

// Repeated edges, cycles, and links back into the project's own claims.
records[0].refs = [{ id: 'd2' }, { id: 'd2' }, { id: 'b' }]
records[1].refs = [{ id: 'd' }, { id: 'a' }]
const cyclic = view()
assert.deepEqual(ids(cyclic, 'direct'), ['d'])
assert.deepEqual(ids(cyclic, 'dependencies'), ['d', 'd2'])
assert.equal(results(cyclic, newFilters({ scope: 'dependencies', kind: 'definition' })).counts.definition, 2)
assert.equal(results(cyclic, newFilters({ scope: 'all' })).counts.all, records.length)
assert.equal(highlight(['X+'], (s) => s)('X+X'), '<mark>X+</mark>X')

// A conditional proof is readable only at the live workspace. Its later
// replacement or invalidation must not leak its body into an earlier frame.
records[3].status = 'conditional'
records[3].code = 'theorem Demo.goal (p : X) : X := p'
main.status = 'conditional'
assert.equal(view().byGoal.get('main').status, 'conditional')
assert.equal(view().byGoal.get('main').restricted, false)
frame.historical = true
assert.equal(view().byGoal.get('main').status, 'signature')
assert.equal(view().byGoal.get('main').code, main.header)
records[3].status = 'accepted'
assert.equal(view().byGoal.get('main').code, main.header)
