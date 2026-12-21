import { amend } from './amend.js'
import { marker, matches, words } from './search.js'
import { installImporter } from './reference_import.js'
import { mathText } from './math.js'
import { time } from './model.js'

const endpoint = '/api/references'
const sources = {
  user: '手动添加',
  pilot: 'Pilot 对话',
  intake: '项目原稿',
  arxiv: 'arXiv',
  copy: '文献副本',
}
const labels = {
  title: '标题',
  authors: '作者',
  year: '年份',
  arxiv: 'arXiv',
  doi: 'DOI',
  url: '原文链接',
  kind: '类型',
  summary: '摘要',
  bibliography: '参考文献',
  note: '注释',
}
const types = {
  lemma: '引理',
  theorem: '定理',
  definition: '定义',
  corollary: '推论',
  proposition: '命题',
  remark: '注记',
  example: '示例',
  claim: '断言',
  conjecture: '猜想',
}
const states = { pending: '待解析', partial: '部分解析', failed: '解析失败', ready: '已解析', busy: '解析中' }
const status = (d) => d.status || (d.parsed ? 'ready' : 'pending')
const locationKey = (id, pos) => (pos ? [id, pos.digest, pos.line].join(':') : id)
const pdfFile = (f) => f?.fmt === 'pdf' && f.original
function sourceKey(doc, c, selected) {
  const files = doc.files.filter((f) => f.digest === c.digest)
  // Several scanned originals can share a text digest. Never guess which one a citation names.
  if (selected && files.length > 1) return locationKey(doc.id, c) + ':pdf:' + selected.raw
  return locationKey(doc.id, c) + (files.length === 1 && pdfFile(files[0]) ? ':pdf' : '')
}
const format = (f) => (f.fmt === 'tex' ? 'TeX' : f.fmt.toUpperCase())

const download = async (data) => {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
  if (!res.ok) throw new Error((await res.json()).error)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(await res.blob())
  a.download = res.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] || 'source'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
