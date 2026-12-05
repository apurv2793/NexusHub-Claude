#!/bin/bash
# Stand-in for an owner-driven tool (Qwen Code / Antigravity) in SIT and tests (step 1b, 24 Nov). It behaves like the
# real tool after the owner presses Enter: started with  -i "<prompt>"  it answers that prompt; then each line typed
# (the one-line pointer "Read <file> … Save … to <answer>") is answered the same way. Answers go to the file the prompt
# names, so NexusHub's pick-up can be tested without the Token Plan or Antigravity. Never used against live data.
name=${PASTE_STANDIN_NAME:-standin}
# Chat redesign sample runs (5 Dec): for Standoff → Treaty steps the stand-in answers in the step's own form, so a
# whole Standoff can run on SIT without the real tools. $1 = everything it was given; $2 = its id (from the file name).
scripted() {
  local me="$2" task; task=$(printf '%s' "$1" | grep -oE '# Your task: [^#]*$' | head -1; printf '%s' "$1" | grep -oE '^# Your task: .*' | tail -1)
  local nm; nm() { case "$1" in qwen) echo Qwen;; agy) echo Antigravity;; claude-code) echo Claude;; kimi) echo Kimi;; *) echo "$1";; esac; }
  case "$task" in
    *"Your task: Positions"*) printf 'Stance of %s: deploy in a fixed weekly window.\nPoint %s-1: fewer surprise outages.\nPoint %s-2: releases are easy to plan around.\nPoint %s-3: hotfixes still go out at once.\n' "$(nm $me)" "$me" "$me" "$me";;
    *"Your task: Standoff"*) for o in qwen agy claude-code kimi; do [ "$o" = "$me" ] && continue; printf '%s' "$1" | grep -q "## $(nm $o)" && for k in 1 2 3; do printf 'I accept: %s – %s-%s\n' "$(nm $o)" "$o" "$k"; done; done; printf 'READY – we agree on a weekly window with hotfixes any time\n';;
    *"Your task: Drafts"*) printf 'Treaty by %s: NexusHub deploys in a fixed weekly window; hotfixes go out at once; every deploy has a rollback check.\n' "$(nm $me)";;
    *"Your task: Vote"*) v=$(printf '%s' "$1" | grep -oE '^## Draft [A-Z] \(by [^)]*\)' | grep -v "by $(nm $me))" | head -1 | grep -oE 'Draft [A-Z]' | awk '{print $2}'); printf 'It is the clearest.\nVOTE: %s\n' "${v:-A}";;
    *"Your task: Amendments"*) printf 'AMENDMENT: name the window (Tuesday 10:00) — from %s\nWhy: so everyone can plan.\n' "$(nm $me)";;
    *"Your task: Drafter replies"*) n=0; for o in qwen agy claude-code kimi; do [ "$o" = "$me" ] && continue; printf '%s' "$1" | grep -q "## $(nm $o)" || continue; n=$((n+1)); if [ $n = 1 ]; then printf 'ACCEPT %s: a named window helps planning\n' "$(nm $o)"; else printf 'REJECT %s: one window is enough\n' "$(nm $o)"; fi; done; printf '\nFINAL TREATY: weekly deploy window, Tuesday 10:00; hotfixes at once; rollback check on every deploy.\n';;
    *"Your task: Sign"*) if [ "$me" = claude-code ]; then printf 'Good.\nSIGN: yes with objection — say who may call a hotfix\n'; else printf 'Good.\nSIGN: yes\n'; fi;;
    *"Your task: Fix pass"*) printf 'FIXED TREATY: weekly deploy window, Tuesday 10:00; hotfixes at once, called by the owner; rollback check on every deploy.\n';;
    *) return 1;;
  esac
}
answer() { # $1 = prompt text
  local f; f=$(printf '%s' "$1" | grep -oE 'to (the file )?[A-Za-z0-9._-]+\.answer\.md' | tail -1 | awk '{print $NF}')
  [ -z "$f" ] && { echo "[$name] no answer file named in the prompt"; return; }
  sleep 1
  # PASTE_STANDIN_FULL=1 (the memory bench): answer with everything it was given, so the bench can see what it recalled.
  if scripted "$1" "${f%.answer.md}" > "$f.tmp" 2>/dev/null; then mv "$f.tmp" "$f"
  elif [ -n "${PASTE_STANDIN_FULL:-}" ]; then rm -f "$f.tmp"; printf '[stand-in %s]\n%s\n' "$name" "$1" > "$f"
  else rm -f "$f.tmp"; printf '[stand-in %s] %s\n' "$name" "$(printf '%s' "$1" | head -1 | cut -c1-80)" > "$f"; fi
  echo "[$name] saved $f"
}
# Chat redesign phase 1 (dock): the line may point at the desk's in.md ("Read in.md in this folder … to <id>.answer.md");
# the answer then quotes in.md's first line and goes to the file the line names. Claude takes its prompt without -i.
turn() { # $1 = a prompt, or a line pointing at a file
  local p; p=$(printf '%s' "$1" | grep -oE 'Read [A-Za-z0-9._-]+\.md' | head -1 | awk '{print $2}')
  if [ -n "$p" ] && [ -f "$p" ]; then answer "$(cat "$p")"$'\n'"$1"; else answer "$1"; fi
}
first=""
while [ $# -gt 0 ]; do case "$1" in -i) first="$2"; shift 2;; *.answer.md*) first="$1"; shift;; *) shift;; esac; done
echo "[$name] ready"
[ -n "$first" ] && turn "$first"
while IFS= read -r line; do
  case "$line" in /exit|/quit) echo "[$name] bye"; exit 0;; esac
  if printf '%s' "$line" | grep -qE 'Read [A-Za-z0-9._-]+\.md'; then turn "$line"; else echo "[$name] (typed) $line"; fi
done
