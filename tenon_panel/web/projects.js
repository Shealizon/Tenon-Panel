import { apiFetch, metaLine, isEnglish, t, systemMessage } from './i18n.js'
// Project actions are always scoped to the specific row the user opened.
import { formula } from './math.js'
import { catalog } from './entities.js'
import { progressNotice } from './mathlib.js'
import { roles } from './models.js'
import { excerpt, marker, matches, words, texMarker, texPattern } from './search.js'
import { live, projectTag, runModes, stateName, time } from './model.js'

export async function downloadArchive(url, fields, valid) {
  const response = await apiFetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fields),
  })
  if (!response.ok)
    throw new Error(systemMessage((await response.json()).error) || t('导出失败', 'Export failed'))
  const a = document.createElement('a')
  a.download =
    response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] || fields.id + '.zip'
  const blob = await response.blob()
  if (valid && !valid()) return
  a.href = URL.createObjectURL(blob)
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
  return fields.kind === 'copy' ? response.headers.get('X-Tenon-SHA256') : blob
}

const duration = (s) =>
  [Math.floor(s / 3600), Math.floor(s / 60) % 60, Math.floor(s) % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
const bytes = (n) =>
  n < 1048576
    ? Math.ceil(n / 1024) + ' KiB'
    : (n / 1048576).toLocaleString(undefined, { maximumFractionDigits: 1 }) + ' MiB'
const number = (n) => n.toLocaleString(undefined, { maximumFractionDigits: 2 })
function usagePrefix(r) {
  if (r.usage_scope === 'revision') return t('本版 ', 'This revision ')
  if (r.usage_scope === 'recorded') return t('可追溯 ', 'Recorded ')
  return ''
}
function roleMetrics(rows) {
  const keys = Object.keys({ ...roles, director: null, unknown: null }).filter((role) =>
    rows.some((r) => r.by_role?.[role]),
  )
  if (!keys.length) return []
  return [
    [
      rows.some((r) => r.usage_scope)
        ? metaLine([t('角色用量', 'Usage by role'), t('仅含可追溯明细', 'Recorded details only')])
        : t('角色用量', 'Usage by role'),
    ],
    ...keys.map((role) => [
      roles[role]?.[1] || (role === 'director' ? 'Director' : t('其他', 'Other')),
      'by_role',
      (entries) => {
        const data = entries[role]
        if (!data) return '—'
        const parts = [number(data.requests) + t(' 次', data.requests === 1 ? ' request' : ' requests')]
        if (data.model_ms != null)
          parts.push(
            data.model_ms < 10000 ? number(data.model_ms / 1000) + ' s' : duration(data.model_ms / 1000),
          )
        if (data.tokens != null) parts.push(number(data.tokens) + t(' Token', ' tokens'))
        if (data.api_cents != null)
          parts.push('¥' + (data.api_cents / 100).toLocaleString(undefined, { maximumFractionDigits: 5 }))
        if (data.standard_credits != null)
          parts.push(number(data.standard_credits) + t(' 标准点', ' credits'))
        if (data.partial) parts.push(t('记录不完整', 'Partial'))
        return parts
      },
    ]),
  ]
}
const metrics = [
  [t('概览', 'Overview')],
  [
    t('验收', 'Acceptance'),
    'accepted',
    (_, r) =>
      r.integrity
        ? t('待复核', 'Pending review')
        : r.accepted
          ? t('已通过', 'Passed')
          : r.verdict === 'refuted'
            ? t('证伪交付记录', 'Recorded refutation delivery')
            : r.budget_paused
              ? t('预算暂停', 'Budget pause')
              : stateName[r.state] || t('未验收', 'Not accepted'),
  ],
  [t('运行模式', 'Run mode'), 'mode', (m) => runModes[m]?.label || t('历史模式', 'Past modes')],
  [t('委托目标', 'Requested goals'), 'targets'],
  [t('运行时长', 'Run time'), 'active_s', duration],
  [
    t('请求尝试', 'Request attempts'),
    'calls',
    (n, r) => [
      usagePrefix(r) + number(n),
      r.usage_scope
        ? ''
        : r.charged_calls != null
          ? t('计入预算 ', 'Counted toward budget ') + number(r.charged_calls)
          : n > 0 && t('预算记录不详', 'Budget count unknown'),
      !!r.blocked_calls && t('本地拦截 ', 'Blocked locally ') + number(r.blocked_calls),
    ],
    t(
      '尝试包含本地拦截。预算只统计计入额度的自动请求。',
      'Attempts include locally blocked requests. The budget counts only charged automatic requests.',
    ),
  ],
  [
    t('Token', 'Tokens'),
    'tokens',
    (n, r) => [
      usagePrefix(r) + number(n),
      r.missing_usage_calls ? number(r.missing_usage_calls) + t(' 次缺计量', ' missing usage records') : '',
    ],
    t(
      '仅统计已记录的用量。缺计量指已启动但未取得用量的请求，不含本地拦截。',
      'Recorded usage only. Missing records count started requests without usage and exclude local blocks.',
    ),
  ],
  [t('缓存命中', 'Cache hit rate'), 'cache_hit_pct', (n) => number(n) + '%'],
  [t('标准额度', 'Standard credits'), 'standard_credits'],
  [
    t('累计 API 预估费用', 'Estimated total API cost'),
    'api_cents',
    (n, r) =>
      r.api_incomplete
        ? t('记录不完整', 'Incomplete records')
        : '¥' + (n / 100).toLocaleString(undefined, { maximumFractionDigits: 5 }),
  ],
  [t('证明结果', 'Proof results')],
  [t('已证明', 'Proved'), 'proved'],
  [t('条件证明', 'Conditional proof'), 'conditional'],
  [
    t('计划中的证伪记录', 'Recorded refutations in plan'),
    'refuted',
    (n, r) => (r.integrity ? '—' : number(n)),
  ],
  [t('未证明', 'Unproved'), 'pending'],
  [t('定义', 'Definitions'), 'definitions'],
  [t('模型用量', 'Model usage')],
  [t('缓存输入', 'Cached input'), 'cached_input'],
  [t('未缓存输入', 'Uncached input'), 'uncached_input'],
  [t('输出', 'Output'), 'output'],
  [t('并发上限', 'Slot limit'), 'max_agents'],
  [t('峰值并发', 'Peak concurrency'), 'peak_agents'],
  [t('模型占用率', 'Model utilization'), 'occupancy_pct', (n) => number(n) + '%'],
  [t('模型累计', 'Total model time'), 'model_s', duration],
  [t('运行效率', 'Efficiency')],
  [
    t('项目受阻', 'Project blocks'),
    'project_blocks',
    number,
    t('不含预算暂停和额度读取失败', 'Excludes budget and quota stops'),
  ],
  [
    t('目标问题记录', 'Goal issues'),
    'issues',
    number,
    t('同一目标可多次报告问题', 'One goal may have several issues'),
  ],
  [t('预算暂停', 'Budget stops'), 'budget_stops'],
  [t('额度读取失败', 'Quota unavailable'), 'quota_stops'],
  [t('重规划次数', 'Replans'), 'replans'],
  [t('总跨度', 'Elapsed time'), 'elapsed_s', duration],
  [t('工程准备', 'Setup'), 'setup_s', duration],
  [t('中断间隔', 'Pauses'), 'paused_s', duration],
  [t('Lean 检查累计', 'Total Lean check time'), 'lean_s', duration],
  [t('Lean 排队累计', 'Total Lean queue time'), 'lean_wait_s', duration],
  [t('正式核验累计', 'Total verification time'), 'verify_s', duration],
  [t('峰值内存', 'Peak memory'), 'peak_rss_bytes', bytes],
  [t('CPU 累计', 'Total CPU time'), 'cpu_s', duration],
  [
    t('项目大小', 'Project size'),
    'size_bytes',
    bytes,
    t('不含构建缓存及 Git 文件', 'Excludes build cache and Git files'),
  ],
]
export function comparisonNote([a, b]) {
  const warning = []
  if (b)
    for (const [k, name] of [
      ['question_key', t('题面', 'Problem')],
      ['environment_key', t('环境', 'Environment')],
    ]) {
      if (!a[k] || !b[k]) warning.push(name + t('未确认', ' unconfirmed'))
      else if (a[k] !== b[k]) warning.push(name + t('不同', ' differs'))
    }
  if (a.partial || b?.partial) warning.push(t('计量记录不完整', 'Incomplete usage data'))
  if ([a, b].some((r) => r?.partial && r.missing_usage_calls == null))
    warning.push(t('缺失次数未确认', 'Missing count unknown'))
  return warning.join(t('，', ', '))
}
const nameKey = (value) => value.trim().replace(/\s+/g, ' ').normalize().toLowerCase()
export function projectSuffixes(rows, label = (r) => r.title || r.statement || r.id) {
  const groups = new Map(),
    result = new Map()
  for (const r of rows) {
    const key = nameKey(label(r))
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(r.id)
  }
  for (const ids of groups.values()) {
    if (ids.length < 2) continue
    const width = [6, 10].find((n) => new Set(ids.map((id) => id.slice(-n))).size === ids.length)
    for (const id of ids) result.set(id, width ? id.slice(-width) : id)
  }
  return result
}
export function duplicateTitle(sourceTitle, rows = []) {
  const clean =
    String(sourceTitle ?? '')
      .replace(/\s+/g, ' ')
      .trim() || t('项目', 'Project')
  const base = clean.replace(/\s+(?:副本|Copy)(?:\s+\d+)?$/i, '').trim() || clean
  const existing = new Set(rows.map((r) => nameKey(String(r ?? ''))))
  const word = isEnglish() ? ' Copy' : ' 副本'
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? word : word + ' ' + n
    const head = base.slice(0, 80 - suffix.length).trimEnd() || t('项目', 'Project')
    const candidate = head + suffix
    if (!existing.has(nameKey(candidate))) return candidate
  }
}
// Same bounded, numbered preview for source citations and draft attachments.
export function showPassage(root, lines, esc, line = 0, end = 0, { position, tex } = {}) {
  root.insertAdjacentHTML(
    'beforeend',
    `<div class="pmPage">
      <button class="subtle">${t('上一段', position ? 'Previous' : 'Previous passage')}</button>
      <span role="status"></span>
      <button class="subtle">${t('下一段', position ? 'Next' : 'Next passage')}</button>
    </div><pre tabindex="0" class="pmText"></pre>`,
  )
  const [prev, next] = root.querySelectorAll('.pmPage button')
  const pre = root.querySelector('.pmText')
  const label = root.querySelector('.pmPage span')
  let first = Math.max(0, Number(line) - 1)
  let last = Math.max(first, Number(end) - 1)
  let offset = position?.offset ?? Math.max(0, first - 5)
  let query,
    mark = esc
  const input = position && document.createElement('input')
  if (input) {
    const hint = t(
      '跳至行号或搜索原文。搜数字请加引号，如 “135”。回车找下一处。',
      'Jump to a line or search text. Quote numbers like "135" to search. Enter finds the next match.',
    )
    const foldDigits = (s) => s.replace(/[０-９]/g, (c) => c.normalize('NFKC'))
    input.type = 'text'
    input.maxLength = 200
    input.setAttribute('aria-label', hint)
    input.title = hint
    label.before(input)
    label.className = 'pmReadingRange'
    input.onfocus = () => {
      input.placeholder = t('行号/原文/“135”', 'Line, text, "135"')
    }
    input.onblur = () => {
      input.placeholder = label.textContent
      input.setCustomValidity('')
    }
    input.onkeydown = (e) => {
      if (e.isComposing || !['Enter', 'Escape'].includes(e.key)) return
      e.preventDefault()
      e.stopPropagation()
      const q = input.value.trim()
      if (e.key === 'Escape' || !q) {
        input.value = ''
        input.blur()
        return
      }
      // Only an existing line takes precedence over a text match. Quotes force a search.
      const digits = foldDigits(q)
      const numeric = /^\d+$/.test(digits)
      const quoted = /^(?:"\d+"|“\d+”)$/.test(digits)
      const term = quoted ? digits.slice(1, -1) : numeric ? digits : q
      let at = numeric ? Number(digits) - 1 : -1
      const jump = at >= 0 && at < lines.length
      if (!jump) {
        const pattern = tex && texPattern(term)
        const matches = (s) =>
          (numeric || quoted ? foldDigits(s) : s).includes(term) || (pattern && s.search(pattern) >= 0)
        at = lines.findIndex((s, i) => (q !== query || i > first) && matches(s))
        if (at < 0 && q === query) at = lines.findIndex(matches)
      }
      if (at < 0) {
        const message = numeric
          ? t('请输入 1–', 'Enter 1–') + lines.length
          : t('未找到匹配内容', 'No matches')
        input.setCustomValidity(message)
        input.reportValidity()
        input.select()
        return
      }
      input.setCustomValidity('')
      query = jump ? '' : q
      mark = jump ? esc : marker(term, esc)
      if (!jump && tex) mark = texMarker(term, esc, mark)
      offset = Math.floor(at / 200) * 200
      first = last = at
      line = at + 1
      position.line = line
      draw()
      if (jump) {
        input.value = ''
        input.blur()
      } else input.select()
    }
    input.oninput = () => input.setCustomValidity('')
    line = position.line || 0
    first = last = line - 1
    // Reflow can move a long line far outside the visible passage.
    const resize = new ResizeObserver(center)
    resize.observe(pre)
    root.closest('dialog')?.addEventListener('close', () => resize.disconnect(), { once: true })
  }
  function center() {
    const anchor = pre.querySelector('.highlight')
    if (anchor) pre.scrollTop = Math.max(0, anchor.offsetTop - pre.offsetTop - pre.clientHeight / 3)
  }
  function draw(direction = 0) {
    offset += direction * 200
    if (input && direction) input.value = ''
    const base = Math.max(0, offset)
    const limit = Math.min(offset + 200, lines.length)
    prev.disabled = base === 0
    next.disabled = limit >= lines.length
    label.textContent = t('第 ', 'Lines ') + (base + 1) + '–' + limit + t(' 行', '')
    if (input) {
      position.offset = offset
      label.textContent = base + 1 + '–' + limit + ' / ' + lines.length + t(' 行', ' lines')
      input.placeholder = label.textContent
    }
    pre.innerHTML = lines
      .slice(base, limit)
      .map(
        (s, i) =>
          `<span class="${line && base + i >= first && base + i <= last ? 'highlight' : ''}"><i>${base + i + 1}</i><samp>${mark(s)}</samp></span>`,
      )
      .join('')
    pre.scrollTop = direction < 0 ? pre.scrollHeight : 0
    if (!direction) center()
  }
  prev.onclick = () => draw(-1)
  next.onclick = () => draw(1)
  draw()
}

