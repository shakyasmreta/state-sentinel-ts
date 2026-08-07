import { test } from "node:test";
import assert from "node:assert/strict";
import { detectPlatform } from "../src/platform.ts";
import { resolveEngineBinary } from "../src/resolve-binary.ts";

test("detectPlatform returns arch package name", () => {
  const p = detectPlatform();
  assert.ok(p.packageName.includes("state-sentinel-"));
  assert.ok(p.binaryName.includes("state-sentinel-engine"));
});

test("resolveEngineBinary finds monorepo engine or throws clearly", () => {
  try {
    const bin = resolveEngineBinary();
    assert.ok(bin.length > 0);
    assert.match(bin, /state-sentinel-engine/);
  } catch (e) {
    assert.match(String(e), /Could not find engine binary/);
  }
});
