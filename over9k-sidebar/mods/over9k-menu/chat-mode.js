// Chat mode: an agent's terminal shown as a chat (over9k-chat). The chat is a mod
// pane split beside the terminal and zoomed, so the terminal stays where it was:
// in its tab, running, in the sidebar and in every count. Leaving closes the chat
// pane and the terminal is back as it was. Shared by the pane menu (over9k-menu),
// the sidebar's key command (over9k) and the chat itself; keep the copies the same.
//
// Which chat pane shows which terminal: shared "over9k-chat.panes", {pane: terminal}
// (a mod pane's props aren't in panes()).

import { panes, run, shared, setShared, exec, window } from "herdr";

const KEY = "over9k-chat.panes";

// The chat pane showing a terminal, if it's open.
export function chatPane(terminal) {
  const map = shared(KEY) ?? {};
  const live = new Set(panes().map((p) => p.pane));
  return Object.keys(map).find((p) => map[p] === terminal && live.has(p)) ?? null;
}

// Its terminal, for a chat pane.
export function chatTerminal(pane) {
  return (shared(KEY) ?? {})[pane] ?? null;
}

// Opens (or goes back to) the chat for a terminal. pane: the terminal's pane.
export function enterChat(terminal, pane, cx = null) {
  const open = chatPane(terminal);
  if (open) {
    if (!panes().find((p) => p.pane === open)?.zoomed) run("pane.zoom", { pane: open });
    run("pane.focus", { pane: open });
    return open;
  }
  setShared(`${KEY}.mode`, "chat"); // the view picked last: new sessions open in it
  // The split lands a moment later. Whoever asked (cx: their context) watches for
  // it every frame and zooms it at once; the new chat copy also claims it (claim()).
  setShared(`${KEY}.pending`, { terminal, before: panes().map((p) => p.pane), at: Date.now() });
  // Zoomed onto the terminal first, so the split happens behind the zoom and the
  // chat can take it over without a frame of the two side by side.
  if (!panes().find((p) => p.pane === pane)?.zoomed) run("pane.zoom", { pane });
  run("pane.split", { direction: "right", pane, mod: "over9k-chat", props: { terminal } });
  if (!claim(terminal, "Chat") && cx) {
    let tries = 0;
    const look = (cx) => { if (!claim(terminal, "Chat") && ++tries < 90) cx.timer.after(16, look); };
    cx.timer.after(0, look);
  }
  return null;
}

// Called by a chat copy that doesn't know its pane yet: when enterChat just made
// one for its terminal, the chat pane that wasn't there before is its own. It
// remembers it, names it and zooms onto it. Returns the pane, or null.
export function claim(terminal, name) {
  const want = shared(`${KEY}.pending`);
  if (!want || want.terminal !== terminal || Date.now() - want.at > 10000) return null;
  const before = new Set(want.before);
  const made = panes().find((p) => !before.has(p.pane) && p.mod === "over9k-chat");
  if (!made) return null;
  setShared(`${KEY}.pending`, null);
  const live = new Set(panes().map((p) => p.pane));
  const map = Object.fromEntries(Object.entries(shared(KEY) ?? {}).filter(([p]) => live.has(p)));
  setShared(KEY, { ...map, [made.pane]: terminal });
  if (name) run("pane.rename", { pane: made.pane, name });
  run("pane.zoom", { pane: made.pane });
  run("pane.focus", { pane: made.pane });
  return made.pane;
}

// Back to the terminal: the chat pane closes.
export function leaveChat(chat) {
  const terminal = chatTerminal(chat);
  setShared(`${KEY}.mode`, "cli"); // the view picked last: new sessions open in it
  run("pane.close", { pane: chat });
  const map = { ...(shared(KEY) ?? {}) };
  delete map[chat];
  setShared(KEY, map);
  if (terminal) run("pane.focus", { terminal });
  // What you were writing in the chat goes on at the CLI's prompt, unsent: pasted
  // through the clipboard (hc can't type it without Enter), the clipboard put back.
  const draft = terminal && (shared(DRAFTS) ?? {})[terminal]?.text;
  if (draft && draft.trim()) handOver(terminal, draft);
}

const DRAFTS = "over9k-chat.drafts";

async function handOver(terminal, text) {
  const os = window()?.platform;
  const copy = os === "macos" ? "pbcopy" : os === "linux" ? "wl-copy 2>/dev/null || xclip -selection clipboard" : null;
  const paste = os === "macos" ? "pbpaste" : os === "linux" ? "wl-paste -n 2>/dev/null || xclip -selection clipboard -o" : null;
  if (!copy) return;
  const was = await exec("sh", ["-c", paste]).catch(() => null);
  const put = (x) => exec("sh", ["-c", `printf %s "$1" | ${copy}`, "sh", x]).catch(() => null);
  await put(text);
  run("pane.focus", { terminal });
  run("terminal.paste");
  // The chat's copy goes: the CLI has it now (and Chat takes it back from there).
  const all = { ...(shared(DRAFTS) ?? {}) };
  delete all[terminal];
  setShared(DRAFTS, all);
  await exec("sleep", ["0.4"]).catch(() => null);
  if (was?.code === 0) await put(was.stdout);
}

// The pane's way in or out: a chat pane leaves, a terminal pane enters.
export function toggleChat(pane, terminal, cx = null) {
  if (chatTerminal(pane) && panes().find((p) => p.pane === pane)?.mod === "over9k-chat") return leaveChat(pane);
  if (terminal) return enterChat(terminal, pane, cx);
  return null;
}
