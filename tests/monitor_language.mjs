// Exercise the default locale and browser translation without invoking a model.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const home = mkdtempSync(join(tmpdir(), 'tenon-language-'))
const proc = spawn(
  process.env.PYTHON || 'python3',
  [
    '-B',
    '-u',
    '-c',
    String.raw`
from pathlib import Path
import sys
from tenon_panel.server import listener
with listener(Path(sys.argv[1]),0,interactive=True) as server:
    print(server.server_port)
    server.serve_forever()
`,
    home,
  ],
  { cwd: new URL('../', import.meta.url), stdio: ['ignore', 'pipe', 'inherit'] },
)
let browser
try {
  const [port] = await once(proc.stdout, 'data')
  const url = 'http://127.0.0.1:' + port.toString().trim() + '/'
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  const p = await browser.newPage({ locale: 'zh-CN', reducedMotion: 'reduce' })
  p.setDefaultTimeout(8000)
  const errors = []
  p.on('pageerror', (err) => errors.push(err.message))
  p.on('request', (r) => {
    if (!r.url().startsWith(url)) errors.push(r.url())
  })
  await p.addInitScript(() => {
    window.translated = []
    window.Translator = {
      availability: async () => 'available',
      create: async () => ({
        translate: async (s) => {
          window.translated.push(s)
          return '<b>example</b>'
        },
      }),
    }
  })
  const locale = async (lang) => {
    await p.waitForSelector('#ownerText:enabled')
    assert.equal(await p.locator('html').getAttribute('lang'), lang)
  }
  await p.goto(url)
  await locale('en')
  assert.match(await p.locator('h1').innerText(), /research today/)
  for (const width of [320, 360, 375, 390, 425, 480, 535, 800, 821, 900, 1150, 1360]) {
    await p.setViewportSize({ width, height: 760 })
    assert.ok(
      await p.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          document.querySelector('#language').getBoundingClientRect().right <= innerWidth,
      ),
      'header at ' + width,
    )
  }
  const draft = '检查 `Demo.id` 的证明'
  await p.fill('#ownerText', draft)
  await p.click('#language')
  await locale('zh-CN')
  assert.equal(await p.inputValue('#ownerText'), draft)
  await p.goto(url)
  await locale('zh-CN')
  await p.goto(url + '?lang=en')
  await locale('en')
  assert.equal(await p.evaluate(() => localStorage.getItem('tenon.language')), 'zh-CN')
  await p.evaluate(() => {
    const el = document.createElement('article')
    el.id = 'sample'
    el.innerHTML =
      '<div data-translate>证明<code>theorem Demo.id</code>正确<button class="lookup">Demo.goal</button><span class="katex"><annotation encoding="application/x-tex">x^2</annotation></span></div>'
    document.querySelector('#stage').prepend(el)
  })
  const trigger = p.locator('#sample .translation button')
  await trigger.waitFor()
  assert.deepEqual(await p.evaluate(() => window.translated), [])
  await trigger.click()
  await p.waitForSelector('#sample .translation button:enabled')
  assert.deepEqual(await p.evaluate(() => window.translated), ['证明', '正确'])
  const output = await p.locator('#sample .translation div').innerText()
  assert.match(output, /theorem Demo\.id/)
  assert.match(output, /Demo\.goal/)
  assert.match(output, /\$x\^2\$/)
  assert.match(output, /<b>example<\/b>/)
  assert.equal(await p.locator('#sample .translation b').count(), 0)
  assert.equal(await p.locator('#sample code').innerText(), 'theorem Demo.id')
  await trigger.click()
  assert.ok(await p.locator('#sample .translation div').isHidden())
  await p.click('#language')
  await locale('zh-CN')
  await p.click('#language')
  await locale('en')
  await p.reload()
  await locale('en')
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  if (proc.exitCode == null) {
    proc.kill()
    await once(proc, 'exit')
  }
  rmSync(home, { recursive: true, force: true })
}
