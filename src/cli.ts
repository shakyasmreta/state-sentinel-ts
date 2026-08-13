#!/usr/bin/env node
import { Command } from "commander";
import * as p from "@clack/prompts";
import pc from "picocolors";
import path from "node:path";
import fs from "node:fs";
import { engineVersion, runEngineInit, startEngine } from "./engine.js";
import { resolveEngineBinary, BinaryNotFoundError } from "./resolve-binary.js";
import { detectPlatform } from "./platform.js";
import type { UiSnapshot } from "./types.js";

const PKG_VERSION = "0.1.0";

function banner(): void {
  console.log(
    pc.cyan(pc.bold(" state-sentinel ")) +
      pc.dim(`v${PKG_VERSION} · TS shell + Rust engine`),
  );
}

function requireApiKey(): string | undefined {
  return process.env.STATE_SENTINEL_API_KEY?.trim() || undefined;
}

async function ensureApiKeyInteractive(): Promise<string> {
  const existing = requireApiKey();
  if (existing) return existing;
  const key = await p.password({
    message: "STATE_SENTINEL_API_KEY (mock: any non-empty; deny = denied)",
    validate: (v) => (v && v.trim() ? undefined : "API key required"),
  });
  if (p.isCancel(key)) {
    p.cancel("Cancelled.");
    process.exit(130);
  }
  process.env.STATE_SENTINEL_API_KEY = String(key).trim();
  return process.env.STATE_SENTINEL_API_KEY;
}

function formatSnapshotLine(s: UiSnapshot): string {
  const band =
    s.band === "green"
      ? pc.green(s.band)
      : s.band === "yellow"
        ? pc.yellow(s.band)
        : pc.red(s.band);
  const intent = s.intent_active?.text_preview?.slice(0, 48) ?? "(no intent)";
  const last = s.timeline?.length
    ? s.timeline[s.timeline.length - 1]
    : undefined;
  const lastBit = last
    ? pc.dim(` · ${last.kind}: ${String(last.summary).slice(0, 40)}`)
    : "";
  return (
    `${band} ${s.composite.toFixed(3)}  files=${s.file_count_touched}  ` +
    `intents=${s.intent_chain_len}  ${pc.dim(intent)}${lastBit}`
  );
}

/** Key that changes when the engine actually observed something new. */
function snapshotSig(s: UiSnapshot): string {
  const last = s.timeline?.length
    ? s.timeline[s.timeline.length - 1]
    : undefined;
  return [
    s.band,
    s.composite.toFixed(4),
    s.file_count_touched,
    s.intent_chain_len,
    s.updated_at,
    last?.ts ?? "",
    last?.summary ?? "",
  ].join("|");
}

