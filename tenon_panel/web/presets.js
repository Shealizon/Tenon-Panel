import { metaLine, t as tr } from './i18n.js'
import { installFailure, mathlibNotice, mathlibPanel, renderMathlib } from './mathlib.js'
import { downloadArchive } from './projects.js'
// A single shelf for global and run-scoped browsing. Only the server can
// calculate closed dependencies, verify sources and commit a new version.
import { mathText } from './math.js'
import { time } from './model.js'
import { words, marker, matches, excerpt, markLines } from './search.js'

export function installPresets({
  $,
  set,
  ic,
  esc,
  post,
  toast,
  studio,
  view,
  select,
  openSheet,
  projectName,
  syntax,
  copy,
}) {
  const api = (action, fields = {}) => post('/api/presets', { action, ...fields })
  const list = (query = '') =>
    api('list', { ...(view().run ? { run: view().run.id } : {}), ...(query ? { query } : {}) })
  const sheet = $('sheetBody')
  const modal = document.createElement('dialog')
  modal.className = 'spaceModal'
  modal.id = 'savePreset'
  modal.setAttribute('aria-labelledby', 'psTitle')
  document.body.append(modal)
  let blockQuery = '',
    blockTop = 0,
    shelfTop = 0,
    opened = null
  let selected = null,
    scope = '',
    page = 'blocks',
    query = '',
    ticket = 0,
    filterTimer,
    revision = 0,
    previewTimer
  const root = () => $('psRoot')
  const text = (s, format = esc, brief = false) =>
    mathText(
      String(s || ''),
      (line) =>
        line
          .split(/`([^`\n]+)`/)
          .map((part, i) => (i % 2 ? `<code>${format(part)}</code>` : format(part)))
          .join(''),
      brief,
    )
  const compact = (s) => mathText(s, esc, true)
  const title = (b) =>
    b.label || (/(?:^|\.)TenonCore[0-9a-f]+$/i.test(b.name) ? tr('条件证明', 'Conditional proof') : b.name)
  const origin = (b) => (b.dependency ? tr('随附依赖 ', 'Dependency ') : '')
  const label = (b) => `<span title="${esc(b.name)}">${compact(title(b))}</span>`
  const keyOf = (name, mod) => (mod ? mod + '#' + name : name)
  const blockAttr = (b) => `data-name="${esc(b.name)}" data-ps-module="${esc(b.module || '')}"`
  const btn = (action, label, icon = '', cls = 'subtle', attrs = '') =>
    `<button class="${cls}" data-ps="${action}" ${attrs}>${icon ? ic(icon, 16) : ''}${label}</button>`
  const blank = (label, icon = 'library') =>
    `<div class="noResults" role="status">${ic(icon, 25)}${label}</div>`
  const pending = (label) => `<div class="mutedLoad" role="status"><i class="spinner"></i>${label}</div>`
  const version = (p, v = p.version) => `<span class="psVersion">v${esc(v)}</span>`
  const uid = (p) => `data-id="${esc(p.id)}" data-version="${p.version}"`
  const search = (placeholder, id = 'psQuery') =>
    `<label class="sheetSearch">${ic('search', 17)}<input id="${id}" type="search" aria-label="${placeholder}" placeholder="${placeholder}…" autocomplete="off"></label>`
  function layout() {
    const id = view().run?.id || ''
    if (root() && scope === id) return
    if (scope !== id) {
      selected = null
      query = blockQuery = ''
      page = 'blocks'
      shelfTop = blockTop = 0
    }
    scope = id
    set('sheetBody', '<div id="psRoot"></div>')
    if (selected) detail(selected.id, selected.version)
    else browse()
  }
  function browse() {
    page = 'blocks'
    selected = null
    sheet.scrollTop = 0
    root().innerHTML = `<div class="shelfControls psShelfBar">${search(tr('搜索预设、命题或定义', 'Search presets, claims or definitions'))}
      ${btn('new', tr('新建预设', 'New preset'), 'plus')}${btn('import', '', 'download', 'icon', `aria-label="${tr('导入 Lean 工程', 'Import Lean project')}" title="${tr('导入 Lean 工程', 'Import Lean project')}"`)}</div><div id="psShelf"></div>`
    $('psQuery').value = query
    $('psQuery').oninput = (e) => {
      query = e.target.value
      $('psShelf').inert = true
      ++ticket
      clearTimeout(filterTimer)
      shelfTop = sheet.scrollTop = 0
      if (e.isComposing) return
      filterTimer = setTimeout(refresh, 160)
    }
    refresh()
  }
  async function refresh() {
    const shelf = $('psShelf')
    if (!shelf) return
    const t = ++ticket
    try {
      const { presets, current, systems = [] } = await list(query.trim())
      if (t !== ticket || !shelf.isConnected) return
      const hl = marker(query, esc)
      const row = (p, used = false) => {
        if (p.system) {
          const name = presetName(p)
          const pin = p.revision ? 'Mathlib @ ' + p.revision : ''
          const caption = p.default ? tr('默认', 'Default') : p.ready ? '' : tr('待准备', 'Setup needed')
          return `<div class="psSystemRow"><button class="psRow" data-ps="system" data-id="${esc(p.id)}" title="${esc(pin || name)}">
            <span class="psBadge">${ic(used ? 'tick' : 'lean', 18)}</span>
            <span><strong>${hl(name)}</strong><small>Lean ${esc(p.version)}</small></span>
            ${caption ? `<small>${caption}</small>` : ''}${ic('next', 15)}</button>${btn('auditSystem', '', 'shield', 'icon', `data-id="${esc(p.id)}" title="${tr('检查', 'Check')} ${esc(name)}" aria-label="${tr('检查', 'Check')} ${esc(name)}"`)}</div>`
        }
        const latest = presets.find((it) => it.id === p.id)
        const upgrade = used && latest?.version > p.version
        return `<button class="psRow" data-ps="detail" ${uid(p)}>
          <span class="psBadge">${ic(used ? 'tick' : 'layers', 18)}</span>
          <span><strong>${hl(p.name)}</strong>${
            upgrade
              ? `<small>${tr('可用新版 v', 'Update available v')}${latest.version}</small>`
              : p.match || p.summary || p.count
                ? `<small>${mathText(p.match || p.summary || p.count + tr(' 个声明', p.count === 1 ? ' declaration' : ' declarations'), hl, true)}</small>`
                : ''
          }</span>
          ${version(p)}${ic('next', 15)}</button>`
      }
      const used = current && !query,
        others = used ? presets.filter((p) => p.id !== current.id || p.version !== current.version) : presets
      const defaults = systems.filter(
        (p) =>
          (!used || current.id !== p.id || current.version !== p.version) &&
          matches(
            words(query),
            p.name,
            presetName(p),
            'Lean ' + p.version,
            p.default ? tr('默认', 'Default') : '',
          ),
      )
      shelf.innerHTML =
        (used ? `<h3>${tr('当前使用', 'In use')}</h3>${row(current, true)}` : '') +
        (defaults.length
          ? `<h3>${tr('系统预设', 'System presets')}</h3>` + defaults.map((p) => row(p)).join('')
          : '') +
        (others.length
          ? `<h3>${tr('我的预设', 'My presets')}</h3>` + others.map((p) => row(p)).join('')
          : used || defaults.length
            ? ''
            : blank(query ? tr('没有匹配的预设', 'No matching presets') : tr('暂无预设', 'No presets yet')))
      sheet.scrollTop = shelfTop
    } catch (e) {
      if (t === ticket)
        shelf.innerHTML = blank(esc(e.message), 'alert') + btn('browse', tr('重新读取', 'Reload'), 'rewind')
    } finally {
      if (t === ticket) shelf.inert = false
    }
  }
  function presetName(p) {
    return p.system && p.id === 'basic' ? tr('基础 Lean', 'Basic Lean') : p.name
  }
  function names(heading, items = [], labels = {}) {
    return items.length
      ? `<details class="psFold"><summary>${heading} ${items.length} ${ic('down', 15)}</summary>
      ${items.map((name) => `<div class="psLabel">${label({ name, label: labels[name] })}</div>`).join('')}</details>`
      : ''
  }
  function body(s) {
    const p = selected
    if (page === 'usage') {
      return (
        p.usage
          .map((r) =>
            btn(
              'run',
              mathText(r.title || r.id, esc, true) + version(r),
              'goal',
              'psRow',
              `data-run="${esc(r.id)}"`,
            ),
          )
          .join('') || blank(tr('暂无使用记录', 'No usage yet'), 'goal')
      )
    }
    if (page === 'versions') {
      const labels = Object.fromEntries(p.blocks.map((b) => [b.name, origin(b) + title(b)]))
      const diff = Object.entries({
        added: tr('新增', 'Added'),
        changed: tr('修改', 'Edit'),
        removed: tr('移除', 'Remove'),
      })
        .map(([k, v]) => names(v, p.diff?.[k], labels))
        .join('')
      return (
        diff +
        p.versions
          .map(
            (
              v,
            ) => `<div class="psVer">${btn('version', version(v) + `<span>${mathText(v.summary || tr('快照', 'Snapshot'), esc, true)}<small>${esc(time(v.created, true))}</small></span>`, 'clock', 'subtle', `data-version="${v.version}" aria-pressed="${p.version === v.version}"`)}
        ${v.version === p.latest ? `<small>${tr('当前版本', 'Current version')}</small>` : btn('restore', tr('恢复', 'Restore'), 'rewind', 'subtle', `data-version="${v.version}"`)}</div>`,
          )
          .join('')
      )
    }
    const q = s.trim(),
      tokens = words(q),
      hl = marker(q, esc),
      groups = new Map()
    const serial = (b) => (b.kind === 'definition' ? 'D' : 'L') + String(b.num).padStart(2, '0')
    const blocks = p.blocks.filter((b) =>
      matches(tokens, serial(b), b.source_id, b.label, b.name, b.statement, b.section, b.module, b.file),
    )
    for (const b of blocks) {
      const group = b.public
        ? b.section || tr('公开声明', 'Public declarations')
        : tr('内部依赖', 'Internal dependencies')
      if (!groups.has(group)) groups.set(group, [])
      groups.get(group).push(b)
    }
    function item(b) {
      const def = b.kind === 'definition'
      const subtitle =
        q && !matches(tokens, title(b), serial(b), b.statement, b.section)
          ? [b.source_id, b.name, b.file, b.module].find((k) => k && tokens.some((t) => matches([t], k)))
          : b.statement || (!b.public && b.module)
      return `<button data-ps="block" ${blockAttr(b)} class="psBlock ${def ? 'def' : ''}">
        <b>${hl(serial(b))}</b>
        <span title="${esc(b.name)}">${origin(b)}${mathText(title(b), hl, true)}${subtitle && subtitle !== title(b) ? `<small>${text(q ? excerpt(subtitle, tokens) : subtitle, hl, true)}</small>` : ''}</span>${ic('next', 15)}</button>`
    }
    return (
      [...groups]
        .sort(
          ([a], [b]) =>
            Number(a === tr('内部依赖', 'Internal dependencies')) -
            Number(b === tr('内部依赖', 'Internal dependencies')),
        )
        .map(
          ([label, rows]) =>
            `<details class="psFold" ${label === tr('内部依赖', 'Internal dependencies') && !q ? '' : 'open'}><summary>${hl(label)} ${rows.length}${ic('down', 15)}</summary>${rows.map(item).join('')}</details>`,
        )
        .join('') || blank(tr('未找到声明', 'No declarations found'), 'search')
    )
  }
  // One catalog lease. Keep following its receipt after the dialog closes.
  let auditTimer
  function trackAudit(p, receipt) {
    if (selected !== p) return
    clearTimeout(auditTimer)
    p.audit_receipt = receipt
    const button = root()?.querySelector('[data-ps=audit]')
    if (!button) return
    button.innerHTML = receipt
      ? `<i class="spinner"></i>${tr('核验中', 'Verifying')}`
      : ic('shield', 16) + tr('核验', 'Verify')
    button.title = receipt ? tr('查看进度', 'View progress') : ''
    if (!receipt || ($('psAudit') && modal.open)) return
    auditTimer = setTimeout(async () => {
      if (selected !== p || !root() || ($('psAudit') && modal.open)) return
      try {
        const r = await api('audit_status', { id: p.id, version: p.version, receipt })
        if (p.audit_receipt === receipt) trackAudit(p, r.state === 'running' ? receipt : null)
      } catch {
        if (p.audit_receipt === receipt) trackAudit(p, null)
      }
    }, 1200)
  }
  function display(back = false) {
    const p = selected
    const exportLabel = tr('导出可读 Lean 工程 重新编译', 'Export readable Lean project Rebuild')
    root().innerHTML = `<div class="psHead">${btn('browse', tr('全部预设', 'All presets'), 'prev')}<div class="psActions">${p.external ? '' : btn('export', tr('导出', 'Export'), 'download', 'subtle', `aria-label="${exportLabel}" title="${exportLabel}"`)}${btn('audit', tr('核验', 'Verify'), 'shield')}${p.external ? btn('updateSource', tr('更新源码', 'Update source'), 'rewind') : btn('use', tr('使用预设', 'Use preset'), 'plus')}</div></div>
      <div class="psName">${esc(p.name)}${version(p)}</div>${p.summary ? `<p>${text(p.summary)}</p>` : ''}
      <div class="psTabs">${Object.entries({
        blocks: tr('内容', 'Contents'),
        versions: tr('版本', 'Version'),
        usage: tr('使用记录', 'Usage'),
      })
        .map(([k, v]) => btn(k, v, '', '', `aria-pressed="${k === page}"`))
        .join('')}${btn('files', tr('预览文件', 'Preview files'), 'file', '', 'aria-haspopup="dialog"')}</div>
      ${page === 'blocks' ? search(tr('搜索声明', 'Search declarations')) : ''}<div id="psContent">${body(blockQuery)}</div>`
    if ($('psQuery')) {
      $('psQuery').value = blockQuery
      $('psQuery').oninput = (e) => {
        if (e.isComposing) return
        blockQuery = e.target.value
        blockTop = 0
        set('psContent', body(blockQuery))
      }
      if (back && opened)
        $('psContent')
          .querySelectorAll('details')
          .forEach((d, i) => {
            d.open = opened[i] ?? d.open
          })
    }
    if (p.audit_receipt) trackAudit(p, p.audit_receipt)
    sheet.scrollTop = back ? blockTop : 0
  }
  async function detail(id, v, name) {
    clearTimeout(filterTimer)
    const t = ++ticket,
      el = root()
    if (!el) return
    try {
      const p = await api('detail', { id, ...(v ? { version: Number(v) } : {}) })
      if (t !== ticket || !el?.isConnected) return
      if (selected?.id !== p.id || selected?.version !== p.version) {
        blockQuery = ''
        blockTop = 0
        opened = null
      }
      selected = p
      p.latest = Math.max(...p.versions.map((v) => v.version))
      let d = 0,
        l = 0
      for (const b of p.blocks) b.num = b.kind === 'definition' ? ++d : ++l
      display()
      if (name) block(name)
    } catch (e) {
      if (t === ticket && el.isConnected) {
        el.innerHTML = btn('browse', tr('全部预设', 'All presets'), 'prev') + blank(esc(e.message), 'alert')
      }
    }
  }
  function block(name) {
    const map = new Map()
    for (const b of selected.blocks) {
      if (!b.private) map.set(b.name, map.has(b.name) ? null : b)
      if (b.module) map.set(keyOf(b.name, b.module), b)
    }
    const card = (b, path = []) => {
      const refs = (b.refs || []).filter((k) => k !== b.name && !path.includes(k) && map.get(k))
      return `<div class="signature"><div class="codeTop">${ic('lean', 16)}${path.length ? label(b) : `<span>${tr('完整代码', 'Full code')}</span>`}
        <div class="codeTools">
        ${b.file ? btn('files', '', 'file', 'icon', `${blockAttr(b)} title="${tr('预览文件', 'Preview files')}" aria-label="${tr('预览文件', 'Preview files')}"`) : ''}
        ${btn('copy', '', 'copy', 'icon', `${blockAttr(b)} title="${tr('复制 Lean 代码', 'Copy Lean code')}" aria-label="${tr('复制 Lean 代码', 'Copy Lean code')}"`)}</div></div>
        <pre tabindex="0">${syntax(b.code || '')}</pre>
        ${refs.map((k) => `<details class="psFold psNested" data-name="${esc(k)}"><summary>${label(map.get(k))} ${ic('down', 15)}</summary></details>`).join('')}</div>`
    }
    const b = map.get(name)
    if (!b) return toast(tr('此版本不含该声明', 'This declaration is missing from this version'))
    blockTop = sheet.scrollTop
    opened = [...root().querySelectorAll('#psContent details')].map((d) => d.open)
    root().innerHTML = `<div class="psHead">${btn('blocks', blockQuery ? tr('返回搜索', 'Back to search') : esc(selected.name), 'prev')}${btn('audit', tr('核验', 'Verify'), 'shield', 'subtle', blockAttr(b))}</div><div class="psName">${label(b)}${b.source_id ? `<small class="psVersion">${tr('来源', 'Source')} ${esc(b.source_id)}</small>` : ''}${b.private ? `<small class="psVersion">${esc(b.module)}</small>` : ''}</div>${b.statement && b.statement !== title(b) ? `<p>${text(b.statement)}</p>` : ''}${card(b)}`
    if (selected.audit_receipt) trackAudit(selected, selected.audit_receipt)
    root().addEventListener(
      'toggle',
      function expand(e) {
        const n = e.target
        if (!n.open || !n.matches('.psNested') || n.children.length > 1) return
        const path = [name]
        for (let a = n.parentElement.closest('.psNested'); a; a = a.parentElement.closest('.psNested'))
          path.push(a.dataset.name)
        n.insertAdjacentHTML('beforeend', card(map.get(n.dataset.name), path))
      },
      { capture: true, signal: newBlockSignal() },
    )
    sheet.scrollTop = 0
  }
  let expansions
  function newBlockSignal() {
    expansions?.abort()
    expansions = new AbortController()
    return expansions.signal
  }
  function popup(title, html, footer = '', state = '') {
    modal.dataset.state = state
    modal.innerHTML = `<div class="spaceHead"><h2 id="psTitle">${ic('library')}${title}</h2>${btn('close', '', 'close', 'icon', `aria-label="${tr('关闭', 'Close')}"`)}</div>
      <div class="spaceBody">${html}</div><p class="spaceError" role="alert"></p>${footer ? `<div class="spaceFoot">${footer}</div>` : ''}`
    if (!modal.open) modal.showModal()
  }
  const error = (e) => {
    modal.querySelector('.spaceError').textContent = e.message
  }
  function importPreset(url = '', previous = null) {
    const suffix = previous ? tr('保存新版本', 'Save new version') : tr('导入', 'Import')
    const repo =
      url ||
      (previous?.origin?.repo
        ? 'https://github.com/' +
          previous.origin.repo +
          (previous.origin.ref ? '/tree/' + previous.origin.ref : '')
        : '')
    popup(
      previous ? tr('更新源码', 'Update source') : tr('导入 Lean 工程', 'Import Lean project'),
      `
      <div class="psTabs" aria-label="${tr('导入来源', 'Import from')}">
        <button data-kind="directory">${tr('本机目录', 'Local folder')}</button><button data-kind="file">ZIP / Lean</button>
        <button data-kind="github">GitHub</button>
      </div>
      <div class="psImport">
        <div data-form="directory" class="psPath"><input id="psPath" placeholder="${tr('工程目录…', 'Project folder…')}" aria-label="${tr('工程目录', 'Project folder')}">
          <button id="psChoose" class="subtle">${ic('goal', 16)}${tr('选择', 'Choose')}</button></div>
        <input data-form="github" id="psRepo" aria-label="${tr('仓库地址', 'Repository URL')}" placeholder="https://github.com/owner/repo" value="${esc(repo)}">
        <button data-form="file" class="subtle" id="psUpload">${ic('file', 16)}<span>${tr('选择 .zip 或 .lean 文件', 'Select a .zip or .lean file')}</span></button>
        <input hidden id="psLocal" type="file" accept=".zip,.lean">
        ${previous ? `<strong>${esc(previous.name)} v${previous.latest + 1}</strong>` : `<input id="psImportName" aria-label="${tr('预设名称', 'Preset name')}" placeholder="${tr('预设名称（可选）', 'Preset name (optional)')}" maxlength="80">`}
        <small>${tr('仅保存源码快照，用于隔离核验。', 'Only a source snapshot is saved for isolated verification.')}</small>
      </div>`,
      btn('close', tr('取消', 'Cancel')) + `<button class="primary" id="psDoImport">${suffix}</button>`,
      'import',
    )
    const submit = $('psDoImport'),
      file = $('psLocal')
    const active = () => modal.open && submit.isConnected
    let source
    function use(kind) {
      source = kind
      for (const b of modal.querySelectorAll('[data-kind]'))
        b.setAttribute('aria-pressed', String(b.dataset.kind === kind))
      for (const el of modal.querySelectorAll('[data-form]')) el.hidden = el.dataset.form !== kind
      modal.querySelector('.spaceError').textContent = ''
    }
    use(repo ? 'github' : 'directory')
    for (const b of modal.querySelectorAll('[data-kind]')) b.onclick = () => use(b.dataset.kind)
    $('psChoose').onclick = async () => {
      try {
        const { path } = await post('/api/projects/pick', { kind: 'environment' })
        if (active() && path) $('psPath').value = path
      } catch (e) {
        if (active()) error(e)
      }
    }
    $('psUpload').onclick = () => file.click()
    file.onchange = () => {
      $('psUpload').querySelector('span').textContent =
        file.files[0]?.name || tr('选择 .zip 或 .lean 文件', 'Select a .zip or .lean file')
      modal.querySelector('.spaceError').textContent = ''
    }
    submit.onclick = async () => {
      const params = {
        source,
        ...(previous ? { id: previous.id, base: previous.latest } : { name: $('psImportName').value.trim() }),
      }
      submit.disabled = true
      submit.textContent = tr('导入中…', 'Importing…')
      try {
        if (source === 'directory') params.path = $('psPath').value.trim()
        if (source === 'github') params.url = $('psRepo').value.trim()
        if (source === 'file') {
          const f = file.files[0]
          if (!f || f.size > 16 * 1024 * 1024)
            throw Error(
              tr('请选择不超过 16 MiB 的 ZIP 或 Lean 文件', 'Choose a ZIP or Lean file up to 16 MiB'),
            )
          params.filename = f.name
          params.content = await new Promise((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(reader.result.split(',')[1])
            reader.onerror = () => reject(Error(tr('无法读取文件', 'Cannot read the file')))
            reader.readAsDataURL(f)
          })
        }
        if (!active()) return
        const pin = await api('import', params)
        if (!active()) return toast(tr('已导入 ', 'Imported ') + pin.name)
        modal.close()
        await jump(pin.id, pin.version)
        if (selected?.id === pin.id && selected.version === pin.version && root()) await auditPreset(selected)
      } catch (e) {
        if (active()) {
          error(e)
          submit.disabled = false
          submit.textContent = suffix
        }
      }
    }
  }

  const modeNames = {
    full: tr('完整核验', 'Full verification'),
    target: tr('指定目标', 'Choose targets'),
    quick: tr('快速编译', 'Quick build'),
    system: tr('环境检查', 'Environment check'),
  }
  function auditReport(result, p) {
    if (!result || result.state === 'idle') return ''
    if (result.state === 'running') {
      const progress =
        result.phase === 'compile'
          ? `${tr('编译模块', 'Building modules')} ${result.index} / ${result.total}`
          : result.phase === 'kernel'
            ? tr('内核重检与公理审计', 'Kernel recheck and axiom audit')
            : tr('检查环境', 'Checking environment')
      return pending(progress) + `<div class="psChecking">${esc(result.module || '')}</div>`
    }
    const title =
      {
        passed: tr('内核重检通过', 'Kernel recheck passed'),
        compiled: tr('编译通过 未重检', 'Compiled No recheck'),
        ready: tr('环境导入通过', 'Environment imports passed'),
        partial: tr('存在未完成项', 'Unfinished items'),
        static: tr('仅静态检查', 'Static check only'),
        failed: tr('核验未完成', 'Verification incomplete'),
      }[result.state] || tr('未完成', 'Incomplete')
    const sections = {
      sorry: tr('含占位证明', 'Contains placeholders'),
      dependent: tr('依赖未完成证明', 'Depends on unfinished proofs'),
      axiom: tr('额外公理', 'Extra axioms'),
      unchecked: tr('未覆盖', 'Not covered'),
      ok: tr('已核验', 'Verified'),
    }
    const sorted = Object.entries(sections)
    const previous = result.history?.find((h) => h.mode === result.mode && h.target === result.target)
    const old = previous && previous.receipt !== result.receipt
    const [mod, decl] = (result.target || '').split('#')
    const pin = metaLine([
      old ? tr('历史记录', 'Previous') : '',
      modeNames[result.mode],
      result.target ? decl || mod : '',
    ])
    const rows = result.rows || [],
      notes = result.errors || []
    const blocks = new Map(p.blocks?.map((b) => [keyOf(b.name, b.module), b]))
    const source = (row) => blocks.get(keyOf(row.name, row.module))
    // Full audits may omit successful generated constants. Show source
    // declarations consistently in both modes, plus every failed check.
    const groups = sorted
      .map(([state, heading]) => {
        const list = rows.filter((r) => r.state === state && (state !== 'ok' || source(r)))
        if (!list.length) return ''
        const extra = state === 'ok' ? result.passed - list.length : 0
        if (state === 'ok') heading = tr('已核验声明', 'Verified declarations')
        const note =
          extra > 0
            ? `<small>${tr(`另有 ${extra} 个辅助常量已核验，未在此列出`, `${extra} additional verified constants omitted`)}</small>`
            : ''
        return `<details class="psFold" ${state === 'ok' ? '' : 'open'}><summary>${heading} ${list.length}${extra > 0 ? ' <small>' + tr('内核常量', 'Kernel constants') + ' ' + result.passed + '</small>' : ''}${ic('down', 15)}</summary>${note}${list
          .map((row) => {
            const b = source(row)
            const info = row.axioms.join(tr('、', ', ')) || (row.module !== row.name && row.module)
            const line = `<span>${esc(row.name)}${info ? `<small>${esc(info)}</small>` : ''}</span>`
            return b ? btn('location', line, 'file', 'subtle', blockAttr(b)) : `<div>${line}</div>`
          })
          .join('')}</details>`
      })
      .join('')
    const complete = ['passed', 'ready'].includes(result.state)
    const declarations = rows.filter(source).length
    return `<div class="psOutcome" role="status" data-ok="${complete}">
      <strong>${ic(complete ? 'tick' : result.state === 'compiled' ? 'info' : 'alert', 17)}${title}</strong>
      <small title="${esc(result.target || '')}">${pin} <time>${esc(time(result.created, true))}${result.duration != null ? ' ' + esc(result.duration) + tr(' 秒', ' s') : ''}</time></small>
      ${result.constants ? `<p>${tr('声明', 'Declarations')} ${declarations}　${tr('内核常量', 'Kernel constants')} ${result.passed} / ${result.constants}　${tr('模块', 'Modules')} ${result.checked} / ${result.scope}</p>` : ''}
      ${result.message ? `<p>${esc(result.message)}</p>` : ''}
      ${notes.map((n) => `<p>${esc(n.file)}<br>${esc(n.message)}</p>`).join('')}
      ${groups}
      ${names(tr('超出所选范围', 'Outside scope'), result.omitted)}${names(tr('默认目标外模块（静态推断）', 'Outside default targets (inferred)'), result.outside)}
      ${
        result.digest
          ? `<details class="psFold"><summary>${tr('核验依据', 'Verification details')}${ic('down', 15)}</summary>
        <small>${esc(result.toolchain || tr('未指定工具链', 'No toolchain set'))}${result.mathlib ? '<br>Mathlib ' + esc(result.mathlib) : ''}<br>SHA-256</small>
        <div class="psHash"><code>${esc(result.digest)}</code>${btn('copyDigest', '', 'copy', 'icon', `title="${tr('复制 SHA-256', 'Copy SHA-256')}" aria-label="${tr('复制 SHA-256', 'Copy SHA-256')}"`)}</div></details>`
          : ''
      }
    </div>`
  }
  async function auditPreset(p, name = '', restore = null) {
    const ref = { id: p.id, version: p.version }
    const modes = p.system ? ['system'] : ['full', 'target', 'quick']
    const mode = name ? 'target' : modes[0]
    popup(
      tr('核验预设', 'Verify preset'),
      `<div class="psAuditHead"><h3>${esc(presetName(p))} ${version(p)}</h3>
        <select id="psHistory" aria-label="${tr('核验记录', 'Verification history')}" hidden></select>
      </div>
      <div id="psScope" hidden>
        ${p.system ? '' : `<div class="psRadios">${modes.map((k) => `<label><input type="radio" name="audit" value="${k}" ${mode === k ? 'checked' : ''}>${modeNames[k]}</label>`).join('')}</div>`}
        <input id="psTarget" autocomplete="off" list="psChoices" aria-describedby="psScopeNote" aria-label="${tr('声明或模块全名', 'Full declaration or module name')}" placeholder="${tr('声明或模块全名…', 'Full declaration or module name…')}" value="${esc(name)}" ${name ? '' : 'hidden'}>
        <datalist id="psChoices"></datalist><small id="psScopeNote"></small>
      </div>
      <div id="psAudit">${pending(tr('读取核验记录…', 'Loading results…'))}</div>`,
      btn('close', tr('关闭', 'Close')) +
        `<button id="psVerify" class="primary" disabled>${tr('开始核验', 'Start verification')}</button>`,
      'audit',
    )
    const scroll = modal.querySelector('.spaceBody')
    scroll.before(modal.querySelector('.psAuditHead'), $('psScope'))
    const action = $('psVerify'),
      content = $('psAudit'),
      scope = $('psScope'),
      history = $('psHistory'),
      input = $('psTarget'),
      choices = $('psChoices')
    const active = () => modal.open && action.isConnected
    const choice = () => (p.system ? 'system' : scope.querySelector('input:checked').value)
    const target = () => (choice() === 'target' ? input.value.trim() : '')
    // Module-only targets and shadowed/private declarations have disjoint qualified names.
    const modules = new Set(
      (p.files || []).flatMap(({ path }) =>
        path.endsWith('.lean') && !path.endsWith('/lakefile.lean')
          ? [path.split('/').slice(1).join('.').slice(0, -5)]
          : [],
      ),
    )
    const qualified = new Set([...modules].map((m) => m + '#'))
    const unique = new Map([...modules].map((m) => [m, m + '#']))
    for (const b of p.blocks || []) {
      const key = keyOf(b.name, b.module)
      qualified.add(key)
      unique.set(b.name, unique.has(b.name) ? null : key)
    }
    const canonical = (name) => unique.get(name) || name
    let last = null,
      receipts = [],
      pendingId = 0
    function showScope() {
      const selecting = choice() === 'target'
      input.hidden = !selecting
      if (selecting && !choices.childElementCount) {
        choices.innerHTML = [...qualified].map((key) => `<option value="${esc(key)}"></option>`).join('')
      }
      const value = target()
      const invalid = selecting && !!value && !qualified.has(value) && !unique.get(value)
      input.setAttribute('aria-invalid', String(invalid))
      $('psScopeNote').textContent = invalid
        ? unique.has(value)
          ? tr('有同名声明，请选择模块和声明。', 'Choose a module-qualified declaration.')
          : tr('请从当前预设中选择声明或模块。', 'Choose a declaration or module in this preset.')
        : {
            full: tr('重新编译并检查内核常量与公理。', 'Recompile and check kernel constants and axioms.'),
            target: tr(
              '输入声明全名，或选择「模块#声明」「模块#」。',
              'Use a full name, Module#declaration or Module#.',
            ),
            quick: tr('仅编译源码，不检查公理。', 'Compile only, skipping axiom checks.'),
            system: tr('检查工具链与导入。', 'Check the toolchain and imports.'),
          }[choice()]
      const match = (h) => !invalid && h.mode === choice() && canonical(h.target || '') === canonical(value)
      const same = last && match(last)
      const current = same ? last : receipts.find(match)
      history.value = current ? String(current.receipt) : ''
      content.hidden = !!last && last.state !== 'running' && !same
      action.disabled = selecting && (!value || invalid)
      action.textContent = current ? tr('再次核验', 'Verify again') : tr('开始核验', 'Start verification')
      return current
    }
    scope.oninput = () => {
      pendingId++
      modal.querySelector('.spaceError').textContent = ''
      const record = showScope()
      if (record && record !== last) poll(false, record.receipt)
    }
    history.onchange = () => poll(false, Number(history.value), true)
    content.onclick = (e) => {
      if (e.target.closest('[data-ps=copyDigest]')) return copy(last.digest)
      const fold = e.target.closest('summary')?.parentElement
      if (fold) {
        requestAnimationFrame(() => {
          if (!fold.isConnected || !fold.open) return
          const box = fold.getBoundingClientRect(),
            bounds = scroll.getBoundingClientRect()
          const overflow = box.bottom + 12 - bounds.bottom
          if (overflow > 0) scroll.scrollTop += Math.max(0, Math.min(overflow, box.top - bounds.top - 8))
        })
        return
      }
      const loc = e.target.closest('[data-ps=location]')
      if (!loc) return
      const b = p.blocks.find((b) => b.name === loc.dataset.name && b.module === loc.dataset.psModule)
      if (!b || !last?.receipt) return
      const position = {
        receipt: last.receipt,
        top: content.parentElement.scrollTop,
        opened: [...content.querySelectorAll('details')].map((el) => el.open),
        focus: [...content.querySelectorAll('[data-ps=location]')].indexOf(loc),
      }
      modal.addEventListener(
        'close',
        () => {
          if (!modal.open && modal.dataset.state === 'files' && selected === p && root())
            auditPreset(p, '', position)
        },
        { once: true },
      )
      preview(ref, b.file, b.line)
    }
    async function poll(start = false, receipt, select = false) {
      if (!active()) return
      const check = ++pendingId
      action.disabled = true
      try {
        const result = start
          ? await api('audit', { ...ref, mode: choice(), target: target() })
          : await api('audit_status', { ...ref, receipt })
        if (check !== pendingId) return
        const running = result.state === 'running'
        if (running || (p.audit_receipt && result.receipt === p.audit_receipt))
          trackAudit(p, running ? result.receipt : null)
        if (!active()) return
        receipts = result.history || []
        if (last === null && !receipt && !running) {
          const preferred = name
            ? receipts.find((h) => h.mode === 'target' && canonical(h.target) === canonical(name))
            : ['compiled', 'passed'].includes(result.state) && receipts.find((h) => h.mode === 'full')
          if (preferred && preferred.receipt !== result.receipt && (name || preferred.state === 'passed'))
            return poll(false, preferred.receipt, true)
        }
        last = result
        if (!p.system && (select || running || !name) && modes.includes(result.mode)) {
          scope.querySelector(`[value="${result.mode}"]`).checked = true
          input.value = result.target || ''
        }
        history.hidden = running || receipts.length < 2
        history.dataset.caption = `${tr('核验记录', 'History')} ${receipts.length}`
        history.innerHTML =
          '<option value="" hidden disabled></option>' +
          receipts
            .map((h, i) => {
              const [mod, decl] = (h.target || '').split('#')
              const label = [modeNames[h.mode], decl || mod].filter(Boolean).join(' ')
              const hint = (i ? '' : tr('最新记录 ', 'Latest ')) + time(h.created, true)
              return `<option value="${h.receipt}" title="${esc(h.target || label)}" data-hint="${esc(hint)}">${esc(label)}</option>`
            })
            .join('')
        scope.hidden = action.hidden = running
        modal.querySelector('[data-ps=close].subtle').textContent = running
          ? tr('后台核验', 'Verify in background')
          : tr('关闭', 'Close')
        modal.querySelector('.spaceError').textContent = ''
        content.innerHTML = auditReport(result, p)
        showScope()
        if (restore && result.receipt === restore.receipt) {
          content.querySelectorAll('details').forEach((el, i) => {
            el.open = restore.opened[i]
          })
          content.querySelectorAll('[data-ps=location]')[restore.focus]?.focus({ preventScroll: true })
          const top = restore.top
          requestAnimationFrame(() => {
            if (active() && last === result) content.parentElement.scrollTop = top
          })
          restore = null
        }
        if (running) setTimeout(() => poll(false, result.receipt, true), 900)
      } catch (e) {
        if (active() && check === pendingId) {
          content.innerHTML = ''
          error(e)
          action.hidden = scope.hidden = false
          showScope()
        }
      }
    }
    action.onclick = () => poll(true)
    return poll(false, restore?.receipt || p.audit_receipt || undefined)
  }
  async function audit(value = '') {
    if (!value || value === 'import' || value.startsWith('https://github.com/'))
      return importPreset(value === 'import' ? '' : value)
    if (value === 'basic' || value === 'mathlib') {
      const p = (await api('systems')).systems.find((p) => p.id === value)
      return auditPreset(p)
    }
    const [id, v] = value.split('@')
    if (!/^[a-f0-9]{24}$/.test(id)) throw Error(tr('请选择 Lean 预设', 'Choose a Lean preset'))
    await jump(id, v)
    if (selected?.id === id && root()) return auditPreset(selected)
  }

  // Optional first-use download. The server controls the toolchain and all
  // sources. Closing the dialog never publishes a commission.
  let showDownload
  async function ensureSystem(key) {
    if (key !== 'mathlib') return true
    const state = async () => (await api('systems')).systems.find((p) => p.id === key)
    const initial = await state()
    if (initial.ready) return true
    if (showDownload) {
      showDownload()
      return false
    }
    const t = ++revision
    popup(
      tr('首次准备环境', 'First-time setup'),
      `<p>${tr('首次使用需下载 Lean', 'First use downloads dependencies and build caches for Lean')} ${esc(initial.version)}${tr(' 的依赖和编译缓存，约占数 GB 空间。', '. Allow several GB of disk space.')}</p>`,
      btn('close', tr('取消', 'Cancel')) +
        btn('install', tr('下载并继续', 'Download and continue'), 'download', 'primary'),
      'install',
    )
    return new Promise((resolve) => {
      const action = modal.querySelector('[data-ps="install"]')
      const description = modal.querySelector('.spaceBody')
      description.setAttribute('role', 'status')
      let notice, row
      const visible = () => t === revision && modal.open && description.isConnected
      modal.addEventListener(
        'close',
        () => {
          if (action.disabled && showDownload) showDownload()
          resolve(false)
        },
        { once: true },
      )
      action.onclick = async () => {
        action.disabled = true
        action.textContent = tr('准备中…', 'Preparing…')
        const abort = modal.querySelector('.spaceFoot [data-ps="close"]')
        abort.textContent = tr('后台下载', 'Download in background')
        abort.title = tr('关闭后请重新确认委托', 'Confirm your task again after closing')
        description.innerHTML = mathlibPanel
        const started = performance.now()
        let active = true,
          timer
        showDownload = () => {
          notice = mathlibNotice(ic)
          notice(row)
        }
        const display = (progress) => {
          row = {
            status: 'installing',
            elapsed: Math.floor((performance.now() - started) / 1000),
            ...progress,
          }
          if (visible()) renderMathlib(description, row)
          else if (notice) notice(row)
          else showDownload()
        }
        display({ stage: 'deps' })
        const update = async () => {
          const info = await state().catch(() => null)
          if (!active) return
          if (info) display(info.progress || { stage: row.stage })
          timer = setTimeout(update, document.hidden ? 3500 : 900)
        }
        timer = setTimeout(update, 800)
        try {
          await api('install_mathlib')
          notice?.({ status: 'ready' })
          if (!visible()) return
          resolve(true)
          modal.close()
        } catch (e) {
          notice?.({ ...e.diagnostic, status: 'error' })
          if (!visible()) return
          description.textContent = e.diagnostic ? installFailure(e.diagnostic) : e.message
          action.disabled = false
          action.textContent = tr('重试', 'Retry')
          abort.textContent = tr('取消', 'Cancel')
        } finally {
          active = false
          clearTimeout(timer)
          showDownload = null
        }
      }
    })
  }
  function newPreset(position) {
    ++revision
    clearTimeout(previewTimer)
    const runs = view().index.filter((p) => p.state === 'completed')
    popup(
      tr('选择已交付项目', 'Choose a completed project'),
      search(tr('搜索项目', 'Search projects'), 'psSourceQuery') + '<div id="psRuns"></div>',
    )
    const draw = () => {
      const searchText = $('psSourceQuery').value,
        hl = marker(searchText, esc)
      modal.querySelector('#psRuns').innerHTML =
        runs
          .filter((r) => matches(words(searchText), projectName(r)))
          .map((r) =>
            btn(
              'source',
              mathText(projectName(r), hl, true) + `<small>${time(r.created, true)}</small>`,
              'goal',
              'psRow',
              `data-run="${esc(r.id)}"`,
            ),
          )
          .join('') || blank(tr('暂无已交付项目', 'No completed projects yet'), 'goal')
    }
    const input = $('psSourceQuery')
    input.value = position?.query || ''
    input.oninput = () => {
      draw()
      $('psRuns').scrollTop = 0
    }
    draw()
    $('psRuns').scrollTop = position?.top || 0
    input.focus({ preventScroll: true })
  }
  async function save(keys, initial = {}, thread, position) {
    const { f, run, entities, through } = view()
    if (!f?.final || !run?.manageable || through != null)
      return toast(
        tr('请在已验收的交付页整理', 'Prepare a preset from the Delivery tab of an accepted project'),
      )
    if (initial.run && run.id !== initial.run)
      return toast(tr('请返回整理来源项目', 'Return to the source project'))
    const id = run.id,
      t = ++revision
    const goals = f.tasks.filter((n) => n.status === 'accepted')
    const refs = new Map(goals.map((n) => [n.key, entities.claim(n.key)]))
    const picked = new Set(keys?.filter((k) => refs.has(k)) ?? refs.keys())
    const options = Object.entries({
      direct: tr('直接保存', 'Save directly'),
      all: tr('全项目整理', 'Entire project'),
      basic: tr('基础命题整理', 'Basic claims'),
    })
    const selectedMode = initial.mode || 'direct'
    const radios = options
      .map(
        ([k, label]) =>
          `<label><input type="radio" name="arrange" value="${k}" ${k === selectedMode ? 'checked' : ''}>${label}</label>`,
      )
      .join('')
    popup(
      tr('整理为 Lean 预设', 'Create a Lean preset'),
      `<h3>${tr('整理方式', 'Method')}</h3><div class="psRadios">${radios}</div>
      <label class="spaceField">${tr('保存至', 'Save to')}<select id="psDestination"><option value="">${tr('自动创建', 'Create automatically')}</option><option value="new">${tr('新建预设', 'New preset')}</option></select></label>
      <input id="psName" aria-describedby="psMethod" aria-label="${tr('预设名称', 'Preset name')}" placeholder="${tr('预设名称', 'Preset name')}" maxlength="80" hidden>
      <div id="psPick" hidden><div class="psHead"><label><input id="psAll" type="checkbox" checked><span id="psAllLabel"></span></label><small id="psCount"></small></div>
        ${search(tr('搜索命题、定义', 'Search claims or definitions'), 'psFilter')}<div id="psOptions"></div></div>
      <div id="psPreview"></div>`,
      `<small id="psMethod"></small>${btn('prepare', tr('继续', 'Continue'), '', 'primary')}`,
      'save',
    )
    if (position) {
      const back = document.createElement('button')
      back.type = 'button'
      back.className = 'icon'
      back.title = tr('返回项目搜索', 'Back to project search')
      back.setAttribute('aria-label', back.title)
      back.innerHTML = ic('prev', 17)
      back.onclick = () => newPreset(position)
      $('psTitle').querySelector('svg').replaceWith(back)
    }
    const mode = () => modal.querySelector('input[name=arrange]:checked').value
    const dest = $('psDestination')
    const name = $('psName')
    const ok = modal.querySelector('[data-ps=prepare]')
    const fold = (s) => s.trim().normalize('NFKC').toLowerCase()
    let existing = new Set(),
      deps = new Set(),
      selectable = [],
      bases = [],
      sending = false
    const prior = initial.id ? new Option(tr('正在读取…', 'Loading…'), initial.id) : null
    if (prior) dest.add(prior)
    dest.value = initial.id || (selectedMode === 'direct' || initial.name ? 'new' : '')
    name.value = initial.name || (run.title || '').slice(0, 80)
    const data = () => {
      const p = bases.find((p) => p.id === dest.value)
      return {
        run: id,
        mode: mode(),
        ...(mode() === 'direct' && picked.size !== goals.length ? { goals: [...picked] } : {}),
        ...(dest.value === 'new' ? { name: name.value.trim() } : p ? { id: p.id, base: p.version } : {}),
      }
    }
    function draw() {
      const q = $('psFilter').value,
        hl = marker(q, esc),
        tokens = words(q)
      const visible = goals.filter((n) =>
        matches(
          tokens,
          refs.get(n.key).id,
          n.statement,
          n.decl,
          refs.get(n.key).fullLabel,
          refs.get(n.key).label,
        ),
      )
      selectable = tokens.length ? visible.filter((n) => !deps.has(n.key)) : visible
      const count = selectable.filter((n) => picked.has(n.key)).length
      const hidden = picked.size - count
      $('psAllLabel').textContent = tokens.length
        ? tr('全选匹配项', 'Select matches')
        : tr('全部节点', 'All nodes')
      $('psAll').disabled = !selectable.length
      $('psAll').checked = !!count && count === selectable.length
      $('psAll').indeterminate = count > 0 && count < selectable.length
      set(
        'psOptions',
        visible
          .map((n) => {
            const e = refs.get(n.key),
              dep = deps.has(n.key) && !picked.has(n.key)
            return `<label title="${esc(n.statement)}"><input type="checkbox" value="${esc(n.key)}" ${picked.has(n.key) || dep ? 'checked' : ''} ${dep ? 'disabled' : ''}><b>${hl(e.id)}</b><span>${mathText(e.fullLabel || e.label, hl, true)}${!matches(tokens, e.id, e.fullLabel || e.label) ? `<small>${hl(excerpt([n.decl, n.statement].join(' '), tokens, 52))}</small>` : ''}</span>${dep ? `<small>${tr('依赖', 'Dependencies')}</small>` : ''}</label>`
          })
          .join('') || blank(tr('未找到声明', 'No declarations found'), 'search'),
      )
      $('psCount').innerHTML = metaLine(
        [
          tr('已选 ', 'Selected ') + picked.size,
          hidden && tr('隐藏 ', 'Hidden ') + hidden,
          deps.size && tr('依赖 ', 'Dependencies ') + deps.size,
        ].filter(Boolean),
      )
    }
    let seq = 0,
      ready = false
    function controls() {
      const d = data(),
        manual = d.mode === 'direct'
      $('psPick').hidden = d.mode !== 'direct'
      name.hidden = dest.value !== 'new'
      const validDestination = (dest.value === '' && d.mode !== 'direct') || (name.hidden ? !!d.id : !!d.name)
      const duplicate = !name.hidden && d.name && existing.has(fold(d.name))
      name.setAttribute('aria-invalid', String(!!duplicate))
      ok.disabled =
        sending ||
        !!duplicate ||
        !validDestination ||
        (d.mode === 'direct' && !picked.size) ||
        (d.mode === 'direct' && !ready)
      ok.textContent = sending
        ? tr('提交中…', 'Submitting…')
        : manual
          ? tr('核验预设', 'Verify preset')
          : tr('开始整理', 'Start')
      $('psMethod').textContent = duplicate
        ? tr('名称已存在，请改名或选择合并', 'Name in use. Rename or merge.')
        : manual
          ? tr('仅 Lean 核验', 'Lean checks only')
          : tr('整理将使用模型额度', 'Uses model credits')
    }
    function update() {
      const direct = mode() === 'direct'
      dest.options[0].hidden = dest.options[0].disabled = direct
      if (direct && !dest.value) dest.value = 'new'
      ready = false
      controls()
      const d = data()
      clearTimeout(previewTimer)
      const check = ++seq
      set('psPreview', '')
      deps.clear()
      if (d.mode !== 'direct') return
      draw()
      if (!picked.size) return
      set('psPreview', tr('检查依赖…', 'Checking dependencies…'))
      previewTimer = setTimeout(async () => {
        try {
          const r = await api('preview', { run: id, ...(d.goals ? { goals: d.goals } : {}) })
          if (check !== seq || t !== revision || !modal.open) return
          deps = new Set(r.dependencies.filter((k) => !picked.has(k)))
          draw()
          set(
            'psPreview',
            names(tr('内部声明', 'Internal declarations'), r.internal, r.labels) +
              names(tr('同模块额外内容', 'Also in this module'), r.extra, r.labels),
          )
          ready = true
          controls()
        } catch (e) {
          if (check === seq && t === revision && modal.open) set('psPreview', esc(e.message))
        }
      }, 220)
    }
    $('psFilter').oninput = draw
    $('psOptions').onchange = (e) => {
      const key = e.target.value
      if (e.target.checked) picked.add(key)
      else picked.delete(key)
      update()
    }
    $('psAll').onchange = () => {
      const checked = $('psAll').checked
      for (const { key } of selectable) {
        if (checked) picked.add(key)
        else picked.delete(key)
      }
      update()
    }
    modal.querySelectorAll('[name=arrange]').forEach((el) => (el.onchange = update))
    dest.onchange = () => {
      modal.querySelector('.spaceError').textContent = ''
      controls()
      if (!name.hidden) name.focus({ preventScroll: true })
    }
    name.oninput = () => {
      modal.querySelector('.spaceError').textContent = ''
      controls()
    }
    ok.onclick = async () => {
      if (ok.disabled) return
      sending = true
      controls()
      try {
        await view().pilot.organize(data(), thread)
        if (t === revision) modal.close()
      } catch (e) {
        if (t !== revision || !modal.open) return toast(e.message)
        sending = false
        controls()
        error(e)
      }
    }
    update()
    try {
      const { presets } = await list()
      existing = new Set(presets.map((p) => fold(p.name)))
      bases = presets.filter((p) => !p.external)
      if (t !== revision || !modal.open) return
      const choice = dest.value
      if (prior) prior.text = tr('原预设不可用', 'Original preset unavailable')
      for (const p of bases) {
        const label = p.name + ' v' + p.version
        if (p.id === initial.id) prior.text = label
        else dest.add(new Option(label, p.id))
      }
      dest.value = choice
      controls()
    } catch (e) {
      if (t === revision && modal.open) error(e)
    }
  }
  function reconfigure(request, thread) {
    return save(request.goals, request, thread)
  }
  // Read through the same snapshot for the manifest and the individual files.
  // Closing the reader never changes the active Pilot thread or starts a job.
  async function preview(ref, path, line) {
    const t = ++revision
    const key = ref.token ? { token: ref.token } : { id: ref.id, version: ref.version }
    popup(tr('文件预览', 'File preview'), pending(tr('读取目录…', 'Loading folder…')), '', 'files')
    const body = modal.querySelector('.spaceBody')
    const current = () => t === revision && modal.open && body.isConnected
    try {
      const { files, blocks } = await api('contents', key)
      if (!current()) return
      if (!files.length) {
        body.innerHTML = blank(tr('暂无文件', 'No files'), 'file')
        return
      }
      const entries = new Map(files.map((f) => [f.path, { ...f, declarations: [] }]))
      for (const b of blocks) entries.get(b.file)?.declarations.push(b)
      const folders = [
        tr('公开声明', 'Public declarations'),
        tr('内部依赖', 'Internal dependencies'),
        tr('工程文件', 'Project files'),
      ]
      for (const f of entries.values()) {
        f.group = f.declarations.some((b) => b.public) ? 0 : f.path.endsWith('.lean') ? 1 : 2
        f.terms = [
          ...new Set(
            [
              ...f.declarations.map((b) => b.name),
              f.path,
              ...f.declarations.flatMap((b) => [b.label, b.source_id, b.statement, b.section]),
            ].filter((value) => value && value !== f.label),
          ),
        ]
      }
      const ordered = [...entries.values()].sort((a, b) => a.group - b.group)
      const tool = (id, icon, name) =>
        `<button id="${id}" class="icon" title="${name}" aria-label="${name}">${ic(icon, 16)}</button>`
      $('psTitle').insertAdjacentHTML(
        'afterend',
        `<button id="psBack" class="subtle" aria-controls="psDirectory" aria-expanded="false">${ic('entry', 16)}${tr('目录', 'Directory')}</button>`,
      )
      body.innerHTML = `<div id="psDirectory">${search(tr('搜索文件或声明', 'Search files or declarations'), 'psLookup')}<div id="psPaths"></div></div>
        <div id="psReader"><div class="psToolbar">
          <strong id="psFilename"></strong>
          ${tool('psPathToggle', 'info', tr('原始路径', 'Original path'))}${tool('psFind', 'search', tr('查找代码', 'Find in code'))}${tool('psCopy', 'copy', tr('复制文件', 'Copy file'))}
        </div>
        <code id="psPath" hidden></code>
        <div id="psFindBar" hidden>${search(tr('查找代码', 'Find in code'), 'psNeedle')}<small id="psMatches" role="status"></small>
          ${tool('psEarlier', 'prev', tr('上一行', 'Previous line'))}${tool('psLater', 'next', tr('下一行', 'Next line'))}${tool('psHide', 'close', tr('关闭查找', 'Close search'))}</div>
        <div id="psSource"></div></div>`
      let active = entries.get(path) || ordered[0],
        request = 0,
        source = ''
      const paths = $('psPaths'),
        panel = $('psSource'),
        find = $('psFindBar'),
        needle = $('psNeedle'),
        copyFile = $('psCopy')
      function draw() {
        const q = $('psLookup').value.trim(),
          hl = marker(q, esc),
          tokens = words(q)
        paths.innerHTML =
          folders
            .map((name, i) => {
              const rows = ordered.filter((f) => f.group === i && matches(tokens, f.label, ...f.terms))
              return rows.length
                ? `<details class="psFold" ${q || !i || active.group === i ? 'open' : ''}>
            <summary>${name} ${rows.length} ${ic('down', 14)}</summary>
            ${rows
              .map(
                (
                  f,
                ) => `<button data-path="${esc(f.path)}" title="${esc(f.path)}" aria-pressed="${f === active}">
              ${ic(f.group === 2 ? 'file' : 'lean', 15)}<span>${mathText(f.label, hl, true)}${matches(tokens, f.label) ? '' : `<small>${hl(excerpt(f.terms.find((value) => matches(tokens, f.label, value)) || f.terms.join(' '), tokens, 60))}</small>`}</span></button>`,
              )
              .join('')}</details>`
                : ''
            })
            .join('') || blank(tr('未找到文件', 'File not found'), 'search')
      }
      $('psLookup').oninput = draw
      function directory(show) {
        body.classList.toggle('showIndex', show)
        $('psBack').setAttribute('aria-expanded', show)
        $('psBack').innerHTML = show
          ? ic('lean', 16) + tr('源码', 'Source')
          : ic('entry', 16) + tr('目录', 'Directory')
        if (show) paths.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' })
      }
      paths.onclick = (e) => {
        const b = e.target.closest('[data-path]')
        if (!b) return
        directory(false)
        for (const el of paths.querySelectorAll('[data-path]')) el.setAttribute('aria-pressed', el === b)
        const file = entries.get(b.dataset.path)
        const q = $('psLookup').value.trim().toLowerCase()
        const match =
          q &&
          file.declarations.find((b) =>
            [b.label, b.source_id, b.name, b.statement].join(' ').toLowerCase().includes(q),
          )
        if (file !== active || !source) load(file, match?.line)
        else if (match)
          panel.querySelector(`[data-line="${match.line}"]`)?.scrollIntoView({ block: 'center' })
      }
      $('psBack').onclick = () => directory(!body.classList.contains('showIndex'))
      $('psPathToggle').onclick = () => {
        $('psPath').hidden = !$('psPath').hidden
        $('psPathToggle').setAttribute('aria-expanded', !$('psPath').hidden)
      }
      copyFile.onclick = async () => {
        const id = request
        try {
          await navigator.clipboard.writeText(source)
          if (id !== request || !current()) return
          copyFile.innerHTML = ic('tick', 16)
          setTimeout(() => {
            if (id === request) copyFile.innerHTML = ic('copy', 16)
          }, 1200)
        } catch {
          if (id !== request || !current()) return
          const range = document.createRange()
          range.selectNodeContents(panel.querySelector('pre'))
          getSelection().removeAllRanges()
          getSelection().addRange(range)
        }
      }
      let hits = [],
        at = 0
      function move(by) {
        hits[at]?.classList.remove('psMatch')
        if (!hits.length) return
        at = (at + by + hits.length) % hits.length
        hits[at].classList.add('psMatch')
        hits[at].scrollIntoView({ block: 'center' })
        $('psMatches').textContent =
          `${at + 1} / ${hits.length} ${tr('行', hits.length === 1 ? 'line' : 'lines')}`
      }
      function locate() {
        hits[at]?.classList.remove('psMatch')
        const q = needle.value.toLowerCase()
        hits = markLines(panel, q)
        $('psEarlier').disabled = $('psLater').disabled = hits.length < 2
        $('psMatches').textContent = q ? tr('无匹配', 'No matches') : ''
        at = 0
        move(0)
      }
      $('psEarlier').onclick = () => move(-1)
      $('psLater').onclick = () => move(1)
      needle.oninput = locate
      $('psFind').onclick = () => {
        find.hidden = false
        needle.focus()
        needle.select()
      }
      $('psHide').onclick = () => {
        needle.value = ''
        find.hidden = true
        locate()
        $('psFind').focus()
      }
      body.onkeydown = (e) => {
        if (e.target === needle && e.key === 'Enter') move(e.shiftKey ? -1 : 1)
        if (e.key === 'Escape' && !find.hidden) {
          e.preventDefault()
          $('psHide').click()
        }
        if ((e.metaKey || e.ctrlKey) && e.key === 'f' && !body.classList.contains('showIndex')) {
          e.preventDefault()
          $('psFind').click()
        }
      }
      async function load(file, start) {
        const id = ++request
        active = file
        source = ''
        copyFile.disabled = true
        copyFile.innerHTML = ic('copy', 16)
        set('psFilename', compact(file.label))
        $('psPath').textContent = file.path
        panel.innerHTML = pending(tr('读取文件…', 'Reading file…'))
        locate()
        try {
          const data = await api('file', { ...key, path: file.path })
          if (!current() || id !== request) return
          source = data.content
          const markup = file.path.endsWith('.lean') ? syntax(source) : esc(source)
          panel.innerHTML =
            '<pre tabindex="0" dir="ltr">' +
            markup
              .split('\n')
              .map(
                (s, i, a) =>
                  `<code data-line="${i + 1}"${start === i + 1 ? ' class="psTarget"' : ''}>${s}${i === a.length - 1 ? '' : '\n'}</code>`,
              )
              .join('') +
            '</pre>'
          copyFile.disabled = false
          if (start) panel.querySelector('.psTarget')?.scrollIntoView({ block: 'center' })
          locate()
        } catch (e) {
          if (current() && id === request) panel.innerHTML = blank(esc(e.message), 'alert')
        }
      }
      draw()
      paths.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' })
      await load(active, line)
    } catch (e) {
      if (current()) body.innerHTML = blank(esc(e.message), 'alert')
    }
  }
  async function jump(id, v, name) {
    if (view().dialog !== 'presets') openSheet('presets', '', { link: true })
    page = 'blocks'
    return detail(id, v, name)
  }
  modal.addEventListener('close', () => {
    // close events are queued. A different dialog may already be using the same element.
    if (modal.open) return
    if (selected?.audit_receipt) trackAudit(selected, selected.audit_receipt)
    ++revision
    clearTimeout(previewTimer)
    modal.replaceChildren()
  })
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-ps]')
    if (!b || b.disabled) return
    const { ps, id, version: v, run, name, psModule } = b.dataset
    if (ps === 'prepare') return
    try {
      if (ps === 'close') {
        modal.close()
        return
      }
      if (ps === 'new') newPreset()
      if (ps === 'export') {
        const html = b.innerHTML
        b.disabled = true
        b.setAttribute('aria-busy', 'true')
        b.innerHTML = '<i class="spinner"></i>'
        toast(tr('编译核验中，可关闭侧栏', 'Rebuilding. You can close the sidebar.'))
        try {
          await downloadArchive('/api/presets', {
            action: 'export',
            id: selected.id,
            version: selected.version,
          })
          toast(tr('已导出', 'Exported'))
        } catch (err) {
          toast(err.message)
        } finally {
          b.disabled = false
          b.removeAttribute('aria-busy')
          b.innerHTML = html
        }
        return
      }
      if (ps === 'audit') await auditPreset(selected, keyOf(name, psModule))
      if (ps === 'auditSystem') await audit(id)
      if (ps === 'updateSource') importPreset('', selected)
      if (ps === 'import') importPreset()
      if (ps === 'save') await save()
      if (ps === 'source') {
        const position = { query: $('psSourceQuery').value, top: $('psRuns').scrollTop }
        const t = ++revision
        popup(
          tr('整理为 Lean 预设', 'Create a Lean preset'),
          pending(tr('读取项目…', 'Loading project…')),
          '',
          'save',
        )
        if (view().run?.id !== run || view().through != null) await select(run)
        if (t !== revision || !modal.open) return
        const current = view()
        if (
          current.run?.id !== run ||
          !current.f?.final ||
          !current.run.manageable ||
          current.through != null
        ) {
          newPreset(position)
          error(
            new Error(
              tr('此项目尚不可整理，请检查交付记录', 'This project is not ready. Check its delivery record.'),
            ),
          )
          return
        }
        await save(undefined, {}, undefined, position)
      }
      if (ps === 'detail') {
        shelfTop = sheet.scrollTop
        await jump(id, v)
      }
      if (ps === 'system') await studio.newProject({ initial: { system_env: id } })
      if (ps === 'version') await detail(selected.id, v)
      if (ps === 'blocks' || ps === 'versions' || ps === 'usage') {
        page = ps
        display(ps === 'blocks')
      }
      if (ps === 'browse') browse()
      if (ps === 'run') select(run)
      if (ps === 'use')
        await studio.newProject({
          initial: { preset: { id: selected.id, name: selected.name, version: selected.version } },
        })
      if (ps === 'copy')
        copy(selected.blocks.find((x) => x.name === name && (x.module || '') === psModule).code)
      if (ps === 'files') {
        const b = name && selected.blocks.find((x) => x.name === name && (x.module || '') === psModule)
        await preview({ id: selected.id, version: selected.version }, b?.file, b?.line)
      }
      if (ps === 'block') block(keyOf(name, psModule))
      if (ps === 'restore') {
        const request = { id: selected.id, version: Number(v), base: selected.latest }
        popup(
          tr('恢复预设版本', 'Restore preset version'),
          `<p>${esc(selected.name)} v${v} ${tr('将另存为新版。已使用此预设的项目保持原版本。', 'Saves a new version. Existing projects keep the version they already use.')}</p>`,
          btn('close', tr('取消', 'Cancel')) + btn('confirmRestore', tr('恢复', 'Restore'), '', 'primary'),
        )
        modal.querySelector('[data-ps=confirmRestore]').onclick = async (ev) => {
          const target = ev.currentTarget
          target.disabled = true
          try {
            const r = await api('restore', request)
            modal.close()
            await jump(r.id, r.version)
          } catch (e) {
            error(e)
            target.disabled = false
          }
        }
      }
    } catch (e) {
      b.disabled = false
      if (modal.open) error(e)
      else toast(e.message)
    }
  })
  const usable = async (...args) => {
    const data = await list(...args)
    return { ...data, presets: data.presets.filter((p) => !p.external) }
  }
  return { mount: layout, list: usable, jump, save, reconfigure, preview, ensureSystem, audit }
}
