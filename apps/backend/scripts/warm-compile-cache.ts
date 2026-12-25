/**
 * Fills Node's on-disk compile cache (NODE_COMPILE_CACHE) at image build time.
 *
 * Loading the backend means compiling thousands of JavaScript files, on 0.5
 * vCPU, at every scale-from-zero wake. With the cache baked into the image,
 * Node reads the compiled code back instead. A stale or rejected entry is
 * recompiled silently, so the cache can never change behaviour.
 *
 * Only LOADS the modules: nothing is instantiated, no connection is opened.
 * Run by the Dockerfile, never at runtime.
 */
import { flushCompileCache, getCompileCacheDir } from "node:module";

if (!getCompileCacheDir()) {
  console.error("NODE_COMPILE_CACHE is not set: nothing to warm");
  process.exit(1);
}

// Same modules as src/main.ts, plus those Nest loads lazily at boot.
require("../src/app.module");
require("@nestjs/platform-express");
require("compression");
require("helmet");
require("../src/health/schema-state.util");

flushCompileCache();
// Some SDKs leave handles open once loaded.
process.exit(0);
