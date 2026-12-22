import { t } from './i18n.js?v=3'
import { stateName, managerState } from './model.js?v=3'
import { elapsedTime, timelineTime } from './opening.js?v=3'
// A timeline bundle holds up to twelve consecutive pages, newest first.
// Read only same-origin static files. A proxy may already have decoded gzip.
async function file(name, compressed = false) {
  const suffix = compressed ? '.json.gz' : '.json'
  const url = new URL('./data/' + name + suffix, import.meta.url)
  if (name === 'intro') url.searchParams.set('v', '2')
  let response
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' })
      if (response.ok || response.status < 500) break
    } catch (err) {
      if (attempt === 2) throw err
    }
    await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)))
  }
  if (!response.ok) throw new Error('Missing replay file: ' + name)
  if (!compressed) return response.json()
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return JSON.parse(new TextDecoder().decode(bytes))
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(stream).json()
}
export async function read(path, version) {
  const match = /^\/api\/runs\/kakeya\/(library(?:\/(?:goal\/[A-Za-z0-9_'-]+|[a-f0-9]{24}))?)$/.exec(path)
  if (!match) throw new Error('Unknown archive entry')
  if (version?.loaded) return null
  const result = await file(match[1])
  if (version) version.loaded = true
  return result
}
export function loadTranslations() {
  return file('proof.en', true)
}
export async function loadRun(progress) {
  const [run, index, intro] = await Promise.all([file('run', true), file('runs'), file('intro')])
  if (run.id !== 'kakeya' || run.event_count !== 235160) throw new Error('Unexpected run')
  const events = Array(run.event_count).fill(null)
  let total = 0
  function add(page, before) {
    if (page.events.length !== Math.min(2000, before - 1)) throw new Error('Invalid history size')
    for (let j = page.events.length - 1; j >= 0; j--) {
      const e = page.events[j],
        i = before - 2 - (page.events.length - 1 - j)
      if (e.id !== i + 1 || events[i]) throw new Error('Unexpected event ID')
      events[i] = e
    }
    for (const [key, id] of Object.entries(page.declarations || {})) {
      const g = run.goals[key]
      if (g && (g.declared_event == null || g.declared_event > id)) g.declared_event = id
    }
    total += page.events.length
    progress(Math.floor((total * 100) / run.event_count))
  }
  add(run, run.event_count + 1)
  let cursor = run.events[0].id
  async function load() {
    while (cursor > 1) {
      const before = cursor
      cursor -= 12 * 2000
      const batch = await file(before, true)
      for (const [i, page] of batch.entries()) add(page, before - i * 2000)
    }
  }
  await Promise.all(Array.from({ length: 5 }, load))
  if (total !== events.length || events.includes(null)) throw new Error('Missing events')
  Object.assign(run, {
    intro,
    events,
    task_prefix: [],
    events_truncated: false,
    interactive: false,
    manageable: false,
  })
  const labels = {
    isBesicovitch: t('挂谷集的定义', 'Kakeya set definition'),
    smallHausdorffBallCover: t('小代价球覆盖', 'Low-cost ball cover'),
    besicovitchBallCost: t('球覆盖代价下界', 'Cover cost lower bound'),
    kfCopyMotionQuad: t('等距变换构造', 'Isometry construction'),
    kfMotionRotGrid: t('旋转网格估计', 'Rotation grid estimate'),
    kfMotionTranslationGrid: t('平移网格估计', 'Translation grid estimate'),
    kfMotionBallOverlap: t('球交叠估计', 'Ball overlap estimate'),
    kfRigidDirectionLawA: t('随机正交变换', 'Random orthogonal map'),
  }
  for (const [key, title] of Object.entries(labels)) if (run.goals[key]) run.goals[key].short_name ??= title
  return { run, index }
}
const waypoints = [
  [
    t('开始证明', 'Starting the proof'),
    [
      [1, t('准备 Lean 工程', 'Set up the Lean project')],
      [35, t('确定七项形式化目标', 'Identify seven results to formalize')],
      [428, t('从豪斯多夫维数拆出子目标', 'Split the Hausdorff dimension proof into subgoals'), 'hausdorff'],
      [679, t('核验 Besicovitch 集的定义', 'Check the definition of a Besicovitch set'), 'isBesicovitch'],
      [
        3612,
        t('从维数假设得到球覆盖', 'Derive a ball cover from the dimension hypothesis'),
        'smallHausdorffBallCover',
      ],
    ],
  ],
  [
    t('几何估计与分支改写', 'Geometric estimates and revised arguments'),
    [
      [
        16422,
        t('提取满足分割条件的管族', 'Extract a tube family satisfying the partition conditions'),
        'stickyPartitionExtraction',
      ],
      [
        18346,
        t('调整投影面积下界的证明', 'Revise the proof of the lower bound on projected area'),
        'wzTwistedAreaLower',
      ],
      [
        52221,
        t('改写粗尺度密度估计', 'Rework the density estimate at coarse scales'),
        'kfFootCoarseDensityLift',
      ],
      [106381, t('调整切向求和的估计', 'Revise the bound on the tangency sum'), 'wzPyzUnitTangencySum'],
      [
        124317,
        t('调整凸函数的方向提取步骤', 'Revise the choice of directions for a convex function'),
        'wzConvexDirectionalExtraction',
      ],
      [
        144587,
        t('改写端点的尺度传递步骤', 'Rework the transfer between scales at the endpoints'),
        'wzEndpointScaleTransfer',
      ],
      [
        162607,
        t('调整加权纤维嵌入的构造', 'Revise the construction of the weighted fiber embedding'),
        'wzWeightedFiberEmbedding',
      ],
      [177496, t('调整加权分组的证明', 'Revise the proof for weighted groups'), 'wzSWOSWeightedPackets'],
    ],
  ],
  [
    t('一次证明路线的调整', 'Changing the proof after a refutation'),
    [
      [193405, t('暂停运行', 'Pause the run')],
      [193409, t('恢复运行', 'Resume the run')],
      [
        196063,
        t('通过旋转网格命题的否定证明', 'Verify the negation of the rotation grid estimate'),
        'kfMotionRotGrid',
      ],
      [196075, t('确认旋转网格辅助命题被反驳', 'Mark the rotation grid lemma as refuted'), 'kfMotionRotGrid'],
      [
        196353,
        t('保留两个引理，改用有限离散化', 'Keep two lemmas and switch to a finite discretization'),
        'kfCopyMotionQuad',
      ],
      [226347, t('核验修改后的等距变换构造', 'Verify the revised isometry construction'), 'kfCopyMotionQuad'],
    ],
  ],
  [
    t('从管族估计到维数结论', 'From tube estimates to dimension theorems'),
    [
      [233159, t('黏性挂谷定理', 'Sticky Kakeya theorem'), 'sticky'],
      [233161, t('全尺度重数上界', 'Upper bound on multiplicity at all scales'), 'stickyKT'],
      [233162, t('全尺度体积下界', 'Lower bound on volume at all scales'), 'stickyFrostman'],
      [234913, t('管族体积主定理', 'Main volume theorem for families of tubes'), 'thmkak'],
      [234996, t('豪斯多夫维数', 'Hausdorff dimension'), 'hausdorff'],
      [235110, t('下闵可夫斯基维数', 'Lower Minkowski dimension'), 'lowerMinkowski'],
      [235112, t('上闵可夫斯基维数', 'Upper Minkowski dimension'), 'upperMinkowski'],
      [235151, t('核验完整计划', 'Verify the entire proof plan')],
      [235159, t('完成交付', 'Deliver the completed proof')],
      [235160, t('保存最后一个检查点', 'Save the final checkpoint')],
    ],
  ],
]
export const highlights = waypoints.flatMap(([, items]) =>
  items.map(([id, label, goal]) => ({ id, label, goal })),
)
// The final chapter gives the seven original project goals their localized names.
const resultNames = new Map(
  waypoints
    .at(-1)[1]
    .filter(([, , goal]) => goal)
    .map(([, label, goal]) => [goal, label]),
)

export function overview(run, ic, esc, time, clock) {
  const buttons = run.scope.items.map(
    ({ goal, short_name }) =>
      `<button data-node="${esc(goal)}"><span>${ic('tick', 16)}</span>${esc(resultNames.get(goal) || short_name)}${ic('next', 15)}</button>`,
  )
  return `<article class="caseStudy">
 <div class="caseHead">
 <section>
 <div class="caseLabel">${ic('history', 16)} ${t('证明回放', 'Proof replay')} <i></i> Lean 4 <i></i> <a href="https://github.com/Shealizon/Kakeya-Lean" target="_blank" rel="noopener noreferrer">${t('查看源码', 'Lean source')} ↗</a></div>
 <h1>${t('三维挂谷猜想', 'The Kakeya conjecture in three dimensions')}</h1>
 <p>${t('三维欧氏空间中的紧集，若在每个方向上都包含一条单位线段，则其豪斯多夫维数和上下闵可夫斯基维数均为 3。', 'If a compact set in three-dimensional Euclidean space contains a unit line segment in every direction, its Hausdorff, lower Minkowski and upper Minkowski dimensions are all 3.')}</p>
 <div class="caseActions">
 <button class="primary" data-action="restart">${ic('play', 16)}${t('从头回放', 'Play from the start')}</button>
 <button class="secondary" data-explore="hausdorff">${ic('tree', 17)}${t('探索证明图', 'Explore the proof graph')}</button>
 </div>
 </section>
 </div>
 <div class="caseFacts">
 <button data-action="pick">${ic('history', 17)}${run.event_count.toLocaleString('en-US')}${t(' 个事件 ', ' events ')}${ic('next', 14)}</button>
 <span title="${t('从项目创建到最后一次保存，含暂停', 'From project creation to the last save, including pauses')}">${t('项目历时', 'Elapsed')} ${time(run.events.at(-1).time)}</span>
 <span>${t('累计运行', 'Active')} ${clock}</span>
 <button class="quickTour" data-action="tour">${ic('fast', 16)}${t('速览 ' + highlights.length + ' 个关键事件', 'Tour ' + highlights.length + ' highlights')}${ic('next', 14)}</button>
 </div>
 <div class="caseResults">
 <div class="caseHeading"><h2>${t('七项结论均通过 Lean 核验', 'Lean verified all seven results')}</h2>
 <button data-action="report">${t('核验详情', 'Verification details')} ${ic('next', 15)}</button></div>
 <div class="caseColumns"><div>${buttons.slice(0, 4).join('')}</div><div>${buttons.slice(4).join('')}
 <button class="caseGuide" data-action="pick">${ic('route', 17)}${t('查看关键事件', 'Browse highlights')}${ic('next', 15)}</button></div></div>
 </div>
 </article>`
}
export function dialogueStops(opening, through, ic, esc) {
  return opening
    .filter((m) => !m.active || ['web_search', 'paper_fetch'].includes(m.active))
    .map(
      (m) =>
        `<button data-opening="${m.key}" aria-current="${m.id === through ? 'step' : 'false'}"><time>${elapsedTime(m.ms)}</time><span>${esc(m.label)}</span><small></small>${ic('next', 14)}</button>`,
    )
    .join('')
}
export function guide(run, through, ic, esc, time, onTour, opening) {
  const steps = waypoints
    .map(
      ([title, items]) =>
        `<section><h3>${title}</h3>${items.map(([id, name, key]) => `<button data-jump="${id}" ${key ? 'data-inspect="' + key + '"' : ''} aria-current="${id === through ? 'step' : 'false'}"><time>${timelineTime(run, run.events[id - 1].time)}</time><span>${name}</span><small>#${id}</small>${ic('next', 14)}</button>`).join('')}</section>`,
    )
    .join('')
  return `<div class="guideHead"><h2 id="guideTitle">${t('回放导览', 'Replay guide')}</h2><button data-tour-toggle>${onTour ? t('切回完整时间轴', 'Full timeline') : t('播放重点速览', 'Play highlights')}</button><button class="icon" data-dismiss aria-label="${t('关闭导览', 'Close guide')}" autofocus>${ic('close')}</button></div>
 <div class="replayStops"><section><h3>${t('选题与委托', 'Choosing the problem and confirming the task')}</h3>
 ${dialogueStops(opening, through, ic, esc)}</section>${steps}</div>
 <div class="guideFoot"><form><label for="eventNumber">${t('事件编号', 'Event')}</label>
 <button type="button" class="icon" aria-label="${t('上一条事件', 'Previous event')}" data-shift="-1">${ic('minus', 16)}</button>
 <input id="eventNumber" inputmode="numeric" type="number" min="1" max="${run.event_count}" required value="${Math.max(1, through ?? 1)}">
 <button type="button" class="icon" aria-label="${t('下一条事件', 'Next event')}" data-shift="1">${ic('plus', 16)}</button>
 <button type="submit" class="primary">${t('跳转', 'Go')} ${ic('arrow', 15)}</button></form>
 <output id="eventDescription" for="eventNumber"></output>
 <p>${t('时间轴从首次发送计时，长等待加速播放。输入、流式输出和确认动作按消息及活动记录模拟。检索回复保留当时原文。项目日志从创建项目起单独计时。', 'The timeline starts at the first message and shortens long waits. Typing, streaming and clicks follow the recorded activity. The search reply is shown as recorded, with a translation. The project log starts when the project is created.')}</p></div>`
}
const labels = {
  acceptance_started: t('启动交付核验', 'Final verification started'),
  applying: t('开始核验', 'Verification started'),
  background_built: t('后台构建完成', 'Background build complete'),
  batch_checked: t('完成联合试编译', 'Batch compilation complete'),
  batch_checking: t('开始联合试编译', 'Batch compilation started'),
  branch_instructions: t('补充分支要求', 'Branch instructions added'),
  branch_reopened: t('恢复分支', 'Branch reopened'),
  brief: t('补充执行要求', 'Instructions added'),
  brief_status: t('执行要求状态', 'Instruction status'),
  budget_changed: t('预算调整', 'Budget changed'),
  budget_exhausted: t('预算暂停', 'Paused at budget limit'),
  checked_handoff: t('检查交接', 'Handoff checked'),
  checkpoint_phase: t('检查点进度', 'Checkpoint progress'),
  checkpoint_started: t('开始保存检查点', 'Saving checkpoint'),
  checkpoint_verified: t('检查点核验通过', 'Checkpoint verified'),
  composition_deferred: t('暂缓合成', 'Composition deferred'),
  concurrency_changed: t('调整并发', 'Concurrency changed'),
  condition_closed: t('前提闭合', 'Premise discharged'),
  conditional_checking: t('开始条件核验', 'Conditional verification started'),
  context_compacted: t('整理上下文', 'Context compacted'),
  context_reused: t('复用上下文', 'Context reused'),
  control: t('运行控制', 'Run control'),
  declare: t('登记 Lean 声明', 'Lean declaration registered'),
  delivered: t('提交候选证明', 'Proof candidate submitted'),
  delivery_note: t('整理交付', 'Preparing delivery'),
  delivery_note_skipped: t('跳过交付说明', 'Delivery note skipped'),
  doctor_applied: t('采纳诊断建议', 'Doctor recommendation applied'),
  doctor_decision: t('诊断决策', 'Doctor decision'),
  doctor_reopened: t('重新诊断', 'Diagnosis reopened'),
  doctor_requested: t('请求诊断', 'Diagnosis requested'),
  integrated: t('已合并证明', 'Proof merged'),
  integration_failed: t('合并失败', 'Merge failed'),
  integration_started: t('开始合并', 'Merge started'),
  interface_repaired: t('修复接口', 'Interface repaired'),
  interfaces_refreshed: t('刷新接口', 'Interfaces refreshed'),
  invalid_action: t('操作未通过', 'Action rejected'),
  invalidated: t('核验失效', 'Verification invalidated'),
  issue_opened: t('登记问题', 'Issue opened'),
  issue_resolved: t('解决问题', 'Issue resolved'),
  manager_state: t('规划状态', 'Planning status'),
  mode_changed: t('调整运行模式', 'Run mode changed'),
  model_result: t('模型返回', 'Model result'),
  model_retry: t('重试模型请求', 'Retrying model request'),
  partial_started: t('开始局部核验', 'Partial verification started'),
  partial_unchanged: t('无需重复核验', 'No changes to verify'),
  partial_verified: t('局部核验通过', 'Partial verification passed'),
  prepared: t('工程就绪', 'Project ready'),
  progress_report: t('进度报告', 'Progress report'),
  proof_batch: t('分组试证', 'Batched proof attempt'),
  proof_handoff: t('交接证明', 'Proof handoff'),
  proposal: t('提出建议', 'Proposal submitted'),
  rate_limits: t('请求限额检查', 'Rate limit check'),
  reference_requested: t('请求资料', 'Reference requested'),
  reference_result: t('资料检索结果', 'Reference search results'),
  refutation_reconnected: t('恢复反例检验', 'Counterexample check resumed'),
  rejected: t('候选未通过核验', 'Proof candidate rejected'),
  reply: t('回复', 'Reply'),
  route_resumed: t('已切换路线', 'Proof route changed'),
  route_wait: t('等待旧路线交接', 'Waiting for handoff from previous route'),
  scope_materialized: t('建立交付清单', 'Deliverables listed'),
  superseded: t('退回候选', 'Proof candidate returned'),
  task_finished: t('任务结束', 'Task finished'),
  tenon: t('核心执行记录', 'Tenon core log'),
  thread_resumed: t('恢复会话', 'Session resumed'),
  thread_started: t('开始会话', 'Session started'),
  token_usage: t('用量记录', 'Token usage'),
  turn_completed: t('本轮完成', 'Turn complete'),
  turn_interrupted: t('本轮中断', 'Turn interrupted'),
  turn_started: t('开始新一轮', 'New turn'),
  verification_progress: t('核验进度', 'Verification progress'),
  state: t('运行状态', 'Run status'),
  setup: t('准备工程', 'Project setup'),
  assigned: t('分派任务', 'Task assigned'),
  start: t('启动', 'Run started'),
  commission: t('确定目标', 'Goals confirmed'),
  route: t('规划路线', 'Proof route planned'),
  replanned: t('调整路线', 'Proof route revised'),
  refuted: t('命题被反驳', 'Claim refuted'),
  accepted: t('已验收', 'Accepted'),
  conditional: t('条件核验通过', 'Conditional verification passed'),
  model_request: t('模型请求', 'Model request'),
  tool_call: t('工具调用', 'Tool call'),
  tool_started: t('开始调用', 'Tool call started'),
  checkpoint: t('检查点', 'Checkpoint'),
  verified: t('核验完成', 'Verification complete'),
  task_ready: t('任务就绪', 'Task ready'),
  task_queued: t('任务入队', 'Task queued'),
  task_preparing: t('准备任务', 'Preparing task'),
  model_response: t('模型响应', 'Model response'),
  declared: t('声明登记', 'Declaration registered'),
}
export function inspectEvent(run) {
  const id = Number(document.getElementById('eventNumber').value)
  const e = run.events[id - 1]
  const out = document.getElementById('eventDescription')
  const d = e?.data
  const names = {
    files: t('工程文件', 'Project files'),
    project: t('项目目录', 'Project directory'),
    environment: t('Lean 环境', 'Lean environment'),
    claim: t('命题', 'Claim'),
    ready: t('就绪', 'Ready'),
    plan: t('规划', 'Planning'),
    diagnose: t('诊断', 'Diagnosis'),
    reference: t('资料检索', 'Reference search'),
    intake: t('确认委托', 'Confirm task'),
    delivery: t('交付', 'Delivery'),
  }
  const what = d?.goal || names[d?.task] || d?.task
  const state = e?.kind === 'manager_state' ? managerState[d.status || d.state] : stateName[d?.state]
  out.textContent = e
    ? [timelineTime(run, e.time), labels[e.kind] || e.kind, d.tool, what, state].filter(Boolean).join('  ·  ')
    : t(
        '输入 1 至 ' + run.event_count + ' 之间的事件编号',
        'Enter an event number from 1 to ' + run.event_count,
      )
  out.title = e ? [e.kind, d.role, d.task_id, d.outcome].filter(Boolean).join(' · ') : ''
  for (const b of document.querySelectorAll('#guide [data-shift]'))
    b.disabled = (id <= 1 && b.dataset.shift === '-1') || (id >= run.event_count && b.dataset.shift === '1')
}
