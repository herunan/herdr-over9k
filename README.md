# Over9k for Herdr

## Maximise your agentic productivity and visibility.

Over9k is a layout for
[Herdr](https://herdr.dev) that turns one window into mission control for every
coding agent you run: every project, every agent and every computer in one
view, what each one is doing right now, and the app they're building, live,
right next to them.

![Over9k](over9k/preview.png)

- **See everything.** Every agent's status, model, context and last reply, with
  the subagents, background commands and hand-offs it started underneath, across
  all your projects and machines.
- **Chat or CLI.** Any agent's session as a chat, like Claude's app: one
  click in its pane's bar. Replies, files, pictures and diffs as they read; your
  model, effort and mode; `/` and `@`, attachments, dictation, questions as buttons.
- **Simulator & web preview.** An iOS/Android simulator or your web app, live
  beside the panes or in full. Click, tap, swipe and type in it.
- **Never lose the thread.** Agentic to-dos your agents keep for you, a Timeline
  of every prompt, and your 5-hour and weekly limits before you hit them.
- **Spend fewer tokens.** Expired chats restart from a short recap in one click,
  instead of re-reading the whole conversation.
- **Make it yours.** Your company's logo in the header, a translucent window,
  a collapsed rail when you want the room, and, if you use Superwhisper, an
  option to have its voice prompt by default.

Claude Code, Codex, Pi, Kimi Code, Antigravity and local models all work.
Use the whole layout, or [just the parts you want](#get-started).

### [Sidebar](over9k-sidebar): see every agent

![Over9k Sidebar](over9k-sidebar/preview.png)

Every project and every agent working in it, in one list. Point it at your code
folder and each repo shows up on its own, with its branch, uncommitted files,
pull requests, open issues, stars and push/pull; pin the projects you care about and park the rest.
Every agent shows whether it's working or needs you, its model, how full its
context is and how long since it replied, with the subagents, background
commands and scheduled prompts it started underneath. An agent that goes into a
git worktree, and helpers started in one, list under that worktree, beneath its
repo. Links show where the work
is going, into another space or over SSH to another computer. When an agent's
prompt cache has expired, one click clears it and restarts it from a short
recap, instead of paying to re-read the whole chat. And a chat you started
anywhere can hand off to a new agent in the right project, so it becomes
project work (turn that on in Options › Folders).

#### Chat view: any session as a chat

![Over9k Chat view](over9k/previews/chat-view.png)

Comes with the Sidebar. One click on **CLI | Chat** in an agent's pane bar shows
its session as a chat, like Claude's app: replies as they read, steps folded,
files, pictures and diffs as cards. The reply box has your model, effort and mode,
`/` and `@`, attachments and the mic; the details underneath show the folder, the
branch, how full the context is and when the cache runs out. Click again for the CLI.

### [Launcher](over9k-launcher): start, resume, run local

![Over9k Launcher](over9k-launcher/preview.png)

Ctrl+Shift+A (Cmd+Shift+A on macOS), or the sidebar's +, opens one menu for
starting work: a CLI or any installed agent in the space you're in, a new git
worktree, or a past Claude Code, Codex or Pi session to pick up where you left
off. Pi can run on a local
model like Qwen: pick it and its server starts for you, then stop the server
from the same menu when you're done. The models come from Pi's own list
(`~/.pi/agent/models.json`), and `over9k-new-menu/servers.json` says how to
start and stop each one's server.

With the Sidebar, pin the agent you use most from a + menu (for Pi, one of its
models): a little bot appears left of the +, and starts it in one click, on that
device and all its spaces.

### [To-do](over9k-todo): agentic to-dos

![Over9k To-do](over9k-todo/preview.png)

A to-do list for every project, kept by you and your agents together. Agents get
a `todo` command and a short rule (in CLAUDE.md for Claude Code, AGENTS.md for
Codex, Pi and Kimi Code). With **Log** on, they add what you ask for the moment you ask it,
reword an item when you change your mind, and tick it off once it's done and
checked. Turn on **Sync** and the list stays in step with the project's own
TODO.md. Lines in a project's TODO.md that aren't on the list yet show up as
suggestions, to add with one click or delete from the file.

You can add to-dos yourself in plain words: `@fri 3pm` or `@tomorrow` sets when
it's due, and `#api` files it under another project. Any to-do goes to the
current conversation or to a new agent of your choice, with a brief to tick it
when it's done. Ctrl+click (Cmd+click on macOS) picks several, to mark done,
send or delete together. The panel
opens on the project you're in, with **All** a tab away, and done items keep
when they were finished.

### [Timeline](over9k-timeline): what happened, prompt by prompt

![Over9k Timeline](over9k-timeline/preview.png)

The conversation you're in, newest first: each prompt, how long the agent worked
on it, when it finished, the files it changed, the commands it ran and what it
replied, with the tokens it wrote. While the agent works, the time and tokens
tick live, matching the CLI, and the header shows how full its context is.

### [Extensions](over9k-extensions): skills, plugins and MCP servers

![Over9k Extensions](over9k-extensions/preview.png)

Everything your agent can do beyond chatting, in one panel, for Claude Code or
Codex. Read any skill without leaving Herdr. Browse the marketplaces' plugins,
most installed first, search them as you type, and install one in a click; turn
the ones you have off, update or uninstall them. See which MCP servers are
connected, and the one that needs you gets an **Authenticate** button that signs
in from a terminal tab. Add a server by pasting its URL or command.

### [Usage](over9k-usage): your limits before you hit them

![Over9k Usage](over9k-usage/preview.png)

The 5-hour and weekly limits of each plan you use (Claude, Codex and Gemini),
with the plan's name, the percentage used in green, yellow from 50% or red from
80%, and how long until it resets. Click a service to see every limit it
reports, as bars, and click a limit to make it that service's headline instead
of its fullest. Claude billed by use (Amazon Bedrock, Vertex, Foundry or an API
key) has no limits, so its row names how it's billed and shows cost (an estimate
from tokens at list prices), one row per computer: click it for tabs (30 days,
2 weeks, 1 week, 1 day) and a chart of each day's cost by model. The tab you pick
is also the row's number. In the layout it sits above the sidebar's footer; on its
own, it's a single line along the bottom of the window. Codex's numbers come
from its latest session. Claude's need Over9k's session footer for Claude
Code, and Gemini's the one for Antigravity (see [Session footers](#session-footers)). Hide any you don't use
in Options.

### [Simulator & Web Preview](over9k-preview): iOS/Android and your web app, live

![Over9k Simulator & Web Preview](over9k-preview/preview.png)

See the thing your agents are building without leaving Herdr. **Web** shows a
page, usually your dev server, in a browser of its own: click, scroll and type
in it, go back and forward, reload, switch it to a phone's size, or open it in
your real browser. Type `3000` for `localhost:3000`; with no address yet, it
lists the dev servers running in the project. **App** shows an iOS simulator or
Android emulator: click to tap, drag to swipe, type with your keyboard, with
Home, Lock, Volume and Rotate above the screen.

Both open in two ways, and one button moves between them: **beside the panes**,
in the side panel, or **in full**, in the panes' place (switching tab or space
brings the panes back). Each project keeps its own address. An agent can show a
page itself: `sh ~/.config/herdr-app/mods/over9k-preview/preview.sh 5173 full`.

