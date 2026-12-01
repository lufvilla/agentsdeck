import type { Agent, AgentState } from "./types.ts";
export const PAGE = 8;
const RANK: AgentState[] = ["needs", "failed", "done", "working", "background", "idle"];
/** An agent keeps its slot until it ends. */
export class Slots {
  private map: (string | undefined)[] = [];
  update(agents: Agent[]) {
    const live = new Set(agents.map((a) => a.key));
    this.map = this.map.map((k) => (k && live.has(k) ? k : undefined));
    for (const a of [...agents].sort((x, y) => x.startedAt - y.startedAt)) {
      if (this.map.includes(a.key)) continue;
      const free = this.map.findIndex((k) => !k);
      if (free < 0) this.map.push(a.key); else this.map[free] = a.key;
    }
    while (this.map.length && !this.map.at(-1)) this.map.pop();
  }
  get pages() { return Math.max(1, Math.ceil(this.map.length / PAGE)); }
  at(i: number) { return this.map[i]; }
  indexOf(key: string) { return this.map.indexOf(key); }
}
export const byUrgency = (a: Agent[]) =>
  [...a].sort((x, y) => RANK.indexOf(x.state) - RANK.indexOf(y.state) || x.since - y.since);
export const wantsYou = (a: Agent) => a.state === "needs" || (a.state === "failed" && !a.acked);
