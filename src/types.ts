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
