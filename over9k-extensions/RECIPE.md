# Over9k Extensions

Part of [Over9k](../README.md): maximise your agentic productivity and visibility. Everything your agents can do beyond
chatting, in one panel: Claude Code's or Codex's skills, plugins and MCP servers.
Read a skill, browse the marketplaces and install a plugin in one click, see which
servers are connected, and sign in to the ones that need it.

![Over9k Extensions](preview.png)

## What you see

The panel docks on the right, 368px wide, on `background` with a 1px `border` and
a 10px radius.

- **Header**, 42px, with a 1px `border` below: "Extensions" in semibold, then,
  when both Claude Code and Codex are on this computer, a small **Claude Code |
  Codex** switch (a 1px `border` capsule, the picked one on `raised`), and on the
  right a refresh button that spins while anything loads.
- **Three text tabs**, 20px, as the To-do panel's: **Skills 12**, **Plugins 3**,
  **MCP 8**, the picked one on `raised`, its count `dim`.
- **A search field**, 30px, on `raised`, that filters the list you're on.
- **Browse window** (the header's Browse): tabs Skills, Plugins, MCP and
  **Marketplaces** (add one by owner/repo, URL or path; a suggested one;
  each added one with Update and Remove, Remove asking first; Update all).
- **Skills:**
  - **Installed**, a heading with the count: a row per skill: its name, a small
    outlined badge saying where it's from ("Personal", the project's name, or
    the plugin's), and the description on up to two lines in `muted`.
  - **Browse** (Claude Code): the skills in the marketplaces' plugins you don't
    have yet, with the plugin's name as the badge and an **Install** button in
    `accent` that installs that plugin. Under them, "261 more plugins are hosted
    outside their marketplace: their skills show here once installed".
- **Plugins:**
  - A row per installed plugin: name, marketplace in `dim`, version, an Update
    icon (an up arrow; ↻ spinning while it runs), an Uninstall icon (a package
    with a minus), close together; Uninstall asks first in Herdr's confirm dialog
    ("Uninstall <name>?"; Enter or its button uninstalls, Esc cancels), whose
    yes comes back as the mod command "over9k-extensions.uninstall <agent> <id>" and an on/off switch (enable / disable). Open, its description and
    what it adds ("Adds 2 skills, 1 command, 1 MCP server"). Built-in plugins
    (marketplace `builtin`) come with Claude Code: just the switch.
  - **Browse**: the marketplaces' plugins, most installed first: name,
    marketplace, "3.5k installs", the description on two lines and an
    **Install** button in `accent`. Under them, "Showing 40 of 4,100" and Show more.
  - A line along the bottom: "Marketplaces: claude-plugins-official × · + Add ·
    Update".
- **MCP:** a row per server: a 7px dot (`ansi2` connected, `ansi3` needs
  signing in, `ansi1` failed, `dim` otherwise), the name, a source badge
  (`claude.ai`, `user`, `project`, `plugin`…), the state on the right in `dim`
  when it isn't connected ("Off in this folder" when switched off), Log out and
  Remove icons where they apply (Remove asks first, under the row), and an
  on/off switch for the folder you're in (as Claude Code's /mcp keeps it:
  ~/.claude.json projects[folder].disabledMcpServers). Under it the URL or
  command, cut in the middle. **Authenticate**, in `accent`, on every server
  that needs it. Adding a server is in Browse.

## How it behaves

- **Whose:** the agent of the pane you're in when it's Claude Code or Codex, else
  Claude Code, until you pick in the header. One that isn't installed gives
  way to the other; with neither: "Claude Code isn't installed on this computer".
- **Loading:** each tab's list is its own call, so a slow one doesn't hold the
  others. It loads when the panel first shows, when the folder you're in
  changes (Skills and MCP; a hidden panel waits until it shows), after an
  action and on refresh. Never on a timer: listing MCP servers starts each one to
  check it. "Loading…" until the first answer; after that the last list stays
  while a new one comes.
- **Reading a skill:** click it, or ↑/↓ and Enter. Its SKILL.md shows as Markdown
  without the front matter, with a back button and **Open folder**. Esc goes back.
- **Plugins:** click an installed one to open it. Uninstall asks once more
  ("Uninstall? Click again", 3 s). While a command runs, the button says
  "Installing…" (or "Removing…", "Updating…") and can't be clicked. A failure
  shows the command's last lines in red under the row, with ×; a failed install
  also offers **Try in a terminal**. After a change: "Restart running agents, or
  run /reload-plugins in them, to pick this up." until you dismiss it or leave
  the tab.
