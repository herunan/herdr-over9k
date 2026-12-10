// The top bar's panel buttons (Files, Changes, To-do, Timeline, Agent PRs, Extensions,
// Preview), for where they go when Options › Look › Tabs in the top bar is off
// and that bar is gone: the top right of the lead pane's header (over9k-pane). As over9k-tabs draws
// them: an icon; on hover its name shows at once in a small label just below
// (the icon doesn't widen, so nothing moves under the pointer). `view` keeps which
// one is hovered.
// Shared by over9k-footer and over9k-pane; keep the copies the same.

import { svg } from "gpui-kit";
import { h_flex, Popup } from "gpui-base";
import { run, layout, shared, window } from "herdr";

export function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

export const tabsOff = () => (shared("sidebar.options") ?? {}).tabs === false;

// A label straight under an element while view.hoverPanel is its id.
export function hint(t, view, id, label, el) {
  return Popup.new(`hint-${id}`, el).anchor("top_center")
    .when(view.hoverPanel === id, (p) => p.content(h_flex().mt(6).px(8).h(22).items_center().rounded(6)
      .bg(t.popover ?? t.raised).border_1().border_color(t.border).text_size(11.5).text_color(t.foreground).child(label)));
}

export function panelButtons(t, view, { windowButtons = false, bg = t.background } = {}) {
  const root = layout(), panel = find(root, "panel"), body = find(root, "panel-body"), workMain = find(root, "work-main");
  const o = shared("sidebar.options") ?? {}, enabled = shared("workspace.panels") ?? ["files", "changes"];
  const showing = panel && !panel.hidden ? body?.active ?? null : null;
  const btn = (id, label, iconPath, on, click) => hint(t, view, id, label, h_flex().id(`pb-${id}`).h(24).w(26).flex_none().items_center().justify_center().rounded(6)
    .bg(on ? t.selected : bg).text_color(on ? t.foreground : t.muted)
    .hover((s) => s.bg(t.hover)).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_hover((h, cx) => { if (h ? view.hoverPanel !== id : view.hoverPanel === id) { view.hoverPanel = h ? id : null; cx.notify(); } })
    .on_click((_e, cx) => { cx.stop_propagation(); click(); })
    .child(svg(iconPath).size(14)));
  const side = (id, label, iconPath) => btn(id, label, iconPath, showing === id, () => {
    if (showing === id) run("layout.hide", { id: "panel" });
    else { run("layout.select", { stack: "panel-body", child: id }); run("layout.show", { id: "panel" }); }
  });
  const previewSide = showing === "preview", previewFull = workMain?.active === "preview-full";
  const list = [];
  if (enabled.includes("files")) list.push(side("files", "Files", "mods/files/file.svg"));
  if (enabled.includes("changes")) list.push(side("changes", "Changes", "mods/changes/changes.svg"));
  if (o.todos !== false) list.push(side("todos", "To-do", "mods/workspace-chrome/circle-check.svg"));
  if (o.timeline !== false) list.push(side("prompts", "Timeline", "mods/over9k-prompts/timeline.svg"));
  if (o.agentPrs !== false && find(body, "agent-prs")) list.push(side("agent-prs", "Agent PRs", "mods/over9k/pull-request.svg"));
  if (o.extensions !== false && find(body, "extensions")) list.push(side("extensions", "Extensions", "mods/over9k-extensions/extensions.svg"));
  if (o.preview !== false && find(body, "preview")) list.push(btn("preview", "Preview", "mods/over9k-preview/icons/preview.svg", previewSide || previewFull, () => {
    if (previewFull) run("layout.select", { stack: "work-main", child: "main" });
    if (previewSide) run("layout.hide", { id: "panel" });
    if (previewSide || previewFull) return;
    if (workMain && (shared("over9k.preview") ?? {}).mode === "full") return run("layout.select", { stack: "work-main", child: "preview-full" });
    run("layout.select", { stack: "panel-body", child: "preview" }); run("layout.show", { id: "panel" });
  }));
  const w = window();
  if (windowButtons && w?.buttons) {
    list.push(btn("win-min", "Minimise", "mods/over9k-footer/minus.svg", false, () => run("window.minimize")));
    list.push(btn("win-max", "Maximise", "mods/over9k-footer/square.svg", false, () => run("window.maximize")));
    list.push(btn("win-close", "Close", "mods/pane/close.svg", false, () => run("window.close")));
  }
  return list;
}
