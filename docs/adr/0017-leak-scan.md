# ADR 0017 — The leak scan: input, rule and fixtures

- **Status:** Accepted (2026-12-27; design phase — no code yet)
- **Date:** 2026-12-26
- **Deciders:** project author
- **Constitution touchpoints:** P4 (validators are never introspected, so the scan cannot ask a schema
  what a secret looks like), P14 (bake holds no secret value, so the scan compares against what is
  allowed), P17 (the scan says what it cannot see)
- **Related docs:** [`bake/leak-scan`](../../site/content/docs/bake/leak-scan.mdx),
  [`bake/overview`](../../site/content/docs/bake/overview.mdx),
  [`principles.md`](../../principles.md) :591-602; decides the question of issue #51
- **Builds on:**
  - [ADR 0013](./0013-identity-hash-and-wire-format.md) (Proposed) — a baked handle carries an identity
    string that ends in 32 hex characters. D7 compares the exact string, so another rendering changes
    nothing here.
  - [ADR 0016](./0016-manifest-constrained-context.md) (Accepted) — who runs the manifest, and what the
    check job holds. D1 says what changes here if that ADR is changed later.
  - **ADR 0015** (pending) — the lockfile. D14 says what it must reserve.

> Engineering decision record, kept apart from the published design site (which presents the
> library "as if it existed"). Records *why* and what it costs, not the final reference prose.

---

## Context

The leak scan fails CI builds. Its rule is one sentence: "Every string in the scanned assets is entropy-
and length-gated" ([`leak-scan`](../../site/content/docs/bake/leak-scan.mdx):63). The measure, the
numbers and the input are missing (#51). Line numbers here are at `6c5b5b6`.

The model is settled: an allowlist, against mistakes and not adversaries (`leak-scan` :150). Three
findings shape the rest.

1. **A plain `bake` has nothing to scan.** It runs before or alongside the bundler (`overview` :8), and
   the scan reads what the bundler writes (`leak-scan` :55). The guide still prints "leak scan: 0
   findings" ([`browser`](../../site/content/docs/guides/browser.mdx):75).
2. **Shannon entropy cannot be the measure.** It ignores order, so a long identifier scores like a key.
   At 4.0 bits per character it misses every hex key and flags 2,176 strings in 16 published libraries
   (D5).
3. **Ordinary bundles are full of strings that look random.** A test app of 11 popular packages held
   about 250 of them under the rule chosen here, before the exemptions of D8.

---

## Decision drivers

- **Two people who implement this must flag the same strings.** Every step is a rule or a number.
- **A clean result must mean that something was scanned.**
- **A gate that fails on noise is switched off.** "Never hard-fails on noise" (`leak-scan` :94).
- **The scan never prints what it found.**

---

## Decision

### D1 — `bake --check` scans the built client; plain `bake` does not (#51)

- **`bake`** generates files. It prints `leak scan: not run (bake --check scans the built client)`, and
  never a count. The client module it writes holds only allowed strings (D7), so scanning that would
  prove nothing.
- **`bake --check`** compares the generated files, then scans the client that the bundler built. It
  reports both, so drift does not hide a finding. In CI it runs after the client build.
- **`bake --watch`** stays unscanned, as today.
- **The scanned files must be the files that ship.** `define` folds the value that is set during that
  build. The probe built one client twice with Vite, esbuild and webpack: with the variable unset the
  scan was clean, with it set the key was found. So deploy the scanned build itself, for example as an
  artifact, or scan again in the job that builds again. Bake cannot see which files are deployed, so a
  build that ships unscanned is not covered.
- **If `--check` stops early,** as ADR 0016 D6 does when the client target differs from the lockfile, it
  prints `leak scan: not run` and fails for the first reason.

#### Decided: the command

**D,** by the author on 2026-12-27. The other options are the alternatives considered.

| Option | Gives | Costs |
| --- | --- | --- |
| A: `bake --check` scans | One gate. It is the command that [`decisions`](../../site/content/docs/reference/decisions.mdx):334 names | `--check` needs a built client, so it can no longer run before the build. A release that builds again is covered only if the job that builds runs `--check` too, and with it the manifest. That is a new cost only where bake runs in another job |
| B: a separate `tessellum scan <dir>`, and `--check` does not scan | It can run in the release job, on the exact files that ship. It does not execute the manifest and needs no value. The drift check stays fast and early | Forgetting it is silent, on pull requests too. `decisions` :334 has to name the new command |
| C: `bake --check`, and the scan only with a flag | No new requirement on existing jobs | The default is a check without a scan, which reads as a clean one |
| **D (chosen): A, and `tessellum scan <dir>` as well** | The gate of A, and B's scan for every job that builds again. It is one scan with two entry points | A second command to document. `--check` still needs a built client. A release that builds again and leaves out `scan` is silent |

**Why D.** A release that builds again must scan what it built. How that build gets its client module
decides what `scan` is worth:

- **Bake runs in a job of its own and passes the module on,** or the release uses the committed module.
  ADR 0016 D1 advises the first where the release job holds credentials. Here A would bring the
  manifest, with every package it imports, back into that job. `scan` does not. This is the case for D.
- **Bake, build and scan share one job.** That is the documented default, `tessellum bake` once per
  environment in the promote step ([ADR 0008](./0008-env-varying-public-values.md) D1). The manifest has
  run in that job already, so `--check` after the build costs no more trust, and **A is enough**.
- **The scanned artifact is always the one deployed.** A is enough here too.

So D still follows, but only from the first case: in the setup that ADR 0016 advises, A leaves the build
that ships unscanned, or runs the manifest next to the credentials. For the other two cases alone, A would
have been enough.

**What `tessellum scan` needs.** Nothing from the manifest:

- the allowed strings and the identities: the text of the generated client module that the build imported
  (D7);
- the key names (`leak-scan` :76) and the waivers (D11): the committed lockfile;
- the directory: its argument, in place of `clientAssets`;
- `node_modules`, for the exemption of D8.

It trusts those files. Only `--check` finds out that the module or the lockfile is out of date, so it
does not replace `--check`. D2 to D12 apply to both commands.

A bundler plugin is not an option: bake is not one (`overview` :8).

**What the check job needs.** `overview` :100 says "only the checkout and the committed lockfile". ADR
0016 D9 adds the installed dependencies and the public values. This ADR adds **the built client**, from
an earlier step or as an artifact of another job. None of these is a credential.

**Where it runs.** The scan parses files and executes nothing, so it runs in bake's own process (ADR 0016
D10).