// Read only the same typed blocks used by Markdown and the PDF. Links are local
// to this dialog and never replace the current project or its browser history.
function paperView(paper, esc) {
  const inline = (tokens) =>
    tokens
      .map(([kind, x, target]) => {
        if (kind === 'ref')
          return `<button type="button" class="pmCite" data-dest="${esc(target)}">${esc(x)}</button>`
        if (kind === 'math' || kind === 'raw') {
          const html = kind === 'math' ? formula({ body: x, display: !!target }) : ''
          const value =
            html && !html.includes('class="texRaw"')
              ? html
              : `<span class="pmRaw">${t('公式待核对', 'Check formula')} <code>${esc(x)}</code></span>`
          return target
            ? `<span class="pmEquation" tabindex="-1" data-anchor="eq${esc(target)}">${value}<small>(${esc(target)})</small></span>`
            : value
        }
        if (kind === 'code') return `<code>${esc(x)}</code>`
        if (kind === 'strong') return `<strong>${inline(x)}</strong>`
        if (kind === 'em') return `<em>${inline(x)}</em>`
        if (kind === 'strike') return `<s>${inline(x)}</s>`
        return esc(x)
      })
      .join('')
  const block = (b) => {
    if (b.type === 'claim')
      return `<h4 tabindex="-1" data-anchor="${esc(b.anchor)}">${esc(b.title)}${b.subtitle ? '　' + esc(b.subtitle) : ''}${b.state ? ` <small>${esc(b.state)}</small>` : ''}</h4>`
    if (b.type === 'caption') return `<h5>${esc(b.title)}</h5>`
    if (b.type === 'heading') return `<h5>${inline(b.text)}</h5>`
    if (b.type === 'list')
      return `<p class="pmPoint" style="--depth:${Math.min(6, Number(b.depth) || 0)}"><span>${b.marker === '-' ? '•' : esc(b.marker)}</span><span>${inline(b.text)}</span></p>`
    if (b.type === 'quote') return `<blockquote>${inline(b.text)}</blockquote>`
    if (b.type === 'code') return `<pre><code>${esc(b.value)}</code></pre>`
    if (b.type === 'table')
      return `<div class="pmTable"><table>${b.rows.map((row, i) => `<tr>${row.map((cell) => (i ? `<td>${inline(cell)}</td>` : `<th scope="col">${inline(cell)}</th>`)).join('')}</tr>`).join('')}</table></div>`
    return `<p>${inline(b.text)}</p>`
  }
  const labels = new Map(paper.appendix.map((row) => [row.anchor, row.label]))
  const appendix = paper.appendix
    .map((row) => {
      const title = row.label
        ? inline([['ref', row.label, row.anchor]])
        : `<span tabindex="-1" data-anchor="${esc(row.anchor)}">${t('相关命题', 'Mention')}</span>`
      const names = Array.from(new Set([row.alias, row.goal, row.file].filter(Boolean)))
      const uses = (row.uses || [])
        .filter((link) => labels.has(link))
        .map((link) => inline([['ref', labels.get(link), link]]))
      const references = uses.length
        ? `<small>${t('正文依据 ', 'See ')}${uses.join(t('、', ', '))}</small>`
        : ''
      const fields = [
        [t('出处', 'Source'), row.source],
        [t('实际调用', 'Calls'), row.calls],
        [t('外部调用', 'External calls'), row.imports],
        [t('调用预设', 'Preset calls'), row.preset_calls],
        [t('依赖声明', 'Dependencies'), row.dependencies],
        [t('源文件 SHA-256', 'Source SHA-256'), row.source_hash],
      ].filter(([, v]) => v?.length)
      return `<div>${title} <small>${metaLine(names)}</small>
    ${row.verification ? `<small>${esc(row.verification)}</small>` : ''}
    ${references}
    ${row.signature || row.declaration ? `<pre><code>${esc(row.signature || row.declaration)}</code></pre>` : ''}
    ${fields.length ? `<dl>${fields.map(([name, value]) => `<dt>${name}</dt><dd>${esc(Array.isArray(value) ? value.join(t('、', ', ')) : value)}</dd>`).join('')}</dl>` : ''}
    </div>`
    })
    .join('')
  return `<h2>${esc(paper.title)}</h2><small>${esc(paper.status)}</small>
  ${paper.sections.map((s) => `<section><h3>${esc(s.title)}</h3>${s.blocks.map(block).join('')}</section>`).join('')}
  ${appendix ? `<details class="pmAppendix"><summary>${t('附录　形式化声明', 'Appendix　Formal statements')}</summary>${appendix}</details>` : ''}`
}

