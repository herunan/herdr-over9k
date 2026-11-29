// Over9k elevated pane header: subtle overhead specular sheen + slightly lifted title bar
// for tactile 3D card depth on dark surfaces, keeping hover-only split/zoom/close controls.
import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { panes, props, run, theme, home, settings } from "herdr";
import { namer } from "./name.js";

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

function folder(cwd) {
  if (!cwd) return "";
  const h = home();
  return cwd === h ? "~" : cwd.startsWith(h + "/") ? "~" + cwd.slice(h.length) : cwd;
}

export default class Over9kPane extends View {
  init() { this.hovered = false; }

  me() {
    return panes().find((p) => p.pane === props()?.pane);
  }

  button(t, id, iconPath, label, action) {
    return div()
      .id(id)
      .size(24).flex_none().flex().items_center().justify_center()
      .rounded(6)
      .text_color(t.muted)
      .role("button").accessibility_label(label)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        action();
      })
      .child(svg(iconPath).size(13.5));
  }

  render() {
    const t = theme();
    const p = this.me();
    if (!p) return div();
    const name = namer()(p);
    const pic = icon(p.program, 14, p.focused ? t.foreground : t.muted);
    const st = p.status;
    const pane = p.pane;

    const isLight = settings()?.dark === false;
    const headBg = isLight ? (p.focused ? t.raised : t.surface) : (p.focused ? "#222222" : "#1d1d1d");
    const hairline = isLight ? t.border : "#272727";

    return v_flex()
      .id(`pane-head-${pane}`)
      .size_full()
      .rounded_t(8)
      .bg(headBg)
      .on_hover((hovered, cx) => { this.hovered = hovered; cx.notify(); })
      .on_click(() => run("pane.focus", { pane }))
      .child(h_flex()
        .flex_1()
        .min_h(0)
        .px(10)
        .gap(8)
        .items_center()
        .text_size(12.5)
        .when(Boolean(pic), (el) => el.child(pic))
        .child(div().flex_none().truncate().max_w(260).text_color(p.focused ? t.foreground : t.muted).child(name))
        .child(div().flex_1().truncate().text_color(t.dim).child(folder(p.cwd)))
        .when(st === "working", (el) => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
        .when(st === "blocked", (el) => el.child(div().size(14).flex_none().rounded(4).bg(t.blocked + "26").text_size(11).font_bold().text_color(t.blocked).flex().items_center().justify_center().accessibility_label("Needs you").child("!")))
        .when(st === "done", (el) => el.child(div().size(7).flex_none().rounded_full().bg(t.done)))
        .when(this.hovered, (el) => el.child(h_flex().flex_none().gap(3).items_center()
          .child(this.button(t, `ph-r-${pane}`, "mods/pane/split-right.svg", "Split right", () => run("pane.split", { direction: "right", pane })))
          .child(this.button(t, `ph-d-${pane}`, "mods/pane/split-down.svg", "Split down", () => run("pane.split", { direction: "down", pane })))
          .child(this.button(t, `ph-z-${pane}`, `mods/pane/${p.zoomed ? "unzoom" : "zoom"}.svg`, p.zoomed ? "Unzoom pane" : "Zoom pane", () => run("pane.zoom", { pane })))
          .child(this.button(t, `ph-x-${pane}`, "mods/pane/close.svg", "Close pane", () => run("pane.close", { pane }))))))
      .child(div().w_full().h(1).flex_none().bg(hairline));
  }
}
