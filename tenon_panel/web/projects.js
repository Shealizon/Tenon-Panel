import { apiFetch, isEnglish, t, systemMessage } from './i18n.js'
// Project actions are always scoped to the specific row the user opened.
import { catalog } from './entities.js'
import { roles } from './models.js'
import { excerpt, marker, matches, words } from './search.js'
import { live, runModes, stateName, time } from './model.js'

export async function downloadArchive(url, fields) {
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
  a.href = URL.createObjectURL(await response.blob())
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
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
function roleMetrics(rows) {
  const keys = Object.keys({ ...roles, director: null, unknown: null }).filter((role) =>
    rows.some((r) => r.by_role?.[role]),
  )
  if (!keys.length) return []
  return [
    [t('角色用量', 'Usage by role')],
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
        return parts.join(' ')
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
          : stateName[r.state] || t('未验收', 'Not accepted'),
  ],
  [t('运行模式', 'Run mode'), 'mode', (m) => runModes[m]?.label || t('历史模式', 'Past modes')],
  [t('委托目标', 'Requested goals'), 'targets'],
  [t('运行时长', 'Run time'), 'active_s', duration],
  [t('模型请求', 'Model requests'), 'calls'],
  [t('Token', 'Tokens'), 'tokens'],
  [t('缓存命中', 'Cache hit rate'), 'cache_hit_pct', (n) => number(n) + '%'],
  [t('标准额度', 'Standard credits'), 'standard_credits'],
  [
    t('API 预估费用', 'Estimated API cost'),
    'api_cents',
    (n, r) =>
      r.api_incomplete
        ? t('记录不完整', 'Incomplete records')
        : '¥' + (n / 100).toLocaleString(undefined, { maximumFractionDigits: 5 }),
  ],
  [t('证明结果', 'Proof results')],
  [t('已证明', 'Proved'), 'proved'],
  [t('条件证明', 'Conditional proof'), 'conditional'],
  [t('证伪', 'Refuted'), 'refuted'],
  [t('未证明', 'Unproved'), 'pending'],
  [t('定义', 'Definitions'), 'definitions'],
  [t('受阻次数', 'Blocks'), 'issues'],
  [t('已解决', 'Resolved'), 'resolved'],
  [t('重新规划', 'Replan'), 'replans'],
  [t('模型用量', 'Model usage')],
  [t('缓存输入', 'Cached input'), 'cached_input'],
  [t('未缓存输入', 'Uncached input'), 'uncached_input'],
  [t('输出', 'Output'), 'output'],
  [t('并发上限', 'Slot limit'), 'max_agents'],
  [t('峰值并发', 'Peak concurrency'), 'peak_agents'],
  [t('模型占用率', 'Model utilization'), 'occupancy_pct', (n) => number(n) + '%'],
  [t('模型累计', 'Total model time'), 'model_s', duration],
  [t('运行效率', 'Efficiency')],
  [t('总跨度', 'Elapsed time'), 'elapsed_s', duration],
  [t('工程准备', 'Setup'), 'setup_s', duration],
  [t('中断间隔', 'Pauses'), 'paused_s', duration],
  [t('Lean 检查累计', 'Total Lean check time'), 'lean_s', duration],
  [t('Lean 排队累计', 'Total Lean queue time'), 'lean_wait_s', duration],
  [t('正式核验累计', 'Total verification time'), 'verify_s', duration],
  [t('峰值内存', 'Peak memory'), 'peak_rss_bytes', bytes],
  [t('CPU 累计', 'Total CPU time'), 'cpu_s', duration],
  [t('项目大小', 'Project size'), 'size_bytes', bytes],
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
  return warning.join(t('，', ', '))
}
export function duplicateTitle(sourceTitle, rows = []) {
  const clean = String(sourceTitle ?? '').replace(/\s+/g, ' ').trim() || t('项目', 'Project')
  const base = clean.replace(/\s+(?:副本|Copy)(?:\s+\d+)?$/i, '').trim() || clean
  const existing = new Set(
    rows.map((r) => String(r ?? '').replace(/\s+/g, ' ').trim().toLowerCase()).filter(Boolean),
  )
  const word = isEnglish() ? ' Copy' : ' 副本'
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? word : word + ' ' + n
    const head = base.slice(0, 80 - suffix.length).trimEnd() || t('项目', 'Project')
    const candidate = head + suffix
    if (!existing.has(candidate.toLowerCase())) return candidate
  }
}
export function installProjects({
  canPurge,
  onDeleted,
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
  let revision = 0,
    compareId = '',
    working = false,
    busy = false,
    comparison = null
  function show(title, body, layout = '') {
    revision++
    modal.dataset.layout = layout
    modal.innerHTML = `<div class="pmHead"><h2 id="projectHeading">${esc(title)}</h2>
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
      if (pending?.matches(':hover') && e.target === $('sheetBody')) schedulePreview(pending)
      if (trigger && e.target !== menu) positionMenu()
    },
    true,
  )

  function syncMenu() {
    if (anchor && !anchor.isConnected) hidePreview()
    if (!trigger) return
    const { id } = trigger.dataset
    const row = view().index.find((r) => r.id === id)
    const button = owner?.isConnected && owner.querySelector(`.pmMore[data-id="${CSS.escape(id)}"]`)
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
      if (active) menu.querySelector(`[data-project="${active}"]`)?.focus({ preventScroll: true })
    }
    positionMenu()
  }
  function positionMenu() {
    if (!trigger) return
    const r = trigger.getBoundingClientRect(),
      sheet = trigger.closest('#sheetBody'),
      box = sheet?.getBoundingClientRect() || { top: 0, bottom: innerHeight }
    const edge = sheet?.querySelector('.shelfControls')?.getBoundingClientRect().bottom || box.top
    if (!r.height || r.bottom <= Math.max(edge, box.top) || r.top >= box.bottom) return menu.hidePopover()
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
  function rename(id) {
    show(
      t('重命名', 'Rename'),
      `<form><input aria-label="${t('项目名称', 'Project name')}" name="title" required maxlength="80" autocomplete="off" value="${esc(name(id))}">
      <div class="actions"><button class="secondary" type="button" data-project="cancel">${t('取消', 'Cancel')}</button>
      <button class="primary" type="submit">${t('保存', 'Save')}</button></div></form>`,
    )
    const form = modal.querySelector('form'),
      input = form.elements.title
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
  function duplicate(id) {
    const suggested = duplicateTitle(
      name(id),
      view().index.map((r) => projectName(r)),
    )
    show(
      t('创建项目副本', 'Duplicate project'),
      `<form><p class="pmHint">${t('完整复制项目记录、Lean 工程与交付结果，无需重新编译。', 'Clone all project records, Lean workspace, and delivery results without recompiling.')}</p>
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
  const table = (
    rows,
  ) => `<table><thead><tr><th scope="col">${t('指标', 'Metric')}</th>${rows.map((r) => `<th scope="col">${esc(name(r.id))}<small>${esc(time(view().index.find((i) => i.id === r.id)?.created, true))}</small></th>`).join('')}</tr></thead>
    <tbody>${metrics
      .concat(roleMetrics(rows))
      .filter(([, k]) => k !== 'api_cents' || rows.some((r) => r.api_cents != null))
      .map(([label, key, format = number]) =>
        !key
          ? `<tr class="pmGroup"><th scope="colgroup" colspan="${rows.length + 1}">${label}</th></tr>`
          : `<tr><th scope="row" ${key === 'size_bytes' ? `title="${t('不含构建缓存及 Git 文件', 'Excludes build cache and Git files')}"` : ''}>${label}</th>${rows.map((r) => `<td>${r[key] == null ? `<span title="${t('未记录', 'Not recorded')}" aria-label="${t('未记录', 'Not recorded')}">—</span>` : esc(format(r[key], r))}</td>`).join('')}</tr>`,
      )
      .join('')}</tbody></table>`
  async function report(ids, info = false) {
    const title = info
      ? t('项目信息', 'Project details')
      : ids.length > 1
        ? t('项目对比', 'Project comparison')
        : t('运行报告', 'Run report')
    const render = (body) => show(title, body, info ? 'info' : 'report')
    const token = render(`<p role="status">${t('加载中…', 'Loading…')}</p>`)
    const rows = await Promise.all(ids.map((id) => api('summary', id)))
    if (revision !== token) return
    const [r] = rows,
      note = comparisonNote(rows)
    if (info) {
      const fields = [
        [t('名称', 'Name'), name(r.id)],
        ...projectFields(view().index.find((project) => project.id === r.id) || r),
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
        <div class="pmActions">${btn(r.id, 'folder', 'goal', t('打开文件夹', 'Open folder'))}${btn(r.id, 'doctor', 'diagnose', t('检查工程', 'Check project'))}</div>`)
    } else
      render(
        (ids.length > 1 ? btn(ids[0], 'backPair', 'prev', t('返回搜索', 'Back to search')) : '') +
          (note ? `<p class="pmNotice">${esc(note)}</p>` : '') +
          table(rows),
      )
  }
  function compare(id) {
    show(
      t('选择对比项目', 'Choose projects to compare'),
      `<p class="pmPair">${esc(name(id))}</p>
      <input type="search" autocomplete="off" name="compare" aria-label="${t('搜索对比项目', 'Search projects to compare')}" placeholder="${t('搜索其他项目…', 'Search other projects…')}"><div class="pmList"></div>`,
    )
    const input = modal.querySelector('input')
    compareId = id
    input.oninput = () => {
      const query = input.value.trim(),
        tokens = words(query),
        hl = marker(query, esc)
      modal.querySelector('.pmList').innerHTML =
        view()
          .index.filter((r) => r.id !== id && matches(tokens, name(r.id), r.id, r.statement))
          .map(
            (r) => `<button data-project="pair" data-id="${esc(r.id)}"><span>${hl(name(r.id))}</span>
          ${matches(tokens, name(r.id)) ? '' : `<small>${hl(excerpt(matches(tokens, r.id) ? r.id : r.statement, tokens, 48))}</small>`}
          <small>${esc(runModes[r.mode]?.label || '')}　${time(r.created, true)}</small></button>`,
          )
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
  async function exports(id) {
    const render = (body) => show(t('导出', 'Export'), body, 'export')
    const token = render(`<p role="status">${t('核对文件中…', 'Checking files…')}</p>`)
    const data = await api('summary', id)
    if (token !== revision) return
    const ready = data.can_export
    const option = (op, icon, label, format) =>
      `<button data-project="${op}" data-id="${esc(id)}">${ic(icon, 17)}${label}<small>${format}</small></button>`
    render(`<div class="pmActions pmDownloads">
      ${option('pdf', 'file', ready ? t('数学证明报告', 'Proof report') : t('阶段报告', 'Progress report'), 'PDF')}
      <label><input type="checkbox" id="includeStatistics">${t('附运行统计', 'Include run statistics')}</label>
      ${ready ? option('readable', 'lean', t('可读 Lean 工程', 'Readable Lean project'), t('重新编译 ZIP', 'Rebuild ZIP')) + option('full', 'archive', t('完整成果', 'Full results'), 'ZIP') : ''}
      <details><summary>${t('更多格式', 'More formats')}${ic('down', 15)}</summary>
        ${ready ? option('project', 'lean', t('原始 Lean 工程', 'Original Lean project'), 'ZIP') : ''}
        ${option('tex', 'lean', t('TeX 源码', 'TeX source'), 'TEX')}${option('report', 'file', t('Markdown 与 JSON', 'Markdown and JSON'), 'ZIP')}
      </details>
      </div>${ready ? '' : `<p class="pmNotice">${esc(data.export_error || t('尚未验收，仅可导出报告', 'Only reports are available before acceptance'))}</p>`}`)
  }
  async function download(id, kind) {
    const token = revision
    await downloadArchive('/api/projects/export', { id, kind })
    if (revision === token) modal.close()
    toast(t('已导出', 'Exported'))
  }
  async function preview(id, file, line) {
    const token = show(
      t('参考资料', 'References'),
      `<p role="status">${t('正在读取原文…', 'Reading source…')}</p>`,
      'report',
    )
    const data = await api('template', id)
    if (token !== revision) return
    const doc = data.files.find((f) => f.name === file)
    if (!doc) throw new Error(t('未找到对应的原始附件', 'Original attachment not found'))
    const lines = doc.content.split(/\r?\n/),
      start = Math.max(0, Math.min(lines.length - 1, Number(line || 1) - 1))
    show(
      file,
      `<div class="pmPage"><button class="subtle">${t('上一段', 'Previous passage')}</button><span></span><button class="subtle">${t('下一段', 'Next passage')}</button></div><pre tabindex="0" class="pmText"></pre>`,
      'report',
    )
    const [prev, next] = modal.querySelectorAll('.pmPage button')
    let base = start
    function draw() {
      prev.disabled = base === 0
      next.disabled = base + 200 >= lines.length
      modal.querySelector('.pmPage span').textContent =
        t('第 ', 'Lines ') + (base + 1) + '–' + Math.min(base + 200, lines.length) + t(' 行', '')
      const pre = modal.querySelector('pre')
      pre.innerHTML = lines
        .slice(base, base + 200)
        .map(
          (s, i) =>
            `<span class="${base + i === start && line ? 'highlight' : ''}"><i>${base + i + 1}</i>${esc(s)}</span>`,
        )
        .join('')
      pre.scrollTop = 0
    }
    prev.onclick = () => {
      base = Math.max(0, base - 200)
      draw()
    }
    next.onclick = () => {
      base += 200
      draw()
    }
    draw()
  }
  document.addEventListener('click', async (e) => {
    const button = e.target.closest('button[data-project]')
    if (!button) return
    const { project: op, id = view().run?.id, file, line } = button.dataset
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
    if (op === 'readable' && id) {
      const html = button.innerHTML
      button.disabled = true
      button.setAttribute('aria-busy', 'true')
      button.innerHTML = `<i class="spinner"></i>${t('编译核验中', 'Rebuilding')}<small>${t('可关闭窗口', 'Safe to close dialog')}</small>`
      try {
        await download(id, op)
      } catch (err) {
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
      owner = button.closest('#choices,#pilotRecent')
      menu.showPopover({ source: button })
      syncMenu()
      menu.querySelector('button:enabled')?.focus({ preventScroll: true })
      return
    }
    if (menu.contains(button)) menu.hidePopover()
    if (op === 'collection') return view().collections?.move([id])
    working = true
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
      if (op === 'duplicate') duplicate(id)
      if (op === 'archived' || op === 'favorite')
        await update(id, op, !view().index.find((r) => r.id === id)?.[op])
      if (op === 'summary' || op === 'info') await report([id], op === 'info')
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
      if (op === 'preview') await preview(id, file, line)
      if (op === 'export') await exports(id)
      if (['full', 'project', 'report', 'pdf', 'tex'].includes(op)) {
        button.textContent =
          op === 'pdf' || op === 'full' ? t('正在排版…', 'Typesetting…') : t('正在导出…', 'Exporting…')
        const stats = modal.querySelector('#includeStatistics')?.checked
        await download(id, stats && ['full', 'pdf', 'tex'].includes(op) ? op + '-stats' : op)
      }
      if (op === 'workspace' || op === 'folder') {
        try {
          await api('open', id, { where: op })
          modal.close()
        } catch {
          await report([id], true)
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
      error(err)
    } finally {
      working = false
      button.disabled = false
      if (button.isConnected && button.innerHTML !== html) button.innerHTML = html
    }
  })
  // The full catalog is fetched only for a Claim search, never on every poll.
  const labels = new Map()
  let generation = 0
  async function search(query) {
    const token = ++generation
    if (!/^[tlmcd]\d{2,}$/i.test(query)) return
    const absent = view().index.filter((r) => labels.get(r.id)?.stamp !== r.updated)
    try {
      for (let i = 0; i < absent.length && token === generation; i += 12) {
        const batch = absent.slice(i, i + 12)
        for (const r of await post('/api/projects/claims', { ids: batch.map((r) => r.id) })) {
          const refs = catalog(r)
          labels.set(r.id, {
            stamp: batch.find((x) => x.id === r.id)?.updated,
            ids: new Set([
              ...Object.keys(r.goals).map((key) => refs.claim(key).id),
              ...Object.values(r.proof_dependencies?.nodes || {}).map((node) => node.display_id),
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
    for (const key of result.projects) labels.delete(key)
    await onDeleted(result)
  }
  return {
    search,
    refresh: poll,
    deleted,
    tools,
    syncMenu,
    match: (id, q) => labels.get(id)?.ids.has(q.toUpperCase()),
    pinned: () => modal.open || !!trigger,
  }
}

// An inline project preview keeps the reviewed subset bound to this Pilot turn.
export function installArchive({ ic, esc, btn, apiThread, poll, sync, operation }) {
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
          <small><time><i>${esc(date.slice(0, -8))}</i>${esc(date.slice(-8))}</time>
            ${mode ? '<span title="' + mode + '" class="pmMode ' + esc(r.mode) + '">' + ic(r.mode, 13) + '</span>' : ''}
            ${esc(stateName[r.state])}</small></span>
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
