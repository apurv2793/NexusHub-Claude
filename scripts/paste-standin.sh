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
  printf '[stand-in %s] %s\n' "$name" "$(printf '%s' "$1" | head -1 | cut -c1-80)" > "$f"
  echo "[$name] saved $f"
}
first=""
while [ $# -gt 0 ]; do case "$1" in -i) first="$2"; shift 2;; *) shift;; esac; done
echo "[$name] ready"
[ -n "$first" ] && answer "$first"
while IFS= read -r line; do
  p=$(printf '%s' "$line" | grep -oE 'Read [A-Za-z0-9._-]+\.prompt\.md' | awk '{print $2}')
  if [ -n "$p" ] && [ -f "$p" ]; then answer "$(cat "$p")"; else echo "[$name] (typed) $line"; fi
done
