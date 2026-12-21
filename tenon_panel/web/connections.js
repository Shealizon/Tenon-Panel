import { roles, catalogOf, modelChoices, roleRow, effortNames, destinations } from './models.js'

const presets = {
  deepseek: { name: 'DeepSeek', base_url: 'https://api.deepseek.com', efforts: ['low', 'high', 'max'] },
  'opencode-go': { name: 'OpenCode Go', base_url: 'https://opencode.ai/inference/go/openai/v1', efforts: [] },
  openai: { name: '', base_url: '', efforts: [] },
}
const prices = { input_price: '输入', cache_price: '缓存命中', output_price: '输出' }
const effortKeys = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']

export async function connectionSettings({ ic, esc, post, modal, popup, context, s, refresh, onHome }) {
  const call = (action, body) => post('/api/connections', { action, ...body })
  let data = catalogOf(await call('list')),
    editing = null,
    tab = '',
    pending = false,
    confirmation = ''
  popup(
    '设置',
    `<div class="settingsNav cnTabs">
    <button data-tab="pilot">${ic('chat', 16)}Pilot</button>
    ${s.homepage ? `<button data-tab="homepage">${ic('target', 16)}主页推荐</button>` : ''}
    <button data-tab="connections">${ic('link', 16)}模型连接</button>
    <button data-tab="defaults">${ic('agent', 16)}默认模型</button>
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
    if (save) save.textContent = message ? '确认保存' : '保存'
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
    const total = s.tokens != null ? ' · ' + s.tokens.toLocaleString() + ' Token' : ''
    const cost = s.api_cents > 0 ? ' · API 约 ¥' + (s.api_cents / 100).toFixed(2) : ''
    scroll.innerHTML = `<label class="spaceField">对话模型<select id="pilotModel" aria-label="Pilot 模型"></select></label>
      <label class="spaceField">订阅保留 %<input id="pilotFloor" type="number" placeholder="不限" min="1" max="100" value="${esc(s.min_remaining_percent)}"></label>
      <label class="spaceField">操作权限<select id="pilotAccess"><option value="confirm">变更前确认</option><option value="read">只读</option></select></label>
      <small>${!api && s.project_floor ? '本项目至少保留 ' + s.project_floor + '% · ' : ''}累计 ${s.calls} 次请求${total}${cost}${s.usage_incomplete ? ' · 用量不完整' : ''}</small>`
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
      (context ? '<button class="subtle" data-pilot="settings">项目设置</button>' : '') +
        '<button class="primary" data-pilot="applyPrefs">保存</button>',
    )
    find('#pilotModel').onchange = () => {
      consent(destinations(data, [find('#pilotModel').value || inherit]))
    }
    feedback('模型变更对新对话生效')
  }
  function homepage() {
    const h = s.homepage
    const names = { activity: '项目动态', attention: '异常与待办', ideas: '智能建议', research: '研究前沿' }
    const notes = { ideas: 'Pilot 使用项目标题与进度', research: '仅向 arXiv 发送公开关键词' }
    scroll.innerHTML = `<div class="cnFeed">${Object.entries(names)
      .map(
        ([k, label]) =>
          `<label>${label}<small>${notes[k] || ''}</small><input type="checkbox" role="switch" data-feed-key="${k}"
        aria-label="${label}" ${h[k] ? 'checked' : ''}></label>`,
      )
      .join('')}</div>
      <label class="spaceField" id="feedTerms">公开关键词<input id="feedKeywords" value="${esc(h.keywords)}" maxlength="128" placeholder="如 Algebra, Fourier analysis"></label>
      <label class="spaceField">优先显示<select id="feedPriority">${Object.entries(names)
        .map(([k, label]) => `<option value="${k}" ${k === h.priority ? 'selected' : ''}>${label}</option>`)
        .join('')}</select></label>
      <div id="feedExternal"><label class="spaceField">更新频率<select id="feedHours">
        <option value="1">每小时</option><option value="6">每 6 小时</option><option value="24">每天</option><option value="168">每周</option>
      </select></label>
      <label class="spaceField">每日次数 / 类<input id="feedDaily" type="number" min="1" max="24" value="${h.daily}" required></label></div>`
    find('#feedHours').value = h.hours
    foot.insertAdjacentHTML('beforeend', '<button class="primary" data-action="homepage">保存</button>')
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
          ? '仅在主页更新，每条建议用 1 次模型请求。'
          : research
            ? '仅在主页检索，不调用模型。'
            : '仅使用本机记录',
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
    scroll.innerHTML = `${data.active ? '<label class="spaceField">系统连接<select id="cnActive" aria-label="系统连接"></select></label>' : ''}
      <label class="spaceField">默认模型<select id="cnDefault" aria-label="默认模型"></select></label>
      <div class="cnSection">角色模型</div>${Object.keys(roles)
        .map((k) => roleRow(ic, k))
        .join('')}`
    const active = find('#cnActive')
    if (active) {
      active.add(new Option('Codex', 'codex'))
      for (const c of data.connections) active.add(new Option(c.name, c.id))
      active.value = data.active
    }
    foot.insertAdjacentHTML('beforeend', '<button class="primary" data-action="defaults">保存</button>')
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
      ? destinations(data, [find('#cnDefault').value]) || '切换后，原项目需确认新连接。'
      : ''
    consent(warning)
    if (!warning) feedback('已创建项目保留原配置')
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
    const active = (id) => (id === data.active ? '<small class="cnActive">使用中</small>' : '')
    const status = { local: '跟随本机登录', managed: '已登录', 'signed-out': '未登录' }[data.codex_login]
    scroll.innerHTML =
      `<button class="cnConnection" data-action="account" ${status ? '' : 'disabled'}>${ic('agent', 17)}
      <span>Codex<small>${status || '本机订阅'}</small></span>${active('codex')}${status ? ic('next', 14) : ''}</button>` +
      data.connections
        .map(
          (c, i) => `<button class="cnConnection" data-edit="${i}">${ic('link', 17)}
      <span>${esc(c.name)}<small>${esc(new URL(c.base_url).host)} · ${c.has_key ? '密钥已保存' : '无密钥'}</small></span>
      ${active(c.id)}<small>${c.models.length} 个模型</small>${ic('next', 14)}</button>`,
        )
        .join('')
    if (data.active)
      foot.insertAdjacentHTML('beforeend', '<button class="subtle" data-tab="defaults">切换连接</button>')
    foot.insertAdjacentHTML('beforeend', '<button class="primary" data-action="new">添加连接</button>')
  }
  function account() {
    const local = data.codex_login === 'local',
      managed = data.codex_login === 'managed'
    scroll.innerHTML = `<div class="cnAccount">
      <div class="cnIdentity">${ic('agent', 19)}<strong>Codex</strong><small>${local ? '跟随本机登录' : managed ? '已登录' : '未登录'}</small></div>
      <p>凭证保存在本机 Tenon 后台。切换账号对所有项目生效。</p>
      <div class="cnLogin" role="status"></div>
      <div class="cnActions"><button data-action="login" class="primary">${managed ? '切换账号' : '浏览器登录'}</button>
      <button data-action="device" class="subtle">设备码登录</button></div></div>`
    foot.insertAdjacentHTML(
      'beforeend',
      `${managed ? '<button class="subtle" data-action="codex_logout">退出登录</button>' : ''}
      ${!local ? '<button class="subtle" data-action="codex_local">跟随本机</button>' : ''}
      <button class="subtle" data-action="cancel">返回</button>`,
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
    target.textContent = '正在启动授权…'
    foot.querySelectorAll('[data-action^=codex_]').forEach((b) => (b.hidden = true))
    foot.querySelector('[data-action=cancel]').textContent = '取消登录'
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
        if (status.status === 'failed') throw Error(status.error || '登录失败，请重试')
        if (status.status === 'complete') {
          const view = await call('list')
          if (job !== login || !alive()) return
          login = null
          apply(view)
          render(tab)
          feedback('已登录')
          return
        }
        if (status.status === 'waiting' && !target.querySelector('a')) {
          const url = new URL(status.url)
          if (url.origin !== 'https://auth.openai.com') throw Error('授权地址无效')
          target.innerHTML = `${status.code ? '<strong>' + esc(status.code) + '</strong>' : ''}
            <a target="_blank" rel="noopener noreferrer">打开 OpenAI 授权页 ${ic('next', 14)}</a>
            <small>等待授权 · 完成后自动更新</small>`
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
    scroll.innerHTML = `<label class="spaceField">接口类型<select id="cnProvider" ${id ? 'disabled' : ''}><option value="deepseek">DeepSeek</option>
      ${data.active ? '<option value="opencode-go">OpenCode Go · 订阅</option>' : ''}
      <option value="openai">OpenAI 兼容</option></select></label>
      <label class="spaceField">名称<input id="cnName" maxlength="64" value="${esc(name)}" placeholder="连接名称"></label>
      <label class="spaceField">Base URL<input id="cnUrl" type="url" value="${esc(base_url)}" placeholder="https://…/v1" autocomplete="off" spellcheck="false"></label>
      <label class="spaceField">API Key<input id="cnKey" type="password" autocomplete="new-password" maxlength="4096" spellcheck="false"
        placeholder="${has_key ? '已保存，留空不变' : '仅保存在系统钥匙串'}"></label>
      <div class="cnPair"><label>并发<input id="cnLimit" type="number" min="1" value="${limit}"></label>
      <label><input type="checkbox" id="cnStream" ${stream ? 'checked' : ''}>流式响应</label></div>
      <div class="cnSection">模型<button class="subtle" data-action="test">获取列表</button>
      <button class="subtle" data-action="add">添加模型</button></div>
      <div id="cnModels"></div>`
    find('#cnProvider').value = provider
    find('#cnUrl').readOnly = !!id || provider !== 'openai'
    for (const m of models.length ? models : [{}]) addModel(m)
    foot.insertAdjacentHTML(
      'beforeend',
      `${id ? '<button class="subtle" data-action="delete">删除</button>' : ''}
      <button class="subtle" data-action="cancel">取消</button><button class="primary" data-action="save">保存</button>`,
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
      placeholder="${price ? '未设' : '默认'}" value="${esc(m[key])}"></label>`
    find('#cnModels').insertAdjacentHTML(
      'beforeend',
      `<div class="cnModel">
      <div><input name="model" aria-label="模型 ID" spellcheck="false" placeholder="模型 ID" value="${esc(m.model)}">
      <button class="subtle" data-action="probe" title="发送一次小额测试请求">测试</button>
      <button class="icon" aria-label="移除模型" data-action="remove">${ic('close', 14)}</button></div>
      <details><summary>能力与价格${ic('down', 14)}</summary>
      <div class="cnPair"><select name="format" aria-label="响应格式"><option value="json">JSON</option>
      <option value="schema">JSON Schema</option><option value="text">文本</option></select>
      <label><input type="checkbox" name="images" ${m.images ? 'checked' : ''}>图片</label></div>
      <div>${input('context_window', '上下文')}${input('max_tokens', '最大输出')}</div>
      <small>支持的思考强度</small><div class="cnEfforts">${effortKeys.map((e) => `<label><input type="checkbox" name="effort" value="${e}" ${efforts.includes(e) ? 'checked' : ''}>${effortNames[e] || e}</label>`).join('')}</div>
      <small>价格 · 元 / 百万 Token</small><div>${Object.keys(prices)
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
    button.textContent = '确认' + button.textContent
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
      if (action === 'codex_logout' && !confirm(button, '移除本机 Tenon 的登录凭证。')) return
      if (action === 'codex_local' && !confirm(button, '改用本机 Codex 登录，移除 Tenon 的登录凭证。')) return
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
      if (action === 'delete' && !confirm(button, '删除后依赖此连接的项目将无法调用模型。')) return
      if (action === 'probe' && !confirm(button, '将发送一次测试请求，可能产生费用。')) return
      const body = { version: data.version }
      if (action === 'defaults') body.defaults = readDefaults()
      else if (action === 'delete') body.id = editing.id
      else if (['save', 'test', 'probe'].includes(action)) body.connection = connection(row)
      invalidate()
      pending = true
      const original = button.textContent
      button.textContent = ['probe', 'test'].includes(action) ? '连接中…' : '处理中…'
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
          feedback('已获取 ' + response.models.length + ' 个模型')
        } else if (action === 'probe') feedback('测试通过')
        else {
          apply(response)
          render(tab)
          feedback(action === 'delete' ? '已删除' : '已保存')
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
