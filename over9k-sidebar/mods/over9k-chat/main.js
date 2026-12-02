// Chat mode: an agent's session drawn as a chat, like Claude's own app, in place
// of its terminal (chat-mode.js opens it as a zoomed pane beside the terminal,
// with props {terminal}). Your messages on the right in bubbles, the agent's
// replies as Markdown, each tool it used as one line in plain words ("Read
// main.js", "Ran the tests") that opens to show what it sent and what came back,
// and a composer at the bottom that types into the terminal.
//
// Any harness: everything that talks to the agent goes through its terminal (hc
// send, hc keys, hc interrupt, hc read), so sending, stopping and answering a
// question work the same for every agent. Only reading the conversation is the
// harness's own: chat.py turns its transcript into one shape (ADAPTERS there:
// Claude Code so far). An agent chat.py can't read yet shows its live screen.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, TextView, TextareaState, Textarea, ScrollHandle, Popup } from "gpui-base";
import { theme, hc, appHome, agents, readTextFile, props, run, window, settings, checking, pickFiles, setShared, layout } from "herdr";
// Folders in one form on Windows (paths.js; over9k's, copied).
import { exec, home, panes, focused, shared } from "./paths.js";
import { chatPane, leaveChat, claim } from "./chat-mode.js";

// Python 3 runs as "python3", else "python" (as on Windows): found once.
let PY = null;
const python = (args) => (PY ??= exec("python3", ["-c", "1"]).then((r) => (r?.code === 0 ? "python3" : "python"), () => "python"))
  .then((p) => exec(p, args));

const DIR = () => `${appHome()}/mods/over9k-chat`;
const ICON = (n) => `mods/over9k-chat/icons/${n}.svg`;
const pad = (n) => String(n).padStart(2, "0");
const hhmm = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : `${d.getHours()}:${pad(d.getMinutes())}`; };
const count = (n) => (n < 1000 ? String(n) : n < 1e6 ? `${(n / 1000).toFixed(n < 1e4 ? 1 : 0)}k` : `${(n / 1e6).toFixed(1)}M`);
const tilde = (p) => (p && p.startsWith(home()) ? `~${p.slice(home().length)}` : p ?? "");

// The harness an agent runs, as chat.py names it (null: not an agent).
export function harness(a) {
  if (!a) return null;
  if (a.app === "claude-code" || a.program?.key === "claude" || /claude/i.test(a.program?.name ?? "")) return "claude-code";
  return a.app || a.program?.key || "agent";
}

// Where a harness keeps the conversation running in a terminal, or null.
async function locate(h, terminal, cwd) {
  if (h !== "claude-code") return null;
  // The sidebar keeps ~/.cache/over9k/agents/<terminal>.json; on its own, ask
  // claude-info.py; else the newest conversation in Claude Code's folder for cwd.
  let info = await readTextFile(`${home()}/.cache/over9k/agents/${terminal}.json`).catch(() => null);
  if (!info) {
    const r = await python(["-I", `${DIR()}/claude-info.py`]).catch(() => null);
    try { info = JSON.stringify(JSON.parse(r?.stdout || "{}")[terminal] ?? null); } catch {}
  }
  try { const t = info && JSON.parse(info)?.transcript; if (t) return t; } catch {}
  return cwd ? `${home()}/.claude/projects/${cwd.replace(/[^A-Za-z0-9]/g, "-")}` : null;
}

// What the bottom of the screen says, for any harness: the live "working" line
// and, when the agent asks something, the question and its choices.
const RULE = /^[\s─━═—-]{12,}$/;
// A question's choice for writing your own answer.
const FREE = /^(?:type\s+(?:something|here|your\s+own)|other|something\s+else)\b/i;
function readScreen(text) {
  const lines = (text ?? "").replace(/\s+$/, "").split("\n").map((l) => l.replace(/\s+$/, "").replace(/^\s*[│┃]\s?|\s?[│┃]\s*$/g, ""));
  // Working: Claude Code's "✻ Thinking… (2m 5s · ↓ 1.2k tokens · esc to interrupt)",
  // Codex's "• Working (12s • esc to interrupt)".
  const back = [...lines].reverse();
  const live = back.find((l) => /\(\s*(?:\d+h\s*)?(?:\d+m\s*)?\d+s\s*[·•)]/.test(l))
    ?? back.find((l) => /esc to interrupt/.test(l) && !/mode|⏵|▸▸|shift\+tab/i.test(l))
    // Any spinner line, timer or not: "✻ Waiting for 1 background agent to finish".
    ?? back.find((l) => /^\s*[·✢✳✶✻✽*]\s+\S.*(…|\.\.\.|finish)/.test(l));
  // A question: the last block with a picked choice (❯ or ›) in it.
  const tail = lines.slice(-40);
  const at = tail.map((l) => /^\s*[❯›>]\s+\S/.test(l)).lastIndexOf(true);
  let ask = null;
  if (at >= 0) {
    let a = at, b = at;
    while (a > 0 && !RULE.test(tail[a - 1])) a--;
    while (b < tail.length - 1 && !RULE.test(tail[b + 1])) b++;
    const block = tail.slice(a, b + 1);
    const picked = at - a;
    // Choices: numbered lines ("1. Yes"), else the lines lined up with the picked
    // one's text, next to it ("❯ No, exit" over "  Yes, I trust this folder").
    const choiceRe = /^\s*([❯›>])?\s*(?:(\d+)[.)]\s+)?(.*\S)/;
    const numbered = block.some((l) => /^\s*[❯›>]?\s*\d+[.)]\s+\S/.test(l));
    const col = block[picked].search(/[❯›>]/) + 2;
    const lined = (l) => l.search(/\S/) === col || /^\s*[❯›>]\s/.test(l);
    let lo = picked, hi = picked;
    if (!numbered) {
      while (lo > 0 && lined(block[lo - 1])) lo--;
      while (hi < block.length - 1 && lined(block[hi + 1])) hi++;
    }
    const choices = [];
    block.forEach((l, i) => {
      const m = choiceRe.exec(l);
      const isChoice = m && (numbered ? Boolean(m[2]) : i >= lo && i <= hi);
      if (isChoice) choices.push({ line: i, key: m[2] ?? null, label: m[3], picked: Boolean(m[1]) });
    });
    const question = block.filter((l, i) => !choices.some((c) => c.line === i)).map((l) => l.trim()).filter(Boolean);
    ask = { question, choices, picked: choices.findIndex((c) => c.picked) };
  }
  // The mode, from the footer: "⏵⏵ auto mode on (shift+tab to cycle)", "⏸ plan mode on".
  const foot = back.map((l) => /^\s*[^\w\s]{1,2}\s+([a-z][a-z ]*?)\s+on\b/i.exec(l)).find(Boolean);
  const mode = foot ? foot[1].replace(/\s+mode$/i, "").replace(/^./, (c) => c.toUpperCase()) : null;
  // Tips: "⎿  Tip: Use /btw to ask a side question" under the spinner, wrapped onto
  // the lines after it; and the empty prompt's suggestion, ❯ Try "fix lint errors".
  let tip = null;
  const ti = lines.findLastIndex((l) => /^\s*(?:[⎿└※]\s*)?Tip:\s/.test(l));
  if (ti >= 0) {
    const parts = [lines[ti].replace(/^\s*(?:[⎿└※]\s*)?Tip:\s*/, "")];
    const pad = lines[ti].search(/Tip:/);
    for (let k = ti + 1; k < lines.length && lines[k].trim() && !RULE.test(lines[k]) && lines[k].search(/\S/) >= pad; k++) parts.push(lines[k].trim());
    tip = parts.join(" ").trim();
  }
  // Live details: "● high · ultracode · /effort" over the prompt, "Opus 5.5 · high" under it.
  const eff = back.map((l) => /\b(low|medium|high|xhigh|max|auto)\s+·\s+(?:(ultracode)\s+·\s+)?\/effort\b/.exec(l)).find(Boolean);
  const status = back.map((l) => /^\s*([A-Z][A-Za-z]+ \d+(?:\.\d+)?(?: \(1M\))?)\s+·\s+(low|medium|high|xhigh|max)\b/.exec(l)).find(Boolean);
  const details = { model: status ? status[1] : null, effort: eff ? eff[1] : status ? status[2] : null, ultracode: eff ? Boolean(eff[2]) : null };
  // What's typed at the CLI's prompt: the box between the last two rules, its
  // first line after "❯ " (placeholders like Try "…" aren't typing).
  let draft = null;
  const rules = lines.map((l, i) => (RULE.test(l) ? i : -1)).filter((i) => i >= 0);
  if (rules.length >= 2) {
    const box = lines.slice(rules[rules.length - 2] + 1, rules[rules.length - 1]);
    if (box.length && /^\s*[❯>]\s?/.test(box[0])) {
      const text = [box[0].replace(/^\s*[❯>]\s?/, ""), ...box.slice(1).map((l) => l.replace(/^ {2}/, ""))].join("\n").replace(/\s+$/, "");
      draft = /^Try "|^Press up to edit queued messages/.test(text) ? "" : text;
    }
  }
  const tryLine = [...lines].reverse().map((l) => /^\s*[❯>]\s+Try\s+"(.+)"\s*$/.exec(l)).find(Boolean);
  return { live: live ? live.replace(/^\s*\S\s+/, "").trim() : "", ask, mode, tip, draft, ...details, hint: tryLine ? tryLine[1] : null, lines: lines.filter((l, i, all) => l.trim() || (all[i - 1] ?? "").trim()).slice(-60) };
}

