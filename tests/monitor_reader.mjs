// In-memory race tests. Only compile the reader functions, never load the DOM entry point.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { metaLine } from '../tenon_panel/web/i18n.js'
import { catalog } from '../tenon_panel/web/entities.js'
import {
  libraryView,
  blockChanged,
  evidenceLabel,
  presetOrigin,
  stateText,
} from '../tenon_panel/web/library.js'

const source = readFileSync(new URL('../tenon_panel/web/panel.js', import.meta.url), 'utf8')
const methods = [
  'readBlock',
  'blockBody',
  'proofBlock',
  'proofOutline',
  'currentBlock',
  'libraryChanged',
  'resetLibrary',
  'fetchLibrary',
]
  .map((name) => {
    const found = source.match(new RegExp('^(?:async )?function ' + name + '\\([^]*?^\\}$', 'm'))
    assert.ok(found, name)
    return found[0]
  })
  .join('\n')
const flush = () => new Promise((resolve) => setImmediate(resolve))
const raw = {
  id: 'unit',
  workspace: 'main',
  file: 'Unit.lean',
  name: 'Example.unit',
  kind: 'theorem',
  keyword: 'theorem',
  module: 'Unit',
  line: 1,
  end: 2,
  updated: 123,
  goals: ['goal'],
  owners: ['goal'],
  refs: [],
  status: 'accepted',
}
const code = 'theorem Example.unit : True := by\n  exact current_body'
const detail = { ...raw, code, file_code: code + '\n-- other_declaration' }
const scope = 'committed_before_verify'
const empty = () => ''

function fixture(row = raw) {
  const node = { key: 'goal', status: 'accepted', header: 'theorem Example.unit : True', children: [] }
  const run = {
    id: 'fixture',
    state: 'paused',
    goal: 'goal',
    goals: {
      goal: {
        decl: raw.name,
        statement: 'claim',
        proof: 'main#goal',
        proof_current: true,
        proof_status: 'proved',
      },
    },
  }
  const index = { blocks: [Object.freeze({ ...row })] }
  const requests = []
  const ctx = {
    run,
    inventory: index,
    lib: null,
    libVersion: 1,
    libRequest: 0,
    libLoading: false,
    libFailed: false,
    libRetry: 0,
    libFailures: 0,
    libValidator: { etag: 'first' },
    goalPreview: null,
    contents: new Map(),
    failedBlocks: new Set(),
    openDefinitions: new Set(),
    copyString: '',
    fileMode: false,
    dialog: 'block',
    keyInSheet: row.id,
    page: 'map',
    lastRead: 1,
    libraryPath: () => '/library',
    awaitingProject: () => false,
    inLibrary: () => true,
    clearTimeout,
    render: empty,
    refreshSheet: empty,
    read: (path, version) => new Promise((resolve) => requests.push({ path, version, resolve })),
    metaLine,
    tr: (s) => s,
    esc: (s) => s,
    ic: empty,
    reference: empty,
    relation: empty,
    empty,
    button: empty,
    sectionTitle: empty,
    syntax: (s) => s,
    replayDraft: empty,
    blockLinks: empty,
    blockChanged,
    evidenceLabel,
    presetOrigin,
    stateText,
  }
  runInNewContext(methods, ctx)
  const at = (historical = false, final = false) => {
    ctx.f = { nodes: new Map([['goal', node]]), historical, final, targets: ['goal'] }
    ctx.lib = libraryView(run, ctx.f, index.blocks, catalog(run, [], index.blocks))
    return ctx.currentBlock()
  }
  at()
  const reply = async (path, data) => {
    const request = requests.shift()
    assert.equal(request?.path, path)
    request.resolve(data)
    await flush()
  }
  return { ctx, at, reply, requests, node, index }
}

async function check(name, fn) {
  try {
    await fn()
    console.log('PASS', name)
  } catch (e) {
    console.error('FAIL', name, e.message)
    process.exitCode = 1
  }
}

