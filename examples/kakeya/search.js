import { t as tr } from './i18n.js?v=3'
// Common behavior for local search surfaces. Always mark escaped text, not markup.
import { highlight } from './library.js?v=3'
export const fold = (s) =>
  String(s ?? '')
    .normalize('NFKC')
    .toLowerCase()
export const words = (q) =>
  [...new Set(fold(q).trim().split(/\s+/).filter(Boolean))].sort((a, b) => b.length - a.length)
export function matches(tokens, ...fields) {
  const text = fold(fields.join(' '))
  return tokens.every((t) => text.includes(t))
}
export function excerpt(text, tokens, limit = 84) {
  if (!text) return ''
  const s = String(text).replace(/\s+/g, ' ')
  if (s.length <= limit) return s
  const search = fold(s),
    i =
      tokens
        .map((t) => search.indexOf(t))
        .filter((n) => n >= 0)
        .sort((a, b) => a - b)[0] || 0
  const start = Math.min(s.length - limit, Math.max(0, i - 14))
  return (start ? '…' : '') + s.slice(start, start + limit) + (s.length > start + limit ? '…' : '')
}
export function marker(q, esc) {
  const tokens = words(q)
  if (!tokens.length) return esc
  const basic = highlight(tokens, esc)
  return (value) => {
    const text = String(value ?? '')
    // Match compatibility forms like full-width Latin text without rewriting the source.
    if (text.normalize('NFKC') === text) return basic(text)
    const folded = fold(text),
      spans = []
    let i = 0
    for (const ch of text) {
      for (let n = fold(ch).length; n--;) spans.push([i, i + ch.length])
      i += ch.length
    }
    let from = 0,
      out = ''
    for (let n = 0; n < folded.length; n++) {
      const match = tokens.find((t) => folded.startsWith(t, n))
      if (!match) continue
      const a = spans[n]?.[0],
        b = spans[n + match.length - 1]?.[1]
      if (a >= from && b) {
        out += esc(text.slice(from, a)) + '<mark>' + esc(text.slice(a, b)) + '</mark>'
        from = b
      }
      n += match.length - 1
    }
    return out + esc(text.slice(from))
  }
}

// File search is literal and leaves line numbers, syntax markup and clipboard text intact.
export function markLines(panel, query) {
  for (const m of panel.querySelectorAll('mark[data-find]')) m.replaceWith(m.textContent)
  if (!query) return []
  const hits = [],
    needle = query.toLowerCase()
  panel.normalize()
  for (const row of panel.querySelectorAll('[data-line]')) {
    const text = row.textContent.toLowerCase()
    let at = text.indexOf(needle)
    if (at < 0) continue
    hits.push(row)
    const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT)
    let node,
      pos = 0
    const ranges = []
    while ((node = walker.nextNode()) && at >= 0) {
      const end = pos + node.length
      while (at >= 0 && at < end) {
        const stop = at + needle.length
        ranges.push([node, Math.max(0, at - pos), Math.min(stop, end) - pos])
        if (stop > end) break
        at = text.indexOf(needle, stop)
      }
      pos = end
    }
    for (const [n, a, b] of ranges.reverse()) {
      const part = n.splitText(a)
      part.splitText(b - a)
      const m = document.createElement('mark')
      m.dataset.find = ''
      part.replaceWith(m)
      m.append(part)
    }
  }
  return hits
}

// Arrow keys keep focus in the input, including after a result refresh.
const rows = {
  pilotQ: '#pilotResults [data-pilot=hit],#pilotResults summary',
  threadQuery: '#threadList .pilotThread',
  librarySearch: '#libraryList .libraryRow',
  psQuery: '#psShelf [data-ps=detail],#psContent [data-ps=block]',
  psLookup: '#psPaths [data-path]',
  psSourceQuery: '#psRuns [data-ps=source]',
  psFilter: '#psOptions input:not(:disabled)',
  search: '#choices .choice',
  proofQuery: '#claimResults [data-node]',
  compare: '.pmList [data-project=pair]',
}
function resultsFor(input) {
  const selector = rows[input.id || input.name]
  return selector
    ? [...document.querySelectorAll(selector)].filter(
        (b) => !b.closest('[inert]') && b.getClientRects().length,
      )
    : []
}
export function focusRow(input, row) {
  document.getElementById(input.getAttribute('aria-activedescendant'))?.classList.remove('queryActive')
  input.removeAttribute('aria-activedescendant')
  if (!row) return
  row.id ||= 'searchOption' + ++option
  input.setAttribute('aria-activedescendant', row.id)
  row.classList.add('queryActive')
  row.scrollIntoView({ block: 'nearest' })
}
let option = 0
document.addEventListener(
  'keydown',
  (event) => {
    const input = event.target
    if (
      !input.matches?.('input[type=search]') ||
      !rows[input.id || input.name] ||
      event.isComposing ||
      event.keyCode === 229 ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey
    )
      return
    if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return
    const rowsHere = resultsFor(input)
    if (!rowsHere.length) return
    const index = rowsHere.findIndex((b) => b.classList.contains('queryActive'))
    event.preventDefault()
    if (event.key === 'Enter') rowsHere[Math.max(0, index)].click()
    else
      focusRow(
        input,
        rowsHere[
          event.key === 'ArrowDown'
            ? Math.min(index + 1, rowsHere.length - 1)
            : index < 0
              ? rowsHere.length - 1
              : Math.max(0, index - 1)
        ],
      )
  },
  true,
)
document.addEventListener(
  'input',
  (e) => {
    if (e.target.matches('input[type=search]')) focusRow(e.target, null)
  },
  true,
)

// Browsing a result must not rerun a chat turn. Retain navigation callbacks only
// for this document. Search terms and transcripts stay out of URLs and history.
const paths = new Map()
let ticket = Date.now()
const back = document.createElement('button')
back.id = 'searchReturn'
back.hidden = true
back.type = 'button'
back.title = tr('返回搜索结果', 'Back to search results')
back.setAttribute('aria-label', back.title)
back.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l-6 7 6 7M3 12h18"/></svg><span>${tr('返回搜索', 'Back to search')}</span>`
document.querySelector('header .tools')?.prepend(back)
back.onclick = () => history.back()
document.addEventListener(
  'click',
  (e) => {
    if (e.target.closest('#home,nav [data-page],[data-select]')) back.hidden = true
  },
  true,
)
function labelBack(label) {
  back.querySelector('span').textContent = label || tr('返回搜索', 'Back to search')
  back.title = label || tr('返回搜索结果', 'Back to search results')
  back.setAttribute('aria-label', back.title)
}
export function followResult(restore, visit, label) {
  const id = ++ticket
  paths.set(id, { restore, visit, label })
  labelBack(label)
  if (paths.size > 16) paths.delete(paths.keys().next().value)
  history.replaceState({ search: id }, '')
  history.pushState({ result: id }, '')
  back.hidden = false
  return visit()
}
window.addEventListener('popstate', async (e) => {
  const { search, result } = e.state || {}
  const nav = paths.get(search || result)
  back.hidden = !nav || !result
  if (!nav) return
  labelBack(nav.label)
  try {
    if (result) await nav.visit()
    else await nav.restore()
  } catch {
    back.hidden = true
  }
})
