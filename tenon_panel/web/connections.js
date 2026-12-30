import { t, metaLine, language, systemMessage, apiFetch } from './i18n.js'
import { accountParts } from './model.js'
import {
  installBusy,
  packageAction,
  packageControls,
  packageInfo,
  packageName,
  renderPackages,
  setupPrompt,
} from './packages.js'
import { roles, catalogOf, modelChoices, roleRow, effortNames, destinations, modelLabel } from './models.js'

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

const pages = {
  general: ['settings', t('通用', 'General')],
  connections: ['person', t('账号与模型', 'Accounts & models')],
  pilot: ['chat', t('对话助手', 'Pilot')],
  project: ['folder', t('项目设置', 'Project settings')],
  run: ['gauge', t('证明运行', 'Proof runs')],
  environment: ['terminal', t('本机环境', 'Environment')],
}
const appearanceTitle = t('外观', 'Appearance')
const modes = { system: t('随系统', 'System'), light: t('浅色', 'Light'), dark: t('深色', 'Dark') }
const palettes = {
  ocean: t('海蓝', 'Ocean'),
  pine: t('松青', 'Pine'),
  iris: t('紫藤', 'Iris'),
  clay: t('陶红', 'Clay'),
  custom: t('自定义', 'Custom'),
}
const parentPage = { defaults: 'connections', components: 'environment' }
const locationsTitle = t('安装位置与占用', 'Tool storage')
function storageSize(bytes) {
  if (!Number.isSafeInteger(bytes) || bytes < 0) return '—'
  const unit = bytes < 1024 ? 0 : bytes < 1024 ** 2 ? 1 : bytes < 1024 ** 3 ? 2 : 3
  return (
    (bytes / 1024 ** unit).toLocaleString(language, { maximumFractionDigits: 1 }) +
    ' ' +
    ['B', 'KiB', 'MiB', 'GiB'][unit]
  )
}
const profiles = {
  economy: [t('节省', 'Economy'), 1, 20],
  balanced: [t('均衡', 'Balanced'), 2, 60],
  performance: [t('高性能', 'Performance'), 4, 150],
}

