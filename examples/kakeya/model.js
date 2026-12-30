import { t as tr, isEnglish } from './i18n.js?v=0.23.1-r1'
export const pathName = (path = '') => path.split(/[\\/]/).filter(Boolean).pop() || path

// Local labels are hashes of connection IDs. Never interpolate arbitrary account data.
export function accountParts(ref) {
  if (ref === 'codex:local') return { name: 'Codex', status: tr('跟随本机登录', 'Local sign-in') }
  if (ref === 'codex:out') return { name: 'Codex', status: tr('未登录', 'Signed out') }
  if (ref === 'api:out') return { name: 'API', status: tr('不可用', 'Unavailable') }
  const match = /^(codex|deepseek|api|opencode-go):([0-9a-f]{20})$/.exec(ref)
  if (!match) return {}
  const names = { codex: 'Codex', deepseek: 'DeepSeek', api: 'API', 'opencode-go': 'OpenCode Go' }
  return { name: names[match[1]], code: match[2].slice(0, 6).toUpperCase() }
}
export function accountLabel(ref) {
  const { name, code, status } = accountParts(ref)
  return name ? `${name} ${code || status}` : ''
}
export const verdictIcon = { accepted: 'tick', proved: 'tick', refuted: 'cross' }
export const runModes = {
  economy: {
    label: tr('经济', 'Economy'),
    goal: tr('节省额度', 'Save quota'),
    summary: tr('合并相关任务，减少重复试证', 'Group related tasks to reduce repeated proof attempts'),
  },
  fast: {
    label: tr('效率', 'Fast'),
    goal: tr('缩短用时', 'Save time'),
    summary: tr('优先并行推进，尝试备选路线', 'Run tasks in parallel and try alternative routes'),
  },
}
export function concurrencyOptions(limit, lean = false) {
  return (
    (lean ? `<option value="0">${tr('自动', 'Auto')}</option>` : '') +
    Array.from({ length: limit }, (_, i) => `<option>${i + 1}</option>`).join('')
  )
}
export const candidateRecheck = (run) =>
  !!(run?.budget?.hit?.length && run.actions?.includes('recheck') && run.progress?.ready?.length)
// The archive keeps only a pause category, never the original allowance.
export const budgetStop = (state, detail, category) =>
  (state === 'blocked' || state === 'paused') &&
  (category === 'budget' ||
    /^(本轮已用完 .+ 次模型调用|已收到 .+ 轮响应|Token 用量记录不完整|Token 已用 |API (?:费用|预估费用)|订阅剩余 |无法读取有效的订阅剩余额度)/.test(
      detail,
    ))
export function budgetMessage(detail, historical) {
  const reason = (detail || '').replace(/。(?:可用 resume --extra-turns N 追加.*)?$/, '')
  const turns = !historical && reason.match(/^本轮已用完 (\d+) 次模型调用$/)
  if (turns)
    return tr(`已用完 ${turns[1]} 次，调整后手动继续`, `${turns[1]} requests used. Adjust, then resume.`)
  return (
    reason +
    (historical
      ? tr('，当时已暂停', '. Paused at this point')
      : tr('，调整预算后需手动继续', '. Adjust the budget, then resume manually'))
  )
}

// Replay only automatic debits. Never expose a future quota sample or re-use
// cumulative thread totals. Older event streams must reconcile with the meter.
export function replayBudget(run, cut) {
  const b = run.budget
  if (!b || run.events_truncated) return null
  const active = new Set()
  const previous = run.events.find((e) => e.kind === 'prepared')?.data.previous_usage
  let total = previous?.tokens || 0,
    calls = previous?.requests || 0,
    responses = previous?.responses || 0,
    cost = previous?.api_cents || 0
  const view = {
    ...b,
    hit: [],
    windows: [],
    quota_fresh: false,
    observed_at: null,
    in_flight: 0,
    tokens: total,
    turns: calls,
    responses,
    api_cents: cost,
  }
  for (const { id, kind, agent, data: d } of run.events) {
    if (kind === 'start') active.clear()
    else if (kind === 'model_request') {
      active.add(agent)
      calls++
    } else if (kind === 'request_rejected' && d.local_denial && active.delete(agent)) calls--
    else if (kind === 'model_result' && active.delete(agent)) {
      if (d.success) responses++
    } else if (kind === 'token_usage' && active.has(agent)) {
      total += d.charged_tokens ?? d.last ?? 0
      cost += d.api_cents || 0
    } else continue
    if (id <= cut)
      Object.assign(view, { tokens: total, turns: calls, responses, api_cents: cost, in_flight: active.size })
  }
  if (calls !== b.turns || responses !== b.responses) return null
  if (total !== b.tokens || !b.token_complete) {
    view.tokens = null
    view.token_complete = false
  }
  if (Math.abs(cost - (b.api_cents || 0)) > 1e-6) view.api_incomplete = true
  for (let i = run.events.length - 1; i >= 0 && run.events[i].id > cut; i--) {
    const { kind, data: d } = run.events[i]
    if (kind === 'budget_changed') {
      if (!d.previous || !d.changes) return null
      for (const key of Object.keys(d.changes)) {
        if (!Object.hasOwn(d.previous, key)) return null
        view[key] = d.previous[key]
      }
    } else if (kind === 'start' && d.extra_turns) view.max_turns -= d.extra_turns
  }
  return view
}

export function quotaIssue(state, detail) {
  if (state !== 'blocked' || !detail?.startsWith('无法读取有效的订阅剩余额度')) return ''
  // Older records contain no diagnosis, only a generic login suggestion.
  return (
    detail.match(/^无法读取有效的订阅剩余额度（([^）]+)）/)?.[1] ||
    tr('继续时将重新查询订阅额度', 'Quota will be checked again when you resume')
  )
}
// All views, including replay, consume the same event-prefix projection.
export const stages = {
  source: tr('提交委托', 'Request'),
  goals: tr('形式化目标', 'Goals'),
  tree: tr('证明', 'Proof'),
  result: tr('交付', 'Delivery'),
}
export const stateName = {
  preparing: tr('准备中', 'Preparing'),
  setup_failed: tr('准备失败', 'Setup failed'),
  prepared: tr('待启动', 'Ready to start'),
  starting: tr('启动中', 'Starting'),
  running: tr('进行中', 'Running'),
  pausing: tr('正在暂停', 'Pausing'),
  paused: tr('已暂停', 'Paused'),
  waiting: tr('等待你的决定', 'Awaiting your decision'),
  blocked: tr('证明受阻', 'Proof blocked'),
  failed: tr('运行失败', 'Run failed'),
  stopping: tr('正在停止', 'Stopping'),
  stopped: tr('已停止', 'Stopped'),
  interrupted: tr('运行中断', 'Run interrupted'),
  completed: tr('已完成', 'Completed'),
}
export const live = (state) => ['preparing', 'starting', 'running', 'pausing', 'stopping'].includes(state)
export const isManager = (role) => /^(manager|director)(?:$|:)/.test(role)
export const managerState = {
  planning: tr('规划中', 'Planning'),
  checking: tr('检查本层方案', 'Reviewing this plan'),
  waiting: tr('等待依赖', 'Awaiting dependencies'),
  revising: tr('调整方案', 'Revise plan'),
  verifying: tr('正式核验中', 'Verifying'),
  done: tr('已完成', 'Completed'),
  blocked: tr('受阻中', 'Blocked'),
  abandoned: tr('已放弃', 'Abandoned'),
}
export const statusName = {
  pending: tr('待证明', 'Open'),
  assigned: tr('已派工', 'Assigned'),
  ready: tr('待派工', 'Ready'),
  preparing: tr('准备上下文', 'Preparing context'),
  queued: tr('模型排队中', 'Queued for model'),
  planning: tr('正在规划', 'Planning'),
  processing: tr('处理中', 'Processing'),
  interrupting: tr('正在中断', 'Interrupting'),
  building: tr('构建 Lean 依赖', 'Building Lean dependencies'),
  proving: tr('正在证明', 'Proving'),
  checking: tr('Lean 试检', 'Lean trial check'),
  delivered: tr('等待核验', 'Awaiting verification'),
  contested: tr('等待声明裁决', 'Awaiting conflict resolution'),
  conditional_checking: tr('条件核验中', 'Checking conditionally'),
  conditional: tr('条件核验通过', 'Conditional check passed'),
  invalidated: tr('条件核验失效', 'Conditional result invalidated'),
  applying: tr('Lean 正式核验', 'Lean verification'),
  accepted: tr('核验通过', 'Verified'),
  rejected: tr('需要重试', 'Retry needed'),
  awaiting_review: tr('待复核', 'Awaiting review'),
  blocked: tr('受阻中', 'Blocked'),
  refuted: tr('已证伪', 'Refuted'),
  paused: tr('已暂停', 'Paused'),
  failed: tr('失败', 'Failed'),
  interrupted: tr('已中断', 'Interrupted'),
  waiting: tr('待决定', 'Decision pending'),
  stopped: tr('已停止', 'Stopped'),
}
// A request, a negative job, a verifier event and a delivery have different scopes.
export function refutationEvent(d) {
  return (
    typeof d.goal === 'string' &&
    d.goal &&
    ((d.actor === 'system:verifier' && d.actor_type === 'system' && d.role === 'verifier') ||
      (d.actor == null && d.actor_type == null && [undefined, 'director', 'verifier'].includes(d.role)))
  )
}

export function registrationIssue(d) {
  if (d.outcome === 'success' && d.ok !== false) return ''
  if (d.outcome === 'waiting') return tr('否定检验等待登记', 'Negation check awaiting registration')
  if (!['denied', 'failed'].includes(d.outcome))
    return tr('否定检验登记待确认', 'Negation registration unconfirmed')
  const action =
    d.outcome === 'denied'
      ? tr('否定检验未获准登记', 'Negation registration denied')
      : tr('否定检验登记失败', 'Negation registration failed')
  // These calls normally persist only a class, never the exception text.
  const type = ['ProofError', 'RunError', 'RouteBusy', 'ValueError', 'PermissionError'].includes(d.error_type)
    ? d.error_type
    : ''
  const recorded = [d.detail, d.reason].find((s) => typeof s === 'string' && s.trim())
  const missing = tr('未记录具体原因', 'No specific reason recorded')
  return action + (!recorded && type ? ' (' + type + ')' : '') + tr('。', '. ') + (recorded || missing)
}

