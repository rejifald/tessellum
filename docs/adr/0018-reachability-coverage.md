# ADR 0018 — The coverage report: client entries that nothing in the built client uses

- **Status:** Accepted (2026-12-27; design phase — no code yet)
- **Date:** 2026-12-26
- **Deciders:** project author
- **Constitution touchpoints:** P13 (bake is the only channel that inlines client config, and the
  injected document is a sanctioned second one), P17 (a report that can be wrong says so where it is
  printed)
- **Related docs:** [`bake/overview`](../../site/content/docs/bake/overview.mdx) (:207),
  [`reference/non-goals`](../../site/content/docs/reference/non-goals.mdx) (:194-208),
  [`principles.md`](../../principles.md) (:493-499, :575); decides the question of issue #52
- **Builds on:**
  - [ADR 0003](./0003-client-read-api-and-bake-staleness.md) (Accepted) — client code reads through
    baked handles. That closed most of what this report was for (D1).
  - [ADR 0016](./0016-manifest-constrained-context.md) (Accepted) — who executes the manifest, and
    where an analysis may run.
  - [ADR 0017](./0017-leak-scan.md) (Accepted) — `bake --check` reads the built client. That is this
    ADR's input. D10 says what changes if either is changed later.

> Engineering decision record, kept apart from the published design site (which presents the
> library "as if it existed"). Records *why* and what it costs, not the final reference prose.

---

## Context

