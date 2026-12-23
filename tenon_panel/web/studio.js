import { apiFetch, t, systemMessage, codexProtocolIssue } from './i18n.js'
// Interactive service only. Commands bind to the run and state the user saw.
import { time } from './model.js'
const intake = await import('./intake.js').catch(() => null)
// Keep plain-text chat available on pre-streaming local services.
const markdown = await import('./markdown.js').catch(() => null)
const chatMarkdown = markdown?.chatMarkdown || ((_nodes, _refs, esc) => esc)

const MiB = 1024 ** 2
export const formats = ['.tex', '.pdf', '.md', '.txt', '.lean']
export const isPDF = (file) => /\.pdf$/i.test(file.name)
const running = (r) => ['starting', 'running'].includes(r.state)
const has = (run, name) => run?.actions?.includes(name)
const hasBlocks = (run) => !!run?.progress?.blocked?.length
const pausedAudit = (f) => f.state === 'paused' && f.rechecking
const questions = (r) => r.decisions.filter((d) => d.state === 'pending')
export async function post(url, body) {
  let response, data
  try {
    response = await apiFetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(document.body.dataset.practice === 'true' ? { 'X-Tenon-Practice': '1' } : {}),
      },
      body: JSON.stringify(body),
    })
    data = await response.json()
  } catch {
    throw new Error(
      t(
        '未收到确认，请检查连接和项目记录。',
        'Could not confirm the action. Check the connection and project log.',
      ),
    )
  }
  if (!response.ok)
    throw new Error(systemMessage(data.error) || t('操作未完成，请重试。', 'Action incomplete. Try again.'))
  return data
}

export function fileError(all, chat = false) {
  const text = all.filter((f) => !isPDF(f)),
    size = text.reduce((n, f) => n + f.size, 0)
  return all.some((f) => !formats.some((ext) => f.name.toLowerCase().endsWith(ext)))
    ? t('支持 PDF、.tex、.md、.txt 和 .lean 文件。', 'Use PDF, .tex, .md, .txt or .lean files.')
    : all.length > 8
      ? t('最多添加 8 个文件。', 'Add up to 8 files.')
      : all.some((f) => !f.size)
        ? t('文件内容不能为空。', 'Files cannot be empty.')
        : all.some((f) => isPDF(f) && f.size > 32 * MiB)
          ? t('PDF 文件不能超过 32 MiB。', 'PDF files cannot exceed 32 MiB.')
          : chat && size > 128 * 1024
            ? t('对话附件合计不超过 128 KiB。', 'Chat attachments cannot exceed 128 KiB in total.')
            : text.some((f) => f.size > 10 * MiB) || size > 20 * MiB
              ? t(
                  '单个文本不超过 10 MiB，合计不超过 20 MiB。',
                  'Text files cannot exceed 10 MiB each or 20 MiB in total.',
                )
              : new Set(all.map((f) => f.name.normalize().toLowerCase())).size !== all.length
                ? t('文件名重复，请重命名后添加。', 'Duplicate filename. Rename the file and try again.')
                : ''
}

// Send PDF bytes once to the local parser. Keep its opaque source reference
// alongside the extracted text when attaching to a chat or project.
export async function parsePDF(file, name = file.name, allowScan = false) {
  const response = await apiFetch(allowScan ? '/api/references/pdf' : '/api/documents', {
    method: 'POST',
    headers: { 'Content-Type': 'application/pdf' },
    body: file,
  })
  const result = await response.json()
  if (!response.ok) throw new Error(systemMessage(result.error) || t('PDF 解析失败', 'Could not parse PDF'))
  const id = name.match(/^(?:arxiv[-_ ]?)?(\d{4}\.\d{4,5}(?:v\d+)?)\.pdf$/i)?.[1]
  const { content, pages, arxiv, origin } = result
  return {
    name: name + '.txt',
    content,
    pages,
    arxiv: arxiv || id,
    size: new Blob([content]).size,
    original: name,
    origin,
  }
}
export function sourceChoice(file, i, esc) {
  if (!file.arxiv) return ''
  const note = file.pdf
    ? t('改用本地 PDF 文本', 'Use local PDF text instead')
    : t('联网获取 arXiv:', 'Fetch arXiv:') +
      file.arxiv +
      t(' 原稿，仅发送论文编号', ' source online. Only the paper ID will be sent.')
  return `<button type="button" class="texSource" data-source-file="${i}" title="${esc(note)}" aria-label="${esc(note)}">${file.pdf ? t('用 PDF', 'Use PDF') : t('获取 TeX', 'Get TeX')}</button>`
}
export async function switchSource(file) {
  if (file.pdf) return file.pdf
  const { content, origin } = await post('/api/documents', { arxiv: file.arxiv, pdf: file.origin })
  return {
    ...file,
    origin,
    pdf: file,
    referenceOnly: false,
    name: 'arXiv-' + file.arxiv.replace('/', '-') + '.tex',
    content,
    size: new Blob([content]).size,
  }
}
export async function readFiles(files) {
  const uploads = []
  for (const source of files) {
    const file = isPDF(source) ? await parsePDF(source) : source
    if (file.content) {
      uploads.push({ name: file.name, content: file.content, ...(file.origin && { origin: file.origin }) })
      continue
    }
    let content
    try {
      content = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
    } catch {
      throw new Error(
        file.name + t(' 无法读取，请使用 UTF-8 文本。', ' Cannot read the file. Use UTF-8 text.'),
      )
    }
    uploads.push({ name: file.name, content })
  }
  return uploads
}