export function installProjects({
  canTransfer,
  canPurge,
  onDeleted,
  openJournal,
  $,
  ic,
  esc,
  toast,
  post,
  view,
  poll,
  select,
  studio,
  refreshChoices,
  projectName,
  projectStatus,
}) {
  const modal = document.createElement('dialog')
  modal.id = 'projectDialog'
  modal.setAttribute('aria-labelledby', 'projectHeading')
  document.body.append(modal)
  const api = (op, id, fields = {}) => post('/api/projects/' + op, { id, ...fields })
  const name = (id) => projectName(view().index.find((r) => r.id === id) || { id })
  const suffixes = (rows = view().index) => projectSuffixes(rows, projectName)
  let revision = 0,
    compareId = '',
    working = null,
    context = null,
    followsPage = false,
    exportOptions = null,
    lastCitations = null,
    busy = false,
    comparison = null
  // A page action follows the displayed delivery. A picker action belongs to its explicit row.
  function syncRun(run) {
    const imported = $('tgTransfer')
    if (run && imported?.dataset.imported === run.id) imported.remove()
    if (lastCitations && run?.id !== lastCitations.id) lastCitations = null
    const key = run && JSON.stringify([run.id, run.revision, run.state, run.delivery?.fingerprint])
    if ((context?.key ?? null) === key) return
    context = run ? { key, id: run.id } : null
    if (followsPage && modal.open) {
      revision++
      modal.close()
    }
    if (working?.page) {
      working.button.disabled = false
      working = null
    }
    $('deliveryDialog')?.close()
    if (run) {
      for (const el of document.querySelectorAll('[data-wait-project]')) {
        el.disabled = false
        delete el.dataset.waitProject
      }
    } else {
      for (const el of document.querySelectorAll(
        '.pmResult button:enabled,[data-delivery]:enabled,[data-project="export"]:enabled',
      )) {
        el.disabled = true
        el.dataset.waitProject = ''
      }
    }
  }
  function show(title, body, layout = '', page = false, context = '') {
    followsPage = page
    exportOptions = null
    revision++
    modal.dataset.layout = layout
    modal.innerHTML = `<div class="pmHead"><h2 id="projectHeading" title="${esc([title, context].filter(Boolean).join(' '))}">${esc(title)}${context ? ` <small>${esc(context)}</small>` : ''}</h2>
      <button class="icon" data-project="cancel" aria-label="${t('关闭', 'Close')}">${ic('close')}</button></div>
      <div class="pmBody">${body}</div><p class="pmError" role="alert"></p>`
    if (!modal.open) modal.showModal()
    else modal.querySelector('button').focus({ preventScroll: true })
    return revision
  }
  modal.addEventListener('cancel', (e) => {
    if (busy) e.preventDefault()
  })
  modal.addEventListener('close', () => {
    if (!modal.open) {
      revision++
      busy = false
      modal.replaceChildren()
    }
  })
  modal.addEventListener('click', (e) => {
    if (busy || e.target !== modal) return
    const r = modal.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) modal.close()
  })
  function error(e) {
    if (modal.open) modal.querySelector('.pmError').textContent = e.message
    else toast(e.message)
  }
  const btn = (id, op, icon, label, extra = '') =>
    `<button data-project="${op}" data-id="${esc(id)}" ${extra}>${ic(icon, 17)}${esc(label)}</button>`
  // One set of actions, inline when space permits and in the popover otherwise.
  function toggles(row, inline) {
    const action = (op, icon, label, reason) => {
      const hint =
        row.state === 'preparing'
          ? t('工程准备中，暂不可更改', 'Project setup in progress. Changes are unavailable.')
          : reason
      const props = `aria-pressed="${!!row[op]}" title="${hint || label}" ${hint ? 'disabled' : ''}`
      return inline
        ? `<button class="icon" data-project="${op}" data-id="${esc(row.id)}" aria-label="${label}" ${props}>${ic(icon, 17)}</button>`
        : btn(row.id, op, icon, label, props)
    }
    return (
      action('favorite', 'star', row.favorite ? t('取消收藏', 'Unfavorite') : t('收藏', 'Favorite')) +
      action(
        'archived',
        'archive',
        row.archived ? t('取消归档', 'Unarchive') : t('归档', 'Archive'),
        !row.archived && live(row.state) ? t('请先暂停项目再归档', 'Pause before archiving') : '',
      )
    )
  }
  function tools(row, label) {
    return `<div class="pmTools">${toggles(row, true)}
      <button class="icon pmMore" data-project="menu" data-id="${esc(row.id)}" popovertarget="projectMenu"
        aria-expanded="false" title="${t('项目操作', 'Project actions')}" aria-label="${esc(label)} ${t('的项目操作', 'project actions')}">${ic('more')}</button></div>`
  }
  const menu = document.createElement('div')
  menu.id = 'projectMenu'
  menu.className = 'pmActions'
  menu.setAttribute('popover', 'auto')
  menu.setAttribute('role', 'group')
  document.body.append(menu)
  // The popover and preview are scoped to one list. The same project can be visible
  // both on the home screen and inside the drawer at the same time.
  let trigger = null,
    owner = null
  const tooltip = document.createElement('div')
  tooltip.id = 'projectPreview'
  tooltip.setAttribute('role', 'tooltip')
  tooltip.hidden = true
  document.body.append(tooltip)
  let anchor = null,
    timer
  function hidePreview() {
    clearTimeout(timer)
    anchor?.removeAttribute('aria-describedby')
    anchor = null
    tooltip.hidden = true
  }
  function projectFields(r) {
    return [
      [t('项目集', 'Collection'), view().collections?.groupName(r.id)],
      [t('收藏', 'Favorite'), r.favorite ? t('已收藏', 'Starred') : t('未收藏', 'Not starred')],
      [t('运行模式', 'Run mode'), runModes[r.mode]?.label || t('历史模式', 'Legacy')],
      [t('运行状态', 'Status'), projectStatus(r).label],
      [r.updated ? t('最近更新', 'Updated') : t('创建时间', 'Created'), time(r.updated || r.created, true)],
    ]
  }
  function showPreview() {
    if (!anchor?.isConnected || trigger || document.querySelector('dialog[open]')) return hidePreview()
    const r = view().index.find((r) => r.id === anchor.dataset.select)
    if (!r) return hidePreview()
    const box = anchor.getBoundingClientRect()
    if (!box.height || box.bottom < 0 || box.top > innerHeight) return hidePreview()
    const [[, folder], [, star], [modeLabel, mode], [statusLabel], [dateLabel, date]] = projectFields(r)
    const context = anchor.dataset.match
    tooltip.innerHTML = `<strong>${esc(projectName(r))}</strong>
      ${context ? `<div class="pmContext">${esc(context)}</div>` : ''}
      <div class="pmPreviewSummary">
        ${folder ? `<span>${ic('folder', 15)}<bdi>${esc(folder)}</bdi></span>` : ''}
        <span class="${r.favorite ? 'pmFavorite' : ''}">${ic('star', 15)}${star}</span>
      </div>
      <dl><dt>${modeLabel}</dt><dd>${esc(mode)}</dd>
      <dt>${statusLabel}</dt><dd>${projectStatus(r).html}</dd>
      <dt>${dateLabel}</dt><dd>${esc(date)}</dd></dl>`
    tooltip.hidden = false
    const w = tooltip.offsetWidth,
      h = tooltip.offsetHeight
    const drawer = anchor.closest('#sheet')
    const edge = drawer?.getBoundingClientRect().left ?? box.left
    const left = edge - w - 8
    const x = left >= 8 ? left : Math.max(8, Math.min(innerWidth - w - 8, box.left))
    const y = left >= 8 ? box.top : box.bottom + h + 16 <= innerHeight ? box.bottom + 6 : box.top - h - 6
    tooltip.style.left = x + 'px'
    tooltip.style.top = Math.max(8, Math.min(innerHeight - h - 8, y)) + 'px'
    anchor.setAttribute('aria-describedby', tooltip.id)
  }
  function schedulePreview(b) {
    if (anchor === b) return
    hidePreview()
    if (!b || trigger || b.closest('.pmItem')?.querySelector('.clCheck')) return
    anchor = b
    timer = setTimeout(showPreview, 340)
  }
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return
    schedulePreview(e.target.closest('.pmItem .choice'))
  })
  document.addEventListener('pointerout', (e) => {
    if (anchor && !anchor.contains(e.relatedTarget)) hidePreview()
  })
  document.addEventListener('focusin', (e) =>
    schedulePreview(e.target.closest('.pmItem .choice:focus-visible')),
  )
  document.addEventListener('focusout', hidePreview)
  document.addEventListener('pointerdown', hidePreview, true)
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && !tooltip.hidden) {
        e.stopPropagation()
        e.preventDefault()
        hidePreview()
      }
    },
    true,
  )
  window.addEventListener('resize', hidePreview)
  window.addEventListener(
    'scroll',
    (e) => {
      // A late scroll event can follow pointerover as the drawer settles.
      // Wait for scrolling to stop if the pointer still rests on the same row.
      const pending = anchor
      hidePreview()
      if (pending?.matches(':hover') && (e.target === $('projectList') || e.target === $('sheetBody')))
        schedulePreview(pending)
      if (trigger && e.target !== menu) positionMenu()
    },
    true,
  )

  function syncMenu() {
    if (anchor && !anchor.isConnected) hidePreview()
    if (!trigger) return
    const { id } = trigger.dataset
    const row = view().index.find((r) => r.id === id)
    const button = $(owner)?.querySelector(`.pmMore[data-id="${CSS.escape(id)}"]`)
    if (!button || !row) return menu.hidePopover()
    trigger = button
    button.setAttribute('aria-expanded', 'true')
    menu.setAttribute('aria-label', button.getAttribute('aria-label'))
    const compact = !button.parentNode.querySelector('[data-project=favorite]').offsetWidth
    const folder = btn(id, 'folder', 'goal', t('打开文件夹', 'Open folder'))
    const duplicateHint = live(row.state)
      ? t('请先暂停项目再创建副本', 'Pause the project before duplicating')
      : row.state === 'setup_failed'
        ? t('工程准备未完成，暂不可创建副本', 'Project setup is incomplete')
        : ''
    const content =
      (compact ? toggles(row, false) : '') +
      (row.state === 'preparing'
        ? ''
        : btn(id, 'rename', 'pencil', t('重命名', 'Rename')) +
          btn(
            id,
            'duplicate',
            'duplicate',
            t('创建项目副本', 'Duplicate project'),
            duplicateHint ? `disabled title="${esc(duplicateHint)}"` : '',
          ) +
          (canTransfer
            ? btn(
                id,
                'package',
                'download',
                t('导出项目', 'Export project'),
                duplicateHint
                  ? `disabled title="${esc(t('项目暂停或准备完成后可导出', 'Pause the project or wait for preparation to finish'))}"`
                  : '',
              )
            : '') +
          btn(id, 'copy', 'copy', t('以此新建', 'New from this')) +
          btn(id, 'compare', 'compare', t('对比项目', 'Compare projects')) +
          btn(id, 'summary', 'gauge', t('运行报告', 'Run report')) +
          btn(id, 'info', 'info', t('项目信息', 'Project details'))) +
      (view().collections?.menu(id) || '') +
      folder +
      (canPurge
        ? btn(
            id,
            'delete',
            'trash',
            t('永久删除', 'Delete permanently'),
            live(row.state) || row.state === 'preparing'
              ? `disabled title="${t('请先暂停项目', 'Pause the project first')}"`
              : 'aria-haspopup="dialog"',
          )
        : '')
    if (menu._html !== content) {
      const active = menu.contains(document.activeElement) && document.activeElement.dataset.project
      menu.innerHTML = menu._html = content
      if (active)
        (
          menu.querySelector(`[data-project="${active}"]:enabled`) || menu.querySelector('button:enabled')
        )?.focus({ preventScroll: true })
    }
    positionMenu()
  }
  function positionMenu() {
    if (!trigger) return
    const r = trigger.getBoundingClientRect(),
      sheet = trigger.closest('#projectList'),
      box = sheet?.getBoundingClientRect() || { top: 0, bottom: innerHeight }
    // Keep the last position while a poll replaces or reorders the row.
    if (!r.height || r.bottom <= box.top || r.top >= box.bottom) return
    const above = r.top - 14,
      below = innerHeight - r.bottom - 14
    menu.style.maxHeight = Math.max(above, below) + 'px'
    const h = menu.offsetHeight
    const top = h <= below ? r.bottom + 6 : r.top - h - 6
    menu.style.left = Math.max(8, Math.min(innerWidth - 8, r.right) - menu.offsetWidth) + 'px'
    menu.style.top = Math.max(8, Math.min(top, innerHeight - h - 8)) + 'px'
  }
  menu.addEventListener('beforetoggle', (e) => {
    if (e.newState === 'closed') {
      trigger?.setAttribute('aria-expanded', 'false')
      trigger = owner = null
    }
  })
  menu.onkeydown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      const button = trigger
      menu.hidePopover()
      button?.focus({ preventScroll: true })
      return
    }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return
    e.preventDefault()
    const items = [...menu.querySelectorAll('button:enabled')],
      i = items.indexOf(document.activeElement)
    items[
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? items.length - 1
          : (i + (e.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length
    ].focus()
  }
  new ResizeObserver(syncMenu).observe($('sheet'))
  async function update(id, key, value) {
    const result = await api('update', id, { changes: { [key]: value } })
    const row = view().index.find((r) => r.id === id)
    if (row) Object.assign(row, result)
    modal.close()
    toast(
      key === 'title'
        ? t('已重命名', 'Renamed')
        : key === 'favorite'
          ? value
            ? t('已收藏', 'Added to favorites')
            : t('已取消收藏', 'Removed from favorites')
          : value
            ? t('已归档', 'Archived')
            : t('已取消归档', 'Unarchived'),
    )
    if ($('choices')) refreshChoices()
    poll()
  }
  function nameHint(input, id) {
    const names = new Set(
      view()
        .index.filter((r) => r.id !== id)
        .map((r) => nameKey(projectName(r))),
    )
    const note = document.createElement('small')
    note.className = 'pmHint'
    note.role = 'status'
    input.after(note)
    const updateHint = () => {
      note.textContent = names.has(nameKey(input.value))
        ? t('已有同名项目，将显示短编号。', 'Duplicate name. Short IDs will be shown.')
        : ''
    }
    input.addEventListener('input', updateHint)
    updateHint()
  }
  function rename(id) {
    show(
      t('重命名', 'Rename') + projectTag(suffixes().get(id)),
      `<form><input aria-label="${t('项目名称', 'Project name')}" name="title" required maxlength="80" autocomplete="off" value="${esc(name(id))}">
      <div class="actions"><button class="secondary" type="button" data-project="cancel">${t('取消', 'Cancel')}</button>
      <button class="primary" type="submit">${t('保存', 'Save')}</button></div></form>`,
    )
    const form = modal.querySelector('form'),
      input = form.elements.title
    nameHint(input, id)
    input.select()
    form.onsubmit = async (e) => {
      e.preventDefault()
      if (!input.value.trim()) {
        input.focus()
        return error(new Error(t('请输入项目名称', 'Enter a project name')))
      }
      const submit = form.querySelector('[type=submit]')
      submit.disabled = true
      try {
        await update(id, 'title', input.value.trim())
      } catch (e) {
        error(e)
      } finally {
        submit.disabled = false
      }
    }
  }
  const transfer = (data) => post('/api/projects/transfer', data)
  const transferKey = 'tenon.copy.job'
  let activeJob = ''
  if (canTransfer) {
    const receive = document.createElement('button')
    receive.id = 'importCopy'
    receive.className = 'icon'
    receive.title = t('导入项目', 'Import project')
    receive.setAttribute('aria-label', receive.title)
    receive.innerHTML = ic('dependencies', 17)
    receive.onclick = () => importCopy()
    $('newProject').after(receive)
    try {
      const job = sessionStorage.getItem(transferKey)
      if (job) followCopy(job)
    } catch {
      // Browser storage can be disabled. Transfers still work in the current tab.
    }
  }

  const sectionNames = {
    request: t('项目委托', 'Request'),
    lean: t('Lean 源码', 'Lean source'),
    results: t('交付摘要', 'Results'),
    references: t('参考资料', 'References'),
    chat: t('项目对话', 'Project chats'),
    log: t('事件时间线', 'Event timeline'),
  }
  // Digests are scoped to this tab, just like the download that produced them.
  const digests = new Map()
  function digestRow(hash, compact = false) {
    return `<code ${compact ? 'hidden' : ''}>${esc(hash)}</code><button type="button" class="icon" data-project="clipboard" title="${t('复制 SHA-256 摘要', 'Copy SHA-256 digest')}" aria-label="${t('复制摘要', 'Copy digest')}">${ic('copy', 15)}</button>`
  }
  function dismissSuccess(notice) {
    const close = notice.querySelector('.icon:not([data-project])')
    close.onclick = () => notice.remove()
    setTimeout(() => {
      if (!close.isConnected) return
      if (notice.contains(document.activeElement))
        notice.onfocusout = (event) => {
          if (!notice.contains(event.relatedTarget)) notice.remove()
        }
      else notice.remove()
    }, 5500)
  }
  async function exportArchive(id) {
    const previous = $('tgExportCopy')
    if (previous?.dataset.busy) {
      previous.hidden = false
      return
    }
    previous?.remove()
    const last = digests.get(id)
    const tag = show(
      t('导出项目', 'Export project'),
      `<form class="pmPackage">
      <div class="pmModes">
       <label><input type="radio" name="mode" value="full" checked>${t('完整备份', 'Full backup')}</label>
       <label><input type="radio" name="mode" value="share">${t('自选分享', 'Selected files')}</label>
      </div>
      <small class="pmHint" role="status"></small>
      <div class="pmParts" hidden></div>
      ${
        last
          ? `<details class="pmDigest"><summary>${ic('down', 13)}${metaLine([t('上次导出', 'Last export'), last.share ? t('自选分享', 'Selected files') : t('完整备份', 'Full backup'), 'SHA-256'])}</summary>
        <div class="tgTop">${digestRow(last.hash)}</div></details>`
          : ''
      }
      <div class="actions"><button type="button" class="secondary" data-project="cancel">${t('取消', 'Cancel')}</button>
      <button type="submit" class="primary">${t('导出', 'Export')}</button></div>
      </form>`,
      '',
      false,
      name(id) + projectTag(suffixes().get(id)),
    )
    const form = modal.querySelector('form'),
      submit = form.querySelector('[type=submit]'),
      parts = form.querySelector('.pmParts'),
      selected = () => Array.from(form.querySelectorAll('[name=part]:checked'), (input) => input.value)
    function updateMode() {
      const full = form.elements.mode.value === 'full'
      parts.hidden = full
      form.querySelector('.pmHint').textContent = full
        ? t(
            '可恢复项目，含对话、日志和附件。仅发给可信的人。',
            'Restorable. Includes chats, logs and attachments. Share only with trusted recipients.',
          )
        : t('只读分享，不能续跑。', 'Read-only. Cannot resume.')
      submit.disabled = !full && !selected().length
    }
    form.onchange = updateMode
    updateMode()
    form.onsubmit = async (event) => {
      event.preventDefault()
      const share = form.elements.mode.value === 'share'
      if (submit.disabled || (share && !selected().length)) return
      const notice = progressNotice('tgExportCopy')
      notice.dataset.busy = 'true'
      notice.hidden = false
      notice.innerHTML = `<div class="tgTop"><strong>${t('正在导出项目包', 'Exporting project')}</strong><i class="spinner"></i></div><progress></progress>`
      modal.close()
      try {
        const hash = await downloadArchive('/api/projects/export', {
          id,
          kind: 'copy',
          ...(share ? { parts: selected() } : {}),
        })
        if (hash) digests.set(id, { hash, share })
        notice.innerHTML = `<div class="tgTop"><strong>${t('项目包已导出', 'Project exported')}</strong>
          ${hash ? digestRow(hash, true) : ''}
          <button class="icon" aria-label="${t('关闭', 'Close')}">${ic('close', 15)}</button></div>`
        dismissSuccess(notice)
      } catch (e) {
        notice.innerHTML = `<div class="tgTop"><strong>${t('导出失败', 'Export failed')}</strong>
          <button class="icon" aria-label="${t('关闭', 'Close')}">${ic('close', 15)}</button></div>
          <div class="tgTop"><span>${esc(e.message)}</span><button class="subtle">${t('重试', 'Retry')}</button></div>`
        notice.querySelector('.icon').onclick = () => notice.remove()
        notice.querySelector('.subtle').onclick = () => exportArchive(id)
      } finally {
        delete notice.dataset.busy
      }
    }
    parts.innerHTML = `<i class="spinner"></i>`
    try {
      const { parts: available } = await transfer({ id })
      if (!modal.open || revision !== tag) return
      parts.innerHTML = Object.entries(sectionNames)
        .map(
          ([key, label]) =>
            `<label><input name="part" type="checkbox" value="${key}" ${available.includes(key) ? '' : 'disabled'}>${label}</label>`,
        )
        .join('')
    } catch (e) {
      if (modal.open && revision === tag) {
        parts.textContent = ''
        error(e)
      }
    }
  }

  function importCopy(draft, issue) {
    if (activeJob) {
      $('tgTransfer').hidden = false
      return
    }
    const check = t('检查文件', 'Check file')
    show(
      t('打开项目包', 'Open archive'),
      `<form class="pmImport">
      <button type="button" class="secondary pmSelect">${ic('goal', 16)}<span></span></button>
      <input hidden type="file" name="archive" accept=".tenon,.zip" aria-label="${t('项目包', 'Project archive')}">
      <textarea hidden rows="2" name="expected" autocomplete="off" spellcheck="false" aria-label="SHA-256" placeholder="${t('SHA-256 摘要（本机导出可留空）', 'SHA-256 (optional for local exports)')}"></textarea>
      <small class="pmHint" role="status"></small>
      <div class="actions"><button type="button" class="secondary" data-project="cancel">${t('取消', 'Cancel')}</button>
      <button type="submit" class="primary">${check}</button></div></form>`,
    )
    const form = modal.querySelector('form'),
      { archive, expected } = form.elements
    const switcher = form.querySelector('.pmSelect')
    const submit = form.querySelector('[type=submit]')
    let file = draft?.file
    form.oninput = () => {
      modal.querySelector('.pmError').textContent = ''
      expected.removeAttribute('aria-invalid')
    }
    switcher.onclick = () => archive.click()
    archive.onchange = () => {
      file = archive.files[0]
      draft = null
      updateMode()
    }
    // A name can restrict the operation to viewing. It can never authorize an import.
    const share = () => /\.share\.(?:tenon|zip)$/i.test(file?.name || '')
    function updateMode() {
      expected.removeAttribute('aria-invalid')
      expected.hidden = !file
      expected.value = draft?.digest || ''
      switcher.querySelector('span').textContent = file?.name || t('选择项目包', 'Choose archive')
      submit.disabled = !file || file.size === 0 || file.size > 2 * 1024 ** 3
      submit.textContent = share() ? t('查看', 'View') : check
      form.querySelector('.pmHint').textContent = !file
        ? t(
            '选择可信的 Tenon 项目包或分享包。最大 2 GiB，展开后最大 8 GiB。',
            'Choose a trusted Tenon backup or share. Up to 2 GiB compressed, 8 GiB expanded.',
          )
        : submit.disabled
          ? t('项目包为空或超过 2 GiB', 'Archive is empty or exceeds 2 GiB')
          : share()
            ? t('只读分享，不能续跑。', 'Read-only. Cannot resume.')
            : t('检查文件不会创建项目。', 'Checking a file does not create a project.')
      modal.querySelector('.pmError').textContent = ''
      if (file) expected.focus()
      else switcher.focus()
    }
    updateMode()
    if (issue) {
      if (/SHA-256/i.test(issue)) {
        expected.setAttribute('aria-invalid', 'true')
        expected.select()
      }
      error(new Error(issue))
    }
    form.onsubmit = async (event) => {
      event.preventDefault()
      if (busy || !file || submit.disabled) return
      const digest = expected.value.trim()
      if (digest && !/^[a-f0-9]{64}$/i.test(digest)) {
        expected.setAttribute('aria-invalid', 'true')
        expected.select()
        return error(
          new Error(t('请输入完整的 64 位 SHA-256 摘要', 'Enter the complete 64-digit SHA-256 digest')),
        )
      }
      busy = submit.disabled = switcher.disabled = expected.readOnly = true
      const content = submit.textContent
      submit.innerHTML = `<i class="spinner"></i>${t('检查中', 'Checking')}`
      try {
        try {
          await file.slice(0, 1).arrayBuffer()
        } catch {
          archive.value = ''
          archive.onchange()
          throw new Error(t('文件已失效，请重新选择项目包', 'File unavailable. Choose the archive again.'))
        }
        const response = await apiFetch('/api/projects/transfer', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            'X-Tenon-Read-Only': '1',
            'X-Tenon-Inspect': share() ? '0' : '1',
            'X-Tenon-SHA256': digest,
          },
          body: file,
        })
        const result = await response.json()
        if (!response.ok) throw new Error(systemMessage(result.error))
        modal.close()
        // Only this pending job retains the file. Never persist a file or digest.
        followCopy(result.job, { ...draft, file, digest, inspecting: true })
      } catch (e) {
        error(e)
      } finally {
        busy = switcher.disabled = expected.readOnly = false
        submit.disabled = !file
        if (file) submit.textContent = content
      }
    }
  }

  function confirmCopy(job, draft, sourceTitle) {
    const destinations = view().collections?.destinations?.()
    const label = t('导入', 'Import')
    show(
      t('导入完整备份', 'Import full backup'),
      `<form class="pmImport">
      ${sourceTitle ? `<strong class="pmSourceTitle">${esc(sourceTitle)}</strong>` : ''}
      <small class="pmHint pmFileName" title="${esc(draft.file.name)}">${esc(draft.file.name)}</small>
      <input name="title" maxlength="80" autocomplete="off" aria-label="${t('副本名称', 'Copy name')}" placeholder="${t('副本名称（选填）', 'Copy name (optional)')}">
      ${destinations || draft.destination ? `<select name="collection" aria-label="${t('目标项目集', 'Destination collection')}">${destinations || `<option value="">${t('未归类', 'Unassigned')}</option>`}</select>` : ''}
      <div class="actions"><button type="button" class="secondary" data-project="cancel">${t('取消', 'Cancel')}</button>
      <button type="submit" class="primary">${label}</button></div></form>`,
    )
    const form = modal.querySelector('form')
    const { title, collection } = form.elements
    const submit = form.querySelector('[type=submit]')
    title.value = draft.title || ''
    title.focus()
    if (draft.destination) {
      collection.value = draft.destination
      if (!collection.value) {
        collection.add(new Option(t('重新选择项目集', 'Choose a collection'), '_missing', true, true), 0)
        collection.options[0].disabled = true
        error(new Error(t('原项目集已不可用，请重新选择', 'Collection unavailable. Choose another.')))
      }
    }
    const discard = () => transfer({ job, confirm: false }).catch(() => {})
    const onClose = () => {
      // A late close event from the file picker can arrive after this dialog opens.
      if (modal.open && form.isConnected) return
      modal.removeEventListener('close', onClose)
      discard()
    }
    modal.addEventListener('close', onClose)
    form.onsubmit = async (event) => {
      event.preventDefault()
      if (busy) return
      if (collection?.selectedOptions[0]?.disabled) return collection.focus()
      busy = submit.disabled = title.disabled = true
      if (collection) collection.disabled = true
      submit.innerHTML = `<i class="spinner"></i>${t('导入中', 'Importing')}`
      draft.title = title.value.trim()
      draft.destination = collection?.value || ''
      modal.removeEventListener('close', onClose)
      try {
        const result = await transfer({
          job,
          confirm: true,
          title: draft.title,
          collection: draft.destination,
        })
        modal.close()
        followCopy(result.job, { ...draft, inspecting: false })
      } catch (e) {
        if (e.unconfirmed) {
          modal.close()
          return followCopy(job, { ...draft, inspecting: false })
        }
        discard()
        importCopy(draft, e.message)
      } finally {
        busy = false
      }
    }
  }

  function shareContents(entries, files, size, versions = {}) {
    const names = new Set(entries)
    const extra = (name) =>
      name.startsWith('references/') && name.endsWith('.txt') && names.has(name.slice(0, -4) + '.pdf')
    const count = entries.filter((name) => name.startsWith('references/') && !extra(name)).length
    const total = metaLine([
      count ? count + t(' 份资料', ' references') : '',
      files + t(' 个文件', ' files'),
      bytes(size),
    ])
    if (!entries.length) return total
    const items = entries
      .filter((name) => !extra(name))
      .map((name) => {
        const version = versions[name]
        const companion = name.replace(/\.pdf$/, '.txt')
        const hasText = extra(companion) && names.has(companion)
        const label = name.startsWith('references/')
          ? name.replace(/^references\/\d+-/, '').replace(/_pdf\.pdf$/, '.pdf')
          : name
        const details = [
          version?.pages && version.pages + t(' 页', version.pages === 1 ? ' page' : ' pages'),
          version && number(version.bytes) + ' B',
          version?.tag,
          hasText && t('含 PDF 提取文本', 'Includes PDF text'),
        ].filter(Boolean)
        const path = hasText ? name + '\n' + companion : name
        return `<li title="${esc(path)}">${esc(label)}${details.length ? `<small>${metaLine(details)}</small>` : ''}</li>`
      })
      .join('')
    return `<details class="pmContents"><summary>${ic('down', 13)}${total}</summary><ul>${items}</ul>
      ${count ? `<small>${t('不含文献库的注释和题录。', 'Library annotations and metadata are excluded.')}</small>` : ''}</details>`
  }

  function followCopy(job, draft) {
    activeJob = job
    try {
      sessionStorage.setItem(transferKey, job)
    } catch {}
    $('tgTransfer')?.remove()
    const notice = progressNotice('tgTransfer')
    notice.hidden = false
    const phases = {
      check: t('核对来源', 'Checking source'),
      snapshot: t('保存快照', 'Saving snapshot'),
      files: t('复制工程', 'Copying project'),
      verify: t('校验资料', 'Verifying files'),
      publish: t('保存副本', 'Saving copy'),
    }
    let failures = 0,
      last = ''
    function render({
      running,
      phase,
      id,
      title,
      transcript,
      error,
      disconnected,
      shared,
      confirm,
      source_title: sourceTitle,
      entries = [],
      versions,
      files,
      bytes: size,
    }) {
      if (running && last === phase) return
      last = phase
      const dismissed = notice.hidden
      if (!running) notice.hidden = false
      if (!running && !disconnected) {
        activeJob = ''
        try {
          sessionStorage.removeItem(transferKey)
        } catch {}
        if (id) {
          draft = null
          view().collections?.reload()
          poll()
        }
      }
      if (confirm) {
        if (!draft?.file) {
          transfer({ job, confirm: false }).catch(() => {})
          notice.remove()
          return toast(t('请重新选择项目包', 'Select the archive again'))
        }
        const proceed = () => {
          notice.remove()
          confirmCopy(job, draft, sourceTitle)
        }
        if (!modal.open && !busy && !dismissed) return proceed()
        notice.innerHTML = `<div class="tgTop"><strong>${t('完整备份', 'Full backup')}</strong><button class="subtle">${t('继续', 'Continue')}</button></div>`
        notice.querySelector('button').onclick = proceed
        return
      }
      if (shared) {
        notice.innerHTML = `<div class="tgTop"><strong>${t('只读分享，不能续跑', 'Read-only. Cannot resume.')}</strong><button class="icon" aria-label="${t('关闭', 'Close')}">${ic('close', 15)}</button></div>
        ${shareContents(entries, files, size, versions)}
        <div class="tgTop"><span>${metaLine(shared.map((key) => sectionNames[key]))}</span>${draft?.file ? `<button class="subtle">${t('另存为 ZIP', 'Save as ZIP')}</button>` : t('将扩展名改为 .zip 后解压', 'Rename to .zip and extract')}</div>`
        notice.querySelector('.icon').onclick = () => {
          notice.hidden = true
          draft = null
        }
        if (draft?.file)
          notice.querySelector('.subtle').onclick = () => {
            const link = document.createElement('a')
            link.href = URL.createObjectURL(draft.file)
            link.download = draft.file.name.replace(/(?:\.share)?(?:\.(?:tenon|zip))+$/i, '') + '.share.zip'
            link.click()
            setTimeout(() => URL.revokeObjectURL(link.href), 60000)
          }
        return
      }
      const inspecting = draft?.inspecting ?? phase === 'check'
      const heading = running
        ? inspecting
          ? t('正在检查项目包', 'Checking archive')
          : t('正在导入项目', 'Importing project')
        : id
          ? t('项目已导入', 'Project imported')
          : disconnected
            ? t('连接中断', 'Connection interrupted')
            : inspecting
              ? t('检查未通过', 'Archive check failed')
              : t('导入未完成', 'Import incomplete')
      notice.innerHTML = `<div class="tgTop"><strong>${heading}</strong><button class="icon" aria-label="${t('收起', 'Dismiss')}">${ic('close', 15)}</button></div>
        <div class="tgTop"><span>${running ? '<i class="spinner"></i>' : ''}${esc(running ? phases[phase] : title || systemMessage(error))}</span>
        ${running ? '' : `<button class="subtle">${id ? t('打开', 'Open') : disconnected ? t('重新查询', 'Check status') : t('重试', 'Retry')}</button>`}</div>
        ${transcript ? `<small>${t('对话文本见项目文件夹中的 project-chat.txt', 'Chats are in project-chat.txt in the project folder.')}</small>` : ''}
        ${running && !inspecting ? `<progress aria-label="${heading}" max="5" value="${Object.keys(phases).indexOf(phase) + 1}"></progress>` : ''}`
      notice.querySelector('.icon').onclick = () => {
        notice.hidden = true
        if (!running && !disconnected) draft = null
      }
      if (id) {
        notice.dataset.imported = id
        if (context?.id === id) return notice.remove()
        dismissSuccess(notice)
      }
      if (!running)
        notice.querySelector('.subtle').onclick = () => {
          notice.hidden = !disconnected
          if (id) select(id)
          else if (disconnected) {
            failures = 0
            render({ running: true, phase: 'check' })
            track()
          } else {
            importCopy(draft, systemMessage(error))
            draft = null
          }
        }
    }
    async function track() {
      try {
        const result = await transfer({ job })
        failures = 0
        render(result)
        if (!result.running) return
      } catch (e) {
        if (++failures >= 3) return render({ error: e.message, disconnected: !!e.unconfirmed })
      }
      setTimeout(track, failures ? 2000 : 900)
    }
    render({ running: true, phase: 'check' })
    track()
  }

  function duplicate(id) {
    const suggested = duplicateTitle(
      name(id),
      view().index.map((r) => projectName(r)),
    )
    show(
      t('创建项目副本', 'Duplicate project') + projectTag(suffixes().get(id)),
      `<form>
      <input aria-label="${t('副本名称', 'Copy name')}" name="title" required maxlength="80" autocomplete="off" value="${esc(suggested)}">
      <div class="actions"><button class="secondary" type="button" data-project="cancel">${t('取消', 'Cancel')}</button>
      <button class="primary" type="submit">${t('创建副本', 'Duplicate')}</button></div></form>`,
    )
    const form = modal.querySelector('form'),
      input = form.elements.title,
      submit = form.querySelector('[type=submit]'),
      cancel = form.querySelector('[data-project=cancel]'),
      close = modal.querySelector('.pmHead [data-project=cancel]')
    let requestId = crypto.randomUUID().replaceAll('-', ''),
      submitting = false
    nameHint(input, null)
    input.oninput = () => {
      requestId = crypto.randomUUID().replaceAll('-', '')
      modal.querySelector('.pmError').textContent = ''
    }
    input.select()
    form.onsubmit = async (e) => {
      e.preventDefault()
      if (submitting) return
      const title = input.value.trim()
      if (!title) {
        input.focus()
        return error(new Error(t('请输入项目名称', 'Enter a project name')))
      }
      const current = view().index.find((r) => r.id === id)
      if (current && live(current.state))
        return error(new Error(t('请先暂停项目再创建副本', 'Pause the project before duplicating')))
      submitting = busy = true
      modal.querySelector('.pmError').textContent = ''
      input.readOnly = true
      cancel.disabled = close.disabled = submit.disabled = true
      submit.style.minWidth = submit.offsetWidth + 'px'
      submit.innerHTML = `<i class="spinner" aria-hidden="true"></i>${t('正在复制…', 'Duplicating…')}`
      try {
        const result = await api('duplicate', id, { title, request_id: requestId })
        if (!result?.id) throw new Error(t('未取得副本编号，请检查项目列表', 'Missing duplicate project ID'))
        busy = false
        modal.close()
        view().collections?.reload()
        if (select) await select(result.id)
        else await poll()
        toast(t('已创建项目副本', 'Project duplicated'))
      } catch (err) {
        error(err)
      } finally {
        submitting = busy = false
        if (modal.open && form.isConnected) {
          input.readOnly = false
          cancel.disabled = close.disabled = submit.disabled = false
          submit.style.minWidth = ''
          submit.textContent = t('创建副本', 'Duplicate')
        }
      }
    }
  }
  function table(rows) {
    const tags = suffixes()
    const heading = ({ id, fork, created_local, created, archived }) => {
      const item = view().index.find((i) => i.id === id)
      const stamp = created_local || created || item?.created
      const date = stamp ? stamp.replace(/^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d):\d\d.*$/, '$1 $2') : '—'
      const title = esc(name(id) + projectTag(tags.get(id)))
      const archive = (item?.archived ?? archived) ? t('已归档', 'Archived') : ''
      const from = fork?.source
      let origin = ''
      if (from) {
        const short = tags.get(from) || from.slice(-6)
        origin = `<small title="${esc(from)}">${t('继承自', 'From')} ${esc(short)}</small>`
        if (fork.partial) origin += `<small>${t('仅含已记录用量', 'Recorded usage only')}</small>`
      } else if (fork?.uncertain) origin = `<small>${t('副本用量未分离', 'Shared usage unknown')}</small>`
      else if (rows.some((r) => r.fork?.source === id)) origin = `<small>${t('源项目', 'Source')}</small>`
      return `<th scope="col"><span class="pmColumnTitle" title="${title}">${title}</span><small title="${esc(stamp || '')}">${metaLine([archive, date])}</small>${origin}</th>`
    }
    const usage = (prefix) => (f) => {
      if (f.uncertain) return '—'
      const n = f[prefix + 'turns']
      const requests = number(n) + t(' 次', n === 1 ? ' request' : ' requests')
      return [requests, number(f[prefix + 'tokens']) + t(' Token', ' tokens')]
    }
    const fields = []
    if (rows.some((r) => r.fork?.source))
      fields.push(
        [t('自动请求', 'Automatic requests')],
        [t('继承', 'Inherited'), 'fork', usage('inherited_')],
        [t('新增', 'Since copy'), 'fork', usage('')],
      )
    if (rows.some((r) => r.usage_scope))
      fields.push(
        ...(!fields.length ? [[t('累计用量', 'Cumulative usage')]] : []),
        [t('累计计入预算', 'Total charged requests'), 'charged_calls'],
        [
          t('累计 Token', 'Total tokens'),
          'cumulative_tokens',
          (n, r) => (r.meter_incomplete ? '≥ ' : '') + number(n),
        ],
      )
    fields.push(...metrics)
    const journalKeys = ['project_blocks', 'issues', 'budget_stops', 'quota_stops']
    function cell(r, key, format) {
      if (r[key] == null)
        return `<span title="${t('未记录', 'Not recorded')}" aria-label="${t('未记录', 'Not recorded')}">—</span>`
      const result = format(r[key], r)
      const value = Array.isArray(result) ? metaLine(result) : esc(result)
      return openJournal && journalKeys.includes(key) && r[key] > 0
        ? `<button class="pmEvents" data-project="journal" data-id="${esc(r.id)}" data-metric="${key}" title="${t('在运行日志中查看', 'Show in run log')}">${value}${ic('next', 13)}</button>`
        : value
    }
    return `<table><thead><tr><th scope="col">${t('指标', 'Metric')}</th>${rows.map(heading).join('')}</tr></thead>
    <tbody>${fields
      .concat(roleMetrics(rows))
      .filter(([, k]) =>
        k === 'api_cents'
          ? rows.some((r) => r.api_cents != null)
          : !['quota_stops', 'budget_stops'].includes(k) || rows.some((r) => r[k] > 0),
      )
      .map(([label, key, format = number, hint]) =>
        !key
          ? `<tr class="pmGroup"><th scope="colgroup" colspan="${rows.length + 1}">${label}</th></tr>`
          : `<tr><th scope="row" ${hint ? `title="${esc(hint)}"` : ''}>${label}</th>${rows.map((r) => `<td>${cell(r, key, format)}</td>`).join('')}</tr>`,
      )
      .join('')}</tbody></table>`
  }
  function validateSummary(data, id, page) {
    const run = view().run
    if (
      data.id !== id ||
      (page &&
        (id !== run?.id ||
          (data.revision || 1) !== (run.revision || 1) ||
          (data.state && data.state !== run.state)))
    ) {
      modal.close()
      throw new Error(t('项目已更新，请重新打开', 'The project changed. Open it again.'))
    }
  }
  async function report(ids, info = false, page = false) {
    const title = info
      ? t('项目信息', 'Project details')
      : ids.length > 1
        ? t('项目对比', 'Project comparison')
        : t('运行报告', 'Run report')
    const render = (body) => show(title, body, info ? 'info' : 'report', page)
    const token = render(`<p role="status">${t('加载中…', 'Loading…')}</p>`)
    const rows = await Promise.all(ids.map((id) => api('summary', id)))
    if (revision !== token || !modal.open) return
    rows.forEach((row, i) => validateSummary(row, ids[i], page))
    const [r] = rows,
      note = comparisonNote(rows)
    if (info) {
      const project = view().index.find((item) => item.id === r.id) || r
      const fields = [
        [t('名称', 'Name'), name(r.id)],
        ...projectFields(project),
        ...(project.archived ? [[t('归档', 'Archive'), t('已归档', 'Archived')]] : []),
        [t('运行 ID', 'Run ID'), r.id],
        [t('保存位置', 'Location'), r.folder],
        [t('Lean 工作区', 'Lean workspace'), r.workspace],
        [
          t('项目大小', 'Project size'),
          r.size_bytes != null ? bytes(r.size_bytes) : t('未记录', 'Not recorded'),
        ],
      ]
      render(`<dl>${fields
        .filter(([, v]) => v)
        .map(
          ([label, v]) => `<dt>${label}</dt><dd><span>${esc(v)}</span>
        <button class="icon" data-project="clipboard" aria-label="${t('复制', 'Copy ')}${label}">${ic('copy', 15)}</button></dd>`,
        )
        .join('')}</dl>
        <div class="pmActions">${project.archived ? btn(r.id, 'unarchive', 'archive', t('取消归档', 'Unarchive')) : ''}${btn(r.id, 'folder', 'goal', t('打开文件夹', 'Open folder'))}${btn(r.id, 'doctor', 'diagnose', t('检查工程', 'Check project'))}</div>`)
    } else
      render(
        (ids.length > 1 ? btn(ids[0], 'backPair', 'prev', t('返回搜索', 'Back to search')) : '') +
          (note ? `<p class="pmNotice">${esc(note)}</p>` : '') +
          table(rows),
      )
  }
  function compare(id) {
    const tags = suffixes()
    const label = (key) => name(key) + projectTag(tags.get(key))
    show(
      t('选择对比项目', 'Choose projects to compare'),
      `<p class="pmPair">${esc(label(id))}</p>
      <input type="search" autocomplete="off" name="compare" aria-label="${t('搜索对比项目', 'Search projects to compare')}" placeholder="${t('搜索项目或来源编号…', 'Search projects or source IDs…')}"><div class="pmList"></div>`,
    )
    const input = modal.querySelector('input')
    compareId = id
    input.oninput = () => {
      const query = input.value.trim(),
        tokens = words(query),
        hl = marker(query, esc)
      modal.querySelector('.pmList').innerHTML =
        view()
          .index.filter((r) => r.id !== id && matches(tokens, name(r.id), r.id, r.statement, r.copy_source))
          .map((r) => {
            const from = r.copy_source
            const detail = matches(tokens, label(r.id), from)
              ? ''
              : matches(tokens, label(r.id), r.id, from)
                ? r.id
                : r.statement
            const meta = metaLine(
              [
                r.archived && t('已归档', 'Archived'),
                from &&
                  `<span title="${esc(from)}">${t('继承自', 'From')} ${hl(tags.get(from) || from.slice(-6))}</span>`,
                esc(runModes[r.mode]?.label || ''),
                time(r.created, true),
              ],
              (value) => value,
            )
            return `<button data-project="pair" data-id="${esc(r.id)}"><span>${hl(label(r.id))}</span>
          ${detail ? `<small>${hl(excerpt(detail, tokens, 48))}</small>` : ''}
          <small>${meta}</small></button>`
          })
          .join('') || `<p class="noResults">${t('暂无可对比项目', 'No projects to compare')}</p>`
    }
    input.oninput()
    input.focus()
  }
  async function inspect(id) {
    const render = (body) => show(t('检查工程', 'Check project'), body, 'check')
    const token = render(`<p role="status">${t('检查中…', 'Checking…')}</p>`)
    const result = await api('doctor', id)
    if (token !== revision) return
    const items = [...result.issues, ...result.warnings]
    render(`<h3 class="pmHealth${items.length ? ' issue' : ''}" title="${t('检查记录与工程结构，不运行 Lean', 'Check records and project structure without running Lean')}">
      ${items.length ? ic('alert', 18) + t('发现 ', 'Found ') + items.length + t(' 项问题', items.length === 1 ? ' issue' : ' issues') : ic('tick', 18) + t('工程结构正常', 'Project structure is intact')}</h3>
      ${items.map((text) => `<p class="pmNotice">${esc(text)}</p>`).join('')}
      <div class="pmActions">${btn(id, 'folder', 'goal', t('打开文件夹', 'Open folder'))}</div>`)
  }
  const missingCitation = t('请选择资料或取消附加索引。', 'Select a reference or turn off the index.')
  function citationSelection() {
    if (!modal.querySelector('#includeCitations')?.checked) return
    return Array.from(modal.querySelectorAll('#reportCitations :checked'), (el) => el.value)
  }
  async function exports(id) {
    const render = (body) =>
      show(t('导出', 'Export'), body, 'export', true, name(id) + projectTag(suffixes().get(id)))
    const token = render(`<p role="status">${t('核对文件中…', 'Checking files…')}</p>`)
    const data = await api('summary', id, { citations: true })
    if (token !== revision || !modal.open) return
    validateSummary(data, id, true)
    const ready = data.can_export
    const saved =
      lastCitations?.id === id &&
      lastCitations.revision === (data.revision || 1) &&
      data.delivery_fingerprint &&
      lastCitations.fingerprint === data.delivery_fingerprint
        ? lastCitations.tokens
        : null
    if (!saved) lastCitations = null
    const citations = (data.citations || [])
      .map(({ token, goal, claim_label, title, source, start, end }) => {
        const lines = start === end ? start : start + '–' + end
        const label = claim_label || goal
        return `<label><input type="checkbox" value="${esc(token)}" ${!saved || saved.has(token) ? 'checked' : ''}>
          <span>${esc(title)}<small>${metaLine([label, source, t('第 ' + lines + ' 行', 'L' + lines)])}</small></span></label>`
      })
      .join('')
    const option = (op, icon, label, format) =>
      `<button data-project="${op}" data-id="${esc(id)}">${ic(icon, 17)}${label}<small>${format}</small></button>`
    render(`<div class="pmActions pmDownloads">
      ${option('pdf', 'file', ready ? t('数学证明报告', 'Proof report') : t('阶段报告', 'Progress report'), 'PDF')}
      <label><input type="checkbox" id="includeStatistics">${t('附运行统计', 'Include run statistics')}</label>
      ${data.citations_unavailable ? t('<small>关联资料暂不可用</small>', '<small>Linked references unavailable</small>') : ''}
      ${citations ? `<label><input type="checkbox" id="includeCitations" aria-controls="reportCitations">${t('附关联资料索引', 'Include linked references')}</label><div id="reportCitations" hidden>${citations}</div>` : ''}
      ${ready ? option('readable', 'lean', t('可读 Lean 工程', 'Readable Lean project'), t('重新编译 ZIP', 'Rebuild ZIP')) + option('full', 'archive', t('完整成果', 'Full results'), t('内含 PDF 的 ZIP', 'ZIP with PDF')) : ''}
      <details><summary>${t('更多格式', 'More formats')}${ic('down', 15)}</summary>
        ${ready ? option('bundle', 'archive', t('工程 + Markdown + JSON', 'Project + Markdown + JSON'), 'ZIP') : ''}
        ${ready ? option('project', 'lean', t('原始 Lean 工程', 'Original Lean project'), 'ZIP') : ''}
        ${option('tex', 'lean', t('TeX 源码', 'TeX source'), 'TEX')}${option('report', 'file', t('Markdown 与 JSON', 'Markdown and JSON'), 'ZIP')}
      </details>
      </div>
      ${data.article_preview && data.delivery_fingerprint ? `<details class="pmPreview"><summary>${ic('eye', 16)}${t('预览数学报告', 'Preview math report')}${ic('down', 14)}</summary><article class="pmPaper"></article></details>` : ''}
      ${ready ? '' : `<p class="pmNotice">${esc(data.export_error || t('尚未验收，仅可导出报告', 'Only reports are available before acceptance'))}</p>`}`)
    exportOptions = data.delivery_fingerprint
      ? { expected_revision: data.revision || 1, expected_fingerprint: data.delivery_fingerprint }
      : {}
    const preview = modal.querySelector('.pmPreview')
    if (preview) {
      const article = preview.querySelector('article')
      const guard = exportOptions
      preview.ontoggle = async () => {
        if (!preview.open || article.childElementCount || article.hasAttribute('aria-busy')) return
        article.setAttribute('aria-busy', 'true')
        article.textContent = t('正在核对报告…', 'Checking report…')
        try {
          const paper = await api('summary', id, { preview: guard })
          if (!article.isConnected || !modal.open || guard !== exportOptions) return
          article.innerHTML = paperView(paper, esc)
        } catch (e) {
          article.textContent = e.message
        } finally {
          article.removeAttribute('aria-busy')
        }
      }
      article.onclick = (e) => {
        const dest = e.target.closest('[data-dest]')?.dataset.dest
        if (!dest) return
        const target = article.querySelector(`[data-anchor="${CSS.escape(dest)}"]`)
        const appendix = target?.closest('.pmAppendix')
        if (appendix) appendix.open = true
        target?.focus({ preventScroll: true })
        target?.scrollIntoView({ block: 'nearest' })
      }
    }
    const include = modal.querySelector('#includeCitations')
    if (include) {
      const list = modal.querySelector('#reportCitations')
      const notice = modal.querySelector('.pmError')
      include.onchange = list.onchange = () => {
        list.hidden = !include.checked
        if (notice.textContent === missingCitation && citationSelection()?.length !== 0)
          notice.textContent = ''
      }
    }
  }
  async function download(id, kind) {
    const token = revision
    const page = context
    if (!page || page.id !== id || !exportOptions || !modal.open) return
    const fields = { id, kind, ...exportOptions }
    if (!['project', 'readable'].includes(kind)) {
      const citations = citationSelection()
      if (citations?.length === 0) throw new Error(missingCitation)
      if (citations) fields.citations = citations
    }
    await downloadArchive('/api/projects/export', fields, () => page === context)
    if (page !== context) return
    if (fields.citations && fields.expected_fingerprint)
      lastCitations = {
        id,
        revision: fields.expected_revision,
        fingerprint: fields.expected_fingerprint,
        tokens: new Set(fields.citations),
      }
    if (revision === token) modal.close()
    toast(t('已导出', 'Exported'))
  }
  async function preview(id, file, line, end) {
    const token = show(
      t('参考资料', 'References'),
      `<p role="status">${t('正在读取原文…', 'Reading source…')}</p>`,
      'report',
    )
    const valid = () => {
      if (token !== revision || !modal.open) return false
      if (id === view().run?.id) return true
      modal.close()
      return false
    }
    const pdf = /\.pdf\.txt$/i.test(file)
    let doc, lines
    try {
      const data = await api('template', id)
      if (!valid()) return
      const matches = data.files.filter((f) => f.name === file)
      if (!matches.length && file === 'paper.tex') {
        const choices = data.files.filter((f) => f.content && !f.referenceOnly)
        if (choices.length) {
          show(
            t('选择原文', 'Choose source'),
            `<p>${t('无法确认行号对应的附件，请选择原文核对。', 'Could not verify this line mapping. Choose a file to review.')}</p>
              <div class="pmActions">${choices.map((f) => `<button class="subtle" data-project="preview" data-id="${esc(id)}" data-file="${esc(f.name)}">${esc(f.name)}</button>`).join('')}</div>`,
          )
          return
        }
      }
      if (matches.length > 1)
        throw new Error(t('存在同名附件，请在文献库核对', 'Duplicate attachments. Check the library.'))
      if (!matches.length) throw new Error(t('未找到对应的原始附件', 'Original attachment not found'))
      doc = matches[0]
      lines = doc.content.split(/\r?\n/)
      if (line && (Number(line) < 1 || Number(line) > lines.length))
        throw new Error(t('原文行号超出附件范围', 'Line outside attachment'))
    } catch (e) {
      if (valid()) {
        show(
          t('参考资料', 'References'),
          `<p class="pmNotice" role="alert">${esc(e.message)}</p><div class="pmActions"><button class="subtle" data-project="cancel">${t('返回', 'Back')}</button></div>`,
        )
      }
      return
    }
    if (pdf) {
      const opened = await view()
        .references?.openPaper(doc, id, Number(line), Number(end), valid)
        .catch(() => false)
      if (!valid()) return
      if (opened) return modal.close()
    }
    show(
      pdf ? file.slice(0, -4) : file,
      pdf
        ? '<p>' +
            t('提取文本，原页不可用，请核对公式', 'Extracted text. PDF unavailable. Check formulas.') +
            '</p>'
        : '',
      'report',
    )
    showPassage(modal.querySelector('.pmBody'), lines, esc, line, end)
  }
  document.addEventListener('click', async (e) => {
    const button = e.target.closest('button[data-project]')
    if (!button) return
    const { project: op, id = view().run?.id, file, line, end } = button.dataset
    if (op === 'cancel') return busy || modal.close()
    if (op === 'clipboard') {
      try {
        await navigator.clipboard.writeText(button.previousElementSibling.textContent)
        button.innerHTML = ic('tick', 15)
      } catch {
        error(new Error(t('请选中文本手动复制', 'Select the text and copy it manually')))
      }
      return
    }
    const page =
      (!button.dataset.id && ['export', 'summary', 'workspace'].includes(op)) ||
      (followsPage && modal.contains(button))
        ? context
        : undefined
    if (page === null || (page && page.id !== id)) return
    if (op === 'readable' && id) {
      const html = button.innerHTML
      button.disabled = true
      button.setAttribute('aria-busy', 'true')
      button.innerHTML = `<i class="spinner"></i>${t('编译核验中', 'Rebuilding')}<small>${t('可关闭窗口', 'Safe to close dialog')}</small>`
      try {
        await download(id, op)
      } catch (err) {
        if (page !== context) return
        if (button.isConnected) error(err)
        else toast(err.message)
      } finally {
        button.disabled = false
        button.removeAttribute('aria-busy')
        button.innerHTML = html
      }
      return
    }
    if (op === 'menu') e.preventDefault()
    if (working || busy || (!id && op !== 'clearArchive')) return
    if (op === 'menu') {
      const closing = trigger === button
      if (trigger) menu.hidePopover()
      if (closing) return
      trigger = button
      owner = button.closest('#choices,#pilotRecent').id
      menu.showPopover({ source: button })
      syncMenu()
      menu.querySelector('button:enabled')?.focus({ preventScroll: true })
      return
    }
    if (menu.contains(button)) menu.hidePopover()
    if (op === 'collection') return view().collections?.move([id])
    const task = (working = { page, button })
    if (!button.closest('.pmTools')) button.disabled = true
    const html = button.innerHTML
    try {
      if (canPurge && (op === 'delete' || op === 'clearArchive')) {
        const { reviewDeletion } = await import('./purge.js')
        const result = await reviewDeletion(
          { post, ic, esc, toast },
          { kind: 'project', ...(op === 'delete' ? { id } : { allArchived: true }) },
        )
        if (result) await deleted(result)
        return
      }
      if (op === 'rename') rename(id)
      if (op === 'unarchive') await update(id, 'archived', false)
      if (op === 'duplicate') duplicate(id)
      if (op === 'package' && canTransfer) await exportArchive(id)
      if (op === 'archived' || op === 'favorite')
        await update(id, op, !view().index.find((r) => r.id === id)?.[op])
      if (op === 'journal') {
        modal.close()
        return openJournal(id, button.dataset.metric)
      }
      if (op === 'summary' || op === 'info') await report([id], op === 'info', !!page)
      if (op === 'compare') compare(id)
      if (op === 'pair') {
        comparison = {
          value: modal.querySelector('[name=compare]').value,
          top: modal.querySelector('.pmList').scrollTop,
        }
        await report([compareId, id])
      }
      if (op === 'backPair') {
        compare(id)
        const input = modal.querySelector('[name=compare]')
        input.value = comparison.value
        input.oninput()
        modal.querySelector('.pmList').scrollTop = comparison.top
      }
      if (op === 'copy' || op === 'edit') {
        modal.close()
        await studio.newProject({ [op]: id })
      }
      if (op === 'doctor') await inspect(id)
      if (op === 'preview') await preview(id, file, line, end)
      if (op === 'export') await exports(id)
      if (['full', 'bundle', 'project', 'report', 'pdf', 'tex'].includes(op)) {
        button.textContent =
          op === 'pdf' || op === 'full' ? t('正在排版…', 'Typesetting…') : t('正在导出…', 'Exporting…')
        const stats = modal.querySelector('#includeStatistics')?.checked
        await download(id, stats && ['full', 'pdf', 'tex'].includes(op) ? op + '-stats' : op)
      }
      if (op === 'workspace' || op === 'folder') {
        try {
          await api('open', id, { where: op })
          if (!page || page === context) modal.close()
        } catch {
          if (page && page !== context) return
          await report([id], true, !!page)
          if (page && page !== context) return
          error(new Error(t('请复制路径后在本机打开。', 'Copy the path and open it locally.')))
        }
      }
      if (op === 'quota') {
        button.textContent = t('正在查询…', 'Checking…')
        await api('quota', id)
        await poll()
        toast(t('额度已更新', 'Quota updated'))
      }
    } catch (err) {
      if (page && page !== context) return
      if ((op === 'pdf' || op === 'full') && button.isConnected) {
        const formats = button.closest('.pmDownloads')?.querySelector('details')
        if (formats) formats.open = true
      }
      error(err)
    } finally {
      if (working === task) {
        working = null
        button.disabled = false
        if (button.isConnected && button.innerHTML !== html) button.innerHTML = html
      }
    }
  })
  // The full catalog is fetched only for a Claim search, never on every poll.
  const labels = new Map()
  let generation = 0
  async function search(query) {
    const token = ++generation
    if (!/^[tlmcd]\d{2,}$/i.test(query) && !/[./]/.test(query)) return
    const absent = view().index.filter((r) => labels.get(r.id)?.stamp !== r.updated)
    try {
      for (let i = 0; i < absent.length && token === generation; i += 12) {
        const batch = absent.slice(i, i + 12)
        for (const r of await post('/api/projects/claims', { ids: batch.map((r) => r.id) })) {
          const refs = catalog(r)
          labels.set(r.id, {
            stamp: batch.find((x) => x.id === r.id)?.updated,
            files: [
              ...Object.values(r.goals),
              ...Object.values(r.proof_dependencies?.nodes || {}),
              ...(r.external_blocks || []),
            ]
              .flatMap((g) => [g.file, g.decl, ...(g.modules || []).map((m) => m.file)])
              .filter(Boolean),
            ids: new Set([
              ...Object.keys(r.goals).map((key) => refs.claim(key).id),
              ...Object.values(r.proof_dependencies?.nodes || {}).map((node) => node.display_id),
              ...(r.external_blocks || []).map((b) => b.display_id),
            ]),
          })
        }
        if (token === generation && $('choices')) refreshChoices()
      }
    } catch {
      if (token === generation) toast(t('命题索引暂不可用', 'Claim index unavailable'))
    }
  }
  async function deleted(result) {
    for (const key of result.projects) {
      labels.delete(key)
      digests.delete(key)
    }
    await onDeleted(result)
  }
  return {
    search,
    syncRun,
    projectSuffixes: suffixes,
    refresh: poll,
    deleted,
    tools,
    syncMenu,
    match: (id, q) => {
      const row = labels.get(id)
      if (!row || !q) return
      if (row.ids.has(q.toUpperCase())) return q.toUpperCase()
      if (/[./]/.test(q)) return row.files.find((file) => file.toLowerCase().includes(q.toLowerCase()))
    },
    pinned: () => modal.open || !!trigger,
  }
}

