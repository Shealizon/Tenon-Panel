import { metaLine, t as tr } from './i18n.js?v=0.23.1-r1'
import { installRanges } from './ranges.js?v=0.23.1-r1'
import { installOutline } from './outline.js?v=0.23.1-r1'
// A shared premise has several possible parents. Keep the itinerary the
// reader actually took, independently of the open detail sheet.
import {
  verdictIcon,
  proofIndex,
  relationScope,
  sameGraphDuringRefresh,
  statusName,
  waitingStatus,
  branchEvents,
  issueOutcome,
  recoveredAcceptance,
} from './model.js?v=0.23.1-r1'
import { claimCountLabel, claimMeter, installClaimMeter, receiptTitle } from './flow.js?v=0.23.1-r1'

const modes = {
  map: ['layers', tr('证明图', 'Graph'), tr('证明图', 'Proof graph')],
  outline: ['entry', tr('证明树', 'Tree'), tr('证明树', 'Proof tree')],
}
const depthParam = (value) => (value === 'all' ? Infinity : /^[1-9]\d{0,8}$/.test(value) ? Number(value) : 0)
const titles = { activity: tr('进行中', 'Active'), changes: tr('进展更新', 'Updates') }
const trouble = new Set(['refuted', 'invalidated', 'blocked', 'failed', 'rejected', 'interrupted'])
const shell = `<section id="explorer" aria-label="${tr('证明', 'Proof')}">
  <div id="pxToolbar"></div><div id="pxStrip"></div><div id="pxBody"></div><div id="pxRanges" hidden></div>
  <div id="pxSync" role="status" hidden>${tr('核验同步期间暂示上次完整图', 'Showing the last complete graph while checks sync')}</div>
  <section id="pxPopover" aria-labelledby="pxTitle" hidden>
    <div class="pxPopTitle"><strong id="pxTitle"></strong><button data-px="dismiss" class="icon" aria-label="${tr('关闭浮层', 'Close popup')}"></button></div>
    <div id="pxResults" data-scroll="results"></div>
  </section></section>`
const $ = (id) => document.getElementById(id)
const put = (id, html) => {
  const el = $(id)
  if (el._html !== html) {
    el.innerHTML = html
    el._html = html
  }
}
const toggle = (set, k) => (set.has(k) ? set.delete(k) : set.add(k))