export function installReferences(shared) {
  const { $, ic, esc, set, post, toast, view, refreshSheet, openSheet, projectName } = shared
  const sheet = $('sheetBody')
  const css = document.createElement('link')
  css.rel = 'stylesheet'
  css.href = '/references.css'
  document.head.append(css)
  const modal = document.createElement('dialog')
  modal.className = 'spaceModal'
  modal.id = 'refDialog'
  modal.setAttribute('aria-labelledby', 'refHeading')
  document.body.append(modal)
  const current = () => view().run?.id || '@library'
  const library = () => current() === '@library'
  const api = (action, fields = {}, run = current()) => post(endpoint, { action, run, ...fields })
  const btn = (action, text, icon = '', value = '', cls = 'subtle') =>
    `<button type="button" class="${cls}" data-refs="${action}" value="${esc(value)}">${icon ? ic(icon, 15) : ''}${text}</button>`
  const search = (id, label, q = '') =>
    `<label class="sheetSearch">${ic('search', 16)}<input type="search" id="${id}" value="${esc(q)}" placeholder="${label}…" maxlength="200" aria-label="${label}" autocomplete="off"></label>`
  const blank = (text) => `<div class="noResults" role="status">${ic('book', 23)}${text}</div>`
  const claim = (goal) => {
    const e = view().entities.claim(goal)
    return e.id + ' ' + e.label
  }
  const visit = (key, link = true) => openSheet('references', key, { link })
  // The panel restores its sheet before the asynchronous detail request.
  // Restore the bibliography query and scroll only once its rows are mounted.
  const places = new Map()
  let cache,
    scope,
    route,
    query = '',
    preferred = '',
    renderId = 0
  // Cache citation links separately from filtered shelf results. Never perform
  // a request per claim or replace the open reader on each monitor poll.
  function citations(goal, source = '') {
    const run = current()
    if (cache?.run !== run || cache.until < Date.now()) {
      const incoming = (cache = {
        run,
        until: Date.now() + 15000,
        items: cache?.run === run ? cache.items : [],
      })
      api('list')
        .then(({ items }) => {
          if (cache !== incoming) return
          incoming.items = items
          if (view().dialog === 'node' && run === current()) refreshSheet()
        })
        .catch(() => {})
    }
    const links = cache.items.flatMap((d) =>
      d.citations
        .filter((c) => c.goal === goal)
        .map((c) =>
          btn(
            'open',
            mathText(d.title, esc, true) + ' · 第 ' + c.line + ' 行',
            'book',
            sourceKey(d, c),
            'refLink',
          ),
        ),
    )
    // Old source notes are hints, not citations. Require a document id or
    // a versioned arXiv id and never transfer TeX line numbers onto a PDF.
    if (!links.length && typeof source === 'string')
      for (const part of source.split(/[；;\n]/)) {
        const ids = part.match(/\b(?:[0-9a-f]{20}|\d{4}\.\d{4,5}v\d+)\b/g)
        if (!ids) continue
        const docs = cache.items.filter((d) => ids.includes(d.id) || ids.includes(d.arxiv))
        if (docs.length !== 1) continue
        const doc = docs[0],
          match = part.match(/\b(PDF|TeX)\s*(?:文本)?\s*第?\s*(\d{1,7})\s*[-–—、,，行]/i)
        const files = match ? doc.files.filter((f) => f.fmt === match[1].toLowerCase()) : []
        const pos = files.length === 1 && +match[2] ? { digest: files[0].digest, line: +match[2] } : null
        const label =
          '来源线索 · ' + doc.title + (pos ? ' · ' + format(files[0]) + ' 第 ' + pos.line + ' 行' : '')
        const link = btn(
          'open',
          mathText(label, esc, true),
          'book',
          pos ? sourceKey(doc, pos) : doc.id,
          'refLink',
        )
        if (!links.includes(link)) links.push(link)
      }
    return `<section class="refCites"><h3>${ic('book', 16)}参考资料${btn('choose', '关联资料', 'plus', goal)}</h3>${links.join('')}</section>`
  }
  function mount(key = '') {
    if (scope !== current()) {
      scope = current()
      query = preferred = filter = project = ''
      returnTop = 0
      route = null
      places.clear()
    }
    if ($('refRoot') && route === key) return
    route = key
    set('sheetBody', `<div id="refRoot" data-render="${++renderId}"></div>`)
    const root = $('refRoot')
    if (!key) {
      places.clear()
      return shelf(root)
    }
    const [id, digest, line, mode, raw] = key.split(':')
    root.innerHTML = blank('正在读取资料…')
    const run = current()
    api('detail', { id })
      .then(async (doc) => {
        if (!root.isConnected || route !== key) return
        const file = doc.files.find((f) => f.digest === digest && (!raw || raw === f.raw))
        if (digest && !file) throw Error('原文版本不可用')
        if (
          mode === 'pdf' &&
          pdfFile(file) &&
          (raw || doc.files.filter((f) => f.digest === digest).length === 1)
        ) {
          const { readPDF } = await import('./pdf_reader.js')
          if (!root.isConnected || route !== key || run !== current()) return
          const params = { id, digest, raw: file.raw }
          return readPDF(root, {
            doc,
            file,
            run,
            line: Number(line) || 0,
            ic,
            esc,
            toast,
            read: (args) => api('read', { ...params, ...args, pdf: true }, run),
            download: () => download({ action: 'original', ...params, run }),
            openText: (n) => visit(locationKey(id, { digest, line: n })),
          })
        }
        reader(root, doc, digest, Number(line) || 1, places.get(key))
        places.delete(key)
      })
      .catch((e) => {
        if (root.isConnected && route === key)
          root.innerHTML = btn('all', '全部资料', 'prev') + blank(esc(e.message))
      })
  }
  function reload(key = route) {
    cache = null
    route = null
    if (view().dialog === 'references') visit(key, false)
  }

  const add = installImporter({
    ...shared,
    current,
    modal,
    api,
    btn,
    blank,
    dialog,
    showAdded,
    reload,
    parse,
  })
  const processing = new Set()
  let filter = '',
    project = '',
    returnTop = 0
  const progress = (d) => (processing.has(current() + ':' + d.id) || d.resolving ? 'busy' : status(d))
  const icon = (op, glyph, text, value = '') =>
    `<button type="button" class="icon" data-refs="${op}" value="${esc(value)}" title="${esc(text)}" aria-label="${esc(text)}">${ic(glyph, 17)}</button>`
  function stateTag(d) {
    const state = progress(d)
    const label = d.resolving ? '匹配文献中' : state === 'busy' || state === 'failed' ? states[state] : ''
    return `<span class="refState" role="status"${label ? ' data-state="' + state + '"' : ''}>${label}</span>`
  }
  function watch(root, refresh) {
    const run = current()
    clearTimeout(root.refTimer)
    root.refTimer = setTimeout(() => {
      if (root.isConnected && view().dialog === 'references' && current() === run) {
        if (document.hidden) watch(root, refresh)
        else refresh()
      }
    }, 4000)
  }
  const menu = document.createElement('div')
  menu.id = 'refMenu'
  menu.setAttribute('popover', 'auto')
  document.body.append(menu)
  function options(b, d) {
    if (menu.matches(':popover-open')) return menu.hidePopover()
    const removable = library()
      ? d.projects?.length === 0
      : !d.pinned && d.source !== 'intake' && !d.citations.length
    menu.innerHTML =
      (library() ? btn('assign', '项目归属', 'goal') : '') +
      btn('auto', status(d) === 'failed' ? '重新解析' : '自动解析', 'regenerate') +
      btn('deep', 'Pilot 深度解析', 'chat') +
      btn('edit', '编辑信息', 'pencil') +
      btn('file', '补充原件', 'attach') +
      (removable ? btn('remove', '移除资料', 'minus') : '')
    const run = current()
    if (progress(d) === 'busy')
      menu.querySelectorAll('[data-refs="auto"],[data-refs="deep"]').forEach((el) => (el.disabled = true))
    menu.onclick = (e) => {
      const op = e.target.closest('button')?.dataset.refs
      if (!op) return
      menu.hidePopover()
      if (!b.isConnected || current() !== run || view().through != null) return
      if (op === 'assign') manage(d)
      if (op === 'auto' || op === 'deep') parse([d.id], op === 'deep')
      if (op === 'edit') edit(d)
      if (op === 'file') add('', d)
      if (op === 'remove')
        dialog(
          '移除资料',
          `<strong>${mathText(d.title)}</strong>`,
          '确认移除',
          async () => {
            await api('remove', { id: d.id })
            return () => {
              reload('')
              toast('已移除资料')
            }
          },
          'compact',
        )
    }
    menu.showPopover()
    const rect = b.getBoundingClientRect()
    menu.style.left = Math.max(8, Math.min(innerWidth - 8, rect.right) - menu.offsetWidth) + 'px'
    menu.style.top =
      Math.max(
        8,
        rect.bottom + menu.offsetHeight + 12 > innerHeight
          ? rect.top - menu.offsetHeight - 4
          : rect.bottom + 4,
      ) + 'px'
    menu.querySelector('button:enabled').focus({ preventScroll: true })
    menu.ontoggle = () => {
      if (!menu.matches(':popover-open') && document.activeElement === document.body)
        b.focus({ preventScroll: true })
    }
  }
  sheet.addEventListener('scroll', () => menu.hidePopover())
  window.addEventListener('resize', () => menu.hidePopover())
  function parse(ids, deep = false, confirmed = false) {
    const run = current()
    ids = ids.filter((id) => !processing.has(run + ':' + id))
    if (!ids.length) return toast('资料正在解析')
    const execute = async () => {
      ids.forEach((id) => processing.add(run + ':' + id))
      const active = () => (current() === run && view().dialog === 'references' ? $('refRoot') : null)
      active()?.status?.()
      let failed = 0,
        reason = ''
      for (const id of ids) {
        let result
        try {
          result = await api(deep ? 'deep' : 'parse', { id }, run)
          if (result.status === 'failed') {
            failed++
            reason = result.parsed ? '解析失败' : '未提取到正文'
          }
        } catch (e) {
          failed++
          reason = e.message
        } finally {
          processing.delete(run + ':' + id)
        }
        active()?.status?.(id, result)
      }
      if (current() === run) {
        cache = null
        active()?.refresh?.()
        toast(
          failed
            ? ids.length === 1
              ? reason
              : `${failed} 项失败 · ${reason}`
            : `已处理 ${ids.length} 项资料`,
        )
      }
    }
    if (!deep || confirmed) return execute()
    dialog(
      'Pilot 深度解析',
      `<p>Pilot 将读取所选的 ${ids.length} 项资料，计入模型用量。</p>`,
      '开始解析',
      () => execute,
      'compact',
    )
  }
  const projectLabel = (id) => {
    const row = view().index.find((p) => p.id === id)
    return row ? projectName(row) : id
  }
  function affiliation(d) {
    const first = d.projects.find((p) => p.run === project) || d.projects[0]
    const name = first ? projectLabel(first.run) : '无归属'
    return `<button class="refMembership" data-refs="assign" value="${esc(d.id)}" title="项目归属">
      ${ic('goal', 14)}<span class="refCut">${esc(name)}</span>${d.projects.length > 1 ? '+' + (d.projects.length - 1) : ''}${ic('next', 13)}</button>`
  }
  async function manage(doc) {
    if (!doc.projects) {
      try {
        const { items } = await api('list')
        if (!library() || view().dialog !== 'references' || !route?.startsWith(doc.id)) return
        doc = items.find((d) => d.id === doc.id || d.projects.some((p) => p.run + '~' + p.id === doc.id))
        if (!doc) return toast('文献已更新，请重新打开')
      } catch (e) {
        return toast(e.message)
      }
    }
    const attached = new Map(doc.projects.map((p) => [p.run, p]))
    const next = new Set(attached.keys())
    const records = new Map(view().index.map((r) => [r.id, r]))
    const projects = [...new Set([...next, ...records.keys()])]
    let id = doc.id
    const reloadMembership = () => {
      const previous = route?.split(':') || []
      reload(route ? [id, ...previous.slice(1)].join(':') : '')
    }
    dialog(
      '项目归属',
      `<strong class="refCut">${mathText(doc.title, esc, true)}</strong>
      ${search('refProjectQuery', '搜索项目')}<div id="refAssignments"></div>`,
      '保存',
      async () => {
        const edition = doc.edition
        // Add first. A failed destination never drops the previous attachment.
        let updated = 0
        try {
          for (const project of next)
            if (!attached.has(project)) {
              const saved = await api('copy', { id, edition, from: '@library' }, project)
              attached.set(project, { run: project, id: saved.id })
              updated++
            }
          for (const [project, p] of attached)
            if (!next.has(project)) {
              id = (await api('detach', { id, edition, project, local: p.id }, '@library')).id
              attached.delete(project)
              updated++
            }
        } catch (e) {
          if (updated && library()) reloadMembership()
          throw new Error((updated ? '已更新 ' + updated + ' 项。' : '') + e.message)
        }
        return () => {
          reloadMembership()
          toast('已更新项目归属')
        }
      },
    )
    const list = $('refAssignments'),
      input = $('refProjectQuery'),
      save = $('refForm').querySelector('.primary')
    const update = () => {
      save.disabled = next.size === attached.size && [...next].every((k) => attached.has(k))
    }
    function render() {
      const q = words(input.value),
        hl = marker(input.value, esc)
      list.innerHTML =
        projects
          .map((run) => {
            const record = records.get(run),
              name = record ? projectName(record) : run,
              lock = attached.get(run)?.locked
            if (!matches(q, name, run)) return ''
            return `<label><input type="checkbox" value="${esc(run)}" ${next.has(run) ? 'checked' : ''} ${lock ? 'disabled' : ''}>
          <span title="${esc(run)}">${hl(name)}<small>${esc(time(record?.created, true))}${record?.archived ? ' · 已归档' : ''}</small></span>${lock ? '<small>' + esc(lock) + '</small>' : ''}</label>`
          })
          .join('') || blank(projects.length ? '未找到项目' : '暂无项目')
      update()
    }
    list.onchange = ({ target }) => {
      if (target.checked) next.add(target.value)
      else next.delete(target.value)
      update()
    }
    input.oninput = render
    render()
  }
  function card(d, hl) {
    const counts = [...new Set(d.files.map(format))]
    if (!counts.length) counts.push('仅题录')
    if (d.mathCount) counts.push(d.mathCount + ' 项数学索引')
    if (d.refCount) counts.push(d.refCount + ' 条文献')
    if (d.citations.length) counts.push(d.citations.length + ' 处引用')
    const by = [d.authors.join(', '), d.year, d.projects && d.arxiv].filter(Boolean).join(' · ')
    return `<article class="refCard" data-id="${esc(d.id)}">
      <button type="button" class="refOpen" data-refs="open" value="${esc(locationKey(d.id, d.hit))}">
        <span class="refDoc">${ic(d.kind === '书籍' ? 'book' : 'file', 17)}</span>
        <span><strong>${mathText(d.title, hl, true)}</strong>
        ${by ? `<small class="refCut">${hl(by)}</small>` : ''}
        <small>${hl(counts.join(' · '))} ${stateTag(d)}</small>
        ${d.hit ? `<span class="refHit">第 ${d.hit.line} 行　${hl(d.hit.snippet)}</span>` : ''}</span>
      </button>${icon('more', 'more', '更多操作', d.id)}${d.projects ? affiliation(d) : ''}</article>`
  }
  function shelf(root) {
    const selected = new Set()
    let selecting = false,
      last = '',
      timer,
      seq = 0,
      docs = [],
      items = []
    const all = library()
    const projects = all
      ? `<select aria-label="筛选项目归属" id="refProject"><option value="">全部项目</option><option value="-" ${project === '-' ? 'selected' : ''}>无归属</option>${view()
          .index.map(
            (r) =>
              `<option value="${esc(r.id)}" ${project === r.id ? 'selected' : ''}>${esc(projectName(r))}</option>`,
          )
          .join('')}</select>`
      : ''
    root.innerHTML = `<div class="shelfControls">
      <div class="refBar">${search('refQuery', all ? '搜索标题、作者或编号' : '搜索标题、作者或正文', query)}${btn('add', '添加', 'plus', '', 'secondary')}</div>
      <div class="refTools">
        ${projects}<select aria-label="筛选解析状态" id="refFilter"><option value="">全部状态</option>${Object.entries(
          states,
        )
          .map(([k, v]) => `<option value="${k}" ${filter === k ? 'selected' : ''}>${v}</option>`)
          .join('')}</select>
        <small id="refCount" role="status"></small>${btn('select', '选择')}
      </div>
      <div id="refBatch" class="refTools" hidden></div>
      ${preferred ? `<div class="refTarget">关联到 ${esc(claim(preferred))} ${btn('clear', '取消')}</div>` : ''}</div>
      <div id="refList">${blank('正在读取资料…')}</div>`
    const list = $('refList'),
      batch = $('refBatch')
    function updateSelection() {
      root.toggleAttribute('data-selecting', selecting)
      batch.hidden = !selecting
      batch.previousElementSibling.hidden = selecting
      if (selecting) {
        const checked = items.length && items.every((d) => selected.has(d.id))
        batch.innerHTML = `${btn('toggle', checked ? '取消全选' : query || filter || project ? '选当前' : '全选')}${query || filter || project ? btn('entire', '全库') : ''}
          <small>已选 ${selected.size}</small>${icon('auto', 'regenerate', '自动解析')}${icon('deep', 'chat', 'Pilot 深度解析')}${icon('end', 'close', '取消选择')}`
        batch
          .querySelectorAll('[data-refs=auto],[data-refs=deep]')
          .forEach((b) => (b.disabled = !selected.size))
      }
      for (const [i, row] of Array.from(list.querySelectorAll('.refCard')).entries()) {
        const b = row.querySelector('.refOpen'),
          active = selected.has(items[i].id)
        row.toggleAttribute('data-checked', active)
        if (all) row.querySelector('.refMembership').disabled = selecting
        if (selecting) b.setAttribute('aria-pressed', active)
        else b.removeAttribute('aria-pressed')
      }
    }
    function draw() {
      const q = words(query)
      items = docs.filter(
        (d) =>
          (!filter || progress(d) === filter) &&
          (!all ||
            ((!project ||
              (project === '-' ? !d.projects.length : d.projects.some((p) => p.run === project))) &&
              matches(q, d.title, d.authors, d.year, d.arxiv, d.doi, ...d.files.map((f) => f.name)))),
      )
      const hl = marker(query.trim(), esc)
      $('refCount').textContent = items.length + ' 项'
      list.innerHTML =
        items.map((d) => card(d, hl)).join('') ||
        blank(query || filter || project ? '没有匹配的资料' : '暂无参考资料')
      updateSelection()
    }
    async function refresh(restore = false) {
      const n = ++seq
      try {
        const { items: fresh, skipped } = await (all ? api('list') : api('search', { query: query.trim() }))
        if (n !== seq || !list.isConnected) return
        if (
          restore === 'progress' &&
          fresh.length === docs.length &&
          fresh.every((d, i) => d.id === docs[i].id) &&
          !filter
        ) {
          fresh.forEach((d, i) => Object.assign(docs[i], d))
          list.querySelectorAll('.refState').forEach((el, i) => (el.outerHTML = stateTag(items[i])))
        } else {
          docs = fresh
          draw()
        }
        list.querySelector('[data-refs=all]')?.remove()
        if (skipped) list.insertAdjacentHTML('afterbegin', btn('all', '部分项目读取失败，重试', 'rewind'))
        if (docs.some((d) => d.resolving)) watch(root, () => refresh('progress'))
        if (restore === true) sheet.scrollTop = returnTop
      } catch (e) {
        if (n === seq) list.innerHTML = blank(esc(e.message)) + btn('all', '重新读取', 'rewind')
      }
    }
    $('refQuery').oninput = (e) => {
      query = e.target.value
      sheet.scrollTop = returnTop = 0
      if (all) return draw()
      clearTimeout(timer)
      ++seq
      if (!e.isComposing)
        timer = setTimeout(() => {
          if (list.isConnected) refresh()
        }, 180)
    }
    if (all)
      $('refProject').onchange = (e) => {
        project = e.target.value
        sheet.scrollTop = returnTop = 0
        draw()
      }
    $('refFilter').onchange = (e) => {
      filter = e.target.value
      sheet.scrollTop = returnTop = 0
      draw()
    }
    root.onclick = async (e) => {
      const b = e.target.closest('button[data-refs]')
      if (!b) return
      const op = b.dataset.refs
      if (op === 'open') {
        if (!selecting) {
          returnTop = sheet.scrollTop
          return
        }
        e.stopPropagation()
        const id = b.closest('[data-id]').dataset.id
        const i = items.findIndex((d) => d.id === id),
          j = e.shiftKey ? items.findIndex((d) => d.id === last) : -1
        const range = j < 0 ? [items[i]] : items.slice(Math.min(i, j), Math.max(i, j) + 1)
        const active = !selected.has(id)
        range.forEach((d) => (active ? selected.add(d.id) : selected.delete(d.id)))
        last = id
      } else if (op === 'select') selecting = true
      else if (op === 'end') {
        selecting = false
        last = ''
        selected.clear()
      } else if (op === 'toggle') {
        const checked = items.every((d) => selected.has(d.id))
        items.forEach((d) => (checked ? selected.delete(d.id) : selected.add(d.id)))
      } else if (op === 'assign') return manage(items.find((d) => d.id === b.value))
      else if (op === 'more')
        return options(
          b,
          items.find((d) => d.id === b.value),
        )
      else if (op === 'auto' || op === 'deep') return parse([...selected], op === 'deep')
      else if (op === 'entire') {
        try {
          const result = await api('list')
          if (!b.isConnected) return
          result.items.forEach((d) => selected.add(d.id))
        } catch (e) {
          toast(e.message)
        }
      } else return
      updateSelection()
      if (!b.isConnected)
        (selecting ? batch.querySelector('button') : root.querySelector('[data-refs=select]')).focus({
          preventScroll: true,
        })
    }
    root.status = (id, result) => {
      if (result && result.status !== 'failed') selected.delete(id)
      const rows = list.querySelectorAll('.refCard')
      for (const [i, d] of items.entries())
        if (!id || d.id === id) {
          const tag = rows[i]?.querySelector('.refState')
          if (tag) tag.outerHTML = stateTag(result || d)
        }
    }
    root.refresh = () => refresh()
    refresh(true)
  }
  function dialog(title, body, action, submit, size = 'normal') {
    const run = current()
    modal.dataset.size = size
    modal.innerHTML = `<div class="spaceHead"><h2 id="refHeading">${ic('book', 18)}${title}</h2>
      <button type="button" class="icon" aria-label="关闭">${ic('close')}</button></div>
      <form id="refForm"><div class="spaceBody">${body}</div>
      <div class="spaceFoot"><div class="spaceError" role="alert"></div>${action ? `<button class="primary">${action}</button>` : ''}</div></form>`
    const form = $('refForm'),
      error = form.querySelector('.spaceError')
    modal.querySelector('.icon').onclick = () => modal.close()
    form.onsubmit = (e) => {
      e.preventDefault()
      if (submit) perform(() => submit(new FormData(form), run))
    }
    async function perform(work) {
      if (form.inert) return
      error.textContent = ''
      form.inert = true
      const primary = form.querySelector('.primary')
      if (primary) primary.textContent = '正在处理…'
      try {
        if (current() !== run || view().through != null) throw new Error('请返回原项目重试')
        const done = await work(run)
        cache = null
        if (!modal.open || !form.isConnected || run !== current()) return
        modal.close()
        done?.()
      } catch (e) {
        error.textContent = e.message
      } finally {
        form.inert = false
        if (primary) primary.textContent = action
      }
    }
    if (!modal.open) modal.showModal()
    return perform
  }
  function showAdded(doc) {
    cache = null
    query = filter = project = ''
    returnTop = 0
    if (view().dialog === 'references') reload(doc.id)
    else visit(doc.id)
    toast(library() ? '已加入文献库' : '已加入参考资料')
  }
  async function attach(thread, at, name) {
    const run = current()
    try {
      const doc = await api('attach', { thread, at, name })
      if (current() === run && view().through == null) showAdded(doc)
    } catch (e) {
      toast(e.message)
    }
  }
  function edit(doc) {
    const base = { ...doc, text: '', authors: doc.authors.join(', ') }
    dialog(
      '编辑资料',
      `<label>标题<input name="title" required maxlength="350" value="${esc(base.title)}"></label>
      <label>作者（逗号分隔）<input name="authors" value="${esc(base.authors)}"></label>
      ${['year', 'arxiv', 'doi', 'url'].map((k) => `<label>${labels[k]}<input name="${k}" value="${esc(base[k])}"></label>`).join('')}
      <div class="refTabs">${['论文', '书籍', '笔记', '其他'].map((kind) => `<label><input type="radio" name="kind" value="${kind}" ${kind === doc.kind ? 'checked' : ''}>${kind}</label>`).join('')}</div>
      ${['summary', 'bibliography', 'note', 'text'].map((k) => `<label>${labels[k] || '补充正文（保留原件）'}<textarea name="${k}" rows="3">${esc(base[k])}</textarea></label>`).join('')}`,
      '保存',
      async (data) => {
        const fields = Object.fromEntries(
          [...data].filter(([k, v]) => v.trim() && v !== String(base[k] ?? '')),
        )
        if (!Object.keys(fields).length) throw new Error('请填写要补充的内容')
        const { id } = await api('annotate', { id: doc.id, fields })
        return () => {
          reload(id)
          toast('资料已更新')
        }
      },
    )
  }
  function cite(doc, file, line, limit) {
    const nodes = [...view().f.nodes.values()].filter((n) => !n.group && !n.archived)
    const perform = dialog(
      '关联命题',
      `<label>引用行号<input name="line" type="number" min="1" max="${limit}" required value="${line}"></label>
      ${search('refClaims', '搜索命题或编号')}<div id="refChoices"></div>`,
    )
    const choices = $('refChoices')
    const draw = () => {
      const q = $('refClaims').value,
        hl = marker(q, esc)
      const rows = nodes.filter((n) => matches(words(q), claim(n.key), n.statement, n.key))
      rows.sort((a, b) => Number(b.key === preferred) - Number(a.key === preferred))
      choices.innerHTML =
        rows
          .map((n) =>
            btn('cite', hl(claim(n.key)), n.key === preferred ? 'tick' : 'target', n.key, 'refOption'),
          )
          .join('') || blank('没有可关联的命题')
    }
    draw()
    $('refClaims').oninput = draw
    choices.onclick = (e) => {
      const b = e.target.closest('button')
      if (!b || !$('refForm').reportValidity()) return
      const line = Number($('refForm').elements.line.value)
      perform(async () => {
        await api('cite', { id: doc.id, digest: file.digest, line, goal: b.value })
        return () => {
          preferred = ''
          reload(locationKey(doc.id, { digest: file.digest, line }))
          toast('已关联命题')
        }
      })
    }
  }

  function reader(root, doc, digest, line, place) {
    const { id, files } = doc,
      all = library()
    const file = files.find((f) => f.digest === digest) || files.find((f) => f.size) || files[0]
    digest = file?.digest
    const { sections = [], refs = [], math = [], bibliography, symbols = {} } = doc.index?.[digest] || {}
    const notation = (s) => s.replace(/\\[A-Za-z]+/g, (cmd) => symbols[cmd] || cmd)
    const extra = (doc.bibliography || '')
      .split('\n')
      .filter(Boolean)
      .map((text) => ({ text }))
    let bib = (bibliography || refs.map(([line, text]) => ({ line, text }))).concat(extra)
    const byline = [doc.authors.join(', '), doc.year].filter(Boolean).join(' · ')
    const citations = doc.citations
      .map(
        (c, i) => `<div class="refRow">
      <button class="refLink" data-node="${esc(c.goal)}">${ic('target', 15)}${esc(claim(c.goal))}</button>
      ${btn('open', '第 ' + c.line + ' 行', '', sourceKey(doc, c))}${btn('unlink', '解除', '', i)}</div>`,
      )
      .join('')
    const pages = { text: '原文', math: '数学索引', bibliography: '参考文献', meta: '基本信息' }
    root.innerHTML = `<div class="refBar">${btn('all', '全部资料', 'prev')}${stateTag(doc)}${icon('more', 'more', '更多操作', id)}</div>
      <div class="refTitle">${mathText(notation(doc.title))}</div><small>${esc(byline)}</small>
      <div class="refRow refFormats">${files.map((f, i) => `<button class="subtle" data-refs="file" value="${i}" aria-pressed="${f === file}" title="${esc(f.name)}">${esc(format(f))}${f.pages ? ' · ' + f.pages + ' 页' : ''}</button>`).join('')}
        ${file ? btn('download', '下载原件', 'download') : btn('upload', '补充原件', 'attach')}</div>
      ${all ? btn('assign', '项目归属', 'goal') : citations}
      <div class="refAnchor"></div><div class="shelfControls refNav">
        <div class="refTabs">${Object.entries(pages)
          .map(([k, v]) => btn('page', v, '', k, 'refTab'))
          .join('')}</div>
        ${search('refFind', '在正文中查找')}
      </div>
      <div data-doc="text"><div class="refRow" id="refLocation"></div><div id="refText" data-paper="${esc(locationKey(id, { digest, line: 1 }))}"></div></div>
      <div data-doc="math"></div><div data-doc="bibliography"></div><div data-doc="meta"></div>`
    const text = $('refText'),
      location = $('refLocation'),
      input = $('refFind'),
      nav = root.querySelector('.refNav')
    const offset = () =>
      nav.previousElementSibling.getBoundingClientRect().top - sheet.getBoundingClientRect().top
    const jump = () => (sheet.scrollTop += offset())
    const link = (url, label) => {
      if (!/^https?:\/\/[^\s]+$/i.test(url || '')) return ''
      return `<a href="${esc(url)}" rel="noopener noreferrer" target="_blank">${esc(label)} ${ic('external', 13)}</a>`
    }
    const links = (x) =>
      [
        x.arxiv && link('https://arxiv.org/abs/' + x.arxiv, 'arXiv ' + x.arxiv),
        x.doi && link('https://doi.org/' + x.doi, 'DOI'),
        !x.arxiv && link(x.url, '原文'),
      ]
        .filter(Boolean)
        .join('')
    const origin = (x) =>
      x.actor === 'Pilot' ? '<small class="refPilot" title="Pilot 补充，点击核对原文">Pilot 补充</small>' : ''
    function metadata() {
      const info = [doc.kind, sources[doc.source], file?.name].filter(Boolean).join(' · ')
      const linked =
        doc.index?.[digest]?.linkedCount ?? bib.filter((e) => e.doc || e.url || e.arxiv || e.doi).length
      const source = !file
        ? '仅题录'
        : file.size
          ? [file.pages && file.pages + ' 页', file.size.toLocaleString() + ' 字符']
              .filter(Boolean)
              .join(' · ')
          : '未提取到正文'
      const note = {
        pending: '待解析',
        failed: doc.status === 'failed' ? '' : '解析失败',
        partial: '索引已截断',
      }[file?.status]
      const metric = (
        key,
        value,
        description = '',
      ) => `<button class="refMetric" data-refs="page" value="${key}" title="${description || pages[key]}">
        <span>${pages[key]}</span><span>${value}</span>${ic('next', 14)}</button>`
      return `<div class="refRow"><small>${esc(info)}</small>${btn('edit', '编辑信息', 'pencil')}</div>
        <div class="refLinks">${links(doc)}</div>
        <div class="refMetrics">
          ${metric('text', source)}
          ${metric('math', math.length ? math.length + ' 项' : '—')}
          ${metric('bibliography', bib.length ? '已匹配 ' + linked + ' / ' + bib.length : '—', '本库题录或原文链接匹配数 / 参考文献条目数')}
        </div>
        ${note ? `<small data-state="${file.status}">${note}</small>` : ''}
        <div class="refRow">${btn('auto', file?.status === 'failed' ? '重新解析' : '自动解析', 'regenerate')}${btn('deep', 'Pilot 深度解析', 'chat')}</div>
        ${doc.summary ? `<h3>摘要</h3><p>${mathText(doc.summary)}</p>` : ''}
        ${doc.annotations.length ? `<h3>补充记录</h3>${doc.annotations.map((a) => `<p><small>${a.actor === 'user' ? '我' : esc(a.actor)} · ${esc(labels[a.field] || a.field)}</small><br>${mathText(typeof a.value === 'object' ? JSON.stringify(a.value) : a.value)}</p>`).join('')}` : ''}`
    }
    function indexRows(q) {
      const tokens = words(q),
        hl = marker(q, esc)
      const rows = math
        .map((m) => {
          const name = [types[m.kind] || m.kind, m.number].filter(Boolean).join(' ')
          if (!matches(tokens, name, m.kind, m.title, m.label)) return ''
          const rest = [
            m.title && mathText(notation(m.title), hl, true),
            m.label && `<small>${hl(m.label)}</small>`,
            origin(m),
          ].filter(Boolean)
          if (!rest.length) rest.push(`<small>第 ${esc(m.line)} 行</small>`)
          return `<div class="refMath">${btn('line', `<span>${hl(name)}</span><span>${rest.join(' ')}</span>`, '', m.line, 'refEntry')}
          ${m.proof ? btn('line', '证明', '', m.proof) : ''}</div>`
        })
        .join('')
      const headings = sections
        .filter(([, s]) => matches(tokens, s))
        .map(([n, s]) => btn('line', `<small>${esc(n)}</small><span>${hl(s)}</span>`, '', n, 'refEntry'))
        .join('')
      return (
        rows + (headings ? `<details><summary>目录与标签</summary>${headings}</details>` : '') ||
        blank(q ? '没有匹配的索引' : '暂无数学索引')
      )
    }
    function bibRows(q) {
      const tokens = words(q),
        hl = marker(q, esc)
      return (
        bib
          .map((x, i) => {
            if (!matches(tokens, x.key, x.text, x.title, x.arxiv, x.doi)) return ''
            const citation = mathText(
              notation(x.text || x.title || '')
                .replace(/^\\bibitem(?:\[[^\]]*\])?\{([^{}]+)\}\s*/, '[$1] ')
                .replace(/\\emph\{([^{}]*)\}|\{\\tt\s+([^{}]*)\}/g, '$1$2')
                .replace(/\x60\x60/g, '“')
                .replace(/''/g, '”'),
              hl,
              true,
            )
            return `<div class="refBib">${x.line ? btn('line', citation, '', x.line, 'refOption') : citation}
          <div class="refLinks">${origin(x)}${links(x)}
          ${x.doc ? btn('open', x.metadataOnly ? '仅题录' : '已收录', 'book', x.doc) : btn('resolve', '添加', 'plus', i)}</div></div>`
          })
          .join('') || blank(q ? '没有匹配的文献' : '暂无参考文献')
      )
    }
    let page,
      seq = 0,
      timer,
      limit = 1,
      start = line,
      prev = [],
      next
    async function read(args) {
      const ticket = ++seq
      clearTimeout(timer)
      if (!file?.size) {
        input.disabled = true
        text.innerHTML = blank('暂无可检索的正文') + btn('edit', '补充正文', 'pencil')
        return
      }
      try {
        const result = await api('read', { id, digest, ...args })
        if (!root.isConnected || ticket !== seq) return
        limit = result.lines
        const rows = result.excerpt || result.matches.map((m) => [m.line, m.text])
        const phrase = args.query || '',
          hl = marker(phrase || query, esc)
        const first = rows[0]?.[0],
          last = rows.at(-1)?.[0]
        if (first) start = first
        next = result.next_cursor
          ? { ...args, cursor: result.next_cursor }
          : !phrase && last < limit
            ? { start: last + 1 }
            : null
        location.innerHTML = `<small>${first ? first + '–' + last + ' / ' + limit + ' 行' : '未找到匹配内容'}</small>${first && !all ? btn('cite', '关联命题', 'link', start) : ''}`
        const paging = `<div class="refRow">${prev.length || (!phrase && first > 1) ? btn('prev', '上一页', 'prev') : ''}${next ? btn('next', '下一页', 'next') : ''}</div>`
        text.innerHTML =
          rows
            .map(([n, s]) =>
              phrase
                ? btn('line', `<small>${n}</small><span>${hl(s)}</span>`, '', n, 'refEntry')
                : `<div class="refLine">${all ? `<small>${n}</small>` : `<button data-refs="cite" value="${n}" title="引用第 ${n} 行">${n}</button>`}<span>${hl(s)}</span></div>`,
            )
            .join('') + paging
        text.onclick = (e) => {
          const op = e.target.closest('button')?.dataset.refs
          if (op === 'next') {
            prev.push(args)
            read(next)
            jump()
          }
          if (op === 'prev') {
            read(prev.pop() || { start: Math.max(1, first - 120) })
            jump()
          }
        }
      } catch (e) {
        if (ticket === seq) text.innerHTML = blank(esc(e.message))
      }
    }
    function render(q = '') {
      if (page === 'text') {
        prev = []
        read(q ? { query: q } : { start })
        return
      }
      root.querySelector(`[data-doc="${page}"]`).innerHTML =
        page === 'math' ? indexRows(q) : page === 'bibliography' ? bibRows(q) : metadata()
    }
    function change(k, q = '') {
      const sticky = page && offset() < 0
      page = k
      input.value = q
      input.disabled = false
      clearTimeout(timer)
      ++seq
      input.placeholder = '搜索' + pages[k] + '…'
      input.setAttribute('aria-label', '搜索' + pages[k])
      input.parentElement.hidden = k === 'meta'
      nav.querySelectorAll('button').forEach((el) => el.setAttribute('aria-pressed', el.value === page))
      root.querySelectorAll('[data-doc]').forEach((el) => (el.hidden = el.dataset.doc !== page))
      render(q)
      if (sticky) jump()
    }
    input.oninput = (e) => {
      clearTimeout(timer)
      ++seq
      if (!e.isComposing)
        timer = setTimeout(() => {
          if (root.isConnected) render(input.value.trim())
        }, 180)
    }
    root.onclick = async (e) => {
      const b = e.target.closest('button[data-refs]')
      if (!b) return
      const op = b.dataset.refs,
        k = b.value
      try {
        if (op === 'open' && page === 'bibliography' && route !== k) {
          places.set(route, { page, q: input.value, top: sheet.scrollTop })
          if (places.size > 24) places.delete(places.keys().next().value)
        }
        if (op === 'page') change(k)
        if (op === 'assign') manage(doc)
        if (op === 'more') options(b, doc)
        if (op === 'edit') edit(doc)
        if (op === 'auto' || op === 'deep') parse([id], op === 'deep')
        if (op === 'upload') add('', doc)
        if (op === 'line') {
          start = Number(k)
          change('text')
          jump()
        }
        if (op === 'cite') cite(doc, file, Number(k), limit)
        if (op === 'file') {
          if (pdfFile(files[k])) {
            places.set(route, { page, q: input.value, top: sheet.scrollTop })
            if (places.size > 24) places.delete(places.keys().next().value)
            visit(
              sourceKey(
                doc,
                { digest: files[k].digest, line: files[k] === file && start > 1 ? start : 0 },
                files[k],
              ),
            )
          } else reload(locationKey(id, { digest: files[k].digest, line: 1 }))
        }
        if (op === 'resolve') {
          const x = bib[k]
          add(x.arxiv || x.doi || x.url || x.title || x.text)
        }
        if (op === 'download')
          await download({ action: 'original', id, digest, raw: file.raw, run: current() })
        if (op === 'unlink') {
          await api('unlink', { id, ...doc.citations[k] })
          if (b.isConnected) reload()
        }
      } catch (e) {
        toast(e.message)
      }
    }
    root.status = (key, fresh) => {
      if (key && key !== id) return
      if (!fresh) {
        root.querySelector('.refBar .refState').outerHTML = stateTag(doc)
        return
      }
      if (fresh.id !== id) return reload(fresh.id)
      reader(root, fresh, digest, start, { page, q: input.value, top: sheet.scrollTop })
    }
    change(place?.page || (file ? 'text' : 'meta'), place?.q)
    if (place) sheet.scrollTop = place.top
    else if (line > 1) jump()
    async function updateLinks() {
      try {
        const fresh = await api('detail', { id })
        if (!root.isConnected) return
        doc = fresh
        bib = (doc.index?.[digest]?.bibliography || []).concat(extra)
        root.querySelector('.refBar .refState').outerHTML = stateTag(doc)
        if (page === 'meta' || page === 'bibliography') render(input.value.trim())
        if (doc.resolving) watch(root, updateLinks)
      } catch {
        /* Keep the current source readable while offline. */
      }
    }
    if (doc.resolving) watch(root, updateLinks)
  }

  sheet.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-refs]')
    if (!b) return
    const op = b.dataset.refs
    if (op === 'choose') {
      scope = current()
      preferred = b.value
      query = ''
      visit('')
    }
    if (op === 'clear') {
      preferred = ''
      reload('')
    }
    if (op === 'open') visit(b.value)
    if (op === 'all') reload('')
    if (op === 'add') add()
  })
  return { mount, citations, attach, add, amend: (text) => amend(shared, text) }
}
