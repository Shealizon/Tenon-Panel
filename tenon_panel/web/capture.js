import { t } from './i18n.js'

// Rasterize the *current* viewport synchronously, before showing the card.
// Never serialize DOM, copy input values, read media or draw app canvases.
// Capture both views synchronously. The private version draws only known labels.
// Editable values, account/credential panels and media stay out of both canvases.
const labels = new Set(
  (
    'Tenon 反馈 我的反馈 新建反馈 引用 返回 设置 新建项目 导入 文件 保存 提交 取消 关闭 项目 项目集 首页 ' +
    '搜索 搜索结论 搜索反馈 运行日志 日志 命题库 文献库 任务 详情 概览 待核验 已证伪 已验收 待证明 已证明 排队 等待 暂停 已暂停 模型 ' +
    '运行中 继续运行 运行 运行失败 已完成 总览 结果 证明图 证明树 原文 历史 实时 通用 外观 连接 账户 偏好 对话 新建对话 历史对话 ' +
    'Lean Feedback Settings Search Logs Library Projects Claims Overview Source Graph Model Running Project ' +
    'Save Cancel Close Preferences Results Continue Pause Submit Back'
  ).split(' '),
)
const clear = (c) => !c || c === 'transparent' || c === 'rgba(0, 0, 0, 0)' || c === 'none'
const privateBox =
  'input, textarea, select, img, video, canvas, object, iframe, embed, [contenteditable=true], math, .katex, pre, code'
const dialogs = 'dialog[open],:popover-open'
const onScreen = (r) => r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight
const hasBox = (r) => r.width > 0 && r.height > 0 && onScreen(r)
const round = (v) => Math.round(v * 100) / 100
export const fit = (width, height) =>
  Math.min(1, 2048 / width, 2048 / height, Math.sqrt(2500000 / (width * height)))
