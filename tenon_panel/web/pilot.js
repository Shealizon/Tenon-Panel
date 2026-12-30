import { apiFetch, metaLine, language, t as tr, systemMessage, credentialIssue } from './i18n.js'
import {
  attachmentMenu,
  actionMenu,
  creationArrow,
  libraryFile,
  fileError,
  fileLimit,
  fileButton,
  readFiles,
  formats,
  isPDF,
  parsePDF,
  sourceChoice,
  switchSource,
} from './studio.js'
import { suggestions } from './suggestions.js'
import { presetOrigin } from './library.js'
import { accountLabel, pathName, runElapsed, runModes, time } from './model.js'
import { mathText, prepareMath } from './math.js'
import {
  fold,
  words,
  marker,
  searchSnippet,
  mathExcerpt,
  followResult,
  focusRow,
  matches,
  formulaMatch,
} from './search.js'
import { installArchive, showPassage } from './projects.js'
import { installFeedback } from './feedback.js'
import { enableQuoting, readerSelection, showQuote, updateHistory } from './quotes.js'

const pending = (r) => r && ['queued', 'thinking', 'searching', 'streaming', 'preparing'].includes(r.status)
const modes = {
  project: tr('本项目', 'This project'),
  projects: tr('全部项目', 'All projects'),
  presets: tr('预设', 'Presets'),
  mathlib: 'Mathlib',
  system_mathlib: tr('本机 Mathlib', 'Local Mathlib'),
}
const projectDialogs = ['export', 'doctor', 'summary', 'compare', 'info', 'edit', 'copy']
const actionNames = {
  summary: tr('运行报告', 'Run report'),
  compare: tr('对比项目', 'Compare projects'),
  info: tr('项目信息', 'Project details'),
  edit: tr('编辑委托', 'Edit task'),
  copy: tr('以此新建', 'New from this'),
  create: tr('创建项目', 'Create project'),
  pause: tr('立即暂停', 'Pause now'),
  drain: tr('交接后暂停', 'Pause after handoff'),
  resume: tr('开始 / 继续证明', 'Start or resume proof'),
  stop: tr('终止运行', 'Stop run'),
  mode: tr('更换运行模式', 'Change run mode'),
  concurrency: tr('调整模型并发', 'Adjust model slots'),
  lean_concurrency: tr('调整 Lean 并发', 'Adjust Lean slots'),
  budget: tr('调整预算', 'Adjust budget'),
  navigate: tr('前往', 'Go to'),
  export: tr('导出', 'Export'),
  settings: tr('打开设置', 'Open settings'),
  amend: tr('修订委托', 'Revise task'),
  references: tr('参考资料', 'References'),
  preset_audit: tr('核验 Lean 预设', 'Verify a Lean preset'),
  preset: tr('整理为 Lean 预设', 'Create a Lean preset'),
  guide: tr('提交规划建议', 'Submit planning suggestion'),
  doctor: tr('检查工程', 'Check project'),
  rename: tr('修改项目名称', 'Rename project'),
  archive: tr('归档', 'Archive'),
  favorite: tr('收藏', 'Favorite'),
}
const limits = {
  max_turns: tr('请求上限', 'Request limit'),
  min_remaining_percent: tr('订阅保留 %', 'Reserve %'),
  max_responses: tr('响应上限', 'Response limit'),
  max_tokens: tr('Token 上限', 'Token limit'),
  max_api_cents: tr('API 费用上限', 'API cost limit'),
}
const budgetValue = (k, n) =>
  k === 'max_api_cents'
    ? '¥' + (n / 100).toFixed(2)
    : n.toLocaleString() + (k === 'min_remaining_percent' ? '%' : '')
// Drafts restored from the shelf retain only the internal alias and source metadata.
const attachmentName = (f) =>
  f.pdf
    ? f.name
    : f.original || (f.shelf?.fmt === 'pdf' && f.shelf.raw ? f.name.replace(/(\.pdf)\.txt$/i, '$1') : f.name)

