import { metaLine, t } from './i18n.js'
import { chatMarkdown } from './markdown.js'
import { hasMath } from './math.js'
import { mathlibPanel, progressNotice, renderMathlib, setupLabels } from './mathlib.js'
// A project is created paused. Drafts never store copies of local attachments on disk.
import { runModes, concurrencyOptions, pathName } from './model.js'
import { mergeDraft, sameDraft, taskChanges, withDraftLock } from './intake_draft.js'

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
  const file = pathName(filename).replace(/(?:\.pdf)?\.[^.]+$/i, '')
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

const store = (key, v, tab = false) => {
  try {
    const storage = tab ? sessionStorage : localStorage
    if (v == null) storage.removeItem(key)
    else storage.setItem(key, JSON.stringify(v))
    return true
  } catch {
    return false
  }
}
const read = (key, missing, tab = false) => {
  try {
    return JSON.parse((tab ? sessionStorage : localStorage).getItem(key)) ?? missing
  } catch {
    return missing
  }
}
const ignore = /^(?:\.|node_modules$|__MACOSX$|build$|dist$|target$|out$)/i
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
    poll,
    select,
    post,
    view,
    projectName,
    fileError,
    fileLimit,
    sizeLabel,
    pdfAttachmentName,
    attachmentDigest,
    attachmentMenu,
    actionMenu,
    creationArrow,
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
      aria-expanded="false" aria-controls="${id}Field" aria-label="${label}" aria-describedby="${id}Summary">${ic(icon, 17)}<span>${label}</span><b id="${id}Summary"></b>${ic('next', 15)}</button>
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
          <small id="filesSize" role="status"></small>
        </div>
        <label id="reviewLine" hidden title="${t('仅复用已校对的信息，不含私有备注。取消勾选时仅添加原件。', 'Reviewed fields only, without private notes. Uncheck to attach just the files.')}"><input type="checkbox" checked id="useReview">${t('保留题录、摘要和所选文献间的匹配', 'Keep citations, summaries and matches between selected papers')}</label>
        <div id="attached"></div>
      </div>
      <div id="sourceInfo" hidden></div>
      <label id="reuseLine" hidden><input type="checkbox" id="useVerified">${t('将已核验工程用作 Lean 环境', 'Use the verified project as the Lean environment')}</label>
      <div class="intakePaths">${Object.entries(paths)
        .map(([k, a]) => placement(k, a))
        .join('')}<div id="clIntake" hidden></div></div>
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
    <div id="draftConflict" class="intakeFoot" hidden>
      <span role="alert" id="draftConflictText"></span>
      <button type="button" id="compareDraft" aria-controls="draftChanges" aria-expanded="false">${t('查看差异', 'Compare')}</button>
      <button type="button" id="keepDraft">${t('保留本页', 'Keep mine')}</button>
      <button type="button" id="takeDraft"></button>
      <div id="draftChanges" tabindex="0" hidden></div>
    </div>
    <div class="intakeFoot">
      <div id="intakeError" role="alert"></div>
      <button type="button" id="clearCreate">${t('清空', 'Clear')}</button>
      <button type="button" id="undoClear" hidden>${t('撤销清空', 'Undo clear')}</button>
      <div class="createPair"><button type="submit" id="createSubmit" class="primary">${t('创建并进入项目', 'Create and open project')}</button>${creationArrow(ic)}</div>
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
    arrow = submit.nextElementSibling,
    more = $('moreConfig')
  let files = [],
    session,
    preparing = false,
    submitting = false,
    pendingRetry,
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
    useReview: $('useReview').checked,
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
  const snapshot = () => ({ ...remember(), manual, files: files.map(fileSlot), requestID })
  // A reload can cancel a queued Web Lock before the last keystroke or undo
  // reaches localStorage. Resume through the same merge checks in this tab.
  function stashDraft() {
    if (!session || session.onDraft || submitting) return
    const { key, stored, base, clearing, reading } = session
    if (session.pending || session.conflict)
      store(key, { stored, base, clearing, draft: snapshot(), reading }, true)
    else if (reading) store(key, { reading }, true)
  }
  window.addEventListener('pagehide', stashDraft)
  function compareTask(box, mine, other) {
    const names = [t('本页', 'This tab'), t('另一标签页', 'Other tab')]
    const texts = [mine, other]
    const row = (parent, i, ...content) => {
      const line = document.createElement('div')
      const label = document.createElement('span')
      const value = document.createElement('div')
      label.textContent = names[i]
      value.append(...content)
      line.className = 'draftDifference'
      line.append(label, value)
      parent.append(line)
    }
    const pairs = taskChanges(mine, other)
    for (const pair of pairs) {
      pair.forEach(([before, delta, after], i) => {
        const mark = document.createElement('mark')
        mark.textContent =
          delta
            .replaceAll('\n', '↵')
            .replaceAll('\t', '⇥')
            .replace(/^ +$/, (s) => '·'.repeat(s)) || '∅'
        row(box, i, before.replaceAll('\n', '↵'), mark, after.replaceAll('\n', '↵'))
      })
    }
    if (pairs.length && texts.some((text, i) => text !== pairs[0][i].join(''))) {
      const full = document.createElement('details')
      const summary = document.createElement('summary')
      summary.textContent = t('查看全文', 'Full text')
      full.append(summary)
      texts.forEach((text, i) => row(full, i, text || t('未设置', 'Unset')))
      box.append(full)
    }
  }
  $('compareDraft').onclick = () => {
    const other = session.conflict?.latest
    if (!other) return
    const box = $('draftChanges')
    toggle($('compareDraft'), box.hidden)
    box.replaceChildren()
    if (box.hidden) return
    // Put both versions together before the remaining field summaries.
    const ours = snapshot()
    if (other.problem !== ours.problem && other.problem !== session.base.problem)
      compareTask(box, ours.problem, other.problem || '')
    const labels = {
      title: t('项目名称', 'Name'),
      files: t('附件', 'Files'),
      max_agents: t('模型并发', 'Model slots'),
      lean_slots: t('Lean 并发', 'Lean slots'),
      environment: t('Lean 环境', 'Lean environment'),
      system_env: t('Lean 环境', 'Lean environment'),
      preset: t('预设', 'Preset'),
      mode: t('模式', 'Mode'),
      strategy: t('策略', 'Strategy'),
      budget: t('预算', 'Budget'),
      models: t('模型', 'Models'),
      efforts: t('思考强度', 'Reasoning'),
      collection: t('项目集', 'Collection'),
      evaluate_on_completion: t('完成后评估', 'Review'),
      useVerified: t('复用工程', 'Reuse'),
      useReview: t('复用资料', 'Reuse references'),
    }
    const lines = [t('另一标签页', 'Other tab')]
    for (const [key, label] of Object.entries(labels)) {
      const value = other[key]
      if (sameDraft(value, ours[key]) || sameDraft(value, session.base[key])) continue
      const text =
        key === 'files'
          ? (value || [])
              .map((f) => f.name + (f.pages ? ' (' + f.pages + t(' 页', ' pp.') + ')' : ''))
              .join(t('、', ', '))
          : key === 'collection'
            ? [...($('clAssign')?.options || [])].find((o) => o.value === value)?.textContent
            : typeof value === 'boolean'
              ? value
                ? t('开启', 'On')
                : t('关闭', 'Off')
              : value && typeof value === 'object'
                ? value.name ||
                  Object.entries(value)
                    .filter(([, v]) => v != null)
                    .map(([k, v]) => k + ' ' + v)
                    .join('\n  ')
                : value
      lines.push(label + '　' + (text || t('未设置', 'Unset')))
    }
    if (lines.length > 1) box.append(lines.join('\n'))
    box.scrollTop = 0
  }
  function conflict(latest) {
    session.conflict = { latest }
    $('draftChanges').hidden = true
    $('draftChanges').textContent = ''
    $('compareDraft').hidden = !latest
    $('compareDraft').setAttribute('aria-expanded', 'false')
    $('draftConflictText').textContent = latest
      ? t('草稿有冲突', 'Draft conflict')
      : t('另一标签页已移除草稿', 'Draft removed in another tab')
    $('takeDraft').textContent = latest ? t('采用新版', 'Use newer') : t('清空本页', 'Clear here')
    update()
    return false
  }
  $('keepDraft').onclick = () => saveDraft('mine')
  $('takeDraft').onclick = () => saveDraft('latest')
  function saveDraft(action = 'save') {
    const current = session
    if (current.onDraft) return true
    const choice = ['mine', 'latest'].includes(action) ? action : ''
    if (current.conflict && !choice) {
      toggle($('compareDraft'), false)
      return false
    }
    const pending = withDraftLock(current.key, () => {
      if (current !== session || (current.clearing && action !== 'clear')) return false
      const record = read(current.key, null)
      const latest = draftContent(record)
      const stale = !sameDraft(current.stored, latest)
      if (action === 'done') {
        // A different tab may have continued editing while the request ran.
        if (!stale) store(current.key, null)
        return true
      }
      if (choice && !sameDraft(latest, current.conflict?.latest)) return conflict(latest)
      if (action === 'clear' || (choice === 'latest' && !latest)) {
        if (!choice && stale && latest) return conflict(latest)
        if (!store(current.key, null)) {
          $('draftLabel').textContent = t('无法清空草稿', 'Could not clear draft')
          return false
        }
        current.stored = current.conflict = null
        current.unsaved = false
        if (choice) load()
        current.base = snapshot()
        return true
      }
      const local = snapshot()
      let draft = local
      if (stale) {
        if (!latest && !choice) return conflict(latest)
        if (latest) draft = mergeDraft(current.base, local, latest, choice)
        if (!draft) return conflict(latest)
      }
      const changed = !sameDraft(local, draft)
      current.conflict = null
      if (changed) {
        load({ ...draft, requestID: '' }, files)
        draft = snapshot()
        $('draftLabel').textContent = t('已合并其他标签页的修改', 'Changes merged from another tab')
      }
      if (stale && latest && sameDraft({ ...draft, requestID: latest.requestID }, latest))
        requestID = draft.requestID = latest.requestID || draft.requestID
      if (choice) update()
      // Carry forward the latest reader state, including changes made by another tab.
      const slots = draft.files.map((slot) => {
        const reading = positionOf(record, slot)
        return reading ? { ...slot, reading } : slot
      })
      current.unsaved = !store(current.key, { ...draft, files: slots })
      if (current.unsaved) $('draftLabel').textContent = t('仅此页保留', 'Saved only in this tab')
      else current.base = current.stored = draft
      // Changed fields, especially attachments or environment, need review
      // and a fresh validation before the form can be submitted.
      return !(action === 'submit' && changed)
    })
    current.pending = pending
    return pending.finally(() => {
      if (current.pending === pending) current.pending = null
    })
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
    if (!manual && document.activeElement !== title) {
      const main = files.find(isDocument)
      title.value = suggestTitle(problem.value, main?.name, main?.content?.slice(0, 4096))
    }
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
    $('draftConflict').hidden = !session?.conflict
    submit.disabled =
      preparing ||
      !!session?.conflict ||
      (!system && !preset && $('envPick').disabled) ||
      !hasContent ||
      files.some(missing) ||
      (!reuse.checked &&
        !preset &&
        !system &&
        (systems.length || !$('envField').hidden) &&
        !$('envPath').value.trim())
    arrow.hidden = !!(session?.edit || session?.onDraft || session?.start || session?.copy || view().run)
    arrow.disabled = submit.disabled
    submit.textContent = preparing
      ? t('处理中…', 'Working…')
      : session?.edit || session?.onDraft
        ? t('保存修改', 'Save changes')
        : session?.start
          ? t('创建并运行', 'Create and run')
          : arrow.hidden
            ? t('创建项目', 'Create project')
            : t('创建并进入项目', 'Create and open project')
    form.querySelector('fieldset').disabled = preparing
    $('closeCreate').disabled = preparing && !submitting
    $('clearCreate').disabled = $('undoClear').disabled = preparing || !!session?.conflict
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
      summary.title = value || summary.textContent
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
  const reviewed = () => files.filter((f) => f.review && f.shelf && f.content && !f.pdf)
  // Core assigns the first text slot to the main document. A temporarily
  // missing file keeps this role; an image-only scan is never a text slot.
  const isDocument = (f) => !f.referenceOnly
  const missing = (f) => !f.content && !(f.referenceOnly && f.origin)
  const fileSlot = ({ name, path, rawDigest, sourceBytes, pages, referenceOnly }) => ({
    name,
    path,
    rawDigest,
    sourceBytes,
    pages,
    referenceOnly: referenceOnly || undefined,
  })
  const sameFileSlot = (file, slot) =>
    file.name === slot.name &&
    !!slot.rawDigest &&
    file.rawDigest === slot.rawDigest &&
    isDocument(file) === isDocument(slot)
  // Only fileSlot fields take part in conflict resolution and request identity.
  const draftContent = (record) => (record?.files ? { ...record, files: record.files.map(fileSlot) } : record)
  function positionOf(record, file) {
    const saved = record?.files?.find((slot) => sameFileSlot(file, slot))?.reading
    if (!Number.isSafeInteger(saved?.page) || saved.page < 1) return
    const { page, zoom } = saved
    return { page, zoom: Number.isFinite(zoom) && zoom >= 0.6 && zoom <= 3 ? zoom : 1 }
  }
  function savePosition(current) {
    const pending = current.reading
    return withDraftLock(current.key, () => {
      // Never re-create a cleared draft or reapply a stale copy of its text.
      if (!pending || pending !== current.reading) return
      delete current.reading
      if (current.clearing) return
      const record = read(current.key, null)
      const slot = record?.files?.find((slot) => sameFileSlot(pending, slot))
      if (!slot) return
      slot.reading = { page: pending.page, zoom: pending.zoom }
      store(current.key, record)
    })
  }
  function trackPosition(current, file) {
    if (current.onDraft || !file.rawDigest) return
    let timer
    return (closing) => {
      clearTimeout(timer)
      if (closing) {
        if (current.reading) savePosition(current)
        return
      }
      const { page, zoom = 1 } = file.previewPosition
      current.reading = { ...fileSlot(file), page, zoom }
      timer = setTimeout(() => savePosition(current), 180)
    }
  }
  async function identifyFile(item, source = item) {
    if (source instanceof Blob) item.sourceBytes = source.size
    if (!item.rawDigest) {
      // Without Web Crypto, keep new uploads usable but require an explicit
      // replacement on restore, just like drafts saved before fingerprints.
      if (!(source instanceof Blob) && pdfAttachmentName(item)) item.rawDigest = item.shelf?.raw
      else if (globalThis.crypto?.subtle && (source instanceof Blob || item.content))
        item.rawDigest = await attachmentDigest(source instanceof Blob ? source : item)
    }
    return item
  }
  const occupied = () => files.filter((f) => !missing(f))
  const sourcePath = (f) => (f.path?.includes('/') ? f.path : '')
  function replacementRow(slot, index) {
    const next = slot.replacement
    if (!next) return ''
    const info = (f) =>
      f.pages
        ? f.pages + t(' 页', f.pages === 1 ? ' page' : ' pages')
        : f.sourceBytes
          ? sizeLabel(f.sourceBytes)
          : ''
    const before = info(slot),
      after = info(next)
    const detail = before && after && before !== after ? before + ' → ' + after : ''
    return `<div class="intakeReplacement">
      <span role="status">${metaLine([slot.rawDigest ? t('版本不同', 'Different version') : t('无法核对原版本', 'Original version unknown'), detail])}</span>
      <button type="button" data-candidate="${index}" aria-label="${t('预览候选', 'Preview candidate')}">${t('预览候选', 'Preview')}</button>
      <button type="button" data-replace="${index}">${t('换用此版', 'Use this version')}</button>
      <button type="button" data-cancel="${index}">${t('取消', 'Cancel')}</button>
    </div>`
  }
  function listFiles() {
    const ready = occupied()
    $('addDocument').disabled = $('addFolder').disabled = ready.length >= fileLimit
    const main = files.findIndex(isDocument),
      many = files.length > 1
    const action = (k, index, name, icon) =>
      `<button type="button" data-${k}="${index}" title="${name}" aria-label="${name}">${ic(icon, 14)}</button>`
    $('attached').innerHTML = files
      .map((f, i) => {
        const name = esc(pdfAttachmentName(f) || f.name)
        const label = missing(f)
          ? many && i === main
            ? t('主文档待补', 'Main document missing')
            : t('请重新添加', 'Add this file again')
          : f.referenceOnly
            ? t('无文字层 仅存原件', 'No text layer Original only')
            : many && i === main
              ? t('主文档', 'Main document')
              : ''
        return `<div class="intakeFile" ${missing(f) ? 'data-missing' : ''}>
      <button type="button" data-preview="${i}" ${f.content || (f.referenceOnly && f.origin) ? '' : 'disabled'} title="${esc(sourcePath(f)) || name}" aria-label="${name}">
        ${ic('file', 15)}<b>${name}</b></button>
      ${Number.isInteger(f.pages) && !f.pdf ? `<small>${f.pages} ${t('页', f.pages === 1 ? 'page' : 'pages')}</small>` : ''}${sourceChoice(f, i, esc)}
      ${label ? `<small>${label}</small>` : ''}
      ${i !== main && isDocument(f) && !missing(f) ? action('main', i, t('设为主文档', 'Set as main'), 'target') : ''}
      ${i > main + 1 ? action('up', i, t('上移', 'Move up'), 'prev') : ''}
      ${i > main && i < files.length - 1 ? action('down', i, t('下移', 'Move down'), 'next') : ''}
      ${action('remove', i, t('移除 ', 'Remove ') + name, 'close')}</div>${replacementRow(f, i)}`
      })
      .join('')
    $('reviewLine').hidden = !!(session?.onDraft || session?.edit) || !reviewed().length
    const usage = $('filesSize')
    if (!files.length) {
      usage.textContent = ''
      usage.removeAttribute('title')
      return
    }
    const text = ready.filter((f) => !f.referenceOnly)
    const label = text.every(pdfAttachmentName)
      ? t('提取文本', 'Extracted text')
      : t('文本合计', 'Total text')
    const amount = text.length
      ? label + ' ' + sizeLabel(text.reduce((sum, f) => sum + f.size, 0))
      : ready.length
        ? t('仅原件', 'Originals only')
        : t('待补文件', 'Files missing')
    usage.textContent = files.length + ' / ' + fileLimit + ' ' + amount
    usage.title = t(
      '按 UTF-8 统计附件文本，含 PDF 提取文本。每份最多 10 MiB，合计最多 20 MiB。PDF 原件每份最多 32 MiB，不计入文本用量。',
      'UTF-8 text including extracted PDF text is limited to 10 MiB per file and 20 MiB total. Original PDFs are limited to 32 MiB each and excluded from the text total.',
    )
  }
  $('attached').onclick = async (e) => {
    const button = e.target.closest('button')
    if (!button) return
    const [action] = Object.keys(button.dataset),
      index = Number(button.dataset[action])
    if (action === 'replace' || action === 'cancel') {
      const slot = files[index]
      if (action === 'replace') {
        const issue = fileError([...occupied(), slot.replacement])
        if (issue) return (error.textContent = issue)
        files[index] = slot.replacement
      }
      delete slot.replacement
      listFiles()
      if (action === 'replace') change()
      const preview = $('attached').querySelector(`[data-preview="${index}"]`)
      ;(preview.disabled ? $('addDocument') : preview).focus({ preventScroll: true })
      return
    }
    if (action === 'sourceFile') {
      preparing = true
      update()
      $('draftLabel').textContent = t('读取 TeX…', 'Reading TeX…')
      try {
        const next = await switchSource(files[index])
        if (next.pdf) {
          delete next.sourceBytes
          delete next.rawDigest
          delete next.pages
          await identifyFile(next)
        }
        const problem = fileError([...occupied().filter((f) => f !== files[index]), next])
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
    if (action === 'preview' || action === 'candidate') {
      const candidate = action === 'candidate'
      const file = candidate ? files[index]?.replacement : files[index],
        el = button.parentElement
      if (!file) return
      const pdf = pdfAttachmentName(file)
      if (pdf && file.origin) {
        try {
          const { previewUpload } = await import('./pdf_reader.js')
          const options = { ic, esc, toast, trigger: button }
          if (candidate) {
            await previewUpload(file, {
              ...options,
              position: {},
              title: t('候选文件 ', 'Candidate file ') + pdf,
            })
          } else {
            const current = session
            file.previewPosition ??= current.onDraft ? {} : positionOf(read(current.key, null), file) || {}
            await previewUpload(file, {
              ...options,
              position: file.previewPosition,
              onPosition: trackPosition(current, file),
            })
          }
          return
        } catch (e) {
          if (!button.isConnected) return
          if (!file.content) return toast(e.message)
        }
      }
      if (el.nextElementSibling?.matches('pre')) {
        el.nextElementSibling.remove()
        button.setAttribute('aria-expanded', false)
        return
      }
      const pre = document.createElement('pre')
      pre.tabIndex = 0
      if (candidate) pre.setAttribute('aria-label', t('候选文件 ', 'Candidate file ') + file.name)
      pre.textContent =
        (pdf
          ? t('提取文本，原页不可用，请核对公式', 'Extracted text. PDF unavailable. Check formulas.') + '\n\n'
          : '') +
        (sourcePath(file) ? file.path + '\n\n' : '') +
        file.content.slice(0, 6000)
      if (file.content.length > 6000) {
        let end = 6000
        const more = document.createElement('button')
        more.type = 'button'
        more.className = 'subtle'
        more.textContent = t('继续展开', 'Show more')
        more.onclick = (event) => {
          event.stopPropagation()
          const part = file.content.slice(end, end + 60000)
          more.before(part)
          end += part.length
          if (end === file.content.length) more.remove()
        }
        pre.append(more)
      }
      el.after(pre)
      button.setAttribute('aria-expanded', true)
      if (candidate) pre.scrollIntoView({ block: 'nearest' })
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
  // Compare original bytes before parsing a batch of same-name PDFs. A
  // matching edition wins even when another candidate was selected first.
  async function originalCandidate(slot, candidates) {
    if (candidates.length === 1) return candidates[0]
    if (slot.rawDigest) {
      for (const entry of candidates) {
        const { file } = entry
        if (fileError([file])) continue
        const match = await identifyFile({ ...file }, file)
        if (match.rawDigest === slot.rawDigest) return entry
      }
    }
    throw new Error(t('有多个同名版本，请单独选择一份。', 'Choose one version of this file.'))
  }
  async function addFiles(batch) {
    if (preparing) return
    preparing = true
    update()
    const invalid = []
    let added = false,
      restored = false
    const groups = new Map()
    for (const entry of batch) {
      const { file, path } = entry
      const slot = files.findIndex(
        (f) =>
          missing(f) &&
          (f.path === path || f.name === file.name || (isPDF(file) && f.name === file.name + '.txt')),
      )
      // Only group files competing to restore the same slot. New files
      // retain the user's order and the existing folder name disambiguation.
      const key = slot < 0 ? entry : slot
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(entry)
    }
    for (const [index, candidates] of groups) {
      const slot = typeof index === 'number' ? files[index] : null
      const first = candidates[0].file
      const label = pdfAttachmentName(first) || first.name
      try {
        if (slot) delete slot.replacement
        const { file, path } = await originalCandidate(slot, candidates)
        const duplicate =
          path !== file.name && batch.some((b) => b.file !== file && b.file.name === file.name)
        const name = slot
          ? isPDF(file)
            ? slot.name.replace(/\.txt$/i, '')
            : slot.name
          : duplicate
            ? path.replaceAll('/', ' — ')
            : file.name
        if (!slot && files.length >= fileLimit)
          throw new Error(t('最多添加 8 个文件。', 'Add up to 8 files.'))
        const reason = fileError([...occupied(), { name, size: file.size }])
        if (reason) throw new Error(reason)
        if (isPDF(file)) $('draftLabel').textContent = t('提取 PDF 文本…', 'Extracting PDF text…')
        const item = isPDF(file)
          ? { ...(await parsePDF(file, name, !session.onDraft)), path }
          : { ...(file.origin || file.shelf ? file : (await readFiles([file]))[0]), name, path }
        item.size ??= new Blob([item.content]).size
        item.referenceOnly = !!(isPDF(file) && item.origin && !item.content && !session.onDraft)
        const issue = fileError([...occupied(), item])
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
        await identifyFile(item, file)
        if (slot && !sameFileSlot(item, slot)) {
          slot.replacement = item
        } else if (slot) {
          files[index] = item
          restored = true
        } else {
          files.push(item)
          added = true
        }
      } catch (err) {
        invalid.push(label + ' ' + err.message)
      }
    }
    preparing = false
    listFiles()
    if (added) change()
    else {
      update()
      $('draftLabel').textContent = session.start
        ? t('启动将使用模型额度', 'Starting uses your model allowance')
        : files.some(missing)
          ? t('请补充附件', 'Reattach files')
          : ''
      if (restored) saveDraft()
    }
    error.textContent = invalid.join('\n')
  }
  const entries = (items) =>
    Array.from(items, (file) => ({
      file,
      path: file.webkitRelativePath || pdfAttachmentName(file) || file.name,
    }))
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
    const free = fileLimit - occupied().length
    if (free <= 0) {
      error.textContent = t('已附 8/8，先移除一份再添加', '8/8 files. Remove a file to add another.')
      return
    }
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
  $('addDocument').onclick = () => {
    const form = session
    const names = new Map((view().index || []).map((p) => [p.id, projectName?.(p) || p.title]))
    attachmentMenu(
      $('addDocument'),
      $('documents'),
      ic,
      esc,
      occupied(),
      (batch) => {
        if (create.open && session === form) addFiles(entries(batch))
      },
      false,
      {
        intake: !form.edit && !form.onDraft,
        conversation: form.conversation?.map(({ label, read }) => ({
          label,
          choose: async () => {
            try {
              const file = await read()
              if (create.open && session === form) {
                const reserved = new Set(occupied().map((f) => f.name.normalize().toLowerCase()))
                const suffix = file.name.match(/(?:\.pdf)?\.[^.]+$/i)?.[0] || ''
                const base = file.name.slice(0, file.name.length - suffix.length)
                for (let n = 2; reserved.has(file.name.normalize().toLowerCase()); n++)
                  file.name = base + ' (' + n + ')' + suffix
                file.size = new Blob([file.content]).size
                await addFiles(entries([file]))
              }
            } catch (e) {
              if (create.open && session === form) error.textContent = e.message
            }
          },
        })),
        label: (id) => names.get(id),
      },
    )
  }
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
    $('useReview').checked = draft.useReview !== false
    title.value = draft.title || ''
    manual = draft.manual ?? !!draft.title
    problem.value = draft.problem || ''
    view().collections?.intake(draft, session.edit)
    previewDraft(false)
    files = (draft.files || []).map((file) => {
      // Never attach proposed replacements to the shared saved-state
      // snapshot. Only live files carry origins and preview positions.
      const full = missing(file) ? documents.find((f) => !missing(f) && sameFileSlot(f, file)) : file
      if (!full) return fileSlot(file)
      full.pages ??= draft.pages?.[full.name]
      full.size ??= new Blob([full.content]).size
      return full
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
        : (catalog?.active ? modelsUI.packButtons(catalog, !!view().pilot) : '') +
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
  $('clearCreate').onclick = async () => {
    const previous = { ...remember(), files, manual }
    if (!session.onDraft) preparing = session.clearing = true
    load()
    if (!session.onDraft) {
      try {
        if (!(await saveDraft('clear'))) return load(previous)
      } finally {
        preparing = session.clearing = false
        update()
      }
    }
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
  // Follow the existing project list. No extra requests, automatic navigation or launch.
  function followSetup({ request_id, title, edit }) {
    const box = progressNotice('setup-' + request_id)
    const started = Date.now()
    box.innerHTML = `<div class="tgTop"><button type="button" class="setupOpen"><strong>${esc(title || 'Mathlib')}</strong></button>
      <button type="button" class="icon" aria-label="${t('收起进度', 'Hide progress')}">${ic('close', 15)}</button></div>${mathlibPanel}`
    const open = box.querySelector('.setupOpen')
    let receipt,
      phase = 'files',
      polling = false,
      missing = 0
    const remove = () => {
      clearInterval(timer)
      box.remove()
      if (pendingRetry === remove) pendingRetry = null
    }
    const failed = (text, inspect) => {
      clearInterval(timer)
      box.hidden = false
      const message = box.querySelector('[data-ml-stage]')
      message.textContent = text
      message.parentElement.remove()
      open.append(message)
      box.querySelector('.mlMeter').remove()
      open.onclick = () => {
        remove()
        inspect()
      }
    }
    box.querySelector('.icon').onclick = remove
    open.onclick = () => (receipt ? select(receipt.id) : create.showModal())
    const tick = () => {
      const { run, index, connected } = view()
      const active = receipt ? run?.id === receipt.id : create.open
      box.hidden = active
      if (receipt) {
        const row = active ? run : index.find((r) => r.id === receipt.id)
        if ((row && row.state !== 'preparing') || (!row && connected && ++missing > 15)) {
          if (!active && row?.state === 'setup_failed') {
            return failed(t('准备失败，查看原因', 'Setup failed. View details'), () => select(receipt.id))
          }
          return remove()
        }
      }
      if (edit && !receipt) {
        if (!polling && Date.now() - started >= 900) {
          polling = true
          post('/api/projects/template', { id: edit, request_id })
            .then((s) => {
              if (setupLabels[s.phase]) phase = s.phase
            })
            .catch(() => {}) // Only the original submission determines success.
            .finally(() => {
              polling = false
            })
        }
        if (active) $('draftLabel').textContent = setupLabels[phase]
      }
      if (!active)
        renderMathlib(box, {
          stage: edit ? phase : undefined,
          elapsed: Math.floor((Date.now() - started) / 1000),
        })
    }
    const timer = setInterval(tick, 1000)
    tick()
    return (result) => {
      receipt = result
      if (!receipt && !create.open && box.isConnected && session) {
        pendingRetry = remove
        return failed(t('提交未确认，检查并重试', 'Unconfirmed. Review and retry'), () => create.showModal())
      }
      if (!result?.preparing) remove()
      else tick()
    }
  }
  $('closeCreate').onclick = () => create.close()
  create.oncancel = (e) => {
    if (preparing && !submitting) e.preventDefault()
  }
  arrow.onclick = () =>
    actionMenu(arrow, [
      [ic('plus', 16) + t('后台创建项目', 'Create project in background'), () => submitProject(true)],
    ])
  form.onsubmit = (e) => {
    e.preventDefault()
    return submitProject(false)
  }
  async function submitProject(background) {
    if (preparing || submit.disabled || (background && (arrow.hidden || !form.reportValidity()))) return
    preparing = true
    update()
    error.textContent = ''
    let focus = null,
      follow
    try {
      if (session.pending) {
        const reviewed = snapshot()
        await session.pending
        if (session.conflict || !sameDraft(reviewed, snapshot())) return
      }
      if (!(await environment.validate())) {
        focus = $('envPath')
        return
      }
      requestID ||= crypto.randomUUID().replaceAll('-', '')
      if (!(await saveDraft('submit'))) return
      const { useVerified, useReview, ...data } = remember()
      if (preset) data.preset = { id: preset.id, version: preset.version }
      data.title = data.title.trim()
      data.problem = data.problem.trim()
      const scans = files.filter((f) => f.referenceOnly)
      if (scans.length) data.reference_files = scans.map(({ name, origin }) => ({ name, origin }))
      data.files = files
        .filter((f) => !f.referenceOnly)
        .map(({ name, content, origin }) => ({ name, content, ...(origin && { origin }) }))
      if (useReview && !$('reviewLine').hidden)
        data.reference_sources = Object.fromEntries(
          reviewed().map(({ name, shelf, review }) => [name, { id: shelf.id, review }]),
        )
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
        if (!(await saveDraft('submit'))) return
        $('draftLabel').textContent = t('准备环境中', 'Preparing environment')
      }
      const { edit: editing, start, thread } = session
      if (start) data.start = true
      if (thread && !background) data.thread = thread
      if (!editing && (data.files.length || scans.length) && globalThis.crypto?.subtle) {
        data.selection = await Promise.all(
          [...data.files, ...(data.reference_files || [])].map(async (item) => ({
            name: item.name,
            origin: item.origin || '',
            digest: await attachmentDigest({ content: item.content || '' }),
          })),
        )
      }
      if (data.system_env === 'mathlib') {
        submitting = true
        update()
        if (editing) create.close()
        follow = followSetup(data)
      }
      const result = await post('/api/projects', data)
      const { id } = result
      if (!id)
        throw new Error(t('未取得项目编号，请检查项目列表。', 'Missing project ID. Check the project list.'))
      const foreground = create.open
      environment.remember()
      await saveDraft('done')
      create.close()
      cancelUndo()
      form.reset()
      $('attached').replaceChildren()
      session = null
      files = []
      submitting = false
      if (thread && !background) view().pilot?.bound(thread, id)
      follow?.(result)
      if (background) {
        view().pilot?.projectCreated(thread, id, data.title)
        return
      }
      if (editing && id === view().run?.id) await poll()
      else if (foreground) await select(id, thread ? 'owner' : '')
      if (start || result.preparing) return
      toast(editing ? t('委托已更新', 'Task updated') : t('项目已创建', 'Project created'))
    } catch (err) {
      follow?.()
      if (!create.open && !pendingRetry) toast(err.message)
      error.textContent = err.message
      $('draftLabel').textContent = ''
    } finally {
      submitting = false
      preparing = false
      update()
      if (create.open) focus?.focus()
    }
  }
  return async function newProject({
    copy,
    edit,
    initial,
    thread,
    start,
    onDraft,
    suggestion,
    conversation,
  } = {}) {
    if (submitting && !create.open) return create.showModal()
    if (!view().connected || preparing || create.open) return
    pendingRetry?.()
    const key =
      'tenon.intake.' +
      (initial ? 'from.' + (thread || 'preset') : edit ? 'edit.' + edit : copy ? 'copy.' + copy : 'new')
    $('intakeTitle').textContent = edit || onDraft ? t('编辑委托', 'Edit task') : t('新建项目', 'New project')
    $('draftLabel').textContent = ''
    cancelUndo()
    if (
      initial ||
      suggestion ||
      session?.key !== key ||
      view().connections ||
      !sameDraft(session.stored, draftContent(read(key, null)))
    ) {
      preparing = true
      try {
        await session?.pending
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
        if (initial?.files) initial = { ...initial, files: initial.files.map((f) => ({ ...f })) }
        for (const file of initial?.files || template.files || []) {
          if (missing(file)) continue
          file.rawDigest ??= template.rawDigests?.[file.name]
          file.pages ??= template.pages?.[file.name]
          await identifyFile(file)
        }
        const source = initial?.reuse || (edit && template.reuse)
        const prior = !initial && !suggestion && session?.key === key ? session : null
        if (session?.key !== key) stashDraft()
        const recovery = !initial && !suggestion && !prior && read(key, null, true)
        const stored = draftContent(read(key, null))
        const keep = prior && (prior.unsaved || prior.conflict)
        const memory = keep || (prior && stored && sameDraft(prior.stored, stored))
        const saved =
          initial || (!suggestion && (memory ? { ...snapshot(), files } : recovery?.draft || stored))
        session = keep
          ? prior
          : {
              stored,
              edit,
              copy,
              key,
              start,
              thread,
              conversation,
              onDraft,
              editReuse: source,
              canReuse: copy ? template.can_reuse : source,
            }
        if (suggestion) template.problem = suggestion
        const missingFiles = (template.missing || []).map((name) => ({ name }))
        const available = [...(prior ? files : []), ...(template.files || [])]
        load(saved || { ...template, files: [...(template.files || []), ...missingFiles] }, available)
        if (recovery?.draft) {
          session.base = recovery.base
          session.stored = recovery.stored
          await saveDraft(recovery.clearing ? 'clear' : 'save')
        } else if (!keep) session.base = snapshot()
        if (recovery?.reading && !recovery.clearing && !onDraft) {
          session.reading = recovery.reading
          await savePosition(session)
        }
        if (recovery) store(key, null, true)
        if (start) $('draftLabel').textContent = t('启动将使用模型额度', 'Starting uses your model allowance')
        else if (suggestion) $('draftLabel').textContent = t('以此新建', 'New from this')
        else if (session.unsaved) $('draftLabel').textContent = t('仅此页保留', 'Saved only in this tab')
        else if (
          saved &&
          !initial &&
          !session.conflict &&
          (title.value.trim() || problem.value.trim() || files.length || $('envPath').value.trim())
        )
          $('draftLabel').textContent = files.some(missing)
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
