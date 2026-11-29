#!/bin/sh
# Over9k in front of Superwhisper's Claude Code hook (its plugin runs
# ${CLAUDE_HOOK:-<Superwhisper's claude-hook>}; Options › Voice puts this file in
# CLAUDE_HOOK, in ~/.claude/settings.json's env). In Herdr, Superwhisper hears
# from an agent only while Options › Voice is ticked (~/.cache/over9k/voice-popup
# "on"; off by default); outside Herdr, always.
real=/Applications/superwhisper.app/Contents/Resources/claude-hook
[ -x "$real" ] || exit 0
[ -z "${HC_TERMINAL_ID:-}" ] || [ "$(cat "$HOME/.cache/over9k/voice-popup" 2>/dev/null)" = on ] || exit 0
input=$(cat)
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