**If ADR 0016 is changed later,** the rule stays the same. With its D1, option B (bake
defends against a hostile package), the client build moves to a job of its own, because it runs plugins,
and the check job receives its output. If its D9 changes, so does the list of what the job needs.

### D2 — The manifest names the built assets, and an empty scan fails (#51)

```ts
export default {
  targets: { client: [apiBaseUrl], server: allServerTesserae },
  clientAssets: ["dist"], // what your bundler writes for the browser; relative to this file
};
```

`--check` fails, and says why, when the client target is not empty and:

- `clientAssets` is missing, or a directory in it is missing or holds no text file to scan;
- a directory resolves to a real path outside the workspace;
- **no JavaScript or HTML file in it contains an identity from the baked client module, or the key of one
  of its entries as a whole quoted string** (the two rules of ADR 0018 D4). That is the evidence that
  this is the client that was baked. The identity of a handle that the client uses survived Vite, esbuild
  and webpack in the probe; an unused handle was dropped. A client that only passes `config` to packages
  imports no handle, so it has no identity: there the key in the package's own descriptor counts. A key
  is weaker evidence, because that descriptor is in the build even if the baked module is not.

**This can fail on a good build,** and no waiver covers it. It takes a client in which no entry is
visible:

| Cause | What to do |
| --- | --- |
| Every key is put together at run time | write one out in full, or import one handle |
| Only server code reads the entries | take them out of `targets.client` |
| Another build uses them | for `--check`, add its directory to `clientAssets`. `tessellum scan` does not read that field: give it a directory that holds both builds. A client that shows no entry cannot be scanned alone |

**Limit.** The scan cannot tell that `dist` is older than the source. A handle from an older bake is an
unknown hash, so it is normally a finding; other stale code is scanned as it is. With an empty client
target nothing is scanned, and bake says so.

### D3 — Which files, and what an unreadable one does (#51)

| File | What happens |
| --- | --- |
| Any file that decodes as UTF-8 | scanned, whatever its extension |
| `.map` | parsed as JSON, then scanned field by field (D4) |
| `.gz`, `.br` | decompressed and scanned as the file inside. The twin is never assumed equal to its original |
| `.js`, `.mjs`, `.cjs`, `.css`, `.html`, `.json`, `.svg`, `.map` that is not UTF-8, or a `.map` that is not a JSON source map | **the check fails**, naming the file |
| `.gz` or `.br` that does not decompress | **the check fails**. Node throws on a truncated gzip and on a file that is not Brotli |
| Everything else: images, fonts, wasm, `.zst` | not scanned. The report gives the count and the extensions |

`.zst` is left out because Node 22.13 cannot read it, and the answer must not depend on the machine.

### D4 — What a candidate is (#51)

**A candidate is a maximal run of `[A-Za-z0-9+/_-]` in the decoded text.** It is the same for every text
format, and nothing is parsed as JavaScript, HTML or CSS. So "string" includes comments, identifiers,
attributes, regular expressions and object keys. A parser would need a grammar per format, and would skip
the comment that holds the old key.

1. **Decode** the escapes of D6. One that stands for anything but printable ASCII, such as `\n` or
   `\u00e9`, becomes a space, which ends the run. A backslash before any other character gives that
   character, so `\"` is a quote.
2. **Remove** integrity hashes, and put the content of a data URI in its place (D8). Steps 1 and 2 apply
   to that content too, so an image inside an SVG is skipped like any other.
3. **Take every run** of at least 20 characters.
4. **Split the run at `/` and `+`, and judge each part** by D5. One part passes: that part is the
   candidate. Two or more: the whole run is.
5. **No part passes:** judge the whole run, but only if it fills a quoted string or a word. That means:
   the character before it, and the character after it and after up to two `=`, are each a quote (`"` or
   `'`), a backtick or white space. The two need not match. The start or end of a text does not count.
   Base64 uses `/` and `+`. Parts alone catch 54% of base64 keys of 16 bytes and 88% of 32 bytes (20,000
   samples each); with this step it is 93% and 99.8%. Without the condition, minified arithmetic such as
   `maxReplayDuration+3e4` was flagged.
6. **Trim** `+`, `/`, `_` and `-` from both ends.

**Source maps:**

