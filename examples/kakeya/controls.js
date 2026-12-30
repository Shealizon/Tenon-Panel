import { t as tr } from './i18n.js?v=0.23.1-r1'
// The same listbox backs select-only controls and the two editable recent-path
// fields. Keep the form's own options, values, validity and change listeners.
const popup = document.createElement('div')
popup.id = 'tnList'
popup.setAttribute('role', 'listbox')
popup.setAttribute('popover', 'manual')
const fields = new Map()
let current,
  active = -1,
  typed = '',
  lastType = 0,
  keys = false
let parentOption = null

function close() {
  if (!current) return
  current.setAttribute('aria-expanded', 'false')
  current.removeAttribute('aria-activedescendant')
  current.removeAttribute('aria-controls')
  current = null
  if (popup.matches(':popover-open')) popup.hidePopover()
  popup.remove()
  popup.replaceChildren()
  active = -1
  typed = ''
  keys = false
  parentOption = null
}
function place() {
  if (!current) return
  const r = current.getBoundingClientRect(),
    gap = 6,
    margin = 10
  const v = window.visualViewport,
    left = v?.offsetLeft || 0,
    top = v?.offsetTop || 0
  const w = v?.width || innerWidth,
    h = v?.height || innerHeight
  if (!r.width || r.bottom < top || r.top > top + h || r.right < left || r.left > left + w) return close()
  const maxWidth = Math.max(0, w - 2 * margin),
    nested = !!fields.get(current).source.submenu
  popup.style.minWidth = Math.min(Math.max(r.width, nested ? 224 : 110), maxWidth) + 'px'
  popup.style.maxWidth = Math.min(maxWidth, Math.max(r.width, 380)) + 'px'
  const below = top + h - r.bottom - gap - margin,
    above = r.top - top - gap - margin
  // Allow the full effort list, including the back row, when there is room.
  const limit = nested ? 440 : 314
  const up = below < Math.min(limit, popup.scrollHeight + 2) && above > below
  popup.style.maxHeight = Math.max(0, Math.min(limit, up ? above : below)) + 'px'
  popup.style.left = Math.max(left + margin, Math.min(r.left, left + w - margin - popup.offsetWidth)) + 'px'
  popup.style.top = (up ? r.top - popup.offsetHeight - gap : r.bottom + gap) + 'px'
  popup.toggleAttribute('data-above', up)
}
function highlight(i, keyboard = true) {
  const row = popup.children[i]
  if (!row || row.hasAttribute('aria-disabled') || (active === i && keys === keyboard)) return
  popup.children[active]?.removeAttribute('data-active')
  active = i
  keys = keyboard
  row.setAttribute('data-active', '')
  current.setAttribute('aria-activedescendant', row.id)
  if (keyboard) row.scrollIntoView({ block: 'nearest' })
}
function open(button, parent = null, restore = null) {
  const { source, editable } = fields.get(button)
  if (source.matches(':disabled') || button.matches(':disabled')) return
  if (current !== button) close()
  parentOption = parent
  const menu = parent && source.submenu(parent)
  const query = editable ? button.value.trim().toLowerCase() : ''
  const rows = []
  let selected = -1,
    focus = -1
  const options = menu ? [{ back: true, label: menu.label }, ...menu.items] : source.options
  for (const option of options) {
    if (option.hidden || option.closest?.('optgroup[hidden]')) continue
    const text = option.label || option.value
    if (query && !text.toLowerCase().includes(query)) continue
    const row = document.createElement('div')
    row.index = rows.length
    row.id = popup.id + '-' + rows.length
    row.setAttribute('role', 'option')
    if (query) {
      const i = text.toLowerCase().indexOf(query)
      const mark = document.createElement('mark')
      mark.textContent = text.slice(i, i + query.length)
      row.append(text.slice(0, i), mark, text.slice(i + query.length))
    } else if (option.dataset?.hint) {
      const label = document.createElement('span')
      const hint = document.createElement('small')
      hint.textContent = option.dataset.hint
      label.append(text, hint)
      row.append(label)
    } else row.textContent = text
    if (option.title) row.title = option.title
    row.option = option
    if (option.back) {
      row.setAttribute('data-back', '')
      row.setAttribute('aria-label', tr('返回 ', 'Back ') + text)
    } else if (!menu && source.submenu?.(option)) {
      row.setAttribute('data-next', '')
      row.setAttribute('aria-label', text + ' ' + source.submenuLabel)
    }
    if (option.disabled || option.parentElement?.disabled) row.setAttribute('aria-disabled', 'true')
    const chosen = editable ? button.value === option.value : option.selected
    row.setAttribute('aria-selected', String(!!chosen))
    if (chosen) selected = rows.length
    if (option === restore) focus = rows.length
    rows.push(row)
  }
  if (!rows.length) return close()
  popup.replaceChildren(...rows)
  popup.scrollTop = 0
  popup.setAttribute(
    'aria-label',
    menu?.label || button.getAttribute('aria-label') || tr('可选项', 'Options'),
  )
  popup.toggleAttribute('data-editable', editable)
  popup.toggleAttribute('data-nested', !!menu)
  if (current !== button) {
    current = button
    // Popovers stay above scroll containers, yet remain in the modal's focus scope.
    const host = button.closest('dialog') || document.body
    host.append(popup)
    popup.showPopover()
    button.setAttribute('aria-expanded', 'true')
    button.setAttribute('aria-controls', popup.id)
  }
  active = -1
  keys = false
  typed = ''
  button.removeAttribute('aria-activedescendant')
  place()
  if (current && !editable) highlight(focus >= 0 ? focus : selected)
}
function choose(i) {
  const item = popup.children[i]?.option
  if (!current || !item || item.disabled || item.parentElement?.disabled) return
  const field = current,
    { source, editable } = fields.get(field)
  if (item.back) return open(field, null, parentOption)
  if (!parentOption && source.submenu?.(item)) return open(field, item)
  const option = parentOption || item
  const detail = parentOption ? item.value : ''
  close()
  if (field.matches(':disabled') || !source.contains(option) || option.disabled) return
  const target = editable ? field : source
  if (
    editable
      ? target.value === option.value
      : option.selected && (!source.submenu || source.detailValue === detail)
  )
    return
  if (editable) target.value = option.value
  else target.selectedIndex = option.index
  source.setDetail?.(detail)
  target.dispatchEvent(new Event('input', { bubbles: true }))
  target.dispatchEvent(new Event('change', { bubbles: true }))
}
function move(direction, steps = 1) {
  const rows = popup.children
  let target = active,
    i = active < 0 && direction < 0 ? rows.length : active
  while (rows[(i += direction)]) {
    if (!rows[i].hasAttribute('aria-disabled')) {
      target = i
      if (!--steps) break
    }
  }
  highlight(target)
}
function onKey(e) {
  if (e.isComposing || e.ctrlKey || e.metaKey) return
  const button = e.currentTarget,
    editable = fields.get(button).editable,
    shown = current === button
  const key = e.key
  if (key === 'Tab') {
    if (shown && !editable && keys && !fields.get(button).source.submenu) choose(active)
    close()
    return
  }
  if (shown && parentOption && (key === 'ArrowLeft' || key === 'Escape')) open(button, null, parentOption)
  else if (shown && key === 'ArrowRight' && popup.children[active]?.hasAttribute('data-next')) choose(active)
  else if (key === 'Escape' && shown) close()
  else if (key === 'ArrowDown' || key === 'ArrowUp') {
    if (!shown) open(button)
    if (!current) return
    if (e.altKey && key === 'ArrowUp') close()
    else if (!e.altKey && (shown || active < 0)) move(key === 'ArrowUp' ? -1 : 1)
  } else if (!editable && ['Home', 'End', 'PageDown', 'PageUp'].includes(key)) {
    if (!shown) open(button)
    if (!current) return
    if (key === 'Home' || key === 'End') {
      const enabled = popup.querySelectorAll('[role=option]:not([aria-disabled])')
      highlight(enabled[key === 'Home' ? 0 : enabled.length - 1]?.index)
    } else move(key === 'PageDown' ? 1 : -1, 8)
  } else if (key === 'Enter' || (!editable && key === ' ')) {
    if (!shown && !editable) open(button)
    else if (shown && active >= 0) choose(active)
    else return
  } else if (!editable && key.length === 1 && !e.altKey) {
    if (!shown) open(button)
    if (!current) return
    const ch = key.toLowerCase(),
      now = performance.now()
    typed = now - lastType < 650 && typed !== ch ? typed + ch : ch
    lastType = now
    const rows = popup.children
    for (let i = typed.length === 1 ? 1 : 0; i <= rows.length; i++) {
      const k = (active + i + rows.length) % rows.length,
        row = rows[k]
      if (!row.hasAttribute('aria-disabled') && row.textContent.toLowerCase().startsWith(typed)) {
        highlight(k)
        break
      }
    }
  } else return
  e.preventDefault()
  e.stopPropagation()
}
// Keep focus on the trigger (aria-activedescendant) even when dragging or
// clicking an option. An outside click must still reach its original target.
popup.onmousedown = (e) => e.preventDefault()
popup.onpointermove = (e) => {
  const row = e.target.closest('[role=option]')
  if (e.pointerType === 'mouse' && row) highlight(row.index, false)
}
popup.onclick = (e) => {
  const row = e.target.closest('[role=option]')
  if (row) choose(row.index)
}
document.addEventListener(
  'pointerdown',
  (e) => {
    if (current && !current.contains(e.target) && !popup.contains(e.target)) close()
  },
  true,
)
document.addEventListener(
  'close',
  (e) => {
    if (current && e.target.contains(current)) close()
  },
  true,
)
document.addEventListener(
  'scroll',
  (e) => {
    if (current && e.target !== popup) place()
  },
  true,
)
window.addEventListener('resize', place)
window.visualViewport?.addEventListener('resize', place)
window.visualViewport?.addEventListener('scroll', place)

