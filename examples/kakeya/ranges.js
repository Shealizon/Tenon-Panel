import { t as tr, isEnglish } from './i18n.js?v=0.23.1-r1'
// Only positive depths are preferences. Zero switches a direction off; Infinity
// keeps following a growing branch, independently of its current last level.
const labels = { down: tr('依赖', 'Depends'), up: tr('用于证明', 'Used') }
const descriptions = { down: tr('依赖', 'Depends on'), up: tr('用于证明', 'Used by') }
const storage = (dir) => 'tenon.proof.depth.' + dir
const depthText = (n) => (n === Infinity ? '∞' : n + tr(' 层', n === 1 ? ' level' : ' levels'))
function saved(dir) {
  try {
    const value = Number(localStorage.getItem(storage(dir)))
    if (value === Infinity || (Number.isSafeInteger(value) && value > 0)) return value
  } catch {}
  return 1
}

// Short branches use equal steps. Longer ones give the first few levels
// more room. Every integer remains reachable with the stepper and keyboard.
function ruler(max) {
  const log = Math.log(max / 4)
  const fraction = (n) => (max <= 10 ? n / max : n <= 4 ? n / 10 : 0.4 + (0.6 * Math.log(n / 4)) / log)
  const level = (x) =>
    Math.round(max <= 10 ? x * max : x <= 0.4 ? 10 * x : 4 * Math.exp(((x - 0.4) * log) / 0.6))
  const ticks = [0]
  if (max <= 10) {
    for (let i = 1; i < max; i++) ticks.push(i)
  } else {
    const space = (n) => 0.045 + 0.03 * String(n).length
    for (let scale = 1; scale < max; scale *= 10)
      for (const step of [1, 2, 3, 5]) {
        const n = scale * step
        if (fraction(n) - fraction(ticks.at(-1)) >= space(n) && fraction(n) < 1 - space(max)) ticks.push(n)
      }
  }
  ticks.push(max)
  // One continuous rail, with an extra stop beyond the fixed last level.
  const finite = Math.min(max, 9) / (Math.min(max, 9) + 1)
  const point = (n) => (n === Infinity ? 1 : fraction(n) * finite)
  const snap = (x) => (x >= (1 + finite) / 2 ? Infinity : level(Math.max(0, Math.min(1, x / finite))))
  return { max, fraction, ticks, finite, point, snap }
}

