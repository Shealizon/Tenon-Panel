import assert from 'node:assert/strict'
import { activityLines, flow, resourceLines, stepOutcome, taskDuration } from '../tenon_panel/web/flow.js'
import { project } from '../tenon_panel/web/model.js'
import { followupLines } from '../tenon_panel/web/feedback.js'
import { language, t } from '../tenon_panel/web/i18n.js'

assert.equal(language, process.env.TENON_LANG)
const segment = {
  origin: 'copy',
  through_event: 5,
  model_calls: 2,
  clock: { ms: 1931 },
  resumed_pause_ms: 2600,
}
const run = {
  id: 'sample',
  model_calls: 9,
  run_clock: { ms: 3880080 },
  run_segment: segment,
  state: 'paused',
  goal: 'a',
  goals: { a: {} },
  events: [],
  progress: {},
  jobs: [],
  agents: [],
  decisions: [],
}
const frozen = { active: false, historical: false }
const lines = activityLines(run, frozen)
assert.equal(lines.length, 4)
assert.match(lines[0], /2 .*00:00:01/)
assert.match(lines[1], /9 .*01:04:40/)
assert.match(lines[2], /00:00:02/)
assert.match(lines[3], /E5/)
assert.deepEqual(activityLines(run, { historical: true }), [])
assert.deepEqual(activityLines(run, { integrity: true }), [])
assert.deepEqual(activityLines({}, frozen), [])
assert.equal(activityLines({ ...run, run_segment: { origin: 'unknown' } }, frozen).length, 1)
const live = { ...run, run_segment: { ...segment, clock: { ms: 2000, since: new Date(1300).toISOString() } } }
assert.match(activityLines(live, { active: true }, 4300)[0], /00:00:05/)
assert.match(activityLines(live, frozen, 4300)[0], /不完整|Incomplete/)
assert.equal(taskDuration(179500), t('179.5 秒', '179.5 s'))
assert.equal(taskDuration(866444), t('14分26秒', '14m26s'))
assert.equal(taskDuration(3666000), t('1时1分06秒', '1h1m06s'))
const emit = (kind, data = {}, agent = 'owner') => {
  const id = run.events.length + 1
  run.events.push({ id, time: new Date(id * 1000).toISOString(), kind, agent, data })
}
const worker = { role: 'prover', task_id: 'prove:a', task: 'a', goal: 'a', job: 1 }
emit('start')
emit('state', { state: 'running' })
emit('state', { state: 'paused' })
emit('restored')
emit('start')
emit('state', { state: 'running' })
emit('assigned', worker, 'worker-1')
emit(
  'tool_call',
  {
    ...worker,
    tool: 'proof.edit',
    duration_ms: 250,
    ok: false,
    outcome: 'success',
    revision: 3,
    diagnostic_stage: 'startup',
    lean_hold_ms: 180,
    lean_queue_ms: 40,
  },
  'worker-1',
)
emit('state', { state: 'paused' })
const metrics = {
  queue_samples: 5,
  queue_p50_ms: 20,
  queue_p95_ms: 50,
  observed_peak_mib: 2076,
  headroom_mib: 99,
  inbox_windows: 3,
  inbox_wait_ms: 6459,
}
const sample = resourceLines(metrics)
assert.equal(sample.length, 3)
assert.match(sample[0], /5.*P50 20 ms.*P95 50 ms/)
assert.match(sample[1], /2076 MiB.*99 MiB/)
assert.match(sample[2], /3.*6459 ms/)
assert.deepEqual(resourceLines({ queue_samples: 1, queue_p50_ms: 23, queue_p95_ms: 22 }), [])
assert.deepEqual(resourceLines({ observed_peak_mib: true, inbox_wait_ms: -2 }), [])
const stop = { id: 70, kind: 'state', data: { state: 'completed', resource_sample: metrics } }
const end = { ...run, state: 'completed', events: [stop] }
assert.deepEqual(activityLines(end, frozen).slice(-3), sample)
assert.deepEqual(activityLines({ ...end, events: [stop, { id: 71, kind: 'start' }] }, frozen), lines)
assert.deepEqual(activityLines({ ...end, events: [{ ...stop, id: 5 }] }, frozen), lines)
assert.deepEqual(activityLines({ ...end, state: 'paused' }, frozen), lines)
assert.deepEqual(activityLines(end, { historical: true }), [])
const tasks = flow(run, project(run)).tasks
const steps = tasks.flatMap((task) => task.events)
assert.ok(steps.some((e) => e.label === t('从检查点另建运行', 'Created a new run from a checkpoint')))
assert.ok(steps.some((e) => e.label === t('继续原运行', 'Resume existing run')))
const edit = steps.find((e) => e.kind === 'tool_call')
assert.equal(edit.ms, 250)
assert.equal(edit.data.lean_hold_ms, 180)
assert.equal(edit.data.lean_queue_ms, 40)
assert.match(stepOutcome(edit), /已保存，诊断超时|Saved, diagnostic timeout/)
const answer = (data) => stepOutcome({ kind: 'tool_call', data })
assert.match(
  answer({ tool: 'lean.check', diagnostic_stage: 'startup', outcome: 'failed' }),
  /诊断超时|Diagnostic timeout/,
)
assert.match(answer({ tool: 'lean.check', preflight: 'open', ok: false }), /待证明|Open/)
assert.match(answer({ tool: 'lean.check', outcome: 'denied' }), /无权限|Access denied/)
assert.match(answer({ tool: 'task.refute', outcome: 'success' }), /待检验|check pending/)
const receipts = followupLines([
  null,
  { event: 4, kind: 'route', parent: true },
  { event: 5, kind: 'manager_state', parent: false },
  { event: 6, kind: 'accepted', parent: true },
  { event: 7, kind: 'unknown' },
  { event: 'address', kind: 'refuted' },
])
assert.equal(receipts.length, 3)
assert.match(receipts[0], /E4 (上级改线|Parent · Rerouted)/)
assert.match(receipts[1], /原分支已脱离主线|Original branch retired/)
assert.match(receipts[2], /上级通过核验|Parent · Verified/)
console.log('Local and inherited activity, scope and receipts passed', language)
