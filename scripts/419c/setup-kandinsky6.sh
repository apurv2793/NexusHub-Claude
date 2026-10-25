#!/bin/bash
# Kandinsky 6.0 on 419c (owner option A, 25 Oct 2026): a SEPARATE ComfyUI (v0.42.5, Kandinsky needs ≥ 0.38) in
# ~/ai-video-k6, so the working MiniMax H3 install (~/ai-video, ComfyUI 0.33) is never touched.
# Models (~45 GB). LICENCES ARE MIXED — correction 25 Oct (found by the CineForge session; not legal advice):
#   Kandinsky Pro-distill NVFP4 + Lite: MIT · Qwen2.5-VL-7B: Apache-2.0 · BigVGAN: MIT · CLIP-L repack: unverified
#   HunyuanVideo VAE: Tencent Hunyuan Community Licence (territory excludes EU/UK/South Korea; may extend to output)
#   MMAudio v1-44 audio VAE: CC BY-NC 4.0 (non-commercial only)
# So Kandinsky output is "caveats", not "cleared", until the owner decides (silent renders avoid MMAudio only).
#   - Kandinsky 6.0 Pro-distill, NVFP4 (community quantization of the official MIT weights, coolthor, ~20 GB): finals
#   - Kandinsky 6.0 Lite-distill (official, transformer ~6.4 GB): fast drafts
#   - Qwen2.5-VL 7B text encoder, CLIP-L, HunyuanVideo VAE, MMAudio v1-44 audio VAE, BigVGAN vocoder (official sources)
# Skipped on purpose: the Qwen3.5-9B prompt beautifier (19 GB) and the SR upscaler (add later if wanted).
# Run from the Mac:  scp this file to 419c and start it in the background (see the owner message), log in setup.log.
# Safe to re-run: finished steps are skipped or repeated harmlessly. Starts NOTHING; it only installs and downloads.
set -euo pipefail
export PATH="$HOME/.local/bin:$PATH"
mkdir -p ~/ai-video-k6 && cd ~/ai-video-k6
[ -d ComfyUI ] || git clone -q --depth 1 --branch v0.42.5 https://github.com/comfyanonymous/ComfyUI.git
cd ComfyUI
[ -d .venv ] || uv venv -q .venv --python 3.12
# Same PyTorch build as the working H3 install (2.13.0, CUDA 13.0 for the GB10)
uv pip install -q --python .venv/bin/python torch==2.13.0 torchvision torchaudio --index-url https://download.pytorch.org/whl/cu130
uv pip install -q --python .venv/bin/python -r requirements.txt huggingface_hub
rm -rf /tmp/k6src && git clone -q --depth 1 https://github.com/kandinskylab/kandinsky-6.git /tmp/k6src
mkdir -p custom_nodes/kandinsky6 && cp -r /tmp/k6src/comfyui/. custom_nodes/kandinsky6/
uv pip install -q --python .venv/bin/python -r custom_nodes/kandinsky6/requirements.txt
echo "== code ready $(date -Is)"

M=models
mkdir -p $M/diffusion_models $M/text_encoders $M/vae $M/audio_vae/bigvgan_vocoder /tmp/k6dl
dl() { .venv/bin/python -c "import sys;from huggingface_hub import hf_hub_download as d;print(d(repo_id=sys.argv[1],filename=sys.argv[2],local_dir=sys.argv[3]))" "$@"; }
dl coolthor/Kandinsky-6.0-Pro-distill-5s-NVFP4 Kandinsky-6.0-Pro-distill-5s-nvfp4.safetensors $M/diffusion_models
dl kandinskylab/Kandinsky-6.0-Lite-distill-5s-Diffusers transformer/diffusion_pytorch_model.safetensors $M/diffusion_models/Kandinsky-6.0-Lite-distill-5s-Diffusers
dl kandinskylab/Kandinsky-6.0-Lite-distill-5s-Diffusers transformer/config.json $M/diffusion_models/Kandinsky-6.0-Lite-distill-5s-Diffusers
dl Comfy-Org/Qwen-Image_ComfyUI split_files/text_encoders/qwen_2.5_vl_7b.safetensors /tmp/k6dl
dl Comfy-Org/HunyuanVideo_repackaged split_files/text_encoders/clip_l.safetensors /tmp/k6dl
dl Comfy-Org/HunyuanVideo_repackaged split_files/vae/hunyuan_video_vae_bf16.safetensors /tmp/k6dl
dl hkchengrex/MMAudio ext_weights/v1-44.pth /tmp/k6dl
dl nvidia/bigvgan_v2_44khz_128band_512x bigvgan_generator.pt $M/audio_vae/bigvgan_vocoder
dl nvidia/bigvgan_v2_44khz_128band_512x config.json $M/audio_vae/bigvgan_vocoder
mv -f /tmp/k6dl/split_files/text_encoders/qwen_2.5_vl_7b.safetensors /tmp/k6dl/split_files/text_encoders/clip_l.safetensors $M/text_encoders/
mv -f /tmp/k6dl/split_files/vae/hunyuan_video_vae_bf16.safetensors $M/vae/
mv -f /tmp/k6dl/ext_weights/v1-44.pth $M/audio_vae/
echo "== models ready $(date -Is)"
du -sh $M
