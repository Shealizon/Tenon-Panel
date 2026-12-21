// Negative IDs belong to the Pilot thread. Project event IDs stay unchanged.
export function openingMoments(intro) {
  const frames = []
  const messages = intro.messages
  const add = (key, label, kind, index, shown, ms, dwell, extra) =>
    frames.push({ key, label, kind, index, shown, ms, dwell, ...extra })
  const send = (i, name, label) => {
    const m = messages[i]
    const duration = 145 * Array.from(m.text).length + 300
    add(name + '-input', label, 'typing', i, i, m.ms - duration, duration)
    add(name, '发送「' + m.text + '」', 'sent', i, i + 1, m.ms, 1000)
  }
  const activity = (i, name) => {
    const m = messages[i]
    let ms = m.ms - m.steps.reduce((sum, [, duration]) => sum + duration, 0)
    const labels = {
      thinking: 'Pilot 思考',
      writing: '生成回复',
      web_search: '检索公开资料',
      paper_fetch: '获取论文原稿',
      draft: '整理证明委托',
    }
    for (const [step, [active, duration]] of m.steps.entries()) {
      // Sub-frame queue entries remain in the recorded activity log.
      if (active !== 'queued') {
        const kind = active === 'writing' ? 'writing' : 'thinking'
        const dwell =
          kind === 'writing'
            ? Math.min(duration, 1700 + m.text.length * 10)
            : Math.max(550, Math.min(2600, duration * 0.45))
        add(name + '-' + step, labels[active], kind, i, i, ms, dwell, { active, duration, step })
      }
      ms += duration
    }
  }
  // The first stored time is the first send. No keystroke timestamps were recorded.
  add('home', '研究主界面', 'home', 0, 0, -3200, 1350)
  send(0, 'search', '输入检索问题')
  activity(1, 'research')
  add('answer', '查看检索结果', 'reply', 1, 2, messages[1].ms, 4250)
  send(2, 'request', '输入形式化请求')
  activity(3, 'scope')
  add('options', '选择形式化范围', 'reply', 3, 4, messages[3].ms, 2550)
  add('choice', '选中三维完整证明', 'select', 4, 4, messages[4].ms - 900, 950)
  add('submit', '提交所选版本', 'sent', 4, 5, messages[4].ms, 1150)
  activity(5, 'paper')
  add('draft', '检查初始委托', 'draft', 5, 6, messages[5].ms, 4800)
  add('mode', '切换到效率模式', 'revise', 6, 7, messages[6].ms, 2300)
  add('save', '保存最终委托', 'revise', 7, 8, messages[7].ms, 1750)
  add('confirm', '确认并启动', 'confirm', 7, 8, intro.createdMs - 850, 1050)
  add('created', '项目已创建', 'created', 7, 8, intro.createdMs, 1300)
  return frames.map((frame, i) => ({ ...frame, id: i - frames.length }))
}

export function openingFrame(intro, mark, offset) {
  const ratio = Math.min(1, Math.max(0, Math.floor(offset) / mark.dwell))
  const frame = {
    ...mark,
    elapsed: Math.floor((mark.duration ?? (mark.kind === 'typing' ? mark.dwell : 0)) * ratio),
  }
  if (mark.kind === 'typing' || mark.kind === 'writing') {
    const chars = Array.from(intro.messages[mark.index].text)
    // A short hold before sending leaves the complete prompt visible.
    const length = Math.min(chars.length, 1 + Math.floor(chars.length * ratio * 1.14))
    frame.text = chars.slice(0, length).join('')
  }
  if (mark.active === 'draft') frame.text = intro.messages[mark.index].text
  return frame
}

export function elapsedTime(ms) {
  const s = Math.max(0, Math.floor(ms / 1000))
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
    .map((v) => String(v).padStart(2, '0'))
    .join(':')
}

export function timelineTime(run, date) {
  return elapsedTime(Date.parse(date) - Date.parse(run.events[0].time) + run.intro.firstEventMs)
}

// Reserve enough track width to scrub the short exchange next to 41,677 proof stops.
// Every proof stop still has a distinct integer position, including keyboard navigation.
export function track(total, count) {
  const start = count ? Math.round((total - count) / 3) : 0
  return {
    start,
    max: start + total - count - 1,
    position: (i) => (i < count ? Math.round((i * start) / count) : start + i - count),
    index: (v) => (v < start ? Math.round((v * count) / start) : v - start + count),
  }
}
