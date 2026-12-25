import { t } from './i18n.js'
import { matches } from './search.js'
import { live } from './model.js'

const palette = ['blue', 'violet', 'teal', 'amber', 'rose', 'slate']
const colors = [
  t('蓝', 'Blue'),
  t('紫', 'Violet'),
  t('青', 'Teal'),
  t('橙', 'Amber'),
  t('红', 'Rose'),
  t('灰', 'Slate'),
]
const icons = ['folder', 'book', 'layers', 'target', 'tree', 'star']
const glyphs = [
  t('文件夹', 'Folder'),
  t('书本', 'Book'),
  t('堆叠', 'Stack'),
  t('目标', 'Target'),
  t('树', 'Tree'),
  t('星标', 'Star'),
]
const unassigned = t('未归类', 'Unassigned')
const editName = t('编辑项目集', 'Edit collection')
const newName = t('新建项目集', 'New collection')
const moveLabel = t('移至项目集', 'Move to collection')
const reviewName = t('整理项目集', 'Organize projects')
const count = (n) => t(`${n} 个项目`, `${n} ${n === 1 ? 'project' : 'projects'}`)
const lower = (s) => s.normalize('NFKC').toLowerCase()
const topics = [
  [
    t('数论', 'Number theory'),
    /素数|质数|奇偶|整除|同余|数论|prime|divisib|parity|congruenc|number theory|odd|even/i,
  ],
  [
    t('代数', 'Algebra'),
    /代数|交换|结合律|多项式|加法|矩阵|群论|algebra|commut|associat|polynomial|additi|matrix|matrices|groups?/i,
  ],
  [
    t('几何', 'Geometry'),
    /几何|挂谷|维数|曲率|曲面|geometry|geometric|kakeya|hausdorff|minkowski|dimension|curvature/i,
  ],
  [
    t('分析', 'Analysis'),
    /分析|积分|极限|不等式|收敛|导数|微分|连续|analysis|integral|limit|inequalit|converg|differenti|continuity/i,
  ],
  [t('组合数学', 'Combinatorics'), /组合|图论|计数|排列|combinatori|graph theory|counting|permutation/i],
]
function words(s) {
  const parts = lower(s).match(/[a-z]{3,}|[\u3400-\u9fff]+/gu) || []
  const keys = new Set()
  for (const word of parts) {
    if (/^[a-z]+$/.test(word)) {
      if (!/^(the|and|for|prove|all|with|lean|project|theorem|proof)$/.test(word)) keys.add(word)
    } else {
      for (const topic of word.split(
        /形式化|定理|证明|项目|命题|猜想|问题|研究|相关|以及|关于|进行|这个|一个|给出|使用|中的|的/g,
      )) {
        for (let i = 1; i < topic.length; i++) keys.add(topic.slice(i - 1, i + 1))
      }
    }
  }
  return keys
}

// The suggestion fallback runs locally, including while typing a manual task.
// Only select a clear winner. An explicit selection always takes precedence.
export function rank(text, groups, members, projects) {
  const q = words(text)
  if (!q.size && !text.trim()) return null
  const titles = new Map()
  for (const project of projects) {
    const id = members[project.id]
    if (!id || project.archived) continue
    if (!titles.has(id)) titles.set(id, [])
    if (titles.get(id).length < 6) titles.get(id).push(project.title || project.statement || '')
  }
  const order = groups
    .map((g) => {
      const name = lower(g.name)
      const terms = words([name, g.description, ...(titles.get(g.id) || [])].join(' '))
      const overlap = [...q].filter((k) => terms.has(k))
      const exact = name.length >= 2 && lower(text).includes(name)
      const score = exact
        ? overlap.length + 5
        : overlap.length >= 2 || overlap.some((k) => /^[a-z]{4,}$/.test(k))
          ? overlap.length
          : 0
      return { group: g, score, reason: g.name }
    })
    .sort((a, b) => b.score - a.score)
  return order[0]?.score && order[0].score > (order[1]?.score || 0) ? order[0] : null
}

