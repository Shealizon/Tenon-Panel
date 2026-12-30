import { t as tr } from './i18n.js?v=0.23.1-r1'
// Chat Markdown. Only this renderer and existing project references can emit
// HTML. Model text, code and filenames are data, including during streaming.
import { prepareMath } from './math.js?v=0.23.1-r1'

export function chatMarkdown(nodes, refs, esc) {
  let maths
  const { entities, reference, blockLink, actorRef, lib, tasks = [] } = refs
  const numbers = new Map()
  for (const n of nodes.values()) numbers.set(entities.claim(n.key).id, n)
  function mention(kind, key) {
    const project = !kind && key.match(/^project:(\d{8}-\d{6}-[0-9a-f]{10}):claim:(.+)$/u)
    if (project || (!entities && kind === 'claim')) {
      const claim = project ? project[2] : key
      return (
        refs.homeClaim?.(project ? project[1] : '', claim) ||
        `<span title="${tr('无法唯一定位命题', 'Claim unavailable or ambiguous')}">${esc(claim)}</span>`
      )
    }
    if (!entities) return ''
    if (kind === 'role') {
      const task = tasks.findLast((t) => t.agent === key || t.role === key.toLowerCase())
      return task ? actorRef(task, 'ref inlineActor') : ''
    }
    if (!kind || kind === 'claim') {
      const n = nodes.get(key) || numbers.get(key)
      if (n) return reference(n)
      if (kind)
        return (
          refs.earlier?.(key) ||
          `<span title="${tr('当前视图中暂无此命题', 'Claim unavailable in this view')}">${esc(key)}</span>`
        )
    }
    const block = lib?.byName.get(key) || lib?.byId.get(key)
    if (block && (kind !== 'def' || block.kind === 'definition')) return blockLink(block)
    return kind
      ? `<button class="lookup" data-query="${esc(key)}" title="${tr('在 Lean 库中搜索', 'Search Lean library')}">${esc(key)}</button>`
      : ''
  }

  // Never interpret generated links or code spans a second time. Unfinished
  // delimiters remain legible text until the next delta closes the span.
  const token = new RegExp(
    [
      /\\([\\|*_$~`\[\]])/,
      /`([^`\n]+)`/,
      /\[\[(?:(claim|def|block|role):)?([^\[\]\n]{1,512})\]\]/,
      /(?<!!)\[([^\[\]\n]{1,512})\]\((https?:\/\/[^\s()<>"']{1,2048})\)/,
      /(?<!\w)([TLCDMG]\d{2,12})(?!\w)/,
      /(?<mark>(?<!\w)__?|\*\*?|~~)(?=\S)([^\n]{1,2048}?)\k<mark>/,
      /\uE000(\d+)\uE000/,
    ]
      .map((re) => re.source)
      .join('|'),
    'g',
  )
  function inline(s, depth = 0) {
    if (depth === 4) return esc(maths.raw(s))
    let out = '',
      i = 0
    for (const m of s.matchAll(token)) {
      out += esc(s.slice(i, m.index))
      const [raw, literal, code, kind, key, label, url, id, mark, content, math] = m
      if (literal) out += esc(literal)
      else if (math) out += maths.render(math)
      else if (code) out += refs.code?.(code) || '<code>' + esc(code) + '</code>'
      else if (key || id) out += mention(kind, maths.raw(key || id).trim()) || esc(maths.raw(raw))
      else if (url)
        out += `<a href="${esc(maths.raw(url))}" target="_blank" rel="noopener noreferrer">${esc(maths.raw(label))}</a>`
      else {
        const tag = mark === '~~' ? 'del' : mark.length === 2 ? 'strong' : 'em'
        out += `<${tag}>${inline(content, depth + 1)}</${tag}>`
      }
      i = m.index + raw.length
    }
    return out + esc(s.slice(i))
  }

  const cols = (line) =>
    line
      .trim()
      .replace(/^\||(?<!\\)\|$/g, '')
      .split(/(?<!\\)\|/)
      .map((s) => s.trim())
  const item = /^(\s*)([-+*]|\d{1,6}\.)\s+(.+)$/
  return function render(text) {
    maths = prepareMath(String(text || '').replace(/\r\n?/g, '\n'))
    const lines = maths.text.split('\n')
    let html = '',
      paragraph = [],
      i = 0
    function flush() {
      if (paragraph.length) html += '<p>' + inline(paragraph.join('\n')) + '</p>'
      paragraph = []
    }
    function list(first, depth = 0) {
      const indent = first[1].length,
        ordered = first[2].endsWith('.'),
        tag = ordered ? 'ol' : 'ul'
      let result = ordered ? `<ol start="${parseInt(first[2], 10)}">` : '<ul>'
      while (i < lines.length) {
        const m = lines[i].match(item)
        if (!m || indent !== m[1].length || ordered !== m[2].endsWith('.')) break
        i++
        result += '<li>' + inline(m[3].replace(/^\[([ xX])\]\s/, (_, c) => (c === ' ' ? '☐ ' : '☑ ')))
        const child = lines[i]?.match(item)
        if (child && depth < 5 && child[1].length > indent) result += list(child, depth + 1)
        result += '</li>'
      }
      return result + `</${tag}>`
    }
    while (i < lines.length) {
      const line = lines[i]
      const fence = line.match(/^ *(\x60{3,}|~{3,})/)
      const title = line.match(/^ *(#{1,6})\s+(.+)/)
      const bullet = line.match(item)
      if (!line.trim()) {
        flush()
        i++
        continue
      }
      if (fence) {
        flush()
        const code = []
        i++
        while (i < lines.length && !lines[i].trim().startsWith(fence[1])) code.push(lines[i++])
        i++
        html += '<pre><code>' + esc(maths.raw(code.join('\n'))) + '</code></pre>'
      } else if (title) {
        flush()
        i++
        html += `<div class="mdTitle" role="heading" aria-level="${title[1].length}">${inline(title[2])}</div>`
      } else if (/^ *(?:-{3,}|\*{3,}|_{3,}) *$/.test(line)) {
        flush()
        i++
        html += '<hr>'
      } else if (bullet) {
        flush()
        html += list(bullet)
      } else if (/^ *>/.test(line)) {
        flush()
        const quote = []
        while (i < lines.length && /^ *>/.test(lines[i])) quote.push(lines[i++].replace(/^ *> ?/, ''))
        html += '<blockquote>' + inline(quote.join('\n')) + '</blockquote>'
      } else if (
        line.includes('|') &&
        lines[i + 1]?.includes('|') &&
        cols(lines[i + 1]).every((c) => /^:?-+:?$/.test(c))
      ) {
        flush()
        const heads = cols(line),
          separator = cols(lines[i + 1])
        const cells = (line, tag) =>
          '<tr>' +
          line
            .map((v, j) => {
              const sep = separator[j] || ''
              const align = sep.endsWith(':') ? (sep.startsWith(':') ? 'center' : 'right') : 'left'
              return `<${tag} class="md-${align}">${inline(v)}</${tag}>`
            })
            .join('') +
          '</tr>'
        html += '<div class="mdTable" tabindex="0"><table><thead>' + cells(heads, 'th') + '</thead><tbody>'
        i += 2
        while (i < lines.length && lines[i].includes('|') && !/^ *(?:`{3}|~{3})/.test(lines[i]))
          html += cells(cols(lines[i++]), 'td')
        html += '</tbody></table></div>'
      } else {
        paragraph.push(line)
        i++
      }
    }
    flush()
    return html
  }
}
