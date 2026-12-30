// Exercise the actual bundled PDF renderer with two entirely synthetic pages.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { chromium, webkit } from 'playwright'
import { homeFixture } from './home_fixture.mjs'
const hash = (text) => createHash('sha256').update(text).digest('hex')
function fixturePDF() {
  const pages = ['Reading a chart', 'Comparing two series']
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [4 0 R 6 0 R] /Count 2 >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  for (let i = 0; i < pages.length; i++) {
    objects.push(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 480 610] /Resources << /Font << /F 3 0 R >> >> /Contents ' +
        (5 + 2 * i) +
        ' 0 R >>',
    )
    const ink = i ? '0.87 0.26 0.13' : '0.17 0.32 0.88'
    const stream =
      'BT /F 24 Tf 50 546 Td (' +
      pages[i] +
      ') Tj /F 14 Tf 0 -34 Td (y = a x + b) Tj ET\n' +
      'q 0.2 0.25 0.35 RG 1 w 54 430 m 54 195 l 414 195 l S ' +
      ink +
      ' rg ' +
      [103, 166, 85, 215, 174]
        .map((v, j) => 78 + j * 68 + ' 196 36 ' + (i ? 250 - v : v) + ' re f')
        .join(' ') +
      ' Q\nBT /F 13 Tf 54 155 Td (Figure ' +
      (i + 1) +
      '.   Samples by group) Tj ET\n'
    objects.push('<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream')
  }
  let doc = '%PDF-1.4\n'
  const offsets = []
  for (const [i, object] of objects.entries()) {
    offsets.push(String(doc.length).padStart(10, '0') + ' 00000 n \n')
    doc += i + 1 + ' 0 obj\n' + object + '\nendobj\n'
  }
  const count = objects.length + 1
  return Buffer.from(
    doc +
      'xref\n0 ' +
      count +
      '\n0000000000 65535 f \n' +
      offsets.join('') +
      'trailer\n<< /Size ' +
      count +
      ' /Root 1 0 R >>\nstartxref\n' +
      doc.length +
      '\n%%EOF\n',
  )
}
const pdf = fixturePDF()
const browser = process.env.TEST_WEBKIT
  ? await webkit.launch({ executablePath: process.env.WEBKIT_PATH })
  : await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
