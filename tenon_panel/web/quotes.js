import { t } from './i18n.js'
// Resolve the selection on demand. Keep the article renderer and streamed
// deltas free of per-character annotations. A formula is a single source span.
import { spans } from './math.js'

const sourceSelector =
  '.ownerLine[data-message]>div>.chatBody,.userLine[data-message]>.chatBody,' +
  '[data-quote-claim],.signature pre,#refText[data-paper]'
const element = (node) => (node?.nodeType === 1 ? node : node?.parentElement)
const atom = '[data-tex],.webRef,button.ref,button.lookup,.inlineActor'
function picked(root, range, raw) {
  let offset = 0,
    first,
    last,
    head,
    tail
  const formulas = raw ? [...spans(raw)] : []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      if (n.nodeType === 3) return NodeFilter.FILTER_ACCEPT
      if (n.matches('.sentFile,.pictureStrip,svg')) return NodeFilter.FILTER_REJECT
      return n.matches(atom) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP
    },
  })
  const lines = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement.closest(atom)) continue
    const tex = node.dataset?.tex
    const part = tex ? formulas.find((f) => f.start >= offset && f.body === tex) : null
    const str = tex
      ? part?.raw.slice(0, part.raw.length - part.punctuation.length) || '$' + tex + '$'
      : node.classList?.contains('webRef')
        ? '[' + node.textContent + ']'
        : node.textContent
    if (!str) continue
    let start = part?.start ?? raw?.indexOf(str, offset)
    let length = str.length
    if (node.nodeType === 1 && !tex && raw && start < 0) {
      const token = raw.slice(offset).match(/\[\[[^\n\]]+\]\]|\b[TLCDMG]\d{2,12}\b/)
      if (token) {
        start = offset + token.index
        length = token[0].length
      }
    }
    if (raw && start >= 0) offset = start + length
    if (!range.intersectsNode(node)) continue
    const left = node === range.startContainer && node.nodeType === 3 ? range.startOffset : 0
    const right = node === range.endContainer && node.nodeType === 3 ? range.endOffset : length
    if (right <= left) continue
    if (!raw) {
      lines.push(str.slice(left, right))
      continue
    }
    if (start < 0) return ''
    head ??= element(node)
    tail = element(node)
    first ??= start + left
    last = start + right
  }
  if (!raw) return lines.join('').trim()
  if (first == null) return ''
  // Expand at either edge of a span, including selections crossing several
  // runs. Leave partial words alone so the excerpt stays a source substring.
  for (const [tag, mark] of [
    ['strong', '**'],
    ['strong', '__'],
    ['del', '~~'],
    ['code', '`'],
    ['em', '*'],
    ['em', '_'],
  ]) {
    const open = head.closest(tag) && raw.slice(Math.max(0, first - mark.length), first) === mark
    const close = tail.closest(tag) && raw.startsWith(mark, last)
    if (open && (close || (raw.indexOf(mark, first) >= 0 && raw.indexOf(mark, first) < last)))
      first -= mark.length
    if (close && raw.lastIndexOf(mark, last - mark.length) >= first) last += mark.length
  }
  const fence = raw.lastIndexOf('```', first)
  if (
    fence >= 0 &&
    head.closest('pre') &&
    raw.indexOf('\n', fence) + 1 === first &&
    raw.indexOf('\n```', first) >= 0 &&
    raw.indexOf('\n```', first) <= last
  )
    first = fence
  if (tail.closest('pre') && raw.startsWith('\n```', last) && raw.lastIndexOf('```', last) >= first) last += 4
  return raw.slice(first, last).trim()
}

