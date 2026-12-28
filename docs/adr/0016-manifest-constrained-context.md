# ADR 0016 — The manifest's constrained context

- **Status:** Accepted (2026-12-27; design phase — no code yet)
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
  validation); decides the question of issue #50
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

### What a hostile import can do in the chosen mechanism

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

#### Decided: who is the adversary

**A,** by the author on 2026-12-27. The other options are the alternatives considered.

| Option | What is protected, and by what | Cost |
| --- | --- | --- |
| **A (chosen): two threats, two owners** | *Mistakes* in the import closure: bake contains and reports them, in every command. *A hostile package*: the CI job protects itself by holding no credentials. Bake documents how and does not claim to stop the package | The word "boundary" moves from bake to the job, so everything rests on a job that only the consumer can configure. Two things make that harder: a private registry needs a token at install, and a fork's PR does not get the repository's variables (D9). The page is less impressive |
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
> *mistakes* there: the closure is evaluated in a separate process that cannot read the project and is
> passed none of your environment (Windows still fills in a few system variables), and the I/O bake
> watches for fails the build. Bake itself does read the variables and files that a public client entry
> names. It does not contain *hostile* code. Node's permission model does not claim to, and the same job
> has usually run that package's install scripts already. What protects CI from a hostile dependency is a
> job that holds no credentials, and only the consumer can configure that.

### D2 — The mechanism is a confined child process (#50)

| Option | What it enforces | Known escapes | Cost |
| --- | --- | --- | --- |
| **A child process with an empty environment, under Node's permission model (chosen)** | Project reads, `node:fs` writes, programs, workers, addons. The secret env is not there to read | Network and the inspector of another process on 22 and 24; `node:sqlite` before 26.15.1; whatever Node calls out of scope | One process start, about 40 ms here; a bundler (D3); Node 22.13 or later |
| A worker with loader hooks | Which modules load | Hooks see imports and not calls. With `env: {}` and a hook refusing `node:fs`, the worker read `.env` through `process.getBuiltinModule("fs")` and the real env through `process.report` (22.24.0, 24.24.0) | Looks like isolation and shares the process |
| `node:vm` | Nothing | `this.constructor.constructor("return process")()` returned the parent's env (22.24.0, 24.24.0) | A false claim |
| Static analysis only | Third-party code never runs, which is the strongest answer here | None, for what it accepts | It cannot evaluate spreads and calls such as `z.string()` in general, and it cannot validate a public value (`browser` :80, P4). The manifest would become a data format |
| OS or container isolation from the CI job | Network, disk and other processes, by the kernel. In a container with `--network none`, `fetch` failed with `ENETUNREACH` | Kernel and container escapes, and whatever is mounted or passed in | Different on each OS, so the library cannot ship it. A CI job can use it (D9) |
| No mechanism; the text says hygiene | Nothing | All | No code. A stray read bakes a machine's state into an artifact, and nobody sees it |

**Why the child wins although it leaks.** It turns the likely fault into a named failure on every
supported version. It keeps the secret env away from code that only looks at `process.env`. It costs
little. Isolation by the job is the stronger tool, and the two add up: D9 recommends it on top.

#### Decided: a security boundary, or hygiene

**A,** by the author on 2026-12-27: Node 22.13 is the floor (D8), and the claim is hygiene.
The other options are the alternatives considered.

| Option | The claim | Consequence |
| --- | --- | --- |
| **A (chosen): hygiene, enforced** | "Bake contains mistakes. It is not a sandbox. Your CI job is the boundary." | True on 22, 24 and later. The mechanism ships all the same |
| B: a boundary with named escapes | "A security boundary, except for…" | On 22 and 24 the exceptions are the network, `node:sqlite` and the debugger of *other* Node processes. Bake's own environment is not among them, except on Windows: elsewhere the listener of D4 closes that. The list is never complete, because Node does not treat a bypass by code already running in the process as a vulnerability |
| C: hygiene, and drop the mechanism | "The manifest should not do I/O" | Nothing detects it. `overview` :96 goes away |
| D: a higher Node floor for the CLI only, 26.15.1; the library's `engines` stay `>=22` | As A or B, and every action probed above is denied | Whoever runs bake, in CI or on a laptop, needs a Node released on 2026-12-17. The runner needs a version check, because `engines` only makes npm warn and D8's check passes on 24. Node still says that this is no boundary against hostile code, and an install script in the same job never meets it |

