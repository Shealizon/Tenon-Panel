import { t, metaLine } from './i18n.js'
import { excerpt, matches } from './search.js'
import { live, projectTag } from './model.js'

const palette = ['blue', 'violet', 'teal', 'amber', 'rose', 'slate']
const colors = [
  t('蓝', 'Blue'),
  t('紫', 'Violet'),
  t('青', 'Teal'),
  t('橙', 'Amber'),
  t('红', 'Rose'),
  t('灰', 'Slate'),
]
const icons = ['collection', 'folder', 'book', 'layers', 'target', 'tree', 'star']
const glyphs = [
  t('项目集', 'Collection'),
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
const cleanName = (name) => name.replace(/^[\s\u200b-\u200d\ufeff]+|[\s\u200b-\u200d\ufeff]+$/gu, '')
const nameKey = (name) => cleanName(name).toLowerCase().replaceAll('ß', 'ss').replaceAll('ς', 'σ')
function nameError(value, existing) {
  const name = cleanName(value)
  if (!name) return t('请输入项目集名称', 'Enter a collection name')
  if (/\p{C}|(?! )\p{Z}/u.test(name.replace(/[\u200c\u200d]/gu, '')))
    return t('名称含不可见字符', 'Remove invisible characters from the name.')
  return existing.has(nameKey(name)) ? t('已有同名项目集', 'Name in use') : ''
}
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
  const activePicks = new Set()
  const archivedPicks = new Set()
  let selected = activePicks
  let state = { version: 0, groups: [], members: {} },
    installed = false,
    busy = false,
    deleting = false,
    dragging = '',
    undoLabel = '',
    sort = 'recent',
    ordered = [],
    dragGroup = null,
    tabs = new Map(),
    selecting = false,
    currentTab = '',
    query = '',
    results = new Set(),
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
    `<span class="clIcon ${g?.color || 'slate'}">${ic(g?.icon || icons[0], size)}</span>`
  const small = (key, img, label, extra = '') =>
    `<button type="button" class="clSmall" data-cl="${key}" title="${label}" aria-label="${label}" ${extra}>${ic(img, 16)}</button>`
  function resetSelection() {
    selecting = false
    activePicks.clear()
    archivedPicks.clear()
  }
  function finishBatch() {
    selected.clear()
    selecting = !!(activePicks.size || archivedPicks.size)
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
    if (data.version > state.version) undoLabel = ''
    const changed = JSON.stringify(data.examples) !== JSON.stringify(state.examples)
    state = data
    if (['recent', 'name', 'size', 'custom'].includes(data.sort)) sort = data.sort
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
  function renderShelf() {
    const host = $('clShelf')
    if (!host) return
    const empty = !results.size
    const footer = $('clFooter')
    if (!footer) return
    const labels = {
      recent: t('新建优先', 'Newest'),
      updated: t('最近更新', 'Updated'),
      name: t('名称', 'Name'),
      size: t('项目数', 'Size'),
      custom: t('自定义', 'Custom'),
      all: t('全部', 'All'),
      favorite: t('已收藏', 'Starred'),
      proved: t('已证明', 'Proved'),
      plain: t('未收藏', 'Not starred'),
      ungrouped: t('未归类', 'Unassigned'),
      grouped: t('已归类', 'Grouped'),
    }
    const select = (field, keys, value) =>
      `<select data-cl-field="${field}" aria-label="${field === 'sort' ? t('排序', 'Sort') : t('筛选', 'Filter')}">${keys.map((k) => `<option value="${k}" ${k === value ? 'selected' : ''}>${labels[k]}</option>`).join('')}</select>`
    const groups = currentTab === 'groups',
      archive = currentTab === 'archive'
    const opts = options()
    if (selecting) {
      const hidden = [...selected].filter((id) => !results.has(id) || (groups && folds().has(of(id)))).length
      const allStarred = list().every((r) => !selected.has(r.id) || r.favorite)
      const context = archive ? 'archive' : 'active'
      if (host.firstElementChild?.dataset.scope !== context)
        host.innerHTML = `<div class="clTop clSelection" data-scope="${context}">
          <output aria-live="polite"></output><span class="clGrow"></span>
          ${archive ? '' : `<button data-cl="favorite">${t('全部收藏', 'Star all')}</button><button data-cl="move" title="${moveLabel}">${t('移动', 'Move')}</button>`}
          <button data-cl="archive">${archiveLabel()}</button>
          ${canPurge ? small('delete', 'trash', t('永久删除', 'Delete permanently')) : ''}</div>`
      const label =
        t(`已选 ${selected.size}`, `${selected.size} selected`) +
        (hidden ? ' (' + t(`隐藏 ${hidden}`, `${hidden} hidden`) + ')' : '')
      const counter = host.querySelector('output')
      if (counter.textContent !== label) counter.textContent = label
      for (const b of host.querySelectorAll('button'))
        b.disabled = busy || deleting || !selected.size || (b.dataset.cl === 'favorite' && allStarred)
    } else if (host.firstElementChild) host.replaceChildren()
    const tools = groups
      ? `<button data-cl="organize" title="${reviewName}" ${query && empty ? 'disabled' : ''}>${ic('layers', 15)}${query ? t('整理结果', 'Organize results') : t('整理', 'Organize')}</button>
       ${select('sort', ['recent', 'name', 'size', ...(Array.isArray(state.order) ? ['custom'] : [])], sort)}`
      : select(
          'filter',
          currentTab === 'star'
            ? ['all', 'grouped', 'ungrouped']
            : ['all', ...(currentTab === 'done' ? ['proved'] : []), 'favorite', 'plain', 'ungrouped'],
          opts.filter,
        ) + select('sort', ['updated', 'recent', 'name'], opts.sort)
    const bottom = `<div class="clTop" role="group" aria-label="${t('列表操作', 'List actions')}">${selecting ? '' : tools}<span class="clGrow"></span>
      <button data-cl="select" class="clAction" ${busy || (!selecting && empty) ? 'disabled' : ''}>${ic('checkbox', 16)}${selecting ? t('完成', 'Done') : t('选择', 'Select')}</button>
      ${groups && !selecting ? small('new', 'addCollection', newName) : ''}</div>`
    if (footer._html !== bottom) footer.innerHTML = footer._html = bottom
    const clear = $('clArchive')
    if (clear) clear.hidden = opts.filter !== 'all' || selecting
    const browser = $('clBrowse')
    const undo =
      undoLabel && state.undo && currentTab === 'groups'
        ? `<div class="clUndo" role="status"><span>${esc(undoLabel)}</span><button data-cl="undo">${t('撤销', 'Undo')}</button></div>`
        : ''
    if (browser._html !== undo) browser.innerHTML = browser._html = undo
  }
  function checkButton(action, id, title, checked) {
    return `<button class="clCheck" role="checkbox" data-cl="${action}" data-id="${esc(id)}" aria-label="${esc(title)}" aria-checked="${checked}">${ic(checked === 'mixed' ? 'minus' : 'tick', 14)}</button>`
  }
  function check(r, suffix) {
    return selecting ? checkButton('check', r.id, title(r) + suffix, selected.has(r.id)) : ''
  }
  function options() {
    if (!tabs.has(currentTab))
      tabs.set(currentTab, { sort: currentTab === 'all' ? 'updated' : 'recent', filter: 'all' })
    return tabs.get(currentTab)
  }
  function render(rows, tab, terms, hl, renderRow) {
    currentTab = tab
    const q = $('search').value.trim()
    if (q !== query) searchFolds.clear()
    query = q
    // Filters only affect visibility. Archived projects have separate batch actions.
    selected = tab === 'archive' ? archivedPicks : activePicks
    if (tab !== 'groups') {
      const opts = options()
      rows = rows.filter(
        ({ r, state }) =>
          ({
            all: true,
            proved: state === 'proved',
            favorite: !!r.favorite,
            plain: !r.favorite,
            ungrouped: !of(r.id),
            grouped: !!of(r.id),
          })[opts.filter],
      )
      const stamp = (r) => (opts.sort === 'updated' ? r.updated : null) || r.created || ''
      rows.sort(({ r: a }, { r: b }) =>
        opts.sort === 'name' ? title(a).localeCompare(title(b)) : stamp(b).localeCompare(stamp(a)),
      )
    }
    results = new Set(rows.map(({ r }) => r.id))
    if (selected.size) {
      const ids = new Set(
        list()
          .filter((r) => !!r.archived === (tab === 'archive'))
          .map((r) => r.id),
      )
      for (const id of selected) if (!ids.has(id)) selected.delete(id)
    }
    renderShelf()
    if (tab !== 'groups') return rows.map(renderRow).join('')
    const groups = [...state.groups]
    scope = new Map([...groups.map((g) => [g.id, []]), ['', []]])
    for (const row of rows) (scope.get(of(row.r.id)) || scope.get('')).push(row)
    if (sort === 'name') groups.sort((a, b) => a.name.localeCompare(b.name))
    else if (sort === 'size') groups.sort((a, b) => scope.get(b.id).length - scope.get(a.id).length)
    else if (sort === 'custom') {
      const position = new Map(state.order.map((id, i) => [id, i]))
      groups.sort((a, b) => (position.get(a.id) ?? Infinity) - (position.get(b.id) ?? Infinity))
    } else groups.reverse()
    const at =
      sort === 'custom' && Number.isInteger(state.unassigned_at) ? state.unassigned_at : groups.length
    groups.splice(at, 0, { id: '', name: unassigned })
    ordered = groups.map((g) => g.id)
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
        const context = terms.some((term) => matches([term], g.description) && !matches([term], g.name))
          ? `<span class="clMatch">${hl(excerpt(g.description, terms, 48))}</span>`
          : ''
        return `<section class="clGroup" data-cl-target="${g.id}">
        <div class="clFolder">
          ${!selecting && !query && state.order && groups.length > 1 && (g.id || Number.isInteger(state.unassigned_at)) ? small('grip', 'grip', t('拖动排序，或使用上下方向键', 'Drag to reorder or use arrow keys'), `draggable="true" data-grip="${g.id}" aria-keyshortcuts="ArrowUp ArrowDown"`) : ''}
          ${check}
          <button class="clToggle" data-cl="toggle" data-id="${g.id}" aria-expanded="${open}" aria-controls="${id}" title="${esc([g.name, g.description].filter(Boolean).join(' '))}">
            ${ic('next', 14)}${g.id ? folder(g) : ''}<b>${hl(g.name)}${context}</b><small>${items.length}</small>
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
    if (selecting) renderShelf()
    // Animate in place rather than remounting the whole list during disclosure.
    $('choices')._html = null
  }
  function updateSelection(ids) {
    const remove = ids.every((id) => selected.has(id))
    for (const id of ids) remove ? selected.delete(id) : selected.add(id)
    // Keep focus, the pointer target and the scroll anchor on their original nodes.
    renderShelf()
    const host = $('choices')
    for (const box of host.querySelectorAll('.clCheck')) {
      const { cl, id } = box.dataset
      let checked = String(selected.has(id))
      if (cl === 'checkGroup') {
        const items = scope.get(id)
        const n = items.filter(({ r }) => selected.has(r.id)).length
        checked = n && n !== items.length ? 'mixed' : String(!!n)
      }
      const old = box.getAttribute('aria-checked')
      if (checked === old) continue
      box.setAttribute('aria-checked', checked)
      if ((checked === 'mixed') !== (old === 'mixed'))
        box.innerHTML = ic(checked === 'mixed' ? 'minus' : 'tick', 14)
    }
    host._html = null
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
        if (!selected.size) finishBatch()
        await view().projects.deleted(result)
      }
    } finally {
      deleting = false
      paint()
    }
  }
  function archiveSelected(favorite = false) {
    const archived = currentTab !== 'archive'
    const targets = list().filter(
      (r) =>
        selected.has(r.id) &&
        (favorite ? !r.archived && !r.favorite : !!r.archived !== archived && !(archived && live(r.state))),
    )
    if (!targets.length) return toast(t('请先暂停运行中的项目', 'Pause active projects first'))
    const skipped = selected.size - targets.length
    const action = favorite ? t('收藏', 'Star') : archiveLabel()
    confirmDialog(
      `${action} ${count(targets.length)}`,
      `${projectList(targets.map((r) => r.id))}
      ${skipped ? `<small>${t(`将跳过 ${skipped} 个不可操作的项目`, `Skipping ${skipped} unavailable projects`)}</small>` : ''}`,
      action,
      async (form) => {
        const button = form.querySelector('#clSubmit')
        if (favorite) for (const r of list()) if (r.favorite) selected.delete(r.id)
        const failed = []
        let n = 0
        for (const r of targets) {
          try {
            const result = await post('/api/projects/update', {
              id: r.id,
              changes: favorite ? { favorite: true } : { archived },
            })
            const row = list().find((x) => x.id === r.id)
            if (row) Object.assign(row, result)
            selected.delete(r.id)
          } catch (e) {
            failed.push(e.message)
          }
          button.textContent = `${++n} / ${targets.length}`
        }
        modal.close()
        if (!failed.length) finishBatch()
        toast(
          failed.length
            ? t(`${failed.length} 个项目操作失败 ${failed[0]}`, `${failed.length} failed ${failed[0]}`)
            : t(
                `已${action} ${n} 个项目`,
                `${favorite ? 'Starred' : archived ? 'Archived' : 'Restored'} ${n}`,
              ),
        )
        paint()
        await view().projects.refresh()
      },
    )
  }
  function menu(id) {
    return `<button data-project="collection" data-id="${esc(id)}">${ic('collection', 17)}${moveLabel}</button>`
  }
  function confirmDialog(heading, body, submit, fn, more = '', origin = '') {
    const version = state.version
    modal.innerHTML = `<form>
      <div class="clDialogHead"><h2 id="clTitle">${heading}</h2>${origin ? `<small class="clNotice">${esc(origin)}</small>` : ''}${small('cancel', 'close', t('关闭', 'Close'))}</div>
      <div class="clBody">${body}</div>
      <div class="clError" role="alert"></div>
      <div class="clFoot">${more}<span class="clGrow"></span><button type="button" data-cl="cancel">${t('取消', 'Cancel')}</button>
      <button type="submit" class="primary" id="clSubmit">${submit}</button></div>
      </form>`
    if (!modal.open) modal.showModal()
    const form = modal.querySelector('form')
    form.onsubmit = async (e) => {
      e.preventDefault()
      if (busy || form.querySelector('#clSubmit').disabled) return
      if (version !== state.version)
        return error(new Error(t('项目集已更新，请重新打开', 'Collections changed. Reopen this form.')))
      busy = true
      form.querySelector('#clSubmit').disabled = true
      let failure
      try {
        await fn(form, version)
      } catch (e) {
        failure = e
      } finally {
        busy = false
        if (form.refreshPreview) form.refreshPreview()
        else form.querySelector('#clSubmit').disabled = false
        if (failure) error(failure)
        if (selecting) paint()
      }
    }
    form.querySelector('[autofocus]')?.focus()
    return form
  }
  function changeLabel(action, body) {
    if (action === 'save') return (body.id ? t('已修改', 'Edited') : t('已创建', 'Created')) + ' ' + body.name
    if (action === 'dissolve') return t('已解散', 'Dissolved') + ' ' + name(body.id)
    if (action !== 'move') return ''
    if (!body.moves.length)
      return t(`已创建 ${body.create.length} 个项目集`, `Created ${body.create.length} collections`)
    const destinations = new Set(body.moves.map((r) => r.to))
    const to = body.moves[0].to
    const label = body.create?.find((g) => g.id === to)?.name || name(to)
    const n = count(body.moves.length)
    return destinations.size === 1
      ? t(`已将 ${n} 移至 ${label}`, `Moved ${n} to ${label}`)
      : t(`已整理 ${n}`, `Organized ${n}`)
  }
  async function save(action, body, version = state.version, selectCreated) {
    const label = changeLabel(action, body)
    const next = await call(action, { version, ...body })
    absorb(next)
    finishBatch()
    undoLabel = next.undo === state.undo ? label : ''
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
      ${ids.length ? projectList(ids) : ''}
      <label>${t('名称', 'Name')}<input name="name" required autofocus maxlength="64" autocomplete="off" value="${esc(item?.name || '')}"></label>
      <label>${t('描述', 'Description')}<textarea rows="3" name="description" maxlength="600" placeholder="${t('研究方向、范围或归类依据', 'Research topic, scope or grouping criteria')}">${esc(item?.description || '')}</textarea></label>
      <fieldset><legend>${t('图标', 'Icon')}</legend>${icons.map((icon, i) => `<label title="${glyphs[i]}"><input type="radio" name="icon" value="${icon}" ${icon === (item?.icon || icons[0]) ? 'checked' : ''} aria-label="${glyphs[i]}"><span>${ic(icon, 18)}</span></label>`).join('')}</fieldset>
      <fieldset><legend>${t('颜色', 'Color')}</legend>${palette.map((color, i) => `<label title="${colors[i]}"><input type="radio" name="color" value="${color}" ${color === (item?.color || palette[state.groups.length % palette.length]) ? 'checked' : ''} aria-label="${colors[i]}"><span class="clIcon ${color}"><i></i></span></label>`).join('')}</fieldset>
    `,
      ids.length ? t('创建并移动', 'Create and move') : t('保存', 'Save'),
      (form, version) => {
        const fields = Object.fromEntries(new FormData(form))
        fields.name = cleanName(fields.name)
        if (!validate()) return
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
    const input = form.elements.namedItem('name')
    const existing = new Set(state.groups.filter((g) => g.id !== key).map((g) => nameKey(g.name)))
    function validate() {
      const problem = nameError(input.value, existing)
      input.setAttribute('aria-invalid', String(!!problem))
      form.querySelector('.clError').textContent = problem
      form.querySelector('#clSubmit').disabled = busy || !!problem
      return !problem
    }
    input.oninput = validate
    input.onblur = () => {
      input.value = cleanName(input.value)
      validate()
    }
    if (item) {
      // Open the journals only when collection details are requested.
      call('list', { usage: true })
        .then((data) => {
          if (!form.isConnected || !modal.open || data.version !== state.version) return
          const rows = list().filter((r) => of(r.id) === key)
          if (!rows.length) return
          const total = data.group_usage?.[key]
          const parts = [count(rows.length), rows.some((r) => r.archived) && t('含归档', 'incl. archived')]
          if (!total || total.count !== rows.length) parts.push(t('用量暂不可用', 'Usage unavailable'))
          else if (total.uncertain) parts.push(t('副本用量未分离', 'Shared usage unknown'))
          else
            parts.push(
              total.turns.toLocaleString() + t(' 次请求', total.turns === 1 ? ' request' : ' requests'),
              total.tokens.toLocaleString() + ' tokens',
              total.cents && `API ≈ ¥${(total.cents / 100).toFixed(2)}`,
              total.shared && t('已去重', 'Deduplicated'),
              total.partial && t('部分记录', 'Partial'),
            )
          const note = document.createElement('small')
          note.className = 'clNotice'
          note.innerHTML = metaLine(parts.filter(Boolean))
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
  const newLabel = (name) => {
    const label = cleanName(name) || t('未命名', 'Untitled')
    return t(`新建「${label}」`, `Create “${label}”`)
  }
  function choices(key, create = []) {
    return [
      { name: unassigned, id: '' },
      ...state.groups,
      ...create.map(({ id, name }) => ({ id, name: newLabel(name) })),
    ]
      .map((g) => `<option value="${g.id}" ${g.id === key ? 'selected' : ''}>${esc(g.name)}</option>`)
      .join('')
  }
  function projectList(ids) {
    const suffixes = view().projects?.projectSuffixes(list())
    const rows = new Map(list().map((r) => [r.id, r]))
    const names = ids.map((id) => title(rows.get(id) || { id }) + projectTag(suffixes?.get(id)))
    const items = `<ul class="clArchive">${names.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>`
    return ids.length > 3 ? `<details><summary>${count(ids.length)}</summary>${items}</details>` : items
  }
  function move(ids, current = of(ids[0])) {
    if (!ids.length) return
    if (!state.groups.length) return edit(null, ids)
    const form = confirmDialog(
      moveLabel,
      `${projectList(ids)}<label>${t('项目集', 'Collection')}<select name="dest">${choices(current)}</select></label>`,
      t('移动', 'Move'),
      (form, version) => {
        const to = form.elements.dest.value
        const moves = ids.filter((id) => of(id) !== to).map((id) => ({ id, to }))
        return save('move', { moves }, version)
      },
      small('createAndMove', 'plus', newName),
    )
    form.onchange = () => {
      form.querySelector('#clSubmit').disabled = ids.every((id) => of(id) === form.elements.dest.value)
    }
    form.onchange()
    form.querySelector('[data-cl=createAndMove]').onclick = () => edit(null, ids)
  }
  function localPlan(message = '', ids) {
    const create = [],
      moves = []
    const projects = list().filter((r) => !r.archived)
    const named = state.groups.find((g) => message && lower(message).includes(lower(g.name)))
    const explicit = projects.filter((r) => message && lower(message).includes(lower(title(r))))
    const onlyLoose = /未归类|未分类|unassigned|ungrouped|uncategorized/i.test(message)
    const scope = explicit.length
      ? explicit
      : projects.filter((r) => (!ids || ids.has(r.id)) && (!onlyLoose || !of(r.id)))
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
          icon: icons[0],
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
      moves.push({ id: r.id, title: title(r), to })
    }
    if (!moves.length && !create.length && !projects.length && !state.groups.length)
      for (const [name] of topics.slice(0, 3)) category(name)
    return { version: state.version, create, moves }
  }
  function reviewCounts(moving, adding) {
    return metaLine([
      moving ? t(`移动 ${moving} 项`, `Move ${moving}`) : '',
      adding ? t(`新建 ${adding} 组`, `Create ${adding} ${adding === 1 ? 'group' : 'groups'}`) : '',
    ])
  }
  async function review(plan, message = '', ids) {
    const search = query
    function checkScope() {
      if (!ids) return
      if (
        view().dialog !== 'pick' ||
        currentTab !== 'groups' ||
        query !== search ||
        ids.size !== results.size ||
        [...ids].some((id) => !results.has(id))
      )
        throw new Error(t('项目列表已更改，请重新整理', 'Project list changed. Review again.'))
    }
    await load()
    const local = !plan
    checkScope()
    plan ||= localPlan(message, ids)
    if (plan.version !== state.version)
      throw new Error(t('项目集已更新，请重新整理', 'Collections changed. Ask for a new plan.'))
    const { create, moves } = plan
    const heading = t('核对整理方案', 'Review changes')
    if (!moves.length && !create.length) {
      return confirmDialog(
        heading,
        `<p>${t('没有需要移动的项目。', 'No projects need to move.')}</p>`,
        t('完成', 'Done'),
        () => modal.close(),
      )
    }
    const existing = new Set(state.groups.map((g) => nameKey(g.name)))
    const origin =
      ids && search
        ? t('当前搜索结果', 'Search results')
        : local
          ? t('本地建议', 'Local suggestions')
          : t('助手建议', 'Suggested by Pilot')
    const suffixes = view().projects?.projectSuffixes(list())
    const createRow = (g) => {
      const marker = moves.some((row) => row.to === g.id)
        ? folder(g)
        : `<input type="checkbox" checked data-include="${g.id}" aria-label="${esc(g.name)}">`
      return `<div class="clNew">${marker}
        <input maxlength="64" required data-rename="${g.id}" value="${esc(g.name)}" aria-label="${t('项目集名称', 'Collection name')}">
        ${g.description ? `<small>${esc(g.description)}</small>` : ''}</div>`
    }
    function moveRow(row, i) {
      const from = of(row.id)
      const checked = !local || !from || from === state.examples?.group
      const label = esc(row.title + projectTag(suffixes?.get(row.id)))
      return `<div class="clReview"><label><input type="checkbox" value="${i}" ${checked ? 'checked' : ''}>
      <span>${label}<small>${esc(name(from))}</small><small class="clReason"></small></span></label>
      <select aria-label="${label}" name="dest${i}">${choices(row.to, create)}</select></div>`
    }
    const form = confirmDialog(
      heading,
      `${moves.length ? `<h3>${moveLabel}</h3>${moves.map(moveRow).join('')}` : ''}
      ${create.length ? `<h3 class="clCreate">${t('新建项目集', 'New collections')}</h3>${create.map(createRow).join('')}` : ''}`,
      t('确认整理', 'Apply changes'),
      (_, version) => {
        checkScope()
        const changes = preview()
        if (changes.moves.length || changes.create.length) return save('move', changes, version)
      },
      '<output class="clCounts" aria-live="polite"></output>',
      origin,
    )
    form.refreshPreview = preview
    function preview() {
      const active = [],
        adding = []
      for (const box of form.querySelectorAll('.clReview input')) {
        const { id } = moves[box.value]
        const dest = form.elements['dest' + box.value]
        dest.disabled = !box.checked
        const same = dest.value === of(id)
        const detail = box.parentElement.querySelector('.clReason')
        detail.textContent =
          box.checked && same ? t('无需移动', 'No move needed') : moves[box.value].reason || ''
        if (box.checked && !same) active.push({ id, to: dest.value })
      }
      const targets = new Set(active.map((row) => row.to))
      const names = new Map()
      const duplicates = new Map()
      let problem = ''
      for (const g of create) {
        const input = form.querySelector(`[data-rename="${g.id}"]`)
        const include = input.parentElement.querySelector('[data-include]')
        const used = targets.has(g.id)
        input.parentElement.hidden = !include && !used
        input.disabled = !include?.checked && !used
        const key = nameKey(input.value)
        if (input.disabled) {
          input.removeAttribute('aria-invalid')
          continue
        }
        let error = nameError(input.value, existing)
        if (!error && names.has(key)) {
          duplicates.set(g.id, names.get(key))
          error = t('新建项目集重名', 'Duplicate collection names')
        } else names.set(key, g.id)
        input.setAttribute('aria-invalid', String(!!error))
        problem ||= error
        adding.push({ ...g, name: cleanName(input.value) })
      }
      if (create.length) form.querySelector('.clCreate').hidden = !form.querySelector('.clNew:not([hidden])')
      const summary = form.querySelector('output')
      const counts = reviewCounts(active.length, adding.length)
      if (summary._html !== counts) summary.innerHTML = summary._html = counts
      const warning = form.querySelector('.clError')
      warning.textContent = problem
      if (duplicates.size) {
        const merge = document.createElement('button')
        merge.type = 'button'
        merge.textContent = t('合并同名新组', 'Merge duplicate groups')
        merge.onclick = () => {
          for (const dest of form.querySelectorAll('.clReview select:enabled')) {
            if (!duplicates.has(dest.value)) continue
            dest.value = duplicates.get(dest.value)
            dest.dispatchEvent(new Event('change'))
          }
          for (const box of form.querySelectorAll('[data-include]'))
            if (duplicates.has(box.dataset.include)) box.checked = false
          preview()
        }
        warning.append(merge)
      }
      form.querySelector('#clSubmit').disabled = busy || !!problem || !(active.length || adding.length)
      return { moves: active, create: adding }
    }
    // Renames already refresh on input. Replacing the merge button on blur
    // would swallow the click that moved focus from the name field.
    form.onchange = (event) => {
      if (!event.target.matches('[data-rename]')) preview()
    }
    preview()
    const inputs = [...form.querySelectorAll('[data-rename]')]
    for (const input of inputs) {
      input.onblur = () => {
        input.value = cleanName(input.value)
      }
      input.oninput = () => {
        input.parentElement
          .querySelector('[data-include]')
          ?.setAttribute('aria-label', cleanName(input.value))
        const labels = new Map()
        const keys = inputs.map((el) => nameKey(el.value))
        // Hidden suggestions are still available in the destination menu.
        for (const [i, el] of inputs.entries()) {
          const duplicate = keys.indexOf(keys[i]) !== keys.lastIndexOf(keys[i])
          const original = create[i].name
          const suffix = duplicate ? t(`（原建议「${original}」）`, ` (suggested: ${original})`) : ''
          labels.set(el.dataset.rename, newLabel(el.value) + suffix)
        }
        for (const option of form.querySelectorAll('select option')) {
          const label = labels.get(option.value)
          if (label && option.textContent !== label) option.textContent = label
        }
        preview()
      }
    }
  }
  function proposal(card, id) {
    const { create, moves } = card.params
    return `<div class="clPilotCard">${ic('collection', 18)}
      <span><strong>${reviewName}</strong><small>${reviewCounts(moves.length, create.length)}</small></span>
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
    host.innerHTML = `<div>${folder(group(initial))}<select id="clAssign" aria-label="${t('项目集', 'Collection')}">${choices(initial)}</select>${small('new', 'plus', newName)}</div><small aria-live="polite"></small>`
    host.querySelector('[data-cl=new]').onclick = () =>
      edit(null, [], (id) => {
        choose.innerHTML = choices(id)
        choose.dispatchEvent(new Event('change', { bubbles: true }))
        host.querySelector('.tnChoice')?.focus()
      })
    const choose = $('clAssign'),
      note = host.querySelector('small')
    note.hidden = fixed || !state.groups.length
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
        accept.title = accept.textContent
        accept.onclick = () => {
          choose.value = suggestion.group.id
          choose.dispatchEvent(new Event('change', { bubbles: true }))
        }
        note.append(accept)
      }
    }
    choose.onchange = (e) => {
      if (e.bubbles || e.isTrusted) {
        host.querySelector('.clIcon').outerHTML = folder(group(choose.value))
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
  async function setSort(mode, order, focus) {
    if (busy || deleting) return
    busy = true
    const prior = undoLabel
    if ($('clFooter')) $('clFooter')._html = null
    try {
      const next = await call('sort', {
        version: state.version,
        sort: mode,
        ...(order ? { order: order.filter(Boolean), unassigned_at: order.indexOf('') } : {}),
      })
      absorb(next)
      undoLabel =
        next.undo === state.undo ? (order ? t('已调整项目集顺序', 'Collections reordered') : prior) : ''
    } catch (e) {
      error(e)
      try {
        await load()
      } catch {
        /* retain last known order */
      }
    } finally {
      busy = false
      paint()
      const el = body.querySelector(
        focus != null ? `[data-grip="${CSS.escape(focus)}"]` : '[data-cl-field=sort]',
      )
      ;(el?.matches('select') ? el.previousElementSibling : el)?.focus({ preventScroll: true })
      if (focus != null) el?.scrollIntoView({ block: 'nearest' })
    }
  }
  body.addEventListener('change', (e) => {
    const field = e.target.dataset.clField
    if (!field || !$('clFooter')) return
    if (currentTab === 'groups') return setSort(e.target.value)
    options()[field] = e.target.value
    paint()
    $('projectList').scrollTop = 0
    requestAnimationFrame(() =>
      body
        .querySelector(`[data-cl-field="${field}"]`)
        ?.previousElementSibling?.focus({ preventScroll: true }),
    )
  })
  function shiftGroup(id, to) {
    if (query || selecting || currentTab !== 'groups' || !ordered.includes(id) || busy || deleting) return
    const order = ordered.filter((k) => k !== id)
    order.splice(Math.max(0, Math.min(order.length, to)), 0, id)
    if (order.indexOf(id) !== ordered.indexOf(id)) setSort('custom', order, id)
  }
  function clearGroup() {
    if (dragGroup?.scroll) cancelAnimationFrame(dragGroup.scroll)
    dragGroup = null
    body.querySelectorAll('[data-insert]').forEach((el) => delete el.dataset.insert)
  }
  function insertion(target, y) {
    const row = target?.closest('.clGroup[data-cl-target]')
    const id = row?.dataset.clTarget
    if (!row || id == null || !dragGroup || id === dragGroup.id) return null
    const box = row.getBoundingClientRect()
    const after = y > box.top + box.height / 2
    const i = dragGroup.ids.filter((k) => k !== dragGroup.id).indexOf(id)
    return i < 0 ? null : { row, after, to: i + Number(after) }
  }
  function markInsertion(target, y) {
    const dest = insertion(target, y)
    for (const el of body.querySelectorAll('[data-insert]')) delete el.dataset.insert
    if (dest) dest.row.dataset.insert = dest.after ? 'after' : 'before'
    return dest
  }
  function placeGroup(dest) {
    const drag = dragGroup
    clearGroup()
    if (drag && dest && drag.version === state.version && drag.ids.join() === ordered.join())
      shiftGroup(drag.id, dest.to)
  }
  body.addEventListener('keydown', (e) => {
    const id = e.target.dataset.grip
    if (id == null || !['ArrowUp', 'ArrowDown'].includes(e.key)) return
    e.preventDefault()
    shiftGroup(id, ordered.indexOf(id) + (e.key === 'ArrowUp' ? -1 : 1))
  })
  body.addEventListener('pointerdown', (e) => {
    const id = e.target.closest('[data-grip]')?.dataset.grip
    if (id == null || e.pointerType === 'mouse' || !e.isPrimary) return
    e.preventDefault()
    dragGroup = { id, ids: ordered, version: state.version, pointer: e.pointerId }
    body.setPointerCapture(e.pointerId)
  })
  // Capturing the handle disables native scrolling. Let a finger held by an
  // edge reach a collection that was outside the visible part of the list.
  function touchPosition(x, y) {
    if (dragGroup.scroll) cancelAnimationFrame(dragGroup.scroll)
    const list = $('projectList')
    if (!list || dragGroup.version !== state.version || query || selecting || currentTab !== 'groups')
      return clearGroup()
    const { top, bottom, left, right } = list.getBoundingClientRect()
    const edge = Math.min(40, (bottom - top) / 4)
    let step = 0
    if (x >= left && x <= right && y >= top && y <= bottom) {
      if (y < top + edge) step = -Math.ceil((top + edge - y) / 4)
      else if (y > bottom - edge) step = Math.ceil((y - bottom + edge) / 4)
    }
    const before = list.scrollTop
    if (step) list.scrollTop += step
    markInsertion(document.elementFromPoint(x, y), y)
    if (list.scrollTop !== before) dragGroup.scroll = requestAnimationFrame(() => touchPosition(x, y))
  }
  body.addEventListener('pointermove', (e) => {
    if (dragGroup?.pointer === e.pointerId) touchPosition(e.clientX, e.clientY)
  })
  body.addEventListener('pointercancel', (e) => {
    if (dragGroup?.pointer === e.pointerId) clearGroup()
  })
  body.addEventListener('pointerup', (e) => {
    if (dragGroup?.pointer === e.pointerId)
      placeGroup(insertion(document.elementFromPoint(e.clientX, e.clientY), e.clientY))
  })
  body.addEventListener('lostpointercapture', (e) => {
    if (dragGroup?.pointer === e.pointerId) clearGroup()
  })
  body.addEventListener(
    'click',
    (e) => {
      const b = e.target.closest('button')
      if (!b || !$('clShelf')) return
      if (selecting && b.dataset.select) {
        e.stopImmediatePropagation()
        updateSelection([b.dataset.select])
        return
      }
      const op = b.dataset.cl
      if (!op || busy) return
      if (op === 'check') return updateSelection([b.dataset.id])
      if (op === 'checkGroup') return updateSelection(scope.get(b.dataset.id).map(({ r }) => r.id))
      if (op === 'toggle') return toggle(b)
      if (op === 'favorite') return archiveSelected(true)
      if (op === 'grip') return
      if (op === 'new') return edit()
      if (op === 'edit') return edit(group(b.dataset.id))
      if (op === 'organize') return review(null, '', results).catch(error)
      if (op === 'select') {
        if (selecting) resetSelection()
        else selecting = true
      }
      if (op === 'move') return move([...selected])
      if (op === 'archive') return archiveSelected()
      if (op === 'delete') return deleteSelected().catch(error)
      if (op === 'undo') return save('undo', { undo: state.undo }).catch(error)
      paint()
      body.querySelector(`[data-cl="${op}"]`)?.focus({ preventScroll: true })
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
    const id = e.target.closest('[data-grip]')?.dataset.grip
    if (id != null) {
      dragGroup = { id, ids: ordered, version: state.version }
      e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setData('application/x-tenon-collection', id || 'unassigned')
      return
    }
    const item = e.target.closest('[data-cl-id]')
    if (!item) return
    dragging = item.dataset.clId
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('application/x-tenon-project', dragging)
  })
  body.addEventListener('dragover', (e) => {
    if (dragGroup) {
      if (markInsertion(e.target, e.clientY)) {
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
      }
      return
    }
    if (!dragging) return
    const target = e.target.closest('[data-cl-target]')
    if (!target) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    target.classList.add('clOver')
  })
  body.addEventListener('dragleave', (e) => e.target.closest('[data-cl-target]')?.classList.remove('clOver'))
  body.addEventListener('dragend', () => {
    clearGroup()
    dragging = ''
    for (const b of body.querySelectorAll('.clOver')) b.classList.remove('clOver')
  })
  body.addEventListener('drop', (e) => {
    if (dragGroup) {
      e.preventDefault()
      if (e.dataTransfer.getData('application/x-tenon-collection') === (dragGroup.id || 'unassigned'))
        placeGroup(insertion(e.target, e.clientY))
      else clearGroup()
      return
    }
    const to = e.target.closest('[data-cl-target]')?.dataset.clTarget
    if (!dragging || to == null || e.dataTransfer.getData('application/x-tenon-project') !== dragging) return
    e.preventDefault()
    const ids = (selected.has(dragging) ? [...selected] : [dragging]).filter((id) => of(id) !== to)
    dragging = ''
    if (!ids.length || busy || deleting) return
    if (ids.length > 1) return move(ids, to)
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
    destinations: () => (state.groups.length ? choices('') : ''),
    render,
    check,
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
    glyph: (id) => folder(group(id), 15),
  }
}
