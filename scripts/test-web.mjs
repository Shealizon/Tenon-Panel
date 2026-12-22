import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const args = process.argv.slice(2)
if (args.length > 1 || ![undefined, '--unit', '--browser'].includes(args[0])) {
  console.error('Usage: node scripts/test-web.mjs [--unit | --browser]')
  process.exit(2)
}

const unit = ['entities', 'flow', 'library', 'paths', 'timeline'].map((name) => 'monitor_' + name + '.mjs')
const browser = readdirSync(join(root, 'tests'))
  .sort()
  .filter((file) => /^monitor_.*\.mjs$/.test(file) && !unit.includes(file))
const files = args[0] === '--unit' ? unit : args[0] === '--browser' ? browser : [...unit, ...browser]
const failures = []
const skipped = []

for (const file of files) {
  console.log('\n' + file)
  const temp = mkdtempSync(join(tmpdir(), 'tenon-test-'))
  try {
    // Each server creates its own journal. Prevent discovery of a user's model client.
    const env = {
      ...process.env,
      TENON_LANG: 'zh-CN',
      TENON_HOME: join(temp, 'tenon'),
      CODEX_HOME: join(temp, 'codex'),
      TENON_CODEX: 'false',
    }
    const { status, error } = spawnSync(process.execPath, [join('tests', file)], {
      cwd: root,
      env,
      stdio: 'inherit',
    })
    if (error) throw error
    if (status === 77) skipped.push(file)
    else if (status !== 0) failures.push(file)
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

console.log('\n' + (files.length - failures.length - skipped.length) + '/' + files.length + ' passed')
if (skipped.length) console.log('Skipped: ' + skipped.join(', '))
if (failures.length) {
  console.error('Failed: ' + failures.join(', '))
  process.exitCode = 1
}
