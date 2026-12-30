import { t as tr } from './i18n.js?v=0.23.1-r1'
// Share one parser between Markdown, ordinary prose and compact project views.
// Never run a second DOM-wide pass over code, raw user text or entity markup.
const cache = new Map()
const displayEnv =
  /^\\begin\{(align\*?|aligned|equation\*?|gather\*?|gathered|cases|[pbBvV]?matrix|split|alignat\*?)\}/
const escape = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m],
  )
const mathStart = /[\\$\x60]/g
export const hasMath = (text) => /\$|\\(?:\[|\(|begin\{)/.test(text || '')
let projectMacros = {},
  source = ''

// Allow simple notation from this project. KaTeX receives a fresh copy per
// formula, never sharing \def / \gdef state or trusting HTML-producing macros.
export function useMathMacros(text = '') {
  if (text === source) return
  source = text
  projectMacros = {}
  cache.clear()
  const pattern =
    /\\(?:newcommand|providecommand)\s*\{(\\[a-zA-Z]{1,32})\}\s*(?:\[[1-4]\]\s*)?\{((?:[^{}\r\n]|\{[^{}\r\n]*\}){1,256})\}/g
  for (const m of String(text).slice(0, 64000).matchAll(pattern)) {
    if (Object.keys(projectMacros).length >= 48) break
    if (!/\\(?:def|gdef|html|href|url|include|csname|expandafter|global|newcommand|require|verb)/.test(m[2]))
      projectMacros[m[1]] = m[2]
  }
}

export function* spans(s) {
  const scan = new RegExp(mathStart)
  for (let m; (m = scan.exec(s));) {
    let start = m.index,
      open = m[0],
      close = open,
      env = false
    if (open === '\x60') {
      const width = s.slice(start).match(/^\x60+/)[0].length
      const end = s.indexOf('\x60'.repeat(width), start + width)
      if (end < 0 && width >= 3) return
      if (end >= 0) scan.lastIndex = end + width
      continue
    }
    if (open === '\\') {
      const next = s[start + 1]
      if (next === '[' || next === '(') {
        open += next
        close = next === '[' ? '\\]' : '\\)'
      } else if (next === 'b' && (env = s.slice(start, start + 44).match(displayEnv))) {
        open = env[0]
        close = '\\end{' + env[1] + '}'
      } else {
        scan.lastIndex++
        continue
      }
    } else if (s[start + 1] === '$') open = close = '$$'
    else if (/\s/.test(s[start + 1])) continue
    const from = start + open.length
    let end = from
    while (end < s.length && end - from <= 8192) {
      if (s.startsWith(close, end)) break
      if (open === '$' && s[end] === '\n') break
      end += s[end] === '\\' ? 2 : 1
    }
    if (!s.startsWith(close, end) || end === from || end - from > 8192) {
      // Do not consume half an equation while receiving streaming deltas.
      if (end >= s.length) return
      scan.lastIndex = end + 1
      continue
    }
    scan.lastIndex = end + close.length
    const display = open !== '$' && open !== '\\('
    const punctuation = !display && /[，。、；：！？]/.test(s[scan.lastIndex]) ? s[scan.lastIndex++] : ''
    const raw = s.slice(start, scan.lastIndex)
    yield { start, end: scan.lastIndex, raw, body: env ? raw : s.slice(from, end), display, punctuation }
  }
}

// Only let a pair of independent equations wrap at an explicit wide space.
// Keep the original TeX on a single control for zoom, keyboard use and copy.
function displayPair(body) {
  if (!body.includes('\\qquad') || /%|\\(?:begin|tag|color|def|gdef|global|(?:re)?newcommand)\b/.test(body))
    return
  const parts = body.split(/(?<=[^\\],)\s*\\qquad\b\s*/)
  if (parts.length === 2 && parts.every((part) => part.includes('=') && balanced(part))) return parts
}

export function formula({ body, display }, compact = false) {
  if (!globalThis.katex || !body.trim()) return '<span class="mdMath">' + escape(body) + '</span>'
  const key = (display && !compact ? 'D' : 'I') + body
  let html = cache.get(key)
  if (!html) {
    try {
      const render = (source) =>
        globalThis.katex.renderToString(source, {
          displayMode: display && !compact,
          throwOnError: true,
          trust: false,
          maxExpand: 500,
          maxSize: 15,
          strict: 'ignore',
          macros: { ...projectMacros },
        })
      const pair = display && !compact && displayPair(body)
      if (pair) {
        try {
          html = pair.map(render).join('')
        } catch {} // A delimiter or macro may span the two halves.
      }
      html ||= render(body)
      if (html.length > 360000) throw new Error()
    } catch {
      html = '<code class="texRaw">' + escape(body) + '</code>'
    }
    if (cache.size >= 256) cache.delete(cache.keys().next().value)
    if (html.length < 48000) cache.set(key, html)
  }
  // Avoid nested controls inside an already clickable mention or preview.
  if (compact) return '<span class="mathCompact">' + html + '</span>'
  return (
    '<span class="mdMath' +
    (display ? ' mdDisplay' : '') +
    '" role="button" tabindex="0" ' +
    `aria-label="${tr('查看公式', 'View formula')} ` +
    escape(body) +
    `" title="${tr('放大公式 复制', 'Enlarge formula Copy')} LaTeX" data-tex="` +
    escape(body) +
    '">' +
    html +
    '</span>'
  )
}

function mathSpan(span, compact = false) {
  const html = formula(span, compact)
  // Browsers permit a line break between an atomic inline equation and
  // its Chinese punctuation. Keep them together, even in narrow sidebars.
  return span.punctuation ? '<span class="mathUnit">' + html + span.punctuation + '</span>' : html
}

export function mathText(text, plain = escape, compact = false, highlight) {
  const s = String(text ?? '')
  if (!hasMath(s)) return plain(s)
  let at = 0,
    out = ''
  for (const span of spans(s)) {
    const html = mathSpan(span, compact)
    out += plain(s.slice(at, span.start)) + (highlight?.(span.raw) ? '<mark>' + html + '</mark>' : html)
    at = span.end
  }
  return out + plain(s.slice(at))
}

// Convert only script runs. NFKC on the entire formula would turn ℝ into R.
const subs = '₀-₉₊₋₌₍₎ₐ-ₜᵢⱼᵣᵤᵥ'
const supers = '⁰¹²³⁴-⁹⁺⁻⁼⁽⁾ⁱⁿᵃᵇᶜᵈᵉᶠᵍʰʲᵏˡᵐᵒᵖʳˢᵗᵘᵛʷˣʸᶻᵀ'
const scripts = new RegExp('([' + subs + ']+)|[' + supers + ']+(?:ᐟ[' + supers + ']+)?', 'gu')
const symbols = { '∂': '\\partial', Δ: '\\Delta ', '∈': '\\in ', ℝ: '\\mathbb{R}', ℂ: '\\mathbb{C}' }

function balanced(expr) {
  const closing = { '(': ')', '[': ']', '{': '}' }
  const stack = []
  for (const ch of expr) {
    if (closing[ch]) stack.push(closing[ch])
    else if (')]}'.includes(ch) && stack.pop() !== ch) return false
    else if (ch === ';' && !stack.length) return false
  }
  return stack.length === 0
}

// Old goals can contain bare Unicode notation. Only typeset short runs
// with mathematical symbols, never Lean code, Markdown or prose in English.
// Leave the source unchanged, including the parentheses in x^(-a).
export function goalMath(text) {
  if (!globalThis.katex || hasMath(text) || /[\\\x60$]/.test(text)) return text
  let budget = 64
  return text.replace(
    /[A-Za-z\dα-ωΑ-Ωℕℤℚℝℂ𝔸-𝕫\p{Lm}₀-ₜ⁰-ⁿ¹²³ᐟ_(){}\[\]^+×÷\/−=≤≥<>≠∈∩∪⊆∧∨→∑⋃∞∂|,;# \t-]+/gu,
    (part, offset) => {
      const expr = part.trim()
      if (!budget || expr.length > 128 || !/[α-ωΑ-Ωℕℤℚℝℂ𝔸-𝕫∈∩∪⊆∑⋃∞∂₀-ₜ⁰-ⁿ¹²³]/u.test(expr)) return part
      if (
        !balanced(expr) ||
        /[\p{Sm}\p{M}]/u.test((text[offset - 1] || '') + (text[offset + part.length] || '')) ||
        /[A-Za-z]{3}/.test(expr.replace(/\b(?:max|min|inf|sup)(?![a-zA-Z])/g, '')) ||
        /[{}]/.test(expr.replace(/[_^]\{[^{}]+\}/g, '')) ||
        /[_^](?:\d\d|\([^()]*$)/.test(expr)
      )
        return part
      const tex = expr
        .replace(/([_^])(\([^()]+\))/g, '$1{$2}')
        .replaceAll('#', '\\#')
        .replace(/\b(max|min|inf|sup)(?![a-zA-Z])/g, '\\mathrm{$1}')
        .replace(
          scripts,
          (s, sub) =>
            (sub ? '_' : '^') + '{' + s.normalize('NFKC').replaceAll('−', '-').replace('ᐟ', '/') + '}',
        )
        .replace(/[∂Δ∈ℝℂ]/gu, (c, i, s) =>
          c === '∂' && /[a-zA-Z]/.test(s[i + 1] || '') ? '\\partial ' : symbols[c],
        )
      budget--
      return part.replace(expr, () => '$' + tex + '$')
    },
  )
}

// Keep multiline equations and |s inside formulae out of the Markdown table
// parser. Tokens are restored by the inline parser only, never in attributes.
export function prepareMath(text) {
  const original = String(text ?? '').replaceAll('\uE000', '\uFFFD')
  const formulas = []
  let at = 0,
    out = ''
  if (hasMath(original))
    for (const span of spans(original)) {
      out += original.slice(at, span.start) + '\uE000' + formulas.length + '\uE000'
      formulas.push(span)
      at = span.end
    }
  return {
    text: out + original.slice(at),
    render: (i) => (formulas[i] ? mathSpan(formulas[i]) : ''),
    raw: (s) => s.replace(/\uE000(\d+)\uE000/g, (_, i) => formulas[i]?.raw || ''),
  }
}

export function mathSummary(text, limit, hit) {
  if (!text || text.length <= limit) return text || ''
  const at = hit?.start || 0
  let start = Math.max(0, Math.min(text.length - limit + 1, at - 14))
  let end = Math.max(start + limit - 1, hit?.end || 0)
  // Cut outside each formula. Keep the entire formula when it contains
  // the search hit (or when a summary starts with one long equation).
  if (hasMath(text))
    for (const span of spans(text)) {
      if (span.start >= end) break
      if (span.start < start && start < span.end) start = span.end <= at ? span.end : span.start
      if (span.end > end) {
        end = span.start <= at || span.start < (hit?.end || 0) ? span.end : span.start
        break
      }
    }
  if (/[\uDC00-\uDFFF]/.test(text[start])) start--
  if (/[\uDC00-\uDFFF]/.test(text[end])) end++
  return (start ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '')
}

function zoom(target) {
  const code = target.dataset.tex
  const dialog = document.createElement('dialog')
  dialog.className = 'mathZoom'
  dialog.setAttribute('aria-label', tr('数学公式', 'Formula'))
  dialog.innerHTML =
    '<div class="formulaPreview" tabindex="0">' +
    formula({ body: code, display: true }) +
    `</div><pre tabindex="0"></pre><footer><button type="button">${tr('复制 LaTeX', 'Copy LaTeX')}</button>` +
    `<button type="button" autofocus>${tr('关闭', 'Close')}</button></footer>`
  dialog.querySelector('pre').textContent = code
  dialog.querySelector('.mdMath').removeAttribute('tabindex')
  dialog.querySelector('.mdMath').removeAttribute('role')
  dialog.querySelector('[data-tex]').removeAttribute('title')
  const [copy, close] = dialog.querySelectorAll('button')
  if (target.querySelector('.texRaw')) copy.textContent = tr('复制原文', 'Copy source')
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(code)
      copy.textContent = tr('已复制', 'Copied')
    } catch {
      const range = document.createRange()
      range.selectNodeContents(dialog.querySelector('pre'))
      const selection = getSelection()
      selection.removeAllRanges()
      selection.addRange(range)
      copy.textContent = tr('已选中源码', 'Source selected')
    }
  }
  close.onclick = () => dialog.close()
  dialog.onclose = () => dialog.remove()
  dialog.onclick = (e) => {
    if (e.target === dialog) dialog.close()
  }
  document.body.append(dialog)
  dialog.showModal()
}
if (typeof document !== 'undefined') {
  const inspect = (e) => {
    if (e.type === 'keydown' && !['Enter', ' '].includes(e.key)) return
    const target = e.target.closest?.('.mdMath[role=button]')
    if (!target || e.target.closest('button,a,summary') || getSelection()?.toString()) return
    e.preventDefault()
    e.stopPropagation()
    zoom(target)
  }
  document.addEventListener('click', inspect, true)
  document.addEventListener('keydown', inspect, true)
}