const MEDIA = () => `${appHome()}/mods/over9k-chat-media/`;
// The last read of each session, kept while Herdr runs: a chat opened again
// (switching CLI → Chat) draws at once from it, then only checks for what's new.
const LAST = new Map();
// Whether the shown layout frames its panes with Over9k's header (over9k-pane).
function barHasSwitch() {
  const find = (n) => (!n ? false : n.content?.pane?.header?.content?.mod === "over9k-pane" || (n.children ?? []).some(find));
  try { return find(layout()); } catch { return false; }
}
const HOLD = 350; // ms: a press longer than this is held (push-to-talk), not clicked
const DRAFTS = "over9k-chat.drafts"; // {terminal: {text, attach, at}}
const CLAUDE = "#D97757"; // the spinner's colour while it works, as in Claude's apps
const CLAUDE_LIGHT = "#F5C2A8"; // its shimmer
// The colour without its transparency: a translucent window (Over9k's option) shows
// the desktop through `background`; the chat reads better on the terminals' colour.
const solid = (c) => (/^#[0-9a-f]{8}$/i.test(c ?? "") ? c.slice(0, 7) : c);
const tint = (c, a) => (/^#[0-9a-f]{6}/i.test(c ?? "") ? c.slice(0, 7) + a : c);
// "12m", "1h 5m"; null once it's past.
function left(iso) {
  const s = Math.round((new Date(iso) - Date.now()) / 1000);
  if (isNaN(s) || s <= 0) return null;
  return s < 3600 ? `${Math.max(1, Math.floor(s / 60))}m` : `${Math.floor(s / 3600)}h ${Math.floor(s / 60) % 60}m`;
}
// A picture at most w×h, keeping its shape.
function fit(p, w, h) {
  if (!p?.w || !p?.h) return { w, h };
  const k = Math.min(1, w / p.w, h / p.h);
  return { w: Math.round(p.w * k), h: Math.round(p.h * k) };
}

export default class Chat extends View {
  init(_props, cx) {
    this.terminal = props()?.terminal ?? null;
    this.messages = [];
    this.earlier = 0;
    this.meta = {}; // model, effort, mode… as chat.py reads them
    this.controls = {}; // how to change them
    this.info = null; // the sidebar's facts on this agent (~/.cache/over9k/agents)
    this.path = null;
    this.size = null;
    this.note = "Loading…";
    const last = LAST.get(props()?.terminal);
    if (last) Object.assign(this, last, { note: last.messages?.length ? "" : last.note });
    this.unsupported = false;
    this.screen = null; // readScreen() of the terminal
    this.open = new Set(); // tool blocks, groups and cards opened ("m3-2", "g3-1")
    this.menu = null; // the details menu open: "model" | "effort"
    this.atEnd = true;
    this.shown = 0; // rows drawn last time, to follow new ones
    this.scroll = ScrollHandle.new();
    this.box = TextareaState.new({ placeholder: "Reply…" });
    this.box.set_auto_grow(1, 10);
    this.box.on("submit", (e, cx) => { if (e?.secondary) this.sendNow(cx); else if (!e?.shift) this.submit(cx); });
    // The / list: what's typed so far ("/rev"), and the row picked in it.
    this.commands = null; // [{name, description, source}] from chat.py commands
    this.slash = null;
    this.slashAt = 0;
    this.box.on("change", (_e, cx) => { if (!this.histing) this.histAt = null; if (!this.mirroring) this.typedAt = Date.now(); this.typed(cx); this.keepDraft(cx); });
    // Words arriving while the mic shows recording: Superwhisper stopped and pasted them.
    this.box.on("change", (_e, cx) => { if (this.recording && !this.micAt && this.recording !== "key") { this.recording = false; cx.notify(); } });
    // Files and pictures going with the next message: [{path, name, image}].
    this.attach = [];
    this.queue = []; // your messages sent, not yet in the transcript: [{text, at, queued}]
    this.box.on("paste_other", (_e, cx) => this.pasteImage(cx));
    // What you were writing outlives the view: a reload (a mod saved, Herdr
    // restarted) brings back the draft and its attachments, as a terminal keeps
    // what's typed at its prompt.
    const kept = (shared(DRAFTS) ?? {})[this.terminal];
    if (kept?.text) this.box.set_value(kept.text);
    if (Array.isArray(kept?.attach)) this.attach = kept.attach;
    if (checking()) return;
    // A chat just opened takes the pane's place now, and again right after the
    // split has landed, rather than at the first tick.
    if (!this.me()) { claim(this.terminal, "Chat"); for (const ms of [16, 60, 150, 300]) cx.timer.after(ms, (cx) => { if (!this.me() && claim(this.terminal, "Chat")) cx.notify(); }); }
    // Superwhisper on this Mac: the reply box gets a mic.
    if (window()?.platform === "macos")
      exec("test", ["-d", "/Applications/superwhisper.app"]).then((r) => { this.whisper = r?.code === 0; cx.notify(); }).catch(() => null);
    // Which side's key is down (Herdr says Cmd, not which Cmd): side.c, built once
    // into ~/.cache/over9k (fast enough for a tap), else side.py.
    if (window()?.platform === "macos") {
      const bin = `${home()}/.cache/over9k/side`;
      exec("sh", ["-c", '[ -x "$1" ] || { mkdir -p "$(dirname "$1")" && cc -O2 "$2" -framework ApplicationServices -o "$1"; } 2>/dev/null', "sh", bin, `${DIR()}/side.c`])
        .then((r) => { this.sideCmd = r?.code === 0 ? [bin] : null; }).catch(() => null);
    }
    // Superwhisper's push-to-talk key, as it stores it (a macOS keycode): which
    // modifier lights the mic while held. Herdr can't tell left from right.
    if (window()?.platform === "macos")
      exec("defaults", ["read", "com.superduper.superwhisper", "KeyboardShortcuts_pushToTalk"]).then((r) => {
        const code = +(/"carbonKeyCode\\?"\s*:\s*(\d+)/.exec(r?.stdout ?? "")?.[1] ?? NaN);
        this.talkKey = { 54: "platform", 55: "platform", 58: "alt", 61: "alt", 59: "control", 62: "control", 56: "shift", 60: "shift", 63: "function" }[code] ?? null;
        this.talkCode = code;
      }).catch(() => null);
    this.refresh(cx);
    cx.timer.every(1500, (cx) => this.tick(cx));
  }

  // Saved a moment after the last change (every mod re-renders on a shared write).
  keepDraft(cx) {
    this.draftAt = (this.draftAt ?? 0) + 1;
    const n = this.draftAt;
    cx.timer.after(400, () => {
      if (n !== this.draftAt || !this.terminal) return;
      const all = { ...(shared(DRAFTS) ?? {}) };
      const text = this.box.value();
      if (text || this.attach.length) all[this.terminal] = { text, attach: this.attach, at: Date.now() };
      else delete all[this.terminal];
      if (JSON.stringify(all[this.terminal] ?? null) !== JSON.stringify((shared(DRAFTS) ?? {})[this.terminal] ?? null)) setShared(DRAFTS, all);
    });
  }

  agent() { return agents().find((a) => a.address === this.terminal) ?? null; }
  // What the sidebar calls it: the pane's name, else the conversation's title, else
  // the terminal's (the agent's task), else the program.
  title() {
    const a = this.agent();
    const t = (a?.title ?? "").replace(/^[^\p{L}\p{N}]+/u, "").trim();
    return a?.pane_name || this.meta.title || (t && !/^(claude code|codex|pi)$/i.test(t) ? t : "") || a?.program?.name || "Agent";
  }
  me() { return chatPane(this.terminal); }

  tick(cx) {
    // The pane is called "Chat": the title is in the chat's own header, once.
    if (!this.me() && claim(this.terminal, "Chat")) cx.notify();
    // The chat takes the pane's place when it opens (claim) and once when it comes
    // back after a restart; after that, zoom and splits are yours.
    const mineNow = panes().find((p) => p.pane === this.me());
    if (mineNow && !this.placed) {
      this.placed = true;
      const others = panes().filter((p) => p.tab === mineNow.tab && p.pane !== mineNow.pane && p.terminal !== this.terminal);
      if (!mineNow.zoomed && !others.length) run("pane.zoom", { pane: mineNow.pane });
    }
    const own = panes().find((p) => p.pane === this.me());
    if (own && own.name !== "Chat" && !this.renamed) { this.renamed = true; run("pane.rename", { pane: own.pane, name: "Chat" }); }
    if (window() && !window().visible) return;
    // In a tab you aren't looking at: a gentler pace.
    const mine = panes().find((p) => p.pane === this.me());
    const away = mine && focused()?.tab !== mine.tab;
    this.ticks = (this.ticks ?? 0) + 1;
    if (away && this.ticks % 6) return;
    this.refresh(cx);
  }

  refresh(cx) {
    if (!this.terminal || this.busy) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const a = this.agent();
        const h = harness(a);
        // The screen, every time: the live line, a question, the mode as it is now
        // (and the whole chat when chat.py can't read this harness).
        const r0 = await hc(["read", this.terminal, "--lines", "0"]).catch(() => null);
        const before = JSON.stringify(this.screen ? { ...this.screen, lines: undefined } : null);
        this.screen = r0?.code === 0 ? readScreen(r0.stdout) : null;
        const screenChanged = before !== JSON.stringify(this.screen ? { ...this.screen, lines: undefined } : null);
        this.mirrorFromCli(cx);
        if (!a) { this.note = this.screen ? "" : "This session has ended"; cx.notify(); return; }
        try { this.info = JSON.parse(await readTextFile(`${home()}/.cache/over9k/agents/${this.terminal}.json`) ?? "null"); } catch { this.info = null; }
        // The header's context and cache: a redraw when the sidebar's facts change,
        // and each minute the cache's countdown moves (or it runs out).
        const facts = JSON.stringify([this.info, this.info?.cacheUntil ? left(new Date(this.info.cacheUntil * 1000).toISOString()) : left(this.meta?.cache_until)]);
        const factsChanged = facts !== this.facts;
        this.facts = facts;
        // Superwhisper running (the mic shows, and follows its key, only then).
        if (this.whisper) {
          const up = (await exec("pgrep", ["-x", "superwhisper"]).catch(() => null))?.code === 0;
          if (up !== this.whisperUp) { this.whisperUp = up; if (!up && this.recording) this.recording = false; cx.notify(); }
        }
        const cwd = panes().find((p) => p.terminal === this.terminal)?.cwd;
        // A new conversation in this terminal (/clear, /resume): the sidebar names
        // its transcript; the chat moves to it rather than keep reading the old one.
        const fresh = this.info?.transcript;
        const path = (fresh && fresh !== this.path ? fresh : null) ?? this.path ?? await locate(h, this.terminal, cwd);
        if (!path) { this.unsupported = true; this.note = ""; cx.notify(); return; }
        const media = MEDIA();
        const r = await python(["-I", `${DIR()}/chat.py`, h, path, path === this.path && this.size != null ? `${this.path}\t${this.size}` : "", "300", media, "mods/over9k-chat-media/"]).catch(() => null);
        let got = null;
        try { got = JSON.parse(r?.stdout ?? ""); } catch {}
        // Nothing new in the conversation: a redraw only if the screen changed (the
        // live line, a question, the mode), or the agent's state did.
        const st = `${this.agent()?.status}`;
        if (got?.same) { if (screenChanged || factsChanged || st !== this.lastStatus || this.unsupported) cx.notify(); this.lastStatus = st; return; }
        this.lastStatus = st;
        if (got?.error === "unsupported") { this.unsupported = true; this.note = ""; cx.notify(); return; }
        if (!Array.isArray(got?.messages)) { this.note = "Couldn't read this conversation"; cx.notify(); return; }
        // A new conversation in the same terminal (/clear): start over.
        if (this.path && got.path !== this.path) this.open.clear();
        this.messages = got.messages;
        this.earlier = got.earlier ?? 0;
        this.meta = got.meta ?? {};
        this.controls = got.controls ?? {};
        this.path = got.path ?? null;
        this.size = got.size ?? null;
        this.note = this.messages.length ? "" : "Nothing said yet";
        LAST.set(this.terminal, { messages: this.messages, earlier: this.earlier, meta: this.meta, controls: this.controls, path: this.path, size: this.size, screen: this.screen, note: this.note });
        cx.notify();
      } finally {
        this.busy = false;
      }
    });
  }

  // The CLI's draft, mirrored here: taken when you aren't typing here (2 s quiet)
  // and the box is empty or still holds what was mirrored last.
  mirrorFromCli(cx) {
    const cli = this.screen?.draft;
    if (cli == null || cli === this.lastCli) return;
    const mine = this.box.value();
    if (Date.now() - (this.typedAt ?? 0) > 2000 && (mine === "" || mine === (this.lastCli ?? ""))) {
      this.mirroring = true;
      this.box.set_value(cli);
      this.box.set_selected_range({ start: cli.length, end: cli.length });
      this.mirroring = false;
      cx.notify();
    }
    this.lastCli = cli;
  }

  type(text, cx) {
    cx.spawn(async (cx) => {
      // A draft at the CLI's prompt (typed there, mirrored here) goes first, so
      // the message isn't held behind it or sent twice: Ctrl+U clears a line,
      // Backspace joins the one above.
      const lines = (this.screen?.draft ?? "").split("\n").filter((_, i, a) => a.join("").length > 0);
      if (lines.length) {
        await hc(["keys", this.terminal, ...lines.slice(1).flatMap(() => ["ctrl+u", "backspace"]), "ctrl+u"]).catch(() => null);
        this.lastCli = "";
      }
      const r = await hc(["send", this.terminal, text]).catch(() => null);
      this.failed = r?.code === 0 ? null : (r?.stderr || "Couldn't send").trim();
      cx.notify();
      cx.timer.after(500, (cx) => this.refresh(cx));
    });
  }

  // Enter: with the / list open on a command not yet typed in full, it fills it in;
  // else it sends.
  submit(cx) {
    const pick = this.matches()[this.slashAt];
    if ((this.slash != null || this.mention != null) && pick && this.box.value().trim() !== pick.value.trim()) return this.complete(pick, cx);
    this.send(cx);
  }

  // The / commands this agent offers here, asked once (and again in another folder).
  loadCommands(cx) {
    const h = harness(this.agent());
    const cwd = panes().find((p) => p.terminal === this.terminal)?.cwd ?? "";
    if (this.commandsFor === `${h}\t${cwd}`) return;
    this.commandsFor = `${h}\t${cwd}`;
    cx.spawn(async (cx) => {
      const r = await python(["-I", `${DIR()}/chat.py`, "commands", h, cwd]).catch(() => null);
      try { this.commands = JSON.parse(r?.stdout ?? "").commands; } catch { this.commands = []; }
      cx.notify();
    });
  }

  // What's being typed decides the list: "/rev" at the start, commands; "@src/ma"
  // at the end, the folder's files.
  typed(cx) {
    const v = this.box.value();
    const slash = /^\/(\S*)$/.exec(v), at = /(?:^|\s)@([^\s]*)$/.exec(v);
    const was = `${this.slash}\t${this.mention}`;
    this.slash = slash ? slash[1].toLowerCase() : null;
    this.mention = !slash && at ? at[1].toLowerCase() : null;
    if (`${this.slash}\t${this.mention}` !== was) this.slashAt = 0;
    if (this.slash != null) this.loadCommands(cx);
    if (this.mention != null) this.loadFiles(cx);
    // Typing itself needs no redraw (the box draws its own text): only a list
    // opening, closing or filtering does.
    if (`${this.slash}\t${this.mention}` !== was || this.slash != null || this.mention != null || this.typedEmpty !== !v) cx.notify();
    this.typedEmpty = !v;
  }

  loadFiles(cx) {
    const cwd = panes().find((p) => p.terminal === this.terminal)?.cwd ?? "";
    if (this.filesFor === cwd && Date.now() - this.filesAt < 30000) return;
    this.filesFor = cwd;
    this.filesAt = Date.now();
    cx.spawn(async (cx) => {
      const r = await python(["-I", `${DIR()}/chat.py`, "files", cwd]).catch(() => null);
      try { this.files = JSON.parse(r?.stdout ?? "").files; } catch { this.files = []; }
      cx.notify();
    });
  }

  // The list for what's typed. Commands: names starting with it first, then the
  // rest that have it anywhere. Files: the name starting with it, then the path
  // having it, then its letters in order (as Claude Code matches).
  matches() {
    if (this.slash != null && this.commands) {
      const q = this.slash;
      const starts = this.commands.filter((c) => c.name.toLowerCase().startsWith(q) || c.name.toLowerCase().split(":").pop().startsWith(q));
      const rest = q ? this.commands.filter((c) => !starts.includes(c) && (c.name.toLowerCase().includes(q) || c.description.toLowerCase().includes(q))) : [];
      return [...starts, ...rest].slice(0, 40).map((c) => ({ label: `/${c.name}`, description: c.description, source: c.source, value: `/${c.name} `, whole: true }));
    }
    if (this.mention != null && this.files) {
      const q = this.mention, low = this.files.map((f) => [f, f.toLowerCase()]);
      const name = (f) => f.slice(f.lastIndexOf("/") + 1);
      const fuzzy = (f) => { let i = 0; for (const ch of f) if (ch === q[i]) i++; return i === q.length; };
      const a = low.filter(([, f]) => name(f).startsWith(q)), b = low.filter(([, f]) => !name(f).startsWith(q) && f.includes(q));
      const c = q.length > 1 ? low.filter(([, f]) => !f.includes(q) && fuzzy(f)) : [];
      return [...a, ...b, ...c].slice(0, 40).map(([f]) => ({ label: name(f), description: f, source: "", value: `@${f} `, whole: false }));
    }
    return [];
  }

  complete(c, cx) {
    const old = this.box.value();
    const v = c.whole ? c.value : old.replace(/@[^\s]*$/, c.value);
    this.box.set_value(v);
    this.box.set_selected_range({ start: v.length, end: v.length });
    this.slash = null;
    this.mention = null;
    this.box.focus();
    cx.notify();
  }

  // Dictation, through Superwhisper: superwhisper://record starts or stops it
  // (in the background, so the reply box keeps the keyboard and gets the words).
  // A click starts and the next click stops; held past HOLD, letting go stops it.
  whisperToggle() {
    this.box.focus();
    exec("/usr/bin/open", ["-g", "superwhisper://record"]).catch(() => null);
  }
  micDown(cx) {
    this.micAt = Date.now();
    if (this.recording) { this.recording = false; this.whisperToggle(); this.micAt = 0; }
    else { this.recording = "mic"; this.whisperToggle(); }
    cx.notify();
  }
  micUp(cx) {
    if (this.recording === "mic" && this.micAt && Date.now() - this.micAt > HOLD) { this.recording = false; this.whisperToggle(); cx.notify(); }
    this.micAt = 0;
  }
  // Whether the key down is Superwhisper's exact one (its side): true when that
  // can't be known (no helper, or a key without sides).
  whichSide() {
    if (![54, 55, 61, 58, 62, 59, 60, 56].includes(this.talkCode)) return Promise.resolve(true);
    const [cmd, args] = this.sideCmd ? [this.sideCmd[0], [String(this.talkCode)]] : null ?? [null, null];
    const run = cmd ? exec(cmd, args) : python(["-I", `${DIR()}/side.py`, String(this.talkCode)]);
    return run.then((r) => (r?.stdout ?? "").trim() === "1", () => true);
  }

  // Superwhisper's own push-to-talk (here right Cmd, held): the mic shows it
  // recording while Cmd is held on its own past a moment (not Cmd+C and the like).
  modifiers(e, cx) {
    // Only while Superwhisper is installed and running.
    if (!this.whisper || !this.whisperUp) return;
    // Superwhisper's key held on its own (no other modifier: not Cmd+C and the like).
    const k = this.talkKey, m = e.modifiers ?? {};
    const cmd = Boolean(k) && m[k] && ["platform", "alt", "control", "shift", "function"].every((x) => x === k || !m[x]);
    // As Superwhisper takes its key: a tap starts recording and the next tap stops
    // it; a hold records while held. With another key in between (Cmd+C), or the
    // other side's key (left Cmd when it's right Cmd), nothing.
    if (cmd && !this.cmdAt) {
      this.cmdAt = Date.now();
      this.cmdUsed = false;
      const n = this.cmdAt;
      this.sideOk = this.whichSide();
      cx.timer.after(HOLD, (cx) => this.sideOk.then((ok) => {
        if (ok && this.cmdAt === n && !this.cmdUsed && !this.recording) { this.recording = "key"; this.toggledAt = Date.now(); cx.notify(); }
      }));
    } else if (!cmd && this.cmdAt) {
      const tap = Date.now() - this.cmdAt < HOLD && !this.cmdUsed;
      this.cmdAt = 0;
      const side = this.sideOk ?? Promise.resolve(true);
      cx.spawn(async (cx) => {
        const ok = await side;
        if (this.recording === "key") { this.recording = false; this.toggledAt = Date.now(); } // a hold ends
        // A tap toggles, but not too soon after the last change, as Superwhisper
        // ignores those too: a stop within a second of starting, a start within
        // half a second of stopping.
        else if (tap && ok && Date.now() - (this.toggledAt ?? 0) >= (this.recording ? 1000 : 500)) {
          this.recording = this.recording === "tap" ? false : "tap";
          this.toggledAt = Date.now();
        }
        cx.notify();
      });
    }
  }

  copy(text, cx) {
    const os = window()?.platform;
    const cmd = os === "macos" ? "pbcopy" : os === "windows" ? "clip" : "wl-copy 2>/dev/null || xclip -selection clipboard";
    exec("sh", ["-c", `printf %s "$1" | ${cmd}`, "sh", text]).catch(() => null);
    this.copied = text;
    cx.timer.after(1200, (cx) => { if (this.copied === text) { this.copied = null; cx.notify(); } });
    cx.notify();
  }
  // Your message back in the box, to change and send again.
  edit(text, cx) {
    this.box.set_value(text);
    this.box.set_selected_range({ start: text.length, end: text.length });
    this.box.focus();
    this.keepDraft(cx);
    cx.notify();
  }

  // Under a message while the pointer is on it: Copy, and Edit for yours.
  actions(id, text, mine, t) {
    const btn = (key, label, fn) => div().id(`${id}-${key}`).px(6).h(22).flex().items_center().rounded(5).text_size(11.5).text_color(t.dim)
      .cursor_pointer().hover((x) => x.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => fn(cx)).child(label);
    // Floats just under the message, over the gap to the next: no space of its own.
    return h_flex().absolute().left(0).w_full().bottom(-20).gap(2).h(20).when(mine, (el) => el.justify_end())
      .when(this.hovered === id, (el) => el
        .child(btn("copy", this.copied === text ? "Copied" : "Copy", (cx) => this.copy(text, cx)))
        .when(mine, (el) => el.child(btn("edit", "Edit", (cx) => this.edit(text, cx)))));
  }

  addFiles(paths, cx) {
    const IMG = /\.(png|jpe?g|gif|webp|svg|bmp)$/i;
    for (const p of paths ?? []) if (p && !this.attach.some((a) => a.path === p)) this.attach.push({ path: p, name: p.split("/").pop(), image: IMG.test(p) });
    this.keepDraft(cx);
    cx.notify();
  }
  pick(cx) {
    cx.spawn(async (cx) => { const got = await pickFiles({ prompt: "Attach", multiple: true }).catch(() => null); if (got) this.addFiles(got, cx); });
  }
  // A picture pasted (no text on the clipboard): saved as a PNG beside the chat's
  // other pictures, and attached.
  pasteImage(cx) {
    const file = `${MEDIA()}paste-${Date.now()}.png`;
    const os = window()?.platform;
    const script = os === "macos"
      ? ["osascript", ["-e", `set f to open for access POSIX file "${file}" with write permission`, "-e", "write (the clipboard as «class PNGf») to f", "-e", "close access f"]]
      : ["sh", ["-c", 'mkdir -p "$(dirname "$1")"; (wl-paste -t image/png 2>/dev/null || xclip -selection clipboard -t image/png -o) > "$1"', "sh", file]];
    cx.spawn(async (cx) => {
      await exec("mkdir", ["-p", MEDIA()]).catch(() => null);
      const r = await exec(script[0], script[1]).catch(() => null);
      if (r?.code === 0) this.addFiles([file], cx);
      else { this.failed = "Couldn't read the picture on the clipboard"; cx.notify(); }
    });
  }

  // Steps through what you've said in this conversation. Returns whether it moved.
  history(step, cx) {
    const v = this.box.value();
    const sel = this.box.selected_range?.() ?? { start: 0, end: 0 };
    const atTop = !v.slice(0, sel.start).includes("\n"), atBottom = !v.slice(sel.end).includes("\n");
    if ((step > 0 && !atTop) || (step < 0 && !atBottom)) return false;
    const said = [...this.messages.filter((m) => m.role === "user" && m.text).map((m) => m.text), ...this.queue.map((q) => q.text)].reverse();
    const uniq = said.filter((x, i) => said.indexOf(x) === i);
    if (this.histAt == null) { if (step < 0) return false; this.histDraft = v; this.histAt = -1; }
    const next = this.histAt + step;
    if (next >= uniq.length) return true;
    this.histAt = next;
    const text = next < 0 ? this.histDraft ?? "" : uniq[next];
    if (next < 0) this.histAt = null;
    this.histing = true;
    this.box.set_value(text);
    this.box.set_selected_range({ start: text.length, end: text.length });
    this.histing = false;
    cx.notify();
    return true;
  }

  // Stops the agent, then sends: what Claude Code's queue can't do on its own.
  // Ctrl+Enter: stop the agent and send. What's typed goes with what's queued:
  // Claude Code puts queued messages back at its prompt when stopped, so Enter
  // there sends them first.
  sendNow(cx) {
    const typed = this.box.value().trim() || this.attach.length;
    if (this.agent()?.status !== "working") return typed ? this.send(cx) : null;
    if (!typed && !this.queue.length) return;
    cx.spawn(async (cx) => {
      await hc(["interrupt", this.terminal]).catch(() => null);
      await new Promise((ok) => cx.timer.after(400, () => ok()));
      const r = await hc(["read", this.terminal, "--lines", "0"]).catch(() => null);
      const prompt = [...(r?.stdout ?? "").split("\n")].reverse().find((l) => /^\s*[❯>]\s/.test(l));
      if (prompt && /^\s*[❯>]\s+\S/.test(prompt) && !/^\s*[❯>]\s+Try\s+"/.test(prompt)) await hc(["keys", this.terminal, "enter"]).catch(() => null);
      this.queue.forEach((q) => { q.queued = false; });
      if (typed) this.send(cx); else { cx.notify(); cx.timer.after(500, (cx) => this.refresh(cx)); }
    });
  }

  send(cx) {
    const typed = this.box.value().replace(/\s+$/, "");
    if ((!typed.trim() && !this.attach.length) || !this.terminal) return;
    // Attachments go as @mentions (Claude Code reads them, pictures included).
    // Your own answer to a question: into its box, then Enter (not a message).
    if (this.answer && this.agent()?.status === "blocked" && this.screen?.ask?.choices?.length) {
      if (!typed.trim()) return;
      this.box.set_value("");
      this.keepDraft(cx);
      this.answer = null;
      cx.spawn(async (cx) => {
        // --force: hc won't type into a waiting question otherwise.
        const r = await hc(["send", "--force", this.terminal, typed]).catch(() => null);
        this.failed = r?.code === 0 ? null : (r?.stderr || "Couldn't send").trim();
        cx.notify();
        cx.timer.after(400, (cx) => this.refresh(cx));
      });
      cx.notify();
      return;
    }
    const text = [typed, this.attach.map((a) => `@${a.path}`).join(" ")].filter(Boolean).join("\n\n");
    this.box.set_value("");
    this.attach = [];
    this.keepDraft(cx);
    this.slash = null;
    this.mention = null;
    this.histAt = null;
    this.atEnd = true;
    // Shown at once, until the transcript has it; queued when the agent is busy.
    this.queue.push({ text, at: new Date().toISOString(), queued: this.agent()?.status === "working" });
    this.type(text, cx);
    cx.notify();
  }

  // At the end, a row that grows or shrinks after it's drawn (its text laid out,
  // a picture loaded, a step opened) keeps the end in sight: else the chat stays
  // where it was until its next redraw, and jumps back then.
  follow(cx) {
    if (!this.atEnd || Date.now() - (this.wheelAt ?? 0) <= 150 || this.endIndex == null) return;
    this.scroll.scroll_to_item(this.endIndex);
    cx.notify();
  }

  keys(list, cx) {
    cx.spawn(async (cx) => { await hc(["keys", this.terminal, ...list]).catch(() => null); cx.timer.after(300, (cx) => this.refresh(cx)); });
  }

  stop(cx) {
    cx.spawn(async (cx) => { await hc(["interrupt", this.terminal]).catch(() => null); this.refresh(cx); });
  }

  // Answering a question: a numbered choice is its number; else move to it and Enter.
  // A choice to write your own answer ("Type something"): picked once (its number
  // pressed again would be typed into it), then the reply box takes the answer.
  // A click answers once: a double click would press the key again, into the
  // next question or the answer.
  choose(c, i, ask, cx) {
    if (FREE.test(c.label) || (this.answer && this.answer.line === c.line)) {
      this.answer = { line: c.line, label: c.label };
      this.box.focus();
      cx.notify();
      if (c.picked) return;
    } else this.answer = null;
    if (Date.now() - (this.choseAt ?? 0) < 1000) return;
    this.choseAt = Date.now();
    if (c.key) return this.keys([c.key], cx);
    const from = ask.picked < 0 ? 0 : ask.picked;
    const step = i > from ? "down" : "up";
    this.keys([...Array(Math.abs(i - from)).fill(step), "enter"], cx);
  }

  // Changing a detail: the harness's command for it ("/model sonnet"), or its key
  // pressed until the screen shows the one picked (the mode: Shift+Tab cycles it).
  change(field, value, cx) {
    const c = this.controls[field];
    this.menu = null;
    if (c?.send) this.type(c.send.replace("{}", value), cx);
    else if (c?.keys && c.options) {
      const label = c.options.find((o) => o[0] === value)?.[1];
      this.switching = label;
      cx.spawn(async (cx) => {
        try {
          for (let i = 0; i < 8; i++) {
            const r = await hc(["read", this.terminal, "--lines", "0"]).catch(() => null);
            const now = readScreen(r?.stdout).mode;
            // Can't see the footer (something over it): stop rather than press blind.
            if (!now) { this.failed = "Couldn't see the mode on the terminal's screen"; break; }
            if (now === label) break;
            await hc(["keys", this.terminal, ...c.keys]).catch(() => null);
            await new Promise((ok) => cx.timer.after(250, () => ok()));
          }
          // The one picked last is new sessions' default too.
          if (c.default) await python(["-I", `${DIR()}/chat.py`, "default", harness(this.agent()), field, value]).catch(() => null);
        } finally {
          this.switching = null;
          this.refresh(cx);
        }
      });
    } else if (c?.keys) this.keys(c.keys, cx);
    cx.notify();
  }

  openPath(target) {
    const os = window()?.platform;
    exec(os === "macos" ? "open" : os === "windows" ? "explorer" : "xdg-open", [target]).catch(() => null);
  }
  // A page the agent wrote, in Over9k's Preview (its preview.sh), else the browser.
  preview(path) {
    const sh = `${appHome()}/mods/over9k-preview/preview.sh`;
    const cwd = panes().find((p) => p.terminal === this.terminal)?.cwd;
    exec("sh", [sh, `file://${path}`, "side"], cwd ? { cwd } : {}).then((r) => { if (r?.code !== 0) this.openPath(path); }, () => this.openPath(path));
  }

  toggle(id, cx) { this.open.has(id) ? this.open.delete(id) : this.open.add(id); cx.notify(); }

  // ---- drawing -------------------------------------------------------------------

  mono() {
    const s = settings() ?? {};
    return s.terminal_font_family || s.terminal_font || s.font_family_mono || "Menlo";
  }

  code(text, id, t, color = t.muted, maxH = 320) {
    return div().id(id).w_full().max_h(maxH).overflow_y_scrollbar().px(10).py(8).rounded(6).bg(t.surface)
      .font_family(this.mono()).text_size(11.5).line_height("16px").text_color(color).whitespace_normal().child(text);
  }

  // An edit's lines, red and green.
  diff(text, id, t) {
    const lines = text.split("\n").slice(0, 400);
    return v_flex().id(id).w_full().max_h(360).overflow_y_scrollbar().py(6).bg(t.surface)
      .font_family(this.mono()).text_size(11.5).line_height("16px")
      .children(lines.map((l) => {
        const add = l.startsWith("+ "), del = l.startsWith("- ");
        return div().w_full().px(10).whitespace_normal()
          .when(add, (el) => el.bg(tint(t.ansi2, "22")).text_color(t.foreground))
          .when(del, (el) => el.bg(tint(t.ansi1, "22")).text_color(t.muted))
          .when(!add && !del, (el) => el.text_color(t.dim))
          .child(l || " ");
      }));
  }

  picture(p, id, t, w = 480, h = 320, f = null) {
    const s2 = fit(p, w, h);
    const on = this.hovered === id;
    const open = f?.path || `${appHome()}/${p.src}`;
    // Its size whether it has loaded or not: a picture still loading would
    // otherwise take no room, and the chat under it would jump.
    return div().id(id).relative().flex_none().w(s2.w).h(s2.h).rounded(10).overflow_hidden().cursor_pointer()
      .on_hover((h, cx) => { if (h ? this.hovered !== id : this.hovered === id) { this.hovered = h ? id : null; cx.notify(); } })
      .on_click(() => this.openPath(open))
      .child(image(p.src).w(s2.w).h(s2.h))
      .when(on && Boolean(f), (el) => el.child(h_flex().absolute().top(0).left(0).w(s2.w).px(10).py(6).gap(8).items_center()
        .bg(tint(solid(t.background), "cc"))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child(f.name))
        .child(div().flex_none().text_size(11.5).text_color(t.muted).child("Open"))));
  }


  // What the agent made, as a card: a file it wrote or changed (shown as it
  // reads: Markdown rendered, pictures drawn, code highlighted, edits in red and
  // green), or something it published.
  card(b, id, t) {
    const f = b.file, link = b.link;
    const on = this.open.has(id);
    const btn = (key, icon, label, fn) => h_flex().id(`${id}-${key}`).gap(5).items_center().px(8).h(24).rounded(6).text_size(12).text_color(t.muted)
      .border_1().border_color(t.border).cursor_pointer().hover((x) => x.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); fn(cx); })
      .child(svg(ICON(icon)).size(13).flex_none()).child(div().child(label));
    if (link?.url && !f) {
      return h_flex().w_full().gap(10).items_center().px(12).py(10).rounded(10).border_1().border_color(t.border).bg(t.surface)
        .child(div().size(30).flex_none().rounded(7).bg(t.raised).flex().items_center().justify_center().child(svg(ICON("globe")).size(15).text_color(t.muted)))
        .child(v_flex().flex_1().min_w(0).child(div().truncate().text_size(13).font_semibold().child(link.title || link.url))
          .when(Boolean(link.about), (el) => el.child(div().truncate().text_size(12).text_color(t.muted).child(link.about)))
          .child(div().truncate().text_size(11.5).text_color(t.dim).child(link.url)))
        .child(btn("open", "external-link", "Open", () => this.openPath(link.url)));
    }
    if (!f) return null;
    // A picture is just the picture; its name and Open float over it on hover.
    if (f.image && f.diff == null && !link) return this.picture(f.image, `${id}-img`, t, 480, 320, f);
    const what = f.diff != null ? "Edited" : f.text != null ? (f.kind === "image" ? "Drawn" : `${f.lines ?? 0} line${f.lines === 1 ? "" : "s"}`) : f.kind === "image" ? "Picture" : "";
    // Shown open: pictures, Markdown, edits (their lines), published pages; code and
    // text show their first lines, and all of it once the card is opened.
    const bodyShown = on || f.kind === "image" || f.kind === "markdown" || f.diff != null || link || f.text != null;
    let body = null;
    if (f.image) body = div().p(10).child(this.picture(f.image, `${id}-img`, t));
    else if (f.diff) body = this.diff(f.diff, `${id}-diff`, t);
    else if (f.kind === "markdown" && f.text != null) body = div().id(`${id}-md`).max_h(420).overflow_y_scrollbar().px(14).py(10).child(TextView.markdown(`${id}-mdv`, f.text).selectable(true).text_size(13.5));
    else if (f.text != null) {
      const all = f.text.split("\n"), cut = !on && all.length > 12;
      const shown = cut ? all.slice(0, 12).join("\n") : f.text;
      body = v_flex().w_full()
        .child(div().id(`${id}-code`).max_h(on ? 420 : 260).overflow_y_scrollbar().px(4).child(TextView.markdown(`${id}-cv${on ? "-all" : ""}`, "```" + (f.lang || "") + "\n" + shown + "\n```").selectable(true).text_size(12)))
        .when(cut, (el) => el.child(div().id(`${id}-more`).px(14).pb(8).text_size(11.5).text_color(t.dim).cursor_pointer().hover((x) => x.text_color(t.foreground))
          .on_click((_e, cx) => this.toggle(id, cx)).child(`Show all ${all.length} lines`)));
    }
    return v_flex().w_full().rounded(10).border_1().border_color(t.border).bg(t.surface).overflow_hidden()
      .child(h_flex().id(`${id}-head`).w_full().gap(10).items_center().px(12).py(8).cursor_pointer()
        .when(Boolean(body) && bodyShown, (el) => el.border_b(1).border_color(t.border))
        .on_click((_e, cx) => this.toggle(id, cx))
        .child(div().size(28).flex_none().rounded(7).bg(t.raised).flex().items_center().justify_center()
          .child(svg(ICON(f.kind === "image" ? "image" : link ? "globe" : "file")).size(14).text_color(t.muted)))
        .child(v_flex().flex_1().min_w(0)
          .child(div().truncate().text_size(13).font_semibold().child(link?.title || f.name))
          .child(div().truncate().text_size(11.5).text_color(t.dim).child([what, f.lang || f.kind, tilde(f.path)].filter(Boolean).join(" · "))))
        .when(Boolean(link?.url), (el) => el.child(btn("link", "external-link", "Open", () => this.openPath(link.url))))
        .when(f.kind === "html", (el) => el.child(btn("preview", "eye", "Preview", () => this.preview(f.path))))
        .when(!link, (el) => el.child(btn("open", "external-link", "Open", () => this.openPath(f.path)))))
      .when(Boolean(body) && bodyShown, (el) => el.child(body));
  }

  // One tool call: a line in plain words; open, what it sent and what came back.
  tool(b, id, t) {
    const on = this.open.has(id);
    const dot = b.pending ? t.working : b.error ? t.ansi1 : t.dim;
    return v_flex().gap(4)
      .child(h_flex().id(id).gap(7).items_center().py(2).cursor_pointer().text_size(12.5).text_color(t.muted)
        .hover((x) => x.text_color(t.foreground))
        .on_click((_e, cx) => this.toggle(id, cx))
        .child(svg(ICON(on ? "chevron-down" : "chevron-right")).size(12).flex_none().text_color(t.dim))
        .child(div().size(6).rounded(3).flex_none().bg(dot))
        .child(div().flex_none().max_w(420).truncate().child(b.title))
        .when(Boolean(b.detail) && b.detail !== b.title, (el) => el.child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim)
          .font_family(this.mono()).child(tilde(b.detail).split("\n")[0]))))
      .when(on, (el) => el.child(v_flex().pl(19).gap(6)
        .when(Boolean(b.detail) && (b.detail.includes("\n") || b.detail.length > 60), (el) => el.child(this.code(tilde(b.detail), `${id}-d`, t, t.foreground)))
        .when(Boolean(b.body) && !b.file?.diff, (el) => el.child(this.code(b.body, `${id}-b`, t)))
        // An agent's answer reads as a message; other results as they came.
        .when(Boolean(b.result) && /^(Agent|Task)$/.test(b.name) && !b.error, (el) => el.child(div().px(12).py(8).rounded(8).bg(t.surface)
          .child(TextView.markdown(`${id}-rm`, b.result).selectable(true).text_size(13))))
        .when(Boolean(b.result) && !(/^(Agent|Task)$/.test(b.name) && !b.error), (el) => el.child(this.code(b.result, `${id}-r`, t, b.error ? t.ansi1 : t.muted)))
        .when(!b.result && b.pending, (el) => el.child(div().text_size(11.5).text_color(t.dim).child("Running…")))));
  }

  // A run of tool calls: one line ("4 steps · Ran the tests"), open, each call.
  // What they made (files, pictures, links) shows under it either way.
  steps(run, mi, gi, t, last) {
    const made = run.flatMap((x) => [
      ...(x.b.file || x.b.link?.url ? [this.card(x.b, `c${mi}-${x.i}`, t)] : []),
      ...(x.b.images?.length && !x.b.file?.image ? [h_flex().flex_wrap().gap(8).children(x.b.images.map((p, k) => this.picture(p, `p${mi}-${x.i}-${k}`, t)))] : []),
      // A plan it proposes (plan mode): the plan itself, to read before you answer.
      ...(x.b.plan ? [v_flex().w_full().rounded(10).border_1().border_color(t.accent).bg(t.surface).overflow_hidden()
        .child(h_flex().gap(8).items_center().px(12).py(8).border_b(1).border_color(t.border)
          .child(svg(ICON("file")).size(14).text_color(t.accent)).child(div().font_semibold().text_size(13).child("Plan")))
        .child(div().id(`plan${mi}-${x.i}`).max_h(520).overflow_y_scrollbar().px(14).py(10)
          .child(TextView.markdown(`planv${mi}-${x.i}`, x.b.plan).selectable(true).text_size(13.5)))] : []),
      // Files the agent sent you: pictures drawn, the rest as files to open.
      ...(x.b.sent?.files?.length ? [v_flex().gap(6)
        .when(Boolean(x.b.sent.caption), (el) => el.child(div().text_size(13).text_color(t.muted).child(x.b.sent.caption)))
        .child(h_flex().flex_wrap().gap(8).children(x.b.sent.files.map((f, k) => f.image
          ? this.picture(f.image, `s${mi}-${x.i}-${k}`, t, 300, 360, f)
          : h_flex().id(`sf${mi}-${x.i}-${k}`).gap(8).items_center().px(10).h(40).rounded(10).border_1().border_color(t.border).bg(t.surface).cursor_pointer()
            .hover((y) => y.bg(t.hover)).on_click(() => this.openPath(f.path))
            .child(svg(ICON("file")).size(14).text_color(t.muted))
            .child(v_flex().child(div().max_w(220).truncate().text_size(12.5).child(f.name)).child(div().text_size(10.5).text_color(t.dim).child(f.lang || f.kind))))))] : []),
    ]).filter(Boolean);
    let line;
    if (run.length === 1) line = this.tool(run[0].b, `m${mi}-${run[0].i}`, t);
    else {
      const id = `g${mi}-${gi}`;
      const on = this.open.has(id) || (last && run.some((x) => x.b.pending));
      const errs = run.filter((x) => x.b.error).length;
      const latest = run[run.length - 1].b;
      line = v_flex().gap(2)
        .child(h_flex().id(id).gap(7).items_center().py(2).cursor_pointer().text_size(12.5).text_color(t.muted)
          .hover((x) => x.text_color(t.foreground))
          .on_click((_e, cx) => this.toggle(id, cx))
          .child(svg(ICON(on ? "chevron-down" : "chevron-right")).size(12).flex_none().text_color(t.dim))
          .child(div().flex_none().child(`${run.length} steps`))
          .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`· ${latest.title}${errs ? ` · ${errs} failed` : ""}`)))
        .when(on, (el) => el.child(v_flex().pl(10).ml(5).gap(2).border_l(1).border_color(t.border)
          .children(run.map((x) => this.tool(x.b, `m${mi}-${x.i}`, t)))));
    }
    return v_flex().w_full().gap(8).child(line).children(made);
  }

  assistant(m, mi, t, last) {
    const parts = [];
    let run = [], gi = 0;
    const flush = () => { if (run.length) parts.push(this.steps(run, mi, gi++, t, last)); run = []; };
    m.blocks.forEach((b, i) => {
      if (b.kind === "tool") return run.push({ b, i });
      flush();
      if (b.kind === "text") parts.push(TextView.markdown(`m${mi}-${i}`, b.text).selectable(true).text_size(14).w_full());
      else if (b.kind === "note") parts.push(div().text_size(12).text_color(t.dim).child(b.text));
      else if (b.kind === "thinking") {
        const id = `m${mi}-${i}`, on = this.open.has(id);
        parts.push(v_flex().gap(4)
          .child(h_flex().id(id).gap(7).items_center().cursor_pointer().text_size(12.5).text_color(t.dim)
            .hover((x) => x.text_color(t.muted)).on_click((_e, cx) => this.toggle(id, cx))
            .child(svg(ICON(on ? "chevron-down" : "chevron-right")).size(12).flex_none())
            .child(div().child("Thought")))
          .when(on, (el) => el.child(div().pl(19).text_size(12.5).line_height("18px").text_color(t.muted).whitespace_normal().child(b.text))));
      }
    });
    flush();
    const said = m.blocks.filter((b) => b.kind === "text").map((b) => b.text).join("\n\n");
    return v_flex().w_full().gap(10).relative().id(`a${mi}`).on_hover((h, cx) => { const id = `a${mi}`; if (h ? this.hovered !== id : this.hovered === id) { this.hovered = h ? id : null; cx.notify(); } })
      // Copy once the answer's done (not on one still being written, over the spinner).
      .children(parts).when(Boolean(said) && !(last && this.agent()?.status === "working"), (el) => el.child(this.actions(`a${mi}`, said, false, t)));
  }

  user(m, mi, t) {
    const hover = (h, cx) => { const id = `u${mi}`; if (h ? this.hovered !== id : this.hovered === id) { this.hovered = h ? id : null; cx.notify(); } };
    const pics = [...(m.images ?? []), ...(m.files ?? []).filter((f) => f.image).map((f) => f.image)];
    const docs = (m.files ?? []).filter((f) => !f.image);
    return v_flex().w_full().items_end().gap(6).relative().id(`um${mi}`).on_hover(hover)
      .when(pics.length > 0, (el) => el.child(h_flex().flex_wrap().justify_end().gap(6).children(pics.map((p, k) => this.picture(p, `u${mi}-${k}`, t, 220, 160)))))
      .when(docs.length > 0, (el) => el.child(h_flex().flex_wrap().justify_end().gap(6).children(docs.map((f, k) =>
        h_flex().id(`uf${mi}-${k}`).gap(8).items_center().px(10).h(36).rounded(10).border_1().border_color(t.border).bg(t.surface).cursor_pointer()
          .hover((x) => x.bg(t.hover)).on_click(() => this.openPath(f.path))
          .child(svg(ICON("file")).size(14).text_color(t.muted))
          .child(v_flex().child(div().max_w(200).truncate().text_size(12.5).child(f.name)).child(div().text_size(10.5).text_color(t.dim).child(f.lang || f.kind)))))))
      .when(Boolean(m.text), (el) => el.child(v_flex().max_w(560).min_w(0).px(14).py(9).rounded(16).bg(t.raised)
        .child(TextView.markdown(`u${mi}`, m.text).selectable(true).text_size(14).w_full())))
      .when(Boolean(m.text) && !m.pending, (el) => el.child(this.actions(`u${mi}`, m.text, true, t)))
      // Waiting for the agent: say so, and under the newest, how to send them now.
      .when(Boolean(m.queued), (el) => el.child(h_flex().gap(6).items_center().text_size(11.5).text_color(t.dim)
        .child(div().child("Queued"))
        .when(Boolean(m.latest), (el) => el.child(div().child("·"))
          .child(div().id(`now-${mi}`).text_color(t.muted).cursor_pointer().hover((x) => x.text_color(t.foreground))
            .on_click((_e, cx) => this.sendNow(cx)).child("Ctrl+Enter to send now")))));
  }

  // The agent asks something (a permission, a choice): the question and its choices.
  ask(s, t) {
    const a = s.ask;
    return v_flex().w_full().gap(8).p(12).rounded(12).border_1().border_color(t.blocked).bg(t.surface)
      .child(h_flex().gap(6).items_center().text_size(12).text_color(t.blocked).child(div().size(7).rounded(4).bg(t.blocked)).child("Needs you"))
      .when(Boolean(a?.question?.length), (el) => el.child(div().font_family(this.mono()).text_size(12).line_height("17px").text_color(t.foreground)
        .whitespace_normal().child(a.question.join("\n"))))
      .when(Boolean(a?.choices?.length), (el) => el.child(v_flex().gap(4).children(a.choices.map((c, i) =>
        h_flex().id(`choice-${i}`).px(10).py(6).gap(8).rounded(8).cursor_pointer().text_size(13)
          .bg(c.picked ? t.raised : t.background).border_1().border_color(c.picked ? t.accent : t.border)
          .hover((x) => x.bg(t.hover))
          .on_click((_e, cx) => this.choose(c, i, a, cx))
          .when(Boolean(c.key), (el) => el.child(div().flex_none().text_color(t.dim).child(c.key)))
          .child(div().flex_1().min_w(0).whitespace_normal().child(c.label))
          .when(FREE.test(c.label), (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child("Write it below")))))))
      // No choices found: the bottom of its screen, and the keys to answer with.
      .when(!a || !a.choices.length, (el) => el.child(this.screenBox(s.lines.slice(-16), t)))
      .child(h_flex().gap(6).children([["↑", "up"], ["↓", "down"], ["Enter", "enter"], ["Esc", "escape"]].map(([label, key]) =>
        div().id(`key-${key}`).px(8).py(3).rounded(6).border_1().border_color(t.border).text_size(11.5).text_color(t.muted).cursor_pointer()
          .hover((x) => x.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => this.keys([key], cx)).child(label))));
  }

  screenBox(lines, t) {
    return div().w_full().px(10).py(8).rounded(8).bg(t.background).border_1().border_color(t.border)
      .font_family(this.mono()).text_size(11.5).line_height("15px").text_color(t.muted).whitespace_normal().child(lines.join("\n"));
  }

  button(id, icon, label, t, fn) {
    return h_flex().id(id).gap(5).items_center().px(8).h(26).rounded(7).text_size(12).text_color(t.muted).cursor_pointer()
      .hover((x) => x.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); fn(cx); })
      .child(svg(ICON(icon)).size(14).flex_none())
      .when(Boolean(label), (el) => el.child(div().child(label)));
  }

  // The mic: lit and pulsing while recording.
  mic(t) {
    const on = Boolean(this.recording);
    return div().id("dictate").size(28).flex_none().rounded(14).flex().items_center().justify_center().cursor_pointer()
      .when(on, (el) => el.bg(tint(CLAUDE, "33")).text_color(CLAUDE))
      .when(!on, (el) => el.text_color(t.muted).hover((x) => x.bg(t.hover).text_color(t.foreground)))
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.micDown(cx); })
      // Letting go anywhere stops a held recording (not only over the mic).
      .on_window_mouse_up("left", (_e, cx) => { if (this.micAt) this.micUp(cx); })
      .child(on ? svg(ICON("mic")).size(14).loop("opacity", { from: 1, to: 0.35, period: 900 }) : svg(ICON("mic")).size(14));
  }

  // A detail under the reply box: model, effort, mode… Clickable when the harness
  // says how to change it.
  chip(id, icon, label, t, fn, on = false, shrink = false) {
    return h_flex().id(id).gap(5).items_center().px(7).h(24).rounded(6).text_size(12)
      .when(!shrink, (el) => el.flex_none()).when(shrink, (el) => el.flex_shrink(1).min_w(0))
      .text_color(on ? t.foreground : t.muted).when(on, (el) => el.bg(t.hover))
      .when(Boolean(fn), (el) => el.cursor_pointer().hover((x) => x.bg(t.hover).text_color(t.foreground))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); fn(cx); }))
      .when(Boolean(icon), (el) => el.child(svg(ICON(icon)).size(13).flex_none()))
      .child(div().truncate().child(label));
  }

  // A detail's menu (mode, model, effort), above the reply box: each choice with
  // its line on what it is, a tick on the one in use. Models as Claude Code's
  // /model lists them, the older ones under "More models"; effort with Ultracode
  // as its own switch, as Claude Code's /effort has it.
  options(field, current, t, toggled = false) {
    const c = this.controls[field];
    if (!c?.options) return null;
    const now = (current ?? "").toLowerCase();
    const modelId = this.meta.model_id;
    const isNow = (o) => field === "model"
      ? (o[4] && o[4] === modelId && !this.screen?.model) || o[1].toLowerCase() === now
      : now === o[0] || now === o[1].toLowerCase();
    const row = (id, label, about, on, fn, dim = false) => h_flex().id(id).px(8).py(5).gap(8).items_center().rounded(6)
      .cursor_pointer().text_size(13).hover((x) => x.bg(t.hover)).on_click((_e, cx) => fn(cx))
      .child(v_flex().flex_1().min_w(0).child(div().when(dim, (el) => el.text_color(t.muted)).child(label))
        .when(Boolean(about), (el) => el.child(div().truncate().text_size(11.5).text_color(t.dim).child(about))))
      .when(on, (el) => el.child(svg(ICON("check")).size(13).flex_none().text_color(t.accent)));
    const main = c.options.filter((o) => !o[3]), more = c.options.filter((o) => o[3]);
    const showMore = this.moreModels || more.some(isNow);
    const head = { model: "Model · also new sessions' default", effort: "Effort", mode: "Mode · new sessions start in the one you pick" }[field] ?? field;
    const left = field === "mode";
    // The list scrolls in a box that fits above the chip (the pane's height less
    // the reply box). The wheel is kept from the chat behind by the menu's frame,
    // not the list: a wheel handler on the scrolling element itself swallows the
    // wheel before it scrolls.
    // Kept well inside the space above the chip: taller, and the window's edge
    // would cut off its end instead of letting it scroll there.
    const room = Math.max(140, Math.min(380, (this.height ?? 700) - 300));
    const items = v_flex().id(`menu-${field}-list`).h(Math.min(room, this.menuHeight(c, showMore))).min_h(0).overflow_y_scrollbar().gap(1).pb(2)
      .children(main.map((o) => row(`opt-${field}-${o[0]}`, o[1], o[2], isNow(o), (cx) => this.change(field, o[0], cx))))
      .when(more.length > 0, (el) => el
        .child(h_flex().id(`more-${field}`).px(8).py(5).gap(6).items_center().rounded(6).cursor_pointer().text_size(12.5).text_color(t.muted)
          .hover((x) => x.bg(t.hover)).on_click((_e, cx) => { this.moreModels = !showMore; cx.notify(); })
          .child(svg(ICON(showMore ? "chevron-down" : "chevron-right")).size(12)).child(div().child("More models")))
        .when(showMore, (el) => el.children(more.map((o) => row(`opt-${field}-${o[0]}`, o[1], o[2], isNow(o), (cx) => this.change(field, o[0], cx), true)))))
      .when(Boolean(c.toggle), (el) => el
        .child(div().h(1).mx(6).my(3).bg(t.border))
        .child(row(`opt-${field}-${c.toggle.name}`, c.toggle.label, c.toggle.about, toggled, (cx) => this.flip(field, !toggled, cx))));
    return v_flex().id(`menu-${field}`).mb(6)
      .w(field === "model" ? 320 : 240).p(4).gap(1).rounded(10).bg(solid(t.popover ?? t.raised)).border_1().border_color(t.border)
      .shadow_lg().on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_scroll_wheel((_e, cx) => cx.stop_propagation())
      .child(div().px(8).pt(4).pb(2).text_size(11).text_color(t.dim).child(head))
      .child(items);
  }

  // How tall a menu's rows are all together (so a short list isn't padded out).
  // "More models" counts open when it shows open (the model in use is in it), and a
  // row without a line under it (Mythos) is shorter: otherwise the list's end is cut.
  menuHeight(c, showMore) {
    const more = c.options.filter((o) => o[3]);
    const shown = [...c.options.filter((o) => !o[3]), ...(showMore ? more : [])];
    return shown.reduce((h, o) => h + (o[2] ? 44 : 30) + 1, 0) + (more.length ? 31 : 0) + (c.toggle ? 7 + 45 : 0) + 4;
  }

  // A switch beside a detail's choices (Ultracode beside effort): its command for on or off.
  flip(field, on, cx) {
    const t = this.controls[field]?.toggle;
    this.menu = null;
    if (t) this.type(on ? t.on : t.off, cx);
    cx.notify();
  }

  // While it works: Claude Code's spinner, and what the agent says it's doing.
  working(t) {
    const live = (this.screen?.live ?? "").replace(/\s*\((?:[^()]*\besc to interrupt\b[^()]*)\)\s*$/, "");
    const m = /^(.*?)\s*\((.*)\)\s*$/.exec(live);
    const what = (m ? m[1] : live) || "Thinking…";
    const facts = m ? m[2].split(/\s*[·•]\s*/).filter((x) => !/esc to interrupt/.test(x)).join(" · ") : "";
    // Claude Code's own spinner: its glyphs out and back, in a box of a fixed size
    // so the line doesn't shift as they change.
    return h_flex().gap(10).items_center()
      .child(div().w(18).h(20).flex_none().flex().items_center().justify_center().text_size(16).line_height("20px").text_color(CLAUDE)
        .frames(["·", "✢", "✳", "✶", "✻", "✽", "✽", "✻", "✶", "✳", "✢", "·"], 110))
      .child(this.shimmer(what))
      .when(Boolean(facts), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(facts)));
  }

  // The working word in Claude's orange with a light sweeping across it, as
  // Claude Code draws it: a lighter copy on top shows three letters at a time,
  // moving along (monospace, so the copy's letters sit on the word's).
  shimmer(word) {
    const chars = [...word];
    const n = chars.length + 6;
    // Each letter: orange, with a light copy right on top of it that shows only
    // while the sweep passes. One clock drives every copy, so they move as one.
    const cell = (c, j) => {
      const frames = Array.from({ length: n }, (_, k) => (Math.abs(j - (k - 3)) <= 1 ? c : "\u00a0"));
      return div().relative().flex_none()
        .child(div().text_color(CLAUDE).child(c === " " ? "\u00a0" : c))
        .child(div().absolute().top(0).left(0).text_color(CLAUDE_LIGHT).frames(frames, 70));
    };
    return h_flex().flex_none().font_family(this.mono()).text_size(13).line_height("18px").children(chars.map(cell));
  }

  // Claude Code's tip while it works, under the spinner.
  tipLine(t) {
    // As Claude Code writes it: "Tip: …", all in one dim colour.
    return div().pl(28).text_size(12).text_color(t.dim).whitespace_normal().child(`Tip: ${this.screen.tip}`);
  }

  // ↑/↓ move in the / list, Tab fills in the picked command, Esc closes the list.
  slashKeys(e, cx) {
    if (this.cmdAt) this.cmdUsed = true;
    // Ctrl+Enter (Cmd+Enter too): send now, stopping what it's doing.
    if (e.key === "enter" && (e.modifiers?.control || e.modifiers?.platform)) { cx.stop_propagation(); return this.sendNow(cx); }
    // ↑/↓ with no list open: your earlier prompts, newest first, as Claude Code's
    // history (from the top of the box going up, the bottom going down).
    if ((e.key === "up" || e.key === "down") && this.slash == null && this.mention == null && !e.modifiers?.shift) {
      if (this.history(e.key === "up" ? 1 : -1, cx)) { cx.stop_propagation(); return; }
    }
    const list = this.matches();
    if ((this.slash == null && this.mention == null) || !list.length) return;
    if (e.key === "down") this.slashAt = (this.slashAt + 1) % list.length;
    else if (e.key === "up") this.slashAt = (this.slashAt - 1 + list.length) % list.length;
    else if (e.key === "tab") return (cx.stop_propagation(), this.complete(list[this.slashAt], cx));
    else if (e.key === "escape") { this.slash = null; this.mention = null; }
    else return;
    cx.stop_propagation();
    cx.notify();
  }

  slashMenu(t) {
    const list = this.matches();
    // The frame keeps the wheel from the chat behind; the list inside scrolls.
    return div().id("slash-frame").mb(8).w(Math.min(720, Math.max(360, (this.width ?? 800) - 60)))
      .rounded(12).bg(solid(t.popover ?? t.raised)).border_1().border_color(t.border).shadow_lg().overflow_hidden()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_scroll_wheel((_e, cx) => cx.stop_propagation())
      .child(v_flex().id("slash-menu").max_h(320).overflow_y_scrollbar().p(4).gap(1).children(list.map((c, i) => h_flex().id(`slash-${i}`).px(10).py(5).gap(10).items_center().rounded(7).cursor_pointer()
        .when(i === this.slashAt, (el) => el.bg(t.hover)).hover((x) => x.bg(t.hover))
        .on_click((_e, cx) => this.complete(c, cx))
        .child(div().flex_none().max_w(260).truncate().text_size(13).font_family(this.mono()).child(c.label))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(c.description))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(c.source)))));
  }

  render(cx) {
    const t = { ...theme() };
    t.background = solid(t.background);
    const a = this.agent();
    const status = a?.status ?? "idle";
    const working = status === "working";
    const pane = this.me();
    const zoomed = panes().find((p) => p.pane === pane)?.zoomed;
    // Your message just sent, until the transcript has it.
    const msgs = this.messages;
    // Sent messages leave the queue once the transcript has them.
    // Matched without attachments (the conversation's copy has its @paths taken out
    // and shown as files), and on their start (Claude Code may tidy the rest).
    const bare = (x) => (x ?? "").replace(/(?:^|\s)@\S[^\n]*?(?= @\S|\n|$)/g, " ").replace(/\s+/g, " ").trim();
    const said = (q) => msgs.some((m) => {
      if (m.role !== "user" || new Date(m.at) < new Date(q.at) - 5000) return false;
      const a = bare(m.text), b = bare(q.text);
      return a === b || (a && b && (a.startsWith(b.slice(0, 60)) || b.startsWith(a.slice(0, 60)))) || (!b && (m.files?.length || m.images?.length));
    });
    this.queue = this.queue.filter((q) => !said(q) && Date.now() - new Date(q.at) < 30 * 60000);
    const lastQueued = this.queue.map((q) => q.queued).lastIndexOf(true);
    // Waiting ones as they'll read: attachments as their names, not their paths.
    const all = [...msgs, ...this.queue.map((q, k) => ({ role: "user", text: bare(q.text), at: q.at, images: [], pending: true, queued: q.queued, latest: k === lastQueued,
      files: [...(q.text.matchAll(/(?:^|\s)@(\S[^\n]*?)(?= @\S|\n|$)/g))].map((m) => ({ name: m[1].split("/").pop(), path: m[1], kind: /\.(png|jpe?g|gif|webp|svg)$/i.test(m[1]) ? "image" : "file" })) }))];
    const name = this.title();
    const words = { working: "Working", blocked: "Needs you", done: "Done", idle: "Ready" }[status] ?? "";
    const color = { working: t.working, blocked: t.blocked, done: t.done }[status] ?? t.dim;

    // The newest messages only (a long session is hundreds of them); more on asking.
    const from = Math.max(0, all.length - (this.showCount ?? 80));
    // Each message is named by its place in the whole session, not in the newest
    // 300 read: past 300, every new one would rename all the others, and each
    // would be laid out anew (the chat jumping as you send).
    const base = this.earlier ?? 0;
    const rows = all.slice(from).map((m, k) => { const i = from + k; return m.role === "user" ? this.user(m, base + i, t) : this.assistant(m, base + i, t, i === all.length - 1); });
    const keys = all.slice(from).map((_, k) => `msg-${base + from + k}`);
    const hidden = from + base;
    if (hidden) keys.unshift("show-earlier-row");
    if (hidden) rows.unshift(div().id("show-earlier").w_full().text_center().text_size(11.5).text_color(t.dim)
      .when(from > 0, (el) => el.cursor_pointer().hover((x) => x.text_color(t.foreground)).on_click((_e, cx) => { this.showCount = (this.showCount ?? 80) + 80; this.atEnd = false; cx.notify(); }))
      .child(from > 0 ? `Show earlier messages (${hidden})` : `${hidden} earlier messages not shown`));
    if (this.unsupported && this.screen) rows.push(v_flex().gap(6)
      .child(div().text_size(12).text_color(t.dim).child(`Over9k can't read ${a?.program?.name ?? "this agent"}'s conversation yet: its screen`))
      .child(this.screenBox(this.screen.lines, t)));
    if (this.unsupported && this.screen) keys.push("screen-row");
    if (status === "blocked" && this.screen) { rows.push(this.ask(this.screen, t)); keys.push("ask-row"); }
    // The spinner, its tip right under it, close to what came before.
    const tight = working ? rows.length : -1;
    // Only while its spinner is on screen: after a /model or /effort the agent can
    // still report working with no turn running.
    if (working && (this.screen?.live || !this.screen)) { rows.push(v_flex().gap(2).child(this.working(t)).when(Boolean(this.screen?.tip), (el) => el.child(this.tipLine(t)))); keys.push("working-row"); }
    // Follow the end when you're there and something new came.
    // Following: while you're at the end, every draw keeps the end in sight (an
    // answer growing, a new message, the spinner); scrolling up lets go of it.
    this.endIndex = (this.note ? 1 : 0) + rows.length; // the marker after the last row
    if (this.atEnd && Date.now() - (this.wheelAt ?? 0) > 150) this.scroll.scroll_to_item(this.endIndex);
    this.shown = rows.length;

    // The details, as the agent's own app shows them.
    // The sidebar's facts only when they're about this conversation (not one before /clear).
    const meta = this.meta, info = this.info && (!this.info.transcript || this.info.transcript === this.path) ? this.info : {};
    // The screen first (it shows a switch at once), then the transcript.
    const sc = this.screen ?? {};
    const model = sc.model || meta.model || info.model;
    const effort = sc.effort || meta.effort || info.effort;
    const ultracode = sc.ultracode ?? meta.ultracode ?? info.ultracode ?? false;
    const effortLabel = effort ? `${(this.controls.effort?.options ?? []).find((o) => o[0] === effort)?.[1] ?? effort}${ultracode ? " · Ultracode" : ""}` : ultracode ? "Ultracode" : null;
    // The screen's footer says the mode (Claude Code names every one, manual too);
    // when something covers it, the transcript's last word on it.
    if (this.screen?.mode) this.lastMode = this.screen.mode;
    const mode = this.screen?.mode || this.lastMode || meta.mode;
    const pct = typeof info.context === "number" ? `${info.context}%` : null;
    const ctx = meta.context ? `${pct ? `${pct} · ` : ""}${count(meta.context)}` : pct;
    const cacheAt = info.cacheUntil ? new Date(info.cacheUntil * 1000).toISOString() : meta.cache_until;
    const cache = cacheAt ? left(cacheAt) : null;
    const cwd = panes().find((p) => p.terminal === this.terminal)?.cwd || meta.cwd;
    const asking = status === "blocked" && Boolean(this.screen?.ask?.choices?.length);
    // Writing your own answer: only while that question is up.
    if (!asking) this.answer = null;
    const answering = asking && this.answer != null;
    const pick = (f) => (this.controls[f]?.options ? (cx) => { this.menu = this.menu === f ? null : f; cx.notify(); } : null);

    return v_flex().id("over9k-chat").size_full().min_h(0)
      .on_size_change((size, cx) => { if (size?.width && (Math.abs((this.width ?? 0) - size.width) > 1 || Math.abs((this.height ?? 0) - size.height) > 1)) { this.width = size.width; this.height = size.height; cx.notify(); } }).bg(t.background).text_color(t.foreground).text_size(14)
      .on_mouse_down("left", (_e, cx) => { if (this.menu) { this.menu = null; cx.notify(); } })
      .on_drop((e, cx) => this.addFiles(e.paths, cx))
      .on_modifiers_changed((e, cx) => this.modifiers(e, cx))
      .on_key_down((_e) => { if (this.cmdAt) this.cmdUsed = true; })
      // Header: only where the layout's pane bar isn't Over9k's (which has the
      // Terminal | Chat switch and the agent's name): who, how it's doing, the way back.
      .when(!barHasSwitch(), (el) => el.child(h_flex().h(40).flex_none().px(12).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().size(7).rounded(4).flex_none().bg(color))
        .child(div().flex_1().min_w(0).truncate().font_semibold().text_size(13).child(name))
        .child(div().flex_none().text_size(12).text_color(t.dim).child(words))
        .when(Boolean(pane), (el) => el.child(this.button("terminal", "terminal", "CLI", t, () => leaveChat(pane))))))
      // The conversation, in a centred column.
      .child(v_flex().id("chat-scroll").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
        .on_size_change((_s, cx) => this.follow(cx))
        .on_scroll_wheel((e, cx) => {
          // Up lets go at once (so a redraw can't pull you back); then, once it
          // settles, being back at the end follows again.
          this.wheelAt = Date.now();
          cx.timer.after(80, (cx) => { const o = this.scroll.offset().y, v = this.scroll.viewport_size().height, c = this.scroll.content_size().height; const end = o + v >= c - 24; if (end !== this.atEnd) { this.atEnd = end; cx.notify(); } });
        })
        .when(Boolean(this.note), (el) => el.child(div().w_full().pt(40).text_center().text_size(13).text_color(t.dim).child(this.note)))
        .children(rows.map((r, i) => h_flex().id(keys[i] ?? `row-${i}`).on_size_change((_s, cx) => this.follow(cx)).w_full().justify_center().px(20).pt(i === tight ? 11 : i ? 16 : 20).when(i === rows.length - 1, (el) => el.pb(i === tight ? 8 : 20))
          .child(div().w_full().max_w(760).child(r))))
        .child(div().id("chat-end").w_full().h(1)))
      // The reply box, with the session's details in and under it.
      .child(h_flex().flex_none().w_full().justify_center().px(20).pb(10).pt(4)
        .child(v_flex().w_full().max_w(760).gap(6).relative()
          .when(Boolean(this.failed), (el) => el.child(div().text_size(12).text_color(t.ansi1).child(this.failed)))
          // An empty prompt's suggestion, as Claude Code shows it: click to start with it.
          .when(!working && !asking && Boolean(this.screen?.hint) && !this.box.value() && !this.attach.length, (el) => el.child(
            h_flex().id("hint").gap(6).px(4).items_center().text_size(12).text_color(t.dim).cursor_pointer().hover((x) => x.text_color(t.muted))
              .on_click((_e, cx) => { const v = this.screen.hint.replace(/<[^>]+>/, "").trimEnd(); this.box.set_value(v); this.box.set_selected_range({ start: v.length, end: v.length }); this.box.focus(); cx.notify(); })
              .child(div().child("Try")).child(div().text_color(t.muted).child(`“${this.screen.hint}”`))))
          .child(v_flex().w_full().gap(4).pl(14).pr(8).pt(10).pb(8).rounded(18).bg(t.raised).border_1().border_color(t.border)
            .when(this.attach.length > 0, (el) => el.child(h_flex().flex_wrap().gap(6).pb(4).children(this.attach.map((a, i) =>
              h_flex().id(`att-${i}`).gap(6).items_center().pl(4).pr(6).h(32).rounded(8).bg(t.background).border_1().border_color(t.border).text_size(12)
                .child(a.image && a.path.startsWith(appHome())
                  ? image(a.path.slice(appHome().length + 1)).w(24).h(24).rounded(4)
                  : div().size(24).rounded(4).bg(t.raised).flex().items_center().justify_center().child(svg(ICON(a.image ? "image" : "file")).size(13).text_color(t.muted)))
                .child(div().max_w(180).truncate().child(a.name))
                .child(div().id(`att-x-${i}`).text_color(t.dim).cursor_pointer().hover((x) => x.text_color(t.foreground))
                  .on_click((_e, cx) => { this.attach.splice(i, 1); this.keepDraft(cx); cx.notify(); }).child(svg(ICON("x")).size(12)))))))
            // While the agent shows choices, they're answered above: typing would go into its menu.
            .when(asking && !answering, (el) => el.child(div().py(4).text_size(13.5).text_color(t.dim).child("Answer the question above to go on")))
            .when(answering, (el) => el.child(div().text_size(11.5).text_color(t.dim).child("Your answer, Enter to send")))
            // The / and @ lists open above the box, in the window's top layer.
            .when(!asking || answering, (el) => el.child(Popup.new("pop-slash", div().w_full().on_key_down((e, cx) => this.slashKeys(e, cx))
              .child(Textarea.new(this.box).w_full().text_size(14).text_color(t.foreground)))
              .w_full().anchor("bottom_left")
              .when((this.slash != null || this.mention != null) && this.matches().length > 0, (p) => p.content(this.slashMenu(t)))))
            .child(h_flex().w_full().gap(2).items_center()
              .child(this.chip("attach", "paperclip", "", t, (cx) => this.pick(cx)))
              .when(Boolean(this.whisper && this.whisperUp), (el) => el.child(this.mic(t)))
              // Menus open in the window's top layer, over the conversation, pinned above their chip.
              .when(Boolean(mode), (el) => el.child(Popup.new("pop-mode", this.chip("mode", "shield", this.switching ? `${this.switching}…` : mode, t, pick("mode"), this.menu === "mode"))
                .anchor("bottom_left").when(this.menu === "mode", (p) => p.content(this.options("mode", mode, t)))))
              .child(div().flex_1())
              .when(Boolean(model), (el) => el.child(Popup.new("pop-model", this.chip("model", null, model, t, pick("model"), this.menu === "model"))
                .anchor("bottom_right").when(this.menu === "model", (p) => p.content(this.options("model", model, t)))))
              .when(Boolean(effortLabel), (el) => el.child(Popup.new("pop-effort", this.chip("effort", "gauge", effortLabel, t, pick("effort"), this.menu === "effort"))
                .anchor("bottom_right").when(this.menu === "effort", (p) => p.content(this.options("effort", effort, t, ultracode)))))
              .child(div().w(4))
              .child(working
                ? div().id("stop").size(30).flex_none().rounded(15).bg(t.solid).flex().items_center().justify_center().cursor_pointer()
                  .on_click((_e, cx) => this.stop(cx)).child(svg(ICON("square")).size(12).text_color(t.solid_foreground))
                : div().id("send").size(30).flex_none().rounded(15).bg(asking ? t.hover : t.accent).flex().items_center().justify_center().cursor_pointer()
                  .on_click((_e, cx) => this.send(cx)).child(svg(ICON("arrow-up")).size(16).text_color(t.accent_foreground)))))
          .child(h_flex().w_full().gap(2).items_center().px(4).text_size(11.5).text_color(t.dim)
            .when(Boolean(cwd), (el) => el.child(this.chip("folder", "folder", tilde(cwd), t, () => this.openPath(cwd), false, true)))
            .when(Boolean(meta.branch) && meta.branch !== "HEAD", (el) => el.child(this.chip("branch", "git-branch", meta.branch, t, null)))
            .child(div().flex_1())
            .when(Boolean(ctx), (el) => el.child(this.chip("context", null, `context ${ctx}`, t, null)))
            .when(Boolean(cacheAt), (el) => el.child(this.chip("cache", "clock", cache ? `cache ${cache}` : "cache expired", t, null))))
          // Scrolled up: a way back to the newest.
          .when(!this.atEnd && this.slash == null && this.mention == null, (el) => el.child(h_flex().absolute().bottom_full().left(0).w_full().mb(8).justify_center()
            .child(div().id("to-end").size(32).rounded(16).bg(solid(t.popover ?? t.raised)).border_1().border_color(t.border).shadow_lg()
              .flex().items_center().justify_center().cursor_pointer().hover((x) => x.bg(t.hover))
              .on_click((_e, cx) => { this.atEnd = true; this.scroll.scroll_to_item(this.endIndex ?? 0); cx.notify(); })
              .child(svg(ICON("arrow-down")).size(15).text_color(t.muted)))))
));
  }
}
