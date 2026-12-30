import { t, isEnglish } from './i18n.js?v=0.23.1-r1'
import { localizedIntro } from './intro-en.js?v=0.23.1-r1'
import { runModes } from './model.js?v=0.23.1-r1'
import { mathText, prepareMath } from './math.js?v=0.23.1-r1'

const phases = {
  queued: t('排队中', 'Queued'),
  thinking: t('正在思考', 'Thinking'),
  writing: t('生成回复', 'Writing the reply'),
  web_search: t('检索公开资料', 'Searching public sources'),
  paper_fetch: t('获取论文', 'Retrieving the paper'),
  draft: t('整理委托', 'Drafting the task'),
}
const pending = (frame) => ['thinking', 'writing'].includes(frame?.kind)

function stamp(ms) {
  const s = Math.floor(ms / 1000)
  return [Math.floor(s / 60), s % 60].map((v) => String(v).padStart(2, '0')).join(':')
}
function spent(ms) {
  const s = Math.floor(ms / 1000)
  if (!s) return t('不足 1 秒', 'Under 1 s')
  return s >= 60
    ? Math.floor(s / 60) + t(' 分 ', ' min ') + String(s % 60).padStart(2, '0') + t(' 秒', ' s')
    : s + t(' 秒', ' s')
}

// Stop at the current step so an early frame never reveals later activity.
function processBody(steps, ic, frame) {
  const visible = frame ? steps.slice(0, frame.step ?? 0) : steps
  if (frame) visible.push([frame.active || frame.kind, Math.max(0, frame.elapsed || 0)])
  const total = visible.reduce((n, [, ms]) => n + ms, 0)
  const rows = visible.map(([kind, ms], i) => {
    const active = frame && i === visible.length - 1
    const duration = !active && ms < 1000 ? (ms || '&lt;1') + ' ms' : spent(ms)
    return `<li ${active ? 'aria-current="step"' : ''}><span>${phases[kind] || t('处理中', 'Working')}</span><time>${duration}</time></li>`
  })
  const dots = '<span class="ownerDots"><i></i><i></i><i></i></span>'
  const title = frame
    ? dots + (phases[visible.at(-1)[0]] || t('处理中', 'Working'))
    : t('处理过程', 'Activity')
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
  return `<details class="webSources"><summary>${ic('link', 15)}${t('来源', 'Sources')} · ${refs.length}${ic('down', 14)}</summary>${refs.join('')}</details>`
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

function proposal(intro, parallel, m, frame, ic, esc, render) {
  const mode = runModes[m.mode].label
  const applied = m.confirmed && (!frame || frame.kind === 'created')
  const sending = frame?.kind === 'confirm'
  const fields = [
    [t('运行模式', 'Mode'), mode],
    [t('证明策略', 'Proof strategy'), m.strategy === 'auto' ? t('自动', 'Automatic') : m.strategy],
    [t('模型并发', 'Concurrent model requests'), intro.agents],
    [t('请求上限', 'Request limit'), m.maxTurns],
    [
      t('Doctor 评估', 'Doctor review'),
      m.evaluateOnCompletion == null ? null : m.evaluateOnCompletion ? t('开启', 'On') : t('关闭', 'Off'),
    ],
  ].filter(([, value]) => value != null)
  const values = fields.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')
  const paper = sourceUrl(intro.messages.find((entry) => entry.mode && entry.sources?.length)?.sources[0])
  const file =
    intro.fileName && paper
      ? `<a class="subtle" href="${esc(paper.href)}" title="${t('在 arXiv 查看论文', 'View the paper on arXiv')}" target="_blank" rel="noopener noreferrer">${ic('file', 16)}${esc(intro.fileName)}</a>`
      : ''
  const receipt = applied
    ? `<span class="opReceipt"><button type="button" disabled>${t('项目已创建', 'Project created')}</button></span>`
    : ''
  const controls = applied
    ? ''
    : `<div class="draftButtons">
    <button type="button" disabled class="subtle">${ic('pencil', 16)}${t('修改', 'Edit')}</button>
    <button type="button" disabled class="primary" ${sending ? 'data-sending aria-busy="true"' : ''}>${sending ? '<i class="spinner"></i>' + t('提交中', 'Submitting…') : ic('arrow', 16) + t('确认并运行', 'Confirm and run')}</button>
    </div>`
  return `<details class="pilotProposal pilotFold commissionCard" data-phase="${applied ? 'done' : 'ready'}" ${applied ? '' : 'open'}>
      <summary>${ic(applied ? 'tick' : 'target', 16)}<strong>${mathText(intro.title, esc, true)}</strong>${receipt}${ic('down', 15)}</summary>
      <section class="commissionText chatBody" tabindex="0">${render(intro.problem)}</section>
      <section class="commissionFiles">${file}<span>${ic('layers', 15)}Mathlib · Lean ${esc(intro.toolchain)}</span></section>
      ${m.mode === 'economy' ? '' : `<section class="commissionDiff"><span>${esc(mode)}${t('模式', ' mode')}</span></section>`}
      <details><summary>${t('全部配置', 'All settings')}${ic('down', 14)}</summary><dl>${values}</dl></details>
      ${parallelText('taskTranslation', `<b>${mathText(parallel.title, esc, true)}</b>${render(parallel.problem)}`, ic)}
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
        ['attach', 'file', t('分析论文', 'Analyze a paper')],
        ['findPaper', 'search', t('查找论文', 'Find a paper')],
        ['create', 'plus', t('新建项目', 'New project')],
      ]
        .map(
          ([id, glyph, label]) =>
            `<button type="button" disabled data-pilot="${id}" class="subtle">${ic(glyph, 16)}${label}</button>`,
        )
        .join('')
  return `<div id="pilotSuggestions">${suggestions}</div>
    <div class="ownerCompose"><div id="ownerComposeBox">
      <div class="ownerTools">
        <button type="button" class="icon" id="ownerAttach" disabled aria-label="${t('添加文件', 'Attach a file')}">${ic('attach', 16)}</button>
        <textarea id="ownerText" readonly tabindex="-1" aria-label="${t('发送给研究助手', 'Message Pilot')}" placeholder="${t('输入问题或拖入论文…', 'Ask a question or drop a paper here…')}" rows="1">${esc(typing)}</textarea>
        <button type="button" id="sendOwner" disabled ${waiting || typing ? 'data-active' : ''} aria-label="${waiting ? t('停止回复', 'Stop reply') : t('发送', 'Send')}">${ic(waiting ? 'stop' : 'send', 18)}</button>
      </div>
    </div></div>`
}

// Only completed messages have a parallel text. A streaming reply and its
// translation must never reveal words beyond the current frame.
function parallelText(kind, html, ic) {
  return `<details class="${kind} parallelText">
    <summary>${kind === 'taskTranslation' ? t('委托英文译文', 'Original task in Chinese') : t('英文译文', 'Original Chinese')}${ic('down', 13)}</summary>
    <div class="chatBody" lang="${t('en', 'zh-CN')}" ${isEnglish() ? 'data-original' : ''}>${html}</div>
  </details>`
}

function messageFooter(m, index, ic, esc, render) {
  const sentAt = stamp(m.ms)
  const exact = sentAt + '.' + String(m.ms % 1000).padStart(3, '0')
  const title = t('距首次发送 ' + exact, exact + ' since the first message')
  const copy = t('复制原文', 'Copy original Chinese')
  let text = answer(m.text, m.sources, render)
  if (m.options) {
    text += `<ol>${m.options.map((option) => `<li>${esc(option)}</li>`).join('')}</ol>`
  }
  return `<section class="messageFoot">${parallelText('messageTranslation', text, ic)}
    <small class="pilotMeta"><time title="${title}">${sentAt}</time>
    <button class="icon" type="button" data-copy-message="${index}" aria-label="${copy}" title="${copy}">${ic('copy', 15)}</button></small>
   </section>`
}

export function introduction(source, ic, esc, render, frame = null, home = false) {
  const intro = localizedIntro(source)
  const parallel = localizedIntro(source, !isEnglish())
  const messages = intro.messages.slice(0, frame?.shown ?? intro.messages.length)
  const history = messages
    .map((m, index) => {
      const last = index === messages.length - 1
      const choice = last && m.options
      const text = choice ? m.prompt || t('请选择', 'Choose one') : m.text
      const content = answer(text, m.sources, render)
      const body = `<div class="chatBody" lang="${t('zh-CN', 'en')}" ${isEnglish() ? '' : 'data-original'}>${content}</div>`
      const meta = messageFooter(parallel.messages[index], index, ic, esc, render)
      if (m.role === 'user')
        return `<article tabindex="-1" class="userLine" data-message="${index}">${body}${meta}</article>`
      const process = m.steps?.length
        ? `<details class="pilotProcess" data-process="${index}">${processBody(m.steps, ic)}</details>`
        : ''
      let card = resources(m, ic, esc)
      if (choice) card += choices(m, frame, ic, esc)
      if (last && m.mode) card += proposal(intro, parallel, m, frame, ic, esc, render)
      return `<article tabindex="-1" class="ownerLine" data-message="${index}">${ic('chat')}<div>${process}${body}${card}${meta}</div></article>`
    })
    .join('')
  const chat = `<div id="ownerList" role="log" aria-label="${t('对话', 'Conversation')}" aria-live="off"><div id="ownerHistory">${history}</div><div id="pilotStream">${live(intro, ic, render, frame)}</div></div>`
  const attrs = `data-intro="${esc(frame?.kind || 'history')}" data-index="${esc(frame?.index ?? -1)}" data-shown="${messages.length}"`
  if (!home) return `<div id="pilotPanel" ${attrs}>${chat}</div>`
  return `<section id="pilotHome" class="${messages.length ? '' : 'pilotLanding'}" ${attrs}>
    <div class="pilotGreeting"><h1>${t('今天想研究什么？', 'What would you like to research today?')}</h1></div>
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
