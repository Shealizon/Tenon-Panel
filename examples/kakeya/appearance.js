// Load before first paint in both entry points. Each origin owns its preferences.
window.tenonAppearance = (() => {
  const key = 'tenon.kakeya.appearance'
  const system = matchMedia('(prefers-color-scheme: dark)')
  const hex = (channels) => '#' + channels.map((v) => v.toString(16).padStart(2, '0')).join('')
  function color(input) {
    if (typeof input !== 'string') return null
    const value = input.trim().toLowerCase()
    const match = /^#?([a-f0-9]{3}|[a-f0-9]{6})$/.exec(value)
    if (match) return '#' + (match[1].length === 3 ? match[1].replace(/./g, '$&$&') : match[1])
    const rgb = value.replace(/^rgb\((.*)\)$/, '$1').split(/\s*,\s*|\s+/)
    return rgb.length === 3 && rgb.every((v) => /^\d{1,3}$/.test(v) && Number(v) <= 255)
      ? hex(rgb.map(Number))
      : null
  }
  function normalize(value) {
    const custom = color(value?.custom)
    return {
      mode: ['light', 'dark'].includes(value?.mode) ? value.mode : 'system',
      palette:
        ['pine', 'iris', 'clay'].includes(value?.palette) || (custom && value?.palette === 'custom')
          ? value.palette
          : 'ocean',
      motion: value?.motion !== false,
      custom: custom || '#376bb9',
      favorites: [
        ...new Set(Array.isArray(value?.favorites) ? value.favorites.map(color).filter(Boolean) : []),
      ],
    }
  }
  function read() {
    try {
      return normalize(JSON.parse(localStorage.getItem(key)))
    } catch {
      return normalize()
    }
  }
  // Preserve the picked color. Adjust only semantic roles that must remain
  // legible on the panel surface or underneath white button text.
  function luminance(rgb) {
    const [r, g, b] = rgb.map((x) => {
      const c = x / 255
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  function tokens(input) {
    const rgb = input
      .slice(1)
      .match(/../g)
      .map((pair) => parseInt(pair, 16))
    const mix = (base, to, ratio) => base.map((v, i) => Math.round(v + (to[i] - v) * ratio))
    function shade(light, limit) {
      const target = light ? [255, 255, 255] : [0, 0, 0]
      let low = 0,
        high = 1
      for (let k = 0; k < 10; k++) {
        const mid = (low + high) / 2
        const l = luminance(mix(rgb, target, mid))
        if (light ? l < limit : l > limit) low = mid
        else high = mid
      }
      return mix(rgb, target, high)
    }
    const day = luminance(rgb) < 0.008 ? shade(true, 0.019) : shade(false, 0.124)
    const night = shade(true, 0.49)
    const glow = mix(day, night, 0.48)
    const echo = mix(glow, [glow[2], glow[0], glow[1]], 0.42)
    return {
      day: hex(day),
      deep: hex(mix(day, [0, 0, 0], 0.21)),
      night: hex(night),
      glow: hex(glow),
      echo: hex(echo),
    }
  }
  let saved = read(),
    preview
  function apply() {
    const { mode, palette, motion, custom } = preview || saved
    const root = document.documentElement
    const theme = mode === 'system' ? (system.matches ? 'dark' : 'light') : mode
    if (root.dataset.theme && root.dataset.theme !== theme) {
      root.setAttribute('data-recolor', '')
      requestAnimationFrame(() => requestAnimationFrame(() => root.removeAttribute('data-recolor')))
    }
    root.dataset.theme = theme
    root.dataset.palette = palette
    for (const [name, value] of Object.entries(tokens(custom))) {
      if (palette === 'custom') root.style.setProperty('--' + name, value)
      else root.style.removeProperty('--' + name)
    }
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
    color,
    current: () => ({ ...saved, favorites: [...saved.favorites] }),
    preview(value) {
      preview = value ? normalize(value) : null
      apply()
    },
    save(value) {
      const next = normalize(value)
      localStorage.setItem(key, JSON.stringify(next))
      saved = next
      preview = null
      apply()
    },
  }
})()
