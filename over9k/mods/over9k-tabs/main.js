// Clone of the shipped tabs mod: the close button and right-click menu ask through
// over9k-close / over9k-menu (terminals and agents, not tabs).
import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, panes, agents, run, openOverlay, theme, window, shared, setShared, layout, settings, home, readTextFile, exec, checking } from "herdr";
import { plan, asks } from "./close-plan.js";
import { agentTask } from "./agent-name.js";

// Closing a tab asks first only when it is its space's last (the space goes too)
// or an agent in it is still working (an idle one too, with over9k-options' "Ask
// before closing an idle agent"), in over9k-close, which says how many terminals
// and agents end.
function closeAsk(picked) {
  const p = plan(picked);
  if (!asks(p)) for (const c of p.commands) run(c.name, c.args);
  else openOverlay({ mod: "over9k-close", kind: "dialog", width: 380, height: 150, props: picked });
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// "3000" and "localhost:3000" are this computer; a bare domain is https (as
// over9k-preview's bar reads an address).
function address(text) {
  const s = (text ?? "").trim();
  if (!s) return null;
  if (/^\d{2,5}(\/.*)?$/.test(s)) return `http://localhost:${s}`;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s) || /^(about|data|file):/i.test(s)) return s;
  if (/^(localhost|127\.|0\.0\.0\.0|\[::1\]|10\.|192\.168\.|[^/]*\.local(host)?\b)/i.test(s) || /^[^/.]+(:\d+)?(\/|$)/.test(s)) return `http://${s}`;
  return `https://${s}`;
}

export default class Tabs extends View {
  init(_props, cx) {
    // A request from over9k-preview's preview.sh (an agent's, usually): the
    // page, or "app", for the space its folder is in, shown beside the panes or
    // in full when that space is the one on show.
    const REQUEST = `${home()}/.cache/over9k/preview-request.json`;
    if (!checking()) cx.timer.every(1000, (cx) => {
      if (this.asking) return;
      this.asking = true;
      cx.spawn(async () => {
        try {
          const text = await readTextFile(REQUEST).catch(() => null);
          if (!text) return;
          await exec("rm", ["-f", REQUEST]);
          const r = JSON.parse(text), all = spaces();
          const inside = (p) => p.folder && !p.machine && (r.folder === p.folder || String(r.folder).startsWith(`${p.folder.replace(/\/$/, "")}/`));
          const space = all.filter(inside).sort((a, b) => b.folder.length - a.folder.length)[0] ?? all.find((p) => p.active);
          if (!space) return;
          const st = shared("over9k.preview") ?? {}, view = r.view === "full" || r.view === "side" ? r.view : st.mode === "full" ? "full" : "side";
          const mine = r.target === "app" ? { source: "app" } : { source: "web", url: address(r.target) };
          setShared("over9k.preview", { ...st, mode: view, spaces: { ...(st.spaces ?? {}), [space.id]: { ...(st.spaces?.[space.id] ?? {}), ...mine } } });
          if (!space.active) return;
          const root = layout();
          if (view === "full" && find(root, "work-main")) {
            if (find(root, "panel-body")?.active === "preview") run("layout.hide", { id: "panel" });
            run("layout.select", { stack: "work-main", child: "preview-full" });
          } else {
            run("layout.select", { stack: "work-main", child: "main" });
            run("layout.select", { stack: "panel-body", child: "preview" }); run("layout.show", { id: "panel" });
          }
        } catch {} finally { this.asking = false; }
      });
    });
    // A tab being dragged to a new place: { id, x, y, at, active, target }.
    // It is a press until it has lasted and moved (reach), so a click that
    // slips still selects; target is the tab the line shows beside, and which side.
    this.drag = null;
    this.middle = null; // the tab a middle press began on: it closes only if let go there
    this.shown = undefined; // the panel last seen showing (its id, null when closed), set on first render
    this.timelineAt = 0; // when the Timeline button was last clicked to open it
  }

  // Double-click: a tab that's one agent renames its conversation, as the
  // sidebar's rename does (over9k-rename); any other tab is renamed itself.
  rename(c, agent, term) {
    const alone = panes().filter((p) => p.tab === c.id).length === 1;
    if (!agent?.address || !alone) return run("tab.rename", { id: c.id });
    openOverlay({ mod: "over9k-rename", kind: "dialog", width: 380, height: 200,
      props: { pane: term?.pane, terminal: agent.address, tab: c.id, alone, value: (!/^(\d+|tb?[0-9a-z]+)$/.test(c.name) && c.name !== agent.program?.name ? c.name : "") || agentTask(agent, term?.cwd), title: `Rename ${agent.program?.name ?? "agent"} session` } });
  }