The bake page lists a coverage report that "diffs manifest vs client-reachable tesserae"
([`overview`](../../site/content/docs/bake/overview.mdx):207). Nothing says what computes the second
set (#52). The mentions also disagree. The bake page flags one direction, and `non-goals` :206 flags
both. `non-goals` :201 calls the report advisory, and `principles.md` :493-497 puts it in "the mandatory
stack". Line numbers here are at `6c5b5b6`.

The manifest names targets and no client files (`overview` :18-30), and bake may run before the bundler
(`overview` :8). So bake has no list of client entry files to start from.

### What was probed

On 2026-12-26, with Node 24.18.1, esbuild 0.28.2, Vite 8.4.6, webpack 5.114.4 and TypeScript 6.0.3. The
baked module was written by hand after [`browser`](../../site/content/docs/guides/browser.mdx):94-120:
one object with all values, one plain object per handle with its key and identity, and `config.unwrap()`,
which looks up by key. One app used 22 client entries in 22 ways, among them a lazy route, a worker, and a
package that reads with its own descriptors.

---

## Decision drivers

- **P17.** A row in the defence stack that defends nothing is an overclaim.
- **No hard gate may rest on an analysis that the spec calls unsound** (`non-goals` :196).
- **A note that is often wrong is ignored,** and then the right ones are too.
- **Bake is bundler-agnostic** (`overview` :8), so it cannot count on knowing how a project resolves its
  imports.

---

## Decision

### D1 — What is left to detect after ADR 0003 (#52)

**A tessera that client code reads and the target lacks.** This is the case the bake page names. Client
code imports handles from the generated module, so there is no handle to import:

| Client code does this | What catches it already |
| --- | --- |
| imports the missing handle by name | TypeScript (TS2305). esbuild and Vite fail the build; webpack fails it in an ES module package and warns otherwise |
| reads it as `baked.missing`, or destructures it from `await import()` | TypeScript (TS2339). For the first, bundlers warn, and webpack fails in an ES module package. For the second they say nothing |
| passes `config` to a library whose `Scope` needs the key | TypeScript (TS2345) |
| imports the real descriptor from a `*.tesserae.ts` file | the client-graph lint (`browser` :137), once it knows the client entries (D9) |
| the dynamic import or the library call, from plain JavaScript or through `any` | nothing at build time. The read throws at run time, for a library `NotInScopeError` |

The last row is what a report could add. To find it, bake would have to know which descriptors a
package's code reads, and D3 shows that a walk of the source does not. The absence can also be right: in
the runtime-injected mode of [ADR 0008](./0008-env-varying-public-values.md), client code reads tesserae
that are not in the client target on purpose (`browser` :244).

**A target entry that no client code uses.** Nothing else reports this, and it has an effect. The value
ships anyway: `config` looks up by key, so the bundler keeps the whole object. In the probe all 22 values
were in the output of all three bundlers, used or not. The usual cause is a spread such as
`...widgetTesserae`. The lockfile shows that an entry was added (`overview` :46-54), never that nobody
reads it.

**Neither case ships a secret.** A tessera outside the target has no value in the client module, and every
entry inside it is public and attested before this report runs.

### D2 — Keep, narrow or drop (#52)

#### Decided: does the report exist

**A,** by the author on 2026-12-27. The other options are the alternatives considered.

| Option | What it gives | What it costs |
| --- | --- | --- |
| **A (chosen): narrow it** to "client entries not found in the built client" | The one case that D1 leaves. No new manifest field, no parser, no module resolution: a text search in files that ADR 0017 already reads | It can be wrong (D6). It needs a built client. The spec loses a line of its defence stack, which that line did not deserve |
| B: define the full report: a walk of the import graph from client entries, in both directions | A finding with a source file and a line. The same list of entries could feed the two lints (D9) | A `clientEntries` field, a parser and a resolver. It was wrong more often in the probe (D3), and one direction repeats the compiler |
| C: drop it from v0.1 | Nothing to build or explain. The manifest and the lockfile's diff stay the only artifacts | Unused public values ship unnoticed. This can be added later without breaking anyone |

A and C differ little, and C is a sound choice. A was chosen because the reading is already paid for and
every entry it named in the probe app was one that the client did not use. Without ADR 0017's scan of the
built client, C would be the answer. C drops the note, not the rules of D4: ADR 0017 D2 fails the check by
them, so they would stay and move into that ADR.

**The name goes.** "Coverage" promises completeness. The output and the pages say "unused client entries".

#### For the author: whether client-bake is in v1

That is the release-scope fork in [`ROADMAP`](../../ROADMAP.md):139-150, and this ADR does not answer it.
Without client-bake there is no client target, so there is no report. Nothing has to be reserved: the
report adds no field to the manifest, the lockfile or `manifest.json`.

### D3 — The input is the built client; bake does not walk the source (#52)

| Input | Where it starts | What the probe showed |
| --- | --- | --- |
| Source files, walking imports | a list of client entries that bake does not have | Counted 6 of 11 unused entries as used, since an import is not a use. Reported 4 of 11 used ones as unused: two that a package reads with its own descriptors, one in a worker that was not listed as an entry, one read by key |
| The import graph of the bundler that ADR 0016 D3 needs | the same missing list | It runs without the project's plugins. An alias from the Vite config, a `.vue` file and a virtual module each stopped it with an error; `import.meta.glob` was skipped without one. Vite's own output held the entry in all four cases (a stand-in plugin served the `.vue` file and the virtual module) |
| **The built client (chosen)** | **`clientAssets`, the directories of ADR 0017 D2** | Found all 11 used entries, with each bundler. Missed 3 of 11 unused ones (D4) |

- **No walk happens, so no entry list is needed.** The project's bundler has already done the walk, with
  the project's own configuration, and has removed most dead code.
- **The files are the JavaScript and HTML files that ADR 0017 D3 scans,** compressed ones included. Source
  maps are left out: their `sourcesContent` holds the whole generated module, so every entry would look
  used.
- **Nothing is executed or parsed.** It is a text search, so it runs in bake's own process under the last
  paragraph of ADR 0016 D10. The manifest is executed only in that ADR's child process, for `--check` as a
  whole. This report adds no execution to it.

**Weighed: let the bundler drop unused values,** by storing each value on its handle. Then there would be
nothing to report. But a package calls `cfg.unwrap()` with its own descriptor
([`library-authors`](../../site/content/docs/guides/library-authors.mdx):73-88), which carries no baked
value. The lookup by key is what makes that work.

### D4 — What counts as used (#52)

**An entry is used when the searched files contain one of these:**

1. **its identity string,** as the client module's handle spells it. This is an import of the handle that
   survived the bundler;
2. **its key as a whole quoted string that is not a property name:** the key between two equal quotes
   (`"`, `'` or `` ` ``), with no colon after them. This is what a real descriptor in a dependency leaves
   behind.

The entries come from the committed client module, so both sides describe the same bake. An `unwrap()`
call is not looked for: after minifying, its argument is a short variable name that says nothing.

| In the client | Found by | Reported as unused |
| --- | --- | --- |
| Handle imported by name, under an alias, through a barrel, as `baked.x`, destructured, or passed to a package | identity | no |
| Handle used only in a lazy route or a worker | identity | no |
| Descriptor of a package, read with `cfg.unwrap()` | key | no |
| Read by a key written out in full, `unwrap({ key: "…" })` | key | no |
| Imported and never used, used in a function nobody calls, or behind `if (false)` | nothing | **yes** |
| Re-exported by a barrel, and nobody imports it from there | nothing | **yes** |
| Used only by server code or a test | nothing | **yes** |
| Used behind a flag that is off at run time | identity | no, a miss |
| In an exported list that nobody reads | identity | no, a miss |
| In a package's group next to a descriptor that is read | key | no, a miss |

The three bundlers agreed on every row.

- **Tesserae read inside a dependency** are covered by rule 2. With rule 1 alone, every entry of
  `...widgetTesserae` would be reported, because the package reads with its own descriptors and no handle
  is imported.
- **The all-tesserae module** still defeats the report
  ([`tessera`](../../site/content/docs/concepts/tessera.mdx):197). A bundler keeps a group as a whole, so
  if client code reaches such a module, every key is in the output and nothing is reported. The last row is
  the small version of that.
- **What it needs from the generated module:** a handle is a plain object that a bundler can drop, and an
  identity appears nowhere else in that module. ADR 0003's handle and ADR 0017 D2 already assume it.

### D5 — One direction (#52)

The report has one kind of finding: **the manifest attests a client value, and the built client shows no
use of it.** The fix is to take the entry out of `targets.client`, or to list a package's tesserae by name
instead of spreading its group.

The other direction, "used and not in the target", is not reported. D1 says who catches it.

### D6 — It is a note, and it says that it can be wrong (#52)

**It never changes the exit code.** `bake --check` exits as it would without the report. These rules keep
it from turning into a gate:

- There is no option that makes it fail, and no waiver list. A waiver is something only a gate needs.
- It is printed after the verdict, as `note`, and is not counted among the findings. It is not a CI
  annotation.
- It is not written to a file, so there is nothing to diff and nothing to require in review.
- Its last lines always say when it is wrong.
- It leaves the "mandatory stack" and the defence table. A page that calls it a layer invites someone to
  enforce it.

A team can still search the log for it. The library does not support that, and the wording may change in
any release.

**When it is wrong,** in words the bake page can carry:

> `bake --check` also prints a note about client entries that it did not find in your built client. The
> note is advice and never fails the check. It looks for each entry's identity and key in the built
> JavaScript and HTML. It does not know what your code does.
>
> - **It can name an entry that you need:** one that only server code reads, one used in a build that
>   `clientAssets` does not list, or one whose key is put together at run time.
> - **It can miss an entry that nobody needs.** An entry counts as used if its handle is anywhere in the
>   build, even in code that never runs. Importing the generated module as a whole and passing it on, or
>   importing a group, keeps every handle. So can a build without minification.
>
> An empty note does not prove that every entry is needed.

**What was measured behind those words.** "Seen" means that an idle handle next to a used one was found
too, so it was not reported:

| The client does this | esbuild | Vite | webpack |
| --- | --- | --- | --- |
| Named import | reported | reported | reported |
| The same, not minified, or in development mode | reported | reported | seen |
| `await import("./config.baked")`, one handle used | seen | reported | reported |
| `require("./config.baked")` | seen | seen | reported |
| `import * as baked`, then `baked[name]`, a spread, or passed on; or `export *` from the entry | seen | seen | seen |
| The dev staleness check, imported behind `import.meta.env?.DEV`, which esbuild keeps | seen | reported | reported |

The false alarm: a *used* key built with `prefix + "_ONE"` was reported with esbuild. Vite and webpack
computed the string, and it was found.

### D7 — The output, and which commands print it (#52)

```
note: 2 client entries were not found in the built client
    WIDGET_LOCALE     @acme/widget@2.3.1, widgetTesserae
    RELEASE_CHANNEL   src/config.tesserae.ts, clientTesserae
  Every visitor downloads these values. The note is wrong if only server code reads them,
  if another build uses them, or if the key is put together at run time.
```

- **Per entry:** its key, and who contributed it. The contributor is the lockfile's provenance
  (`overview` :49-51), so ADR 0015 has nothing new to hold for this note. An entry whose origin bake cannot
  tell (ADR 0016 D3) prints `unknown` there. No value is printed. Entries are sorted by contributor, then
  key, with the `unknown` ones last.
- **It is not an artifact.** The "What bake emits" table (`overview` :104-114) stays without it. The spec
  describes it in the section on `bake --check`.
- **There is no machine-readable form.** Adding one later breaks nobody.

| Command | Behaviour |
| --- | --- |
| `bake --check`, client scanned | prints the note, or `unused client entries: none found` |
| `bake --check`, client not scanned, or the committed client module is stale | prints `unused client entries: not checked`. A missing line could be read as a clean one |
| `bake --check` with an empty client target | prints nothing |
| `bake` | does not run it. A plain bake has no built client (ADR 0017 D1) |
| `bake --watch` | does not run it, for the same reason |

### D8 — The "client-reachable wiring closure" is a different set (#52)

Two hard failures use the words "client-reachable": the secret-name gate (`overview` :76,
[`errors`](../../site/content/docs/reference/errors.mdx):311) and the secret-provider check
([`secrets`](../../site/content/docs/concepts/secrets.mdx):332, :496).

**That closure is not this ADR's set, and nothing here feeds it.** It starts at the entries of
`targets.client` and follows what their descriptors and wiring name as data: source names, provider ids,
inherited bases. It is complete for what is declared, and it never looks at client code. An entry that
this report calls unused is still in it, and both gates still apply to it.

The pages call it **the client target's wiring closure** from now on. How it is written down and digested
is #49.

### D9 — The two lints do not share this input (#52)

The client-graph lint speaks of a "client entry" (ADR 0003 :65-66) and the AST lint of "client-designated
code" (`overview` :206). Both read *source* files, before the bundler. This report reads *output*, which
no longer says which source file a line came from. So they share nothing.

**What that leaves open.** Neither lint says how it learns which files are client code, and this ADR does
not settle it. It needs an issue of its own. D1 relies on the client-graph lint for one row, and that row
holds only once the lint has its list. A list of client entries would also be the strongest argument for
option B of D2, so if the author wants one in the manifest for the lints, B is worth pricing again.

**A second limit of that lint.** It matches the file name `*.tesserae.ts`. A package publishes its
descriptors under other names, and in the probe the package's descriptors and its schema code were in the
client output of all three bundlers. Rule 2 of D4 rests on that being so. If it changes, D4 has to be
read again.

### D10 — If ADR 0016 or 0017 is changed later

| There | Here |
| --- | --- |
| 0016 D1, B: bake defends against a hostile package | The client is built in a job of its own, as ADR 0017 D1 says. The note reads the same output |
| 0016 D2, another mechanism or none | No change. The entries come from the generated module, and nothing here is executed |
| 0016 D3, C: no bundler | No change to A. Option B of D2 would then have to bring its own resolver |
| 0016 D3, A or D: where the bundler comes from | No change |
| 0017 D1, A or D: `--check` scans | As written. Under D, `tessellum scan` does not print the note: the same entries would be listed twice |
| 0017 D1, B: only a separate `tessellum scan` | The note moves to that command |
| 0017 D1, C: the scan needs a flag | The note appears only with that flag; without it, `not checked` |
| 0017 D2 changed, or no scan of the built client | No input is left. Option C of D2: drop the report |

**ADR 0017 D2 uses the two rules of D4 as well.** It fails the check when the built client shows neither
an identity nor a key. Identities alone would not do: a client that only passes `config` to packages has
none. The probe found zero with all three bundlers, while the values were there.

---

## Consequences

**Positive**

- Every statement about the report has a mechanism, and the pages agree on direction and weight.
- A public value that nobody reads becomes visible, with the package that brought it in, unless its origin
  is `unknown`.
- The two secret gates no longer share a word with an analysis that can be wrong.
- No new manifest field, dependency or file format.

**Negative / costs**

- **The defence stack gets one layer shorter,** and the row "secret in client bundle via import" loses a
  control. Neither did what it said.
- **A tessera that is read and not baked, from untyped code, is found only at run time.** That was
  promised before and never specified.
- **A standing note.** A value in the client target that only server code reads is reported on every run,
  with no way to silence it.
- **Results differ a little between bundlers** (D6).
- **Pages that change on acceptance** (tracked in #52; only the registry is changed here):
  - [`overview`](../../site/content/docs/bake/overview.mdx):207: the row goes. :173-187: D6's text and
    D7's sample. :76: D8's term. The table at :106-114 stays as it is.
  - [`non-goals`](../../site/content/docs/reference/non-goals.mdx):201-208 and :221: one direction, in the
    built client, as a note. :196: "Bake does not scan your bundle to discover which tesserae the client
    uses" becomes "Bake never derives the client target from a scan of your bundle".
  - [`principles.md`](../../principles.md):497-498 and :575: the report leaves both. :616-617 stays true.
  - `site/content/docs/principles.mdx`: regenerated, never edited.
  - [`leak-scan`](../../site/content/docs/bake/leak-scan.mdx):6,
    [`secrets`](../../site/content/docs/concepts/secrets.mdx):492 and
    [`browser`](../../site/content/docs/guides/browser.mdx):201: it leaves the list of layers.
  - [`secrets`](../../site/content/docs/concepts/secrets.mdx):332 and :496,
    [`errors`](../../site/content/docs/reference/errors.mdx):311: D8's term.
  - [`tessera`](../../site/content/docs/concepts/tessera.mdx):197: "bake's note on unused client entries
    has nothing to say, because every key is in the bundle".
  - [`library-authors`](../../site/content/docs/guides/library-authors.mdx):249: reading `process.env` at
    import does not break this report. The words go.
  - [`decisions`](../../site/content/docs/reference/decisions.mdx):40: row 52.
  - `docs/proof-gate.md`, once #85 merges: consumer 3 no longer waits for #52.
  - **Under option C,** the same places change, and `overview`, `non-goals` and `tessera` lose the mention
    instead of getting the new text.

**Security posture**

- Unchanged. The report never stopped a leak. What keeps secrets out of the client is the exposure check,
  the attestation, the secret-name gate and the leak scan, and none of them uses it.

---

## Scope — what this ADR is *not*

- **Not reachability-analysis codegen.** The manifest decides what is baked (`non-goals` :196-201), and
  nothing here changes it.
- **Not a leak control** (ADR 0017) and **not the manifest's execution** (ADR 0016).
- **Not the wiring digest** (#49) or the lockfile's schema (#47).
- **Not the lints' list of client files** (D9).
- **Not a check of server targets.** Bake inlines no value for them (ADR 0010).
