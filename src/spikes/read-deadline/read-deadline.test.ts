/** ADR 0005's results, on the deadline model and a virtual clock. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bind,
  CoherenceError,
  type DeadlineOptions,
  SourceUnavailableError,
  VersionedStore,
} from "./deadline-model";

const KEY = "rate.limit";

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
});
afterEach(() => {
  vi.useRealTimers();
});

/** How and when a promise settled, on the virtual clock. */
function outcomeOf<T>(work: Promise<T>): Promise<{ at: number; value?: T; error?: unknown }> {
  return work.then(
    (value) => ({ at: Date.now(), value }),
    (error: unknown) => ({ at: Date.now(), error }),
  );
}

function storeWith(latencyMs: number) {
  const store = new VersionedStore({ seed: { [KEY]: "100" } });
  store.latencyMs = latencyMs;
  return store;
}

/** Two callers of a 30,000 ms provider, the second joining 400 ms after the first. */
async function twoSlowCallers(options: DeadlineOptions) {
  const store = storeWith(30_000);
  const config = bind(store, options);
  const first = outcomeOf(config.get(KEY));
  await vi.advanceTimersByTimeAsync(400);
  const second = outcomeOf(config.get(KEY));
  await vi.advanceTimersByTimeAsync(30_000);
  return { store, config, outcomes: await Promise.all([first, second]) };
}

describe("a coalesced read of a slow provider", () => {
  it("makes every caller wait 30,000 ms with no deadline, whatever maxStalenessMs says", async () => {
    const { store, outcomes } = await twoSlowCallers({ maxStalenessMs: 5_000 });

    expect(outcomes).toEqual([
      { at: 30_000, value: "100" },
      { at: 30_000, value: "100" },
    ]);
    expect(store.reads).toHaveLength(1);
  });

  it("fails each caller on its own deadline from one shared read()", async () => {
    const { store, outcomes } = await twoSlowCallers({
      maxStalenessMs: 5_000,
      readTimeoutMs: 5_000,
    });

    expect(outcomes.map(({ at }) => at)).toEqual([5_000, 5_400]);
    for (const { error } of outcomes) expect(error).toBeInstanceOf(SourceUnavailableError);
    expect(store.reads).toHaveLength(1);
  });

  it("refreshes the cache with the late result for the next caller", async () => {
    const { store, config } = await twoSlowCallers({
      maxStalenessMs: 5_000,
      readTimeoutMs: 5_000,
    });

    // No timer is advanced, so this resolves only from the cache.
    await expect(config.get(KEY)).resolves.toBe("100");
    expect(store.reads).toHaveLength(1);
  });
});

describe("a read of an expired key", () => {
  /** Caches the key, lets it expire, changes it, and reads it with the given latency. */
  async function readExpired(latencyMs: number, serveStaleOnBreach = false) {
    const store = storeWith(0);
    const config = bind(store, {
      maxStalenessMs: 5_000,
      readTimeoutMs: 1_000,
      serveStaleOnBreach,
    });
    await config.get(KEY);
    await vi.advanceTimersByTimeAsync(6_000);
    store.put({ [KEY]: "200" });
    store.latencyMs = latencyMs;
    const outcome = outcomeOf(config.get(KEY));
    await vi.advanceTimersByTimeAsync(latencyMs);
    return outcome;
  }

  it("returns the fresh value when the store answers inside the deadline", async () => {
    expect(await readExpired(999)).toMatchObject({ value: "200" });
  });

  it("throws on a breach and never returns the cached value", async () => {
    const outcome = await readExpired(30_000);

    expect(outcome.value).toBeUndefined();
    expect(outcome.error).toBeInstanceOf(SourceUnavailableError);
  });

  it("would return the expired value if a breach served stale", async () => {
    expect(await readExpired(30_000, true)).toMatchObject({ value: "100" });
  });
});

describe("a coherent group re-read", () => {
  const GROUP = ["db.host", "db.password"];

  function groupStore(latencyMs: number) {
    const store = new VersionedStore({
      seed: { "db.host": "host", "db.password": "password" },
      maxReadBatch: 1,
    });
    store.latencyMs = latencyMs;
    return store;
  }

  async function readGroup(store: VersionedStore) {
    const config = bind(store, { maxStalenessMs: 5_000, readTimeoutMs: 1_000 });
    const outcome = outcomeOf(config.readGroup(GROUP));
    await vi.advanceTimersByTimeAsync(30_000);
    return outcome;
  }

  it("fails on attempt 1 with SourceUnavailableError when the store is slow", async () => {
    const store = groupStore(30_000);

    const { at, error } = await readGroup(store);

    expect(error).toBeInstanceOf(SourceUnavailableError);
    expect(at).toBe(1_000);
    expect(store.reads).toHaveLength(1);
  });

  it("fails with CoherenceError when the store is fast and keeps moving", async () => {
    const store = groupStore(10);
    store.afterRead = () => store.put({ "db.host": "moved", "db.password": "moved" });

    const { error } = await readGroup(store);

    expect(error).toBeInstanceOf(CoherenceError);
    expect(store.reads).toHaveLength(12);
  });
});

describe("boot", () => {
  // Test inputs that give the published timings, not library defaults.
  const BOUNDED_RETRY = {
    maxStalenessMs: 5_000,
    readTimeoutMs: 750,
    readyTimeoutMs: 5_000,
    backoffMs: 250,
  };

  async function boot(options: DeadlineOptions, outageMs: number) {
    const store = storeWith(0);
    store.unreachableUntil = outageMs;
    const outcome = outcomeOf(bind(store, options).ready([KEY]));
    await vi.advanceTimersByTimeAsync(30_000);
    return { store, ...(await outcome) };
  }

  it("dies on a 300 ms outage when fail-fast", async () => {
    const { error, store } = await boot({ ...BOUNDED_RETRY, readyTimeoutMs: 0 }, 300);

    expect(error).toBeInstanceOf(SourceUnavailableError);
    expect(store.reads).toHaveLength(1);
  });

  it("is ready at 1,000 ms after a 300 ms outage with bounded retry", async () => {
    expect(await boot(BOUNDED_RETRY, 300)).toMatchObject({ at: 1_000, value: 2 });
  });

  it("fails at 4,750 ms after 4 attempts when the store stays down", async () => {
    const { at, error } = await boot(BOUNDED_RETRY, Infinity);

    expect(error).toBeInstanceOf(SourceUnavailableError);
    expect(error).toMatchObject({ attempts: 4 });
    expect(at).toBe(4_750);
  });
});