function sync(button, source) {
  const text = source.dataset.caption || source.selectedOptions[0]?.label || ''
  if (button.firstChild.textContent !== text) button.firstChild.textContent = text
  const detail = source.dataset.detail
  if (detail) {
    if (!button.children[1]) button.append(document.createElement('small'))
    if (button.children[1].textContent !== detail) button.children[1].textContent = detail
    if (button.getAttribute('aria-description') !== detail) button.setAttribute('aria-description', detail)
  } else if (button.children[1]) {
    button.children[1].remove()
    button.removeAttribute('aria-description')
  }
  if (button.hidden !== source.hidden) button.hidden = source.hidden
  if (button.disabled !== source.disabled) button.disabled = source.disabled
}
function install(input) {
  const editable = input.tagName === 'INPUT',
    source = editable ? input.list : input
  if (!source) return
  // A form can be detached while viewing history. Its original button and
  // listeners survive, but the disconnected pair left the live registry.
  if (input.classList.contains('tnSource')) {
    const button = input.previousElementSibling
    if (button?.matches('button.tnChoice') && !fields.has(button)) fields.set(button, { source, editable })
    return
  }
  const button = editable ? input : document.createElement('button')
  fields.set(button, { source, editable })
  if (editable) {
    input.removeAttribute('list')
    input.setAttribute('aria-autocomplete', 'list')
    input.addEventListener('input', (e) => {
      if (e.isTrusted && !e.isComposing) open(button)
    })
    input.addEventListener('compositionend', () => open(button))
    input.addEventListener('focus', () => open(button))
  } else {
    button.type = 'button'
    button.className = 'tnChoice'
    const label =
      source.getAttribute('aria-label') || source.labels?.[0]?.firstChild?.textContent.trim() || source.name
    if (label) button.setAttribute('aria-label', label)
    button.append(document.createElement('span'))
    button.onpointerenter = () => {
      const text = button.firstChild
      if (text.scrollWidth > text.clientWidth) button.title = text.textContent
      else button.removeAttribute('title')
    }
    const hasFocus = document.activeElement === source
    source.classList.add('tnSource')
    source.setAttribute('aria-hidden', 'true')
    source.tabIndex = -1
    source.before(button)
    sync(button, source)
    if (hasFocus) button.focus()
    source.addEventListener('change', () => sync(button, source))
  }
  button.setAttribute('role', 'combobox')
  button.setAttribute('aria-haspopup', 'listbox')
  button.setAttribute('aria-expanded', 'false')
  button.addEventListener('keydown', onKey)
  button.addEventListener('click', () => {
    if (current === button && !editable) return close()
    if (!editable) button.focus({ preventScroll: true })
    open(button)
  })
  button.addEventListener('blur', () => {
    if (current === button) close()
  })
}

