/**
 * The two candidate `Scope` brands of ADR 0007, as one install declares them. `install-a` and
 * `install-b` hold byte-identical copies, standing in for two installs of the package.
 */

declare const scopeBrand: unique symbol;

/** Branded by a `unique symbol`: nominal, so each declaration is its own type. */
export interface NominalScope<S> {
  readonly [scopeBrand]: S;
}

/** Branded by a well-known string key: structural. */
export interface StructuralScope<S> {
  readonly "~tessellumScope": S;
}

/** A root binding: it can `pick()` either scope but carries neither brand. */
export interface Snapshot<S> {
  pickNominal(): NominalScope<S>;
  pickStructural(): StructuralScope<S>;
}
