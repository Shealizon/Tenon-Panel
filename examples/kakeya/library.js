import { t as tr } from './i18n.js?v=0.23.1-r1'
// The index describes the current workspace. The reader only projects blocks
// known at the playhead. A saved draft is never a historical source snapshot.
export const stateText = {
  accepted: tr('已验收', 'Accepted'),
  verified: tr('节点已核验', 'Node verified'),
  conditional: tr('条件核验通过', 'Conditional check passed'),
  source: tr('项目源码', 'Project source'),
  signature: tr('仅声明', 'Signature only'),
  draft: tr('草稿 未核验', 'Unverified draft'),
}
export const presetOrigin = (pin) => (pin?.name && pin.version ? `${pin.name} v${pin.version}` : '')

export function evidenceLabel(block) {
  return block.status === 'verified' && block.evidence_scope === 'committed_before_verify'
    ? tr('上次提交已核验，本次结果待确认', 'Last submission verified, recheck pending')
    : ''
}

export function blockChanged(block, data) {
  return (
    !block ||
    !data ||
    (typeof block.code === 'string' && block.code !== data.code) ||
    [
      'id',
      'workspace',
      'file',
      'name',
      'kind',
      'status',
      'evidence_scope',
      'updated',
      'line',
      'end',
      'revision',
      'stale',
    ].some((k) => data[k] !== block[k])
  )
}

export function libraryView(run, frame, records, entities) {
  const byId = new Map(),
    byGoal = new Map(),
    byName = new Map(),
    incoming = new Map()
  const past = frame.historical && !frame.final
  function mention(name, b) {
    if (name) byName.set(name, byName.has(name) && byName.get(name) !== b ? null : b)
  }
  const node = (k) => frame.nodes.get(run.goals[k]?.refutes || k)
  const declared = (k) => (run.goals[k]?.refutes ? node(k)?.negative : node(k)?.header)
  const passed = (k) => node(k)?.status === (run.goals[k]?.refutes ? 'refuted' : 'accepted')
  for (const record of records) {
    const { id, name, goals = [], owners = [] } = record
    const prior = entities.reused?.get(id)
    if (prior && !node(prior)?.reused) continue
    const bound = goals.filter(declared)
    const controlled = goals.length || owners.length
    if (
      past &&
      (!frame.nodes.size ||
        (goals.length && !bound.length) ||
        (!goals.length && owners.length && !owners.some(passed)))
    )
      continue
    const protectedBody =
      (record.status === 'conditional' && frame.historical) ||
      (past &&
        controlled &&
        (!(goals.length ? goals : owners).some(passed) || !['accepted', 'verified'].includes(record.status)))
    const header = bound.length ? declared(bound[0]) : ''
    if (protectedBody && !header) continue
    const label = entities.block(id)
    const b = {
      ...record,
      label,
      goals: bound,
      restricted: !!protectedBody,
      signature: header,
      refs: [],
      status: protectedBody ? 'signature' : past && record.status === 'accepted' ? 'verified' : record.status,
    }
    if (frame.historical) delete b.evidence_scope
    if (protectedBody) {
      b.code = header
      b.line = b.end = b.updated = null
      delete b.mathlib_refs
      delete b.revision
      delete b.stale
    }
    byId.set(id, b)
    // Bind the reader in both directions without making an earlier proof
    // part of the current project's deliverables.
    if (prior && !record.stale && ['verified', 'accepted'].includes(record.status)) {
      b.reused = prior
      byGoal.set(prior, b)
    }
    for (const goal of bound) byGoal.set(goal, b)
    mention(name, b)
    mention(name.split('.').at(-1), b)
    mention(label.id, b)
    if (!label.label.endsWith('…')) mention(label.label, b)
    if (label.originalLabel) mention(label.originalLabel, b)
  }
  for (const record of records) {
    const b = byId.get(record.id)
    if (!b) continue
    const seen = new Set()
    for (const edge of record.refs || []) {
      const other = byId.get(edge.id)
      if (
        !other ||
        (b.restricted && ![edge.symbol, other.name, ...(edge.aliases || [])].some((s) => b.code.includes(s)))
      )
        continue
      b.refs.push(edge)
      if (seen.has(edge.id)) continue
      seen.add(edge.id)
      if (!incoming.has(edge.id)) incoming.set(edge.id, [])
      incoming.get(edge.id).push(b)
    }
  }
  const blocks = [...byId.values()]
  const scopes = declarationScopes(blocks, byId)
  return { byId, byGoal, byName, blocks, incoming, past, targets: frame.targets, scopes }
}

