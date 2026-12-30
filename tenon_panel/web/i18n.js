// Resolve the locale before any module builds its label tables. A shared link
// can select a language without changing the visitor's saved preference.
const storageKey = 'tenon.language'
function normalize(value) {
  if (/^zh(-cn|-hans)?$/i.test(value)) return 'zh-CN'
  if (/^en(-[a-z]+)?$/i.test(value)) return 'en'
  return null
}
const requested = normalize(new URLSearchParams(globalThis.location?.search).get('lang'))
// The desktop launcher chooses a new loopback port on every start. Only the
// two locale codes can cross ports. Hosted replays use their own origin.
const desktop = globalThis.location?.hostname === '127.0.0.1'
function preference() {
  if (desktop) {
    try {
      const saved = document.cookie.match(/(?:^|;\s*)tenonLanguage=(en|zh-CN)(?:;|$)/)
      if (saved) return saved[1]
    } catch {
      // Cookie access may be blocked by the browser.
    }
  }
  try {
    return normalize(
      typeof window === 'undefined'
        ? globalThis.process?.env?.TENON_LANG
        : window.localStorage?.getItem(storageKey),
    )
  } catch {
    return null
  }
}
// Use the first browser language, including regional Chinese variants.
// An explicit choice in Settings takes precedence on later visits.
const browserLanguage = typeof window === 'undefined' ? null : window.navigator?.language
export const language = requested || preference() || (/^zh(?:-|$)/i.test(browserLanguage) ? 'zh-CN' : 'en')

// Keep per-request locale separate from the server process. Two windows
// can create projects in different languages at the same time.
export function apiFetch(url, options = {}) {
  const headers = new Headers(options.headers)
  headers.set('X-Tenon-Language', language)
  return fetch(url, { ...options, headers })
}
export const isEnglish = () => language === 'en'
export const t = (zh, en) => (isEnglish() ? en : zh)

export const escapeText = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')

// Keep labels independent when a panel wraps. Only callers that already
// produce escaped markup (e.g. a search highlighter) supply a renderer.
export function metaLine(parts, render = escapeText) {
  const items = parts.filter((value) => value !== '' && value != null && value !== false)
  return items.length
    ? `<span class="metaLine">${items.map((x) => `<span>${render(x)}</span>`).join(' ')}</span>`
    : ''
}

export function keepLanguage(url) {
  if (requested) url.searchParams.set('lang', language)
  return url
}

export function installLanguage(prepare) {
  document.documentElement.lang = language
  // Only the initial, authored page shell has bilingual attributes. Text in
  // projects, user messages, editors and Lean files is never searched here.
  for (const el of document.querySelectorAll('[data-zh], [data-zh-title], [data-zh-label]')) {
    if (isEnglish()) break
    if (el.dataset.zh) el.textContent = el.dataset.zh
    if (el.dataset.zhTitle) el.title = el.dataset.zhTitle
    if (el.dataset.zhLabel) el.setAttribute('aria-label', el.dataset.zhLabel)
  }
  const target = t('en', 'zh-CN')
  function bind(button, dirty) {
    button.title = t('Switch to English', '切换到简体中文')
    button.setAttribute('aria-label', button.title)
    button.lang = target
    button.onclick = () => {
      if (prepare?.(dirty?.()) === false) return
      const next = new URL(location.href)
      next.searchParams.set('lang', target)
      try {
        localStorage.setItem(storageKey, target)
      } catch {
        // The explicit URL also works if storage is disabled.
      }
      if (desktop) {
        try {
          document.cookie = 'tenonLanguage=' + target + '; Path=/; Max-Age=31536000; SameSite=Strict'
        } catch {
          // The origin preference and the explicit URL still work.
        }
      }
      location.replace(next)
    }
  }
  // Setup and standalone replays have no settings dialog.
  const standalone = document.getElementById('language')
  if (standalone) {
    standalone.querySelector('span').textContent = t('EN', '中文')
    bind(standalone)
  }
  return (heading, dirty) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'settingsLanguage'
    button.innerHTML = `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65"><circle cx="12" cy="12" r="9.5"/><ellipse cx="12" cy="12" rx="4.3" ry="9.5"/><path d="M2.5 12h19"/></svg>${t('English', '简体中文')}`
    bind(button, dirty)
    heading.lastElementChild.before(button)
  }
}

