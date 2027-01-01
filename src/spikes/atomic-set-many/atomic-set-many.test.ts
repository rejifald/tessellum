/** ADR 0006's results, on the `setMany` model. */
import { describe, expect, it } from "vitest";
import {
  AtomicBatchTooLargeError,
  setMany,
  VersionedStore,
  type Write,
  WriteConflictError,
} from "./set-many-model";

const DISCRIMINANT = "pay.provider";
const BRANCH = [
  "pay.adyen.apiKey",
  "pay.adyen.merchant",
  "pay.adyen.region",
  "pay.adyen.webhookSecret",
];
// The discriminant comes first, so only core's ordering can put it last.
const FLIP: Write[] = [DISCRIMINANT, ...BRANCH].map((key) => ({
  key,
  value: key === DISCRIMINANT ? "adyen" : "set",
}));
const BEFORE = { [DISCRIMINANT]: "stripe" };

function smallStore() {
  return new VersionedStore({ seed: BEFORE, maxWriteBatch: 3 });
}

/** The values an active `adyen` branch lacks: any entry here poisons the next read. */
function missingFromActiveBranch(store: VersionedStore): string[] {
  const values = store.values();
  return values[DISCRIMINANT] === "adyen" ? BRANCH.filter((key) => !(key in values)) : [];
}

const batchSizes = (store: VersionedStore) => store.writes.map((batch) => batch.length);

describe("an atomic setMany of 5 entries at maxWriteBatch 3", () => {
  it("is torn by a crash between two transactions when chunked naively", async () => {
    const store = smallStore();
    store.crashOnWrite = 2;

    await expect(setMany(store, FLIP, { splitOversized: true })).rejects.toThrow("crash");

    expect(batchSizes(store)).toEqual([3, 2]);
    expect(store.values()[DISCRIMINANT]).toBe("adyen");
    expect(missingFromActiveBranch(store)).toEqual(["pay.adyen.region", "pay.adyen.webhookSecret"]);
  });

  it("is refused with no write() call and an unchanged store", async () => {
    const store = smallStore();

    await expect(setMany(store, FLIP)).rejects.toThrow(AtomicBatchTooLargeError);

    expect(store.writes).toEqual([]);
    expect(store.values()).toEqual(BEFORE);
  });
});

describe("an atomic setMany within the limit", () => {
  const entries = FLIP.slice(0, 3);

  it("is one write()", async () => {
    const store = smallStore();

    await setMany(store, entries);

    expect(batchSizes(store)).toEqual([3]);
  });

  // Every position: a store that applies entries in order tears only on a later miss.
  it.each([0, 1, 2])("persists nothing when entry %i misses its compare-and-set", async (miss) => {
    const store = smallStore();
    const stale = entries.map((entry, index) =>
      index === miss ? { ...entry, ifVersion: 7 } : entry,
    );

    await expect(setMany(store, stale)).rejects.toThrow(WriteConflictError);

    expect(batchSizes(store)).toEqual([3]);
    expect(store.values()).toEqual(BEFORE);
  });
});

describe("setMany with allowNonAtomic", () => {
  const options = { allowNonAtomic: true, discriminantKey: DISCRIMINANT };

  it("writes single entries, the discriminant last", async () => {
    const store = smallStore();

    await setMany(store, FLIP, options);

    expect(store.writes.map((batch) => batch.map(({ key }) => key))).toEqual(
      [...BRANCH, DISCRIMINANT].map((key) => [key]),
    );
  });

  it.each(FLIP.map((_, index) => index + 1))(
    "leaves no active branch with missing values after a crash at write %i",
    async (step) => {
      const store = smallStore();
      store.crashOnWrite = step;

      await expect(setMany(store, FLIP, options)).rejects.toThrow("crash");

      expect(missingFromActiveBranch(store)).toEqual([]);
    },
  );
});
