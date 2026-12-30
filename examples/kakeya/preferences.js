import { t } from './i18n.js?v=0.23.1-r1'

// Keep presentation preferences local to this static replay.
export function installReplaySettings(icon) {
  const button = document.getElementById('replaySettings')
  const dialog = document.getElementById('preferences')
  const appearance = window.tenonAppearance
  const modes = [
    ['system', t('跟随系统', 'System')],
    ['light', t('浅色', 'Light')],
    ['dark', t('深色', 'Dark')],
  ]
  const accents = [
    ['ocean', t('海蓝', 'Ocean')],
    ['pine', t('松绿', 'Pine')],
    ['iris', t('鸢紫', 'Iris')],
    ['clay', t('陶红', 'Clay')],
  ]
  const option = ([value, label]) => `<button type="button" value="${value}">${label}</button>`
  const swatch = ([value, label]) =>
    `<button type="button" value="${value}" data-palette="${value}" title="${label}" aria-label="${label}">${icon('tick', 16)}</button>`
  button.innerHTML = icon('settings', 19)
  dialog.innerHTML = `<div class="prefHead">
    <h2 id="prefTitle">${t('设置', 'Settings')}</h2>
    <button id="language" type="button" class="settingsLanguage">
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65"><circle cx="12" cy="12" r="9.5"/><ellipse cx="12" cy="12" rx="4.3" ry="9.5"/><path d="M2.5 12h19"/></svg><span></span>
    </button>
    <button type="button" class="icon" data-close aria-label="${t('关闭设置', 'Close settings')}">${icon('close')}</button>
  </div>
  <div class="prefGroup" role="group" data-pref="mode" aria-label="${t('外观', 'Appearance')}">${modes.map(option).join('')}</div>
  <div class="prefLine"><span id="accentLabel">${t('主题色', 'Accent')}</span>
    <div role="group" data-pref="palette" aria-labelledby="accentLabel">${accents.map(swatch).join('')}</div>
  </div>
  <label class="prefLine">${t('首页背景动效', 'Home animation')}<input type="checkbox" role="switch"></label>
  <p class="prefBuild">Tenon Panel v${document.documentElement.dataset.tenonBuild} · ${t('只读回放', 'Read-only replay')}</p>`
  const motion = dialog.querySelector('input')
  let ephemeral
  function sync() {
    const state = ephemeral || appearance.current()
    motion.checked = state.motion
    for (const group of dialog.querySelectorAll('[data-pref]'))
      for (const choice of group.children)
        choice.setAttribute('aria-pressed', String(choice.value === state[group.dataset.pref]))
  }
  function change(key, value) {
    const next = { ...(ephemeral || appearance.current()), [key]: value }
    try {
      appearance.save(next)
      ephemeral = null
    } catch {
      // Private browsing may prevent persistent storage.
      ephemeral = next
      appearance.preview(next)
    }
    sync()
  }
  button.onclick = () => {
    sync()
    dialog.showModal()
    button.setAttribute('aria-expanded', 'true')
  }
  dialog.addEventListener('close', () => {
    button.setAttribute('aria-expanded', 'false')
    button.focus({ preventScroll: true })
  })
  dialog.addEventListener('click', (event) => {
    if (event.target.closest('[data-close]')) return dialog.close()
    const choice = event.target.closest('[data-pref] button')
    if (choice) change(choice.parentElement.dataset.pref, choice.value)
    if (event.target !== dialog) return
    const box = dialog.getBoundingClientRect()
    if (
      event.clientX < box.left ||
      event.clientX > box.right ||
      event.clientY < box.top ||
      event.clientY > box.bottom
    )
      dialog.close()
  })
  motion.onchange = () => change('motion', motion.checked)
  window.addEventListener('storage', () => {
    if (dialog.open) sync()
  })
}
