/**
 * A model of ADR 0005: a single-flight cached read with a per-caller deadline, and a boot read
 * retried with backoff. Group reads go through ADR 0004's one-cut read.
 */
import { CoherenceError, readAsOneCut } from "../snapshot-coherence/coherence-model";
import { type Entry, VersionedStore } from "../versioned-store/versioned-store";

export { CoherenceError, VersionedStore };

/** A read the store did not answer in time. */
export class SourceUnavailableError extends Error {
  override readonly name = "SourceUnavailableError";

  constructor(
    message: string,
    /** How many boot attempts were made, when `ready()` gave up. */
    readonly attempts = 1,
  ) {
    super(message);
  }
}

/** Bind-site options. */
export interface DeadlineOptions {
  readonly maxStalenessMs: number;
  /** Omitted models the rejected design with no deadline, not the library's default. */
  readonly readTimeoutMs?: number;
  /** The boot budget. `0` is fail-fast. */
  readonly readyTimeoutMs?: number;
  /** The first boot backoff, doubled after each failure. */
  readonly backoffMs?: number;
  /** The rejected option B: a breach serves the expired value. */
  readonly serveStaleOnBreach?: boolean;
}

/** Binds a provider. */
export function bind(
  store: VersionedStore,
  {
    maxStalenessMs,
    readTimeoutMs,
    readyTimeoutMs = 0,
    backoffMs = 0,
    serveStaleOnBreach = false,
  }: DeadlineOptions,
) {
  const cache = new Map<string, Entry & { cachedAt: number }>();
  const flights = new Map<string, Promise<void>>();

  /** Bounds the caller's wait, not the provider's work. */
  function withDeadline<T>(work: Promise<T>): Promise<T> {
    if (readTimeoutMs === undefined) return work;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new SourceUnavailableError(`no answer within ${readTimeoutMs} ms`));
      }, readTimeoutMs);
      void work.then(resolve, reject).finally(() => clearTimeout(timer));
    });
  }

  async function fetch(keys: readonly string[]): Promise<void> {
    for (const [key, entry] of await store.read(keys)) {
      cache.set(key, { ...entry, cachedAt: Date.now() });
    }
  }

  function cachedValue(key: string): string {
    const cached = cache.get(key);
    if (!cached) throw new Error(`"${key}" has no value`);
    return cached.value;
  }

  return {
    async get(key: string): Promise<string> {
      const cached = cache.get(key);
      if (cached && Date.now() - cached.cachedAt <= maxStalenessMs) return cached.value;
      let flight = flights.get(key);
      if (!flight) {
        // The read outlives a caller who gives up, and still fills the cache.
        flight = fetch([key]).finally(() => flights.delete(key));
        flights.set(key, flight);
      }
      try {
        await withDeadline(flight);
      } catch (error) {
        if (!serveStaleOnBreach) throw error;
      }
      return cachedValue(key);
    },

    /** An uncached coherent read, each `read()` under its own deadline. */
    readGroup(keys: readonly string[]): Promise<Map<string, Entry>> {
      return readAsOneCut((chunk) => withDeadline(store.read(chunk)), keys, store.maxReadBatch);
    },

    /** The boot read (D3). Returns how many attempts it took. */
    async ready(keys: readonly string[]): Promise<number> {
      const startedAt = Date.now();
      let backoff = backoffMs;
      for (let attempt = 1; ; attempt++) {
        try {
          await withDeadline(fetch(keys));
          return attempt;
        } catch (error) {
          if (!(error instanceof SourceUnavailableError)) throw error;
          if (Date.now() - startedAt + backoff >= readyTimeoutMs) {
            throw new SourceUnavailableError("boot budget spent", attempt);
          }
          await new Promise((resolve) => setTimeout(resolve, backoff));
          backoff *= 2;
        }
      }
    },
  };
}