for (const [start, finish] of [
  [true, true],
  [false, true],
  [true, false],
  [false, false],
]) {
  await check('reject draft ' + start + ' -> ' + finish, async () => {
    const { ctx, at, reply, requests } = fixture()
    ctx.readBlock(at(start))
    at(finish)
    await reply('/library/unit', { ...detail, status: 'draft', code: 'foreign_draft' })
    assert.equal(ctx.contents.has(raw.id), false)
    assert.equal(ctx.failedBlocks.has(raw.id), true)
    await reply('/library', null) // HTTP 304 cannot validate a mismatched body.
    const text = ctx.blockBody(at(false))
    assert.doesNotMatch(text, /foreign_draft/)
    assert.equal(ctx.copyString, '')
    assert.equal(requests.length, 0)
  })
}
await check('accepted projected as verified, return live then 304', async () => {
  const { ctx, at, reply, requests } = fixture()
  const past = at(true)
  assert.equal(past.status, 'verified')
  ctx.readBlock(past)
  at(false)
  await reply('/library/unit', detail)
  assert.equal(ctx.failedBlocks.size, 0)
  assert.equal(requests.length, 0)
  const same = ctx.fetchLibrary(true)
  await reply('/library', null)
  await same
  assert.equal(ctx.contents.get(raw.id).code, code)
  assert.match(ctx.blockBody(at(false)), /current_body/)
  assert.equal(ctx.copyString, code)
})
for (const final of [false, true]) {
  await check('historical current source, final=' + final, async () => {
    const row = { ...raw, status: 'verified', evidence_scope: scope }
    const { ctx, at, reply, node, index } = fixture(row)
    assert.ok(evidenceLabel(at(false)))
    const b = at(true, final)
    assert.equal(b.evidence_scope, undefined)
    assert.equal(index.blocks[0].evidence_scope, scope)
    ctx.fileMode = true
    ctx.readBlock(b)
    await reply('/library/unit', { ...detail, ...row })
    const text = ctx.blockBody(b)
    assert.match(text, /当前源码/)
    assert.doesNotMatch(text, /本次结果|other_declaration/)
    assert.equal(ctx.copyString, code)
    assert.doesNotMatch(ctx.proofOutline(node), /current_body/)
    assert.ok(evidenceLabel(at(false)))
  })
}
await check('changing scope during replay', async () => {
  const { ctx, at, reply } = fixture({ ...raw, status: 'verified', evidence_scope: scope })
  ctx.readBlock(at(true))
  await reply('/library/unit', { ...detail, status: 'verified' })
  assert.equal(ctx.contents.has(raw.id), false)
  await reply('/library', null)
})
await check('identity, state, missing fields and revision', async () => {
  const definition = { ...detail, kind: 'definition', code: 'def Example.unit := True' }
  assert.equal(blockChanged(definition, { ...definition }), false)
  assert.equal(blockChanged(definition, { ...definition, code: 'def Example.unit := False' }), true)
  for (const change of [
    { id: 'other' },
    { kind: 'definition' },
    { status: undefined },
    { updated: undefined },
    { line: 2 },
    { end: 4 },
    { file: 'Other.lean' },
    { revision: 1 },
    { name: 'Other' },
    { workspace: 'other' },
    { stale: true },
    { code: null },
  ]) {
    const { ctx, at, reply } = fixture()
    ctx.readBlock(at(false))
    await reply('/library/unit', { ...detail, ...change })
    assert.equal(ctx.contents.has(raw.id), false, JSON.stringify(change))
    await reply('/library', null)
  }
})
await check('old detail ignored after reset', async () => {
  const { ctx, at, reply } = fixture()
  ctx.readBlock(at(true))
  ctx.resetLibrary(true)
  await reply('/library/unit', detail)
  assert.equal(ctx.contents.size + ctx.failedBlocks.size, 0)
  assert.equal(ctx.copyString, '')
})
await check('protected frame never exposes cached body', async () => {
  const { ctx, at, reply, node } = fixture()
  ctx.readBlock(at(false))
  node.status = 'proving'
  const b = at(true)
  await reply('/library/unit', detail)
  assert.equal(b.restricted, true)
  assert.doesNotMatch(ctx.blockBody(b), /current_body/)
  assert.equal(ctx.copyString, node.header)
})
for (const field of ['proof_current', 'proof_status']) {
  await check('late first index ' + field, async () => {
    const { ctx, reply, index } = fixture()
    ctx.inventory = ctx.lib = null
    const pending = ctx.fetchLibrary()
    assert.equal(ctx.libLoading, true)
    assert.equal(ctx.libraryChanged(ctx.run), false)
    const next = structuredClone(ctx.run)
    next.goals.goal[field] = field === 'proof_current' ? false : 'pending'
    assert.equal(ctx.libraryChanged(next), true)
    ctx.resetLibrary(true)
    ctx.run = next
    await reply('/library', index)
    await pending
    assert.equal(ctx.inventory, null)
    assert.equal(ctx.contents.size, 0)
  })
}
