// Agent PRs: the pull requests the agent you're in opened, under Changes in the
// right panel (block "agent-prs" in the panel-body stack's "changes" column, so
// Changes' button shows both; over9k-options hides it). Each with where it stands now:
// open, draft, merged or closed; its checks (failing, running, passing); its
// review; and whether it can merge (conflicts, behind, blocked, ready). Click
// one to open it on GitHub. One that can merge clean (no conflicts, checks and
// reviews satisfied) has a Merge button: a click arms it ("Click again to merge",
// as the sidebar's push), a second merges it with the repo's own method (squash
// if allowed), and only if nothing was pushed since it was read.
// Claude Code agents only: prs.py finds the terminal's session from Claude
// Code's own session files (~/.claude or any ~/.claude-*), reads its transcript
// and its subagents' for the PR links a create call returned (gh pr create, or
// a create-PR API or MCP call), so it finds PRs in any repo, even from a folder
// that isn't one, then asks gh about each. Followed: the agent you're in, else
// the last one you were in. Refreshed when you change agent and every minute,
// but only while the list shows: nothing is read or asked with the panel closed
// or on another tab. This computer's agents only (the session files are here).

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, focused, exec, theme, appHome, window, checking, layout } from "herdr";

// Python 3 runs as "python3", else "python" (as on Windows): found once.
let PY = null;
const python = (args, opts) => (PY ??= exec("python3", ["-c", "1"]).then((r) => (r?.code === 0 ? "python3" : "python"), () => "python"))
  .then((p) => exec(p, args, opts));

const READER = () => `${appHome()}/mods/over9k-prs/prs.py`;
const POLL = 60000;
// Another computer's terminal ("laptop/t3"): never read. Its session files and
// transcript are there, and a process number here would be some other program's.
const away = (terminal) => Boolean(terminal?.includes("/"));
// A layout block, by id.
const find = (node, id) => (!node ? null : node.id === id ? node : (node.children ?? []).reduce((got, c) => got ?? find(c, id), null));
const ago = (iso) => {
  if (!iso) return "";
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  return s < 90 ? "just now" : s < 5400 ? `${Math.round(s / 60)}m ago` : s < 129600 ? `${Math.round(s / 3600)}h ago` : `${Math.round(s / 86400)}d ago`;
};

export default class AgentPrs extends View {
  init(_props, cx) {
    this.target = null; // the agent's terminal
    this.data = {}; // terminal -> { prs, note }
    this.at = {}; // terminal -> when it was last read (ms)
    this.busy = new Set();
    this.merging = {}; // "repo#n" -> "merging" | an error from gh
    this.armed = null; // Merge clicked once: { key, until }; a second click merges
    if (checking()) return;
    // Often, but it only looks: a read happens when one is due (a hidden panel
    // may not render, so this also notices it coming back into view).
    cx.timer.every(5000, (cx) => this.due(cx));
  }

  // Whether the list shows: the side panel open on Changes, this block not turned
  // off in Options (in a layout without that panel, always).
  shown() {
    const root = layout(), body = find(root, "panel-body"), me = find(body, "agent-prs");
    if (!body || !me) return true;
    return body.active === "changes" && !me.hidden && !find(root, "panel")?.hidden;
  }

  // Reads what is due, while the list shows: the agent followed, once a minute;
  // and a shell you're in that wasn't running Claude Code, which may be now.
  due(cx) {
    if (checking() || window()?.visible === false || !this.shown()) return;
    const f = focused(), here = f && (f.shown ?? f.terminal);
    for (const t of new Set([this.target, here && this.data[here]?.claude === false ? here : null])) {
      if (t && Date.now() - (this.at[t] ?? 0) >= POLL) this.load(t, cx);
    }
  }

