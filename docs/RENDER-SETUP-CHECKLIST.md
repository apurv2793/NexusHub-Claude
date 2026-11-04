# Render sandbox — your one-time setup on 419c (≈ 15 minutes)

What it does, in one line: video rendering on 419c gets its own locked-down user (**`nxrender`**) that can read the
models but change nothing, cannot reach the internet, DNS, your home network, the tailnet or Ollama, and only answers
NexusHub. Nothing changes for you (`admin`), Manifold, Ollama, Tailscale or the GitHub runner.

**When:** any quiet time — **not 18:10–18:45** (09:10–09:45 New York) and **not 05:05–07:30** UAE (Manifold's US open and nightly run).
Not while Manifold says it is running a drill. Evening after 18:00 is ideal.

**Undo at any moment (stops the render agent first, then removes the network rule):**
```bash
sudo systemctl disable --now nexushub-render-agent nexushub-render-nft; sudo nft delete table inet nexushub_render 2>/dev/null; echo undone
```

## Steps

1. **Read first** (5 min): `scripts/419c/render/install.sh` (what runs as root), `render.nft` (the network rule),
   `t3-check.sh` (the safety check). Ask Claude about any line.
2. **Copy the scripts to 419c** (from the Mac, in Terminal):
   ```bash
   scp -r "/Users/apurv2793/Claude only/NexusHub/scripts/419c/render" 419c:~/nexushub-render-setup
   ```
3. **Log in to 419c and run the install** (asks for your 419c password; ≈ 5–10 min, most of it fingerprinting the
   model files):
   ```bash
   ssh -t 419c 'sudo bash ~/nexushub-render-setup/install.sh'
   ```
   It ends with `network rule: ACTIVE` and `active`.
4. **Run the safety check straight away** (≈ 1 min):
   ```bash
   ssh -t 419c 'sudo -v && bash ~/nexushub-render-setup/t3-check.sh'
   ```
   - Part A (you, Ollama, Tailscale, Manifold's 5 services) must be all **OK**.
   - Part B (the render user) must be all **OK** = blocked.
   - **Any FAIL in Part A → run the undo command above immediately**, then tell Claude.
5. **Move the agent's key to the Mac** (it goes into a file; nobody sees it, never paste it in chat):
   ```bash
   scp 419c:.nexushub-render-token "/Users/apurv2793/Claude only/NexusHub/data/render-agent.token" && chmod 600 "/Users/apurv2793/Claude only/NexusHub/data/render-agent.token" && ssh 419c 'rm .nexushub-render-token'
   ```
6. **Tell Claude "render setup done".** Claude then runs the remaining tests (T1–T21) — no more sudo needed — and
   tells Manifold the rule is in.

## Later, only when new models or add-ons are added

The render user refuses to open a window if any model or code file changed since your approval. After reviewing a
change (Claude will tell you what changed), approve the new state:
```bash
ssh -t 419c 'sudo NXR_ETC=/etc/nexushub python3 /opt/nexushub-render/agent.py --write-baseline /etc/nexushub'
```
