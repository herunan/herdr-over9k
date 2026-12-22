# Changelog

What's new in each release of Over9k, newest first. Over9k help & options shows
the entries of the releases you don't have yet, next to its Update button, so
each one is a single line that reads on its own. Pictures, the README and
tools/pictures don't need a release: installs don't use them, so they go out
with the next real one.

## Unreleased

- Timeline: a button on each Claude Code agent's row opens that agent's timeline, whichever agent you're in; its header shows the repo and branch; a prompt read in full can be copied, its reply too, or sent to the agent again
- To-do: items grouped by the branch they were added on, each group with a Send all that hands it to the agent in that worktree, or starts one there
- Tabs wrap onto more lines when they don't fit, a line shows where a dragged tab will land, and a middle click closes a tab
- Agent PRs: under Changes, the pull requests the agent you're in opened, each with its checks, review and whether it can merge; a click opens it, and one that can merge clean has a Merge button (a second click confirms). A PR counts however the agent opened it (make pr, a script, a skill, in the background) if the agent saw it created (needs gh; Claude Code agents on this computer)
- Fixes: a Projects folder that is a link (say ~/Code on another disk) lists its projects, and on Windows subagent, background-task and Codex rows show

## 0.5.0

- Chat view: any agent's session as a chat, a click from its CLI; pictures and files shown, model, effort and mode a click away, questions answered with a click, and the mic with Superwhisper
- Chat view in long sessions: no jumping as you send, and replies show at once
- Options: its pages grouped under Sidebar, Panels, Agents and Window
- Extensions › Browse: a Marketplaces tab with Add marketplace, and what you already have, folded
- Windows: to-do lists, background tasks, folder pickers and agents' details work there too
- Fixes: the launcher key (Cmd+Shift+A) works again, updates show again for Over9k installed from ~/Code, and home can't be pinned as a project

## 0.4.0

- Extensions: your agents' skills, plugins and MCP servers in the right panel; read skills, install plugins, sign in to servers

## 0.3.11

0.3.1 to 0.3.11 were mostly new pictures, flattened into this one entry.

- Preview is called Simulator & Web Preview now: an iOS/Android simulator or your web app, live
- Maximise your agentic productivity and visibility: Over9k's headline, now in Help & options and the installer
- Help: Voice is just an option, Superwhisper's voice prompt by default
- Pictures: new ones for the layout and every part, made for the gallery, with the Over9k title in blue and gold

## 0.3.0

- Preview: your web app, or an iOS simulator or Android emulator, live beside the panes or in full; click, scroll and type in it
- Voice: Superwhisper pops up (Options › Voice, for new agents; off by default) when a Claude Code agent finishes, without holding it up; what you say is sent as your message
- Help: pages for Preview, Voice, your logo, Translucent, collapsed mode, and Find and switch

## 0.2.1

- Fix: Translucent stays on after an update (it went solid until switched off and on)
- Fix: the rail's sidebar button sits in line with the list under it

## 0.2.0

- Sidebar: folded to its rail, it still lists spaces, agents and usage

## 0.1.0

- Releases: Over9k has versions now, and updates go release to release
- Search: Cmd+K (Ctrl+Shift+K off macOS) finds a project or an agent by name
- Sidebar: a line between computers, and their names in bold
- Parked: order by name or by last worked on (A–Z / Recent on its header)
- Usage: subscriptions that only a connected computer has get a row too
- Options › Look: Translucent, the sidebar and bars as frosted glass
- Options › Logo: your company's logo in the sidebar's header
- Options › Agent rows: ask before closing an idle agent (#13)
- Fix: a Claude subscription no longer shows as "API" with a cost (#12)