Web needs Chrome, Chromium, Brave or Edge. iOS needs macOS, Xcode and Node;
Android, the Android SDK and Node. The App half is adapted from
[Herdr Simulator](https://github.com/alok-debnath/herdr-simulator) (MIT).

### [Switcher](over9k-switcher): Ctrl+Tab between agents

![Over9k Switcher](over9k-switcher/preview.png)

Jump between agents the way you switch apps. Hold Ctrl and tap Tab: a list
opens with every agent on every space and every connected computer, most
recently used first, each with its status, the name of its conversation and the
space it's in. Tap Tab again to move down, Shift+Tab to go back, and let go of
Ctrl to land on that agent, switching space if it has to. A single tap takes you
straight back to the agent you were in before. It's Ctrl+Tab on macOS too,
since Cmd+Tab belongs to macOS's own app switcher.

### Make it yours

![Over9k: make it yours](over9k/previews/make-it-yours.png)

- **Your logo.** Options › Logo puts your company's logo in the sidebar's
  header, in Herdr's icon's place: one for light themes, one for dark (SVG, PNG
  or JPEG).
- **Translucent.** Options › Look turns the sidebar and bars into frosted glass
  over your wallpaper. Terminals stay solid, and colours stay your theme's.
- **Collapsed mode.** The header's sidebar button folds the sidebar to a slim
  rail that still shows every space and agent: a spinner while one works, a dot
  when it's done or needs you. Hover to name it, click to go there.
- **Voice.** If you use [Superwhisper](https://superwhisper.com) with Claude
  Code (macOS), Options › Voice has its voice prompt pop up by default when an
  agent finishes. `/superwhisper off` in an agent turns it off for that one.

### All together

The Over9k layout puts all eight in one window, with To-do, Timeline, Extensions
and Preview added to Herdr's own tab bar. Over9k help & options, at the bottom of the
sidebar, decides what every row shows, which panels appear and what's set up
for your agents, and its illustrated Help walks through every part, the simulator & web
preview and collapsed mode included.

### Always up to date, and set up your way

![Over9k updates and options](over9k/previews/updates-options.png)

**Updates come to you.** Installed from a git clone, Over9k checks for a newer
release every few hours and puts a red Update chip in the sidebar. Open it to see
the new version and what's in it, then click Update: no restart, and your
settings stay. Every release is in the [changelog](CHANGELOG.md).

**You decide what you see.** Choose what space, agent and subagent rows show, in
one line or two. Turn To-do, Timeline, Extensions and each Usage service on or off, set your
folders, and pin the agent you start most. If you like Over9k, **Star on GitHub**
is right there in Help & options too.

## Get started

```sh
git clone https://github.com/herunan/herdr-over9k.git
cd herdr-over9k
sh install.sh                # Linux, macOS, or Git Bash on Windows
```

On Windows, from PowerShell: `powershell -ExecutionPolicy Bypass -File install.ps1`.
Then open Herdr and pick **Settings › Layout › Over9k** (or, if it's running,
`herdr-app do layout.switch '{"name":"over9k"}'`). **Over9k help & options**
walks you through picking your projects folder. To update: installed from a git
clone, **Over9k help & options** shows an Update chip when there's a newer
version, with what changed and an Update button (it pulls and installs again;
turn the check off in Options › Folders). Otherwise run the installer again from
a newer copy. Either way your settings and lists stay.

**Just the parts you want.** Each mod above also works on its own in your own
layout: `sh install.sh over9k-todo` (on Windows, `install.ps1 -Mod over9k-todo`),
and likewise `over9k-sidebar`, `over9k-launcher`, `over9k-timeline`, `over9k-extensions`,
`over9k-usage`, `over9k-preview` and `over9k-switcher`. A mod docks itself the first time Herdr
sees it. The layout already includes all eight, so install one or the other, not
both.

**What it needs.** Herdr 0.1.12 or newer. git, jq and Python 3 power the git
badges, Claude Code agents' details, the to-do hook, the Timeline and Extensions; without one, Over9k leaves
out what needs it, and the installer says what's missing. Claude Code gets the
most out of it; Codex, Pi and Antigravity agents are listed too. Over9k is
developed on Linux. On macOS, install the tools with `brew install jq python
git`. On Windows, it runs its scripts with [Git for Windows](https://git-scm.com/download/win)'
`sh` (`winget install Git.Git jqlang.jq Python.Python.3.12`; the installer can
add Git's tools to your PATH with `-AddGitToPath`). The macOS and Windows paths
haven't been run there yet, so please report what doesn't work. Two extras read
Linux's `/proc` and stay off elsewhere: finding Codex sessions, and listing
Antigravity's subagents. Claude Code and Antigravity agents' details find
their terminal through `/proc` on Linux and `ps` on macOS. On Windows Claude
Code's ask herdr-core for it, and Antigravity's are left out.

## Shortcuts

| | Linux and Windows | macOS |
|---|---|---|
| Launcher | Ctrl+Shift+A | Cmd+Shift+A |
| Switch agents | Ctrl+Tab, then Tab / Shift+Tab | Ctrl+Tab, then Tab / Shift+Tab |
| Find a project or an agent | Ctrl+Shift+K | Cmd+K |
| Close the tab (asks first) | Ctrl+Shift+W | Cmd+Shift+W |
| Close the pane (asks first) | Ctrl+Shift+X | Cmd+Shift+X |
| Pick one more row or to-do | Ctrl+click | Cmd+click |
| Pick a range | Shift+click | Shift+click |

The switcher keeps Ctrl+Tab on macOS because Cmd+Tab is macOS's own app
switcher. The installers pick the right key file for your OS (`keys.json`, or
`keys.macos.json` on macOS).

## Where agent details come from

From each agent's own files, with nothing to set up:

- **Claude Code:** `~/.claude/sessions/<pid>.json` says which conversation each
  running Claude Code is in, and its process says which Herdr terminal. The
  conversation in `~/.claude/projects` gives the model, effort, context, when
  the prompt cache runs out and when it last replied.
- **Codex:** its session files in `~/.codex/sessions` and its terminal title.
- **Pi:** its footer on screen, and Pi's own model list.
- **Antigravity:** the conversation file its process holds open, in
  `~/.gemini/antigravity-cli`, gives the model, effort, the conversation's
  title and when it last changed. Its context isn't readable there, so that
  one needs a session footer (below).

### Session footers

Some details only reach an agent's session footer, the status line under its
prompt. For those, **Options › Session footers** adds Over9k's, one switch per
agent that needs it, each off unless you turn it on:

- **Claude Code:** needed for your 5-hour and weekly limits (billed by
  use, how it's billed, for its cost). It shows model and effort, context, how long
  the prompt cache lasts and those limits. "Show its limits" on the Usage
  strip turns it on too.
- **Antigravity:** needed for the agent's context and Gemini's limits.
  It shows context and the limits per model group, under Antigravity's own.

Codex and Pi need none. While one is on, it shows instead of any session footer
you set up yourself, and yours comes back when it's off.

## What the installer changes

In Herdr's home (`~/.config/herdr-app`, or wherever `herdr-app --help` says), it
adds the mods (`mods/over9k*`) and the layout (`layouts/over9k.json`), and merges
Over9k's key bindings into `keys.json`. Your earlier `keys.json` is kept as
`keys.json.before-over9k`, and any binding Over9k replaces comes back when you
uninstall.

For Claude Code, and only if you say yes, it sets up two things:
- The to-do rule in `~/.claude/CLAUDE.md` (and in Codex's, Pi's and Kimi Code's `AGENTS.md`),
  plus the `todo` command in `~/.local/bin` (on Windows also `todo.cmd`, for
  PowerShell and cmd; put that folder on your PATH).
- A hook that reminds agents when request logging is on.

Both can be turned off again in Options. It never touches your Claude Code
status line; Over9k's own is a separate switch in Options, off unless you turn
it on. The installer's other options are
`--home <dir>`, `--no-claude` and `--yes` (`-HerdrHome`, `-NoClaude` and `-Yes`
on Windows).

## Uninstall

`sh install.sh --uninstall` (or `install.ps1 -Uninstall`) removes the mods, the
layout, Over9k's key bindings (giving yours back) and its Claude Code pieces.
For a single mod, add its name. Your to-do lists
stay in `~/.local/share/over9k`; delete that folder to remove them too.

## Privacy

Over9k has no server of its own and collects nothing. It reads your agents'
conversation files, your git repos and Herdr's state on your computer, and only
reaches the network through your own tools, in three ways:

- **git:** every 5 minutes it fetches each project with a GitHub or GitLab
  remote, to show how far ahead or behind it is. It pushes and pulls only when
  you click.
- **gh / glab:** in the same pass, if `gh` (GitHub) or `glab` (GitLab) is
  installed, it counts open pull or merge requests and checks whether your
  review is wanted, and on your own repos counts open issues and stars.
- **curl:** the + menu checks whether the local model servers in Pi's list are
  up.

- **Preview:** its browser (a headless Chrome with a profile of its own, in
  `~/.cache/over9k/preview-chrome`) loads the pages you point it at, and
  nothing else. It takes commands on `127.0.0.1` only, and quits when the last
  Preview closes. For an iOS simulator it runs
  [serve-sim](https://github.com/EvanBacon/serve-sim) through `npx`, which
  downloads it from npm the first time.

Other computers you've added to Herdr are reached through Herdr itself.

## In this repo

```
install.sh, install.ps1   install, update, uninstall (the layout, or one mod)
VERSION, CHANGELOG.md     the version, and what's new in each release
tools/build-mods.py       builds the mod folders below from over9k/mods
tools/release.sh          cuts a release: VERSION, a commit and a v1.2.3 tag
tools/pictures/           the pictures, drawn in HTML: sh tools/pictures/render.sh redraws them
over9k/                   the layout: layouts/, mods/, keys.json (keys.macos.json), RECIPE.md, preview.png
  mods/over9k/            the sidebar (+ antigravity/)
  mods/over9k-tabs/       Herdr's tab bar, with To-do, Timeline, Agent PRs, Extensions and Preview added
  mods/over9k-todos/      the To-do panel, todo.sh (the `todo` command), its hook
  mods/over9k-prompts/    the Timeline panel
  mods/over9k-prs/        the Agent PRs panel, prs.py (the PRs an agent opened, from its transcript, then gh)
  mods/over9k-extensions/ the Extensions panel, extensions.py (the only part that runs the agents' CLIs)
  mods/over9k-preview/    Simulator & Web Preview: iOS/Android or a web page, live (+ over9k-preview-screen/, its frames)
  mods/over9k-usage/      the usage rows
  mods/over9k-options/    Help & Options, setup.sh (what the switches set up)
  mods/over9k-menu/       right-click menus
  mods/over9k-new-menu/   the + menu (start agents, resume chats, local models)
  mods/over9k-footer/     the sidebar's footer
  mods/over9k-switcher/   Ctrl+Tab between agents
  mods/over9k-search/     Cmd+K: find a project or an agent
  mods/over9k-close/      asks before closing what's still running
  mods/over9k-handoff/    hand an agent's work to another space
  mods/over9k-rename/     rename dialogs
  mods/over9k-server-stop/  stop a local model's server
  mods/over9k-panel/      the header over a subagent shown in the side panel
over9k-sidebar/ … over9k-switcher/   the eight mods on their own, each with
                          mods/, RECIPE.md (and preview.png, keys.json)
```

## Licence

MIT. See [LICENSE](LICENSE).
