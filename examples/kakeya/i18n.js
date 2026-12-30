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
  const button = document.getElementById('language')
  button.title = t('Switch to English', '切换到简体中文')
  button.setAttribute('aria-label', button.title)
  button.lang = t('en', 'zh-CN')
  button.querySelector('span').textContent = t('English', '简体中文')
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
