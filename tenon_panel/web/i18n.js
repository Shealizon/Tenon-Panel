// Resolve the locale before any module builds its label tables. A shared link
// can select a language without changing the visitor's saved preference.
const storageKey = 'tenon.language'
function normalize(value) {
  if (/^zh(-cn|-hans)?$/i.test(value)) return 'zh-CN'
  if (/^en(-[a-z]+)?$/i.test(value)) return 'en'
  return null
}
const requested = normalize(new URLSearchParams(globalThis.location?.search).get('lang'))
function preference() {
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
export const language = requested || preference() || 'en'
export const isEnglish = () => language === 'en'
export const t = (zh, en) => (isEnglish() ? en : zh)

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
  const button = document.getElementById('language')
  button.title = t('Switch to English', '切换到简体中文')
  button.setAttribute('aria-label', button.title)
  button.lang = t('en', 'zh-CN')
  button.querySelector('span').textContent = t('EN', '中文')
  button.onclick = () => {
    if (prepare?.() === false) return
    const target = t('en', 'zh-CN')
    const next = new URL(location.href)
    next.searchParams.set('lang', target)
    try {
      localStorage.setItem(storageKey, target)
    } catch {
      // The explicit URL also works if storage is disabled.
    }
    location.replace(next)
  }
}

// Match complete diagnostics only. Unknown details (including Lean output)
// stay verbatim so the user can copy them back into a terminal or issue.
const errors = new Map([
  ['暂时无法读取运行记录', 'Run log temporarily unavailable.'],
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
  ['归档预览已变化，请重新确认', 'The archive preview changed. Review it again.'],
  ['依赖声明已变化', 'A dependency declaration changed.'],
  ['接口已变化', 'The interface changed.'],
  ['前提已更新', 'Premises updated.'],
  ['已有成果未变化，无需重复核验。', 'Previous results are unchanged. No further check is needed.'],
  ['Pilot 当前为只读', 'Pilot is read only.'],
  ['助手处于只读模式', 'The assistant is read only.'],
])
export function systemMessage(value) {
  return (isEnglish() && errors.get(value)) || value
}
