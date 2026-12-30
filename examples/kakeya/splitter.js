import { t as tr } from './i18n.js?v=0.23.1-r1'
export const compact = matchMedia('(max-width:820px)')

// The desktop width is independent of temporary viewport constraints and
// mobile gestures. Folding never overwrites the saved reading width.
export function installSplitter({ handle, pane, scroller, dismiss, onFold, onManual, onResizeEnd }) {
  const space = pane.parentElement
  const sheet = bottomSheet(pane, dismiss)
  const storageKey = 'tenon.reader.width'
  let preferred = 0
  try {
    const value = Number(localStorage.getItem(storageKey))
    if (Number.isSafeInteger(value) && value > 0) preferred = value
  } catch {}
  const min = 320
  let active = null,
    max,
    enlarged,
    size = 0,
    savedTop = null

  function paint(value) {
    size = value ? Math.round(Math.min(max, Math.max(min, value))) : 0
    const folded = !size,
      changed = folded !== pane.hidden
    if (size) pane.style.setProperty('--pane-width', size + 'px')
    if (changed) {
      if (folded) savedTop = active?.top ?? scroller.scrollTop
      pane.hidden = folded
      if (!folded && savedTop != null) scroller.scrollTop = savedTop
    }
    handle.setAttribute('aria-valuenow', size)
    handle.setAttribute('aria-valuetext', folded ? tr('已折叠', 'Collapsed') : size + tr(' 像素', ' pixels'))
    if (changed) onFold()
  }
  function restore() {
    paint(pane.classList.contains('wide') ? enlarged : preferred || 480)
  }
  function measure() {
    if (handle.hidden) return
    if (compact.matches) {
      if (pane.hidden) {
        pane.hidden = false
        if (savedTop != null) scroller.scrollTop = savedTop
        onFold()
      }
      sheet.enable()
      return
    }
    sheet.disable()
    const available = space.clientWidth - (document.getElementById('searchDock')?.offsetWidth || 0)
    max = available - 336
    enlarged = Math.min(1070, Math.round(available * 0.7))
    if (preferred >= enlarged) enlarged = max
    handle.setAttribute('aria-valuemax', max)
    if (!active && !pane.hidden) restore()
  }
  function commit(next) {
    if (next !== 0) {
      onManual()
      preferred = next ?? 0
      try {
        if (next == null) localStorage.removeItem(storageKey)
        else localStorage.setItem(storageKey, String(next))
      } catch {} // Private browsing may allow only in-memory preferences.
    }
    if (next == null) restore()
    else paint(next)
  }
  handle.addEventListener('pointerdown', (e) => {
    if (compact.matches || active || !e.isPrimary || e.button !== 0) return
    e.preventDefault()
    handle.focus({ preventScroll: true })
    handle.setPointerCapture(e.pointerId)
    active = {
      id: e.pointerId,
      origin: e.clientX,
      start: size,
      moved: false,
      top: pane.hidden ? savedTop : scroller.scrollTop,
      content: scroller.firstElementChild,
    }
  })
  function move(e) {
    if (!active || active.id !== e.pointerId) return
    const delta = active.origin - e.clientX
    if (!active.moved && Math.abs(delta) < 3) return
    active.moved = true
    pane.removeAttribute('data-enter')
    space.setAttribute('data-sizing', '')
    // Always use the pointer's total displacement, even while the visible
    // size is pinned to a limit. Separate thresholds prevent snap oscillation.
    const raw = active.start + delta
    const threshold = min * (pane.hidden ? 0.6 : 0.5)
    paint(raw < threshold ? 0 : raw)
  }
  function finish(cancel) {
    if (!active) return
    const { id, start, moved, top, content } = active
    active = null
    if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id)
    space.removeAttribute('data-sizing')
    if (cancel) paint(start)
    else if (moved) commit(size)
    else if (!start) restore()
    if (moved) onResizeEnd?.()
    if (size === start && size && content === scroller.firstElementChild) scroller.scrollTop = top
  }
  handle.addEventListener('pointermove', move)
  handle.addEventListener('pointerup', (e) => {
    if (e.pointerId !== active?.id) return
    move(e)
    finish(false)
  })
  for (const name of ['pointercancel', 'lostpointercapture']) {
    handle.addEventListener(name, (e) => {
      if (e.pointerId === active?.id) finish(true)
    })
  }
  handle.addEventListener('dblclick', () => commit(null))
  handle.addEventListener('keydown', (e) => {
    if (active || compact.matches) return
    const step = e.shiftKey ? 48 : 12
    if (e.key === 'Enter') pane.hidden ? restore() : paint(0)
    else if (e.key === 'Home') paint(0)
    else if (e.key === 'End') commit(max)
    else if (e.key === 'ArrowLeft') commit(Math.min(max, size ? size + step : min))
    else if (e.key === 'ArrowRight') commit(size <= min ? 0 : Math.max(min, size - step))
    else return
    e.preventDefault()
  })
  window.addEventListener('blur', () => finish(true))
  window.addEventListener('resize', () => {
    finish(true)
    measure()
  })
  const observer = new ResizeObserver(measure)
  observer.observe(space)
  compact.addEventListener('change', measure)
  return {
    measure,
    dismiss: sheet.dismiss,
    show() {
      finish(true)
      sheet.reset()
      const reopen = !handle.hidden && pane.hidden
      pane.toggleAttribute('data-enter', handle.hidden)
      handle.hidden = pane.hidden = false
      measure()
      if (reopen && savedTop != null) scroller.scrollTop = savedTop
    },
    collapse: () => (compact.matches ? dismiss() : paint(0)),
    hide() {
      finish(true)
      sheet.disable()
      handle.hidden = pane.hidden = true
    },
    cancel() {
      if (!active) return sheet.cancel()
      finish(true)
      return true
    },
  }
}

