import { t } from './i18n.js'

const reasons = {
  busy: t('对话仍在处理中', 'Chat in progress'),
  running: t('请先暂停项目', 'Pause the project first'),
  unavailable: t('不可用或无权限', 'Unavailable or read-only'),
}
const count = (n, zh, one, many) => n.toLocaleString() + t(zh, n === 1 ? one : many)
const chats = (n) => count(n, ' 个对话', ' chat', ' chats')
const messages = (n) => count(n, ' 条消息', ' message', ' messages')

// One compact activity notice covers confirmation and all queued cleanup jobs.
// The panel can be used while the request is in flight. Poll only during work.
let monitor
export function resumeCleanup(services) {
  if (monitor) return monitor
  const { post, ic, toast } = services
  const box = document.createElement('section')
  box.id = 'purgeProgress'
  box.hidden = true
  box.innerHTML = `<button type="button" aria-expanded="true" aria-controls="purgeDetail">
      <span class="spinner"></span><strong></strong>${ic('down', 16)}</button>
    <div id="purgeDetail">
      <progress></progress>
      <div><span role="status"></span><button type="button" hidden>${t('重试', 'Retry')}</button></div>
    </div>`
  document.body.append(box)
  const toggle = box.querySelector('button')
  const title = box.querySelector('strong')
  const detail = box.querySelector('#purgeDetail')
  const meter = detail.querySelector('progress')
  const description = detail.querySelector('span')
  const retry = detail.querySelector('button')
  const fold = (closed) => {
    detail.hidden = closed
    toggle.setAttribute('aria-expanded', String(!closed))
  }
  toggle.onclick = () => fold(!detail.hidden)
  let pending = 0,
    version = 0,
    timer,
    show,
    failures = '',
    jobs = []
  function render() {
    const failed = jobs.filter((j) => j.phase === 'failed')
    const key = failed.map((j) => j.id).join()
    const active = jobs.find((j) => j.phase === 'cleaning' || j.phase === 'checking')
    const item = active || failed[0] || jobs[0]
    if (!item && !pending) {
      clearTimeout(show)
      show = null
      box.hidden = true
      failures = ''
      fold(false)
      return
    }
    const error = item?.phase === 'failed'
    const checking = !item || item.phase === 'checking'
    const label = error
      ? t('清理未完成', 'Cleanup incomplete')
      : checking
        ? t('正在核对记录', 'Checking records')
        : t('正在清理文件', 'Cleaning up files')
    title.textContent = label
    box.classList.toggle('failed', error)
    if (key && key !== failures) fold(false)
    failures = key
    retry.hidden = !error
    const total = item?.total || 0
    meter.hidden = error
    meter.setAttribute('aria-label', label)
    if (total) {
      meter.max = total
      meter.value = item.done
    } else meter.removeAttribute('value')
    const unit =
      item?.unit === 'project'
        ? count(total, ' 个项目', ' project', ' projects')
        : item?.unit === 'chat'
          ? chats(total)
          : count(total, ' 项', ' item', ' items')
    description.textContent = error
      ? t('请检查本机目录权限后重试。', 'Check folder permissions and retry.')
      : total
        ? item.done.toLocaleString() + ' / ' + unit
        : t('准备中…', 'Preparing…')
    if (box.hidden && !show) {
      show = setTimeout(() => {
        box.hidden = false
        show = null
      }, 180)
    }
  }
  async function refresh() {
    clearTimeout(timer)
    const generation = ++version
    try {
      const data = await post('/api/purge', { action: 'status' })
      if (generation !== version) return
      jobs = data.jobs
      render()
    } catch {
      if (generation !== version) return
      if (!box.hidden) description.textContent = t('等待重新连接…', 'Reconnecting…')
    }
    if (pending || jobs.some((item) => item.phase !== 'failed')) {
      timer = setTimeout(refresh, document.hidden ? 2500 : 500)
    }
  }
  retry.onclick = async () => {
    retry.disabled = true
    try {
      for (const item of jobs.filter((j) => j.phase === 'failed')) {
        await post('/api/purge', { action: 'retry', job: item.id })
      }
    } catch (err) {
      toast(err.message)
    } finally {
      retry.disabled = false
      refresh()
    }
  }
  monitor = async (token, project) => {
    pending++
    render()
    const request = post('/api/purge', { action: 'confirm', token })
    refresh()
    try {
      const data = await request
      toast(
        project
          ? t('项目已移除', data.projects.length === 1 ? 'Project removed' : 'Projects removed')
          : t('对话已删除', data.threads.length === 1 ? 'Chat deleted' : 'Chats deleted'),
      )
      return data
    } catch (err) {
      toast(err.message)
      return null
    } finally {
      pending--
      refresh()
    }
  }
  refresh()
  return monitor
}

