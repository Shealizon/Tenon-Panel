import { metaLine, apiFetch, t } from './i18n.js'
// An import stays in the library or project where it began. Each entry commits separately, so a failed
// download never rolls back a sibling or forces successful files to re-upload.
import { attachmentDigest, formats, fileError, isPDF, readFiles, sizeLabel } from './studio.js'
import { localDay, time } from './model.js'
import { mathText } from './math.js'
import { fold } from './search.js'

async function upload(file) {
  const error = fileError([file])
  if (error) throw new Error(error)
  if (!isPDF(file)) return (await readFiles([file]))[0]
  const res = await apiFetch('/api/references/pdf', {
    method: 'POST',
    headers: { 'Content-Type': 'application/pdf' },
    body: file,
  })
  const { error: reason, origin, content } = await res.json()
  if (!res.ok) throw new Error(reason || t('PDF 读取失败', 'Could not read PDF'))
  return { name: file.name + '.txt', origin, content }
}

const isBib = (f) => /\.(bib|ris)$/i.test(f.name)
const fileInfo = (file) => {
  const date = file.lastModified
  const parent = file.webkitRelativePath?.split('/').at(-2)
  return [parent, sizeLabel(file.size), date && localDay(date) + ' ' + time(date).slice(0, 5)].filter(Boolean)
}
// Only read the start of a text file when two versions would look identical.
async function heading(file) {
  if (isPDF(file)) return ''
  const text = await file.slice(0, 32768).text()
  const name = text.match(/^[ \t]*(?:#\s+|\\title\s*(?:\[[^\]]*\])?\s*\{)([^\r\n]+)/m)?.[1] || ''
  return name.replace(/\}.*$/, '').trim().slice(0, 160)
}
async function duplicate(rows, row) {
  for (const other of rows) {
    if (other.file?.name !== row.file.name || other.invalid) continue
    const sameInfo = JSON.stringify(fileInfo(other.file)) === JSON.stringify(fileInfo(row.file))
    if (!sameInfo && other.file.size !== row.file.size) continue
    other.hash ??= await attachmentDigest(other.file)
    row.hash ??= await attachmentDigest(row.file)
    if (other.hash === row.hash) return true
    if (sameInfo) {
      other.heading ??= await heading(other.file)
      row.heading ??= await heading(row.file)
    }
  }
  return false
}

function versions(rows, labels = rows.map((r) => r.heading)) {
  const details = rows.map((r, i) => [labels[i], ...fileInfo(r.file)].filter(Boolean))
  const keys = details.map((fields) => JSON.stringify(fields))
  return details.map((fields, i) => {
    const hash = rows[i].hash
    if (!hash || keys.indexOf(keys[i]) === keys.lastIndexOf(keys[i])) return fields
    let n = 8
    while (n < hash.length && rows.some((r, j) => j !== i && r.hash?.startsWith(hash.slice(0, n)))) n += 4
    return [...fields, hash.slice(0, n)]
  })
}

export async function bibliographyFile(file) {
  if (!isBib(file) || file.size > 1024 ** 2)
    throw new Error(t('请选择 1 MiB 以内的书目文件', 'Choose a citation file up to 1 MiB'))
  return (await readFiles([file]))[0]
}

// Use the same Core diff for a batch conflict and a supplement from the reading view.
export function reviewBibliography(esc, { changes }, { selection, supplement = false } = {}) {
  const rows = changes.map(({ key, before, after, edited, linked, reason, restorable }) => {
    const citation = (text) => esc(text.startsWith('[' + key + '] ') ? text.slice(key.length + 3) : text)
    const checked = selection ? selection.has(key) : !edited && (!supplement || !before)
    const action = restorable
      ? t('放弃人工校正并跟随书目', 'Restore the bibliography entry over manual edits')
      : edited
        ? reason === 'ambiguous'
          ? t('引用不唯一，保留原条目', 'Ambiguous citation, keeping entry')
          : reason === 'source'
            ? t('来源不同，保留原条目', 'Different source, keeping entry')
            : t('保留当前条目', 'Keep current entry')
        : before
          ? t('替换', 'Replace')
          : t('新增', 'Add')
    return `<label>
      <input type="checkbox" data-bib-key="${esc(key)}" ${edited && !restorable ? 'disabled' : checked ? 'checked' : ''} ${linked ? 'data-linked' : ''}>
      <span><strong>${esc(key)}</strong> ${metaLine([action, linked ? t('已匹配', 'Matched') : ''])}
      ${before && before !== after ? `<small><b>${t('原题录', 'Current')}</b> ${citation(before)}</small>` : ''}
      <span>${citation(after)}</span></span></label>`
  })
  const ack = changes.some((c) => c.linked && (!c.edited || c.restorable))
    ? `<label class="refBibAck"><input type="checkbox" data-bib-ack>${t('已核对替换后仍与原文献匹配', 'I verified the updated citations still match the same papers')}</label>`
    : ''
  return `<div class="refBibReview">${rows.join('') || t('已关联，无变化', 'Already linked, no changes')}${ack}</div>`
}

export function reviewedBibliography(container, preview) {
  const selected = new Set(
    Array.from(container.querySelectorAll('[data-bib-key]:checked:enabled'), (box) => box.dataset.bibKey),
  )
  const changes = preview.changes.filter((c) => selected.has(c.key))
  const valid = !changes.some((c) => c.linked) || !!container.querySelector('[data-bib-ack]:checked')
  const restore = changes.filter((c) => c.restorable).map((c) => c.key)
  const added = changes.filter((c) => !c.before).length
  const replaced = changes.length - added - restore.length
  const label = [
    added && t('新增 ', 'Add ') + added,
    replaced && t('替换 ', 'Replace ') + replaced,
    restore.length && t('恢复 ', 'Restore ') + restore.length,
  ]
    .filter(Boolean)
    .join(t('，', ', '))
  const changed = new Set(preview.changes.map((c) => c.key))
  const keys =
    changed.size && !selected.size ? [] : preview.keys.filter((key) => !changed.has(key) || selected.has(key))
  const payload = { keys, revision: preview.revision }
  if (restore.length) {
    keys.push(...restore)
    payload.restore_keys = restore
  }
  return { selected, valid, label, payload }
}

// The server caps raw previews at 4000 characters. Never equate two truncated prefixes.
function recordKeys({ text, title, year, authors, arxiv, doi, url }) {
  const byline = JSON.stringify([title, year, authors])
  const id = doi?.toLowerCase()
  const exact = id || arxiv ? JSON.stringify([id, arxiv, url, byline]) : text?.length < 4000 ? text : ''
  const hints = [id, arxiv, title && year && authors?.length && fold(byline)].filter(Boolean)
  return { exact, hints }
}
const isLink = (x) => x.arxiv || /^https:\/\/.*\.pdf($|[?#])/i.test(x.url || '')
const describe = (x) => [x.authors?.join(', '), x.year, x.arxiv || x.doi].filter(Boolean).join(' ')
const statuses = {
  waiting: t('待识别', 'Pending'),
  linked: t('已关联', 'Linked'),
  pending: t('识别中', 'Matching'),
  ready: t('已识别', 'Matched'),
  review: t('待确认', 'Needs confirmation'),
  existing: t('已存在', 'Already added'),
  reused: t('已有正文', 'Existing text'),
  attached: t('已补充原件', 'Original added'),
  failed: t('识别失败', 'No match'),
  adding: t('添加中', 'Adding'),
  done: t('已添加', 'Added'),
}
const queue = (item, status = 'ready', selected = true) => ({
  item,
  status: item.existing && status === 'ready' ? 'existing' : status,
  checked: !item.existing && selected,
})
const title = (x) => x.title || x.arxiv || x.doi || x.url || x.text || ''

function bibVersions({ choices, cited_keys }) {
  const keys = cited_keys || choices.flatMap((c) => c.keys)
  const label = (c, key) => (c.keys.includes(key) ? c.titles.get(key) : '')
  // Prefer a cited key with distinct titles to a citation simply missing from one edition.
  const key =
    keys.find((k) => new Set(choices.map((c) => label(c, k)).filter(Boolean)).size > 1) ||
    keys.find((k) => choices.some((c) => label(c, k) !== label(choices[0], k))) ||
    keys.find((k) => choices.some((c) => label(c, k)))
  const labels = choices.map((c) =>
    key ? '[' + key + '] ' + (label(c, key) || t('无此条目', 'No entry')) : '',
  )
  return key && new Set(labels).size === choices.length
    ? labels
    : versions(choices, labels).map(([first, ...rest]) =>
        rest.length ? first + ' (' + rest.join(t('，', ', ')) + ')' : first,
      )
}

const unresolved = (r) => r.bibError || r.conflicts?.length
const imported = (r) => ['done', 'attached', 'existing'].includes(r.status)
const resultState = (r) => (r.status === 'existing' && r.file ? 'reused' : r.status)
const unchanged = t('书目未更新', 'Bibliography unchanged')
function associations(list) {
  return [
    ['added', t('新增关联', 'New links')],
    ['updated', t('更新关联', 'Updated links')],
    ['linked', t('已关联', 'Already linked')],
  ].flatMap(([key, label]) => {
    const n = list.reduce((sum, r) => sum + (r[key] || 0), 0)
    return n ? [label + ' ' + n] : []
  })
}
function summary(list) {
  const stats = []
  for (const state of ['pending', 'done', 'attached', 'reused', 'existing', 'review', 'failed']) {
    const n = list.filter((r) => resultState(r) === state).length
    if (n) stats.push((state === 'failed' ? t('失败', 'Failed') : statuses[state]) + ' ' + n)
  }
  stats.push(...associations(list))
  const conflicts = list.filter((r) => unresolved(r) || r.skipped).length
  if (conflicts) stats.push(unchanged + ' ' + conflicts)
  return stats
}
const noteFields = `<label>${t('标题', 'Title')}<input name="title" maxlength="350" placeholder="${t('笔记标题', 'Note title')}"></label>
  <label>${t('正文', 'Text')}<textarea name="text" rows="7" placeholder="${t('粘贴原文或笔记', 'Paste text or notes')}"></textarea></label>`

export function installImporter(ctx) {
  const {
    $,
    modal,
    ic,
    esc,
    btn,
    dialog,
    api,
    bibliographyText,
    current,
    toast,
    view,
    projectName,
    blank,
    showAdded,
    reload,
    runBatch,
  } = ctx
  return function add(value = '', target = null, afterAdd = null) {
    const run = current(),
      tabs = target
        ? { upload: t('上传原件', 'Upload original') }
        : {
            upload: t('文件上传', 'Upload files'),
            identify: t('识别文献', 'Identify papers'),
            ...(run === '@library' ? {} : { copy: t('文献库', 'Papers') }),
          }
    const data = { upload: [], identify: [], copy: [] }
    let tab = value ? 'identify' : 'upload',
      busy = false,
      source = '',
      asNote = false
    const picker = `<input type="file" id="refFiles" multiple hidden accept="${formats.join(',')}${target ? '' : ',.bib,.ris'}">
      <input type="file" id="refFolder" multiple hidden webkitdirectory>
      ${btn('files', t('选择文件', 'Choose files'), 'file')}${btn('folder', t('选择文件夹', 'Choose folder'), 'goal')}`
    dialog(
      target
        ? t('补充原件', 'Add original')
        : run === '@library'
          ? t('添加文献', 'Add paper')
          : t('添加参考资料', 'Add reference'),
      `
      ${
        target
          ? ''
          : `<div class="refTabs" id="refImportTabs">${Object.entries(tabs)
              .map(([k, v]) => `<button type="button" data-refs="tab" value="${k}">${v}</button>`)
              .join('')}</div>`
      }
      <div id="refUpload" data-page="upload">
        ${target ? `<strong class="refCut">${mathText(target.title, esc, true)}</strong>` : ''}
        <div class="refPick">${picker}</div>
        <div id="refDrop">
          ${ic('attach', 27)}<strong>${t('拖放文件至此', 'Drop files here')}</strong>
          <small>${t('PDF、TeX、Markdown、Lean、TXT', 'PDF, TeX, Markdown, Lean, TXT')}${target ? '' : t('、BibTeX、RIS', ', BibTeX, RIS')}</small>
        </div>
      </div>
      <div data-page="identify">
        <div class="refRow">${btn('mode', t('按文献信息识别', 'Match by citation'), '', 'lookup')}${btn('mode', t('粘贴原文', 'Paste text'), '', 'note')}</div>
        <div id="refLookup"><textarea rows="7" maxlength="1048576" aria-label="${t('待识别文献', 'Papers to identify')}" placeholder="${t('粘贴 arXiv 编号、DOI、链接、题名或整段参考文献…', 'Paste arXiv IDs, DOIs, links, titles or references…')}">${esc(value)}</textarea>
          <small>${t('按题名或编号联网查询', 'Search online by title or ID')}</small>
        </div>
        <div id="refNote" hidden>${noteFields}</div>
      </div>
      <div data-page="copy"><div id="refProjects"></div></div>
      <div id="refTray" hidden><div class="refRow"><span id="refSummary" role="status"></span>${btn('online', '')}${btn('toggleAll', t('全选', 'Select all'))}${btn('reset', t('清空', 'Clear'))}</div><div id="refEntries"></div></div>`,
      t('添加', 'Add'),
    )
    const form = $('refForm'),
      primary = form.querySelector('.primary'),
      error = form.querySelector('.spaceError')
    const projects = $('refProjects'),
      tray = $('refTray'),
      entries = $('refEntries'),
      lookup = $('refLookup').querySelector('textarea')
    const valid = () => modal.open && form.isConnected && run === current() && view().through == null
    form.dataset.import = ''
    primary.insertAdjacentHTML(
      'beforebegin',
      `<label id="refAuto"><input type="checkbox" checked><span>${t('自动解析', 'Parse automatically')}</span></label>`,
    )
    const auto = $('refAuto').querySelector('input')
    const rows = () => data[tab]
    const chosen = () => rows().filter((r) => r.checked && r.status === 'ready')
    const waiting = () => rows().filter((r) => r.status === 'waiting')
    const online = tray.querySelector('[data-refs=online]')
    const showDone = () =>
      tab === 'upload' &&
      rows().some(imported) &&
      rows().every((r) => imported(r) || ['linked', 'waiting'].includes(r.status))
    function sync() {
      const list = rows(),
        ready = list.filter((r) => r.status === 'ready'),
        count = chosen().length
      const note = tab === 'identify' && asNote,
        queued = waiting().length
      const lookupMode = tab === 'identify' && !note && !list.length
      const detect = lookupMode || (queued && queued === list.length)
      online.hidden = !queued || !!detect
      const searchText = t(`联网识别 ${queued} 条`, `Look up ${queued} online`)
      online.textContent = searchText
      online.title = t('仅联网查询待识别的书目题名或编号', 'Search online for pending titles or IDs only')
      const active = list.length > 0 && !note
      tray.hidden = !active
      form.querySelectorAll('[data-page]').forEach((el) => (el.hidden = el.dataset.page !== tab))
      form.querySelectorAll('[data-refs=tab]').forEach((b) => b.setAttribute('aria-pressed', b.value === tab))
      form
        .querySelectorAll('[data-refs=mode]')
        .forEach((b) => b.setAttribute('aria-pressed', (b.value === 'note') === asNote))
      $('refNote').hidden = !note
      $('refLookup').hidden = note || active
      $('refDrop').hidden = active
      $('refAuto').hidden = !(note || (tab === 'upload' && (!list.length || ready.some((r) => r.file))))
      $('refAuto').lastElementChild.textContent =
        tab === 'upload' && list.some((r) => !r.file)
          ? t('解析本地文件', 'Read local files')
          : t('自动解析', 'Parse automatically')
      const toggle = tray.querySelector('[data-refs=toggleAll]')
      toggle.textContent = count === ready.length ? t('取消全选', 'Deselect all') : t('全选', 'Select all')
      toggle.hidden = !ready.length
      tray.querySelector('[data-refs=reset]').hidden = tab === 'copy'
      const stats = summary(list)
      if (count) stats.unshift(t('已选 ', 'Selected ') + count)
      if (!stats.length) stats.push(`${t('共', 'Total')} ${list.length} ${t('项', 'items')}`)
      $('refSummary').innerHTML =
        queued && detect ? t('按书目题名或编号联网查询', 'Search online by title or ID') : metaLine(stats)
      if (!busy && showDone()) {
        primary.textContent = t('完成', 'Done')
        primary.disabled = list.some(unresolved)
        return
      }
      primary.textContent = busy
        ? t('处理中…', 'Working…')
        : detect
          ? lookupMode
            ? t('联网识别', 'Look up online')
            : searchText
          : !note && count
            ? t('添加 ', 'Add ') + count + t(' 项', count === 1 ? ' item' : ' items')
            : t('添加', 'Add')
      primary.disabled = busy || (!note && !detect && !count) || (lookupMode && !lookup.value.trim())
    }
    function entry(row, i) {
      const { item, status, options, failedAdd } = row
      const label = row.source ? bibliographyText(title(item), item) : title(item)
      const action = (k, text, icon = '') => btn(k, text, icon, i)
      const controls =
        status !== 'failed'
          ? ''
          : row.invalid
            ? action('skip', t('移除', 'Remove'))
            : row.askPilot
              ? `<small>${t('存为题录后交给助手解析，计入模型用量', 'Save citations for Pilot to analyze. This uses model credits.')}</small>${action('confirmPilot', t('确认', 'Confirm'))}${action('cancelPilot', t('取消', 'Cancel'))}`
              : action('retry', t('重试', 'Retry')) +
                (row.item.text
                  ? action('pilot', t('助手深度解析', 'Detailed analysis by Pilot')) +
                    action('metadata', t('仅存题录', 'Save citations only'))
                  : '')
      const info = row.error
        ? metaLine([row.error])
        : metaLine([
            ...(row.version || row.info || []),
            ...(row.file ? associations([row]) : []),
            row.bibError,
          ]) ||
          metaLine([
            row.similar && status === 'waiting' && t('可能重复', 'Possible duplicate'),
            row.source ? bibliographyText(describe(item), item) : describe(item),
            row.source,
          ])
      const decision =
        options?.length && status !== 'done'
          ? `<select data-option="${i}" aria-label="${t('选择对应文献', 'Choose the matching paper')}"><option value="">${t('选择匹配项', 'Choose a match')}</option>${options
              .map(
                (x, j) =>
                  `<option value="${j}" ${row.item === x ? 'selected' : ''}>${esc([title(x), describe(x)].filter(Boolean).join(' '))}</option>`,
              )
              .join('')}</select>`
          : ''
      const edit =
        status === 'failed' && item.text && !row.askPilot
          ? `<input data-fix="${i}" aria-label="${t('更正检索内容', 'Edit search')}" value="${esc(row.source ? item.arxiv || item.doi || item.url || label : item.text)}" maxlength="4000">`
          : ''
      const remove =
        status === 'waiting'
          ? `<button type="button" class="icon" data-refs="skip" value="${i}" aria-label="${t('移除', 'Remove')} ${esc(label)}">${ic('close', 14)}</button>`
          : ''
      const choices =
        (row.conflicts || [])
          .map((conflict, k) => {
            const { name, choice, preview } = conflict
            const prompt = esc(
              (conflict.choices.length > 1
                ? t('选择书目 ', 'Choose bibliography ')
                : t('核对书目 ', 'Review bibliography ')) + name,
            )
            const options = bibVersions(conflict)
              .map(
                (detail, j) =>
                  `<option value="${j}" ${choice === j ? 'selected' : ''}>${esc(detail)}</option>`,
              )
              .join('')
            return `<div class="refBibChoice" data-bib-review="${k}">
            <select data-bib="${k}" aria-label="${prompt}"><option value="">${prompt}</option>${options}</select>
            ${preview ? reviewBibliography(esc, preview, { selection: conflict.selections?.get(preview.revision) }) : ''}
            ${action('skipBib', t('跳过', 'Skip'))}
            ${preview ? action('applyBib', t('确认关联', 'Confirm links')) : ''}
          </div>`
          })
          .join('') + (row.bibError ? action('skipBib', t('跳过书目', 'Skip bibliography')) : '')
      const checkbox = status === 'ready' ? `<input type="checkbox" ${row.checked ? 'checked' : ''}>` : ''
      const state =
        status === 'failed' && failedAdd
          ? t('添加失败', 'Could not add')
          : status === 'ready'
            ? row.file || row.from
              ? ''
              : !isLink(item)
                ? t('仅题录', 'Citation only')
                : statuses.ready
            : status === 'existing' && row.from
              ? t('本项目已有', 'In this project')
              : statuses[resultState(row)]
      return `<div class="refImportRow" data-i="${i}" data-state="${status}">
        <label${row.version ? ` title="${esc([label, ...row.version].join('\n'))}"` : ''}>${checkbox}
          <span><strong>${mathText(label, esc, true)}</strong>${info ? `<small>${info}</small>` : ''}</span></label>
        <span class="refState">${state}${unresolved(row) || row.skipped ? ` <small>${unchanged}</small>` : ''}${remove}</span>
        ${decision || edit || controls || choices ? `<div class="refDecision">${decision}${edit}${controls}${choices}</div>` : ''}
      </div>`
    }
    function draw() {
      const seen = new Set()
      const byName = new Map()
      for (const row of rows()) {
        if (row.file) {
          if (!byName.has(row.file.name)) byName.set(row.file.name, [])
          byName.get(row.file.name).push(row)
        }
        if (!row.hints) continue
        row.similar = row.hints.some((key) => seen.has(key))
        for (const key of row.hints) seen.add(key)
      }
      for (const group of byName.values()) {
        const labels = group.length > 1 ? versions(group) : []
        group.forEach((r, i) => (r.version = labels[i]))
      }
      entries.innerHTML = rows().map(entry).join('')
      entries.querySelectorAll('[data-bib-review]').forEach(syncBib)
      sync()
    }
    function redraw(row) {
      const i = rows().indexOf(row)
      if (i < 0 || !valid()) return
      entries.children[i].outerHTML = entry(row, i)
      if (row.conflicts?.length) entries.children[i].querySelectorAll('[data-bib-review]').forEach(syncBib)
      sync()
    }
    function showProjects() {
      source = ''
      data.copy = []
      projects.innerHTML =
        view()
          .index.filter((r) => r.id !== run)
          .map((r) => btn('project', esc(projectName(r)), 'goal', r.id, 'refOption'))
          .join('') + btn('project', t('无归属文献', 'Unassigned papers'), 'book', '@library', 'refOption')
      draw()
    }
    async function chooseProject(from) {
      source = from
      const project = view().index.find((r) => r.id === from)
      const name = project
        ? projectName(project)
        : from === '@library'
          ? t('无归属文献', 'Unassigned papers')
          : from
      const back = btn(
        'projects',
        t('切换项目', 'Switch project') + `<span class="refCut" title="${esc(name)}">${esc(name)}</span>`,
        'prev',
      )
      projects.innerHTML = back + blank(t('正在读取资料…', 'Loading references…'))
      try {
        const [{ items }, local] = await Promise.all([
          api('list', { editions: true }, from),
          api('list', { editions: true }, run),
        ])
        const present = new Map(local.items.filter((d) => d.edition).map((d) => [d.edition, d]))
        if (!valid() || source !== from) return
        const titles = new Map()
        for (const item of items) titles.set(title(item), (titles.get(title(item)) || 0) + 1)
        const labels = new Map()
        data.copy = items
          .filter((d) => !d.projects?.length)
          .map((item) => {
            const formats = (item.files || []).map((f) => (f.fmt === 'tex' ? 'TeX' : f.fmt.toUpperCase()))
            const extra =
              titles.get(title(item)) > 1 ? item.files?.map((f) => f.label || f.name).join('、') : ''
            const details = [Array.from(new Set(formats)).join(' / '), extra, describe(item)].filter(Boolean)
            const label = JSON.stringify([title(item), details])
            const n = (labels.get(label) || 0) + 1
            labels.set(label, n)
            if (n > 1) details.push('#' + n)
            const match = present.get(item.edition)
            if (
              match &&
              (title(match) !== title(item) ||
                match.summary !== item.summary ||
                match.bibliography !== item.bibliography)
            )
              details.unshift(t('保留本地信息', 'Local edits kept'))
            return {
              ...queue({ ...item, existing: !!match }, 'ready', false),
              from,
              info: details,
            }
          })
        projects.innerHTML =
          back +
          (data.copy.length
            ? ''
            : blank(
                from === '@library'
                  ? t('没有未分配的文献', 'No unassigned papers')
                  : t('此项目没有资料', 'No references in this project'),
              ))
        if (tab === 'copy') draw()
      } catch (e) {
        if (valid() && source === from) projects.innerHTML = back + blank(esc(e.message))
      }
    }
    function fail(row, e, adding = false) {
      row.status = 'failed'
      row.checked = false
      row.error = e.message
      row.failedAdd = adding
    }
    async function files(selected) {
      const additions = []
      const records = new Map(data.upload.map((r) => [r.exact, r]))
      for (const file of selected) {
        if (file.name.startsWith('.')) continue
        const item = { title: file.name },
          row = { file, ...queue(item), info: [file.webkitRelativePath?.split('/').at(-2)] }
        if (!target && isBib(file)) {
          try {
            const { content: text } = await bibliographyFile(file)
            const digest = await attachmentDigest({ content: text })
            const { items } = await api('identify', { text }, run)
            if (!items.length) throw new Error(t('未找到书目条目', 'No citations found'))
            const bib = /\.bib$/i.test(file.name) && {
              file,
              text,
              hash: digest,
              id: digest + ':' + file.name,
              titles: new Map(),
            }
            for (const [index, item] of items.entries()) {
              const { exact, hints } = recordKeys(item)
              // A partially removed file is not a duplicate. Long raw previews
              // can safely be identified only within the same original.
              const id = exact ? 'entry:' + exact : digest + ':' + index
              let entry = records.get(id)
              if (!entry) {
                entry = { ...queue(item, 'waiting', false), exact: id, hints, source: file.name }
                records.set(id, entry)
                additions.push(entry)
              }
              if (bib && item.key) {
                bib.titles.set(item.key, title(item))
                entry.bibs ??= new Map()
                if (!entry.bibs.has(bib.id)) entry.bibs.set(bib.id, { bib, keys: new Set() })
                entry.bibs.get(bib.id).keys.add(item.key)
              }
            }
            continue
          } catch (e) {
            fail(row, e)
            row.invalid = true
          }
        } else {
          const error = fileError([file])
          if (error) {
            fail(row, new Error(error), true)
            row.invalid = true
          } else {
            try {
              if (await duplicate(data.upload.concat(additions), row)) continue
            } catch {
              // A file may have changed on disk. Keep both choices until upload.
            }
          }
        }
        additions.push(row)
      }
      data.upload.push(...additions)
      if (valid() && tab === 'upload') draw()
    }
    // Preserve the association even if an identical candidate came from a
    // second file. Only keys still in this dialog may be attached.
    function bibliographies() {
      const byFile = new Map()
      for (const row of data.upload) {
        for (const { bib, keys } of row.bibs?.values() || []) {
          if (!byFile.has(bib.id)) byFile.set(bib.id, { ...bib, name: bib.file.name, keys: [] })
          byFile.get(bib.id).keys.push(...keys)
        }
      }
      return [...byFile.values()]
    }
    function linked(row, bib, { keys = [], added = 0, updated = 0 }) {
      if (!keys.length) return
      row.added = (row.added || 0) + added
      row.updated = (row.updated || 0) + updated
      row.linked = (row.linked || 0) + Math.max(0, keys.length - added - updated)
      for (const r of data.upload) {
        const cited = r.bibs?.get(bib.id)
        if (r.status === 'waiting' && cited && keys.some((k) => cited.keys.has(k))) r.status = 'linked'
      }
    }
    function bindResults(row, doc, bibs) {
      for (const result of doc.bibfiles || []) {
        const choices = bibs.filter((b) => b.name === result.name)
        if (result.conflict && choices.length) {
          row.conflicts ??= []
          row.conflicts.push({ ...result, id: doc.id, choices })
        } else if (result.error) row.bibError = result.error
        else if (choices.length === 1) linked(row, choices[0], result)
      }
    }
    function syncBib(container) {
      const button = container.querySelector('[data-refs=applyBib]')
      if (!button) return
      const conflict = rows()[button.value].conflicts[container.dataset.bibReview]
      const { selected, valid, label, payload } = reviewedBibliography(container, conflict.preview)
      conflict.selections ??= new Map()
      conflict.selections.set(conflict.preview.revision, selected)
      button.disabled = !valid || !payload.keys.length
      button.textContent = label || t('确认关联', 'Confirm links')
    }
    async function previewBib(row, conflict, choice) {
      conflict.preview = conflict.choice = undefined
      try {
        if (choice === '') return
        const { id, digest, name, choices } = conflict
        const { text, keys } = choices[choice]
        const preview = await api('bibpreview', { id, digest, name, text, keys }, run)
        if (!preview.revision || !Array.isArray(preview.changes) || !Array.isArray(preview.keys))
          throw new Error(t('请升级 Tenon Core 后核对参考文献', 'Update Tenon Core to review references'))
        conflict.preview = preview
        conflict.choice = Number(choice)
      } finally {
        redraw(row)
      }
    }
    async function applyBib(row, container) {
      const i = Number(container.dataset.bibReview)
      const { id, digest, name, choice, choices, preview } = row.conflicts[i]
      const { valid: confirmed, payload } = reviewedBibliography(container, preview)
      if (!confirmed || !payload.keys.length) return
      const bib = choices[choice]
      let result
      try {
        result = await api('bibfile', { id, digest, name, text: bib.text, ...payload }, run)
      } catch (e) {
        // In particular, a stale revision must be reviewed again before retry.
        await previewBib(row, row.conflicts[i], '')
        throw e
      }
      if (!valid()) return
      linked(row, bib, result)
      row.conflicts.splice(i, 1)
      draw()
      reload()
    }
    async function detect(list) {
      const origin = tab
      for (const row of list)
        Object.assign(row, { status: 'pending', error: '', checked: false, options: null })
      draw()
      await runBatch(
        run,
        list.map((row) => ({ action: 'recognize', item: row.item })),
        (i, result, error) => {
          const row = list[i]
          if (!valid() || !data[origin].includes(row)) return
          const items = result?.items
          if (error || !items?.length) fail(row, new Error(error || t('未匹配到文献', 'No matching papers')))
          else if (items.length > 1 || items[0].uncertain)
            Object.assign(row, { status: 'review', options: items })
          else {
            const item = items[0]
            const duplicate = data[origin].some(
              (other) =>
                other !== row &&
                ['ready', 'adding', 'done'].includes(other.status) &&
                (item.arxiv ? other.item.arxiv === item.arxiv : item.doi && other.item.doi === item.doi),
            )
            Object.assign(row, queue(item))
            if (duplicate)
              Object.assign(row, {
                status: 'existing',
                checked: false,
                info: [t('本批次重复', 'Duplicate in this batch')],
              })
          }
          redraw(row)
        },
      )
    }
    async function commit(list, mode = '') {
      const completed = [],
        items = [],
        pending = [],
        parseNow = auto.checked
      // Only file transfer depends on File objects in this tab. Large local
      // sets use temporary tickets, keeping the actual commit request small.
      const stage = list.filter((r) => r.file).length > 1
      const bibs = tab === 'upload' && parseNow ? bibliographies() : []
      for (const row of list) {
        row.status = 'adding'
        row.error = ''
        row.checked = false
        redraw(row)
        try {
          if (row.from)
            items.push({ action: 'copy', id: row.item.id, from: row.from, edition: row.item.edition })
          else if (row.file || row.note) {
            const file = row.note || (await upload(row.file))
            if (bibs.length && /\.tex$/i.test(file.name)) {
              // Prune unrelated files for transport. Core alone interprets
              // declarations, validates citations and writes the bibliography.
              const named = bibs.filter((b) => file.content.includes(b.name.slice(0, -4)))
              if (named.length > 64 || named.reduce((sum, b) => sum + b.file.size, 0) > 8 * 1024 ** 2)
                row.bibError = t(
                  '书目超过 64 份或 8 MiB，请分次补充',
                  'Add bibliographies separately above 64 files or 8 MiB',
                )
              else if (named.length)
                file.bibfiles = named.map(({ name, text, keys }) => ({ name, text, keys }))
            }
            const fields = row.note ? { title: row.item.title } : undefined
            const source = stage ? await api('stage', { file }, run) : { file }
            items.push({ action: 'upload', ...source, auto: parseNow, id: target?.id, fields })
          } else
            items.push({
              action: 'import',
              item: row.item,
              metadataOnly: !!mode || !isLink(row.item),
              analyze: mode === 'pilot',
            })
          pending.push(row)
        } catch (e) {
          fail(row, e, true)
          redraw(row)
        }
      }
      await runBatch(run, items, (i, doc, error) => {
        const row = pending[i]
        if (error) fail(row, new Error(error), true)
        else {
          row.status = doc.existing ? (doc.newFile ? 'attached' : 'existing') : 'done'
          completed.push(doc)
          bindResults(row, doc, bibs)
        }
        redraw(row)
      })
      if (current() !== run || view().through != null) return
      if (valid() && completed.some((doc) => doc.bibfiles?.length)) draw()
      const failures = list.length - completed.length
      const result = summary(list).join(t('，', ', '))
      if (!valid()) {
        if (completed.length && view().dialog === 'references') reload()
        toast(result)
        return
      }
      if (failures && list[0].note) throw new Error(list[0].error)
      if (!completed.length) return
      if (afterAdd) {
        if (failures) return
        modal.close()
        return afterAdd(completed)
      }
      const remaining =
        !list[0].note && rows().some((r) => unresolved(r) || (!imported(r) && r.status !== 'linked'))
      if (!remaining) {
        modal.close()
        if (completed.length === 1 && !completed[0].existing && !rows().some((r) => r.status === 'existing'))
          return showAdded(completed[0])
      }
      reload(target?.id || '')
      if (!remaining) toast(result)
    }
    async function runWork(fn) {
      if (!valid() || busy) return
      error.textContent = ''
      busy = true
      form.inert = true
      sync()
      try {
        await fn()
      } catch (e) {
        if (valid()) error.textContent = e.message
      } finally {
        busy = false
        form.inert = false
        if (valid()) sync()
      }
    }
    form.onsubmit = (e) => {
      e.preventDefault()
      if (!busy && showDone()) return !rows().some(unresolved) && modal.close()
      runWork(async () => {
        if (tab === 'identify' && asNote) {
          const title = form.elements.title.value.trim(),
            content = form.elements.text.value
          if (!title || !content.trim()) throw new Error(t('请填写标题和正文', 'Fill in the title and text'))
          return commit([{ item: { title }, note: { name: '笔记.txt', content } }])
        }
        if (tab === 'identify' && !rows().length) {
          const { items } = await api('identify', { text: lookup.value.trim() }, run)
          if (!items.length) throw new Error(t('未找到书目条目', 'No citations found'))
          data.identify = items.map((x) => queue(x, 'waiting', false))
          draw()
        }
        const selected = chosen()
        if (selected.length) return commit(selected)
        const pending = waiting()
        if (pending.length && pending.length === rows().length) detect(pending)
      })
    }
    form.onclick = (e) => {
      const b = e.target.closest('button[data-refs]')
      if (!b || busy) return
      const op = b.dataset.refs,
        k = b.value,
        row = rows()[k]
      error.textContent = ''
      if (op === 'tab') {
        tab = k
        draw()
      }
      if (op === 'mode') {
        asNote = k === 'note'
        sync()
      }
      if (op === 'files') $('refFiles').click()
      if (op === 'folder') $('refFolder').click()
      if (op === 'online' && !online.hidden) detect(waiting())
      if (op === 'projects') showProjects()
      if (op === 'project') chooseProject(k)
      if (op === 'reset') {
        data[tab] = []
        draw()
      }
      if (op === 'skip') {
        rows().splice(Number(k), 1)
        if (row.bibs) {
          const available = bibliographies()
          for (const r of rows())
            for (const conflict of r.conflicts || []) {
              if (!conflict.choices.some((c) => row.bibs.has(c.id))) continue
              conflict.choices = available.filter((c) => c.name === conflict.name)
              conflict.preview = conflict.selections = conflict.choice = undefined
              if (!conflict.choices.length) {
                r.conflicts = r.conflicts.filter((c) => c !== conflict)
                r.skipped = true
              }
            }
        }
        draw()
      }
      if (op === 'skipBib') {
        const container = b.closest('[data-bib-review]')
        if (container) row.conflicts.splice(Number(container.dataset.bibReview), 1)
        else row.bibError = ''
        row.skipped = true
        draw()
      }
      if (op === 'applyBib') runWork(() => applyBib(row, b.closest('[data-bib-review]')))
      if (op === 'toggleAll') {
        const select = rows().some((r) => r.status === 'ready' && !r.checked)
        for (const row of rows()) if (row.status === 'ready') row.checked = select
        draw()
      }
      if (op === 'retry' || op === 'pilot' || op === 'metadata') {
        const fix = b.closest('[data-i]').querySelector('[data-fix]')
        runWork(async () => {
          if (fix && fix.value !== fix.defaultValue) {
            const { items } = await api('identify', { text: fix.value }, run)
            if (items.length !== 1) throw new Error(t('请更正单条题录', 'Edit a single citation'))
            row.item = items[0]
            row.failedAdd = false
          }
          if (op === 'pilot') {
            row.askPilot = true
            redraw(row)
            return
          }
          if (op === 'metadata') return commit([row], op)
          await (row.failedAdd ? commit([row]) : detect([row]))
        })
      }
      if (op === 'cancelPilot') {
        row.askPilot = false
        redraw(row)
      }
      if (op === 'confirmPilot') {
        row.askPilot = false
        runWork(() => commit([row], 'pilot'))
      }
    }
    entries.onchange = (e) => {
      const el = e.target,
        row = rows()[el.closest('[data-i]')?.dataset.i]
      if (!row) return
      const container = el.closest('[data-bib-review]')
      if (container) {
        const conflict = row.conflicts[container.dataset.bibReview]
        if (el.hasAttribute('data-bib')) return runWork(() => previewBib(row, conflict, el.value))
        if (el.hasAttribute('data-bib-key')) {
          const ack = container.querySelector('[data-bib-ack]')
          if (ack) ack.checked = false
        }
        syncBib(container)
      } else if (el.hasAttribute('data-option')) {
        if (!el.value) Object.assign(row, { status: 'review', checked: false })
        else Object.assign(row, queue(row.options[Number(el.value)]))
        redraw(row)
      } else if (el.type === 'checkbox') {
        row.checked = el.checked
        sync()
      }
    }
    for (const id of ['refFiles', 'refFolder'])
      $(id).onchange = (e) => {
        const picked = Array.from(e.target.files)
        e.target.value = ''
        runWork(() => files(picked))
      }
    lookup.oninput = sync
    form.ondragover = (e) => {
      if (!e.dataTransfer.types.includes('Files')) return
      e.preventDefault()
      if (tab === 'upload' && !busy) $('refDrop').classList.add('drag')
    }
    form.ondragleave = (e) => {
      if (!form.contains(e.relatedTarget)) $('refDrop').classList.remove('drag')
    }
    form.ondrop = (e) => {
      e.preventDefault()
      $('refDrop').classList.remove('drag')
      tab = 'upload'
      runWork(() => files(Array.from(e.dataTransfer.files)))
    }
    form.onpaste = (e) => {
      if (tab !== 'upload' || !e.clipboardData.files.length) return
      e.preventDefault()
      runWork(() => files(Array.from(e.clipboardData.files)))
    }
    showProjects()
    if (value) lookup.focus()
  }
}
