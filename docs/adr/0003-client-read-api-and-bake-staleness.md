# ADR 0003 — Client read API and bake staleness (baked handles)

- **Status:** Accepted (2026-07-09; design phase — no code yet)
- **Date:** 2026-07-09
- **Deciders:** project author
- **Constitution touchpoints:** P5 (browser-first — no Node/schema weight in the client
  path), P6 (bundle-frugal, measured), P11 (content-addressed identity), P13 (bake is the
  only client delivery channel), P17 (honest claims)
- **Related docs:** [`guides/browser`](../../site/content/docs/guides/browser.mdx),
  [`bake/overview`](../../site/content/docs/bake/overview.mdx),
  [`reference/errors`](../../site/content/docs/reference/errors.mdx) (`StaleBakeError`);
  resolves issue #20

> Engineering decision record. Records *why* and what it costs, not the final reference prose.

---

## Context

The browser guide had client code import the **real descriptor** to use as the `unwrap()`
key:

```ts
import { config } from "./config.baked";
import { apiBaseUrl } from "./config.tesserae"; // <-- imports zod + every schema
config.unwrap(apiBaseUrl);
```

`config.tesserae` imports `zod` and constructs schemas, and a bundler cannot tree-shake a
schema that is a live property of an object passed to `unwrap()`. So the flagship
"zero runtime dependency" client — the whole point of bake removing "the real bundle
payload" (principles §1) — shipped `zod` and every client schema anyway. The same import
also **violates the design's own client-graph lint** ("no `*.tesserae.ts` reachable from a
client entry", bake defense stack / conditional.mdx cost note).

An empirical bundle test (esbuild `--bundle --minify`; structure now checked by
[`client-bundle.test.ts`](../../src/spikes/client-bundle/client-bundle.test.ts)) quantified it:

| client entry | minified | gzip | zod present? |
| --- | --- | --- | --- |
| imports the real descriptor | 328,078 B | 65,401 B | `ZodError`, `invalid_type`, `too_small` |
| imports a baked handle | 565 B | **393 B** | **none — fully absent** |

> **Note (2026-12-26): these sizes hold for one setup only.** Re-measured on 2026-12-25 with
> hand-written stand-ins (two schemas: `z.string().url()` and `z.enum([...])`; Node 24, gzip at
> the default level):
>
> | setup | descriptor path, min / gzip | baked handles, min / gzip |
> | --- | --- | --- |
> | esbuild 0.28.0, zod 4.4.3, `import { z }` | 327,441 / 65,090 B | 459 / 301 B |
> | Vite 8.0.16, zod 4.4.3 | 49,219 / 13,388 B | 454 / 295 B |
> | Vite 7.3.6, zod 4.4.3 | 50,377 / 13,751 B | 463 / 303 B |
> | webpack 5.106.2, zod 4.4.3 | 49,689 / 13,301 B | 485 / 314 B |
> | esbuild 0.28.0, zod 3.25.76 | 59,829 / 14,300 B | not measured |
>
> With esbuild and zod 4.4.3, parsing the same two schemas took 64,972 B gzip with
> `import { z }` and 16,252 B with `import * as z`. So the descriptor figure above reproduces
> with esbuild, but the ~166× multiplier is not portable: it depends on the bundler, the
> validator and how it is imported. The decision is unaffected, since a baked client contains
> no validator code. The committed
> [`client-bundle.test.ts`](../../src/spikes/client-bundle/client-bundle.test.ts) checks with
> esbuild which bundles contain the validator. It prints the sizes it measures and compares them
> with none of the figures here.

Identical runtime output. The descriptor path is ~166× larger gzip, entirely from `zod`.

The tension is structural: a **runtime** `StaleBakeError` requires the client to reference
the real (upgradable) descriptor so it can hash-check it — which is exactly what reships the
schema. You cannot have both a runtime staleness net *and* a schema-free client bundle.

## Decision

