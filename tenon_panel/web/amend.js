import { t } from './i18n.js'
// Each revision closes the current assignment. Only an explicit resume starts work.
export async function amend({ view, post, ic, esc, poll, toast, studio }, suggestion = '') {
  const run = view().run
  if (!run || view().through != null || document.getElementById('revisionSheet')) return
  const dialog = document.createElement('dialog')
  dialog.id = 'revisionSheet'
  dialog.className = 'spaceModal'
  dialog.setAttribute('aria-labelledby', 'revisionTitle')
  document.body.append(dialog)
  dialog.onclose = () => dialog.remove()
  const close = () => dialog.close()
  const request = (action, fields = {}) => post('/api/revisions', { run: run.id, action, ...fields })
  const button = (id, text, cls = 'subtle') => `<button class="${cls}" data-rv="${id}">${text}</button>`
  const body = (title, content, foot = '') => {
    dialog.innerHTML = `<div class="spaceHead"><h2 id="revisionTitle">${ic('file', 17)}${title}</h2>
      <button class="icon" data-rv="close" aria-label="${t('关闭', 'Close')}">${ic('close')}</button></div>
      <div class="spaceBody">${content}</div><p class="spaceError" role="alert"></p>
      ${foot ? `<div class="spaceFoot">${foot}</div>` : ''}`
  }
  const value = (x) => esc(String(x || ''))
  body(t('委托版本', 'Task versions'), '<span class="spinner"></span>')
  dialog.showModal()
  let info,
    draft,
    keep = new Set(),
    busy = false
  const error = (e) => {
    dialog.querySelector('.spaceError').textContent = e.message
  }
  const editor = () => {
    const edit = info.can_edit
    const history = info.history
      .slice()
      .reverse()
      .map((h) =>
        button(
          h.version,
          `<b>v${h.version}</b><span>${new Date(h.updated).toLocaleString(t('zh-CN', 'en-GB'), { hour12: false })}</span>
      <small>${h.count} ${t('个节点', h.count === 1 ? 'node' : 'nodes')}</small>${ic('next', 14)}`,
          'revRow',
        ),
      )
      .join('')
    body(
      `${edit ? t('修订委托', 'Revise task') : t('当前委托', 'Current task')} <small>v${info.version}</small>`,
      `<textarea aria-label="${t('委托内容', 'Task description')}" spellcheck="false" ${edit ? '' : 'readonly'}>${value(draft)}</textarea>
      ${
        edit && info.items.length
          ? `<details ${keep.size ? 'open' : ''}><summary>${t('保留原目标 ·', 'Keep original goals ·')} <span id="retainCount">${keep.size}</span>${ic('down', 16)}</summary>
        ${info.items
          .map(
            (
              i,
            ) => `<label><input type="checkbox" value="${value(i.goal)}" ${keep.has(i.goal) ? 'checked' : ''}>
          <span><b>${value(i.short_name || i.goal)}</b>${value(i.statement)}</span></label>`,
          )
          .join('')}</details>`
          : ''
      }
      ${history ? `<h3>${t('历史版本', 'Version history')}</h3>${history}` : ''}`,
      edit
        ? `<small id="revisionHint"></small>${button('close', t('取消', 'Cancel'))}${button('save', t('保存 v', 'Save v') + (info.version + 1), 'primary')}`
        : `<small>${t('暂停后可修订', 'Pause to revise')}</small>${(run.actions || []).includes('drain') ? button('drain', t('交接后暂停', 'Pause after handoff'), 'primary') : button('close', t('关闭', 'Close'))}`,
    )
    const update = () => {
      if (!edit) return
      const n = dialog.querySelector('#retainCount')
      if (n) n.textContent = keep.size
      dialog.querySelector('#revisionHint').textContent =
        (keep.size
          ? t('仅新增目标重新形式化', 'Formalize only the new goals')
          : t('重新形式化全部目标', 'Formalize all goals again')) +
        t(' · 保存后暂停', ' · Pause after saving')
      dialog.querySelector('[data-rv="save"]').disabled =
        !draft.trim() || (draft.trim() === info.problem && keep.size === info.items.length)
    }
    dialog.querySelector('textarea').oninput = (e) => {
      draft = e.target.value
      update()
    }
    dialog.onchange = (e) => {
      if (e.target.type === 'checkbox') {
        if (e.target.checked) keep.add(e.target.value)
        else keep.delete(e.target.value)
        update()
      }
    }
    update()
  }
  const state = {
    done: t('已核验', 'Verified'),
    prove: t('待证明', 'To prove'),
    compose: t('待合成', 'To compose'),
    blocked: t('受阻', 'Blocked'),
    waiting: t('等待依赖', 'Waiting on dependencies'),
    split: t('待拆分', 'To split'),
    refuted: t('已证伪', 'Refuted'),
  }
  const past = async (version) => {
    const data = await request('view', { version })
    body(
      t('委托 v', 'Task v') + version,
      `<p class="revText">${value(data.problem)}</p><h3>${t('历史节点 ·', 'Past nodes ·')} ${data.nodes.length}</h3>` +
        data.nodes
          .map(
            (
              n,
            ) => `<details><summary><b>${value(data.items.find((i) => i.goal === n.goal)?.short_name || n.goal)}</b>
        <small>${value(state[n.state] || t('历史记录', 'History'))}</small>${ic('down', 16)}</summary>
        <p class="revText">${value(n.statement)}</p>
        ${n.blocked ? `<p>${value(n.blocked)}</p>` : ''}${n.header ? `<pre>${value(n.header)}</pre>` : ''}
        ${(data.citations || [])
          .filter((c) => c.goal === n.goal)
          .map((c) => `<small>${t('参考资料 · 第', 'Source · Line')} ${c.line}${t(' 行', '')} </small>`)
          .join('')}
        ${n.children?.length ? `<small>${t('依赖', 'Dependencies')}　${value(n.children.join(' · '))}</small>` : ''}</details>`,
          )
          .join(''),
      `<small>${t('只读 · 已存检查点', 'Read-only · Checkpoint saved')}</small>${button('back', t('返回', 'Back'))}`,
    )
  }
  dialog.oncancel = (e) => {
    if (busy) e.preventDefault()
  }
  dialog.onclick = async (e) => {
    const b = e.target.closest('button[data-rv]')
    if (!b || busy) return
    const key = b.dataset.rv
    if (key === 'close') return close()
    if (key === 'back') return editor()
    if (view().run?.id !== run.id) return close()
    if (key === 'drain') {
      close()
      return studio.act('drain')
    }
    try {
      busy = true
      b.disabled = true
      if (key === 'save') {
        b.textContent = t('保存中…', 'Saving…')
        const r = await request('revise', {
          problem: draft,
          version: info.version,
          state: info.state,
          keep: [...keep],
        })
        close()
        toast(
          t('已保存委托 v', 'Saved task v') +
            r.version +
            t('，继续运行后开始处理', '. Resume the run to apply changes.'),
        )
        await poll()
      } else await past(Number(key))
    } catch (e) {
      if (key === 'save') b.textContent = t('保存 v', 'Save v') + (info.version + 1)
      error(e)
    } finally {
      b.disabled = false
      busy = false
    }
  }
  try {
    info = await request('info')
    draft = (info.can_edit && suggestion) || info.problem
    editor()
  } catch (e) {
    body(t('委托版本', 'Task versions'), '')
    error(e)
  }
}
