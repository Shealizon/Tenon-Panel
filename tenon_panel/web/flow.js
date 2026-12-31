import { t as tr } from './i18n.js'
import {
  currentOutcome,
  runElapsed,
  refutationEvent,
  registrationIssue,
  isManager,
  managerState,
  budgetStop,
  failureText,
  budgetMessage,
  quotaIssue,
  stateName,
  statusName,
  taskPhase,
  draftCheck,
  runModes,
  alternativeGoal,
  recoverySteps,
  recoveredAcceptance,
  restoredReceipt,
  recoveredDeclaration,
  sameRecovery,
  recoveryLabel,
  branchEvents,
  issueOutcome,
} from './model.js'

// Stable task IDs span model calls, tool invocations, verification and retries.
// Journals without task IDs are matched to their turn or assigned job.
const proofSteps = {
  assigned: tr('领取任务', 'Task assigned'),
  building: tr('构建 Lean 依赖', 'Building Lean dependencies'),
  proving: tr('开始处理证明', 'Proof started'),
  delivered: tr('已交回候选', 'Candidate returned'),
  applying: tr('开始核验', 'Verification started'),
  accepted: tr('核验通过', 'Verified'),
  rejected: tr('核验未通过', 'Verification failed'),
  awaiting_review: tr('等待复核', 'Awaiting review'),
  conditional_checking: tr('开始条件核验', 'Conditional check started'),
  conditional: tr('条件核验通过', 'Conditional check passed'),
  invalidated: tr('条件核验失效', 'Conditional result invalidated'),
  released: tr('已释放任务', 'Task released'),
  superseded: tr('退回候选', 'Candidate returned for revision'),
}
const ongoing = new Set([
  ...Object.values(taskPhase),
  'running',
  'assigned',
  'building',
  'proving',
  'processing',
  'checking',
  'delivered',
  'applying',
  'conditional_checking',
  'contested',
  'interrupting',
])
const halt = {
  paused: tr('已暂停', 'Paused'),
  failed: tr('运行失败', 'Run failed'),
  interrupted: tr('运行中断', 'Run interrupted'),
  blocked: tr('本项目受阻', 'Project blocked'),
  stopped: tr('已停止', 'Stopped'),
  waiting: tr('等待决定', 'Awaiting a decision'),
}
const plans = {
  intake: tr('确认委托范围', 'Confirm scope'),
  plan: tr('规划证明路线', 'Plan a proof'),
  delivery: tr('整理交付', 'Prepare delivery'),
  escalation: tr('处理规划请求', 'Review planning request'),
  chat: tr('答复消息', 'Reply to message'),
  conflict: tr('裁决声明冲突', 'Resolve declaration conflict'),
  steering: tr('处理补充要求', 'Handle new instructions'),
  diagnose: tr('诊断阻塞原因', 'Diagnose blocker'),
}
const diagnoses = {
  retry_prover: tr('建议重试证明', 'Suggest retrying the proof'),
  retry_format: tr('建议修正响应格式', 'Suggest correcting the response format'),
  replan: tr('建议调整路线', 'Suggest a different proof route'),
  defer: tr('建议暂缓合成', 'Suggest deferring composition'),
  retry_caller: tr('建议复验下游调用', 'Suggest rechecking downstream use'),
  acquire: tr('建议补充文献', 'Suggest adding references'),
  stop: tr('建议停止', 'Suggest stopping'),
}
const repairs = {
  correct: tr('修正响应格式', 'Correct response format'),
  rebuild: tr('重建会话', 'Rebuild session'),
}
const dispatchReasons = {
  decision: statusName.contested,
  decl: tr('等待声明发布', 'Waiting for a declaration'),
  file: tr('等待文件发布', 'Waiting for a file'),
  import: tr('等待依赖发布', 'Waiting for a dependency'),
  capacity: tr('等待核验资源', 'Waiting for a verification slot'),
  legacy: tr('等待工作区交接', 'Waiting for workspace handoff'),
}
const capacityReasons = {
  模型名额: tr('等待模型名额', 'Waiting for a model slot'),
  内存保护: tr('等待内存释放', 'Waiting for memory'),
  提前准备名额: tr('等待准备名额', 'Waiting for a preparation slot'),
  单任务模式: tr('等待上一任务', 'Waiting for the previous task'),
}
const phases = {
  prepare: tr('准备工程', 'Prepare project'),
  verify: tr('构建与核验', 'Build and verify'),
  publish: tr('写入工程', 'Write to project'),
}
const batchResult = {
  isolate: tr('分批复核', 'Recheck in batches'),
  preserve: tr('待重新核验', 'Recheck pending'),
  retry: tr('退回重试', 'Returned for retry'),
}
const batchIssue = {
  StaleCandidate: tr('工程已更新', 'Project updated'),
  DependencyError: tr('依赖受阻', 'Dependency blocked'),
  CallerError: tr('下游检查受阻', 'Downstream check blocked'),
  VerificationLimit: tr('核验资源受限', 'Verification resources limited'),
}
const tools = {
  'reference.list': tr('查看资料库', 'Browse papers'),
  'reference.search': tr('检索资料库', 'Search papers'),
  'reference.acquire': tr('获取参考文献', 'Fetch a paper'),
  'reference.index': tr('查阅文献索引', 'Browse paper index'),
  'reference.read': tr('阅读文献', 'Read paper'),
  'reference.annotate': tr('补充文献注释', 'Annotate paper'),
  'reference.cite': tr('记录引用', 'Record citation'),
  'source.read': tr('阅读原文', 'Read source text'),
  'source.search': tr('检索原文', 'Search source text'),
  'lean.check': tr('试检', 'Trial check'),
  'lean.definition': tr('查阅定义', 'Look up a definition'),
  'lean.types': tr('批量查类型', 'Look up types'),
  'lean.search': tr('检索 Lean 声明', 'Search Lean declarations'),
  'lean.diagnostics': tr('查阅编译诊断', 'Read compiler diagnostics'),
  'task.propose': tr('提交任务建议', 'Suggest a task'),
  'lean.goals': tr('检查证明目标', 'Inspect goals'),
  'proof.edit': tr('保存草稿', 'Save draft'),
  'proof.declare': tr('登记 Lean 声明', 'Register Lean declaration'),
  'claim.create': tr('拟定辅助命题', 'Propose a lemma'),
  'definition.create': tr('拟定定义', 'Propose a definition'),
  'leanblock.use': tr('复用已有声明', 'Reuse existing declaration'),
  'leanblock.reset': tr('撤回草稿中的辅助项', 'Remove draft helpers'),
  'plan.split': tr('拆分目标', 'Split goal'),
  'plan.route': tr('提交方案', 'Submit plan'),
  'plan.bind': tr('关联已有证明', 'Link existing proof'),
  'task.assign': tr('分配证明任务', 'Assign proof task'),
  'task.block': tr('标记受阻', 'Mark as blocked'),
  'task.resume': tr('恢复任务', 'Resume task'),
  'task.refute': tr('登记否定命题', 'Register negated claim'),
}
const intakeQueries = {
  'verify.status': tr('查看核验进度', 'Check verification progress'),
  'plan.next': tr('查看下一步', 'Check next step'),
  'delivery.show': tr('查看交付状态', 'Check delivery status'),
  'log.query': tr('查看运行日志', 'Read journal'),
}
// Receipts nested in preparation or verification must not end that phase.
const receipts = {
  'proof.read': tr('读取草稿', 'Read draft'),
  'proof.submit': tr('提交证明', 'Submit proof'),
  'file.read': tr('读取文件', 'Read file'),
  'file.search': tr('检索文件', 'Search files'),
  'file.list': tr('查看文件目录', 'Browse directory'),
  ...intakeQueries,
}
// Show the most recent observed activity, never infer progress from a timer.
const lookupNames = {
  'lean.search': tr('检索声明', 'Searching declarations'),
  'file.search': tr('检索源码', 'Searching source'),
  'file.read': tr('阅读源码', 'Reading source'),
}
const draftTools = new Set([
  'proof.read',
  'proof.edit',
  'claim.create',
  'definition.create',
  'leanblock.use',
  'leanblock.reset',
])
// A direct request in a block reason can prompt a review. It is never proof
// of a write, a version number, an available copy or a successful recovery.
function asksForDraft(reason) {
  if (typeof reason !== 'string') return false
  const zh =
    /^(?:请|需要|需|必须)(?:先|人工)?(?:恢复|找回|还原)(?:被覆盖的|上一版的?|旧版的?|此前的)?(?:草稿|原稿|长稿|证明稿)/
  const en =
    /^(?:please |need to |must )(?:recover|restore|retrieve) (?:the )?(?:original |previous |overwritten )?draft\b/i
  return reason
    .slice(0, 1000)
    .split(/[。；，：.!?;,:\n]/)
    .some((clause) => zh.test(clause.trim()) || en.test(clause.trim()))
}
// A pending recovery can outlive a worker assignment. Only annotate the
// Manager's block, never the new worker's read or save history.
function managerDraftReview(node, reason, direct) {
  if (node?.status !== 'blocked' || node.archived || (node.reason && node.reason !== reason)) return false
  if (typeof reason !== 'string' || reason.length > 1000 || /(?:…|\.\.\.)\s*$/.test(reason)) return false
  // Abstain on ambiguous, negated or resolved reports. No recovery state
  // can be inferred from a Manager's text.
  if (
    /未|没有|不|无[需须]|若|假如|可能|已(?:经)?(?:成功)?(?:恢复|找回|还原)|恢复(?:已)?完成|[?？]/.test(
      reason,
    ) ||
    /\b(?:no|not|never|if|might|already|restored|recovered|resolved)\b|n['’]t\b/i.test(reason)
  )
    return false
  if (direct) return true
  const parts = reason.split(/[。；，：.!;,:\n]+/).map((part) => part.trim())
  const zhOverwrite =
    /覆盖了?(?:原有|原|旧|上一版)?(?:证明正文|正文|草稿|原稿|长稿|证明稿)|(?:正文|草稿|原稿|长稿|证明稿)(?:已被?|被|遭)覆盖/
  const zhWait =
    /^(?:(?:正在)?等待|待|需(?:要)?|请)(?:人工|系统|运行时)?(?:找回|还原|恢复)(?:原始|原有|上一版)?(?:证明正文|正文|草稿|原稿|长稿|证明稿)(?=$|或|后|再|并|才|以)/
  const enOverwrite = /\b(?:draft|proof body) (?:(?:was|has been) )?overwritten\b/i
  const enWait =
    /^(?:waiting to (?:restore|recover)|(?:waiting for|awaiting) (?:recovery|restoration) of) (?:the )?(?:original |previous )?(?:draft|proof body)\b/i
  return parts.some((part, i) => {
    const prior = parts[i - 1]
    if (!prior) return false
    return (zhWait.test(part) && zhOverwrite.test(prior)) || (enWait.test(part) && enOverwrite.test(prior))
  })
}
// A stable proof task ID may span several assignments. Match the receipt
// before proof() can attach an old job to the new attempt.
function staleDraft(task, data, job) {
  if (task?.role !== 'prover') return false
  const { tool, task_id, workspace, goal, revision, outcome } = data
  if (tool === 'proof.edit' && data.job != null && data.job_id != null && data.job !== data.job_id)
    return true
  if (job == null ? task.attempt > 1 : task.job != null && job !== task.job) return true
  if (task_id && task.key && task_id !== task.key) return true
  if (workspace && task.work?.workspace && workspace !== task.work.workspace) return true
  if (task.goal && ((goal && goal !== task.goal) || (data.task && data.task !== task.goal))) return true
  if (tool === 'proof.submit') return false // Its receipt can follow the formal decision.
  return (
    !ongoing.has(task.status) ||
    (outcome === 'success' &&
      Number.isSafeInteger(revision) &&
      revision > 0 &&
      revision < task.work?.revision)
  )
}
// Old servers can supply free text or a check flag on an inconclusive
// edit. Keep only receipt metadata for the timeline, search and summaries.
function journalEvent(event, frame) {
  const d = event.data
  const failure =
    frame.failures?.get(event.id) || (event.kind === 'resume_failed' ? failureText('failed', d.detail) : null)
  if (failure) return { ...event, data: { ...d, detail: failure.text, failure } }
  if (event.kind !== 'tool_call' || d.tool !== 'proof.edit') return event
  const { role, task, goal, job, job_id, task_id, workspace, tool, outcome, duration_ms } = d
  const data = { role, task, goal, job, job_id, task_id, workspace, tool, outcome, duration_ms }
  if (d.channel === 'python') data.channel = d.channel
  if (outcome === 'waiting' && ['confirm', 'readback'].includes(d.edit_stage)) data.edit_stage = d.edit_stage
  if (outcome === 'success') {
    if (Number.isSafeInteger(d.revision) && d.revision > 0) data.revision = d.revision
    if (typeof d.ok === 'boolean') data.ok = d.ok
    if (d.diagnostic_stage && d.ok === false) data.diagnostic_stage = true
    for (const key of ['lean_queue_ms', 'lean_hold_ms', 'writer_wait_ms']) {
      if (Number.isSafeInteger(d[key]) && d[key] >= 0) data[key] = d[key]
    }
  }
  if (outcome === 'failed' && d.error_type === 'DraftChanged') data.error_type = d.error_type
  return { ...event, data }
}
function trackProof(task, step, cutoff) {
  const { kind, data } = step
  if (kind === 'assigned') {
    delete task.work
    delete task.operation
  }
  const draft = data?.tool === 'proof.edit' || data?.tool === 'proof.submit'
  if (
    kind !== 'tool_call' &&
    kind !== 'model_request' &&
    kind !== 'delivered' &&
    !(kind === 'tool_started' && draft)
  )
    return
  const work = (task.work ??= { requests: 0, reads: 0, clipped: task.start < cutoff })
  if (kind === 'model_request') {
    work.requests++
    work.readWarn = data.read_warn === 3 ? 3 : 12
    return
  }
  work.lastEdit = kind === 'tool_call' && data.tool === 'proof.edit' ? step : null
  if (kind === 'delivered') {
    work.replanning = !data.proposed_by && (['stalled', 'handoff'].includes(data.outcome) || work.replanning)
    if (Number.isInteger(data.read_streak)) work.reads = data.read_streak
    return
  }
  const { tool, revision, preflight, ok, model_action } = data
  if (draftTools.has(tool) && data.workspace) work.workspace ??= data.workspace
  // This is the last recorded version, never a promise that it can be restored.
  if (draft) {
    if (
      kind === 'tool_call' &&
      tool === 'proof.edit' &&
      work.draft?.kind === 'tool_started' &&
      work.draft.data.tool === tool
    )
      step.trial = true
    work.draft = step
    if (tool === 'proof.edit') work.edit = step
    if (kind === 'tool_started' || data.outcome !== 'success') {
      delete work.progress
      return
    }
  }
  if (data.outcome === 'success' && draftTools.has(tool)) {
    if (Number.isSafeInteger(revision) && (revision > 0 || (tool === 'proof.read' && revision === 0)))
      work.revision = revision
    else delete work.revision
    // A later read may observe a different version. Do not relabel that
    // observation as an edit receipt or carry a number through a missing one.
    if (tool === 'proof.edit') {
      work.saved = work.revision
      work.savedAt = step.id
      delete work.blockedEdit
    } else if (tool === 'leanblock.reset') delete work.helperAt
    else if (tool !== 'proof.read') work.helperAt = step.id
  }
  if (preflight) return
  if (tool === 'lean.check' || (tool === 'proof.edit' && typeof ok === 'boolean')) work.checked = true
  if (tool !== 'lean.check' && (/^(?:lean|file|source|reference)\./.test(tool) || tool === 'proof.read')) {
    if (model_action === false || (tool === 'proof.read' && !work.requests)) return
    work.reads++
    work.lookup = step
    return
  }
  if (callFailed(data)) return
  if (tool === 'task.propose') work.replanning = true
  else work.reads = 0
  work.progress = step
}
const actions = {
  split: tr('拆分目标', 'Split goal'),
  declare: tr('登记 Lean 声明', 'Register Lean declaration'),
  declare_bundle: tr('登记 Lean 声明和辅助模块', 'Register Lean declaration and supporting modules'),
  commission: tr('确认委托范围', 'Confirm scope'),
  intake_stalled: tr('委托尚未交接', 'Handoff pending'),
  brief: tr('补充执行要求', 'Add instructions'),
  delivery_note: tr('整理交付', 'Prepare delivery'),
  delivery_note_skipped: tr('未生成交付说明', 'No delivery note generated'),
  decision: tr('请求决定', 'Request a decision'),
  invalid_action: tr('操作未通过', 'Action rejected'),
  reply: tr('回复', 'Reply'),
  turn_steered: tr('收到补充说明', 'New instructions received'),
  conflict_resolved: tr('裁决结果', 'Decision'),
}
const own = (labels, k) => Object.hasOwn(labels, k)
// Early journals omitted the actor on follow-up tool calls.
const planner = (e) =>
  e.data.role === 'manager' || e.agent?.startsWith('manager') || e.kind === 'route' ? 'manager' : 'director'

export function taskDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '—'
  if (ms < 600000) return (Math.floor(ms / 100) / 10).toFixed(1) + tr(' 秒', ' s')
  const s = Math.floor(ms / 1000),
    pad = (n) => String(n).padStart(2, '0')
  const hours = s >= 3600 ? Math.floor(s / 3600) + tr('时', 'h') : ''
  return hours + Math.floor((s / 60) % 60) + tr('分', 'm') + pad(s % 60) + tr('秒', 's')
}

