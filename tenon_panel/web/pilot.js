import { fileError, readFiles, formats, isPDF, parsePDF, sourceChoice, switchSource } from './studio.js'
import { live, runModes, time } from './model.js'
import { mathText, prepareMath } from './math.js'
import { words, marker, excerpt, followResult, focusRow, matches } from './search.js'
import { installArchive } from './projects.js'
import { enableQuoting } from './quotes.js'

const pending = (r) => r && ['queued', 'thinking', 'searching', 'streaming', 'preparing'].includes(r.status)
const modes = { project: '本项目', projects: '全部项目', presets: '预设', mathlib: 'Mathlib' }
const projectDialogs = ['export', 'doctor', 'summary', 'compare', 'info', 'edit', 'copy']
const actionNames = {
  summary: '运行报告',
  compare: '对比项目',
  info: '项目信息',
  edit: '编辑委托',
  copy: '以此新建',
  create: '创建项目',
  pause: '立即暂停',
  drain: '交接后暂停',
  resume: '开始 / 继续证明',
  stop: '终止运行',
  mode: '更换运行模式',
  concurrency: '调整模型并发',
  lean_concurrency: '调整 Lean 并发',
  budget: '调整预算',
  navigate: '前往',
  export: '导出',
  settings: '打开设置',
  amend: '修订委托',
  references: '参考资料',
  preset_audit: '核验 Lean 预设',
  preset: '整理为 Lean 预设',
  guide: '提交规划建议',
  doctor: '检查工程',
  rename: '修改项目名称',
  archive: '归档',
  favorite: '收藏',
}
const limits = {
  max_turns: '请求上限',
  min_remaining_percent: '订阅保留 %',
  max_responses: '响应上限',
  max_tokens: 'Token 上限',
  max_api_cents: 'API 费用上限',
}
const budgetValue = (k, n) =>
  k === 'max_api_cents'
    ? '¥' + (n / 100).toFixed(2)
    : n.toLocaleString() + (k === 'min_remaining_percent' ? '%' : '')
const pages = {
  tree: '证明',
  goals: '形式化目标',
  source: '提交委托',
  result: '交付',
  journal: '运行日志',
  pick: '选择项目',
  library: 'Lean 库',
  presets: 'Lean 预设',
  home: '首页',
  report: '核验详情',
  replay: '回放',
  settings: '设置',
  references: '参考资料',
}
const imageFormats = ['image/png', 'image/jpeg', 'image/webp']
const isImage = (f) => imageFormats.includes(f.type)
const imageFields = (refs) => ({
  images: refs.filter((r) => r.data).map((r) => r.data),
  keep_images: refs.filter((r) => r.image).map((r) => r.image),
})
// Older transcripts have no structured replies. Only infer a paper request
// from an explicit next step, and send the verb and count, never quoted text.
function legacyReplies(messages, project) {
  const last = messages.at(-1),
    prior = messages.at(-2)
  for (const part of last.text.replace(/\*\*/g, '').split(/[，。；！？\n]/)) {
    const paper = part
      .trim()
      .match(
        /^(?:下一步(?:建议)?|我?建议|请|可以)[:：]?\s*(?:优先|先)?(补充|补齐|添加|查找|下载)(?!的|了|过)(.{0,60}?)论文(?=$|[：、（\s])/,
      )
    if (!paper) continue
    const refs = new Set(paper[2].match(/\b[A-Za-z]+\d+\b/g)).size
    const count =
      paper[2].match(/[一二两三四五六七八九十\d]+\s*篇/)?.[0] ||
      (refs === 2 ? '两篇' : refs > 2 ? refs + '篇' : '')
    return [paper[1] + count + '论文']
  }
  if (project) return []
  const result = (m) =>
    /定理|命题|引理|猜想|不等式|反例|证得|结论|theorem|conjecture|counterexample/i.test(m.text) &&
    !/(?:无法|没有|未能|尚未)(?:确认|查到|找到|检索)|[？?]\s*$/.test(m.text)
  const recent = messages
    .slice(-5, -1)
    .some((m) => (m.role === 'user' ? /形式化|生成委托/.test(m.text) : result(m)))
  if (result(last) && !recent) return ['形式化这个结论', '分析证明路线']
  return prior?.files?.length ? ['提取主要定理', '推荐证明范围'] : []
}
async function withPhotos(existing, files) {
  if (existing.length + files.length > 4) throw new Error('最多添加 4 张图片')
  const photos = [...existing]
  for (const file of files) {
    if (!isImage(file) || file.size > 16 * 1024 * 1024)
      throw new Error('请选择 16 MiB 内的 PNG、JPEG 或 WebP 图片')
    const image = await createImageBitmap(file).catch(() => {
      throw new Error('无法读取图片')
    })
    try {
      const canvas = document.createElement('canvas')
      let scale = Math.min(1, 2560 / Math.max(image.width, image.height)),
        data
      // Normalize locally to an 8-bit PNG and keep EXIF / file paths out of chat.
      do {
        canvas.width = Math.max(1, Math.round(image.width * scale))
        canvas.height = Math.max(1, Math.round(image.height * scale))
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
        data = canvas.toDataURL('image/png').split(',')[1]
        if (!data) throw new Error('无法转换图片')
        scale *= 0.8
      } while (data.length > (4 * 1024 * 1024 * 4) / 3)
      photos.push({ data })
    } finally {
      image.close()
    }
  }
  return photos
}
const shortDate = (value) => (value ? time(value, true).slice(0, -3) : '')
const ripple = () =>
  `<svg class="pilotWave" viewBox="0 0 136 48" aria-hidden="true">${Array.from({ length: 12 }, (_, i) => {
    const x = 42 + i * 4
    return `<path fill="none" d="M2 41 C${x} 41 ${x - 10} ${4 + i * 0.6} ${x + 10} ${4 + i * 0.6} S${x + 18} 41 134 41" stroke="hsl(${216 + i * 2} 92% 60% / ${0.23 + i * 0.045})"/>`
  }).join('')}</svg>`

