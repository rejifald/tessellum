/**
 * The in-memory store behind the async spikes (ADRs 0004, 0005, 0006): versioned entries, batch
 * limits, one transaction per `write()`, and faults a test switches on. Latency runs on
 * `setTimeout`, so vitest's fake timers are its clock.
 */

/** A stored value with the version a compare-and-set checks. */
export interface Entry {
  readonly value: string;
  readonly version: number;
}

/** One entry of a `write()`. With `ifVersion` it applies only while that version still holds. */
export interface Write {
  readonly key: string;
  readonly value: string;
  readonly ifVersion?: number | undefined;
}

/** A compare-and-set miss. The whole transaction is aborted. */
export class WriteConflictError extends Error {
  override readonly name = "WriteConflictError";
}

/** A provider's identity, seed data and declared limits. */
export interface StoreOptions {
  readonly id?: string;
  readonly seed?: Readonly<Record<string, string>>;
  readonly maxReadBatch?: number;
  readonly maxWriteBatch?: number;
}

/** A provider over an in-memory versioned store. */
export class VersionedStore {
  readonly id: string;
  readonly maxReadBatch: number;
  readonly maxWriteBatch: number;
  /** Every `read()` call, as the keys it asked for. */
  readonly reads: string[][] = [];
  /** Every `write()` call, including the ones that failed. */
  readonly writes: Write[][] = [];
  /** How long a `read()` takes. */
  latencyMs = 0;
  /** A `read()` issued before this time is never answered. */
  unreachableUntil = 0;
  /** The 1-based `write()` call that fails before persisting, as a crash there would. */
  crashOnWrite: number | undefined;
  /** Runs after each `read()` has taken its values: the place for a concurrent writer. */
  afterRead: (() => void) | undefined;

  private readonly entries = new Map<string, Entry>();

  constructor({
    id = "store",
    seed = {},
    maxReadBatch = Infinity,
    maxWriteBatch = Infinity,
  }: StoreOptions = {}) {
    this.id = id;
    this.maxReadBatch = maxReadBatch;
    this.maxWriteBatch = maxWriteBatch;
    this.put(seed);
  }

  /** Another writer's atomic change. It is not counted in `writes`. */
  put(values: Readonly<Record<string, string>>): void {
    for (const [key, value] of Object.entries(values)) {
      this.entries.set(key, { value, version: (this.entries.get(key)?.version ?? 0) + 1 });
    }
  }

  /** The stored values, without versions. */
  values(): Record<string, string> {
    return Object.fromEntries([...this.entries].map(([key, { value }]) => [key, value]));
  }

  /**
   * One cut of the requested keys.
   *
   * @throws {RangeError} when the keys exceed `maxReadBatch`.
   */
  async read(keys: readonly string[]): Promise<Map<string, Entry>> {
    this.reads.push([...keys]);
    if (keys.length > this.maxReadBatch) throw new RangeError("read exceeds maxReadBatch");
    if (Date.now() < this.unreachableUntil) return new Promise(() => {});
    if (this.latencyMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.latencyMs));
    }
    const found = new Map<string, Entry>();
    for (const key of keys) {
      const entry = this.entries.get(key);
      if (entry) found.set(key, entry);
    }
    this.afterRead?.();
    return found;
  }

  /**
   * One transaction: every entry persists, or none does. Resolves with the new entries.
   *
   * @throws {RangeError} when the entries exceed `maxWriteBatch`.
   * @throws {WriteConflictError} when any `ifVersion` no longer holds.
   */
  write(batch: readonly Write[]): Promise<Map<string, Entry>> {
    this.writes.push([...batch]);
    if (this.writes.length === this.crashOnWrite) return Promise.reject(new Error("crash"));
    if (batch.length > this.maxWriteBatch) {
      return Promise.reject(new RangeError("write exceeds maxWriteBatch"));
    }
    const missed = batch.find(
      ({ key, ifVersion }) =>
        ifVersion !== undefined && this.entries.get(key)?.version !== ifVersion,
    );
    if (missed) return Promise.reject(new WriteConflictError(`"${missed.key}" has moved`));
    this.put(Object.fromEntries(batch.map(({ key, value }) => [key, value])));
    return Promise.resolve(new Map(batch.map(({ key }) => [key, this.entries.get(key)!])));
  }
}
