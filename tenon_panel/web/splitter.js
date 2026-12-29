import { t as tr } from './i18n.js'
// One divider for all readers. Keep it mounted outside the pane so a gesture
// can cross the collapse threshold in either direction without losing capture.
export function installSplitter({ handle, pane, scroller, dock, onFold, onManual, onResizeEnd }) {
  const space = pane.parentElement,
    notices = document.getElementById('notices'),
    stacked = matchMedia('(max-width:820px)')
  // Remember only committed sizes. A temporary viewport limit, zoom or
  // collapse should never replace the last comfortable reading width.
  const storageKey = (axis) => 'tenon.reader.' + axis
  function readSize(axis) {
    try {
      const value = Number(localStorage.getItem(storageKey(axis)))
      return Number.isSafeInteger(value) && value > 0 ? value : 0
    } catch {
      return 0
    }
  }
  const preferred = { width: readSize('width'), height: readSize('height') }
  let active = null,
    axis,
    min,
    max,
    normal,
    enlarged,
    size = 0,
    savedTop = null

  function paint(value) {
    size = value ? Math.round(Math.min(max, Math.max(min, value))) : 0
    const folded = !size,
      changed = folded !== pane.hidden
    if (size) {
      if (axis === 'width') pane.style.setProperty('--pane-width', size + 'px')
      else if (!active && size === normal) space.style.removeProperty('--pane-height')
      else space.style.setProperty('--pane-height', size + 'px')
    }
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
    paint(pane.classList.contains('wide') ? enlarged : preferred[axis] || normal)
  }
  function measure() {
    if (handle.hidden) return
    const bottom = stacked.matches
    const available = bottom
      ? space.clientHeight - dock.offsetHeight - (notices?.offsetHeight || 0)
      : space.clientWidth - (document.getElementById('searchDock')?.offsetWidth || 0)
    axis = bottom ? 'height' : 'width'
    min = bottom ? Math.min(180, Math.round(available * 0.45)) : 320
    max = bottom ? available - Math.min(128, Math.round(available * 0.36)) : available - 336
    normal = bottom ? Math.round(available * 0.54) : 480
    enlarged = bottom ? Math.round(available * 0.82) : Math.min(1070, Math.round(available * 0.7))
    // A manually widened pane should never shrink when the user zooms in.
    if (preferred[axis] >= enlarged) enlarged = max
    handle.setAttribute('aria-orientation', bottom ? 'horizontal' : 'vertical')
    handle.setAttribute('aria-valuemax', max)
    if (!active && !pane.hidden) restore()
  }
  function commit(next) {
    if (next !== 0) {
      onManual()
      preferred[axis] = next ?? 0
      try {
        if (next == null) localStorage.removeItem(storageKey(axis))
        else localStorage.setItem(storageKey(axis), String(next))
      } catch {} // Private browsing may allow only in-memory preferences.
    }
    if (next == null) restore()
    else paint(next)
  }
  function point(e) {
    return axis === 'width' ? e.clientX : e.clientY
  }
  handle.addEventListener('pointerdown', (e) => {
    if (active || !e.isPrimary || e.button !== 0) return
    e.preventDefault()
    handle.focus({ preventScroll: true })
    handle.setPointerCapture(e.pointerId)
    active = {
      id: e.pointerId,
      origin: point(e),
      start: size,
      moved: false,
      top: pane.hidden ? savedTop : scroller.scrollTop,
      content: scroller.firstElementChild,
    }
  })
  function move(e) {
    if (!active || active.id !== e.pointerId) return
    const delta = active.origin - point(e)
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
    if (active) return
    const keys = axis === 'width' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']
    const step = e.shiftKey ? 48 : 12
    if (e.key === 'Enter') pane.hidden ? restore() : paint(0)
    else if (e.key === 'Home') paint(0)
    else if (e.key === 'End') commit(max)
    else if (e.key === keys[0]) commit(Math.min(max, size ? size + step : min))
    else if (e.key === keys[1]) commit(size <= min ? 0 : Math.max(min, size - step))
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
  observer.observe(dock)
  if (notices) observer.observe(notices)
  return {
    measure,
    show() {
      finish(true)
      const reopen = !handle.hidden && pane.hidden
      pane.toggleAttribute('data-enter', handle.hidden)
      handle.hidden = pane.hidden = false
      measure()
      if (reopen && savedTop != null) scroller.scrollTop = savedTop
    },
    collapse: () => paint(0),
    hide() {
      finish(true)
      handle.hidden = pane.hidden = true
    },
    cancel() {
      if (!active) return false
      finish(true)
      return true
    },
  }
}
