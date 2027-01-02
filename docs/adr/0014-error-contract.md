# ADR 0014 — The error contract

- **Status:** Proposed (2026-12-26; design phase — no code yet; awaiting author ratification)
- **Date:** 2026-12-26
- **Deciders:** project author
- **Constitution touchpoints:** P1 (a descriptor is detected by a structural brand, never by
  `instanceof`; this ADR says the same for errors), P2 (a non-JSON descriptor value is a
  `TypeError` at construction), P6 (zero runtime dependencies and the 10 kB core budget), P7 and P14
  (exposure fails closed; bake never resolves a secret value), P15 (computed env access in the server
  module), P17 (honest claims: "nothing else escapes the library"), P20 (effective name first; one
  entry per tessera), P21 (errors from secret-serving providers are quarantined)
- **Related docs:** [`reference/errors`](../../site/content/docs/reference/errors.mdx) (the
  taxonomy), [`reference/api`](../../site/content/docs/reference/api.mdx) (entry points, `safe()`),
  [`concepts/secrets`](../../site/content/docs/concepts/secrets.mdx),
  [`concepts/conditional`](../../site/content/docs/concepts/conditional.mdx),
  [`guides/testing`](../../site/content/docs/guides/testing.mdx),
  [`principles.md`](../../principles.md) P20 / P21; prepares the decisions of issues #45 and #46
- **Builds on:**
  - [ADR 0003](./0003-client-read-api-and-bake-staleness.md) — the client module imports nothing and
    exports handles; the staleness check is build-time, plus a dev-only one.
  - [ADR 0007](./0007-cross-install-identity-and-library-consumption.md) — a string-keyed brand
    survives duplicate installs; a `unique symbol` does not.
  - [ADR 0010](./0010-server-bake-target-semantics.md) — the server module imports nothing and reuses
    the name `MissingConfigError`.
  - [ADR 0013](./0013-identity-hash-and-wire-format.md) (Proposed) — which refusals at construction
    are `TypeError` and which are `DescriptorError`.

> Engineering decision record, kept apart from the published design site (which presents the
> library "as if it existed"). Records *why* and what it costs, not the final reference prose.

---

## Context

The spec names 42 errors and says "Nothing else escapes the library"
([`errors`](../../site/content/docs/reference/errors.mdx):12). It does not say what such an error is
made of, or how code recognizes one.

**How the names were counted.** At `b9b5e7d`,
`git grep -hoP '\b[A-Z][A-Za-z]+Error\b' -- '*.md' '*.mdx' ':!site/content/docs/principles.mdx' | sort -u`
prints 48 names (`principles.mdx` is generated from `principles.md`). Five belong to the platform or
to another library (`TypeError`, `DataCloneError`, `ReferenceError`, `ZodError`, `ValidationError`),
and `ConfigReadError` is a type. The other 42 are tessellum's. D13 lists each of them.

- **#45 — no shared shape.**
  - The guides test errors by class: eight imports take a class from `"tessellum"` (such as
    [`testing`](../../site/content/docs/guides/testing.mdx):60), and `testing` :145 and
    [`database-config`](../../site/content/docs/guides/database-config.mdx):370 use the `instanceof`
    check that [`identity`](../../site/content/docs/concepts/identity.mdx):61 rejects for descriptors.
    The entry list at [`api`](../../site/content/docs/reference/api.mdx):14-27 exports no error class.
  - Two generated modules throw and import nothing: the client shim
    ([`browser`](../../site/content/docs/guides/browser.mdx):112-115) and the server wiring module
    ([ADR 0010](./0010-server-bake-target-semantics.md):103-128). Neither can take a class from the
    library.
  - Fields disagree between pages: which name leads, what `safe()` returns, what an error from a
    secret-serving provider holds, `nowLive` or `nowLiveDigest`.
- **#46 — one scenario, two names; one name, several scenarios.** A branch tessera that is also bound
  on its own is `AmbiguousTesseraMembershipError` at [`principles.md`](../../principles.md):396-398 and
  `DuplicateWiringError` at :162-163. Seven more cases like it are decided in D11.

The brand and the codes are written into every artifact bake emits. Once one is deployed, changing
either makes an old artifact disagree with a new library, so
[`ROADMAP`](../../ROADMAP.md):14-26 applies: settle them now, with bake in view.

---

## Decision drivers

- **An error must be buildable with no import.** If a generated module cannot build it, the contract
  does not cover the module that most needs it.
- **Detection must survive two copies of the package.** That is the case identity exists for
  ([`identity`](../../site/content/docs/concepts/identity.mdx):61).
- **The operator reads the first line.** It says which name to set, where it failed, and what to do.
- **Structured fields leak as easily as text.** A logger prints both.
- **One scenario, one name.** Where two names stay, the condition that separates them is written down.
- **P17.** The claim about what escapes the library must be true.

---

## Decision

### D1 — The brand is the string key `"~tessellumError"` with the value `1` (#45)

Every tessellum error is an `Error` with an own, enumerable property `"~tessellumError": 1`.

| Option | Why / why not |
| --- | --- |
| **`"~tessellumError": 1` (chosen)** | The form of ADR 0007's `"~tessellumScope"` ([0007](./0007-cross-install-identity-and-library-consumption.md):103). A string literal needs no import |
| A `unique symbol`, or a private `Symbol()` | Each install has its own, so one copy does not see the other's errors. This is the reason ADR 0007 D2 rejects it for `Scope` (:208-217) |
| `Symbol.for("tessellum.error")` | Shared by every copy in a process, but it is lost in JSON, so a logged error no longer says whose it is |
| `"$tessellumError": 1` | The `$…` keys (`$tessera`, `$variants`, `$when`, `$rule`) tag nodes of the wire format. An error is not one |
| `"~tessellum.error": true`, from the shim quoted on #45 | Works. It breaks the spelling of `"~tessellumScope"`, and `true` has no room for a version |

- **The value is the contract's version,** as in `"$tessera": 1`
  ([`tessera`](../../site/content/docs/concepts/tessera.mdx):109). It changes only if D2's rule is
  broken on purpose.
