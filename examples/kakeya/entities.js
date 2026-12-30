import { t as tr, isEnglish } from './i18n.js?v=0.23.1-r1'
// Identity belongs to the run, not the current replay frame or visible branch.
// A definition can also be an implementation goal in the same project.
const prefix = {
  theorem: 'T',
  corollary: 'C',
  lemma: 'L',
  proposition: 'M',
  group: 'G',
  definition: 'D',
  project: 'P',
}
const terms = {
  theorem: tr('定理', 'Theorem'),
  corollary: tr('推论', 'Corollary'),
  lemma: tr('引理', 'Lemma'),
  proposition: tr('命题', 'Proposition'),
  group: tr('分组', 'Group'),
  definition: tr('定义', 'Definition'),
  project: tr('项目', 'Project'),
}
const short = (text, n = 14) =>
  Array.from(text).length <= n
    ? text
    : Array.from(text)
        .slice(0, n - 1)
        .join('') + '…'
const text = (s) => (typeof s === 'string' ? s.replace(/^用户委托范围\s*·\s*/, '').trim() : '')
const display = (o) => text(o?.short_name) || text(o?.display?.label) || text(o?.display) || text(o?.title)
const ref = (kind, num, label, description, code = prefix[kind]) => ({
  id: code + String(num).padStart(2, '0'),
  kind,
  label: short(label, code === 'A' ? 20 : isEnglish() && !/\p{Script=Han}/u.test(label) ? 26 : 14),
  fullLabel: label,
  description,
})

// Some old runs have neither a module inventory nor display metadata. Use a
// deterministic numeric suffix for such names, never a click-order counter.
function fingerprint(name) {
  let value = 2166136261
  for (const ch of String(name)) value = Math.imul(value ^ ch.codePointAt(0), 16777619)
  return 10000 + (value >>> 0)
}
function numbered(s) {
  const m = s.match(
    /^(?:请)?(?:证明|形式化)?\s*(定理|推论|引理|命题|theorem|corollary|lemma|proposition)\s*([一二三四五六七八九十百零〇]+|\d+(?:\.\d+)*)(?!\d)/i,
  )
  if (!m) return null
  // Parse the original identifier independently of the interface language.
  const kind =
    { 定理: 'theorem', 推论: 'corollary', 引理: 'lemma', 命题: 'proposition' }[m[1]] || m[1].toLowerCase()
  return { kind, label: terms[kind] + (isEnglish() || /^\d/.test(m[2]) ? ' ' : '') + m[2] }
}

