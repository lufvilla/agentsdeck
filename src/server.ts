import { createServer, type Server } from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";
export const PORT = 47831;
const MAX = 1024 * 1024;
const same = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
export function listen(token: string, on: (path: "/hook" | "/status", body: unknown) => void, port = PORT): Promise<Server> {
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
  return new Promise((ok, no) => { s.once("error", no); s.listen(port, "127.0.0.1", () => ok(s)); });
}