try {
  for (const lang of ['zh-CN', 'en']) {
    const zh = lang === 'zh-CN'
    const p = await browser.newPage({
      viewport: { width: zh ? 1040 : 350, height: 780 },
      reducedMotion: zh ? 'no-preference' : 'reduce',
    })
    const shot = async (name) => {
      if (process.env.SCREENSHOTS)
        await p.screenshot({
          animations: 'disabled',
          path: process.env.SCREENSHOTS + '/' + name + '-' + lang + '.png',
        })
    }
    const $ = (s) => p.locator(s)
    const contents = {
      pdf: '【PDF 第 1 页】\nFirst transcript.\n【PDF 第 2 页】\nSecond transcript.',
      tex: '\\documentclass{article}\nSource only.',
    }
    const paper = (v, legacy = false) => ({
      title: zh ? '分组样本的图表与比较' : 'Comparing grouped observations',
      arxiv: '2601.00042v' + v,
      url: 'https://arxiv.org/abs/2601.00042v' + v,
      authors: ['M. Lin', 'A. Chen'],
      files: ['tex', 'pdf'].map((format) => ({
        name: format === 'pdf' ? 'notes.pdf.txt' : 'notes.tex',
        format,
        key: hash(format + v),
        ...(legacy ? {} : { edition: hash('edition' + format + v) }),
      })),
    })
    const list = [paper(1), paper(2, true)]
    const messages = [
      {
        id: 1,
        time: 1747979192,
        role: 'user',
        text: zh ? '请比较两个版本。' : 'Compare both editions.',
        files: [{ name: 'sample.tex' }],
      },
      {
        id: 2,
        time: 1747979193,
        role: 'pilot',
        text: zh ? '可查看两个版本的原页。' : 'Both editions are available.',
        card: { type: 'research', papers: list },
      },
    ]
    let attached = false,
      attempt = 0,
      failPDF = '',
      hold,
      lock = false,
      stale,
      blockLookup = false
    const { requests, errors } = await homeFixture(p, {
      messages,
      capabilities: { connections: false },
      async api(path, data, route) {
        if (path === '/api/references' && data.action === 'attached') {
          assert.equal(data.run, '@library')
          assert.equal(data.thread, 'new')
          const added = data.items.map((f) => f.at === 1 || f.key === list[1].files[0].key || attached)
          if (blockLookup) {
            blockLookup = false
            await new Promise((resolve) => (stale = resolve))
          }
          return { added }
        }
        if (path === '/api/references' && data.action === 'attach') {
          assert.equal(data.at, 2)
          assert.equal(data.edition, list[0].files[0].edition)
          if (++attempt === 1) {
            await route.fulfill({ status: 409, json: { error: 'Retry' } })
            return false
          }
          if (lock) await new Promise((resolve) => (hold = resolve))
          attached = true
          return { id: 'doc1' }
        }
        if (path === '/api/pilot' && data.action === 'preview_file') {
          const f = list.flatMap((p) => p.files).find((f) => f.key === data.key)
          assert.equal(data.edition, f.edition)
          return {
            name: f.name,
            content: contents[f.format],
            ...(f.edition ? { origin: 'a'.repeat(32) } : {}),
          }
        }
        if (
          (path === '/api/references' && data.action === 'original') ||
          (path === '/api/pilot' && data.action === 'download_file')
        ) {
          if (data.action === 'original') {
            assert.equal(data.origin, 'a'.repeat(32))
            assert.equal(data.digest, hash(contents.pdf))
          } else {
            assert.equal(data.key, list[1].files[1].key)
            assert.equal(data.thread, 'new')
          }
          if (failPDF === 'missing') await route.fulfill({ status: 404, json: { error: 'Missing' } })
          else
            await route.fulfill({
              contentType: 'application/pdf',
              body: failPDF === 'invalid' ? Buffer.from('%PDF-1.4\ninvalid') : pdf,
            })
          return false
        }
      },
    })
    p.on('pageerror', (e) => console.log('page error', e.message))
    await p.goto('https://tenon.test/?scene=home&lang=' + lang)
    const cards = $('.researchPaper'),
      btn = cards.first().locator('[data-pilot=attachPaper]'),
      other = cards.last().locator('[data-pilot=attachPaper]')
    await $('.sentFile [data-added]').waitFor()
    assert.equal(await btn.isDisabled(), false)
    assert.equal(await other.isDisabled(), true)
    await btn.click()
    await p.waitForFunction(() => document.querySelector('#ownerError')?.innerText.includes('Retry'))
    assert.equal(await btn.isDisabled(), false)
    lock = true
    blockLookup = true
    await p.evaluate(() => window.dispatchEvent(new Event('focus')))
    await (async () => {
      for (let i = 0; !stale && i < 80; i++) await p.waitForTimeout(20)
      assert.ok(stale)
    })()
    await btn.evaluate((b) => {
      b.click()
      b.click()
    })
    for (let i = 0; !hold && i < 80; i++) await p.waitForTimeout(20)
    assert.ok(hold)
    assert.equal(await btn.isDisabled(), true)
    assert.equal(attempt, 2)
    hold()
    await cards.first().locator('[data-added]').waitFor()
    stale()
    await p.waitForLoadState('networkidle')
    assert.equal(await btn.isDisabled(), true)
    assert.equal(await btn.innerText(), zh ? '已添加' : 'Added')
    await p.reload()
    await cards.first().locator('[data-added]').waitFor()
    await shot('paper-status')
    attached = false
    await p.evaluate(() => window.dispatchEvent(new Event('focus')))
    await cards.first().locator('[data-pilot=attachPaper]:enabled').waitFor()
    assert.equal(await other.isDisabled(), true)
    await cards.first().locator('[data-pilot=paperRead][data-format=tex]').click()
    await $('#pilotModal[open] .pdfText').waitFor()
    assert.match(await $('#pilotModal .pdfText').innerText(), /\\documentclass/)
    await p.keyboard.press('Escape')
    const modal = $('.uploadPreview[open]')
    const readPDF = (target) => target.locator('[data-pilot=paperRead][data-format=pdf]').click()
    const canvas = (n) => modal.locator('.pdfPage[data-page="' + n + '"] canvas')
    async function ink(n) {
      await canvas(n).waitFor()
      await p.waitForFunction((n) => {
        const c = document.querySelector('.uploadPreview .pdfPage[data-page="' + n + '"] canvas')
        if (!c) return false
        const pixels = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
        let matches = 0
        for (let i = 0; i < pixels.length; i += 32) {
          if ((pixels[i + 2] - pixels[i]) * (n === 1 ? 1 : -1) > 100) matches++
        }
        return matches > 80
      }, n)
    }
    const close = async () => {
      await p.keyboard.press('Escape')
      await modal.waitFor({ state: 'hidden' })
    }
    await readPDF(cards.first())
    await ink(1)
    assert.equal(await modal.locator('.pdfPage').count(), 2)
    assert.equal(await modal.locator('pre').isVisible(), false)
    await shot('original-page')
    await modal.locator('[data-pdf=next]').click()
    await ink(2)
    await p.waitForFunction(() => document.querySelector('.uploadPreview .pdfTools input').value === '2')
    const width = await modal
      .locator('.pdfPage')
      .last()
      .evaluate((el) => el.clientWidth)
    await modal.locator('[data-pdf=plus]').click()
    await p.waitForFunction(
      (width) => document.querySelector('.uploadPreview .pdfPage').clientWidth > width,
      width,
    )
    await modal.locator('[data-pdf=text]').click()
    assert.match(await modal.locator('pre').innerText(), /Second transcript/)
    await modal.locator('.spaceHead button').click()
    await close()
    await readPDF(cards.last())
    await ink(1)
    await close()
    for (failPDF of ['missing', 'invalid']) {
      await readPDF(cards.first())
      await modal.locator('[data-pdf=retry]').waitFor()
      await modal.locator('[data-pdf=text]').click()
      assert.match(await modal.locator('pre').innerText(), /First transcript/)
      await close()
    }
    assert.equal(requests.filter((r) => r.data?.action === 'attach').length, 2)
    assert.equal(requests.filter((r) => r.data?.action === 'download_file').length, 1)
    assert.deepEqual(errors, [])
    console.log(
      lang,
      'membership, delayed stale response, retry, double-click, reload, removal, TeX, PDF page colors, zoom, text, legacy original, missing and malformed originals passed',
    )
    await p.close()
  }
} finally {
  await browser.close()
}