function topic(statement) {
  const s = text(statement)
    .replace(/^(?:请)?(?:证明|形式化)\s*/, '')
    .replace(/[。.]$/, '')
  const name = numbered(s)
  if (name) return name.label
  const law = s.match(/([\u4e00-\u9fff]{2,9}(?:交换律|结合律|分配律))/)
  if (law) {
    const label = law[1].replace(/^自然数/, '')
    const english = {
      加法交换律: 'Commutativity of addition',
      加法结合律: 'Associativity of addition',
      乘法交换律: 'Commutativity of multiplication',
      乘法结合律: 'Associativity of multiplication',
      乘法分配律: 'Distributivity of multiplication',
    }
    return tr(label, english[label] || label)
  }
  if (/\+\+.*length/.test(s)) return tr('列表拼接长度', 'Length of an append')
  const formula = s
    .split(/[。；]/)[0]
    .slice(0, 240)
    .replace(/\s+/gu, '')
  if (/\((\w+)\+(\w+)\)\+(\w+)=\2\+\(\1\+\3\)/.test(formula)) return tr('三项加法重排', 'Reassociate a sum')
  if (/(\w+)\+0=\1/.test(formula)) return tr('加零不变', 'Adding zero')
  const mono = formula.match(/(\w+)≤(\w+).+?\1\+(\d+)≤\2\+\3(?!\d)/)
  if (mono) return tr('加 ', 'Adding ') + mono[3] + tr(' 保序', ' preserves order')
  const swap = formula.match(/\((\w+)∧(\w+)\)([∧∨])(\w+)\)?→\(?\(\2∧\1\)\3\4/)
  if (swap)
    return swap[3] === '∧' ? tr('合取内交换', 'Swap in conjunction') : tr('析取内交换', 'Swap in disjunction')
  if (/(\w+)∧(\w+)\)?→\(?\2∧\1/.test(formula)) return tr('合取交换律', 'Commutativity of ∧')
  if (/(\w+)∧\((\w+)∨(\w+)\)→\(\1∧\2\)∨\(\1∧\3\)/.test(formula))
    return tr('合取分配律', 'Distributivity of ∧')
  if (/(\w+)成立.*\1∨\w+/.test(formula)) return tr('析取引入', 'Disjunction introduction')
  if (/(?:任意|每个|所有)自然数(\w+).*存在自然数(\w+).*\1=2\2/.test(formula))
    return tr('自然数皆为偶数', 'All naturals are even')
  if (/twiceInc\(n\)\s*=\s*n\s*\+\s*2/.test(s)) return tr('两次递增等于加二', 'Two increments add two')
  if (/twice\(n\)\s*≥\s*n/.test(s)) return tr('倍增下界', 'Doubling lower bound')
  if (/thm:/.test(s)) return tr('指定论文结论', 'Selected paper result')
  if (/全文.*结论/.test(s)) return tr('全文结论判定', 'Check all paper results')
  const file = s.match(/论文\s+(.+?\.tex)/i)
  if (file) return file[1].replace(/\.tex$/i, '')
  const parts = s
    .split(/[。；]/)[0]
    .split(/[，：]/)
    .map((p) => p.trim())
    .filter(Boolean)
  const last = parts.at(-1)?.replace(/^(?:证明|则|都有|均有|满足|使得)\s*/, '') || ''
  if (/^(且|并且|以及|同时|and\b)/iu.test(last) && parts.length > 1) return parts.slice(-2).join('，')
  if (/[=→≤≥↔]/.test(last) && last.replace(/\s+/g, '').length <= 14) return last.replace(/\s+/g, '')
  return last.length > 2 ? last : s
}

const taskName = (key) =>
  /^[a-zA-Z][\w.-]*$/.test(key) && !/^(?:claim|goal|problem|paper|item|task)[_-]?\d*$/i.test(key)