// Match complete diagnostics only. Unknown details (including Lean output)
// stay verbatim so the user can copy them back into a terminal or issue.
const errors = new Map([
  ['请选择', 'Choose an option'],
  ['请确认反馈。', 'Review your feedback.'],
  ['已更新反馈图片。', 'Feedback images updated.'],
  ['暂时无法读取运行记录', 'Run log temporarily unavailable.'],
  ['源项目已更改，请核对后重新导出', 'Source changed. Review it and export again.'],
  ['请选择要分享的内容', 'Choose what to share.'],
  ['所选内容不可用，请重新选择', 'Selected content is unavailable. Choose again.'],
  ['请选择项目包或刷新项目列表', 'Choose an archive or refresh the project list.'],
  ['项目包为空或超过 2 GiB', 'Archive is empty or exceeds 2 GiB.'],
  ['未收到完整的项目包', 'The archive upload was incomplete.'],
  ['项目包缺少运行记录或工程', 'The archive has no project or journal.'],
  ['请先暂停项目或等待准备完成', 'Pause the project or wait for preparation to finish.'],
  [
    '无法确认项目包来源，请使用可信来源另行提供的完整 SHA-256 摘要',
    'Cannot verify this archive. Obtain the full SHA-256 digest separately from a trusted source.',
  ],
  ['项目包与所提供的 SHA-256 摘要不符', 'The archive does not match the supplied SHA-256 digest.'],
  ['正在导入其他项目，请稍后再试', 'Another import is in progress. Try again shortly.'],
  ['项目包含不支持的文件，请检查工程目录', 'Unsupported project files. Check the project directory.'],
  [
    '项目包超过 2 GiB 或展开后超过 8 GiB，请精简分享内容',
    'The package exceeds 2 GiB compressed or 8 GiB expanded. Select fewer items.',
  ],
  [
    '未能导入项目，请检查可用空间和本机权限',
    'Could not import the project. Check disk space and permissions.',
  ],
  ['未找到可读取的运行记录', 'No accessible run log found.'],
  ['仅接受本机访问', 'Only local access is allowed.'],
  ['请通过本机证明空间查看', 'Open the local proof workspace to view this.'],
  ['请通过本机证明空间操作', 'Use the local proof workspace.'],
  ['此项目不允许与 Owner 对话', 'Owner chat is disabled for this project.'],
  ['没有可读取的 LeanBlock', 'No readable Lean declaration.'],
  ['无法读取定义索引', 'Could not read the definition index.'],
  ['没有可读取的已验收证明', 'No verified proof is available.'],
  ['未找到该资源', 'Resource not found.'],
  ['请使用 JSON 提交请求', 'Send a JSON request.'],
  ['无效的请求长度', 'Invalid request length.'],
  ['PDF 文件不能超过 32 MiB', 'Each PDF must be 32 MiB or smaller.'],
  ['提交的内容过大', 'The request is too large.'],
  ['请检查连接设置与本机钥匙串', 'Check the connection settings and local keychain.'],
  [
    '钥匙串未授权，请在模型连接中重新授权',
    'Keychain access denied. Reauthorize the connection in Settings → Accounts & models.',
  ],
  ['临时密钥无需系统授权，请重新输入密钥', 'Re-enter your session key.'],
  ['密钥保存方式无效', 'Invalid key storage option.'],
  ['切换保存方式需重新输入密钥', 'Re-enter the API key to change its storage.'],
  ['当前连接没有可撤销的密钥', 'This connection has no key to revoke.'],
  ['临时密钥已失效，请在模型连接中重新输入', 'Session key expired. Re-enter it in Connections.'],
  [
    '当前会话无法访问 Windows 凭据管理器，请在 Windows 桌面登录后重试',
    'This session cannot access Windows Credential Manager. Sign in to the Windows desktop and try again there.',
  ],
  [
    '无法访问 Windows 凭据管理器，请检查当前登录会话',
    'Cannot access Windows Credential Manager. Check your sign-in session.',
  ],
  [
    'Windows 凭据管理器最多支持 2560 字节，请改用仅本次使用',
    'Windows Credential Manager accepts up to 2,560 bytes. Use Session only.',
  ],
  [
    '无法保存 API 密钥，请检查 Windows 凭据管理器',
    'Cannot save the API key. Check Windows Credential Manager.',
  ],
  [
    '无法删除旧密钥，请检查 Windows 凭据管理器',
    'Cannot remove the previous key. Check Windows Credential Manager.',
  ],
  [
    '未安装 secret-tool，请安装 libsecret-tools 或改用仅本次使用',
    'Install libsecret-tools or choose Session only.',
  ],
  ['无法访问 Secret Service，请解锁密钥环或改用仅本次使用', 'Unlock your keyring or choose Session only.'],
  ['未找到 API 密钥，请重新保存', 'API key not found. Enter and save it again.'],
  ['无法保存 API 密钥，请检查钥匙串', 'Could not save the API key. Check your keychain.'],
  ['无法删除旧密钥，请重新授权后重试', 'Could not remove the old API key. Reauthorize and retry.'],
  ['凭据服务不可用，请检查 Tenon 安装', 'Credential service unavailable. Check the Tenon installation.'],
  ['模型连接正在更新，请稍后重试', 'Connection update in progress. Try again shortly.'],
  [
    '单次授权已结束，后台任务仍无权访问钥匙串',
    'One-time access expired. Background jobs still lack keychain access.',
  ],
  ['未能刷新 Codex 模型，已保留原列表', 'Could not refresh Codex models. Kept the previous list.'],
  ['请先登录 Codex', 'Sign in to Codex first.'],
  ['请在设置中登录 Codex', 'Sign in to Codex in Tenon settings.'],
  ['账号验证失败，请检查 Codex 登录状态', 'Check your Codex sign-in in Tenon settings.'],
  ['Codex CLI 不兼容，请在环境设置中更新', 'Update Codex CLI in Environment settings.'],
  [
    'Codex 本机配置读取失败，请在环境设置中检查连接后重试',
    'Could not read the local Codex configuration. Check the connection in Environment settings and retry.',
  ],
  ['系统文件或内存资源不足，请稍后重试', 'This device is low on file or memory resources. Try again later.'],
  [
    '当前进程文件余量不足，请释放资源后重试',
    'This process is low on file descriptors. Free resources and retry.',
  ],
  ['模型服务异常，请稍后重试', 'The model service failed. Try again later.'],
  ['本机资源仍在占用，请稍后重试', 'This Mac is still busy. Try again later.'],
  [
    '当前 Codex 模型不可用，请在设置中切换模型',
    'This Codex model is unavailable. Choose another in settings.',
  ],
  ['Codex 拒绝了请求，请检查模型和 CLI 版本', 'Codex rejected the request. Check the model and CLI version.'],
  ['Codex 连接中断，请重试', 'Codex disconnected. Try again.'],
  ['Codex 响应超时，请重试', 'Codex timed out. Try again.'],
  [
    '授权未完成，请重试或换用另一种登录方式',
    'Sign-in did not finish. Try again or choose another sign-in method.',
  ],
  ['授权超时，请重新登录', 'Authorization timed out. Sign in again.'],
  ['登录已失效，请重新登录', 'Your session expired. Sign in again.'],
  ['模型设置已更新，请重新打开设置', 'Model settings changed. Reopen settings.'],
  ['授权已超时，请重试', 'Authorization timed out. Try again.'],
  ['请填写 API Key', 'Enter an API key.'],
  ['API Key 格式无效', 'Invalid API key format.'],
  ['请仅在 API Key 字段填写凭据', 'Enter credentials only in the API Key field.'],
  ['连接不存在', 'Connection not found.'],
  ['模型连接已更新，请重新打开设置', 'Connection changed. Reopen Settings.'],
  ['鉴权失败，请检查 API Key', 'Authentication failed. Check your API key.'],
  [
    '模型测试失败，请检查地址、密钥和模型设置',
    'Model test failed. Check the URL, API key and model settings.',
  ],
  ['请先更改正在使用此连接的默认模型', 'Switch the default model before removing this connection or model.'],
  ['请求格式无效，请刷新后重试', 'Invalid request. Refresh and try again.'],
  ['原件范围无效', 'Invalid document range.'],
  ['操作未完成，请检查项目文件和本机权限', 'Check your project files and local permissions.'],
  ['请选择要搜索的项目', 'Select a project to search.'],
  ['请选择目录用途', 'Select a purpose for this directory.'],
  ['当前系统请粘贴本机目录路径', 'Paste a path to a local directory.'],
  ['无法打开选择窗口，请粘贴本机目录路径', 'Could not open the folder picker. Paste a local path.'],
  ['请选择有效的项目', 'Select a valid project.'],
  ['请检查项目参数', 'Check the project settings.'],
  ['仅项目所有者可操作', 'Only the project owner can do this.'],
  ['工程尚未准备就绪', 'The project is not ready yet.'],
  ['请选择导出内容', 'Choose what to export.'],
  ['请选择打开的位置', 'Choose a location to open.'],
  ['无法打开该项目目录', 'Could not open the project directory.'],
  ['请复制目录路径后打开', 'Copy the directory path and open it locally.'],
  ['项目正在处理其他操作，请稍后重试', 'The project is busy. Try again shortly.'],
  ['请在暂停后重新读取', 'Pause the run and refresh.'],
  ['本项目正在处理其他操作', 'The project is already processing another action.'],
  ['此项目不允许该操作', 'This action is unavailable for this project.'],
  ['运行状态已变化，请刷新后重试', 'The run status changed. Refresh and try again.'],
  ['Owner 暂时无法回复，请检查 Codex 连接', 'Owner is unavailable. Check the Codex connection.'],
  ['暂时无法完成操作，请检查运行记录', 'Action failed. Check the run log.'],
  ['当前项目不可修改预算', 'This project does not allow budget edits.'],
  ['预算已在其他位置修改，请刷新后确认', 'The budget changed elsewhere. Refresh and review it.'],
  ['暂时无法保存预算，请稍后重试', 'Could not save the budget. Try again shortly.'],
  ['API Key 格式无效', 'Invalid API key format.'],
  ['API 地址无效', 'Invalid API endpoint.'],
  ['仅本机回环地址可使用 HTTP，其他连接请使用 HTTPS', 'Use HTTPS outside the local loopback interface.'],
  [
    '仅使用简短的公开检索词，请去掉项目引用、本地路径和敏感内容',
    'Use short public search terms. Remove project references, local paths and sensitive information.',
  ],
  ['公开关键词最多 128 字', 'Public searches are limited to 128 characters.'],
  ['会话设置无效', 'Invalid session settings.'],
  ['单张图片不能超过 4 MiB', 'Each image must be 4 MiB or smaller.'],
  ['图片损坏或格式不受支持，请重新选择图片', 'Corrupt or unsupported image. Choose another image.'],
  ['引用总长度不能超过 12,000 字', 'Quotes are limited to 12,000 characters in total.'],
  [
    '源码或配置中含敏感信息或本机路径，请先检查工程',
    'Review the project for sensitive information or local paths before exporting.',
  ],
  ['交付文件已变化，请先检查工程', 'The delivered files changed. Check the project before continuing.'],
  ['已更新委托。', 'Task updated.'],
  ['委托已准备好。', 'Your draft is ready.'],
  ['已恢复上一版委托。', 'Previous draft restored.'],
  ['项目集已更新，请刷新后重试', 'Collections changed. Reopen and try again.'],
  ['项目集设置无效', 'Check the collection settings.'],
  ['项目集不存在，请重新选择', 'This collection is no longer available. Choose another.'],
  ['已有同名项目集', 'That collection name is already in use.'],
  ['无法读取本机项目集', 'Cannot read local collections.'],
  ['请分批整理项目集', 'Organize fewer projects at a time.'],
  ['请在主页的交互对话中整理项目集', 'Organize collections from an interactive chat on Home.'],
  ['归档预览已变化，请重新确认', 'The archive preview changed. Review it again.'],
  ['删除预览已失效，请重新确认', 'This preview expired. Open a new preview.'],
  ['项目或对话已更改，请重新确认', 'The project or chat changed. Review it again.'],
  [
    '项目文件被占用或权限不足，请关闭相关程序后重试',
    'Project files are in use or access was denied. Close related apps and try again.',
  ],
  ['核验记录与当前工程不一致，请先复核工程。', 'The project changed. Review its verification records first.'],
  ['请先完成核验并生成交付记录。', 'Finish verification and prepare a delivery record first.'],
  [
    '交付说明生成失败，请检查模型连接和项目预算。',
    'Check your model connection and project budget before retrying.',
  ],
  ['请先检查当前项目状态。', 'Check the current project status before retrying.'],
  ['删除范围无效', 'Invalid deletion request.'],
  ['依赖声明已变化', 'A dependency declaration changed.'],
  ['接口已变化', 'The interface changed.'],
  ['前提已更新', 'Premises updated.'],
  ['已有成果未变化，无需重复核验。', 'Previous results are unchanged. No further check is needed.'],
  ['模型响应超时，请重试', 'The model timed out. Try again.'],
  ['模型输出中断，请重试', 'The reply was interrupted. Try again.'],
  ['模型服务繁忙，请稍后重试', 'The model is busy. Try again later.'],
  ['无法连接模型服务，请检查网络', 'Cannot reach the model. Check your network.'],
  ['对话过长，请新建对话', 'This chat is too long. Start a new chat.'],
  ['API 身份验证失败，请检查连接密钥', 'Authentication failed. Check the API key.'],
  ['API 用量受限，请检查余额或稍后重试', 'API limit reached. Check your balance or try again later.'],
  ['所选 API 模型不可用，请检查连接', 'This model is unavailable. Check the connection.'],
  ['API 拒绝请求，请检查模型与连接设置', 'Request rejected. Check the model and connection settings.'],
  ['API 暂时不可用，请重试', 'The API is unavailable. Try again.'],
  ['回复字段不符合要求，请重试', 'Invalid reply fields. Try again.'],
  ['回复过长，已被截断，请缩小问题范围', 'The reply was cut off. Narrow your question.'],
  ['回复格式错误，无法解析，请重试', 'The reply could not be parsed. Try again.'],
  ['模型返回空内容，请重试', 'The model returned an empty reply. Try again.'],
  [
    '模型回复不完整或包含未授权操作，已停止处理',
    'Stopped due to an incomplete reply or unauthorized action.',
  ],
  ['对话助手当前为只读', 'Pilot is read only.'],
  ['助手处于只读模式', 'The assistant is read only.'],
  ['请选择检索结果中的论文', 'Choose a paper from the search results.'],
  ['正在获取全文，请稍后重试', 'A download is in progress. Try again shortly.'],
  ['消息已更新，请重新选择论文', 'The message has changed. Select the paper again.'],
  ['该版本与请求不符，请核对论文编号', 'The edition does not match. Check the paper ID.'],
  ['论文暂时无法下载，请检查来源或直接上传原文', 'Download failed. Check the source or upload the paper.'],
  ['附件不在当前对话范围内', 'This file is outside the current conversation.'],
  ['请选择当前对话中的附件', 'Choose an attachment from this conversation.'],
  ['附件版本已变化，请重新选择', 'The attachment has changed. Select the file again.'],
  ['委托附件版本已变化，请重新确认', 'An attachment has changed. Review your selection again.'],
  [
    '委托附件清单已变化，请核对后重新提交',
    'The file list has changed. Review the attachments and try again.',
  ],
  ['附件重名，请先选择具体版本', 'These files have the same name. Choose the edition you want.'],
  ['原件凭据无效', 'The original file receipt is invalid.'],
  ['附件内容与原件不匹配', 'The attachment does not match its original.'],
  ['找不到上传的原件，请重新选择文件', 'The original file is missing. Select it again.'],
  ['最多可添加 8 个文件', 'Add up to 8 files.'],
  ['arXiv 编号或版本不同，请单独添加', 'The arXiv IDs or versions differ. Add them separately.'],
  ['请在空闲的普通对话中操作', 'Use an idle chat for this action.'],
  [
    '后台创建仅支持首页的待启动委托',
    'Only pending requests on the home page can be created in the background.',
  ],
])
// Previous releases recorded the same code after a generic service error.
export const codexProtocolIssue = (value) =>
  typeof value === 'string' && value.includes('(unsupported_protocol)')
