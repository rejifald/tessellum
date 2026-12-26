/// <reference types="node" />
/** Client entry that reads through baked handles only. */
import { apiBaseUrl, config, releaseChannel, sampleRatio } from "./config-baked";

console.log(config.unwrap(apiBaseUrl), config.unwrap(releaseChannel), config.unwrap(sampleRatio));