| Field | Treatment |
| --- | --- |
| `sourcesContent` | each entry is scanned as a text of its own. In the probe a key in a comment and one in `if (false)` were only here |
| `names` | scanned, one name per line |
| `mappings` | skipped. It is base64 VLQ, made of positions and holding no text |
| `sources`, `file`, `sourceRoot` | skipped: paths |
| `sections` (an index map) | each section's `map` is scanned by this table. A section without one **fails the check**. From the ECMA-426 format and a file made by hand, not from a bundler's output |
| An inline map | opened by the data URI rule (D8), then treated as text |

### D5 — The rule: how often the character class changes (#51)

Take the candidate without its `-`, `_`, `+` and `/`. It **looks random** when all of these hold:

| Test | Number |
| --- | --- |
| Length, in letters and digits | **at least 20** |
| Contains | at least one digit and one letter |
| Class-change rate | **at least 0.25** |
| Not made only of `MLHVCSQTAZ` (either case), digits and `-` | SVG path data. A random base62 run of 20 is like that once in two million |

**Class-change rate:** the number of neighbouring pairs whose classes differ, divided by the length minus
one. The classes are digit, upper case and lower case. A step from upper to lower case does not count,
because that is how a word starts. `confirmPayment` changes once in 13 steps; a random key changes at
about every second one.

One threshold serves hex, base62 and base64, so no class is treated separately.

#### The measurement

Run on 2026-12-26 with Node v24.18.1. "Libraries" is 44 browser files (31 MB) of react-dom 19.3.1, vue
3.5.48, lodash 4.18.1, d3 7.9.2, three 0.188.0, firebase 13.5.1, posthog-js 1.467.13, mermaid 13.0.0,
swagger-ui-dist 5.36.0, pdfjs-dist 6.5.438, maplibre-gl 6.23.1, katex 0.19.2, bootstrap 5.3.9, crypto-js
4.2.0, ethers 6.18.0 and @auth0/auth0-spa-js 2.32.0. The other three are built apps published on npm:
@directus/app 19.3.0, n8n-editor-ui 3.7.3 and flowise-ui 3.1.4. The script is in the appendix.

**Distinct false positives.** The apps are counted after the build names of D8 are removed. "Own" is
Directus after D8's installed-package rule, with its 117 dependencies that are not build or test tools
installed at the versions it pins. n8n publishes no dependency list and Flowise only ranges, so they have
no such column.

| Setting | Libraries | Directus | **own** | n8n | Flowise |
| --- | --- | --- | --- | --- | --- |
| Shannon 3.0, length 20 | 15,848 | 5,080 | 1,317 | 24,708 | 3,040 |
| Shannon 4.0, length 20 | 2,176 | 198 | 26 | 3,756 | 116 |
| Shannon 4.5, length 20 | 48 | 15 | 3 | 39 | 3 |
| Rate 0.20, length 20 | 570 | 75 | 6 | 313 | 107 |
| **Rate 0.25, length 20** | **453** | **50** | **3** | **287** | **103** |
| Rate 0.30, length 20 | 381 | 20 | 1 | 244 | 98 |
| Rate 0.35, length 20 | 338 | 15 | 1 | 219 | 92 |
| Rate 0.25, length 16 | 1,034 | 115 | 4 | 393 | 156 |
| Rate 0.25, length 24 | 394 | 33 | 2 | 251 | 85 |
| Rate 0.25, length 32 | 293 | 14 | 0 | 210 | 63 |

**Caught, in percent** of 5,000 random samples per shape:

| Setting | hex 32 | UUID | base62 20 | base62 32 | base64, 16 B | base64, 32 B | prefix + base62 24 | prefix + hex 32 | JWT |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Shannon 3.0 | 100 | 100 | 100 | 100 | 97 | 100 | 100 | 100 | 100 |
| Shannon 4.0 | 0 | 0 | 66 | 100 | 78 | 100 | 100 | 0 | 100 |
| Shannon 4.5 | 0 | 0 | 0 | 67 | 0 | 99 | 59 | 0 | 98 |
| Rate 0.20 | 100 | 100 | 97 | 100 | 94 | 100 | 97 | 100 | 100 |
| **Rate 0.25** | **99** | **99** | **96** | **99** | **93** | **100** | **92** | **99** | **100** |
| Rate 0.30 | 96 | 95 | 92 | 95 | 88 | 98 | 71 | 95 | 100 |
| Rate 0.35 | 92 | 91 | 83 | 89 | 79 | 92 | 55 | 83 | 100 |
| Rate 0.25, length 16 | 99 | 99 | 95 | 99 | 96 | 100 | 93 | 99 | 100 |
| Rate 0.25, length 24 | 99 | 99 | 0 | 99 | 0 | 100 | 92 | 99 | 100 |
| Rate 0.25, length 32 | 99 | 99 | 0 | 99 | 0 | 100 | 93 | 99 | 100 |

- **Why 0.25.** At 0.30 a prefixed key drops from 92% to 71%. At 0.20 it gains 5 points, and Directus's
  own findings double.
- **Why 20.** At 16 the libraries give more than twice the noise. At 24 a base62 key of 20 is never
  caught.
- **What the noise is:** names with digits (`COMPRESSED_SRGB8_ALPHA8_ASTC_4x4_KHR`), encoded tables,
  curve constants, d3's colour lists, UUIDs. Six of the 16 libraries have none.

**Weighed: judge the pieces between `_` and `-` as well.** Long words before a key dilute its rate (D13).
Judging each piece would cut the misses for prefixed and dashed keys to 2 to 3%, for 10 more findings in
the 16 libraries and none in the three apps. It came up after the tables were made and is not in the
rule; the author can still add it.

#### Decided: how many false positives may fail a build

**A,** by the author on 2026-12-27. The other options are the alternatives considered.

