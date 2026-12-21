// Project actions are always scoped to the specific row the user opened.
import { catalog } from './entities.js'
import { excerpt, marker, matches, words } from './search.js'
import { live, runModes, stateName, time } from './model.js'

const duration = (s) =>
  [Math.floor(s / 3600), Math.floor(s / 60) % 60, Math.floor(s) % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':')
const bytes = (n) =>
  n < 1048576
    ? Math.ceil(n / 1024) + ' KiB'
    : (n / 1048576).toLocaleString(undefined, { maximumFractionDigits: 1 }) + ' MiB'
const number = (n) => n.toLocaleString(undefined, { maximumFractionDigits: 2 })
const metrics = [
  ['概览'],
  [
    '验收',
    'accepted',
    (_, r) => (r.integrity ? '待复核' : r.accepted ? '已通过' : stateName[r.state] || '未验收'),
  ],
  ['运行模式', 'mode', (m) => runModes[m]?.label || '历史模式'],
  ['委托目标', 'targets'],
  ['运行时长', 'active_s', duration],
  ['模型请求', 'calls'],
  ['Token', 'tokens'],
  ['缓存命中', 'cache_hit_pct', (n) => number(n) + '%'],
  ['标准额度', 'standard_credits'],
  [
    'API 预估费用',
    'api_cents',
    (n, r) =>
      r.api_incomplete
        ? '记录不完整'
        : '¥' + (n / 100).toLocaleString(undefined, { maximumFractionDigits: 5 }),
  ],
  ['证明结果'],
  ['已证明', 'proved'],
  ['条件证明', 'conditional'],
  ['证伪', 'refuted'],
  ['未证明', 'pending'],
  ['定义', 'definitions'],
  ['受阻次数', 'issues'],
  ['已解决', 'resolved'],
  ['重新规划', 'replans'],
  ['模型用量'],
  ['缓存输入', 'cached_input'],
  ['未缓存输入', 'uncached_input'],
  ['输出', 'output'],
  ['并发上限', 'max_agents'],
  ['峰值并发', 'peak_agents'],
  ['模型占用率', 'occupancy_pct', (n) => number(n) + '%'],
  ['模型累计', 'model_s', duration],
  ['运行效率'],
  ['总跨度', 'elapsed_s', duration],
  ['工程准备', 'setup_s', duration],
  ['中断间隔', 'paused_s', duration],
  ['Lean 检查累计', 'lean_s', duration],
  ['Lean 排队累计', 'lean_wait_s', duration],
  ['正式核验累计', 'verify_s', duration],
  ['峰值内存', 'peak_rss_bytes', bytes],
  ['CPU 累计', 'cpu_s', duration],
  ['项目大小', 'size_bytes', bytes],
]
export function comparisonNote([a, b]) {
  const warning = []
  if (b)
    for (const [k, name] of [
      ['question_key', '题面'],
      ['environment_key', '环境'],
    ]) {
      if (!a[k] || !b[k]) warning.push(name + '未确认')
      else if (a[k] !== b[k]) warning.push(name + '不同')
    }
  if (a.partial || b?.partial) warning.push('计量记录不完整')
  return warning.join('，')
}
export function installProjects({
  $,
  ic,
  esc,
  toast,
  post,
  view,
  poll,
  studio,
  refreshChoices,
  projectName,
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
    comparison = null
  function show(title, body, layout = '') {
    revision++
    modal.dataset.layout = layout
    modal.innerHTML = `<div class="pmHead"><h2 id="projectHeading">${esc(title)}</h2>
      <button class="icon" data-project="cancel" aria-label="关闭">${ic('close')}</button></div>
      <div class="pmBody">${body}</div><p class="pmError" role="alert"></p>`
    if (!modal.open) modal.showModal()
    else modal.querySelector('button').focus({ preventScroll: true })
    return revision
  }
  modal.addEventListener('close', () => {
    if (!modal.open) {
      revision++
      modal.replaceChildren()
    }
  })
  modal.addEventListener('click', (e) => {
    if (e.target !== modal) return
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
      const hint = row.state === 'preparing' ? '工程准备中，暂不可更改' : reason
      const props = `aria-pressed="${!!row[op]}" title="${hint || label}" ${hint ? 'disabled' : ''}`
      return inline
        ? `<button class="icon" data-project="${op}" data-id="${esc(row.id)}" aria-label="${label}" ${props}>${ic(icon, 17)}</button>`
        : btn(row.id, op, icon, label, props)
    }
    return (
      action('favorite', 'star', row.favorite ? '取消收藏' : '收藏') +
      action(
        'archived',
        'archive',
        row.archived ? '取消归档' : '归档',
        !row.archived && live(row.state) ? '请先暂停项目再归档' : '',
      )
    )
  }
  function tools(row, label) {
    return `<div class="pmTools">${toggles(row, true)}
      <button class="icon pmMore" data-project="menu" data-id="${esc(row.id)}" popovertarget="projectMenu"
        aria-expanded="false" title="项目操作" aria-label="${esc(label)} 的项目操作">${ic('more')}</button></div>`
  }
  const menu = document.createElement('div')
  menu.id = 'projectMenu'
  menu.className = 'pmActions'
  menu.setAttribute('popover', 'auto')
  menu.setAttribute('role', 'group')
  document.body.append(menu)
  let trigger = null
  function syncMenu() {
    if (!trigger) return
    const { id } = trigger.dataset
    const row = view().index.find((r) => r.id === id)
    const button = $('choices')?.querySelector(`.pmMore[data-id="${CSS.escape(id)}"]`)
    if (!button || !row) return menu.hidePopover()
    trigger = button
    button.setAttribute('aria-expanded', 'true')
    menu.setAttribute('aria-label', button.getAttribute('aria-label'))
    const compact = !button.parentNode.querySelector('[data-project=favorite]').offsetWidth
    const folder = btn(id, 'folder', 'goal', '在 Finder 中显示')
    const content =
      (compact ? toggles(row, false) : '') +
      (row.state === 'preparing'
        ? ''
        : btn(id, 'rename', 'pencil', '重命名') +
          btn(id, 'copy', 'copy', '以此新建') +
          btn(id, 'compare', 'compare', '对比项目') +
          btn(id, 'summary', 'gauge', '运行报告') +
          btn(id, 'info', 'info', '项目信息')) +
      folder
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
      box = $('sheetBody').getBoundingClientRect()
    const edge = $('sheetBody').querySelector('.shelfControls')?.getBoundingClientRect().bottom || box.top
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
      trigger = null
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
  $('sheetBody').addEventListener('scroll', positionMenu)
  new ResizeObserver(syncMenu).observe($('sheet'))
  async function update(id, key, value) {
    const result = await api('update', id, { changes: { [key]: value } })
    const row = view().index.find((r) => r.id === id)
    if (row) Object.assign(row, result)
    modal.close()
    toast(
      key === 'title'
        ? '已重命名'
        : key === 'favorite'
          ? value
            ? '已收藏'
            : '已取消收藏'
          : value
            ? '已归档'
            : '已取消归档',
    )
    if ($('choices')) refreshChoices()
    poll()
  }
  function rename(id) {
    show(
      '重命名',
      `<form><input aria-label="项目名称" name="title" required maxlength="80" autocomplete="off" value="${esc(name(id))}">
      <div class="actions"><button class="secondary" type="button" data-project="cancel">取消</button>
      <button class="primary" type="submit">保存</button></div></form>`,
    )
    const form = modal.querySelector('form'),
      input = form.elements.title
    input.select()
    form.onsubmit = async (e) => {
      e.preventDefault()
      if (!input.value.trim()) {
        input.focus()
        return error(new Error('请输入项目名称'))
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
  const table = (
    rows,
  ) => `<table><thead><tr><th scope="col">指标</th>${rows.map((r) => `<th scope="col">${esc(name(r.id))}<small>${esc(time(view().index.find((i) => i.id === r.id)?.created, true))}</small></th>`).join('')}</tr></thead>
    <tbody>${metrics
      .filter(([, k]) => k !== 'api_cents' || rows.some((r) => r.api_cents != null))
      .map(([label, key, format = number]) =>
        !key
          ? `<tr class="pmGroup"><th scope="colgroup" colspan="${rows.length + 1}">${label}</th></tr>`
          : `<tr><th scope="row" ${key === 'size_bytes' ? 'title="不含构建缓存及 Git 文件"' : ''}>${label}</th>${rows.map((r) => `<td>${r[key] == null ? '<span title="未记录" aria-label="未记录">—</span>' : esc(format(r[key], r))}</td>`).join('')}</tr>`,
      )
      .join('')}</tbody></table>`
  async function report(ids, info = false) {
    const title = info ? '项目信息' : ids.length > 1 ? '项目对比' : '运行报告'
    const render = (body) => show(title, body, info ? 'info' : 'report')
    const token = render('<p role="status">加载中…</p>')
    const rows = await Promise.all(ids.map((id) => api('summary', id)))
    if (revision !== token) return
    const [r] = rows,
      note = comparisonNote(rows)
    if (info) {
      const fields = [
        ['名称', name(r.id)],
        ['运行 ID', r.id],
        ['保存位置', r.folder],
        ['Lean 工作区', r.workspace],
        ['项目大小', r.size_bytes != null ? bytes(r.size_bytes) : '未记录'],
      ]
      render(`<dl>${fields
        .filter(([, v]) => v)
        .map(
          ([label, v]) => `<dt>${label}</dt><dd><span>${esc(v)}</span>
        <button class="icon" data-project="clipboard" aria-label="复制${label}">${ic('copy', 15)}</button></dd>`,
        )
        .join('')}</dl>
        <div class="pmActions">${btn(r.id, 'folder', 'goal', '在 Finder 中显示')}${btn(r.id, 'doctor', 'diagnose', '检查工程')}</div>`)
    } else
      render(
        (ids.length > 1 ? btn(ids[0], 'backPair', 'prev', '返回搜索') : '') +
          (note ? `<p class="pmNotice">${esc(note)}</p>` : '') +
          table(rows),
      )
  }
  function compare(id) {
    show(
      '选择对比项目',
      `<p class="pmPair">${esc(name(id))}</p>
      <input type="search" autocomplete="off" name="compare" aria-label="搜索对比项目" placeholder="搜索其他项目…"><div class="pmList"></div>`,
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
          .join('') || '<p class="noResults">暂无可对比项目</p>'
    }
    input.oninput()
    input.focus()
  }
  async function inspect(id) {
    const render = (body) => show('检查工程', body, 'check')
    const token = render('<p role="status">检查中…</p>')
    const result = await api('doctor', id)
    if (token !== revision) return
    const items = [...result.issues, ...result.warnings]
    render(`<h3 class="pmHealth${items.length ? ' issue' : ''}" title="检查记录与工程结构，不运行 Lean">
      ${items.length ? ic('alert', 18) + '发现 ' + items.length + ' 项问题' : ic('tick', 18) + '工程结构正常'}</h3>
      ${items.map((text) => `<p class="pmNotice">${esc(text)}</p>`).join('')}
      <div class="pmActions">${btn(id, 'folder', 'goal', '在 Finder 中显示')}</div>`)
  }
  async function exports(id) {
    const render = (body) => show('导出', body, 'export')
    const token = render('<p role="status">核对文件中…</p>')
    const data = await api('summary', id)
    if (token !== revision) return
    const ready = data.can_export
    const option = (op, icon, label, format) =>
      `<button data-project="${op}" data-id="${esc(id)}">${ic(icon, 17)}${label}<small>${format}</small></button>`
    render(`<div class="pmActions pmDownloads">
      ${option('pdf', 'file', ready ? '数学证明报告' : '阶段报告', 'PDF')}
      <label><input type="checkbox" id="includeStatistics">附运行统计</label>
      ${ready ? option('project', 'lean', 'Lean 工程', 'ZIP') + option('full', 'archive', '完整成果', 'ZIP') : ''}
      <details><summary>更多格式${ic('down', 15)}</summary>
        ${option('tex', 'lean', 'TeX 源码', 'TEX')}${option('report', 'file', 'Markdown 与 JSON', 'ZIP')}
      </details>
      </div>${ready ? '' : `<p class="pmNotice">${esc(data.export_error || '尚未验收，仅可导出报告')}</p>`}`)
  }
  async function download(id, kind) {
    const token = revision
    const response = await fetch('/api/projects/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, kind }),
    })
    if (!response.ok) throw new Error((await response.json()).error || '导出失败')
    const a = document.createElement('a')
    a.download = response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] || id + '.zip'
    a.href = URL.createObjectURL(await response.blob())
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 60000)
    if (revision === token) modal.close()
    toast('已导出')
  }
  async function preview(id, file, line) {
    const token = show('参考资料', '<p role="status">正在读取原文…</p>', 'report')
    const data = await api('template', id)
    if (token !== revision) return
    const doc = data.files.find((f) => f.name === file)
    if (!doc) throw new Error('未找到对应的原始附件')
    const lines = doc.content.split(/\r?\n/),
      start = Math.max(0, Math.min(lines.length - 1, Number(line || 1) - 1))
    show(
      file,
      '<div class="pmPage"><button class="subtle">上一段</button><span></span><button class="subtle">下一段</button></div><pre tabindex="0" class="pmText"></pre>',
      'report',
    )
    const [prev, next] = modal.querySelectorAll('.pmPage button')
    let base = start
    function draw() {
      prev.disabled = base === 0
      next.disabled = base + 200 >= lines.length
      modal.querySelector('.pmPage span').textContent =
        '第 ' + (base + 1) + '–' + Math.min(base + 200, lines.length) + ' 行'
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
    if (op === 'cancel') return modal.close()
    if (op === 'clipboard') {
      try {
        await navigator.clipboard.writeText(button.previousElementSibling.textContent)
        button.innerHTML = ic('tick', 15)
      } catch {
        error(new Error('请选中文本手动复制'))
      }
      return
    }
    if (op === 'menu') e.preventDefault()
    if (working || !id) return
    if (op === 'menu') {
      const closing = trigger === button
      if (trigger) menu.hidePopover()
      if (closing) return
      trigger = button
      menu.showPopover({ source: button })
      syncMenu()
      menu.querySelector('button:enabled')?.focus({ preventScroll: true })
      return
    }
    if (menu.contains(button)) menu.hidePopover()
    working = true
    if (!button.closest('.pmTools')) button.disabled = true
    const html = button.innerHTML
    try {
      if (op === 'rename') rename(id)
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
        button.textContent = op === 'pdf' || op === 'full' ? '正在排版…' : '正在导出…'
        const stats = modal.querySelector('#includeStatistics')?.checked
        await download(id, stats && ['full', 'pdf', 'tex'].includes(op) ? op + '-stats' : op)
      }
      if (op === 'workspace' || op === 'folder') {
        try {
          await api('open', id, { where: op })
          modal.close()
        } catch {
          await report([id], true)
          error(new Error('请复制路径后在本机打开。'))
        }
      }
      if (op === 'quota') {
        button.textContent = '正在查询…'
        await api('quota', id)
        await poll()
        toast('额度已更新')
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
            ids: new Set(Object.keys(r.goals).map((key) => refs.claim(key).id)),
          })
        }
        if (token === generation && $('choices')) refreshChoices()
      }
    } catch {
      if (token === generation) toast('命题索引暂不可用')
    }
  }
  return {
    search,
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
    el.querySelector('output').textContent = '已选 ' + ids.length + ' 项'
    el.querySelector('button').disabled = !ids.length
  }
  document.addEventListener('change', (e) => {
    const el = e.target.closest('.pmArchive[data-batch]')
    if (el) update(el)
  })
  function body(card, id, blocked = false) {
    const { rows, auto, archived, skipped } = card.params
    const verb = archived ? '归档' : '恢复'
    if (!rows.length)
      return '<p class="pmAbsent">' + (auto ? '未发现重复项目' : '暂无可' + verb + '的项目') + '</p>'
    const opts = picks.get(card.proposal)
    const chosen = (r) => (opts ? opts.has(r.id) : r.checked)
    const n = rows.filter(chosen).length
    const attrs = 'data-at="' + id + '"' + (blocked ? ' disabled' : '')
    const attempted = !!card.errors,
      undo = !!card.undoErrors
    const changed = new Set(card.changed),
      success = undo ? card.restored.length : changed.size
    const action = undo ? (archived ? '恢复' : '重新归档') : verb
    const errors = undo ? card.undoErrors : card.errors
    const failures = Object.keys(errors || {}).length
    const list = attempted ? rows.filter((r) => changed.has(r.id) || r.id in card.errors) : rows
    const undoButton =
      !undo && changed.size
        ? btn('undoArchive', archived ? '恢复本批' : '撤销恢复', failures ? '' : 'history', attrs)
        : ''
    const extra = failures
      ? `<small role="status">成功 ${success} · 失败 ${failures}</small>`
      : attempted
        ? undoButton
        : `<small>${list.length} 项${skipped ? ' · 跳过 ' + skipped + ' 项' : ''}</small>`
    const retry = btn(
      undo ? 'undoArchive' : 'applyArchive',
      '重试失败项',
      'regenerate',
      attrs + ' data-retry',
      'primary',
    )
    return operation(
      'pmArchive',
      action + (failures ? '未完成' : attempted ? '记录' : '预览'),
      `
      <div>${list
        .map((r) => {
          const error = undo && card.errors[r.id] ? '未' + verb : errors?.[r.id]
          const state = error || (attempted ? '已' + action : r.reason)
          const mode = runModes[r.mode]?.label,
            date = time(r.created, true)
          const mark = attempted
            ? ic(error ? 'alert' : 'tick', 15)
            : `<input type="checkbox" value="${esc(r.id)}" ${chosen(r) ? 'checked' : ''} ${blocked || r.disabled ? 'disabled' : ''}>`
          return `<label title="${esc(r.title + ' · ' + r.id)}">${mark}<span>${esc(r.title)}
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
            : `<div class="pmArchiveActions"><output>已选 ${n} 项</output>${btn('applyArchive', '确认' + verb, '', attrs + (n ? '' : ' disabled'), 'primary')}</div>`
      }`,
      {
        glyph: failures ? 'alert' : 'archive',
        extra,
        receipt: attempted && !failures ? '已' + action + ' ' + success + ' 项' : '',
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
    b.innerHTML = '<i class="spinner" role="status" aria-label="处理中"></i>'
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