function excerpt(root, range, messages) {
  if (root.id === 'refText') {
    const lines = [...root.querySelectorAll('.refLine>span')].filter((n) => range.intersectsNode(n))
    if (!lines.length) return
    const target = root.dataset.paper.replace(/:\d+$/, ':' + lines[0].previousElementSibling.textContent)
    return {
      kind: 'paper',
      target,
      quote: lines
        .map((line) => picked(line, range))
        .join('\n')
        .trim(),
    }
  }
  if (root.matches('pre')) {
    const box = root.closest('.signature')
    const target = box.dataset.reader || box.querySelector('[data-key]')?.dataset.key || ''
    return { kind: 'lean', target, quote: range.toString().trim() }
  }
  if (root.hasAttribute('data-quote-claim'))
    return { kind: 'claim', target: root.dataset.quoteClaim, quote: picked(root, range) }
  const at = Number(root.closest('[data-message]').dataset.message)
  const message = messages?.find((m) => m.id === at)
  if (!message?.text || !['user', 'pilot', 'owner'].includes(message.role)) return
  return { kind: 'message', role: message.role, at, quote: picked(root, range, message.text) }
}

// Keep both endpoints and direction. A refreshed reader must not inherit an old selection.
export function readerSelection() {
  const input = document.activeElement
  if (input instanceof HTMLTextAreaElement) {
    const { value, selectionStart, selectionEnd, selectionDirection, scrollTop } = input
    return () => {
      if (document.activeElement !== input || input.value !== value) return
      input.setSelectionRange(selectionStart, selectionEnd, selectionDirection)
      input.scrollTop = scrollTop
    }
  }
  const selection = getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return
  const root = element(selection.getRangeAt(0).commonAncestorContainer)
  if (!root?.closest(sourceSelector + ',.pdfTextLayer')) return
  const { anchorNode, anchorOffset, focusNode, focusOffset } = selection
  const valid = (node, offset) =>
    node.isConnected && offset <= (node.nodeType === 3 ? node.length : node.childNodes.length)
  return () => {
    if (
      !document.querySelector('dialog[open]') &&
      valid(anchorNode, anchorOffset) &&
      valid(focusNode, focusOffset)
    )
      selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset)
  }
}

export function enableQuoting({ ic, messages, attach, toast }) {
  const tool = document.createElement('button')
  tool.type = 'button'
  tool.id = 'quoteTool'
  tool.hidden = true
  tool.innerHTML = ic('quote', 16) + t('引用到对话', 'Quote in chat')
  document.body.append(tool)
  let selected,
    frame,
    watching = false
  function hide() {
    cancelAnimationFrame(frame)
    tool.hidden = true
    selected = null
  }
  function position() {
    if (!watching) return
    const selection = getSelection()
    if (selection?.rangeCount !== 1 || selection.isCollapsed || document.querySelector('dialog[open]'))
      return hide()
    const range = selection.getRangeAt(0)
    const root = element(range.commonAncestorContainer)?.closest(sourceSelector)
    if (
      !root?.isConnected ||
      root.closest('[inert],textarea,input,[contenteditable=true]') ||
      !range.toString().trim() ||
      element(range.startContainer)?.closest(sourceSelector) !== root ||
      element(range.endContainer)?.closest(sourceSelector) !== root
    )
      return hide()
    // The selection may be on screen but clipped inside a scrolling conversation.
    const rect = range.getBoundingClientRect()
    let { top, bottom, left, right } = rect
    for (let parent = root; parent && parent !== document.body; parent = parent.parentElement) {
      const style = getComputedStyle(parent)
      if (style.overflowX === 'visible' && style.overflowY === 'visible') continue
      const clip = parent.getBoundingClientRect()
      if (style.overflowY !== 'visible') {
        top = Math.max(top, clip.top)
        bottom = Math.min(bottom, clip.bottom)
      }
      if (style.overflowX !== 'visible') {
        left = Math.max(left, clip.left)
        right = Math.min(right, clip.right)
      }
    }
    top = Math.max(top, 0)
    bottom = Math.min(bottom, innerHeight)
    left = Math.max(left, 0)
    right = Math.min(right, innerWidth)
    if (bottom <= top || right <= left) return hide()
    selected = { root, range: range.cloneRange() }
    tool.hidden = false
    const { width, height } = tool.getBoundingClientRect()
    tool.style.left = Math.max(8, Math.min(innerWidth - width - 8, (left + right - width) / 2)) + 'px'
    tool.style.top =
      (top > height + 10 ? top - height - 6 : Math.min(bottom + 6, innerHeight - height - 8)) + 'px'
  }
  function schedule() {
    if (!watching) return
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(position)
  }
  function changed() {
    watching = !getSelection()?.isCollapsed
    if (watching) schedule()
    else hide()
  }
  document.addEventListener('selectionchange', changed)
  // A second click can finish selection after dblclick, or produce no
  // selectionchange for the same word. Inspect the final native selection.
  let settled
  function settle(event) {
    const root = element(event.target)?.closest(sourceSelector)
    if (!root || element(event.target)?.closest('button,a,input,textarea,[contenteditable=true]')) return
    cancelAnimationFrame(settled)
    settled = requestAnimationFrame(() => {
      const s = getSelection()
      if (
        !root.isConnected ||
        s?.isCollapsed ||
        !root.contains(s?.anchorNode) ||
        !root.contains(s?.focusNode)
      )
        return
      watching = true
      position()
    })
  }
  for (const type of ['dblclick', 'pointerup', 'keyup']) document.addEventListener(type, settle, true)
  document.addEventListener(
    'pointerdown',
    (event) => {
      cancelAnimationFrame(settled)
      if (!tool.contains(event.target) && !element(event.target)?.closest(sourceSelector)) {
        watching = false
        hide()
      }
    },
    true,
  )
  document.addEventListener('scroll', schedule, true)
  window.addEventListener('resize', schedule)
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') cancelAnimationFrame(settled)
      if (!tool.hidden && e.key === 'Escape' && !document.querySelector('dialog[open]')) {
        watching = false
        hide()
        e.stopPropagation()
      }
    },
    true,
  )
  tool.onmousedown = (e) => e.preventDefault()
  tool.onclick = () => {
    // A click must not silently attach a new selection under an old button.
    const before = selected
    position()
    if (
      !selected?.root.isConnected ||
      selected.root !== before?.root ||
      selected.range.compareBoundaryPoints(Range.START_TO_START, before.range) !== 0 ||
      selected.range.compareBoundaryPoints(Range.END_TO_END, before.range) !== 0
    )
      return hide()
    const item = excerpt(selected.root, selected.range, messages())
    watching = false
    hide()
    if (!item?.quote) return toast(t('请在同一段正文中选择内容', 'Select a passage within one paragraph'))
    getSelection().removeAllRanges()
    attach(item)
  }
  // Removing the selected text does not always dispatch selectionchange.
  return () => {
    if (selected && !selected.root.isConnected) {
      watching = false
      hide()
    } else schedule()
  }
}