const outcomes = { proved: 'accepted', blocked: 'blocked' }
const jobKinds = new Set([
  'assigned',
  'delivered',
  'applying',
  'conditional_checking',
  'conditional',
  'invalidated',
  'accepted',
  'rejected',
  'awaiting_review',
  'released',
  'superseded',
])
// Job IDs belong to one goal. A task ID may survive several attempts.
// Consume only the displayed prefix, in journal order. Never infer succession
// from the worker, text, wall clock or the magnitude of a job number.
function assignmentHistory(current = new Map(), owner = new Map()) {
  const valid = (id) => Number.isSafeInteger(id) && id > 0
  function stale(key, id) {
    return owner.has(id) && (owner.get(id) !== key || current.get(key)?.id !== id)
  }
  function observe(e) {
    const { kind, data: d } = e
    if (!jobKinds.has(kind) && kind !== 'condition_closed') {
      if ((kind === 'building' || kind === 'proving') && stale(targetOf(e), d.job ?? d.job_id))
        return 'previous'
      return
    }
    const key = targetOf(e),
      prior = current.get(key),
      id = d.job ?? d.job_id,
      from = d.previous_job,
      to = d.replacement
    if (!key) return 'unknown'
    // Older projections can lose a recovered delivery's predecessor. Keep
    // the rejection visible, but do not let a stray acceptance revive it.
    // A linked successor gets its own record below.
    if (prior?.rejected && kind === 'delivered' && d.recovered === true && id !== prior.id)
      prior.recoveryGap = true
    if (kind === 'assigned' && (!valid(id) || (d.job_id != null && id !== d.job_id))) {
      if (prior) prior.unclear = true
      else current.set(key, { unclear: true })
      if (id == null && !prior?.id && from == null && to == null) return
      return 'unknown'
    }
    if (d.job != null && d.job_id != null && d.job !== d.job_id) return 'unknown'
    if (id == null) {
      // Legacy journals with no numbers can document an old receipt. It
      // cannot close a numbered assignment or create a new proof verdict.
      if (prior?.id || from != null || to != null) return 'unknown'
      if (kind === 'accepted' && !recoveredAcceptance(e)) return 'legacy'
      return
    }
    if (!valid(id) || (owner.has(id) && owner.get(id) !== key)) return 'unknown'
    if (stale(key, id)) return 'previous'
    if (kind === 'accepted' && (to != null || (d.task && d.goal && d.task !== d.goal))) return 'unknown'
    if (typeof d.task_id === 'string' && d.task_id.startsWith('prove:') && d.task_id !== 'prove:' + key)
      return 'unknown'
    if (from != null && (!valid(from) || id === from || (owner.has(from) && owner.get(from) !== key)))
      return 'unknown'
    if (to != null && (!valid(to) || id === to || owner.has(to) || (prior?.next && prior.next !== to)))
      return 'unknown'
    const changed = prior && prior.id !== id
    if (changed) {
      if (from != null && from !== prior.id) {
        if (prior.next === id) prior.conflict = true
        return 'unknown'
      }
      if (kind !== 'assigned') {
        if (!promoting(kind) && kind !== 'conditional_checking') return 'unknown'
        if (prior.conflict && from == null) return 'unknown'
        if (prior.next ? prior.next !== id : from !== prior.id) return 'unknown'
      }
    } else if (prior) {
      if (prior.next || (prior.retired && kind !== 'assigned')) return 'previous'
      if (prior.unclear && kind === 'accepted') return 'unknown'
      if (
        prior.recoveryGap &&
        (kind === 'applying' || kind === 'accepted' || (kind === 'delivered' && d.recovered !== true))
      )
        return 'unknown'
      if (from != null && from !== prior.from) return 'unknown'
      if (prior.task && d.task_id && d.task_id !== prior.task && kind !== 'assigned') return 'unknown'
      if (kind === 'accepted' && prior.accepted) return 'duplicate'
    } else if (from != null) {
      if (!promoting(kind) && kind !== 'assigned' && kind !== 'conditional_checking') return 'unknown'
      owner.set(from, key)
    }
    const active = !prior || changed ? { id, from: prior?.id ?? from } : prior
    active.task = d.task_id || active.task
    if (kind === 'assigned') active.unclear = false
    if (kind === 'assigned' || kind === 'delivered') active.recoveryGap = false
    active.rejected = kind === 'rejected'
    active.next = to
    active.retired = kind === 'superseded' || kind === 'released'
    active.accepted = kind === 'accepted'
    current.set(key, active)
    owner.set(id, key)
  }
  function staleSnapshot(job) {
    const prior = current.get(job.goal)
    if (job.state === 'accepted' && !valid(job.id)) return true
    if (stale(job.goal, job.id)) return true
    return (
      job.state === 'accepted' &&
      prior &&
      (prior.unclear || prior.recoveryGap || prior.retired || prior.next || prior.id !== job.id)
    )
  }
  // Each seek must start with a private copy of mutable receipt state.
  function fork() {
    const snapshot = new Map()
    for (const [key, value] of current) snapshot.set(key, { ...value })
    return assignmentHistory(snapshot, new Map(owner))
  }
  return { observe, stale, staleSnapshot, fork }
}
const promoting = (state) => state === 'applying' || state === 'delivered'
const matchingJob = (job, id) => (job?.id != null && id != null && job.id !== id ? undefined : job)
const working = new Set([
  'assigned',
  'preparing',
  'building',
  'proving',
  'applying',
  'conditional_checking',
  'processing',
  'checking',
  'planning',
  'contested',
  'interrupting',
])
export const waitingStatus = { queued: 'clock', ready: 'sort', delivered: 'shield' }
// Only a task_queued receipt means a request entered model admission.
export const taskPhase = { task_ready: 'ready', task_preparing: 'preparing', task_queued: 'queued' }
// proof.edit emits a start event only when it also runs a draft check.
export const draftCheck = (tool) => tool === 'lean.check' || tool === 'proof.edit'
export const trim = (str, n) => (String(str || '').length > n ? str.slice(0, n - 1) + '…' : str || '')
export const clean = (text) => (text || '').replace(/^用户委托范围\s*·\s*/, '').trim()
// All dates in this archive are offsets from a fixed UTC epoch. Hours keep
// increasing across midnight, independently of the reader's time zone.
const replayEpoch = Date.UTC(2000, 0, 1)
const hms = (s) =>
  [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':')
export const time = (date) => {
  const seconds = Math.floor((new Date(date) - replayEpoch) / 1000)
  return Number.isFinite(seconds) && seconds >= 0 ? hms(seconds) : ''
}
// The archive has relative timestamps. Never expose the synthetic epoch
// or let the visitor's timezone change the grouping.
export function replayDay(date) {
  if (!date) return ''
  const ms = Date.parse(date) - replayEpoch
  if (!Number.isFinite(ms) || ms < 0) return ''
  const day = Math.floor(ms / 86400000) + 1
  return tr('第 ' + day + ' 天', 'Day ' + day)
}
// Even the last frame belongs to the recording, never the visitor's clock.
export function runElapsed(frame) {
  const clock = frame.clock
  if (!clock || !Number.isFinite(clock.ms) || (clock.since && !frame.active)) return '--:--:--'
  const end = Date.parse(frame.events.at(-1)?.time)
  const s = Math.floor((clock.ms + (clock.since ? end - Date.parse(clock.since) : 0)) / 1000)
  if (!Number.isFinite(s) || s < 0) return '--:--:--'
  return hms(s)
}
export function title(run) {
  const text = clean(run.statement) || run.goal
  if (isEnglish() && run.title) return run.title
  return (
    text.match(/^(?:请)?(?:证明|形式化)?((?:定理|命题|引理)[一二三四五六七八九十0-9]+)/)?.[1] ||
    text.match(/论文 (.+?\.tex)/)?.[1] ||
    trim(text.replace(/[.。]$/, ''), 20)
  )
}
export const alternativeGoal = (d) =>
  typeof d.task_id === 'string' && d.task_id.startsWith('alternative:')
    ? d.task_id.slice('alternative:'.length)
    : null
const isPlan = (e) =>
  e.kind === 'model_request' &&
  isManager(e.data.role || e.agent) &&
  e.data.task === 'plan' &&
  !alternativeGoal(e.data)
const isDeclare = (e) => ['declare', 'declare_bundle'].includes(e.kind)
export const restoredReceipt = tr('补记验收记录', 'Acceptance record restored')
export const recoveredAcceptance = (e) => e.kind === 'accepted' && !!e.data.recovered
export const recoveredDeclaration = (e) => isDeclare(e) && e.data.recovered === true
export const recoveryLabel = (n) =>
  tr(`恢复 ${n} 项 Lean 声明`, `Restore ${n} Lean declaration${n === 1 ? '' : 's'}`)
export const sameRecovery = (prior, next) =>
  prior?.kind === next.kind &&
  prior.data.recovered === true &&
  next.data.recovered === true &&
  prior.agent === next.agent &&
  prior.data.batch === next.data.batch &&
  prior.data.task_id === next.data.task_id &&
  prior.data.workspace === next.data.workspace &&
  prior.id + 1 === next.id &&
  Math.floor(Date.parse(prior.time) / 1000) === Math.floor(Date.parse(next.time) / 1000)
const isVerify = (e) =>
  e.kind === 'acceptance_started' ||
  e.kind === 'partial_started' ||
  (e.kind === 'tool_started' && e.data.tool === 'verify.run')
const isSplit = (e) =>
  e.kind === 'split' ||
  (e.kind === 'tool_call' && e.data.tool === 'plan.split' && e.data.outcome === 'success')
const targetOf = (e) => e.data.goal || e.data.task
export const recoverySteps = {
  split: tr('拆分证明组', 'Split proof group'),
  doctor: tr('交由 Doctor 诊断', 'Send to Doctor'),
  retry: tr('重新派工', 'Reassign'),
  pause: tr('等待恢复', 'Awaiting restart'),
}
// Old journals used issue_resolved even for a dispatch, pause or removed dependency.
// Only an explicit verification can mark the underlying issue resolved.
const handled = { label: tr('已处理', 'Handled'), icon: 'journal' }
const verified = { label: tr('问题已解决', 'Issue resolved'), icon: 'tick' }
const blocked = { label: tr('仍受阻', 'Still blocked'), icon: 'alert' }
const issueActions = {
  dispatch: { label: tr('已重新派工', 'Reassigned'), icon: 'branch' },
  route: { label: tr('已调整路线', 'Route revised'), icon: 'route' },
  replan: { label: tr('已退回规划', 'Returned to planning'), icon: 'route' },
  wait: { label: tr('等待依赖', 'Waiting for dependencies'), icon: 'clock' },
  blocked,
  'task.block': blocked,
  stop: blocked,
}
// Keep the original reason in the journal and node details. The compact
// delivery card should show a recorded gap before scheduling commentary.
export function blockerSummary(reason) {
  const missing = /(?:缺少|尚缺|仍缺|还缺|尚未证明|未能证明|\b(?:missing|lacks?|remains? unproved)\b)/i
  const statements = reason.split(/[。；\n]|(?<=\.)\s+/).map((s) => s.trim())
  const gap = statements.find((s) => missing.test(s))
  if (!gap) return reason
  const at = gap.search(missing)
  const cause = at > 30 && /[，,:：]\s*$/.test(gap.slice(0, at)) ? gap.slice(at) : gap
  return cause.replace(/`([\w.']+)`/g, '$1')
}

export function issueOutcome(e) {
  if (e.kind !== 'issue_handled' && e.kind !== 'issue_resolved') return
  const action = e.data.action
  if (e.kind === 'issue_resolved' && action === 'verified') return verified
  return Object.hasOwn(issueActions, action) ? issueActions[action] : handled
}
export const branchEvents = {
  route_wait: tr('等待旧路线交接', 'Awaiting handoff from previous route'),
  route_resumed: tr('已切换路线', 'Route changed'),
  route_discarded: tr('换线方案已撤回', 'Proposed route withdrawn'),
  refutation_reconnected: tr('恢复反例检验', 'Resume counterexample check'),
  interface_repaired: tr('修复声明环境', 'Repair declaration environment'),
  branch_reopened: tr('恢复分支', 'Resume branch'),
  partial_unchanged: tr('无需重复核验', 'No recheck needed'),
}