function words(key) {
  const label = key.replace(/[_.-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2')
  return label[0].toUpperCase() + label.slice(1)
}

// Preserve compact references in chat, code and the sidebar.
function taskLabel(key, g) {
  const hint = topic(g.statement)
  if (
    text(g.statement).length < 75 ||
    !(/^(?:记|设|取|令|假设|给定|对于|若)/u.test(hint) || hint.length > 20)
  )
    return hint
  return taskName(key) ? words(key) : hint
}

// Older projects often have a descriptive heading in the statement or
// following the source line range. Never use a later proof route as a title.
function readingTitle(g) {
  const s = text(g.statement).replace(/^(?:请)?(?:证明|形式化)\s*/, '')
  const heading = s.match(/^([^。；，,：:\n]{2,24})[：:]/u)?.[1].trim()
  if (heading && !/^(?:对|在|由|记|设|取|令|若|任意|每个|给定|定义|存在|假设|固定|保留)/u.test(heading))
    return heading
  const source = text(g.source).match(
    /(?:\d\s*行[，；]?|[，；])(?:所用|的)?\s*([\p{Script=Han}A-Za-z² ]{4,24})$/u,
  )?.[1]
  if (source && /\p{Script=Han}/u.test(source)) return source
  if (!/[，。；]\s*则/u.test(s))
    return s.match(
      /(?:存在|构造|证明|得到|给出|满足)\s*([\p{Script=Han} A-Za-z²]{2,14}(?:对称性|恒等式|不等式|估计|法则|能量))(?=[，。：⟨ ]|$)/u,
    )?.[1]
}

// A shared heading or a fragment of a long hypothesis is rarely enough to
// identify a branch. Keep distinguishing suffixes and acronyms in full.
function readingName(key, g, label) {
  const s = text(g.statement)
  if (s.length <= 28 || numbered(s)) return label
  const id = [key, g.decl?.split('.').at(-1)].find((k) => k?.length > 2 && taskName(k))
  return id
    ? words(id)
        .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
        .replace(/(\d)([A-Z])/g, '$1 $2')
    : short(label, 32)
}

function typeOf(g, role) {
  if (g.kind === 'group' || g.kind === 'definition') return g.kind
  const explicit = [g.display?.kind, g.claim_kind, g.kind].find((k) =>
    ['theorem', 'corollary', 'lemma', 'proposition'].includes(k),
  )
  if (explicit) return explicit
  const named = numbered(display(g)) || numbered(text(g.statement))
  if (named) return named.kind
  const tag = (g.source || '') + ' ' + (g.decl || '')
  if (/\b(?:thm|theorem)[:._-]|定理/i.test(tag)) return 'theorem'
  if (/\b(?:cor|corollary)[:._-]|推论/i.test(tag)) return 'corollary'
  if (/^lemma\s/.test(g.header || '') || /\b(?:lem|lemma)[:._-]|引理/i.test(tag)) return 'lemma'
  if (/\b(?:prop|proposition)[:._-]|命题/i.test(tag)) return 'proposition'
  return role
}

function actor(agent, roleHint, level) {
  const name = text(agent?.name || agent) || roleHint || 'system'
  const role = roleHint || agent?.role
  if (/^pilot(:|$)/i.test(name))
    return ref('owner', fingerprint(name), tr('对话助手', 'Pilot'), tr('对话助手', 'Research assistant'), 'A')
  if (name === 'reporter') return ref('owner', 1, 'Reporter', tr('交付说明', 'Delivery note'), 'A')
  if (name === 'owner') return ref('owner', 1, 'Manager M0', tr('委托管理', 'Mandate'), 'A')
  if (name === 'doctor' || name.startsWith('doctor:'))
    return ref('doctor', fingerprint(name), 'Doctor', tr('故障诊断', 'Troubleshooting'), 'A')
  if (/^(manager|director)(:|$)/.test(name)) {
    const number = name.includes(':') ? fingerprint(name) : 2
    if (role === 'prover')
      return ref(
        'prover',
        number,
        'Prover Manager',
        tr('由规划者兼任证明者', 'Manager acting as prover'),
        'A',
      )
    const known = Number.isInteger(level) && level >= 0
    return ref(
      'manager',
      number,
      known ? 'Manager M' + level : 'Manager',
      known
        ? tr('第 ', 'Level ') + level + tr(' 层的证明规划者', ' proof planner')
        : tr('证明规划者', 'Proof planner'),
      'A',
    )
  }
  if (name.startsWith('prover:'))
    return ref('prover', fingerprint(name), 'Prover', tr('证明者 ', 'Prover ') + name, 'A')
  const worker = name.match(/^(?:worker-|prover[ -]?)(\d+)$/i)
  if (worker) return ref('prover', 2 + Number(worker[1]), 'Prover', tr('证明者 ', 'Prover ') + name, 'A')
  if (name === 'system:example')
    return ref('system', 3, tr('示例', 'Example'), tr('内置示例', 'Built-in example'), 'S')
  if (name === 'system:script')
    return ref('system', 4, tr('本地脚本', 'Local script'), tr('本地脚本', 'Local script'), 'S')
  if (name === 'user' || name === 'local')
    return ref('user', 1, tr('你', 'You'), tr('本机用户', 'Local user'), 'U')
  if (['system:verifier', 'verifier'].includes(name))
    return ref('system', 2, 'Lean', tr('核验工具', 'Verifier'), 'S')
  if (['system:runtime', 'system:scheduler', 'system', 'runtime'].includes(name))
    return ref('system', 1, 'Tenon', tr('运行系统', 'Runtime'), 'S')
  if (name === 'prover') return ref('prover', 0, 'Prover', tr('证明者', 'Prover'), 'A')
  const kind = ['prover', 'owner', 'manager', 'user', 'system'].includes(role) ? role : 'system'
  return ref(kind, fingerprint(name), display(agent) || name, name, kind === 'system' ? 'S' : 'A')
}

// Preserve the graph's original identities while giving compact English titles
// to the seven conclusions, the guided tour and their main dependencies.
const graphTitles = {
  paper: '3D Kakeya conjecture',
  sticky: 'Sticky Kakeya theorem',
  stickyFrostman: 'Volume at all scales',
  stickyKT: 'Multiplicity bound',
  thmkak: 'Tube volume theorem',
  hausdorff: 'Hausdorff dimension',
  lowerMinkowski: 'Lower Minkowski dimension',
  upperMinkowski: 'Upper Minkowski dimension',
  isBesicovitch: 'Kakeya set definition',
  lowerMinkowskiDim: 'Lower dimension formula',
  upperMinkowskiDim: 'Upper dimension formula',
  tube3: 'δ-tube definition',
  shading3: 'Measurable shading',
  shadedUnion3: 'Shaded union',
  shadeLambda3: 'Shading density λ',
  shadeMu3: 'Shading multiplicity μ',
  convexDensity3: 'Density in a convex set',
  maxDensity3: 'Maximum density',
  smallHausdorffBallCover: 'Low-cost ball cover',
  besicovitchBallCost: 'Cover cost lower bound',
  hausdorffNullCountableBallCover: 'Hausdorff null set',
  compactCoverLimsupThree: 'Upper bound for limsup',
  besicovitchEquiradiusCost: 'Equal-radius cover cost',
  ballCoverScaleSelection: 'Ball cover scales',
  separatedBallLayerCost: 'Sum of radii to power s',
  minkowskiCoverTendstoThree: 'Covering exponent limit',
  compactCoverCubicBound: 'Cubic covering bound',
  uniformShadedTubes: 'Uniform shaded tubes',
  frostmanEveryScale: 'Frostman at all scales',
  localKKTZero: 'Local KKT bound',
  tubeLocalTransfer: 'Local transfer',
  uniformLebesgue3: 'Lebesgue shading',
  frostmanConvexCounts: 'Convex set counts',
  uniformBorelReduction: 'Reduction to Borel sets',
  stickyEndpointMass: 'Mass at the finest scale',
  uniformRichRestriction: 'Restrict to rich points',
  wz2SparseIncidence: 'Sparse incidences',
  stickyCoarseMass: 'Coarse mass estimate',
  stickyGridMass: 'Grid mass estimate',
  stickyHeavyNet: 'High-incidence net',
  stickyFineGeometry: 'Fine tube geometry',
  stickyScaleCover: 'Cover at each scale',
  stickyNetBallMass: 'Mass near the net',
  partitionWolff3: 'Wolff partition condition',
  stickyPartitionExtraction: 'Extract a partition',
  partitionWolffBallVolume: 'Ball volume estimate',
  ktTranslationCompletion: 'Complete by translation',
  ktCompletedHeavyNet: 'Net after completion',
  kfMotionTranslationGrid: 'Translation grid',
  kfMotionBallOverlap: 'Ball overlap estimate',
  kfRigidDirectionLawA: 'Random orthogonal map',
  kfRigidRadialBoundA: 'Radial bound',
  kfMotionLawDiscretize: 'Finite discretization',
  kfMotionRotGrid: 'Rotation grid estimate',
  kfCopyMotionQuad: 'Isometry construction',
  wzTwistedAreaLower: 'Projected area bound',
  kfFootCoarseDensityLift: 'Coarse density estimate',
  wzPyzUnitTangencySum: 'Tangency sum',
  wzConvexDirectionalExtraction: 'Choice of directions',
  wzEndpointScaleTransfer: 'Endpoint scale transfer',
  wzWeightedFiberEmbedding: 'Weighted fiber embedding',
  wzSWOSWeightedPackets: 'Weighted groups',
}
function graphTitle(key, goal) {
  if (Object.hasOwn(graphTitles, key)) return graphTitles[key]
  const label = display(goal)
  if (label && !/\p{Script=Han}/u.test(label)) return label
  return words(key)
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
    .replace(/(\d)([A-Z])/g, '$1 $2')
    .replace(/^(Wz\d*|Kkt|Kf|Vns|Kt)\b/, (prefix) => prefix.toUpperCase())
}

export function catalog(run, runs = [], blocks = []) {
  const all = new Map(Object.entries(run.goals || {}))
  for (const item of run.scope?.items || []) all.set(item.goal, { ...item, ...all.get(item.goal) })
  const counters = new Map(),
    references = new Map()
  const prerequisites = new Set(
    [...all.values()].filter((g) => g.kind !== 'group').flatMap((g) => g.children || []),
  )
  // Traverse fixed plans from the root. Append newly split goals in event
  // order so extending an early branch cannot renumber an existing sibling.
  const order = new Set([run.goal, ...(run.scope?.items || []).map((i) => i.goal)])
  const added = new Set()
  function include(key) {
    prerequisites.add(key)
    if (!order.has(key)) added.add(key)
  }
  if (run.events_truncated) for (const key of run.claim_prefix || []) include(key)
  for (const e of run.events || [])
    if (e.kind === 'split' || e.kind === 'replanned' || e.kind === 'route' || e.data?.tool === 'plan.split') {
      for (const child of e.data?.children_info || []) if (!all.has(child.id)) all.set(child.id, child)
      for (const key of [...(e.data?.previous || []), ...(e.data?.children || [])]) include(key)
    }
  for (const key of order) for (const child of all.get(key)?.children || []) order.add(child)
  for (const key of all.keys()) order.add(key)
  for (const key of added) {
    order.delete(key)
    order.add(key)
  }
  // Number prior proofs after the active plan. A name alone can refer to
  // several workspaces, so match Lean records by their complete identity.
  const prior = new Map()
  const identity = (workspace, file, name) => JSON.stringify([workspace, file, name])
  if (run.proof_dependencies && !run.integrity)
    for (const [key, g] of Object.entries(run.proof_dependencies.nodes || {})) {
      if (g.verified !== true || !g.decl || !g.file || all.has(key)) continue
      all.set(key, g)
      order.add(key)
      prior.set(identity(g.workspace, g.file, g.decl), key)
    }
  // A delta may omit generated display IDs. Paper identities are immutable
  // and must not change with the traversal order or delivery role.
  const labelsInPaper = new Map()
  const paperIds = new Set()
  for (const [key, g] of all) {
    const { kind, number } = g.paper || {}
    if (
      !['theorem', 'lemma', 'corollary', 'proposition'].includes(kind) ||
      !Number.isSafeInteger(number) ||
      number < 1
    )
      continue
    const tag = prefix[kind] + number
    if (paperIds.has(tag) || g.refutes) continue
    paperIds.add(tag)
    labelsInPaper.set(key, g.paper)
    counters.set(kind, Math.max(counters.get(kind) || 0, number))
  }
  const titles = new Map()
  for (const key of order) {
    const g = all.get(key)
    if (!g || g.refutes) continue
    const paper = labelsInPaper.get(key)
    const original = g.original ? { ...g, ...g.original } : g
    const kind = paper?.kind || typeOf(original, prerequisites.has(key) ? 'lemma' : 'theorem')
    const title = isEnglish() ? graphTitle(key, g) : display(g)
    const label = title || taskLabel(key, g) || g.decl?.split('.').at(-1) || key
    const num = paper?.number || (counters.get(kind) || 0) + 1
    if (!paper) counters.set(kind, num)
    const item = ref(kind, num, label, terms[kind] + ' ' + (g.statement || g.decl || key))
    if (g.display_id) item.id = g.display_id
    if (isEnglish()) {
      item.originalLabel = display(original) || readingTitle(original) || taskLabel(key, original)
      item.originalStatement = text(original.statement)
    }
    references.set(key, item)
    if (!title) {
      item.fullLabel = readingName(key, g, label)
      const heading = readingTitle(g)
      // A premise cut off before the conclusion is not a useful compact label.
      if (/^(?:并(?!集)|且|则|以及|同时|and\b)/iu.test(label) && text(g.statement).length > 28) {
        const decl = g.decl?.split('.').at(-1)
        item.fullLabel = heading || (decl && taskName(decl) ? words(decl) : item.fullLabel)
        item.label = short(item.fullLabel, /\p{Script=Han}/u.test(item.fullLabel) ? 14 : 26)
      }
      if (heading) titles.set(heading, titles.has(heading) ? null : item)
    }
  }
  for (const [heading, item] of titles) if (item) item.fullLabel = heading
  function claim(key) {
    const origin = all.get(key)?.refutes || key
    return (
      references.get(origin) ||
      ref(
        'proposition',
        fingerprint(origin),
        text(origin) || tr('命题', 'Proposition'),
        tr('命题', 'Proposition'),
      )
    )
  }
  const definitions = new Map()
  let nextDefinition = counters.get('definition') || 0
  for (const [key, g] of all) if (g.kind === 'definition' && g.decl) definitions.set(g.decl, claim(key))
  function register(name, label) {
    if (name && !definitions.has(name))
      definitions.set(
        name,
        ref(
          'definition',
          ++nextDefinition,
          label || name.split('.').at(-1),
          tr('定义 ', 'Definition ') + name,
        ),
      )
  }
  for (const name of run.definition_names || []) register(name)
  for (const g of all.values())
    for (const m of g.modules || []) {
      if (!/\b(?:lemma|theorem)\s/.test(m.header || '')) register(m.decl, display(m))
    }
  function definition(name) {
    return (
      definitions.get(name) ||
      ref(
        'definition',
        fingerprint(name),
        text(name).split('.').at(-1) || tr('定义', 'Definition'),
        tr('定义 ', 'Definition ') + name,
      )
    )
  }

  // Allocate once over the complete inventory, independent of search, grouping
  // or the replay cut. A bound theorem shares the Claim's display reference.
  const negatives = new Map(),
    labels = new Map(),
    reused = new Map(),
    seenDefinitions = new Set()
  for (const b of blocks) {
    const original = b.goals?.find((k) => references.has(k))
    const negative = b.goals?.find((k) => all.get(k)?.refutes)
    const key = prior.size && prior.get(identity(b.workspace, b.file, b.name))
    let label
    if (original) label = claim(original)
    else if (key && !negative) {
      reused.set(b.id, key)
      label = claim(key)
    } else if (b.kind === 'definition') {
      const title = display(b) || b.name.split('.').at(-1)
      label = definitions.get(b.name)
      if (!label || seenDefinitions.has(b.name))
        label = ref('definition', ++nextDefinition, title, tr('定义 ', 'Definition ') + b.name)
      if (!seenDefinitions.has(b.name)) definitions.set(b.name, label)
      seenDefinitions.add(b.name)
    } else {
      const kind = negative ? 'proposition' : b.keyword === 'lemma' ? 'lemma' : 'theorem'
      const num = (counters.get(kind) || 0) + 1
      counters.set(kind, num)
      const title = negative
        ? tr('否定命题 ', 'Negation of ') + claim(negative).fullLabel
        : display(b) || b.name.split('.').at(-1)
      label = ref(kind, num, title, terms[kind] + ' ' + b.name)
    }
    if (!original && !negative && label.label.endsWith('…')) {
      const last = b.name.split('.').at(-1)
      if (last.startsWith(label.label.slice(0, -1))) label = { ...label, label: last }
    }
    if (negative) negatives.set(all.get(negative).refutes, [label.id, b.name])
    labels.set(b.id, label)
  }
  const block = (id) => labels.get(id)
  const ids = new Map(runs.map((r) => [r.id, r.created || r.id]))
  ids.set(run.id, run.created || ids.get(run.id) || run.id)
  const number =
    1 +
    [...ids].filter(([id, date]) => date < ids.get(run.id) || (date === ids.get(run.id) && id < run.id))
      .length
  const statement = text(run.statement) || text(run.input?.text)
  const first = statement.split(/[。；]/)[0]
  const summary = first
    .split(/[，：]/)
    .find((s) => /[一二三四五六七八九十百\d]+[项个条]/.test(s) && /定理|命题|结论|引理/.test(s))
  const label =
    display(run.project) ||
    display(run) ||
    summary?.replace(/^(?:请)?(?:独立)?(?:证明|交付)(?:以下)?/, '') ||
    topic(statement) ||
    run.goal ||
    tr('未命名项目', 'Untitled project')
  const project = ref('project', number, label, tr('项目 ', 'Project ') + statement)
  const aliases = new Map([
    ['Pilot', actor('pilot')],
    ['Owner', actor('owner')],
    ['Manager', actor('manager')],
    ['Director', actor('director')],
    ['Doctor', actor('doctor')],
  ])
  for (const [name, item] of definitions) {
    aliases.set(name, item)
    const short = name.split('.').at(-1)
    if (short !== name) aliases.set(short, aliases.has(short) ? null : item)
  }
  const named = (token) => aliases.get(token)
  return { claim, definition, actor, project, named, block, reused, negatives }
}
