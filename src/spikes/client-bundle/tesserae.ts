/** Stand-in for an app's `*.tesserae.ts`: three public descriptors, each with a live zod schema. */
import { z } from "zod";

/** Where the app's API lives. */
export const apiBaseUrl = {
  key: "apiBaseUrl",
  schema: z.url(),
};

/** Which release channel the app follows. */
export const releaseChannel = {
  key: "releaseChannel",
  schema: z.enum(["stable", "beta"]),
};

/** The share of sessions that are traced. */
export const sampleRatio = {
  key: "sampleRatio",
  schema: z.number().min(0).max(1),
};
