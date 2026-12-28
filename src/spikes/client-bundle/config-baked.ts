/**
 * Stand-in for what bake emits: the public values, a schema-free handle per tessera and the read
 * shim. It is hand-written and does not ship. It carries what ADR 0003 lists for a handle, so that
 * its size means something: the brand, the key, an identity hash and a phantom type.
 */

/** What `unwrap` needs. `V` is phantom: it types the read and costs nothing. */
export interface Handle<V> {
  readonly key: string;
  readonly valueType?: V;
}

/** A baked handle: everything about a tessera except its schema. */
export interface BakedHandle<V> extends Handle<V> {
  readonly $tessera: 1;
  readonly identity: string;
}

const values: Readonly<Record<string, unknown>> = {
  apiBaseUrl: "https://api.example.com",
  releaseChannel: "stable",
  sampleRatio: 0.1,
};

/** Reads a baked value by the handle's key. A real descriptor has a `key` too. */
export const config = {
  unwrap<V>(handle: Handle<V>): V {
    if (!Object.hasOwn(values, handle.key)) {
      throw new Error(`NotInScopeError: ${handle.key} is not in this baked client config`);
    }
    return values[handle.key] as V;
  },
};

// The identities are made up: only their length matters here.

/** Handle for the descriptor of the same name. */
export const apiBaseUrl: BakedHandle<string> = {
  $tessera: 1,
  key: "apiBaseUrl",
  identity: "tesserav1:xxh128:3f1c9a7e52d84b06a1e7c35d9b20f468",
};

/** Handle for the descriptor of the same name. */
export const releaseChannel: BakedHandle<"stable" | "beta"> = {
  $tessera: 1,
  key: "releaseChannel",
  identity: "tesserav1:xxh128:b85e02d6749fc13a6d0e8f2b47a59c1d",
};

/** Handle for the descriptor of the same name. */
export const sampleRatio: BakedHandle<number> = {
  $tessera: 1,
  key: "sampleRatio",
  identity: "tesserav1:xxh128:07d3e6b1f94a285ce2b7604d1a8f3c95",
};
