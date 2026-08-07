# state-sentinel-ts

**TypeScript / npm shell** for [State Sentinel](../ss-design-core/docs/README.md).

This package is the **global developer distribution loop**:

```text
npm install -g state-sentinel
state-sentinel init
state-sentinel run
```

It **does not** reimplement scoring, FS watching, or encryption.  
It **spawns** the Rust engine (`state-mg-en` → binary `state-sentinel-engine`) and talks to loopback RPC.

```
┌─────────────────────────┐
│  state-sentinel (Node)  │  commander · clack · live status
└───────────┬─────────────┘
            │ spawn + http://127.0.0.1:<port>
┌───────────▼─────────────┐
│  state-sentinel-engine  │  auth · observe · embed · score · seal
└─────────────────────────┘
```

## Test

```bash
npm test           # unit
npm run test:e2e   # full TS wrapper ↔ Rust engine (needs built engine binary)
```

## Install (dev monorepo)

```bash
# 1) Build Rust engine
cd ../state-mg-en
cargo build -p ss-cli --release

# 2) Install TS CLI
cd ../state-sentinel-ts
npm install
npm run build
npm link   # optional: global `state-sentinel`

# 3) Point at engine if needed
export STATE_SENTINEL_ENGINE=../state-mg-en/target/release/state-sentinel-engine
export STATE_SENTINEL_API_KEY=dev-key
export STATE_SENTINEL_AUTH_MODE=mock
```

## Commands

| Command | Description |
|---------|-------------|
| `state-sentinel version` | CLI + engine versions |
| `state-sentinel doctor` | Binary resolution + env |
| `state-sentinel init -p <path>` | Engine baseline + auth |
| `state-sentinel run -p <path>` | Start engine, live drift line |
| `state-sentinel run --native-tui` | Engine ratatui |
| `state-sentinel health --port N` | `GET /v1/health` |
| `state-sentinel intent --port N "fix UI"` | Evolution feedback |

## Environment

| Variable | Meaning |
|----------|---------|
| `STATE_SENTINEL_API_KEY` | License key (required; mock accepts any non-empty) |
| `STATE_SENTINEL_AUTH_MODE` | `mock` \| `remote` |
| `STATE_SENTINEL_ENGINE` | Absolute path to Rust binary |
| `STATE_SENTINEL_MODEL` | MiniLM ONNX dir for engine |
| `STATE_SENTINEL_DATA` | Engine data root |
| `STATE_SENTINEL_DEBUG` | Pipe engine logs to stderr |

## Production packaging (later)

Publish platform packages:

- `state-sentinel-linux-x64`
- `state-sentinel-linux-arm64`
- `state-sentinel-darwin-arm64`
- `state-sentinel-darwin-x64`
- `state-sentinel-win32-x64`

Each ships `bin/state-sentinel-engine` (+ `.exe` on Windows).  
`postinstall` (`scripts/ensure-binary.js`) resolves the matching package.

## Design

See monorepo docs:

- `ss-design-core/docs/oss-wrapper-typescript.md`
- `ss-design-core/docs/architecture.md` §10b
- Engine: `state-mg-en/`

## License

MIT (shell). Engine binary may use a separate license.
