import path from "node:path";
import { defineConfig } from "vitest/config";

const testsDir = import.meta.dirname;

// The build module is a pure compiler (React tree -> generated files). No DOM, no
// Workers runtime — a plain node environment keeps this fast and isolated from the
// browser/worker pools the other projects spin up.
export default defineConfig({
  test: {
    name: "build",
    environment: "node",
    include: [path.join(testsDir, "**/*.test.ts")]
  }
});
