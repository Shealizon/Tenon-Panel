import { t, language, metaLine } from './i18n.js'
import { capture, fit } from './capture.js'

const shotName = t('快速反馈', 'Quick feedback')
const prefName = t('快速反馈快捷键', 'Quick feedback shortcut')
const keyName = 'tenon.feedback.shortcut.v1'
const defaultKey = 'Alt+Shift+F'
const modifiers = ['Alt+Shift', 'Control+Shift', 'Control+Alt', 'Meta+Shift']
const valid = (key) =>
  /^(Alt\+Shift|Control\+Alt)\+[A-Z]$/.test(key) || /^(Control|Meta)\+Shift\+[EFGHUS]$/.test(key)
const iconKey =
  '<svg width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.7" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="3"/><path d="M6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M8 15h8"/></svg>'

export function quickFeedback({ button, page, ic, view, toast, open, edit, discard }) {
  const cards = []
  let key = defaultKey,
    chosen = null,
    showList = false,
    hold,
    held = false
  const busy = () => page.querySelector('[data-new]').disabled
  try {
    const pref = localStorage.getItem(keyName)
    if (pref === '' || valid(pref)) key = pref
  } catch {}
  const area = page.querySelector('.fbActionsMain')
  const menu = document.createElement('div')
  menu.className = 'fbKeyMenu'
  menu.popover = 'auto'
  menu.setAttribute('data-fb-private', '')
  menu.innerHTML = `<button type="button" class="subtle" data-quick>${ic('feedback', 16)}${shotName}</button>
    <label>${prefName}</label><div><select aria-label="${t('组合键', 'Modifiers')}"></select><select aria-label="${t('按键', 'Key')}"></select></div>
    <p>${t('右键设置可快速暂存。草稿仅在本页保留，刷新后清除。', 'Right-click Settings to capture. Drafts stay in this tab until reload.')}</p>`
  const gear = document.createElement('button')
  gear.type = 'button'
  gear.className = 'icon'
  gear.title = prefName
  gear.setAttribute('aria-label', prefName)
  gear.dataset.keys = ''
  gear.innerHTML = iconKey
  area.append(gear, menu)
  gear.popoverTargetElement = menu
  const [mod, letter] = menu.querySelectorAll('select')
  mod.add(new Option(t('关闭', 'Off'), ''))
  for (const m of modifiers) mod.add(new Option(m.replace('Control', 'Ctrl').replace('Meta', '⌘'), m))
  function update() {
    const prev = key ? key.at(-1) : 'F'
    letter.replaceChildren()
    for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') if (valid(mod.value + '+' + c)) letter.add(new Option(c, c))
    letter.disabled = !mod.value
    if (mod.value) letter.value = valid(mod.value + '+' + prev) ? prev : 'F'
    key = mod.value ? mod.value + '+' + letter.value : ''
    button.title =
      t('快速暂存到我的反馈', 'Save a draft to My feedback') +
      (key ? ' (' + key.replace('Control', 'Ctrl') + ')' : '')
    button.setAttribute('aria-keyshortcuts', ['Shift+Enter', key].filter(Boolean).join(' '))
  }
  mod.value = key.slice(0, -2)
  update()
  mod.onchange = letter.onchange = () => {
    key = mod.value ? mod.value + '+' + (letter.value || 'F') : ''
    update()
    try {
      localStorage.setItem(keyName, key)
    } catch {}
  }
  const tray = document.createElement('aside')
  tray.className = 'fbTray'
  tray.setAttribute('data-fb-private', '')
  tray.setAttribute('aria-label', t('暂存反馈', 'Saved drafts'))
  tray.setAttribute('aria-live', 'polite')
  const modal = () => Array.from(document.querySelectorAll('dialog:modal')).at(-1)
  const showTime = (time) =>
    time.toLocaleTimeString(language, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    })
  function draw() {
    tray.replaceChildren()
    const host = modal() || document.body
    if (!cards.length || !page.hidden) {
      tray.remove()
      return
    }
    if (tray.parentElement !== host) host.append(tray)
    const slice = showList ? cards : cards.slice(0, 1)
    for (const card of slice) {
      const row = document.createElement('div')
      row.className = 'fbSaved'
      const parts = [t('暂存反馈', 'Saved draft'), showTime(card.time)]
      const remove = t('移除暂存', 'Discard draft')
      row.innerHTML = `<button type="button" class="fbSavedOpen" aria-label="${parts.join(' ')}">${ic('feedback', 18)}${metaLine(parts)}</button>
        <button type="button" title="${remove}" aria-label="${remove}" class="icon" data-remove>${ic('close', 15)}</button>`
      row.querySelector('.fbSavedOpen').onclick = () => {
        select(card)
      }
      row.querySelector('[data-remove]').onclick = () => forget(card)
      tray.append(row)
    }
    if (cards.length > 1) {
      const all = document.createElement('button')
      all.type = 'button'
      all.className = 'subtle'
      all.setAttribute('aria-expanded', String(showList))
      all.textContent =
        (showList ? t('收起', 'Collapse') : t('全部暂存', 'All drafts')) + ' (' + cards.length + ')'
      all.onclick = () => {
        showList = !showList
        draw()
      }
      tray.append(all)
    }
  }

  const picker = document.createElement('select')
  picker.className = 'fbCards'
  picker.setAttribute('aria-label', t('暂存反馈', 'Saved drafts'))
  area.prepend(picker)
  picker.onchange = () => {
    const card = cards.find((c) => c.id === picker.value)
    if (card) select(card)
    else if (!busy()) edit()
  }
  function sync() {
    picker.replaceChildren(new Option(t('暂存', 'Saved') + ' ' + cards.length, ''))
    for (const [i, c] of cards.entries())
      picker.add(new Option('#' + (cards.length - i) + '  ' + showTime(c.time), c.id))
    picker.value = chosen?.id || ''
    picker.hidden = !cards.length
    draw()
  }
  function forget(card) {
    if (!card || !cards.includes(card)) return
    if (chosen === card) chosen = null
    card.image = card.redacted = null
    card.marks.length = 0
    discard(card.id)
    cards.splice(cards.indexOf(card), 1)
    manage()
    if (cards.length < 2) showList = false
    sync()
  }
  function select(card) {
    if (busy() && !page.hidden) return
    if (page.hidden) open()
    edit(card)
  }
  function take() {
    if (view().preview || !view().connections) return
    if (cards.length >= 4) {
      showList = true
      sync()
      toast(t('已暂存 4 条，请先提交或移除一条', 'Four drafts saved. Submit or remove one first.'))
      return
    }
    const card = capture(view().captureContext, !!view().feedbackImages)
    cards.unshift(card)
    manage()
    showList = false
    sync()
    if (!page.hidden)
      picker.animate?.([{ opacity: 0.4 }, { opacity: 1 }], {
        duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 150,
      })
  }
  tray.onmousedown = (event) => event.preventDefault()
  for (const type of ['click', 'pointerdown', 'keydown'])
    tray.addEventListener(type, (e) => e.stopPropagation())
  const observer = new MutationObserver((events) => {
    if (!cards.length || !page.hidden) return
    if (!tray.isConnected || events.some((e) => e.type === 'attributes' && e.target.localName === 'dialog'))
      draw()
  })
  function observe() {
    observer.disconnect()
    if (cards.length)
      observer.observe(document.body, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['open'],
      })
  }
  const protect = (e) => {
    e.preventDefault()
    e.returnValue = true
  }
  const manage = () => {
    observe()
    if (!cards.length) window.removeEventListener('beforeunload', protect)
    else window.addEventListener('beforeunload', protect)
  }
  menu.querySelector('[data-quick]').onclick = () => {
    menu.hidePopover()
    take()
  }
  button.onclick = () => {
    if (held) {
      held = false
      return
    }
    button.focus({ preventScroll: true })
    open()
  }
  button.onpointerdown = (e) => {
    held = false
    if (e.pointerType !== 'touch' && e.pointerType !== 'pen') return
    hold = setTimeout(() => {
      held = true
      take()
    }, 500)
  }
  button.onpointerup = button.onpointercancel = button.onpointerleave = () => clearTimeout(hold)
  button.oncontextmenu = (e) => {
    if (held) e.preventDefault()
  }
  button.onkeydown = (e) => {
    if (e.key === 'Enter' && e.shiftKey && !e.isComposing && !e.repeat) {
      e.preventDefault()
      take()
    }
  }
  window.addEventListener(
    'keydown',
    (event) => {
      if (
        !key ||
        event.isComposing ||
        event.keyCode === 229 ||
        event.repeat ||
        event.defaultPrevented ||
        !/^Key[A-Z]$/.test(event.code) ||
        event.getModifierState?.('AltGraph')
      )
        return
      const pressed = [
        event.metaKey && 'Meta',
        event.ctrlKey && 'Control',
        event.altKey && 'Alt',
        event.shiftKey && 'Shift',
        event.code.slice(3),
      ]
        .filter(Boolean)
        .join('+')
      if (pressed !== key) return
      event.preventDefault()
      event.stopImmediatePropagation()
      take()
    },
    true,
  )
  return {
    sync,
    take,
    forget,
    busy(sending) {
      picker.disabled = sending
    },
    choose(c) {
      chosen = c
      picker.value = c?.id || ''
    },
  }
}

