# Architecture Decision Records

Engineering decision records for tessellum, kept apart from the published design site
(`site/content/docs`, which presents the library "as if it existed"). Each ADR records the
context, the options weighed, the decision, and what it costs.

The project's running list of *open* questions lives in the single
[`decisions.mdx`](../../site/content/docs/reference/decisions.mdx) registry —
[`principles.md`](../../principles.md) §6 points there rather than keeping a second copy.
ADRs here are the longer-form records for decisions that need room to show their work, and
the registry links to each one as its question gets settled.

| # | Title | Status |
| --- | --- | --- |
| [0001](./0001-tessera-inheritance.md) | Tessera inheritance and derivation (value fallback and transform across descriptors) | Accepted |
| [0002](./0002-secret-value-representation.md) | Secret value representation (the `Secret` wrapper) | Accepted |
| [0003](./0003-client-read-api-and-bake-staleness.md) | Client read API and bake staleness (baked handles) | Accepted |
| [0004](./0004-async-snapshot-coherence.md) | Async snapshot cross-key coherence (coherence groups) | Accepted |
| [0005](./0005-async-read-deadline-and-boot-outage.md) | Async re-read deadline and boot-outage policy (`readTimeoutMs` / `readyTimeoutMs`) | Accepted |
| [0006](./0006-atomic-setmany-vs-write-batch.md) | Atomic `setMany` vs. `maxWriteBatch` (an atomic write cannot span chunks) | Accepted |
| [0007](./0007-cross-install-identity-and-library-consumption.md) | Cross-install branded-type identity and library-author consumption (structural `Scope` brand, peer-dep, escape) | Accepted |
| [0008](./0008-env-varying-public-values.md) | Env-varying public values for build-once-promote-many SPAs (rebuild default + one blessed runtime-injected mode) | Accepted |
| [0009](./0009-attestation-strictness.md) | Attestation strictness for rewired deployments (`attest`: mandatory on client targets, opt-in on servers; `dev`: the explicit dev switch on `bind`) | Accepted |
| [0010](./0010-server-bake-target-semantics.md) | Server bake-target semantics (the wiring module checks presence, nothing else) | Accepted |
| [0011](./0011-ship-node-file-source.md) | Ship the Node file source in v0.1 (makes `freshness: "live"` runnable) | Accepted |
| [0013](./0013-identity-hash-and-wire-format.md) | Identity hashing and the content-address wire format (xxh128 preimage, one rendered form, `$when` shape, `schemaId`, `Provenance`) | Proposed |
| [0014](./0014-error-contract.md) | The error contract (structural brand, `code` = name, `isConfigError`, no classes, one name per scenario) | Proposed |
| [0016](./0016-manifest-constrained-context.md) | The manifest's constrained context (a confined child process that catches mistakes; the credential-free CI job is the boundary) | Accepted |
| [0017](./0017-leak-scan.md) | The leak scan (scans the built client under `bake --check`, and with `tessellum scan` where a release builds again; class-change rate of 0.25 over 20 characters; exact allowlist; two fixtures) | Accepted |
| [0018](./0018-reachability-coverage.md) | The coverage report (narrowed to a note on client entries that the built client does not use; no source walk; never fails the check) | Accepted |
