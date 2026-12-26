import { t } from './i18n.js'
import { mathText } from './math.js'
import { chatMarkdown } from './markdown.js'

const usage = {
  '': t('自动选择', 'Automatic'),
  prefer: t('优先复用', 'Prefer'),
  required: t('必须复用', 'Required'),
  direct: t('直接调用', 'Direct call'),
  exclude: t('不使用', 'Exclude'),
}

export function earlierProofs({ view, esc }, key) {
  const { run, f, through } = view()
  const contract = run.scope?.revision_contract || run.revision_contract
  if (through != null || f.historical || !contract) return ''
  if (key) {
    const source = contract.sources.find((i) => i.goal === key)
    return source?.version
      ? `<button class="ref" data-earlier="${Number(source.version)}" value="${esc(key)}">v${Number(source.version)} · ${esc(key)}</button>`
      : ''
  }
  const receipts = new Map((run.delivery?.reuse || []).map((r) => [r.goal, r.usage]))
  const outcomes = {
    direct: t('直接调用', 'Called directly'),
    indirect: t('间接调用', 'Called indirectly'),
    unused: t('未调用', 'Not used'),
  }
  return (
    (contract.single ? `<span>${t('一个总定理', 'One theorem')}</span>` : '') +
    contract.sources
      .map((source) => {
        const { goal, version, decl, mode } = source
        const result = receipts.get(goal)
        const label = (version ? 'v' + Number(version) + ' · ' : '') + esc(decl || goal)
        const link = version
          ? `<button data-earlier="${Number(version)}" value="${esc(goal)}">${label}</button>`
          : `<b>${label}</b>`
        const status = [...new Set([usage[mode], outcomes[result]].filter(Boolean))].join(' · ')
        return `<div>${link} <small>${esc(status)}</small></div>`
      })
      .join('')
  )
}

