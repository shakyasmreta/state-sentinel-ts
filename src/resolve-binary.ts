import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { detectPlatform } from "./platform.js";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

export class BinaryNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BinaryNotFoundError";
  }
}

/**
 * Resolve path to the Rust engine binary.
 * Order:
 * 1. STATE_SENTINEL_ENGINE env
 * 2. optionalDependency platform package
 * 3. monorepo local build: ../state-mg-en/target/{release,debug}/...
 * 4. PATH lookup (state-sentinel-engine)
 */
export function resolveEngineBinary(): string {
  const envPath = process.env.STATE_SENTINEL_ENGINE?.trim();
  if (envPath && fs.existsSync(envPath)) {
    return path.resolve(envPath);
  }

  const plat = detectPlatform();

  // optionalDependencies (when published)
  try {
    const pkgJson = require.resolve(`${plat.packageName}/package.json`);
    const pkgDir = path.dirname(pkgJson);
    const candidate = path.join(pkgDir, "bin", plat.binaryName);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  } catch {
    // package not installed
  }

  // monorepo sibling (dev)
  const monorepoRoots = [
    path.resolve(__dirname, "../../state-mg-en"),
    path.resolve(process.cwd(), "../state-mg-en"),
    path.resolve(process.cwd(), "state-mg-en"),
  ];
  for (const root of monorepoRoots) {
    for (const profile of ["release", "debug"] as const) {
      const candidate = path.join(
        root,
        "target",
        profile,
        plat.binaryName,
      );
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
  }

  // PATH
  const pathEnv = process.env.PATH ?? "";
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, plat.binaryName);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  throw new BinaryNotFoundError(
    [
      `Could not find engine binary "${plat.binaryName}" for ${plat.platform}-${plat.arch}.`,
      "",
      "Options:",
      "  1. Build the engine:  cd state-mg-en && cargo build -p ss-cli --release",
      "  2. Point to it:       export STATE_SENTINEL_ENGINE=/path/to/state-sentinel-engine",
      "  3. Install platform package when published (postinstall).",
      "",
      `Expected optional package: ${plat.packageName}`,
    ].join("\n"),
  );
}
