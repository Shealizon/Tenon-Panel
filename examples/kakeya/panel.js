import { installExplorer } from './explorer.js?v=0.23.1-r1'
import { installReplaySettings } from './preferences.js?v=0.23.1-r1'
import {
  localText,
  parallelText,
  prepareProofLanguage,
  localizeFrame,
  prosePair,
} from './proof-language.js?v=0.23.1-r1'
import { localizedIntro } from './intro-en.js?v=0.23.1-r1'
import {
  escapeText as esc,
  metaLine,
  t as tr,
  isEnglish,
  installLanguage,
  keepLanguage,
} from './i18n.js?v=0.23.1-r1'
import {
  introduction,
  rememberIntroduction,
  syncIntroduction,
  updateIntroduction,
} from './intro.js?v=0.23.1-r1'
import { installReferences } from './references.js?v=0.23.1-r1'
import { openingMoments, openingFrame, elapsedTime, timelineTime, track } from './opening.js?v=0.23.1-r1'
import {
  dialogueStops,
  read,
  loadRun,
  loadTranslations,
  guide,
  overview,
  inspectEvent,
  highlights,
} from './replay.js?v=0.23.1-r1'
import { mathText, mathSummary, hasMath, useMathMacros, goalMath } from './math.js?v=0.23.1-r1'
import { chatMarkdown } from './markdown.js?v=0.23.1-r1'
import {
  stages,
  project,
  currentOutcome,
  targetLabels,
  claimBucket,
  draftCheck,
  planEvidence,
  proofIndex,
  moments,
  layout,
  trim,
  clean,
  time,
  runElapsed,
  replayDay,
  stateName,
  verdictIcon,
  issueOutcome,
  blockerSummary,
  statusName,
  waitingStatus,
  isManager,
  budgetStop,
  budgetMessage,
  quotaIssue,
} from './model.js?v=0.23.1-r1'
import { catalog } from './entities.js?v=0.23.1-r1'
import {
  flow,
  flowSteps,
  overviewLayout,
  cardView,
  taskOutcome,
  stepOutcome,
  taskDuration,
  deliveryFields,
  dependencyFields,
  provedLabel,
  claimCountLabel,
  progressState,
  logMatches,
  logFilters,
} from './flow.js?v=0.23.1-r1'
import { installSplitter, compact } from './splitter.js?v=0.23.1-r1'
import {
  fold,
  marker,
  matches,
  excerpt,
  words,
  followResult,
  formulaMatch,
  searchSnippet,
} from './search.js?v=0.23.1-r1'
import {
  libraryView,
  newFilters,
  results,
  libraryControls,
  libraryRows,
  stateText,
  evidenceLabel,
  blockChanged,
  presetOrigin,
} from './library.js?v=0.23.1-r1'
const $ = (id) => document.getElementById(id)
const collectionTiles = 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3z'
const icons = {
  feedback: 'M5 3h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-7l-5 3v-3H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM8 8h8m-8 5h4',
  collection: collectionTiles + 'M14 14h7v7h-7z',
  addCollection: collectionTiles + 'M14 17.5h7m-3.5-3.5v7',
  folder: 'M2.5 6a2 2 0 0 1 2-2H9l2.5 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2z',
  chatHistory:
    'M2.5 5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-7l-5 4zM9 16v.5a2 2 0 0 0 2 2h6l4.5 3v-11a2 2 0 0 0-2-2',
  chatNew: 'M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H8l-5 3.5zM9 11h6m-3-3v6',
  regenerate: 'M4 10a8 8 0 0 1 13.65-3.65L20 9m0-5v5h-5M20 14a8 8 0 0 1-13.65 3.65L4 15m0 5v-5h5',

  history: 'M3 11a9 9 0 1 1 2.9 7.5M3 5v6h6m3-4v5l4 2',
  pencil: 'M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4',
  star: 'M12 3l2.9 6 6.6.9-4.8 4.7 1.2 6.5-5.9-3.2-5.9 3.2 1.2-6.5-4.8-4.7L9.1 9Z',
  archive: 'M3 4h18v4H3zM5 8v12h14V8m-9 4h4',
  trash: 'M3 6h18M9 6V3h6v3m-10 0 1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14M10 10v7m4-7v7',
  compare: 'M4 6h16m-4-4 4 4-4 4M20 18H4m4-4-4 4 4 4',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  economy:
    'M5.4 18.6C1 12 5.1 5.8 12.2 5 16 4.6 18.4 4.3 20.7 2.9c.6 5.5.1 11.1-3.2 14.5-3.1 3.2-8 3.4-12.1 1.2ZM3 21l6.2-6.2c1.8-1.8 4-2.4 6.3-5.1',
  fast: 'M14.4 2.3 5.3 13.4h6.1l-1.7 8.3 9.1-11.2h-6.1z',
  diagnose:
    'M3 4V3h2m6 0h2v4a5 5 0 0 1-10 0V4m5 8v3a5 5 0 0 0 10 0v-3m0-5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 1 1 0-5',
  settings:
    'M9.6 2h4.8l.55 2.6 1.9 1.1 2.55-.8 2.4 4.2-2 1.8v2.2l2 1.8-2.4 4.2-2.55-.8-1.9 1.1-.55 2.6H9.6l-.55-2.6-1.9-1.1-2.55.8-2.4-4.2 2-1.8v-2.2l-2-1.8 2.4-4.2 2.55.8 1.9-1.1ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  attach: 'M20.4 10.7 11 20.1a6 6 0 0 1-8.5-8.5L12 2.1a4 4 0 0 1 5.7 5.7l-9.5 9.5a2 2 0 0 1-2.9-2.8L14 5.8',
  send: 'M12 20V4m-7 7 7-7 7 7',
  more: 'M5 12h.1M12 12h.1M19 12h.1',
  chat: 'M21 11.5c0 4.8-4 8.5-9 8.5a10 10 0 0 1-4-.8L3 21l1.3-5A8 8 0 0 1 3 11.5C3 6.7 7 3 12 3s9 3.7 9 8.5ZM8 12h.1M12 12h.1M16 12h.1',
  gauge: 'M4 19a10 10 0 1 1 16 0ZM12 14l5-6M6 11h1M12 6v1M13.5 14a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
  library: 'M3 4h4v16H3zM10 4v16m3-15 4-1 4 15-4 1zM3 8h4m-4 8h4',
  dependencies: 'M4 14v2q0 3 3 3h10q3 0 3-3v-2M12 19V4m-3 3 3-3 3 3',
  grip: 'M9 5h.1M15 5h.1M9 12h.1M15 12h.1M9 19h.1M15 19h.1',
  sort: 'M4 6h16M4 12h11M4 18h6',
  expandRows: 'm8 7 4-4 4 4M4 12h16m-12 5 4 4 4-4',
  foldRows: 'm8 3 4 4 4-4M4 12h16m-12 9 4-4 4 4',
  widen: 'M8 4H4v4m12-4h4v4M4 16v4h4m8 0h4v-4M4 4l5 5m11-5-5 5m-6 6-5 5m11-5 5 5',
  narrow: 'M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5M4 4l5 5m11-5-5 5m-6 6-5 5m11-5 5 5',
  expandEditor: 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7',
  shrinkEditor: 'M20 10h-6V4M14 10l6-6M4 14h6v6M10 14l-6 6',
  external: 'M13 4h7v7M20 4 10 14M9 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-4',
  route:
    'M6 5v12m0-7c0 6 12 1 12 8M15 5h6M18 2v6M8.5 5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Zm0 14a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Zm12 0a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z',
  fork: 'M5 4h7a4 4 0 0 1 4 4v12M5 12h11M5 20h11M2 4h.1M2 12h.1M2 20h.1',
  shield: 'M12 2 3.8 5v6c0 5 3 8 8.2 11 5.2-3 8.2-6 8.2-11V5zM8 12l2.5 2.5L16 9',
  agent: 'M4 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2ZM8 12v3m8-3v3M12 7V3H9',
  branch: 'M6 3v10a5 5 0 0 0 5 5h8m-4-4 4 4-4 4M6 5h14m-4-3 4 3-4 3',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l4 2',
  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  eye: 'M2 12Q12-3 22 12 12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  entry: 'M3 5h18M3 12h12M3 19h16',
  layers: 'm12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5',
  terminal: 'm5 6 6 6-6 6m8 0h7',
  next: 'm9 5 7 7-7 7',
  prev: 'm15 5-7 7 7 7',
  down: 'm6 9 6 6 6-6',
  up: 'm6 15 6-6 6 6',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  tick: 'm4.5 12 5 5 10-11',
  checkbox: 'M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3ZM7 12l3.5 3.5L17 8',
  close: 'm6 6 12 12M6 18 18 6',
  plus: 'M4 12h16M12 4v16',
  minus: 'M4 12h16',
  fit: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5M10 10h4v4h-4z',
  tree: 'M9 3h6v5H9zM2 16h7v5H2zm13 0h7v5h-7zM12 8v4M5.5 16v-4h13v4',
  journal: 'M4 5h.5M4 12h.5M4 19h.5M9 5h11M9 12h11M9 19h8',
  copy: 'M9 9h11v12H9zM5 16H3V3h11v2',
  duplicate: 'M8 8h12v13H8zM4 16V4h12M14 11.5v6M11 14.5h6',
  lean: 'm8 6-6 6 6 6m8-12 6 6-6 6m-3-14-2 16',
  play: 'M6 4 20 12 6 20Z',
  pause: 'M6 5h4v14H6zm8 0h4v14h-4z',
  rewind: 'M3 12a9 9 0 1 0 2.7-6.4L3 8M3 3v5h5m2 0 6 4-6 4z',
  person: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 6 0 0 1 16 0',
  target: 'M20 11a8.5 8.5 0 1 1-7-7m2 8a3.5 3.5 0 1 1-4-3.5m.5 3.5 6-6m0 0 1-4m-1 4 4-1',
  file: 'M6 2.5h8L19 8v13.5H5v-19ZM14 3v5h4M9 12h6m-6 4h4',
  search: 'M17 10.5A6.5 6.5 0 1 1 4 10.5a6.5 6.5 0 1 1 13 0Zm-2 5 5 5',
  alert: 'M12 3 1.8 20h20.4zM12 9v4m0 3v.3',
  cross: 'M5 5l14 14M19 5 5 19',
  shared: 'M4 3v5q0 4 4 4h4v8m8-17v5q0 4-4 4h-4M9 17l3 3 3-3',
  quote: 'M10 6H4v7h5q0 4-4 5M20 6h-6v7h5q0 4-4 5',
  link: 'm9 15 6-6m-3-2 2-2a4.2 4.2 0 1 1 6 6l-3 3m-5 3-2 2a4.2 4.2 0 0 1-6-6l3-3',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 11v5m0-9v.3',
  goal: 'M3 6h8l2 3h8v11H3z',
  stop: 'M6 6h12v12H6Z',
}
const ic = (k, s = 18) =>
  `<svg aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 24 24" fill="${['play', 'pause'].includes(k) ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[k]}"/></svg>`
const button = (action, icon, label, cls = '') =>
  `<button class="icon ${cls}" data-action="${action}" title="${label}" aria-label="${label}">${ic(icon)}</button>`
const pulse = () => '<span class="signal" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>'
function activityGlyph(running = true) {
  return `<span class="activityGlyph${running ? ' moving' : ''}" aria-hidden="true"><span></span><span></span><span></span><span></span></span>`
}
const tag = (label, icon, cls = '') =>
  `<span class="tag ${cls}">${icon ? ic(icon, 15) : ''}${esc(label)}</span>`
function set(id, html) {
  const el = $(id)
  if (el._html === html) return
  el._html = html
  el.innerHTML = html
}
installReplaySettings(ic)
installLanguage(() => {
  if (run) updateURL()
  // A language change reloads the localized modules. Keep transient reading
  // preferences in this tab without exposing private searches in shared links.
  try {
    sessionStorage.setItem(
      'tenon.languageSwitch',
      JSON.stringify({
        path: location.pathname,
        run: run?.id,
        speed,
        playing,
        shelf: dialog === 'claims' ? shelf : null,
      }),
    )
  } catch {
    // The current event, node, panel and graph focus are already in the URL.
  }
})
function previousView() {
  try {
    const info = JSON.parse(sessionStorage.getItem('tenon.languageSwitch'))
    sessionStorage.removeItem('tenon.languageSwitch')
    if (info?.path === location.pathname && info.run === new URL(location.href).searchParams.get('run'))
      return info
  } catch {
    // Storage can be disabled in a private window.
  }
  return {}
}
const languageView = previousView()
let params = new URL(location.href).searchParams
// Preserve shared links from before the two proof views were unified.
if (['local', 'trace'].includes(params.get('view')) && params.has('focus') && !params.has('panel')) {
  params.set('panel', 'node')
  params.set('node', params.get('focus'))
}
let entities,
  board,
  initialPanel = params.get('panel'),
  panelKey = params.get('node')
let initialTarget = params.get('target') || ''
let selected = 'kakeya',
  initialId = Number(params.get('event')),
  initialPage = params.get('scene'),
  autoplay = params.get('play') === '1' || languageView.playing === true
let run = null,
  index = [],
  f = null,
  page = '',
  override = '',
  through = null,
  target = '',
  marks = [],
  allMarks = [],
  opening = [],
  currentOpening = null,
  followOpening = false,
  offset = 0,
  advanceAt = 0,
  inTour = false,
  playing = false,
  speed = [1, 2, 4].includes(languageView.speed) ? languageView.speed : 1,
  timeout = 0
let connected = false,
  dialog = '',
  keyInSheet = '',
  copyString = '',
  toastTimer = 0
let deferredRender = false,
  projection = null
let zoom = 1,
  panX = 0,
  panY = 0,
  manual = false,
  base = 1,
  drag = null,
  wasDragged = false,
  oldPage = ''