export function installPilot({
  $,
  set,
  ic,
  esc,
  post,
  toast,
  poll,
  studio,
  view,
  openSheet,
  closeSheet,
  select,
  projectName,
  projectStatus,
  navigate,
  settings,
  checkBudget,
}) {
  const api = (action, run = '', fields = {}) => post('/api/pilot', { action, run, ...fields })
  const btn = (op, label, icon = '', attrs = '', cls = 'subtle') =>
    `<button type="button" class="${cls}" data-pilot="${op}" ${attrs}>${icon ? ic(icon, 16) : ''}${op === 'suggest' || op === 'preview' ? mathText(label, esc, true) : esc(label)}</button>`
  const icon = (op, name, label, attrs = '') =>
    btn(op, '', name, `title="${esc(label)}" aria-label="${esc(label)}" ${attrs}`, 'icon')
  const toolbar = $('pilotToolbar')
  toolbar.innerHTML = [
    ['history', 'chatHistory', '历史对话'],
    ['start', 'chatNew', '新对话'],
    ['preferences', 'settings', 'Pilot 设置'],
    ['search', 'search', '搜索结论'],
  ]
    .map(
      ([op, glyph, label]) =>
        `<button type="button" data-pilot="${op}" title="${label}" aria-label="${label}">${ic(glyph, 18)}${op === 'search' ? '<span>' + label + '</span>' : ''}</button>`,
    )
    .join('')
  const historyButton = toolbar.querySelector('[data-pilot=history]')
  const historyPanel = document.createElement('div')
  historyPanel.id = 'pilotHistory'
  historyPanel.popover = 'auto'
  historyPanel.setAttribute('role', 'dialog')
  historyPanel.setAttribute('aria-label', '历史对话')
  document.body.append(historyPanel)
  historyButton.popoverTargetElement = historyPanel
  historyButton.setAttribute('aria-haspopup', 'dialog')
  const modal = document.createElement('dialog')
  modal.className = 'spaceModal'
  modal.id = 'pilotModal'
  modal.setAttribute('aria-labelledby', 'pilotTitle')
  document.body.append(modal)
  const runKey = () => view().run?.id || ''
  const active = () => (!view().run ? !!$('pilotHome') : view().dialog === 'owner' && !!$('pilotPanel'))
  let current = null,
    context = null,
    timer,
    busy = false,
    requests = 0,
    searchToken = 0,
    modalRev = 0
  const drafts = new Map(),
    threads = new Map(),
    older = new Map(),
    attached = new Map()
  // A blank composer is scoped to the page. File objects never leave the tab until sent.
  const draftKey = () => current?.thread.id || context || 'home'
  const saved = (key, value) => {
    try {
      const id = 'tenon.pilot.' + key
      if (value === undefined) return JSON.parse(sessionStorage.getItem(id))
      if (value === null) sessionStorage.removeItem(id)
      else sessionStorage.setItem(id, JSON.stringify(value))
    } catch {
      /* Session storage can be unavailable in private windows. */
    }
  }
  const draft = () => {
    const key = draftKey()
    if (!drafts.has(key)) {
      const text = saved('draft.' + key)
      const quotes = saved('quotes.' + key)
      drafts.set(key, {
        files: [],
        images: [],
        text: typeof text === 'string' ? text : '',
        claims: [],
        quotes: Array.isArray(quotes) ? quotes : [],
      })
    }
    return drafts.get(key)
  }
  function remember(run, key) {
    if (key == null) threads.delete(run)
    else threads.set(run, key)
    saved('thread.' + run, key)
  }
  const apiThread = (action, fields = {}) => api(action, context, { thread: current?.thread.id, ...fields })
  const archive = installArchive({ ic, esc, btn, apiThread, poll, sync, operation })
  const fail = (e) => {
    if (modal.open) modal.querySelector('.spaceError').textContent = e.message
    else if (active()) $('ownerError').textContent = e.message
    else toast(e.message)
  }
  function popup(title, html, foot = '') {
    ++modalRev
    modal.classList.toggle('searchModal', title === '搜索结论')
    modal.innerHTML = `<div class="spaceHead"><h2 id="pilotTitle">${esc(title)}</h2>${icon('dismiss', 'close', '关闭')}</div>
      <div class="spaceBody">${html}</div><p class="spaceError" role="alert"></p>${foot ? `<div class="spaceFoot">${foot}</div>` : ''}`
    if (!modal.open) modal.showModal()
  }
  function composition(home) {
    return `<div id="ownerList" role="log" aria-label="对话"><div id="ownerHistory"></div>
      <div id="pilotStream"></div><div id="ownerDecisions"></div></div>
      <div id="pilotSuggestions"></div>
      <div id="ownerError" role="alert"></div>
      <div class="ownerCompose"><div id="ownerComposeBox">
        <div id="ownerClips"></div>
        <div class="ownerTools"><input id="ownerFiles" type="file" accept="${[...formats, ...imageFormats].join(',')}" multiple hidden>
          ${icon('attach', 'attach', '添加文件', 'id="ownerAttach"')}
          <textarea id="ownerText" aria-label="发送给研究助手" rows="1" maxlength="20000" placeholder="${home ? '输入问题或拖入论文…' : '询问助手…'}"></textarea>
          ${btn('send', '', 'send', 'id="sendOwner" title="Enter 发送，Shift + Enter 换行" aria-label="发送"', '')}
        </div>
      </div><small id="ownerMode"></small></div>`
  }
  function home(fresh = false) {
    // Only an explicit transition from a project starts a blank home thread.
    // Polling, navigation through history and reloads retain their selection.
    if (fresh) {
      remember('', '')
      current = null
      direct = null
      busy = false
      ++requests
    }
    replyBadges()
    if (!$('pilotHome')) {
      $('references').before(toolbar)
      set(
        'stage',
        `<section id="pilotHome" class="pilotLanding">
        <div class="pilotGreeting">${ripple()}<h1>今天想研究什么？</h1></div>
        ${composition(true)}
        <div id="pilotRecent"></div>
      </section>`,
      )
      init()
    }
    refreshHome()
  }
  let due = 0,
    revision = 0
  async function refreshHome(force = false) {
    const box = $('pilotRecent')
    if (!box || !current || context || current.messages.length || document.hidden || !view().connected) return
    if (!force && Date.now() < due) return
    const rev = ++revision,
      projects = view()
        .index.filter((r) => !r.archived)
        .sort(
          (a, b) =>
            Number(live(b.state)) - Number(live(a.state)) || (b.updated || '').localeCompare(a.updated || ''),
        )
        .slice(0, 8)
        .map((r) => r.id)
    const visible = () =>
      rev === revision &&
      box.isConnected &&
      !context &&
      current &&
      !current.messages.length &&
      !document.hidden
    due = Date.now() + 30000
    try {
      const data = await api('homepage', '', { projects })
      if (!visible()) return
      drawHome(data)
      for (const update of data.pending) {
        if (!visible()) return
        const result = await api('homepage', '', { projects, update })
        if (!visible()) return
        if (result[update]) drawHome(Object.assign(data, result))
      }
    } catch {
      if (visible()) due = Date.now() + 15000
    }
  }
  function drawHome(data) {
    const items = { attention: [], ideas: [], research: [], activity: [] }
    for (const p of data.projects) {
      const r = view().index.find((r) => r.id === p.id && !r.archived)
      if (!r) continue
      const name = projectName(r)
      const turns =
        p.turns != null
          ? `${p.turns.toLocaleString()}${p.limit ? ' / ' + p.limit.toLocaleString() : ''} 次请求`
          : ''
      const counters = [
        p.ready && p.ready + ' 项待办',
        turns,
        p.tokens && p.tokens.toLocaleString() + ' Token',
      ].filter(Boolean)
      const details = [name, p.reason, ...counters].filter(Boolean).join(' · ')
      const row = (kind, glyph, title, sub, attrs, tail) => ({
        id: kind === 'ideas' ? 'ideas' : r.id,
        html: `<button data-feed="${kind}" ${attrs} title="${esc(details)}">
          ${ic(glyph, 16)}<span>${mathText(title, esc, true)}${sub ? '<small>' + esc(sub) + '</small>' : ''}</span>${tail}</button>`,
      })
      const status = projectStatus(r).html
      if (data.activity)
        items.activity.push(
          row('activity', 'goal', name, counters.join(' · '), `data-select="${esc(r.id)}"`, status),
        )
      if (data.attention && p.attention)
        items.attention.push(
          row(
            'attention',
            'alert',
            name,
            [p.blocked && p.blocked + ' 项受阻', p.reason].filter(Boolean).join(' · '),
            `data-pilot="attention" data-id="${esc(r.id)}" data-key="${esc(p.goal || '')}"`,
            status,
          ),
        )
      if (data.ideas?.id === r.id && data.ideas.text)
        items.ideas.push(
          row(
            'ideas',
            'chat',
            data.ideas.text,
            name,
            `data-pilot="idea" data-id="${esc(r.id)}" data-idea="${esc(data.ideas.text)}"`,
            '<time>Pilot · ' + esc(shortDate(data.ideas.stamp)) + '</time>',
          ),
        )
    }
    const paper = data.research
    if (paper) {
      const url = 'https://arxiv.org/abs/' + encodeURIComponent(paper.arxiv).replace('%2F', '/')
      items.research.push({
        id: 'paper',
        html: `<a data-feed="research" href="${url}" target="_blank" rel="noopener noreferrer" title="${esc(paper.text)}">
        ${ic('book', 16)}<span>${esc(paper.text)}<small>arXiv · ${esc(paper.published || paper.arxiv)}</small></span>${ic('external', 15)}</a>`,
      })
    }
    const rows = [],
      seen = new Set()
    const kinds = [data.priority, ...Object.keys(items).filter((k) => k !== data.priority)]
    for (const group of [kinds.map((k) => items[k][0]), ...kinds.map((k) => items[k].slice(1))]) {
      for (const item of group) {
        if (!item || seen.has(item.id)) continue
        rows.push(item.html)
        seen.add(item.id)
        if (rows.length === 3) break
      }
      if (rows.length === 3) break
    }
    set(
      'pilotRecent',
      rows.length
        ? `<div class="psHead"><b>研究动态</b>${btn('projects', '全部项目', 'next')}</div>${rows.join('')}`
        : '',
    )
  }
  function mount() {
    if (!$('pilotPanel')) {
      set(
        'sheetBody',
        `<div id="pilotPanel"><div class="pilotIntro">${ripple()}<strong>${mathText(projectName(view().run), esc, true)}</strong></div>${composition(false)}</div>`,
      )
      $('assistantTools').append(toolbar)
      init()
    } else updateSuggestions()
    taskHeading()
  }
  let chatResize
  function init() {
    clearTimeout(timer)
    direct = null
    const next = runKey()
    if (context !== next) {
      context = next
      current = null
      busy = false
    }
    const el = $('ownerText'),
      files = $('ownerFiles'),
      frame = $('ownerComposeBox')
    el.oninput = () => {
      const d = draft()
      d.text = el.value
      d.nonce = ''
      if (!d.edit) saved('draft.' + draftKey(), el.value || null)
      fit()
    }
    el.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault()
        if (!pending(current)) $('sendOwner').click()
      }
    }
    files.onchange = () => {
      addFiles([...files.files])
      files.value = ''
    }
    const list = $('ownerList')
    let atEnd = true,
      width = list.clientWidth
    list.onscroll = () => {
      atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 60
    }
    list.addEventListener('scroll', scheduleSeen, { passive: true })
    chatResize?.disconnect()
    chatResize = new ResizeObserver(() => {
      scheduleSeen()
      if (list.clientWidth === width) return
      width = list.clientWidth
      if (atEnd) list.scrollTop = list.scrollHeight
    })
    chatResize.observe(list)
    list.addEventListener('click', (e) => {
      if (!e.target.closest('button,a,summary') && matchMedia('(hover:none)').matches)
        e.target.closest('article')?.focus({ preventScroll: true })
    })
    $('ownerClips').onclick = (e) => {
      const button = e.target.closest('button[data-source-file]')
      if (button) processFiles([], Number(button.dataset.sourceFile))
    }
    el.onpaste = (e) => {
      if (e.clipboardData?.files.length) {
        e.preventDefault()
        addFiles([...e.clipboardData.files])
      }
    }
    frame.ondragover = (e) => {
      if (!e.dataTransfer.types.includes('Files')) return
      e.preventDefault()
      frame.classList.add('dropping')
    }
    frame.ondragleave = () => frame.classList.remove('dropping')
    frame.ondrop = (e) => {
      e.preventDefault()
      frame.classList.remove('dropping')
      addFiles([...e.dataTransfer.files])
    }
    if (current) render(current, true)
    else {
      el.disabled = true
      fit()
      updateSuggestions()
    }
    const last = saved('thread.' + next)
    if (!threads.has(next) && typeof last === 'string') threads.set(next, last)
    load().catch((e) => {
      if (!active() || context !== next) return
      // A thread may have been bound to a project in a different tab.
      if (e.message.includes('对话与当前项目不匹配')) remember(next, null)
      else fail(e)
      scheduleRead(1000)
    })
  }
  // Fetch full images only for visible thumbnails and only via their own message.
  const observeImages = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting || !target.isConnected) continue
        observeImages.unobserve(target)
        const { image, at } = target.dataset
        apiThread('image', { at: Number(at), image })
          .then(({ url }) => {
            if (target.isConnected) target.src = url
          })
          .catch(() => {
            target.alt = '图片不可用'
            target.parentElement.disabled = true
          })
      }
    },
    { rootMargin: '120px' },
  )
  function hydrateImages() {
    observeImages.disconnect()
    for (const el of document.querySelectorAll('img[data-image]:not([src])')) observeImages.observe(el)
  }
  function photo(ref, id) {
    const source = ref.data
      ? `src="data:image/png;base64,${ref.data}"`
      : `data-at="${id}" data-image="${esc(ref.image)}"`
    return `<button type="button" data-pilot="enlarge" class="pilotImage" aria-label="预览图片"><img ${source} alt="图片"></button>`
  }
  function pictureStrip(refs, id) {
    return refs?.length ? `<div class="pictureStrip">${refs.map((ref) => photo(ref, id)).join('')}</div>` : ''
  }
  function previewImage(img) {
    if (!img.src) return
    const box = document.createElement('dialog')
    box.className = 'pictureZoom'
    box.setAttribute('aria-label', '图片预览')
    box.innerHTML = `<button aria-label="关闭">${ic('close', 20)}</button>`
    box.append(img.cloneNode())
    box.onclick = () => box.close()
    box.onclose = () => box.remove()
    document.body.append(box)
    box.showModal()
  }
  function addFiles(files) {
    const message = fileError([...draft().files, ...files.filter((f) => !isImage(f))])
    if (message) return fail(new Error(message))
    return processFiles(files)
  }
  async function processFiles(incoming, index) {
    const d = draft()
    if (d.reading || busy) return
    $('ownerError').textContent = ''
    if (index != null || incoming.some(isPDF) || incoming.some(isImage)) {
      d.reading = index != null ? '读取 TeX…' : incoming.some(isPDF) ? '提取 PDF 文本…' : '处理图片…'
      clips()
      fit()
    }
    try {
      const all = [...d.files],
        images = await withPhotos(d.images, incoming.filter(isImage))
      if (index != null) all[index] = await switchSource(all[index])
      for (const file of incoming) if (!isImage(file)) all.push(isPDF(file) ? await parsePDF(file) : file)
      const message = fileError(all)
      if (message) throw new Error(message)
      d.files = all
      d.images = images
      d.nonce = ''
    } catch (e) {
      if (active() && d === draft()) fail(e)
    } finally {
      d.reading = ''
      if (active() && d === draft()) {
        clips()
        fit()
      }
    }
  }
  function saveQuotes() {
    const d = draft()
    if (!d.edit) saved('quotes.' + draftKey(), d.quotes.length ? d.quotes : null)
  }
  function addQuote(item) {
    const d = draft()
    if (
      d.quotes.some(
        (q) => q.at === item.at && q.kind === item.kind && q.target === item.target && q.quote === item.quote,
      )
    )
      return toast('已引用此段')
    if (d.quotes.length >= 8 || [...d.quotes, item].reduce((n, q) => n + [...q.quote].length, 0) > 12000)
      return toast('最多引用 8 段，共 12,000 字')
    d.quotes.push(item)
    d.nonce = ''
    saveQuotes()
    requestAnimationFrame(() => {
      if (!active() || draft() !== d) return
      $('ownerClips').scrollTop = $('ownerClips').scrollHeight
      $('ownerText').focus({ preventScroll: true })
    })
  }
  enableQuoting({
    ic,
    toast,
    messages: () => current?.messages,
    attach: (item) => {
      if (active() && current && context === runKey()) {
        addQuote(item)
        clips()
        fit()
      } else if (runKey()) {
        attached.set(runKey(), item)
        openSheet('owner', '', { link: true })
      }
    },
  })
  const quoteLabel = (q) =>
    q.kind === 'message'
      ? { user: '我的消息', pilot: 'Pilot', owner: 'Owner' }[q.role]
      : {
          paper: '参考资料 · 第 ' + q.target?.split(':').at(-1) + ' 行',
          lean: 'Lean 代码',
          claim: '命题陈述',
        }[q.kind]
  function quoteChip(q, i, id) {
    const label = quoteLabel(q),
      title = q.quote
        .replace(/^```[^\n]*\n|\n```$/gu, '')
        .replace(/\s+/gu, ' ')
        .trim()
        .slice(0, 160)
    const preview =
      q.kind === 'lean' ? esc(title) : mathText(title.replace(/^\*\*(.+)\*\*$/u, '$1'), esc, true)
    return `<button type="button" class="quoteChip" data-pilot="previewQuote" data-index="${i}" ${id ? 'data-at="' + id + '"' : ''}
      aria-label="查看引用 · ${esc(label)}">${ic('quote', 15)}<small>${esc(label)}</small><b>${preview}</b></button>`
  }
  function previewQuote(q) {
    const key = current.thread.id
    const html = q.kind === 'lean' ? `<pre><code>${esc(q.quote)}</code></pre>` : studio.renderNote(q.quote)
    popup(
      quoteLabel(q),
      `<div class="chatBody quotePreview">${html}</div>`,
      btn('dismiss', '关闭') +
        (q.at || q.target ? '<button type="button" class="primary" id="quoteBack">定位原文</button>' : ''),
    )
    if ($('quoteBack'))
      $('quoteBack').onclick = async () => {
        modal.close()
        if (current?.thread.id !== key) return
        if (q.kind === 'paper') return openSheet('references', q.target, { link: true })
        if (q.kind !== 'message')
          return navigate(q.kind === 'lean' && !view().f?.nodes.has(q.target) ? 'block' : 'node', q.target)
        try {
          while (current.more && current.messages[0]?.id > q.at) {
            const before = current.messages[0].id
            await olderPage()
            if (!active() || current?.thread.id !== key) return
            if (current.messages[0]?.id === before) break
          }
          const line = $('ownerHistory').querySelector(`[data-message="${q.at}"]`)
          if (!line) return toast('未找到原消息')
          line.scrollIntoView({ block: 'center' })
          line.focus({ preventScroll: true })
          if (!matchMedia('(prefers-reduced-motion:reduce)').matches)
            line.animate([{ backgroundColor: '#edf2ff' }, { backgroundColor: 'transparent' }], 900)
        } catch (e) {
          fail(e)
        }
      }
  }
  function clips() {
    const a = draft()
    const clip = (type, label, i) =>
      `<span>${ic(type === 'claims' ? 'target' : 'file', 14)}<b>${esc(label)}</b>${icon('remove', 'close', '移除 ' + label, `data-clip="${type}" data-index="${i}"`)}</span>`
    set(
      'ownerClips',
      (a.edit ? `<span>${ic('pencil', 14)}正在编辑${icon('cancelEdit', 'close', '取消编辑')}</span>` : '') +
        a.quotes
          .map(
            (q, i) =>
              `<span class="quoteClip">${quoteChip(q, i)}${icon('remove', 'close', '移除引用', `data-clip="quotes" data-index="${i}"`)}</span>`,
          )
          .join('') +
        a.images
          .map(
            (ref, i) =>
              `<span class="photoClip">${photo(ref, a.edit)}${icon('remove', 'close', '移除图片', `data-clip="images" data-index="${i}"`)}</span>`,
          )
          .join('') +
        (a.kept || []).map((f, i) => clip('kept', f, i)).join('') +
        a.claims.map((k, i) => clip('claims', view().entities?.claim(k).id || k, i)).join('') +
        a.files
          .map((f, i) =>
            !f.pages
              ? clip('files', f.name, i)
              : `<span>${ic('file', 14)}
        <button type="button" class="pdfRead" data-pilot="readPDF" data-index="${i}" title="预览解析文本"><b>${esc(f.pdf ? f.name : f.original)}</b>${f.pdf ? '' : `<small>${f.pages} 页</small>`}</button>
        ${sourceChoice(f, i, esc)}${icon('remove', 'close', '移除 ' + f.name, `data-clip="files" data-index="${i}"`)}</span>`,
          )
          .join('') +
        (a.reading ? `<span role="status"><i class="spinner"></i>${a.reading}</span>` : ''),
    )
    hydrateImages()
  }
  function fit() {
    const el = $('ownerText')
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(120, el.scrollHeight) + 'px'
    const preparing = current?.status === 'preparing',
      waiting = pending(current) && !preparing,
      b = $('sendOwner')
    b.disabled =
      preparing ||
      !!draft().reading ||
      running(current?.preset) ||
      busy ||
      !current ||
      !view().connected ||
      (!waiting &&
        !el.value.trim() &&
        !draft().files.length &&
        !draft().kept?.length &&
        !draft().images.length &&
        !draft().claims.length &&
        !draft().quotes.length)
    b.setAttribute('aria-label', waiting && !running(current?.preset) ? '停止回复' : '发送')
    b.title = running(current?.preset)
      ? '整理完成后可发送'
      : waiting
        ? '停止回复'
        : 'Enter 发送，Shift + Enter 换行'
    set('sendOwner', ic(waiting && !running(current?.preset) ? 'stop' : 'send', 18))
  }
  function updateSuggestions() {
    const { f } = view()
    if (!$('pilotSuggestions')) return
    const messages = current?.messages || [],
      last = messages.at(-1),
      fresh = !last
    if (context && $('pilotPanel'))
      $('pilotPanel').classList.toggle(
        'pilotFresh',
        fresh && !view().run?.decisions?.some((d) => d.state === 'pending'),
      )
    const replies = (labels) =>
      [...new Set(labels)]
        .slice(0, 3)
        .map((label) => btn('suggest', label, '', `data-answer="${esc(label)}"`))
        .join('')
    const project = () =>
      f?.final
        ? replies(['总结证明']) + btn('organize', '整理为预设')
        : replies(f?.state === 'blocked' ? ['分析受阻原因', '受影响的命题'] : ['当前进展', '未证明依赖'])
    set(
      'pilotSuggestions',
      !fresh
        ? ''
        : context
          ? project()
          : btn('attach', '分析论文', 'file') +
            btn('findPaper', '查找论文', 'search') +
            btn('create', '新建项目', 'plus'),
    )
    if (!$('pilotReplies')) return
    let html = ''
    const card = last?.card
    if (!pending(current) && last?.role !== 'user' && card?.type !== 'choice') {
      if (current?.preset) {
        html =
          btn('suggest', current.preset.stage === 'failed' ? '分析失败原因' : '说明选取依据') +
          btn('adjust', '提出修改', 'pencil')
      } else if (card?.type === 'action') {
        if (card.action === 'create' && card.run !== context) html = project()
      } else {
        const prior = messages.at(-2)
        const key = (s) => s.trim().replace(/[。？！?!]+$/, '')
        const labels = [last.suggestions, card?.suggestions].find((a) => Array.isArray(a) && a.length)
        const fallback =
          !card ||
          card.type === 'web' ||
          card.type === 'reply' ||
          (card.type === 'research' && !card.papers?.length)
        const options = labels || (fallback ? legacyReplies(messages, context) : [])
        html = replies(
          options
            .filter(
              (s) =>
                typeof s === 'string' && s.trim() && (prior?.role !== 'user' || key(s) !== key(prior.text)),
            )
            .map((s) => s.trim()),
        )
      }
    }
    set('pilotReplies', html)
  }

  // A preparation stays in its own thread. Closing the pane only changes which
  // task is visible. The server owns the progress, draft, and publication.
  const taskStages = {
    source: '读取交付记录',
    queue: '等待模型名额',
    quota: '检查订阅额度',
    curate: '筛选与分组',
    closure: '补齐依赖',
    merge: '检查合并冲突',
    environment: '加载 Lean 环境',
    build: '构建 Lean 模块',
    audit: '试导入与公理检查',
    check: '比对声明和源码',
    ready: '待保存',
    published: '已保存',
    failed: '整理受阻',
    expired: '预览已过期',
  }
  const done = (t) => ['ready', 'published', 'failed', 'expired'].includes(t?.stage)
  const running = (t) => !!t && !done(t)
  const elapsed = (start, end) => {
    const sec = Math.max(0, Math.floor(((end ? Date.parse(end) : Date.now()) - Date.parse(start)) / 1000))
    return (
      (sec >= 3600 ? Math.floor(sec / 3600) + ':' : '') +
      [Math.floor(sec / 60) % 60, sec % 60].map((n) => String(n).padStart(2, '0')).join(':')
    )
  }
  function taskHeading() {
    if (!context || !active()) return
    const isTask = !!current?.preset
    set('heading', isTask ? ic('library', 19) + '预设整理' : ic('chat', 19) + 'Pilot')
    const minimize = running(current?.preset)
    $('close').innerHTML = ic(minimize ? 'minus' : 'close')
    $('close').title = minimize ? '最小化，后台继续整理' : '关闭侧栏'
    $('close').setAttribute('aria-label', $('close').title)
    $('ownerText').placeholder = isTask
      ? minimize
        ? '整理完成后可继续讨论…'
        : '提问或说明修改要求…'
      : '询问助手…'
  }
  function steps(t) {
    const direct = t.request.mode === 'direct' && t.request.name && !t.request.id
    const groups = [
      ['交付记录', ['source']],
      ...(direct ? [] : [['Curator 整理', ['queue', 'quota', 'curate']]]),
      ['依赖与合并', ['closure', 'merge']],
      ['Lean 核验', ['environment', 'build', 'audit', 'check']],
    ]
    const index = groups.findIndex(([, states]) => states.includes(t.stage))
    const rows = groups
      .map(([label], i) => {
        const state = i < index ? 'passed' : i === index ? 'active' : 'later'
        return `<li class="${state}"><i>${i < index ? ic('tick', 13) : ''}</i>${label}</li>`
      })
      .join('')
    const phase =
      t.stage === 'build' && t.modules ? `正在构建 ${t.modules} 个 Lean 模块` : taskStages[t.stage]
    return `<div class="curatorProgress" role="status">
      <div class="ctTitle">${ic('library', 18)}<b>${esc(t.name || t.request.name || (direct ? '本地核验' : 'Curator'))}</b><time data-elapsed="${esc(t.started)}"></time></div>
      <ol aria-label="整理进度">${rows}</ol>
      <div class="ctPhase"><i class="spinner"></i>${esc(phase)}</div>
      ${btn('minimize', '最小化，后台继续', 'minus')}</div>`
  }
  function taskCard(m) {
    const c = m.card,
      t = current.preset,
      attrs = `data-at="${m.id}"`
    if (c.type === 'saved')
      return `<div class="ctSaved">${ic('tick', 16)}已保存
      ${btn('viewPreset', c.name + ' · v' + c.version, 'external', attrs)}</div>`
    if (t?.key !== c.key && c.summary)
      return operation(
        'ctPast',
        mathText(c.name, esc, true),
        `<div class="chatBody">${mathText(c.summary)}</div>`,
        { receipt: '历史预览', state: 'past' },
      )
    if (t?.key !== c.key) return `<small class="ctPast">${esc(c.name)} ${esc(m.text)}</small>`
    const r = t.result,
      failed = t.stage === 'failed' || t.stage === 'expired'
    const saved = t.stage === 'published'
    const stats = r
      ? [
          ['已选', r.selected.length],
          ['依赖', r.dependencies],
          ['内部声明', r.internal],
          ['同模块附带', r.extra],
          ['新增', r.version > 1 && r.added],
          ['复用', r.reused],
        ]
          .filter(([, v]) => v)
          .map(([k, v]) => k + ' ' + v)
          .join(' · ')
      : ''
    const title = r ? mathText(r.name, esc, true) + ' · v' + r.version : esc(c.name || '整理预设')
    return operation(
      'ctResult' + (failed ? ' ctFailed' : ''),
      title,
      `
      <div class="ctTitle">${failed ? taskStages[t.stage] : 'Lean 核验通过'}<time>${elapsed(t.started, t.finished)}</time></div>
      ${r?.summary ? `<div class="chatBody">${mathText(r.summary)}</div>` : ''}
      ${stats ? `<small>${esc(stats)}</small>` : ''}
      ${t.error ? `<p>${esc(taskStages[t.steps.at(-1).stage])} · ${esc(t.error)}</p>` : ''}
      ${
        !failed && r.focus?.length
          ? `<div class="ctPicks">${r.focus
              .map((f, i) =>
                btn('preview', f.label, 'lean', attrs + ` data-file-index="${i}" title="${esc(f.label)}"`),
              )
              .join('')}</div>`
          : ''
      }
      ${failed ? '' : `<div class="ctFiles">${btn('preview', '预览文件', 'file', attrs)}${saved ? '' : `<small>${time(r.expires * 1000).slice(0, 5)} 前有效</small>`}</div>`}
      ${
        saved
          ? ''
          : `<div class="ctActions">${btn('configure', failed ? '重新整理' : '调整范围', '', attrs)}
      ${failed ? '' : btn('publish', '保存预设', '', attrs, 'primary')}</div>`
      }`,
      {
        glyph: failed ? 'alert' : 'shield',
        receipt: saved ? '预设已保存' : '',
        state: failed ? 'failed' : '',
      },
    )
  }
  function tick() {
    document.querySelectorAll('[data-elapsed]').forEach((t) => {
      t.textContent = elapsed(t.dataset.elapsed)
    })
  }
  const notices = document.createElement('div')
  notices.id = 'presetNotices'
  notices.setAttribute('aria-live', 'polite')
  document.body.append(notices)
  let watchTimer,
    watchVersion = 0
  const viewing = (t) =>
    active() && context === t.run && current?.thread.id === t.thread && !$('sheet').hidden
  const acknowledged = new Set()
  // This is only a cache for the current project. Completed message IDs and
  // acknowledgements live in the transcript, including across panel restarts.
  let badgeRun = null,
    replies = [],
    seenTimer
  const transcriptOpen = () => active() && context === runKey() && (!context || !$('sheet').hidden)
  const changes = globalThis.BroadcastChannel ? new BroadcastChannel('tenon.pilot.replies') : null
  if (changes) changes.onmessage = () => watch()
  function repliesChanged() {
    changes?.postMessage('refresh')
    watch()
  }
  function replyBadges() {
    if (badgeRun !== runKey()) {
      badgeRun = runKey()
      replies = []
      watch()
    }
    function badge(button, count, working) {
      if (!button) return
      button.toggleAttribute('data-new', !!count)
      button.toggleAttribute('data-replying', !!working && !count)
      const status = [count && count + ' 条未读', working && '正在回复'].filter(Boolean).join(' · ')
      const name = button.getAttribute('aria-label') || button.querySelector('span')?.textContent
      button.title = status ? name + ' · ' + status : name
      if (status) button.setAttribute('aria-description', status)
      else button.removeAttribute('aria-description')
    }
    const count = replies.reduce((n, r) => n + r.unread, 0),
      working = replies.some((r) => r.pending)
    if (context && transcriptOpen())
      for (const item of document.querySelectorAll('.pilotEdit[data-brief]')) {
        const status = briefStatus(item.dataset.brief)
        if (status.phase === item.dataset.phase) continue
        item.dataset.phase = status.phase
        item.querySelector('summary svg:first-child').outerHTML = ic(status.glyph, 16)
        item.querySelector('.opReceipt button').textContent = status.label
        item.querySelector('.briefDetail').textContent = status.detail
      }
    badge($('ownerChat'), count, working)
    badge(historyButton, count, working)
    for (const b of historyPanel.querySelectorAll('.pilotThread')) {
      const item = replies.find((r) => r.thread === b.dataset.thread)
      badge(b, item?.unread, item?.pending)
    }
  }
  // Only acknowledge replies actually visible for a moment. Hidden panels,
  // background tabs, open dialogs and reading earlier messages never suffice.
  function scheduleSeen() {
    clearTimeout(seenTimer)
    if (!active() || !current?.messages.some((m) => m.unread)) return
    seenTimer = setTimeout(async () => {
      // A side-by-side library or project sheet leaves the Home chat visible.
      if (
        !transcriptOpen() ||
        document.hidden ||
        !document.hasFocus() ||
        document.querySelector('dialog[open],:popover-open')
      )
        return
      const list = $('ownerList'),
        thread = current?.thread.id
      if (!list || !thread) return
      const box = list.getBoundingClientRect()
      const visible = current.messages.filter((m) => {
        if (!m.unread) return false
        const rect = list.querySelector('[data-message="' + m.id + '"]')?.getBoundingClientRect()
        return (
          rect &&
          rect.height > 0 &&
          Math.min(box.right, rect.right, innerWidth) > Math.max(box.left, rect.left, 0) &&
          Math.min(box.bottom, rect.bottom, innerHeight) - Math.max(box.top, rect.top, 0) >=
            Math.min(24, rect.height)
        )
      })
      if (!visible.length) return
      try {
        await api('seen', context, { thread, messages: visible.map((m) => m.id) })
        for (const m of visible) delete m.unread
        repliesChanged()
      } catch {
        if (active() && current?.thread.id === thread) seenTimer = setTimeout(scheduleSeen, 2500)
      }
    }, 320)
  }
  window.addEventListener('focus', scheduleSeen)
  document.addEventListener('close', scheduleSeen, true)
  document.addEventListener(
    'toggle',
    (e) => {
      if (e.newState === 'closed') scheduleSeen()
    },
    true,
  )
  // The splitter can fold the sheet without closing the conversation.
  new MutationObserver(() => {
    scheduleSeen()
    if (!context || !active()) return
    if ($('sheet').hidden) {
      clearTimeout(timer)
      watch()
    } else if (pending(current)) scheduleRead(200)
  }).observe($('sheet'), { attributeFilter: ['hidden'] })
  async function acknowledge(t) {
    if (acknowledged.has(t.key)) return
    acknowledged.add(t.key)
    try {
      await api('seen', t.run, { thread: t.thread, key: t.key })
    } catch (e) {
      acknowledged.delete(t.key)
      throw e
    }
  }
  function watch(delay = 0) {
    clearTimeout(watchTimer)
    const version = ++watchVersion
    if (document.hidden) return
    watchTimer = setTimeout(async () => {
      try {
        const run = runKey()
        const { tasks, replies: items = [] } = await api('preset_tasks', run, { replies: true })
        if (version !== watchVersion || !tasks || run !== runKey()) return
        replies = items
        replyBadges()
        const here = transcriptOpen() && current?.thread.id
        const latest = here && items.find((r) => r.thread === here)?.latest
        if (latest > current?.messages.at(-1)?.id && !pending(current) && !busy) scheduleRead(0)
        const visible = tasks.filter((t) => !viewing(t) && !acknowledged.has(t.key))
        set(
          'presetNotices',
          visible
            .map((t) => {
              const finished = done(t),
                ready = t.stage === 'ready'
              const attrs = `data-run="${esc(t.run)}" data-thread="${esc(t.thread)}" data-key="${esc(t.key)}"`
              return `<div class="ctNotice${finished ? ' arrived' : ''}">
            <button data-pilot="returnTask" ${attrs}>
            ${finished ? ic(ready ? 'shield' : 'alert', 19) : '<i class="spinner"></i>'}
            <span><b>${ready ? '预设核验通过' : esc(taskStages[t.stage])}</b>
            <small>${esc(t.name || '预设整理')}${finished ? '' : ` · <time data-elapsed="${esc(t.started)}"></time>`}</small></span>
            ${finished ? '查看' : '返回'}${ic('next', 14)}</button>
            ${finished ? icon('hideTask', 'close', '关闭提醒', attrs) : ''}</div>`
            })
            .join(''),
        )
        tick()
        if (visible.some(running) || items.some((r) => r.pending && !(here === r.thread && pending(current))))
          watch(1100)
      } catch {
        watch(5000)
      }
    }, delay)
  }
  async function openTask(run, id, data) {
    threads.set(run, id)
    if (runKey() !== run || view().through != null) await select(run, 'owner')
    if (runKey() !== run) throw new Error('项目已不可用')
    if (!active() || $('sheet').hidden) openSheet('owner')
    if (data) {
      ++requests
      render(data, true)
    } else await load('read', { thread: id })
    watch()
  }
  async function organize(request, thread = '', at = null) {
    if (runKey() !== request.run || view().through != null) throw new Error('请先返回原项目')
    const data = await api('organize', request.run, {
      thread,
      ...(at ? { at } : { request }),
      request_id: crypto.randomUUID(),
    })
    if (runKey() === request.run) await openTask(request.run, data.thread.id, data)
    else watch()
  }
  watch(250)

  function hits(card, dialog = false) {
    const { entities, f, index: projects } = view(),
      hl = marker(card.query, esc),
      tokens = words(card.query)
    const items = card.results
      .map((i, index) => {
        const claim =
          i.kind === 'claim' && i.run === runKey() && f?.nodes.has(i.key) ? entities.claim(i.key) : null
        const project = i.kind === 'project' && projects.find((p) => p.id === i.run)
        const name = claim
          ? claim.id + ' ' + (claim.fullLabel || claim.label || i.label)
          : project
            ? i.label.replace(/^用户委托范围\s*·\s*/, '')
            : i.label
        const title = mathText(name, hl, true)
        if (i.kind === 'mathlib')
          return `<details><summary>${ic('book', 15)}${title}${ic('down', 14)}</summary><pre>${hl(i.statement)}</pre></details>`
        const extra = [i.decl, i.label, i.key, i.statement].find(
          (s) => s && s !== name && tokens.some((t) => matches([t], s) && !matches([t], name)),
        )
        const text = extra || (!project && i.statement)
        const info = project
          ? [
              shortDate(project.created || project.updated),
              runModes[project.mode]?.label,
              projectStatus(project).label,
            ]
              .filter(Boolean)
              .join(' · ')
          : ''
        return `<button data-pilot="hit" data-row="${index}" data-kind="${esc(i.kind)}" data-key="${esc(i.key)}" data-run="${esc(i.run)}"
        data-version="${esc(i.version)}" data-decl="${esc(i.decl)}" title="${esc(i.statement)}">
        ${ic({ project: 'goal', claim: 'target', block: 'lean', preset: 'library' }[i.kind] || 'book', 16)}
        <span><b>${title}</b>${info ? `<small>${esc(info)}</small>` : ''}${text && text !== name ? `<small>${mathText(excerpt(text, tokens), hl, true)}</small>` : ''}</span>${ic('next', 14)}</button>`
      })
      .join('')
    if (dialog) return items || emptySearch('无匹配结果')
    return `<div class="pilotHits"><div class="hitHead">${ic('search', 15)}${esc(modes[card.scope])} · ${mathText(card.query, esc, true)}<b>${card.total} 项</b></div>
      <div>${items || '<p>无匹配结果</p>'}</div></div>`
  }
  const emptySearch = (label) =>
    `<div class="queryEmpty" role="status">${ic('search', 22)}${esc(label)}</div>`
  function webURL(item) {
    try {
      const url = new URL(item.url)
      if (url.protocol === 'https:' && !url.username && !url.password) return url
    } catch {}
  }
  function webBody(m) {
    const sources = m.card.sources || m.card.results,
      html = document.createElement('template')
    html.innerHTML = studio.renderNote(m.text)
    const walker = document.createTreeWalker(html.content, NodeFilter.SHOW_TEXT),
      nodes = []
    while (walker.nextNode()) nodes.push(walker.currentNode)
    for (const node of nodes) {
      if (!node.parentElement || node.parentElement.closest('a,pre,code,.katex,button')) continue
      const parts = node.textContent.split(/(\[\d{1,3}\])/g)
      if (parts.length === 1) continue
      node.replaceWith(
        ...parts.map((s, i) => {
          if (i % 2 === 0) return s
          const item = sources[Number(s.slice(1, -1)) - 1],
            url = webURL(item)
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
  function webSources({ results }) {
    const refs = results
      .map((item, i) => {
        const url = webURL(item)
        if (!url) return ''
        return `<a href="${esc(url.href)}" target="_blank" rel="noopener noreferrer">
        <small>${i + 1}</small><span>${esc(item.title || url.hostname)}<small>${esc(url.hostname)}</small></span>${ic('external', 15)}</a>`
      })
      .filter(Boolean)
    return refs.length
      ? `<details class="webSources"><summary>${ic('link', 15)}来源 · ${refs.length}${ic('down', 14)}</summary>${refs.join('')}</details>`
      : ''
  }
  function resources(card, last) {
    if (!card) return ''
    const papers = (card.papers || [])
      .map((p) => {
        const url = webURL(p)
        const files = p.files
          .map((f) => {
            const attr = `data-key="${esc(f.key)}" data-name="${esc(f.name)}"`,
              format = f.format === 'pdf' ? 'PDF' : 'TeX'
            return `<span>${btn('paperRead', format, 'eye', attr + ' title="预览' + format + '"')}${icon('paperDownload', 'download', '下载' + format + '原件', attr)}</span>`
          })
          .join('')
        return `<section class="researchPaper"><div>${ic('book', 18)}<div>
        ${url ? `<a href="${esc(url.href)}" target="_blank" rel="noopener noreferrer">${mathText(p.title, esc, true)} ${ic('external', 14)}</a>` : esc(p.title)}
        <small>${esc([p.authors?.slice(0, 3).join(', '), p.arxiv && 'arXiv ' + p.arxiv].filter(Boolean).join(' · '))}</small></div></div>
        <div class="paperActions">${files}${view().references ? btn('attachPaper', context ? '加入参考资料' : '加入文献库', 'book', `data-name="${esc(p.files[0].name)}"`) : ''}${!last || card.action || card.type === 'choice' ? '' : btn('suggest', '形式化主要结论', 'target', `data-answer="请形式化这篇论文（${esc(p.arxiv || p.title)}）的主要结论，使用已下载的附件"`)}</div></section>`
      })
      .join('')
    const refs = card.sources?.some((s) => !card.papers?.some((p) => p.url === s.url))
      ? webSources({ results: card.sources })
      : ''
    return papers + refs
  }
  // Keep the result and any safe follow-up outside the collapsible content.
  function operation(
    cls,
    title,
    body,
    { glyph = 'settings', receipt = '', extra = '', attrs = '', state = '' } = {},
  ) {
    return `<details class="pilotProposal pilotFold ${cls}" data-phase="${state || (receipt ? 'done' : 'ready')}" ${receipt ? '' : 'open'} ${attrs}>
      <summary>${ic(state === 'past' ? 'history' : receipt && !state ? 'tick' : glyph, 16)}<strong>${title}</strong>${receipt ? `<span class="opReceipt" role="status"><button type="button" disabled>${esc(receipt)}</button></span>` : ''}
        ${extra}${ic('down', 15)}</summary>${body}</details>`
  }
  function commissionCard(card, id) {
    const p = card.params
    if (card.superseded) return ''
    if (current?.status === 'preparing' && !card.applied) return ''
    const attr = `data-at="${id}"`,
      env =
        card.presetName ||
        p.environment?.split('/').pop() ||
        (p.reuse ? '已核验工程' : p.system_env === 'basic' ? '基础 Lean' : 'Mathlib')
    const values = [],
      diff = []
    function item(name, value, nonDefault, short) {
      values.push(`<dt>${esc(name)}</dt><dd>${esc(value)}</dd>`)
      if (nonDefault) diff.push(`<span>${esc(short || name + ' ' + value)}</span>`)
    }
    const mode = runModes[p.mode]?.label,
      policy = { auto: '自动', solo: '单智能体直证', grouped: '分组', hierarchical: '分层协作' }[p.strategy]
    item('运行模式', mode, p.mode !== 'economy', mode + '模式')
    item('证明策略', policy, p.strategy !== 'auto', policy)
    item('模型并发', p.max_agents, p.max_agents !== 4)
    if (p.lean_slots != null) item('Lean 并发', p.lean_slots || '自动', !!p.lean_slots)
    item('保存位置', p.location || 'Tenon 默认目录', p.location, '自定义目录')
    if (p.environment) item('Lean 工程', p.environment)
    for (const [k, name] of Object.entries(limits)) {
      const value = p.budget[k],
        val = value != null ? budgetValue(k, value) : '未设置'
      if (k === 'max_api_cents' && value == null && card.priorBudget?.[k] == null) continue
      const label = k === 'min_remaining_percent' ? '订阅保留' : name
      const prior = card.priorBudget?.[k]
      const changed = prior != null && prior !== value
      item(
        label,
        val,
        changed || (k === 'max_turns' ? value !== 60 : value != null),
        changed ? label + ' ' + budgetValue(k, prior) + ' → ' + val : '',
      )
    }
    const roles = Object.entries(p.models)
    if (!roles.length) item('角色模型', '默认')
    else
      for (const [role, model] of roles)
        item(role[0].toUpperCase() + role.slice(1), model?.replace(/^api:[^:]+:/, 'API · '))
    if (roles.length) diff.push(`<span>${roles.length} 项模型调整</span>`)
    item('Doctor 评估', p.evaluate_on_completion ? '开启' : '关闭', p.evaluate_on_completion, '完成后评估')
    const e = card.estimate || {},
      range = (k, scale = 1) => e[k].map((n) => Math.ceil(n / scale).toLocaleString()).join('–')
    const estimate =
      e.count >= 3
        ? `<dt>历史请求</dt><dd>${range('requests')} 次</dd>
      <dt>Token</dt><dd>${range('tokens')}</dd><dt>活跃时长</dt><dd>${range('seconds', 60)} 分钟</dd>
      <dt>建议请求上限</dt><dd>${e.suggested.toLocaleString()} 次</dd>
      <dt>估算依据</dt><dd>${e.count} 个相近项目 · ${e.confidence}可信度</dd>`
        : '<dt>用量预估</dt><dd>参考不足</dd>'
    const lines = p.files
      .map((f) => btn('paperRead', f.name, 'file', `data-key="${esc(f.key)}" title="预览 ${esc(f.name)}"`))
      .join('')
    const extra = card.applied
      ? btn('draftVisit', '打开项目', 'external', `data-id="${esc(card.project)}"`)
      : card.revision > 1
        ? icon('draftUndo', 'history', '恢复上一版', attr)
        : ''
    return operation(
      'commissionCard',
      mathText(p.title || '新项目', esc, true),
      `
      <section class="commissionText" tabindex="0">${mathText(p.problem)}</section>
      <section class="commissionFiles">${lines}<span>${ic('layers', 15)}${esc(env)}${card.toolchain ? ' · Lean ' + esc(card.toolchain) : ''}</span></section>
      ${diff.length ? `<section class="commissionDiff">${diff.join('')}</section>` : ''}
      <details><summary>全部配置${ic('down', 14)}${e.count >= 3 ? `<small>预计 ${range('seconds', 60)} 分钟</small>` : ''}</summary>
        <dl>${values.join('')}</dl><dl>${estimate}</dl></details>
      ${!card.applied && card.domains?.length ? `<p class="cnNotice">任务内容和相关上下文将发送至 ${esc(card.domains.join('、'))}</p>` : ''}
      ${card.applied ? '' : `<div class="draftButtons">${btn('draftEdit', '修改', 'pencil', attr)}${btn('draftConfirm', '确认并运行', 'arrow', attr, 'primary')}</div>`}`,
      { receipt: card.applied ? '项目已创建' : '', glyph: 'target', extra },
    )
  }
  async function documentAction(button) {
    const { key, pilot: op, name } = button.dataset
    if (op === 'paperRead') {
      const item = await apiThread('preview_file', { key })
      popup(item.name, '<pre class="pdfText" tabindex="0"></pre>')
      modal.querySelector('pre').textContent = item.content
      return
    }
    const r = await fetch('/api/pilot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'download_file', run: context, thread: current.thread.id, key }),
    })
    if (!r.ok) throw new Error((await r.json()).error || '下载失败')
    const a = document.createElement('a'),
      href = URL.createObjectURL(await r.blob())
    a.href = href
    a.download = r.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] || name
    a.click()
    setTimeout(() => URL.revokeObjectURL(href), 30000)
  }
  async function visitCreated(id, run, thread) {
    saved('confirm.' + thread, null)
    if (!run) {
      remember('', null)
      remember(id, thread)
    }
    if (context === run && (current?.thread?.id ?? threads.get(run)) === thread)
      await select(id, run ? '' : 'owner')
    else toast('项目已创建')
  }
  // Share the card's geometry with the submitted commission. Only the page
  // change belongs in this callback. Preparing Lean continues independently.
  function handoff(button, showProject) {
    const card = button.closest('#pilotHome .commissionCard')
    if (!card || !document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches)
      return showProject()
    const root = document.documentElement
    card.dataset.commissionOrigin = ''
    root.dataset.handoff = ''
    const transition = document.startViewTransition(showProject)
    const clean = () => {
      delete root.dataset.handoff
      delete card.dataset.commissionOrigin
    }
    transition.finished.then(clean, clean)
    return transition.updateCallbackDone
  }
  async function draftAction(m, button) {
    await requireWrite()
    const card = m?.card,
      op = button.dataset.pilot,
      run = context,
      thread = current.thread.id
    if (!card || card.applied || card.superseded || card.run !== run || pending(current)) return
    const change = (action, extra = {}) => api(action, run, { thread, proposal: card.proposal, ...extra })
    const refresh = async () => {
      if (context === run && current?.thread?.id === thread) {
        older.delete(thread)
        await load('read', { thread })
        $('ownerList').scrollTop = $('ownerList').scrollHeight
      }
    }
    if (op === 'draftUndo') {
      await change('undo_draft')
      return refresh()
    }
    if (op === 'draftEdit') {
      const initial = await change('get_draft')
      return studio.newProject({
        initial,
        thread,
        onDraft: async (draft) => {
          await change('update_draft', { draft })
          await refresh()
        },
      })
    }
    const old = button.innerHTML
    button.disabled = true
    try {
      if (card.params.system_env === 'mathlib' && !(await view().presets.ensureSystem('mathlib'))) return
      if (context !== run || current?.thread?.id !== thread) return
      button.innerHTML = '<i class="spinner"></i>提交中'
      saved('confirm.' + thread, card.proposal)
      const result = await change('confirm_draft', { start: true })
      await handoff(button, () => visitCreated(result.id, run, thread))
    } catch (e) {
      if (context === run && current?.thread?.id === thread) await load().catch(() => {})
      throw e
    } finally {
      button.disabled = false
      button.innerHTML = old
    }
  }
  function sync(m, card) {
    const proposal = m.card.proposal
    for (const source of [current, older.get(current?.thread.id)]) {
      const item = source?.messages.find((v) => v.id === m.id)
      if (item?.card?.proposal === proposal) item.card = card
    }
    if (active() && current) render(current)
  }
  const feedbackTypes = {
    bug: 'Bug',
    feature: '功能建议',
    performance: '性能',
    cost: '成本',
    quality: '质量',
    workflow: '流程',
    ux: '体验',
  }
  const feedbackCommands = {
    editFeedback: 'edit_feedback',
    cancelFeedback: 'cancel_feedback',
    confirmFeedback: 'confirm_feedback',
  }
  const feedbackFields = { title: '标题', detail: '描述', evidence: '复现步骤', suggestion: '建议' }
  const feedbackText = (p) =>
    ['detail', 'evidence', 'suggestion']
      .filter((k) => p[k])
      .map(
        (k) =>
          '<p>' +
          (k === 'detail' ? '' : '<b>' + feedbackFields[k] + '</b> ') +
          esc(p[k]).replace(/\r?\n/g, '<br>') +
          '</p>',
      )
      .join('')
  // An expanded receipt is scoped to its original message. No feedback-log
  // lookup, cross-thread cache, or write authorization is involved.
  document.addEventListener(
    'toggle',
    async (e) => {
      if (!e.target.matches('details.feedbackReceipt[open]')) return
      const box = e.target.querySelector('[data-submission]')
      if (!box || box.hasAttribute('aria-busy')) return
      const at = Number(box.closest('[data-message]').dataset.message)
      box.setAttribute('aria-busy', 'true')
      try {
        const { fields } = await apiThread('feedback_copy', { at, proposal: box.dataset.submission })
        if (!box.isConnected) return
        box.innerHTML = feedbackText(fields) + pictureStrip(fields.images, at)
        delete box.dataset.submission
        hydrateImages()
      } catch {
        box.textContent = '未能读取提交内容，请重新展开'
      } finally {
        box.removeAttribute('aria-busy')
      }
    },
    true,
  )
  function feedbackCard(card, id) {
    if (card.applied) {
      const receipt = '反馈已提交 · #' + card.receipt,
        p = card.summary
      if (!p) return `<small class="feedbackReceipt">${ic('tick', 15)}${esc(receipt)}</small>`
      const copy = p.copy ? `<section data-submission="${esc(card.proposal)}"></section>` : ''
      return operation(
        'feedbackReceipt',
        esc(p.title),
        `<p>${esc(feedbackTypes[p.category])}${p.images ? ` · ${p.images} 张图片` : ''}</p>` + copy,
        { receipt },
      )
    }
    if (card.cancelled || card.superseded)
      return `<small class="feedbackStatus" role="status">${card.cancelled ? '反馈已取消' : '反馈已更新'}</small>`
    if (card.run !== context) return ''
    const p = card.params,
      attrs = `data-at="${id}" ${pending(current) ? 'disabled' : ''}`
    return operation(
      'feedbackCard',
      esc(feedbackTypes[p.category]),
      `
      <div><strong>${esc(p.title)}</strong>${feedbackText(p)}</div>
      ${pictureStrip(p.images, id)}
      <div>${btn('cancelFeedback', '取消', '', attrs + ' aria-label="取消反馈"')}${btn('editFeedback', '修改', 'pencil', attrs)}${btn('confirmFeedback', '提交反馈', 'arrow', attrs, 'primary')}</div>`,
      { glyph: 'chat' },
    )
  }
  async function changeFeedback(m, op) {
    const run = context,
      thread = current.thread.id,
      proposal = m.card.proposal
    await requireWrite()
    if (run !== context || thread !== current.thread.id) return
    const submit = async (changes) => {
      const { card } = await api(feedbackCommands[op], run, { thread, at: m.id, proposal, ...changes })
      if (run !== context || thread !== current?.thread.id) return
      sync(m, card)
    }
    if (op !== 'editFeedback') return submit()
    const p = m.card.params
    let photos = [...p.images]
    popup(
      '修改反馈',
      `<form id="feedbackForm"><label class="spaceField">类别<select name="category">
      ${Object.entries(feedbackTypes)
        .map(
          ([key, label]) =>
            `<option value="${key}" ${p.category === key ? 'selected' : ''}>${label}</option>`,
        )
        .join('')}</select></label>
      ${Object.entries(feedbackFields)
        .map(
          ([key, label]) =>
            `<label>${label}${
              key === 'title'
                ? `<input name="title" maxlength="256" value="${esc(p.title)}" required>`
                : `<textarea name="${key}" maxlength="32768" ${key === 'detail' ? 'required' : ''}>${esc(p[key])}</textarea>`
            }</label>`,
        )
        .join('')}
      <input id="feedbackFiles" type="file" accept="${imageFormats.join(',')}" multiple hidden>
      <button type="button" class="subtle" id="addPhoto">${ic('attach', 15)}添加图片</button>
      <div class="pictureStrip" id="feedbackPhotos"></div>
      </form>`,
      `<button class="primary" form="feedbackForm" id="applyFeedback">保存修改</button>`,
    )
    const rev = modalRev,
      files = $('feedbackFiles'),
      save = $('applyFeedback'),
      add = $('addPhoto')
    const draw = () => {
      set(
        'feedbackPhotos',
        photos
          .map(
            (f, i) =>
              `<span class="photoClip">${photo(f, m.id)}<button type="button" aria-label="移除图片" data-delete="${i}">${ic('close', 15)}</button></span>`,
          )
          .join(''),
      )
      hydrateImages()
      save.disabled = false
      add.disabled = photos.length >= 4
    }
    function onError(error) {
      if (rev === modalRev) {
        draw()
        fail(error)
      }
    }
    $('feedbackPhotos').onclick = (e) => {
      const b = e.target.closest('[data-delete]')
      if (!b || save.disabled) return
      photos.splice(Number(b.dataset.delete), 1)
      draw()
    }
    add.onclick = () => files.click()
    files.onchange = async () => {
      save.disabled = add.disabled = true
      modal.querySelector('.spaceError').textContent = ''
      try {
        photos = await withPhotos(photos, [...files.files])
        if (rev === modalRev) draw()
      } catch (error) {
        onError(error)
      }
      files.value = ''
    }
    $('feedbackForm').onsubmit = async (e) => {
      e.preventDefault()
      if (save.disabled) return
      save.disabled = add.disabled = true
      try {
        await submit({ params: Object.fromEntries(new FormData(e.target)), ...imageFields(photos) })
        if (rev === modalRev) modal.close()
      } catch (error) {
        onError(error)
      }
    }
    draw()
  }
  function cardBody({ card, id }) {
    if (!card) return ''
    if (card.action === 'archive_projects' && card.run === context)
      return archive.body(card, id, pending(current) || !view().connected || view().through != null)
    if (card.action === 'feedback') return feedbackCard(card, id)
    if (card.action === 'create' && card.revision) return commissionCard(card, id)
    if (card.type === 'search') return hits(card)
    if (card.type === 'web') return webSources(card)
    if (card.action === 'revise') {
      if (!card.applied && current.preset?.key !== card.task) return ''
      return operation(
        'ctRevision',
        '调整预设',
        `<div>${mathText(card.params.instruction)}</div>
        ${card.applied ? '' : `<small>Curator · 使用模型额度</small>${btn('revise', card.params.reselect ? '确认重选范围' : '确认调整', 'arrow', `data-at="${id}"`)}`}`,
        { glyph: 'layers', receipt: card.applied ? '调整已提交' : '' },
      )
    }
    if (card.type === 'choice')
      return `<div class="pilotChoice"><b>${mathText(card.question)}</b>${card.options
        .map((o) => btn('suggest', o, '', `data-answer="${esc(o)}"`))
        .join('')}</div>`
    if (card.type !== 'action' || !Object.hasOwn(actionNames, card.action)) return ''
    const command = card.action,
      attrs = `data-at="${id}"`,
      value = card.params.value
    if (card.run !== runKey()) return ''
    if (projectDialogs.includes(command) && card.run)
      return `<button class="subtle pilotLink" data-project="${command}" data-id="${esc(card.run)}">${esc(actionNames[command])}${ic('arrow', 15)}</button>`
    if (command === 'create' || command === 'amend') {
      const label = command === 'amend' ? '核对修订' : '确认委托'
      const past = card.revision && card.revision !== view().run?.revision
      return operation(
        'pilotEdit',
        esc(card.params.title || actionNames[command]),
        `<div>${mathText(value)}</div>${past ? '' : `<div class="proposalCTA">${btn('review', label, 'arrow', attrs)}</div>`}`,
        { glyph: 'target', receipt: past ? '已有新版本' : '', state: past ? 'past' : '' },
      )
    }
    if (['settings', 'navigate', 'preset', 'preset_audit', 'references'].includes(command)) {
      const label = command === 'navigate' ? pages[value] || value : actionNames[command]
      return btn('review', label, 'arrow', attrs, 'subtle pilotLink')
    }
    return actionCard(card, attrs)
  }
  // Only local labels and measured durations are presented. Never render text
  // from intermediate model turns, searches or tool payloads as process steps.
  const phases = {
    queued: '排队中',
    thinking: '正在思考',
    writing: '生成回复',
    source: '查阅原文',
    history: '查阅对话',
    activity: '读取项目进展',
    read: '读取 Lean 声明',
    lookup: '检索资料',
    web_search: '检索公开资料',
    references: '查阅项目资料',
    search_blocked: '本地检查未通过，未联网',
    paper_search: '查找论文',
    paper_fetch: '获取论文',
    draft: '整理委托',
  }
  function spent(ms) {
    const s = Math.floor(ms / 1000)
    return s >= 60
      ? Math.floor(s / 60) + ' 分 ' + String(s % 60).padStart(2, '0') + ' 秒'
      : s
        ? s + ' 秒'
        : '不足 1 秒'
  }
  function processBody(steps, live = false) {
    const total = steps.reduce((n, s) => n + s.ms, 0),
      last = steps.length - 1
    const rows = steps
      .map(
        (
          s,
          i,
        ) => `<li ${live && i === last ? 'aria-current="step"' : ''}><span>${phases[s.kind] || '处理中'}</span>
      <time>${s.ms < 1000 && (!live || i !== last) ? (s.ms || '&lt;1') + ' ms' : spent(s.ms)}</time></li>`,
      )
      .join('')
    const title = live ? phases[steps[last].kind] || '处理中' : '处理过程'
    return `<summary>${live ? '<span class="ownerDots"><i></i><i></i><i></i></span>' : ''}
      ${title}<time>${live && total < 1000 ? '' : spent(total)}</time>${ic('next', 13)}</summary><ol>${rows}</ol>`
  }
  const nearEnd = (list) => list.scrollHeight - list.scrollTop - list.clientHeight < 60
  const graphemes = globalThis.Intl?.Segmenter && new Intl.Segmenter('zh')
  let frame = 0
  // Delay an unfinished formula until the closer arrives. Complete equations
  // travel as a single unit through the ordinary Markdown + KaTeX renderer.
  function pieces(s) {
    const math = prepareMath(s),
      parts = []
    for (const part of math.text.split(/(\uE000\d+\uE000)/)) {
      if (part.startsWith('\uE000')) {
        parts.push(math.raw(part))
        continue
      }
      const open = part
        .replace(/\x60[^\x60]*\x60/g, (m) => ' '.repeat(m.length))
        .search(/(?<!\\)(?:\$(?!\s)|\\(?:[[(]|begin\{|$))/)
      const visible = open < 0 ? part : part.slice(0, open)
      if (graphemes) for (const item of graphemes.segment(visible)) parts.push(item.segment)
      else parts.push(...visible)
      if (open >= 0) break
    }
    return parts
  }
  function reveal(body, text) {
    const list = $('ownerList')
    cancelAnimationFrame(frame)
    const prefix = text.startsWith(body.shown || '') ? body.shown || '' : ''
    const chunk = pieces(text.slice(prefix.length))
    const instant = matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden
    const start = performance.now(),
      span = instant ? 0 : Math.min(165, chunk.length * 32)
    let last = -Infinity
    function step(now) {
      if (!active() || !body.isConnected || context !== runKey()) return
      const done = now - start >= span
      if (done || now - last >= 40) {
        if (done) body.target = text
        last = now
        const n = done ? chunk.length : Math.max(1, Math.ceil((chunk.length * (now - start)) / span))
        const shown = prefix + chunk.slice(0, n).join('')
        if (body.shown !== shown) {
          const follow = nearEnd(list)
          body.shown = shown
          body.innerHTML = studio.renderNote(shown)
          if (follow) list.scrollTop = list.scrollHeight
        }
      }
      if (!done && !document.hidden) frame = requestAnimationFrame(step)
    }
    step(start)
  }
  function liveAnswer(data) {
    const list = $('ownerList'),
      follow = nearEnd(list)
    if (data.activity?.length) {
      set(
        'pilotStream',
        `<div class="ownerLine">${ic('chat')}<div><details id="pilotProgress" class="pilotProcess ownerStatus"></details>
        <div class="chatBody streaming" aria-live="off"></div></div></div>`,
      )
      const progress = $('pilotProgress'),
        focus = progress.firstElementChild === document.activeElement
      set('pilotProgress', processBody(data.activity, true))
      if (focus) progress.firstElementChild.focus({ preventScroll: true })
      const body = progress.nextElementSibling
      if (body.target !== data.preview) reveal(body, data.preview)
    } else {
      cancelAnimationFrame(frame)
      set(
        'pilotStream',
        running(data.preset)
          ? steps(data.preset)
          : pending(data)
            ? data.preview
              ? `<div class="ownerLine">${ic('chat')}<div class="chatBody streaming">${studio.renderNote(data.preview)}</div></div>`
              : `<div class="ownerStatus"><span class="ownerDots"><i></i><i></i><i></i></span>${data.status === 'queued' ? '排队中' : data.status === 'preparing' ? '准备工程' : '正在思考'}</div>`
            : '',
      )
    }
    if (follow) list.scrollTop = list.scrollHeight
  }
  function message(m, index, messages) {
    const attrs = `data-at="${m.id}"`,
      user = m.role === 'user'
    const last = index === messages.length - 1
    const replies = last ? '<div id="pilotReplies" class="pilotChoice"></div>' : ''
    if (m.role === 'curator' && m.card)
      return `<article class="curatorMessage" data-message="${m.id}">${taskCard(m)}${replies}</article>`
    const choice = !last && m.card?.type === 'choice'
    const content =
      m.card?.action === 'feedback' &&
      (m.card.cancelled || m.card.superseded || m.card.applied) &&
      m.text === '请确认反馈。'
        ? ''
        : choice && m.text === '请选择'
          ? studio.renderNote(m.card.question)
          : m.card?.type === 'web' || m.card?.sources?.length
            ? webBody(m)
            : studio.renderNote(m.text)
    const docs = user
      ? m.files
          .map(
            (f) => `<span class="sentFile">${ic('file', 14)}<span>${esc(f.name)}</span>
      ${view().references ? icon('attachPaper', 'book', context ? '加入参考资料' : '加入文献库', `data-name="${esc(f.name)}"`) : ''}</span>`,
          )
          .join('')
      : ''
    const citations = m.quotes?.map((q, i) => quoteChip(q, i, m.id)).join('') || ''
    const body = `${citations}<div class="chatBody">${content}${docs}${pictureStrip(m.images, m.id)}</div>`
    const change = !current?.preset && !pending(current)
    const redo = change && m.role === 'pilot' && messages[index - 1]?.role === 'user'
    const action = user
      ? change
        ? icon('edit', 'pencil', '编辑消息', attrs)
        : ''
      : (redo ? icon('redo', 'regenerate', '重新生成回复', attrs) : '') +
        icon('fork', 'branch', '从此处分支', attrs)
    const meta = `<small class="pilotMeta"><time title="${esc(time(m.time, true))}">${esc(time(m.time))}</time>
      ${m.text ? icon('copy', 'copy', '复制原文', attrs) : ''}${action}</small>`
    const card = resources(m.card, last) + (choice ? '' : cardBody(m, last))
    const process = m.activity?.length
      ? `<details class="pilotProcess" data-process="${m.id}">${processBody(m.activity)}</details>`
      : ''
    return user
      ? `<article tabindex="-1" class="userLine" data-message="${m.id}">${body}${meta}</article>`
      : `<article tabindex="-1" class="ownerLine" data-message="${m.id}">${ic(m.role === 'owner' ? 'person' : 'chat')}<div>${process}${body}${card}${replies}${meta}</div></article>`
  }
  function render(data, bottom = false) {
    if (!active() || context !== runKey()) return
    const changed = current?.thread.id !== data.thread.id
    if (!changed && pending(current) && !pending(data)) repliesChanged()
    else if (changed && (pending(current) || pending(data) || current?.preset || data.preset)) watch()
    current = data
    if (changed) remember(context, data.thread.id)
    const input = $('ownerText'),
      list = $('ownerList')
    const follow = bottom || changed || nearEnd(list)
    const fresh = !data.messages.length
    $('pilotHome')?.classList.toggle('pilotLanding', fresh)
    if (fresh && !context) refreshHome(changed || bottom)
    input.disabled = false
    if (changed || bottom) input.value = draft().text
    if (attached.has(context)) {
      const k = attached.get(context)
      if (typeof k === 'object') addQuote(k)
      else if (!draft().claims.includes(k)) draft().claims.push(k)
      attached.delete(context)
    }
    const history = $('ownerHistory')
    const html = (data.more ? btn('older', '更早消息', 'history') : '') + data.messages.map(message).join('')
    if (history._html !== html) {
      // Preserve all disclosures, including sources, mathlib hits and draft
      // settings. Older messages can be prepended, so use the message ID.
      const key = (el) =>
        el.closest('[data-message]').dataset.message +
        '\n' +
        (el.dataset.phase || el.querySelector('summary').textContent)
      const disclosures = new Map(
        changed
          ? []
          : [...history.querySelectorAll('details:not([data-process])')].map((el) => [key(el), el.open]),
      )
      const processes = new Set(
        changed ? [] : [...history.querySelectorAll('[data-process][open]')].map((el) => el.dataset.process),
      )
      if (!changed && $('pilotProgress')?.open) processes.add(String(data.messages.at(-1)?.id))
      set('ownerHistory', html)
      const animate = !changed && !matchMedia('(prefers-reduced-motion:reduce)').matches
      for (const el of history.querySelectorAll('details')) {
        if (el.dataset.process) el.open = processes.has(el.dataset.process)
        else if (disclosures.has(key(el))) el.open = disclosures.get(key(el))
        else if (
          animate &&
          el.dataset.phase === 'done' &&
          disclosures.get(el.closest('[data-message]').dataset.message + '\nready')
        ) {
          // Start with the read-only body visible, then let ::details-content fold it.
          el.open = true
          void el.offsetHeight
          el.open = false
        }
      }
    }
    liveAnswer(data)
    $('ownerError')._html = null
    set(
      'ownerError',
      !pending(data) && data.messages.at(-1)?.role === 'user'
        ? esc(data.error) + btn('retry', data.error ? '重试' : '重新回答', 'regenerate')
        : esc(data.error),
    )
    if (context) set('ownerMode', '')
    taskHeading()
    if (data.preset && !data.preset.seen && done(data.preset) && !document.hidden && !$('sheet').hidden) {
      acknowledge({ ...data.preset, thread: data.thread.id, run: context }).catch(fail)
      watch()
    }
    clips()
    fit()
    updateSuggestions()
    if (follow) list.scrollTop = list.scrollHeight
    scheduleSeen()
    clearTimeout(timer)
    if (running(data.preset)) tick()
    if (pending(data)) scheduleRead(running(data.preset) ? 950 : 450)
    else if (data.preset?.stage === 'ready')
      scheduleRead(Math.max(1000, data.preset.result.expires * 1000 - Date.now() + 200))
  }
  function scheduleRead(delay) {
    clearTimeout(timer)
    if (!document.hidden)
      timer = setTimeout(() => {
        if (transcriptOpen())
          load().catch((e) => {
            fail(e)
            scheduleRead(2400)
          })
      }, delay)
  }
  document.addEventListener('visibilitychange', () => {
    clearTimeout(timer)
    cancelAnimationFrame(frame)
    watch()
    if (!document.hidden && active()) scheduleRead(200)
  })
  async function load(action = 'read', fields = {}) {
    const rev = ++requests,
      run = context
    if (action !== 'read' || fields.thread) {
      clearTimeout(timer)
      direct = null
    }
    const thread = fields.thread ?? threads.get(run)
    const confirmation = action === 'read' && thread ? saved('confirm.' + thread) : undefined
    const cursor =
      action === 'read' && !confirmation && !fields.thread && current?.stream && current.thread.id === thread
        ? { stream: current.stream, offset: current.offset }
        : {}
    const data = await api(action, run, { thread, confirmation, ...cursor, ...fields })
    if (rev !== requests || context !== run || !active() || run !== runKey()) return
    if (data.confirmed) return visitCreated(data.confirmed, run, thread)
    if (typeof data.delta === 'string') {
      if (current?.stream !== data.stream || current.offset !== cursor.offset) return scheduleRead(0)
      current.preview += data.delta
      current.status = data.status
      current.activity = data.activity
      current.offset = data.offset
      liveAnswer(current)
      return scheduleRead(current.preview ? 190 : 400)
    }
    if (confirmation && data.status !== 'preparing') saved('confirm.' + thread, null)
    const earlier = older.get(data.thread.id)
    if (earlier && !fields.before) {
      const all = new Map([...earlier.messages, ...data.messages].map((m) => [m.id, m]))
      data.messages = [...all.values()]
      data.more = earlier.more
    }
    render(data, action !== 'read')
    // Only the tab and the original composer that sent this question may follow
    // the reply once. Transcript reads, forks and reloads never trigger navigation.
    if (!pending(data) && direct) {
      const origin = direct,
        answer = data.messages.at(-1)
      direct = null
      if (
        !document.hidden &&
        origin.thread === data.thread.id &&
        origin.input === $('ownerText') &&
        data.messages.at(-2)?.id === origin.question &&
        answer?.role === 'pilot' &&
        answer.card?.risk === 0 &&
        answer.card.direct &&
        answer.card.run === run &&
        !document.querySelector('dialog[open],:popover-open') &&
        (run ? view().dialog === 'owner' && !$('sheet').hidden : !view().dialog)
      ) {
        const el = $('ownerHistory').querySelector(`[data-message="${answer.id}"] .pilotLink`)
        el?.click()
      }
    }
  }
  async function start() {
    if (busy) return
    if (!current || current.thread.id) await load('new')
    $('ownerText')?.focus()
  }
  function changeEdit(m) {
    const d = draft(),
      previous = d.previous || d,
      input = $('ownerText')
    const next = m
      ? {
          ...previous,
          edit: m.id,
          kept: m.files.map((f) => f.name),
          images: [...(m.images || [])],
          files: [],
          claims: [],
          quotes: [...(m.quotes || [])],
          nonce: '',
          text: m.text,
          previous,
        }
      : previous
    drafts.set(draftKey(), next)
    input.value = next.text
    clips()
    fit()
    input.focus()
  }
  async function send(value, replay) {
    if (!current || busy || draft().reading || pending(current)) return
    if (!view().connected) return fail(new Error('请检查连接'))
    const d = draft(),
      run = context,
      original = draftKey(),
      sent = d.text,
      input = $('ownerText')
    if (d.edit && value) return fail(new Error('请先完成编辑'))
    const message = [...d.claims.map((k) => `[[claim:${k}]]`), value ?? d.text.trim()]
      .filter(Boolean)
      .join(' ')
    if (!replay && !message && !d.files.length && !d.kept?.length && !d.images.length && !d.quotes.length)
      return
    clearTimeout(timer)
    busy = true
    fit()
    try {
      const thread = current.thread.id
      const files = replay ? [] : await readFiles(d.files)
      if (run !== runKey() || thread !== current?.thread.id) return
      const replace = d.edit && !replay && { replace_at: d.edit, keep_files: d.kept }
      const defaults = run ? {} : { mode: 'economy', system_env: 'mathlib' }
      const data = await apiThread('send', {
        ...defaults,
        ...(replay || { message, files, quotes: d.quotes, ...imageFields(d.images), ...replace }),
        request_id: value || replay ? crypto.randomUUID() : (d.nonce ||= crypto.randomUUID()),
      })
      repliesChanged()
      if (!replay && !replace) {
        if (!value && d.text === sent) {
          d.text = ''
          saved('draft.' + original, null)
        }
        d.nonce = ''
        d.files = []
        d.images = []
        d.claims = []
        d.quotes = []
        saved('quotes.' + original, null)
      }
      if (replace) drafts.set(original, d.previous)
      if (data.thread.id !== thread) {
        if (!thread) {
          drafts.delete(original)
          saved('draft.' + original, null)
          if (d.text) saved('draft.' + data.thread.id, d.text)
        }
        drafts.set(data.thread.id, {
          text: thread ? '' : d.text,
          files: [],
          images: [],
          claims: [],
          quotes: [],
        })
      }
      if (run === context && thread === current?.thread.id && input === $('ownerText')) {
        if (!replay && input === $('ownerText') && pending(data))
          direct = { input, thread: data.thread.id, question: data.messages.at(-1)?.id }
        ++requests
        render(data, true)
      }
    } finally {
      if (run === context) {
        busy = false
        if (active()) fit()
      }
    }
  }
  async function bind(thread, id) {
    try {
      await api('bind', id, { thread })
      if (threads.get('') === thread) remember('', null)
      remember(id, thread)
      current = null
    } catch (e) {
      toast('项目已创建，对话未绑定 · ' + e.message)
    }
  }
  function attach(key) {
    attached.set(runKey(), key)
    if (active() && current && context === runKey()) render(current)
  }
  const states = new Map()
  function positionHistory() {
    if (!historyPanel.matches(':popover-open')) return
    const r = historyButton.getBoundingClientRect(),
      margin = 10
    if (!r.height) return historyPanel.hidePopover()
    const below = innerHeight - r.bottom - margin,
      above = r.top - margin
    historyPanel.style.maxHeight = Math.max(80, Math.max(below, above) - 6) + 'px'
    historyPanel.style.left =
      Math.max(
        margin,
        Math.min(innerWidth - historyPanel.offsetWidth - margin, r.right - historyPanel.offsetWidth * 0.7),
      ) + 'px'
    historyPanel.style.top =
      (below >= historyPanel.offsetHeight + 6 || below >= above
        ? r.bottom + 6
        : r.top - historyPanel.offsetHeight - 6) + 'px'
  }
  window.addEventListener('resize', positionHistory)
  new ResizeObserver(positionHistory).observe(historyButton)
  historyPanel.addEventListener('toggle', (e) => {
    if (e.newState === 'open') {
      const restore = historyPanel.restore || []
      historyPanel.restore = null
      history(...restore).catch(fail)
    } else {
      historyPanel.replaceChildren()
    }
  })
  function showHistory(...args) {
    if (historyPanel.matches(':popover-open')) return history(...args)
    historyPanel.restore = args
    historyPanel.showPopover()
  }
  async function history(q = '', archive = false, position, searching = !!q) {
    const ctx = context
    historyPanel.innerHTML = `<div class="threadHead">
      <strong ${searching ? 'hidden' : ''}>${archive ? '已归档' : '历史对话'}</strong>
      <input id="threadQuery" placeholder="搜索标题、消息" type="search" maxlength="256" value="${esc(q)}" aria-label="搜索对话" ${searching ? '' : 'hidden'}>
      ${icon('threadSearch', searching ? 'close' : 'search', searching ? '收起搜索' : '搜索对话', `aria-expanded="${searching}"`)}
      ${icon('archiveList', 'archive', archive ? '返回历史对话' : '查看归档', `aria-pressed="${archive}" data-archive="${archive}"`)}
      </div><div id="threadList"></div>`
    positionHistory()
    const input = $('threadQuery'),
      list = $('threadList')
    let delay
    const valid = (rev) =>
      list.isConnected && historyPanel.matches(':popover-open') && ctx === context && rev === searchToken
    const draw = async () => {
      if (!list.isConnected) return
      const rev = ++searchToken,
        query = input.value.trim()
      let threads
      try {
        ;({ threads } = await api('list', ctx, { q: query }))
      } catch (error) {
        if (valid(rev)) {
          list.inert = false
          set('threadList', emptySearch(error.message) + btn('reloadHistory', '重新打开', 'chatHistory'))
        }
        return
      }
      if (!valid(rev)) return
      list.inert = false
      const hl = marker(query, esc)
      set(
        'threadList',
        threads
          .filter((t) => t.archived === archive)
          .map((t) => {
            const row = `data-thread="${esc(t.id)}"`
            return `<div data-here="${t.id === current?.thread.id}">
          <button class="pilotThread subtle" data-pilot="thread" ${row}>${t.kind === 'preset' ? ic('library', 15) : ''}<span>${hl(t.title)}</span>${t.match ? `<small>${hl(excerpt(t.match, words(query), 55))}</small>` : ''}</button>
          ${icon('star', 'star', t.favorite ? '取消收藏' : '收藏', row + ` data-bool="${t.favorite}" aria-pressed="${t.favorite}"`)}
          ${icon('rename', 'pencil', '重命名', row)}
          ${icon('archive', 'archive', archive ? '恢复' : '归档', row + ` data-bool="${t.archived}"`)}</div>`
          })
          .join('') || emptySearch(query ? '未找到对话' : archive ? '暂无归档' : '暂无对话'),
      )
      replyBadges()
      if (position) {
        const row = [...list.querySelectorAll('.pilotThread')].find((r) => r.dataset.thread === position.id)
        focusRow(input, row)
        list.scrollTop = position.top
        position = null
      } else list.scrollTop = 0
    }
    input.oninput = (e) => {
      clearTimeout(delay)
      ++searchToken
      list.inert = true
      if (!e.isComposing) delay = setTimeout(() => draw().catch(fail), 130)
    }
    ;(searching ? input : historyPanel.querySelector('button')).focus({ preventScroll: true })
    await draw()
  }
  historyPanel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.isComposing) {
      e.preventDefault()
      e.stopPropagation()
      historyPanel.hidePopover()
      return historyButton.focus({ preventScroll: true })
    }
    if (e.target.matches('input') || !['ArrowDown', 'ArrowUp'].includes(e.key)) return
    const rows = [...historyPanel.querySelectorAll('.pilotThread')]
    e.preventDefault()
    const i = rows.indexOf(e.target.closest('#threadList>div')?.querySelector('.pilotThread'))
    rows[
      e.key === 'ArrowUp' ? (i < 0 ? rows.length - 1 : Math.max(0, i - 1)) : Math.min(rows.length - 1, i + 1)
    ]?.focus()
  })
  // Display numbers belong to the current frame and are not persisted in the Lean project.
  function numberedHit(query) {
    const id = query.trim().normalize('NFKC').toUpperCase()
    if (!/^[TLCMGD]\d{2,}$/.test(id)) return
    const { run, f, lib, entities } = view()
    if (!run || !f) return
    for (const [key, n] of f.nodes) {
      const ref = entities.claim(key)
      if (ref.id === id)
        return { kind: 'claim', key, run: run.id, label: ref.fullLabel, statement: n.statement }
    }
    const b = lib?.byName.get(id)
    if (b?.label.id === id)
      return { kind: 'block', key: b.id, run: run.id, label: id + ' ' + b.label.fullLabel, statement: b.name }
  }
  function search(restore) {
    const ctx = runKey(),
      state = restore || states.get(ctx) || { q: '', scope: ctx ? 'project' : 'projects' }
    popup(
      '搜索结论',
      `<div class="pilotFilter"><select id="pilotScope" aria-label="检索范围">${Object.entries(modes)
        .filter(([k]) => ctx || ['projects', 'presets'].includes(k))
        .map(([k, v]) => `<option value="${k}"${k === state.scope ? ' selected' : ''}>${v}</option>`)
        .join('')}</select>
      <input id="pilotQ" type="search" value="${esc(state.q)}" placeholder="名称、关键词…" autocomplete="off" maxlength="256" aria-label="搜索关键词"></div>
      <div class="queryInfo"><span id="hitCount" role="status"></span><small>↑ ↓ 选择　↵ 打开</small></div>
      <div id="pilotResults" class="pilotHits"></div>`,
    )
    const key = modalRev,
      input = $('pilotQ'),
      scopeBox = $('pilotScope'),
      list = $('pilotResults')
    let delay, card
    const valid = (rev) => modal.open && key === modalRev && rev === searchToken
    function draw(e) {
      clearTimeout(delay)
      const rev = ++searchToken,
        q = input.value,
        scope = scopeBox.value
      if (e) restore = null
      states.set(ctx, { q, scope })
      card = null
      list.inert = true
      list.setAttribute('aria-busy', 'true')
      if (e?.isComposing) return
      if (!q.trim() && scope === 'mathlib') {
        list.inert = false
        list.removeAttribute('aria-busy')
        set('hitCount', 'Mathlib')
        set('pilotResults', emptySearch('输入声明名'))
        return
      }
      set('hitCount', '检索中…')
      const read = async (more) => {
        if (!valid(rev)) return
        try {
          const offset = more ? card.results.length : 0
          const exact = scope === 'project' && numberedHit(q)
          const data = exact
            ? { results: [exact], total: 1, query: q, scope }
            : await api('search', ctx, { query: q, scope, offset })
          if (!valid(rev)) return
          card = more ? { ...data, results: card.results.concat(data.results) } : data
          const { results, total } = card
          const recent = !q.trim() && scope === 'projects'
          set('hitCount', recent ? '最近项目' : q.trim() ? `${total} 项结果` : `${total} 项`)
          const shown = results.length
          const top = more ? list.scrollTop : 0
          set(
            'pilotResults',
            hits(card, true) + (shown < total ? `<button class="queryMore">显示更多</button>` : ''),
          )
          list.inert = false
          const next = list.querySelector('.queryMore')
          if (next)
            next.onclick = () => {
              next.disabled = true
              read(true)
            }
          if (restore && restore.row >= shown && shown && shown < total && data.results.length)
            return read(true)
          if (restore) focusRow(input, list.querySelector(`[data-row="${restore.row}"]`))
          list.scrollTop = restore?.top || top
          restore = null
        } catch (error) {
          if (valid(rev)) {
            set('hitCount', '检索失败')
            set('pilotResults', emptySearch(error.message) + btn('retrySearch', '重试', 'history'))
          }
        } finally {
          if (valid(rev)) {
            list.inert = false
            list.removeAttribute('aria-busy')
          }
        }
      }
      delay = setTimeout(() => read(false), !e || !q.trim() ? 0 : scope === 'mathlib' ? 380 : 160)
    }
    input.oninput = draw
    scopeBox.onchange = (e) => {
      draw(e)
      input.focus()
    }
    input.focus()
    draw()
  }

  async function preferences() {
    const { settings: s } = await api('settings', context)
    if (Object.hasOwn(s, 'model_override')) {
      const { connectionSettings } = await import('./connections.js')
      return connectionSettings({
        ic,
        esc,
        post,
        modal,
        popup,
        context,
        s,
        onHome: () => refreshHome(true),
        refresh: (data) => {
          const choices = view().choices
          choices?.splice(0, choices.length, ...data.choices)
          poll()
        },
      })
    }
    const choices = [...new Set([s.model, ...(view().choices || [])])]
    popup(
      '助手设置',
      `<label class="spaceField">模型<select id="pilotModel">${choices.map((c) => `<option>${esc(c)}</option>`).join('')}</select></label>
      <label class="spaceField">订阅保留 %<input id="pilotFloor" type="number" placeholder="不限" min="1" max="100" value="${esc(s.min_remaining_percent)}"></label>
      <label class="spaceField">操作权限<select id="pilotAccess"><option value="confirm">变更前确认</option><option value="read">只读</option></select></label>
      <small>${s.project_floor ? '本项目至少保留 ' + s.project_floor + '% · ' : ''}助手累计 ${s.calls} 次请求${s.tokens != null ? ' · ' + s.tokens.toLocaleString() + ' Token' : ''}</small>`,
      (context ? btn('settings', '项目设置', 'settings') : '') + btn('applyPrefs', '保存', '', '', 'primary'),
    )
    $('pilotAccess').value = s.access || 'confirm'
  }
  let proposal, direct
  async function requireWrite() {
    const then = context
    const { settings } = await api('settings', context)
    if (settings.access === 'read') throw new Error('助手处于只读模式')
    if (then !== runKey() || !view().connected || view().through != null) throw new Error('请先返回实时项目')
  }
  async function create(card, start = false) {
    if (card) await requireWrite()
    const d = draft(),
      p = card?.params
    if (d.reading) throw new Error('请等待文档解析完成')
    const thread = !context && current?.messages.length ? current.thread.id : ''
    if (thread && pending(current)) throw new Error('请先停止当前回复')
    if (!thread && !d.files.length && !d.text && !card) return studio.newProject()
    const all = thread ? (await apiThread('files')).files : []
    const docs = new Map(all.map((f) => [f.name, f]))
    for (const f of await readFiles(d.files))
      docs.set(f.name, d.files.find((item) => item.name === f.name && item.pages) || f)
    const problem = p?.value || d.text || current?.messages.find((m) => m.role === 'user')?.text || ''
    const initial = {
      problem,
      title: p?.title,
      files: [...docs.values()],
      mode: p?.mode || 'economy',
      max_agents: p?.max_agents || 4,
      lean_slots: p?.lean_slots || 0,
    }
    return studio.newProject({ initial, thread, start })
  }
  function changeTitle({ action: a, params: p }) {
    if (a === 'archive') return p.value === 'true' ? '归档项目' : '恢复归档项目'
    if (a === 'favorite') return p.value === 'true' ? '收藏项目' : '取消收藏'
    if (a === 'guide' && p.operation)
      return { priority: '优先推进', release: '恢复常规调度', replan: '重新规划' }[p.operation]
    return actionNames[a]
  }
  function changeDetail({ action: a, before, params: p }) {
    const pair = (
      from,
      to,
      label = '',
    ) => `<div class="proposalPair">${label ? '<span>' + esc(label) + '</span>' : ''}
      <span>${esc(from)}</span>${ic('arrow', 14)}<b>${esc(to)}</b></div>`
    if (a === 'budget')
      return Object.entries(p)
        .map(([k, v]) => {
          const amount = (n) => (n == null ? '不限' : budgetValue(k, n))
          return pair(amount(before[k]), amount(v), k === 'min_remaining_percent' ? '订阅保留' : limits[k])
        })
        .join('')
    if (a === 'mode') return pair(runModes[before]?.label || before, runModes[p.value]?.label)
    if (a === 'lean_concurrency') return pair(Number(before) || '自动', Number(p.value) || '自动')
    if (a === 'rename' || a === 'concurrency') return pair(before || projectName(view().run), p.value)
    if (a === 'guide') {
      const item = p.goal && view().f?.nodes.has(p.goal) && view().entities.claim(p.goal)
      const scope = item
        ? item.id + ' ' + item.label
        : p.goal || (p.operation === 'replan' ? '全部受阻分支' : '')
      return (scope ? `<b>${esc(scope)}</b>` : '') + `<p>${esc(p.value)}</p>`
    }
    return ''
  }
  function briefStatus(key) {
    const record = view().run?.planning?.receipts?.[key]
    if (!record || record.status === 'recorded')
      return { phase: 'recorded', label: '已记录', glyph: 'clock', detail: '' }
    const { status, detail, count } = record
    const label = {
      received: 'Manager 已读取',
      active: '已优先安排',
      applied: count ? `已解除 ${count} 项阻塞` : '已执行',
      skipped: '未执行',
      finished: '优先安排已结束',
    }[status]
    return {
      phase: status,
      label,
      glyph: status === 'skipped' ? 'alert' : status === 'active' ? 'branch' : 'tick',
      detail: detail && detail !== label && (status === 'skipped' || status === 'finished') ? detail : '',
    }
  }
  function actionCard(card, attrs) {
    if (!card.risk && !card.applied) return '<small class="pilotBound">旧版提议，请重新生成</small>'
    const title = changeTitle(card),
      a = card.action,
      high = card.risk === 2
    const plan = a === 'guide' && card.params.operation
    const guide = plan
      ? card.state === 'running'
        ? '下次调度时处理，在途任务保持不变'
        : '继续运行后处理'
      : '供 Manager 下次规划参考'
    const impact = card.impact || { drain: '在途任务完成后暂停', resume: '继续使用模型额度', guide }[a]
    const action = high
      ? '查看影响'
      : {
          guide: plan ? '确认提交' : '确认发送',
          resume: '确认继续',
          drain: '确认暂停',
          archive: card.params.value === 'true' ? '确认归档' : '确认恢复',
        }[a] || '确认修改'
    const detail = changeDetail(card)
    const receipt = {
      drain: '已请求交接后暂停',
      resume: '已请求继续',
      pause: '已请求暂停',
      stop: '已请求终止',
      budget: '预算已更新',
      mode: '运行模式已更新',
      rename: '项目已重命名',
      concurrency: '并发已更新',
      lean_concurrency: 'Lean 并发已更新',
      favorite: card.params.value === 'true' ? '已收藏' : '已取消收藏',
      archive: card.params.value === 'true' ? '已归档' : '已恢复',
    }[a]
    const status = card.applied && a === 'guide' ? briefStatus(card.proposal) : null
    return operation(
      'pilotEdit',
      esc(title),
      `<div class="proposalValues">${detail || esc(impact || projectName(view().run))}</div>
      ${status ? `<p class="briefDetail">${esc(status.detail)}</p>` : ''}
      ${impact && !card.applied && detail ? `<p>${esc(impact)}</p>` : ''}
      ${card.applied ? '' : `<div class="proposalCTA">${btn('review', action, high ? 'next' : '', attrs + (pending(current) ? ' disabled' : ''), 'subtle')}</div>`}`,
      status
        ? {
            receipt: status.label,
            glyph: status.glyph,
            state: status.phase,
            attrs: `data-brief="${esc(card.proposal)}"`,
          }
        : {
            receipt: card.applied ? receipt || '已提交' : '',
            glyph: a === 'guide' ? 'branch' : 'settings',
            attrs: high && !card.applied ? 'data-risk="high"' : '',
          },
    )
  }
  async function review(m) {
    const card = m.card,
      { action: a, params: p } = card
    if (card.applied) return
    if (a === 'preset_audit') return view().presets.audit(p.value)
    if (a === 'references') return p.value ? view().references.add(p.value) : navigate('references')
    if (a === 'settings') return context ? settings(p.value) : preferences()
    if (a === 'navigate') {
      const origin = context,
        thread = current.thread.id,
        top = $('ownerList').scrollTop
      if (p.value === 'home' && origin)
        return followResult(
          async () => {
            await openTask(origin, thread)
            if ($('ownerList')) $('ownerList').scrollTop = top
          },
          () => navigate('home'),
          '返回对话',
        )
      return Object.hasOwn(pages, p.value) ? navigate(p.value) : navigate('node', p.value)
    }
    if (a === 'create') return create(card, true)
    if (a === 'amend' || a === 'preset') {
      await requireWrite()
      const { run } = view()
      if (
        !run ||
        card.run !== run.id ||
        card.state !== run.state ||
        (card.revision && card.revision !== run.revision)
      )
        throw new Error('项目状态已变，请重新生成建议')
      return a === 'amend' ? view().references.amend(p.value) : view().presets.save()
    }
    return confirmAction(m)
  }
  async function confirmAction(m, challenge) {
    const { card } = m,
      { run } = view(),
      thread = current.thread.id
    if (!view().connected || view().through != null) throw new Error('请先返回实时项目')
    if (!run || run.id !== card.run || run.state !== card.state || run.revision !== card.revision)
      throw new Error('项目状态已变，请重新生成建议')
    if (card.action === 'budget') checkBudget(card.params)
    const result = await apiThread('confirm_action', { at: m.id, proposal: card.proposal, challenge })
    const same = () => current?.thread.id === thread && runKey() === run.id && active()
    if (result.challenge) {
      if (!same() || modal.open || document.querySelector('dialog[open]')) return
      proposal = { m, challenge: result.challenge }
      const stop = card.action === 'stop'
      const label = stop ? '确认终止' : card.action === 'pause' ? '确认暂停' : '确认修改'
      popup(
        changeTitle(card),
        `<p>${esc(projectName(run))}</p><div class="pilotChange">${changeDetail(card)}</div>
        <p class="proposalWarning">${ic('alert', 16)}${esc(card.impact)}</p>`,
        btn('dismiss', '取消') + btn('apply', label, '', '', stop ? 'primary irreversible' : 'primary'),
      )
      return
    }
    if (same()) {
      if (challenge && proposal?.m === m) modal.close()
      sync(m, result.card)
      toast('已提交')
    }
    await poll()
  }
  async function olderPage() {
    const previous = await apiThread('read', { before: current.messages[0].id })
    if (!active() || current?.thread.id !== previous.thread.id) return
    const list = $('ownerList'),
      old = list.scrollHeight - list.scrollTop
    const data = { ...current, messages: [...previous.messages, ...current.messages], more: previous.more }
    older.set(current.thread.id, data)
    render(data)
    list.scrollTop = list.scrollHeight - old
    return
  }
  async function click(b) {
    const { pilot: op, at, thread, index, bool } = b.dataset
    const m = current?.messages.find((m) => m.id === Number(at))
    const input = $('ownerText')
    if (['applyArchive', 'undoArchive'].includes(op) && m?.card?.action === 'archive_projects')
      return archive.apply(m, b)
    if (op === 'dismiss') {
      historyPanel.restore = null
      return modal.close()
    }
    if (Object.hasOwn(feedbackCommands, op) && m?.card?.action === 'feedback') return changeFeedback(m, op)
    if (op === 'enlarge') return previewImage(b.querySelector('img'))
    if (op === 'attachPaper')
      return view().references.attach(
        current.thread.id,
        Number(b.closest('[data-message]').dataset.message),
        b.dataset.name,
      )
    if (op === 'paperRead' || op === 'paperDownload') return documentAction(b)
    if (op === 'draftVisit') return select(b.dataset.id)
    if (['draftEdit', 'draftUndo', 'draftConfirm'].includes(op)) return draftAction(m, b)
    if (op === 'readPDF') {
      const f = draft().files[index]
      return popup(
        esc(f.name),
        `<pre class="pdfText">${esc(f.content.slice(0, 12000))}${f.content.length > 12000 ? '\n…' : ''}</pre>`,
      )
    }
    if ((op === 'remove' || op === 'attach') && draft().reading) return
    if (op === 'findPaper') {
      if (!input.value) {
        input.value = '查找论文 '
        input.oninput()
      }
      input.focus()
      return
    }
    if (op === 'minimize') {
      closeSheet()
      return watch()
    }
    if (op === 'hideTask') {
      await acknowledge(b.dataset)
      return watch()
    }
    if (op === 'returnTask') return openTask(b.dataset.run, thread)
    if (op === 'viewPreset' && m) return view().presets.jump(m.card.id, m.card.version)
    if (op === 'adjust') {
      input.focus()
      input.placeholder = '例如，按定义和引理重新分组'
      return
    }
    if (op === 'revise' && m) {
      await requireWrite()
      return organize({ run: context }, current.thread.id, m.id)
    }
    if (op === 'publish' || op === 'configure' || op === 'preview') {
      const t = current?.preset,
        r = t?.result
      if (!t || (at && t.key !== m?.card?.key) || running(t)) throw new Error('整理结果已变化')
      if (op === 'configure') return view().presets.reconfigure(t.request, current.thread.id)
      if (op === 'preview') {
        const file = r.focus?.[Number(b.dataset.fileIndex || 0)]
        return view().presets.preview(
          t.stage === 'published' ? { id: r.id, version: r.version } : { token: r.token },
          file?.path,
          file?.line,
        )
      }
      if (pending(current)) throw new Error('请等待助手回复')
      b.disabled = true
      try {
        await load('publish', { token: r.token })
        watch()
      } catch (e) {
        b.disabled = false
        throw e
      }
      return
    }
    if (op === 'history') return // Native popover activation also handles light dismiss.
    if (op === 'start') {
      modal.close()
      return start()
    }
    if (op === 'projects') return openSheet('pick')
    if (op === 'attention') {
      const { id, key } = b.dataset
      return navigate(key ? 'node' : 'journal', key, id)
    }
    if (op === 'idea') {
      const { id, idea } = b.dataset
      await openTask(id, '')
      if (!active() || context !== id || current?.thread.id !== '') return
      const field = $('ownerText')
      if (!field.value) {
        field.value = idea
        field.oninput()
      } else toast('已保留现有草稿')
      field.focus()
      return
    }
    if (op === 'search') return search()
    if (op === 'attach') return $('ownerFiles').click()
    if (op === 'create') return create()
    if (op === 'organize') return view().presets.save()
    if (op === 'preferences') return preferences()
    if (op === 'settings') {
      modal.close()
      return settings()
    }
    if (op === 'applyPrefs') {
      const floor = $('pilotFloor')
      if (!floor.reportValidity()) return
      const picker = $('pilotModel')
      await api('settings', context, {
        access: $('pilotAccess').value,
        model: $('pilotModel').value || null,
        ...(picker.submenu && { effort: picker.detailValue || null }),
        min_remaining_percent: floor.value === '' ? null : Number(floor.value),
      })
      modal.close()
      return toast('已保存')
    }
    if (op === 'retrySearch') return $('pilotQ').oninput()
    if (op === 'hit') {
      const { kind, run, key, version, decl, row } = b.dataset,
        origin = runKey()
      const visit = async () => {
        modal.close()
        if (kind === 'project') return select(run)
        if (kind === 'preset') return view().presets.jump(key, Number(version), decl)
        return navigate(kind === 'claim' ? 'node' : 'block', key, run)
      }
      if (!b.closest('#pilotResults')) return visit()
      const state = { ...states.get(origin), row: Number(row), top: $('pilotResults').scrollTop }
      return followResult(async () => {
        if (origin !== runKey()) {
          if (origin) await select(origin, 'owner')
          else await navigate('home')
        } else if (origin) openSheet('owner')
        else closeSheet()
        search({ ...state })
      }, visit)
    }
    const archived = historyPanel.querySelector('[data-archive]')?.dataset.archive === 'true'
    if (op === 'threadSearch') return history('', archived, null, $('threadQuery').hidden)
    if (op === 'archiveList')
      return history($('threadQuery').value, !archived, null, !$('threadQuery').hidden)
    if (op === 'reloadHistory') return history($('threadQuery').value, archived)
    if (op === 'thread') {
      const q = $('threadQuery').value,
        archive = archived
      const top = $('threadList').scrollTop,
        origin = runKey()
      const reopen = async () => {
        if (origin !== runKey()) await (origin ? select(origin, 'owner') : navigate('home'))
        if (origin && !active()) openSheet('owner')
      }
      const visit = async () => {
        historyPanel.hidePopover()
        await reopen()
        return load('read', { thread })
      }
      if (!q.trim()) return visit()
      return followResult(async () => {
        await reopen()
        return showHistory(q, archive, { top, id: thread })
      }, visit)
    }
    if (op === 'star' || op === 'archive') {
      const q = $('threadQuery').value,
        top = $('threadList').scrollTop,
        searching = !$('threadQuery').hidden
      await api('update', context, { thread, [op === 'star' ? 'favorite' : 'archived']: bool !== 'true' })
      if (op === 'archive') repliesChanged()
      if (op === 'archive' && bool === 'false' && current?.thread.id === thread) {
        remember(context, null)
        await load()
      }
      if (historyPanel.matches(':popover-open')) return history(q, archived, { top }, searching)
      return
    }
    if (op === 'rename') {
      const title = b.closest('div').querySelector('.pilotThread span').textContent
      modal.historyRestore = [
        $('threadQuery').value,
        archived,
        { top: $('threadList').scrollTop, id: thread },
        !$('threadQuery').hidden,
      ]
      historyPanel.hidePopover()
      popup(
        '重命名对话',
        `<input id="threadName" aria-label="对话名称" maxlength="80" value="${esc(title)}">`,
        btn('name', '保存', '', `data-thread="${esc(thread)}"`, 'primary'),
      )
      $('threadName').select()
      return
    }
    if (op === 'name') {
      await api('update', context, { thread, title: $('threadName').value })
      modal.close()
      return showHistory(...(modal.historyRestore || []))
    }
    if (op === 'review' && m) return review(m)
    if (op === 'apply' && modal.open && proposal) return confirmAction(proposal.m, proposal.challenge)
    if (op === 'previewQuote') return previewQuote((m || draft()).quotes[index])
    if (op === 'remove') {
      draft()[b.dataset.clip].splice(Number(index), 1)
      draft().nonce = ''
      if (b.dataset.clip === 'quotes') saveQuotes()
      clips()
      return fit()
    }
    if (op === 'copy' && m) {
      await navigator.clipboard.writeText(m.text)
      return toast('已复制')
    }
    if (op === 'edit' && m?.role === 'user') return changeEdit(m)
    if (op === 'cancelEdit') return changeEdit()
    if (op === 'redo' && m?.role === 'pilot') return send(null, { redo_at: m.id })
    if (op === 'fork' && m && m.role !== 'user') {
      await load('fork', { at: m.id })
      input.focus()
      return
    }
    if (op === 'older') return olderPage()
    if (op === 'suggest') return send(b.dataset.answer || b.textContent.trim())
    if (op === 'retry') return send(null, { retry_at: current.messages.at(-1).id })
    if (op === 'send') return pending(current) ? load('cancel') : send()
  }
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-pilot]')
    if (!b || b.dataset.working) return
    const fold = b.closest('.pilotFold')
    if (fold?.getAttribute('aria-busy') === 'true') return
    b.dataset.working = '1'
    fold?.setAttribute('aria-busy', 'true')
    try {
      await click(b)
    } catch (err) {
      if (fold?.isConnected) fold.open = true
      fail(err)
    } finally {
      delete b.dataset.working
      fold?.removeAttribute('aria-busy')
    }
  })
  return { home, mount, start, bind, attach, organize, watch, replyBadges }
}
