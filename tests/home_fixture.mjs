// Stub every request. The panel is the shipped document, with no backend,
// project, network, credential or model.
import { readFileSync } from 'node:fs'
export async function homeFixture(page, { messages = [], capabilities = {}, api = () => undefined } = {}) {
  const settings = { model: 'astra', model_override: null, access: 'confirm', calls: 0, tokens: 0 }
  const requests = []
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(5200)
  await page.route('**/*', async (route) => {
    const request = route.request(),
      uri = new URL(request.url()),
      path = uri.pathname
    if (uri.hostname !== 'tenon.test') return route.abort()
    if (path.startsWith('/api/')) {
      const data = request.method() === 'POST' ? request.postDataJSON() : null
      requests.push({ path, data })
      const extra = await api(path, data, route)
      if (extra === false) return
      const json = (obj) => route.fulfill({ json: obj })
      if (extra !== undefined) return json(extra)
      if (path === '/api/capabilities')
        return json({
          workspace: true,
          interactive: true,
          connections: true,
          prefs: { max_agents: 4, lean_slots: 2, max_turns: 60 },
          choices: [],
          ...capabilities,
        })
      if (path === '/api/pilot')
        return json({ thread: { id: 'new' }, messages, status: 'idle', settings, tasks: [], error: '' })
      if (path === '/api/runs' || path === '/api/me/feedback') return json([])
      if (path === '/api/presets') return json({ presets: [], current: null })
      if (path === '/api/connections')
        return json({ active: 'codex', connections: [], version: 1, codex_login: 'signed-out', choices: [] })
      return json({})
    }
    const file = path === '/' ? 'index.html' : path.slice(1)
    if (!/^[\w./-]+$/.test(file) || file.includes('..')) return route.abort()
    try {
      return route.fulfill({
        contentType: {
          html: 'text/html',
          js: 'text/javascript',
          mjs: 'text/javascript',
          css: 'text/css',
          svg: 'image/svg+xml',
          woff2: 'font/woff2',
          png: 'image/png',
        }[file.split('.').at(-1)],
        body: readFileSync(new URL('../tenon_panel/web/' + file, import.meta.url)),
      })
    } catch {
      return route.fulfill({ status: 404, body: '' })
    }
  })
  return { requests, errors }
}
