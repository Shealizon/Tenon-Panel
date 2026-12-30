import { t, language, apiFetch } from './i18n.js'

export const setupLabels = {
  files: t('准备工程文件', 'Preparing project files'),
  environment: t('检查环境配置', 'Checking configuration'),
  host_wait: t('等待本机资源', 'Waiting for Mac resources'),
  claim: t('核对已有环境', 'Checking existing environment'),
  copy: t('复制依赖', 'Copying dependencies'),
  import: t('检查 Lean 导入', 'Check Lean Import'),
  ready: t('环境就绪', 'Environment ready'),
  seal: t('校验环境文件', 'Checking environment files'),
  save: t('保存委托', 'Saving task'),
  references: t('整理文献', 'Indexing documents'),
  project: t('写入工程文件', 'Writing project files'),
}

export const mathlibStages = {
  queued: t('等待必要组件', 'Waiting for required tools'),
  prepare: t('准备环境', 'Preparing environment'),
  deps: t('获取依赖', 'Fetching dependencies'),
  build: t('构建缓存工具', 'Building cache tool'),
  index: t('检查缓存', 'Checking cache'),
  download: t('下载缓存', 'Downloading cache'),
  unpack: t('解压缓存', 'Unpacking cache'),
  verify: t('核验导入', 'Verifying import'),
  publish: t('校验依赖', 'Validating dependencies'),
}

const reasons = {
  locked: t('文件被占用', 'File in use'),
  space: t('磁盘空间不足', 'Disk full'),
  access: t('无访问权限', 'Access denied'),
  network: t('网络连接失败', 'Connection failed'),
  path_too_long: t('文件路径过长', 'File path too long'),
  timeout: t('操作超时', 'Timed out'),
  io: t('本地文件操作失败', 'Local file operation failed'),
}
const gitSteps = {
  clone: t('克隆', 'clone'),
  fetch: t('获取更新', 'fetch'),
  checkout: t('检出', 'checkout'),
}
const dependencyDetails = {
  dns: t('域名解析失败', 'DNS resolution failed'),
  certificate: t('证书校验失败', 'Certificate verification failed'),
  auth: t('远端要求或拒绝身份验证', 'Authentication required or rejected'),
  reset: t('连接被重置', 'Connection reset'),
  incomplete: t('数据传输中断', 'Transfer interrupted'),
  tls: t('TLS 握手失败', 'TLS handshake failed'),
  connect_timeout: t('连接超时', 'Connection timed out'),
}
export function installFailure(row, fallback = t('Mathlib 安装失败', 'Mathlib installation failed')) {
  const stage = Object.hasOwn(mathlibStages, row.stage) && mathlibStages[row.stage]
  const reason = Object.hasOwn(reasons, row.reason) && reasons[row.reason]
  if (row.stage === 'deps') {
    const step =
      Object.hasOwn(gitSteps, row.git_step) &&
      t('最近 Git 步骤为', 'Last Git step was ') + gitSteps[row.git_step]
    const detail =
      ['network', 'command'].includes(row.reason) &&
      Object.hasOwn(dependencyDetails, row.detail_code) &&
      dependencyDetails[row.detail_code]
    const unknown = t('具体原因未知', 'Cause unknown')
    const git =
      Number.isInteger(row.git_exit_code) &&
      row.git_exit_code > 0 &&
      row.git_exit_code <= 255 &&
      t('Git 退出码 ', 'Git exit code ') + row.git_exit_code
    const lake =
      Number.isInteger(row.exit_code) &&
      (row.exit_origin === 'installer'
        ? t('安装器退出码 ', 'Installer exit code ')
        : t('Lake 退出码 ', 'Lake exit code ')) + row.exit_code
    return [stage + t('失败', ' failed'), step, detail || reason || unknown, git, lake]
      .filter(Boolean)
      .join('\n')
  }
  const exit = Number.isInteger(row.exit_code) ? t('退出码 ', 'Exit code ') + row.exit_code : ''
  return [stage ? stage + t('失败', ' failed') : fallback, reason, exit].filter(Boolean).join('\n')
}

export const mathlibMeter = `<div class="mlMeter" role="progressbar" aria-label="Mathlib"><i></i></div>`