// Select meaningful moments; omit transport and repeated tool chatter. Keep exact IDs,
// including several transitions that can share the same wall-clock millisecond.
export function moments(run) {
  if (run.events_truncated || !run.events.length) return []
  const all = run.events,
    assignments = assignmentHistory(),
    marks = []
  const mark = (e, label) => {
    if (marks.at(-1)?.id === e.id) return
    const item = { id: e.id, label, time: e.time }
    // A task may invalidate several other claims. Use the recorded subject only.
    if (e.data.goal && !recoveredDeclaration(e) && !(e.data.goals?.length > 1)) {
      item.goal = e.data.goal
      item.kind = e.kind
    }
    marks.push(item)
  }
  mark(all[0], stages.source)
  let plan = false,
    scope = false
  for (let i = 0; i < all.length; i++) {
    const e = all[i]
    const k = e.kind,
      d = e.data
    if (alternativeGoal(d)) {
      if (k === 'model_request') mark(e, tr('备选证明', 'Alternative proof'))
      continue
    }
    if (assignments.observe(e)) continue
    // A repair backfills declarations already visible from the beginning of the
    // journal. Compress just its milestones, keeping all event IDs addressable.
    if (recoveredDeclaration(e)) {
      const first = i
      while (i + 1 < all.length && sameRecovery(all[i], all[i + 1])) i++
      mark(all[i], recoveryLabel(i - first + 1))
      continue
    }
    if (k === 'setup' && ['environment', 'project'].includes(d.task))
      mark(
        e,
        d.task === 'project'
          ? tr('准备工程文件', 'Prepare project files')
          : tr('准备环境中', 'Preparing environment'),
      )
    if (k === 'model_request' && d.task === 'intake' && !scope) mark(e, tr('理解委托', 'Interpret request'))
    if (k === 'commission') {
      mark(e, tr('确认形式化目标', 'Confirm formal goals'))
      scope = true
    }
    if (isPlan(e) && (!plan || e.data.goal)) {
      mark(e, scope ? tr('规划证明', 'Plan proof') : tr('解析目标', 'Parse goals'))
      plan = true
    }
    if (Object.hasOwn(taskPhase, k)) {
      const label = k === 'task_queued' ? tr('任务入队', 'Task queued') : statusName[taskPhase[k]]
      if (marks.at(-1)?.label === label) marks.pop()
      mark(e, label)
    }
    if (k === 'tool_started' && draftCheck(d.tool)) mark(e, statusName.checking)
    if (
      (k === 'split' && marks.at(-1)?.label !== tr('展开子目标', 'Expand subgoals')) ||
      (isSplit(e) && d.children?.length)
    )
      mark(e, tr('展开子目标', 'Expand subgoals'))
    if (isDeclare(e)) mark(e, tr('登记 Lean 声明', 'Register Lean declaration'))
    if (k === 'assigned' && !d.handoff && marks.at(-1)?.label !== tr('派发任务', 'Assign tasks'))
      mark(e, tr('派发任务', 'Assign tasks'))
    if (k === 'proof_batch')
      mark(
        e,
        d.mode === 'solo' ? tr('整组直证', 'Direct proof of full group') : tr('分组证明', 'Grouped proof'),
      )
    if (k === 'batch_checking') mark(e, tr('联合试编译', 'Batch compilation'))
    if (k === 'proof_handoff' && d.reason !== 'invalid_output')
      mark(
        e,
        d.to === 'grouped' ? tr('拆分证明组', 'Split proof group') : tr('移交规划', 'Hand off to planning'),
      )
    if (k === 'model_recovery' && Object.hasOwn(recoverySteps, d.stage)) mark(e, recoverySteps[d.stage])
    if (Object.hasOwn(branchEvents, k)) {
      if ((k === 'branch_reopened' || k === 'interface_repaired') && marks.at(-1)?.label === branchEvents[k])
        marks.pop()
      mark(e, branchEvents[k])
    }
    if (k === 'doctor_requested' || k === 'doctor_decision')
      mark(e, k === 'doctor_requested' ? tr('请求诊断', 'Request diagnosis') : tr('诊断结果', 'Diagnosis'))
    if (
      k === 'tenon' &&
      d.text?.startsWith('lake build') &&
      marks.at(-1)?.label === tr('派发任务', 'Assign tasks')
    )
      mark(e, tr('构建依赖', 'Build dependencies'))
    if (k === 'applying' && (!d.checkpoint || d.promoting == null))
      mark(e, tr('核验候选', 'Verify candidate'))
    if (k === 'checkpoint_started')
      mark(e, d.goals?.length > 1 ? tr('联合核验', 'Batch verification') : tr('核验候选', 'Verify candidate'))
    if (k === 'checkpoint_verified' && d.goals?.length > 1)
      mark(
        e,
        d.outcome === 'success'
          ? tr('联合核验通过', 'Batch verification passed')
          : tr('联合核验未通过', 'Batch verification failed'),
      )
    if (['conditional_checking', 'conditional', 'invalidated'].includes(k))
      mark(
        e,
        k === 'invalidated' && run.goals?.[d.goal]?.refutes
          ? tr('反例核验已失效', 'Counterexample check invalidated')
          : statusName[k],
      )
    if (k === 'refuted' && refutationEvent(d)) mark(e, tr('证伪记录', 'Refutation recorded'))
    if (k === 'replanned') mark(e, tr('调整证明路线', 'Revise proof route'))
    if (k === 'route') mark(e, d.version > 1 ? tr('调整方案', 'Revise plan') : tr('确定方案', 'Choose plan'))
    if (k === 'issue_opened') mark(e, tr('反馈问题', 'Report issue'))
    const outcome = issueOutcome(e)
    if (outcome) mark(e, outcome.label)
    if (k === 'manager_state' && ['waiting', 'revising', 'abandoned'].includes(d.status))
      mark(e, managerState[d.status])
    if (k === 'model_request' && d.task === 'conflict' && isManager(d.role))
      mark(e, tr('裁决声明冲突', 'Resolve declaration conflict'))
    if (k === 'conflict_resolved') mark(e, tr('裁决结果', 'Decision'))
    if (k === 'model_request' && (d.role === 'prover' || e.agent?.startsWith('worker-')))
      mark(e, tr('执行证明', 'Prove goal'))
    if (k === 'accepted' && !recoveredAcceptance(e)) mark(e, tr('节点通过', 'Node verified'))
    if (k === 'rejected' && !d.handoff) mark(e, tr('需要重试', 'Retry needed'))
    if (k === 'acceptance_started') mark(e, tr('整体验收', 'Final review'))
    if (k === 'partial_started') mark(e, tr('重验已有成果', 'Recheck existing results'))
    if (
      k === 'tool_started' &&
      d.tool === 'verify.run' &&
      ![tr('整体验收', 'Final review'), tr('重验已有成果', 'Recheck existing results')].includes(
        marks.at(-1)?.label,
      )
    )
      mark(e, tr('核验已交回的证明', 'Verify submitted proofs'))
    if (k === 'verified' || k === 'partial_verified') mark(e, tr('核验结果', 'Verification result'))
    if (k === 'model_request' && d.task === 'delivery') mark(e, tr('整理交付', 'Prepare delivery'))
    if (k === 'decision' || k === 'control')
      mark(e, k === 'decision' ? tr('请求决定', 'Request a decision') : tr('控制请求', 'Control request'))
    if (k === 'state' && !live(d.state))
      mark(
        e,
        quotaIssue(d.state, d.detail)
          ? tr('额度读取失败', 'Quota unavailable')
          : budgetStop(d.state, d.detail, d.category)
            ? tr('预算暂停', 'Paused at budget limit')
            : stateName[d.state] || d.state,
      )
    if (k === 'start' && marks.length > 1)
      mark(e, d.recheck ? tr('请求重验', 'Request recheck') : tr('恢复运行', 'Resume run'))
  }
  if (live(run.state)) {
    const last = all.at(-1)
    mark(last, recoveredAcceptance(last) ? restoredReceipt : tr('最新进度', 'Latest progress'))
  }
  return marks
}

export function momentTitle(marks, index, id) {
  const mark = marks[index]
  if (!id || !mark.goal) return mark.label
  // Only examine neighbours in the same displayed second. Never merge or renumber steps.
  const second = Math.floor(Date.parse(mark.time) / 1000)
  let position = 1,
    count = 1
  for (const direction of [-1, 1]) {
    for (
      let i = index + direction;
      marks[i] && Math.floor(Date.parse(marks[i].time) / 1000) === second;
      i += direction
    ) {
      if (marks[i].goal !== mark.goal || marks[i].kind !== mark.kind || marks[i].label !== mark.label)
        continue
      if (direction < 0) position++
      count++
    }
  }
  return id + (count > 1 ? ` (${position}/${count})` : '') + ' ' + mark.label
}

// Only materialize code visible at the current frame. A LeanBlock can stand on
// its own (definition) or provide the formal statement attached to a Claim.
export function leanBlock(kind, source) {
  return {
    type: 'LeanBlock',
    kind,
    name: source.name || source.decl,
    workspace: source.workspace,
    file: source.file,
    code: source.code || source.header,
    line: source.line,
    refs: source.refs || [],
    notation: source.notation || [],
  }
}
class Claim {
  constructor(fields, block) {
    Object.assign(this, fields)
    this.type = fields.group ? 'Group' : 'Claim'
    this.leanBlock = block
  }
  get decl() {
    return this.leanBlock?.name ?? null
  }
  get file() {
    return this.leanBlock?.file ?? null
  }
  get header() {
    return this.leanBlock?.code ?? null
  }
}

// Only a complete, immutable journal is indexed. Its event IDs are consecutive.
// Keep sparse checkpoints of reducer state, never complete rendered graphs.
const replayIndexes = new WeakMap()
const interval = 16384
function replayIndex(run) {
  const events = run.events
  if (run.events_truncated || events.length < interval) return null
  let index = replayIndexes.get(events)
  if (index?.goals === run.goals && index?.length === events.length) return index
  if (!events.every((e, i) => e.id === i + 1)) return null
  index = {
    goals: run.goals,
    length: events.length,
    routes: events.filter((e) => isSplit(e) || e.kind === 'replanned' || e.kind === 'route'),
    checkpoints: new Map(),
  }
  replayIndexes.set(events, index)
  return index
}

// Event payloads are immutable. Only clone collections and records that the
// next event (or projection into a frame) may update in place.
function copyCheckpoint(source) {
  function copyEntries(map, copy) {
    const result = new Map()
    for (const [k, value] of map) result.set(k, copy(value))
    return result
  }
  const record = (obj) => ({ ...obj })
  const list = (array) => array.slice()
  return {
    ...source,
    goals: record(source.goals),
    jobs: copyEntries(source.jobs, record),
    joint: new Map(source.joint),
    splits: copyEntries(source.splits, (set) => new Set(set)),
    blocks: new Set(source.blocks),
    decisions: new Map(source.decisions),
    activity: copyEntries(source.activity, list),
    models: new Map(source.models),
    plans: copyEntries(source.plans, record),
    revised: new Map(source.revised),
    retired: new Set(source.retired),
    refuted: new Set(source.refuted),
    assignments: source.assignments.fork(),
    receiptNotes: new Map(source.receiptNotes),
    failures: new Map(source.failures),
    unresolved: list(source.unresolved),
    managers: new Map(source.managers),
    issues: copyEntries(source.issues, (map) => new Map(map)),
    versions: copyEntries(source.versions, list),
    handoffs: new Map(source.handoffs),
    clock: source.clock && record(source.clock),
  }
}

// Only follow direct calls attested by Core. Iterate the growing Map once so
// a shared or deeply nested historical proof has a single, read-only node.
function includeProofs(nodes, { nodes: prior = {}, edges = {} }) {
  for (const [key, caller] of nodes) {
    if (caller.archived || caller.group || !Object.hasOwn(edges, key)) continue
    // A retained declaration can be in recheck. Core already restricts this
    // overlay to committed calls and the live view, never a speculative edge.
    const seen = new Set(caller.children)
    for (const id of edges[key]) {
      if (id === key || seen.has(id)) continue
      let child = nodes.get(id)
      if (!child) {
        const g = prior[id]
        if (g?.verified !== true || !g.decl || !g.file || g.archived || g.kind === 'group') continue
        if (Object.hasOwn(g, 'proof_current') && g.proof_current !== true) continue
        if (g.proof_status && g.proof_status !== 'proved') continue
        child = new Claim(
          {
            key: id,
            statement: g.statement || g.short_name || g.decl,
            source: g.source,
            reused: true,
            definition: g.kind === 'definition',
            children: [],
            routes: [],
            modules: [],
            issues: [],
            events: [],
            status: 'accepted',
            verdict: 'accepted',
          },
          leanBlock(g.kind, g),
        )
        nodes.set(id, child)
      }
      if (child.archived || child.group) continue
      // Keep plan edges distinguishable even when a call points at a plan node.
      if (!caller.reused) caller.planChildCount ??= caller.children.length
      caller.children.push(id)
      seen.add(id)
    }
  }
}

