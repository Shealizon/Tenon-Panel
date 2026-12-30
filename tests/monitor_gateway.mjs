// Real HTTP content decoding, fully synthetic local snapshots. No project or remote requests.
import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { gzipSync, zstdCompressSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { run, parallel } from './monitor_timeline.mjs'
const sample = {
  ...run,
  id: 'sample',
  created: run.events[0].time,
  revision: 1,
  delivery: null,
  state: 'running',
  events: run.events.slice(0, parallel),
  event_count: parallel,
}
const body = Buffer.from(JSON.stringify(sample))
const digest = createHash('sha256').update(body).digest('hex')
const plain = '"' + digest + '"'
const browser = await chromium.launch()
const original = process.argv.includes('--original')
let mode, encoding, wire, requests
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname
  const reply = (status, headers = {}, data = '') => {
    res.writeHead(status, { 'cache-control': 'private, no-cache', ...headers })
    res.end(data)
  }
  const json = { 'content-type': 'application/json' }
  if (path === '/api/runs')
    return reply(200, json, JSON.stringify([{ id: sample.id, state: sample.state, goal: sample.goal }]))
  if (path === '/api/runs/sample') {
    const sent = req.headers['if-none-match']
    requests.push(sent || 'full')
    if (mode === 'fail') return reply(503, json, '{}')
    if (sent) {
      const tag =
        mode === 'wrong'
          ? '"' + '0'.repeat(64) + '"'
          : mode === 'same'
            ? wire
            : mode === 'swapped'
              ? '"' + digest + '-gzip"'
              : plain
      return reply(304, { etag: tag })
    }
    let data = body,
      headers = { ...json, etag: wire }
    if (encoding !== 'identity') {
      headers['content-encoding'] = encoding
      data = encoding === 'gzip' ? gzipSync(body) : zstdCompressSync(body)
    }
    return reply(200, headers, data)
  }
  if (path.startsWith('/api/')) return reply(200, json, '{}')
  const file = path === '/' ? 'index.html' : path.slice(1)
  if (!/^[a-zA-Z0-9_]+\.(html|css|js|svg)$/.test(file)) return reply(404)
  const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' }
  try {
    const data = readFileSync(new URL('../tenon_panel/web/' + file, import.meta.url))
    return reply(200, { 'content-type': mime[file.split('.').at(-1)] + '; charset=utf-8' }, data)
  } catch {
    return reply(404)
  }
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const origin = 'http://127.0.0.1:' + server.address().port
try {
  for (const [enc, suffix] of [
    ['zstd', 'zstd'],
    ['gzip', 'gzip'],
    ['identity', ''],
    ['identity', 'zstd'],
    ['gzip', 'zstd'],
  ]) {
    if (original && enc !== suffix) continue
    const p = await browser.newPage({ serviceWorkers: 'block' })
    p.setDefaultTimeout(4500)
    const errors = []
    p.on('pageerror', (x) => errors.push(x.message))
    await p.route('**/*', (r) => (new URL(r.request().url()).origin === origin ? r.continue() : r.abort()))
    await p.clock.install({ time: new Date('2026-01-01T01:02:00Z') })
    await p.clock.pauseAt(new Date('2026-01-01T01:02:10Z'))
    encoding = enc
    requests = []
    mode = 'plain'
    wire = '"' + digest + (suffix ? '-' + suffix : '') + '"'
    await p.goto(origin + '/?run=sample&lang=zh-CN')
    await p.locator('.branch[data-node=a][data-verdict=proving]').waitFor()
    const off = () => p.locator('#alert [data-action="retry"]').isVisible()
    const tick = async () => {
      const done = p.waitForResponse((r) => r.url().includes('/api/runs/sample'))
      await p.clock.fastForward(1100)
      const res = await done
      await res.finished()
      await p.waitForTimeout(65)
      return [res.status(), await off()]
    }
    const fail = original || (enc !== suffix && !!suffix)
    const states = [[200, await off()]]
    for (let i = 0; i < 4; i++) states.push(await tick())
    console.log(enc, suffix || 'bare', states.map(([n, x]) => n + (x ? '/alert' : '/ok')).join(' '))
    assert.deepEqual(
      states,
      fail
        ? [
            [200, false],
            [304, true],
            [200, false],
            [304, true],
            [200, false],
          ]
        : [[200, false], ...[1, 2, 3, 4].map(() => [304, false])],
    )
    assert.deepEqual(requests, fail ? ['full', wire, 'full', wire, 'full'] : ['full', wire, wire, wire, wire])
    if (!fail) {
      mode = 'same'
      assert.deepEqual(await tick(), [304, false])
      if (enc === 'zstd') {
        mode = 'swapped'
        assert.deepEqual(await tick(), [304, true])
        assert.deepEqual(await tick(), [200, false])
      }
      mode = 'wrong'
      assert.deepEqual(await tick(), [304, true])
      assert.deepEqual(await tick(), [200, false])
      mode = 'fail'
      assert.deepEqual(await tick(), [503, true])
      mode = 'plain'
      assert.deepEqual(await tick(), [200, false])
      console.log('  same tag OK, mismatched validators rejected, 503 reported, full recovery OK')
    }
    assert.deepEqual(errors, [])
    await p.close()
  }
} finally {
  await browser.close()
  server.close()
}
