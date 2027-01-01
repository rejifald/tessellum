/**
 * The library's core runs in browsers and on edge runtimes, so Node's globals must not type-check
 * in its source (principles.md P5). Compiled by `pnpm typecheck` and never run: if a file in this
 * program pulls in Node's types, an unused `@ts-expect-error` fails it.
 */
export function readsNodeGlobals(): void {
  // @ts-expect-error -- `process` is a Node global
  void process;
  // @ts-expect-error -- `Buffer` is a Node global
  void Buffer;
}
