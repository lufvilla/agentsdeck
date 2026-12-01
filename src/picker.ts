/** Project picker: opened by pressing an empty key. Slots 0-6 are projects, 7 cancels. */
export const PICK_MS = 10_000, HOLD_MS = 600, CANCEL = 7;
export type Choice = { path: string; resume: boolean } | "cancel" | undefined;
export class Picker {
  private list: string[] = []; private until = 0; private downAt = new Map<number, number>();
  open(list: string[], now: number) { this.list = list.slice(0, CANCEL); this.until = now + PICK_MS; this.downAt.clear(); }
  isOpen(now: number) { return now < this.until; }
  close() { this.until = 0; this.downAt.clear(); }
  at(i: number) { return this.list[i]; }
  down(i: number, now: number) { if (this.isOpen(now)) { this.downAt.set(i, now); this.until = now + PICK_MS; } }
  /** Only a press that began while the picker was open counts, so the opening press never launches. */
  up(i: number, now: number): Choice {
    const d = this.downAt.get(i); this.downAt.delete(i);
    if (d === undefined || !this.isOpen(now)) return;
    if (i === CANCEL) { this.close(); return "cancel"; }
    const path = this.list[i]; if (!path) return;
    this.close(); return { path, resume: now - d >= HOLD_MS };
  }
}