  // The agent you're in: the focused terminal if it's one, or if it runs Claude
  // Code at all (Claude started inside a shell, say by claude --resume, isn't in
  // agents(): prs.py finds it from the process); else the agent in the focused
  // pane or tab (a Chat view is a pane of its own, beside its agent's terminal;
  // a dev server's shell beside it); else the one shown already.
  pick() {
    const f = focused(), all = agents();
    if (!f) return this.target;
    const is = (x) => x && all.some((a) => a.address === x);
    if (is(f.shown)) return f.shown;
    if (is(f.terminal)) return f.terminal;
    const here = f.shown ?? f.terminal;
    if (here && this.data[here]?.claude !== false) return here; // unread yet, or Claude
    const inPane = all.find((a) => a.pane === f.pane);
    if (inPane) return inPane.address;
    const inTab = all.filter((a) => a.tab === f.tab);
    if (inTab.some((a) => a.address === this.target)) return this.target;
    return inTab[0]?.address ?? this.target;
  }

  load(terminal, cx) {
    if (this.busy.has(terminal) || away(terminal)) return;
    this.at[terminal] = Date.now();
    this.busy.add(terminal);
    cx.spawn(async (cx) => {
      try {
        const r = await python(["-I", READER(), terminal], { timeout: 60000 });
        const d = JSON.parse(r.stdout);
        this.data[terminal] = { claude: Boolean(d.session), name: d.name, prs: d.prs ?? [], note: d.note === "Not a Claude Code session" ? "Agent PRs shows Claude Code agents" : d.note };
      } catch (e) {
        this.data[terminal] = { prs: this.data[terminal]?.prs ?? [], note: `Couldn't read its PRs: ${e}` };
      }
      this.busy.delete(terminal);
      cx.notify();
    });
  }

