import { t, language, apiFetch } from './i18n.js'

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

export const mathlibMeter = `<div class="mlMeter" role="progressbar" aria-label="Mathlib"><i></i></div>`

// Keep the same track across updates. Counts belong to one stage, never to the full install.
export function renderMathlib(root, { stage, done, total, elapsed = 0, cleaning }, paused) {
  const bar = root.querySelector('.mlMeter')
  const label = cleaning
    ? t('清理未完成的安装', 'Cleaning up failed setup')
    : mathlibStages[stage] || mathlibStages.prepare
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
    document.body.append(stack)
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
    const result = ready
      ? t('Mathlib 已就绪', 'Mathlib ready')
      : row.status === 'error'
        ? t('Mathlib 安装失败', 'Mathlib installation failed')
        : t('Mathlib 安装已中断', 'Mathlib installation interrupted')
    box.innerHTML = `<div class="tgTop"><strong>${ic(ready ? 'tick' : 'alert', 16)}${result}</strong>${close}</div>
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
