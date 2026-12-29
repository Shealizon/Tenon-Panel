import { t } from './i18n.js'
import { mathText } from './math.js'
import { budgetStop } from './model.js'
import { fold, matches, words } from './search.js'
import { chatMarkdown } from './markdown.js'
import { catalog } from './entities.js'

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
  if (
    /仅作|只作|作为?对照|参考即可|无需|不必|不要求|可选|允许用标准库|\b(?:optional|for reference only|need not)\b/i.test(
      text,
    )
  )
    return 'prefer'
  if (
    /(?:不要|不再|不|不得|禁止|避免)直接(?:调用|引用|使用|复用)|\b(?:do not|don't|never) directly\b/i.test(
      text,
    )
  )
    return 'prefer'
  if (
    /排除|(?:不要|不再|不|禁止|不得)(?:使用|复用|引用|调用)|\b(?:do not|don't|never) (?:re)?use\b/i.test(text)
  )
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

// Only the phrase naming a source can suggest a binding obligation for it.
export function reuseSuggestions(intent, draft) {
  const refs = new Map()
  for (const part of [intent, draft]) {
    for (const clause of part.split(/[，。；,;！!?？\n]|\.\s/)) {
      const keys = [...clause.matchAll(/\[\[claim:([^\[\]]{1,512})\]\]/g)]
      if (!keys.length) continue
      const bare = clause.replace(/\[\[claim:[^\]]+\]\]/g, '')
      const ambiguous =
        /\b[a-zA-Z]\w*[._]\w+/.test(bare) ||
        (keys.length > 1 && /但|不|排除|\b(?:but|not|except)\b/i.test(bare))
      const mode = ambiguous ? 'prefer' : suggestedMode(bare)
      for (const [, key] of keys) {
        if (!refs.get(key)) refs.set(key, mode)
        else if (mode && refs.get(key) !== mode) refs.set(key, 'prefer')
      }
    }
  }
  const hint = refs.size
    ? ''
    : [intent, draft]
        .map((part) => (/\b[a-zA-Z]\w*[._]\w+/.test(part) ? '' : suggestedMode(part)))
        .find(Boolean)
  return { refs, hint }
}

