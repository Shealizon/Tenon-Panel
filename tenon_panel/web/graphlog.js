// Private to this document. No node IDs, text, paths, user preferences or
// workspace keys enter the sample. Reloading discards the entire buffer.
const integer = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : null)
const eventId = (r) => integer(r.event_count ?? r.events?.at(-1)?.id)
const same = (a, b) => a && b && a.id === b.id && a.created === b.created
const scopeOf = (data) =>
  ['snapshot', 'limited', 'refresh'].includes(data.reference_scope) ? data.reference_scope : 'legacy'
const reasonOf = (s) =>
  [
    'ledger_changed',
    'revision',
    'plan',
    'transaction',
    'binding',
    'workspace',
    'operations',
    'receipts',
    'source',
    'integrity',
    'read',
  ].includes(s)
    ? s
    : null

export function staleGraph(previous, next) {
  if (!same(previous, next) || next.integrity || !integer(previous.revision) || !integer(next.revision))
    return null
  if (previous.revision !== next.revision) return next.revision < previous.revision ? 'old-revision' : null
  const a = eventId(previous),
    b = eventId(next)
  return a != null && b != null && b < a ? 'old-event' : null
}

// Equality hints within one document, never proof or node identity. Randomize
// the starting value so that the summaries cannot be joined between sessions.
function summarize(keys, seed) {
  let total = 0,
    sum = 0
  for (const key of keys) {
    let h = seed
    for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619)
    sum = (sum + h) >>> 0
    total++
  }
  return [total, sum.toString(16)]
}

export function graphTrace() {
  const ttl = 15 * 60 * 1000
  const seed = (Math.random() * 0xffffffff) >>> 0
  let identity,
    latest,
    episode,
    before = [],
    post = 0
  const request = new WeakMap()
  function reset() {
    identity = latest = episode = null
    before = []
    post = 0
  }
  function bind(data) {
    if (!same(identity, data) || identity.revision !== data.revision) {
      reset()
      identity = { id: data.id, created: data.created, revision: data.revision }
    }
  }
  function record(item, anomaly) {
    if (anomaly && !post) {
      episode = { time: item.time, reason: anomaly, samples: [...before, item] }
      post = 4
    } else if (post) {
      episode.samples.push(item)
      post--
    }
    before = [...before.slice(-3), item]
  }
  function expire() {
    const now = Date.now()
    before = before.filter((x) => now - x.time < ttl)
    if (episode && now - episode.time >= ttl) {
      episode = null
      post = 0
    }
    if (latest && now - latest.time >= ttl) latest = null
  }
  function sample(data, code, delta, decision) {
    const [plan, planSet] = summarize(Object.keys(data.goals || {}), seed)
    const [references, referenceSet] = summarize(Object.keys(data.proof_dependencies?.nodes || {}), seed)
    const edges = data.proof_dependencies?.edges || {}
    const [extraEdges, edgeSet] = summarize(
      (function* () {
        for (const k in edges) if (Array.isArray(edges[k])) for (const v of edges[k]) yield k + '\0' + v
      })(),
      seed,
    )
    return {
      time: Date.now(),
      request: integer(code),
      delta: !!delta,
      decision,
      revision: integer(data.revision),
      event: eventId(data),
      scope: scopeOf(data),
      reason: reasonOf(data.reference_reason),
      retry: reasonOf(data.reference_retry),
      missing: integer(data.reference_missing) ?? 0,
      plan,
      planSet,
      references,
      referenceSet,
      extraEdges,
      edgeSet,
    }
  }
  function receive(data, code, delta, decision) {
    if (!data || typeof data !== 'object') return
    expire()
    if (decision) {
      if (same(identity, data)) record(sample(data, code, delta, decision), decision)
      return
    }
    bind(data)
    request.set(data, sample(data, code, delta, 'applied'))
  }
  function paint(data, frame, index, { visible = null, filtered = false, held = false, mode = null } = {}) {
    if (frame.historical) return
    expire()
    bind(data)
    const item = request.get(data)
    if (!item || !index || latest === item) return
    const { accepted, conditional, refuted, pending, total } = index.distribution
    let edges = 0
    for (const deps of index.children.values()) edges += deps.length
    Object.assign(item, {
      accepted,
      conditional,
      refuted,
      pending,
      total,
      edges,
      active: index.children.size,
      visible,
      filtered,
      held,
      mode,
    })
    const compare = latest && latest.revision === item.revision ? latest : null
    const drop =
      compare &&
      (item.total < compare.total ||
        item.plan < compare.plan ||
        item.references < compare.references ||
        item.active < compare.active ||
        item.extraEdges < compare.extraEdges ||
        item.edges < compare.edges ||
        (!filtered &&
          !compare.filtered &&
          item.mode === compare.mode &&
          visible != null &&
          visible < compare.visible))
    record(
      item,
      drop
        ? 'decrease'
        : item.retry
          ? 'reread'
          : item.scope === 'refresh' || item.scope === 'limited'
            ? compare?.scope !== item.scope
              ? item.scope
              : null
            : null,
    )
    latest = item
  }
  function read(data) {
    expire()
    return same(identity, data) && identity.revision === data.revision && episode
      ? JSON.parse(JSON.stringify(episode))
      : null
  }
  return { receive, paint, read, reset }
}
