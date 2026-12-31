import { quickFeedback, editCapture } from './quick_feedback.js'
import { t, metaLine, language, systemMessage, apiFetch } from './i18n.js'

// These are historical events, independent of the thread's editorial status.
export function followupLines(events) {
  if (!Array.isArray(events)) return []
  const labels = {
    branch_reopened: t('恢复调度', 'Reopened'),
    route: t('规划路线', 'Route planned'),
    doctor_reopened: t('重新开放', 'Reopened'),
    reference_reopened: t('补齐资料', 'References supplied'),
    conditional: t('通过条件核验', 'Conditional check passed'),
    assigned: t('派工', 'Assigned'),
    delivered: t('提交候选', 'Candidate submitted'),
    superseded: t('交回任务', 'Handed back'),
    accepted: t('通过核验', 'Verified'),
    invalidated: t('核验失效', 'Verification invalidated'),
    refuted: t('记录证伪', 'Refutation recorded'),
    replanned: t('调整路线', 'Route changed'),
    manager_state: t('原分支已脱离主线', 'Original branch retired'),
    doctor_applied: t('再次受阻', 'Blocked again'),
    issue_opened: t('等待重新规划', 'Replanning requested'),
    issue_handled: t('已处理退回', 'Handoff handled'),
    issue_resolved: t('已处理退回', 'Handoff handled'),
  }
  return events.slice(-8).flatMap((record) => {
    const { event, kind, parent } = record || {}
    if (!Number.isSafeInteger(event) || event <= 0 || !Object.hasOwn(labels, kind)) return []
    const label = parent === true && kind === 'route' ? t('改线', 'Rerouted') : labels[kind]
    return [`E${event} ${parent === true ? t('上级', 'Parent · ') : ''}${label}`]
  })
}