**Why A and not D.** D enforces more, but the honest claim stays "not a sandbox", and every project on 22
or 24 pays for it: it would need a second Node to bake. D9 recommends 26.15.1 for the check job, where it
matters most. The word "boundary" would need D with B's wording, not B alone.

**Waiting has a price.** Before the first release the higher floor costs nobody anything. After it,
raising the floor breaks everyone who bakes on 22 or 24. The other direction is free: a floor that starts
at 26.15.1 can be lowered later without breaking a build.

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
  bundle's entry also imports modules of the graph as namespaces, and the runner looks for each listed
  descriptor in their exports, by object identity. The child sends back a module number and an export
  name. Bake turns the number into a file and reads name and version from its `package.json`. The first
  module in dependency order wins, so a re-export does not hide the definition. Hostile code can send a
  wrong number: provenance helps a reviewer and proves nothing.
- **Only modules that static `import`s lead to, from the manifest on, are imported that way.** The
  bundler lists the kind of each import. The target of an `import()`, or of a `require()` inside a
  function, would otherwise run although the manifest never asks for it, and its I/O would fail a clean
  manifest. **What remains:** a module that the bundler would drop as unused, because its package says
  `sideEffects: false`, does run, as it would in Node without a bundler.
- **An entry that none of them exports is recorded as `unknown`,** never as made in the manifest. It can be
  written in the manifest, returned by a package's function such as `createWidgetTesserae({ prefix })`, or
  exported by a module that only `require()` or `import()` reaches. Bake cannot tell these apart. **The
  limit:** when a bump changes such an entry, the lockfile's diff shows the change and not the package. The
  lint warning for definitions in the manifest (`overview` :44-46) cannot rest on `unknown`; it has to
  find the constructor call in that file's source. **Weighed: take the package from the call stack of the
  constructor.** It would name the function's package. It was not probed and can be added later.
- **Probed with esbuild 0.27.7.** The lookup resolved an app's group behind a barrel, a package's export
  and an entry that exists only inside a package's group. An entry from a package's function and one
  written in the manifest both came out as `unknown`. With every module imported, a lazy `import()` target
  and a `require()` target ran; with static imports only, neither did.

#### Decided: where the bundler comes from (P6)

**D,** by the author on 2026-12-27. The other options are the alternatives considered.

| Option | Gives | Costs |
| --- | --- | --- |
| A: an optional peer dependency, `esbuild`, which `bake` asks for by name when it is missing | One package to release. Nobody who only binds installs a bundler | The user installs and updates esbuild. It is at 0.x, where a minor may break, so the range is narrow and can clash with the version a project's Vite wants |
| B: a normal dependency | Works out of the box, but for the approval below | P6's "zero runtime dependencies" becomes false for every consumer |
| C: no bundler, Node's type stripping in the child | No package at all | The child can read the project (above), and TypeScript enums do not load by default |
| **D (chosen): the CLI is a package of its own,** with esbuild as a normal dependency. The command is still `tessellum` | Nothing to choose: installing it brings the bundler version that bake was tested with. The library's `dependencies` stay empty. The CLI has its own `engines`, which D8 needs | It needs a name (next table). With only the library installed, `npx tessellum bake` fails with `could not determine executable to run` (npm 11.16.0). Two packages to release and keep in step. The bin planned for the library (`package.json`:36) goes, and `release.yml` publishes one package today |

**Why D and not A.** Both keep P6 true, and both make someone who bakes install one more package. A leaves
the bundler's version to the user. D leaves the cost with the project. The CLI takes the library as a peer
dependency and uses *its* identity code, so the two cannot disagree about a hash. A is the choice if one
package matters more than that. The rest of this ADR is the same under both.

