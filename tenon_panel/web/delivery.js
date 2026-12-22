// Delivery reads are bound to the live project's snapshot, never a replay frame.
import { t } from './i18n.js'

export function installDelivery({ ic, esc, post, poll, view, toast }) {
  const dialog = document.createElement('dialog')
  dialog.id = 'deliveryDialog'
  dialog.setAttribute('aria-labelledby', 'deliveryTitle')
  document.body.append(dialog)
  const auditTitle = t('公理审计', 'Axiom audit')
  const retryTitle = t('重新生成说明', 'Retry note')
  const busy = new Set()
  let request = 0
  const audit = (run) =>
    run.delivery ? `<button data-delivery="axioms">${ic('layers', 16)}${auditTitle}</button>` : ''

  function pending(run) {
    return (
      busy.has(run.id) ||
      run.agents?.some((a) => a.name === 'owner' && a.status === 'busy' && a.task === 'delivery')
    )
  }
  function retry(run, f, compact = false) {
    if (
      f.note ||
      !run.delivery?.fingerprint ||
      !run.scope ||
      run.owner !== 'llm' ||
      !['completed', 'blocked'].includes(run.state)
    )
      return ''
    if (compact)
      return pending(run) ? '' : `<button data-delivery="note">${ic('file', 16)}${retryTitle}</button>`
    return `<div class="dtRetry" role="status">${
      pending(run)
        ? '<i class="spinner"></i>' + t('正在生成交付说明…', 'Writing the delivery note…')
        : ic('file', 15) +
          t('交付说明未生成', 'Delivery note unavailable') +
          `<button data-delivery="note">${retryTitle}</button>`
    }
    </div>`
  }

  function summary(run, f, names) {
    if (!run.delivery) return ''
    const counts = run.delivery.counts
    const confirmed = (counts.proved || 0) + (counts.refuted || 0)
    const note = f.note
      ? t('已生成', 'Ready')
      : pending(run)
        ? t('生成中…', 'Writing…')
        : run.owner === 'llm' && run.scope
          ? t('未生成', 'Unavailable')
          : t('无', 'None')
    return `<dl class="dtSummary">
      <dt>${t('运行状态', 'Run')}</dt><dd>${esc(names[run.state] || run.state)}</dd>
      <dt>${t('Lean 核验', 'Lean verification')}</dt><dd>${f.final ? t('通过', 'Passed') : confirmed + ' / ' + run.delivery.items.length}</dd>
      <dt>${t('交付说明', 'Delivery note')}</dt><dd>${note}</dd>
    </dl><div class="dtLinks">${audit(run)}${retry(run, f, true)}</div>`
  }

  function shell(title, content) {
    dialog.innerHTML = `<div class="dtHead"><h2 id="deliveryTitle">${title}</h2>
      <button class="icon" data-dt="dismiss" aria-label="${t('关闭', 'Close')}">${ic('close')}</button>
      </div>${content}`
    if (!dialog.open) dialog.showModal()
    dialog.querySelector('[data-dt=dismiss]').focus({ preventScroll: true })
  }

  const chips = (label, names, warning = false) =>
    names.length
      ? `<div class="dtSet${warning ? ' dtWarning' : ''}"><span>${label}</span>
    ${names.map((s) => '<code>' + esc(s) + '</code>').join('')}</div>`
      : ''
  function entry(row) {
    if (!row.checked)
      return `<li><strong>${esc(row.goal)}</strong><div class="dtWarning">${t('没有对应的核验记录', 'No matching Lean record')}</div></li>`
    const kind =
      row.status === 'refuted'
        ? t('反证', 'Refutation')
        : row.verified
          ? t('已核验', 'Verified')
          : t('未通过', 'Not verified')
    return `<li><div class="dtEntry"><strong>${esc(row.decl)}</strong><span>${kind}</span></div>
      ${row.standard.length || row.paths.length ? '' : t('无公理依赖', 'No axiom dependencies')}
      ${chips(t('基础公理', 'Standard'), row.standard)}
      ${chips(t('自定义公理', 'Custom'), row.custom, true)}
      ${chips(t('未完成证明', 'Placeholder'), row.sorry ? ['sorryAx'] : [], true)}
      ${row.paths.map((path) => '<div class="dtPath">' + path.map(esc).join(' → ') + '</div>').join('')}
    </li>`
  }

  function showAudit(report) {
    const { checked, total, flagged, items } = report
    const complete = checked === total
    const heading = flagged
      ? t(`${flagged} 项含额外公理或占位证明`, `${flagged} with custom axioms or placeholders`)
      : !checked
        ? t('尚无可核查记录', 'No matching records')
        : t('已检查项未发现额外公理或占位证明', 'No custom axioms or placeholders in checked items')
    shell(
      auditTitle,
      `<div class="dtOutcome${flagged || !complete ? ' dtWarning' : ''}">
      ${ic(flagged || !complete ? 'alert' : 'tick', 18)}<strong>${heading}</strong><span>${checked} / ${total}</span></div>
      <div class="dtSource">${t('根据本次 Lean 核验的传递公理依赖。', 'Transitive dependencies from this Lean verification.')}
      ${flagged ? t('路径末步包含间接依赖。', 'The last step may include indirect dependencies.') : ''}</div>
      <ul tabindex="0">${items.map(entry).join('')}</ul>
      <div class="dtFoot"><button class="secondary" data-dt="export">${ic('download', 16)}${t('导出 JSON 报告', 'Export JSON')}</button></div>`,
    )
    dialog.querySelector('[data-dt=export]').onclick = () => {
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
      if (report.fingerprint !== run.delivery.fingerprint)
        throw new Error(t('项目已更新，请重试。', 'Project changed. Try again.'))
      showAudit(report)
    } catch (e) {
      if (rev === request && dialog.open)
        shell(auditTitle, `<div class="dtWarning" role="alert">${esc(e.message)}</div>`)
    }
  }

  function confirmNote(run) {
    if (busy.has(run.id) || view().requireSetup()) return
    const id = run.id,
      fingerprint = run.delivery.fingerprint
    ++request
    shell(
      retryTitle,
      `<p>${t('使用项目的 Owner 模型和预算生成交付说明。已核验的证明保持不变。', 'Use the project’s Owner model and budget to write a delivery note. Verified proofs stay unchanged.')}</p>
      <div class="dtFoot">
        <button class="secondary" data-dt="dismiss">${t('取消', 'Cancel')}</button>
        <button class="primary" data-dt="submit">${t('生成说明', 'Generate note')}</button></div>`,
    )
    dialog.querySelector('[data-dt=submit]').onclick = async () => {
      dialog.close()
      if (view().run?.id !== id || busy.has(id)) return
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
