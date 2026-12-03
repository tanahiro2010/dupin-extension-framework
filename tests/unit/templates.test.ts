import { expect, test } from 'bun:test'
import { existsSync, readdirSync } from 'node:fs'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { main } from '../../src/cli/main.ts'
import { validateManifest } from '../../src/manifest/index.ts'

const templates = readdirSync(join(import.meta.dir, '../../templates'))

test('there are at least three starter templates', () => {
  expect(templates.sort()).toEqual(['basic', 'command', 'memo'])
})

for (const template of templates) {
  test(`create --template ${template} scaffolds a valid package`, async () => {
    const dir = join(await mkdtemp(join(tmpdir(), 'dfw-tpl-')), `my-${template}`)
    expect(await main(['create', dir, '--template', template])).toBe(0)
    const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'))
    expect(pkg.name).toBe(`my-${template}`)
    expect(validateManifest(pkg, { exists: () => true }).filter((d) => d.severity === 'error')).toEqual([])
    for (const file of ['src/index.ts', 'tests/extension.test.ts', 'tsconfig.json', 'dupin.d.ts']) {
      expect(existsSync(join(dir, file))).toBe(true)
    }
    expect(existsSync(join(dir, 'src/main.ts'))).toBe(false)
    expect(pkg.source).toBe('src/index.ts')
    expect(await readFile(join(dir, 'src/index.ts'), 'utf8')).not.toContain('__NAME__')
  })
}

test('an unknown template fails without writing anything', async () => {
  const dir = join(await mkdtemp(join(tmpdir(), 'dfw-tpl-')), 'x')
  expect(await main(['create', dir, '--template', 'nope'])).toBe(1)
  expect(existsSync(dir)).toBe(false)
})

test('create writes the config each package manager needs', async () => {
  const base = await mkdtemp(join(tmpdir(), 'dfw-pm-'))
  const yarn = join(base, 'yarn-ext')
  const pnpm = join(base, 'pnpm-ext')
  const npm = join(base, 'npm-ext')
  expect(await main(['create', yarn, '--pm', 'yarn'])).toBe(0)
  expect(await main(['create', pnpm, '--pm', 'pnpm'])).toBe(0)
  expect(await main(['create', npm, '--pm', 'npm'])).toBe(0)
  expect(await readFile(join(yarn, '.yarnrc.yml'), 'utf8')).toContain('nodeLinker: node-modules')
  expect(await readFile(join(pnpm, 'pnpm-workspace.yaml'), 'utf8')).toContain('esbuild')
  expect(existsSync(join(npm, '.yarnrc.yml')) || existsSync(join(npm, 'pnpm-workspace.yaml'))).toBe(false)
  const pkg = JSON.parse(await readFile(join(npm, 'package.json'), 'utf8'))
  expect(pkg.scripts.test).toContain('node --test')
  expect(pkg.devDependencies['@types/node']).toBeDefined()
})

test('create rejects an unknown package manager and honours --framework', async () => {
  const base = await mkdtemp(join(tmpdir(), 'dfw-pm-'))
  expect(await main(['create', join(base, 'a'), '--pm', 'deno'])).toBe(1)
  expect(existsSync(join(base, 'a'))).toBe(false)
  expect(await main(['create', join(base, 'b'), '--framework', 'file:/x/y.tgz'])).toBe(0)
  const pkg = JSON.parse(await readFile(join(base, 'b/package.json'), 'utf8'))
  expect(pkg.dependencies['@dupin/framework']).toBe('file:/x/y.tgz')
})

test('an index.ts without a default export is a hand-written entry', async () => {
  const dir = join(await mkdtemp(join(tmpdir(), 'dfw-idx-')), 'x')
  expect(await main(['create', dir])).toBe(0)
  const { writeFile } = await import('node:fs/promises')
  await writeFile(join(dir, 'src/index.ts'), "export const search = () => [{ title: 'hand' }]\n")
  expect(await main(['build', dir])).toBe(0)
  expect(await readFile(join(dir, 'dist/main.js'), 'utf8')).toContain('hand')
})
