// Over9k's pane header (the layout's pane frame header): Herdr's own `pane`
// header, plus:
// - a CLI | Chat switch on agent panes: the same agent as its terminal or as a
//   chat (over9k-chat). Switching is all there is: the chat takes the pane's
//   place (a zoomed mod pane beside the terminal, chat-mode.js); CLI closes it.
//   A chat pane's header shows its agent as the terminal's does.
// - the session's title (as the sidebar names it), not the program's name.
// - split, zoom and close, always shown (on a chat, close ends the session).
// - with Options › Look › Tabs in the top bar off: the top bar goes (the panes
//   move up into its space) and its panel buttons (Files, Changes, To-do,
//   Timeline, Extensions, Preview) sit at the top right of the lead pane's
//   header: the zoomed one, else the tab's last.
// Props from the app: { pane, terminal }. Click: focus the pane.

import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, props, run, theme, layout, window, settings, setShared, checking } from "herdr";
// Folders in one form on Windows (paths.js; over9k's, copied).
import { panes, home, shared, focused } from "./paths.js";
import { chatTerminal, enterChat, leaveChat } from "./chat-mode.js";
import { agentTask } from "./agent-name.js";
import { panelButtons } from "./panels.js";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// Match the first visible tab frame, including the active child of a stack.
function paneFrame(node) {
  if (!node || node.hidden) return null;
  if (node.content?.tab && node.content.pane) return node.content.pane;
  let children = node.children ?? [];
  if (node.type === "stack") {
    const visible = children.filter((child) => !child.hidden);
    children = [visible.find((child) => child.id === node.active) ?? visible[0]];
  }
  for (const child of children) {
    const frame = paneFrame(child);
    if (frame) return frame;
  }
  return null;
}

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

const opts = () => shared("sidebar.options") ?? {};
const KNOWN = "over9k-chat.known"; // the agents already seen (a new one opens in the last-picked view)
const MODE = "over9k-chat.mode"; // "chat" | "cli": the view picked last

export default class Pane extends View {
  me() { return panes().find((p) => p.pane === props()?.pane); }

