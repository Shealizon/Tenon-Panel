import { isEnglish, t } from './i18n.js?v=0.23.1-r1'

// Keys are exact strings from the published recording. An earlier plan cannot
// accidentally show a translation from a later version of the same goal.
let text = new Map()
let reviewed = new Set()

export function prepareProofLanguage(snapshot, translations) {
  if (!translations) return
  text = new Map(translations.pairs)
  reviewed = new Set(translations.reviewed)
  const { run, index } = snapshot
  for (const entry of [run, ...index]) {
    entry.title = localText(entry.title)
    entry.statement = localText(entry.statement)
  }
  for (const g of Object.values(run.goals)) {
    g.original = { statement: g.statement, short_name: g.short_name }
    g.statement = localText(g.statement)
    if (g.short_name) g.short_name = localText(g.short_name)
  }
}

export function localText(original) {
  return isEnglish() ? text.get(original) || original : original
}

export function parallelText(original) {
  return isEnglish() ? original : text.get(original)
}

export function localizeFrame(frame, run) {
  // Translate after projecting the original events. Replay state, task keys,
  // source coordinates, Lean declarations and proof dependencies are untouched.
  for (const node of frame.nodes.values()) {
    const goal = run.goals[node.key]
    node.originalStatement =
      node.statement === goal?.statement ? goal.original?.statement || node.statement : node.statement
    node.statement = localText(node.originalStatement)
  }
  return frame
}

export function prosePair(originals, render) {
  const entries = originals.filter((s) => s && text.has(s))
  if (!entries.length) return ''
  const machine = entries.some((s) => !reviewed.has(s))
  const label = machine
    ? t('查看英文机译', 'Machine translation · View original Chinese')
    : t('查看英文译文', 'View original Chinese')
  return `<details class="translation"><summary>${label}</summary><div lang="${t('en', 'zh-CN')}">${entries.map((s) => render(parallelText(s))).join('')}</div></details>`
}
