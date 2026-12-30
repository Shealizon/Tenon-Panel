import { t as tr } from './i18n.js?v=0.23.1-r1'
import { mathSummary, mathText } from './math.js?v=0.23.1-r1'

// Display one expandable occurrence per claim. Keep the other edges as
// links, so following a shared premise preserves the route the reader took.
export function installOutline({ stage, ic, esc, full, state, btn, heading, blank, code, n }) {
  function render({ view, scope, cursor, key, down, up }) {
    const { index, viaDetails } = view
    const focused = !!(key && (down || up))
    const roots = new Set(index.roots)
    const visible = (k) => index.children.has(k)
    if (!focused) for (const [k, parents] of index.parents) if (!parents.length) roots.add(k)
    // A deep link can point beyond the first page. Reserve that itinerary
    // even when an earlier sibling has already consumed the row budget.
    const route = !focused && key ? cursor.path.filter(visible) : []
    const preferred = new Map(route.slice(1).map((k, i) => [k, route[i]]))
    const trail = new Set(route.slice(0, -1))
    const more = () => btn('batch', '', tr('显示更多', 'Show more') + ic('down', 14), 'pxDetail otMore')

    function row(k, level, caller, upward, path, shared = false, toggle = '') {
      const anchor = !level,
        here = key === k && !shared
      const [from, to] = upward ? [k, caller] : [caller, k]
      const via = viaDetails?.get(from)?.get(to)
      const check = index.checks.get(from)?.includes(to)
      const hint = check
        ? tr('反例检验', 'Counterexample check')
        : via?.length
          ? tr('经定义 ', 'Via definition ') + via.map(code).join(tr('、', ', '))
          : ''
      const edge = !level
        ? ''
        : `<span class="otEdge${check ? ' otCheck' : ''}${hint ? ' otVia' : ''}" data-from="${esc(from)}" data-to="${esc(to)}"
        ${hint ? 'title="' + esc(hint) + '"' : ''}></span>`
      const text = anchor && n(k).via
      const description = text
        ? `<small class="otRoute">${mathText(mathSummary(text, 160), esc, true)}</small>`
        : ''
      const source = shared && focused ? scope[upward ? 'up' : 'down'].get(k) : null
      const badge = check
        ? `<span class="otShared" title="${esc(hint)}">${tr('反例检验', 'Counterexample')}</span>`
        : shared
          ? `<span class="otShared" title="${tr('共用命题', 'Shared claim')}${source ? tr(` 第 ${source} 层`, ` Level ${source}`) : ''}">${ic('link', 14)}<span>${tr('共用', 'Shared')}</span></span>`
          : ''
      return `<div class="otRow${here ? ' isCurrent' : ''}${anchor ? ' otRoot' : ''}" data-anchor="${esc(k)}" data-level="${source ?? level}">
        ${edge}${toggle || '<span class="otDot"></span>'}
        <button class="otName" data-px-go="${esc(k)}"${path ? ' data-path="' + esc(path.join('/')) + '"' : ''}${here ? ' aria-current="true"' : ''}>
          <span class="otLabel">${full(k)}${description}</span>${badge}${state(k)}
        </button></div>`
    }

    function section(direction, name, title) {
      const upward = direction === 'up',
        next = upward ? index.parents : index.children
      const distances = focused ? scope[direction] : null
      const expanded = new Set()
      let remaining = cursor.limit,
        overflow = false
      function branch(k, level, parent, path) {
        const onRoute = level && preferred.get(k) === parent
        if (level && !onRoute && remaining-- <= 0) {
          overflow = true
          return ''
        }
        const shared =
          expanded.has(k) ||
          (focused ? distances.get(k) !== level : !onRoute && ((roots.has(k) && level) || preferred.has(k)))
        if (!shared) expanded.add(k)
        const children = shared ? [] : next.get(k) || []
        // Collapsing a root must not hide a later search hit inside it.
        const onTrail = trail.has(k)
        const auto = focused || !level || onTrail
        const fold = JSON.stringify(['tree', direction, k, onTrail ? key : null])
        const open = auto !== cursor.folds.has(fold)
        const label =
          (open ? tr('收起', 'Collapse') : tr('展开', 'Expand')) +
          ' ' +
          code(k) +
          ' ' +
          children.length +
          tr(' 项', children.length === 1 ? ' item' : ' items')
        const toggle = children.length
          ? btn(
              'fold',
              fold,
              ic('next', 15),
              'otToggle',
              `aria-label="${esc(label)}" title="${esc(label)}" aria-expanded="${open}"`,
            )
          : ''
        const current = row(k, level, parent, upward, path, shared, toggle)
        const nested = open && children.length ? list(children, k, level + 1, path) : ''
        return `<li class="otBranch" style="--level:${level}">
          ${level ? '<span class="otStem"></span>' : ''}${upward ? nested + current : current + nested}</li>`
      }
      function list(keys, parent, level, path) {
        const rows = []
        for (const k of keys) {
          const via = viaDetails?.get(parent)?.get(k) || []
          const html = branch(k, level, parent, path ? [...path, ...via, k] : null)
          if (html) rows.push(html)
        }
        if (!rows.length) return ''
        return '<ul>' + (upward ? rows.reverse() : rows).join('') + '</ul>'
      }
      const tree = focused ? list(next.get(key) || [], key, 1, null) : list(roots, null, 0, [])
      const count = focused ? [...distances.keys()].filter((k) => k !== key && visible(k)).length : roots.size
      const label = heading(focused ? 'arrow' : 'target', name, count, title)
      const extra = overflow ? more() : ''
      return `<section class="otSection" data-direction="${direction}">${label}
        ${upward ? extra + tree : tree + extra}</section>`
    }
    const content = focused
      ? (up ? section('up', tr('用于证明', 'Used'), tr('用于证明', 'Used by')) : '') +
        `<div class="otFocus">${row(key, 0)}</div>` +
        (down ? section('down', tr('依赖', 'Depends'), tr('依赖', 'Depends on')) : '')
      : roots.size
        ? section('all', tr('委托目标', 'Goals'), tr('委托目标', 'Requested goals'))
        : blank(tr('无可见命题', 'No visible claims'))
    return `<div class="pxReader proofOutline" data-scroll="reader">${content}</div>`
  }

  // Use the same directional colours in the inverted caller tree. The
  // referring end is always data-from, regardless of screen position.
  function target(el) {
    if (!el?.closest) return null
    return el.closest('.otEdge') || el.closest('.otRow') || el.closest('.otStem')
  }
  function highlight(el) {
    const tree = stage.querySelector('.proofOutline')
    if (!tree) return
    for (const node of tree.querySelectorAll('[data-rel]')) delete node.dataset.rel
    if (!el) return
    if (el.matches('.otStem')) {
      const branch = el.parentElement
      const sibling = el.closest('[data-direction=up]')
        ? branch.previousElementSibling
        : branch.nextElementSibling
      el = sibling?.querySelector(':scope > .otRow > .otEdge')
      if (!el) return
    }
    const k = el.dataset.anchor
    const nodes = new Map()
    for (const edge of tree.querySelectorAll('.otEdge')) {
      const { from, to } = edge.dataset
      const inverse = edge.closest('[data-direction=up]')
      const dir = el === edge ? (inverse ? 'up' : 'down') : from === k ? 'down' : to === k ? 'up' : ''
      if (!dir) continue
      edge.dataset.rel = dir
      nodes.set(dir === 'up' ? from : to, dir)
      if (el === edge) nodes.set(dir === 'up' ? to : from, dir)
      let branch = edge.parentElement.parentElement
      while ((branch = inverse ? branch.nextElementSibling : branch.previousElementSibling)) {
        const stem = branch.querySelector(':scope > .otStem')
        if (!stem || stem.dataset.rel) break
        stem.dataset.rel = dir
      }
    }
    for (const row of tree.querySelectorAll('.otRow')) {
      const colour = nodes.get(row.dataset.anchor)
      if (colour) row.dataset.rel = colour
    }
  }
  for (const event of ['pointerover', 'pointerout', 'focusin', 'focusout'])
    stage.addEventListener(event, (e) => {
      if (e.pointerType === 'touch') return
      const current = target(e.target),
        next = target(e.relatedTarget)
      if (!current || current === next) return
      if (event.endsWith('out')) {
        if (!next) highlight(null)
      } else highlight(current)
    })
  return { render }
}
