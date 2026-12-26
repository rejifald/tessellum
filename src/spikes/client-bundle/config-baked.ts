/**
 * Stand-in for what bake emits: the public values, a schema-free handle per tessera and the read
 * shim. It is hand-written and does not ship (ADR 0003).
 */

/** What client code passes to `unwrap`. `V` is phantom: it types the read and costs nothing. */
export interface Handle<V> {
  readonly key: string;
  readonly valueType?: V;
}

const values: Readonly<Record<string, unknown>> = {
  apiBaseUrl: "https://api.example.com",
  releaseChannel: "stable",
  sampleRatio: 0.1,
};

/** Reads a baked value by the handle's key. A real descriptor has a `key` too. */
export const config = {
  unwrap<V>(handle: Handle<V>): V {
    return values[handle.key] as V;
  },
};

/** Handle for the descriptor of the same name. */
export const apiBaseUrl: Handle<string> = { key: "apiBaseUrl" };

/** Handle for the descriptor of the same name. */
export const releaseChannel: Handle<"stable" | "beta"> = { key: "releaseChannel" };

/** Handle for the descriptor of the same name. */
export const sampleRatio: Handle<number> = { key: "sampleRatio" };
