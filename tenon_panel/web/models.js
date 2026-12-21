// The same model picker serves global, project and Pilot settings.
export const roles = {
  owner: ['person', 'Owner'],
  manager: ['tree', 'Manager'],
  prover: ['agent', 'Prover'],
  doctor: ['diagnose', 'Doctor'],
  pilot: ['chat', 'Pilot'],
  curator: ['library', 'Curator'],
}
export const effortNames = {
  auto: '自动',
  none: '关闭',
  minimal: '极低',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '极高',
  max: '最大',
  ultra: 'Ultra',
  persistent: '持久',
}
export function catalogOf(data) {
  const labels = {},
    capabilities = {}
  for (const c of data.connections) {
    for (const m of c.models) {
      const route = 'api:' + c.id + ':' + m.model
      labels[route] = c.name + ' · ' + m.model
      capabilities[route] = { ...m, base_url: c.base_url }
    }
  }
  return { ...data, labels, capabilities }
}
export function modelLabel(catalog, route) {
  return (
    catalog?.labels?.[route] ||
    (route?.startsWith('api:') ? 'API · ' + route.split(':').slice(2).join(':') : route) ||
    'Codex 默认'
  )
}
// One committed value per picker. Stepping into the level list changes nothing
// until the user chooses an effort. A model without levels commits immediately.
export function modelChoices(input, catalog, inherit, value, effort = null) {
  const items = []
  const levels = (route) =>
    route?.startsWith('api:')
      ? catalog.capabilities?.[route]?.efforts || []
      : catalog.codex_efforts?.[route] || ['low', 'medium', 'high', 'max']
  const title = (route) => catalog.capabilities?.[route]?.model || modelLabel(catalog, route)
  if (inherit !== false) items.push(new Option('默认 · ' + title(inherit), ''))
  for (const route of catalog.choices || []) {
    const option = new Option(title(route), route)
    const m = catalog.capabilities?.[route]
    if (m)
      option.title = [
        m.images ? '图文' : '文本',
        m.context_window ? m.context_window.toLocaleString() + ' Token' : '',
        m.format,
      ]
        .filter(Boolean)
        .join(' · ')
    items.push(option)
  }
  input.replaceChildren(...items)
  if (value && !items.some((o) => o.value === value)) {
    const retired = new Option('不可用 · ' + modelLabel(catalog, value), value)
    retired.disabled = true
    input.add(retired)
  }
  input.value = value || ''
  input.submenuLabel = '思考强度'
  input.submenu = (option) => {
    const route = option.value || inherit,
      options = levels(route)
    if (!options.length || option.disabled) return
    const current = option.selected ? input.detailValue : ''
    return {
      label: title(route) + ' · 思考强度',
      items: ['', ...options].map((v) => ({
        label: effortNames[v || 'auto'] || v,
        value: v,
        selected: v === current,
      })),
    }
  }
  let last
  input.setDetail = (level) => {
    last = input.value
    const options = levels(last || inherit)
    input.detailValue = options.includes(level) ? level : ''
    const text = options.length ? effortNames[input.detailValue || 'auto'] || input.detailValue : ''
    if (input.dataset.detail !== text) input.dataset.detail = text
  }
  input.setDetail(effort)
  input.oninput = () => {
    if (last !== input.value) input.setDetail(null)
  }
}
export function needsPrices(catalog, routes) {
  return routes.some(
    (route) =>
      route?.startsWith('api:') &&
      ['input_price', 'output_price', 'context_window', 'max_tokens'].some(
        (k) => catalog?.capabilities?.[route]?.[k] == null,
      ),
  )
}
export function destinations(catalog, routes) {
  const hosts = new Set()
  for (const route of routes) {
    if (!route?.startsWith('api:')) continue
    const url = catalog?.capabilities?.[route]?.base_url
    hosts.add(url ? new URL(url).host : modelLabel(catalog, route))
  }
  return hosts.size ? '任务内容和相关上下文将发送至 ' + [...hosts].join('、') : ''
}
export function roleRow(ic, key) {
  const [icon, title] = roles[key]
  return `<div class="roleLine">${ic(icon, 17)}${title}<div class="modelRoute">
    <select data-role="${key}" aria-label="${title} 模型"></select>
  </div></div>`
}

