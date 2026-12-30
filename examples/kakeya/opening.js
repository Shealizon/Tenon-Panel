import { t } from './i18n.js?v=0.23.1-r1'
import { localizedIntro } from './intro-en.js?v=0.23.1-r1'

// Negative IDs belong to the Pilot thread. Project event IDs stay unchanged.
export function openingMoments(intro) {
  const frames = []
  // Playback duration and event offsets must match the Chinese recording even
  // when the translation contains more characters.
  const messages = intro.messages
  const display = localizedIntro(intro).messages
  const add = (key, label, kind, index, shown, ms, dwell, extra) =>
    frames.push({ key, label, kind, index, shown, ms, dwell, ...extra })
  const send = (i, name, label) => {
    const m = messages[i]
    const duration = 145 * Array.from(m.text).length + 300
    add(name + '-input', label, 'typing', i, i, m.ms - duration, duration)
    add(name, t('发送「' + m.text + '」', 'Send “' + display[i].text + '”'), 'sent', i, i + 1, m.ms, 1000)
  }
  const activity = (i, name) => {
    const m = messages[i]
    let ms = m.ms - m.steps.reduce((sum, [, duration]) => sum + duration, 0)
    const labels = {
      thinking: t('Pilot 思考', 'Pilot is thinking'),
      writing: t('生成回复', 'Writing the reply'),
      web_search: t('检索公开资料', 'Searching public sources'),
      paper_fetch: t('获取论文原稿', 'Retrieving the paper’s TeX source'),
      draft: t('整理证明委托', 'Drafting the proof task'),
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
  add('home', t('研究主界面', 'Research home'), 'home', 0, 0, -3200, 1350)
  send(0, 'search', t('输入检索问题', 'Type the search question'))
  activity(1, 'research')
  add('answer', t('查看检索结果', 'Read the search results'), 'reply', 1, 2, messages[1].ms, 4250)
  send(2, 'request', t('输入形式化请求', 'Request a formal proof'))
  activity(3, 'scope')
  add('options', t('选择形式化范围', 'Choose the scope of the proof'), 'reply', 3, 4, messages[3].ms, 2550)
  add(
    'choice',
    t('选中三维完整证明', 'Select the full proof in three dimensions'),
    'select',
    4,
    4,
    messages[4].ms - 900,
    950,
  )
  add('submit', t('提交所选版本', 'Submit the selection'), 'sent', 4, 5, messages[4].ms, 1150)
  activity(5, 'paper')
  add('draft', t('检查初始委托', 'Review the initial task'), 'draft', 5, 6, messages[5].ms, 4800)
  add('mode', t('切换到效率模式', 'Switch to fast mode'), 'revise', 6, 7, messages[6].ms, 2300)
  add('save', t('保存最终委托', 'Save the revised task'), 'revise', 7, 8, messages[7].ms, 1750)
  add('confirm', t('确认并启动', 'Confirm and run'), 'confirm', 7, 8, intro.createdMs - 850, 1050)
  add('created', t('项目已创建', 'Project created'), 'created', 7, 8, intro.createdMs, 1300)
  return frames.map((frame, i) => ({ ...frame, id: i - frames.length }))
}

export function openingFrame(intro, mark, offset) {
  const ratio = Math.min(1, Math.max(0, Math.floor(offset) / mark.dwell))
  const frame = {
    ...mark,
    elapsed: Math.floor((mark.duration ?? (mark.kind === 'typing' ? mark.dwell : 0)) * ratio),
  }
  const message = localizedIntro(intro).messages[mark.index]
  if (mark.kind === 'typing' || mark.kind === 'writing') {
    const chars = Array.from(message.text)
    // A short hold before sending leaves the complete prompt visible.
    const length = Math.min(chars.length, 1 + Math.floor(chars.length * ratio * 1.14))
    frame.text = chars.slice(0, length).join('')
  }
  if (mark.active === 'draft') frame.text = message.text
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