const pages = {
  tree: tr('证明', 'Proof'),
  goals: tr('形式化目标', 'Goals'),
  source: tr('提交委托', 'Request'),
  result: tr('交付', 'Delivery'),
  journal: tr('运行日志', 'Logs'),
  pick: tr('选择项目', 'Select project'),
  library: tr('Lean 库', 'Lean library'),
  presets: tr('Lean 预设', 'Lean preset'),
  home: tr('首页', 'Home'),
  report: tr('核验详情', 'Verification'),
  replay: tr('回放', 'Replay'),
  settings: tr('设置', 'Settings'),
  references: tr('参考资料', 'References'),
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
    const action = { 补充: 'Add', 补齐: 'Add', 添加: 'Add', 查找: 'Find', 下载: 'Download' }[paper[1]]
    const numeral = count.replace(/\s*篇$/, '')
    const n =
      { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 }[numeral] ||
      Number(numeral)
    return [
      tr(
        paper[1] + count + '论文',
        n ? `${action} ${n} ${n === 1 ? 'paper' : 'papers'}` : `${action} papers`,
      ),
    ]
  }
  if (project) return []
  const result = (m) =>
    /定理|命题|引理|猜想|不等式|反例|证得|结论|theorem|conjecture|counterexample/i.test(m.text) &&
    !/(?:无法|没有|未能|尚未)(?:确认|查到|找到|检索)|[？?]\s*$/.test(m.text)
  const recent = messages
    .slice(-5, -1)
    .some((m) =>
      m.role === 'user' ? /形式化|生成委托|\bformalize\b|\bdraft a task\b/i.test(m.text) : result(m),
    )
  if (result(last) && !recent)
    return [tr('形式化这个结论', 'Formalize this result'), tr('分析证明路线', 'Analyze the proof')]
  return prior?.files?.length
    ? [tr('提取主要定理', 'Extract main theorems'), tr('推荐证明范围', 'Suggest a scope')]
    : []
}
async function withPhotos(existing, files) {
  if (existing.length + files.length > 4) throw new Error(tr('最多添加 4 张图片', 'Add up to 4 images'))
  const photos = [...existing]
  for (const file of files) {
    if (!isImage(file) || file.size > 16 * 1024 * 1024)
      throw new Error(
        tr('请选择 16 MiB 内的 PNG、JPEG 或 WebP 图片', 'Choose a PNG, JPEG or WebP image up to 16 MiB'),
      )
    const image = await createImageBitmap(file).catch(() => {
      throw new Error(tr('无法读取图片', 'Cannot read this image'))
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
        if (!data) throw new Error(tr('无法转换图片', 'Cannot convert this image'))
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

export function installPilot({
  canPurge,
  park,
  addLanguageSwitch,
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
  rememberSheet,
  togglePanel,
  select,
  projectName,
  projectStatus,
  nodeStatus,
  statementBody,
  proofDistribution,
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
    ['history', 'chatHistory', tr('历史对话', 'Chat history')],
    ['start', 'chatNew', tr('新对话', 'New chat')],
    ['preferences', 'settings', tr('设置', 'Settings')],
    ['search', 'search', tr('搜索结论', 'Search results')],
  ]
    .map(
      ([op, glyph, label]) =>
        `<button type="button" ${['preferences', 'search'].includes(op) ? 'class="panelLink"' : ''} data-pilot="${op}" title="${label}" aria-label="${label}">${ic(glyph, 18)}${['preferences', 'search'].includes(op) ? '<span>' + (op === 'search' ? tr('搜索结论', 'Search') : label) + '</span>' : ''}</button>`,
    )
    .join('')
  const feedback =
    view().connections && !view().preview
      ? installFeedback({
          toolbar,
          ic,
          esc,
          post,
          previewImage,
          view,
          toast,
          park,
        })
      : null
  const historyButton = toolbar.querySelector('[data-pilot=history]')
  const newButton = toolbar.querySelector('[data-pilot=start]')
  const preferencesButton = toolbar.querySelector('[data-pilot=preferences]')
  preferencesButton.setAttribute('aria-haspopup', 'dialog')
  if (feedback) {
    preferencesButton.title += tr('\n右键快速反馈', '\nRight-click to capture feedback')
    preferencesButton.oncontextmenu = (e) => {
      e.preventDefault()
      feedback.take()
    }
  }
  // Keep the browser from collapsing a selection before the settings dialog opens.
  preferencesButton.onmousedown = (event) => {
    if ((event.button === 2 && feedback) || (event.button === 0 && readerSelection())) event.preventDefault()
  }
  const historyPanel = document.createElement('div')
  historyPanel.id = 'pilotHistory'
  historyPanel.popover = 'auto'
  historyPanel.setAttribute('role', 'dialog')
  historyPanel.setAttribute('aria-label', tr('历史对话', 'Chat history'))
  document.body.append(historyPanel)
  historyButton.popoverTargetElement = historyPanel
  historyButton.setAttribute('aria-haspopup', 'dialog')
  const modal = document.createElement('dialog')
  modal.className = 'spaceModal'
  modal.id = 'pilotModal'
  modal.setAttribute('aria-labelledby', 'pilotTitle')
  document.body.append(modal)
  modal.addEventListener('close', () => {
    if (!modal.open) preferencesButton.setAttribute('aria-expanded', 'false')
  })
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
    draftSlots = new Map(),
    threads = new Map(),
    older = new Map(),
    attached = new Map()
  // Blank drafts live only in this tab. A slot is never a server thread ID.
  const draftKey = () => current?.thread.id || slots(current?.draft_scope)[0]
  const saved = (key, value) => {
    try {
      const id = 'tenon.pilot.' + key
      if (value === undefined) return JSON.parse(sessionStorage.getItem(id))
      if (value === null) sessionStorage.removeItem(id)
      else sessionStorage.setItem(id, JSON.stringify(value))
      return true
    } catch {
      /* Session storage can be unavailable in private windows. */
    }
  }
  // Keep different accounts' drafts independent even if each opens the same
  // thread. Deleting the thread clears every entry via forgetDeleted().
  function draftEntries(key) {
    const stored = saved('draft.' + key)
    // Preserve pre-scope text even if the user writes a new draft before deciding.
    if (typeof stored === 'string') return { legacy: stored }
    return stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {}
  }
  // Keep the original key as the first slot when upgrading a single draft.
  function slotIndex(base) {
    if (!draftSlots.has(base)) draftSlots.set(base, saved('slots.' + base) || {})
    return draftSlots.get(base)
  }
  function slots(scope) {
    const base = context || 'home'
    return (scope && slotIndex(base)[scope]) || [base]
  }
  const hasContent = (d) =>
    d.text ||
    d.quotes.length ||
    d.claims.length ||
    d.files.length ||
    d.images.length ||
    d.missing.length ||
    d.restoring?.length
  function localDraft(key, scope) {
    const live = drafts.get(key)
    if (live?.scope !== scope) return draftEntries(key)[scope]
    if (live.reading || hasContent(live)) return live
  }
  function selectDraft(scope, key) {
    const base = context || 'home'
    const index = slotIndex(base)
    const remaining = slots(scope).filter((k) => k !== key && localDraft(k, scope))
    index[scope] = [key, ...remaining]
    saved('slots.' + base, index)
  }
  function storeDraft({ key, scope }, data, reclaim = false) {
    if (!scope || scope.startsWith('legacy:')) return
    const entries = draftEntries(key)
    if (data) entries[scope] = data
    else delete entries[scope]
    if (reclaim) delete entries.legacy
    return saved('draft.' + key, Object.keys(entries).length ? entries : null)
  }
  // Never save raw documents, image data, paths or upload receipts in the tab.
  function saveDraft(d = draft(), reclaim = false) {
    if (d.edit || drafts.get(d.key) !== d) return
    const { text, quotes, claims, revision, missing } = d
    const files = d.restoring || d.files.map(({ name, shelf }) => (shelf ? { name, shelf } : null))
    const photos = d.images.length
    return storeDraft(
      d,
      hasContent(d) ? { text, quotes, claims, revision, files, photos, missing } : null,
      reclaim,
    )
  }
  function recoverDraft() {
    const d = draft()
    if (!current?.draft_scope || !d.legacy || d.reading || d.edit || busy || pending(current)) return
    const run = context,
      thread = current.thread.id,
      input = $('ownerText'),
      account = view().run?.models?.next_account,
      text = d.text
    const place = [run && projectName(view().run), current.thread.title, accountLabel(account)]
    const old = draftEntries(d.key).legacy
    const restore = typeof old === 'string' && old
    const action = !restore
      ? tr('清除旧引用', 'Clear old quotes')
      : text
        ? tr('确认并追加', 'Confirm and append')
        : tr('确认恢复文字', 'Confirm and restore')
    const canRestore = !account?.endsWith(':out')
    popup(
      tr('核对旧草稿', 'Review older draft'),
      `<strong>${metaLine(place)}</strong>
      <p>${
        !canRestore
          ? tr('请先连接原账号。', 'Connect the original account first.')
          : restore
            ? tr(
                '旧版未记录账号。请确认工作区、账号和对话均与原稿一致。',
                'The earlier version did not record an account. Confirm this is the same workspace, account and chat.',
              )
            : tr(
                '旧稿仅有引用。请确认是原工作区、账号和对话。',
                'Only quotes remain. Confirm this is the same workspace, account and chat.',
              )
      }</p>
      <small>${tr('原有引用和附件需重新选择。', 'Reselect previous quotes and attachments.')}</small>`,
      canRestore ? btn('dismiss', tr('取消', 'Cancel')) + btn('recoverText', action, '', '', 'primary') : '',
    )
    if (!canRestore) return
    const accept = modal.querySelector('[data-pilot=recoverText]')
    accept.onclick = async () => {
      accept.disabled = true
      try {
        const fresh = await api('read', run, { thread })
        if (!modal.open || !accept.isConnected) return
        if (
          !active() ||
          run !== runKey() ||
          input !== $('ownerText') ||
          d !== draft() ||
          d.reading ||
          busy ||
          pending(fresh) ||
          fresh.thread.id !== thread ||
          fresh.thread.run !== run ||
          fresh.draft_scope !== d.scope ||
          text !== d.text ||
          old !== draftEntries(d.key).legacy
        ) {
          modal.close()
          toast(tr('对话或账号已变更，请重新核对', 'Chat or account changed. Review again.'))
          if (active()) load().catch(fail)
          return
        }
        const combined = restore ? [text, old].filter(Boolean).join('\n') : text
        if (combined.length > input.maxLength)
          throw new Error(tr('追加后过长，请先缩短当前草稿', 'Shorten the current draft before appending.'))
        d.text = combined
        if (!saveDraft(d, true)) {
          d.text = text
          throw new Error(tr('暂时无法保存，旧稿已保留', 'Cannot save. The older draft is still available.'))
        }
        saved('quotes.' + d.key, null)
        d.legacy = false
        d.nonce = ''
        modal.close()
        input.value = d.text
        clips()
        fit()
        input.focus()
      } catch (e) {
        if (modal.open && accept.isConnected) fail(e)
      } finally {
        accept.disabled = false
      }
    }
  }
  function checkClaims(d) {
    if (!d.claims.length) return
    const { run, f } = view()
    d.claims = d.claims.filter(({ key, label }) => {
      const node = f?.nodes.get(key)
      if (d.revision === (run?.revision ?? 1) && node && !node.archived && !node.group && !node.reused)
        return true
      d.missing.push({ kind: 'claim', key, label })
      return false
    })
  }
  async function restoreFiles(d) {
    d.reading = tr('恢复附件…', 'Restoring attachments…')
    const missing = []
    for (const ref of d.restoring) {
      if (drafts.get(d.key) !== d) return
      try {
        d.files.push(await libraryFile(ref.shelf, ref.name, { draft: true }))
      } catch {
        missing.push({ kind: 'shelf', label: ref.name, source: ref.shelf.name })
      }
    }
    d.missing.push(...missing)
    d.restoring = null
    d.reading = ''
    saveDraft(d)
    if (active() && d === draft()) {
      clips()
      fit()
    }
  }
  const draft = () => {
    const key = draftKey()
    const scope = current && (current.draft_scope || 'legacy:' + (context || '') + ':' + key)
    const prior = drafts.get(key)
    if (prior && (!scope || prior.scope === scope)) return prior
    const entries = draftEntries(key)
    const data = (scope && entries[scope]) || {}
    const d = {
      key,
      scope,
      // Old blank home drafts have no project or thread identity at all.
      legacy: !!(
        current?.draft_scope &&
        current.thread.run === context &&
        (context || current.thread.id) &&
        ((typeof entries.legacy === 'string' && entries.legacy) || saved('quotes.' + key)?.length)
      ),
      files: [],
      images: [],
      text: data.text || '',
      claims: data.claims || [],
      revision: data.revision,
      missing: data.missing || [],
      quotes: data.quotes || [],
    }
    drafts.set(key, d)
    for (let i = 0; i < (data.photos || 0); i++) d.missing.push({ kind: 'photo', label: tr('图片', 'Image') })
    for (const ref of data.files || [])
      if (!ref?.shelf) d.missing.push({ kind: 'local', label: tr('本地文件', 'Local file') })
    const refs = data.files?.filter((file) => file?.shelf)
    if (refs?.length) {
      d.restoring = refs
      restoreFiles(d)
    }
    return d
  }
  function remember(run, key) {
    if (key == null) threads.delete(run)
    else threads.set(run, key)
    saved('thread.' + run, key)
  }
  const apiThread = (action, fields = {}) => api(action, context, { thread: current?.thread.id, ...fields })
  const archive = installArchive({ ic, esc, btn, apiThread, poll, sync, operation, projectStatus })
  const fail = (e) => {
    if (modal.open) modal.querySelector('.spaceError').textContent = e.message
    else if (active()) $('ownerError').textContent = e.message
    else toast(e.message)
  }
  function popup(title, html, foot = '') {
    ++modalRev
    modal.innerHTML = `<div class="spaceHead"><h2 id="pilotTitle">${esc(title)}</h2>${icon('dismiss', 'close', tr('关闭', 'Close'))}</div>
      <div class="spaceBody">${html}</div><p class="spaceError" role="alert"></p>${foot ? `<div class="spaceFoot">${foot}</div>` : ''}`
    if (!modal.open) modal.showModal()
  }
  function composition(home) {
    return `<div id="ownerList" role="log" aria-label="${tr('对话', 'Chat')}"><div id="ownerHistory"></div>
      <div id="pilotStream"></div><div id="ownerDecisions"></div></div>
      <div id="pilotSuggestions"></div>
      <div id="ownerError" role="alert"></div>
      <div class="ownerCompose"><div id="ownerComposeBox">
        <div id="ownerClips"></div>
        <div class="ownerTools"><input id="ownerFiles" type="file" accept="${[...formats, ...imageFormats].join(',')}" multiple hidden>
          ${icon('attach', 'attach', tr('添加文件', 'Add files'), 'id="ownerAttach"')}
          <textarea id="ownerText" aria-label="${tr('发送给对话助手', 'Send to Pilot')}" rows="1" maxlength="20000" placeholder="${home ? tr('输入问题或拖入论文…', 'Ask Pilot or drop a paper…') : tr('询问助手…', 'Ask Pilot…')}"></textarea>
          <button id="focusEditor" type="button" class="icon" aria-expanded="false" aria-label="${tr('展开编辑', 'Expand editor')}" title="${tr('展开编辑', 'Expand editor')}">${ic('expandEditor', 17)}</button>
          ${btn('send', '', 'send', `id="sendOwner" title="${tr('Enter 发送，Shift + Enter 换行', 'Enter to send, Shift + Enter for a new line')}" aria-label="${tr('发送', 'Send')}"`, '')}
        </div>
      </div><small id="ownerMode"></small></div>`
  }
  function home(fresh = false) {
    // Only an explicit transition from a project starts a blank home thread.
    // Polling, navigation through history and reloads retain their selection.
    if (fresh) {
      remember('', '')
      saved('promptRotation', (saved('promptRotation') || 0) + 1 + Math.floor(Math.random() * 12))
      current = null
      direct = null
      busy = false
      ++requests
    }
    replyBadges()
    if (!$('pilotHome')) {
      toolbar.prepend(historyButton, newButton)
      set(
        'stage',
        `<section id="pilotHome" class="pilotLanding">
        <div class="pilotGreeting"><h1>${tr('今天想研究什么？', 'What would you like to research today?')}</h1></div>
        <div id="homePrompts" role="group" aria-label="${tr('推荐输入', 'Suggested prompts')}"></div>
        ${composition(true)}
        <div id="pilotRecent"></div>
      </section>`,
      )
      init()
      view().collections?.load()
    }
    refreshHome()
  }
  window.addEventListener('tenon:examples', () => refreshHome())
  function refreshHome() {
    if (!$('pilotRecent')) return
    const state = view()
    const examples = state.collections?.examples?.()
    const list = state.index
      .filter((r) => !r.archived)
      .sort((a, b) => (b.updated || b.created || '').localeCompare(a.updated || a.created || ''))
      .slice(0, 5)
    const prompts = suggestions(
      state.index,
      examples,
      projectName,
      tr,
      state.collections?.groupName,
      saved('promptRotation') || 0,
    )
    const buttons = prompts.map(({ label, value, draft, runs }) => {
      const action = draft ? tr('填入输入框', 'Insert draft') : tr('发送给对话助手', 'Send to Pilot')
      const titles = runs.map((id) => projectName(state.index.find((r) => r.id === id)))
      return `<button type="button" data-pilot="${draft ? 'fillPrompt' : 'prompt'}" data-answer="${esc(value)}" data-runs="${esc(runs.join(' '))}" aria-label="${esc(action + ' ' + label)}" title="${esc([action, ...titles].join(' '))}">${esc(label)}</button>`
    })
    set('homePrompts', buttons.join(''))
    const shortcut = state.collections
      ? `<button type="button" class="subtle" data-tg="examples">${tr('示例项目', 'Examples')}</button>`
      : ''
    const folded = saved('recentFold') === true
    const suffixes = list.length ? state.projects?.projectSuffixes() : null
    const recentToggle =
      list.length > 0
        ? btn(
            'toggleRecent',
            folded ? tr('展开', 'Expand') : tr('收起', 'Collapse'),
            folded ? 'down' : 'up',
            `aria-expanded="${!folded}" aria-controls="homeRecentRows"`,
            'subtle',
          )
        : ''
    const recentReceipt = created.get('')?.at(-1)
    if (recentReceipt && list.some((r) => r.id === recentReceipt.id)) created.delete('')
    const pendingReceipt = created.has('') ? receiptLink(recentReceipt) : ''
    set(
      'pilotRecent',
      pendingReceipt +
        (list.length
          ? `<div class="psHead"><b>${tr('最近项目', 'Recent projects')}</b><div>${recentToggle}${shortcut}${btn('projects', tr('全部项目', 'All projects'), 'next')}</div></div><div id="homeRecentRows" class="recentRows" ${folded ? 'hidden' : ''}>${list.map((r) => state.projectRow(r, { suffixes })).join('')}</div>`
          : shortcut),
    )
    $('pilotHome').style.setProperty('--recent-count', folded ? 0 : Math.min(3, list.length))
    state.projects?.syncMenu?.()
    updatePromptVisibility()
  }
  function updatePromptVisibility() {
    const box = $('homePrompts')
    if (!box) return
    const d = draft()
    box.hidden = !!(
      busy ||
      !current ||
      pending(current) ||
      current.messages.length ||
      d.reading ||
      hasContent(d) ||
      d.kept?.length
    )
  }
  function mount() {
    if (!$('pilotPanel')) {
      set(
        'sheetBody',
        `<div id="pilotPanel"><div class="pilotIntro" id="projectIntro"></div>${composition(false)}</div>`,
      )
      $('assistantTools').classList.add('pilotActions')
      $('assistantTools').append(historyButton, newButton)
      init()
    } else updateSuggestions()
    taskHeading()
  }
  // Continue a list only at a real line boundary. Selections, composition,
  // decimals and fenced code are left to the native text editor.
  function numberedLine(el) {
    const end = el.selectionEnd
    if (el.selectionStart !== end || (end < el.value.length && el.value[end] !== '\n')) return
    const before = el.value.slice(0, end)
    const start = before.lastIndexOf('\n') + 1
    const m = /^([ \t]*)(\d{1,9})([.．、])([ \t]*)(.*)$/.exec(before.slice(start))
    if (!m || (!m[4] && /^\d/.test(m[5]))) return
    let fence = ''
    for (const line of before.slice(0, start).split('\n')) {
      const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
      if (!mark) continue
      if (!fence) fence = mark
      else if (mark.startsWith(fence)) fence = ''
    }
    if (fence) return
    const empty =
      !m[5].trim() &&
      (m[4] ||
        (start > 0 &&
          /^\s*\d+[.．、]/.test(
            before
              .slice(0, start - 1)
              .split('\n')
              .at(-1),
          )))
    return empty
      ? { start, text: '' }
      : { start: end, text: '\n' + m[1] + (Number(m[2]) + 1) + m[3] + (m[4] || ' ') }
  }
  function continueList(event, el) {
    const line = numberedLine(el)
    if (!line) return false
    event.preventDefault()
    const end = el.selectionEnd
    const prior = el.value
    if (el.value.length - (end - line.start) + line.text.length > el.maxLength) return true
    el.setSelectionRange(line.start, end)
    // Keep a newline and its number in a single native undo transaction.
    if (!document.execCommand?.(line.text ? 'insertText' : 'delete', false, line.text)) {
      el.setRangeText(line.text, line.start, end, 'end')
      el.dispatchEvent(new Event('input', { bubbles: true }))
    }
    // Some native editors group insertText with all preceding typing.
    // Keep only the boundary of the last generated edit until the next input.
    return { before: prior, after: el.value, from: line.start, at: end, next: el.selectionEnd, undone: false }
  }
  function editorControls(el, frame) {
    const toggle = $('focusEditor')
    let expanded = false,
      animation,
      prior,
      step
    el.addEventListener('input', () => {
      step = null
    })
    function listBreak(e) {
      const result = continueList(e, el)
      if (result && result !== true) step = result
      return !!result
    }
    function history(redo) {
      const last = step
      if (!last || last.undone !== redo || el.value !== (redo ? last.before : last.after)) return false
      const [source, target, text] = redo
        ? [last.at, last.next, last.after]
        : [last.next, last.at, last.before]
      el.setRangeText(text.slice(last.from, target), last.from, source, 'end')
      el.dispatchEvent(new Event('input', { bubbles: true }))
      last.undone = !redo
      step = last
      return true
    }
    function expand(show) {
      const from = el.selectionStart,
        to = el.selectionEnd,
        direction = el.selectionDirection
      const top = el.scrollTop
      const height = el.getBoundingClientRect().height
      animation?.cancel()
      if (show) prior = { top, from, to, value: el.value }
      expanded = show
      frame.classList.toggle('writingTall', show)
      toggle.setAttribute('aria-expanded', String(show))
      toggle.title = show ? tr('收起编辑', 'Collapse editor') : tr('展开编辑', 'Expand editor')
      toggle.setAttribute('aria-label', toggle.title)
      toggle.innerHTML = ic(show ? 'shrinkEditor' : 'expandEditor', 17)
      fit()
      const endHeight = el.getBoundingClientRect().height
      el.focus({ preventScroll: true })
      el.setSelectionRange(from, to, direction)
      const target =
        !show && prior?.value === el.value && prior.from === from && prior.to === to
          ? prior.top
          : to === el.value.length
            ? Infinity
            : top
      if (!show) prior = null
      const restore = () => {
        if (el.selectionEnd === to && el.selectionStart === from)
          el.scrollTop = Math.min(target, el.scrollHeight)
      }
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches && Math.abs(height - endHeight) > 1) {
        animation = el.animate([{ height: height + 'px' }, { height: endHeight + 'px' }], {
          duration: 230,
          easing: 'cubic-bezier(.2,.8,.25,1)',
        })
        animation.onfinish = restore
      }
      restore()
    }
    toggle.setAttribute('aria-controls', el.id)
    toggle.onmousedown = (e) => e.preventDefault()
    toggle.onclick = () => expand(!expanded)
    el.onbeforeinput = (e) => {
      if (e.isComposing || !e.cancelable) return
      if (e.inputType === 'insertLineBreak') listBreak(e)
      if (
        (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') &&
        history(e.inputType === 'historyRedo')
      )
        e.preventDefault()
    }
    el.onkeydown = (e) => {
      if (e.isComposing || e.keyCode === 229) return
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'z' && history(e.shiftKey)) {
        e.preventDefault()
        return
      }
      if (e.key === 'Escape' && expanded) {
        e.preventDefault()
        e.stopPropagation()
        expand(false)
        return
      }
      if (e.key !== 'Enter' || e.repeat) return
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (listBreak(e)) return
        // Editing inside a list item is still editing, never a send shortcut.
        const before = el.value.slice(0, el.selectionStart)
        if (/^[ \t]*\d+[.．、](?!\d)/.test(el.value.slice(before.lastIndexOf('\n') + 1))) return
      }
      if (!e.shiftKey) {
        e.preventDefault()
        if (!pending(current)) $('sendOwner').click()
      }
    }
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
      saveDraft(d)
      fit()
    }
    editorControls(el, frame)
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
            target.alt = tr('图片不可用', 'Image unavailable')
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
    return `<button type="button" data-pilot="enlarge" class="pilotImage" aria-label="${tr('预览图片', 'Preview image')}"><img ${source} alt="${tr('图片', 'Image')}"></button>`
  }
  function pictureStrip(refs, id) {
    return refs?.length ? `<div class="pictureStrip">${refs.map((ref) => photo(ref, id)).join('')}</div>` : ''
  }
  function previewImage(img, gallery = [img]) {
    if (!img.src) return
    const box = document.createElement('dialog')
    box.className = 'pictureZoom'
    box.setAttribute('aria-label', tr('图片预览', 'Image preview'))
    box.innerHTML = `<button aria-label="${tr('关闭', 'Close')}">${ic('close', 20)}</button>`
    const picture = img.cloneNode()
    const frame = document.createElement('div')
    frame.className = 'pictureFrame'
    frame.append(picture)
    box.append(frame)
    picture.onclick = (e) => {
      e.stopPropagation()
      const x = e.offsetX / picture.clientWidth,
        y = e.offsetY / picture.clientHeight
      if (frame.classList.toggle('original')) {
        frame.scrollTo(
          x * picture.clientWidth - frame.clientWidth / 2,
          y * picture.clientHeight - frame.clientHeight / 2,
        )
      }
    }
    if (gallery.length > 1) {
      let index = gallery.indexOf(img)
      const move = (delta) => {
        index = (index + delta + gallery.length) % gallery.length
        frame.classList.remove('original')
        picture.src = gallery[index].src
        picture.alt = gallery[index].alt
        count.textContent = index + 1 + ' / ' + gallery.length
      }
      const count = document.createElement('output')
      box.append(count)
      move(0)
      for (const delta of [-1, 1]) {
        const b = document.createElement('button')
        b.className = 'pictureStep'
        b.setAttribute('aria-label', delta < 0 ? tr('上一张', 'Previous') : tr('下一张', 'Next'))
        b.innerHTML = ic('next', 20)
        b.onclick = (e) => {
          e.stopPropagation()
          move(delta)
        }
        box.append(b)
      }
      box.onkeydown = (e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault()
          move(e.key === 'ArrowRight' ? 1 : -1)
        }
      }
    }
    box.onclick = (e) => {
      if (e.target === box || e.target.closest('button')) box.close()
    }
    box.onclose = () => box.remove()
    document.body.append(box)
    box.showModal()
  }
  function addFiles(files) {
    const incoming = files.filter((f) => !isImage(f))
    if (incoming.length + attachedCount(draft()) > fileLimit)
      return fail(new Error(tr('最多添加 8 个文件。', 'Add up to 8 files.')))
    const message = fileError([...draft().files, ...incoming])
    if (message) return fail(new Error(message))
    return processFiles(files)
  }
  async function processFiles(incoming, index) {
    const d = draft()
    if (d.reading || busy) return
    $('ownerError').textContent = ''
    if (index != null || incoming.some(isPDF) || incoming.some(isImage)) {
      d.reading =
        index != null
          ? tr('读取 TeX…', 'Reading TeX…')
          : incoming.some(isPDF)
            ? tr('提取 PDF 文本…', 'Extracting PDF text…')
            : tr('处理图片…', 'Processing images…')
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
      for (const file of incoming) {
        const kind = isImage(file) ? 'photo' : file.shelf ? 'shelf' : 'local'
        const pos = d.missing.findIndex((m) => m.kind === kind && (kind !== 'shelf' || m.label === file.name))
        if (pos >= 0) d.missing.splice(pos, 1)
      }
      d.files = all
      d.images = images
      d.nonce = ''
      saveDraft(d)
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
  function addQuote(item) {
    const d = draft()
    if (
      d.quotes.some(
        (q) => q.at === item.at && q.kind === item.kind && q.target === item.target && q.quote === item.quote,
      )
    )
      return toast(tr('已引用此段', 'Already quoted'))
    if (d.quotes.length >= 8 || [...d.quotes, item].reduce((n, q) => n + [...q.quote].length, 0) > 12000)
      return toast(tr('最多引用 8 段，共 12,000 字', 'Quote up to 8 passages totaling 12,000 characters'))
    d.quotes.push(item)
    d.nonce = ''
    saveDraft(d)
    requestAnimationFrame(() => {
      if (!active() || draft() !== d) return
      $('ownerClips').scrollTop = $('ownerClips').scrollHeight
      $('ownerText').focus({ preventScroll: true })
    })
  }
  const refreshQuote = enableQuoting({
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
      ? { user: tr('我的消息', 'My message'), pilot: tr('对话助手', 'Pilot'), owner: 'Owner' }[q.role]
      : {
          paper: tr('参考资料 第 ', 'Source Line ') + q.target?.split(':').at(-1) + tr(' 行', ''),
          lean: tr('Lean 代码', 'Lean code'),
          claim: tr('命题陈述', 'Claim'),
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
      aria-label="${tr('查看引用', 'View quote')} ${esc(label)}">${ic('quote', 15)}<small>${esc(label)}</small><b>${preview}</b></button>`
  }
  function previewQuote(q, anchor) {
    if (!q) return toast(tr('未找到原消息', 'Original message not found'))
    const key = current.thread.id
    const html = q.kind === 'lean' ? `<pre><code>${esc(q.quote)}</code></pre>` : studio.renderNote(q.quote)
    showQuote(
      anchor,
      quoteLabel(q),
      html,
      q.at || q.target
        ? async () => {
            if (current?.thread.id !== key) return
            if (q.kind === 'paper') return openSheet('references', q.target, { link: true })
            if (q.kind !== 'message')
              return navigate(
                q.kind === 'lean' && !view().f?.nodes.has(q.target) ? 'block' : 'node',
                q.target,
              )
            try {
              while (current.more && current.messages[0]?.id > q.at) {
                const before = current.messages[0].id
                await olderPage()
                if (!active() || current?.thread.id !== key) return
                if (current.messages[0]?.id === before) break
              }
              const line = $('ownerHistory').querySelector(`[data-message="${q.at}"]`)
              if (!line) return toast(tr('未找到原消息', 'Original message not found'))
              line.scrollIntoView({ block: 'center' })
              line.focus({ preventScroll: true })
              if (!matchMedia('(prefers-reduced-motion:reduce)').matches)
                line.animate([{ backgroundColor: 'var(--soft)' }, { backgroundColor: 'transparent' }], 900)
            } catch (e) {
              fail(e)
            }
          }
        : null,
    )
  }
  function previewClaim(index) {
    const d = draft()
    const { run, f, entities } = view()
    const key = d.claims[index]?.key
    const node = f?.nodes.get(key)
    if (d.revision !== (run?.revision ?? 1) || !node || node.archived || node.group || node.reused)
      return toast(tr('命题已变更，请重新选择', 'Claim changed. Select it again.'))
    const claim = entities.claim(key)
    popup(
      claim.id + ' ' + (claim.fullLabel || claim.label),
      `<small>${esc(nodeStatus(node))}</small>
        ${node.decl ? `<code>${esc(node.decl)}</code>` : ''}
        <div class="chatBody quotePreview">${statementBody(node.statement)}</div>`,
    )
  }
  async function previewFile(index, trigger) {
    const d = draft()
    const file = d.files[index]
    if (!file || trigger.getAttribute('aria-busy')) return
    const valid = () => trigger.isConnected && active() && draft() === d && d.files[index] === file
    trigger.setAttribute('aria-busy', 'true')
    try {
      const f = file.shelf ? await libraryFile(file.shelf, file.name, { preview: true }) : file
      if (!valid()) return
      // Preview position belongs to this draft's original attachment, never the message.
      d.filePositions ??= new WeakMap()
      if (!d.filePositions.has(file)) d.filePositions.set(file, {})
      const position = d.filePositions.get(file)
      const pdf = f.pages && !f.pdf
      if (pdf && (f.origin || (f.shelf?.raw && f.shelf.raw !== f.shelf.digest))) {
        const { previewUpload } = await import('./pdf_reader.js')
        if (!valid()) return
        const read = f.shelf
          ? (args) =>
              post('/api/references', { action: 'read', run: '@library', ...f.shelf, ...args, pdf: true })
          : null
        return await previewUpload(f, {
          ic,
          esc,
          toast,
          trigger,
          read,
          assistant: true,
          position,
        })
      }
      const content = f.content ?? (await readFiles([f]))[0].content
      if (!valid()) return
      popup(
        pdf ? f.original || f.name : f.name,
        pdf
          ? `<small>${tr('仅有提取文本，公式请核对原页', 'Extracted text only. Check formulas in the PDF.')}</small>`
          : '',
      )
      showPassage(modal.querySelector('.spaceBody'), content.split(/\r\n?|\n/), esc, 0, 0, {
        position,
        tex: /\.tex$/i.test(f.name),
      })
    } catch (e) {
      if (valid()) toast(e.message)
    } finally {
      trigger.removeAttribute('aria-busy')
    }
  }
  const attachedCount = (d) => d.files.length + (d.kept?.length || 0)
  function clips() {
    const a = draft()
    fileButton($('ownerAttach'), attachedCount(a))
    const clip = (type, label, i, file) => {
      const claim = type === 'claims'
      const pages = file?.pages && !file.pdf
      const body = `<b>${esc(label)}</b>${pages ? `<small>${file.pages} ${tr('页', file.pages === 1 ? 'page' : 'pages')}</small>` : ''}`
      const preview =
        type === 'kept'
          ? body
          : `<button type="button" class="clipRead" data-pilot="${claim ? 'previewClaim' : 'previewFile'}" data-index="${i}" title="${tr('预览 ', 'Preview ')}${esc(label)}">${body}</button>`
      return `<span>${ic(claim ? 'target' : 'file', 14)}${preview}${file?.pages ? sourceChoice(file, i, esc) : ''}${icon('remove', 'close', tr('移除 ', 'Remove ') + label, `data-clip="${type}" data-index="${i}"`)}</span>`
    }
    set(
      'ownerClips',
      (a.edit
        ? `<span>${ic('pencil', 14)}${tr('正在编辑', 'Editing')}${icon('cancelEdit', 'close', tr('取消编辑', 'Cancel edit'))}</span>`
        : '') +
        (a.legacy && !a.edit && !a.reading && !pending(current)
          ? `<span>${btn('recoverDraft', tr('核对旧草稿', 'Review older draft'), 'history')}</span>`
          : '') +
        a.quotes
          .map(
            (q, i) =>
              `<span class="quoteClip">${quoteChip(q, i)}${icon('remove', 'close', tr('移除引用', 'Remove quote'), `data-clip="quotes" data-index="${i}"`)}</span>`,
          )
          .join('') +
        a.images
          .map(
            (ref, i) =>
              `<span class="photoClip">${photo(ref, a.edit)}${icon('remove', 'close', tr('移除图片', 'Remove image'), `data-clip="images" data-index="${i}"`)}</span>`,
          )
          .join('') +
        (a.kept || []).map((f, i) => clip('kept', f, i)).join('') +
        a.claims.map(({ label }, i) => clip('claims', label, i)).join('') +
        a.files.map((f, i) => clip('files', attachmentName(f), i, f)).join('') +
        a.missing
          .map(
            ({ kind, label }, i) =>
              `<span class="lostClip">${ic(kind === 'claim' ? 'target' : 'file', 14)}<b>${esc(label)}</b><button data-pilot="reselect" type="button" data-index="${i}">${tr('需重选', 'Reselect')}</button>${icon('remove', 'close', tr('移除 ', 'Remove ') + label, `data-clip="missing" data-index="${i}"`)}</span>`,
          )
          .join('') +
        (a.reading ? `<span role="status"><i class="spinner"></i>${a.reading}</span>` : ''),
    )
    hydrateImages()
  }
  function fit() {
    const el = $('ownerText')
    if (!el) return
    if (el.closest('.writingTall')) el.style.removeProperty('height')
    else {
      const top = el.scrollTop
      el.style.height = 'auto'
      el.style.height = Math.min(120, el.scrollHeight) + 'px'
      el.scrollTop = top
    }
    updatePromptVisibility()
    const preparing = current?.status === 'preparing',
      waiting = pending(current) && !preparing,
      b = $('sendOwner')
    b.disabled =
      preparing ||
      !!draft().reading ||
      (!waiting && draft().missing.length > 0) ||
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
    b.setAttribute(
      'aria-label',
      waiting && !running(current?.preset) ? tr('停止回复', 'Stop response') : tr('发送', 'Send'),
    )
    b.title = running(current?.preset)
      ? tr('整理完成后可发送', 'You can send a message when preparation finishes')
      : waiting
        ? tr('停止回复', 'Stop response')
        : numberedLine(el)
          ? tr('Enter 续号或退出列表，点击发送', 'Enter continues or ends list. Click to send.')
          : tr('Enter 发送，Shift + Enter 换行', 'Enter to send, Shift + Enter for a new line')
    set('sendOwner', ic(waiting && !running(current?.preset) ? 'stop' : 'send', 18))
  }
  function updateIntro(run, f) {
    if (!$('projectIntro') || !run || !f) return
    const stats = [],
      detail = []
    if (!f.integrity && f.targets.length) {
      const counts = proofDistribution(f)
      const proved = f.targets.filter((k) => f.nodes.get(k)?.status === 'accepted').length
      const targets = proved + '/' + f.targets.length
      const claims = counts.accepted + '/' + counts.total
      stats.push(tr(`委托 ${targets} 已证`, `Targets ${targets} proved`))
      if (counts.total && claims !== targets) stats.push(tr(`命题 ${claims} 已证`, `Claims ${claims} proved`))
      if (f.refuted) stats.push(tr('已证伪目标 ', 'Refuted targets ') + f.refuted)
      if (counts.refuted > f.refuted)
        stats.push(tr('已证伪子项 ', 'Refuted subclaims ') + (counts.refuted - f.refuted))
      let definitions = 0
      for (const n of f.nodes.values()) if (!n.archived && n.definition) definitions++
      if (counts.conditional)
        detail.push(tr(`条件证明 ${counts.conditional}`, `Conditional ${counts.conditional}`))
      if (counts.pending) detail.push(tr(`未证明 ${counts.pending}`, `Unproved ${counts.pending}`))
      if (definitions) detail.push(tr(`定义 ${definitions}`, `Definitions ${definitions}`))
    }
    const elapsed = runElapsed(f)
    if (elapsed !== '--:--:--' && elapsed !== '00:00:00') stats.push(elapsed)
    set(
      'projectIntro',
      `<strong>${mathText(projectName(run), esc, true)}</strong><div>${projectStatus(run).html}</div><small title="${esc(detail.join('\n'))}">${metaLine(stats)}</small>`,
    )
  }
  function updateSuggestions() {
    const { f, run } = view()
    if (!$('pilotSuggestions')) return
    const messages = current?.messages || [],
      last = messages.at(-1),
      fresh = !last
    if (context && $('pilotPanel'))
      $('pilotPanel').classList.toggle(
        'pilotFresh',
        fresh && !view().run?.decisions?.some((d) => d.state === 'pending'),
      )
    if (context && fresh) updateIntro(run, f)
    const replies = (labels) =>
      [...new Set(labels)]
        .slice(0, 3)
        .map((label) => btn('suggest', label, '', `data-answer="${esc(label)}"`))
        .join('')
    const project = () => {
      const efficiency = tr('分析运行效率', 'Analyze efficiency')
      const audit = tr('检查公理依赖', 'Check axioms')
      if (run?.integrity) return replies([tr('核对工程变更', 'Review changes')])
      if (f?.refuted) return replies([tr('解释反例', 'Explain counterexample'), audit, efficiency])
      if (f?.final)
        return (
          replies([tr('总结证明', 'Summarize proof'), audit, efficiency]) +
          btn('organize', tr('整理为预设', 'Create preset'))
        )
      if (['failed', 'interrupted', 'blocked', 'setup_failed'].includes(f?.state))
        return replies([
          tr('分析受阻原因', 'Explain blockers'),
          tr('受影响的命题', 'Affected claims'),
          tr('建议下一步', 'Suggest next steps'),
        ])
      if (f?.state === 'prepared')
        return replies([tr('检查证明目标', 'Review goals'), tr('建议证明路线', 'Suggest a strategy')])
      return replies([
        tr('当前进展', 'Progress'),
        tr('未证明依赖', 'Unproved dependencies'),
        f?.active ? efficiency : tr('如何继续证明？', 'How can I continue?'),
      ])
    }
    set('pilotSuggestions', fresh && context ? project() : '')
    if (!$('pilotReplies')) return
    let html = ''
    const card = last?.card
    if (!pending(current) && last?.role !== 'user' && card?.type !== 'choice') {
      if (current?.preset) {
        html =
          btn(
            'suggest',
            current.preset.stage === 'failed'
              ? tr('分析失败原因', 'Explain failure')
              : tr('说明选取依据', 'Explain the selection'),
          ) + btn('adjust', tr('提出修改', 'Suggest changes'), 'pencil')
      } else if (card?.type === 'action') {
        if (card.action === 'create' && !card.superseded) {
          if ((!card.applied || card.background) && !card.run && !context)
            html = replies([
              tr('检查证明目标', 'Review goals'),
              tr('解释运行配置', 'Explain run settings'),
              tr('建议证明路线', 'Suggest a strategy'),
            ])
          else if (context && card.run !== context) html = project()
        }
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
    source: tr('读取交付记录', 'Reading delivery record'),
    queue: tr('等待模型名额', 'Waiting for a model slot'),
    quota: tr('检查订阅额度', 'Checking quota'),
    curate: tr('筛选与分组', 'Selecting and grouping'),
    closure: tr('补齐依赖', 'Resolving dependencies'),
    merge: tr('检查合并冲突', 'Checking merge conflicts'),
    environment: tr('加载 Lean 环境', 'Loading Lean environment'),
    build: tr('构建 Lean 模块', 'Building Lean modules'),
    audit: tr('试导入与公理检查', 'Testing imports and axioms'),
    check: tr('比对声明和源码', 'Comparing declarations and source'),
    ready: tr('待保存', 'Ready to save'),
    published: tr('已保存', 'Saved'),
    failed: tr('整理受阻', 'Blocked'),
    expired: tr('预览已过期', 'Preview expired'),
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
    set(
      'heading',
      isTask
        ? ic('library', 19) + tr('预设整理', 'Preset preparation')
        : ic('chat', 19) + tr('对话助手', 'Pilot'),
    )
    const minimize = running(current?.preset)
    $('close').innerHTML = ic(minimize ? 'minus' : 'close')
    $('close').title = minimize
      ? tr('最小化，后台继续整理', 'Minimize and continue in background')
      : tr('关闭侧栏', 'Close sidebar')
    $('close').setAttribute('aria-label', $('close').title)
    $('ownerText').placeholder = isTask
      ? minimize
        ? tr('整理完成后可继续讨论…', 'Resume chat when preparation finishes…')
        : tr('提问或说明修改要求…', 'Ask a question or describe changes…')
      : tr('询问助手…', 'Ask Pilot…')
  }
  function steps(t) {
    const direct = t.request.mode === 'direct' && !t.instruction
    const groups = [
      [tr('交付记录', 'Delivery record'), ['source']],
      ...(direct ? [] : [[tr('Curator 整理', 'Curator review'), ['queue', 'quota', 'curate']]]),
      [tr('依赖与合并', 'Dependencies and merge'), ['closure', 'merge']],
      [tr('Lean 核验', 'Lean verification'), ['environment', 'build', 'audit', 'check']],
    ]
    const index = groups.findIndex(([, states]) => states.includes(t.stage))
    const rows = groups
      .map(([label], i) => {
        const state = i < index ? 'passed' : i === index ? 'active' : 'later'
        return `<li class="${state}"><i>${i < index ? ic('tick', 13) : ''}</i>${label}</li>`
      })
      .join('')
    const phase =
      t.stage === 'build' && t.modules
        ? `${tr('正在构建', 'Building')} ${t.modules} ${tr('个 Lean 模块', 'Lean modules')}`
        : taskStages[t.stage]
    return `<div class="curatorProgress" role="status">
      <div class="ctTitle">${ic('library', 18)}<b>${esc(t.name || t.request.name || (direct ? tr('本地核验', 'Local checks') : 'Curator'))}</b><time data-elapsed="${esc(t.started)}"></time></div>
      <ol aria-label="${tr('整理进度', 'Preparation progress')}">${rows}</ol>
      <div class="ctPhase"><i class="spinner"></i>${esc(phase)}</div>
      ${btn('minimize', tr('最小化，后台继续', 'Minimize and run in background'), 'minus')}</div>`
  }
  function taskCard(m) {
    const c = m.card,
      t = current.preset,
      attrs = `data-at="${m.id}"`
    if (c.type === 'saved')
      return `<div class="ctSaved">${ic('tick', 16)}${tr('已保存', 'Saved')}
      ${btn('viewPreset', c.name + ' v' + c.version, 'external', attrs)}</div>`
    const past = t?.key !== c.key
    const r = past ? c.preview : t.result
    if (past && !r)
      return operation(
        'ctPast',
        mathText(c.name, esc, true),
        `<div class="chatBody">${mathText(c.summary || m.text)}</div>`,
        { receipt: tr('历史记录', 'History'), state: 'past' },
      )
    const failed = !past && (t.stage === 'failed' || t.stage === 'expired')
    const saved = past ? !r.token : t.stage === 'published' || r?.unchanged
    const stats = r
      ? [
          [tr('已选', 'Selected'), past ? r.selected : r.selected.length],
          [tr('依赖', 'Dependencies'), r.dependencies],
          [tr('可引用', 'Available'), (r.dependencies || r.version > 1) && r.public_count],
          [tr('内部声明', 'Internal declarations'), r.internal],
          [tr('同模块附带', 'From same module'), r.extra],
          [tr('新增', 'Added'), r.version > 1 && r.added],
          [tr('复用', 'Reused'), r.reused],
          [tr('调整分组', 'Regrouped'), r.regrouped],
        ]
          .filter(([, v]) => v)
          .map(([k, v]) => k + ' ' + v)
          .concat(r.summary_changed ? [tr('已修改简介', 'Summary changed')] : [])
          .join(' ')
      : ''
    const title = r
      ? mathText(past ? c.name : r.name, esc, true) + ' v' + r.version
      : esc(c.name || tr('整理预设', 'Prepare preset'))
    if (past) {
      const expired = !saved && r.expires * 1000 <= Date.now()
      return operation(
        'ctPast',
        title,
        `<div class="chatBody">${mathText(c.summary || m.text)}</div>
        ${r.focus?.length ? `<div>${metaLine(r.focus)}</div>` : ''}
        <small>${esc(stats)}</small>
        ${expired ? '' : `<div class="ctHistoryFiles">${btn('preview', tr('预览文件', 'Preview files'), 'file', attrs)}</div>`}`,
        {
          receipt: expired ? tr('预览已过期', 'Preview expired') : tr('只读历史预览', 'Read-only preview'),
          state: 'past',
        },
      )
    }
    return operation(
      'ctResult' + (failed ? ' ctFailed' : ''),
      title,
      `
      <div class="ctTitle">${failed ? taskStages[t.stage] : tr('Lean 核验通过', 'Lean checks passed')}<time>${elapsed(t.started, t.finished)}</time></div>
      ${r?.summary ? `<div class="chatBody">${mathText(r.summary)}</div>` : ''}
      ${stats ? `<small>${esc(stats)}</small>` : ''}
      ${t.error ? `<p>${esc(taskStages[t.steps.at(-1).stage])} ${esc(systemMessage(t.error))}</p>` : ''}
      ${
        !failed && r.focus?.length
          ? `<div class="ctPicks">${r.focus
              .map((f, i) =>
                btn(
                  'preview',
                  (f.dependency ? tr('依赖文件 ', 'Dependency ') : '') + f.label,
                  'lean',
                  attrs + ` data-file-index="${i}" title="${esc(f.label)}"`,
                ),
              )
              .join('')}</div>`
          : ''
      }
      ${failed ? '' : `<div class="ctFiles">${btn('preview', tr('预览文件', 'Preview files'), 'file', attrs)}${r.unchanged ? btn('viewPreset', tr('查看预设', 'View preset'), 'external', attrs) : ''}${saved ? '' : `<small>${tr('', 'Expires at ')}${time(r.expires * 1000).slice(0, 5)}${tr(' 前有效', '')}</small>`}</div>`}
      ${
        saved
          ? ''
          : `<div class="ctActions">${btn('configure', failed ? tr('重新整理', 'Try again') : tr('调整范围', 'Adjust scope'), '', attrs)}
      ${failed ? '' : btn('publish', tr('保存预设', 'Save preset'), '', attrs, 'primary')}</div>`
      }`,
      {
        glyph: failed ? 'alert' : 'shield',
        receipt: r?.unchanged
          ? tr('已是最新版本', 'Up to date')
          : saved
            ? tr('预设已保存', 'Preset saved')
            : '',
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
      const status = [count && count + tr(' 条未读', ' unread'), working && tr('正在回复', 'Replying')]
        .filter(Boolean)
        .join(' ')
      const name = button.getAttribute('aria-label') || button.querySelector('span')?.textContent
      button.title = status ? name + ' ' + status : name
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
                ready = t.stage === 'ready' || t.stage === 'published'
              const attrs = `data-run="${esc(t.run)}" data-thread="${esc(t.thread)}" data-key="${esc(t.key)}"`
              return `<div class="ctNotice${finished ? ' arrived' : ''}">
            <button data-pilot="returnTask" ${attrs}>
            ${finished ? ic(ready ? 'shield' : 'alert', 19) : '<i class="spinner"></i>'}
            <span><b>${ready ? tr('预设核验通过', 'Preset verified') : esc(taskStages[t.stage])}</b>
            <small>${esc(t.name || tr('预设整理', 'Preset preparation'))}${finished ? '' : ` <time data-elapsed="${esc(t.started)}"></time>`}</small></span>
            ${finished ? tr('查看', 'View') : tr('返回', 'Back')}${ic('next', 14)}</button>
            ${finished ? icon('hideTask', 'close', tr('关闭提醒', 'Dismiss alert'), attrs) : ''}</div>`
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
    if (runKey() !== run) throw new Error(tr('项目已不可用', 'Project unavailable'))
    if (!active() || $('sheet').hidden) openSheet('owner')
    if (data) {
      ++requests
      render(data, true)
    } else await load('read', { thread: id })
    watch()
  }
  async function organize(request, thread = '', at = null) {
    if (runKey() !== request.run || view().through != null)
      throw new Error(tr('请先返回原项目', 'Return to the original project first'))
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
      formula =
        card.query && !['mathlib', 'system_mathlib'].includes(card.scope) && formulaMatch(card.query, esc),
      hl = formula?.mark || marker(card.query, esc),
      tokens = words(card.query)
    const items = card.results
      .map((i, index) => {
        const claim =
          i.kind === 'claim' && i.run === runKey() && f?.nodes.has(i.key) ? entities.claim(i.key) : null
        const project = i.kind === 'project' && projects.find((p) => p.id === i.run)
        const source = i.kind === 'block' && i.run === runKey() && view().lib?.byId.get(i.key)
        const origin = presetOrigin(i.preset || source?.preset)
        const node = i.run === runKey() && f?.nodes.get(i.refutes || i.key)
        const name = i.refutes
          ? [i.display_id, tr('否定', 'Negation'), i.decl].filter(Boolean).join(' ')
          : claim
            ? claim.id + ' ' + (claim.fullLabel || claim.label || i.label)
            : project
              ? i.label.replace(/^用户委托范围\s*·\s*/, '')
              : i.project_title
                ? [i.display_id, i.label].filter(Boolean).join(' ')
                : i.label
        const title = mathText(name, hl, true)
        if (i.kind === 'mathlib')
          return `<details><summary>${ic('book', 15)}<span>${title}</span>${ic('down', 14)}</summary><pre>${hl(i.statement)}</pre></details>`
        const extra =
          !formula &&
          [i.decl, i.label, i.key, i.statement].find(
            (s) => s && s !== name && tokens.some((t) => matches([t], s) && !matches([t], name)),
          )
        const text = i.refutes
          ? ''
          : formula
            ? formula.find(i.statement) && i.statement
            : extra || (!project && i.statement)
        const info = metaLine(
          project
            ? [
                shortDate(project.created || project.updated),
                runModes[project.mode]?.label,
                projectStatus(project).label,
              ]
            : [
                i.project_title,
                (i.archived || node?.archived) && tr('旧方案', 'Previous plan'),
                (node ? node.status : i.status) === 'refuted' && tr('已证伪', 'Refuted'),
                origin ||
                  (i.kind === 'block' && !i.refutes && i.project_title
                    ? tr('外部源码', 'External source')
                    : ''),
              ],
        )
        return `<button data-pilot="hit" data-row="${index}" data-kind="${esc(i.kind)}" data-key="${esc(i.key)}" data-run="${esc(i.run)}"
        data-version="${esc(i.version)}" data-decl="${esc(i.decl)}" title="${esc(i.statement)}">
        ${ic({ project: 'goal', claim: 'target', block: 'lean', preset: 'library' }[i.kind] || 'book', 16)}
        <span><b>${title}</b>${info ? `<small>${info}</small>` : ''}${text && text !== name ? `<small>${mathExcerpt(text, tokens, hl, formula)}</small>` : ''}</span>${ic('next', 14)}</button>`
      })
      .join('')
    if (dialog) return items || emptySearch(tr('无匹配结果', 'No matches'))
    return `<div class="pilotHits"><div class="hitHead">${ic('search', 15)}${esc(modes[card.scope])} ${mathText(card.query, esc, true)}<b>${card.total} ${tr('项', card.total === 1 ? 'item' : 'items')}</b></div>
      <div>${items || `<p>${tr('无匹配结果', 'No matches')}</p>`}</div></div>`
  }
  const emptySearch = (label) =>
    `<div class="queryEmpty" role="status">${ic('search', 22)}${esc(label)}</div>`
  function webURL(item) {
    try {
      const url = new URL(item.url)
      if (url.protocol === 'https:' && !url.username && !url.password) return url
    } catch {}
  }
  function answerBody(m, text = m.text) {
    // Only the server can bind a message to a project and a claim. Never navigate
    // on the authority of a run ID in model text or a same-named local node.
    return studio.renderNote(text, (run, key) => {
      const i = m.claim_refs?.findIndex(
        (ref) => ref.key === key && (run ? !ref.legacy && run === ref.run : ref.legacy),
      )
      if (!(i >= 0)) return ''
      const project = view().index.find((p) => p.id === m.claim_refs[i].run)
      if (!project) return ''
      const label = esc(projectName(project) + ' ' + key)
      return btn(
        'sourceClaim',
        key,
        'tree',
        `data-at="${m.id}" data-index="${i}" aria-label="${label}" title="${label}"`,
        'ref projectClaim',
      )
    })
  }
  function webBody(m) {
    const sources = m.card.sources || m.card.results,
      html = document.createElement('template')
    html.innerHTML = answerBody(m)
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
  function webSources({ results }, listed = new Set()) {
    const refs = results
      .map((item, i) => {
        const url = webURL(item)
        if (!url || listed.has(item.url)) return ''
        return `<a href="${esc(url.href)}" target="_blank" rel="noopener noreferrer">
        <small>${i + 1}</small><span>${esc(item.title || url.hostname)}<small>${esc(url.hostname)}</small></span>${ic('external', 15)}</a>`
      })
      .filter(Boolean)
    return refs.length
      ? `<details class="webSources"><summary>${ic('link', 15)}${tr('来源', 'Sources')} ${refs.length}${ic('down', 14)}</summary>${refs.join('')}</details>`
      : ''
  }
  function paperPin(file) {
    return `data-key="${esc(file.key)}" data-name="${esc(file.name)}" data-edition="${esc(file.edition || '')}" data-format="${esc(file.format || '')}"`
  }
  function paperIdentity(button) {
    const { key, name, edition } = button.dataset
    return { name, ...(key && { key }), ...(edition && { edition }) }
  }
  const paperItem = (b) => ({ at: Number(b.closest('[data-message]').dataset.message), ...paperIdentity(b) })
  const paperPending = new Set()
  let paperLookup = 0
  function paperState(b, added, busy = false) {
    const label = added
      ? tr('已添加', 'Added')
      : context
        ? tr('加入参考资料', 'Add to references')
        : tr('加入文献库', 'Add to papers')
    b.disabled = added || busy
    b.toggleAttribute('data-added', added)
    if (busy) b.setAttribute('aria-busy', 'true')
    else b.removeAttribute('aria-busy')
    b.title = label
    b.setAttribute('aria-label', label)
    const full = b.classList.contains('subtle')
    b.innerHTML = ic(added ? 'tick' : 'book', full ? 16 : 15) + (full ? label : '')
  }
  async function refreshPapers() {
    const refs = view().references
    const thread = current?.thread?.id,
      run = context
    const history = $('ownerHistory')
    if (!refs || !history || !thread || !active() || run !== runKey()) return
    const all = [...history.querySelectorAll('[data-pilot=attachPaper]')]
    const check = ++paperLookup
    const valid = () =>
      check === paperLookup && context === run && current?.thread.id === thread && history.isConnected
    for (let i = 0; i < all.length; i += 32) {
      const buttons = all.slice(i, i + 32)
      const items = buttons.map(paperItem)
      try {
        const { added } = await refs.attached(thread, items)
        if (!valid()) return
        if (!Array.isArray(added) || added.length !== buttons.length) continue
        buttons.forEach((button, j) => {
          if (button.isConnected && !button.hasAttribute('aria-busy')) paperState(button, added[j] === true)
        })
      } catch {
        return
      } // Keep the last confirmed state while disconnected.
    }
  }
  async function addPaper(b) {
    const run = context,
      thread = current.thread.id,
      item = paperItem(b)
    const key = JSON.stringify([run, thread, item])
    if (b.disabled || paperPending.has(key)) return
    paperPending.add(key)
    paperState(b, false, true)
    let added = false
    try {
      await view().references.attach(thread, item)
      added = true
    } finally {
      paperPending.delete(key)
      if (b.isConnected && context === run && current?.thread.id === thread) paperState(b, added)
      refreshPapers()
    }
  }
  window.addEventListener('focus', refreshPapers)
  function resources(card, last, prior) {
    if (!card) return ''
    const listed = new Set()
    function actions(p) {
      const files = p.files
        .map((f) => {
          const attr = paperPin(f),
            format = f.format === 'pdf' ? 'PDF' : 'TeX'
          return `<span>${btn('paperRead', format, 'eye', attr + ` title="${tr('预览', 'Preview ')}` + format + '"')}${icon('paperDownload', 'download', tr(`下载${format}原件`, `Download original ${format}`), attr)}</span>`
        })
        .join('')
      return `<div class="paperActions">${files}${!prior && view().references ? btn('attachPaper', context ? tr('加入参考资料', 'Add to references') : tr('加入文献库', 'Add to papers'), 'book', paperPin(p.files[0])) : ''}${!last || card.action || card.type === 'choice' ? '' : btn('suggest', tr('形式化主要结论', 'Formalize main results'), 'target', `data-answer="${tr('请形式化这篇论文（', 'Formalize the main results of this paper (')}${esc(p.arxiv || p.title)}${tr('）的主要结论，使用已下载的附件', ') using the downloaded files')}"`)}</div>`
    }
    const results = (card.paper_results || [])
      .map((group, g) => {
        const local = group.location === 'project'
        if (local && (!context || prior || !view().references)) return ''
        const rows = group.results
          .map((item, index) => {
            const slot = local ? index + 1 : item.citation
            const label = local ? tr('项目资料', 'Project') : 'arXiv'
            const url = local ? null : webURL(item)
            if (!local && (!url || !Number.isSafeInteger(slot))) return ''
            const ref = `data-group="${g}" data-index="${index}"`
            const source = local
              ? esc([label, item.arxiv].filter(Boolean).join(' '))
              : `<a href="${esc(url.href)}" target="_blank" rel="noopener noreferrer">${esc(label + ' ' + (item.arxiv || ''))} ${ic('external', 12)}</a>`
            const authors =
              (item.authors || []).slice(0, 3).join(', ') + (item.authors?.length > 3 ? ' …' : '')
            const heading = `<span class="paperHeadline"><strong>${mathText(item.title, esc, true)}</strong>
          <small>${metaLine([esc(authors), source], (value) => value)}</small></span>`
            const desc = item.summary
              ? `<details data-result="${g}-${index}"><summary>${heading}${ic('down', 14)}</summary>
          <p>${esc(item.summary)}</p></details>`
              : `<div class="paperInfo">${heading}</div>`
            const paper = !local && card.papers?.find((p) => p.citation === slot || p.url === item.url)
            if (url) listed.add(item.url)
            if (paper) listed.add(paper.url)
            const canFetch =
              !prior &&
              !pending(current) &&
              current?.settings?.access !== 'read' &&
              current?.settings?.review_version == null
            const action = local
              ? icon('localPaper', 'book', tr('打开项目资料', 'Open project reference'), ref)
              : paper || !canFetch || !item.arxiv
                ? ''
                : btn(
                    'getPaper',
                    tr('获取全文', 'Get full text'),
                    'download',
                    `${ref} data-citation="${slot}" title="${tr('仅获取这篇论文的全文', 'Fetch only this paper')}" aria-label="${esc(tr('获取全文', 'Get full text') + ' ' + item.title)}"`,
                  )
            return `<li class="paperResult${paper ? ' researchPaper' : ''}" ${ref}>
          <span class="paperNumber">${slot}</span>${desc}${action}${paper ? actions(paper) : ''}</li>`
          })
          .filter(Boolean)
        return rows.length
          ? `<section class="paperResults"><h4>${local ? tr('项目内匹配', 'Project matches') : tr('检索结果', 'Paper results')} <span>${rows.length}</span></h4><ol>${rows.join('')}</ol></section>`
          : ''
      })
      .join('')
    const papers = (card.papers || [])
      .filter((p) => !listed.has(p.url))
      .map((p) => {
        const url = webURL(p)
        listed.add(p.url)
        return `<section class="researchPaper"><div>${ic('book', 18)}<div>
        ${url ? `<a href="${esc(url.href)}" target="_blank" rel="noopener noreferrer">${mathText(p.title, esc, true)} ${ic('external', 14)}</a>` : esc(p.title)}
        <small>${esc([p.authors?.slice(0, 3).join(', '), p.arxiv && 'arXiv ' + p.arxiv].filter(Boolean).join(' '))}</small></div></div>
        ${actions(p)}</section>`
      })
      .join('')
    return results + papers + (card.sources?.length ? webSources({ results: card.sources }, listed) : '')
  }
  async function candidate(b) {
    const { group, index, pilot: op } = b.dataset
    const at = Number(b.closest('[data-message]').dataset.message)
    const run = context,
      thread = current.thread.id
    const msg = current.messages.find((m) => m.id === at)
    const found = msg?.card?.paper_results?.[group]
    const item = found?.results[index]
    if (!item || msg.prior_connection || !thread || !active()) return
    if (op === 'localPaper' && found.location === 'project' && run && item.id)
      return openSheet('references', item.id, { link: true })
    if (op !== 'getPaper' || found.location !== 'arxiv' || pending(current) || b.disabled) return
    const before = b.innerHTML
    b.disabled = true
    b.setAttribute('aria-busy', 'true')
    b.innerHTML = `<i class="spinner"></i>${tr('获取中', 'Fetching…')}`
    try {
      const data = await api('fetch_candidate', run, { thread, at, citation: item.citation })
      if (context !== run || current?.thread.id !== thread || !active()) return
      if (!data.papers?.some((p) => p.citation === item.citation))
        throw new Error(tr('未取得原件，请重试', 'Original unavailable. Try again.'))
      for (const source of [current, older.get(thread)]) {
        const m = source?.messages.find((v) => v.id === at)
        if (m?.card?.sources?.[item.citation - 1]?.url !== item.url) continue
        m.card.papers = data.papers
        m.files = data.files
      }
      const row = b.closest('.paperResult')
      const wasVisible =
        row.isConnected &&
        row.getBoundingClientRect().bottom >= $('ownerList').getBoundingClientRect().top &&
        row.getBoundingClientRect().top <= $('ownerList').getBoundingClientRect().bottom
      const focused = document.activeElement === b || document.activeElement === document.body
      const list = $('ownerList'),
        top = list.scrollTop
      render(current)
      list.scrollTop = top
      if (wasVisible) {
        const actions = $('ownerHistory').querySelector(
          `[data-message="${at}"] .paperResult[data-group="${group}"][data-index="${index}"] .paperActions`,
        )
        actions?.scrollIntoView({ block: 'nearest' })
        if (focused) actions?.querySelector('button')?.focus({ preventScroll: true })
      }
    } catch (e) {
      if (context === run && current?.thread.id === thread) throw e
    } finally {
      b.disabled = false
      b.removeAttribute('aria-busy')
      b.innerHTML = before
    }
  }
  // Keep the result and any safe follow-up outside the collapsible content.
  function operation(
    cls,
    title,
    body,
    { glyph = 'settings', receipt = '', issue, extra = '', attrs = '', state = '' } = {},
  ) {
    return `<details class="pilotProposal pilotFold ${cls}" data-phase="${state || (receipt ? 'done' : 'ready')}" ${receipt ? '' : 'open'} ${attrs}>
      <summary>${ic(state === 'past' ? 'history' : receipt && !state ? 'tick' : glyph, 16)}<strong>${title}</strong>${receipt ? `<span class="opReceipt" role="status"><button type="button" ${feedback && Number.isSafeInteger(issue) ? 'data-pilot="openIssue" data-issue="' + issue + '"' : 'disabled'}>${esc(receipt)}</button></span>` : ''}
        ${extra}${ic('down', 15)}</summary>${body}</details>`
  }
  function commissionCard(card, id) {
    const p = card.params
    if (card.superseded) return ''
    if (current?.status === 'preparing' && !card.applied) return ''
    const attr = `data-at="${id}"`,
      env =
        card.presetName ||
        pathName(p.environment || '') ||
        (p.reuse
          ? tr('已核验工程', 'Verified project')
          : p.system_env === 'basic'
            ? tr('基础 Lean', 'Basic Lean')
            : 'Mathlib')
    const values = [],
      diff = []
    function item(name, value, nonDefault, short) {
      values.push(`<dt>${esc(name)}</dt><dd>${esc(value)}</dd>`)
      if (nonDefault) diff.push(`<span>${esc(short || name + ' ' + value)}</span>`)
    }
    const mode = runModes[p.mode]?.label,
      policy = {
        auto: tr('自动', 'Auto'),
        solo: tr('单智能体直证', 'Single agent'),
        grouped: tr('分组', 'Grouped'),
        hierarchical: tr('分层协作', 'Hierarchical'),
      }[p.strategy]
    item(tr('运行模式', 'Run mode'), mode, p.mode !== 'economy', mode + tr('模式', ' mode'))
    item(tr('证明策略', 'Proof strategy'), policy, p.strategy !== 'auto', policy)
    item(tr('模型并发', 'Model slots'), p.max_agents, p.max_agents !== 4)
    if (p.lean_slots != null)
      item(tr('Lean 并发', 'Lean slots'), p.lean_slots || tr('自动', 'Auto'), !!p.lean_slots)
    if (p.environment) item(tr('Lean 工程', 'Lean project'), p.environment)
    for (const [k, name] of Object.entries(limits)) {
      const value = p.budget[k],
        val = value != null ? budgetValue(k, value) : tr('未设置', 'Unset')
      if (k === 'max_api_cents' && value == null && card.priorBudget?.[k] == null) continue
      const label = k === 'min_remaining_percent' ? tr('订阅保留', 'Quota reserve') : name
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
    if (!roles.length) item(tr('角色模型', 'Role models'), tr('默认', 'Default'))
    else
      for (const [role, model] of roles)
        item(
          role === 'default' ? tr('项目默认', 'Project model') : role[0].toUpperCase() + role.slice(1),
          model?.replace(/^api:[^:]+:/, 'API ') || tr('跟随项目', 'Project default'),
        )
    if (roles.length)
      diff.push(
        `<span>${roles.length} ${tr('项模型调整', roles.length === 1 ? 'model change' : 'model changes')}</span>`,
      )
    item(
      tr('Doctor 评估', 'Doctor review'),
      p.evaluate_on_completion ? tr('开启', 'On') : tr('关闭', 'Off'),
      p.evaluate_on_completion,
      tr('完成后评估', 'Review upon completion'),
    )
    const e = card.estimate || {},
      range = (k, scale = 1) => e[k].map((n) => Math.ceil(n / scale).toLocaleString()).join('–')
    const estimate =
      e.count >= 3
        ? `<dt>${tr('历史请求', 'Past requests')}</dt><dd>${range('requests')} ${tr('次', 'requests')}</dd>
      <dt>${tr('Token', 'Tokens')}</dt><dd>${range('tokens')}</dd><dt>${tr('活跃时长', 'Active time')}</dt><dd>${range('seconds', 60)} ${tr('分钟', 'min')}</dd>
      <dt>${tr('建议请求上限', 'Suggested request limit')}</dt><dd>${e.suggested.toLocaleString()} ${tr('次', 'requests')}</dd>
      <dt>${tr('估算依据', 'Based on')}</dt><dd>${e.count} ${tr('个相近项目', 'similar projects')} ${esc(tr(e.confidence, { 低: 'low', 中: 'medium', 高: 'high' }[e.confidence] || e.confidence))}${tr('可信度', ' confidence')}</dd>`
        : `<dt>${tr('用量预估', 'Usage estimate')}</dt><dd>${tr('参考不足', 'Insufficient data')}</dd>`
    const main = p.files[0]
    const lines = p.files
      .map((f) =>
        btn(
          'paperRead',
          (f === main ? tr('主文档 ', 'Main ') : tr('附件 ', 'Attachment ')) +
            (f.format === 'pdf' ? f.name.replace(/\.pdf\.txt$/i, '.pdf') : f.name) +
            (f.arxiv && !f.name.includes(f.arxiv) ? ' (' + f.arxiv + ')' : ''),
          'file',
          `${paperPin(f)} title="${tr('预览', 'Preview')} ${esc(f.name)}"`,
        ),
      )
      .join('')
    const inPlace = card.applied && card.background && !context
    const extra = card.applied
      ? btn('draftVisit', tr('打开项目', 'Open project'), 'external', `data-id="${esc(card.project)}"`)
      : card.revision > 1
        ? icon('draftUndo', 'history', tr('恢复上一版', 'Restore previous version'), attr)
        : ''
    const collections = view().collections
    const name = card.collection_name || tr('未归类', 'Unassigned')
    const change = tr('更改项目集', 'Change collection')
    const version =
      card.presetVersion != null
        ? ' v' + card.presetVersion
        : card.toolchain
          ? (env.endsWith('Lean') ? ' ' : ' Lean ') + card.toolchain
          : ''
    const group = collections ? collections.glyph(p.collection) + '<span>' + esc(name) + '</span>' : ''
    const collection = !group
      ? ''
      : card.applied
        ? `<span class="clCommission" title="${esc(name)}">${group}</span>`
        : `<button type="button" class="clCommission" data-pilot="draftCollection" ${attr}
          aria-label="${change} ${esc(name)}" title="${change} ${esc(name)}">${group}</button>`
    const submit = context
      ? btn('draftConfirm', tr('确认并运行', 'Confirm and run'), 'arrow', attr, 'primary')
      : `<span class="createPair">${btn('draftConfirm', tr('创建并进入项目', 'Create and open project'), '', attr, 'primary')}${creationArrow(ic)}</span>`
    return operation(
      'commissionCard',
      mathText(p.title || tr('新项目', 'New project'), esc, true),
      `
      <section class="commissionText" tabindex="0">${mathText(p.problem)}</section>
      ${lines ? `<section class="commissionFiles">${lines}</section>` : ''}
      <section class="commissionMeta">${collection}
        <span title="${esc(env + version)}">${ic('layers', 15)}<span>${esc(env)}<span class="commissionVersion">${esc(version)}</span></span></span>
      </section>
      ${diff.length ? `<section class="commissionDiff">${diff.join('')}</section>` : ''}
      <details><summary>${tr('全部配置', 'All settings')}${ic('down', 14)}${e.count >= 3 ? `<small>${tr('预计', 'Estimated')} ${range('seconds', 60)} ${tr('分钟', 'min')}</small>` : ''}</summary>
        <dl>${values.join('')}</dl><dl>${estimate}</dl></details>
      ${(!card.applied || inPlace) && card.domains?.length ? `<p class="cnNotice">${tr('任务内容和相关上下文将发送至', 'The task and relevant context will be sent to')} ${esc(card.domains.join(tr('、', ', ')))}</p>` : ''}
      ${
        inPlace
          ? `<div class="draftButtons createdInPlace"><span role="status">${tr('项目已创建', 'Project created')}</span>${extra}</div>`
          : card.applied
            ? ''
            : `<div class="draftButtons">${btn('draftEdit', tr('修改', 'Edit'), 'pencil', attr)}${submit}</div>`
      }`,
      inPlace
        ? { glyph: 'tick', state: 'background' }
        : { receipt: card.applied ? tr('项目已创建', 'Project created') : '', glyph: 'target', extra },
    )
  }
  async function documentAction(button) {
    const { pilot: op, name, format } = button.dataset
    const pin = paperIdentity(button)
    const original = { action: 'download_file', run: context, thread: current.thread.id, ...pin }
    if (op === 'paperRead') {
      if (button.hasAttribute('aria-busy')) return
      button.setAttribute('aria-busy', 'true')
      try {
        const item = await apiThread('preview_file', pin)
        const valid = () =>
          button.isConnected && context === original.run && current?.thread.id === original.thread
        if (!valid()) return
        if (format === 'pdf' || (!format && item.origin && /\.pdf\.txt$/i.test(item.name))) {
          const { previewUpload } = await import('./pdf_reader.js')
          if (!valid()) return
          return await previewUpload(item, {
            ic,
            esc,
            toast,
            trigger: button,
            assistant: true,
            title: item.name.replace(/\.pdf\.txt$/i, '.pdf'),
            // Modern upload receipts support ranged reads. Historical cards
            // still have a thread-scoped original, even without a receipt.
            original: item.origin ? null : original,
          })
        }
        popup(item.name, '<pre class="pdfText" tabindex="0"></pre>')
        modal.querySelector('pre').textContent = item.content
        return
      } finally {
        button.removeAttribute('aria-busy')
      }
    }
    const r = await apiFetch('/api/pilot', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(original),
    })
    if (!r.ok) throw new Error(systemMessage((await r.json()).error) || tr('下载失败', 'Download failed'))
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
    else toast(tr('项目已创建', 'Project created'))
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
  async function draftAction(m, button, mode) {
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
    if (op === 'draftEdit' || op === 'draftCollection') {
      const initial = await change('get_draft')
      await studio.newProject({
        initial,
        thread,
        conversation: conversationFiles(),
        onDraft: async (draft) => {
          await change('update_draft', { draft })
          await refresh()
        },
      })
      if (op === 'draftCollection') $('clIntake')?.querySelector('.tnChoice')?.focus()
      return
    }
    const old = button.innerHTML
    const list = $('ownerList')
    let top
    button.disabled = true
    try {
      if (card.params.system_env === 'mathlib' && !(await view().presets.ensureSystem('mathlib'))) return
      if (context !== run || current?.thread?.id !== thread) return
      button.innerHTML = `<i class="spinner"></i>${tr('提交中', 'Submitting…')}`
      saved('confirm.' + thread, card.proposal)
      const result = await change('confirm_draft', {
        start: !!run || mode === 'run',
        ...(mode === 'background' && { background: true }),
      })
      if (!result.id)
        throw new Error(tr('未取得项目编号，请检查项目列表。', 'Missing project ID. Check the project list.'))
      if (result.background || mode === 'background') {
        saved('confirm.' + thread, null)
        if (context === run && current?.thread.id === thread) {
          top = list?.scrollTop
          sync(m, { ...card, applied: true, project: result.id, background: true })
        }
        return
      }
      await handoff(button, () => visitCreated(result.id, run, thread))
    } catch (e) {
      if (context === run && current?.thread?.id === thread) {
        top = list?.scrollTop
        await load().catch(() => {})
        if (current?.messages.some((v) => v.card?.proposal === card.proposal && v.card.applied)) return
      }
      throw e
    } finally {
      button.disabled = false
      button.innerHTML = old
      if (mode === 'background' && top != null && list?.isConnected && current?.thread.id === thread)
        list.scrollTop = top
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
    feature: tr('功能建议', 'Feature request'),
    performance: tr('性能', 'Performance'),
    cost: tr('成本', 'Cost'),
    quality: tr('质量', 'Quality'),
    workflow: tr('流程', 'Workflow'),
    ux: tr('体验', 'User experience'),
  }
  const feedbackCommands = {
    editFeedback: 'edit_feedback',
    cancelFeedback: 'cancel_feedback',
    confirmFeedback: 'confirm_feedback',
  }
  const feedbackFields = {
    title: tr('标题', 'Title'),
    detail: tr('描述', 'Description'),
    evidence: tr('复现步骤', 'Steps to reproduce'),
    suggestion: tr('建议', 'Suggestion'),
  }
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
        // A receipt is explicitly opened by the user. Load its thumbnails
        // immediately even when the expanded details sit just below the
        // viewport, so the copy remains usable without a second scroll.
        await Promise.all(
          [...box.querySelectorAll('img[data-image]:not([src])')].map(async (target) => {
            try {
              const { url } = await apiThread('image', { at, image: target.dataset.image })
              if (target.isConnected) target.src = url
            } catch {
              if (target.isConnected) {
                target.alt = tr('图片不可用', 'Image unavailable')
                target.parentElement.disabled = true
              }
            }
          }),
        )
      } catch {
        box.textContent = tr(
          '未能读取提交内容，请重新展开',
          'Could not read the submission. Expand it again.',
        )
      } finally {
        box.removeAttribute('aria-busy')
      }
    },
    true,
  )
  function feedbackCard(card, id) {
    if (card.applied) {
      const receipt = tr('反馈已提交 #', 'Feedback submitted #') + card.receipt,
        p = card.summary
      const issue = Number(card.receipt)
      if (!p)
        return feedback && Number.isSafeInteger(issue)
          ? btn('openIssue', receipt, 'tick', 'data-issue="' + issue + '"')
          : `<small class="feedbackReceipt">${ic('tick', 15)}${esc(receipt)}</small>`
      const copy = p.copy ? `<section data-submission="${esc(card.proposal)}"></section>` : ''
      return operation(
        'feedbackReceipt',
        esc(p.title),
        `<p>${esc(feedbackTypes[p.category])}${p.images ? ` ${p.images} ${tr('张图片', p.images === 1 ? 'image' : 'images')}` : ''}</p>` +
          copy,
        { receipt, issue },
      )
    }
    if (card.cancelled || card.superseded)
      return `<small class="feedbackStatus" role="status">${card.cancelled ? tr('反馈已取消', 'Feedback canceled') : tr('反馈已更新', 'Feedback updated')}</small>`
    if (card.run !== context) return ''
    const p = card.params,
      attrs = `data-at="${id}" ${pending(current) ? 'disabled' : ''}`
    return operation(
      'feedbackCard',
      esc(feedbackTypes[p.category]),
      `
      <div><strong>${esc(p.title)}</strong>${feedbackText(p)}</div>
      ${pictureStrip(p.images, id)}
      <div>${btn('cancelFeedback', tr('取消', 'Cancel'), '', attrs + ` aria-label="${tr('取消反馈', 'Cancel feedback')}"`)}${btn('editFeedback', tr('修改', 'Edit'), 'pencil', attrs)}${btn('confirmFeedback', tr('提交反馈', 'Submit feedback'), 'arrow', attrs, 'primary')}</div>`,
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
      tr('修改反馈', 'Edit feedback'),
      `<form id="feedbackForm"><label class="spaceField">${tr('类别', 'Category')}<select name="category">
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
      <button type="button" class="subtle" id="addPhoto">${ic('attach', 15)}${tr('添加图片', 'Add image')}</button>
      <div class="pictureStrip" id="feedbackPhotos"></div>
      </form>`,
      `<button class="primary" form="feedbackForm" id="applyFeedback">${tr('保存修改', 'Save changes')}</button>`,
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
              `<span class="photoClip">${photo(f, m.id)}<button type="button" aria-label="${tr('移除图片', 'Remove image')}" data-delete="${i}">${ic('close', 15)}</button></span>`,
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
    if (card.action === 'organize_collections' && !context)
      return view().collections?.proposal(card, id) || ''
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
        tr('调整预设', 'Edit preset'),
        `<div>${mathText(card.params.instruction)}</div>
        ${card.applied ? '' : `<small>${tr('Curator 使用模型额度', 'Curator Uses model credits')}</small>${btn('revise', card.params.reselect ? tr('确认重选范围', 'Confirm new scope') : tr('确认调整', 'Confirm changes'), 'arrow', `data-at="${id}"`)}`}`,
        { glyph: 'layers', receipt: card.applied ? tr('调整已提交', 'Changes submitted') : '' },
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
      const template =
        command === 'amend' && (view().run?.can_revise === false || view().run?.owner === 'human')
      const label = template
        ? actionNames.copy
        : command === 'amend'
          ? tr('核对修订', 'Review revisions')
          : tr('确认委托', 'Confirm task')
      const past = card.revision && card.revision !== view().run?.revision
      return operation(
        'pilotEdit',
        esc(
          template
            ? tr('从只读示例新建委托', 'New task from a read-only example')
            : card.params.title || actionNames[command],
        ),
        `<div>${mathText(value)}</div>${past ? '' : `<div class="proposalCTA">${btn('review', label, 'arrow', attrs)}</div>`}`,
        {
          glyph: 'target',
          receipt: past ? tr('已有新版本', 'Newer version available') : '',
          state: past ? 'past' : '',
        },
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
    queued: tr('排队中', 'Queued'),
    thinking: tr('正在思考', 'Thinking'),
    writing: tr('生成回复', 'Writing reply'),
    source: tr('查阅原文', 'Reading the source'),
    history: tr('查阅对话', 'Reviewing messages'),
    activity: tr('读取项目进展', 'Reading project progress'),
    inspect_project: tr('查阅项目', 'Reading project'),
    find_verified: tr('查找已核验结论', 'Finding verified results'),
    project_trends: tr('汇总每周进展', 'Summarizing weekly progress'),
    axioms: tr('核查公理依赖', 'Checking axiom dependencies'),
    axiom_path: tr('追踪公理路径', 'Tracing axiom dependencies'),
    read: tr('读取 Lean 声明', 'Reading Lean declarations'),
    lookup: tr('检索资料', 'Looking up references'),
    web_search: tr('检索公开资料', 'Searching public sources'),
    references: tr('查阅项目资料', 'Reviewing project references'),
    search_blocked: tr('本地检查未通过，未联网', 'Local checks failed. Search skipped.'),
    paper_search: tr('查找论文', 'Find a paper'),
    paper_fetch: tr('获取论文', 'Retrieving paper'),
    draft: tr('整理委托', 'Preparing task'),
  }
  function spent(ms) {
    const s = Math.floor(ms / 1000)
    return s >= 60
      ? Math.floor(s / 60) + tr(' 分 ', ' min ') + String(s % 60).padStart(2, '0') + tr(' 秒', ' s')
      : s
        ? s + tr(' 秒', ' s')
        : tr('不足 1 秒', 'Under 1 second')
  }
  function processBody(steps, live = false) {
    const total = steps.reduce((n, s) => n + s.ms, 0),
      last = steps.length - 1
    const rows = steps
      .map(
        (
          s,
          i,
        ) => `<li ${live && i === last ? 'aria-current="step"' : ''}><span>${phases[s.kind] || tr('处理中', 'Working')}</span>
      <time>${s.ms < 1000 && (!live || i !== last) ? (s.ms || '&lt;1') + ' ms' : spent(s.ms)}</time></li>`,
      )
      .join('')
    const title = live
      ? phases[steps[last].kind] || tr('处理中', 'Working')
      : tr('处理过程', 'Processing steps')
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
  // Reuse the polling cadence. Only interpolate an unchanged worker sample,
  // never add elapsed time to the next sample or to a completed message.
  let activityClock
  function liveSteps(data) {
    const steps = data.activity,
      last = steps.at(-1),
      now = performance.now()
    const key = [data.thread.id, data.stream, steps.length, last.kind, data.elapsed_ms ?? last.ms].join('/')
    if (key !== activityClock?.key) activityClock = { key, at: now }
    return [...steps.slice(0, -1), { ...last, ms: last.ms + Math.floor(now - activityClock.at) }]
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
      set('pilotProgress', processBody(liveSteps(data), true))
      if (focus) progress.firstElementChild.focus({ preventScroll: true })
      const body = progress.nextElementSibling
      if (body.target !== data.preview) reveal(body, data.preview)
    } else {
      activityClock = null
      cancelAnimationFrame(frame)
      set(
        'pilotStream',
        running(data.preset)
          ? steps(data.preset)
          : pending(data)
            ? data.preview
              ? `<div class="ownerLine">${ic('chat')}<div class="chatBody streaming">${studio.renderNote(data.preview)}</div></div>`
              : `<div class="ownerStatus"><span class="ownerDots"><i></i><i></i><i></i></span>${data.status === 'queued' ? tr('排队中', 'Queued') : data.status === 'preparing' ? tr('准备工程', 'Preparing project') : tr('正在思考', 'Thinking')}</div>`
            : '',
      )
    }
    if (follow) list.scrollTop = list.scrollHeight
  }
  function projectCitations(m) {
    const sources = m.card?.project_sources
    if (!Array.isArray(sources) || !sources.length) return ''
    return `<div class="pilotProjectSources" role="group" aria-label="${tr('项目来源', 'Project sources')}">${sources
      .map((ref, i) => {
        const fallback = {
          activity: tr('运行日志', 'Logs'),
          delivery: tr('核验详情', 'Verification'),
          chat: tr('对话', 'Chat'),
          reference: tr('文献', 'Paper'),
        }
        const title = [
          ref.title || ref.run,
          ref.label || fallback[ref.kind],
          ref.line ? tr('第 ' + ref.line + ' 行', 'Line ' + ref.line) : '',
        ]
          .filter(Boolean)
          .join(' ')
        return btn(
          'sourceProject',
          title,
          ref.kind === 'claim' || ref.kind === 'lean' ? 'tree' : 'folder',
          `data-at="${m.id}" data-index="${i}" title="${esc(title)}"`,
        )
      })
      .join('')}</div>`
  }
  async function visitSource(ref) {
    if (!ref?.run || !view().index.some((p) => p.id === ref.run))
      return toast(tr('项目已不可用', 'Project unavailable'))
    if (ref.kind === 'claim' || ref.kind === 'lean') return navigate('node', ref.key, ref.run)
    if (ref.kind === 'activity') return navigate('journal', '', ref.run)
    if (ref.kind === 'delivery') return navigate('report', '', ref.run)
    await select(ref.run, ref.kind === 'chat' ? 'owner' : '')
    if (runKey() !== ref.run) return
    if (ref.kind === 'reference') {
      const where =
        ref.key && ref.digest && ref.line ? [ref.key, ref.digest, ref.line].join(':') : ref.key || ''
      return openSheet('references', where, { link: true })
    }
    if (ref.kind === 'chat' && ref.key && context === ref.run && active()) {
      await load('read', { thread: ref.key })
      if (current?.thread?.id === ref.key && Number.isSafeInteger(ref.message))
        $('ownerHistory')
          ?.querySelector(`[data-message="${ref.message}"]`)
          ?.scrollIntoView({ block: 'center' })
    }
  }
  function question(text) {
    // Keep the exact run references in history, edits and copied text. Show a
    // compact link for each recognized local ID at the end of a home prompt.
    const tail = !context && text?.match(/(?: \[\d{8}-\d{6}-[0-9a-f]{10}\]){1,2}$/u)
    if (!tail) return studio.renderNote(text)
    const rows = tail[0]
      .trim()
      .split(' ')
      .map((s) => view().index.find((p) => p.id === s.slice(1, -1)))
    if (rows.some((r) => !r)) return studio.renderNote(text)
    const links = rows.map((r) =>
      btn(
        'hit',
        projectName(r),
        'folder',
        `data-kind="project" data-run="${esc(r.id)}" title="${esc(r.id)}"`,
      ),
    )
    return (
      studio.renderNote(text.slice(0, tail.index)) +
      `<div class="pilotProjectSources">${links.join('')}</div>`
    )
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
        : user
          ? question(m.text)
          : choice && m.text === '请选择'
            ? studio.renderNote(m.card.question)
            : m.card?.type === 'web' || m.card?.sources?.length
              ? webBody(m)
              : answerBody(
                  m,
                  !user &&
                    (m.card?.action === 'create' ||
                      m.card?.action === 'feedback' ||
                      m.card?.type === 'choice')
                    ? systemMessage(m.text)
                    : m.text,
                )
    const docs = user
      ? m.files
          .map(
            (f) => `<span class="sentFile">${ic('file', 14)}<span>${esc(f.name)}</span>
      ${!m.prior_connection && view().references ? icon('attachPaper', 'book', context ? tr('加入参考资料', 'Add to references') : tr('加入文献库', 'Add to papers'), `data-name="${esc(f.name)}"`) : ''}</span>`,
          )
          .join('')
      : ''
    const citations = m.quotes?.map((q, i) => quoteChip(q, i, m.id)).join('') || ''
    const attachments = docs + pictureStrip(m.images, m.id)
    const body = attachments
      ? `${citations}<div class="chatBody">${content ? `<div>${content}</div>` : ''}${attachments}</div>`
      : `${citations}<div class="chatBody">${content}</div>`
    const change = !current?.preset && !pending(current) && !m.prior_connection
    const redo = change && m.role === 'pilot' && messages[index - 1]?.role === 'user'
    const action = user
      ? change
        ? icon('edit', 'pencil', tr('编辑消息', 'Edit message'), attrs)
        : ''
      : (redo ? icon('redo', 'regenerate', tr('重新生成回复', 'Regenerate reply'), attrs) : '') +
        icon('fork', 'branch', tr('从此处分支', 'Branch chat'), attrs)
    const meta = `<small class="pilotMeta"><time title="${esc(time(m.time, true))}">${esc(time(m.time))}</time>
      ${m.text ? icon('copy', 'copy', tr('复制原文', 'Copy original text'), attrs) : ''}${action}</small>`
    const card =
      projectCitations(m) + resources(m.card, last, m.prior_connection) + (choice ? '' : cardBody(m, last))
    const process = m.activity?.length
      ? `<details class="pilotProcess" data-process="${m.id}">${processBody(m.activity)}</details>`
      : ''
    return user
      ? `<article tabindex="-1" class="userLine" data-message="${m.id}">${body}${meta}</article>`
      : `<article tabindex="-1" class="ownerLine" data-message="${m.id}">${ic(m.role === 'owner' ? 'person' : 'chat')}<div>${process}${body}${card}${replies}${meta}</div></article>`
  }
  function render(data, bottom = false) {
    if (!active() || context !== runKey()) return
    const changed = current?.thread.id !== data.thread.id || current?.draft_scope !== data.draft_scope
    const arriving = data.messages.at(-1)
    const firstResults =
      arriving?.card?.paper_results?.length && (changed || current?.messages.at(-1)?.id !== arriving.id)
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
    const d = draft()
    checkClaims(d)
    if ((changed || bottom) && input.closest('.writingTall') && (changed || !d.text)) $('focusEditor').click()
    if (changed || bottom) input.value = d.text
    if (attached.has(context)) {
      const k = attached.get(context)
      if (typeof k === 'object') addQuote(k)
      else if (!d.claims.some(({ key }) => key === k)) {
        d.revision = view().run?.revision ?? 1
        d.claims.push({ key: k, label: view().entities?.claim(k).id || k })
        d.missing = d.missing.filter((m) => m.kind !== 'claim' || m.key !== k)
        saveDraft(d)
      }
      attached.delete(context)
    }
    const history = $('ownerHistory')
    const html =
      (data.more ? btn('older', tr('更早消息', 'Earlier messages'), 'history') : '') +
      data.messages.map(message).join('')
    if (changed || history._html !== html) {
      // Preserve all disclosures, including sources, mathlib hits and draft
      // settings. Older messages can be prepended, so use the message ID.
      const key = (el) =>
        el.closest('[data-message]').dataset.message +
        '\n' +
        (el.dataset.phase === 'background'
          ? 'ready'
          : el.dataset.result || el.dataset.phase || el.querySelector('summary').textContent)
      const disclosures = new Map(
        changed
          ? []
          : [...history.querySelectorAll('details:not([data-process])')].map((el) => [key(el), el.open]),
      )
      const processes = new Set(
        changed ? [] : [...history.querySelectorAll('[data-process][open]')].map((el) => el.dataset.process),
      )
      if (!changed && $('pilotProgress')?.open) processes.add(String(data.messages.at(-1)?.id))
      updateHistory(history, html, data.messages, changed)
      refreshPapers()
      refreshQuote()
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
    const issue = view().connections && credentialIssue(data.error)
    let notice = issue
      ? issue + btn('credentials', tr('管理连接', 'Manage connection'), 'settings')
      : esc(systemMessage(data.error))
    if (view().onboarding && data.error === 'Codex CLI 不兼容，请在环境设置中更新')
      notice += btn('setupCodex', tr('检查环境', 'Check environment'), 'settings')
    if (!pending(data) && !data.messages.at(-1)?.prior_connection && data.messages.at(-1)?.role === 'user')
      notice += btn('retry', data.error ? tr('重试', 'Retry') : tr('重新回答', 'Try again'), 'regenerate')
    if (feedback && data.error && !pending(data))
      notice += btn('manualFeedback', tr('手动反馈', 'Report manually'))
    set('ownerError', notice)
    if (context) set('ownerMode', '')
    taskHeading()
    if (data.preset && !data.preset.seen && done(data.preset) && !document.hidden && !$('sheet').hidden) {
      acknowledge({ ...data.preset, thread: data.thread.id, run: context }).catch(fail)
      watch()
    }
    clips()
    fit()
    showCreated()
    updateSuggestions()
    if (follow) {
      // A long new result list starts with the answer and its first citation.
      // Re-reading the transcript and attaching a paper must not reset scrolling.
      const start =
        firstResults &&
        history.querySelector(`[data-message="${arriving.id}"] .paperResults`)?.closest('article')
      if (start) list.scrollTop += start.getBoundingClientRect().top - list.getBoundingClientRect().top - 8
      else list.scrollTop = list.scrollHeight
    }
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
        if (view().connected && transcriptOpen())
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
  async function load(action = 'read', fields = {}, selectBlank) {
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
      current.elapsed_ms = data.elapsed_ms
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
    if (selectBlank && !data.thread.id) selectBlank(data.draft_scope)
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
  async function start(slot, expectedScope) {
    if (busy) return
    let stale = false
    await load('new', {}, (scope) => {
      if (slot) {
        stale = scope !== expectedScope || !slots(scope).includes(slot) || !localDraft(slot, scope)
        if (!stale) selectDraft(scope, slot)
      } else if (scope && localDraft(slots(scope)[0], scope)) {
        selectDraft(scope, (context || 'home') + '.' + crypto.randomUUID())
      }
    })
    if (stale) fail(new Error(tr('草稿已变化，请重新打开历史对话', 'Draft changed. Reopen chat history.')))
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
          missing: [],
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
    if (view().requireSetup()) return
    if (document.body.dataset.practice === 'true') {
      const message = value || $('ownerText')?.value || ''
      const organize =
        /项目集|(?:整理|分类|分组|归类|移动).{0,30}项目|项目.{0,24}(?:整理|分类|分组|归类)|collections?|(?:organi[sz]e|group|sort|move|categorize).{0,28}projects?/i.test(
          message,
        )
      if (organize && !value && $('ownerText')) {
        $('ownerText').value = ''
        $('ownerText').dispatchEvent(new Event('input', { bubbles: true }))
      }
      window.dispatchEvent(
        new CustomEvent(organize ? 'tenon:organize' : 'tenon:simulate', { detail: { message } }),
      )
      return
    }
    if (!current || busy || draft().reading || pending(current)) return
    if (!view().connected) return fail(new Error(tr('请检查连接', 'Check your connection')))
    const d = draft(),
      run = context,
      original = draftKey(),
      sent = d.text,
      input = $('ownerText')
    if (!replay) {
      checkClaims(d)
      if (d.missing.length) {
        clips()
        return fit()
      }
    }
    if (d.edit && value) return fail(new Error(tr('请先完成编辑', 'Finish editing first')))
    const message = [...d.claims.map(({ key }) => `[[claim:${key}]]`), value ?? d.text.trim()]
      .filter(Boolean)
      .join(' ')
    if (!replay && !message && !d.files.length && !d.kept?.length && !d.images.length && !d.quotes.length)
      return
    const target = view().run
    const review =
      target?.models?.mismatch && ['stopped', 'completed'].includes(target.state) ? target.models : null
    let confirm_connection
    if (review && current.settings?.review_version !== review.connection_version) {
      const selected = current.thread.id
      const route = current.settings?.session_model
      const same = (a, b) =>
        (a?.startsWith('api:') ? a.split(':')[1] : 'codex') ===
        (b?.startsWith('api:') ? b.split(':')[1] : 'codex')
      if (route && !same(route, review.active_model))
        return fail(
          new Error(
            tr(
              '请在设置的「对话助手」中切换此对话的连接，或新建对话。',
              'Switch this chat in Pilot settings or start a new chat.',
            ),
          ),
        )
      popup(
        tr('只读分析项目', 'Review completed project'),
        `<p>${tr('本次对话将向 ', 'This chat will send project context to ')}<strong>${esc(review.active_host)}</strong>${tr(' 发送问题、附件和相关项目资料。原证明与模型配置保持不变。', '. Proofs and project models will remain unchanged.')}</p>`,
        btn('dismiss', tr('取消', 'Cancel')) + btn('reviewAccess', tr('确认发送', 'Send'), '', '', 'primary'),
      )
      const accepted = await new Promise((resolve) => {
        const yes = modal.querySelector('[data-pilot=reviewAccess]')
        let approved = false
        yes.onclick = () => {
          approved = true
          modal.close()
        }
        modal.addEventListener('close', () => resolve(approved), { once: true })
      })
      if (!accepted || run !== runKey() || selected !== current?.thread.id || busy) return
      confirm_connection = review.connection_version
    }
    clearTimeout(timer)
    busy = true
    const landing = $('pilotHome')
    const landingTransition =
      landing?.classList.contains('pilotLanding') && !matchMedia('(prefers-reduced-motion:reduce)').matches
    if (landingTransition) landing.classList.add('homeSubmitting')
    fit()
    try {
      const thread = current.thread.id
      if (current.draft_scope) {
        const fresh = await apiThread('read', { scope_only: true })
        if (run !== runKey() || current?.thread.id !== thread || draft() !== d) return
        if (fresh.draft_scope !== d.scope) {
          await load('read', { thread })
          return fail(
            new Error(
              tr('账号或工作区已变化，原草稿未发送', 'Account or workspace changed. The draft was not sent.'),
            ),
          )
        }
      }
      const files = replay ? [] : await readFiles(d.files, !!current.draft_scope)
      if (run !== runKey() || thread !== current?.thread.id || draft() !== d) return
      const replace = d.edit && !replay && { replace_at: d.edit, keep_files: d.kept }
      const defaults = run ? {} : { mode: view().prefs?.mode || 'economy', system_env: 'mathlib' }
      const data = await apiThread('send', {
        confirm_connection,
        draft_scope: current.draft_scope,
        claim_revision: !replay && d.claims.length ? d.revision : undefined,
        ...defaults,
        ...(replay || { message, files, quotes: d.quotes, ...imageFields(d.images), ...replace }),
        request_id: value || replay ? crypto.randomUUID() : (d.nonce ||= crypto.randomUUID()),
      })
      repliesChanged()
      if (!replay && !replace) {
        if (!value && d.text === sent) d.text = ''
        d.nonce = ''
        d.files = []
        d.images = []
        d.claims = []
        d.quotes = []
        saveDraft(d)
      }
      if (replace) drafts.set(original, d.previous)
      if (!thread && data.thread.id) {
        drafts.delete(original)
        storeDraft(d, null)
        d.legacy = false // Undecided older text stays with the blank composer.
        d.key = data.thread.id
        d.scope = data.draft_scope || 'legacy:' + run + ':' + d.key
        drafts.set(d.key, d)
        saveDraft(d)
      }
      if (run === context && thread === current?.thread.id && input === $('ownerText')) {
        if (!replay && input === $('ownerText') && pending(data))
          direct = { input, thread: data.thread.id, question: data.messages.at(-1)?.id }
        ++requests
        const composer = landingTransition && $('ownerComposeBox')
        const start = composer && composer.getBoundingClientRect()
        render(data, true)
        if (start && composer.isConnected && data.messages.length) {
          const end = composer.getBoundingClientRect()
          const easing = 'cubic-bezier(.2,.8,.25,1)'
          composer.animate(
            [
              { transform: `translate(${start.left - end.left}px,${start.top - end.top}px)` },
              { transform: 'none' },
            ],
            { duration: 320, easing },
          )
          $('ownerList').animate(
            [
              { opacity: 0, transform: 'translateY(6px)' },
              { opacity: 1, transform: 'none' },
            ],
            { duration: 240, delay: 80, fill: 'backwards', easing },
          )
        }
      }
    } finally {
      if (run === context) {
        busy = false
        if (active()) fit()
        if (landingTransition) landing.classList.remove('homeSubmitting')
      }
    }
  }
  const created = new Map()
  const receiptLink = ({ id, title }) =>
    `<button type="button" class="subtle" data-pilot="draftVisit" data-id="${esc(id)}">${ic('external', 16)}${metaLine([title, tr('打开项目', 'Open project')])}</button>`
  function showCreated() {
    if (context || !$('ownerDecisions')) return
    set('ownerDecisions', (created.get(current?.thread.id) || []).map(receiptLink).join(''))
  }
  function projectCreated(thread, id, title) {
    if (!context && view().dialog === 'pick') closeSheet()
    if (thread) {
      const receipts = created.get(thread) || []
      if (!receipts.some((r) => r.id === id)) receipts.push({ id, title })
      created.set(thread, receipts)
      if (!context && current?.thread.id === thread) {
        showCreated()
        if (
          $('ownerDecisions')?.getBoundingClientRect().bottom <=
          $('ownerList')?.getBoundingClientRect().bottom
        )
          return
      }
    } else if (!context && !current?.messages.length) {
      created.set('', [{ id, title }])
      refreshHome()
      return
    }
    toast(tr('项目已创建', 'Project created'))
  }
  function bound(thread, id) {
    if (threads.get('') === thread) remember('', null)
    remember(id, thread)
    current = null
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
      <strong ${searching ? 'hidden' : ''}>${archive ? tr('已归档', 'Archived') : tr('历史对话', 'Chat history')}</strong>
      <input id="threadQuery" placeholder="${tr('搜索标题、消息', 'Search titles and messages')}" type="search" maxlength="256" value="${esc(q)}" aria-label="${tr('搜索对话', 'Search chats')}" ${searching ? '' : 'hidden'}>
      ${icon('threadSearch', searching ? 'close' : 'search', searching ? tr('收起搜索', 'Close search') : tr('搜索对话', 'Search chats'), `aria-expanded="${searching}"`)}
      ${icon('archiveList', 'archive', archive ? tr('返回历史对话', 'Back to chat history') : tr('查看归档', 'View archive'), `aria-pressed="${archive}" data-archive="${archive}"`)}
      </div>${
        archive && canPurge
          ? `<div id="clearArchivedChats" class="purgeBar" hidden>${btn('clearChats', tr('清空对话归档', 'Clear chat archive'), 'trash', 'aria-haspopup="dialog"')}</div>`
          : ''
      }<div id="threadList"></div>`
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
      let threads, draft_scope
      try {
        ;({ threads, draft_scope } = await api('list', ctx, { q: query }))
        if (valid(rev) && draft_scope && current && !current.thread.id && current.draft_scope !== draft_scope)
          await load('read', { thread: '' })
      } catch (error) {
        if (valid(rev)) {
          list.inert = false
          set(
            'threadList',
            emptySearch(error.message) + btn('reloadHistory', tr('重新打开', 'Reopen'), 'chatHistory'),
          )
        }
        return
      }
      if (!valid(rev)) return
      list.inert = false
      const tokens = words(query),
        snippet = searchSnippet(query, esc)
      const local = []
      if (!archive && draft_scope) {
        for (const key of slots(draft_scope)) {
          const d = localDraft(key, draft_scope)
          if (!d) continue
          const files = (d.restoring || d.files || []).filter(Boolean)
          const fields = [
            d.text?.trim(),
            ...files.map(attachmentName),
            ...(d.claims || []).map((c) => c.label),
            ...(d.quotes || []).map((q) => q.quote),
            ...(d.missing || []).map((m) => m.label),
          ].filter(Boolean)
          if (!fields.length) fields.push(tr('附件', 'Attachment'))
          let title = fields.find((field) => !tokens.length || matches(tokens, field))
          if (!title) {
            const attachment = files.find((f) => matches(tokens, f.name))
            if (attachment) title = attachmentName(attachment)
          }
          if (!title) {
            if (!matches(tokens, ...fields, ...files.map((f) => f.name))) continue
            title = fields.join('\n')
          }
          local.push(`<div data-here="${key === draftKey()}"><button class="pilotThread subtle" data-pilot="openDraft"
            data-slot="${esc(key)}"><span>${snippet(title)}</span></button><small title="${tr('草稿仅在此标签页可见', 'Drafts are only visible in this tab')}">${tr('本页草稿', 'Tab draft')}</small></div>`)
        }
      }
      list.draftScope = draft_scope
      const clear = $('clearArchivedChats')
      if (clear) clear.hidden = !!query || !threads.some((t) => t.archived)
      set(
        'threadList',
        local.join('') +
          threads
            .filter((t) => t.archived === archive)
            .map((t) => {
              const row = `data-thread="${esc(t.id)}"`
              return `<div data-here="${t.id === current?.thread.id}">
          <button class="pilotThread subtle" data-pilot="thread" ${row}>${t.kind === 'preset' ? ic('library', 15) : ''}<span>${snippet(t.title)}</span>${t.match ? `<small>${snippet(t.match)}</small>` : ''}</button>
          ${icon('star', 'star', t.favorite ? tr('取消收藏', 'Unfavorite') : tr('收藏', 'Favorite'), row + ` data-bool="${t.favorite}" aria-pressed="${t.favorite}"`)}
          ${icon('rename', 'pencil', tr('重命名', 'Rename'), row + ` data-title="${esc(t.title)}"`)}
          ${icon('archive', 'archive', archive ? tr('恢复', 'Restore') : tr('归档', 'Archive'), row + ` data-bool="${t.archived}"`)}
          ${archive && canPurge ? icon('deleteChat', 'trash', tr('永久删除', 'Delete permanently'), row + ' aria-haspopup="dialog"') : ''}</div>`
            })
            .join('') ||
          emptySearch(
            query
              ? archive || !draft_scope
                ? tr('未找到对话', 'No matches')
                : tr('未找到对话。草稿请回原标签页查找', 'No matches. Check the original tab for drafts.')
              : archive
                ? tr('暂无归档', 'No archived chats')
                : tr('暂无对话', 'No chats yet'),
          ),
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
      const clear = $('clearArchivedChats')
      if (clear) clear.hidden = true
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
    if (b?.label.id === id && !b.goals.some((key) => run.goals[key]?.refutes))
      return { kind: 'block', key: b.id, run: run.id, label: id + ' ' + b.label.fullLabel, statement: b.name }
  }
  // The server's project index describes the latest workspace. Rank the same
  // kinds of results from this cut before counting or paginating them.
  function replayHits(query) {
    const { run, f, lib, entities } = view()
    const phrase = fold(query.trim()),
      tokens = words(query),
      formula = formulaMatch(query, esc),
      rows = []
    function add(item, target, id) {
      if (!tokens.length) return rows.push({ score: 0, item })
      const hit = formula?.claim(target, item.label)
      if (formula && !hit) return
      const names = [id, item.label, item.decl, item.key].map(fold)
      if (!formula && !matches(tokens, ...names, item.statement)) return
      const score =
        hit?.score ?? (names.includes(phrase) ? 3 : names.some((n) => n.startsWith(phrase)) ? 2 : 1)
      if (hit) item.statement = hit.text
      rows.push({ score, item })
    }
    for (const [key, n] of f.nodes) {
      if (n.group || n.definition) continue
      const { id, fullLabel: label } = entities.claim(key)
      add({ kind: 'claim', run: run.id, key, label, statement: n.statement, decl: n.decl }, n, id)
    }
    for (const b of lib?.blocks || []) {
      const { id, fullLabel } = b.label
      const refutes = b.goals.map((key) => run.goals[key]?.refutes).find(Boolean)
      if (refutes) {
        if (![id, b.name, b.name.split('.').at(-1)].map(fold).includes(phrase)) continue
      } else if (b.reused || (b.goals.length && b.kind !== 'definition')) continue
      const item = {
        kind: 'block',
        run: run.id,
        key: b.id,
        label: id + ' ' + fullLabel,
        statement: b.name,
        decl: b.name,
        display_id: id,
        refutes,
      }
      add(item, { statement: b.name, header: b.signature }, id)
    }
    return rows.sort((a, b) => b.score - a.score).map((r) => r.item)
  }
  function search(restore) {
    const ctx = runKey(),
      state = restore || states.get(ctx) || { q: '', scope: ctx ? 'project' : 'projects' }
    set(
      'sheetBody',
      `<div class="pilotFilter"><select id="pilotScope" aria-label="${tr('检索范围', 'Search scope')}">${Object.entries(
        modes,
      )
        .filter(([k]) => ctx || ['projects', 'presets'].includes(k))
        .map(([k, v]) => `<option value="${k}"${k === state.scope ? ' selected' : ''}>${v}</option>`)
        .join('')}</select>
      <input id="pilotQ" type="search" value="${esc(state.q)}" placeholder="${tr('名称、关键词…', 'Name or keyword…')}" autocomplete="off" maxlength="256" aria-label="${tr('搜索关键词', 'Search keywords')}"></div>
      <div class="queryInfo"><span id="hitCount" role="status"></span><small>${tr('↑ ↓ 选择　↵ 打开', '↑ ↓ Select   ↵ Open')}</small></div>
      <div id="pilotResults" class="pilotHits"></div>`,
    )
    const input = $('pilotQ'),
      scopeBox = $('pilotScope'),
      list = $('pilotResults')
    let delay, card
    const valid = (rev) => input.isConnected && ctx === runKey() && rev === searchToken
    function draw(e, probe = false) {
      clearTimeout(delay)
      const rev = ++searchToken,
        q = input.value,
        scope = scopeBox.value
      if (e) restore = null
      states.set(ctx, { q, scope })
      card = null
      set('pilotResults', '')
      list.inert = true
      list.setAttribute('aria-busy', 'true')
      if (e?.isComposing) return
      if (!q.trim() && scope.endsWith('mathlib')) {
        list.inert = false
        list.removeAttribute('aria-busy')
        set('hitCount', 'Mathlib')
        set('pilotResults', emptySearch(tr('输入声明名', 'Enter a declaration name')))
        return
      }
      set(
        'hitCount',
        scope.endsWith('mathlib')
          ? tr(
              scope === 'system_mathlib' ? '正在检索本机 Mathlib…' : '正在检索 Mathlib…',
              `Searching ${modes[scope]}…`,
            )
          : tr('检索中…', 'Searching…'),
      )
      let localResults
      const read = async (more) => {
        if (!valid(rev)) return
        // The first library response will redraw the search. Don't publish a
        // partial result count while signatures for this frame are in flight.
        const { f, lib, libLoading } = view()
        if (scope === 'project' && f?.historical && f.nodes.size && !lib && libLoading) return
        try {
          const offset = more ? card.results.length : 0
          const exact = scope === 'project' && numberedHit(q)
          let data
          if (exact) data = { results: [exact], total: 1, query: q, scope }
          else if (scope === 'project' && f?.historical) {
            localResults ??= replayHits(q)
            data = {
              results: localResults.slice(offset, offset + 24),
              total: localResults.length,
              query: q,
              scope,
            }
          } else
            data = await api('search', ctx, { query: q, scope, offset, ...(probe ? { probe: true } : {}) })
          if (!valid(rev)) return
          card = more ? { ...data, results: card.results.concat(data.results) } : data
          const { results, total } = card
          const recent = !q.trim() && scope === 'projects'
          set(
            'hitCount',
            recent
              ? tr('最近项目', 'Recent projects')
              : q.trim()
                ? `${total} ${tr('项结果', total === 1 ? 'result' : 'results')}`
                : `${total} ${tr('项', total === 1 ? 'item' : 'items')}`,
          )
          const exactLookup =
            scope.endsWith('mathlib') &&
            !probe &&
            /^[\p{L}_][\p{L}\p{N}_'.]*\.[\p{L}_][\p{L}\p{N}_']*$/u.test(q.trim()) &&
            !results.some((i) => i.decl === q.trim())
          const shown = results.length
          const top = more ? list.scrollTop : 0
          set(
            'pilotResults',
            hits(card, true) +
              (exactLookup
                ? '<button class="queryMore" data-exact>' +
                  tr('用 Lean 核对完整名称', 'Check exact name in Lean') +
                  '</button>'
                : '') +
              (shown < total ? `<button class="queryMore">${tr('显示更多', 'Show more')}</button>` : ''),
          )
          list.inert = false
          const check = list.querySelector('[data-exact]')
          if (check) check.onclick = () => draw(null, true)
          const next = list.querySelector('.queryMore:not([data-exact])')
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
            set('hitCount', tr('检索失败', 'Search failed'))
            set(
              'pilotResults',
              emptySearch(error.message) +
                (scope === 'mathlib'
                  ? btn('localMathlib', tr('搜索本机 Mathlib', 'Search local Mathlib'), 'search')
                  : scope === 'system_mathlib'
                    ? btn('installMathlib', tr('准备 Mathlib', 'Set up Mathlib'), 'book')
                    : btn('retrySearch', tr('重试', 'Retry'), 'history')),
            )
          }
        } finally {
          if (valid(rev)) {
            list.inert = false
            list.removeAttribute('aria-busy')
          }
        }
      }
      delay = setTimeout(() => read(false), !e || !q.trim() ? 0 : scope.endsWith('mathlib') ? 550 : 160)
    }
    input.oninput = draw
    input.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.isComposing && scopeBox.value.endsWith('mathlib')) {
        e.preventDefault()
        draw(null, true)
      }
    }
    scopeBox.onchange = (e) => {
      draw(e)
      input.focus()
    }
    draw()
  }

  function settingsPopup(...args) {
    const restore = readerSelection()
    popup(...args)
    if (restore) modal.addEventListener('close', restore, { once: true })
    preferencesButton.setAttribute('aria-expanded', 'true')
    const body = modal.querySelector('.spaceBody')
    if (body.querySelector('.cnTabs')) {
      addLanguageSwitch?.(modal.querySelector('.spaceHead'), () => !!body.querySelector('[aria-busy=true]'))
      return
    }
    let edited = false
    const markEdited = () => {
      edited = true
    }
    body.addEventListener('input', markEdited)
    body.addEventListener('change', markEdited)
    addLanguageSwitch?.(modal.querySelector('.spaceHead'), () => edited)
  }
  async function preferences(initialPage, retry = true) {
    if (initialPage === 'feedback') return feedback?.open()
    const context = runKey()
    const thread = active() && current?.thread?.run === context ? current.thread.id : ''
    const scoped = (fields) => api('settings', context, { thread, ...fields })
    const { settings: s } = await scoped()
    if (context !== runKey()) return retry ? preferences(initialPage, false) : undefined
    if (Object.hasOwn(s, 'model_override')) {
      const { connectionSettings } = await import('./connections.js')
      return connectionSettings({
        initialPage,
        feedbackButton: feedback?.button,
        onboarding: view().onboarding,
        ic,
        esc,
        post,
        modal,
        popup: settingsPopup,
        context,
        s,
        view,
        toast,
        projectPane: context && view().run?.budget ? $('budgetPanel') : null,
        applyPilot: scoped,
        refresh: (data, prefs) => {
          if (prefs) Object.assign(view().prefs, prefs)
          const choices = view().choices
          choices?.splice(0, choices.length, ...data.choices)
          poll()
        },
      })
    }
    const choices = [...new Set([s.model, ...(view().choices || [])])]
    settingsPopup(
      tr('助手设置', 'Assistant settings'),
      `<label class="spaceField">${tr('模型', 'Model')}<select id="pilotModel">${choices.map((c) => `<option>${esc(c)}</option>`).join('')}</select></label>
      <label class="spaceField">${tr('订阅保留 %', 'Reserve %')}<input id="pilotFloor" type="number" placeholder="${tr('不限', 'No limit')}" min="1" max="100" value="${esc(s.min_remaining_percent)}"></label>
      <label class="spaceField">${tr('操作权限', 'Permissions')}<select id="pilotAccess"><option value="confirm">${tr('变更前确认', 'Confirm changes')}</option><option value="read">${tr('只读', 'Read-only')}</option></select></label>
      <small>${s.project_floor ? tr('本项目至少保留 ', 'Project reserve ') + s.project_floor + '% ' : ''}${tr('助手累计', 'Pilot total')} ${s.calls} ${tr('次请求', s.calls === 1 ? 'request' : 'requests')}${s.tokens != null ? ' ' + s.tokens.toLocaleString() + tr(' Token', ' tokens') : ''}</small>`,
      (context ? btn('settings', tr('项目设置', 'Project settings'), 'settings') : '') +
        btn('applyPrefs', tr('保存', 'Save'), '', '', 'primary'),
    )
    $('pilotAccess').value = s.access || 'confirm'
  }
  let proposal, direct
  async function requireWrite() {
    const then = context
    const { settings } = await api('settings', context)
    if (settings.access === 'read') throw new Error(tr('助手处于只读模式', 'Pilot is in read-only mode'))
    if (then !== runKey() || !view().connected || view().through != null)
      throw new Error(tr('请先返回实时项目', 'Return to the live project first'))
  }
  function conversationFiles() {
    const thread = current?.thread.id,
      run = context
    if (!thread) return []
    return [...current.messages].reverse().flatMap((m) => {
      if (m.prior_connection) return []
      const refs = m.card?.papers?.flatMap((p) => p.files) || []
      return (m.files || []).map((f) => {
        const pin = refs.find((ref) => ref.name === f.name)
        const label =
          (pin?.format === 'pdf' ? f.name.replace(/\.pdf\.txt$/i, '.pdf') : f.name) +
          '  ' +
          time(m.time, true) +
          '  #' +
          m.id
        return {
          label,
          read: () =>
            api('commission_file', run, {
              thread,
              at: m.id,
              name: f.name,
              key: pin?.key,
              edition: pin?.edition,
            }),
        }
      })
    })
  }
  async function create(card, start = false) {
    if (card) await requireWrite()
    const d = draft(),
      p = card?.params
    if (d.missing.length)
      throw new Error(tr('请重选或移除失效附件', 'Reselect or remove missing attachments'))
    if (d.reading) throw new Error(tr('请等待文档解析完成', 'Wait for the documents to finish processing'))
    const thread = !context && current?.messages.length ? current.thread.id : ''
    if (thread && pending(current)) throw new Error(tr('请先停止当前回复', 'Stop the current reply first'))
    if (!thread && !d.files.length && !d.text && !card) return studio.newProject()
    const files = []
    for (const file of d.files) files.push(file.shelf ? await libraryFile(file.shelf, file.name) : file)
    if (d !== draft()) return
    const selected = await readFiles(files)
    if (d !== draft()) return
    const problem = p?.value || d.text || ''
    const initial = {
      problem,
      title: p?.title,
      files: selected.map((f, i) => (files[i].pages || files[i].shelf ? files[i] : f)),
      mode: p?.mode || 'economy',
      max_agents: p?.max_agents || 4,
      lean_slots: p?.lean_slots || 0,
    }
    return studio.newProject({ initial, thread, start, conversation: conversationFiles() })
  }
  function changeTitle({ action: a, params: p }) {
    if (a === 'archive')
      return p.value === 'true' ? tr('归档项目', 'Archive project') : tr('恢复归档项目', 'Restore project')
    if (a === 'favorite')
      return p.value === 'true' ? tr('收藏项目', 'Favorite project') : tr('取消收藏', 'Unfavorite')
    if (a === 'guide' && p.operation)
      return {
        priority: tr('优先推进', 'Prioritize'),
        release: tr('恢复常规调度', 'Restore normal scheduling'),
        replan: tr('重新规划', 'Replan'),
      }[p.operation]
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
          const amount = (n) => (n == null ? tr('不限', 'No limit') : budgetValue(k, n))
          return pair(
            amount(before[k]),
            amount(v),
            k === 'min_remaining_percent' ? tr('订阅保留', 'Quota reserve') : limits[k],
          )
        })
        .join('')
    if (a === 'mode') return pair(runModes[before]?.label || before, runModes[p.value]?.label)
    if (a === 'lean_concurrency')
      return pair(Number(before) || tr('自动', 'Auto'), Number(p.value) || tr('自动', 'Auto'))
    if (a === 'rename' || a === 'concurrency') return pair(before || projectName(view().run), p.value)
    if (a === 'guide') {
      const item = p.goal && view().f?.nodes.has(p.goal) && view().entities.claim(p.goal)
      const scope = item
        ? item.id + ' ' + item.label
        : p.goal || (p.operation === 'replan' ? tr('全部受阻分支', 'All blocked branches') : '')
      return (scope ? `<b>${esc(scope)}</b>` : '') + `<p>${esc(p.value)}</p>`
    }
    return ''
  }
  function briefStatus(key) {
    const record = view().run?.planning?.receipts?.[key]
    if (!record || record.status === 'recorded')
      return { phase: 'recorded', label: tr('已记录', 'Recorded'), glyph: 'clock', detail: '' }
    const { status, detail, count } = record
    const label = {
      received: tr('Manager 已读取', 'Read by Manager'),
      active: tr('已优先安排', 'Prioritized'),
      applied: count
        ? `${tr('已解除', 'Cleared')} ${count} ${tr('项阻塞', 'blockers')}`
        : tr('已执行', 'Applied'),
      skipped: tr('未执行', 'Skipped'),
      finished: tr('优先安排已结束', 'Priority ended'),
    }[status]
    return {
      phase: status,
      label,
      glyph: status === 'skipped' ? 'alert' : status === 'active' ? 'branch' : 'tick',
      detail: detail && detail !== label && (status === 'skipped' || status === 'finished') ? detail : '',
    }
  }
  function actionCard(card, attrs) {
    if (!card.risk && !card.applied)
      return `<small class="pilotBound">${tr('旧版提议，请重新生成', 'Old proposal. Generate it again.')}</small>`
    const title = changeTitle(card),
      a = card.action,
      high = card.risk === 2
    const plan = a === 'guide' && card.params.operation
    const guide = plan
      ? card.state === 'running'
        ? tr(
            '下次调度时处理，在途任务保持不变',
            'Applies at the next scheduling step. In-flight tasks continue.',
          )
        : tr('继续运行后处理', 'Applies when you resume')
      : tr('供 Manager 下次规划参考', 'For the next planning step by Manager')
    const impact =
      card.impact ||
      {
        drain: tr('在途任务完成后暂停', 'Pause after in-flight tasks finish'),
        resume: tr('继续使用模型额度', 'Resume using model credits'),
        guide,
      }[a]
    const action = high
      ? tr('查看影响', 'Review impact')
      : {
          guide: plan ? tr('确认提交', 'Confirm submission') : tr('确认发送', 'Confirm send'),
          resume: tr('确认继续', 'Confirm resume'),
          drain: tr('确认暂停', 'Confirm pause'),
          archive:
            card.params.value === 'true'
              ? tr('确认归档', 'Confirm archive')
              : tr('确认恢复', 'Confirm restore'),
        }[a] || tr('确认修改', 'Confirm changes')
    const detail = changeDetail(card)
    const receipt = {
      drain: tr('已请求交接后暂停', 'Requested pause after handoff'),
      resume: tr('已请求继续', 'Resume requested'),
      pause: tr('已请求暂停', 'Pause requested'),
      stop: tr('已请求终止', 'Stop requested'),
      budget: tr('预算已更新', 'Budget updated'),
      mode: tr('运行模式已更新', 'Run mode updated'),
      rename: tr('项目已重命名', 'Project renamed'),
      concurrency: tr('并发已更新', 'Concurrency updated'),
      lean_concurrency: tr('Lean 并发已更新', 'Lean slots updated'),
      favorite:
        card.params.value === 'true'
          ? tr('已收藏', 'Added to favorites')
          : tr('已取消收藏', 'Removed from favorites'),
      archive: card.params.value === 'true' ? tr('已归档', 'Archived') : tr('已恢复', 'Restored'),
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
            receipt: card.applied ? receipt || tr('已提交', 'Submitted') : '',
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
          tr('返回对话', 'Back to chat'),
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
        throw new Error(
          tr('项目状态已变，请重新生成建议', 'Project state changed. Request another suggestion.'),
        )
      if (a === 'preset') return view().presets.save()
      if (run.can_revise === false || run.owner === 'human')
        return studio.newProject({ copy: run.id, suggestion: p.value })
      const original = current.messages.findLast((v) => v.id < m.id && v.role === 'user')
      return view().references.amend(p.value, original?.text, p)
    }
    return confirmAction(m)
  }
  async function confirmAction(m, challenge) {
    const { card } = m,
      { run } = view(),
      thread = current.thread.id
    if (!view().connected || view().through != null)
      throw new Error(tr('请先返回实时项目', 'Return to the live project first'))
    if (!run || run.id !== card.run || run.state !== card.state || run.revision !== card.revision)
      throw new Error(
        tr('项目状态已变，请重新生成建议', 'Project state changed. Request another suggestion.'),
      )
    if (card.action === 'budget') checkBudget(card.params)
    const result = await apiThread('confirm_action', { at: m.id, proposal: card.proposal, challenge })
    const same = () => current?.thread.id === thread && runKey() === run.id && active()
    if (result.challenge) {
      if (!same() || modal.open || document.querySelector('dialog[open]')) return
      proposal = { m, challenge: result.challenge }
      const stop = card.action === 'stop'
      const label = stop
        ? tr('确认终止', 'Confirm stop')
        : card.action === 'pause'
          ? tr('确认暂停', 'Confirm pause')
          : tr('确认修改', 'Confirm changes')
      popup(
        changeTitle(card),
        `<p>${esc(projectName(run))}</p><div class="pilotChange">${changeDetail(card)}</div>
        <p class="proposalWarning">${ic('alert', 16)}${esc(card.impact)}</p>`,
        btn('dismiss', tr('取消', 'Cancel')) +
          btn('apply', label, '', '', stop ? 'primary irreversible' : 'primary'),
      )
      return
    }
    if (same()) {
      if (challenge && proposal?.m === m) modal.close()
      sync(m, result.card)
      toast(tr('已提交', 'Submitted'))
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
  function forgetDeleted({ projects, threads: deleted }) {
    for (const id of [...projects, ...deleted]) {
      created.delete(id)
      drafts.delete(id)
      older.delete(id)
      for (const key of ['draft.', 'quotes.', 'confirm.']) saved(key + id, null)
    }
    for (const id of projects) {
      for (const slot of Object.values(slotIndex(id)).flat()) {
        if (!slot.startsWith(id + '.')) continue
        drafts.delete(slot)
        saved('draft.' + slot, null)
      }
      draftSlots.delete(id)
      saved('slots.' + id, null)
      remember(id, null)
      states.delete(id)
      attached.delete(id)
    }
    if (deleted.includes(threads.get(context))) remember(context, null)
    if (projects.includes(context) || deleted.includes(current?.thread.id)) {
      ++requests
      clearTimeout(timer)
      current = direct = null
    }
    repliesChanged()
  }
  async function click(b, mode) {
    const { pilot: op, at, thread, index, bool } = b.dataset
    const m = current?.messages.find((m) => m.id === Number(at))
    const input = $('ownerText')
    if (op === 'manualFeedback') return feedback?.openNew()
    if (op === 'openIssue') return feedback?.open(Number(b.dataset.issue))
    if (op === 'recoverDraft') return recoverDraft()
    if (op === 'sourceClaim') return visitSource(m?.claim_refs?.[Number(index)])
    if (op === 'sourceProject') return visitSource(m?.card?.project_sources?.[Number(index)])
    if (op === 'reviewCollections' && m?.card?.action === 'organize_collections' && !context) {
      await requireWrite()
      return view().collections?.review(m.card.params)
    }
    if (['applyArchive', 'undoArchive'].includes(op) && m?.card?.action === 'archive_projects')
      return archive.apply(m, b)
    if (op === 'dismiss') {
      historyPanel.restore = null
      return modal.close()
    }
    if (Object.hasOwn(feedbackCommands, op) && m?.card?.action === 'feedback') return changeFeedback(m, op)
    if (op === 'enlarge') return previewImage(b.querySelector('img'))
    if (op === 'getPaper' || op === 'localPaper') return candidate(b)
    if (op === 'attachPaper') return addPaper(b)
    if (op === 'paperRead' || op === 'paperDownload') return documentAction(b)
    if (op === 'draftVisit') return select(b.dataset.id)
    if (['draftEdit', 'draftCollection', 'draftUndo', 'draftConfirm'].includes(op))
      return draftAction(m, b, mode)
    if (op === 'previewClaim') return previewClaim(index)
    if (op === 'previewFile') return previewFile(index, b)
    if (['remove', 'attach', 'reselect'].includes(op) && draft().reading) return
    if (op === 'minimize') {
      closeSheet()
      return watch()
    }
    if (op === 'hideTask') {
      await acknowledge(b.dataset)
      return watch()
    }
    if (op === 'returnTask') return openTask(b.dataset.run, thread)
    if (op === 'viewPreset' && m) {
      const pin =
        m.card.type === 'saved' ? m.card : current.preset?.key === m.card.key && current.preset.result
      if (pin) return view().presets.jump(pin.id, pin.version)
    }
    if (op === 'adjust') {
      input.focus()
      input.placeholder = tr('例如，按定义和引理重新分组', 'For example, regroup definitions and lemmas')
      return
    }
    if (op === 'revise' && m) {
      await requireWrite()
      return organize({ run: context }, current.thread.id, m.id)
    }
    if (op === 'publish' || op === 'configure' || op === 'preview') {
      const t = current?.preset
      if (op === 'preview' && m?.card?.preview && m.card.key !== t?.key) {
        const r = m.card.preview
        if (r.token && r.expires * 1000 <= Date.now()) throw new Error(taskStages.expired)
        return view().presets.preview(r.token ? { token: r.token } : { id: r.id, version: r.version })
      }
      const r = t?.result
      if (!t || (at && t.key !== m?.card?.key) || running(t))
        throw new Error(tr('整理结果已变化', 'Results changed'))
      if (op === 'configure') return view().presets.reconfigure(t.request, current.thread.id)
      if (op === 'preview') {
        const file = r.focus?.[Number(b.dataset.fileIndex || 0)]
        return view().presets.preview(
          t.stage === 'published' || r.unchanged ? { id: r.id, version: r.version } : { token: r.token },
          file?.path,
          file?.line,
        )
      }
      if (pending(current)) throw new Error(tr('请等待助手回复', 'Wait for Pilot to reply'))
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
    if (op === 'prompt' || op === 'fillPrompt') {
      if (
        context ||
        !$('homePrompts') ||
        $('homePrompts').hidden ||
        !b.isConnected ||
        !current ||
        current.messages.length ||
        !input ||
        input.value
      )
        return
      if (op === 'fillPrompt') {
        input.value = b.dataset.answer
        input.dispatchEvent(new Event('input', { bubbles: true }))
        input.focus()
        input.setSelectionRange(input.value.length, input.value.length)
        return
      }
      const index = view().index
      if (b.dataset.runs.split(' ').some((id) => id && !index.some((row) => row.id === id && !row.archived)))
        return refreshHome()
      return send(b.dataset.answer)
    }
    if (op === 'toggleRecent') {
      saved('recentFold', saved('recentFold') !== true)
      return refreshHome()
    }
    if (op === 'search') return togglePanel('search')
    if (op === 'attach' || op === 'reselect') {
      const target = draft()
      const missing = op === 'reselect' && target.missing[index]
      if (missing?.kind === 'claim')
        return view().f?.nodes.has(missing.key) ? navigate('node', missing.key) : openSheet('claims')
      if (missing?.kind !== 'photo' && attachedCount(target) >= fileLimit)
        return toast(tr('已附 8/8，先移除一份再添加', '8/8 files. Remove a file to add another.'))
      if (missing && missing.kind !== 'shelf') return $('ownerFiles').click()
      return attachmentMenu(
        b,
        $('ownerFiles'),
        ic,
        esc,
        [...target.files, ...(target.kept || []).map((name) => ({ name }))],
        (files) => {
          if (active() && target === draft()) addFiles(files)
        },
        false,
        {
          run: context,
          draft: !!current?.draft_scope,
          query: missing?.source,
          label(id) {
            const project = view().index.find((p) => p.id === id)
            return project && projectName(project)
          },
        },
      )
    }
    if (op === 'create') return create()
    if (op === 'organize') return view().presets.save()
    if (op === 'preferences') return preferences()
    if (op === 'credentials') return preferences('credentials')
    if (op === 'setupCodex' && view().onboarding) return preferences('environment')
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
      return toast(tr('已保存', 'Saved'))
    }
    if (op === 'localMathlib') {
      $('pilotScope').value = 'system_mathlib'
      return $('pilotScope').onchange()
    }
    if (op === 'installMathlib') {
      modal.close()
      return view().presets.ensureSystem('mathlib')
    }
    if (op === 'retrySearch') return $('pilotQ').oninput()
    if (op === 'hit') {
      const { kind, run, key, version, decl } = b.dataset,
        origin = runKey(),
        fromSearch = !!b.closest('#pilotResults')
      const visit = async () => {
        modal.close()
        if (kind === 'project') return select(run)
        if (kind === 'preset') return view().presets.jump(key, Number(version), decl)
        return navigate(kind === 'claim' ? 'node' : 'block', key, run, fromSearch)
      }
      if (!fromSearch) return visit()
      // A global hit or a browser Forward action can refer to a different cut.
      const available = () => {
        const { f, lib } = view()
        if (run !== runKey() || !f) return true
        if (!f.historical) {
          if (kind === 'claim' && !f.nodes.has(key)) {
            toast(tr('该命题已不可用', 'This claim is no longer available'))
            return false
          }
          return true
        }
        if (kind === 'claim' && !f.nodes.has(key))
          toast(tr('该时刻暂无此命题', 'Claim unavailable at this moment'))
        else if (kind === 'block' && !lib?.byId.has(key))
          toast(tr('该时刻暂无此声明', 'Declaration unavailable at this moment'))
        else return true
        return false
      }
      focusRow($('pilotQ'), b)
      const restoreSheet = rememberSheet(true)
      const restore = async () => {
        if (origin !== runKey()) {
          if (origin) await select(origin)
          else await navigate('home')
          if (origin !== runKey()) return
        }
        restoreSheet()
      }
      return followResult(restore, visit, '', available)
    }
    const archived = historyPanel.querySelector('[data-archive]')?.dataset.archive === 'true'
    if (op === 'threadSearch') return history('', archived, null, $('threadQuery').hidden)
    if (op === 'archiveList')
      return history($('threadQuery').value, !archived, null, !$('threadQuery').hidden)
    if (op === 'reloadHistory') return history($('threadQuery').value, archived)
    if (op === 'openDraft') {
      const scope = $('threadList').draftScope
      historyPanel.hidePopover()
      return start(b.dataset.slot, scope)
    }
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
    if (archived && canPurge && (op === 'deleteChat' || op === 'clearChats')) {
      const origin = context
      const query = $('threadQuery').value
      const position = { top: $('threadList').scrollTop, id: thread }
      const searching = !$('threadQuery').hidden
      historyPanel.hidePopover()
      const { reviewDeletion } = await import('./purge.js')
      const result = await reviewDeletion(
        { post, ic, esc, toast },
        { kind: 'chat', run: origin, ...(op === 'deleteChat' ? { id: thread } : { allArchived: true }) },
      )
      if (result) forgetDeleted(result)
      if (context !== origin || !active()) return
      if (!current) await load()
      return showHistory(query, true, position, searching)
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
      const title = b.dataset.title
      modal.historyRestore = [
        $('threadQuery').value,
        archived,
        { top: $('threadList').scrollTop, id: thread },
        !$('threadQuery').hidden,
      ]
      historyPanel.hidePopover()
      popup(
        tr('重命名对话', 'Rename chat'),
        `<input id="threadName" aria-label="${tr('对话名称', 'Chat name')}" maxlength="80" value="${esc(title)}">`,
        btn('name', tr('保存', 'Save'), '', `data-thread="${esc(thread)}"`, 'primary'),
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
    if (op === 'previewQuote') return previewQuote((at ? m : draft())?.quotes?.[index], b)
    if (op === 'remove') {
      draft()[b.dataset.clip].splice(Number(index), 1)
      draft().nonce = ''
      saveDraft()
      clips()
      return fit()
    }
    if (op === 'copy' && m) {
      await navigator.clipboard.writeText(m.text)
      return toast(tr('已复制', 'Copied'))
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
  document.addEventListener('click', (e) => {
    const arrow = e.target.closest('.commissionCard .creationArrow')
    if (arrow) {
      const submit = arrow.previousElementSibling
      if (submit.disabled || context) return
      return actionMenu(arrow, [
        [
          ic('plus', 16) + tr('后台创建项目', 'Create project in background'),
          () => runAction(submit, 'background'),
        ],
        [ic('play', 16) + tr('确认并运行', 'Confirm and run'), () => runAction(submit, 'run')],
      ])
    }
    runAction(e.target.closest('button[data-pilot]'))
  })
  async function runAction(b, mode) {
    if (!b || b.dataset.working) return
    const fold = b.closest('.pilotFold')
    if (fold?.getAttribute('aria-busy') === 'true') return
    b.dataset.working = '1'
    fold?.setAttribute('aria-busy', 'true')
    try {
      await click(b, mode)
    } catch (err) {
      if (fold?.isConnected) fold.open = true
      fail(err)
    } finally {
      delete b.dataset.working
      fold?.removeAttribute('aria-busy')
    }
  }
  const hasPendingAttachments = () =>
    attached.size > 0 ||
    [...drafts.values()].some(
      (d) => d.edit || d.reading || d.files?.length || d.images?.length || d.claims?.length || d.kept?.length,
    )
  function prepareReload() {
    if (busy || attached.size) return false
    for (const d of drafts.values()) {
      // A shelf reference can be resolved again. Local files and images
      // deliberately stay in memory, so never reload while they are attached.
      if (d.edit || d.reading || d.kept?.length || d.images.length || d.files.some((file) => !file.shelf))
        return false
      if (hasContent(d) && !saveDraft(d)) return false
    }
    for (const [base, slots] of draftSlots)
      if (Object.keys(slots).length && !saved('slots.' + base, slots)) return false
    return true
  }
  return {
    feedback,
    create: () => (current ? create().catch(fail) : studio.newProject()),
    projectCreated,
    refreshPapers,
    home,
    refreshHome,
    mount,
    start,
    bound,
    attach,
    organize,
    watch,
    replyBadges,
    hasPendingAttachments,
    prepareReload,
    connectionChanged() {
      if (!active()) return
      fit()
      if (view().connected) scheduleRead(0)
      else clearTimeout(timer)
    },
    search,
    forgetDeleted,
    preferences,
  }
}
