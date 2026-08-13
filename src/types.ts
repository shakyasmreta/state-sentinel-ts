/** Mirrors Rust UiSnapshot / health JSON (ss-core / RPC). */

export type Band = "green" | "yellow" | "red";

export interface IntentSummary {
  id: string;
  text_preview: string;
}

export interface TimelineItem {
  ts: string;
  kind: string;
  summary: string;
  intent_id?: string | null;
  path?: string | null;
}

export interface PathTouch {
  path: string;
  count: number;
  last_op: string;
}

export interface IntentNodeView {
  id: string;
  ordinal: number;
  text: string;
  text_preview: string;
  active: boolean;
  created_at: string;
  relation: string;
  prev_id?: string | null;
  file_count: number;
  top_paths: PathTouch[];
  era_composite: number;
  era_band: Band;
  era_geom: number;
  era_it: number;
  era_scope: number;
  era_churn: number;
  why: string;
}

export interface ScopeNode {
  path: string;
  is_dir: boolean;
  touch_count: number;
  marker: string;
}

export interface ScoreSpark {
  ts: string;
  composite: number;
  band: Band;
}

export interface UiSnapshot {
  session_id: string;
  intent_active?: IntentSummary | null;
  intent_chain_len: number;
  file_count_touched: number;
  composite: number;
  band: Band;
  timeline: TimelineItem[];
  updated_at: string;
  engine_version: string;
  project_name?: string;
  intents?: IntentNodeView[];
  scope_tree?: ScopeNode[];
  score_spark?: ScoreSpark[];
  embedder?: string;
  why_band?: string;
  process?: ProcessSignals;
}

export interface ProcessSignals {
  thrash: number;
  waste: number;
  verify_ratio: number;
  quality: string;
  hint: string;
  hotspots: PathTouch[];
  /** Multi-Agent Contention Risk Index (closed algo) */
  ma_cri?: number;
  cas_m?: number;
  path_flip?: number;
  blast_radius?: number;
  interleave_entropy?: number;
  ma_hint?: string;
  contended?: PathTouch[];
}

export interface HealthResponse {
  ok: boolean;
  band: string;
  composite: number;
  engine_version: string;
  session_id: string;
  file_count_touched: number;
  intent_chain_len: number;
}

export interface IntentResponse {
  intent_accepted: boolean;
  session_id: string;
  relation: string;
}

export interface PlatformKey {
  platform: NodeJS.Platform;
  arch: string;
  packageName: string;
  binaryName: string;
}
