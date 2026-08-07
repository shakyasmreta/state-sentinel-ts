import type { PlatformKey } from "./types.js";

/** Map Node platform/arch → future optionalDependency package names. */
export function detectPlatform(): PlatformKey {
  const platform = process.platform;
  const arch = process.arch;
  const binaryName =
    platform === "win32" ? "state-sentinel-engine.exe" : "state-sentinel-engine";

  const key = `${platform}-${arch}`;
  const map: Record<string, string> = {
    "darwin-arm64": "state-sentinel-darwin-arm64",
    "darwin-x64": "state-sentinel-darwin-x64",
    "linux-x64": "state-sentinel-linux-x64",
    "linux-arm64": "state-sentinel-linux-arm64",
    "win32-x64": "state-sentinel-win32-x64",
  };

  const packageName = map[key] ?? `state-sentinel-${platform}-${arch}`;
  return { platform, arch, packageName, binaryName };
}

export function isSupportedPlatform(): boolean {
  const { packageName } = detectPlatform();
  return !packageName.includes("undefined") &&
    ["darwin", "linux", "win32"].includes(process.platform) &&
    ["x64", "arm64"].includes(process.arch);
}