// This only permits keeping an inert drawing. Never merge previous references,
// bindings or verdicts into the live projection, even for a single poll.
export function sameGraphDuringRefresh(previous, next) {
  // A specifically identified read gap is different from an intentional
  // partial result or a verified source change. The existing single expiry
  // still applies and every check below must pass.
  const unavailable =
    next.reference_scope === 'limited' &&
    !next.reference_partial &&
    next.reference_missing > 0 &&
    ['operations', 'receipts', 'workspace'].includes(next.reference_reason)
  if (
    (next.reference_scope !== 'refresh' && !unavailable) ||
    next.proof_dependencies ||
    previous?.reference_scope !== 'snapshot' ||
    previous.state !== 'running' ||
    next.state !== 'running' ||
    previous.integrity ||
    next.integrity ||
    next.historyChanged ||
    previous.id !== next.id ||
    previous.created !== next.created ||
    previous.revision !== next.revision ||
    previous.goal !== next.goal ||
    JSON.stringify(previous.scope) !== JSON.stringify(next.scope)
  )
    return false

  // Check the delta even for windowed journals. A gap, rewind or explicit
  // invalidation overrides the refresh flag, including before goals catch up.
  const end = previous.event_count ?? previous.events.at(-1)?.id ?? 0
  let id = next.event_count ?? next.events.at(-1)?.id ?? 0
  if (id < end) return false
  const overlap = next.events.at(-1 - (id - end))
  if (overlap && (overlap.id !== end || overlap.kind !== previous.events.at(-1)?.kind)) return false
  for (let i = next.events.length - 1; id > end; i--, id--) {
    const event = next.events[i]
    if (
      event?.id !== id ||
      isSplit(event) ||
      ['commission', 'route', 'replanned', 'invalidated', 'refuted', 'accepted'].includes(event.kind)
    )
      return false
  }
  const invalidated = (job) => job.state === 'invalidated'
  if (next.jobs?.some(invalidated)) {
    const known = new Set(previous.jobs?.filter(invalidated).map((job) => job.id))
    if (next.jobs.some((job) => invalidated(job) && !known.has(job.id))) return false
  }

  // Missing references can renumber display aliases and temporarily turn
  // *all* current bindings into pending ones. Keep every structural field.
  const structure = ({ display_id, proof_current, proof_status, ...goal }) => JSON.stringify(goal)
  const keys = Object.keys(next.goals)
  if (keys.length !== Object.keys(previous.goals).length) return false
  const unchecked = !keys.some((key) => next.goals[key].proof_current === true)
  return keys.every((key) => {
    const before = previous.goals[key],
      after = next.goals[key]
    if (!Object.hasOwn(previous.goals, key) || structure(before) !== structure(after)) return false
    if (before.proof_current === after.proof_current && before.proof_status === after.proof_status)
      return true
    if (!unchecked || after.proof_status !== 'pending') return false
    // A checked negation can itself remain pending: its verdict belongs to
    // the subject, while proof_current belongs to the binding.
    return (
      ['proved', 'refuted'].includes(before.proof_status) ||
      (before.proof_status === 'pending' && before.proof_current === true && after.proof_current === false)
    )
  })
}

// Never echo the raw error. For existing monitors without display codes,
// recognize only known failure signatures, with an explicit unknown fallback.
const oldFailures = [
  ['protocol', /\(unsupported_protocol\)/i],
  [
    'credentials',
    /登录(?:状态)?(?:已)?(?:过期|失效)|请.{0,8}登录|身份验证失败|鉴权失败|authentication failed|unauthorized|not logged in|invalid_api_key/i,
  ],
  ['quota', /模型服务额度受限|usage_limit|insufficient_quota|额度已用完/i],
  ['client-config', /Codex rejected config\/read \((?:api_error|client_config)\)/i],
  ['model-service', /模型服务异常，已停止新请求|\(api_error\)/i],
  ['environment-import', /Mathlib 导入失败/],
  [
    'resources',
    /系统文件或内存资源不足|当前进程文件余量不足|本机资源仍在占用|too many open files|\(resources\)/i,
  ],
  ['storage', /磁盘空间不足|no space left on device|ENOSPC/i],
  ['io', /disk i\/o error|磁盘读写|读写磁盘失败|无法写入运行记录|磁盘读写错误/i],
  ['check-timeout', /(?:Lean|核验|验证|编译).{0,10}(?:超时|timed out)/i],
  [
    'timeout',
    /Codex turn timed out|(?:模型|model|codex)(?:响应|请求|连续两次请求| (?:request|response))?\s*(?:超时|timed out|timeout)/i,
  ],
  ['response', /模型回复格式异常|invalid model response/i],
  [
    'connection',
    /连接模型服务失败|无法连接.*模型|(?:模型|model service).{0,40}connection (?:refused|reset)|网络连接中断/i,
  ],
  ['verification', /核验未通过|核验失败|验证未通过|verification failed/i],
]
const failureCopy = {
  protocol: [
    tr('本机 Codex CLI 版本不兼容', 'The local Codex CLI is incompatible'),
    tr('请更新运行环境后继续', 'Update the environment before resuming'),
  ],
  credentials: [
    tr('模型连接验证失败', 'Model authentication failed'),
    tr('请检查连接或重新登录后继续', 'Check the connection or sign in again to resume'),
  ],
  quota: [
    tr('模型服务额度不足', 'The model quota is exhausted'),
    tr('请确认额度可用后继续', 'Check the quota before resuming'),
  ],
  'client-config': [
    tr('无法读取本机 Codex 配置', 'Could not read the local Codex configuration'),
    tr('请在环境设置中检查连接后重试', 'Check your connection in Environment settings and retry'),
  ],
  'model-service': [
    tr('模型服务请求失败', 'The model request failed'),
    tr('请检查连接和额度后重试', 'Check the connection and quota before retrying'),
  ],
  'environment-import': [
    tr('Mathlib 导入未完成', 'Mathlib import did not finish'),
    tr('请检查本机资源和 Lean 环境后重试', 'Check local resources and your Lean environment before retrying'),
  ],
  resources: [
    tr('本机文件或内存资源不足', 'File or memory resources are low'),
    tr('请等资源释放后重试', 'Wait for resources to become available and try again'),
  ],
  storage: [tr('磁盘空间不足', 'Disk space is low'), tr('请清理空间后继续', 'Free up space before resuming')],
  io: [
    tr('无法读写运行记录', 'The run log could not be read or saved'),
    tr('请检查磁盘和目录权限后继续', 'Check disk access before resuming'),
  ],
  'check-timeout': [
    tr('核验超时', 'Verification timed out'),
    tr('请检查核验时限后继续', 'Check the time limit before resuming'),
  ],
  timeout: [
    tr('模型请求超时', 'The model request timed out'),
    tr('请检查网络后继续运行', 'Check your connection and resume'),
  ],
  response: [
    tr('模型回复格式异常', 'The model response was invalid'),
    tr('请检查模型设置后继续', 'Check the model settings before resuming'),
  ],
  connection: [
    tr('无法连接模型服务', 'Could not connect to the model service'),
    tr('请检查连接设置后继续', 'Check the connection settings before resuming'),
  ],
  verification: [tr('核验未通过', 'Verification did not pass')],
  setup: [tr('项目准备未完成', 'Project setup was incomplete')],
  interrupted: [
    tr('后台运行已中断', 'Background processing stopped'),
    tr('可从上次进度继续', 'Resume from the previous checkpoint'),
  ],
  unknown: [tr('运行中断，暂时无法确定原因', 'The run stopped for an unknown reason')],
}
export function failureText(state, detail, { resume = false, recovered = false, code } = {}) {
  if (!['failed', 'interrupted', 'setup_failed'].includes(state)) return null
  const text = typeof detail === 'string' ? detail.slice(0, 8192) : ''
  const fallback = state === 'setup_failed' ? 'setup' : state === 'interrupted' ? 'interrupted' : 'unknown'
  const kind =
    typeof code === 'string' && Object.hasOwn(failureCopy, code)
      ? code
      : oldFailures.find(([, re]) => re.test(text))?.[0] || fallback
  const [reason, action] = failureCopy[kind]
  return {
    kind,
    text: recovered
      ? reason + tr('，已恢复运行。', '. The run resumed.')
      : reason + (action && resume ? tr('，', '. ') + action : '') + tr('。', '.'),
  }
}

