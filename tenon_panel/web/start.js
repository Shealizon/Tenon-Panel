import './controls.js'
import { mathlibMeter, mathlibStages, renderMathlib, mathlibNotice } from './mathlib.js'
import { t, language, installLanguage, systemMessage } from './i18n.js'
const $ = (id) => document.getElementById(id)
const esc = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const icons = {
  close: 'M6 6l12 12M6 18 18 6',
  next: 'M9 5l7 7-7 7',
  tick: 'm5 12 4 4L19 6',
  alert: 'M12 3 2 21h20L12 3ZM12 9v5m0 3v1',
  mathlib: 'M12 6Q8 2 2 4v15q6-2 10 2 4-4 10-2V4q-6-2-10 2Zm0 0v15',
  check: 'm5 12 4 4L19 6',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  back: 'M20 12H4m6-6-6 6 6 6',
  preview: 'M4 3h16v18H4zM9 8l7 4-7 4z',
  arrowOut: 'M7 17 17 7M8 7h9v9',
  device:
    'M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm-2 15h20M9 8 6 11l3 3m6-6 3 3-3 3',
  refresh: 'M20 10a8 8 0 1 0-1 6m1-12v6h-6',
  pause: 'M8 5v14M16 5v14',
  resume: 'M6 4v16l14-8z',
}
const icon = (key, n = 18) =>
  `<svg aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24"><path d="${icons[key]}"/></svg>`
const btn = (key, label, cls = '', disabled = false) =>
  `<button type="button" data-do="${key}" class="${cls}" ${disabled ? 'disabled' : ''}>${label}</button>`
const options = (list, chosen) =>
  list
    .map(
      ([key, label]) =>
        `<option value="${esc(key)}" ${key === chosen ? 'selected' : ''}>${esc(label)}</option>`,
    )
    .join('')
const select = (id, list, value) =>
  `<select id="${id}"${id === 'model' ? ` aria-label="${t('默认模型', 'Default model')}"` : ''}>${options(list, value)}</select>`
const state = (s, type = '') => `<span class="state ${type}">${s}</span>`
const spin = `<i class="spinner"></i>`
const marks = { core: 'mark.svg', lean: 'lean.svg', codex: 'codex.png', mathlib: 'community.svg' }
const tiles = (k) =>
  `<div class="tile ${k}" aria-hidden="true">${k === 'elan' ? 'elan' : `<img src="/${marks[k]}" alt="">`}</div>`
const names = [t('准备环境', 'Environment'), t('连接账号', 'Account'), t('运行偏好', 'Preferences')]
const title = (name, desc) => `<h1 id="title" tabindex="-1">${name}</h1>${desc ? '<p>' + desc + '</p>' : ''}`
const stepBtn = () => btn('back', icon('back', 16) + t('上一步', 'Back'), 'back')
const need = t('继续', 'Continue')
const rows = {
  core: [
    'Tenon Core',
    t('管理证明任务、调度智能体和保存进度', 'Coordinates agents, proof tasks and checkpoints.'),
  ],
  elan: ['Elan', t('为不同项目管理 Lean 版本', 'Manages the Lean versions your projects use.')],
  lean: [
    'Lean 4 & Lake',
    t('在本机编译项目，核验每一步证明', 'Builds projects and checks each proof locally.'),
  ],
  codex: [
    'Codex',
    t('用 ChatGPT 账号连接对话助手和证明智能体', 'Connects Pilot and proof agents to your ChatGPT account.'),
  ],
  mathlib: [
    'Mathlib',
    t('可选，可在项目需要时下载', 'Optional library of formal mathematics. You can add it later.'),
  ],
}
let step = 0,
  env,
  account,
  route,
  model,
  attempt,
  timer,
  skipCodex = false,
  checking = false
let profile = { preset: 'balanced', max_agents: 2, lean_slots: 0, max_turns: 60 }
let effort = 'auto',
  notice,
  requestId = 0
