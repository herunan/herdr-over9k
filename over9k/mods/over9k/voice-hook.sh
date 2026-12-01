#!/bin/sh
# Over9k in front of Superwhisper's Claude Code hook (its plugin runs
# ${CLAUDE_HOOK:-<Superwhisper's claude-hook>}; Options › Voice puts this file in
# CLAUDE_HOOK, in ~/.claude/settings.json's env). In Herdr, an agent hears from
# Superwhisper if Options › Voice (~/.cache/over9k/voice-popup: on, else off)
# was ticked when it started: its first hook event keeps that setting for the
# session (~/.cache/over9k/voice/<session>), so a change is for new agents.
# /superwhisper on|off in an agent changes it for that one, and for agents
# started after it (the last one picked is the default, as Options › Voice). Outside Herdr,
# always. Superwhisper's own /superwhisper off (per project) still applies.
real=/Applications/superwhisper.app/Contents/Resources/claude-hook
[ -x "$real" ] || exit 0
input=$(cat)
if [ -n "${HC_TERMINAL_ID:-}" ]; then
  sid=$(printf '%s' "$input" | sed -n 's/.*"session_id" *: *"\([A-Za-z0-9-]*\)".*/\1/p' | head -n 1)
  keep="$HOME/.cache/over9k/voice/${sid:-$HC_TERMINAL_ID}"
  if [ ! -f "$keep" ]; then
    mkdir -p "${keep%/*}"
    { [ "$(cat "$HOME/.cache/over9k/voice-popup" 2>/dev/null)" = on ] && echo on || echo off; } > "$keep"
  fi
  # /superwhisper on|off (or nothing: switch) in this agent: its own setting
  # from now on, whatever it started with.
  case "$input" in
    *'"prompt":"/superwhisper'*)
      arg=$(printf '%s' "$input" | sed -n 's/.*"prompt" *: *"\/superwhisper\(:superwhisper\)\{0,1\} *\([a-z]*\) *".*/\2/p' | head -n 1)
      case "$arg" in
        on|off) echo "$arg" > "$keep" ;;
        "") if [ "$(cat "$keep")" = on ]; then echo off; else echo on; fi > "$keep.new" && mv "$keep.new" "$keep" ;;
      esac
      # The one picked last is new agents' default too (Options › Voice reads it back).
      cp "$keep" "$HOME/.cache/over9k/voice-popup.new" && mv "$HOME/.cache/over9k/voice-popup.new" "$HOME/.cache/over9k/voice-popup" ;;
  esac
  [ "$(cat "$keep")" = on ] || exit 0
  # Per agent here: Superwhisper's own /superwhisper off marks the whole folder
  # (/tmp/superwhisper-agent/disabled-<md5 of the event's cwd>), which would
  # quiet the other agents in it too. Handed the folder with a trailing slash,
  # its hook misses that mark (left as it is, for agents outside Herdr).
  input=$(printf '%s' "$input" | sed 's/"cwd" *: *"\([^"]*[^/"]\)"/"cwd":"\1\/"/')
fi
# A finished reply, in Herdr: the pop-up waits for your answer on its own, so
# the agent isn't held up and the terminal takes typing as usual. A spoken
# answer (Superwhisper's "block" reason) is sent to the terminal as a message
# of yours; a message typed there first closes the pop-up (Superwhisper's
# UserPromptSubmit does that). Outside Herdr, Superwhisper's own way: Claude
# waits on the pop-up.
hc=$(command -v hc 2>/dev/null || echo "$HOME/.local/bin/hc")
case "$input" in
  *'"Stop"'*)
    if [ -n "${HC_TERMINAL_ID:-}" ] && [ -x "$hc" ]; then
      term=$HC_TERMINAL_ID
      (
        out=$(printf '%s\n' "$input" | "$real" "$@" 2>/dev/null)
        said=$(printf '%s' "$out" | /usr/bin/plutil -extract reason raw -o - - 2>/dev/null)
        [ -n "$said" ] && "$hc" send "$term" "$said"
      ) </dev/null >/dev/null 2>&1 &
      exit 0
    fi ;;
esac
printf '%s\n' "$input" | exec "$real" "$@"
