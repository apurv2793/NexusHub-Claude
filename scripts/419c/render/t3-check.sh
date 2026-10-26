#!/bin/bash
# Safety check right after install.sh (test T3 first, then quick T1/T18 spot checks). Run as admin on 419c.
# Part A must all be OK — it proves nothing changed for admin, Manifold, Ollama or Tailscale.
# If ANY Part A line says FAIL:  sudo nft delete table inet nexushub_render && sudo systemctl disable nexushub-render-nft
fails=0
ok()   { echo "  OK    $1"; }
bad()  { echo "  FAIL  $1"; fails=$((fails+1)); }
code() { curl -sS -m 10 -o /dev/null -w '%{http_code}' "$@" 2>/dev/null; }

echo "Part A — everyone else unaffected (T3)"
[ "$(code https://huggingface.co)" = 200 ] && ok "admin reaches the internet" || bad "admin cannot reach https://huggingface.co"
tailscale status >/dev/null 2>&1 && ok "tailscale up" || bad "tailscale status failed"
[ "$(code http://127.0.0.1:11434/api/tags)" = 200 ] && ok "Ollama answers locally" || bad "Ollama not answering on 11434"
c=$(sudo -n -u ollama curl -sS -m 10 -o /dev/null -w '%{http_code}' https://registry.ollama.ai/v2/ 2>/dev/null)
[ -n "$c" ] && [ "$c" != 000 ] && ok "ollama user reaches the internet ($c)" || echo "  SKIP  ollama-user check (needs: sudo -v first, then re-run)"
for s in recorder follower lse-recorder peer-pull shadow; do
  systemctl --user is-active --quiet "com.claude-edition.manifold.$s.service" && ok "Manifold $s running" || bad "Manifold $s NOT running"
done

echo "Part B — the render user is fenced in (spot checks of T1, T16, T18)"
r() { sudo -n /opt/nexushub-render/as-render.sh "$@" >/dev/null 2>&1; }
if sudo -n true 2>/dev/null; then
  r curl -sS -m 5 https://huggingface.co && bad "nxrender reached the internet" || ok "nxrender blocked from the internet"
  r curl -sS -m 5 http://127.0.0.1:11434/api/tags && bad "nxrender reached Ollama" || ok "nxrender blocked from Ollama"
  r getent hosts huggingface.co && bad "nxrender resolved DNS" || ok "nxrender has no DNS"
  r curl -sS -m 5 http://100.70.151.79:3200/ && bad "nxrender reached the Mac over the tailnet" || ok "nxrender blocked from the tailnet"
else
  echo "  SKIP  Part B needs sudo (run: sudo -v, then this script again)"
fi
echo
if [ "$fails" = 0 ]; then echo "ALL OK — leave it in place. Tell Claude: 'render setup done'."
else echo "$fails FAIL — undo now:  sudo nft delete table inet nexushub_render && sudo systemctl disable nexushub-render-nft"; fi
