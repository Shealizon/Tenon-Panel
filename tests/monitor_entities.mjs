// Exercise the same data-only catalog as the browser without network or Lean.
import assert from 'node:assert/strict'
import { catalog } from '../tenon_panel/web/entities.js'

const run = {
  id: 'live',
  created: '2026-12-14T01:00:00Z',
  goal: 'result',
  title: '数列极限',
  statement: '证明定理一。',
  goals: {
    initial: {
      statement: '数列有界',
      decl: 'Demo.initial',
      short_name: '数列初始界',
      modules: [
        { decl: 'Demo.Sequence', display: '数列' },
        { decl: 'Demo.Limit', display: '极限' },
        { decl: 'Other.Limit', display: '极限定义' },
      ],
    },
    strict: { statement: '严格情形', short_name: '严格单调', decl: 'Demo.strict', children: ['initial'] },
    result: { statement: '证明定理一', decl: 'Demo.result', children: ['strict', 'second', 'third'] },
    second: { statement: '请证明推论 2 的结论', children: ['initial'] },
    third: { kind: 'proposition', short_name: '局部估计', statement: '一个很长很长的陈述' },
    negative: { refutes: 'second' },
  },
}
const previous = { id: 'older', created: '2026-12-13T00:00:00Z' }
const after = { id: 'newer', created: '2026-12-15T00:00:00Z' }
const c = catalog(run, [after, run, previous])
const tag = (r) => r.id + ' ' + r.label
assert.equal(tag(c.project), 'P02 数列极限')
assert.deepEqual(c.project, catalog(run, [previous, run]).project)
assert.equal(tag(c.claim('result')), 'T01 定理一')
assert.equal(tag(c.claim('strict')), 'L01 严格单调')
assert.equal(tag(c.claim('initial')), 'L02 数列初始界')
assert.equal(tag(c.claim('second')), 'C01 推论 2')
assert.equal(tag(c.claim('third')), 'M01 局部估计')
assert.equal(c.claim('negative'), c.claim('second'))
const check = catalog(run, [], [{ id: 'neg', name: 'Demo.negative', goals: ['negative'], kind: 'theorem' }])
assert.deepEqual(check.negatives.get('second'), ['M02', 'Demo.negative'])
assert.equal(check.claim('second').id, 'C01')
assert.equal(tag(c.definition('Demo.Sequence')), 'D01 数列')
assert.notEqual(c.definition('Demo.Limit').id, c.definition('Other.Limit').id)
assert.notEqual(c.definition('Demo.Limit').label, c.definition('Other.Limit').label)
assert.equal(c.actor('director').id, c.actor('director', 'prover').id)
assert.equal(c.actor('director', 'prover').kind, 'prover')
assert.equal(c.actor('director', 'prover').label, 'Prover Manager')
assert.notEqual(c.actor('worker-1').id, c.actor('worker-2').id)
assert.equal(c.actor('worker-1').label, 'Prover')
assert.equal(c.actor('prover:initial').label, 'Prover')
assert.equal(c.actor('doctor:initial').label, 'Doctor')
assert.equal(c.named('Doctor').kind, 'doctor')
assert.equal(c.actor('director:strict').label, 'Manager')
assert.equal(c.actor('manager:strict', 'manager', 0).label, 'Manager M0')
assert.equal(c.actor('manager:strict', 'manager', 1).kind, 'manager')
assert.notEqual(c.actor('director:strict').id, c.actor('director:initial').id)
assert.equal(c.actor('system:verifier').kind, 'system')
assert.equal(c.actor('user').kind, 'user')

const triple = {
  statement: '设三个函数可测，指数满足倒数和为一，并分别属于 `MemLp`。则三重乘积满足积分上界。',
  decl: 'Main.P53.interiorHolderTripleV3',
}
const legacy = catalog({
  goal: 'helper',
  goals: { helper: triple, titled: { ...triple, short_name: '三重 Hölder 不等式' } },
})
assert.equal(legacy.claim('helper').label, 'Interior Holder Triple V3')
assert.equal(legacy.claim('helper').fullLabel, legacy.claim('helper').label)
assert.equal(legacy.claim('titled').label, '三重 Hölder 不等式')