**A cost of A, B and D alike:** pnpm 11 fails an install until the project allows each dependency's build
script, and esbuild has one. So a pnpm user has to approve it once (from pnpm's documentation, not tried).

#### Decided: what the CLI package is called

**`tessellum-cli`,** by the author on 2026-12-27. The other options are the alternatives considered.

| Name | Gives | Costs |
| --- | --- | --- |
| **`tessellum-cli` (chosen)** | Nothing to set up. It fits `tessellum scan` and any later command | Anyone can publish a similar name beside it |
| `@tessellum/cli` | Only the owner of the scope can publish under it, so later packages are recognisable | An npm organization `tessellum` has to be created first. The library itself stays outside the scope |
| `tessellum-bake` | Says what most people install it for | Wrong once it also holds `tessellum scan` (ADR 0017) |

None of the three existed on npm on 2026-12-26, and nothing is reserved. **The name cannot be changed after
the first release,** only deprecated in favour of a new one. With the package installed, `npx tessellum
bake` works, and so does `npx tessellum-cli bake` (both tried with a local stand-in).

### D4 — Each property, separately (#50)

"Contained" is about mistakes. No cell is a claim about hostile code.

| Property | Node 22 (from 22.13) and 24 | 25, and 26 before 26.15.1 | From 26.15.1 | How |
| --- | --- | --- | --- | --- |
| No reads of CI secret env | **Enforced** | Enforced | Enforced | The child starts with `env: {}`. Bake passes nothing, `NODE_OPTIONS` included, so there is nothing to filter. Windows fills in system variables (below) |
| No filesystem reads (`.env`, `.npmrc`, a git token) | **Enforced** for `node:fs`; **detected** for `node:sqlite` | The same as 22 and 24 | Enforced | Only the bundle's directory is granted. The bundler's own reads are limited by D3 |
| No filesystem writes | **Enforced** for `node:fs`; **detected** for `node:sqlite` | The same as 22 and 24 | Enforced | No write grant at all. Bake's own process writes the outputs |
| No child processes | **Enforced** | Enforced | Enforced | No grant. Workers and addons are the same; addons were not probed |
| No network | **Detected** (D5) | Enforced, except for Unix domain sockets: connecting to one was open before 25.3.0, and listening on one before 25.8.2 (Node's changelog and advisory, not probed) | Enforced | `--allow-net`, which exists from v25.0.0, is not passed |

- **The table is about the child. Bake itself reads what a public client entry names,** any environment
  variable and any file, because D6 needs the value. It cannot tell `{ env: "API_BASE_URL" }` from
  `{ env: "DATABASE_URL" }`, or `public.txt` from `.npmrc`. The secret-name gate sees names that look like a
  secret, and no file names. Under `--check` the lockfile comparison comes first (D6). **Plain `bake` has
  no such stop:** after a dependency bump, a value can be read and written into the client module before
  anyone reviews the lockfile. A `{ provider }` is never called: "providers are runtime concerns"
  (`overview` :215).
- **A `{ file }` outside the workspace fails bake.** D3's real-path rule applies to it too. When the source
  order reaches such a file, bake stops and names the entry and the path. It does not go on to the next
  source: that would bake the next value without a word, while a server reads the file. **The cost:** every
  path that the docs write in a `{ file }` is under `/etc`. The public `logLevel` of `non-goals` :130
  (`LOG_LEVEL`, then `/etc/app/log-level`, then `"info"`) can be in a client target only if `LOG_LEVEL` is
  set for the bake. **Weighed: go on to the next source.** Changing to that later breaks nobody.
- **An absent variable is not a violation.** `process.env.NODE_ENV` is `undefined` in the child, and bake
  does not report the read: packages look at such names while they load. Outside the Windows list below,
  the result does not depend on the machine's environment, which is what a drift check needs. **The
  cost:** a default such as `process.env.NODE_ENV === "production" ? "https://api.example.com" :
  "http://localhost:3000"` bakes the
  localhost branch on every machine, `--check` agrees, and nobody is told. Only a reviewer who reads
  the client module sees it. **Weighed: print the names that were read.** A proxy on `process.env` can
  record them. It is left out because every package that looks at `NODE_ENV` would be listed, and it can be
  added later.
- **Bake installs a `SIGUSR1` listener** before it starts the child. It costs one line and closes the
  inspector escape into bake itself. It does nothing for other processes of the same user.
- **Windows was not probed.** By Node's documentation the debugger is opened there without a signal, so
  the listener does not help.
- **On Windows the empty environment is not empty.** libuv, which starts the child, copies eleven system
  variables from bake's own process when they are missing: `HOMEDRIVE`, `HOMEPATH`, `LOGONSERVER`, `PATH`,
  `SYSTEMDRIVE`, `SYSTEMROOT`, `TEMP`, `USERDOMAIN`, `USERNAME`, `USERPROFILE` and `WINDIR` (read in its
  source). None is a CI secret. But a default built from `USERNAME` or `TEMP` bakes that machine's value,
  and `--check` differs on the next one. macOS adds only `__CF_USER_TEXT_ENCODING`.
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
  (22.13.0, 22.24.0, 24.24.0, 26.15.1). `process.chdir()` and `v8.writeHeapSnapshot()` are not on it: Node
  denies both on the same four versions, and a module that catches the error leaves no trace. A function
  that Node adds later is silent in the same way until it is listed. A function that Node allows, such as
  `process.cwd()`, is no violation.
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
   module number and export name of D3, or `unknown`. Bake checks exposure and the secret-name gate, and
   compares with the lockfile.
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
- **ADR 0015 must let an entry's provenance be `unknown`** (D3), and must reserve nothing else. D6
  needs each entry's target and source refs in the *lockfile*. `overview` :49-52 promises the source refs
  and D3's provenance already; the target is implied by "the client-target delta". Whether bake was
  confined is not recorded: every run checks it again.

**For ADRs 0017 and 0018.** The closure is executed only in the child, by the runner of D5. Everything
else in bake gets descriptors as JSON from D6, step 1. An analysis that only parses files may run in
bake's process, under D3's rule on what it may read. One that executes the closure belongs in the child.

### D11 — The replacement for `overview.mdx` :94-100 (#50)

True for the options chosen above:

> ### The manifest is side-effect-free, and bake checks
>
> Constructing a tessera does no I/O, so a manifest has no reason to touch the network, the disk or
> another program. Bake bundles `config.manifest.ts` and its imports, and evaluates the bundle in a
> separate Node process that cannot read your project's files and has no permission to write files or start
> programs. If the manifest or a package it imports calls `fetch`, or a function of Node's modules for
> files, the network, programs or workers, bake fails and names the module, even if the error was caught.
> Bake watches a fixed list for this. A rarer call, such as `process.chdir()`, is refused too, but if the
> package catches that error, bake does not see it.
>
> Bake passes that process none of your environment variables. Reading one is not an error: it is absent,
> so a default that depends on `NODE_ENV` always bakes its fallback. On Windows a few system variables are
> still there, such as `USERNAME` and `TEMP`. Do not build a default from them.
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
>   nothing to lose, and review the lockfile before you ship. If the sources of an entry lead to a file
>   outside your workspace, such as `/etc/app/log-level`, bake fails: set an earlier source for the bake.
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
- An import that reads a file, calls a server or starts a program through a function on D5's list fails the
  build with its file and line, even when it catches its own error.
- The descriptors no longer depend on the variables that happen to be set on the machine, except for the
  system variables on Windows (D4).
- Bake's own process never evaluates the manifest or its imports.

**Negative / costs**

- **The headline is weaker.** "Closes the build-time RCE class" goes away. It was not true.
- **`bake` needs a bundler** (D3) and Node 22.13.
- **An environment-dependent default is baked with its fallback,** without a word (D4).
- **Plain `bake` reads whatever a public client entry names,** before the lockfile is reviewed (D4).
- **A denied call that is not on D5's list, and whose error is caught, goes unreported.**
- **A public client entry whose sources lead to a file outside the workspace cannot be baked** until an
  earlier source is set (D4).
- **Some entries have no known origin in the lockfile,** those from a package's function among them (D3).
- **A closure that does harmless I/O at import cannot be baked:** a package that reads its own
  `package.json`, for example. The fix is to keep that package out of tessera files.
- **The wrapper of D5 is code to maintain** against each Node version, its list included. It
  goes when every supported version enforces the network and reports denials by itself.
- **One more process per bake.** With the three validators in the closure, bundling and evaluating took
  0.3 to 3.6 s on a Mac at a load of 70 to 130; an idle machine was not measured.
- **Pages that change on acceptance** (tracked in #50; only the registry is changed here):
  - [`overview`](../../site/content/docs/bake/overview.mdx):94-100: D11. :44-46: the lint finds the
    constructor call in the manifest's source (D3). :49-52: a contributor can be `unknown` (D3).
  - `overview` :6-12 and the CLI section of [`api`](../../site/content/docs/reference/api.mdx):425-441: a
    line that installs `tessellum-cli` (D3).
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
  - By D3 also the plans for a bin in the library: `package.json`:36 and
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
- **Not a promise about the bundler's version or options.** D3 chooses esbuild and says what bake must refuse.
