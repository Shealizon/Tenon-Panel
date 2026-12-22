// The original interaction fixtures assert the Chinese labels and UI copy.
export async function chinesePage(browser, options) {
  const page = await browser.newPage(options)
  await page.addInitScript(() => {
    if (location.protocol.startsWith('http')) localStorage.setItem('tenon.language', 'zh-CN')
  })
  return page
}