export function resourceLines(counters) {
  if (!counters) return []
  const measured = (value) => Number.isSafeInteger(value) && value >= 0
  const lines = []
  const {
    queue_samples: n,
    queue_p50_ms: p50,
    queue_p95_ms: p95,
    observed_peak_mib: peak,
    inbox_windows: windows,
    inbox_wait_ms: wait,
    headroom_mib: free,
  } = counters
  if ([n, p50, p95].every(measured) && n > 0 && n <= 128 && p50 <= p95)
    lines.push(tr(`Lean 排队（最近 ${n} 次）`, `Lean queue (last ${n})`) + ` P50 ${p50} ms · P95 ${p95} ms`)
  if (measured(peak))
    lines.push(
      tr('内存采样峰值 ', 'Sampled memory peak ') +
        peak +
        ' MiB' +
        (measured(free) ? tr(' · 采样余量 ', ' · Headroom ') + free + ' MiB' : ''),
    )
  if (measured(windows) && windows > 0 && measured(wait))
    lines.push(tr(`等待运行库 ${windows} 次`, `Database waits × ${windows}`) + ` · ${wait} ms`)
  return lines
}

// Counters are computed across the journal, including pages not loaded yet.
// Suppress every head-only measurement in a historical frame.
export function activityLines(run, f, now = Date.now()) {
  const local = run.run_segment
  if (f.historical || f.integrity || !local) return []
  const lines = []
  const measured = (n) => Number.isSafeInteger(n) && n >= 0
  const read = (title, count, clock) => {
    if (!measured(count)) return
    const value = runElapsed({ clock, active: f.active }, now)
    lines.push(
      [
        title,
        tr(`模型请求 ${count} 次`, `${count} model requests`),
        value === '--:--:--' ? tr('计时不完整', 'Incomplete timing') : tr('运行 ', 'Active ') + value,
      ].join(' · '),
    )
  }
  if (['copy', 'restored'].includes(local.origin) && measured(local.through_event)) {
    read(
      local.origin === 'copy' ? tr('本副本', 'This copy') : tr('恢复后', 'Since restore'),
      local.model_calls,
      local.clock,
    )
    read(tr('含继承记录', 'Including history'), run.model_calls, run.run_clock)
  } else if (['revision', 'original'].includes(local.origin)) {
    read(
      local.origin === 'revision' ? tr('当前委托', 'This revision') : tr('本运行', 'This run'),
      local.model_calls,
      local.clock,
    )
  } else {
    return [tr('记录不完整，无法区分本次与继承用量', 'Incomplete history. Local usage is unknown.')]
  }
  if (measured(local.resumed_pause_ms) && local.resumed_pause_ms)
    lines.push(
      tr('本次已结束的暂停 ', 'Closed pauses here ') + runElapsed({ clock: { ms: local.resumed_pause_ms } }),
    )
  if (local.through_event > 0 && ['copy', 'restored'].includes(local.origin))
    lines.push(
      tr(`E${local.through_event} 及之前为继承记录`, `History inherited through E${local.through_event}`),
    )
  if (!f.active && measured(local.through_event)) {
    const last = run.events?.findLast((e) => e.kind === 'state' || e.kind === 'start')
    if (
      last?.kind === 'state' &&
      last.id > local.through_event &&
      last.data?.state &&
      last.data.state === run.state
    ) {
      const sample = resourceLines(last.data.resource_sample)
      if (sample.length) lines.push(tr('最后运行段', 'Last session'), ...sample)
    }
  }
  return lines
}

// elapsedMs ends at the last event, not at the time the browser received it.
// Stay one poll behind it while running. A receipt always wins over the estimate.
export function taskClock(previous, elapsedMs, age, now, delay) {
  if (age != null) return { value: Math.max(0, elapsedMs + age - delay) }
  if (!previous || previous.value >= elapsedMs || !delay) return { value: elapsedMs }
  const from = previous.from ?? previous.value,
    stop = previous.stop ?? now
  const progress = Math.min(1, (now - stop) / Math.min(320, elapsedMs - from))
  return { from, stop, value: from + (elapsedMs - from) * progress }
}

