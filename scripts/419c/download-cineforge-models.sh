#!/bin/bash
# CineForge models for the comparison / content_image (owner "yes 1 2 3 4", 25 Oct 2026). Into the SEPARATE
# ComfyUI v0.42.5 in ~/ai-video-k6 (same one as Kandinsky). ~59 GB. Starts NOTHING; only downloads (+ one node pack).
#   1 FLUX.2-klein-4B (Apache-2.0)  — Comfy-Org repack: model 7.75 GB + Qwen3-4B text encoder 8.04 GB + VAE 0.34 GB
#   2 Wan 2.2 TI2V-5B (Apache-2.0)  — Comfy-Org repack: model fp16 + umt5-xxl fp8 text encoder + Wan2.2 VAE
#   3 Kandinsky-6.0-VSR 2-step (MIT, its KVAE is Kandinsky's own, not Tencent's) — ~17.5 GB, + the kandinsky-6-sr node
#     pack pinned to b15e2aa (MIT; reviewed 25 Oct: downloads only on an explicit {"confirm": true} POST, torch.load
#     weights_only). FLUX.2, Wan 2.2 and SeedVR2 are ComfyUI core nodes (no pack).
#   4 SeedVR2-3B (Apache-2.0)       — Comfy-Org repack: fp16 6.78 GB + VAE 0.50 GB (7B skipped)
# Afterwards: add every new file to the L2 inventory baseline; T13 + T14 before first use (CONTENT-SECURITY-TEST-PLAN).
# Safe to re-run: hf_hub_download skips finished files.
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"
cd ~/ai-video-k6/ComfyUI
M=models
mkdir -p $M/diffusion_models $M/text_encoders $M/vae /tmp/cfdl
dl() { .venv/bin/python -c "import sys;from huggingface_hub import hf_hub_download as d;print(d(repo_id=sys.argv[1],filename=sys.argv[2],local_dir=sys.argv[3]))" "$@"; }
put() { mv -f "/tmp/cfdl/$1" "$M/$2/"; }

echo "== 1 FLUX.2-klein-4B $(date -Is)"
for f in diffusion_models/flux-2-klein-4b.safetensors text_encoders/qwen_3_4b.safetensors vae/flux2-vae.safetensors; do
  dl Comfy-Org/Flux-2-Klein-4B split_files/$f /tmp/cfdl; put split_files/$f "${f%%/*}"; done

echo "== 2 Wan 2.2 TI2V-5B $(date -Is)"
for f in diffusion_models/wan2.2_ti2v_5B_fp16.safetensors text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors vae/wan2.2_vae.safetensors; do
  dl Comfy-Org/Wan_2.2_ComfyUI_Repackaged split_files/$f /tmp/cfdl; put split_files/$f "${f%%/*}"; done

echo "== 3 Kandinsky VSR $(date -Is)"
V=$M/diffusion_models/Kandinsky-6.0-VSR-distilled2steps-5s-Diffusers
for f in transformer/diffusion_pytorch_model.safetensors transformer/config.json vae/diffusion_pytorch_model.safetensors vae/config.json \
         latent_upscaler/diffusion_pytorch_model.safetensors latent_upscaler/config.json model_index.json scheduler/scheduler_config.json; do
  dl kandinskylab/Kandinsky-6.0-VSR-distilled2steps-5s-Diffusers $f $V; done
if [ ! -d custom_nodes/kandinsky6_sr ]; then
  rm -rf /tmp/k6sr && git clone -q https://github.com/kandinskylab/kandinsky-6-sr.git /tmp/k6sr
  git -C /tmp/k6sr checkout -q b15e2aac526519c51f59dfec2b848355bb8902de
  cp -r /tmp/k6sr/comfyui/. custom_nodes/kandinsky6_sr/
  uv pip install -q --python .venv/bin/python -r custom_nodes/kandinsky6_sr/requirements.txt
fi

echo "== 4 SeedVR2-3B $(date -Is)"
for f in diffusion_models/seedvr2_3b_fp16.safetensors vae/seedvr2_ema_vae_fp16.safetensors; do
  dl Comfy-Org/SeedVR2 $f /tmp/cfdl; put $f "${f%%/*}"; done

echo "== done $(date -Is)"
du -sh $M