export function installStudio({
  $,
  set,
  ic,
  esc,
  toast,
  select,
  poll,
  controls: refreshControls,
  togglePanel,
  openSettings,
  showBlocked,
  view,
  ownerRefs,
}) {
  const node = (tag, id, attrs = {}) => {
    const n = document.createElement(tag)
    n.id = id
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v)
    document.body.append(n)
    return n
  }
  const create = node('dialog', 'createProject', { 'aria-labelledby': 'createHeading' })
  const confirm = node('dialog', 'stopProject', { 'aria-labelledby': 'stopHeading' })
  const menu = node('div', 'runMenu', {
    popover: 'auto',
    'aria-label': t('更多运行操作', 'More run actions'),
  })
  const busy = new Map(),
    drafts = new Map(),
    notes = new Map(),
    errors = new Map(),
    unread = new Set(),
    replies = new Map()
  const active = (id) => view().run?.id === id && view().through == null
  const canOpenOwner = () => {
    const { run, through } = view()
    return (
      through == null &&
      run?.interactive &&
      (view().pilot || (run.owner === 'llm' && Array.isArray(run.messages)) || has(run, 'approve'))
    )
  }
  const empty = () => `<article class="firstProject"><img src="/mark.svg" width="42" height="42" alt="">
    <h1>${t('提交第一份委托', 'Submit your first task')}</h1><button class="primary" data-action="newProject">${ic('plus')}${t('新建项目', 'New project')}</button></article>`
  function controls(back, replay, share) {
    const { run, f, connected } = view(),
      id = run.id
    const operation = busy.get(id)?.action
    const locked = !!operation || !connected
    const primary = (
      key,
      icon,
      title,
      extra = '',
    ) => `<button class="runPrimary ${extra}" data-studio="${key}" ${locked && key !== 'owner' ? 'disabled' : ''}>
      ${ic(icon, 15)}${title}</button>`
    const n = questions(run).length
    let action = ''
    if (operation && operation !== 'chat') {
      action = primary(
        'busy',
        'clock',
        {
          resume: t('启动中', 'Starting'),
          recheck: t('重验中', 'Rechecking'),
          pause: t('暂停中', 'Pausing'),
          stop: t('终止中', 'Stopping'),
          drain: t('交接中', 'Handing off'),
        }[operation] || t('提交中', 'Submitting…'),
      )
    } else if (has(run, 'approve') && n) {
      action = primary('owner', 'alert', t('待确认', 'Needs confirmation') + (n > 1 ? ' ' + n : ''), 'notice')
    } else if (run.state === 'pausing' || run.state === 'stopping') {
      const count = f.inFlight.length
      action = `<button class="closing" data-action="journal">${ic('clock', 15)}${run.state === 'stopping' ? t('终止中', 'Stopping') : run.request === 'drain' ? t('交接中', 'Handing off') + (count ? ' · ' + count + t(' 项', ' items') : '') : t('保存进度中', 'Saving progress')}</button>`
    } else if (has(run, 'pause')) {
      action = `<button data-studio="pause" class="runPrimary pauseRun" title="${t('按住 2 秒暂停', 'Hold for 2 seconds to pause')}" ${locked ? 'disabled' : ''}>
        ${ic('pause', 15)}<span>${t('长按暂停', 'Hold to pause')}</span></button>`
    } else if (has(run, 'resume')) {
      const stalled =
        hasBlocks(run) &&
        !run.progress.ready?.length &&
        !run.messages?.some((m) => m.reply == null) &&
        (f.state === 'blocked' || pausedAudit(f))
      action = run.budget?.hit?.length
        ? primary('settings', 'settings', t('调整预算', 'Adjust budget'), 'notice')
        : run.planning?.replan
          ? primary('replan', 'branch', t('重新规划', 'Replan'))
          : stalled || (f.state === 'failed' && codexProtocolIssue(f.detail))
            ? primary('resume', 'play', t('继续证明', 'Resume proof'))
            : primary(
                'resume',
                'play',
                f.state === 'prepared'
                  ? t('开始证明', 'Start proof')
                  : f.state === 'failed'
                    ? t('重试', 'Retry')
                    : f.state === 'interrupted'
                      ? t('从交接处继续', 'Resume from handoff')
                      : t('继续', 'Continue'),
              )
    }
    const more =
      has(run, 'stop') || has(run, 'recheck') || hasBlocks(run)
        ? `<button class="icon" id="moreRun" popovertarget="runMenu"
      title="${t('更多运行操作', 'More run actions')}" aria-label="${t('更多运行操作', 'More run actions')}" ${locked ? 'disabled' : ''}>${ic('more')}</button>`
        : ''
    const label = view().pilot
      ? t('对话助手', 'Pilot chat')
      : run.owner === 'llm'
        ? t('Owner 对话', 'Owner chat')
        : t('待确认事项', 'Pending decisions')
    set(
      'pilotLaunch',
      canOpenOwner()
        ? `<button id="ownerChat" class="panelLink" data-studio="owner" aria-controls="sheet"
        aria-expanded="false" title="${label}" aria-label="${label}">
        ${ic('chat', 18)}<span>${t('对话', 'Chat')}</span></button>`
        : '',
    )
    return `<div class="runDock">${action}${more}
      ${action || more ? '<i></i>' : ''}${back}${replay}${share}</div>`
  }
  // Keep the hold local to this run, even if the dock is repainted by a poll.
  let hold
  function cancelHold() {
    if (!hold) return
    clearTimeout(hold.timer)
    hold.button.removeAttribute('data-holding')
    hold = null
  }
  const dock = $('dock')
  function beginHold(event) {
    const button = event.target.closest('.pauseRun:not(:disabled)')
    if (!button || event.repeat || hold) return
    const pointer = event.pointerId
    if (pointer != null) {
      if (event.button !== 0 || !event.isPrimary) return
      button.setPointerCapture(pointer)
    } else if (![' ', 'Enter'].includes(event.key)) return
    event.preventDefault()
    const id = view().run.id
    button.setAttribute('data-holding', '')
    hold = {
      button,
      id,
      pointer,
      key: event.key,
      timer: setTimeout(() => {
        cancelHold()
        if (active(id) && button.isConnected && !button.disabled && !document.hidden) act('pause')
      }, 2000),
    }
  }
  dock.addEventListener('pointerdown', beginHold)
  dock.addEventListener('keydown', beginHold)
  dock.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.pauseRun')) e.preventDefault()
  })
  dock.addEventListener('pointermove', (e) => {
    if (hold?.pointer !== e.pointerId) return
    const r = hold.button.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) cancelHold()
  })
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    window.addEventListener(name, (e) => {
      if (hold?.pointer === e.pointerId) cancelHold()
    })
  }
  window.addEventListener('keyup', (e) => {
    if (hold?.key === e.key) cancelHold()
  })
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') cancelHold()
  })
  dock.addEventListener('focusout', (e) => {
    if (hold?.button === e.target) cancelHold()
  })
  window.addEventListener('blur', cancelHold)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancelHold()
  })
  function positionMenu() {
    const target = $('moreRun')
    if (!target || !menu.matches(':popover-open')) return
    const r = target.getBoundingClientRect()
    menu.style.bottom = Math.max(8, innerHeight - r.top + 12) + 'px'
    menu.style.left = Math.min(innerWidth - menu.offsetWidth - 10, Math.max(10, r.left - 10)) + 'px'
  }
  menu.addEventListener('toggle', positionMenu)
  window.addEventListener('resize', positionMenu)
  function sync() {
    const { run, f, dialog } = view()
    if (hold && (hold.id !== run.id || !hold.button.isConnected || hold.button.disabled)) cancelHold()
    if (!$('moreRun') || $('moreRun').disabled) menu.hidePopover()
    set(
      'runMenu',
      `${has(run, 'drain') ? `<button data-studio="drain">${ic('clock', 16)}${t('交接后暂停', 'Pause after handoff')}</button>` : ''}
      ${run.request === 'drain' && has(run, 'pause') ? `<button data-studio="pause">${ic('pause', 16)}${t('立即暂停', 'Pause now')}</button>` : ''}
      ${hasBlocks(run) ? `<button data-studio="blocked">${ic('alert', 16)}${t('查看受阻项', 'View blockers')}</button>` : ''}
      ${run.planning?.replan && !run.budget?.hit?.length ? `<button data-studio="resume">${ic('play', 16)}${t('继续运行', 'Resume')}</button>` : ''}
      ${has(run, 'recheck') ? `<button data-studio="recheck">${ic('shield', 16)}${pausedAudit(f) ? t('继续重验已有成果', 'Resume rechecking results') : t('重验已有成果', 'Recheck results')}</button>` : ''}
      ${has(run, 'stop') ? `<button class="dangerText" data-studio="stop">${ic('stop', 16)}${t('终止运行…', 'Stop run…')}</button>` : ''}`,
    )
    positionMenu()
    $('ownerChat')?.setAttribute('aria-expanded', String(dialog === 'owner' && !$('sheet').hidden))
    if (view().pilot?.replyBadges) return view().pilot.replyBadges()
    const count = run.messages?.filter((m) => m.reply != null).length || 0
    if (dialog === 'owner') unread.delete(run.id)
    else if (replies.has(run.id) && count > replies.get(run.id)) unread.add(run.id)
    replies.set(run.id, count)
    $('ownerChat')?.toggleAttribute('data-new', unread.has(run.id))
  }
  function askRun(replan, goal = '') {
    const { run, entities } = view()
    const claim = goal && entities.claim(goal)
    const scope = claim
      ? t(`${claim.id} ${claim.label} 下的受阻任务`, `blocked tasks under ${claim.id} ${claim.label}`)
      : t('当前受阻任务', 'current blocked tasks')
    confirm.innerHTML = `<h2 id="stopHeading">${replan ? t('重新规划并继续？', 'Replan and resume?') : t('终止本次运行？', 'Stop this run?')}</h2>
      <p>${replan ? `${t('重新审查', 'Review ')}${esc(scope)}${t('。保留已有核验成果，从检查点继续，使用剩余预算。', '. Keep verified results and resume from the checkpoint with the remaining budget.')}` : t('保留项目和已有结果，终止后无法继续。', 'The project and results will be kept. This run cannot resume once stopped.')}</p>
      <div><button class="secondary" data-studio="cancelStop" autofocus>${t('取消', 'Cancel')}</button>
      <button class="primary" data-studio="${replan ? 'confirmReplan' : 'confirmStop'}">${replan ? t('重新规划并继续', 'Replan and resume') : t('终止运行', 'Stop run')}</button></div>`
    confirm.dataset.run = run.id
    confirm.dataset.state = run.state
    confirm.dataset.goal = goal
    confirm.dataset.revision = run.revision
    confirm.showModal()
  }
  async function act(action, fields = {}) {
    const { run, connected } = view()
    if (!run || !connected || !active(run.id) || !has(run, action) || busy.has(run.id)) return
    const { id, state } = run
    const chatting = action === 'chat'
    const local = chatting || action === 'approve' || action === 'reject'
    const draft = drafts.get(id),
      attachments = clips.get(id)
    busy.set(id, { action, last: run.messages?.at(-1)?.id || 0, ...fields })
    errors.delete(id)
    if (chatting) {
      drafts.delete(id)
      clips.delete(id)
    }
    refreshControls()
    if (view().dialog === 'owner') drawOwner(true)
    try {
      if (fields.files?.length) fields.files = await readFiles(fields.files)
      const result = await post('/api/runs/' + encodeURIComponent(id) + '/action', {
        action,
        expected_state: state,
        ...fields,
      })
      if (!result.ok)
        throw new Error(t('操作未确认，请查看项目记录。', 'Action unconfirmed. Check the project log.'))
      if (fields.number) notes.delete(id + '-' + fields.number)
      if (active(id)) {
        if (fields.number) toast(t('已提交决定', 'Decision submitted'))
        if (action === 'stop') toast(t('已请求终止', 'Stop requested'))
        await poll()
        if (active(id) && fields.number) {
          const latest = view().run
          if (questions(latest).length) focusChat(true)
          else if (has(latest, 'resume'))
            toast(t('决定已保存，可继续运行', 'Decision saved. You can resume the run.'))
        }
      }
    } catch (err) {
      if (chatting) {
        drafts.set(id, draft || '')
        if (attachments) {
          const claims = new Set([...attachments.claims, ...(clips.get(id)?.claims || [])])
          clips.set(id, { ...attachments, claims: [...claims] })
        }
      }
      if (local) errors.set(id, err.message)
      if (active(id)) {
        if (!local || view().dialog !== 'owner') toast(err.message)
        await poll()
      }
    } finally {
      busy.delete(id)
      if (active(id)) {
        refreshControls()
        if (view().dialog === 'owner') {
          drawOwner()
          if (chatting && document.activeElement === document.body)
            $('ownerText')?.focus({ preventScroll: true })
        }
      }
    }
  }
  const clips = new Map()
  const draftClips = (id) => clips.get(id) || { claims: [], files: [] }
  function attachClaim(key) {
    const { run, f } = view()
    if (view().pilot) return view().pilot.attach(key)
    if (!run || run.owner !== 'llm' || !canOpenOwner() || !f.nodes.has(key)) return
    const draft = draftClips(run.id)
    if (!draft.claims.includes(key)) draft.claims.push(key)
    clips.set(run.id, draft)
  }
  function ownerFiles(files) {
    if (!markdown) return
    const { run, dialog } = view()
    if (!files.length || dialog !== 'owner' || $('ownerText')?.disabled) return
    const draft = draftClips(run.id)
    const all = [...draft.files, ...files]
    const error = fileError(all, true)
    if (!error) {
      errors.delete(run.id)
      clips.set(run.id, { ...draft, files: all })
    } else errors.set(run.id, error)
    drawOwner()
  }
  function sendMessage() {
    const { run } = view(),
      draft = draftClips(run.id)
    const prefix = draft.claims.map((key) => '[[claim:' + key + ']]').join(' ')
    const message = [prefix, $('ownerText').value.trim()].filter(Boolean).join('\n')
    if (message.length > 20000) {
      errors.set(
        run.id,
        t('消息和引用合计最多 20,000 字。', 'Messages and quotes cannot exceed 20,000 characters in total.'),
      )
      drawOwner()
    } else if (message || draft.files.length) {
      act('chat', { message, ...(draft.files.length ? { files: draft.files } : {}) })
    }
  }
  function drawClips(run) {
    const { claims, files } = draftClips(run.id)
    const { entities, entity } = ownerRefs()
    const chip = (key, index, name, html) => `<span>${html}
        <button data-remove-clip="${key}" data-index="${index}" aria-label="${t('移除', 'Remove')} ${esc(name)}">${ic('close', 14)}</button></span>`
    set(
      'ownerClips',
      claims
        .map((key, i) => {
          const ref = entities.claim(key)
          return chip('claims', i, ref.id, entity(ref))
        })
        .join('') +
        files
          .map((file, i) =>
            chip(
              'files',
              i,
              file.name,
              `${ic('file', 14)}<b title="${esc(file.name)}">${esc(file.name)}</b>`,
            ),
          )
          .join(''),
    )
  }

  // Poll only the small projection for active replies. Keep completed messages
  // out of the delta path so a reader can scroll or select their text.
  let feed = null
  function needsFeed(id) {
    if (document.hidden || !markdown) return false
    const { run, dialog, connected } = view()
    return (
      active(id) &&
      connected &&
      dialog === 'owner' &&
      !!$('ownerList') &&
      (busy.get(id)?.action === 'chat' || (running(run) && run.messages?.some((m) => m.reply == null)))
    )
  }
  function syncFeed() {
    const id = view().run?.id
    if (!id || !needsFeed(id)) {
      clearTimeout(feed?.timer)
      feed = null
    } else if (feed?.id !== id) {
      feed = { id }
      feed.timer = setTimeout(watch, 50, feed)
    }
  }
  document.addEventListener('visibilitychange', syncFeed)
  async function watch(stream) {
    const { id } = stream
    if (feed !== stream) return
    if (!needsFeed(id)) {
      feed = null
      return
    }
    let delay = 200
    try {
      const response = await apiFetch('/api/runs/' + encodeURIComponent(id) + '/owner', { cache: 'no-store' })
      if (!response.ok) throw new Error()
      const value = await response.json()
      if (feed !== stream || !needsFeed(id)) return
      const { run } = view()
      if (
        value.last_reply &&
        run.messages.some((m) => m.reply == null && m.id <= value.last_reply) &&
        stream.refresh !== value.last_reply
      ) {
        stream.refresh = value.last_reply
        await poll()
      } else if (
        stream.value?.text !== value.text ||
        stream.value?.status !== value.status ||
        String(stream.value?.ids) !== String(value.ids)
      ) {
        stream.value = value
        updateReplies(run)
      }
      if (value.status === 'queued') delay = 500
    } catch {
      delay = 1500
    } finally {
      if (feed === stream) {
        if (needsFeed(id)) stream.timer = setTimeout(watch, delay, stream)
        else feed = null
      }
    }
  }
  function statusLine(label, animate = true) {
    return `<span class="ownerStatus" role="status">${
      animate ? '<span class="ownerDots" aria-hidden="true"><i></i><i></i><i></i></span>' : ic('pause', 12)
    }${label}</span>`
  }
  function updateReplies(run) {
    const list = $('ownerList'),
      slots = Array.from(list.querySelectorAll('[data-waiting]'))
    if (!slots.length) return
    const bottom = nearBottom(list)
    const live = feed?.id === run.id && feed.value
    const ids = live?.ids || []
    const pending = slots.filter(
      (s) =>
        ids.includes(Number(s.dataset.waiting)) ||
        (!ids.length && s.dataset.waiting === '0' && !running(run)),
    )
    for (const slot of slots) {
      const index = pending.indexOf(slot)
      let html = ''
      if (index >= 0 && index < pending.length - 1) {
        // A single Owner response can address several queued messages.
      } else if (index >= 0 && live?.status === 'streaming' && live.text) {
        const render = chatMarkdown(view().f.nodes, ownerRefs(), esc)
        html = `<div class="ownerLine">${ic('person', 17)}<div class="chatBody streaming">${render(live.text)}</div></div>`
      } else if (index >= 0 && live?.status === 'thinking') {
        html = statusLine(t('正在思考', 'Thinking'))
      } else if (slot.dataset.waiting === '0') {
        html = statusLine(t('发送中', 'Sending'))
      } else if (!running(run)) {
        html = statusLine(t('继续运行后处理', 'Applies when you resume'), false)
      } else {
        html = statusLine(t('排队中', 'Queued'))
      }
      if (slot._html === html) continue
      slot._html = html
      slot.innerHTML = html
    }
    if (bottom) list.scrollTop = list.scrollHeight
  }
  function messages(run, render) {
    const lines = [...(run.messages || [])],
      pending = busy.get(run.id)
    if (pending?.action === 'chat' && (lines.at(-1)?.id || 0) <= pending.last)
      lines.push({ id: 0, text: pending.message, files: pending.files?.map((f) => f.name) })
    const ended = ['completed', 'stopped'].includes(run.state)
    return lines
      .map((m) => {
        const canRetry = ended && m.id && m.reply == null
        const retry = canRetry
          ? `<button data-studio="askAgain" data-id="${m.id}">${t('重新询问', 'Ask again')}</button>`
          : ''
        const files = (m.files || [])
          .map((name) => `<span class="sentFile">${ic('file', 14)}${esc(name)}</span>`)
          .join('')
        const question = `<div class="userLine"><div class="chatBody">${files && m.id && m.text ? `<div>${render(m.text)}</div>` : render(m.text)}${files}</div>
        <small>${m.time ? time(m.time).slice(0, 5) : ''}${retry}</small></div>`
        return (
          question +
          (m.reply != null
            ? `<div class="ownerLine">${ic('person', 17)}<div><div class="chatBody">${render(m.reply)}</div></div></div>`
            : canRetry
              ? ''
              : `<div data-waiting="${m.id}"></div>`)
        )
      })
      .join('')
  }
  function decisions(run, render) {
    return questions(run)
      .map(
        (d) => `<section class="decisionBox" data-number="${d.id}">
      <b>${ic('alert', 15)}${t('待确认', 'Needs confirmation')}</b><div class="chatBody">${render(d.question)}</div>
      ${
        has(run, 'approve')
          ? `<textarea rows="1" maxlength="4000" aria-label="${t('决定备注', 'Decision note')}" placeholder="${t('备注（可选）', 'Note (optional)')}"></textarea>
      <div class="answerRow"><button data-studio="reject">${t('拒绝', 'Reject')}</button><button data-studio="approve">${t('同意', 'Approve')}</button></div>`
          : ''
      }
      </section>`,
      )
      .join('')
  }
  function fitInput(input) {
    input.style.height = 'auto'
    input.style.height = Math.min(120, input.scrollHeight) + 'px'
    const { claims, files } = draftClips(view().run.id)
    $('sendOwner').disabled = input.disabled || (!input.value.trim() && !files.length && !claims.length)
  }
  const nearBottom = (list) => list.scrollHeight - list.scrollTop - list.clientHeight < 45
  const ownerResize = new ResizeObserver((entries) => {
    for (const { target } of entries)
      if (target.isConnected && target.follow) target.scrollTop = target.scrollHeight
  })
  function drawOwner(scroll = false) {
    const { run, connected } = view()
    if (view().pilot) {
      view().pilot.mount()
      set('ownerDecisions', decisions(run, renderNote))
      for (const e of $('ownerDecisions').querySelectorAll('textarea')) {
        const draft = notes.get(run.id + '-' + e.closest('[data-number]').dataset.number) || ''
        if (e.value !== draft) e.value = draft
      }
      for (const e of $('ownerDecisions').querySelectorAll('textarea,button'))
        e.disabled = busy.has(run.id) || !connected
      if (errors.has(run.id)) $('ownerError').textContent = errors.get(run.id)
      return
    }
    const id = run.id
    const waiting = busy.has(id),
      chat = run.owner === 'llm' && Array.isArray(run.messages)
    const fresh = !$('ownerList')
    unread.delete(id)
    $('ownerChat')?.removeAttribute('data-new')
    set(
      'sheetBody',
      `<div id="ownerList" role="log" aria-label="${t('对话与决策', 'Chat and decisions')}">
      <div id="ownerHistory"></div><div id="ownerDecisions"></div></div>
      <div id="ownerError" role="alert"></div>
      <div class="ownerCompose">
        <div id="ownerComposeBox">
          <div id="ownerClips"></div>
          <div class="ownerTools">
            <input type="file" hidden multiple id="ownerFiles" accept="${formats.join(',')}">
            <button data-studio="attach" id="ownerAttach" ${markdown ? '' : 'hidden'} title="${t('添加文件（PDF、TeX、Markdown、TXT、Lean，合计 128 KiB）', 'Add files (PDF, TeX, Markdown, TXT or Lean, up to 128 KiB total)')}" aria-label="${t('添加对话附件', 'Attach files to chat')}">${ic('attach', 18)}</button>
            <textarea id="ownerText" rows="1" maxlength="20000" placeholder="${t('询问 Owner…', 'Ask Owner…')}" aria-label="${t('发送给 Owner', 'Send to Owner')}" aria-describedby="ownerMode" aria-description="${t('Enter 发送，Shift + Enter 换行', 'Enter to send, Shift + Enter for a new line')}"></textarea>
            <button id="sendOwner" data-studio="chat" title="${t('Enter 发送，Shift + Enter 换行', 'Enter to send, Shift + Enter for a new line')}" aria-label="${t('发送给 Owner', 'Send to Owner')}">${ic('send', 18)}</button>
          </div>
        </div>
        <small id="ownerMode"></small>
      </div>`,
    )
    const box = $('ownerList'),
      input = $('ownerText')
    if (fresh) {
      box.follow = true
      box.onscroll = () => {
        box.follow = nearBottom(box)
      }
      ownerResize.disconnect()
      ownerResize.observe(box)
    }
    const bottom = nearBottom(box)
    const render = chatMarkdown(view().f.nodes, ownerRefs(), esc)
    const history = messages(run, render)
    set(
      'ownerHistory',
      history ||
        (!questions(run).length
          ? `<div class="beginChat">${
              chat
                ? `<button data-studio="suggest">${ic('chat', 16)}${t('当前进展如何？', 'How is the proof progressing?')}</button>`
                : ic('tick', 20) + t('已提交决定', 'Decision submitted')
            }</div>`
          : ''),
    )
    set('ownerDecisions', decisions(run, render))
    syncFeed()
    updateReplies(run)
    for (const e of $('ownerDecisions').querySelectorAll('textarea')) {
      const draft = notes.get(id + '-' + e.closest('[data-number]').dataset.number) || ''
      if (e.value !== draft) e.value = draft
    }
    for (const e of $('ownerDecisions').querySelectorAll('textarea,button'))
      e.disabled = waiting || !connected
    $('ownerError').textContent = errors.get(id) || ''
    input.closest('.ownerCompose').hidden = !chat
    if (chat) {
      input.disabled = !has(run, 'chat') || waiting || !connected
      const draft = drafts.get(id) || ''
      if (input.value !== draft) input.value = draft
      drawClips(run)
      $('ownerAttach').disabled = input.disabled
      fitInput(input)
      $('ownerMode').textContent = !connected
        ? t('连接中断', 'Disconnected')
        : waiting
          ? ''
          : !has(run, 'chat')
            ? t('暂不可发送', 'Sending unavailable')
            : running(run)
              ? ''
              : t('仅咨询 · 使用模型额度', 'Ask only · Uses model credits')
    }
    if (scroll || fresh || bottom) box.scrollTop = box.scrollHeight
  }
  function focusChat(focus) {
    const list = $('ownerList')
    if (list) list.scrollTop = list.scrollHeight
    if (focus && matchMedia('(pointer:fine)').matches)
      ($('ownerDecisions')?.querySelector('textarea') || $('ownerText'))?.focus({ preventScroll: true })
  }
  $('sheetBody').addEventListener('change', (e) => {
    if (view().pilot || e.target.id !== 'ownerFiles') return
    ownerFiles(e.target.files)
    e.target.value = ''
  })
  $('sheetBody').addEventListener('click', (e) => {
    const button = e.target.closest('[data-remove-clip]')
    if (!button || view().dialog !== 'owner') return
    const id = view().run.id
    clips.get(id)?.[button.dataset.removeClip].splice(Number(button.dataset.index), 1)
    errors.delete(id)
    drawOwner()
  })
  $('sheetBody').addEventListener('paste', (e) => {
    if (view().pilot || e.target.id !== 'ownerText' || !e.clipboardData?.files.length) return
    e.preventDefault()
    ownerFiles(e.clipboardData.files)
  })
  for (const event of ['dragover', 'dragleave', 'drop'])
    $('sheetBody').addEventListener(event, (e) => {
      if (view().pilot || view().dialog !== 'owner' || !e.dataTransfer.types.includes('Files')) return
      e.preventDefault()
      if (event === 'dragleave' && $('sheetBody').contains(e.relatedTarget)) return
      $('ownerComposeBox').classList.toggle('dropping', event === 'dragover')
      if (event === 'drop') ownerFiles(e.dataTransfer.files)
    })
  $('sheetBody').addEventListener('input', (e) => {
    const { run, dialog } = view()
    if (dialog !== 'owner') return
    if (!view().pilot && e.target.id === 'ownerText') {
      drafts.set(run.id, e.target.value)
      fitInput(e.target)
    }
    const decision = e.target.closest('[data-number]')
    if (decision) notes.set(run.id + '-' + decision.dataset.number, e.target.value)
  })
  $('sheetBody').addEventListener('keydown', (e) => {
    if (
      !view().pilot &&
      e.target.id === 'ownerText' &&
      e.key === 'Enter' &&
      !e.shiftKey &&
      !e.isComposing &&
      e.keyCode !== 229
    ) {
      e.preventDefault()
      $('sendOwner').click()
    }
  })

  const newProject =
    intake?.installIntake(create, {
      $,
      ic,
      esc,
      toast,
      select,
      post,
      view,
      fileError,
      readFiles,
      formats,
      isPDF,
      parsePDF,
      sourceChoice,
      switchSource,
    }) ||
    (() =>
      toast(t('请重新启动面板服务以加载新建项目功能', 'Restart the panel service to create new projects')))
  document.addEventListener('click', (e) => {
    const button = e.target.closest('button[data-studio]')
    if (!button || button.disabled) return
    const key = button.dataset.studio
    if (menu.matches(':popover-open')) menu.hidePopover()
    const { run, dialog } = view()
    if (key === 'cancelStop') {
      confirm.close()
      return
    }
    if (key === 'confirmStop' || key === 'confirmReplan') {
      confirm.close()
      if (run?.id !== confirm.dataset.run || run?.state !== confirm.dataset.state)
        return toast(t('运行状态已变化', 'Run state changed'))
      if (key === 'confirmReplan') {
        const { goal, revision } = confirm.dataset
        if (!run.planning?.replan || run.revision !== Number(revision))
          return toast(t('项目已变化，请重新确认', 'Project changed. Confirm again.'))
        return act('resume', { replan: { goal, revision: run.revision } })
      }
      return act('stop')
    }
    if (!run || !active(run.id)) return
    if (key === 'settings') return openSettings()
    if (key === 'owner' && canOpenOwner()) {
      if (dialog === 'owner' && has(run, 'approve')) return focusChat(true)
      return togglePanel('owner')
    }
    if (key === 'stop' && has(run, 'stop')) return askRun(false)
    if (key === 'replan' && run.planning?.replan) return askRun(true, button.dataset.goal)
    if (button.classList.contains('pauseRun')) return
    if (key === 'blocked' && hasBlocks(run)) return showBlocked()
    if (['drain', 'pause', 'resume', 'recheck'].includes(key)) return act(key)
    if (dialog !== 'owner') return
    if (key === 'suggest' || key === 'askAgain') {
      const input = $('ownerText')
      const value =
        key === 'suggest'
          ? button.textContent
          : run.messages.find((m) => m.id === Number(button.dataset.id))?.text
      if (input.disabled || !value) return
      input.value = input.value ? input.value + '\n' + value : value
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.focus()
    }
    if (key === 'attach') $('ownerFiles').click()
    if (key === 'chat' && run.owner === 'llm') sendMessage()
    if (key === 'approve' || key === 'reject') {
      const box = button.closest('[data-number]')
      act(key, { number: Number(box.dataset.number), note: box.querySelector('textarea').value.trim() })
    }
  })
  const renderNote = (text, homeClaim) =>
    chatMarkdown(view().f?.nodes || new Map(), view().run ? ownerRefs() : { homeClaim }, esc)(text)
  return {
    newProject(...args) {
      if (!view().requireSetup()) return newProject(...args)
    },
    empty,
    controls,
    sync,
    canOpenOwner,
    drawOwner,
    focusChat,
    attachClaim,
    hasPendingAttachments: () =>
      [...drafts.values()].some(Boolean) ||
      [...clips.values()].some((d) => d.files.length || d.claims.length),
    renderNote,
    act,
    pinned: () =>
      !!hold || create.open || confirm.open || menu.matches(':popover-open') || busy.has(view().run?.id),
  }
}
