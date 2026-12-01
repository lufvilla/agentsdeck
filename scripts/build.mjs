import { build } from "esbuild";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { deflateSync, crc32 } from "node:zlib";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const P = "com.lufvilla.agents",
  R = `${P}.sdPlugin`,
  V = JSON.parse(readFileSync("package.json")).version + ".0";
for (const d of ["bin", "imgs", "profiles"]) mkdirSync(`${R}/${d}`, { recursive: true });
await build({
  entryPoints: ["src/plugin.ts"],
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  outfile: `${R}/bin/plugin.mjs`,
  logLevel: "warning",
  banner: { js: 'import{createRequire}from"module";const require=createRequire(import.meta.url);' },
});
function png(path, n, mono) {
  // three bars, like the quota meters
  const px = Buffer.alloc((n * 4 + 1) * n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const u = x / n,
        v = y / n,
        o = y * (n * 4 + 1) + 1 + x * 4;
      const bar = [
        [0.2, 0.55],
        [0.43, 0.3],
        [0.66, 0.42],
      ].some(([a, t]) => u >= a && u < a + 0.14 && v >= t && v < 0.8);
      const c = bar ? [240, 239, 236, 255] : mono ? [0, 0, 0, 0] : [22, 50, 79, 255];
      px.set(c, o);
    }
  const ch = (t, d) => {
    const b = Buffer.concat([Buffer.from(t), d]),
      l = Buffer.alloc(4),
      c = Buffer.alloc(4);
    l.writeUInt32BE(d.length);
    c.writeUInt32BE(crc32(b));
    return Buffer.concat([l, b, c]);
  };
  const h = Buffer.alloc(13);
  h.writeUInt32BE(n, 0);
  h.writeUInt32BE(n, 4);
  h.set([8, 6, 0, 0, 0], 8);
  writeFileSync(
    path,
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      ch("IHDR", h),
      ch("IDAT", deflateSync(px)),
      ch("IEND", Buffer.alloc(0)),
    ]),
  );
}
for (const [n, s, m] of [
  ["plugin", 256],
  ["icon", 20, 1],
  ["cat", 28, 1],
  ["key", 72],
]) {
  png(`${R}/imgs/${n}.png`, s, m);
  png(`${R}/imgs/${n}@2x.png`, s * 2, m);
}
writeFileSync(
  `${R}/layout.json`,
  JSON.stringify({
    $schema: "https://schemas.elgato.com/streamdeck/plugins/layout.json",
    id: "agents",
    items: [{ key: "canvas", type: "pixmap", rect: [0, 0, 200, 100] }],
  }),
);
writeFileSync(
  `${R}/manifest.json`,
  JSON.stringify(
    {
      $schema: "https://schemas.elgato.com/streamdeck/plugins/manifest.json",
      UUID: P,
      Name: "AgentsDeck",
      Version: V,
      Author: "lufvilla",
      Description: "Claude Code agents and quota",
      Category: "AgentsDeck",
      CategoryIcon: "imgs/cat",
      Icon: "imgs/plugin",
      CodePath: "bin/plugin.mjs",
      SDKVersion: 3,
      Software: { MinimumVersion: "7.1" },
      OS: [{ Platform: "mac", MinimumVersion: "12" }],
      Nodejs: { Version: "24" },
      Actions: [
        {
          Name: "Agent",
          UUID: `${P}.slot`,
          Icon: "imgs/icon",
          Tooltip: "An agent. Press to jump to it.",
          Controllers: ["Keypad"],
          UserTitleEnabled: false,
          States: [{ Image: "imgs/key", ShowTitle: false }],
        },
        {
          Name: "Agent dial",
          UUID: `${P}.dial`,
          Icon: "imgs/icon",
          Tooltip: "Agents, quota and pages, by position",
          Controllers: ["Encoder"],
          UserTitleEnabled: false,
          Encoder: { layout: "layout.json" },
          States: [{ Image: "imgs/key" }],
        },
      ],
      Profiles: [
        {
          Name: "profiles/Agents",
          DeviceType: 7,
          Readonly: false,
          DontAutoSwitchWhenInstalled: false,
          AutoInstall: true,
        },
      ],
    },
    null,
    1,
  ),
);
const out = `${R}/profiles/Agents.streamDeckProfile`;
if (!existsSync(out)) {
  const t = mkdtempSync(join(tmpdir(), "prof-")),
    [pg, df, id] = [randomUUID(), randomUUID(), randomUUID()],
    b = `${id.toUpperCase()}.sdProfile`,
    act = (n, u) => ({
      ActionID: randomUUID(),
      LinkedTitle: true,
      Name: n,
      Plugin: { Name: "Agents", UUID: P, Version: V },
      Resources: null,
      Settings: {},
      State: 0,
      States: [{}],
      UUID: `${P}.${u}`,
    });
  const keys = {},
    dials = {};
  for (let c = 0; c < 4; c++) {
    dials[`${c},0`] = act("Agent dial", "dial");
    for (let r = 0; r < 2; r++) keys[`${c},${r}`] = act("Agent", "slot");
  }
  mkdirSync(join(t, b, "Images"), { recursive: true });
  writeFileSync(
    join(t, b, "manifest.json"),
    JSON.stringify({
      Device: { Model: "20GBD9901", UUID: "" },
      Name: "Agents",
      Pages: { Current: pg, Default: df, Pages: [pg] },
      Version: "3.0",
    }),
  );
  for (const [p, k, e] of [
    [pg, keys, dials],
    [df, null, null],
  ]) {
    const d = join(t, b, "Profiles", p.toUpperCase());
    mkdirSync(join(d, "Images"), { recursive: true });
    writeFileSync(
      join(d, "manifest.json"),
      JSON.stringify({
        Controllers: [
          { Actions: e, Type: "Encoder" },
          { Actions: k, Type: "Keypad" },
        ],
        Icon: "",
        Name: "",
      }),
    );
  }
  const z = spawnSync("/usr/bin/zip", ["-qr", join(process.cwd(), out), b], { cwd: t });
  rmSync(t, { recursive: true });
  if (z.status) throw new Error("zip failed");
}
console.log("built", R);