// The journal needs a complete result immediately. The proof inspector can
// yield between batches, then share the very same result with the journal.
export function flow(run, f, steps = flowSteps(run, f)) {
  let result
  do result = steps.next()
  while (!result.done)
  return result.value
}
export function* flowSteps(run, f, batch = Infinity) {
  // Read only this frame's prefix. In particular, run.jobs contains final
  // agents, outcomes and summaries which can be in the future during replay.
  const tasks = [],
    turns = new Map(),
    jobs = new Map(),
    byGoal = new Map(),
    byId = new Map()
  const joint = new Map()
  const alternatives = new Map()
  const changes = []
  const last = f.events.at(-1)?.id
  const clocks = new Map()
  // Complete runs and their replay prefixes already have a direct ID index.
  // Older or clipped logs can be sparse. Only build a map for those.
  let sparse
  function eventAt(id) {
    const e = f.events[id - 1]
    if (e?.id === id) return e
    sparse ??= new Map(f.events.map((row) => [row.id, row]))
    return sparse.get(id)
  }
  const cutoff = run.events_truncated ? run.events[0]?.id : undefined
  const valid = (ms) => Number.isFinite(ms) && ms >= 0
  function span(from, to) {
    // The prefix seeds roles and queue state, but may omit whole pauses.
    if (!from || !to || from.id < cutoff) return
    const ms = Date.parse(to.time) - Date.parse(from.time)
    if (valid(ms)) return ms
  }
  // Measure disjoint intervals of this task. A parked proof can be resumed
  // hours later, possibly after several restarts and a change of worker.
  function begin(task, e) {
    clocks.get(task).since ??= e
    delete task.halt
  }
  function finishPhase(task, e) {
    const clock = clocks.get(task)
    if (!clock.phase) return
    const ms = span(clock.phase, e)
    if (valid(ms)) {
      clock.phase.ms = ms
      if (clock.phase.kind === 'task_queued') task.queueMs = (task.queueMs || 0) + ms
    }
    delete clock.phase
  }
  function finish(task, e) {
    const clock = clocks.get(task)
    if (!clock.since) return
    finishPhase(task, e)
    const ms = span(clock.since, e)
    task.elapsedMs = valid(ms) && valid(task.elapsedMs) ? task.elapsedMs + ms : null
    clocks.set(task, {})
  }
  function suspend(task, e, state, detail) {
    task.halt = { state, detail: detail || '', phase: task.status }
    if (state === 'failed' || state === 'interrupted') task.halt.event = e.id
    task.status = state
    task.end = e.id
    finish(task, e)
  }
  let verifier,
    checkpoint,
    settled,
    started = false,
    admissions = 0
  function create(e, role, title, agent = e.agent || role, goal = null, job = null) {
    const task = {
      id: 'task-' + e.id,
      agent,
      role,
      goal,
      job,
      title,
      summary: '',
      start: e.id,
      end: e.id,
      status: 'running',
      active: false,
      events: [],
      elapsedMs: 0,
    }
    clocks.set(task, { since: e })
    if (e.data.task_id && !['system', 'user'].includes(role)) {
      task.key = e.data.task_id
      byId.set(task.key, task)
    }
    tasks.push(task)
    return task
  }
  function add(task, e, label, detail = '', status) {
    task.end = e.id
    if (status) task.status = status
    if (detail) task.summary = detail
    const step = { ...e, label, detail: detail || '' },
      clock = clocks.get(task)
    task.events.push(step)
    if (task.role === 'prover' && !task.alternativeJob) trackProof(task, step, cutoff)
    // Older runs could poll indefinitely without ever registering a mandate.
    // Keep every receipt in the replay, even when the journal folds the sequence.
    if (task.key === 'owner:intake') {
      if (step.kind === 'tool_call' && own(intakeQueries, step.data.tool) && !callFailed(step.data)) {
        const reads = (task.queries ??= { total: 0, consecutive: 0, counts: new Map() })
        reads.total++
        reads.consecutive++
        reads.counts.set(label, (reads.counts.get(label) || 0) + 1)
      } else if (task.queries && ['tool_call', 'commission', 'decision', 'invalid_action'].includes(e.kind))
        task.queries.consecutive = 0
    }
    if ((e.kind === 'tool_call' || e.kind === 'batch_checked') && valid(e.data.duration_ms))
      step.ms = e.data.duration_ms
    if (e.kind === 'task_preparing' || e.kind === 'task_queued' || e.kind === 'dispatch_wait') {
      finishPhase(task, e)
      clock.phase = step
    }
    if (e.kind === 'model_request' || e.kind === 'chat_request') {
      finishPhase(task, e)
      if (task.repair) step.repair = task.repair
      clock.request = step
    }
    if (['conditional_checking', 'applying', 'acceptance_started', 'tool_started'].includes(e.kind))
      clock.check = step
    if (
      clock.check &&
      [
        'conditional',
        'accepted',
        'rejected',
        'awaiting_review',
        'verified',
        'partial_verified',
        'tool_call',
      ].includes(e.kind) &&
      (e.kind !== 'tool_call' || e.data.tool === 'verify.run')
    ) {
      const ms = span(clock.check, e)
      if (valid(ms)) clock.check.ms = ms
      delete clock.check
    }
    return step
  }
  function notice(e, role, title, detail, status = 'completed') {
    add(create(e, role, title), e, title, detail, status)
  }
  function turn(e, role, title) {
    if (e.data.task_id) return byId.get(e.data.task_id) || create(e, role, title)
    const name = e.agent || role
    if (!turns.has(name)) turns.set(name, create(e, role, title))
    return turns.get(name)
  }
  function proof(e, goal, job) {
    // A handover may omit task_id until a subsequent step. Once known,
    // the new job takes precedence over its predecessor's reused card ID.
    const key = e.data.task_id
    const match = byId.get(key)
    let task = jobs.get(job) || match || byGoal.get(goal)
    if (task && key && !task.key && task.job === job && task.goal === goal && job != null) {
      task.key = key
      byId.set(key, task)
    }
    if (!match && task && task.job != null && job != null && task.job !== job) task = null
    if (!task || (!match && e.kind === 'assigned')) {
      const negative = run.goals?.[goal]?.refutes
      task = create(
        e,
        'prover',
        negative ? tr('检验反例', 'Check counterexample') : tr('证明命题', 'Prove claim'),
        e.agent || e.data.author || 'prover',
        goal,
        job,
      )
      if (goal) byGoal.set(goal, task)
    }
    if (job != null) {
      jobs.set(job, task)
      task.job = job
    }
    return task
  }
  // Some older sessions had no dedicated worker. A Director could switch
  // roles and take the proof turn immediately after assigning it.
  function proofTurn(e, key) {
    const task = byGoal.get(key)
    return (
      e.data.role === 'prover' ||
      e.agent?.startsWith('worker-') ||
      e.agent?.startsWith('prover:') ||
      (task && task.agent === e.agent && ongoing.has(task.status))
    )
  }
  function schedule(task, e) {
    begin(task, e)
    task.status = own(taskPhase, e.kind) ? taskPhase[e.kind] : 'ready'
    task.order = e.id
    // Owner messages have an absolute rank, ahead of even aged work.
    task.rank = e.data.priority < 0 ? -1 : admissions + (e.data.priority ?? 3) * (run.max_agents || 4)
    task.end = e.id
    if (e.data.parent_task_id) task.parent = byId.get(e.data.parent_task_id)?.id
  }
  // Only link retries in the displayed prefix and for the same candidate.
  // A later proof of a new revision must not validate this batch retroactively.
  const rechecks = new Map()
  function candidate(goal, job, revision) {
    if (job == null || revision == null) return
    const item = rechecks.get(goal)
    if (!item || (item.job === job && item.revision === revision)) return item
    item.status = tr('候选已更新', 'Candidate changed')
    delete item.task
    rechecks.delete(goal)
  }
  function applying(d, task) {
    if (!d.checkpoint || d.job == null || d.revision == null) return
    const item = candidate(d.goal, d.job, d.revision)
    const group = checkpoint?.call === d.checkpoint ? checkpoint : null
    if (item) {
      item.call = d.checkpoint
      item.task = group?.id || task.id
      item.status = tr('复核中', 'Rechecking')
    }
    if (group) {
      group.members.set(d.goal, item || { job: d.job, revision: d.revision })
    }
  }
  // One shared verification, with per-Prover receipts kept for the history.
  // A clipped log may have only a final receipt. Never invent earlier steps.
  function publication(e) {
    const d = e.data,
      receipt = e.kind === 'checkpoint_verified'
    if (!d.call_id) return
    if (receipt && rechecks.size) {
      for (const goal of d.goals || []) {
        const item = rechecks.get(goal)
        if (item?.call !== d.call_id) continue
        if (d.outcome === 'success') {
          item.status = tr('已通过', 'Verified')
          rechecks.delete(goal)
        } else item.status = batchResult[d.disposition] || tr('待复核', 'Awaiting recheck')
      }
    }
    if (checkpoint?.call !== d.call_id) {
      if (!Array.isArray(d.goals) || d.goals.length < 2) return
      checkpoint = create(
        e,
        'system',
        tr('联合核验 ', 'Batch verification ') +
          d.goals.length +
          tr(' 项', d.goals.length === 1 ? ' item' : ' items'),
        'system:verifier',
      )
      checkpoint.call = d.call_id
      checkpoint.batch = d.goals
      checkpoint.members = new Map()
      checkpoint.key = 'prove:' + d.goals[0]
    }
    const t = checkpoint,
      previous = t.events.at(-1)
    if (!receipt) {
      const phase = e.kind === 'checkpoint_started' ? 'prepare' : d.phase
      if (!own(phases, phase) || t.phase === phase) return
      if (previous) previous.ms = span(previous, e)
      t.phase = phase
      add(t, e, phases[phase], '', 'applying').phase = phase
      return
    }
    const timing = { prepare: d.snapshot_ms, verify: d.detached_ms, publish: d.publish_ms }
    for (const step of t.events) if (valid(timing[step.phase])) step.ms = timing[step.phase]
    const ok = d.outcome === 'success',
      interrupted = d.disposition === 'preserve' && !d.error_type
    const label = ok
      ? tr('核验通过', 'Verified')
      : interrupted
        ? tr('核验中断', 'Verification interrupted')
        : own(batchIssue, d.error_type)
          ? batchIssue[d.error_type]
          : tr('核验未通过', 'Verification failed')
    let detail = ''
    if (!ok && !interrupted) {
      const phase = phases[d.phase || t.phase]
      const isolate = d.disposition === 'isolate'
      detail = [
        phase,
        d.error_type,
        d.detail,
        isolate &&
          tr(
            '联合结果不判定单项，见各项复核进展。',
            'The batch result does not determine individual outcomes. See the separate checks.',
          ),
      ]
        .filter(Boolean)
        .join('\n')
      if (isolate) {
        t.rechecks = t.members
        for (const [goal, item] of t.members) rechecks.set(goal, item)
      }
    }
    delete t.members
    add(t, e, label, detail, ok ? 'accepted' : interrupted ? 'interrupted' : 'failed')
    finish(t, e)
    if (valid(d.duration_ms)) t.elapsedMs = d.duration_ms
    settled = t
    checkpoint = null
  }
  let remaining = batch
  for (const raw of f.events) {
    const e = journalEvent(raw, f)
    if (!remaining) {
      yield
      remaining = batch
    }
    remaining--
    const { kind: k, data: d, agent } = e,
      key = d.goal || d.task,
      job = d.job ?? d.job_id
    const receiptKind = f.receiptNotes?.get(e)
    if (receiptKind) {
      // Extra rows belong to the history, not to the current attempt,
      // its elapsed time, verification summary or last saved revision.
      const origin = jobs.get(job)
      const row = origin && (!key || origin.goal === key) ? origin : byGoal.get(key)
      if (row) {
        const label =
          receiptKind === 'previous'
            ? tr('旧分工回执', 'Previous assignment receipt')
            : receiptKind === 'duplicate'
              ? tr('重复回执', 'Duplicate receipt')
              : tr('回执归属待确认', 'Unmatched receipt')
        const number = receiptKind !== 'unknown' && Number.isSafeInteger(job) ? ' #' + job : ''
        row.receiptNotes ??= []
        row.receiptNotes.push({ ...e, kind: 'receipt_note', label: label + number, data: {} })
      }
      continue
    }
    let current = byId.get(d.task_id)
    if (
      (k === 'tool_call' || k === 'tool_started') &&
      (draftTools.has(d.tool) || d.tool === 'proof.submit') &&
      (e.id < cutoff || staleDraft(current || jobs.get(job) || byGoal.get(key), d, job))
    )
      continue
    const alt = alternativeGoal(d)
    if (alt) {
      // Admission is opportunistic. A refused ticket creates no waiting task.
      if (k === 'task_queued') continue
      if (k === 'model_request') {
        admissions++
        const task = create(e, 'manager', tr('备选证明', 'Alternative proof'), agent, alt)
        task.alternativeJob = d.alternative_job
        alternatives.set(d.alternative_job, task)
        add(task, e, tr('尝试备选路线', 'Try another route'))
        continue
      }
      if (k === 'alternative_ready' || k === 'alternative_skipped') {
        if (current && current.alternativeJob === job) {
          add(
            current,
            e,
            k === 'alternative_ready' ? tr('候选就绪', 'Candidate ready') : tr('已跳过', 'Skipped'),
            d.reason,
            'completed',
          )
          finish(current, e)
          byId.delete(d.task_id)
        }
        continue
      }
    }
    if (
      current &&
      !ongoing.has(current.status) &&
      (isManager(current.role) || current.role === 'owner') &&
      (own(taskPhase, k) || k === 'model_request' || k === 'chat_request')
    ) {
      // Managers and Owner reuse conversations across independent tasks.
      byId.delete(d.task_id)
      current = null
    }
    if (k === 'conflict_detected' || k === 'conflict_resolved')
      for (const goal of d.goals || []) {
        const task = byGoal.get(goal)
        if (task?.status === 'delivered' && k === 'conflict_detected')
          add(task, e, statusName.contested, d.reason, 'contested')
        if (task?.status === 'contested' && k === 'conflict_resolved')
          add(task, e, tr('裁决结果', 'Decision'), d.text, 'delivered')
      }
    if (k === 'brief' && d.operation === 'replan') {
      notice(
        e,
        'system',
        tr('已收到重新规划请求', 'Replan requested'),
        d.goal || tr('全部受阻分支', 'All blocked branches'),
      )
    } else if (k === 'resume_failed') {
      notice(
        e,
        'system',
        d.operation === 'replan'
          ? tr('重新规划未启动', 'Replan failed to start')
          : tr('恢复运行失败', 'Resume failed'),
        d.detail,
        'failed',
      )
    } else if (k === 'brief_status' && d.operation === 'replan') {
      const applied = d.status === 'applied'
      notice(
        e,
        'system',
        applied ? tr('已启动重新规划', 'Replanning started') : tr('未执行重新规划', 'Replan skipped'),
        d.detail,
        applied ? 'completed' : 'blocked',
      )
    } else if (k === 'start') {
      admissions = 0
      joint.clear()
      settled = null
      if (checkpoint) {
        suspend(checkpoint, e, 'interrupted')
        checkpoint = null
      }
      if (started || byId.size || run.events_truncated) {
        for (const task of byId.values()) {
          if (task.role === 'prover' && (task.halt || ongoing.has(task.status))) {
            const phase = task.halt?.phase || task.status
            if (!task.halt) finish(task, eventAt(task.end))
            begin(task, e)
            if (['delivered', 'applying', 'contested'].includes(phase)) task.status = phase
            else schedule(task, e)
          } else if (ongoing.has(task.status)) task.status = 'interrupted'
        }
        notice(
          e,
          'user',
          d.recheck
            ? tr('请求重验已有成果', 'Request recheck of existing results')
            : tr('继续原运行', 'Resume existing run'),
          d.recheck ? tr('本地重验无需新增请求', 'Local recheck needs no new requests') : '',
        )
      }
      started = true
    } else if (k === 'dispatch_wait') {
      // A hold is an interval within an assigned job, not a model ticket.
      // Never infer a job from the goal alone (retries reuse the task ID).
      if (current?.status !== 'ready' || job == null || current.job !== job || current.goal !== key) continue
      if (d.status === 'released') {
        const wait = clocks.get(current).phase
        if (
          wait?.kind !== 'dispatch_wait' ||
          wait.data.pending_job !== d.pending_job ||
          wait.data.conflict !== d.conflict ||
          wait.data.resource !== d.resource
        )
          continue
        finishPhase(current, e)
        if (valid(d.duration_ms)) wait.ms = d.duration_ms
      } else if (d.status === 'waiting' && own(dispatchReasons, d.conflict)) {
        const label =
          d.conflict === 'capacity' && own(capacityReasons, d.resource)
            ? capacityReasons[d.resource]
            : dispatchReasons[d.conflict]
        add(current, e, label).detail = d.resource || d.detail || ''
      }
    } else if (k === 'interface_repaired' && jobs.has(job)) {
      add(jobs.get(job), e, branchEvents[k], d.detail)
    } else if (own(branchEvents, k)) {
      // A single checkpoint can release an entire chain of ancestor blocks.
      const previous = tasks.at(-1),
        label = branchEvents[k]
      const grouped =
        (k === 'branch_reopened' || k === 'interface_repaired') &&
        previous?.events.at(-1)?.kind === k &&
        previous.end === e.id - 1
      const t = grouped ? previous : create(e, 'system', label, agent, key)
      add(
        t,
        e,
        label,
        d.detail,
        k === 'route_wait' ? 'waiting' : k === 'route_discarded' ? 'interrupted' : 'completed',
      )
      if (grouped) {
        t.goal = null
        t.title =
          k === 'interface_repaired'
            ? tr(`修复 ${t.events.length} 项声明环境`, `Repaired ${t.events.length} declaration environments`)
            : tr(`恢复 ${t.events.length} 个分支`, `Branches resumed ${t.events.length}`)
      }
    } else if (k === 'reference_requested') {
      if (current && ongoing.has(current.status)) {
        current.operation = tools['reference.acquire']
        current.status = 'processing'
      }
    } else if (k === 'reference_result') {
      // A late or clipped receipt must not resurrect the requesting turn.
      const live = current && ongoing.has(current.status)
      const task = live ? current : create(e, 'system', tools['reference.acquire'], 'system:runtime', d.goal)
      delete task.operation
      const ready = d.status === 'ready',
        ambiguous = d.status === 'ambiguous'
      const label = ready
        ? d.existing
          ? tr('已在库', 'Already in library')
          : tr('已入库', 'Added to library')
        : ambiguous
          ? tr('待确认', 'Awaiting confirmation')
          : tr('获取失败', 'Retrieval failed')
      const step = add(task, e, tr('参考文献 ', 'Paper ') + label, d.detail)
      if (valid(d.duration_ms)) step.ms = d.duration_ms
      if (!live) {
        task.title = step.label
        task.status = ready ? 'completed' : ambiguous ? 'waiting' : 'failed'
        finish(task, e)
        task.elapsedMs = step.ms ?? null
      }
    } else if (k === 'doctor_requested' || k === 'doctor_decision') {
      const requested = k === 'doctor_requested'
      const task = (!requested && current) || create(e, 'doctor', plans.diagnose, agent, d.goal)
      if (requested) add(task, e, tr('请求诊断', 'Request diagnosis'), d.detail || d.reason)
      else {
        const label = own(diagnoses, d.decision)
          ? diagnoses[d.decision]
          : tr('未取得诊断', 'No diagnosis available')
        add(task, e, label, d.detail, own(diagnoses, d.decision) ? 'completed' : 'failed')
        finish(task, e)
        byId.delete(d.task_id)
      }
    } else if (k === 'proof_batch' && d.goals?.length) {
      const task = proof(e, key, job)
      for (const goal of d.goals) joint.set(goal, task)
      task.mode = d.mode
      add(
        task,
        e,
        (d.mode === 'solo' ? tr('整组直证', 'Direct proof of full group') : tr('分组证明', 'Grouped proof')) +
          ' ' +
          d.goals.length +
          tr(' 项', d.goals.length === 1 ? ' item' : ' items'),
      )
    } else if (k === 'batch_checking') {
      const task = current || byGoal.get(key)
      if (task) task.status = 'checking'
    } else if (k === 'batch_checked') {
      const task = current || byGoal.get(key)
      const n = d.failed?.length
      if (task)
        add(
          task,
          e,
          d.ok
            ? tr('联合试编译通过', 'Batch compilation passed')
            : n
              ? tr('试编译 ', 'Trial compilation ') + n + tr(' 项待修正', ' to fix')
              : tr('联合试编译未通过', 'Batch compilation failed'),
          '',
          'processing',
        )
    } else if (k === 'proof_handoff') {
      const task = current || byGoal.get(key)
      if (task && d.reason !== 'invalid_output')
        add(
          task,
          e,
          d.to === 'grouped'
            ? tr('拆分证明组', 'Split proof group')
            : tr('交由 Manager 处理', 'Hand off to Manager'),
          d.detail,
        )
      for (const goal of d.goals || []) joint.delete(goal)
    } else if (own(taskPhase, k)) {
      if (!d.task_id) continue
      const task =
        current ||
        (proofTurn(e, key)
          ? proof(e, key, job)
          : turn(e, d.role, own(plans, d.task) ? plans[d.task] : tr('处理请求', 'Handle request')))
      if (d.goal) task.goal = d.goal
      // The common preparation starts before the group has finished opening
      // its Lean workspace. A fallback can prepare a member individually.
      if (k === 'task_preparing' && d.role === 'prover') {
        const lead = d.group && byGoal.get(d.group)
        if (lead) joint.set(key, lead)
        else joint.delete(key)
      }
      if (k !== 'task_ready' || task.status !== 'ready') add(task, e, statusName[taskPhase[k]])
      schedule(task, e)
    } else if (k === 'task_finished') {
      if (current) {
        current.end = e.id
        if (d.goal) current.goal = d.goal
        const failure = d.detail || d.reason || d.error_type
        if (d.status === 'paused' && d.reason) suspend(current, e, 'paused', d.reason)
        else {
          if (!['waiting', 'paused'].includes(current.status)) current.status = d.status || 'completed'
          if (current.status === 'failed' && failure) add(current, e, tr('任务失败', 'Task failed'), failure)
          finish(current, e)
        }
      }
    } else if (k === 'budget_exhausted' && d.reason) {
      // Legacy journals closed a queue refusal (and its enclosing Manager
      // when Doctor was called inline) as failed. Require contiguous receipts.
      const failed = (id) => {
        const row = eventAt(id)
        if (row?.kind !== 'task_finished') return
        const { task_id, status, detail, reason, error_type } = row.data
        if (status !== 'failed' || detail || reason || error_type) return
        const task = byId.get(task_id)
        if (task?.status === 'failed' && task.end === id) return task
      }
      const outer = failed(e.id - 1)
      if (!outer) continue
      let queued = outer
      if (isManager(outer.role) && outer.events.at(-1)?.kind === 'task_preparing') {
        const doctor = failed(e.id - 2)
        if (doctor?.role !== 'doctor' || !outer.goal || doctor.goal !== outer.goal) continue
        queued = doctor
      }
      const ticket = queued.events.at(-1)
      if (ticket?.kind !== 'task_queued' || ticket.id !== queued.end - 1) continue
      suspend(queued, eventAt(queued.end), 'paused', d.reason)
      if (outer !== queued) suspend(outer, eventAt(outer.end), 'paused', d.reason)
    } else if (k === 'state' && own(halt, d.state)) {
      const issue = quotaIssue(d.state, d.detail)
      const answered =
        f.refutationDelivery &&
        d.state === f.state &&
        !f.events.some((event) => event.id > e.id && (event.kind === 'start' || event.kind === 'state'))
      const skipped = tasks.at(-1)
      if (answered) notice(e, 'system', tr('交付含已证伪目标', 'Delivery includes refuted targets'), d.detail)
      else if (d.failure)
        notice(
          e,
          'system',
          d.failure.recovered
            ? tr('运行已恢复', 'Run resumed')
            : d.failure.kind === 'protocol'
              ? tr('Codex CLI 不兼容', 'Incompatible Codex CLI')
              : halt[d.state],
          d.failure.text,
          d.state,
        )
      else if (
        d.state === 'blocked' &&
        skipped?.events.at(-1)?.kind === 'partial_unchanged' &&
        skipped.summary === d.detail
      )
        add(skipped, e, halt[d.state], d.detail, d.state)
      else
        notice(
          e,
          'system',
          issue
            ? tr('额度读取失败', 'Quota unavailable')
            : budgetStop(d.state, d.detail)
              ? tr('预算暂停', 'Paused at budget limit')
              : halt[d.state],
          issue || (budgetStop(d.state, d.detail) ? budgetMessage(d.detail, true) : d.detail),
          d.state,
        )
      for (const task of new Set([...turns.values(), ...byGoal.values(), ...byId.values()])) {
        if (ongoing.has(task.status) || (task.status === 'interrupted' && !task.halt))
          suspend(task, e, d.state, d.detail)
      }
      turns.clear()
      if (verifier) {
        suspend(verifier, e, d.state, d.detail)
        verifier = null
      }
      if (checkpoint) {
        suspend(checkpoint, e, d.state, d.detail)
        checkpoint = null
      }
    } else if (k === 'budget_changed') {
      notice(e, 'user', tr('调整运行预算', 'Adjust budget'), d.detail)
    } else if (k === 'concurrency_changed') {
      const changes = []
      if (d.previous !== d.max_agents) changes.push(`${tr('模型 ', 'Model ')}${d.previous} → ${d.max_agents}`)
      if (d.previous_lean_slots !== d.lean_slots)
        changes.push(
          `Lean ${d.previous_lean_slots || tr('自动', 'Auto')} → ${d.lean_slots || tr('自动', 'Auto')}`,
        )
      notice(e, 'user', tr('调整并发', 'Adjust concurrency'), changes.join(' '))
    } else if (k === 'mode_changed') {
      notice(
        e,
        'user',
        tr('切换运行模式', 'Change run mode'),
        [d.previous, d.mode]
          .map((k) => runModes[k]?.label || (k === 'solve' ? tr('攻坚（旧版）', 'Solve (legacy)') : ''))
          .filter(Boolean)
          .join(' → '),
      )
    } else if (k === 'control') {
      notice(
        e,
        'user',
        {
          pause: tr('请求暂停', 'Pause requested'),
          stop: tr('请求停止', 'Stop requested'),
          drain: tr('当前任务交接后暂停', 'Pause after handoff'),
        }[d.request] || tr('调整运行', 'Adjust run'),
      )
    } else if (k === 'message' || k === 'decision_resolved') {
      notice(
        e,
        'user',
        k === 'message' ? tr('补充说明', 'Additional instructions') : tr('已答复决定', 'Decision submitted'),
        d.text || d.note,
      )
    } else if (k === 'checkpoint_started' || k === 'checkpoint_phase' || k === 'checkpoint_verified') {
      publication(e)
    } else if (
      !d.checkpoint &&
      rechecks.has(key) &&
      (k === 'integration_started' || k === 'integration_failed' || k === 'integrated')
    ) {
      // An isolated ready draft goes through ordinary proof.submit instead of
      // a second checkpoint. Its integration receipt still identifies the draft.
      const item = candidate(key, job, d.revision)
      if (item) {
        item.task = jobs.get(job)?.id
        item.status =
          k === 'integrated'
            ? tr('已写入', 'Published')
            : k === 'integration_failed'
              ? tr('未写入', 'Not published')
              : tr('复核中', 'Rechecking')
        if (k === 'integrated') rechecks.delete(key)
      }
    } else if (
      k === 'partial_started' ||
      k === 'acceptance_started' ||
      (k === 'tool_started' && d.tool === 'verify.run')
    ) {
      if (!verifier) {
        const title =
          k === 'partial_started'
            ? tr('重验已有成果', 'Recheck existing results')
            : k === 'acceptance_started'
              ? tr('整体验收', 'Final review')
              : tr('核验已交回的证明', 'Verify submitted proofs')
        verifier = create(e, 'system', title, agent || 'system:verifier')
        add(verifier, e, title)
      }
      if (k === 'tool_started') verifier.call = d.call_id
    } else if (
      verifier &&
      k === 'tool_call' &&
      d.tool === 'verify.run' &&
      !d.checkpoint &&
      d.outcome === 'success' &&
      d.ok !== false
    ) {
      // A direct submission can complete without a separate "verified" event.
      // Do not infer a proof from a successful RPC alone.
      if (
        (verifier.call && d.call_id === verifier.call) ||
        (!verifier.call &&
          !d.call_id &&
          run.example_through >= e.id &&
          run.delivery?.accepted &&
          !run.integrity)
      )
        verifier.receipt = e
    } else if (verifier && k === 'state' && d.state === 'completed') {
      if (verifier.receipt) {
        add(verifier, verifier.receipt, tr('核验通过', 'Verification passed'), '', 'accepted')
      } else verifier.status = 'incomplete'
      verifier = null
    } else if (k === 'verification_progress') {
      const labels = {
        build: tr('构建工程', 'Build project'),
        audit: tr('内核审计', 'Kernel audit'),
        downstream: tr('下游调用', 'Downstream use'),
        consistency: tr('一致性检查', 'Consistency check'),
        retry: tr('准备续验', 'Prepare to resume verification'),
      }
      if (!own(labels, d.phase)) continue
      const reasons = {
        heartbeat: tr('合批达到心跳上限', 'Batch heartbeat limit'),
        lean: tr('合批未通过', 'Batch check failed'),
        evidence: tr('缺少合批依据', 'Missing batch evidence'),
        unmapped: tr('合批输出无法定位', 'Unmapped batch output'),
        changed: tr('合批输出有变化', 'Batch output changed'),
      }
      verifier ??= create(e, 'system', tr('Lean 核验', 'Lean verification'), 'system:verifier')
      if (d.partial) verifier.title = tr('重验已有成果', 'Recheck existing results')
      const prev = verifier.events.at(-1)
      const info =
        d.phase === 'retry'
          ? d.detail
          : [
              d.limit_s && tr('时限 ', 'Time limit ') + taskDuration(d.limit_s * 1000),
              d.isolated && tr('独立 ', 'Isolated ') + d.isolated,
              d.batches && tr(`合批 ${d.batches} 组`, `Batches ${d.batches}`),
              d.resumed &&
                tr('续验 ', 'Resumed ') + d.resumed + tr(' 项', d.resumed === 1 ? ' item' : ' items'),
              d.fallback &&
                (own(reasons, d.fallback_reason) ? reasons[d.fallback_reason] + tr('，', ', ') : '') +
                  tr(`逐项复核 ${d.fallback} 项`, `Recheck individually ${d.fallback}`),
              d.rechecking &&
                tr('拆回 ', 'Split out ') + d.rechecking + tr(' 项', d.rechecking === 1 ? ' item' : ' items'),
            ]
              .filter(Boolean)
              .join(' ')
      if (
        prev?.kind === 'verification_progress' &&
        prev.data.phase === d.phase &&
        prev.data.attempt === d.attempt
      ) {
        prev.detail = info
        verifier.end = e.id
      } else {
        if (prev?.kind === 'verification_progress') prev.ms = span(prev, e)
        add(verifier, e, labels[d.phase], info).phase = d.phase
      }
      verifier.phase = d.phase
      verifier.audit = d
      verifier.summary = ''
    } else if (
      k === 'verified' ||
      k === 'partial_verified' ||
      (k === 'tool_call' && d.tool === 'verify.run' && !d.checkpoint && d.outcome === 'failed')
    ) {
      const label =
        k === 'verified'
          ? tr('整体验收通过', 'Final review passed')
          : k === 'partial_verified'
            ? tr('已核验可交付部分', 'Partial delivery verified')
            : tr('验收失败', 'Final review failed')
      verifier ??= create(
        e,
        'system',
        tr('核验已交回的证明', 'Verify submitted proofs'),
        agent || 'system:verifier',
      )
      const prev = verifier.events.at(-1)
      if (prev?.kind === 'verification_progress') prev.ms = span(prev, e)
      if (k === 'tool_call' && d.error_type === 'Halt') {
        // The following state event distinguishes a pause from a stop.
        add(verifier, e, tr('核验中断', 'Verification interrupted'))
        suspend(verifier, e, 'interrupted')
        continue
      }
      const limited = d.error_type === 'VerificationLimit'
      add(
        verifier,
        e,
        limited ? tr('核验受阻', 'Verification blocked') : label,
        d.detail || (limited ? tr('达到核验资源限制', 'Verification resource limit reached') : ''),
        limited ? 'blocked' : k === 'tool_call' ? 'failed' : 'accepted',
      )
      verifier = null
    } else if (k === 'conflict_detected' || k === 'lean_serialized') {
      notice(
        e,
        'system',
        k === 'conflict_detected'
          ? tr('检测到声明冲突', 'Declaration conflict detected')
          : tr('依次进行 Lean 试检查', 'Run Lean checks sequentially'),
        d.reason,
      )
    } else if (k === 'manager_state' || k === 'issue_opened' || issueOutcome(e)) {
      changes.push(e)
    } else if (k === 'candidate_skipped') {
      const task = jobs.get(job) || current
      if (task) add(task, e, tr('跳过重复草稿', 'Skipped duplicate draft'), d.detail)
    } else if (k === 'interfaces_refreshed') {
      const task = current || turns.get(agent)
      if (task) add(task, e, tr('检查其他分支新发布的定义', 'Check new definitions from other branches'))
    } else if (k === 'replanned' || k === 'route') {
      const title =
        k === 'route' && !(d.version > 1)
          ? tr('规划证明路线', 'Plan a proof')
          : tr('调整证明路线', 'Revise proof route')
      const task = current || turns.get(agent) || create(e, planner(e), title, agent || planner(e), key)
      task.title = title
      task.goal = key
      const label = k === 'route' ? title + ' v' + d.version : title
      add(task, e, label, d.via || d.detail, current ? undefined : 'completed')
    } else if (k === 'refuted' && refutationEvent(d)) {
      const task =
        byGoal.get(key + '-refutation') ||
        create(e, 'system', tr('证伪记录', 'Refutation recorded'), 'system:verifier', key)
      add(
        task,
        e,
        tr('证伪记录', 'Refutation recorded'),
        d.detail,
        task.role === 'prover' ? 'accepted' : 'completed',
      )
    } else if (k === 'alternative_checked') {
      const task = current || jobs.get(job)
      if (task)
        add(
          task,
          e,
          d.ok
            ? tr('备选试检通过', 'Alternative passed trial check')
            : tr('备选试检未通过', 'Alternative failed trial check'),
        )
    } else if (k === 'candidate_rechecked') {
      add(proof(e, key, job), e, tr('已核对同批新增文件', 'New files in batch checked'))
    } else if (k === 'condition_closed') {
      add(
        proof(e, key, job),
        e,
        tr('逻辑闭合', 'Proof closed'),
        tr('等待阶段核验', 'Waiting for checkpoint verification'),
      )
    } else if (k === 'caller_failed') {
      notice(e, 'system', tr('下游调用失败', 'Downstream use failed'), d.detail, 'failed')
    } else if (own(proofSteps, k)) {
      const previous = byGoal.get(key),
        previousId = previous?.job
      if (!['proving', 'building'].includes(k)) joint.delete(key)
      // The plan turn's reply can follow assignment. It is not an extra
      // concurrent task alongside the workers it just dispatched.
      const plan = turns.get('manager') || turns.get('director')
      if (k === 'assigned' && plan) {
        plan.title = tools['task.assign']
        plan.status = 'completed'
      }
      const task = proof(e, key, job)
      if (previous && previous === task && previousId != null && previousId !== job && k !== 'assigned') {
        // Promotion can reuse a task card without another assigned event.
        // Keep its timeline, not the preceding worker's draft or outcome.
        task.takeover = e.id
        task.attempt = (task.attempt || 0) + 1
        task.summary = ''
        delete task.work
        delete task.operation
      }
      if (previous && task !== previous && previous.job !== job && ongoing.has(previous.status)) {
        finish(previous, e)
        previous.status = 'superseded'
      }
      if (k === 'applying') applying(d, task)
      // Individual acknowledgements follow the publication receipt. Keep its
      // summary above them without adding acknowledgement time to Lean's.
      if (
        settled?.status === 'accepted' &&
        ['accepted', 'awaiting_review'].includes(k) &&
        task.events.at(-1)?.data.checkpoint === settled.call
      )
        settled.end = e.id
      const detail = k === 'assigned' ? d.instruction : d.detail
      if (ongoing.has(k)) begin(task, e)
      if (k === 'assigned') {
        task.attempt = (task.attempt || 0) + 1
        task.agent = agent || task.agent
      }
      let step = recoveredAcceptance(e) ? restoredReceipt : proofSteps[k]
      if (k === 'invalidated' && run.goals?.[key]?.refutes)
        step = tr('反例核验已失效', 'Counterexample check invalidated')
      if (d.handoff)
        step = k === 'assigned' ? tr('重新分组', 'Regroup') : tr('移交规划', 'Hand off to planning')
      else if (k === 'assigned' && task.attempt > 1)
        step = tr(`第 ${task.attempt} 次尝试`, `Attempt ${task.attempt}`)
      else if (k === 'delivered' && ['stalled', 'handoff'].includes(d.outcome))
        step = tr('交回任务', 'Task returned')
      else if (k === 'rejected' && d.outcome === 'stalled') step = tr('请求复核', 'Review requested')
      else if (k === 'rejected' && d.outcome === 'handoff') step = tr('移交规划', 'Hand off to planning')
      else if (k === 'rejected' && !task.work?.replanning && task.work?.draft)
        step = tr('候选被拒', 'Candidate rejected')
      const alternate =
        k === 'delivered' && d.proposed_by === 'manager:' + key && d.source !== 'declare_proof'
      if (alternate && alternatives.has(job)) alternatives.get(job).selected = true
      add(
        task,
        e,
        alternate ? tr('已提交备选证明', 'Alternative proof submitted') : step,
        detail === task.summary ? '' : detail,
        k,
      )
      if (!ongoing.has(k)) finish(task, e)
      if (k === 'assigned') {
        task.summary = ''
        if (task.key) schedule(task, e)
      }
    } else if (k === 'tenon' && d.text?.startsWith('lake build')) {
      const waiting = [...byGoal.values()].filter((t) => t.status === 'assigned')
      const task = current || jobs.get(job) || byGoal.get(key) || (waiting.length === 1 && waiting[0])
      if (['assigned', 'ready', 'preparing'].includes(task?.status))
        add(task, e, proofSteps.building, '', 'building')
    } else if (k === 'model_request' || k === 'chat_request') {
      admissions++
      if (proofTurn(e, key)) {
        const task = proof(e, key, job)
        begin(task, e)
        add(task, e, task.started ? tr('继续处理证明', 'Continue proof') : proofSteps.proving, '', 'proving')
        task.started = true
      } else {
        const role =
          agent === 'owner' || d.role === 'owner' ? 'owner' : d.role === 'doctor' ? 'doctor' : planner(e)
        const title = own(plans, d.task) ? plans[d.task] : tr('处理请求', 'Handle request')
        const previous = turns.get(agent || role)
        if (previous?.status === 'running') previous.status = 'completed'
        const task = current || create(e, role, title, agent, d.goal)
        begin(task, e)
        if (!task.key) turns.set(agent || role, task)
        add(task, e, title, '', 'running')
      }
    } else if (k === 'model_recovery' && own(recoverySteps, d.stage)) {
      const label = recoverySteps[d.stage]
      if (current) {
        if (current.events.at(-1)?.kind === 'task_deferred') current.events.pop()
        add(
          current,
          e,
          label,
          ['retry', 'pause'].includes(d.stage) ? d.detail : '',
          current.status === 'rejected' ? 'rejected' : 'paused',
        )
      } else notice(e, 'system', label, d.detail, d.stage === 'pause' ? 'paused' : 'completed')
    } else if (k === 'task_deferred' && d.category === 'verification_limit') {
      const task = byGoal.get(d.goal)
      if (task) add(task, e, tr('核验受阻', 'Verification blocked'), d.detail, 'paused')
      else notice(e, 'system', tr('核验受阻', 'Verification blocked'), d.detail, 'paused')
    } else if (k === 'model_retry' || k === 'task_deferred') {
      const task = current || (proofTurn(e, key) ? byGoal.get(key) : turns.get(agent || d.role))
      if (!task) continue
      const invalid = d.category === 'invalid_output'
      // The repair event clarifies the preceding failed request. Keep its
      // measured duration and show the diagnosis on that step only.
      if (
        invalid &&
        task.events.at(-1)?.kind === 'model_result' &&
        task.events.at(-2)?.modelSuccess === false
      ) {
        task.events.pop()
        task.events.at(-1).invalid = true
      }
      if (k === 'task_deferred') {
        add(
          task,
          e,
          tr('等待恢复', 'Awaiting restart'),
          invalid ? tr('响应格式异常', 'Invalid response format') : d.detail,
          invalid || d.category === 'lean_inputs' ? 'paused' : 'failed',
        )
        if (invalid && joint.get(task.goal) === task)
          for (const [goal, lead] of joint) {
            const member = byGoal.get(goal)
            if (lead === task && member && member !== task && ongoing.has(member.status)) {
              add(
                member,
                e,
                tr('同组任务等待恢复', 'Group waiting to resume'),
                tr('响应格式异常', 'Invalid response format'),
                'paused',
              )
              finish(member, e)
            }
          }
      } else if (d.repair === 'isolate' || d.category === 'unsubmitted_action') {
        add(
          task,
          e,
          d.category === 'unsubmitted_action'
            ? tr('操作未提交，重新请求', 'Action not submitted, retrying')
            : tr('已隔离异常会话，重新请求', 'Retrying in an isolated session'),
          '',
          'processing',
        )
      } else if (invalid && own(repairs, d.repair)) {
        task.repair = d.repair
        add(task, e, repairs[d.repair], '', 'processing')
      } else if (d.category === 'thread_missing')
        add(task, e, tr('重新建立任务会话', 'Restart task session'), '', 'processing')
      else
        add(
          task,
          e,
          d.category === 'wake'
            ? tr('唤醒后重试', 'Retry after wake')
            : d.retry
              ? tr(`第 ${d.retry} 次重试`, `Retry ${d.retry}`)
              : tr('重试', 'Retry'),
          valid(d.delay_ms)
            ? d.delay_ms / 1000 + tr(' 秒后重试，不占用模型名额', ' s until retry model slot released')
            : '',
          'processing',
        )
      finish(task, e)
    } else if (k === 'model_service_paused') {
      if (d.category === 'unsupported_protocol')
        notice(
          e,
          'system',
          tr('暂停新请求', 'Pause new requests'),
          tr('Codex CLI 无法核对会话归属', 'Codex CLI could not verify session ownership'),
          'failed',
        )
      else if (d.category === 'usage_limit')
        notice(
          e,
          'system',
          tr('模型服务额度受限', 'Model quota reached'),
          tr('检查服务商余额或用量限制', 'Check provider balance or usage limits'),
          'paused',
        )
      else
        notice(
          e,
          'system',
          tr('暂停新请求', 'Pause new requests'),
          tr('等待已发出的请求返回', 'Waiting for outstanding responses'),
          'failed',
        )
    } else if (k === 'checkpoint_failed') {
      notice(e, 'system', tr('检查点保存失败', 'Checkpoint failed'), d.detail, 'failed')
    } else if (k === 'restored' || k === 'repair') {
      notice(
        e,
        'system',
        k === 'restored'
          ? tr('从检查点另建运行', 'Created a new run from a checkpoint')
          : tr('检查并修复运行数据', 'Check and repair run data'),
      )
    } else if (k === 'model_result' || k === 'turn_interrupted') {
      const task = current || (proofTurn(e, key) ? byGoal.get(key) : turns.get(agent || d.role))
      if (!task) continue
      const clock = clocks.get(task),
        request = clock.request
      delete task.repair
      if (k === 'model_result' && request && (!agent || !request.agent || agent === request.agent)) {
        if (valid(d.duration_ms)) request.ms = d.duration_ms
        if (typeof d.success === 'boolean') request.modelSuccess = d.success
        delete clock.request
      }
      if (k === 'turn_interrupted' && task.key) {
        add(task, e, tr('请求中断', 'Interrupt requested'), '', 'interrupting')
      } else if (k === 'turn_interrupted' || d.success === false) {
        if (task.status !== 'interrupted')
          add(task, e, tr('处理已中断', 'Processing interrupted'), '', 'interrupted')
        finish(task, e)
      } else if (task.key) {
        task.status = 'processing'
        task.end = e.id
      } else if (task.role !== 'prover') {
        task.end = e.id
        task.status = 'completed'
      }
    } else if (k === 'tool_call' && d.tool === 'proof.previous') {
      // A successful local query can have an empty result. Keep it separate
      // from the worker's attempt and never read or project the payload.
      if (agent === 'local' && d.role === 'owner' && d.outcome === 'success' && d.task) {
        const title = tr('查询历史草稿', 'Draft history lookup')
        const task = create(e, 'user', title, agent, d.task)
        add(task, e, title, '', 'completed').draftReview = true
      }
    } else if (k === 'tool_call' && own(receipts, d.tool)) {
      const task =
        current || jobs.get(job) || (proofTurn(e, key) ? byGoal.get(key) : turns.get(agent || d.role))
      if (task) {
        const end = task.end
        const prior = task.events.at(-1)
        const step = add(task, e, receipts[d.tool] + (callFailed(d) ? tr('未通过', ' Failed') : ''))
        if (d.tool === 'proof.submit' && d.outcome !== 'success') {
          // A manual submission can report the job decision before its tool receipt.
          if (
            job != null &&
            ['accepted', 'rejected', 'awaiting_review'].includes(prior?.kind) &&
            job === (prior.data.job ?? prior.data.job_id)
          )
            step.submissionRecorded = true
          step.label = stepOutcome(step)
        }
        if (!ongoing.has(task.status)) task.end = end
      }
    } else if (k === 'tool_started' && current && (own(tools, d.tool) || d.tool === 'proof.submit')) {
      if (current.role === 'prover' && !current.alternativeJob) trackProof(current, e, cutoff)
      if (d.tool === 'proof.submit') continue // Keep the existing verification phase.
      current.status = draftCheck(d.tool) ? 'checking' : 'processing'
      current.operation = tools[d.tool]
      current.end = e.id
    } else if (k === 'tool_call' && own(tools, d.tool)) {
      if (d.tool === 'reference.acquire' && d.outcome === 'success') continue // Outcome belongs to reference_result.
      if (current) delete current.operation
      const isProof = d.tool !== 'task.assign' && proofTurn(e, key)
      const role = agent === 'owner' || d.role === 'owner' ? 'owner' : planner(e)
      const label = tools[d.tool],
        failed = ['failed', 'denied'].includes(d.outcome) || d.ok === false
      // In a truncated journal the dispatch receipt can survive the whole
      // planning conversation. The job's own assignment already covers it.
      if (d.tool === 'task.assign' && !failed && !current && !turns.has(agent || role) && jobs.has(job))
        continue
      const task = isProof ? proof(e, key, job) : turn(e, role, label)
      if (task.key) task.status = 'processing'
      if (!isProof) {
        if (!task.key || d.tool === 'plan.split') task.title = label
        if (key) {
          const multiple = task.events.some(
            (x) => x.kind === 'tool_call' && x.data.task && x.data.task !== key,
          )
          task.goal = multiple ? null : key
        }
        if (task.status === 'running') task.status = 'completed'
      }
      const action =
        d.diagnostic_stage && d.outcome !== 'denied'
          ? d.tool === 'proof.edit' && d.outcome === 'success'
            ? tr('已存草稿', 'Draft saved')
            : label
          : d.preflight
            ? d.preflight === 'error'
              ? tr('声明预检未通过', 'Declaration precheck failed')
              : tr('声明预检', 'Declaration precheck')
            : d.tool === 'proof.edit' && d.outcome === 'success' && d.ok === false
              ? tr('已存草稿 试检未通过', 'Draft saved trial check failed')
              : label + (failed ? tr('未通过', ' Failed') : '')
      // Older logs sent the reason only to the parent Manager.
      const block = d.tool === 'task.block' && d.outcome === 'success'
      const issue =
        block && !d.reason
          ? changes.findLast((x) => x.kind === 'issue_opened' && x.data.source === key && x.id >= task.start)
          : null
      const step = add(
        task,
        e,
        action,
        d.tool === 'task.refute' ? registrationIssue(d) : d.reason || issue?.data.detail || d.decl,
        failed && !isProof && !task.key ? 'rejected' : undefined,
      )
      if (d.tool === 'proof.edit' && d.outcome !== 'success') step.label = draftState(step)
      if (block || (d.tool === 'task.resume' && d.outcome === 'success')) {
        const work = byGoal.get(d.task)?.work
        const requested = block && asksForDraft(step.detail)
        if (task.role !== 'manager') {
          if (requested) step.draftReview = true
        } else if (block && !failed && d.task && d.task === key && e.id >= (cutoff ?? 0)) {
          // An older parent issue is usable only while that exact issue is open.
          const open =
            issue && issue.id >= (cutoff ?? 0) && f.nodes.get(issue.data.goal)?.issues?.includes(issue.data)
          const reason = d.reason || (open && issue.data.detail)
          if (managerDraftReview(f.nodes.get(key), reason, requested)) step.draftReview = true
        }
        if (work?.savedAt != null) work.blockedEdit = block && (requested || work.helperAt < work.savedAt)
      }
    } else if (recoveredDeclaration(e)) {
      const previous = tasks.at(-1)
      const task = sameRecovery(previous?.events.at(-1), e)
        ? previous
        : create(e, 'system', actions[k], 'system:runtime')
      const step = add(task, e, actions[k], '', 'completed')
      step.detail = d.decl || d.goal || ''
      task.title = recoveryLabel(task.events.length)
    } else if (own(actions, k)) {
      const owner =
        agent === 'owner' ||
        d.role === 'owner' ||
        ['commission', 'brief', 'delivery_note', 'delivery_note_skipped'].includes(k)
      const role = owner ? 'owner' : planner(e)
      const label = actions[k],
        task = turn(e, role, label)
      const detail = d.text || d.instruction || d.question || d.reason
      if (d.goal) task.goal = d.goal
      if (['split', 'decision'].includes(k) || (!task.key && ['declare', 'declare_bundle'].includes(k)))
        task.title = label
      if (k === 'invalid_action' && !task.key) task.status = 'rejected'
      else if (k === 'delivery_note_skipped') task.status = 'failed'
      else if (k === 'decision') task.status = 'waiting'
      else if (k !== 'turn_steered' && task.status === 'running') task.status = 'completed'
      const prev = task.events.at(-1)
      const receipt = prev?.kind === 'tool_call' && prev.label === label ? task.events.pop() : null
      if (k !== 'reply' || !detail || task.summary !== detail) {
        const step = add(task, e, label, detail)
        if (receipt?.ms != null) step.ms = receipt.ms
      }
      if (
        !task.key &&
        [
          'reply',
          'invalid_action',
          'delivery_note',
          'delivery_note_skipped',
          'decision',
          'conflict_resolved',
        ].includes(k)
      )
        turns.delete(agent || role)
    }
  }
  // A scope lives across turns and can change while no model is running.
  // Attach those transitions to the responsible task without extending its
  // execution time or counting a suspended scope as another worker.
  const scopes = new Map()
  for (const task of tasks) {
    if (!isManager(task.role) || !task.goal || task.alternativeJob) continue
    if (!scopes.has(task.goal)) scopes.set(task.goal, [])
    scopes.get(task.goal).push(task)
  }
  for (const e of changes) {
    const d = e.data,
      list = scopes.get(d.goal) || []
    const event =
      d.status === 'revising'
        ? tr('恢复规划', 'Resume planning')
        : d.status === 'waiting'
          ? tr('进入等待', 'Start waiting')
          : managerState[d.status]
    const label =
      e.kind === 'issue_opened' ? tr('收到问题反馈', 'Issue reported') : issueOutcome(e)?.label || event
    if (!label) continue
    const starting = d.status === 'planning' || d.status === 'revising'
    const task =
      list.findLast((t) => t.start <= e.id && t.key && t.key === d.task_id) ||
      (starting && list.find((t) => t.start >= e.id)) ||
      list.findLast((t) => t.start <= e.id) ||
      list[0]
    // Waiting for a parent before the first planning turn is not an
    // additional completed task. Its scope is already visible in the tree.
    if (!task) continue
    task.events.push({ ...e, label, detail: d.detail || d.reason || '' })
    if (Number.isInteger(d.level)) task.level = d.level
  }
  for (const task of tasks) {
    if (task.agent === 'local' && task.events.some((e) => e.data.channel === 'python')) {
      task.agent = task.start <= run.example_through ? 'system:example' : 'system:script'
    }
    // Only the blocked goal's own latest assignment may use this frame's
    // auxiliary metadata. A stopped run by itself says nothing about a draft.
    if (task.work?.savedAt != null && task.job != null && byGoal.get(task.goal) === task) {
      const node = f.nodes.get(task.goal)
      const { savedAt, helperAt, blockedEdit } = task.work
      if (node?.status === 'blocked' && !node.archived && node.job?.id === task.job) {
        const reason = !f.historical && node.reason
        if (blockedEdit || (reason && (asksForDraft(reason) || helperAt < savedAt || node.modules?.length)))
          task.work.review = true
      }
    }
    if (isManager(task.role)) {
      task.level ??= f.nodes.get(task.goal)?.level
      task.events.sort((a, b) => a.id - b.id)
      if (task.status === 'completed') {
        const change = task.events.findLast(
          (e) =>
            e.kind === 'tool_call' &&
            e.data.outcome === 'success' &&
            ['task.block', 'task.resume'].includes(e.data.tool),
        )
        if (change?.data.tool === 'task.block') task.status = 'blocked'
      }
    }
    if (ongoing.has(task.status)) {
      if (f.active) {
        task.active = true
        task.timing = !!clocks.get(task).since
        task.busy = f.calling.has(task.key || task.agent)
        const phase = clocks.get(task).phase
        if (task.status === 'ready' && phase?.kind === 'dispatch_wait') task.dispatch = phase
        task.end = last
      } else if (own(halt, f.state)) suspend(task, eventAt(last), f.state, f.detail)
      else task.status = 'interrupted' // No completion receipt in this frame.
    }
    finish(task, eventAt(task.end))
  }

  // Only runnable work belongs to the queue. The visible dependency graph
  // supplies waiting claims, with no invented scheduler events or model cost.
  const ready = [],
    queue = [],
    leanQueue = [],
    running = [],
    submitted = [],
    history = []
  // A live lease can change without a new journal entry. Never apply it to replay.
  const resources = f.active && !f.historical ? run.resources : null
  const leases = new Map(),
    order = new Map()
  for (const pool of ['model', 'lean']) {
    for (const [i, key] of (resources?.[pool]?.waiting_tasks || []).entries()) {
      leases.set(key, pool + '_wait')
      order.set(key, i)
    }
    for (const key of resources?.[pool]?.running_tasks || []) leases.set(key, pool)
  }
  // Show one live conversation. Once delivered, each claim has its own gate,
  // status, receipts and independent detail link again.
  for (const [key, lead] of joint) {
    const member = byGoal.get(key)
    if (!lead.active || !member?.active || joint.get(lead.goal) !== lead) continue
    ;(lead.groupGoals ??= []).push(key)
    if (member !== lead) member.sharedTask = lead.id
  }
  // A replay can stop between the first batch event and the last job update.
  // Keep one row throughout the transition rather than flashing N Provers.
  const gate = checkpoint || settled
  if (f.active && gate)
    for (const key of gate.batch) {
      const member = byGoal.get(key)
      if (
        (checkpoint && ['delivered', 'conditional'].includes(member?.status)) ||
        (member?.status === 'applying' && member.events.at(-1)?.data.checkpoint === gate.call)
      )
        member.verifier = gate.id
    }
  for (const task of tasks) {
    if (task.sharedTask || task.verifier) continue
    if (task.groupGoals?.length > 1) {
      const deps = new Set(task.groupGoals.flatMap((k) => f.nodes.get(k)?.children || []))
      task.groupRoot = task.groupGoals.find((k) => f.nodes.has(k) && !deps.has(k))
    }
    if (
      task.status === 'conditional' &&
      f.nodes.get(task.goal)?.status === 'conditional' &&
      !f.nodes.get(task.goal).archived
    )
      continue
    if (task.active && !task.dispatch && leases.has(task.key || task.agent)) {
      task.lease = leases.get(task.key || task.agent)
      task.busy = task.lease === 'model'
    }
    if (!task.active) history.push(task)
    else if (task.lease === 'lean_wait') leanQueue.push(task)
    else if (task.lease === 'model_wait') queue.push(task)
    else if (task.lease) running.push(task)
    else if (task.status === 'ready') ready.push(task)
    else if (task.status === 'queued') queue.push(task)
    else if (task.status === 'delivered' && !task.work?.replanning) submitted.push(task)
    else running.push(task)
  }
  // Prefer scheduler order. Older journals only contain priority and arrival.
  const position = (t) => order.get(t.key || t.agent) ?? Infinity
  queue.sort((a, b) => position(a) - position(b) || a.rank - b.rank || a.order - b.order)
  leanQueue.sort((a, b) => position(a) - position(b))
  running.sort((a, b) => b.busy - a.busy)
  // A single stop can freeze dozens of jobs. Show its reason before them.
  history.sort((a, b) => b.end - a.end || b.start - a.start)
  const waiting = f.tasks
    .filter(
      (t) =>
        (t.status === 'conditional' && !byGoal.get(t.key)?.verifier) ||
        (t.status === 'pending' &&
          !t.issues.length &&
          (t.handoff ||
            (t.manager
              ? t.manager.status === 'waiting'
              : t.children.some((key) => f.nodes.has(key) && f.nodes.get(key).status !== 'accepted')))),
    )
    .sort((a, b) => a.level - b.level)
  return { tasks, ready, queue, leanQueue, running, submitted, waiting, history, resources }
}