export function project(run, through = null) {
  const historical = through != null
  const index = historical && Number.isInteger(through) ? replayIndex(run) : null
  const events = index
    ? run.events.slice(0, Math.max(through, 0))
    : historical
      ? run.events.filter((e) => e.id <= through)
      : run.events_truncated && run.task_prefix
        ? [...run.task_prefix, ...run.events]
        : run.events
  const cut = historical ? through : Infinity
  const scope = run.scope?.event_id <= cut ? run.scope : null
  // A frame before the commission must never borrow its later scope.
  const checkpoints = (!run.scope || scope) && index?.checkpoints
  let start = checkpoints ? Math.floor(events.length / interval) * interval : 0
  while (start && !checkpoints.has(start)) start -= interval
  const restored = start ? copyCheckpoint(checkpoints.get(start)) : {}
  const {
    goals = { ...run.goals },
    jobs = new Map(),
    joint = new Map(),
    splits = new Map(),
    blocks = new Set(),
    decisions = new Map(),
    activity = new Map(),
    models = new Map(),
    plans = new Map(),
    revised = new Map(),
    retired = new Set(),
    refuted = new Set(),
    assignments = assignmentHistory(),
    receiptNotes = new Map(),
    failures = new Map(),
    unresolved = [],
    managers = new Map(),
    issues = new Map(),
    versions = new Map(),
    handoffs = new Map(),
  } = restored
  const currentEvidence =
    !historical && !run.integrity && Object.values(goals).some((g) => Object.hasOwn(g, 'proof_current'))
  const replayClock = historical || run.run_clock === undefined
  let {
    partial = false,
    accepting = false,
    rechecking = false,
    state = 'prepared',
    detail = '',
    request = '',
    verify = false,
    certified = false,
    delivering = false,
    note = '',
    planned = false,
    plan = false,
    started = false,
    announced = false,
    inventoried = false,
    latestAssignment = null,
    lastFailure = null,
    clock = replayClock ? (run.events_truncated ? null : { ms: 0, since: null }) : run.run_clock,
  } = restored
  const dynamic = new Set(),
    initial = new Map(),
    later = new Map()
  // A replan replaces the edge set. For a preloaded tree with no earlier
  // split event, its first 'previous' list is the original visible branch.
  for (const e of index?.routes ?? run.events) {
    if (!isSplit(e) && e.kind !== 'replanned' && e.kind !== 'route') continue
    const key = targetOf(e)
    if (['replanned', 'route'].includes(e.kind)) {
      if (!dynamic.has(key)) {
        const v = e.data.version || 1
        const prior = run.goals[key]?.routes?.[v - 2]
        initial.set(key, e.data.previous || prior?.children || [])
        if (!start && historical && prior) versions.set(key, goals[key].routes.slice(0, v - 1))
      }
      if (e.id > cut && !later.has(key)) {
        later.set(key, Array.isArray(e.data.previous) ? e.data.previous : [])
      }
    }
    dynamic.add(key)
  }
  for (let i = start; i < events.length; ++i) {
    if (checkpoints && i && i % interval === 0 && !checkpoints.has(i)) {
      checkpoints.set(
        i,
        copyCheckpoint({
          goals,
          jobs,
          joint,
          splits,
          blocks,
          decisions,
          activity,
          models,
          plans,
          revised,
          retired,
          refuted,
          assignments,
          receiptNotes,
          failures,
          unresolved,
          lastFailure,
          managers,
          issues,
          versions,
          handoffs,
          partial,
          accepting,
          rechecking,
          state,
          detail,
          request,
          verify,
          certified,
          delivering,
          note,
          planned,
          plan,
          started,
          announced,
          inventoried,
          latestAssignment,
          clock,
        }),
      )
    }
    const e = events[i]
    const k = e.kind,
      d = e.data,
      key = targetOf(e),
      id = d.task_id || e.agent
    if (k === 'setup') state = 'preparing'
    if (k === 'prepared' && state === 'preparing') state = 'prepared'
    if (replayClock && clock) {
      if (k === 'start' && clock.since) clock = null
      if (k === 'state') {
        if (d.state === 'running') clock.since ??= e.time
        else if (clock.since) {
          const ms = Date.parse(e.time) - Date.parse(clock.since)
          if (ms >= 0) {
            clock.ms += ms
            clock.since = null
          } else clock = null
        }
      }
    }
    // The speculative Manager borrows a real model slot but never owns the
    // proof job or enters the normal planning queue.
    if (alternativeGoal(d)) {
      if (k === 'model_request') models.set(id, { task: 'alternative' })
      if (['model_result', 'alternative_ready', 'alternative_skipped'].includes(k)) models.delete(id)
      continue
    }
    if (k === 'start' || (k === 'state' && d.state === 'running')) {
      started = true
      state = k === 'start' ? 'starting' : 'running'
      detail = ''
      request = ''
      partial = accepting = rechecking = verify = certified = delivering = false
      note = ''
      models.clear()
      plans.clear()
      if (k === 'start') joint.clear()
      if (k === 'start')
        for (const job of jobs.values()) {
          if (
            job.task_id &&
            [
              'assigned',
              'preparing',
              'queued',
              'building',
              'proving',
              'processing',
              'checking',
              'interrupting',
              'interrupted',
              'paused',
            ].includes(job.state)
          )
            job.state = 'ready'
        }
    }
    if (k === 'control') {
      request = d.request
      state = live(state)
        ? request === 'stop'
          ? 'stopping'
          : 'pausing'
        : request === 'stop'
          ? 'stopped'
          : 'paused'
    }
    if (k === 'state') {
      state = d.state
      detail = d.detail || ''
      if (state === 'running') {
        for (const incident of unresolved) {
          const { state: previous, detail: raw } = incident.data
          failures.set(incident.id, {
            ...failureText(previous, raw, { recovered: true, code: incident.data.failure_code }),
            recovered: true,
          })
        }
        unresolved.length = 0
      }
      const problem = failureText(state, detail, { code: d.failure_code })
      lastFailure = problem ? e : null
      if (problem) {
        failures.set(e.id, problem)
        unresolved.push(e)
      }
      if (!live(state)) {
        verify = false
        models.clear()
      }
    }
    if (k === 'decision') decisions.set(d.number, d.question)
    if (k === 'decision_resolved') decisions.delete(d.number)
    if (k === 'scope_materialized') inventoried = true
    if (k === 'commission' || isDeclare(e)) announced = true
    if (
      !planned &&
      isPlan(e) &&
      (scope?.items?.length > 1 ||
        Object.values(goals).some((g) => g.declared_event != null && g.declared_event <= e.id))
    )
      planned = true
    if (isPlan(e) || isSplit(e) || k === 'assigned' || k === 'manager_state') plan = true
    if (isSplit(e)) {
      // A legacy inferred split mirrors the current plan. A later route's
      // recorded predecessor is the only defensible fallback across a replan.
      if (historical && later.has(key) && (d.children_inferred || !Array.isArray(d.children))) {
        if (!splits.has(key)) splits.set(key, new Set(later.get(key)))
        continue
      }
      if (!splits.has(key)) splits.set(key, new Set())
      for (const child of d.children || []) splits.get(key).add(child)
    }
    if (k === 'manager_state') managers.set(key, d)
    // Only legacy holds precede assignment. Job-scoped waits belong to the
    // Prover's own timeline, never to a later pending goal of the same name.
    if (k === 'dispatch_wait' && d.job == null && !d.status) handoffs.set(key, d)
    if (k === 'assigned' || k === 'route') handoffs.delete(key)
    if (k === 'start') handoffs.clear()
    if (k === 'issue_opened' || issueOutcome(e)) {
      if (!issues.has(key)) issues.set(key, new Map())
      if (k === 'issue_opened') issues.get(key).set(d.source, d)
      else issues.get(key).delete(d.source)
    }
    if (k === 'route') {
      // A later edit can remove or replace a child. At a replay cut, use
      // exactly the description and dependency set that the parent received.
      for (const c of d.children_info || []) {
        if (historical || !Object.hasOwn(goals, c.id)) goals[c.id] = { ...goals[c.id], ...c }
      }
      const old = versions.get(key) || []
      if (old.length) old[old.length - 1] = { ...old.at(-1), reason: d.reason }
      old.push(d)
      versions.set(key, old)
      for (const child of d.removed || []) retired.add(child)
    }
    if (k === 'replanned' || k === 'route') {
      plan = true
      for (const child of d.previous || []) retired.add(child)
      splits.set(key, new Set(d.children || []))
      revised.set(key, e)
      blocks.delete(key)
    }
    if (
      k === 'refuted' &&
      refutationEvent(d) &&
      (d.actor || jobs.get(key + '-refutation')?.state === 'accepted')
    )
      refuted.add(key)
    if (k === 'branch_reopened' || k === 'refutation_reconnected') blocks.delete(key)
    const job = jobs.get(key),
      jobId = d.job ?? d.job_id,
      receiptKind = assignments.observe(e)
    if (receiptKind) {
      receiptNotes.set(e, receiptKind)
      if (receiptKind === 'legacy') {
        if (!activity.has(key)) activity.set(key, [])
        activity.get(key).push(e)
      }
      continue
    }
    if (draftCheck(d.tool) && assignments.stale(key, jobId)) continue
    if (k === 'task_preparing' && job && d.role === 'prover') {
      if (d.group) joint.set(key, d.group)
      else joint.delete(key)
    }
    if (k === 'proof_batch') for (const goal of d.goals || []) joint.set(goal, key)
    if (k === 'proof_handoff') for (const goal of d.goals || []) joint.delete(goal)
    if (k === 'batch_checking' && job) job.state = 'checking'
    if (k === 'batch_checked' && job?.state === 'checking') job.state = 'processing'
    if (Object.hasOwn(taskPhase, k)) {
      if (d.task_id && isManager(d.role) && d.task === 'plan' && d.goal)
        plans.set(id, { goal: d.goal, state: taskPhase[k] })
      if (d.role === 'prover' && job) job.state = taskPhase[k]
    }
    if (k === 'task_finished') plans.delete(id)
    if (k === 'conflict_detected' || k === 'conflict_resolved')
      for (const goal of d.goals || []) {
        const candidate = jobs.get(goal)
        if (candidate?.state === 'delivered' && k === 'conflict_detected') candidate.state = 'contested'
        if (candidate?.state === 'contested' && k === 'conflict_resolved') candidate.state = 'delivered'
      }
    if (k === 'model_request' || k === 'chat_request') {
      const role = d.role || e.agent
      models.set(id, { role, task: d.task, goal: key })
      if (plans.has(id)) plans.get(id).state = 'planning'
      if (job && (role === 'prover' || e.agent?.startsWith('worker-') || !d.task_id)) job.state = 'proving'
      if (d.task === 'delivery' && e.agent === 'owner') delivering = true
    }
    if (k === 'turn_interrupted' && d.task_id && job) job.state = 'interrupting'
    if (k === 'task_deferred' && d.category === 'invalid_output') {
      if (plans.has(id)) plans.get(id).state = 'paused'
      if (d.role === 'prover' && job?.state === 'interrupted') {
        job.state = 'paused'
        for (const [goal, lead] of joint) if (lead === key && jobs.has(goal)) jobs.get(goal).state = 'paused'
      }
    }
    if (k === 'model_result' || (k === 'turn_interrupted' && !d.task_id)) {
      const current = models.get(id)
      if (current?.role === 'prover' && ['proving', 'interrupting'].includes(jobs.get(current.goal)?.state))
        jobs.get(current.goal).state = d.success === false ? 'interrupted' : 'processing'
      if (plans.has(id)) plans.get(id).state = 'processing'
      models.delete(id)
    }
    if (draftCheck(d.tool) && job && d.role === 'prover') {
      if (k === 'tool_started') job.state = 'checking'
      if (k === 'tool_call' && job.state === 'checking') job.state = 'processing'
    }
    if (k === 'tool_call' && d.outcome === 'success') {
      if (d.tool === 'task.refute' && d.ok !== false && key) plan = planned = true
      if (d.tool === 'task.block' || (d.tool === 'task.refute' && d.ok !== false)) blocks.add(key)
      if (d.tool === 'task.resume') blocks.delete(key)
      if (d.tool === 'proof.declare') announced = true
    }
    if (k === 'invalidated') refuted.delete(goals[key]?.refutes || key)
    if ((jobKinds.has(k) || (k === 'condition_closed' && !job)) && key) {
      joint.delete(key)
      const prev = matchingJob(job, jobId)
      // Formal verification changes the phase, but the same candidate still
      // has a conditional proof. A new attempt must earn its own verdict.
      const phase = k === 'condition_closed' ? 'conditional' : k
      // Older journals signal a changed interface in the handoff reason.
      const stale = k === 'delivered' && /^(依赖声明已变化|接口已变化|前提已更新|前提记录缺失)/.test(d.detail)
      // A mixed batch may promote a parked conditional proof and check a
      // completely new candidate together. Only older checkpoints imply it.
      const checkpoint = k === 'applying' && !!d.checkpoint
      const carry = promoting(k) && !stale && prev?.conditional && !(checkpoint && d.promoting === false)
      if (k === 'assigned') latestAssignment = key
      jobs.set(key, {
        ...(k !== 'assigned' && prev),
        goal: key,
        id: jobId ?? prev?.id,
        agent: e.agent || prev?.agent,
        task_id: d.task_id || prev?.task_id,
        state: k === 'assigned' && d.task_id ? 'ready' : phase,
        recovered: recoveredAcceptance(e),
        detail: d.detail || '',
        time: e.time,
        instruction: d.instruction || prev?.instruction || '',
        joint: k === 'delivered' && !!d.joint,
        handoff: k === 'rejected' && !!d.handoff,
        conditional:
          phase === 'conditional' ||
          !!carry ||
          (checkpoint && (d.promoting ?? (d.reason !== 'ready' && !(d.joint ?? prev?.joint)))),
        premises: phase === 'conditional' ? d.premises : carry ? prev.premises : undefined,
      })
    }
    if (k === 'tenon' && d.text?.startsWith('lake build')) {
      const j = jobs.get(key || latestAssignment)
      if (j?.state === 'assigned' || (key && ['ready', 'preparing'].includes(j?.state))) j.state = 'building'
    }
    if (
      key &&
      (jobKinds.has(k) ||
        Object.hasOwn(branchEvents, k) ||
        isDeclare(e) ||
        k === 'split' ||
        k === 'model_request' ||
        k === 'replanned' ||
        k === 'refuted' ||
        k === 'route' ||
        (k === 'tool_call' && ['lean.check', 'proof.submit', 'task.refute'].includes(d.tool)))
    ) {
      if (!activity.has(key)) activity.set(key, [])
      activity.get(key).push(e)
    }
    if (isVerify(e) || k === 'verification_progress') verify = true
    if (k === 'partial_started' || (k === 'verification_progress' && d.partial)) rechecking = true
    if (k === 'acceptance_started') {
      accepting = true
      rechecking = false
    }
    if (k === 'partial_verified') partial = true
    if (k === 'verified' || k === 'partial_verified') {
      verify = rechecking = false
      certified = k === 'verified'
    }
    if (k === 'delivery_note') note = d.text
  }
  if (!historical) {
    state = run.state
    detail = run.detail || ''
    request = run.request
    if (
      state === 'paused' &&
      !run.delivery?.refutation_record &&
      // Saving a revision resets its journal, not the project's launch history.
      !(run.revision > 1) &&
      !run.budget_paused &&
      run.can_edit !== false &&
      (!run.started_at || events[0]?.kind === 'setup') &&
      !started &&
      !run.jobs.length &&
      !events.some((e) => e.kind === 'control')
    )
      state = 'prepared'
    for (const b of run.progress?.blocked || []) blocks.add(b.id)
    // The snapshot contains earlier attempts too. Only the latest job for a
    // goal may refine its live event state.
    for (const j of new Map(run.jobs.map((j) => [j.goal, j])).values()) {
      if (assignments.staleSnapshot(j)) continue
      const past = matchingJob(jobs.get(j.goal), j.id),
        merged = { ...past, ...j }
      if (
        j.state === 'assigned' &&
        ['ready', 'preparing', 'building', 'proving', 'queued', 'processing', 'checking', 'paused'].includes(
          past?.state,
        )
      )
        merged.state = past.state
      if (j.state === 'delivered' && ['contested', 'conditional_checking'].includes(past?.state))
        merged.state = past.state
      if (['rejected', 'superseded', 'released'].includes(j.state) && past?.state === 'invalidated')
        merged.state = 'invalidated'
      jobs.set(j.goal, merged)
    }
    if (run.events_truncated) plan = plan || jobs.size > 0 || !!run.delivery
    for (const a of run.agents) {
      if (a.status === 'busy' && ['assigned', 'building'].includes(jobs.get(a.task)?.state))
        jobs.get(a.task).state = 'proving'
    }
  }
  // Share only the live phase. Verdicts, receipts and model tickets stay individual.
  for (const [goal, lead] of joint) {
    const member = jobs.get(goal),
      phase = jobs.get(lead)?.state
    if (
      goal !== lead &&
      joint.get(lead) === lead &&
      member &&
      phase &&
      ['assigned', 'preparing', 'ready', 'queued', 'building', 'processing', 'checking', 'proving'].includes(
        member.state,
      )
    )
      member.state = phase
  }
  const integrity = historical ? null : run.integrity
  if (budgetStop(state, detail)) {
    plans.clear()
    for (const job of jobs.values()) {
      if (
        [
          'queued',
          'assigned',
          'ready',
          'preparing',
          'proving',
          'processing',
          'checking',
          'building',
        ].includes(job.state)
      )
        job.state = 'paused'
    }
  }
  const failure = failureText(state, detail, {
    resume: !historical && !!run.interactive && run.actions?.includes('resume'),
    code: historical ? lastFailure?.data.failure_code : run.failure_code,
  })
  if (failure && lastFailure?.data.state === state && !failures.get(lastFailure.id)?.recovered) {
    failure.event = lastFailure.id
    failures.set(lastFailure.id, failure)
  }
  const active = live(state),
    final = state === 'completed' && !integrity
  if (integrity) {
    certified = false
    note = ''
  }
  const question = historical
    ? [...decisions.values()].at(-1)
    : run.decisions.find((a) => a.state === 'pending')?.question
  const outcomesByKey = new Map(((!historical && run.delivery?.items) || []).map((i) => [i.goal, i]))
  const hasOwner = !!run.scope || run.owner === 'llm'
  const opened = !!scope || announced || inventoried || (!hasOwner && plan) || jobs.size || final
  const root = goals[run.goal]
  const cleanChildren = (kids) => (kids || []).filter((c) => Object.hasOwn(goals, c))
  const visibleChildren = (key) => {
    if (!plan && !final) return []
    if (!historical || !dynamic.has(key)) return cleanChildren(goals[key]?.children)
    const current = splits.get(key)
    if (!current) return cleanChildren(initial.get(key))
    if (!later.has(key) && !revised.has(key))
      return cleanChildren(goals[key]?.children).filter((k) => current.has(k) || jobs.has(k))
    return cleanChildren([...current])
  }
  const targets = []
  function expand(key, seen = new Set()) {
    if (seen.has(key) || !Object.hasOwn(goals, key)) return
    seen.add(key)
    if (goals[key].kind === 'group') for (const child of visibleChildren(key)) expand(child, seen)
    else if (!goals[key].refutes) targets.push(key)
  }
  if (opened) {
    if (scope) for (const item of scope.items) targets.push(item.goal)
    else if (!hasOwner || inventoried || final || jobs.size) expand(run.goal)
  }
  const items = new Map((scope?.items || []).map((i) => [i.goal, i]))
  const planning = new Map([...plans.values()].map((p) => [p.goal, p.state]))
  const nodes = new Map()
  // A shared dependency can have a longer path in the layout. Its scope is
  // assigned by the scheduler, with breadth-first depth for older journals.
  const levels = new Map(targets.map((key) => [key, 0]))
  for (const [key, level] of levels)
    for (const child of visibleChildren(key)) {
      if (!levels.has(child)) levels.set(child, level + 1)
    }
  function visit(key, archived = false, countercheck = false) {
    if (nodes.has(key)) return
    const g = goals[key] || items.get(key)
    if (!g) return
    const children = visibleChildren(key).filter((c) => !goals[c].refutes)
    const manager = managers.get(key)
    const definition = g.kind === 'definition'
    const history = versions.get(key)
    const fromEvents = historical && dynamic.has(key)
    const current = fromEvents ? history?.at(-1) : g
    const routes = fromEvents ? history?.slice(0, -1) || [] : g.routes || []
    for (const old of routes) for (const child of old.children || []) retired.add(child)
    if (g.refutes) {
      if (archived) for (const child of children) retired.add(child)
      else for (const child of children) visit(child, false, true)
      return
    }
    const via =
      current?.via || revised.get(key)?.data.detail || (!later.has(key) && children.length && g.via) || null
    const displayed = !historical || (g.declared_event != null ? g.declared_event <= cut : jobs.has(key))
    const alt = goals[key + '-refutation']
    const negative =
      alt?.refutes === key &&
      (!historical ||
        (alt.declared_event != null && alt.declared_event <= cut) ||
        jobs.has(key + '-refutation'))
    const taskKey = negative ? key + '-refutation' : key
    let job = jobs.get(taskKey)
    if (
      (planning.has(taskKey) || revised.has(key)) &&
      ['invalidated', 'released', 'superseded', 'rejected'].includes(job?.state)
    ) {
      const latest = activity.get(key)?.findLast((e) => jobKinds.has(e.kind))
      if (planning.has(taskKey) || latest?.id < revised.get(key).id) job = null
    }
    let status = job?.state || planning.get(taskKey) || 'pending'
    if (['released', 'superseded'].includes(status) || job?.handoff) status = 'pending'
    const blocked = blocks.has(taskKey) || (!historical && (negative ? alt : g).blocked)
    if (blocked || (negative && !active && status === 'rejected')) status = 'blocked'
    const result = outcomesByKey.get(key)
    const liveGoal = !historical && run.goals?.[key]
    let recorded = liveGoal?.proof_status
    if (currentEvidence && recorded === 'proved' && liveGoal.proof_current !== true) recorded = 'pending'
    if (recorded === 'refuted' && (!negative || alt.proof_current !== true)) recorded = 'pending'
    let held = false
    if (recorded || currentEvidence) {
      // Worker activity is independent of Tenon's current proof verdict.
      if (recorded === 'proved') status = 'accepted'
      else if (recorded === 'refuted') status = 'refuted'
      else if (recorded === 'conditional') {
        held = true
        if (!promoting(status) && status !== 'blocked') status = 'conditional'
      } else if (result?.status === 'blocked') status = 'blocked'
      else if (['accepted', 'refuted', 'conditional'].includes(status)) status = 'awaiting_review'
    } else {
      // A binding or a backfill alone is not a proof, even in a completed run.
      if (status === 'accepted' && job?.recovered) status = 'awaiting_review'
      if (negative && ['accepted', 'conditional'].includes(status)) status = 'awaiting_review'
      if (negative && refuted.has(key) && (historical || archived)) status = 'refuted'
      if (result?.status !== 'refuted') status = outcomes[result?.status] || status

      held =
        !integrity &&
        !negative &&
        ((promoting(status) && (job?.premises?.length ?? job?.conditional)) ||
          (status === 'blocked' && job?.state === 'conditional'))
    }
    const priorNegative = result?.status === 'refuted' || refuted.has(key)
    if (
      !historical &&
      !archived &&
      priorNegative &&
      recorded !== 'refuted' &&
      recorded !== 'proved' &&
      recorded !== 'conditional' &&
      !working.has(status)
    )
      status = 'awaiting_review'
    const registration = activity
      .get(key)
      ?.findLast((e) => e.kind === 'tool_call' && e.data.tool === 'task.refute')
    const checkIssue =
      !negative && registration && !['accepted', 'refuted'].includes(status)
        ? registrationIssue(registration.data)
        : ''
    if (integrity && ['accepted', 'refuted', 'conditional'].includes(status)) {
      held = false
      status = 'awaiting_review'
    }
    if (!active && (working.has(status) || Object.hasOwn(waitingStatus, status) || status === 'interrupted'))
      status = ['paused', 'waiting', 'blocked', 'failed', 'interrupted', 'stopped'].includes(state)
        ? state
        : 'pending'
    const node = new Claim(
      {
        key,
        statement: items.get(key)?.statement || g.statement || key,
        source: g.source || items.get(key)?.source,
        modules: displayed ? g.modules || [] : [],
        negative: negative ? alt.header : null,
        negativeCase: negative,
        group: g.kind === 'group',
        via,
        steps: current?.steps || [],
        routes,
        definition,
        manager,
        level: manager?.level ?? levels.get(key),
        version: current?.version || (via ? routes.length + 1 : 0),
        issues: [...(issues.get(key)?.values() || [])],
        children,
        countercheck,
        job,
        status,
        planStatus: recorded || null,
        verdict: held ? 'conditional' : status,
        active: active && working.has(status) && !archived,
        archived,
        reason:
          (priorNegative &&
            status === 'awaiting_review' &&
            tr('有证伪记录，当前证据待核对', 'Refutation recorded, current evidence needs review')) ||
          (negative && job?.state === 'rejected' && status !== 'refuted' && job.detail) ||
          (result?.status !== 'refuted' && result?.reason) ||
          checkIssue ||
          (status === 'invalidated' && job?.detail) ||
          (negative
            ? (!historical && alt.blocked) || (status === 'blocked' && job?.detail)
            : !historical && g.blocked) ||
          '',
        events: [...(activity.get(key) || []), ...(activity.get(key + '-refutation') || [])],
      },
      displayed && (g.decl || g.header) ? leanBlock(definition ? 'definition' : 'theorem', g) : null,
    )
    nodes.set(key, node)
    for (const child of children) visit(child, archived, countercheck)
  }
  for (const key of targets) visit(key)
  // Fold the negation into its subject, but keep its own work reachable.
  // Visit positive routes first so shared lemmas keep their original identity.
  for (const key of levels.keys()) if (goals[key]?.refutes) visit(key)
  for (const key of levels.keys()) {
    const subject = goals[key]?.refutes && nodes.get(goals[key].refutes)
    if (!subject) continue
    for (const child of visibleChildren(key)) {
      if (!nodes.has(child) || subject.children.includes(child)) continue
      // Folding two vertices can otherwise introduce a cycle in the display DAG.
      const seen = new Set([child])
      for (const k of seen) {
        if (k === subject.key) break
        for (const c of graphChildren(nodes.get(k))) seen.add(c)
      }
      if (!seen.has(subject.key)) (subject.checks ??= []).push(child)
    }
  }
  // An old branch stays navigable from its task without contributing to
  // the new plan. A shared goal reached above remains in the current tree.
  for (const key of retired) visit(key, true)
  const tasks = [...nodes.values()].filter((t) => !t.group && !t.archived)
  for (const n of nodes.values()) {
    const wait = handoffs.get(n.key),
      owner = wait && nodes.get(wait.owner)?.job
    if (
      active &&
      n.status === 'pending' &&
      owner &&
      owner.id === wait.pending_job &&
      !['accepted', 'conditional', 'released', 'superseded', 'rejected', 'invalidated'].includes(owner.state)
    ) {
      n.handoff = wait.owner
      n.scopeStatus = tr('等待交接', 'Awaiting handoff')
      continue
    }
    if (!n.manager) continue
    n.scopeStatus = managerState[n.manager.status]
    if (n.manager.status === 'waiting') {
      const parents = n.manager.parents || [n.manager.parent]
      const unopened = parents.some(
        (k) => nodes.has(k) && !['conditional', 'accepted'].includes(nodes.get(k).verdict),
      )
      const missing = n.children.some((k) => nodes.has(k) && nodes.get(k).status !== 'accepted')
      if (!missing)
        n.scopeStatus =
          n.status === 'conditional'
            ? tr('等待正式核验', 'Awaiting final check')
            : unopened
              ? tr('等待上级', 'Awaiting parent')
              : tr('等待调度', 'Awaiting scheduling')
    }
  }
  // A live read is not an event-time record, even at the last completed event.
  // Never reuse a previous overlay when the binding changed during this read.
  const referenceScope = historical
    ? 'history'
    : run.reference_scope === 'refresh'
      ? 'refresh'
      : run.integrity ||
          run.reference_scope === 'limited' ||
          (!run.reference_scope && !run.proof_dependencies && run.revision > 1)
        ? 'limited'
        : null
  const partialOverlay =
    referenceScope === 'limited' &&
    run.reference_scope === 'limited' &&
    run.reference_partial === true &&
    !run.integrity
  if ((!referenceScope || partialOverlay) && run.proof_dependencies)
    includeProofs(nodes, run.proof_dependencies)
  const inFlight = tasks.filter((t) => t.active)
  const route = !!(
    jobs.size ||
    splits.size ||
    verify ||
    certified ||
    final ||
    planned ||
    (!hasOwner && events.filter(isPlan).length > 1)
  )
  const hasTargets = targets.length > 0 || !!scope
  // A verified negative closes delivery but never grants positive acceptance.
  // Older cores have no delivery_status. Still require the receipt and live bindings.
  const report = !historical && run.delivery
  const receipt = !integrity && !historical && !active ? targetReceipt(report, targets, nodes, final) : null
  const refutedCount = targets.filter((k) => nodes.get(k)?.status === 'refuted').length
  const negativeReport = report?.items?.some((i) => i.status === 'refuted') || report?.counts?.refuted
  const negativeStop = !historical && (state === 'paused' || state === 'blocked')
  const refutationDelivery = !!(
    negativeStop &&
    (run.delivery_status === undefined || run.delivery_status === 'refuted') &&
    report?.refutation_record === true &&
    report.all_answered === true &&
    report.all_proved === false &&
    report.fingerprint &&
    !report.reuse_error &&
    receipt &&
    !receipt.accepted &&
    !receipt.open.length &&
    refutedCount &&
    receipt.counts.refuted === refutedCount &&
    !question &&
    run.reference_scope !== 'refresh' &&
    targets.every((key) => nodes.get(key)?.planStatus !== 'proved' || goals[key]?.proof_current === true)
  )
  const refutationReview = !!(
    !refutationDelivery &&
    ((negativeStop && run.delivery_status === 'review') ||
      (negativeReport && (!receipt || !receipt.open.length || report.all_answered === true)))
  )
  const review = negativeStop && refutationReview && run.delivery_status === 'review' && !question
  const ready = state === 'completed' || refutationDelivery || (historical && state === 'blocked' && !!note)
  const stage =
    ready || review ? 'result' : route && hasTargets ? 'tree' : opened && hasTargets ? 'goals' : 'source'
  // Keep partial reports accessible, without sending open work to delivery.
  const partialReceipt =
    !historical && state === 'blocked' && (!!note || (run.manageable && report?.items?.length))
  const pages = Object.keys(stages).filter(
    (s) =>
      s === 'source' ||
      (s === 'goals' && opened && hasTargets) ||
      (s === 'tree' && route && hasTargets) ||
      (s === 'result' && (ready || partialReceipt || (negativeStop && refutationReview))),
  )
  const group = root?.kind === 'group' && targets.length > 1
  const lead =
    [...models.values()].find((m) => m.task === 'conflict') ||
    [...models.values()].findLast((m) => m.role === 'owner' || isManager(m.role))
  const occupied = !active
    ? 0
    : !historical && run.events_truncated && !run.task_prefix
      ? run.agents.filter((a) => a.status === 'busy').length
      : models.size
  const frame = {
    referenceScope,
    receiptNotes,
    currentEvidence,
    receipt,
    refutationDelivery,
    refutationReview,
    review,
    stage,
    pages,
    targets: targets.filter((k) => nodes.has(k)),
    nodes,
    tasks,
    group,
    scope,
    events,
    historical,
    cut,
    clock,
    state,
    failure,
    failures,
    detail,
    request,
    active,
    final,
    ready,
    integrity,
    partial,
    accepting,
    rechecking,
    verify: verify && active,
    certified,
    delivering: delivering && active,
    note: !historical && run.delivery ? run.delivery.note || run.delivery.example_summary || '' : note,
    question,
    actor: active ? lead?.role : null,
    activeTask: lead?.task,
    inFlight,
    occupied,
    calling: new Set(active ? models.keys() : []),
    done: tasks.filter((t) => t.status === 'accepted').length,
    refuted: refutedCount,
  }
  frame.evidence =
    final || (run.delivery && !frame.receipt)
      ? null
      : planEvidence(run, frame, frame.receipt?.open ?? frame.targets)
  return frame
}