// Each revision closes the current assignment. Only an explicit resume starts work.
export async function amend(
  { view, post, ic, esc, poll, toast, studio },
  suggestion = '',
  original = '',
  source,
  proposal,
) {
  const { run, entities } = view()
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
    restore,
    initial,
    query = ''
  const saveLabel = () => t('保存 v', 'Save v') + (info.version + 1)
  const error = (e) => {
    find('.spaceError').textContent = e.message
  }
  // Reuse the labels the reader actually saw. A goal key alone is not an
  // identity across revisions, and an earlier proof cannot become a target.
  const previousLabels = new Map()
  const label = (i) =>
    (i.version ?? info.version) === (run.revision ?? 1)
      ? Object.hasOwn(run.goals || {}, i.goal) && entities?.claim(i.goal)
      : previousLabels.get(i)
  const item = (i, current = true) => {
    const claim = (current || i.version) && label(i)
    const name = claim
      ? claim.id + ' ' + (i.short_name || (current ? claim.label : claim.fullLabel))
      : i.short_name || i.goal
    const evidence =
      i.state === 'refuted' &&
      run.delivery?.items?.length === 1 &&
      run.delivery.items[0].goal === i.goal &&
      run.delivery.items[0].status === 'refuted' &&
      run.delivery.note
    const facts = [
      i.version && 'v' + Number(i.version),
      i.draft_version && t('草稿', 'Draft') + ' v' + Number(i.draft_version),
      i.state !== 'draft' && state[i.state],
      current && i.draft_version && budgetStop(run.state, run.detail) && t('预算暂停', 'Budget pause'),
      i.decl || i.statement || i.goal,
    ].filter(Boolean)
    return `<div class="revItem">
      ${
        current && i.statement && i.decl
          ? `<details class="revClaim"><summary>${esc(name)}${ic('down', 13)}</summary><p>${esc(i.statement)}</p></details>`
          : `<b title="${esc(name)}">${esc(name)}</b>`
      }
      <small>${esc(facts.join(' · '))}</small>
      ${i.draft_version ? '<small>' + t('草稿留在原检查点，修订后不沿用。', 'Drafts stay in the original checkpoint and do not carry over.') + '</small>' : ''}
      ${evidence ? `<small>${esc(evidence)}</small>` : ''}
      ${i.state === 'refuted' ? `<small>${t('勾选后原命题仍参与验收，取消勾选仅保留历史。', 'Checked goals remain in scope. Unchecked goals stay in history.')}</small>` : ''}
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
  const signature = ({ reuse, single, rebuild, review_reuse }) =>
    JSON.stringify([
      draft,
      [...keep].sort(),
      Object.entries(reuse || {}).sort(),
      single,
      rebuild,
      !!review_reuse,
    ])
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
    const candidates = info.candidates || []
    const limit = 12
    const rows = edit
      ? info.items.map((i) => item(i)).join('') +
        (candidates.length
          ? `
      ${candidates.length > limit ? `<input type="search" placeholder="${t(`查找其他 ${candidates.length} 个命题或声明`, `Search ${candidates.length} other claims and declarations`)}" aria-label="${t('查找命题或声明', 'Find claims or declarations')}">` : ''}
      <div id="revEarlier"><small role="status"></small><div></div></div>`
          : '')
      : ''
    const canDrain = run.actions?.includes('drain')
    const budget = info.usage
    body(
      `${edit ? t('修订委托', 'Revise task') : t('当前委托', 'Current task')} <small>v${info.version}</small>`,
      `${edit && original ? `<p class="revText revOriginal">${esc(original)}</p>` : ''}
      <textarea aria-label="${t('委托内容', 'Task description')}" spellcheck="false" ${edit ? '' : 'readonly'}></textarea>
      ${
        edit && info.review_reuse?.length
          ? `<div id="reviewReuse" class="revOptions">
        ${info.review_reuse.map((r) => `<small>${esc(r.decl)} · ${usage[r.mode]} → ${usage.prefer}</small>`).join('')}
        <label><input type="checkbox"> ${t('确认改为优先复用，保留原证明并重新核验', 'Make these calls optional and keep the proofs for rechecking')}</label>
      </div>`
          : ''
      }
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
    if (!edit) return
    input.focus({ preventScroll: true })
    // Keep the focus ring inside the form, without scrolling the header or footer.
    const area = find('.spaceBody')
    const reveal = ({ target, type }) => {
      if (type === 'focusin' && !target.matches(':focus-visible')) return
      if (target.type !== 'search' && !target.closest('.revOptions')) return
      const bounds = area.getBoundingClientRect()
      let box = (target.closest('#revEarlier .revItem, label') || target).getBoundingClientRect()
      if (box.height + 10 > bounds.height) box = target.getBoundingClientRect()
      if (box.top < bounds.top + 5) area.scrollTop += box.top - bounds.top - 5
      else if (box.bottom > bounds.bottom - 5) area.scrollTop += box.bottom - bounds.bottom + 5
    }
    area.addEventListener('focusin', reveal)
    area.addEventListener(
      'keydown',
      (e) => {
        if ([' ', 'Enter', 'ArrowUp', 'ArrowDown'].includes(e.key)) reveal(e)
      },
      true,
    )
    const fields = [...dialog.querySelectorAll('select[data-source]')]
    const earlier = find('#revEarlier')
    const search = find('input[type=search]')
    let previous = [],
      boundary = 0
    const lookup = () => {
      if (!search) return candidates
      const tokens = words(query)
      if (!tokens.length) return []
      const exact = [],
        found = [],
        aliases = []
      const short = fold(query.trim())
      for (const i of candidates) {
        const ref = i.version && label(i)
        if (tokens.length === 1 && ref?.id?.toLowerCase() === tokens[0]) exact.push(i)
        else if (matches(tokens, i.goal, i.decl, i.short_name, ref?.fullLabel, ref?.id)) found.push(i)
        // Accept a copied compact caption, never trim mathematical ellipses.
        else if (
          short.endsWith('...') &&
          ref?.label?.endsWith('…') &&
          (short === fold(ref.label) || short === fold(ref.id + ' ' + ref.label))
        )
          aliases.push(i)
      }
      return exact.length ? exact : found.length ? found : aliases
    }
    let matching = lookup()
    const group = find('#revisionSources')
    const update = () => {
      const intent = draft === suggestion ? original : ''
      const unchanged = draft.trim() === info.problem
      const review = find('#reviewReuse')
      if (review) {
        review.hidden = !unchanged || !!single || keep.size > 0 || [...choices.values()].some(Boolean)
        const confirm = review.querySelector('input')
        if (review.hidden || rebuild) confirm.checked = false
        if (confirm.checked) {
          find('#revisionHint').textContent = t('保存后可本地重验', 'Local recheck available after saving')
          find('[data-rv="save"]').disabled = busy
          return { review_reuse: info.review_reuse }
        }
      }
      const merged = single ?? (!unchanged && (merge(draft) || merge(intent)))
      find('#revisionSingle').checked = merged
      const reuse = Object.create(null)
      const { refs, hint } = reuseSuggestions(intent, draft)
      for (const [goal, mode] of choices) if (mode) reuse[goal] = mode
      const suggest = (goal) => {
        if (!choices.has(goal)) reuse[goal] = refs.get(goal) || hint || 'prefer'
      }
      if (!unchanged && !proposal?.keep) {
        if (refs.size) {
          for (const { goal } of candidates) if (refs.has(goal)) suggest(goal)
          for (const field of fields) if (refs.has(field.dataset.source)) suggest(field.dataset.source)
        } else if (fields.length === 1 && (hint || /复用|\breuse\b/i.test(intent + draft))) {
          suggest(fields[0].dataset.source)
        } else if (merged && (!hint || hint === 'prefer') && (merge(draft) || merge(intent))) {
          // A local prohibition in unstructured prose cannot bind the entire group.
          for (const field of fields) suggest(field.dataset.source)
        }
      }
      if (earlier) {
        const [status, list] = earlier.children
        const hits = matching.slice(0, limit)
        const kept = candidates.filter((i) => reuse[i.goal] && !hits.includes(i))
        const shown = [...hits, ...kept]
        const selected = t(`已选 ${kept.length} 项`, `${kept.length} selected`)
        let hint = ''
        if (matching.length > limit)
          hint = t(
            `显示 ${limit} / ${matching.length} 项，继续输入以缩小范围`,
            `Showing ${limit} of ${matching.length}. Type more to narrow results.`,
          )
        else if (!hits.length && query.trim())
          hint = kept.length
            ? t(`没有新匹配，保留${selected}`, `No new matches · ${selected}`)
            : t('没有匹配的命题或声明', 'No matching claims or declarations')
        else if (!hits.length && kept.length) hint = selected
        if (
          !hits.length &&
          /^[tlcmd]\d+\b/i.test(fold(query.trim())) &&
          candidates.some((i) => i.version && i.version < info.version && !i.display_id)
        )
          hint += t(
            ' · 历史编号缺失时请用声明名或标题查找',
            ' · Try the declaration or title for unnumbered history',
          )
        if (status.textContent !== hint) status.textContent = hint
        if (
          boundary !== hits.length ||
          shown.length !== previous.length ||
          shown.some((v, i) => v !== previous[i])
        ) {
          const lostFocus = list.contains(document.activeElement)
          const rows = shown.map((i) => item(i, false))
          if (hits.length && kept.length)
            rows.splice(hits.length, 0, `<small class="revSelected">${selected}</small>`)
          list.innerHTML = rows.join('')
          previous = shown
          boundary = hits.length
          if (lostFocus) search?.focus()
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
        if (modes.length > used)
          find('#retainCount').textContent += t(' · 排除 ', ' · Exclude ') + (modes.length - used)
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
        // A paste can arrive before the details element's queued toggle event.
        expanded = group.open
        query = search.value
        matching = lookup()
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
      if (target.closest('#reviewReuse')) {
        find('#revisionRebuild').checked = rebuild = false
        update()
        return
      }
      if (target.id === 'revisionRebuild') rebuild = target.checked
      else if (target.id === 'revisionSingle') single = target.checked
      else if (target.dataset.source) {
        if (target.value) choices.set(target.dataset.source, target.value)
        else choices.delete(target.dataset.source)
      } else if (target.type === 'checkbox') {
        if (target.checked) keep.add(target.value)
        else keep.delete(target.value)
      } else return
      update()
    }
    initial = signature(update())
    return update
  }
  const state = {
    done: t('已核验', 'Verified'),
    prove: t('待证明', 'To prove'),
    compose: t('待合成', 'To compose'),
    blocked: t('受阻', 'Blocked'),
    waiting: t('等待依赖', 'Waiting on dependencies'),
    split: t('待拆分', 'To split'),
    declared: t('已登记声明', 'Declared'),
    draft: t('已有草稿', 'Draft'),
    failed_draft: t('核验未通过', 'Verification failed'),
    conditional: t('条件通过', 'Conditional'),
    refuted: t('已证伪', 'Refuted'),
  }
  const history = new Map()
  let locate
  const past = async (version, row) => {
    const data = await request('view', { version })
    // Keep the actual form, including selection, disclosures and explicit choices.
    const editorNodes = [...dialog.children]
    const change = dialog.onchange
    const editorArea = find('.spaceBody')
    const top = editorArea.scrollTop
    const filters = data.nodes.length > 12
    const saved = history.get(version) || { query: '', state: '', scroll: 0 }
    history.set(version, saved)
    const delivery = data.delivery
    const title = delivery?.accepted
      ? t('已通过验收', 'Accepted')
      : delivery?.all_proved
        ? t('目标已核验', 'Goals verified')
        : delivery?.state === 'paused'
          ? t('存档时已暂停', 'Paused when saved')
          : t('未通过整体验收', 'Not accepted')
    const labels = new Map(data.items.map((i) => [i.goal, i.short_name || i.goal]))
    const declarations = new Map()
    for (const { decl } of data.nodes) {
      if (decl) declarations.set(fold(decl), (declarations.get(fold(decl)) || 0) + 1)
    }
    const nodeLabel = (n) => {
      const label = labels.get(n.goal) || n.goal
      return n.proof && declarations.get(fold(n.decl)) > 1 ? label + ' · ' + n.proof.split('#')[0] : label
    }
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
        <h3>${t('历史节点', 'Past nodes')} <span data-count>${data.nodes.length}</span></h3>
        ${
          filters
            ? `<div class="revFilter">
          <input type="search" aria-label="${t('搜索历史节点', 'Search past nodes')}" placeholder="${t('搜索命题、声明…', 'Search claims or declarations…')}" value="${esc(saved.query)}">
          <select aria-label="${t('节点状态', 'Node status')}"><option value="">${t('全部状态', 'All states')}</option>
          ${[...new Set(data.nodes.map((n) => n.state))]
            .filter(Boolean)
            .map(
              (s) =>
                `<option value="${esc(s)}" ${saved.state === s ? 'selected' : ''}>${esc(state[s] || s)}</option>`,
            )
            .join('')}</select></div>
          <p class="revEmpty" hidden>${t('没有匹配的节点', 'No matching nodes')}</p>`
            : ''
        }` +
        data.nodes
          .map(
            (n) => `<details data-past="${esc(n.goal)}"><summary><b>${esc(nodeLabel(n))}</b>
        <small>${esc(state[n.state] || t('历史记录', 'History'))}</small>${ic('down', 16)}</summary>
        <p class="revText">${mathText(n.statement, esc)}</p>
        ${n.blocked ? `<p>${esc(n.blocked)}</p>` : ''}${n.header || n.decl ? `<pre>${esc(n.header || n.decl)}</pre>` : ''}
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
    dialog.onchange = null
    const area = find('.spaceBody')
    const entries = [...area.querySelectorAll('[data-past]')]
    const input = find('.revFilter input'),
      status = find('.revFilter select')
    if (filters) {
      // This is a navigation aid only. Never infer reuse from a display ID.
      const numbered = new Map()
      for (const [key, goal] of Object.entries(run.goals || {})) {
        if (goal.refutes || !entities) continue
        const id = entities.claim(key).id.toLowerCase()
        numbered.set(id, numbered.has(id) ? null : goal.proof)
      }
      const filter = () => {
        saved.query = input.value
        saved.state = status.value
        const tokens = words(input.value)
        const id = tokens.length === 1 && /^[tlcmgd]\d{2,}$/.test(tokens[0]) && tokens[0]
        const proof = id && numbered.get(id)
        const mapped = proof && data.nodes.filter((n) => n.proof === proof).length === 1
        const exact = tokens.length === 1 && tokens[0].includes('.') && declarations.has(tokens[0])
        let count = 0
        data.nodes.forEach((n, i) => {
          entries[i].hidden = !!(
            (saved.state && n.state !== saved.state) ||
            (id
              ? !mapped || n.proof !== proof
              : exact
                ? fold(n.decl) !== tokens[0]
                : tokens.length &&
                  !matches(
                    tokens,
                    n.goal,
                    labels.get(n.goal),
                    n.decl,
                    n.header,
                    n.statement,
                    n.proof,
                    n.blocked,
                  ))
          )
          if (!entries[i].hidden) count++
        })
        find('[data-count]').textContent = count === entries.length ? count : count + ' / ' + entries.length
        const empty = find('.revEmpty')
        empty.hidden = count > 0
        if (!count)
          empty.textContent =
            id && !mapped
              ? t(
                  `当前编号无法唯一定位 v${version} 的节点，请搜索声明名或原文`,
                  `No unique match in v${version}. Search the declaration name or original text.`,
                )
              : t('没有匹配的节点', 'No matching nodes')
      }
      input.oninput = status.onchange = filter
      filter()
    }
    const opened = () => new Set(entries.filter((el) => el.open).map((el) => el.dataset.past))
    const expand = (open) => {
      for (const el of entries) el.open = open.has(el.dataset.past)
    }
    if (saved.open) expand(saved.open)
    // Keep dependency navigation local to this snapshot. The header close action
    // still exits the snapshot (and returns to any unsubmitted edits).
    const trail = []
    const exit = find('.spaceFoot button')
    const previous = document.createElement('button')
    previous.className = 'subtle'
    previous.innerHTML = ic('prev', 15) + t('返回上级', 'Back to parent')
    const applyFilters = (query, state) => {
      if (!filters || (input.value === query && status.value === state)) return
      input.value = query
      status.value = state
      status.dispatchEvent(new Event('change', { bubbles: true }))
    }
    previous.onclick = () => {
      const point = trail.pop()
      applyFilters(point.query, point.state)
      expand(point.open)
      if (!trail.length) previous.replaceWith(exit)
      area.scrollTop = point.top
      point.trigger.focus({ preventScroll: true })
    }
    locate = (goal, trigger) => {
      const entry = entries.find((el) => el.dataset.past === goal)
      if (!entry) return error(new Error(t('该版本没有此命题', 'This claim was not in that version')))
      if (trigger) {
        if (!trail.length) exit.replaceWith(previous)
        trail.push({ trigger, top: area.scrollTop, query: saved.query, state: saved.state, open: opened() })
      }
      if (entry.hidden) applyFilters('', '')
      entry.open = true
      entry.querySelector('summary').focus({ preventScroll: true })
      entry.scrollIntoView({ block: 'start' })
    }
    if (source) locate(source.goal)
    else {
      restore = () => {
        saved.scroll = area.scrollTop
        saved.open = opened()
        locate = null
        dialog.replaceChildren(...editorNodes)
        dialog.onchange = change
        editorArea.inert = false
        editorArea.scrollTop = top
        row.focus({ preventScroll: true })
      }
      find('[data-rv="back"]').focus({ preventScroll: true })
      area.scrollTop = saved.scroll
    }
  }
  let update
  const dismiss = () => {
    if (restore) {
      restore()
      restore = null
      return
    }
    if (!update || signature(update()) === initial) return close()
    const area = find('.spaceBody')
    const foot = find('.spaceFoot')
    const focus = document.activeElement
    const prompt = document.createElement('div')
    prompt.className = 'spaceFoot'
    prompt.setAttribute('role', 'group')
    prompt.setAttribute('aria-labelledby', 'revisionDiscard')
    prompt.innerHTML = `<small id="revisionDiscard">${t('放弃未保存的修改？', 'Discard unsaved changes?')}</small>${button('continue', t('继续编辑', 'Keep editing'))}${button('discard', t('放弃修改', 'Discard'))}`
    foot.replaceWith(prompt)
    area.inert = true
    find('[data-rv="continue"]').focus({ preventScroll: true })
    restore = () => {
      prompt.replaceWith(foot)
      area.inert = false
      focus.focus({ preventScroll: true })
    }
  }
  dialog.onkeydown = (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return
    e.preventDefault()
    e.stopPropagation()
    if (busy || e.repeat) return
    if (e.target.type === 'search' && e.target.value) {
      e.target.value = ''
      e.target.dispatchEvent(new Event('input'))
    } else dismiss()
  }
  dialog.oncancel = (e) => {
    e.preventDefault()
    if (!busy) dismiss()
  }
  dialog.onclick = async (e) => {
    const b = e.target.closest('button[data-rv]')
    if (!b || busy) return
    const key = b.dataset.rv
    if (key === 'close' || key === 'back' || key === 'continue') return dismiss()
    if (key === 'discard') return close()
    if (key === 'locate') return locate(b.value, b)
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
          keep: fields.review_reuse ? [] : [...keep],
          ...fields,
        })
        close()
        toast(
          t('已保存委托 v', 'Saved task v') +
            r.version +
            (fields.review_reuse
              ? t('，请重验已有成果', '. Recheck the existing proofs.')
              : t('，继续运行后开始处理', '. Resume the run to apply changes.')),
        )
        await poll()
      } else await past(Number(key), b)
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
    const archived = (info.candidates || []).filter(
      (i) => i.version && i.version < info.version && i.display_id,
    )
    for (const version of new Set(archived.map((i) => i.version))) {
      const entries = archived.filter((i) => i.version === version)
      const labels = catalog({ goals: Object.fromEntries(entries.map((i) => [i.goal, i])) })
      for (const i of entries) previousLabels.set(i, labels.claim(i.goal))
    }
    if (suggestion && ((run.revision ?? 1) !== info.version || run.state !== info.state))
      throw new Error(t('项目已更新，请重新核对建议', 'Project changed. Review the suggestion again.'))
    if (info.can_edit && proposal?.keep) {
      const verified = new Set(
        [...info.items, ...(info.candidates || [])].filter((i) => i.verified).map((i) => i.goal),
      )
      if (
        proposal.keep.some((k) => !info.items.some((i) => i.goal === k)) ||
        Object.keys(proposal.reuse).some((k) => !verified.has(k))
      )
        throw new Error(t('原目标或证明已变化，请重新生成建议', 'Proofs changed. Request a new suggestion.'))
      for (const key of proposal.keep) keep.add(key)
      for (const [key, mode] of Object.entries(proposal.reuse)) choices.set(key, mode)
      single = proposal.single
      expanded = true
    }
    draft = (info.can_edit && suggestion) || info.problem
    update = editor()
  } catch (e) {
    body(t('委托版本', 'Task versions'), '')
    error(e)
  }
}
