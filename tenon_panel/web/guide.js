import { apiFetch, t, language, systemMessage } from './i18n.js'
import { followMathlib, progressNotice } from './mathlib.js'

// Read-only examples stay in their own tab. Only explicit imports create projects.
export function installGuide({ flags, capabilities, ic, esc, view, poll, toast }) {
  const modal = document.createElement('dialog')
  modal.id = 'tgModal'
  modal.setAttribute('aria-labelledby', 'tgHeading')
  document.body.append(modal)
  let opened = false,
    running = false,
    reading = false
  const label = t('示例项目', 'Examples')
  const details = {
    add: t('查看引理如何被下游定理调用。', 'Follow a lemma into the theorem that uses it.'),
    prime: t('用素数 2 证伪原命题。', 'See how the prime 2 refutes the claim.'),
    even: t('已暂停。可从奇偶性引理继续证明。', 'Paused after the parity lemma. Continue the proof.'),
    sqrt: t('通过无穷递降法完成证明。', 'Explore a proof by infinite descent.'),
    route: t('追踪一个反例如何改变证明路线。', 'Trace a change of plan after a counterexample.'),
  }
  function show(title, body) {
    modal.innerHTML = `<div class="tgTop"><h2 id="tgHeading">${title}</h2><button class="icon" type="button" data-tg="close" aria-label="${t('关闭', 'Close')}">${ic('close', 18)}</button></div>${body}`
    if (!modal.open) modal.showModal()
  }
  function setupPrompt() {
    show(
      t('完成配置', 'Finish setup'),
      `<p>${t('发送消息或运行证明前，请先连接模型并设置请求上限。', 'Connect a model and set a request limit before sending messages or running proofs.')}</p><div class="tgFoot"><button data-tg="close">${t('稍后', 'Later')}</button><a class="tgPrimary" href="/?setup=1&lang=${language}">${t('继续配置', 'Continue setup')}</a></div>`,
    )
  }
  async function request(key, action = key ? 'import' : 'list') {
    const res = await apiFetch('/api/examples', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, key, lang: language }),
    })
    const data = await res.json()
    if (!res.ok)
      throw new Error(
        systemMessage(data.error) ||
          t('请检查 Lean 环境及本地权限。', 'Check the local Lean installation and file permissions.'),
      )
    return data
  }
  const notice = progressNotice('tgStatus')
  const watchMathlib = capabilities?.onboarding ? followMathlib(ic, true) : null
  let lastProgress = '',
    timer,
    trackedGroup = '',
    hidden = false
  async function refresh() {
    await view().collections?.load()
    await poll()
  }
  async function follow(data) {
    clearTimeout(timer)
    const { progress, group } = data
    if (!progress) {
      const changed = !!lastProgress
      lastProgress = trackedGroup = ''
      notice.hidden = true
      if (changed) await refresh()
      return
    }
    trackedGroup = group
    const { status, current, done, total } = progress
    const working = status === 'running'
    const next = [group, status, done].join('/')
    if (next !== lastProgress) {
      const changed = !!lastProgress
      lastProgress = next
      if (!working) hidden = false
      const title = data.items.find((row) => row.key === current)?.title || label
      notice.hidden = hidden
      notice.innerHTML = `<div class="tgTop"><strong>${working ? t('正在导入示例项目', 'Preparing examples') : t('示例导入中断', 'Import interrupted')} ${done}/${total}</strong><button class="icon" type="button" data-tg="hide" aria-label="${t('收起', 'Hide')}">${ic('close', 15)}</button></div>
        <div class="tgTop"><span>${working ? '<i class="spinner"></i>' : ''}${esc(title)}</span>${working ? '' : `<button type="button" data-tg="retry">${t('重试', 'Retry')}</button>`}</div>
        ${working ? `<progress aria-label="${label}" max="${total}" value="${done}"></progress>` : ''}`
      if (changed) await refresh()
    }
    if (working && trackedGroup === group) timer = setTimeout(check, 1100)
  }
  async function check() {
    try {
      await follow(await request())
    } catch {
      // A brief connection loss need not interrupt the server-side import.
      if (trackedGroup) timer = setTimeout(check, 3500)
    }
  }
  window.addEventListener('tenon:examples', (event) => {
    if (trackedGroup && event.detail?.group !== trackedGroup) {
      clearTimeout(timer)
      notice.hidden = true
      trackedGroup = lastProgress = ''
    }
  })
  if (view().collections && !view().preview && !view().needsSetup) check()
  async function reveal(group) {
    if (!group) return
    modal.close()
    await refresh()
    if (view().collections?.examples()?.group === group) await view().collections.openGroup(group)
  }
  async function open(manage = false) {
    if (!manage && view().collections?.examples()?.group) {
      try {
        await view().collections?.load()
        const group = view().collections?.examples()?.group
        if (group) return await view().collections.openGroup(group)
      } catch (error) {
        toast(error.message)
      }
    }
    if (running) {
      if (!modal.open) modal.showModal()
      return
    }
    if (reading) return
    reading = true
    const browse = `<a class="tgBrowse" href="/examples-readonly?workspace=1&lang=${language}" target="_blank" rel="noopener" title="${t('在新标签页查看随附的核验记录', 'View recorded results in a new tab')}">${t('只读浏览', 'View read-only')}${ic('external', 14)}</a>`
    try {
      const catalog = await request()
      if (catalog.progress?.status === 'running') {
        hidden = notice.hidden = false
        await follow(catalog)
        return show(
          label,
          `<p>${t('导入期间仍可浏览只读示例。', 'Browse recorded examples while importing.')}</p><div class="tgFoot">${browse}<button data-tg="close">${t('收起', 'Hide')}</button></div>`,
        )
      }
      const description =
        !catalog.group && catalog.seen
          ? t(
              '重新导入将在新的示例项目集中创建副本，已有项目保持原样。',
              'Reimport creates copies in a new Examples collection. Your existing projects stay unchanged.',
            )
          : t(
              '只读浏览展示随附的核验记录。导入后可在本机核验、编辑和续证。',
              'Browse recorded results without installing Lean. Import to check locally, edit or resume.',
            )
      show(
        label,
        `<p>${description}</p>
      <form><div class="tgChoices">${catalog.items.map((item) => `<label><input type="checkbox" name="key" value="${item.key}" ${item.installed ? 'disabled checked' : 'checked'}><span><strong>${esc(item.title)}</strong><small>${details[item.key]}</small></span><small>${item.installed ? t('已导入', 'Imported') : ''}</small></label>`).join('')}</div>
      <div class="tgProgress" role="status" aria-live="polite"></div><div class="tgFoot">${browse}<button type="submit" class="tgPrimary"></button></div></form>`,
      )
      const form = modal.querySelector('form'),
        submit = form.querySelector('[type=submit]')
      const preview = form.querySelector('.tgBrowse')
      const selection = () => new FormData(form).getAll('key')
      const render = () => {
        const keys = selection()
        const n = keys.length
        // The recording exporter and the import catalog share the ordered TITLES list.
        const at = catalog.items.findIndex((item) => item.key === keys[0])
        preview.search = new URLSearchParams({ workspace: 1, lang: language, example: Math.max(at, 0) })
        submit.disabled = !n && !catalog.group
        submit.textContent = n
          ? t(`导入 ${n} 个项目`, `Import ${n} project${n === 1 ? '' : 's'}`)
          : catalog.group
            ? t('打开项目集', 'Open collection')
            : t('选择项目', 'Select projects')
      }
      form.onchange = render
      render()
      form.onsubmit = async (e) => {
        e.preventDefault()
        if (running) return
        const keys = selection()
        if (!keys.length) return reveal(catalog.group).catch((err) => toast(err.message))
        if (view().requireSetup()) return
        running = true
        const line = form.querySelector('.tgProgress')
        submit.disabled = true
        submit.textContent = t('正在导入…', 'Importing…')
        for (const el of form.querySelectorAll('input')) el.disabled = true
        let group = catalog.group,
          done = 0
        try {
          for (const key of keys) {
            const item = catalog.items.find((row) => row.key === key)
            const el = form.querySelector(`input[value="${key}"]`)
            const row = el.closest('label')
            row.classList.add('tgWorking')
            const phase = t('本地 Lean 核验', 'Checking with Lean')
            line.innerHTML = `<span><i class="spinner"></i>${phase} ${done + 1}/${keys.length}</span><progress max="${keys.length}" value="${done}"></progress>`
            if (modal.open) row.scrollIntoView({ block: 'nearest' })
            const updated = await request(key)
            group = updated.group
            item.installed = true
            done++
            line.querySelector('progress').value = done
            el.closest('label').classList.remove('tgWorking')
            el.closest('label').lastElementChild.textContent = t('已导入', 'Imported')
          }
          if (trackedGroup) await check()
          if (modal.open) await reveal(group)
          else {
            await refresh()
            toast(t(`已导入 ${done} 个项目`, `Imported ${done} project${done === 1 ? '' : 's'}`))
          }
        } catch (error) {
          await refresh()
          line.textContent = error.message
          if (!modal.open) toast(error.message)
          catalog.group = group
          for (const el of form.querySelectorAll('input')) {
            el.disabled = catalog.items.find((row) => row.key === el.value).installed
            el.closest('label').classList.remove('tgWorking')
          }
          render()
        } finally {
          running = false
        }
      }
    } catch (err) {
      show(
        label,
        `<p role="alert">${esc(err.message)}</p><div class="tgFoot">${browse}<button data-tg="manage">${t('重试', 'Retry')}</button></div>`,
      )
    } finally {
      reading = false
    }
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tg]')
    if (!b) return
    if (b.dataset.tg === 'close') modal.close()
    if (b.dataset.tg === 'hide') hidden = notice.hidden = true
    if (b.dataset.tg === 'retry') {
      b.disabled = true
      request(undefined, 'retry')
        .then(follow)
        .catch((err) => toast(err.message))
        .finally(() => {
          b.disabled = false
        })
    }
    if (b.dataset.tg === 'examples' || b.dataset.tg === 'manage') {
      b.closest('dialog')?.close()
      open(b.dataset.tg === 'manage')
    }
  })
  return {
    setupPrompt,
    watchMathlib,
    home() {
      if (!opened && flags.get('examples') === '1' && view().collections) {
        opened = true
        open()
      }
    },
  }
}