// Offline node verdicts can fall back to the report itself. Require the
// separate plan projection before summarizing a report for this scope.
const planStatuses = new Set(['proved', 'conditional', 'refuted', 'pending'])
// Only scoped target counts can describe a result. Worker stops and
// historical refutations are not evidence about a current target.
export const targetLabels = {
  proved: tr('已证明', 'Proved'),
  mixed: tr('含证伪', 'Mixed'),
  refuted: tr('已证伪', 'Refuted'),
  blocked: tr('受阻中', 'Blocked'),
}

export function targetOutcome(counts, total) {
  if (!counts || !Number.isSafeInteger(total) || total < 1) return null
  const { proved = 0, refuted = 0, blocked = 0, pending = 0 } = counts
  if (
    ![proved, refuted, blocked, pending].every((n) => Number.isSafeInteger(n) && n >= 0) ||
    proved + refuted + blocked + pending !== total
  )
    return null
  const result = (kind, title) => ({
    kind,
    title,
    short: targetLabels[kind],
    proved,
    refuted,
    blocked,
    pending,
    total,
  })
  if (blocked)
    return result(
      'blocked',
      total === 1
        ? tr('目标受阻', 'Target blocked')
        : blocked === total
          ? tr('目标全部受阻', 'All targets blocked')
          : tr('目标部分受阻', 'Some targets blocked'),
    )
  if (pending) return null
  if (proved === total)
    return result(
      'proved',
      total === 1 ? tr('目标已证明', 'Target proved') : tr('目标已全部证明', 'All targets proved'),
    )
  if (refuted === total)
    return result(
      'refuted',
      total === 1 ? tr('目标证伪', 'Target refuted') : tr('目标全部证伪', 'All targets refuted'),
    )
  return result('mixed', tr('目标含证伪', 'Some targets refuted'))
}

