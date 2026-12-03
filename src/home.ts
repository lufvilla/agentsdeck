import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import type { QuotaState, QuotaStore } from "./quota.ts";
import type { Sample, Window } from "./types.ts";

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const window = (w: any): Window | undefined => (num(w?.used) && num(w?.resetsAt) ? { used: w.used, resetsAt: w.resetsAt } : undefined);
/** Keeps only well-formed samples and dismissals, so a damaged file can never break drawing. */
function clean(raw: any): QuotaState {
  const samples: Sample[] = [];
  for (const x of Array.isArray(raw?.samples) ? raw.samples : []) {
    if (!num(x?.t)) continue;
    const five = window(x.five), seven = window(x.seven);
    if ((x.five !== undefined && !five) || (x.seven !== undefined && !seven)) continue;
    samples.push({ t: x.t, ...(five && { five }), ...(seven && { seven }) });
  }
  const dismissed: QuotaState["dismissed"] = {};
  for (const k of ["five", "seven"] as const) if (num(raw?.dismissed?.[k])) dismissed[k] = raw.dismissed[k];
  return { samples, dismissed };
}

/** The plugin's private folder (~/.streamdeck-agents): token, quota state, profile marker and socket. */
export class PluginHome {
  readonly dir: string;
  readonly socket: string;
  constructor(dir = join(homedir(), ".streamdeck-agents")) {
    this.dir = dir;
    this.socket = join(dir, "agents.sock");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    chmodSync(dir, 0o700);
    rmSync(join(dir, "profile-offered"), { force: true }); // left by an early version
  }
  /** Write beside it and rename, so a crash never leaves a truncated file. */
  private save(name: string, text: string) {
    const p = join(this.dir, name);
    writeFileSync(p + ".tmp", text, { mode: 0o600 });
    renameSync(p + ".tmp", p);
  }
  /** The shared secret the bridge scripts send, created on first use. */
  token(): string {
    const p = join(this.dir, "token.header");
    try {
      const m = /^X-Agents-Token: ([0-9a-f]{64})\s*$/.exec(readFileSync(p, "utf8"));
      if (m) { chmodSync(p, 0o600); return m[1]; }
    } catch { /* not created yet */ }
    const t = randomBytes(32).toString("hex");
    this.save("token.header", `X-Agents-Token: ${t}\n`);
    return t;
  }
  get profileInstalled() { return existsSync(join(this.dir, "profile-installed")); }
  markProfileInstalled() { if (!this.profileInstalled) this.save("profile-installed", "1"); }
  quotaStore(): QuotaStore {
    const file = join(this.dir, "quota.json"), legacy = join(this.dir, "history.json");
    return {
      load: () => {
        try { return clean(JSON.parse(readFileSync(file, "utf8"))); } catch { /* missing or damaged */ }
        try {
          const state = clean({ samples: JSON.parse(readFileSync(legacy, "utf8")) });
          this.save("quota.json", JSON.stringify(state));
          rmSync(legacy, { force: true });
          return state;
        } catch { return { samples: [], dismissed: {} }; }
      },
      save: (state) => this.save("quota.json", JSON.stringify(state)),
    };
  }
}