// Prefill the review controls only. A user's explicit selection wins over later edits.
function suggestedMode(text) {
  if (/无需复用|不必(?:调用|引用|使用|复用)|允许用标准库|\boptional\b/i.test(text)) return 'prefer'
  if (/排除|(?:不要|不再|不|禁止)(?:使用|复用|引用|调用)|\b(?:do not|don't|never) (?:re)?use\b/i.test(text))
    return 'exclude'
  if (/直接(?:调用|引用)|\bdirect(?:ly)? (?:call|use|invoke)\b/i.test(text)) return 'direct'
  if (/(?:必须|务必|强制|应当)(?:使用|复用|引用|调用)|保留原(?:有)?证明|\bmust (?:re)?use\b/i.test(text))
    return 'required'
  if (/优先|尽量|\bprefer/i.test(text)) return 'prefer'
  if (/用(?:该|这个|当前|刚才的|之前的)(?:结论|定理|引理|命题)/.test(text)) return 'required'
  return ''
}
function merge(text) {
  return (
    !/(?:不|不要|无需)合并/.test(text) &&
    /合并(?:为|成|整理|这)|整理成一个|合为一个|\b(?:merge|combine)\b.*\b(?:one|single)\b/i.test(text)
  )
}

// Each revision closes the current assignment. Only an explicit resume starts work.
export async function amend(
  { view, post, ic, esc, poll, toast, studio },
  suggestion = '',
  original = '',
  source,
) {
  const run = view().run
  if (!run || view().through != null || document.getElementById('revisionSheet')) return
  const dialog = document.createElement('dialog')
  dialog.id = 'revisionSheet'
  dialog.className = 'spaceModal'
  dialog.setAttribute('aria-labelledby', 'revisionTitle')
  document.body.append(dialog)
  const find = (selector) => dialog.querySelector(selector)
  const close = () => dialog.close()
  dialog.onclose = () => dialog.remove()
  const request = (action, fields = {}) => post('/api/revisions', { run: run.id, action, ...fields })
  const button = (id, text, cls = 'subtle') => `<button class="${cls}" data-rv="${id}">${text}</button>`
  const body = (title, content, foot = '') => {
    dialog.innerHTML = `<div class="spaceHead"><h2 id="revisionTitle">${ic('file', 17)}${title}</h2>
      <button class="icon" data-rv="close" aria-label="${t('关闭', 'Close')}">${ic('close')}</button></div>
      <div class="spaceBody">${content}</div><p class="spaceError" role="alert"></p>
      ${foot ? `<div class="spaceFoot">${foot}</div>` : ''}`
  }
  body(t('委托版本', 'Task versions'), '<span class="spinner"></span>')
  dialog.showModal()
  const keep = new Set(),
    choices = new Map()
  let info,
    draft,
    single,
    rebuild = false,
    busy = false,
    expanded,
    scroll = 0,
    query = ''
  const saveLabel = () => t('保存 v', 'Save v') + (info.version + 1)
  const error = (e) => {
    find('.spaceError').textContent = e.message
  }
  const item = (i, current = true) => {
    const name = i.short_name || i.goal
    return `<div class="revItem">
      ${
        current && i.statement && i.decl
          ? `<details class="revClaim"><summary>${esc(name)}${ic('down', 13)}</summary><p>${esc(i.statement)}</p></details>`
          : `<b>${esc(name)}</b>`
      }
      <small>${i.version ? 'v' + Number(i.version) + ' · ' : ''}${i.state && state[i.state] ? state[i.state] + ' · ' : ''}${esc(i.decl || i.statement || i.goal)}</small>
      <div class="revOptions">
        ${current ? `<label><input type="checkbox" value="${esc(i.goal)}" ${keep.has(i.goal) ? 'checked' : ''} aria-label="${t('保留交付 ', 'Keep as goal ')}${esc(name)}">${t('保留交付', 'Keep as goal')}</label>` : ''}
        ${
          i.verified
            ? `<select aria-label="${t('证明依据 ', 'Proof source ')}${esc(name)}" data-source="${esc(i.goal)}">
          ${Object.entries(usage)
            .map(([mode, label]) => `<option value="${mode}">${label}</option>`)
            .join('')}
        </select>`
            : ''
        }
      </div></div>`
  }
  const editor = (fromHistory) => {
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
    const candidates = info.candidates || []
    const rows = edit
      ? info.items.map((i) => item(i)).join('') +
        (candidates.length
          ? `
      ${candidates.length > 12 ? `<input type="search" placeholder="${t(`查找其他 ${candidates.length} 个命题或声明`, `Search ${candidates.length} other claims and declarations`)}" aria-label="${t('查找命题或声明', 'Find claims or declarations')}">` : ''}
      <div id="revEarlier"></div>`
          : '')
      : ''
    const canDrain = run.actions?.includes('drain')
    const budget = info.usage
    body(
      `${edit ? t('修订委托', 'Revise task') : t('当前委托', 'Current task')} <small>v${info.version}</small>`,
      `${edit && original ? `<p class="revText revOriginal">${esc(original)}</p>` : ''}
      <textarea aria-label="${t('委托内容', 'Task description')}" spellcheck="false" ${edit ? '' : 'readonly'}></textarea>
      ${rows ? `<details id="revisionSources"><summary>${t('原目标与证明', 'Earlier goals and proofs')}<small id="retainCount"></small>${ic('down', 16)}</summary>${rows}</details>` : ''}
      ${
        edit
          ? `<div class="revOptions">
        <label><input type="checkbox" id="revisionSingle">${t('合并为一个总定理', 'Merge into one theorem')}</label>
        <label id="revisionRestart" hidden><input type="checkbox" id="revisionRebuild" ${rebuild ? 'checked' : ''}>${t('按原文重新规划', 'Replan unchanged text')}</label>
      </div>`
          : ''
      }
      ${history ? `<h3>${t('历史版本', 'Version history')}</h3>${history}` : ''}`,
      edit
        ? `<small id="revisionHint" aria-live="polite"></small>${button('close', t('取消', 'Cancel'))}${button('save', saveLabel(), 'primary')}`
        : `<small>${canDrain ? t('暂停后可修订', 'Pause to revise') : t('当前只读', 'Read only')}</small>${canDrain ? button('drain', t('交接后暂停', 'Pause after handoff'), 'primary') : button('close', t('关闭', 'Close'))}`,
    )
    const input = find('textarea')
    input.value = draft
    if (fromHistory) {
      find(`[data-rv="${fromHistory}"]`).focus({ preventScroll: true })
    } else if (edit) input.focus({ preventScroll: true })
    if (!edit) return
    const fields = [...dialog.querySelectorAll('select[data-source]')]
    const earlier = find('#revEarlier')
    const search = find('input[type=search]')
    let previous = []
    const group = find('#revisionSources')
    const update = () => {
      const intent = draft === suggestion ? original : ''
      const unchanged = draft.trim() === info.problem
      const merged = single ?? (!unchanged && (merge(draft) || merge(intent)))
      find('#revisionSingle').checked = merged
      const reuse = Object.create(null)
      const refs = new Map()
      for (const part of [intent, draft]) {
        for (const clause of part.split(/[，。；,;\n]/)) {
          const mode = suggestedMode(clause)
          for (const [, goal] of clause.matchAll(/\[\[claim:([^\[\]]{1,512})\]\]/g)) {
            if (!refs.get(goal)) refs.set(goal, mode)
          }
        }
      }
      const hint = suggestedMode(intent) || suggestedMode(draft)
      for (const [goal, mode] of choices) if (mode) reuse[goal] = mode
      const suggest = (goal) => {
        if (!choices.has(goal)) reuse[goal] = refs.get(goal) || hint || 'prefer'
      }
      if (!unchanged) {
        if (refs.size) {
          for (const { goal } of candidates) if (refs.has(goal)) suggest(goal)
          for (const field of fields) if (refs.has(field.dataset.source)) suggest(field.dataset.source)
        } else if (merged || (fields.length === 1 && (hint || /复用|\breuse\b/i.test(intent + draft)))) {
          for (const field of fields) suggest(field.dataset.source)
        }
      }
      if (earlier) {
        const shown = candidates.filter(({ goal }) => reuse[goal])
        for (const i of candidates) {
          if ((search && !query) || shown.length >= 12) break
          if (
            !reuse[i.goal] &&
            (!query || (i.goal + ' ' + i.decl).toLowerCase().includes(query.toLowerCase()))
          )
            shown.push(i)
        }
        if (shown.length !== previous.length || shown.some((v, i) => v !== previous[i])) {
          earlier.innerHTML = shown.map((i) => item(i, false)).join('')
          previous = shown
        }
      }
      for (const field of dialog.querySelectorAll('select[data-source]')) {
        const mode = reuse[field.dataset.source] || ''
        if (field.value !== mode) {
          field.value = mode
          field.dispatchEvent(new Event('change'))
        }
      }
      const modes = Object.values(reuse)
      if (group) {
        const used = modes.filter((mode) => mode !== 'exclude').length
        find('#retainCount').textContent = t(
          `保留 ${keep.size} · 复用 ${used}`,
          `Keep ${keep.size} · Reuse ${used}`,
        )
        group.open = expanded ?? !!modes.length
      }
      const canRebuild = unchanged && keep.size < info.items.length
      find('#revisionRestart').hidden = !canRebuild
      const conflict = merged && keep.size
      const tooLong = draft.length > 100000 && Array.from(draft).length > 100000
      const message = !draft.trim()
        ? t('请输入委托内容', 'Enter a task description')
        : conflict
          ? t('合并时请取消保留交付', 'Uncheck kept goals to merge')
          : tooLong
            ? t('委托请限制在 10 万字以内', 'Limit the request to 100,000 characters')
            : t('保存后暂停', 'Paused after saving') +
              (budget
                ? t(' · 已用请求 ', ' · Requests used ') +
                  budget.requests +
                  (budget.limit ? ' / ' + budget.limit : '')
                : '')
      find('#revisionHint').textContent = message
      find('[data-rv="save"]').disabled =
        busy || !!conflict || tooLong || !draft.trim() || (unchanged && !(canRebuild && rebuild))
      return { reuse, single: merged, rebuild: canRebuild && rebuild }
    }
    if (search) {
      search.value = query
      search.oninput = () => {
        query = search.value
        update()
      }
    }
    if (group)
      group.ontoggle = () => {
        expanded = group.open
      }
    input.oninput = () => {
      draft = input.value
      rebuild = find('#revisionRebuild').checked = false
      update()
    }
    dialog.onchange = ({ target }) => {
      if (target.id === 'revisionRebuild') rebuild = target.checked
      else if (target.id === 'revisionSingle') single = target.checked
      else if (target.dataset.source) choices.set(target.dataset.source, target.value)
      else if (target.type === 'checkbox') {
        if (target.checked) keep.add(target.value)
        else keep.delete(target.value)
      } else return
      update()
    }
    update()
    find('.spaceBody').scrollTop = scroll
    return update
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
  const locate = (goal) => {
    const entry = [...dialog.querySelectorAll('[data-past]')].find((el) => el.dataset.past === goal)
    if (!entry) return error(new Error(t('该版本没有此命题', 'This claim was not in that version')))
    entry.open = true
    entry.querySelector('summary').focus({ preventScroll: true })
    entry.scrollIntoView({ block: 'start' })
  }
  const past = async (version) => {
    const data = await request('view', { version })
    const delivery = data.delivery
    const title = delivery?.accepted
      ? t('已通过验收', 'Accepted')
      : delivery?.all_proved
        ? t('目标已核验', 'Goals verified')
        : delivery?.state === 'paused'
          ? t('存档时已暂停', 'Paused when saved')
          : t('未通过整体验收', 'Not accepted')
    const labels = new Map(data.items.map((i) => [i.goal, i.short_name || i.goal]))
    const note = chatMarkdown(
      new Map(),
      {
        homeClaim: (project, goal) =>
          !project && labels.has(goal)
            ? `<button class="ref" data-rv="locate" value="${esc(goal)}">${esc(labels.get(goal))}</button>`
            : '',
      },
      esc,
    )
    body(
      t('委托 v', 'Task v') + version,
      `<p class="revText">${mathText(data.problem, esc)}</p>
        ${
          delivery
            ? `<h3>${title}</h3>
        ${delivery.reuse_error ? `<p class="warning">${esc(delivery.reuse_error)}</p>` : ''}
        ${delivery.note ? `<div class="chatBody">${note(delivery.note)}</div>` : ''}`
            : ''
        }
        <h3>${t('历史节点', 'Past nodes')} ${data.nodes.length}</h3>` +
        data.nodes
          .map(
            (n) => `<details data-past="${esc(n.goal)}"><summary><b>${esc(labels.get(n.goal) || n.goal)}</b>
        <small>${esc(state[n.state] || t('历史记录', 'History'))}</small>${ic('down', 16)}</summary>
        <p class="revText">${mathText(n.statement, esc)}</p>
        ${n.blocked ? `<p>${esc(n.blocked)}</p>` : ''}${n.header ? `<pre>${esc(n.header)}</pre>` : ''}
        ${(data.citations || [])
          .filter((c) => c.goal === n.goal)
          .map((c) => `<small>${t('参考资料 第', 'Source Line')} ${c.line}${t(' 行', '')}</small>`)
          .join('')}
        ${n.proof ? `<small>${esc(n.proof)}</small>` : ''}
        ${n.children?.length ? `<div class="earlierProofs"><small>${t('依赖', 'Dependencies')}</small> ${n.children.map((child) => (child.includes('#') ? esc(child) : `<button data-rv="locate" value="${esc(child)}">${esc(child)}</button>`)).join(' ')}</div>` : ''}</details>`,
          )
          .join(''),
      `<small>${t('只读 · 已存检查点', 'Read only · Checkpoint saved')}</small>${source ? button('close', t('关闭', 'Close')) : button('back', t('返回', 'Back'))}`,
    )
    if (source) locate(source.goal)
    else find('[data-rv="back"]').focus()
  }
  let update
  dialog.oncancel = (e) => {
    if (busy) e.preventDefault()
  }
  dialog.onclick = async (e) => {
    const b = e.target.closest('button[data-rv]')
    if (!b || busy) return
    const key = b.dataset.rv
    if (key === 'close') return close()
    if (key === 'locate') return locate(b.value)
    if (key === 'back') {
      update = editor(b.dataset.version)
      return
    }
    if (view().run?.id !== run.id || view().through != null)
      return error(new Error(t('项目已切换，请重新核对委托', 'Project changed. Review the task again.')))
    if (key === 'drain') {
      close()
      return studio.act('drain')
    }
    try {
      busy = true
      b.disabled = true
      find('.spaceBody').inert = true
      if (key === 'save') {
        const fields = update()
        b.textContent = t('保存中…', 'Saving…')
        const r = await request('revise', {
          problem: draft,
          version: info.version,
          state: info.state,
          updated: info.updated,
          keep: [...keep],
          ...fields,
        })
        close()
        toast(
          t('已保存委托 v', 'Saved task v') +
            r.version +
            t('，继续运行后开始处理', '. Resume the run to apply changes.'),
        )
        await poll()
      } else {
        scroll = find('.spaceBody').scrollTop
        await past(Number(key))
        find('[data-rv="back"]').dataset.version = key
      }
    } catch (e) {
      if (key === 'save') b.textContent = saveLabel()
      error(e)
    } finally {
      b.disabled = false
      find('.spaceBody').inert = false
      busy = false
    }
  }
  try {
    if (source) return await past(source.version)
    info = await request('info')
    if (suggestion && ((run.revision ?? 1) !== info.version || run.state !== info.state))
      throw new Error(t('项目已更新，请重新核对建议', 'Project changed. Review the suggestion again.'))
    draft = (info.can_edit && suggestion) || info.problem
    update = editor()
  } catch (e) {
    body(t('委托版本', 'Task versions'), '')
    error(e)
  }
}
