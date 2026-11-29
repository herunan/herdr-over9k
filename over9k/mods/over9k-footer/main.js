import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
// Over9k's clone of the shipped workspace-chrome: the footer also has Over9k help & options,
// and the header your company's logo (Options › Logo).
import { theme, themes, run, props, window, shared, setShared, updates, layout, openOverlay, exec, settings, appHome, readTextFile, writeTextFile } from "herdr";

// Where install.sh says Over9k was installed from: {path, commit, branch, version}.
const SOURCE = 'cat "${XDG_DATA_HOME:-$HOME/.local/share}/over9k/source.json"';
// What that clone has had since ($1 path, $2 commit, $3 branch): fetch quietly
// (never asking for a password; Herdr stops it after 30s), with the tags. Updates
// go release to release: the newest version tag (v1.2.3) on that branch, and
// until a repo has one, the branch itself. Prints the tag (an empty line without
// one), how many commits it has that the install hasn't, their subjects (newest
// first), then after MARK that release's CHANGELOG.md. Any failure: exits non-zero.
const MARK = "==CHANGELOG==";
const NEWS = `export GIT_TERMINAL_PROMPT=0 GIT_SSH_COMMAND="\${GIT_SSH_COMMAND:-ssh -o BatchMode=yes -o ConnectTimeout=10}"
git -C "$1" -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=15 fetch -q --tags origin "$3" || exit 1
tag=$(git -C "$1" tag --list 'v[0-9]*' --sort=-v:refname --merged "origin/$3" 2>/dev/null | head -n 1)
to=\${tag:-origin/$3}
echo "$tag"
git -C "$1" rev-list --count "$2..$to" || exit 1
git -C "$1" log -n 30 --format=%s "$2..$to"
echo "${MARK}"
[ -z "$tag" ] || git -C "$1" show "$tag:CHANGELOG.md" 2>/dev/null
exit 0`;
// Whether version a ("1.10.0") is newer than b; an unknown b is older than anything.
const newer = (a, b) => {
  if (!b) return true;
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
};
// CHANGELOG.md's entries ("- ..." under "## 1.2.3") for the versions after `from`
// up to `to`, newest first as written; without `from`, only `to`'s.
function notes(text, from, to) {
  const out = [];
  let on = false;
  for (const line of (text ?? "").split("\n")) {
    const h = line.match(/^##\s+v?(\d+(?:\.\d+)*)/);
    if (h) { on = from ? newer(h[1], from) && !newer(h[1], to) : h[1] === to; continue; }
    if (/^##\s/.test(line)) { on = false; continue; } // "## Unreleased": not a release's
    if (!on) continue;
    const b = line.match(/^\s*[-*]\s+(.*)$/);
    if (b) out.push(b[1].trim());
    else if (/^\s+\S/.test(line) && out.length) out[out.length - 1] += ` ${line.trim()}`; // an entry's next line
  }
  return out;
}
// How often to look again.
const EVERY = 6 * 60 * 60 * 1000;

// The company logo (Options › Logo: { light, dark }, each { path, aspect,
// layers? }): this appearance's, else the other's. It takes the Herdr icon's
// place, as high (20px), at most 110 wide; drawn as over9k-options' logo.js
// draws it: its colour layers stacked as tinted svg()s (sharp, no dark fringes),
// else the image.
function logoView(t) {
  const l = shared("sidebar.options")?.logo ?? {};
  const x = settings()?.dark === false ? l.light ?? l.dark : l.dark ?? l.light;
  if (!x?.path) return null;
  const a = x.aspect > 0 ? x.aspect : 1, w = Math.min(110, Math.round(20 * a)), h = Math.round(w / a);
  if (!x.layers?.length) return image(x.path).w(w).h(h).flex_none();
  return div().relative().w(w).h(h).flex_none().children(x.layers.map(y =>
    svg(y.path).absolute().inset_0().w(w).h(h).text_color(y.color === "currentColor" ? t.foreground : y.color)));
}

// Translucent (Options › Look): the window blurs what's behind it (the layout
// root's window_blur) and shows it through one sheet of glass, the theme's chrome
// colour at GLASS, set as the root's background. For that sheet to be the only
// thing in the way, the theme's chrome, canvas and background go clear (the
// root's colors): the bars and the sidebar stack several layers of chrome, which
// would otherwise add up unevenly. Terminals stay solid.
const GLASS = "db"; // how solid the glass is: 86% (less, and text over a busy desktop gets hard to read)
const CLEAR = ["chrome", "canvas", "background"];

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// To the rail (40px) or completely hidden (when Options › Look › Hide sidebar when collapsed is on),
// or back to the expanded width it had. Batches footer + sidebar height/width in one synchronous turn
// so there is never a second-frame layout jump on the right pane.
function toggleSidebar() {
  const root = layout();
  const sb = find(root, "sidebar");
  const ft = find(root, "sidebar-footer");
  const hideMode = Boolean(shared("sidebar.options")?.hideSidebarOnCollapse);
  if (sb?.hidden) {
    const targetW = shared("sidebar.width") ?? 268;
    if ((ft?.size?.px ?? 36) !== 36) run("layout.resize", { id: "sidebar-footer", px: 36 });
    if ((sb?.size?.px ?? targetW) !== targetW) run("layout.resize", { id: "sidebar", px: targetW });
    run("layout.show", { id: "sidebar" });
    return;
  }
  const width = sb?.size?.px;
  if (!narrow()) {
    if (width && shared("sidebar.width") !== width) setShared("sidebar.width", width);
    if (hideMode) {
      run("layout.hide", { id: "sidebar" });
    } else {
      if ((ft?.size?.px ?? 36) !== 84) run("layout.resize", { id: "sidebar-footer", px: 84 });
      run("layout.resize", { id: "sidebar", px: 40 });
    }
  } else {
    const targetW = shared("sidebar.width") ?? 268;
    if ((ft?.size?.px ?? 84) !== 36) run("layout.resize", { id: "sidebar-footer", px: 36 });
    run("layout.resize", { id: "sidebar", px: targetW });
  }
}

export default class WorkspaceChrome extends View {
  // The footer copy looks for a newer Over9k now and every few hours (the
  // option Check for updates); the brand row's copy doesn't.
  init(_props, cx) {
    this.footer = Boolean(props()?.footer);
    this.footerHeight = find(layout(), "sidebar-footer")?.size?.px ?? 36;
    this.checking = shared("sidebar.options")?.checkUpdates !== false;
    if (!this.footer) return;
    this.check();
    cx.timer.every(EVERY, () => this.check());
    this.glass(cx);
    cx.timer.every(2000, (cx) => this.glass(cx));
  }

  // Keeps the shown layout's file as Translucent wants it, looking every 2s:
  // written when the switch, the theme or the layout changes, and again whenever
  // the file is put back (an update, a reset). Off: the root as it was (shared
  // "over9k.glass" keeps its background), and then left alone.
  glass(cx) {
    const name = shared("layout"), want = shared("sidebar.options")?.translucent === true, kept = shared("over9k.glass") ?? null;
    if (!name || (!want && kept?.layout !== name)) return;
    const base = themes().find((x) => x.name === settings()?.theme)?.colors;
    if (!base?.chrome) return;
    // The file is read every time, not only when the switch or the theme changed:
    // an update copies the mods first and the layout's file after them, so what
    // this wrote a moment before is replaced without anything here changing.
    if (this.glassBusy) return;
    this.glassBusy = true;
    cx.spawn(async () => {
      try {
        const path = `${appHome().replace(/\\/g, "/")}/layouts/${name}.json`;
        const text = await readTextFile(path), was = JSON.parse(text), next = { ...was };
        const colors = Object.fromEntries(Object.entries(was.colors ?? {}).filter(([k]) => !CLEAR.includes(k)));
        if (want) {
          for (const k of CLEAR) if (base[k]) colors[k] = `${base[k].slice(0, 7)}00`;
          next.window_blur = true;
          next.background = `${base.chrome.slice(0, 7)}${GLASS}`;
        } else {
          delete next.window_blur;
          next.background = kept?.background ?? "canvas";
        }
        if (Object.keys(colors).length) next.colors = colors;
        else delete next.colors;
        const out = `${JSON.stringify(next, null, 2)}\n`;
        if (out !== text) await writeTextFile(path, out, text);
        setShared("over9k.glass", want ? { layout: name, background: kept?.layout === name ? kept.background : was.window_blur ? "canvas" : was.background ?? "canvas" } : null);
      } catch {}
      this.glassBusy = false;
    });
  }

  // The installed version (shared "over9k.version", for Help & options' title),
  // then a newer Over9k where it was installed from (a git clone): the newest
  // release there (its version and what its CHANGELOG.md says is new since this
  // one, else its commits' subjects) goes to shared "over9k.update" for the chip
  // below and Help & options' notice. Quiet on any failure (offline, not a clone,
  // no git).
  async check() {
    if (!this.footer) return;
    const src = await exec("sh", ["-c", SOURCE]).catch(() => null);
    let s = null;
    try { s = JSON.parse(src?.stdout ?? ""); } catch {}
    if ((s?.version ?? null) !== (shared("over9k.version") ?? null)) setShared("over9k.version", s?.version ?? null);
    if (shared("sidebar.options")?.checkUpdates === false) return;
    if (!s?.path || !s.commit || !s.branch) return;
    const r = await exec("sh", ["-c", NEWS, "sh", s.path, s.commit, s.branch]).catch(() => null);
    if (r?.code !== 0) return;
    const [head, changelog = ""] = r.stdout.split(`\n${MARK}\n`);
    const [tag, count, ...subjects] = head.split("\n");
    const behind = Number(count) || 0, version = tag.replace(/^v/, "") || null;
    if (!behind) return setShared("over9k.update", { behind: 0, checked: Date.now() });
    const told = version ? notes(changelog, s.version, version) : [];
    setShared("over9k.update", { behind, log: told.length ? told : subjects.filter(Boolean), path: s.path, branch: s.branch,
      tag: tag || null, version, from: s.version ?? null, checked: Date.now() });
  }

  button(id, label, action, tip = null, box = 28) {
    const t = theme();
    return div().id(id).size(box).flex_none().flex().items_center().justify_center().rounded(7).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
      .when(Boolean(tip), el => el.tooltip(tip))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action).child(label);
  }
  render() {
    const t = theme();
    const collapsed = narrow();
    if (props()?.footer) {
      // Check for updates turned back on: looks now.
      const checking = shared("sidebar.options")?.checkUpdates !== false;
      if (checking && !this.checking) this.check();
      this.checking = checking;
      const news = checking && shared("over9k.update")?.behind > 0;
      const wantH = collapsed ? 84 : 36;
      const liveH = find(layout(), "sidebar-footer")?.size?.px ?? this.footerHeight;
      if (liveH !== wantH) {
        this.footerHeight = wantH;
        run("layout.resize", { id: "sidebar-footer", px: wantH });
      } else {
        this.footerHeight = wantH;
      }
      // Match T3 Code's compact bottom-left icon bar (~12pt glyph = 14px SVG in 24px hit targets).
      const iconBtn = (id, icon, label, action, dot = null) => h_flex().id(id).relative().size(24).flex_none()
        .items_center().justify_center().rounded(6).cursor_pointer().tooltip(label)
        .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(action)
        .child(svg(`mods/over9k-footer/${icon}.svg`).size(14))
        .when(Boolean(dot), (el) => el.child(div().absolute().top(2).right(2).size(5).rounded_full().bg(dot)));
      const items = [
        iconBtn("settings", "settings", "Settings", () => run("app.settings"), updates().app.ready ? t.accent : null),
        iconBtn("over9k-options", "sliders", "Over9k help & options", () => openOverlay({ mod: "over9k-options", kind: "dialog", width: 740, height: 600 }), news ? t.ansi1 : null),
        iconBtn("machine", "plus", "Add machine", () => run("mod.open", { name: "machine-add" })),
      ];
      if (collapsed) {
        return v_flex().id("over9k-footer-rail").size_full().bg(t.chrome).pl(12).pr(4).py(4).gap(2).justify_center().children(items);
      }
      return h_flex().id("over9k-footer").size_full().bg(t.chrome).px(10).gap(5).items_center().children(items);
    }
    // Keep the sidebar toggle pixel-locked right next to the macOS traffic lights so
    // expanding/collapsing never shifts its position. When collapsed narrower than that
    // x coordinate, over9k-tabs renders the exact same button at the exact same x.
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    const zoom = settings().zoom || 1;
    const isMac = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights;
    const toggleX = isMac ? Math.round((root.traffic_lights[0] + 68) / zoom) : 10;
    const sidebarPx = sidebar?.size?.px ?? 0;
    const inTabs = Boolean(isMac) && collapsed && sidebarPx < toggleX;
    if (inTabs) return h_flex().id("brand").size_full().bg(t.chrome);
    if (collapsed) {
      return h_flex().id("brand").size_full().bg(t.chrome).pt(2).pl(10).pr(2).items_center()
        .child(this.button("sidebar-toggle", svg("mods/workspace-chrome/sidebar.svg").size(18), toggleSidebar, "Expand sidebar", 28));
    }
    const logo = logoView(t);
    return h_flex().id("brand").size_full().bg(t.chrome).pt(2).pl(toggleX).pr(0).gap(6).items_center()
      .child(this.button("sidebar-toggle", svg("mods/workspace-chrome/sidebar.svg").size(18), toggleSidebar, "Collapse sidebar", 28))
      .when(Boolean(logo), (el) => el.child(logo))
      .child(div().flex_1())
      .child(this.button("search", svg("mods/over9k-footer/search.svg").size(15), () => run("mod.open", { name: "picker" }), "Search", 28));
  }
}
