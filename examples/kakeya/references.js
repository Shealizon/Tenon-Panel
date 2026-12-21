import { marker, matches, words } from './search.js'
import { mathText } from './math.js'

const sources = { intake: '项目原稿', pilot: 'Pilot 对话', arxiv: 'arXiv 检索', search: '对话提及' }
const types = {
  lemma: '引理',
  theorem: '定理',
  definition: '定义',
  corollary: '推论',
  proposition: '命题',
  remark: '注记',
  conjecture: '猜想',
}
const original = '2601.14411v2'
const firstMention = '2601.14411'
const nameOf = ([kind, number]) => [types[kind], number].filter(Boolean).join(' ')
const locate = (s) => /^论文第 (\d+)(?:\s*[–—-]\s*(\d+))? 行$/.exec(s || '')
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
        if ($('refRoot')) $('refRoot').innerHTML = blank('未能载入文献库') + button('retry', '', '重新载入')
      })
      .finally(() => {
        pending = null
      })
  }
  function card(d, hl) {
    const facts = [sources[d.source], 'arXiv ' + d.arxiv]
    if (d.math?.length) facts.push(d.math.length + ' 项数学索引')
    const n = seen(d.citations).length
    if (n) facts.push(n + ' 处引用')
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
        <div class="refBar">${search('refQuery', '搜索标题、作者、编号或数学索引', query)}</div>
        <div class="refTools"><select id="refFilter" aria-label="筛选资料来源"><option value="">全部来源</option>${Object.entries(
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
          rows.length > mentioned && '资料 ' + (rows.length - mentioned) + ' 项',
          mentioned && '对话提及 ' + mentioned + ' 项',
        ]
          .filter(Boolean)
          .join(' · ') || '0 项'
      $('refList').innerHTML =
        rows.map((d) => card(d, hl)).join('') || blank(list.length ? '没有匹配的资料' : '此时尚未检索到文献')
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
      links.push({ key, label, name: claim.id + ' ' + claim.label })
    }
    if (d.source === 'intake') {
      for (const n of nodes.values()) {
        if (locate(n.source)) add(n.key, n.source.replace('论文', 'TeX '))
      }
    }
    for (const [, goal, line] of seen(d.citations)) add(goal, 'PDF 提取文本第 ' + line + ' 行')
    for (const [event, goal] of seen(d.requests)) add(goal, '检索记录 #' + event)
    return links
  }
  function reader(root, doc, tab) {
    const claims = related(doc),
      math = doc.math || [],
      bib = doc.links || []
    const pages = { meta: '基本信息' }
    if (math.length) pages.math = '数学索引'
    if (bib.length) pages.bib = '参考文献'
    if (claims.length) pages.claims = '关联命题'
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
            `<span>${pages[k]}</span><span>${n} 项</span>${ic('next', 14)}`,
            'refMetric',
          )
        : ''
    const info = [
      '论文',
      sources[doc.source],
      doc.source === 'intake' && doc.event > cut()
        ? '已获取 TeX'
        : doc.source !== 'search' && '入库后首个事件 #' + doc.event,
    ]
      .filter(Boolean)
      .join(' · ')
    const status = doc.source === 'search' ? '首次检索提及' : info
    const signature = [id, tab, Object.keys(pages), status].join('|')
    if (root.dataset.view !== signature) {
      root.dataset.view = signature
      root.innerHTML = `<div class="refBar">${button('all', '', ic('prev', 15) + '全部资料')}</div>
        <div class="refTitle">${mathText(doc.title)}</div>
        <small>${esc(doc.authors + ' · ' + doc.year)}</small>
        <div class="refLinks">${link(id)}${link(id, 'PDF 原文', 'pdf')}</div>
        <div class="shelfControls refNav">
          ${Object.keys(pages).length > 1 ? `<div class="refTabs">${tabs}</div>` : ''}
          ${tab === 'meta' ? '' : search('refFind', '搜索' + pages[tab])}</div>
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
            return `<div class="refMath"><span>${hl(nameOf(row))}</span><div>${hl(label)}<small>TeX 第 ${hl(lines)} 行</small></div></div>`
          })
          .join('')
      } else if (tab === 'bib') {
        body = bib
          .filter(([line, arxiv]) => matches(keys, 'arXiv', line, arxiv))
          .map(
            ([line, arxiv]) =>
              `<div class="refBib refLinks">${link(arxiv)}<small>TeX 第 ${line} 行</small></div>`,
          )
          .join('')
        if (!q) body = '<small>原稿参考文献中标有 arXiv 编号的条目</small>' + body
      } else {
        body = claims
          .filter((c) => matches(keys, c.name, c.label, c.key))
          .map(
            (c) =>
              `<button class="refLink" data-node="${esc(c.key)}">${ic('target', 15)}<span>${hl(c.name)}<small>${hl(c.label)}</small></span></button>`,
          )
          .join('')
      }
      $('refDetail').innerHTML = body || blank('没有匹配的条目')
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
      if (!pending || !root.children.length) root.innerHTML = blank('正在读取资料…')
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
    root.innerHTML = button('all', '', ic('prev', 15) + '全部资料') + blank('该时刻暂无此文献')
  }
  function citations(goal, source) {
    const links = []
    if (locate(source))
      links.push(button('open', original, ic('book', 15) + 'Guth、Wang、Zahl · ' + esc(source), 'refLink'))
    for (const d of docs || []) {
      for (const [event, k, line] of [...seen(d.citations), ...seen(d.requests)]) {
        if (k !== goal) continue
        const label = line ? 'PDF 提取文本第 ' + line + ' 行' : '检索记录 #' + event
        links.push(button('open', d.arxiv, ic('book', 15) + esc(d.arxiv + ' · ' + label), 'refLink'))
      }
    }
    return links.length
      ? `<section class="refCites"><h3>${ic('book', 16)}参考资料</h3>${links.join('')}</section>`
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
