import { apiFetch, t, metaLine } from './i18n.js'
// The PDF worker is local, lazy and scoped to one open original. Never
// execute actions, link targets, scripts or attachments from the document.
import { mathText } from './math.js'
import { pdfPattern, pdfStatement } from './search.js'
import { attachmentDigest, pdfAttachmentName } from './studio.js'
import * as pdf from './pdfjs/pdf.min.mjs'
pdf.GlobalWorkerOptions.workerSrc = new URL('./pdfjs/pdf.worker.min.mjs', import.meta.url).href
const chunk = 65536
const clamp = (n, a, b) => Math.max(a, Math.min(b, n))

async function source(body, signal, fail, endpoint = '/api/references') {
  let size
  async function part(start, end) {
    const res = await apiFetch(endpoint, {
      method: 'POST',
      signal,
      body,
      headers: { 'Content-Type': 'application/json', Range: 'bytes=' + start + '-' + (end - 1) },
    })
    if (!res.ok) throw Error((await res.json()).error)
    if (!res.headers.get('Content-Type')?.startsWith('application/pdf'))
      throw Error(t('原件不是 PDF', 'Original file is not a PDF'))
    const data = new Uint8Array(await res.arrayBuffer())
    if (res.status === 200 && !start) return data
    const range = res.headers.get('Content-Range')?.match(/^bytes (\d+)-(\d+)\/(\d+)$/)
    if (
      !range ||
      +range[1] !== start ||
      +range[2] + 1 !== end ||
      end - start !== data.length ||
      (size != null && size !== +range[3])
    )
      throw Error(t('原件分段不一致，请重新打开', 'Original file chunks do not match. Reopen the document.'))
    size = +range[3]
    return data
  }
  const data = await part(0, chunk)
  if (!size) return { data }
  class Original extends pdf.PDFDataRangeTransport {
    requestDataRange(a, b) {
      part(a, b)
        .then((bytes) => {
          if (!signal.aborted) this.onDataRange(a, bytes)
        })
        .catch(fail)
    }
  }
  return {
    range: new Original(size, data, true),
    rangeChunkSize: chunk,
    disableStream: true,
    disableAutoFetch: true,
  }
}

