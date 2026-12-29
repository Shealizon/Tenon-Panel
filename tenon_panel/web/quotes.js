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
  let selected, frame
  function hide() {
    tool.hidden = true
    selected = null
  }
  function position() {
    const selection = getSelection()
    if (!selection.rangeCount || selection.isCollapsed || document.querySelector('dialog[open]'))
      return hide()
    const range = selection.getRangeAt(0)
    const root = element(range.commonAncestorContainer)?.closest(sourceSelector)
    if (!root || !root.isConnected) return hide()
    const rect = range.getBoundingClientRect()
    if (!rect.height || rect.bottom < 0 || rect.top > innerHeight) return hide()
    selected = { root, range: range.cloneRange() }
    tool.hidden = false
    const { width, height } = tool.getBoundingClientRect()
    tool.style.left =
      Math.max(8, Math.min(innerWidth - width - 8, rect.left + (rect.width - width) / 2)) + 'px'
    tool.style.top =
      (rect.top > height + 10 ? rect.top - height - 6 : Math.min(rect.bottom + 6, innerHeight - height - 8)) +
      'px'
  }
  document.addEventListener('selectionchange', () => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(position)
  })
  document.addEventListener('scroll', hide, true)
  window.addEventListener('resize', hide)
  document.addEventListener(
    'keydown',
    (e) => {
      if (!tool.hidden && e.key === 'Escape' && !document.querySelector('dialog[open]')) {
        hide()
        e.stopPropagation()
      }
    },
    true,
  )
  tool.onmousedown = (e) => e.preventDefault()
  tool.onclick = () => {
    if (!selected?.root.isConnected) return hide()
    const item = excerpt(selected.root, selected.range, messages())
    hide()
    if (!item?.quote) return toast(t('请在同一段正文中选择内容', 'Select a passage within one paragraph'))
    getSelection().removeAllRanges()
    attach(item)
  }
}
