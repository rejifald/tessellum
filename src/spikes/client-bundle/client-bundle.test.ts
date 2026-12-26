/// <reference types="node" />
/**
 * ADR 0003's bundle measurement: the baked client path ships no validator, a static descriptor
 * import does. Sizes are printed with the versions they hold for, not pinned.
 */
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { gzipSync } from "node:zlib";
import { build, version as esbuildVersion, type BuildOptions, type Metafile } from "esbuild";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** Strings only the validator puts in a bundle. */
const MARKERS = ["ZodError", "invalid_type", "too_small"];
/** The published "~0.4 KB" claim plus headroom. */
const BAKED_GZIP_CEILING_BYTES = 500;

const { version: zodVersion } = createRequire(import.meta.url)("zod/package.json") as {
  version: string;
};

interface Chunk {
  path: string;
  code: string;
}

/** A bundle held in memory: what loads with the entry, and what loads later. */
interface Bundle {
  entry: Chunk[];
  lazy: Chunk[];
}

function markersIn(chunks: Chunk[]): string[] {
  return MARKERS.filter((marker) => chunks.some(({ code }) => code.includes(marker)));
}

/** The entry's chunk and every chunk it imports statically. */
function eagerPaths(outputs: Metafile["outputs"], entryName: string): Set<string> {
  const paths = new Set(
    Object.keys(outputs).filter((path) => outputs[path]?.entryPoint?.endsWith(entryName)),
  );
  for (const path of paths) {
    for (const imported of outputs[path]?.imports ?? []) {
      if (imported.kind === "import-statement") paths.add(imported.path);
    }
  }
  return paths;
}

async function bundle(entryName: string, options: BuildOptions = {}): Promise<Bundle> {
  const { outputFiles, metafile } = await build({
    entryPoints: [fileURLToPath(new URL(entryName, import.meta.url))],
    absWorkingDir: fileURLToPath(new URL(".", import.meta.url)),
    bundle: true,
    minify: true,
    outdir: "out",
    ...options,
    metafile: true,
    write: false,
  });
  const eager = eagerPaths(metafile.outputs, entryName);
  const result: Bundle = { entry: [], lazy: [] };
  for (const { path, text } of outputFiles) {
    const relative = Object.keys(metafile.outputs).find((output) => path.endsWith(`/${output}`));
    if (relative === undefined) throw new Error(`no metadata for ${path}`);
    (eager.has(relative) ? result.entry : result.lazy).push({ path: relative, code: text });
  }
  return result;
}

const nodeEnv = (value: string): BuildOptions => ({
  define: { "process.env.NODE_ENV": JSON.stringify(value) },
});

function gzipBytes(chunks: Chunk[]): number {
  return chunks.reduce((total, { code }) => total + gzipSync(code, { level: 9 }).length, 0);
}

function sizeRow(entry: string, chunks: Chunk[]) {
  return {
    entry,
    "minified bytes": chunks.reduce((total, { code }) => total + Buffer.byteLength(code), 0),
    "gzip bytes": gzipBytes(chunks),
    "zod present": markersIn(chunks).length > 0,
    esbuild: esbuildVersion,
    zod: zodVersion,
  };
}

/** Runs a single-file bundle in a fresh context and returns what it logs. */
function printedBy({ entry }: Bundle): unknown[][] {
  const [chunk, ...rest] = entry;
  if (chunk === undefined || rest.length > 0) throw new Error("expected one chunk");
  const printed: unknown[][] = [];
  runInNewContext(chunk.code, {
    console: { log: (...line: unknown[]) => printed.push(line) },
  });
  return printed;
}

let baked: Bundle;
let descriptor: Bundle;
let dynamicProduction: Bundle;
let staticProduction: Bundle;
let dynamicDevelopment: Bundle;

beforeAll(async () => {
  [baked, descriptor, dynamicProduction, staticProduction, dynamicDevelopment] = await Promise.all([
    bundle("baked-entry.ts"),
    bundle("descriptor-entry.ts"),
    bundle("dynamic-check-entry.ts", nodeEnv("production")),
    bundle("static-check-entry.ts", nodeEnv("production")),
    bundle("dynamic-check-entry.ts", {
      ...nodeEnv("development"),
      format: "esm",
      splitting: true,
    }),
  ]);
});

afterAll(() => {
  console.table([
    sizeRow("baked handles", baked.entry),
    sizeRow("real descriptor", descriptor.entry),
    sizeRow("dynamic import, production", dynamicProduction.entry),
    sizeRow("static import, production", staticProduction.entry),
    sizeRow("dynamic import, development: entry", dynamicDevelopment.entry),
    sizeRow("dynamic import, development: lazy", dynamicDevelopment.lazy),
  ]);
});

describe("the client bundle", () => {
  it("ships no validator, under 500 B gzip, with baked handles", () => {
    expect(markersIn(baked.entry)).toEqual([]);
    expect(gzipBytes(baked.entry)).toBeLessThan(BAKED_GZIP_CEILING_BYTES);
  });

  it("ships the validator when it imports the real descriptors", () => {
    expect(markersIn(descriptor.entry)).toEqual(MARKERS);
  });

  it("prints the same output from baked handles and real descriptors", () => {
    expect(printedBy(baked)).toEqual([["https://api.example.com", "stable", 0.1]]);
    expect(printedBy(descriptor)).toEqual(printedBy(baked));
  });

  it("strips a dynamically imported dev check from production", () => {
    expect(markersIn([...dynamicProduction.entry, ...dynamicProduction.lazy])).toEqual([]);
    // An emptied bundle would hold no marker either.
    expect(printedBy(dynamicProduction)).toEqual(printedBy(baked));
  });

  it("keeps the validator in production when the dev check imports statically", () => {
    expect(markersIn(staticProduction.entry)).toEqual(MARKERS);
  });

  it("splits the validator into a lazy chunk in development", () => {
    expect(markersIn(dynamicDevelopment.entry)).toEqual([]);
    expect(markersIn(dynamicDevelopment.lazy)).toEqual(MARKERS);
  });
});
