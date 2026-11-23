#!/bin/sh
# Stand-in for claude / gemini / kimi in SIT (owner, 23 Nov): answers like the real CLI in one-prompt mode, slowly,
# so the live output, Stop, auto-send and the Ready check can be tried without spending a subscription.
# Pass NEXUSHUB_STANDIN_FAIL=1 to make it fail like a CLI whose login expired.
if [ "$1" = "--version" ]; then echo "stand-in 1.0"; exit 0; fi
if [ "$1" = "models" ]; then printf 'Available Gemini Models:\n\nauto (Auto)\n\nstandin-pro (standin-pro)\n'; exit 0; fi
[ -n "$NEXUSHUB_STANDIN_FAIL" ] && { echo "Failed to authenticate (stand-in)" >&2; exit 1; }
model=""; prompt=""
while [ $# -gt 0 ]; do case "$1" in -m|--model) model="$2"; shift 2;; -p) shift; [ $# -gt 0 ] && [ "${1#-}" = "$1" ] && { prompt="$1"; shift; };; *) prompt="$1"; shift;; esac; done
for w in Thinking about it ...; do printf '%s ' "$w" >&2; sleep 0.6; done; echo >&2
side=$(printf '%s' "$prompt" | grep -o 'Debate · [A-Za-z]* · round [0-9]*' | head -1)
echo "[stand-in $(basename "$0") · ${model:-default}] ${side:-answer}: a short, honest stand-in reply ($(printf '%s' "$prompt" | wc -c | tr -d ' ') prompt characters)."
