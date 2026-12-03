import { Picker, CANCEL } from "./picker.ts";
import { LENGTH, type Quota, type Which } from "./quota.ts";
import { Slots, PAGE, byUrgency, wantsYou } from "./slots.ts";
import * as R from "./render.ts";
import type { Agent, Provider } from "./types.ts";

/** Where the deck opens and focuses sessions. Each call resolves to whether it worked. */
export interface Terminal {
  focus(pid: number): Promise<boolean>;
  launch(path: string, resume: boolean): Promise<boolean>;
}
export interface DeckOptions {
  provider: Provider;
  quota: Quota;
  terminal: Terminal;
  /** Project folders for the Picker, newest first. Read each time the Picker opens. */
  projects: () => string[];
  /** Whether agents that want you may flash (off for reduced motion). Defaults to on. */
  flashing?: () => boolean;
}
/** Keys 0-7 are row by row, 4 per row; dials 0-3 are left to right. */
export interface Frame {
  keys: { svg: string; label: string }[];
  dials: { svg: string }[];
}
const SELECTION_MS = 15e3;
const QUOTA: Record<number, { which: Which; title: string } | undefined> = {
  1: { which: "five", title: "Claude 5h" },
  2: { which: "seven", title: "Claude 7d" },
};

/**
 * The Stream Deck Plus: what every key and dial shows, and what pressing or turning it does.
 * Press methods resolve to true when the pressed control should show an alert.
 */
export class Deck {
  private agents: Agent[] = [];
  private slots = new Slots();
  private picker = new Picker();
  private page = 0;
  private selected: string | undefined;
  private selectedAt = 0;
  private more = { five: false, seven: false };
  private note: string | undefined;
  private o: DeckOptions;
  constructor(o: DeckOptions) { this.o = o; }

  setNote(note: string | undefined) { this.note = note; }

  async keyDown(i: number, now: number): Promise<boolean> {
    this.sync(now);
    if (this.picker.isOpen(now)) { this.picker.down(i, now); return false; }
    const a = this.at(i);
    if (a) return this.jump(a);
    const list = this.o.projects();
    if (!list.length) return true;
    this.picker.open(list, now);
    return false;
  }
  async keyUp(i: number, now: number): Promise<boolean> {
    const choice = this.picker.up(i, now);
    if (!choice || choice === "cancel") return false;
    return !(await this.o.terminal.launch(choice.path, choice.resume));
  }
  dialRotate(c: number, ticks: number, now: number) {
    this.sync(now);
    const d = Math.sign(ticks);
    if (c === 0 && this.agents.length) {
      const l = byUrgency(this.agents), i = l.findIndex((a) => a.key === this.selected);
      this.selected = l[i < 0 ? 0 : (i + d + l.length) % l.length].key;
      this.selectedAt = now;
      this.page = Math.floor(this.slots.indexOf(this.selected) / PAGE);
    } else if (c === 3) this.page = Math.max(0, Math.min(this.slots.pages - 1, this.page + d));
    // dials 1 and 2 are reserved for switching accounts
  }
  async dialPush(c: number, now: number): Promise<boolean> {
    this.sync(now);
    if (c === 0) return this.jump(this.find(this.selected) ?? byUrgency(this.agents)[0]);
    const q = QUOTA[c];
    if (q && this.o.quota.resetAlert(q.which, now)) this.o.quota.dismissReset(q.which);
    else if (q) this.more[q.which] = !this.more[q.which];
    if (c === 3) this.page = 0;
    return false;
  }
  async touchTap(c: number, now: number): Promise<boolean> {
    if (c !== 0) return this.dialPush(c, now);
    this.selected = undefined;
    return false;
  }

  frame(now: number): Frame {
    this.sync(now);
    const off = (this.o.flashing?.() ?? true) && Math.floor(now / 500) % 2 === 1;
    const picking = this.picker.isOpen(now);
    const keys = Array.from({ length: PAGE }, (_, i) => {
      if (picking) {
        const path = this.picker.at(i);
        return i === CANCEL ? { svg: R.cancel(), label: "Cancel" }
          : { svg: R.project(path), label: `Open ${path?.split("/").pop() ?? "nothing"}` };
      }
      const a = this.at(i);
      return {
        svg: R.key(a, now, !!a && wantsYou(a) && off, !!a && a.key === this.selected),
        label: a ? `${a.name}: ${a.state}` : "Empty key: open a project",
      };
    });
    const sel = this.find(this.selected);
    const dials = [0, 1, 2, 3].map((c) => {
      if (c === 0) return { svg: sel ? R.detail(sel, now) : R.overview(this.agents) };
      const q = QUOTA[c];
      if (q) return { svg: this.o.quota.resetAlert(q.which, now) ? R.resetAlert(q.title, off)
        : R.quota(q.title, this.o.quota.forecast(q.which, now), LENGTH[q.which], now, this.more[q.which]) };
      const elsewhere = this.agents.filter((x) => wantsYou(x) && Math.floor(this.slots.indexOf(x.key) / PAGE) !== this.page).length;
      return { svg: R.page(this.page, this.slots.pages, elsewhere, this.note) };
    });
    return { keys, dials };
  }

  /** Acknowledge only once the terminal is in front, so a failed jump keeps asking for attention. */
  private async jump(a: Agent | undefined): Promise<boolean> {
    if (!a) return false;
    if (!(await this.o.terminal.focus(a.pid))) return true;
    this.o.provider.acknowledge(a.key);
    return false;
  }
  private sync(now: number) {
    this.agents = this.o.provider.agents(now);
    this.slots.update(this.agents);
    this.page = Math.min(this.page, this.slots.pages - 1);
    if (this.selected && (!this.find(this.selected) || now - this.selectedAt > SELECTION_MS)) this.selected = undefined;
  }
  private find(key?: string) { return this.agents.find((a) => a.key === key); }
  private at(i: number) { return this.find(this.slots.at(this.page * PAGE + i)); }
}
