#!/bin/bash
# NexusHub render sandbox — ONE-TIME owner step on 419c, run with sudo. Read docs/RENDER-SETUP-CHECKLIST.md first.
# Creates the locked-down user `nxrender` (419c already has a GPU group called "render", hence the name), gives it
# READ-ONLY access to the two ComfyUI installs, approves today's files as the L2 baseline, installs the nftables rule
# (L3) with a boot service, and starts the render agent (L5) on the tailnet address only. ~5–10 min (most of it is
# fingerprinting ~250 GB of model files). Changes nothing for admin, Manifold, Ollama or the CI runner.
# Safe to re-run. Undo everything at once (agent stops first, then the rule goes):
#   sudo systemctl disable --now nexushub-render-agent nexushub-render-nft; sudo nft delete table inet nexushub_render 2>/dev/null; echo undone
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Run with sudo: sudo bash $0"; exit 1; }
HERE=$(cd "$(dirname "$0")" && pwd)
U=nxrender
STATE=/var/lib/nexushub-render
TS_IP=$(tailscale ip -4 | head -1)
[ -n "$TS_IP" ] || { echo "Tailscale is not up — stop."; exit 1; }

echo "== 1/6 user $U"
id "$U" >/dev/null 2>&1 || useradd --system --user-group --home-dir "$STATE" --create-home --shell /usr/sbin/nologin "$U"
chmod 750 "$STATE"
gpasswd -d "$U" systemd-journal >/dev/null 2>&1 || true  # never in the journal group: it reads only its own drop lines (below)

echo "== 2/6 read-only access to the ComfyUI installs (code + models); no write anywhere in admin's home"
setfacl -m "u:$U:--x" /home/admin
for r in /home/admin/ai-video-k6 /home/admin/ai-video; do
  setfacl -m "u:$U:--x" "$r"
  setfacl -R -m "u:$U:rX" "$r/ComfyUI"
  find "$r/ComfyUI" -type d -exec setfacl -d -m "u:$U:rX" {} +
done

echo "== 3/6 agent code (root-owned, nxrender cannot change it) + token"
install -d -m 755 /opt/nexushub-render /etc/nexushub
install -m 644 "$HERE/agent.py" /opt/nexushub-render/agent.py
install -m 644 "$HERE/render.nft" /etc/nexushub/render.nft
if [ ! -s /etc/nexushub/render-agent.token ]; then (umask 077; openssl rand -hex 32 > /etc/nexushub/render-agent.token); fi
chown "root:$U" /etc/nexushub/render-agent.token; chmod 640 /etc/nexushub/render-agent.token
install -o admin -g admin -m 600 /etc/nexushub/render-agent.token /home/admin/.nexushub-render-token  # for the Mac; removed after copy

echo "== 4/6 L2 baseline: approving the files as they are now (takes a few minutes)"
NXR_ETC=/etc/nexushub python3 /opt/nexushub-render/agent.py --write-baseline /etc/nexushub

echo "== 5/6 L3 network rule + boot service"
nft -c -f /etc/nexushub/render.nft || { echo "network rule failed its syntax check — nothing loaded; stop."; exit 1; }
cat > /etc/systemd/system/nexushub-render-nft.service <<EOF
[Unit]
Description=NexusHub render sandbox network rule (nxrender egress block)
Before=network-pre.target
Wants=network-pre.target
[Service]
Type=oneshot
RemainAfterExit=yes
ExecStartPre=-/usr/sbin/nft delete table inet nexushub_render
ExecStart=/usr/sbin/nft -f /etc/nexushub/render.nft
ExecStop=-/usr/sbin/nft delete table inet nexushub_render
[Install]
WantedBy=multi-user.target
EOF

echo "== 5b/6 drop-line logger: root copies ONLY the fence's kernel lines to a file nxrender may read"
install -d -m 755 /var/log/nexushub-render
[ -f /var/log/nexushub-render/drops.log ] || install -o root -g "$U" -m 640 /dev/null /var/log/nexushub-render/drops.log
cat > /etc/systemd/system/nexushub-render-drops.service <<EOF
[Unit]
Description=NexusHub render fence drop-line logger
[Service]
ExecStart=/bin/sh -c 'exec journalctl -k -f -n 0 -o short-iso --grep nexushub-render-drop >> /var/log/nexushub-render/drops.log'
Restart=always
RestartSec=5
[Install]
WantedBy=multi-user.target
EOF
cat > /etc/logrotate.d/nexushub-render <<EOF
/var/log/nexushub-render/drops.log {
  weekly
  maxsize 50M
  rotate 4
  copytruncate
  missingok
  notifempty
}
EOF

echo "== 6/6 render agent service (tailnet address $TS_IP:8190 only)"
# The nftables rule only sees network packets. Local helper services that would fetch or send for ANY user over a
# Unix socket (name lookups via systemd-resolved/avahi, D-Bus, tailscaled's local API, CUPS, snapd, ...) all live
# under /run, so the sandbox sees an empty read-only /run. ponytail: abstract-namespace sockets (e.g. the desktop's
# X11) stay reachable; local-only, not an internet path — PrivateNetwork + a proxy if that ever matters.
# ponytail: /var/tmp is writable for the shared GPU marker, so code running as nxrender (incl. third-party ComfyUI
# nodes) could pre-create a Manifold marker name and stall Manifold (a stall, not an escape). Upgrade path, once
# Manifold agrees: marker in /var/tmp/nexushub/ (nxrender-owned) and ReadWritePaths only that directory.
SANDBOX=(NoNewPrivileges=yes ProtectSystem=strict ProtectHome=read-only "ReadWritePaths=$STATE /var/tmp"
         TemporaryFileSystem=/run:ro BindReadOnlyPaths=-/run/log ProtectKernelTunables=yes ProtectControlGroups=yes)
cat > /etc/systemd/system/nexushub-render-agent.service <<EOF
[Unit]
Description=NexusHub render agent (content windows)
After=network-online.target tailscaled.service nexushub-render-nft.service nexushub-render-drops.service
Wants=network-online.target nexushub-render-drops.service
Requires=nexushub-render-nft.service
[Service]
User=$U
Group=$U
Environment=NXR_LISTEN=$TS_IP
ExecStart=/usr/bin/python3 /opt/nexushub-render/agent.py
Restart=on-failure
RestartSec=10
$(printf '%s\n' "${SANDBOX[@]}")
[Install]
WantedBy=multi-user.target
EOF
# Same sandbox for tests (T1, T16–T18 run commands exactly as the agent's children would)
{ echo '#!/bin/bash'; echo '# Run a command as nxrender inside the agent sandbox (tests only).'
  printf 'exec systemd-run --quiet --pipe --wait --collect -p User=%s -p Group=%s' "$U" "$U"
  printf " -p '%s'" "${SANDBOX[@]}"; echo ' -- "$@"'; } > /opt/nexushub-render/as-render.sh
chmod 755 /opt/nexushub-render/as-render.sh
systemctl daemon-reload
systemctl enable --now nexushub-render-nft.service
systemctl enable --now nexushub-render-drops.service
systemctl enable --now nexushub-render-agent.service
sleep 2
nft list table inet nexushub_render >/dev/null && echo "network rule: ACTIVE"
systemctl is-active nexushub-render-agent.service
echo
echo "Done. NOW run the safety check right away (as admin, no sudo needed for most of it):"
echo "  bash $HERE/t3-check.sh"
