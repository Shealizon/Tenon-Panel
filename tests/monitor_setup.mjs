// Isolated display checks. Neither a browser nor an installer is required.
import assert from 'node:assert/strict'
import { isEnglish } from '../tenon_panel/web/i18n.js'
import { suggestTitle } from '../tenon_panel/web/intake.js'
import { installFailure, mathlibNotice } from '../tenon_panel/web/mathlib.js'
import { pathName } from '../tenon_panel/web/model.js'
import { renderPackages } from '../tenon_panel/web/packages.js'
import { post } from '../tenon_panel/web/studio.js'

assert.equal(pathName('C:\\Users\\Alice\\数学 工程\\'), '数学 工程')
assert.equal(pathName('\\\\host\\shared\\Lean'), 'Lean')
assert.equal(pathName('/tmp/test/'), 'test')
assert.equal(pathName('/'), '/')
assert.equal(suggestTitle('', 'D:\\private\\引理.pdf.txt'), '引理')

const diagnostic = { stage: 'unpack', reason: 'path_too_long', exit_code: 206 }
const expected = isEnglish()
  ? 'Unpacking cache failed · File path too long · Exit code 206'
  : '解压缓存失败 · 文件路径过长 · 退出码 206'
assert.equal(installFailure(diagnostic), expected)
const depFailure = {
  stage: 'deps',
  reason: 'command',
  exit_code: 1,
  git_step: 'clone',
  git_exit_code: 128,
  detail_code: 'certificate',
}
assert.equal(
  installFailure(depFailure),
  isEnglish()
    ? 'Fetching dependencies failed · Last Git step was clone · Certificate verification failed · Git exit code 128 · Lake exit code 1'
    : '获取依赖失败 · 最近 Git 步骤为克隆 · 证书校验失败 · Git 退出码 128 · Lake 退出码 1',
)
const unknown = installFailure({
  ...depFailure,
  git_step: 'private',
  detail_code: 'private',
  git_exit_code: 'private',
})
assert.doesNotMatch(unknown, /private|Git/)
assert.match(unknown, /具体原因未知|Cause unknown/)
assert.match(
  installFailure({ stage: 'deps', exit_origin: 'installer', exit_code: 2 }),
  /安装器退出码 2|Installer exit code 2/,
)
assert.doesNotMatch(
  installFailure({ stage: 'private', reason: '<private>', exit_code: 'private' }),
  /private/,
)
assert.doesNotMatch(installFailure({ stage: 'verify', reason: 'timeout' }), /退出码|Exit code/)

const box = {}
globalThis.document = { getElementById: () => box, body: { dataset: {} } }
globalThis.fetch = async () => ({ ok: false, json: async () => ({ diagnostic }) })
await assert.rejects(post('/api/presets', { action: 'install_mathlib' }), (error) => {
  assert.equal(installFailure(error.diagnostic), expected)
  return true
})
const mathlib = { status: 'error', code: 'command', ...diagnostic }
mathlibNotice(() => '')(mathlib)
assert.ok(box.innerHTML.includes(expected))
assert.ok(!box.innerHTML.includes('mlMeter'))
const elements = new Map()
const list = {
  classList: { toggle() {} },
  querySelector: (key) => elements.get(key),
  insertAdjacentHTML: (_, html) => elements.set('#' + html.match(/id="([^"]+)"/)[1], { dataset: {} }),
}
renderPackages(list, { rows: { mathlib } })
const failed = elements.get('#package-mathlib').dataset.render
assert.ok(failed.includes(expected))
assert.ok(failed.includes('data-do="install-mathlib"'))
assert.ok(!failed.includes('mlMeter'))
