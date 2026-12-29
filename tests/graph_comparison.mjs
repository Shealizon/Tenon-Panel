import { project, claimBucket } from '../tenon_panel/web/model.js'

// Compare one immutable snapshot with its own journal projection. Never lend a
// current proof, dependency or verdict to replay, even at the same event ID.
export function compareGraph(run, eventId) {
  if (
    !Number.isSafeInteger(run.revision) ||
    run.revision < 1 ||
    run.integrity ||
    run.events_truncated ||
    run.historyDeferred ||
    run.reference_scope !== 'snapshot' ||
    !run.events?.length ||
    eventId !== run.events.length ||
    (run.event_count != null && run.event_count !== run.events.length) ||
    run.events.some((event, i) => event?.id !== i + 1)
  )
    return null
  const live = project(run)
  if (live.referenceScope || live.integrity) return null
  const history = project(run, eventId)
  const planned = (frame) => {
    const result = new Map()
    for (const [key, n] of frame.nodes) {
      if (n.archived || n.reused) continue
      const children = n.children.slice(0, n.planChildCount)
      const edges = (arr) =>
        new Set(
          arr.filter((k) => {
            const child = frame.nodes.get(k)
            return child && !child.archived && !child.reused
          }),
        )
      result.set(key, { children: edges(children), checks: edges(n.checks || []), verdict: claimBucket(n) })
    }
    return result
  }
  const now = planned(live),
    then = planned(history)
  const liveOnly = [],
    historyOnly = [],
    changedEdges = [],
    changedVerdicts = []
  let referenced = 0,
    extraEdges = 0
  for (const [, n] of live.nodes) {
    if (n.archived) continue
    if (n.reused) referenced++
    extraEdges += n.reused ? n.children.length : n.children.length - (n.planChildCount ?? n.children.length)
  }
  const changes = (a, b) => {
    for (const key of a) if (!b.has(key)) return true
    return false
  }
  for (const [key, node] of now) {
    const former = then.get(key)
    if (!former) {
      liveOnly.push(key)
      continue
    }
    for (const type of ['children', 'checks']) {
      if (changes(node[type], former[type]) || changes(former[type], node[type])) {
        changedEdges.push(key)
        break
      }
    }
    if (node.verdict !== former.verdict) changedVerdicts.push(key)
  }
  for (const key of then.keys()) if (!now.has(key)) historyOnly.push(key)
  return {
    eventId,
    revision: run.revision,
    current: now.size,
    historical: then.size,
    referenced,
    extraEdges,
    liveOnly,
    historyOnly,
    changedEdges,
    changedVerdicts,
  }
}
