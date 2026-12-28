/**
 * Regression test: DSH 0.4's workspaceFileScope lookup carries { sessionId, roots }
 * with NO flat workspaceRoot; ideTools.gitStatus (and every other host method)
 * must still find the Session's workspace so SCM lists uncommitted files.
 * Run: node --experimental-strip-types scripts/test-scope-root.mjs
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { IdeTools } from '../lib/index.js'

const execFileP = promisify(execFile)
const REPO = new URL('..', import.meta.url).pathname

function makeService() {
  const svc = Object.create(IdeTools.prototype)
  svc.ctx = {
    subprocess: {
      spawn(spec) {
        const mk = (text) => ({ readFrom: () => ({ text }) })
        const collected = { stdout: null, stderr: null }
        const done = execFileP(spec.argv[0], spec.argv.slice(1), { cwd: spec.cwd, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } })
          .then(({ stdout, stderr }) => { collected.stdout = mk(stdout); collected.stderr = mk(stderr); return { exitCode: 0, signal: null } })
          .catch((err) => { collected.stdout = mk(''); collected.stderr = mk(err.stderr ?? String(err)); return { exitCode: err.code ?? 1, signal: null } })
        return { collected, done }
      },
    },
    get(name) {
      if (name === 'sessions') return { get: () => ({ id: 's', header: { cwd: REPO } }) }
      if (name === 'sandboxPolicy') return { resolve: () => ({ mode: 'workspace-write', workspaceRoot: REPO }) }
      return undefined
    },
  }
  return svc
}

let failed = 0
const check = (name, ok, detail) => {
  if (!ok) failed += 1
  console.log((ok ? 'ok   ' : 'FAIL ') + name + (ok || detail === undefined ? '' : '  -> ' + detail))
}

const svc = makeService()

// 1. DSH 0.4 resolved scope: roots[] only, no workspaceRoot.
{
  const r = await svc.gitStatus({ sessionId: 's', roots: [{ rootDir: REPO }] }, undefined)
  check('gitStatus resolves 0.4 roots[] scope', r.notARepo === false && Array.isArray(r.entries) && r.entries.length > 0, 'notARepo=' + r.notARepo + ' entries=' + r.entries.length)
  check('gitStatus reports a branch', typeof r.branch === 'string' && r.branch.length > 0, String(r.branch))
}

// 2. No roots: falls back to the Session policy/root.
{
  const r = await svc.gitStatus({ sessionId: 's' }, undefined)
  check('gitStatus falls back to sandboxPolicy workspace root', r.notARepo === false && r.entries.length > 0, 'entries=' + r.entries.length)
}

// 3. Legacy flat scope still honoured.
{
  const r = await svc.gitStatus({ sessionId: 's', workspaceRoot: REPO }, undefined)
  check('gitStatus honours legacy workspaceRoot', r.notARepo === false && r.entries.length > 0, 'entries=' + r.entries.length)
}

// 4. Empty legacy workspaceRoot is still rejected as no-workspace.
{
  let threw = null
  try { await svc.writeFile({ sessionId: 's', workspaceRoot: '' }, 'src/__tmp_scope_root__.txt', 'x', undefined, undefined) } catch (err) { threw = err }
  check('empty legacy workspaceRoot throws ide-tools/no-workspace', threw?.code === 'ide-tools/no-workspace', String(threw))
}

console.log('\n' + (failed === 0 ? 'all scope root checks passed' : String(failed) + ' check(s) failed'))
process.exit(failed === 0 ? 0 : 1)
