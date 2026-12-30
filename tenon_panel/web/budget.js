import { apiFetch, t, systemMessage } from './i18n.js'
import {
  accountLabel,
  budgetStop,
  candidateRecheck,
  runModes,
  concurrencyOptions,
  replayBudget,
} from './model.js'

// Older monitors serve the live web directory with their original asset list.
// A missing optional editor must not disable usage or the budget controls.
const { roleEditor, needsPrices } = await import('./models.js').catch(() => ({}))
// The toolbar always shows the committed measurements. An editor can have
// unsaved changes even while the run and its counters continue to advance.
const fieldID = (k) => 'budget-' + (k === tokens ? 'units' : k)
const tokens = 'max_tokens',
  responses = 'max_responses',
  floor = 'min_remaining_percent',
  attempts = 'max_turns',
  fee = 'max_api_cents'
const metrics = {
  [tokens]: [
    t('Token 上限', 'Token limit'),
    t('Token', 'tokens'),
    [50000, 100000, 500000],
    t(
      '所有自动任务累计。在途请求可能超出上限。',
      'All automated tasks count toward this limit. In-flight requests can exceed it.',
    ),
  ],
  [responses]: [
    t('响应上限', 'Response limit'),
    t('轮', 'responses'),
    [10, 30, 50],
    t(
      '每次成功响应计一轮。并发请求先预留名额。',
      'Each successful response counts once. Concurrent requests reserve slots in advance.',
    ),
  ],
  [floor]: [
    t('订阅保留', 'Quota reserve'),
    '%',
    [10, 20, 30],
    t(
      '触及下限时暂停。读取暂时失败时自动重试。',
      'Pause at the reserve level. Tenon retries temporary quota checks automatically.',
    ),
  ],
  [attempts]: [
    t('请求上限', 'Request limit'),
    t('次', 'requests'),
    [20, 50, 100],
    t('包含重试，始终生效。', 'Includes retries. This limit always applies.'),
  ],
  [fee]: [
    t('API 费用上限', 'API cost limit'),
    t('元', 'CNY'),
    [1000, 5000, 10000],
    t(
      '按配置单价估算自动任务费用，每次请求预留最大用量。',
      'Tenon estimates costs using your rates and reserves the maximum cost for each request.',
    ),
  ],
}
const keys = Object.keys(metrics)
const unitLabel = (k, n) =>
  n === 1 && (k === responses || k === attempts)
    ? t(metrics[k][1], k === responses ? 'response' : 'request')
    : metrics[k][1]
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
  if (w.name === 'monthly') return t('月度', 'Monthly')
  const n = w.minutes
  if (!n) return w.name === 'primary' ? t('主窗口', 'Primary window') : t('次窗口', 'Secondary window')
  return n % 1440 === 0
    ? n / 1440 + t(' 天', ' d')
    : n % 60 === 0
      ? n / 60 + t(' 小时', ' h')
      : n + t(' 分钟', ' min')
}
function showFee(b) {
  return b[fee] || b.api_cents || (b.quota_provider !== 'opencode-go' && (b.has_api || b.api_incomplete))
}
function summary(b) {
  // Never label missing history as zero. A subscription is displayed as the
  // remaining account percentage, not as a percentage of a local token cap.
  const go = b.quota_provider === 'opencode-go'
  const available = keys.filter(
    (k) =>
      b[k] &&
      (k !== fee || !b.api_incomplete) &&
      (k !== floor || b.quota_fresh) &&
      (k !== tokens || b.token_complete),
  )
  const share = (k) => (k === floor ? (100 - used(b, k)) / Math.max(1, 100 - (b[k] || 0)) : used(b, k) / b[k])
  const key =
    b.hit?.[0] || (go && b.quota_fresh ? floor : available.sort((a, c) => share(c) - share(a))[0]) || attempts
  const missing = (key === tokens && !b.token_complete) || (key === fee && b.api_incomplete)
  const ratio = missing ? null : share(key)
  const percent =
    ratio == null ? '—' : (ratio < 1 ? Math.floor(ratio * 100 + 1e-8) : Math.round(ratio * 100)) + '%'
  const count = (k) => fmt(used(b, k)) + (b[k] ? ' / ' + fmt(b[k]) : '')
  const labels = {
    [fee]: showFee(b)
      ? 'API ' +
        (b.api_incomplete
          ? t('费用不完整', 'Incomplete cost data')
          : t('约 ¥', '≈ ¥') + amount(fee, b.api_cents || 0)) +
        (b[fee] ? ' / ¥' + amount(fee, b[fee]) : '')
      : '',
    [tokens]: b.token_complete
      ? count(tokens) + t(' Token', ' tokens')
      : b.tokens
        ? t('至少 ', 'At least ') + fmt(b.tokens) + t(' Token', ' tokens')
        : '',
    [responses]:
      count(responses) + t(' 轮响应', !b[responses] && b.responses === 1 ? ' response' : ' responses'),
    [attempts]: count(attempts) + t(' 次请求', ' requests'),
    [floor]: b.windows.length
      ? (b.quota_fresh ? '' : t('上次', 'Last recorded ')) +
        (go ? 'OpenCode Go ' : '') +
        t('订阅剩余 ', 'Quota remaining ') +
        used(b, floor) +
        '%'
      : go
        ? t('OpenCode Go 额度未知', 'OpenCode Go Quota unavailable')
        : '',
  }
  const header =
    key === floor
      ? labels[floor]
      : {
          [tokens]: t('Token', 'Tokens'),
          [responses]: t('响应', 'Responses'),
          [attempts]: t('请求', 'Requests'),
          [fee]: t('API 费用', 'API cost'),
        }[key] +
        t('已用 ', ' used ') +
        percent
  const primary =
    key === floor
      ? b.windows.map((w) => period(w) + ' ' + w.remaining + '%').join(' ')
      : labels[key] || t('Token 记录不完整', 'Incomplete token count')
  const extra = [labels[tokens], labels[responses], labels[attempts], labels[fee]].filter(
    (s) => s && s !== primary,
  )
  if (key !== floor && labels[floor]) extra.push(labels[floor])
  // Group short ancillary values, keeping the tooltip small even on old runs.
  const lines = []
  for (const s of extra) {
    if (lines.length && lines.at(-1).length + s.length <= 20) lines[lines.length - 1] += ' ' + s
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
    <circle cx="8" cy="8" r="6.5" stroke="var(--line)"/>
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
  function update(b, models) {
    const { ratio, header, primary, lines } = b
      ? summary(b)
      : {
          ratio: null,
          header: t('回放用量', 'Replay usage'),
          primary: t('历史记录不完整', 'Incomplete history'),
          lines: [],
        }
    const next = accountLabel(models?.next_account)
    const last = accountLabel(models?.last_account)
    if (last && last !== next) lines.push(t('上次请求 ', 'Last request ') + last)
    if (next) lines.push(t('下次 ', 'Next ') + next)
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
  if (k === fee)
    return b.api_incomplete
      ? t('费用不完整', 'Incomplete cost data')
      : t('约 ¥', '≈ ¥') + amount(k, used(b, k))
  if (k === tokens && !b.token_complete)
    return b.tokens ? t('至少 ', 'At least ') + fmt(b.tokens) : t('记录不完整', 'Incomplete records')
  if (k === floor)
    return !b.windows.length
      ? b.quota_provider === 'opencode-go'
        ? t('额度未知', 'Quota unavailable')
        : ''
      : (b.quota_fresh ? t('剩余 ', 'Remaining ') : t('上次剩余 ', 'Last remaining ')) + used(b, k) + '%'
  return t('已用 ', 'Used ') + fmt(used(b, k)) + (k === tokens ? '' : ' ' + unitLabel(k, used(b, k)))
}
function preview(b, k, v) {
  if (!valid(k, v))
    return k === fee
      ? t('请输入正金额，最多两位小数', 'Enter a positive amount with up to two decimal places')
      : k === floor
        ? t('请输入 1–100 的整数', 'Enter an integer from 1 to 100')
        : t('请输入正整数', 'Enter a positive integer')
  if (k === fee && v !== null && b.api_incomplete)
    return t('费用不完整，启用后会暂停', 'Missing cost data. Enabling this limit will pause the run.')
  if (v === null)
    return k === fee
      ? t('按配置单价估算项目自动任务费用', 'Estimated cost of automated tasks at your configured rates')
      : ''
  if (k === tokens && !b.token_complete)
    return t('记录不完整，启用后会暂停', 'Incomplete records. Enabling this limit will pause the run.')
  if (k === floor && !b.quota_fresh)
    return t('剩余 ≤ ', 'Pause when remaining quota reaches ') + v + t('% 时暂停', '%')
  const remaining = k === floor ? used(b, k) - v : v - used(b, k)
  if (remaining <= 0) return t('已触及限制', 'Limit reached')
  if (k === floor) return t('距下限 ', 'Above reserve by ') + remaining + t(' 个百分点', ' percentage points')
  return (
    (k === attempts && v > b[k] && b[k] < 20
      ? t(`追加 ${v - b[k]} 次后`, `After adding ${v - b[k]} requests, `)
      : '') +
    t('剩余 ', 'Remaining ') +
    amount(k, remaining) +
    ' ' +
    unitLabel(k, remaining) +
    (k === responses && b.in_flight
      ? t('，已预留 ', ', reserved ') + b.in_flight + t(' 轮', b.in_flight === 1 ? ' response' : ' responses')
      : '')
  )
}
export function lowBudgets(b) {
  const items = []
  for (const [key, label, unit] of [
    [responses, t('响应', 'Responses'), t('轮', 'responses')],
    [attempts, t('请求', 'Requests'), t('次', 'requests')],
  ]) {
    const left = b[key] - used(b, key)
    if (b[key] > 50 && left > 0 && left <= 30)
      items.push({ key, text: t(`${label}剩余 ${left} ${unit}`, `${label} left ${left}`) })
  }
  if (b.quota_fresh && b.windows?.length) {
    const w = b.windows.reduce((a, c) => (a.remaining < c.remaining ? a : c))
    if (w.remaining <= Math.max(10, (b[floor] || 0) + 3)) {
      const reserve = b[floor] ? t(' 保留 ', ' Reserve ') + b[floor] + '%' : ''
      const reset = w.resets_at
        ? ' ' +
          new Date(w.resets_at * 1000).toLocaleString(t('zh-CN', 'en-GB'), {
            month: 'numeric',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          }) +
          t(' 重置', ' reset')
        : ''
      items.push({
        key: floor,
        text: t('订阅剩余 ', 'Quota remaining ') + w.remaining + '%' + reserve + reset,
        cycle: w.resets_at,
      })
    }
  }
  const left = b[tokens] - b.tokens
  if (b.token_complete && b[tokens] && left > 0 && left * 10 <= b[tokens])
    items.push({ key: tokens, text: t('剩余 ', 'Remaining ') + fmt(left) + t(' Token', ' tokens') })
  const balance = b[fee] - used(b, fee)
  if (!b.api_incomplete && b[fee] && balance > 0 && balance * 10 <= b[fee])
    items.push({ key: fee, text: t('API 剩余 ¥', 'API balance ¥') + amount(fee, balance) })
  return items
}
function installWarnings({ ic, open }) {
  const banner = document.getElementById('budgetWarning')
  const hidden = new Set()
  let active = []
  banner.innerHTML =
    ic('gauge', 16) +
    `<span></span><button type="button">${t('查看预算', 'View budget')}</button>` +
    `<button class="icon" aria-label="${t('关闭预算提醒', 'Dismiss budget alert')}">` +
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
    const message = active.map((item) => item.text).join('　')
    banner.hidden = !message
    const span = banner.querySelector('span')
    if (span.textContent !== message) span.textContent = message
  }
}
export function installBudget({ ic, esc, poll, addLanguageSwitch, act }) {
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
  settings.title = t('项目设置', 'Project settings')
  panel.innerHTML = `<div class="budgetBar"><h2 id="budgetTitle">${t('项目设置', 'Project settings')}</h2><span></span>
    <button class="icon" aria-label="${t('关闭设置', 'Close settings')}" data-dismiss>${ic('close', 17)}</button></div>
    <div class="settingsNav">
      <button data-pane="limits" aria-controls="limitPane" aria-pressed="true">${ic('gauge', 17)}${t('运行预算', 'Budget')}</button>
      <button data-pane="mode" aria-controls="modePane" aria-pressed="false" title="${t('下次调度生效，已发出的请求继续执行', 'Applies at the next scheduling step. In-flight requests will finish.')}">${ic('route', 17)}${t('运行模式', 'Run mode')}</button>
      <button data-pane="roles" aria-controls="rolePane" aria-pressed="false" title="${t('下次模型请求生效', 'Applies to the next model request')}">${ic('agent', 17)}${t('角色模型', 'Role models')}</button>
    </div>
    <div id="limitPane" class="settingsPane"><div class="budgetScroll">
      ${keys
        .map(
          (k) => `<div class="limit" data-limit="${k}">
        <button class="limitRow" aria-expanded="false" aria-controls="settings-${k}" title="${metrics[k][3]}">
          <span>${metrics[k][0]}</span><em></em>${ic('next', 14)}</button>
        <div class="limitEditor" id="settings-${k}" hidden>
          <fieldset>
          <div class="limitInput"><label for="${fieldID(k)}">${metrics[k][0]}</label>
          <input id="${fieldID(k)}" type="text" inputmode="${k === fee ? 'decimal' : 'numeric'}" autocomplete="off" data-1p-ignore="true" data-lpignore="true" data-form-type="other" spellcheck="false" aria-label="${metrics[k][0]}" aria-describedby="preview-${k}" placeholder="${k === attempts ? t('必填', 'Required') : t('不限', 'No limit')}">
          <span>${metrics[k][1]}</span></div>
          <div class="budgetPresets">${metrics[k][2].map((n) => `<button data-add="${n}">${k === floor ? n + '%' : '+' + (k === fee ? amount(k, n) : n >= 10000 ? t(n / 10000 + ' 万', n / 1000 + 'k') : n)}</button>`).join('')}
          ${k === attempts ? '' : `<button data-off>${t('不限', 'No limit')}</button>`}</div>
          ${k === floor ? `<input type="range" min="1" max="100" aria-label="${t('保留百分比', 'Reserve percentage')}">` : ''}
          </fieldset>
          <div class="limitPreview" id="preview-${k}" aria-live="polite"></div>
          ${k === floor ? `<button type="button" hidden class="subtle" data-project="quota">${t('读取额度', 'Check quota')}</button><div class="windows"></div>` : ''}
        </div></div>`,
        )
        .join('')}
    </div>
    <div class="budgetFoot" hidden><p role="status"></p><div hidden><button class="subtle" data-reset></button>
    <button class="primary" data-save>${t('保存', 'Save')}</button></div></div></div>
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
        <label>${t('模型并发', 'Model slots')}<select name="max_agents" aria-label="${t('模型并发', 'Model slots')}"></select></label>
        <label>${t('Lean 并发', 'Lean slots')}<select name="lean_slots" aria-label="${t('Lean 并发', 'Lean slots')}"></select></label>
        <label title="${t('下次整体验收或部分重验时生效', 'Applies to the next full or partial verification')}">${t('核验时限', 'Check timeout')}<select name="verify_timeout" aria-label="${t('核验时限', 'Check timeout')}">
          <option value="0">${t('自动', 'Auto')}</option><option value="1200">${t('20 分钟', '20 min')}</option><option value="1800">${t('30 分钟', '30 min')}</option>
          <option value="3600">${t('1 小时', '1 h')}</option><option value="7200">${t('2 小时', '2 h')}</option><option value="14400">${t('4 小时', '4 h')}</option>
        </select></label>
      </div>
      <p role="status"></p>
    </div></div>
    <div id="rolePane" class="settingsPane" hidden>
      <div class="budgetScroll"><div class="modelList"></div></div>
      <div class="budgetFoot" hidden><p role="status"></p><div>
        <button class="subtle" data-reset-models>${t('撤销', 'Undo')}</button>
        <button class="primary" data-save-models>${t('保存', 'Save')}</button></div></div>
    </div>`
  const resumeButton = document.createElement('button')
  resumeButton.id = 'pmResume'
  resumeButton.hidden = true
  resumeButton.className = 'primary'
  resumeButton.onclick = () => {
    panel.parentElement.closest('dialog')?.close()
    panel.close()
    act(canRecheck && b.hit?.length ? 'recheck' : 'resume')
  }
  el('#limitPane .budgetFoot').append(resumeButton)
  panel.hidden = false
  const row = (k) => el('[data-limit="' + k + '"]')
  const input = (k) => el('#' + fieldID(k))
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
    canRecheck = false,
    missingPrices = false
  for (const field of concurrency)
    field.onchange = async () => {
      const key = id
      if (!enabled || changing) return
      changing = field
      modeError = ''
      draw()
      try {
        const response = await apiFetch('/api/projects/update', {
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
            err.name === 'TimeoutError'
              ? t('未确认设置，请检查连接', 'Could not confirm settings. Check your connection.')
              : err.message || t('请检查连接后重试', 'Check your connection and try again')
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
  addLanguageSwitch?.(el('.budgetBar'))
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
        const response = await apiFetch('/api/runs/' + encodeURIComponent(id) + '/mode', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(18000),
          body: JSON.stringify({ version, changes: { mode: next } }),
        })
        const data = await response.json()
        if (ticket !== modeTicket) return
        if (!response.ok)
          modeError = systemMessage(data.error) || t('切换失败，请重试', 'Switch failed. Try again.')
        else if (data.version >= version) {
          mode = data.mode
          version = data.version
        }
      } catch {
        if (ticket === modeTicket)
          modeError = t('未确认模式，请检查连接', 'Could not confirm the mode. Check your connection.')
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
      mode: modeTicket ? t('切换中…', 'Switching…') : '',
      limits: pending ? t('未保存', 'Unsaved') : notice,
    }
    const statusText = reason || statusByPane[pane]
    text(el('.budgetBar span'), statusText)
    const shared = panel.parentElement.closest('dialog')?.querySelector('.cnSaved')
    if (shared) text(shared, statusText)
    if (Object.hasOwn(runModes, mode) && shortcut.className !== mode) {
      shortcut.className = mode
      shortcut.innerHTML = ic(mode, 18)
      shortcut.title = runModes[mode].label + t('模式 ', ' mode ') + runModes[mode].goal
      shortcut.setAttribute(
        'aria-label',
        runModes[mode].label + t('模式，查看运行模式', ' mode, view run modes'),
      )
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
      if (k === fee) node.hidden = !showFee(b) && v == null && !edited(k)
      if (k === floor) node.hidden = !!b.api_only && !b.quota_provider && !edited(k)
      const ok = valid(k, v),
        cap = !ok
          ? t('待修正', 'Needs review')
          : v == null
            ? t('不限', 'No limit')
            : k === floor
              ? v + '%'
              : amount(k, v) + (k === tokens ? '' : ' ' + unitLabel(k, used(b, k)))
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
      if (k === attempts) {
        const amounts = b[attempts] < 20 ? [1, 2, 5] : metrics[attempts][2]
        for (const [i, button] of node.querySelectorAll('[data-add]').entries()) {
          button.dataset.add = amounts[i]
          text(button, '+' + amounts[i])
        }
      }
      if (k === floor) {
        const windows = el('.windows')
        windows.innerHTML = b.windows
          .map((w) => {
            const next = w.resets_at
              ? new Date(w.resets_at * 1000).toLocaleString(t('zh-CN', 'en-GB'), {
                  month: 'numeric',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                }) + t(' 重置', ' reset')
              : ''
            return `<div><span>${esc(period(w))}</span><b>${b.quota_fresh ? t('剩余', 'Remaining') : t('上次剩余', 'Last remaining')} ${esc(w.remaining)}%</b><span>${esc(next)}</span></div>`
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
          ? t('请先设置 API 单价、上下文和最大输出', 'Set API prices, context size and output limit first')
          : enabled
            ? preview(b, k, v)
            : showWindows
              ? ''
              : currentUsage(b, k) || t('暂无记录', 'No data yet'),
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
      ? t('预算已在别处更新', 'Budget changed elsewhere')
      : invalid && invalid !== expanded
        ? metrics[invalid][0] + t('无效', ' is invalid')
        : stops.length
          ? t('保存后会暂停新请求', 'Saving pauses new requests')
          : earlier && pending
            ? t('请求上限会先触发', 'The request limit will apply first')
            : ''
    const foot = el('.budgetFoot')
    const button = el('[data-save]')
    el('[data-reset]').disabled = saving || (!pending && !conflict)
    text(el('[data-reset]'), conflict ? t('载入新值', 'Reload') : t('撤销', 'Undo'))
    button.disabled = !pending || !enabled || saving || !!invalid || conflict
    button.hidden = conflict
    text(
      button,
      saving
        ? t('保存中…', 'Saving…')
        : stops.length && confirm === stops.join()
          ? t('确认保存', 'Confirm save')
          : t('保存', 'Save'),
    )
    const resume = el('#pmResume')
    const local = canRecheck && !!b.hit?.length
    resume.hidden = !((local || (canResume && !b.hit?.length)) && !pending && !conflict && !error && enabled)
    text(resume, local ? t('仅重验已有候选', 'Recheck candidates only') : t('继续运行', 'Resume'))
    resume.title = local ? t('不发起模型请求', 'No model requests') : ''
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
      const res = await apiFetch('/api/runs/' + encodeURIComponent(runId) + '/budget', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: base.version, changes: changes() }),
        signal: AbortSignal.timeout(18000),
      })
      const payload = await res.json()
      if (id !== runId) return
      if (!res.ok) {
        error = systemMessage(payload.error) || t('保存失败，请重试', 'Could not save. Try again.')
      } else {
        if (payload.version >= b.version) b = payload
        reset()
        notice = t('已保存', 'Saved')
        if (expanded) row(expanded).querySelector('button').focus({ preventScroll: true })
        expanded = ''
      }
    } catch {
      if (id === runId) error = t('请检查连接后重试', 'Check your connection and try again')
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
  function update(run, historical, connected, cut) {
    warnings(run, historical, connected)
    canRecheck = candidateRecheck(run)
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
      ? t('离线', 'Offline')
      : historical
        ? t('回放中', 'Replaying')
        : ['stopped', 'completed'].includes(run.state)
          ? t('已结束', 'Ended')
          : !run.budget_editable
            ? t('只读', 'Read-only')
            : ''
    enabled = !reason
    el('[data-project="quota"]').hidden =
      !enabled ||
      !run.manageable ||
      b.quota_provider !== 'opencode-go' ||
      b.quota_fresh ||
      !['paused', 'blocked', 'waiting'].includes(run.state)
    usage.update(historical ? replayBudget(run, cut) : b, !historical && connected ? run.models : null)
    settings.hidden = historical
    if (historical && isOpen()) panel.close()
    draw()
  }
  function check(values) {
    if (dirty()) throw new Error(t('请先处理未保存的预算修改', 'Resolve unsaved budget changes first'))
    if (!id || !enabled || saving || isOpen())
      throw new Error(t('当前预算不可编辑', 'Budget editing is unavailable'))
    for (const [k, v] of Object.entries(values)) {
      if (!keys.includes(k) || !valid(k, v)) throw new Error(t('无效的预算建议', 'Invalid budget suggestion'))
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
