import { execFile } from "node:child_process";
const run = (c: string, a: string[], timeout: number) => new Promise<string>((ok, no) => execFile(c, a, { timeout }, (e, o) => (e ? no(e) : ok(o.trim()))));
const SCRIPT = `on run argv
if application "Ghostty" is not running then return "not running"
tell application "Ghostty"
set m to (every terminal whose tty is (item 1 of argv))
if (count of m) is 0 then return "no match"
focus (item 1 of m)
return "focused"
end tell
end run`;
const LAUNCH = `on run argv
tell application "Ghostty"
set cfg to new surface configuration
set initial working directory of cfg to (item 1 of argv)
set initial input of cfg to (item 2 of argv)
if (count of windows) is 0 then
new window with configuration cfg
else
new tab in front window with configuration cfg
end if
activate
return "launched"
end tell
end run`;
/** The folder is passed as a working directory, never typed into the shell. */
export async function launch(path: string, resume: boolean): Promise<boolean> {
  try { return (await run("/usr/bin/osascript", ["-e", LAUNCH, path, resume ? "claude --continue\n" : "claude\n"], 60000)) === "launched"; } catch { return false; }
}
export async function focus(pid: number): Promise<boolean> {
  try {
    const tty = await run("/bin/ps", ["-o", "tty=", "-p", String(pid)], 3000);
    if (!/^ttys\d+$/.test(tty)) return false;
    return (await run("/usr/bin/osascript", ["-e", SCRIPT, `/dev/${tty}`], 60000)) === "focused"; // long: first use shows a permission prompt
  } catch { return false; }
}
