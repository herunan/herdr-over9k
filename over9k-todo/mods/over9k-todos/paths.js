// Windows: one form for every folder, "C:/Users/me" (drive letter, forward
// slashes). Herdr gives C:\Users\me and Git's sh /c/Users/me, which no terminal
// can start in; this form works in both and keeps split("/"), === and
// startsWith(dir + "/") right. A mod imports these in place of Herdr's own: the
// same calls, with this computer's folders in that form (other computers' stay
// as they are). On macOS and Linux they pass Herdr's own through, untouched.
// over9k's original; copied into every mod that handles folders (mods can't
// import from each other).
import { home as home0, spaces as spaces0, panes as panes0, terminals as terminals0, focused as focused0, shared as shared0, pickFolder as pickFolder0, exec as exec0 } from "herdr";

// Asked once, at the first call (nothing here runs when the module loads).
let W = null;
export const win = () => (W ??= /^[A-Za-z]:[\\/]/.test(home0() ?? ""));

// C:\x, c:/x/ and /c/x are all C:/x; a bare drive keeps its slash (C:/). So are
// \\?\C:\x (Codex's sessions) and C:\\x (a path cut out of JSON by a script).
// Anything else (~/x, a name, "") only loses its backslashes.
export const fix = (p) => {
  if (!win() || typeof p !== "string" || !p) return p;
  p = p.replace(/\\/g, "/").replace(/^\/\/\?\//, "").replace(/(?!^)\/+/g, "/")
    .replace(/^\/([A-Za-z])(?=\/|$)/, "$1:").replace(/^[a-z]:/, (d) => d.toUpperCase());
  return /^[A-Z]:/.test(p) ? p.replace(/\/+$/, "").replace(/^(..)$/, "$1/") : p;
};

const here = (id) => !id?.includes("/"); // "laptop/t3" is another computer's
const cwdOf = (x) => (x?.cwd && here(x.terminal ?? x.address ?? x.pane ?? x.space) ? { ...x, cwd: fix(x.cwd) } : x);

export const home = () => fix(home0());
export const spaces = () => (win() ? spaces0().map((s) => (s.machine || !s.folder ? s : { ...s, folder: fix(s.folder) })) : spaces0());
export const panes = () => (win() ? panes0().map(cwdOf) : panes0());
export const terminals = () => (win() ? terminals0().map(cwdOf) : terminals0());
export const focused = () => (win() ? cwdOf(focused0()) : focused0());
export const pickFolder = (options) => (win() ? pickFolder0(options).then(fix) : pickFolder0(options));

// State stored before this (or by another mod) in either old form reads as the
// one form, a folder listed twice once.
const LISTS = new Set(["projects.listed", "projects.pinned", "projects.unpinned", "projects.hidden", "projects.auto", "projects.codeFolders"]);
const values = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, fix(v)]));
export const shared = (key) => {
  const v = shared0(key);
  if (!win() || !v || typeof v !== "object") return v;
  if (LISTS.has(key)) return Array.isArray(v) ? [...new Set(v.map(fix))] : v;
  if (key === "projects.names") return Object.fromEntries(Object.entries(v).map(([k, name]) => [fix(k), name]));
  if (key === "over9k.locations") return values(v);
  if (key === "sidebar.options" && v.locations) return { ...v, locations: values(v.locations) };
  return v;
};

// A script run here (sh -c) sees its home in that form too, so what it prints
// from $HOME (find "$HOME", ~ opened up) needs no fixing after. Git's own find
// and sort too (under Herdr, Windows' find.exe and sort.exe come first), and jq
// without the CR LF that jq.exe ends its lines with ($(...) would keep the CR).
// Its arguments go coded, to be opened up there by printf %b: Git's sh globs
// what a Windows program hands it, so {"a":1} or a * would arrive as nothing.
const PRE = 'command -v cygpath >/dev/null 2>&1 && { HOME=$(cygpath -m "$HOME"); PATH="/usr/bin:$PATH"; command -v jq >/dev/null 2>&1 && jq() { command jq -b "$@"; }; }; '
  + 'for a; do shift; set -- "$@" "$(printf %b "$a")"; done; ';
const coded = (a) => String(a).replace(/[^A-Za-z0-9_.:@=+,\/\u0080-\uffff-]/g, (c) => `\\0${c.charCodeAt(0).toString(8).padStart(3, "0")}`);
// The script is one more argument Git's sh reads by its own rules (#37): in a
// quoted one (any with a space) every \\ arrives as \, and it is cut off after
// about 8,000 bytes. A script with either goes coded as well, as the first
// argument, for a short start with neither to run. Coded it is some 2.5 times
// as long, and a Windows command line holds 32,767 characters: a script over
// about 10,000 bytes is run from its file instead (as over9k's subagents.sh is).
const START = PRE + 'unset a; eval "shift; $1"';
const bytes = (s) => s.length + 2 * (s.match(/[\u0080-\uffff]/g)?.length ?? 0);
const whole = (s) => !s.includes("\\\\") && bytes(PRE + s) < 8000;
export const exec = (command, args, ...options) => {
  if (!win() || command !== "sh" || args?.[0] !== "-c" || options[0]?.on) return exec0(command, args, ...options);
  const script = String(args[1] ?? ""), rest = args.slice(3).map(coded);
  return exec0(command, whole(script) ? ["-c", PRE + script, ...args.slice(2, 3), ...rest] : ["-c", START, args[2] ?? "sh", coded(script), ...rest], ...options);
};