export function installExplorer({
  graphLog,
  stage,
  ic,
  esc,
  entity,
  nodeStatus,
  activeClaims,
  activityGlyph,
  drawMap,
  mapCamera,
  show,
  showClaims,
  detailKey,
  writeURL,
  initial,
}) {
  const revealMeter = installClaimMeter(stage)
  let picture = null
  function releasePicture() {
    clearTimeout(picture?.timer)
    picture = null
  }
  let run,
    f,
    index,
    refs,
    previous,
    baseline,
    changeList,
    following = false
  let priorTarget = null,
    resuming,
    cursor,
    history = [],
    future = [],
    popup = '',
    entered = false,
    restore = null
  const n = (k) => f.nodes.get(k),
    valid = (k) => n(k) && !n(k).archived
  const ref = (k) => refs.claim(k),
    code = (k) => ref(k).id,
    label = (k) => ref(k).fullLabel || ref(k).label
  const children = (k) => index.children.get(k) || []
  const passed = (k) => n(k)?.status === 'accepted'
  const heading = (icon, label, count, title = '') =>
    `<h3${title ? ` title="${esc(title)}"` : ''}>${ic(icon, 16)}${label}${count != null ? `<span>${count}</span>` : ''}</h3>`
  const icon = (action, name, title, disabled = false) =>
    `<button class="icon" data-px="${action}" aria-label="${title}" title="${title}" ${disabled ? 'disabled' : ''}>${ic(name, 17)}</button>`
  const blank = (s) => `<div class="pxEmpty">${s}</div>`
  const full = (k, format) => entity({ ...ref(k), label: label(k) }, format)
  const btn = (action, k, html, cls = '', attrs = '') =>
    `<button class="${cls}" data-px="${action}" data-k="${esc(k)}" ${attrs}>${html}</button>`
  // A non-zero range pins this path. The open sheet can inspect any other
  // claim, even a search hit outside the scope, without moving the pin.
  const current = () => cursor.path.at(-1)
  const pinned = () => !!(cursor.down || cursor.up)
  function state(k) {
    const item = n(k),
      conditional = item.verdict === 'conditional'
    const warn = trouble.has(item.status) || item.issues.length
    const tone =
      item.status === 'refuted'
        ? 'refuted'
        : passed(k)
          ? 'pass'
          : conditional
            ? 'hold'
            : item.active
              ? 'busy'
              : warn
                ? 'warn'
                : 'idle'
    const mark = verdictIcon[item.verdict] || (conditional ? 'dependencies' : warn ? 'alert' : 'clock')
    const title =
      item.status === 'conditional' && valid(k)
        ? index.pending(k).direct.length
          ? tr('前提待补', 'Awaiting premises')
          : tr('等待正式核验', 'Awaiting final check')
        : nodeStatus(item)
    const content = (item.active ? '<i class="spinner"></i>' : ic(mark, 15)) + esc(title)
    return `<span class="pxState ${tone}">${content}</span>`
  }
  const tree = installOutline({ stage, ic, esc, full, state, btn, heading, blank, code, n })
  let scope,
    projection,
    preview = null
  const ranges = installRanges({
    ic,
    onPreview(dir, value) {
      stopFollowing()
      if (!preview) preview = { key: current(), camera: mapCamera(), scroll: scrolls() }
      preview[dir] = value
      draw()
    },
    onCommit(dir, value) {
      const changed = cursor[dir] !== value
      if (changed) {
        const next = { ...cursor, [dir]: value, treeTop: null, savedMap: null }
        if (!next.down && !next.up) {
          const selected = detailKey() || next.inspected
          if (valid(selected)) next.path = pathFor(selected)
          next.inspected = ''
        }
        move(next)
      }
      endPreview(!changed)
      draw()
      writeURL()
    },
    onCancel() {
      endPreview(true)
      draw()
    },
    onClear: clearSelection,
    onCenter() {
      show(current())
      revealRow()
    },
  })
  function endPreview(restoreStart) {
    if (preview && restoreStart) {
      if (cursor.mode === 'map') cursor.camera = preview.camera
      restore = preview.scroll
    }
    preview = null
  }
  function newCursor(path, mode = 'map') {
    return { mode, path, folds: new Set(), down: 0, up: 0, hideDefs: false, cleared: false }
  }
  function scrolls() {
    return [...stage.querySelectorAll('[data-scroll]')].map((el) => [el.dataset.scroll, el.scrollTop])
  }
  function snapshot() {
    return {
      ...cursor,
      path: [...cursor.path],
      folds: new Set(cursor.folds),
      popup,
      detail: detailKey(),
      scroll: preview?.scroll || scrolls(),
      camera: cursor.mode === 'map' ? preview?.camera || mapCamera() : null,
    }
  }
  function move(next, manual = true) {
    if (manual) {
      if (cursor) {
        history.push(snapshot())
        if (history.length > 60) history.shift()
      }
      future = []
      following = false
    }
    cursor = next
    popup = ''
    restore = []
    entered = true
  }
  function pathFor(k) {
    const path = cursor?.path || [],
      i = path.indexOf(k)
    if (i >= 0) return path.slice(0, i + 1)
    if (children(path.at(-1)).includes(k)) return [...path, k]
    const via = index.path(k, path[0])
    return via.length ? via : index.path(k)
  }
  function select(k, path, manual = true) {
    if (!cursor || !valid(k)) return
    if (manual) stopFollowing()
    if (pinned()) {
      if (manual && (k !== (cursor.inspected || current()) || popup)) {
        move({ ...cursor, inspected: k === current() ? '' : k })
        restore = scrolls()
      }
      return
    }
    if (path?.[0] === current()) path = cursor.path.concat(path.slice(1))
    if (current() === k && !cursor.cleared && !popup && (!path || path.join('/') === cursor.path.join('/')))
      return
    const next = { ...cursor, path: path || pathFor(k), cleared: false }
    if (current() !== k) {
      next.treeTop = null
      next.savedMap = null
    }
    move(next, manual)
  }
  function dismissSelection() {
    // A blank click can clear a preview, but never dismiss the reader.
    if (detailKey()) return
    if (!cursor || !pinned()) return clearSelection()
    if (!cursor.inspected) return
    cursor.inspected = ''
    draw()
  }
  function clearSelection() {
    if (!cursor || cursor.cleared) return
    move({ ...cursor, cleared: true, inspected: '', up: 0, down: 0, treeTop: null, savedMap: null })
    if (detailKey()) show('')
    else draw()
    writeURL()
  }
  function traverse(from, to) {
    if (!from.length) return
    to.push(snapshot())
    const dest = from.pop()
    following = false
    popup = dest.popup
    restore = dest.scroll
    cursor = dest
    entered = true
    reconcile()
    if (dest.detail !== detailKey()) show(dest.detail || '', { restore: true })
  }
  function reconcile() {
    const path = cursor.path,
      focus = current()
    if (!valid(focus)) {
      cursor.path = path.slice(0, path.findLastIndex(valid) + 1)
      if (!cursor.path.length) cursor.path = [index.roots[0]]
      cursor.down = cursor.up = 0
      cursor.cleared = true
      cursor.inspected = ''
    } else if (
      valid(focus) &&
      (!index.roots.includes(path[0]) || path.some((k, i) => i && !children(path[i - 1]).includes(k)))
    ) {
      cursor.path = index.path(focus)
    }
    if (!cursor.path.length) cursor.path = [index.roots[0]]
  }
  function prepare(data, frame, entities, target) {
    if (frame !== f) {
      index = null
      scope = null
    }
    const changed = previous !== data.id || run?.created !== data.created || run?.revision !== data.revision
    run = data
    f = frame
    refs = entities
    if (changed) {
      endPreview(false)
      history = []
      future = []
      cursor = null
      popup = ''
      following = false
      previous = run.id
      baseline = 0
      restore = null
      entered = false
      priorTarget = null
      try {
        baseline = Number(localStorage.getItem('tenon.seen.' + run.id)) || 0
      } catch {}
    }
    if (!f.targets.length) {
      releasePicture()
      endPreview(false)
      cursor = null
      return false
    }
    index ??= proofIndex(f)
    const selected = index.roots.includes(target) ? target : index.roots[0]
    if (!cursor) {
      const mode = initial.get('view'),
        focus = initial.get('focus'),
        old = initial.get('subtree')
      const requested = initial.get('panel') === 'node' ? initial.get('node') : null
      const down = valid(old) ? Infinity : depthParam(initial.get('down')),
        up = depthParam(initial.get('up'))
      const key = (down || up ? [old, focus, requested] : [requested, focus]).find(valid)
      const path = initial.get('via')?.split('/') || []
      cursor = newCursor(
        key ? (path.at(-1) === key ? path : index.path(key)) : [selected],
        mode === 'outline' ? 'outline' : 'map',
      )
      cursor.down = down
      cursor.up = up
      if (pinned() && valid(requested) && requested !== key) cursor.inspected = requested
      cursor.cleared =
        !cursor.down && !cursor.up && (!key || (initial.get('highlight') === '0' && !requested))
      let hidden = false
      try {
        hidden = localStorage.getItem('tenon.hideDefs.' + run.id) === '1'
      } catch {}
      cursor.hideDefs = initial.has('hideDefs') ? initial.get('hideDefs') === '1' : hidden
      entered = !!key
      restore = []
      if (resuming) {
        const { camera, treeTop, folds } = resuming
        Object.assign(cursor, { savedMap: camera, treeTop, folds })
        if (cursor.mode === 'map') cursor.camera = camera
        else if (treeTop != null) restore = [['reader', treeTop]]
        resuming = null
      }
      initial = new URLSearchParams()
    }
    if (target && target !== priorTarget && index.roots.includes(target) && priorTarget !== null) {
      select(target, [target])
    }
    priorTarget = target
    // Keep only the mounted drawing and its selection. The index, task strip,
    // details and journal already refer to this poll's canonical projection.
    if (
      picture &&
      !changed &&
      !preview &&
      !f.historical &&
      picture.body === $('pxBody') &&
      picture.cursor === cursor &&
      sameGraphDuringRefresh(picture.run, data)
    ) {
      // One deadline for the whole interruption, independent of further polls
      // (including 304 responses or a lost connection).
      picture.timer ??= setTimeout(() => {
        const mounted = picture.body === $('pxBody')
        releasePicture()
        if (mounted) draw()
      }, 3000)
      return true
    }
    releasePicture()
    reconcile()
    if (following && !pinned() && f.inFlight.length && !f.inFlight.some((a) => a.key === current())) {
      select(f.inFlight[0].key, null, false)
      reconcile()
      writeURL()
    }
    if (!f.historical && !run.events_truncated) {
      const latest = f.events.at(-1)?.id || 0
      if (!baseline || baseline > latest) baseline = latest
      try {
        localStorage.setItem('tenon.seen.' + run.id, String(latest))
      } catch {}
    }
    return true
  }
  function write(params) {
    if (!cursor || previous !== run?.id) return
    params.set('run', run.id)
    params.set('scene', 'tree')
    params.set('view', cursor.mode)
    params.set('focus', current())
    if (cursor.cleared) params.set('highlight', '0')
    for (const dir of ['down', 'up'])
      if (cursor[dir]) params.set(dir, cursor[dir] === Infinity ? 'all' : String(cursor[dir]))
    params.set('hideDefs', String(+cursor.hideDefs))
    if (cursor.path.length > 1) params.set('via', cursor.path.join('/'))
  }
  function changes() {
    if (f.historical || !baseline) return []
    const items = new Map()
    for (let i = f.events.length - 1; i >= 0; i--) {
      const e = f.events[i],
        k = e.data.goal || e.data.task
      if (e.id <= baseline) break
      if (!valid(k) || recoveredAcceptance(e)) continue
      const reason =
        branchEvents[e.kind] ||
        issueOutcome(e)?.label ||
        {
          refuted: tr('已证伪', 'Refuted'),
          invalidated: tr('核验失效', 'Check invalidated'),
          issue_opened: tr('问题反馈', 'Issue reported'),
          accepted: tr('验收记录', 'Acceptance record'),
          replanned: tr('路线调整', 'Route revised'),
          route: e.data.version > 1 ? tr('路线调整', 'Route revised') : tr('新路线', 'New route'),
          conditional: tr('条件通过', 'Conditionally verified'),
          split: tr('新增依赖', 'New dependencies'),
        }[e.kind]
      if (reason && !items.has(k)) items.set(k, reason)
    }
    return [...items]
  }
  function definitionsButton() {
    const label = cursor.hideDefs ? tr('显示定义', 'Show definitions') : tr('隐藏定义', 'Hide definitions')
    return `<button class="pxTool" data-px="definitions" aria-pressed="${!!cursor.hideDefs}" title="${label}" aria-label="${label}">${ic('book', 15)}<span class="pxToolLabel">${label}</span></button>`
  }
  function toolbar() {
    const mode = cursor.mode
    const referenceHint = {
      history: tr(
        '回放仅按当时记录，不含计划外引用',
        'Replay uses recorded events only and excludes outside references',
      ),
      refresh: tr('引用待刷新', 'References awaiting refresh'),
      limited: tr('引用范围受限', 'Limited reference coverage'),
    }[f.referenceScope]
    const syncing = $('pxBody').inert
    const active =
      f.inFlight.find((t) => ['applying', 'checking', 'conditional_checking'].includes(t.status)) ||
      f.inFlight[0]
    const phase = f.verify
      ? f.rechecking
        ? tr('重验已有成果', 'Rechecking')
        : tr('整体验收中', 'Final review')
      : f.delivering
        ? tr('整理交付中', 'Preparing delivery')
        : active
          ? nodeStatus(active) + ' ' + code(active.key)
          : ''
    changeList = changes()
    const pop = (type, symbol, text, extra = '') =>
      btn(
        type,
        '',
        (type === 'activity' ? activityGlyph(!!(f.active || f.inFlight.length)) : ic(symbol, 16)) +
          `<span class="pxToolLabel">${text}</span>` +
          extra,
        'pxTool',
        `aria-expanded="false" title="${titles[type]}" aria-label="${titles[type]}"`,
      )
    return `<div class="pxBar">
      <div class="pxNav">${icon('back', 'prev', tr('返回上一视图', 'Previous view'), !history.length)}${icon('next', 'next', tr('前往下一视图', 'Next view'), !future.length)}</div>
      <div class="pxTabs" role="group" aria-label="${tr('观察模式', 'View mode')}">
        ${Object.entries(modes)
          .map(([key, [sym, label, title]]) =>
            btn(
              'mode',
              key,
              ic(sym, 16) + label,
              '',
              `aria-pressed="${key === mode}" title="${title}" aria-label="${title}"`,
            ),
          )
          .join('')}
      </div>
      <div class="pxTools">
        ${mode === 'map' ? '' : definitionsButton()}
        ${f.active && phase ? `<button class="pxNow" ${active ? 'data-node="' + esc(active.key) + '"' : 'data-action="journal"'}>${esc(phase)}</button>` : ''}
        ${changeList.length ? pop('changes', 'clock', tr('更新', 'Updates'), '<i></i>') : ''}
        ${f.inFlight.length || f.active || following ? pop('activity', 'gauge', following ? tr('跟随中', 'Following') : tr('进行中', 'Active'), '<b>' + f.inFlight.length + '</b>') : ''}
        ${syncing ? '' : claimMeter(index.distribution, f)}<button class="pxTool" data-px="search" title="${tr('搜索命题 (/)', 'Search claims (/)')}" aria-label="${tr('搜索命题', 'Search claims')}">${ic('search', 16)}<kbd>/</kbd></button>
      </div></div>${referenceHint && !syncing ? `<div class="pxReferenceHint">${referenceHint}</div>` : ''}`
  }
  function listRow(k, caption = '') {
    return `<button class="pxRow" data-anchor="${esc(k)}" data-px-go="${esc(k)}" title="${esc(n(k).statement)}"><span class="pxItem">${full(k)}
      ${caption ? '<small>' + caption + '</small>' : ''}</span>${state(k)}<span class="pxChevron" aria-hidden="true">${ic('next', 16)}</span></button>`
  }
  const map = () => `<section class="canvas proofMap" aria-label="${tr('证明图', 'Proof graph')}">
    <div class="mapBar">
      <div class="canvasTitle">
        <div id="mapRange"></div>
        <div class="mapLegend"><span data-verdict="accepted">${claimCountLabel(f)}</span><span data-verdict="conditional">${tr('条件证明', 'Conditional')}</span><span data-verdict="refuted">${tr('已证伪', 'Refuted')}</span><span data-verdict="pending">${tr('未证明', 'Open')}</span></div>
      </div>
      <div class="zoom">
        ${definitionsButton()}
        <button id="mapDensity" data-action="density"></button>
        ${['minus', 'fit', 'plus'].map((key, i) => `<button class="icon" data-action="${key}" title="${[tr('缩小', 'Zoom out'), tr('自动适配', 'Fit to view'), tr('放大', 'Zoom in')][i]}" aria-label="${[tr('缩小', 'Zoom out'), tr('自动适配', 'Fit to view'), tr('放大', 'Zoom in')][i]}">${ic(key, 16)}</button>`).join('')}
      </div>
    </div>
    <div class="viewport" id="viewport" tabindex="0" aria-label="${tr('证明图，可拖动和缩放，再次选择节点查看详情', 'Proof graph. Drag to pan, scroll to zoom, or select a node again for details.')}">
      <div id="map"><svg class="edges" fill="none" aria-hidden="true">
        <path class="mapMesh"/><path class="mapVia"/><path class="mapChecks"/>
        <g class="mapPreview"><path data-verdict="accepted"/><path data-verdict="conditional"/><path data-verdict="refuted"/><path data-verdict="pending"/></g>
      </svg><svg class="edges mapTrace" fill="none" aria-hidden="true">
        <path class="mapCheckTrace"/><path class="mapCallers"/><path class="mapNeeds"/><path class="mapCallersVia mapIndirect"/><path class="mapNeedsVia mapIndirect"/>
      </svg></div>
    </div>

    <div id="mapHint" hidden aria-hidden="true"></div>
  </section>`
  function mapTip(k) {
    const { index: visible, viaDetails } = projection
    const group = (symbol, title, keys) =>
      !keys.length
        ? ''
        : `<div>${heading(symbol, title, keys.length)}
      ${keys
        .slice(0, 3)
        .map(
          (key) =>
            `<div class="mapHintRef" data-verdict="${esc(n(key).verdict)}">${full(key)}${indirect(key)}</div>`,
        )
        .join('')}
      ${keys.length > 3 ? `<small>${tr('另有', '+')} ` + (keys.length - 3) + `${tr(' 项', '')}</small>` : ''}</div>`
    function indirect(key) {
      const skipped = viaDetails?.get(k)?.get(key) || viaDetails?.get(key)?.get(k)
      return skipped?.length
        ? `<small>${tr('经', 'via')} ${skipped.map((c) => esc(code(c))).join(tr('、', ', '))}</small>`
        : ''
    }
    const parents = visible.parents.get(k) || [],
      checks = visible.checks.get(k) || []
    const subject = (id) => visible.checks.get(id)?.includes(k)
    return `<div class="mapSelected">${full(k)}${state(k)}</div>
      ${group('alert', tr('检验对象', 'Claim under review'), parents.filter(subject))}${group('alert', tr('反例检验', 'Counterexample check'), checks)}
      ${group(
        'shared',
        tr('用于证明', 'Used'),
        parents.filter((id) => !subject(id)),
      )}${group(
        'dependencies',
        tr('依赖', 'Depends'),
        (visible.children.get(k) || []).filter((id) => !checks.includes(id)),
      )}`
  }
  function results() {
    if (popup === 'changes')
      return (
        `<div class="pxCaption"><small>${tr('上次查看后', 'Since last visit')} ${changeList.length}${tr(' 项', '')}</small>${btn('clear', '', tr('标为已读', 'Mark read'), 'pxDetail')}</div>` +
        changeList.map(([key, reason]) => listRow(key, reason)).join('')
      )
    if (popup === 'activity') {
      const backlog = Object.entries(waitingStatus)
        .map(([status, icon]) => {
          const items = f.tasks.filter((t) => t.status === status)
          return items.length
            ? heading(icon, statusName[status], items.length) +
                items.map((item) => listRow(item.key, scopeFor(item.key))).join('')
            : ''
        })
        .join('')
      return (
        `<div class="pxCaption">${heading('gauge', tr('正在处理', 'Active'), f.inFlight.length)}
        ${pinned() ? '' : btn('follow', '', ic('target', 15) + (following ? tr('停止跟随', 'Unfollow') : tr('跟随进展', 'Follow')), 'pxDetail', 'aria-pressed="' + following + '"')}</div>` +
        f.inFlight.map((item) => listRow(item.key, scopeFor(item.key))).join('') +
        backlog +
        `<button class="pxDetail" data-action="journal">${tr('运行日志', 'Logs')}` +
        ic('next', 14) +
        '</button>'
      )
    }
    return ''
  }
  function scopeFor(k) {
    const roots = new Set([k, ...index.upstream(k)])
    return index.roots
      .filter((g) => roots.has(g))
      .map((key) => esc(code(key)))
      .join(' ')
  }
  function drawPopup() {
    const panel = $('pxPopover')
    for (const b of $('pxToolbar').querySelectorAll('.pxTool[aria-expanded]'))
      b.setAttribute('aria-expanded', String(b.dataset.px === popup))
    panel.hidden = !popup
    if (!popup) {
      put('pxResults', '')
      return
    }
    panel.dataset.kind = popup
    $('pxTitle').textContent = titles[popup]
    panel.querySelector('.icon').innerHTML = ic('close', 16)
    put('pxResults', results())
  }
  function revealRow() {
    const area = stage.querySelector('.proofOutline'),
      row = area?.querySelector('.otRow.isReading') || area?.querySelector('.otRow.isCurrent')
    if (!row) return
    const r = row.getBoundingClientRect(),
      a = area.getBoundingClientRect()
    if (r.top < a.top || r.bottom > a.bottom - 64)
      area.scrollTop += r.top - a.top - Math.max(0, (a.height - r.height - 58) / 2)
  }
  new ResizeObserver(revealRow).observe(stage)
  function draw() {
    if (!$('explorer') || !cursor) return
    const syncing = !!picture?.timer && picture.cursor === cursor
    $('pxSync').hidden = !syncing
    $('pxBody').inert = $('pxRanges').inert = syncing
    if (syncing) {
      graphLog?.paint(run, f, index, {
        visible: projection?.index.children.size ?? null,
        held: true,
        filtered: !!(cursor.up || cursor.down || cursor.hideDefs),
        mode: cursor.mode,
      })
      put('pxToolbar', toolbar())
      put('pxStrip', activeClaims())
      drawPopup()
      return
    }
    releasePicture()
    reconcile()
    if (preview && (cursor.cleared || preview.key !== current())) endPreview(false)
    const focused = document.activeElement,
      meterOpen = focused?.matches('.claimMeterButton[aria-expanded=true]')
    const prior = restore || scrolls(),
      reader = stage.querySelector('[data-scroll=reader]')
    const first = reader && reader.getBoundingClientRect().top
    const anchor =
      reader &&
      (reader.querySelector('.otRow.isCurrent') ||
        [...reader.querySelectorAll('[data-anchor]')].find((el) => el.getBoundingClientRect().bottom > first))
    const top = anchor?.getBoundingClientRect().top,
      mode = cursor.mode
    const switched = $('explorer').dataset.mode !== mode
    const key = cursor.cleared ? '' : current(),
      down = preview?.down ?? cursor.down,
      up = preview?.up ?? cursor.up
    const active = down > 0 || up > 0,
      filtered = active || cursor.hideDefs
    if (!scope || scope.key !== key || scope.hide !== cursor.hideDefs) {
      scope = relationScope(f, index, key, cursor.hideDefs)
      scope.key = key
      scope.hide = cursor.hideDefs
    }
    projection = scope.view(down, up)
    const count = projection.index.children.size
    if (!preview) graphLog?.paint(run, f, index, { visible: count, filtered, mode })
    if (!preview || switched) {
      $('explorer').dataset.mode = mode
      put('pxToolbar', toolbar())
      put('pxStrip', activeClaims())
    }
    ranges.update({ key, code: key ? code(key) : '', max: scope.max, down, up, count })
    put('pxBody', mode === 'map' ? map() : tree.render({ view: projection, scope, cursor, key, down, up }))
    if (mode === 'map') {
      const multi = f.targets.length > 1
      const { accepted, total, refuted } = index.distribution
      let range =
        multi && f.receipt
          ? [
              receiptTitle(f.receipt),
              tr('已证 ', 'Proved ') + f.receipt.counts.proved + '/' + f.targets.length,
            ]
          : [accepted + ' / ' + total + ' ' + claimCountLabel(f)]
      if (refuted) {
        const verdicts = []
        if (f.refuted) verdicts.push(tr('已证伪目标 ', 'Refuted targets ') + f.refuted)
        if (refuted > f.refuted)
          verdicts.push(tr('已证伪子项 ', 'Refuted subclaims ') + (refuted - f.refuted))
        range = accepted ? range.concat(verdicts) : verdicts
      } else if (f.refutationReview) {
        range = [tr('证伪交付待复核', 'Refutation delivery needs review')]
      }
      put(
        'mapRange',
        `<span class="count">${metaLine(range)}</span>` +
          (multi && f.receipt && f.evidence && !filtered
            ? `<span class="mapSubset">${tr('未完成目标的依赖', 'Open target dependencies ')}${claimCountLabel(f)} ${f.evidence.proved}/${f.evidence.total}</span>`
            : '') +
          (filtered && count !== index.children.size
            ? `<span class="mapSubset">${count} / ${index.children.size} ${tr('节点', 'nodes')}</span>`
            : '') +
          (projection.index.checks.size
            ? `<span class="viaKey checkKey" title="${tr('反例检验', 'Counterexample check')}">${tr('反例检验', 'Counterexample')}</span>`
            : '') +
          (projection.via.size ? `<span class="viaKey">${tr('经定义', 'Via definition')}</span>` : ''),
      )
      $('mapRange').classList.toggle('filtered', filtered)
      const filter = [active ? key : '', down, up, +cursor.hideDefs].join('|')
      if (!preview && cursor.inspected && !projection.index.children.has(cursor.inspected))
        cursor.inspected = ''
      drawMap(
        key,
        projection.index,
        mapTip,
        { ...projection, filter, preview: !!preview, inspected: cursor.inspected },
        cursor.camera,
      )
      cursor.camera = null
    } else {
      const reading = active && detailKey()
      for (const row of stage.querySelectorAll('.otRow'))
        row.classList.toggle('isReading', row.dataset.anchor === reading)
    }
    if (!preview && !f.historical && run.reference_scope === 'snapshot' && !f.integrity && f.active)
      picture = { body: $('pxBody'), cursor, run }
    if (!preview) drawPopup()
    for (const [name, y] of prior) {
      const el = stage.querySelector('[data-scroll="' + name + '"]')
      if (el) el.scrollTop = y
    }
    const area = stage.querySelector('[data-scroll=reader]')
    if (area && !restore?.some(([name]) => name === 'reader')) {
      const match =
        anchor &&
        !anchor.isConnected &&
        area.querySelector('[data-anchor="' + CSS.escape(anchor.dataset.anchor) + '"]')
      if (match && top != null) area.scrollTop += match.getBoundingClientRect().top - top
      if (preview || restore) revealRow()
    }
    restore = null
    if (switched && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      $('pxBody').animate(
        [
          { opacity: 0.58, transform: 'translateY(3px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: 180, easing: 'ease-out' },
      )
    }
    if (focused?.tagName === 'BUTTON' && !focused.isConnected && document.activeElement === document.body) {
      if (meterOpen) {
        const meter = stage.querySelector('.claimMeterButton')
        if (meter) revealMeter(meter)
        return
      }
      const selector = Object.entries(focused.dataset)
        .map(
          ([k, v]) =>
            '[data-' + k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()) + '="' + CSS.escape(v) + '"]',
        )
        .join('')
      const button = selector && stage.querySelector(selector)
      if (button) button.focus({ preventScroll: true })
    }
  }
  function popupView(kind) {
    if (kind && kind !== 'activity') stopFollowing()
    popup = kind === popup ? '' : kind
    draw()
    $('pxResults').scrollTop = 0
  }
  function handle(b) {
    const { px: action, pxGo: dest, path, k, mapKey } = b.dataset
    if (!cursor || b.closest?.('#pxRanges')) return false
    if (mapKey) {
      // Selection has no double-click deadline. A pin owns the scope, even
      // when a different node is selected inside it.
      if (detailKey() || (!cursor.cleared && mapKey === (cursor.inspected || current()))) {
        show(mapKey, { keepTrail: !!detailKey() })
      } else {
        select(mapKey)
        draw()
        writeURL()
      }
      return true
    }
    if (dest) {
      show(dest, { path: path?.split('/') })
      return true
    }
    if (!action) return false
    entered = true
    if (action === 'search') {
      showClaims()
      return true
    }
    if (Object.hasOwn(titles, action)) {
      popupView(action)
      return true
    }
    if (action === 'dismiss') {
      const old = popup
      popupView('')
      stage.querySelector('[data-px="' + old + '"]')?.focus({ preventScroll: true })
      return true
    }
    if (action !== 'follow') following = false
    if (action === 'definitions') {
      move({ ...cursor, hideDefs: !cursor.hideDefs, treeTop: null, savedMap: null })
      try {
        localStorage.setItem('tenon.hideDefs.' + run.id, String(+cursor.hideDefs))
      } catch {}
    } else if (action === 'mode') {
      if (k === cursor.mode) return true
      const next = { ...cursor, mode: k }
      if (k === 'outline') next.savedMap = mapCamera()
      else {
        next.treeTop = stage.querySelector('[data-scroll=reader]')?.scrollTop
        next.camera = cursor.savedMap
      }
      move(next)
      if (k === 'outline' && next.treeTop != null) restore = [['reader', next.treeTop]]
    } else if (action === 'back') traverse(history, future)
    else if (action === 'next') traverse(future, history)
    else if (action === 'fold') toggle(cursor.folds, k)
    else if (action === 'clear') {
      baseline = f.events.at(-1)?.id || 0
      popup = ''
    } else if (action === 'follow') {
      following = !following
      popup = ''
      if (following && f.inFlight.length) select(f.inFlight[0].key, null, false)
    } else return false
    draw()
    writeURL()
    return true
  }
  function locate(k) {
    if (!cursor || !valid(k)) return
    if (pinned()) return show(k)
    select(k)
    draw()
    writeURL()
  }
  stage.addEventListener('click', (e) => {
    if (
      e.target.closest('.proofOutline') &&
      !e.target.closest('button,.otRow,.otEdge,a,summary') &&
      !window.getSelection()?.toString()
    )
      dismissSelection()
  })
  document.addEventListener('pointerdown', (e) => {
    if (e.target.closest('#pxBody')) entered = true
    if (popup && e.target.closest('.claimMeter')) popupView('')
    if (popup && $('explorer') && !e.target.closest('#pxPopover,#pxToolbar')) popupView('')
  })
  document.addEventListener(
    'keydown',
    (e) => {
      if (!$('explorer') || document.querySelector('dialog[open]')) return
      if (e.defaultPrevented || e.target.closest('#pxRanges')) return
      if (e.key === 'Escape' && popup) {
        handle({ dataset: { px: 'dismiss' } })
        e.preventDefault()
        e.stopImmediatePropagation()
      } else if (
        e.key === '/' &&
        !e.target.closest('input,textarea,[contenteditable]') &&
        !e.ctrlKey &&
        !e.metaKey
      ) {
        e.preventDefault()
        showClaims()
      }
    },
    true,
  )
  function stopFollowing() {
    if (!$('explorer')) return
    entered = true
    if (following) {
      following = false
      put('pxToolbar', toolbar())
    }
  }
  stage.addEventListener(
    'wheel',
    (e) => {
      if (e.target.closest('#pxBody')) stopFollowing()
    },
    { passive: true },
  )
  stage.addEventListener(
    'touchmove',
    (e) => {
      if (!e.target.closest('.claimMeter')) stopFollowing()
    },
    { passive: true },
  )
  return {
    shell,
    prepare,
    draw,
    handle,
    locate,
    select,
    write,
    stopFollowing,
    indexFor: (frame) => (frame === f && index) || proofIndex(frame),
    clearMap: dismissSelection,
    capture: () =>
      cursor && previous === run?.id
        ? {
            mode: cursor.mode,
            object: cursor.cleared ? '' : current(),
            up: cursor.up,
            down: cursor.down,
            hideDefs: cursor.hideDefs,
            highlight: !cursor.cleared,
          }
        : null,
    bookmark: () =>
      cursor && {
        camera: cursor.mode === 'map' ? mapCamera() : cursor.savedMap,
        treeTop: stage.querySelector('[data-scroll=reader]')?.scrollTop ?? cursor.treeTop,
        folds: new Set(cursor.folds),
      },
    restoreView: (params, place) => {
      initial = params
      resuming = place
      previous = null
    },
    selecting: () => entered && cursor && !following,
  }
}
