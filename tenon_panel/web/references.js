import { metaLine, apiFetch, t as tr, systemMessage } from './i18n.js'
import { amend, earlierProofs } from './amend.js'
import {
  bibliographyQuery,
  fold,
  marker,
  matches,
  mathExcerpt,
  pdfPattern,
  statementTarget,
  texMarker,
  words,
} from './search.js'
import { attachmentDigest, duplicateTitles, referenceSources as sources } from './studio.js'
import {
  bibliographyFile,
  installImporter,
  reviewBibliography,
  reviewedBibliography,
} from './reference_import.js'
import { mathSummary, mathText, prepareMath } from './math.js'
import { time } from './model.js'

const endpoint = '/api/references'
const upgradeBibliography = tr('请升级 Tenon Core 后核对参考文献', 'Update Tenon Core to review references')
const labels = {
  title: tr('标题', 'Title'),
  authors: tr('作者', 'Authors'),
  year: tr('年份', 'Year'),
  arxiv: 'arXiv',
  doi: 'DOI',
  url: tr('原文链接', 'Source URL'),
  kind: tr('类型', 'Type'),
  summary: tr('摘要', 'Abstract'),
  bibliography: tr('补充参考文献', 'Additional references'),
  correction: tr('校正', 'Corrected'),
  replacement: tr('替换', 'Replaced'),
  restore: tr('恢复跟随书目', 'Restored from bibliography'),
  note: tr('注释', 'Notes'),
}
// The API always receives the original kind, regardless of the label shown.
const documentKinds = new Map([
  ['论文', tr('论文', 'Paper')],
  ['书籍', tr('书籍', 'Book')],
  ['笔记', tr('笔记', 'Notes')],
  ['其他', tr('其他', 'Other')],
])
const types = {
  lemma: tr('引理', 'Lemma'),
  theorem: tr('定理', 'Theorem'),
  definition: tr('定义', 'Definition'),
  corollary: tr('推论', 'Corollary'),
  proposition: tr('命题', 'Proposition'),
  remark: tr('注记', 'Remark'),
  example: tr('示例', 'Example'),
  claim: tr('断言', 'Claim'),
  conjecture: tr('猜想', 'Conjecture'),
}
const states = {
  pending: tr('待解析', 'Pending'),
  partial: tr('部分解析', 'Partially parsed'),
  failed: tr('解析失败', 'Parsing failed'),
  ready: tr('已解析', 'Parsed'),
  busy: tr('解析中', 'Parsing'),
}
const status = (d) => d.status || (d.parsed ? 'ready' : 'pending')
const span = (c, sep = '–') => (c.end > c.line ? c.line + sep + c.end : c.line)
const locationKey = (id, pos) => (pos ? [id, pos.digest, span(pos, '-')].join(':') : id)
const fileLabel = (doc, file) => {
  if (!file) return ''
  if (file.sourceName) return file.sourceName
  if (file.label) return file.caption ? file.label + ' (' + file.caption + ')' : file.label
  return doc.files.some((f) => f !== file && f.name === file.name)
    ? file.name + ' (' + file.digest.slice(0, 6) + ')'
    : file.name
}
const citeLabel = (doc, c, escName) => {
  const name =
    doc.files.length > 1
      ? fileLabel(
          doc,
          doc.files.find((f) => f.digest === c.digest),
        )
      : ''
  return (
    (name ? escName(name) + ' ' : '') +
    '<span class="refLineRange">' +
    (c.page
      ? tr('第 ', 'Page ') +
        c.page +
        (c.endPage > c.page ? '–' + c.endPage : '') +
        tr(' 页第 ', ' L') +
        span(c) +
        tr(' 行', '')
      : tr('第 ', 'Line ') + span(c) + tr(' 行', '')) +
    '</span>'
  )
}
const pdfFile = (f) => f?.fmt === 'pdf' && f.original
function sourceKey(doc, c, selected) {
  const files = doc.files.filter((f) => f.digest === c.digest)
  // Several scanned originals can share a text digest. Never guess which one a citation names.
  if (pdfFile(selected) && files.length > 1) return locationKey(doc.id, c) + ':pdf:' + selected.raw
  return locationKey(doc.id, c) + (files.length === 1 && pdfFile(files[0]) ? ':pdf' : '')
}
const format = (f) => (f.fmt === 'tex' ? 'TeX' : f.fmt.toUpperCase())
const displayTitle = (doc) =>
  doc.title === 'paper' && doc.files.length === 1 ? doc.files[0].sourceName || doc.title : doc.title

// Use the entire, unfiltered list so a search cannot hide the difference between editions.
function matchLabels(options) {
  const editions = options.map((d) => {
    const pages = d.files
      .filter((f) => f.fmt === 'pdf' && f.pages)
      .map((f) => f.pages + tr(' 页', f.pages === 1 ? ' page' : ' pages'))
      .join(' / ')
    const name = [...displayTitle(d).replace(/\s+/g, ' ').trim()]
    const short =
      name.length > 20 ? name.slice(0, 12).join('') + '…' + name.slice(-7).join('') : name.join('')
    return { id: d.id, pages, short, title: pages + ' ' + short }
  })
  const ambiguous = duplicateTitles(editions)
  const ids = [...new Set(editions.filter(ambiguous).map((e) => e.id))]
  let length = 6
  while (new Set(ids.map((id) => id.slice(0, length))).size < ids.length) length++
  return new Map(
    editions.map((e, i) => {
      const tag = [e.pages, ambiguous(e) && e.id.slice(0, length)].filter(Boolean)
      const d = options[i]
      const hint = [displayTitle(d), [...new Set(d.files.map(format))].join(' / '), ...tag]
        .filter(Boolean)
        .join('\n')
      return [e.id, { tag, label: tag.length ? e.short + ' (' + tag.join(' ') + ')' : e.short, hint }]
    }),
  )
}

const sameDOI = (s, doi) =>
  doi &&
  s
    ?.trim()
    .replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, '')
    .toLowerCase() === doi.toLowerCase()

// Only simplify the reading copy. Matching, search and source jumps use the original entry.
function bibliographyText(text, entry) {
  const math = prepareMath(text)
  const plain = math.text
    .replace(/^\\bibitem\s*(?:\[[^\]]*\]\s*)?\{([^{}]+)\}\s*/, '[$1] ')
    .replace(/\\(?:emph|textbf|textit|textup|textrm|texttt|url)\s*\{([^{}]*)\}|\{\\tt\s+([^{}]*)\}/g, '$1$2')
    .replace(/\\href\s*\{([^{}]+)\}\s*\{([^{}]*)\}/g, (_, url, label) =>
      sameDOI(url, entry.doi) && sameDOI(label, entry.doi) ? '' : label,
    )
    .replace(/\x60\x60/g, '“')
    .replace(/''/g, '”')
    .replace(/(\d)--(?=\d)/g, '$1–')
    .replace(/\.\s+\./g, '.')
    .trim()
  return math.raw(plain)
}