export function panelPicture(details = false) {
  const canvas = document.createElement('canvas')
  const ratio = fit(innerWidth, innerHeight)
  canvas.width = Math.max(1, Math.floor(innerWidth * ratio))
  canvas.height = Math.max(1, Math.floor(innerHeight * ratio))
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) return null
  ctx.scale(ratio, ratio)
  ctx.fillStyle = getComputedStyle(document.documentElement).colorScheme === 'dark' ? '#1b1e25' : '#fff'
  ctx.fillRect(0, 0, innerWidth, innerHeight)
  function box(r, radius = 0, inset = 0) {
    const w = Math.max(0, r.width - 2 * inset),
      h = Math.max(0, r.height - 2 * inset)
    ctx.beginPath()
    ctx.roundRect(r.x + inset, r.y + inset, w, h, Math.min(w / 2, h / 2, radius))
  }
  function mask(r, style, line = false) {
    ctx.save()
    ctx.globalAlpha *= line ? 0.21 : 0.14
    ctx.fillStyle = style.color
    const h = line ? Math.max(3, Math.floor(r.height * 0.52)) : r.height
    box({ x: r.x, y: r.y + (r.height - h) / 2, width: r.width, height: h }, line ? 2 : 5)
    ctx.fill()
    ctx.restore()
  }
  const range = new Range()
  // Use the browser's actual line fragments, including soft wraps. Never
  // paint text outside the fragment or the ancestor's clipping rectangle.
  function lineText(node, style, start, end, depth = 0) {
    if (start >= end || depth > 20) return
    range.setStart(node, start)
    range.setEnd(node, end)
    const rects = Array.from(range.getClientRects())
    if (!rects.some(hasBox)) return
    if (rects.length > 1 && end - start > 1) {
      let mid = (start + end) >> 1
      if (mid > start && /[\uDC00-\uDFFF]/.test(node.data[mid])) mid--
      if (mid > start) {
        lineText(node, style, start, mid, depth + 1)
        lineText(node, style, mid, end, depth + 1)
        return
      }
    }
    const r = rects[0]
    ctx.save()
    ctx.beginPath()
    ctx.rect(r.x, r.y, r.width, r.height)
    ctx.clip()
    ctx.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily
    ctx.fillStyle = style.color
    ctx.textBaseline = 'middle'
    ctx.fillText(node.data.slice(start, end), r.x, r.y + r.height / 2, r.width)
    ctx.restore()
  }
  function text(node, style, control) {
    if (!node.nodeValue.trim()) return
    if (
      details &&
      node.length < 16384 &&
      !node.parentElement.closest(
        '[data-private],.cnLogin,.cnAccount,.cnLocation,.cnScroll:is([data-page="edit"],[data-page="connections"]),.spaceError,[aria-hidden=true]',
      )
    )
      return lineText(node, style, 0, node.length)
    range.selectNodeContents(node)
    const rows = range.getClientRects()
    const label = control && rows.length === 1 && node.length <= 18 ? node.nodeValue.trim() : ''
    for (const r of rows)
      if (hasBox(r)) {
        if (!labels.has(label)) mask(r, style, true)
        else {
          ctx.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily
          ctx.textBaseline = 'middle'
          ctx.fillStyle = style.color
          ctx.fillText(label, r.x, r.y + r.height / 2, r.width)
        }
      }
  }
  function icon(el, r, style) {
    // App icon strokes and proof-graph paths only. Equations and user
    // content are covered before reaching this branch.
    if (
      !el.matches('svg[aria-hidden=true]') ||
      !(el.matches('.edges') || el.viewBox.baseVal.width === 24) ||
      el.closest('.chatBody, .statement, .fbDetail p')
    ) {
      mask(r, style)
      return
    }
    for (const path of el.querySelectorAll('path[d]')) {
      const matrix = path.getScreenCTM()
      if (!matrix) continue
      const css = getComputedStyle(path)
      if (css.display === 'none' || css.visibility === 'hidden') continue
      const outline = new Path2D(path.getAttribute('d'))
      ctx.save()
      ctx.transform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f)
      ctx.globalAlpha *= Number(css.opacity)
      if (!clear(css.fill) && !css.fill.startsWith('url')) {
        ctx.fillStyle = css.fill
        ctx.fill(outline)
      }
      if (!clear(css.stroke) && !css.stroke.startsWith('url')) {
        ctx.strokeStyle = css.stroke
        ctx.lineWidth = parseFloat(css.strokeWidth) || 1
        ctx.lineJoin = ctx.lineCap = 'round'
        ctx.stroke(outline)
      }
      ctx.restore()
    }
  }
  let visited = 0
  function paint(el, top = false, depth = 0) {
    if (depth > 100 || ++visited > 30000) throw Error('Frame too large')
    if (
      el.matches('[data-fb-private],script,style,link,template,noscript,head') ||
      (!top && el.matches(dialogs))
    )
      return
    const r = el.getBoundingClientRect()
    const style = getComputedStyle(el)
    if (style.display === 'none' || style.visibility !== 'visible' || +style.opacity === 0) return
    const clips =
      style.display !== 'contents' && style.overflowX !== 'visible' && style.overflowY !== 'visible'
    if (clips && !hasBox(r)) return
    ctx.save()
    ctx.globalAlpha *= Number(style.opacity)
    if (hasBox(r)) {
      const radius = parseFloat(style.borderTopLeftRadius) || 0
      box(r, radius)
      // Only paint computed color stops, never copy CSS images or URLs.
      if (!clear(style.backgroundColor) || el.matches('dialog[open]')) {
        ctx.fillStyle = clear(style.backgroundColor)
          ? style.getPropertyValue('--surface').trim() || '#fff'
          : style.backgroundColor
        ctx.fill()
      }
      const gradient = style.backgroundImage.match(
        /^linear-gradient\((to right, )?(rgba?\([^)]+\)) (\d+(?:\.\d+)?)px, (rgba?\([^)]+\)) \3px\)$/,
      )
      if (gradient) {
        ctx.save()
        ctx.clip()
        ctx.fillStyle = gradient[4]
        ctx.fillRect(r.x, r.y, r.width, r.height)
        ctx.fillStyle = gradient[2]
        ctx.fillRect(r.x, r.y, gradient[1] ? +gradient[3] : r.width, gradient[1] ? r.height : +gradient[3])
        ctx.restore()
      }
      const thickness = parseFloat(style.borderTopWidth)
      if (thickness > 0 && !clear(style.borderTopColor)) {
        box(r, radius, thickness / 2)
        ctx.lineWidth = thickness
        ctx.strokeStyle = style.borderTopColor
        ctx.stroke()
      }
      if (clips) {
        box(r, radius)
        ctx.clip()
      }
    }
    if (el.matches(privateBox) && !(details && el.matches('pre,code'))) {
      if (hasBox(r)) mask(r, style)
    } else if (el.localName === 'svg') {
      if (hasBox(r) || el.matches('.edges')) icon(el, r, style)
    } else {
      const control = el.matches(
        'button,h1,h2,h3,nav,summary,header,li[role=tab],label,.panelLink,button span,#home b',
      )
      const layers = []
      for (const node of el.childNodes) {
        if (node.nodeType === Node.TEXT_NODE) text(node, style, control)
        else if (node.nodeType === Node.ELEMENT_NODE) {
          const z = +getComputedStyle(node).zIndex
          if (z > 0) layers.push({ z, node })
          else paint(node, false, depth + 1)
        }
      }
      for (const item of layers.sort((a, b) => a.z - b.z)) paint(item.node, false, depth + 1)
    }
    ctx.restore()
  }
  paint(document.body)
  for (const el of document.querySelectorAll(dialogs)) {
    if (el.closest('[data-fb-private]')) continue
    if (el.matches('dialog:modal')) {
      ctx.fillStyle = 'rgba(19,28,43,.22)'
      ctx.fillRect(0, 0, innerWidth, innerHeight)
    }
    paint(el, true)
  }
  return canvas
}