// PDFKit sometimes removes spaces inside English prose. Only insert a
// boundary actually present on a single PDF.js line, with a unique mapping.
// Never infer the spelling of a symbol, identifier, or number.
function originalWords(lines, value) {
  if (!/^[a-zA-Z]+(?: +[a-zA-Z]+)*$/.test(value)) return
  const compact = value.replaceAll(' ', '')
  if (compact.length < 5) return
  let found
  for (const line of lines) {
    const joined = line.replaceAll(' ', '')
    const offset = joined.indexOf(compact)
    if (offset < 0) continue
    if (found || joined.indexOf(compact, offset + 1) !== -1) return
    let start = 0,
      end = 0,
      i = 0
    for (; end < line.length; end++) {
      if (line[end] === ' ') continue
      if (i === offset) start = end
      if (++i === offset + compact.length) break
    }
    if (/[\p{L}\p{N}_']/u.test((line[start - 1] || '') + (line[end + 1] || ''))) return
    found = line.slice(start, end + 1)
  }
  return found
}

// Match extracted hits to individual glyph runs. If the PDF text layer and
// extraction disagree, keep a page anchor rather than highlighting a different hit.
function highlight(layer, { quote, query, occurrence, pageCount, context }, lines) {
  const normalize = (s) =>
    query
      ? s
      : s
          .normalize('NFKC')
          .replace(/[\s\u00ad]/gu, '')
          .toLowerCase()
  const needle = normalize(query || quote)
  const statement = query && pdfStatement(query)
  // A short equation number is useful only as a complete, unique match on this page.
  const equation = !lines && (!query || context?.trim() === query) && /^\(\d+(?:\.\d+)*\)$/u.test(needle)
  if (!lines && (!needle || (!query && !equation && needle.length < 8))) return
  let text = ''
  const positions = []
  for (const span of layer.querySelectorAll('span')) {
    const node = span.firstChild
    if (node?.nodeType !== 3) continue
    // A heading often abuts the next paragraph in textContent. Respect the
    // PDF line boundary without changing any glyph or formula coordinates.
    if (statement && span.previousElementSibling?.tagName === 'BR') {
      text += '\n'
      positions.push(null)
    }
    let i = 0
    for (const c of node.data) {
      const s = normalize(c)
      for (let j = 0; j < s.length; j++) positions.push([node, i, i + c.length])
      i += c.length
      text += s
    }
  }
  const ranges = []
  const add = (i, length) => {
    const [a, start] = positions[i],
      [b, , end] = positions[i + length - 1]
    const range = new Range()
    range.setStart(a, start)
    range.setEnd(b, end)
    ranges.push(range)
  }
  const unique = (term) => {
    if (term.length < 8) return false
    const at = text.indexOf(term)
    if (at < 0 || text.indexOf(term, at + 1) >= 0) return false
    add(at, term.length)
    return true
  }
  let partial = false
  if (query || equation) {
    let count = 0
    for (const m of text.matchAll(statement || pdfPattern(needle))) {
      if (count++ === (occurrence ?? 0)) add(m.index, m[0].length)
    }
    if (count !== (pageCount ?? 1)) {
      // Extracted search returns one row per line, not an occurrence number.
      // A repeated term is safe only if its continuation identifies one hit.
      if (!context || equation || count < 2) return
      const [hit, another] = context.matchAll(pdfPattern(needle))
      if (!hit || another) return
      const tail = (s, m) => s.slice(m.index + m[0].length, m.index + m[0].length + 64).replace(/\s/gu, '')
      const suffix = tail(context, hit).slice(0, 20)
      if (suffix.length < 8) return
      ranges.length = 0
      for (const m of text.matchAll(pdfPattern(needle))) {
        if (!tail(text, m).startsWith(suffix)) continue
        if (ranges.length) return
        add(m.index, m[0].length)
      }
    }
    if (equation) {
      const r = ranges[0]
      const adjacent = /[a-z0-9_]/iu
      if (
        adjacent.test(r.startContainer.data.slice(r.startOffset - 1, r.startOffset)) ||
        adjacent.test(r.endContainer.data.charAt(r.endOffset))
      )
        return
    }
  } else if (lines) {
    // Columns and formulae can be reordered during extraction. Never span
    // unmatched glyphs or disambiguate repeated lines by guessing their order.
    const terms = lines.map(normalize).filter(Boolean)
    if (!unique(terms.join(''))) {
      partial = true
      for (const term of new Set(terms)) unique(term)
    }
  } else {
    for (const term of [needle, needle.slice(0, 36), needle.slice(0, 20), needle.slice(0, 14)]) {
      if (unique(term)) {
        partial = term !== needle
        break
      }
    }
  }
  if (!ranges.length) return
  if (CSS.highlights) {
    const marks = CSS.highlights.get('tenon-pdf') || new Highlight()
    for (const range of ranges) marks.add(range)
    CSS.highlights.set('tenon-pdf', marks)
  } else {
    const parent = layer.getBoundingClientRect()
    for (const range of ranges)
      for (const r of range.getClientRects()) {
        const mark = document.createElement('i')
        mark.className = 'pdf-hit'
        Object.assign(mark.style, {
          top: r.top - parent.top + 'px',
          left: r.left - parent.left + 'px',
          width: r.width + 'px',
          height: r.height + 'px',
        })
        layer.append(mark)
      }
  }
  return { ranges, partial }
}

// Match the same complete, ordered page markers as the reference reader.
// Keep only offsets, even for OCR output with a single very long line.
function passages(content, total) {
  const marks = []
  for (const m of content.matchAll(/^【PDF 第 ([0-9]{1,4}) 页】$/gm)) {
    if (marks.length >= total || Number(m[1]) !== marks.length + 1) {
      marks.length = 0
      break
    }
    marks.push(m.index)
  }
  const indexed = marks.length && marks.length === total
  const parts = []
  for (let i = 0; i < (indexed ? total : 1); i++) {
    const end = indexed ? (marks[i + 1] ?? content.length) : content.length
    let start = i ? marks[i] : 0
    const first = parts.length
    while (start < end) {
      let cut = Math.min(start + 8192, end)
      if (cut < end) {
        const newline = content.slice(start + 4096, cut).lastIndexOf('\n')
        if (newline >= 0) cut = start + 4096 + newline + 1
        else if (/[\uDC00-\uDFFF]/.test(content[cut])) cut--
      }
      parts.push({ page: indexed ? i + 1 : null, start, end: cut })
      start = cut
    }
    if (parts.length - first > 1)
      for (let j = first; j < parts.length; j++)
        parts[j].part = j - first + 1 + ' / ' + (parts.length - first)
  }
  return parts
}

// Only a library-backed draft has a pinned searchable edition.
export async function previewUpload(
  file,
  {
    ic,
    esc,
    toast,
    trigger,
    original,
    read,
    assistant,
    position,
    onPosition,
    title = pdfAttachmentName(file) || file.name,
  },
) {
  const digest = await attachmentDigest(file)
  if (!trigger.isConnected) return
  const modal = document.createElement('dialog')
  modal.className = 'spaceModal uploadPreview'
  modal.setAttribute('aria-label', title)
  modal.innerHTML = `<div></div>
    <div class="spaceHead" hidden><small>${assistant ? t('助手按需读取提取文本，公式请核对原页', 'The assistant reads extracted text on demand. Check formulas in the PDF.') : t('提取文本，公式请核对原页', 'Extracted text. Check formulas in the PDF.')}</small>
    <button type="button" class="subtle">${t('查看原页', 'View PDF')}</button></div>
    <div class="pmPage" hidden>
      <button class="subtle">${ic('prev', 14)}${t('上一段', 'Previous')}</button>
      <span role="status"></span>
      <button class="subtle">${t('下一段', 'Next')}${ic('next', 14)}</button>
    </div>
    <pre class="spaceBody" tabindex="0" hidden></pre>
    <button type="button" class="icon" aria-label="${t('关闭', 'Close')}">${ic('close')}</button>`
  const [viewer, header, nav, text, close] = modal.children
  const [prev, label, next] = nav.children
  close.onclick = () => modal.close()
  modal.onclose = () => {
    onPosition?.(true)
    viewer.replaceChildren()
    modal.remove()
  }
  let parts,
    count,
    index = 0
  function draw(i) {
    index = clamp(i, 0, parts.length - 1)
    const { page, start, end, part } = parts[index]
    if (position && page && position.page !== page) {
      position.page = page
      position.pdfY = 0
      onPosition?.()
    }
    text.textContent = file.content.slice(start, end)
    text.scrollTop = 0
    prev.disabled = !index
    next.disabled = index === parts.length - 1
    const pageLabel = page
      ? t('第 ', 'Page ') + page + ' / ' + count + t(' 页', '')
      : t('页码未确认', 'Page unconfirmed')
    label.innerHTML = metaLine([pageLabel, part])
  }
  prev.onclick = () => draw(index - 1)
  next.onclick = () => draw(index + 1)
  function openText(_, { page, total, go }) {
    if (!parts || count !== total) {
      count = total
      parts = passages(file.content, count)
    }
    viewer.hidden = true
    header.hidden = nav.hidden = text.hidden = false
    draw(!parts[0].page || parts[index]?.page === page ? index : parts.findIndex((x) => x.page === page))
    const back = header.querySelector('button')
    back.onclick = () => {
      header.hidden = nav.hidden = text.hidden = true
      viewer.hidden = false
      const target = parts[index].page
      if (target && target !== page) go(target)
      viewer.querySelector('[data-pdf=text]').focus({ preventScroll: true })
    }
    back.focus({ preventScroll: true })
  }
  document.body.append(modal)
  modal.showModal()
  readPDF(viewer, {
    run: read ? '@library' : 'draft',
    original,
    doc: { id: read ? file.shelf.id : file.origin, title },
    file: {
      digest,
      raw: file.shelf?.raw,
      origin: file.origin,
      extracted: !!file.content,
      size: read && file.size,
    },
    read,
    ic,
    esc,
    toast,
    openText,
    position,
    onPosition,
  })
}

export function readPDF(root, options) {
  const { doc, file, run, line, read, download, ic, esc, openText, toast, position } = options
  const control = (name, icon, title) =>
    '<button type="button" class="icon" data-pdf="' +
    name +
    '" title="' +
    title +
    '" aria-label="' +
    title +
    '">' +
    ic(icon, 16) +
    '</button>'
  root.innerHTML =
    `<div data-pdf-reader><div class="pdfHeader">` +
    control('outline', 'entry', t('目录', 'Contents')) +
    `<button class="subtle pdfTitle" data-pdf="details" title="${t('查看资料详情', 'View reference details')}"><span>` +
    mathText(doc.title, esc, true) +
    '</span></button>' +
    control('find', 'search', t('搜索 PDF', 'Search PDF')) +
    control('download', 'download', t('下载原件', 'Download original')) +
    '</div>' +
    `<div class="pdfOutline" id="pdfOutline" role="navigation" aria-label="${t('目录', 'Contents')}" hidden></div>` +
    `<div class="pdfTools" role="toolbar" aria-label="${t('PDF 工具', 'PDF tools')}">` +
    control('prev', 'prev', t('上一页', 'Previous page')) +
    `<input inputmode="numeric" aria-label="${t('页码', 'Page number')}" value="1"><small>/ <span>–</span></small>` +
    control('next', 'next', t('下一页', 'Next page')) +
    '<i></i>' +
    control('minus', 'minus', t('缩小', 'Zoom out')) +
    `<button data-pdf="fit" title="${t('适合宽度', 'Fit to width')}">${t('适宽', 'Fit')}</button>` +
    control('plus', 'plus', t('放大', 'Zoom in')) +
    '</div>' +
    `<div class="pdfSearch" hidden><input type="search" maxlength="160" placeholder="${t('搜索 PDF 文本', 'Search PDF text')}" aria-label="${t('搜索 PDF 文本', 'Search PDF text')}"><small></small>` +
    control('earlier', 'prev', t('上个结果', 'Previous result')) +
    control('later', 'next', t('下个结果', 'Next result')) +
    control('close', 'close', t('关闭搜索', 'Close search')) +
    '</div>' +
    `<div class="pdfScroll" tabindex="0" aria-label="${t('PDF 原文', 'Original PDF')}"><div class="pdfStack"></div></div>` +
    `<div class="pdfFoot"><span role="status">${t('正在读取…', 'Loading…')}</span><button data-pdf="text">${t('提取文本', 'Extracted text')}</button></div></div>`
  const $ = (s) => root.querySelector(s),
    area = $('.pdfScroll'),
    stack = $('.pdfStack'),
    number = $('.pdfTools input')
  const bar = $('.pdfSearch'),
    input = $('.pdfSearch input'),
    status = $('.pdfFoot span')
  const button = (op) => $('[data-pdf="' + op + '"]')
  if (!download) {
    const title = button('details')
    const heading = document.createElement('span')
    heading.className = 'pdfTitle'
    heading.classList.add('refCut')
    heading.textContent = doc.title
    heading.title = doc.title
    title.replaceWith(heading)
    button('find').hidden = !read
    button('download').hidden = true
    button('text').hidden = !file.extracted
  }
  const outline = $('.pdfOutline')
  button('outline').setAttribute('aria-controls', outline.id)
  button('outline').setAttribute('aria-expanded', 'false')
  function controls(ready) {
    root.querySelectorAll('.pdfTools button,.pdfTools input').forEach((b) => (b.disabled = !ready))
    button('find').disabled = !ready || !file.size
    button('outline').disabled = !ready
    if (file.extracted) button('text').disabled = false
  }
  controls(false)
  const controller = new AbortController(),
    signal = controller.signal
  const slots = new Map(),
    wordPages = new Map(),
    matchPages = new Map(),
    pages = [],
    identity = 'tenon.pdf.' + [run, doc.id, file.raw || file.digest].join(':')
  let task,
    book,
    current = 1,
    width = 0,
    zoom = 1,
    ratio = 1.3,
    raf,
    timer,
    resizing,
    dirty = false
  let anchor,
    marks,
    sequence = 0,
    total,
    hits = [],
    hit = -1,
    matchOffset = 0,
    previous,
    cursor,
    query = ''
  const resize = new ResizeObserver(() => {
    if (!book || !area.clientWidth) return
    clearTimeout(resizing)
    resizing = setTimeout(() => {
      if (!signal.aborted) layout()
    }, 80)
  })
  // The shelf owns navigation, including back, rail close and project changes.
  const life = new MutationObserver(() => {
    if (!area.isConnected) stop()
  })
  for (const node of [root, root.parentNode, root.closest('#sheetBody')]) {
    if (node) life.observe(node, { childList: true })
  }
  function stop() {
    if (download && book && pages[current])
      try {
        sessionStorage.setItem(identity, String(current))
      } catch {}
    life.disconnect()
    resize.disconnect()
    controller.abort()
    wordPages.clear()
    ++sequence
    cancelAnimationFrame(raf)
    clearTimeout(timer)
    clearTimeout(resizing)
    CSS.highlights?.delete('tenon-pdf')
    for (const n of slots.keys()) release(n)
    task?.destroy().catch(() => {})
  }
  // Share the open worker and its exact edition with the index. Do not scan
  // the entire book or persist private page text across documents.
  async function wordsOnPage(n, value) {
    if (signal.aborted || !book || !pages[n]) return
    if (!wordPages.has(n)) {
      if (wordPages.size >= 12) wordPages.delete(wordPages.keys().next().value)
      const lines = book
        .getPage(n)
        .then(async (page) => {
          try {
            const { items } = await page.getTextContent()
            return items
              .map((x) => (x.str || '') + (x.hasEOL ? '\n' : ''))
              .join('')
              .replace(/[ \t]+/g, ' ')
              .split('\n')
          } finally {
            if (!slots.has(n)) page.cleanup()
          }
        })
        .catch(() => [])
      wordPages.set(n, lines)
    }
    const lines = await wordPages.get(n)
    if (!signal.aborted) return originalWords(lines, value)
  }
  async function confirmWords(candidates, phrase, current) {
    const matches = []
    for (const row of candidates) {
      if (signal.aborted || !current()) return []
      const words = await wordsOnPage(row.page, phrase)
      if (words && words === phrase.replace(/ +/g, ' ')) matches.push({ ...row, matchedQuery: words })
    }
    return matches
  }
  function fail(e) {
    if (signal.aborted) return
    stop()
    area.innerHTML =
      '<div class="noResults">' +
      ic('alert', 22) +
      `${t('无法预览原件', 'Cannot preview this file')}<button class="subtle" data-pdf="retry">${t('重试', 'Retry')}</button></div>`
    status.textContent = e.message?.startsWith(t('原件', 'Original'))
      ? e.message
      : !download
        ? file.extracted
          ? t('原页不可用，可查看提取文本', 'Original unavailable. View the extracted text.')
          : t('原页不可用，请重新添加文件', 'Original unavailable. Reattach the file.')
        : t('可查看文本或下载原件', 'View the text or download the original')
    controls(false)
  }
  function info() {
    if (!book) return
    // Relative to the page width so a draft can reopen in a different viewport.
    if (position && width && !root.hidden) {
      const moved = current !== (position.page ?? 1) || zoom !== (position.zoom ?? 1)
      position.page = current
      position.zoom = zoom
      position.pdfX = area.scrollLeft / width
      position.pdfY = (area.scrollTop - pages[current].offsetTop + 8) / width
      if (moved) options.onPosition?.()
    }
    if (document.activeElement !== number) number.value = current
    button('prev').disabled = current === 1
    button('next').disabled = current === book.numPages
    button('minus').disabled = zoom <= 0.6
    button('plus').disabled = zoom >= 3
    button('fit').textContent = zoom === 1 ? t('适宽', 'Fit') : Math.round(zoom * 100) + '%'
  }
  function clearMatch() {
    anchor = null
    CSS.highlights?.delete('tenon-pdf')
    stack.querySelectorAll('.pdf-hit').forEach((i) => i.remove())
    for (const slot of slots.values()) slot.label = slot.ranges = null
  }
  function cited(n) {
    return anchor && n >= anchor.page && n <= (anchor.last || anchor.page)
  }
  async function locate(n) {
    const state = slots.get(n)
    if (!state?.layer || !cited(n)) return
    const a = anchor
    let lines,
      truncated = false
    if (a.last) {
      const start = Math.max(a.line, marks[n - 1] + 1)
      const end = Math.min(a.end, (marks[n] || Infinity) - 1)
      let rows = a.excerpt
      if (end > rows.at(-1)?.[0] && start <= end) {
        try {
          rows = (await read({ start, end })).excerpt
        } catch {
          rows = []
        }
        if (a !== anchor || state !== slots.get(n)) return
      }
      lines = rows.filter(([i]) => i >= start && i <= end).map(([, text]) => text)
      truncated = lines.length < end - start + 1
    }
    const result = highlight(state.layer, a, lines)
    state.ranges = result?.ranges
    const label = !result
      ? t('仅定位到页面', 'Page only')
      : result.partial || truncated
        ? t('部分匹配', 'Partial match')
        : t('原文匹配', 'Text matched')
    const pageText = t('第 ', 'Page ') + a.page + (a.last > a.page ? '–' + a.last : '') + t(' 页', '')
    state.label = a.last
      ? metaLine([pageText + t('第 ', ' L') + a.line + '–' + a.end + t(' 行', ''), label])
      : metaLine([t('第 ', 'Page ') + n + t(' 页', ''), label])
    if (n === current) status.innerHTML = state.label
    if (!a.jump || n !== a.page) return
    const box = result?.ranges[0].getBoundingClientRect()
    a.jump = false
    if (box) {
      const r = area.getBoundingClientRect()
      area.scrollTop = Math.max(
        pages[n].offsetTop - 8,
        area.scrollTop + box.top - r.top - area.clientHeight * 0.28,
      )
      if (box.right > r.right || box.left < r.left) area.scrollLeft += box.left - r.left - 16
    }
  }
  function release(n) {
    const slot = slots.get(n)
    slots.delete(n)
    slot.render?.cancel()
    slot.text?.cancel()
    if (slot.canvas) slot.canvas.width = slot.canvas.height = 0
    pages[n].replaceChildren()
    const group = CSS.highlights?.get('tenon-pdf')
    if (group && slot.ranges) {
      for (const r of slot.ranges) group.delete(r)
      if (!group.size) CSS.highlights.delete('tenon-pdf')
    }
    slot.page?.cleanup()
  }
  function pageViewport(page) {
    const full = page.getViewport({ scale: 1 })
    const view = page.getViewport({ scale: width / full.width })
    if (!Number.isFinite(view.height) || view.height < 1 || view.height > 32000) throw Error()
    return view
  }
  async function paint(n) {
    const slot = {},
      el = pages[n]
    slots.set(n, slot)
    const valid = () => slots.get(n) === slot
    try {
      const page = await book.getPage(n)
      if (!valid()) return
      slot.page = page
      const viewport = pageViewport(page)
      const { height } = viewport
      const y = el.offsetTop,
        delta = height - el.offsetHeight
      if (Math.abs(delta) > 1) {
        el.style.height = height + 'px'
        if (y < area.scrollTop && n < current) area.scrollTop += delta
      }
      const scale = Math.min(
        Math.max(devicePixelRatio, 1.5),
        2,
        Math.sqrt(4500000 / (width * height)),
        8192 / height,
      )
      const canvas = (slot.canvas = document.createElement('canvas'))
      canvas.width = Math.ceil(width * scale)
      canvas.height = Math.ceil(height * scale)
      slot.render = page.render({ canvas, viewport, transform: [scale, 0, 0, scale, 0, 0] })
      await slot.render.promise
      if (!valid()) return
      el.append(canvas)
      const layer = document.createElement('div')
      layer.className = 'pdfTextLayer'
      layer.style.setProperty('--total-scale-factor', viewport.scale)
      el.append(layer)
      slot.text = new pdf.TextLayer({
        textContentSource: page.streamTextContent(),
        container: layer,
        viewport,
      })
      await slot.text.render()
      if (!valid()) return
      slot.layer = layer
      locate(n)
    } catch {
      if (!valid()) return
      if (!el.querySelector('canvas'))
        el.innerHTML = `<button class="subtle" data-pdf="repaint">${t('重新加载此页', 'Reload page')}</button>`
      else if (anchor?.page === n)
        status.textContent = t('仅定位到页面 第 ', 'Located page ') + n + t(' 页', '')
    }
  }
  function update() {
    raf = 0
    if (!book || !width || signal.aborted || !area.clientHeight) return
    const y = area.scrollTop,
      h = area.clientHeight,
      // Short landscape pages can be less than 80px high in a narrow preview.
      top = y + Math.min(80, h * 0.2, Math.max(9, width * ratio * 0.4))
    let lo = 1,
      hi = book.numPages
    while (lo < hi) {
      const middle = (lo + hi + 1) >> 1
      if (pages[middle].offsetTop <= top) lo = middle
      else hi = middle - 1
    }
    if (lo !== current) status.innerHTML = slots.get(lo)?.label || ''
    current = lo
    let last = current
    while (last < book.numPages && pages[last + 1].offsetTop < y + h) last++
    for (const n of slots.keys()) if (n < current - 1 || n > last + 1) release(n)
    for (let i = Math.max(1, current - 1); i <= last; i++) {
      if (!slots.has(i) && pages[i].offsetTop + pages[i].offsetHeight >= y) paint(i)
    }
    info()
  }
  function schedule() {
    if (!raf) raf = requestAnimationFrame(update)
  }
  function go(n, offset = 0, height = 0) {
    if (!pages[current]) return
    current = clamp(Math.trunc(Number(n)) || current, 1, book.numPages)
    status.innerHTML = slots.get(current)?.label || ''
    number.value = current
    // Reserve only enough room to align the last page's heading, including after zooming.
    if (offset) pages[current].style.height = height + 'px'
    const remaining = offset && current === book.numPages ? (height - offset) / (width * ratio) : 0
    stack.style.paddingBottom = remaining ? `max(8px, calc(100cqh - var(--pdf-height) * ${remaining}))` : ''
    area.scrollTop = pages[current].offsetTop + offset - 8
    info()
    schedule()
  }
  // Only resolve internal page destinations. Never follow PDF actions or external links.
  function closeOutline(focus = false) {
    outline.hidden = true
    button('outline').setAttribute('aria-expanded', 'false')
    if (focus) button('outline').focus()
  }
  async function showOutline() {
    if (!outline.hidden) return closeOutline()
    outline.hidden = false
    button('outline').setAttribute('aria-expanded', 'true')
    if (outline.childElementCount) return
    const add = (title, depth, activate) => {
      const item = document.createElement('button')
      item.type = 'button'
      item.textContent = title
      item.style.paddingInlineStart = 12 + depth * 12 + 'px'
      item.onclick = async () => {
        try {
          const { page, offset, height, left = 0 } = await activate()
          if (signal.aborted || outline.hidden) return
          if (!Number.isInteger(page) || !pages[page]) throw Error()
          closeOutline()
          clearMatch()
          // A zoomed document may be panned past the heading. Only an explicit
          // bookmark jump should reveal its start, never ordinary page turns.
          const x = pages[page].offsetLeft + left
          if (x < area.scrollLeft + 16 || x > area.scrollLeft + area.clientWidth * 0.3)
            area.scrollLeft = x - 16
          go(page, offset, height)
          area.focus({ preventScroll: true })
        } catch {
          if (!signal.aborted) toast(t('书签位置不可用', 'Bookmark unavailable'))
        }
      }
      outline.append(item)
    }
    function collect(entries, depth = 0) {
      for (const entry of entries) {
        if (outline.childElementCount >= 1000) break
        if (entry.dest && entry.title)
          add(entry.title, depth, async () => {
            const dest = typeof entry.dest === 'string' ? await book.getDestination(entry.dest) : entry.dest
            if (!Array.isArray(dest)) throw Error()
            const index = Number.isInteger(dest[0]) ? dest[0] : await book.getPageIndex(dest[0])
            const page = index + 1
            const mode = dest[1]?.name
            const top = mode === 'XYZ' ? dest[3] : ['FitH', 'FitBH'].includes(mode) ? dest[2] : null
            if (Number.isFinite(top) && pages[page]) {
              const source = await book.getPage(page)
              const view = pageViewport(source)
              const left = mode === 'XYZ' && Number.isFinite(dest[2]) ? dest[2] : source.view[0]
              const [x, offset] = view.convertToViewportPoint(left, top)
              if (offset >= 0 && offset < view.height)
                return { page, offset, height: view.height, left: x >= 0 && x < view.width ? x : 0 }
            }
            return { page }
          })
        if (entry.items && depth < 10) collect(entry.items, depth + 1)
      }
    }
    outline.textContent = t('正在读取目录…', 'Loading contents…')
    const entries = await book.getOutline().catch(() => null)
    if (signal.aborted) return
    outline.replaceChildren()
    collect(entries || [])
    if (!outline.childElementCount && marks) {
      for (const [at, title] of doc.index?.[file.digest]?.sections || []) {
        const n = marks.findLastIndex((i) => i <= at) + 1
        if (n) add(title, 0, () => ({ page: n }))
      }
    }
    if (!outline.childElementCount) {
      const fallback = document.createElement('button')
      fallback.type = 'button'
      fallback.textContent = t('无书签，按页码跳转', 'No bookmarks. Go to page')
      fallback.onclick = () => {
        closeOutline()
        number.focus()
      }
      outline.append(fallback)
    }
  }
  function layout() {
    const w = Math.floor((area.clientWidth - 16) * zoom)
    if (w < 1 || !book) return
    if (width === w) {
      schedule()
      return
    }
    const restore = !width && !line && position?.page
    const at = pages[current],
      offset = width ? (area.scrollTop - at.offsetTop) / width : 0
    for (const n of slots.keys()) release(n)
    for (let i = 1; i < pages.length; i++) pages[i].style.height = ''
    width = w
    stack.style.width = w + 'px'
    stack.style.setProperty('--pdf-height', Math.round(width * ratio) + 'px')
    if (restore) {
      area.scrollLeft = (position.pdfX || 0) * width
      return go(current, (position.pdfY || 0) * width, width * ratio)
    }
    area.scrollTop = at.offsetTop + (offset ? offset * width : -8)
    area.scrollLeft = (area.scrollWidth - area.clientWidth) / 2
    if (anchor?.page === current) anchor.jump = true
    info()
    schedule()
  }
  function matchControls(busy = false) {
    const disabled = busy || !hits.length || (hits.length === 1 && !cursor && !previous)
    button('earlier').disabled = button('later').disabled = disabled
  }
  matchControls()
  function selectMatch() {
    if (!hits.length) return
    const row = hits[hit],
      n = marks.findLastIndex((i) => i <= row.line) + 1
    $('.pdfSearch small').textContent =
      matchOffset + hit + 1 + ' / ' + (total ?? hits.length + (cursor ? '+' : ''))
    if (!n) return
    clearMatch()
    anchor = { ...row, page: n, query: row.matchedQuery || query, jump: true }
    go(n)
    locate(n)
  }
  async function search(direction = 0) {
    const ticket = ++sequence
    matchControls(true)
    if (!direction) {
      matchPages.clear()
      hits = []
      previous = cursor = undefined
      matchOffset = 0
      hit = -1
      query = input.value.trim()
      clearMatch()
      status.textContent = ''
      $('.pdfSearch small').textContent = ''
    }
    if (!query) return
    try {
      const key = direction < 0 ? previous || cursor : cursor
      const result = matchPages.get(key) || (await read({ query, cursor: key, limit: 60 }))
      if (signal.aborted || ticket !== sequence) return
      if (result.pageLines?.length !== book.numPages || (direction && !result.matches.length)) throw Error()
      // Older cores have only forward cursors. Complete that chain on reverse wrap only.
      const legacy = direction && result.matchOffset == null
      if (legacy && direction < 0) {
        while (result.next_cursor) {
          const next = await read({ query, cursor: result.next_cursor, limit: 60 })
          if (signal.aborted || ticket !== sequence) return
          if (!next.matches.length || next.next_cursor === result.next_cursor) throw Error()
          result.matches.push(...next.matches)
          result.next_cursor = next.next_cursor
        }
      }
      if (result.matchOffset != null) {
        matchPages.set(key, result)
        if (matchPages.size > 3) matchPages.delete(matchPages.keys().next().value)
      }
      marks = result.pageLines
      total = result.matchCount
      matchOffset = result.matchOffset ?? 0
      hit = legacy ? hits.length : 0
      hits = legacy ? hits.concat(result.matches) : [...result.matches]
      previous = result.previous_cursor
      cursor = result.next_cursor
      if (!hits.length && result.wordCandidates) {
        const confirmed = await confirmWords(result.wordCandidates, query, () => ticket === sequence)
        if (signal.aborted || ticket !== sequence) return
        hits = confirmed
        total = hits.length
      } else if (/^[A-Za-z]{6,}$/.test(query) && hits.length === 1 && total === 1) {
        // Also locate a pasted, run-together title from an older extraction.
        const words = await wordsOnPage(hits[0].page, query)
        if (signal.aborted || ticket !== sequence) return
        if (words?.includes(' ')) hits[0].matchedQuery = words
      }
      if (!hits.length) {
        $('.pdfSearch small').textContent = t('无匹配', 'No matches')
        return
      }
      if (direction < 0) hit = hits.length - 1
      selectMatch()
    } catch {
      if (signal.aborted || ticket !== sequence) return
      if (direction) toast(t('无法加载搜索结果，请重试', 'Could not load matches. Try again.'))
      else $('.pdfSearch small').textContent = t('暂无文本', 'No text')
    } finally {
      if (ticket === sequence) matchControls()
    }
  }
  function step(d) {
    if (button('later').disabled) return
    if (d < 0 && hit === 0 && (previous || cursor)) return search(d)
    if (d > 0 && hit + 1 === hits.length && (cursor || matchOffset)) return search(d)
    hit = (hit + d + hits.length) % hits.length
    selectMatch()
  }
  input.oninput = (e) => {
    ++sequence
    matchControls(true)
    query = ''
    clearTimeout(timer)
    if (!e.isComposing) timer = setTimeout(() => search(), 200)
  }
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      clearTimeout(timer)
      if (query && input.value.trim() === query) step(e.shiftKey ? -1 : 1)
      else search()
    }
  }
  number.onfocus = () => number.select()
  number.oninput = () => {
    dirty = true
    if (status.textContent === pageHint()) status.textContent = ''
  }
  const pageHint = () =>
    t('请输入 1–' + book.numPages + ' 的整数页码', 'Enter a whole page number from 1 to ' + book.numPages)
  number.onblur = () => {
    const value = number.value.trim().replace(/[０-９]/g, (c) => String(c.charCodeAt(0) - 0xff10))
    number.value = current
    if (!dirty) return
    dirty = false
    if (!value || !book) return
    if (!/^[0-9]+$/.test(value) || +value < 1 || +value > book.numPages) {
      status.textContent = pageHint()
      return
    }
    go(+value)
  }
  number.onkeydown = (e) => {
    if (e.isComposing || !['Enter', 'Escape'].includes(e.key)) return
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Escape') dirty = false
    number.blur()
  }
  area.onscroll = schedule
  root.onkeydown = (e) => {
    if (e.key === 'Escape' && !outline.hidden) {
      e.stopPropagation()
      return closeOutline(true)
    }
    if (e.key === 'Escape' && !bar.hidden) {
      e.stopPropagation()
      button('close').click()
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 'f') {
      e.preventDefault()
      button('find').click()
    }
  }
  root.onclick = (e) => {
    if (!e.target.closest('.pdfOutline,[data-pdf=outline]')) closeOutline()
    const b = e.target.closest('[data-pdf]')
    if (!b) return
    const op = b.dataset.pdf
    if (op === 'details') return options.openDetails()
    if (op === 'download') return download().catch((e) => toast(e.message))
    if (op === 'text')
      return openText(cited(current) ? anchor.line : marks?.[current - 1] || line || 1, {
        page: current,
        total: book?.numPages,
        go,
      })
    if (op === 'retry') return readPDF(root, options)
    if (!pages[current] || signal.aborted) return
    if (op === 'outline') return showOutline()
    if (op === 'find' || op === 'close') {
      bar.hidden = op === 'close'
      button('find').setAttribute('aria-pressed', !bar.hidden)
      if (!bar.hidden) {
        input.focus()
        input.select()
      } else {
        clearTimeout(timer)
        ++sequence
        if (button('later').disabled) query = ''
        area.focus()
      }
    }
    if (op === 'next' || op === 'prev') go(current + (op === 'next' ? 1 : -1))
    if (['fit', 'plus', 'minus'].includes(op)) {
      zoom = op === 'fit' ? 1 : clamp(Math.round((zoom + (op === 'plus' ? 0.2 : -0.2)) * 10) / 10, 0.6, 3)
      layout()
    }
    if (op === 'earlier' || op === 'later') step(op === 'earlier' ? -1 : 1)
    if (op === 'repaint') {
      const n = +b.parentElement.dataset.page
      release(n)
      paint(n)
    }
  }
  async function start() {
    const data = source(
      JSON.stringify(
        options.original ||
          (file.origin
            ? { action: 'original', origin: file.origin, digest: file.digest }
            : { action: 'original', run, id: doc.id, digest: file.digest, raw: file.raw }),
      ),
      signal,
      fail,
      options.original ? '/api/pilot' : '/api/references',
    )
    const end = Math.max(line || 1, options.end || 1)
    const extraction = file.size ? read({ start: line || 1, end }).catch(() => null) : null
    const transport = await data
    if (signal.aborted) return
    task = pdf.getDocument({
      ...transport,
      // GB1 CID fonts in XeLaTeX reports may have no embedded ToUnicode table.
      cMapUrl: new URL('./pdfjs/cmaps/', import.meta.url).href,
      cMapPacked: true,
      isEvalSupported: false,
      useWasm: false,
      enableXfa: false,
      maxImageSize: 16000000,
    })
    const [loaded, info] = await Promise.all([task.promise, extraction])
    if (signal.aborted) return
    book = loaded
    if (book.numPages > 2000) throw Error()
    if (!file.size && !file.origin) $('.pdfFoot button').textContent = t('资料详情', 'Reference details')
    $('.pdfTools small span').textContent = book.numPages
    number.style.setProperty('--page-digits', String(book.numPages).length + 'ch')
    marks = info?.pageLines
    if (marks?.length !== book.numPages) marks = null
    if (line && marks) {
      const n = marks.findLastIndex((i) => i <= line) + 1
      if (n) {
        current = n
        const { proofOffset, query, context } = options.target || {}
        const row = info.excerpt[0]?.[1] || ''
        // The index counts Unicode code points. Never include a formula that
        // was extracted on the same line before the proof.
        const quote = proofOffset == null ? row : Array.from(row).slice(proofOffset).join('').trimStart()
        anchor = { page: n, line, quote, query, context: context ?? row, jump: true }
        if (end > line)
          Object.assign(anchor, {
            last: marks.findLastIndex((i) => i <= end) + 1,
            end,
            excerpt: info.excerpt,
          })
      }
    } else if (!line && position?.page) {
      current = clamp(position.page, 1, book.numPages)
      zoom = position.zoom || 1
    } else if (!line && download) {
      try {
        current = clamp(Math.trunc(Number(sessionStorage.getItem(identity))) || 1, 1, book.numPages)
      } catch {}
    }
    ratio = await book.getPage(current).then((page) => {
      const v = page.getViewport({ scale: 1 })
      return v.height / v.width
    })
    if (signal.aborted) return
    status.textContent = anchor
      ? t('正在定位…', 'Locating…')
      : line
        ? t('页码未确认', 'Page unconfirmed')
        : file.size || file.extracted
          ? ''
          : t('仅原件 无文本', 'Original only No text')
    const list = document.createDocumentFragment()
    for (let n = 1; n <= book.numPages; n++) {
      const el = document.createElement('section')
      el.className = 'pdfPage'
      el.dataset.page = n
      el.setAttribute('aria-label', t('第 ', 'Page ') + n + t(' 页', ''))
      list.append(el)
      pages[n] = el
    }
    stack.append(list)
    if (anchor?.context && /^[A-Za-z]{6,}$/.test(anchor.query || '')) {
      const words = await wordsOnPage(anchor.page, anchor.query)
      if (signal.aborted) return
      if (words?.includes(' ')) anchor.query = words
    }
    options.onWords?.(wordsOnPage, signal)
    controls(true)
    layout()
    resize.observe(area)
    return confirmWords
  }
  root.wordSearch = start().catch(fail)
}
