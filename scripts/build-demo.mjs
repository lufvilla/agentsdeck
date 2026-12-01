// usage: build-demo.mjs [--fragment <file>]   Bundles the demo into demo/index.html, one self-contained page.
import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";

const out = await build({ entryPoints: ["demo/demo.ts"], bundle: true, write: false, format: "iife", target: "es2022", minify: true, tsconfigRaw: "{}" });
const js = out.outputFiles[0].text.replaceAll("</script", "<\\/script");
const body = readFileSync("demo/template.html", "utf8").replace("/*BUNDLE*/", () => js);
const head = '<!doctype html>\n<html lang="en">\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n';
writeFileSync("demo/index.html", head + body + "</html>\n");
const i = process.argv.indexOf("--fragment"); // without the document skeleton, for hosts that add their own
if (i > 0) writeFileSync(process.argv[i + 1], body);
console.log("built demo/index.html");
