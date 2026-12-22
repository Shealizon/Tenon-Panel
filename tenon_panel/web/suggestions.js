// Pure projection of the local project list. No timer, history counter, network or model call.
const pairs = {
  waiting: [0, '看看「$」需要我决定什么', 'What needs my input in “$”?'],
  blocked: [1, '分析「$」的受阻原因', 'What is blocking “$”?'],
  failed: [1, '排查「$」失败的原因', 'Why did “$” fail?'],
  setup_failed: [1, '检查「$」的环境问题', 'Check the setup for “$”'],
  interrupted: [1, '分析「$」中断的原因', 'Why was “$” interrupted?'],
  budget: [2, '评估「$」的剩余预算', 'Check the budget for “$”'],
  running: [3, '分析「$」的运行进展', 'How is “$” progressing?'],
  completed: [3, '总结「$」的证明', 'Summarize the proof of “$”'],
  refuted: [3, '解释「$」的反例', 'Explain the counterexample in “$”'],
  paused: [4, '「$」接下来怎么证明？', 'What comes next in “$”?'],
  prepared: [5, '检查「$」的证明目标', 'Review the goals of “$”'],
  stopped: [5, '回顾「$」已完成的工作', 'Recap the work on “$”'],
}

function shortName(text) {
  const value = String(text).replace(/\s+/gu, ' ').trim()
  const length = /[\u3400-\u9fff]/u.test(value) ? 11 : 20
  const letters = Array.from(value)
  return letters.length > length ? letters.slice(0, length).join('').trimEnd() + '…' : value
}

export function suggestions(index, examples, name, t, groupOf = () => '') {
  const exclude = new Set(examples?.ids || [])
  const own = index.filter((p) => !p.archived && !exclude.has(p.id))
  const ranked = own
    .map((row) => {
      const kind =
        row.verdict === 'refuted'
          ? 'refuted'
          : row.prepared
            ? 'prepared'
            : row.budget_near_limit && ['running', 'paused'].includes(row.state)
              ? 'budget'
              : row.state
      const rule = Object.hasOwn(pairs, kind) ? pairs[kind] : null
      return { row, rule }
    })
    .filter((x) => x.rule)
    .sort(
      (a, b) =>
        a.rule[0] - b.rule[0] ||
        Number(!!b.row.favorite) - Number(!!a.row.favorite) ||
        (b.row.updated || b.row.created || '').localeCompare(a.row.updated || a.row.created || '') ||
        a.row.id.localeCompare(b.row.id),
    )
  const items = []
  const add = (label, runs = []) => {
    if (items.length < 3 && !items.some((item) => item.label === label))
      items.push({ label, value: [label, ...runs.map((id) => '[' + id + ']')].join(' '), runs })
  }
  for (const { row, rule } of ranked) {
    if (items.length === 3 || (items.length >= 2 && rule[0] >= 3)) break
    const title = shortName(name(row) || row.id)
    add(
      t(rule[1], rule[2]).replace('$', () => title),
      [row.id],
    )
  }
  // Prefer a related, verified project as a source of lemmas. The Pilot checks
  // actual statements and dependencies on demand, never assumes compatibility.
  const target = ranked.find(
    ({ row }) => ['blocked', 'running', 'paused'].includes(row.state) && !row.verdict && !row.prepared,
  )?.row
  const verified = ranked.filter(({ row }) => row.state === 'completed' && !row.verdict)
  const topic = target && groupOf(target.id)
  const related = topic && verified.find(({ row }) => groupOf(row.id) === topic)?.row
  if (target && related)
    add(t('同组有哪些引理可以复用？', 'Find reusable lemmas in this collection'), [target.id, related.id])
  else if (target && verified.length)
    add(t('哪些已证引理可以复用？', 'Which proved lemmas could I reuse?'), [target.id])
  if (own.length >= 2) add(t('总结本周的研究进展', 'Summarize this week’s progress'))
  if (verified.length && own.length === 1)
    add(t('检查证明依赖的公理', 'Check the proof’s axiom dependencies'), [verified[0].row.id])
  add(t('最近有哪些热门数学问题？', 'Which math problems are trending?'))
  add(t('简单证明一下控制收敛定理', 'Prove dominated convergence'))
  add(t('推荐几个适合入门的 Lean 问题', 'Suggest a first Lean problem'))
  items.push({
    label: t('帮我形式化这篇论文…', 'Formalize a paper…'),
    value: t('帮我形式化这篇论文。', 'Help me formalize this paper. '),
    draft: true,
    runs: [],
  })
  return items
}
