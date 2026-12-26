/** The dev-only check: every baked value must still pass its descriptor's schema. */
import { config } from "./config-baked";
import type * as tesserae from "./tesserae";

/**
 * @throws {Error} when a schema rejects its baked value.
 */
export function assertFresh(descriptors: typeof tesserae): void {
  for (const { key, schema } of Object.values(descriptors)) {
    if (!schema.safeParse(config.unwrap({ key })).success) {
      throw new Error(`stale bake: "${key}", re-bake`);
    }
  }
}
