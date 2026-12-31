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

const unit = ['audit_capability', 'entities', 'flow', 'library', 'paths', 'reader', 'setup', 'timeline'].map(
  (name) => 'monitor_' + name + '.mjs',
)
const browser = readdirSync(join(root, 'tests'))
  .sort()
  .filter((file) => /^monitor_.*\.mjs$/.test(file) && !unit.includes(file))
const checks = []
if (args[0] !== '--browser') {
  checks.push(...unit.map((file) => [file, 'zh-CN']))
  for (const locale of ['zh-CN', 'en']) {
    checks.push(['draft_review.mjs', locale], ['run_activity.mjs', locale])
  }
}
if (args[0] !== '--unit') checks.push(...browser.map((file) => [file, 'zh-CN']))
const failures = []
const skipped = []

for (const [file, locale] of checks) {
  const label = file + ' (' + locale + ')'
  console.log('\n' + label)
  const temp = mkdtempSync(join(tmpdir(), 'tenon-test-'))
  try {
    // Each server creates its own journal. Prevent discovery of a user's model client.
    const env = {
      ...process.env,
      TENON_LANG: locale,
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
    if (status === 77) skipped.push(label)
    else if (status !== 0) failures.push(label)
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

console.log('\n' + (checks.length - failures.length - skipped.length) + '/' + checks.length + ' passed')
if (skipped.length) console.log('Skipped: ' + skipped.join(', '))
if (failures.length) {
  console.error('Failed: ' + failures.join(', '))
  process.exitCode = 1
}
