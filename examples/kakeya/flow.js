import {
  isManager,
  managerState,
  budgetStop,
  quotaIssue,
  statusName,
  taskPhase,
  draftCheck,
  runModes,
  alternativeGoal,
  recoverySteps,
  branchEvents,
} from './model.js'

// Stable task IDs span model calls, tool invocations, verification and retries.
// Journals without task IDs are matched to their turn or assigned job.
const proofSteps = {
  assigned: '领取任务',
  building: '构建 Lean 依赖',
  proving: '开始处理证明',
  delivered: '已交回候选',
  applying: '开始核验',
  accepted: '核验通过',
  rejected: '核验未通过',
  awaiting_review: '等待复核',
  conditional_checking: '开始条件核验',
  conditional: '条件核验通过',
  invalidated: '条件核验失效',
  released: '已释放任务',
  superseded: '退回候选',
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
  paused: '已暂停',
  failed: '运行失败',
  interrupted: '运行中断',
  blocked: '本项目受阻',
  stopped: '已停止',
  waiting: '等待决定',
}
const plans = {
  intake: '确认委托范围',
  plan: '规划证明路线',
  delivery: '整理交付',
  escalation: '处理规划请求',
  chat: '答复消息',
  conflict: '裁决声明冲突',
  steering: '处理补充要求',
  diagnose: '诊断阻塞原因',
}
const diagnoses = {
  retry_prover: '建议重试证明',
  retry_format: '建议修正响应格式',
  replan: '建议调整路线',
  defer: '建议暂缓合成',
  retry_caller: '建议复验下游调用',
  acquire: '建议补充文献',
  stop: '建议停止',
}
const repairs = { correct: '修正响应格式', rebuild: '重建会话' }
const dispatchReasons = {
  decision: statusName.contested,
  decl: '等待声明发布',
  file: '等待文件发布',
  import: '等待依赖发布',
  capacity: '等待核验资源',
  legacy: '等待工作区交接',
}
const capacityReasons = {
  模型名额: '等待模型名额',
  内存保护: '等待内存释放',
  提前准备名额: '等待准备名额',
  单任务模式: '等待上一任务',
}
const phases = { prepare: '准备工程', verify: '构建与核验', publish: '写入工程' }
const batchResult = { isolate: '分批复核', preserve: '候选已保留', retry: '退回重试' }
const batchIssue = {
  StaleCandidate: '工程已更新',
  DependencyError: '依赖受阻',
  CallerError: '下游检查受阻',
  VerificationLimit: '核验资源受限',
}
const tools = {
  'reference.list': '查看资料库',
  'reference.search': '检索资料库',
  'reference.acquire': '获取参考文献',
  'reference.index': '查阅文献索引',
  'reference.read': '阅读文献',
  'reference.annotate': '补充文献注释',
  'reference.cite': '记录引用',
  'source.read': '阅读原文',
  'source.search': '检索原文',
  'lean.check': '试编译',
  'lean.definition': '查阅定义',
  'lean.types': '批量查类型',
  'lean.search': '检索 Lean 声明',
  'lean.diagnostics': '查阅编译诊断',
  'task.propose': '提交任务建议',
  'lean.goals': '检查证明目标',
  'proof.edit': '保存草稿',
  'proof.declare': '登记 Lean 声明',
  'claim.create': '拟定辅助命题',
  'definition.create': '拟定定义',
  'leanblock.use': '复用已有声明',
  'leanblock.reset': '撤回草稿中的辅助项',
  'plan.split': '拆分目标',
  'plan.route': '提交方案',
  'plan.bind': '关联已有证明',
  'task.assign': '分配证明任务',
  'task.block': '标记受阻',
  'task.resume': '恢复任务',
  'task.refute': '登记否定命题',
}
// Receipts nested in preparation or verification must not end that phase.
const receipts = {
  'proof.read': '读取草稿',
  'proof.submit': '提交证明',
  'file.read': '读取文件',
  'file.search': '检索文件',
  'file.list': '查看文件目录',
  'verify.status': '查看核验进度',
}
const actions = {
  split: '拆分目标',
  declare: '登记 Lean 声明',
  declare_bundle: '登记 Lean 声明和辅助模块',
  commission: '确认委托范围',
  brief: '补充执行要求',
  delivery_note: '整理交付',
  delivery_note_skipped: '未生成交付说明',
  decision: '请求决定',
  invalid_action: '操作未通过',
  reply: '回复',
  turn_steered: '收到补充说明',
  conflict_resolved: '裁决结果',
}
const own = (labels, k) => Object.hasOwn(labels, k)
// Early journals omitted the actor on follow-up tool calls.
const planner = (e) =>
  e.data.role === 'manager' || e.agent?.startsWith('manager') || e.kind === 'route' ? 'manager' : 'director'

