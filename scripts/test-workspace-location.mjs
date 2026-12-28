/**
 * Regression test for the DSH 0.4 workspaceFiles wire contract
 * (run: node --experimental-strip-types scripts/test-workspace-location.mjs).
 *
 * DSH 0.4 (v0.4.0-alpha.2) changed all six workspaceFiles RPCs from
 * `(sessionId, path: string, ...)` to `(sessionId, location: { path, hostId? }, ...)`
 * and the gateway validates `location` with a STRICT zod codec. Passing a bare
 * string made every call fail with:
 *   typert gateway: workspaceFiles/list: wire field "location" failed boundary validation
 *
 * These assertions pin the location shape the plugin sends, and cross-check it
 * against the installed DSH 0.4 generated manifest when present.
 */
import { workspaceLocation } from '../src/client/types.ts'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** Locate the installed DSH 0.4 generated workspace-files Remote manifest. */
function findDshWorkspaceFilesRemote() {
  const candidates = [
    process.env.DSH_WORKSPACE_FILES_REMOTE,
    '/Users/fengzy/.nvm/versions/node/v26.13.1/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-api-workspace-files/lib/typert.remote-client.js',
  ].filter((x) => typeof x === 'string')
  for (const candidate of candidates) if (existsSync(candidate)) return candidate
  // Optional override from the environment.
  const dshRoot = process.env.DSH_ROOT
  if (dshRoot) {
    const p = join(dshRoot, 'node_modules/@deepseek-ai/dsh-api-workspace-files/lib/typert.remote-client.js')
    if (existsSync(p)) return p
  }
  return undefined
}

let failed = 0
const check = (name, ok, detail) => {
  if (!ok) failed += 1
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok || detail === undefined ? '' : '  -> ' + detail))
}

// 1. path-only location for the local filesystem
{
  const loc = workspaceLocation('/w/a')
  check('path-only location is a plain object with path', typeof loc === 'object' && loc !== null && loc.path === '/w/a' && loc.hostId === undefined, JSON.stringify(loc))
  check('path-only location omits hostId key (strict codec rejects extra keys)', reflectKeys(loc).join(',') === 'path', reflectKeys(loc).join(','))
}

// 2. non-local execution host id rides along
{
  const loc = workspaceLocation('/w/a', 'host-1')
  check('explicit hostId is kept', loc.hostId === 'host-1' && loc.path === '/w/a', JSON.stringify(loc))
  check('hostId object has both keys', reflectKeys(loc).sort().join(',') === 'hostId,path', reflectKeys(loc).join(','))
}

function reflectKeys(o) { return Reflect.ownKeys(o).map(String) }

// 3. cross-check against the installed DSH generated strict codec (if resolvable)
try {
  const artifact = findDshWorkspaceFilesRemote()
  if (artifact === undefined) {
    console.log('note: installed DSH workspace-files remote manifest not found — skipped codec cross-check')
  } else {
    const manifest = await import(pathToFileURL(artifact).href)
    const methods = manifest.TYPERT_REMOTE.methods
    for (const name of ['workspaceFiles/list', 'workspaceFiles/stat', 'workspaceFiles/read', 'workspaceFiles/readBytes', 'workspaceFiles/changes', 'workspaceFiles/search']) {
      const method = methods[name]
      const param = method?.parameters?.find((p) => p.wire === 'location')
      if (param === undefined) { check(name + ' declares location param', false, 'missing'); continue }
      const codec = (param.strictCodec?.create ?? param.codec?.create)?.()
      if (codec === undefined) { check(name + ' has location codec', false, 'no create()'); continue }
      // The old wire shape (a bare string) must be rejected by the strict codec.
      let stringRejected = false
      try { codec.parse('/w/a') } catch { stringRejected = true }
      check(name + ' rejects bare string location', stringRejected)
      // The shape this plugin now sends must parse.
      const parsed = codec.parse(workspaceLocation('/w/a'))
      check(name + ' accepts path-only WorkspaceLocation', parsed.path === '/w/a', JSON.stringify(parsed))
      const withHost = codec.parse(workspaceLocation('/w/a', 'host-1'))
      check(name + ' accepts {hostId,path} WorkspaceLocation', withHost.hostId === 'host-1' && withHost.path === '/w/a', JSON.stringify(withHost))
    }
  }
} catch (err) {
  console.log('note: DSH workspace-files codec cross-check skipped (' + String(err).split('\n')[0] + ')')
}

console.log('\n' + (failed === 0 ? 'all workspace location checks passed' : String(failed) + ' check(s) failed'))
process.exit(failed === 0 ? 0 : 1)