// Default coverage uses the same scale and top alignment as the first
// pan/zoom transform. A partially cropped label does not count as readable.
export function cardView(cards, width, height) {
  const fit = Math.min(1, (width - 20) / cards.width, (height - 16) / cards.height)
  const min = cards.paired && width < 450 && cards.width < 400 ? 0.65 : 0.71
  const scale = Math.max(min, fit)
  const x = Math.round((width - cards.width * scale) / 2)
  const y = Math.round(Math.max(8, (height - cards.height * scale) / 2))
  let visible = 0
  for (const p of cards.coords.values()) {
    if (
      x + p.x * scale >= 0 &&
      y + p.y * scale >= 0 &&
      x + (p.x + p.w) * scale <= width &&
      y + (p.y + p.h) * scale <= height
    )
      visible++
  }
  const coverage = visible / (cards.coords.size || 1)
  return { scale, x, y, coverage, dense: coverage < 0.8 }
}

// Reuse topological ranks. Group siblings by their callers and preserve the
// original order for ties. Wrap exceptional widths, snake long chains.
export function overviewLayout(cards, width, height) {
  const { coords, links, parents, straight } = cards
  const ranks = [],
    points = new Map()
  const wrap = straight || !links.length
  const cols = Math.max(8, Math.floor((width - 30) / 12))
  const across = wrap
    ? Math.min(cols, Math.max(3, Math.ceil(Math.sqrt((coords.size * width) / Math.max(1, height)))))
    : cols
  for (const { key, level } of coords.values()) (ranks[wrap ? 0 : level] ??= []).push(key)
  const depth = ranks.reduce((sum, row) => sum + Math.ceil(row.length / across), 0)
  const span = Math.max(1, ...ranks.map((row) => Math.min(across, row.length)))
  const dx = Math.min(134, (width - 18) / span),
    dy = Math.min(94, (height - 12) / Math.max(1, depth))
  const labelled = dx >= 55 && dy >= 35
  const hitW = Math.max(10, Math.min(labelled ? 78 : 30, dx))
  const hitH = Math.max(9, Math.min(labelled ? 36 : 30, dy))
  const size = Math.max(5, Math.min(20, Math.floor(Math.min(dx, dy) * 0.7)))
  let rowIndex = 0
  for (const rank of ranks) {
    const center = (key) => {
      const ps = parents.get(key)
      return ps.length ? ps.reduce((s, p) => s + (points.get(p)?.x ?? 0), 0) / ps.length : 0
    }
    if (!wrap) rank.sort((a, b) => center(a) - center(b))
    for (let i = 0; i < rank.length; i += across) {
      const row = rank.slice(i, i + across)
      const slot = Math.min(150, (width - 18) / (wrap ? span : Math.max(Math.min(6, span), row.length)))
      const n = wrap ? span : row.length
      row.forEach((key, j) => {
        const col = straight && rowIndex % 2 ? span - j - 1 : j
        const x = width / 2 + (col - (n - 1) / 2) * slot
        const y = height / 2 + (rowIndex - (depth - 1) / 2) * dy
        points.set(key, { key, x: x - hitW / 2, y: y - hitH / 2, w: hitW, h: hitH, level: rowIndex })
      })
      rowIndex++
    }
  }
  return { coords: points, links, width, height, dots: true, labelled, size }
}

