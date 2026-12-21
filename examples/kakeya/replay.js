import { stateName, managerState } from './model.js'
import { elapsedTime, timelineTime } from './opening.js'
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
    isBesicovitch: '挂谷集的定义',
    smallHausdorffBallCover: '小代价球覆盖',
    besicovitchBallCost: '球覆盖代价下界',
    kfCopyMotionQuad: '等距变换构造',
    kfMotionRotGrid: '旋转网格估计',
    kfMotionTranslationGrid: '平移网格估计',
    kfMotionBallOverlap: '球交叠估计',
    kfRigidDirectionLawA: '随机正交变换',
  }
  for (const [key, title] of Object.entries(labels)) if (run.goals[key]) run.goals[key].short_name ??= title
  return { run, index }
}
const waypoints = [
  [
    '开始证明',
    [
      [1, '准备 Lean 工程'],
      [35, '确定七项形式化目标'],
      [428, '从豪斯多夫维数拆出子目标', 'hausdorff'],
      [679, '核验 Besicovitch 集的定义', 'isBesicovitch'],
      [3612, '从维数假设得到球覆盖', 'smallHausdorffBallCover'],
    ],
  ],
  [
    '几何估计与分支改写',
    [
      [16422, '提取满足分割条件的管族', 'stickyPartitionExtraction'],
      [18346, '调整投影面积下界的证明', 'wzTwistedAreaLower'],
      [52221, '改写粗尺度密度估计', 'kfFootCoarseDensityLift'],
      [106381, '调整切向求和的估计', 'wzPyzUnitTangencySum'],
      [124317, '调整凸函数的方向提取步骤', 'wzConvexDirectionalExtraction'],
      [144587, '改写端点的尺度传递步骤', 'wzEndpointScaleTransfer'],
      [162607, '调整加权纤维嵌入的构造', 'wzWeightedFiberEmbedding'],
      [177496, '调整加权分组的证明', 'wzSWOSWeightedPackets'],
    ],
  ],
  [
    '一次证明路线的调整',
    [
      [193405, '暂停运行'],
      [193409, '恢复运行'],
      [196063, '通过旋转网格命题的否定证明', 'kfMotionRotGrid'],
      [196075, '确认旋转网格辅助命题被反驳', 'kfMotionRotGrid'],
      [196353, '保留两个引理，改用有限离散化', 'kfCopyMotionQuad'],
      [226347, '核验修改后的等距变换构造', 'kfCopyMotionQuad'],
    ],
  ],
  [
    '从管族估计到维数结论',
    [
      [233159, '黏性挂谷定理', 'sticky'],
      [233161, '全尺度重数上界', 'stickyKT'],
      [233162, '全尺度体积下界', 'stickyFrostman'],
      [234913, '管族体积主定理', 'thmkak'],
      [234996, '豪斯多夫维数', 'hausdorff'],
      [235110, '下闵可夫斯基维数', 'lowerMinkowski'],
      [235112, '上闵可夫斯基维数', 'upperMinkowski'],
      [235151, '核验完整计划'],
      [235159, '完成交付'],
      [235160, '保存最后一个检查点'],
    ],
  ],
]
export const highlights = waypoints.flatMap(([, items]) =>
  items.map(([id, label, goal]) => ({ id, label, goal })),
)
export function overview(run, ic, esc, time, clock) {
  const buttons = run.scope.items.map(
    ({ goal, short_name }) =>
      `<button data-node="${esc(goal)}"><span>${ic('tick', 16)}</span>${esc(short_name)}${ic('next', 15)}</button>`,
  )
  return `<article class="caseStudy">
 <div class="caseHead">
 <section>
 <div class="caseLabel">${ic('history', 16)} 证明回放 <i></i> Lean 4 <i></i> <a href="https://github.com/Shealizon/Kakeya-Lean" target="_blank" rel="noopener noreferrer">查看源码 ↗</a></div>
 <h1>三维挂谷猜想</h1>
 <p>三维欧氏空间中的紧集，若在每个方向上都包含一条单位线段，则其豪斯多夫维数和上下闵可夫斯基维数均为 3。</p>
 <div class="caseActions">
 <button class="primary" data-action="restart">${ic('play', 16)}从头回放</button>
 <button class="secondary" data-explore="hausdorff">${ic('tree', 17)}探索证明图</button>
 </div>
 </section>
 </div>
 <div class="caseFacts">
 <button data-action="pick">${ic('history', 17)}${run.event_count.toLocaleString('en-US')} 个事件 ${ic('next', 14)}</button>
 <span title="从项目创建到最后一次保存，含暂停">项目历时 ${time(run.events.at(-1).time)}</span>
 <span>累计运行 ${clock}</span>
 <button class="quickTour" data-action="tour">${ic('fast', 16)}速览 ${highlights.length} 个关键事件${ic('next', 14)}</button>
 </div>
 <div class="caseResults">
 <div class="caseHeading"><h2>七项结论均通过 Lean 核验</h2>
 <button data-action="report">核验详情 ${ic('next', 15)}</button></div>
 <div class="caseColumns"><div>${buttons.slice(0, 4).join('')}</div><div>${buttons.slice(4).join('')}
 <button class="caseGuide" data-action="pick">${ic('route', 17)}查看关键事件${ic('next', 15)}</button></div></div>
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
  return `<div class="guideHead"><h2 id="guideTitle">回放导览</h2><button data-tour-toggle>${onTour ? '切回完整时间轴' : '播放重点速览'}</button><button class="icon" data-dismiss aria-label="关闭导览" autofocus>${ic('close')}</button></div>
 <div class="replayStops"><section><h3>选题与委托</h3>
 ${dialogueStops(opening, through, ic, esc)}</section>${steps}</div>
 <div class="guideFoot"><form><label for="eventNumber">事件编号</label>
 <button type="button" class="icon" aria-label="上一条事件" data-shift="-1">${ic('minus', 16)}</button>
 <input id="eventNumber" inputmode="numeric" type="number" min="1" max="${run.event_count}" required value="${Math.max(1, through ?? 1)}">
 <button type="button" class="icon" aria-label="下一条事件" data-shift="1">${ic('plus', 16)}</button>
 <button type="submit" class="primary">跳转 ${ic('arrow', 15)}</button></form>
 <output id="eventDescription" for="eventNumber"></output>
 <p>时间轴从首次发送计时，长等待加速播放。输入、流式输出和确认动作按消息及活动记录模拟。检索回复保留当时原文。项目日志从创建项目起单独计时。</p></div>`
}
const labels = {
  acceptance_started: '启动交付核验',
  applying: '开始核验',
  background_built: '后台构建完成',
  batch_checked: '完成联合试编译',
  batch_checking: '开始联合试编译',
  branch_instructions: '补充分支要求',
  branch_reopened: '恢复分支',
  brief: '补充执行要求',
  brief_status: '执行要求状态',
  budget_changed: '预算调整',
  budget_exhausted: '预算暂停',
  checked_handoff: '检查交接',
  checkpoint_phase: '检查点进度',
  checkpoint_started: '开始保存检查点',
  checkpoint_verified: '检查点核验通过',
  composition_deferred: '暂缓合成',
  concurrency_changed: '调整并发',
  condition_closed: '前提闭合',
  conditional_checking: '开始条件核验',
  context_compacted: '整理上下文',
  context_reused: '复用上下文',
  control: '运行控制',
  declare: '登记 Lean 声明',
  delivered: '提交候选证明',
  delivery_note: '整理交付',
  delivery_note_skipped: '跳过交付说明',
  doctor_applied: '采纳诊断建议',
  doctor_decision: '诊断决策',
  doctor_reopened: '重新诊断',
  doctor_requested: '请求诊断',
  integrated: '已合并证明',
  integration_failed: '合并失败',
  integration_started: '开始合并',
  interface_repaired: '修复接口',
  interfaces_refreshed: '刷新接口',
  invalid_action: '操作未通过',
  invalidated: '核验失效',
  issue_opened: '登记问题',
  issue_resolved: '解决问题',
  manager_state: '规划状态',
  mode_changed: '调整运行模式',
  model_result: '模型返回',
  model_retry: '重试模型请求',
  partial_started: '开始局部核验',
  partial_unchanged: '无需重复核验',
  partial_verified: '局部核验通过',
  prepared: '工程就绪',
  progress_report: '进度报告',
  proof_batch: '分组试证',
  proof_handoff: '交接证明',
  proposal: '提出建议',
  rate_limits: '请求限额检查',
  reference_requested: '请求资料',
  reference_result: '资料检索结果',
  refutation_reconnected: '恢复反例检验',
  rejected: '候选未通过核验',
  reply: '回复',
  route_resumed: '已切换路线',
  route_wait: '等待旧路线交接',
  scope_materialized: '建立交付清单',
  superseded: '退回候选',
  task_finished: '任务结束',
  tenon: '核心执行记录',
  thread_resumed: '恢复会话',
  thread_started: '开始会话',
  token_usage: '用量记录',
  turn_completed: '本轮完成',
  turn_interrupted: '本轮中断',
  turn_started: '开始新一轮',
  verification_progress: '核验进度',
  state: '运行状态',
  setup: '准备工程',
  assigned: '分派任务',
  start: '启动',
  commission: '确定目标',
  route: '规划路线',
  replanned: '调整路线',
  refuted: '命题被反驳',
  accepted: '已验收',
  conditional: '条件核验通过',
  model_request: '模型请求',
  tool_call: '工具调用',
  tool_started: '开始调用',
  checkpoint: '检查点',
  verified: '核验完成',
  task_ready: '任务就绪',
  task_queued: '任务入队',
  task_preparing: '准备任务',
  model_response: '模型响应',
  declared: '声明登记',
}
export function inspectEvent(run) {
  const id = Number(document.getElementById('eventNumber').value)
  const e = run.events[id - 1]
  const out = document.getElementById('eventDescription')
  const d = e?.data
  const names = {
    files: '工程文件',
    project: '项目目录',
    environment: 'Lean 环境',
    claim: '命题',
    ready: '就绪',
    plan: '规划',
    intake: '确认委托',
    delivery: '交付',
  }
  const what = d?.goal || names[d?.task] || d?.task
  const state = e?.kind === 'manager_state' ? managerState[d.state] : stateName[d?.state]
  out.textContent = e
    ? [timelineTime(run, e.time), labels[e.kind] || e.kind, d.tool, what, state].filter(Boolean).join('  ·  ')
    : '输入 1 至 ' + run.event_count + ' 之间的事件编号'
  out.title = e ? [e.kind, d.role, d.task_id, d.outcome].filter(Boolean).join(' · ') : ''
  for (const b of document.querySelectorAll('#guide [data-shift]'))
    b.disabled = (id <= 1 && b.dataset.shift === '-1') || (id >= run.event_count && b.dataset.shift === '1')
}
