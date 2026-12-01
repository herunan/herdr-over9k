// Extensions: an agent's skills, plugins and MCP servers, the right panel's
// "Extensions" (a child of the panel-body stack, id "extensions"; the tab bar has
// its button, over9k-options turns both off). Claude Code's or Codex's: when both
// are on this computer, two small tabs in the header pick one (at first, the
// agent of the pane you're in, else Claude Code).
// Three tabs, each with its count, and a search field over them:
// - Skills: each skill with where it's from; click one (or Enter) to read its
//   SKILL.md here as Markdown, Esc to go back, and Open folder.
// - Plugins: the installed ones (click to see what each adds, turn it off or on,
//   update or uninstall it), then the marketplaces' catalog, most installed
//   first, to browse and install from (typing searches it), and a line to add,
//   update or remove marketplaces.
// - MCP: each server with its state (a dot: connected, needs signing in, failed,
//   or not known), Authenticate for one that needs it (a terminal tab signs in,
//   since that needs a person and a browser), Log out, Remove, and + Add server.
// All of it goes through extensions.py, next to this file, the only thing that
// talks to the agents' CLIs (claude, codex); its top comment says what each
// command answers. `skills`, `plugins` and `mcp` each answer one
// JSON object with both agents in it, `do <agent> …` runs one allowed command for
// a button and answers {ok, out, err}, and `run <agent> …` is what a sign-in tab
// runs. Each tab's list is its own call, so a slow one doesn't hold the others.
// Loaded when the panel first shows, when the folder you're in changes, after an
// action and on Refresh, never on a timer: `mcp` starts every server to check it.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, TextView, InputState, Input, ScrollHandle } from "gpui-base";
import { theme, exec, home, appHome, focused, agents, panes, spaces, layout, readTextFile, run, checking, props, openOverlay, closeOverlay, shared, setShared, nextCommand } from "herdr";

// Python 3 runs as "python3", else "python" (as on Windows): found once.
let PY = null;
const pyName = () => (PY ??= exec("python3", ["-c", "1"]).then((r) => (r?.code === 0 ? "python3" : "python"), () => "python"));
const python = (args, opts) => pyName().then((p) => exec(p, args, opts));

const SCRIPT = () => `${appHome()}/mods/over9k-extensions/extensions.py`;
const ICON = "mods/over9k-extensions";
const CHROME = "mods/workspace-chrome";
const LABEL = { claude: "Claude Code", codex: "Codex" };
const KINDS = ["skills", "plugins", "mcp"];
const TITLE = { skills: "Skills", plugins: "Plugins", mcp: "MCP", markets: "Marketplaces" };
// The Browse window's tabs: the three lists, and the marketplaces they come from
// (read with the plugins: its data is `plugins`').
const BROWSE_TABS = ["skills", "plugins", "mcp", "markets"];
const dataOf = (tab) => (tab === "markets" ? "plugins" : tab);
// Worth adding, when it isn't yet: Anthropic's own collection of skills.
const SUGGESTED = [{ repo: "anthropics/skills", about: "Anthropic's skills: documents, design, data and more" }];
// How long each answer may take (the script has its own, shorter timeouts:
// 60 s for `claude mcp list`, 180 s for a `do`).
const TIMEOUT = { skills: 60000, plugins: 120000, mcp: 120000, do: 200000 };
const PAGE = 40; // catalog entries per "Show more"
// Opens a folder in the file manager, as over9k-menu's Open folder: Windows (Git
// Bash) Explorer, Linux xdg-open, macOS open.
const REVEAL = 'case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) explorer.exe "$(cygpath -w "$1" 2>/dev/null || printf %s "$1")" ;; *) if command -v xdg-open >/dev/null 2>&1; then xdg-open "$1"; else open "$1"; fi ;; esac';

