/** ADR 0007, runtime results (a) to (e), on two module instances of the identity core. */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";

type IdentityCore = typeof import("./identity-core");

async function loadInstall(): Promise<IdentityCore> {
  vi.resetModules();
  return import("./identity-core");
}

let copyA: IdentityCore;
let copyB: IdentityCore;

beforeAll(async () => {
  copyA = await loadInstall();
  copyB = await loadInstall();
});

const upToTen = z.number().min(0).max(10);
const upToFive = z.number().min(0).max(5);

function retries(copy: IdentityCore, fallback = 3, schema = upToTen) {
  return new copy.Tessera("retries", fallback, schema);
}

describe("two installs of the identity core", () => {
  it("are separate module instances", () => {
    expect(copyB).not.toBe(copyA);
    expect(copyB.Tessera).not.toBe(copyA.Tessera);
  });

  it("detect each other's tesserae by brand while instanceof fails", () => {
    const fromB = retries(copyB);

    expect(copyA.isTessera(fromB)).toBe(true);
    expect(fromB instanceof copyA.Tessera).toBe(false);
    expect(copyA.bind([fromB], { retries: 4 }).unwrap(fromB)).toBe(4);
  });

  it("do not mistake a plain object for a tessera", () => {
    expect(copyA.isTessera({ key: "retries" })).toBe(false);
  });

  it("resolve a value bound by copy A and read with copy B", () => {
    const binding = copyA.bind([retries(copyA)], { retries: 8 });

    expect(binding.unwrap(retries(copyB))).toBe(8);
  });

  it("re-validate a fallback read with the caller's schema", () => {
    const binding = copyA.bind([retries(copyA)], { retries: 8 });

    expect(binding.unwrap(retries(copyA))).toBe(8);
    expect(() => binding.unwrap(retries(copyB, 3, upToFive))).toThrow(copyA.ValidationError);
  });

  it("read a value valid for both schemas through either copy", () => {
    const binding = copyA.bind([retries(copyA)], { retries: 4 });

    expect(binding.unwrap(retries(copyA))).toBe(4);
    expect(binding.unwrap(retries(copyB, 3, upToFive))).toBe(4);
  });

  it("throw DescriptorMismatchError when a default drifts under one key", () => {
    const binding = copyA.bind([retries(copyA, 3)], {});

    expect(() => binding.unwrap(retries(copyB, 5))).toThrow(copyA.DescriptorMismatchError);
  });

  describe("with every hash colliding", () => {
    const collide = () => "same";
    const bindBoth = () =>
      copyA.bind(
        [new copyA.Tessera("timeout", 1, upToTen), retries(copyA)],
        { timeout: 2, retries: 4 },
        collide,
      );

    it("still refuse an unequal descriptor", () => {
      expect(() => bindBoth().unwrap(retries(copyB, 5))).toThrow(copyA.DescriptorMismatchError);
    });

    it("still resolve an equal copy to its own value", () => {
      expect(bindBoth().unwrap(retries(copyB))).toBe(4);
    });
  });
});
