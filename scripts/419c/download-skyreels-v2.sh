#!/bin/bash
# SkyReels V2 I2V 14B 720P (fp8) for CineForge's video-model benchmark against LTX. Owner runs this ON 419c, only after
# their typed yes in the NexusHub chat. Into the SEPARATE ComfyUI v0.42.5 in ~/ai-video-k6 (same one as Kandinsky).
# 18.65 GB (3 files) + umt5 only if the one already there does not match. Starts NOTHING; only downloads and checks.
#   Model:  Kijai/WanVideo_comfy @8260d42 Skyreels/Wan2_1-SkyReels-V2-I2V-14B-720P_fp8_e4m3fn.safetensors
#           (Skywork Community License: commercial use allowed, royalty-free, no output claims; no military/unlawful use)
#   Support: Comfy-Org/Wan-2.1 @d625832 (was Comfy-Org/Wan_2.1_ComfyUI_repackaged; HF now 307-redirects to the new name)
#            clip_vision_h, wan_2.1_vae (the wan2.2_vae already there is TI2V-5B only), umt5 fp8 scaled (reused if same sha)
# Pinned to exact commits; every file's sha256 is checked against the HF LFS id before it is moved into models/.
# Runs on core ComfyUI nodes (UNETLoader + WanImageToVideo): no node pack, no pip install.
# Afterwards (owner, as root): add the new files to the L2 baseline  python3 agent.py --write-baseline /etc/nexushub
# then T13 + T14 (CONTENT-SECURITY-TEST-PLAN) before the first window. Until then every render window is refused.
# Safe to re-run: verified files are skipped.
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"
cd ~/ai-video-k6/ComfyUI
# Staging lives on the models volume (not /tmp, which may be RAM): the final mv is a rename, and the RAM that the
# 24 GB floor and the residents need is never used for the download. A failed run leaves the partial file in place
# on purpose: re-running resumes it. Clear it by hand only if you abandon the download.
M=models T=models/.skydl
mkdir -p $M/diffusion_models $M/clip_vision $M/vae $M/text_encoders $T

# repo  revision  path-in-repo  destination-dir  sha256  bytes
FILES=(
  "Kijai/WanVideo_comfy 8260d429d19fd7a72304cad059160b95d843913f Skyreels/Wan2_1-SkyReels-V2-I2V-14B-720P_fp8_e4m3fn.safetensors diffusion_models d09e69ebd9bf1f2e57ccb3835dd307838f9c05a6e1abd7e11bfbc10d55f1bb6c 17135435809"
  "Comfy-Org/Wan-2.1 d6258323e18f14c60d37899da97ca555f3118259 split_files/clip_vision/clip_vision_h.safetensors clip_vision 64a7ef761bfccbadbaa3da77366aac4185a6c58fa5de5f589b42a65bcc21f161 1264219396"
  "Comfy-Org/Wan-2.1 d6258323e18f14c60d37899da97ca555f3118259 split_files/vae/wan_2.1_vae.safetensors vae 2fc39d31359a4b0a64f55876d8ff7fa8d780956ae2cb13463b0223e15148976b 253815318"
  "Comfy-Org/Wan-2.1 d6258323e18f14c60d37899da97ca555f3118259 split_files/text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors text_encoders c3355d30191f1f066b26d93fba017ae9809dce6c627dda5f6a66eaa651204f68 6735906897"
)

have() { [ -f "$1" ] && [ "$(sha256sum "$1" | cut -d' ' -f1)" = "$2" ]; }
# Pass 1: what is missing, and is there room for it (+ 2 GB margin)? Stops before any download if not.
need=0
for row in "${FILES[@]}"; do
  read -r repo rev path dir sha bytes <<<"$row"
  dest="$M/$dir/$(basename "$path")"
  have "$dest" "$sha" && continue
  [ -f "$dest" ] && { echo "!! $dest exists with a different sha256: stopping (move it aside yourself if it should be replaced)"; exit 1; }
  need=$((need + bytes))
done
free=$(( $(df -P -B1 "$M" | awk 'NR==2{print $4}') ))
echo "== to download: $((need / 1000000000)) GB; free on $M: $((free / 1000000000)) GB"
[ "$free" -ge $((need + 2000000000)) ] || { echo "!! not enough free space (need download + 2 GB margin): stopping before any download"; exit 1; }

# Pass 2: download, check size + sha256, then move (a rename: same volume).
for row in "${FILES[@]}"; do
  read -r repo rev path dir sha bytes <<<"$row"
  name=$(basename "$path") dest="$M/$dir/$name"
  if have "$dest" "$sha"; then echo "== have $name (sha ok)"; continue; fi
  echo "== $name ($bytes bytes) $(date -Is)"
  got=$(.venv/bin/python -c "import sys;from huggingface_hub import hf_hub_download as d;print(d(repo_id=sys.argv[1],filename=sys.argv[2],revision=sys.argv[3],local_dir=sys.argv[4]))" "$repo" "$path" "$rev" "$T")
  [ "$(stat -c %s "$got")" = "$bytes" ] || { echo "!! $name size mismatch"; exit 1; }
  [ "$(sha256sum "$got" | cut -d' ' -f1)" = "$sha" ] || { echo "!! $name sha256 mismatch: not moved"; exit 1; }
  mv -f "$got" "$dest"
done

rm -rf "$T"   # only HF's small download metadata is left in it by now
echo "== done $(date -Is) — next: write-baseline as root, then T13 + T14"
df -h "$M" | tail -1
