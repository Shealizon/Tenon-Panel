import { budgetStop, runModes, concurrencyOptions } from './model.js'

// Older monitors serve the live web directory with their original asset list.
// A missing optional editor must not disable usage or the budget controls.
const { roleEditor, needsPrices } = await import('./models.js').catch(() => ({}))
// The toolbar always shows the committed measurements. An editor can have
// unsaved changes even while the run and its counters continue to advance.
const tokens = 'max_tokens',
  responses = 'max_responses',
  floor = 'min_remaining_percent',
  attempts = 'max_turns',
  fee = 'max_api_cents'
const metrics = {
  [tokens]: ['Token 上限', 'Token', [50000, 100000, 500000], '所有自动任务累计。在途请求可能超出上限。'],
  [responses]: ['响应上限', '轮', [10, 30, 50], '每次成功响应计一轮。并发请求先预留名额。'],
  [floor]: ['订阅保留', '%', [10, 20, 30], '触及下限时暂停。读取暂时失败时自动重试。'],
  [attempts]: ['请求上限', '次', [20, 50, 100], '包含重试，始终生效。'],
  [fee]: ['API 费用上限', '元', [1000, 5000, 10000], '按配置单价估算自动任务费用，每次请求预留最大用量。'],
}
const keys = Object.keys(metrics)
const fmt = (n) => Number(n).toLocaleString('en-US')
const amount = (k, n) => (k === fee ? fmt(n / 100) : fmt(n))
const used = (b, k) =>
  k === fee
    ? (b.api_cents ?? 0)
    : k === tokens
      ? b.tokens
      : k === responses
        ? b.responses
        : k === attempts
          ? b.turns
          : b.windows.length
            ? Math.min(...b.windows.map((w) => w.remaining))
            : null
