#!/usr/bin/env node
/**
 * postinstall: resolve or hint how to get the Rust engine binary.
 * When platform packages are published, require them here.
 * Until then: no-op success if monorepo engine / STATE_SENTINEL_ENGINE exists.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const platform = process.platform;
const arch = process.arch;
const binaryName =
  platform === "win32" ? "state-sentinel-engine.exe" : "state-sentinel-engine";

const map = {
  "darwin-arm64": "state-sentinel-darwin-arm64",
  "darwin-x64": "state-sentinel-darwin-x64",
  "linux-x64": "state-sentinel-linux-x64",
  "linux-arm64": "state-sentinel-linux-arm64",
  "win32-x64": "state-sentinel-win32-x64",
};
const pkgName = map[`${platform}-${arch}`];

function exists(p) {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
}

// 1) env
if (process.env.STATE_SENTINEL_ENGINE && exists(process.env.STATE_SENTINEL_ENGINE)) {
  console.log(`[state-sentinel] engine via STATE_SENTINEL_ENGINE`);
  process.exit(0);
}

// 2) optional platform package
if (pkgName) {
  try {
    const pkgJson = require.resolve(`${pkgName}/package.json`);
    const bin = path.join(path.dirname(pkgJson), "bin", binaryName);
    if (exists(bin)) {
      console.log(`[state-sentinel] engine from ${pkgName}`);
      process.exit(0);
    }
  } catch {
    // not installed
  }
}

// 3) monorepo dev binary
const roots = [
  path.resolve(__dirname, "../../state-mg-en"),
  path.resolve(process.cwd(), "../state-mg-en"),
];
for (const root of roots) {
  for (const profile of ["release", "debug"]) {
    const bin = path.join(root, "target", profile, binaryName);
    if (exists(bin)) {
      console.log(`[state-sentinel] dev engine: ${bin}`);
      process.exit(0);
    }
  }
}

console.log(
  [
    `[state-sentinel] note: native engine binary not found for ${platform}-${arch}.`,
    `  Dev:  cd state-mg-en && cargo build -p ss-cli --release`,
    `  Or:   export STATE_SENTINEL_ENGINE=/path/to/${binaryName}`,
    `  Prod: platform npm package ${pkgName || "(unsupported arch)"} when published.`,
  ].join("\n"),
);
// Do not fail install — CLI still useful for doctor/version messaging
process.exit(0);
