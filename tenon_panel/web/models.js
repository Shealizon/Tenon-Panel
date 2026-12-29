import { apiFetch, t, systemMessage } from './i18n.js'
import { accountLabel } from './model.js'
// The same model picker serves global, project and Pilot settings.
export const roles = {
  owner: ['tree', 'Manager M0'],
  manager: ['tree', 'Manager'],
  prover: ['agent', 'Prover'],
  doctor: ['diagnose', 'Doctor'],
  pilot: ['chat', t('对话助手', 'Pilot')],
  curator: ['library', 'Curator'],
}
export const effortNames = {
  auto: t('自动', 'Auto'),
  none: t('关闭', 'Off'),
  minimal: t('极低', 'Minimal'),
  low: t('低', 'Low'),
  medium: t('中', 'Medium'),
  high: t('高', 'High'),
  xhigh: t('极高', 'Extra high'),
  max: t('最大', 'Max'),
  ultra: 'Ultra',
  persistent: t('持久', 'Persistent'),
}
export function catalogOf(data) {
  const labels = {},
    capabilities = {}
  for (const c of data.connections) {
    for (const m of c.models) {
      const route = 'api:' + c.id + ':' + m.model
      labels[route] = c.name + ' ' + m.model
      capabilities[route] = { ...m, base_url: c.base_url }
    }
  }
  const subscription =
    !data.active ||
    data.active === 'codex' ||
    data.connections.some((c) => c.id === data.active && c.provider === 'opencode-go')
  return { ...data, labels, capabilities, subscription }
}
export function modelLabel(catalog, route) {
  return (
    catalog?.labels?.[route] ||
    (route?.startsWith('api:') ? 'API ' + route.split(':').slice(2).join(':') : route) ||
    t('Codex 默认', 'Codex default')
  )
}
// One committed value per picker. Stepping into the level list changes nothing
// until the user chooses an effort. A model without levels commits immediately.
export function modelChoices(input, catalog, inherit, value, effort = null, projectEffort) {
  const items = []
  const levels = (route) =>
    route?.startsWith('api:')
      ? catalog.capabilities?.[route]?.efforts || []
      : catalog.codex_efforts?.[route] || ['low', 'medium', 'high', 'max']
  const title = (route) => catalog.capabilities?.[route]?.model || modelLabel(catalog, route)
  const project = projectEffort !== undefined
  const auto = (route) =>
    !route && project && projectEffort
      ? t('继承 ', 'Inherit ') + effortNames[projectEffort]
      : effortNames.auto
  if (inherit !== false)
    items.push(new Option((project ? t('项目 ', 'Project ') : t('默认 ', 'Default ')) + title(inherit), ''))
  for (const route of catalog.choices || []) {
    const option = new Option(title(route), route)
    const m = catalog.capabilities?.[route]
    if (m)
      option.title = [
        m.images ? t('图文', 'Text and images') : t('文本', 'Text'),
        m.context_window ? m.context_window.toLocaleString() + t(' Token', ' tokens') : '',
        m.format,
      ]
        .filter(Boolean)
        .join(' ')
    items.push(option)
  }
  input.replaceChildren(...items)
  if (value && !items.some((o) => o.value === value)) {
    const retired = new Option(modelLabel(catalog, value) + t(' 未列出', ' Unlisted'), value)
    retired.disabled = true
    input.add(retired)
  }
  input.value = value || ''
  input.submenuLabel = t('思考强度', 'Reasoning effort')
  input.submenu = (option) => {
    const route = option.value || inherit,
      options = levels(route)
    if (!options.length || option.disabled) return
    const current = option.selected ? input.detailValue : ''
    return {
      label: title(route) + t(' 思考强度', ' Reasoning effort'),
      items: ['', ...options].map((v) => ({
        label: v ? effortNames[v] || v : auto(option.value),
        value: v,
        selected: v === current,
      })),
    }
  }
  let last
  input.setDetail = (level) => {
    last = input.value
    const options = levels(last || inherit)
    const unlisted = !catalog.choices?.includes(last || inherit)
    input.detailValue = options.includes(level) || (unlisted && level) ? level : ''
    const text = options.length
      ? effortNames[input.detailValue || (!last && projectEffort) || 'auto'] || input.detailValue
      : ''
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
  return hosts.size
    ? t('任务内容和相关上下文将发送至 ', 'The task and relevant context will be sent to ') +
        [...hosts].join(t('、', ', '))
    : ''
}
export const projectRoles = { default: ['layers', t('项目默认', 'Project')], ...roles }
export function packButtons(models, link = false) {
  const label = accountLabel(models?.next_account)
  const text = label && t('下次 ', 'Next ') + label
  const hint =
    text && link
      ? `<button type="button" data-pilot="credentials" title="${t('核对账号与模型', 'Check accounts and models')}">${text}</button>`
      : text
        ? `<small>${text}</small>`
        : ''
  return `<div class="modelPack"><b>${t('模型套装', 'Model presets')}${hint}</b>
  <span><button type="button" data-pack="system">${t('系统配置', 'System roles')}</button>
  <button type="button" data-pack="uniform" title="${t('所有角色跟随项目默认模型', 'All roles inherit the project model')}">${t('统一模型', 'One model')}</button></span></div>`
}
// Packs populate editable fields once. They never become a routing policy.
export function modelPack(kind, defaults, model, effort) {
  return kind === 'system' ? defaults : { model, roles: {}, efforts: { default: effort || null } }
}
export function roleRow(ic, key) {
  const [icon, title] = projectRoles[key]
  return `<div class="roleLine">${ic(icon, 17)}${title}<div class="modelRoute">
    <select data-role="${key}" aria-label="${title} ${t('模型', 'model')}"></select>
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
    state,
    canCopy,
    latest,
    base,
    draft = {},
    strength = {},
    enabled = false,
    saving = null,
    error = '',
    notice = '',
    layout = ''
  const changed = (k) => draft[k] !== (k === 'default' ? base.default : base.roles[k])
  const changedEffort = (k) => (strength[k] || null) !== (base.efforts?.[k] || null)
  const dirty = () => !!base && Object.keys(draft).some((k) => changed(k) || changedEffort(k))

  function load() {
    base = latest
    draft = { default: base?.default, ...base?.roles }
    strength = { ...base?.efforts }
    error = notice = ''
  }
  function update(run, allowed) {
    const next = run?.models
    state = run?.state
    canCopy = !!(run?.manageable && allowed && ['completed', 'stopped'].includes(state))
    enabled = !!(allowed && next?.editable)
    if (id !== run?.id || !next || !latest) {
      id = run?.id
      latest = next
      saving = null
      load()
    } else if (next.version >= latest.version) {
      latest = next
      if (!dirty() || !next.editable) {
        if (base.version !== next.version || !next.editable) load()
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
    const keys = ['default', ...Object.keys(roles).filter((k) => Object.hasOwn(base.roles, k))]
    if (!base.editable) {
      const summary = JSON.stringify([state, canCopy, base.default, base.roles, base.efforts, base.labels])
      if (summary !== layout) {
        layout = summary
        list.innerHTML =
          `<div class="modelPack"><b>${
            state === 'preparing'
              ? t('准备中 只读', 'Preparing Read only')
              : state === 'setup_failed'
                ? t('准备失败 只读', 'Setup failed Read only')
                : t('项目已结束 只读', 'Project ended Read only')
          }</b>${canCopy ? `<button type="button" data-project="copy">${ic('copy', 14)}${t('以此新建', 'New from this')}</button>` : ''}</div>` +
          keys
            .map(
              (k) =>
                `<div class="roleLine">${ic(projectRoles[k][0], 17)}${projectRoles[k][1]}<output></output></div>`,
            )
            .join('')
        list.querySelectorAll('output').forEach((out, i) => {
          const k = keys[i],
            level = strength[k] || (!draft[k] && strength.default)
          out.textContent = [modelLabel(base, draft[k] || base.default), effortNames[level]]
            .filter(Boolean)
            .join(' ')
        })
      }
      foot.hidden = true
      return ''
    }
    if (base.mismatch && !conflict) {
      if (layout !== 'mismatch') {
        layout = 'mismatch'
        list.innerHTML = `<div class="cnMismatch"><strong>${t('项目使用其他连接', 'This project uses another connection')}</strong><p></p></div>`
      }
      list.querySelector('p').textContent =
        t(
          '切换后，各角色将使用系统默认配置，请求将发往 ',
          'Switching applies the system defaults to all roles and sends requests to ',
        ) +
        base.active_host +
        t('。已保存的证明会保留。', '. Saved proofs will be kept.')
      foot.hidden = false
      foot.toggleAttribute('data-warn', !!error)
      foot.querySelector('p').textContent = error || modelLabel(base, base.active_model)
      reset.hidden = true
      save.hidden = false
      save.disabled = !enabled || !!saving
      save.textContent = saving ? t('切换中…', 'Switching…') : t('确认切换', 'Confirm switch')
      return ''
    }
    reset.hidden = false
    const signature = JSON.stringify([
      keys,
      draft.default,
      strength.default,
      base.choices,
      base.capabilities,
      base.labels,
      base.codex_efforts,
      latest.next_account,
    ])
    // Do not replace a focused picker on live refreshes.
    if (layout !== signature) {
      layout = signature
      list.innerHTML =
        packButtons(
          latest,
          !!panel.closest('.cnScroll') || !!document.querySelector('[data-pilot=preferences]'),
        ) + keys.map((k) => roleRow(ic, k)).join('')
      for (const input of list.querySelectorAll('[data-role]')) {
        const k = input.dataset.role
        modelChoices(
          input,
          base,
          k === 'default' ? false : draft.default,
          draft[k],
          strength[k],
          strength.default || null,
        )
      }
    }
    for (const button of list.querySelectorAll('[data-pack]'))
      button.disabled = !enabled || !!saving || conflict
    const routes = []
    for (const input of list.querySelectorAll('[data-role]')) {
      const key = input.dataset.role,
        value = draft[key] ?? '',
        route = value || draft.default
      if (input.value !== value) input.value = value
      input.disabled = !enabled || !!saving || conflict
      const line = input.closest('.roleLine')
      line.toggleAttribute('data-edited', changed(key) || changedEffort(key))
      input.setDetail(strength[key])
      if (changed(key)) routes.push(route)
    }
    const warning = conflict ? t('模型已在别处更新', 'Models changed elsewhere') : error
    foot.hidden = !pending && !warning
    foot.toggleAttribute('data-warn', !!warning)
    const consent = destinations(base, routes)
    foot.querySelector('p').textContent = warning || consent
    if (save.parentElement !== foot) save.parentElement.hidden = false
    reset.textContent = conflict ? t('载入新值', 'Reload') : t('撤销', 'Undo')
    reset.disabled = !!saving
    save.disabled = !pending || !enabled || !!saving || conflict
    save.hidden = conflict
    save.textContent = saving
      ? t('保存中…', 'Saving…')
      : consent
        ? t('确认保存', 'Confirm save')
        : t('保存', 'Save')
    return pending ? t('未保存', 'Unsaved') : notice
  }
  list.addEventListener('click', (e) => {
    if (e.target.closest('[data-pilot=credentials]')) {
      const tab = panel.parentElement.closest('dialog[open]')?.querySelector('[data-tab=connections]')
      if (tab) {
        e.stopPropagation()
        tab.click()
      } else panel.close()
      return
    }
    if (e.target.closest('[data-project=copy]')) {
      const modal = panel.parentElement.closest('dialog[open]') || panel
      modal.close()
      return
    }
    const pack = e.target.closest('[data-pack]')?.dataset.pack
    if (!pack || !enabled || saving) return
    const template = modelPack(
      pack,
      base.system || { model: base.default, roles: {}, efforts: {} },
      draft.default,
      strength.default,
    )
    for (const k of Object.keys(draft))
      draft[k] = k === 'default' ? template.model : template.roles[k] || null
    strength = { ...template.efforts }
    error = ''
    notice = t('已应用套装', 'Preset applied')
    refresh()
  })
  list.addEventListener('change', (e) => {
    if (!enabled || saving) return
    const role = e.target.dataset.role
    if (!role) return
    if (role === 'default' && draft.default !== e.target.value)
      for (const k of Object.keys(draft)) if (!draft[k]) delete strength[k]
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
        .map((k) => [k, strength[k] || null]),
    )
    const body = base.mismatch
      ? { version: base.version, changes: {}, adopt: base.connection_version }
      : { version: base.version, changes, ...(Object.keys(efforts).length && { efforts }) }
    const ticket = (saving = {})
    error = ''
    refresh()
    try {
      const response = await apiFetch('/api/runs/' + encodeURIComponent(id) + '/models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(18000),
      })
      const data = await response.json()
      if (ticket !== saving) return
      if (!response.ok)
        error = systemMessage(data.error) || t('保存失败，请重试', 'Could not save. Try again.')
      else if (data.version >= latest.version) {
        latest = data
        load()
        notice = t('已保存', 'Saved')
      }
    } catch {
      if (ticket === saving) error = t('请检查连接后重试', 'Check your connection and try again')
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