// Panels and dialogs are mounted lazily. Bind only new controls and reflect
// changes to the backing forms without replacing a focused button on refresh.
const selector = 'select:not([multiple]),input[list]'
function scan(node) {
  if (!(node instanceof HTMLElement)) return
  if (node.matches(selector)) install(node)
  else if (node.childElementCount) node.querySelectorAll(selector).forEach(install)
}
scan(document.body)
new MutationObserver((records) => {
  let changed = false
  for (const r of records) {
    r.addedNodes.forEach(scan)
    if (current) {
      const { source } = fields.get(current)
      // Model settings refresh the enabled state on every poll. Do not
      // reset the user's highlighted option unless the options have changed.
      if (source.contains(r.target) && (r.type === 'childList' || r.target !== source)) changed = true
    }
  }
  for (const [button, { source, editable }] of fields) {
    if (!button.isConnected || !source.isConnected) {
      if (current === button) close()
      fields.delete(button)
      if (!editable && button.isConnected) button.remove()
    } else if (!editable) sync(button, source)
  }
  if (current) {
    if (current.matches(':disabled') || !current.getClientRects().length) close()
    else if (changed) open(current)
  }
}).observe(document.body, {
  subtree: true,
  childList: true,
  attributes: true,
  attributeFilter: ['hidden', 'disabled', 'open', 'selected', 'label', 'data-detail'],
})