// Follow only references visible at the playhead, never the final inventory.
// A generated auxiliary module belongs to the project alongside its Claim.
function declarationScopes(blocks, byId) {
  const project = new Set(blocks.filter((b) => b.goals.length || b.owners?.length))
  const dependencies = new Set()
  function follow(b) {
    for (const ref of b.refs) {
      const next = byId.get(ref.id)
      if (next && !project.has(next)) dependencies.add(next)
    }
  }
  for (const b of project) follow(b)
  const direct = [...dependencies]
  // Set iteration also visits newly added entries, once per unique block.
  for (const b of dependencies) follow(b)
  return { project: [...project], direct, dependencies: [...dependencies], all: blocks }
}

const scopeLabels = {
  project: tr('本项目成果', 'This project'),
  direct: tr('直接外部依赖', 'Direct external dependencies'),
  dependencies: tr('全部外部依赖', 'All external dependencies'),
  all: tr('全部声明', 'All declarations'),
}
const scopeNames = { project: 'Project', direct: 'Direct', dependencies: 'Dependencies', all: 'All' }
const kindLabels = {
  all: tr('全部', 'All'),
  theorem: tr('命题', 'Claims'),
  definition: tr('定义', 'Definitions'),
}
export function newFilters({ scope, kind, order, query = '', page = 0 } = {}) {
  return {
    query: query.slice(0, 160),
    scope: Object.hasOwn(scopeLabels, scope) ? scope : 'project',
    page: Number.isSafeInteger(+page) && +page > 0 ? +page : 0,
    kind: Object.hasOwn(kindLabels, kind) ? kind : 'all',
    order: ['name', 'id', 'updated'].includes(order) ? order : 'module',
    folds: new Map(),
    top: 0,
  }
}
const compare = new Intl.Collator(tr('zh-CN', 'en-US'), { numeric: true, sensitivity: 'base' }).compare
const title = (b) => b.label.id + ' ' + b.label.label
const moduleName = (b) => b.workspace + ' / ' + b.module
export function results(view, filters) {
  const { order, kind, query, scope } = filters
  const selected = view.scopes[scope]
  const words = query.normalize('NFKC').trim().toLowerCase().split(/\s+/).filter(Boolean)
  const formula = formulaMatch(query)
  const signatures = new Map()
  const matches = (b) => {
    if (!words.length) return true
    if (formula) {
      // Never index proof bodies or a declaration not visible at the playhead.
      const header = b.signature || (b.code || '').split(/:=/, 1)[0].trim()
      if (!formula.find(header)) return false
      signatures.set(b.id, header)
      return true
    }
    const text = [
      title(b),
      b.label.fullLabel,
      b.label.originalLabel,
      b.label.originalStatement,
      b.name,
      b.file,
      b.module,
      b.workspace,
      b.keyword,
    ]
      .join(' ')
      .normalize('NFKC')
      .toLowerCase()
    return words.every((q) => text.includes(q))
  }
  const matching = words.length ? selected.filter(matches) : selected
  const definitions = matching.filter((b) => b.kind === 'definition').length
  const counts = { all: matching.length, theorem: matching.length - definitions, definition: definitions }
  const ofKind = (b) => kind === 'all' || kind === b.kind
  const list = matching.filter(ofKind)
  const outside = !list.length && scope !== 'all' && view.blocks.some((b) => ofKind(b) && matches(b))
  const orderBy = {
    module: (a, b) => compare(moduleName(a), moduleName(b)) || a.line - b.line,
    id: (a, b) => compare(a.label.id, b.label.id),
    name: (a, b) => compare(a.label.label, b.label.label),
    updated: (a, b) => b.updated - a.updated,
  }
  const rows = new Map()
  for (const b of list.sort(orderBy[order])) {
    const group = order === 'module' ? moduleName(b) : ''
    if (!rows.has(group)) rows.set(group, [])
    rows.get(group).push(b)
  }
  // Prioritise modules that contain a direct target, with the root first.
  const groups = [...rows].map(([key, items]) => ({
    key,
    items,
    score: items.some((b) => b.goals.some((k) => view.targets.includes(k)))
      ? 2
      : items.some((b) => b.goals.length)
        ? 1
        : 0,
  }))
  groups.sort((a, b) => b.score - a.score)
  for (const g of groups)
    g.open =
      !g.key ||
      (filters.folds.get(g.key) ??
        (list.length <= 80 || !!g.score || groups.length === 1 || (words.length > 0 && list.length < 180)))
  return { groups, counts, words, outside, signatures }
}

