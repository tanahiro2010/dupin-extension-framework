#!/usr/bin/env node
import { existsSync, readdirSync, watch } from 'node:fs'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildExtension } from '../build/index.ts'
import { generateDocs, validateManifest, type Diagnostic } from '../manifest/index.ts'

const HELP = `dupin-fw <command> [dir]

  create <dir> [--template basic|command|memo] [--pm npm|pnpm|yarn|bun] [--framework <spec>]
                 scaffold a new extension package
  build  [dir]   bundle "source" into "dupin.main"
  check  [dir]   build, then validate package.json and the entry's exports
  dev    [dir]   rebuild on every change under src/
  types  [dir]   refresh dupin.d.ts
  test   [dir]   run the package's "test" script with its package manager
  docs   [dir]   print Markdown reference generated from the extension source
`

const here = dirname(fileURLToPath(import.meta.url))
const frameworkRoot = join(here, '../..')
const vendorTypes = join(frameworkRoot, 'vendor/dupin.d.ts')
/** From a source checkout the package is not on npm yet, so depend on the checkout itself. */
const checkoutSpec = existsSync(join(frameworkRoot, '.git')) ? `file:${frameworkRoot}` : 'latest'

interface Pkg {
  name?: string
  source?: string
  dupin?: { main?: string }
  [key: string]: unknown
}

async function readPackage(dir: string): Promise<Pkg> {
  return JSON.parse(await readFile(join(dir, 'package.json'), 'utf8')) as Pkg
}

function print(diagnostics: readonly Diagnostic[]): void {
  for (const d of diagnostics) {
    const where = d.field ? ` (${d.field})` : ''
    console.error(`${d.severity === 'error' ? 'error' : 'warn '} ${d.code}: ${d.message}${where}${d.hint ? `\n       hint: ${d.hint}` : ''}`)
  }
}

const isNamed = (base: string, path: string) => new RegExp(`(^|[\\\\/])${base}\\.(ts|mts|js|mjs)$`).test(path)

/** `extension.*` is always a definition; `index.*` is one when it default-exports it, else a hand-written entry. */
async function isExtensionSource(path: string): Promise<boolean> {
  if (isNamed('extension', path)) return true
  if (!isNamed('index', path)) return false
  const mod = (await import(pathToFileURL(path).href)) as { default?: unknown }
  return typeof mod.default === 'object' && mod.default !== null
}

/** `source` from package.json, else `src/index.ts`, else the older `src/extension.ts`. */
const sourceOf = (dir: string, pkg: Pkg) =>
  join(dir, pkg.source ?? ['src/index.ts', 'src/extension.ts'].find((f) => existsSync(join(dir, f))) ?? 'src/index.ts')

type PackageManager = 'npm' | 'pnpm' | 'yarn' | 'bun'
const managers: readonly PackageManager[] = ['npm', 'pnpm', 'yarn', 'bun']
const lockfiles: readonly [string, PackageManager][] = [
  ['bun.lock', 'bun'], ['bun.lockb', 'bun'], ['pnpm-lock.yaml', 'pnpm'], ['yarn.lock', 'yarn'], ['package-lock.json', 'npm'],
]

/** The lockfile in `dir` wins, then the manager that launched us (`npm_config_user_agent`), then npm. */
function detectPackageManager(dir?: string): PackageManager {
  const locked = dir && lockfiles.find(([file]) => existsSync(join(dir, file)))
  if (locked) return locked[1]
  const agent = process.env.npm_config_user_agent?.split('/')[0] as PackageManager | undefined
  return agent && managers.includes(agent) ? agent : 'npm'
}

async function build(dir: string, minify = true) {
  const pkg = await readPackage(dir)
  const source = sourceOf(dir, pkg)
  const outfile = join(dir, pkg.dupin?.main ?? 'dist/main.js')
  const isExtension = await isExtensionSource(source)
  const result = await buildExtension({ ...(isExtension ? { extension: source } : { entry: source }), outfile, minify })
  return { pkg, result }
}

const templatesDir = join(frameworkRoot, 'templates')

interface TemplateInfo {
  description: string
  keyword: string
  dupin: Record<string, unknown>
}

async function templateInfo(name: string): Promise<TemplateInfo | undefined> {
  const file = join(templatesDir, name, 'template.json')
  return existsSync(file) ? (JSON.parse(await readFile(file, 'utf8')) as TemplateInfo) : undefined
}

