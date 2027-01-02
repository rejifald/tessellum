# ADR 0013 — Identity hashing and the content-address wire format

- **Status:** Proposed (2026-07-24; revised 2026-12-26 after a review against the spec and the
  Accepted ADRs, #67; design phase — no code yet; awaiting author ratification)
- **Date:** 2026-07-24
- **Deciders:** project author
- **Constitution touchpoints:** P1 (the descriptor is inert data — construction performs zero
  computation-with-side-effects; the hash is pure and must not be cached *on* the frozen
  object), P2 (the descriptor round-trips as JSON — identity is computed over the serializable
  subset and must survive a round-trip), P4 (BYO Standard Schema; the validator exposes only
  `validate()`, so identity can never introspect a schema — the floor is revalidate-on-fallback),
  P5 (browser-first, runtime-universal core — the hash runs in the browser), P6 (bundle-frugal,
  zero runtime dependencies, measured budgets — xxh128 and the canonicalizer are vendored code
  against the 10 kB core budget), P11 (content-addressed identity with a frozen field list —
  this ADR pins how that list is serialized, hashed, and rendered), P18 (conditional structure
  is a relation, tagged from day one — the `$when`/`$variants` wire shapes are identity-bearing)
- **Related docs:** [`concepts/identity`](../../site/content/docs/concepts/identity.mdx)
  (the field list, the `tesserav1|`/`tesserav1:xxh128:` forms, the compatibility table),
  [`concepts/conditional`](../../site/content/docs/concepts/conditional.mdx) (the `$variants`
  wire example, the `relv1|` relation address, and the `$when` node this ADR adds),
  [`reference/api`](../../site/content/docs/reference/api.mdx) (§Identity `identityOf`; the
  `when()` signature; `explain(): Provenance`), [`principles.md`](../../principles.md) P4 / P11 /
  P18; resolves issues #41, #42, #43, #54, #55, and the wire-format half of #44
- **Builds on:**
  - [ADR 0007](./0007-cross-install-identity-and-library-consumption.md) — structural equality
    over the frozen field list is the authoritative cross-install guarantee; the hash is only an
    index. This ADR pins the index's bytes without disturbing that ordering.
  - [ADR 0004](./0004-async-snapshot-coherence.md) — added `version` to `Provenance` as the
    provider CAS token; this ADR gives `Provenance` its one canonical definition (#55).
  - **ADR 0012** (pending) — the v0.1/v0.2 scope cut defers the `when()` *runtime* to v0.2. This
    ADR discharges that cut's standing obligation: the `when()` *wire shape* is reserved now, so a
    v0.1 lockfile stays forward-readable when v0.2 turns the runtime on (#44).

> Engineering decision record, kept apart from the published design site (which presents the
> library "as if it existed"). Records *why* and what it costs, not the final reference prose.

---

## Context

`identityOf()` is among the first primitives that must exist: the three-way `unwrap()` contract,
`DescriptorMismatchError`, `unify`, the lockfile's declared→effective map, and every relation's
content address all depend on a descriptor having a stable, cross-runtime identity. The field
*list* is settled (P11, [`concepts/identity`](../../site/content/docs/concepts/identity.mdx)) —
what is **not** settled, and what blocks the first line of code, is how that subset is
serialized, hashed, rendered, and referenced from other artifacts. Five findings converge here:

- **#42 — no implementation decision.** xxh128 + RFC 8785 (JCS) canonicalization is non-trivial
  code that must run in a zero-dependency browser core against the only budget CI enforces (10 kB).
  Nothing records where the code comes from, when the hash is computed (eager vs. lazy), or
  whether the runtime needs it at all.
- **#41 — the rendered form is ambiguous.** The docs show two strings for "the identity":
  `tesserav1|…` (as a hash *preimage* prefix at [`identity`](../../site/content/docs/concepts/identity.mdx):42,
  and as a *reference* inside a relation at [`conditional`](../../site/content/docs/concepts/conditional.mdx):236)
  and `tesserav1:xxh128:…` (as `identityOf()` output at [`identity`](../../site/content/docs/concepts/identity.mdx):56).
  The digest width is unstated and the examples disagree (32-hex elided vs. 16-hex literals).
- **#43 — two names for one field.** The identical wire descriptor is `"sources": […]` at
  [`identity`](../../site/content/docs/concepts/identity.mdx):92 and `"refs": […]` at
  [`conditional`](../../site/content/docs/concepts/conditional.mdx):240.
- **#54 — `schemaId` names a mechanism that cannot exist.** It is described as "a vendor
  fingerprint of the schema, or your explicit `version`", but Standard Schema exposes no
  per-schema fingerprint (only `~standard.vendor`, a *name*, and `~standard.version`, the *spec*
  version) — and P4 forbids introspecting the validator. The docs even contradict themselves:
  `schemaId` renders as a plain `"2"` at [`identity`](../../site/content/docs/concepts/identity.mdx):96
  but as a hashed `"std1|4be0…"` at [`conditional`](../../site/content/docs/concepts/conditional.mdx):241.
  P4's reference to "the ADR-0004-style ladder" is also ambiguous — in *this* repo ADR 0004 is
  async coherence; the intent is StitchAPI's ADR 0004.
- **#55 — `Provenance` has two shapes and no definition.** `explain()` returns it and ADR 0004
  adds `version` to it, but no document declares the type. Two print an example, and they
  disagree: [`binding`](../../site/content/docs/concepts/binding.mdx):196-203 has
  `"resolved": { "source": "env", "key": … }` (`README` :106 abbreviates it), and
  [ADR 0001](./0001-tessera-inheritance.md):286-297 has `"resolved": { "kind": "inherit", "from": …, "source": { "env": … }, "transform": … }`.
- **#44 (format half) — `$when` is unspecified.** [`conditional`](../../site/content/docs/concepts/conditional.mdx)
  asserts the relation wire is recursive and tagged with three node kinds, but only shows
  `$variants`. `$when` cannot be emitted, canonicalized, or hashed.

These are one decision, not six: they all concern the bytes of content-addressed identity, and
they must be fixed *together* so the preimage is internally consistent. The wire format is a
forward-compatibility contract the moment v0.1 writes its first lockfile — this is the last cheap
day to pin it.

---

## Decision drivers

- **P11 / ADR 0007 — structural equality is authoritative; the hash is an index.** Whatever this
  ADR decides about hashing must not put the hash on the correctness path: a reference read never
  needs it, and a crafted collision must never forge a match.
- **P4 — no schema introspection, ever.** Any identity contribution derived from the validator is
  forbidden. `schemaId` can only carry what the *author* declares, and the always-on
  revalidate-on-fallback floor is what makes an absent discriminator safe.
- **P6 — every byte is measured against 10 kB.** The canonicalizer and hash are core payload;
  they must be minimal, and the choice must be reducible to a measured delta.
- **P2 — round-trip stability.** Identity is computed over the *normalized effective* subset, so
  a descriptor that is serialized and reconstructed must hash identically.
- **Cross-runtime determinism.** `identityOf()` must produce the same string in a browser, in
  Node, in Deno, and inside bake — one canonical form, one implementation, no per-environment
  divergence. (This is also the seam through which the future polyglot spec, #8, reproduces
  identity in another language.)
- **One rendering.** A single user-visible string for "the identity", used everywhere a digest is
  written down, beats two forms readers must reconcile.

---

## Decision

Six sub-decisions, **D1–D6**. Two choices inside them are left open and marked **For the author**:
the exposure of a `when()` condition (D5) and the shape of `Provenance` (D6). Each lists its options
and a recommendation. Accepting this ADR means recording which option was picked.

### D1 — The field name is `sources`, input and wire alike (#43)

The declared source-reference list is **`sources`** everywhere it is serialized — the constructor
input, the identity subset, the `DescriptorMismatchError` rendering, and every relation-embedded
descriptor. `refs` is retired as a *field* name; it survives only as informal English ("a
tessera's declared refs" in P20 prose = "its `sources`"). Input and wire share the name because
P2 makes the descriptor its own serialization — a rename-on-serialize would be a gratuitous second
vocabulary. **Sweep:** [`conditional`](../../site/content/docs/concepts/conditional.mdx):240
`"refs"` → `"sources"`.

### D2 — One rendered form: `<scheme>v1:xxh128:<32-hex>`; the `|` form is preimage-only (#41)

There are exactly two byte-strings in the identity system, with disjoint jobs. In both, `<scheme>`
is `tessera` or `rel`, so `<scheme>v1` is `tesserav1` or `relv1`:

1. **The hash preimage** — the bytes fed to xxh128, *never surfaced*:
   `preimage = "<scheme>v1|" + JCS(subset)`. The `|` (0x7C) is a domain separator (JCS output
   begins with `{`, so the boundary is unambiguous).
2. **The rendered identity** — the one string users and artifacts ever see:
   `"<scheme>v1:xxh128:<hex>"`, e.g. `tesserav1:xxh128:621e56cc…`. It is returned by
   `identityOf()`, printed in errors, listed in `unify` aliases, **and** used as the reference
   form inside relations (`"on"`, `"base"`, `"id"`) and lockfile entries.

The bytes, so that any implementation gets the same digest:

- **Algorithm.** `xxh128` is the 128-bit variant of XXH3, with seed 0 and the default secret.
- **Input.** The whole preimage encoded as UTF-8, prefix included, with no byte-order mark and no
  trailing newline. JCS writes a non-ASCII character as itself, not as a `\u` escape, and does not
  normalize Unicode. A string with an unpaired surrogate has no UTF-8 form, and RFC 8785 makes it an
  error: it is refused like any other non-JSON value, with a `TypeError` at construction (P2).
- **Output.** The full 128 bits in xxHash's canonical (big-endian) order, high 64 bits first,
  rendered as exactly 32 lowercase hex characters. Leading zeros stay; the digest is never truncated.

The algorithm tag (`xxh128`) is in the string so a future hash migration is legible rather than
silent. **Sweeps:** the `tesserav1|<hex>` *reference* form
([`conditional`](../../site/content/docs/concepts/conditional.mdx):236) and the `relv1|<hex>` id
forms (:78, :167, :249) become `tesserav1:xxh128:<hex>` / `relv1:xxh128:<hex>`; all 16-hex example
digests widen to 32-hex. (The `"<scheme>v1|" + JCS` form remains, correctly, only as the *preimage*
description at [`identity`](../../site/content/docs/concepts/identity.mdx):42.)

### D3 — Vendored xxh128 + a scoped JCS encoder; computed lazily, memoized off-descriptor; one shared canonicalizer (#42)

- **Source.** Vendor a minimal **xxh128** (xxHash is BSD-2-Clause; zero runtime dependency, P6).
  Canonicalization is a **JCS-conformant encoder scoped to the value shapes a preimage can
  contain** — not a general RFC 8785 library over arbitrary JSON. The top-level fields are known and
  typed; only the open-valued ones carry arbitrary `Json`: `default`, a `{ literal: Json }` source
  ref ([`api`](../../site/content/docs/reference/api.mdx):45), a predicate's `equals`/`in` operands
  and an inherit op's operands (D5). The full JCS number/string/array/object rules are implemented
  *for those values only*. The output is byte-for-byte JCS, so it stays reproducible by an
  independent (polyglot) implementation; the code just need not handle shapes that cannot occur.
- **Timing.** The hash is **pure** and computed **lazily, on first need**, memoized in a
  module-level `WeakMap<descriptor, string>` — **never** written onto the frozen descriptor (P1
  forbids caching on it, and it is frozen regardless). Construction computes nothing (P1).
- **Does the runtime need it?** Yes: every eager bind looks up the validation cache with it. A read
  by reference never hashes, and **structural equality over the normalized subset is the
  authoritative comparison** (ADR 0007) and needs no digest. The hash is an index with four uses:
  the validation cache (next bullet), a hash-fallback or `unify` lookup, rendering an error or a
  warning, and bake's artifacts (the lockfile, the client handles, references inside relations).
- **The validation cache keys on `(identity, schema instance, raw)`.** This is the per-process cache
  that makes a per-request eager bind cheap ([`principles.md`](../../principles.md):328-330,
  [`cloudflare-workers`](../../site/content/docs/guides/cloudflare-workers.mdx):102). Both pages key
  it on `(identity, raw)`, which is not enough. Under D4 two tesserae with different schemas and no
  `version` have one identity, so they would share an entry, the second schema would never run, and
  the revalidation floor D4 relies on would be gone.
  - The schema instance is the validator object, compared by reference. This is the key
    [`principles.md`](../../principles.md):352 already gives for hash-fallback reads
    ("per descriptor-hash × caller instance"). It replaces the `(identity, raw)` memo key in
    [ADR 0001](./0001-tessera-inheritance.md):281.
  - An absent raw has its own key, as [`principles.md`](../../principles.md):250-253 requires. The
    validator's input is then the `default`, which only the identity covers, so an entry written by
    another descriptor object counts only if the two subsets are structurally equal. For a sourced
    raw the result depends on the schema and the raw alone, so a digest collision changes nothing.
  - **Cost:** two installed copies of a package no longer share entries, because each has its own
    schema object, and a schema built inside a request handler never hits.
- **One implementation, not two.** Bake (on Node) reuses the **same** canonical form and hash as
  the runtime — the lockfile's content addresses must equal runtime `identityOf()` byte-for-byte,
  so a second implementation is a divergence risk, not an optimization. There is one canonicalizer.
- **Normalization (the preimage subset).** Compute over the *effective* descriptor: `exposure`
  absent → `"secret"`; `freshness` absent → `"snapshot"`; `sources` absent → `[{ "env": <key> }]`;
  a `{ provider }` ref without `key` → `{ "key": <the tessera's key>, "provider": … }`, which is the
  name [`testing`](../../site/content/docs/guides/testing.mdx):314-332 reads; `schemaId` absent →
  **omit the key** (D4); `default` absent → omit the key. A field present with its defaulted value
  and a field omitted therefore hash identically (P2 round-trip). JCS sorts object keys, so field
  order is not hand-maintained.
- **Size: not measured yet.** No number can exist before there is code. "Well under 1 kB min+gz" for
  xxh128 plus the scoped encoder is an estimate with no measurement behind it.
  - **The debt.** The PR that lands `identityOf()` owes #42's measured delta against the 10 kB core
    budget, and is not done without it. It records the number as a dated note under this D3.
    `.size-limit.json` cannot hold it: an entry there is a name, a path and a limit.
  - **No fallback.** If the measured core breaks the budget, the PR stops and the question goes back
    to the author with the number. Loading the encoder lazily is not a way out: an async import
    cannot serve `identityOf()`, which returns a `string` synchronously
    ([`api`](../../site/content/docs/reference/api.mdx):383), or a synchronous eager bind.

**Test vectors.** Each preimage below is complete: hash the line as UTF-8, without a trailing
newline. Both digests come out the same from the reference C library (xxHash 0.8.4, through
python-xxhash 4.1.0), from hash-wasm 4.13.0 and from the Rust crate xxhash-rust 0.8.18 (through
@node-rs/xxhash 1.7.8).

Vector 1, ASCII only. `doc` is excluded, and the absent `default` is omitted (117 bytes):

```
descriptor:  tessera({ key: "SMTP_URL", schema: z.string().url(), doc: "…", version: "2" })
preimage:    tesserav1|{"exposure":"secret","freshness":"snapshot","key":"SMTP_URL","schemaId":"2","sources":[{"env":"SMTP_URL"}]}
identityOf:  "tesserav1:xxh128:621e56cc14255907a7b9d5c294649842"
```

Vector 2, a non-ASCII `default` and no `version`. Its characters take one to four UTF-8 bytes, and
`ü` and `é` are the single code points U+00FC and U+00E9 (145 bytes):

```
descriptor:  tessera({ key: "SITE_TAGLINE", exposure: "public", default: "Zürich café — 🙂" })
preimage:    tesserav1|{"default":"Zürich café — 🙂","exposure":"public","freshness":"snapshot","key":"SITE_TAGLINE","sources":[{"env":"SITE_TAGLINE"}]}
identityOf:  "tesserav1:xxh128:dd9290db938dd9c141473fe50886dc04"
```

XXH3 takes a different path above 240 bytes, which neither vector reaches. The PR that lands
`identityOf()` also checks a longer preimage against a reference implementation.

### D4 — `schemaId` is the explicit `version`, or absent; there is no introspective fingerprint (#54)

`schemaId` is present in the identity subset **only when the author declares an explicit
`version`** on the tessera, and it is that string, verbatim (`version: "2"` → `"schemaId":"2"`).
There is **no vendor fingerprint of the schema**: Standard Schema exposes `~standard.vendor` (a
library *name*, invariant across schema edits) and `~standard.version` (the *spec* version, `1`)
— neither detects a schema change, and P4 forbids reaching past `validate()` into vendor
internals to synthesize one. So:

- **Absent `version` → `schemaId` is omitted** from the preimage (not `null`, not `""` — omission,
  so absence and any value never collide). Silent schema drift under a preserved identity is then
  caught by the **always-on revalidate-on-fallback floor** (P4), which is exactly why that floor
  exists, and why the validation cache keys on the schema instance (D3). The compatibility table's "change the schema without bumping `version` → identity
  preserved, silent-drift hazard" row ([`identity`](../../site/content/docs/concepts/identity.mdx):194)
  is correct and stays.
- **The `std1|…` hashed form is removed.** [`conditional`](../../site/content/docs/concepts/conditional.mdx):241
  `"schemaId": "std1|4be0…"` becomes a plain version string (or is omitted). A schema *content*
  hash is unimplementable under P4 and is struck from the design.
- **P4's cross-repo reference is qualified.** The "ADR-0004-style ladder" in P4 is **StitchAPI's**
  ADR 0004 (the validator-fingerprint ladder, §7), not this repo's ADR 0004 (async coherence). P4
  gains the "StitchAPI's" qualifier, mirroring how it already qualifies the "StitchAPI ADR 0011
  lesson". In *this* library the ladder has one usable rung — the explicit `version` — because
  Standard Schema affords no fingerprint; the revalidation floor is the backstop, not a fingerprint.

### D5 — The `$when` wire node, and canonicalization across every node kind (#44, format half)

A wire entry is a tessera descriptor or one of four relation kinds: `$variants`, `$when`, `$rule`
and `$inherit`. Every relation is content-addressed as `"relv1|" + JCS(preimage node) → xxh128` and
rendered `relv1:xxh128:<32-hex>`. `identityOf()` returns that string for a relation, as
[ADR 0001](./0001-tessera-inheritance.md):372 already shows. `$variants`, `$when` and `$inherit`
carry it in their `"id"` field; `$rule` does not (below). Embedded descriptors contribute their
**normalized identity subset** (D3), so a member's cosmetic field never forks the relation's identity.

**`$when`** (companion to the existing `$variants`), mirroring the `when()` signature
`when({ tessera, is }, members)` (digests abbreviated and illustrative):

```json
{
  "$when": 1,
  "on": "tesserav1:xxh128:8c72d1f0…",
  "is": { "equals": "production" },
  "members": {
    "sentryDsn": { "key": "SENTRY_DSN", "exposure": "secret", "freshness": "snapshot", "sources": [{ "env": "SENTRY_DSN" }] },
    "sampleRate": { "key": "TRACE_SAMPLE_RATE", "exposure": "public", "freshness": "snapshot", "default": 0.1, "schemaId": "1", "sources": [{ "env": "TRACE_SAMPLE_RATE" }] }
  },
  "id": "relv1:xxh128:a17be3c4…"
}
```

- `"$when": 1` — node tag and format version (parallels `"$variants": 1`).
- `"on"` — the condition tessera, referenced by its **rendered identity** (D2). The condition
  tessera must be `freshness: "snapshot"` (`LiveDiscriminantError`), so the reference is stable. Its
  exposure is a choice for the author (below).
- `"is"` — the predicate, encoded as the `when()` union: the JSON string `"set"` (a source
  produced a non-empty raw; a `default` does **not** count), or `{ "equals": <Json> }`, or
  `{ "in": [<Json>, …] }`. The `equals` operand and each `in` element are JCS-canonicalized.
- **`in` is a set.** An empty list is refused at construction (`DescriptorError`): it can never
  match, so its members would be dead. Elements with the same JCS bytes are duplicates, and all but
  one are dropped. The rest are **sorted by their JCS encoding**, compared as unsigned UTF-8 bytes.
  So `{"in":["a","b"]}`, `{"in":["b","a"]}` and `{"in":["a","b","a"]}` are one relation (membership
  is order-insensitive — unlike `sources`, whose order *is* meaning). The node is written in this
  form. `{"in":["a"]}` and `{"equals":"a"}` stay two different relations.
- `"members"` — a `Record<string, node>` (parallels a `$variants` branch); each value is a
  descriptor, a `$when`, or a `$variants`. v1 rejects nesting at *construction*
  (`VariantsNestingError`), but the *format* admits it, so v2 enabling it is a flag flip, not a
  break (ADR 0012).
- `"id"` — the relation's own content address (excluded from its own preimage).

**`$rule`** keeps the shape the site already prints
([`conditional`](../../site/content/docs/concepts/conditional.mdx):227):

```json
{ "$rule": 1, "on": ["tesserav1:xxh128:…", "tesserav1:xxh128:…"], "id": "pool-bounds", "description": "connection pool min must not exceed max" }
```

- `"on"` — the deps' rendered identities, in declared order. The order is meaning: the function gets
  its values by position.
- `"id"` — here it is the **author's** string, `meta.id`
  ([`api`](../../site/content/docs/reference/api.mdx):249), not a content address. It is part of the
  preimage. The rule's address is computed when something needs it and never written into the node,
  so `"id"` never has to mean both.
- `"description"` — cosmetic, like `doc`: carried on the node, left out of the preimage.
- **What the address does not cover:** the check itself, because a function does not serialize. Two
  rules with the same `id` and the same deps have one address even if their functions differ.
- A `$rule` is a top-level entry only, never a member of another relation.

**`$inherit`** carries what [ADR 0001](./0001-tessera-inheritance.md) folds into the relation's
identity (:367-374): the target, the base's identity, and the transform.

```json
{ "$inherit": 1, "target": { "key": "CDN_ORIGIN", "exposure": "public", "freshness": "snapshot", "sources": [{ "env": "CDN_ORIGIN" }] }, "base": "tesserav1:xxh128:…", "transform": [{ "replace": ["api.", "cdn."] }], "id": "relv1:xxh128:…" }
```

- `"target"` — the target's descriptor, embedded.
- `"base"` — the base's rendered identity. If the base itself inherits, this is its `relv1:`
  address, which folds in the whole ancestry.
- `"transform"` — the ops as a list with one op per element, in the order they apply; the field name
  and the elements are those of ADR 0001's `explain()` example (:293). With no ops the key is
  omitted. The list is ordered because JCS sorts object keys, so the `ops` object passed to
  `inherit()` cannot carry an order. ADR 0001 does not say in which order two ops in that object
  apply; the PR that lands `inherit()` has to settle that, and the wire format does not change with it.

**The preimage of every kind:**

| Node | Preimage |
| --- | --- |
| descriptor | `"tesserav1\|" + JCS(normalized identity subset)` |
| `$variants` | `"relv1\|" + JCS({ "$variants":1, "on":<ref>, "branches":{ branch → { name → <embedded> } } })` |
| `$when` | `"relv1\|" + JCS({ "$when":1, "on":<ref>, "is":<canonical predicate>, "members":{ name → <embedded> } })` |
| `$rule` | `"relv1\|" + JCS({ "$rule":1, "on":[<ref>, …], "id":<the author's id> })` |
| `$inherit` | `"relv1\|" + JCS({ "$inherit":1, "target":<embedded>, "base":<ref>, "transform":[<op>, …] })`, without `"transform"` when there are no ops |

- `<ref>` is the rendered identity string of what is referenced.
- `<embedded>` is a JSON object, never a prefixed string or a digest. For a descriptor it is the
  normalized identity subset. For a nested relation it is that relation's own preimage node: the
  object its row passes to `JCS`, so without its `"id"`, and the same again at every depth. A nested
  node may carry its `"id"` on the wire; it is removed before the outer node is hashed.

#### For the author: the exposure of a `when()` condition

With `equals` or `in`, the node holds the compared value in plain text, and the lockfile is meant to
carry the node. On a secret condition that commits a secret, or a guess at one. There is a second
channel: which members are required shows whether the value matched. `variants()` discriminants are
public-only for that second reason ([`conditional`](../../site/content/docs/concepts/conditional.mdx):123-130,
[`principles.md`](../../principles.md):183).

| Option | Rule | What it costs |
| --- | --- | --- |
| **A (recommended)** | `equals` and `in` need an `exposure: "public"` condition, refused at `when()` construction with `DescriptorError`; `"set"` is allowed on a secret | A secret condition still shows, through the required members, that a value exists. Nothing about the value itself |
| **B** | Every form needs a public condition, the same rule as a discriminant | "Require the proxy password when the proxy token is set" cannot be written if the token is secret |
| **C** | No rule; the leak is documented | A committed lockfile can hold a secret's value, against P7's fail-closed exposure |

The wire format is the same under all three. A or B can be loosened later without breaking a
published relation; C cannot be tightened without breaking one.

### D6 — `Provenance` has one canonical shape (#55)

`Provenance` is the record `explain(tessera)` returns for a resolved value. It is defined once, here,
and `explain(): Provenance` at [`api`](../../site/content/docs/reference/api.mdx):174 is the anchor.
ADR 0004's `version` is in it either way, as the optional CAS token. Any other shape in the docs
conforms to the one picked.

#### For the author: which shape

**Option A (recommended): a tagged union.**

```ts
interface Provenance {
  tessera: string;        // the tessera's key
  identity: string;       // rendered identity (D2)
  resolved: Resolution;
  version?: string;       // provider CAS token (ADR 0004); only when the provider supplies one
  value: Json;            // a redaction marker for a secret
}

type ResolvedRef =        // the effective ref, after wiring
  | { env: string }
  | { file: string }
  | { provider: string; key: string };   // provider = AsyncProvider.id

type Resolution =
  | { kind: "source"; source: ResolvedRef }
  | { kind: "literal" }   // never carries the literal: it could be a secret
  | { kind: "default" }
  | { kind: "inherit"; from: string; source?: ResolvedRef; transform?: Json[] };
                          // reserved for ADR 0001; no `source` when the base used its default
```

**Option B: the flat record** this ADR first proposed.

```ts
interface Provenance {
  source: SourceId;      // "env" | "file" | "default" | "literal" | "<provider id>"
  resolvedKey: string;   // the effective name actually read (post-wiring), e.g. "PLATFORM_PG_URL"
  version?: string;      // provider CAS token (ADR 0004); present only when the provider supplies one
}
```

| | A: union | B: flat record |
| --- | --- | --- |
| Size | Two helper types; the caller switches on `resolved.kind` | Three fields |
| Inheritance ([ADR 0001](./0001-tessera-inheritance.md):284-297, Accepted) | Has `from` and `transform` | No place for either: needs a decision that supersedes that example, and adding inheritance later changes a public return type |
| The redacted value | `value` | None, although five places promise one: [`api`](../../site/content/docs/reference/api.mdx):174-175, [`secrets`](../../site/content/docs/concepts/secrets.mdx):128-131, [`tessera`](../../site/content/docs/concepts/tessera.mdx):34, [`node-server`](../../site/content/docs/guides/node-server.mdx):169, [`non-goals`](../../site/content/docs/reference/non-goals.mdx):108 |
| A provider whose id is `"file"` | `{ provider: "file", key }`, distinct from `{ file }` | `source: "file"`, the same as a file source |
| A default or a literal | Its own `kind`, with no key | `resolvedKey` is required and means nothing |
| Documents that change | [`binding`](../../site/content/docs/concepts/binding.mdx):196-203 (`resolved` takes the new form); ADR 0001's example gains an `identity` line | Both, and the five places above |

Both printed examples type-check against A under `tsc --strict` once they are changed as the last row
says. Neither option fixes the text of the redaction marker; the docs print two
(`binding` :201, `secrets` :131).

---

## Consequences

**Positive**

- The first primitive is unblocked: `identityOf()` has a pinned preimage, a single rendered form,
  a fixed digest width, and a stated implementation and timing — deterministic across runtimes and
  stable across a JSON round-trip. Two test vectors let any implementation check itself (D3).
- The wire format is frozen and forward-compatible: every relation kind has its tag, node and
  preimage (D5), so a v0.1 lockfile survives v0.2 turning the `when()` runtime on (#44).
- The design stops advertising a mechanism it cannot build: `schemaId` is honestly the author's
  `version` or nothing, consistent with P4, and the `std1|` schema-hash fiction is struck (#54).
- One vocabulary (`sources`) and one identity string across input, wire, errors, and lockfile
  (#43, #41) — fewer things a reader or a polyglot re-implementer must reconcile.

**Negative / costs**

- **Required doc sweeps** (this ADR mandates edits to already-published pages; tracked in #42, not
  yet applied). Line numbers were checked on 2026-12-26, with the `dev` bind option (#79) in place:
  - **D1:** [`conditional`](../../site/content/docs/concepts/conditional.mdx):240, `refs` →
    `sources`.
  - **D2:** `conditional` :78, :167, :236 and :249 take the `:xxh128:` reference form, and 16-hex
    digests widen to 32-hex there and at
    [`tessera`](../../site/content/docs/concepts/tessera.mdx):161.
    [`identity`](../../site/content/docs/concepts/identity.mdx):40-57 and
    [`principles.md`](../../principles.md):81-84 state the width and the byte rules; the example at
    `identity` :48-56 is vector 1, so it can print the real digest.
  - **D3:** `identity` :34 names the `freshness` and provider-`key` defaults too. The descriptors
    printed at `identity` :90-96 and [`errors`](../../site/content/docs/reference/errors.mdx):123-128
    gain `freshness`. The validation cache's key gains the schema instance at `principles.md`
    :329-330 and [`cloudflare-workers`](../../site/content/docs/guides/cloudflare-workers.mdx):102,
    :107, :112 (which says that duplicate installs share entries) and :230.
    [ADR 0001](./0001-tessera-inheritance.md):281 gets a dated note.
  - **D4, no vendor fingerprint:** `schemaId` is the explicit `version` or absent at `identity` :26,
    :38 and :194 (only the "(no vendor fingerprint)" aside); `tessera` :67 and :118;
    [`api`](../../site/content/docs/reference/api.mdx):390;
    [`library-authors`](../../site/content/docs/guides/library-authors.mdx):177 and :183.
    `conditional` :241 drops `std1|…` for a plain version string. P4's ladder at `principles.md`
    :59, :350 and :639 is named as StitchAPI's ADR 0004, and says that here only the
    explicit-`version` rung is usable.
  - **D4, what identity can see:** `errors` :116, :125, :128 and :133 print `version` where the
    identity field is `schemaId`. [`browser`](../../site/content/docs/guides/browser.mdx):263 and
    [`overview`](../../site/content/docs/bake/overview.mdx):127 say that a changed schema is
    detected after a bake; that needs a bumped `version`. [`README`](../../README.md):142 lists the
    validator as part of identity.
  - **D5:** `conditional` shows the `$when` node beside `$variants`, and the preimage of every kind,
    at :229-251; its embedded descriptors at :241-246 gain `sources`; :227 says whose `id` a rule's
    is, and :231 lists every kind. So do
    [`decisions`](../../site/content/docs/reference/decisions.mdx):171-173, `principles.md` :120-127
    and `api` :256-260. `api` :383 lets `identityOf()` take a relation. `conditional` :194 defines
    an empty or repeating `in`. The exposure rule the author picks goes to `conditional` :181-194,
    `api` :242-244 and :256-257, and `errors` :335, which calls the discriminant rule
    `DescriptorError`'s first occupant.
  - **D6:** the shape the author picks is defined at `api` :174, and shown at
    [`binding`](../../site/content/docs/concepts/binding.mdx):194-209 and `README` :106. ADR 0001
    :286-297 gets a dated note.
  - **Status:** [the ADR index](./README.md):26, `decisions` :27-32 and its §10 (:248),
    [`ROADMAP`](../../ROADMAP.md):54-59 and :127-131.
  - `site/content/docs/principles.mdx` is generated from `principles.md` and follows it.
- **A measured size number is still owed.** The ADR sets the budget constraint, but the real delta
  lands with the implementing PR (D3). If it does not fit, this decision comes back to the author.
- **The validation cache shares less.** Keyed on the schema instance, it no longer spans two
  installed copies of one package; each copy validates a raw value once (D3).
- **`in`-sorting is a small surprise.** Two `when` predicates that differ only in `in` order are
  one identity; documented, and the safer default (it prevents accidental identity forks), but it
  is a rule an author must know.

**Security posture**

- Unchanged and intact: structural equality over the frozen subset remains authoritative (ADR
  0007), so pinning the hash's bytes adds an index, not a trust boundary — a crafted xxh128
  collision still cannot forge a match. P4's revalidate-on-fallback floor is now explicitly the
  thing that makes an absent `schemaId` safe (D4), and the validation cache can no longer bypass it
  (D3).
- **Open until the author picks (D5):** without an exposure rule, a `when()` condition with `equals`
  or `in` on a secret writes the compared value into the relation node in plain text.

---

## Scope — what this ADR is *not*

- **Not a change to what counts as identity.** The frozen field list (P11) is unchanged; this ADR
  pins how it is *serialized, hashed, rendered, and referenced*, and fixes the one field-*name*
  inconsistency (#43). No field enters or leaves the identity subset.
- **Not the `when()` runtime, nor that of `rule()` or `inherit()`.** Evaluating conditions defers to
  v0.2 (ADR 0012). This ADR fixes only the wire shapes.
- **Not the wiring digest or the lockfile schema.** How declared→effective wiring is hashed
  (#49) and the lockfile's own schema (#47/#48) are bake concerns (Milestone B); this ADR gives
  them the tessera- and relation-address *primitives* they will reference, nothing more.
- **Not a general JSON canonicalizer.** The encoder is scoped to the identity subset's value
  shapes (D3); shipping a full RFC 8785 library for arbitrary input is a non-goal under P6.
