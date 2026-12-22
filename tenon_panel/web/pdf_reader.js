import { apiFetch, t } from './i18n.js'
// The PDF worker is local, lazy and scoped to one open original. Never
// execute actions, link targets, scripts or attachments from the document.
import { mathText } from './math.js'
import * as pdf from './pdfjs/pdf.min.mjs'
pdf.GlobalWorkerOptions.workerSrc = new URL('./pdfjs/pdf.worker.min.mjs', import.meta.url).href
const chunk = 65536
const clamp = (n, a, b) => Math.max(a, Math.min(b, n))

async function source(body, signal, fail) {
  let size
  async function part(start, end) {
    const res = await apiFetch('/api/references', {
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

// Map a unique normalized quote back to the original glyph runs. No fuzzy
// page guesses. A repeated formula or missing text leaves just a page anchor.
function highlight(layer, quote, query) {
  const normalize = (s) => s.normalize('NFKC').replace(/[\s\u00ad]/gu, '')
  const needle = normalize(query || quote)
  if (!needle || (!query && needle.length < 8)) return
  let text = ''
  const positions = []
  for (const span of layer.querySelectorAll('span')) {
    const node = span.firstChild
    if (node?.nodeType !== 3) continue
    let i = 0
    for (const c of node.data) {
      const s = normalize(c)
      for (let j = 0; j < s.length; j++) positions.push([node, i, i + c.length])
      i += c.length
      text += s
    }
  }
  const ranges = []
  // A math expression can be extracted in a different order. In this case
  // highlight only an exact, sufficiently long unique text fragment.
  const choices = query ? [needle] : [needle, needle.slice(0, 36), needle.slice(0, 20)]
  for (const term of choices) {
    let i = text.indexOf(term)
    if (i < 0 || (!query && text.indexOf(term, i + 1) >= 0)) continue
    do {
      const [a, start] = positions[i],
        [b, , end] = positions[i + term.length - 1]
      const range = new Range()
      range.setStart(a, start)
      range.setEnd(b, end)
      ranges.push(range)
      i = text.indexOf(term, i + term.length)
    } while (query && i >= 0 && ranges.length < 200)
    break
  }
  if (!ranges.length) return
  if (CSS.highlights) CSS.highlights.set('tenon-pdf', new Highlight(...ranges))
  else
    for (const range of ranges) {
      const parent = layer.getBoundingClientRect()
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
  return ranges[0].getBoundingClientRect()
}

export function readPDF(root, options) {
  const { doc, file, run, line, read, download, ic, esc, openText, toast } = options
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
    `<div data-pdf-reader><div class="pdfHeader"><button class="icon" data-refs="all" title="${t('返回文献库', 'Back to papers')}" aria-label="${t('返回文献库', 'Back to papers')}">` +
    ic('entry', 16) +
    `</button><button class="subtle pdfTitle" data-pdf="text" title="${t('查看资料详情', 'View reference details')}"><span>` +
    mathText(doc.title, esc, true) +
    '</span></button>' +
    control('find', 'search', t('搜索 PDF', 'Search PDF')) +
    control('download', 'download', t('下载原件', 'Download original')) +
    '</div>' +
    `<div class="pdfTools" role="toolbar" aria-label="${t('PDF 工具', 'PDF tools')}">` +
    control('prev', 'prev', t('上一页', 'Previous page')) +
    `<input inputmode="numeric" aria-label="${t('页码', 'Page number')}" maxlength="4" value="1"><small>/ <span>–</span></small>` +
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
    `<div class="pdfFoot"><span role="status">${t('正在读取…', 'Loading…')}</span><button data-pdf="text">${t('查看文本', 'View text')}</button></div></div>`
  const $ = (s) => root.querySelector(s),
    area = $('.pdfScroll'),
    stack = $('.pdfStack'),
    number = $('.pdfTools input')
  const bar = $('.pdfSearch'),
    input = $('.pdfSearch input'),
    status = $('.pdfFoot span')
  const button = (op) => $('[data-pdf="' + op + '"]')
  function controls(ready) {
    root.querySelectorAll('.pdfTools button,.pdfTools input').forEach((b) => (b.disabled = !ready))
    button('find').disabled = !ready || !file.size
  }
  controls(false)
  const controller = new AbortController(),
    signal = controller.signal
  const slots = new Map(),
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
    hits = [],
    hit = -1,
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
  life.observe(root.parentNode, { childList: true })
  life.observe(root, { childList: true })
  function stop() {
    if (book && pages[current])
      try {
        sessionStorage.setItem(identity, String(current))
      } catch {}
    life.disconnect()
    resize.disconnect()
    controller.abort()
    ++sequence
    cancelAnimationFrame(raf)
    clearTimeout(timer)
    clearTimeout(resizing)
    CSS.highlights?.delete('tenon-pdf')
    for (const n of slots.keys()) release(n)
    task?.destroy().catch(() => {})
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
      : t('可查看文本或下载原件', 'View the text or download the original')
    controls(false)
  }
  function info() {
    if (!book) return
    if (document.activeElement !== number) number.value = current
    button('prev').disabled = current === 1
    button('next').disabled = current === book.numPages
    button('minus').disabled = zoom <= 0.6
    button('plus').disabled = zoom >= 3
    button('fit').textContent = zoom === 1 ? t('适宽', 'Fit') : Math.round(zoom * 100) + '%'
  }
  function locate(n) {
    const state = slots.get(n)
    if (!state?.layer || anchor?.page !== n) return
    const a = anchor
    CSS.highlights?.delete('tenon-pdf')
    state.layer.querySelectorAll('.pdf-hit').forEach((i) => i.remove())
    const box = highlight(state.layer, a.quote, a.query)
    status.textContent =
      (box ? t('原文匹配', 'Text matched') : t('仅定位到页面', 'Page only')) +
      t(' · 第 ', ' · Page ') +
      n +
      t(' 页', '')
    if (!a.jump) return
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
    if (anchor?.page === n) CSS.highlights?.delete('tenon-pdf')
    slot.page?.cleanup()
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
      const full = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: width / full.width })
      const { height } = viewport
      if (!Number.isFinite(height) || height < 1 || height > 32000) throw Error()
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
        status.textContent = t('仅定位到页面 · 第 ', 'Located page ') + n + t(' 页', '')
    }
  }
  function update() {
    raf = 0
    if (!book || !width || signal.aborted || !area.clientHeight) return
    const y = area.scrollTop,
      h = area.clientHeight
    let lo = 1,
      hi = book.numPages
    while (lo < hi) {
      const middle = (lo + hi + 1) >> 1
      if (pages[middle].offsetTop <= y + Math.min(80, h * 0.2)) lo = middle
      else hi = middle - 1
    }
    if (lo !== current && lo !== anchor?.page) status.textContent = ''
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
  function go(n) {
    if (!pages[current]) return
    current = clamp(Math.trunc(Number(n)) || current, 1, book.numPages)
    if (anchor?.page !== current) status.textContent = ''
    number.value = current
    area.scrollTop = pages[current].offsetTop - 8
    info()
    schedule()
  }
  function layout() {
    const w = Math.floor((area.clientWidth - 16) * zoom)
    if (w < 1 || !book) return
    if (width === w) {
      schedule()
      return
    }
    const at = pages[current],
      offset = width ? (area.scrollTop - at.offsetTop) / width : 0
    for (const n of slots.keys()) release(n)
    for (let i = 1; i < pages.length; i++) pages[i].style.height = ''
    width = w
    stack.style.width = w + 'px'
    stack.style.setProperty('--pdf-height', Math.round(width * ratio) + 'px')
    area.scrollTop = at.offsetTop + (offset ? offset * width : -8)
    area.scrollLeft = (area.scrollWidth - area.clientWidth) / 2
    if (anchor?.page === current) anchor.jump = true
    info()
    schedule()
  }
  function selectMatch() {
    if (!hits.length) return
    const row = hits[hit],
      n = marks.findLastIndex((i) => i <= row.line) + 1
    $('.pdfSearch small').textContent = hit + 1 + ' / ' + hits.length + (cursor ? '+' : '')
    if (!n) return
    anchor = { page: n, line: row.line, quote: row.text, query, jump: true }
    go(n)
    locate(n)
  }
  async function search(more = false) {
    const ticket = ++sequence
    if (!more) {
      hits = []
      cursor = null
      hit = -1
      query = input.value.trim()
      anchor = null
      status.textContent = ''
      CSS.highlights?.delete('tenon-pdf')
      $('.pdfSearch small').textContent = ''
    }
    if (!query) return
    try {
      const result = await read({ query, cursor, limit: 60 })
      if (signal.aborted || ticket !== sequence) return
      marks = result.pageLines
      if (!marks || marks.length !== book.numPages) throw Error()
      hits.push(...result.matches)
      cursor = result.next_cursor
      if (!hits.length) {
        $('.pdfSearch small').textContent = t('无匹配', 'No matches')
        return
      }
      hit = (hit + 1) % hits.length
      selectMatch()
    } catch {
      if (ticket === sequence) $('.pdfSearch small').textContent = t('暂无文本', 'No text')
    }
  }
  function step(d) {
    if (!hits.length) return
    if (d > 0 && hit + 1 === hits.length && cursor) return search(true)
    hit = (hit + d + hits.length) % hits.length
    selectMatch()
  }
  input.oninput = (e) => {
    ++sequence
    clearTimeout(timer)
    if (!e.isComposing) timer = setTimeout(() => search(), 200)
  }
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      clearTimeout(timer)
      if (input.value.trim() === query) step(e.shiftKey ? -1 : 1)
      else search()
    }
  }
  number.onfocus = () => number.select()
  number.oninput = () => {
    dirty = true
  }
  number.onblur = () => {
    if (dirty) go(number.value)
    dirty = false
  }
  number.onkeydown = (e) => {
    if (e.key === 'Enter') {
      go(number.value)
      dirty = false
      number.blur()
    }
  }
  area.onscroll = schedule
  root.onkeydown = (e) => {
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
    const b = e.target.closest('[data-pdf]')
    if (!b) return
    const op = b.dataset.pdf
    if (op === 'download') return download().catch((e) => toast(e.message))
    if (op === 'text')
      return openText(anchor?.page === current ? anchor.line : marks?.[current - 1] || line || 1)
    if (op === 'retry') return readPDF(root, options)
    if (!pages[current] || signal.aborted) return
    if (op === 'find' || op === 'close') {
      bar.hidden = op === 'close'
      button('find').setAttribute('aria-pressed', !bar.hidden)
      if (!bar.hidden) {
        input.focus()
        input.select()
      } else {
        clearTimeout(timer)
        ++sequence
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
      JSON.stringify({ action: 'original', run, id: doc.id, digest: file.digest, raw: file.raw }),
      signal,
      fail,
    )
    const position = file.size ? read({ start: line || 1, end: line || 1 }).catch(() => null) : null
    const transport = await data
    if (signal.aborted) return
    task = pdf.getDocument({
      ...transport,
      isEvalSupported: false,
      useWasm: false,
      enableXfa: false,
      maxImageSize: 16000000,
    })
    const [loaded, info] = await Promise.all([task.promise, position])
    if (signal.aborted) return
    book = loaded
    if (book.numPages > 2000) throw Error()
    if (!file.size) $('.pdfFoot button').textContent = t('资料详情', 'Reference details')
    $('.pdfTools small span').textContent = book.numPages
    marks = info?.pageLines
    if (marks?.length !== book.numPages) marks = null
    if (line && marks) {
      const n = marks.findLastIndex((i) => i <= line) + 1
      if (n) {
        current = n
        anchor = { page: n, line, quote: info.excerpt[0]?.[1] || '', jump: true }
      }
    } else if (!line) {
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
        : file.size
          ? ''
          : t('仅原件 · 无文本', 'Original only · No text')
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
    controls(true)
    layout()
    resize.observe(area)
  }
  start().catch(fail)
}
