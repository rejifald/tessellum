/**
 * Type-view spike (#18) for ADR 0002 (`Secret<T>`) and ADR 0003 (handles and `Scope`): one
 * runtime shape, three type views. A model only, compiled by `pnpm typecheck` and never run.
 * Every positive must compile; every `@ts-expect-error` must fire, or the typecheck fails.
 */

/* eslint-disable @typescript-eslint/no-unused-vars -- a binding that only has to typecheck is the assertion */
/* eslint-disable @typescript-eslint/no-unnecessary-type-assertion -- `{} as Schema<O>` is what carries O into the model */
/* eslint-disable @typescript-eslint/no-unsafe-assignment -- the negatives read members that do not exist, so their type is an error */

declare const brand: unique symbol;
declare const secretBrand: unique symbol;

// ---- Standard-Schema-ish carrier of an output type -----------------------
interface Schema<O> {
  readonly __out?: O;
}
type SchemaOut<S> = S extends Schema<infer O> ? O : never;

// ---- Secret<T> (ADR 0002): assignable to T, carries reveal() -------------
type Secret<T> = T & { readonly reveal: () => T; readonly [secretBrand]: true };

// ---- Tessera descriptor: phantom value type + freshness ------------------
type Freshness = "snapshot" | "live";
// The default is "either", so a widened `Tessera<T>` gets no sugar and a bare `Tessera` in a
// constraint position accepts every tessera.
interface Tessera<T = unknown, F extends Freshness = Freshness> {
  readonly [brand]: true;
  readonly __t?: T;
  readonly __f?: F;
}
type ValueOf<H> = H extends Tessera<infer T> ? T : never;
type FreshnessOf<H> = H extends Tessera<unknown, infer F> ? F : never;

// ---- tessera(): exposure -> brand (secret is the DEFAULT) ----------------
interface TesseraOptions {
  schema?: Schema<unknown>;
  exposure?: "secret" | "public";
  freshness?: Freshness;
}
type OutputOf<C extends TesseraOptions> =
  C["schema"] extends Schema<unknown> ? SchemaOut<C["schema"]> : string;
type Exposed<C extends TesseraOptions, O> = C["exposure"] extends "public" ? O : Secret<O>;
type DeclaredFreshness<C extends TesseraOptions> = C["freshness"] extends "live"
  ? "live"
  : "snapshot";
declare function tessera<const C extends TesseraOptions>(
  options: C,
): Tessera<Exposed<C, OutputOf<C>>, DeclaredFreshness<C>>;

// ---- Views: one runtime shape, three type views --------------------------
// The brand is string-keyed (ADR 0007 D2).
interface Scope<S> {
  unwrap<H extends Tessera>(handle: H): ValueOf<H>;
  readonly "~tessellumScope": S;
}
interface Snapshot<E> {
  unwrap<H extends Tessera>(handle: H): ValueOf<H>;
  readonly value: E extends readonly [infer A]
    ? ValueOf<A>
    : E extends Tessera
      ? ValueOf<E>
      : never;
  readonly values: E extends readonly Tessera[] ? { [K in keyof E]: ValueOf<E[K]> } : never;
  pick<T extends readonly Tessera[]>(handles: T): Scope<T>;
  match<D extends string>(variants: Variants<D>): MatchUnion<D>;
}
interface LiveBinding<E> {
  unwrap<H extends Tessera>(handle: H): ValueOf<H>;
  snapshot(): Snapshot<E>;
  pick<T extends readonly Tessera[]>(handles: T): Scope<T>;
  // Deliberately no `value` / `values`.
}
// Anything not provably "snapshot" counts as live, in the single and the array form alike.
type HasLive<E> = E extends readonly Tessera[]
  ? FreshnessOf<E[number]> extends "snapshot"
    ? false
    : true
  : FreshnessOf<E> extends "snapshot"
    ? false
    : true;
// `true extends`, so that a union with one live member is live.
type BindResult<E> = true extends HasLive<E> ? LiveBinding<E> : Snapshot<E>;
declare function bind<const E extends Tessera | readonly Tessera[]>(entries: E): BindResult<E>;