// The same reader floats over the workspace on a phone. Only the header
// owns pointer capture. Text, controls and scroll areas keep their gestures.
function bottomSheet(pane, onClose) {
  const bar = pane.querySelector('.bar')
  const space = pane.parentElement
  const viewport = window.visualViewport
  const reduced = matchMedia('(prefers-reduced-motion:reduce)')
  const controls = 'a,button,summary,input,select,textarea,[contenteditable],[draggable=true],[role=button]'
  let enabled = false,
    drag,
    closing,
    locked = []

  function fit() {
    if (!enabled || !viewport) return
    if (viewport.scale !== 1) return
    pane.style.setProperty('--screen-top', viewport.offsetTop + 'px')
    pane.style.setProperty('--screen-height', viewport.height + 'px')
  }
  function reset() {
    const id = drag?.id
    drag = null
    if (id != null && bar.hasPointerCapture(id)) bar.releasePointerCapture(id)
    closing?.cancel()
    closing = null
    pane.style.removeProperty('transform')
    pane.removeAttribute('data-pull')
  }
  function dismiss() {
    if (closing) return
    if (!enabled || reduced.matches) return onClose()
    closing = pane.animate(
      [{ transform: getComputedStyle(pane).transform }, { transform: 'translateY(102%)' }],
      { duration: 180, easing: 'cubic-bezier(.36,0,.72,.38)', fill: 'forwards' },
    )
    closing.onfinish = () => {
      if (closing?.playState === 'finished') onClose()
    }
  }
  function begin(point, id) {
    drag = { id, x: point.clientX, y: point.clientY, time: performance.now(), offset: 0, speed: 0 }
  }
  function move(point, event) {
    const dy = point.clientY - drag.y
    if (!drag.moved) {
      const dx = Math.abs(point.clientX - drag.x)
      if (Math.max(dx, Math.abs(dy)) < 7) return
      if (dy <= dx || !event.cancelable || !window.getSelection()?.isCollapsed) return reset()
      drag.moved = true
      pane.removeAttribute('data-enter')
      pane.setAttribute('data-pull', '')
    }
    event.preventDefault()
    const time = performance.now()
    const offset = Math.max(0, dy)
    if (time - drag.time >= 8) {
      drag.speed = (offset - drag.offset) / (time - drag.time)
      drag.time = time
    }
    drag.offset = offset
    pane.style.transform = `translateY(${offset}px)`
  }
  function finish(cancel) {
    if (!drag) return false
    const { offset, time, speed } = drag
    const flick = offset > 36 && performance.now() - time < 90 && speed > 0.7
    if (!cancel && (offset >= Math.min(132, pane.clientHeight * 0.23) || flick)) {
      drag = null
      dismiss()
    } else reset()
    return true
  }
  bar.addEventListener('pointerdown', (e) => {
    if (!enabled || !e.isPrimary || e.button || e.target.closest(controls) || closing) return
    bar.setPointerCapture(e.pointerId)
    begin(e, e.pointerId)
  })
  bar.addEventListener('pointermove', (e) => {
    if (e.pointerId === drag?.id) move(e, e)
  })
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    bar.addEventListener(name, (e) => {
      if (e.pointerId === drag?.id) finish(name !== 'pointerup')
    })
  }
  function atTop(target) {
    if (target.closest(controls + ',.bar,pre,code,canvas,svg,img,iframe,[role=slider],[role=separator]'))
      return false
    for (let el = target; el && el !== pane; el = el.parentElement) {
      if (el.scrollTop > 0 || getComputedStyle(el).touchAction === 'none') return false
    }
    return window.getSelection()?.isCollapsed
  }
  function start(e) {
    if (e.touches.length !== 1) return finish(true)
    if (!drag && !closing && atTop(e.target)) begin(e.touches[0], null)
  }
  function pull(e) {
    if (drag?.id !== null) return
    if (e.touches.length !== 1 || !e.cancelable || (!drag.moved && !atTop(e.target))) return finish(true)
    move(e.touches[0], e)
  }
  function end(e) {
    if (drag?.id === null) finish(e.type === 'touchcancel')
  }
  space.addEventListener('click', (e) => {
    if (enabled && e.target === space) dismiss()
  })
  window.addEventListener('blur', () => finish(true))
  return {
    enable() {
      if (enabled) return
      enabled = true
      pane.setAttribute('role', 'dialog')
      pane.setAttribute('aria-modal', 'true')
      locked = [...document.querySelectorAll('body > header,#notices,#stage,#dock')].filter((el) => !el.inert)
      for (const el of locked) el.inert = true
      if (!pane.contains(document.activeElement) && !document.querySelector('dialog[open]'))
        pane.querySelector('#close')?.focus({ preventScroll: true })
      viewport?.addEventListener('resize', fit)
      viewport?.addEventListener('scroll', fit)
      fit()
      pane.addEventListener('touchstart', start, { passive: true })
      pane.addEventListener('touchmove', pull, { passive: false })
      pane.addEventListener('touchend', end)
      pane.addEventListener('touchcancel', end)
    },
    disable() {
      if (!enabled) return
      enabled = false
      reset()
      for (const el of locked) el.inert = false
      locked = []
      pane.removeAttribute('role')
      pane.removeAttribute('aria-modal')
      pane.style.removeProperty('--screen-height')
      pane.style.removeProperty('--screen-top')
      viewport?.removeEventListener('resize', fit)
      viewport?.removeEventListener('scroll', fit)
      pane.removeEventListener('touchstart', start)
      pane.removeEventListener('touchmove', pull)
      pane.removeEventListener('touchend', end)
      pane.removeEventListener('touchcancel', end)
    },
    cancel: () => finish(true),
    reset,
    dismiss,
  }
}
