// Custom sidebar resize handle aligned strictly to the right pane window's left border.
// Replaces Herdr's full-window-height root divider so hover/drag feedback sits cleanly along
// the right window edge (respecting its 9px rounded corners) without ever overflowing.
import { View, div } from "gpui-kit";
import { layout, props, run, settings, shared, setShared, theme } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

export default class Over9kResizer extends View {
  init() {
    this.hovered = false;
    this.drag = null; // { startX, startW }
    this.lastPx = null;
  }

  render() {
    const t = theme();
    if (props()?.side === "right") {
      return div().id("work-right-pad").size_full().bg(t.canvas);
    }

    const root = layout();
    const sb = find(root, "sidebar");
    const ft = find(root, "sidebar-footer");
    const hidden = Boolean(sb?.hidden);
    if (hidden && (this.hovered || this.drag)) {
      this.hovered = false;
      this.drag = null;
      this.lastPx = null;
    }

    const active = !hidden && Boolean(this.drag);
    const isLight = settings()?.dark === false;
    const lineColor = active
      ? (isLight ? "#6b7280" : "#6e6e6e")
      : (isLight ? "#9ca3af" : "#555555");

    return div().id("sidebar-resizer").relative().size_full().bg(t.canvas)
      .when(!hidden, (el) => el
        .cursor_col_resize()
        .on_hover((on, cx) => {
          if (this.hovered !== on) {
            this.hovered = on;
            cx.notify();
          }
        })
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation();
          if (e.click_count === 2) {
            this.drag = null;
            this.lastPx = null;
            if ((ft?.size?.px ?? 36) !== 36) run("layout.resize", { id: "sidebar-footer", px: 36 });
            run("layout.resize", { id: "sidebar", px: 268 });
            if (shared("sidebar.width") !== 268) setShared("sidebar.width", 268);
            cx.notify();
            return;
          }
          const zoom = settings()?.zoom || 1;
          const curW = sb?.size?.px ?? 268;
          this.drag = { startX: e.position.x / zoom, startW: curW };
          this.lastPx = curW;
          cx.notify();
        })
        .on_window_mouse_move((e, cx) => {
          if (!this.drag) return;
          if (e.pressed_button !== "left") {
            this.drag = null;
            this.lastPx = null;
            cx.notify();
            return;
          }
          const zoom = settings()?.zoom || 1;
          const dx = e.position.x / zoom - this.drag.startX;
          const next = Math.round(Math.max(40, Math.min(480, this.drag.startW + dx)));
          if (next !== this.lastPx) {
            const wantFt = next < 160 ? 84 : 36;
            const liveFt = find(layout(), "sidebar-footer")?.size?.px ?? 36;
            if (liveFt !== wantFt) run("layout.resize", { id: "sidebar-footer", px: wantFt });
            this.lastPx = next;
            run("layout.resize", { id: "sidebar", px: next });
            if (next >= 160 && shared("sidebar.width") !== next) setShared("sidebar.width", next);
          }
        })
        .on_window_mouse_up("left", (_e, cx) => {
          if (!this.drag) return;
          const curRoot = layout();
          const w = find(curRoot, "sidebar")?.size?.px ?? this.lastPx ?? 268;
          const liveFt = find(curRoot, "sidebar-footer")?.size?.px ?? 36;
          this.drag = null;
          this.lastPx = null;
          if (w < 110) {
            if (shared("sidebar.options")?.hideSidebarOnCollapse) {
              if (liveFt !== 36) run("layout.resize", { id: "sidebar-footer", px: 36 });
              run("layout.hide", { id: "sidebar" });
            } else {
              if (liveFt !== 84) run("layout.resize", { id: "sidebar-footer", px: 84 });
              if (w !== 40) run("layout.resize", { id: "sidebar", px: 40 });
            }
          } else if (w < 160) {
            if (liveFt !== 36) run("layout.resize", { id: "sidebar-footer", px: 36 });
            run("layout.resize", { id: "sidebar", px: 160 });
            if (shared("sidebar.width") !== 160) setShared("sidebar.width", 160);
          } else {
            if (liveFt !== 36) run("layout.resize", { id: "sidebar-footer", px: 36 });
            if (shared("sidebar.width") !== w) setShared("sidebar.width", w);
          }
          cx.notify();
        }))
      // Always mounted so hide/show never remounts; subtle highlight strictly flush with
      // the right window's left border (inset 9px to match rounded corners with zero overflow).
      .child(
        div().id("sidebar-resizer-line").absolute().right(0).top(9).bottom(9).w(2).rounded_full()
          .bg(lineColor)
          .opacity(hidden ? 0 : active ? 0.95 : this.hovered ? 0.85 : 0)
          .transition("opacity", { duration: 120, easing: "ease-out" }),
      );
  }
}
