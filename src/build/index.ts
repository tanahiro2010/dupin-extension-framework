import { builtinModules } from 'node:module'
import { build as esbuild, type BuildFailure, type Message } from 'esbuild'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { createAdapter } from '../adapter/index.ts'
import type { ExtensionDefinition } from '../core/extension.ts'
import type { Diagnostic } from '../manifest/index.ts'

export interface BuildOptions {
  /** Entry module that exports the adapter's named exports. Omit when `extension` is given. */
  readonly entry?: string
  /** An extension module (default export from `defineExtension`): the entry is generated for it. */
  readonly extension?: string
  readonly outfile: string
  readonly minify?: boolean
  readonly sourcemap?: boolean
}

export interface BuildResult {
  readonly ok: boolean
  readonly outfile: string
  readonly bytes: number
  readonly exports: string[]
  readonly diagnostics: Diagnostic[]
}

const builtins = new Set(builtinModules)
const isNodeBuiltin = (path: string) => path.startsWith('node:') || builtins.has(path) || builtins.has(path.split('/')[0]!)

/**
 * Bundle an extension to the single ESM file Dupin loads: only `dupin` stays external, Node
 * built-ins and unresolved imports fail the build, and the output is deterministic.
 */
export async function buildExtension(options: BuildOptions): Promise<BuildResult> {
  if (options.extension === undefined) return bundle(options, options.entry!)
  const dir = dirname(options.extension)
  const entry = join(dir, `.dupin-entry-${process.pid}.ts`)
  try {
    let source: string
    try {
      source = await entrySource(options.extension)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return {
        ok: false,
        outfile: options.outfile,
        bytes: 0,
        exports: [],
        diagnostics: [{ severity: 'error', code: 'invalid-extension', message, hint: 'default-export the result of defineExtension() from the source file' }],
      }
    }
    await writeFile(entry, source)
    return await bundle(options, entry)
  } finally {
    await rm(entry, { force: true })
  }
}

/** The entry module for an extension: `createAdapter` plus exactly the exports the adapter provides. */
export async function entrySource(extensionPath: string): Promise<string> {
  const mod = (await import(resolve(extensionPath))) as { default?: ExtensionDefinition<any, any, any> }
  if (!mod.default || typeof mod.default !== 'object') {
    throw new Error(`${extensionPath} must export a defineExtension() result as its default export`)
  }
  const names = Object.keys(createAdapter(mod.default))
  return `import * as host from 'dupin'
import { createAdapter } from '@dupin/framework'
import extension from ${JSON.stringify(resolve(extensionPath))}

const adapter = createAdapter(extension, { host })

${names.map((n) => `export const ${n} = adapter.${n}`).join('\n')}
`
}

const describe = (m: Message) => `${m.text}${m.location ? ` (${m.location.file}:${m.location.line})` : ''}`

async function bundle(options: BuildOptions, entryPath: string): Promise<BuildResult> {
  const diagnostics: Diagnostic[] = []
  const fail = (code: string, message: string, hint?: string) =>
    diagnostics.push({ severity: 'error', code, message, ...(hint && { hint }) })
  const failed = (): BuildResult => ({ ok: false, outfile: options.outfile, bytes: 0, exports: [], diagnostics })

  const found = new Set<string>()
  const reportBuiltins = () => {
    for (const path of found) {
      fail('node-builtin', `the bundle imports Node built-in "${path}"`, 'Dupin extensions have no Node APIs; use the host services')
    }
  }
  const result = await esbuild({
    plugins: [
      {
        name: 'dupin:no-node-builtins',
        setup(build) {
          build.onResolve({ filter: /.*/ }, (args) => {
            if (!isNodeBuiltin(args.path)) return undefined
            found.add(args.path)
            return { path: args.path, namespace: 'dupin-blocked' }
          })
          build.onLoad({ filter: /.*/, namespace: 'dupin-blocked' }, () => ({ contents: 'export default {}', loader: 'js' }))
        },
      },
    ],
    entryPoints: [entryPath],
    outfile: options.outfile,
    bundle: true,
    write: false,
    metafile: true,
    platform: 'browser',
    format: 'esm',
    charset: 'utf8',
    legalComments: 'none',
    external: ['dupin'],
    minify: options.minify ?? false,
    sourcemap: options.sourcemap ? 'external' : false,
    logLevel: 'silent',
  }).catch((error: unknown) => {
    const errors = (error as Partial<BuildFailure>).errors
    if (!found.size) for (const log of errors?.map(describe) ?? [String(error)]) fail('build-failed', log)
    return undefined
  })
  if (found.size) {
    reportBuiltins()
    return failed()
  }
  if (!result) return failed()
  const output = result.outputFiles.find((f) => !f.path.endsWith('.map'))
  const meta = result.metafile.outputs[Object.keys(result.metafile.outputs).find((k) => !k.endsWith('.map')) ?? '']
  if (!output || !meta) {
    fail('no-output', 'the bundler produced no entry module')
    return failed()
  }
  const code = output.text
  for (const { path } of meta.imports) {
    if (path === 'dupin') continue
    if (isNodeBuiltin(path)) fail('node-builtin', `the bundle imports Node built-in "${path}"`, 'Dupin extensions have no Node APIs; use the host services')
    else fail('unresolved-import', `the bundle still imports "${path}"`, 'only relative modules and "dupin" resolve at runtime')
  }
  const ok = diagnostics.length === 0
  if (ok) {
    await mkdir(dirname(options.outfile), { recursive: true })
    await writeFile(options.outfile, code)
    for (const extra of result.outputFiles.filter((f) => f.path.endsWith('.map'))) {
      await writeFile(`${options.outfile}.map`, extra.text)
    }
  }
  return { ok, outfile: options.outfile, bytes: Buffer.byteLength(code), exports: meta.exports, diagnostics }
}
