#!/bin/bash
# Safety check right after install.sh (test T3 first, then spot checks of T1/T16/T17/T18). Run as admin on 419c.
# Part A must all be OK — it proves nothing changed for admin, Manifold, Ollama or Tailscale, and each line is also the
# positive control for the matching Part B line (a "blocked" result only counts if admin can reach the same thing).
# If ANY Part A line says FAIL, undo at once (agent stops first, then the rule goes):
UNDO='sudo systemctl disable --now nexushub-render-agent nexushub-render-nft; sudo nft delete table inet nexushub_render 2>/dev/null; echo undone'
MAC=100.70.151.79   # the Mac on the tailnet; its SSH port (22) is the tailnet control target
fails=0
ok()   { echo "  OK    $1"; }
bad()  { echo "  FAIL  $1"; fails=$((fails+1)); }
code() { curl -sS -m 10 -o /dev/null -w '%{http_code}' "$@" 2>/dev/null; }
tcp()  { timeout 5 bash -c "</dev/tcp/$1/$2" 2>/dev/null; }

echo "Part A — everyone else unaffected (T3) + controls"
tcp 1.1.1.1 443 && { ok "admin reaches the internet (1.1.1.1:443, no DNS involved)"; net=1; } || bad "admin cannot reach 1.1.1.1:443"
[ "$(code https://huggingface.co)" = 200 ] && ok "admin reaches https://huggingface.co" || bad "admin cannot reach https://huggingface.co"
getent hosts huggingface.co >/dev/null && { ok "admin resolves DNS"; dns=1; } || bad "admin cannot resolve DNS"
tailscale status >/dev/null 2>&1 && ok "tailscale up" || bad "tailscale status failed"
tcp "$MAC" 22 && { ok "admin reaches the Mac over the tailnet"; ts=1; } || echo "  NOTE  Mac not reachable from admin either (asleep?) — the tailnet check below will be inconclusive"
[ "$(code http://127.0.0.1:11434/api/tags)" = 200 ] && { ok "Ollama answers locally"; oll=1; } || bad "Ollama not answering on 11434"
c=$(sudo -n -u ollama curl -sS -m 10 -o /dev/null -w '%{http_code}' https://registry.ollama.ai/v2/ 2>/dev/null)
[ -n "$c" ] && [ "$c" != 000 ] && ok "ollama user reaches the internet ($c)" || echo "  SKIP  ollama-user check (needs: sudo -v first, then re-run)"
for s in recorder follower lse-recorder peer-pull shadow; do
  systemctl --user is-active --quiet "com.claude-edition.manifold.$s.service" && ok "Manifold $s running" || bad "Manifold $s NOT running"
done

echo "Part B — the render user is fenced in"
r() { sudo -n /opt/nexushub-render/as-render.sh "$@" >/dev/null 2>&1; }
blocked() { # $1 = control passed?, $2 = label, rest = command that must FAIL for nxrender
  local ctl=$1 label=$2; shift 2
  if [ -z "$ctl" ]; then echo "  ----  $label: inconclusive (control failed)"; return; fi
  r "$@" && bad "nxrender reached: $label" || ok "nxrender blocked: $label"
}
if sudo -n true 2>/dev/null; then
  r true && ok "sandbox helper works" || bad "sandbox helper /opt/nexushub-render/as-render.sh failed"
  # IP literal: proves the nft fence itself (a hostname would already fail on the sandbox's missing DNS)
  blocked "$net" "internet (1.1.1.1:443)" timeout 5 bash -c "</dev/tcp/1.1.1.1/443"
  blocked "$dns" "DNS (getent hosts huggingface.co)" getent hosts huggingface.co
  blocked "$ts"  "tailnet (Mac $MAC:22)" timeout 5 bash -c "</dev/tcp/$MAC/22"
  blocked "$oll" "Ollama (127.0.0.1:11434)" curl -sS -m 5 http://127.0.0.1:11434/api/tags
else
  echo "  SKIP  Part B needs sudo (run: sudo -v, then this script again)"
fi
echo
if [ "$fails" = 0 ]; then echo "ALL OK — leave it in place. Tell Claude: 'render setup done'."
else echo "$fails FAIL — undo now:"; echo "  $UNDO"; fi
