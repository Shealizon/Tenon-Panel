// Opt-in, isolated Chromium observer. No content, URLs or project IDs in the log.
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'

// RSS alone can fall when macOS compresses a growing renderer.
const footprint = `import ctypes as c, sys
buf = (c.c_uint64 * 14)()  # rusage_info_v0, ri_phys_footprint
if c.CDLL('/usr/lib/libproc.dylib').proc_pid_rusage(int(sys.argv[1]), 0, c.byref(buf)) == 0:
    print(buf[9])`
const mib = (n) => Math.round((n / 1048576) * 10) / 10
export async function sampler(browser, page) {
  const host = await browser.newBrowserCDPSession()
  const tab = await page.context().newCDPSession(page)
  await tab.send('Performance.enable')
  let reads = 0,
    unchanged = 0
  page.on('response', (r) => {
    if (new URL(r.url()).pathname.startsWith('/api/')) {
      reads++
      if (r.status() === 304) unchanged++
    }
  })
  return async () => {
    await tab.send('HeapProfiler.collectGarbage')
    const heap = await tab.send('Runtime.getHeapUsage')
    const { nodes, documents, jsEventListeners } = await tab.send('Memory.getDOMCounters')
    const metrics = await tab.send('Performance.getMetrics')
    const tasks = metrics.metrics.find((m) => m.name === 'TaskDuration').value
    const { processInfo } = await host.send('SystemInfo.getProcessInfo')
    const renderer = processInfo.filter((p) => p.type === 'renderer').sort((a, b) => b.cpuTime - a.cpuTime)[0]
    const { id: pid, cpuTime } = renderer
    const rss = Number(execFileSync('ps', ['-o', 'rss=', '-p', String(pid)]))
    const bytes =
      process.platform === 'darwin'
        ? Number(execFileSync(process.env.PYTHON || 'python3', ['-c', footprint, String(pid)]))
        : 0
    const state = await page.evaluate(() => ({
      hidden: document.hidden,
      animations: document.getAnimations().filter((a) => a.playState === 'running').length,
    }))
    return {
      time: new Date().toISOString(),
      pid,
      ...state,
      reads,
      unchanged,
      cpuMs: Math.round(1000 * cpuTime),
      taskMs: Math.round(1000 * tasks),
      rssMiB: mib(rss * 1024),
      footprintMiB: bytes ? mib(bytes) : null,
      heapMiB: mib(heap.usedSize),
      nodes,
      documents,
      jsEventListeners,
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [address, seconds = '1800', interval = '30'] = process.argv.slice(2)
  const url = new URL(address)
  if (
    url.protocol !== 'http:' ||
    url.hostname !== '127.0.0.1' ||
    url.pathname !== '/' ||
    url.username ||
    url.password ||
    ![seconds, interval].every((n) => Number.isSafeInteger(+n) && +n > 0 && +n <= 86400)
  )
    throw Error('需要本机面板地址和 1–86400 秒的采样参数')
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' })
    await page.route('**/*', (r) =>
      r.request().method() === 'GET' && new URL(r.request().url()).origin === url.origin
        ? r.continue()
        : r.abort(),
    )
    const sample = await sampler(browser, page)
    await page.goto(url.href)
    await page.waitForSelector('body[data-page]')
    const end = Date.now() + seconds * 1000
    let base
    for (;;) {
      const row = await sample()
      if (!base || base.pid !== row.pid) base = row
      const memory = row.footprintMiB ?? row.rssMiB
      if (memory - (base.footprintMiB ?? base.rssMiB) > 256) row.growth = true
      console.log(JSON.stringify(row))
      if (Date.now() >= end || memory >= 1024) break
      await page.waitForTimeout(Math.min(interval * 1000, end - Date.now()))
    }
  } finally {
    await browser.close()
  }
}