| Option | What it costs in the sample | What it misses |
| --- | --- | --- |
| **A (chosen): fail on what no installed package contains** (D8), and print how many strings that exempted (D12) | Directus: 3 findings to waive in 23 MB. The test app: 0, of about 250 candidates. **No figure for n8n and Flowise** | A secret that an installed package contains too. The count shows that something was exempted, not what |
| B: fail on every candidate | Directus: 50. The test app: about 250, all from dependencies | Nothing more than D13 lists |
| C: as A, but UUIDs are counted and do not fail | Helps an app that uses UUIDs as ids: they are 190 of n8n's 287 and 50 of Flowise's 103 | Services that issue UUIDs as keys |
| D: report, never fail | Nothing | The gate. `decisions` :334 asks for a failing build |

**A's figure rests on little:** one published app and one made for the test. Directus's three are two
generated ids in its source and `accessTokenExpiry-1e4`. None of the apps uses Next.js Server Actions,
whose ids no waiver can match by default (next table). The private-package hole of D8 is A's alone. A is
still the choice: under B the test app alone needs about 250 waivers for other people's code, and
the gate gets switched off. A costs reading `node_modules`, and only when a candidate is left: 16 s for
210 MB here, on a loaded Mac. If the first adopters' own code is full of UUIDs, move to C; that breaks
nobody.

#### Decided: Next.js Server Actions

**B,** by the author on 2026-12-27. The other options are the alternatives considered.

A client that calls a Server Action holds its id, 42 hex characters. Next.js hashes the id from a key, the
action's file and its name. It makes that key at random, unless one is set in the environment or one less
than 14 days old is in the build cache. **So in a clean checkout every build has new ids, and no waiver
can match:** it has to be committed before the build that creates the string. Under options A to C above,
the check stays red. This was read in Next.js's source and docs on 2026-12-26; no real build was looked
at.