// Only the visible, nonzero slices participate in flex sizing. The readout
// always uses the actual count, even for a slice widened to a few pixels.
export function claimMeter(counts, frame) {
  const labels = {
    accepted: frame ? claimCountLabel(frame) : tr('已核验', 'Verified'),
    conditional: tr('条件证明', 'Conditional'),
    refuted: tr('已证伪', 'Refuted'),
    pending: tr('未证明', 'Open'),
  }
  const keys = Object.keys(labels)
  const count = (k) => (Number.isSafeInteger(counts[k]) && counts[k] > 0 ? counts[k] : 0)
  const format = (k) => count(k).toLocaleString(tr('zh-CN', 'en-US'))
  const slices = keys
    .filter(count)
    .map((k) => `<span class="claimMeterPart" data-meter="${k}" style="flex-grow:${count(k)}"></span>`)
  const rows = keys.map(
    (k) =>
      `<span class="claimMeterRow" data-count="${k}"><span>${labels[k]}</span><b>${format(k)}</b></span>`,
  )
  const summary = keys.map((k) => labels[k] + ' ' + format(k))
  return `<span class="claimMeter">
    <button type="button" class="claimMeterButton" aria-label="${summary.join(tr('，', ', '))}" aria-expanded="false" aria-controls="claimMeterTip">
      <span class="claimMeterBar" aria-hidden="true">${slices.join('')}</span>
    </button>
    <span class="claimMeterTip" id="claimMeterTip" aria-hidden="true" hidden>${rows.join('')}</span>
  </span>`
}

