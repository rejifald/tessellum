/// <reference types="node" />
/** The baked entry plus a dev check that reaches the descriptors by dynamic import. */
import { assertFresh } from "./assert-fresh";
import "./baked-entry";

if (process.env.NODE_ENV !== "production") {
  void import("./tesserae").then(assertFresh);
}
