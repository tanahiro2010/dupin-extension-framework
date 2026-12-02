# Changelog

## 0.1.0

First (unreleased) version; nothing has been published to npm.

- `defineExtension`, `createAdapter`, typed `defineAction` with runtime payload validation
- Command system: tokenizer, parser (`valid`/`incomplete`/`invalid`), nested commands, suggestions
- `defineView`, `defineForm`, `definePreferences`, `defineStorage`, `defineCatalog`
- Middleware and plugins with typed context
- Test client with mock host, manifest validation and generation, Markdown docs generation
- `dupin-fw` CLI (`create`, `build`, `check`, `dev`, `types`, `test`, `docs`)
- Runs on Node 22.18+ with npm, pnpm, yarn or bun: the package ships compiled `dist/`, bundles with esbuild, scaffolds `node:test` tests, and `create` accepts `--pm` and `--framework`
- Verified against Dupin apiVersion 5 with `dupin ext check` / `dupin ext test`
