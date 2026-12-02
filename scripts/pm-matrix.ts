// Packs the framework and drives the scaffold -> install -> test -> typecheck -> build -> check loop with
// each package manager, using only the packed tarball (what a published install would contain).
// Usage: node scripts/pm-matrix.ts [npm pnpm yarn bun ...]
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const run = (cmd: string, args: string[], cwd: string) => execFileSync(cmd, args, { cwd, stdio: 'inherit' })

const work = mkdtempSync(join(tmpdir(), 'dfw-pm-'))
run('npm', ['pack', '--pack-destination', work, '--silent'], root)
const tarball = join(work, readdirSync(work).find((f) => f.endsWith('.tgz'))!)

const managers = process.argv.length > 2 ? process.argv.slice(2) : ['npm', 'pnpm', 'yarn', 'bun']
const templates = ['basic', 'command', 'memo']
let failed = false
for (const pm of managers) {
  for (const template of templates) {
    const dir = join(work, `${pm}-${template}`)
    console.log(`\n=== ${pm} / ${template} ===`)
    try {
      run('node', [join(root, 'dist/cli/main.js'), 'create', dir, '--template', template, '--pm', pm, '--framework', `file:${tarball}`], work)
      run(pm, ['install'], dir)
      for (const script of ['test', 'typecheck', 'build', 'check']) run(pm, ['run', script], dir)
    } catch {
      failed = true
      console.error(`FAILED: ${pm} / ${template}`)
    }
  }
}
process.exit(failed ? 1 : 0)
