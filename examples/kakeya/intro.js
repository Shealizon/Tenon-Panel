import { runModes } from './model.js'
import { mathText, prepareMath } from './math.js'

const phases = {
  queued: '排队中',
  thinking: '正在思考',
  writing: '生成回复',
  web_search: '检索公开资料',
  paper_fetch: '获取论文',
  draft: '整理委托',
}
const pending = (frame) => ['thinking', 'writing'].includes(frame?.kind)

function stamp(ms) {
  const s = Math.floor(ms / 1000)
  return [Math.floor(s / 60), s % 60].map((v) => String(v).padStart(2, '0')).join(':')
}
function spent(ms) {
  const s = Math.floor(ms / 1000)
  if (!s) return '不足 1 秒'
  return s >= 60 ? Math.floor(s / 60) + ' 分 ' + String(s % 60).padStart(2, '0') + ' 秒' : s + ' 秒'
}

// Stop at the current step so an early frame never reveals later activity.
function processBody(steps, ic, frame) {
  const visible = frame ? steps.slice(0, frame.step ?? 0) : steps
  if (frame) visible.push([frame.active || frame.kind, Math.max(0, frame.elapsed || 0)])
  const total = visible.reduce((n, [, ms]) => n + ms, 0)
  const rows = visible.map(([kind, ms], i) => {
    const active = frame && i === visible.length - 1
    const duration = !active && ms < 1000 ? (ms || '&lt;1') + ' ms' : spent(ms)
    return `<li ${active ? 'aria-current="step"' : ''}><span>${phases[kind] || '处理中'}</span><time>${duration}</time></li>`
  })
  const dots = '<span class="ownerDots"><i></i><i></i><i></i></span>'
  const title = frame ? dots + (phases[visible.at(-1)[0]] || '处理中') : '处理过程'
  return `<summary>${title}<time>${frame && total < 1000 ? '' : spent(total)}</time>${ic('next', 13)}</summary><ol>${rows.join('')}</ol>`
}

// Mirror Pilot's reference badges without rewriting a Markdown link or a formula.
function sourceUrl(item) {
  if (!item?.url) return null
  try {
    const url = new URL(item.url)
    return url.protocol === 'https:' && !url.username && !url.password ? url : null
  } catch {
    return null
  }
}
function answer(text, sources, render) {
  const content = render(text)
  if (!sources?.length || !/\[\d+\]/.test(text)) return content
  const html = document.createElement('template')
  html.innerHTML = content
  const walker = document.createTreeWalker(html.content, NodeFilter.SHOW_TEXT)
  const nodes = []
  while (walker.nextNode()) nodes.push(walker.currentNode)
  for (const node of nodes) {
    if (node.parentElement?.closest('a,pre,code,.mdMath,button')) continue
    const parts = node.textContent.split(/(\[\d{1,3}\])/g)
    if (parts.length === 1) continue
    node.replaceWith(
      ...parts.map((s, i) => {
        if (i % 2 === 0) return s
        const item = sources[Number(s.slice(1, -1)) - 1]
        const url = sourceUrl(item)
        if (!url) return s
        const a = document.createElement('a')
        a.className = 'webRef'
        a.textContent = s.slice(1, -1)
        a.title = item.title || url.hostname
        a.href = url.href
        a.target = '_blank'
        a.rel = 'noopener noreferrer'
        return a
      }),
    )
  }
  return html.innerHTML
}
function resources(m, ic, esc) {
  const refs = (m.sources || [])
    .map((s, i) => {
      const url = sourceUrl(s)
      if (!url) return ''
      const link = `href="${esc(url.href)}" target="_blank" rel="noopener noreferrer"`
      if (m.mode && s.arxiv)
        return `<section class="researchPaper"><div>${ic('book', 18)}<div>
        <a ${link}>${mathText(s.title, esc, true)} ${ic('external', 14)}</a>
        <small>${esc([s.authors?.join(', '), 'arXiv ' + s.arxiv].filter(Boolean).join(' · '))}</small></div></div></section>`
      return `<a ${link}><small>${i + 1}</small><span>${esc(s.title || url.hostname)}<small>${esc(url.hostname)}</small></span>${ic('external', 15)}</a>`
    })
    .filter(Boolean)
  if (m.mode || !refs.length) return refs.join('')
  return `<details class="webSources"><summary>${ic('link', 15)}来源 · ${refs.length}${ic('down', 14)}</summary>${refs.join('')}</details>`
}