  // A press turns into a drag after 400ms and 12px (positions come scaled by zoom).
  reach(e) {
    const d = this.drag;
    if (d.active || Date.now() - d.at < 400 || Math.hypot(e.position.x - d.x, e.position.y - d.y) / (settings().zoom || 1) < 12) return false;
    return d.active = true;
  }

  // Over a tab (the + passes the last one, after): the line goes on the half the pointer is in.
  hover(c, after, e, cx) {
    const d = this.drag;
    if (!d) return;
    this.reach(e);
    if (!d.active || (d.target?.id === c.id && d.target.after === after)) return;
    d.target = { id: c.id, after };
    cx.notify();
  }

  // Where a drag would land among its space's tabs, one-based as tab.move counts,
  // or null when that's where the tab already is.
  landing(tabs) {
    const d = this.drag, from = tabs.findIndex(x => x.id === d?.id), at = tabs.findIndex(x => x.id === d?.target?.id);
    if (!d?.active || from < 0 || at < 0) return null;
    const slot = at + (d.target.after ? 1 : 0);
    return slot === from || slot === from + 1 ? null : slot > from ? slot : slot + 1;
  }

  // The release: a drag moves its tab to the line; let go on the tab it began on
  // (over, that tab's id) with nowhere to move to, it selects it.
  drop(cx, over) {
    const d = this.drag;
    if (!d) return;
    const tabs = spaces().find(p => p.active)?.tabs ?? [], index = this.landing(tabs);
    this.drag = null;
    if (index !== null) run("tab.move", { id: d.id, index });
    else if (over === d.id && tabs.some(x => x.id === d.id)) run("tab.select", { id: d.id });
    cx.notify();
  }

  cancel(cx) {
    if (!this.drag) return;
    this.drag = null;
    cx.notify();
  }

  // Tabs wrap, and only the layout can make the bar taller: one line of tabs is
  // 29 of its 42px, the other 13 being 6 above, 6 below and the 1px border.
  // Called with the tabs' measured height (scaled by zoom), never in render.
  fit(size) {
    if (checking()) return;
    const px = Math.max(42, Math.round(size.height / (settings().zoom || 1)) + 13);
    const block = find(layout(), "tabs");
    if (block && block.size?.px !== px) run("layout.resize", { id: "tabs", px });
  }