function value(text, k) {
  if (text === '') return null
  const s = String(text).trim()
  if (k === fee) {
    const n = s.replace(/[,，]/g, '')
    return /^(?:\d+|\d{1,3}(?:[,，]\d{3})+)(?:\.\d{1,2})?$/.test(s) ? Math.round(Number(n) * 100) : NaN
  }
  return /^(?:\d+|\d{1,3}(?:[,，]\d{3})+)$/.test(s) ? Number(s.replace(/[,，]/g, '')) : NaN
}
function valid(k, v) {
  return v == null ? k !== attempts : Number.isSafeInteger(v) && v > 0 && (k !== floor || v <= 100)
}
function period(w) {
  const n = w.minutes
  if (!n) return w.name === 'primary' ? '主窗口' : '次窗口'
  return n % 1440 === 0 ? n / 1440 + ' 天' : n % 60 === 0 ? n / 60 + ' 小时' : n + ' 分钟'
}
function summary(b) {
  // Never label missing history as zero. A subscription is displayed as the
  // remaining account percentage, not as a percentage of a local token cap.
  const available = keys.filter(
    (k) =>
      b[k] &&
      (k !== fee || !b.api_incomplete) &&
      (k !== floor || b.quota_fresh) &&
      (k !== tokens || b.token_complete),
  )
  const share = (k) => (k === floor ? (100 - used(b, k)) / Math.max(1, 100 - b[k]) : used(b, k) / b[k])
  const key = b.hit?.[0] || available.sort((a, c) => share(c) - share(a))[0] || attempts
  const missing = (key === tokens && !b.token_complete) || (key === fee && b.api_incomplete)
  const ratio = missing ? null : share(key)
  const percent =
    ratio == null ? '—' : (ratio < 1 ? Math.floor(ratio * 100 + 1e-8) : Math.round(ratio * 100)) + '%'
  const count = (k) => fmt(used(b, k)) + (b[k] ? ' / ' + fmt(b[k]) : '')
  const labels = {
    [fee]:
      b.has_api || b[fee] || b.api_incomplete || b.api_cents
        ? 'API ' +
          (b.api_incomplete ? '费用不完整' : '约 ¥' + amount(fee, b.api_cents || 0)) +
          (b[fee] ? ' / ¥' + amount(fee, b[fee]) : '')
        : '',
    [tokens]: b.token_complete
      ? count(tokens) + ' Token'
      : b.tokens
        ? '至少 ' + fmt(b.tokens) + ' Token'
        : '',
    [responses]: count(responses) + ' 轮响应',
    [attempts]: count(attempts) + ' 次请求',
    [floor]: b.windows.length ? (b.quota_fresh ? '' : '上次') + '订阅剩余 ' + used(b, floor) + '%' : '',
  }
  const header =
    key === floor
      ? labels[floor]
      : { [tokens]: 'Token', [responses]: '响应', [attempts]: '请求', [fee]: 'API 费用' }[key] +
        '已用 ' +
        percent
  const primary =
    key === floor
      ? b.windows.map((w) => period(w) + ' ' + w.remaining + '%').join(' · ')
      : labels[key] || 'Token 记录不完整'
  const extra = [labels[tokens], labels[responses], labels[attempts], labels[fee]].filter(
    (s) => s && s !== primary,
  )
  if (key !== floor && labels[floor]) extra.push(labels[floor])
  // Group short ancillary values, keeping the tooltip small even on old runs.
  const lines = []
  for (const s of extra) {
    if (lines.length && lines.at(-1).length + s.length <= 20) lines[lines.length - 1] += ' · ' + s
    else lines.push(s)
  }
  return { ratio, header, primary, lines }
}
function installUsage(trigger, esc) {
  const tip = document.createElement('div')
  tip.id = 'usageTip'
  tip.setAttribute('role', 'tooltip')
  tip.popover = 'manual'
  document.body.append(tip)
  trigger.setAttribute('aria-describedby', tip.id)
  trigger.innerHTML = `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke-width="2.6" aria-hidden="true">
    <circle cx="8" cy="8" r="6.5" stroke="#d8dfeb"/>
    <circle cx="8" cy="8" r="6.5" stroke="currentColor" pathLength="100" transform="rotate(-90 8 8)" stroke-dasharray="100"/></svg>`
  const ring = trigger.querySelector('circle:last-child')
  let pinned = false,
    timer = 0
  const visible = () => tip.matches(':popover-open')
  function position() {
    if (!visible()) return
    const { left, top, width } = trigger.getBoundingClientRect()
    tip.style.top = Math.max(8, top - tip.offsetHeight - 12) + 'px'
    tip.style.left =
      Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, left + (width - tip.offsetWidth) / 2)) + 'px'
  }
  function close() {
    clearTimeout(timer)
    pinned = false
    if (visible()) tip.hidePopover()
    trigger.setAttribute('aria-expanded', 'false')
  }
  function show(pin = false) {
    if (trigger.hidden) return
    clearTimeout(timer)
    pinned = pin || pinned
    if (!visible()) tip.showPopover()
    trigger.setAttribute('aria-expanded', 'true')
    position()
  }
  function leave() {
    clearTimeout(timer)
    if (!pinned) timer = setTimeout(close, 110)
  }
  trigger.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'mouse' && !pinned) {
      clearTimeout(timer)
      timer = setTimeout(() => show(), 150)
    }
  })
  tip.addEventListener('pointerenter', () => clearTimeout(timer))
  for (const item of [trigger, tip]) item.addEventListener('pointerleave', leave)
  trigger.addEventListener('focus', () => {
    if (trigger.matches(':focus-visible')) show()
  })
  trigger.addEventListener('blur', close)
  trigger.addEventListener('click', () => (pinned ? close() : show(true)))
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!trigger.contains(e.target) && !tip.contains(e.target)) close()
    },
    true,
  )
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && visible()) {
        e.stopPropagation()
        e.preventDefault()
        close()
      }
    },
    true,
  )
  window.addEventListener('resize', position)
  function update(b) {
    const { ratio, header, primary, lines } = summary(b)
    ring.style.strokeDashoffset = String(100 - 100 * Math.min(1, ratio ?? 0))
    trigger.toggleAttribute('data-warn', ratio === null || ratio >= 0.85)
    trigger.toggleAttribute('data-missing', ratio === null)
    const html = `<span>${esc(header)}</span><strong>${esc(primary)}</strong>${lines.map((s) => `<span>${esc(s)}</span>`).join('')}`
    if (tip.innerHTML !== html) {
      tip.innerHTML = html
      position()
    }
  }
  return { update, close, show: () => show(true), pinned: () => pinned }
}
function currentUsage(b, k) {
  if (k === fee) return b.api_incomplete ? '费用不完整' : '约 ¥' + amount(k, used(b, k))
  if (k === tokens && !b.token_complete) return b.tokens ? '至少 ' + fmt(b.tokens) : '记录不完整'
  if (k === floor) return !b.windows.length ? '' : (b.quota_fresh ? '剩余 ' : '上次剩余 ') + used(b, k) + '%'
  return '已用 ' + fmt(used(b, k)) + (k === tokens ? '' : ' ' + metrics[k][1])
}
function preview(b, k, v) {
  if (!valid(k, v))
    return k === fee ? '请输入正金额，最多两位小数' : k === floor ? '请输入 1–100 的整数' : '请输入正整数'
  if (k === fee && v !== null && b.api_incomplete) return '费用不完整，启用后会暂停'
  if (v === null) return k === fee ? '按配置单价估算项目自动任务费用' : ''
  if (k === tokens && !b.token_complete) return '记录不完整，启用后会暂停'
  if (k === floor && !b.quota_fresh) return '剩余 ≤ ' + v + '% 时暂停'
  const remaining = k === floor ? used(b, k) - v : v - used(b, k)
  if (remaining <= 0) return '已触及限制'
  if (k === floor) return '距下限 ' + remaining + ' 个百分点'
  return (
    '剩余 ' +
    amount(k, remaining) +
    ' ' +
    metrics[k][1] +
    (k === responses && b.in_flight ? '，已预留 ' + b.in_flight + ' 轮' : '')
  )
}
export function lowBudgets(b) {
  const items = []
  for (const [key, label, unit] of [
    [responses, '响应', '轮'],
    [attempts, '请求', '次'],
  ]) {
    const left = b[key] - used(b, key)
    if (b[key] > 50 && left > 0 && left <= 30) items.push({ key, text: label + '剩余 ' + left + ' ' + unit })
  }
  if (b.quota_fresh && b.windows?.length) {
    const w = b.windows.reduce((a, c) => (a.remaining < c.remaining ? a : c))
    if (w.remaining <= Math.max(10, (b[floor] || 0) + 3)) {
      const reserve = b[floor] ? ' · 保留 ' + b[floor] + '%' : ''
      const reset = w.resets_at
        ? ' · ' +
          new Date(w.resets_at * 1000).toLocaleString('zh-CN', {
            month: 'numeric',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          }) +
          ' 重置'
        : ''
      items.push({ key: floor, text: '订阅剩余 ' + w.remaining + '%' + reserve + reset, cycle: w.resets_at })
    }
  }
  const left = b[tokens] - b.tokens
  if (b.token_complete && b[tokens] && left > 0 && left * 10 <= b[tokens])
    items.push({ key: tokens, text: '剩余 ' + fmt(left) + ' Token' })
  const balance = b[fee] - used(b, fee)
  if (!b.api_incomplete && b[fee] && balance > 0 && balance * 10 <= b[fee])
    items.push({ key: fee, text: 'API 剩余 ¥' + amount(fee, balance) })
  return items
}
function installWarnings({ ic, open }) {
  const banner = document.getElementById('budgetWarning')
  const hidden = new Set()
  let active = []
  banner.innerHTML =
    ic('gauge', 16) +
    '<span></span><button type="button">查看预算</button>' +
    '<button class="icon" aria-label="关闭预算提醒">' +
    ic('close', 15) +
    '</button>'
  banner.querySelector('button').onclick = () => open(active[0]?.key)
  banner.querySelector('.icon').onclick = () => {
    for (const item of active) {
      hidden.add(item.id)
      try {
        sessionStorage.setItem(item.id, '1')
      } catch {}
    }
    banner.hidden = true
  }
  return (run, historical, connected) => {
    if (!run || historical || !connected || ['completed', 'stopped'].includes(run.state)) {
      banner.hidden = true
      return
    }
    const b = run.budget
    active = lowBudgets(b).filter((item) => {
      item.id = ['tenon.low', run.id, item.key, b[item.key], item.cycle].join('/')
      try {
        if (sessionStorage.getItem(item.id)) return false
      } catch {}
      return !hidden.has(item.id)
    })
    const message = active.map((item) => item.text).join('　·　')
    banner.hidden = !message
    const span = banner.querySelector('span')
    if (span.textContent !== message) span.textContent = message
  }
}
export function installBudget({ ic, esc, poll }) {
  const trigger = document.getElementById('budget'),
    settings = document.getElementById('settings')
  const shortcut = document.getElementById('modeShortcut')
  const panel = document.getElementById('budgetPanel'),
    usage = installUsage(trigger, esc)
  const el = (s) => panel.querySelector(s)
  const isOpen = () => panel.open
  let id,
    b,
    base,
    draft,
    expanded = '',
    enabled = false,
    saving = false,
    reason = '',
    notice = '',
    error = '',
    confirm = ''
  const changes = () => Object.fromEntries(keys.filter((k) => draft[k] !== base[k]).map((k) => [k, draft[k]]))
  const dirty = () => !!id && keys.some((k) => draft[k] !== base[k])
  const edited = (k) => draft[k] !== base[k]
  settings.innerHTML = ic('settings', 18)
  settings.title = '项目设置'
  panel.innerHTML = `<div class="budgetBar"><h2 id="budgetTitle">项目设置</h2><span></span>
    <button class="icon" aria-label="关闭设置" data-dismiss>${ic('close', 17)}</button></div>
    <div class="settingsNav">
      <button data-pane="limits" aria-controls="limitPane" aria-pressed="true">${ic('gauge', 17)}运行预算</button>
      <button data-pane="mode" aria-controls="modePane" aria-pressed="false" title="下次调度生效，已发出的请求继续执行">${ic('route', 17)}运行模式</button>
      <button data-pane="roles" aria-controls="rolePane" aria-pressed="false" title="下次模型请求生效">${ic('agent', 17)}角色模型</button>
    </div>
    <div id="limitPane" class="settingsPane"><div class="budgetScroll">
      ${keys
        .map(
          (k) => `<div class="limit" data-limit="${k}">
        <button class="limitRow" aria-expanded="false" aria-controls="settings-${k}" title="${metrics[k][3]}">
          <span>${metrics[k][0]}</span><em></em>${ic('next', 14)}</button>
        <div class="limitEditor" id="settings-${k}" hidden>
          <fieldset>
          <div class="limitInput"><label for="budget-${k}">${metrics[k][0]}</label>
          <input id="budget-${k}" inputmode="${k === fee ? 'decimal' : 'numeric'}" autocomplete="off" aria-label="${metrics[k][0]}" aria-describedby="preview-${k}" placeholder="${k === attempts ? '必填' : '不限'}">
          <span>${metrics[k][1]}</span></div>
          <div class="budgetPresets">${metrics[k][2].map((n) => `<button data-add="${n}">${k === floor ? n + '%' : '+' + (k === fee ? amount(k, n) : n >= 10000 ? n / 10000 + ' 万' : n)}</button>`).join('')}
          ${k === attempts ? '' : '<button data-off>不限</button>'}</div>
          ${k === floor ? '<input type="range" min="1" max="100" aria-label="保留百分比">' : ''}
          </fieldset>
          <div class="limitPreview" id="preview-${k}" aria-live="polite"></div>
          ${k === floor ? '<div class="windows"></div>' : ''}
        </div></div>`,
        )
        .join('')}
    </div>
    <div class="budgetFoot" hidden><p role="status"></p><div hidden><button class="subtle" data-reset></button>
    <button class="primary" data-save>保存</button></div></div></div>
    <div id="modePane" class="settingsPane" hidden><div class="budgetScroll">
      <div class="modeOptions">${Object.entries(runModes)
        .map(
          ([
            key,
            m,
          ]) => `<button class="modeChoice ${key}" data-mode="${key}" title="${m.summary}" aria-pressed="false">
        ${ic(key, 19)}<span>${m.label}</span>${ic('tick', 16)}</button>`,
        )
        .join('')}</div>
      <div id="pmLimit" hidden>
        <label>模型并发<select name="max_agents" aria-label="模型并发"></select></label>
        <label>Lean 并发<select name="lean_slots" aria-label="Lean 并发"></select></label>
        <label title="下次整体验收或部分重验时生效">核验时限<select name="verify_timeout" aria-label="核验时限">
          <option value="0">自动</option><option value="1200">20 分钟</option><option value="1800">30 分钟</option>
          <option value="3600">1 小时</option><option value="7200">2 小时</option><option value="14400">4 小时</option>
        </select></label>
      </div>
      <p role="status"></p>
    </div></div>
    <div id="rolePane" class="settingsPane" hidden>
      <div class="budgetScroll"><div class="modelList"></div></div>
      <div class="budgetFoot" hidden><p role="status"></p><div>
        <button class="subtle" data-reset-models>撤销</button>
        <button class="primary" data-save-models>保存</button></div></div>
    </div>`
  const resumeButton = document.createElement('button')
  resumeButton.id = 'pmResume'
  resumeButton.hidden = true
  resumeButton.className = 'primary'
  resumeButton.textContent = '继续运行'
  resumeButton.onclick = () => {
    panel.close()
    document.querySelector('#dock [data-studio="resume"]')?.click()
  }
  el('#limitPane .budgetFoot').append(resumeButton)
  panel.hidden = false
  const row = (k) => el('[data-limit="' + k + '"]')
  const input = (k) => el('#budget-' + k)
  // On short screens expose the controls, without scrolling for extra quota details.
  const revealEditor = () =>
    row(expanded)
      .querySelector(enabled ? '.limitPreview' : '.limitEditor')
      .scrollIntoView({ block: 'nearest' })
  const text = (node, s) => {
    if (node.textContent !== s) node.textContent = s
  }
  let pane = 'limits',
    mode = '',
    version = -1,
    modeTicket = null,
    modeError = ''
  const concurrency = panel.querySelectorAll('#pmLimit select')
  let changing = null,
    canResume = false,
    missingPrices = false
  for (const field of concurrency)
    field.onchange = async () => {
      const key = id
      if (!enabled || changing) return
      changing = field
      modeError = ''
      draw()
      try {
        const response = await fetch('/api/projects/update', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(18000),
          body: JSON.stringify({ id: key, changes: { [field.name]: Number(field.value) } }),
        })
        if (!response.ok) throw new Error((await response.json()).error)
      } catch (err) {
        if (key === id) {
          field.value = field.dataset.saved
          modeError =
            err.name === 'TimeoutError' ? '未确认设置，请检查连接' : err.message || '请检查连接后重试'
        }
      } finally {
        changing = null
        draw()
        poll()
      }
    }
  const panes = panel.querySelectorAll('[data-pane]'),
    choices = panel.querySelectorAll('[data-mode]')
  const models = roleEditor?.(panel, { esc, ic, poll, refresh: draw }) || {
    update() {},
    draw: () => '',
    dirty: () => false,
  }
  const warnings = installWarnings({ ic, open })
  function showPane(next) {
    pane = next
    for (const tab of panes) {
      const active = tab.dataset.pane === pane
      el('#' + tab.getAttribute('aria-controls')).hidden = !active
      tab.setAttribute('aria-pressed', active)
    }
    draw()
  }
  function open(key) {
    if (!id || isOpen()) return
    usage.close()
    if (key) expanded = key
    showPane(key ? 'limits' : pane)
    panel.showModal()
    settings.setAttribute('aria-expanded', 'true')
    if (expanded && pane === 'limits') revealEditor()
  }
  settings.onclick = () => open()
  shortcut.onclick = () => {
    pane = 'mode'
    open()
  }
  el('[data-dismiss]').onclick = () => panel.close()
  for (const tab of panes) tab.onclick = () => showPane(tab.dataset.pane)
  for (const choice of choices)
    choice.onclick = async () => {
      const next = choice.dataset.mode
      if (!enabled || choice.disabled || modeTicket || mode === next) return
      const ticket = (modeTicket = {})
      modeError = ''
      draw()
      try {
        const response = await fetch('/api/runs/' + encodeURIComponent(id) + '/mode', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(18000),
          body: JSON.stringify({ version, changes: { mode: next } }),
        })
        const data = await response.json()
        if (ticket !== modeTicket) return
        if (!response.ok) modeError = data.error || '切换失败，请重试'
        else if (data.version >= version) {
          mode = data.mode
          version = data.version
        }
      } catch {
        if (ticket === modeTicket) modeError = '未确认模式，请检查连接'
      } finally {
        if (ticket === modeTicket) {
          modeTicket = null
          draw()
          poll()
        }
      }
    }
  panel.addEventListener('pointerdown', (e) => {
    if (e.target !== panel) return
    const r = panel.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) panel.close()
  })
  function reset() {
    base = b
    draft = Object.fromEntries(keys.map((k) => [k, b[k]]))
    for (const k of keys) input(k).value = b[k] == null ? '' : amount(k, b[k])
    notice = error = confirm = ''
  }
  function stopKeys() {
    return keys.filter(
      (k) =>
        edited(k) &&
        draft[k] != null &&
        valid(k, draft[k]) &&
        (k === floor
          ? b.quota_fresh && used(b, k) <= draft[k]
          : used(b, k) >= draft[k] ||
            (k === tokens && !b.token_complete) ||
            (k === fee && (b.api_incomplete || missingPrices))),
    )
  }
  function draw() {
    if (!id) return
    const pending = dirty(),
      conflict = base.version !== b.version
    const feedback = models.draw()
    settings.toggleAttribute('data-draft', pending || models.dirty())
    el('[data-pane=limits]').toggleAttribute('data-draft', pending)
    el('[data-pane=roles]').toggleAttribute('data-draft', models.dirty())
    const statusByPane = {
      roles: feedback,
      mode: modeTicket ? '切换中…' : '',
      limits: pending ? '未保存' : notice,
    }
    text(el('.budgetBar span'), reason || statusByPane[pane])
    if (Object.hasOwn(runModes, mode) && shortcut.className !== mode) {
      shortcut.className = mode
      shortcut.innerHTML = ic(mode, 18)
      shortcut.title = runModes[mode].label + '模式 · ' + runModes[mode].goal
      shortcut.setAttribute('aria-label', runModes[mode].label + '模式，查看运行模式')
    }
    for (const choice of choices) {
      choice.disabled = !enabled || !!modeTicket
      choice.setAttribute('aria-pressed', choice.dataset.mode === mode)
    }
    const status = el('#modePane p')
    for (const field of concurrency) field.disabled = !enabled || !!changing
    text(status, modeError)
    for (const k of keys) {
      const node = row(k),
        current = node.querySelector('.limitRow'),
        v = draft[k],
        expandedHere = expanded === k
      if (k === fee)
        node.hidden =
          !b.has_api && !b.api_incomplete && !b.api_cents && v == null && b[k] == null && !edited(k)
      if (k === floor) node.hidden = !!b.api_only && !edited(k)
      const ok = valid(k, v),
        cap = !ok
          ? '待修正'
          : v == null
            ? '不限'
            : k === floor
              ? v + '%'
              : amount(k, v) + (k === tokens ? '' : ' ' + metrics[k][1])
      current.setAttribute('aria-expanded', expandedHere)
      const showWindows = k === floor && b.windows.length
      text(current.querySelector('em'), expandedHere && enabled && !showWindows ? currentUsage(b, k) : cap)
      node.toggleAttribute('data-hit', !edited(k) && b.hit?.includes(k))
      node.toggleAttribute('data-edited', edited(k))
      node.querySelector('.limitEditor').hidden = !expandedHere
      const fields = node.querySelector('fieldset')
      fields.hidden = !enabled
      fields.disabled = saving || !enabled
      if (!expandedHere) continue
      if (k === floor) {
        const windows = el('.windows')
        windows.innerHTML = b.windows
          .map((w) => {
            const next = w.resets_at
              ? new Date(w.resets_at * 1000).toLocaleString('zh-CN', {
                  month: 'numeric',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                }) + ' 重置'
              : ''
            return `<div><span>${esc(period(w))}</span><b>${b.quota_fresh ? '剩余' : '上次剩余'} ${esc(w.remaining)}%</b><span>${esc(next)}</span></div>`
          })
          .join('')
        const slider = el('input[type=range]')
        slider.value = String((ok && v) || 1)
        slider.style.setProperty('--fill', ((slider.value - 1) / 99) * 100 + '%')
        for (const preset of node.querySelectorAll('[data-add]'))
          preset.setAttribute('aria-pressed', Number(preset.dataset.add) === v)
      }
      input(k).setAttribute('aria-invalid', !ok)
      const previewBox = node.querySelector('.limitPreview')
      const unpriced = k === fee && missingPrices && ok && v != null
      text(
        previewBox,
        unpriced
          ? '请先设置 API 单价、上下文和最大输出'
          : enabled
            ? preview(b, k, v)
            : showWindows
              ? ''
              : currentUsage(b, k) || '暂无记录',
      )
      previewBox.toggleAttribute(
        'data-warn',
        unpriced || !ok || stopKeys().includes(k) || (!edited(k) && b.hit?.includes(k)),
      )
    }
    const invalid = keys.find((k) => !valid(k, draft[k])),
      stops = stopKeys()
    const earlier = draft[responses] != null && draft[responses] - b.responses > draft[attempts] - b.turns
    const warning = conflict
      ? '预算已在别处更新'
      : invalid && invalid !== expanded
        ? metrics[invalid][0] + '无效'
        : stops.length
          ? '保存后会暂停新请求'
          : earlier && pending
            ? '请求上限会先触发'
            : ''
    const foot = el('.budgetFoot')
    const button = el('[data-save]')
    el('[data-reset]').disabled = saving || (!pending && !conflict)
    text(el('[data-reset]'), conflict ? '载入新值' : '撤销')
    button.disabled = !pending || !enabled || saving || !!invalid || conflict
    button.hidden = conflict
    text(button, saving ? '保存中…' : stops.length && confirm === stops.join() ? '确认保存' : '保存')
    const resume = el('#pmResume')
    resume.hidden = !(canResume && !pending && !conflict && !error && enabled && !b.hit?.length)
    const actions = pending || conflict || !!(enabled && expanded && resume.hidden)
    foot.hidden = !actions && !error && resume.hidden
    foot.querySelector('div').hidden = !actions
    text(foot.querySelector('p'), error || warning)
    foot.toggleAttribute('data-warn', !!(error || warning))
    foot.toggleAttribute('data-ok', !!notice && !warning && !error)
  }
  function change(k, v, typing = false) {
    if (!enabled || saving) return
    notice = error = confirm = ''
    draft[k] = v
    if (!typing) input(k).value = v == null ? '' : amount(k, v)
    draw()
  }
  async function save() {
    if (!dirty() || el('[data-save]').disabled) return
    const stops = stopKeys().join()
    if (stops && confirm !== stops) {
      confirm = stops
      draw()
      return
    }
    const runId = id
    error = ''
    saving = true
    draw()
    try {
      const res = await fetch('/api/runs/' + encodeURIComponent(runId) + '/budget', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: base.version, changes: changes() }),
        signal: AbortSignal.timeout(18000),
      })
      const payload = await res.json()
      if (id !== runId) return
      if (!res.ok) {
        error = payload.error || '保存失败，请重试'
      } else {
        if (payload.version >= b.version) b = payload
        reset()
        notice = '已保存'
        if (expanded) row(expanded).querySelector('button').focus({ preventScroll: true })
        expanded = ''
      }
    } catch {
      if (id === runId) error = '请检查连接后重试'
    } finally {
      saving = false
      draw()
      poll()
    }
  }
  panel.addEventListener('click', (e) => {
    const target = e.target.closest('button')
    if (!target) return
    const k = target.closest('[data-limit]')?.dataset.limit
    if (target.hasAttribute('data-reset')) {
      reset()
      draw()
      return
    }
    if (target.hasAttribute('data-save')) {
      save()
      return
    }
    if (!k) return
    if (target.classList.contains('limitRow')) {
      notice = ''
      expanded = expanded === k ? '' : k
      draw()
      if (expanded) {
        revealEditor()
        if (enabled && matchMedia('(pointer:fine)').matches) {
          input(k).focus({ preventScroll: true })
          input(k).select()
        }
      }
    } else if (target.hasAttribute('data-off')) change(k, null)
    else if (target.dataset.add) {
      const n = Number(target.dataset.add)
      change(
        k,
        k === floor ? n : Math.max(Math.ceil(used(b, k) || 0), valid(k, draft[k]) ? draft[k] || 0 : 0) + n,
      )
    }
  })
  panel.addEventListener('input', (e) => {
    const k = e.target.closest('[data-limit]')?.dataset.limit
    if (k) change(k, value(e.target.value, k), e.target.type !== 'range')
  })
  panel.addEventListener('focusout', (e) => {
    const k = e.target.closest('[data-limit]')?.dataset.limit
    if (k && input(k) === e.target && valid(k, draft[k]) && draft[k] != null)
      e.target.value = amount(k, draft[k])
  })
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing && !e.repeat && e.target.matches('input')) {
      e.preventDefault()
      save()
    }
  })
  panel.addEventListener('close', () => {
    settings.setAttribute('aria-expanded', 'false')
    confirm = notice = ''
    if (!dirty()) expanded = ''
  })
  function update(run, historical, connected) {
    warnings(run, historical, connected)
    canResume =
      run?.actions?.includes('resume') && run.state === 'blocked' && budgetStop(run.state, run.detail)
    el('#pmLimit').hidden = !run?.manageable
    if (run?.manageable) {
      const limit = run.max_agents_limit || 4
      for (const field of concurrency) {
        if (field.name === 'verify_timeout') {
          field.parentNode.hidden = run.verify_timeout == null
          field.dataset.saved = String(run.verify_timeout ?? 0)
          if (changing !== field || id !== run.id) field.value = field.dataset.saved
          continue
        }
        const lean = field.name === 'lean_slots'
        field.parentNode.hidden = lean && limit <= 4
        if (field.options.length !== limit + Number(lean)) field.innerHTML = concurrencyOptions(limit, lean)
        field.dataset.saved = String(run[field.name] ?? (lean ? 0 : 4))
        if (changing !== field || id !== run.id) field.value = field.dataset.saved
      }
    }
    trigger.hidden = settings.hidden = !run
    el('[data-pane=roles]').hidden = !run?.models || !roleEditor
    el('[data-pane=mode]').hidden =
      !run?.models || run.mode_version == null || !Object.hasOwn(runModes, run.mode)
    shortcut.hidden = historical || el('[data-pane=mode]').hidden
    shortcut.toggleAttribute('data-running', connected && !historical && run?.state === 'running')
    missingPrices =
      run?.models &&
      needsPrices?.(
        run.models,
        Object.values(run.models.roles).map((route) => route || run.models.default),
      )
    models.update(run, connected && !historical)
    if (id !== run?.id || el('[data-pane=' + pane + ']').hidden) pane = 'limits'
    if (id !== run?.id) {
      modeTicket = null
      modeError = ''
      version = -1
      mode = ''
      usage.close()
      if (isOpen()) panel.close()
      id = run?.id
      expanded = ''
      if (!run) return
      b = run.budget
      reset()
    }
    if (!run) return
    if (run.mode_version > version) {
      mode = run.mode
      version = run.mode_version
      modeError = ''
    }
    if (run.budget.version >= b.version) b = run.budget
    if (!dirty() && base.version !== b.version) reset()
    reason = !connected
      ? '离线'
      : historical
        ? '回放中'
        : ['stopped', 'completed'].includes(run.state)
          ? '已结束'
          : !run.budget_editable
            ? '只读'
            : ''
    enabled = !reason
    usage.update(b)
    draw()
  }
  function check(values) {
    if (dirty()) throw new Error('请先处理未保存的预算修改')
    if (!id || !enabled || saving || isOpen()) throw new Error('当前预算不可编辑')
    for (const [k, v] of Object.entries(values)) {
      if (!keys.includes(k) || !valid(k, v)) throw new Error('无效的预算建议')
    }
  }
  function review(next) {
    if (!id || isOpen()) return
    if (['limits', 'mode', 'roles'].includes(next) && !el('[data-pane=' + next + ']').hidden) {
      pane = next
      return open()
    }
    open(b?.hit?.[0] || '')
  }
  return {
    update,
    check,
    open: review,
    usage: usage.show,
    pinned: () => isOpen() || usage.pinned() || dirty() || models.dirty(),
  }
}