export function currentOutcome(frame) {
  if (
    !frame?.receipt ||
    frame.historical ||
    frame.integrity ||
    frame.refutationReview ||
    frame.referenceScope === 'refresh' ||
    frame.question ||
    frame.active
  )
    return null
  const out = targetOutcome(frame.receipt.counts, frame.targets.length)
  if (!out) return null
  if (out.kind === 'blocked')
    return frame.state === 'blocked' && !budgetStop(frame.state, frame.detail) ? out : null
  return (out.kind === 'proved' ? frame.final && frame.receipt.accepted : frame.refutationDelivery)
    ? out
    : null
}

function targetReceipt(report, targets, nodes, final) {
  const items = report?.items
  if (!items?.length || items.length !== targets.length || typeof report.accepted !== 'boolean') return null
  const missing = new Set(targets)
  const counts = { proved: 0, refuted: 0, blocked: 0, pending: 0 }
  const open = []
  for (const { goal, status } of items) {
    const recorded = nodes.get(goal)?.planStatus
    if (!missing.delete(goal) || !planStatuses.has(recorded) || !Object.hasOwn(counts, status)) return null
    if (status === 'pending' || status === 'blocked') {
      if (recorded === 'proved' || recorded === 'refuted') return null
      open.push(goal)
    } else if (recorded !== status) return null
    counts[status]++
  }
  if (report.counts && Object.keys(counts).some((k) => (report.counts[k] ?? 0) !== counts[k])) return null
  if (
    report.accepted &&
    (!final || counts.proved !== items.length || report.all_proved === false || report.reuse_error)
  )
    return null
  return { counts, open, accepted: report.accepted }
}

// Follow plan edges only. The display graph also contains historical calls
// and counterexample checks. Walk shared subgoals once across all roots.
export function planEvidence(run, frame, roots) {
  if (frame.historical || frame.integrity || !roots.length) return null
  const seen = new Set(roots)
  const result = { total: 0, proved: 0, definitions: 0, conditional: 0, latest: null }
  if (frame.currentEvidence) result.current = true
  for (const key of seen) {
    for (const id of run.goals[key]?.children || []) {
      if (seen.has(id)) continue
      const goal = run.goals[id]
      if (goal?.refutes) continue
      const node = frame.nodes.get(id)
      if (!node) return null
      if (node.archived || node.reused || node.countercheck) continue
      seen.add(id)
      if (node.group) continue
      // Older snapshots can carry jobs and declarations without a verdict.
      if (!planStatuses.has(node.planStatus)) return null
      result.total++
      if (node.planStatus === 'conditional') result.conditional++
      if (node.planStatus !== 'proved') continue
      result.proved++
      if (node.definition) result.definitions++
      const event = node.events.findLast(
        (e) => e.kind === 'accepted' && e.data.goal === id && !recoveredAcceptance(e),
      )
      if (event?.id > (result.latest?.id ?? 0) && event.time && time(event.time)) result.latest = event
    }
  }
  return result.total ? result : null
}

export function claimBucket(n) {
  const verdict = n.verdict ?? n.status
  return ['accepted', 'conditional', 'refuted'].includes(verdict) ? verdict : 'pending'
}

// Inspection links are navigable, but never part of a proof certificate.
const graphChildren = (n) => (n.checks?.length ? [...n.children, ...n.checks] : n.children)

