import { execFile } from "node:child_process";
import type { Processes } from "./claude.ts";

/** The real processes on this Mac: `kill -0` for liveness, `ps` in UTC for the start time Claude records. */
export const processes: Processes = {
  alive(pid) {
    try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === "EPERM"; }
  },
  startedAt(pid) {
    return new Promise((ok) => execFile("/bin/ps", ["-o", "lstart=", "-p", String(pid)], { timeout: 3000, env: { ...process.env, TZ: "UTC" } },
      (e, out) => ok(e ? undefined : out.trim() || undefined)));
  },
};
