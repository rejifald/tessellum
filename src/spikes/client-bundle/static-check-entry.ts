/// <reference types="node" />
/** The trap: the same dev check, with the descriptors imported statically. */
import { assertFresh } from "./assert-fresh";
import "./baked-entry";
import * as tesserae from "./tesserae";

if (process.env.NODE_ENV !== "production") {
  assertFresh(tesserae);
}