  button(t, id, icon, command, args) {
    return div().id(id).p(3).rounded(4).text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); run(command, args); })
      .child(svg(`mods/pane/${icon}.svg`).size(14));
  }

  action(t, id, icon, fn) {
    return div().id(id).p(3).rounded(4).text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); fn(); })
      .child(svg(`mods/pane/${icon}.svg`).size(14));
  }

  // CLI | Chat: the picked one on `raised`. A click anywhere on it flips to the
  // other view, judged when clicked.
  toggle(t, pane, terminal, chat) {
    const seg = (label, on) => div().px(8).h(20).flex().items_center().rounded(5).text_size(11.5)
      .when(on, (el) => el.bg(t.raised).text_color(t.foreground)).when(!on, (el) => el.text_color(t.dim))
      .child(label);
    const isChat = () => panes().find((p) => p.pane === pane)?.mod === "over9k-chat";
    return h_flex().id(`pv-${pane}`).flex_none().p(2).gap(2).rounded(7).border_1().border_color(t.border).cursor_pointer()
      .hover((s) => s.border_color(t.dim))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); if (isChat()) leaveChat(pane); else enterChat(terminal, pane, cx); })
      .child(seg("CLI", !chat)).child(seg("Chat", chat));
  }

  render(cx) {
    const t = theme();
    const me = this.me();
    if (!me) return div();
    // Tabs in the top bar off: the bar goes, so the panes move up (and back).
    const tabsOff = opts().tabs === false;
    const bar = find(layout(), "tabs");
    if (bar && Boolean(bar.hidden) !== tabsOff) run(tabsOff ? "layout.hide" : "layout.show", { id: "tabs" });
    // The lead pane of the tab you're in carries the bar's buttons then: the
    // zoomed one, else its last pane (to the right, or at the bottom).
    const inTab = panes().filter((p) => p.tab === me.tab);
    const lead = tabsOff && me.tab === focused()?.tab && (inTab.find((p) => p.zoomed) ?? inTab[inTab.length - 1])?.pane === me.pane;
    // With the top bar gone and the sidebar hidden, the first pane makes room
    // for macOS's window buttons.
    const root = layout(), w = window();
    const lights = tabsOff && w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && find(root, "sidebar")?.hidden
      && ((inTab.find((p) => p.zoomed) ?? inTab[0])?.pane === me.pane) && root?.traffic_lights ? (root.traffic_lights[0] + 64) / (settings().zoom || 1) : 10;
    // A chat pane stands for its agent's terminal: shown with its name and state.
    const ofChat = me.mod === "over9k-chat" ? chatTerminal(me.pane) : null;
    const p = ofChat ? panes().find((x) => x.terminal === ofChat) ?? me : me;
    const terminal = ofChat ?? me.terminal;
    const agent = terminal ? agents().find((a) => a.address === terminal) : null;
    // A new agent opens the way you last switched one (CLI or Chat): the choice
    // is new sessions' default, as /superwhisper's is for voice.
    if (!ofChat && agent && !checking()) {
      const known = shared(KNOWN);
      if (!Array.isArray(known)) setShared(KNOWN, agents().map((a) => a.address));
      else if (!known.includes(terminal)) {
        setShared(KNOWN, [...known.filter((x) => agents().some((a) => a.address === x)), terminal]);
        if (shared(MODE) === "chat") enterChat(terminal, me.pane, cx);
      }
    }
    // The session's title, as the sidebar names it; else the program's name.
    const title = agent ? agentTask(agent, p.cwd) : "";
    const named = p.name && p.name !== "Chat" ? p.name : "";
    const name = named || title || ((p.program?.agent || p.program?.shell) && p.program.name) || p.title || p.program?.name || "shell";
    const pic = icon(p.program, 14, t.dim);
    const st = p.status;
    const pane = me.pane;
    const bottom = paneFrame(root)?.header?.position === "bottom";
    return h_flex().id(`pane-head-${pane}`).size_full().pl(lights).pr(8).gap(8).items_center().bg(t.background)
      .when(bottom, (el) => el.border_t(1)).when(!bottom, (el) => el.border_b(1)).border_color(t.border).text_size(12)
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(pic), (el) => el.child(pic))
      .child(div().flex_none().truncate().max_w(360).font_medium().text_color(t.foreground).child(name))
      .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(folder(p.cwd)))
      .when(st === "working", (el) => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
      .when(st === "blocked", (el) => el.child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).child("Needs you")))
      .when(st === "done", (el) => el.child(div().size(7).flex_none().rounded(4).bg(t.done)))
      // Split, zoom, close; on a chat too. Closing a chat closes its session: the
      // chat and its terminal, as close does in the CLI view.
      .child(h_flex().flex_none().items_center()
        .child(this.button(t, `ph-r-${pane}`, "split-right", "pane.split", { direction: "right", pane }))
        .child(this.button(t, `ph-d-${pane}`, "split-down", "pane.split", { direction: "down", pane }))
        .child(this.button(t, `ph-z-${pane}`, me.zoomed ? "unzoom" : "zoom", "pane.zoom", { pane }))
        .child(ofChat
          ? this.action(t, `ph-x-${pane}`, "close", () => { const tp = p.pane !== me.pane ? p.pane : null; run("pane.close", { pane }); if (tp) run("pane.close", { pane: tp }); })
          : this.button(t, `ph-x-${pane}`, "close", "pane.close", { pane })))
      .when(Boolean(agent), (el) => el.child(this.toggle(t, pane, terminal, Boolean(ofChat))))
      .when(lead, (el) => el.child(div().w(1).h(16).flex_none().bg(t.border)).child(h_flex().flex_none().gap(1).items_center().children(panelButtons(t, this, { windowButtons: true }))));
  }
}
