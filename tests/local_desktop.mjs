// Launch the unmodified desktop entry point with a private account and tools.
import { spawn } from 'node:child_process'
import { mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
export function localDesktop(signedIn = false) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'tenon-account-test-')))
  const root = fileURLToPath(new URL('../', import.meta.url))
  const cli = (name, body) => writeFileSync(join(home, name), '#!/bin/sh\n' + body, { mode: 0o700 })
  cli('codex', 'exec python3 -I -B "$HOME/peer.py" "$@"')
  cli(
    'elan',
    'case "$1" in --version) echo elan;; toolchain) echo leanprover/lean4:v4.35.0;; run) shift 2; exec "$@";; *) exit 1;; esac',
  )
  cli(
    'lean',
    'case "$1" in --version) echo "Lean (version 4.35.0, local)";; Check.lean) exit 0;; *) exit 1;; esac',
  )
  cli('lake', '[ "$1" = --version ] && echo "Lake test"')
  const server = spawn(
    process.env.PYTHON || 'python3',
    [
      '-B',
      '-u',
      '-c',
      `from pathlib import Path
import sys
sys.path.insert(0, str(Path('tests').resolve()))
from check_desktop_accounts import PEER
from tenon_panel.launcher import main
(Path.home() / 'peer.py').write_text(PEER)
personal = Path.home() / 'cli'
personal.mkdir()
(personal / 'auth.json').write_text('personal')
if sys.argv.pop() == 'existing':
    profile = Path.home() / 'state/codex/default'
    profile.mkdir(parents=True)
    (profile / 'auth.json').write_text('chatgpt')
main()`,
      '--no-browser',
      signedIn ? 'existing' : 'fresh',
    ],
    {
      cwd: root,
      stdio: ['ignore', 'pipe', 'inherit'],
      env: {
        HOME: home,
        PATH: home + delimiter + process.env.PATH,
        PYTHONPATH: process.env.PYTHONPATH || '',
        TENON_HOME: join(home, 'state'),
        TENON_TOOLS_HOME: join(home, 'tools'),
        TENON_CODEX: join(home, 'codex'),
        ELAN_HOME: join(home, 'elan'),
        CODEX_HOME: join(home, 'cli'),
      },
    },
  )
  return { home, server }
}
