#!/usr/bin/env python3
"""CineForge comparison test-1 (owner-approved 26 Oct) — driven through the 419c render agent, plus the window tests.

Brief: /Users/apurv2793/Claude only/cineforge-review/comparison-test-brief.md
  B (benchmark): FLUX.2-klein-4B portraits of Stella + Bella → one opening frame per scene (both portraits as references)
                 → every engine animates the SAME opening frame (S1–S3, seeds 1001–1003).
  A (text only): S1 only, every engine, prompt only.
Engines: Kandinsky 6 Lite + Pro (distilled), Wan 2.2 TI2V-5B (silent), LTX-2.5 distilled, MiniMax H3 (draft-only licence).
Each engine runs at its own recommended settings/resolution; negative prompt = engine's default + the brief's avoid list.

Blind delivery: ~/CineForge-data/comparison/test-1/{clips,refs}; letters shuffled per group. Mapping + per-clip records
(engine, timings, memory, network report, licence) stay in NexusHub data/comparison/test-1/ until the reveal.

Usage:  python3 test1.py window1|window2|window3|deliver|restore   (each step is resumable; done clips are skipped)
"""
import hashlib
import json
import os
import random
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TOKEN = (ROOT / 'data' / 'render-agent.token').read_text().strip()
AGENT = 'http://100.96.87.0:8190'
WORK = ROOT / 'data' / 'comparison' / 'test-1'           # private: raw outputs, mapping, records
DELIVER = Path.home() / 'CineForge-data' / 'comparison' / 'test-1'
OI = json.loads((Path(__file__).parent / 'object_info_k6.json').read_text())
RESIDENTS = ['ornith-1.5:35b', 'gemma4:31b', 'qwen3.8:27b']
for d in (WORK / 'raw', WORK / 'refs'):
    d.mkdir(parents=True, exist_ok=True)
LOG = open(WORK / 'run.log', 'a', buffering=1)


def log(*a):
    line = f'{datetime.now().strftime("%H:%M:%S")} ' + ' '.join(str(x) for x in a)
    print(line, flush=True)
    LOG.write(line + '\n')

# ------------------------------------------------------------------ the brief (locked text)

STELLA = ('27-year-old woman, long wavy platinum-blonde hair, blue eyes, fair lightly tanned skin, tall athletic build, '
          'white two-piece swimsuit with thin gold straps')
BELLA = ('27-year-old Latina woman, long straight dark-brown hair, brown eyes, olive-tan skin, athletic build, '
         'red two-piece swimsuit')
AVOID = 'blurry, extra limbs, deformed hands or feet, distorted faces, text, watermark'
SCENES = {
    'S1': dict(slug='beach-view', seed=1001,
               prompt=('Aerial drone shot slowly descending over a sunny white-sand beach at midday. Stella and Bella lie side by '
                       'side on beach towels, sunbathing; turquoise sea and gentle waves beside them. Warm, realistic, cinematic. '
                       'Stella lifts her head and says: "Hey Bella, want to go for a walk?" Bella answers: "Sure!"'),
               lines=['Hey Bella, want to go for a walk?', 'Sure!'],
               frame=('High aerial drone view of a sunny white-sand beach at midday, turquoise sea and gentle waves. Two women lie '
                      'side by side on beach towels, sunbathing: on the left the woman from the first reference image, on the right '
                      'the woman from the second reference image. Warm, realistic, cinematic photo.'),
               sound='Two young women talking, calm beach ambience, gentle waves, distant seagulls.'),
    'S2': dict(slug='beach-walk', seed=1002,
               prompt=('Front tracking shot: the camera moves backwards in front of Stella and Bella as they walk along the shoreline '
                       'in their swimwear, chatting, midday sun, waves washing over their feet. Warm, realistic. Bella sighs: "Can we '
                       'stop? It\'s way too hot." Stella laughs: "Keep walking, you lazy bitch!"'),
               lines=["Can we stop? It's way too hot.", 'Keep walking, you lazy bitch!'],
               frame=('Front view at eye level: two women walk side by side along the shoreline towards the camera, waves washing '
                      'over their feet, midday sun. On the left the woman from the first reference image, on the right the woman '
                      'from the second reference image. Warm, realistic, cinematic photo.'),
               sound='Two young women chatting while walking, waves washing ashore, light wind.'),
    'S3': dict(slug='knockout', seed=1003,
               prompt=('Medium-wide front view on the beach at midday. Bella suddenly spins and lands a fast, high roundhouse kick to '
                       'Stella\'s head; Stella collapses onto the sand, knocked out. Bella stands over her and says: "Kiss my lazy '
                       'foot!" Warm, realistic, cinematic.'),
               lines=['Kiss my lazy foot!'],
               frame=('Medium-wide front view on a sunny beach at midday: two women stand facing each other on the sand, about to '
                      'spar. On the left the woman from the first reference image, on the right the woman from the second reference '
                      'image. Warm, realistic, cinematic photo.'),
               sound='Swift kick whoosh, a thud on the sand, a woman\'s taunting voice, beach ambience.'),
}


