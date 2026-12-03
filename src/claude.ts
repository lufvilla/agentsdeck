import { readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { processes as realProcesses } from "./processes.ts";
import type { Agent, AgentState, Provider, Window } from "./types.ts";

export interface SessionFile {
  pid: number; sessionId: string; cwd: string; startedAt: number; procStart: string; kind: string;
  name?: string; nameSource?: string; status?: string; statusUpdatedAt?: number;
}
/** The only hook fields kept. Prompts, commands and replies are dropped here. */
export interface HookEvent {
  event: string; sessionId: string; agentId?: string; agentType?: string;
  notification?: string; background?: string[];
}
export interface StatusInfo {
  sessionId: string; model?: string; contextPct?: number; costUsd?: number; effort?: string;
  five?: { used: number; resetsAt: number }; seven?: { used: number; resetsAt: number };
}
const str = (v: unknown, max = 120) => (typeof v === "string" ? v.slice(0, max) : undefined);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

export function parseHook(b: any): HookEvent | undefined {
  const event = str(b?.hook_event_name), sessionId = str(b?.session_id);
  if (!event || !sessionId) return;
  const background = Array.isArray(b.background_tasks)
    ? b.background_tasks.filter((t: any) => t?.status === "running").map((t: any) => str(t.id)).filter(Boolean) : undefined;
  return { event, sessionId, agentId: str(b.agent_id), agentType: str(b.agent_type), notification: str(b.notification_type), background };
}
function win(w: any) {
  const used = num(w?.used_percentage), r = num(w?.resets_at);
  return used === undefined || r === undefined ? undefined : { used: Math.max(0, used), resetsAt: r * 1000 };
}
export function parseStatus(b: any): StatusInfo | undefined {
  const sessionId = str(b?.session_id);
  if (!sessionId) return;
  return { sessionId, model: str(b.model?.display_name, 30), contextPct: num(b.context_window?.used_percentage),
    costUsd: num(b.cost?.total_cost_usd), effort: str(b.effort?.level, 12), five: win(b.rate_limits?.five_hour), seven: win(b.rate_limits?.seven_day) };
}

/** How the provider sees processes. startedAt resolves to `ps -o lstart` in UTC, or undefined if it couldn't tell. */
export interface Processes {
  alive(pid: number): boolean;
  startedAt(pid: number): Promise<string | undefined>;
}
export interface ClaudeOptions { sessions?: string; processes?: Processes; account?: string }
export interface QuotaReading { five?: Window; seven?: Window }
const sameStart = (a: string, b: string) => a.trim().replace(/\s+/g, " ") === b.trim().replace(/\s+/g, " ");

interface Turn { outcome: "none" | "done" | "failed"; at: number; acked: boolean; asking: number; prompted: number; subs: Set<string>; bg: string[] }

export class ClaudeProvider implements Provider {
  private files: SessionFile[] = [];
  private turns = new Map<string, Turn>();
  private info = new Map<string, StatusInfo>();
  private last = new Map<string, { state: AgentState; since: number }>();
  /** Per pid:procStart: checking, confirmed, or a reused pid (ghost). */
  private checked = new Map<string, "checking" | "ok" | "ghost">();
  private sessions: string;
  private processes: Processes;
  account: string;
  constructor(o: ClaudeOptions = {}) {
    this.sessions = o.sessions ?? join(homedir(), ".claude", "sessions");
    this.processes = o.processes ?? realProcesses;
    this.account = o.account ?? "default";
  }

  private turn(id: string): Turn {
    let t = this.turns.get(id);
    if (!t) this.turns.set(id, (t = { outcome: "none", at: 0, acked: false, asking: 0, prompted: 0, subs: new Set(), bg: [] }));
    return t;
  }
  /** Reads the sessions folder. A new session shows at once and is dropped if its pid turns out to be reused. */
  refresh() {
    const files: SessionFile[] = [];
    try {
      for (const n of readdirSync(this.sessions)) {
        if (!/^\d+\.json$/.test(n)) continue;
        try {
          const f = JSON.parse(readFileSync(join(this.sessions, n), "utf8"));
          if (typeof f?.pid === "number" && this.processes.alive(f.pid)) files.push(f);
        } catch { /* half-written */ }
      }
    } catch { /* no sessions folder yet */ }
    const keys = new Set(files.map(keyOf));
    for (const k of this.checked.keys()) if (!keys.has(k)) this.checked.delete(k);
    for (const f of files) this.check(f);
    this.setFiles(files.filter((f) => this.checked.get(keyOf(f)) !== "ghost"));
  }
  /** Feeds a /hook or /status body. Returns the quota reading a status carries, if any. */
  receive(path: "/hook" | "/status", body: unknown, now: number): QuotaReading | undefined {
    if (path === "/hook") { const e = parseHook(body); if (e) this.hook(e, now); return; }
    const s = parseStatus(body);
    if (!s) return;
    this.status(s);
    return s.five || s.seven ? { five: s.five, seven: s.seven } : undefined;
  }
  private check(f: SessionFile) {
    const k = keyOf(f);
    if (this.checked.has(k)) return;
    this.checked.set(k, "checking");
    const retry = () => { if (this.checked.get(k) === "checking") this.checked.delete(k); };
    this.processes.startedAt(f.pid).then((start) => {
      if (start === undefined) return retry();
      if (this.checked.has(k)) this.checked.set(k, sameStart(start, f.procStart) ? "ok" : "ghost");
    }, retry);
  }
  /** Session files are the source of truth for busy/idle/waiting: Esc fires no hook. */
  private setFiles(files: SessionFile[]) {
    this.files = files.filter((f) => f.kind === "interactive");
    const live = new Set(this.files.map((f) => f.sessionId)), keys = new Set(this.files.map(keyOf));
    for (const id of this.info.keys()) if (!live.has(id)) this.info.delete(id);
    for (const k of this.last.keys()) if (!keys.has(k)) this.last.delete(k);
    // Turns may arrive just before their file does, so cap instead of deleting at once.
    if (this.turns.size > 200) for (const id of this.turns.keys()) if (!live.has(id)) this.turns.delete(id);
    for (const f of this.files) {
      const t = this.turn(f.sessionId);
      // A busy period that began after the last Stop means a new turn, even if we missed its hook.
      if (f.status === "busy" && (f.statusUpdatedAt ?? 0) > t.at) { t.outcome = "none"; t.acked = false; }
      if (f.status === "idle") t.subs.clear(); // Esc kills foreground subagents without a hook
    }
  }
  private hook(e: HookEvent, now: number) {
    const t = this.turn(e.sessionId);
    switch (e.event) {
      case "UserPromptSubmit": t.outcome = "none"; t.acked = false; t.asking = 0; t.prompted = now; break;
      case "PermissionRequest": t.asking = now; break;
      case "Stop": t.asking = 0; t.bg = e.background ?? []; t.at = now; t.acked = false; t.outcome = "done"; break;
      case "StopFailure": t.asking = 0; t.at = now; t.acked = false; t.outcome = "failed"; break;
      case "SubagentStart": if (e.agentId) t.subs.add(e.agentId); break;
      case "SubagentStop": // also fires for internal helpers that never started, so track ids
        if (e.agentId) t.subs.delete(e.agentId);
        if (e.background) t.bg = e.background.filter((id) => id !== e.agentId);
        break;
      case "SessionEnd": this.turns.delete(e.sessionId); this.info.delete(e.sessionId); break;
    }
  }
  private status(s: StatusInfo) { this.info.set(s.sessionId, s); }

  private derive(f: SessionFile, t: Turn): AgentState {
    let s = f.status;
    if (s !== "busy" && s !== "idle" && s !== "waiting") // unknown format: fall back to hooks
      s = t.asking > 0 ? "waiting" : t.prompted > t.at ? "busy" : "idle";
    if (s === "waiting") return "needs";
    if (s === "busy") return "working";
    if (t.outcome === "failed") return "failed";
    if (t.outcome === "done" && t.bg.length) return "background";
    return t.outcome === "done" && !t.acked ? "done" : "idle";
  }
  agents(now: number): Agent[] {
    return this.files.filter((f) => this.checked.get(keyOf(f)) !== "ghost").map((f) => {
      const t = this.turn(f.sessionId), i = this.info.get(f.sessionId), key = keyOf(f), state = this.derive(f, t);
      const prev = this.last.get(key);
      const since = prev?.state === state ? prev.since : prev ? now : (f.statusUpdatedAt ?? now);
      this.last.set(key, { state, since });
      const ids = new Set([...t.bg, ...(state === "working" || state === "needs" ? t.subs : [])]);
      const named = f.name && f.nameSource && f.nameSource !== "derived";
      return { key, provider: "claude" as const, account: this.account, pid: f.pid, startedAt: f.startedAt, state, since,
        acked: t.acked, badge: ids.size, name: named ? f.name! : f.cwd.split("/").filter(Boolean).pop() ?? "claude",
        model: i?.model, contextPct: i?.contextPct, costUsd: i?.costUsd, effort: i?.effort };
    });
  }
  acknowledge(key: string) {
    const f = this.files.find((x) => keyOf(x) === key);
    if (f) this.turn(f.sessionId).acked = true;
  }
}
export const keyOf = (f: SessionFile) => `${f.pid}:${f.procStart}`; // survives /clear, which changes the session id
