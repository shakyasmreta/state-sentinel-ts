import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { resolveEngineBinary } from "./resolve-binary.js";
import { findFreePort, RpcClient } from "./rpc.js";

export interface EngineSpawnOptions {
  projectPath: string;
  /** Prefer engine TUI mode instead of serve RPC. */
  nativeTui?: boolean;
  /** Fixed RPC port; default = free port. */
  rpcPort?: number;
  apiKey?: string;
  authMode?: "mock" | "remote";
  modelPath?: string;
  dataDir?: string;
  extraEnv?: Record<string, string>;
  /** Pipe engine logs to parent stderr. */
  inheritStdio?: boolean;
}

export interface RunningEngine {
  process: ChildProcess;
  binary: string;
  rpcPort: number;
  rpc: RpcClient;
  projectPath: string;
  stop: () => Promise<void>;
}

export async function startEngine(opts: EngineSpawnOptions): Promise<RunningEngine> {
  const binary = resolveEngineBinary();
  const projectPath = path.resolve(opts.projectPath);
  const rpcPort = opts.rpcPort ?? (await findFreePort());

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...opts.extraEnv,
  };

  if (opts.apiKey) {
    env.STATE_SENTINEL_API_KEY = opts.apiKey;
  }
  if (opts.authMode) {
    env.STATE_SENTINEL_AUTH_MODE = opts.authMode;
  }
  if (opts.modelPath) {
    env.STATE_SENTINEL_MODEL = opts.modelPath;
  }
  if (opts.dataDir) {
    env.STATE_SENTINEL_DATA = opts.dataDir;
  }

  const args = opts.nativeTui
    ? ["tui", "--path", projectPath, "--rpc-port", String(rpcPort)]
    : ["serve", "--path", projectPath, "--rpc-port", String(rpcPort)];

  const child = spawn(binary, args, {
    env,
    stdio: opts.inheritStdio ? "inherit" : ["ignore", "pipe", "pipe"],
    detached: false,
  });

  if (!opts.inheritStdio) {
    child.stdout?.on("data", (d: Buffer) => {
      if (process.env.STATE_SENTINEL_DEBUG) {
        process.stderr.write(`[engine] ${d}`);
      }
    });
    child.stderr?.on("data", (d: Buffer) => {
      if (process.env.STATE_SENTINEL_DEBUG) {
        process.stderr.write(`[engine] ${d}`);
      }
    });
  }

  const rpc = RpcClient.forPort(rpcPort);

  // Wait for RPC unless pure native tui without health (still starts RPC if port set)
  if (!opts.nativeTui) {
    try {
      await rpc.waitUntilReady(45_000);
    } catch (e) {
      child.kill("SIGTERM");
      throw e;
    }
  } else {
    // brief grace for tui process to start
    await new Promise((r) => setTimeout(r, 500));
  }

  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;

    // Prefer graceful path: RPC remote-shutdown → engine seals DB → process exits.
    // Do NOT SIGTERM immediately (that races DEK seal).
    if (!opts.nativeTui) {
      try {
        await rpc.shutdown();
      } catch {
        /* engine may already be dead */
      }
    }

    const exited = await waitForExit(child, 20_000);
    if (!exited && !child.killed) {
      child.kill("SIGTERM");
      const exited2 = await waitForExit(child, 5_000);
      if (!exited2 && !child.killed) {
        child.kill("SIGKILL");
        await waitForExit(child, 2_000);
      }
    }
  };

  return {
    process: child,
    binary,
    rpcPort,
    rpc,
    projectPath,
    stop,
  };
}

/** One-shot: run engine init (auth + baseline). */
export async function runEngineInit(
  projectPath: string,
  envExtras: Record<string, string> = {},
): Promise<{ code: number; stdout: string; stderr: string }> {
  const binary = resolveEngineBinary();
  return new Promise((resolve) => {
    const child = spawn(binary, ["init", "--path", path.resolve(projectPath)], {
      env: { ...process.env, ...envExtras },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (d: Buffer) => {
      stdout += d.toString();
    });
    child.stderr?.on("data", (d: Buffer) => {
      stderr += d.toString();
    });
    child.on("exit", (code) => {
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

export function engineVersion(binary?: string): Promise<string> {
  const bin = binary ?? resolveEngineBinary();
  return new Promise((resolve, reject) => {
    const child = spawn(bin, ["version"], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout?.on("data", (d: Buffer) => {
      out += d.toString();
    });
    child.on("exit", (code) => {
      if (code === 0) resolve(out.trim());
      else reject(new Error(`version exit ${code}`));
    });
  });
}

function waitForExit(child: ChildProcess, timeoutMs: number): Promise<boolean> {
  if (child.exitCode !== null || child.killed) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(false), timeoutMs);
    child.once("exit", () => {
      clearTimeout(t);
      resolve(true);
    });
  });
}
