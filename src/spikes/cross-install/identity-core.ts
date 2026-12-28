/**
 * A mini identity core for ADR 0007's runtime results. Loading this module twice stands in for
 * two installs: each instance has its own classes. The hash is any deterministic index, not the
 * wire format of ADR 0013.
 */

/** A caller's validator. A zod schema satisfies it. */
export interface Validator<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false };
}

/** An inert descriptor. Identity is `key` and `fallback`; the validator is not part of it. */
export class Tessera<T> {
  readonly $tessera = true;

  constructor(
    readonly key: string,
    readonly fallback: T,
    readonly schema: Validator<T>,
  ) {}
}

/** Detects a tessera of any copy by its brand field, never by `instanceof`. */
export function isTessera(value: unknown): value is Tessera<unknown> {
  return typeof value === "object" && value !== null && "$tessera" in value;
}

/** A value the reader's schema rejects. */
export class ValidationError extends Error {
  override readonly name = "ValidationError";
}

/** A bound key read through a descriptor that differs from the bound one. */
export class DescriptorMismatchError extends Error {
  override readonly name = "DescriptorMismatchError";
}

/** Indexes a descriptor. Equal descriptors must hash equally; unequal ones may collide. */
export type Hash = (descriptor: Tessera<unknown>) => string;

const hashOf: Hash = (descriptor) => JSON.stringify([descriptor.key, descriptor.fallback]);

function isSameDescriptor(left: Tessera<unknown>, right: Tessera<unknown>): boolean {
  return left.key === right.key && Object.is(left.fallback, right.fallback);
}

function validate<T>(descriptor: Tessera<T>, input: unknown): T {
  const result = descriptor.schema.safeParse(input);
  if (!result.success) {
    throw new ValidationError(`invalid value for "${descriptor.key}"`);
  }
  return result.data;
}

/** The read side of a binding. */
export interface Binding {
  unwrap<T>(descriptor: Tessera<T>): T;
}

/**
 * Binds tesserae to `source`, validating each value eagerly.
 *
 * @throws {TypeError} when an entry carries no tessera brand.
 * @throws {ValidationError} when a value fails its schema, at bind or at a later read.
 * @throws {DescriptorMismatchError} from `unwrap`, when the key is bound to another descriptor.
 */
export function bind(
  descriptors: readonly Tessera<unknown>[],
  source: Readonly<Record<string, unknown>>,
  hash: Hash = hashOf,
): Binding {
  const index = new Map<string, Tessera<unknown>[]>();
  const inputs = new Map<string, unknown>();

  for (const descriptor of descriptors) {
    if (!isTessera(descriptor)) {
      throw new TypeError("bind() takes tesserae only");
    }
    const input = source[descriptor.key] ?? descriptor.fallback;
    validate(descriptor, input);
    const slot = hash(descriptor);
    index.set(slot, [...(index.get(slot) ?? []), descriptor]);
    inputs.set(descriptor.key, input);
  }

  return {
    unwrap<T>(descriptor: Tessera<T>): T {
      // The hash only narrows the search: structural equality decides (P11).
      const isBound = index
        .get(hash(descriptor))
        ?.some((candidate) => isSameDescriptor(candidate, descriptor));
      if (!isBound) {
        throw inputs.has(descriptor.key)
          ? new DescriptorMismatchError(`"${descriptor.key}" is bound to another descriptor`)
          : new Error(`"${descriptor.key}" is not bound`);
      }
      // Every read validates with the reader's schema, so a looser copy cannot downgrade it.
      return validate(descriptor, inputs.get(descriptor.key));
    },
  };
}
