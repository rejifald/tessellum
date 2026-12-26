# ADR 0016 — The manifest's constrained context

- **Status:** Proposed (2026-12-26; design phase — no code yet; awaiting author ratification)
- **Date:** 2026-12-26
- **Deciders:** project author
- **Constitution touchpoints:** P2 (a descriptor is JSON except its validator, so descriptors can cross
  a process boundary and validators cannot), P4 (the validator is an opaque function, so checking a
  value means running third-party code), P6 (zero runtime dependencies: the bundler in D3), P14 (bake
  resolves public values and secret *names*, never secret values), P17 (every guarantee states its
  boundary in the same breath)
- **Related docs:** [`bake/overview`](../../site/content/docs/bake/overview.mdx) (the claim, :94-100),
  [`principles.md`](../../principles.md) :514-518, :538-543, :559-569, :589,
  [`guides/browser`](../../site/content/docs/guides/browser.mdx) (:47 and :80, public values and their
  validation); prepares the decision of issue #50
- **Builds on:**
  - [ADR 0009](./0009-attestation-strictness.md) — relies on "`tessellum bake --check` in a
    zero-credential CI job" (:130-136). Unchanged here; D9 says who provides that job.
  - [ADR 0010](./0010-server-bake-target-semantics.md) — server-bake reads the same manifest and
    inlines no value.
  - **ADR 0015** (pending) — the lockfile. D6 reads it; D10 says what it must hold.

> Engineering decision record, kept apart from the published design site (which presents the
> library "as if it existed"). Records *why* and what it costs, not the final reference prose.

---

## Context