// Keep drafts separate from the budget and from the next live snapshot.
export function roleEditor(panel, { ic, poll, refresh }) {
  const pane = panel.querySelector('#rolePane')
  const list = pane.querySelector('.modelList'),
    foot = pane.querySelector('.budgetFoot')
  const reset = foot.querySelector('[data-reset-models]'),
    save = foot.querySelector('[data-save-models]')
  let id,
    latest,
    base,
    draft = {},
    strength = {},
    enabled = false,
    saving = null,
    error = '',
    notice = '',
    layout = ''
  const changed = (k) => draft[k] !== base.roles[k]
  const changedEffort = (k) => (strength[k] || null) !== (base.efforts?.[k] || null)
  const dirty = () => !!base && Object.keys(draft).some((k) => changed(k) || changedEffort(k))

  function load() {
    base = latest
    draft = { ...base?.roles }
    strength = { ...base?.efforts }
    error = notice = ''
  }
  function update(run, allowed) {
    const next = run?.models
    enabled = !!(allowed && next?.editable)
    if (id !== run?.id || !next || !latest) {
      id = run?.id
      latest = next
      saving = null
      load()
    } else if (next.version >= latest.version) {
      latest = next
      if (!dirty()) {
        if (base.version !== next.version) load()
        else base = latest // The local connection catalog can change independently.
      }
    }
  }
  function draw() {
    if (!base) {
      list.replaceChildren()
      layout = ''
      foot.hidden = true
      return ''
    }
    const conflict = latest.version !== base.version || !!latest.mismatch !== !!base.mismatch,
      pending = dirty()
    if (base.mismatch && !conflict) {
      if (layout !== 'mismatch') {
        layout = 'mismatch'
        list.innerHTML = '<div class="cnMismatch"><strong>项目使用其他连接</strong><p></p></div>'
      }
      list.querySelector('p').textContent =
        '切换后，各角色将使用系统默认配置，请求将发往 ' + base.active_host + '。已保存的证明会保留。'
      foot.hidden = false
      foot.toggleAttribute('data-warn', !!error)
      foot.querySelector('p').textContent = error || modelLabel(base, base.active_model)
      reset.hidden = true
      save.hidden = false
      save.disabled = !enabled || !!saving
      save.textContent = saving ? '切换中…' : '确认切换'
      return ''
    }
    reset.hidden = false
    const keys = Object.keys(roles).filter((k) => Object.hasOwn(base.roles, k))
    const signature = JSON.stringify([
      keys,
      base.default,
      base.choices,
      base.capabilities,
      base.labels,
      base.codex_efforts,
    ])
    // Do not replace a focused picker on live refreshes.
    if (layout !== signature) {
      layout = signature
      list.innerHTML = keys.map((k) => roleRow(ic, k)).join('')
      for (const input of list.querySelectorAll('[data-role]')) {
        modelChoices(input, base, base.default, draft[input.dataset.role])
      }
    }
    const routes = []
    for (const input of list.querySelectorAll('[data-role]')) {
      const key = input.dataset.role,
        value = draft[key] ?? '',
        route = value || base.default
      if (input.value !== value) input.value = value
      input.disabled = !enabled || !!saving || conflict
      const line = input.closest('.roleLine')
      line.toggleAttribute('data-edited', changed(key) || changedEffort(key))
      input.setDetail(strength[key])
      if (changed(key)) routes.push(route)
    }
    const warning = conflict ? '模型已在别处更新' : error
    foot.hidden = !pending && !warning
    foot.toggleAttribute('data-warn', !!warning)
    const consent = destinations(base, routes)
    foot.querySelector('p').textContent = warning || consent
    if (save.parentElement !== foot) save.parentElement.hidden = false
    reset.textContent = conflict ? '载入新值' : '撤销'
    reset.disabled = !!saving
    save.disabled = !pending || !enabled || !!saving || conflict
    save.hidden = conflict
    save.textContent = saving ? '保存中…' : consent ? '确认保存' : '保存'
    return pending ? '未保存' : notice
  }
  list.addEventListener('change', (e) => {
    if (!enabled || saving) return
    const role = e.target.dataset.role
    if (!role) return
    draft[role] = e.target.value || null
    strength[role] = e.target.detailValue || null
    error = notice = ''
    refresh()
  })
  reset.addEventListener('click', () => {
    if (!saving) {
      load()
      refresh()
    }
  })
  save.addEventListener('click', async () => {
    if (!enabled || saving || (!dirty() && !base.mismatch) || base.version !== latest.version) return
    const changes = Object.fromEntries(Object.entries(draft).filter(([k]) => changed(k)))
    const efforts = Object.fromEntries(
      Object.keys(draft)
        .filter((k) => changedEffort(k) || (changed(k) && strength[k]))
        .map((k) => [k, strength[k]]),
    )
    const body = base.mismatch
      ? { version: base.version, changes: {}, adopt: base.connection_version }
      : { version: base.version, changes, ...(Object.keys(efforts).length && { efforts }) }
    const ticket = (saving = {})
    error = ''
    refresh()
    try {
      const response = await fetch('/api/runs/' + encodeURIComponent(id) + '/models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(18000),
      })
      const data = await response.json()
      if (ticket !== saving) return
      if (!response.ok) error = data.error || '保存失败，请重试'
      else if (data.version >= latest.version) {
        latest = data
        load()
        notice = '已保存'
      }
    } catch {
      if (ticket === saving) error = '请检查连接后重试'
    } finally {
      if (ticket === saving) {
        saving = null
        refresh()
        poll()
      }
    }
  })
  return { update, draw, dirty }
}
