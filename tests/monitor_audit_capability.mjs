// Pure presentation contract; no server, browser or project.
import assert from 'node:assert/strict'
import { auditCapability } from '../tenon_panel/web/delivery.js'

assert.equal(auditCapability({}), '')
const stored = { path_capabilities: { live: null, saved: 'validate_on_read' } }
assert.match(auditCapability(stored), /无法实时提取|Live tracing is unavailable/)
for (const live of ['sandbox-exec', 'bubblewrap']) {
  assert.match(auditCapability({ path_capabilities: { live } }), /隔离提取|in isolation/)
}