const dynamic = {
  goal: 'r',
  goals: {
    r: {
      statement: 'Theorem 8.2',
      children: ['a', 'c'],
      modules: [{ decl: 'X.first' }, { decl: 'Y.first', display: '后继' }],
    },
    a: { statement: '带有多个子节点', children: ['b'] },
    b: { statement: '已知引理' },
    c: { statement: '补充项' },
  },
  events: ['a', 'b', 'c'].map((k) => ({ kind: 'split', data: { children: [k] } })),
}
const d = catalog(dynamic)
assert.equal(d.claim('r').id, 'T01')
assert.equal(d.claim('b').id, 'L02')
assert.equal(d.claim('c').id, 'L03')
const preview = catalog({
  ...dynamic,
  events_truncated: true,
  claim_prefix: ['a', 'b'],
  events: dynamic.events.slice(-1),
})
for (const k in dynamic.goals) assert.equal(preview.claim(k).id, d.claim(k).id)
assert.equal(d.definition('Y.first').id, 'D02')
assert.equal(d.definition('X.first').id, 'D01')
assert.equal(d.definition('Y.first').label, '后继')
const unlisted = d.definition('NewModule.Unlisted')
assert.match(unlisted.id, /^D\d{2,}$/)
assert.deepEqual(unlisted, catalog(dynamic).definition('NewModule.Unlisted'))
const children = Array.from({ length: 101 }, (_, i) => 'key' + i)
const chain = catalog({
  goal: 'root',
  goals: { root: { children }, ...Object.fromEntries(children.map((key) => [key, { statement: key }])) },
})
assert.equal(chain.claim('key99').id, 'L100')

const sharedIntro = '对任意给定参数，记 x₊=max(x,0)。' + '相同的假设。'.repeat(15)
const labelled = catalog({
  goal: 'paper',
  scope: {
    items: [
      { goal: 'firstBranch', statement: sharedIntro + '第一种情况' },
      { goal: 'secondBranch', statement: sharedIntro + '第二种情况' },
      { goal: 'thirdBranch', statement: sharedIntro + '第三种情况', short_name: '第三种情况' },
    ],
  },
})
assert.equal(labelled.claim('firstBranch').label, 'First Branch')
assert.equal(labelled.claim('secondBranch').label, 'Second Branch')
assert.equal(labelled.claim('thirdBranch').label, '第三种情况')

// Expanded labels retain the text that distinguishes nearby proof branches.
const longName = '有界区间上连续函数的逐点极限与一致极限'
const statements = {
  root: { statement: '定理一', children: ['weightedNormEstimate', 'weightedNormIntegral'] },
  weightedNormEstimate: { statement: sharedIntro + '一项估计', source: 'notes.tex 第 3 行，范数条件' },
  weightedNormIntegral: { statement: sharedIntro + '一项积分', source: 'notes.tex 第 4 行，范数条件' },
  estimate: { statement: '分段函数的范数估计：' + sharedIntro },
  theorem: { statement: sharedIntro, source: 'notes.tex 第 6–8 行，区间上的凸性' },
  first: { statement: sharedIntro, short_name: longName },
  symmetric: { statement: '对给定的两个算子，乘积满足逐点对称性 ⟨u,v⟩，不要求时间正则性。' },
  goal_7: { statement: sharedIntro, decl: 'Test.normL2Bound' },
  tensorBFormalPair: { statement: sharedIntro },
}
const reader = catalog({ goal: 'root', goals: statements })
const expanded = (key) => reader.claim(key).fullLabel
assert.equal(expanded('first'), longName)
assert.ok(reader.claim('first').label.endsWith('…'))
assert.equal(expanded('estimate'), '分段函数的范数估计')
assert.equal(expanded('theorem'), '区间上的凸性')
assert.equal(expanded('symmetric'), '逐点对称性')
assert.equal(expanded('weightedNormEstimate'), 'Weighted Norm Estimate')
assert.equal(expanded('weightedNormIntegral'), 'Weighted Norm Integral')
assert.equal(expanded('goal_7'), 'Norm L2 Bound')
assert.equal(expanded('tensorBFormalPair'), 'Tensor B Formal Pair')
assert.equal(expanded('unknown'), 'unknown')
assert.equal(c.claim('initial').fullLabel, '数列初始界')

// A source theorem used by a corollary remains T01 even on a delta that only
// carries the pinned inventory. Auxiliary claims cannot occupy reserved IDs.
{
  const goals = {
    root: { kind: 'group', children: ['cor', 'second', 'first', 'third'] },
    first: {},
    second: {},
    third: {},
    cor: { children: ['first', 'helper'] },
    helper: {},
  }
  const items = [
    ['first', 'theorem', 1],
    ['second', 'theorem', 2],
    ['cor', 'corollary', 1],
    ['third', 'theorem', 3],
  ].map(([goal, kind, number]) => ({ goal, paper: { kind, number } }))
  const names = catalog({ goal: 'root', goals, scope: { items } })
  assert.deepEqual(
    ['first', 'second', 'cor', 'third', 'helper'].map((k) => names.claim(k).id),
    ['T01', 'T02', 'C01', 'T03', 'L01'],
  )
  assert.equal(names.claim('first').kind, 'theorem')
  assert.equal(names.claim('cor').kind, 'corollary')
}
