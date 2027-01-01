/**
 * ADR 0007, type level: which `Scope` brand survives two installs. Compiled by `pnpm typecheck`
 * and never run; every `@ts-expect-error` must fire, or the typecheck fails.
 */
import type * as InstallA from "./install-a/scope-brand";
import type * as InstallB from "./install-b/scope-brand";

interface Config {
  readonly retryCount: number;
}

declare const snapshot: InstallA.Snapshot<Config>;
declare function libraryNominal(scope: InstallB.NominalScope<Config>): void;
declare function libraryStructural(scope: InstallB.StructuralScope<Config>): void;
declare function sameInstallNominal(scope: InstallA.NominalScope<Config>): void;
declare function sameInstallStructural(scope: InstallA.StructuralScope<Config>): void;

sameInstallNominal(snapshot.pickNominal());
sameInstallStructural(snapshot.pickStructural());
libraryStructural(snapshot.pickStructural());

// @ts-expect-error -- a `unique symbol` Scope from install A is rejected by install B
libraryNominal(snapshot.pickNominal());
// @ts-expect-error -- a Snapshot is not a string-keyed Scope of the other install
libraryStructural(snapshot);
// @ts-expect-error -- a Snapshot is not a string-keyed Scope of its own install
sameInstallStructural(snapshot);
// @ts-expect-error -- a Snapshot is not a `unique symbol` Scope of the other install
libraryNominal(snapshot);
// @ts-expect-error -- a Snapshot is not a `unique symbol` Scope of its own install
sameInstallNominal(snapshot);