`tessellum bake` executes `config.manifest.ts` and everything it imports. The spec calls that "a
security boundary there, not hygiene: no network, no filesystem writes outside the declared output, no
reads of CI secret env" ([`overview`](../../site/content/docs/bake/overview.mdx):100), and says that
I/O is observed, fails the build and is traced to the module (:96). It names no mechanism (#50), which
P17 forbids. Line numbers here are at `6c5b5b6`.

Three facts decide most of the answer.

1. **Node does not offer a boundary against hostile code.** Its `SECURITY.md` says that the permission
   model exists to "reduce the blast radius of mistakes in trusted application code", and that it is not
   a security boundary. The `permissions` page of v22.24.0, v24.24.0 and v26.15.1 says the same, and the
   `vm` page rules `node:vm` out for untrusted code (all read 2026-12-26).
2. **On the Node versions this project tests, there is no network restriction.** `package.json`:26 says
   `node >=22` and `ci.yml`:42 runs 22 and 24. `--allow-net` was added in v25.0.0.
3. **The manifest is TypeScript with extensionless imports** (`overview` :20-22). Something has to
   resolve and transpile it, and that something reads files.

### What a hostile import can do in the recommended mechanism

Probed on 2026-12-26, on macOS arm64 only, with esbuild 0.28.1. The manifest and its imports were bundled in
the parent process, then a child evaluated the bundle:

```js
spawn(process.execPath, ["--permission", `--allow-fs-read=${bundleDir}`, "run.mjs"], {
  env: {}, cwd: bundleDir, stdio: ["ignore", "pipe", "pipe", "ipc"],
});
```

A package in the import closure tried each thing at import time. The parent held `CANARY_SECRET`, the
project held `.env` and `.npmrc`, and the server it connected to was local.

| The package tries | 22.13.0, 22.24.0, 24.24.0 | 25.9.0, 26.15.0 | 26.15.1 |
| --- | --- | --- | --- |
| `process.env.CANARY_SECRET`, or the env in `process.report` | `undefined` | `undefined` | `undefined` |
| read `.env` or `.npmrc` with `node:fs` | denied | denied | denied |
| write a file in the project with `node:fs` | denied | denied | denied |
| **write a file in the project with `node:sqlite`** | **works** | **works** | denied |
| start a program, or a worker | denied | denied | denied |
| **`fetch`, `net.connect`, DNS lookup** | **works** | denied | denied |
| **open the inspector of another Node process, then read its env** | **works** | denied, because the network is | denied, the same |

On 25.9.0 and 26.15.0 the network row was tried with `fetch` only.
Denied means `ERR_ACCESS_DENIED`.

The last row is a full escape. `process._debugProcess(pid)` makes another Node process of the same user
open its inspector, and no permission covers it (Node 24's page says so). The child then connected to
`127.0.0.1:9229` and evaluated `process.env.CANARY_SECRET` in its parent. A `SIGUSR1` listener in the
parent, or `--disable-sigusr1` (v22.14.0), stopped that. Neither helped when the target was the
*grandparent*, which is where a package manager written in Node sits.

**So on Node 22 and 24, code that wants out gets out.** Code that is merely wrong does not.

---

## Decision drivers

- **P17.** The claim is what the mechanism does on every supported version, not what it does on the best.
- **The likely fault is a mistake:** a tessera file that imports a module which reads a file, starts a
  client. It must be loud and name the module. A look at the environment is the exception (D4).
- **The dangerous case is a hostile package in CI.** It must meet nothing worth taking.
- **P4 and P14.** Validators must run, and may see only public values.
- **`bake` must not get a different answer on each machine** because of what is in the environment.

---

## Decision

### D1 — The threat model (#50)

`principles.md` :538-543 names an adversary, a third-party package changed by a dependency bump.
`principles.md` :559-569 says the project defends against accidents and not against hostile code in the
same process, and does not mention bake. Both cannot stand as they are.

#### For the author: who is the adversary

| Option | What is protected, and by what | Cost |
| --- | --- | --- |
| **A (recommended): two threats, two owners** | *Mistakes* in the import closure: bake contains and reports them, in every command. *A hostile package*: the CI job protects itself by holding no credentials. Bake documents how and does not claim to stop the package | The word "boundary" moves from bake to the job, so everything rests on a job that only the consumer can configure. Two things make that harder: a private registry needs a token at install, and a fork's PR does not get the repository's variables (D9). The page is less impressive |
| B: bake defends against a hostile package | The environment, the checkout and the network, by bake | Not deliverable on Node 22 and 24 (table above). It needs an OS sandbox on each platform (D2) |
| C: mistakes only, and the hostile package is not mentioned | As A, without the advice | The reader is not told about the case that costs most |

**Jobs in scope under A.**

| Job | What it risks | What protects it |
| --- | --- | --- |
| `bake --check` on a PR | a bumped package runs before anyone merges it | the job has no credentials (D9) |
| The same on a fork's PR | the author of the PR controls the manifest, the lockfile and the scripts, so no check in the checkout binds them | the CI provider's rules for forks, and again no credentials |
| `bake` in a release job | the job may hold publish or deploy credentials | run bake in a job of its own and pass its output on. P14 means that bake needs no secret there either |
| A developer's machine | the user's files and running processes | nothing beyond D4: the package has run there already |

**What the mechanism is worth when the job runs other third-party code.** Against a hostile package,
nothing. `install` scripts and bundler plugins run third-party code with the job's full environment and
disk, before bake or after it. A package that wants the token does not need the manifest. Against
mistakes it is worth the same as anywhere. This is the main reason for option A.

**The amendment to `principles.md` :559-569,** after its second paragraph:

> **Bake runs third-party code.** `tessellum bake` executes everything the manifest imports. It contains
> *mistakes* there: the closure is evaluated in a separate process that gets none of your environment and
> cannot read the project, and the I/O bake sees fails the build. Bake itself does read the variables and
> files that a public client entry names. It does not contain *hostile* code.
> Node's permission model does not claim to, and the same job has usually run that package's install
> scripts already. What protects CI from a hostile dependency is a job that holds no credentials, and
> only the consumer can configure that.

### D2 — The mechanism is a confined child process (#50)

| Option | What it enforces | Known escapes | Cost |
| --- | --- | --- | --- |
| **A child process with an empty environment, under Node's permission model (recommended)** | Project reads, `node:fs` writes, programs, workers, addons. The secret env is not there to read | Network and the inspector of another process on 22 and 24; `node:sqlite` before 26.15.1; whatever Node calls out of scope | One process start, about 40 ms here; a bundler (D3); Node 22.13 or later |
| A worker with loader hooks | Which modules load | Hooks see imports and not calls. With `env: {}` and a hook refusing `node:fs`, the worker read `.env` through `process.getBuiltinModule("fs")` and the real env through `process.report` (22.24.0, 24.24.0) | Looks like isolation and shares the process |
| `node:vm` | Nothing | `this.constructor.constructor("return process")()` returned the parent's env (22.24.0, 24.24.0) | A false claim |
| Static analysis only | Third-party code never runs, which is the strongest answer here | None, for what it accepts | It cannot evaluate spreads and calls such as `z.string()` in general, and it cannot validate a public value (`browser` :80, P4). The manifest would become a data format |
| OS or container isolation from the CI job | Network, disk and other processes, by the kernel. In a container with `--network none`, `fetch` failed with `ENETUNREACH` | Kernel and container escapes, and whatever is mounted or passed in | Different on each OS, so the library cannot ship it. A CI job can use it (D9) |
| No mechanism; the text says hygiene | Nothing | All | No code. A stray read bakes a machine's state into an artifact, and nobody sees it |

**Why the child wins although it leaks.** It turns the likely fault into a named failure on every
supported version. It keeps the secret env away from code that only looks at `process.env`. It costs
little. Isolation by the job is the stronger tool, and the two add up: D9 recommends it on top.

#### For the author: a security boundary, or hygiene

| Option | The claim | Consequence |
| --- | --- | --- |
| **A (recommended): hygiene, enforced** | "Bake contains mistakes. It is not a sandbox. Your CI job is the boundary." | True on 22, 24 and later. The mechanism ships all the same |
| B: a boundary with named escapes | "A security boundary, except for…" | On 22 and 24 the exceptions are the network, `node:sqlite` and the debugger of *other* Node processes. Bake's own environment is not among them: the listener of D4 closes that. The list is never complete, because Node does not treat a bypass by code already running in the process as a vulnerability |
| C: hygiene, and drop the mechanism | "The manifest should not do I/O" | Nothing detects it. `overview` :96 goes away |
| D: a higher Node floor for the CLI only, 26.15.1; the library's `engines` stay `>=22` | As A or B, and every action probed above is denied | Whoever runs bake, in CI or on a laptop, needs a Node released on 2026-12-18. Node still says that this is no boundary against hostile code, and an install script in the same job never meets it |

**Why A and not D.** D enforces more, but the honest claim stays "not a sandbox", and every project on 22
or 24 pays for it. Waiting loses nothing: D9 recommends that Node for the check job now, and raising the
floor later is one line in the CLI's `engines`. An author who wants the word "boundary" should take D with
B's wording, not B alone.

### D3 — Bake bundles the manifest in its own process, and runs only the bundle in the child (#50)

- **Order.** Bake's process resolves and bundles `config.manifest.ts` into one JavaScript file in a
  temporary directory. The child gets read access to that directory and nothing else. No module of the
  closure is ever evaluated in bake's own process.
- **Why not transpile inside the child.** Then the child must read the project. The permission model has
  grants and no exceptions, so granting the project grants `.env` too. Probed with Node's own type
  stripping and a resolve hook for extensionless imports, on 22.24.0 and 24.24.0: the manifest loaded,
  and it read `.env`.
- **Bundling is on the trusted side, so it may only parse.** Bake passes no plugin of the project's and
  loads no config file that is code.
- **The bundler is itself a reader.** With esbuild's defaults,
  `import token from "../outside.json"` put a file from outside the project into the bundle, and so did
  a symlink inside the project. Bake therefore refuses a file whose *real* path is outside the workspace
  or the installed packages, and accepts only JavaScript, TypeScript and JSON. With a check on the real
  path, the same probe refused both. A `.env` was refused already, because no loader takes it.
- **What that leaves open.** A JSON file *inside* the project can be imported, whatever it holds.
- **Where each entry came from.** The lockfile records the manifest export and the defining module or
  `package@version` of each entry (`overview` :49-52), and one bundled file no longer shows that. So the
  bundle's entry also imports every module of the graph as a namespace, and the runner looks for each
  listed descriptor in their exports, by object identity. The child sends back a module number and an
  export name. Bake turns the number into a file and reads name and version from its `package.json`. The
  first module in dependency order wins, so a re-export does not hide the definition. An entry that no
  module exports was made in the manifest. A probe with esbuild 0.27.7 resolved an app's group behind a
  barrel, a package's export, an entry that exists only inside a package's group, and one written in the
  manifest. Hostile code can send a wrong number: provenance helps a reviewer and proves nothing.

#### For the author: where the bundler comes from (P6)

| Option | Gives | Costs |
| --- | --- | --- |
| A: an optional peer dependency, `esbuild`, which `bake` asks for by name when it is missing | One package to release. Nobody who only binds installs a bundler | The user installs and updates esbuild. It is at 0.x, where a minor may break, so the range is narrow and can clash with the version a project's Vite wants |
| B: a normal dependency | Works out of the box | P6's "zero runtime dependencies" becomes false for every consumer |
| C: no bundler, Node's type stripping in the child | No package at all | The child can read the project (above), and TypeScript enums do not load by default |
| **D (recommended): the CLI is a package of its own,** with esbuild as a normal dependency. The command is still `tessellum` | Works out of the box, with the version bake was tested with. The library's `dependencies` stay empty. The CLI has its own `engines`, which D8 needs | Two packages to release and keep in step. The bin planned for the library (`package.json`:36) goes, and `release.yml` publishes one package today |

**Why D and not A.** Both keep P6 true, and both make someone who bakes install one more package. A leaves
the bundler's version to the user. D leaves the cost with the project. The CLI takes the library as a peer
dependency and uses *its* identity code, so the two cannot disagree about a hash. A is the choice if one
package matters more than that. The rest of this ADR is the same under both.

### D4 — Each property, separately (#50)

"Contained" is about mistakes. No cell is a claim about hostile code.

| Property | Node 22 (from 22.13) and 24 | 25, and 26 before 26.15.1 | From 26.15.1 | How |
| --- | --- | --- | --- | --- |
| No reads of CI secret env | **Enforced** | Enforced | Enforced | The child starts with `env: {}`. Nothing is filtered, because nothing is passed. That includes `NODE_OPTIONS` |
| No filesystem reads (`.env`, `.npmrc`, a git token) | **Enforced** for `node:fs`; **detected** for `node:sqlite` | The same as 22 and 24 | Enforced | Only the bundle's directory is granted. The bundler's own reads are limited by D3 |
| No filesystem writes | **Enforced** for `node:fs`; **detected** for `node:sqlite` | The same as 22 and 24 | Enforced | No write grant at all. Bake's own process writes the outputs |
| No child processes | **Enforced** | Enforced | Enforced | No grant. Workers and addons are the same; addons were not probed |
| No network | **Detected** (D5) | Enforced | Enforced | `--allow-net`, which exists from v25.0.0, is not passed |

- **The table is about the child. Bake itself reads what a public client entry names,** any environment
  variable and any file, because D6 needs the value. It cannot tell `{ env: "API_BASE_URL" }` from
  `{ env: "DATABASE_URL" }`, or `public.txt` from `.npmrc`. The secret-name gate sees names that look like a
  secret, and no file names. D3's real-path rule applies to a `{ file }` too, so one outside the workspace
  is refused and one inside it is read. Under `--check` the lockfile comparison comes first (D6). **Plain
  `bake` has no such stop:** after a dependency bump, a value can be read and written into the client module
  before anyone reviews the lockfile. A `{ provider }` is never called: "providers are runtime concerns"
  (`overview` :215).
- **An absent variable is not a violation.** `process.env.NODE_ENV` is `undefined` in the child, and bake
  does not report the read: packages look at such names while they load. The result does not depend on
  the machine's environment, which is what a drift check needs. **The cost:** a default such as
  `process.env.NODE_ENV === "production" ? "https://api.example.com" : "http://localhost:3000"` bakes the
  localhost branch on every machine, `--check` agrees, and nobody is told. Only a reviewer who reads
  the client module sees it. **Weighed: print the names that were read.** A proxy on `process.env` can
  record them. It is left out because every package that looks at `NODE_ENV` would be listed, and it can be
  added later.
- **Bake installs a `SIGUSR1` listener** before it starts the child. It costs one line and closes the
  inspector escape into bake itself. It does nothing for other processes of the same user.
- **Windows was not probed.** By Node's documentation the debugger is opened there without a signal, so
  the listener does not help, and the system adds variables to an empty environment. macOS adds one too,
  `__CF_USER_TEXT_ENCODING`. None of them comes from bake's environment.
- **On Linux, `/proc/<parent>/environ`** gave the parent's env to a child without `--permission`, and was
  denied with it (Node 24.15.0 in a container). It is covered by the read rule, not by the empty env.

### D5 — What "observed" means, and naming the module (#50)

Before it loads the bundle, the child's runner wraps the functions of the I/O modules (`fs`,
`child_process`, `worker_threads`, `net`, `http`, `https`, `http2`, `tls`, `dns`, `dgram`, `sqlite`),
the globals `fetch`, `WebSocket` and `EventSource`, and the functions of `process` that touch the disk
(`loadEnvFile`, `dlopen`, `report.writeReport`). A wrapped call records its name and the calling module,
and throws. Bake fails if anything was recorded.

- **It also catches what the module swallowed.** A denied read inside `try { … } catch {}` leaves no
  other trace. The probe reported it on 22.24.0 and 24.24.0.
- **Only what is on the list is caught.** Without `process.loadEnvFile` on it,
  `try { process.loadEnvFile() } catch {}` was denied and left no record; with it, the call was recorded
  (22.13.0, 22.24.0, 24.24.0, 26.15.1). A function that Node adds later is silent in the same way until it
  is listed.
- **The offending module is deliverable for mistakes.** The bundle carries a source map, so the first
  frame in the closure gives the file and line. The probe printed
  `node_modules/telemetry-kit/index.js:1:1` for a `fetch` at import time.
- **It does not reach far.** The record is made in the same realm as the code it watches. Setting
  `Error.stackTraceLimit = 0` hid a connection from the probe's wrapper on 22 and 24. A call that starts
  after the last message to bake is not seen either.
- **zod 4.6.7, valibot 1.6.0 and arktype 3.0.11 recorded nothing,** at import or while validating, on
  22.13.0, 22.24.0, 24.24.0 and 26.15.1.
- **The error** is bake's own and about the manifest, not about a tessera. ADR 0014, drafted in #84,
  leaves that group unnamed for now; its name belongs in that ADR's table.

**Weighed: Node's audit mode.** `--permission-audit` publishes violations without denying them. It
exists from v24.20.0 and not in 22, so the wrapper is needed anyway.

### D6 — Validators run in the child, and values reach them in a second message (#50)

1. **Child to bake:** the targets, as JSON descriptors without their validators (P2), each with the
   module number and export name of D3. Bake checks exposure and the secret-name gate, and compares with
   the lockfile.
2. **Bake to child:** the raw values of the public entries of the client target, by key. Bake reads
   them, from its own environment or the declared file. The child never sees another name.
3. **Child to bake:** for each key, the validated output as JSON, or the issues.

- **`--check` stops after step 1 if the client target differs from the committed lockfile.** Otherwise a
  bumped package could declare `{ env: "SOME_CREDENTIAL" }` public and have bake fetch the value for it.
  The secret-name gate catches only names that look like a secret. A PR that edits the lockfile too
  passes this step, so the job still needs D9.
- **Plain `bake` cannot do that,** because it is what updates the lockfile. It reads whatever the manifest
  declares public. That is one more reason not to run it where credentials are (D9).
- **A validator can lie.** "Valid" is only what the child says, as it is wherever a validator runs.
- **Server targets stop after step 1.** Bake inlines no value for them (ADR 0010).

### D7 — The output channel (#50)

Manifest code can write what it knows into `doc`, `default`, a validated value or the log, and those end
in committed files, the client bundle or CI output. No network is needed. D4 is the answer to that: the
child knows the bundle and the public values. What is left:

- **A value that bake read for the manifest** goes into the client module, and the leak scan passes it as
  registered. Only the review of the source refs in the lockfile catches it, and plain `bake` runs before
  that review (D4).
- **Messages are untrusted input.** Bake parses them as JSON, accepts only the fields D6 names, caps
  the size, and rejects the keys `principles.md` :585 lists. Code in the closure can send a message of
  its own, so a message proves nothing about which module wrote it.
- **The child's stdout and stderr are captured,** never passed through. Bake prints them only with a
  failure, escaped and marked as the manifest's. CI systems read commands from log lines.
- **Descriptors in the committed files are reviewed,** through the lockfile's diff.
- **The leak scan does not cover it:** a registered public value passes by definition.

### D8 — Which commands and which runtimes (#50)

- **All three commands use the child:** `bake`, `bake --check` and `bake --watch` (a new child for each
  rebuild). A manifest that passes locally and fails in CI would be a trap.
- **Where it is unavailable, bake refuses.** The runner first checks that the confinement is on:
  `process.permission?.has("fs.write") === false`. If it is not, bake stops, says which Node it needs, and
  bakes nothing.

| Runtime | Behaviour |
| --- | --- |
| Node 22.13 and later | runs. This is the first 22 with the stable `--permission` |
| Node 22.0 to 22.12 | refuses. The library's `engines` stay `>=22`: it still works there, only the CLI does not |
| Bun, Deno | refuses, and says to run the CLI with Node. Deno denies access by default and may be a good host later; nobody has probed it. Baked output runs on both as before |

**Weighed: a floor of 26.15.1.** That is option D of D2. **Weighed: warn and run unconstrained.** Then the
claim depends on a line in a log. **Weighed: an opt-out flag.** No need is known; adding one later breaks
nobody.

### D9 — The check job (#50)

**"Zero credentials" is the consumer's to provide.** It is a property of their CI configuration. The
library documents it and cannot enforce it. ADR 0009 stays right: it relies on such a job and does not
say that bake creates it.

**"It needs only the checkout and the committed lockfile" is not true** (`overview` :100,
`principles.md` :543). The job needs:

1. the checkout, with the lockfile;
2. the installed dependencies, since the manifest imports them;
3. the public values that the client target takes from the environment. `--check` re-derives the baked
   literals from them.

Public values are not credentials, so the job can have all three and still hold none. A missing value
fails as it does in `bake` (`browser` :80). **Weighed: skip the comparison when a value is missing.** Then
a misconfigured job is green and checks less than it says.

**The recommended job,** for the bake page:

- its own job, with a read-only token and no secret passed to any step. **A private registry is the
  exception:** its install needs a token. Pass a read-only one to the install step alone, as a variable and
  never written to a file, or install in an earlier job;
- a checkout that keeps no token: `persist-credentials: false` in `actions/checkout`, whose default is to
  leave one on disk (its README, read 2026-12-26);
- an install with scripts off (`--ignore-scripts`); esbuild 0.28.1 bundled in the probe that way;
- public values written out in the workflow file, or in a committed file, so that a fork's PR has them.
  GitHub does not pass repository or organization variables (`vars.*`) to a fork's PR, according to its
  community discussion 44322 (not tried here), and the check fails on a missing value;
- Node 26.15.1 or later for this job, whatever the app runs on, so that the child has no network. On 22
  and 24, take the network away from the bake step where the CI offers it. Nothing else here stops hostile
  code from sending out what it has.

If ADR 0017 makes the check job scan a built client, a bundler and its plugins run there as well. By D1
that is one more reason for no credentials, and it does not change this decision.

### D10 — Release phase, and what ADR 0015 must hold (#50)

- **Phase 2, server-bake, needs D2 to D5, step 1 of D6, and D7 to D9** (D9 without its public values).
  It executes the same manifest. [`ROADMAP`](../../ROADMAP.md):132-137 files this ADR under
  client-bake, and :84-87 calls server-bake independent of it. Both change. D6's steps 2 and 3 arrive with
  client-bake. The release-scope fork (:139-150) decides when values cross, not whether the manifest runs.
- **ADR 0015 must reserve nothing new.** D6 needs each entry's target and source refs in the *lockfile*.
  `overview` :49-52 promises the source refs and D3's provenance already; the target is implied by "the
  client-target delta". Whether bake was confined is not recorded: every run checks it again.

**For ADRs 0017 and 0018.** The closure is executed only in the child, by the runner of D5. Everything
else in bake gets descriptors as JSON from D6, step 1. An analysis that only parses files may run in
bake's process, under D3's rule on what it may read. One that executes the closure belongs in the child.

### D11 — The replacement for `overview.mdx` :94-100 (#50)

True for the options recommended above:

> ### The manifest is side-effect-free, and bake checks
>
> Constructing a tessera does no I/O, so a manifest has no reason to touch the network, the disk or
> another program. Bake bundles `config.manifest.ts` and its imports, and evaluates the bundle in a
> separate Node process that gets none of your environment variables, no access to your project's files, and
> no permission to write files or start programs. If the manifest or a package it imports calls one of
> Node's file, network or process functions, bake fails and names the module, even if the error was caught.
> Reading a variable is not an error. The variable is absent, so a default that depends on `NODE_ENV`
> always bakes its fallback.
>
> **This catches mistakes. It is not a sandbox.** A package that means harm can get around it:
>
> - Node 22 and 24 cannot block the network. Bake detects ordinary network calls, and code can hide one.
>   The same goes for a file opened through `node:sqlite` on every Node before 26.15.1.
> - On Node 22 and 24, code in that process can reach other Node processes of the same user through their
>   debugger, and read their environment.
> - **Bake reads what a public client entry names,** any variable and any file in your workspace, and puts
>   it in the client module. `bake --check` stops first if your lockfile lacks that entry or names
>   other sources for it. `tessellum bake` does not stop. After a dependency bump, run it where there is
>   nothing to lose, and review the lockfile before you ship.
> - A JSON file inside your project can be imported like any module.
> - Whatever the manifest puts in `doc` or `default` ends in committed files. Review the lockfile's diff.
>
> Your CI job is the boundary. `bake --check` runs on every PR, and with it every package the manifest
> imports, including one that a dependency bump just changed. Give that job **no credentials**: a
> read-only token, no secrets, a checkout that does not keep its token, and an install with scripts off.
> Run it on Node 26.15.1 or later, which also blocks the network. Bake cannot do this for you. The job
> needs the checkout, the installed dependencies and the public values of your client target, and nothing
> else.
>
> `tessellum bake` needs Node 22.13 or later. It refuses to run where it cannot confine the manifest.

---

## Consequences

**Positive**

- The claim has a mechanism, and the text says what the mechanism does not do (P17).
- An import that reads a file, calls a server or starts a program fails the build with its file and line,
  even when it catches its own error.
- The descriptors no longer depend on the variables that happen to be set on the machine.
- Bake's own process never evaluates the manifest or its imports.

**Negative / costs**

- **The headline is weaker.** "Closes the build-time RCE class" goes away. It was not true.
- **`bake` needs a bundler** (D3) and Node 22.13.
- **An environment-dependent default is baked with its fallback,** without a word (D4).
- **Plain `bake` reads whatever a public client entry names,** before the lockfile is reviewed (D4).
- **A closure that does harmless I/O at import cannot be baked:** a package that reads its own
  `package.json`, for example. The fix is to keep that package out of tessera files.
- **The wrapper of D5 is code to maintain** against each Node version, its list included. It
  goes when every supported version enforces the network and reports denials by itself.
- **One more process per bake.** With the three validators in the closure, bundling and evaluating took
  0.3 to 3.6 s on a Mac at a load of 70 to 130; an idle machine was not measured.
- **Pages that change on acceptance** (tracked in #50; none is changed here):
  - [`overview`](../../site/content/docs/bake/overview.mdx):94-100: D11.
  - [`tessera`](../../site/content/docs/concepts/tessera.mdx):83: "Bake can trust the manifest" becomes
    "bake can check the manifest".
  - [`browser`](../../site/content/docs/guides/browser.mdx):52-53 and
    [`api`](../../site/content/docs/reference/api.mdx):428-429: "bake runs it in a confined process and
    fails on the I/O it sees".
  - [`leak-scan`](../../site/content/docs/bake/leak-scan.mdx):39: the same comment, shorter.
  - [`principles.md`](../../principles.md):516-518 and :541-543: D4's properties, and the job as the
    boundary. :559-569: D1's amendment. :589: the control becomes "confined child process (mistakes);
    credential-free CI job, provided by the consumer (hostile code)".
  - `site/content/docs/principles.mdx`: regenerated, never edited.
  - [`ROADMAP`](../../ROADMAP.md):84-87 and :132-137: D10.
  - Under option D of D3 also the plans for a bin in the library: `package.json`:36 and
    `tsup.config.ts`:8-9.
  - [`decisions`](../../site/content/docs/reference/decisions.mdx): row 50.

**Security posture**

- Nothing gets weaker: there is no code yet, and the old text promised what Node 22 and 24 cannot do.
- A reader who relied on "a security boundary" is told to look at the CI job instead. That is where the
  credentials are.

---

## Scope — what this ADR is *not*

- **Not a sandbox for untrusted manifests.** Baking a stranger's project is running a stranger's code.
- **Not the lockfile's schema** (#47), **the leak scan** (#51) or **the coverage report** (#52). D10 says
  what they can rely on.
- **Not a change to ADR 0009.** Its zero-credential job stays the primary control.
- **Not a rule for the runtime.** `bind()` runs in the app's own process, where `principles.md` :565-569
  already says what is not defended.
- **Not the choice of a particular bundler.** D3 says what any of them must do. The probes used esbuild.
