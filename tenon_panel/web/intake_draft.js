// The lock protects the entire read / merge / write, including deletion. Never
// hold it while waiting for an upload, environment setup or a project request.
export const withDraftLock = (key, fn) =>
  navigator.locks ? navigator.locks.request(key, fn) : Promise.resolve(fn())

export const sameDraft = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// A bounded preview, not a merge. A changed line count can shift every
// subsequent line, so compare the outer boundaries of the text in that case.
export function taskChanges(mine, other) {
  const a = mine.split('\n')
  const b = other.split('\n')
  const pairs = []
  function compare(left, right) {
    const x = [...left]
    const y = [...right]
    let start = 0,
      tail = 0
    while (start < x.length && x[start] === y[start]) start++
    while (start + tail < Math.min(x.length, y.length) && x.at(-tail - 1) === y.at(-tail - 1)) tail++
    pairs.push(
      [x, y].map((text) => {
        const end = text.length - tail
        const delta = text.slice(start, end)
        return [
          (start > 8 ? '…' : '') + text.slice(Math.max(0, start - 8), start).join(''),
          delta.length > 24 ? delta.slice(0, 12).join('') + '…' + delta.slice(-8).join('') : delta.join(''),
          text.slice(end, end + 8).join('') + (tail > 8 ? '…' : ''),
        ]
      }),
    )
  }
  if (a.length !== b.length) compare(mine, other)
  else for (let i = 0; i < a.length && pairs.length < 3; i++) if (a[i] !== b[i]) compare(a[i], b[i])
  return pairs
}

// Values which must stay consistent are one edit. In particular, a suggested
// name is derived from the text and must never displace a deliberate rename.
const groups = [
  ['manual', 'title'],
  ['preset', 'environment', 'system_env', 'useVerified'],
  ['models', 'efforts'],
]
const grouped = new Set(['requestID', ...groups.flat()])
function values(draft, fields) {
  if (fields[0] === 'manual') return (draft.manual ?? !!draft.title) ? draft.title : ''
  return fields.map((field) => draft[field])
}

// "mine" and "latest" resolve only conflicting fields. Other edits survive
// either choice. The file list here contains metadata, never File instances.
export function mergeDraft(base, local, latest, choice) {
  const merged = { ...local }
  const single = Object.keys(local).filter((field) => !grouped.has(field))
  for (const fields of [...groups, ...single.map((key) => [key])]) {
    const old = values(base, fields)
    const mine = values(local, fields)
    const other = values(latest, fields)
    if (sameDraft(other, old) || sameDraft(mine, other)) continue
    if (!sameDraft(mine, old)) {
      if (!choice) return null
      if (choice === 'mine') continue
    }
    for (const key of fields) {
      if (Object.hasOwn(latest, key)) merged[key] = latest[key]
      else delete merged[key]
    }
  }
  return merged
}