// "840", "3.5k", "12k", "1.2M".
const count = (n) => (n < 1000 ? String(n) : n < 1e6 ? `${(n / 1000).toFixed(n < 1e4 ? 1 : 0).replace(/\.0$/, "")}k` : `${(n / 1e6).toFixed(1)}M`);
// "4,100".
const thousands = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
// What a plugin adds, in words: "2 skills, 1 command, 1 MCP server".
function adds(has) {
  if (!has) return "";
  return [has.skills && plural(has.skills, "skill"), has.commands && plural(has.commands, "command"), has.agents && plural(has.agents, "agent"),
    has.mcp && plural(has.mcp, "MCP server"), has.hooks && "hooks"].filter(Boolean).join(", ");
}
// A SKILL.md without its front matter.
const body = (md) => (md ?? "").replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, "").trim();
// The last lines of a command's output, for the red line under a row.
const tail = (s, n = 4) => (s ?? "").trim().split("\n").filter((l) => l.trim()).slice(-n).join("\n");
// Every typed word appears somewhere in the fields (as the script's --query).
function matches(q, ...fields) {
  const ws = q.toLowerCase().split(/\s+/).filter(Boolean), hay = fields.filter(Boolean).join(" ").toLowerCase();
  return ws.every((w) => hay.includes(w));
}
// A typed command as words, as a shell splits it: spaces, and quotes kept together.
function words(s) {
  const out = [];
  let cur = "", quote = null, any = false;
  for (const c of s) {
    if (quote) { if (c === quote) quote = null; else cur += c; }
    else if (c === '"' || c === "'") { quote = c; any = true; }
    else if (/\s/.test(c)) { if (cur || any) out.push(cur); cur = ""; any = false; }
    else cur += c;
  }
  if (cur || any) out.push(cur);
  return out;
}
// Which of the two a terminal runs: "claude", "codex", or null.
function kindOf(terminal) {
  if (!terminal) return null;
  const a = agents().find((x) => x.address === terminal), p = panes().find((x) => x.terminal === terminal);
  const keys = [a?.app, a?.program?.key, p?.app, p?.program?.key];
  if (keys.some((k) => k === "claude-code" || k === "claude")) return "claude";
  return keys.includes("codex") ? "codex" : null;
}
function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}
// A theme colour, faint (theme colours are #rrggbb; anything else: none).
const wash = (c, a) => (/^#[0-9a-f]{6}$/i.test(c ?? "") ? c + a : null);

export default class Extensions extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    // Browse: this copy opened as a window (props {browse: kind}) to find and add
    // more: the marketplaces, their skills and plugins, a new MCP server. The
    // panel lists what you have, with a Browse button that opens it.
    this.browse = props()?.browse ?? null;
    if (this.browse) this.tab = BROWSE_TABS.includes(this.browse) ? this.browse : "skills";
    else { try { this.tab = localStorage.getItem("extensions.tab") || "skills"; } catch { this.tab = "skills"; } }
    if (!(this.browse ? BROWSE_TABS : KINDS).includes(this.tab)) this.tab = "skills";
    if (this.browse === "mcp") this.adding = "server";
    if (this.browse === "markets") this.adding = "market";
    this.pick = null; // the agent tab you clicked (null: the pane's)
    this.paneAgent = null; // the agent of the pane you're in
    this.data = {}; // kind -> the last good answer (kept on screen while reloading)
    this.loading = {}; // kind -> asking
    this.err = {}; // kind -> why the last ask failed
    this.seq = {}; // kind -> the newest ask (older answers are dropped)
    this.stale = {}; // kind -> ask again when its tab shows
    this.folderKey = undefined; // the folder last loaded for
    this.folder = null; // the folder you're in (null: a space on another computer)
    this.due = false; // the folder changed while the panel was hidden
    this.started = false; // the first load has gone out
    this.spaceId = undefined; // the space the folder is from
    this.query = ""; // the search field
    this.asked = ""; // what the catalog last answered for
    this.limit = PAGE;
    this.at = 0; // the keyboard's row
    this.keys = false; // the keyboard moved: show its row
    this.open = null; // the expanded row's key
    this.hover = null;
    this.busy = {}; // row key -> "Installing…" while its command runs
    this.fail = {}; // row key -> { text, retry? }: the red line under it
    this.hint = {}; // row key -> signing in in a terminal: a Refresh line until the next MCP load (the load count then)
    this.armed = null; // the key asking "Click again" before it removes
    this.notice = false; // a plugin changed: restart agents to pick it up
    this.reading = null; // { skill, text }: a SKILL.md read in full
    this.adding = this.adding ?? null; // "market" | "server": its fields show
    this.typing = new Set(); // the fields that have the keyboard
    this.rows = []; // the keyboard's rows, as last drawn: { key, fn }
    this.rowKid = []; // each row's place among the list's children (to scroll to it)
    // Commands from the confirm dialog: "uninstall <agent> <plugin id>".
    if (!checking() && !this.browse) cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        // "browse [tab]": the Browse window, on that tab.
        const b = /^browse(?: (skills|plugins|mcp|markets))?$/.exec(c ?? "");
        // (Only the copy on show: Herdr keeps more than one, and each would open one.)
        if (b && this.shown()) this.openBrowse(b[1] ?? this.tab);
        const m = /^uninstall (claude|codex) (\S+)$/.exec(c ?? "");
        if (m && this.shown()) this.act(`${m[1]}:p:${m[2]}`, "Removing…", m[1], ["plugin", "uninstall", m[2]], cx, (cx) => this.pluginChanged(cx));
        cx.notify();
      }
    });
    this.search = InputState.new({ placeholder: "Search" });
    this.search.on("change", (_e, cx) => this.typed(cx));
    this.search.on("submit", (_e, cx) => this.activate(cx));
    this.market = InputState.new({ placeholder: "owner/repo, URL or path" });
    this.market.on("submit", (_e, cx) => this.addMarket(cx));
    this.srvName = InputState.new({ placeholder: "Name" });
    this.srvTarget = InputState.new({ placeholder: "URL or command" });
    this.srvName.on("submit", (_e, cx) => { if (!this.srvTarget.value().trim()) this.srvTarget.focus(); else this.addServer(cx); });
    this.srvTarget.on("submit", (_e, cx) => this.addServer(cx));
    for (const [state, id] of [[this.search, "search"], [this.market, "market"], [this.srvName, "srvName"], [this.srvTarget, "srvTarget"]]) {
      state.on("focus", () => this.typing.add(id));
      state.on("blur", () => this.typing.delete(id));
    }
  }

  // Whether this copy shows: the panel open on Extensions (on its own, outside
  // Over9k's panel, always).
  shown() {
    if (this.browse) return true;
    const root = layout(), body = find(root, "panel-body");
    if (!body || !find(body, "extensions")) return true;
    return body.active === "extensions" && !find(root, "panel")?.hidden;
  }

  // The folder and agent you're in, from each render (focus is live data): a new
  // folder loads Skills and MCP again (Plugins don't depend on it), once shown.
  track(cx) {
    // Something installed or removed in the Browse window: this list again.
    const changed = shared("over9k-extensions.changed") ?? 0;
    if (!this.browse && changed !== (this.changedSeen ?? changed)) { this.stale.skills = true; this.stale.plugins = true; this.stale.mcp = true; this.notice = true; }
    this.changedSeen = changed;
    const f = focused(), s = spaces().find((x) => x.active);
    // A focused panel has no terminal: the last pane's agent and folder stay
    // (else clicking the panel would load MCP again), until the space changes.
    if (f?.terminal) this.paneAgent = kindOf(f.agent ?? f.terminal) ?? kindOf(f.terminal);
    let folder = this.folder;
    // A space on another computer: its folders aren't here, so none.
    if (s?.machine) folder = null;
    else if (f?.terminal || s?.id !== this.spaceId || this.folderKey === undefined) folder = (f?.cwd || s?.folder || home()).replace(/[\\/]+$/, "") || null;
    this.spaceId = s?.id;
    if ((folder ?? "") !== this.folderKey) {
      this.folderKey = folder ?? "";
      this.folder = folder;
      this.due = true;
      if (this.started) { this.stale.skills = true; this.stale.mcp = true; }
    }
    if (!this.due || !this.shown()) return;
    this.due = false;
    const first = !this.started;
    this.started = true;
    for (const k of KINDS) if (first || this.stale[k]) this.load(k, cx);
  }

  // The agent shown: the one you picked, else the pane's, else Claude Code; one
  // that isn't on this computer gives way to the other. `missing`: neither is.
  agentNow() {
    const answered = KINDS.filter((k) => this.data[k]);
    const here = (a) => answered.some((k) => this.data[k][a] != null);
    const want = this.pick ?? this.paneAgent ?? "claude", other = want === "claude" ? "codex" : "claude";
    const agent = answered.length && !here(want) && here(other) ? other : want;
    return { agent, both: here("claude") && here("codex"), missing: answered.length > 0 && !here("claude") && !here("codex") };
  }

  // Runs extensions.py with `args`: { json } or { error } (a sentence). Missing
  // (this mod installed without it): said plainly, nothing run.
  async ask(args, timeout) {
    if ((await readTextFile(SCRIPT()).catch(() => null)) == null) return { error: "extensions.py is missing from this mod's folder" };
    if (checking()) return { error: null }; // `herdr-app check`: never start the agents' CLIs
    const r = await python(["-I", SCRIPT(), ...args], { timeout }).catch((e) => ({ failed: String(e?.message ?? e) }));
    if (r?.failed) return { error: /time/i.test(r.failed) ? "It took too long to answer" : "Couldn't run Python 3" };
    try {
      const json = JSON.parse(r?.stdout ?? "");
      if (json && typeof json === "object") return { json };
    } catch {}
    return { error: tail(r?.stderr, 1) || "extensions.py gave no answer" };
  }

  // Asks for one tab's list; the last good one stays on screen meanwhile.
  load(kind, cx, refresh = false) {
    const n = (this.seq[kind] = (this.seq[kind] ?? 0) + 1), q = this.query.trim();
    this.loading[kind] = true;
    this.stale[kind] = false;
    const args = kind === "plugins"
      ? ["plugins", "--limit", String(this.limit), ...(q ? ["--query", q] : []), ...(refresh ? ["--refresh"] : [])]
      : [kind, ...(this.folder ? ["--cwd", this.folder] : [])];
    cx.spawn(async (cx) => {
      const { json, error } = await this.ask(args, TIMEOUT[kind]);
      if (n !== this.seq[kind]) return; // a newer ask is on its way
      this.loading[kind] = false;
      if (kind === "mcp") for (const k of Object.keys(this.hint)) if (this.hint[k] < n) delete this.hint[k];
      if (json) {
        this.data[kind] = json;
        this.err[kind] = null;
        if (kind === "plugins") this.asked = q;
      } else this.err[kind] = error;
      cx.notify();
    });
    // No cx.notify() here: render calls this (track), and every handler that
    // calls it redraws after.
  }

  refresh(cx) {
    for (const k of KINDS) this.load(k, cx);
  }

  // The search field changed: the list filters at once; on Plugins the catalog
  // is asked again 250 ms after the last key.
  typed(cx) {
    const q = this.search.value();
    if (q === this.query) return;
    this.query = q;
    this.at = 0;
    if (this.tab === "plugins") this.askCatalog(cx);
    cx.notify();
  }
  askCatalog(cx) {
    const n = (this.qSeq = (this.qSeq ?? 0) + 1);
    cx.spawn(async (cx) => {
      await cx.sleep(250);
      if (n !== this.qSeq) return;
      this.limit = PAGE;
      this.load("plugins", cx);
      cx.notify();
    });
  }

  setTab(tab, cx) {
    if (tab === this.tab) return;
    this.tab = tab;
    if (!this.browse) { try { localStorage.setItem("extensions.tab", tab); } catch {} }
    if (this.browse && tab === "mcp" && !this.adding) this.adding = "server";
    this.leave();
    if (this.browse && tab === "markets" && !this.adding) this.adding = "market";
    const kind = dataOf(tab);
    if (this.stale[kind] || (!this.data[kind] && !this.loading[kind])) this.load(kind, cx);
    else if (tab === "plugins" && this.query.trim() !== this.asked) this.askCatalog(cx);
  }
  setAgent(agent) {
    this.pick = agent;
    this.leave();
  }
  // Leaving a list: what was open on it closes, and the plugin notice goes.
  leave() {
    this.open = null;
    this.at = 0;
    this.adding = null;
    this.armed = null;
    this.notice = false;
  }

  // "Click again" for a few seconds before something is removed.
  arm(key, cx) {
    this.armed = key;
    cx.spawn(async (cx) => {
      await cx.sleep(3000);
      if (this.armed === key) { this.armed = null; cx.notify(); }
    });
  }

  // A button's command, through the script: `then` on success, else the red
  // line under its row (with `retry`, a way to try it in a terminal).
  act(key, label, agent, args, cx, then, retry = null, undo = null) {
    if (this.busy[key]) return;
    this.busy[key] = label ?? "";
    delete this.fail[key];
    this.armed = null;
    cx.spawn(async (cx) => {
      let r = null;
      if ((await readTextFile(SCRIPT()).catch(() => null)) == null) r = { ok: false, err: "extensions.py is missing from this mod's folder" };
      else {
        const got = await python(["-I", SCRIPT(), "do", ...(this.folder ? ["--cwd", this.folder] : []), agent, ...args], { timeout: TIMEOUT.do }).catch(() => null);
        try { r = JSON.parse(got?.stdout ?? ""); } catch {}
        if (typeof r?.ok !== "boolean") r = { ok: false, err: tail(got?.stderr) || "extensions.py gave no answer" };
      }
      delete this.busy[key];
      if (r.ok) then?.(cx);
      else { undo?.(); this.fail[key] = { text: tail(r.err) || tail(r.out) || "It didn't work", retry }; }
      cx.notify();
    });
    cx.notify();
  }

  // A plugin changed: its list and the skills again (a plugin brings skills),
  // MCP next time it shows (one may bring servers), and the restart notice.
  openBrowse(tab) {
    setShared("over9k-extensions.browseTab", { tab, at: Date.now() });
    openOverlay({ mod: "over9k-extensions", kind: "dialog", width: 0.62, height: 0.8, props: { browse: tab } });
  }

  // Are you sure? Herdr's confirm dialog; yes runs "over9k-extensions.<what>",
  // which reaches this copy's command loop (init).
  confirm(title, detail, what) {
    openOverlay({ mod: "confirm", kind: "dialog", width: 380, height: 170, props: { title, detail, command: { name: `over9k-extensions.${what}` } } });
  }

  // A small icon button for a row (20 px, no gap between its kind).
  miniIcon(t, id, icon, tip, fn) {
    return div().id(id).size(20).flex_none().flex().items_center().justify_center().rounded(5).cursor_pointer()
      .text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); fn(cx); cx.notify(); })
      .child(icon);
  }

  // A skill's or plugin's switch: a little track with its knob, accent when on.
  skillSwitch(t, key, s, fn) {
    const on = !s.off, busy = this.busy[key];
    return div().id(`sw-${key}`).flex_none().w(26).h(14).rounded(7).p(2).flex().items_center().cursor_pointer()
      .when(on, (el) => el.bg(t.accent).justify_end()).when(!on, (el) => el.bg(t.border).justify_start())
      .when(Boolean(busy), (el) => el.opacity(0.6))
      .tooltip(on ? "Disable" : "Enable")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); if (busy == null) fn(cx); })
      .child(div().size(10).rounded(5).bg(on ? t.accent_foreground : t.dim));
  }

  pluginChanged(cx) {
    this.notice = true;
    setShared("over9k-extensions.changed", Date.now());
    this.load("plugins", cx);
    this.load("skills", cx);
    this.stale.mcp = true;
  }

  // A terminal tab running `extensions.py run <agent> …` (signing in, or an
  // install that needs a person), in the space you're in if it's this
  // computer's (the script is here), else another of this computer's.
  terminal(name, agent, args, cx) {
    const active = spaces().find((x) => x.active), s = active && !active.machine ? active : spaces().find((x) => !x.machine);
    const folder = s === active && this.folder ? this.folder : s?.folder || home();
    cx.spawn(async () => {
      const py = await pyName();
      run("tab.new", { ...(s ? { space: s.id } : {}), folder, name, argv: [py, "-I", SCRIPT(), "run", agent, ...args] });
    });
  }

  read(skill, cx) {
    this.reading = { skill, text: null };
    this.handle.focus();
    cx.spawn(async (cx) => {
      const text = await readTextFile(skill.path).catch(() => null);
      if (this.reading?.skill !== skill) return;
      this.reading = { skill, text: text == null ? null : body(text), failed: text == null };
      cx.notify();
    });
    cx.notify();
  }

  addMarket(cx) {
    const x = this.market.value().trim();
    if (!x) return;
    this.act("claude:mk:add", "Adding…", "claude", ["plugin", "marketplace", "add", x], cx, (cx) => {
      this.adding = null;
      this.market.set_value("");
      this.load("plugins", cx, true);
    });
  }

  // + Add server: a URL is an HTTP server, anything else the command that starts it.
  addServer(cx) {
    const { agent } = this.agentNow(), key = `${agent}:m:add`;
    const name = this.srvName.value().trim(), target = this.srvTarget.value().trim();
    if (!name || !target) { this.fail[key] = { text: "Give it a name, and a URL or the command that starts it" }; return cx.notify(); }
    const url = /^https?:\/\//i.test(target), cmd = words(target);
    const args = agent === "claude"
      ? (url ? ["mcp", "add", "--transport", "http", "--scope", "user", name, target] : ["mcp", "add", "--scope", "user", name, "--", ...cmd])
      : (url ? ["mcp", "add", name, "--url", target] : ["mcp", "add", name, "--", ...cmd]);
    this.act(key, "Adding…", agent, args, cx, (cx) => {
      this.adding = null;
      this.srvName.set_value("");
      this.srvTarget.set_value("");
      this.load("mcp", cx);
    });
  }

  activate(cx) {
    this.rows[this.at]?.fn(cx);
    cx.notify();
  }

  // ↑/↓ move through the list, Enter opens or expands, Esc goes back: the
  // reading view, then the fields being filled, then the expanded row.
  key(e, cx) {
    const k = e.key, inForm = this.typing.has("market") || this.typing.has("srvName") || this.typing.has("srvTarget");
    if (k === "escape") {
      if (this.asking) this.asking = null;
      else if (this.reading) this.reading = null;
      else if (this.adding) this.adding = null;
      else if (this.open) this.open = null;
      else if (this.typing.has("search")) this.search.blur();
      else if (this.browse) return closeOverlay(props()?.overlay);
      else return;
      this.handle.focus();
    } else if (this.reading || inForm) return;
    else if (k === "down" || k === "up") {
      if (!this.rows.length) return;
      this.at = k === "down" ? Math.min(this.rows.length - 1, this.at + 1) : Math.max(0, this.at - 1);
      this.keys = true;
      if (this.open) this.open = this.rows[this.at].expands ? this.rows[this.at].key : null;
      this.scroll.scroll_to_item(this.rowKid[this.at] ?? 0);
    } else if (k === "enter" && !this.typing.size) {
      this.keys = true;
      this.rows[this.at]?.fn(cx);
    } else return;
    cx.notify();
  }

  render(cx) {
    const t = theme();
    this.track(cx);
    // Herdr may hand a reopened Browse window this same copy, props and all: the
    // tab each opening asks for comes through shared state instead.
    const ask = this.browse ? shared("over9k-extensions.browseTab") : null;
    if (ask && ask.at !== this.openedAt) {
      this.openedAt = ask.at;
      if (BROWSE_TABS.includes(ask.tab) && ask.tab !== this.tab) this.setTab(ask.tab, cx);
    }
    const { agent, both, missing } = this.agentNow();
    const root = v_flex().id("over9k-extensions").track_focus(this.handle).size_full().min_h(0).rounded(10).overflow_hidden()
      .bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      .on_key_down((e, cx) => this.key(e, cx));

    // Small pieces, in the To-do and Timeline panels' sizes.
    // Badges, names and versions give way on a narrow panel: they shrink and cut off.
    const badge = (text, color = t.muted) => div().flex_shrink(1).min_w(0).max_w(140).truncate().px(5).py(1).rounded(4).border_1().border_color(t.border).text_size(10).text_color(color).child(text);
    // The line under a heading in Browse: the heading's size and colour.
    const sub = (text) => div().px(8).pb(6).text_size(12).line_height("16px").text_color(t.dim).whitespace_normal().child(text);
    // In Browse, what you have comes first, folded: "Installed 24 ▸" opens it.
    this.unfold ??= {};
    const showMine = (kind) => !this.browse || Boolean(this.unfold[kind]);
    const fold = (kind, label, n) => h_flex().id(`fold-${kind}`).h(30).flex_none().mt(6).px(8).gap(7).items_center().rounded(6).cursor_pointer()
      .text_size(12.5).font_medium().text_color(t.muted).hover((x) => x.text_color(t.foreground))
      .on_click((_e, cx) => { this.unfold[kind] = !this.unfold[kind]; cx.notify(); })
      .child(div().child(this.unfold[kind] ? "▾" : "▸")).child(div().child(label)).child(div().text_color(t.muted).child(String(n)));
    const dim = (text, color = t.dim) => div().px(8).py(6).text_size(12).text_color(color).whitespace_normal().child(text);
    const iconButton = (id, icon, tip, fn, size = 14) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
      .text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip)
      .on_click((_e, cx) => { cx.stop_propagation(); fn(cx); cx.notify(); })
      .child(typeof icon === "string" ? svg(icon).size(size) : icon);
    const close = (id, fn, tip = "Dismiss") => div().id(id).size(18).flex_none().flex().items_center().justify_center().rounded(4).cursor_pointer()
      .hover((s) => s.bg(t.hover)).tooltip(tip).on_click((_e, cx) => { cx.stop_propagation(); fn(cx); cx.notify(); })
      .child(svg(`${CHROME}/x.svg`).size(10).text_color(t.muted));
    // A button on a row: outlined, plain words; `busy` shows its "Installing…"
    // and can't be clicked; `strong` in the accent (Install, Authenticate).
    const button = (id, label, fn, { busy = null, strong = false, tone = null } = {}) => h_flex().id(id).h(22).px(7).flex_none().items_center().rounded(5)
      .border_1().border_color(strong && !busy ? t.accent : t.border).text_size(11.5)
      .text_color(busy ? t.dim : tone ?? (strong ? t.accent : t.muted))
      .when(!busy, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(tone ?? (strong ? t.accent : t.foreground))))
      .on_click((_e, cx) => { cx.stop_propagation(); if (!busy) { fn(cx); cx.notify(); } })
      .child(busy ?? label);
    // Removing asks once more: the button turns red and says so for 3 s.
    const removeButton = (id, key, label, fn) => button(id, this.armed === key ? `${label}? Click again` : label,
      (cx) => { if (this.armed === key) { this.armed = null; fn(cx); } else this.arm(key, cx); },
      { busy: this.busy[key], tone: this.armed === key ? t.ansi1 : null });
    const link = (id, label, fn, color = t.dim) => div().id(id).flex_none().px(4).py(1).rounded(4).cursor_pointer().text_color(color)
      .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => { cx.stop_propagation(); fn(cx); cx.notify(); }).child(label);
    // A failed command's last lines, in red under its row, with × (and maybe
    // "Try in a terminal").
    const failLine = (key) => {
      const f = this.fail[key];
      if (!f) return null;
      return h_flex().id(`fail-${key}`).mt(4).px(8).py(5).gap(6).items_start().rounded(6).bg(wash(t.ansi1, "1a") ?? t.raised)
        .child(div().flex_1().min_w(0).whitespace_normal().text_size(11).line_height("15px").text_color(t.ansi1).child(f.text))
        .when(Boolean(f.retry), (el) => el.child(button(`retry-${key}`, "Try in a terminal", (cx) => { delete this.fail[key]; f.retry(cx); })))
        .child(close(`fail-x-${key}`, () => { delete this.fail[key]; }));
    };
    // A section heading inside a list, as the To-do panel's Done.
    // Headings: small in the panel; in Browse, where they lead each part, bigger.
    const heading = (label, n, right = null) => h_flex().h(this.browse ? 30 : 26).flex_none().mt(this.browse ? 10 : 6).px(8).gap(7).items_center()
      .text_size(this.browse ? 12.5 : 11).text_color(this.browse ? t.muted : t.dim).when(Boolean(this.browse), (el) => el.font_medium())
      .child(div().child(label)).when(n != null, (el) => el.child(div().text_color(t.muted).child(String(n))))
      .child(div().flex_1()).when(Boolean(right), (el) => el.child(right));
    const twoLines = (text) => div().text_size(11.5).line_height("16px").max_h(32).overflow_hidden().whitespace_normal().text_color(t.muted).child(text);

    // ── Reading a skill ─────────────────────────────────────────────
    if (this.reading) {
      const { skill, text, failed } = this.reading;
      return root
        .child(h_flex().h(42).flex_none().pl(8).pr(10).gap(6).items_center().border_b(1).border_color(t.border)
          .child(iconButton("skill-back", `${CHROME}/chevron-left.svg`, "Back (Esc)", () => { this.reading = null; this.handle.focus(); }))
          .child(div().flex_1().min_w(0).truncate().font_semibold().child(skill.name))
          .when(Boolean(skill.from), (el) => el.child(badge(skill.from)))
          .when(Boolean(skill.dir), (el) => el.child(button("skill-folder", "Open folder", () => exec("sh", ["-c", REVEAL, "sh", skill.dir]).catch(() => null)))))
        .child(v_flex().id("skill-scroll").flex_1().min_h(0).overflow_y_scrollbar().px(14).py(10)
          .child(failed ? dim(`Couldn't read ${skill.path}`, t.ansi1)
            : text == null ? dim("Loading…")
            : text ? TextView.markdown(`skill-${skill.path}`, text).selectable(true).text_size(12.5)
            : dim("This SKILL.md has nothing after its front matter")));
    }

    // ── The lists ───────────────────────────────────────────────────
    const A = (kind) => this.data[kind]?.[agent] ?? null;
    const q = this.query.trim();
    const rows = [], rowKid = [], kids = [];
    // A row the keyboard can reach: `expands` (Enter opens it here) or `fn`.
    const reg = (key, fn, expands = false) => { rows.push({ key, fn, expands }); rowKid.push(kids.length); return rows.length - 1; };
    const toggle = (key) => (cx) => { this.open = this.open === key ? null : key; this.handle.focus(); cx.notify(); };
    // A row: shaded when the keyboard is on it or it's open (accent edge), as
    // the Timeline's cards; the pointer's row is kept for on-hover buttons.
    const rowBox = (key, i, fn) => {
      const on = this.open === key, picked = this.keys && this.at === i;
      return v_flex().id(`row-${key}`).flex_none().w_full().min_w(0).overflow_hidden().px(8).py(6).gap(2).rounded(8).cursor_pointer().border_1()
        .bg(on || picked ? t.raised : t.background).border_color(on ? t.accent : t.background).hover((s) => s.bg(t.hover))
        .on_hover((h, cx) => { this.hover = h ? key : this.hover === key ? null : this.hover; cx.notify(); })
        .on_click((_e, cx) => { this.at = i; this.keys = false; fn(cx); });
    };
    // The top of a list: why the last ask failed (the older list stays under it),
    // or the script's own error for this agent.
    const problems = (kind, a) => {
      if (this.err[kind] && this.data[kind]) kids.push(dim(`Couldn't refresh: ${this.err[kind]}`, t.ansi1));
      if (a?.error) kids.push(dim(a.error, t.ansi1));
    };
    // Nothing yet: Loading…, or why not.
    const waiting = (kind) => {
      if (this.data[kind]) return false;
      kids.push(this.err[kind] ? dim(this.err[kind], t.ansi1) : dim("Loading…"));
      return true;
    };

    // In Browse, what to do after installing comes first.
    if (this.browse && this.notice) kids.push(h_flex().id("browse-notice").my(4).px(10).py(6).gap(8).items_center().rounded(8)
      .bg(wash(t.accent, "1f") ?? t.raised).text_size(12).text_color(t.foreground)
      .child(div().flex_1().min_w(0).whitespace_normal().child("Installed. Restart running agents, or run /reload-plugins in them, to pick it up."))
      .child(close("browse-notice-x", () => { this.notice = false; })));
    if (missing) kids.push(dim(`${LABEL[agent]} isn't installed on this computer`));
    else if (this.tab === "skills" && !waiting("skills")) {
      const a = A("skills");
      problems("skills", a);
      const list = (a?.skills ?? []).filter((s) => matches(q, s.name, s.description, s.from));
      const catalog = a?.catalog ?? [];
      if (this.browse) kids.push(fold("skills", "Installed", (a?.skills ?? []).length));
      if (showMine("skills")) {
      if (a && !(a.skills ?? []).length) kids.push(dim("No skills yet"));
      else if (!list.length && q) kids.push(dim("No skill matches"));
      for (const s of list) {
        const key = `${agent}:s:${s.path}`, i = reg(key, (cx) => this.read(s, cx));
        // On or off (Claude Code's skillOverrides): an off skill isn't offered to
        // the agent or as a /command, from the next session (or /reload-plugins).
        // It flips at once; the setting is written meanwhile (flipped back if it fails).
        const sw = agent === "claude" && s.key ? this.skillSwitch(t, key, s, (cx) => {
          const was = s.off;
          s.off = !was;
          this.notice = true;
          this.act(key, null, "claude", ["skill", was ? "on" : "off", s.key], cx, null, null, () => { s.off = was; });
        }) : null;
        kids.push(rowBox(key, i, (cx) => this.read(s, cx))
          .child(h_flex().gap(6).items_center()
            .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(s.off ? t.dim : t.foreground).child(s.name))
            .when(Boolean(s.from), (el) => el.child(badge(s.from)))
            .when(Boolean(sw), (el) => el.child(sw)))
          .when(Boolean(s.description), (el) => el.child(twoLines(s.description))));
        if (this.fail[key]) kids.push(failLine(key));
      }
      }
      // Browse: skills in the marketplaces' plugins not installed yet (what's on
      // disk; extensions.py's catalog). Install installs the plugin a skill is in;
      // a click reads its SKILL.md first.
      if (this.browse && agent !== "claude") kids.push(dim(`Browse ${LABEL[agent]}'s skills with /skills in ${LABEL[agent]}.`));
      if (this.browse && agent === "claude") {
        const found = catalog.filter((s) => matches(q, s.name, s.description, s.plugin, s.pluginDescription));
        kids.push(heading("Add skills", catalog.length));
        kids.push(sub("Each comes in a plugin. Install adds it."));
        if (!found.length) kids.push(dim(q ? "No skill in the marketplaces matches" : "Nothing more to add"));
        for (const s of found) {
          const key = `${agent}:c:${s.path}`, i = reg(key, (cx) => this.read(s, cx)), pk = `${agent}:a:${s.plugin}`;
          const install = (cx) => this.act(pk, "Installing…", agent, ["plugin", "install", s.plugin], cx, (cx) => this.pluginChanged(cx),
            (cx) => this.terminal(`Install: ${s.plugin.split("@")[0]}`, agent, ["plugin", "install", s.plugin], cx));
          kids.push(rowBox(key, i, (cx) => this.read(s, cx))
            .child(h_flex().gap(6).items_center()
              .child(div().flex_1().min_w(0).truncate().text_size(13).child(s.name))
              .child(badge(s.from))
              .child(button(`install-${key}`, "Install", install, { busy: this.busy[pk], strong: true })))
            .when(Boolean(s.description), (el) => el.child(twoLines(s.description))));
          if (this.fail[pk]) kids.push(failLine(pk));
        }
      }
    } else if (this.tab === "markets" && !waiting("plugins")) {
      // Where plugins (and their skills) come from: add one, update or remove it.
      const a = A("plugins"), mine = agent === "claude" && a?.manage !== false;
      if (!mine) kids.push(dim(`Manage ${LABEL[agent]}'s marketplaces in ${LABEL[agent]} itself.`));
      else {
        const markets = (a?.marketplaces ?? []).filter((m) => matches(q, m.name, m.repo, m.source));
        const have = new Set((a?.marketplaces ?? []).map((m) => (m.repo ?? "").toLowerCase()));
        kids.push(heading("Add a marketplace", null));
        kids.push(v_flex().px(8).pb(6).gap(4)
          .child(Input.new(this.market).h(28).px(9).rounded(7).bg(t.raised).text_size(12.5).text_color(t.foreground))
          .child(div().text_size(12).line_height("16px").text_color(t.dim).child(this.busy["claude:mk:add"] ?? "A GitHub owner/repo, a URL or a folder · Enter adds it")));
        for (const key of Object.keys(this.fail).filter((k) => k === "claude:mk:add")) kids.push(failLine(key));
        const sugg = SUGGESTED.filter((x) => !have.has(x.repo.toLowerCase()) && matches(q, x.repo, x.about));
        if (sugg.length) {
          kids.push(heading("Suggested", null));
          for (const x of sugg) {
            const key = `claude:mk:s:${x.repo}`;
            kids.push(h_flex().id(`sugg-${x.repo}`).px(8).py(6).gap(8).items_center().rounded(8)
              .child(v_flex().flex_1().min_w(0).child(div().truncate().text_size(13).child(x.repo)).child(div().truncate().text_size(11.5).text_color(t.muted).child(x.about)))
              .child(button(`sugg-add-${x.repo}`, "Add", (cx) => this.act(key, "Adding…", "claude", ["plugin", "marketplace", "add", x.repo], cx, (cx) => { this.load("plugins", cx, true); this.load("skills", cx); }), { busy: this.busy[key], strong: true })));
            if (this.fail[key]) kids.push(failLine(key));
          }
        }
        kids.push(heading("Your marketplaces", (a?.marketplaces ?? []).length,
          link("market-update-all", this.busy["claude:mk:update"] ?? "Update all", (cx) => {
            if (!this.busy["claude:mk:update"]) this.act("claude:mk:update", "Updating…", "claude", ["plugin", "marketplace", "update"], cx, (cx) => { this.load("plugins", cx, true); this.load("skills", cx); });
          })));
        if (!markets.length) kids.push(dim(q ? "No marketplace matches" : "No marketplaces yet"));
        for (const m of markets) {
          const key = `claude:mk:${m.name}`;
          const mine2 = (a?.installed ?? []).filter((p) => p.marketplace === m.name).length;
          kids.push(h_flex().id(`mk-${m.name}`).px(8).py(6).gap(8).items_center().rounded(8).hover((x) => x.bg(t.hover))
            .child(v_flex().flex_1().min_w(0)
              .child(div().truncate().text_size(13).child(m.name))
              .child(div().truncate().text_size(11.5).text_color(t.dim).child([m.repo ?? m.source, mine2 ? `${mine2} installed` : ""].filter(Boolean).join(" · "))))
            .child(h_flex().flex_none().gap(0).items_center()
              .child(this.miniIcon(t, `mku-${m.name}`, this.busy[key] === "Updating…" ? svg(`${ICON}/refresh.svg`).size(13).spin(900) : svg(`${ICON}/update.svg`).size(13), "Update",
                (cx) => this.act(key, "Updating…", "claude", ["plugin", "marketplace", "update", m.name], cx, (cx) => { this.load("plugins", cx, true); this.load("skills", cx); })))
              .child(this.miniIcon(t, `mkr-${m.name}`, svg(`${ICON}/uninstall.svg`).size(13), "Remove", () => { this.asking = key; }))));
          if (this.asking === key) kids.push(h_flex().id(`ask-${key}`).mx(8).mb(4).px(10).py(7).gap(8).items_center().rounded(8)
            .border_1().border_color(t.ansi1).text_size(12)
            .child(div().flex_1().min_w(0).whitespace_normal().child(`Remove ${m.name}? Its plugins can't be installed or updated from it after.`))
            .child(button(`ask-yes-${key}`, "Remove", (cx) => { this.asking = null; this.act(key, "Removing…", "claude", ["plugin", "marketplace", "remove", m.name], cx, (cx) => { this.load("plugins", cx, true); this.load("skills", cx); }); }, { tone: t.ansi1 }))
            .child(button(`ask-no-${key}`, "Cancel", () => { this.asking = null; })));
          if (this.fail[key]) kids.push(failLine(key));
        }
      }
    } else if (this.tab === "plugins" && !waiting("plugins")) {
      // `do` takes plugin commands for Claude Code only; Codex's come read-only
      // (manage: false), without its catalog, which takes minutes to list.
      const a = A("plugins"), mine = agent === "claude" && a?.manage !== false;
      if (!a && agent === "codex") kids.push(dim("Over9k can't list Codex's plugins yet"));
      else {
        problems("plugins", a);
        if (this.browse) kids.push(fold("plugins", "Installed", (a?.installed ?? []).length));
        if (showMine("plugins")) {
        if (this.notice && !this.browse) kids.push(h_flex().id("plugin-notice").mx(0).my(4).px(10).py(6).gap(8).items_center().rounded(8)
          .bg(wash(t.accent, "1f") ?? t.raised).text_size(12).text_color(t.foreground)
          .child(div().flex_1().min_w(0).whitespace_normal().child("Restart running agents, or run /reload-plugins in them, to pick this up."))
          .child(close("notice-x", () => { this.notice = false; })));
        // Installed: click to see what it adds and its buttons.
        const inst = (a?.installed ?? []).filter((p) => matches(q, p.name, p.marketplace, p.description));
        if (!(a?.installed ?? []).length) kids.push(dim("No plugins installed"));
        else if (!inst.length) kids.push(dim("No installed plugin matches"));
        for (const p of inst) {
          const key = `${agent}:p:${p.id}`, i = reg(key, toggle(key), true), on = this.open === key, what = adds(p.has);
          kids.push(rowBox(key, i, toggle(key))
            .child(h_flex().gap(6).items_center()
              .child(div().flex_shrink(1).min_w(0).max_w(180).truncate().text_size(13).text_color(p.enabled ? t.foreground : t.muted).child(p.name))
              .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(p.marketplace ?? ""))
              .when(Boolean(p.version) && p.version !== "unknown", (el) => el.child(div().flex_shrink(1).min_w(0).max_w(80).truncate().text_size(11).text_color(t.dim).child(p.version)))
              // On or off, as a skill's: Claude Code's plugin enable / disable.
              // Update (an up arrow) and Uninstall (a package, minus), close together;
              // Uninstall asks first, under the row.
              // Built-in plugins come with Claude Code: they update with it and can't be
              // removed, so only their switch.
              .when(mine && p.marketplace !== "builtin", (el) => el.child(h_flex().flex_none().gap(0).items_center()
                .child(this.miniIcon(t, `upd-${key}`, this.busy[key] === "Updating…" ? svg(`${ICON}/refresh.svg`).size(13).spin(900) : svg(`${ICON}/update.svg`).size(13), "Update",
                  (cx) => this.act(key, "Updating…", agent, ["plugin", "update", p.id], cx, (cx) => this.pluginChanged(cx))))
                .child(this.miniIcon(t, `rm-${key}`, svg(`${ICON}/uninstall.svg`).size(13), "Uninstall", () => this.confirm(`Uninstall ${p.name}?`,
                  "Its skills, commands and servers go too. Restart running agents, or run /reload-plugins in them, after.", `uninstall ${agent} ${p.id}`)))))
              .when(mine, (el) => el.child(this.skillSwitch(t, key, { off: !p.enabled }, (cx) => {
                // Flips at once; Claude Code's enable / disable runs meanwhile.
                const was = p.enabled;
                p.enabled = !was;
                this.act(key, null, agent, ["plugin", was ? "disable" : "enable", p.id], cx, (cx) => this.pluginChanged(cx), null, () => { p.enabled = was; });
              }))))
            .when(on, (el) => el
              .when(Boolean(p.description), (el) => el.child(div().pt(2).text_size(11.5).line_height("16px").whitespace_normal().text_color(t.muted).child(p.description)))
              .when(Boolean(what), (el) => el.child(div().text_size(11).text_color(t.dim).child(`Adds ${what}`)))
              // While Update or Uninstall runs: what it's doing.
              .when(mine && Boolean(this.busy[key]), (el) => el.child(h_flex().pt(4).child(button(`busy-${key}`, "", () => {}, { busy: this.busy[key] }))))));
          if (this.fail[key]) kids.push(failLine(key));
        }
        }
        if (this.browse) {
        // Browse: the catalog, most installed first, searched by the script.
        const avail = mine ? a?.available ?? [] : [];
        if (!mine) kids.push(dim(`Browse and install ${LABEL[agent]}'s plugins with /plugins in ${LABEL[agent]}.`));
        else kids.push(heading("Add plugins", null, this.loading.plugins ? div().text_color(t.dim).child(q ? "Searching…" : "Loading…") : null));
        if (mine && !avail.length && this.loading.plugins) kids.push(sub(q ? "Searching…" : "Loading plugins…"));
        if (mine && avail.length && a?.total != null) kids.push(h_flex().px(8).pb(6).gap(8).items_center().text_size(12).text_color(t.dim)
          .child(div().child(`${thousands(avail.length)} of ${thousands(a.total)}${q ? "" : " · most installed first"}`))
          .when(a.total > avail.length, (el) => el.child(link("catalog-more-top", "Show more", (cx) => { this.limit = avail.length + PAGE; this.load("plugins", cx); }))));
        if (mine && !avail.length && !this.loading.plugins) kids.push(dim(q ? "No plugin in the marketplaces matches" : "Nothing more to install"));
        for (const p of avail) {
          const key = `${agent}:a:${p.id}`, i = reg(key, toggle(key), true), on = this.open === key;
          const install = (cx) => this.act(key, "Installing…", agent, ["plugin", "install", p.id], cx, (cx) => this.pluginChanged(cx),
            (cx) => this.terminal(`Install: ${p.name}`, agent, ["plugin", "install", p.id], cx));
          kids.push(rowBox(key, i, toggle(key))
            .child(h_flex().gap(6).items_center()
              .child(div().flex_shrink(1).min_w(0).max_w(170).truncate().text_size(13).child(p.name))
              .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(p.marketplace ?? ""))
              .when(p.installs != null, (el) => el.child(div().flex_shrink(1).min_w(0).truncate().text_size(11).text_color(t.dim).child(`${count(p.installs)} install${p.installs === 1 ? "" : "s"}`)))
              .when(mine, (el) => el.child(button(`install-${key}`, "Install", install, { busy: this.busy[key], strong: true }))))
            .when(Boolean(p.description), (el) => el.child(on
              ? div().text_size(11.5).line_height("16px").whitespace_normal().text_color(t.muted).child(p.description)
              : twoLines(p.description)))
            .when(on && Boolean(p.version), (el) => el.child(div().text_size(11).text_color(t.dim).child(`Version ${p.version}`))));
          if (this.fail[key]) kids.push(failLine(key));
        }
        if (avail.length && a?.total != null && a.total > avail.length) kids.push(h_flex().px(8).py(6).gap(8).items_center().text_size(11.5).text_color(t.dim)
          .child(link("catalog-more", `Show more (${thousands(a.total - avail.length)} left)`, (cx) => { this.limit = avail.length + PAGE; this.load("plugins", cx); })));
        }
      }
    } else if (this.tab === "mcp" && !waiting("mcp")) {
      const a = A("mcp");
      problems("mcp", a);
      // Adding a server: in the panel, a "+ Add server" line atop the list; in
      // Browse, its own part, open.
      const addServerForm = () => {
      // + Add server: a name, and a URL or the command that starts it.
        const addKey = `${agent}:m:add`;
        if (this.adding !== "server") kids.push(h_flex().mt(6).px(4).child(link("server-add", "+ Add server", () => { this.adding = "server"; this.srvName.focus(); })));
        else kids.push(v_flex().mt(6).mx(0).p(8).gap(5).rounded(8).border_1().border_color(t.border)
          .child(div().text_size(11).text_color(t.dim).child(`New MCP server for ${LABEL[agent]}`))
          .child(Input.new(this.srvName).h(28).px(9).rounded(7).bg(t.raised).text_size(12.5).text_color(t.foreground))
          .child(Input.new(this.srvTarget).h(28).px(9).rounded(7).bg(t.raised).text_size(12.5).text_color(t.foreground))
          .child(div().text_size(11).line_height("15px").whitespace_normal().text_color(t.dim)
            .child("Enter adds it · Esc cancels"))
          .child(h_flex().gap(5)
            .child(button("server-add-go", "Add", (cx) => this.addServer(cx), { busy: this.busy[addKey], strong: true }))
            .child(button("server-add-cancel", "Cancel", () => { this.adding = null; delete this.fail[addKey]; }))));
  
        if (this.fail[addKey]) kids.push(failLine(addKey));
      };
      if (!this.browse) addServerForm();
      const list = !showMine("mcp") ? [] : (a?.servers ?? []).filter((s) => matches(q, s.name, s.target, s.note, s.source));
      if (this.browse) kids.push(fold("mcp", "Your servers", (a?.servers ?? []).length));
      if (showMine("mcp") && a && !(a.servers ?? []).length) kids.push(dim("No MCP servers"));
      else if (showMine("mcp") && !list.length && q) kids.push(dim("No server matches"));
      // Theme colours as the usage rows': green, amber, red; grey otherwise.
      const dot = { connected: t.ansi2, "needs-auth": t.ansi3, failed: t.ansi1 };
      for (const s of list) {
        const key = `${agent}:m:${s.name}`, i = reg(key, toggle(key), true), on = this.open === key, near = on || this.hover === key;
        // The hint stays until an MCP load that starts after this click answers.
        const signIn = (cx) => { this.hint[key] = this.seq.mcp ?? 0; this.terminal(`Sign in: ${s.name}`, agent, ["mcp", "login", s.name], cx); };
        const auth = s.status === "needs-auth", buttons = [];
        if (auth && !s.off) buttons.push(button(`auth-${key}`, "Authenticate", signIn, { strong: true }));
        else if (on && s.login) buttons.push(button(`login-${key}`, "Sign in again", signIn));
        // Log out and Remove as icons, close together (Remove asks first, under the
        // row); on/off for this folder as /mcp does it, flipped at once.
        const tools = h_flex().flex_none().gap(0).items_center()
          .when(Boolean(s.logout), (el) => el.child(this.miniIcon(t, `lo-${key}`, svg(`${ICON}/log-out.svg`).size(13), "Log out",
            (cx) => this.act(key, "Logging out…", agent, ["mcp", "logout", s.name], cx, (cx) => this.load("mcp", cx)))))
          .when(Boolean(s.remove), (el) => el.child(this.miniIcon(t, `rm-${key}`, svg(`${ICON}/uninstall.svg`).size(13), "Remove", () => { this.asking = key; })));
        const sw = agent === "claude" && s.switch ? this.skillSwitch(t, key, s, (cx) => {
          const was = s.off;
          s.off = !was;
          this.notice = true;
          this.act(key, null, "claude", ["mcp", "switch", was ? "on" : "off", s.name], cx, null, null, () => { s.off = was; });
        }) : null;
        kids.push(rowBox(key, i, toggle(key))
          .child(h_flex().gap(7).items_center()
            .child(div().size(7).flex_none().rounded(4).bg(dot[s.status] ?? t.dim))
            // "claude.ai Gmail" shows as Gmail: its badge says claude.ai.
            .child(div().flex_shrink(1).min_w(0).max_w(170).truncate().text_size(13).child(s.source === "claude.ai" ? s.name.replace(/^claude\.ai /, "") : s.name))
            .when(Boolean(s.source), (el) => el.child(badge(s.source)))
            .child(div().flex_1().min_w(0).truncate().text_right().text_size(11).text_color(t.dim).child(s.off ? "Off in this folder" : s.status === "connected" ? "" : s.note ?? ""))
            .child(tools).when(Boolean(sw), (el) => el.child(sw)))
          .when(Boolean(s.target), (el) => el.child(div().pl(14).text_size(11).text_color(t.dim)
            .when(!on, (el) => el.overflow_hidden().whitespace_nowrap().text_ellipsis_middle()).when(on, (el) => el.whitespace_normal())
            .child(s.target)))
          .when(on && Boolean(s.transport), (el) => el.child(div().pl(14).text_size(11).text_color(t.dim).child(s.transport === "stdio" ? "Runs on this computer" : s.transport.toUpperCase())))
          // While its command runs, only that: "Removing…".
          .when(buttons.length > 0 || Boolean(this.busy[key]), (el) => el.child(h_flex().pl(14).pt(4).gap(5).flex_wrap()
            .children(this.busy[key] ? [button(`busy-${key}`, "", () => {}, { busy: this.busy[key] })] : buttons))));
        // Signing in happens in a terminal tab; this shows the new state once it's done.
        if (this.asking === key) kids.push(h_flex().id(`ask-${key}`).mx(8).mb(4).px(10).py(7).gap(8).items_center().rounded(8)
          .border_1().border_color(t.ansi1).text_size(12)
          .child(div().flex_1().min_w(0).whitespace_normal().child(`Remove ${s.source === "claude.ai" ? s.name.replace(/^claude\.ai /, "") : s.name}?`))
          .child(button(`ask-yes-${key}`, "Remove", (cx) => { this.asking = null; this.act(key, "Removing…", agent, ["mcp", "remove", s.name], cx, (cx) => this.load("mcp", cx)); }, { tone: t.ansi1 }))
          .child(button(`ask-no-${key}`, "Cancel", () => { this.asking = null; })));
        if (this.hint[key] != null) kids.push(h_flex().id(`hint-${key}`).mt(2).ml(22).gap(6).items_center().text_size(11).text_color(t.dim)
          .child(div().child("Signed in there? Refresh to see it"))
          .child(link(`hint-refresh-${key}`, "Refresh", (cx) => this.load("mcp", cx), t.accent)));
        if (this.fail[key]) kids.push(failLine(key));
      }
      if (this.browse) { kids.push(heading("Add a server", null), sub("Paste a URL, or the command that starts it.")); addServerForm(); }
    }
    this.rows = rows;
    this.rowKid = rowKid;
    if (this.at >= rows.length) this.at = Math.max(0, rows.length - 1);

    // ── Header, tabs, search ────────────────────────────────────────
    const anyLoading = KINDS.some((k) => this.loading[k]);
    const segment = (a) => h_flex().id(`agent-${a}`).h(18).px(6).items_center().rounded(4).cursor_pointer()
      .when(a === agent, (el) => el.bg(t.raised).text_color(t.foreground)).when(a !== agent, (el) => el.text_color(t.dim))
      .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => { this.setAgent(a); cx.notify(); }).child(LABEL[a]);
    const n = (kind) => {
      const a = missing ? null : A(kind);
      const list = kind === "markets" ? (missing ? null : A("plugins"))?.marketplaces : kind === "skills" ? a?.skills : kind === "plugins" ? a?.installed : a?.servers;
      return Array.isArray(list) ? list.length : null;
    };
    // The list tabs, as the To-do panel's project tabs: plain text, the picked
    // one shaded, its count dim.
    const tabChip = (kind) => h_flex().id(`tab-${kind}`).h(20).px(7).gap(4).flex_none().items_center().rounded(5).cursor_pointer()
      .text_color(this.tab === kind ? t.foreground : t.muted).when(this.tab === kind, (el) => el.bg(t.raised))
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { this.setTab(kind, cx); cx.notify(); })
      .child(div().child(TITLE[kind])).when(n(kind) != null, (el) => el.child(div().text_color(t.dim).child(String(n(kind)))));
    return root
      .child(h_flex().h(42).flex_none().px(14).pr(10).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().flex_none().font_semibold().child(this.browse ? "Browse extensions" : "Extensions"))
        .when(both, (el) => el.child(h_flex().flex_none().gap(1).p(1).rounded(5).border_1().border_color(t.border).text_size(11)
          .child(segment("claude")).child(segment("codex"))))
        .child(div().flex_1())
        // Browse opens the window for finding more (on the tab you're on).
        .when(!this.browse && !missing, (el) => el.child(h_flex().id("ext-browse").h(22).px(7).gap(5).flex_none().items_center().rounded(5).cursor_pointer()
          .border_1().border_color(t.border).text_color(t.muted).text_size(11.5)
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => this.openBrowse(this.tab))
          .child(svg(`${ICON}/extensions.svg`).size(12)).child("Browse")))
        .child(iconButton("ext-refresh", svg(`${ICON}/refresh.svg`).size(14).when(anyLoading, (el) => el.spin(900)), anyLoading ? "Loading…" : "Refresh", (cx) => this.refresh(cx)))
        .when(Boolean(this.browse), (el) => el.child(iconButton("ext-close", svg("mods/pane/close.svg").size(13), "Close", () => closeOverlay(props()?.overlay)))))
      .child(h_flex().min_h(30).flex_none().gap(2).px(8).pt(5).items_center().text_size(11.5).children((this.browse ? BROWSE_TABS : KINDS).map(tabChip)))
      .child(v_flex().flex_none().px(8).pt(4).pb(4)
        .child(Input.new(this.search).h(30).px(9).rounded(8).bg(t.raised).text_size(13).text_color(t.foreground)))
      .child(v_flex().id("ext-scroll").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).px(8).pb(8).gap(1)
        .children(kids));
  }
}