// ---- variants / match ----------------------------------------------------
interface Variants<D extends string> {
  readonly __d?: D;
}
type MatchUnion<D extends string> = D extends unknown ? { type: D } : never;

declare function useScope(scope: Scope<unknown>): void;

// ==========================================================================
// POSITIVE: must all compile
// ==========================================================================
const pub = tessera({ schema: {} as Schema<number>, exposure: "public" }); // Tessera<number>
const sec = tessera({ schema: {} as Schema<string> }); // secret default -> Tessera<Secret<string>>
const secNoSchema = tessera({}); // -> Tessera<Secret<string>>

const s1 = bind([pub, sec] as const); // Snapshot (all snapshot)
const nPub: number = s1.unwrap(pub); // number
const secVal = s1.unwrap(sec); // Secret<string>
const asStr: string = secVal; // (1) Secret<string> assignable to string
const revealed: string = secVal.reveal(); // (2) reveal(): string
const startsW: boolean = secVal.startsWith("x"); // (3) string methods forwarded via the type
const tup: readonly [number, string] = s1.values; // (4) positional tuple, Secret<string> -> string
const secFromNoSchema: string = s1.unwrap(secNoSchema); // secret-by-default is still a string

const one = bind(pub); // Snapshot single
const oneVal: number = one.value; // (5) .value on a single snapshot

const liveZ = tessera({ schema: {} as Schema<string>, exposure: "public", freshness: "live" });
const lb = bind([liveZ] as const); // (6) live entry -> LiveBinding
const pinnedVal: string = lb.snapshot().unwrap(liveZ); // pin, then read

useScope(s1.pick([pub])); // (7) pick() -> Scope

declare const emailV: Variants<"console" | "smtp" | "sendgrid">;
const m = s1.match(emailV);
if (m.type === "smtp") {
  const t: "smtp" = m.type; // (8) match() narrows
}

// A live tessera is accepted wherever the model takes "any tessera".
const liveSingle = bind(liveZ);
const liveRead: string = liveSingle.unwrap(liveZ);
const liveFromSnapshot: string = s1.unwrap(liveZ);
const liveScope = lb.pick([liveZ]);
const liveFromScope: string = liveScope.unwrap(liveZ);
useScope(liveSingle.pick([liveZ]));
useScope(s1.pick([liveZ]));

// A live tessera widened to `Tessera<string>` still binds and unwraps.
const widened: Tessera<string> = liveZ;
const widenedSingle = bind(widened);
const widenedSingleRead: string = widenedSingle.unwrap(widened);
const widenedList = bind([widened] as const);
const widenedListRead: string = widenedList.unwrap(widened);

declare const eitherFreshness: typeof liveZ | typeof sec;
const eitherBinding = bind(eitherFreshness);

// ==========================================================================
// NEGATIVE: each MUST error
// ==========================================================================
// @ts-expect-error -- LiveBinding has no `.values` (would silently freeze liveness)
const bad1 = lb.values;
// @ts-expect-error -- LiveBinding has no `.value`
const bad2 = lb.value;
// @ts-expect-error -- root Snapshot is NOT assignable to Scope (missing the scope brand)
useScope(s1);
// @ts-expect-error -- Snapshot is not iterable (positional destructure from an iterable is a lie)
const [ax, bx] = s1;
// @ts-expect-error -- Secret<string> is not a number
const bad3: number = secVal;
// @ts-expect-error -- "imap" is not one of the discriminant branches
const badBranch: "imap" = m.type;

// @ts-expect-error -- a widened single binding has no `.value`
const bad4 = widenedSingle.value;
// @ts-expect-error -- a widened single binding has no `.values`
const bad5 = widenedSingle.values;
// @ts-expect-error -- a widened array binding has no `.value`
const bad6 = widenedList.value;
// @ts-expect-error -- a widened array binding has no `.values`
const bad7 = widenedList.values;
// @ts-expect-error -- a binding that may be live has no `.value`
const bad8 = eitherBinding.value;

export {};
