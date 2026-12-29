// The launcher and the workspace operate the same installer and render the same state.
import { installFailure, mathlibMeter, renderMathlib } from './mathlib.js'
import { t } from './i18n.js'
export const esc = (s) =>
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
  arrowOut: 'M7 17 17 7M8 7h9v9',
  device:
    'M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm-2 15h20M9 8 6 11l3 3m6-6 3 3-3 3',
  refresh: 'M20 10a8 8 0 1 0-1 6m1-12v6h-6',
  pause: 'M8 5v14M16 5v14',
  resume: 'M6 4v16l14-8z',
}
export const icon = (key, n = 18) =>
  `<svg aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24"><path d="${icons[key]}"/></svg>`
export const btn = (key, label, cls = '', disabled = false) =>
  `<button type="button" data-do="${key}" class="${cls}" ${disabled ? 'disabled' : ''}>${label}</button>`
export const state = (s, type = '') => `<span class="state ${type}">${s}</span>`
export const spin = `<i class="spinner"></i>`
const marks = { core: 'mark.svg?v=outline1', lean: 'lean.svg', codex: 'codex.png', mathlib: 'community.svg' }
export const tiles = (k) =>
  `<div class="tile ${k}" aria-hidden="true">${k === 'elan' ? 'elan' : `<img src="/${marks[k]}" alt="">`}</div>`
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
export const packageName = (key) => rows[key]?.[0] || key
export function setupPrompt(heading, body, confirmLabel) {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog')
    dialog.className = 'setupDialog'
    dialog.setAttribute('aria-labelledby', 'setupPromptTitle')
    dialog.setAttribute('aria-describedby', 'setupPromptText')
    dialog.innerHTML = `
      <div class="setupDialogHead">
        <h2 id="setupPromptTitle">${esc(heading)}</h2>
        <button type="button" class="icon" aria-label="${t('关闭', 'Close')}">×</button>
      </div>
      <p id="setupPromptText">${esc(body)}</p>
      <div class="setupDialogFoot">
        ${confirmLabel ? `<button type="button" autofocus>${t('取消', 'Cancel')}</button>` : ''}
        <button type="button" class="primary" value="${confirmLabel ? 'confirm' : ''}">${esc(confirmLabel || t('知道了', 'Got it'))}</button>
      </div>`
    dialog.addEventListener('click', (event) => {
      const button = event.target.closest('button')
      if (button) dialog.close(button.value)
    })
    dialog.addEventListener('close', () => {
      dialog.remove()
      resolve(dialog.returnValue === 'confirm')
    })
    document.body.append(dialog)
    dialog.showModal()
  })
}
function mathlibPrompt(env) {
  const blockers = missingPackages(env, true).map(packageName)
  if (blockers.length)
    return setupPrompt(
      t('还不能准备 Mathlib', 'Mathlib is not ready yet'),
      t(`请先准备 ${blockers.join('、')}。`, `Prepare ${blockers.join(', ')} first.`),
    )
  return setupPrompt(
    t('准备 Mathlib', 'Prepare Mathlib'),
    t(
      '可能下载数 GB。可在后台安装，完成后将核验依赖版本和导入结果。',
      'Downloads several GB in the background and verifies dependencies and imports.',
    ),
    t('开始准备', 'Prepare'),
  )
}
export function missingPackages(env, skipCodex) {
  return ['core', 'elan', 'lean', ...(skipCodex ? [] : ['codex'])].filter(
    (k) => env.rows[k].status !== 'ready' && env.rows[k].code !== 'lean_check',
  )
}
export const retryProof = t('重新核验', 'Retry verification')
export const installBusy = t(
  '另一个安装任务正在运行，请稍后重试。',
  'Another installation is running. Try again later.',
)
const titles = {
  busy: installBusy,
  offline: t('离线包校验失败，请移走或更换后重试。', 'Remove or replace the invalid offline package.'),
  checksum: t('下载校验未通过，点击重新下载。', 'Integrity check failed. Download again.'),
  command: t('组件安装失败', 'Could not install component'),
  lean_check: t('Lean 示例核验失败', 'Lean proof check failed'),
  lean_install: t('Lean 工具链安装失败', 'Lean toolchain installation failed'),
  git: t('安装 Mathlib 需要 Git。', 'Install Git to add Mathlib.'),
  bundle: t(
    '暂时无法获取安装包，请重试或使用完整发行包。',
    'Package unavailable. Retry or use the full release.',
  ),
  version: t(
    '核心版本不匹配，请重试或使用完整发行包。',
    'Core version mismatch. Retry or use the full release.',
  ),
  verify: t('请重新安装或检查工具链版本。', 'Check the toolchain version and reinstall.'),
  download: t('下载未完成，请确认网络连接后重试。', 'Check your connection and resume the download.'),
}
const mb = (v) => (v / 1048576).toFixed(1) + ' MB'
export function packageInfo(r) {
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
  return hints.join('  /  ')
}
function codexChoices(r, busy) {
  const ready = r.status === 'ready'
  const managed = r.source === 'managed'
  const choice = (key, label, selected) =>
    `<button type="button" data-do="${key}" aria-pressed="${selected}" ${busy || selected ? 'disabled' : ''}>${selected ? icon('check', 15) : ''}${label}</button>`
  const device = r.has_local
    ? choice('codex-local', t('使用本机', 'Use local'), ready && !managed)
    : choice('check', t('检测本机', 'Find local'), false)
  const separate =
    ready && managed
      ? choice('codex-managed', t('独立版', 'Managed'), true)
      : r.has_managed && !managed
        ? choice('codex-managed', t('使用独立版', 'Use managed'), false)
        : choice(ready ? 'codex-managed' : 'install-codex', t('安装独立版', 'Install managed'), false)
  return `<div class="codexSource" role="group" aria-label="${t('Codex 来源', 'Codex source')}">${device}${separate}</div>`
}
function packageRow([key, [name, info]], env) {
  const r = env?.rows[key] || { status: 'checking' }
  const busy = ['installing', 'verifying', 'unpacking'].includes(r.status)
  const mathlib = key === 'mathlib' && busy
  let action = ''
  const hints = packageInfo(r)
  if (r.status === 'ready' && hints) info = hints
  if (key === 'codex' && r.status === 'missing' && r.has_local === false)
    info = t('未检测到本机 Codex', 'No local Codex found')
  if (r.switch_failed) info += t('。切换失败，已保留原版本。', '. Switch failed. Previous version retained.')
  if (r.blocked_by?.length) {
    const names = r.blocked_by.map(packageName)
    info = t('等待 ' + names.join('、') + ' 准备完成', 'Waiting for required components')
  }
  if (r.code === 'probe') {
    info = t('暂时无法检测 Codex', 'Codex check unavailable')
  } else if (r.status === 'incompatible') {
    info = t('未通过会话隔离检查', 'Session isolation check failed')
  } else if (r.status === 'ready') {
    action = state(icon('check', 17) + t('就绪', 'Ready'))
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
    if (key === 'lean' && !r.paused)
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
      const message = installFailure(r, titles[r.code] || titles.download)
      info = `<span class="failure">${esc(message)}</span>`
    }
    const retry = r.code === 'lean_check'
    action = btn(
      retry ? 'verify' : 'install-' + key,
      retry
        ? retryProof
        : r.code
          ? t('重试', 'Retry')
          : key === 'mathlib'
            ? t('添加', 'Add')
            : t('安装', 'Install'),
      'mini',
      env?.busy,
    )
  }
  if (key === 'codex' && ['ready', 'missing', 'incompatible', 'error'].includes(r.status))
    action = codexChoices(r, env.busy)
  const meter = mathlib
    ? mathlibMeter
    : busy
      ? `<div class="busy ${r.total ? 'known' : ''}"><i style="width:${r.total ? (100 * r.done) / r.total : 35}%"></i></div>`
      : ''
  return `<div class="row" id="package-${key}">${tiles(key)}<div class="copy"><strong>${name}</strong><small>${info}</small>${meter}</div><div class="ops" data-status="${esc(r.status)}">${action}</div></div>`
}
export function renderPackages(list, env) {
  const $ = (id) => list.querySelector('#' + id)
  list.classList.toggle('paused', !!env?.paused)
  for (const entry of Object.entries(rows)) {
    const markup = packageRow(entry, env),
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
    renderMathlib($('package-mathlib'), env.rows.mathlib, env.rows.mathlib.paused ?? env.paused)
}
export function packageControls(env) {
  return env?.busy && env.current && env.rows?.lean?.status !== 'verifying'
    ? `<div class="inline">${btn('stop', t('取消', 'Cancel'))}${btn(env.paused ? 'resume' : 'pause', icon(env.paused ? 'resume' : 'pause', 15) + (env.paused ? t('继续', 'Resume') : t('暂停', 'Pause')), 'mini')}</div>`
    : ''
}
export async function packageAction(key, env) {
  if (['stop', 'pause', 'resume', 'check', 'verify'].includes(key)) return { action: key }
  if (key.startsWith('codex-')) return { action: 'install', keys: ['codex'], source: key.slice(6) }
  if (key.startsWith('install-')) {
    if (key === 'install-mathlib' && !(await mathlibPrompt(env))) return
    return { action: 'install', keys: [key.slice(8)] }
  }
}