// Index only the visible frame. Archived branches stay readable in the
// inspector but never contribute callers, premises or paths to a new route.
export function proofIndex(frame, fullDistribution) {
  const { nodes } = frame,
    children = new Map(),
    parents = new Map(),
    checks = new Map()
  const distribution = fullDistribution || { total: 0, accepted: 0, conditional: 0, refuted: 0, pending: 0 }
  const declarations = new Set()
  for (const [key, n] of nodes) {
    if (n.archived) continue
    parents.set(key, [])
    if (fullDistribution || n.group || n.definition) continue
    // The current plan is inserted before its verified dependencies. A prior
    // alias must not double-count or promote a current declaration in recheck.
    const workspace = n.leanBlock?.workspace
    if (workspace && n.decl) {
      const identity = workspace + '\0' + n.decl
      if (declarations.has(identity)) continue
      declarations.add(identity)
    }
    if (n.reused) distribution.reused = (distribution.reused || 0) + 1
    distribution.total++
    distribution[claimBucket(n)]++
  }
  for (const key of parents.keys()) {
    const next = [...new Set(graphChildren(nodes.get(key)))].filter((k) => parents.has(k))
    if (nodes.get(key).checks?.length) checks.set(key, nodes.get(key).checks)
    children.set(key, next)
    for (const child of next) parents.get(child).push(key)
  }
  const roots = [...new Set(frame.targets)].filter((k) => parents.has(k))

  // A shared premise has multiple valid routes. Prefer the shortest one
  // under the reader's chosen target, preserving plan order for ties.
  function path(key, root) {
    if (!parents.has(key) || (root != null && !parents.has(root))) return []
    const from = new Map((root == null ? roots : [root]).map((k) => [k, null]))
    for (const k of from.keys()) {
      if (k === key) {
        const route = []
        for (let v = k; v != null; v = from.get(v)) route.push(v)
        return route.reverse()
      }
      for (const child of children.get(k)) if (!from.has(child)) from.set(child, k)
    }
    return []
  }
  function upstream(key) {
    const seen = new Set([key])
    for (const k of seen) for (const parent of parents.get(k) || []) seen.add(parent)
    seen.delete(key)
    return [...seen]
  }
  const direct = (k) =>
    checks.has(k) ? children.get(k).filter((c) => !checks.get(k).includes(c)) : children.get(k)
  function premises(key) {
    const ids = direct(key)
    if (!ids.some((k) => nodes.get(k).group)) return ids
    // Match Plan.premises: a non-empty group is a folder, not a theorem.
    const result = [],
      seen = new Set(),
      todo = ids.slice().reverse()
    while (todo.length) {
      const k = todo.pop()
      if (seen.has(k)) continue
      seen.add(k)
      if (nodes.get(k).group && direct(k).length) todo.push(...direct(k).slice().reverse())
      else result.push(k)
    }
    return result
  }
  function pending(key) {
    const n = nodes.get(key),
      ids = premises(key),
      saved = n.job?.premises
    // After a route change an earlier job can still refer to a retired
    // interface. Use its snapshot only while the premises still apply.
    const valid =
      (n.verdict ?? n.status) === 'conditional' && Array.isArray(saved) && saved.length > 0
        ? new Set(ids)
        : null
    const actual = !!valid && saved.every((id) => valid.has(id))
    const stop = n.status === 'accepted' || n.status === 'refuted'
    const direct = stop
      ? []
      : (actual ? [...new Set(saved)] : ids).filter((id) => nodes.get(id).status !== 'accepted')
    return { actual, direct }
  }
  function trace(key) {
    const links = new Map(),
      callers = new Map(),
      leaves = [],
      checked = new Set()
    let planned = false,
      recorded = false
    if (children.has(key)) callers.set(key, [])
    for (const k of callers.keys()) {
      const { actual, direct } = pending(k)
      if (actual) checked.add(k)
      links.set(k, direct)
      if (!direct.length) {
        if (k !== key) leaves.push(k)
        continue
      }
      if (actual) recorded = true
      else planned = true
      for (const id of direct) {
        if (!callers.has(id)) callers.set(id, [])
        callers.get(id).push(k)
      }
    }
    const issue = (k) =>
      ['refuted', 'invalidated', 'blocked'].includes(nodes.get(k).status) || !!nodes.get(k).issues?.length
    leaves.sort((a, b) => issue(b) - issue(a) || parents.get(b).length - parents.get(a).length)

    // Count shared paths once per edge. Materialize only the requested
    // examples, even when the number of routes through the DAG is enormous.
    const degrees = new Map([...callers].map(([k, v]) => [k, v.length]))
    const ordered = degrees.get(key) === 0 ? [key] : [],
      counts = new Map([[key, 1]])
    const recordedPath = new Set(),
      plannedPath = new Set()
    for (const k of ordered)
      for (const id of links.get(k)) {
        // The source note describes just the paths to the selected premise.
        if (checked.has(k) || recordedPath.has(k)) recordedPath.add(id)
        if (!checked.has(k) || plannedPath.has(k)) plannedPath.add(id)
        counts.set(id, Math.min(Number.MAX_SAFE_INTEGER, (counts.get(id) || 0) + counts.get(k)))
        degrees.set(id, degrees.get(id) - 1)
        if (!degrees.get(id)) ordered.push(id)
      }
    function paths(leaf, limit = 6) {
      const paths = []
      if (leaf === key || degrees.get(leaf) !== 0) return { paths, count: 0 }
      const route = [leaf],
        positions = [0]
      while (route.length && paths.length < limit && Number.isFinite(limit)) {
        const i = route.length - 1,
          k = route[i]
        if (k === key) paths.push(route.slice().reverse())
        if (k === key || positions[i] === callers.get(k).length) {
          route.pop()
          positions.pop()
        } else {
          route.push(callers.get(k)[positions[i]++])
          positions.push(0)
        }
      }
      return { paths, count: counts.get(leaf) }
    }
    const source = (leaf) =>
      recordedPath.has(leaf) ? (plannedPath.has(leaf) ? 'mixed' : 'recorded') : 'planned'
    return {
      leaves,
      actual: checked.has(key),
      mixed: planned && recorded,
      direct: links.get(key) || [],
      paths,
      source,
    }
  }
  return { roots, parents, children, checks, path, upstream, trace, premises, pending, distribution }
}

// Collapse definitions before measuring distances. A later depth cut may only
// remove edges, never introduce a shortcut through an omitted proposition.
function subset(base, visible, collapse = false) {
  if (visible.size === base.frame.nodes.size) return base
  const nodes = new Map(),
    via = new Map(),
    viaDetails = new Map()
  for (const [key, direct] of base.index.children) {
    if (!visible.has(key)) continue
    const item = base.frame.nodes.get(key),
      children = direct.filter((c) => visible.has(c))
    let paths = base.viaDetails.get(key)
    if (collapse && children.length < direct.length) {
      // Only hidden definitions enter this queue. Prefer a real direct edge
      // over a dashed one, and retain one shortest explanation per dashed edge.
      const through = new Map(),
        seen = new Set(children)
      for (const c of direct) if (!visible.has(c)) through.set(c, null)
      paths = new Map()
      for (const def of through.keys())
        for (const child of base.index.children.get(def)) {
          if (!visible.has(child)) {
            if (!through.has(child)) through.set(child, def)
          } else if (child !== key && !seen.has(child)) {
            seen.add(child)
            children.push(child)
            const path = []
            for (let d = def; d != null; d = through.get(d)) path.push(d)
            paths.set(child, path.reverse())
          }
        }
    } else if (paths) paths = new Map([...paths].filter(([child]) => visible.has(child)))
    if (paths?.size) {
      via.set(key, new Set(paths.keys()))
      viaDetails.set(key, paths)
    }
    const checks = item.checks?.length
      ? children.filter((c) => item.checks.includes(paths?.get(c)?.[0] ?? c))
      : undefined
    nodes.set(
      key,
      !checks && children.length === item.children.length && children.every((k, i) => k === item.children[i])
        ? item
        : new Claim(
            { ...item, checks, children: checks ? children.filter((c) => !checks.includes(c)) : children },
            item.leanBlock,
          ),
    )
  }
  const frame = { ...base.frame, nodes },
    index = proofIndex(frame, base.index.distribution)
  // Verification evidence always comes from the complete, unfiltered frame.
  index.pending = base.index.pending
  index.trace = base.index.trace
  return { frame, index, via, viaDetails }
}

// One breadth-first walk per direction, reused across all slider positions.
// A shared node belongs to its nearest layer. Never change direction mid-walk.
export function relationScope(frame, index, key, hideDefinitions = false) {
  let base = { frame, index, via: new Map(), viaDetails: new Map() }
  if (hideDefinitions) {
    const visible = new Set()
    for (const k of index.children.keys()) if (k === key || !frame.nodes.get(k).definition) visible.add(k)
    base = subset(base, visible, true)
  }
  const max = { down: 0, up: 0 }
  function distances(links, direction) {
    const levels = new Map()
    if (links.has(key)) levels.set(key, 0)
    for (const [k, level] of levels)
      for (const c of links.get(k))
        if (!levels.has(c)) {
          levels.set(c, level + 1)
          max[direction] = level + 1
        }
    return levels
  }
  const down = distances(base.index.children, 'down'),
    up = distances(base.index.parents, 'up')
  let last, below, above
  function view(d = 0, u = 0) {
    if (!down.size || !(d > 0 || u > 0)) return base
    if (d === below && u === above) return last
    const visible = new Set([key])
    for (const [levels, limit] of [
      [down, d],
      [up, u],
    ]) {
      for (const [k, level] of levels) {
        if (level > limit) break
        visible.add(k)
      }
    }
    below = d
    above = u
    return (last = subset(base, visible))
  }
  return { down, up, max, view }
}

// Longest-path ranks keep a reused lemma below *all* its callers.
// Unary dependencies nest instead of consuming the width of an extra column.
export function layout(frame, compact = false, shallow = false) {
  const list = [...frame.nodes.values()].filter((n) => !n.archived)
  const links = [],
    parents = new Map(list.map((n) => [n.key, []]))
  for (const a of list)
    for (const b of graphChildren(a))
      if (parents.has(b)) {
        parents.get(b).push(a.key)
        links.push([a.key, b])
      }
  const roots = list.filter((n) => !parents.get(n.key).length)
  const queue = roots.slice(),
    counts = new Map([...parents].map(([k, p]) => [k, p.length]))
  const depth = new Map(roots.map((n) => [n.key, 0]))
  for (const n of queue)
    for (const c of graphChildren(n)) {
      if (!counts.has(c)) continue
      depth.set(c, Math.max(depth.get(c) || 0, depth.get(n.key) + 1))
      counts.set(c, counts.get(c) - 1)
      if (!counts.get(c)) queue.push(frame.nodes.get(c))
    }
  const levels = []
  for (const n of queue) (levels[depth.get(n.key)] ??= []).push(n)
  const straight = queue.length > 1 && queue.length === levels.length
  const paired = compact && levels.some((row) => row.length > 1)
  // Independent targets and a single large family of siblings can share
  // columns. Keep shared dependencies in their original topological ranks.
  const leaves = levels.at(-1) || [],
    columns = compact ? 2 : 3
  const grid = leaves.length > columns && (levels.length === 1 || (levels.length === 2 && roots.length === 1))
  if (grid) {
    levels.pop()
    for (let i = 0; i < leaves.length; i += columns) levels.push(leaves.slice(i, i + columns))
  }
  const fork = grid && links.length ? (compact ? 15 : 24) : 0
  const wide = compact ? (paired ? 170 : 234) : 268,
    gap = compact ? (fork ? 26 : 14) : 46
  const indent = compact ? 17 : 42
  const rowHeight = (n) =>
    shallow && paired ? (n.active ? 77 : 42) : n.active ? (paired ? 109 : 98) : paired ? 60 : 54
  let y = 0
  const coords = new Map()
  const width =
    Math.max(...levels.map((row) => row.length * (wide + gap) - gap), wide) +
    (straight ? (levels.length - 1) * indent : 0) +
    fork
  for (const [level, row] of levels.entries()) {
    const h = Math.max(...row.map(rowHeight))
    const left = straight
      ? level * indent
      : grid && (!fork || level)
        ? fork
        : (width - row.length * (wide + gap) + gap) / 2
    row.forEach((n, i) =>
      coords.set(n.key, {
        key: n.key,
        x: left + i * (wide + gap),
        y,
        w: wide,
        h: rowHeight(n),
        level: depth.get(n.key),
        shared: parents.get(n.key).length > 1,
      }),
    )
    y +=
      h +
      (straight || (grid && (!fork || level))
        ? compact
          ? 16
          : 24
        : shallow && paired
          ? 24
          : compact
            ? 42
            : 64)
  }
  return {
    width,
    height: Math.max(0, ...[...coords.values()].map((n) => n.y + n.h)),
    links,
    coords,
    straight,
    parents,
    paired,
    fork,
  }
}

// Keep the actual short id independent of the way labels display it.
export const projectTag = (short) => (short ? ' (' + short + ')' : '')
