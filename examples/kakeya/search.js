import { t as tr } from './i18n.js?v=0.23.1-r1'
// Common behavior for local search surfaces. Always mark escaped text, not markup.
import { highlight, formulaMatch, pdfPattern as literalPattern, wordPattern } from './library.js?v=0.23.1-r1'
import { mathSummary, mathText } from './math.js?v=0.23.1-r1'
export { formulaMatch }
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

// Resolve names independently of the UI language and of the paper's language.
const statementKinds = {
  定理: 'theorem',
  命题: 'proposition',
  引理: 'lemma',
  推论: 'corollary',
  定义: 'definition',
  示例: 'example',
  例: 'example',
  猜想: 'conjecture',
  断言: 'claim',
  注记: 'remark',
}
const names = [...new Set([...Object.keys(statementKinds), ...Object.values(statementKinds)])].join('|')
const statementNumber = '(\\d+(?:\\.\\d+)*)'
const numbered = new RegExp(
  '^(completion *of *)?(' + Object.values(statementKinds).join('|') + ') *' + statementNumber + '$',
  'u',
)
// Keep the same boundaries as source.pdf_pattern on the original glyphs.
export function pdfStatement(query, flags = 'gu') {
  const m = numbered.exec(fold(query))
  if (!m) return
  const boundary = "(?<![\\p{L}\\p{N}_.'’])"
  const prefix = m[1]
    ? boundary + 'completion *of *'
    : '(?:' + boundary + '|(?<=' + boundary + 'completion *of))'
  const digits = literalPattern(m[3]).source.slice(1, -1).replaceAll('\\.', '[.．]')
  return new RegExp(
    '(' + prefix + m[2] + ' *' + digits + ")(?![\\p{L}\\p{N}_'’′]|[.．][\\p{L}\\p{N}_])",
    flags.includes('i') ? flags : flags + 'i',
  )
}
export function pdfPattern(query, flags) {
  return pdfStatement(query, flags) || literalPattern(query, flags)
}
const indexedStatement = new RegExp('^(' + names + '|prop\\.?|p)\\s*' + statementNumber + '$', 'u')
export function statementTarget(query, math) {
  const match = indexedStatement.exec(fold(query).trim())
  if (!match) return
  const kind = statementKinds[match[1]] || (match[1].startsWith('p') ? 'proposition' : match[1])
  let number = match[2]
  // Keep P54 as a shortcut for 5.4 only if no literal 54 exists and the expansion is unique.
  if (kind === 'proposition' && !number.includes('.')) {
    const numbers = new Set(math.filter((m) => m.kind === kind).map((m) => fold(m.number)))
    const compact = [...numbers].filter((n) => n.replaceAll('.', '') === number)
    if (!numbers.has(number) && compact.length === 1) number = compact[0]
  }
  return { kind, number }
}

const citationPart = new RegExp('(?<![a-z])(' + names + ')\\s*' + statementNumber + '|第\\s*\\d+\\s*页', 'gu')
export function bibliographyQuery(query, esc) {
  // Keep each location intact before splitting free text. Match original text so
  // the highlighted spans retain the spacing and digit widths of the edition.
  const normalized = fold(query)
  const patterns = []
  let rest = '',
    start = 0
  for (const part of normalized.matchAll(citationPart)) {
    const [phrase, name, number] = part
    const gap = normalized.slice(start, part.index)
    // Ignore separators only between two locations. Free text and DOIs stay literal.
    if (!patterns.length || !/^[\s,、·]*$/u.test(gap)) rest += gap + ' '
    start = part.index + phrase.length
    if (name) {
      const prefix = /^[a-z]/.test(name) ? '(?<![a-z])' : ''
      const digits = pdfPattern(number).source.replaceAll('\\.', '[.．]')
      patterns.push(new RegExp(prefix + name + '\\s*' + digits + '(?![0-9０-９]|[.．][0-9０-９])', 'iu'))
    } else patterns.push(pdfPattern(phrase, 'u'))
  }
  rest += normalized.slice(start)
  const tokens = words(rest)
  const basic = marker(rest, esc)
  const exact = patterns.length && new RegExp(patterns.map((p) => p.source).join('|'), 'giu')
  function accepts(x) {
    return (
      patterns.every((p) => p.test(x.text || x.title || '')) &&
      (!tokens.length || matches(tokens, x.key, x.text, x.title, x.arxiv, x.doi))
    )
  }
  function hl(text) {
    if (!exact) return basic(text)
    let out = '',
      from = 0
    for (const hit of text.matchAll(exact)) {
      out += basic(text.slice(from, hit.index)) + '<mark>' + esc(hit[0]) + '</mark>'
      from = hit.index + hit[0].length
    }
    return out + basic(text.slice(from))
  }
  return { accepts, hl }
}

