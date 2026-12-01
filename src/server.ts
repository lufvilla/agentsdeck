import { createServer, type Server } from "node:http";
import { connect } from "node:net"; import { chmodSync, rmSync } from "node:fs";
import { createHash, timingSafeEqual } from "node:crypto";
const MAX = 1024 * 1024;
const same = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
/** Is another plugin instance answering? A crash leaves the socket file behind with nobody listening. */
const alive = (path: string) => new Promise<boolean>((ok) => {
  const c = connect(path, () => { c.destroy(); ok(true); });
  c.on("error", () => ok(false));
});
/** A Unix socket in a 0700 folder: unlike a port, no other account can take its place and receive the events. */
export async function listen(token: string, on: (path: "/hook" | "/status", body: unknown) => void, socket: string): Promise<Server> {
  const s = createServer((q, r) => {
    const end = (code: number) => { r.writeHead(code, { Connection: "close" }).end(); };
    const host = (q.headers.host ?? "").split(":")[0];
    const path = q.url;
    if (q.method !== "POST" || host !== "127.0.0.1" || q.headers.origin) { q.resume(); return end(403); }
    if (!same(String(q.headers["x-agents-token"] ?? ""), token)) { q.resume(); return end(401); }
    if (path !== "/hook" && path !== "/status") { q.resume(); return end(404); }
    let size = 0, over = false; const parts: Buffer[] = [];
    q.on("data", (c: Buffer) => { size += c.length; if (size > MAX) { over = true; parts.length = 0; } else if (!over) parts.push(c); });
    q.on("end", () => {
      if (over) return end(413);
      let body: unknown;
      try { body = JSON.parse(Buffer.concat(parts).toString("utf8")); } catch { return end(400); }
      end(204);
      try { on(path, body); } catch { /* a bad event must never take the plugin down */ }
    });
  });
  s.requestTimeout = 5000;
  if (await alive(socket)) throw Object.assign(new Error("already listening"), { code: "EADDRINUSE" });
  rmSync(socket, { force: true });
  return new Promise((ok, no) => { s.once("error", no); s.listen(socket, () => { chmodSync(socket, 0o600); ok(s); }); });
}
