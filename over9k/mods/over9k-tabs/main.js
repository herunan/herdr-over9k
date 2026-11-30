// Over9k tabs bar: seamless top bar on canvas background, borderless flat tab pills,
// native spring drag-to-reorder with a live floating held tab, compact icon-only
// right toolbar buttons, and Over9k's closeAsk / rename / menu behaviors.
import { View, div, svg, image } from "gpui-kit";
import { h_flex, ScrollHandle } from "gpui-base";
import { spaces, panes, agents, run, openOverlay, theme, window, shared, setShared, layout, settings, focused, nextCommand, home, readTextFile, exec, checking } from "herdr";
import { plan, asks } from "./close-plan.js";
import { agentTask } from "./agent-name.js";

const TAB_GAP = 6;
const DRAG_THRESHOLD = 4;

const blockedMark = (t) => div().size(14).flex_none().rounded(4).bg(t.blocked + "26").text_size(11).font_bold().text_color(t.blocked).flex().items_center().justify_center().child("!");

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
    this.drag = null; // { id, startIndex, targetIndex, startX, curX, tabLeft0, tabWidth, active, order }
    this.widths = new Map(); // tabId -> measured layout px width
    this.scroll = ScrollHandle.new();
    this.shown = undefined;
    this.timelineAt = 0;

    // Handle pane/tab close shortcuts here too so Cmd+W still works even when the sidebar is hidden.
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "close-tab") {
          const f = focused();
          if (f?.tab) closeAsk({ tabs: [f.tab] });
        } else if (c === "close-pane") {
          const f = focused();
          if (f?.pane) {
            const paneObj = panes().find((p) => p.pane === f.pane);
            const tabPanes = panes().filter((p) => p.tab === f.tab);
            if (!paneObj?.terminal) {
              if (tabPanes.length <= 1 && f.tab) run("tab.close", { id: f.tab });
              else run("pane.close", { pane: f.pane });
            } else {
              closeAsk({ panes: [f.pane] });
            }
          }
        }
        cx.notify();
      }
    });
  }

  rename(c, agent, term) {
    const alone = panes().filter((p) => p.tab === c.id).length === 1;
    if (!agent?.address || !alone) return run("tab.rename", { id: c.id });
    openOverlay({
      mod: "over9k-rename",
      kind: "dialog",
      width: 380,
      height: 200,
      props: {
        pane: term?.pane,
        terminal: agent.address,
        tab: c.id,
        alone,
        value: (!/^(\d+|tb?[0-9a-z]+)$/.test(c.name) && c.name !== agent.program?.name ? c.name : "") || agentTask(agent, term?.cwd),
        title: `Rename ${agent.program?.name ?? "agent"} session`,
      },
    });
  }

  tabWidth(id) {
    return this.widths.get(id) ?? 96;
  }

  // Compute target index from the dragged tab's live center against the other tabs' midpoints.
  computeTarget(d) {
    const dx = d.curX - d.startX;
    const dragCenter = d.tabLeft0 + dx + d.tabWidth / 2;
    const others = d.order.filter((id) => id !== d.id);
    let x = 0;
    let target = 0;
    for (const id of others) {
      const w = this.tabWidth(id);
      if (dragCenter > x + w / 2) target += 1;
      x += w + TAB_GAP;
    }
    return target;
  }

  render() {
    const t = theme();
    const space = spaces().find((p) => p.active);
    const shown = space?.tabs ?? [];
    const zoom = settings().zoom || 1;
    const stop = (_e, cx) => cx.stop_propagation();

    // Clear stale drag if its tab disappeared or the space changed.
    if (this.drag && !shown.some((c) => c.id === this.drag.id)) this.drag = null;

    const button = (id, label, action, tip = null, box = 28) => div().id(id).size(box).flex_none().flex().items_center().justify_center().rounded(7)
      .text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .on_mouse_down("left", stop).on_click(action).child(label);

    const ps = panes(), ag = agents(), last = shared("terminals.last") ?? {};
    const describe = (c) => {
      const term = ps.find((p) => p.tab === c.id && p.terminal);
      const agent = ag.find((a) => a.tab === c.id) ?? (term?.program?.agent ? term : null);
      const program = agent?.program ?? { icon: "icons/shell.svg", tint: true };
      const task = agent ? agentTask(agent, term?.cwd) : "";
      const auto = /^(\d+|tb?[0-9a-z]+)$/.test(c.name) || (Boolean(agent) && c.name === agent.program?.name);
      const name = !auto ? c.name : agent ? task || agent.program?.name || "Agent" : last[term?.terminal] || "New CLI";
      return { term, agent, program, name };
    };

    const pillContent = (el, c, meta, interactive) => el
      .when(Boolean(meta.program?.icon), (x) => x.child(meta.program.tint ? svg(meta.program.icon).size(14).text_color(t.muted) : image(meta.program.icon).size(14)))
      .child(div().max_w(170).truncate().child(c.zoomed ? `${meta.name} Z` : meta.name))
      .when(c.status === "working", (x) => x.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
      .when(c.status === "blocked", (x) => x.child(blockedMark(t)))
      .when(c.status === "done", (x) => x.child(div().size(7).flex_none().rounded_full().bg(t.done)))
      .when(c.active && interactive, (x) => x.child(div().id(`close-${c.id}`).text_color(t.dim).on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); closeAsk({ tabs: [c.id] }); }).child(svg("mods/pane/close.svg").size(12))))
      .when(c.active && !interactive, (x) => x.child(div().text_color(t.dim).child(svg("mods/pane/close.svg").size(12))));

    const armed = Boolean(this.drag);
    const dragging = Boolean(this.drag?.active);
    const d = this.drag;

    const item = (c, i) => {
      const meta = describe(c);
      const isHeld = dragging && d.id === c.id;
      let shiftX = 0;
      if (dragging && !isHeld) {
        const orig = d.order.indexOf(c.id);
        if (orig >= 0) {
          if (d.startIndex < d.targetIndex && orig > d.startIndex && orig <= d.targetIndex) {
            shiftX = -(d.tabWidth + TAB_GAP);
          } else if (d.startIndex > d.targetIndex && orig >= d.targetIndex && orig < d.startIndex) {
            shiftX = d.tabWidth + TAB_GAP;
          }
        }
      }

      return pillContent(
        h_flex().id(`tab-${c.id}`).relative().h(24).px(8).gap(6).rounded(6).items_center().flex_none().text_size(12.5)
          .when(!dragging, (el) => el.cursor_pointer())
          .when(dragging, (el) => el.cursor_grabbing())
          .bg(c.active ? t.selected : t.canvas).text_color(c.active ? t.foreground : t.muted)
          .when(!c.active && !dragging, (el) => el.hover((s) => s.bg(t.hover)))
          .when(isHeld, (el) => el.opacity(0))
          .when(armed && !isHeld, (el) => el.left(shiftX).spring("left", { response: 160, damping: 0.92 }))
          .on_size_change((size) => {
            const w = size.width / (settings().zoom || 1);
            if (w > 0 && Math.abs((this.widths.get(c.id) ?? 0) - w) > 0.5) this.widths.set(c.id, w);
          })
          .on_mouse_down("left", (e, cx) => {
            cx.stop_propagation();
            if (e.click_count === 2) {
              this.drag = null;
              this.rename(c, meta.agent, meta.term);
              cx.notify();
              return;
            }
            const curZoom = settings().zoom || 1;
            const measured = e.bounds?.width ? e.bounds.width / curZoom : this.tabWidth(c.id);
            if (measured > 0) this.widths.set(c.id, measured);
            let left0 = 0;
            for (let k = 0; k < i; k++) left0 += this.tabWidth(shown[k].id) + TAB_GAP;
            const px = e.position.x / curZoom;
            this.drag = {
              id: c.id,
              startIndex: i,
              targetIndex: i,
              startX: px,
              curX: px,
              tabLeft0: left0,
              tabWidth: measured,
              active: false,
              order: shown.map((x) => x.id),
            };
            cx.notify();
          })
          .on_mouse_down("right", (_e, cx) => {
            cx.stop_propagation();
            this.drag = null;
            openOverlay({ mod: "over9k-menu", kind: "popup", width: 200, height: 150, props: { tab: "tab", target: { id: c.id, space: space.id } } });
          }),
        c,
        meta,
        true,
      );
    };

    // Floating held tab rendered above the tab strip, tracking the pointer 1:1.
    let heldOverlay = null;
    if (dragging) {
      const heldTab = shown.find((c) => c.id === d.id);
      if (heldTab) {
        const meta = describe(heldTab);
        const scrollX = this.scroll?.offset?.().x ?? 0;
        const totalW = d.order.reduce((acc, id, idx) => acc + this.tabWidth(id) + (idx ? TAB_GAP : 0), 0);
        const maxLeft = Math.max(0, totalW - d.tabWidth);
        const floatLeft = Math.max(0, Math.min(maxLeft, d.tabLeft0 + (d.curX - d.startX))) - scrollX;
        const isLight = settings()?.dark === false;
        heldOverlay = pillContent(
          h_flex().id("tab-held-overlay").absolute().top(5).left(floatLeft).h(24).px(8).gap(6).rounded(6).items_center().flex_none().text_size(12.5)
            .bg(isLight ? t.popover : "#343434").border_1().border_color(isLight ? t.input : "#4a4a4a").text_color(t.foreground).shadow_md().cursor_grabbing(),
          heldTab,
          meta,
          false,
        );
      }
    }

    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    // Keep the sidebar toggle pixel-locked right after macOS traffic lights when collapsed or hidden.
    const isMac = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights;
    const toggleX = isMac ? Math.round((root.traffic_lights[0] + 68) / zoom) : 10;
    const sidebarPx = sidebar?.hidden ? 0 : (sidebar?.size?.px ?? 0);
    const collapsed = !sidebar?.hidden && sidebarPx < 160;
    const showToggle = Boolean(sidebar?.hidden) || (Boolean(isMac) && collapsed && sidebarPx < toggleX);
    const lightsPadding = showToggle
      ? Math.max(0, toggleX - sidebarPx)
      : isMac
        ? Math.max(8, Math.round((root.traffic_lights[0] + 74) / zoom - sidebarPx))
        : 8;

    // Single synchronous turn for expand: batch footer height + sidebar show/resize without second-frame flicker.
    const toggleAction = () => {
      const curRoot = layout();
      const sb = find(curRoot, "sidebar");
      const ft = find(curRoot, "sidebar-footer");
      const targetW = shared("sidebar.width") ?? 268;
      if ((ft?.size?.px ?? 36) !== 36) run("layout.resize", { id: "sidebar-footer", px: 36 });
      if (sb?.hidden) {
        if ((sb?.size?.px ?? targetW) !== targetW) run("layout.resize", { id: "sidebar", px: targetW });
        run("layout.show", { id: "sidebar" });
      } else {
        run("layout.resize", { id: "sidebar", px: targetW });
      }
    };

    const panel = find(root, "panel"), body = find(root, "panel-body");
    const enabled = shared("workspace.panels") ?? ["files", "changes"];
    const todosOn = (shared("sidebar.options") ?? {}).todos !== false;
    if (!todosOn && panel && !panel.hidden && body?.active === "todos") run("layout.hide", { id: "panel" });
    const timelineOn = (shared("sidebar.options") ?? {}).timeline !== false;
    if (!timelineOn && panel && !panel.hidden && body?.active === "prompts") run("layout.hide", { id: "panel" });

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
      return button("panel-preview", svg("mods/over9k-preview/icons/preview.svg").size(14), () => {
        if (previewFull) run("layout.select", { stack: "work-main", child: "main" });
        if (previewSide) run("layout.hide", { id: "panel" });
        if (on) return;
        if (workMain && (shared("over9k.preview") ?? {}).mode === "full") return run("layout.select", { stack: "work-main", child: "preview-full" });
        run("layout.select", { stack: "panel-body", child: "preview" }); run("layout.show", { id: "panel" });
      }, "Preview").when(on, (el) => el.bg(t.selected).text_color(t.foreground)).role("button").accessibility_label("Preview");
    };

    // One side panel for the window: Files, Changes or To-do stays as you left it
    // when you switch space, tab or pane (Herdr's tabs remember it per space).
    const panelButton = (id, label, icon) => {
      const on = Boolean(panel && !panel.hidden && body?.active === id);
      return button(`panel-${id}`, svg(icon).size(14), () => {
        if (on) run("layout.hide", { id: "panel" });
        else {
          if (id === "prompts") this.timelineAt = Date.now();
          run("layout.select", { stack: "panel-body", child: id });
          run("layout.show", { id: "panel" });
        }
      }, label).when(on, (el) => el.bg(t.selected).text_color(t.foreground)).role("button").accessibility_label(label);
    };
    return h_flex().id("over9k-tabs-root").size_full().min_w(0).pt(2).px(8).pl(lightsPadding).gap(6).items_center().bg(t.canvas)
      .when(dragging, (el) => el.cursor_grabbing())
      .on_window_mouse_move((e, cx) => {
        const cur = this.drag;
        if (!cur) return;
        if (e.pressed_button !== "left") {
          this.drag = null;
          cx.notify();
          return;
        }
        const curZoom = settings().zoom || 1;
        cur.curX = e.position.x / curZoom;
        if (!cur.active && Math.abs(cur.curX - cur.startX) >= DRAG_THRESHOLD) cur.active = true;
        if (cur.active) {
          cur.targetIndex = this.computeTarget(cur);
          cx.notify();
        }
      })
      .on_window_mouse_up("left", (_e, cx) => {
        const cur = this.drag;
        if (!cur) return;
        this.drag = null;
        if (!cur.active) {
          run("tab.select", { id: cur.id });
        } else {
          if (cur.targetIndex !== cur.startIndex) {
            const targetId = cur.order[cur.targetIndex];
            const liveIdx = targetId ? (space?.tabs ?? []).findIndex((x) => x.id === targetId) : cur.targetIndex;
            const dest = liveIdx >= 0 ? liveIdx + 1 : cur.targetIndex + 1;
            run("tab.move", { id: cur.id, index: dest });
          }
          run("tab.select", { id: cur.id });
        }
        cx.notify();
      })
      .on_scroll_wheel((e) => { if (Math.abs(e.delta.y) >= 1) run(e.delta.y > 0 ? "tab.prev" : "tab.next"); })
      .when(showToggle, (el) => el.child(button("sidebar-toggle", svg("mods/workspace-chrome/sidebar.svg").size(18), toggleAction, "Expand sidebar", 28)))
      .child(h_flex().id("tab-strip-wrap").relative().flex_1().min_w(0).h_full().items_center().overflow_hidden()
        .child(h_flex().id("tab-scroll").size_full().min_w(0).items_center().gap(TAB_GAP).overflow_x_scroll().track_scroll(this.scroll).children(shown.map(item)))
        .when(Boolean(heldOverlay), (el) => el.child(heldOverlay)))
      .child(button("tab-new", svg("mods/workspace-chrome/plus.svg").size(14), () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 }), "New tab"))
      .when(Boolean(panel) && enabled.includes("files"), (el) => el.child(panelButton("files", "Files", "mods/files/file.svg")))
      .when(Boolean(panel) && enabled.includes("changes"), (el) => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg")))
      .when(Boolean(panel) && todosOn, (el) => el.child(panelButton("todos", "To-do", "mods/workspace-chrome/circle-check.svg")))
      .when(Boolean(panel) && timelineOn, (el) => el.child(panelButton("prompts", "Timeline", "mods/over9k-prompts/timeline.svg")))
      .when(previewOn && Boolean(find(body, "preview")), (el) => el.child(previewButton()))
      .when(w?.buttons, (el) => el.child(button("minimize", w.platform === "windows" ? svg("mods/over9k-tabs/win-min.svg").size(16) : "−", () => run("window.minimize")))
        .child(button("maximize", w.platform === "windows" ? svg(`mods/over9k-tabs/${w.maximized ? "win-restore" : "win-max"}.svg`).size(16) : "□", () => run("window.maximize")))
        .child(button("close-window", w.platform === "windows" ? svg("mods/over9k-tabs/win-close.svg").size(16) : svg("mods/pane/close.svg").size(13), () => run("window.close"))));
  }
}
