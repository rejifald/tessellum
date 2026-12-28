/** ADR 0004's results, on the coherence model. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bind,
  CoherenceError,
  CoherenceGroupSourceError,
  type CoherenceOptions,
  VersionedStore,
  WriteConflictError,
} from "./coherence-model";

const HOST = "db.host";
const PASSWORD = "db.password";
const GENERATION_1 = { [HOST]: "host-1", [PASSWORD]: "password-1" };
const GENERATION_2 = { [HOST]: "host-2", [PASSWORD]: "password-2" };

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
});
afterEach(() => {
  vi.useRealTimers();
});

/**
 * Drifts the pair out of phase (a write-through `set()` restamps the password), rotates both in
 * the store, then pins once only the host has expired.
 */
async function pinAfterRotation(coherent: CoherenceOptions["coherent"] = []) {
  const store = new VersionedStore({ seed: GENERATION_1, maxReadBatch: 2 });
  const config = bind({ [HOST]: store, [PASSWORD]: store }, { maxStalenessMs: 5_000, coherent });
  await config.snapshot();
  vi.advanceTimersByTime(3_000);
  await config.set(PASSWORD, "password-1");
  store.put(GENERATION_2);
  vi.advanceTimersByTime(3_000);
  store.reads.length = 0;
  const snapshot = await config.snapshot();
  return { pair: [snapshot.unwrap(HOST), snapshot.unwrap(PASSWORD)], reads: store.reads };
}

describe("a related pair cached out of phase", () => {
  it("tears when only expired keys are re-read", async () => {
    const { pair, reads } = await pinAfterRotation();

    expect(reads).toEqual([[HOST]]);
    expect(pair).toEqual(["host-2", "password-1"]);
  });

  it("pins one generation in one read() when the pair is a coherent group", async () => {
    const { pair, reads } = await pinAfterRotation([[HOST, PASSWORD]]);

    expect(reads).toEqual([[HOST, PASSWORD]]);
    expect(pair).toEqual(["host-2", "password-2"]);
  });
});

describe("a coherence group", () => {
  it("is refused at bind when it spans providers, before any read", () => {
    const first = new VersionedStore({ id: "first", seed: GENERATION_1 });
    const second = new VersionedStore({ id: "second", seed: GENERATION_1 });

    expect(() =>
      bind(
        { [HOST]: first, [PASSWORD]: second },
        { maxStalenessMs: 5_000, coherent: [[HOST, PASSWORD]] },
      ),
    ).toThrow(CoherenceGroupSourceError);
    expect([...first.reads, ...second.reads]).toEqual([]);
  });

  /** A group too large for one batch, with a writer that rotates after the first `moves` reads. */
  function chunkedGroup(moves: number) {
    const store = new VersionedStore({ seed: GENERATION_1, maxReadBatch: 1 });
    let remaining = moves;
    store.afterRead = () => {
      if (remaining-- > 0) store.put(GENERATION_2);
    };
    const config = bind(
      { [HOST]: store, [PASSWORD]: store },
      { maxStalenessMs: 5_000, coherent: [[HOST, PASSWORD]] },
    );
    return { store, config };
  }

  it("throws CoherenceError after three attempts when its chunked members keep moving", async () => {
    const { store, config } = chunkedGroup(Infinity);

    await expect(config.snapshot()).rejects.toThrow(CoherenceError);
    // Three attempts, each two chunks and two chunks of version witnesses.
    expect(store.reads).toHaveLength(12);
  });

  it("retries a chunked read and pins one generation once its members settle", async () => {
    const { store, config } = chunkedGroup(1);

    const snapshot = await config.snapshot();

    expect([snapshot.unwrap(HOST), snapshot.unwrap(PASSWORD)]).toEqual(["host-2", "password-2"]);
    expect(store.reads).toHaveLength(8);
  });
});

describe("the compare-and-set retry loop", () => {
  const RATE = "rate.limit";

  /** Another writer moves the key while this cache still holds it fresh; then add 5 to it. */
  async function bumpAgainstWriter(conflictMarksStale: boolean) {
    const store = new VersionedStore({ seed: { [RATE]: "100" } });
    const config = bind({ [RATE]: store }, { maxStalenessMs: 5_000, conflictMarksStale });
    await config.snapshot();
    store.put({ [RATE]: "200" });

    for (let attempt = 1; attempt <= 3; attempt++) {
      const snapshot = await config.snapshot();
      try {
        await config.set(RATE, String(Number(snapshot.unwrap(RATE)) + 5), {
          ifVersion: snapshot.version(RATE),
        });
        return { succeededOn: attempt, store };
      } catch (error) {
        if (!(error instanceof WriteConflictError)) throw error;
      }
    }
    return { succeededOn: undefined, store };
  }

  it("gives up after 3 attempts when a conflict leaves the key fresh", async () => {
    const { succeededOn, store } = await bumpAgainstWriter(false);

    expect(succeededOn).toBeUndefined();
    expect(store.writes).toHaveLength(3);
    expect(store.values()).toEqual({ [RATE]: "200" });
  });

  it("succeeds on attempt 2 when a conflict marks the key stale", async () => {
    const { succeededOn, store } = await bumpAgainstWriter(true);

    expect(succeededOn).toBe(2);
    expect(store.values()).toEqual({ [RATE]: "205" });
  });
});