**Option 1 — baked handles + build-time staleness.**

1. **Bake emits a per-tessera handle.** For each client-target tessera, the generated
   `config.baked` module exports a lightweight **handle** — brand + `key` + identity hash +
   a phantom `Tessera<V>` type, **no schema** — alongside the public literal value and the
   ~30-line shim. Client code reads through the baked module only:

   ```ts
   import { config, apiBaseUrl } from "./config.baked";
   config.unwrap(apiBaseUrl); // typed, synchronous, zero runtime dependency
   ```

   It never imports the real descriptor. Types still flow through `import type` (erased at
   build, no runtime cost), so a library API typed `Scope<ConfigOf<typeof widgetTesserae>>`
   keeps working. The existing **client-graph lint** ("no `*.tesserae.ts` reachable from a
   client entry") is what enforces handle-only imports — Option 1 is what makes that lint
   satisfiable.

   > **Amendment (2027-01-02): the lint exempts one file, for ADR 0008's runtime document.**
   > The project author chose this on 2027-01-01
   > ([#81](https://github.com/rejifald/tessellum/issues/81), item 2), and accepted the amendment on
   > 2027-01-02, in [#91](https://github.com/rejifald/tessellum/pull/91).
   >
   > "It never imports the real descriptor" holds for code that reads **baked** values. ADR 0008
   > D2 and D3 bind a real descriptor in the browser, because a value that arrives at run time
   > has to be validated there. As worded, the lint would fail that recipe whenever the
   > descriptor lives in a `*.tesserae.ts` file. So the app keeps the document's descriptors in a
   > file of their own and exempts that file by name. The exemption costs those descriptors'
   > validator in the client bundle, and nothing else may live in the file.
   >
   > Importing a descriptor has no side effects in any runtime; what the lint guards is bundle
   > size. How the lint learns which files are client code stays open
   > ([ADR 0018](./0018-reachability-coverage.md) D9).

2. **`StaleBakeError` is a build-time guarantee in prod, plus an automatic dev-mode runtime
   check.** `bake --check` in CI re-derives every artifact and fails on drift — that is the
   production guarantee. On top of it, the generated module carries a **dev-only** runtime
   hash check for fast local feedback ("you changed a schema, re-bake"). It must be emitted
   so a prod build strips it entirely: the descriptor is reached only through a **dynamic
   import inside a `NODE_ENV !== "production"` branch** (or a separate dev module), never a
   static import. Proven by the original spike (structure now checked by
   [`client-bundle.test.ts`](../../src/spikes/client-bundle/client-bundle.test.ts); the sizes
   here are the spike's): the dynamic-import prod bundle is **414 B
   gzip with zod absent**, and the dev build code-splits the descriptor + zod into a lazily
   loaded chunk. A **static** descriptor import does *not* strip — it retains ~65 KB of zod in
   prod (the trap this clause exists to prevent).

   > **Note (2026-12-26): the dev check is a separate module, imported by the app**
   > ([#63](https://github.com/rejifald/tessellum/issues/63)). The project author chose this on
   > 2026-12-25: bake emits `config.baked.dev.ts`, and `config.baked.ts` carries no environment
   > guard and no reference to descriptors. It is the "separate dev module" form allowed above.
   > The app opts in behind its bundler's own dev flag, with Vite
   > `if (import.meta.env.DEV) void import("./config.baked.dev")`. The check is therefore not
   > automatic, as this decision and the Consequences below say it is. It reports when the dev
   > module loads, not at `unwrap()`, and does not run in `vite build --mode development`. The
   > lints allow exactly this: the dev flag, and descriptors reached only through
   > `config.baked.dev.ts`.
   >
   > The reason: bake emits one module for every bundler, and no single guard expression is
   > replaced by all of them. Checked on 2026-12-25 for #63 with a hand-written baked module that
   > reaches its descriptors by a guarded dynamic import, zod 4.4.3:
   >
   > | bundler | `process.env.NODE_ENV !== "production"` | `import.meta.env?.DEV` |
   > | --- | --- | --- |
   > | Vite 7.3.6 and 8.0.16, `build` | removed | removed |
   > | Vite, `build --mode development` | removed: the same file as production | removed |
   > | webpack 5.106.2, production | removed | not measured |
   > | esbuild 0.28.0, `--minify` | removed | kept: always false, the zod chunk is emitted |
   > | esbuild, `platform: "neutral"` | kept | kept |
   > | Rollup 4.27.4, no plugins | kept | kept |
   >
   > Where `process.env` is kept, the browser throws `ReferenceError` when the config module
   > loads. No committed test reproduces this table.

   > **Note (2026-12-28): with esbuild, the trap depends on the app's `package.json`.** If it says
   > `"sideEffects": false`, esbuild also drops a *static* descriptor import that production code
   > does not use. Checked on 2026-12-28 with esbuild 0.28.1 and zod 4.6.7 (`--bundle --minify`,
   > `NODE_ENV` defined as `"production"`), on a client that reads a baked value and passes statically
   > imported descriptors to the check inside the `NODE_ENV` branch:
   >
   > | `sideEffects` in the app's `package.json` | gzip | zod present? |
   > | --- | --- | --- |
   > | not set, or `true` | 93,207 B | yes |
   > | `false` | 292 B | no |
   >
   > The rule stands, here and in the Consequences below: bake emits one module for every app and
   > cannot rely on that field. A descriptor that production code uses as an `unwrap()` key keeps
   > zod under every setting. `client-bundle.test.ts` covers the row where the field is `true`.

   > **Note (2026-12-28): the dev check skips an entry whose origin is `unknown`.** Derived from
   > [ADR 0016](./0016-manifest-constrained-context.md) D3, which does not say it. The
   > project author confirmed it on 2026-12-28, and that `bake --check` covers such an entry. D3
   > records an entry as `unknown` when no module that the manifest reaches by static imports exports
   > it. Bake then has no module and no export name that `config.baked.dev.ts` could import.
   >
   > **Rejected: the dev module imports the manifest.** The manifest is "never imported by runtime
   > code" ([`bake/overview`](../../site/content/docs/bake/overview.mdx)), and it would bring the
   > server's descriptors into the client's development build.

## Options considered

- **Option 1 *(chosen)*** — handles + build-time staleness. Zero-dep client, runtime net
  moves to CI.
- **Option 2** — keep `unwrap(realDescriptor)`, accept `zod` in the client, and correct the
  "zero runtime dependency" claim. Rejected: concedes a flagship guarantee for a runtime net
  that `bake --check` already provides at build time.

## Consequences

**Positive**

- "Zero runtime dependency" is now literally true and measured (393 B gzip vs 65 KB) —
  honest per P6/P17.
- Resolves the browser-guide-vs-client-graph-lint contradiction.
- `import type` keeps cross-package `Scope` typing working with no runtime weight.

**Negative / costs**

- In **production** there is no runtime `StaleBakeError` net (the dev check is stripped):
  `bake --check` in CI is load-bearing and must be enforced. A stale bake that bypasses the
  gate reaches prod as a wrong/missing value (`NotInScopeError` or an outdated literal), not a
  runtime error. Documented prominently. (Dev builds *do* get the runtime check.)
- Bake must generate typed handles **and** a dev-only check wired through a dynamic import /
  separate dev module — a codegen surface, and a constraint (a static descriptor import would
  silently re-ship zod to prod, as the spike showed).

**Notes**

- Handles carry the identity hash for the opt-in runtime check and for `explain()`
  provenance; the shim still carries the `Scope` brand.
- Secret tesserae never get a client handle — bake never resolves secret values, so nothing
  secret is emitted (P14, unchanged).
- Test code and server code may still import real descriptors (they are not the client
  bundle); the lint scopes to client-reachable graphs only.