- **Relation to `$tessera`.** Both are structural and neither is checked by `instanceof`. `$tessera`
  marks a descriptor, `"~tessellumError"` an error, and no object carries both.
- **The brand is forgeable,** like the `Scope` brand (0007 :219-224). It says what an error claims to
  be. It is not proof of who threw it, and no security decision may rest on it.

### D2 — `code` is the published name, and equals `name` (#45)

`error.code === error.name`, and both are the name on the errors page: `"MissingConfigError"`.

| Option | Why / why not |
| --- | --- |
| **`code` is the name (chosen)** | One word to search for in a log, the docs and the source. `String(error)` starts with it |
| `"ERR_MISSING_CONFIG"` beside the name | A second vocabulary of the same size, with a mapping to keep |
| Only `name` | Tools expect a machine-readable `code`, and `name` is also set by code that has nothing to do with tessellum |

**Compatibility, from v0.1 on:**

- **May be added in any release:** a code; an optional field; a new value of a `reason`-like field; a
  layer; a member of `ConfigReadError`. So a `switch` over codes needs a `default`.
- **Never changes without a new brand value:** the brand's key; the spelling of a code; the meaning or
  type of a published field; the scenario a code stands for.
- **A scenario moves to a new code only if the new error `refines` the old one** (D5), so that a
  handler for the old code still catches it.
- **A retired code is not reused.** It stays in the table in D13.

A code may be reserved before anything throws it. Which ones ship in v0.1 is #66.

### D3 — One predicate, `isConfigError`, exported from `"tessellum"` (#45)

```ts
/** Every code in D13, with its fields. Three are shown. */
interface ErrorFields {
  UnboundTesseraError: { key: string; boundKeys: string[] };
  InactiveVariantError: {
    key: string; group: string; discriminant: string;
    activeBranch: string; expectedBranches: string[];
  };
  WriteConflictError: { keys: string[] };
}

type Layer =
  | "construction" | "bind" | "read" | "scope" | "live"
  | "pin" | "write" | "serialization" | "bake";

export type ConfigErrorCode = keyof ErrorFields;

type RefinedBy<C> = C extends "UnboundTesseraError" ? "InactiveVariantError" : never;

export type ConfigError<C extends ConfigErrorCode = ConfigErrorCode> = {
  [K in C]: Error & {
    "~tessellumError": 1;
    code: K;
    name: K;
    layer: Layer;
    fix: string;
    refines?: ConfigErrorCode;
  } & ErrorFields[K];
}[C];

export declare function isConfigError<C extends ConfigErrorCode = ConfigErrorCode>(
  value: unknown,
  ...codes: readonly C[]
): value is ConfigError<C | RefinedBy<C>>;
```

- **With no codes** it answers "is this one of tessellum's". **With codes** it is true when `code` or
  `refines` is one of them, and it narrows to those members:
  `if (isConfigError(e, "WriteConflictError")) retry(e.keys)`.
- **What it checks:** the brand equals `1`, `code` is a string, `message` is a string. It never uses
  `instanceof Error`, so an error from another realm or another installed copy counts.
- **Entry point:** the core entry, which every runtime can import. A client that uses only the baked
  module does not have to: `error.code === "NotInScopeError"` works with no import.

**A copy is not an error.** Checked with the fixture in D9, on Node 24:

| What happened to the error | Predicate | What is left |
| --- | --- | --- |
| Created in another realm | `true` | everything; `instanceof Error` is `false` |
| `structuredClone(error)`, so also `postMessage` | `false` | `message`, `stack` and `cause`. The brand, `code` and every field are gone, and `name` is `"Error"` |
| `JSON.parse(JSON.stringify(error))` | `false` | the brand, `code` and the enumerable fields. `message`, `stack` and `cause` are gone |

To send an error to a worker or a log, send its JSON and read `code` there. The predicate rejects the
JSON copy because the type it promises has a `message`, and the copy has none.

### D4 — No error classes (#45)

The guides' class imports go away. Tests and handlers use the predicate or `code`.

#### For the author: export classes or not

| Option | What it gives | What it costs |
| --- | --- | --- |
| **A (recommended): none** | One way to check an error, and it also works on the generated modules' errors | `toThrow(MissingConfigError)` in tests becomes a check on `code`; the guides change |
| **B: 42 classes** | `toThrow(Class)` and `instanceof` read well | `instanceof` is false for a second installed copy and for both generated modules, and nothing says so. More code (below) |
| **C: one base class, `ConfigError`** | One `instanceof` for "ours" | The same false negatives, and it names no scenario |

**The size is real but does not decide it.** Two hand-minified modules, each with the predicate and
42 throw sites and with the messages left out, came to 681 B (one constructor function) and 1167 B
(42 exported classes) under Node's brotli; 846 B and 1469 B under gzip. That is about 0.5 kB of the
10 kB budget in [`.size-limit.json`](../../.size-limit.json). It is a model, not a build of the
library. What decides it is that B and C fail in the cases the structural brand exists for.

**One helper for provider authors.** A provider has to report a compare-and-set miss, and the guide
does it with `throw new WriteConflictError([key])`
([`database-config`](../../site/content/docs/guides/database-config.mdx):71, :99). `tessellum/async`
exports `writeConflictError(keys: string[])`, which returns a conforming error. Core recognizes the
rejection with the predicate and builds its own error from `keys`, so nothing else of the provider's
object goes further (D10).

### D5 — `refines` replaces the subclass (#45)

`InactiveVariantError` is called a subclass of `UnboundTesseraError`
([`errors`](../../site/content/docs/reference/errors.mdx):304,
[`principles.md`](../../principles.md):384-387). It becomes a field:

```ts
{ code: "InactiveVariantError", refines: "UnboundTesseraError", … }
```

`isConfigError(e, "UnboundTesseraError")` is true for it, so the three-way `unwrap()` contract holds
for code that knows only the broad name.

- **Weighed: a table inside the predicate.** An older copy of the library would not know a newer
  refinement. The field travels with the error.
- **Weighed: no relation, list both codes.** Then every handler written before a refinement misses it.
- `refines` holds one code, and that code has no `refines` of its own. `InactiveVariantError` is the
  only one today.