export function editCapture(form, card, ic) {
  const wrap = document.createElement('section')
  wrap.className = 'fbEvidence'
  const controls = form.querySelector('.fbActions')
  controls.querySelector('[type=submit]').textContent = t('确认提交', 'Confirm')
  if (!card.manual) controls.querySelector('[data-cancel]').textContent = t('删除草稿', 'Discard')
  const details = document.createElement('details')
  const summary = document.createElement('summary')
  details.append(summary)
  function sync() {
    summary.innerHTML = metaLine([t('现场参数', 'Context'), card.fields.filter((f) => f.include).length])
  }
  for (const field of card.fields) {
    const label = document.createElement('label'),
      tick = document.createElement('input')
    tick.type = 'checkbox'
    tick.checked = field.include
    tick.dataset.field = field.name
    tick.onchange = () => {
      field.include = tick.checked
      sync()
    }
    const name = document.createElement('span'),
      value = document.createElement('code')
    name.textContent = field.label
    value.textContent = field.value
    label.append(tick, name, value)
    details.append(label)
  }
  sync()
  const picture = document.createElement('div')
  picture.className = 'fbPicture'
  const note = document.createElement('p')
  note.className = 'fbHint'
  wrap.append(picture)
  if (card.fields.length) wrap.append(details)
  wrap.append(note)
  form.querySelector('[data-more]').before(wrap)
  let decoding = false
  let preview,
    start,
    mode = 'outline'
  const tools = (label, cmd) => `<button type="button" data-mark="${cmd}" class="subtle">${label}</button>`
  function show() {
    picture.replaceChildren()
    note.hidden = card.manual && !card.image
    note.textContent = t(
      '仅提交勾选的参数与预览中的图片。',
      'Only checked fields and the previewed image will be sent.',
    )
    if (!card.image) {
      preview = null
      picture.textContent = card.manual
        ? ''
        : card.removed
          ? t('图片已移除', 'Image removed')
          : card.allowImage
            ? t('没能生成快照，仍可发送现场参数。', 'No snapshot. You can still send context.')
            : t('本版本仅支持现场参数。', 'This version supports context only.')
      if (card.allowImage) pasteOption()
      return
    }
    const label = card.pasted ? t('粘贴图片', 'Pasted image') : t('现场预览', 'Preview')
    picture.innerHTML = `<div class="fbCaption"><b>${label}</b>
      ${tools(card.pasted ? t('全图马赛克', 'Pixelate all') : t('一键脱敏', 'Redact'), 'auto')}
      ${tools(t('马赛克', 'Pixelate'), 'pixelate')}${tools(t('框选', 'Outline'), 'outline')}${tools(t('遮挡', 'Mask'), 'mask')}${tools(t('撤销', 'Undo'), 'undo')}
      <button type="button" class="icon" data-mark="remove" aria-label="${t('移除图片', 'Remove image')}" title="${t('移除图片', 'Remove image')}">${ic('trash', 16)}</button></div>`
    const by = (k) => picture.querySelector('[data-mark=' + k + ']')
    const choose = (key) => {
      mode = key
      for (const k of ['outline', 'mask', 'pixelate']) by(k).setAttribute('aria-pressed', String(mode === k))
    }
    for (const k of ['outline', 'mask', 'pixelate']) by(k).onclick = () => choose(k)
    choose(mode)
    by('remove').onclick = () => {
      card.image = card.redacted = null
      card.marks = []
      card.removed = true
      form.oninput?.()
      start = null
      show()
    }
    preview = document.createElement('canvas')
    preview.width = card.image.width
    preview.height = card.image.height
    preview.setAttribute('aria-label', t('拖动以标注截图', 'Drag to annotate the snapshot'))
    const ctx = preview.getContext('2d')
    const tiles = document.createElement('canvas')
    function pixelate(x, y, w, h) {
      if (!w || !h) return
      const size = Math.max(12, Math.round(preview.width / 85))
      tiles.width = Math.max(1, Math.floor(w / size))
      tiles.height = Math.max(1, Math.floor(h / size))
      const small = tiles.getContext('2d')
      small.imageSmoothingQuality = 'high'
      small.drawImage(preview, x, y, w, h, 0, 0, tiles.width, tiles.height)
      ctx.save()
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(tiles, x, y, w, h)
      ctx.restore()
    }
    const automatic = () => card.marks.filter(([k]) => k === 'auto').length % 2 === 1
    by('auto').onclick = () => {
      if (card.marks.length < 100) card.marks.push(['auto'])
      redraw()
    }
    function redraw(temp) {
      const auto = automatic()
      ctx.drawImage(auto && card.redacted ? card.redacted : card.image, 0, 0)
      if (auto && card.pasted) pixelate(0, 0, preview.width, preview.height)
      by('auto').setAttribute('aria-pressed', String(auto))
      by('auto').disabled = card.marks.length >= 100
      note.textContent = auto
        ? t('请核对预览，敏感内容可用实色遮挡。', 'Review the preview. Use a solid mask for sensitive areas.')
        : card.pasted
          ? t(
              '请检查图片并遮挡隐私。只会提交确认后的预览图。',
              'Review the image and hide private areas. Only the confirmed preview will be sent.',
            )
          : t(
              '保留可见文字。确认后仅提交预览图和勾选的参数。',
              'Visible text is included. Only the confirmed preview and checked fields are sent.',
            )
      ctx.strokeStyle = '#ed4c36'
      ctx.lineWidth = Math.max(2, Math.round(preview.width / 360))
      for (const [kind, x, y, w, h] of temp ? [...card.marks, temp] : card.marks) {
        if (kind === 'auto') continue
        if (kind === 'pixelate') pixelate(x, y, w, h)
        else if (kind === 'mask') {
          ctx.fillStyle = '#273143'
          ctx.fillRect(x, y, w, h)
        } else ctx.strokeRect(x, y, w, h)
      }
      by('undo').disabled = !card.marks.length
    }
    const point = (event) => {
      const r = preview.getBoundingClientRect()
      return [
        Math.max(0, Math.min(preview.width, Math.round(((event.clientX - r.x) * preview.width) / r.width))),
        Math.max(
          0,
          Math.min(preview.height, Math.round(((event.clientY - r.y) * preview.height) / r.height)),
        ),
      ]
    }
    function rect(e) {
      const [x, y] = point(e)
      return [
        mode,
        Math.min(x, start[0]),
        Math.min(y, start[1]),
        Math.abs(x - start[0]),
        Math.abs(y - start[1]),
      ]
    }
    preview.onpointerdown = (e) => {
      if (!e.isPrimary || e.button !== 0) return
      e.preventDefault()
      preview.setPointerCapture(e.pointerId)
      start = point(e)
    }
    preview.onpointermove = (e) => {
      if (start && e.isPrimary) redraw(rect(e))
    }
    preview.onpointerup = (e) => {
      if (!start || !e.isPrimary) return
      const r = rect(e)
      if (r[3] >= 2 && r[4] >= 2 && card.marks.length < 100) card.marks.push(r)
      start = null
      redraw()
    }
    preview.onlostpointercapture = preview.onpointercancel = () => {
      if (start) {
        start = null
        redraw()
      }
    }
    by('undo').onclick = () => {
      card.marks.pop()
      redraw()
    }
    redraw()
    picture.append(preview)
  }

  function pasteOption() {
    const area = document.createElement('button')
    area.className = 'subtle'
    area.type = 'button'
    const fileInput = document.createElement('input')
    fileInput.type = 'file'
    fileInput.hidden = true
    fileInput.accept = 'image/png'
    area.innerHTML = ic('attach', 15) + t('添加或粘贴 PNG', 'Add or paste PNG')
    area.onclick = () => fileInput.click()
    const restoreFocus = () => {
      if (area.isConnected && !form.closest('[inert]')) area.focus({ preventScroll: true })
    }
    fileInput.oncancel = restoreFocus
    fileInput.onchange = () => {
      const file = fileInput.files?.[0]
      fileInput.value = ''
      if (file) load(file)
      else restoreFocus()
    }
    form.onpaste = (e) => {
      const file = e.clipboardData?.files[0]
      if (!file || card.image || !area.isConnected) return
      e.preventDefault()
      load(file)
    }
    async function load(file) {
      if (decoding) return
      decoding = true
      try {
        if (!file || file.type !== 'image/png' || file.size > 4 * 1024 * 1024) throw Error()
        const image = await createImageBitmap(file)
        try {
          if (!area.isConnected || !card.allowImage || form.closest('[inert]')) return
          const base = document.createElement('canvas')
          const scale = fit(image.width, image.height)
          base.width = Math.max(1, Math.floor(image.width * scale))
          base.height = Math.max(1, Math.floor(image.height * scale))
          const ctx = base.getContext('2d', { alpha: false })
          ctx.fillStyle = '#fff'
          ctx.fillRect(0, 0, base.width, base.height)
          ctx.drawImage(image, 0, 0, base.width, base.height)
          card.image = base
          card.pasted = true
          if (card.time) card.delay = Date.now() - card.time.getTime()
          form.oninput?.()
          show()
        } finally {
          image.close()
        }
      } catch {
        area.textContent = t('请粘贴 4 MiB 以内的 PNG', 'Paste a PNG up to 4 MiB')
      } finally {
        decoding = false
      }
    }
    picture.append(area, fileInput)
  }
  show()
  return async (post, base, body) => {
    if (!body.title || !body.detail) throw Error(t('请填写标题和问题描述', 'Enter a title and description'))
    if (decoding) throw Error(t('图片仍在读取中。', 'Image is still loading.'))
    if (start) throw Error(t('请先完成标注', 'Finish the annotation first'))
    const evidence = card.fields.filter((x) => x.include).map((x) => x.label + '　' + x.value)
    if (preview && card.pasted && card.fields.find((f) => f.name === 'time')?.include)
      evidence.push(t('粘贴时间差 ', 'Paste offset ') + card.delay + ' ms')
    if (evidence.length) body.evidence = [body.evidence, ...evidence].filter(Boolean).join('\n')
    if ((body.evidence || '').length > 32768)
      throw Error(t('请精简补充依据或取消部分参数', 'Shorten the evidence or deselect some context fields'))
    if (preview) {
      const png = preview.toDataURL('image/png').split(',')[1]
      if (!png || png.length > 5592408)
        throw Error(t('图片过大，请先移除再提交', 'Image too large. Remove it before submitting.'))
      const result = await post(base + '/attachments', { request_id: body.request_id, png })
      if (!result?.attachment) throw Error(t('未能上传图片，请重试', 'Upload failed. Please retry.'))
      body.attachment = result.attachment
    }
  }
}