export function installRanges({ ic, onPreview, onCommit, onCancel, onClear, onCenter }) {
  const preferred = { down: saved('down'), up: saved('up') }
  let host,
    state,
    popup,
    slider,
    input,
    scale,
    invalid = false,
    direction = '',
    drag = null
  let pending = null,
    suppressClick = null
  const find = (selector) => host.querySelector(selector)
  const trigger = (dir) => find('[data-depth="' + dir + '"]')
  const arrow = ic('send', 15)
  function pair(dir) {
    const label = labels[dir]
    return `<div class="rangePair" data-dir="${dir}">
      <button type="button" data-toggle="${dir}">${arrow}${label}<b></b></button>
      <button type="button" data-depth="${dir}" aria-label="${tr(`调整${label}层级`, dir === 'down' ? 'Adjust dependency depth' : 'Adjust caller depth')}" aria-expanded="false"
        aria-haspopup="dialog" aria-controls="rangePopup">${ic('down', 14)}</button>
    </div>`
  }
  function mount(el) {
    host = el
    scale = null
    host.innerHTML = `<div class="rangeBar" role="group" aria-label="${tr('关系筛选', 'Graph filters')}">
      <button type="button" class="rangeCode" data-range="center">${ic('target', 15)}<em></em><span></span></button>${pair('down')}${pair('up')}
      <button type="button" data-range="clear" aria-label="${tr('取消选中', 'Deselect')}" title="${tr('取消选中', 'Deselect')}">${ic('close', 16)}</button>
    </div>
    <div id="rangePopup" role="dialog" aria-labelledby="rangeTitle" hidden>
      <div class="rangeHeader">
        <strong id="rangeTitle"></strong>
        <div class="rangeStep">
          <button type="button" data-range="minus" aria-label="${tr('减少一层', 'One level less')}">${ic('minus', 14)}</button>
          <input inputmode="numeric" autocomplete="off" spellcheck="false" aria-label="${tr('显示层级', 'Visible depth')}">
          <button type="button" data-range="plus" aria-label="${tr('增加一层', 'One level more')}">${ic('plus', 14)}</button>
        </div>
        <span class="rangeCount" role="status"></span>
      </div>
      <div class="rangeTrack" role="slider" tabindex="0" aria-valuemin="0" aria-labelledby="rangeTitle">
        <div class="rangeRail" aria-hidden="true">
          <div class="rangeLine"></div><span data-range="all" title="${tr('全部层级，随项目更新', 'All levels, including new branches')}">∞</span>
        </div>
      </div>
    </div>`
    popup = find('#rangePopup')
    slider = find('.rangeTrack')
    input = find('input')
    host.addEventListener('click', click)
    host.addEventListener('keydown', keys)
    input.addEventListener('focus', () => input.select())
    input.addEventListener('input', () => {
      if (!invalid) return
      invalid = false
      paint()
    })
    input.addEventListener('blur', () => {
      if (!direction) return
      const raw = input.value.trim().replace(/[０-９]/g, (n) => String.fromCharCode(n.charCodeAt(0) - 0xfee0))
      const depth = raw === '∞' ? Infinity : Number(raw)
      invalid = raw !== '∞' && (!/^\d+$/.test(raw) || depth > scale.max)
      if (!invalid && depth !== value()) commit(direction, depth)
      else paint()
    })
    host.addEventListener('pointerdown', start)
    host.addEventListener('pointermove', move)
    host.addEventListener('pointerup', finish)
    host.addEventListener('contextmenu', (e) => {
      if (e.target.closest('[data-toggle],.rangeTrack')) e.preventDefault()
    })
    for (const event of ['lostpointercapture', 'pointercancel'])
      host.addEventListener(event, (e) => {
        if (e.pointerId === pending?.id || e.pointerId === drag?.id) interrupt()
      })
  }
  function value() {
    const n = drag?.value ?? state[direction]
    return n === Infinity ? n : Math.min(n, scale.max)
  }
  function paint() {
    for (const dir of ['down', 'up']) {
      const button = find('[data-toggle="' + dir + '"]'),
        limit = drag && dir === direction ? scale.max : state.max[dir]
      const depth = drag && dir === direction ? drag.value : state[dir]
      const shown = depth && limit && depth !== Infinity ? Math.min(depth, limit) : depth || preferred[dir]
      const badge = button.querySelector('b')
      const off = !depth && direction === dir
      badge.textContent = off ? tr('关闭', 'Off') : depthText(shown)
      if (!off && isEnglish() && shown !== Infinity) {
        const unit = document.createElement('span')
        unit.className = 'depthUnit'
        unit.textContent = badge.textContent.slice(String(shown).length)
        badge.replaceChildren(String(shown), unit)
      }
      button.setAttribute('aria-pressed', !!depth)
      const levels = shown === Infinity ? tr('全部层级', 'All levels') : depthText(shown)
      button.setAttribute(
        'aria-label',
        descriptions[dir] + ' ' + (depth ? levels : tr('关闭，再次开启 ', 'Off, enable ') + levels),
      )
      button.disabled = !limit && !depth
      trigger(dir).disabled = !limit
      button.parentElement.title =
        !limit && depth
          ? tr('关闭筛选', 'Filter off')
          : !limit
            ? dir === 'down'
              ? tr('无直接依赖', 'No direct dependencies')
              : tr('暂无引用', 'No uses yet')
            : descriptions[dir] +
              ' ' +
              levels +
              tr('（最多 ', ' (max ') +
              limit +
              tr(' 层）', limit === 1 ? ' level)' : ' levels)')
    }
    if (!direction) return
    if (!drag && scale?.max !== state.max[direction]) {
      scale = ruler(state.max[direction])
      slider.setAttribute('aria-valuemax', scale.max + 1)
      slider.style.setProperty('--finite', scale.finite * 100 + '%')
      find('.rangeLine').innerHTML = scale.ticks
        .map((n) => `<span style="left:${scale.fraction(n) * 100}%">${n}</span>`)
        .join('')
    }
    const depth = value(),
      all = depth === Infinity
    const text = all ? '∞' : String(depth)
    if (document.activeElement !== input) input.value = text
    const hint = find('.rangeCount')
    hint.classList.toggle('invalid', invalid)
    hint.textContent = invalid
      ? tr(`请输入 0 至 ${scale.max} 的整数或 ∞`, `Enter an integer 0–${scale.max} or ∞`)
      : tr('可见 ', '') + state.count.toLocaleString() + tr(' 项', ' visible')
    find('[data-range=minus]').disabled = !depth
    find('[data-range=plus]').disabled = all
    slider.setAttribute('aria-valuenow', all ? scale.max + 1 : depth)
    slider.setAttribute(
      'aria-valuetext',
      all ? tr('全部层级', 'All levels') : depth ? depthText(depth) : tr('关闭', 'Off'),
    )
    slider.style.setProperty('--progress', scale.point(depth) * 100 + '%')
    slider.classList.toggle('all', all)
  }
  function update(next) {
    const el = document.getElementById('pxRanges')
    if (!el) return
    if (el !== host || state?.key !== next.key) cancel(false)
    if (el !== host) mount(el)
    state = next
    host.hidden = !next.key
    if (host.hidden) return
    if (direction && !drag && !next.max[direction]) cancel()
    const pinned = !!(next.down || next.up)
    const center = find('.rangeCode'),
      close = find('[data-range=clear]')
    center.querySelector('em').textContent = pinned ? tr('聚焦', 'Focus') : tr('选中', 'Selected')
    center.lastElementChild.textContent = next.code
    center.classList.toggle('pinned', pinned)
    center.title = center.ariaLabel =
      (pinned ? tr('查看聚焦节点 ', 'View focused node ') : tr('查看节点 ', 'View node ')) + next.code
    close.title = close.ariaLabel = pinned ? tr('退出聚焦', 'Exit focus') : tr('取消选中', 'Deselect')
    paint()
  }
  function commit(dir, depth) {
    invalid = false
    if (depth) {
      preferred[dir] = depth
      try {
        localStorage.setItem(storage(dir), String(depth))
      } catch {}
    }
    onCommit(dir, depth)
  }
  function clearPress() {
    if (!pending) return
    clearTimeout(pending.timer)
    pending = null
  }
  function cancel(restore = true) {
    clearPress()
    if (!direction) return false
    const active = direction
    invalid = false
    direction = ''
    trigger(active).setAttribute('aria-expanded', false)
    if (popup.popover) {
      if (popup.isConnected && popup.matches(':popover-open')) popup.hidePopover()
      popup.removeAttribute('popover')
    }
    popup.hidden = true
    abort(restore)
    if (state?.key && host.isConnected) paint()
    return true
  }
  function open(depth) {
    direction = popup.dataset.dir = depth
    trigger(depth).setAttribute('aria-expanded', true)
    const title = find('#rangeTitle')
    title.textContent = labels[depth]
    title.title = title.ariaLabel = descriptions[depth]
    popup.hidden = false
    paint()
    // A stacked details pane can leave only 128px of canvas. Place the
    // ruler over the pane in that case, keeping the live preview visible.
    const box = host.getBoundingClientRect()
    if (
      popup.showPopover &&
      host.closest('#explorer').clientHeight < 325 &&
      box.bottom + popup.offsetHeight + 18 < innerHeight
    ) {
      popup.style.setProperty('--below', box.bottom + 9 + 'px')
      popup.style.setProperty('--center', box.left + box.width / 2 + 'px')
      popup.popover = 'manual'
      popup.showPopover()
    }
  }
  function click(e) {
    const b = e.target.closest('button')
    if (!b || drag || (e.detail && b === suppressClick)) return
    const { toggle, depth, range } = b.dataset
    if (depth) {
      const close = depth === direction
      cancel()
      if (close) return
      open(depth)
      slider.focus({ preventScroll: true })
    } else if (toggle) {
      cancel()
      onCommit(toggle, state[toggle] ? 0 : preferred[toggle])
    } else if (range === 'center') {
      cancel()
      onCenter()
    } else if (range === 'clear') {
      cancel()
      onClear()
    } else if (range === 'minus' || range === 'plus') adjust(range === 'minus' ? -1 : 1)
  }
  function adjust(step) {
    const n = value() === Infinity ? scale.max + 1 : value()
    const requested = Math.max(0, n + step)
    commit(direction, requested > scale.max ? Infinity : requested)
  }
  function keys(e) {
    if (!direction || !popup.contains(e.target) || drag) return
    if (e.target === input && e.key === 'Enter') slider.focus({ preventScroll: true })
    else if (e.target === slider && e.key === 'Home') commit(direction, 0)
    else if (e.target === slider && e.key === 'End') commit(direction, Infinity)
    else if (e.target === slider && ['ArrowDown', 'ArrowLeft'].includes(e.key)) adjust(-1)
    else if (e.target === slider && ['ArrowUp', 'ArrowRight'].includes(e.key)) adjust(1)
    else return
    e.preventDefault()
  }
  // Freeze the ruler and its geometry until the pointer is released. A live
  // status refresh can still change the visible count without moving a tick.
  function start(e) {
    if (drag || pending || !e.isPrimary || e.button !== 0) return
    suppressClick = null
    const button = e.target.closest('[data-toggle]')
    const id = e.pointerId,
      x = e.clientX,
      y = e.clientY
    if (button) {
      const dir = button.dataset.toggle
      if (button.disabled || !state.max[dir]) return
      button.setPointerCapture(id)
      pending = {
        id,
        x,
        y,
        button,
        timer: setTimeout(() => {
          pending = null
          suppressClick = button
          if (!button.isConnected || !state.max[dir]) return
          cancel()
          open(dir)
          begin(button, id, x)
        }, 300),
      }
    } else if (slider.contains(e.target)) {
      e.preventDefault()
      slider.focus({ preventScroll: true })
      slider.setPointerCapture(id)
      begin(slider, id, x)
      move(e)
    }
  }
  function begin(target, id, x) {
    invalid = false
    const { left, width } = find('.rangeRail').getBoundingClientRect()
    const quick = target !== slider
    let start = value()
    if (quick && !start) {
      const last = preferred[direction]
      start = last === Infinity ? last : Math.min(last, scale.max)
    }
    drag = { id, target, left, width, value: start }
    slider.classList.add('dragging')
    if (quick) {
      // Anchor the gesture to the user's finger, including near screen edges.
      const origin = scale.point(start)
      const before = Math.min(width * origin, x - 6),
        after = Math.min(width * (1 - origin), innerWidth - x - 6)
      drag.relative = (pos) =>
        pos === x
          ? origin
          : pos < x
            ? origin + ((pos - x) * origin) / Math.max(1, before)
            : origin + ((pos - x) * (1 - origin)) / Math.max(1, after)
      paint()
      if (!state[direction]) onPreview(direction, start)
    }
  }
  function at(x) {
    return scale.snap(drag.relative ? drag.relative(x) : (x - drag.left) / drag.width)
  }
  function move(e) {
    if (e.pointerId === pending?.id && Math.hypot(e.clientX - pending.x, e.clientY - pending.y) > 8) {
      suppressClick = pending.button
      clearPress()
    }
    if (e.pointerId !== drag?.id) return
    drag.next = at(e.clientX)
    if (!drag.frame)
      drag.frame = requestAnimationFrame(() => {
        drag.frame = 0
        if (drag.value === drag.next) return
        drag.value = drag.next
        paint()
        onPreview(direction, drag.value)
      })
  }
  function release() {
    const { id, frame, target } = drag
    drag = null
    cancelAnimationFrame(frame)
    slider.classList.remove('dragging')
    if (target.hasPointerCapture(id)) target.releasePointerCapture(id)
  }
  function finish(e) {
    if (e.pointerId === pending?.id) return clearPress()
    if (e.pointerId !== drag?.id) return
    const depth = at(e.clientX),
      dir = direction,
      quick = !!drag.relative
    release()
    if (quick) cancel()
    commit(dir, depth)
  }
  function abort(restore = true) {
    if (!drag) return
    release()
    if (restore) onCancel()
  }
  function interrupt() {
    if (pending) suppressClick = pending.button
    cancel()
  }
  function outside(e) {
    if ((!pending && !direction) || host.contains(e.target)) return
    if (document.activeElement === input) input.blur()
    cancel()
  }
  document.addEventListener('pointerdown', outside, true)
  document.addEventListener('focusin', outside)
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || (!pending && !direction) || !host.isConnected) return
      const button = pending?.button || (drag?.relative && drag.target) || trigger(direction)
      interrupt()
      button.focus({ preventScroll: true })
      e.preventDefault()
      e.stopImmediatePropagation()
    },
    true,
  )
  window.addEventListener('blur', interrupt)
  window.addEventListener('resize', () => {
    if (pending || drag || popup?.popover) interrupt()
  })
  return { update, cancel }
}
