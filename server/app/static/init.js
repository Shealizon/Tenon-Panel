(() => {
  const root = document.documentElement
  const get = key => { try { return localStorage.getItem(key) } catch { return null } }
  let prefs = {}
  try { prefs = JSON.parse(get('tenon.appearance')) || {} } catch {}
  const lang = new URLSearchParams(location.search).get('lang') || get('tenon.access.language') || get('tenon.language') || navigator.language
  root.lang = /^en\b/i.test(lang) ? 'en' : 'zh-CN'
  const mode = get('tenon.access.theme') || prefs.mode
  root.dataset.theme = mode === 'dark' || (mode !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light'
  root.dataset.still = String(matchMedia('(prefers-reduced-motion: reduce)').matches || prefs.motion === false)
})()
