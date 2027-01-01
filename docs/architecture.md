# Architecture: the internal seams

What the first `bind` must be built around, in one order. The decisions are already made in
[`principles.md`](../principles.md), the [ADRs](adr/README.md) and the site pages; this note
collects them and makes none. Each statement links what settles it, and that source wins if the two
disagree. What main does not settle is under [Open](#open). No library code exists yet, and which of
these parts ship in v0.1 is decided in [#66](https://github.com/rejifald/tessellum/issues/66), not
here.

## 1. Resolution pipeline

One pipeline serves the three doors. They differ in how much of it runs at bind:

1. **Wiring checks.** One entry per tessera, no collision created by wiring, no non-secret tessera
   on a secret name ([wiring rules][wiring], [P20][gates]). Two rules put them first: they check
   shape, not values ([wiring rules][wiring]), and the discriminant is itself read under its wired
   name ([wiring a group][group]).
2. **Discriminants and `when()` conditions.** The discriminant is resolved and validated before any
   other value ([discriminant-first][disc]); P18 resolves conditions as eagerly, in every bind mode
   ([P18][gates]). Both must be `snapshot`, checked again here against the descriptor being bound
   ([`LiveDiscriminantError`][live-disc]).
3. **The required set.** Plain entries plus the active branch's members
   ([discriminant-first][disc]). Active branches of two groups that claim one key with different
   descriptors conflict here ([lookup and errors][lookup]).
4. **Presence.** Sources are tried in order ([`sources`][descriptor]). If none produces a raw value
   and there is no `default`, the tessera is missing ([`MissingConfigError`][missing]), unless it is
   optional ([`rule()`][rule]).
5. **Validation.** A default is validated exactly like a sourced value, and every validation site
   checks for a thenable ([Defaults that bypass validation; Async validators][eval]).
6. **Rules.** `rule()` runs once its dependencies have validated ([`rule()`][rule],
   [`RuleViolationError`][variant-errors]), and again at every pin, never at `unwrap()`
   ([P18][gates]).

| Step | `bind` | `bind.lazy` | `bind.unchecked` | A failure at bind |
| --- | --- | --- | --- | --- |
| 1. Wiring ([P20][gates]) | yes | yes | yes | throws at once: `DuplicateWiringError`, `WiringCollisionError`, `WiringExposureError` ([wiring rules][wiring]) |
| 2. Discriminants, conditions ([P18][gates]) | yes | yes | yes | throws at once: `LiveDiscriminantError` when one is live ([live discriminants][live-disc]), `MissingDiscriminantError` when there is no value and no default ([discriminant-first][disc]) |
| 3. Required set ([discriminant-first][disc]) | yes | yes | yes | throws at once: `DescriptorMismatchError` with the variant context ([lookup and errors][lookup]) |
| 4. Presence ([three doors][doors]) | yes | yes | first read | joins `MissingConfigError` ([errors][missing]) |
| 5. Validation ([three doors][doors]) | yes | first read | first read | joins `MissingConfigError` ([errors][missing]); a thenable throws `AsyncValidatorInSyncBindingError` at once ([errors][thenable]) |
| 6. Rules ([`rule()`][rule]) | yes | yes; dependencies become eager | [open](#open) | throws `RuleViolationError` ([errors][variant-errors]) |

- **`bind.unchecked` is not empty.** The doors table says it checks "nothing" at bind
  ([three doors][doors]). That is about presence and validation: P20 puts step 1 in every door, and
  P18 puts step 2 in every bind mode ([gates][gates]).
- **The table is not every bind error.** These fail at bind too, and no source says in which step:
  `UnknownWiringError`, `NoWiringError`, `SecretLiteralError`, `WiringSkewError` and
  `ReservedKeyError` ([errors][variant-errors]); `CoherenceGroupSourceError`
  ([ADR 0004, D2][adr4]); `InheritanceExposureError` and `InheritanceCycleError`, which
  construction may catch first ([ADR 0001, guardrails][adr1-guards]). For
  `InheritanceFreshnessError` that ADR does not say whether construction or bind throws it.
- **`ExposureMigrationError` comes before any identity check.** Bind first compares the exposure
  recorded in the lockfile ([errors][variant-errors]).
- **Two refusals at bind have no error name.** A secret tessera on a provider that is neither
  secret-class nor declares `holdsSecrets` ([pairing][pairing]), and a provider implementation
  without an id on a target that bake covers ([`bind`][binding]).
- **`MissingConfigError` is one error for the whole set,** active-branch members included
  ([discriminant-first][disc]).
- **An `AsyncBinding` does its reads later.** It validates at `ready()` or `snapshot()`
  ([errors][missing]) and pins the discriminant at `ready()` ([A live discriminant][cond]).
- **Where `when()` slots in.** Its runtime is planned for v0.2 ([registry, row 44][registry]). Its
  condition resolves in step 2, in every bind mode ([P18][gates]), and its members join the set in
  step 3 when it holds ([`when()`][when]). Steps 4 to 6 do not change. Step 2 must keep "a source
  produced a non-empty value" apart from "the default was used", because `"set"` ignores defaults
  ([`when()`][when]).
- **An inherited tessera** runs its own order inside steps 4 and 5: its own sources, else the base
  through the base's own declaration and schema, then the data-only ops, then the target's schema;
  else the target's default ([ADR 0001, D3][adr1]).
- **`unwrap()` looks up in a fixed order:** exact identity, then a member of an inactive branch
  (`InactiveVariantError`), then a key collision with a direct or active tessera
  (`DescriptorMismatchError`), then `UnboundTesseraError` ([lookup and errors][lookup]).

## 2. Source injection

A descriptor names its sources as data, and the implementations are injected at bind
([P5][gates]). Capability comes only from the bind entry point, never from wiring data
([P20][gates]):

| Entry | What its `bind` can resolve |
| --- | --- |
| `tessellum` | `literal()` entries only; a bare `env` or `file` ref is `NoWiringError` ([entry points][entries]) |
| `tessellum/node` | also `process.env` and files, through `node:process` and `node:fs` imported at module scope ([secrets][browser]) |
| `tessellum/workers` | also the env bag, a required option of each bind ([entry points][entries]) |
| `tessellum/async` | async providers, and `process.env` for a bare entry ([color][color]); it re-exports the Node combinators ([entry points][entries]) |

**The guarantee is a property of the module graph.** P7 calls it structural, not a policy check
([P7][gates]): the code that can read an environment is not in the browser bundle
([secrets][browser]). In modules, that means:

- No module reachable from the core entry imports `node:*` or a source resolver.
- Each runtime entry imports the shared bind code and hands it its own resolvers. The shared code
  never imports a resolver, not even behind a runtime check.

**The test.** The first `bind` PR adds one that bundles the core entry and asserts that no such
module is in the graph ([#58](https://github.com/rejifald/tessellum/issues/58)).

**The boundary.** The property covers the core entry, not what an app imports beside it. A browser
build that imports `tessellum/node` fails on its `node:` imports ([secrets][browser]).
`tessellum/async` is [open](#open).

## 3. The scope table behind `pick()`

- `pick()` builds a new runtime table that holds only the picked entries. It is not a view over the
  root with a narrower type ([P12][gates]; [`pick()` as a type-only fiction][identity]).
- Reading anything else throws `NotInScopeError` ([`Snapshot`][snapshot]).
- `pick()` pins, so a scope taken from a `LiveBinding` is one consistent cut ([P9][gates];
  [`LiveBinding`][live]).
- Picking a group puts the discriminant and every branch in the table ([scopes][scopes]).
- The `Scope` brand is a string key, so it can be forged. The table prevents mistakes; it is not a
  sandbox ([P12][gates]).

## 4. Cache and epoch

**What a live binding stores**

- **One file read per staleness window,** shared by every tessera that file feeds
  ([The syscall amplifier][runtimes]). Provider keys expire one by one, unless a `coherent` group
  ties them ([reading][reading]).
- **A memo per tessera, keyed on `(resolvedSourceIndex, rawString | ABSENT)`.** The validator runs
  again only when the key changes. The index records which source won, and `ABSENT` keeps "default
  used" apart from a raw value equal to the default ([Cache keys that lie][eval]).
- **An error slot for an invalid tessera.** `snapshot()` still succeeds, and only reading that
  tessera throws ([One bad tessera][eval]).
- **A poisoned slot skips the staleness window,** so recovery takes one read ([Boot-validated
  green][eval]). A source that is down is not invalid: its cached value is served within
  `maxStalenessMs`, then `SourceUnavailableError` ([Invalid is not unavailable][eval]).

**When `epoch` moves**

| Event | Epoch |
| --- | --- |
| A newly accepted value | bumps ([freshness][epoch]) |
| Valid to invalid, and back to valid | bumps each time ([live config][epoch-live], [recovery][epoch-recovery]) |
| Identical bytes read again | stays ([live config][epoch-live]) |
| `set()` succeeds | installs the parsed value in the cache, then bumps ([P19][gates]) |
| `set()` on a discriminant | stays: the write is staged until `refresh()` ([switching a variant][staged]) |
| A write fails | stays, and the cache is untouched ([when things fail][fails]) |

## 5. Binding color

- **Computed from the entries.** Any async entry or chain link gives an `AsyncBinding`; else any
  live tessera gives a `LiveBinding`; else a `Snapshot` ([`bind`][binding]; [Chains must carry
  color][eval]). An implementation declares its color; it is never guessed ([Chains must carry
  color][eval]).
- **One runtime shape, three type views.** Every binding has the full surface: on a `Snapshot`,
  `ready()` is already resolved, `epoch` stays 0 and `set()` throws `NotWritableError`
  ([`bind`][binding]). The types narrow what you may call, not what exists ([Degraded types][eval]).
- **Runtime must know the color too.** An annotation such as `Tessera<string>` erases freshness from
  the type, so touching `.value` or `.values` on a live or async binding throws
  `LivenessViolationError` ([Type widening][eval]; [errors][variant-errors]).

## Open

Main contradicts itself or is silent on these. This note does not pick an answer.

- **Where the validation cache may live.** P3 forbids a "module-scope cache" ([gates][gates]). The
  Workers rule relies on a "per-process validation cache keyed on `(tessera identity hash,
  rawString)`" ([Workers global-state trap][runtimes]; [Workers guide][workers]). Such a cache
  outlives every binding and holds raw values.
- **What that cache costs, and its key.** It needs the identity hash on every bind.
  [ADR 0013](adr/0013-identity-hash-and-wire-format.md) is Proposed, and its first draft (D3)
  computes the hash only for a fallback lookup, an error or a lockfile. The revision is
  [#67](https://github.com/rejifald/tessellum/issues/67).
- **The error for a tessera reachable twice.** `DuplicateWiringError` ([P20][gates]) or
  `AmbiguousTesseraMembershipError` ([Branch tesserae bound directly][cond]):
  [#46](https://github.com/rejifald/tessellum/issues/46). Step 1 uses P20's name.
- **The error base class:** [#45](https://github.com/rejifald/tessellum/issues/45). A draft for both
  error questions is [#68](https://github.com/rejifald/tessellum/issues/68).
- **Whether a browser build can reach `tessellum/async`,** which re-exports the Node combinators:
  [#56](https://github.com/rejifald/tessellum/issues/56).
- **How a provider implementation reaches `bind`.** Wiring data holds "provider impl *ids*"
  ([P20][gates]), but the implementation is passed to `provider(tessera, impl, key?)`, and `bind`
  has "NO sources argument" and no option that takes one ([`bind`][binding]). No issue yet.
- **How presence tells an optional tessera from a missing one.** The rule example makes a tessera
  optional through its schema, `.optional()` ([`rule()`][rule]). P4 forbids looking inside a schema
  ([P4][gates]), and `bind.lazy` defers validators ([three doors][doors]). No issue yet.
- **`rule()` under `bind.unchecked`.** Rules run "at bind" ([P18][gates]) and make their
  dependencies eager "even under `bind.lazy`" ([`rule()`][rule]); no page names `bind.unchecked`. No
  issue yet.
- **A discriminant that has a value but an invalid one.** It is validated in step 2
  ([discriminant-first][disc]), but only the missing case has a named error. No issue yet.

[gates]: ../principles.md#2-hard-constraints-the-gates
[eval]: ../principles.md#evaluation--validation
[runtimes]: ../principles.md#runtimes--freshness
[identity]: ../principles.md#identity--cross-package-di
[cond]: ../principles.md#conditional-config-variants--writes
[adr1]: adr/0001-tessera-inheritance.md#d3--validation-layered--inherited-declaration-first-transform-then-current-declaration
[adr1-guards]: adr/0001-tessera-inheritance.md#guardrails-each-a-named-fail-closed-error
[adr4]: adr/0004-async-snapshot-coherence.md#d2--a-group-resolves-to-a-single-source-cross-source-groups-are-refused-at-bind
[wiring]: ../site/content/docs/concepts/binding.mdx#wiring-deployment-wiring-not-contract
[color]: ../site/content/docs/concepts/binding.mdx#async-entries-color-the-binding--and-the-type-says-so
[doors]: ../site/content/docs/concepts/binding.mdx#the-three-doors
[group]: ../site/content/docs/concepts/conditional.mdx#wiring-a-group
[disc]: ../site/content/docs/concepts/conditional.mdx#discriminant-first-resolution
[live-disc]: ../site/content/docs/concepts/conditional.mdx#discriminants-are-snapshots--always
[lookup]: ../site/content/docs/concepts/conditional.mdx#lookup-precedence-and-errors
[when]: ../site/content/docs/concepts/conditional.mdx#when-presence-conditional-requirements
[rule]: ../site/content/docs/concepts/conditional.mdx#rule-arbitrary-cross-tessera-checks
[scopes]: ../site/content/docs/concepts/conditional.mdx#scopes
[epoch]: ../site/content/docs/concepts/freshness.mdx#epoch-rebuilding-what-you-constructed
[pairing]: ../site/content/docs/concepts/secrets.mdx#pairing-runs-both-directions
[browser]: ../site/content/docs/concepts/secrets.mdx#a-secret-cannot-resolve-in-a-browser--structurally
[workers]: ../site/content/docs/guides/cloudflare-workers.mdx#per-request-eager-bind-is-close-to-free
[reading]: ../site/content/docs/guides/database-config.mdx#reading
[staged]: ../site/content/docs/guides/database-config.mdx#switching-a-variant-from-the-database
[fails]: ../site/content/docs/guides/database-config.mdx#when-things-fail
[epoch-live]: ../site/content/docs/guides/live-config.mdx#rebuild-the-pool-on-epoch
[epoch-recovery]: ../site/content/docs/guides/live-config.mdx#safe-and-the-hardened-pool-rebuild
[entries]: ../site/content/docs/reference/api.mdx#entry-points
[descriptor]: ../site/content/docs/reference/api.mdx#tesseraconfig--the-descriptor
[binding]: ../site/content/docs/reference/api.mdx#binding--where-values-live
[snapshot]: ../site/content/docs/reference/api.mdx#snapshot--pinned-immutable
[live]: ../site/content/docs/reference/api.mdx#livebinding--poll-on-read-freshness
[missing]: ../site/content/docs/reference/errors.mdx#missingconfigerror
[thenable]: ../site/content/docs/reference/errors.mdx#asyncvalidatorinsyncbindingerror
[variant-errors]: ../site/content/docs/reference/errors.mdx#variants-and-write-errors-summary
[registry]: ../site/content/docs/reference/decisions.mdx#design-readiness-hardening--the-v01-gate-4163
