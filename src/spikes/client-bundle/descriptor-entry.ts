/// <reference types="node" />
/** Client entry that uses the real descriptors as `unwrap` keys, as the guide once did. */
import { config } from "./config-baked";
import { apiBaseUrl, releaseChannel, sampleRatio } from "./tesserae";

console.log(config.unwrap(apiBaseUrl), config.unwrap(releaseChannel), config.unwrap(sampleRatio));
