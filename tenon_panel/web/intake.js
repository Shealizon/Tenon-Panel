import { t } from './i18n.js'
import { chatMarkdown } from './markdown.js'
import { hasMath } from './math.js'
// A project is created paused. Drafts never store copies of local attachments on disk.
import { runModes, concurrencyOptions } from './model.js'

const titleText = (s) =>
  s
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, 80)
    .replace(/[\uD800-\uDBFF]$/, '')
export function suggestTitle(text, filename = '', document = '') {
  const source = String(text || '')
    .trim()
    .replace(/^用户委托范围\s*[·：:]\s*/, '')
  const heading =
    source.match(/^#\s+(.+)$/m)?.[1]?.replace(/^(证明|目标|要求|委托|题目)$/, '') ||
    document.match(/^(?:#\s+|\\title\{)([^{}\r\n]+)/m)?.[1]
  const file = filename
    .split('/')
    .pop()
    .replace(/(?:\.pdf)?\.[^.]+$/i, '')
  const scope = source
    .split(/[。\n；]/)[0]
    .replace(/^(?:请|帮我|独立|尝试|仅|只|完成|证明|形式化|验证|交付|给出|以下|下列|:|：|\s)+/, '')
    .trim()
  const paper =
    source.match(/《([^》]+)》/)?.[1] || scope.match(/^([^，,]{3,40}?)\s*论文/)?.[1] || heading || file
  const claim = scope.match(/(?:定理|推论|命题|引理)\s*(?:[一二三四五六七八九十百零]+|\d+(?:\.\d+)*)/g)
  if (paper && claim?.length === 1 && !paper.includes(claim[0])) return titleText(paper + ' ' + claim[0])
  if (paper && (!scope || heading || /整篇|论文|全文|所有结论|本文件/.test(scope))) return titleText(paper)
  const conclusion = scope.split(/[，,]\s*(?:证明|验证|则|形式化)\s*/).at(-1)
  return titleText(conclusion || file)
}

const store = (key, v) => {
  try {
    if (v == null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(v))
    return true
  } catch {
    return false
  }
}
const read = (key, missing) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? missing
  } catch {
    return missing
  }
}
const ignore = /^(?:\.|node_modules$|__MACOSX$|build$|dist$|target$|out$)/i
const sizeLabel = (size) =>
  size < 1024
    ? size + ' B'
    : size < 1024 ** 2
      ? Math.ceil(size / 1024) + ' KiB'
      : (size / 1024 ** 2).toFixed(1) + ' MiB'
const pathName = (path) => path.split('/').filter(Boolean).pop() || path
const paths = {
  environment: ['env', t('Lean 环境', 'Lean environment'), t('基础 Lean', 'Basic Lean'), 'layers'],
}
const fee = 'max_api_cents'
const limitName = (key) => (key === 'max_tokens' ? 'unitLimit' : key)
const limits = {
  max_tokens: t('Token 上限', 'Token limit'),
  max_responses: t('响应上限', 'Response limit'),
  min_remaining_percent: t('订阅保留 %', 'Reserve %'),
  max_turns: t('请求上限', 'Request limit'),
  [fee]: t('API 费用上限（元）', 'API limit (CNY)'),
}

// Dragged directories arrive as several batches in WebKit and Chromium.
async function dropped(entries) {
  const out = []
  async function visit(entry) {
    if (ignore.test(entry.name)) return
    if (entry.isFile) {
      out.push({ file: await new Promise((ok, no) => entry.file(ok, no)), path: entry.fullPath.slice(1) })
      return
    }
    const reader = entry.createReader()
    for (;;) {
      const group = await new Promise((ok, no) => reader.readEntries(ok, no))
      if (!group.length) return
      for (const item of group) await visit(item)
    }
  }
  for (const entry of entries) await visit(entry)
  return out
}

export function installIntake(
  create,
  {
    $,
    ic,
    esc,
    toast,
    select,
    post,
    view,
    fileError,
    readFiles,
    formats,
    isPDF,
    parsePDF,
    sourceChoice,
    switchSource,
  },
) {
  const { maxAgentsLimit = 4 } = view()
  const ext = formats.join(t('、', ', '))
  const placement = (key, [id, label, , icon]) => `
    <button type="button" class="intakeLine" id="addEnv"
      aria-expanded="false" aria-controls="${id}Field">${ic(icon, 17)}${label}<b id="${id}Summary"></b>${ic('next', 15)}</button>
    <div id="${id}Field" class="pathField" hidden>
      <select hidden id="intakePreset" aria-label="${t('选择 Lean 预设', 'Select a Lean preset')}"></select>
      <div><input id="${id}Path" type="text" name="${key}" aria-label="${label}${t('路径', ' path')}" autocomplete="off" spellcheck="false"
        list="${id}Recent" placeholder="${t('Lake 工程目录', 'Lake project folder')}" aria-describedby="${id}Hint">
        <button type="button" id="${id}Pick">${ic('goal', 16)}${t('选择', 'Choose')}</button>
        <button type="button" id="${id}Clear">${t('移除', 'Remove')}</button></div>
      <datalist id="${id}Recent"></datalist>
      <small id="${id}Hint" role="status"></small>
    </div>`
  create.innerHTML = `<form id="intake">
    <div class="intakeHead"><h2 id="createHeading">${ic('goal', 20)}<span id="intakeTitle">${t('新建项目', 'New project')}</span></h2>
      <small id="draftLabel" role="status"></small>
      <button type="button" id="closeCreate" class="icon" aria-label="${t('关闭窗口', 'Close window')}">${ic('close')}</button></div>
    <div class="intakeBody"><fieldset>
      <input type="text" name="title" id="projectTitle" autocomplete="off" maxlength="80" placeholder="${t('项目名称（选填）', 'Project name (optional)')}" aria-label="${t('项目名称', 'Project name')}" title="${t('留空自动命名', 'Leave blank for an automatic name')}">
      <div class="writeBox">
        <textarea id="commissionText" name="problem" rows="6" maxlength="50000" aria-label="${t('委托内容', 'Task description')}" placeholder="${t('输入目标或拖入文件…', 'Enter a goal or drop files here…')}"></textarea>
        <div class="chatBody requestPreview" id="draftPreview" tabindex="0" hidden></div>
        <div class="composeTools">
          <input hidden type="file" multiple id="documents" accept="${formats.join(',')}">
          <input hidden type="file" multiple webkitdirectory id="documentsFolder">
          <button type="button" id="addDocument" title="${ext}">${ic('attach', 16)}${t('添加文件', 'Add files')}</button>
          <button type="button" id="addFolder">${ic('goal', 16)}${t('添加文件夹', 'Add folder')}</button>
          <button id="toggleDraft" type="button" aria-label="${t('预览公式', 'Preview math')}" title="${t('预览公式', 'Preview math')}" hidden>${ic('eye', 16)}</button>
          <small id="filesSize"></small>
        </div>
        <div id="attached"></div>
      </div>
      <div id="sourceInfo" hidden></div>
      <label id="reuseLine" hidden><input type="checkbox" id="useVerified">${t('将已核验工程用作 Lean 环境', 'Use the verified project as the Lean environment')}</label>
      <div class="intakePaths">${Object.entries(paths)
        .map(([k, a]) => placement(k, a))
        .join('')}</div>
      <div id="clIntake" hidden></div>
      <div id="proofMode" role="radiogroup" aria-label="${t('运行模式', 'Run mode')}">
        ${Object.entries(runModes)
          .map(
            ([key, m]) => `<label class="modeChoice ${key}" title="${m.summary}">
          <input type="radio" name="mode" value="${key}" aria-description="${m.summary}" ${key === 'economy' ? 'checked' : ''}>
          ${ic(key, 19)}<span>${m.label}</span>${ic('tick', 16)}</label>`,
          )
          .join('')}
      </div>
      <div class="intakeConfig">
        <button type="button" id="moreConfig" aria-controls="extraConfig" aria-expanded="false">${ic('settings', 16)}${t('运行设置', 'Run settings')}${ic('next', 14)}</button>
        <label title="${t('证明策略', 'Proof strategy')}">
          <select id="proofStrategy" name="strategy" aria-label="${t('证明策略', 'Proof strategy')}">
            <option value="auto">${t('自动选择', 'Automatic')}</option>
            <option value="solo">${t('整组直证', 'Direct proof')}</option>
            <option value="grouped">${t('关联分组', 'Grouped')}</option>
            <option value="hierarchical">${t('分层协作', 'Hierarchical')}</option>
          </select>${ic('down', 14)}
        </label>
        <label title="${t('同时运行的模型请求数', 'Number of simultaneous model requests')}">${t('模型并发', 'Model slots')}
          <select id="concurrency" name="max_agents" aria-label="${t('模型并发', 'Model slots')}">${concurrencyOptions(maxAgentsLimit)}</select>
        </label>
        ${
          maxAgentsLimit > 4
            ? `<label title="${t('同时运行的 Lean 检查数', 'Number of simultaneous Lean checks')}">${t('Lean 并发', 'Lean slots')}
          <select id="leanSlots" name="lean_slots" aria-label="${t('Lean 并发', 'Lean slots')}">${concurrencyOptions(maxAgentsLimit, true)}</select>
        </label>`
            : ''
        }
      </div>
      <div hidden id="extraConfig">
        <label class="intakeEvaluation">
          <span id="evaluationLabel">${t('完成后由 Doctor 评估', 'Doctor review on completion')}</span>
          <small id="evaluationHint">${t('本机日志分析，不消耗模型额度', 'Local log analysis uses no model credits')}</small>
          <input type="checkbox" role="switch" name="evaluate_on_completion" id="evaluateOnCompletion"
            aria-labelledby="evaluationLabel" aria-describedby="evaluationHint">
        </label>
        <div class="intakeGrid">${Object.entries(limits)
          .map(
            ([k, v]) => `<label>${v}
          <input name="${limitName(k)}" autocomplete="off" type="number" ${k === fee ? 'min="0.01" step="0.01"' : 'min="1"'} ${k === 'min_remaining_percent' ? 'max="100"' : ''}
            inputmode="${k === fee ? 'decimal' : 'numeric'}" ${k === 'max_turns' ? 'value="60" required' : `placeholder="${t('不限', 'No limit')}"`}></label>`,
          )
          .join('')}</div>
        <div id="intakeModels" class="intakeGrid"></div>
      </div>
    </fieldset></div>
    <div id="intakeDestinations" class="cnNotice" hidden></div>
    <div class="intakeFoot">
      <div id="intakeError" role="alert"></div>
      <button type="button" id="clearCreate">${t('清空', 'Clear')}</button>
      <button type="button" id="undoClear" hidden>${t('撤销清空', 'Undo clear')}</button>
      <button type="submit" id="createSubmit" class="primary">${t('创建项目', 'Create project')}</button>
    </div></form>`
  let modelsUI, catalog
  const form = $('intake'),
    title = $('projectTitle'),
    problem = $('commissionText'),
    error = $('intakeError')
  function previewDraft(on) {
    problem.hidden = on
    const label = on ? t('编辑原文', 'Edit source') : t('预览公式', 'Preview math')
    $('draftPreview').hidden = !on
    $('draftPreview').innerHTML = on ? chatMarkdown(new Map(), {}, esc)(problem.value) : ''
    $('toggleDraft').title = label
    $('toggleDraft').setAttribute('aria-label', label)
    $('toggleDraft').innerHTML = ic(on ? 'pencil' : 'eye', 16)
  }
  $('toggleDraft').onclick = () => {
    previewDraft(!problem.hidden)
    if (!problem.hidden) problem.focus()
  }
  const reuse = $('useVerified'),
    submit = $('createSubmit'),
    more = $('moreConfig')
  let files = [],
    session,
    preparing = false,
    manual = false,
    requestID = '',
    undoTimer
  const presetSelect = $('intakePreset')
  let preset = null,
    systems = [],
    system = '',
    autoSystem = false,
    envRevision = 0
  const systemLabel = (key) => (key === 'mathlib' ? 'Mathlib' : t('基础 Lean', 'Basic Lean'))
  const preferred = () =>
    /纯\s*Lean|仅(?:使用|用)?(?:基础|原生)\s*Lean|(?:不用|不要|禁止|禁用|避免|无需|无须|不需要|不使用|不依赖|不允许|不导入|不引入|不得|without|avoid|no|not)\s*(?:导入|使用|依赖|引入|use|import|using)?\s*Mathlib|Lean\s+(?:only|core)/i.test(
      problem.value,
    )
      ? 'basic'
      : 'mathlib'
  async function presets(draft) {
    const rev = ++envRevision
    preset = draft.preset || null
    autoSystem = !preset && !draft.environment && !draft.environment_missing && !draft.system_env
    system = autoSystem ? preferred() : draft.system_env || ''
    systems = []
    presetSelect.hidden = true
    if (!view().presets) {
      if (autoSystem) {
        system = ''
        autoSystem = false
      }
      return
    }
    try {
      const rows = await view().presets.list()
      if (rev !== envRevision) return
      systems = rows.systems || []
      if (!systems.length && autoSystem) {
        system = ''
        autoSystem = false
      }
      const options = rows.presets.map((p) => ({ id: p.id, name: p.name, version: p.version }))
      if (preset) {
        const row = options.find((o) => o.id === preset.id)
        preset = { ...preset, name: preset.name || row?.name || t('Lean 预设', 'Lean preset') }
        if (!row || row.version !== preset.version) options.unshift(preset)
      }
      presetSelect.replaceChildren(
        ...systems.map(
          (s) => new Option(systemLabel(s.id) + (s.default ? t(' 默认', ' Default') : ''), s.id),
        ),
        new Option(t('本机目录', 'Local folder'), ''),
        ...options.map((p) => new Option(p.name + ' v' + p.version, p.id + '@' + p.version)),
      )
      presetSelect.hidden = !options.length && !systems.length
      presetSelect.value = preset ? preset.id + '@' + preset.version : system
      if (!draft.environment && !draft.environment_missing) environment.status()
      update()
      presetSelect.onchange = () => {
        autoSystem = false
        system = systems.find((s) => s.id === presetSelect.value)?.id || ''
        preset = options.find((o) => o.id + '@' + o.version === presetSelect.value) || null
        environment.reset()
        toggle($('addEnv'), true)
        if (!preset && !system) $('envPath').focus()
        change()
      }
    } catch (err) {
      if (rev === envRevision) error.textContent = err.message
    }
  }
  const remember = () => ({
    ...(preset ? { preset } : system ? { system_env: system } : {}),
    title: title.value,
    ...($('clAssign') ? { collection: $('clAssign').value } : {}),
    problem: problem.value,
    mode: form.elements.mode.value,
    max_agents: Number($('concurrency').value),
    ...($('leanSlots') ? { lean_slots: Number($('leanSlots').value) } : {}),
    strategy: $('proofStrategy').value,
    evaluate_on_completion: $('evaluateOnCompletion').checked,
    environment: $('envPath').value.trim(),
    // New projects always use Tenon's managed directory. Keep a legacy custom
    // location only when editing an existing project, so saving it never moves
    // the project just because the control is no longer shown.
    ...(session?.location ? { location: session.location } : {}),
    useVerified: reuse.checked,
    budget: Object.fromEntries(
      Object.keys(limits)
        .filter((k) => k !== fee || catalog)
        .map((k) => {
          const v = form.elements[limitName(k)].value
          return [k, v && k === fee ? Math.round(Number(v) * 100) : v || null]
        }),
    ),
    models: Object.fromEntries(
      Array.from($('intakeModels').querySelectorAll('select'), (el) => [el.name, el.value || null]),
    ),
    ...(catalog?.active && {
      efforts: Object.fromEntries(
        [...$('intakeModels').querySelectorAll('select')]
          .filter((el) => el.detailValue || el.explicitLevel)
          .map((el) => [el.name, el.detailValue || null]),
      ),
    }),
  })
  function saveDraft() {
    if (session.onDraft) return
    const draft = { ...remember(), manual, files: files.map(({ name, path }) => ({ name, path })), requestID }
    if (!store(session.key, draft)) $('draftLabel').textContent = t('仅此页保留', 'Saved only in this tab')
  }
  function update() {
    if (catalog) {
      const note = $('intakeDestinations'),
        d = catalog.defaults
      const selected = $('intakeModels').querySelector('[name="default"]')?.value
      const routes = [...$('intakeModels').querySelectorAll('select')].map(
        (el) => el.value || selected || d.roles[el.name] || d.model,
      )
      note.textContent = modelsUI.destinations(catalog, routes)
      if (form.elements[fee].value && modelsUI.needsPrices(catalog, routes))
        note.textContent += t(
          '。请先设置 API 单价、上下文和最大输出。',
          '. Set API prices, context size and output limit first.',
        )
      note.hidden = !note.textContent
    }
    $('toggleDraft').hidden = !hasMath(problem.value)
    const hasContent = !!problem.value.trim() || files.some((f) => !!f.content)
    if (!manual && document.activeElement !== title)
      title.value = suggestTitle(problem.value, files[0]?.name, files[0]?.content?.slice(0, 4096))
    $('sourceInfo').textContent = [
      !problem.value.trim()
        ? t('默认范围 主要结果与必要引理', 'Default scope Main results and required lemmas')
        : '',
      files.some((f) => /\.lean$/i.test(f.name))
        ? t('Lean 附件仅作参考', 'Lean attachments are for reference only')
        : '',
    ]
      .filter(Boolean)
      .join(' ')
    $('sourceInfo').hidden = !files.length || !$('sourceInfo').textContent
    submit.disabled =
      preparing ||
      (!system && !preset && $('envPick').disabled) ||
      !hasContent ||
      files.some((f) => !f.content && !f.referenceOnly) ||
      (!reuse.checked &&
        !preset &&
        !system &&
        (systems.length || !$('envField').hidden) &&
        !$('envPath').value.trim())
    submit.textContent = preparing
      ? t('处理中…', 'Working…')
      : session?.edit || session?.onDraft
        ? t('保存修改', 'Save changes')
        : session?.start
          ? t('创建并运行', 'Create and run')
          : t('创建项目', 'Create project')
    form.querySelector('fieldset').disabled = preparing
    $('closeCreate').disabled = $('clearCreate').disabled = $('undoClear').disabled = preparing
    $('clearCreate').hidden =
      !!session?.edit || !$('undoClear').hidden || (!hasContent && !title.value && !$('envPath').value.trim())
  }
  function change() {
    if (autoSystem && system !== preferred()) {
      system = preferred()
      presetSelect.value = system
      environment.status()
    }
    requestID = ''
    error.textContent = ''
    $('draftLabel').textContent = session?.start
      ? t('启动将使用模型额度', 'Starting uses your model allowance')
      : ''
    update()
    saveDraft()
  }
  function toggle(button, open) {
    button.setAttribute('aria-expanded', open)
    $(button.getAttribute('aria-controls')).hidden = !open
  }
  more.onclick = () => toggle(more, $('extraConfig').hidden)
  form.addEventListener('invalid', () => toggle(more, true), true)
  title.oninput = () => {
    manual = !!title.value.trim()
  }
  title.onblur = () => {
    if (!manual) update()
  }
  form.oninput = (e) => {
    if (e.target.type !== 'file' && e.target !== presetSelect) change()
  }

  // Collapsing a field never changes the chosen directory.
  function directory(kind) {
    const [id, label, empty] = paths[kind]
    const button = $(kind === 'environment' ? 'addEnv' : 'addLocation'),
      field = $(id + 'Field')
    const input = $(id + 'Path'),
      hint = $(id + 'Hint'),
      summary = $(id + 'Summary'),
      picker = $(id + 'Pick')
    const key = 'tenon.recent.' + kind,
      isEnv = kind === 'environment'
    const note = isEnv
      ? t('仅选择可信工程，将使用独立副本。', 'Choose a trusted project. Tenon uses a separate copy.')
      : t('自动新建项目文件夹', 'Creates a new project folder')
    let timer,
      valid = '',
      required = false
    function status(info = null, message = '') {
      const value = input.value.trim()
      const fixed = isEnv ? reuse.checked : !!session?.edit
      button.disabled = fixed
      if (fixed) toggle(button, false)
      summary.textContent =
        isEnv && reuse.checked
          ? t('已核验工程', 'Verified project')
          : message
            ? t('请检查目录', 'Check the folder')
            : !value
              ? empty
              : [info?.name || pathName(value), info?.version, info?.mathlib ? 'Mathlib' : '']
                  .filter(Boolean)
                  .join(' ')
      if (isEnv) {
        if (!fixed && preset) summary.textContent = preset.name + ' v' + preset.version
        if (!fixed && system) summary.textContent = systemLabel(system)
        if (!fixed && !system && !preset && systems.length && !value && !message)
          summary.textContent = t('本机目录', 'Local folder')
        input.disabled =
          picker.disabled =
          input.hidden =
          picker.hidden =
          input.parentElement.hidden =
            !!(preset || system)
      }
      summary.title = value
      hint.textContent =
        message ||
        [
          info?.dependencies?.length
            ? t('依赖 ', 'Dependencies ') + info.dependencies.join(t('、', ', '))
            : '',
          ...(info?.warnings || []),
        ]
          .filter(Boolean)
          .join(' ') ||
        note
      if (isEnv && preset) hint.textContent = ''
      if (isEnv && system) {
        const row = systems.find((s) => s.id === system)
        hint.textContent = row
          ? [
              'Lean ' + row.version,
              ...(row.ready ? [] : [t('首次使用需下载依赖', 'First use requires downloading dependencies')]),
            ].join(' ')
          : ''
      }
      hint.toggleAttribute('data-error', !!message)
      $(id + 'Clear').textContent =
        value || required || (isEnv && preset) ? t('移除', 'Remove') : t('取消', 'Cancel')
    }
    function reset(value = '', missing = false) {
      clearTimeout(timer)
      required = missing
      valid = ''
      input.value = value
      toggle(button, required)
      status(
        null,
        missing
          ? t('原环境不可用，请重新选择或移除。', 'Environment unavailable. Select another one or remove it.')
          : '',
      )
      $(id + 'Recent').replaceChildren(...read(key, []).map((p) => new Option(p, p)))
      if (value && !button.disabled) check()
    }
    async function check() {
      clearTimeout(timer)
      const value = input.value.trim(),
        current = session
      if (
        (isEnv && (preset || system)) ||
        button.disabled ||
        (!value && !required && (!isEnv || !systems.length))
      )
        return true
      try {
        if (!value)
          throw new Error(
            t('请选择', 'Select ') + label + t('，或移除当前选择。', ' or remove your current choice.'),
          )
        const info = await post('/api/projects/inspect', { kind, path: value })
        if (current !== session || value !== input.value.trim() || button.disabled) return false
        valid = value
        required = false
        status(info)
        return true
      } catch (err) {
        if (current !== session || value !== input.value.trim() || button.disabled) return false
        status(null, err.message)
        toggle(button, true)
        return false
      }
    }
    function changed() {
      clearTimeout(timer)
      status()
      timer = setTimeout(check, 420)
    }
    input.oninput = changed
    picker.onclick = async () => {
      picker.disabled = true
      update()
      try {
        const original = session
        const { path } = await post('/api/projects/pick', { kind })
        if (path && create.open && original === session) {
          input.value = path
          change()
          await check()
        }
      } catch (err) {
        error.textContent = err.message
      } finally {
        picker.disabled = false
        update()
      }
    }
    button.onclick = async (e) => {
      if (field.hidden) {
        toggle(button, true)
        update()
        // Pointer users can close the same row without chasing it. Keep the
        // keyboard path into the newly revealed field, even on a short screen.
        if (!input.hidden) input.focus({ preventScroll: e.detail > 0 })
        return
      }
      if (!input.value.trim() && valid) {
        input.value = valid
        change()
      }
      if (await check()) toggle(button, false)
      update()
    }
    $(id + 'Clear').onclick = () => {
      if (isEnv) {
        preset = null
        autoSystem = !!systems.length
        system = autoSystem ? preferred() : ''
        presetSelect.value = system
      }
      reset()
      change()
      button.focus()
    }
    return {
      reset,
      status,
      async validate() {
        if (await check()) return true
        error.textContent = hint.textContent
        return false
      },
      remember() {
        if (valid && !button.disabled)
          store(key, [valid, ...read(key, []).filter((v) => v !== valid)].slice(0, 5))
      },
    }
  }
  const environment = directory('environment')
  reuse.onchange = () => {
    environment.status()
    change()
  }

  // Display names stay relative to the source folder. Uploaded names are flat,
  // unique and visible before submission, including any disambiguation.
  function listFiles() {
    const main = files.findIndex((f) => f.content),
      many = files.length > 1
    const action = (k, index, name, icon) =>
      `<button type="button" data-${k}="${index}" title="${name}" aria-label="${name}">${ic(icon, 14)}</button>`
    $('attached').innerHTML = files
      .map(
        (f, i) => `<div class="intakeFile" ${f.content ? '' : 'data-missing'}>
      <button type="button" data-preview="${i}" ${f.content ? '' : 'disabled'} title="${esc(f.path || f.name)}">
        ${ic('file', 15)}<b>${esc(f.original && !f.pdf ? f.original : f.name)}</b></button>
      ${f.pages && !f.pdf ? `<small>${f.pages} ${t('页', f.pages === 1 ? 'page' : 'pages')}</small>` : ''}${sourceChoice(f, i, esc)}
      ${f.referenceOnly ? `<small>${t('无文字层 仅存原件', 'No text layer Original only')}</small>` : !f.content ? `<small>${t('请重新添加', 'Add this file again')}</small>` : many && i === main ? `<small>${t('主文档', 'Main document')}</small>` : ''}
      ${many && i > 0 && !f.referenceOnly ? action('main', i, t('设为主文档', 'Set as main'), 'target') + action('up', i, t('上移', 'Move up'), 'prev') : ''}
      ${i < files.length - 1 ? action('down', i, t('下移', 'Move down'), 'next') : ''}
      ${action('remove', i, t('移除 ', 'Remove ') + esc(f.name), 'close')}</div>`,
      )
      .join('')
    $('filesSize').textContent = files.length
      ? files.length + ' / 8 ' + sizeLabel(files.reduce((sum, f) => sum + (f.size || 0), 0))
      : ''
  }
  $('attached').onclick = async (e) => {
    const button = e.target.closest('button')
    if (!button) return
    const [action] = Object.keys(button.dataset),
      index = Number(button.dataset[action])
    if (action === 'sourceFile') {
      preparing = true
      update()
      $('draftLabel').textContent = t('读取 TeX…', 'Reading TeX…')
      try {
        const next = await switchSource(files[index])
        const problem = fileError([...files.filter((f, i) => i !== index && f.content), next])
        if (problem) throw new Error(problem)
        files[index] = next
        listFiles()
        change()
      } catch (e) {
        error.textContent = e.message
      } finally {
        preparing = false
        update()
        $('draftLabel').textContent = session?.start
          ? t('启动将使用模型额度', 'Starting uses your model allowance')
          : ''
      }
      return
    }
    if (action === 'preview') {
      const file = files[index],
        el = button.parentElement
      if (el.nextElementSibling?.matches('pre')) {
        el.nextElementSibling.remove()
        button.setAttribute('aria-expanded', false)
        return
      }
      const pre = document.createElement('pre')
      pre.textContent =
        (file.path && file.path !== file.name ? file.path + '\n\n' : '') +
        file.content.slice(0, 6000) +
        (file.content.length > 6000 ? '\n…' : '')
      el.after(pre)
      button.setAttribute('aria-expanded', true)
      return
    }
    const [file] = files.splice(index, 1)
    const next = action === 'main' ? 0 : action === 'up' ? index - 1 : index + 1
    if (action !== 'remove') files.splice(next, 0, file)
    listFiles()
    change()
    ;($('attached').querySelector(`[data-${action}="${next}"]`) || $('addDocument')).focus({
      preventScroll: true,
    })
  }
  async function addFiles(batch) {
    if (preparing) return
    preparing = true
    update()
    const invalid = []
    const retry = requestID
    let added = false
    for (const { file, path } of batch) {
      const existing = files.findIndex((f) => !f.content && (f.path === path || f.name === file.name))
      const duplicate = path !== file.name && batch.some((b) => b.file !== file && b.file.name === file.name)
      const name =
        existing >= 0 && !isPDF(file)
          ? files[existing].name
          : duplicate
            ? path.replaceAll('/', ' — ')
            : file.name
      const reason = fileError([
        ...files.filter((f, i) => i !== existing && f.content),
        { name, size: file.size },
      ])
      if (existing < 0 && files.length >= 8) {
        invalid.push(file.name + t(' 最多添加 8 个文件。', ' Add up to 8 files.'))
        continue
      }
      if (reason) {
        invalid.push(file.name + ' ' + reason)
        continue
      }
      try {
        if (isPDF(file)) $('draftLabel').textContent = t('提取 PDF 文本…', 'Extracting PDF text…')
        const item = isPDF(file)
          ? { ...(await parsePDF(file, name, !session.onDraft)), path }
          : { name, path, content: (await readFiles([file]))[0].content, size: file.size }
        item.referenceOnly = !!(isPDF(file) && item.origin && !item.content && !session.onDraft)
        const issue = fileError([
          ...files.filter((f, i) => i !== existing && f.content),
          item.referenceOnly ? { ...item, size: 1 } : item,
        ])
        if (issue) throw new Error(issue)
        if ((!item.referenceOnly && !item.content.trim()) || item.content.includes('\x00'))
          throw new Error(
            t('文件内容为空或含无效字符。', 'The file is empty or contains invalid characters.'),
          )
        if (
          item.name.startsWith('.') ||
          /[\\:\x00-\x1f]/.test(item.name) ||
          new TextEncoder().encode(item.name).length > 255
        )
          throw new Error(
            t('请缩短文件名，去掉特殊字符。', 'Shorten the filename and remove special characters.'),
          )
        if (existing >= 0) files[existing] = item
        else {
          files.push(item)
          added = true
        }
      } catch (err) {
        invalid.push(file.name + ' ' + err.message)
      }
    }
    preparing = false
    listFiles()
    change()
    if (retry && !added) {
      requestID = retry
      saveDraft()
    }
    error.textContent = invalid.join('\n')
  }
  const entries = (items) =>
    Array.from(items, (file) => ({ file, path: file.webkitRelativePath || file.name }))
  const folderDialog = document.createElement('dialog')
  folderDialog.id = 'intakeFolder'
  folderDialog.setAttribute('aria-labelledby', 'folderHeading')
  document.body.append(folderDialog)
  function chooseFiles(items) {
    const candidates = items.filter(
      ({ file, path }) =>
        formats.some((ext) => file.name.toLowerCase().endsWith(ext)) &&
        !path.split('/').some((part) => ignore.test(part)),
    )
    if (!candidates.length) {
      error.textContent = t('文件夹中未找到 ', 'No ') + ext + t(' 文件。', ' files found in the folder.')
      return
    }
    const free = 8 - files.filter((f) => f.content).length
    folderDialog.innerHTML = `<div class="intakeHead"><h2 id="folderHeading">${t('选择参考文件', 'Choose reference files')}</h2>
      <button type="button" class="icon" aria-label="${t('关闭', 'Close')}">${ic('close')}</button></div>
      <div class="folderFiles">${candidates
        .map(
          ({ file, path }, i) => `<label><input type="checkbox" value="${i}" ${i < free ? 'checked' : ''}>
        <span>${esc(path)}</span><small>${sizeLabel(file.size)}</small></label>`,
        )
        .join('')}</div>
      <div class="intakeFoot"><small role="status"></small><button type="button" class="primary">${t('添加所选', 'Add selected')}</button></div>`
    const confirm = folderDialog.querySelector('.primary'),
      info = folderDialog.querySelector('.intakeFoot small')
    const selected = () => Array.from(folderDialog.querySelectorAll(':checked'), (el) => candidates[el.value])
    folderDialog.onchange = () => {
      const n = selected().length
      info.textContent = t('已选 ', 'Selected ') + n + ' / ' + free
      confirm.disabled = !n || n > free
    }
    folderDialog.querySelector('.icon').onclick = () => folderDialog.close()
    confirm.onclick = () => {
      const batch = selected()
      folderDialog.close()
      addFiles(batch)
    }
    folderDialog.onchange()
    folderDialog.showModal()
  }
  $('addDocument').onclick = () => $('documents').click()
  $('addFolder').onclick = () => $('documentsFolder').click()
  $('documents').onchange = (e) => {
    addFiles(entries(e.target.files))
    e.target.value = ''
  }
  $('documentsFolder').onchange = (e) => {
    chooseFiles(entries(e.target.files))
    e.target.value = ''
  }
  create.ondragover = (e) => {
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    create.classList.add('dropping')
  }
  create.ondragleave = (e) => {
    if (!create.contains(e.relatedTarget)) create.classList.remove('dropping')
  }
  create.ondrop = async (e) => {
    e.preventDefault()
    create.classList.remove('dropping')
    if (preparing || !e.dataTransfer.types.includes('Files')) return
    const roots = Array.from(e.dataTransfer.items, (item) => item.webkitGetAsEntry?.()).filter(Boolean)
    if (!roots.some((entry) => entry.isDirectory)) return addFiles(entries(e.dataTransfer.files))
    preparing = true
    update()
    try {
      chooseFiles(await dropped(roots))
    } catch {
      error.textContent = t(
        '读取文件夹失败，请用“添加文件夹”重试。',
        'Could not read this folder. Try Add folder.',
      )
    } finally {
      preparing = false
      update()
    }
  }

  function load(draft = {}, documents = []) {
    form.reset()
    title.value = draft.title || ''
    manual = draft.manual ?? !!draft.title
    problem.value = draft.problem || ''
    view().collections?.intake(draft, session.edit)
    previewDraft(false)
    files = (draft.files || []).map((file) => {
      const full = file.content ? file : documents.find((f) => f.name === file.name) || file
      return { ...full, size: full.content ? new Blob([full.content]).size : 0 }
    })
    $('reuseLine').hidden = !session.canReuse
    reuse.checked = !!(session.canReuse && (draft.useVerified ?? session.editReuse))
    const prefs = view().prefs || {}
    form.elements.mode.value = Object.hasOwn(runModes, draft.mode) ? draft.mode : prefs.mode || 'economy'
    $('proofStrategy').value = draft.strategy || 'auto'
    $('concurrency').value = Math.min(maxAgentsLimit, draft.max_agents || prefs.max_agents || 4)
    if ($('leanSlots')) $('leanSlots').value = draft.lean_slots ?? prefs.lean_slots ?? 0
    $('evaluateOnCompletion').checked = draft.evaluate_on_completion === true
    for (const key of Object.keys(limits)) {
      const v = draft.budget?.[key] ?? (key === 'max_turns' ? prefs.max_turns || 60 : '')
      form.elements[limitName(key)].value = key === fee && v ? v / 100 : v
    }
    const api = catalog?.active ? catalog.active !== 'codex' : !!catalog?.connections?.length
    form.elements[fee].closest('label').hidden = !api && !draft.budget?.[fee]
    form.elements.min_remaining_percent.closest('label').hidden = catalog?.subscription === false
    const choices = catalog?.choices || view().run?.models?.choices || view().choices || []
    const group = $('intakeModels')
    const keys = [
      ...(catalog?.active ? ['default'] : []),
      'owner',
      'manager',
      'prover',
      'doctor',
      ...(catalog?.active || catalog?.connections.length || draft.models?.curator ? ['curator'] : []),
    ]
    group.innerHTML =
      !choices.length && !Object.values(draft.models || {}).some(Boolean)
        ? ''
        : (catalog?.active ? modelsUI.packButtons : '') +
          keys
            .map((k) => {
              if (catalog) {
                const label = modelsUI.projectRoles[k][1]
                return `<label>${label}<select aria-label="${label} ${t('模型', 'model')}" name="${k}"></select></label>`
              }
              const current = draft.models?.[k]
              const values = new Set([...choices, ...(current ? [current] : [])])
              return `<label>${k[0].toUpperCase() + k.slice(1)}<select name="${k}">
          <option value="">${t('默认模型', 'Default model')}</option>${[...values].map((name) => `<option${current === name ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select></label>`
            })
            .join('')
    if (catalog) {
      const inputs = [...group.querySelectorAll('select')],
        d = catalog.defaults
      const project = inputs.find((el) => el.name === 'default')
      const fill = (template) => {
        for (const input of inputs) {
          const k = input.name
          const model = k === 'default' ? template.model : template.roles[k]
          const level = template.efforts[k]
          input.explicitLevel = session.edit || Object.hasOwn(template.efforts, k) || !!d.efforts?.[k]
          modelsUI.modelChoices(
            input,
            catalog,
            k === 'default' ? false : project?.value || d.roles[k] || d.model,
            model,
            level,
            project ? project.detailValue || null : undefined,
          )
        }
      }
      const model = draft.models?.default || draft.model || d.model
      const roles = { ...(project ? d.roles : {}), ...draft.models }
      const efforts = { ...draft.efforts }
      for (const [k, level] of Object.entries(d.efforts || {}))
        if (!draft.model && !Object.hasOwn(efforts, k) && (roles[k] || model) === (d.roles[k] || d.model))
          efforts[k] = level
      fill({ model, roles, efforts })
      let previous = model
      group.oninput = ({ target }) => {
        target.explicitLevel = true
        if (target !== project) return
        for (const input of inputs) {
          if (input === project) continue
          const reset = !input.value && previous !== project.value
          if (reset) input.explicitLevel = true
          modelsUI.modelChoices(
            input,
            catalog,
            project.value,
            input.value,
            reset ? null : input.detailValue,
            project.detailValue || null,
          )
        }
        previous = project.value
      }
      group.onclick = (e) => {
        const kind = e.target.closest('[data-pack]')?.dataset.pack
        if (!kind || !project) return
        fill(modelsUI.modelPack(kind, d, project.value, project.detailValue))
        previous = project.value
        change()
      }
    }
    toggle(more, false)
    presets(draft)
    environment.reset(
      preset || system ? '' : draft.environment || '',
      !!draft.environment_missing && !preset && !system,
    )
    // Location is intentionally not user-editable. Existing projects retain
    // their legacy location through the session when an edit is saved. New
    // projects and copies always use Tenon's managed directory.
    if (session) session.location = session.edit ? draft.location || session.location || '' : ''
    requestID = draft.requestID || ''
    listFiles()
    update()
    error.textContent = ''
  }
  function cancelUndo() {
    clearTimeout(undoTimer)
    $('undoClear').hidden = true
    $('undoClear').onclick = null
  }
  $('clearCreate').onclick = () => {
    const previous = { ...remember(), files, manual }
    load()
    if (!session.onDraft) store(session.key, null)
    $('undoClear').hidden = false
    $('undoClear').onclick = () => {
      cancelUndo()
      load(previous)
      saveDraft()
    }
    undoTimer = setTimeout(() => {
      cancelUndo()
      update()
    }, 8000)
    $('draftLabel').textContent = ''
    problem.focus()
  }
  $('closeCreate').onclick = () => create.close()
  create.oncancel = (e) => {
    if (preparing) e.preventDefault()
  }
  form.onsubmit = async (e) => {
    e.preventDefault()
    if (preparing || submit.disabled) return
    preparing = true
    update()
    error.textContent = ''
    let focus = null
    try {
      if (!(await environment.validate())) {
        focus = $('envPath')
        return
      }
      requestID ||= crypto.randomUUID().replaceAll('-', '')
      saveDraft()
      const { useVerified, ...data } = remember()
      if (preset) data.preset = { id: preset.id, version: preset.version }
      data.title = data.title.trim()
      data.problem = data.problem.trim()
      const scans = files.filter((f) => f.referenceOnly)
      if (scans.length) data.reference_files = scans.map(({ name, origin }) => ({ name, origin }))
      data.files = files
        .filter((f) => !f.referenceOnly)
        .map(({ name, content, origin }) => ({ name, content, ...(origin && { origin }) }))
      data.request_id = requestID
      for (const name in data.budget) data.budget[name] = data.budget[name] ? Number(data.budget[name]) : null
      if (session.edit) data.edit = session.edit
      if (useVerified) {
        data.reuse = session.copy || session.editReuse
        data.environment = ''
        delete data.system_env
        delete data.preset
      }
      // Preserve explicit clears of a system role, including a preset applied in the editor.
      if (catalog && !session.edit) {
        const d = catalog.defaults
        if (data.models.default === d.model) delete data.models.default
        for (const k in data.models)
          if (k !== 'default' && (data.models[k] || null) === (d.roles[k] || null)) delete data.models[k]
      }
      if (session.onDraft) {
        await session.onDraft(data)
        create.close()
        cancelUndo()
        form.reset()
        $('attached').replaceChildren()
        session = null
        files = []
        return
      }
      if (catalog) data.connection_version = catalog.version
      if (data.system_env === 'mathlib') {
        if (!(await view().presets.ensureSystem('mathlib'))) return
        $('draftLabel').textContent = t('准备环境中', 'Preparing environment')
      }
      const { edit: editing, start, thread } = session
      if (start) data.start = true
      if (thread) data.thread = thread
      const { id } = await post('/api/projects', data)
      if (!id)
        throw new Error(t('未取得项目编号，请检查项目列表。', 'Missing project ID. Check the project list.'))
      environment.remember()
      store(session.key, null)
      create.close()
      cancelUndo()
      form.reset()
      $('attached').replaceChildren()
      session = null
      files = []
      if (thread) view().pilot?.bound(thread, id)
      await select(id, thread ? 'owner' : '')
      if (start) return
      toast(editing ? t('委托已更新', 'Task updated') : t('项目已创建', 'Project created'))
    } catch (err) {
      error.textContent = err.message
      $('draftLabel').textContent = ''
    } finally {
      preparing = false
      update()
      focus?.focus()
    }
  }
  return async function newProject({ copy, edit, initial, thread, start, onDraft } = {}) {
    if (!view().connected || preparing || create.open) return
    const key =
      'tenon.intake.' +
      (initial ? 'from.' + (thread || 'preset') : edit ? 'edit.' + edit : copy ? 'copy.' + copy : 'new')
    $('intakeTitle').textContent = edit || onDraft ? t('编辑委托', 'Edit task') : t('新建项目', 'New project')
    $('draftLabel').textContent = ''
    cancelUndo()
    if (initial || session?.key !== key || view().connections) {
      preparing = true
      try {
        await view().collections?.load()
        const template = edit || copy ? await post('/api/projects/template', { id: edit || copy }) : {}
        if (view().connections) {
          modelsUI = await import('./models.js')
          catalog = modelsUI.catalogOf(await post('/api/connections', { action: 'list' }))
          if (edit) {
            if (catalog.active && !catalog.choices.includes(template.model))
              throw Error(
                t(
                  '请先在项目设置中确认当前模型连接。',
                  'Confirm the current model connection in Project settings first.',
                ),
              )
          } else if (copy && template.model && !catalog.choices.includes(template.model)) {
            template.models = {}
            template.efforts = {}
            delete template.model
            template.useCurrentModels = true
          }
        }
        if (edit && template.editable === false)
          throw new Error(
            t(
              '项目已启动，可通过“以此新建”修改委托。',
              'The project has started. Use “New from this” to revise the task.',
            ),
          )
        const source = initial?.reuse || (edit && template.reuse)
        const saved =
          initial || (session?.key === key ? { ...remember(), manual, files, requestID } : read(key, null))
        session = {
          edit,
          copy,
          key,
          start,
          thread,
          onDraft,
          editReuse: source,
          canReuse: copy ? template.can_reuse : source,
        }
        const missing = (template.missing || []).map((name) => ({ name }))
        load(saved || { ...template, files: [...(template.files || []), ...missing] }, template.files)
        if (start) $('draftLabel').textContent = t('启动将使用模型额度', 'Starting uses your model allowance')
        else if (saved && !initial)
          $('draftLabel').textContent = files.some((f) => !f.content)
            ? t('草稿已恢复 请补充附件', 'Draft restored Reattach files')
            : t('草稿已恢复', 'Draft restored')
        else if (copy)
          $('draftLabel').textContent = template.useCurrentModels
            ? t('原连接不可用 已载入系统模型', 'Original connection unavailable System models loaded')
            : t('独立副本', 'Independent copy')
      } catch (err) {
        toast(err.message)
        return
      } finally {
        preparing = false
      }
    }
    update()
    create.showModal()
    form.querySelector('.intakeBody').scrollTop = 0
    if (matchMedia('(pointer:fine)').matches) problem.focus({ preventScroll: true })
  }
}