export function taskDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '—'
  if (ms < 600000) return (Math.floor(ms / 100) / 10).toFixed(1)
  const s = Math.floor(ms / 1000),
    pad = (n) => String(n).padStart(2, '0')
  return (
    (s < 3600 ? Math.floor(s / 60) : Math.floor(s / 3600) + ':' + pad(Math.floor(s / 60) % 60)) +
    ':' +
    pad(s % 60)
  )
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
// These records remain available to the timeline and usage views. They do
// not create a task, modify a task, or close a phase in the journal.
const telemetry = new Set([
  'rate_limits',
  'token_usage',
  'turn_started',
  'turn_completed',
  'thread_started',
  'thread_resumed',
  'context_reused',
])
// An event and its annotated task step share the same timestamp. Keep one
// numeric value per visited event instead of adding fields to source rows.
const eventTimes = new WeakMap()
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
  let timestamps
  if (!run.events_truncated && run.events?.length > 4096) {
    timestamps = eventTimes.get(run.events)
    if (!timestamps) {
      timestamps = new Float64Array(run.events.length)
      eventTimes.set(run.events, timestamps)
    }
  }
  const timestamp = (e) => {
    if (!timestamps || run.events[e.id - 1]?.time !== e.time) return Date.parse(e.time)
    return (timestamps[e.id - 1] ||= Date.parse(e.time))
  }
  function span(from, to) {
    // The prefix seeds roles and queue state, but may omit whole pauses.
    if (!from || !to || from.id < cutoff) return
    const ms = timestamp(to) - timestamp(from)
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
    const match = byId.get(e.data.task_id)
    let task = match || jobs.get(job) || byGoal.get(goal)
    if (!match && task && task.job != null && job != null && task.job !== job) task = null
    if (!task || (!match && e.kind === 'assigned')) {
      const negative = run.goals?.[goal]?.refutes
      task = create(
        e,
        'prover',
        negative ? '检验反例' : '证明命题',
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
  // One shared verification, with per-Prover receipts kept for the history.
  // A clipped log may have only a final receipt. Never invent earlier steps.
  function publication(e) {
    const d = e.data,
      receipt = e.kind === 'checkpoint_verified'
    if (!d.call_id) return
    if (checkpoint?.call !== d.call_id) {
      if (!Array.isArray(d.goals) || d.goals.length < 2) return
      checkpoint = create(e, 'system', '联合核验 ' + d.goals.length + ' 项', 'system:verifier')
      checkpoint.call = d.call_id
      checkpoint.batch = d.goals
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
      ? '核验通过'
      : interrupted
        ? '核验中断'
        : own(batchIssue, d.error_type)
          ? batchIssue[d.error_type]
          : '核验未通过'
    add(t, e, label, '', ok ? 'accepted' : interrupted ? 'interrupted' : 'failed')
    finish(t, e)
    if (valid(d.duration_ms)) t.elapsedMs = d.duration_ms
    settled = t
    checkpoint = null
  }
  let remaining = batch
  for (const e of f.events) {
    if (!remaining) {
      yield
      remaining = batch
    }
    remaining--
    if (telemetry.has(e.kind) || (e.kind === 'tenon' && !e.data.text?.startsWith('lake build'))) continue
    const { kind: k, data: d, agent } = e,
      key = d.goal || d.task,
      job = d.job ?? d.job_id
    let current = byId.get(d.task_id)
    const alt = alternativeGoal(d)
    if (alt) {
      // Admission is opportunistic. A refused ticket creates no waiting task.
      if (k === 'task_queued') continue
      if (k === 'model_request') {
        admissions++
        const task = create(e, 'manager', '备选证明', agent, alt)
        task.alternativeJob = d.alternative_job
        alternatives.set(d.alternative_job, task)
        add(task, e, '尝试备选路线')
        continue
      }
      if (k === 'alternative_ready' || k === 'alternative_skipped') {
        if (current && current.alternativeJob === job) {
          add(current, e, k === 'alternative_ready' ? '候选就绪' : '已跳过', d.reason, 'completed')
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
          add(task, e, '裁决结果', d.text, 'delivered')
      }
    if (k === 'start') {
      admissions = 0
      joint.clear()
      settled = null
      if (checkpoint) {
        suspend(checkpoint, e, 'interrupted')
        checkpoint = null
      }
      if (started || byId.size) {
        for (const task of byId.values()) {
          if (task.role === 'prover' && (task.halt || ongoing.has(task.status))) {
            const phase = task.halt?.phase || task.status
            if (!task.halt) finish(task, eventAt(task.end))
            begin(task, e)
            if (['delivered', 'applying', 'contested'].includes(phase)) task.status = phase
            else schedule(task, e)
          } else if (ongoing.has(task.status)) task.status = 'interrupted'
        }
        notice(e, 'user', d.recheck ? '请求重验已有成果' : '恢复运行')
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
    } else if (own(branchEvents, k)) {
      // A single checkpoint can release an entire chain of ancestor blocks.
      const previous = tasks.at(-1),
        label = branchEvents[k]
      const grouped =
        k === 'branch_reopened' && previous?.events.at(-1)?.kind === k && previous.end === e.id - 1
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
        t.title = '恢复 ' + t.events.length + ' 个分支'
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
      const label = ready ? (d.existing ? '已在库' : '已入库') : ambiguous ? '待确认' : '获取失败'
      const step = add(task, e, '参考文献 · ' + label, d.detail)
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
      if (requested) add(task, e, '请求诊断', d.detail || d.reason)
      else {
        const label = own(diagnoses, d.decision) ? diagnoses[d.decision] : '未取得诊断'
        add(task, e, label, d.detail, own(diagnoses, d.decision) ? 'completed' : 'failed')
        finish(task, e)
        byId.delete(d.task_id)
      }
    } else if (k === 'proof_batch' && d.goals?.length) {
      const task = proof(e, key, job)
      for (const goal of d.goals) joint.set(goal, task)
      task.mode = d.mode
      add(task, e, (d.mode === 'solo' ? '整组直证' : '分组证明') + ' · ' + d.goals.length + ' 项')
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
          d.ok ? '联合试编译通过' : n ? '试编译 · ' + n + ' 项待修正' : '联合试编译未通过',
          '',
          'processing',
        )
    } else if (k === 'proof_handoff') {
      const task = current || byGoal.get(key)
      if (task && d.reason !== 'invalid_output')
        add(task, e, d.to === 'grouped' ? '拆分证明组' : '交由 Manager 处理', d.detail)
      for (const goal of d.goals || []) joint.delete(goal)
    } else if (own(taskPhase, k)) {
      if (!d.task_id) continue
      const task =
        current ||
        (proofTurn(e, key)
          ? proof(e, key, job)
          : turn(e, d.role, own(plans, d.task) ? plans[d.task] : '处理请求'))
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
        if (!['waiting', 'paused'].includes(current.status)) current.status = d.status || 'completed'
        if (current.status === 'failed' && (d.detail || d.reason || d.error_type))
          add(current, e, '任务失败', d.detail || d.reason || d.error_type)
        finish(current, e)
      }
    } else if (k === 'state' && own(halt, d.state)) {
      const issue = quotaIssue(d.state, d.detail)
      const skipped = tasks.at(-1)
      if (
        d.state === 'blocked' &&
        skipped?.events.at(-1)?.kind === 'partial_unchanged' &&
        skipped.summary === d.detail
      )
        add(skipped, e, halt[d.state], d.detail, d.state)
      else
        notice(
          e,
          'system',
          issue ? '额度读取失败' : budgetStop(d.state, d.detail, d.category) ? '预算暂停' : halt[d.state],
          issue || d.detail,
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
      notice(e, 'user', '调整运行预算', d.detail)
    } else if (k === 'concurrency_changed') {
      const changes = []
      if (d.previous !== d.max_agents) changes.push(`模型 ${d.previous} → ${d.max_agents}`)
      if (d.previous_lean_slots !== d.lean_slots)
        changes.push(`Lean ${d.previous_lean_slots || '自动'} → ${d.lean_slots || '自动'}`)
      notice(e, 'user', '调整并发', changes.join(' · '))
    } else if (k === 'mode_changed') {
      notice(
        e,
        'user',
        '切换运行模式',
        [d.previous, d.mode]
          .map((k) => runModes[k]?.label || (k === 'solve' ? '攻坚（旧版）' : ''))
          .filter(Boolean)
          .join(' → '),
      )
    } else if (k === 'control') {
      notice(
        e,
        'user',
        { pause: '请求暂停', stop: '请求停止', drain: '当前任务交接后暂停' }[d.request] || '调整运行',
      )
    } else if (k === 'message' || k === 'decision_resolved') {
      notice(e, 'user', k === 'message' ? '补充说明' : '已答复决定', d.text || d.note)
    } else if (k === 'checkpoint_started' || k === 'checkpoint_phase' || k === 'checkpoint_verified') {
      publication(e)
    } else if (
      k === 'partial_started' ||
      k === 'acceptance_started' ||
      (k === 'tool_started' && d.tool === 'verify.run')
    ) {
      if (!verifier) {
        const title =
          k === 'partial_started'
            ? '重验已有成果'
            : k === 'acceptance_started'
              ? '整体验收'
              : '核验已交回的证明'
        verifier = create(e, 'system', title, agent || 'system:verifier')
        add(verifier, e, title)
      }
    } else if (k === 'verification_progress') {
      const labels = {
        build: '构建工程',
        audit: '内核审计',
        downstream: '下游调用',
        consistency: '一致性检查',
        retry: '准备续验',
      }
      if (!own(labels, d.phase)) continue
      verifier ??= create(e, 'system', 'Lean 核验', 'system:verifier')
      if (d.partial) verifier.title = '重验已有成果'
      const prev = verifier.events.at(-1)
      const info =
        d.phase === 'retry'
          ? d.detail
          : [
              d.limit_s && '时限 ' + taskDuration(d.limit_s * 1000),
              d.isolated && '独立 ' + d.isolated,
              d.batches && '合批 ' + d.batches + ' 组',
              d.resumed && '续验 ' + d.resumed + ' 项',
              d.fallback && '回退 ' + d.fallback + ' 项',
              d.rechecking && '拆回 ' + d.rechecking + ' 项',
            ]
              .filter(Boolean)
              .join(' · ')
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
        k === 'verified' ? '整体验收通过' : k === 'partial_verified' ? '已核验可交付部分' : '验收失败'
      verifier ??= create(e, 'system', '核验已交回的证明', agent || 'system:verifier')
      const prev = verifier.events.at(-1)
      if (prev?.kind === 'verification_progress') prev.ms = span(prev, e)
      if (k === 'tool_call' && d.error_type === 'Halt') {
        // The following state event distinguishes a pause from a stop.
        add(verifier, e, '核验中断')
        suspend(verifier, e, 'interrupted')
        continue
      }
      const limited = d.error_type === 'VerificationLimit'
      add(
        verifier,
        e,
        limited ? '核验受阻' : label,
        d.detail || (limited ? '达到核验资源限制' : ''),
        limited ? 'blocked' : k === 'tool_call' ? 'failed' : 'accepted',
      )
      verifier = null
    } else if (k === 'conflict_detected' || k === 'lean_serialized') {
      notice(e, 'system', k === 'conflict_detected' ? '检测到声明冲突' : '依次进行 Lean 试检查', d.reason)
    } else if (['manager_state', 'issue_opened', 'issue_resolved'].includes(k)) {
      changes.push(e)
    } else if (k === 'interface_repaired') {
      const task = jobs.get(job) || current
      if (task) add(task, e, '修复声明导入', d.detail)
    } else if (k === 'interfaces_refreshed') {
      const task = current || turns.get(agent)
      if (task) add(task, e, '检查其他分支新发布的定义')
    } else if (k === 'replanned' || k === 'route') {
      const title = k === 'route' && !(d.version > 1) ? '规划证明路线' : '调整证明路线'
      const task = current || turns.get(agent) || create(e, planner(e), title, agent || planner(e), key)
      task.title = title
      task.goal = key
      const label = k === 'route' ? title + ' · v' + d.version : title
      add(task, e, label, d.via || d.detail, current ? undefined : 'completed')
    } else if (k === 'refuted') {
      const task = byGoal.get(key + '-refutation') || create(e, 'system', '证伪', 'system:verifier', key)
      add(task, e, '原命题已证伪', d.detail, task.role === 'prover' ? 'accepted' : 'completed')
    } else if (k === 'alternative_checked') {
      const task = current || jobs.get(job)
      if (task) add(task, e, d.ok ? '备选试检通过' : '备选试检未通过')
    } else if (k === 'candidate_rechecked') {
      add(proof(e, key, job), e, '已核对同批新增文件')
    } else if (k === 'condition_closed') {
      add(proof(e, key, job), e, '逻辑闭合', '等待阶段核验')
    } else if (k === 'caller_failed') {
      notice(e, 'system', '下游调用失败', d.detail, 'failed')
    } else if (own(proofSteps, k)) {
      if (!['proving', 'building'].includes(k)) joint.delete(key)
      // The plan turn's reply can follow assignment. It is not an extra
      // concurrent task alongside the workers it just dispatched.
      const plan = turns.get('manager') || turns.get('director')
      if (k === 'assigned' && plan) {
        plan.title = tools['task.assign']
        plan.status = 'completed'
      }
      const task = proof(e, key, job)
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
      const step = d.handoff
        ? k === 'assigned'
          ? '重新分组'
          : '移交规划'
        : k === 'assigned' && task.attempt > 1
          ? `第 ${task.attempt} 次尝试`
          : proofSteps[k]
      const alternate =
        k === 'delivered' && d.proposed_by === 'manager:' + key && d.source !== 'declare_proof'
      if (alternate && alternatives.has(job)) alternatives.get(job).selected = true
      add(task, e, alternate ? '已提交备选证明' : step, detail === task.summary ? '' : detail, k)
      if (!ongoing.has(k)) finish(task, e)
      if (k === 'assigned') {
        task.summary = ''
        if (task.key) schedule(task, e)
      }
    } else if (k === 'tenon' && d.text?.startsWith('lake build')) {
      let task = current || jobs.get(job) || byGoal.get(key)
      if (!task) {
        const waiting = [...byGoal.values()].filter((t) => t.status === 'assigned')
        if (waiting.length === 1) task = waiting[0]
      }
      if (['assigned', 'ready', 'preparing'].includes(task?.status))
        add(task, e, proofSteps.building, '', 'building')
    } else if (k === 'model_request' || k === 'chat_request') {
      admissions++
      if (proofTurn(e, key)) {
        const task = proof(e, key, job)
        begin(task, e)
        add(task, e, task.started ? '继续处理证明' : proofSteps.proving, '', 'proving')
        task.started = true
      } else {
        const role =
          agent === 'owner' || d.role === 'owner' ? 'owner' : d.role === 'doctor' ? 'doctor' : planner(e)
        const title = own(plans, d.task) ? plans[d.task] : '处理请求'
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
      if (task) add(task, e, '核验受阻', d.detail, 'paused')
      else notice(e, 'system', '核验受阻', d.detail, 'paused')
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
          '等待恢复',
          invalid ? '响应格式异常' : d.detail,
          invalid || d.category === 'lean_inputs' ? 'paused' : 'failed',
        )
        if (invalid && joint.get(task.goal) === task)
          for (const [goal, lead] of joint) {
            const member = byGoal.get(goal)
            if (lead === task && member && member !== task && ongoing.has(member.status)) {
              add(member, e, '同组任务等待恢复', '响应格式异常', 'paused')
              finish(member, e)
            }
          }
      } else if (invalid && own(repairs, d.repair)) {
        task.repair = d.repair
        add(task, e, repairs[d.repair], '', 'processing')
      } else if (d.category === 'thread_missing') add(task, e, '重新建立任务会话', '', 'processing')
      else
        add(
          task,
          e,
          d.retry ? '第 ' + d.retry + ' 次重试' : '重试',
          valid(d.delay_ms) ? d.delay_ms / 1000 + ' 秒后重试，不占用模型名额' : '',
          'processing',
        )
      finish(task, e)
    } else if (k === 'model_service_paused') {
      if (d.category === 'usage_limit')
        notice(e, 'system', '模型服务额度受限', '检查服务商余额或用量限制', 'paused')
      else notice(e, 'system', '暂停新请求', '等待已发出的请求返回', 'failed')
    } else if (k === 'checkpoint_failed') {
      notice(e, 'system', '检查点保存失败', d.detail, 'failed')
    } else if (k === 'restored' || k === 'repair') {
      notice(e, 'system', k === 'restored' ? '从检查点恢复' : '检查并修复运行数据')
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
        add(task, e, '请求中断', '', 'interrupting')
      } else if (k === 'turn_interrupted' || d.success === false) {
        if (task.status !== 'interrupted') add(task, e, '处理已中断', '', 'interrupted')
        finish(task, e)
      } else if (task.key) {
        task.status = 'processing'
        task.end = e.id
      } else if (task.role !== 'prover') {
        task.end = e.id
        task.status = 'completed'
      }
    } else if (k === 'tool_call' && own(receipts, d.tool)) {
      const task =
        current || jobs.get(job) || (proofTurn(e, key) ? byGoal.get(key) : turns.get(agent || d.role))
      if (task) {
        const label = receipts[d.tool] + (['failed', 'denied'].includes(d.outcome) ? '未通过' : '')
        const end = task.end
        add(task, e, label)
        if (!ongoing.has(task.status)) task.end = end
      }
    } else if (k === 'tool_started' && current && own(tools, d.tool)) {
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
      const action = d.preflight
        ? d.preflight === 'error'
          ? '声明预检未通过'
          : '声明预检'
        : d.tool === 'proof.edit' && d.outcome === 'success' && d.ok === false
          ? '已存草稿 · 试检未通过'
          : label + (failed ? '未通过' : '')
      // Older logs sent the reason only to the parent Manager.
      const block = d.tool === 'task.block' && d.outcome === 'success'
      const issue =
        block && !d.reason
          ? changes.findLast((x) => x.kind === 'issue_opened' && x.data.source === key && x.id >= task.start)
          : null
      add(
        task,
        e,
        action,
        d.reason || issue?.data.detail || d.decl,
        failed && !isProof && !task.key ? 'rejected' : undefined,
      )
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
      // Duplicate replies are marked before the archive strips their text.
      if (k !== 'reply' || (!d.duplicate && (!detail || task.summary !== detail))) {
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
    if (!remaining) {
      yield
      remaining = batch
    }
    remaining--
    if (!isManager(task.role) || !task.goal || task.alternativeJob) continue
    if (!scopes.has(task.goal)) scopes.set(task.goal, [])
    scopes.get(task.goal).push(task)
  }
  for (const e of changes) {
    if (!remaining) {
      yield
      remaining = batch
    }
    remaining--
    const d = e.data,
      list = scopes.get(d.goal) || []
    const event =
      d.status === 'revising' ? '恢复规划' : d.status === 'waiting' ? '进入等待' : managerState[d.status]
    const label =
      e.kind === 'issue_opened' ? '收到问题反馈' : e.kind === 'issue_resolved' ? '问题已解决' : event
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
    if (!remaining) {
      yield
      remaining = batch
    }
    remaining--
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
    if (!remaining) {
      yield
      remaining = batch
    }
    remaining--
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
    else if (task.status === 'delivered') submitted.push(task)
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
export function claimMeter(counts) {
  const labels = {
    total: '命题总数',
    accepted: '已证明',
    conditional: '条件证明',
    refuted: '已证伪',
    pending: '未证明',
  }
  const count = (k) => (Number.isSafeInteger(counts[k]) && counts[k] > 0 ? counts[k] : 0)
  const total = count('total')
  function share(value) {
    if (!total) return '—'
    const pct = (value * 100) / total
    if (value > 0 && pct < 0.1) return '&lt;0.1%'
    if (value < total && pct > 99.9) return '&gt;99.9%'
    return Number(pct.toFixed(1)) + '%'
  }
  const keys = Object.keys(labels),
    format = (k) => count(k).toLocaleString('zh-CN')
  const slices = keys
    .slice(1)
    .filter(count)
    .map((k) => `<span class="claimMeterPart" data-meter="${k}" style="flex-grow:${count(k)}"></span>`)
  const rows = keys.map(
    (k) => `<span class="claimMeterRow" data-count="${k}">
    <span>${labels[k]}</span><b>${format(k)}</b>${k === 'total' ? '' : `<em>${share(count(k))}</em>`}</span>`,
  )
  const summary = keys
    .map((k) => labels[k] + ' ' + format(k) + (k === 'total' ? '' : ' ' + share(count(k))))
    .join('，')
  return `<span class="claimMeter">
    <button type="button" class="claimMeterButton" data-meter="total" aria-label="${summary}" aria-expanded="false">
      <span class="claimMeterBar" aria-hidden="true">${slices.join('')}</span>
    </button>
    <span class="claimMeterTip" role="tooltip" hidden>${rows.join('')}</span>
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
    for (const row of tip.children) row.hidden = key !== 'all' && row.dataset.count !== key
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
    if (b && !b.contains(e.relatedTarget) && !pinned(b)) close(b)
  })
  stage.addEventListener('focusin', (e) => {
    const b = trigger(e)
    if (b?.matches(':focus-visible')) show(b, 'total')
  })
  stage.addEventListener('focusout', (e) => {
    const b = trigger(e)
    if (b) close(b)
  })
  // One tap or keyboard activation exposes even the smallest categories.
  function reveal(b) {
    b.focus({ preventScroll: true })
    b.setAttribute('aria-expanded', 'true')
    show(b, 'all')
  }
  stage.addEventListener('click', (e) => {
    const b = trigger(e)
    if (b) pinned(b) ? close(b) : reveal(b)
  })
  stage.addEventListener('keydown', (e) => {
    const b = trigger(e)
    if (b && e.key === 'Escape' && !b.nextElementSibling.hidden) {
      close(b)
      e.stopPropagation()
      e.preventDefault()
    }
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
function draftState(d) {
  if (callFailed(d)) return '草稿保存失败'
  const draft = d.revision != null ? '草稿 v' + d.revision + ' ' : '草稿'
  return draft + (d.ok === false ? '已保存，试检未通过' : '已保存')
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
  if (e.invalid) return '响应格式异常'
  if (e.modelSuccess && e.repair) return e.repair === 'rebuild' ? '会话已恢复' : '格式已修正'
  if (e.modelSuccess != null) return e.modelSuccess ? '已响应' : '请求失败'
  if (e.kind === 'tool_call') {
    if (d.outcome === 'denied') return '无权限'
    if (d.tool === 'verify.run' && ['Halt', 'VerificationLimit'].includes(d.error_type)) return ''
    if (callFailed(d)) return '失败'
    if (d.preflight)
      return d.preflight === 'error' ? '声明有误' : d.preflight === 'open' ? '待证明' : '待确认'
    if (d.tool === 'proof.edit')
      return d.ok === false ? '已保存，试检未通过' : d.ok === true ? '已保存，试检通过' : '已保存'
    if (d.tool === 'lean.check' || d.tool === 'lean.goals')
      return d.ok === false ? '未通过' : d.ok === true ? '通过' : ''
    if (d.ok === false) return '未通过'
    if (d.outcome === 'success') return '完成'
  }
  return ''
}
export function taskOutcome(t, frame) {
  const goal = frame.nodes.get(t.goal)
  const events = t.events.filter((e) => e.id <= t.end)
  const first = events.findLastIndex((e) => e.kind === 'assigned')
  const attempt = first < 0 ? events : events.slice(first)
  const last = (kind) => attempt.findLast((e) => e.kind === kind)
  const edit = attempt.findLast((e) => e.kind === 'tool_call' && e.data.tool === 'proof.edit')
  const proposal = attempt.some(
    (e) => e.kind === 'tool_call' && e.data.tool === 'task.propose' && e.data.outcome === 'success',
  )
  const answer = last('reply')?.data.text
  const result = (label, text = '', refs = []) => ({ label, text, refs })
  if (t.role === 'system' && own(branchEvents, events[0]?.kind)) {
    if (events.length > 1 && events[0].kind === 'branch_reopened')
      return result(
        '',
        '',
        events.map((e) => e.data.goal),
      )
    return result('', t.summary, t.events[0].data.waiting_for || [])
  }
  if (t.role === 'system' && last('reference_result')) return result('', t.summary)
  const haltEvent = t.role === 'system' && last('state')?.data
  const stop = t.halt || haltEvent
  if (stop) {
    const reason = stop.detail || ''
    const budget = budgetStop(stop.state, reason)
    const issue = quotaIssue(stop.state, reason)
    if (t.audit && stop.state === 'paused' && !budget)
      return result('核验已暂停', t.audit.done ? '已检查 ' + t.audit.done + ' / ' + t.audit.total : reason)
    const context = issue || (budget ? reason.split(/[。\n]/)[0] : reason)
    let progress = ''
    if (!haltEvent) {
      if (proposal) progress = '已交回建议'
      else if (last('delivered')) progress = '候选已提交，待核验'
      else if (edit) progress = draftState(edit.data)
      else if (['ready', 'preparing', 'queued'].includes(stop.phase)) progress = statusName[stop.phase]
    }
    const labels = {
      paused: '项目暂停',
      blocked: '项目受阻',
      stopped: '项目停止',
      failed: '项目失败',
      interrupted: '项目中断',
      waiting: '等待决定',
    }
    const label = issue ? '额度读取失败' : budget ? '预算暂停' : labels[stop.state] || '已中断'
    const summary = result(haltEvent ? '' : label, [context, progress].filter(Boolean).join(' · '))
    if (budget && progress) summary.compact = progress
    return summary
  }
  if (t.audit && t.active) {
    const d = t.audit,
      count = d.phase === 'build' ? '' : d.done + ' / ' + d.total
    return result((d.attempt > 1 && d.phase !== 'retry' ? '续验 · ' : '') + t.events.at(-1).label, count)
  }
  if (t.status === 'blocked' && last('tool_call')?.data.tool === 'verify.run')
    return result('核验受阻', t.summary)
  if (last('task_deferred')?.data.category === 'verification_limit' && t.status === 'paused')
    return result('核验受阻', '候选已保留')
  if (t.batch) {
    if (t.active)
      return result(t.lease === 'lean_wait' ? dispatchReasons.capacity : phases[t.phase], '', t.batch)
    const receipt = last('checkpoint_verified')
    if (!receipt) return result('核验中断', '', t.batch)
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
        { building: '构建依赖', checking: '试编译', applying: '正式核验', conditional_checking: '条件核验' }[
          t.status
        ] || t.operation
      const phase = t.lease === 'lean_wait' ? dispatchReasons.capacity : 'Lean ' + (action || '检查中')
      if (goal?.verdict === 'conditional' && goal.status === t.status) return result('条件通过', phase)
      return result(phase, t.lease === 'lean_wait' ? action : '')
    }
    if (t.lease === 'model_wait') return result(statusName.queued, edit ? draftState(edit.data) : '')
    if (t.lease === 'model' && t.status === 'queued') return result('模型响应中')
    if (t.alternativeJob) return result(t.busy ? '尝试中' : '处理中')
    if (t.role === 'doctor') return result(t.status === 'queued' ? statusName.queued : '诊断中')
    if (goal?.verdict === 'conditional' && goal.status === t.status)
      return result('条件通过', t.status === 'applying' ? statusName.applying : '等待正式核验')
    if (['ready', 'preparing', 'queued'].includes(t.status))
      return result(statusName[t.status], edit ? draftState(edit.data) : '')
    if (t.status === 'delivered') return proposal ? result('已交回建议') : result('候选已提交', '等待核验')
    if (t.status === 'processing' && attempt.at(-1)?.kind === 'model_retry')
      return result('等待重试', attempt.at(-1).detail)
    if (t.status === 'processing' && t.operation) return result('正在' + t.operation)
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
    if (attempt.at(-1)?.kind === 'condition_closed') return result('逻辑闭合', '等待阶段核验')
    const ids = last('conditional')?.data.premises || goal?.job?.premises || goal?.children || []
    const left = [...new Set(ids)].filter((k) => frame.nodes.get(k)?.status !== 'accepted')
    return result('条件核验通过', left.length ? '等待 ' + left.length + ' 项依赖' : '等待正式核验', left)
  }
  if (t.status === 'accepted' || t.status === 'completed') {
    if (t.alternativeJob) {
      if (t.selected) return result('已选用')
      return last('alternative_ready')
        ? result('候选就绪')
        : result('已跳过', last('alternative_skipped')?.detail)
    }
    if (last('refuted')) return result('已证伪', last('refuted').data.detail)
    if (t.role === 'prover') {
      const receipt = last('accepted')
      if (!receipt) return result('任务结束', '未记录正式核验结果')
      const delivery = last('delivered')?.data
      const brief = receipt.data.detail || delivery?.detail || ''
      const label = goal?.definition ? '已实现' : t.title === '检验反例' ? '待复核' : '已证明'
      // One group message can cover many different proofs. Keep it on the
      // submission event instead of assigning the same result to every row.
      if (delivery?.joint && brief === delivery.detail) return result(label)
      return result(label, brief.replace(successIntro, '') || goal?.statement)
    }
    if (isManager(t.role)) {
      const decision = last('conflict_resolved')
      if (decision) return result('已裁决', decision.data.text)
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
        const label = revised ? '已调整路线' : deps.length ? '已拆分' : '已规划'
        const plan = deps.length ? deps.length + ' 项依赖' : route.kind === 'route' ? '直接证明' : ''
        return result(label, [plan, dispatch.length ? '已分派证明' : ''].filter(Boolean).join(' · '), deps)
      }
      if (dispatch.length)
        return result(
          '已分派',
          dispatch.length + ' 项任务',
          dispatch.map((e) => e.data.task).filter((k) => k && k !== t.goal),
        )
      if (last('declare') || last('declare_bundle')) return result('已登记', answer)
      return result('本轮完成', answer)
    }
    if (t.role === 'owner' && last('commission')) {
      const keys = frame.scope?.items?.map((o) => o.goal) || []
      return result('已确认', keys.length ? keys.length + ' 个形式化目标' : answer, keys)
    }
    if (t.role === 'owner')
      return result(last('delivery_note') ? '已整理' : answer ? '已回复' : '已处理', answer || t.summary)
    if (last('verified') || last('partial_verified'))
      return result(last('verified') ? '验收通过' : '重验通过', t.summary)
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
  if (failure?.data.handoff) return result('已移交规划', reason)
  const rejected = proposal ? '已反馈问题' : isManager(t.role) ? '方案未通过' : '核验未通过'
  const label = {
    rejected,
    invalidated: '条件核验失效',
    failed: '失败',
    superseded: '已退回',
    released: '已释放',
    interrupted: '已中断',
    waiting: '等待决定',
    blocked: '受阻',
    paused: '已暂停',
    stopped: '已停止',
    awaiting_review: '待复核',
  }[t.status]
  let fallback = ''
  if (failure?.kind === 'turn_interrupted') fallback = '模型请求中断'
  else if (['user', 'system'].includes(t.role)) fallback = t.summary
  else if (t.status === 'blocked') fallback = answer || ''
  else if (t.status === 'failed' && attempt.at(-1)?.label) fallback = '最后一步 · ' + attempt.at(-1).label
  return result(label || '待处理', diagnostic(reason || fallback))
}