const download = async (data) => {
  const res = await apiFetch(endpoint, {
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
  const claim = (goal, full = false) => {
    const e = view().entities.claim(goal)
    return e.id + ' ' + (full ? e.fullLabel || e.label : e.label)
  }
  const visit = (key, link = true) => openSheet('references', key, { link })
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
      api('list', { previews: true })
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
            '<span>' + mathText(d.title, esc, true) + ' ' + citeLabel(d, c, esc) + '</span>',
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
          tr('来源线索 ', 'Source match ') +
          doc.title +
          (pos ? ' ' + format(files[0]) + tr(' 第 ', ' line ') + pos.line + tr(' 行', '') : '')
        const link = btn(
          'open',
          mathText(label, esc, true),
          'book',
          pos ? sourceKey(doc, pos) : doc.id,
          'refLink',
        )
        if (!links.includes(link)) links.push(link)
      }
    return `<section class="refCites"><h3>${ic('book', 16)}${tr('参考资料', 'References')}${btn('choose', tr('关联资料', 'Link a source'), 'plus', goal)}</h3>${links.join('')}</section>`
  }
  async function openPaper(attachment, run, line, end, valid) {
    const [digest, { items }] = await Promise.all([attachmentDigest(attachment), api('list', {}, run)])
    if (!valid() || current() !== run) return false
    const name = attachment.name.replace(/\.pdf\.txt$/i, '.pdf')
    const matches = items.flatMap((doc) =>
      doc.files
        .filter((f) => pdfFile(f) && f.digest === digest && (f.name === attachment.name || f.label === name))
        .map((file) => ({ doc, file })),
    )
    if (matches.length !== 1) return false
    const { doc, file } = matches[0]
    openSheet('references', sourceKey(doc, { digest, line, end }, file), {
      link: true,
      reference: { run, page: 'pdf', raw: file.raw },
    })
    return true
  }
  const preparing = () => !library() && view().f?.state === 'preparing'
  const libraryVersion = () => view().run?.input?.library_version
  const canCite = () => !library() && !!view().f?.tasks?.length
  function mount(key = '', place = null) {
    if (scope !== current()) {
      scope = current()
      query = preferred = filter = project = ''
      returnTop = 0
      route = null
      if (place?.run !== scope) place = null
    }
    const active = $('refRoot')
    if (active && route === key && !place) {
      if ((!key && active.preparing !== preparing()) || active.libraryVersion !== libraryVersion())
        active.refresh?.('library')
      if (key) active.updateCiting?.()
      return
    }
    route = key
    set('sheetBody', `<div id="refRoot" data-render="${++renderId}"></div>`)
    const root = $('refRoot')
    if (!key) return shelf(root)
    const [id, digest, range, mode, raw] = key.split(':')
    const [line, end] = (range || '').split('-').map(Number)
    root.innerHTML = blank(tr('正在读取资料…', 'Loading papers…'))
    root.libraryVersion = libraryVersion()
    api('detail', { id, previews: true })
      .then((doc) => {
        if (!root.isConnected || route !== key) return
        const version = digest || place?.digest
        const original = raw || place?.raw
        const file = version
          ? doc.files.find((f) => f.digest === version && (!original || original === f.raw))
          : doc.files.find(pdfFile) || doc.files.find((f) => f.size) || doc.files[0]
        if (version && !file) throw Error(tr('原文版本不可用', 'This source version is unavailable'))
        // Range citations use exact extracted lines even across page breaks.
        const pdf = pdfFile(file) && (!digest || (mode === 'pdf' && !(end > line)))
        reader(root, doc, file, line || 0, { page: pdf ? 'pdf' : null, raw, end, ...place })
      })
      .catch((e) => {
        if (root.isConnected && route === key) root.innerHTML = blank(esc(e.message))
      })
  }
  function reload(key = route) {
    cache = null
    route = null
    if (view().dialog === 'references') visit(key, false)
  }

  // The core accepts the whole batch before we start following it. Polling
  // never drives the next row or retries a model request.
  async function runBatch(run, items, onResult) {
    if (!items.length) return
    const request_id = crypto.randomUUID()
    const pending = new Set(items.keys())
    try {
      let batch = await api('batch', { items, request_id }, run)
      while (true) {
        for (const row of batch.items)
          if (['done', 'failed'].includes(row.state) && pending.delete(row.index))
            onResult(row.index, row.result, systemMessage(row.error))
        if (!pending.size) return
        if (batch.state !== 'running')
          throw new Error(tr('批次中断，请重试未完成项', 'Batch interrupted. Retry unfinished items.'))
        await new Promise((resolve) => setTimeout(resolve, document.hidden ? 2000 : 350))
        batch = await api('batch_status', { job: request_id }, run)
      }
    } catch (e) {
      for (const i of pending) onResult(i, null, e.message)
    }
  }
  const add = installImporter({
    ...shared,
    bibliographyText,
    current,
    modal,
    api,
    btn,
    blank,
    dialog,
    showAdded,
    reload,
    runBatch,
  })
  const processing = new Set()
  let filter = '',
    project = '',
    returnTop = 0
  const progress = (d) =>
    processing.has(current() + ':' + d.id) || d.parsing || d.resolving ? 'busy' : status(d)
  const icon = (op, glyph, text, value = '') =>
    `<button type="button" class="icon" data-refs="${op}" value="${esc(value)}" title="${esc(text)}" aria-label="${esc(text)}">${ic(glyph, 17)}</button>`
  function stateTag(d) {
    const state = progress(d)
    const label = d.resolving
      ? tr('匹配文献中', 'Matching papers')
      : state === 'busy' || state === 'failed'
        ? states[state]
        : ''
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
      (library() ? btn('assign', tr('项目归属', 'Projects'), 'goal') : '') +
      btn(
        'auto',
        status(d) === 'failed' ? tr('重新解析', 'Parse again') : tr('自动解析', 'Auto-parse'),
        'regenerate',
      ) +
      btn('deep', tr('助手深度解析', 'Analyze with Pilot'), 'chat') +
      btn('edit', tr('编辑信息', 'Edit details'), 'pencil') +
      btn('file', tr('补充原件', 'Add source file'), 'attach') +
      (removable ? btn('remove', tr('移除资料', 'Remove source'), 'minus') : '')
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
          tr('移除资料', 'Remove source'),
          `<strong>${mathText(d.title)}</strong>`,
          tr('确认移除', 'Confirm removal'),
          async () => {
            await api('remove', { id: d.id })
            return () => {
              reload('')
              toast(tr('已移除资料', 'Source removed'))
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
  function parse(ids, deep = false, visible = null) {
    const run = current()
    ids = ids.filter((id) => !processing.has(run + ':' + id))
    if (!ids.length) return toast(tr('资料正在解析', 'Parsing sources'))
    const execute = async () => {
      ids.forEach((id) => processing.add(run + ':' + id))
      const active = () => (current() === run && view().dialog === 'references' ? $('refRoot') : null)
      active()?.status?.()
      let failed = 0,
        reason = ''
      await runBatch(
        run,
        ids.map((id) => ({ action: deep ? 'deep' : 'parse', id })),
        (i, result, error) => {
          const id = ids[i]
          if (error) {
            failed++
            reason = error
          }
          processing.delete(run + ':' + id)
          active()?.status?.(id, result)
        },
      )
      if (current() === run) {
        cache = null
        active()?.refresh?.()
        toast(
          failed
            ? ids.length === 1
              ? reason
              : `${failed}${tr(' 项失败 ', ' failed ')}${reason}`
            : `${tr('已处理 ', 'Processed ')}${ids.length}${tr(' 项资料', ids.length === 1 ? ' source' : ' sources')}`,
        )
      }
    }
    const hidden = visible ? ids.filter((id) => !visible.has(id)).length : 0
    if (!deep && !hidden) return execute()
    const notice = deep
      ? `${tr('对话助手将读取所选的 ', 'Pilot will read the selected sources (')}${ids.length}${tr(' 项资料，计入模型用量。', '). This counts toward your model usage.')}`
      : tr(`将解析 ${ids.length} 项资料。`, `Parse ${ids.length} sources.`)
    dialog(
      deep ? tr('助手深度解析', 'Analyze with Pilot') : tr('自动解析', 'Auto-parse'),
      `<p>${notice}${hidden ? tr(`其中 ${hidden} 项不在当前列表中。`, ` This includes ${hidden} hidden by filters.`) : ''}</p>`,
      tr('开始解析', 'Start analysis'),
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
    const name = first ? projectLabel(first.run) : tr('无归属', 'Unassigned')
    return `<button class="refMembership" data-refs="assign" value="${esc(d.id)}" title="${tr('项目归属', 'Projects')}">
      ${ic('goal', 14)}<span class="refCut">${esc(name)}</span>${d.projects.length > 1 ? '+' + (d.projects.length - 1) : ''}${ic('next', 13)}</button>`
  }
  async function manage(doc) {
    if (!doc.projects) {
      try {
        const { items } = await api('list')
        if (!library() || view().dialog !== 'references' || !route?.startsWith(doc.id)) return
        doc = items.find((d) => d.id === doc.id || d.projects.some((p) => p.run + '~' + p.id === doc.id))
        if (!doc) return toast(tr('文献已更新，请重新打开', 'This paper has changed. Reopen it to continue.'))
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
      tr('项目归属', 'Projects'),
      `<strong class="refCut">${mathText(doc.title, esc, true)}</strong>
      ${search('refProjectQuery', tr('搜索项目', 'Search projects'))}<div id="refAssignments"></div>`,
      tr('保存', 'Save'),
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
          throw new Error(
            (updated
              ? tr('已更新 ', 'Updated ') + updated + tr(' 项。', updated === 1 ? ' item. ' : ' items. ')
              : '') + e.message,
          )
        }
        return () => {
          reloadMembership()
          toast(tr('已更新项目归属', 'Project links updated'))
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
          <span title="${esc(run)}">${hl(name)}<small>${esc(time(record?.created, true))}${record?.archived ? tr(' 已归档', ' Archived') : ''}</small></span>${lock ? '<small>' + esc(lock) + '</small>' : ''}</label>`
          })
          .join('') ||
        blank(projects.length ? tr('未找到项目', 'No matching projects') : tr('暂无项目', 'No projects'))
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
  function markPattern(text, pattern, fallback = esc) {
    if (!pattern) return fallback(text)
    const parts = text.split(pattern)
    if (parts.length === 1) return fallback(text)
    return parts.map((s, i) => (i % 2 ? '<mark>' + esc(s) + '</mark>' : esc(s))).join('')
  }
  const pdfMarker = (text, query, fallback) => markPattern(text, query && pdfPattern(query, 'giu'), fallback)
  function fileOrigins(d, files, source = true) {
    return files.some((f) => f.role)
      ? files.map((f) => sources[f.role || d.source] + ' ' + fileLabel(d, f))
      : [source && sources[d.source], ...files.map((f) => fileLabel(d, f))]
  }
  function card(d, hl, duplicate) {
    const snippet =
      d.hit &&
      (d.files.some((f) => f.digest === d.hit.digest && f.fmt === 'tex')
        ? texMarker(query.trim(), esc, hl)(d.hit.snippet)
        : pdfMarker(d.hit.snippet, query.trim(), hl))
    const counts = [...new Set(d.files.map(format))]
    if (!counts.length) counts.push(tr('仅题录', 'Metadata only'))
    if (d.mathCount)
      counts.push(
        d.mathCount + tr(' 项数学索引', d.mathCount === 1 ? ' indexed statement' : ' indexed statements'),
      )
    if (d.refCount) counts.push(d.refCount + tr(' 条文献', d.refCount === 1 ? ' reference' : ' references'))
    if (d.citations.length)
      counts.push(d.citations.length + tr(' 处引用', d.citations.length === 1 ? ' citation' : ' citations'))
    const q = query.trim().toLowerCase()
    const hits = q
      ? d.files.filter((f) => [f.name, f.label, f.sourceName].some((s) => s?.toLowerCase().includes(q)))
      : []
    const files = hits.length ? hits : duplicate ? d.files : []
    const origin = files.length ? fileOrigins(d, files) : []
    const by = [...origin, d.authors.join(', '), d.year, d.projects && d.arxiv].filter(Boolean).join(' ')
    return `<article class="refCard" data-id="${esc(d.id)}">
      <button type="button" class="refOpen" data-refs="open" value="${esc(locationKey(d.id, d.hit))}">
        <span class="refDoc">${ic(d.kind === '书籍' ? 'book' : 'file', 17)}</span>
        <span><strong>${mathText(displayTitle(d), hl, true)}</strong>
        ${by ? `<small class="refCut" title="${esc(by)}">${hl(by)}</small>` : ''}
        <small class="refMetrics">${metaLine(counts, hl)} ${stateTag(d)}</small>
        ${d.hit ? `<span class="refHit">${tr('第', 'Line')} ${d.hit.line}${tr(' 行　', ' ')}${snippet}</span>` : ''}</span>
      </button>${icon('more', 'more', tr('更多操作', 'More actions'), d.id)}${d.projects ? affiliation(d) : ''}</article>`
  }
  function shelf(root) {
    const selected = new Set()
    let searching = false,
      selecting = false,
      last = '',
      timer,
      seq = 0,
      docs = [],
      items = []
    const all = library()
    const projects = all
      ? `<select aria-label="${tr('筛选项目归属', 'Filter by project')}" id="refProject"><option value="">${tr('全部项目', 'All projects')}</option><option value="-" ${project === '-' ? 'selected' : ''}>${tr('无归属', 'Unassigned')}</option>${view()
          .index.map(
            (r) =>
              `<option value="${esc(r.id)}" ${project === r.id ? 'selected' : ''}>${esc(projectName(r))}</option>`,
          )
          .join('')}</select>`
      : ''
    root.innerHTML = `<div class="shelfControls">
      <div class="refBar">${search('refQuery', all ? tr('搜索标题、作者或编号', 'Search title, authors or ID') : tr('搜索标题、作者或正文', 'Search title, authors or text'), query)}${btn('add', tr('添加', 'Add'), 'plus', '', 'secondary')}</div>
      <div class="refTools">
        ${projects}<select aria-label="${tr('筛选文献解析状态', 'Filter by document parsing status')}" id="refFilter"><option value="">${tr('全部状态', 'All statuses')}</option>${Object.entries(
          states,
        )
          .map(([k, v]) => `<option value="${k}" ${filter === k ? 'selected' : ''}>${v}</option>`)
          .join('')}</select>
        <small id="refCount" role="status"></small>${btn('select', tr('选择', 'Select'))}
      </div>
      <div id="refBatch" class="refTools" hidden></div>
      ${preferred ? `<div class="refTarget">${tr('关联到', 'Link to')} ${esc(claim(preferred))} ${btn('clear', tr('取消', 'Cancel'))}</div>` : ''}</div>
      <div id="refList">${blank(tr('正在读取资料…', 'Loading papers…'))}</div>`
    const list = $('refList'),
      batch = $('refBatch')
    function updateSelection() {
      root.toggleAttribute('data-selecting', selecting)
      batch.hidden = !selecting
      batch.previousElementSibling.hidden = selecting
      if (selecting) {
        const visible = items.filter((d) => selected.has(d.id)).length
        const hidden = selected.size - visible
        const checked = items.length && visible === items.length
        const clear = btn('deselect', checked ? tr('取消全选', 'Deselect all') : tr('清空', 'Clear'))
        batch.innerHTML = `${checked ? '' : btn('toggle', query || filter || project ? tr('选当前', 'Select visible') : tr('全选', 'Select all'))}${selected.size ? clear : ''}
          <small role="status">${tr('已选 ', 'Selected ')}${selected.size}${hidden ? tr(`（隐藏 ${hidden}）`, ` (${hidden} hidden)`) : ''}</small>${icon('auto', 'regenerate', tr('自动解析', 'Auto-parse'))}${icon('deep', 'chat', tr('助手深度解析', 'Analyze with Pilot'))}${icon('end', 'close', tr('取消选择', 'Cancel selection'))}`
        const toggle = batch.querySelector('[data-refs=toggle]')
        if (toggle) toggle.disabled = !items.length || searching
        batch
          .querySelectorAll('[data-refs=auto],[data-refs=deep]')
          .forEach((b) => (b.disabled = !selected.size || searching))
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
      $('refCount').textContent = items.length + tr(' 项', items.length === 1 ? ' item' : ' items')
      const duplicate = duplicateTitles(docs)
      list.innerHTML =
        items.map((d) => card(d, hl, duplicate(d))).join('') ||
        blank(
          root.preparing
            ? tr('正在收录原稿…', 'Adding project sources…')
            : query || filter || project
              ? tr('没有匹配的资料', 'No matching sources')
              : tr('暂无参考资料', 'No references'),
        )
      updateSelection()
    }
    async function refresh(restore = false) {
      clearTimeout(root.refTimer)
      root.preparing = preparing()
      root.libraryVersion = libraryVersion()
      const n = ++seq
      try {
        const {
          items: fresh,
          skipped,
          importing,
        } = await (all ? api('list') : api('search', { query: query.trim() }))
        if (n !== seq || !list.isConnected) return
        searching = false
        // A late project snapshot can report a change this list already shows.
        // Keep the trigger of an open menu connected when its data is unchanged.
        const sameMenu =
          restore === 'library' &&
          menu.matches(':popover-open') &&
          JSON.stringify(fresh) === JSON.stringify(docs)
        if (
          (restore === 'progress' || sameMenu) &&
          fresh.length === docs.length &&
          fresh.every((d, i) => d.id === docs[i].id) &&
          !docs.some((d) => d.parsing) &&
          !filter
        ) {
          fresh.forEach((d, i) => Object.assign(docs[i], d))
          list.querySelectorAll('.refState').forEach((el, i) => (el.outerHTML = stateTag(items[i])))
        } else {
          let anchor
          if (restore === 'library' && sheet.scrollTop > 0) {
            const edge = list.previousElementSibling.getBoundingClientRect().bottom
            anchor = Array.from(list.children).find(
              (el) => el.dataset.id && el.getBoundingClientRect().bottom > edge,
            )
          }
          const top = anchor?.getBoundingClientRect().top
          docs = fresh
          draw()
          if (anchor) {
            const same = Array.from(list.children).find((el) => el.dataset.id === anchor.dataset.id)
            if (same) sheet.scrollTop += same.getBoundingClientRect().top - top
          }
        }
        list.querySelector('[data-refs=all]')?.remove()
        if (skipped)
          list.insertAdjacentHTML(
            'afterbegin',
            btn('all', tr('部分项目读取失败，重试', 'Some projects failed to load. Retry'), 'rewind'),
          )
        if (root.preparing || importing || docs.some((d) => d.parsing || d.resolving))
          watch(root, () => refresh(root.preparing ? false : 'progress'))
        if (restore === true) sheet.scrollTop = returnTop
      } catch (e) {
        if (n !== seq || !list.isConnected) return
        items = []
        list.innerHTML = blank(esc(e.message)) + btn('all', tr('重新读取', 'Reload'), 'rewind')
        updateSelection()
      }
    }
    $('refQuery').oninput = (e) => {
      query = e.target.value
      sheet.scrollTop = returnTop = 0
      if (all) return draw()
      searching = true
      if (selecting) updateSelection()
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
      else if (op === 'end' || op === 'deselect') {
        selecting = op !== 'end'
        last = ''
        selected.clear()
      } else if (op === 'toggle') {
        items.forEach((d) => selected.add(d.id))
      } else if (op === 'assign') return manage(items.find((d) => d.id === b.value))
      else if (op === 'more')
        return options(
          b,
          items.find((d) => d.id === b.value),
        )
      else if (op === 'auto' || op === 'deep')
        return parse([...selected], op === 'deep', new Set(items.map((d) => d.id)))
      else return
      updateSelection()
      if (!b.isConnected)
        (selecting ? batch.querySelector('button') : root.querySelector('[data-refs=select]')).focus({
          preventScroll: true,
        })
    }
    root.status = (id, result) => {
      if (result && result.status !== 'failed' && selected.delete(id)) updateSelection()
      const rows = list.querySelectorAll('.refCard')
      for (const [i, d] of items.entries())
        if (!id || d.id === id) {
          const tag = rows[i]?.querySelector('.refState')
          if (tag) tag.outerHTML = stateTag(result || d)
        }
    }
    root.refresh = refresh
    refresh(true)
  }
  function dialog(title, body, action, submit, size = 'normal') {
    const run = current()
    modal.dataset.size = size
    modal.innerHTML = `<div class="spaceHead"><h2 id="refHeading">${ic('book', 18)}${title}</h2>
      <button type="button" class="icon" aria-label="${tr('关闭', 'Close')}">${ic('close')}</button></div>
      <form id="refForm"><div class="spaceBody">${body}</div>
      <div class="spaceFoot"><div class="spaceError" role="alert"></div>${action ? `<button class="primary">${action}</button>` : ''}</div></form>`
    const form = $('refForm'),
      error = form.querySelector('.spaceError')
    modal.querySelector('.icon').onclick = () => modal.close()
    form.oninput = () => {
      error.textContent = ''
    }
    form.onsubmit = (e) => {
      e.preventDefault()
      if (submit) perform(() => submit(new FormData(form), run))
    }
    async function perform(work) {
      if (form.inert) return
      error.textContent = ''
      form.inert = true
      const primary = form.querySelector('.primary')
      if (primary) primary.textContent = tr('正在处理…', 'Processing…')
      try {
        if (current() !== run || view().through != null)
          throw new Error(tr('请返回原项目重试', 'Return to the original project and try again'))
        const done = await work(run)
        cache = null
        if (done === false || !modal.open || !form.isConnected || run !== current()) return
        modal.close()
        done?.()
      } catch (e) {
        error.textContent = e.message
      } finally {
        form.inert = false
        if (primary) primary.textContent = primary.dataset.action || action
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
    toast(library() ? tr('已加入文献库', 'Added to papers') : tr('已加入参考资料', 'Added to references'))
  }
  async function attach(thread, item) {
    const run = current()
    const doc = await api('attach', { thread, ...item }, run)
    if (!doc?.id) throw new Error(tr('未确认添加，请重试', 'Could not confirm. Try again.'))
    if (current() === run && view().through == null) {
      cache = null
      if (view().dialog === 'references') reload()
      toast(library() ? tr('已加入文献库', 'Added to papers') : tr('已加入参考资料', 'Added to references'))
    }
  }
  function edit(doc) {
    const seen = { ...doc }
    const display = (v) => (Array.isArray(v) ? v.join(', ') : (v ?? ''))
    const base = { ...doc, note: '', text: '', authors: display(doc.authors) }
    const save = tr('保存', 'Save')
    dialog(
      tr('编辑资料', 'Edit source'),
      `<label>${tr('标题', 'Title')}<input name="title" required maxlength="350" value="${esc(base.title)}"></label>
      <label>${tr('作者（逗号分隔）', 'Authors (comma-separated)')}<input name="authors" value="${esc(base.authors)}"><small id="refAuthors" aria-live="polite"></small></label>
      ${['year', 'arxiv', 'doi', 'url'].map((k) => `<label>${labels[k]}<input name="${k}" value="${esc(base[k])}"></label>`).join('')}
      <div class="refTabs">${[...documentKinds].map(([kind, label]) => `<label><input type="radio" name="kind" value="${kind}" ${kind === doc.kind ? 'checked' : ''}>${label}</label>`).join('')}</div>
      ${['summary', 'bibliography', 'note', 'text'].map((k) => `<label>${k === 'note' ? tr('追加注释', 'Append note') : labels[k] || tr('补充正文（保留原件）', 'Additional text (keeps the original)')}<textarea name="${k}" rows="3">${esc(base[k])}</textarea></label>`).join('')}`,
      save,
      async (data, run) => {
        const fields = Object.fromEntries(
          [...data].filter(([k, v]) =>
            k === 'bibliography'
              ? v.trim() !== (base[k] || '').trim()
              : (k in labels || k === 'text') && v.trim() && v !== String(base[k] ?? ''),
          ),
        )
        if ('bibliography' in fields) fields.bibliography = fields.bibliography.trim()
        const keys = Object.keys(fields)
        if (!keys.length) {
          if (reviewed) return () => restore(doc.id, reviewed)
          throw new Error(tr('请填写要补充的内容', 'Enter the details to add'))
        }
        const expected_fields = Object.fromEntries(
          keys.filter((k) => k !== 'note' && k !== 'text').map((k) => [k, seen[k] ?? '']),
        )
        const payload = { id: reviewed || doc.id, fields, expected_fields }
        if ('bibliography' in fields) {
          if (!doc.bibliographyReview && (base.bibliography || /^\s*\[/m.test(fields.bibliography)))
            throw new Error(upgradeBibliography)
          payload.review = true
          if (revision) {
            payload.revision = revision
            payload.corrections = [...form.querySelectorAll('[data-bib-choice=correct]:checked')].map(
              (el) => el.value,
            )
          }
        }
        const {
          id,
          conflict,
          current,
          updated,
          review,
          revision: next,
        } = await api('annotate', payload, run).finally(clearReview)
        if (!form.isConnected || !modal.open) return false
        if (conflict) {
          reviewed = id
          for (const [k, value] of Object.entries(current)) compare(k, value)
          showConflict()
          throw Error(tr('资料已更新，请确认改动', 'This source changed. Review the differences.'))
        }
        if (review?.length) {
          if (!next) throw new Error(upgradeBibliography)
          reviewed = id
          revision = next
          showReview(review)
          return false
        }
        return () => {
          restore(doc.id, id)
          toast(updated === false ? tr('资料无变化', 'No changes') : tr('资料已更新', 'Source updated'))
        }
      },
    )
    const form = $('refForm')
    const primary = form.querySelector('.primary')
    let reviewed, revision
    function clearReview() {
      if (!revision) return
      revision = null
      form.querySelector('.refEditReview')?.remove()
      primary.dataset.action = primary.textContent = save
    }
    form.addEventListener('input', (e) => {
      if (!e.target.closest('.refEditReview')) clearReview()
    })
    function showReview(rows) {
      const box = document.createElement('section')
      box.className = 'refEditReview'
      box.tabIndex = -1
      box.innerHTML =
        `<strong>${tr('核对参考文献', 'Review references')}</strong>` +
        rows
          .map(({ key, before, after, linked, editable, token }, i) => {
            const choices =
              editable && after
                ? `<div class="refTabs" role="group" aria-label="${esc(key)}">
              <label><input type="radio" name="bibChoice${i}" data-bib-choice="add" checked>${tr('独立补充', 'Add separately')}</label>
              <label><input type="radio" name="bibChoice${i}" data-bib-choice="correct" value="${esc(token)}">${tr('校正原条目', 'Correct entry')}</label>
            </div>`
                : ''
            return `<div data-key="${esc(key)}">
          <div><small>${after ? tr('已有', 'Existing') : tr('将移除', 'Remove')}</small> ${esc(before)}</div>
          ${after ? `<div><small>${editable ? tr('新内容', 'New') : tr('独立补充', 'Add separately')}</small> ${esc(after)}</div>` : ''}
          ${choices}
          ${linked && (!after || editable) ? `<small role="note">${after ? tr('校正将保留已有匹配，请核对', 'Correction keeps the current match. Check that it still applies.') : tr('移除这条补录将解除已有匹配', 'Removing this entry will unlink its match')}</small>` : ''}
        </div>`
          })
          .join('')
      primary.dataset.action = tr('确认保存', 'Confirm changes')
      bib.closest('label').after(box)
      requestAnimationFrame(() => {
        box.focus({ preventScroll: true })
        box.scrollIntoView({ block: 'start' })
      })
    }
    function showConflict() {
      const first = form.querySelector('.refConflict')
      primary.disabled = !!first
      if (!first) form.querySelector('.spaceError').textContent = ''
      else requestAnimationFrame(() => first.querySelector('button').focus())
    }
    function compare(k, value) {
      const field = form.elements[k]
      const box = document.createElement('div')
      box.className = 'refConflict'
      box.innerHTML = `<strong>${tr('最新', 'Latest ')}${labels[k]}</strong><p>${esc(k === 'kind' ? documentKinds.get(value) : display(value))}</p>
        <button type="button" class="subtle">${tr('使用最新内容', 'Use latest')}</button>
        <button type="button" class="subtle">${tr('保留我的修改', 'Keep my edits')}</button>`
      const row = k === 'kind' ? form.querySelector('.refTabs') : field.closest('label')
      row.after(box)
      box.onclick = (e) => {
        if (!e.target.matches('button')) return
        seen[k] = value
        base[k] = display(value)
        if (e.target === box.querySelector('button')) {
          field.value = base[k]
          field.oninput?.()
        }
        box.remove()
        showConflict()
      }
    }
    const bib = form.elements.bibliography
    bib.placeholder = tr('每行一条，可填写 [引用键] 题录', 'One per line, optionally starting with [key]')
    const note = document.createElement('small')
    note.setAttribute('role', 'status')
    bib.after(note)
    bib.oninput = () => {
      const rows = bib.value
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean)
      note.textContent =
        new Set(rows).size === rows.length
          ? ''
          : tr('保存时将合并重复条目', 'Duplicate lines will be merged when saved')
    }
    const authors = $('refForm').elements.authors
    authors.oninput = () => {
      $('refAuthors').innerHTML = metaLine(
        authors.value
          .split(/[,，、;；]/)
          .map((v) => v.trim())
          .filter(Boolean),
      )
    }
  }
  function restore(old, id = old) {
    const position = $('refRoot')?.position?.()
    if (position && route?.split(':')[0] === old)
      openSheet('references', id + route.slice(old.length), {
        link: false,
        keepTrail: true,
        reference: position,
      })
    else reload(id)
  }
  function negativeAlias(node) {
    if (!node?.negativeCase) return []
    return (
      view().entities.negatives.get(node.key) ||
      [view().run.goals[node.key + '-refutation']?.decl].filter(Boolean)
    )
  }
  function citationName(node, full = false) {
    const alias = negativeAlias(node)
    const parts = [claim(node.key, full)]
    if (node.status === 'refuted') {
      parts.push(tr('已证伪', 'Refuted'))
      if (alias.length)
        parts.push(tr('否定命题 ', 'Negation of ') + (full ? alias.join(tr('、', ', ')) : alias[0]))
    }
    return parts
  }
  const citeHint = tr(
    '尚未生成项目命题，完成目标确认后可关联',
    'You can link claims after confirming the goals.',
  )
  function cite(doc, file, line, limit) {
    if (!canCite()) return toast(citeHint)
    const perform = dialog(
      tr('关联命题', 'Link claim'),
      `<div class="refSpan"><label>${tr('起始行', 'First line')}<input name="line" type="number" min="1" max="${limit}" required value="${line}"></label>
      <label>${tr('结束行', 'Last line')}<input name="end" type="number" min="${line}" max="${limit}" placeholder="${tr('同起始行', 'Same line')}"></label></div>
      ${search('refClaims', tr('搜索命题或编号', 'Search claims or IDs'))}<div id="refChoices"></div>`,
    )
    const choices = $('refChoices')
    const { line: first, end: last } = $('refForm').elements
    first.oninput = () => {
      last.min = first.value || '1'
    }
    const draw = () => {
      const q = $('refClaims').value,
        hl = marker(q, esc)
      const terms = words(q)
      const rows = view().f.tasks.filter((n) =>
        matches(
          terms,
          claim(n.key),
          view().entities.claim(n.key).fullLabel,
          n.short_name,
          n.statement,
          n.decl,
          n.key,
          ...negativeAlias(n),
        ),
      )
      rows.sort((a, b) => Number(b.key === preferred) - Number(a.key === preferred))
      choices.innerHTML =
        rows
          .map((n) =>
            btn(
              'cite',
              metaLine(citationName(n, true), hl),
              n.key === preferred ? 'tick' : 'target',
              n.key,
              'refOption',
            ),
          )
          .join('') || blank(tr('没有可关联的命题', 'No claims available to link'))
    }
    draw()
    $('refClaims').oninput = draw
    choices.onclick = (e) => {
      const b = e.target.closest('button')
      if (!b || !$('refForm').reportValidity()) return
      const line = Number(first.value),
        end = Number(last.value || first.value)
      perform(async () => {
        const saved = await api('cite', { id: doc.id, digest: file.digest, line, end, goal: b.value })
        if (end > line && saved.end !== end)
          throw new Error(tr('当前核心仅支持单行，请升级后重试', 'Update the core to link a range'))
        return () => {
          preferred = ''
          reload(locationKey(doc.id, { digest: file.digest, line, end }))
          toast(tr('已关联命题', 'Claim linked'))
        }
      })
    }
  }

  function reader(root, doc, selected, line, place) {
    const { id, files } = doc,
      all = library()
    const file = files.find((f) => f.digest === selected?.digest && f.raw === selected.raw)
    const digest = file?.digest
    const ambiguous = !place?.raw && files.filter((f) => f.digest === digest).length > 1
    const usePDF = pdfFile(file) && !ambiguous
    const { sections = [], sectionPages = {}, refs = [], math = [], symbols = {} } = doc.index?.[digest] || {}
    const notation = (s) => s.replace(/\\[A-Za-z]+/g, (cmd) => symbols[cmd] || cmd)
    function entries() {
      const extra =
        doc.manualReferences ||
        (doc.bibliography || '')
          .split('\n')
          .filter(Boolean)
          .map((text) => ({ text }))
      return (doc.index?.[digest]?.bibliography || refs.map(([line, text]) => ({ line, text }))).concat(
        extra.map((x) => ({ ...x, manual: true })),
      )
    }
    let bib = entries()
    let matched = matchLabels(doc.matchedSources || [])
    function header() {
      const byline = [doc.authors.join(', '), doc.year].filter(Boolean).join(' ')
      const citations = doc.citations
        .map((c, i) =>
          c.digest !== digest
            ? ''
            : `<div class="refRow refCitation">
      <button class="refLink" data-node="${esc(c.goal)}">${ic('target', 15)}${metaLine(citationName(view().f.nodes.get(c.goal) || { key: c.goal }))}</button>
      ${btn('open', citeLabel(doc, c, esc), '', sourceKey(doc, c))}${btn('unlink', tr('解除', 'Unlink'), '', i)}${c.preview ? `<small class="refCut">${esc(c.preview)}</small>` : ''}</div>`,
        )
        .join('')
      return `<div class="refBar"><div class="refTitle">${mathText(notation(displayTitle(doc)))}</div>${stateTag(doc)}${icon('more', 'more', tr('更多操作', 'More actions'), id)}</div><small>${esc(byline)}</small>
      <div class="refRow refFormats">${files.map((f, i) => `<button class="subtle" data-refs="file" value="${i}" aria-pressed="${!ambiguous && f === file}" title="${esc(fileLabel(doc, f))}">${esc(files.filter((other) => other.fmt === f.fmt).length > 1 ? fileLabel(doc, f) : format(f))}${f.pages ? ' ' + f.pages + tr(' 页', f.pages === 1 ? ' page' : ' pages') : ''}</button>`).join('')}
        ${ambiguous ? '' : file ? btn('download', tr('下载原件', 'Download original'), 'download') : btn('upload', tr('补充原件', 'Add source file'), 'attach')}</div>
      ${all ? btn('assign', tr('项目归属', 'Projects'), 'goal') : citations}`
    }
    const pages = {
      text: tr('原文', 'Source'),
      math: tr('数学索引', 'Math index'),
      bibliography: tr('参考文献', 'Bibliography'),
      meta: tr('基本信息', 'Overview'),
    }
    root.innerHTML = `<div class="refDetails">${header()}</div>
      <div class="refAnchor"></div><div class="shelfControls refNav">
        <div class="refTabs">${Object.entries(pages)
          .map(([k, v]) => btn('page', v, '', k, 'refTab'))
          .join('')}</div>
        ${search('refFind', tr('在正文中查找', 'Find in text'))}
        <small class="refCiteHint" role="status" hidden></small>
      </div>
      <div data-doc="text">${file?.fmt === 'pdf' ? `<div class="refRow refExtracted"><small>${tr('提取文本，公式请核对原页', 'Extracted text. Check formulas in the PDF.')}</small>${usePDF ? btn('page', tr('查看原页', 'View PDF'), '', 'text') : ''}</div>` : ''}<div class="refRow" id="refLocation"></div><div id="refText" data-paper="${esc(locationKey(id, { digest, line: 1 }))}"></div></div>
      <div data-doc="pdf" hidden></div><div data-doc="math"></div><div data-doc="bibliography"></div><div data-doc="meta"></div>`
    const text = $('refText'),
      location = $('refLocation'),
      input = $('refFind'),
      nav = root.querySelector('.refNav'),
      hint = nav.querySelector('.refCiteHint')
    if (usePDF) root.prepend(nav.previousElementSibling, nav)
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
        !x.arxiv && !sameDOI(x.url, x.doi) && link(x.url, tr('原文', 'Source')),
      ]
        .filter(Boolean)
        .join('')
    const origin = (x) =>
      x.actor === 'Pilot'
        ? `<small class="refPilot" title="${tr('助手补充，点击核对原文', 'Added by Pilot. Click to check the source.')}">${tr('助手补充', 'Added by Pilot')}</small>`
        : ''
    function bibliographyOrigin(x) {
      if (x.actor === 'Pilot' && !x.edited) return origin(x)
      const label = x.edited
        ? tr('人工校正', 'Corrected')
        : x.manual
          ? tr('手工补录', 'Manual entry')
          : x.bibfile || tr('原文解析', 'From source')
      return `<small class="refBibSource">${esc(label)}</small>`
    }
    function annotation({ actor, field, value, key, before }) {
      const who = actor === 'user' ? tr('我', 'Me') : esc(actor)
      if (field === 'bibliography' && !value)
        return `<p><small>${who} ${tr('已清空补充参考文献', 'Cleared additional references')}</small></p>`
      const action = labels[field] || esc(field)
      if (key && typeof before === 'string') {
        const text = (s) => mathText(s.startsWith('[' + key + '] ') ? s.slice(key.length + 3) : s)
        const old = before === value ? '' : `<small>${text(before)} → </small>`
        return `<p><small>${who} ${action} [${esc(key)}]</small><br>${old}${text(value)}</p>`
      }
      return `<p><small>${who} ${action}</small><br>${mathText(Array.isArray(value) ? value.join(', ') : value)}</p>`
    }
    function metadata() {
      const info = [
        documentKinds.get(doc.kind) || doc.kind,
        sources[file?.role || doc.source],
        fileLabel(doc, file),
      ]
        .filter(Boolean)
        .join(' ')
      const linked = bib.filter((e) => e.doc && !e.metadataOnly).length
      const source = !file
        ? tr('仅题录', 'Metadata only')
        : file.size
          ? [
              file.pages && file.pages + tr(' 页', file.pages === 1 ? ' page' : ' pages'),
              file.size.toLocaleString() + tr(' 字符', ' characters'),
            ]
              .filter(Boolean)
              .join(' ')
          : tr('未提取到正文', 'No text extracted')
      const note = {
        pending: tr('待解析', 'Pending'),
        failed: doc.status === 'failed' ? '' : tr('解析失败', 'Parsing failed'),
        partial: tr('索引已截断', 'Index truncated'),
      }[file?.status]
      const metric = (
        key,
        value,
        description = '',
      ) => `<button class="refMetric" data-refs="page" value="${key}" title="${description || pages[key]}">
        <span>${pages[key]}</span><span>${value}</span>${ic('next', 14)}</button>`
      return `<div class="refRow"><small>${esc(info)}</small>${btn('edit', tr('编辑信息', 'Edit details'), 'pencil')}</div>
        <div class="refLinks">${links(doc)}</div>
        <div class="refMetrics">
          ${metric('text', source)}
          ${metric('math', math.length ? math.length + tr(' 项', math.length === 1 ? ' item' : ' items') : '—')}
          ${metric('bibliography', bib.length ? tr('已收录 ', 'In library ') + linked + ' / ' + bib.length : '—', tr('已关联本地正文的条目数 / 参考文献总数', 'Entries linked to local full text / total references'))}
        </div>
        ${note ? `<small data-state="${file.status}">${note}</small>` : ''}
        <div class="refRow">${btn('auto', file?.status === 'failed' ? tr('重新解析', 'Parse again') : tr('自动解析', 'Auto-parse'), 'regenerate')}${btn('deep', tr('助手深度解析', 'Analyze with Pilot'), 'chat')}</div>
        ${doc.summary ? `<h3>${tr('摘要', 'Abstract')}</h3><p>${mathText(doc.summary)}</p>` : ''}
        ${doc.annotations.length ? `<h3>${tr('补充记录', 'Updates')}</h3>${doc.annotations.map(annotation).join('')}` : ''}`
    }
    function bodyHit(m, terms) {
      // Locate the hit in the bounded source excerpt, before formatting any math.
      if (!terms.length) return
      for (const [preview, start] of [
        [m.bodyPreview, m.bodyLine],
        [m.preview, m.line],
      ]) {
        if (!preview) continue
        const lines = preview.split('\n')
        for (const term of terms) {
          const i = lines.findIndex((s) => fold(s).includes(term))
          if (i !== -1)
            return {
              line: (start ?? m.line) + i,
              query: pdfPattern(term, 'iu').exec(lines[i])?.[0] || term,
              text: lines[i],
            }
        }
      }
    }
    // Resolve only visible English titles from this exact PDF. The stored
    // index (which can be shared by different originals) stays untouched.
    const titles = new Map()
    let titleObserver
    function observeTitles() {
      if (!usePDF || page !== 'math' || !globalThis.IntersectionObserver) return
      const visible = root.querySelectorAll('[data-word-title]')
      if (!visible.length) return
      if (!titleObserver) return original()
      for (const el of visible) titleObserver.observe(el)
    }
    function onWords(resolve, signal) {
      if (!globalThis.IntersectionObserver) return
      titleObserver = new IntersectionObserver(async (entries, observer) => {
        for (const { target, isIntersecting } of entries) {
          if (!isIntersecting || !target.isConnected || page !== 'math' || signal.aborted) continue
          observer.unobserve(target)
          const m = math[target.dataset.wordTitle]
          const title = await resolve(m.page, m.title)
          if (!title || signal.aborted) continue
          titles.set(m, title)
          if (target.isConnected && title !== m.title) target.innerHTML = marker(input.value, esc)(title)
        }
      })
      signal.addEventListener('abort', () => titleObserver.disconnect(), { once: true })
      observeTitles()
    }
    function indexRows(q) {
      const target = statementTarget(q, math)
      const tokens = target ? [] : words(q),
        hl = target ? esc : marker(q, esc)
      const at = (line, page) =>
        (page ? tr('第 ' + page + ' 页', 'Page ' + page + ' ') : '') + tr('第 ', 'L') + line + tr(' 行', '')
      const proofLink = (m, index) => {
        if (m.proofs?.length > 1) {
          const open = place?.proofs?.includes(m.line) ? 'open' : ''
          return `<details data-proof="${esc(m.line)}" ${open}><summary>${m.proofs.length}${tr(' 段证明', ' proofs')}${ic('next', 12)}</summary>
            ${m.proofs.map(({ start }) => btn('line', esc(at(start)), '', start)).join('')}</details>`
        }
        return m.proof
          ? btn(
              'proof',
              `<span title="${esc(at(m.proof, m.proofPage))}">${tr('证明', 'Proof')}</span>`,
              '',
              index,
            )
          : ''
      }
      const rows = math
        .map((m, index) => {
          const name = [types[m.kind] || m.kind, m.number].filter(Boolean).join(' ')
          const title = titles.get(m) || m.title
          let completion = false
          if (target) {
            if (m.kind !== target.kind || fold(m.number) !== target.number) return ''
          } else if (!matches(tokens, name, m.kind, title, m.title, m.label, m.preview, m.bodyPreview)) {
            if (!m.completion || !matches(tokens, m.completionTitle)) return ''
            completion = true
          }
          const rest = [
            usePDF &&
            m.page &&
            title &&
            !titles.has(m) &&
            /^[a-zA-Z ]+$/.test(title) &&
            /[a-zA-Z]{6}/.test(title)
              ? '<span data-word-title="' + index + '">' + hl(title) + '</span>'
              : title && mathText(notation(title), hl, true),
            m.label && `<small>${hl(m.label)}</small>`,
            origin(m),
          ].filter(Boolean)
          const preview = m.bodyPreview ?? m.preview
          const hit =
            tokens.length &&
            bodyHit(
              m,
              tokens.filter((t) => !matches([t], name, m.kind, title, m.title, m.label)),
            )
          if (hit)
            rest.push(
              '<small>' + mathExcerpt(notation(hit.text), [fold(hit.query)], hl, null, 26) + '</small>',
            )
          else if (!m.title && preview)
            rest.unshift(`<small>${mathText(mathSummary(notation(preview), 140), hl, true)}</small>`)
          const jumpLine = completion ? m.completion : (hit?.line ?? m.line)
          const location = esc(at(jumpLine, completion ? m.completionPage : m.page))
          const query = hit && !completion ? ' data-query="' + esc(hit.query) + '"' : ''
          if (completion) {
            // Only a bound heading has known word boundaries. Preserve the source for navigation.
            const heading = m.completionTitle.replace(
              /^(completion|conclusion)\s*(of)\s*(?:(the)?\s*(proof)\s*(of)\s*)?([a-z]+)\s*(?=\d)/i,
              (_, start, of, the, proof, secondOf, kind) =>
                [start, of, the, proof, secondOf, kind].filter(Boolean).join(' ') + ' ',
            )
            rest.push('<small>' + hl(heading) + '</small>')
          }
          const ending = m.completion
            ? btn(
                'completion',
                '<span title="' +
                  esc(at(m.completion, m.completionPage)) +
                  '">' +
                  tr('证明收尾', 'Proof ending') +
                  '</span>',
                '',
                index,
              )
            : ''
          const label = target ? '<mark>' + esc(name) + '</mark>' : hl(name)
          return `<div class="refMath" title="${location}"${query}>${btn('line', `<span>${label}</span><span>${rest.join(' ')}</span>${m.page ? '<small>' + location + '</small>' : ''}`, '', jumpLine, 'refEntry')}
          ${proofLink(m, index)}${ending}</div>`
        })
        .join('')
      const indexedLines = new Set(math.flatMap((entry) => [entry.line, entry.completion]))
      const headings = sections
        .filter(([n, s]) => !target && !indexedLines.has(n) && s.trim() && matches(tokens, s))
        .map(([n, s]) =>
          btn(
            'line',
            `<small>${esc(at(n, sectionPages[n]))}</small><span>${hl(s)}</span>`,
            '',
            n,
            'refEntry',
          ),
        )
        .join('')
      const empty = q
        ? tr('没有匹配的数学条目', 'No matching statements')
        : file?.status === 'pending'
          ? tr('尚未解析', 'Not parsed yet')
          : file?.status === 'failed'
            ? tr('解析失败', 'Parsing failed')
            : tr('未发现数学条目', 'No mathematical statements found')
      const alternatives =
        !rows && !q
          ? files
              .map((other, i) => {
                const count = doc.index?.[other.digest]?.math?.length
                return count && other.digest !== digest
                  ? btn(
                      'indexed',
                      metaLine([fileLabel(doc, other), count + tr(' 项数学索引', ' statements')]),
                      'book',
                      i,
                      'refLink',
                    )
                  : ''
              })
              .join('')
          : ''
      const notice = !rows ? `<p class="refIndexEmpty" role="status">${empty}</p>` + alternatives : ''
      return (
        (rows || notice) +
        (headings
          ? `<details ${q || !rows ? 'open' : ''}><summary>${tr('目录与标签', 'Contents and labels')}</summary>${headings}</details>`
          : '')
      )
    }
    async function matchSource(x, added) {
      let version = libraryVersion()
      const loadOptions = () =>
        api('list', x.match_key && !x.doc && !added ? { match_source: id, match_key: x.match_key } : {})
      const initial = await loadOptions()
      if (!root.isConnected || modal.open) return
      let options, duplicate, editions, peer
      let expected = x.doc || ''
      let changed = false
      dialog(
        tr('匹配本项目资料', 'Match a project source'),
        `<p class="refMatchEntry">${mathText(bibliographyText(notation(x.text || x.title || ''), x), esc, true)}</p>${search('refMatchQuery', tr('搜索标题、文件名、作者或编号', 'Search title, filename, author or ID'))}<div id="refMatches"></div>`,
        tr('保存', 'Save'),
        async (data) => {
          const target = data.get('target')
          if (target === null) throw Error(tr('请选择资料', 'Select a source'))
          const ref = x.manual ? { entry: x.text } : { match_key: x.match_key }
          const result = await api('match', { id, ...ref, target, expected_target: expected })
          if (result.conflict) {
            expected = result.current
            changed = true
            if (expected && !editions.has(expected)) {
              version = null
              await field.refresh()
            }
            renderOptions()
            updateLinks()
            return false
          }
          if (result.updated || target !== expected) return updateLinks
        },
      )
      const field = $('refMatchQuery')
      const form = $('refForm')
      const save = form.querySelector('.primary')
      const list = $('refMatches')
      const message = form.querySelector('.spaceError')
      // Filtering must neither dismiss a conflict nor implicitly confirm a replacement.
      form.oninput = null
      field.onkeydown = (e) => {
        if (changed && e.key === 'Enter' && !e.isComposing) e.preventDefault()
      }
      const sync = () => {
        const review = changed && chosen != null && chosen !== expected
        const missing = review && expected && !editions.has(expected)
        save.disabled = !!missing || !list.querySelector('input:checked')
        save.dataset.action = !review
          ? tr('保存', 'Save')
          : chosen
            ? tr('确认替换', 'Replace')
            : tr('确认解除', 'Unlink')
        save.textContent = save.dataset.action
        message.classList.toggle('refReview', review)
        if (chosen === null)
          message.textContent = tr('资料已移除，请重新选择', 'Source removed. Choose another.')
        else if (missing)
          message.textContent = tr(
            '当前资料不可用，请重新打开匹配',
            'Current source unavailable. Reopen the match.',
          )
        else if (review) {
          const current = editions.get(expected)?.label || tr('已解除匹配', 'Unlinked')
          const next = editions.get(chosen)?.label || tr('解除匹配', 'Unlink')
          message.textContent =
            tr('匹配已更改\n当前 ', 'Match changed\nCurrent ') +
            current +
            '\n' +
            tr('将改为 ', 'Replace with ') +
            next
        } else message.textContent = ''
      }
      let chosen = added || x.doc || undefined
      list.onchange = (e) => {
        chosen = e.target.value
        sync()
      }
      function renderOptions() {
        const terms = words(field.value)
        const item = (key, title, by = []) =>
          `<label><input type="radio" name="target" value="${esc(key)}" ${key === chosen ? 'checked' : ''}><span>${esc(title)}<small>${metaLine(by)}</small></span>${key && key === expected ? `<small class="refCurrent">${tr('当前', 'Current')}</small>` : ''}</label>`
        list.innerHTML =
          (expected && !terms.length ? item('', tr('解除匹配', 'Unlink')) : '') +
          (options
            .filter((d) =>
              matches(
                terms,
                d.id,
                d.title,
                d.authors,
                d.doi,
                d.arxiv,
                ...d.files.flatMap((f) => [f.name, f.sourceName, f.label, f.caption]),
              ),
            )
            .map((d) =>
              item(d.id, displayTitle(d), [
                d.id === added
                  ? tr('刚添加', 'Just added')
                  : d.id === peer?.id
                    ? tr('同稿 ', 'Matched in ') + format(peer) + tr(' 已匹配', ' version')
                    : d.id === x.candidate && d.id !== expected
                      ? tr('题录匹配', 'Metadata match')
                      : '',
                ...editions.get(d.id).tag,
                d.authors.join(', '),
                d.doi || d.arxiv,
                ...(duplicate(d) || terms.length
                  ? fileOrigins(d, d.files, false)
                  : [d.files.map(format).join(' / ')]),
              ]),
            )
            .join('') ||
            blank(
              options.length
                ? tr('没有匹配的资料，请清空搜索', 'No matches. Clear the search.')
                : tr('请先添加其他资料', 'Add another source first'),
            ))
        sync()
      }
      function setOptions({ items, suggestion }) {
        peer = suggestion
        const suggest = added || peer?.id || x.candidate
        options = items
          .filter((d) => d.id !== id)
          .sort((a, b) => Number(b.id === suggest) - Number(a.id === suggest))
        duplicate = duplicateTitles(options)
        editions = matchLabels(options)
        if (chosen && !editions.has(chosen)) chosen = null
        const top = form.querySelector('.spaceBody').scrollTop
        renderOptions()
        form.querySelector('.spaceBody').scrollTop = top
      }
      // Use the reader's existing library invalidation, never a request per keystroke.
      field.refresh = field.onfocus = async () => {
        const next = libraryVersion()
        if (!modal.open || !field.isConnected || next === version) return
        version = next
        try {
          const result = await loadOptions()
          if (modal.open && field.isConnected && version === next) setOptions(result)
        } catch (e) {
          if (version !== next) return
          version = null
          form.querySelector('.spaceError').textContent = e.message
        }
      }
      field.oninput = () => {
        renderOptions()
        field.refresh()
      }
      setOptions(initial)
      field.refresh()
    }
    function openMatch(x) {
      const label = x.metadataOnly ? tr('仅题录', 'Metadata only') : tr('已收录', 'In library')
      const hint = matched.get(x.doc.split('~').at(-1))?.hint
      if (!hint) return btn('open', label, 'book', x.doc)
      const name = [label, x.key, hint].filter(Boolean).join('\n')
      return `<button type="button" class="subtle" data-refs="open" value="${esc(x.doc)}" aria-label="${esc(name)}" data-ref-hint="${esc(hint)}">${ic('book', 15)}${label}</button>`
    }
    function bibRows(q) {
      const { accepts, hl } = bibliographyQuery(q, esc)
      const external = doc.index?.[digest]?.external
      const pending = external?.missing.length
      const prompt =
        pending || (external && bib.some((e) => e.bibfile))
          ? `<div class="refRow refExternal">
          <small title="${esc(external.missing.join(', '))}">${esc(external.files.join(', '))}${pending ? '<br>' + pending + tr(' 个引用待解析', ' unresolved citations') : ''}</small>
          <input type="file" hidden accept=".bib">
          ${btn('bibfile', pending ? tr('补充书目', 'Add bibliography') : tr('重选书目', 'Replace bibliography'), 'attach')}</div>`
          : ''
      const results = bib
        .map((x, i) => {
          if (!accepts(x)) return ''
          const citation = mathText(bibliographyText(notation(x.text || x.title || ''), x), hl, true)
          return `<div class="refBib">${x.line ? btn('line', citation, '', x.line, 'refOption') : citation}
          <div class="refLinks">${bibliographyOrigin(x)}${links(x)}
          ${x.doc ? openMatch(x) : btn('resolve', tr('添加', 'Add'), 'plus', i)}
          ${(x.manual || x.match_key) && !all ? btn('match', x.doc ? tr('更改匹配', 'Change match') : tr('匹配本项目', 'Match locally'), 'link', i) : ''}</div></div>`
        })
        .join('')
      return (
        prompt +
        (results ||
          (q
            ? blank(tr('没有匹配的文献', 'No matching references'))
            : prompt
              ? ''
              : blank(tr('暂无参考文献', 'No bibliography'))))
      )
    }
    function attachBibliography(button) {
      const picker = button.parentElement.querySelector('input')
      const supplement = !!doc.index[digest].external.missing.length
      const run = current()
      const active = () =>
        root.isConnected && root.refresh === updateLinks && current() === run && view().through == null
      picker.onchange = async () => {
        const source = picker.files[0]
        picker.value = ''
        if (!source || !active() || page !== 'bibliography') return
        button.disabled = true
        try {
          const { name, content: text } = await bibliographyFile(source)
          if (!active() || page !== 'bibliography') return
          if (!doc.index[digest].external.files.some((f) => f.split('/').pop() === name))
            throw new Error(tr('请选择 TeX 声明的书目文件', 'Choose the bibliography named in the TeX file'))
          const payload = { id, digest, name, text }
          async function save(selection) {
            if (!active()) return
            const result = await api('bibfile', { ...payload, ...selection }, run)
            if (!active()) return
            cache = null
            if (result.id !== id) restore(id, result.id)
            else await root.refresh()
            const counts = [
              result.added && tr('新增 ', 'Added ') + result.added,
              result.updated && tr('更新 ', 'Updated ') + result.updated,
            ].filter(Boolean)
            toast(counts.join(tr('，', ', ')) || tr('书目无变化', 'No changes'))
          }
          if (!doc.bibliographyReview) {
            if (bib.some((e) => e.bibfile)) throw new Error(upgradeBibliography)
            return await save()
          }
          async function inspect() {
            const preview = await api('bibpreview', payload, run)
            if (!preview.revision || !Array.isArray(preview.changes) || !Array.isArray(preview.keys))
              throw new Error(upgradeBibliography)
            return preview
          }
          let preview = await inspect()
          if (!active() || page !== 'bibliography' || modal.open) return
          if (!preview.changes.length) return toast(tr('书目无变化', 'No changes'))
          if (!preview.changes.some((c) => c.before))
            return await save({ keys: preview.keys, revision: preview.revision })
          const review = () => reviewBibliography(esc, preview, { supplement })
          const apply = tr('确认更新', 'Apply changes')
          const keep = tr('保留原书目', 'Keep bibliography')
          dialog(
            tr('核对书目', 'Review bibliography'),
            review(),
            apply,
            async () => {
              if (!preview) {
                preview = await inspect()
                if (!preview.changes.length) return () => root.refresh()
                form.querySelector('.spaceBody').innerHTML = review()
                form.onchange()
                return false
              }
              const selection = reviewedBibliography(form, preview)
              if (!selection.valid) return false
              if (!selection.payload.keys.length) return
              try {
                await save(selection.payload)
              } catch (e) {
                // A failed write may mean the reviewed snapshot is stale. Never replay it blindly.
                preview = null
                form.querySelector('.refBibReview').inert = true
                primary.dataset.action = tr('重新核对', 'Review again')
                throw e
              }
            },
            'bibliography',
          )
          const form = $('refForm')
          const primary = form.querySelector('.primary')
          form.onchange = (e) => {
            const ack = form.querySelector('[data-bib-ack]')
            if (ack && e?.target.matches('[data-bib-key]')) ack.checked = false
            const { valid, label } = reviewedBibliography(form, preview)
            primary.disabled = !valid
            primary.dataset.action = primary.textContent = label || keep
          }
          form.onchange()
        } catch (e) {
          if (active()) toast(e.message)
        } finally {
          button.disabled = false
        }
      }
      picker.click()
    }
    const citationStart = (place?.end || line) > 180 ? Math.max(1, line - 6) : 1
    let page,
      seq = 0,
      timer,
      limit = 1,
      start = place?.start || citationStart,
      locate = line > 1 && place?.top == null,
      prev = [],
      next
    root.position = () => ({
      page,
      q: input.value,
      top: sheet.scrollTop,
      start,
      end: place?.end,
      target: place?.target,
      digest,
      raw: usePDF ? file.raw : undefined,
      details: root.querySelector('[data-doc=math] > details')?.open,
      proofs: [...root.querySelectorAll('details[data-proof][open]')].map((el) => Number(el.dataset.proof)),
      label: tr('返回', 'Back to ') + (page === 'pdf' ? 'PDF' : pages[page]),
    })
    function openLine(n, target) {
      const link = sourceKey(doc, { digest, line: n }, usePDF ? file : null)
      openSheet('references', link, {
        link: true,
        reference: usePDF ? { page: 'pdf', raw: file.raw, target } : { page: 'text', target },
      })
    }
    async function read(args, offset = 0) {
      const ticket = ++seq
      clearTimeout(timer)
      if (!file?.size) {
        input.disabled = true
        text.innerHTML =
          blank(tr('暂无可检索的正文', 'No searchable text')) +
          btn('edit', tr('补充正文', 'Add text'), 'pencil')
        return
      }
      try {
        const result = await api('read', { id, digest, raw: usePDF ? file.raw : undefined, ...args })
        if (!root.isConnected || ticket !== seq) return
        if (usePDF && args.query && result.wordCandidates && !result.matches.length) {
          const confirm = await original()
          const current = () => root.isConnected && ticket === seq
          const verified = await confirm?.(result.wordCandidates, args.query, current)
          if (!current()) return
          if (verified) {
            result.matches = verified
            result.matchCount = verified.length
          }
        }
        limit = result.lines
        const rows = result.excerpt || result.matches.map((m) => [m.line, m.text, m.end, m.extracted])
        const phrase = args.query || '',
          targetMarker = !phrase && place?.target?.query && marker(place.target.query, esc),
          basic = marker(phrase || query, esc),
          hl =
            file.fmt === 'tex'
              ? texMarker(phrase || query, esc, basic)
              : phrase
                ? (s, extracted) => pdfMarker(s, extracted || phrase, basic)
                : basic
        const first = rows[0]?.[0],
          last = rows.at(-1)?.[0]
        // An unusually long preceding line may have consumed the whole page.
        if (locate && !phrase && last < line && first < line) return read({ start: line })
        if (first && !phrase) start = first
        next = result.next_cursor
          ? { ...args, cursor: result.next_cursor }
          : !phrase && last < limit
            ? { start: last + 1 }
            : null
        const count =
          phrase && result.matchCount != null
            ? metaLine([
                tr(`命中 ${result.matchCount} 行`, `${result.matchCount} matching lines`),
                next || offset
                  ? tr(
                      `显示 ${offset + 1}–${offset + rows.length}`,
                      `Showing ${offset + 1}–${offset + rows.length}`,
                    )
                  : '',
              ])
            : first + '–' + last + ' / ' + limit + tr(' 行', ' lines')
        const citeLine = !phrase && line >= first && line <= last ? line : start
        location.innerHTML = `<small role="status">${first ? count : tr('未找到匹配内容', 'No matches')}</small><span></span>`
        if (prev.length || (!phrase && first > 1))
          location.insertAdjacentHTML('afterbegin', btn('prev', tr('上一页', 'Previous page'), 'prev'))
        const paging = next ? btn('next', tr('下一页', 'Next page'), 'next') : ''
        text.innerHTML =
          rows
            .map(([n, s, end, extracted]) =>
              phrase
                ? btn(
                    usePDF ? 'hit' : 'line',
                    `<small>${end ? n + '–' + end : n}</small><span>${hl(s, extracted)}</span>`,
                    '',
                    n,
                    'refEntry',
                  )
                : `<div class="refLine" ${n >= line && n <= (place?.end || line) ? 'data-cited' : ''}>${all ? `<small>${n}</small>` : `<button value="${n}">${n}</button>`}<span>${n === line && targetMarker ? targetMarker(s) : hl(s)}</span></div>`,
            )
            .join('') + paging
        let enabled
        root.updateCiting = () => {
          if (all || !first || enabled === canCite()) return
          enabled = canCite()
          hint.hidden = enabled || !line || !!phrase || page !== 'text'
          hint.textContent = hint.hidden ? '' : citeHint
          location.querySelector('span').innerHTML = enabled
            ? btn('cite', tr('关联命题', 'Link claim'), 'link', citeLine)
            : hint.hidden
              ? `<small>${citeHint}</small>`
              : ''
          for (const b of text.querySelectorAll('.refLine button')) {
            b.dataset.refs = enabled ? 'cite' : 'line'
            b.title =
              (enabled ? tr('引用第', 'Cite line') : tr('定位第', 'Go to line')) +
              ' ' +
              b.value +
              tr(' 行', '')
          }
        }
        root.updateCiting()
        if (locate && !phrase) {
          locate = false
          const anchor = text.querySelector('[data-cited]')
          if (anchor)
            sheet.scrollTop += anchor.getBoundingClientRect().top - nav.getBoundingClientRect().bottom - 32
        }
        location.onclick = text.onclick = (e) => {
          const button = e.target.closest('button')
          const op = button?.dataset.refs
          if (op === 'hit') {
            // Use the rendered result, even if a new search is still pending.
            const hit = result.matches.find((m) => m.line === Number(button.value))
            openLine(hit.line, { query: hit.matchedQuery || phrase, context: hit.text })
          }
          if (op === 'next') {
            prev.push([args, offset])
            read(next, offset + rows.length)
            jump()
          }
          if (op === 'prev') {
            read(...(prev.pop() || [{ start: Math.max(1, first - 120) }]))
            jump()
          }
        }
      } catch (e) {
        if (ticket === seq) text.innerHTML = blank(esc(e.message))
      }
    }
    async function original() {
      const viewer = root.querySelector('[data-doc=pdf]')
      if (viewer.wordSearch) return viewer.wordSearch
      const run = current()
      viewer.innerHTML = blank(tr('正在读取原件…', 'Opening PDF…'))
      try {
        const { readPDF } = await import('./pdf_reader.js')
        if (!viewer.isConnected || run !== current()) return
        if (viewer.wordSearch) return viewer.wordSearch
        const params = { id, digest, raw: file.raw }
        readPDF(viewer, {
          doc,
          onWords,
          file,
          run,
          line,
          end: place?.end,
          target: place?.target,
          ic,
          esc,
          toast,
          read: (args) => api('read', { ...params, ...args, pdf: true }, run),
          download: () => download({ action: 'original', ...params, run }),
          openText: (n) => {
            start = n
            change('text')
            jump()
          },
          openDetails: () => change('meta'),
        })
        return viewer.wordSearch
      } catch {
        viewer.replaceChildren()
        if (viewer.isConnected && page === 'pdf') change('text')
      }
    }
    function render(q = '') {
      titleObserver?.disconnect()
      if (page === 'pdf') return original()
      if (page === 'text') {
        if (usePDF) root.querySelector('.refDetails').hidden = !!q
        prev = []
        read(q ? { query: q } : { start })
        return
      }
      root.querySelector(`[data-doc="${page}"]`).innerHTML =
        page === 'math' ? indexRows(q) : page === 'bibliography' ? bibRows(q) : metadata()
      observeTitles()
    }
    function updateHeading() {
      const title = notation(displayTitle(doc))
      const pages = file?.pages ? file.pages + tr(' 页', file.pages === 1 ? ' page' : ' pages') : ''
      root.heading =
        usePDF && (page === 'math' || page === 'bibliography')
          ? `<span class="refHeading" tabindex="0" data-ref-hint="${esc(title)}"><span class="refCut">${mathText(title, esc, true)}</span>${pages ? `<small>${pages}</small>` : ''}</span>`
          : ''
      set('heading', ic('book', 19) + (root.heading || tr('文献库', 'Papers')))
    }
    function change(k, q = '') {
      hint.hidden = true
      const sticky = page && page !== 'pdf' && offset() < 0
      page = k
      updateHeading()
      input.value = q
      input.disabled = false
      clearTimeout(timer)
      ++seq
      input.placeholder = tr('搜索', 'Search ') + (pages[k] || 'PDF') + '…'
      input.setAttribute('aria-label', tr('搜索', 'Search ') + (pages[k] || 'PDF'))
      input.parentElement.hidden = k === 'meta' || k === 'pdf'
      nav
        .querySelectorAll('button')
        .forEach((el) => el.setAttribute('aria-pressed', el.value === (page === 'pdf' ? 'text' : page)))
      root.querySelector('.refDetails').hidden = usePDF && k !== 'meta' && k !== 'text'
      root.querySelectorAll('[data-doc]').forEach((el) => (el.hidden = el.dataset.doc !== page))
      render(q)
      if (sticky && page !== 'pdf') jump()
    }
    input.oninput = (e) => {
      clearTimeout(timer)
      ++seq
      if (!e.isComposing)
        timer = setTimeout(() => {
          if (!root.isConnected) return
          const q = input.value.trim()
          if (!q && page === 'text' && line > 1) {
            start = citationStart
            locate = true
          }
          render(q)
        }, 180)
    }
    root.onclick = async (e) => {
      const b = e.target.closest('button[data-refs]')
      if (!b) return
      const op = b.dataset.refs,
        k = b.value
      try {
        if (op === 'page') change(k === 'text' && usePDF ? 'pdf' : k)
        if (op === 'assign') manage(doc)
        if (op === 'more') options(b, doc)
        if (op === 'edit') edit(doc)
        if (op === 'auto' || op === 'deep') parse([id], op === 'deep')
        if (op === 'upload') add('', doc)
        if (op === 'bibfile') attachBibliography(b)
        if (op === 'line') {
          const query = b.parentElement.dataset.query
          openLine(Number(k), query ? { query } : undefined)
        }
        if (op === 'proof') openLine(math[k].proof, { proofOffset: math[k].proofOffset })
        if (op === 'completion') openLine(math[k].completion)
        if (op === 'cite') cite(doc, file, Number(k), limit)
        if (op === 'indexed') {
          const other = files[k]
          openSheet('references', locationKey(id, { digest: other.digest, line: 1 }), {
            link: true,
            reference: { page: 'math', raw: other.raw },
          })
        }
        if (op === 'file') {
          if (pdfFile(files[k])) {
            if (files[k] === file && usePDF) return change('pdf')
            visit(
              sourceKey(
                doc,
                { digest: files[k].digest, line: files[k] === file && start > 1 ? start : 0 },
                files[k],
              ),
            )
          } else reload(locationKey(id, { digest: files[k].digest, line: 1 }))
        }
        if (op === 'match') await matchSource(bib[k])
        if (op === 'resolve') {
          const x = bib[k]
          add(x.arxiv || x.doi || x.url || x.title || x.text, null, (docs) => {
            cache = null
            if (!root.isConnected) return
            if (!all && (x.manual || x.match_key))
              return matchSource(x, docs.length === 1 ? docs[0].id : null).catch((e) => toast(e.message))
            restore(id)
          })
        }
        if (op === 'download')
          await download({ action: 'original', id, digest, raw: file.raw, run: current() })
        if (op === 'unlink') {
          await api('unlink', { id, ...doc.citations[k] })
          if (b.isConnected) restore(id)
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
      const place = root.position()
      api('detail', { id, previews: true })
        .then((updated) => {
          if (root.isConnected && route?.split(':')[0] === id) reader(root, updated, file, line, place)
        })
        .catch((e) => toast(e.message))
    }
    change(place?.page === 'pdf' && !usePDF ? 'text' : place?.page || (file ? 'text' : 'meta'), place?.q)
    if (place?.details) {
      const details = root.querySelector('[data-doc=math] > details')
      if (details) details.open = true
    }
    if (place?.top != null) sheet.scrollTop = place.top
    else if (line > 1 && page !== 'pdf') jump()
    let refreshId = 0
    async function updateLinks(retry = true) {
      if (!root.isConnected || root.refresh !== updateLinks) return
      clearTimeout(root.refTimer)
      const ticket = ++refreshId
      root.libraryVersion = libraryVersion()
      $('refMatchQuery')?.refresh?.()
      try {
        const fresh = await api('detail', { id, previews: true })
        if (!root.isConnected || root.refresh !== updateLinks || ticket !== refreshId) return
        if (doc.parsing && !fresh.parsing) return reader(root, fresh, file, line, root.position())
        const top = sheet.scrollTop
        doc = fresh
        bib = entries()
        matched = matchLabels(doc.matchedSources || [])
        updateHeading()
        // Keep citation indices in sync, leaving the original and any pending form mounted.
        root.querySelector('.refDetails').innerHTML = header()
        if (page === 'meta' || page === 'bibliography') render(input.value.trim())
        sheet.scrollTop = top
        if (doc.resolving || doc.parsing) watch(root, updateLinks)
      } catch {
        if (retry && root.isConnected && root.refresh === updateLinks && ticket === refreshId)
          watch(root, () => updateLinks(false))
      }
    }
    root.refresh = updateLinks
    if (root.libraryVersion !== libraryVersion()) updateLinks()
    else if (doc.resolving || doc.parsing) watch(root, updateLinks)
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
  return {
    mount,
    heading: (key) => scope === current() && route === key && $('refRoot')?.heading,
    openPaper,
    position: () => $('refRoot')?.position?.(),
    citations,
    attached: (thread, items) => api('attached', { thread, items }),
    attach,
    add,
    amend: (text, original, proposal) => amend(shared, text, original, undefined, proposal),
    earlierProofs: () => earlierProofs(shared),
    claim: (key) => earlierProofs(shared, key),
    history: (version, goal) => amend(shared, '', '', { version, goal }),
  }
}