async function templateNames(): Promise<string[]> {
  return readdirSync(templatesDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
}

async function create(dir: string, templateName = 'basic', pm = detectPackageManager(), frameworkSpec = checkoutSpec): Promise<number> {
  const info = await templateInfo(templateName)
  if (!info) {
    console.error(`unknown template "${templateName}"; choose one of: ${(await templateNames()).join(', ')}`)
    return 1
  }
  const name = basename(resolve(dir)).toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 64) || 'my-extension'
  if (existsSync(join(dir, 'package.json'))) {
    console.error(`${dir}/package.json already exists`)
    return 1
  }
  await mkdir(join(dir, 'src'), { recursive: true })
  await mkdir(join(dir, 'tests'), { recursive: true })
  for (const file of ['src/index.ts', 'tests/extension.test.ts']) {
    const text = (await readFile(join(templatesDir, templateName, file), 'utf8')).replaceAll('__NAME__', name)
    await writeFile(join(dir, file), text)
  }
  await writeFile(join(dir, 'package.json'), JSON.stringify({
    name,
    version: '0.1.0',
    type: 'module',
    keywords: ['dupin-extension'],
    source: 'src/index.ts',
    engines: { node: '>=22.18' },
    scripts: { build: 'dupin-fw build', check: 'dupin-fw check', dev: 'dupin-fw dev', test: 'node --test "tests/**/*.test.ts"', typecheck: 'tsc --noEmit' },
    dependencies: { '@dupin/framework': frameworkSpec },
    devDependencies: { '@types/node': '^22.0.0', typescript: '^5.9.0' },
    dupin: { title: name, keyword: info.keyword, main: 'dist/main.js', ...info.dupin },
  }, null, 2) + '\n')
  await writeFile(join(dir, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { target: 'ES2023', lib: ['ES2023'], module: 'ESNext', moduleResolution: 'bundler', types: ['node'], strict: true, verbatimModuleSyntax: true, erasableSyntaxOnly: true, allowImportingTsExtensions: true, noEmit: true, skipLibCheck: true },
    include: ['src', 'tests', 'dupin.d.ts'],
  }, null, 2) + '\n')
  await copyFile(vendorTypes, join(dir, 'dupin.d.ts'))
  if (pm === 'yarn') await writeFile(join(dir, '.yarnrc.yml'), 'nodeLinker: node-modules\n')
  // pnpm refuses to install while a dependency's build script is unapproved; esbuild's is optional but still gated.
  if (pm === 'pnpm') await writeFile(join(dir, 'pnpm-workspace.yaml'), 'allowBuilds:\n  esbuild: true\nonlyBuiltDependencies:\n  - esbuild\n')
  console.log(`created ${dir} from the "${templateName}" template\n  cd ${dir} && ${pm} install && ${pm} run build`)
  return 0
}

async function check(dir: string): Promise<number> {
  const { pkg, result } = await build(dir)
  print(result.diagnostics)
  if (!result.ok) return 1
  const source = sourceOf(dir, pkg)
  const extension = (await isExtensionSource(source))
    ? ((await import(pathToFileURL(source).href)) as { default?: Parameters<typeof generateDocs>[0] }).default
    : undefined
  const diagnostics = validateManifest(pkg, {
    ...(extension && { extension }),
    exports: result.exports,
    exists: (path) => existsSync(join(dir, path)),
  })
  print(diagnostics)
  const errors = diagnostics.filter((d) => d.severity === 'error').length
  console.log(`${errors ? 'FAIL' : 'ok'}: ${result.bytes} bytes, exports: ${result.exports.join(', ') || 'none'}`)
  return errors ? 1 : 0
}

async function dev(dir: string): Promise<number> {
  const run = async () => {
    const { result } = await build(dir)
    print(result.diagnostics)
    console.log(result.ok ? `built ${result.bytes} bytes` : 'build failed; keeping the previous output')
  }
  await run()
  let timer: ReturnType<typeof setTimeout> | undefined
  watch(join(dir, 'src'), { recursive: true }, () => {
    clearTimeout(timer)
    timer = setTimeout(run, 100)
  })
  console.log('watching src/ — Ctrl+C to stop')
  await new Promise(() => {})
  return 0
}

export async function main(argv: string[]): Promise<number> {
  const [command, arg] = argv
  const dir = resolve(arg ?? '.')
  switch (command) {
    case 'create': {
      const option = (flag: string) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined)
      const pm = option('--pm')
      if (pm !== undefined && !managers.includes(pm as PackageManager)) {
        console.error(`unknown package manager "${pm}"; choose one of: ${managers.join(', ')}`)
        return 1
      }
      return arg && !arg.startsWith('-')
        ? create(arg, option('--template'), (pm as PackageManager | undefined) ?? detectPackageManager(), option('--framework'))
        : (console.error(HELP), 1)
    }
    case 'build': {
      const { result } = await build(dir, true)
      print(result.diagnostics)
      if (result.ok) console.log(`built ${result.outfile} (${result.bytes} bytes)`)
      return result.ok ? 0 : 1
    }
    case 'check':
      return check(dir)
    case 'dev':
      return dev(dir)
    case 'types':
      await copyFile(vendorTypes, join(dir, 'dupin.d.ts'))
      console.log('updated dupin.d.ts')
      return 0
    case 'docs': {
      const mod = (await import(pathToFileURL(sourceOf(dir, await readPackage(dir))).href)) as { default: Parameters<typeof generateDocs>[0] }
      console.log(generateDocs(mod.default))
      return 0
    }
    case 'test': {
      const child = spawn(detectPackageManager(dir), ['run', 'test'], { cwd: dir, stdio: 'inherit', shell: process.platform === 'win32' })
      return new Promise<number>((done) => {
        child.on('error', (error) => (console.error(error.message), done(1)))
        child.on('exit', (code) => done(code ?? 1))
      })
    }
    default:
      console.log(HELP)
      return command ? 1 : 0
  }
}

const invoked = process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
if (invoked) process.exit(await main(process.argv.slice(2)))