export function installClaimMeter(stage) {
  // The toolbar is replaced on new frames. Delegate once to its stable parent.
  const trigger = (e) => e.target.closest('.claimMeterButton')
  const pinned = (b) => b.getAttribute('aria-expanded') === 'true'
  function show(b, key) {
    const tip = b.nextElementSibling
    for (const part of b.querySelectorAll('.claimMeterPart'))
      part.classList.toggle('lit', part.dataset.meter === key)
    tip.hidden = !key
    if (!key) return
    const area = stage.getBoundingClientRect(),
      box = b.getBoundingClientRect()
    const item = (b.querySelector('.lit') || b).getBoundingClientRect()
    const x = (item.left + item.right - tip.offsetWidth) / 2
    tip.style.left =
      Math.max(area.left + 6 - box.left, Math.min(x, area.right - tip.offsetWidth - 6) - box.left) + 'px'
  }
  function close(b) {
    b.setAttribute('aria-expanded', 'false')
    show(b, '')
  }
  new ResizeObserver(() => {
    const b = stage.querySelector('.claimMeterTip:not([hidden])')?.previousElementSibling
    if (b) show(b, pinned(b) ? 'all' : b.querySelector('.lit')?.dataset.meter || 'total')
  }).observe(stage)
  stage.addEventListener('pointerover', (e) => {
    const b = trigger(e)
    if (b && e.pointerType !== 'touch' && !pinned(b)) show(b, e.target.dataset.meter || 'total')
  })
  stage.addEventListener('pointerout', (e) => {
    const b = trigger(e)
    if (b && !b.contains(e.relatedTarget) && !pinned(b) && !b.matches(':focus-visible')) close(b)
  })
  stage.addEventListener('focusin', (e) => {
    const b = trigger(e)
    if (b?.matches(':focus-visible') && !pinned(b)) show(b, 'total')
  })
  stage.addEventListener('focusout', (e) => {
    const b = trigger(e)
    if (b) close(b)
  })
  function reveal(b) {
    b.setAttribute('aria-expanded', 'true')
    show(b, 'all')
    b.focus({ preventScroll: true })
  }
  stage.addEventListener('click', (e) => {
    const b = trigger(e)
    if (b) pinned(b) ? close(b) : reveal(b)
  })
  stage.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return
    const b = stage.querySelector('.claimMeterTip:not([hidden])')?.previousElementSibling
    if (!b) return
    close(b)
    e.stopPropagation()
    e.preventDefault()
  })
  return reveal
}