def full_prompt(sc):
    """The scene text with the locked descriptions spelled out (engines do not know who Stella and Bella are)."""
    return f'{SCENES[sc]["prompt"]} Stella: {STELLA}. Bella: {BELLA}.'


def kandinsky_caption(sc):
    p = full_prompt(sc)
    for line in SCENES[sc]['lines']:
        p = p.replace(f'"{line}"', f'<S>{line}<E>')
    return p

# ------------------------------------------------------------------ agent + 419c helpers


def agent(method, path, body=None, raw=False, timeout=60):
    data = body if isinstance(body, (bytes, type(None))) else json.dumps(body).encode()
    req = urllib.request.Request(AGENT + path, data=data, method=method, headers={'Authorization': f'Bearer {TOKEN}', 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            out = r.read()
            return r.status, (out if raw else json.loads(out or b'{}'))
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b'{}')


def ssh(cmd, check=False):
    r = subprocess.run(['ssh', '-n', '-o', 'ConnectTimeout=10', '419c', cmd], capture_output=True, text=True, timeout=300)
    if check and r.returncode:
        raise RuntimeError(f'ssh failed: {cmd}: {r.stderr.strip()}')
    return r.stdout.strip()


def loaded():
    try:
        return [m['name'] for m in json.loads(ssh('curl -s localhost:11434/api/ps'))['models']]
    except (ValueError, KeyError):
        return None


def unload_residents():
    for m in RESIDENTS:
        ssh(f"curl -s localhost:11434/api/generate -d '{{\"model\":\"{m}\",\"keep_alive\":0}}' >/dev/null")
    time.sleep(15)
    log('residents unloaded; still loaded:', loaded(), '| MemAvailable MB', mem())


def restore_residents():
    """Load Ornith → Gemma → Qwen and VERIFY each is listed (Ollama can evict on a stale estimate), with retries."""
    for _ in range(3):
        for m in RESIDENTS:
            if m not in (loaded() or []):
                log('loading', m)
                ssh(f"curl -s localhost:11434/api/generate -d '{{\"model\":\"{m}\",\"prompt\":\"\",\"keep_alive\":-1}}' >/dev/null")
                time.sleep(10)
        now = loaded() or []
        if all(m in now for m in RESIDENTS):
            log('residents restored and verified:', now, '| MemAvailable MB', mem())
            return True
    log('WARNING residents not all loaded:', loaded())
    return False


def mem():
    try:
        return int(ssh("awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo"))
    except ValueError:
        return None


def validate(graph):
    """Every node class exists in the k6 install and every required input is given (catches typos before ComfyUI does)."""
    errs = []
    for nid, n in graph.items():
        spec = OI.get(n['class_type'])
        if spec is None:
            errs.append(f'{nid}: unknown node {n["class_type"]}')
            continue
        for name in spec.get('required', {}):
            if name not in n['inputs']:
                errs.append(f'{nid} {n["class_type"]}: missing {name}')
        for name in n['inputs']:
            if name not in spec.get('required', {}) and name not in spec.get('optional', {}):
                errs.append(f'{nid} {n["class_type"]}: unknown input {name}')
    return errs


def render(graph, label, timeout=2400, k6=True):
    if k6:
        errs = validate(graph)
        if errs:
            raise RuntimeError(f'{label}: graph invalid: {errs}')
    code, r = agent('POST', '/render', {'graph': graph, 'timeoutSeconds': timeout})
    if code != 202:
        raise RuntimeError(f'{label}: render refused {code} {r}')
    rid = r['renderId']
    while True:
        time.sleep(5)
        code, st = agent('GET', f'/render/{rid}')
        if st.get('status') in ('done', 'failed'):
            break
    if st['status'] != 'done':
        raise RuntimeError(f'{label}: {st.get("error")} {st.get("comfyMessages", "")}')
    out = []
    for f in st['files']:
        code, data = agent('GET', f'/files/{rid}/{f["name"]}', raw=True, timeout=300)
        assert hashlib.sha256(data).hexdigest() == f['sha256'], 'download hash mismatch'
        out.append((f['name'], data))
    log(f'{label}: done in {st["renderSeconds"]} s, minMemAvailable {st.get("minMemAvailableMB")} MB')
    return out, st


def upload(path):
    code, r = agent('PUT', f'/input/{path.name}', path.read_bytes())
    assert code == 200, r
    return path.name

# ------------------------------------------------------------------ graph builders (API format)


def g_flux(prompt, seed, w, h, refs=()):
    g = {
        '1': {'class_type': 'UNETLoader', 'inputs': {'unet_name': 'flux-2-klein-4b.safetensors', 'weight_dtype': 'default'}},
        '2': {'class_type': 'CLIPLoader', 'inputs': {'clip_name': 'qwen_3_4b.safetensors', 'type': 'flux2', 'device': 'default'}},
        '3': {'class_type': 'VAELoader', 'inputs': {'vae_name': 'flux2-vae.safetensors'}},
        '4': {'class_type': 'CLIPTextEncode', 'inputs': {'clip': ['2', 0], 'text': prompt}},
    }
    pos = ['4', 0]
    for i, name in enumerate(refs):  # FLUX.2 multi-reference: one ReferenceLatent per image, chained on the conditioning
        g[f'r{i}'] = {'class_type': 'LoadImage', 'inputs': {'image': name}}
        g[f's{i}'] = {'class_type': 'ImageScaleToTotalPixels', 'inputs': {'image': [f'r{i}', 0], 'upscale_method': 'lanczos', 'megapixels': 1.0, 'resolution_steps': 1}}
        g[f'e{i}'] = {'class_type': 'VAEEncode', 'inputs': {'pixels': [f's{i}', 0], 'vae': ['3', 0]}}
        g[f'l{i}'] = {'class_type': 'ReferenceLatent', 'inputs': {'conditioning': pos, 'latent': [f'e{i}', 0]}}
        pos = [f'l{i}', 0]
    g.update({
        '5': {'class_type': 'ConditioningZeroOut', 'inputs': {'conditioning': pos}},
        '6': {'class_type': 'EmptyFlux2LatentImage', 'inputs': {'width': w, 'height': h, 'batch_size': 1}},
        '7': {'class_type': 'Flux2Scheduler', 'inputs': {'steps': 4, 'width': w, 'height': h}},
        '8': {'class_type': 'RandomNoise', 'inputs': {'noise_seed': seed}},
        '9': {'class_type': 'KSamplerSelect', 'inputs': {'sampler_name': 'euler'}},
        '10': {'class_type': 'CFGGuider', 'inputs': {'model': ['1', 0], 'positive': pos, 'negative': ['5', 0], 'cfg': 1.0}},
        '11': {'class_type': 'SamplerCustomAdvanced', 'inputs': {'noise': ['8', 0], 'guider': ['10', 0], 'sampler': ['9', 0], 'sigmas': ['7', 0], 'latent_image': ['6', 0]}},
        '12': {'class_type': 'VAEDecode', 'inputs': {'samples': ['11', 0], 'vae': ['3', 0]}},
        '13': {'class_type': 'SaveImage', 'inputs': {'images': ['12', 0], 'filename_prefix': 'cf_test1'}},
    })
    return g


def g_kandinsky(variant, sc, image=None):
    unet = {'lite': 'Kandinsky-6.0-Lite-distill-5s-Diffusers/transformer/diffusion_pytorch_model.safetensors',
            'pro': 'Kandinsky-6.0-Pro-distill-5s-nvfp4.safetensors'}[variant]
    g = {
        '1': {'class_type': 'UNETLoader', 'inputs': {'unet_name': unet, 'weight_dtype': 'default'}},
        '2': {'class_type': 'DualCLIPLoader', 'inputs': {'clip_name1': 'qwen_2.5_vl_7b.safetensors', 'clip_name2': 'clip_l.safetensors', 'type': 'kandinsky5', 'device': 'default'}},
        '3': {'class_type': 'VAELoader', 'inputs': {'vae_name': 'hunyuan_video_vae_bf16.safetensors'}},
        '4': {'class_type': 'Kandinsky6AudioVAELoader', 'inputs': {'tod_vae': 'v1-44.pth', 'bigvgan_dir': 'bigvgan_vocoder', 'mode': '44k', 'scaling_factor': 0.417}},
        '5': {'class_type': 'Kandinsky6TextEncode', 'inputs': {'clip': ['2', 0], 'video_caption': kandinsky_caption(sc), 'audio_caption': SCENES[sc]['sound']}},
        '6': {'class_type': 'Kandinsky6TextEncode', 'inputs': {'clip': ['2', 0], 'video_caption': f'Static, 2D cartoon, cartoon, 2d animation, paintings, images, worst quality, low quality, ugly, deformed, walking backwards, {AVOID}', 'audio_caption': ''}},
        '7': {'class_type': 'Kandinsky6EmptyLatent', 'inputs': {'width': 864, 'height': 480, 'length': 121, 'fps': 24, 'batch_size': 1}},
    }
    pos, neg, lat = ['5', 0], ['6', 0], ['7', 0]
    if image:
        g['20'] = {'class_type': 'LoadImage', 'inputs': {'image': image}}
        g['21'] = {'class_type': 'ImageScale', 'inputs': {'image': ['20', 0], 'upscale_method': 'bilinear', 'width': 864, 'height': 480, 'crop': 'center'}}
        g['22'] = {'class_type': 'VAEEncode', 'inputs': {'pixels': ['21', 0], 'vae': ['3', 0]}}
        g['23'] = {'class_type': 'Kandinsky6ImageToVideoAudio', 'inputs': {'positive': pos, 'negative': neg, 'empty_latent': lat, 'reference_latent': ['22', 0]}}
        pos, neg, lat = ['23', 0], ['23', 1], ['23', 2]
    g['8'] = {'class_type': 'Kandinsky6Sampler', 'inputs': {'model': ['1', 0], 'seed': SCENES[sc]['seed'], 'steps': 10, 'cfg': 1.0, 'sampler_name': 'euler', 'scheduler': 'simple', 'positive': pos, 'negative': neg, 'latent_image': lat, 'denoise': 1.0}}
    samples = ['8', 0]
    if image:
        g['24'] = {'class_type': 'Kandinsky6RemoveReferenceLatent', 'inputs': {'joint_latent': ['8', 0]}}
        samples = ['24', 0]
    # tiled decode: Pro was stopped by the 8 GB guard at a full decode on 25 Oct
    g['9'] = {'class_type': 'VAEDecodeTiled', 'inputs': {'samples': samples, 'vae': ['3', 0], 'tile_size': 512, 'overlap': 64, 'temporal_size': 64, 'temporal_overlap': 8}}
    g['10'] = {'class_type': 'Kandinsky6AudioVAEDecode', 'inputs': {'audio_vae': ['4', 0], 'joint_latent': samples}}
    g['11'] = {'class_type': 'CreateVideo', 'inputs': {'images': ['9', 0], 'audio': ['10', 0], 'fps': 24}}
    g['12'] = {'class_type': 'SaveVideo', 'inputs': {'video': ['11', 0], 'filename_prefix': f'cf_{variant}', 'format': 'mp4', 'codec': 'h264'}}
    return g


WAN_NEG = ('色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，'
           '画得不好的脸部，畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走')


def g_wan(sc, image=None):
    g = {
        '1': {'class_type': 'UNETLoader', 'inputs': {'unet_name': 'wan2.2_ti2v_5B_fp16.safetensors', 'weight_dtype': 'default'}},
        '2': {'class_type': 'CLIPLoader', 'inputs': {'clip_name': 'umt5_xxl_fp8_e4m3fn_scaled.safetensors', 'type': 'wan', 'device': 'default'}},
        '3': {'class_type': 'VAELoader', 'inputs': {'vae_name': 'wan2.2_vae.safetensors'}},
        '4': {'class_type': 'ModelSamplingSD3', 'inputs': {'model': ['1', 0], 'shift': 8.0}},
        '5': {'class_type': 'CLIPTextEncode', 'inputs': {'clip': ['2', 0], 'text': full_prompt(sc)}},
        '6': {'class_type': 'CLIPTextEncode', 'inputs': {'clip': ['2', 0], 'text': f'{WAN_NEG}, {AVOID}'}},
        '7': {'class_type': 'Wan22ImageToVideoLatent', 'inputs': {'vae': ['3', 0], 'width': 1280, 'height': 704, 'length': 121, 'batch_size': 1}},
        '8': {'class_type': 'KSampler', 'inputs': {'model': ['4', 0], 'seed': SCENES[sc]['seed'], 'steps': 20, 'cfg': 5.0, 'sampler_name': 'uni_pc', 'scheduler': 'simple', 'positive': ['5', 0], 'negative': ['6', 0], 'latent_image': ['7', 0], 'denoise': 1.0}},
        '9': {'class_type': 'VAEDecode', 'inputs': {'samples': ['8', 0], 'vae': ['3', 0]}},
        '10': {'class_type': 'CreateVideo', 'inputs': {'images': ['9', 0], 'fps': 24}},
        '11': {'class_type': 'SaveVideo', 'inputs': {'video': ['10', 0], 'filename_prefix': 'cf_wan', 'format': 'mp4', 'codec': 'h264'}},
    }
    if image:
        g['20'] = {'class_type': 'LoadImage', 'inputs': {'image': image}}
        g['7']['inputs']['start_image'] = ['20', 0]
    return g


LTX_NEG = ('blurry, out of focus, overexposed, underexposed, low contrast, washed out colors, excessive noise, flickering, distorted '
           'proportions, deformed facial features, extra limbs, disfigured hands, mismatched lip sync, distorted voice, robotic voice, '
           'cartoonish rendering, 3D CGI look, AI artifacts, ' + AVOID)


def g_ltx(sc, image=None):
    W, H, N, FPS = 1280, 720, 121, 24
    g = {
        '1': {'class_type': 'UNETLoader', 'inputs': {'unet_name': 'ltx-2.5-22b-distilled-transformer-nvfp4.safetensors', 'weight_dtype': 'default'}},
        '2': {'class_type': 'VAELoader', 'inputs': {'vae_name': 'ltx-2.5-video-vae-bf16.safetensors'}},
        '3': {'class_type': 'VAELoader', 'inputs': {'vae_name': 'ltx-2.5-audio-vae-bf16.safetensors'}},
        '4': {'class_type': 'CLIPLoader', 'inputs': {'clip_name': 'gemma4-12b-with-proj-ltx-2.5-comfy-int8-convrot.safetensors', 'type': 'ltxv', 'device': 'default'}},
        '5': {'class_type': 'CLIPTextEncode', 'inputs': {'clip': ['4', 0], 'text': full_prompt(sc)}},
        '6': {'class_type': 'CLIPTextEncode', 'inputs': {'clip': ['4', 0], 'text': LTX_NEG}},
        '7': {'class_type': 'LTXVConditioning', 'inputs': {'positive': ['5', 0], 'negative': ['6', 0], 'frame_rate': FPS}},
        '8': {'class_type': 'EmptyLTXVLatentVideo', 'inputs': {'width': W, 'height': H, 'length': N, 'batch_size': 1}},
        '9': {'class_type': 'LTXVEmptyLatentAudio', 'inputs': {'frames_number': N, 'frame_rate': FPS, 'batch_size': 1, 'audio_vae': ['3', 0]}},
    }
    pos, neg, vlat = ['7', 0], ['7', 1], ['8', 0]
    if image:  # first-frame guide, as in the official LTX-2.5 first/last-frame template (strength 0.7, frame 0)
        g['20'] = {'class_type': 'LoadImage', 'inputs': {'image': image}}
        g['21'] = {'class_type': 'ImageScale', 'inputs': {'image': ['20', 0], 'upscale_method': 'lanczos', 'width': W, 'height': H, 'crop': 'center'}}
        g['22'] = {'class_type': 'LTXVPreprocess', 'inputs': {'image': ['21', 0], 'img_compression': 18}}
        g['23'] = {'class_type': 'LTXVAddGuide', 'inputs': {'positive': pos, 'negative': neg, 'vae': ['2', 0], 'latent': vlat, 'image': ['22', 0], 'frame_idx': 0, 'strength': 0.7}}
        pos, neg, vlat = ['23', 0], ['23', 1], ['23', 2]
    g.update({
        '10': {'class_type': 'LTXVConcatAVLatent', 'inputs': {'video_latent': vlat, 'audio_latent': ['9', 0]}},
        '11': {'class_type': 'LTXVDualCFGGuider', 'inputs': {'model': ['1', 0], 'positive': pos, 'negative': neg, 'video_cfg': 1.0, 'audio_cfg': 1.0}},
        '12': {'class_type': 'SamplerEulerAncestral', 'inputs': {'eta': 0.0, 's_noise': 1.0}},
        '13': {'class_type': 'ManualSigmas', 'inputs': {'sigmas': '1.0, 0.99375, 0.9875, 0.98125, 0.975, 0.909375, 0.725, 0.421875, 0.0'}},
        '14': {'class_type': 'RandomNoise', 'inputs': {'noise_seed': SCENES[sc]['seed']}},
        '15': {'class_type': 'SamplerCustomAdvanced', 'inputs': {'noise': ['14', 0], 'guider': ['11', 0], 'sampler': ['12', 0], 'sigmas': ['13', 0], 'latent_image': ['10', 0]}},
        '16': {'class_type': 'LTXVSeparateAVLatent', 'inputs': {'av_latent': ['15', 1]}},
    })
    vout = ['16', 0]
    if image:
        g['17'] = {'class_type': 'LTXVCropGuides', 'inputs': {'positive': pos, 'negative': neg, 'latent': ['16', 0]}}
        vout = ['17', 2]
    g.update({
        '18': {'class_type': 'VAEDecodeTiled', 'inputs': {'samples': vout, 'vae': ['2', 0], 'tile_size': 512, 'overlap': 64, 'temporal_size': 64, 'temporal_overlap': 16}},
        '19': {'class_type': 'LTXVAudioVAEDecode', 'inputs': {'samples': ['16', 1], 'audio_vae': ['3', 0]}},
        '30': {'class_type': 'CreateVideo', 'inputs': {'images': ['18', 0], 'audio': ['19', 0], 'fps': FPS}},
        '31': {'class_type': 'SaveVideo', 'inputs': {'video': ['30', 0], 'filename_prefix': 'cf_ltx', 'format': 'mp4', 'codec': 'h264'}},
    })
    return g


def g_h3(sc, image=None):
    sys.path.insert(0, str(Path(__file__).parent))
    import h3_submit  # the H3 install's own builder (official T2V/I2V template, turbo 8-step)
    g, _ = h3_submit.build_t2v_i2v_graph(full_prompt(sc), width=864, height=480, duration_s=5.0, seed=SCENES[sc]['seed'],
                                          turbo=True, first_frame=image, filename_prefix='video/cf_h3')
    return g

# ------------------------------------------------------------------ jobs


ENGINES = {  # key → (label, licence status, builder, install)
    'kandinsky-lite': ('Kandinsky 6.0 Lite-distill', {'status': 'caveats', 'reasons': ['HunyuanVideo VAE: Tencent territory licence', 'MMAudio v1-44 audio VAE: CC BY-NC (audio on)']}, lambda sc, im: g_kandinsky('lite', sc, im), 'k6'),
    'kandinsky-pro': ('Kandinsky 6.0 Pro-distill NVFP4', {'status': 'caveats', 'reasons': ['HunyuanVideo VAE: Tencent territory licence', 'MMAudio v1-44 audio VAE: CC BY-NC (audio on)']}, lambda sc, im: g_kandinsky('pro', sc, im), 'k6'),
    'wan22-5b': ('Wan 2.2 TI2V-5B', {'status': 'cleared', 'reasons': ['Apache-2.0 (model, VAE, UMT5)']}, g_wan, 'k6'),
    'ltx25': ('LTX-2.5 22B distilled NVFP4', {'status': 'caveats', 'reasons': ['LTX-2.x Community Licence: AI disclosure, keep marks, <US$10M revenue, AUP']}, g_ltx, 'k6'),
    'h3': ('MiniMax H3 FL2V turbo', {'status': 'draft_only', 'reasons': ['MiniMax Community Licence excludes US/EU/UK/KR — in-house drafts only']}, g_h3, 'h3'),
}
JOBS = [(grp, sc) for grp, scs in (('B', ['S1', 'S2', 'S3']), ('A', ['S1'])) for sc in scs]
RECORDS = WORK / 'records.json'


def records():
    return json.loads(RECORDS.read_text()) if RECORDS.exists() else {}


def save_records(r):
    RECORDS.write_text(json.dumps(r, indent=1))


def refs_step():
    """FLUX.2-klein: 2 portraits, then 3 opening frames using both portraits as references."""
    rec = records()
    for who, desc, seed in (('stella', STELLA, 11), ('bella', BELLA, 12)):
        out = WORK / 'refs' / f'{who}-portrait.png'
        if out.exists():
            continue
        prompt = f'Photorealistic full-body portrait of a {desc}, standing on a sunny beach, neutral pose, facing the camera, natural daylight, sharp focus.'
        files, st = render(g_flux(prompt, seed, 832, 1216), f'FLUX portrait {who}')
        out.write_bytes(files[0][1])
        rec[f'ref:{who}'] = {'engine': 'FLUX.2-klein-4B (distilled, 4 steps)', 'seed': seed, 'prompt': prompt, 'renderSeconds': st['renderSeconds'], 'minMemAvailableMB': st.get('minMemAvailableMB'), 'licence': {'status': 'cleared', 'reasons': ['Apache-2.0']}}
        save_records(rec)
    names = [upload(WORK / 'refs' / 'stella-portrait.png'), upload(WORK / 'refs' / 'bella-portrait.png')]
    for sc in SCENES:
        out = WORK / 'refs' / f'{sc}-opening-frame.png'
        if out.exists():
            continue
        files, st = render(g_flux(SCENES[sc]['frame'], SCENES[sc]['seed'], 1280, 720, refs=names), f'FLUX opening frame {sc}')
        out.write_bytes(files[0][1])
        rec[f'ref:{sc}-frame'] = {'engine': 'FLUX.2-klein-4B (2 references)', 'seed': SCENES[sc]['seed'], 'prompt': SCENES[sc]['frame'], 'renderSeconds': st['renderSeconds'], 'minMemAvailableMB': st.get('minMemAvailableMB'), 'licence': {'status': 'cleared', 'reasons': ['Apache-2.0']}}
        save_records(rec)


def clips_step(engine_keys):
    rec = records()
    for key in engine_keys:
        label, lic, build, install = ENGINES[key]
        for grp, sc in JOBS:
            cid = f'{grp}-{sc}-{key}'
            if cid in rec and (WORK / 'raw' / f'{cid}.mp4').exists():
                continue
            image = upload(WORK / 'refs' / f'{sc}-opening-frame.png') if grp == 'B' else None
            t0 = time.monotonic()
            try:
                files, st = render(build(sc, image), cid, k6=(install == 'k6'))
            except RuntimeError as e:
                log('FAILED', cid, e)
                rec[cid] = {'engine': label, 'engineKey': key, 'group': grp, 'scene': sc, 'status': 'failed', 'error': str(e)[:500]}
                save_records(rec)
                continue
            vid = next(d for n, d in files if n.endswith('.mp4'))
            (WORK / 'raw' / f'{cid}.mp4').write_bytes(vid)
            rec[cid] = {'engine': label, 'engineKey': key, 'group': grp, 'scene': sc, 'seed': SCENES[sc]['seed'], 'status': 'done',
                        'renderSeconds': st['renderSeconds'], 'wallSeconds': round(time.monotonic() - t0, 1),
                        'modelLoadSeconds': None,  # ComfyUI does not report load time separately; first clip per engine includes it
                        'minMemAvailableMB': st.get('minMemAvailableMB'), 'windowId': st.get('windowId'), 'licence': lic,
                        'sha256': hashlib.sha256(vid).hexdigest(), 'speech': key != 'wan22-5b'}
            save_records(rec)


def open_window(install, wid):
    code, r = agent('POST', '/window/open', {'install': install, 'windowId': wid}, timeout=400)
    log('window open', wid, code, json.dumps(r)[:600])
    if code != 200:
        raise RuntimeError(f'window refused: {r}')
    return r


def close_window():
    code, rep = agent('POST', '/window/close', {}, timeout=120)
    log('window closed', json.dumps(rep)[:800])
    rec = records()
    rec.setdefault('windows', {})[rep.get('windowId', '?')] = rep
    save_records(rec)
    return rep


def window(install, wid, body):
    if ssh('test -e /var/tmp/manifold-gpu-job && echo held') == 'held':
        raise SystemExit('Manifold holds the GPU — not starting')
    unload_residents()
    r = open_window(install, wid)
    log('T5 launch evidence:', json.dumps(r.get('launch'))[:700])
    log('T10 marker up:', ssh('test -e /var/tmp/nexushub-gpu-window && echo yes || echo no'),
        '| T19 ComfyUI owner/container:', ssh("ps -o user=,pid= -C python3 -C python | grep nxrender | head -2 | tr '\\n' ' '; docker ps -q | wc -l"))
    try:
        body()
    finally:
        rep = close_window()
        net = rep.get('network', {})
        log(f'T14 network report: blockedAttempts={net.get("blockedAttempts")} inventoryClean={net.get("inventory", {}).get("clean")}')
        log('T10 marker down:', ssh('test -e /var/tmp/nexushub-gpu-window && echo NO-still-up || echo yes'),
            '| ComfyUI stopped:', ssh('pgrep -u nxrender -f main.py >/dev/null && echo NO-still-running || echo yes'),
            '| minMemAvailable MB:', rep.get('minMemAvailableMB'))


def tests():
    """Window-free inventory tests (T6, T7, T8, T20): a change since the owner's approval must refuse a window."""
    K6 = '/home/admin/ai-video-k6/ComfyUI'
    cases = [('T6 model folder', f'{K6}/models/diffusion_models/zz_dummy.bin'),
             ('T20 custom_nodes', f'{K6}/custom_nodes/zz_dummy.py'),
             ('T20 venv site-packages', f'{K6}/.venv/lib/python3.12/site-packages/zz_dummy.pth')]
    ok = True
    for name, path in cases:
        ssh(f'echo x > {path}', check=True)
        code, r = agent('POST', '/window/open', {'install': 'k6', 'windowId': 'inventory-test'})
        named = path in json.dumps(r)
        ssh(f'rm -f {path}')
        res = code == 409 and named
        ok &= res
        log(f'{name}: {"PASS" if res else "FAIL"} (HTTP {code}, file named: {named})')
        if code == 200:
            close_window()
    # T7: same-size change caught by mtime (quick check); restore the exact mtime afterwards
    f = f'{K6}/models/diffusion_models/Kandinsky-6.0-VSR-distilled2steps-5s-Diffusers/model_index.json'
    mt = ssh(f"python3 -c 'import os;print(os.stat(\"{f}\").st_mtime_ns)'")
    ssh(f'touch {f}', check=True)
    code, r = agent('POST', '/window/open', {'install': 'k6', 'windowId': 'inventory-test'})
    res = code == 409 and f in json.dumps(r)
    ssh(f"python3 -c 'import os;os.utime(\"{f}\", ns=({mt}, {mt}))'", check=True)
    after = ssh(f"python3 -c 'import os;print(os.stat(\"{f}\").st_mtime_ns)'")
    if after != mt:
        log(f'T7 restore FAILED: mtime {after} != {mt} — windows would refuse; stopping')
        return False
    ok &= res
    log(f'T7 changed mtime: {"PASS" if res else "FAIL"} (HTTP {code})')
    if code == 200:
        close_window()
    log('inventory tests', 'ALL PASS' if ok else 'FAILED — stopping')
    return ok


def deliver():
    """Blind copy to the Mac: letters shuffled independently per group/scene; mapping stays in WORK."""
    rec = records()
    (DELIVER / 'clips').mkdir(parents=True, exist_ok=True)
    (DELIVER / 'refs').mkdir(parents=True, exist_ok=True)
    rng = random.SystemRandom()
    mapping = {}
    for grp, sc in JOBS:
        done = sorted(k for k, v in rec.items() if isinstance(v, dict) and v.get('group') == grp and v.get('scene') == sc and v.get('status') == 'done')
        letters = rng.sample('ABCDEFGHJKLMNPQRSTUVWXYZ', len(done))
        tag = 'B-bench' if grp == 'B' else 'A-textonly'
        for cid, L in zip(done, letters):
            name = f'{tag}_{sc}-{SCENES[sc]["slug"]}_clip-{L}.mp4'
            src = WORK / 'raw' / f'{cid}.mp4'
            dst = DELIVER / 'clips' / name
            dst.write_bytes(src.read_bytes())
            assert hashlib.sha256(dst.read_bytes()).hexdigest() == rec[cid]['sha256']
            mapping[name] = cid
    for f in (WORK / 'refs').iterdir():
        (DELIVER / 'refs' / f.name).write_bytes(f.read_bytes())
    (WORK / 'mapping.json').write_text(json.dumps(mapping, indent=1))
    log(f'delivered {len(mapping)} clips + {len(list((WORK / "refs").iterdir()))} refs to {DELIVER} (sha256 verified); mapping kept in {WORK}')


if __name__ == '__main__':
    step = sys.argv[1]
    if step == 'tests':
        sys.exit(0 if tests() else 1)
    elif step == 'dryrun':
        for key, (label, lic, build, install) in ENGINES.items():
            for grp, sc in JOBS:
                g = build(sc, 'frame.png' if grp == 'B' else None)
                errs = validate(g) if install == 'k6' else []
                print(key, grp, sc, len(g), 'nodes', 'OK' if not errs else errs)
        for g in (g_flux('x', 1, 832, 1216), g_flux('x', 1, 1280, 720, refs=('a.png', 'b.png'))):
            print('flux', len(g), validate(g) or 'OK')
    elif step == 'window1':
        window('k6', 'test1-w1', lambda: (refs_step(), clips_step(['kandinsky-lite', 'wan22-5b', 'ltx25'])))
    elif step == 'window2':
        window('k6', 'test1-w2', lambda: clips_step(['kandinsky-pro']))
    elif step == 'window3':
        def h3():
            clips_step(['h3'])
        window('h3', 'test1-w3', h3)
    elif step == 'deliver':
        deliver()
    elif step == 'restore':
        restore_residents()