const stage = $('stage')
let references
function spaceView() {
  return { run, f, dialog, opening: currentOpening, entities }
}
const shortText = (s, n = 92) => esc(trim(clean(s), n))
const entityIcons = {
  owner: 'person',
  manager: 'tree',
  prover: 'agent',
  doctor: 'diagnose',
  system: 'layers',
  project: 'goal',
  user: 'person',
}
const kindNames = {
  theorem: tr('定理', 'Theorem'),
  corollary: tr('推论', 'Corollary'),
  lemma: tr('引理', 'Lemma'),
  proposition: tr('命题', 'Proposition'),
  definition: tr('定义', 'Definition'),
  group: tr('分组', 'Group'),
  project: tr('项目', 'Project'),
  owner: tr('项目管理', 'Project management'),
  manager: tr('证明规划者', 'Proof manager'),
  prover: tr('证明者', 'Prover'),
  doctor: tr('故障诊断', 'Doctor'),
  user: tr('用户', 'User'),
  system: tr('系统', 'System'),
}
function entity(e, format = esc) {
  const icon = entityIcons[e.kind],
    type = kindNames[e.kind]
  const hint = e.description?.startsWith(type)
    ? e.description
    : [type, e.description].filter(Boolean).join(' ')
  const mark = icon ? ic(icon, 16) : `<span class="serial">${format(e.id)}</span>`
  const claim = ['theorem', 'lemma', 'corollary', 'proposition'].includes(e.kind)
  const label =
    hasMath(e.label) && e.label.endsWith('…') && e.fullLabel ? mathSummary(e.fullLabel, 22) : e.label
  return `<span class="entity${claim ? ' isClaim' : ''}" data-kind="${esc(e.kind)}" title="${esc(hint)}">${mark}<span class="entityName">${mathText(label, format, true)}</span></span>`
}
const sectionTitle = (icon, text) => `<h3>${ic(icon, 17)}${esc(text)}</h3>`
function nodeStatus(n) {
  if (n.status === 'accepted') return provedLabel(f, n)
  if (n.status === 'refuted' && (n.archived || f.historical))
    return tr('历史记录已证伪', 'Refuted in history')
  if (n.status === 'paused' && budgetStop(f.state, f.detail)) return tr('预算暂停', 'Budget pause')
  if (n.negativeCase && n.status !== 'refuted')
    return (
      {
        blocked: tr('反例检验受阻', 'Counterexample blocked'),
        awaiting_review: tr('反例待复核', 'Counterexample under review'),
        pending: tr('反例待检验', 'Awaiting counterexample check'),
        rejected: tr('反例未通过', 'Counterexample rejected'),
        invalidated: tr('反例核验已失效', 'Counterexample check invalidated'),
        paused: tr('检验暂停', 'Check paused'),
        failed: tr('检验失败', 'Check failed'),
        interrupted: tr('检验中断', 'Check interrupted'),
      }[n.status] || tr('检验反例中', 'Checking counterexample')
    )
  if (n.status === 'conditional' && !f.historical) return tr('条件证明', 'Conditional proof')
  if (n.verdict === 'conditional' && n.status === 'blocked')
    return tr('条件通过 依赖受阻', 'Conditional Dependency blocked')
  if (n.verdict === 'conditional' && n.status !== n.verdict)
    return (
      tr('条件通过 ', 'Conditional ') +
      (n.status === 'applying'
        ? tr('正式核验中', 'Verifying')
        : n.status === 'delivered'
          ? tr('待正式核验', 'Awaiting verification')
          : statusName[n.status])
    )
  if (n.definition && n.status === 'proving') return tr('正在实现', 'Implementing')
  if (n.manager?.status === 'revising' && n.status === 'planning') return tr('调整方案', 'Revising plan')
  if (n.handoff) return tr('等待交接', 'Awaiting handoff')
  if (n.issues.length && n.status === 'pending') return tr('待调整', 'Needs revision')
  if (n.status === 'pending' && ['waiting', 'blocked', 'abandoned'].includes(n.manager?.status))
    return n.scopeStatus
  if (n.definition && n.status === 'pending') return tr('待实现', 'Pending implementation')
  return statusName[n.status] || tr('待证明', 'Unproved')
}
function reference(n, full = false) {
  if (!n) return ''
  const item = entities.claim(n.key)
  const label =
    full === true && item.label.endsWith('…')
      ? item.fullLabel?.startsWith(item.label.slice(0, -1))
        ? item.fullLabel
        : n.statement
      : ''
  return `<button class="ref" data-node="${esc(n.key)}" title="${esc(n.statement)}">${entity(label ? { ...item, label } : item)}</button>`
}
// Most tree and library views do not need a reconstruction of every task.
let pendingFlow
function collaboration() {
  return (board ??= flow(run, f, pendingFlow))
}
function relatedTasks(key, role = 'prover') {
  return collaboration().tasks.filter(
    (task) =>
      !task.sharedTask &&
      (isManager(role) ? isManager(task.role) : task.role === role) &&
      (task.goal === key || task.goal === key + '-refutation' || task.groupGoals?.includes(key)),
  )
}
function actorRef(task, cls = 'ref') {
  return `<button class="${cls}" data-prover="${esc(task.verifier || task.id)}" title="${tr('定位到运行日志中的这次任务', 'Show this task in the run log')}">${entity(entities.actor(task.agent, task.role, task.level))}${ic('next', 14)}</button>`
}
function mark(kind) {
  // A folded manuscript becomes the check at delivery. The etched lines share
  // a common centre, with no perpetual motion in the resting state.
  const ok = kind === 'result' || kind === 'refuted',
    warn = kind === 'warn'
  const rays = Array.from(
    { length: 40 },
    (_, j) => `<ellipse cx="176" cy="60" rx="52" ry="27" transform="rotate(${j * 4.5} 176 60)"/>`,
  ).join('')
  const sheets = `<g stroke="#a7bffb" fill="#eef4ff"><rect x="152" y="26" width="49" height="65" rx="6" transform="rotate(-18 176 60)"/><rect x="152" y="26" width="49" height="65" rx="6" transform="rotate(14 176 60)"/></g>
    <g transform="rotate(-4 176 60)"><path d="M157 24H188L202 38V88Q202 94 196 94H157Q151 94 151 88V30Q151 24 157 24Z" fill="url(#blue)"/>
    <path d="M188 24V34Q188 38 193 38H202" fill="#a9c6ff"/><path d="M163 50h22m-22 8h27m-27 8h17" stroke="white" opacity=".95" stroke-linecap="round" stroke-width="2.6"/></g>`
  return `<svg class="seal ${kind}" viewBox="${kind === 'source' ? '0 0 352 120' : '120 4 112 112'}" aria-hidden="true">
    <defs><linearGradient id="blue" x2=".65" y2="1"><stop stop-color="#709cff"/><stop offset=".7" stop-color="#355afa"/><stop offset="1" stop-color="#1c3ed2"/></linearGradient></defs>
    ${
      ok || warn
        ? `<g fill="none" stroke="currentColor" stroke-width=".52" opacity=".36">${rays}</g>
      <circle cx="176" cy="60" r="31" fill="currentColor" stroke="white" stroke-width="3"/>
      <path class="draw" d="${warn ? 'M176 48v13m0 10v.1' : kind === 'refuted' ? 'M166 50l20 20m0-20-20 20' : 'm164 60 8 8 16-17'}" stroke="white" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`
        : sheets
    }
    </svg>`
}
function syntax(s) {
  const escaped = esc(s)
  return escaped.replace(
    /\b(theorem|def|abbrev|structure|class|inductive|lemma|by|variable|import|open|section|public|module|notation|scoped|local|exact|apply|intro|unfold|have|simp|rw|fun|show|using|from)\b|[∀∃→↔∧∨≤≥¬]|[ℕℤℂℝ]|\b(Nat|Prop|Type|Int|Real)\b/g,
    (s, kw, type) => `<span class="${kw ? 'kw' : type ? 'type' : 'op'}">${s}</span>`,
  )
}
// Wrap only at whitespace between binders. Copy still returns the original.
function typeset(s, narrow = false) {
  if (s.length < 67 || s.includes('\n') || s.includes('"')) return s
  const first = s.match(/^(?:theorem|def|lemma) [^\s]+ (?=[({[])/u)
  if (!first) return s
  const parts = []
  let depth = 0,
    from = first[0].length
  for (let i = from; i < s.length; i++) {
    if ('([{'.includes(s[i])) depth++
    if (')]}'.includes(s[i])) depth--
    if (depth === 0 && s[i] === ' ') {
      if (s[i + 1] === ':') {
        parts.push(s.slice(from, i + 2), s.slice(i + 3))
        break
      }
      parts.push(s.slice(from, i))
      from = i + 1
    }
  }
  if (!parts.length || parts.join(' ') !== s.slice(first[0].length)) return s
  const lines = [first[0].trimEnd()]
  let line = ''
  for (const part of parts) {
    if (
      line &&
      (line.endsWith(':') || line.length + part.length > (narrow || stage.clientWidth <= 680 ? 33 : 66))
    ) {
      lines.push(line)
      line = ''
    }
    line += (line ? ' ' : '') + part
  }
  return [...lines, line].join('\n    ')
}
function prose(text) {
  return mathText(text, phrasesIn)
}
function phrasesIn(text) {
  // Keep short inequalities on one line. Long expressions still have to fit
  // a narrow reading pane. Split before escaping to preserve < and >.
  const phrases = (s) =>
    esc(s).replace(
      /([\u4e00-\u9fff]{2,6}性|定理[一二三四五六七八九十]+|非零自由解|[A-Za-z]+\d*\.tex)/g,
      '<span class="phrase">$1</span>',
    )
  const pieces = String(text).split(/([A-Za-zα-ωΑ-Ωℕℤℚℝℂ\d₀-₉⁰¹²³⁴-⁹_()^.*+×÷/−=≤≥<>≠∈∧∨→∑∞ \t-]+)/gu)
  return pieces
    .map((s, i) => {
      if (i % 2 === 0) return phrases(s)
      const expr = s.trim()
      if (expr.length > 16 || !/[\p{L}\p{N})]\s*[+=<>≤≥≠×÷−∈∧∨→-]+\s*[\p{L}\p{N}(]/u.test(expr))
        return phrases(s)
      return s.replace(expr, () => `<span class="formula">${esc(expr)}</span>`)
    })
    .join('')
}
function blockLink(b, cls = 'ref') {
  return `<button class="${cls}" data-block="${esc(b.id)}" title="${esc(b.name)}">${entity(b.label)}</button>`
}
function fullCode(attrs, restricted = false) {
  const label = restricted ? tr('查看声明', 'View declaration') : tr('阅读完整代码', 'Read full code')
  return `<button class="icon readProof" ${attrs} aria-label="${label}" title="${label}">${ic('external', 16)}</button>`
}
function signature(n, s, which = 'copyHeader') {
  const mod = which.startsWith('module'),
    goal = which === 'copyNegative' ? n.key + '-refutation' : n.key
  const b = mod ? lib?.byName.get(n.decl) : lib?.byGoal.get(goal)
  const open = b
    ? `data-block="${esc(b.id)}"`
    : mod
      ? `data-query="${esc(n.decl)}"`
      : `data-proof="${esc(goal)}"`
  const label = n.reader
    ? sectionTitle('lean', tr('Lean 声明', 'Lean declaration'))
    : mod && b
      ? entity(b.label)
      : ic('lean', 16) + `<span>${esc(mod ? n.decl : n.file || tr('Lean 声明', 'Lean declaration'))}</span>`
  const declarationBound = typeof n.decl === 'string' && typeof n.file === 'string'
  const pending = declarationBound
    ? tr('声明已登记，签名暂不可用', 'Declaration registered, signature unavailable')
    : tr('待登记声明', 'Awaiting declaration')
  return `<div class="signature" data-inline data-reader="${esc(b?.id)}"><div class="codeTop">${label}
    <div class="codeTools">${fullCode(s || (!f.historical && declarationBound) ? open : 'disabled', b?.restricted || (f.historical && !f.final && !b))}
      <button class="icon" aria-label="${tr('复制声明', 'Copy declaration')}" title="${tr('复制声明', 'Copy declaration')}" data-action="${which}" data-key="${esc(n.key)}" ${s ? '' : 'disabled'}>${ic('copy', 16)}</button>
    </div></div>
    ${s ? `<pre dir="ltr"><code>${syntax(typeset(s, n.reader))}</code></pre>` : `<div class="pendingLine">${f.active ? pulse() : ic('lean')}${pending}</div>`}</div>`
}

const openDefinitions = new Set()
const readableDef = (b) => b.kind === 'definition' && !!b.code
let nextDefinition = 0
function loadDefinitions() {
  if (!lib) return
  for (const panel of document.querySelectorAll('.signature[data-reader]')) {
    const block = lib.byId.get(panel.dataset.reader)
    const version = libVersion + '/' + block?.status + '/' + (block?.refs.length || 0)
    const incoming = panel.hasAttribute('data-incoming')
    if (!block || (!incoming && !panel.querySelector('pre code')) || panel.loadedFor === version) continue
    if (panel.loadedFor != null) {
      for (const el of panel.querySelectorAll(
        ':scope > .defGroupToggle,:scope > .defGroup,:scope > .defBlock,.foldAll,.notation',
      ))
        el.remove()
    }
    panel.loadedFor = version
    const place = panel.closest('#sheet') ? dialog : page
    renderDefinitions(panel, block, place + (incoming ? '/incoming/' : '/') + block.id)
  }
}

// Link only source identifiers resolved by the index. Preserve whitespace and
// spelling in Lean, including qualified names and projections on the result.
const leanToken =
  /--[^\n]*|\/-[\s\S]*?-\/|"(?:\\.|[^"\\])*"|[\p{L}_][\p{L}\p{N}\p{M}_']*(?:\.[\p{L}_][\p{L}\p{N}\p{M}_']*)*/gu
function linkCode(code, block, library, canExpand) {
  const source = code.textContent,
    names = new Map(),
    found = new Map()
  for (const { id, symbol: token, aliases = [] } of block.refs) {
    const b = lib.byId.get(id)
    if (!b) continue
    // The full declaration also includes indexed dependencies with no
    // unambiguous token (e.g. notation). A Claim only shows its signature.
    if (library && readableDef(b) && canExpand(id)) found.set(id, b)
    for (const key of [token, b.name, ...aliases]) {
      if (key) names.set(key, names.has(key) && names.get(key) !== b ? null : b)
    }
  }
  let html = '',
    at = 0
  for (const match of source.matchAll(leanToken)) {
    let token = match[0]
    if (/^[-/"]/.test(token)) continue
    while (token.includes('.') && !names.has(token)) token = token.slice(0, token.lastIndexOf('.'))
    const b = names.get(token)
    if (!b) continue
    const expandable = readableDef(b) && canExpand(b.id)
    if (!expandable && (!library || b.kind === 'definition')) continue
    const action = expandable
      ? `data-definition="${esc(b.id)}" title="${tr('在下方查看', 'View below')} ${esc(b.name)}"`
      : `data-block="${esc(b.id)}" title="${tr('在 Lean 库中查看', 'View in Lean library')} ${esc(b.name)}"`
    html += syntax(source.slice(at, match.index))
    html += `<button class="refToken" data-kind="${b.kind}" ${action}>${esc(token)}</button>`
    at = match.index + token.length
    if (expandable) found.set(b.id, b)
  }
  code.innerHTML = html + syntax(source.slice(at))
  return [...found.values()]
}

// Definitions always expand locally. The library also links theorem references.
function renderDefinitions(panel, root, scope) {
  const library = !!panel.closest('#sheet.block,#sheet.proof')
  const toolbar = panel.querySelector('.codeTop')
  const scroller = panel.closest('#sheetBody,#stage')
  const reset = document.createElement('button')
  reset.className = 'foldAll'
  reset.textContent = tr('全部收起', 'Collapse all')
  reset.onclick = () => {
    for (const key of openDefinitions) if (key.startsWith(scope + '/')) openDefinitions.delete(key)
    panel.querySelectorAll('.defBody,.defGroup').forEach((body) => (body.hidden = true))
    panel.querySelectorAll('[aria-expanded]').forEach((b) => b.setAttribute('aria-expanded', 'false'))
    panel.querySelector('.defGroupToggle,.defHead')?.focus({ preventScroll: true })
    const delta = panel.getBoundingClientRect().top - scroller.getBoundingClientRect().top
    if (delta < 0) scroller.scrollTop += delta - 18
  }
  toolbar?.querySelector('.codeTools').prepend(reset)
  function reveal(first, last) {
    const view = scroller.getBoundingClientRect(),
      start = view.top + (toolbar?.offsetHeight || 0) + 10
    const top = first.getBoundingClientRect().top,
      bottom = last.getBoundingClientRect().bottom
    if (top < start) scroller.scrollTop += top - start
    else if (bottom > view.bottom) scroller.scrollTop += Math.min(top - start, bottom - view.bottom + 12)
  }
  function disclosure(button, body, key, build, alias) {
    const controls = alias ? [button, alias] : [button]
    for (const control of controls) control.setAttribute('aria-controls', body.id)
    function display(open) {
      for (const control of controls) control.setAttribute('aria-expanded', String(open))
      body.hidden = !open
      if (open && build && !body.childElementCount) build()
    }
    display(openDefinitions.has(key))
    function setOpen(open) {
      if (page === 'goals' && !dialog && f.active && !override && through == null) {
        override = page
        updateURL()
      }
      if (open) openDefinitions.add(key)
      else openDefinitions.delete(key)
      display(open)
    }
    for (const control of controls)
      control.onclick = (e) => {
        setOpen(body.hidden)
        if (!e.detail) reveal(button, body.hidden ? button : body.querySelector(':scope > pre') || body)
      }
    return setOpen
  }
  function level(box, block, path, notation) {
    const pre = box.querySelector(':scope > pre')
    const local = pre ? (block.notation || []).filter((line) => !notation.includes(line)) : []
    if (local.length && !pre.hasAttribute('data-file'))
      pre.insertAdjacentHTML('afterbegin', `<span class="notation">${esc(local.join('\n'))}</span>`)
    const canExpand = (id) => path.length < 32 && !path.includes(id) && id !== root.id
    const entries = pre
      ? linkCode(pre.querySelector('code'), block, library, canExpand)
      : (lib.incoming.get(block.id) || []).filter(readableDef)
    if (!entries.length) return
    let list = box,
      expandGroup
    if (entries.length > 1) {
      const toggle = document.createElement('button')
      list = document.createElement('div')
      list.className = 'defGroup'
      list.id = 'definitions-' + ++nextDefinition
      toggle.className = 'defGroupToggle'
      toggle.style.setProperty('--depth', path.length)
      toggle.innerHTML = `${ic('layers', 16)}${tr('相关定义', 'Related definitions')} <small>${entries.length} ${tr('项', 'items')}</small>${ic('down', 15)}`
      box.append(toggle, list)
      expandGroup = disclosure(toggle, list, scope + '/' + [...path, '@group'].join('/'))
    }
    for (const b of entries) {
      const branch = [...path, b.id],
        key = scope + '/' + branch.join('/')
      // Let the row width decide when to elide the name, not the compact tree label.
      const full = b.label.fullLabel || b.label.label
      const label = full.endsWith('…') ? b.name.split('.').at(-1) : full
      const title = label === b.name ? label : label + '\n' + b.name
      const row = document.createElement('div')
      row.className = 'defBlock'
      row.style.setProperty('--depth', path.length)
      row.innerHTML = `<div class="defLine">
        <button class="defHead" title="${tr('展开或收起定义', 'Toggle definitions')}" aria-label="${tr('展开或收起', 'Toggle')} ${esc(label)}">${ic('next', 15)}</button>
        <button class="ref" title="${esc(title)}">${entity({ ...b.label, label, description: title })}</button><small>${esc(b.file)}:${b.line}</small>
        <div class="codeTools">${fullCode(`data-block="${esc(b.id)}"`, b.restricted)}
          <button class="icon copyDef" title="${tr('复制定义', 'Copy definition')}" aria-label="${tr('复制', 'Copy')} ${esc(b.name)} ${tr('的定义', 'definition')}">${ic('copy', 15)}</button>
        </div></div><div class="defBody" id="definition-${++nextDefinition}" hidden></div>`
      list.append(row)
      const body = row.querySelector('.defBody')
      row.querySelector('.copyDef').onclick = () => copy(b.code)
      const head = row.querySelector('.defHead')
      const expand = disclosure(
        head,
        body,
        key,
        () => {
          const next = lib.byId.get(b.id) || b
          body.innerHTML = `<pre dir="ltr"><code>${syntax(next.code)}</code></pre>`
          level(body, next, branch, [...notation, ...local])
        },
        row.querySelector('.ref'),
      )
      // Bind only this level, so a repeated name cannot open an unrelated branch.
      if (pre)
        for (const token of pre.querySelectorAll(`[data-definition="${CSS.escape(b.id)}"]`)) {
          token.setAttribute('aria-controls', body.id)
          token.onclick = () => {
            expandGroup?.(true)
            expand(true)
            head.focus({ preventScroll: true })
            reveal(head, body.querySelector(':scope > pre'))
          }
        }
    }
  }
  level(panel, root, [], [])
}

function cue(role, text, busy = false) {
  if (!text) return ''
  const task = collaboration().tasks.findLast((t) => (isManager(role) ? isManager(t.role) : t.role === role))
  return `<button class="cue" ${task ? `data-focus-task="${task.id}"` : 'data-action="journal"'}>${entity(entities.actor(role, role, task?.level))}${busy ? pulse() : ''}<span class="message">${esc(text)}</span>${ic('next', 15)}</button>`
}
function budgetPause() {
  if (!budgetStop(f.state, f.detail)) return
  return {
    title: tr('预算暂停', 'Budget pause'),
    detail: budgetMessage(f.detail, true),
  }
}
function interruption() {
  if (f.refutationDelivery || f.review) return ''
  const issue = quotaIssue(f.state, f.detail)
  if (issue)
    return `<button class="attention" data-action="journal">${ic('gauge')}<strong>${tr('额度读取失败', 'Could not read quota')}</strong><span>${esc(issue)}</span>${ic('next', 15)}</button>`
  const pause = budgetPause()
  if (pause) {
    return `<button class="attention" data-action="journal">${ic('gauge')}<strong>${pause.title}</strong><span>${esc(pause.detail)}</span>${pause.resume ? tr('继续', 'Resume') : ''}${ic('next', 15)}</button>`
  }
  const msg = {
    waiting: f.question || f.detail,
    pausing:
      f.request === 'drain'
        ? tr('等待任务交接', 'Waiting for task handoff')
        : tr('保存进度中', 'Saving progress'),
    paused: f.detail,
    failed: f.failure?.text,
    blocked: f.detail || f.tasks.find((t) => t.reason)?.reason,
    interrupted: f.failure?.text,
  }[f.state]
  if (
    f.ready ||
    !['waiting', 'pausing', 'stopping', 'stopped', 'paused', 'failed', 'blocked', 'interrupted'].includes(
      f.state,
    )
  )
    return ''
  return `<button class="attention ${f.state === 'failed' ? 'bad' : ''}" data-action="journal">${ic(f.state === 'paused' ? 'pause' : 'info')}
    <strong>${stateName[f.state]}</strong>${msg ? `<span>${esc(localText(msg))}</span>` : ''}${ic('next', 15)}</button>`
}
function environments() {
  const items = run.environments || []
  const label = `<span class="fieldName">${ic('layers', 17)}${tr('环境', 'Environment')}</span>`
  if (!items.length) {
    const pending =
      run.preset?.name ||
      (run.system_env === 'mathlib'
        ? 'Mathlib'
        : run.system_env === 'basic'
          ? tr('基础 Lean', 'Basic Lean')
          : tr('项目环境', 'Project environment'))
    return `<div class="fieldLine">${label}${run.events[0]?.kind === 'setup' ? esc(pending) : tr('未记录', 'Not recorded')}</div>`
  }
  const name = run.preset
    ? run.preset.name + ' v' + run.preset.version
    : items.length === 1
      ? items[0].name
      : items.length + tr(' 个工作区', ' workspaces')
  const lean = (v) => (v ? 'Lean ' + esc(v) : tr('Lean 版本未记录', 'Lean version unknown'))
  const same = items.every((w) => w.version === items[0].version)
  return `<details class="environment" data-reading="${esc(run.id)}">
    <summary class="fieldLine">${label}<span class="fieldValue"><b>${esc(name)}</b>
      ${same ? `<span>${lean(items[0].version)}</span>` : ''}</span>${ic('down', 16)}</summary>
    <div class="envList">${items
      .map(
        (w) => `<div>
      <b>${w.package ? tr('Lake 工程', 'Lake Project') : tr('工作区', 'Workspace')}　${esc(w.package || w.name)}</b>
      ${items.length > 1 && w.package && w.package !== w.name ? `<span>${tr('工作区', 'Workspace')} ${esc(w.name)}</span>` : ''}
      ${same ? '' : `<span>${lean(w.version)}</span>`}
      <p>${!w.dependencies ? tr('未记录依赖清单', 'No dependency manifest recorded') : w.dependencies.length ? tr('依赖　', 'Dependencies ') + esc(w.dependencies.join(tr('、', ', '))) : tr('无额外依赖', 'No extra dependencies')}</p>
    </div>`,
      )
      .join('')}</div>
  </details>`
}
function material(file, line = 0, label = file, end = 0) {
  let pageCount = ''
  const pages = run.input?.pages?.[file]
  if (file && /\.pdf\.txt$/i.test(file)) {
    label = label.replace(file, () => file.slice(0, -4))
    if (!line && pages) pageCount = pages + tr(' 页', pages === 1 ? ' page' : ' pages')
  }
  return pageCount ? metaLine([label, pageCount]) : esc(label)
}
let rawRequest = '',
  rawGoal = ''
const renderText = chatMarkdown(new Map(), {}, esc)
function requestBody(text) {
  return '<div class="chatBody requestPreview" tabindex="0">' + renderText(text) + '</div>'
}
function source() {
  const source = run.input || {},
    file = source.file,
    isTex = file?.endsWith('.tex')
  const text = source.text || clean(run.statement) || run.goal
  const renderable = hasMath(text) || (run.revision > 1 && text.includes('[[claim:')),
    preview = renderable && rawRequest !== run.id
  const summary =
    source.kind === 'case'
      ? tr('预设案例', 'Preset example')
      : source.kind === 'plan'
        ? tr('已有计划', 'Existing plan')
        : source.kind === 'paper' &&
            (!source.files?.length || source.files.some((name) => /\.tex$/i.test(name)))
          ? tr('论文委托', 'Paper')
          : tr('用户委托', 'User request')
  const place = source.source?.replace(file, '').trim()
  const uploads = source.files?.length ? source.files : null
  return `<article class="paper intro" data-request="${esc(run.id)}">
    <div class="requestFrame" data-commission-target>
      <div class="requestHead">
        ${mark('request')}<label class="label" for="requestText">${summary}</label>
        ${f.state === 'preparing' ? '' : tr('<span>只读</span>', '<span>Read only</span>')}${renderable ? button('toggleRequest', preview ? 'lean' : 'eye', preview ? tr('查看委托原文', 'Show original request') : tr('预览公式', 'Preview formulas')) : ''}${button('copyRequest', 'copy', tr('复制委托原文', 'Copy original request'))}
      </div>
      ${preview ? requestBody(text) : ''}<textarea id="requestText" ${preview ? 'hidden' : ''} readonly spellcheck="false" dir="auto">\n${esc(run.intro.problem || text)}</textarea>
      <div class="requestMeta">
        ${
          uploads
            ? `<div class="fieldLine"><span class="fieldName">${ic('file', 17)}${tr('文件', 'File')}</span>
          <div class="fieldValue">${uploads.map((name) => `<b>${material(name)}</b>`).join('')}</div></div>`
            : file
              ? `<div class="fieldLine"><span class="fieldName">${ic('file', 17)}${source.kind === 'case' && isTex ? tr('原文', 'Original') : tr('文件', 'File')}</span>
          <div class="fieldValue"><b>${material(file)}</b>${place && place !== '用户问题' ? `<span>${esc(place)}</span>` : ''}</div></div>`
              : ''
        }
        ${environments()}
      </div>
    </div>
    <div class="localCue" id="requestCue"></div></article>`
}
const setupLabels = {
  files: tr('准备工程文件', 'Preparing project files'),
  environment: tr('检查环境配置', 'Checking configuration'),
  host_wait: tr('等待本机资源', 'Waiting for Mac resources'),
  claim: tr('核对已有环境', 'Checking existing environment'),
  copy: tr('复制依赖', 'Copying dependencies'),
  import: tr('检查 Lean 导入', 'Check Lean Import'),
  ready: tr('环境就绪', 'Environment ready'),
  seal: tr('校验环境文件', 'Checking environment files'),
  save: tr('保存委托', 'Saving task'),
  references: tr('整理文献', 'Indexing documents'),
  project: tr('写入工程文件', 'Writing project files'),
}

function setupProgress(compact = false) {
  const first = f.events[0]
  if (first?.kind !== 'setup') return ''
  const events = f.events.filter((e) => e.kind === 'setup')
  const end = f.events.find((e) => e.kind === 'prepared' || e.kind === 'state' || e.kind === 'control')
  const active = !end && f.state === 'preparing',
    last = end || f.events.at(-1)
  const elapsedMs = Math.max(0, Date.parse(last.time) - Date.parse(first.time))
  const timer = taskTime({
    id: 'setup',
    start: first.id,
    end: last.id,
    active,
    timing: active,
    elapsedMs,
    events,
  })
  const label = (e) => setupLabels[e.data.task] || tr('准备工程', 'Set up project')
  const stage = events.at(-1)
  if (compact) {
    const text = ['environment', 'claim', 'copy', 'import'].includes(stage.data.task)
      ? tr('准备环境中', 'Preparing environment')
      : label(stage)
    return `<button class="cue setupCue" data-action="journal">${pulse()}<span>${text}</span>${timer}${ic('next', 15)}</button>`
  }
  const ok = end?.kind === 'prepared'
  const title = active
    ? tr('准备工程', 'Set up project')
    : ok
      ? tr('工程就绪', 'Project ready')
      : f.state === 'stopped'
        ? tr('已取消准备', 'Setup cancelled')
        : tr('准备失败', 'Setup failed')
  const rows = events
    .map((e, i) => {
      const next = events[i + 1] || end
      const span = next && e.data.task !== 'ready' ? duration(Date.parse(next.time) - Date.parse(e.time)) : ''
      return `<li>${next ? ic(i === events.length - 1 && !ok ? 'alert' : 'tick', 14) : pulse()}${label(e)}<time>${esc(span)}</time></li>`
    })
    .join('')
  const key = active ? 'setupActive' : 'setupDone'
  return `<details class="setupLog" data-fold="${key}" ${(folds.get(key) ?? active) ? 'open' : ''}><summary>${active ? pulse() : ic(ok ? 'tick' : 'alert', 16)}
    <strong>${title}</strong>${timer}${ic('down', 14)}</summary><ol>${rows}</ol></details>`
}
function requestCue() {
  if (f.state === 'preparing') return setupProgress(true)
  if (f.state === 'setup_failed')
    return `<div class="setupIssue">${ic('alert', 16)}<span>${esc(f.failure?.text || tr('工程准备失败', 'Project setup failed'))}</span></div>`
  if (f.pages.includes('goals'))
    return `<button class="primary" data-page="goals">${tr('查看形式化目标', 'View formal goals')} ${ic('arrow')}</button>`
  if (f.active)
    return cue(
      run.owner === 'llm' ? 'owner' : 'manager',
      run.owner === 'llm' ? tr('理解委托', 'Read request') : tr('读取目标', 'Reading goals'),
      true,
    )
  return f.state === 'prepared' ? tag(tr('已收到委托', 'Request received'), 'tick') : ''
}
function current() {
  const issue =
    page === 'result' &&
    f.targets.find((key) => ['refuted', 'blocked', 'failed'].includes(f.nodes.get(key)?.status))
  return f.nodes.get(target) || f.nodes.get(issue) || f.nodes.get(f.targets[0])
}
function goalState(n, full = false) {
  const label = nodeStatus(n)
  const [tone, icon] =
    n.status === 'accepted'
      ? ['done', 'tick']
      : n.status === 'refuted'
        ? ['refuted', verdictIcon.refuted]
        : ['blocked', 'invalidated', 'failed', 'rejected'].includes(n.status) || n.issues.length
          ? ['issue', 'alert']
          : n.verdict === 'conditional'
            ? ['held', 'dependencies']
            : n.active
              ? ['live', '']
              : ['idle', 'clock']
  return `<span class="goalState" data-tone="${tone}" title="${esc(label)}" aria-label="${esc(label)}">
    ${icon ? ic(icon, 15) : '<i class="spinner"></i>'}${full ? esc(label) : ''}</span>`
}
function goalProgress(n) {
  const index = n.children.length && !n.archived ? (explorer?.indexFor(f) ?? proofIndex(f)) : null
  const evidence = index && planEvidence(run, f, [n.key])
  const ids = index?.premises(n.key) ?? [],
    done = ids.filter((k) => f.nodes.get(k).status === 'accepted').length
  const counts = `${tr('直接依赖', 'Direct dependencies')} ${claimCountLabel(f)} ${done} ${tr('其余', 'Other')} ${ids.length - done}`
  const leaves = index?.trace(n.key).leaves ?? []
  const first = f.nodes.get(
    leaves.find((k) => ['blocked', 'refuted', 'failed'].includes(f.nodes.get(k).status)) ?? leaves[0],
  )
  return `<div class="goalProgress">
    <button data-node="${esc(n.key)}" title="${tr('查看目标详情', 'View goal details')}">${goalState(n, true)}</button>
    ${ids.length ? `<button data-node="${esc(n.key)}" title="${counts}" aria-label="${counts}">${tr('直接依赖', 'Depends')} ${done}/${ids.length}</button>` : ''}
    ${leaves.length ? `<button data-node="${esc(n.key)}" data-gaps title="${tr('所有未证明叶子依赖', 'Unproved leaves')}">${n.verdict === 'conditional' ? tr('前提待补', 'Awaiting premises') : tr('依赖缺口', 'Gaps')} ${leaves.length}${ic('next', 13)}</button>` : ''}
    ${
      first
        ? `<button class="goalGap" data-node="${esc(first.key)}" title="${esc(first.statement)}">
      ${goalState(first)}${entity(entities.claim(first.key))}${ic('next', 13)}</button>`
        : ''
    }
    ${evidence && (evidence.total !== ids.length || evidence.conditional || evidence.definitions) ? `<span class="proofUpdate">${metaLine(dependencyFields(evidence))}</span>` : ''}
  </div>`
}
function switcher() {
  if (f.targets.length < 2) return ''
  const selected = current()?.key
  return `<div class="targets" role="group" aria-label="${tr('切换委托目标', 'Switch requested goal')}">${f.targets
    .map((key) => {
      const n = f.nodes.get(key),
        item = entities.claim(key)
      const label = item.fullLabel.length <= 24 ? item.fullLabel : item.label
      return `<button class="${key === selected ? 'current' : ''}" data-target="${esc(key)}" title="${esc(nodeStatus(n) + ' ' + n.statement)}" aria-pressed="${key === selected}">${entity({ ...item, label })}${goalState(n)}</button>`
    })
    .join('')}</div>`
}
const sourceLocation = /^(.*?)\s*第\s*([\d\s\-,–—、，]+)\s*行(.*)$/
function origin(n) {
  return run.input?.kind === 'paper' && run.input.file
    ? n.source?.replace(/^paper\.tex/, () => run.input.file)
    : n.source
}
function sourceLink(n) {
  const source = origin(n)
  if (!source) return ''
  if (isEnglish() && /^论文第/.test(source))
    return esc(source.replace(/^论文第/, 'Paper, lines').replace(/ 行$/, ''))
  if (source === '用户问题')
    return tr(
      '<button class="pmSource" data-page="source">提交委托</button>',
      '<button class="pmSource" data-page="source">Submit request</button>',
    )
  const lines = source.match(sourceLocation)
  if (!lines) return material(source)
  const ranges = run.input?.ranges || []
  if (!ranges.length || !/^paper\.tex$/i.test(lines[1])) {
    const [start, end = start] = lines[2]
      .split(/[、,，]/)[0]
      .split(/[–—-]/)
      .map(Number)
    const file = lines[1] || (run.input?.files?.length === 1 ? run.input.files[0] : run.input?.file)
    return material(file, start, source, end)
  }
  const links = []
  for (const part of lines[2].split(/[、,，]/)) {
    const [a, b = a] = part.split(/[–—-]/).map(Number)
    for (const r of ranges) {
      const start = Math.max(r.start, a),
        end = Math.min(r.end, b)
      if (start > end) continue
      const first = start - r.start + 1
      links.push(
        material(
          r.name,
          first,
          `${r.name} ${tr('第', 'Line ')} ${first}${end > start ? '–' + (end - r.start + 1) : ''} ${tr('行', '')}`,
          end - r.start + 1,
        ),
      )
    }
  }
  return links.length ? links.join(tr('、', ', ')) + esc(lines[3]) : esc(source)
}
function statementBody(text) {
  // Keep unmarked legacy statements literal: e.g. * and _ in products
  // and Lean names must not become emphasis.
  if (hasMath(text) || /\*\*|^```|`[^`\n]+`|^[-#] /m.test(text)) return renderText(text)
  return '<p>' + prose(goalMath(text)) + '</p>'
}
function goals() {
  const n = current()
  if (!n)
    return `<article class="paper">${f.active ? cue('manager', tr('整理目标', 'Defining goals'), true) : empty(tr('暂无形式化目标', 'No formal goals yet'))}</article>`
  const raw = rawGoal === run.id + '/' + n.key
  const assumptions = f.scope?.assumptions
  const declarationBound = typeof n.decl === 'string' && typeof n.file === 'string'
  return `<article class="paper goalView">
    <div class="goalHead">
      <div class="eyebrow">${ic('target')}<b>${tr('形式化目标', 'Formal goal')}</b>
        ${button('toggleGoal', raw ? 'eye' : 'lean', raw ? tr('预览目标', 'Preview goal') : tr('查看目标原文', 'View original goal'))}</div>
      ${
        assumptions
          ? `<details class="pmStatement" data-reading="${esc(run.id + '/assumptions')}">
        <summary>${ic('shield', 16)}${tr('项目假设', 'Project assumptions')}${ic('down', 15)}</summary>
        <div class="chatBody" tabindex="0">${statementBody(assumptions)}</div></details>`
          : ''
      }
    </div>
    ${f.targets.length < 2 ? reference(n, true) : switcher()}
    ${goalProgress(n)}
    <div class="statement chatBody" data-quote-claim="${esc(n.key)}">${raw ? `<p class="goalRaw">${esc(n.originalStatement)}</p>` : statementBody(n.statement)}</div>
    ${signature(n, n.header)}
    <div class="goalFoot">
    ${origin(n) ? `<div class="pmOrigin">${ic('book', 16)}${sourceLink(n)}</div>` : ''}
    ${n.modules.length ? `<button class="subtle" data-node="${esc(n.key)}">${ic('file')}${n.modules.length} ${tr('个辅助声明', 'helper declarations')} ${ic('next', 14)}</button>` : ''}
    <div class="localCue">${
      f.pages.includes('tree')
        ? `<button class="primary" data-page="tree">${tr('查看证明', 'View proof')} ${ic('tree')}</button>`
        : f.active
          ? cue(
              f.actor || (!n.header && !declarationBound ? 'manager' : 'owner'),
              !n.header
                ? declarationBound
                  ? tr('声明已登记，签名暂不可用', 'Declaration registered, signature unavailable')
                  : tr('准备声明', 'Preparing declaration')
                : run.fixed?.includes(n.key)
                  ? tr('沿用已有声明', 'Existing declaration')
                  : tr('声明已登记', 'Declaration registered'),
              !!f.actor,
            )
          : ''
    }</div></div></article>`
}
// Preserve the header and list on a target change. A new receipt still
// replaces the whole view. Never replay the entrance on a timer tick.
function refreshResult(content) {
  const body = stage.querySelector('.pmResult > .resultBody')
  if (!body) return false
  const template = document.createElement('template')
  template.innerHTML = content
  const incoming = template.content.querySelector('.resultBody')
  if (!incoming) return false
  const top = body.previousElementSibling,
    next = incoming.previousElementSibling
  const selected = next.querySelector('[data-target].current')?.dataset.target
  for (const b of top.querySelectorAll('[data-target]')) {
    const on = b.dataset.target === selected
    b.classList.toggle('current', on)
    b.setAttribute('aria-pressed', String(on))
  }
  const time = top.querySelector('time'),
    newTime = next.querySelector('time')
  if (time && newTime) time.lastChild.textContent = newTime.lastChild.textContent
  if (!top.isEqualNode(next)) return false
  if (body.dataset.goal !== incoming.dataset.goal) body.replaceWith(incoming)
  else if (!body.isEqualNode(incoming)) {
    const y = body.scrollTop
    body.replaceWith(incoming)
    incoming.scrollTop = y
    incoming.style.animation = 'none'
  }
  stage._html = content
  return true
}
const projectStates = {
  preparing: ['activity', 'live'],
  setup_failed: ['alert', 'error'],
  prepared: ['clock', 'quiet'],
  starting: ['play', 'live'],
  running: ['activity', 'live', tr('运行中', 'Running')],
  pausing: ['pause', 'hold', tr('暂停中', 'Pausing')],
  paused: ['pause', 'hold'],
  waiting: ['chat', 'hold', tr('待决定', 'Needs input')],
  stopping: ['stop', 'hold', tr('停止中', 'Stopping')],
  stopped: ['stop', 'quiet'],
  completed: ['clock', 'quiet', tr('待核对', 'Checking')],
  proved: ['tick', 'done', targetLabels.proved],
  mixed: ['alert', 'hold', targetLabels.mixed],
  refuted: [verdictIcon.refuted, 'refuted', targetLabels.refuted],
  review: ['alert', 'hold', tr('待复核', 'Needs review')],
  blocked: ['alert', 'hold', targetLabels.blocked],
  failed: ['alert', 'error', tr('失败', 'Failed')],
  interrupted: ['alert', 'error', tr('已中断', 'Interrupted')],
}
function result() {
  if (f.final && !f.integrity) return overview(run, ic, esc, time, runElapsed(f))
  const n = current(),
    total = f.targets.length
  if (f.integrity)
    return `<article class="paper outcome">
    ${mark('warn')}
    <h1>${f.integrity === 'missing' ? tr('交付记录待重建', 'Rebuild delivery record') : tr('当前工程需要复核', 'Project requires review')}</h1>
    <p class="warning">${f.integrity === 'missing' ? tr('缺少交付报告', 'Missing delivery report') : tr('工程与验收记录不一致', 'Project and verification record differ')}</p>
    <div class="actions"><button class="primary" data-action="journal">${tr('查看运行日志', 'Open run log')} ${ic('next', 15)}</button></div>
  </article>`
  const budgetPaused = !f.refutationDelivery && !f.review && budgetPause()
  const reuseError = !f.historical && run.delivery?.reuse_error
  const outcome = currentOutcome(f)
  const message = budgetPaused
    ? budgetPaused.title
    : outcome?.title ||
      (f.historical
        ? tr('历史记录', 'History') + ' ' + stateName[f.state]
        : f.refutationReview
          ? tr('证伪交付待复核', 'Refutation delivery needs review')
          : f.final || f.referenceScope === 'refresh'
            ? tr('交付结果待核对', 'Delivery needs review')
            : f.question
              ? tr('等待决定', 'Needs input')
              : f.state === 'paused'
                ? tr('已暂停', 'Paused')
                : f.receipt?.counts.pending
                  ? tr('目标待判定', 'Targets pending')
                  : f.refuted
                    ? tr('目标待复核', 'Targets need review')
                    : f.state === 'blocked' && !f.receipt
                      ? tr('目标受阻', 'Target blocked')
                      : tr('待整体验收', 'Pending final review'))
  const done = f.final
  const blocked =
    !budgetPaused &&
    !done &&
    (!f.refuted || outcome?.blocked) &&
    !f.refutationReview &&
    (n?.reason ? n : !n && f.tasks.find((t) => !t.archived && t.status === 'blocked' && t.reason))
  const metrics =
    outcome && total > 1
      ? [
          ['total', tr('已判定', 'Resolved'), `${outcome.proved + outcome.refuted}/${total}`],
          ['proved', tr('已证明', 'Proved'), outcome.proved],
          outcome.blocked
            ? ['blocked', tr('受阻中', 'Blocked'), outcome.blocked]
            : ['refuted', tr('已证伪', 'Refuted'), outcome.refuted],
          ['pending', tr('待定', 'Pending'), outcome.pending],
        ]
          .filter(([, , v]) => v)
          .map(([tone, label, num]) => `<div data-tone="${tone}"><dt>${label}</dt><dd>${num}</dd></div>`)
          .join('')
      : ''
  const outline = n ? proofOutline(n, true) : ''
  const [glyph, tone] = projectStates[outcome?.kind || 'review']
  return `<article class="paper outcome pmResult">
    <div class="resultTop">
      <div class="resultHeading"><h1><span class="projectState" data-tone="${tone}">${ic(glyph, 22)}</span>${esc(message)}</h1>
        ${runElapsed(f) === '--:--:--' ? '' : `<time title="${tr('运行时长', 'Runtime')}">${ic('clock', 14)}${runElapsed(f)}</time>`}</div>
      ${metrics ? `<dl class="deliveryCounts">${metrics}</dl>` : ''}
      ${total === 1 && n ? `<div class="finding">${reference(n, true)}</div>` : switcher()}
    </div>
    <div class="resultBody" tabindex="0" role="region" aria-label="${tr('目标详情', 'Target details')}" data-goal="${esc(n?.key || '')}">
    <div class="pmLinks">
      <button data-action="report">${ic('shield', 16)}${tr('核验详情', 'Verification')}</button>
      ${n ? `<button data-node="${esc(n.key)}">${ic('lean', 16)}${tr('命题详情', 'Claim details')}</button>` : ''}
      ${f.pages.includes('tree') ? `<button data-page="tree">${ic('tree', 16)}${tr('证明图', 'Proof graph')}</button>` : ''}
    </div>
    ${
      blocked
        ? `<button class="pmBlocker" data-node="${esc(blocked.key)}">
      <b>${ic('alert', 15)}${esc(entities.claim(blocked.key).id)} ${tr('受阻中', 'Blocked')}</b>
      <span>${mathText(mathSummary(blockerSummary(messageText(localText(blocked.reason))), 85), esc, true)}</span>${ic('next', 16)}</button>`
        : !done &&
            (!outcome || outcome.blocked) &&
            !f.failure &&
            !f.refutationReview &&
            f.detail &&
            !(run.delivery?.example_summary && f.note && f.refuted)
          ? `<p class="${f.refuted ? 'resultDetail' : 'warning'}">${esc(budgetPaused?.detail || localText(f.detail))}</p>`
          : ''
    }
    ${reuseError && !(blocked?.reason || f.detail || '').includes(reuseError) ? `<p class="warning">${esc(reuseError)}</p>` : ''}
    ${run.delivery?.example_summary && f.note ? `<p class="exampleNote">${esc(f.note)}</p>` : ''}
    ${n && total > 1 ? `<div class="resultSubject">${entity(entities.claim(n.key))}${goalState(n, true)}</div>` : ''}
    ${outline || (n?.statement && total > 1 ? `<div class="resultStatement">${statementBody(n.statement)}</div>` : '')}
    </div>
  </article>`
}

const explorer = installExplorer({
  stage,
  ic,
  esc,
  entity,
  nodeStatus,
  activeClaims,
  activityGlyph,
  drawMap,
  initial: params,
  writeURL: updateURL,
  mapCamera,
  detailKey: () => (dialog === 'node' ? keyInSheet : ''),
  showClaims: () => openSheet('claims', '', { link: true }),
  show: (key, opts) => (key ? openSheet('node', key, opts) : closeSheet()),
})
let diagram = null
function mapCamera() {
  return { density, manual, zoom, panX, panY }
}
function edge(a, b) {
  const p = diagram.coords.get(a),
    q = diagram.coords.get(b)
  if (diagram.dots && p && q) {
    const x = p.x + p.w / 2,
      y = p.y + p.h / 2,
      z = q.x + q.w / 2,
      t = q.y + q.h / 2
    const mid = (y + t) / 2
    return `M${x} ${y}C${x} ${mid} ${z} ${mid} ${z} ${t}`
  }
  if (!p || !q) return ''
  const x = p.x + p.w / 2,
    y = p.y + p.h,
    z = q.x + q.w / 2
  const top = q.y
  let d = `M${x} ${y} C${x} ${(y + top) / 2 + 8} ${z} ${(y + top) / 2 - 8} ${z} ${top}`
  if (diagram.fork) {
    const trunk = q.x - diagram.fork,
      dir = Math.sign(trunk - x),
      bend = y + (diagram.shallow ? 12 : 21)
    const r = diagram.compact ? 5 : 9,
      end = top + q.h / 2
    d = `M${x} ${y} V${bend - r} Q${x} ${bend} ${x + r * dir} ${bend} H${trunk - r * dir} Q${trunk} ${bend} ${trunk} ${bend + r} V${end - r} Q${trunk} ${end} ${trunk + r} ${end} H${q.x}`
  } else if (diagram.straight) {
    const margin = diagram.compact ? 6 : 19
    const start = p.x + margin,
      end = q.y + q.h / 2,
      r = Math.max(0, Math.min(12, (q.x - start) / 2))
    d = `M${start} ${y - 12} V${end - r} Q${start} ${end} ${start + r} ${end} H${q.x}`
  }
  return d
}
function updateBranch(b, n, { level, shared }) {
  const root = level === 0,
    ok = n.status === 'accepted',
    hot = n.active
  const held = n.verdict === 'conditional'
  const queued =
    Object.hasOwn(waitingStatus, n.status) ||
    (n.status === 'pending' && !n.issues.length && n.manager?.status === 'waiting')
  const caution =
    !hot &&
    !ok &&
    !queued &&
    !held &&
    (n.status !== 'pending' || n.issues.length || ['blocked', 'abandoned'].includes(n.manager?.status))
  const timed = !['proving', 'planning'].includes(n.status)
  const indicator = ok
    ? ic('tick', 15)
    : hot
      ? timed
        ? ic(phaseIcon(n.status), 15)
        : '<i class="spinner"></i>'
      : held
        ? ic('dependencies', 15)
        : queued
          ? ic('clock', 15)
          : caution
            ? ic('alert', 16)
            : root
              ? ic('target', 16)
              : '<i class="dot"></i>'
  const claim = entities.claim(n.key),
    task = hot && relatedTasks(n.key, n.job ? 'prover' : 'manager').at(-1)
  const state = nodeStatus(n)
  const classes = `branch ${hot ? (timed ? 'hot handling' : 'hot') : ''} ${root ? 'root' : ''} ${ok ? 'ok' : ''} ${held ? 'conditional' : ''} ${caution ? 'caution' : ''}`
  if (b.className !== classes) b.className = classes
  mapAttr(b, 'aria-label', [claim.id, claim.label, state].join(' '))
  const html = `${entity(claim)}
      <span class="marks">${shared ? `<span class="reuse" title="${tr('多处复用', 'Shared')}">${ic('shared', 14)}</span>` : ''}
      ${caution || queued || held ? `<span class="problem">${held && hot ? tr('条件通过', 'Conditional') : state}</span>` : ''}<span class="symbol">${indicator}</span></span>`
  if (html !== b._html) b.innerHTML = b._html = html
  const worker = hot
    ? `<button class="worker" ${task ? `data-prover="${esc(task.verifier || task.id)}"` : 'data-action="journal"'}>
      <small>${held ? statusName[n.status] : state}</small>${timed ? '' : pulse()}${entity(entities.actor(task?.agent || n.job?.agent || (n.job ? 'prover' : 'manager'), task?.role, n.level))}</button>`
    : ''
  if (worker !== b._worker) {
    b.nextElementSibling?.remove()
    if (worker) b.insertAdjacentHTML('afterend', worker)
    b._worker = worker
  }
}
function activeClaims() {
  const items = f.inFlight
  if (!items.length) return ''
  return `<div class="claimStrip" role="group" aria-label="${tr('正在处理的命题', 'Active claims')}">
    ${items
      .map((n) => {
        const label = entities.claim(n.key)
        return `<button data-locate="${esc(n.key)}" aria-label="${esc(label.id + ' ' + label.label + ' ' + nodeStatus(n))}">
        <i></i></button>`
      })
      .join('')}</div><div id="claimPreview" hidden aria-hidden="true"></div>`
}
function previewClaim(el) {
  const tip = $('claimPreview'),
    n = f.nodes.get(el.dataset.locate)
  if (!tip || !n) return
  const who = n.job?.agent || (n.job ? 'prover' : 'manager')
  tip.innerHTML = `${entity(entities.claim(n.key))}<small>${entity(entities.actor(who, n.job ? 'prover' : 'manager', n.level))}
    <span>${esc(nodeStatus(n))}</span></small>`
  tip.hidden = false
  const r = el.getBoundingClientRect(),
    canvas = tip.parentElement.getBoundingClientRect()
  tip.style.top =
    Math.max(
      5,
      Math.min(canvas.height - tip.offsetHeight - 5, r.top - canvas.top + (r.height - tip.offsetHeight) / 2),
    ) + 'px'
}
for (const name of ['pointerover', 'focusin'])
  stage.addEventListener(name, (e) => {
    const el = e.target.closest('[data-locate]')
    if (el) previewClaim(el)
  })
for (const name of ['pointerout', 'focusout'])
  stage.addEventListener(name, (e) => {
    if (e.target.closest('[data-locate]') && $('claimPreview')) $('claimPreview').hidden = true
  })
function locateClaim(key) {
  if (!$('map')) return explorer?.locate(key)
  if (key !== mapKey) explorer.locate(key)
  const p = diagram.coords.get(key),
    map = $('map')
  if (!p || !map) return
  const from = getComputedStyle(map).transform
  manual = true
  zoom = Math.max(zoom, 1)
  panX = (diagram.width / 2 - p.x - p.w / 2) * zoom
  panY = (diagram.height / 2 - p.y - p.h / 2) * zoom
  position()
  const branch = diagram.buttons.get(key)
  branch?.focus({ preventScroll: true })
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  map.animate([{ transform: from }, { transform: map.style.transform }], {
    duration: 320,
    easing: 'cubic-bezier(.18,.74,.26,1)',
  })
  branch?.animate([{ boxShadow: '0 0 0 5px #537aff66' }, { boxShadow: '0 0 0 10px #537aff00' }], {
    duration: 660,
    delay: 180,
  })
}
function graph() {
  if (f.referenceScope === 'refresh' && hoverKey) highlight(null)
  diagram = null
  return explorer?.prepare(run, f, entities, target)
    ? explorer.shell
    : `<div class="pxEmpty">${f.targets.length ? tr('请刷新面板以加载证明图', 'Refresh to load the graph') : tr('正在整理证明目标', 'Preparing proof goals')}</div>`
}
let density = '',
  mapIndex = null,
  mapKey = '',
  mapTip,
  hoverKey = '',
  mapView,
  hintTimer
function mapAttr(el, name, value) {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value)
}
function updatePoint(b, n) {
  const ref = entities.claim(n.key)
  b.classList.toggle('hot', !!n.active)
  mapAttr(b, 'aria-label', ref.id + ' ' + (ref.fullLabel || ref.label) + ' ' + nodeStatus(n))
  const label = diagram.labelled ? ref.id : ''
  if (b.firstChild.textContent !== label) b.firstChild.textContent = label
}
// Keep the mesh and each claim's button alive across live frames. Recreating
// a dimmed node starts its opacity transition from full contrast on every poll.
function arrangeMap(map, box, width, height, stamp, active, viewData, focus) {
  const compact = width <= 640,
    shallow = compact && height < 300
  const cards = { ...layout(viewData.frame, compact, shallow), compact, shallow }
  const view = cardView(cards, width, height)
  const previous = map._diagram
  // A worker appearing or leaving must not flip the density at the 80% boundary.
  const keepDensity =
    previous?.stamp === stamp || (viewData.preview && previous && (previous.dots || cards.coords.size <= 32))
  const dots = density ? density === 'dots' : keepDensity ? !!previous.dots : view.dense
  const mesh = map.firstElementChild,
    trace = mesh.nextElementSibling
  if (!previous || dots !== !!previous.dots || run.id !== previous.run) {
    resetView()
    hoverKey = ''
    map.replaceChildren(mesh, trace)
  }
  diagram = dots ? overviewLayout(cards, width, height) : cards
  diagram.buttons = new Map()
  diagram.reading = previous?.reading || null
  diagram.stamp = stamp
  diagram.active = active
  diagram.filter = viewData.filter
  diagram.preview = viewData.preview
  diagram.usableHeight = height
  diagram.usableWidth = width
  diagram.density = density
  diagram.view =
    dots || density === 'cards'
      ? { scale: 1, x: (width - diagram.width) / 2, y: Math.max(0, (height - diagram.height) / 2) }
      : view
  diagram.via = viewData.via
  diagram.checks = viewData.index.checks
  diagram.run = run.id
  box.dataset.coverage = String(view.coverage)
  map.dataset.display = dots ? 'dots' : 'cards'
  map.classList.toggle('paired', !!diagram.paired)
  map.classList.toggle('shallow', shallow)
  map.classList.toggle('labelled', !!diagram.labelled)
  map.style.width = diagram.width + 'px'
  map.style.height = diagram.height + 'px'
  map.style.setProperty('--point', (diagram.size || 0) + 'px')
  const toggle = $('mapDensity')
  set('mapDensity', ic(dots ? 'entry' : 'layers', 15) + (dots ? tr('卡片', 'Cards') : tr('节点', 'Graph')))
  toggle.title = toggle.ariaLabel = dots ? tr('切换到卡片', 'Show cards') : tr('切换到节点', 'Show graph')
  mapAttr(mesh, 'width', String(diagram.width))
  mapAttr(mesh, 'height', String(diagram.height))
  const plain = [],
    via = [],
    checks = []
  for (const [a, b] of diagram.links)
    (diagram.checks.get(a)?.includes(b) ? checks : diagram.via.get(a)?.has(b) ? via : plain).push(edge(a, b))
  mapAttr(mesh.querySelector('.mapChecks'), 'd', checks.join(''))
  mapAttr(mesh.firstElementChild, 'd', plain.join(''))
  mapAttr(mesh.querySelector('.mapVia'), 'd', via.join(''))
  // While the slider owns the pointer, batch dense points by verdict on
  // the same SVG. Restore all interactive buttons on release or cancellation.
  const batch = viewData.preview && dots && !diagram.labelled && diagram.coords.size > 160
  if (batch || previous?.preview) {
    const points = { accepted: [], conditional: [], refuted: [], pending: [] }
    if (batch)
      for (const [k, p] of diagram.coords) {
        if (k === focus) continue
        const verdict = f.nodes.get(k).verdict
        const bucket = Object.hasOwn(points, verdict) ? points[verdict] : points.pending
        bucket.push(`M${p.x + p.w / 2} ${p.y + p.h / 2}h0`)
      }
    for (const path of mesh.querySelectorAll('.mapPreview path'))
      mapAttr(path, 'd', points[path.dataset.verdict].join(''))
  }
  // Remove discarded neighbours before ordering retained elements. Dropping
  // a single early sibling should not detach the entire rest of a large graph.
  if (previous && previous.dots === diagram.dots) {
    for (const [k, b] of previous.buttons)
      if (!diagram.coords.has(k) || (batch && k !== focus)) (dots ? b : b.parentNode).remove()
  }
  let after = trace
  for (const [key, p] of diagram.coords) {
    if (batch && key !== focus) continue
    let b = previous?.buttons.get(key)
    if (!b?.isConnected) {
      b = document.createElement('button')
      b.dataset.mapKey = key
      if (dots) {
        b.className = 'proofTopoDot'
        b.append(document.createElement('span'))
      } else {
        b.dataset.node = key
        const wrap = document.createElement('div')
        wrap.className = 'branchWrap'
        wrap.append(b)
      }
    }
    const item = dots ? b : b.parentNode
    if (after.nextElementSibling !== item) after.after(item)
    after = item
    const bounds = `left:${p.x}px;top:${p.y}px;width:${p.w}px;height:${p.h}px`
    if (item._bounds !== bounds) item.style.cssText = item._bounds = bounds
    diagram.buttons.set(key, b)
  }
  map._diagram = diagram
}
function drawMap(key, relations, tip, viewData = mapView, camera) {
  if ($('pxBody')?.inert) return
  const box = $('viewport'),
    map = $('map')
  const width = box.clientWidth,
    height = mapHeight(box)
  if (!width || !box.clientHeight || !viewData) return
  const prior = map._diagram
  // During a continuous divider gesture, stretch one existing layer. Lay
  // out the full mesh just once on release, including cancellation/folding.
  if (
    prior?.dots &&
    !prior.labelled &&
    prior.coords.size > 160 &&
    viewData === mapView &&
    $('workspace').hasAttribute('data-sizing')
  ) {
    map.style.scale = `${width / prior.usableWidth} ${height / prior.usableHeight}`
    return
  }
  map.style.scale = ''
  const filtering =
    prior &&
    prior.run === run.id &&
    (prior.filter !== viewData.filter || (prior.preview && !viewData.preview))
  const resized = prior && (width !== prior.usableWidth || height !== prior.usableHeight)
  const before = prior && new DOMMatrix(map.style.transform)
  if (filtering) {
    if (!prior.preview)
      for (const effect of map.getAnimations({ subtree: true }))
        if (effect.id === 'proof-filter') effect.cancel()
  }
  const animate = filtering && !viewData.preview && !matchMedia('(prefers-reduced-motion: reduce)').matches
  if (!prior || prior.run !== run.id) {
    density = ''
    resetView()
  }
  if (filtering || !prior || resized) {
    hoverKey = ''
    clearTimeout(hintTimer)
    $('mapHint').hidden = true
  }
  if (camera) density = camera.density
  mapView = viewData
  // Active cards can change row heights. Dot positions depend on topology only.
  diagram = map._diagram
  const sameFrame = prior && prior.frame === f && prior.entities === entities
  const reuse =
    sameFrame &&
    mapIndex === relations &&
    !resized &&
    prior.density === density &&
    prior.filter === viewData.filter &&
    prior.preview === viewData.preview
  let changed = false
  if (!reuse) {
    const stamp = JSON.stringify([
      run.id,
      width,
      height,
      density,
      viewData.filter,
      viewData.preview,
      [...relations.children],
      [...relations.checks],
      [...viewData.via].map(([k, v]) => [k, ...v]),
    ])
    const active = JSON.stringify(f.inFlight.map((n) => n.key))
    changed =
      prior?.stamp !== stamp ||
      (!prior.dots && prior.active !== active) ||
      (viewData.preview && prior.frame !== f)
    if (changed) arrangeMap(map, box, width, height, stamp, active, viewData, key)
  }
  const focusChanged = mapKey !== key || diagram.inspected !== viewData.inspected
  diagram.inspected = viewData.inspected
  mapIndex = relations
  mapKey = key
  mapTip = tip
  const renderNode = diagram.dots ? updatePoint : updateBranch
  const stableDots = sameFrame && diagram.dots && prior.dots && prior.labelled === diagram.labelled
  if (!reuse)
    for (const [k, b] of diagram.buttons) {
      if (stableDots && prior.buttons.get(k) === b) continue
      const n = f.nodes.get(k)
      mapAttr(b, 'data-verdict', n.verdict)
      renderNode(b, n, diagram.coords.get(k))
    }
  // Auto-fit is relative to the usable viewport, never to the old screen
  // coordinates of a clicked point. Preserve deliberate zoom on resize.
  const reading = dialog === 'node' && diagram.coords.has(keyInSheet) ? keyInSheet : diagram.inspected || key
  const point = diagram.coords.get(reading),
    anchor = prior?.coords.get(reading)
  // Reversing the pane resize alone loses pan at clamped screen edges.
  // Restore the original framing unless the user moved or filtered the map.
  const full = map.fullView
  if (filtering || camera || rail.hidden || prior?.density !== density) map.fullView = null
  const returning =
    rail.hidden &&
    !filtering &&
    !camera &&
    full?.width === width &&
    full.height === height &&
    full.run === run.id
  if (returning) ({ manual, zoom, panX, panY } = full.camera)
  else if (camera) ({ manual, zoom, panX, panY } = camera)
  else if (filtering || (resized && zoom === base)) resetView()
  else if (manual && changed && prior?.dots === diagram.dots) {
    const adjust = (pan, axis, size, extent, oldView, view) => {
      if (!anchor || !point) return (pan * view) / oldView
      const offset = (p, layout) => (p[axis] + p[size] / 2 - layout[extent] / 2) * zoom
      const relative = (pan + offset(anchor, prior)) / oldView
      const limit = Math.max(0, (view - point[size] * zoom) / 2 - 8)
      return Math.max(-limit, Math.min(limit, relative * view)) - offset(point, diagram)
    }
    panX = adjust(panX, 'x', 'w', 'width', prior.usableWidth, width)
    panY = adjust(panY, 'y', 'h', 'height', prior.usableHeight, height)
  } else if (
    point &&
    manual &&
    before &&
    (focusChanged || (dialog === 'node' && prior.selected !== reading))
  ) {
    const x = before.e + (point.x + point.w / 2) * zoom,
      y = before.f + (point.y + point.h / 2) * zoom
    if (x < 0 || x > width || y < 0 || y > height) {
      panX += width / 2 - x
      panY += height / 2 - y
    }
  }
  diagram.frame = f
  diagram.entities = entities
  diagram.selected = reading
  markReading()
  if (!returning && (resized || camera)) {
    // A resize can leave an old pan beyond the content on either side.
    const clamp = (v, extent) => Math.sign(v) * Math.min(Math.abs(v), Math.max(0, extent / 2))
    panX = clamp(panX, diagram.width * zoom - width)
    panY = clamp(panY, diagram.height * zoom - height)
  }
  position(true)
  if (changed || focusChanged) highlight(diagram.buttons.get(hoverKey))
  if (animate) {
    const after = new DOMMatrix(map.style.transform)
    const motion = { id: 'proof-filter', duration: 220, easing: 'cubic-bezier(.2,.75,.25,1)' }
    // Animate only surviving visible items. A large fan-out costs one fade,
    // not a compositor layer for every point in a thousand-node proof.
    let moved = 0
    for (const [k, p] of diagram.coords) {
      const old = prior.coords.get(k)
      if (moved >= 100) break
      if (!old) continue
      const x = (p.x + p.w / 2) * after.a + after.e,
        y = (p.y + p.h / 2) * after.d + after.f
      if (x < 0 || x > width || y < 0 || y > height) continue
      const dx = ((old.x + old.w / 2) * before.a + before.e - x) / after.a
      const dy = ((old.y + old.h / 2) * before.d + before.f - y) / after.d
      const b = diagram.buttons.get(k)
      const scale = Math.min(1.3, Math.max(0.45, (old.w * before.a) / (p.w * after.a)))
      ;(b.closest('.branchWrap') || b).animate(
        [{ transform: `translate(${dx}px,${dy}px) scale(${scale})` }, { transform: 'none' }],
        motion,
      )
      moved++
    }
    map.firstElementChild.animate([{ opacity: 0 }, { opacity: 1 }], motion)
    map.animate([{ opacity: 0.55 }, { opacity: 1 }], motion)
  }
}
function highlight(over) {
  const map = $('map'),
    tip = $('mapHint')
  if (!map || !tip || !diagram?.buttons) return
  hoverKey = over?.dataset.mapKey
  const active = hoverKey || diagram.inspected || mapKey
  const callers = new Set(mapIndex.parents.get(active)),
    needs = new Set(mapIndex.children.get(active))
  const related = new Set([mapKey, active, ...callers, ...needs])
  map.classList.toggle('tracing', !!hoverKey)
  // A hover normally affects just a handful of adjacent nodes. Let CSS dim
  // the rest without touching thousands of buttons on each pointer move.
  for (const k of new Set([...(map._related || []), ...related])) {
    const b = diagram.buttons.get(k)
    if (!b) continue
    b.toggleAttribute('data-over', k === hoverKey)
    const wrap = diagram.dots ? b : b.parentNode
    wrap.classList.toggle('near', related.has(k))
    wrap.classList.toggle('caller', callers.has(k))
    wrap.classList.toggle('need', needs.has(k))
    if (k === mapKey) mapAttr(b, 'aria-current', 'true')
    else b.removeAttribute('aria-current')
  }
  map._related = related
  const up = [[], []],
    down = [[], []],
    checks = []
  function highlight(a, b, paths) {
    const lines = diagram.checks.get(a)?.includes(b) ? checks : paths[diagram.via.get(a)?.has(b) ? 1 : 0]
    lines.push(edge(a, b))
  }
  for (const a of callers) highlight(a, active, up)
  for (const b of needs) highlight(active, b, down)
  mapAttr(map.querySelector('.mapCheckTrace'), 'd', checks.join(''))
  for (const [selector, paths] of [
    ['.mapCallers', up],
    ['.mapNeeds', down],
  ]) {
    mapAttr(map.querySelector(selector), 'd', paths[0].join(''))
    mapAttr(map.querySelector(selector + 'Via'), 'd', paths[1].join(''))
  }
  clearTimeout(hintTimer)
  tip.hidden = true
  if (over)
    hintTimer = setTimeout(() => {
      if (diagram && over.isConnected && hoverKey === active && !drag && over !== diagram.reading)
        placeHint(over, tip, callers, needs)
    }, 300)
}
function placeHint(over, tip, callers, needs) {
  tip.hidden = false
  set('mapHint', mapTip(hoverKey))
  const area = tip.parentElement.getBoundingClientRect(),
    r = over.getBoundingClientRect()
  const w = tip.offsetWidth,
    h = tip.offsetHeight
  // Keep the highlighted neighbours visible, including near a screen edge.
  const near = [...callers, ...needs]
    .map((k) => diagram.buttons.get(k)?.getBoundingClientRect())
    .filter(Boolean)
  const cx = (r.left + r.right - w) / 2,
    cy = (r.top + r.bottom - h) / 2
  const sides = [
    [r.right + 12, cy],
    [r.left - w - 12, cy],
    [cx, r.top - h - 12],
    [cx, r.bottom + 12],
  ]
  if (near.length) {
    sides.push(
      [cx, Math.min(...near.map((b) => b.top)) - h - 12],
      [cx, Math.max(...near.map((b) => b.bottom)) + 12],
      [Math.min(...near.map((b) => b.left)) - w - 12, cy],
      [Math.max(...near.map((b) => b.right)) + 12, cy],
    )
  }
  let best = Infinity
  for (const [left, top] of sides) {
    const x = Math.max(area.left + 5, Math.min(left, area.right - w - 5))
    const y = Math.max(area.top + 5, Math.min(top, area.bottom - h - 5))
    const covers = (b) => x < b.right + 4 && x + w > b.left - 4 && y < b.bottom + 4 && y + h > b.top - 4
    const score = (covers(r) ? near.length + 1 : 0) + near.filter(covers).length
    if (score >= best) continue
    best = score
    tip.style.left = x - area.left + 'px'
    tip.style.top = y - area.top + 'px'
    if (!score) break
  }
}
// A pane resize can slide a different claim under a stationary pointer.
// Only actual movement or keyboard focus should start a new preview.
for (const event of ['pointermove', 'focusin'])
  stage.addEventListener(event, (e) => {
    if (drag || e.pointerType === 'touch') return
    const b = e.target.closest('[data-map-key]')
    if (b && hoverKey !== b.dataset.mapKey && (event !== 'focusin' || b.matches(':focus-visible')))
      highlight(b)
  })
for (const event of ['pointerout', 'focusout'])
  stage.addEventListener(event, (e) => {
    const b = e.target.closest('[data-map-key]')
    if (!b || b.contains(e.relatedTarget) || (event === 'focusout' && b.matches(':hover'))) return
    if (hoverKey === b.dataset.mapKey) highlight(null)
  })
function resetView() {
  manual = false
  zoom = 1
  panX = panY = 0
}
function mapHeight(box) {
  // Keep an identical camera when selection is dismissed, even while zoomed.
  const space =
    box.clientHeight < 300 ? Math.min(46, box.clientHeight * 0.4) : box.clientWidth < 650 ? 54 : 64
  return Math.max(1, box.clientHeight - space)
}
function position(redraw = false) {
  const map = $('map')
  if (!map || !diagram) return
  if (!redraw) map.fullView = null
  const { width: w, height: h, usableWidth: bw, usableHeight: bh, view } = diagram
  base = view.scale
  if (!manual) {
    zoom = base
    panX = view.x - (bw - w * zoom) / 2
    panY = view.y - (bh - h * zoom) / 2
    const selected = diagram.coords.get(diagram.selected)
    if (selected && (selected.y + selected.h) * zoom + view.y > bh)
      panY = (h / 2 - selected.y - selected.h / 2) * zoom
    if (selected && (selected.x * zoom + view.x < 0 || (selected.x + selected.w) * zoom + view.x > bw))
      panX = (w / 2 - selected.x - selected.w / 2) * zoom
  }
  const clip = (v, span) => Math.max(-span, Math.min(v, span))
  panX = clip(panX, Math.max((w * zoom) / 2, bw * 0.33))
  panY = clip(panY, Math.max((h * zoom) / 2, bh * 0.32))
  map.style.transform = `translate(${Math.round((bw - w * zoom) / 2 + panX)}px,${Math.round((bh - h * zoom) / 2 + panY)}px) scale(${zoom})`
}
function scaleBy(by) {
  if (hoverKey) highlight(null)
  const next = Math.min(diagram?.dots ? 5 : 2, Math.max(Math.min(0.44, base), zoom * by))
  manual = true
  panX *= next / zoom
  panY *= next / zoom
  zoom = next
  position()
}
stage.addEventListener('pointerdown', (e) => {
  wasDragged = false
  if (!e.target.closest('#viewport') || e.button !== 0) return
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, a: panX, b: panY }
})
stage.addEventListener('pointermove', (e) => {
  if (!drag || drag.id !== e.pointerId || !$('viewport')) return
  const dx = e.clientX - drag.x,
    dy = e.clientY - drag.y
  if (!wasDragged && Math.hypot(dx, dy) < 5) return
  if (!wasDragged) {
    if (hoverKey) highlight(null)
    $('viewport').setPointerCapture(e.pointerId)
  }
  wasDragged = manual = true
  panX = drag.a + dx
  panY = drag.b + dy
  position()
})
for (const k of ['pointerup', 'pointercancel'])
  window.addEventListener(k, () => {
    drag = null
  })
function clearMap() {
  if (!$('map')) return $('explorer') && explorer?.clearMap()
  if (!mapKey) return
  if (hoverKey) highlight(null)
  if (document.activeElement?.matches('#map [data-map-key]')) $('viewport').focus({ preventScroll: true })
  explorer.clearMap()
}
stage.addEventListener('click', (e) => {
  if (!wasDragged && e.target.matches('#map,#viewport')) clearMap()
})
stage.addEventListener(
  'wheel',
  (e) => {
    if (!e.target.closest('#viewport')) return
    e.preventDefault()
    if (hoverKey) highlight(null)
    if (e.ctrlKey || e.metaKey) scaleBy(Math.exp(-0.008 * e.deltaY))
    else {
      manual = true
      panX -= e.deltaX
      panY -= e.deltaY
      position()
    }
  },
  { passive: false },
)
stage.addEventListener('keydown', (e) => {
  if (!e.target.closest('#viewport')) return
  const move = { ArrowLeft: [45, 0], ArrowRight: [-45, 0], ArrowUp: [0, 45], ArrowDown: [0, -45] }[e.key]
  if (move) {
    e.preventDefault()
    manual = true
    panX += move[0]
    panY += move[1]
    position()
  }
})
stage.addEventListener('focusin', (e) => {
  if (!e.target.matches('[data-map-key]:focus-visible')) return
  const p = e.target.getBoundingClientRect(),
    rect = $('viewport').getBoundingClientRect()
  if (p.left >= rect.left && p.top >= rect.top && p.right <= rect.right && p.bottom <= rect.bottom) return
  manual = true
  panX += rect.left + (rect.width - p.width) / 2 - p.left
  panY += rect.top + (rect.height - p.height) / 2 - p.top
  position()
})
// Only the usable graph viewport counts. The sidebar, toolbar and dock
// all alter the available area without changing the browser dimensions.
new ResizeObserver(() => {
  if (!run || page !== 'tree' || !$('map') || !mapIndex) return
  drawMap(mapKey, mapIndex, mapTip)
  updateSelection()
}).observe(stage)

// The trace follows the same prefix as the proof tree. Manually opened tasks
// remain pinned when a task moves from the queue to execution or history.
const folds = new Map(),
  details = new Set(),
  historyStack = []
const rail = $('sheet'),
  box = $('sheetBody')
const splitter = installSplitter({
  handle: $('splitter'),
  pane: rail,
  scroller: box,
  dismiss: () => closeSheet(),
  onFold: updateSelection,
  onResizeEnd() {
    if ($('map')?.style.scale) drawMap(mapKey, mapIndex, mapTip)
  },
  onManual() {
    if (wide) {
      wide = false
      rail.classList.remove('wide')
      wideButton()
    }
  },
})
let following = true,
  focusedTask = '',
  focusBefore = null,
  opener = null
// A tapped button need not receive focus in WebKit. Remember the actual
// invoker through this click, including nested icons and async handlers.
document.addEventListener(
  'click',
  (e) => {
    if (dialog || !compact.matches) return
    opener = e.target.closest('button,a[href],[tabindex]')
    setTimeout(() => {
      opener = null
    }, 0)
  },
  true,
)
const empty = (text) => `<p class="quiet">${esc(text)}</p>`
const logTools = $('logTools')
let logPage = 0,
  logCache,
  logTimer,
  logSpot = 0,
  logTop = 0
const logStamp = (stamp) => replayDay(stamp) + ' ' + time(stamp)
function logDate(first, previous) {
  const day = replayDay(first?.time)
  return day && day !== replayDay(previous?.time) ? `<div class="logDate">${day}</div>` : ''
}
function logButton() {
  const toggle = $('logFind')
  toggle.hidden = dialog !== 'journal'
  if (toggle.hidden) return
  toggle.title = toggle.ariaLabel = tr('搜索运行日志', 'Search run log')
  toggle.setAttribute('aria-expanded', String(!logTools.hidden))
  set('logFind', ic('search', 17))
}
function resetLog() {
  logCache = undefined
  clearTimeout(logTimer)
  logTools.hidden = true
  logTools.replaceChildren()
  logPage = logSpot = logTop = 0
}
function filterJournal(metric = 'all', saved) {
  stopFollowing()
  logPage = logSpot = logTop = 0
  logTools.hidden = false
  const prompt = tr('编号、声明或关键词', 'ID, declaration or keyword')
  logTools.innerHTML = `<button class="icon" data-action="logBack" title="${tr('返回匹配记录', 'Back to results')}" hidden>${ic('prev', 16)}</button>
    <input type="search" aria-label="${prompt}" placeholder="${prompt}" maxlength="160" autocomplete="off" />
    <select aria-label="${tr('事件类型', 'Event type')}">${Object.entries(logFilters)
      .map(([key, value]) => `<option value="${key}" ${metric === key ? 'selected' : ''}>${value}</option>`)
      .join('')}</select>`
  const input = logTools.querySelector('input')
  function filter() {
    clearTimeout(logTimer)
    logSpot = logPage = 0
    focusedTask = ''
    box.scrollTop = 0
    drawJournal()
    updateURL()
  }
  input.oninput = () => {
    clearTimeout(logTimer)
    logTimer = setTimeout(filter, 150)
  }
  logTools.querySelector('select').onchange = filter
  // Returning from a linked claim must not run the input handler: it resets the hit.
  if (saved) {
    input.value = saved.query
    logPage = saved.page
    logTop = saved.top
    if (saved.spot && f.events.some((e) => e.id === saved.spot)) {
      logSpot = saved.spot
      details.add(logSpot)
    } else if (saved.spot) focusedTask = ''
    return
  }
  logButton()
  filter()
  if (metric === 'all') input.focus()
}
const logQuery = () => logTools.querySelector('input')?.value.trim() || ''
function logResults(tasks) {
  if (logTools.hidden) return ''
  logTools.querySelector('[data-action=logBack]').hidden = !logSpot
  const category = logTools.querySelector('select').value
  const query = logQuery()
  if (logSpot || (category === 'all' && !query)) return ''
  const describe = (key) => {
    const item = entities.claim(key)
    return [item.id, item.fullLabel, key, f.nodes.get(key)?.decl].join(' ')
  }
  if (
    logCache?.frame !== f ||
    logCache.tasks !== tasks ||
    logCache.category !== category ||
    logCache.query !== query
  ) {
    const tokens = words(query)
    const rows = logMatches(
      f,
      tasks,
      category,
      query ? (...fields) => matches(tokens, ...fields) : null,
      describe,
    )
    logCache = { frame: f, tasks, category, query, rows }
  }
  const { rows } = logCache
  const tokens = words(query)
  const highlight = marker(query, esc)
  const snippet = query && searchSnippet(query, esc, 90)
  if (logPage >= rows.length) logPage = 0
  const end = Math.min(logPage + historySize, rows.length)
  const page = rows.slice(logPage, end)
  function batchTitle(batch) {
    // Keep the hit in view even when it is the last member of a long batch.
    const hits = new Set(batch.filter((key) => tokens.some((t) => fold(describe(key)).includes(t))))
    const order = batch.length > 4 ? [...hits, ...batch.filter((key) => !hits.has(key))] : batch
    const ids = order.slice(0, 4).map((key) => {
      const id = esc(entities.claim(key).id)
      return hits.has(key) ? `<mark>${id}</mark>` : id
    })
    return (
      highlight(tr('联合核验 ', 'Batch verification ')) +
      ids.join(tr('、', ', ')) +
      (batch.length > 4 ? tr(` 等 ${batch.length} 项`, ` of ${batch.length}`) : '')
    )
  }
  const content = page
    .map(({ event: e, task, type, goal, body }, i) => {
      const ref = goal && entities.claim(goal)
      const action = e.label || issueOutcome(e)?.label || logFilters[type] || e.kind
      const hit = body && query && matches(tokens, body)
      const noteFields = e.kind === 'delivery_note' && !hit ? deliveryFields(e) : null
      const detail = noteFields ? noteFields.join(' ') : body
      const name = ref ? ref.id + ' ' + ref.fullLabel : task?.title
      const title = task?.batch ? batchTitle(task.batch) : name && name !== action ? highlight(name) : ''
      const full = !task && details.has(e.id)
      const text = String(detail || '')
      const preview = (
        e.kind === 'delivery_note' && hit
          ? text.replace(/^\s*\|[-: |]+\|\s*$/gm, '').replace(/^\s*#+\s+|^\s*\|\s*|\s*\|\s*$|\s+\|\s+/gm, ' ')
          : text
      )
        .replace(/`/g, '')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .trim()
      const description = preview.startsWith(action + '\n') ? preview.slice(action.length).trim() : preview
      return (
        logDate(e, page[i - 1]?.event) +
        `<div class="logHit">
      <button data-log-event="${e.id}" data-log-task="${esc(task?.id)}" ${!task ? `aria-expanded="${full}"` : ''}>
        <b>${highlight(action)}</b>${title ? '<span>' + title + '</span>' : ''}
        ${noteFields?.length > 1 ? '<small>' + metaLine(noteFields, highlight) + '</small>' : hit && !full ? '<small>' + snippet(preview) + '</small>' : description && description !== action ? '<small>' + highlight(full ? description : mathSummary(description, 180)) + '</small>' : ''}
      </button>${jump(e)}</div>`
      )
    })
    .join('')
  const pager =
    rows.length > historySize
      ? historyPager(logPage, end, rows.length, 'log-page')
      : `<small role="status">${rows.length} ${tr('条记录', 'events')}</small>`
  return `<div class="timeline logHits">${pager}${content || empty(tr('没有匹配的记录', 'No matching events'))}${rows.length > historySize ? pager : ''}</div>`
}
// Mark visible words after rendering. Never splice markup into Markdown,
// links, KaTeX or attributes. Only the selected event is walked.
function markLogHit() {
  const row = box.querySelector(`.entry[data-entry="${logSpot}"]`)
  const query = logQuery()
  if (!row || !query) return
  const highlight = marker(query, esc)
  const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT)
  const template = document.createElement('template')
  for (let node = walker.nextNode(); node;) {
    const text = node
    node = walker.nextNode()
    if (text.parentElement.closest('svg,time,.mdMath,[hidden],mark')) continue
    const html = highlight(text.data)
    if (html.includes('<mark>')) {
      template.innerHTML = html
      text.replaceWith(template.content)
    }
  }
}
function locateLog(id, task) {
  if (logCache?.query !== logQuery()) return // Previous results during input debounce.
  // A history refresh may already have rendered the new query. A trailing
  // filter must not undo the user's selection or reset the return position.
  clearTimeout(logTimer)
  const row = collaboration().tasks.find((t) => t.id === task)
  if (!row) {
    if (details.has(id)) details.delete(id)
    else details.add(id)
    drawJournal()
    box.querySelector('[data-log-event="' + id + '"]')?.focus({ preventScroll: true })
    return
  }
  logTop = box.scrollTop
  logSpot = id
  details.add(id)
  if (row.queries?.total >= 3) details.add(queryKey(row))
  focusedTask = row.verifier || row.id
  folds.set(focusedTask, true)
  folds.set('history', true)
  drawJournal()
  const el = box.querySelector(`[data-entry="${id}"]`)
  if (el) {
    const first = el.querySelector('mark') || el
    first.scrollIntoView({ block: 'center', behavior: 'instant' })
    el.querySelector('.jump')?.focus({ preventScroll: true })
  } else focusTask(focusedTask)
  updateURL()
}

const jump = (e) =>
  run.events_truncated
    ? `<time title="${logStamp(e.time)}">${time(e.time)}</time>`
    : `<button class="jump" data-event="${e.id}" title="${tr('从此处回放', 'Replay from here')} ${logStamp(e.time)}" aria-label="${tr('回到', 'Back to')} ${logStamp(e.time)}">${time(e.time)} ${ic('rewind', 13)}</button>`
const roleTaskKey = (t) => run.goals[t.goal]?.refutes || t.goal
const isDone = (t) => ['completed', 'accepted'].includes(t.status)
function eventIcon(e) {
  const issue = issueOutcome(e)
  if (issue) return issue.icon
  if (e.data?.handoff) return 'branch'
  if (e.kind === 'model_recovery')
    return { doctor: 'diagnose', split: 'branch', pause: 'pause' }[e.data.stage] || 'route'
  if (e.kind === 'task_deferred') return 'pause'
  if (e.kind === 'model_retry') return 'route'
  if (e.kind === 'model_result' && e.data.success === false) return 'alert'
  if (e.phase) return { prepare: 'layers', verify: 'shield', publish: 'file' }[e.phase]
  if (
    e.modelSuccess === false ||
    ['failed', 'denied'].includes(e.data?.outcome) ||
    e.data?.ok === false ||
    ['rejected', 'invalidated', 'refuted', 'decision', 'invalid_action', 'turn_interrupted'].includes(e.kind)
  )
    return 'alert'
  return (
    {
      receipt_note: 'history',
      assigned: 'branch',
      building: 'layers',
      accepted: 'shield',
      delivered: 'file',
      applying: 'shield',
      conditional_checking: 'dependencies',
      conditional: 'dependencies',
      replanned: 'route',
      route: 'route',
      manager_state: 'tree',
      issue_opened: 'alert',
      proof_batch: 'layers',
      batch_checked: 'terminal',
      proof_handoff: 'branch',
      partial_started: 'shield',
      partial_unchanged: 'shield',
      route_wait: 'clock',
      route_resumed: 'route',
      route_discarded: 'alert',
      refutation_reconnected: 'branch',
      branch_reopened: 'route',
      doctor_requested: 'diagnose',
      doctor_decision: 'diagnose',
      task_ready: 'sort',
      task_preparing: 'layers',
      task_queued: 'clock',
      dispatch_wait: 'clock',
      model_request: 'agent',
      commission: 'target',
      reply: 'journal',
      delivery_note: 'file',
      tool_call: 'terminal',
      split: 'tree',
      declare: 'lean',
      declare_bundle: 'lean',
      verified: 'shield',
      tenon: 'layers',
    }[e.kind] || 'tick'
  )
}
function duration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return ''
  if (ms < 1000) return ms ? ms + ' ms' : '<1 ms'
  const seconds = Math.floor(ms / 1000)
  if (seconds < 60) return (ms / 1000).toFixed(1).replace(/\.0$/, '') + tr(' 秒', ' s')
  if (seconds < 3600) return Math.floor(seconds / 60) + tr(' 分 ', ' min ') + (seconds % 60) + tr(' 秒', ' s')
  return (
    Math.floor(seconds / 3600) + tr(' 小时 ', ' h ') + Math.floor((seconds % 3600) / 60) + tr(' 分', ' min')
  )
}
const taskHint = (ms) =>
  `${tr('任务耗时（', 'Task duration (')}${ms < 600000 ? tr('秒', 's') : ms < 3600000 ? tr('分:秒', 'mm:ss') : tr('时:分:秒', 'hh:mm:ss')}${tr('），', '), ')}${tr('含排队，扣除暂停及条件核验后的等待', 'includes queue time and excludes pauses and waits after conditional checks')}`
function taskTime(t) {
  let ms = t.elapsedMs
  if (!t.active && t.start != null && t.start === t.end && !ms) {
    const point = t.events[0]
    if (!Number.isFinite(point?.ms))
      return point?.time
        ? `<time class="instant" title="${logStamp(point.time)}">${time(point.time)}</time>`
        : ''
    ms = point.ms
  }
  if (!Number.isFinite(ms) || ms < 0)
    return tr('<time title="计时记录不完整">—</time>', '<time title="Incomplete timing data">—</time>')
  return `<time class="taskClock" title="${taskHint(ms)}">${taskDuration(ms)}</time>`
}
function updateElapsed() {
  const timer = $('runElapsed'),
    value = runElapsed(f)
  if (timer.textContent !== value) {
    timer.textContent = value
    timer.title =
      value === '--:--:--'
        ? tr('计时记录不完整', 'Incomplete timing data')
        : tr('累计运行时长，扣除暂停', 'Active runtime excluding pauses')
  }
}
const longEvent = (e) =>
  !!e.data?.diagnostic ||
  (e.kind !== 'delivery_note' &&
    e.kind !== 'checkpoint_verified' &&
    e.detail &&
    (e.kind === 'assigned' || e.detail.length > 130))
function eventLabel(e) {
  const d = e.data
  let title = e.label
  if (e.kind === 'tool_call') {
    title = title.replace(isEnglish() ? / failed$/i : /未通过$/, '')
    if (d.tool === 'proof.edit')
      title =
        d.outcome === 'success' && Number.isSafeInteger(d.revision) && d.revision > 0
          ? tr('编辑草稿 v', 'Edit draft v') + d.revision
          : tr('编辑草稿', 'Edit draft')
    if (d.tool === 'proof.submit') title = tr('提交证明', 'Submit proof')
  }
  if (!longEvent(e)) return `<strong>${esc(title)}</strong>`
  return `<button class="eventInfo" data-detail="${e.id}" aria-expanded="${details.has(e.id)}" title="${tr('展开或收起任务说明', 'Toggle task details')}">
    <strong>${esc(title)}</strong>${ic('next', 13)}</button>`
}
// Resolve names in hand-offs against this frame. A short name shared by
// several declarations opens a filtered list instead of guessing a block.
function mentionIndex() {
  const claims = new Map(),
    labels = new Set()
  for (const n of f.nodes.values()) {
    const item = entities.claim(n.key)
    for (const name of [n.key, n.decl, n.decl?.split('.').at(-1), item.id, item.label]) {
      if (!name) continue
      claims.set(name, claims.has(name) && claims.get(name) !== n ? null : n)
      if (/[\u4e00-\u9fff]/.test(name) && !name.endsWith('…')) labels.add(name)
    }
  }
  for (const b of lib?.blocks || []) {
    const label = b.label.label
    if (/^[\u4e00-\u9fff]{2,}$/.test(label)) labels.add(label)
  }
  const chinese = [...labels]
    .sort((a, b) => b.length - a.length)
    .map((s) => s.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&'))
  const pattern =
    /\x60([^\x60\n]+)\x60|\b(?:Prover[ -]?\d+|worker-\d+|Manager M\d+)\b|[a-zA-Z_][\w'₀-₉]*(?:\.[a-zA-Z_][\w'₀-₉]*)*/gu
  return {
    claims,
    pattern: chinese.length ? new RegExp(pattern.source + '|' + chinese.join('|'), 'gu') : pattern,
  }
}
let mentionCache
function messageText(text) {
  // The event already names the original claim and its negation. Avoid
  // turning the generated suffix into a dangling fragment after a link.
  return String(text)
    .replace(/\[\[(?:(?:claim|block|role|def):)?([^\]\n]+)\]\]/g, '$1')
    .replace(/原声明的否定 (\S+-refutation) 已通过正式核验。?/g, (line, key) =>
      run.goals[key]?.refutes
        ? tr('原声明的否定已通过正式核验。', 'The negation passed verification.')
        : line,
    )
}
function mentions(text, atEvent = f.cut) {
  return mathText(localText(text), (s) => mentionLinks(s, atEvent))
}
function mentionLinks(text, atEvent) {
  const { claims, pattern } = (mentionCache ??= mentionIndex())
  text = messageText(text)
  let html = '',
    at = 0
  for (const m of text.matchAll(pattern)) {
    const token = m[1] || m[0]
    const agent = token.match(/^(?:Prover[ -]?|worker-)(\d+)$/i)
    const level = token.match(/^Manager M(\d+)$/i)
    const actor = agent
      ? 'worker-' + agent[1]
      : level
        ? 'manager'
        : /^(Owner|Director|Manager|Prover|Doctor)$/i.test(token)
          ? token.toLowerCase()
          : ''
    let link = ''
    if (actor) {
      const match = collaboration().tasks.filter((t) =>
        isManager(actor)
          ? isManager(t.role) && (!level || t.level === Number(level[1]))
          : t.agent === actor || t.role === actor,
      )
      const parent = f.events.find((e) => e.id === atEvent)?.data.parent_task_id
      const task =
        (parent && match.find((t) => t.key === parent)) ||
        match.find((t) => atEvent >= t.start && atEvent <= t.end) ||
        match.findLast((t) => t.start <= atEvent) ||
        match[0]
      if (task) link = actorRef(task, 'ref inlineActor')
      else if (actor === 'director') link = 'Manager'
    } else if (token.length > 1 || m[1]) {
      const claim = claims.get(token),
        b = lib?.byName.get(token)
      if (b === null || claim === null) {
        link = `<button class="lookup" data-query="${esc(token)}" title="${tr('在 Lean 库中搜索', 'Search Lean library')}">${esc(token)}${ic('search', 12)}</button>`
      } else if (claim) link = reference(claim)
      else if (b)
        link =
          b.goals.length && !run.goals[b.goals[0]]?.refutes
            ? reference(f.nodes.get(b.goals[0]))
            : blockLink(b)
    }
    if (!link && !m[1]) continue
    html += esc(text.slice(at, m.index)) + (link || `<code>${esc(token)}</code>`)
    at = m.index + m[0].length
  }
  return html + esc(text.slice(at))
}
const phaseIcon = (status) =>
  ({
    preparing: 'layers',
    contested: 'clock',
    applying: 'shield',
    conditional_checking: 'dependencies',
    checking: 'terminal',
    building: 'layers',
  })[status] || 'entry'
const taskOpen = (t) => folds.get(t.id) ?? false
function taskVerb(t, key) {
  if (t.role === 'doctor') return tr('诊断', 'Diagnosis')
  if (t.role === 'prover')
    return f.nodes.get(key)?.definition
      ? tr('实现', 'Implementation')
      : t.goal === key
        ? tr('证明', 'Proof')
        : tr('检验反例', 'Check counterexample')
  if (isManager(t.role) && key !== t.goal) return tr('规划反例检验', 'Plan counterexample check')
  if (t.key?.startsWith('replan:')) return tr('重新规划', 'Replan')
  if (t.key?.startsWith('compose:')) return tr('安排合成', 'Schedule composition')
  return (
    {
      [tr('规划证明路线', 'Plan a proof')]: tr('规划', 'Plan'),
      [tr('拆分目标', 'Split goal')]: tr('拆分', 'Split'),
      [tr('分配证明任务', 'Assign proof task')]: tr('分派', 'Assign'),
      [tr('登记声明', 'Register declaration')]: tr('登记', 'Register'),
      [tr('登记 Lean 声明', 'Register Lean declaration')]: tr('登记', 'Register'),
      [tr('登记 Lean 声明和辅助模块', 'Register Lean declaration and supporting modules')]: tr(
        '登记',
        'Register',
      ),
      [tr('关联已有证明', 'Link existing proof')]: tr('关联', 'Link'),
      [tr('调整证明路线', 'Revise proof route')]: tr('重新规划', 'Replan'),
      [tr('恢复任务', 'Resume task')]: tr('恢复', 'Resume'),
      [tr('登记否定命题', 'Register negated claim')]: tr('发起反例检验', 'Check counterexample'),
    }[t.title] || t.title
  )
}
function outstanding(n) {
  return (n.job?.premises || n.children)
    .map((k) => f.nodes.get(k))
    .filter((c) => c && c.status !== 'accepted')
}
function eventLinks(e) {
  const links = (label, keys = []) => {
    const refs = keys.map((k) => reference(f.nodes.get(k))).join('')
    return refs ? `<div class="references revision">${label} ${refs}</div>` : ''
  }
  if (e.kind === 'manager_state') return links(tr('上级', 'Parent'), e.data.parents || [e.data.parent])
  if (e.kind === 'route_wait') return links(tr('待交接', 'Awaiting handoff'), e.data.waiting_for)
  if (e.kind === 'dispatch_wait' && e.data.owner && e.data.owner !== e.data.goal)
    return links(tr('相关命题', 'Related claims'), [e.data.owner])
  if (e.kind === 'refutation_reconnected') return links(tr('调用方', 'Used by'), [e.data.parent])
  if (e.kind === 'proof_batch') return links(tr('同组', 'Group'), e.data.goals)
  if (e.kind === 'model_recovery' && e.data.goals?.length > 1)
    return links(tr('涉及', 'Involves'), e.data.goals)
  if (e.kind === 'batch_checked') return links(tr('待修正', 'Needs changes'), e.data.failed)
  if (e.kind === 'proof_handoff')
    return links(tr('交接', 'Handoff'), e.data.goals) + links(tr('已送验', 'Submitted'), e.data.preserved)
  if (e.kind === 'issue_opened' || issueOutcome(e)) return links(tr('来自', 'From'), [e.data.source])
  if (e.kind === 'route')
    return (
      links(tr('依赖', 'Dependencies'), e.data.children) +
      links(tr('移出', 'Removed'), e.data.removed) +
      links(tr('影响', 'Affected'), e.data.affected) +
      (e.data.reason
        ? `<p>${tr('调整原因　', 'Reason for revision ')}${mentions(e.data.reason, e.id)}</p>`
        : '')
    )
  if (e.kind === 'replanned') {
    const { previous = [], children = [] } = e.data
    return (
      links(
        tr('移出', 'Removed'),
        previous.filter((k) => !children.includes(k)),
      ) +
      links(
        tr('加入', 'Added'),
        children.filter((k) => !previous.includes(k)),
      ) +
      links(
        tr('沿用', 'Retained'),
        children.filter((k) => previous.includes(k)),
      )
    )
  }
  if (e.kind === 'conditional') return links(tr('依赖', 'Dependencies'), e.data.premises)
  if (e.kind === 'commission')
    return links(
      tr('目标', 'Goal'),
      f.scope?.items?.map((item) => item.goal),
    )
  if (e.kind === 'split' || (e.kind === 'tool_call' && e.data.tool === 'plan.split'))
    return links(tr('依赖', 'Dependencies'), e.data.children)
  return ''
}
function taskResult(t, phase, open) {
  if (open && t.batch && (isDone(t) || (t.active && t.lease !== 'lean_wait'))) return ''
  if (open && t.role === 'system' && t.events.some((e) => e.data.failure)) return ''
  const { label, text, refs, compact, warning } = taskOutcome(t, f)
  const outcome = label || (t.active ? phase : '')
  const note = t.role === 'owner' && t.events.findLast((e) => e.kind === 'delivery_note' && e.detail)
  const data = note && !open ? deliveryFields(note) : null
  const summary = clean(note ? data?.join(' ') : !open && compact ? compact : text)
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\s+/g, ' ')
  const keys = refs.filter((key) => f.nodes.has(key))
  const short = keys
    .slice(0, 3)
    .map(
      (k) => `<button class="ref" data-node="${esc(k)}" title="${esc(entities.claim(k).label)}">
    <span class="entity" data-kind="${esc(entities.claim(k).kind)}"><span class="serial">${esc(entities.claim(k).id)}</span></span></button>`,
    )
    .join('')
  const extra =
    keys.length > 3
      ? `<button class="moreTargets" data-more="${t.id}" aria-label="${tr('查看其余', 'Show remaining')} ${keys.length - 3} ${tr('项', 'items')}">+${keys.length - 3}</button>`
      : ''
  if (!outcome && !summary && !short) return ''
  return `<div class="taskResult${warning ? ' longSearch' : ''}" id="result-${t.id}"${t.dispatch?.detail ? ' title="' + esc(localText(t.dispatch.detail)) + '"' : ''}>
    ${outcome && outcome !== t.title ? `<strong>${esc(outcome)}</strong>` : ''}
    ${summary ? `<span class="resultText">${data?.length > 1 ? metaLine(data) : mentions(mathSummary(summary, open ? 210 : 100), t.end)}</span>` : ''}
    ${t.audit && t.active && t.audit.total && t.audit.phase !== 'build' ? tr('<progress class="auditMeter" aria-label="下游调用检查" max="', '<progress class="auditMeter" aria-label="Downstream check" max="') + Number(t.audit.total) + '" value="' + Number(t.audit.done) + '"></progress>' : ''}
    ${short && !open ? `<div class="revision resultRefs">${short}${extra}</div>` : ''}
  </div>`
}
function waitDuration(start, end) {
  const elapsed = end - start
  return elapsed < 1000 ? tr('不到 1 秒', '<1 s') : duration(Math.floor(elapsed / 1000) * 1000)
}
function pressureWait(e) {
  const start = Date.parse(e.time)
  const end = Date.parse(f.events.at(-1)?.time)
  const sampled = !f.historical && run.resources?.lean?.pressure_checked_at
  const parts = []
  if (end >= start)
    parts.push(
      tr('已等 ', 'Waited ') + `<time data-wait-start="${start}">${esc(waitDuration(start, end))}</time>`,
    )
  if (sampled >= start && sampled <= end) parts.push(tr('最近检查 ', 'Last check ') + time(sampled))
  parts.push(tr('自动复查，不计入 Lean 排队', 'Rechecked automatically, outside the Lean queue'))
  return `<p>${metaLine(parts, (value) => value)}</p>`
}
function stepRow(t, e, previous) {
  const answer = stepOutcome(e)
  const route = e.kind === 'model_request' && e.data.model
  const model = route && (run.models?.labels?.[route] || route.replace(/^api:[^:]+:/, 'API '))
  const guarded = e === t.dispatch && e.data.resource === '内存保护'
  const ms = e === t.dispatch ? '' : duration(e.ms)
  const target = e.data.goal || e.data.task
  const object =
    ['tool_call', 'branch_reopened'].includes(e.kind) && target !== t.goal
      ? reference(f.nodes.get(run.goals[target]?.refutes || target))
      : ''
  const icon = eventIcon(e)
  const diagnostic = e.data?.diagnostic
  const info =
    diagnostic ||
    (e.detail &&
      (e.id === logSpot || (previous?.detail !== e.detail && (!longEvent(e) || details.has(e.id)))))
  const now = t.active && e.phase && e.phase === t.phase
  return `<div class="entry step-${icon}${e.id === logSpot ? ' logChosen' : ''}" data-entry="${e.id}"${now ? ' aria-current="step"' : ''}>
    <i>${ic(icon, 14)}</i>
    <div class="eventTitle">
      <div class="eventAction">${eventLabel(e)}${object}${answer ? `<span class="stepAnswer">${esc(answer)}</span>` : ''}</div>
      <div class="eventTiming">${ms ? `<time title="${tr('步骤耗时', 'Step duration')}">${esc(ms)}</time>` : ''}${jump(e)}</div>
    </div>
    ${model ? `<div class="cnNotice">${esc([model, e.data.effort].filter(Boolean).join(' '))}</div>` : ''}
    ${eventLinks(e)}
    ${guarded ? pressureWait(e) : !info ? '' : e.kind === 'delivery_note' ? journalNote(e.detail) : `<p>${diagnostic ? esc(details.has(e.id) ? diagnostic : e.data.detail) : mentions(e.detail, e.id)}</p>`}
    ${e.draftReview ? `<p>${draftReviewNote()}</p>` : ''}
  </div>`
}
function draftReviewNote() {
  return tr(
    '仍需确认可取的历史版本、辅助内容完整性、恢复结果及对应版本的验收',
    'Available versions, supporting content, recovery and final acceptance are unconfirmed',
  )
}
function proofStats(task) {
  const work = task.work
  if (!work) return ''
  const { requests, reads, revision, clipped, progress, lookup, edit, saved } = work
  const uncertain =
    edit?.kind === 'tool_started'
      ? !task.active
      : edit?.data.outcome === 'failed' && (edit.trial || edit.data.error_type === 'DraftChanged')
  const review = task.status !== 'accepted' && (work.review || uncertain)
  const receipt = work.lastEdit
  if (!requests && !review && !receipt) return ''
  const version = review ? saved : revision
  const caption = review ? tr('最近保存记录', 'Last recorded save') : tr('草稿', 'Draft')
  const last = receipt || progress || lookup
  const action = receipt
    ? stepOutcome(receipt)
    : last && draftCheck(last.data.tool) && typeof last.data.ok === 'boolean'
      ? last.data.ok
        ? tr('试检通过', 'Trial passed')
        : tr('试检未通过', 'Trial failed')
      : last?.label
  return `<div class="proofStats">
    ${requests ? `<span>${clipped ? tr('近期请求 ', 'Recent requests ') + requests : tr(`任务累计 ${requests} 次请求`, `${requests} requests in total`)}</span>` : ''}
    ${reads ? `<span>${tr('连续查阅', 'Consecutive lookups')} ${reads}</span>` : ''}
    ${version > 0 ? `<span>${caption} v${version}</span>` : version === 0 && !edit ? `<span>${tr('尚无草稿', 'No draft')}</span>` : ''}
    ${review ? `<span class="proofUpdate">${draftReviewNote()}</span>` : ''}
    ${last ? `<span class="proofUpdate">${progress ? tr('最近进展', 'Last progress') : tr('最近操作', 'Last action')} ${esc(action)} <time title="${logStamp(last.time)}">${time(last.time)}</time></span>` : ''}
  </div>`
}
function queryKey(t) {
  return -t.events.find((e) => e.kind === 'tool_call' && t.queries.counts.has(e.label)).id
}
function taskEvents(t) {
  const stepsWithNotes = t.receiptNotes
    ? [...t.events, ...t.receiptNotes].sort((a, b) => a.id - b.id)
    : t.events
  const rows = (steps = stepsWithNotes) =>
    steps.map((e, i) => logDate(e, steps[i - 1]) + stepRow(t, e, steps[i - 1])).join('')
  if (!(t.queries?.total >= 3)) return rows()
  const key = queryKey(t)
  const counts = [...t.queries.counts].map(([label, n]) => `<span>${esc(label)} ${n}</span>`).join('')
  const expanded = details.has(key)
  return `<div class="proofStats">${counts}
    <button class="eventInfo" data-detail="${key}" aria-expanded="${expanded}">
      <strong>${expanded ? tr('收起明细', 'Hide details') : tr('全部步骤', 'All steps')}</strong>${ic('next', 13)}
    </button></div>${
      expanded
        ? rows()
        : rows(
            stepsWithNotes.filter(
              (e) =>
                !['model_request', 'model_result', 'task_queued', 'tool_call'].includes(e.kind) ||
                e.detail ||
                e.modelSuccess === false ||
                (e.kind === 'tool_call' && !t.queries.counts.has(e.label)),
            ),
          )
    }`
}
function taskTarget(t, n, open) {
  const link = reference(n, open)
  if (!t.rechecks) return link
  const check = t.rechecks.get(n.key) || t.rechecks.get(n.key + '-refutation')
  const status = check?.status || tr('待复核', 'Awaiting recheck')
  const follow =
    check?.task && check.task !== t.id
      ? `<button data-focus-task="${check.task}" class="subtle" aria-label="${esc(entities.claim(n.key).id + ' ' + status)}">${esc(status)}${ic('next', 12)}</button>`
      : `<span>${esc(status)}</span>`
  return `<div class="recheck">${link}${follow}</div>`
}
function taskRow(t) {
  const key = roleTaskKey(t),
    goal = f.nodes.get(key)
  const queued = t.lease
    ? t.lease.endsWith('_wait')
    : Object.hasOwn(waitingStatus, t.status) || t.events[0]?.kind === 'route_wait'
  const executing = t.busy || t.lease === 'lean'
  const active = t.active,
    done = isDone(t),
    open = taskOpen(t),
    held = t.status === 'conditional'
  const label =
    t.status === 'running' && isManager(t.role) && goal
      ? tr('正在规划', 'Planning')
      : goal?.definition && t.status === 'proving'
        ? tr('正在实现', 'Implementing')
        : statusName[t.status] ||
          stateName[t.status] ||
          {
            running: tr('进行中', 'Active'),
            completed: tr('已完成', 'Completed'),
            released: tr('已释放', 'Released'),
            superseded: tr('已替换', 'Replaced'),
          }[t.status] ||
          ''
  const decision = isManager(t.role) ? t.events.findLast((e) => e.kind === 'conflict_resolved') : undefined
  const dispatch =
    t.key?.startsWith('dispatch:') &&
    t.events
      .filter((e) => e.kind === 'tool_call' && e.data.tool === 'task.assign' && e.data.outcome === 'success')
      .map((e) => e.data.task)
  const keys = t.batch
    ? open
      ? t.batch
      : []
    : dispatch?.length
      ? dispatch
      : decision?.data.goals || [t.groupRoot || key]
  const objects = [...new Set(keys.map((k) => f.nodes.get(run.goals[k]?.refutes || k)).filter(Boolean))]
  const count =
    t.groupGoals?.length > 1 ? tr('等 ', 'Group of ') + t.groupGoals.length + tr(' 项', ' items') : ''
  const title =
    count && t.mode
      ? t.mode === 'solo'
        ? tr('直证', 'Direct proof')
        : tr('分组证明', 'Group proof')
      : dispatch?.length && objects.length
        ? tr('分派', 'Assign')
        : goal
          ? taskVerb(t, key)
          : t.title
  const halted =
    t.halt ||
    t.status === 'paused' ||
    (t.batch && t.status === 'interrupted') ||
    t.title === tr('预算暂停', 'Budget reached') ||
    t.title === tr('额度读取失败', 'Could not read quota')
  const transferred = t.status === 'rejected' && t.events.findLast((e) => e.kind === 'rejected')?.data.handoff
  const state = queued
    ? 'queued'
    : held
      ? 'conditional'
      : active
        ? executing
          ? 'running'
          : 'handling'
        : done
          ? 'done'
          : halted
            ? 'suspended'
            : transferred
              ? 'transferred'
              : 'issue'
  const marker =
    transferred || (t.status === 'delivered' && t.work?.replanning)
      ? ic('branch', 14)
      : held
        ? ic('dependencies', 15)
        : queued
          ? ic(t.lease || t.dispatch ? 'clock' : waitingStatus[t.status] || 'clock', 14)
          : active && !executing
            ? ic(phaseIcon(t.status), 15)
            : active
              ? '<i class="spinner"></i>'
              : ic(done ? 'tick' : halted ? 'pause' : 'alert', 12)
  const parent = open && t.parent && collaboration().tasks.find((task) => task.id === t.parent)
  const actor = entities.actor(t.key === 'owner:delivery' ? 'reporter' : t.agent, t.role, t.level)
  const targets = objects.map((n) => entities.claim(n.key).id).join(tr('、', ', '))
  const result = taskResult(t, label, open)
  const receipt = t.batch && t.events.at(-1)?.data
  const waits =
    open && t.batch
      ? [
          [tr('等待 Lean', 'Waiting for Lean'), receipt?.lean_queue_ms],
          [tr('等待写入', 'Pending write'), receipt?.writer_wait_ms],
        ]
          .filter(([, ms]) => ms >= 100)
          .map(([label, ms]) => `<span>${label} ${esc(duration(ms))}</span>`)
          .join('')
      : ''
  return `<section class="task ${state}${t.lease === 'lean' ? ' lean' : ''}${focusedTask === t.id ? ' locate' : ''}" id="${t.id}">
    <i class="taskPoint" aria-hidden="true">${marker}</i>
    <div class="taskLead">
      <div class="taskLine">
        <button class="taskHeader" data-task="${t.id}" aria-expanded="${open}" aria-controls="events-${t.id}"
          aria-label="${esc([actor.label, title, targets, count].filter(Boolean).join(' '))}" aria-describedby="time-${t.id}${result ? ' result-' + t.id : ''}">
          ${entity(actor)} <b>${esc(title)}</b>
        </button>
        ${objects.length ? `<div class="taskGoal${objects.length > 1 ? ' several' : ''}">${objects.map((n) => taskTarget(t, n, open)).join('')}${count ? `<span class="taskCount">${count}</span>` : ''}</div>` : ''}
        <span class="taskMeta" id="time-${t.id}">${taskTime(t)}${ic('next', 14)}</span>
      </div>
      ${result}
      ${open && !t.batch ? proofStats(t) : ''}
      ${
        open && (!t.batch || waits)
          ? `<div class="taskSteps">${t.batch ? '' : '<span>' + (t.events.length + (t.receiptNotes?.length || 0)) + tr(' 个步骤</span>', ' steps</span>')}
        ${t.queueMs ? `<span>${tr('等待模型', 'Waiting for model')} ${esc(duration(t.queueMs))}</span>` : waits}
        ${parent ? `<button class="originTask" data-focus-task="${parent.id}">${ic('branch', 14)}${tr('来自', 'From')}${esc(parent.title)}${ic('next', 13)}</button>` : ''}
      </div>`
          : ''
      }
    </div>
    <div id="events-${t.id}" class="events" ${open ? '' : 'hidden'}>
      ${open ? taskEvents(t) : ''}
    </div>
  </section>`
}
// Mount one page of task rows. Keep the anchor by task ID as new work arrives.
const historySize = 50
function historyRows(items) {
  const rows = (page) =>
    page.map((t, i) => logDate(t.events.at(-1), page[i - 1]?.events.at(-1)) + taskRow(t)).join('')
  if (items.length <= historySize) return rows(items)
  const anchor = folds.get('historyAnchor')
  let start = anchor
    ? Math.max(
        0,
        items.findIndex((t) => t.id === anchor),
      )
    : 0
  const focus = focusedTask ? items.findIndex((t) => t.id === focusedTask) : -1
  if (focus >= 0 && (focus < start || focus >= start + historySize))
    start = Math.floor(focus / historySize) * historySize
  const end = Math.min(items.length, start + historySize)
  folds.set('historyAnchor', start ? items[start].id : null)
  const pager = historyPager(start, end, items.length, 'offset')
  return pager + rows(items.slice(start, end)) + pager
}
function historyPager(start, end, total, attr) {
  return `<div class="historyPager">
    <button data-${attr}="${Math.max(0, start - historySize)}" ${start ? '' : 'disabled'}>${ic('prev', 14)}${tr('较新', 'Newer')}</button>
    <span>${start + 1}–${end} / ${total}</span>
    <button data-${attr}="${end}" ${end === total ? 'disabled' : ''}>${tr('更早', 'Older')}${ic('next', 14)}</button>
  </div>`
}
function journalProgress(ready) {
  if (f.historical || f.integrity || (f.failure && !f.evidence && !f.receipt)) return ''
  const { evidence, receipt } = f
  const state = progressState(f, ready)
  if (!evidence && !receipt && !f.active && !(state && f.pages.includes('tree'))) return ''
  const { proved = 0, blocked = 0, pending = 0, refuted = 0 } = receipt?.counts || {}
  const total = proved + blocked + pending + refuted
  const blocker = blocked === 1 && run.delivery?.items?.find((item) => item.status === 'blocked')
  const reason = blocker && f.nodes.get(blocker.goal)?.reason
  const current =
    receipt && total
      ? tr(`已证明 ${proved}/${total}`, `Proved ${proved}/${total}`)
      : evidence?.total
        ? (evidence.current ? tr('已核验 ', 'Verified ') : tr('计划已证 ', 'Marked proved ')) +
          evidence.proved +
          '/' +
          evidence.total
        : ''
  const running = f.state === 'running'
  const label = receipt?.accepted
    ? tr('交付已验收', 'Delivery accepted')
    : running
      ? state
        ? tr('等待调度', 'Scheduling')
        : tr('运行中', 'Running')
      : state
  return `<section class="journalProgress">
    <div class="journalBrief">
      ${label ? `<strong>${esc(label)}</strong>` : ''}
      ${current ? `<span>${esc(current)}</span>` : ''}
      ${refuted ? `<span class="journalAlert">${tr('已证伪 ', 'Refuted ')}${refuted}</span>` : ''}
      ${
        reason
          ? `<button class="originTask" data-node="${esc(blocker.goal)}" data-reason-link>${tr('受阻原因', 'Blocker')}${ic('next', 12)}</button>`
          : blocked && f.tasks.some((t) => t.status === 'blocked')
            ? `<button class="originTask" data-blockers>${tr('受阻中 ', 'Blocked ')}${blocked}${ic('next', 12)}</button>`
            : blocked
              ? `<span class="journalAlert">${tr('受阻中 ', 'Blocked ')}${blocked}</span>`
              : ''
      }
    </div>
  </section>`
}
function journal() {
  const { queue, leanQueue, resources, ready, submitted, running, history, waiting, tasks } = collaboration()
  const filtered = logResults(tasks)
  const batch = focusedTask && tasks.find((t) => t.id === focusedTask)?.verifier
  if (batch) {
    focusedTask = batch
    folds.set(batch, true)
  }
  // Opening a preview row should not also expand the entire list.
  if (
    focusedTask &&
    history.some((t) => t.id === focusedTask) &&
    (folds.has('history') || history[0]?.id !== focusedTask)
  )
    folds.set('history', true)
  const heading = (
    name,
    icon,
    title,
    count,
    open,
  ) => `<button class="listToggle" data-list="${name}" aria-expanded="${open}" aria-controls="${name}List">
    ${ic(icon, 15)}${title}<b>${count}</b>${ic('next', 14)}</button>`
  const held = new Map(tasks.filter((t) => t.status === 'conditional').map((t) => [t.goal, t]))
  if (focusedTask && [...held.values()].some((t) => t.id === focusedTask)) folds.set('waiting', true)
  const past = folds.get('history') ?? !f.active,
    deps = folds.get('waiting') ?? (held.size > 0 && waiting.length <= 3)
  const setup = setupProgress()
  const queues = []
  function capacity(pool, name, items) {
    const lean = pool === 'lean',
      label = lean ? 'Lean ' : tr('模型', 'Model ')
    const live = resources?.[pool]
    // Replay has only event-derived model occupancy. Never show a live
    // resource snapshot there, or turn missing supervisor data into zero.
    if (f.historical && lean) return ''
    const recorded = f.historical || (!lean && !Object.hasOwn(run, 'resources') && run.max_agents > 0)
    const limit = recorded ? Number(run.max_agents) || 4 : live?.limit
    const used = recorded ? f.occupied : live?.running
    const known = Number.isSafeInteger(limit) && limit >= 0 && Number.isSafeInteger(used) && used >= 0
    const length = known ? Math.min(limit, 16) : 0
    const filled = limit ? Math.ceil((used * length) / limit) : 0
    const slots = Array.from({ length }, (_, i) => `<i${i < filled ? ' class="used"' : ''}></i>`).join('')
    const count =
      Number.isSafeInteger(live?.waiting) || items.length || recorded
        ? Math.max(live?.waiting ?? 0, items.length)
        : '—'
    const preview = f.historical ? 2 : 0
    if (focusedTask && items.findIndex((t) => t.id === focusedTask) >= preview) folds.set(name, true)
    const open = !!folds.get(name),
      visible = open ? items : items.slice(0, preview)
    if (items.length)
      queues.push(
        `<div id="${name}List" class="queueList" ${visible.length ? '' : 'hidden'}>${visible.map(taskRow).join('')}</div>`,
      )
    const hint = !known
      ? tr('等待资源数据', 'Waiting for resource data')
      : live
        ? [
            `${label}${tr('并发', 'concurrency')} ${lean ? run.lean_slots || tr('自动', 'Auto') : run.max_agents}`,
            `${tr('生效', 'Active')} ${limit} ${tr('使用', 'Use')} ${used} ${tr('等待', 'Waiting')} ${count}`,
            live.reason || (used > limit ? tr('等待在途任务结束', 'Waiting for active tasks to finish') : ''),
          ]
            .filter(Boolean)
            .join('\n')
        : tr('只有正在调用模型的任务占用并发名额', 'Only active model calls occupy slots')
    const title = lean ? tr('等待 Lean', 'Waiting for Lean') : tr('等待模型', 'Waiting for model')
    return `<div class="resourceRow" data-pool="${pool}"${known && used > limit ? ' data-shrinking' : ''}>
      <span class="usage" role="group" tabindex="0" aria-label="${esc(hint)}" data-hint="${esc(hint)}">
        <span class="slots" aria-hidden="true">${slots}</span>${label}${tr('占用', 'slots in use')} <b>${known ? used + ' / ' + limit : '—'}</b>
      </span>
      ${items.length > preview ? heading(name, 'clock', title, count, open) : `<span>${ic('clock', 15)}${title} <b>${count}</b></span>`}
    </div>`
  }
  const meter = f.active
    ? `<div class="capacity" role="status">
    ${capacity('model', 'queue', queue)}${capacity('lean', 'leanQueue', leanQueue)}
  </div>`
    : ''
  if (filtered) return meter + queues.join('') + filtered
  const liveTasks = running.length
    ? `<section class="parallel ongoing">
    <div class="split">${ic('branch', 15)}${tr('正在推进', 'Working')}<b>${running.length}</b></div>
    ${running.map((t) => `<div class="lane">${taskRow(t)}</div>`).join('')}
  </section>`
    : ''
  function backlog(name, items, status) {
    if (!items.length) return ''
    if (focusedTask && items.some((t) => t.id === focusedTask)) folds.set(name, true)
    const open = folds.get(name) ?? (items.length <= 3 && items.some((t) => t.dispatch))
    return `<section class="backlog">
      ${heading(name, waitingStatus[status], statusName[status], items.length, open)}
      <div id="${name}List" ${open ? '' : 'hidden'}>${open ? items.map(taskRow).join('') : ''}</div>
    </section>`
  }
  const pending = waiting.length
    ? `<section class="dependencyList">
    ${heading('waiting', 'dependencies', waiting.some((n) => n.manager) ? tr('等待推进', 'Queued') : tr('等待依赖', 'Waiting for dependencies'), waiting.length, deps)}
    <div id="waitingList" ${deps ? '' : 'hidden'}>${
      deps
        ? waiting
            .map((n) =>
              n.status === 'conditional' && held.has(n.key)
                ? taskRow(held.get(n.key))
                : `<div>
      ${reference(n)}${ic('dependencies', 14)}
      <div class="references">${n.handoff ? tr('等待交接 ', 'Awaiting handoff ') + reference(f.nodes.get(n.handoff)) : outstanding(n).map(reference).join('') || esc(n.scopeStatus)}</div>
    </div>`,
            )
            .join('')
        : ''
    }</div>
  </section>`
    : ''
  const latest = !past && !folds.has('history') && history[0]
  const older = ''
  const log = history.length
    ? `<section class="past">
    ${heading('history', 'history', run.events_truncated ? tr('近期记录（历史不完整）', 'Recent activity (incomplete history)') : tr('历史记录', 'History'), history.length, past)}
    ${latest ? taskRow(latest) : ''}
    <div id="historyList" ${past ? '' : 'hidden'}>${past ? historyRows(history) + older : ''}</div>
  </section>`
    : older
  return `<div class="timeline">${journalProgress(ready)}${meter}${f.state === 'preparing' ? setup : ''}
    ${queues.join('')}
    ${liveTasks}${backlog('submitted', submitted, 'delivered')}${backlog('ready', ready, 'ready')}
    ${pending}${log}${f.state === 'preparing' ? '' : setup}${tasks.length || waiting.length || setup || older ? '' : empty(tr('暂无运行日志', 'No events yet'))}
  </div>`
}
function focusTask(id) {
  const el = $(id)
  if (!el || !box.contains(el)) return
  const y = el.getBoundingClientRect().top - box.getBoundingClientRect().top
  box.scrollTop += y - 12 - (box.querySelector('.capacity')?.offsetHeight || 0)
}
function drawJournal() {
  const html = journal()
  if (box._html === html) return
  const old = box.querySelector('.timeline')
  const y = new Map([...box.querySelectorAll('.task')].map((t) => [t.id, t.getBoundingClientRect().top]))
  const previous = Number(old?.dataset.latest || 0),
    last = f.events.at(-1)?.id || 0
  const wasFocused = document.activeElement
  const anchor = wasFocused?.dataset.task,
    list = wasFocused?.dataset.list,
    pool = wasFocused?.parentNode?.dataset?.pool
  const top = box.scrollTop
  set('sheetBody', html)
  for (const link of box.querySelectorAll('.reportNote[data-hint] :is([data-node],[data-block])')) {
    const hint = link.closest('.reportNote').dataset.hint
    link.title = link.title ? hint + '\n' + link.title : hint
    link.setAttribute('aria-description', hint)
  }
  if (logSpot) markLogHit()
  const timeline = box.querySelector('.timeline')
  if (!timeline) return
  timeline.dataset.latest = last
  box.scrollTop = following ? 0 : top
  if (!following) {
    const area = box.getBoundingClientRect(),
      visible = (v) => v >= area.top && v < area.bottom
    const key = visible(y.get(focusedTask))
      ? focusedTask
      : last !== previous && top > 0
        ? [...y].find(([key, v]) => visible(v) && $(key))?.[0]
        : null
    if (key && $(key)) box.scrollTop += $(key).getBoundingClientRect().top - y.get(key)
  }
  const toggle = list && box.querySelector(`[data-list="${list}"]`)
  if (toggle) toggle.focus({ preventScroll: true })
  else if (pool) box.querySelector(`[data-pool="${pool}"] .usage`)?.focus({ preventScroll: true })
  if (anchor) $(anchor)?.querySelector('.taskHeader')?.focus({ preventScroll: true })
  if (!old || last === previous || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const ease = { duration: 310, easing: 'cubic-bezier(.2,.75,.25,1)' }
  for (const el of timeline.querySelectorAll('.task')) {
    const before = y.get(el.id)
    if (before == null)
      el.animate(
        [
          { opacity: 0, transform: 'translateY(-5px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        ease,
      )
    else {
      const dy = before - el.getBoundingClientRect().top
      if (dy && Math.abs(dy) < box.clientHeight)
        el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0)' }], ease)
    }
  }
  for (const row of timeline.querySelectorAll('[data-entry]')) {
    if (Number(row.dataset.entry) > previous) row.classList.add('arriving')
  }
}
// Link only explicit, unambiguous identifiers in report code spans. Keep the
// original wording and number in the adjacent title column.
function reportCode(key) {
  const claim = (mentionCache ??= mentionIndex()).claims.get(key)
  const b = lib?.byName.get(key)
  if (claim === null || b === null) return
  const target =
    claim && (claim.key === key || claim.decl === key)
      ? `data-node="${esc(claim.key)}"`
      : b && `data-block="${esc(b.id)}"`
  if (target) return `<button class="reportCode" ${target}><code>${esc(key)}</code></button>`
}
function reportMarkdown() {
  return chatMarkdown(
    f.nodes,
    {
      entities,
      lib,
      tasks: collaboration().tasks,
      reference,
      blockLink,
      actorRef,
      earlier: references?.claim,
      code: reportCode,
    },
    esc,
  )
}
function journalNote(text) {
  const hint =
    through != null
      ? tr('查看回放时的命题', 'View claim at replay time') + ' ' + logStamp(f.events.at(-1).time)
      : run.events_truncated
        ? tr('查看当前命题', 'View current claim')
        : tr(
            '查看当前命题，点记录时间可回放当时状态',
            'View the current claim. Select the event time to replay its original state.',
          )
  return `<div class="chatBody reportNote" data-hint="${esc(hint)}">${reportMarkdown()(text)}</div>`
}
function report() {
  const note = localText(f.note || f.detail || '')
  const render = reportMarkdown()
  const body = `<div class="chatBody reportNote">${render(note)}</div>`
  return `${note ? sectionTitle('journal', tr('交付说明', 'Delivery notes')) + body : ''}
    ${f.scope?.assumptions ? sectionTitle('book', tr('允许的假设', 'Allowed assumptions')) + `<div class="chatBody">${render(f.scope.assumptions)}</div>` : ''}
    ${sectionTitle('shield', tr('验收范围', 'Verification scope'))}<p>${run.validation === 'lean' ? tr('Lean 声明与实际引用 未复核原文语义', 'Lean declarations and references source meaning not reviewed') : tr('Lean 核验、实际引用及原文复核', 'Lean verification, proof references and source review')}</p>
    ${sectionTitle('target', tr('委托的命题', 'Requested claim'))}<div class="references">${f.targets.map((k) => reference(f.nodes.get(k))).join('')}</div>`
}
function info(n, assigned, planner) {
  const original = n.reused ? n.source : origin(n)
  const lines = original?.match(sourceLocation)
  const fields = [
    [
      n.definition ? tr('实现者', 'Implementer') : tr('证明者', 'Prover'),
      assigned.map((t) => actorRef(t)).join(' '),
    ],
    [tr('规划任务', 'Planning task'), planner && !n.manager ? actorRef(planner) : ''],
    [tr('原文', 'Original'), esc(lines?.[1] === '论文' ? tr('论文', 'Paper') : lines?.[1] || original)],
    [tr('行号', 'Line'), esc(lines?.[2])],
    [tr('Lean 文件', 'Lean file'), esc(n.file)],
    [tr('声明名', 'Declaration name'), esc(n.decl)],
  ].filter(([, value]) => value)
  if (!fields.length) return ''
  return `<section class="sources">${sectionTitle('info', tr('信息', 'Details'))}<dl>
    ${fields.map(([name, value]) => `<dt>${name}</dt><dd${name === tr('声明名', 'Declaration name') ? ' dir="ltr"' : ''}>${value}</dd>`).join('')}
  </dl></section>`
}
function relation(icon, title, links) {
  return links.length
    ? `<section class="relation">${sectionTitle(icon, title)}<div class="references">${links.join('')}</div></section>`
    : ''
}
function proofBlock(n) {
  if (!n || f.integrity || !['accepted', 'refuted'].includes(n.status)) return
  const b = lib?.byGoal.get(n.status === 'refuted' ? n.key + '-refutation' : n.key)
  if (b && !b.restricted && !b.stale && ['accepted', 'verified'].includes(b.status)) return b
}
stage.addEventListener(
  'toggle',
  (e) => {
    const id = e.target.dataset.readProof
    if (id && e.target.open) {
      const b = proofBlock(current())
      if (b?.id === id) readBlock(b)
    }
  },
  true,
)
function proofOutline(n, delivery = false) {
  const b = proofBlock(n)
  if (!b || n.definition || (!delivery && (n.via || n.steps?.length) && !b.mathlib_refs?.length)) return ''
  const positive = n.status === 'accepted'
  const route = positive && (n.via || n.steps?.[0])
  const links =
    delivery && positive
      ? n.children
          .slice(0, 4)
          .map((k) => reference(f.nodes.get(k)))
          .join('')
      : ''
  // An older verified file may have neither a plan nor a recorded dependency list.
  // Show literal source only, without treating tactic text as evidence of a call.
  let example = ''
  const needsSource =
    !f.historical && !route && !links && !b.mathlib_refs?.length && f.targets.includes(n.key)
  if (needsSource) {
    if (!delivery) readBlock(b)
    const source = contents.get(b.id)?.code || ''
    const proof = source.match(/:=\s*by\b([\s\S]+)/u)?.[1]?.trim()
    if (proof)
      example = `<pre dir="ltr"><code>${syntax(proof.split('\n', 3).join('\n').slice(0, 160))}</code></pre>`
  }
  const read = `<button class="subtle" data-block="${esc(b.id)}">${ic('lean', 15)}${positive ? tr('查看 Lean 证明', 'Read Lean proof') : tr('查看否定证明', 'Read refutation')}</button>`
  const title = delivery && route ? tr('证明路线', 'Proof plan') : tr('证明依据', 'Proof sources')
  const body = `${delivery && route ? '<p>' + mentions(mathSummary(route, 140)) + '</p>' : ''}
    ${links ? '<div class="references">' + links + '</div>' : ''}
    ${example}
    ${
      b.mathlib_refs?.length
        ? '<div class="resultSources">Mathlib ' +
          b.mathlib_refs
            .slice(0, 3)
            .map((ref) => `<code>${esc(ref)}</code>`)
            .join(' ') +
          '</div>'
        : ''
    }`
  if (delivery && !route)
    return `<details class="proofOutline" data-reading="proof-${esc(n.key)}" ${needsSource ? `data-read-proof="${esc(b.id)}"` : ''}>
    <summary class="planHeading">${ic('next', 14)}${title}${read}</summary>${body}
  </details>`
  return `<section class="proofOutline">
    <div class="planHeading">${sectionTitle('route', title)}${read}</div>${body}
  </section>`
}
function planView(n) {
  if (!n.via && !n.steps?.length && !n.routes.length && !n.issues.length) return ''
  const steps = (list) =>
    list?.length
      ? `<ol class="planSteps">${list.map((s) => `<li><p>${mentions(s)}</p></li>`).join('')}</ol>`
      : ''
  const older = n.routes.length
    ? `<details class="priorPlans" data-key="${esc(n.key)}">
    <summary>${tr('历史方案', 'Previous plans')} ${n.routes.length} ${tr('版', 'versions')} ${ic('down', 14)}</summary>
    ${[...n.routes]
      .reverse()
      .map(
        (r) => `<section>
      <strong>v${esc(r.version)}</strong>
      <p>${mentions(r.via)}</p>${steps(r.steps)}${prosePair([r.via, ...(r.steps || []), r.reason], renderText)}
      <div class="references">${r.children.map((k) => reference(f.nodes.get(k))).join('')}</div>
      ${r.reason ? `<p class="reason">${tr('调整原因　', 'Reason for revision ')}${mentions(r.reason)}</p>` : ''}
    </section>`,
      )
      .join('')}
  </details>`
    : ''
  return `<section class="planView">
    <div class="planHeading">
      ${sectionTitle('route', n.definition ? tr('实现方案', 'Implementation plan') : tr('证明路线', 'Proof plan'))}
      ${(n.version && n.manager) || n.routes.length ? `<span>v${esc(n.version)}</span>` : ''}
      ${n.manager ? '<div class="scopeState" id="nodeManager"></div>' : ''}
    </div>
    ${n.issues
      .map(
        (issue) => `<div class="planIssue">
      <div class="references">${ic('alert', 15)}${tr('问题反馈', 'Reported issue')} ${reference(f.nodes.get(issue.source))}</div>
      ${issue.detail ? `<p>${mentions(issue.detail)}</p>` : ''}
    </div>`,
      )
      .join('')}
    ${n.via ? `<p>${mentions(n.via)}</p>` : ''}
    ${steps(n.steps)}${prosePair([n.via, ...(n.steps || []), n.reason, ...n.issues.map((i) => i.detail)], renderText)}${older}
  </section>`
}
// Trace the unfiltered verification evidence. A graph filter must never turn a
// hidden dependency into an accepted one. Only enumerate paths for the open leaf.
let traceState = {}
function conditionDetails(n) {
  const sub = (explorer?.indexFor(f) ?? proofIndex(f)).trace(n.key)
  if (n.verdict !== 'conditional' && !sub.direct.length) return ''
  const { leaves } = sub
  if (traceState.run !== run.id || traceState.key !== n.key) {
    const old = params.get('view') === 'trace' && params.get('focus') === n.key
    traceState = { run: run.id, key: n.key, open: old, leaf: (old && params.get('premise')) || '', limit: 6 }
  }
  const status =
    n.status === 'applying'
      ? tr('Lean 正在核验完整证明。', 'Lean Verifying the full proof.')
      : n.status === 'blocked'
        ? tr('依赖受阻', 'Dependency blocked')
        : !sub.direct.length
          ? tr('等待正式核验', 'Awaiting verification')
          : sub.actual
            ? tr('核验前提', 'Required premises')
            : tr('规划依赖', 'Planned dependencies')
  const leaf = traceState.leaf
  const row = (key) => {
    const item = f.nodes.get(key)
    if (!item) return ''
    const active = key === leaf,
      concluded = !leaves.includes(key)
    let info = ''
    if (active) {
      const { paths, count } = sub.paths(key, traceState.limit)
      const evidence = {
        mixed: tr('核验前提与规划依赖', 'Premises and dependencies'),
        recorded: tr('核验前提', 'Required premises'),
        planned: tr('规划依赖', 'Planned dependencies'),
      }[sub.source(key)]
      info = concluded
        ? `<div class="traceSummary">${tr('前提已通过或移出路线', 'Premises proved or removed from plan')}<button data-trace-update>${tr('更新', 'Update')}</button></div>`
        : `<div class="traceSummary">${evidence} ${count === Number.MAX_SAFE_INTEGER ? '≥ ' : ''}${count} ${tr('条路径', ' paths')}</div>
        ${paths
          .map(
            (path) =>
              `<div class="pxPath">${path
                .map((k, i) => {
                  const ref = entities.claim(k)
                  return `<button data-node="${esc(k)}" data-path="${esc(path.slice(0, i + 1).join('/'))}" title="${esc(ref.fullLabel || ref.label)}">${esc(ref.id)}</button>`
                })
                .join(ic('next', 12))}</div>`,
          )
          .join('')}
        ${count > paths.length ? tr('<button class="pxDetail" data-more-paths>更多路径</button>', '<button class="pxDetail" data-more-paths>More paths</button>') : ''}`
    }
    return `<div><button class="traceLeaf" data-leaf="${esc(key)}" aria-expanded="${active}">${entity(entities.claim(key))}<small>${esc(nodeStatus(item))}</small>${ic('down', 13)}</button>
      ${active ? `<div class="traceInfo">${info}<button class="pxDetail" data-node="${esc(key)}">${tr('命题详情', 'Claim')} ${ic('next', 13)}</button></div>` : ''}</div>`
  }
  const resolved = leaf && f.nodes.has(leaf) && !leaves.includes(leaf)
  return `<div class="conditionNote">
    <p>${status}</p>
    <div class="references">${sub.direct.map((k) => reference(f.nodes.get(k))).join('')}</div>
    ${
      leaves.length || resolved
        ? `<details class="nodeTrace" data-key="${esc(n.key)}" ${traceState.open ? 'open' : ''}>
      <summary>${tr('所有未证明叶子依赖', 'Unproved leaves')} <span>${leaves.length}</span>${ic('down', 14)}</summary>
      ${traceState.open ? (resolved ? row(leaf) : '') + leaves.map(row).join('') : ''}</details>`
        : ''
    }
  </div>`
}
function nodeView(n) {
  if (!n) return empty(tr('该时刻暂无此命题', 'Claim unavailable at this point'))
  const index = explorer?.indexFor(f) ?? proofIndex(f)
  const usedBy = [],
    checkedBy = []
  for (const key of index.parents.get(n.key) || []) {
    const caller = f.nodes.get(key)
    if (caller.group) continue
    if (index.checks.get(key)?.includes(n.key)) checkedBy.push(caller)
    else usedBy.push(caller)
  }
  const code = lib?.byGoal.get(n.key)
  const sources =
    code && !code.stale && !code.restricted
      ? [...new Set(code.refs.map((edge) => lib.byId.get(edge.id)))].filter(
          (b) => b && !b.stale && !b.goals.length && !b.owners?.length && !b.reused,
        )
      : []
  const summary = `<section class="goalText">${sectionTitle('target', tr('目标', 'Goal'))}
    <div class="prose chatBody" data-quote-claim="${esc(n.key)}">${statementBody(n.statement)}</div>${prosePair([n.originalStatement], statementBody)}</section>`
  return `${summary}
    ${n.archived ? tr('<p class="warning">旧方案 · 已移出当前证明树</p>', '<p class="warning">Previous plan · Removed from current proof</p>') : ''}
    ${n.reason ? `<p class="warning" data-reason tabindex="-1">${mathText(messageText(localText(n.reason)), esc)}</p>` : ''}
    ${!n.archived && (n.verdict === 'conditional' || (page === 'goals' && n.children.length)) ? conditionDetails(n) : ''}
    ${
      !n.group
        ? `<section class="statement">
      ${signature({ ...n, reader: true }, n.header)}
      ${n.modules.map((m, i) => signature({ ...m, key: n.key }, m.header, 'module' + i)).join('')}
      ${n.negative ? sectionTitle('alert', tr('否定命题', 'Negation')) + signature({ ...n, file: tr('Lean 声明', 'Lean declaration') }, n.negative, 'copyNegative') : ''}
    </section>`
        : ''
    }
    ${planView(n)}
    ${proofOutline(n)}
    <div class="relations">${relation(
      'alert',
      tr('反例检验', 'Counterexample check'),
      (n.checks || []).map((c) => reference(f.nodes.get(c))),
    )}${relation('alert', tr('检验对象', 'Tested claim'), checkedBy.map(reference))}
      ${relation(
        'lean',
        tr('外部源码引用', 'External source references'),
        sources.map((b) => blockLink(b)),
      )}
      ${relation('dependencies', n.children.some((c) => f.nodes.get(c)?.definition) ? tr('本层依赖', 'Direct') : tr('依赖命题', 'Depends'), n.children.map((c) => reference(f.nodes.get(c))).filter(Boolean))}${relation('shared', usedBy.some((t) => t.definition) ? tr('使用此项', 'Used') : tr('用于证明', 'Used'), usedBy.map(reference))}</div>
    ${references ? references.citations(n.key, n.source) : ''}
    ${n.reused ? info(n, []) : '<div id="nodeInfo"></div>'}`
}
// Actor links need the entire event prefix. Paint the statement and proof
// first, then fill only the two link slots, even if the reader changed nodes.
function nodeLinks(n) {
  if (!n || !$('nodeInfo')) return
  if (!board && f.events.length > 20000 && !pendingFlow) {
    const steps = (pendingFlow = flowSteps(run, f, 4096))
    function resume() {
      if (steps !== pendingFlow) return
      if (!f || dialog !== 'node') {
        pendingFlow = undefined
        return
      }
      if (!board) {
        const result = steps.next()
        if (!result.done) {
          setTimeout(resume, 0)
          return
        }
        board = result.value
      }
      pendingFlow = undefined
      nodeLinks(f.nodes.get(keyInSheet))
    }
    requestAnimationFrame(() => setTimeout(resume, 0))
  }
  const ready = !!board || !pendingFlow
  const planner = ready && relatedTasks(n.key, 'manager').at(-1)
  if ($('nodeManager')) {
    const actor = planner ? actorRef(planner) : entity(entities.actor('manager', 'manager', n.level))
    set('nodeManager', actor + `<span>${esc(n.scopeStatus)}</span>`)
  }
  set('nodeInfo', info(n, ready ? relatedTasks(n.key) : [], planner))
}
let shelf
const claimTabs = {
  all: tr('全部', 'All'),
  blocked: tr('受阻中', 'Blocked'),
  accepted: tr('标记已证', 'Marked proved'),
  conditional: tr('条件证明', 'Conditional'),
  refuted: tr('已证伪', 'Refuted'),
  pending: tr('未证明', 'Open'),
  definition: tr('定义', 'Definition'),
}
if (
  languageView.shelf &&
  Object.hasOwn(claimTabs, languageView.shelf.tab) &&
  typeof languageView.shelf.query === 'string'
) {
  shelf = {
    run: languageView.run,
    query: languageView.shelf.query.slice(0, 256),
    tab: languageView.shelf.tab,
    common: !!languageView.shelf.common,
    limit: 50,
  }
}
function showBlocked() {
  if (!f.tasks.some((t) => t.status === 'blocked')) return openSheet('journal', '', { link: true })
  if (page !== 'tree' && f.pages.includes('tree')) selectStage('tree')
  shelf = { run: run.id, query: '', tab: 'blocked', limit: 50, common: false }
  openSheet('claims', '', { top: 0, link: true })
}
function showClaims() {
  if (shelf?.run !== run.id) shelf = { run: run.id, query: '', tab: 'all', limit: 50, common: false }
  const index = explorer?.indexFor(f) ?? proofIndex(f)
  if (!$('proofQuery')) {
    set(
      'sheetBody',
      `<div class="shelfControls"><label class="sheetSearch">${ic('search', 17)}
      <input id="proofQuery" type="search" maxlength="256" autocomplete="off" aria-label="${tr('搜索命题', 'Search claims')}" placeholder="${tr('编号、名称、陈述或声明', 'ID, name, statement or declaration')}">
      <small id="claimCount" aria-live="polite"></small></label>
      <div class="pmFilters" role="group" aria-label="${tr('命题筛选', 'Filter claims')}">${Object.entries(
        claimTabs,
      )
        .map(([key, text]) => `<button data-claim-tab="${key}">${text}</button>`)
        .join('')}
        <button id="claimShared" aria-label="${tr('共用依赖', 'Shared dependency')}" title="${tr('共用依赖', 'Shared dependency')}">${ic('shared', 16)}</button></div></div>
      <div id="claimResults"></div>`,
    )
    const input = $('proofQuery')
    input.value = shelf.query
    const refresh = () => {
      shelf.limit = 50
      box.scrollTop = 0
      showClaims()
    }
    input.oninput = (e) => {
      if (!e.isComposing) {
        shelf.query = input.value
        refresh()
      }
    }
    input.oncompositionend = () => {
      if (shelf.query !== input.value) {
        shelf.query = input.value
        refresh()
      }
    }
    box.querySelector('.pmFilters').onclick = (e) => {
      const button = e.target.closest('button')
      if (!button) return
      if (button.id === 'claimShared') shelf.common = !shelf.common
      else shelf.tab = button.dataset.claimTab
      refresh()
    }
    $('claimResults').onclick = (e) => {
      if (!e.target.closest('[data-more-claims]')) return
      const before = shelf.limit
      shelf.limit += 50
      showClaims()
      $('claimResults').children[before]?.focus({ preventScroll: true })
    }
  }
  if ($('proofQuery').value !== shelf.query && !$('proofQuery').matches(':focus'))
    $('proofQuery').value = shelf.query
  const { query, tab, limit } = shelf,
    tokens = words(query),
    formula = formulaMatch(query, esc),
    hl = formula?.mark || marker(query, esc),
    q = fold(query.trim())
  for (const b of box.querySelectorAll('[data-claim-tab]')) {
    if (b.dataset.claimTab === 'accepted' && b.textContent !== claimCountLabel(f))
      b.textContent = claimCountLabel(f)
    b.setAttribute('aria-pressed', String(b.dataset.claimTab === tab))
  }
  box.querySelector('[data-claim-tab="blocked"]').hidden =
    tab !== 'blocked' && !f.tasks.some((t) => t.status === 'blocked')
  $('claimShared').hidden = index.roots.length < 2
  $('claimShared').setAttribute('aria-pressed', String(shelf.common))
  const shared = shelf.common && !$('claimShared').hidden
  const common = new Set()
  if (shared) {
    const seen = new Set()
    for (const root of index.roots) {
      const branch = new Set([root])
      for (const key of branch) {
        if (seen.has(key)) common.add(key)
        seen.add(key)
        for (const child of index.children.get(key) || []) branch.add(child)
      }
    }
  }
  const rows = [],
    hits = new Map()
  for (const [key, n] of f.nodes) {
    if (n.archived && !q && tab !== 'refuted') continue
    if (n.group || (shared && !common.has(key))) continue
    if (
      tab === 'blocked'
        ? n.status !== 'blocked'
        : tab === 'all'
          ? n.definition && !q
          : tab !== (n.definition ? 'definition' : claimBucket(n))
    )
      continue
    const ref = entities.claim(key),
      label = ref.fullLabel || ref.label
    if (
      q &&
      !matches(
        tokens,
        ref.id,
        label,
        key,
        n.decl,
        n.statement,
        ref.originalLabel,
        parallelText(n.originalStatement),
      )
    )
      continue
    if (q && fold(ref.id) === q) rows.unshift(key)
    else rows.push(key)
  }
  if (formula) rows.sort((a, b) => hits.get(b).score - hits.get(a).score)
  if (shared && !q) rows.sort((a, b) => index.parents.get(b).length - index.parents.get(a).length)
  $('claimCount').textContent = rows.length + tr(' 项', ' items')
  const html = rows
    .slice(0, limit)
    .map((key) => {
      const n = f.nodes.get(key),
        ref = entities.claim(key),
        label = ref.fullLabel || ref.label
      const detail =
        q &&
        [n.decl, key, n.statement, parallelText(n.originalStatement)].find(
          (s) => s && tokens.some((t) => matches([t], s)),
        )
      const description = detail
        ? hl(excerpt(detail, tokens, 68))
        : tab === 'blocked' && n.reason
          ? shortText(localText(n.reason), 80)
          : shared
            ? index.parents.get(key).length + tr(' 处引用', ' uses')
            : esc(n.decl || n.key)
      const status = nodeStatus(n),
        tone = n.active ? 'busy' : n.status === 'blocked' ? 'blocked' : claimBucket(n)
      return `<button class="claimResult" data-node="${esc(key)}" title="${esc(n.statement)}">
      <span>${entity({ ...ref, label }, hl)}<small>${n.archived ? tr('旧方案 ', 'Previous plan ') : n.countercheck ? tr('反例检验 ', 'Counterexample check ') : ''}${description}</small></span>
      <span class="claimStatus" data-tone="${tone}" title="${esc(status)}">${n.active ? '<i class="spinner"></i>' : ''}<span>${esc(status)}</span></span>
      ${ic('next', 15)}</button>`
    })
    .join('')
  set(
    'claimResults',
    html +
      (rows.length > limit
        ? tr(
            '<button class="pxDetail" data-more-claims>显示更多</button>',
            '<button class="pxDetail" data-more-claims>Show more</button>',
          )
        : '') ||
      empty(
        q
          ? tr('无匹配命题', 'No matching claims')
          : tab === 'blocked'
            ? tr('暂无受阻项', 'No blocked claims')
            : tab === 'definition'
              ? tr('暂无定义', 'No definitions')
              : tab === 'refuted'
                ? tr(
                    '暂无已证伪命题。否定检验的尝试见运行日志。',
                    'No refuted claims. See the log for negation checks.',
                  )
                : tr('暂无命题', 'No claims yet'),
      ),
  )
}
function updateSelection() {
  const open = !rail.hidden
  $('references')?.setAttribute('aria-expanded', String(open && dialog === 'references'))
  const inClaims = dialog === 'claims' || dialog === 'node'
  $('claims').setAttribute('aria-expanded', String(open && inClaims))
  logButton()
  $('journal').setAttribute('aria-expanded', String(open && dialog === 'journal'))
  $('library').setAttribute('aria-expanded', String(open && inLibrary()))
  $('ownerChat')?.setAttribute('aria-expanded', String(open && dialog === 'intro'))
  $('pick').setAttribute('aria-expanded', String($('guide').open))
  markReading()
}
function markReading() {
  const reading = diagram?.buttons.get(!rail.hidden && dialog === 'node' ? keyInSheet : diagram.inspected)
  if (diagram && diagram.reading !== reading) {
    diagram.reading?.removeAttribute('aria-pressed')
    if (reading) reading.setAttribute('aria-pressed', 'true')
    diagram.reading = reading || null
  }
}
const canWiden = () => dialog === 'intro' || inLibrary() || dialog === 'references'
function wideButton() {
  $('wide').hidden = compact.matches || !canWiden()
  $('wide').title = wide ? tr('恢复分栏', 'Restore split view') : tr('放大阅读', 'Expand')
  $('wide').setAttribute('aria-label', $('wide').title)
  $('wide').setAttribute('aria-pressed', String(wide))
  set('wide', ic(wide ? 'narrow' : 'widen', 16))
}
function refreshSheet() {
  updateSelection()
  if (
    run &&
    (inLibrary() ||
      (dialog === 'search' && f?.historical) ||
      dialog === 'journal' ||
      dialog === 'claims' ||
      (dialog === 'references' && f?.tasks.some((n) => n.negativeCase)) ||
      dialog === 'node' ||
      dialog === 'report' ||
      dialog === 'owner' ||
      page === 'result' ||
      page === 'goals')
  )
    fetchLibrary()
  if (dialog) {
    const n = f?.nodes.get(keyInSheet)
    const b = currentBlock()
    const title = {
      intro: ['chat', tr('Pilot 对话', 'Pilot chat')],
      claims: ['layers', tr('命题库', 'Claims')],
      references: ['book', tr('文献库', 'Papers')],
      journal: ['journal', tr('运行日志', 'Logs')],
      node: ['target', tr('命题详情', 'Claim')],
      library: ['library', tr('Lean 库', 'Lean')],
      block: ['lean', tr('声明详情', 'Declaration')],
      proof: ['lean', tr('完整代码', 'Source')],
      report: ['shield', tr('核验详情', 'Verification')],
      pick: ['goal', tr('选择项目', 'Projects')],
      search: ['search', tr('搜索结论', 'Search results')],
    }[dialog]
    const state = n ? tag(nodeStatus(n), verdictIcon[n.status] || '', n.verdict) : ''
    set(
      'heading',
      dialog === 'node' && n
        ? entity(entities.claim(n.key)) + state
        : b
          ? entity(b.label)
          : ic(title[0], 19) + title[1],
    )
    wideButton()
    const prev = historyStack.at(-1)
    const backToShelf = dialog === 'references' && keyInSheet
    $('back').hidden = !prev && !backToShelf && dialog !== 'node' && (!inLibrary() || dialog === 'library')
    $('back').title =
      prev?.type === 'references' || (!prev && backToShelf)
        ? prev?.reference?.label || tr('返回文献库', 'Back to papers')
        : prev
          ? tr('返回', 'Back')
          : dialog === 'node'
            ? tr('返回命题库', 'Back to claims')
            : tr('返回 Lean 库', 'Back to Lean')
    $('back').innerHTML = ic('prev')
    $('back').setAttribute('aria-label', $('back').title)
    $('close').innerHTML = ic('close')
    $('close').title = tr('关闭侧栏', 'Close sidebar')
    $('close').setAttribute('aria-label', tr('关闭侧栏', 'Close sidebar'))
    if (dialog === 'intro') {
      if (currentOpening) {
        set('sheetBody', '<div id="dialogueStops">' + dialogueStops(opening, through, ic, esc) + '</div>')
      } else if (!box.querySelector('#pilotPanel')) {
        set('sheetBody', introduction(run.intro, ic, esc, renderText))
        syncIntroduction(box, null)
      }
    }
    if (dialog === 'claims') showClaims()
    if (dialog === 'journal') drawJournal()
    if (dialog === 'references') references?.mount(keyInSheet)
    if (dialog === 'node') {
      const previous = box.querySelector('.priorPlans[open]')?.dataset.key
      set('sheetBody', nodeView(n))
      nodeLinks(n)
      const history = box.querySelector('.priorPlans')
      if (history && history.dataset.key === previous) history.open = true
    }
    if (dialog === 'report')
      set(
        'sheetBody',
        f?.pages.includes('result') ? report() : empty(tr('暂无交付记录', 'No delivery record')),
      )
    if (dialog === 'library') showLibrary()
    if (dialog === 'proof' || dialog === 'block') set('sheetBody', libraryWarning() + blockBody(b))
  }
  loadDefinitions()
  if (restoreTop != null && (lib || dialog === 'claims') && !box.querySelector('.mutedLoad')) {
    box.scrollTop = restoreTop
    restoreTop = null
  }
}
function sheetPosition() {
  return {
    type: dialog,
    ...(dialog === 'journal' &&
      !logTools.hidden && {
        log: {
          run: run.id,
          through,
          metric: logTools.querySelector('select').value,
          query: logQuery(),
          page: logPage,
          spot: logSpot,
          top: logTop,
        },
      }),
    key: keyInSheet,
    top: box.scrollTop,
    task: focusedTask,
    wide,
    fileMode,
    ownerTop: $('ownerList')?.scrollTop,
    filters: dialog === 'library' ? { ...filters, folds: new Map(filters.folds) } : null,
    expanded: [...box.querySelectorAll('details')].map((el) => el.open),
  }
}
function openSheet(type, key = '', opts = {}) {
  const same = dialog === type && keyInSheet === key
  if (type === 'node' && page === 'tree' && !opts.restore && !opts.initial) {
    if (hoverKey === key) highlight(null)
    explorer?.select(key, opts.path)
  }
  if (!dialog) focusBefore = opener || document.activeElement
  if (dialog === 'library') filters.top = box.scrollTop
  if (!opts.back && !opts.keepTrail) {
    if (opts.link && dialog && (!same || opts.reference || (opts.task && opts.task !== focusedTask))) {
      historyStack.push(sheetPosition())
      if (historyStack.length > 24) historyStack.shift()
    } else if (!opts.link) historyStack.length = 0
  }
  if (!logTools.hidden && (type !== 'journal' || opts.task || opts.initial || opts.log)) resetLog()
  dialog = type
  if (f?.failure) renderAlert()
  keyInSheet = key
  copyString = ''
  if (opts.filters) filters = opts.filters
  const readingIntro = type === 'intro' && matchMedia('(max-width:820px)').matches
  wide = canWiden() && (opts.wide ?? (readingIntro || wide))
  fileMode = !!opts.fileMode
  restoreTop = opts.top ?? (dialog === 'library' ? filters.top : null)
  if (rail.hidden && manual && $('map') && diagram) {
    $('map').fullView = {
      width: diagram.usableWidth,
      height: diagram.usableHeight,
      run: run.id,
      camera: mapCamera(),
    }
  }
  rail.className = type + (wide ? ' wide' : '')
  splitter.show()
  focusedTask = opts.task || ''
  if (type === 'journal' && opts.log) {
    if (opts.log.run === run?.id && opts.log.through === through) filterJournal(opts.log.metric, opts.log)
    else focusedTask = ''
  }
  following = !focusedTask && !opts.back
  if (focusedTask) {
    folds.set(focusedTask, true)
    if (collaboration().history.some((t) => t.id === focusedTask)) folds.set('history', true)
  }
  if (!same && type !== 'node') box.scrollTop = 0
  if (run && page === 'tree' && type === 'node' && $('explorer')) {
    explorer.draw()
    refreshSheet()
  } else if (run && page === 'tree') render()
  else refreshSheet()
  if (opts.expanded?.length)
    box.querySelectorAll('details').forEach((el, i) => (el.open = !!opts.expanded[i]))
  if (opts.top != null && (restoreTop == null || type === 'journal')) {
    restoreTop = null
    box.scrollTop = opts.log?.spot && !logSpot ? logTop : opts.top
  } else if (focusedTask && !opts.back) focusTask(focusedTask)
  else if (!same && !opts.back && type !== 'library' && !(type === 'journal' && (playing || f?.active)))
    box.scrollTop = 0
  if (type === 'claims') $('proofQuery').focus({ preventScroll: true })
  else if (!opts.initial)
    (focusedTask ? $(focusedTask)?.querySelector('.taskHeader') : $('close'))?.focus({ preventScroll: true })
  if (run) updateURL()
}
function closeSheet(reflow = true) {
  if (!dialog) return
  if (dialog === 'library') filters.top = box.scrollTop
  wide = fileMode = false
  restoreTop = null
  if (!logTools.hidden) resetLog()
  dialog = keyInSheet = copyString = focusedTask = ''
  if (f?.failure) renderAlert()
  historyStack.length = 0
  splitter.hide()
  rail.className = ''
  set('sheetBody', '')
  if (reflow && run) {
    if (page === 'tree') render()
    else refreshSheet()
    updateURL()
    if (focusBefore?.isConnected) focusBefore.focus({ preventScroll: true })
  }
}
function togglePanel(type) {
  if (dialog === type && rail.hidden) {
    splitter.show()
    updateSelection()
  } else if (dialog === type) splitter.dismiss()
  else openSheet(type)
}
function toggleTask(id, open) {
  const task = collaboration().tasks.find((t) => t.id === id)
  if (!task) return
  const top = $(id).getBoundingClientRect().top
  following = false
  const next = open ?? !taskOpen(task)
  folds.set(id, next)
  if (next || focusedTask === id) focusedTask = next ? id : ''
  drawJournal()
  updateURL()
  box.scrollTop += $(id).getBoundingClientRect().top - top
}
function stopFollowing() {
  if (dialog === 'journal' && following) {
    following = false
  }
}
box.addEventListener('wheel', stopFollowing, { passive: true })
box.addEventListener('click', (e) => {
  const button = e.target.closest(
    '.nodeTrace summary,button[data-leaf],[data-more-paths],[data-trace-update]',
  )
  if (!button) return
  e.preventDefault()
  const { leaf } = button.dataset
  if (leaf || button.hasAttribute('data-trace-update')) {
    traceState.leaf = traceState.leaf === leaf ? '' : leaf || ''
    traceState.limit = 6
  } else if (button.hasAttribute('data-more-paths')) traceState.limit += 6
  else traceState.open = !traceState.open
  const top = box.scrollTop
  refreshSheet()
  box.scrollTop = top
  const next = box.querySelector(leaf ? 'button[data-leaf="' + CSS.escape(leaf) + '"]' : '.nodeTrace summary')
  next?.focus({ preventScroll: true })
})
box.addEventListener(
  'toggle',
  (e) => {
    if (e.target.matches('details.setupLog')) folds.set(e.target.dataset.fold, e.target.open)
  },
  true,
)
box.addEventListener('touchmove', stopFollowing, { passive: true })
document.addEventListener('keydown', (e) => {
  if (
    (e.metaKey || e.ctrlKey) &&
    !e.altKey &&
    !e.isComposing &&
    !document.querySelector('dialog[open],:popover-open')
  ) {
    if (e.key.toLowerCase() === 'k') {
      e.preventDefault()
      showGuide()
    }
  }
  if (e.key === 'Escape' && dialog && !document.querySelector('dialog[open],:popover-open')) {
    if (!e.defaultPrevented && !splitter.cancel()) {
      if (dialog === 'claims' && historyStack.length) actions.back()
      else splitter.dismiss()
    }
    e.preventDefault()
  } else if (
    e.key === 'Escape' &&
    !e.defaultPrevented &&
    !dialog &&
    !document.querySelector('dialog[open],:popover-open') &&
    !e.target.closest('input,textarea,[contenteditable]')
  ) {
    clearMap()
  }
  if (
    rail.contains(e.target) &&
    ['PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)
  )
    stopFollowing()
})
// Load the published Lean index once. Read source bodies on demand.
let inventory = null,
  lib = null,
  libVersion = 0,
  libLoading = false,
  libFailed = false,
  libRequest = 0,
  lastRead = 0
let libValidator = {},
  libRetry = 0,
  libFailures = 0,
  goalPreview = null
let filters = newFilters(),
  wide = false,
  fileMode = false,
  restoreTop = null
const contents = new Map(),
  failedBlocks = new Set()
const libraryTools = { ic, esc, entity, marker, excerpt }
const inLibrary = () => ['library', 'block', 'proof'].includes(dialog)
const libraryPath = 'library'
const awaitingProject = () =>
  run?.state === 'preparing' ||
  run?.state === 'setup_failed' ||
  (run?.state === 'stopped' &&
    run.events[0]?.kind === 'setup' &&
    !run.events.some((e) => e.kind === 'prepared'))
async function fetchLibrary(force = false) {
  if (
    !run ||
    awaitingProject() ||
    libLoading ||
    (!force && (libFailed ? libRetry || !inLibrary() : inventory))
  )
    return
  clearTimeout(libRetry)
  libLoading = true
  const id = run.id,
    request = ++libRequest
  if (libFailed && inLibrary()) refreshSheet()
  try {
    const version = { ...libValidator }
    const response = await read(libraryPath, version, 30000)
    if (request !== libRequest || id !== run?.id) return
    if (response !== null && !Array.isArray(response.blocks)) throw new Error('invalid inventory')
    if (response === null && !libFailed) return
    libValidator = version
    libFailed = false
    libFailures = 0
    if (response !== null) {
      inventory = response
      goalPreview = null
      libVersion++
      copyString = ''
      contents.clear()
      failedBlocks.clear()
    }
  } catch {
    if (request !== libRequest || id !== run?.id) return
    libFailed = true
    libRetry = setTimeout(
      () => {
        libRetry = 0
        if (!document.hidden && inLibrary()) fetchLibrary(true)
      },
      Math.min(30000, 2000 * 2 ** Math.min(libFailures++, 4)),
    )
  } finally {
    if (request === libRequest) {
      libLoading = false
      lastRead = Date.now()
    }
  }
  render()
}
function libraryWarning() {
  if (!libFailed || (!inventory && !goalPreview?.source)) return ''
  return `<div class="indexNotice" role="status">${ic('alert', 14)}${inventory ? tr('刷新失败，显示上次索引', 'Refresh failed. Showing the last index.') : tr('索引暂不可用', 'Index unavailable')}
    <button data-action="reloadLibrary" ${libLoading ? 'disabled' : ''}>${libLoading ? tr('<i class="spinner"></i>重连中', '<i class="spinner"></i>Reconnecting') : tr('重新读取', 'Retry')}</button></div>`
}
function libraryPlaceholder() {
  if (awaitingProject())
    return run.state === 'preparing'
      ? tr(
          '<div class="mutedLoad"><i class="spinner"></i>准备环境中</div>',
          '<div class="mutedLoad"><i class="spinner"></i>Preparing environment</div>',
        )
      : empty(tr('工程尚未就绪', 'Project not ready'))
  return libFailed && !libLoading
    ? empty(tr('Lean 库读取失败', 'Lean library unavailable')) +
        `<button class="subtle" data-action="reloadLibrary">${ic('rewind', 15)}${tr('重新读取', 'Retry')}</button>`
    : `<div class="mutedLoad"><i class="spinner"></i>${tr('正在读取 Lean 库…', 'Loading Lean library…')}</div>`
}
function listBody() {
  if (!inventory || !lib || !$('libraryScopes')) return
  const { body, kinds } = libraryRows(lib, filters, libraryTools, inventory.truncated, inventory.limits)
  for (const button of $('libraryScopes').children) {
    const scope = button.dataset.scopeFilter
    button.setAttribute('aria-pressed', String(scope === filters.scope))
    button.title = `${button.textContent} ${lib.scopes[scope].length} ${tr('项', 'items')}`
  }
  set('libraryKinds', kinds)
  set('libraryList', libraryWarning() + body)
}
function showLibrary() {
  if (!lib) {
    set('sheetBody', libraryPlaceholder())
    return
  }
  set('sheetBody', libraryControls(libraryTools))
  const search = $('librarySearch'),
    order = $('libraryOrder')
  if (search.value !== filters.query) search.value = filters.query
  order.value = filters.order
  search.oninput = (e) => {
    if (!e.isComposing) {
      filters.query = search.value
      refilter()
    }
  }
  order.onchange = () => {
    filters.order = order.value
    refilter()
  }
  listBody()
}
function refilter() {
  filters.folds.clear()
  filters.page = filters.top = box.scrollTop = 0
  listBody()
  updateURL()
}
function readBlock(b) {
  if (b.restricted || contents.has(b.id) || failedBlocks.has(b.id)) return
  // Replay can hide fields or map accepted to verified. The detail endpoint
  // always describes the raw index, regardless of the playhead at either end.
  const key = b.id,
    rev = libVersion,
    original = inventory?.blocks.find((item) => item.id === key)
  if (!original) {
    failedBlocks.add(key)
    return
  }
  contents.set(key, null)
  read(libraryPath + '/' + encodeURIComponent(key), null, 30000)
    .then((data) => {
      if (rev !== libVersion) return
      if (blockChanged(original, data) || typeof data.code !== 'string') {
        // The file changed between the index and body requests. Never show
        // a proof under an unrelated verdict, even for a single frame.
        contents.delete(key)
        failedBlocks.add(key)
        if (currentBlock()?.id === key) copyString = ''
        return fetchLibrary(true)
      }
      contents.set(key, data)
      if (contents.size > 12) contents.delete(contents.keys().next().value)
    })
    .catch(() => {
      if (rev === libVersion) {
        contents.delete(key)
        failedBlocks.add(key)
      }
    })
    .finally(() => {
      if (rev !== libVersion) return
      if (page === 'result' && proofBlock(current())?.id === key) render()
      else if (
        currentBlock()?.id === key ||
        (dialog === 'node' && proofBlock(f.nodes.get(keyInSheet))?.id === key)
      )
        refreshSheet()
    })
}
function currentBlock() {
  if (dialog === 'block') return lib?.byId.get(keyInSheet)
  if (dialog === 'proof') return lib?.byGoal.get(keyInSheet)
}
function previewGoal() {
  if (
    dialog !== 'proof' ||
    (lastRead && !goalPreview) ||
    through != null ||
    f.historical ||
    f.nodes.get(keyInSheet)?.reused ||
    awaitingProject()
  )
    return ''
  const key = keyInSheet
  if (goalPreview?.key !== key) {
    const preview = (goalPreview = { key })
    read(libraryPath + '/goal/' + encodeURIComponent(key))
      .then((data) => {
        if (preview !== goalPreview || !data?.code) return
        preview.source = data
        if (dialog === 'proof' && keyInSheet === key) refreshSheet()
      })
      .catch(() => {}) // A saved draft or a signature only exists in the catalog.
  }
  const src = goalPreview.source
  if (!src) return ''
  copyString = src.code
  return `<div class="blockIntro"><div class="blockLine"><code>${esc(src.name)}</code>
    <span class="blockStatus">${tr('项目源码', 'Project source')}</span></div><div class="location">${esc(src.file)}</div></div>
    <div class="signature"><div class="codeTop">${sectionTitle('lean', tr('Lean 源码', 'Lean Source'))}<div class="codeTools">${button('copyProof', 'copy', tr('复制代码', 'Copy code'))}</div></div>
    <pre class="blockCode"><code>${syntax(src.code)}</code></pre></div>`
}
function blockLinks(icon, title, blocks, owner) {
  // Outgoing definitions already appear below the code. Reverse references
  // get their own disclosure tree so the two directions never share state.
  const links = blocks.filter((b) => !readableDef(b)).map((b) => blockLink(b))
  const definitions = owner && blocks.some(readableDef)
  if (!links.length && !definitions) return ''
  const all = links.length > 8
  return `<section class="blockLinks">${sectionTitle(icon, title)}
    <div class="references">${links.slice(0, 8).join('')}</div>
    ${all ? `<details><summary>${tr('其余', 'More')} ${links.length - 8} ${tr('项', 'items')} ${ic('down', 14)}</summary><div class="references">${links.slice(8).join('')}</div></details>` : ''}
    ${definitions ? `<div class="signature" data-inline data-incoming data-reader="${esc(owner.id)}"></div>` : ''}
  </section>`
}
function blockBody(b) {
  copyString = ''
  if (!lib) return previewGoal() || libraryPlaceholder()
  if (!b) {
    const goal = run.goals[keyInSheet],
      n = f.nodes.get(goal?.refutes || keyInSheet)
    const header = goal?.refutes ? n?.negative : n?.header
    if (dialog === 'proof' && n) {
      copyString = header || ''
      return `<div class="blockIntro">${reference(n)}</div>${
        header
          ? `<div class="signature"><div class="codeTop">${sectionTitle('lean', tr('仅声明', 'Declaration only'))}<div class="codeTools">${button('copyProof', 'copy', tr('复制声明', 'Copy declaration'))}</div></div><pre class="blockCode"><code>${syntax(header)}</code></pre></div>`
          : empty(tr('暂无 Lean 声明', 'None Lean Declaration'))
      }`
    }
    return empty(tr('该时刻暂无此声明', 'Declaration unavailable at this point'))
  }
  const neg = b.goals.some((k) => run.goals[k]?.refutes)
  const bound = b.reused ? [b.reused] : [...new Set(b.goals.map((k) => run.goals[k]?.refutes || k))]
  const related = bound.length ? bound : (b.owners || []).map((k) => run.goals[k]?.refutes || k)
  const reverse = related.map((k) => reference(f.nodes.get(k))).filter(Boolean)
  const body = b.restricted ? b : contents.get(b.id)
  const error = failedBlocks.has(b.id)
  const status = b.status ?? body?.status
  const checked = ['verified', 'accepted'].includes(status)
  const statusLabel =
    evidenceLabel(b) ||
    (status === 'draft' && b.revision
      ? tr('草稿 v', 'Draft v') + b.revision + tr(' 未核验', ' Unverified')
      : neg && checked
        ? tr('否定已核验', 'Negation verified')
        : status === 'source' && lib.scopes.dependencies.includes(b)
          ? tr('外部源码', 'External source')
          : stateText[status])
  const origin = presetOrigin(b.preset)
  const codeStatus = `<span class="blockStatus ${checked ? 'pass' : status === 'draft' ? 'issueLabel' : status === 'conditional' ? 'conditional' : ''}">${checked ? ic('shield', 15) : ic(status === 'draft' ? 'alert' : status === 'conditional' ? 'dependencies' : 'file', 14)}${esc(statusLabel)}</span>`
  const intro = `<section class="blockIntro"><div class="blockLine"><code>${esc(b.name)}</code>${codeStatus}</div>
    <div class="location">${metaLine([origin, b.workspace + ' / ' + b.file])}${b.line && !b.restricted ? ` <span>${esc(b.line + (b.end > b.line ? '–' + b.end : '') + tr(' 行', ''))}</span>` : ''}</div>
    ${relation('target', neg ? tr('原命题', 'Original claim') : bound.length ? (b.kind === 'definition' ? tr('对应任务', 'Related task') : tr('对应命题', 'Related claim')) : tr('所属命题', 'Parent claim'), reverse)}</section>`
  if (error && !body && !libLoading)
    return (
      intro +
      empty(tr('源码读取失败', 'Could not load source')) +
      tr(
        '<button class="subtle" data-action="retryBlock">重试</button>',
        '<button class="subtle" data-action="retryBlock">Retry</button>',
      )
    )
  if (!body) {
    readBlock(b)
    if (goalPreview?.key === keyInSheet && goalPreview.source && dialog === 'proof' && through == null)
      return previewGoal()
    return (
      intro + `<div class="mutedLoad"><i class="spinner"></i>${tr('正在读取代码…', 'Loading code…')}</div>`
    )
  }
  const context = !f.historical && body.file_code && body.file_code.trim() !== body.code.trim()
  const file = context && fileMode
  copyString = file ? body.file_code : body.code
  let source = `<code>${syntax(body.code)}</code>`
  if (file) {
    // Only the selected declaration has a matching reference map. A comment
    // or another namespace can contain exactly the same declaration text.
    const text = copyString.replace(/\r\n?/g, '\n')
    const at = text.split('\n', b.line - 1).reduce((n, line) => n + line.length + 1, 0)
    source = text.startsWith(body.code, at)
      ? syntax(text.slice(0, at)) + source + syntax(text.slice(at + body.code.length))
      : syntax(text)
  }
  const notice = b.stale
    ? tr('依赖已变更，仅显示声明', 'Dependencies changed. Showing declaration only.')
    : b.restricted
      ? tr('回放仅显示声明', 'Declaration only during replay')
      : status === 'conditional'
        ? tr('依赖通过后复核实际引用', 'Recheck references after dependencies pass')
        : f.historical && status !== 'signature'
          ? tr(
              '此处展示当前源码，未保存该时刻的源码快照。',
              'Showing current source. No source snapshot is available for this point in time.',
            )
          : ''
  const refs = [...new Set(b.refs.map((r) => lib.byId.get(r.id)))].filter(Boolean)
  const incoming = lib.incoming.get(b.id) || []
  return (
    intro +
    `${notice ? `<p class="readerNote">${esc(notice)}</p>` : ''}
    <div class="signature" data-inline data-reader="${esc(b.id)}"><div class="codeTop">
      ${sectionTitle('lean', file ? tr('文件上下文', 'File context') : status === 'signature' ? tr('Lean 声明', 'Lean declaration') : status === 'conditional' ? tr('条件核验代码', 'Conditional proof') : tr('完整代码', 'Source'))}
      <div class="codeTools">
        ${context ? button('context', 'file', file ? tr('仅看当前声明', 'Show declaration only') : tr('查看文件上下文', 'Show file context'), file ? 'on' : '') : ''}
        ${button('copyProof', 'copy', file ? tr('复制文件', 'Copy file') : tr('复制代码', 'Copy code'))}
      </div></div>
      <pre class="blockCode" dir="ltr" ${file ? 'data-file' : ''}>${source}</pre>
    </div>
    ${blockLinks('dependencies', tr('引用', 'References'), refs)}
    ${b.mathlib_refs?.length ? sectionTitle('dependencies', tr('Mathlib 直接引用', 'Direct Mathlib references')) + '<div class="mathlibRefs">' + b.mathlib_refs.map((name) => '<code>' + esc(name) + '</code>').join('') + '</div>' : ''}
    ${blockLinks('shared', tr('被引用', 'Referenced by'), incoming, b)}`
  )
}

async function copy(s) {
  if (!s) return
  try {
    await navigator.clipboard.writeText(s)
    toast(tr('已复制', 'Copied'))
  } catch {
    toast(tr('浏览器禁止复制，可选中文本手动复制。', 'Select the text and copy it manually.'))
  }
}
function toast(text) {
  const t = $('toast')
  t.textContent = text
  t.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (t.hidden = true), 2000)
}
function referenceButton() {
  const b = $('references')
  if (!b) return
  b.hidden = !references
  const label = tr('文献库', 'Papers')
  b.title = label
  b.setAttribute('aria-label', label)
  if (!b.hidden) set('references', ic('book', 18) + '<span>' + label + '</span>')
}
function controls() {
  $('ownerChat').hidden = !run
  if (run) set('ownerChat', ic('chat', 18) + tr('<span>对话</span>', '<span>Chat</span>'))
  referenceButton()
  const dock = $('dock')
  dock.hidden = !run
  if (!run) return
  if (connected && !currentOpening) updateElapsed()
  const replay = through != null
  const action =
    override && override !== f.stage
      ? `<button class="toNow" data-action="return">${ic('arrow', 15)}${tr('回到', 'Back to ')}${f.active ? tr('当前进度', 'current progress') : stages[f.stage]}</button>`
      : ''
  const footer = button('replay', 'rewind', tr('回放过程', 'Replay run'), 'replay')
  if (!replay) {
    set(
      'dockBody',
      `<div class="rest">${action}${footer}
      ${button('link', 'link', tr('复制当前页面链接', 'Copy page link'))}</div>`,
    )
    return
  }
  const idx = Math.max(
    0,
    marks.findLastIndex((m) => m.id <= through),
  )
  const last = through >= marks.at(-1).id
  const event = f.events.at(-1)
  if (!$('seek')) {
    set(
      'dockBody',
      `<div class="player">
      <button class="mode" id="eventLink" title="${tr('定位事件', 'Go to event')}" data-action="pick">${tr('回放', 'Replay')}</button>${button('prev', 'prev', tr('上一时刻', 'Previous step'))}${button('play', 'play', tr('播放', 'Play'), 'play')}${button('next', 'next', tr('下一时刻', 'Next step'))}
      <div class="transport"><div><span id="moment"></span><time id="clock" title="${tr('从首次发送起的时间，含暂停', 'Time since first message, including pauses')}"></time></div>
      <input id="seek" type="range" min="0" step="1" aria-label="${tr('回放关键时刻', 'Replay milestones')}"></div>
      <button data-action="speed" id="speed" title="${tr('回放速度', 'Playback speed')}"></button>${button('link', 'link', tr('复制此刻链接', 'Copy link to this moment'))}${button('exit', 'close', tr('退出回放', 'Exit replay'))}</div>`,
    )
    $('seek').oninput = (e) => {
      const scale = track(marks.length, inTour ? 0 : opening.length)
      seek(marks[scale.index(Number(e.target.value))].id)
    }
    $('seek').onkeydown = (e) => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
      e.preventDefault()
      if (['ArrowLeft', 'ArrowDown'].includes(e.key)) actions.prev()
      else actions.next()
    }
  }
  $('moment').textContent = marks[idx]?.id === through ? marks[idx].label : tr('事件 ', 'Event ') + through
  $('eventLink').textContent = inTour
    ? tr('速览 ', 'Tour ') + (idx + 1) + '/' + marks.length
    : currentOpening
      ? idx + 1 + '/' + opening.length
      : '#' + through
  $('eventLink').title = inTour
    ? tr('查看导览或切回完整时间轴', 'Open guide or return to full timeline')
    : tr('定位事件', 'Go to event')
  if (inTour) $('moment').title = $('moment').textContent
  else $('moment').removeAttribute('title')
  $('clock').textContent = currentOpening
    ? elapsedTime(currentOpening.ms + currentOpening.elapsed)
    : timelineTime(run, event?.time)
  $('speed').textContent = speed + '×'
  const scale = track(marks.length, inTour ? 0 : opening.length)
  $('seek').max = scale.max
  const position = scale.position(idx)
  $('seek').value = position
  $('seek').toggleAttribute('data-chapters', !inTour)
  $('seek').style.setProperty('--split-at', (100 * scale.start) / scale.max + '%')
  $('seek').style.setProperty('--done', (100 * position) / scale.max + '%')
  $('seek').setAttribute('aria-valuetext', $('moment').textContent + ' ' + $('clock').textContent)
  const b = (k) => dock.querySelector('[data-action="' + k + '"]')
  b('prev').disabled = through <= marks[0].id
  b('next').disabled = last
  b('play').innerHTML = ic(playing ? 'pause' : last ? 'rewind' : 'play')
  b('play').title = playing ? tr('暂停回放', 'Pause') : last ? tr('重新播放', 'Restart') : tr('播放', 'Play')
  b('play').setAttribute('aria-label', b('play').title)
}
const stageNav = $('nav')
const tools = document.querySelector('header .tools')
function placePicker(project) {
  const host = project && compact.matches ? stageNav.parentElement : tools
  const pick = $('pick')
  if (pick.parentElement !== host) {
    const refocus = document.activeElement === pick
    host.append(pick)
    if (refocus) pick.focus({ preventScroll: true })
  }
}
compact.addEventListener('change', () => {
  if (dialog) wideButton()
  if (run && f && stageNav.childElementCount) renderStages(f.pages)
})
function selectStage(next) {
  pause()
  override = f.stage === next ? '' : next
  render()
  updateURL()
}
stageNav.addEventListener('change', (e) => {
  if (e.target.matches('select') && f.pages.includes(e.target.value)) {
    if ($('searchReturn')) $('searchReturn').hidden = true
    selectStage(e.target.value)
  }
})
function revealStage() {
  const current = stageNav.querySelector('[aria-current="step"]')
  if (!current || stageNav.scrollWidth <= stageNav.clientWidth) return
  const view = stageNav.getBoundingClientRect()
  const step = current.getBoundingClientRect()
  const delta = Math.min(0, step.left - view.left) || Math.max(0, step.right - view.right)
  if (delta) stageNav.scrollLeft += delta
}
new ResizeObserver(revealStage).observe(stageNav)
stageNav.addEventListener(
  'wheel',
  (e) => {
    if (e.ctrlKey || e.shiftKey || e.deltaX || !e.deltaY || stageNav.scrollWidth <= stageNav.clientWidth)
      return
    const previous = stageNav.scrollLeft
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? stageNav.clientWidth : 1
    stageNav.scrollLeft += e.deltaY * unit
    if (stageNav.scrollLeft !== previous) e.preventDefault()
  },
  { passive: false },
)

function renderStages(pages) {
  placePicker(pages.length > 0)
  if (pages.length && compact.matches) {
    // Keep the shared listbox and keyboard focus intact during live updates.
    const options = pages.map((key) => `<option value="${key}">${stages[key]}</option>`).join('')
    set('nav', `<select aria-label="${tr('当前流程', 'Project stage')}">${options}</select>`)
    const select = stageNav.querySelector('select')
    if (select.value !== page || !select.selectedOptions[0]?.defaultSelected) {
      select.value = page
      for (const option of select.options) option.defaultSelected = option.value === page
    }
    return
  }
  const html = pages
    .map(
      (k) =>
        `<button data-page="${k}" aria-current="${k === page ? 'step' : 'false'}">${stages[k]}${k === f.stage && override && k !== page ? '<i></i>' : ''}</button>`,
    )
    .join(ic('next', 13))
  if (stageNav._html === html) return
  set('nav', html)
  requestAnimationFrame(revealStage)
}

function render() {
  if (!run) return
  if (document.hidden) {
    deferredRender = true
    return
  }
  deferredRender = false
  const wasOpening = !!currentOpening
  const activeMark = through < 0 ? opening.at(through) : null
  currentOpening = activeMark ? openingFrame(run.intro, activeMark, offset) : null
  if (wasOpening) rememberIntroduction(stage)
  const cutoff = activeMark ? 0 : through
  // A sheet resize or a different selection uses the same immutable frame.
  const frameChanged = projection?.run !== run || projection.through !== cutoff
  const catalogChanged = projection?.run !== run || projection.inventory !== inventory
  if (frameChanged) {
    useMathMacros(run.input?.text)
    f = localizeFrame(project(run, cutoff), run)
    board = null
    pendingFlow = undefined
  }
  if (catalogChanged) entities = catalog(run, index, inventory?.blocks)
  if (frameChanged || catalogChanged) {
    lib = inventory ? libraryView(run, f, inventory.blocks, entities) : null
    mentionCache = null
    projection = { run, through: cutoff, inventory }
  }
  if (!f.pages.includes(override)) override = ''
  page = activeMark ? 'home' : override || f.stage
  const switched = oldPage !== page
  if (switched) {
    oldPage = page
    resetView()
  }
  document.body.dataset.page = page
  document.body.toggleAttribute('data-frozen', !connected || (through != null && !playing))
  document.title =
    (activeMark ? tr('Pilot 对话', 'Pilot chat') : stages[page]) +
    tr(' · 三维挂谷猜想 | Tenon 回放', ' · Kakeya in three dimensions | Tenon Replay')
  set('pick', ic('history', 17) + tr('<span>回放导览</span>', '<span>Guide</span>') + ic('down', 14))
  $('pick').disabled = $('home').disabled = false
  $('claims').hidden = $('journal').hidden = $('library').hidden = !!activeMark
  set('claims', ic('layers', 18) + tr('<span>命题库</span>', '<span>Claims</span>'))
  set('library', ic('library', 18) + tr('<span>Lean 库</span>', '<span>Lean</span>'))
  set('journal', ic('journal', 19) + tr('<span>运行日志</span>', '<span>Logs</span>'))
  renderStages(activeMark ? [] : f.pages)
  renderAlert()
  const lastFocused = document.activeElement?.dataset?.node
  controls()
  if (activeMark) {
    const html = introduction(run.intro, ic, esc, renderText, currentOpening, true)
    // Streaming updates change the DOM without changing the previous frame's template.
    if (stage._html !== html || !stage.querySelector('#pilotHome')) {
      set('stage', html)
      if (switched) stage.scrollTop = 0
      syncIntroduction(stage, currentOpening)
    }
    if (followOpening) {
      const list = stage.querySelector('#ownerList')
      if (list) list.scrollTop = list.scrollHeight
      followOpening = false
    }
    refreshSheet()
    return
  }
  const content = { source, goals, tree: graph, result }[page]()
  if (stage._html !== content) {
    const opened = switched
      ? []
      : [...stage.querySelectorAll('[data-reading][open]')].map((el) => el.dataset.reading)
    const targetTop = switched ? 0 : stage.querySelector('.targets')?.scrollTop || 0
    if (switched || page !== 'result' || !refreshResult(content)) set('stage', content)
    // Updating the selected frame should not restart page transitions.
    if (!switched && stage.firstElementChild?.matches('.paper'))
      stage.firstElementChild.style.animation = 'none'
    if (opened.length)
      for (const d of stage.querySelectorAll('[data-reading]')) d.open = opened.includes(d.dataset.reading)
    const choice = stage.querySelector('.targets .current')
    if (choice) {
      const list = choice.parentElement
      list.scrollTop = Math.max(
        choice.offsetTop + choice.offsetHeight - list.clientHeight,
        Math.min(targetTop, choice.offsetTop),
      )
    }
  }
  if (page === 'source') set('requestCue', requestCue())
  if (page === 'tree') explorer?.draw()
  if (switched) {
    stage.scrollTop = 0
  }
  if (lastFocused && !dialog && document.activeElement === document.body) {
    ;[...stage.querySelectorAll('[data-node]')]
      .find((a) => a.dataset.node === lastFocused)
      ?.focus({ preventScroll: true })
  }
  refreshSheet()
}
function renderAlert() {
  const warning =
    !connected && (run || $('pilotHome'))
      ? `<button data-action="retry" class="attention bad">${ic('alert')}${tr('连接中断', 'Disconnected')}<span>${tr('重新连接', 'Reconnect')}</span></button>`
      : f
        ? interruption()
        : ''
  $('alert').hidden = !warning
  set('alert', warning)
}
function updateURL() {
  const u = new URL(location.pathname, location.href)
  if (run && (selected || through != null || override || target || dialog)) u.searchParams.set('run', run.id)
  if (currentOpening) {
    u.searchParams.set('opening', currentOpening.key)
    if (offset) u.searchParams.set('offset', Math.floor(offset))
  } else if (through != null) u.searchParams.set('event', through)
  if (inTour) u.searchParams.set('tour', '1')
  if (override) u.searchParams.set('scene', override)
  if (['intro', 'node', 'claims', 'journal', 'report', 'references'].includes(dialog) || inLibrary())
    u.searchParams.set('panel', dialog)
  if (dialog === 'references' && keyInSheet) u.searchParams.set('reference', keyInSheet)
  else u.searchParams.delete('reference')
  if (dialog === 'library') {
    if (filters.query) u.searchParams.set('q', filters.query)
    if (filters.scope !== 'project' || filters.query) u.searchParams.set('scope', filters.scope)
    if (filters.kind !== 'all') u.searchParams.set('kind', filters.kind)
    if (filters.order !== 'module') u.searchParams.set('order', filters.order)
    if (filters.page) u.searchParams.set('libpage', filters.page)
  }
  if (dialog === 'block') u.searchParams.set('block', keyInSheet)
  if (dialog === 'proof') u.searchParams.set('goal', keyInSheet)
  if (dialog === 'node') u.searchParams.set('node', keyInSheet)
  if (dialog === 'journal' && focusedTask) u.searchParams.set('task', focusedTask)
  if (target && f?.targets.includes(target)) u.searchParams.set('target', target)
  if (page === 'tree' && run) explorer?.write(u.searchParams)
  history.replaceState(history.state, '', keepLanguage(u))
}
function pause() {
  playing = false
  clearTimeout(timeout)
  advanceAt = 0
  if (through != null) document.body.setAttribute('data-frozen', '')
}
function seek(id, advance = false) {
  if (!marks.length) return
  if (!advance) pause()
  if (id == null) setTour(false)
  if (logSpot && id !== logSpot) logSpot = 0
  override = ''
  const changingStage = id < 0 !== through < 0
  if (changingStage || (id < 0 && dialog && dialog !== 'references')) closeSheet(false)
  offset = advanceAt = 0
  through = id
  followOpening = id < 0 && !advance
  if (followOpening) stage._html = null
  target = ''
  const stop = inTour ? highlights.find((m) => m.id === id) : null
  if (stop) {
    closeSheet(false)
    explorer.restoreView(
      new URLSearchParams(
        stop.goal ? { view: 'map', focus: stop.goal, down: '1', up: '1' } : { view: 'map' },
      ),
    )
  }
  if (!advance || stop) resetView()
  if (id === null || id >= marks.at(-1)?.id) pause()
  render()
  if (stop?.goal && f.nodes.has(stop.goal) && innerWidth >= 880)
    openSheet('node', stop.goal, { initial: true })
  updateURL()
}
function advanceOpening(mark, next) {
  const now = performance.now()
  if (advanceAt) offset += (now - advanceAt) * speed
  advanceAt = now
  if (offset >= mark.dwell) {
    const handoff =
      mark.kind === 'created' &&
      document.startViewTransition &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
    const enter = () => {
      seek(next.id, true)
      if (mark.kind === 'created' && innerWidth > 900 && !dialog) {
        openSheet('intro', '', { initial: true })
        const list = box.querySelector('#ownerList')
        if (list) list.scrollTop = list.scrollHeight
      }
      auto()
    }
    if (handoff) {
      const root = document.documentElement
      const card =
        stage.querySelector('.commissionCard:last-of-type') || stage.querySelector('.commissionCard')
      if (card) card.dataset.commissionOrigin = ''
      root.dataset.handoff = ''
      const t = document.startViewTransition(() => {
        if (playing && through === mark.id) enter()
      })
      const clean = () => {
        delete root.dataset.handoff
        if (card) delete card.dataset.commissionOrigin
      }
      t.finished.then(clean, clean)
    } else enter()
    return
  }
  if (mark.kind === 'typing' || mark.active) {
    currentOpening = openingFrame(run.intro, mark, offset)
    if (!updateIntroduction(stage, run.intro, ic, esc, renderText, currentOpening)) render()
    $('clock').textContent = elapsedTime(mark.ms + currentOpening.elapsed)
    $('seek').setAttribute('aria-valuetext', mark.label + ' ' + $('clock').textContent)
  }
  const remaining = (mark.dwell - offset) / speed
  timeout = setTimeout(auto, Math.min(mark.active || mark.kind === 'typing' ? 60 : 250, remaining))
}
function auto() {
  if (!playing || !run || document.hidden) return
  const next = marks.find((m) => m.id > through)
  if (!next) {
    pause()
    controls()
    return
  }
  if (currentOpening) {
    clearTimeout(timeout)
    advanceOpening(opening.at(through), next)
    return
  }
  const dwell = inTour
    ? 5100
    : page === 'source'
      ? 2500
      : page === 'goals'
        ? 5200
        : f.inFlight.length
          ? 2600
          : 1900
  clearTimeout(timeout)
  timeout = setTimeout(() => {
    seek(next.id, true)
    auto()
  }, dwell / speed)
}
function togglePlay() {
  if (!run) return
  if (marks.length < 2) return
  if (playing) {
    pause()
    updateURL()
    controls()
    return
  }
  if (dialog === 'intro' || dialog === 'references') closeSheet(false)
  if (through == null || through >= marks.at(-1).id) {
    focusedTask = ''
    following = true
    folds.clear()
    details.clear()
    seek(marks[0].id)
  }
  playing = true
  render()
  auto()
}
const actions = {
  toggleRequest: () => {
    rawRequest = rawRequest === run.id ? '' : run.id
    render()
  },
  toggleGoal: () => {
    const key = run.id + '/' + current().key
    rawGoal = rawGoal === key ? '' : key
    render()
    stage.querySelector('[data-action=toggleGoal]')?.focus({ preventScroll: true })
  },
  copyRequest: () => copy($('requestText').value),
  claims: () => togglePanel('claims'),
  conversation: () => {
    pause()
    controls()
    togglePanel('intro')
  },
  pick: showGuide,
  tour: startTour,
  restart: () => {
    setTour(false)
    closeSheet(false)
    explorer.restoreView(new URLSearchParams())
    seek(marks[0].id)
    togglePlay()
  },
  logFind: () => {
    if (logTools.hidden) return filterJournal()
    resetLog()
    logButton()
    drawJournal()
    $('logFind').focus()
  },
  logBack: () => {
    const id = logSpot
    logSpot = 0
    focusedTask = ''
    drawJournal()
    box.scrollTop = logTop
    box.querySelector(`[data-log-event="${id}"]`)?.focus({ preventScroll: true })
    updateURL()
  },
  journal: () => togglePanel('journal'),
  report: () => togglePanel('report'),
  back: () => {
    if (
      historyStack.at(-1)?.searchResult === history.state?.result &&
      history.state?.result &&
      !$('searchReturn').hidden
    ) {
      history.back()
      return
    }
    const prev = historyStack.pop()
    if (prev) openSheet(prev.type, prev.key, { ...prev, back: true })
    else if (dialog === 'references' && keyInSheet) openSheet('references')
    else if (dialog === 'node') openSheet('claims')
    else if (inLibrary()) openSheet('library')
  },
  references: () => {
    pause()
    controls()
    togglePanel('references')
  },
  library: () => {
    if (dialog === 'library') return closeSheet()
    togglePanel('library')
    fetchLibrary(true)
  },
  wide: () => {
    wide = !wide
    rail.classList.toggle('wide', wide)
    splitter.show()
    wideButton()
  },
  clearFilters: () => {
    filters = newFilters({ scope: filters.scope, order: filters.order })
    box.scrollTop = 0
    showLibrary()
    updateURL()
    $('librarySearch').focus()
  },
  reloadLibrary: () => fetchLibrary(true),
  retryBlock: () => {
    failedBlocks.delete(currentBlock()?.id)
    refreshSheet()
  },
  context: () => {
    fileMode = !fileMode
    refreshSheet()
    box.scrollTop = 0
  },
  close: () => splitter.dismiss(),
  retry: () => loadReplay(),
  minus: () => scaleBy(1 / 1.16),
  plus: () => scaleBy(1.16),
  fit: () => {
    $('map').fullView = null
    density = ''
    resetView()
    explorer.draw()
  },
  density: () => {
    density = diagram.dots ? 'cards' : 'dots'
    resetView()
    explorer.draw()
  },

  replay: togglePlay,
  play: togglePlay,
  exit: () => seek(null),
  prev: () => seek(marks.findLast((m) => m.id < through)?.id || marks[0].id),
  next: () => seek(marks.find((m) => m.id > through)?.id || marks.at(-1).id),
  speed: () => {
    advanceAt = 0
    speed = speed === 4 ? 1 : speed * 2
    controls()
    auto()
  },
  link: () => {
    updateURL()
    const u = new URL(location.href)
    u.searchParams.delete('follow')
    u.searchParams.set('run', run.id)
    copy(u.href)
  },
  return: () => {
    override = ''
    render()
    updateURL()
  },
  copyProof: () => copy(copyString),
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('button')
  if (!b) return
  if (wasDragged && b.closest('#viewport') && e.detail) {
    wasDragged = false
    return
  }
  const d = b.dataset,
    a = d.action
  if (d.copyMessage != null) return copy(run.intro.messages[Number(d.copyMessage)]?.text)
  if (d.opening) {
    const stop = opening.find((m) => m.key === d.opening)
    if (stop) {
      guideBox.close()
      closeSheet(false)
      setTour(false)
      seek(stop.id)
    }
    return
  }
  if (d.logEvent) return locateLog(Number(d.logEvent), d.logTask)
  if (d.logPage != null) {
    logPage = Number(d.logPage)
    drawJournal()
    box.scrollTop = 0
    box.querySelector('.historyPager button:enabled')?.focus({ preventScroll: true })
    return
  }
  if (d.blockers !== undefined) return showBlocked()
  if (d.locate) return locateClaim(d.locate)
  if (run && explorer && page === 'tree') {
    if (explorer.handle(b)) return
    if (d.node) explorer.stopFollowing()
    if (b.closest('#pxPopover') && a === 'journal') explorer.handle({ dataset: { px: 'dismiss' } })
  }
  if (Object.hasOwn(actions, a)) actions[a]()
  if (d.explore) {
    closeSheet(false)
    pause()
    explorer.restoreView(new URLSearchParams({ view: 'map', focus: d.explore, down: '1', up: '1' }))
    override = 'tree'
    render()
    updateURL()
    return
  }
  if (d.page && f.pages.includes(d.page)) selectStage(d.page)
  if (d.target) {
    pause()
    target = d.target
    if (page !== f.stage && page === 'goals') override = 'goals'
    render()
    updateURL()
    stage.querySelector('.targets .current')?.focus({ preventScroll: true })
  }
  const link = rail.contains(b)
  if (d.query) openSheet('library', '', { filters: newFilters({ query: d.query, scope: 'all' }), link })
  if (d.block) {
    const id = d.block
    if (dialog === 'library' && filters.query) {
      const origin = run.id,
        search = { ...filters, folds: new Map(filters.folds), top: box.scrollTop }
      followResult(
        async () => {
          if (origin !== run?.id) return
          if (historyStack.at(-1)?.searchResult) historyStack.pop()
          openSheet('library', '', { filters: { ...search }, top: search.top, back: true })
          $('librarySearch')?.focus({ preventScroll: true })
        },
        async () => {
          if (origin !== run?.id) return
          openSheet('block', id, { link })
          if (historyStack.at(-1)?.type === 'library')
            historyStack.at(-1).searchResult = history.state?.result
        },
      )
    } else openSheet('block', id, { link })
  }
  if (d.scopeFilter) {
    filters.scope = d.scopeFilter
    refilter()
    if (!b.isConnected) $('libraryScopes').querySelector('[aria-pressed=true]').focus({ preventScroll: true })
  }
  if (d.kindFilter) {
    filters.kind = d.kindFilter
    refilter()
  }
  if (d.libPage != null) {
    const label = b.getAttribute('aria-label')
    filters.page = Number(d.libPage)
    listBody()
    filters.top = box.scrollTop = 0
    updateURL()
    const controls = [...box.querySelectorAll('.libPages button:enabled')]
    ;(controls.find((el) => el.getAttribute('aria-label') === label) || controls[0])?.focus({
      preventScroll: true,
    })
  }
  if (d.module) {
    filters.folds.set(d.module, b.getAttribute('aria-expanded') !== 'true')
    const offset = b.getBoundingClientRect().top
    listBody()
    const header = [...box.querySelectorAll('[data-module]')].find((el) => el.dataset.module === d.module)
    if (header) {
      box.scrollTop += header.getBoundingClientRect().top - offset
      header.focus({ preventScroll: true })
    }
  }
  if (d.expandGroups) {
    for (const g of results(lib, filters).groups) filters.folds.set(g.key, d.expandGroups === 'true')
    listBody()
    box.scrollTop = 0
  }
  if (d.node) {
    if (link && dialog === 'claims' && shelf.query) {
      const search = { ...shelf },
        top = box.scrollTop,
        key = d.node
      return followResult(
        async () => {
          if (search.run !== run?.id) return
          if (historyStack.at(-1)?.searchResult) historyStack.pop()
          shelf = { ...search }
          openSheet('claims', '', { top, back: true })
        },
        async () => {
          if (search.run !== run?.id) return
          if (f.nodes.has(key)) openSheet('node', key, { link: true })
          if (historyStack.at(-1)?.type === 'claims') historyStack.at(-1).searchResult = history.state?.result
        },
        tr('返回命题库', 'Back to claims'),
      )
    }
    if (d.gaps != null) traceState = { run: run.id, key: d.node, open: true, leaf: '', limit: 6 }
    openSheet('node', d.node, { link, path: d.path?.split('/') })
    if (d.gaps != null)
      requestAnimationFrame(() =>
        box.querySelector('.nodeTrace summary')?.scrollIntoView({ block: 'nearest' }),
      )
    if (b.classList.contains('pmBlocker') || d.reasonLink != null)
      requestAnimationFrame(() => {
        const reason = box.querySelector('[data-reason]')
        reason?.focus({ preventScroll: true })
        reason?.scrollIntoView({ block: 'start' })
      })
  }
  if (d.proof) openSheet('proof', d.proof, { link })
  if (d.prover || d.focusTask) openSheet('journal', '', { link, task: d.prover || d.focusTask })
  if (d.offset != null) {
    const start = Number(d.offset)
    stopFollowing()
    focusedTask = ''
    folds.set('historyAnchor', start ? collaboration().history[start]?.id : null)
    drawJournal()
    updateURL()
    const pager = $('historyList').querySelector('.historyPager')
    if (pager) {
      box.scrollTop +=
        pager.getBoundingClientRect().top -
        box.getBoundingClientRect().top -
        (box.querySelector('.capacity')?.offsetHeight || 0)
      pager.querySelector('button:enabled')?.focus({ preventScroll: true })
    }
  }
  if (d.list) {
    stopFollowing()
    const next = b.getAttribute('aria-expanded') !== 'true'
    folds.set(d.list, next)
    if (!next && $(d.list + 'List')?.contains($(focusedTask))) {
      focusedTask = ''
      updateURL()
    }
    drawJournal()
    if (d.list === 'queue' || d.list === 'leanQueue') {
      box.scrollTop = 0
      box.querySelector('[data-list="' + d.list + '"]')?.focus({ preventScroll: true })
    }
  }
  if (d.task) toggleTask(d.task)
  if (d.more) toggleTask(d.more, true)
  if (d.detail) {
    const id = Number(d.detail)
    if (details.has(id)) details.delete(id)
    else details.add(id)
    stopFollowing()
    drawJournal()
    box.querySelector(`[data-detail="${id}"]`)?.focus({ preventScroll: true })
  }
  if (d.event) {
    setTour(false)
    seek(Number(d.event), playing)
    auto()
  }
  if (a === 'copyHeader' || a === 'copyNegative' || a?.startsWith('module')) {
    const n = f.nodes.get(d.key)
    copy(
      a === 'copyNegative'
        ? n.negative
        : a === 'copyHeader'
          ? n.header
          : n.modules[Number(a.slice(6))]?.header,
    )
  }
})

function goHome() {
  if (!run) return
  closeSheet(false)
  explorer.restoreView(new URLSearchParams())
  seek(null)
}
function blank(message, extra) {
  if (run) {
    pause()
    closeSheet(false)
  }
  run = f = projection = null
  oldPage = ''
  through = null
  dialog = ''
  override = ''
  document.body.dataset.page = 'empty'
  $('dock').hidden = $('claims').hidden = $('journal').hidden = $('library').hidden = true
  set('nav', '')
  set('pick', tr('回放导览', 'Guide'))
  set(
    'stage',
    `<article class="paper intro">${mark('source')}<h1>${esc(message)}</h1>${extra ? `<p class="aside">${esc(extra)}</p>` : ''}
    ${!connected || !index.length ? tr('<button class="secondary" data-action="retry">重新读取</button>', '<button class="secondary" data-action="retry">Retry</button>') : ''}
</article>`,
  )
  renderAlert()
}

const guideBox = $('guide')
$('home').onclick = goHome
function showGuide() {
  if (!run || guideBox.open) return
  pause()
  controls()
  updateURL()
  guideBox.innerHTML = guide(run, through, ic, esc, time, inTour, opening)
  guideBox.showModal()
  $('pick').setAttribute('aria-expanded', 'true')
  guideBox.querySelector('.replayStops').scrollTop = 0
  guideBox.querySelector('[aria-current="step"]')?.scrollIntoView({ block: 'center' })
  inspectEvent(run)
}
guideBox.onclose = () => $('pick').setAttribute('aria-expanded', 'false')
guideBox.addEventListener('input', () => inspectEvent(run))
guideBox.addEventListener('click', (e) => {
  const b = e.target.closest('button')
  if (!b) {
    if (e.target === guideBox) {
      const rect = guideBox.getBoundingClientRect()
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom)
        guideBox.close()
    }
    return
  }
  if (b.hasAttribute('data-tour-toggle')) {
    guideBox.close()
    if (inTour) {
      setTour(false)
      controls()
      updateURL()
    } else startTour()
    return
  }
  if (b.hasAttribute('data-dismiss')) return guideBox.close()
  if (b.dataset.shift) {
    const input = $('eventNumber')
    input.value = Math.max(1, Math.min(run.event_count, Number(input.value) + Number(b.dataset.shift)))
    inspectEvent(run)
  }
  if (b.dataset.jump) jumpReplay(Number(b.dataset.jump), b.dataset.inspect)
})
guideBox.addEventListener('submit', (e) => {
  e.preventDefault()
  const id = Number($('eventNumber').value)
  jumpReplay(id, run.events[id - 1]?.data.goal)
})
function setTour(value) {
  inTour = value
  marks = value ? highlights : allMarks
}
function startTour() {
  setTour(true)
  speed = 1
  seek(1)
  togglePlay()
}
function jumpReplay(id, k) {
  setTour(false)
  if (!Number.isInteger(id) || id < 1 || id > run.event_count) return
  guideBox.close()
  closeSheet(false)
  explorer.restoreView(
    new URLSearchParams(k ? { view: 'map', focus: k, down: '1', up: '1' } : { view: 'map' }),
  )
  seek(id)
  if (k && f.nodes.has(k)) openSheet('node', k)
}
let loading = false
async function loadReplay() {
  if (run || loading) return
  loading = true
  try {
    const journalTask = initialPanel === 'journal' ? params.get('task') : null
    const meter = stage.querySelector('.quiet')
    const [snapshot, translations] = await Promise.all([
      loadRun((percent) => {
        if (meter) meter.textContent = tr('正在载入回放记录  ', 'Loading replay ') + percent + '%'
      }),
      loadTranslations().catch(() => null),
    ])
    prepareProofLanguage(snapshot, translations)
    if (!translations)
      toast(tr('译文加载失败，暂时显示原文', 'Translation file unavailable. Showing original Chinese.'))
    index = snapshot.index
    run = snapshot.run
    connected = true
    references = installReferences({ $, ic, esc, set, openSheet, refreshSheet, view: spaceView })
    opening = openingMoments(run.intro)
    allMarks = [...opening, ...moments(run)]
    const begin = opening.find((m) => m.key === params.get('opening'))
    if (begin && !initialId) {
      through = begin.id
      offset = Math.min(begin.dwell - 1, Math.max(0, Number(params.get('offset')) || 0))
      if (!['intro', 'references'].includes(initialPanel)) initialPanel = ''
    }
    if (initialPanel === 'owner') initialPanel = 'intro'
    if (run.intro.problem) run.input.text = localizedIntro(run.intro).problem
    if (run.intro.fileName) run.input.files = [run.intro.fileName]
    setTour(!!initialId && params.get('tour') === '1')
    override = initialPage || ''
    target = initialTarget
    if (initialId && run.events[initialId - 1]?.id === initialId) through = initialId
    if (document.hidden)
      await new Promise((resolve) => {
        function appear() {
          if (!document.hidden) {
            document.removeEventListener('visibilitychange', appear)
            resolve()
          }
        }
        document.addEventListener('visibilitychange', appear)
      })
    render()
    if (initialPanel) {
      if (initialPanel === 'references' && references) openSheet('references', params.get('reference') || '')
      if (initialPanel === 'library') {
        const query = params.get('q') || ''
        // Search links created before scope filters searched every declaration.
        const scope = params.get('scope') || (query ? 'all' : 'project')
        openSheet('library', '', {
          initial: true,
          filters: newFilters({
            query,
            scope,
            kind: params.get('kind'),
            order: params.get('order'),
            page: params.get('libpage'),
          }),
        })
      }
      if (initialPanel === 'block' || initialPanel === 'proof')
        openSheet(initialPanel, params.get(initialPanel === 'block' ? 'block' : 'goal') || '', {
          initial: true,
        })
      if (
        initialPanel === 'intro' ||
        initialPanel === 'claims' ||
        initialPanel === 'journal' ||
        initialPanel === 'report' ||
        (initialPanel === 'node' && f.nodes.has(panelKey))
      ) {
        const task = journalTask && collaboration().tasks.some((t) => t.id === journalTask) ? journalTask : ''
        openSheet(initialPanel, initialPanel === 'node' ? panelKey : '', { initial: true, task })
      }
      initialPanel = ''
    }

    if (autoplay && marks.length > 1) togglePlay()
  } catch (err) {
    console.error(err)
    connected = false
    blank(
      tr('未能载入回放', 'Replay unavailable'),
      tr('请检查网络连接并刷新页面。', 'Check your connection and refresh the page.'),
    )
  } finally {
    loading = false
  }
}
document.addEventListener('visibilitychange', () => {
  document.body.toggleAttribute('data-sleeping', document.hidden)
  if (document.hidden) {
    advanceAt = 0
    clearTimeout(timeout)
    return
  }
  if (!loading && run && deferredRender) render()
  if (!loading && run) auto()
})
loadReplay()