const background = () => env?.current === 'mathlib' && env.verified && !required().length
function showDownload() {
  if (!step) {
    if ($('tgMathlib')) $('tgMathlib').hidden = true
    notice = null
    return
  }
  const row = env.rows.mathlib
  if (row.status === 'installing') notice ||= mathlibNotice(icon)
  notice?.(row, env.paused)
  if (row.status !== 'installing') notice = null
}
const error = (msg) => {
  $('notice').hidden = !msg
  $('notice').textContent = msg || ''
}
function mathlibPrompt() {
  const labels = {
    core: 'Tenon Core',
    elan: 'Elan',
    lean: 'Lean 4 & Lake',
    codex: 'Codex',
  }
  const blockers = required()
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog')
    dialog.className = 'setupDialog'
    const blocked = blockers.length
    const heading = blocked
      ? t('还不能准备 Mathlib', 'Mathlib is not ready yet')
      : t('准备 Mathlib', 'Prepare Mathlib')
    const body = blocked
      ? t(
          `请先准备 ${blockers.map((key) => labels[key]).join('、')}。完成后再添加 Mathlib。也可以选择使用 API，跳过 Codex。`,
          `Prepare ${blockers.map((key) => labels[key]).join(', ')} first. Then add Mathlib. You can skip Codex by using an API.`,
        )
      : t(
          '可能下载数 GB。可在后台安装，完成后将核验依赖版本和导入结果。',
          'Downloads several GB in the background and verifies dependencies and imports.',
        )
    dialog.innerHTML = `<div class="setupDialogHead"><h2>${heading}</h2><button type="button" class="icon" data-ml="cancel" aria-label="${t('关闭', 'Close')}">×</button></div><p>${body}</p><div class="setupDialogFoot">${blocked ? '' : `<button type="button" data-ml="cancel">${t('取消', 'Cancel')}</button>`}<button type="button" class="primary" data-ml="${blocked ? 'cancel' : 'confirm'}">${blocked ? t('知道了', 'Got it') : t('开始准备', 'Prepare')}</button></div>`
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      if (dialog.open) dialog.close()
      dialog.remove()
      resolve(value)
    }
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault()
      finish(false)
    })
    dialog.addEventListener('click', (event) => {
      const button = event.target.closest('[data-ml]')
      if (button) finish(button.dataset.ml === 'confirm')
    })
    document.body.append(dialog)
    dialog.showModal()
    dialog.querySelector('[data-ml="' + (blocked ? 'cancel' : 'confirm') + '"]')?.focus()
  })
}
async function post(path, data) {
  const res = await fetch('/api/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Tenon-Language': language },
    body: JSON.stringify(data),
  })
  const result = await res.json()
  if (!res.ok)
    throw Error(
      result.error === 'setup'
        ? t('请重试或检查本机环境', 'Check the local installation and retry.')
        : systemMessage(result.error) || t('未完成，请重试', 'Try again.'),
    )
  return result
}
const setup = (action, extra) => post('setup', { action, ...extra })
const connect = (action, extra) => post('connections', { action, ...extra })
const returnRun = new URLSearchParams(location.search).get('run')
const openWorkspace = (flags) => location.assign('/?' + new URLSearchParams({ lang: language, ...flags }))
function tabs() {
  $('steps').innerHTML = names
    .map(
      (name, i) =>
        (i ? `<i class="${i <= step ? 'lit' : ''}"></i>` : '') +
        `<button type="button" class="step ${step > i ? 'done' : ''}" data-do="step-${i}" ${step === i ? 'aria-current="step"' : ''} ${step <= i ? 'disabled' : ''} aria-label="${name}"><b>${step > i ? icon('check') : i + 1}</b><span>${name}</span></button>`,
    )
    .join('')
}
function move(i) {
  error('')
  cancelLogin()
  step = i
  tabs()
  $('page')
    .getAnimations()
    .forEach((a) => a.cancel())
  $('page').className = ''
  if (i === 0) environment()
  showDownload()
  if (i === 1) accountView()
  if (i === 2) settings()
  else if (i < 2 && !saved) saveDraft()
  requestAnimationFrame(() => {
    $('page').className = 'enter'
    $('title')?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  })
}
function required() {
  return ['core', 'elan', 'lean', ...(skipCodex ? [] : ['codex'])].filter(
    (k) => env.rows[k].status !== 'ready' && env.rows[k].code !== 'lean_check',
  )
}
const retryProof = t('重新核验', 'Retry verification')
const titles = {
  checksum: t('下载校验未通过，点击重新下载。', 'Integrity check failed. Download again.'),
  command: t('组件安装失败', 'Could not install component'),
  lean_check: t('Lean 示例核验失败', 'Lean proof check failed'),
  lean_install: t('Lean 工具链安装失败', 'Lean toolchain installation failed'),
  git: t('安装 Mathlib 需要 Git。', 'Install Git to add Mathlib.'),
  bundle: t(
    '当前为仅面板模式，请关联或安装 Tenon Core。',
    'Panel-only mode is active. Link or install Tenon Core.',
  ),
  version: t('需要匹配的 Tenon 核心。', 'A matching Tenon core is required.'),
  verify: t('请重新安装或检查工具链版本。', 'Check the toolchain version and reinstall.'),
  download: t('下载未完成，请确认网络连接后重试。', 'Check your connection and resume the download.'),
}
const reasons = {
  locked: t('文件被占用', 'File in use'),
  space: t('磁盘空间不足', 'Disk full'),
  access: t('无访问权限', 'Access denied'),
  network: t('下载连接失败', 'Download failed'),
}
const mb = (v) => (v / 1048576).toFixed(1) + ' MB'
function packageRow([key, [name, info]]) {
  const r = env?.rows[key] || { status: 'checking' }
  const busy = ['installing', 'verifying', 'unpacking'].includes(r.status)
  const mathlib = key === 'mathlib' && busy
  let action = ''
  const hints = r.version ? [esc(r.version)] : []
  if (r.source) {
    hints.push(
      r.source === 'managed'
        ? t('独立安装', 'Managed')
        : r.source === 'app'
          ? t('本机 App', 'Local app')
          : t('本机', 'Local'),
    )
  }
  if (r.status === 'ready' && hints.length) info = hints.join('  /  ')
  if (r.switch_failed) info += t('。切换失败，已保留原版本。', ' Switch failed. Previous version retained.')
  if (r.blocked_by?.length) {
    const names = r.blocked_by.map((key) => rows[key]?.[0] || key)
    info = t('等待 ' + names.join('、') + ' 准备完成', 'Waiting for required components')
  }
  if (r.code === 'probe') {
    info = t('暂时无法检测 Codex', 'Codex check unavailable')
    action = btn('check', t('重新检测', 'Check again'), 'mini', env?.busy)
  } else if (r.status === 'incompatible') {
    info = t('未通过会话隔离检查', 'Session isolation check failed')
    action = btn('install-' + key, t('更新', 'Update'), 'mini', env?.busy)
  } else if (r.status === 'ready') {
    action = state(icon('check', 17) + t('就绪', 'Ready'))
    if (key === 'codex' && r.source) {
      if (r.source !== 'managed')
        action += btn(
          'codex-managed',
          r.has_managed ? t('切换到独立版', 'Use managed CLI') : t('安装独立版', 'Install isolated CLI'),
          'mini',
          env.busy,
        )
      else if (r.has_local) action += btn('codex-local', t('复用本机', 'Use local CLI'), 'mini', env.busy)
    }
  } else if (r.status === 'queued') {
    info = t('等待前置组件完成后开始', 'Waiting for required components')
    action = state(t('待开始', 'Queued'))
  } else if (r.status === 'checking') action = state(spin + t('检查中', 'Checking'), 'running')
  else if (busy) {
    const text = r.paused
      ? t('已暂停', 'Paused')
      : r.status === 'verifying'
        ? t('核验示例', 'Checking proof')
        : r.status === 'unpacking'
          ? t('解压中', 'Unpacking')
          : r.total
            ? Math.floor((r.done * 100) / r.total) + '%'
            : t('安装中', 'Installing')
    action = state((r.paused ? '' : spin) + text, 'running')
    if (r.total) info = mb(r.done) + ' / ' + mb(r.total) + (r.paused ? '' : ' ' + mb(r.speed) + '/s')
    if (key === 'lean')
      info =
        r.status === 'verifying'
          ? 'example (n : Nat) : n + 0 = n := rfl'
          : t(
              'Elan 正在准备 Lean 和 Lake，首次安装可能需要几分钟。',
              'Elan is preparing Lean and Lake. This may take several minutes.',
            )
    if (mathlib) {
      info = '<span data-ml-stage></span>'
      action = state('<span data-ml-value></span>', 'running')
    }
  } else {
    if (r.code) {
      const exit = Number.isInteger(r.exit_code) ? t('退出码 ', 'Exit code ') + r.exit_code : ''
      const stage = key === 'mathlib' && mathlibStages[r.stage]
      const summary = stage ? stage + t('失败', ' failed') : titles[r.code] || titles.download
      const message = [summary, reasons[r.reason], exit].filter(Boolean)
      info = `<span class="failure">${esc(message.join(' '))}</span>`
    }
    const retry = r.code === 'lean_check'
    const bundle = key === 'core' && r.code === 'bundle'
    action = btn(
      retry ? 'verify' : bundle ? 'check' : 'install-' + key,
      retry
        ? retryProof
        : bundle
          ? t('重新检测', 'Check again')
          : r.code
            ? t('重试', 'Retry')
            : key === 'mathlib'
              ? t('添加', 'Add')
              : t('安装', 'Install'),
      'mini',
      env?.busy,
    )
  }
  const meter = mathlib
    ? mathlibMeter
    : busy
      ? `<div class="busy ${r.total ? 'known' : ''}"><i style="width:${r.total ? (100 * r.done) / r.total : 35}%"></i></div>`
      : ''
  return `<div class="row" id="package-${key}">${tiles(key)}<div class="copy"><strong>${name}</strong><small>${info}</small>${meter}</div><div class="ops">${action}</div></div>`
}
function environment() {
  const missing = env ? required() : []
  const page = $('page')
  if (!$('packages')) {
    page.innerHTML =
      title(t('安装组件', 'Install components')) +
      `<div class="sheet" id="packages"></div><div id="optional"></div>`
  }
  const list = $('packages')
  list.classList.toggle('paused', !!env?.paused)
  for (const entry of Object.entries(rows)) {
    const markup = packageRow(entry),
      el = $('package-' + entry[0])
    if (!el) list.insertAdjacentHTML('beforeend', markup)
    else if (el.dataset.render !== markup) {
      const active = el.contains(document.activeElement)
      el.outerHTML = markup
      if (active)
        $('package-' + entry[0])
          .querySelector('button')
          ?.focus({ preventScroll: true })
    }
    $('package-' + entry[0]).dataset.render = markup
  }
  if (env?.rows.mathlib.status === 'installing')
    renderMathlib($('package-mathlib'), env.rows.mathlib, env.rows.mathlib.paused)
  if (['missing', 'incompatible', 'error'].includes(env?.rows.codex.status) && !$('useApi'))
    $('optional').innerHTML =
      `<label class="hint"><input id="useApi" type="checkbox" ${skipCodex ? 'checked' : ''}>${t('使用 API 连接，跳过 Codex', 'Use an API instead and skip Codex')}</label>`
  if (env?.rows.codex.status === 'ready') $('optional').replaceChildren()
  // Returning to an existing checkpoint must not require saving account or project defaults.
  if (returnRun && env && !env.busy && env.rows.codex.status === 'ready') {
    $('actions').innerHTML =
      state(icon('check') + t('Codex 已就绪', 'Codex is ready')) +
      btn('returnRun', icon('back') + t('返回项目', 'Back to project'), 'primary')
    $('actions').dataset.render = ''
    return
  }
  const verifying = env?.current === 'lean' && env?.rows.lean.status === 'verifying'
  const retry = env?.rows.lean.code === 'lean_check' && !missing.length
  const bundleMissing = missing.some((item) => env?.rows[item]?.code === 'bundle')
  const waiting = env?.busy && !background()
  const msg = waiting
    ? verifying
      ? t('正在核验第一个 Lean 示例…', 'Checking a small Lean proof…')
      : t('正在准备组件…', 'Preparing components…')
    : env?.verified
      ? t('核验通过', 'Check passed')
      : retry
        ? t('已检测到 Lean 和 Lake，无需重新安装。', 'Lean and Lake detected. No reinstall needed.')
        : bundleMissing
          ? t(
              '当前安装没有随附 Tenon Core，请关联完整发行包或本机 Core。',
              'This installation has no Tenon Core. Link a complete bundle or a local Core.',
            )
          : missing.length
            ? t('安装到独立目录，不会修改其他项目。', 'Tools use a dedicated local directory.')
            : t('下一步会在本地核验一个简单证明。', 'Next, check a small proof on this computer.')
  const next = retry
    ? retryProof
    : bundleMissing
      ? t('重新检测', 'Check again')
      : missing.length
        ? t('安装必要组件', 'Install required components')
        : need
  const controls =
    env?.busy && env.current && !verifying
      ? `<div class="inline">${btn('stop', t('取消', 'Cancel'))}${btn(env.paused ? 'resume' : 'pause', icon(env.paused ? 'resume' : 'pause', 15) + (env.paused ? t('继续', 'Resume') : t('暂停', 'Pause')), 'mini')}</div>`
      : ''
  const footer =
    `<small role="status">${msg}</small>` +
    controls +
    (controls && waiting
      ? ''
      : btn(
          'advance',
          waiting || !env ? spin : next + icon('arrow', 17),
          'primary',
          !env || waiting || (!skipCodex && env.rows.codex.code === 'probe'),
        ))
  if ($('actions').dataset.render !== footer) {
    $('actions').innerHTML = footer
    $('actions').dataset.render = footer
  }
}
async function update(action = 'state', keys = [], source) {
  clearTimeout(timer)
  const request = ++requestId
  const data = await setup(action, { keys, source })
  if (request !== requestId) return
  if (!env) {
    profile = { ...profile, ...data.prefs }
    if (data.preview && !saved) {
      try {
        const prefs = JSON.parse(sessionStorage.getItem('tenon.preview.prefs'))
        if (prefs) saved = { profile: prefs }
      } catch {}
    }
    if (saved) {
      if (
        Object.hasOwn(presets, saved.profile?.preset) &&
        ['max_agents', 'lean_slots', 'max_turns'].every((k) => Number.isSafeInteger(saved.profile[k]))
      )
        profile = saved.profile
      skipCodex = !!saved.skipCodex
    }
    if (!saved?.step) saved = null
    $('local').hidden = !data.preview
    $('local').textContent = t('本地预览 零模型请求', 'Local preview No model calls')
  }
  env = data
  // Read-only examples are static assets and remain available before setup.
  $('browse').hidden = false
  if (step === 0) environment()
  if (env.busy) timer = setTimeout(() => update().catch(failed), 280)
  if (step > 0) showDownload()
  if (env.busy && !background()) return
  if (checking) {
    checking = false
    if (!required().length && env.verified) await accounts()
  } else if (saved?.step > 0 && !required().length && env.verified) {
    const resume = saved
    saved = null
    await accounts()
    const found = account.routes.find((r) => r.choices.includes(resume.model))
    if (found) {
      route = found
      model = resume.model
      effort = ['auto', 'keep', ...(route.levels[model] || [])].includes(resume.effort)
        ? resume.effort
        : 'auto'
      move(resume.step === 2 ? 2 : 1)
    }
  }
}
function cancelLogin() {
  if (attempt?.ticket) connect('codex_cancel', { ticket: attempt.ticket }).catch(() => {})
  if (attempt?.timer) clearTimeout(attempt.timer)
  if (attempt?.popup && !attempt.popup.closed) attempt.popup.close()
  attempt = null
}
function failed(e) {
  checking = false
  cancelLogin()
  error(e.message || t('请求未完成，请重试', 'Request failed. Try again.'))
  if (!env) $('actions').innerHTML = btn('check', t('重新检查', 'Check again'), 'primary')
  else if (step === 1 && $('auth')) $('auth').replaceChildren()
}
async function accounts(refresh = false, selected = '') {
  if (env.preview) {
    account = {
      version: 0,
      routes: [
        {
          id: 'demo',
          name: t('本地演示', 'Local demo'),
          choices: ['demo', 'demo-fast'],
          preferred: 'demo',
          levels: { demo: ['low', 'medium', 'high'], 'demo-fast': ['low', 'medium'] },
        },
      ],
    }
  } else account = await setup('accounts', { refresh })
  const savedRoute = account.routes.find((r) => r.choices.includes(account.saved))
  const preferred = account.routes.find((r) => r.id === selected && r.choices.length)
  chooseRoute(preferred || savedRoute || account.routes.find((r) => r.choices.length))
  if (env.preview && route) {
    try {
      const demo = JSON.parse(sessionStorage.getItem('tenon.preview.model'))
      if (route.choices.includes(demo?.model)) {
        model = demo.model
        effort = route.levels[model].includes(demo.effort) ? demo.effort : 'auto'
      }
    } catch {}
  }
  move(1)
}
function chooseRoute(r) {
  route = r
  model = route?.choices.includes(account.saved) ? account.saved : route?.preferred
  effort = model === account.saved ? 'keep' : 'auto'
}
function accountView() {
  const demo = env.preview
  const connected = route?.choices.length
  const loginLabel = account.login
    ? t('更换账号', 'Switch account')
    : t('使用 ChatGPT 登录', 'Sign in with ChatGPT')
  const accountLine = demo
    ? t('无需登录，演示不会消耗额度。', 'No sign-in or credits required.')
    : account.login
      ? `<span class="signed">${icon('check', 15)}${t('已登录', 'Signed in')}</span>${account.email ? `<bdi class="accountEmail">${esc(account.email)}</bdi>` : ''}`
      : t(
          '单独登录，对话与 Codex App 分开保存。',
          'Sign in for Tenon. Chats stay separate from the Codex app.',
        )
  const accountButton = demo
    ? state(icon('check') + t('仅供预览', 'Preview'))
    : env.rows.codex.status === 'ready'
      ? btn('signin', loginLabel + icon('arrowOut', 16), account.login ? 'mini' : 'primary')
      : btn('back', t('安装 Codex', 'Install Codex'), 'mini')
  const api = `<form class="apiForm"><details ${skipCodex ? 'open' : ''}><summary>${t('连接其他 API', 'Connect another API')}</summary>
 <div class="fields">
 <label class="wide">${t('兼容 OpenAI 的接口地址', 'OpenAI-compatible base URL')}<input id="base" type="url" value="https://api.openai.com/v1" autocomplete="off"></label>
 <label class="wide">API key<input id="secret" type="password" autocomplete="off" placeholder="••••••••"></label>
 <label class="wide">${t('模型 ID（留空可自动获取）', 'Model ID (leave blank to discover models)')}<input id="apiModel" autocomplete="off"></label>
 <div class="wide inline">${btn('api', t('保存并使用', 'Save and connect'), 'mini')}<small>${t('凭据由本机钥匙串保存。', 'Credentials stay in the system keychain.')}</small></div></div></details></form>`
  $('page').innerHTML =
    title(
      t('连接你的模型', 'Connect a model'),
      demo
        ? t(
            '预览使用本地教学记录。正式版可登录 ChatGPT 或连接 API。',
            'This preview uses recorded examples. In the full app, sign in with ChatGPT or connect an API.',
          )
        : account.login
          ? t(
              '选择要使用的连接，下一步设置默认模型和并发数。',
              'Choose a connection, then set your default model and parallelism.',
            )
          : t(
              '登录 ChatGPT 或连接 API，面板将自动检测可用模型。',
              'Sign in with ChatGPT or connect an API to see available models.',
            ),
    ) +
    `<div class="sheet connectionSheet"><div class="box">${tiles('codex')}<div><strong>${demo ? t('演示账号', 'Demo account') : 'ChatGPT Codex'}</strong><small class="accountLine">${accountLine}</small></div>${accountButton}</div>
 <div id="auth" role="status"></div>${!demo && env.rows.codex.status === 'ready' ? `<div class="inline accountTools">${btn('device', icon('device', 16) + t('使用设备码', 'Use device code'))}${btn('refresh', icon('refresh', 16) + t('重新检测', 'Refresh models'))}</div>` : ''}
 ${!demo && account.login && !account.routes[0]?.choices.length ? `<p>${t('账号已登录，仍在等待模型列表。请刷新或选择 API。', 'Signed in. Refresh the model list or choose an API.')}</p>` : ''}
 ${
   !demo && account.routes.filter((r) => r.choices.length).length
     ? `<div class="fields"><label class="wide">${t('使用的连接', 'Connection')}${select(
         'connection',
         account.routes.filter((r) => r.choices.length).map((r) => [r.id, r.name]),
         route?.id,
       )}</label></div>`
     : ''
 }
 ${demo ? '' : api}</div>
`
  $('actions').innerHTML = stepBtn() + btn('settings', need + icon('arrow', 17), 'primary', !connected)
}
async function login(device) {
  cancelLogin()
  const popup = device ? null : window.open('about:blank', '_blank')
  if (popup) popup.opener = null
  const job = (attempt = { popup })
  $('auth').innerHTML = state(spin + t('正在打开登录…', 'Starting sign-in…'), 'running')
  async function poll() {
    const res = job.ticket
      ? await connect('codex_status', { ticket: job.ticket })
      : await connect('codex_login', { version: account.version, device })
    if (job !== attempt) {
      if (res.ticket) await connect('codex_cancel', { ticket: res.ticket }).catch(() => {})
      return
    }
    job.ticket ||= res.ticket
    if (res.status === 'failed') throw Error(systemMessage(res.error))
    if (res.status === 'complete') {
      attempt = null
      if (popup && !popup.closed) popup.close()
      // The previous default can be an API. An explicit sign-in selects Codex.
      await accounts(true, 'codex')
      if (route?.id === 'codex' && route.choices.length) move(2)
      return
    }
    if (res.url && !job.opened) {
      const url = new URL(res.url)
      if (url.origin !== 'https://auth.openai.com')
        throw Error(t('授权地址无效', 'Invalid authorization address'))
      job.opened = true
      $('auth').innerHTML =
        `<p>${res.code ? `<b id="authCode">${esc(res.code)}</b> ` : ''}<a target="_blank" rel="noopener noreferrer">${t('打开登录网页', 'Open sign-in page')}</a><small>${t('等待授权，完成后会自动继续。', 'Waiting for approval. Setup continues automatically.')}</small></p>`
      $('auth').querySelector('a').href = url.href
      if (popup && !popup.closed) popup.location.replace(url.href)
    }
    job.timer = setTimeout(() => poll().catch(onError), 850)
  }
  function onError(e) {
    if (!attempt || attempt === job) failed(e)
  }
  await poll().catch(onError)
}
async function api() {
  cancelLogin()
  $('auth').replaceChildren()
  const base = new URL($('base').value.trim())
  const c = {
    provider: 'openai',
    name: base.hostname,
    base_url: base.href.replace(/\/$/, ''),
    key: $('secret').value.trim(),
    models: [],
  }
  $('secret').value = ''
  const id = $('apiModel').value.trim()
  c.models = id ? [id] : (await connect('test', { connection: c })).models
  const result = await connect('save', { version: account.version, connection: c })
  const added = result.connections.at(-1)
  await accounts(false, added.id)
  if (route?.id === added.id) move(2)
}
const presets = {
  economy: [
    t('节省', 'Economy'),
    1,
    20,
    t('串行调用模型，适合试证与小引理。', 'Use one model call at a time for small lemmas.'),
  ],
  balanced: [
    t('均衡', 'Balanced'),
    2,
    60,
    t('两路模型协作，Lean 按机器资源自动调度。', 'Two model slots with automatic Lean scheduling.'),
  ],
  performance: [
    t('高性能', 'Performance'),
    4,
    150,
    t('优先并行探索，可能更快消耗额度。', 'Run more tasks in parallel. This can use credits faster.'),
  ],
}
function effortOptions() {
  const labels = {
    none: '无',
    minimal: '极低',
    low: '低',
    medium: '中',
    high: '高',
    xhigh: '极高',
    max: '最高',
    ultra: '超高',
    persistent: '持久',
  }
  return [
    ...(model === account.saved ? [['keep', t('保留现有设置', 'Keep current settings')]] : []),
    ['auto', t('模型默认', 'Model default')],
    ...(route.levels[model] || []).map((l) => [l, t(labels[l] || l, l)]),
  ]
}
function settings() {
  const demoLabel = (m) =>
    m === 'demo' ? t('演示 推理模型', 'Demo Reasoning') : t('演示 快速模型', 'Demo Fast')
  const numbers = Array.from({ length: 8 }, (_, k) => [k + 1, k + 1])
  const identity = !env.preview && route.id === 'codex' ? account.email : ''
  $('page').innerHTML =
    title(
      t('运行偏好', 'Set your preferences'),
      t('选择默认模型、并发数与预算。', 'Choose a model, concurrency and budget.'),
    ) +
    `<div class="sheet prefsSheet"><div class="fields"><label class="wide"><span class="modelLabel"><span>${t('默认模型', 'Default model')}</span>${identity ? `<bdi class="accountEmail">${esc(identity)}</bdi>` : ''}</span>${select(
      'model',
      route.choices.map((m) => [
        m,
        (env.preview ? demoLabel(m) : m.replace(/^api:[a-f0-9]+:/, '')) +
          (m === route.preferred ? t(' 推荐', ' Recommended') : ''),
      ]),
      model,
    )}</label>
 <div class="wide"><div class="mode">${Object.entries(presets)
   .map(([k, [name]]) =>
     btn('preset-' + k, name).replace('<button', `<button aria-pressed="${k === profile.preset}"`),
   )
   .join('')}</div><small class="modeText">${presets[profile.preset][3]}</small></div>
 <label>${t('模型并发', 'Model slots')}${select('agents', numbers, profile.max_agents)}</label>
 <label>${t('Lean 并发', 'Lean slots')}${select('lean', [[0, t('自动', 'Automatic')], ...numbers], profile.lean_slots)}</label>
 <label>${t('每个项目的请求上限', 'Requests per project')}<input id="turns" type="number" required inputmode="numeric" min="1" max="1000000" value="${profile.max_turns}"></label>
 <label>${t('推理强度', 'Reasoning effort')}${select('effort', effortOptions(), effort)}</label></div>
 <div class="row autosave" id="draftStatus" role="status"></div></div>`
  saveDraft()
  $('actions').innerHTML =
    stepBtn() + btn('finish', t('完成并进入', 'Finish setup') + icon('arrow'), 'primary')
}
async function handle(key) {
  error('')
  if (key === 'returnRun') return openWorkspace({ run: returnRun })
  if (key === 'browse') {
    rememberStep()
    return location.assign(
      '/examples-readonly?lang=' +
        encodeURIComponent(language) +
        (env?.rows.mathlib.status === 'installing' ? '&install=1' : ''),
    )
  }
  if (key === 'back' || key.startsWith('step-')) {
    $('actions').dataset.render = ''
    return move(key === 'back' ? step - 1 : Number(key.slice(5)))
  }
  if (['stop', 'pause', 'resume', 'check', 'verify'].includes(key)) {
    if (key === 'stop') checking = false
    return update(key)
  }
  if (key.startsWith('codex-')) return update('install', ['codex'], key.slice(6))
  if (key.startsWith('install-')) {
    if (key === 'install-mathlib' && !(await mathlibPrompt())) return
    return update('install', [key.slice(8)])
  }
  if (key === 'advance') {
    const missing = required()
    if (!missing.length && env.verified) return accounts()
    checking = true
    if (missing.some((item) => env.rows[item]?.code === 'bundle')) return update('check')
    return update(missing.length ? 'install' : 'verify', missing)
  }
  if (key === 'signin' || key === 'device') return login(key === 'device')
  if (key === 'refresh') {
    cancelLogin()
    return accounts(true, route?.id)
  }
  if (key === 'api') return api()
  if (key === 'settings') return move(2)
  if (key.startsWith('preset-')) {
    const k = key.slice(7)
    profile = { preset: k, max_agents: presets[k][1], max_turns: presets[k][2], lean_slots: 0 }
    for (const b of document.querySelectorAll('.mode button'))
      b.setAttribute('aria-pressed', String(b.dataset.do === key))
    document.querySelector('.modeText').textContent = presets[k][3]
    $('agents').value = String(profile.max_agents)
    $('lean').value = '0'
    for (const control of [$('agents'), $('lean')]) control.dispatchEvent(new Event('change'))
    $('turns').value = profile.max_turns
    saveDraft()
    return
  }
  if (key === 'finish') {
    if (!$('turns').reportValidity()) return
    profile.max_turns = Number($('turns').value)
    if (!profile.max_turns) return $('turns').focus()
    if (env.preview) {
      await setup('demo', { model, effort, prefs: profile })
      try {
        sessionStorage.setItem('tenon.preview.model', JSON.stringify({ model, effort }))
        sessionStorage.setItem(
          'tenon.preview.prefs',
          JSON.stringify({ ...profile, mode: profile.preset === 'performance' ? 'fast' : 'economy' }),
        )
      } catch {}
    } else await setup('save', { lang: language, model, effort, prefs: profile, version: account.version })
    try {
      sessionStorage.removeItem('tenon.setupStep')
    } catch {}
    return openWorkspace(env.preview ? { practice: 1 } : {})
  }
}
document.addEventListener('click', (e) => {
  const target = e.target.closest('[data-do]')
  if (!target || target.disabled) return
  target.disabled = true
  handle(target.dataset.do)
    .catch(failed)
    .finally(() => {
      if (target.isConnected) target.disabled = false
    })
})
document.addEventListener('submit', (e) => e.preventDefault())
document.addEventListener('change', (e) => {
  const v = e.target.value
  switch (e.target.id) {
    case 'useApi':
      skipCodex = e.target.checked
      environment()
      break
    case 'connection':
      chooseRoute(account.routes.find((r) => r.id === v))
      break
    case 'model':
      model = v
      effort = v === account.saved ? 'keep' : 'auto'
      $('effort').innerHTML = options(effortOptions(), effort)
      break
    case 'agents':
      profile.max_agents = Number(v)
      break
    case 'lean':
      profile.lean_slots = Number(v)
      break
    case 'effort':
      effort = v
      break
  }
  if (step === 2) saveDraft()
})
document.addEventListener('input', (e) => {
  if (step === 2 && e.target.id === 'turns') saveDraft()
})
$('browse').innerHTML = icon('mathlib', 16) + t('浏览示例', 'Browse examples')
$('browse').dataset.do = 'browse'
let saved
try {
  saved = JSON.parse(sessionStorage.getItem('tenon.setupStep'))
  sessionStorage.removeItem('tenon.setupStep')
} catch {}
function saveDraft() {
  const status = $('draftStatus')
  if (step === 2) {
    if (!$('turns').validity.valid) {
      status.textContent = t('请输入有效的请求上限', 'Enter a valid request limit')
      return
    }
    profile.max_turns = $('turns').valueAsNumber
  }
  try {
    sessionStorage.setItem('tenon.setupStep', JSON.stringify({ step, model, profile, skipCodex, effort }))
    if (status) status.innerHTML = state(icon('check') + t('已自动保存', 'Draft saved'))
  } catch {
    if (status) status.textContent = t('完成后保存', 'Saved on finish')
  }
}
function rememberStep() {
  cancelLogin()
  saveDraft()
}
installLanguage(rememberStep)
tabs()
environment()
update(saved ? 'state' : 'check').catch(failed)