const aliasSeed = crypto.getRandomValues(new Uint32Array(1))[0]
function alias(id) {
  if (!id) return ''
  let h = aliasSeed
  for (const c of String(id)) h = Math.imul(h ^ c.codePointAt(0), 16777619)
  return (h >>> 0).toString(16).padStart(8, '0')
}
const fixed = (v, values) => (values.includes(v) ? v : '')
const number = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : null)
function overlay() {
  const root = Array.from(document.querySelectorAll('dialog[open],:popover-open'))
    .filter((node) => !node.closest('[data-fb-private]'))
    .at(-1)
  if (!root) return ''
  return (
    fixed(root.id, [
      'pilotModal',
      'pilotHistory',
      'connections',
      'settings',
      'preview',
      'picker',
      'quotePopover',
      'projectModal',
      'startModal',
    ]) || 'dialog'
  )
}
export function capture(context, allowImage) {
  const trigger = new Date()
  const { scene, dialog, run, object, at, camera, graph, filters, trace, historical, connected } = context()
  const fb = document.body.hasAttribute('data-feedback-page')
  const build = document.documentElement.dataset.tenonBuild || ''
  const where = {
    scene: fb
      ? 'feedback'
      : fixed(scene, [
          'home',
          'tree',
          'result',
          'source',
          'goals',
          'setup',
          'plan',
          'status',
          'projects',
          'process',
          'team',
          'proof',
          'tasks',
        ]) || 'home',
    pane:
      fixed(dialog, [
        'journal',
        'history',
        'node',
        'pick',
        'claims',
        'library',
        'references',
        'project',
        'budget',
        'proof',
        'chat',
        'task',
        'source',
        'entity',
        'goal',
        'flow',
      ]) || undefined,
    overlay: overlay() || undefined,
    replay: !!historical,
    view: fixed(graph?.mode, ['map', 'tree', 'outline', 'list', 'graph', 'roadmap', 'reader']) || undefined,
    selected:
      alias(
        fb ? document.querySelector('.fbRow[aria-current=true]')?.dataset.issue : graph?.object || object,
      ) || undefined,
    scroll: [
      ...document.querySelectorAll(
        '#stage,#side,#sheetBody,#pilotMessages,[data-scroll],.fbDetail,.fbResults,dialog[open],dialog[open] *',
      ),
    ]
      .filter((el) => el.scrollTop && el.clientWidth)
      .slice(0, 6)
      .map((el) => Math.round(el.scrollTop)),
  }
  const state = run
    ? {
        project: alias(run.id),
        state:
          fixed(run.state, [
            'paused',
            'running',
            'failed',
            'blocked',
            'preparing',
            'completed',
            'succeeded',
            'stopped',
            'created',
            'ready',
            'pending',
            'finished',
            'review',
            'idle',
            'waiting',
            'cancelled',
          ]) || 'unknown',
        revision: number(run.revision),
        event: number(at ?? run.event_count ?? run.events?.at(-1)?.id),
        connected: !!connected,
      }
    : null
  const lens = {
    width: innerWidth,
    height: innerHeight,
    scale: round(window.visualViewport?.scale ?? 1),
    pixelRatio: round(devicePixelRatio),
    ...(camera ? { zoom: round(camera.zoom), pan: [round(camera.panX), round(camera.panY)] } : {}),
  }
  const depth = (n) => (n === Infinity ? 'all' : number(n))
  const conditions = graph
    ? {
        up: depth(graph.up),
        down: depth(graph.down),
        hideDefs: !!graph.hideDefs,
        highlight: !!graph.highlight,
      }
    : {
        search: Array.from(document.querySelectorAll('input[type=search]')).some(
          (el) => el.offsetWidth && el.value.length,
        ),
        ...filters,
      }
  if (fb) {
    conditions.search = !!document.querySelector('#feedbackPage input[type=search]')?.value.length
    conditions.options = Array.from(
      document.querySelectorAll('#feedbackPage .fbTools select'),
      (el) => el.selectedIndex,
    )
  }
  let image = null,
    redacted = null
  if (allowImage)
    try {
      redacted = panelPicture()
      if (redacted) image = panelPicture(true)
    } catch {
      /* Keep field-level evidence even without a drawing context. */
    }
  const fields = [
    ['time', t('时间', 'Time'), trigger.toISOString()],
    ['page', t('页面', 'Page'), where],
    ['filters', t('筛选', 'Filters'), conditions],
    ['window', t('窗口', 'Viewport'), lens],
    ['build', t('界面版本', 'UI build'), /^[0-9a-f]{20}(-t)?$/.test(build) ? build : 'local'],
    ...(state ? [['run', t('运行状态', 'Run state'), state]] : []),
    ...(trace ? [['graph', t('节点变化记录', 'Graph changes'), trace]] : []),
  ].map(([name, label, value]) => ({
    name,
    label,
    value: typeof value === 'string' ? value : JSON.stringify(value),
    include: true,
  }))
  return {
    id: 'capture-' + crypto.getRandomValues(new Uint32Array(4)).join('-'),
    time: trigger,
    image,
    redacted: image ? redacted : null,
    fields,
    marks: [],
    delay: image ? Date.now() - trigger.getTime() : null,
    allowImage,
  }
}