// Keep the same track across updates. Counts belong to one stage, never to the full install.
export function renderMathlib(root, { stage, done, total, elapsed = 0, cleaning, retry }, paused) {
  const bar = root.querySelector('.mlMeter')
  const label = cleaning
    ? t('清理未完成的安装', 'Cleaning up failed setup')
    : stage === 'deps' && retry === true
      ? t('连接中断，正在重试', 'Connection interrupted, retrying')
      : setupLabels[stage] || mathlibStages[stage] || mathlibStages.prepare
  const counted =
    Number.isSafeInteger(total) && total > 0 && Number.isSafeInteger(done) && done >= 0 && done <= total
  const percent = counted ? Math.floor((100 * done) / total) : null
  const detail = counted ? label + ' ' + done.toLocaleString() + ' / ' + total.toLocaleString() : label
  const text = root.querySelector('[data-ml-stage]')
  if (text.textContent !== detail) text.textContent = detail
  const value = root.querySelector('[data-ml-value]')
  const time = [Math.floor(elapsed / 60), elapsed % 60].map((n) => String(n).padStart(2, '0')).join(':')
  const badge = paused ? t('已暂停', 'Paused') : counted ? percent + '%' : time
  if (value.textContent !== badge) value.textContent = badge
  bar.classList.toggle('stopped', paused)
  bar.setAttribute('aria-valuetext', detail + ' ' + badge)
  if (counted) {
    bar.setAttribute('aria-valuenow', percent)
    bar.firstElementChild.style.transform = 'scaleX(' + done / total + ')'
  } else {
    bar.removeAttribute('aria-valuenow')
    bar.firstElementChild.style.removeProperty('transform')
  }
}

export const mathlibPanel = `<span class="tgTop"><span data-ml-stage></span><span data-ml-value></span></span>${mathlibMeter}`

export function progressNotice(id) {
  let stack = document.querySelector('.tgNotices')
  if (!stack) {
    stack = document.createElement('div')
    stack.className = 'tgNotices'
    const parent = document.getElementById('workspace') || document.body
    parent.append(stack)
  }
  const el = document.createElement('aside')
  el.id = id
  el.className = 'tgProgress'
  el.setAttribute('role', 'status')
  el.hidden = true
  stack.append(el)
  return el
}

// Both entry points observe one locked installation. Dismissing a notice never cancels it.
export function mathlibNotice(ic, setup = '') {
  const box = document.getElementById('tgMathlib') || progressNotice('tgMathlib')
  const close = `<button type="button" class="icon" aria-label="${t('收起 Mathlib 进度', 'Hide Mathlib progress')}">${ic('close', 15)}</button>`
  const link = (text) =>
    setup === true
      ? `<button type="button" data-pilot="setupCodex" title="${t('查看环境', 'View environment')}">${text}${ic('next', 14)}</button>`
      : `<a href="${setup}" title="${t('查看环境', 'View setup')}">${text}${ic('next', 14)}</a>`
  const title = '<strong>Mathlib</strong>'
  box.innerHTML = `<div class="tgTop">${setup ? link(title) : title}${close}</div>${mathlibPanel}`
  box.hidden = false
  box.onclick = (e) => {
    if (e.target.closest('button.icon')) box.hidden = true
  }
  return (row, paused) => {
    if (row.status === 'queued') return renderMathlib(box, { stage: 'queued' }, false)
    if (row.status === 'installing') return renderMathlib(box, row, paused)
    const ready = row.status === 'ready'
    const failure = row.status === 'error' && row.stage && installFailure(row)
    let result = t('Mathlib 安装已中断', 'Mathlib installation interrupted')
    if (ready) result = t('Mathlib 已就绪', 'Mathlib ready')
    else if (row.status === 'error') result = failure ? 'Mathlib' : installFailure(row)
    box.innerHTML = `<div class="tgTop"><strong>${ic(ready ? 'tick' : 'alert', 16)}${result}</strong>${close}</div>
      ${failure ? `<div>${failure}</div>` : ''}
      ${ready || !setup ? '' : link(t('查看环境', 'View setup'))}`
    box.hidden = false
    if (ready) {
      const message = box.firstElementChild
      setTimeout(() => {
        if (box.firstElementChild === message) box.hidden = true
      }, 3400)
    }
  }
}

// Observe the same installation across navigation. Never start or stop a job here.
export function followMathlib(ic, workspace = false) {
  let show,
    timer,
    revision = 0,
    retries = 0
  // Settings already polls while open. Use its snapshots and resume here when it closes.
  function observe({ rows, paused }) {
    ++revision
    clearTimeout(timer)
    retries = 0
    const row = rows.mathlib
    if (['installing', 'queued'].includes(row.status)) {
      show ||= mathlibNotice(ic, workspace || `/?setup=1&lang=${language}`)
      show(row, paused)
      timer = setTimeout(read, document.hidden ? 3500 : 850)
    } else {
      show?.(row, paused)
      show = null
    }
  }
  async function read() {
    const at = revision
    try {
      const res = await apiFetch('/api/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'state' }),
      })
      if (!res.ok) throw Error()
      const snapshot = await res.json()
      if (at === revision) observe(snapshot)
    } catch {
      if (at !== revision) return
      if (++retries <= 3) timer = setTimeout(read, 3500)
      else if (show) {
        document.getElementById('tgMathlib').hidden = true
        show = null
      }
    }
  }
  read()
  return observe
}
