/** A model of ADR 0006: `setMany` against a provider's one-transaction write ceiling. */
import { VersionedStore, type Write, WriteConflictError } from "../versioned-store/versioned-store";

export { VersionedStore, type Write, WriteConflictError };

/** An atomic write larger than the provider can commit in one transaction. */
export class AtomicBatchTooLargeError extends Error {
  override readonly name = "AtomicBatchTooLargeError";
}

/** Call-site options. */
export interface SetManyOptions {
  /** Sequence single writes, the discriminant last, instead of one transaction. */
  readonly allowNonAtomic?: boolean;
  /** The key that selects which branch of values is active. */
  readonly discriminantKey?: string;
  /** The rejected option A: split an oversized atomic write across `write()` calls. */
  readonly splitOversized?: boolean;
}

/**
 * Writes `entries` to an atomic provider.
 *
 * @throws {AtomicBatchTooLargeError} before any `write()`, when they exceed `maxWriteBatch`.
 */
export async function setMany(
  store: VersionedStore,
  entries: readonly Write[],
  { allowNonAtomic = false, discriminantKey, splitOversized = false }: SetManyOptions = {},
): Promise<void> {
  if (allowNonAtomic) {
    const isDiscriminant = ({ key }: Write) => key === discriminantKey;
    const ordered = [
      ...entries.filter((entry) => !isDiscriminant(entry)),
      ...entries.filter(isDiscriminant),
    ];
    for (const entry of ordered) await store.write([entry]);
    return;
  }
  if (entries.length > store.maxWriteBatch && !splitOversized) {
    throw new AtomicBatchTooLargeError(
      `${entries.length} entries exceed maxWriteBatch ${store.maxWriteBatch} of "${store.id}": ` +
        "shrink the set or pass allowNonAtomic",
    );
  }
  const size = Math.min(entries.length, store.maxWriteBatch);
  for (let start = 0; start < entries.length; start += size) {
    await store.write(entries.slice(start, start + size));
  }
}