### D6 — Common fields, and which name leads (#45)

| Field | On | Holds |
| --- | --- | --- |
| `"~tessellumError"`, `code`, `name` | every error | D1, D2 |
| `message` | every error | one line: what failed, then `fix`. A multi-line report may follow |
| `layer` | every error | D7 |
| `fix` | every error | the next step, as a sentence. The constructor appends it to `message`, so the text and the field cannot differ |
| `key` | an error about one tessera | its canonical `key` |
| `effectiveName` | the same, when wiring is known | the env name, path or provider key last tried: the one that supplied the value, or the first in order when none did |
| `refines` | a refinement | D5 |

**An error about several tesserae has no `key`.** It has `keys: string[]`, or `entries` when there is
something to say about each. Which of them a code uses is fixed in D13:

- `MissingConfigError`:
  `entries: { key, effectiveName, status: "missing" | "invalid", issues? }[]`.
- `CoherenceError`: `keys`, the group's members.
- `ProviderContractError`: `providerId`, and `keys` when it happened in a batch. An impl without an
  `id` has no `providerId`; `keys` then names the tesserae wired to it.
- `RuleViolationError`: `ruleId`, `keys` (the rule's deps) and `issues`.
- Write errors about the call use `keys` even for one `set()`, because `set()` is a batch of one
  ([`database-config`](../../site/content/docs/guides/database-config.mdx):40).

**The effective name leads the message; the canonical key follows in parentheses when it differs.**

```text
MissingConfigError: Missing MAILER_SMTP_URL (declared SMTP_URL; wired at src/config/root.ts:12). …
```

- P20 says so ([`principles.md`](../../principles.md):156-159), and so does
  [`binding`](../../site/content/docs/concepts/binding.mdx):393-399 with the reason: a message that
  names a variable nothing reads sends the operator to the wrong place.
  [`errors`](../../site/content/docs/reference/errors.mdx):8 ("the canonical `key`, always") changes.
- Code gets the opposite default: `key` is always the canonical key, whatever the message leads with.
- The client shim knows only the key. Bake strips wiring from the client output
  ([`browser`](../../site/content/docs/guides/browser.mdx):122), so its errors have no
  `effectiveName`.

### D7 — Nine layers, a closed list (#45)

`layer` says which operation failed. It is a property of the error, not of its code: some codes can
fail in more than one place, and D13 lists the possible values.

| Layer | The operation |
| --- | --- |
| `construction` | building a descriptor or a relation |
| `bind` | `bind()` in any door, and `ready()`, which is the async door's validation |
| `read` | `unwrap`, `safe`, `match` or `.value` on values already held or deferred by a lazy door |
| `scope` | the same through a `Scope`, including the baked client module |
| `live` | a read that had to go back to its source |
| `pin` | `snapshot()` or `refresh()` |
| `write` | `set()` or `setMany()` |
| `serialization` | a secret value reaching `JSON.stringify` |
| `bake` | the `tessellum bake` command, and the dev module it emits |

- [`errors`](../../site/content/docs/reference/errors.mdx):9 has six of these. `construction`, `pin`
  and `write` are new; errors on that page fail there today with no layer to name.
- "Any validation site" (`errors` :17, :82) is not a layer. `AsyncValidatorInSyncBindingError` reports
  the one where the validator ran: `bind`, `read` or `live`.
- "Exposure boundary" (:21, :163) is two: `serialization` and `bake` (N8).
- **Weighed: no `pin`, folded into `live`.** A failed pin stops the whole snapshot; a failed live read
  stops one tessera. An operator acts differently on them.

### D8 — `ConfigReadError` is a type: what a read can throw (#45)

`safe(k)` returns exactly the error `unwrap(k)` would have thrown
([`api`](../../site/content/docs/reference/api.mdx):160-163). `ConfigReadError` is the union of those:

`UnboundTesseraError`, `InactiveVariantError`, `DescriptorMismatchError`, `NotInScopeError`,
`AsyncValidatorInSyncBindingError`, `NoValidValueError`, `InvalidLiveValueError`,
`SourceUnavailableError`, `CoastBudgetExceededError`; and on an `AsyncBinding` also `CoherenceError`
and `ProviderContractError`.

- It is a type alias over `ConfigError<…>`, never a value of `code`.
- **Issues sit at `error.issues`,** on `NoValidValueError` and `InvalidLiveValueError`. The result of
  `safe()` stays `{ ok: false, error }` with nothing beside `error`.
  [`testing`](../../site/content/docs/guides/testing.mdx):180 and
  [`secrets`](../../site/content/docs/concepts/secrets.mdx):217 read `result.issues` and change.
  Weighed: `issues` on the result too. It is a second place for one fact, and it is empty for nine of
  the eleven.

### D9 — Generated modules throw the same errors, from an inlined constructor (#45)

Bake writes one function into each module it generates. It is the whole contract in four lines, and the
library uses the same function.

```js
// error-contract.mjs — run with `node error-contract.mjs`. The constructor, the predicate and both
// modules import nothing. Only one of the checks at the end loads node:vm.

// The constructor. Bake writes this text into every module that throws.
function configError(message, fields, options) {
  const error = new Error(`${message} ${fields.fix}`, options);
  return Object.assign(error, { "~tessellumError": 1, name: fields.code, ...fields });
}

// The predicate, exported from "tessellum".
function isConfigError(value, ...codes) {
  if (typeof value !== "object" || value === null) return false;
  if (value["~tessellumError"] !== 1) return false;
  if (typeof value.code !== "string" || typeof value.message !== "string") return false;
  return codes.length === 0 || codes.includes(value.code) || codes.includes(value.refines);
}

// config.baked.ts, the client module (excerpt)
const VALUES = { API_BASE_URL: "https://api.example.com" };
const config = {
  unwrap(handle) {
    if (Object.hasOwn(VALUES, handle.key)) return VALUES[handle.key];
    throw configError(`${handle.key} is not in this baked client config.`, {
      code: "NotInScopeError",
      layer: "scope",
      key: handle.key,
      fix: "Read it on the server, or list it in the manifest's client target if it is public.",
    });
  },
};

// config.baked.server.ts, the server module (excerpt): names only, never values
const NAMES = { DATABASE_URL: "MYAPP_DATABASE_URL", DB_POOL_SIZE: "MYAPP_DB_POOL_SIZE" };
function checkPresence() {
  const entries = Object.entries(NAMES)
    .filter(([, name]) => process.env[name] === undefined) // computed access (P15)
    .map(([key, effectiveName]) => ({ key, effectiveName, status: "missing" }));
  if (entries.length === 0) return;
  const names = entries.map((e) => `${e.effectiveName} (declared ${e.key})`).join(", ");
  throw configError(`Missing required configuration (tessellum server module): ${names}.`, {
    code: "MissingConfigError",
    layer: "bind",
    entries,
    fix: "Set every name listed, then restart.",
  });
}

// The checks
const caught = (run) => {
  try {
    run();
  } catch (error) {
    return error;
  }
};
const client = caught(() => config.unwrap({ key: "STRIPE_SECRET_KEY" }));
const server = caught(checkPresence);
const inactive = configError("SMTP_HOST is in an inactive branch.", {
  code: "InactiveVariantError",
  refines: "UnboundTesseraError",
  layer: "read",
  key: "SMTP_HOST",
  fix: "Check match(email).type first.",
});
const { runInNewContext } = await import("node:vm");
const foreign = runInNewContext(`(${configError})`)("From another realm.", {
  code: "NotInScopeError",
  layer: "scope",
  fix: "None.",
});
const withCause = configError(
  "Read failed.",
  { code: "SourceUnavailableError", layer: "live", fix: "Restore the source." },
  { cause: new Error("ECONNREFUSED") },
);
const clone = structuredClone(client);
const copy = JSON.parse(JSON.stringify(client));

console.log(String(client));
console.log(String(server));
console.log("client module         ", isConfigError(client, "NotInScopeError"));
console.log("server module         ", isConfigError(server, "MissingConfigError"));
console.log("another code          ", isConfigError(server, "NotInScopeError"));
console.log("refined code          ", isConfigError(inactive, "UnboundTesseraError"));
console.log("another realm         ", isConfigError(foreign), foreign instanceof Error);
console.log("structuredClone       ", isConfigError(clone), clone.name, Object.keys(clone));
console.log("JSON round trip       ", isConfigError(copy), copy.code, copy.message);
console.log("TypeError, null       ", isConfigError(new TypeError("x")), isConfigError(null));
console.log("cause: set, not in JSON", "cause" in withCause, JSON.stringify(withCause).includes("ECONN"));
console.log(JSON.stringify(client));
```

**The client module throws one error: `NotInScopeError`.**

- **For any key it does not hold, a secret's included** (N4 in D11).
- **Not `StaleBakeError`.** `config.baked.ts` has no descriptor to compare with. The 2026-12-26 note
  on ADR 0003 D2 (#63) moves the check to a separate module, `config.baked.dev.ts`.
- **Not `WiringSkewError`.** [`principles.md`](../../principles.md):279-280 says the shim carries the
  wiring digest and throws on drift. It has nothing to compare: it does not bind, it reads no source,
  and bake strips its wiring (`browser` :122). The digest is checked by a `bind` that covers a client
  target ([ADR 0009](./0009-attestation-strictness.md) D1) and by `bake --check`. That sentence of
  `principles.md` changes. Where the digest is stored is ADR 0015's.

**`config.baked.dev.ts` throws `StaleBakeError`,** with `layer: "bake"` and
`entries: { key, baked, current }[]`: every stale tessera in one error, by rendered identity. It
throws while the module loads, so the app's `void import("./config.baked.dev")` becomes an unhandled
rejection that the console shows. No `unwrap()` throws it, and `safe()` never returns it. The module
reaches the library through the descriptors it imports, but uses the inlined constructor like the
others, so bake has one emitter. `bake --check` reports the same code from the command line.

#### For the author: the server module, and ADR 0010 D2 (Accepted)

The server module's error gains the brand, `code`, `layer`, `fix` and `entries`. Its `name` is what
ADR 0010 D2 fixed. The three normative properties hold (:120-128): it is schema-free, it imports
nothing, and access stays computed. Three things in the excerpt (:108-118) change: the array of names
becomes a map from declared key to effective name, because an entry has both, the plain `Error`
becomes the inlined constructor, and the message carries the fixed marker `(tessellum server module)`.
The leak scan looks for that marker in the built client
([ADR 0017](./0017-leak-scan.md) D10, Accepted), so the message has it under either option below.

| Option | |
| --- | --- |
| **A (recommended): it only adds** | ADR 0010 gets a dated note that points here. Nothing it decided is withdrawn |
| **B: leave the module as it is** | `isConfigError` is `false` for the error an operator sees first, and the errors page needs an exception |

### D10 — Secrets: the rule covers fields, not only text (#45)

"Counts and paths, never text" ([`errors`](../../site/content/docs/reference/errors.mdx):30-32) applies
to everything reachable from the error object.

| Part | Secret tessera | Public tessera |
| --- | --- | --- |
| `issues` | `{ path }[]`. The length is the count. No `message` | `{ path, message }[]` |
| `raw` | absent | on `InvalidLiveValueError` only |
| A validator or rule that throws | one issue at the root; the thrown object is dropped | one issue at the root with its message |
| `cause` | never from a validator, a rule or a secret-serving provider. A file or env source may set it: that error holds a path and an errno | the original error |
| `default` in a printed descriptor (`DescriptorMismatchError`) | "present" or "absent", and whether it differs | the value |
| Digests | only where D13 lists them | the same |

- **`JSON.stringify(error)` yields the enumerable fields:** the brand, `name`, `code`, `layer`, `fix`,
  the names, and the fields in D13. `message`, `stack` and `cause` are not enumerable on an `Error`, so
  they are not in it. For a secret that is names, paths, times and digests.
- **`cause` is set through `new Error(message, { cause })`,** never as a field. That keeps it out of
  JSON. It does not keep it out of `console.log`, which prints it.

**An error from a secret-serving provider has one shape.** "Secret-serving" is a property of the
provider (`class: "secret"` or `holdsSecrets: true`), not of the tessera that was read. In place of
`cause`, `SourceUnavailableError` and `WriteFailedError` carry:

```ts
{ providerId: string; key: string; errorName: string; messageDigest: string; safeMessage?: string }
```

- It is [`secrets`](../../site/content/docs/concepts/secrets.mdx):352-358, with the fields directly on
  the error. `principles.md` :176 lists four of the five, and gains `safeMessage?`. A write error has
  `keys` where a read error has `key` (D6).
- `safeMessage` is text from the provider's author, who promises it is clean. The conformance kit
  probes the promise; nothing enforces it.
- `debugUnsafeErrors` sets `cause` again, on a bind that also sets `dev: true`.
- Weighed: a nested `provider: { … }` object. It separates the origin well, but the flat form is
  already published.

**`WriteMangledError` has `nowLive: "prev" | "unknown"`, for every tessera, and `prevDigest`.**
`nowLiveDigest` (`secrets` :399, `database-config` :324) is dropped. When `nowLive` is `"unknown"` the
library does not know what is live, so a digest under that name would claim more than it knows.
`principles.md` :483-484 already asks for `nowLive` "with the previous value's digest": that is
`prevDigest`, absent when there was no previous value.

**What this does not cover (P17):**

- A path can hold input. If a secret is a JSON record, its keys can appear as path segments.
- A digest hides a value only if the value is hard to guess. A digest of a short PIN can be reversed by
  trying them all. Which digest function is used is not decided here.
- A general provider that serves only public tesserae is not quarantined. Its `cause` can hold its own
  connection string.

### D11 — One scenario, one name (#46)

| | Scenario | Name |
| --- | --- | --- |
| **N1** | A branch tessera is also bound as its own entry | `DuplicateWiringError` |
| **N2** | One tessera in two groups of one bind, or the same group twice | `DuplicateWiringError` |
| | One descriptor twice inside one branch, or as discriminant and member | `DuplicateWiringError` |
| | One descriptor in two branches of one group | legal (below) |
| **N3** | Two active tesserae with one key and different descriptors | no error: the dev warning (below) |
| **N4** | Reading a key the baked client module does not hold, secret or not | `NotInScopeError` |
| **N5** | A secret in a browser | by what was tried (below); never `ExposureError` at bind |
| **N6** | A tessera and a provider of the wrong class, in either direction | `WiringExposureError` |
| **N7** | A descriptor or relation refused at construction | `TypeError` if it is not a JSON value; otherwise a tessellum code |
| **N8** | One name for unlike events | the name stays, and a field separates the events |

**N1 and N2: why `DuplicateWiringError`.** Eight places use it for N1; only
`principles.md` :396-398 uses the other name. The rule behind it is also the broader one: one entry
per tessera, groups flattened ([`conditional`](../../site/content/docs/concepts/conditional.mdx):75). A tessera in
two groups breaks that same rule. The discriminant counts as a member (`conditional` :73), so two
groups on one discriminant are refused too. The error names both places the tessera was reached from.

#### For the author: one descriptor in two branches of one group (N2)

No page decides this. Two branches may share a key when their descriptors differ
(`conditional` :138-149).

| Option | Rule | What it costs |
| --- | --- | --- |
| **A (recommended)** | Legal. The tessera is required when either branch is active. `AmbiguousTesseraMembershipError` is retired: nothing throws it, and its code is not reused | `InactiveVariantError` names one or more branches, so `expectedBranch` becomes `expectedBranches: string[]` |
| **B** | Refused by `variants()` with `AmbiguousTesseraMembershipError`, its only scenario | Two branches may hold `TIMEOUT_MS` with defaults 5 and 10, but making both 5 breaks the app |

A keeps membership unambiguous for the reason the page already gives: only one branch is active. B can
be loosened to A later; A cannot be tightened to B without breaking an app.

#### For the author: one key, two descriptors, both active (N3)

[`identity`](../../site/content/docs/concepts/identity.mdx):170-178 calls this "legal and occasionally
intentional", with a warning under `dev: true`. `conditional` :179 and `principles.md` :399-402 make it
`DescriptorMismatchError` at bind when the two come from the active branches of two groups.

| Option | Rule | What it costs |
| --- | --- | --- |
| **A (recommended)** | One rule: legal, with the dev warning, wherever the two came from. The warning names the groups. Bake's cross-product check reports it the same way. `DescriptorMismatchError` then means one thing: a *read* with the wrong descriptor | Two groups that claim one variable by mistake are caught by a warning, and only on a bind with `dev: true` |
| **B** | An error wherever they came from | Contradicts `identity` :170-178 and the dev warning that the note on ADR 0009 D3 lists (:139-142, Accepted) |
| **C** | As written now: an error between groups, a warning otherwise | The same two tesserae bind or fail depending on whether a group holds them |

**N4: why not `ExposureError` for a secret.** The module cannot tell. A secret never gets a handle
([ADR 0003](./0003-client-read-api-and-bake-staleness.md):111-112), and the module lists no secret
name. It could look at `exposure` on the object passed in, but only a real descriptor has that, and
the client lint bans importing one. `fix` says to read it on the server.
[`secrets`](../../site/content/docs/concepts/secrets.mdx):103-115 changes.

#### For the author: a secret in a browser (N5), which amends ADR 0008 (Accepted)

`bind` does not know that it runs in a browser. What it can see is how the secret was wired:

| The secret is wired | Error | Today |
| --- | --- | --- |
| bare, or to `env` or `file`, under core `bind` | `NoWiringError` | the same ([`browser`](../../site/content/docs/guides/browser.mdx):193) |
| with `literal()` | `SecretLiteralError` | the same (ADR 0008 :142-143) |
| to a provider that is neither secret-class nor `holdsSecrets` | `WiringExposureError` (N6) | `ExposureError` ([ADR 0008](./0008-env-varying-public-values.md):66-68, :143-146, :173, :217, :242) |

| Option | What it costs |
| --- | --- |
| **A (recommended):** the table above | ADR 0008 gets a dated note: on the fetch path the name is `WiringExposureError`. What is refused does not change |
| **B:** `ExposureError` for a provider in a browser, `WiringExposureError` elsewhere | `bind` has to detect a browser, which nothing in the design does |
| **C:** `ExposureError` for this refusal everywhere | The two directions of one pairing rule get two names |

*Boundary, under every option:* a provider that declares `class: "secret"` or `holdsSecrets: true`
passes the pairing in a browser as well. ADR 0008's "structurally incapable" (:145-146) holds for a
provider that declares neither.

**N6.** `WiringExposureError` means that a tessera's exposure and where it is wired disagree. `reason`
says how:

| `reason` | The case | Named today |
| --- | --- | --- |
| `"secret-name"` | a public tessera on a name in the secret-name set | yes (`errors` :328) |
| `"secret-store"` | a public tessera on a secret-class provider | yes (`secrets` :315-318) |
| `"config-store"` | a secret tessera on a provider that is neither secret-class nor `holdsSecrets` | no ("refused at bind", [`node-server`](../../site/content/docs/guides/node-server.mdx):222) |
| `"client-closure"` | bake finds a secret-class provider in the client target's wiring | no (`secrets` :331-335) |

**N7.** The line between the two is P2's:

- **`TypeError`:** the value cannot be written as JSON. That includes a string with an unpaired
  surrogate, as [ADR 0013](./0013-identity-hash-and-wire-format.md) D3 says (:139-140).
- **`DescriptorError`:** the value is JSON and breaks a tessellum rule that has no name of its own.
  `rule` says which: `"discriminant-exposure"`, `"empty-in"` (0013 :286-287) or `"condition-exposure"`
  (0013 :348-363, if the author takes its option A or B).
- **A rule with a name keeps it:** `LiveDiscriminantError`, `VariantsNestingError`,
  `InheritanceExposureError`, `InheritanceCycleError`, `InheritanceFreshnessError`.

This agrees with ADR 0013 as revised by #67. Weighed: a branded error in place of `TypeError`, so that
nothing unbranded leaves the library. P2 and ADR 0013 both say `TypeError`, and it is the usual answer
to a value of the wrong type.

**N8.** Splitting these names would give two codes to learn for one next step. A field is enough:

| Code | Field | Values |
| --- | --- | --- |
| `ExposureError` | `boundary` | `"serialization"`: a secret value reached `JSON.stringify`. `"client-target"`: bake was asked to put a secret in a client target. Nothing else |
| `NotWritableError` | `reason` | `"shadowed"`: a source with higher precedence hides the write. `"unsupported"`: the binding or its source cannot write. `"non-atomic"`: D12 |
| `MissingConfigError` | `entries[].status` | `"missing"` or `"invalid"`. The server module and `bind.lazy` report only `"missing"` |

### D12 — Refusals that had no name, and what escapes the library (#46)

| Refusal | Error |
| --- | --- |
| `setMany` with several entries to a provider without `atomicWrites` ([`principles.md`](../../principles.md):426, `database-config` :391) | `NotWritableError`, `reason: "non-atomic"`. `fix` names `allowNonAtomic` |
| `set()` whose raw value fails its schema (`database-config` :235) | **`InvalidWriteError`** (new), `reason: "invalid"`, with `issues` |
| One key twice in a write (`database-config` :55) | `InvalidWriteError`, `reason: "duplicate-key"` |
| A provider without an `id` on a bake-covered target ([`api`](../../site/content/docs/reference/api.mdx):117) | `ProviderContractError`, `reason: "id"`, at `bind` |
| `requireVerifiedWrites` on a provider that cannot verify ([`secrets`](../../site/content/docs/concepts/secrets.mdx):393-396) | `VerifyCapabilityError`, before the write. If the provider can verify and one write still ends `"inconclusive"`, that stays a return value: the write is already in the store |
| A value missing at first read under `bind.unchecked` ([`binding`](../../site/content/docs/concepts/binding.mdx):131) | `NoValidValueError`, `reason: "missing"`; `"invalid"` when a value was there and failed. It applies to snapshot tesserae as well as live ones. `MissingConfigError` stays the aggregated report of a door |
| `debugUnsafeErrors` without `dev: true` (`secrets` :358-362) | **`BindOptionError`** (new), `option: "debugUnsafeErrors"` |
| `tessellum/workers` without `env`, from untyped code ([`cloudflare-workers`](../../site/content/docs/guides/cloudflare-workers.mdx):72) | `BindOptionError`, `option: "env"` |

- **Why `InvalidWriteError`.** `InvalidLiveValueError` is about what a source holds, and
  `NotWritableError` about where a write can go. Here the caller passed a wrong argument, and nothing
  was written.
- **Why `BindOptionError`.** Nothing is wrong with a tessera or its wiring. `TypeError` was weighed: it
  would leave a security refusal without a code to alert on.

**Left unnamed here.** The change that specifies one of these adds its row to D13 first:

- a missing or unreadable lockfile at `bind`: ADR 0015 (#49);
- a rule, a `coherent()` group or a `keepLastGood()` that names a tessera outside the bind
  (`conditional` :227 states the rule for rules only);
- a `__proto__`, `constructor` or `prototype` key found while decoding (`principles.md` :585);
- bake's own failures that are about the manifest and not about a tessera.

**The claim, restated.** "Nothing else escapes the library" (`errors` :12) becomes:

> Every error tessellum raises has a `code` from this page. Two other kinds can reach you. The
> platform's own errors: a `TypeError` for a descriptor value that is not JSON, and the
> `DataCloneError` that `structuredClone` and `postMessage` raise for a secret. And errors thrown by
> your own callbacks, such as a hook, a clock or an `equals()`, which pass through unchanged.

Validators, rules and providers are not in the last group: what they throw becomes an issue (D10), a
`SourceUnavailableError` or a `WriteFailedError`.

### D13 — Every code (#45, #46)

44 codes: the 42 names counted in Context, one of them retired, and the two that D12 adds. All carry
D6's common fields. The last column says whether a code has `key` or `keys`, and adds its own fields.
`provider error` stands for D10's shape when the provider serves secrets, and for `cause` otherwise.

| Code | Scenario | Layer | Extra fields |
| --- | --- | --- | --- |
| `MissingConfigError` | eager validation found tesserae missing or invalid, all in one error; `bind.lazy` and the server module for missing ones only; bake for a public value it must inline | `bind`, `bake` | `entries` (D6) |
| `AsyncValidatorInSyncBindingError` | a validator returned a promise in a sync binding | `bind`, `read`, `live` | `key` |
| `UnboundTesseraError` | a read of a tessera the binding never listed | `read` | `key`, `boundKeys` |
| `DescriptorMismatchError` | a read with a descriptor that differs from the bound one | `read` | `key`, `bound`, `requested`, `diff` |
| `NotInScopeError` | a read outside a `pick()`, or outside the baked client module | `scope` | `key`, `pickSite?` |
| `NoValidValueError` | under a lazy or unchecked door: no valid value so far | `read`, `live` | `key`, `reason`, `issues?` |
| `LivenessViolationError` | `.value` or `.values` on a live or async binding | `read` | `keys` |
| `ReservedKeyError` | a record key of `bind` that would shadow the values bag's guards | `bind` | `key`, `recordKey` |
| `BindOptionError` (new) | a `bind` option that is refused, or a required one that is absent | `bind` | `option`; no key |
| `ExposureError` | a secret value being serialized, or a secret listed in a client target | `serialization`, `bake` | `key`, `boundary` |
| `SecretLiteralError` | `literal()` on a secret outside the test entry | `bind`, `bake` | `key` |
| `ExposureMigrationError` | a tessera's exposure differs from the one in the lockfile | `bind` | `key`, `recorded`, `current` |
| `SecretNameInClientTargetError` | a public tessera in a client target has a name that looks like a secret's | `bake` | `key`, `matchedName` |
| `DescriptorError` | a descriptor or relation breaks a rule with no name of its own | `construction` | `key`, `rule` |
| `LiveDiscriminantError` | a discriminant or `when()` condition is live | `construction`, `bind` | `key` |
| `VariantsNestingError` | a group inside another group's branch | `construction` | `key` (the inner discriminant) |
| `InheritanceExposureError` | a public tessera inherits from a secret one | `construction`, `bind` | `key`, `baseKey` |
| `InheritanceCycleError` | an inheritance chain returns to itself | `construction`, `bind` | `keys` |
| `InheritanceFreshnessError` | a snapshot tessera inherits from a live one | `construction`, `bind` | `key`, `baseKey` |
| `DuplicateWiringError` | one tessera reached through two entries, groups flattened | `bind` | `key`, `reachedFrom` |
| `UnknownWiringError` | wiring for a ref kind the tessera does not declare, or for a tessera not in the bind | `bind` | `key`, `refKind` |
| `WiringCollisionError` | wiring put two tesserae on one effective name | `bind` | `keys`, `effectiveName` |
| `WiringExposureError` | a tessera's exposure and its wiring disagree | `bind`, `bake` | `key`, `reason`, `providerId?` |
| `WiringSkewError` | the wiring differs from the digest bake recorded | `bind` | no key; its fields are ADR 0015's |
| `NoWiringError` | an `env` or `file` ref under a `bind` with no natural defaults | `bind` | `key`, `refKind` |
| `CoherenceGroupSourceError` | a `coherent()` group spans two providers | `bind` | `keys`, `providerIds` |
| `ProviderContractError` | a provider broke its contract: no `id`, a result of the wrong length, a missing version | `bind`, `live`, `pin`, `write` | `providerId?`, `keys`, `reason` |
| `MissingDiscriminantError` | a discriminant has no value, so no branch can be picked | `bind` | `key`, `group` |
| `InactiveVariantError` | a read of a member of a branch that is not active | `read` | `key`, `refines`, `group`, `discriminant`, `activeBranch`, `expectedBranches` |
| `VariantsInClientTargetError` | a variant group in a client target | `bake` | `key` (the discriminant), `group` |
| `RuleViolationError` | a cross-tessera rule failed | `bind`, `pin`, `write` | `ruleId`, `keys`, `issues` |
| `AmbiguousTesseraMembershipError` | retired (N2); reserved | none | none |
| `InvalidLiveValueError` | a live value turned invalid after a valid one | `live` | `key`, `issues`, `lastValidAt`, `invalidSince`, `incidentId`, `ref`, `raw?` (public only) |
| `SourceUnavailableError` | a source could not be read in time, at boot or past the staleness budget | `bind`, `read`, `live`, `pin` | `key` or `keys`, `staleSince?`, `provider error` |
| `CoastBudgetExceededError` | a `keepLastGood` tessera ran past `maxCoastMs` | `live` | `key`, `lastValidAt`, `coastingSince`, `maxCoastMs` |
| `CoherenceError` | a group could not be read as one stable cut | `live`, `pin` | `keys` |
| `WriteConflictError` | a compare-and-set write found a newer version | `write` | `keys` |
| `NotWritableError` | the write could not take effect | `write` | `keys`, `reason` |
| `InvalidWriteError` (new) | the caller's write is invalid; nothing was sent | `write` | `keys`, `reason`, `issues?` |
| `AtomicBatchTooLargeError` | an atomic `setMany` exceeds the provider's `maxWriteBatch` | `write` | `keys`, `providerId`, `entryCount`, `maxWriteBatch` |
| `WriteFailedError` | the provider failed during a write | `write` | `keys`, `provider error` |
| `WriteMangledError` | the store confirmed the write but holds something else | `write` | `key`, `expectedDigest`, `actualDigest`, `prevDigest?`, `nowLive`, `revertWritten?`, `revertVerified?` |
| `VerifyCapabilityError` | the provider cannot do the verification asked for | `write` | `keys`, `providerId`, `missing` |
| `StaleBakeError` | a baked identity differs from the current descriptor: `bake --check`, or the dev module | `bake` | `entries` (D9) |

`SourceUnavailableError` has `key` for one tessera and `keys` when a whole group's read failed. It is
the only code with both forms. ADR 0001 gives no moment for `InheritanceFreshnessError` (:348-357); the
table gives it the two that its sibling guards have.

---

## Consequences

**Positive**

- A handler, a test and an operator use the same word for an error, and it works for a second
  installed copy and for both generated modules.
- Each scenario in #46 has one name, and three names that covered several events say which one it was.
- The brand, the codes and the four-line constructor are fixed before bake exists, so an artifact baked
  by v0.1 stays readable to a later library.
- A dashboard can alert on `code` and group by `layer`.

**Negative / costs**

- **Tests lose `toThrow(SomeError)`.** The replacement is longer, for example
  `toThrow(expect.objectContaining({ code: "MissingConfigError" }))`. That form was not run here; the
  change to the guide has to check it against the Vitest version the guide uses.
- **Codes are strings in every bundle that throws them,** and they cannot be renamed.
- **Provider authors change two habits:** `new WriteConflictError(…)` becomes a function call, and an
  impl without an `id` gets a name for its refusal.
- **Under N3 option A, a mistake that failed a bind becomes a warning.**
- **Accepted ADRs.** On ratification each gets a dated note, and its original text stays:
  - ADR 0004 :165: the snippet's `e instanceof WriteConflictError` is superseded by
    `isConfigError(e, "WriteConflictError")`. The retry rule around it stands.
  - ADR 0008 :66-68, :143-146, :173, :217, :242: N5.
  - ADR 0010 D2: D9, an addition.
  - ADR 0001, 0003, 0005, 0006, 0007 and 0009 need no change. ADR 0003 is read with its 2026-12-26 note
    (#63) in place.
- **Required doc sweeps** (tracked in #45 and #46, not applied here). Line numbers are at `b9b5e7d`.
  - **D1–D4, detection:** [`errors`](../../site/content/docs/reference/errors.mdx):6-12 and :28;
    `api` :12-34 (`isConfigError` and the types in core, `writeConflictError` in `tessellum/async`) and
    :464-482; [`identity`](../../site/content/docs/concepts/identity.mdx):61 and
    [`tessera`](../../site/content/docs/concepts/tessera.mdx):118 say the same for errors;
    [`testing`](../../site/content/docs/guides/testing.mdx):60-65, :137-145, :191-203, :250-300,
    :309-341, :352-374; `database-config` :71, :99, :370.
  - **D5, `refines`:** `errors` :304; `api` :470; `conditional` :156; `principles.md` :384-387.
  - **D6, names and fields:** `errors` :8, and the one-line entries at :300-335 gain their fields;
    `api` :480. `principles.md` :156-159 and `binding` :393-399 stay.
  - **D7, layers:** `errors` :9, the table at :14-26, and the "Layer" line of each section (:36, :82,
    :101, :116, :146, :163, :180, :217, :235, :261, :287).
  - **D8, `ConfigReadError`:** `api` :155-163, :171-172, :203, :327; `testing` :180; `secrets`
    :211-219.
  - **D9, generated modules:** `api` :452-458; `browser` :112-115;
    [`overview`](../../site/content/docs/bake/overview.mdx):133-143; `principles.md` :279-280. The
    pages that describe the dev check (`errors` :26 and :285-298, `browser` :259-272) change with #63;
    this ADR adds that its error is a rejected import.
    [`library-authors`](../../site/content/docs/guides/library-authors.mdx):227-237 and :330 still
    show the shim throwing it.
  - **D10, secrets:** `errors` :30-32, :194, :217, :315-316; `principles.md` :174-176, :465 and
    :483-484; `secrets` :194-219, :352-358, :398-399; `database-config` :323-324, :341-343, :428, :430;
    `api` :135 and :350-351.
  - **D11, N1 and N2:** `principles.md` :396-398; `errors` :307 and :331; `api` :109, :471, :478;
    `conditional` :75, :138-149, :156, :169-170, :178; `errors` :304. The rule is already right at
    `principles.md` :162-163, `binding` :356-358, `identity` :178 and `node-server` :246. ADR 0001
    :359-363 agrees.
  - **D11, N3:** `conditional` :179; `principles.md` :399-402. `errors` :116 and `identity` :170-178
    stay.
  - **D11, N4 and N5:** `secrets` :103-115; `tessera` :34; `browser` :193 and :242;
    [`decisions`](../../site/content/docs/reference/decisions.mdx):101.
  - **D11, N6:** `errors` :328; `binding` :361-369; `secrets` :309-335; `node-server` :222 and
    :242-250; `database-config` :44; `api` :313-320.
  - **D11, N7 and N8:** `errors` :163, :313 and :335; `api` :157 and :322; `browser` :182.
  - **D12:** `errors` :12, :259-261, :313, :317-318, :339; `principles.md` :426; `database-config` :55,
    :235, :391; `api` :116-117, :146-151, :287-291; `binding` :125-133 and :370-372; `secrets` :358-362
    and :393-396; `cloudflare-workers` :72;
    [`freshness`](../../site/content/docs/concepts/freshness.mdx):185-193.
  - **Missing from `api` :464-482 today,** added by pull request 83 with no new name: `CoherenceError`,
    `CoherenceGroupSourceError`, `SecretNameInClientTargetError` and the three `Inheritance…` errors.
  - **Status:** [the ADR index](./README.md), `decisions` :33-34, and
    [`ROADMAP`](../../ROADMAP.md):18-20, :60-61 and :63-66, where "error base class" becomes the error
    shape.
  - `site/content/docs/principles.mdx` is generated from `principles.md` and follows it.

**Security posture**

- Stronger: the rule for secrets covers fields, `cause` and JSON as well as text, and an error from a
  secret-serving provider has one shape on reads and writes.
- Unchanged: what is refused. N4, N5 and N6 change the name of a refusal, never whether it happens. The
  one check that gets weaker is N3's, under option A, and it is not about secrets.
- The limits are in D10 (paths, digests, public providers) and D1 (a brand can be forged).

---

## Scope — what this ADR is *not*

- **Not a ruling on which errors ship in v0.1** (#66). A code that nothing throws yet costs nothing.
- **Not the wiring digest,** nor what happens when the lockfile is missing (#49, ADR 0015).
- **Not the dev-check guard** (#63). D9 says only what its error looks like.
- **Not a rewrite of the messages.** The pages keep their wording except where D6 changes the order.
- **Not HTTP statuses, retries or exit codes.** `code` and `layer` are what a caller maps from.