// Patch by message identity. In particular, gaining a next message changes
// the action footer, but must not detach the user's selected paragraph.
export function updateHistory(history, html, messages, reset) {
  const fragment = document.createElement('template')
  fragment.innerHTML = html
  const source = new Map(messages.map((m) => [String(m.id), m.text]))
  const old = new Map()
  for (const row of [...history.children]) {
    if (reset || !source.has(row.dataset.message)) row.remove()
    else old.set(row.dataset.message, row)
  }
  let next = history.firstElementChild
  for (const row of [...fragment.content.children]) {
    const id = row.dataset.message
    const prev = old.get(id)
    const mark = row.outerHTML
    const raw = source.get(id)
    let keep = row
    if (prev && prev.className === row.className && prev._quoteSource === raw) {
      if (prev._quoteHTML === mark) keep = prev
      else {
        const body = (el) => el.querySelector(':scope > .chatBody, :scope > div > .chatBody')
        const prior = body(prev),
          fresh = body(row)
        if (prior && fresh && prior.isEqualNode(fresh)) {
          // Keep the ancestor chain connected while updating its siblings.
          for (const child of [...prior.parentNode.childNodes]) if (child !== prior) child.remove()
          while (fresh.previousSibling) prior.before(fresh.parentNode.firstChild)
          while (fresh.nextSibling) prior.after(fresh.parentNode.lastChild)
          keep = prev
        }
      }
    }
    keep._quoteHTML = mark
    keep._quoteSource = raw
    if (prev && prev !== keep) {
      if (next === prev) next = prev.nextElementSibling
      prev.remove()
    }
    if (next !== keep) history.insertBefore(keep, next)
    next = keep.nextElementSibling
  }
  history._html = html
}

