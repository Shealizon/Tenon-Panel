// Both entry points load this before paint. Preferences belong to this browser origin.
window.tenonAppearance = (() => {
  const key = 'tenon.appearance'
  const system = matchMedia('(prefers-color-scheme: dark)')
  const read = () => {
    let value
    try {
      value = JSON.parse(localStorage.getItem(key))
    } catch {
      // Private windows may block storage entirely.
    }
    return {
      mode: ['light', 'dark'].includes(value?.mode) ? value.mode : 'system',
      palette: ['pine', 'iris', 'clay'].includes(value?.palette) ? value.palette : 'ocean',
      motion: value?.motion !== false,
    }
  }
  let saved = read()
  let preview
  function apply() {
    const { mode, palette, motion } = preview || saved
    const root = document.documentElement
    const theme = mode === 'system' ? (system.matches ? 'dark' : 'light') : mode
    if (root.dataset.theme && root.dataset.theme !== theme) {
      root.setAttribute('data-recolor', '')
      requestAnimationFrame(() => requestAnimationFrame(() => root.removeAttribute('data-recolor')))
    }
    root.dataset.theme = theme
    root.dataset.palette = palette
    root.toggleAttribute('data-home-motion', motion)
  }
  apply()
  system.addEventListener('change', apply)
  window.addEventListener('storage', (event) => {
    if (event.key && event.key !== key) return
    saved = read()
    if (!preview) apply()
  })
  return {
    key,
    current: () => ({ ...saved }),
    preview(value) {
      preview = value
      apply()
    },
    save(value) {
      localStorage.setItem(key, JSON.stringify(value))
      saved = { ...value }
      preview = null
      apply()
    },
  }
})()