export function systemMessage(value) {
  if (codexProtocolIssue(value))
    return t(
      '上次使用的本机 Codex CLI 不支持会话归属校验。更新后可从检查点继续。如指定了 CLI 路径，请更新对应程序。',
      'The local Codex CLI could not verify session ownership. Update it, then resume from the checkpoint. If a custom CLI path is set, update that executable.',
    )
  return (isEnglish() && errors.get(value)) || value
}

// Short labels for live views that can open the affected connection directly.
export function credentialIssue(value) {
  if (value === '请在设置中登录 Codex' || value === '账号验证失败，请检查 Codex 登录状态')
    return t('请在 Tenon 中登录 Codex', 'Sign in to Codex for Tenon')
  if (value === '当前会话无法访问 Windows 凭据管理器，请在 Windows 桌面登录后重试')
    return t('请在 Windows 桌面重试', 'Retry on the Windows desktop')
  if (
    value === '无法访问 Windows 凭据管理器，请检查当前登录会话' ||
    value?.startsWith?.('未安装 secret-tool') ||
    value?.startsWith?.('无法访问 Secret Service')
  )
    return t('系统凭据不可用', 'System credentials unavailable')
  if (value === '临时密钥已失效，请在模型连接中重新输入')
    return t('请重新输入临时密钥', 'Enter the session key again')
  if (value === '无法访问 OpenCode Go 凭据，请检查模型连接授权')
    return t('OpenCode Go 凭据不可用', 'OpenCode Go credentials unavailable')
  if (value === '请检查 OpenCode Go 密钥和订阅状态')
    return t('请检查 OpenCode Go 密钥和订阅状态', 'Check your OpenCode Go key and subscription')
  if (value === '钥匙串未授权，请在模型连接中重新授权') return t('钥匙串未授权', 'Keychain access denied')
  if (value === '未找到 API 密钥，请重新保存') return t('未找到 API 密钥', 'API key not found')
  if (value === '授权已超时，请重试') return t('授权超时', 'Authorization timed out')
}