// One transient, nonmodal reader. It is disposed when the source leaves
// the viewport or is replaced, including a thread switch behind a popover.
let opened
export function showQuote(anchor, label, html, locate) {
  const same = opened?.anchor === anchor
  opened?.close()
  if (same || !anchor.isConnected) return
  const pop = document.createElement('div')
  pop.id = 'quotePeek'
  pop.popover = 'manual'
  pop.setAttribute('role', 'region')
  pop.setAttribute('aria-label', label)
  pop.innerHTML = '<div class="chatBody quotePreview">' + html + '</div>'
  const reader = pop.firstElementChild
  if (locate) {
    const back = document.createElement('button')
    back.type = 'button'
    back.id = 'quoteBack'
    back.textContent = t('定位原文', 'Show original')
    back.onclick = () => {
      close()
      locate()
    }
    pop.append(back)
  }
  const controller = new AbortController()
  const opts = { signal: controller.signal, capture: true }
  let frame
  function close(focus = false) {
    controller.abort()
    cancelAnimationFrame(frame)
    observer.disconnect()
    if (pop.matches(':popover-open')) pop.hidePopover()
    pop.remove()
    anchor.setAttribute('aria-expanded', 'false')
    anchor.removeAttribute('aria-controls')
    if (focus && anchor.isConnected) anchor.focus({ preventScroll: true })
    opened = null
  }
  function place() {
    if (!anchor.isConnected || anchor.closest('[inert]') || !anchor.getClientRects().length) return close()
    const r = anchor.getBoundingClientRect()
    const container = anchor.closest('#ownerList,#ownerClips')?.getBoundingClientRect()
    const height = window.visualViewport?.height || innerHeight
    const width = window.visualViewport?.width || innerWidth
    const y = window.visualViewport?.offsetTop || 0,
      x = window.visualViewport?.offsetLeft || 0
    if (
      r.bottom <= Math.max(y, container?.top ?? y) ||
      r.top >= Math.min(y + height, container?.bottom ?? y + height)
    )
      return close()
    const above = r.top - y - 16,
      below = y + height - r.bottom - 16
    pop.style.maxWidth = Math.min(440, width - 20) + 'px'
    pop.style.maxHeight = Math.max(72, Math.min(height * 0.53, Math.max(above, below))) + 'px'
    const up = above >= pop.offsetHeight || above > below
    pop.dataset.side = up ? 'above' : 'below'
    const left = Math.max(x + 10, Math.min(x + width - pop.offsetWidth - 10, r.left))
    const top = Math.max(
      y + 8,
      Math.min(y + height - pop.offsetHeight - 8, up ? r.top - pop.offsetHeight - 7 : r.bottom + 7),
    )
    pop.style.left = left + 'px'
    pop.style.top = top + 'px'
    reader.tabIndex = reader.scrollHeight > reader.clientHeight ? 0 : -1
  }
  function reposition(e) {
    if (e?.target instanceof Node && pop.contains(e.target)) return
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(place)
  }
  const observer = new ResizeObserver(reposition)
  observer.observe(anchor)
  observer.observe(pop)
  document.body.append(pop)
  // WebKit does not focus a button on mouse activation.
  anchor.focus({ preventScroll: true })
  pop.showPopover({ source: anchor })
  opened = { anchor, close }
  anchor.setAttribute('aria-expanded', 'true')
  anchor.setAttribute('aria-controls', pop.id)
  place()
  if (!pop.isConnected) return
  const outside = (e) => {
    if (!pop.contains(e.target) && !anchor.contains(e.target)) close()
  }
  document.addEventListener('pointerdown', outside, opts)
  document.addEventListener('focusin', outside, opts)
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        close(true)
      } else if (e.key === 'Tab' && !e.shiftKey && e.target === anchor) {
        const target = pop.querySelector('[tabindex="0"],button')
        if (target) {
          e.preventDefault()
          target.focus({ preventScroll: true })
        }
      }
    },
    opts,
  )
  window.addEventListener('scroll', reposition, opts)
  window.addEventListener('resize', reposition, opts)
  window.visualViewport?.addEventListener('resize', reposition, opts)
  window.visualViewport?.addEventListener('scroll', reposition, opts)
}