| Option | Gives | Costs |
| --- | --- | --- |
| A: accept it in v1 | Nothing to build or explain beyond "not supported yet" | Such an app cannot use the gate, and switches it off |
| **B (chosen): document a workaround in v1** | The ids stay the same, so one waiver per action works until its file, name or parameters change. Set `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` for every build that is scanned, or keep `.next/cache` between builds | The key is a secret: Next.js also encrypts with it what an action closes over. So the client is built in a job of its own, not in the credential-free check job. A kept cache gives new ids after 14 days at most. With webpack the id also depends on the absolute path of the file, so every scanned build needs the same checkout directory (Next.js 16.5.3's source, not seen in a build). A fork's PR does not get the key, so the scan fails there unless a cached key is restored. An app with many actions writes many waivers |
| C: exempt the first argument of `createServerReference("…")` when it is 42 hex characters, after a real build has been looked at | Such an app needs no waivers | A key of that shape in that place is never found, and the rule has to follow Next.js's output |

**Why B.** It needs no new rule and hides nothing. C can be added later without breaking anyone, because
it only removes findings; taking it back would turn green builds red.

### D6 — Encodings (#51)

| The whole secret as | Result |
| --- | --- |
| JavaScript escapes (`\x67`, `\u0067`, `\u{67}`, `\"`) | decoded (D4, step 1), then judged |
| Percent-encoding, HTML character references with a number | decoded (D4, step 1), then judged |
| Base64 | not decoded, and caught as it stands: 98% for a base62 key of 32 |
| Hex | not decoded. **Only 40%** for the same key, because hex of ASCII text is mostly digits |
| A UTF-8 file in a base64 data URI | opened (D8) |

Decoding base64 and hex would mean decoding every run in the bundle to look for text. Base64 does not
need it, and a secret in hex by mistake is rare.

### D7 — The allowlist compares whole candidates, exactly (#51)

- **Allowed:** every string in the text of the generated client module, the file that the client was
  built from. It is read, never executed. It holds the public values and the handles' identities, which
  look exactly like hex keys. In the probe this removed all four such strings from each bundler's output.
- **Both sides go through D4.** The module is decoded and cut into candidates like the bundle, so
  escaping and minifying do not matter. A value that a bundler joins to a path
  (`"https://x.test/<value>/pay"`) still gives the same part.
- **Equality, never substring.** A registered value cannot shield a longer string: `<value>9qW2eR7` and
  `<value>/<another key>` are different candidates, and both were flagged in the probe.
- **The cost:** a public value joined directly to other letters or digits is flagged. That errs on the
  safe side.
- **Identities of other tesserae are not allowed.** A `manifest.json` copied into `dist` is therefore
  normally a finding, and `principles.md` :582 says that it is never served.

### D8 — Known-benign strings (#51)

| String | Treatment |
| --- | --- |
| Integrity hash | removed when it has the exact shape: `sha256-`, `sha384-` or `sha512-` and base64 of that length |
| Base64 data URI | opened and scanned if the content is UTF-8. Otherwise skipped, as the image file would be |
| Name made by the build: a chunk's path, a CSS class or `@keyframes` name defined in an emitted stylesheet, a source map's debug id | exempt, by exact value |
| The MD5 of an emitted file, in hex | exempt: bake computes it. A Workbox precache list holds it for files without a hash in their name; a real build with workbox-build 7.4.1 had two, and both matched |
| String that an installed package contains | exempt under option A of D5 |

- **Build names matter:** they are 2,239 of n8n's 2,526 candidates, mostly debug ids and CSS module
  classes. Vite's and esbuild's 8-character chunk hashes are below the length anyway.
- **Other hashes that a build writes are findings.** A waiver holds only as long as the string stays the
  same: a hash of a file's content needs a new one when the file changes, and a hash that every build
  makes anew can never be waived. The ids of Next.js Server Actions are the known case (D5).
- **"Installed package"** means a file whose real path is inside a `node_modules` folder, in a package
  whose name no `package.json` of the workspace has. So the project's own packages never count, linked or
  copied. pnpm copies one that is `injected`; the probe did that, and the key in it was found.
- **What stays open:** a package from a private registry, a git URL or a tarball is an installed package,
  and a key hard-coded in it is exempt.
- **Dot-folders in `node_modules` do not count,** except `.pnpm`. They are caches of the project's own
  code: webpack's `node_modules/.cache` held the planted key in the probe, and reading it would have
  hidden the leak.
- **Yarn's Plug'n'Play has no `node_modules`.** There the exemption does not apply, and bake says so.

### D9 — No warning per tessera; one fixed line instead (#51)

`leak-scan` :96-103 warns when a secret's "declared schema admits" short values. Bake cannot know that:
P4 forbids looking into a validator ([`principles.md`](../../principles.md):56-60), and bake never has
the value. **The warning is dropped.** Every report ends with one line instead:

```
not covered, for example: secrets under 20 characters, without a digit, or split into pieces
```

**Weighed: run D5 on the real value at a `dev: true` bind.** The value exists there, so the answer would
be exact. It is new runtime behaviour for a warning, and can be added later.

### D10 — A fixed marker replaces the nonce (#51)

A nonce "fresh per build" (`leak-scan` :90) makes `--check` report drift each time, because it re-derives
the module and compares (`overview` :175). Freshness buys nothing: the scan needs a string that only the
server module contains.

- **The marker is `(tessellum server module)`,** a constant, in the error text of the server module's
  presence check. ADR 0014 (drafted in #84) owns that message; this ADR needs only the literal in it.
- **Why there:** the code that throws uses it, so a minifier cannot drop it. In the probe it survived
  Vite, esbuild and webpack. A plain comment and an unused constant were dropped by all three.
- **A hit fails the check and cannot be waived,** in a chunk or in `sourcesContent`.

### D11 — Waivers (#51)

```ts
leakScanWaivers: [
  { fingerprint: "81ce3ad677749ed4", owner: "@web-team", reason: "Sample token in our docs", expires: "2027-03-31" },
],
```

- **Stored in the manifest and recorded in the lockfile,** like `allowClientSecretNames` (`overview`
  :78-92), so that a new one shows in the reviewed diff. Not in `manifest.json`.
- **Fingerprint:** the first 16 hex characters of the SHA-256 of `tessellum-leak-v1|` followed by the
  candidate. The report prints it, so nobody types the string.
- **Matched by fingerprint only.** The asset's name is not part of it, so a waiver survives the rename of
  `checkout-Bx31q.js`. The same string in a second file is waived too, and a string that changes needs a
  new waiver.
- **All four fields are required.** `expires` is a date, valid to its end in UTC. After it the finding
  fails again. A waiver that matches nothing is a warning.
- **Does publishing it help to guess the secret?** It lets someone confirm a guess of the whole string. A
  random string of 20 characters cannot be searched that way. A waived string is also served in the asset
  itself.

### D12 — The report prints no text from the asset (#51)

`leak-scan` :115 shows scrubbed context. Scrubbing needs to recognise the second secret on the same line,
and the scan does not see one below the threshold. So there is no context, and no option to add it:

```
✗ leak scan: 1 finding in target "client" (423 files scanned; not text: 12 .woff2, 3 .png)

  [high-entropy]  dist/assets/checkout-Bx31q.js:1:48211
    from src/checkout.ts:7:58
    33 characters, fingerprint 81ce3ad677749ed4
    near the key name STRIPE_SECRET_KEY

exempt: 47 strings that an installed package also contains
not covered, for example: secrets under 20 characters, without a digit, or split into pieces
```

- **Position:** line and column in the emitted file, not in the decoded text. `from` comes from the
  source map, when there is one. Node's own `module.SourceMap` gave the right source line for all three
  bundlers.
- **The `exempt` line** is always printed, also when nothing was found.
- **The key name** is a declared or effective name from the lockfile, printed if it stands within 200
  characters before the candidate. No other text is.
- **The format of the `[high-entropy]` line does not change.**

The key-name layer (`leak-scan` :74-86) stays as it is.

### D13 — The two fixtures, and what the scan misses (#51)

| Fixture | String | Letters and digits | Class-change rate | Shannon | Result |
| --- | --- | --- | --- | --- | --- |
| **Planted** | `tsm_fake_x7Rk2vQ9mT4bWz8LcY3nHd6P` | 31 | **0.633** | 4.83 | **fails** |
| **Near miss** | `confirmPayment3dSecure2ChallengeV1` | 34 | **0.242** | 4.31 | **passes** |

The near miss is long enough and has digits, so only the rate lets it through. A Shannon threshold of 4.0
would flag it. Each string was built into a chunk of its own with Vite 8.4.6, esbuild 0.28.2 and webpack
5.114.4, and the rule gave these results on all three. `tsm_fake_` is no vendor's format.

**What was planted in a test app.** One made-up base62 key of 32 per place, the same three bundlers:

| Found | Missed |
| --- | --- |
| inlined by `define` when the variable is set in the scanned build (D1), in a header, `"a" + "b"`, an object key, imported JSON, a URL's path, a regular expression, a CSS variable and `url()`, an HTML `meta`, an SVG data URI, JavaScript and percent escapes, base64 (webpack built no HTML) | a key with a line break in the middle: all three |
| in a comment or in dead code: only through the source map | halves in constants, in a template or in two modules: **esbuild** does not join them; Vite and webpack do |
| `String.fromCharCode(…)` with Vite and esbuild, which compute it | the same with **webpack** |

**The scan also misses, under these numbers:**

- anything with fewer than 20 letters and digits, only digits, or no digit at all, and words with a
  number between them: most passwords and passphrases;
- keys in these layouts, in percent of 50,000 samples:

  | Layout | Missed |
  | --- | --- |
  | base62 24 after `acme_live_`, `acme_production_`, or 28 letters | 7, 28, 76 |
  | 4 letters, 12 digits, 12 digits and base62 24, joined by `-` | 57 |
  | three parts of base62 16, joined by dots | 100 |
  | base64 of 16 bytes: alone in quotes, after `key=`, in a URL | 7, 46, 46 |
  | base64 of 32 bytes: the same | 0, 13, 13 |
  | password of 32 with letters, digits and 8 kinds of symbol | 80 |
  | base32 32 | 25 |
  | base62 32, as hex | 60 |

- a secret that an installed package contains too, such as one hard-coded in a private package (D8);
- a secret that is also a chunk name, a CSS class or a debug id;
- CSS escapes, `.zst`, binary files and the paths in a source map.

It also flags some ordinary names: `decodeUtf8ToBase64UrlString2` has a rate of 0.296.

### D14 — What other formats must reserve (#51)

- **ADR 0015's lockfile:** `waivers`, a list of `{ fingerprint, owner, reason, expires }`. Nothing for
  the marker, which is a constant, and nothing for `clientAssets`. The effective key names that `scan`
  reads are promised there already (`leak-scan` :76).
- **`manifest.json`:** nothing.
- **The manifest** gains `clientAssets` and `leakScanWaivers`. They are plain data and cross from the
  child with the targets (ADR 0016 D6, step 1).

---

## Consequences

**Positive**

- Two implementations flag the same strings, and the proof gate has its two fixtures.
- "0 findings" cannot be printed without a client that was scanned.
- `bake --check` is deterministic again, apart from a waiver's date.
- A report can go into a public CI log.

**Negative / costs**

- **`--check` needs the built client** and one new manifest field, and there is a second command. A job
  that ran it before the build has to be reordered.
- **Some apps will need waivers.** An app with many ids of its own pays most (n8n in D5).
- **A Next.js app that calls Server Actions from the client fails the check in a clean checkout,** until its
  key or its build cache is kept (D5).
- **The numbers rest on 16 libraries and three apps.** Changing them later can turn a green build red, so
  it is a breaking change of the CLI.
- **Findings are harder to read** without context. The source position makes up for part of it.
- **Pages that change on acceptance** (tracked in #51; only registry row 51 is changed here):
  - **Sample manifests that need `clientAssets`:** `leak-scan` :43-48, `overview` :24-29 and :82-91,
    `browser` :56-60 and :173-177, `api` :430-435,
    [`library-authors`](../../site/content/docs/guides/library-authors.mdx):217-222 and
    [`non-goals`](../../site/content/docs/reference/non-goals.mdx):159-164. `README.md` and
    `principles.md` show none.
  - [`leak-scan`](../../site/content/docs/bake/leak-scan.mdx):6, :16, :53-57, :63, :72, :88-90, :94-103,
    :107-123, :133: D1 to D12.
  - [`overview`](../../site/content/docs/bake/overview.mdx):100, :114, :187, :203, :208, :210: when it
    runs, what the job needs, the measure and the waivers.
  - [`principles.md`](../../principles.md):577-578, :581 and :591-602: no scrubbed context, no message
    about one unscannable secret.
  - `site/content/docs/principles.mdx`: regenerated, never edited.
  - [`browser`](../../site/content/docs/guides/browser.mdx):75, :202, :204 and
    [`api`](../../site/content/docs/reference/api.mdx):439-441: plain `bake` does not scan, and
    `tessellum scan` exists.
  - **The passages on re-baking per environment:** `browser` :214 and :257, and
    [`decisions`](../../site/content/docs/reference/decisions.mdx):99. Each such build is scanned before it
    ships: with `bake --check` in the same job, or with `tessellum scan` where the job did not bake. ADR
    0008 is accepted and is not edited.
  - [`secrets`](../../site/content/docs/concepts/secrets.mdx):458-459, :493-495 and
    [`index`](../../site/content/docs/index.mdx):98-99: "every emitted asset" becomes "every text asset",
    and "entropy" becomes "random-looking".
  - [`decisions`](../../site/content/docs/reference/decisions.mdx): row 51, and :334.

**Security posture**

- The scan stays the last layer, never the gate. D13 is the text that a reader can check.
- The installed-package exemption is the one deliberate hole. Option B of D5 closes it, for the price in
  that table.

---

## Scope — what this ADR is *not*

- **Not a defence against someone who hides a secret** (`leak-scan` :150).
- **Not a scan of server output** or of payloads made at request time.
- **Not the secret-name gate** (`overview` :76-92), **the coverage report** (#52) or **the manifest's
  execution** (ADR 0016).
- **Not the scanner.** The script below is the measurement. It leaves out compressed files, positions and
  the failures of D2 and D3.

---

## Appendix — the measurement script

Without a directory it prints the "caught" table, the layouts of D13 and the fixtures. With a built
client, and optionally the client module and `node_modules`, it prints the counts of distinct candidates.

<details>
<summary><code>leakscan.mjs</code></summary>

```js
// node leakscan.mjs [--min=20] [--rate=0.25] [--shannon=<bits>] [--allow=<client module>] [<built client> [<node_modules>]]
import { createHash, randomBytes, randomInt } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: Object.fromEntries(["min", "rate", "shannon", "allow"].map((o) => [o, { type: "string" }])),
});
const [MIN, RATE] = [Number(values.min ?? 20), Number(values.rate ?? 0.25)];

// The measure
const kindOf = (c) => (c <= "9" ? "digit" : c <= "Z" ? "upper" : "lower");
function changeRate(s) {
  let changes = 0;
  for (let i = 1; i < s.length; i++) {
    const [before, after] = [kindOf(s[i - 1]), kindOf(s[i])];
    if (before !== after && !(before === "upper" && after === "lower")) changes++;
  }
  return changes / (s.length - 1);
}
function shannon(s) {
  const counts = Object.values(Object.groupBy(s, (c) => c)).map((group) => group.length / s.length);
  return -counts.reduce((sum, share) => sum + share * Math.log2(share), 0);
}
const SVG_PATH = /^[MLHVCSQTAZ\d-]+$/i;
function judge(run) {
  const s = run.replace(/[^A-Za-z0-9]/g, "");
  if (s.length < MIN) return false;
  if (values.shannon) return shannon(s) >= Number(values.shannon);
  return /\d/.test(s) && /[A-Za-z]/.test(s) && !SVG_PATH.test(run) && changeRate(s) >= RATE;
}

// The text, and the candidates in it
const visible = (code) => (code > 0x20 && code < 0x7f ? String.fromCharCode(code) : " ");
const unescape = (text) =>
  text
    .replace(/\\(?:u\{([\da-f]+)\}|u([\da-f]{4})|x([\da-f]{2})|(.))/gi, (raw, a, b, c, one) =>
      one ? (/[nrtbfv0]/.test(one) ? " " : one) : visible(parseInt(a ?? b ?? c, 16)))
    .replace(/%([\da-f]{2})/gi, (raw, a) => visible(parseInt(a, 16)))
    .replace(/&#(?:x([\da-f]+)|(\d+));/gi, (raw, a, b) => visible(a ? parseInt(a, 16) : +b));
const utf8 = new TextDecoder("utf-8", { fatal: true });
function openDataUri(all, body) {
  try {
    return ` ${clean(utf8.decode(Buffer.from(body, "base64")))} `;
  } catch {
    return " "; // not text: an image, a font, wasm
  }
}
const INTEGRITY = /\bsha(256-[A-Za-z0-9+/]{43}=|384-[A-Za-z0-9+/]{64}|512-[A-Za-z0-9+/]{86}==)/g;
const DATA_URI = /\bdata:[^,"'`\s]*;base64,([A-Za-z0-9+/]+=*)/g;
const clean = (text) => unescape(text).replace(INTEGRITY, " ").replace(DATA_URI, openDataUri);
const trim = (run) => run.replace(/^[+/_-]+|[+/_-]+$/g, "");
function candidates(text) {
  const cleaned = clean(text);
  const found = [];
  for (const { 0: run, index } of cleaned.matchAll(/[A-Za-z0-9+/_-]+/g)) {
    if (run.length < MIN) continue;
    const parts = run.split(/[+/]/).filter(judge);
    const end = index + run.length;
    const fills = /^["'`\s]=*["'`\s]$/.test(cleaned[index - 1] + cleaned.slice(end, end + 3).match(/^=*./s)?.[0]);
    if (parts.length === 1) found.push(trim(parts[0]));
    else if (parts.length > 1 || (fills && judge(run))) found.push(trim(run));
  }
  return found;
}

// Files
const filesIn = (dir) =>
  fs.readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));
const textsOfMap = (map) =>
  map.sections?.flatMap((section) => textsOfMap(section.map)) ??
  [(map.names ?? []).join("\n"), ...(map.sourcesContent ?? []).filter(Boolean)];
function textsOf(file) {
  try {
    const raw = utf8.decode(fs.readFileSync(file));
    return file.endsWith(".map") ? textsOfMap(JSON.parse(raw)) : [raw];
  } catch {
    return []; // bake would fail here (D3); a corpus only skips
  }
}
const candidatesIn = (files) => new Set(files.flatMap(textsOf).flatMap(candidates));

// Names the build made: emitted paths, CSS class and animation names, source-map debug ids,
// and the MD5 of an emitted file (a precache list holds it)
function buildNames(dir, files) {
  const names = files.flatMap((file) => candidates(path.relative(dir, file)));
  for (const file of files) names.push(createHash("md5").update(fs.readFileSync(file)).digest("hex"));
  for (const file of files.filter((f) => /\.(css|m?js|map)$/.test(f))) {
    const text = fs.readFileSync(file, "utf8").replace(/url\([^)]*\)/g, "");
    const made = file.endsWith(".css")
      ? /(?:\.|@keyframes )(-?[_a-zA-Z][\w-]*)/g
      : /(?:sentry-dbid-|debug_?id["':= ]+)([\da-f-]{36})/gi;
    for (const [, name] of text.matchAll(made)) names.push(trim(name), `sentry-dbid-${name}`);
  }
  return new Set(names);
}

// The project's own packages. A package manager can copy one into node_modules.
function ownPackages(modules) {
  const own = (entry) => !/(^|\/)(node_modules|\.[^/]*)(\/|$)/.test(entry);
  const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) return own(entry.name) ? walk(file) : [];
      return entry.name === "package.json" ? [JSON.parse(fs.readFileSync(file, "utf8")).name] : [];
    });
  return new Set(walk(path.dirname(path.resolve(modules))));
}
function installedFiles(modules) {
  const own = ownPackages(modules);
  const nameAt = new Map(); // a package's folder, and the name in its package.json
  return filesIn(modules).filter((file) => {
    // Dot-folders are tool caches, and can hold the app's own code. `.pnpm` is the package store.
    if (/(^|\/)\.(?!pnpm\/)/.test(path.relative(modules, file))) return false;
    const [root] = file.match(/^.*\bnode_modules\/(@[^/]+\/)?[^/]+/) ?? [];
    if (root && !nameAt.has(root)) {
      const manifest = path.join(root, "package.json");
      nameAt.set(root, fs.existsSync(manifest) ? JSON.parse(fs.readFileSync(manifest, "utf8")).name : undefined);
    }
    return !own.has(nameAt.get(root) ?? null);
  });
}

