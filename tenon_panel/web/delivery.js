// Delivery reads are bound to the live project's snapshot, never a replay frame.
import { currentOutcome, verdictIcon, budgetStop, localDay, time } from './model.js'
import { t, metaLine } from './i18n.js'
import { deliveryFields } from './flow.js'
import { presetOrigin } from './library.js'

export function auditCapability(report) {
  const capabilities = report.path_capabilities
  if (!capabilities) return ''
  if (!capabilities.live)
    return t(
      '可核对已存的引用路径。当前环境无法实时提取路径。',
      'Saved paths can be checked. Live tracing is unavailable.',
    )
  return t(
    '点击公理查看路径。优先核对已存记录，需要时隔离提取。',
    'Select an axiom to check its saved path or trace it in isolation.',
  )
}

export function installDelivery({ ic, esc, post, poll, view, toast }) {
  const dialog = document.createElement('dialog')
  dialog.id = 'deliveryDialog'
  dialog.setAttribute('aria-labelledby', 'deliveryTitle')
  document.body.append(dialog)
  const auditTitle = t('公理审计', 'Axiom audit')
  const noteTitle = (f) => (f.note ? t('重新生成说明', 'Regenerate note') : t('生成说明', 'Generate note'))
  const noteCost = t('调用 Reporter，计入项目预算', 'Uses Reporter and counts toward the project budget')
  const busy = new Set()
  let request = 0
  let tracking,
    active,
    opened,
    watcher,
    timer,
    ticket = 0
  const auditButton = (step) =>
    step ? `<i class="spinner"></i>${auditTitle} ${esc(phaseName(step))}` : ic('layers', 16) + auditTitle
  function audit(run) {
    if (!run.delivery) return ''
    if (
      run.manageable &&
      run.delivery.fingerprint &&
      (tracking?.project !== run.id || tracking.fingerprint !== run.delivery.fingerprint)
    ) {
      tracking = { project: run.id, fingerprint: run.delivery.fingerprint }
      active = null
      schedule()
    }
    return `<button data-delivery="axioms">${auditButton(tracking && current(tracking) ? active : null)}</button>`
  }

  function pending(run) {
    return (
      busy.has(run.id) ||
      run.agents?.some((a) => a.name === 'owner' && a.status === 'busy' && a.task === 'delivery')
    )
  }
  function retry(run, f, compact = false) {
    const gaps = run.delivery?.missing_explanations?.length
    if (
      (f.note && !gaps) ||
      budgetStop(run.state, run.detail) ||
      !run.delivery?.fingerprint ||
      !run.scope ||
      run.owner !== 'llm' ||
      !['completed', 'blocked'].includes(run.state)
    )
      return ''
    const limited = run.budget?.hit?.length
    const recheck = run.events?.findLast((e) => e.kind === 'start')?.data?.recheck
    const hint = (recheck ? t('本地重验仅核验 Lean。', 'Local recheck only verifies Lean. ') : '') + noteCost
    const button = `<button data-delivery="note" title="${esc(hint)}" ${limited ? 'disabled' : ''}>${compact ? ic('file', 16) : ''}${noteTitle(f)}</button>`
    const action = limited
      ? button + `<span>${t('需调用 Reporter，已触及预算限制', 'Reporter requires more budget')}</span>`
      : button
    if (compact) return pending(run) ? '' : action
    return `<div class="dtRetry" role="status">${
      pending(run)
        ? '<i class="spinner"></i>' + t('正在生成交付说明…', 'Writing the delivery note…')
        : ic('file', 15) +
          (gaps && f.note
            ? t('交付说明未明确提及 ', 'Missing from note ') +
              esc(run.delivery.missing_explanations.join('、'))
            : recheck
              ? t('本地重验仅核验 Lean', 'Local recheck only verifies Lean')
              : t('交付说明未生成', 'Delivery note unavailable')) +
          action
    }
    </div>`
  }

  function summary(run, f, names) {
    if (!run.delivery) return ''
    const note =
      f.note && run.delivery.missing_explanations?.length
        ? t('待补充', 'Incomplete')
        : run.delivery.example_summary
          ? t('示例说明', 'Example summary')
          : f.note
            ? t('已生成', 'Ready')
            : pending(run)
              ? t('生成中…', 'Writing…')
              : run.owner === 'llm' && run.scope
                ? t('未生成', 'Unavailable')
                : t('无', 'None')
    const state =
      currentOutcome(f)?.title ||
      (f.refutationReview
        ? t('证伪交付待复核', 'Refutation delivery needs review')
        : budgetStop(run.state, run.detail)
          ? t('预算暂停', 'Budget pause')
          : names[run.state] || run.state)
    return `<dl class="dtSummary">
      <dt>${t('运行状态', 'Run')}</dt><dd>${esc(state)}</dd>
      ${f.receipt ? `<dt>${t('交付记录', 'Delivery record')}</dt><dd>${f.receipt.accepted ? t('已验收', 'Accepted') : metaLine(deliveryFields({ data: f.receipt }))}</dd>` : ''}
      <dt>${t('交付说明', 'Delivery note')}</dt><dd>${note}</dd>
    </dl><div class="dtLinks">${audit(run)}${retry(run, f, true)}</div>`
  }

  function shell(title, content) {
    dialog.classList.toggle('dtAudit', title === auditTitle)
    dialog.classList.toggle('dtCompact', view().run?.delivery?.items?.length === 1)
    dialog.innerHTML = `<div class="dtHead"><h2 id="deliveryTitle">${title}</h2>
      <button class="icon" data-dt="dismiss" aria-label="${t('关闭', 'Close')}">${ic('close')}</button>
      </div>${content}`
    if (!dialog.open) dialog.showModal()
    dialog.querySelector('[data-dt=dismiss]').focus({ preventScroll: true })
  }

  const traceTitle = t('最短引用路径', 'Shortest dependency path')
  const changed = t('项目已更新，请重新打开公理审计。', 'Project changed. Reopen the audit.')
  function current(report) {
    const { run, through } = view()
    return (
      through == null &&
      run?.id === report.project &&
      (run.delivery?.fingerprint ?? null) === report.fingerprint
    )
  }
  function auditError(message) {
    shell(auditTitle, `<div class="dtWarning" role="alert">${esc(message)}</div>`)
  }
  function phaseName(step) {
    if (step.phase === 'probe') return t('提取公理路径', 'Tracing axioms')
    if (step.phase === 'compile') return `${t('编译', 'Compiling')} ${step.index}/${step.total}`
    return t('检查环境', 'Checking environment')
  }
  // Only observe a running check. Opening a report or returning to this page
  // never sends an axiom request, and closing it never cancels shared work.
  function schedule(delay = 0) {
    clearTimeout(timer)
    const token = ++ticket
    timer = setTimeout(async () => {
      if (!tracking || document.hidden || !current(tracking) || !view().run?.manageable) return
      const watch = watcher?.rev === request && dialog.open && current(watcher.report) ? watcher : null
      try {
        const { progress: step } = await post('/api/projects/delivery', {
          id: tracking.project,
          action: 'axiom-status',
          fingerprint: tracking.fingerprint,
          ...(watch && !active ? { goal: watch.goal } : {}),
        })
        if (ticket !== token || !current(tracking)) return
        const manual = step?.manual && step.check ? step : null
        if ((active || manual) && (!active || !manual || phaseName(active) !== phaseName(manual))) {
          for (const button of document.querySelectorAll('[data-delivery=axioms]'))
            button.innerHTML = auditButton(manual)
        }
        active = manual
        if (dialog.open && opened && current(opened)) {
          const row =
            manual &&
            dialog.querySelector(
              `li[data-row="${opened.items.findIndex((item) => item.goal === manual.goal)}"]`,
            )
          const live = watch?.target.querySelector('.dtLoading')
          if (live && step && (!manual || manual.goal === watch.goal)) renderStep(live, step)
          const status = dialog.querySelector('.dtChecking')
          if (status && status.dataset.check !== manual?.check) {
            status.closest('li').querySelector('[aria-busy]')?.removeAttribute('aria-busy')
            status.remove()
          }
          if (row) renderCheck(row, manual, live && watch.goal === manual.goal)
        }
      } catch {
        // A missed status update must never restart or cancel a check.
      }
      if (ticket === token && (watch || active)) schedule(1000)
    }, delay)
  }
  function renderStep(loading, step) {
    const label = phaseName(step)
    if (loading.dataset.phase !== label) {
      const module = step.module || ''
      const resumed = step.resumed ? t(`已复用 ${step.resumed} 项`, `Reused ${step.resumed}`) : ''
      loading.dataset.phase = label
      loading.innerHTML = `<i class="spinner"></i><span>${esc(label)}</span>
        <span class="dtModule" title="${esc([module, resumed].filter(Boolean).join('\n'))}">${esc(module || resumed)}</span>
        <span class="dtTime" aria-live="off"></span>`
    }
    loading.querySelector('.dtTime').textContent = `${step.seconds} ${t('秒', 's')}`
  }
  function renderCheck(row, step, expanded) {
    let status = row.querySelector('.dtChecking')
    const first = !status
    if (!status) {
      status = document.createElement('div')
      status.className = 'dtChecking'
      status.dataset.check = step.check
      status.innerHTML = `<div class="dtLinks"><span>${t('同一目标共用，关闭后继续', 'Shared by this goal, continues after closing')}</span><button type="button" data-dt="cancel"></button></div>`
      row.append(status)
      const report = opened
      status.querySelector('button').onclick = async (event) => {
        if (!current(report)) return auditError(changed)
        const button = event.currentTarget
        button.disabled = true
        button.textContent = t('正在取消…', 'Cancelling…')
        try {
          await post('/api/projects/delivery', {
            id: report.project,
            action: 'axiom-cancel',
            fingerprint: report.fingerprint,
            goal: step.goal,
            check: step.check,
          })
        } catch (e) {
          button.disabled = false
          if (current(report)) toast(e.message)
        }
        schedule()
      }
      for (const chip of row.querySelectorAll('[data-axiom]'))
        if (chip.dataset.axiom === step.axiom) chip.setAttribute('aria-busy', 'true')
    }
    let loading = status.querySelector('.dtLoading')
    if (expanded) loading?.remove()
    else {
      if (!loading) {
        loading = document.createElement('div')
        loading.className = 'dtLoading'
        status.prepend(loading)
      }
      renderStep(loading, step)
    }
    const button = status.querySelector('button')
    button.disabled ||= step.cancelling
    button.textContent = button.disabled ? t('正在取消…', 'Cancelling…') : t('取消复核', 'Cancel recheck')
    if (first) status.scrollIntoView({ block: 'nearest' })
  }
  window.addEventListener('focus', () => {
    if (tracking && (dialog.open || document.querySelector('[data-delivery=axioms]'))) schedule()
  })
  dialog.addEventListener('close', () => {
    if (!dialog.open) {
      opened = watcher = null
      if (tracking) schedule()
    }
  })
  function cacheMessage({ cache_reason, cache_mismatch, module_count, last_seconds }) {
    const reason = {
      proof: t('证明或核验记录已变化', 'Proof or verification record changed'),
      environment: t('Lean 或依赖已变化', 'Lean or dependencies changed'),
      probe: t('路径提取方式已更新', 'Path extraction updated'),
      compiled: t('编译缓存已变化', 'Compiled modules changed'),
      damaged: t('本地路径记录无法读取', 'Local path record unreadable'),
    }[cache_reason]
    const status =
      reason ||
      (cache_mismatch
        ? t('缓存与核验记录不匹配', 'Cache mismatch')
        : t('缺少编译缓存', 'Missing build cache'))
    return [
      status,
      module_count && t(`需编译 ${module_count} 个模块`, `Compile ${module_count} modules`),
      last_seconds >= 60 &&
        t(`上次约 ${Math.round(last_seconds / 60)} 分钟`, `Previously ~${Math.round(last_seconds / 60)} min`),
    ].filter(Boolean)
  }
  function unavailable(target, result, retry) {
    const local = ['cache', 'compile', 'cancelled'].includes(result.unavailable)
    if (local || ['busy', 'prepare', 'probe', 'network'].includes(result.unavailable)) {
      let message =
        result.unavailable === 'cache'
          ? cacheMessage(result)
          : result.unavailable === 'busy'
            ? [t('其他项目或模块正在复核', 'Another check is in progress.')]
            : [result.message]
      const step = result.progress
      if (step && ['prepare', 'compile', 'probe'].includes(result.unavailable)) {
        message = [phaseName(step), step.module, `${step.seconds} ${t('秒', 's')}`, ...message]
      }
      const action = result.unavailable === 'cache' ? t('本地复核', 'Recheck locally') : t('重试', 'Retry')
      target.innerHTML = `<div class="dtLinks" role="status">${metaLine(message)}<button type="button">${action}</button></div>`
      target.querySelector('button').onclick = () => retry(local || !!step?.manual)
      return
    }
    const { pilot, onboarding } = view()
    const lean = result.unavailable === 'toolchain' || result.unavailable === 'version'
    const install = lean || result.unavailable === 'mathlib'
    const reason = lean
      ? t(`需要 Lean ${result.version}`, `Lean ${result.version} required`)
      : result.unavailable === 'mathlib'
        ? t(result.message || '需要匹配的 Mathlib 预设', 'Matching Mathlib preset required')
        : result.unavailable === 'sandbox'
          ? t(
              '当前环境无法隔离提取路径，已保存的公理清单仍可查看和导出。',
              'Live isolation is unavailable. The saved axiom list can still be viewed and exported.',
            )
          : result.unavailable === 'unpinned'
            ? t('工程未锁定 Lean 正式版本', 'The project needs a pinned Lean release')
            : result.message
    target.innerHTML = `<div class="dtLinks" role="status">
      ${metaLine([t('引用路径暂不可用', 'Path unavailable'), reason])}
      ${install && onboarding && pilot ? `<button type="button">${t('检查环境', 'Check environment')}</button>` : ''}
    </div>`
    target.querySelector('button')?.addEventListener('click', () => {
      dialog.close()
      pilot.preferences('environment').catch((err) => toast(err.message))
    })
  }
  const origins = {
    project: t('项目', 'Project'),
    lean: 'Lean',
    mathlib: 'Mathlib',
    dependency: t('外部库', 'Package'),
  }
  const edges = {
    type: t('声明', 'Type'),
    proof: t('证明', 'Proof'),
    body: t('定义', 'Body'),
    constructor: t('构造子', 'Constructor'),
  }
  function traceHTML({ path, traced_at, reused }) {
    const source = reused ? t('本地记录', 'Local record') : t('本次提取', 'Extracted now')
    const stamp = traced_at && localDay(traced_at)
    const detail = stamp
      ? `<span class="dtTime">${source} ${stamp} ${time(traced_at).slice(0, 5)}</span>`
      : ''
    return `<div class="dtLinks"><strong>${traceTitle}</strong>${detail}</div>${path
      .map(
        (step) => `<div class="dtStep${step.preset ? ' hasPreset' : ''}">
      <small>${edges[step.via] || t('目标', 'Goal')}</small><code title="${esc(step.module)}">${esc(step.decl)}</code>
      <small>${esc(presetOrigin(step.preset) || origins[step.source])}</small></div>`,
      )
      .join('')}`
  }

  function entry(row, index) {
    const chip = (
      name,
    ) => `<button type="button" data-axiom="${esc(name)}" aria-controls="dtTrace${index}" aria-expanded="false" title="${traceTitle}">
      <code>${esc(name)}</code>${ic('down', 13)}</button>`
    const chips = (label, names, warning = false) =>
      names.length
        ? `<div class="dtSet${warning ? ' dtWarning' : ''}"><span>${label}</span>${names.map(chip).join('')}</div>`
        : ''
    if (!row.checked)
      return `<li><strong>${esc(row.goal)}</strong><div class="dtWarning">${t('没有对应的核验记录', 'No matching Lean record')}</div></li>`
    const refuted = row.status === 'refuted' && row.verified
    const kind = refuted
      ? t('否定命题已核验', 'Negation verified')
      : row.verified
        ? t('已核验', 'Verified')
        : t('未通过', 'Not verified')
    const tone = row.verified ? 'dtVerified' : 'dtPending'
    const mark = ic(row.verified ? verdictIcon.proved : 'alert', 15)
    return `<li data-row="${index}"><div class="dtEntry"><strong>${esc(row.decl)}</strong><span class="${tone}">${mark}${kind}</span></div>
      ${row.standard.length || row.paths.length ? '' : t('无公理依赖', 'No axiom dependencies')}
      ${chips(t('基础公理', 'Standard'), row.standard)}
      ${chips(t('自定义公理', 'Custom'), row.custom, true)}
      ${chips(t('未完成证明', 'Placeholder'), row.sorry ? ['sorryAx'] : [], true)}
      ${row.paths.map((path) => '<div class="dtPath">' + path.map(esc).join(' → ') + '</div>').join('')}
      <div id="dtTrace${index}" class="dtTrace" aria-live="polite" hidden></div>
    </li>`
  }

  function showAudit(report) {
    const { checked, total, flagged, items } = report
    const complete = checked > 0 && checked === total && items.every((item) => item.verified)
    const heading = flagged
      ? t(`${flagged} 项含额外公理或占位证明`, `${flagged} with custom axioms or placeholders`)
      : !checked
        ? t('尚无可核查记录', 'No matching records')
        : complete
          ? t('未发现额外公理或占位证明', 'No custom axioms or placeholders')
          : t('部分目标未通过核验', 'Some goals are unverified')
    shell(
      auditTitle,
      `<div class="dtOutcome${flagged || !complete ? ' dtWarning' : ''}">
      ${ic(flagged || !complete ? 'alert' : 'tick', 18)}<strong>${heading}</strong><span>${checked} / ${total}</span></div>
      <div class="dtSource">${t('依据已保存的 Lean 核验记录。', 'Based on saved Lean verification records.')}
      ${flagged ? t('路径末步包含间接依赖。', 'The last step may include indirect dependencies.') : ''}
      ${auditCapability(report)}</div>
      <ul tabindex="0">${items.map(entry).join('')}</ul>
      <div class="dtFoot"><button class="secondary" data-dt="export">${ic('download', 16)}${t('导出 JSON 报告', 'Export JSON')}</button></div>`,
    )
    opened = report
    if (report.path_progress) schedule()
    const list = dialog.querySelector('ul')
    list.onclick = (event) => {
      const chip = event.target.closest('button[data-axiom]')
      if (chip) inspect(chip)
    }
    async function inspect(chip, rebuild = null) {
      const index = chip.closest('li').dataset.row
      const item = items[index],
        axiom = chip.dataset.axiom
      const target = chip.closest('li').querySelector('.dtTrace')
      const active = chip.getAttribute('aria-expanded') === 'true'
      const rev = ++request
      const previous = list.querySelector('[aria-expanded=true]')
      if (previous) {
        previous.setAttribute('aria-expanded', 'false')
        previous.closest('li').querySelector('.dtTrace').hidden = true
      }
      if (active && rebuild === null) return schedule()
      if (rebuild !== null) chip.focus({ preventScroll: true })
      chip.setAttribute('aria-expanded', 'true')
      target.hidden = false
      target.innerHTML = `<div class="dtLoading" role="status"><i class="spinner"></i>${rebuild ? t('正在本地复核…', 'Rechecking locally…') : t('读取 Lean 引用…', 'Reading Lean dependencies…')}</div>`
      const reveal = () => {
        const box = list.getBoundingClientRect()
        const top = chip.getBoundingClientRect().top - box.top - 12
        const bottom = target.getBoundingClientRect().bottom - box.bottom + 12
        if (top < 0) list.scrollTop += top
        else if (bottom > 0) list.scrollTop += Math.min(top, bottom)
      }
      reveal()
      if (report.path_progress && report.fingerprint) {
        watcher = { report, target, goal: item.goal, rev }
        schedule(500)
      }
      try {
        const result = await post('/api/projects/delivery', {
          id: report.project,
          action: 'axioms',
          goal: item.goal,
          axiom,
          ...(rebuild ? { rebuild: true } : {}),
          fingerprint: report.fingerprint,
        })
        if (rev !== request || !dialog.open) return
        if (
          result.fingerprint !== report.fingerprint ||
          result.revision !== item.revision ||
          result.goal !== item.goal ||
          result.axiom !== axiom ||
          result.project !== report.project ||
          !current(report)
        )
          return auditError(changed)
        if (result.unavailable) {
          item.traces = (item.traces || []).filter((p) => p.axiom !== axiom)
          item.path_status = [
            ...(item.path_status || []).filter((p) => p.axiom !== axiom),
            { axiom, unavailable: result.unavailable },
          ]
          unavailable(target, result, (local) => inspect(chip, local || !!rebuild))
        } else {
          if (item.path_status) item.path_status = item.path_status.filter((p) => p.axiom !== axiom)
          item.traces = [...(item.traces || []).filter((p) => p.axiom !== axiom), result]
          target.innerHTML = traceHTML(result)
        }
      } catch (e) {
        if (rev !== request || !dialog.open) return
        if (!current(report)) return auditError(changed)
        if (!e.unconfirmed && !e.message.includes('缺少编译缓存')) return auditError(e.message)
        unavailable(target, { unavailable: 'network', message: e.message }, () => inspect(chip, !!rebuild))
      } finally {
        if (watcher?.rev === rev) {
          watcher = null
          schedule()
        }
      }
      if (document.activeElement === chip) reveal()
    }
    dialog.querySelector('[data-dt=export]').onclick = () => {
      if (!current(report)) return auditError(changed)
      const link = document.createElement('a')
      link.href = URL.createObjectURL(
        new Blob([JSON.stringify(report, null, 2) + '\n'], { type: 'application/json' }),
      )
      link.download = 'Tenon-' + report.project + '-axioms.json'
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 10000)
    }
  }

  async function check(run) {
    const rev = ++request
    shell(
      auditTitle,
      `<div class="dtOutcome" role="status"><i class="spinner"></i>${t('正在核对 Lean 记录…', 'Checking Lean records…')}</div>`,
    )
    try {
      const report = await post('/api/projects/delivery', { id: run.id, action: 'axioms' })
      if (rev !== request || !dialog.open) return
      if (report.project !== run.id || !current(report)) return auditError(changed)
      showAudit(report)
    } catch (e) {
      if (rev === request && dialog.open) auditError(e.message)
    }
  }

  function confirmNote(run) {
    if (pending(run) || run.budget?.hit?.length || view().requireSetup()) return
    const retryTitle = noteTitle(view().f)
    const id = run.id,
      fingerprint = run.delivery.fingerprint
    ++request
    shell(
      retryTitle,
      `<p>${t('Reporter 将使用项目预算生成说明。已核验的证明保持不变。', 'Reporter uses the project budget to write a delivery note. Verified proofs stay unchanged.')}</p>
      <div class="dtFoot">
        <button class="secondary" data-dt="dismiss">${t('取消', 'Cancel')}</button>
        <button class="primary" data-dt="submit">${t('生成说明', 'Generate note')}</button></div>`,
    )
    dialog.querySelector('[data-dt=submit]').onclick = async () => {
      dialog.close()
      const current = view().run
      if (current?.id !== id || pending(current) || current.budget?.hit?.length) return
      busy.add(id)
      poll()
      try {
        await post('/api/projects/delivery', { action: 'note', id, fingerprint })
        toast(t('交付说明已生成', 'Delivery note ready'))
      } catch (e) {
        if (view().run?.id === id && !dialog.open)
          shell(retryTitle, `<div class="dtWarning" role="alert">${esc(e.message)}</div>`)
        else toast(e.message)
      } finally {
        busy.delete(id)
        poll()
      }
    }
  }

  document.addEventListener('click', (event) => {
    if (event.target.closest('#deliveryDialog [data-dt=dismiss]')) return dialog.close()
    const action = event.target.closest('button[data-delivery]')?.dataset.delivery
    if (!action) return
    const { run, through } = view()
    if (!run?.manageable || through != null || !run.delivery) return
    if (action === 'axioms') check(run)
    if (action === 'note') confirmNote(run)
  })
  return { audit, retry, summary }
}
