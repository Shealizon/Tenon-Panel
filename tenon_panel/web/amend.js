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
      <button class="icon" data-rv="close" aria-label="关闭">${ic('close')}</button></div>
      <div class="spaceBody">${content}</div><p class="spaceError" role="alert"></p>
      ${foot ? `<div class="spaceFoot">${foot}</div>` : ''}`
  }
  const value = (x) => esc(String(x || ''))
  body('委托版本', '<span class="spinner"></span>')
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
          `<b>v${h.version}</b><span>${new Date(h.updated).toLocaleString('zh-CN', { hour12: false })}</span>
      <small>${h.count} 个节点</small>${ic('next', 14)}`,
          'revRow',
        ),
      )
      .join('')
    body(
      `${edit ? '修订委托' : '当前委托'} <small>v${info.version}</small>`,
      `<textarea aria-label="委托内容" spellcheck="false" ${edit ? '' : 'readonly'}>${value(draft)}</textarea>
      ${
        edit && info.items.length
          ? `<details ${keep.size ? 'open' : ''}><summary>保留原目标 · <span id="retainCount">${keep.size}</span>${ic('down', 16)}</summary>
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
      ${history ? `<h3>历史版本</h3>${history}` : ''}`,
      edit
        ? `<small id="revisionHint"></small>${button('close', '取消')}${button('save', '保存 v' + (info.version + 1), 'primary')}`
        : `<small>暂停后可修订</small>${(run.actions || []).includes('drain') ? button('drain', '交接后暂停', 'primary') : button('close', '关闭')}`,
    )
    const update = () => {
      if (!edit) return
      const n = dialog.querySelector('#retainCount')
      if (n) n.textContent = keep.size
      dialog.querySelector('#revisionHint').textContent =
        (keep.size ? '仅新增目标重新形式化' : '重新形式化全部目标') + ' · 保存后暂停'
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
    done: '已核验',
    prove: '待证明',
    compose: '待合成',
    blocked: '受阻',
    waiting: '等待依赖',
    split: '待拆分',
    refuted: '已证伪',
  }
  const past = async (version) => {
    const data = await request('view', { version })
    body(
      '委托 v' + version,
      `<p class="revText">${value(data.problem)}</p><h3>历史节点 · ${data.nodes.length}</h3>` +
        data.nodes
          .map(
            (
              n,
            ) => `<details><summary><b>${value(data.items.find((i) => i.goal === n.goal)?.short_name || n.goal)}</b>
        <small>${value(state[n.state] || '历史记录')}</small>${ic('down', 16)}</summary>
        <p class="revText">${value(n.statement)}</p>
        ${n.blocked ? `<p>${value(n.blocked)}</p>` : ''}${n.header ? `<pre>${value(n.header)}</pre>` : ''}
        ${(data.citations || [])
          .filter((c) => c.goal === n.goal)
          .map((c) => `<small>参考资料 · 第 ${c.line} 行 </small>`)
          .join('')}
        ${n.children?.length ? `<small>依赖　${value(n.children.join(' · '))}</small>` : ''}</details>`,
          )
          .join(''),
      `<small>只读 · 已存检查点</small>${button('back', '返回')}`,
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
        b.textContent = '保存中…'
        const r = await request('revise', {
          problem: draft,
          version: info.version,
          state: info.state,
          keep: [...keep],
        })
        close()
        toast('已保存委托 v' + r.version + '，继续运行后开始处理')
        await poll()
      } else await past(Number(key))
    } catch (e) {
      if (key === 'save') b.textContent = '保存 v' + (info.version + 1)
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
    body('委托版本', '')
    error(e)
  }
}