const [assets, modules] = positionals;
if (assets) {
  const files = filesIn(assets);
  const names = buildNames(assets, files);
  const allowed = candidatesIn(values.allow ? [values.allow] : []);
  const all = candidatesIn(files);
  const left = [...all].filter((c) => !names.has(c) && !allowed.has(c));
  const packages = modules ? candidatesIn(installedFiles(modules)) : new Set();
  const findings = left.filter((c) => !packages.has(c));
  console.log(`candidates ${all.size}, not a build name ${left.length}, not in a package ${findings.length}`);
  if (findings.length < 40) console.log(findings.join("\n"));
} else {
  const pick = (alphabet, n) => Array.from({ length: n }, () => alphabet[randomInt(alphabet.length)]).join("");
  const [lower, digits] = ["abcdefghijklmnopqrstuvwxyz", "0123456789"];
  const base62 = (n) => pick(lower + lower.toUpperCase() + digits, n);
  const json = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const shapes = {
    "hex 32": () => randomBytes(16).toString("hex"),
    "hex 64": () => randomBytes(32).toString("hex"),
    "UUID v4": () => crypto.randomUUID(),
    "lower case and digits 24": () => pick(lower + digits, 24),
    "base32 32": () => pick(lower.toUpperCase() + "234567", 32),
    "base62 16": () => base62(16),
    "base62 20": () => base62(20),
    "base62 32": () => base62(32),
    "base64 of 16 bytes": () => randomBytes(16).toString("base64"),
    "base64 of 32 bytes": () => randomBytes(32).toString("base64"),
    "prefix, base62 24": () => `acme_live_${base62(24)}`,
    "long prefix, base62 24": () => `acme_production_${base62(24)}`,
    "words of 28, base62 24": () => `${pick(lower, 28)}_${base62(24)}`,
    "dashed 4-12-12-24": () => `acme-${pick(digits, 12)}-${pick(digits, 12)}-${base62(24)}`,
    "dotted 16.16.16": () => [16, 16, 16].map(base62).join("."),
    "dotted 24.24": () => [24, 24].map(base62).join("."),
    "key=, base64 of 16 bytes": () => `Endpoint=a;key=${randomBytes(16).toString("base64")}`,
    "key=, base64 of 32 bytes": () => `Endpoint=a;key=${randomBytes(32).toString("base64")}`,
    "URL, base64 of 16 bytes": () => `https://a.test/p?key=${encodeURIComponent(randomBytes(16).toString("base64"))}&v=1`,
    "URL, base64 of 32 bytes": () => `https://a.test/p?key=${encodeURIComponent(randomBytes(32).toString("base64"))}&v=1`,
    "password 32, 8 symbols": () => pick(lower + lower.toUpperCase() + digits + "!@#$%^&*", 32),
    "prefix, hex 32": () => `acme_${randomBytes(16).toString("hex")}`,
    JWT: () => `${json({ alg: "HS256" })}.${json({ sub: base62(8) })}.${randomBytes(32).toString("base64url")}`,
    "base62 32, then base64": () => Buffer.from(base62(32)).toString("base64"),
    "base62 32, then hex": () => Buffer.from(base62(32)).toString("hex"),
    "letters 32": () => pick(lower + lower.toUpperCase(), 32),
  };
  for (const [name, make] of Object.entries(shapes)) {
    const caught = Array.from({ length: 5000 }, make).filter((s) => candidates(`x="${s}"`).length > 0);
    console.log(name.padEnd(26), (caught.length / 50).toFixed(1));
  }
  for (const s of ["tsm_fake_x7Rk2vQ9mT4bWz8LcY3nHd6P", "confirmPayment3dSecure2ChallengeV1"]) {
    const bare = s.replace(/[^A-Za-z0-9]/g, "");
    console.log(s, bare.length, changeRate(bare).toFixed(3), shannon(bare).toFixed(2), judge(s));
  }
}
```

</details>

Its output for the fixtures and for Directus (`node leakscan.mjs`, then `node leakscan.mjs dist
node_modules`):

```
tsm_fake_x7Rk2vQ9mT4bWz8LcY3nHd6P 31 0.633 4.83 true
confirmPayment3dSecure2ChallengeV1 34 0.242 4.31 false

candidates 57, not a build name 50, not in a package 3
cktaiz31c509n18nrxj63zdy6
cl0bombrr001115taz5ilsynw
accessTokenExpiry-1e4
```
