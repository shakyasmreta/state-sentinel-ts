import type { HealthResponse, IntentResponse, UiSnapshot } from "./types.js";

export class RpcClient {
  constructor(public readonly baseUrl: string) {}

  static forPort(port: number): RpcClient {
    return new RpcClient(`http://127.0.0.1:${port}`);
  }

  async health(timeoutMs = 2000): Promise<HealthResponse> {
    return this.getJson<HealthResponse>("/v1/health", timeoutMs);
  }

  async snapshot(timeoutMs = 5000): Promise<UiSnapshot> {
    return this.getJson<UiSnapshot>("/v1/snapshot", timeoutMs);
  }

  async postIntent(
    text: string,
    relation: "supersedes" | "refines" = "supersedes",
    opts?: { waitApplied?: boolean },
  ): Promise<IntentResponse> {
    const before = await this.health(2000).catch(() => null);
    const res = await fetch(`${this.baseUrl}/v1/intent`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, relation }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      throw new Error(`POST /v1/intent failed: HTTP ${res.status}`);
    }
    const body = (await res.json()) as IntentResponse;
    // Engine applies intent asynchronously on the DbWriter; optionally wait until chain grows.
    if (opts?.waitApplied !== false) {
      const target = (before?.intent_chain_len ?? 0) + 1;
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        try {
          const h = await this.health(1500);
          if (h.intent_chain_len >= target) break;
        } catch {
          /* retry */
        }
        await sleep(50);
      }
    }
    return body;
  }

  async shutdown(): Promise<void> {
    try {
      await fetch(`${this.baseUrl}/v1/shutdown`, {
        method: "POST",
        signal: AbortSignal.timeout(3000),
      });
    } catch {
      // engine may already be exiting
    }
  }

  /** Poll until health responds or timeout. */
  async waitUntilReady(timeoutMs = 30_000, intervalMs = 200): Promise<HealthResponse> {
    const deadline = Date.now() + timeoutMs;
    let lastErr: unknown;
    while (Date.now() < deadline) {
      try {
        const h = await this.health(1500);
        if (h.ok) return h;
      } catch (e) {
        lastErr = e;
      }
      await sleep(intervalMs);
    }
    throw new Error(
      `Engine RPC not ready at ${this.baseUrl} within ${timeoutMs}ms` +
        (lastErr ? `: ${String(lastErr)}` : ""),
    );
  }

  private async getJson<T>(pathname: string, timeoutMs: number): Promise<T> {
    const res = await fetch(`${this.baseUrl}${pathname}`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      throw new Error(`GET ${pathname} failed: HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Find a free TCP port on 127.0.0.1. */
export async function findFreePort(): Promise<number> {
  const net = await import("node:net");
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => {
      const addr = s.address();
      if (addr && typeof addr === "object") {
        const port = addr.port;
        s.close(() => resolve(port));
      } else {
        s.close(() => reject(new Error("no address")));
      }
    });
    s.on("error", reject);
  });
}
