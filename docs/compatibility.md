# Compatibility

| Framework | Dupin | SDK `apiVersion` | Verified with |
| --- | --- | --- | --- |
| 0.1.x | 0.1.x | 5 | `dupin ext check` and `dupin ext test` on all examples and migrations (macOS) |

`@dupin/framework` targets Dupin's documented extension SDK (`apiVersion: 5`). SDK type definitions are vendored in `vendor/dupin.d.ts` and refreshed via `bun run sync-sdk` in the framework repository. Dupin runs extensions on macOS only, while unit tests, type checks, and builds run on any OS with Node 22.18 or newer (npm, pnpm, yarn, or bun).

## Not supported by Dupin (so not exposed)

Because `@dupin/framework` compiles directly to Dupin's QuickJS runtime, features unavailable in Dupin are not exposed:

- **`AbortSignal`, timers, debounce, `console`, `Intl`, and `TextEncoder`:** Absent from Dupin's QuickJS extension runtime.
- **String and secret preferences:** Dupin supports `checkbox`, `select`, and `number` preferences only. Keep secrets out of preferences.
- **Persistent in-memory state:** Every call executes in a fresh JavaScript engine. Use page `state`, catalog `cursor`, or `storage` instead.
- **Automatic capability inference:** Capabilities must be declared explicitly in `package.json` and granted by the user. `validateManifest` checks consistency rather than inferring permissions.
