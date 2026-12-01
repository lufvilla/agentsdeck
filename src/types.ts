/** Every provider (Claude now, Cursor later) produces these. Account is a key so more can be added. */
export type AgentState = "needs" | "failed" | "done" | "working" | "background" | "idle";
export interface Agent {
  key: string; provider: "claude" | "cursor"; account: string; name: string; pid: number;
  state: AgentState; since: number; badge: number; startedAt: number; acked: boolean;
  model?: string; contextPct?: number; costUsd?: number; effort?: string;
}
export interface Window { used: number; resetsAt: number }
export interface Sample { t: number; five?: Window; seven?: Window }
export interface Provider { agents(now: number): Agent[]; acknowledge(key: string): void }
