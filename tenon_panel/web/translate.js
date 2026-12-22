import { t } from './i18n.js'

// Live projects have no precomputed translation. Offer the on-device browser
// translator only on explicit request. Keep source, math and clips unchanged.
export async function enableTranslations() {
  const api = globalThis.Translator
  if (!api?.availability || !api?.create) return
  const pair = { sourceLanguage: 'zh', targetLanguage: 'en' }
  let availability
  try {
    availability = await api.availability(pair)
  } catch {
    return
  }
  if (!availability || availability === 'unavailable') return

  let engine
  const pending = new Set()
  function attach(source) {
    if (source.nextElementSibling?.classList.contains('translation')) return
    if (!/\p{Script=Han}/u.test(source.textContent)) return
    const box = document.createElement('div')
    box.className = 'translation'
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = t('翻译为英文', 'Translate to English')
    button.setAttribute('aria-expanded', 'false')
    if (availability === 'downloadable')
      button.title = t('首次使用需下载浏览器语言包', 'First use downloads a browser language pack')
    const output = document.createElement('div')
    output.setAttribute('aria-live', 'polite')
    output.lang = 'en'
    output.hidden = true
    box.append(button, output)
    source.after(box)
    let ready = false
    button.onclick = async (event) => {
      event.stopPropagation()
      output.hidden = !output.hidden
      button.setAttribute('aria-expanded', String(!output.hidden))
      button.textContent = output.hidden
        ? t('显示英文译文', 'Show English translation')
        : t('收起译文', 'Hide translation')
      if (ready || output.hidden) return
      button.disabled = true
      output.textContent = t('正在本机翻译…', 'Translating on this device…')
      try {
        engine ??= api.create({
          ...pair,
          monitor(m) {
            m.addEventListener('downloadprogress', (e) => {
              output.textContent =
                t('下载语言包 ', 'Downloading language pack ') + Math.round(100 * e.loaded) + '%'
            })
          },
        })
        const translator = await engine
        const chunks = []
        for (const piece of translationParts(source)) {
          if (!source.isConnected) return
          chunks.push(piece.fixed ? piece.text : await translator.translate(piece.text))
        }
        output.textContent = chunks.join('')
        ready = true
      } catch {
        engine = null
        output.textContent = t(
          '本机翻译暂不可用。请检查语言包后重试。',
          'Translation unavailable. Check your browser language pack and try again.',
        )
      } finally {
        button.disabled = false
      }
    }
  }
  function schedule(root) {
    if (root.nodeType !== 1 || root.closest('.translation')) return
    if (root.matches('[data-translate]')) pending.add(root)
    root.querySelectorAll('[data-translate]').forEach((el) => pending.add(el))
  }
  function attachPending() {
    for (const el of pending) if (el.isConnected) attach(el)
    pending.clear()
  }
  const observer = new MutationObserver((changes) => {
    for (const change of changes) change.addedNodes.forEach(schedule)
    attachPending()
  })
  observer.observe(document.body, { childList: true, subtree: true })
  schedule(document.body)
  attachPending()
}

// Group prose across inline markup but leave Lean, links and formulas in place.
export function translationParts(source) {
  const parts = []
  function append(text, fixed = false) {
    if (!text) return
    if (parts.at(-1)?.fixed === fixed) parts.at(-1).text += text
    else parts.push({ text, fixed })
  }
  function visit(node) {
    if (node.nodeType === 3) return append(node.data)
    if (node.nodeType !== 1) return
    if (node.matches('[hidden], .translation, script, style')) return
    if (node.matches('button.ref, button.refToken, button.lookup')) return append(node.textContent, true)
    if (node.matches('button')) return
    if (node.matches('code, pre, .mdMath, .katex, .math, a, [translate="no"]')) {
      const tex = node.querySelector('annotation[encoding="application/x-tex"]')?.textContent
      append(tex ? '$' + tex + '$' : node.textContent, true)
      return
    }
    node.childNodes.forEach(visit)
    if (node.matches('p,li,br,h1,h2,h3,h4,tr')) append('\n', true)
  }
  visit(source)
  return parts.flatMap(({ text, fixed }) => {
    if (fixed || !/\p{Script=Han}/u.test(text)) return [{ text, fixed: true }]
    return text
      .match(/[\s\S]{1,700}(?:[。！？，\n]|$)|[\s\S]{1,700}/gu)
      .map((s) => ({ text: s, fixed: false }))
  })
}