export function installCollections({
  $,
  ic,
  esc,
  post,
  toast,
  view,
  refreshChoices,
  openSheet,
  setProjectTab,
  canPurge,
  projectName,
}) {
  const call = (action, body = {}) => post('/api/collections', { action, ...body })

  const key = 'tenon.foldedCollections'
  const folded = new Set()
  const selected = new Set()
  let state = { version: 0, groups: [], members: {} },
    installed = false,
    busy = false,
    deleting = false,
    dragging = '',
    undoShown = false,
    sort = 'recent',
    selecting = false,
    currentTab = '',
    query = '',
    scope = new Map()
  const searchFolds = new Set()
  const folds = () => (query ? searchFolds : folded)
  try {
    const saved = JSON.parse(localStorage.getItem(key))
    if (Array.isArray(saved)) for (const id of saved) folded.add(id)
  } catch {
    /* Keep preferences in memory when storage is disabled. */
  }
  function remember() {
    try {
      localStorage.setItem(key, JSON.stringify([...folded]))
    } catch {
      /* Optional. */
    }
  }
  const list = () => view().index
  const of = (id) => state.members[id] || ''
  const group = (id) => state.groups.find((g) => g.id === id)
  const name = (id) => group(id)?.name || unassigned
  const title = (r) => r.title || projectName(r)
  const folder = (g, size = 17) =>
    `<span class="clIcon ${g?.color || 'slate'}">${ic(g?.icon || 'folder', size)}</span>`
  const small = (key, img, label, extra = '') =>
    `<button type="button" class="clSmall" data-cl="${key}" title="${label}" aria-label="${label}" ${extra}>${ic(img, 16)}</button>`
  function resetSelection() {
    selecting = false
    selected.clear()
  }
  function opened() {
    resetSelection()
    reload()
  }
  function reveal(id) {
    resetSelection()
    folded.delete(id)
    remember()
    $('search').value = ''
    setProjectTab('groups')
    requestAnimationFrame(() => {
      const row = $('choices')?.querySelector(`[data-cl="toggle"][data-id="${CSS.escape(id)}"]`)
      row?.scrollIntoView({ block: 'start', inline: 'nearest' })
      row?.focus({ preventScroll: true })
    })
  }
  async function openGroup(id) {
    if (!$('clShelf') || view().dialog !== 'pick') openSheet('pick')
    const host = $('clShelf')
    await load()
    if (host && host === $('clShelf') && view().dialog === 'pick') reveal(id)
  }
  const modal = document.createElement('dialog')
  modal.id = 'collectionDialog'
  modal.setAttribute('aria-labelledby', 'clTitle')
  document.body.append(modal)
  const error = (e) => {
    const line = modal.querySelector('.clError')
    if (modal.open && line) line.textContent = e.message
    else toast(e.message)
  }
  const paint = () => {
    if ($('clShelf') && $('choices') && $('search')) refreshChoices()
  }
  function absorb(data) {
    if (data.version < state.version) return
    if (data.version > state.version) undoShown = false
    const changed = JSON.stringify(data.examples) !== JSON.stringify(state.examples)
    state = data
    if (changed) window.dispatchEvent(new CustomEvent('tenon:examples', { detail: data.examples }))
    paint()
  }
  async function load() {
    absorb(await call('list'))
  }
  function reload() {
    if (!busy) load().catch(error)
  }
  const archiveLabel = () => (currentTab === 'archive' ? t('恢复', 'Restore') : t('归档', 'Archive'))
  function renderShelf(empty) {
    const host = $('clShelf')
    if (!host) return
    const enabled = selected.size && !busy && !deleting ? '' : 'disabled'
    const select = small('select', 'checkbox', t('多选项目', 'Select projects'))
    const sortNames = { recent: t('新建优先', 'Newest'), name: t('名称', 'Name'), size: t('项目数', 'Size') }
    let html = ''
    if (selecting)
      html = `<div class="clTop clSelection">
      <output>${t(`已选 ${selected.size}`, `${selected.size} selected`)}</output><span class="clGrow"></span>
      <button data-cl="move" ${enabled}>${t('移动', 'Move')}</button>
      <button data-cl="archive" ${enabled}>${archiveLabel()}</button>
      ${canPurge ? small('delete', 'trash', t('永久删除', 'Delete permanently'), enabled) : ''}
      <button data-cl="select" class="clAction" ${busy ? 'disabled' : ''}>${t('完成', 'Done')}</button></div>`
    else if (currentTab === 'groups')
      html = `<div class="clTop">
        <button data-cl="organize" title="${reviewName}">${ic('layers', 15)}${t('整理', 'Organize')}</button>
        <button data-cl="sort" title="${t('切换排序', 'Change sort')}">${ic('sort', 15)}${sortNames[sort]}</button>
        <span class="clGrow"></span>${empty ? '' : select}${small('new', 'addFolder', newName)}</div>`
    else if (!empty) html = `<div class="clInline">${select}</div>`
    host.parentElement.classList.toggle('clCompact', !empty && !selecting && currentTab !== 'groups')
    if (host._html !== html) host.innerHTML = host._html = html
    const browser = $('clBrowse')
    const undo =
      undoShown && state.undo && currentTab === 'groups'
        ? `<div class="clUndo" role="status">${t('已更新项目集', 'Collections updated')}<button data-cl="undo">${t('撤销', 'Undo')}</button></div>`
        : ''
    if (browser._html !== undo) browser.innerHTML = browser._html = undo
  }
  function checkButton(action, id, title, checked) {
    return `<button class="clCheck" role="checkbox" data-cl="${action}" data-id="${esc(id)}" aria-label="${esc(title)}" aria-checked="${checked}">${ic(checked === 'mixed' ? 'minus' : 'tick', 14)}</button>`
  }
  function check(r) {
    return selecting ? checkButton('check', r.id, title(r), selected.has(r.id)) : ''
  }
  function render(rows, tab, terms, hl, renderRow) {
    currentTab = tab
    const q = $('search').value.trim()
    if (q !== query) searchFolds.clear()
    query = q
    // Search and filters constrain every operation, including the items in folded folders.
    if (selected.size) {
      const ids = new Set(rows.map(({ r }) => r.id))
      for (const id of selected) if (!ids.has(id)) selected.delete(id)
    }
    renderShelf(!rows.length)
    if (tab !== 'groups') return rows.map(renderRow).join('')
    const groups = [...state.groups]
    scope = new Map([...groups.map((g) => [g.id, []]), ['', []]])
    for (const row of rows) (scope.get(of(row.r.id)) || scope.get('')).push(row)
    if (sort === 'name') groups.sort((a, b) => a.name.localeCompare(b.name))
    else if (sort === 'size') groups.sort((a, b) => scope.get(b.id).length - scope.get(a.id).length)
    else groups.reverse()
    groups.push({ id: '', name: unassigned })
    return groups
      .map((g) => {
        const items = scope.get(g.id)
        if (query && !items.length && !matches(terms, g.name, g.description)) return ''
        if (sort === 'name') items.sort((a, b) => title(a.r).localeCompare(title(b.r)))
        const open = !folds().has(g.id)
        const n = items.reduce((sum, { r }) => sum + Number(selected.has(r.id)), 0)
        const check =
          selecting && items.length
            ? checkButton(
                'checkGroup',
                g.id,
                t(`选择「${g.name}」中的全部项目`, `Select all in ${g.name}`),
                n && n !== items.length ? 'mixed' : !!n,
              )
            : ''
        const id = 'clRows-' + g.id
        return `<section class="clGroup" data-cl-target="${g.id}">
        <div class="clFolder">
          ${check}
          <button class="clToggle" data-cl="toggle" data-id="${g.id}" aria-expanded="${open}" aria-controls="${id}" title="${esc([g.name, g.description].filter(Boolean).join(' '))}">
            ${ic('next', 14)}${g.id ? folder(g) : ''}<b>${hl(g.name)}</b><small>${items.length}</small>
          </button>
          ${g.id && !selecting ? small('edit', 'pencil', editName, `data-id="${g.id}"`) : ''}
        </div>
        <div class="clRows" id="${id}" ${open ? '' : 'inert'}><div>
          ${items.map(renderRow).join('') || `<div class="clEmpty">${t('暂无项目', 'No projects yet')}</div>`}
        </div></div>
      </section>`
      })
      .join('')
  }
  function toggle(b) {
    const id = b.dataset.id
    const wasOpen = b.getAttribute('aria-expanded') === 'true'
    if (wasOpen) folds().add(id)
    else folds().delete(id)
    if (!query) remember()
    b.setAttribute('aria-expanded', String(!wasOpen))
    $(b.getAttribute('aria-controls')).inert = wasOpen
    // Animate in place rather than remounting the whole list during disclosure.
    $('choices')._html = null
  }
  function updateSelection(ids, button) {
    const remove = ids.every((id) => selected.has(id))
    for (const id of ids) remove ? selected.delete(id) : selected.add(id)
    const { cl, id, select } = button.dataset
    paint()
    const dest = select
      ? `[data-select="${CSS.escape(select)}"]`
      : `[data-cl="${cl}"][data-id="${CSS.escape(id)}"]`
    $('choices')?.querySelector(dest)?.focus({ preventScroll: true })
  }
  async function deleteSelected() {
    if (!canPurge || !selected.size || deleting) return
    const ids = [...selected]
    deleting = true
    try {
      const { reviewDeletion } = await import('./purge.js')
      const result = await reviewDeletion({ post, ic, esc, toast }, { kind: 'project', ids })
      if (result) {
        for (const id of result.projects) selected.delete(id)
        if (!selected.size) resetSelection()
        await view().projects.deleted(result)
      }
    } finally {
      deleting = false
      paint()
    }
  }
  function archiveSelected() {
    const archived = currentTab !== 'archive'
    const targets = list().filter(
      (r) => selected.has(r.id) && r.archived !== archived && !(archived && live(r.state)),
    )
    if (!targets.length) return toast(t('请先暂停运行中的项目', 'Pause active projects first'))
    const skipped = selected.size - targets.length
    const action = archiveLabel()
    confirmDialog(
      `${action} ${count(targets.length)}`,
      `<ul class="clArchive">${targets.map((r) => `<li>${esc(title(r))}</li>`).join('')}</ul>
      ${skipped ? `<small>${t(`将跳过 ${skipped} 个不可操作的项目`, `Skipping ${skipped} unavailable projects`)}</small>` : ''}`,
      action,
      async (form) => {
        const button = form.querySelector('#clSubmit')
        const failed = []
        let n = 0
        for (const r of targets) {
          try {
            const result = await post('/api/projects/update', { id: r.id, changes: { archived } })
            const row = list().find((x) => x.id === r.id)
            if (row) Object.assign(row, result)
            selected.delete(r.id)
          } catch (e) {
            failed.push(e.message)
          }
          button.textContent = `${++n} / ${targets.length}`
        }
        modal.close()
        if (!failed.length) resetSelection()
        toast(
          failed.length
            ? t(`${failed.length} 个项目操作失败 ${failed[0]}`, `${failed.length} failed ${failed[0]}`)
            : t(`已${action} ${n} 个项目`, `${archived ? 'Archived' : 'Restored'} ${n}`),
        )
        paint()
        await view().projects.refresh()
      },
    )
  }
  function menu(id) {
    return `<button data-project="collection" data-id="${esc(id)}">${ic('folder', 17)}${moveLabel}</button>`
  }
  function confirmDialog(heading, body, submit, fn, more = '') {
    const version = state.version
    modal.innerHTML = `<form>
      <div class="clDialogHead"><h2 id="clTitle">${heading}</h2>${small('cancel', 'close', t('关闭', 'Close'))}</div>
      <div class="clBody">${body}</div>
      <div class="clError" role="alert"></div>
      <div class="clFoot">${more}<span class="clGrow"></span><button type="button" data-cl="cancel">${t('取消', 'Cancel')}</button>
      <button type="submit" class="primary" id="clSubmit">${submit}</button></div>
      </form>`
    if (!modal.open) modal.showModal()
    const form = modal.querySelector('form')
    form.onsubmit = async (e) => {
      e.preventDefault()
      if (busy) return
      if (version !== state.version)
        return error(new Error(t('项目集已更新，请重新打开', 'Collections changed. Reopen this form.')))
      busy = true
      form.querySelector('#clSubmit').disabled = true
      try {
        await fn(form, version)
      } catch (e) {
        error(e)
      } finally {
        busy = false
        form.querySelector('#clSubmit').disabled = false
        if (selecting) paint()
      }
    }
    form.querySelector('[autofocus]')?.focus()
    return form
  }
  async function save(action, body, version = state.version, selectCreated) {
    const next = await call(action, { version, ...body })
    absorb(next)
    resetSelection()
    undoShown = !!state.undo
    modal.close()
    if (action === 'save' && !selectCreated && $('clShelf')) reveal(body.id || next.groups.at(-1).id)
    else paint()
    if (selectCreated) return selectCreated(next.groups.at(-1).id)
    if (!$('clShelf')) {
      if (action === 'move' && state.undo) receipt(!body.moves.length)
      else toast(t('已保存', 'Saved'))
    }
  }
  function receipt(groupsOnly) {
    const key = state.undo
    confirmDialog(
      groupsOnly ? t('已创建项目集', 'Collections created') : t('整理完成', 'Projects organized'),
      `<p>${t('可在「项目 → 项目集」查看或修改。', 'View and edit them in Projects → Collections.')}</p>`,
      t('完成', 'Done'),
      () => modal.close(),
    )
    const undo = modal.querySelector('[data-cl=cancel]:not(.clSmall)')
    undo.removeAttribute('data-cl')
    undo.textContent = t('撤销', 'Undo')
    undo.onclick = () => save('undo', { undo: key }).catch(error)
  }
  function edit(item, ids = [], selectCreated) {
    const form = confirmDialog(
      item ? editName : newName,
      `
      <label>${t('名称', 'Name')}<input name="name" required autofocus maxlength="64" autocomplete="off" value="${esc(item?.name || '')}"></label>
      <label>${t('描述', 'Description')}<textarea rows="3" name="description" maxlength="600" placeholder="${t('研究方向、范围或归类依据', 'Research topic, scope or grouping criteria')}">${esc(item?.description || '')}</textarea></label>
      <fieldset><legend>${t('图标', 'Icon')}</legend>${icons.map((icon, i) => `<label title="${glyphs[i]}"><input type="radio" name="icon" value="${icon}" ${icon === (item?.icon || 'folder') ? 'checked' : ''} aria-label="${glyphs[i]}"><span>${ic(icon, 18)}</span></label>`).join('')}</fieldset>
      <fieldset><legend>${t('颜色', 'Color')}</legend>${palette.map((color, i) => `<label title="${colors[i]}"><input type="radio" name="color" value="${color}" ${color === (item?.color || palette[state.groups.length % palette.length]) ? 'checked' : ''} aria-label="${colors[i]}"><span class="clIcon ${color}"><i></i></span></label>`).join('')}</fieldset>
    `,
      ids.length ? t('创建并移动', 'Create and move') : t('保存', 'Save'),
      (form, version) => {
        const fields = Object.fromEntries(new FormData(form))
        if (ids.length)
          return save(
            'move',
            {
              moves: ids.map((id) => ({ id, to: 'new0' })),
              create: [{ id: 'new0', ...fields }],
            },
            version,
          )
        return save('save', { id: item?.id || '', ...fields }, version, selectCreated)
      },
      item
        ? `<button type="button" class="clDanger" data-cl="dissolve">${t('解散项目集', 'Dissolve')}</button>`
        : '',
    )
    const key = item?.id
    if (item) {
      // Open the journals only when collection details are requested.
      call('list', { usage: true })
        .then((data) => {
          if (!form.isConnected || !modal.open || data.version !== state.version) return
          const rows = list().filter((r) => of(r.id) === key)
          if (!rows.length || !data.usage) return
          let turns = 0,
            tokens = 0,
            cents = 0,
            partial = false
          for (const r of rows) {
            const u = data.usage[r.id]
            if (!u || u.partial || u.cost_partial) partial = true
            turns += u?.turns || 0
            tokens += u?.tokens || 0
            cents += u?.cents || 0
          }
          const note = document.createElement('small')
          note.className = 'clNotice'
          note.textContent = [
            count(rows.length),
            t('含归档', 'incl. archived'),
            turns.toLocaleString() + t(' 次请求', ' requests'),
            tokens.toLocaleString() + ' tokens',
            cents && `API ≈ ¥${(cents / 100).toFixed(2)}`,
            partial && t('部分记录', 'partial'),
          ]
            .filter(Boolean)
            .join(' ')
          form.querySelector('.clBody').append(note)
        })
        .catch(() => {})
    }
    form.querySelector('[data-cl=dissolve]')?.addEventListener('click', () => {
      confirmDialog(
        t('解散项目集', 'Dissolve collection'),
        `<p>${esc(name(key))} ${count(list().filter((r) => of(r.id) === key).length)}</p><p>${t('所有项目都将保留并移至未归类。', 'All projects will be kept and moved to Unassigned.')}</p>`,
        t('解散', 'Dissolve'),
        (_, version) => save('dissolve', { id: key }, version),
      )
    })
  }
  function choices(key, groups = state.groups) {
    return [{ name: unassigned, id: '' }, ...groups]
      .map((g) => `<option value="${g.id}" ${g.id === key ? 'selected' : ''}>${esc(g.name)}</option>`)
      .join('')
  }
  function move(ids) {
    if (!ids.length) return
    if (!state.groups.length) return edit(null, ids)
    const current = of(ids[0])
    const label =
      ids.length === 1 ? title(list().find((r) => r.id === ids[0]) || { id: ids[0] }) : count(ids.length)
    const form = confirmDialog(
      moveLabel,
      `<p>${esc(label)}</p><label>${t('项目集', 'Collection')}<select name="dest">${choices(current)}</select></label>`,
      t('移动', 'Move'),
      (form, version) =>
        save('move', { moves: ids.map((id) => ({ id, to: form.elements.dest.value })) }, version),
      small('createAndMove', 'plus', newName),
    )
    form.querySelector('[data-cl=createAndMove]').onclick = () => edit(null, ids)
  }
  function localPlan(message = '') {
    const create = [],
      moves = []
    const projects = list().filter((r) => !r.archived)
    const named = state.groups.find((g) => message && lower(message).includes(lower(g.name)))
    const explicit = projects.filter((r) => message && lower(message).includes(lower(title(r))))
    const onlyLoose = /未归类|未分类|unassigned|ungrouped|uncategorized/i.test(message)
    const scope = explicit.length ? explicit : projects.filter((r) => !onlyLoose || !of(r.id))
    const allNamed = /全部|所有|\ball\b/i.test(message) || explicit.length || onlyLoose
    const theme = named && topics.find(([, re]) => re.test(named.name))
    const category = (name) => {
      let g = [...state.groups, ...create].find((g) => lower(g.name) === lower(name))
      if (!g) {
        g = {
          id: 'new' + create.length,
          name,
          description: '',
          color: palette[create.length % palette.length],
          icon: 'folder',
        }
        create.push(g)
      }
      return g.id
    }
    for (const r of scope) {
      const text = title(r) + ' ' + (r.statement || '')
      const suggestion = rank(
        text,
        state.groups.filter((g) => g.id !== state.examples?.group),
        state.members,
        projects.filter((p) => p.id !== r.id),
      )
      const topic = topics.find(([, re]) => re.test(text))
      if (named && !allNamed && suggestion?.group.id !== named.id && !theme?.[1].test(text)) continue
      let to = named?.id || suggestion?.group.id
      if (!to) to = topic ? category(topic[0]) : of(r.id) || category(t('研究笔记', 'Research notes'))
      if (to === of(r.id)) continue
      moves.push({
        id: r.id,
        title: title(r),
        to,
        reason: named?.name || suggestion?.reason || topic?.[0] || '',
      })
    }
    if (!moves.length && !create.length && !projects.length && !state.groups.length)
      for (const [name] of topics.slice(0, 3)) category(name)
    return { version: state.version, create, moves }
  }
  async function review(plan, message = '') {
    await load()
    const local = !plan
    plan ||= localPlan(message)
    if (plan.version !== state.version)
      throw new Error(t('项目集已更新，请重新整理', 'Collections changed. Ask for a new plan.'))
    const { create, moves } = plan
    const heading = t('核对整理方案', 'Review changes')
    if (!moves.length && !create.length) {
      return confirmDialog(
        heading,
        `<p>${t('没有需要移动的项目。', 'No projects need to move.')}</p>`,
        newName,
        () => edit(),
      )
    }
    const groups = [...state.groups, ...create]
    const origin = local
      ? t('本地建议，无模型请求', 'Local suggestions No model requests')
      : t('助手建议', 'Suggested by Pilot')
    const createRow = (g) => {
      const marker = moves.length
        ? folder(g)
        : `<input type="checkbox" checked data-include="${g.id}" aria-label="${esc(g.name)}">`
      return `<div class="clNew">${marker}
        <input maxlength="64" required data-rename="${g.id}" value="${esc(g.name)}" aria-label="${t('项目集名称', 'Collection name')}">
        ${g.description ? `<small>${esc(g.description)}</small>` : ''}</div>`
    }
    const form = confirmDialog(
      heading,
      `<p class="clNotice">${origin}${moves.length ? ' ' + count(moves.length) : ''}</p>
      ${create.length ? `<h3>${moves.length ? t('新建项目集', 'New collections') : t('选择要创建的项目集', 'Choose collections to create')}</h3>${create.map(createRow).join('')}` : ''}
      ${
        moves.length
          ? `<h3>${moveLabel}</h3>${moves
              .map(
                (
                  row,
                  i,
                ) => `<div class="clReview"><label><input type="checkbox" value="${i}" checked><span>${esc(row.title)}<small>${esc(name(of(row.id)))}${row.reason ? ' ' + esc(row.reason) : ''}</small></span></label>
      <select aria-label="${esc(row.title)}" name="dest${i}">${choices(row.to, groups)}</select></div>`,
              )
              .join('')}`
          : ''
      }`,
      t('确认整理', 'Apply changes'),
      (form, version) => {
        const active = [...form.querySelectorAll('.clReview input:checked')].map((el) => ({
          id: moves[el.value].id,
          to: form.elements['dest' + el.value].value,
        }))
        const adding = create.filter((g) =>
          !moves.length
            ? form.querySelector(`[data-include="${g.id}"]`).checked
            : active.some((row) => row.to === g.id) || !moves.some((row) => row.to === g.id),
        )
        if (!active.length && !adding.length)
          throw new Error(t('请至少选一个项目', 'Select at least one project'))
        return save(
          'move',
          {
            moves: active,
            create: adding.map((g) => ({ ...g, name: form.querySelector(`[data-rename="${g.id}"]`).value })),
          },
          version,
        )
      },
    )
    for (const box of form.querySelectorAll('[data-include]')) {
      box.onchange = () => {
        box.parentElement.querySelector('[data-rename]').disabled = !box.checked
        form.querySelector('#clSubmit').disabled = !form.querySelector('[data-include]:checked')
      }
    }
    for (const row of form.querySelectorAll('.clReview')) {
      row.querySelector('input').onchange = (e) => {
        row.querySelector('select').disabled = !e.target.checked
      }
    }
    for (const input of form.querySelectorAll('[data-rename]')) {
      input.oninput = () => {
        input.parentElement.querySelector('[data-include]')?.setAttribute('aria-label', input.value)
        for (const option of form.querySelectorAll(`option[value="${input.dataset.rename}"]`))
          option.textContent = input.value
      }
    }
  }
  function proposal(card, id) {
    const { create, moves } = card.params
    return `<div class="clPilotCard">${ic('folder', 18)}
      <span><strong>${reviewName}</strong><small>${count(moves.length)} ${t(`新建 ${create.length} 个项目集`, `${create.length} new`)}</small></span>
      <button data-pilot="reviewCollections" data-at="${id}">${t('核对', 'Review')}${ic('next', 14)}</button></div>`
  }
  function intake(draft, editing) {
    const host = $('clIntake')
    if (!host) return
    host.hidden = true
    host.suggest = null
    host.replaceChildren()
    if (editing) return
    host.hidden = false
    const fixed = Object.hasOwn(draft, 'collection')
    const initial = fixed ? draft.collection : ''
    host.innerHTML = `<div>${ic('folder', 16)}<label for="clAssign">${t('项目集', 'Collection')}</label><select id="clAssign" aria-label="${t('项目集', 'Collection')}">${choices(initial)}</select>${small('new', 'addFolder', newName)}</div><small></small>`
    host.querySelector('[data-cl=new]').onclick = () =>
      edit(null, [], (id) => {
        intake({ collection: id }, false)
        $('clAssign').dispatchEvent(new Event('change', { bubbles: true }))
      })
    const choose = $('clAssign'),
      note = host.querySelector('small')
    let manual = fixed
    const suggest = () => {
      if (manual) return
      const suggestion = rank(
        $('projectTitle').value + ' ' + $('commissionText').value.slice(0, 850),
        state.groups.filter((g) => g.id !== state.examples?.group),
        state.members,
        list(),
      )
      note.replaceChildren()
      if (suggestion) {
        const accept = document.createElement('button')
        accept.type = 'button'
        accept.textContent = t('建议加入 ', 'Suggested collection ') + suggestion.reason
        accept.onclick = () => {
          choose.value = suggestion.group.id
          choose.dispatchEvent(new Event('change', { bubbles: true }))
        }
        note.append(accept)
      }
    }
    choose.onchange = (e) => {
      if (e.bubbles || e.isTrusted) {
        manual = true
        note.textContent = ''
      }
    }
    if (!installed) {
      for (const id of ['projectTitle', 'commissionText'])
        $(id).addEventListener('input', () => host.suggest?.())
      installed = true
    }
    host.suggest = suggest
    suggest()
  }

  const body = $('sheetBody')
  body.addEventListener(
    'click',
    (e) => {
      const b = e.target.closest('button')
      if (!b || !$('clShelf')) return
      if (selecting && b.dataset.select) {
        e.stopImmediatePropagation()
        updateSelection([b.dataset.select], b)
        return
      }
      const op = b.dataset.cl
      if (!op || busy) return
      if (op === 'check') return updateSelection([b.dataset.id], b)
      if (op === 'checkGroup')
        return updateSelection(
          scope.get(b.dataset.id).map(({ r }) => r.id),
          b,
        )
      if (op === 'toggle') return toggle(b)
      if (op === 'sort') sort = { recent: 'name', name: 'size', size: 'recent' }[sort]
      if (op === 'new') return edit()
      if (op === 'edit') return edit(group(b.dataset.id))
      if (op === 'organize') return review().catch(error)
      if (op === 'select') {
        selecting = !selecting
        selected.clear()
      }
      if (op === 'move') return move([...selected])
      if (op === 'archive') return archiveSelected()
      if (op === 'delete') return deleteSelected().catch(error)
      if (op === 'undo') return save('undo', { undo: state.undo }).catch(error)
      paint()
      $('clShelf')?.querySelector(`[data-cl="${op}"]`)?.focus({ preventScroll: true })
    },
    true,
  )
  body.addEventListener('keydown', (e) => {
    const b = e.target.closest('.clToggle')
    if (!b || !['ArrowRight', 'ArrowLeft'].includes(e.key)) return
    e.preventDefault()
    if ((b.getAttribute('aria-expanded') === 'true') !== (e.key === 'ArrowRight')) toggle(b)
    else if (e.key === 'ArrowRight') $(b.getAttribute('aria-controls')).querySelector('.choice')?.focus()
  })
  body.addEventListener('dragstart', (e) => {
    const item = e.target.closest('[data-cl-id]')
    if (!item) return
    dragging = item.dataset.clId
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('application/x-tenon-project', dragging)
  })
  body.addEventListener('dragover', (e) => {
    if (!dragging) return
    const target = e.target.closest('[data-cl-target]')
    if (!target) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    target.classList.add('clOver')
  })
  body.addEventListener('dragleave', (e) => e.target.closest('[data-cl-target]')?.classList.remove('clOver'))
  body.addEventListener('dragend', () => {
    dragging = ''
    for (const b of body.querySelectorAll('.clOver')) b.classList.remove('clOver')
  })
  body.addEventListener('drop', (e) => {
    const to = e.target.closest('[data-cl-target]')?.dataset.clTarget
    if (!dragging || to == null || e.dataTransfer.getData('application/x-tenon-project') !== dragging) return
    e.preventDefault()
    const ids = (selected.has(dragging) ? [...selected] : [dragging]).filter((id) => of(id) !== to)
    dragging = ''
    if (!ids.length || busy || deleting) return
    save('move', { moves: ids.map((id) => ({ id, to })) }).catch(error)
  })
  modal.addEventListener('click', (e) => {
    if (e.target.closest('[data-cl=cancel]')) {
      e.preventDefault()
      modal.close()
    }
  })
  window.addEventListener('tenon:organize', (e) => review(null, e.detail?.message).catch(error))
  return {
    examples: () => state.examples || null,
    render,
    check,
    resetSelection,
    openGroup,
    selecting: () => selecting,
    menu,
    move,
    proposal,
    review,
    opened,
    searchContext: (id) => [name(of(id)), group(of(id))?.description || ''],
    intake,
    reload,
    load: () => load().catch(error),
    groupName: (id) => group(of(id))?.name || '',
  }
}