- **Search:** filters the list at once. On Plugins it also asks the catalog,
  250 ms after the last key (an answer for an older search is dropped).
- **Marketplaces:** × removes one (asks once more); + Add becomes a field for
  "owner/repo, URL or path" (Enter adds, Esc cancels); Update refreshes the
  catalogs, then asks for them fresh.
- **MCP:** hover a server (or click to open it) for **Log out** and **Remove**
  (asks once more); open, "Sign in again" for any server that can sign in.
  **Authenticate** opens a terminal tab, "Sign in: \<server\>", in the space
  you're in: signing in needs a person and a browser. A "Refresh" line stays
  under the server until the next load.
- **+ Add server:** a name and a URL or command. A URL is added as an HTTP
  server (`claude mcp add --transport http --scope user <name> <url>`, `codex mcp
  add <name> --url <url>`); anything else is the command that starts it, split
  on spaces with quotes kept (`claude mcp add --scope user <name> -- <command…>`,
  `codex mcp add <name> -- <command…>`).
- **Keys:** ↑/↓ move, Enter opens or expands, Esc closes the reading view, the
  form being filled or the open row.

## Built from

- **`mods/over9k-extensions/`**, with `mod.json` set to
  `{"place": "right", "size": 368}`:
  - `main.js`: the panel.
  - `extensions.py`: the only thing that talks to the agents' CLIs.
  - `extensions.svg` (the button's puzzle piece), `refresh.svg`.
- **`extensions.py <command>`**, run as `python3 -I extensions.py …`, prints one
  JSON object with both agents in it (`null` for one whose CLI isn't found):
  - **`skills [--cwd <dir>]`:** `{claude: {skills, catalog, elsewhere}, codex: {skills}}`,
    each skill `{name, description, source, from, path, dir}`. `catalog`: the
    skills of plugins not installed, read from the marketplaces on disk
    (`~/.claude/plugins/marketplaces/<name>`, plugins whose source is a path
    there), each also `{plugin, marketplace, pluginDescription}`; `elsewhere`: how
    many plugins are hosted outside their marketplace (not on disk until installed).
  - **`plugins [--query] [--limit] [--refresh]`:** `installed` (`id, name,
    marketplace, version, scope, enabled, description, has`), `available`
    (`id, name, marketplace, description, installs, version`), `total`,
    `marketplaces` and `error`. Claude's catalog is kept for 10 minutes in
    `~/.cache/over9k/extensions/claude-plugins.json`.
  - **`mcp [--cwd <dir>]`:** `servers`, each `{name, target, transport, status,
    note, source, login, logout, remove}`, and `error`.
  - **`do [--cwd <dir>] <agent> <args…>`:** one of a short list of commands
    (plugin install, uninstall, enable, disable, update; marketplace add,
    remove, update; mcp add, remove, logout), anything else refused. Prints
    `{ok, code, out, err}`.
  - **`run <agent> mcp login <name>`** (or `plugin install <id>`): what a
    terminal tab runs. It waits for Enter at the end.
- **The folder:** the focused terminal's, else the space's, else home. A space
  on another computer passes none.
- **herdr:** `focused`, `spaces`, `agents`, `panes`, `layout`, `readTextFile`,
  `exec` (Python, and `sh` for Open folder), `run("tab.new", …)`, `theme`, and
  `TextView.markdown`, `InputState`, `ScrollHandle` from gpui-base.

## Watch out

- Only `extensions.py` runs the CLIs; the panel never calls `claude` or `codex`
  itself.
- When `extensions.py` can't list Codex's plugins (`codex: null`), its Plugins
  tab says "Over9k can't list Codex's plugins yet".
- Plugin and marketplace buttons are Claude Code's only (`do` refuses them for
  Codex).
- Python is found as `python3`, else `python`.
- Every list comes from this computer: in a space on another computer it shows
  this computer's extensions.

## Done when

- With a Claude Code agent focused, Skills lists `~/.claude/skills`, the
  project's `.claude/skills` and each enabled plugin's, with their counts in
  the tabs.
- Clicking a skill shows its SKILL.md as Markdown; Esc goes back.
- Typing "front" on Plugins shows frontend-design in Browse; Install installs it,
  it moves to Installed and the restart line shows.
- A server that needs signing in shows an amber dot and Authenticate; clicking it
  opens a "Sign in: …" terminal tab, and after Refresh the dot is green.
- `herdr-app check mods/over9k-extensions` passes.