// Keep the destructive action in a separate native dialog. The server binds the
// preview to its own snapshot. The confirmation never submits IDs or paths.
export async function reviewDeletion({ post, ic, esc, toast }, scope) {
  const project = scope.kind === 'project'
  const batch = scope.allArchived
  const title = project
    ? batch
      ? t('清空项目归档？', 'Clear archived projects?')
      : scope.ids
        ? t('永久删除所选项目？', 'Delete selected projects?')
        : t('永久删除项目？', 'Delete project?')
    : batch
      ? t('清空对话归档？', 'Clear archived chats?')
      : t('永久删除对话？', 'Delete chat?')
  const box = document.createElement('dialog')
  box.id = 'purgeDialog'
  box.setAttribute('aria-labelledby', 'purgeTitle')
  box.setAttribute('aria-describedby', 'purgeDescription purgeNote')
  box.innerHTML = `<div class="purgeHeading">${ic('trash', 21)}<h2 id="purgeTitle">${title}</h2></div>
    <div id="purgeDescription" aria-live="polite"><span class="spinner"></span> ${t('正在检查…', 'Checking…')}</div>
    <div class="purgeItems" hidden></div><p class="purgeNote" id="purgeNote" hidden></p>
    <p role="alert" hidden></p>
    <div class="purgeActions">
      <button type="button" class="secondary" data-purge="cancel" autofocus>${t('取消', 'Cancel')}</button>
      <button type="button" data-purge="confirm" hidden disabled></button>
    </div>`
  document.body.append(box)
  const cancel = box.querySelector('[data-purge=cancel]')
  const confirm = box.querySelector('[data-purge=confirm]')
  const description = box.querySelector('#purgeDescription')
  const items = box.querySelector('.purgeItems')
  const note = box.querySelector('.purgeNote')
  let token = null,
    result = null
  const release = () => {
    if (token) post('/api/purge', { action: 'cancel', token }).catch(() => {})
    token = null
  }
  const closed = new Promise((resolve) => {
    box.onclose = () => {
      release()
      box.remove()
      resolve(result)
    }
  })
  cancel.onclick = () => box.close()
  const fail = (err) => {
    const error = box.querySelector('[role=alert]')
    error.textContent = err.message
    error.hidden = false
    confirm.hidden = true
    cancel.textContent = t('关闭', 'Close')
    cancel.focus()
  }
  confirm.onclick = () => {
    if (!token) return
    // Resolve with the request promise so callers reconcile their own list
    // only after commit, while the modal disappears immediately.
    result = resumeCleanup({ post, ic, esc, toast })(token, project)
    token = null
    box.close()
  }
  box.showModal()
  const line = (item) => {
    const extra = item.blocked
      ? reasons[item.blocked]
      : project
        ? chats(item.chats) + (item.external ? t(' · 保留自选目录', ' · Custom folder kept') : '')
        : messages(item.messages)
    return `<li><div>${esc(item.title)}${project ? `<small>${esc(item.id)}</small>` : ''}</div><span>${extra}</span></li>`
  }
  post('/api/purge', { action: 'preview', ...scope })
    .then((data) => {
      token = data.token
      if (!box.open) return release()
      const targets = data.items
      const n = targets.length
      const tally = project ? count(n, ' 个项目', ' project', ' projects') : chats(n)
      const total = targets.reduce((sum, item) => sum + (project ? item.chats : item.messages), 0)
      const scopeName =
        !project && batch ? (scope.run ? t('当前项目', 'Current project') : t('首页', 'Home')) + ' · ' : ''
      description.textContent = n
        ? scopeName + tally + ' · ' + (project ? chats(total) : messages(total))
        : t('暂无可删除的记录', 'Nothing can be deleted')
      items.innerHTML =
        `<ul>${targets.map(line).join('')}</ul>` +
        (data.skipped.length
          ? `<h3>${t('将保留', 'Kept')}</h3><ul>${data.skipped.map(line).join('')}</ul>`
          : '')
      items.hidden = !items.textContent
      if (!n) {
        cancel.textContent = t('关闭', 'Close')
        return
      }
      const notes = []
      if (project) {
        if (targets.some((v) => !v.external))
          notes.push(
            t(
              '将删除所列本地项目的工程文件、运行记录和关联对话。',
              'This deletes the files, run history and chats of each local project listed above.',
            ),
          )
        if (targets.some((v) => v.external))
          notes.push(
            t(
              '自选目录中的文件全部保留，仅移除项目登记和关联对话。',
              'Custom folders keep all files. Only their project listings and linked chats are removed.',
            ),
          )
        notes.push(t('外部原件和共享文献会保留。', 'External originals and shared papers are kept.'))
      } else {
        notes.push(
          t(
            '将删除所列对话的消息和专属附件，保留项目与其他对话。',
            'Messages and unshared attachments will be deleted. Projects and other chats stay intact.',
          ),
        )
        if (targets.some((v) => v.legacy))
          notes.push(t('原项目的运行日志会保留。', 'The original project log is retained.'))
      }
      notes.push(t('此操作无法撤销。', 'This cannot be undone.'))
      note.textContent = notes.join(t('', ' '))
      note.hidden = false
      confirm.textContent =
        batch || scope.ids ? t('永久删除 ', 'Delete ') + tally : t('永久删除', 'Delete permanently')
      confirm.hidden = confirm.disabled = false
    })
    .catch((err) => {
      if (!box.open) return
      description.textContent = t('未能读取删除预览。', 'Could not load the deletion preview.')
      fail(err)
    })
  return closed
}