  merge(p, cx) {
    const key = `${p.repo}#${p.number}`;
    if (this.merging[key] === "merging") return;
    // A merge can't be taken back: the first click only arms the button.
    if (!(this.armed?.key === key && Date.now() < this.armed.until)) {
      this.armed = { key, until: Date.now() + 4000 };
      cx.notify();
      cx.timer.after(4000, (cx) => { if (this.armed?.key === key) { this.armed = null; cx.notify(); } });
      return;
    }
    this.armed = null;
    this.merging[key] = "merging";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = JSON.parse((await python(["-I", READER(), "merge", p.repo, String(p.number), p.head], { timeout: 90000 })).stdout);
        if (r.ok) delete this.merging[key];
        else this.merging[key] = r.error || "Couldn't merge";
      } catch (e) {
        this.merging[key] = `Couldn't merge: ${e}`;
      }
      cx.notify();
      if (this.target) { this.at[this.target] = 0; this.load(this.target, cx); }
    });
  }

  mergeButton(p, t) {
    const key = `${p.repo}#${p.number}`, busy = this.merging[key] === "merging", armed = !busy && this.armed?.key === key;
    return div().id(`merge-${p.repo}-${p.number}`).px(7).rounded(4).bg(busy ? t.hover : t.ansi2).text_color(busy ? t.muted : t.chrome)
      .text_size(10.5).font_semibold().cursor_pointer()
      .hover((s) => s.opacity(0.85))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); this.merge(p, cx); })
      .child(busy ? "Merging…" : armed ? "Click again to merge" : "Merge");
  }

  chip(text, color) {
    return div().px(5).rounded(4).border_1().border_color(color + "66").text_color(color).text_size(10.5).child(text);
  }

  row(p, t) {
    const [color, label] = p.state === "MERGED" ? [t.ansi5, "Merged"] : p.state === "CLOSED" ? [t.dim, "Closed"] : p.draft ? [t.muted, "Draft"] : [t.ansi2, "Open"];
    const c = p.checks ?? { pass: 0, fail: 0, pending: 0 }, open = p.state === "OPEN";
    const review = { APPROVED: [t.ansi2, "Approved"], CHANGES_REQUESTED: [t.blocked, "Changes requested"], REVIEW_REQUIRED: [t.muted, "Needs review"] }[p.review];
    const merge = { DIRTY: [t.blocked, "Conflicts"], BEHIND: [t.ansi3, "Behind"], BLOCKED: [t.muted, "Blocked"], UNSTABLE: [t.ansi3, "Unstable"], CLEAN: [t.ansi2, "Ready to merge"], HAS_HOOKS: [t.ansi2, "Ready to merge"] }[p.merge];
    const chips = p.error ? [this.chip("Couldn't read", t.blocked)] : [
      this.chip(label, color),
      c.fail ? this.chip(`✗ ${c.fail} failing`, t.blocked) : null,
      c.pending ? this.chip(`● ${c.pending} running`, t.working) : null,
      !c.fail && !c.pending && c.pass ? this.chip(`✓ ${c.pass}`, t.ansi2) : null,
      open && review ? this.chip(review[1], review[0]) : null,
      // A draft can't merge yet: its merge state would only mislead.
      open && !p.draft && merge ? this.chip(merge[1], merge[0]) : null,
    ].filter(Boolean);
    // Merges clean: open, not a draft, GitHub says CLEAN (or HAS_HOOKS), and we know its head.
    const canMerge = !p.error && open && !p.draft && (p.merge === "CLEAN" || p.merge === "HAS_HOOKS") && Boolean(p.head);
    const failed = this.merging[`${p.repo}#${p.number}`];
    if (canMerge || failed === "merging") chips.push(this.mergeButton(p, t));
    return v_flex().id(`pr-${p.repo}-${p.number}`).gap(4).px(8).py(7).rounded(8).cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => cx.open_url(p.url))
      .child(h_flex().gap(6).items_center().min_w(0)
        .child(div().flex_none().size(7).rounded(4).bg(color))
        .child(div().flex_none().text_size(12).text_color(t.dim).child(`#${p.number}`))
        .child(div().min_w(0).truncate().text_size(12.5).text_color(open ? t.foreground : t.muted).child(p.title ?? p.error ?? "")))
      .child(h_flex().pl(13).gap(4).flex_wrap().items_center().children(chips))
      .when(Boolean(failed) && failed !== "merging", (el) => el.child(div().pl(13).text_size(11).text_color(t.blocked).child(failed)))
      .child(div().pl(13).truncate().text_size(11).text_color(t.dim)
        .child([p.repo.split("/")[1], p.openedAt && `opened ${ago(p.openedAt)}`, p.updatedAt && `updated ${ago(p.updatedAt)}`].filter(Boolean).join(" · ")));
  }

  render(cx) {
    const t = theme();
    const target = this.pick();
    // A new agent is read at once, if the list shows; else when it next does.
    if (target !== this.target) this.target = target;
    this.due(cx);
    const a = target && agents().find((x) => x.address === target);
    const d = away(target) ? { prs: [], note: "Agent PRs shows this computer's agents" } : target ? this.data[target] : null, list = d?.prs ?? [];
    const name = a ? a.pane_name || (a.tab_name && !/^\d+$/.test(a.tab_name) ? a.tab_name : null) || a.space_name || a.title : target ? this.data[target]?.name ?? "" : "";
    const open = list.filter((p) => p.state === "OPEN").length;
    const note = !target ? "Go to an agent to see the pull requests it opened"
      : !d ? "Reading its session…"
      : !list.length ? d.note ?? "It hasn't opened a pull request yet" : null;
    return v_flex().size_full().bg(t.chrome).text_color(t.foreground)
      .child(h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().flex_none().font_semibold().child("Agent PRs"))
        .when(open > 0, (el) => el.child(div().flex_none().px(5).py(1).rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.muted)
          .child(`${open} open`)))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.dim).child(name))
        .when(Boolean(target) && !away(target), (el) => el.child(div().id("prs-refresh").flex_none().px(4).rounded(4).cursor_pointer().text_size(12).text_color(t.dim)
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => this.load(target, cx)) // asked for: read now, due or not
          .child(this.busy.has(target) ? div().frames(["◐", "◓", "◑", "◒"], 120) : "↻"))))
      .when(Boolean(note), (el) => el.child(div().px(14).py(10).text_size(12).text_color(t.dim).child(note)))
      .child(v_flex().id("prs-scroll").flex_1().min_h(0).overflow_y_scrollbar().px(8).pt(6).pb(8).gap(2)
        .children(list.map((p) => this.row(p, t))));
  }
}
