#!/bin/bash
# Stand-in for an owner-driven tool (Qwen Code / Antigravity) in SIT and tests (step 1b, 24 Nov). It behaves like the
# real tool after the owner presses Enter: started with  -i "<prompt>"  it answers that prompt; then each line typed
# (the one-line pointer "Read <file> … Save … to <answer>") is answered the same way. Answers go to the file the prompt
# names, so NexusHub's pick-up can be tested without the Token Plan or Antigravity. Never used against live data.
name=${PASTE_STANDIN_NAME:-standin}
answer() { # $1 = prompt text
  local f; f=$(printf '%s' "$1" | grep -oE 'to (the file )?[A-Za-z0-9._-]+\.answer\.md' | tail -1 | awk '{print $NF}')
  [ -z "$f" ] && { echo "[$name] no answer file named in the prompt"; return; }
  sleep 1
  # PASTE_STANDIN_FULL=1 (the memory bench): answer with everything it was given, so the bench can see what it recalled.
  if [ -n "${PASTE_STANDIN_FULL:-}" ]; then printf '[stand-in %s]\n%s\n' "$name" "$1" > "$f"
  else printf '[stand-in %s] %s\n' "$name" "$(printf '%s' "$1" | head -1 | cut -c1-80)" > "$f"; fi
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