export async function connectionSettings({
  ic,
  esc,
  post,
  modal,
  popup,
  projectPane,
  s,
  refresh,
  onboarding,
  view,
  toast,
  applyPilot,
  initialPage,
  feedbackButton,
}) {
  const call = (action, body) => post('/api/connections', { action, ...body })
  let data = catalogOf(await call('list')),
    editing = null,
    tab = '',
    pending = false,
    confirmation = ''
  popup(
    t('设置', 'Settings'),
    `<nav class="cnTabs" aria-label="${t('设置分类', 'Settings categories')}">
      ${Object.entries(pages)
        .filter(([key]) => key !== 'project' || projectPane)
        .map(
          ([key, [icon, name]]) =>
            `<button data-tab="${key}">${ic(icon, 17)}${name}${ic('next', 15)}</button>`,
        )
        .join('')}
    </nav><section class="cnScroll" aria-labelledby="cnTitle"></section>`,
    '<small role="status"></small>',
  )
  const find = (q) => modal.querySelector(q)
  const scroll = find('.cnScroll'),
    nav = find('.cnTabs'),
    lang = find('.settingsLanguage'),
    foot = find('.spaceFoot'),
    error = find('.spaceError')
  find('#pilotTitle').insertAdjacentHTML(
    'afterend',
    `<button class="icon cnBack" aria-label="${t('返回', 'Back')}">${ic('prev', 18)}</button>
     <h3 id="cnTitle" tabindex="-1"></h3><small role="status" class="cnSaved"></small>`,
  )
  const back = find('.cnBack'),
    title = find('#cnTitle'),
    saved = find('.cnSaved')
  const compact = matchMedia('(max-width: 650px)')
  const showList = (list) => nav.classList.toggle('cnList', list)
  lang?.remove()
  showList(compact.matches)
  let epoch = 0,
    pollTimer,
    saveTimer,
    writing
  const alive = () => modal.open && scroll.isConnected
  const key = () => scroll.querySelector('#cnKey')
  let login = null
  let refreshAppearance
  function clear() {
    if (refreshAppearance) {
      window.tenonAppearance.preview(null)
      refreshAppearance = null
    }
    if (projectPane?.parentNode === scroll) {
      projectPane.close()
      document.body.append(projectPane)
    }
    ++epoch
    clearTimeout(pollTimer)
    clearTimeout(saveTimer)
    saved.textContent = ''
    scroll.querySelectorAll('.cnLocation').forEach((row) => row.remove())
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
    const section = editing ? 'connections' : parentPage[tab] || tab
    for (const b of nav.querySelectorAll('button')) {
      b.setAttribute('aria-pressed', section === b.dataset.tab)
      b.disabled = !!editing
    }
    back.classList.toggle('nested', section !== tab || !!editing)
    title.textContent = editing
      ? editing.provider === 'codex'
        ? 'Codex'
        : editing.id
          ? t('编辑连接', 'Edit connection')
          : t('添加连接', 'Add connection')
      : tab === 'components'
        ? locationsTitle
        : tab === 'defaults'
          ? t('模型分配', 'Model defaults')
          : pages[tab][1]
    scroll.dataset.page = editing ? 'edit' : tab
    scroll.scrollTop = 0
    foot.innerHTML = '<small role="status"></small>'
    if (tab === 'project') {
      scroll.replaceChildren(projectPane)
      projectPane.show()
      saved.textContent = projectPane.querySelector('.budgetBar span').textContent
    }
    if (tab === 'general') general()
    if (tab === 'run') runs()
    if (tab === 'environment') environment()
    if (tab === 'components') components()
    if (tab === 'pilot') pilot()
    if (tab === 'defaults') defaults()
    if (tab === 'connections') {
      if (!editing) connections()
      else if (editing.provider === 'codex') account()
      else editor()
    }
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      scroll.animate(
        [
          { opacity: 0.55, translate: '0 3px' },
          { opacity: 1, translate: 'none' },
        ],
        { duration: 155, easing: 'ease-out' },
      )
  }
  const copyLabel = t('复制路径', 'Copy path')
  function bindLocation(row, path) {
    const at = epoch
    const label = row.querySelector('bdi')
    const button = row.querySelector('button')
    label.textContent = path
    button.disabled = false
    button.onclick = async () => {
      let notice = t('已复制', 'Copied')
      try {
        await navigator.clipboard.writeText(path)
      } catch {
        if (!label.isConnected) return
        window.getSelection()?.selectAllChildren(label)
        notice = t('请手动复制', 'Copy manually')
      }
      if (at !== epoch || !alive()) return
      clearTimeout(saveTimer)
      saved.textContent = notice
      saveTimer = setTimeout(() => (saved.textContent = ''), 2200)
    }
  }
  function appearance(section) {
    const prefs = window.tenonAppearance
    let draft = prefs.current()
    const custom = typeof prefs.color === 'function'
    const group = (name, label, choices) => `<div class="cnLookRow" role="group" aria-labelledby="cn-${name}">
      <span id="cn-${name}">${label}</span>
      <div class="${name === 'mode' ? 'cnModes' : 'cnPalettes'}">
        ${Object.entries(choices)
          .filter(([id]) => id !== 'custom' || custom)
          .map(
            ([id, text]) =>
              `<button type="button" data-${name}="${id}" title="${text}">${name === 'palette' ? `<i>${ic('tick', 14)}</i>` : ''}${text}</button>`,
          )
          .join('')}
      </div></div>`
    section.innerHTML = `<h4 tabindex="-1" id="cnLookTitle">${appearanceTitle}</h4>
      ${group('mode', t('明暗模式', 'Mode'), modes)}
      ${group('palette', t('主题色', 'Color'), palettes)}
      <div class="cnCustom" hidden>
        <div class="cnTint">
          <input type="color" aria-label="${t('选择主色', 'Choose accent color')}">
          <input type="text" spellcheck="false" autocomplete="off" maxlength="36" placeholder="HEX / RGB" aria-label="${t('HEX 或 RGB 色值', 'HEX or RGB color')}" aria-describedby="cnTintError">
          <button type="button" class="subtle" data-favorite></button>
        </div>
        <small id="cnTintError" role="alert" hidden>${t('请输入有效色值，如 #4169E1 或 rgb(65, 105, 225)。', 'Enter a color such as #4169E1 or rgb(65, 105, 225).')}</small>
        <div class="cnFavoriteList" role="group" aria-label="${t('常用色', 'Favorite colors')}"></div>
      </div>
      <label class="cnLine cnMotion"><span>${t('首页动效', 'Home animation')}<small>${t('已按系统设置减少动态效果', 'Reduced motion is on')}</small></span><input type="checkbox"></label>`
    const get = (q) => section.querySelector(q)
    const panel = get('.cnCustom'),
      picker = get('input[type=color]'),
      input = get('input[type=text]'),
      star = get('[data-favorite]'),
      favorites = get('.cnFavoriteList'),
      hint = get('#cnTintError')
    const choices = section.querySelectorAll('[data-mode], [data-palette]')
    const motion = get('.cnMotion input')
    const actions = document.createElement('div')
    actions.className = 'cnLookActions'
    actions.innerHTML = `<button class="secondary" type="button">${t('取消', 'Cancel')}</button>
       <button class="primary" type="button">${t('保存', 'Save')}</button>`
    section.append(actions)
    const [cancel, save] = actions.querySelectorAll('button')
    let dirty = false
    function update(typing = false) {
      const customized = draft.palette === 'custom'
      const invalid = typing && !prefs.color(input.value)
      panel.hidden = !customized
      hint.hidden = !invalid
      input.setAttribute('aria-invalid', String(invalid))
      if (custom) {
        if (!typing) input.value = draft.custom.toUpperCase()
        picker.value = draft.custom
        star.disabled = invalid
        const has = draft.favorites.includes(draft.custom)
        star.textContent = has ? t('移除常用', 'Remove') : t('加入常用', 'Add favorite')
        star.setAttribute('aria-pressed', String(has))
        get('[data-palette=custom]').style.setProperty('--tint', draft.custom)
        if (favorites.dataset.values !== draft.favorites.join(',')) {
          favorites.dataset.values = draft.favorites.join(',')
          favorites.replaceChildren(
            ...draft.favorites.map((color) => {
              const b = document.createElement('button')
              b.type = 'button'
              b.title = color.toUpperCase()
              b.style.backgroundColor = color
              b.setAttribute('aria-label', b.title)
              b.onclick = () => {
                draft.custom = color
                update()
              }
              return b
            }),
          )
        }
        for (const b of favorites.children)
          b.setAttribute('aria-pressed', String(b.title === draft.custom.toUpperCase()))
      }
      for (const b of choices)
        b.setAttribute(
          'aria-pressed',
          String(b.dataset.mode === draft.mode || b.dataset.palette === draft.palette),
        )
      motion.checked = draft.motion
      dirty = JSON.stringify(draft) !== JSON.stringify(prefs.current())
      prefs.preview(dirty ? draft : null)
      actions.hidden = !dirty && !invalid
      save.disabled = invalid || !dirty
      saved.textContent = dirty ? t('预览中', 'Preview') : ''
      error.textContent = ''
    }
    for (const b of choices)
      b.onclick = () => {
        if (b.dataset.mode) draft.mode = b.dataset.mode
        else draft.palette = b.dataset.palette
        update()
      }
    motion.onchange = () => {
      draft.motion = motion.checked
      update()
    }
    picker.oninput = () => {
      draft.custom = picker.value
      update()
    }
    input.oninput = () => {
      const value = prefs.color(input.value)
      if (value) draft.custom = value
      update(true)
    }
    star.onclick = () => {
      draft.favorites = draft.favorites.includes(draft.custom)
        ? draft.favorites.filter((v) => v !== draft.custom)
        : [...draft.favorites, draft.custom]
      update()
    }
    cancel.onclick = () => {
      draft = prefs.current()
      update()
      get('h4').focus({ preventScroll: true })
    }
    save.onclick = () => {
      try {
        prefs.save(draft)
      } catch {
        error.textContent = t(
          '无法保存外观，请允许本地存储或取消预览。',
          'Allow local storage to save, or cancel the preview.',
        )
        return
      }
      update()
      saved.textContent = t('已保存', 'Saved')
      get('h4').focus({ preventScroll: true })
    }
    refreshAppearance = () => {
      if (!dirty && hint.hidden) draft = prefs.current()
      update(!hint.hidden)
    }
    update()
  }
  async function general() {
    scroll.innerHTML = `<div class="cnLine cnLanguage"><span>${t('语言', 'Language')}<small>${t('界面和新项目', 'Interface and new projects')}</small></span></div>
      ${window.tenonAppearance ? '<section class="cnLook" aria-labelledby="cnLookTitle"></section>' : ''}
      <button class="cnLine" data-tg="manage">${t('示例项目', 'Examples')}${ic('next', 16)}</button>`
    if (lang) find('.cnLanguage').append(lang)
    if (window.tenonAppearance) appearance(find('.cnLook'))
    if (feedbackButton) scroll.append(feedbackButton)
    if (!onboarding || view().preview || view().needsSetup) return
    const at = epoch
    scroll.insertAdjacentHTML(
      'beforeend',
      `<div class="cnLine cnLocation">
      <span>${t('工作区位置', 'Workspace location')}<bdi dir="ltr">…</bdi></span>
      <button class="icon" disabled title="${copyLabel}" aria-label="${copyLabel}">${ic('copy', 16)}</button>
    </div>`,
    )
    const row = find('.cnLocation')
    try {
      const { path } = await post('/api/setup', { action: 'workspace_location' })
      if (at !== epoch || !alive()) return
      if (!path) return row.remove()
      bindLocation(row, path)
    } catch {
      if (at === epoch && alive())
        row.querySelector('bdi').textContent = t('无法读取路径', 'Location unavailable')
    }
  }
  // Serialize edits so that a later field always wins, including when two
  // changes happen before the first HTTP response. Never post unrelated fields.
  function persist(save) {
    const at = epoch
    clearTimeout(saveTimer)
    saved.textContent = t('保存中…', 'Saving…')
    scroll.setAttribute('aria-busy', 'true')
    error.textContent = ''
    const task = (writing = Promise.resolve(writing)
      .then(save)
      .then(() => {
        if (writing !== task || !alive() || at !== epoch) return
        saved.textContent = t('已保存', 'Saved')
        saveTimer = setTimeout(() => (saved.textContent = ''), 1800)
      })
      .catch((e) => {
        if (!alive() || at !== epoch || writing !== task) return toast(e.message)
        render(tab)
        error.textContent = e.message
      })
      .finally(() => {
        if (writing !== task) return
        scroll.removeAttribute('aria-busy')
        writing = null
      }))
  }
  function setupLink(label) {
    return `<a class="cnLine tgSetupLink" href="/?setup=1&lang=${language}">${label}${ic('next', 16)}</a>`
  }
  function hostLimits() {
    const box = scroll.querySelector('.cnHost')
    if (!box) return
    const at = epoch
    const current = () => alive() && at === epoch && box.isConnected
    const fields = [...box.querySelectorAll('[data-host]')]
    const note = box.querySelector('[role=status]')
    let revision, busy = false, request = 0
    const explain = {
      files: t('系统文件余量不足', 'Low system file capacity'),
      process: t('当前进程文件余量不足', 'This process is low on file descriptors'),
      recovering: t('资源恢复中，正在逐步放行', 'Resources recovering. Resuming gradually…'),
      nodes: t('文件系统资源紧张', 'File system pressure'),
      memory: t('内存压力较高', 'Memory pressure'),
      unknown: t('资源读数不全，已保守限流', 'Limited while readings are unavailable'),
    }
    function show(info) {
      revision = info.revision
      for (const field of fields) {
        if (field.dataset.host === 'model') {
          const count = info.model_max === 16 ? 16 : 8
          if (field.options.length !== count)
            field.replaceChildren(...Array.from({ length: count }, (_, i) => new Option(i + 1, i + 1)))
        }
        const value = String(info[field.dataset.host])
        if (field.value !== value) field.value = value
        field.disabled = false
      }
      const describe = (key, label) => {
        const count = info.waiting[key]
        const active = info.active[key]
        const cap = info[key + '_limit']
        const usage = esc(!cap || active > cap
          ? t(`运行中 ${active}`, `${active} active`)
          : `${active}/${cap}`)
        const limited = cap && active > cap ? t(`上限 ${cap}`, `limit ${cap}`) : ''
        const queue = count ? t(`排队 ${count}`, `${count} queued`) : ''
        return `<span class="cnUsage">${label} <b>${usage}</b>${limited ? ` <span>${esc(limited)}</span>` : ''}${queue ? ` <span>${esc(queue)}</span>` : ''}</span>`
      }
      const state = metaLine([
        explain[info.reason],
        !info.lean_limit && !info.model_limit ? t('暂缓新任务', 'New work on hold') : '',
        info.preparing ? t('正在准备环境', 'Preparing environment') : '',
      ])
      const summary = `${describe('lean', 'Lean')} ${describe('model', t('模型', 'Models'))}${state}`
      if (note.innerHTML !== summary) note.innerHTML = summary
    }
    function schedule() {
      if (current()) pollTimer = setTimeout(read, 3000)
    }
    async function read() {
      if (!current() || busy) return
      if (document.hidden) return schedule()
      const id = ++request
      try {
        const info = await post('/api/setup', { action: 'host_resources' })
        if (current() && id === request) show(info)
      } catch {
        if (!current() || id !== request) return
        note.textContent = t('暂时无法读取本机资源，将自动重试。', 'Resource status unavailable. Retrying…')
        for (const field of fields) field.disabled = true
      }
      if (id === request) schedule()
    }
    for (const field of fields) {
      field.onchange = () => {
        if (!current() || !revision || busy) return
        const settings = { revision }
        for (const item of fields) {
          settings[item.dataset.host] = Number(item.value)
          item.disabled = true
        }
        ++request
        busy = true
        clearTimeout(pollTimer)
        persist(async () => {
          const info = await post('/api/setup', { action: 'save_host_resources', settings })
          if (!current()) return
          busy = false
          show(info)
          schedule()
        })
      }
    }
    read()
  }
  function runs() {
    const { needsSetup, preview, prefs } = view()
    if (!onboarding || needsSetup || preview) {
      scroll.innerHTML = onboarding
        ? setupLink(t('完成初始配置', 'Finish setup'))
        : `<p>${t('运行偏好需要通过桌面启动器设置。', 'Open the desktop launcher to configure proof runs.')}</p>`
      return
    }
    const p = { preset: 'balanced', max_agents: 2, lean_slots: 0, max_turns: 60, ...prefs }
    const slots = (name, label) => {
      const options = name === 'lean_slots' ? [0, 1, 2, 3, 4, 5, 6, 7, 8] : [1, 2, 3, 4, 5, 6, 7, 8]
      return `<label class="spaceField">${label}<select data-pref="${name}" aria-label="${label}">${options
        .map(
          (n) => `<option value="${n}" ${n === p[name] ? 'selected' : ''}>${n || t('自动', 'Auto')}</option>`,
        )
        .join('')}</select></label>`
    }
    const host = (name, label) =>
      `<label class="spaceField">${label}<select data-host="${name}" aria-label="${label}" disabled>${[0,1,2,3,4,5,6,7,8]
        .filter((n) => n || name === 'lean')
        .map((n) => `<option value="${n}">${n || t('自动', 'Auto')}</option>`)
        .join('')}</select></label>`
    const limits = view().hostResources ? `<section class="cnHost">
      <div class="cnScope">${t('本机共享资源', 'Shared resources on this Mac')}</div>
      ${host('lean', t('Lean 总并发上限', 'Lean job limit'))}
      ${host('model', t('模型总并发上限', 'Model request limit'))}
      <div class="cnHostState" role="status" aria-atomic="true">${t('正在读取…', 'Loading…')}</div>
      <p>${t('数字表示用量和上限。支持此设置的面板跨项目共享额度。环境逐个准备，资源紧张时自动降限或排队。', 'Usage and current limits are shared across compatible panels. Environments prepare one at a time. Resource pressure reduces limits or queues new work.')}</p>
    </section>` : ''
    scroll.innerHTML = `${limits}<div class="cnScope">${t('新项目默认值', 'Defaults for new projects')}</div>
      <div class="cnModes" role="group" aria-label="${t('运行模式', 'Run mode')}">${Object.entries(profiles)
        .map(
          ([key, [name]]) =>
            `<button data-profile="${key}" aria-pressed="${p.preset === key}">${name}</button>`,
        )
        .join('')}</div>
      ${slots('max_agents', t('模型并发', 'Model slots'))}
      ${slots('lean_slots', t('Lean 并发', 'Lean slots'))}
      <label class="spaceField">${t('每个项目的请求上限', 'Requests per project')}<input data-pref="max_turns" type="number" inputmode="numeric" required min="1" max="1000000" value="${esc(p.max_turns)}"></label>`
    if (limits) hostLimits()
    const save = () => {
      const prefs = { ...p }
      persist(async () => {
        const result = await post('/api/setup', { action: 'save_preferences', prefs })
        refresh(data, result.prefs)
      })
    }
    for (const field of scroll.querySelectorAll('[data-pref]')) {
      field.onchange = () => {
        if (!field.reportValidity()) {
          field.value = p[field.dataset.pref]
          return
        }
        p[field.dataset.pref] = Number(field.value)
        save()
      }
    }
    for (const button of scroll.querySelectorAll('[data-profile]')) {
      button.onclick = () => {
        p.preset = button.dataset.profile
        const [, agents, turns] = profiles[p.preset]
        Object.assign(p, { max_agents: agents, lean_slots: 0, max_turns: turns })
        for (const field of scroll.querySelectorAll('[data-pref]')) field.value = p[field.dataset.pref]
        for (const b of scroll.querySelectorAll('[data-profile]'))
          b.setAttribute('aria-pressed', b === button)
        save()
      }
    }
  }
  function environment() {
    if (!onboarding) {
      scroll.innerHTML = `<p>${t('通过桌面启动器检查环境。', 'Open the desktop launcher to check local tools.')}</p>`
      return
    }
    const at = epoch
    const current = () => at === epoch && alive()
    scroll.innerHTML = '<div id="packages" class="cnTools" aria-live="polite"></div>'
    const list = find('#packages')
    const actions = foot.querySelector('small')
    const check = `<button class="subtle cnCheck" data-do="check">${t('重新检测', 'Check again')}</button>`
    let env,
      updating = false,
      requestId = 0
    function controls() {
      let locations = find('[data-tab=components]')
      if (env?.maintenance === true && !view().preview && !view().needsSetup) {
        if (!locations) {
          scroll.insertAdjacentHTML(
            'beforeend',
            `<button class="cnLine" data-tab="components">${locationsTitle}${ic('next', 16)}</button>`,
          )
          locations = find('[data-tab=components]')
        }
        locations.disabled = env.busy || !env.checked
      } else locations?.remove()
      const html = packageControls(env) || (env?.busy ? '' : check)
      if (actions.dataset.render !== html) {
        actions.innerHTML = html
        actions.dataset.render = html
      }
    }
    async function update(body) {
      clearTimeout(pollTimer)
      const request = ++requestId
      updating = body.action !== 'state'
      error.textContent = ''
      try {
        const state = await post('/api/setup', body)
        if (request !== requestId) return
        if (state.error === 'busy') throw new Error(installBusy)
        if (current() || body.keys?.includes('mathlib')) view().watchMathlib(state)
        if (!current()) return
        if (!state.busy && !state.checked && !env && body.action === 'state') {
          env = state
          return await update({ action: 'check' })
        }
        env = state
        renderPackages(list, env)
        controls()
        if (env.busy) pollTimer = setTimeout(() => update({ action: 'state' }), 450)
      } catch (err) {
        if (!current() || request !== requestId) return
        error.textContent = err.message
        env = null
        list.replaceChildren()
        controls()
      } finally {
        if (request === requestId) updating = false
      }
    }
    list.onclick = actions.onclick = async (event) => {
      const button = event.target.closest('[data-do]')
      if (!button || button.disabled || !current()) return
      // A polling request must never swallow a pause or cancellation.
      if (updating) return
      const body = await packageAction(button.dataset.do, env)
      if (!body || !current()) return
      button.disabled = true
      try {
        await update(body)
      } finally {
        if (button.isConnected) button.disabled = false
      }
    }
    renderPackages(list)
    update({ action: 'state' })
  }
  function components() {
    const at = epoch
    const current = () => at === epoch && alive()
    const refreshLabel = t('刷新', 'Refresh')
    const cleanupLabel = t('清理缓存', 'Clear cache')
    scroll.replaceChildren()
    foot.insertAdjacentHTML(
      'beforeend',
      `
      <button class="icon" data-cache="refresh" title="${refreshLabel}" aria-label="${refreshLabel}">${ic('regenerate', 16)}</button>
      <button class="subtle" data-cache="clear" disabled>${cleanupLabel}</button>`,
    )
    const scan = find('[data-cache=refresh]')
    const cleanup = find('[data-cache=clear]')
    let cache
    function renderLocations(items) {
      scroll.replaceChildren()
      for (const [key, item] of Object.entries(items)) {
        const name = esc(packageName(key))
        const copy = item.path
          ? `<button class="icon" title="${copyLabel}" aria-label="${copyLabel} ${name}">${ic('copy', 16)}</button>`
          : ''
        const info = packageInfo(item) || t('未安装', 'Not installed')
        scroll.insertAdjacentHTML(
          'beforeend',
          `<div class="cnLine cnLocation cnTool">
          <span>${name} <small>${info}</small></span>
          <small title="${t('文件大小', 'File size')}">${storageSize(item.bytes)}</small>
          ${copy ? '<bdi dir="ltr"></bdi>' + copy : ''}
        </div>`,
        )
        if (item.path) bindLocation(scroll.lastElementChild, item.path)
      }
    }
    async function update(clean = false) {
      scan.disabled = cleanup.disabled = true
      error.textContent = ''
      let completed = ''
      try {
        if (clean) {
          feedback(t('正在清理…', 'Clearing cache…'))
          const result = await post('/api/setup', { action: 'cleanup', token: cache.token })
          if (!current()) return
          if (result.error || !Number.isSafeInteger(result.removed))
            throw new Error(result.error || 'cleanup')
          completed = t(
            `已清理 ${result.removed} 项缓存`,
            `Removed ${result.removed} cache ${result.removed === 1 ? 'item' : 'items'}`,
          )
        }
        if (!scroll.childElementCount) scroll.innerHTML = '<div class="spinner" aria-hidden="true"></div>'
        feedback(completed || t('正在统计占用…', 'Checking storage…'))
        const result = await post('/api/setup', { action: 'components' })
        if (!current()) return
        if (result.error || !result.components || !result.cache) throw new Error(result.error)
        renderLocations(result.components)
        cache = result.cache
        const bytes = storageSize(cache.bytes)
        cleanup.disabled = !cache.token || !cache.count
        feedback(
          cache.count
            ? t(`可清理 ${bytes}`, `${bytes} reclaimable`)
            : completed || t('暂无可清理缓存', 'No cache to clear'),
        )
      } catch (e) {
        if (!current()) return
        scroll.querySelector('.spinner')?.remove()
        feedback(completed)
        error.textContent =
          {
            busy: t('组件正在使用，稍后请刷新。', 'Components in use. Refresh in a moment.'),
            stale: t('缓存已变化，请刷新后重新确认。', 'Cache changed. Refresh and confirm again.'),
            cleanup: t('清理未完成，请刷新后重试。', 'Cleanup incomplete. Refresh and try again.'),
          }[e.message] ||
          t('暂时无法读取存储信息，请刷新重试。', 'Storage unavailable. Refresh to try again.')
      } finally {
        if (current()) scan.disabled = false
      }
    }
    scan.onclick = () => update()
    cleanup.onclick = async () => {
      const bytes = storageSize(cache.bytes)
      const approved = await setupPrompt(
        t(`清理 ${bytes} 缓存？`, `Clear ${bytes} of cache?`),
        t(
          '仅移除不再使用的旧版独立核心和可重新下载的缓存。保留当前组件、项目和对话。',
          'Removes unused managed Core versions and replaceable downloads. Keeps current components, projects and chats.',
        ),
        cleanupLabel,
      )
      if (approved && current()) update(true)
    }
    update()
  }
  const sameCodex = (model) => data.active === 'codex' && model && !model.startsWith('api:')
  let pilotStale = false
  async function pilot() {
    if (pilotStale) {
      const at = epoch
      scroll.replaceChildren()
      try {
        const { settings } = await applyPilot({})
        if (!alive() || at !== epoch) return
        Object.assign(s, settings)
        pilotStale = false
      } catch (e) {
        if (alive() && at === epoch) error.textContent = e.message
        return
      }
    }
    const run = view().run
    const reviewOnly = run?.models?.mismatch && ['completed', 'stopped'].includes(run.state)
    const total = s.tokens != null ? ' ' + s.tokens.toLocaleString() + t(' Token', ' tokens') : ''
    const cost = s.api_cents > 0 ? t(' API 约 ¥', ' API ≈ ¥') + (s.api_cents / 100).toFixed(2) : ''
    scroll.innerHTML = `<label class="spaceField"><span>${t('对话模型', 'Chat model')}<small>${t('用于新对话', 'New chats')}</small></span><select id="pilotModel" aria-label="${t('对话模型', 'Pilot model')}"></select></label>
      ${s.session_model ? `<label class="spaceField"><span>${t('当前对话', 'This chat')}<small>${s.transfer ? t('切换到当前连接', 'Switch to active connection') : s.session_editable ? t('下次发送生效', 'Next message') : t('已绑定', 'Pinned')}</small></span><select id="threadModel" aria-label="${t('当前对话模型', 'Current chat model')}"></select></label>` : ''}
      <label class="spaceField">${reviewOnly ? t('跨连接分析', 'Project review') : t('操作权限', 'Permissions')}<select id="pilotAccess"><option value="confirm">${t('变更前确认', 'Confirm changes')}</option><option value="read">${t('只读', 'Read-only')}</option></select></label>
      <label class="spaceField"><span>${t('订阅保留 %', 'Reserve %')}${s.project_floor ? `<small>${t('本项目至少保留 ', 'Project minimum ')}${s.project_floor}%</small>` : ''}</span><input id="pilotFloor" type="number" placeholder="${t('不限', 'No limit')}" min="1" max="100" value="${esc(s.min_remaining_percent)}"></label>
      <div class="cnLine"><span>${t('累计用量', 'Total usage')}</span><small>${s.calls.toLocaleString()} ${t('次请求', s.calls === 1 ? 'request' : 'requests')}${total}${cost}${s.usage_incomplete ? t(' 用量不完整', ' Incomplete usage') : ''}</small></div>
`
    const access = find('#pilotAccess'),
      floor = find('#pilotFloor'),
      picker = find('#pilotModel')
    access.value = reviewOnly ? 'read' : s.access || 'confirm'
    access.disabled = !!reviewOnly
    floor.closest('label').hidden = !data.subscription
    const d = data.defaults,
      inherit = d.roles.pilot || d.model
    modelChoices(
      picker,
      data,
      inherit,
      s.model_override,
      s.effort_override ?? (!s.model_override ? d.efforts.pilot : null),
    )
    const save = (fields) =>
      persist(async () => {
        const { settings } = await applyPilot(fields)
        Object.assign(s, settings)
        if (fields.transfer && thread?.isConnected) {
          thread.closest('label').querySelector('small').textContent = t('下次发送生效', 'Next message')
          refresh(data)
        }
      })
    access.onchange = () => save({ access: access.value })
    floor.onchange = () => {
      if (!floor.reportValidity()) {
        floor.value = s.min_remaining_percent ?? ''
        return
      }
      save({ min_remaining_percent: floor.value === '' ? null : Number(floor.value) })
    }
    const thread = find('#threadModel')
    if (thread) {
      modelChoices(thread, data, false, s.session_model, s.session_effort)
      thread.disabled =
        !s.transfer &&
        (!s.session_editable || (!sameCodex(s.session_model) && !data.choices.includes(s.session_model)))
    }
    let staged = {}
    function assign(fields) {
      // One confirmation covers both choices, even if they were changed together.
      Object.assign(staged, fields)
      let message = destinations(data, [staged.model === null ? inherit : staged.model, staged.session_model])
      if (staged.session_model && s.transfer) {
        staged.transfer = s.transfer
        const endpoint = data.capabilities?.[staged.session_model]?.base_url
        const host = endpoint ? new URL(endpoint).host : 'Codex'
        message =
          t('继续时，', 'When you continue, ') +
          host +
          t(
            ' 可读取对话文字和允许的项目资料。旧附件和待确认操作不会转移。',
            ' can access chat text and permitted project data. Previous attachments and pending actions stay behind.',
          )
      }
      foot.innerHTML = '<small role="status"></small>'
      const commit = () => {
        const changes = staged
        staged = {}
        foot.innerHTML = '<small role="status"></small>'
        save(changes)
      }
      if (!message) return commit()
      foot.insertAdjacentHTML('beforeend', '<button class="primary cnSavePilot"></button>')
      consent(message)
      find('.cnSavePilot').onclick = commit
    }
    picker.onchange = () => assign({ model: picker.value || null, effort: picker.detailValue || null })
    if (thread)
      thread.onchange = () =>
        assign({ session_model: thread.value, session_effort: thread.detailValue || null })
  }
  function defaults() {
    scroll.innerHTML = `${data.active ? `<label class="spaceField">${t('系统连接', 'System connection')}<select id="cnActive" aria-label="${t('系统连接', 'System connection')}"></select></label>` : ''}
      <label class="spaceField">${t('默认模型', 'Default model')}<select id="cnDefault" aria-label="${t('默认模型', 'Default model')}"></select></label>
      <div class="cnSection">${t('角色模型', 'Role models')}
        <button type="button" class="subtle" data-action="codex_refresh">${ic('regenerate', 15)}${t('刷新模型', 'Refresh models')}</button></div>${Object.keys(
          roles,
        )
          .map((k) => roleRow(ic, k))
          .join('')}`
    const active = find('#cnActive')
    if (active) {
      const signedOut = data.codex_login === 'signed-out'
      const codex = new Option(signedOut ? t('Codex 未登录', 'Codex Signed out') : 'Codex', 'codex')
      codex.disabled = signedOut && data.active !== 'codex'
      active.add(codex)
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
  function showDefaults(draft) {
    const catalog = scoped(),
      d = draft || data.defaults
    const same = !!draft || catalog === data,
      model = same ? d.model : catalog.choices[0]
    find('[data-action=codex_refresh]').hidden =
      data.codex_login !== 'managed' || find('#cnActive')?.value !== 'codex'
    const levels = new Set(
      inputs()
        .filter((i) => !d.roles[i.dataset.role])
        .map((i) => d.efforts[i.dataset.role]),
    )
    const picker = find('#cnDefault')
    modelChoices(
      picker,
      catalog,
      false,
      model,
      draft ? picker.detailValue : same && levels.size === 1 ? [...levels][0] : null,
    )
    for (const input of inputs()) {
      const k = input.dataset.role
      modelChoices(input, catalog, model, same ? d.roles[k] : null, same ? d.efforts[k] : null)
    }
    defaultNote(draft && data.codex_choices.length)
  }
  function defaultNote(count) {
    const missing = !!scroll.querySelector(':is(#cnDefault, [data-role]) option:checked:disabled')
    find('[data-action=defaults]').disabled = missing
    const changed = find('#cnActive') && find('#cnActive').value !== data.active
    const warning = changed
      ? destinations(data, [find('#cnDefault').value]) ||
        t('切换后，原项目需确认新连接。', 'Existing projects will ask you to confirm the new connection.')
      : ''
    consent(warning)
    const refreshed = count
      ? t('已刷新 ', 'Refreshed ') + count + t(' 个模型', count === 1 ? ' model' : ' models')
      : ''
    const note = missing ? t('请重选未列出的模型', 'Replace unlisted models before saving') : warning
    feedback(
      [refreshed, note].filter(Boolean).join(' ') ||
        t('已创建项目保留原配置', 'Existing projects keep their settings'),
    )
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
  // Identity is local to this settings dialog. Avoid querying Codex while
  // using unrelated tabs, and discard responses after a session switch.
  let lookup
  async function accountLabel() {
    const label = find('.cnEmail')
    if (!label || !onboarding || data.codex_login !== 'managed') return
    const version = data.version
    if (lookup?.version !== version)
      lookup = { version, result: post('/api/setup', { action: 'identity', version }).catch(() => null) }
    const identity = await lookup.result
    if (!alive() || !label.isConnected || version !== data.version || !identity?.email) return
    label.textContent = identity.email
    if (label.closest('.cnConnection')) label.title = identity.email
    label.hidden = false
  }
  function keyStatus(c) {
    if (c.revoked) return t('已撤销', 'Revoked')
    if (c.storage === 'session')
      return c.has_key ? t('临时密钥', 'Session key') : t('待输入密钥', 'Key required')
    return c.has_key ? t('密钥已保存', 'Key saved') : t('无密钥', 'No key')
  }
  function codexStatus() {
    if (data.codex_login !== 'managed') return t('未登录', 'Signed out')
    const code = data.active === 'codex' && accountParts(data.next_account).code
    return metaLine([t('已登录', 'Signed in'), code])
  }
  function connections() {
    const active = (id) =>
      id === data.active ? `<small class="cnActive">${t('使用中', 'Active')}</small>` : ''
    scroll.innerHTML =
      `<button class="cnConnection" data-action="account">${ic('agent', 17)}
      <span>Codex<small class="cnEmail" hidden></small><small class="cnSession">${codexStatus()}</small></span>${data.codex_login === 'managed' ? active('codex') : ''}${ic('next', 14)}</button>` +
      data.connections
        .map(
          (c, i) => `<button class="cnConnection" data-edit="${i}">${ic('link', 17)}
      <span>${esc(c.name)}<small>${metaLine([new URL(c.base_url).host, keyStatus(c), c.id === data.active && accountParts(data.next_account).code])}</small></span>
      ${active(c.id)}<small>${c.models.length} ${t('个模型', c.models.length === 1 ? 'model' : 'models')}</small>${ic('next', 14)}</button>`,
        )
        .join('')
    accountLabel()
    scroll.insertAdjacentHTML(
      'beforeend',
      `<button class="cnLine" data-tab="defaults">${t('默认与角色模型', 'Model defaults')}<small>${esc(modelLabel(data, data.defaults.model))}</small>${ic('next', 16)}</button>`,
    )
    foot.insertAdjacentHTML(
      'beforeend',
      `<button class="primary" data-action="new">${t('添加连接', 'Add connection')}</button>`,
    )
  }
  function account() {
    const managed = data.codex_login === 'managed'
    scroll.innerHTML = `<div class="cnAccount">
      <div class="cnIdentity">${ic('agent', 19)}<strong>Codex</strong><bdi class="cnEmail" hidden></bdi><small>${codexStatus()}</small></div>
      <p>${managed ? t('Tenon 与 Codex App 分开保存对话。切换账号对所有项目生效。', 'Tenon keeps its chats separate from the Codex app. Switching accounts affects all projects.') : t('请在 Tenon 中单独登录。对话与 Codex App 分开保存。', 'Sign in for Tenon. Chats stay separate from the Codex app.')}</p>
      <div class="cnLogin" role="status"></div>
      <div class="cnActions"><button data-action="login" class="primary">${managed ? t('切换账号', 'Switch account') : t('浏览器登录', 'Browser sign-in')}</button>
      <button data-action="device" class="subtle">${t('设备码登录', 'Device code')}</button></div></div>`
    accountLabel()
    foot.insertAdjacentHTML(
      'beforeend',
      `${managed ? `<button class="subtle" data-action="codex_logout">${t('退出登录', 'Sign out')}</button>` : ''}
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
            <small>${t('等待授权 完成后自动更新', 'Waiting for approval Updates automatically')}</small>`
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
    if (s.session_model) pilotStale = true
    data = catalogOf(response)
    if (!sameCodex(s.model_override) && !data.choices.includes(s.model_override)) {
      s.model_override = s.effort_override = null
      s.model = data.defaults.roles.pilot || data.defaults.model
    }
    refresh(data)
  }
  function editor() {
    const { id, provider, name, base_url, limit, stream, has_key, models } = editing
    scroll.innerHTML = `<label class="spaceField">${t('接口类型', 'Provider')}<select id="cnProvider" ${id ? 'disabled' : ''}><option value="deepseek">DeepSeek</option>
      ${data.active ? `<option value="opencode-go">${t('OpenCode Go 订阅', 'OpenCode Go Subscription')}</option>` : ''}
      <option value="openai">${t('OpenAI 兼容', 'OpenAI compatible')}</option></select></label>
      <label class="spaceField">${t('名称', 'Name')}<input id="cnName" maxlength="64" value="${esc(name)}" placeholder="${t('连接名称', 'Connection name')}"></label>
      <label class="spaceField">Base URL<input id="cnUrl" type="url" value="${esc(base_url)}" placeholder="https://…/v1" autocomplete="off" spellcheck="false"></label>
      <div class="spaceField cnSecret"><label for="cnKey">API Key</label>
        <input id="cnKey" type="password" autocomplete="new-password" maxlength="4096" spellcheck="false">
        <div class="cnKeyLabel"><div class="cnStorage" role="group" aria-label="${t('密钥保存方式', 'Key storage')}">
          <button type="button" data-storage="system">${ic('shield', 14)}${t('系统保存', 'System vault')}</button>
          <button type="button" data-storage="session" title="${t('仅当前进程和本次启动的任务可用', 'Available to this process and tasks it starts')}">${ic('clock', 14)}${t('仅本次', 'Session only')}</button>
        </div>
        ${has_key && editing.storage !== 'session' && data.key_store !== 'wincred' ? `<button class="subtle" data-action="authorize">${t('重新授权', 'Reauthorize')}</button>` : ''}
        ${has_key || (id && editing.storage === 'session' && !editing.revoked) ? `<button class="subtle" data-action="revoke">${t('撤销', 'Revoke')}</button>` : ''}</div></div>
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
    key().oninput = keyChanged
    for (const button of scroll.querySelectorAll('[data-storage]')) {
      button.onclick = () => {
        invalidate()
        selectStorage(button.dataset.storage)
      }
    }
    selectStorage(editing.storage || 'system')
    // A delayed focus could redirect the first keystroke from another field into the secret.
    key().focus({ preventScroll: true })
  }
  function selectStorage(mode) {
    const changed = mode !== (editing.storage || 'system')
    for (const button of scroll.querySelectorAll('[data-storage]'))
      button.setAttribute('aria-pressed', button.dataset.storage === mode)
    key().required =
      (changed && (editing.has_key || editing.storage === 'session')) ||
      editing.revoked ||
      (mode === 'session' && !editing.has_key) ||
      !!key().dataset.retry
    key().placeholder = editing.revoked
      ? t('已撤销，请输入新密钥', 'Revoked. Enter a new key')
      : !changed && editing.has_key && !key().dataset.retry
        ? mode === 'session'
          ? t('留空沿用临时密钥', 'Blank keeps session key')
          : t('已保存，留空不变', 'Blank keeps saved key')
        : mode === 'session'
          ? t('请输入临时密钥', 'Enter session key')
          : t('请输入密钥', 'Enter API key')
    keyChanged()
  }
  function keyChanged() {
    const entered = !!key().value.trim()
    const authorize = find('[data-action="authorize"]')
    if (authorize) authorize.disabled = entered || !!find('[data-storage="session"][aria-pressed="true"]')
    const revoke = find('[data-action="revoke"]')
    if (revoke) revoke.disabled = entered
    find('[data-action="save"]').disabled = key().required && !entered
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
      <small>${t('价格 元 / 百万 Token', 'Price in CNY per million tokens')}</small><div>${Object.keys(prices)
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
      storage: find('[data-storage][aria-pressed="true"]').dataset.storage,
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
  window.addEventListener(
    'storage',
    (event) => {
      if (!window.tenonAppearance || (event.key && event.key !== window.tenonAppearance.key)) return
      if (refreshAppearance) refreshAppearance()
    },
    opts,
  )
  compact.addEventListener(
    'change',
    () => {
      showList(false)
      if (!tab) render('general')
    },
    opts,
  )
  // A non-modal dialog nested in a modal can consume the first close request.
  scroll.addEventListener('keydown', (e) => {
    if (
      tab === 'project' &&
      e.key === 'Escape' &&
      !e.defaultPrevented &&
      !e.isComposing &&
      !find(':popover-open')
    ) {
      e.preventDefault()
      modal.close()
      return
    }
    if (e.key === 'Enter' && e.target.type === 'number' && ['run', 'pilot'].includes(tab)) e.target.blur()
  })
  scroll.addEventListener('input', invalidate)
  scroll.addEventListener('change', (e) => {
    const el = e.target
    if (el.id === 'cnProvider') {
      const preset = presets[el.value]
      find('#cnName').value = preset.name
      find('#cnUrl').value = preset.base_url
      find('#cnUrl').readOnly = el.value !== 'openai'
      key().value = ''
      keyChanged()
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
      if (projectPane?.contains(button)) return
      const { action, edit, tab: next } = button.dataset
      if (button === back || (next && !editing)) {
        if (writing) await writing
        if (!alive()) return
        if (button === back) {
          if (editing || parentPage[tab]) {
            render(editing ? 'connections' : parentPage[tab])
            return title.focus()
          }
          showList(true)
          return nav.querySelector('[aria-pressed=true]').focus()
        }
        showList(false)
        if (tab !== next) render(next)
        if (compact.matches || parentPage[next]) title.focus()
        return
      }
      if (edit != null) return render(tab, data.connections[edit])
      if (!action) return
      const row = button.closest('.cnModel')
      if (action === 'account') return render(tab, { provider: 'codex' })
      if (action === 'login' || action === 'device') return startLogin(action === 'device')
      if (
        action === 'codex_logout' &&
        !confirm(
          button,
          t('移除 Tenon 登录凭证，保留对话记录。', 'Remove Tenon credentials and keep chat history.'),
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
        action === 'revoke' &&
        !confirm(
          button,
          t(
            '撤销此连接的本机密钥，保留模型设置。在途请求可能完成。',
            'Remove local access and keep model settings. In-flight requests may finish.',
          ),
        )
      )
        return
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
      else if (['delete', 'authorize', 'revoke'].includes(action)) body.id = editing.id
      else if (['save', 'test', 'probe'].includes(action)) body.connection = connection(row)
      invalidate()
      pending = true
      const original = button.textContent
      const refreshing = action === 'codex_refresh'
      if (refreshing) {
        button.setAttribute('aria-busy', 'true')
        feedback(t('正在刷新模型…', 'Refreshing models…'))
      } else if (action === 'authorize') feedback(t('等待系统授权…', 'Waiting for system authorization…'))
      else if (action === 'revoke') feedback(t('正在撤销…', 'Revoking…'))
      else if (
        (action === 'save' && body.connection.key && body.connection.storage !== 'session') ||
        (action === 'delete' && editing.has_key && editing.storage !== 'session')
      )
        feedback(t('正在更新系统凭据…', 'Updating credentials…'))
      else
        button.textContent = ['probe', 'test'].includes(action)
          ? t('连接中…', 'Connecting…')
          : t('处理中…', 'Working…')
      const locked = [scroll, ...foot.querySelectorAll('button'), nav, back]
      for (const el of locked) el.inert = true
      try {
        const response = await call(action, body)
        if (!alive()) return
        if (refreshing) {
          const draft = readDefaults()
          apply(response)
          showDefaults(draft)
        } else if (action === 'authorize') {
          apply(response)
          feedback(t('已授权', 'Access granted'))
        } else if (action === 'test') {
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
          if (response.remove_failed)
            error.textContent = t(
              '已撤销本机访问。系统凭据未删除，请在系统中清理。',
              'Access revoked. Remove the remaining credential in your system vault.',
            )
          else
            feedback(
              {
                revoke: t('已撤销', 'Revoked'),
                delete: t('已删除', 'Deleted'),
                codex_logout: t('已退出登录', 'Signed out'),
              }[action] || t('已保存', 'Saved'),
            )
        }
      } catch (err) {
        if (!alive()) return
        feedback()
        if (action === 'save' && body.connection.key) {
          // A blank retry must not silently keep the previous key after a failed rotation.
          key().value = ''
          key().dataset.retry = 'true'
          key().required = true
          key().placeholder = t('请重新输入密钥', 'Re-enter API key')
          keyChanged()
        }
        error.textContent =
          body.connection?.key && err.message.includes(body.connection.key)
            ? t('请检查连接设置与本机钥匙串', 'Check the connection settings and local keychain.')
            : err.message
      } finally {
        pending = false
        for (const el of locked) el.inert = false
        if (button.isConnected) {
          if (refreshing) button.removeAttribute('aria-busy')
          else button.textContent = original
          button.focus({ preventScroll: true })
        }
      }
    },
    opts,
  )
  if (initialPage === 'credentials') {
    showList(false)
    render(
      'connections',
      data.active === 'codex' ? { provider: 'codex' } : data.connections.find((c) => c.id === data.active),
    )
  } else if (initialPage && initialPage !== 'components') {
    showList(false)
    render(initialPage === 'appearance' ? 'general' : initialPage)
    if (initialPage === 'appearance' && find('#cnLookTitle')) find('#cnLookTitle').focus()
    else title.focus()
  } else if (!compact.matches) render('general')
}