// Interpret receipts in this task's replay prefix. A model's reply can
// describe intent, but only a verifier receipt establishes a proof.
const callFailed = (d) => ['denied', 'failed'].includes(d.outcome)
function diagnostic(text) {
  const lines = String(text || '')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
  const error =
    lines.find((s) => /\berror:/i.test(s)) ||
    lines.find((s) => !/^tenon .* failed \(\d+\)/.test(s)) ||
    lines[0] ||
    ''
  return error.replace(/^.*?\berror:\s*/i, '').replace(/\s+/g, ' ')
}
// proof.edit writes before checking. A failed call can be on either side of
// that write. Only a successful receipt confirms a save, not a recoverable copy.
function draftState(edit, inline = false) {
  const { data: d, trial } = edit
  if (d.outcome === 'waiting') {
    if (d.edit_stage === 'confirm')
      return tr('等待整稿替换确认', 'Awaiting full draft replacement confirmation')
    if (d.edit_stage === 'readback') return tr('需先回读草稿', 'Read the draft first')
    return tr('编辑待处理，原因待确认', 'Edit pending, reason unknown')
  }
  if (d.outcome === 'unchanged') return tr('草稿未变', 'Draft unchanged')
  if (d.outcome === 'denied') return tr('未获准保存', 'Save denied')
  if (d.outcome !== 'success')
    return trial
      ? tr('保存与试检结果待确认', 'Save and trial results unconfirmed')
      : tr('保存结果待确认', 'Save unconfirmed')
  const version = Number.isSafeInteger(d.revision) && d.revision > 0 ? ' v' + d.revision : ''
  const saved = inline
    ? tr('已保存', 'Saved')
    : tr(version ? `草稿${version} 已保存` : '草稿已保存', `Draft${version} saved`)
  if (d.diagnostic_stage) return saved + tr('，诊断超时，未取得结论', ', diagnostic timeout, no result')
  if (d.ok === false) return saved + tr('，试检未通过', ', trial check failed')
  if (d.ok === true) return inline ? saved + tr('，试检通过', ', trial check passed') : saved
  return trial ? saved + tr('，试检结果待确认', ', trial result unconfirmed') : saved
}
// Omit a separate boilerplate success sentence from the summary only.
const checkName = '(?:Lean *)?(?:条件)?(?:试检|检查|核验|编译)'
const successIntro = new RegExp(
  '^(?:第 *[0-9]+ *版)?(?:条件证明|证明|定义)?(?:已?通过 *' +
    checkName +
    '|' +
    checkName +
    '已?通过)(?:，无诊断)?[。.] *',
)
export function stepOutcome(e) {
  const d = e.data
  if (e.invalid) return tr('响应格式异常', 'Invalid response format')
  if (e.modelSuccess && e.repair)
    return e.repair === 'rebuild'
      ? tr('会话已恢复', 'Session restored')
      : tr('格式已修正', 'Format corrected')
  if (e.modelSuccess != null)
    return e.modelSuccess ? tr('已响应', 'Response received') : tr('请求失败', 'Request failed')
  if (e.kind === 'tool_call') {
    if (d.tool === 'proof.edit') return draftState(e, true)
    if (d.diagnostic_stage && d.outcome !== 'denied')
      return tr('诊断超时，未取得结论', 'Diagnostic timeout, no result')
    if (d.tool === 'task.refute')
      return d.outcome === 'success' && d.ok !== false
        ? tr('已登记，待检验', 'Registered, check pending')
        : ''
    if (d.outcome === 'denied') return tr('无权限', 'Access denied')
    if (e.submissionRecorded)
      return d.outcome === 'failed' ? tr('调用异常', 'Call error') : tr('调用结果待确认', 'Call unconfirmed')
    if (d.tool === 'proof.submit')
      return d.outcome === 'success'
        ? tr('已提交', 'Submitted')
        : tr('提交结果待确认', 'Submission unconfirmed')
    if (d.tool === 'verify.run' && ['Halt', 'VerificationLimit'].includes(d.error_type)) return ''
    if (callFailed(d)) return tr('失败', 'Failed')
    if (d.preflight)
      return d.preflight === 'error'
        ? tr('声明有误', 'Invalid declaration')
        : d.preflight === 'open'
          ? tr('待证明', 'Open')
          : tr('待确认', 'Awaiting confirmation')
    if (d.tool === 'lean.check' || d.tool === 'lean.goals')
      return d.ok === false ? tr('未通过', 'Failed') : d.ok === true ? tr('通过', 'Passed') : ''
    if (d.ok === false) return tr('未通过', 'Failed')
    if (d.outcome === 'success') return tr('完成', 'Done')
  }
  return ''
}
export function taskOutcome(t, frame) {
  const goal = frame.nodes.get(t.goal)
  const events = t.events.filter((e) => e.id <= t.end)
  const first = events.findLastIndex((e) => e.kind === 'assigned' || e.id === t.takeover)
  const attempt = first < 0 ? events : events.slice(first)
  const last = (kind) => attempt.findLast((e) => e.kind === kind)
  const edit = attempt.findLast((e) => e.kind === 'tool_call' && e.data.tool === 'proof.edit')
  // Once a newer tool (notably a read or submit) has run, a pending
  // edit is history. Do not turn it into a new status on pause or queue.
  const recent = edit && (edit.data.outcome === 'success' || t.work?.lastEdit === edit) ? edit : null
  const proposal = t.work?.replanning
  const answer = last('reply')?.data.text
  const result = (label, text = '', refs = []) => ({ label, text, refs })
  if (t.status === 'incomplete') return result(tr('记录不完整', 'Incomplete record'))
  if (t.receipt && t.status === 'accepted') return result(tr('核验通过', 'Verification passed'))
  if (t.role === 'system' && own(branchEvents, events[0]?.kind)) {
    if (events.length > 1 && ['branch_reopened', 'interface_repaired'].includes(events[0].kind))
      return result(
        '',
        '',
        events.map((e) => e.data.goal),
      )
    return result('', t.summary, t.events[0].data.waiting_for || [])
  }
  if (t.role === 'system' && (last('reference_result') || last('brief_status'))) return result('', t.summary)
  if (t.key === 'owner:intake' && !frame.scope && !last('commission') && !last('decision')) {
    const stalled = last('intake_stalled')
    const count = t.queries?.consecutive || 0
    if ((count >= 3 || stalled) && (t.active || ['failed', 'blocked', 'paused'].includes(t.status))) {
      const detail =
        count >= 3
          ? tr('连续查询 ', 'Status checks ') + count + tr(' 次，已登记 0 项', ', 0 goals registered')
          : stalled.detail
      return { ...result(tr('尚未交给 Manager', 'Not yet assigned to Manager'), detail), warning: true }
    }
  }
  const haltEvent = t.role === 'system' && last('state')?.data
  if (['blocked', 'paused'].includes(haltEvent?.state) && t.status === 'completed')
    return result('', t.summary)
  const stop = t.halt || haltEvent
  if (stop) {
    if (['failed', 'interrupted'].includes(stop.state))
      return haltEvent
        ? result('', haltEvent.failure?.text || failureText(stop.state, stop.detail).text)
        : result(tr('已中断', 'Interrupted'))
    const reason = stop.detail || ''
    const budget = budgetStop(stop.state, reason)
    const issue = quotaIssue(stop.state, reason)
    if (t.audit && stop.state === 'paused' && !budget)
      return result(
        tr('核验已暂停', 'Verification paused'),
        t.audit.done ? tr('已检查 ', 'Checked ') + t.audit.done + ' / ' + t.audit.total : reason,
      )
    const context = issue || (budget ? reason.split(/[。\n]/)[0] : reason)
    let progress = ''
    if (!haltEvent) {
      if (proposal) progress = tr('已交回建议', 'Proposal returned')
      else if (last('delivered'))
        progress = tr('候选已提交，待核验', 'Candidate submitted, awaiting verification')
      else if (t.work?.draft?.data.tool === 'proof.submit')
        progress =
          t.work.draft.kind === 'tool_started'
            ? tr('提交结果待确认', 'Submission unconfirmed')
            : stepOutcome(t.work.draft)
      else if (t.work?.draft?.kind === 'tool_started')
        progress = tr('保存与试检结果待确认', 'Save and trial results unconfirmed')
      else if (recent) progress = draftState(recent)
      else if (!budget && ['ready', 'preparing', 'queued'].includes(stop.phase))
        progress = statusName[stop.phase]
    }
    const labels = {
      paused: tr('项目暂停', 'Project paused'),
      blocked: tr('项目受阻', 'Project blocked'),
      stopped: tr('项目停止', 'Project stopped'),
      failed: tr('项目失败', 'Project failed'),
      interrupted: tr('项目中断', 'Project interrupted'),
      waiting: tr('等待决定', 'Awaiting a decision'),
    }
    const label = issue
      ? tr('额度读取失败', 'Quota unavailable')
      : budget
        ? tr('预算暂停', 'Paused at budget limit')
        : labels[stop.state] || tr('已中断', 'Interrupted')
    const summary = result(haltEvent ? '' : label, [context, progress].filter(Boolean).join(' '))
    if (budget && progress) summary.compact = progress
    return summary
  }
  if (t.audit && t.active) {
    const d = t.audit,
      count = d.phase === 'build' ? '' : d.done + ' / ' + d.total
    return result(
      (d.attempt > 1 && d.phase !== 'retry' ? tr('续验 ', 'Resumed ') : '') + t.events.at(-1).label,
      count,
    )
  }
  if (t.status === 'blocked' && last('tool_call')?.data.tool === 'verify.run')
    return result(tr('核验受阻', 'Verification blocked'), t.summary)
  if (last('task_deferred')?.data.category === 'verification_limit' && t.status === 'paused')
    return result(tr('核验受阻', 'Verification blocked'), tr('待重新核验', 'Recheck pending'))
  if (t.batch) {
    if (t.active)
      return result(t.lease === 'lean_wait' ? dispatchReasons.capacity : phases[t.phase], '', t.batch)
    const receipt = last('checkpoint_verified')
    if (!receipt) return result(tr('核验中断', 'Verification interrupted'), '', t.batch)
    const { disposition } = receipt.data
    const after = t.status !== 'interrupted' && own(batchResult, disposition) ? batchResult[disposition] : ''
    return result(receipt.label, after, t.batch)
  }
  if (t.active) {
    if (t.dispatch) {
      const owner = t.dispatch.data.owner
      return result(t.dispatch.label, '', owner && owner !== t.goal ? [owner] : [])
    }
    if (t.repair) return result(repairs[t.repair], t.status === 'queued' ? statusName.queued : '')
    if (t.lease === 'lean_wait' || t.lease === 'lean') {
      const action =
        {
          building: tr('构建依赖', 'Build dependencies'),
          checking: tools['lean.check'],
          applying: tr('正式核验', 'Final check'),
          conditional_checking: tr('条件核验', 'Conditional check'),
        }[t.status] || t.operation
      const phase =
        t.lease === 'lean_wait' ? dispatchReasons.capacity : 'Lean ' + (action || tr('检查中', 'Checking'))
      if (goal?.verdict === 'conditional' && goal.status === t.status)
        return result(tr('条件通过', 'Conditionally verified'), phase)
      return result(phase, t.lease === 'lean_wait' ? action : '')
    }
    if (t.lease === 'model_wait') return result(statusName.queued, recent ? draftState(recent) : '')
    if (t.lease === 'model' && t.status === 'queued') return result(tr('模型响应中', 'Generating response'))
    if (t.alternativeJob)
      return result(t.busy ? tr('尝试中', 'Trying alternative') : tr('处理中', 'Processing'))
    if (t.role === 'doctor')
      return result(t.status === 'queued' ? statusName.queued : tr('诊断中', 'Diagnosing'))
    if (goal?.verdict === 'conditional' && goal.status === t.status)
      return result(
        tr('条件通过', 'Conditionally verified'),
        t.status === 'applying' ? statusName.applying : tr('等待正式核验', 'Awaiting final check'),
      )
    if (['ready', 'preparing', 'queued'].includes(t.status))
      return result(statusName[t.status], recent ? draftState(recent) : '')
    if (proposal && ['processing', 'delivered'].includes(t.status))
      return result(tr('等待重新规划', 'Awaiting replanning'))
    if (t.status === 'delivered')
      return result(tr('候选已提交', 'Candidate submitted'), tr('等待核验', 'Awaiting verification'))
    if (t.status === 'processing' && attempt.at(-1)?.kind === 'model_retry') {
      const retry = attempt.at(-1)
      return result(
        retry.data.category === 'wake' ? retry.label : tr('等待重试', 'Awaiting retry'),
        retry.detail,
      )
    }
    if (t.status === 'processing' && t.operation) return result(tr('正在', 'In progress ') + t.operation)
    if (t.status === 'checking') return result(statusName.checking)
    const w = t.work
    if (edit && w?.lastEdit === edit && ['processing', 'proving', 'assigned'].includes(t.status)) {
      if (attempt.at(-1) === edit || edit.data.outcome !== 'success') return result(draftState(edit, true))
    }
    if (w?.requests && ['processing', 'proving'].includes(t.status)) {
      if (w.reads >= w.readWarn) {
        const untried = !w.checked && !w.revision && !w.clipped
        return {
          ...result(
            untried
              ? tr('持续检索 尚未试证', 'Extended search No trial yet')
              : tr('持续检索', 'Extended search'),
          ),
          warning: true,
        }
      }
      if (w.reads && w.lookup) return result(lookupNames[w.lookup.data.tool] || w.lookup.label)
      if (w.progress?.data.ok === false) return result(tr('修正证明', 'Revising proof'))
      if (w.progress?.data.ok === true && draftCheck(w.progress.data.tool))
        return result(tr('试检通过', 'Trial passed'))
      if (!goal?.definition && t.status === 'proving') return result(tr('编写证明', 'Writing proof'))
    }
    return result('')
  }
  if (t.role === 'doctor' && last('doctor_decision')) {
    const choice = last('doctor_decision')
    return result(choice.label, choice.detail)
  }
  if (t.status === 'paused' && attempt.at(-1)?.kind === 'model_recovery') {
    const e = attempt.at(-1)
    return result(e.label, e.detail, e.data.goals?.length > 1 ? e.data.goals : [])
  }
  if (t.status === 'conditional') {
    if (attempt.at(-1)?.kind === 'condition_closed')
      return result(tr('逻辑闭合', 'Proof closed'), tr('等待阶段核验', 'Waiting for checkpoint verification'))
    const ids = last('conditional')?.data.premises || goal?.job?.premises || goal?.children || []
    const left = [...new Set(ids)].filter((k) => frame.nodes.get(k)?.status !== 'accepted')
    return result(
      tr('条件核验通过', 'Conditional check passed'),
      left.length
        ? tr('等待 ', 'Waiting for ') +
            left.length +
            tr(' 项依赖', left.length === 1 ? ' dependency' : ' dependencies')
        : tr('等待正式核验', 'Awaiting final check'),
      left,
    )
  }
  if (t.status === 'accepted' || t.status === 'completed') {
    if (t.alternativeJob) {
      if (t.selected) return result(tr('已选用', 'Selected'))
      return last('alternative_ready')
        ? result(tr('候选就绪', 'Candidate ready'))
        : result(tr('已跳过', 'Skipped'), last('alternative_skipped')?.detail)
    }
    if (last('refuted')) {
      const node = frame.nodes.get(last('refuted').data.goal)
      return node?.status === 'refuted'
        ? result(tr('已证伪', 'Refuted'), last('refuted').data.detail)
        : result(tr('证伪记录', 'Refutation recorded'), tr('当前证据待核对', 'Current evidence needs review'))
    }
    if (t.role === 'prover') {
      const receipt = last('accepted')
      if (!receipt)
        return result(
          tr('任务结束', 'Task ended'),
          tr('未记录正式核验结果', 'No final verification recorded'),
        )
      if (recoveredAcceptance(receipt)) return result(restoredReceipt)
      const delivery = last('delivered')?.data
      const brief = receipt.data.detail || delivery?.detail || ''
      const label = goal?.definition
        ? tr('已实现', 'Implemented')
        : t.title === tr('检验反例', 'Check counterexample')
          ? tr('待复核', 'Awaiting review')
          : tr('已证明', 'Proved')
      // One group message can cover many different proofs. Keep it on the
      // submission event instead of assigning the same result to every row.
      if (delivery?.joint && brief === delivery.detail) return result(label)
      return result(label, brief.replace(successIntro, '') || goal?.statement)
    }
    if (isManager(t.role)) {
      const decision = last('conflict_resolved')
      if (decision) return result(tr('已裁决', 'Resolved'), decision.data.text)
      const route = attempt.findLast(
        (e) =>
          ['route', 'split', 'replanned'].includes(e.kind) ||
          (e.kind === 'tool_call' && e.data.tool === 'plan.split' && e.data.outcome === 'success'),
      )
      const dispatch = attempt.filter(
        (e) => e.kind === 'tool_call' && e.data.tool === 'task.assign' && e.data.outcome === 'success',
      )
      if (route) {
        const deps = [...new Set(route.data.children || [])]
        const revised = route.kind === 'replanned' || route.data.version > 1
        const label = revised
          ? tr('已调整路线', 'Route revised')
          : deps.length
            ? tr('已拆分', 'Split')
            : tr('已规划', 'Planned')
        const plan = deps.length
          ? deps.length + tr(' 项依赖', deps.length === 1 ? ' dependency' : ' dependencies')
          : route.kind === 'route'
            ? tr('直接证明', 'Direct proof')
            : ''
        return result(
          label,
          [plan, dispatch.length ? tr('已分派证明', 'Proof assigned') : ''].filter(Boolean).join(' '),
          deps,
        )
      }
      if (dispatch.length)
        return result(
          tr('已分派', 'Assigned'),
          dispatch.length + tr(' 项任务', dispatch.length === 1 ? ' task' : ' tasks'),
          dispatch.map((e) => e.data.task).filter((k) => k && k !== t.goal),
        )
      if (last('declare') || last('declare_bundle')) return result(tr('已登记', 'Registered'), answer)
      return result(tr('本轮完成', 'Turn complete'), answer)
    }
    if (t.role === 'owner' && last('commission')) {
      const keys = frame.scope?.items?.map((o) => o.goal) || []
      return result(
        tr('已确认', 'Confirmed'),
        keys.length
          ? keys.length + tr(' 个形式化目标', keys.length === 1 ? ' formal goal' : ' formal goals')
          : answer,
        keys,
      )
    }
    if (t.role === 'owner')
      return result(
        last('delivery_note')
          ? tr('已整理', 'Prepared')
          : answer
            ? tr('已回复', 'Replied')
            : tr('已处理', 'Processed'),
        answer || t.summary,
      )
    if (last('verified') || last('partial_verified'))
      return result(
        last('verified') ? tr('验收通过', 'Accepted') : tr('重验通过', 'Recheck passed'),
        t.summary,
      )
    return result('', t.summary)
  }
  const failure = attempt.findLast(
    (e) =>
      [
        'invalid_action',
        'rejected',
        'invalidated',
        'superseded',
        'released',
        'task_deferred',
        'decision',
        'delivery_note_skipped',
        'task_finished',
        'turn_interrupted',
      ].includes(e.kind) ||
      (e.kind === 'tool_call' && (callFailed(e.data) || e.data.tool === 'task.block')),
  )
  const reason = failure?.detail || failure?.data.detail || failure?.data.reason || failure?.data.error_type
  if (failure?.data.handoff || failure?.data.outcome === 'handoff')
    return result(tr('已移交规划', 'Sent for planning'), reason)
  const rejected =
    proposal || failure?.data.outcome === 'stalled'
      ? tr('已反馈问题', 'Issue reported')
      : isManager(t.role)
        ? tr('方案未通过', 'Plan rejected')
        : last('rejected')?.label || tr('核验未通过', 'Verification failed')
  const label = {
    rejected,
    invalidated: (failure?.kind === 'invalidated' && failure.label) || proofSteps.invalidated,
    failed: tr('失败', 'Failed'),
    superseded: tr('已退回', 'Returned'),
    released: tr('已释放', 'Released'),
    interrupted: tr('已中断', 'Interrupted'),
    waiting: tr('等待决定', 'Awaiting a decision'),
    blocked: tr('受阻中', 'Blocked'),
    paused: tr('已暂停', 'Paused'),
    stopped: tr('已停止', 'Stopped'),
    awaiting_review: tr('待复核', 'Awaiting review'),
  }[t.status]
  let fallback = ''
  if (failure?.kind === 'turn_interrupted') fallback = tr('模型请求中断', 'Model request interrupted')
  else if (['user', 'system'].includes(t.role)) fallback = t.summary
  else if (t.status === 'blocked') fallback = answer || ''
  else if (t.status === 'failed' && attempt.at(-1)?.label)
    fallback = tr('最后一步 ', 'Last step ') + attempt.at(-1).label
  return result(label || tr('待处理', 'Pending'), diagnostic(reason || fallback))
}

