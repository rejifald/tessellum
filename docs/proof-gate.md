# The v0.1 proof gate: plan and rubric

[Registry §12](../site/content/docs/reference/decisions.mdx) decides whether v0.1 is tagged, by a
demo that must clearly beat t3-env plus hand-rolling. This page says how that demo is built and
fixes how it is judged, before any demo code exists. The demo itself is later work: the library
is still a placeholder (`src/index.ts`).

The project author decided three points on 2026-12-25
([#60](https://github.com/rejifald/tessellum/issues/60)): where the demo lives and what it
installs, the pass rule, and that §12 stands as written if v1 ships without client-bake.

## Where it lives and what it installs

The demo is a `demo/` folder in this repository, with its own `package.json`,
`pnpm-workspace.yaml` and lockfile, like `site/`. It installs tarballs of the commit under test,
so it goes through `exports` and `files` as a real consumer would. There are two: the library, and
`tessellum-cli`, which holds the `tessellum` command
([ADR 0016](./adr/0016-manifest-constrained-context.md) D3). A separate repository was not
chosen: it needs a prerelease on npm or CI access across repositories.

```bash
# from the repository root
pnpm install --frozen-lockfile
pnpm pack --out demo/tessellum.tgz   # prepack runs `pnpm build` first
pnpm --filter tessellum-cli pack --out "$PWD/demo/tessellum-cli.tgz"
cd demo
pnpm install --frozen-lockfile       # third-party packages, from demo/pnpm-lock.yaml
pnpm add ./tessellum.tgz ./tessellum-cli.tgz   # the commit under test
```

- **The second `pack` assumes that `tessellum-cli` is a workspace package of this repository.** It
  does not exist yet.
- **`demo/pnpm-workspace.yaml` allows esbuild's build script** (`allowBuilds`, `esbuild: true`).
  esbuild comes with the CLI, and without that line `pnpm add` fails with
  `ERR_PNPM_IGNORED_BUILDS`.
- **The committed `demo/package.json` lists neither package.** A lockfile records a
  tarball's hash, so once the packed files change, `pnpm install --frozen-lockfile` fails with
  `ERR_PNPM_TARBALL_INTEGRITY`. `pnpm add` writes the entries at run time. That edit is never
  committed, and `demo/.gitignore` lists the tarballs.
- **`demo/` needs its own `vitest.config.ts`.** Without one, Vitest uses the root config, whose
  `include` matches nothing in the demo.
- **Root tooling:** ESLint ignores `demo/`. Prettier does not, because the line count below
  depends on its formatting.

These commands were run with pnpm 11.5.3 on 2026-12-26, on a copy of this repository with the
placeholder library. The steps for `tessellum-cli` were run with the same pnpm on 2026-12-28, on
two stand-in packages outside this repository. The `tessellum bake` commands below cannot run until
the CLI exists.

## The five consumers

One file, `demo/tesserae.ts`, holds every `tessera()` call, and CI fails if another file in
`demo/` has one. All five consumers wait on the implementation, which has no issues yet, and on
Milestone A: identity ([#42](https://github.com/rejifald/tessellum/issues/42)) and errors
([#45](https://github.com/rejifald/tessellum/issues/45)).

| §12 consumer | Library parts | Also waits on |
| --- | --- | --- |
| 1. Node server | `bind` from `tessellum/node`, the file source, `keepLastGood`, `epoch()`, an injected clock | — |
| 2. Cloudflare Worker | `bind` from `tessellum/workers` | — |
| 3. Vite client | the manifest, the client bake target, the baked shim, `bake --check` | the `tessellum-cli` package (ADR 0016 D3), lockfile and wiring digest ([#47](https://github.com/rejifald/tessellum/issues/47), [#48](https://github.com/rejifald/tessellum/issues/48), [#49](https://github.com/rejifald/tessellum/issues/49)), manifest sandbox ([#50](https://github.com/rejifald/tessellum/issues/50)), coverage ([#52](https://github.com/rejifald/tessellum/issues/52)) |
| 4. Planted leak | everything in 3, plus the leak scan | everything in 3, leak scan ([#51](https://github.com/rejifald/tessellum/issues/51)) |
| 5. Vitest suite | `bind` and `literal` from `tessellum`, `secretLiteral` from `tessellum/testing` | — |

**The release-scope fork** ([ROADMAP](../ROADMAP.md#build-horizon)) does not change the gate:

- **v1 ships at phase 3:** all five consumers exist when the gate is applied.
- **v1 ships at phase 2:** consumers 1, 2 and 5 can be built and run in CI, but 3 and 4 cannot
  exist. §12 stands, so v0.1 is not tagged until client-bake exists.

## CI

One `proof-gate` job in `.github/workflows/ci.yml` runs the commands above, then the tests of
consumers 1, 2 and 5, then the client build with `tessellum bake --check`, then the leak proof.

### Proving the planted leak

`demo/leak/planted.ts` and `demo/leak/near-miss.ts` each hold one string, taken verbatim from the
fixtures ADR 0017 will fix ([#71](https://github.com/rejifald/tessellum/issues/71)). The client is
built once with each, and nothing else differs. The build puts the fixture in a chunk of its own
that keeps its name (`planted-<hash>.js`), because the scan reports emitted assets, not sources.

1. **Near miss:** `tessellum bake --check` must exit 0. This also shows that the setup has no
   drift, so the next failure can only come from the plant.
2. **Plant:** the step below passes only if the check exits non-zero **and** a leak-scan finding
   names the planted file.

```bash
set -euo pipefail
if pnpm exec tessellum bake --check >report.txt 2>&1; then
  echo "the planted leak was not caught"; exit 1
fi
grep -Eq '\[high-entropy\].*/planted-[^/]*\.js:' report.txt ||
  { echo "bake failed, but not on the plant"; cat report.txt; exit 1; }
```

A crash exits non-zero too, but prints no finding, so it does not count as a catch, even if its
stack trace names the file. The step was tried against a stub CLI: it passed on a catch, and
failed on a miss, a crash naming the file, drift, and a finding in another file. The pattern
follows the report shown in [Leak scan](../site/content/docs/bake/leak-scan.mdx); if ADR 0017
changes that format, the pattern changes with it.

## The rubric

Fixed on 2026-12-26. It changes only by a dated note here, made before any lines are counted.

### The baseline

`@t3-oss/env-core` 0.13.11, the latest version on npm on 2026-12-26, with the same zod as the
demo. "Hand-rolling" is the code an app must own to pass the same consumer tests, with no other
package:

1. **Node:** re-reading the file on a throttle, failing on an invalid edit, coasting on the last
   good value for a bounded time, a change counter, and a wrapper that keeps secrets out of
   `JSON.stringify` and `console.log`.
2. **Worker:** `createEnv` called in the handler with the request's `env`, and the same wrapper.
3. **Vite client:** `createEnv` with `clientPrefix` and `import.meta.env`.
4. **Planted leak:** a script that scans the built assets, fails on the plant and passes the near
   miss.
5. **Vitest:** `createEnv` with a literal `runtimeEnv`.

The baseline is written to win. If someone shows a shorter one that passes the same tests, that
one counts.

### Call-site lines

Each side has a folder per consumer: `demo/with-tessellum/<n>/` and `demo/with-t3-env/<n>/`. A
script in the CI job formats both with the root Prettier config and counts every line there that
is not blank and not only a comment. That includes imports, `bind` or `createEnv` calls, reads,
the bake manifest, hand-rolled helpers, and the `package.json` script line that runs the check in
consumer 4.

- **Not counted, but published beside the result:** each side's one declaration file (keys,
  schemas, defaults, exposure, docs), application code both sides share, generated files, tests
  and fixtures.
- **A helper used by several consumers** counts once, for the first consumer in the list that
  uses it.
- **A tie is not fewer.**

### The four guarantees

| Guarantee (§12) | The test that shows it |
| --- | --- |
| Per-request Worker binding | In workerd, without Node compatibility: two overlapping requests to one Worker module, with different `env` bags. Each response carries its own bag's values. |
| Fail-closed secrets | A tessera with no `exposure` is read, then passed to `JSON.stringify`, which throws `ExposureError`. Listing the same tessera in `targets.client` fails the bake. |
| A build that fails on a planted leak | The two CI steps above: the near miss passes, the plant is caught by name. |
| Tests without env mutation | Consumer 5 passes with `process.env` replaced by a proxy that throws on any write or delete. |

The same tests run against the baseline, and its results are published too. t3-env 0.13.11 takes
any object as `runtimeEnv`, so it can already bind two bags in one process and be tested without
touching `process.env` (tried in Node on 2026-12-26). Where the baseline passes, the write-up
compares lines and does not say the incumbents cannot do it.

### Asterisks

An asterisk is any of these:

- a test that is skipped, retried, or passes only with an active leak-scan waiver
- a second copy or a per-runtime version of the tesserae file
- a patch to the library, or a workaround in the demo for something the docs say the library does
- a guarantee that needs a setting or a limit the claim does not mention

Limits the docs already state, such as split strings evading the scan, are not asterisks as long
as the demo claims nothing beyond them.

### The pass rule

The demo passes only if all three hold:

1. All four guarantees are shown by a passing test.
2. Every one of the five consumers has fewer call-site lines than the baseline.
3. There is no asterisk.

The project author applies the rule to the finished demo, on the commit to be tagged and from that
commit's CI output. There is no partial pass. A fail means v0.1 is not tagged: publish the demo
and the learnings, and stop.