async function main(): Promise<void> {
  const program = new Command();
  program
    .name("state-sentinel")
    .description(
      "Open-source shell for State Sentinel — spawns the Rust observation engine",
    )
    .version(PKG_VERSION);

  program
    .command("version")
    .description("Print CLI and engine versions")
    .action(async () => {
      banner();
      console.log(`cli:    state-sentinel ${PKG_VERSION}`);
      try {
        const bin = resolveEngineBinary();
        const eng = await engineVersion(bin);
        console.log(`engine: ${eng}`);
        console.log(pc.dim(`binary: ${bin}`));
      } catch (e) {
        console.log(pc.yellow(`engine: not found (${(e as Error).message.split("\n")[0]})`));
      }
      const plat = detectPlatform();
      console.log(pc.dim(`platform: ${plat.platform}-${plat.arch} → ${plat.packageName}`));
    });

  program
    .command("doctor")
    .description("Check binary resolution and environment")
    .action(async () => {
      banner();
      const plat = detectPlatform();
      console.log(`platform: ${plat.platform}-${plat.arch}`);
      try {
        const bin = resolveEngineBinary();
        console.log(pc.green(`engine binary: ${bin}`));
        console.log(pc.green(`engine: ${await engineVersion(bin)}`));
      } catch (e) {
        console.log(pc.red((e as Error).message));
        process.exitCode = 1;
      }
      console.log(
        `API key: ${requireApiKey() ? pc.green("set") : pc.yellow("not set")}`,
      );
      console.log(
        `auth mode: ${process.env.STATE_SENTINEL_AUTH_MODE ?? "remote (default)"}`,
      );
    });

  program
    .command("init")
    .description("Authenticate + baseline project (engine init)")
    .option("-p, --path <dir>", "project root", process.cwd())
    .option("--mock", "use mock auth (dev)", false)
    .action(async (opts: { path: string; mock: boolean }) => {
      banner();
      p.intro("Initialize State Sentinel");
      const projectPath = path.resolve(opts.path);
      if (!fs.existsSync(projectPath)) {
        p.cancel(`Path does not exist: ${projectPath}`);
        process.exit(3);
      }
      await ensureApiKeyInteractive();
      if (opts.mock) {
        process.env.STATE_SENTINEL_AUTH_MODE = "mock";
      }
      const s = p.spinner();
      s.start("Running engine init…");
      try {
        const result = await runEngineInit(projectPath, {
          STATE_SENTINEL_API_KEY: process.env.STATE_SENTINEL_API_KEY!,
          ...(process.env.STATE_SENTINEL_AUTH_MODE
            ? { STATE_SENTINEL_AUTH_MODE: process.env.STATE_SENTINEL_AUTH_MODE }
            : {}),
        });
        s.stop("Engine init finished");
        if (result.stderr) process.stderr.write(result.stderr);
        if (result.stdout) process.stdout.write(result.stdout);
        if (result.code === 2) {
          p.log.error("Auth failed (exit 2)");
          process.exit(2);
        }
        if (result.code !== 0) {
          p.log.error(`Init failed (exit ${result.code})`);
          process.exit(result.code);
        }
        p.outro(pc.green("Ready. Run: state-sentinel run"));
      } catch (e) {
        s.stop("Init failed");
        if (e instanceof BinaryNotFoundError) {
          console.error(e.message);
          process.exit(1);
        }
        throw e;
      }
    });

  program
    .command("run")
    .description(
      "Start engine control-tower TUI (default) or plain status line (--plain)",
    )
    .option("-p, --path <dir>", "project root", process.cwd())
    .option("--port <n>", "RPC port (default: ephemeral)", "")
    .option("--mock", "mock auth", false)
    .option(
      "--native-tui",
      "use engine ratatui TUI (default; kept for compatibility)",
      true,
    )
    .option(
      "--plain",
      "plain status-line mode (no full TUI; good for CI/logs)",
      false,
    )
    .action(
      async (opts: {
        path: string;
        port: string;
        mock: boolean;
        nativeTui: boolean;
        plain: boolean;
      }) => {
        banner();
        p.intro("State Sentinel run");
        const projectPath = path.resolve(opts.path);
        await ensureApiKeyInteractive();
        if (opts.mock) process.env.STATE_SENTINEL_AUTH_MODE = "mock";

        // Default product surface = native TUI; --plain keeps old status line.
        const useTui = !opts.plain;

        const s = p.spinner();
        s.start("Starting Rust engine…");
        let engine;
        try {
          engine = await startEngine({
            projectPath,
            rpcPort: opts.port ? Number(opts.port) : undefined,
            apiKey: process.env.STATE_SENTINEL_API_KEY,
            authMode: (process.env.STATE_SENTINEL_AUTH_MODE as "mock" | "remote") || undefined,
            modelPath: process.env.STATE_SENTINEL_MODEL,
            nativeTui: useTui,
            inheritStdio: useTui,
          });
          s.stop(
            useTui
              ? "Control-tower TUI started (q quit · i intent · ? help)"
              : `Engine ready on http://127.0.0.1:${engine.rpcPort}`,
          );
        } catch (e) {
          s.stop("Failed to start engine");
          if (e instanceof BinaryNotFoundError) {
            console.error(e.message);
            process.exit(1);
          }
          console.error(pc.red(String(e)));
          process.exit(1);
        }

        if (useTui) {
          await new Promise<void>((resolve) => {
            engine!.process.on("exit", () => resolve());
            process.on("SIGINT", async () => {
              await engine!.stop();
              resolve();
            });
          });
          p.outro("Stopped");
          return;
        }

        p.log.info(
          `RPC: ${pc.cyan(`http://127.0.0.1:${engine.rpcPort}`)}  ·  Ctrl+C to stop`,
        );
        p.log.info(
          "Observe-only: Sentinel will not block or rewrite agent edits — it scores drift.",
        );
        p.log.info(
          `POST intent (re-anchor goal): curl -X POST http://127.0.0.1:${engine.rpcPort}/v1/intent -H 'content-type: application/json' -d '{"text":"…"}'`,
        );
        p.log.info(
          "Status: new line on each real change; heartbeat ticks while idle (engine still alive).",
        );

        let stopped = false;
        const onSig = async () => {
          if (stopped) return;
          stopped = true;
          console.log("");
          const sp = p.spinner();
          sp.start("Stopping engine…");
          await engine!.stop();
          sp.stop("Engine stopped");
          p.outro("Bye");
          process.exit(0);
        };
        process.on("SIGINT", onSig);
        process.on("SIGTERM", onSig);

        // Live status: print a full line when the snapshot changes; otherwise a
        // small heartbeat so a stable band does not look "stuck/dead".
        let lastSig = "";
        let ticksSinceChange = 0;
        for (;;) {
          try {
            const snap = await engine.rpc.snapshot();
            const sig = snapshotSig(snap);
            const line = formatSnapshotLine(snap);
            if (sig !== lastSig) {
              if (lastSig !== "") process.stdout.write("\n");
              process.stdout.write(line);
              lastSig = sig;
              ticksSinceChange = 0;
            } else {
              ticksSinceChange += 1;
              // heartbeat every 5s of unchanged score
              if (ticksSinceChange % 5 === 0) {
                process.stdout.write(pc.dim(" ·"));
              }
            }
          } catch {
            process.stdout.write(`\n${pc.yellow("engine not responding…")}`);
            lastSig = "";
          }
          await new Promise((r) => setTimeout(r, 1000));
        }
      },
    );

  program
    .command("intent")
    .description("POST an intent to a running engine (evolution feedback)")
    .requiredOption("--port <n>", "RPC port")
    .argument("<text...>", "intent text")
    .option("--refines", "use REFINES instead of SUPERSEDES", false)
    .action(async (textParts: string[], opts: { port: string; refines: boolean }) => {
      const { RpcClient } = await import("./rpc.js");
      const rpc = RpcClient.forPort(Number(opts.port));
      const text = textParts.join(" ");
      const res = await rpc.postIntent(
        text,
        opts.refines ? "refines" : "supersedes",
      );
      console.log(JSON.stringify(res, null, 2));
      const snap = await rpc.snapshot();
      console.log(formatSnapshotLine(snap));
    });

  program
    .command("health")
    .description("GET /v1/health from a running engine")
    .requiredOption("--port <n>", "RPC port")
    .action(async (opts: { port: string }) => {
      const { RpcClient } = await import("./rpc.js");
      const h = await RpcClient.forPort(Number(opts.port)).health();
      console.log(JSON.stringify(h, null, 2));
    });

  await program.parseAsync(process.argv);
}

main().catch((e) => {
  console.error(pc.red(String(e?.stack || e)));
  process.exit(1);
});