export function claimCountLabel(frame) {
  return frame.currentEvidence ? tr('已核验', 'Verified') : tr('标记已证', 'Marked proved')
}

// Delivery describes the receipt, not the current state of the source.
export function provedLabel(frame, node) {
  if (!frame.historical && (node.reused || (frame.currentEvidence && node.planStatus === 'proved')))
    return statusName.accepted
  return node.planStatus === 'proved'
    ? tr('计划中标记已证', 'Marked proved in plan')
    : tr('历史记录已证', 'Recorded as proved')
}

export function receiptTitle(receipt) {
  return receipt.accepted ? tr('交付已验收', 'Delivery accepted') : tr('交付记录', 'Delivery record')
}

export function receiptSummary(receipt) {
  return receiptTitle(receipt) + ' ' + deliverySummary({ data: receipt })
}

export function dependencySummary(evidence, receipt) {
  return dependencyFields(evidence, receipt).join(' ')
}
export function dependencyFields(evidence, receipt) {
  const { proved, total, definitions, conditional } = evidence
  const parts = [receipt ? tr('未完成目标的依赖', 'Open target dependencies') : tr('依赖', 'Dependencies')]
  parts.push(
    evidence.current
      ? tr(`当前已核验 ${proved}/${total}`, `Currently verified ${proved}/${total}`)
      : tr(`计划中标记已证 ${proved}/${total}`, `Marked proved in plan ${proved}/${total}`),
  )
  if (definitions) parts.push(tr(`其中定义 ${definitions}`, `Including definitions ${definitions}`))
  if (conditional) parts.push(tr(`条件证明 ${conditional}`, `Conditional ${conditional}`))
  return parts
}

// A previous dispatch hold is not the reason for a paused run. Only show
// reasons that the live task projection still associates with the same job.
export function progressState(frame, ready) {
  const result = currentOutcome(frame)
  if (result) return result.short
  if (frame.refutationReview) return tr('交付待复核', 'Review delivery')
  if (budgetStop(frame.state, frame.detail)) return tr('预算暂停', 'Budget pause')
  if (frame.state === 'running') {
    const holds = new Set(ready.map((task) => task.dispatch?.label).filter(Boolean))
    return holds.size ? tr('任务调度 ', 'Scheduling ') + [...holds].join(tr('、', ', ')) : ''
  }
  return stateName[frame.state] || ''
}

// Use the recorded result of this delivery, not the project's current verdict.
export function deliverySummary(note) {
  return deliveryFields(note).join(' ')
}
export function deliveryFields(note) {
  const { proved = 0, refuted = 0, blocked = 0, pending = 0 } = note.data?.counts || {}
  const total = proved + refuted + blocked + pending
  const lines = (note.detail || '').split('\n').map((s) => s.trim())
  if (!total || ![proved, refuted, blocked, pending].every((n) => Number.isSafeInteger(n) && n >= 0)) {
    const text =
      lines.find((s) => s && !/^(?:#|\||\x60{3}|[- :|]{3,}$)/.test(s)) || lines.find((s) => s.startsWith('#'))
    return [(text || '').replace(/^#+\s*/, '').replace(/\x60/g, '')]
  }
  const parts = [tr('已证明 ', 'Proved ') + proved + '/' + total]
  if (refuted) parts.push(tr('已证伪 ', 'Refuted ') + refuted)
  if (blocked) {
    const targets = lines
      .filter((s) => s.startsWith('|') && /\|\s*(?:受阻中?|blocked)\s*\|?$/i.test(s))
      .map((s) => s.match(/^\|\s*(?:Proposition|Lemma|Theorem|命题|引理|定理)\s+(\d+(?:\.\d+)+)\b/i)?.[1])
    const exact = targets.length === blocked && targets.every(Boolean) && new Set(targets).size === blocked
    parts.push(tr('受阻中 ', 'Blocked ') + (exact && blocked <= 3 ? targets.join(tr('、', ', ')) : blocked))
  }
  if (pending) parts.push(tr('待处理 ', 'Pending ') + pending)
  return parts
}

export const logFilters = {
  all: tr('全部步骤', 'All steps'),
  issues: tr('目标问题记录', 'Goal issues'),
  project_blocks: tr('项目受阻', 'Project blocks'),
  invalidated: tr('核验失效', 'Invalidated'),
  failed: tr('失败', 'Failed'),
  handled: tr('问题处理', 'Handled'),
  restored: tr('恢复运行', 'Resumed'),
  budget_stops: tr('预算暂停', 'Budget stops'),
  quota_stops: tr('额度读取失败', 'Quota unavailable'),
}

function logCategory(e, previous) {
  const d = e.data
  switch (e.kind) {
    case 'issue_opened':
      return 'issues'
    case 'issue_handled':
    case 'issue_resolved':
      return 'handled'
    case 'invalidated':
      return 'invalidated'
    case 'rejected':
    case 'integration_failed':
    case 'invalid_action':
    case 'resume_failed':
    case 'delivery_note_skipped':
      return 'failed'
    case 'model_result':
      if (d.success === false) return 'failed'
      break
    case 'tool_call':
      if (callFailed(d) || d.ok === false) return 'failed'
      if (d.tool === 'task.resume') return 'restored'
      break
    case 'branch_reopened':
    case 'refutation_reconnected':
      return 'restored'
    case 'manager_state':
      if (d.status === 'revising') return 'restored'
      break
    case 'state':
      if (d.state === previous) break
      if (d.state === 'blocked')
        return (
          d.stop ||
          (quotaIssue(d.state, d.detail)
            ? 'quota_stops'
            : budgetStop(d.state, d.detail)
              ? 'budget_stops'
              : 'project_blocks')
        )
      if (d.state === 'failed') return 'failed'
      if (d.state === 'running' && previous && previous !== 'preparing') return 'restored'
  }
}

// Event IDs survive grouping and paging. Some old issue records have no owning task.
export function logMatches(frame, tasks, category, match, name) {
  const steps = new Map(),
    rows = [],
    names = new Map()
  const describe = (key) => {
    if (!names.has(key)) names.set(key, name(key))
    return names.get(key)
  }
  // Only index visible steps when needed. Filtered counts include orphaned issues.
  let previous
  for (const raw of frame.events) {
    const event = journalEvent(raw, frame)
    const type = logCategory(event, previous)
    if (event.kind === 'state') previous = event.data.state
    if (category !== 'all' && category !== type) continue
    if (type) steps.set(event.id, { event, type })
  }
  for (const task of tasks) {
    for (const step of task.events) {
      const item = steps.get(step.id)
      if (!item && category === 'all') steps.set(step.id, { event: step, task })
      else if (item && !item.task) {
        item.task = task
        item.event = step
      }
    }
  }
  for (const item of steps.values()) {
    const { task, type, event: e } = item
    const d = e.data
    const targets = task?.batch || (Array.isArray(d.goals) ? d.goals : [])
    const keys = [d.goal, d.source, d.task, task?.goal, ...targets].filter(
      (k) => typeof k === 'string' && frame.nodes.has(k),
    )
    // A checkpoint trigger is not user-facing text. Keep actual Lean "scope" diagnostics searchable.
    const trigger = e.kind.startsWith('checkpoint_') || (e.kind === 'applying' && d.checkpoint)
    const reason = trigger && d.reason === 'scope' ? '' : d.reason
    if (
      match &&
      !match(
        ...keys.map(describe),
        task?.title,
        e.label,
        e.detail,
        d.goal,
        d.source,
        d.decl,
        d.detail,
        reason,
        logFilters[type],
      )
    )
      continue
    item.goal = keys[0]
    item.body = e.detail || d.detail || reason
    rows.push(item)
  }
  return category === 'all' ? rows.sort((a, b) => b.event.id - a.event.id) : rows.reverse()
}