// Only text is marked up. Identifiers, title attributes and pasted Lean stay literal.
export function wordPattern(words) {
  const pattern = words.map((w) => w.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&')).join('|')
  return new RegExp('(' + pattern + ')', 'ig')
}
export function highlight(words, escape) {
  if (!words.length) return escape
  const match = wordPattern(words)
  return (text) =>
    String(text)
      .split(match)
      .map((part, i) => (i % 2 ? '<mark>' + escape(part) + '</mark>' : escape(part)))
      .join('')
}

// Keep lexical boundaries in sync with source.formula_tokens. NFKC would
// also merge superscripts, subscripts and blackboard bold symbols.
const operator = /[=≠≤≥<>∈∉≈≡↔→+×*÷∧∨^∣%]/u
const mathToken = /(?:(?![\u3400-\u9fff])[\p{L}\p{N}_])+'*|\S/gu
const word = /^(?![\u3400-\u9fff])[\p{L}\p{N}_]/u
const width = '（）［］｛｝＋－＊／＝＜＞＾：％０１２３４５６７８９'
const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
const variants = new Map([...width].map((ch) => [String.fromCharCode(ch.charCodeAt(0) - 0xfee0), ch]))
for (const [i, ch] of [...letters].entries())
  variants.set(ch, ch === 'h' ? 'ℎ' : String.fromCodePoint(0x1d434 + i))
const plain = new Map([...variants].map(([base, variant]) => [variant, base]))
const foldMath = (s) =>
  s.replace(/[（）［］｛｝＋－＊／＝＜＞＾：％０-９ℎ\u{1d434}-\u{1d467}]/gu, (ch) => plain.get(ch) ?? ch)
function formulaTokens(query) {
  query = foldMath(query.trim())
  if (
    (!operator.test(query) && !/^(?:theorem |lemma |\(|\[|\{).*:/u.test(query)) ||
    !/[\p{L}\p{N}_]/u.test(query)
  )
    return
  return query.match(mathToken)
}

// Match source.pdf_pattern directly on original UTF-16 text. In particular,
// italic Latin glyphs can occupy two code units while plain letters take one.
export function pdfPattern(query, flags = 'gu') {
  const literal = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const variant = (c) => (variants.has(c) ? '[' + literal(c + variants.get(c)) + ']' : literal(c))
  const tokens = formulaTokens(query)
  if (tokens) {
    const parts = tokens.map((token, i) => {
      const space = !i ? '' : word.test(tokens[i - 1]) && word.test(token) ? '\\s+' : '\\s*'
      return space + [...token].map(variant).join('')
    })
    if (word.test(tokens[0])) parts.unshift('(?<!(?![\\u3400-\\u9fff])[\\p{L}\\p{N}_])')
    if (word.test(tokens.at(-1))) parts.push("(?!'|(?![\\u3400-\\u9fff])[\\p{L}\\p{N}_])")
    return new RegExp('(' + parts.join('') + ')', flags.replace('i', ''))
  }
  const digits = (s) => [...s].map((c) => (/[0-9]/.test(c) ? variant(c) : literal(c))).join('')
  const text = query.replace(/[０-９－]/gu, foldMath)
  const range = text.match(/^([0-9]+)\s*[-–]\s*([0-9]+)$/u)
  if (range) {
    const cite = ['第', digits(range[1]), '[-–]', digits(range[2]), '[行页]'].join('\\s*')
    return new RegExp('(' + cite + '|' + digits(text) + ')', flags)
  }
  if (/^(?:第\s*)?[0-9]+(?:\s*[-–]\s*[0-9]+)?\s*[行页]$/u.test(text)) {
    const parts = text.match(/[0-9]+|\S/gu).map((s) => (/^[-–]$/u.test(s) ? '[-–]' : digits(s)))
    return new RegExp('(' + parts.join('\\s*') + ')', flags)
  }
  if (/^[A-Za-z]$/u.test(foldMath(text))) return new RegExp('(' + variant(foldMath(text)) + ')', flags)
  const terms = text.split(/(?<=[\u3400-\u9fff])\s*(?=[0-9])|(?<=[0-9])\s*(?=[\u3400-\u9fff])/u)
  return new RegExp('(' + terms.map(digits).join('\\s*') + ')', flags)
}

export function formulaMatch(query, esc) {
  const terms = formulaTokens(query)
  if (!terms) return
  const find = (text) => {
    if (!text) return
    if (!foldMath(text).includes(terms[0])) return
    const tokens = [...text.matchAll(mathToken)]
    const values = tokens.map((m) => foldMath(m[0]))
    let part
    for (let i = 0; i + terms.length <= tokens.length; i++) {
      if (terms[0] !== values[i] || !terms.every((t, j) => t === values[i + j])) continue
      const end = i + terms.length
      if (['theorem', 'lemma'].includes(terms[0]) && terms.includes(':') && end < tokens.length) continue
      const hit = { start: tokens[i].index, end: tokens[end - 1].index + tokens[end - 1][0].length, score: 2 }
      if (!operator.test(values[i - 1]) && !operator.test(values[end])) return hit
      part ??= { ...hit, score: 1 }
    }
    return part
  }
  function mark(value, limit = Infinity) {
    const text = String(value ?? '')
    const hit = find(text)
    if (!hit) return esc(text)
    const i = Math.max(0, Math.min(text.length - limit, hit.start - 14))
    const j = Math.max(i + limit, hit.end)
    return (
      (i ? '…' : '') +
      esc(text.slice(i, hit.start)) +
      '<mark>' +
      esc(text.slice(hit.start, hit.end)) +
      '</mark>' +
      esc(text.slice(hit.end, j)) +
      (j < text.length ? '…' : '')
    )
  }
  function claim(node, label) {
    const hit = find(node.statement)
    const header = node.header && !/^private\s/u.test(node.header) && find(node.header)
    if (header && terms.includes(':')) header.score += ['theorem', 'lemma'].includes(terms[0]) ? 2 : 1
    if (header && (!hit || header.score > hit.score)) return { ...header, text: node.header }
    if (hit) return { ...hit, text: node.statement }
    const title = find(label)
    if (title) return { ...title, text: label }
  }
  return { find, mark, claim }
}

export function libraryControls({ ic }) {
  return `<div class="shelfControls">
      <label class="sheetSearch">${ic('search', 17)}
        <input id="librarySearch" type="search" maxlength="160" autocomplete="off" placeholder="${tr('编号、名称、声明、文件', 'ID, name, declaration or file')}" aria-label="${tr('搜索 Lean 库', 'Search Lean library')}">
      </label>
      <div id="libraryScopes" role="group" aria-label="${tr('声明范围', 'Declaration scope')}">
        ${Object.entries(scopeLabels)
          .map(
            ([key, name]) =>
              `<button data-scope-filter="${key}" aria-controls="libraryList" title="${name}" aria-label="${name}">${tr(name, scopeNames[key])}</button>`,
          )
          .join('')}
      </div>
      <div class="shelfBar">
        <div id="libraryKinds" role="group" aria-label="${tr('类型', 'Type')}"></div>
        <label class="order">${ic('sort', 15)}
          <select id="libraryOrder" aria-label="${tr('排列方式', 'Sort by')}">
            <option value="module">${tr('按模块', 'Module')}</option><option value="id">${tr('按编号', 'ID')}</option>
            <option value="name">${tr('按名称', 'Name')}</option><option value="updated">${tr('最近更新', 'Recently updated')}</option>
          </select>${ic('down', 13)}
        </label>
      </div>
    </div><div id="libraryList"></div>`
}
export function libraryRows(view, filters, tools, truncated, limits = []) {
  const { ic, entity, esc } = tools
  const { groups, counts, words, outside, signatures } = results(view, filters)
  const formula = formulaMatch(filters.query, esc)
  const hl = formula ? esc : tools.marker ? tools.marker(filters.query, esc) : highlight(words, esc)
  const kinds = Object.entries(kindLabels)
    .map(
      ([key, text]) =>
        `<button data-kind-filter="${key}" aria-pressed="${key === filters.kind}">${text}<small>${counts[key]}</small></button>`,
    )
    .join('')
  const note = truncated
    ? `<div class="indexNotice">${ic('alert', 14)}${esc(limits.join(tr('、', ', ')) || tr('索引不完整', 'Incomplete index'))}</div>`
    : ''
  if (!groups.length) {
    const filtering = words.length || filters.kind !== 'all'
    const text = !view.blocks.length
      ? view.past
        ? tr('此时暂无声明', 'No declarations at this point')
        : tr('暂无声明', 'No declarations')
      : filtering
        ? tr('无匹配声明', 'No matching declarations')
        : filters.scope === 'project'
          ? tr('暂无项目成果', 'No project results yet')
          : tr('暂无外部依赖', 'No external dependencies')
    const more = outside
      ? `<button class="subtle" data-scope-filter="all">${words.length ? tr('搜索全部声明', 'Search all declarations') : tr('查看全部声明', 'Show all declarations')}${ic('next', 14)}</button>`
      : ''
    const reset = filtering
      ? `<button class="subtle" data-action="clearFilters">${tr('清除筛选', 'Clear filters')}</button>`
      : ''
    return {
      kinds,
      body:
        note +
        `<div class="noResults">${ic(filtering ? 'search' : 'book', 24)}<span role="status">${text}</span>${more || reset ? `<div>${more}${reset}</div>` : ''}</div>`,
    }
  }
  // Scope, search, counts and references span the whole index. Page only
  // the sorted declarations so even a single huge module stays bounded.
  const size = 80,
    total = counts[filters.kind],
    last = Math.ceil(total / size) - 1
  const page = (filters.page = Math.min(last, filters.page || 0))
  const pager =
    last > 0
      ? `<div class="libPages" role="group" aria-label="${tr('声明分页', 'Declaration pages')}">
    <button data-lib-page="${page - 1}" ${page ? '' : 'disabled'} aria-label="${tr('上一页', 'Previous page')}">${ic('prev', 14)}</button>
    <span aria-live="polite">${page + 1} / ${last + 1}</span>
    <button data-lib-page="${page + 1}" ${page < last ? '' : 'disabled'} aria-label="${tr('下一页', 'Next page')}">${ic('next', 14)}</button>
  </div>`
      : ''
  const allClosed = groups.every((g) => !g.open)
  const groupTools =
    filters.order === 'module' && groups.length > 1
      ? `<div class="moduleTools">
    <span>${groups.length} ${tr('个模块', groups.length === 1 ? 'module' : 'modules')}</span>${pager}<button data-expand-groups="${allClosed}">${ic(allClosed ? 'expandRows' : 'foldRows', 14)}${allClosed ? tr('全部展开', 'Expand all') : tr('全部收起', 'Collapse all')}</button></div>`
      : pager
  function row(b) {
    const checked = ['accepted', 'verified'].includes(b.status)
    const state = evidenceLabel(b)
      ? `<small class="rowState" title="${evidenceLabel(b)}">${tr('上次已核验', 'Previously verified')}</small>`
      : checked
        ? `<i title="${stateText[b.status]}" class="pass">${ic('shield', 16)}</i>`
        : b.status === 'conditional'
          ? `<small class="rowState conditional">${stateText[b.status]}</small>`
          : b.status === 'draft' || b.status === 'signature'
            ? `<small class="rowState">${b.status === 'draft' ? tr('草稿', 'Draft') : tr('仅声明', 'Signature only')}</small>`
            : ''
    const extra =
      signatures.get(b.id) ||
      (words.length &&
        [
          b.label.fullLabel,
          b.label.originalLabel,
          b.label.originalStatement,
          b.file,
          b.module,
          b.workspace,
          b.keyword,
        ].find(
          (value) =>
            value &&
            words.some(
              (w) =>
                ![title(b), b.name].join(' ').normalize('NFKC').toLowerCase().includes(w) &&
                value.normalize('NFKC').toLowerCase().includes(w),
            ),
        ))
    return `<button class="libraryRow" data-block="${esc(b.id)}" title="${esc(b.workspace + '/' + b.file + ':' + b.line)}">
      <span>${entity(b.label, hl)}<code>${hl(b.name)}</code>${extra ? `<small class="matchExcerpt">${formula ? formula.mark(extra, 96) : hl(tools.excerpt?.(extra, words) || extra)}</small>` : ''}</span>${state}${ic('next', 14)}</button>`
  }
  let offset = 0
  const body = groups
    .map((g) => {
      const start = page * size - offset
      offset += g.items.length
      if (start >= g.items.length || start + size <= 0) return ''
      const shown = g.items.slice(Math.max(0, start), start + size)
      const [workspace, mod] = g.key.split(' / ')
      const label = g.key
        ? `<button class="moduleName" data-module="${esc(g.key)}" aria-expanded="${g.open}" title="${esc(g.key)}">
       <span><small>${hl(workspace)} / </small>${hl(mod)}</span><small>${g.items.length}</small>${ic('down', 14)}</button>`
        : ''
      return `<section class="libGroup">${label}${g.open ? shown.map(row).join('') : ''}</section>`
    })
    .join('')
  return { kinds, body: note + groupTools + body + pager }
}