// Independent of Settings and Pilot's transcript. Keep the original workspace,
// search, reader, editor and scroll positions mounted across in-app navigation.
export function installFeedback({ toolbar, ic, esc, post, previewImage, view, toast, park }) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'cnLine'
  button.id = 'myFeedback'
  const title = t('我的反馈', 'My feedback')
  button.title = title
  button.setAttribute('aria-label', title)
  button.setAttribute('aria-controls', 'feedbackPage')
  button.setAttribute('aria-haspopup', 'dialog')
  button.innerHTML = title + ic('next', 16)
  const page = document.createElement('dialog')
  page.id = 'feedbackPage'
  page.hidden = true
  page.setAttribute('aria-labelledby', 'feedbackTitle')
  page.innerHTML = `<div class="fbHead">
    <h1 id="feedbackTitle" tabindex="-1">${title}</h1>
    <div class="fbActionsMain"></div>
    <button type="button" class="primary" data-new>${ic('plus', 17)}${t('新建反馈', 'New issue')}</button>
    <button type="button" class="icon" data-fb-back title="${t('关闭', 'Close')}" aria-label="${t('关闭', 'Close')}">${ic('close', 18)}</button>
  </div><div class="fbBody"></div>`
  document.body.append(page)
  const scroll = page.querySelector('.fbBody')
  const focus = page.querySelector('#feedbackTitle')
  const feedbackDrafts = new Map()
  const feedbackPositions = new Map()
  let feedbackSelection, refreshFeedback, jump, origin, leave, create, queued
  let manual = false
  function openNew() {
    open()
    if (create) create()
    else manual = true
  }
  const quick = quickFeedback({
    button,
    page,
    ic,
    view,
    toast,
    open,
    edit(card) {
      if (create) create(card)
      else queued = card
    },
    discard(id) {
      feedbackDrafts.delete(id)
    },
  })
  const entry = crypto.getRandomValues(new Uint32Array(2)).join('-')
  const path = () => new URL(location.href)
  const requested = (url) => {
    const p = url.searchParams
    return (
      p.get('feedback') ??
      (p.get('panel') === 'feedback' || p.get('settings') === 'feedback' ? p.get('issue') || 'all' : null)
    )
  }
  function write(id, push = false) {
    const url = path()
    url.searchParams.set('feedback', id || 'all')
    if (push) history.pushState({ ...history.state, feedbackPage: entry }, '', url)
    else history.replaceState(history.state, '', url)
  }
  function open(id, fromHistory = false) {
    if (page.hidden) {
      origin = document.activeElement
      leave = park?.()
      document.body.dataset.feedbackPage = ''
      // Keep the capture order aligned with the top layer above Settings.
      document.body.append(page)
      page.hidden = false
      page.showModal()
      quick.sync()
      focus.focus({ preventScroll: true })
      if (!fromHistory) write(id, true)
    }
    if (!scroll.firstElementChild) showFeedback(id)
    else if (id && jump) jump(id)
    else refreshFeedback?.()
  }
  function hide() {
    if (page.hidden) return
    manual = false
    page.close()
    page.hidden = true
    quick.sync()
    delete document.body.dataset.feedbackPage
    leave?.()
    if (origin?.isConnected && origin !== document.body) origin.focus({ preventScroll: true })
    else toolbar.querySelector('[data-pilot=preferences]')?.focus({ preventScroll: true })
  }
  function back() {
    if (history.state?.feedbackPage === entry) {
      history.back()
    } else {
      const url = path()
      url.searchParams.delete('feedback')
      for (const key of ['settings', 'panel'])
        if (url.searchParams.get(key) === 'feedback') {
          url.searchParams.delete(key)
          url.searchParams.delete('issue')
        }
      history.replaceState(history.state, '', url)
      hide()
    }
  }
  function navigate() {
    const value = requested(path())
    if (value != null) open(/^[1-9]\d*$/.test(value) ? Number(value) : undefined, true)
    else if (!page.hidden) hide()
    else return false
    return true
  }
  page.addEventListener('cancel', (e) => {
    // File pickers bubble their own cancellation through this dialog.
    if (e.target !== page) return
    e.preventDefault()
    if (!page.hidden) back()
  })
  page.querySelector('[data-fb-back]').onclick = back
  page.querySelector('[data-new]').onclick = () => create?.()
  page.addEventListener('keydown', (event) => {
    if (event.isComposing || page.querySelector('dialog[open],:popover-open')) return
    if (event.key === 'Escape' && !event.defaultPrevented) {
      const index = page.querySelector('.fbReading [data-index]')
      if (index?.offsetWidth && !page.querySelector('.fbForm')) index.click()
      else back()
      event.preventDefault()
      event.stopPropagation()
    }
  })
  window.addEventListener('focus', (event) => {
    if (!page.hidden) refreshFeedback?.(event)
  })
  navigate()
  async function showFeedback(openId) {
    const newButton = page.querySelector('[data-new]')
    newButton.disabled = true
    const list = document.createElement('div')
    list.className = 'cnFeedback'
    scroll.replaceChildren(list)
    const base = '/api/me/feedback'
    const get = async (path = '') => {
      const response = await apiFetch(base + path, { cache: 'no-store' })
      if (!response.ok) throw new Error()
      return response.json()
    }
    const status = {
      unread: t('未读', 'Unread'),
      read: t('已读', 'Read'),
      accepted: t('已采纳', 'Accepted'),
      in_progress: t('处理中', 'In progress'),
      implemented: t('已实现', 'Implemented'),
      resolved: t('已解决', 'Resolved'),
      closed: t('已关闭', 'Closed'),
      dismissed: t('不处理', 'Dismissed'),
    }
    const dates = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' })
    const loading = '<div class="cnNotice" role="status">' + t('正在读取…', 'Loading…') + '</div>'
    const retry = (box, fn) => {
      box.innerHTML = `<div class="cnNotice">${t('暂时无法读取反馈', 'Unable to load feedback')} <button class="subtle">${t('重试', 'Retry')}</button></div>`
      box.querySelector('button').onclick = fn
    }
    list.innerHTML = loading
    let rows
    try {
      rows = await get()
    } catch {
      return retry(list, () => showFeedback(openId))
    }
    if (!list.isConnected) return
    const projects = new Map((view().index || []).map((r) => [r.id, r.title]))
    const filters = [
      [t('全部', 'All'), null],
      [t('待处理', 'Pending'), ['unread', 'read', 'accepted']],
      [t('处理中', 'In progress'), ['in_progress']],
      [t('已完成', 'Completed'), ['implemented', 'resolved', 'closed', 'dismissed']],
    ]
    const navButton = (key, glyph, label) =>
      `<button class="icon" data-${key} title="${label}" aria-label="${label}">${ic(glyph, 16)}</button>`
    list.innerHTML = `<div class="fbTools"><input type="search" aria-label="${t('搜索反馈', 'Search feedback')}" placeholder="${t('搜索反馈', 'Search feedback')}">
      <select aria-label="${t('处理状态', 'Status')}">${filters.map(([label], i) => `<option value="${i}">${label}</option>`).join('')}</select>
      <select aria-label="${t('来源', 'Source')}"><option value="">${t('所有来源', 'All sources')}</option><option value="user">${t('我的提交', 'My reports')}</option><option value="auto">${t('自动报告', 'Automatic')}</option></select></div>
      <div class="fbWorkspace">
        <section class="fbIndex" aria-label="${t('反馈列表', 'Issues')}">
          <div class="fbRows"></div>
          <div class="fbPager" hidden>
            ${navButton('older-page', 'prev', t('上一页', 'Previous page'))}<output></output>
            ${navButton('newer-page', 'next', t('下一页', 'Next page'))}
          </div>
        </section>
        <section class="fbReader" aria-label="${t('反馈详情', 'Issue')}">
          <div role="group" class="fbNav" hidden>
            ${navButton('index', 'prev', t('返回列表', 'Back to list'))}
            <b></b><span class="fbContext"></span><span class="fbCount"></span>
            <button class="subtle" data-latest hidden>${t('最新回复', 'Latest')}</button>
            ${navButton('previous', 'prev', t('上一条', 'Previous issue'))}
            ${navButton('next', 'next', t('下一条', 'Next issue'))}
          </div>
          <article class="fbDetail" tabindex="-1"></article>
        </section>
      </div>`
    const search = list.querySelector('input')
    const [state, source] = list.querySelectorAll('select')
    const results = list.querySelector('.fbRows')
    const detail = list.querySelector('.fbDetail')
    const navBar = list.querySelector('.fbNav')
    const pager = list.querySelector('.fbPager')
    const latest = navBar.querySelector('[data-latest]')
    const context = navBar.querySelector('.fbContext')
    detail.onscroll = () => navBar.classList.toggle('fbScrolled', detail.scrollTop > 72)
    latest.onclick = () => {
      const target = detail.querySelector('[data-latest-event]')
      target?.scrollIntoView({ block: 'start' })
      target?.focus({ preventScroll: true })
    }
    const pageSize = 30
    let matches = [],
      pageIndex = 0,
      selected = null,
      detailStamp,
      ticket = 0,
      sending = false,
      activeCard = null
    const date = (x) => esc(dates.format(new Date(x)))
    const lock = (busy) => {
      for (const control of [state, source, search]) control.disabled = busy
    }
    const remember = () => {
      if (selected != null && detail.clientHeight && detail.querySelector('h4'))
        feedbackPositions.set(selected, { top: detail.scrollTop, revision: detail.dataset.revision })
    }
    const stamp = (r) => [r.updated, r.status, r.title, r.priority].join('|')
    function markStale(form) {
      form.querySelector('[type=submit]').disabled = true
      form.querySelector('[role=alert]').textContent = t(
        '原单已有更新。草稿仍按原版本保留，请先复制需要的内容，再取消并重新编辑。',
        'This issue changed. Copy the parts of your draft you need, then cancel and edit the new version.',
      )
    }
    function edit(box, row = {}, item = {}, quote, card) {
      const creating = !row.id
      const key = row.id || card?.id || 0
      const draft = feedbackDrafts.get(key)
      const liveRevision = item.revision
      if (draft) {
        item = draft.item
        quote ??= draft.quote
      }
      const current = list.querySelector('.fbForm')
      if (current) {
        if (box.contains(current) && quote) {
          current.dataset.quote = quote
          current.oninput()
          current.querySelector('label').firstChild.textContent = t('回复', 'Reply to') + ' #' + quote
        }
        current.querySelector('[name=message],[name=title]').focus()
        return
      }
      version++
      clearTimeout(timer)
      lock(!!detail.clientHeight)
      const nonce = creating
        ? card?.id || draft?.nonce || crypto.getRandomValues(new Uint32Array(4)).join('-')
        : null
      const form = document.createElement('form')
      form.className = 'fbForm'
      if (quote) form.dataset.quote = quote
      const field = (name, label, value = '', big = false, limit = 256) =>
        `<label>${label}${big ? `<textarea name="${name}" rows="3" maxlength="${limit}">${esc(value)}</textarea>` : `<input name="${name}" value="${esc(value)}" maxlength="${limit}">`}</label>`
      const content =
        field('title', t('标题', 'Title'), item.title || row.title) +
        field('detail', t('问题描述', 'Description'), item.detail, true, 32768)
      form.innerHTML =
        (creating
          ? content
          : field(
              'message',
              quote ? t('回复', 'Reply to') + ' #' + quote : t('补充或回复', 'Reply'),
              '',
              true,
              8192,
            )) +
        `<button class="subtle" type="button" aria-expanded="false" data-more>${t('更多选项', 'More options')}${ic('down', 14)}</button>
      <div hidden class="fbMore">${creating ? '' : content}
      ${field('evidence', t('补充依据', 'Evidence'), item.evidence === item.detail ? '' : item.evidence, true, 32768)}
      ${field('tags', t('标签（逗号分隔）', 'Tags (comma separated)'), (item.tags || []).join(', '), false, 1680)}
      ${field('links', t('关联（逗号分隔）', 'Links (comma separated)'), (item.links || []).join(', '), false, 9700)}
      ${field('author', t('署名（自述）', 'Name (self-declared)'), '', false, 80)}
      </div>
      <div class="fbActions">${
        creating
          ? ''
          : `<select name="status" aria-label="${t('更新状态', 'Update status')}">${Object.entries(status)
              .map(
                ([id, label]) =>
                  `<option value="${id}" ${item.status === id ? 'selected' : ''}>${id === 'unread' && ['closed', 'dismissed', 'implemented', 'resolved'].includes(item.status) ? t('重新打开', 'Reopen') : label}</option>`,
              )
              .join('')}</select>`
      }
      <select name="priority" aria-label="${t('优先级', 'Priority')}">${[0, 1, 2, 3, 4, 5].map((i) => `<option ${(item.priority || 'P3') === 'P' + i ? 'selected' : ''}>P${i}</option>`).join('')}</select>
      <button class="subtle" type="button" data-cancel>${t('取消', 'Cancel')}</button><button class="primary" type="submit">${t('提交', 'Submit')}</button></div><div role="alert"></div>`
      const el = (k) => form.elements.namedItem(k)
      el('links').placeholder = 'issue:1, event:12, entity:T01, commit:abc123'
      form.querySelector('[data-more]').onclick = (e) => {
        const more = form.querySelector('.fbMore')
        more.hidden = !more.hidden
        e.currentTarget.setAttribute('aria-expanded', String(!more.hidden))
      }
      const cancel = form.querySelector('[data-cancel]')
      const attachment =
        card ||
        (creating && view().feedbackImages
          ? draft?.attachment || { manual: true, fields: [], marks: [], allowImage: true }
          : null)
      const attach = attachment ? editCapture(form, attachment, ic) : null
      if (draft) {
        if (liveRevision !== item.revision) markStale(form)
        for (const [name, value] of draft.values) el(name).value = value
        if (draft.more) form.querySelector('[data-more]').click()
      }
      form.oninput = form.onchange = () => {
        const isFirst = !feedbackDrafts.has(key)
        feedbackDrafts.set(key, {
          item,
          quote: Number(form.dataset.quote) || undefined,
          nonce,
          attachment,
          values: [...new FormData(form)],
          more: !form.querySelector('.fbMore').hidden,
        })
        if (isFirst && !creating) drawList()
      }
      cancel.onclick = () => {
        form.remove()
        if (card) quick.forget(card)
        feedbackDrafts.delete(key)
        drawList()
        lock(false)
        if (creating) selectRow(matches.find((r) => r.id === feedbackSelection) || matches[0])
        else box.querySelector('[data-reply]')?.focus()
        refresh(true)
      }
      form.onsubmit = async (e) => {
        e.preventDefault()
        const button = form.querySelector('[type=submit]')
        if (button.disabled) return
        const body = creating
          ? { request_id: nonce }
          : { id: row.id, revision: item.revision, quote: Number(form.dataset.quote) || undefined }
        if (!creating && item.evidence && item.evidence !== item.detail && !el('evidence').value.trim())
          body.evidence = ''
        for (const name of ['title', 'detail', 'evidence', 'message', 'status', 'priority', 'author']) {
          const val = el(name)?.value.trim()
          if (
            val !== undefined &&
            (val || ['title', 'detail'].includes(name)) &&
            (creating || val !== item[name])
          )
            body[name] = val
        }
        for (const key of ['links', 'tags']) {
          const values = el(key)
            .value.split(/[,，\n]/)
            .map((x) => x.trim())
            .filter(Boolean)
          if (JSON.stringify(values) !== JSON.stringify(item[key] || [])) body[key] = values
        }
        sending = button.disabled = cancel.disabled = newButton.disabled = true
        list.querySelector('.fbWorkspace').inert = true
        quick.busy(true)
        try {
          if (attach) await attach(post, base, body)
          const reply = await post(base, body)
          if (card) quick.forget(card)
          feedbackDrafts.delete(key)
          feedbackPositions.delete(reply.id)
          if (!list.isConnected) return
          form.remove()
          lock(false)
          if (creating) {
            search.value = source.value = ''
            state.value = '0'
          }
          openId = reply.id
          detailStamp = null
          toast(t('已提交', 'Submitted'))
          refresh(true)
        } catch (error) {
          const messages = {
            '反馈已有更新，请重新打开后确认': t(
              '反馈已有更新，请重新打开后确认',
              'This issue changed. Reopen it to review the latest version.',
            ),
            未找到对应反馈: t('未找到对应反馈', 'Issue not found in this workspace.'),
            请填写回复或修改内容: t('请填写回复或修改内容', 'Enter a reply or make a change.'),
          }
          form.querySelector('[role=alert]').textContent =
            creating && error.unconfirmed
              ? t(
                  '未收到反馈回执。草稿已保留，连接恢复后可重试。',
                  'No receipt received. Your draft is here. Retry when connected.',
                )
              : messages[error.message] || systemMessage(error.message)
          button.disabled = cancel.disabled = false
        } finally {
          list.querySelector('.fbWorkspace').inert = false
          sending = newButton.disabled = false
          quick.busy(false)
        }
      }
      box.append(form)
      if (!draft) (creating ? el('title') : el('message')).focus()
    }
    create = (card = null) => {
      if (sending) return
      if (selected === 0 && activeCard === card && detail.querySelector('.fbForm'))
        return detail.querySelector('[name=title]')?.focus()
      activeCard = card
      quick.choose(card)
      openId = undefined
      write()
      remember()
      ++ticket
      selected = 0
      latest.hidden = true
      context.textContent = ''
      lock(false)
      list.classList.add('fbReading')
      detail.innerHTML = '<div class="fbEditor"></div>'
      drawList()
      detail.scrollTop = 0
      edit(detail.firstElementChild, {}, {}, undefined, card)
      detail.querySelector('[name=title]')?.focus()
    }
    function timeline(updates, title) {
      const names = {
        panel: t('用户', 'User'),
        cli: 'CLI',
        workspace: 'API',
        model: t('模型', 'Model'),
        manual: t('手动', 'Manual'),
        pilot: 'Pilot',
        local: t('本机', 'Local'),
        doctor: 'Doctor',
        assessment: t('评估', 'Assessment'),
      }
      const fields = {
        title: t('标题', 'Title'),
        detail: t('描述', 'Description'),
        evidence: t('依据', 'Evidence'),
        tags: t('标签', 'Tags'),
        links: t('关联', 'Links'),
      }
      const events = updates
        .filter((e) => e.note || e.previous_status || Object.keys(e.changes || {}).length)
        .reverse()
      return events
        .map((e) => {
          const source = names[e.channel] || e.channel || ''
          const author = e.author || source || t('用户', 'User')
          const identity = e.author
            ? t(
                e.identity === 'verified' ? '已验证' : '自述',
                e.identity === 'verified' ? 'Verified' : 'Self-declared',
              )
            : ''
          const quote = e.id
            ? `<button type="button" class="subtle" data-quote="${e.id}" title="${t('引用回复', 'Quote reply')} #${e.id}" aria-label="${t('引用回复', 'Quote reply')} #${e.id}">${ic('quote', 15)}</button>`
            : ''
          const changes = Object.entries(e.changes || {})
            .map(
              ([k, [a, b]]) =>
                `<p><b>${esc(fields[k] || k)}</b> ${esc(String(a) || '—')} → ${esc(String(b) || '—')}</p>`,
            )
            .join('')
          const quoted = e.quote && updates.find((x) => x.id === e.quote)
          const transition = metaLine([
            e.previous_status &&
              e.previous_status !== e.status &&
              (status[e.previous_status] || e.previous_status) + ' → ' + (status[e.status] || e.status),
            e.previous_priority &&
              e.previous_priority !== e.priority &&
              e.previous_priority + ' → ' + e.priority,
          ])
          const edits = changes
            ? `<button class="subtle" data-changes aria-expanded="false">${t('查看修改', 'View edits')}</button><div hidden>${changes}</div>`
            : ''
          const meta = `<strong title="${esc([author, identity, source].filter(Boolean).join('\n'))}">${esc(author)}</strong>${identity ? `<span class="fbIdentity">${identity}</span>` : ''}<time>${date(e.time)}</time>`
          const summary = transition || (!e.note && !changes ? t('更新了反馈', 'updated this issue') : '')
          const event =
            summary || edits
              ? `<div class="fbChange"><i aria-hidden="true">${ic(transition ? 'history' : 'pencil', 14)}</i><div>${e.note ? '' : meta} ${summary} ${edits}</div></div>`
              : ''
          return `<div class="fbEvent">
            ${
              e.note || quoted
                ? `<div class="fbComment">
              <span aria-hidden="true" class="fbAvatar">${esc(Array.from(author.trim())[0] || '?')}</span>
              <div class="fbCommentHead">${meta}${quote}</div>
              <div class="fbCommentBody">
                ${quoted ? `<blockquote>#${quoted.id} ${esc(quoted.note || (!quoted.previous_status && title) || status[quoted.status] || '')}</blockquote>` : ''}
                ${e.note ? `<p>${esc(e.note)}</p>` : ''}
              </div>
            </div>`
                : ''
            }
            ${event}</div>`
        })
        .join('')
    }
    async function showDetail(row, box) {
      const token = ++ticket
      context.textContent = ''
      latest.hidden = true
      box.classList.remove('fbEnter')
      box.innerHTML = loading
      let result
      try {
        result = await get('/' + row.id)
      } catch {
        if (token === ticket && box.isConnected) retry(box, () => showDetail(row, box))
        return
      }
      if (!box.isConnected || token !== ticket) return
      if (result.id !== row.id) return retry(box, () => showDetail(row, box))
      context.innerHTML = `<strong>${esc(status[result.status])}</strong> ${esc(result.title || row.title)}`
      context.title = context.textContent
      const badge = results.querySelector('[aria-current="true"] .fbStatus')
      if (badge) {
        badge.dataset.state = result.status
        badge.textContent = status[result.status] || ''
      }
      const pictures = Array.from(
        { length: result.images },
        (_, i) =>
          `<button type="button"><img loading="lazy" alt="${t('截图', 'Screenshot')} ${i + 1}" src="${base}/${row.id}/${i}.png"></button>`,
      ).join('')
      const opener = result.updates.find(
        (e) => !e.previous_status && !e.note && !Object.keys(e.changes || {}).length,
      )
      const author =
        opener?.author ||
        { doctor: 'Doctor', pilot: 'Pilot', assessment: t('评估', 'Assessment') }[row.source] ||
        t('用户', 'User')
      const replies = result.updates.filter((e) => e.note).length
      const followup = followupLines(result.followup)
      box.innerHTML = `<h4>${esc(result.title || row.title)}</h4>
        <div class="fbByline"><strong class="fbStatus" data-state="${esc(result.status)}">${esc(status[result.status] || '')}</strong>
        <span>${esc(result.priority || row.priority || '')}</span>
        <span>${ic('chat', 14)} ${replies} ${t('条回复', replies === 1 ? 'reply' : 'replies')}</span></div>
        <div class="fbThread"><div class="fbComment fbOriginal">
        <span class="fbAvatar" aria-hidden="true">${ic('person', 17)}</span>
        <div class="fbCommentHead"><strong>${esc(author)}</strong><time>${date(row.created)}</time>
          ${opener?.id ? `<button class="subtle" data-quote="${opener.id}" title="${t('引用原帖', 'Quote issue')}" aria-label="${t('引用原帖', 'Quote issue')}">${ic('quote', 15)}</button>` : ''}
        </div><div class="fbCommentBody">
        <p>${esc(result.detail)}</p>
        ${result.evidence && result.evidence !== result.detail ? `<p><b>${t('依据', 'Evidence')}</b> ${esc(result.evidence)}</p>` : ''}
        ${result.suggestion ? `<p><b>${t('建议', 'Suggestion')}</b> ${esc(result.suggestion)}</p>` : ''}
        ${followup.length ? `<p><b>${t('后续运行记录（反馈状态独立）', 'Subsequent activity (issue status unchanged)')}</b><br>${followup.map((line) => esc(line)).join('<br>')}</p>` : ''}
        ${pictures ? '<div class="fbShots">' + pictures + '</div>' : ''}
        ${result.tags?.length || result.links?.length ? `<p>${metaLine([...(result.tags || []).map((x) => '#' + x), ...(result.links || [])])}</p>` : ''}
        </div></div>
        ${timeline(result.updates, result.title || row.title)}</div>
        <div class="fbEditor"><button class="subtle" data-reply>${ic('chat', 16)} ${t('回复或编辑', 'Reply or edit')}</button></div>`
      box.classList.add('fbEnter')
      const events = Array.from(box.querySelectorAll('.fbEvent'))
      const activity = events.findLast((e) => e.querySelector('.fbComment')) || events.at(-1)
      latest.textContent = replies ? t('最新回复', 'Latest reply') : t('最新动态', 'Latest')
      latest.hidden = !activity
      if (activity) {
        activity.tabIndex = -1
        activity.dataset.latestEvent = ''
      }
      const editor = box.querySelector('.fbEditor')
      if (feedbackDrafts.has(row.id)) edit(editor, row, result)
      box.dataset.revision = String(result.revision)
      const position = feedbackPositions.get(row.id)
      box.scrollTop = position?.revision === box.dataset.revision ? position.top : 0
      box.querySelector('[data-reply]').onclick = () => edit(editor, row, result)
      for (const b of box.querySelectorAll('[data-quote]'))
        b.onclick = () => edit(editor, row, result, Number(b.dataset.quote))
      for (const b of box.querySelectorAll('[data-changes]'))
        b.onclick = () => {
          b.nextElementSibling.hidden = !b.nextElementSibling.hidden
          b.setAttribute('aria-expanded', String(!b.nextElementSibling.hidden))
        }
      for (const image of box.querySelectorAll('img')) {
        image.parentNode.onclick = () => previewImage(image, Array.from(box.querySelectorAll('img')))
        image.onerror = () => {
          image.parentNode.replaceWith(t('截图不可用', 'Screenshot unavailable'))
        }
      }
    }
    const filter = (hits = null) => {
      const term = search.value.normalize('NFKC').trim().toLowerCase()
      const exact = term.match(/^#\s*(\d+)$/)
      const wanted = filters[state.value][1]
      const found = rows.filter(
        (r) =>
          (!wanted || wanted.includes(r.status)) &&
          (!source.value ||
            source.value === (['doctor', 'assessment'].includes(r.source) ? 'auto' : 'user')) &&
          (exact
            ? String(r.id) === exact[1]
            : hits?.has(r.id) ||
              term
                .split(/\s+/)
                .every((word) =>
                  ('#' + r.id + ' ' + r.title + ' ' + (projects.get(r.run) || r.run))
                    .normalize('NFKC')
                    .toLowerCase()
                    .includes(word),
                )),
      )
      if (term && !exact) {
        const rank = (r) => {
          if (term === String(r.id)) return -2
          if (hits?.has(r.id)) return hits.get(r.id)
          const title = (r.title + ' ' + (projects.get(r.run) || r.run)).normalize('NFKC').toLowerCase()
          return title.includes(term) ? -1 : rows.length
        }
        found.sort((a, b) => rank(a) - rank(b))
      }
      // The visible editor remains attached to the version the author actually read.
      if (
        (!openId && selected === 0) ||
        (!openId &&
          search.disabled &&
          detail.querySelector('.fbForm') &&
          !found.some((r) => r.id === selected))
      ) {
        matches = found
        drawList()
        return
      }
      const requested = openId || selected || feedbackSelection
      const target = found.find((r) => r.id === requested) || (openId ? null : found[0])
      if (openId && !target) toast(t('此工作区找不到该反馈', 'Issue not found in this workspace'))
      const reveal = !!openId
      openId = undefined
      matches = found
      selectRow(target, reveal)
    }
    function drawList() {
      const index = matches.findIndex((r) => r.id === selected)
      const offset = pageIndex * pageSize
      const top = results.scrollTop
      const focusKey = results.contains(document.activeElement) && document.activeElement.dataset.issue
      results.innerHTML = matches
        .slice(offset, offset + pageSize)
        .map((r) => {
          const origin =
            r.source === 'doctor'
              ? 'Doctor'
              : r.source === 'pilot'
                ? 'Pilot'
                : r.source === 'assessment'
                  ? t('评估', 'Assessment')
                  : t('手动', 'Manual')
          const project = r.run === 'global' ? '' : projects.get(r.run) || r.run
          const source = project || (r.source !== 'manual' ? origin : '')
          return `<button type="button" class="fbRow" data-issue="${r.id}" aria-current="${r.id === selected}" title="${esc([r.title, origin, project].filter(Boolean).join(`\n`))}">
          <b>${esc(r.title)}</b>
          <span><span class="fbNumber">#${r.id}</span><span class="fbStatus" data-state="${esc(r.status)}">${esc(status[r.status] || '')}</span>${source ? '<small title="' + esc([origin, project].filter(Boolean).join(`\n`)) + '">' + esc(source) + '</small>' : ''}${feedbackDrafts.has(r.id) ? `<em>${t('草稿', 'Draft')}</em>` : ''}</span>
        </button>`
        })
        .join('')
      if (!matches.length)
        results.textContent =
          !rows.length && !search.value.trim()
            ? t('此工作区的反馈库中暂无记录', 'No feedback in this workspace yet')
            : t('没有匹配的反馈', 'No matching feedback')
      results.scrollTop = top
      if (focusKey) results.querySelector(`[data-issue="${focusKey}"]`)?.focus({ preventScroll: true })
      pager.hidden = matches.length <= pageSize
      pager.querySelector('output').textContent = `${pageIndex + 1} / ${Math.ceil(matches.length / pageSize)}`
      pager.querySelector('[data-older-page]').disabled = !pageIndex
      pager.querySelector('[data-newer-page]').disabled = offset + pageSize >= matches.length
      navBar.hidden = selected == null
      navBar.querySelector('b').textContent = selected ? '#' + selected : t('新建反馈', 'New issue')
      const previous = navBar.querySelector('[data-previous]')
      const next = navBar.querySelector('[data-next]')
      const multiple = index >= 0 && matches.length > 1
      navBar.querySelector('.fbCount').textContent = multiple ? `${index + 1} / ${matches.length}` : ''
      previous.hidden = next.hidden = !multiple
      previous.disabled = index <= 0
      next.disabled = index < 0 || index >= matches.length - 1
    }
    function selectRow(row, reveal = false) {
      const changed = selected !== row?.id
      if (changed) {
        activeCard = null
        quick.choose(null)
      }
      if (changed) remember()
      if (!row) {
        ++ticket
        selected = null
        lock(false)
        detailStamp = null
        detail.replaceChildren()
        list.classList.remove('fbReading')
        pageIndex = 0
        drawList()
        return
      }
      selected = feedbackSelection = row.id
      const oldPage = pageIndex
      pageIndex = Math.floor(matches.indexOf(row) / pageSize)
      if (reveal) {
        list.classList.add('fbReading')
        if (!page.hidden) write(row.id)
      }
      if (detail.querySelector('.fbForm')) lock(!!detail.clientHeight)
      drawList()
      if (oldPage !== pageIndex) results.scrollTop = 0
      if (changed || reveal)
        results.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' })
      const editor = detail.querySelector('.fbForm')
      if (!changed && detailStamp === stamp(row) && (editor || !reveal || row.source !== 'doctor')) return
      if (!changed && editor) {
        markStale(editor)
        return
      }
      if (!changed) remember()
      lock(false)
      detailStamp = stamp(row)
      showDetail(row, detail)
    }
    results.onclick = (event) => {
      const entry = event.target.closest('[data-issue]')
      if (!entry || sending) return
      selectRow(
        matches.find((r) => String(r.id) === entry.dataset.issue),
        true,
      )
      detail.focus({ preventScroll: true })
    }
    results.onkeydown = (event) => {
      if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key) || event.isComposing) return
      event.preventDefault()
      const index = matches.findIndex((r) => String(r.id) === event.target.dataset.issue)
      const next =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? matches.length - 1
            : index + (event.key === 'ArrowUp' ? -1 : 1)
      if (matches[next]) {
        selectRow(matches[next])
        results.querySelector('[aria-current="true"]')?.focus({ preventScroll: true })
      }
    }
    function step(delta) {
      const index = matches.findIndex((r) => r.id === selected)
      if (index >= 0 && matches[index + delta]) selectRow(matches[index + delta], true)
    }
    navBar.querySelector('[data-previous]').onclick = () => step(-1)
    navBar.querySelector('[data-next]').onclick = () => step(1)
    navBar.querySelector('[data-index]').onclick = () => {
      remember()
      if (selected === 0) selectRow(matches.find((r) => r.id === feedbackSelection) || matches[0])
      list.classList.remove('fbReading')
      if (!page.hidden) write()
      lock(false)
      results.querySelector('[aria-current="true"]')?.focus({ preventScroll: true })
    }
    pager.querySelector('[data-older-page]').onclick = () => selectRow(matches[(pageIndex - 1) * pageSize])
    pager.querySelector('[data-newer-page]').onclick = () => selectRow(matches[(pageIndex + 1) * pageSize])
    let timer,
      version = 0,
      lastRead = Date.now()
    search.maxLength = 256
    const refresh = (immediate) => {
      if (!list.isConnected) return
      const id = ++version
      clearTimeout(timer)
      if (!immediate) filter()
      const term = search.value.trim()
      timer = setTimeout(
        async () => {
          try {
            const updated = await get()
            const hits =
              term && !/^#\s*\d+$/.test(term.normalize('NFKC')) ? await post(base, { search: term }) : []
            if (!list.isConnected || id !== version) return
            lastRead = Date.now()
            rows = updated
            filter(new Map(hits.map((r, i) => [r.id, i])))
          } catch {
            /* retain the last successful view */
          }
        },
        immediate ? 0 : 240,
      )
    }
    newButton.disabled = false
    jump = (id) => {
      if (sending) return
      remember()
      openId = id
      search.value = source.value = ''
      state.value = '0'
      refresh(true)
    }
    refreshFeedback = (event) => {
      if (event && Date.now() - lastRead < 5000) return
      refresh(true)
    }
    search.oninput =
      state.onchange =
      source.onchange =
        () => {
          list.classList.remove('fbReading')
          results.scrollTop = 0
          refresh(false)
        }
    filter()
    if (queued) {
      const card = queued
      queued = null
      create(card)
    } else if (manual) {
      manual = false
      create()
    }
  }

  return { open, openNew, navigate, button, take: quick.take }
}