function firstMatch(s, tokens) {
  if (!tokens.length) return 0
  const search = fold(s),
    i =
      tokens
        .map((t) => search.indexOf(t))
        .filter((n) => n >= 0)
        .sort((a, b) => a - b)[0] || 0
  return originalOffset(s, search, i)
}
function originalOffset(s, search, i) {
  // A narrow result must keep the hit near the start even at the end of a short
  // string. Compatibility forms can expand into several search characters.
  let at = i
  if (i && search.length !== s.length) {
    at = 0
    let offset = 0
    for (const ch of s) {
      offset += fold(ch).length
      if (offset > i) break
      at += ch.length
    }
  }
  return at
}
export function mathExcerpt(text, tokens, hl, formula, limit = 84) {
  const s = String(text).replace(/\s+/g, ' ')
  const hit = formula ? formula.find(s) : { start: firstMatch(s, tokens) }
  const highlight = formula?.find || ((raw) => tokens.some((t) => fold(raw).includes(t)))
  return mathText(mathSummary(s, limit, hit), hl, true, highlight)
}
export function excerpt(text, tokens, limit = 84, lead) {
  if (!text) return ''
  const s = String(text).replace(/\s+/g, ' ')
  const anchored = lead != null && tokens.length
  if (s.length <= limit && !anchored) return s
  let start = Math.max(0, firstMatch(s, tokens) - (lead ?? 14))
  if (!anchored) start = Math.min(s.length - limit, start)
  if (start && /[\uDC00-\uDFFF]/.test(s[start])) start--
  let end = start + limit
  if (/[\uDC00-\uDFFF]/.test(s[end])) end++
  return (start ? '…' : '') + s.slice(start, end) + (s.length > end ? '…' : '')
}
// Prefer the complete expression, then a dense group of meaningful terms.
// Only the offsets use folded text. Never show the normalized spelling.
export function searchSnippet(query, esc, limit = 84) {
  const tokens = words(query)
  const formula = formulaMatch(query, esc)
  const meaningful = tokens.filter((s) => /[\p{L}\p{N}]/u.test(s) && !/^[a-z]$/.test(s))
  const terms = meaningful.length ? meaningful : tokens
  const hl = marker(terms.join(' '), esc)
  return (value) => {
    const s = String(value ?? '').replace(/\s+/g, ' ')
    const exact = formula?.find(s)
    if (exact) {
      const { start, end } = exact
      let left = Math.max(0, start - 6),
        right = end + 16
      if (/[\uDC00-\uDFFF]/.test(s[left])) left--
      if (/[\uDC00-\uDFFF]/.test(s[right])) right++
      return (
        (left ? '…' : '') +
        esc(s.slice(left, start)) +
        '<mark>' +
        esc(s.slice(start, end)) +
        '</mark>' +
        esc(s.slice(end, right)) +
        (s.length > right ? '…' : '')
      )
    }
    if (terms.length < 2) return hl(excerpt(s, terms, limit, 6))
    const text = fold(s)
    const seen = new Map()
    let best = [],
      span = Infinity
    for (const hit of text.matchAll(wordPattern(terms))) {
      const term = hit[0]
      seen.delete(term)
      seen.set(term, hit.index)
      for (const [key, pos] of seen) {
        if (hit.index - pos < limit / 2) break
        seen.delete(key)
      }
      const width = hit.index + term.length - seen.values().next().value
      if (seen.size > best.length || (seen.size === best.length && width < span)) {
        best = [...seen]
        span = width
      }
    }
    if (!best.length) return esc(excerpt(s, [], limit))
    const other = terms.find((term) => !best.some(([k]) => k === term) && text.includes(term))
    const pos = originalOffset(s, text, best[0][1])
    let from = Math.max(0, pos - 6)
    if (/[\uDC00-\uDFFF]/.test(s[from])) from--
    let end = Math.min(s.length, from + (other ? Math.max(span + 6, 22) : limit))
    if (/[\uDC00-\uDFFF]/.test(s[end])) end++
    const body = (from ? '…' : '') + s.slice(from, end) + (end < s.length ? '…' : '')
    return hl(body + (other && !fold(body).includes(other) ? ' ' + excerpt(s, [other], 24, 3) : ''))
  }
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
export function followResult(restore, visit, label, available) {
  if (available && !available()) return
  const id = ++ticket
  paths.set(id, { restore, visit, label, available })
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
    if (result && (!nav.available || nav.available())) await nav.visit()
    else {
      back.hidden = true
      await nav.restore()
    }
  } catch {
    back.hidden = true
  }
})

// Tenon inserts literal line-break hints inside identifiers in exported TeX.
// Keep the raw source intact, including the hints between highlighted parts.
export function texPattern(q) {
  if (q.length < 2 || q.length > 200 || !/^[\p{L}\p{N}_'./]+$/u.test(q)) return
  return new RegExp(
    [...q].map((c) => (c === '_' ? '\\\\?_' : c === '.' ? '\\.' : c)).join('(?:\\\\allowbreak\\{\\})?'),
    'giu',
  )
}
export function texMarker(q, esc, fallback) {
  const pattern = texPattern(q)
  if (!pattern) return fallback
  return (s) => {
    if (!s.includes('\\allowbreak{}') && !s.includes('\\_')) return fallback(s)
    let html = '',
      pos = 0
    for (const m of s.matchAll(pattern)) {
      html +=
        esc(s.slice(pos, m.index)) +
        m[0]
          .split('\\allowbreak{}')
          .map((part) => '<mark>' + esc(part) + '</mark>')
          .join('\\allowbreak{}')
      pos = m.index + m[0].length
    }
    return pos ? html + esc(s.slice(pos)) : fallback(s)
  }
}
