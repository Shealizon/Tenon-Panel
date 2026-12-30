import { t as tr } from './i18n.js?v=0.23.1-r1'
import { marker, matches, words } from './search.js?v=0.23.1-r1'
import { mathText } from './math.js?v=0.23.1-r1'

const sources = {
  intake: tr('项目原稿', 'Project source'),
  pilot: tr('Pilot 对话', 'Pilot conversation'),
  arxiv: tr('arXiv 检索', 'arXiv search'),
  search: tr('对话提及', 'Mentioned in chat'),
}
const types = {
  lemma: tr('引理', 'Lemma'),
  theorem: tr('定理', 'Theorem'),
  definition: tr('定义', 'Definition'),
  corollary: tr('推论', 'Corollary'),
  proposition: tr('命题', 'Proposition'),
  remark: tr('注记', 'Remark'),
  conjecture: tr('猜想', 'Conjecture'),
}
const original = '2601.14411v2'
const firstMention = '2601.14411'
const nameOf = ([kind, number]) => [types[kind], number].filter(Boolean).join(' ')
const locate = (s) => /^论文第 (\d+)(?:\s*[–—-]\s*(\d+))? 行$/.exec(s || '')
function paperSource(key, source, run, tex = false) {
  const original = run?.goals?.[key]?.original?.source || source
  const range = locate(original)
  if (!range) return ''
  const lines = range[1] + (range[2] ? '–' + range[2] : '')
  return tr(
    tex ? original.replace('论文', 'TeX ') : original,
    (tex ? 'TeX' : 'Paper') + (range[2] ? ' lines ' : ' line ') + lines,
  )
}
const indexWords = (row) => [nameOf(row), row[0], row[2], row[3]].join(' ')