// An inline project preview keeps the reviewed subset bound to this Pilot turn.
export function installArchive({ ic, esc, btn, apiThread, poll, sync, operation, projectStatus }) {
  const picks = new Map()
  const selected = (el) => [...el.querySelectorAll('input:checked:enabled')].map((input) => input.value)
  function update(el) {
    const ids = selected(el)
    picks.set(el.dataset.batch, new Set(ids))
    el.querySelector('output').textContent =
      t('已选 ', 'Selected ') + ids.length + t(' 项', ids.length === 1 ? ' item' : ' items')
    el.querySelector('button').disabled = !ids.length
  }
  document.addEventListener('change', (e) => {
    const el = e.target.closest('.pmArchive[data-batch]')
    if (el) update(el)
  })
  function body(card, id, blocked = false) {
    const { rows, auto, archived, skipped } = card.params
    const verb = archived ? t('归档', 'Archive') : t('恢复', 'Restore')
    if (!rows.length)
      return (
        '<p class="pmAbsent">' +
        (auto
          ? t('未发现重复项目', 'No duplicate projects found')
          : t(`暂无可${verb}的项目`, archived ? 'No projects to archive' : 'No projects to restore')) +
        '</p>'
      )
    const opts = picks.get(card.proposal)
    const suffixes = projectSuffixes(rows)
    const chosen = (r) => (opts ? opts.has(r.id) : r.checked)
    const n = rows.filter(chosen).length
    const attrs = 'data-at="' + id + '"' + (blocked ? ' disabled' : '')
    const attempted = !!card.errors,
      undo = !!card.undoErrors
    const changed = new Set(card.changed),
      success = undo ? card.restored.length : changed.size
    const action = undo ? (archived ? t('恢复', 'Restore') : t('重新归档', 'Rearchive')) : verb
    const done = t('已' + action, Boolean(undo) === Boolean(archived) ? 'Restored' : 'Archived')
    const errors = undo ? card.undoErrors : card.errors
    const failures = Object.keys(errors || {}).length
    const list = attempted ? rows.filter((r) => changed.has(r.id) || r.id in card.errors) : rows
    const undoButton =
      !undo && changed.size
        ? btn(
            'undoArchive',
            archived ? t('恢复本批', 'Restore batch') : t('撤销恢复', 'Undo restore'),
            failures ? '' : 'history',
            attrs,
          )
        : ''
    const extra = failures
      ? `<small role="status">${t('成功', 'Succeeded')} ${success} ${t('失败', 'Failed')} ${failures}</small>`
      : attempted
        ? undoButton
        : `<small>${list.length} ${t('项', list.length === 1 ? 'item' : 'items')}${skipped ? t(' 跳过 ', ' Skipped ') + skipped + t(' 项', skipped === 1 ? ' item' : ' items') : ''}</small>`
    const retry = btn(
      undo ? 'undoArchive' : 'applyArchive',
      t('重试失败项', 'Retry failed items'),
      'regenerate',
      attrs + ' data-retry',
      'primary',
    )
    return operation(
      'pmArchive',
      action +
        (failures ? t('未完成', ' incomplete') : attempted ? t('记录', ' log') : t('预览', ' preview')),
      `
      <div>${list
        .map((r) => {
          const error =
            undo && card.errors[r.id]
              ? t('未' + verb, archived ? 'Not archived' : 'Not restored')
              : errors?.[r.id]
          const state = error || (attempted ? done : r.reason)
          const mode = runModes[r.mode]?.label,
            date = time(r.created, true)
          const mark = attempted
            ? ic(error ? 'alert' : 'tick', 15)
            : `<input type="checkbox" value="${esc(r.id)}" ${chosen(r) ? 'checked' : ''} ${blocked || r.disabled ? 'disabled' : ''}>`
          return `<label title="${esc(r.title + ' ' + r.id)}">${mark}<span>${esc(r.title)}
          <small><time><i>${esc(date.slice(0, -8))}</i>${esc(date.slice(-8))}</time>${esc(projectTag(suffixes.get(r.id)))}
            ${mode ? '<span title="' + mode + '" class="pmMode ' + esc(r.mode) + '">' + ic(r.mode, 13) + '</span>' : ''}
            ${esc(projectStatus(r).label)}</small></span>
          <em ${error ? 'class="issue"' : ''}>${esc(state)}</em></label>`
        })
        .join('')}</div>
      ${
        failures
          ? `<div class="pmArchiveActions">${undoButton}${retry}</div>`
          : attempted
            ? ''
            : `<div class="pmArchiveActions"><output>${t('已选', 'Selected')} ${n} ${t('项', n === 1 ? 'item' : 'items')}</output>${btn('applyArchive', t('确认', 'Confirm ') + verb, '', attrs + (n ? '' : ' disabled'), 'primary')}</div>`
      }`,
      {
        glyph: failures ? 'alert' : 'archive',
        extra,
        receipt:
          attempted && !failures ? done + ' ' + success + t(' 项', success === 1 ? ' item' : ' items') : '',
        state: failures ? (undo ? 'undo-failed' : 'failed') : undo ? 'restored' : '',
        attrs: attempted ? '' : `data-batch="${esc(card.proposal)}"`,
      },
    )
  }
  async function apply(m, b) {
    const el = b.closest('.pmArchive')
    const undo = b.dataset.pilot === 'undoArchive',
      proposal = m.card.proposal
    const retry = b.hasAttribute('data-retry'),
      ids = undo || retry ? undefined : selected(el)
    const before = b.innerHTML
    b.style.width = b.offsetWidth + 'px'
    b.innerHTML = `<i class="spinner" role="status" aria-label="${t('处理中', 'Working')}"></i>`
    b.disabled = true
    el.inert = true
    try {
      const { card } = await apiThread(undo ? 'undo_archive' : 'confirm_archive', {
        at: m.id,
        proposal,
        ids,
        retry,
      })
      picks.delete(proposal)
      sync(m, card)
      await poll()
    } finally {
      b.innerHTML = before
      b.style.width = ''
      b.disabled = false
      el.inert = false
    }
  }
  return { body, apply }
}
