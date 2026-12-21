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
  const text = (s) => mathText(String(s || ''), esc)
  const compact = (s) => mathText(s, esc, true)
  const title = (b) => b.label || (/(?:^|\.)TenonCore[0-9a-f]+$/i.test(b.name) ? '条件证明' : b.name)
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
    root().innerHTML = `<div class="shelfControls psShelfBar">${search('搜索预设、命题或定义')}
      ${btn('new', '新建预设', 'plus')}${btn('import', '', 'download', 'icon', 'aria-label="导入 Lean 工程" title="导入 Lean 工程"')}</div><div id="psShelf"></div>`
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
          const pin = p.revision ? 'Mathlib @ ' + p.revision : ''
          const caption = p.default ? '默认' : p.ready ? '' : '待准备'
          return `<div class="psSystemRow"><button class="psRow" data-ps="system" data-id="${esc(p.id)}" title="${esc(pin || p.name)}">
            <span class="psBadge">${ic(used ? 'tick' : 'lean', 18)}</span>
            <span><strong>${hl(p.name)}</strong><small>Lean ${esc(p.version)}</small></span>
            ${caption ? `<small>${caption}</small>` : ''}${ic('next', 15)}</button>${btn('auditSystem', '', 'shield', 'icon', `data-id="${esc(p.id)}" title="检查 ${esc(p.name)}" aria-label="检查 ${esc(p.name)}"`)}</div>`
        }
        const latest = presets.find((it) => it.id === p.id)
        const upgrade = used && latest?.version > p.version
        return `<button class="psRow" data-ps="detail" ${uid(p)}>
          <span class="psBadge">${ic(used ? 'tick' : 'layers', 18)}</span>
          <span><strong>${hl(p.name)}</strong>${
            upgrade
              ? `<small>可用新版 v${latest.version}</small>`
              : p.match || p.summary || p.count
                ? `<small>${mathText(p.match || p.summary || p.count + ' 个声明', hl, true)}</small>`
                : ''
          }</span>
          ${version(p)}${ic('next', 15)}</button>`
      }
      const used = current && !query,
        others = used ? presets.filter((p) => p.id !== current.id || p.version !== current.version) : presets
      const defaults = systems.filter(
        (p) =>
          (!used || current.id !== p.id || current.version !== p.version) &&
          matches(words(query), p.name, 'Lean ' + p.version, p.default ? '默认' : ''),
      )
      shelf.innerHTML =
        (used ? `<h3>当前使用</h3>${row(current, true)}` : '') +
        (defaults.length ? '<h3>系统预设</h3>' + defaults.map((p) => row(p)).join('') : '') +
        (others.length
          ? '<h3>我的预设</h3>' + others.map((p) => row(p)).join('')
          : used || defaults.length
            ? ''
            : blank(query ? '没有匹配的预设' : '暂无预设'))
      sheet.scrollTop = shelfTop
    } catch (e) {
      if (t === ticket) shelf.innerHTML = blank(esc(e.message), 'alert') + btn('browse', '重新读取', 'rewind')
    } finally {
      if (t === ticket) shelf.inert = false
    }
  }
  function names(heading, items = [], labels = {}) {
    return items.length
      ? `<details class="psFold"><summary>${heading} · ${items.length} ${ic('down', 15)}</summary>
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
          .join('') || blank('暂无使用记录', 'goal')
      )
    }
    if (page === 'versions') {
      const labels = Object.fromEntries(p.blocks.map((b) => [b.name, title(b)]))
      const diff = Object.entries({ added: '新增', changed: '修改', removed: '移除' })
        .map(([k, v]) => names(v, p.diff?.[k], labels))
        .join('')
      return (
        diff +
        p.versions
          .map(
            (
              v,
            ) => `<div class="psVer">${btn('version', version(v) + `<span>${mathText(v.summary || '快照', esc, true)}<small>${esc(time(v.created, true))}</small></span>`, 'clock', 'subtle', `data-version="${v.version}" aria-pressed="${p.version === v.version}"`)}
        ${v.version === p.latest ? '<small>当前版本</small>' : btn('restore', '恢复', 'rewind', 'subtle', `data-version="${v.version}"`)}</div>`,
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
      matches(tokens, serial(b), b.label, b.name, b.statement, b.section, b.module, b.file),
    )
    for (const b of blocks) {
      const group = b.public ? b.section || '公开声明' : '内部依赖'
      if (!groups.has(group)) groups.set(group, [])
      groups.get(group).push(b)
    }
    function item(b) {
      const def = b.kind === 'definition'
      const subtitle =
        q && !matches(tokens, title(b), serial(b), b.statement, b.section)
          ? [b.name, b.file, b.module].find((k) => k && tokens.some((t) => matches([t], k)))
          : b.statement || (!b.public && b.module)
      return `<button data-ps="block" ${blockAttr(b)} class="psBlock ${def ? 'def' : ''}">
        <b>${hl(serial(b))}</b>
        <span title="${esc(b.name)}">${mathText(title(b), hl, true)}${subtitle && subtitle !== title(b) ? `<small>${mathText(q ? excerpt(subtitle, tokens) : subtitle, hl, true)}</small>` : ''}</span>${ic('next', 15)}</button>`
    }
    return (
      [...groups]
        .sort(([a], [b]) => Number(a === '内部依赖') - Number(b === '内部依赖'))
        .map(
          ([label, rows]) =>
            `<details class="psFold" ${label === '内部依赖' && !q ? '' : 'open'}><summary>${hl(label)} · ${rows.length}${ic('down', 15)}</summary>${rows.map(item).join('')}</details>`,
        )
        .join('') || blank('未找到声明', 'search')
    )
  }
  function display(back = false) {
    const p = selected
    root().innerHTML = `<div class="psHead">${btn('browse', '全部预设', 'prev')}<div class="psActions">${btn('audit', '核验', 'shield')}${p.external ? btn('updateSource', '更新源码', 'rewind') : btn('use', '使用预设', 'plus')}</div></div>
      <div class="psName">${esc(p.name)}${version(p)}</div>${p.summary ? `<p>${text(p.summary)}</p>` : ''}
      <div class="psTabs">${Object.entries({ blocks: '内容', versions: '版本', usage: '使用记录' })
        .map(([k, v]) => btn(k, v, '', '', `aria-pressed="${k === page}"`))
        .join('')}${btn('files', '预览文件', 'file', '', 'aria-haspopup="dialog"')}</div>
      ${page === 'blocks' ? search('搜索声明') : ''}<div id="psContent">${body(blockQuery)}</div>`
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
        el.innerHTML = btn('browse', '全部预设', 'prev') + blank(esc(e.message), 'alert')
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
      return `<div class="signature"><div class="codeTop">${ic('lean', 16)}${path.length ? label(b) : '<span>完整代码</span>'}
        <div class="codeTools">
        ${b.file ? btn('files', '', 'file', 'icon', `${blockAttr(b)} title="预览文件" aria-label="预览文件"`) : ''}
        ${btn('copy', '', 'copy', 'icon', `${blockAttr(b)} title="复制 Lean 代码" aria-label="复制 Lean 代码"`)}</div></div>
        <pre tabindex="0">${syntax(b.code || '')}</pre>
        ${refs.map((k) => `<details class="psFold psNested" data-name="${esc(k)}"><summary>${label(map.get(k))} ${ic('down', 15)}</summary></details>`).join('')}</div>`
    }
    const b = map.get(name)
    if (!b) return toast('此版本不含该声明')
    blockTop = sheet.scrollTop
    opened = [...root().querySelectorAll('#psContent details')].map((d) => d.open)
    root().innerHTML = `<div class="psHead">${btn('blocks', blockQuery ? '返回搜索' : esc(selected.name), 'prev')}${btn('audit', '核验', 'shield', 'subtle', blockAttr(b))}</div><div class="psName">${label(b)}${b.private ? `<small class="psVersion">${esc(b.module)}</small>` : ''}</div>${b.statement && b.statement !== title(b) ? `<p>${text(b.statement)}</p>` : ''}${card(b)}`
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
    modal.innerHTML = `<div class="spaceHead"><h2 id="psTitle">${ic('library')}${title}</h2>${btn('close', '', 'close', 'icon', 'aria-label="关闭"')}</div>
      <div class="spaceBody">${html}</div><p class="spaceError" role="alert"></p>${footer ? `<div class="spaceFoot">${footer}</div>` : ''}`
    if (!modal.open) modal.showModal()
  }
  const error = (e) => {
    modal.querySelector('.spaceError').textContent = e.message
  }
  function importPreset(url = '', previous = null) {
    const suffix = previous ? '保存新版本' : '导入'
    const repo =
      url ||
      (previous?.origin?.repo
        ? 'https://github.com/' +
          previous.origin.repo +
          (previous.origin.ref ? '/tree/' + previous.origin.ref : '')
        : '')
    popup(
      previous ? '更新源码' : '导入 Lean 工程',
      `
      <div class="psTabs" aria-label="导入来源">
        <button data-kind="directory">本机目录</button><button data-kind="file">ZIP / Lean</button>
        <button data-kind="github">GitHub</button>
      </div>
      <div class="psImport">
        <div data-form="directory" class="psPath"><input id="psPath" placeholder="工程目录…" aria-label="工程目录">
          <button id="psChoose" class="subtle">${ic('goal', 16)}选择</button></div>
        <input data-form="github" id="psRepo" aria-label="仓库地址" placeholder="https://github.com/owner/repo" value="${esc(repo)}">
        <button data-form="file" class="subtle" id="psUpload">${ic('file', 16)}<span>选择 .zip 或 .lean 文件</span></button>
        <input hidden id="psLocal" type="file" accept=".zip,.lean">
        ${previous ? `<strong>${esc(previous.name)} · v${previous.latest + 1}</strong>` : '<input id="psImportName" aria-label="预设名称" placeholder="预设名称（可选）" maxlength="80">'}
        <small>仅保存源码快照，用于隔离核验。</small>
      </div>`,
      btn('close', '取消') + `<button class="primary" id="psDoImport">${suffix}</button>`,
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
      $('psUpload').querySelector('span').textContent = file.files[0]?.name || '选择 .zip 或 .lean 文件'
      modal.querySelector('.spaceError').textContent = ''
    }
    submit.onclick = async () => {
      const params = {
        source,
        ...(previous ? { id: previous.id, base: previous.latest } : { name: $('psImportName').value.trim() }),
      }
      submit.disabled = true
      submit.textContent = '导入中…'
      try {
        if (source === 'directory') params.path = $('psPath').value.trim()
        if (source === 'github') params.url = $('psRepo').value.trim()
        if (source === 'file') {
          const f = file.files[0]
          if (!f || f.size > 16 * 1024 * 1024) throw Error('请选择不超过 16 MiB 的 ZIP 或 Lean 文件')
          params.filename = f.name
          params.content = await new Promise((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(reader.result.split(',')[1])
            reader.onerror = () => reject(Error('无法读取文件'))
            reader.readAsDataURL(f)
          })
        }
        if (!active()) return
        const pin = await api('import', params)
        if (!active()) return toast('已导入 ' + pin.name)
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

  const modeNames = { full: '完整核验', target: '指定目标', quick: '快速编译', system: '环境检查' }
  function auditReport(result, p) {
    if (!result || result.state === 'idle') return ''
    if (result.state === 'running') {
      const progress =
        result.phase === 'compile'
          ? `编译模块 ${result.index} / ${result.total}`
          : result.phase === 'kernel'
            ? '内核重检与公理审计'
            : '检查环境'
      return pending(progress) + `<div class="psChecking">${esc(result.module || '')}</div>`
    }
    const title =
      {
        passed: '内核重检通过',
        compiled: '编译通过 · 未重检',
        ready: '环境导入通过',
        partial: '存在未完成项',
        static: '仅静态检查',
        failed: '核验未完成',
      }[result.state] || '未完成'
    const sections = {
      sorry: '含占位证明',
      dependent: '依赖未完成证明',
      axiom: '额外公理',
      unchecked: '未覆盖',
      ok: '已核验',
    }
    const sorted = Object.entries(sections)
    const pin = `${modeNames[result.mode] || ''}${result.target ? ' · ' + esc(result.target) : ''}`
    const rows = result.rows || [],
      notes = result.errors || []
    const groups = sorted
      .map(([state, heading]) => {
        const list = rows.filter((r) => r.state === state)
        if (!list.length) return ''
        return `<details class="psFold" ${state === 'ok' ? '' : 'open'}><summary>${heading} · ${list.length}${ic('down', 15)}</summary>${list
          .map((row) => {
            const b = p.blocks?.find((b) => b.name === row.name && b.module === row.module)
            const line = `<span>${esc(row.name)}<small>${esc(row.axioms.join('、') || row.module)}</small></span>`
            return b ? btn('location', line, 'file', 'subtle', blockAttr(b)) : `<div>${line}</div>`
          })
          .join('')}</details>`
      })
      .join('')
    const complete = ['passed', 'ready'].includes(result.state)
    return `<div class="psOutcome" role="status" data-ok="${complete}">
      <strong>${ic(complete ? 'tick' : result.state === 'compiled' ? 'info' : 'alert', 17)}${title}</strong>
      <small>${pin} · ${esc(time(result.created, true))}${result.duration != null ? ' · ' + esc(result.duration) + ' 秒' : ''}</small>
      ${result.constants ? `<p>内核常量 ${result.passed} / ${result.constants}　模块 ${result.checked} / ${result.scope}</p>` : ''}
      ${result.message ? `<p>${esc(result.message)}</p>` : ''}
      ${notes.map((n) => `<p>${esc(n.file)}<br>${esc(n.message)}</p>`).join('')}
      ${groups}
      ${names('超出所选范围', result.omitted)}${names('默认目标外模块（静态推断）', result.outside)}
      ${
        result.digest
          ? `<details class="psFold"><summary>核验依据${ic('down', 15)}</summary>
        <small>${esc(result.toolchain || '未指定工具链')}${result.mathlib ? '<br>Mathlib · ' + esc(result.mathlib) : ''}<br>SHA-256 · ${esc(result.digest)}</small></details>`
          : ''
      }
    </div>`
  }
  async function auditPreset(p, name = '') {
    const ref = { id: p.id, version: p.version }
    const modes = p.system ? ['system'] : ['full', 'target', 'quick']
    const mode = name ? 'target' : modes[0]
    popup(
      '核验预设',
      `<h3>${esc(p.name)} ${version(p)}</h3>
      <div id="psScope" hidden>
        ${p.system ? '' : `<div class="psRadios">${modes.map((k) => `<label><input type="radio" name="audit" value="${k}" ${mode === k ? 'checked' : ''}>${modeNames[k]}</label>`).join('')}</div>`}
        <input id="psTarget" aria-label="声明或模块全名" placeholder="声明或模块全名…" value="${esc(name)}" ${name ? '' : 'hidden'}>
        <small id="psScopeNote"></small>
      </div>
      <div id="psAudit">${pending('读取核验记录…')}</div>`,
      btn('close', '关闭') + '<button id="psVerify" class="primary" disabled>开始核验</button>',
      'audit',
    )
    const action = $('psVerify'),
      content = $('psAudit'),
      scope = $('psScope')
    const active = () => modal.open && action.isConnected
    const choice = () => (p.system ? 'system' : scope.querySelector('input:checked').value)
    const target = () => (choice() === 'target' ? $('psTarget').value.trim() : '')
    let last = null
    function showScope() {
      $('psTarget').hidden = choice() !== 'target'
      $('psScopeNote').textContent = {
        full: '重编译源码并重检内核常量。',
        target: '核验目标及其依赖。重名时用「模块#声明」或「模块#」。',
        quick: '仅编译源码，不检查公理。',
        system: '仅检查工具链与导入，不逐条核验系统库。',
      }[choice()]
      const same = last && last.mode === choice() && (last.target || '') === target()
      content.hidden = !!last && last.state !== 'running' && !same
      action.textContent = same ? '再次核验' : '开始核验'
    }
    scope.oninput = showScope
    showScope()
    content.onclick = (e) => {
      const loc = e.target.closest('[data-ps=location]')
      if (!loc) return
      const b = p.blocks.find((b) => b.name === loc.dataset.name && b.module === loc.dataset.psModule)
      if (b) preview(ref, b.file, b.line)
    }
    async function poll(start = false) {
      if (!active()) return
      action.disabled = true
      try {
        const result = start
          ? await api('audit', { ...ref, mode: choice(), target: target() })
          : await api('audit_status', ref)
        if (!active()) return
        last = result
        const running = result.state === 'running'
        if (!p.system && !name && modes.includes(result.mode)) {
          scope.querySelector(`[value="${result.mode}"]`).checked = true
          $('psTarget').value = result.target || ''
        }
        showScope()
        scope.hidden = running
        action.hidden = running
        modal.querySelector('[data-ps=close].subtle').textContent = running ? '后台核验' : '关闭'
        modal.querySelector('.spaceError').textContent = ''
        content.innerHTML = auditReport(result, p)
        if (running) setTimeout(poll, 900)
        else action.disabled = false
      } catch (e) {
        if (active()) {
          content.innerHTML = ''
          error(e)
          action.hidden = scope.hidden = action.disabled = false
        }
      }
    }
    action.onclick = () => poll(true)
    return poll()
  }
  async function audit(value = '') {
    if (!value || value === 'import' || value.startsWith('https://github.com/'))
      return importPreset(value === 'import' ? '' : value)
    if (value === 'basic' || value === 'mathlib') {
      const p = (await api('systems')).systems.find((p) => p.id === value)
      return auditPreset(p)
    }
    const [id, v] = value.split('@')
    if (!/^[a-f0-9]{24}$/.test(id)) throw Error('请选择 Lean 预设')
    await jump(id, v)
    if (selected?.id === id && root()) return auditPreset(selected)
  }

  // Optional first-use download. The server controls the toolchain and all
  // sources. Closing the dialog never publishes a commission.
  async function ensureSystem(key) {
    if (key !== 'mathlib') return true
    const state = async () => (await api('systems')).systems.find((p) => p.id === key)
    const initial = await state()
    if (initial.ready) return true
    const t = ++revision
    popup(
      '首次准备环境',
      `<p>首次使用需下载 Lean ${esc(initial.version)} 的依赖和编译缓存，约占数 GB 空间。</p>`,
      btn('close', '取消') + btn('install', '下载并继续', 'download', 'primary'),
      'install',
    )
    return new Promise((resolve) => {
      const action = modal.querySelector('[data-ps="install"]')
      const description = modal.querySelector('.spaceBody p')
      description.setAttribute('role', 'status')
      let timer
      modal.addEventListener(
        'close',
        () => {
          clearTimeout(timer)
          resolve(false)
        },
        { once: true },
      )
      action.onclick = async () => {
        action.disabled = true
        action.textContent = '准备中…'
        const abort = modal.querySelector('.spaceFoot [data-ps="close"]')
        abort.textContent = '后台下载'
        abort.title = '关闭后请重新确认委托'
        description.textContent = '获取锁定依赖…'
        const update = async () => {
          const info = await state().catch(() => null)
          if (t !== revision || !modal.open || !action.disabled) return
          if (info?.stage) description.textContent = info.stage + '…'
          timer = setTimeout(update, 1300)
        }
        timer = setTimeout(update, 800)
        try {
          await api('install_mathlib')
          if (t !== revision || !modal.open) return
          resolve(true)
          modal.close()
        } catch (e) {
          if (t !== revision || !modal.open) return
          description.textContent = e.message
          action.disabled = false
          action.textContent = '重试'
          abort.textContent = '取消'
        } finally {
          clearTimeout(timer)
        }
      }
    })
  }
  function newPreset(position) {
    ++revision
    clearTimeout(previewTimer)
    const runs = view().index.filter((p) => p.state === 'completed')
    popup('选择已交付项目', search('搜索项目', 'psSourceQuery') + '<div id="psRuns"></div>')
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
          .join('') || blank('暂无已交付项目', 'goal')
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
    if (!f?.final || !run?.manageable || through != null) return toast('请在已验收的交付页整理')
    if (initial.run && run.id !== initial.run) return toast('请返回整理来源项目')
    const id = run.id,
      t = ++revision
    const goals = [...f.nodes.values()].filter((n) => !n.group && !n.archived && n.status === 'accepted')
    const refs = new Map(goals.map((n) => [n.key, entities.claim(n.key)]))
    const picked = new Set(keys?.filter((k) => refs.has(k)) || [])
    const options = Object.entries({ all: '全项目整理', basic: '基础命题整理', direct: '直接保存' })
    const selectedMode = initial.mode || (keys ? 'direct' : 'basic')
    const radios = options
      .map(
        ([k, label]) =>
          `<label><input type="radio" name="arrange" value="${k}" ${k === selectedMode ? 'checked' : ''}>${label}</label>`,
      )
      .join('')
    popup(
      '整理为 Lean 预设',
      `<h3>整理方式</h3><div class="psRadios">${radios}</div>
      <label class="spaceField">保存至<select id="psDestination"><option value="">自动创建</option><option value="new">新建预设</option></select></label>
      <input id="psName" aria-label="预设名称" placeholder="预设名称" maxlength="80" hidden>
      <div id="psPick" hidden><div class="psHead"><label><input id="psAll" type="checkbox" checked>全部节点</label><small id="psCount"></small></div>
        ${search('搜索命题、定义', 'psFilter')}<div id="psOptions"></div></div>
      <div id="psPreview"></div>`,
      `<small id="psMethod"></small>${btn('prepare', '继续', '', 'primary')}`,
      'save',
    )
    if (position) {
      const back = document.createElement('button')
      back.type = 'button'
      back.className = 'icon'
      back.title = '返回项目搜索'
      back.setAttribute('aria-label', back.title)
      back.innerHTML = ic('prev', 17)
      back.onclick = () => newPreset(position)
      $('psTitle').querySelector('svg').replaceWith(back)
    }
    if (keys) $('psAll').checked = false
    const mode = () => modal.querySelector('input[name=arrange]:checked').value
    const dest = $('psDestination')
    const name = $('psName')
    const ok = modal.querySelector('[data-ps=prepare]')
    let deps = new Set(),
      bases = [],
      sending = false
    const prior = initial.id ? new Option('正在读取…', initial.id) : null
    if (prior) dest.add(prior)
    dest.value = initial.id || (initial.name ? 'new' : '')
    name.value = initial.name || ''
    const data = () => {
      const p = bases.find((p) => p.id === dest.value)
      return {
        run: id,
        mode: mode(),
        ...(mode() === 'direct' && !$('psAll').checked ? { goals: [...picked] } : {}),
        ...(dest.value === 'new' ? { name: name.value.trim() } : p ? { id: p.id, base: p.version } : {}),
      }
    }
    function draw() {
      const q = $('psFilter').value,
        hl = marker(q, esc),
        tokens = words(q)
      const all = $('psAll').checked
      set(
        'psOptions',
        goals
          .filter((n) =>
            matches(
              tokens,
              refs.get(n.key).id,
              n.statement,
              n.decl,
              refs.get(n.key).fullLabel,
              refs.get(n.key).label,
            ),
          )
          .map((n) => {
            const e = refs.get(n.key),
              dep = deps.has(n.key) && !picked.has(n.key)
            return `<label title="${esc(n.statement)}"><input type="checkbox" value="${esc(n.key)}" ${all || picked.has(n.key) || dep ? 'checked' : ''} ${dep ? 'disabled' : ''}><b>${hl(e.id)}</b><span>${mathText(e.fullLabel || e.label, hl, true)}${!matches(tokens, e.id, e.fullLabel || e.label) ? `<small>${hl(excerpt([n.decl, n.statement].join(' '), tokens, 52))}</small>` : ''}</span>${dep ? '<small>依赖</small>' : ''}</label>`
          })
          .join('') || blank('未找到声明', 'search'),
      )
      $('psCount').textContent = all ? `已选 ${goals.length}` : `已选 ${picked.size} · 依赖 ${deps.size}`
    }
    let seq = 0,
      ready = false
    function controls() {
      const d = data(),
        manual = d.mode === 'direct' && !!d.name
      $('psPick').hidden = d.mode !== 'direct'
      name.hidden = dest.value !== 'new'
      const validDestination = dest.value === '' || (name.hidden ? !!d.id : !!d.name)
      ok.disabled = sending || !validDestination || d.goals?.length === 0 || (d.mode === 'direct' && !ready)
      ok.textContent = sending ? '提交中…' : manual ? '核验预设' : '开始整理'
      $('psMethod').textContent = manual ? '仅 Lean 核验' : 'Curator · 使用模型额度'
    }
    function update() {
      ready = false
      controls()
      const d = data()
      clearTimeout(previewTimer)
      const check = ++seq
      set('psPreview', '')
      deps.clear()
      if (d.mode !== 'direct') return
      draw()
      if (d.goals?.length === 0) return
      set('psPreview', '检查依赖…')
      previewTimer = setTimeout(async () => {
        try {
          const r = await api('preview', { run: id, ...(d.goals ? { goals: d.goals } : {}) })
          if (check !== seq || t !== revision || !modal.open) return
          deps = new Set(r.dependencies)
          draw()
          set(
            'psPreview',
            names('内部声明', r.internal, r.labels) + names('同模块额外内容', r.extra, r.labels),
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
      if ($('psAll').checked) {
        goals.forEach((n) => picked.add(n.key))
        $('psAll').checked = false
      }
      if (e.target.checked) picked.add(key)
      else picked.delete(key)
      update()
    }
    $('psAll').onchange = () => {
      picked.clear()
      update()
    }
    modal.querySelectorAll('[name=arrange]').forEach((el) => (el.onchange = update))
    dest.onchange = () => {
      modal.querySelector('.spaceError').textContent = ''
      controls()
      if (!name.hidden) name.focus({ preventScroll: true })
    }
    name.oninput = controls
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
      bases = (await list()).presets.filter((p) => !p.external)
      if (t !== revision || !modal.open) return
      const choice = dest.value
      if (prior) prior.text = '原预设不可用'
      for (const p of bases) {
        const label = p.name + ' · v' + p.version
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
    popup('文件预览', pending('读取目录…'), '', 'files')
    const body = modal.querySelector('.spaceBody')
    const current = () => t === revision && modal.open && body.isConnected
    try {
      const { files, blocks } = await api('contents', key)
      if (!current()) return
      if (!files.length) {
        body.innerHTML = blank('暂无文件', 'file')
        return
      }
      const entries = new Map(files.map((f) => [f.path, { ...f, declarations: [] }]))
      for (const b of blocks) entries.get(b.file)?.declarations.push(b)
      const folders = ['公开声明', '内部依赖', '工程文件']
      for (const f of entries.values()) {
        f.group = f.declarations.some((b) => b.public) ? 0 : f.path.endsWith('.lean') ? 1 : 2
        f.keywords = [
          f.path,
          f.label,
          ...f.declarations.flatMap((b) => [b.name, b.label, b.statement, b.section]),
        ]
          .join(' ')
          .toLowerCase()
      }
      const ordered = [...entries.values()].sort((a, b) => a.group - b.group)
      const tool = (id, icon, name) =>
        `<button id="${id}" class="icon" title="${name}" aria-label="${name}">${ic(icon, 16)}</button>`
      $('psTitle').insertAdjacentHTML(
        'afterend',
        `<button id="psBack" class="subtle" aria-controls="psDirectory" aria-expanded="false">${ic('entry', 16)}目录</button>`,
      )
      body.innerHTML = `<div id="psDirectory">${search('搜索文件或声明', 'psLookup')}<div id="psPaths"></div></div>
        <div id="psReader"><div class="psToolbar">
          <strong id="psFilename"></strong>
          ${tool('psPathToggle', 'info', '原始路径')}${tool('psFind', 'search', '查找代码')}${tool('psCopy', 'copy', '复制文件')}
        </div>
        <code id="psPath" hidden></code>
        <div id="psFindBar" hidden>${search('查找代码', 'psNeedle')}<small id="psMatches" role="status"></small>
          ${tool('psEarlier', 'prev', '上一行')}${tool('psLater', 'next', '下一行')}${tool('psHide', 'close', '关闭查找')}</div>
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
              const rows = ordered.filter((f) => f.group === i && matches(tokens, f.keywords))
              return rows.length
                ? `<details class="psFold" ${q || !i || active.group === i ? 'open' : ''}>
            <summary>${name} · ${rows.length} ${ic('down', 14)}</summary>
            ${rows
              .map(
                (
                  f,
                ) => `<button data-path="${esc(f.path)}" title="${esc(f.path)}" aria-pressed="${f === active}">
              ${ic(f.group === 2 ? 'file' : 'lean', 15)}<span>${mathText(f.label, hl, true)}${matches(tokens, f.label) ? '' : `<small>${hl(excerpt(f.keywords, tokens, 36))}</small>`}</span></button>`,
              )
              .join('')}</details>`
                : ''
            })
            .join('') || blank('未找到文件', 'search')
      }
      $('psLookup').oninput = draw
      function directory(show) {
        body.classList.toggle('showIndex', show)
        $('psBack').setAttribute('aria-expanded', show)
        $('psBack').innerHTML = show ? ic('lean', 16) + '源码' : ic('entry', 16) + '目录'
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
          file.declarations.find((b) => [b.label, b.name, b.statement].join(' ').toLowerCase().includes(q))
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
        $('psMatches').textContent = `${at + 1} / ${hits.length} 行`
      }
      function locate() {
        hits[at]?.classList.remove('psMatch')
        const q = needle.value.toLowerCase()
        hits = markLines(panel, q)
        $('psEarlier').disabled = $('psLater').disabled = hits.length < 2
        $('psMatches').textContent = q ? '无匹配' : ''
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
        panel.innerHTML = pending('读取文件…')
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
      if (ps === 'audit') await auditPreset(selected, keyOf(name, psModule))
      if (ps === 'auditSystem') await audit(id)
      if (ps === 'updateSource') importPreset('', selected)
      if (ps === 'import') importPreset()
      if (ps === 'save') await save()
      if (ps === 'source') {
        const position = { query: $('psSourceQuery').value, top: $('psRuns').scrollTop }
        const t = ++revision
        popup('整理为 Lean 预设', pending('读取项目…'), '', 'save')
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
          error(new Error('此项目尚不可整理，请检查交付记录'))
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
          '恢复预设版本',
          `<p>${esc(selected.name)} · v${v} 将另存为新版。已使用此预设的项目保持原版本。</p>`,
          btn('close', '取消') + btn('confirmRestore', '恢复', '', 'primary'),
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