// Delay incomplete math until the closing delimiter is available, as in Pilot.
function streamText(text) {
  const parsed = prepareMath(text || '')
  const open = parsed.text
    .replace(/\x60[^\x60]*\x60/g, (s) => ' '.repeat(s.length))
    .search(/(?<!\\)(?:\$(?!\s)|\\(?:[[(]|begin\{|$))/)
  return parsed.raw(open < 0 ? parsed.text : parsed.text.slice(0, open))
}
function live(intro, ic, render, frame) {
  if (!pending(frame)) return ''
  const m = intro.messages[frame.index]
  return `<div class="ownerLine" data-message="${frame.index}">${ic('chat')}<div>
    <details id="pilotProgress" class="pilotProcess ownerStatus">${processBody(m.steps || [], ic, frame)}</details>
    <div class="chatBody streaming" aria-live="off">${answer(streamText(frame.text), m.sources, render)}</div>
  </div></div>`
}

function proposal(intro, m, frame, ic, esc, render) {
  const mode = runModes[m.mode].label
  const applied = m.confirmed && (!frame || frame.kind === 'created')
  const sending = frame?.kind === 'confirm'
  const fields = [
    ['运行模式', mode],
    ['证明策略', m.strategy === 'auto' ? '自动' : m.strategy],
    ['模型并发', intro.agents],
    ['请求上限', m.maxTurns],
    ['Doctor 评估', m.evaluateOnCompletion == null ? null : m.evaluateOnCompletion ? '开启' : '关闭'],
  ].filter(([, value]) => value != null)
  const values = fields.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')
  const paper = sourceUrl(intro.messages.find((entry) => entry.mode && entry.sources?.length)?.sources[0])
  const file =
    intro.fileName && paper
      ? `<a class="subtle" href="${esc(paper.href)}" title="在 arXiv 查看论文" target="_blank" rel="noopener noreferrer">${ic('file', 16)}${esc(intro.fileName)}</a>`
      : ''
  const receipt = applied
    ? '<span class="opReceipt"><button type="button" disabled>项目已创建</button></span>'
    : ''
  const controls = applied
    ? ''
    : `<div class="draftButtons">
    <button type="button" disabled class="subtle">${ic('pencil', 16)}修改</button>
    <button type="button" disabled class="primary" ${sending ? 'data-sending aria-busy="true"' : ''}>${sending ? '<i class="spinner"></i>提交中' : ic('arrow', 16) + '确认并运行'}</button>
    </div>`
  return `<details class="pilotProposal pilotFold commissionCard" data-phase="${applied ? 'done' : 'ready'}" ${applied ? '' : 'open'}>
      <summary>${ic(applied ? 'tick' : 'target', 16)}<strong>${mathText(intro.title, esc, true)}</strong>${receipt}${ic('down', 15)}</summary>
      <section class="commissionText chatBody" tabindex="0">${render(intro.problem)}</section>
      <section class="commissionFiles">${file}<span>${ic('layers', 15)}Mathlib · Lean ${esc(intro.toolchain)}</span></section>
      ${m.mode === 'economy' ? '' : `<section class="commissionDiff"><span>${esc(mode)}模式</span></section>`}
      <details><summary>全部配置${ic('down', 14)}</summary><dl>${values}</dl></details>
      ${controls}</details>`
}

function choices(m, frame, ic, esc) {
  const options = m.options.map((option, i) => {
    const selected = frame?.kind === 'select' && i === m.selected
    return `<button type="button" class="subtle" disabled aria-pressed="${selected}">${selected ? ic('tick', 15) : ''}${esc(option)}</button>`
  })
  return `<div class="pilotChoice"><b>${mathText(m.text)}</b>${options.join('')}</div>`
}

function composer(frame, ic, esc) {
  const typing = frame?.kind === 'typing' ? frame.text || '' : ''
  const waiting = pending(frame)
  const suggestions = frame?.shown
    ? ''
    : [
        ['attach', 'file', '分析论文'],
        ['findPaper', 'search', '查找论文'],
        ['create', 'plus', '新建项目'],
      ]
        .map(
          ([id, glyph, label]) =>
            `<button type="button" disabled data-pilot="${id}" class="subtle">${ic(glyph, 16)}${label}</button>`,
        )
        .join('')
  return `<div id="pilotSuggestions">${suggestions}</div>
    <div class="ownerCompose"><div id="ownerComposeBox">
      <div class="ownerTools">
        <button type="button" class="icon" id="ownerAttach" disabled aria-label="添加文件">${ic('attach', 16)}</button>
        <textarea id="ownerText" readonly tabindex="-1" aria-label="发送给研究助手" placeholder="输入问题或拖入论文…" rows="1">${esc(typing)}</textarea>
        <button type="button" id="sendOwner" disabled ${waiting || typing ? 'data-active' : ''} aria-label="${waiting ? '停止回复' : '发送'}">${ic(waiting ? 'stop' : 'send', 18)}</button>
      </div>
    </div></div>`
}

export function introduction(intro, ic, esc, render, frame = null, home = false) {
  const messages = intro.messages.slice(0, frame?.shown ?? intro.messages.length)
  const history = messages
    .map((m, index) => {
      const last = index === messages.length - 1
      const choice = last && m.options
      const text = choice ? m.prompt || '请选择' : m.text
      const content = answer(text, m.sources, render)
      const body = `<div class="chatBody">${content}</div>`
      const sentAt = stamp(m.ms)
      const meta = `<small class="pilotMeta"><time title="距首次发送 ${sentAt}.${String(m.ms % 1000).padStart(3, '0')}">${sentAt}</time>
        <button class="icon" type="button" data-copy-message="${index}" aria-label="复制原文" title="复制原文">${ic('copy', 15)}</button></small>`
      if (m.role === 'user')
        return `<article tabindex="-1" class="userLine" data-message="${index}">${body}${meta}</article>`
      const process = m.steps?.length
        ? `<details class="pilotProcess" data-process="${index}">${processBody(m.steps, ic)}</details>`
        : ''
      let card = resources(m, ic, esc)
      if (choice) card += choices(m, frame, ic, esc)
      if (last && m.mode) card += proposal(intro, m, frame, ic, esc, render)
      return `<article tabindex="-1" class="ownerLine" data-message="${index}">${ic('chat')}<div>${process}${body}${card}${meta}</div></article>`
    })
    .join('')
  const chat = `<div id="ownerList" role="log" aria-label="对话" aria-live="off"><div id="ownerHistory">${history}</div><div id="pilotStream">${live(intro, ic, render, frame)}</div></div>`
  const attrs = `data-intro="${esc(frame?.kind || 'history')}" data-index="${esc(frame?.index ?? -1)}" data-shown="${messages.length}"`
  if (!home) return `<div id="pilotPanel" ${attrs}>${chat}</div>`
  return `<section id="pilotHome" class="${messages.length ? '' : 'pilotLanding'}" ${attrs}>
    <div class="pilotGreeting"><h1>今天想研究什么？</h1></div>
    ${chat}${composer(frame, ic, esc)}</section>`
}

const remembered = new WeakMap()
const nearEnd = (list) => list.scrollHeight - list.scrollTop - list.clientHeight < 60
const disclosureKey = (el) =>
  [el.closest('[data-message]')?.dataset.message, el.classList[0], el.dataset.phase].join('/')

export function rememberIntroduction(container) {
  const list = container.querySelector('[data-intro] #ownerList')
  if (!list) {
    remembered.delete(container)
    return
  }
  remembered.set(container, {
    follow: nearEnd(list),
    scroll: list.scrollTop,
    commission: list.querySelector('.commissionText')?.scrollTop || 0,
    folds: new Map([...list.querySelectorAll('details')].map((el) => [disclosureKey(el), el.open])),
  })
}

export function syncIntroduction(container, frame = null) {
  const list = container.querySelector('[data-intro] #ownerList')
  const state = remembered.get(container)
  remembered.delete(container)
  if (!list) return
  if (state) {
    for (const el of list.querySelectorAll('details')) {
      const key = disclosureKey(el)
      if (state.folds.has(key)) el.open = state.folds.get(key)
    }
    const text = list.querySelector('.commissionText')
    if (text) text.scrollTop = state.commission
  }
  list.scrollTop = state && !state.follow ? state.scroll : frame ? list.scrollHeight : 0
}

// Update only the input or the live reply. The previous messages, selection,
// open disclosures and any manual scrolling survive every streaming tick.
export function updateIntroduction(container, intro, ic, esc, render, frame) {
  const root = container.querySelector('[data-intro]')
  if (
    !root ||
    !frame ||
    root.dataset.intro !== frame.kind ||
    Number(root.dataset.index) !== frame.index ||
    Number(root.dataset.shown) !== frame.shown
  )
    return false
  if (frame.kind === 'typing') {
    const input = root.querySelector('#ownerText')
    if (!input) return false
    input.value = frame.text || ''
    root.querySelector('#sendOwner').toggleAttribute('data-active', Boolean(input.value))
    return true
  }
  if (!pending(frame)) return false
  const list = root.querySelector('#ownerList')
  const progress = root.querySelector('#pilotProgress')
  if (!progress) return false
  const follow = nearEnd(list)
  const m = intro.messages[frame.index]
  const status = processBody(m.steps || [], ic, frame)
  if (status !== progress._html) {
    const focus = progress.firstElementChild === document.activeElement
    progress._html = status
    progress.innerHTML = status
    if (focus) progress.firstElementChild.focus({ preventScroll: true })
  }
  const body = progress.nextElementSibling
  const text = streamText(frame.text)
  if (text !== body._text) {
    body._text = text
    body.innerHTML = answer(text, m.sources, render)
  }
  if (follow) list.scrollTop = list.scrollHeight
  return true
}
