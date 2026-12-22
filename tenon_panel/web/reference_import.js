import { apiFetch, t } from './i18n.js'
// An import stays in the library or project where it began. Each entry commits separately, so a failed
// download never rolls back a sibling or forces successful files to re-upload.
import { formats, fileError, isPDF, readFiles } from './studio.js'
import { mathText } from './math.js'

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
const isLink = (x) => x.arxiv || /^https:\/\/.*\.pdf($|[?#])/i.test(x.url || '')
const describe = (x) => [x.authors?.join(', '), x.year, x.arxiv || x.doi].filter(Boolean).join(' · ')
const statuses = {
  waiting: t('待识别', 'Pending'),
  pending: t('识别中', 'Matching'),
  ready: t('已识别', 'Matched'),
  review: t('待确认', 'Needs confirmation'),
  existing: t('已存在', 'Already added'),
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
    current,
    toast,
    view,
    projectName,
    blank,
    showAdded,
    reload,
    runBatch,
  } = ctx
  return function add(value = '', target = null) {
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
      <div id="refTray" hidden><div class="refRow"><span id="refSummary" role="status"></span>${btn('toggleAll', t('全选', 'Select all'))}${btn('reset', t('清空', 'Clear'))}</div><div id="refEntries"></div></div>`,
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
    function sync() {
      const list = rows(),
        ready = list.filter((r) => r.status === 'ready'),
        count = chosen().length
      const note = tab === 'identify' && asNote,
        waiting = list.some((r) => r.status === 'waiting')
      const lookupMode = tab === 'identify' && !note && !list.length
      const detect = waiting || lookupMode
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
      $('refAuto').hidden = !(
        note ||
        (tab === 'upload' && (!list.length || list.some((r) => r.file && !r.invalid)))
      )
      $('refAuto').lastElementChild.textContent =
        tab === 'upload' && list.some((r) => !r.file)
          ? t('解析本地文件', 'Read local files')
          : t('自动解析', 'Parse automatically')
      const toggle = tray.querySelector('[data-refs=toggleAll]')
      toggle.textContent = count === ready.length ? t('取消全选', 'Deselect all') : t('全选', 'Select all')
      toggle.hidden = !ready.length
      tray.querySelector('[data-refs=reset]').hidden = tab === 'copy'
      const stats = [
        count
          ? `${t('已选', 'Selected')} ${count}`
          : `${t('共', 'Total')} ${list.length} ${t('项', 'items')}`,
      ]
      for (const k of ['pending', 'done', 'review', 'failed', 'existing']) {
        const n = list.filter((r) => r.status === k).length
        if (n) stats.push((k === 'failed' ? t('失败', 'Failed') : statuses[k]) + ' ' + n)
      }
      $('refSummary').textContent = waiting
        ? t('按书目题名或编号联网查询', 'Search online by title or ID')
        : stats.join(' · ')
      primary.textContent = busy
        ? t('处理中…', 'Working…')
        : detect
          ? t('识别文献', 'Identify papers')
          : !note && count
            ? t('添加 ', 'Add ') + count + t(' 项', count === 1 ? ' item' : ' items')
            : t('添加', 'Add')
      primary.disabled = busy || (!note && !detect && !count) || (lookupMode && !lookup.value.trim())
    }
    function entry(row, i) {
      const { item, status, options, failedAdd } = row
      const action = (k, text, icon = '') => btn(k, text, icon, i)
      const controls =
        status !== 'failed'
          ? ''
          : row.invalid
            ? action('skip', t('移除', 'Remove'))
            : row.askPilot
              ? `<small>${t('存为题录后交给 Pilot 解析，计入模型用量', 'Save citations for Pilot to analyze. This uses model credits.')}</small>${action('confirmPilot', t('确认', 'Confirm'))}${action('cancelPilot', t('取消', 'Cancel'))}`
              : action('retry', t('重试', 'Retry')) +
                (row.item.text
                  ? action('pilot', t('Pilot 深度解析', 'Detailed analysis by Pilot')) +
                    action('metadata', t('仅存题录', 'Save citations only'))
                  : '')
      const info = row.error || row.info || describe(item)
      const decision =
        options?.length && status !== 'done'
          ? `<select data-option="${i}" aria-label="${t('选择对应文献', 'Choose the matching paper')}"><option value="">${t('选择匹配项', 'Choose a match')}</option>${options
              .map(
                (x, j) =>
                  `<option value="${j}" ${row.item === x ? 'selected' : ''}>${esc([title(x), describe(x)].filter(Boolean).join(' · '))}</option>`,
              )
              .join('')}</select>`
          : ''
      const edit =
        status === 'failed' && item.text && !row.askPilot
          ? `<input data-fix="${i}" aria-label="${t('更正检索内容', 'Edit search')}" value="${esc(item.text)}" maxlength="4000">`
          : ''
      return `<div class="refImportRow" data-i="${i}" data-state="${status}">
        <label><input type="checkbox" ${status === 'ready' ? '' : 'disabled'} ${row.checked ? 'checked' : ''}>
          <span><strong>${mathText(title(item), esc, true)}</strong>${info ? `<small>${esc(info)}</small>` : ''}</span></label>
        <span class="refState">${status === 'failed' && failedAdd ? t('添加失败', 'Could not add') : status === 'ready' ? (row.file || row.from ? '' : !isLink(item) ? t('仅题录', 'Citation only') : statuses.ready) : statuses[status]}</span>
        ${decision || edit || controls ? `<div class="refDecision">${decision}${edit}${controls}</div>` : ''}
      </div>`
    }
    function draw() {
      entries.innerHTML = rows().map(entry).join('')
      sync()
    }
    function redraw(row) {
      const i = rows().indexOf(row)
      if (i < 0 || !valid()) return
      entries.children[i].outerHTML = entry(row, i)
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
      projects.innerHTML =
        btn('projects', t('切换项目', 'Switch project'), 'prev') +
        blank(t('正在读取资料…', 'Loading references…'))
      try {
        const { items } = await api('list', {}, from)
        if (!valid() || source !== from) return
        data.copy = items
          .filter((d) => !d.projects?.length)
          .map((item) => ({ ...queue(item, 'ready', false), from }))
        projects.innerHTML =
          btn('projects', t('切换项目', 'Switch project'), 'prev') +
          (data.copy.length
            ? ''
            : blank(
                from === '@library'
                  ? t('没有未分配的文献', 'No unassigned papers')
                  : t('此项目没有资料', 'No references in this project'),
              ))
        if (tab === 'copy') draw()
      } catch (e) {
        if (valid() && source === from)
          projects.innerHTML =
            btn('projects', t('切换项目', 'Switch project'), 'prev') + blank(esc(e.message))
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
      for (const file of selected) {
        if (file.name.startsWith('.')) continue
        const item = { title: file.name },
          row = { file, ...queue(item), info: file.webkitRelativePath || '' }
        if (!target && isBib(file)) {
          try {
            if (file.size > 1024 ** 2)
              throw new Error(t('单份书目上限 1 MiB', 'Citation files must be 1 MiB or smaller'))
            const text = (await readFiles([file]))[0].content
            const { items } = await api('identify', { text }, run)
            if (!items.length) throw new Error(t('未找到书目条目', 'No citations found'))
            additions.push(...items.map((x) => queue(x, 'waiting', false)))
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
          }
          if (
            data.upload
              .concat(additions)
              .some(
                (r) =>
                  r.file?.name === file.name &&
                  r.file.size === file.size &&
                  r.file.lastModified === file.lastModified &&
                  r.file.webkitRelativePath === file.webkitRelativePath,
              )
          )
            continue
        }
        additions.push(row)
      }
      data.upload.push(...additions)
      if (valid() && tab === 'upload') draw()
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
                info: t('本批次重复', 'Duplicate in this batch'),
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
          row.status = 'done'
          completed.push(doc)
        }
        redraw(row)
      })
      if (current() !== run || view().through != null) return
      const failures = list.length - completed.length
      if (!valid()) {
        if (completed.length && view().dialog === 'references') reload()
        toast(
          t('已添加 ', 'Added ') +
            completed.length +
            t(' 项', completed.length === 1 ? ' item' : ' items') +
            (failures
              ? t('，失败 ', ', failed ') + failures + t(' 项', failures === 1 ? ' item' : ' items')
              : ''),
        )
        return
      }
      if (failures && list[0].note) throw new Error(list[0].error)
      if (!completed.length) return
      const remaining = !list[0].note && rows().some((r) => !['done', 'existing'].includes(r.status))
      if (!remaining) {
        modal.close()
        if (completed.length === 1 && !rows().some((r) => r.status === 'existing'))
          return showAdded(completed[0])
      }
      reload(target?.id || '')
      if (!remaining)
        toast(
          t('已添加 ', 'Added ') + completed.length + t(' 项', completed.length === 1 ? ' item' : ' items'),
        )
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
        const waiting = rows().filter((r) => r.status === 'waiting')
        // Keep recognised entries actionable while subsequent lookups run.
        if (waiting.length) {
          detect(waiting)
          return
        }
        await commit(chosen())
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
      if (op === 'projects') showProjects()
      if (op === 'project') chooseProject(k)
      if (op === 'reset') {
        data[tab] = []
        draw()
      }
      if (op === 'skip') {
        rows().splice(Number(k), 1)
        draw()
      }
      if (op === 'toggleAll') {
        const select = rows().some((r) => r.status === 'ready' && !r.checked)
        for (const row of rows()) if (row.status === 'ready') row.checked = select
        draw()
      }
      if (op === 'retry' || op === 'pilot' || op === 'metadata') {
        const fix = b.closest('[data-i]').querySelector('[data-fix]')
        runWork(async () => {
          if (fix && fix.value !== row.item.text) {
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
      if (el.hasAttribute('data-option')) {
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
