/**
 * Full e2e: TS wrapper → Rust engine every major surface.
 * Run: node test/e2e-full.mjs
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const require = createRequire(import.meta.url);

// Import built dist
const { resolveEngineBinary } = await import(path.join(ROOT, "dist/resolve-binary.js"));
const { startEngine, runEngineInit, engineVersion } = await import(
  path.join(ROOT, "dist/engine.js")
);
const { detectPlatform } = await import(path.join(ROOT, "dist/platform.js"));
const { RpcClient } = await import(path.join(ROOT, "dist/rpc.js"));

const results = [];
function ok(name, detail = "") {
  results.push({ name, pass: true, detail });
  console.log(`  ✓ ${name}${detail ? " — " + detail : ""}`);
}
function fail(name, err) {
  results.push({ name, pass: false, detail: String(err) });
  console.error(`  ✗ ${name} — ${err}`);
}
async function check(name, fn) {
  try {
    const detail = await fn();
    ok(name, typeof detail === "string" ? detail : "");
  } catch (e) {
    fail(name, e?.stack || e);
  }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ss-e2e-"));
const project = path.join(tmp, "proj");
const dataDir = path.join(tmp, "data");
fs.mkdirSync(path.join(project, "src"), { recursive: true });
fs.writeFileSync(path.join(project, "src", "app.ts"), "export const v = 1;\n");
fs.writeFileSync(path.join(project, "README.md"), "# e2e project\n");

process.env.STATE_SENTINEL_API_KEY = "e2e-dev-key";
process.env.STATE_SENTINEL_AUTH_MODE = "mock";
process.env.STATE_SENTINEL_DATA = dataDir;

// Optional MiniLM if present
const modelCandidates = [
  path.resolve(ROOT, "../state-mg-en/models/all-MiniLM-L6-v2"),
  path.resolve(process.cwd(), "state-mg-en/models/all-MiniLM-L6-v2"),
];
const model = modelCandidates.find((p) => fs.existsSync(p));
if (model) {
  process.env.STATE_SENTINEL_MODEL = model;
  console.log("Using MiniLM:", model);
} else {
  console.log("No MiniLM model — hashing embedder fallback");
}

console.log("\n=== E2E State Sentinel TS ↔ Engine ===\n");
console.log("tmp:", tmp);

// --- 1. Platform / binary ---
await check("detectPlatform", () => {
  const p = detectPlatform();
  assert.ok(p.binaryName.includes("state-sentinel-engine"));
  return `${p.platform}-${p.arch}`;
});

let binary;
await check("resolveEngineBinary", () => {
  binary = resolveEngineBinary();
  assert.ok(fs.existsSync(binary), "binary missing: " + binary);
  return binary;
});

await check("engineVersion", async () => {
  const v = await engineVersion(binary);
  assert.match(v, /state-sentinel-engine/);
  return v;
});

// --- 2. Auth fail-closed via engine init (missing key) ---
await check("auth fail-closed exit 2", async () => {
  // Must not inherit STATE_SENTINEL_API_KEY from parent env
  const code = await new Promise((resolve) => {
    const c = spawn(binary, ["init", "--path", project], {
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        STATE_SENTINEL_AUTH_MODE: "mock",
        STATE_SENTINEL_DATA: dataDir + "-authfail",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    c.on("exit", (code) => resolve(code ?? 1));
  });
  assert.equal(code, 2, `expected exit 2 got ${code}`);
  return `exit=${code}`;
});

// --- 3. Init via wrapper helper ---
await check("runEngineInit baseline", async () => {
  const r = await runEngineInit(project, {
    STATE_SENTINEL_API_KEY: "e2e-dev-key",
    STATE_SENTINEL_AUTH_MODE: "mock",
    STATE_SENTINEL_DATA: dataDir,
  });
  assert.equal(r.code, 0, r.stderr || r.stdout);
  assert.match(r.stderr + r.stdout, /auth ok|baseline/i);
  return (r.stderr + r.stdout).trim().split("\n").slice(-2).join(" | ");
});

// --- 4. Start engine via TS wrapper ---
let eng;
await check("startEngine serve + wait health", async () => {
  eng = await startEngine({
    projectPath: project,
    apiKey: "e2e-dev-key",
    authMode: "mock",
    dataDir,
    modelPath: model,
  });
  assert.ok(eng.rpcPort > 0);
  const h = await eng.rpc.health();
  assert.equal(h.ok, true);
  assert.ok(h.engine_version);
  assert.ok(h.session_id.startsWith("sess:"));
  return `port=${eng.rpcPort} session=${h.session_id}`;
});

// --- 5. Health / snapshot empty-ish ---
await check("GET snapshot initial", async () => {
  const s = await eng.rpc.snapshot();
  assert.ok(s.session_id);
  assert.ok(Array.isArray(s.timeline));
  assert.equal(typeof s.composite, "number");
  assert.ok(["green", "yellow", "red"].includes(s.band));
  return `band=${s.band} timeline=${s.timeline.length}`;
});

// --- 6. Intent evolution ---
await check("POST intent #1 SUPERSEDES", async () => {
  const r = await eng.rpc.postIntent("fix login button alignment in UI");
  assert.equal(r.intent_accepted, true);
  const s = await eng.rpc.snapshot();
  assert.ok(s.intent_chain_len >= 1, `chain=${s.intent_chain_len}`);
  assert.ok(s.intent_active?.text_preview?.toLowerCase().includes("login"));
  return `chain=${s.intent_chain_len}`;
});

await check("POST intent #2 SUPERSEDES evolution", async () => {
  const r = await eng.rpc.postIntent("also rate-limit auth endpoints");
  assert.equal(r.intent_accepted, true);
  const s = await eng.rpc.snapshot();
  assert.ok(s.intent_chain_len >= 2, `chain=${s.intent_chain_len}`);
  assert.ok(
    s.intent_active?.text_preview?.toLowerCase().includes("rate") ||
      s.intent_active?.text_preview?.toLowerCase().includes("auth"),
  );
  return `chain=${s.intent_chain_len} active=${s.intent_active?.text_preview}`;
});

await check("POST intent REFINES", async () => {
  const before = (await eng.rpc.health()).intent_chain_len;
  await eng.rpc.postIntent("tighten rate limits for /api/login", "refines");
  const s = await eng.rpc.snapshot();
  assert.ok(s.intent_chain_len >= before + 1 || s.intent_chain_len >= 3);
  return `chain=${s.intent_chain_len}`;
});

// --- 7. File change observation ---
await check("FS settle + hash → file_count_touched", async () => {
  const target = path.join(project, "src", "app.ts");
  fs.writeFileSync(target, "export const v = 2; // login button fix\n");
  let last = null;
  for (let i = 0; i < 50; i++) {
    await new Promise((r) => setTimeout(r, 150));
    last = await eng.rpc.snapshot();
    if (last.file_count_touched >= 1) {
      return `touched=${last.file_count_touched} composite=${last.composite.toFixed(3)} band=${last.band}`;
    }
  }
  // also create a new file
  fs.writeFileSync(path.join(project, "src", "new.ts"), "export const n = 1;\n");
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 150));
    last = await eng.rpc.snapshot();
    if (last.file_count_touched >= 1) {
      return `touched=${last.file_count_touched} (after new file)`;
    }
  }
  throw new Error(
    `file_count_touched still ${last?.file_count_touched}; timeline=${JSON.stringify(last?.timeline?.slice(-3))}`,
  );
});

// --- 8. Score fields present after activity ---
await check("score composite/band after intent+files", async () => {
  const s = await eng.rpc.snapshot();
  assert.equal(typeof s.composite, "number");
  assert.ok(s.composite >= 0 && s.composite <= 1);
  assert.ok(["green", "yellow", "red"].includes(s.band));
  assert.ok(s.timeline.some((t) => t.kind === "intent" || t.kind === "file_changed"));
  return `composite=${s.composite.toFixed(3)} band=${s.band} events=${s.timeline.length}`;
});

// --- 9. UDS intent ---
await check("UDS intent JSONL", async () => {
  const socks = [];
  function walk(d) {
    if (!fs.existsSync(d)) return;
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (ent.name === "intent.sock") socks.push(p);
    }
  }
  walk(dataDir);
  assert.ok(socks.length >= 1, "no intent.sock under data dir");
  const net = await import("node:net");
  const before = (await eng.rpc.health()).intent_chain_len;
  await new Promise((resolve, reject) => {
    const s = net.createConnection(socks[0]);
    s.on("connect", () => {
      s.write(JSON.stringify({ text: "uds intent from e2e", relation: "supersedes" }) + "\n");
      s.end();
    });
    s.on("close", resolve);
    s.on("error", reject);
  });
  let chain = before;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 100));
    chain = (await eng.rpc.health()).intent_chain_len;
    if (chain > before) break;
  }
  assert.ok(chain > before, `UDS intent not applied chain=${chain} before=${before}`);
  return `sock=${socks[0]} chain ${before}→${chain}`;
});

// --- 10. Health still ok ---
await check("health still ok after load", async () => {
  const h = await eng.rpc.health();
  assert.equal(h.ok, true);
  assert.ok(h.intent_chain_len >= 3);
  return JSON.stringify(h);
});

// --- 11. Graceful stop + seal ---
await check("stop engine + DEK seal artifacts", async () => {
  await eng.stop();
  // wait for seal
  await new Promise((r) => setTimeout(r, 1500));
  const files = [];
  function walk(d) {
    if (!fs.existsSync(d)) return;
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) walk(p);
      else files.push(p);
    }
  }
  walk(dataDir);
  const sealedDb = files.filter((f) => f.endsWith("state.db.sealed"));
  const plainDb = files.filter((f) => f.endsWith("state.db") && !f.endsWith(".sealed"));
  const lance = files.filter((f) => f.includes(`${path.sep}lance${path.sep}`) && f.endsWith(".sealed"));
  assert.ok(sealedDb.length >= 1, `no state.db.sealed in ${files.join(",")}`);
  assert.equal(plainDb.length, 0, `plaintext state.db still present: ${plainDb}`);
  assert.ok(lance.length >= 1, `no lance sealed vectors: ${files.join(",")}`);
  return `sealed_db=${sealedDb.length} lance_sealed=${lance.length} files=${files.length}`;
});

// --- 12. CLI entrypoints (subprocess) ---
await check("CLI version via dist/cli.js", async () => {
  const out = await new Promise((resolve, reject) => {
    const c = spawn(process.execPath, [path.join(ROOT, "dist/cli.js"), "version"], {
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let o = "";
    c.stdout.on("data", (d) => (o += d));
    c.stderr.on("data", (d) => (o += d));
    c.on("exit", (code) => (code === 0 ? resolve(o) : reject(new Error(o || `exit ${code}`))));
  });
  assert.match(out, /state-sentinel/);
  assert.match(out, /engine/i);
  return out.trim().split("\n").slice(0, 3).join(" | ");
});

await check("CLI doctor", async () => {
  const out = await new Promise((resolve, reject) => {
    const c = spawn(process.execPath, [path.join(ROOT, "dist/cli.js"), "doctor"], {
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let o = "";
    c.stdout.on("data", (d) => (o += d));
    c.stderr.on("data", (d) => (o += d));
    c.on("exit", (code) => (code === 0 ? resolve(o) : reject(new Error(o || `exit ${code}`))));
  });
  assert.match(out, /engine binary/);
  return "ok";
});

// --- summary ---
console.log("\n=== Summary ===\n");
const passed = results.filter((r) => r.pass).length;
const failed = results.filter((r) => !r.pass);
console.log(`${passed}/${results.length} checks passed`);
if (failed.length) {
  console.log("\nFailures:");
  for (const f of failed) console.log(` - ${f.name}: ${f.detail}`);
  process.exit(1);
}
console.log("\nALL E2E CHECKS PASSED");
process.exit(0);
