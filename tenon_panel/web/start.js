import './controls.js'
import { mathlibNotice } from './mathlib.js'
import {
  icon,
  btn,
  esc,
  state,
  spin,
  tiles,
  retryProof,
  installBusy,
  missingPackages,
  packageAction,
  packageControls,
  renderPackages,
} from './packages.js'
import { t, language, installLanguage, systemMessage } from './i18n.js'
const $ = (id) => document.getElementById(id)
const options = (list, chosen) =>
  list
    .map(
      ([key, label]) =>
        `<option value="${esc(key)}" ${key === chosen ? 'selected' : ''}>${esc(label)}</option>`,
    )
    .join('')
const select = (id, list, value) =>
  `<select id="${id}"${id === 'model' ? ` aria-label="${t('默认模型', 'Default model')}"` : ''}>${options(list, value)}</select>`
const names = [t('准备环境', 'Environment'), t('连接账号', 'Account'), t('运行偏好', 'Preferences')]
const title = (name, desc) => `<h1 id="title" tabindex="-1">${name}</h1>${desc ? '<p>' + desc + '</p>' : ''}`
const stepBtn = () => btn('back', icon('back', 16) + t('上一步', 'Back'), 'back')
const need = t('继续', 'Continue')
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
const required = () => missingPackages(env, skipCodex)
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
async function post(path, data) {
  const res = await fetch('/api/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Tenon-Language': language },
    body: JSON.stringify(data),
  })
  const result = await res.json()
  if (!res.ok)
    throw Error(
      path === 'setup' && res.status === 400
        ? t(
            '配置未完成，请检查本机环境和账号设置后重试。',
            'Check the local installation and account settings, then retry.',
          )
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
  if (i === 0) {
    $('actions').dataset.render = ''
    environment()
  }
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
function environment() {
  const missing = env ? required() : []
  const page = $('page')
  if (!$('packages')) {
    page.innerHTML =
      title(t('安装组件', 'Install components')) +
      `<div class="sheet" id="packages"></div><div id="optional"></div>`
  }
  const list = $('packages')
  renderPackages(list, env)
  if (['missing', 'incompatible', 'error'].includes(env?.rows.codex.status) && !$('useApi'))
    $('optional').innerHTML =
      `<label class="hint"><input id="useApi" type="checkbox" ${skipCodex ? 'checked' : ''}>${t('跳过 Codex，使用 API 或稍后连接', 'Skip Codex and use an API or connect later')}</label>`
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
  const waiting = env?.busy && !background()
  const msg = waiting
    ? env.paused
      ? t('安装已暂停', 'Installation paused')
      : verifying
        ? t('正在核验第一个 Lean 示例…', 'Checking a small Lean proof…')
        : t('正在准备组件…', 'Preparing components…')
    : env?.verified
      ? t('核验通过', 'Check passed')
      : retry
        ? t('已检测到 Lean 和 Lake，无需重新安装。', 'Lean and Lake detected. No reinstall needed.')
        : missing.length
          ? t('安装到独立目录，不会修改其他项目。', 'Tools use a dedicated local directory.')
          : t('下一步会在本地核验一个简单证明。', 'Next, check a small proof on this computer.')
  const next = retry ? retryProof : missing.length ? t('安装必要组件', 'Install required components') : need
  const controls = packageControls(env)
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
  if (data.error === 'busy') throw new Error(installBusy)
  if (!env) {
    // The launcher already checks on startup. Starting another check just
    // to open a tab would invalidate the Lean proof in every other tab.
    if (action === 'state' && !data.checked && !data.busy) return update('check')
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
  if (checking || saved?.step > 0) {
    checking = false
    if (required().length || !env.verified) return
    const resume = saved
    saved = null
    await accounts()
    if (!resume) return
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
  const api = `<form class="apiForm"><details ${skipCodex && !env.canDefer ? 'open' : ''}><summary>${t('连接其他 API', 'Connect another API')}</summary>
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
        : env.canDefer && !account.login
          ? t('只看已有项目，可以稍后连接。', 'Connect later to browse existing projects.')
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
  $('actions').innerHTML =
    stepBtn() +
    (env.canDefer ? btn('later', t('稍后连接', 'Connect later')) : '') +
    (connected || !env.canDefer ? btn('settings', need + icon('arrow', 17), 'primary', !connected) : '')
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
  if (key === 'back' || key.startsWith('step-')) return move(key === 'back' ? step - 1 : Number(key.slice(5)))
  if (key === 'stop') checking = false
  const action = await packageAction(key, env)
  if (action) return update(action.action, action.keys, action.source)
  if (key === 'advance') {
    const missing = required()
    if (!missing.length && env.verified) return accounts()
    checking = true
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
  if (key === 'later') {
    cancelLogin()
    await setup('defer', { prefs: profile })
    return enter()
  }
  if (key === 'finish') {
    if (!$('turns').reportValidity()) return
    profile.max_turns = Number($('turns').value)
    if (!profile.max_turns) return $('turns').focus()
    const data = { model, effort, prefs: profile }
    try {
      if (env.preview) await setup('demo', data)
      else await setup('save', { ...data, lang: language, version: account.version })
    } catch (err) {
      // A real recheck in another tab can still invalidate the proof. Never
      // retry a save on the user's behalf or bypass server-side verification.
      if (step !== 2) throw err
      await update()
      if (env.verified || step !== 2) throw err
      saved = { step, model, effort }
      move(0)
      error(
        t(
          '需要重新核验本机环境。已保留运行偏好，请在此完成核验。',
          'Check the local environment again. Your preferences have been kept.',
        ),
      )
      return
    }
    if (env.preview) {
      try {
        sessionStorage.setItem('tenon.preview.model', JSON.stringify({ model, effort }))
        sessionStorage.setItem(
          'tenon.preview.prefs',
          JSON.stringify({ ...profile, mode: profile.preset === 'performance' ? 'fast' : 'economy' }),
        )
      } catch {}
    }
    return enter()
  }
}
function enter() {
  try {
    sessionStorage.removeItem('tenon.setupStep')
  } catch {}
  return openWorkspace(env.preview ? { practice: 1 } : {})
}
document.addEventListener('click', (e) => {
  const target = e.target.closest('[data-do]')
  if (!target || target.disabled) return
  if (target.dataset.do !== 'install-mathlib') target.disabled = true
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
update().catch(failed)
