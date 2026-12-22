import { t, systemMessage } from './i18n.js'
import { roles, catalogOf, modelChoices, roleRow, effortNames, destinations } from './models.js'

const presets = {
  deepseek: { name: 'DeepSeek', base_url: 'https://api.deepseek.com', efforts: ['low', 'high', 'max'] },
  'opencode-go': { name: 'OpenCode Go', base_url: 'https://opencode.ai/inference/go/openai/v1', efforts: [] },
  openai: { name: '', base_url: '', efforts: [] },
}
const prices = {
  input_price: t('输入', 'Input'),
  cache_price: t('缓存命中', 'Cached'),
  output_price: t('输出', 'Output'),
}
const effortKeys = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']

export async function connectionSettings({ ic, esc, post, modal, popup, context, s, refresh, onHome }) {
  const call = (action, body) => post('/api/connections', { action, ...body })
  let data = catalogOf(await call('list')),
    editing = null,
    tab = '',
    pending = false,
    confirmation = ''
  popup(
    t('设置', 'Settings'),
    `<div class="settingsNav cnTabs">
    <button data-tab="pilot">${ic('chat', 16)}Pilot</button>
    ${s.homepage ? `<button data-tab="homepage">${ic('target', 16)}${t('主页推荐', 'Home feed')}</button>` : ''}
    <button data-tab="connections">${ic('link', 16)}${t('模型连接', 'Model connections')}</button>
    <button data-tab="defaults">${ic('agent', 16)}${t('默认模型', 'Default model')}</button>
    </div><div class="cnScroll"></div>`,
    '<small role="status"></small>',
  )
  const find = (q) => modal.querySelector(q)
  const scroll = find('.cnScroll'),
    foot = find('.spaceFoot'),
    error = find('.spaceError')
  const alive = () => modal.open && scroll.isConnected
  const key = () => scroll.querySelector('#cnKey')
  let login = null
  function clear() {
    if (key()) key().value = ''
    scroll.querySelector('.cnLogin')?.replaceChildren()
    cancelLogin()
  }
  modal.addEventListener('close', clear, { once: true })
  function consent(message) {
    foot.querySelector('small').textContent = message
    const save = foot.querySelector('.primary')
    if (save) save.textContent = message ? t('确认保存', 'Confirm save') : t('保存', 'Save')
  }
  function feedback(message = '') {
    foot.querySelector('small').textContent = message
  }
  function render(next, item = null) {
    clear()
    tab = next
    editing = item
    error.textContent = confirmation = ''
    for (const b of modal.querySelectorAll('.cnTabs button')) {
      b.setAttribute('aria-pressed', tab === b.dataset.tab)
      b.disabled = !!editing
    }
    scroll.scrollTop = 0
    foot.innerHTML = '<small role="status"></small>'
    if (tab === 'pilot') pilot()
    if (tab === 'homepage') homepage()
    if (tab === 'defaults') defaults()
    if (tab === 'connections') {
      if (!editing) connections()
      else if (editing.provider === 'codex') account()
      else editor()
    }
  }
  function pilot() {
    const api = !!data.active && data.active !== 'codex'
    const total = s.tokens != null ? ' · ' + s.tokens.toLocaleString() + t(' Token', ' tokens') : ''
    const cost = s.api_cents > 0 ? t(' · API 约 ¥', ' · API ≈ ¥') + (s.api_cents / 100).toFixed(2) : ''
    scroll.innerHTML = `<label class="spaceField">${t('对话模型', 'Chat model')}<select id="pilotModel" aria-label="${t('Pilot 模型', 'Pilot model')}"></select></label>
      <label class="spaceField">${t('订阅保留 %', 'Reserve %')}<input id="pilotFloor" type="number" placeholder="${t('不限', 'No limit')}" min="1" max="100" value="${esc(s.min_remaining_percent)}"></label>
      <label class="spaceField">${t('操作权限', 'Permissions')}<select id="pilotAccess"><option value="confirm">${t('变更前确认', 'Confirm changes')}</option><option value="read">${t('只读', 'Read-only')}</option></select></label>
      <small>${!api && s.project_floor ? t('本项目至少保留 ', 'Project reserve ') + s.project_floor + '% · ' : ''}${t('累计', 'Total')} ${s.calls} ${t('次请求', s.calls === 1 ? 'request' : 'requests')}${total}${cost}${s.usage_incomplete ? t(' · 用量不完整', ' · Incomplete usage') : ''}</small>`
    find('#pilotAccess').value = s.access || 'confirm'
    find('#pilotFloor').closest('label').hidden = api
    const d = data.defaults
    const inherit = d.roles.pilot || d.model
    modelChoices(
      find('#pilotModel'),
      data,
      inherit,
      s.model_override,
      s.effort_override ?? (!s.model_override ? d.efforts.pilot : null),
    )
    foot.insertAdjacentHTML(
      'beforeend',
      (context
        ? `<button class="subtle" data-pilot="settings">${t('项目设置', 'Project settings')}</button>`
        : '') + `<button class="primary" data-pilot="applyPrefs">${t('保存', 'Save')}</button>`,
    )
    find('#pilotModel').onchange = () => {
      consent(destinations(data, [find('#pilotModel').value || inherit]))
    }
    feedback(t('模型变更对新对话生效', 'Model changes apply to new chats'))
  }
  function homepage() {
    const h = s.homepage
    const names = {
      activity: t('项目动态', 'Project activity'),
      attention: t('异常与待办', 'Alerts and tasks'),
      ideas: t('智能建议', 'Suggestions'),
      research: t('研究前沿', 'New research'),
    }
    const notes = {
      ideas: t('Pilot 使用项目标题与进度', 'Pilot uses project titles and progress'),
      research: t('仅向 arXiv 发送公开关键词', 'Only public keywords go to arXiv'),
    }
    scroll.innerHTML = `<div class="cnFeed">${Object.entries(names)
      .map(
        ([k, label]) =>
          `<label>${label}<small>${notes[k] || ''}</small><input type="checkbox" role="switch" data-feed-key="${k}"
        aria-label="${label}" ${h[k] ? 'checked' : ''}></label>`,
      )
      .join('')}</div>
      <label class="spaceField" id="feedTerms">${t('公开关键词', 'Public keywords')}<input id="feedKeywords" value="${esc(h.keywords)}" maxlength="128" placeholder="${t('如 Algebra, Fourier analysis', 'e.g. Algebra, Fourier analysis')}"></label>
      <label class="spaceField">${t('优先显示', 'Show first')}<select id="feedPriority">${Object.entries(
        names,
      )
        .map(([k, label]) => `<option value="${k}" ${k === h.priority ? 'selected' : ''}>${label}</option>`)
        .join('')}</select></label>
      <div id="feedExternal"><label class="spaceField">${t('更新频率', 'Refresh')}<select id="feedHours">
        <option value="1">${t('每小时', 'Hourly')}</option><option value="6">${t('每 6 小时', 'Every 6 hours')}</option><option value="24">${t('每天', 'Daily')}</option><option value="168">${t('每周', 'Weekly')}</option>
      </select></label>
      <label class="spaceField">${t('每日次数 / 类', 'Daily per category')}<input id="feedDaily" type="number" min="1" max="24" value="${h.daily}" required></label></div>`
    find('#feedHours').value = h.hours
    foot.insertAdjacentHTML(
      'beforeend',
      `<button class="primary" data-action="homepage">${t('保存', 'Save')}</button>`,
    )
    function sync() {
      const ideas = find('[data-feed-key=ideas]').checked,
        research = find('[data-feed-key=research]').checked
      find('#feedTerms').hidden = !research
      find('#feedExternal').hidden = !(ideas || research)
      const priority = find('#feedPriority')
      for (const option of priority.options)
        option.disabled = !find('[data-feed-key=' + option.value + ']').checked
      if (priority.selectedOptions[0]?.disabled)
        priority.value = [...priority.options].find((o) => !o.disabled)?.value || 'activity'
      priority.closest('label').hidden = [...priority.options].filter((o) => !o.disabled).length < 2
      feedback(
        ideas
          ? t(
              '仅在主页更新，每条建议用 1 次模型请求。',
              'Updates on the home screen. Each suggestion uses one model request.',
            )
          : research
            ? t('仅在主页检索，不调用模型。', 'Searches only on the home screen and uses no model requests.')
            : t('仅使用本机记录', 'Uses local records only'),
      )
    }
    find('.cnFeed').onchange = sync
    sync()
  }
  async function saveHome() {
    const toggles = Object.fromEntries(
      [...scroll.querySelectorAll('[data-feed-key]')].map((el) => [el.dataset.feedKey, el.checked]),
    )
    const daily = find('#feedDaily')
    const homepage = {
      ...toggles,
      keywords: find('#feedKeywords').value.trim(),
      priority: find('#feedPriority').value,
      hours: Number(find('#feedHours').value),
      daily: find('#feedExternal').hidden ? s.homepage.daily : Number(daily.value),
    }
    const payload = await post('/api/pilot', { action: 'settings', homepage, connection: data.active })
    s.homepage = payload.settings.homepage
    onHome()
    if (alive()) modal.close()
  }
  function defaults() {
    scroll.innerHTML = `${data.active ? `<label class="spaceField">${t('系统连接', 'System connection')}<select id="cnActive" aria-label="${t('系统连接', 'System connection')}"></select></label>` : ''}
      <label class="spaceField">${t('默认模型', 'Default model')}<select id="cnDefault" aria-label="${t('默认模型', 'Default model')}"></select></label>
      <div class="cnSection">${t('角色模型', 'Role models')}</div>${Object.keys(roles)
        .map((k) => roleRow(ic, k))
        .join('')}`
    const active = find('#cnActive')
    if (active) {
      active.add(new Option('Codex', 'codex'))
      for (const c of data.connections) active.add(new Option(c.name, c.id))
      active.value = data.active
    }
    foot.insertAdjacentHTML(
      'beforeend',
      `<button class="primary" data-action="defaults">${t('保存', 'Save')}</button>`,
    )
    showDefaults()
  }
  const inputs = () => [...scroll.querySelectorAll('[data-role]')]
  function scoped() {
    const id = find('#cnActive')?.value
    if (!id || id === data.active) return data
    const choices =
      id === 'codex'
        ? data.codex_choices
        : Object.keys(data.capabilities).filter((k) => k.startsWith('api:' + id + ':'))
    return { ...data, choices }
  }
  function showDefaults() {
    const catalog = scoped(),
      d = data.defaults
    const same = catalog === data,
      model = same ? d.model : catalog.choices[0]
    const levels = new Set(
      inputs()
        .filter((i) => !d.roles[i.dataset.role])
        .map((i) => d.efforts[i.dataset.role]),
    )
    modelChoices(find('#cnDefault'), catalog, false, model, same && levels.size === 1 ? [...levels][0] : null)
    for (const input of inputs()) {
      const k = input.dataset.role
      modelChoices(input, catalog, model, same ? d.roles[k] : null, same ? d.efforts[k] : null)
    }
    defaultNote()
  }
  function defaultNote() {
    const changed = find('#cnActive') && find('#cnActive').value !== data.active
    const warning = changed
      ? destinations(data, [find('#cnDefault').value]) ||
        t('切换后，原项目需确认新连接。', 'Existing projects will ask you to confirm the new connection.')
      : ''
    consent(warning)
    if (!warning) feedback(t('已创建项目保留原配置', 'Existing projects keep their settings'))
  }
  function readDefaults() {
    const entries = (fn) =>
      Object.fromEntries(
        inputs()
          .map((i) => [i.dataset.role, fn(i)])
          .filter(([, v]) => v),
      )
    return {
      model: find('#cnDefault').value,
      roles: entries((i) => i.value),
      efforts: entries((i) => i.detailValue),
    }
  }
  function connections() {
    const active = (id) =>
      id === data.active ? `<small class="cnActive">${t('使用中', 'Active')}</small>` : ''
    const status = {
      local: t('跟随本机登录', 'Local sign-in'),
      managed: t('已登录', 'Signed in'),
      'signed-out': t('未登录', 'Signed out'),
    }[data.codex_login]
    scroll.innerHTML =
      `<button class="cnConnection" data-action="account" ${status ? '' : 'disabled'}>${ic('agent', 17)}
      <span>Codex<small>${status || t('本机订阅', 'Local subscription')}</small></span>${active('codex')}${status ? ic('next', 14) : ''}</button>` +
      data.connections
        .map(
          (c, i) => `<button class="cnConnection" data-edit="${i}">${ic('link', 17)}
      <span>${esc(c.name)}<small>${esc(new URL(c.base_url).host)} · ${c.has_key ? t('密钥已保存', 'Key saved') : t('无密钥', 'No key')}</small></span>
      ${active(c.id)}<small>${c.models.length} ${t('个模型', c.models.length === 1 ? 'model' : 'models')}</small>${ic('next', 14)}</button>`,
        )
        .join('')
    if (data.active)
      foot.insertAdjacentHTML(
        'beforeend',
        `<button class="subtle" data-tab="defaults">${t('切换连接', 'Switch connection')}</button>`,
      )
    foot.insertAdjacentHTML(
      'beforeend',
      `<button class="primary" data-action="new">${t('添加连接', 'Add connection')}</button>`,
    )
  }
  function account() {
    const local = data.codex_login === 'local',
      managed = data.codex_login === 'managed'
    scroll.innerHTML = `<div class="cnAccount">
      <div class="cnIdentity">${ic('agent', 19)}<strong>Codex</strong><small>${local ? t('跟随本机登录', 'Local sign-in') : managed ? t('已登录', 'Signed in') : t('未登录', 'Signed out')}</small></div>
      <p>${t('凭证保存在本机 Tenon 后台。切换账号对所有项目生效。', 'Tenon stores credentials locally. Switching accounts affects all projects.')}</p>
      <div class="cnLogin" role="status"></div>
      <div class="cnActions"><button data-action="login" class="primary">${managed ? t('切换账号', 'Switch account') : t('浏览器登录', 'Browser sign-in')}</button>
      <button data-action="device" class="subtle">${t('设备码登录', 'Device code')}</button></div></div>`
    foot.insertAdjacentHTML(
      'beforeend',
      `${managed ? `<button class="subtle" data-action="codex_logout">${t('退出登录', 'Sign out')}</button>` : ''}
      ${!local ? `<button class="subtle" data-action="codex_local">${t('跟随本机', 'Use local login')}</button>` : ''}
      <button class="subtle" data-action="cancel">${t('返回', 'Back')}</button>`,
    )
  }
  function cancelLogin() {
    if (!login) return
    clearTimeout(login.timer)
    if (login.ticket) call('codex_cancel', { ticket: login.ticket }).catch(() => {})
    login = null
  }
  async function startLogin(device) {
    if (login) return
    invalidate()
    const target = find('.cnLogin'),
      job = (login = {})
    find('.cnActions').hidden = true
    target.textContent = t('正在启动授权…', 'Starting sign-in…')
    foot.querySelectorAll('[data-action^=codex_]').forEach((b) => (b.hidden = true))
    foot.querySelector('[data-action=cancel]').textContent = t('取消登录', 'Cancel sign-in')
    async function tick() {
      try {
        const status = job.ticket
          ? await call('codex_status', { ticket: job.ticket })
          : await call('codex_login', { version: data.version, device })
        if (status.ticket) job.ticket = status.ticket
        if (job !== login || !alive()) {
          if (status.ticket) call('codex_cancel', { ticket: status.ticket }).catch(() => {})
          return
        }
        if (status.status === 'failed')
          throw Error(systemMessage(status.error) || t('登录失败，请重试', 'Sign-in failed. Try again.'))
        if (status.status === 'complete') {
          const view = await call('list')
          if (job !== login || !alive()) return
          login = null
          apply(view)
          render(tab)
          feedback(t('已登录', 'Signed in'))
          return
        }
        if (status.status === 'waiting' && !target.querySelector('a')) {
          const url = new URL(status.url)
          if (url.origin !== 'https://auth.openai.com') throw Error(t('授权地址无效', 'Invalid sign-in URL'))
          target.innerHTML = `${status.code ? '<strong>' + esc(status.code) + '</strong>' : ''}
            <a target="_blank" rel="noopener noreferrer">${t('打开 OpenAI 授权页', 'Open OpenAI sign-in')} ${ic('next', 14)}</a>
            <small>${t('等待授权 · 完成后自动更新', 'Waiting for approval · Updates automatically')}</small>`
          const link = target.querySelector('a')
          link.href = url.href
          if (modal.contains(document.activeElement) || document.activeElement === document.body)
            link.focus({ preventScroll: true })
        }
        job.timer = setTimeout(tick, status.status === 'starting' ? 350 : 1100)
      } catch (err) {
        if (job === login && alive()) {
          render(tab, editing)
          error.textContent = err.message
        }
      }
    }
    await tick()
  }
  function apply(response) {
    if (data.active !== response.active && s.homepage) s.homepage.ideas = false
    data = catalogOf(response)
    if (!data.choices.includes(s.model_override)) {
      s.model_override = s.effort_override = null
      s.model = data.defaults.roles.pilot || data.defaults.model
    }
    refresh(data)
  }
  function editor() {
    const { id, provider, name, base_url, limit, stream, has_key, models } = editing
    scroll.innerHTML = `<label class="spaceField">${t('接口类型', 'Provider')}<select id="cnProvider" ${id ? 'disabled' : ''}><option value="deepseek">DeepSeek</option>
      ${data.active ? `<option value="opencode-go">${t('OpenCode Go · 订阅', 'OpenCode Go · Subscription')}</option>` : ''}
      <option value="openai">${t('OpenAI 兼容', 'OpenAI compatible')}</option></select></label>
      <label class="spaceField">${t('名称', 'Name')}<input id="cnName" maxlength="64" value="${esc(name)}" placeholder="${t('连接名称', 'Connection name')}"></label>
      <label class="spaceField">Base URL<input id="cnUrl" type="url" value="${esc(base_url)}" placeholder="https://…/v1" autocomplete="off" spellcheck="false"></label>
      <label class="spaceField">API Key<input id="cnKey" type="password" autocomplete="new-password" maxlength="4096" spellcheck="false"
        placeholder="${has_key ? t('已保存，留空不变', 'Blank keeps saved key') : t('仅保存在系统钥匙串', 'System keychain only')}"></label>
      <div class="cnPair"><label>${t('并发', 'Concurrency')}<input id="cnLimit" type="number" min="1" value="${limit}"></label>
      <label><input type="checkbox" id="cnStream" ${stream ? 'checked' : ''}>${t('流式响应', 'Stream responses')}</label></div>
      <div class="cnSection">${t('模型', 'Models')}<button class="subtle" data-action="test">${t('获取列表', 'Fetch list')}</button>
      <button class="subtle" data-action="add">${t('添加模型', 'Add model')}</button></div>
      <div id="cnModels"></div>`
    find('#cnProvider').value = provider
    find('#cnUrl').readOnly = !!id || provider !== 'openai'
    for (const m of models.length ? models : [{}]) addModel(m)
    foot.insertAdjacentHTML(
      'beforeend',
      `${id ? `<button class="subtle" data-action="delete">${t('删除', 'Delete')}</button>` : ''}
      <button class="subtle" data-action="cancel">${t('取消', 'Cancel')}</button><button class="primary" data-action="save">${t('保存', 'Save')}</button>`,
    )
    requestAnimationFrame(() => key()?.focus({ preventScroll: true }))
  }
  function addModel(m) {
    const provider = find('#cnProvider').value
    const efforts = m.efforts?.length ? m.efforts : presets[provider].efforts
    const input = (
      key,
      label,
      price = false,
    ) => `<label>${label}<input name="${key}" type="number" min="${price ? 0 : 1}" step="${price ? 'any' : 1}"
      placeholder="${price ? t('未设', 'Unset') : t('默认', 'Default')}" value="${esc(m[key])}"></label>`
    find('#cnModels').insertAdjacentHTML(
      'beforeend',
      `<div class="cnModel">
      <div><input name="model" aria-label="${t('模型 ID', 'Model ID')}" spellcheck="false" placeholder="${t('模型 ID', 'Model ID')}" value="${esc(m.model)}">
      <button class="subtle" data-action="probe" title="${t('发送一次小额测试请求', 'Send one small test request')}">${t('测试', 'Test')}</button>
      <button class="icon" aria-label="${t('移除模型', 'Remove model')}" data-action="remove">${ic('close', 14)}</button></div>
      <details><summary>${t('能力与价格', 'Capabilities and pricing')}${ic('down', 14)}</summary>
      <div class="cnPair"><select name="format" aria-label="${t('响应格式', 'Response format')}"><option value="json">JSON</option>
      <option value="schema">JSON Schema</option><option value="text">${t('文本', 'Text')}</option></select>
      <label><input type="checkbox" name="images" ${m.images ? 'checked' : ''}>${t('图片', 'Images')}</label></div>
      <div>${input('context_window', t('上下文', 'Context'))}${input('max_tokens', t('最大输出', 'Max output'))}</div>
      <small>${t('支持的思考强度', 'Reasoning effort')}</small><div class="cnEfforts">${effortKeys.map((e) => `<label><input type="checkbox" name="effort" value="${e}" ${efforts.includes(e) ? 'checked' : ''}>${effortNames[e] || e}</label>`).join('')}</div>
      <small>${t('价格 · 元 / 百万 Token', 'Price in CNY per million tokens')}</small><div>${Object.keys(
        prices,
      )
        .map((k) => input(k, prices[k], true))
        .join('')}</div>
      </details></div>`,
    )
    find('#cnModels').lastElementChild.querySelector('[name=format]').value = m.format || 'json'
  }
  function readModel(row) {
    const field = (name) => row.querySelector('[name="' + name + '"]')
    const model = {
      model: field('model').value.trim(),
      format: field('format').value,
      images: field('images').checked,
      efforts: [...row.querySelectorAll('[name=effort]:checked')].map((el) => el.value),
    }
    for (const input of row.querySelectorAll('[type=number]')) {
      if (input.value) model[input.name] = Number(input.value)
    }
    return model
  }
  function connection(row) {
    const models = row
      ? [readModel(row)]
      : [...scroll.querySelectorAll('.cnModel')].map(readModel).filter((m) => m.model)
    return {
      id: editing.id,
      name: find('#cnName').value.trim(),
      provider: find('#cnProvider').value,
      base_url: find('#cnUrl').value.trim(),
      key: key().value.trim() || undefined,
      stream: find('#cnStream').checked,
      limit: Number(find('#cnLimit').value),
      models,
    }
  }
  function invalidate() {
    confirmation = undefined
    error.textContent = ''
    if (editing) feedback('')
    for (const b of modal.querySelectorAll('[data-original]')) {
      b.textContent = b.dataset.original
      delete b.dataset.original
    }
  }
  function confirm(button, message) {
    if (confirmation === button) return true
    invalidate()
    confirmation = button
    feedback(message)
    button.dataset.original = button.textContent
    button.textContent = t('确认', 'Confirm ') + button.textContent
    return false
  }
  const controller = new AbortController(),
    opts = { signal: controller.signal }
  modal.addEventListener('close', () => controller.abort(), { once: true })
  scroll.addEventListener('input', invalidate)
  scroll.addEventListener('change', (e) => {
    const el = e.target
    if (el.id === 'cnProvider') {
      const preset = presets[el.value]
      find('#cnName').value = preset.name
      find('#cnUrl').value = preset.base_url
      find('#cnUrl').readOnly = el.value !== 'openai'
      key().value = ''
      find('#cnModels').replaceChildren()
      addModel({})
    } else if (tab === 'defaults') {
      if (el.id === 'cnActive') return showDefaults()
      if (el.id === 'cnDefault') {
        const catalog = scoped()
        for (const input of inputs()) {
          modelChoices(
            input,
            catalog,
            el.value,
            input.value,
            input.value ? input.detailValue : el.detailValue,
          )
        }
      }
      defaultNote()
    }
  })
  modal.addEventListener(
    'click',
    async (e) => {
      const button = e.target.closest('button')
      if (!button || pending || !alive() || !scroll.isConnected) return
      const { action, edit, tab: next } = button.dataset
      if (next && !editing) return next === tab ? null : render(next)
      if (edit != null) return render(tab, data.connections[edit])
      if (!action) return
      const row = button.closest('.cnModel')
      if (action === 'homepage' && !find('#feedExternal').hidden && !find('#feedDaily').reportValidity())
        return
      if (action === 'account') return render(tab, { provider: 'codex' })
      if (action === 'login' || action === 'device') return startLogin(action === 'device')
      if (
        action === 'codex_logout' &&
        !confirm(button, t('移除本机 Tenon 的登录凭证。', 'Remove local Tenon credentials.'))
      )
        return
      if (
        action === 'codex_local' &&
        !confirm(
          button,
          t(
            '改用本机 Codex 登录，移除 Tenon 的登录凭证。',
            'Use the local Codex login and remove Tenon credentials.',
          ),
        )
      )
        return
      if (action === 'new')
        return render(tab, { ...presets.deepseek, provider: 'deepseek', limit: 4, stream: true, models: [] })
      if (action === 'cancel') return render(tab)
      if (action === 'remove') {
        invalidate()
        row.remove()
        return
      }
      if (action === 'add') {
        invalidate()
        addModel({})
        find('#cnModels').lastElementChild.querySelector('input').focus()
        return
      }
      if (
        action === 'delete' &&
        !confirm(
          button,
          t(
            '删除后依赖此连接的项目将无法调用模型。',
            'Projects using this connection will lose model access.',
          ),
        )
      )
        return
      if (
        action === 'probe' &&
        !confirm(
          button,
          t('将发送一次测试请求，可能产生费用。', 'One test request will be sent. Charges may apply.'),
        )
      )
        return
      const body = { version: data.version }
      if (action === 'defaults') body.defaults = readDefaults()
      else if (action === 'delete') body.id = editing.id
      else if (['save', 'test', 'probe'].includes(action)) body.connection = connection(row)
      invalidate()
      pending = true
      const original = button.textContent
      button.textContent = ['probe', 'test'].includes(action)
        ? t('连接中…', 'Connecting…')
        : t('处理中…', 'Working…')
      const locked = [scroll, foot, find('.cnTabs')]
      for (const el of locked) el.inert = true
      try {
        if (action === 'homepage') return await saveHome()
        const response = await call(action, body)
        if (!alive()) return
        if (action === 'test') {
          const list = find('#cnModels')
          const existing = new Set(body.connection.models.map((m) => m.model))
          for (const line of list.querySelectorAll('.cnModel')) if (!readModel(line).model) line.remove()
          for (const m of response.models)
            if (!existing.has(m.model)) {
              addModel(m)
              existing.add(m.model)
            }
          feedback(
            t('已获取 ', 'Fetched ') +
              response.models.length +
              t(' 个模型', response.models.length === 1 ? ' model' : ' models'),
          )
        } else if (action === 'probe') feedback(t('测试通过', 'Test passed'))
        else {
          apply(response)
          render(tab)
          feedback(action === 'delete' ? t('已删除', 'Deleted') : t('已保存', 'Saved'))
        }
      } catch (err) {
        if (alive()) error.textContent = err.message
      } finally {
        pending = false
        for (const el of locked) el.inert = false
        if (button.isConnected) {
          button.textContent = original
          button.focus({ preventScroll: true })
        }
      }
    },
    opts,
  )
  render('pilot')
}
