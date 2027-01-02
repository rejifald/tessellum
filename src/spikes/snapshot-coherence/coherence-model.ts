/**
 * A model of ADR 0004: a per-key cache whose `snapshot()` re-reads expired keys, and re-reads a
 * declared coherence group as one cut.
 */
import { type Entry, VersionedStore, WriteConflictError } from "../versioned-store/versioned-store";

export { VersionedStore, WriteConflictError };

/** A coherence group whose members live in more than one provider. */
export class CoherenceGroupSourceError extends Error {
  override readonly name = "CoherenceGroupSourceError";
}

/** A group that kept moving for every attempt to read it. */
export class CoherenceError extends Error {
  override readonly name = "CoherenceError";
}

/** One provider read, as core awaits it. */
export type Read = (keys: readonly string[]) => Promise<Map<string, Entry>>;

const MAX_CUT_ATTEMPTS = 3;

async function readChunked(
  read: Read,
  keys: readonly string[],
  maxReadBatch: number,
): Promise<Map<string, Entry>> {
  const found = new Map<string, Entry>();
  for (let start = 0; start < keys.length; start += maxReadBatch) {
    for (const [key, entry] of await read(keys.slice(start, start + maxReadBatch))) {
      found.set(key, entry);
    }
  }
  return found;
}

/**
 * Reads `keys` as one generation (D3): a single `read()` when they fit a batch, otherwise a
 * chunked read that stands only if a second pass finds no version moved. The single `read()` is
 * enough only for a provider that declares `consistentReads`, as this model's store would: its
 * `read()` is one cut. For any other provider D3 asks for the second pass even then.
 *
 * @throws {CoherenceError} when a member moved on every attempt.
 */
export async function readAsOneCut(
  read: Read,
  keys: readonly string[],
  maxReadBatch: number,
): Promise<Map<string, Entry>> {
  if (keys.length <= maxReadBatch) return read(keys);
  for (let attempt = 1; attempt <= MAX_CUT_ATTEMPTS; attempt++) {
    const first = await readChunked(read, keys, maxReadBatch);
    const witness = await readChunked(read, keys, maxReadBatch);
    if (keys.every((key) => first.get(key)?.version === witness.get(key)?.version)) return first;
  }
  throw new CoherenceError(`no stable cut of ${keys.join(", ")}`);
}

/** Bind-site options. */
export interface CoherenceOptions {
  readonly maxStalenessMs: number;
  /** Groups of keys that must be pinned as one generation. */
  readonly coherent?: readonly (readonly string[])[];
  /** D5. `false` models the earlier contract, where a conflict leaves the key fresh. */
  readonly conflictMarksStale?: boolean;
}

/** A pinned view. */
export interface Snapshot {
  unwrap(key: string): string;
  /** The compare-and-set token of the pinned value (D4). */
  version(key: string): number;
}

/**
 * Binds each key to the provider that holds it.
 *
 * @throws {CoherenceGroupSourceError} when a group spans providers, before any read.
 */
export function bind(
  routes: Readonly<Record<string, VersionedStore>>,
  { maxStalenessMs, coherent = [], conflictMarksStale = true }: CoherenceOptions,
) {
  const storeOf = (key: string): VersionedStore => {
    const store = routes[key];
    if (!store) throw new Error(`"${key}" is not bound`);
    return store;
  };
  for (const group of coherent) {
    if (new Set(group.map(storeOf)).size > 1) {
      throw new CoherenceGroupSourceError(`${group.join(", ")} span providers`);
    }
  }

  const cache = new Map<string, Entry & { cachedAt: number }>();
  const isExpired = (key: string) => {
    const cached = cache.get(key);
    return !cached || Date.now() - cached.cachedAt > maxStalenessMs;
  };
  const fill = (found: Map<string, Entry>) => {
    for (const [key, entry] of found) cache.set(key, { ...entry, cachedAt: Date.now() });
  };

  async function refreshExpired(): Promise<void> {
    const grouped = new Set(coherent.flat());
    for (const group of coherent) {
      const [first] = group;
      if (first === undefined || !group.some(isExpired)) continue;
      const store = storeOf(first);
      fill(await readAsOneCut((keys) => store.read(keys), group, store.maxReadBatch));
    }
    const expired = Object.keys(routes).filter((key) => !grouped.has(key) && isExpired(key));
    for (const store of new Set(expired.map(storeOf))) {
      const keys = expired.filter((key) => storeOf(key) === store);
      fill(await readChunked((chunk) => store.read(chunk), keys, store.maxReadBatch));
    }
  }

  const pinned = (entries: ReadonlyMap<string, Entry>, key: string): Entry => {
    const entry = entries.get(key);
    if (!entry) throw new Error(`"${key}" has no value`);
    return entry;
  };

  return {
    async snapshot(): Promise<Snapshot> {
      await refreshExpired();
      const entries = new Map(cache);
      return {
        unwrap: (key) => pinned(entries, key).value,
        version: (key) => pinned(entries, key).version,
      };
    },

    /** Writes through to the provider and the cache. */
    async set(key: string, value: string, options: { ifVersion?: number } = {}): Promise<void> {
      const store = storeOf(key);
      try {
        fill(await store.write([{ key, value, ifVersion: options.ifVersion }]));
      } catch (error) {
        if (error instanceof WriteConflictError && conflictMarksStale) cache.delete(key);
        throw error;
      }
    },
  };
}