  render() {
    const t = theme();
    const space = spaces().find(p => p.active);
    const shown = space?.tabs ?? [];
    const stop = (_e, cx) => cx.stop_propagation();
    const button = (id, label, action) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop).on_click(action).child(label);
    // A tab nobody renamed (Herdr calls it 1, 2... or, after a move, by its
    // terminal's address) goes by its agent: its session's title (Claude Code's
    // task; Codex's thread title, the first part of "<title> | <model> <effort> |
    // Context N% used", see over9k), else the agent's name (other agents
    // title their folder), else its terminal's last command (over9k
    // shares them), else "New CLI". An agent that hasn't reported yet counts
    // already. A plain terminal's icon stays the terminal's whatever it runs.
    const ps = panes(), ag = agents(), last = shared("terminals.last") ?? {};
    const landing = this.landing(shown);
    const item = (c) => {
      const term = ps.find(p => p.tab === c.id && p.terminal);
      const agent = ag.find(a => a.tab === c.id) ?? (term?.program?.agent ? term : null);
      const program = agent?.program ?? { icon: "icons/shell.svg", tint: true };
      // Its session's title, by the sidebar's rule (agent-name.js).
      const task = agent ? agentTask(agent, term?.cwd) : "";
      // The + menu names an agent's tab after it ("Codex"): that's no name either.
      const auto = /^(\d+|tb?[0-9a-z]+)$/.test(c.name) || (Boolean(agent) && c.name === agent.program?.name);
      const name = !auto ? c.name : agent ? task || agent.program?.name || "Agent" : last[term?.terminal] || "New CLI";
      return h_flex().id(`tab-${c.id}`).relative().h(29).px(10).gap(7).rounded(7).items_center().flex_none().text_size(12.8)
        .border(1).border_color(c.active ? t.border : t.chrome).bg(c.active ? t.raised : t.chrome).text_color(c.active ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover))
        // Dragged: dimmed where it is, as the sidebar's rows are; nothing follows the pointer.
        .when(Boolean(this.drag?.active) && this.drag.id === c.id, el => el.opacity(0.5))
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation();
          if (e.click_count === 2) return this.rename(c, agent, term);
          this.drag = { id: c.id, x: e.position.x, y: e.position.y, at: Date.now(), active: false, target: null };
        })
        .on_mouse_move((e, cx) => this.hover(c, e.local_position.x > e.bounds.width / 2, e, cx))
        .on_mouse_up("left", (_e, cx) => this.drop(cx, c.id))
        // A middle click closes the tab, asking as its × does.
        .on_mouse_down("middle", (_e, cx) => { cx.stop_propagation(); this.middle = c.id; })
        .on_mouse_up("middle", (_e, cx) => {
          cx.stop_propagation(); this.cancel(cx);
          const pressed = this.middle; this.middle = null;
          if (pressed === c.id) closeAsk({ tabs: [c.id] });
        })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.cancel(cx); openOverlay({ mod: "over9k-menu", kind: "popup", width: 200, height: 150, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .when(Boolean(program?.icon), el => el.child(program.tint ? svg(program.icon).size(14).text_color(t.muted) : image(program.icon).size(14)))
        .child(div().max_w(170).truncate().child(c.zoomed ? `${name} Z` : name))
        .when(c.status === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
        .when(c.status === "blocked" || c.status === "done", el => el.child(div().size(6).rounded(3).bg(t[c.status])))
        .when(c.active, el => el.child(div().id(`close-${c.id}`).text_color(t.dim).on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); closeAsk({ tabs: [c.id] }); }).child(svg("mods/pane/close.svg").size(12))))
        // Where it would land: a line in the middle of the 6px gap on that side.
        .when(landing !== null && this.drag.target.id === c.id, el => el.child(
          div().absolute().top(0).bottom(0).w(2).bg(t.accent)
            .when(this.drag.target.after, line => line.right(-5))
            .when(!this.drag.target.after, line => line.left(-5))));
    };
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    // Old saved rails and a dragged-narrow sidebar can be smaller than the window buttons.
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 10;
    const panel = find(root, "panel"), body = find(root, "panel-body");
    const enabled = shared("workspace.panels") ?? ["files", "changes"];
    // Options › To-do off: no button, and the panel closes if it's showing the list.
    const todosOn = (shared("sidebar.options") ?? {}).todos !== false;
    if (!todosOn && panel && !panel.hidden && body?.active === "todos") run("layout.hide", { id: "panel" });
    const timelineOn = (shared("sidebar.options") ?? {}).timeline !== false;
    if (!timelineOn && panel && !panel.hidden && body?.active === "prompts") run("layout.hide", { id: "panel" });
    // The Timeline opens only from its button: anything else that turns the panel
    // to it (as happened when switching agents) is undone, back to what showed.
    const showing = panel && !panel.hidden ? body?.active ?? null : null;
    if (this.shown === undefined) this.shown = showing;
    else if (showing === "prompts" && this.shown !== "prompts" && Date.now() - this.timelineAt > 2000) {
      if (this.shown) run("layout.select", { stack: "panel-body", child: this.shown });
      else run("layout.hide", { id: "panel" });
    } else this.shown = showing;
    // The Preview (over9k-preview): beside the panes, in the side panel, or in
    // full in their place (the other child of the "work-main" stack). Its button
    // opens the one used last and closes whichever shows.
    const previewOn = (shared("sidebar.options") ?? {}).preview !== false;
    const workMain = find(root, "work-main");
    const previewSide = showing === "preview", previewFull = workMain?.active === "preview-full";
    if (!previewOn && previewSide) run("layout.hide", { id: "panel" });
    if (!previewOn && previewFull) run("layout.select", { stack: "work-main", child: "main" });
    const previewButton = () => {
      const on = previewSide || previewFull;
      return h_flex().id("panel-preview").h(26).px(8).gap(5).flex_none().items_center().rounded(6)
        .text_size(12).bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover)).on_mouse_down("left", stop)
        .on_click(() => {
          if (previewFull) run("layout.select", { stack: "work-main", child: "main" });
          if (previewSide) run("layout.hide", { id: "panel" });
          if (on) return;
          if (workMain && (shared("over9k.preview") ?? {}).mode === "full") return run("layout.select", { stack: "work-main", child: "preview-full" });
          run("layout.select", { stack: "panel-body", child: "preview" }); run("layout.show", { id: "panel" });
        }).child(svg("mods/over9k-preview/icons/preview.svg").size(14)).child("Preview");
    };
    // One side panel for the window: Files, Changes or To-do stays as you left it
    // when you switch space, tab or pane (Herdr's tabs remember it per space).
    const panelButton = (id, label, icon) => {
      const on = panel && !panel.hidden && body?.active === id;
      return h_flex().id(`panel-${id}`).h(26).px(8).gap(5).flex_none().items_center().rounded(6)
        .text_size(12).bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover)).on_mouse_down("left", stop)
        .on_click(() => {
          if (on) run("layout.hide", { id: "panel" });
          else {
            if (id === "prompts") this.timelineAt = Date.now();
            run("layout.select", { stack: "panel-body", child: id }); run("layout.show", { id: "panel" });
          }
        }).child(svg(icon).size(14)).child(label);
    };
    // The tabs wrap onto more lines with the + after the last, and the bar grows
    // with them (fit); the buttons on the right stay on the first line.
    const end = shown.at(-1);
    return h_flex().id("tabs-root").size_full().min_w(0).px(10).pl(lightsPadding).pt(6).gap(6).items_start().bg(t.chrome).border_b(1).border_color(t.border)
      // Let go between tabs: the drag still lands at its line.
      .on_mouse_up("left", (_e, cx) => this.drop(cx, null))
      // A drag that leaves the bar, or whose button is no longer held (let go
      // outside the window), is off. A press that only slips out is still a click.
      .on_window_mouse_move((e, cx) => {
        if (!this.drag) return;
        const p = e.local_position, b = e.bounds;
        const out = p.x < 0 || p.y < 0 || p.x > b.width || p.y > b.height;
        if (e.pressed_button !== "left" || (out && this.drag.active)) return this.cancel(cx);
        if (!out && this.reach(e)) cx.notify();
      })
      .on_scroll_wheel(e => { if (Math.abs(e.delta.y) >= 1) run(e.delta.y > 0 ? "tab.prev" : "tab.next"); })
      .child(h_flex().id("tab-wrap").flex_1().min_w(0).flex_wrap().items_center().gap(6)
        .on_size_change(size => this.fit(size))
        .children(shown.map(item))
        // Dropped on the +, a tab goes last.
        .child(button("tab-new", "+", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 }))
          .on_mouse_move((e, cx) => { if (end) this.hover(end, true, e, cx); })
          .on_mouse_up("left", (_e, cx) => this.drop(cx, null))))
      .child(h_flex().flex_none().h(29).gap(3).items_center()
        .when(enabled.includes("files"), el => el.child(panelButton("files", "Files", "mods/files/file.svg")))
        .when(enabled.includes("changes"), el => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg")))
        // To-dos per project, shared with agents (over9k-todos).
        .when(todosOn, el => el.child(panelButton("todos", "To-do", "mods/workspace-chrome/circle-check.svg")))
        // Your prompts in the agent you're in, as a timeline (over9k-prompts).
        .when(timelineOn, el => el.child(panelButton("prompts", "Timeline", "mods/over9k-prompts/timeline.svg")))
        // What you're building, live: a web page or a simulator (over9k-preview).
        .when(previewOn && Boolean(find(body, "preview")), el => el.child(previewButton()))
        .when(w?.buttons, el => el.child(button("minimize", w.platform === "windows" ? svg("mods/over9k-tabs/win-min.svg").size(16) : "−", () => run("window.minimize")))
          .child(button("maximize", w.platform === "windows" ? svg(`mods/over9k-tabs/${w.maximized ? "win-restore" : "win-max"}.svg`).size(16) : "□", () => run("window.maximize")))
          .child(button("close-window", w.platform === "windows" ? svg("mods/over9k-tabs/win-close.svg").size(16) : svg("mods/pane/close.svg").size(13), () => run("window.close")))));
  }
}
