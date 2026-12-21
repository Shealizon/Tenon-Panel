import { runModes } from './model.js'

const phases = {
  queued: '排队',
  thinking: '思考',
  writing: '生成回复',
  web_search: '检索公开资料',
  paper_fetch: '获取论文',
  draft: '整理委托',
}

function clock(seconds) {
  const pad = (n) => String(n).padStart(2, '0')
  return pad(Math.floor(seconds / 60)) + ':' + pad(seconds % 60)
}

function process(steps, ic) {
  if (!steps) return ''
  const duration = (ms) => (ms < 1000 ? (ms || '&lt;1') + ' ms' : (ms / 1000).toFixed(1) + ' 秒')
  const total = steps.reduce((n, [, ms]) => n + ms, 0)
  const rows = steps
    .map(([kind, ms]) => `<li><span>${phases[kind]}</span><time>${duration(ms)}</time></li>`)
    .join('')
  return `<details class="pilotProcess"><summary>处理过程 <time>${duration(total)}</time>${ic('next', 13)}</summary><ol>${rows}</ol></details>`
}

// Keep the original chat renderer, including equation enlargement and code formatting.
// Only the two papers selected for this replay are linked.
export function introduction(intro, ic, esc, render) {
  const body = (text) =>
    render(text.replace(/arXiv:(2502\.17655|2601\.14411(?:v2)?)/g, '[arXiv:$1](https://arxiv.org/abs/$1)'))
  const options = (message) =>
    !message.options
      ? ''
      : `<ul class="introOptions">${message.options
          .map((option, i) => `<li>${i === 0 ? ic('tick', 15) : ''}${esc(option)}</li>`)
          .join('')}</ul>`
  const proposal = (message) => {
    if (!message.mode) return ''
    const mode = runModes[message.mode].label
    if (message.revised)
      return `<div class="introMode">${message.confirmed ? ic('tick', 16) + ' 已确认并创建项目' : '切换到' + mode + '模式'}</div>`
    return `<details class="pilotProposal">
      <summary>查看初始证明委托 ${ic('next', 14)}</summary>
      <div class="chatBody"><strong>${esc(intro.title)}</strong>${body(intro.problem)}</div>
      <small>Lean ${esc(intro.toolchain)} · mathlib · ${mode}模式 · 模型并发 ${intro.agents}</small>
      </details>`
  }
  const messages = intro.messages
    .map((message) => {
      const user = message.role === 'user'
      const stamp = `<small class="introStamp">${user ? '研究者' : 'Pilot'}<time>${clock(message.seconds)}</time></small>`
      const content = `<div class="chatBody">${body(message.text || '已更新委托。')}</div>`
      return user
        ? `<article class="userLine">${stamp}${content}</article>`
        : `<article class="ownerLine">${ic('chat', 17)}<div>${stamp}${process(message.steps, ic)}${content}${options(message)}${proposal(message)}</div></article>`
    })
    .join('')
  return `<div id="ownerList">
    <div class="introNote">从首次提问计时。检索回复节选与三维证明有关的内容。</div>
    <div id="ownerHistory">${messages}</div>
    <div class="introActions">
      <button class="primary" data-action="restart">${ic('play', 15)}开始证明回放</button>
      <button class="secondary" data-action="tour">${ic('fast', 16)}速览关键事件</button>
    </div>
  </div>`
}