// Project records retain their acquisition events. The search reply mentioned two papers
// before project creation, one of which was subsequently selected as the source.
export function installReferences({ $, ic, esc, set, openSheet, view, refreshSheet }) {
  const sheet = $('sheetBody')
  let docs,
    pending,
    route = '',
    version = '',
    query = '',
    filter = '',
    shelfTop = 0
  const blank = (text) => `<div class="noResults" role="status">${ic('book', 23)}${text}</div>`
  const button = (op, value, text, cls = 'subtle') =>
    `<button type="button" data-refs="${op}" class="${cls}" value="${esc(value)}">${text}</button>`
  const search = (id, label, text = '') =>
    `<label class="sheetSearch">${ic('search', 16)}<input type="search" id="${id}" value="${esc(text)}" placeholder="${label}…" maxlength="200" aria-label="${label}" autocomplete="off"></label>`
  const link = (id, label = 'arXiv ' + id, kind = 'abs') =>
    `<a href="https://arxiv.org/${kind}/${esc(id)}" rel="noopener noreferrer" target="_blank">${esc(label)} ${ic('external', 13)}</a>`
  const cut = () => (view().opening ? 0 : (view().through ?? Infinity))
  const seen = (items) => (items || []).filter(([event]) => event <= cut())

  function visible() {
    const shown = view().opening?.shown ?? Infinity
    if (shown < 2) return []
    return docs.flatMap((d) => {
      if (d.source === 'search' || d.event <= cut()) return [d]
      if (d.source !== 'intake') return []
      if (shown >= 6) return [d]
      return [{ ...d, arxiv: firstMention, source: 'search', math: [], links: [] }]
    })
  }
  function load() {
    if (pending || docs) return
    pending = fetch(new URL('./data/references.json', import.meta.url), {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    })
      .then((r) => {
        if (!r.ok) throw Error()
        return r.json()
      })
      .then((data) => {
        docs = data
        if (view().dialog === 'references') mount(route)
        if (view().dialog === 'node') refreshSheet?.()
      })
      .catch(() => {
        if ($('refRoot'))
          $('refRoot').innerHTML =
            blank(tr('未能载入文献库', 'Could not load papers')) +
            button('retry', '', tr('重新载入', 'Reload'))
      })
      .finally(() => {
        pending = null
      })
  }
  function card(d, hl) {
    const facts = [sources[d.source], 'arXiv ' + d.arxiv]
    if (d.math?.length)
      facts.push(
        d.math.length + tr(' 项数学索引', d.math.length === 1 ? ' indexed statement' : ' indexed statements'),
      )
    const n = seen(d.citations).length
    if (n) facts.push(n + tr(' 处引用', n === 1 ? ' citation' : ' citations'))
    return `<article class="refCard" data-id="${esc(d.arxiv)}">
      <button type="button" class="refOpen" data-refs="open" value="${esc(d.arxiv)}">
      <span class="refDoc">${ic('file', 17)}</span>
      <span><strong>${mathText(d.title, hl, true)}</strong>
      <small class="refCut">${hl(d.authors + ' · ' + d.year)}</small>
      <small>${hl(facts.join(' · '))}</small></span>${ic('next', 15)}</button></article>`
  }
  function shelf(root, list) {
    if (!$('refQuery')) {
      root.innerHTML = `<div class="shelfControls">
        <div class="refBar">${search('refQuery', tr('搜索标题、作者、编号或数学索引', 'Search title, authors, ID or math index'), query)}</div>
        <div class="refTools"><select id="refFilter" aria-label="${tr('筛选资料来源', 'Filter by source')}"><option value="">${tr('全部来源', 'All sources')}</option>${Object.entries(
          sources,
        )
          .map(([k, v]) => `<option value="${k}" ${filter === k ? 'selected' : ''}>${v}</option>`)
          .join('')}</select>
          <small id="refCount" role="status"></small></div></div><div id="refList"></div>`
    }
    function draw() {
      const q = words(query),
        hl = marker(query.trim(), esc)
      const rows = list.filter(
        (d) =>
          (!filter || d.source === filter) &&
          matches(
            q,
            d.title,
            d.authors,
            d.year,
            'arXiv ' + d.arxiv,
            sources[d.source],
            ...(d.math || []).map(indexWords),
          ),
      )
      const mentioned = rows.filter((d) => d.source === 'search').length
      $('refCount').textContent =
        [
          rows.length > mentioned && tr('资料 ', 'Sources · ') + (rows.length - mentioned) + tr(' 项', ''),
          mentioned && tr('对话提及 ', 'Mentioned in chat · ') + mentioned + tr(' 项', ''),
        ]
          .filter(Boolean)
          .join(' · ') || tr('0 项', '0 items')
      $('refList').innerHTML =
        rows.map((d) => card(d, hl)).join('') ||
        blank(
          list.length
            ? tr('没有匹配的资料', 'No matching sources')
            : tr('此时尚未检索到文献', 'No papers found at this point'),
        )
    }
    $('refQuery').oninput = (e) => {
      query = e.target.value
      sheet.scrollTop = 0
      draw()
    }
    $('refFilter').onchange = (e) => {
      filter = e.target.value
      sheet.scrollTop = 0
      draw()
    }
    draw()
  }
  function related(d) {
    const nodes = view().f?.nodes
    if (!nodes || view().opening) return []
    const links = []
    const add = (key, label) => {
      if (!nodes.has(key)) return
      const claim = view().entities.claim(key)
      links.push({ key, label, name: claim.id + ' ' + claim.label, original: claim.originalLabel })
    }
    if (d.source === 'intake') {
      for (const n of nodes.values()) {
        const label = paperSource(n.key, n.source, view().run, true)
        if (label) add(n.key, label)
      }
    }
    for (const [, goal, line] of seen(d.citations))
      add(goal, tr('PDF 提取文本第 ', 'Extracted PDF text · Line ') + line + tr(' 行', ''))
    for (const [event, goal] of seen(d.requests)) add(goal, tr('检索记录 #', 'Search event #') + event)
    return links
  }
  function reader(root, doc, tab) {
    const claims = related(doc),
      math = doc.math || [],
      bib = doc.links || []
    const pages = { meta: tr('基本信息', 'Overview') }
    if (math.length) pages.math = tr('数学索引', 'Math index')
    if (bib.length) pages.bib = tr('参考文献', 'Bibliography')
    if (claims.length) pages.claims = tr('关联命题', 'Related claims')
    if (!Object.hasOwn(pages, tab)) tab = 'meta'
    const id = doc.arxiv
    const tabs = Object.entries(pages)
      .map(
        ([k, v]) =>
          `<button type="button" class="refTab" data-refs="tab" aria-pressed="${tab === k}" value="${id}:${k}">${v}</button>`,
      )
      .join('')
    const metric = (k, n) =>
      n
        ? button(
            'tab',
            id + ':' + k,
            `<span>${pages[k]}</span><span>${n} ${tr('项', n === 1 ? 'item' : 'items')}</span>${ic('next', 14)}`,
            'refMetric',
          )
        : ''
    const info = [
      tr('论文', 'Paper'),
      sources[doc.source],
      doc.source === 'intake' && doc.event > cut()
        ? tr('已获取 TeX', 'TeX retrieved')
        : doc.source !== 'search' && tr('入库后首个事件 #', 'First event after import #') + doc.event,
    ]
      .filter(Boolean)
      .join(' · ')
    const status = doc.source === 'search' ? tr('首次检索提及', 'First mentioned in search') : info
    const signature = [id, tab, Object.keys(pages), status].join('|')
    if (root.dataset.view !== signature) {
      root.dataset.view = signature
      root.innerHTML = `<div class="refBar">${button('all', '', ic('prev', 15) + tr('全部资料', 'All sources'))}</div>
        <div class="refTitle">${mathText(doc.title)}</div>
        <small>${esc(doc.authors + ' · ' + doc.year)}</small>
        <div class="refLinks">${link(id)}${link(id, tr('PDF 原文', 'Original PDF'), 'pdf')}</div>
        <div class="shelfControls refNav">
          ${Object.keys(pages).length > 1 ? `<div class="refTabs">${tabs}</div>` : ''}
          ${tab === 'meta' ? '' : search('refFind', tr('搜索', 'Search ') + pages[tab])}</div>
        <div id="refDetail" data-doc="${tab}"></div>`
    }
    function draw() {
      const q = $('refFind')?.value.trim() || '',
        hl = marker(q, esc),
        keys = words(q)
      let body
      if (tab === 'meta') {
        body = `<div class="refRow"><small>${status}</small></div>
          <div class="refMetrics">${metric('math', math.length)}${metric('bib', bib.length)}${metric('claims', claims.length)}</div>`
      } else if (tab === 'math') {
        body = math
          .filter((row) => matches(keys, indexWords(row)))
          .map((row) => {
            const [, , label, start, end] = row
            const lines = start + (end > start ? '–' + end : '')
            return `<div class="refMath"><span>${hl(nameOf(row))}</span><div>${hl(label)}<small>TeX ${tr('第', end > start ? 'lines' : 'line')} ${hl(lines)}${tr(' 行', '')}</small></div></div>`
          })
          .join('')
      } else if (tab === 'bib') {
        body = bib
          .filter(([line, arxiv]) => matches(keys, 'arXiv', line, arxiv))
          .map(
            ([line, arxiv]) =>
              `<div class="refBib refLinks">${link(arxiv)}<small>TeX ${tr('第', 'line')} ${line}${tr(' 行', '')}</small></div>`,
          )
          .join('')
        if (!q)
          body =
            `<small>${tr('原稿参考文献中标有 arXiv 编号的条目', 'References with arXiv IDs in the source bibliography')}</small>` +
            body
      } else {
        body = claims
          .filter((c) => matches(keys, c.name, c.label, c.key, c.original))
          .map(
            (c) =>
              `<button class="refLink" data-node="${esc(c.key)}">${ic('target', 15)}<span>${hl(c.name)}<small>${hl(c.label)}</small></span></button>`,
          )
          .join('')
      }
      $('refDetail').innerHTML = body || blank(tr('没有匹配的条目', 'No matching entries'))
    }
    if ($('refFind'))
      $('refFind').oninput = () => {
        sheet.scrollTop = 0
        draw()
      }
    draw()
  }

  function mount(key = '') {
    route = key
    if (!$('refRoot') || $('refRoot').dataset.route !== key) {
      set('sheetBody', `<div id="refRoot" data-route="${esc(key)}"></div>`)
      version = ''
    }
    const root = $('refRoot')
    if (!docs) {
      if (!pending || !root.children.length) root.innerHTML = blank(tr('正在读取资料…', 'Loading papers…'))
      return load()
    }
    const list = visible()
    const [id, tab] = key.split(':')
    const doc = list.find((d) => d.arxiv === id || (id === firstMention && d.arxiv === original))
    const stamp = [
      list
        .map((d) =>
          [d.arxiv, d.source, d.event <= cut(), seen(d.requests).length, seen(d.citations).length].join(':'),
        )
        .join('|'),
      doc?.source === 'intake' ? view().f?.nodes?.size : 0,
    ].join(';')
    if (stamp === version) return
    version = stamp
    if (!key) return shelf(root, list)
    if (doc) return reader(root, doc, tab)
    root.dataset.view = ''
    root.innerHTML =
      button('all', '', ic('prev', 15) + tr('全部资料', 'All sources')) +
      blank(tr('该时刻暂无此文献', 'Paper unavailable at this point'))
  }
  function citations(goal, source) {
    const links = []
    const label = paperSource(goal, source, view().run)
    if (label)
      links.push(
        button(
          'open',
          original,
          ic('book', 15) + tr('Guth、Wang、Zahl · ', 'Guth, Wang, Zahl · ') + esc(label),
          'refLink',
        ),
      )
    for (const d of docs || []) {
      for (const [event, k, line] of [...seen(d.citations), ...seen(d.requests)]) {
        if (k !== goal) continue
        const label = line
          ? tr('PDF 提取文本第 ', 'Extracted PDF text · Line ') + line + tr(' 行', '')
          : tr('检索记录 #', 'Search event #') + event
        links.push(button('open', d.arxiv, ic('book', 15) + esc(d.arxiv + ' · ' + label), 'refLink'))
      }
    }
    return links.length
      ? `<section class="refCites"><h3>${ic('book', 16)}${tr('参考资料', 'References')}</h3>${links.join('')}</section>`
      : ''
  }
  sheet.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-refs]')
    if (!b) return
    const op = b.dataset.refs
    if (op === 'retry') return mount(route)
    if (op === 'all') return openSheet('references', '', { top: shelfTop })
    if ($('refQuery')) shelfTop = sheet.scrollTop
    openSheet('references', b.value, { link: op === 'open', keepTrail: op === 'tab' })
  })
  load()
  return { mount, citations }
}
